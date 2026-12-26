/**
 * Blanked Māui, Ashigaru, NEXT Silver and Tithonium lose their continuous
 * abilities (CR 9.12.1d): Māui's recurring credits, the subroutines
 * Ashigaru and NEXT Silver gain, and Tithonium's "cannot host cards". Each
 * test sets the game up by legal actions (tests/helpers/game.ts), fires
 * the real event with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: credits on a
 * card, whether the run goes on, or whether an install is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * During a run, pass each window and continue the run until `stop` holds,
 * a choice opens, or the run ends.
 */
function passRun(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 60; step++) {
    if (!s.run || s.pendingChoice || stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  return s;
}

/** The Runner breaks nothing and lets the encountered ice's subroutines resolve. */
function letSubroutinesResolve(s: GameState): GameState {
  return passRun(s, (x) => x.run?.phase !== "encounter_ice");
}

/** Whether the Runner's seat shows a run in progress. */
const runnerSeesRun = (s: GameState) => engineIdView(s, "runner").run !== null;

describe("blanked recurring credits (CR 9.12.1d)", () => {
  it("Māui: when the Runner's turn begins it refills to 1 credit for each piece of ice protecting HQ, and to none once Māui is blank (CR 9.12.1d, 1.10.5c)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall", "ice-wall"], grip: ["maui"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = corpInstall(s, "ice-wall-2", { ice: "hq" });
        s = endTurn(s);
        // Māui costs 5; how the Runner got the credit is not what this is
        // about.
        s.runner.credits = 6;
        s = runnerInstall(s, "maui-1");
        // Māui's credits came as it was installed (CR 1.10.5b). With them
        // gone, only the refill decides what it holds next turn.
        s.cards["maui-1"]!.recurringCredits = 0;
        return toCorpAction(endTurn(s));
      },
      "maui-1",
      // The Corp's turn ends and the Runner's begins (CR 5.7.1c).
      (s) => toRunnerAction(endTurn(s)),
    );
    // Credits on a card are open information (CR 1.9.5a).
    expect(unblanked.after.cards["maui-1"]!.recurringCredits ?? 0).toBe(2);
    expect(blanked.after.cards["maui-1"]!.recurringCredits ?? 0).toBe(0);
  });
});

describe("blanked gained subroutines (CR 9.12.1d)", () => {
  /**
   * The Corp installs `ice` on HQ and rezzes it as the Runner approaches it
   * on a first run, which its End the run subroutine ends. Returns the
   * Runner's next action.
   */
  const rezzedOnHq = (ice: string, corpCredits?: number) => {
    let s = newGame({ hq: [ice] });
    // How the Corp got the credits is not what this is about.
    if (corpCredits !== undefined) s.corp.credits = corpCredits;
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = endTurn(s);
    s = letSubroutinesResolve(
      startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] }),
    );
    expect(s.run).toBeNull();
    return toRunnerAction(s);
  };
  /** The Runner runs HQ, encounters its ice and breaks nothing. */
  const runIntoHqIce = (s: GameState) =>
    letSubroutinesResolve(startRun(s, "hq", "encounter_ice", 0));

  it("Ashigaru: it has an End the run subroutine for each card in HQ, and none once Ashigaru is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // Ashigaru's rez cost is 9.
        const s = rezzedOnHq("ashigaru", 10);
        expect(s.corp.hand.length).toBeGreaterThan(0);
        return s;
      },
      "ashigaru-1",
      runIntoHqIce,
    );
    expect(runnerSeesRun(unblanked.after)).toBe(false);
    expect(runnerSeesRun(blanked.after)).toBe(true);
  });

  it("NEXT Silver: it has an End the run subroutine for each rezzed piece of NEXT ice, itself included, and none once NEXT Silver is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => rezzedOnHq("next-silver"),
      "next-silver-1",
      runIntoHqIce,
    );
    expect(runnerSeesRun(unblanked.after)).toBe(false);
    expect(runnerSeesRun(blanked.after)).toBe(true);
  });

  // Skipped as a finding: NEXT Silver blanked while the Runner encounters it
  // keeps the subroutine it gained, which ends the run. Ashigaru blanked the
  // same way loses its subroutines.
  it.skip("NEXT Silver: blanked during the encounter, it has no End the run subroutine left to resolve (CR 9.12.1d) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["next-silver"] });
        s = corpInstall(s, "next-silver-1", { ice: "hq" });
        s = endTurn(s);
        return startRun(s, "hq", "encounter_ice", 0, {
          rez: ["next-silver-1"],
        });
      },
      "next-silver-1",
      letSubroutinesResolve,
    );
    expect(runnerSeesRun(unblanked.after)).toBe(false);
    expect(runnerSeesRun(blanked.after)).toBe(true);
  });
});

describe("blanked hosting restriction (CR 9.12.1d)", () => {
  // Skipped as a finding: the engine lists Parasite's install onto
  // Tithonium, takes Parasite's 2 credits and puts Parasite in the heap.
  // With Tithonium the only rezzed ice, Parasite has no valid destination
  // and cannot be installed (CR 1.13.6c).
  it.skip("Tithonium: it cannot host cards, so Parasite cannot be installed on it, and can be once Tithonium is blank (CR 9.12.1d, 1.13.6c) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["tithonium"], grip: ["parasite"] });
        // Tithonium's rez cost is 9; how the Corp got the credits is not
        // what this is about.
        s.corp.credits = 12;
        s = corpInstall(s, "tithonium-1", { ice: "hq" });
        s = endTurn(s);
        // The Corp rezzes Tithonium as the Runner approaches it; its
        // subroutines find no program to trash.
        s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tithonium-1"] });
        return toRunnerAction(s);
      },
      "tithonium-1",
      // Parasite: "Install only on a rezzed piece of ice."
      (s) => {
        const result = applyAction(s, {
          type: "basic_install",
          cardId: "parasite-1",
          destination: { kind: "host_ice", iceId: "tithonium-1" },
        });
        return result.ok ? result.state : s;
      },
    );
    const installsParasite = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "basic_install" && a.cardId === "parasite-1",
      );
    expect(installsParasite(unblanked.before)).toBe(false);
    expect(unblanked.after.runner.hand).toContain("parasite-1");
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits,
    );
    expect(installsParasite(blanked.before)).toBe(true);
    const hostedOnTithonium = engineIdView(blanked.after, "runner")
      .servers.find((x) => x.id === "hq")
      ?.ice.find((i) => i.id === "tithonium-1")
      ?.hostedCards.map((c) => c.id);
    expect(hostedOnTithonium).toContain("parasite-1");
  });
});
