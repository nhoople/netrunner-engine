/**
 * Snitch (the Runner's) and Midori (the Corp's) both meet their trigger
 * condition when the Runner approaches a piece of ice (CR 6.9.2a). Both
 * become pending in the same reaction window (CR 10.3.1a, 9.6.4), which
 * gives the active player, the Runner, priority first (CR 9.2.8b). Each
 * player triggers their own; each resolves once (CR 9.6.8a, 9.6.9d), and
 * the ice Midori swaps in does not meet the approach condition again
 * (CR 6.2.7b). Written from the rules and the printed text alone
 * (TL-backfill-6); the game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

// Snitch: "Once per run, you may expose an unrezzed piece of ice when you
// approach it. You may then jack out."
// Midori: "Whenever the Runner approaches a piece of ice protecting this
// server, you may swap that ice with 1 piece of ice from HQ. (The new ice
// is installed unrezzed.) If you do, the Runner may jack out. Use this
// ability only once per run."

function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Midori, rezzed, in the root of HQ; unrezzed Ice Wall protects HQ; Enigma
 * is in HQ. The Runner has Snitch installed and runs HQ. Returns the state
 * at the first choice the approach opens.
 */
function approachIceWall(): GameState {
  let s = newGame({ hq: ["ice-wall", "midori", "enigma"], grip: ["snitch"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "midori-1", { root: "hq" });
  s = rez(s, "midori-1");
  s = endTurn(s);
  s = runnerInstall(s, "snitch-1");
  s = toRunnerAction(s);
  s = apply(s, { type: "basic_run", serverId: "hq" });
  return walkToChoice(s);
}

/** Pass on through the run until a choice opens, the Runner is past the ice, or the run ends. */
function walkToChoice(s: GameState): GameState {
  for (let i = 0; i < 30 && s.run; i++) {
    if (s.pendingChoice) return s;
    if (s.run.phase === "movement") return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = apply(s, next);
  }
  return s;
}

/** Corp cards the Runner has shown to the Corp: here only Snitch exposes a card (CR 1.21.3). */
const exposures = (s: GameState) =>
  engineIdView(s, "corp").reveals.filter(
    (r) => r.by === "corp" && r.revealedBy === "runner",
  );

describe("Snitch and Midori both trigger on the approach to the same ice, and each resolves once (CR 9.2.8b, 9.6.4, 10.3.1a, 9.6.9d, 6.2.7b)", () => {
  it("the Runner is offered Snitch first, then the Corp Midori; each resolves once, and neither is offered again for the ice swapped in", () => {
    let s = approachIceWall();
    // The Runner, the active player, has priority first (CR 9.2.8b).
    expect(s.pendingChoice?.sourceId).toBe("snitch-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const expose = s.pendingChoice!.options.find((o) => o.id !== "decline");
    s = apply(s, { type: "choose_option", optionId: expose!.id });
    expect(exposures(s)).toHaveLength(1);
    expect(exposures(s)[0]!.cards.map((c) => c.defId)).toEqual(["ice-wall"]);
    // "You may then jack out.": the Runner continues.
    s = apply(s, { type: "choose_option", optionId: "continue" });

    s = walkToChoice(s);
    expect(s.pendingChoice?.sourceId).toBe("midori-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = apply(s, { type: "choose_option", optionId: "enigma-1" });
    // "If you do, the Runner may jack out.": the Runner continues.
    s = apply(s, { type: "choose_option", optionId: "continue" });
    const hq = () =>
      engineIdView(s, "runner").servers.find((x) => x.id === "hq")!;
    expect(hq().ice.map((i) => i.id)).toEqual(["enigma-1"]);
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:hq");

    // On through the approach to the Movement Phase: neither is offered
    // again.
    s = walkToChoice(s);
    expect(s.pendingChoice?.sourceId).toBeUndefined();
    expect(exposures(s)).toHaveLength(1);
    expect(engineIdView(s, "runner").run?.phase).toBe("movement");
  });

  it("the Runner declines Snitch: the Corp is still offered Midori, and Snitch is not offered for the ice swapped in (CR 9.2.8e, 6.2.7b)", () => {
    let s = approachIceWall();
    expect(s.pendingChoice?.sourceId).toBe("snitch-1");
    s = apply(s, { type: "choose_option", optionId: "decline" });
    s = walkToChoice(s);
    expect(s.pendingChoice?.sourceId).toBe("midori-1");
    s = apply(s, { type: "choose_option", optionId: "enigma-1" });
    s = apply(s, { type: "choose_option", optionId: "continue" });
    s = walkToChoice(s);
    expect(s.pendingChoice?.sourceId).toBeUndefined();
    expect(exposures(s)).toHaveLength(0);
    expect(engineIdView(s, "runner").run?.phase).toBe("movement");
  });
});

describe("Snitch, once per run", () => {
  const offered = (s: GameState) =>
    s.pendingChoice?.sourceId === "snitch-1"
      ? s.pendingChoice.options.map((o) => o.id)
      : null;

  /** Two unrezzed ice protect HQ and the Runner has Snitch. */
  function behindTwoIce(): GameState {
    let s = newGame({ hq: ["ice-wall", "enigma"], grip: ["snitch"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    return runnerInstall(endTurn(s), "snitch-1");
  }

  const run: Action = { type: "basic_run", serverId: "hq" };
  const isOffered = (s: GameState) => offered(s) !== null;

  it("used on the first ice, not offered on the second, and offered again in the next run", () => {
    let s = walk(act(behindTwoIce(), run), isOffered);
    s = takeOffer(takeOffer(s, "snitch-expose"), "continue");
    s = walk(s, (x) => isOffered(x) || !x.run);
    expect(offered(s)).toBeNull();
    s = walk(act(s, run), (x) => isOffered(x) || !x.run);
    expect(offered(s)).toContain("snitch-expose");
  });

  it("not offered for ice that is already rezzed", () => {
    let s = walk(act(behindTwoIce(), run), isOffered);
    s = declineOffer(s);
    s = walk(s, (x) => x.timingKey === "run.encounterPaw", {
      rez: ["ice-wall-1"],
    });
    s = walk(s, (x) => isOffered(x) || !x.run);
    s = walk(
      act(s, run),
      (x) => isOffered(x) || x.timingKey === "run.encounterPaw",
    );
    expect(offered(s)).toBeNull();
    expect(s.run).toMatchObject({ attackedServerId: "hq" });
  });
});
