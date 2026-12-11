/**
 * Trick of Light with one facedown card that may or may not be able to take
 * the counters: the Runner and a spectator do not learn which from whether
 * the Corp gets a choice.
 *
 * Trick of Light: "Choose 1 installed card you can advance. Move up to 2
 * advancement counters from 1 other card to the chosen card." Project Atlas
 * and Hostile Takeover are agendas (CR 1.18.3: "Agendas can always be
 * advanced"); PAD Campaign is an asset that does not say it can be
 * advanced. CR 1.2.4: "as much of that instruction as possible is carried
 * out". With Project Atlas (1 advancement counter) and PAD Campaign
 * installed, Project Atlas is still a card the Corp can choose; no other
 * card has a counter to move, so nothing moves.
 *
 * CR 10.2.2a: hidden information includes "facedown cards in play"; CR
 * 10.2.2b: a player cannot learn hidden information without a game effect
 * or rule; CR 10.2.3a: a spectator sees open information only.
 *
 * Form: two games that differ only in the facedown card (`hidden-card` in
 * both), set up by legal moves and stepped with `applyAction` on actions
 * `legalActions` lists; each seat's whole `getPublicView` is recorded at
 * every stop and compared across the games.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

/** Picks the answer to the open choice, by option id; `n` counts answers. */
type Answer = (optionIds: readonly string[], n: number) => string | undefined;

/**
 * From `start`, answer each choice with `answer` and pass every window,
 * until either player's next action, recording each viewer's view at every
 * stop (the first at `start`). With `untilFirstAnswer`, recording stops at
 * the first open choice, before it is answered.
 */
function walk(
  start: GameState,
  viewers: readonly Viewer[],
  answer: Answer,
  untilFirstAnswer = false,
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  let answers = 0;
  record(s);
  for (let i = 0; i < 200; i++) {
    if (s.timingKey.endsWith(".takeAction") && !s.pendingChoice && !s.run) {
      return { views, end: s };
    }
    if (untilFirstAnswer && s.pendingChoice) return { views, end: s };
    const legal = legalActions(s);
    let next: Action | undefined;
    if (s.pendingChoice) {
      const id = answer(
        s.pendingChoice.options.map((o) => o.id),
        answers++,
      );
      next = legal.find((a) => a.type === "choose_option" && a.optionId === id);
    } else {
      next =
        legal.find((a) => a.type === "discard_to_hand_size") ??
        legal.find((a) => a.type === "pass_window");
    }
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(`${next.type}: ${r.error}`);
    s = r.state;
    record(s);
  }
  throw new Error(`the next action was not reached (at ${s.timingKey})`);
}

/** At each stop: the step, who the game waits on, and how many options. */
const stops = (views: readonly PublicView[]) =>
  views.map(
    (v) =>
      `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"} (${v.pendingChoice?.options.length ?? 0} options)`,
  );

function expectSameViews(
  a: Map<Viewer, PublicView[]>,
  b: Map<Viewer, PublicView[]>,
  viewers: readonly Viewer[],
): void {
  for (const viewer of viewers) {
    const x = a.get(viewer)!;
    const y = b.get(viewer)!;
    expect(stops(x), `${viewer}: the stops`).toEqual(stops(y));
    expect(x, `${viewer}: the views`).toEqual(y);
  }
}

describe("Trick of Light: the Runner and a spectator do not learn whether the facedown card can take the counters from whether the Corp gets a choice (CR 10.2.2a, 10.2.2b, 1.2.4)", () => {
  const ATLAS = "project-atlas-1";
  const HIDDEN = "hidden-card";
  const viewers = ["runner", "spectator"] as const;

  /**
   * The Corp's second action of turn 2: Project Atlas and `hidden` each
   * installed facedown in its own remote server on turn 1, Project Atlas
   * advanced once with the first action of turn 2. Then Trick of Light is
   * played.
   */
  function build(hidden: string): GameState {
    let s = newGame({ hq: ["project-atlas", "trick-of-light"] });
    putCard(s, hidden, "corp:hq", { id: HIDDEN });
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, HIDDEN, "new");
    s = toCorpAction(endTurn(s));
    s = advance(s, ATLAS);
    return play(s, "trick-of-light-1");
  }

  /** The facedown card when offered, otherwise whatever option is left. */
  const facedownFirst: Answer = (ids) =>
    ids.find((id) => id.includes(HIDDEN)) ?? ids[0];

  /**
   * Project Atlas as the card to advance (the first answer), then the
   * facedown card as the card the counters move from, so nothing moves in
   * either game; otherwise the facedown card, otherwise whatever is left.
   */
  const atlasChosen: Answer = (ids, n) =>
    (n === 0 ? ids.find((id) => id.includes(ATLAS)) : undefined) ??
    ids.find((id) => id.includes(HIDDEN)) ??
    ids[0];

  it("control: with Hostile Takeover facedown, the Corp moves Project Atlas's counter onto it (printed text)", () => {
    const start = build("hostile-takeover");
    const before = snapshot(start);
    const { end } = walk(start, viewers, facedownFirst);
    expectStateDelta(before, end, {
      [`cards.${ATLAS}.advancementCounters`]: { from: 1, to: 0 },
      [`cards.${HIDDEN}.advancementCounters`]: { from: 0, to: 1 },
    });
  });

  it("the Runner and a spectator get the same views at every stop from playing Trick of Light until the Corp answers its first choice, whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a, 10.2.2b, 1.2.4)", () => {
    const agenda = walk(
      build("hostile-takeover"),
      viewers,
      facedownFirst,
      true,
    );
    const asset = walk(build("pad-campaign"), viewers, facedownFirst, true);
    expectSameViews(agenda.views, asset.views, viewers);
  });

  it("when the Corp chooses Project Atlas, so no counter moves in either game, the Runner and a spectator get the same views at every stop from playing Trick of Light to the Corp's next action, whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a, 1.2.4)", () => {
    const agenda = walk(build("hostile-takeover"), viewers, atlasChosen);
    const asset = walk(build("pad-campaign"), viewers, atlasChosen);
    expectSameViews(agenda.views, asset.views, viewers);
  });
});
