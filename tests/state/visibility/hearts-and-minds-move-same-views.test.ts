/**
 * Hearts and Minds' move at the start of the Corp's turn, with a facedown
 * card that may or may not be able to take the counter: the Runner and a
 * spectator do not learn which from the steps of the move.
 *
 * Hearts and Minds: "When your turn begins, you may move 1 advancement
 * counter from an installed card to an installed card you can advance. If
 * this server is not protected by ice, you may also place 1 advancement
 * counter on an installed card you can advance." Project Atlas, Hostile
 * Takeover and Priority Requisition are agendas (CR 1.18.3: "Agendas can
 * always be advanced"); PAD Campaign is an asset that does not say it can
 * be advanced.
 *
 * CR 10.2.2a: hidden information includes "facedown cards in play"; CR
 * 10.2.2b: a player cannot learn hidden information without a game effect
 * or rule; CR 10.2.3a: a spectator sees open information only. CR 1.2.4:
 * "as much of that instruction as possible is carried out".
 *
 * Form: games that differ only in the facedown card (`hidden-card` in each),
 * set up by legal moves and stepped with `applyAction` on actions
 * `legalActions` lists; each seat's whole `getPublicView` is recorded at
 * every stop from the Runner's turn to the Corp's next action, and compared
 * across the games. The Corp makes the same choices in both games, ones
 * open to it in both, so the open outcome is the same.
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
  rez,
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

/** Picks the answer to the open choice, by option id. */
type Answer = (optionIds: readonly string[]) => string | undefined;

/**
 * From `start` (the Runner's turn), the Runner takes a credit with each
 * click, each choice is answered with `answer` and every window passed,
 * until the Corp's next action, recording each viewer's view at every stop
 * (the first at `start`).
 */
function walk(
  start: GameState,
  viewers: readonly Viewer[],
  answer: Answer,
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  record(s);
  for (let i = 0; i < 300; i++) {
    if (s.timingKey === "corp.takeAction" && !s.pendingChoice && !s.run) {
      return { views, end: s };
    }
    const legal = legalActions(s);
    let next: Action | undefined;
    if (s.pendingChoice) {
      const id = answer(s.pendingChoice.options.map((o) => o.id));
      next = legal.find((a) => a.type === "choose_option" && a.optionId === id);
    } else if (s.timingKey === "runner.takeAction") {
      next = legal.find((a) => a.type === "basic_gain_credit");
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
  throw new Error(`the Corp's next action was not reached (at ${s.timingKey})`);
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

/** The first option id that `prefer` matches, in `prefer`'s order. */
const firstOf =
  (...prefer: ((id: string) => boolean)[]): Answer =>
  (ids) =>
    prefer.map((p) => ids.find(p)).find(Boolean);

const has = (part: string) => (id: string) => id.includes(part);
const is = (whole: string) => (id: string) => id === whole;

describe("Hearts and Minds: the Runner and a spectator do not learn whether a facedown card can take the moved counter from the steps of the move (CR 10.2.2a, 10.2.2b, 1.2.4)", () => {
  const ATLAS = "project-atlas-1";
  const REQ = "priority-requisition-1";
  const HM = "hearts-and-minds-1";
  const HIDDEN = "hidden-card";
  const viewers = ["runner", "spectator"] as const;

  /**
   * The Runner's first action of turn 2. On turn 1 the Corp installed
   * Project Atlas, `hidden` and (with `withReq`) Priority Requisition, each
   * facedown in its own remote server; on turn 2 it advanced Project Atlas
   * once, installed Hearts and Minds in a new remote server (protected by
   * no ice) and rezzed it.
   */
  function build(hidden: string, withReq: boolean): GameState {
    let s = newGame({
      hq: [
        "project-atlas",
        "hearts-and-minds",
        ...(withReq ? ["priority-requisition"] : []),
      ],
    });
    putCard(s, hidden, "corp:hq", { id: HIDDEN });
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, HIDDEN, "new");
    if (withReq) s = corpInstall(s, REQ, "new");
    s = toCorpAction(endTurn(s));
    s = advance(s, ATLAS);
    s = corpInstall(s, HM, "new");
    s = rez(s, HM);
    s = endTurn(s);
    if (s.timingKey !== "runner.takeAction") {
      throw new Error(`setup: at ${s.timingKey}`);
    }
    return s;
  }

  /** The Corp declines to move a counter, and declines to place one. */
  const declineAll = firstOf(is("decline"), is("decline-place"));

  /**
   * The Corp moves Project Atlas's counter onto Priority Requisition, then
   * declines to place one.
   */
  const ontoReq = firstOf(
    has(REQ),
    has(ATLAS),
    is("move-adv"),
    is("decline-place"),
  );

  /**
   * The Corp moves Project Atlas's counter onto the facedown card, then
   * declines to place one.
   */
  const ontoHidden = firstOf(
    has(HIDDEN),
    has(ATLAS),
    is("move-adv"),
    is("decline-place"),
  );

  it("control: with Hostile Takeover facedown, the Corp moves Project Atlas's counter onto it (printed text)", () => {
    const start = build("hostile-takeover", false);
    const before = snapshot(start);
    const { end } = walk(start, viewers, ontoHidden);
    expectStateDelta(before, end, {
      [`cards.${ATLAS}.advancementCounters`]: { from: 1, to: 0 },
      [`cards.${HIDDEN}.advancementCounters`]: { from: 0, to: 1 },
    });
  });

  it("control: with Priority Requisition also installed, the Corp moves Project Atlas's counter onto Priority Requisition, whether the other facedown card is Hostile Takeover or PAD Campaign (printed text)", () => {
    for (const hidden of ["hostile-takeover", "pad-campaign"]) {
      const start = build(hidden, true);
      const { end } = walk(start, viewers, ontoReq);
      expect(start.cards[REQ]?.advancementCounters ?? 0, hidden).toBe(0);
      expect(end.cards[ATLAS]?.advancementCounters ?? 0, hidden).toBe(0);
      expect(end.cards[REQ]?.advancementCounters, hidden).toBe(1);
    }
  });

  it("with only Project Atlas carrying a counter and the Corp declining the move, the Runner and a spectator get the same views at every stop to the Corp's next action, whether the other facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a, 10.2.2b)", () => {
    const agenda = walk(build("hostile-takeover", false), viewers, declineAll);
    const asset = walk(build("pad-campaign", false), viewers, declineAll);
    expectSameViews(agenda.views, asset.views, viewers);
  });

  it("with Priority Requisition also installed and the Corp moving the counter onto it, the Runner and a spectator get the same views at every stop to the Corp's next action, whether the other facedown card is Hostile Takeover (a second card that could take it) or PAD Campaign (CR 10.2.2a, 10.2.2b)", () => {
    const agenda = walk(build("hostile-takeover", true), viewers, ontoReq);
    const asset = walk(build("pad-campaign", true), viewers, ontoReq);
    expectSameViews(agenda.views, asset.views, viewers);
  });
});
