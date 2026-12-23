/**
 * A deva's swap ability does not tell the Corp or a spectator how many
 * devas the grip holds.
 *
 * Aghora, Sadyojata and Vamadeva (icebreaker programs, subtype deva) each
 * print "2[credit]: Swap this program with a deva program from your grip."
 *
 * CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 * CR 10.2.2b: "A player cannot learn hidden information without the aid of
 * a game effect, rule, or another player verbally communicating the
 * information." Whether the game stops and waits for the Runner is seen by
 * every seat, so it must not depend on how many devas the grip holds.
 * CR 8.8.4b: in a swap between zones where one card is installed, "The
 * other card becomes installed in the exact position the first card
 * occupied".
 *
 * Form: two games that differ only in the definition of one grip card,
 * given the same id (`hidden-card`) in each: Vamadeva (a second deva) or
 * Corroder (an icebreaker that is not a deva). The grip is otherwise
 * Sadyojata, and the same size. Aghora is installed by a legal install,
 * then the Runner takes a credit, uses Aghora's swap ability and swaps it
 * with Sadyojata, stepped with `applyAction` on actions `legalActions`
 * lists. The Corp's and the spectator's whole `getPublicView` is recorded
 * at every stop to the Runner's next action.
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
import { putCard, setZone } from "../../helpers/setup.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const AGHORA = "aghora-1";
const SADYOJATA = "sadyojata-1";
/** A second deva. */
const DEVA = "vamadeva";
/** An icebreaker that is not a deva. */
const NOT_DEVA = "corroder";

/**
 * The Runner's action with Aghora installed and the grip exactly
 * Sadyojata and `defId` (as `hidden-card`).
 */
function build(defId: string): GameState {
  let s = newGame({ grip: ["aghora", "sadyojata"] });
  putCard(s, defId, "runner:grip", { id: HIDDEN });
  setZone(s, "runner:grip", [AGHORA, SADYOJATA, HIDDEN]);
  s = toRunnerAction(s);
  // Credits for Aghora's install cost (5) and its swap ability (2); how the
  // Runner came by them is not what the test is about.
  s.runner.credits = 9;
  s = runnerInstall(s, AGHORA);
  return toRunnerAction(s);
}

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * From the Runner's action: take a credit, use Aghora's swap ability once
 * when it is listed, pick Sadyojata when asked, pass every window, and stop
 * at the Runner's next action. Each viewer's view is recorded at every
 * stop, the first before the credit is taken.
 */
function walk(
  start: GameState,
  viewers: readonly Viewer[],
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  let used = false;
  record(s);
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    const atAction = s.timingKey === "runner.takeAction" && !s.pendingChoice;
    if (atAction && used) return { views, end: s };
    const swap = used
      ? undefined
      : legal.find((a) => a.type === "use_paid_ability" && a.cardId === AGHORA);
    const next =
      (atAction ? legal.find((a) => a.type === "basic_gain_credit") : swap) ??
      legal.find(
        (a) => a.type === "choose_option" && a.optionId.includes(SADYOJATA),
      ) ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    if (next === swap) used = true;
    s = hostStep(s, next);
    record(s);
  }
  throw new Error(
    `the Runner's next action was not reached (at ${s.timingKey})`,
  );
}

/** At each stop: the step, and who the game waits on for a decision. */
const stops = (views: readonly PublicView[]) =>
  views.map(
    (v) => `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"}`,
  );

describe("Devas: Aghora's swap does not tell the Corp or a spectator how many devas the grip holds (CR 10.2.2a, 10.2.2b)", () => {
  for (const [name, defId] of [
    ["one deva", NOT_DEVA],
    ["two devas", DEVA],
  ] as const) {
    it(`control (${name} in the grip): Aghora's swap costs 2 credits, installs Sadyojata and puts Aghora in the grip (Aghora, CR 8.8.4b)`, () => {
      const start = build(defId);
      const before = snapshot(start);
      const { end } = walk(start, ["runner"]);
      expectStateDelta(before, end, {
        // +1 for the click spent on a credit, -2 for the swap.
        "runner.credits": -1,
        [`cards.${SADYOJATA}.zone`]: {
          from: "runner:grip",
          to: "runner:installed",
        },
        [`cards.${AGHORA}.zone`]: {
          from: "runner:installed",
          to: "runner:grip",
        },
      });
      expect(end.cards[HIDDEN]?.zone).toBe("runner:grip");
    });
  }

  it("the Corp and a spectator see the same stops and the same views, start to end, whether the grip holds one deva or two, when Aghora swaps with Sadyojata", () => {
    const viewers = ["corp", "spectator"] as const;
    const one = walk(build(NOT_DEVA), viewers);
    const two = walk(build(DEVA), viewers);
    for (const viewer of viewers) {
      const a = one.views.get(viewer)!;
      const b = two.views.get(viewer)!;
      expect(stops(a), `${viewer}: the stops`).toEqual(stops(b));
      expect(a, `${viewer}: the views`).toEqual(b);
    }
  });
});
