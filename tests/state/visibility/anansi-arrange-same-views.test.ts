/**
 * Anansi's first subroutine: the Corp arranges the top 5 cards of R&D. The
 * Runner and a spectator cannot tell which card went where, so each gets
 * the same view at every stop whichever order the Corp picks.
 *
 * Anansi: "[subroutine] Look at the top 5 cards of R&D and arrange them in
 * any order." Its other subroutines: "You may draw 1 card. The Runner may
 * pay 2[credit] to draw 1 card." and "Do 1 net damage."; and "Whenever an
 * encounter with this ice ends, if the Runner did not fully break it, do 3
 * net damage."
 *
 * CR 8.3.3: the player "sets aside the appropriate number of cards
 * facedown, secretly puts them in the order of their choice, and returns
 * them to the top of that deck. They do not declare which cards moved to
 * which locations. All of the arranged cards become new objects after they
 * are arranged". CR 4.8.7: facedown set-aside cards in one group "are not
 * ordered and can be freely arranged by their controller". CR 10.2.2a:
 * hidden information includes "cards in HQ or R&D"; CR 10.2.2b: a player
 * cannot learn hidden information without a game effect or rule; CR
 * 10.2.3a: a spectator sees open information only.
 *
 * Set up by legal moves and stepped with `applyAction` on actions
 * `legalActions` lists; each seat's whole `getPublicView` is recorded at
 * every stop and compared across the two games, which differ only in the
 * order the Corp picks.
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
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

/** Picks the next action, or undefined to pass the window. */
type Pick = (s: GameState, legal: readonly Action[]) => Action | undefined;

/**
 * From `start`, take `pick`'s action or pass the window, until either
 * player's next action with no run in progress (after at least one step),
 * recording each viewer's view at every stop (the first at `start`).
 */
function walk(
  start: GameState,
  viewers: readonly Viewer[],
  pick: Pick,
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  record(s);
  for (let i = 0; i < 300; i++) {
    if (
      i > 0 &&
      s.timingKey.endsWith(".takeAction") &&
      !s.pendingChoice &&
      !s.run
    ) {
      return { views, end: s };
    }
    const legal = legalActions(s);
    const next =
      pick(s, legal) ??
      (s.pendingChoice
        ? undefined
        : legal.find((a) => a.type === "pass_window"));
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

const chooseOption = (
  legal: readonly Action[],
  id: string,
): Action | undefined =>
  legal.find((a) => a.type === "choose_option" && a.optionId === id);

describe("Anansi: while the Corp arranges the top 5 cards of R&D, the Runner and a spectator cannot tell which card went where (CR 8.3.3, 4.8.7, 10.2.2a)", () => {
  const LOOKED = [
    "ice-wall-1",
    "enigma-1",
    "pad-campaign-1",
    "hostile-takeover-1",
    "priority-requisition-1",
  ] as const;
  const REORDERED = [
    "priority-requisition-1",
    "pad-campaign-1",
    "ice-wall-1",
    "hostile-takeover-1",
    "enigma-1",
  ] as const;
  const viewers = ["runner", "spectator"] as const;

  /**
   * The Runner's first action of turn 1: Anansi unrezzed protecting HQ, R&D's
   * top 5 cards Ice Wall, Enigma, PAD Campaign, Hostile Takeover and Priority
   * Requisition (Hedge Fund, dealt on top, was the Corp's turn-1 draw), and
   * five Sure Gambles in the grip so the Runner survives Anansi's 4 net
   * damage.
   */
  function build(): GameState {
    let s = newGame({
      hq: ["anansi"],
      rd: ["hedge-fund", ...LOOKED.map((id) => id.replace(/-1$/, ""))],
      grip: [
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = corpInstall(s, "anansi-1", { ice: "hq" });
    // Anansi's rez cost is 8; how the Corp got the credits is not what this
    // test is about.
    s.corp.credits = 10;
    s = toRunnerAction(s);
    if (s.corp.deck.slice(0, 5).join() !== LOOKED.join()) {
      throw new Error(`setup: R&D starts ${s.corp.deck.join(", ")}`);
    }
    return s;
  }

  /**
   * The Runner runs HQ; the Corp rezzes Anansi on approach and arranges the
   * looked-at cards picking them in `order`; both decline to draw; the
   * Runner breaks nothing and jacks out when offered.
   */
  const runPicking =
    (order: readonly string[]): Pick =>
    (s, legal) => {
      if (!s.run) {
        return legal.find((a) => a.type === "basic_run" && a.serverId === "hq");
      }
      if (s.pendingChoice) {
        for (const id of order) {
          const found = chooseOption(legal, `rd-arrange:${id}`);
          if (found) return found;
        }
        return chooseOption(legal, "decline");
      }
      return (
        legal.find((a) => a.type === "rez_ice" && a.cardId === "anansi-1") ??
        legal.find((a) => a.type === "jack_out") ??
        legal.find((a) => a.type === "continue_run")
      );
    };

  const defsOnTop = (s: GameState) =>
    s.corp.deck.slice(0, 5).map((id) => s.cards[id]?.defId);
  const defsOf = (order: readonly string[]) =>
    order.map((id) => id.replace(/-1$/, ""));

  it("control: R&D's top 5 cards end in the order the Corp picked, first pick on top, in each of the two games (CR 8.3.3)", () => {
    const a = walk(build(), viewers, runPicking(LOOKED));
    const b = walk(build(), viewers, runPicking(REORDERED));
    // Each option reads "Place <card> on top next": the first pick is the
    // top card.
    expect(defsOnTop(a.end), "first game: R&D's top 5").toEqual(defsOf(LOOKED));
    expect(defsOnTop(b.end), "second game: R&D's top 5").toEqual(
      defsOf(REORDERED),
    );
    // The subroutine resolved inside the run, which the Runner left.
    expect(a.end.run).toBeNull();
    expect(a.end.activeSide).toBe("runner");
  });

  it("the Runner and a spectator get the same views at every stop, from the run on HQ through Anansi's arrangement to the Runner's next action, whichever order the Corp picks (CR 8.3.3, 10.2.2a, 10.2.3a)", () => {
    const a = walk(build(), viewers, runPicking(LOOKED));
    const b = walk(build(), viewers, runPicking(REORDERED));
    for (const viewer of viewers) {
      const x = a.views.get(viewer)!;
      const y = b.views.get(viewer)!;
      expect(stops(x), `${viewer}: the stops`).toEqual(stops(y));
      expect(x, `${viewer}: the views`).toEqual(y);
    }
  });
});
