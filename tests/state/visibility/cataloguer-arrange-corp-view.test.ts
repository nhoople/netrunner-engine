/**
 * Cataloguer: the Runner arranges the top 4 cards of R&D, an opponent's
 * deck. The Corp cannot look at the set-aside cards while the Runner
 * arranges them, and neither can a spectator: each gets the same view at
 * every stop whichever order the Runner picks, and no view of theirs names
 * any of the four cards.
 *
 * Cataloguer: "When you install this hardware, load 2 power counters onto
 * it. When it is empty, trash it. Whenever you make a successful run on
 * R&D, instead of breaching R&D, you may remove 1 hosted power counter to
 * look at the top 4 cards of R&D and arrange them in any order."
 *
 * CR 8.3.3: the player "sets aside the appropriate number of cards
 * facedown, secretly puts them in the order of their choice, and returns
 * them to the top of that deck. They do not declare which cards moved to
 * which locations. All of the arranged cards become new objects after they
 * are arranged". CR 8.3.3a: "If the player is arranging an opponent's deck,
 * that opponent cannot look at the set-aside cards during this process."
 * CR 4.8.7: facedown set-aside cards in one group "are not ordered and can
 * be freely arranged by their controller". CR 10.2.2a: hidden information
 * includes "cards in HQ or R&D"; CR 10.2.3a: a spectator sees open
 * information only.
 *
 * Set up by legal moves and stepped with `applyAction` on actions
 * `legalActions` lists; each seat's whole `getPublicView` is recorded at
 * every stop and compared across the two games, which differ only in the
 * order the Runner picks.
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
import { newGame, runnerInstall, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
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

describe("Cataloguer: while the Runner arranges the top 4 cards of R&D, the Corp and a spectator cannot look at them or tell which card went where (CR 8.3.3, 8.3.3a, 10.2.2a)", () => {
  const LOOKED = [
    "ice-wall-1",
    "enigma-1",
    "pad-campaign-1",
    "hostile-takeover-1",
  ] as const;
  const REORDERED = [
    "hostile-takeover-1",
    "pad-campaign-1",
    "ice-wall-1",
    "enigma-1",
  ] as const;
  const TITLES = ["Ice Wall", "Enigma", "PAD Campaign", "Hostile Takeover"];
  const viewers = ["corp", "spectator"] as const;
  const defsOf = (order: readonly string[]) =>
    order.map((id) => id.replace(/-1$/, ""));

  /**
   * The Runner's second action of turn 1, Cataloguer installed with its 2
   * power counters, R&D's top 4 cards Ice Wall, Enigma, PAD Campaign and
   * Hostile Takeover (Hedge Fund, dealt on top, was the Corp's turn-1 draw).
   * None of the four is in HQ or installed, so a Corp view that names one
   * names a set-aside card.
   */
  function build(): GameState {
    let s = newGame({
      grip: ["cataloguer"],
      rd: ["hedge-fund", ...defsOf(LOOKED)],
    });
    s = runnerInstall(toRunnerAction(s), "cataloguer-1");
    s = toRunnerAction(s);
    if (s.corp.deck.slice(0, 4).join() !== LOOKED.join()) {
      throw new Error(`setup: R&D starts ${s.corp.deck.join(", ")}`);
    }
    return s;
  }

  /**
   * The Runner runs R&D, takes Cataloguer's arrangement instead of the
   * breach, and picks the looked-at cards in `order`; every other window
   * is passed and the run goes on when offered to jack out.
   */
  const runPicking =
    (order: readonly string[]): Pick =>
    (s, legal) => {
      if (!s.run) {
        return legal.find((a) => a.type === "basic_run" && a.serverId === "rd");
      }
      if (s.pendingChoice) {
        for (const id of order) {
          const found = chooseOption(legal, `rd-arrange:${id}`);
          if (found) return found;
        }
        return chooseOption(legal, "arrange");
      }
      return legal.find((a) => a.type === "continue_run");
    };

  const defsOnTop = (s: GameState) =>
    s.corp.deck.slice(0, 4).map((id) => s.cards[id]?.defId);

  it("control: R&D's top 4 cards end in the order the Runner picked, first pick on top, in each of the two games (CR 8.3.3)", () => {
    const a = walk(build(), viewers, runPicking(LOOKED));
    const b = walk(build(), viewers, runPicking(REORDERED));
    // Each option reads "Place <card> on top next": the first pick is the
    // top card.
    expect(defsOnTop(a.end), "first game: R&D's top 4").toEqual(defsOf(LOOKED));
    expect(defsOnTop(b.end), "second game: R&D's top 4").toEqual(
      defsOf(REORDERED),
    );
    // Instead of breaching R&D: the run is over and nothing was accessed.
    expect(a.end.run).toBeNull();
    expect(a.end.activeSide).toBe("runner");
  });

  it("the Corp and a spectator get the same views at every stop, from the run on R&D through Cataloguer's arrangement to the Runner's next action, whichever order the Runner picks (CR 8.3.3, 8.3.3a, 10.2.3a)", () => {
    const a = walk(build(), viewers, runPicking(LOOKED));
    const b = walk(build(), viewers, runPicking(REORDERED));
    for (const viewer of viewers) {
      const x = a.views.get(viewer)!;
      const y = b.views.get(viewer)!;
      expect(stops(x), `${viewer}: the stops`).toEqual(stops(y));
      expect(x, `${viewer}: the views`).toEqual(y);
    }
  });

  it("no view the Corp or a spectator gets at any stop of the arrangement, before or after the Runner's first pick, names any of the four set-aside cards (CR 8.3.3a, 10.2.3a)", () => {
    const { views } = walk(build(), viewers, runPicking(REORDERED));
    for (const viewer of viewers) {
      const seen = views.get(viewer)!;
      // The arrangement was reached: the Runner's choice was open.
      expect(
        seen.filter((v) => v.pendingChoice?.chooser === "runner").length,
        `${viewer}: the Runner's choices seen`,
      ).toBeGreaterThan(1);
      seen.forEach((view, stop) => {
        const text = JSON.stringify(view);
        expect(
          TITLES.filter((title) => text.includes(title)),
          `${viewer}: titles of the set-aside cards in the view at stop ${stop} (${view.timingKey})`,
        ).toEqual([]);
      });
    }
  });
});
