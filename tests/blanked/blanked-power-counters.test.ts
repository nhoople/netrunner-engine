/**
 * Blanked Environmental Testing, Alix T4LB07, Working Prototype, Envelopment
 * and Cybersand Harvester place no counters or credits and trigger nothing
 * (CR 9.12.1d, 9.1.9a). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: counters, credits, cards and zones.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { startRunAt } from "../helpers/setup.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Play the run on passively, as `toRunnerAction` does, but steal an agenda
 * the Runner accesses (CR 7.5.1): `toRunnerAction` stops at a steal.
 */
function stealingToRunnerAction(s: GameState): GameState {
  for (let step = 0; step < 100; step++) {
    if (!s.run && !s.pendingChoice) return toRunnerAction(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("the run did not end");
}

/** Power counters on a card: open to both players (CR 1.9.5a, 10.2.3a). */
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

describe("blanked power counters (CR 9.12.1d)", () => {
  it("Environmental Testing: the fourth program or hardware install trashes it and gains 9 credits, and nothing once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({
            grip: [
              "environmental-testing",
              "spy-camera",
              "spy-camera",
              "spy-camera",
            ],
          }),
        );
        s = runnerInstall(s, "environmental-testing-1");
        // Marjanah (the Runner's starting program) and Spy Camera cost 0.
        s = runnerInstall(s, "runner-program-1");
        s = runnerInstall(s, "spy-camera-1");
        s = runnerInstall(s, "spy-camera-2");
        expect(power(s, "environmental-testing-1")).toBe(3);
        return toRunnerAction(endTurn(s));
      },
      "environmental-testing-1",
      (s) => runnerInstall(s, "spy-camera-3"),
    );
    expect(unblanked.after.runner.discardPile).toContain(
      "environmental-testing-1",
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 9,
    );
    expect(blanked.after.runner.installed).toContain("environmental-testing-1");
    expect(power(blanked.after, "environmental-testing-1")).toBe(3);
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  it("Alix T4LB07: installing a card places 1 power counter on it, and nothing once Alix is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["alix-t4lb07", "pad-campaign"] });
        s = corpInstall(s, "alix-t4lb07-1", "new");
        s = rez(s, "alix-t4lb07-1");
        expect(power(s, "alix-t4lb07-1")).toBe(0);
        return s;
      },
      "alix-t4lb07-1",
      (s) => corpInstall(s, "pad-campaign-1", "new"),
    );
    expect(power(unblanked.after, "alix-t4lb07-1")).toBe(1);
    expect(power(blanked.after, "alix-t4lb07-1")).toBe(0);
  });

  it("Working Prototype: rezzing a card places 1 power counter on it, and nothing once it is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["working-prototype", "pad-campaign"] });
        s = corpInstall(s, "working-prototype-1", "new");
        // "(including this asset)": its own rez places the first counter.
        s = rez(s, "working-prototype-1");
        expect(power(s, "working-prototype-1")).toBe(1);
        return corpInstall(s, "pad-campaign-1", "new");
      },
      "working-prototype-1",
      (s) => rez(s, "pad-campaign-1"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["pad-campaign-1"]!.rezzed).toBe(true);
    }
    expect(power(unblanked.after, "working-prototype-1")).toBe(2);
    expect(power(blanked.after, "working-prototype-1")).toBe(1);
  });

  it("Envelopment: rezzing it places 4 power counters and it gains an End the run subroutine for each, and neither once it is blank (CR 9.12.1d, 9.1.9a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hostile-takeover", "envelopment"] });
        s = corpInstall(s, "hostile-takeover-1", "new");
        const remote = serverOf(s, "hostile-takeover-1");
        s = corpInstall(s, "envelopment-1", { ice: remote });
        // The Corp clicks for its third credit: 6, enough for the rez (5).
        return toRunnerAction(endTurn(s));
      },
      "envelopment-1",
      (s) => {
        const remote = serverOf(s, "hostile-takeover-1");
        s = startRunAt(s, remote, "encounter_ice", 0, {
          rez: ["envelopment-1"],
        });
        // The Runner breaks nothing; the subroutines resolve, and an
        // unended run goes on to the breach, where the Runner steals.
        return stealingToRunnerAction(s);
      },
    );
    expect(power(unblanked.after, "envelopment-1")).toBe(4);
    expect(power(blanked.after, "envelopment-1")).toBe(0);
    // Its first subroutine is "End the run": the agenda is not reached.
    expect(unblanked.after.runner.scoreArea).not.toContain(
      "hostile-takeover-1",
    );
    // A blank Envelopment has no subroutines: the Runner steals.
    expect(blanked.after.runner.scoreArea).toContain("hostile-takeover-1");
  });

  it("Cybersand Harvester: rezzing a piece of ice places 2 credits on it, and nothing once it is blank (CR 9.12.1d)", () => {
    const hosted = (s: GameState) =>
      getPublicView(s, "runner")
        .servers.flatMap((sv) => sv.root)
        .find((c) => c.title === "Cybersand Harvester")?.hostedCredits ?? 0;
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["cybersand-harvester", "ice-wall"] });
        s = corpInstall(s, "cybersand-harvester-1", "new");
        s = rez(s, "cybersand-harvester-1");
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        return toRunnerAction(endTurn(s));
      },
      "cybersand-harvester-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["ice-wall-1"]!.rezzed).toBe(true);
    }
    expect(hosted(unblanked.after)).toBe(2);
    expect(hosted(blanked.after)).toBe(0);
  });
});
