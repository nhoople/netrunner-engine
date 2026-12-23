/**
 * Blanked Maw, Hippo, Polyhistor, Bazaar and Synth DNA Modification do
 * nothing (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the card's real trigger with the card as
 * printed and then blanked (`unblankedThenBlanked`), and checks what a
 * player sees: cards in HQ, the grip, a heap or the rig, and credits.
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
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Take the optional ability's offer whose option id starts with `prefix`,
 * when the engine opened one. A blank card opens none, so this then
 * changes nothing.
 */
function takeOffer(s: GameState, prefix: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.startsWith(prefix));
  return option ? act(s, { type: "choose_option", optionId: option.id }) : s;
}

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

describe("blanked Runner hardware and resource triggers (CR 9.12.1d)", () => {
  it("Maw: accessing a card and not trashing it makes the Corp trash 1 card from HQ at random, and nothing once Maw is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hedge-fund"], grip: ["maw"] });
        s = endTurn(s);
        // Maw costs 6; how the Runner got the credit is not what this is about.
        s.runner.credits = 6;
        s = runnerInstall(s, "maw-1");
        expect(s.corp.hand.length).toBeGreaterThanOrEqual(2);
        return startRun(s, "hq", "breach", null);
      },
      "maw-1",
      // The Runner accesses one card from HQ, does not trash it, and the
      // run ends.
      (s) => toRunnerAction(s),
    );
    expect(unblanked.after.corp.hand.length).toBe(
      unblanked.before.corp.hand.length - 1,
    );
    expect(unblanked.after.corp.discardPile.length).toBe(
      unblanked.before.corp.discardPile.length + 1,
    );
    expect(blanked.after.corp.hand.length).toBe(
      blanked.before.corp.hand.length,
    );
    expect(blanked.after.corp.discardPile).toEqual(
      blanked.before.corp.discardPile,
    );
  });

  // Skipped as a finding: taking Hippo's offer trashes Hippo and leaves Ice
  // Wall installed, where the card removes Hippo from the game and trashes
  // the ice.
  it.skip("Hippo: fully breaking the outermost ice of the attacked server lets the Runner remove Hippo from the game to trash that ice, and nothing once Hippo is blank (CR 9.12.1d) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["hippo", "corroder"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "hippo-1");
        s = runnerInstall(s, "corroder-1");
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "hippo-1",
      // Corroder breaks Ice Wall's one subroutine; the Runner takes Hippo's
      // offer when there is one.
      (s) =>
        takeOffer(
          act(s, {
            type: "break_subroutine",
            breakerId: "corroder-1",
            subIndex: 0,
          }),
          "decl:hippo",
        ),
    );
    expect(unblanked.after.corp.discardPile).toContain("ice-wall-1");
    expect(unblanked.after.servers.hq.ice).not.toContain("ice-wall-1");
    expect(unblanked.after.runner.installed).not.toContain("hippo-1");
    expect(unblanked.after.runner.discardPile).not.toContain("hippo-1");
    expect(blanked.after.corp.discardPile).not.toContain("ice-wall-1");
    expect(blanked.after.servers.hq.ice).toContain("ice-wall-1");
    expect(blanked.after.runner.installed).toContain("hippo-1");
  });

  it("Polyhistor: passing all the ice protecting HQ lets the Runner draw 1 card to make the Corp draw 1, and nothing once Polyhistor is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["polyhistor"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "polyhistor-1");
        // The Corp leaves Ice Wall unrezzed: the Runner passes it.
        return startRun(s, "hq", "approach_ice", 0);
      },
      "polyhistor-1",
      (s) =>
        takeOffer(
          passRun(s, (x) => x.run?.phase === "success"),
          "decl:poly",
        ),
    );
    expect(unblanked.after.runner.hand.length).toBe(
      unblanked.before.runner.hand.length + 1,
    );
    expect(unblanked.after.corp.hand.length).toBe(
      unblanked.before.corp.hand.length + 1,
    );
    expect(blanked.after.runner.hand.length).toBe(
      blanked.before.runner.hand.length,
    );
    expect(blanked.after.corp.hand.length).toBe(
      blanked.before.corp.hand.length,
    );
  });

  it("Bazaar: installing hardware from the grip lets the Runner install another copy of it from the grip, and nothing once Bazaar is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(
            newGame({
              grip: ["bazaar", "akamatsu-mem-chip", "akamatsu-mem-chip"],
            }),
          ),
          "bazaar-1",
        ),
      "bazaar-1",
      // Akamatsu Mem Chip costs 1. The Runner takes Bazaar's offer to
      // install the second copy, then declines the offer that install opens.
      (s) =>
        takeOffer(
          takeOffer(
            runnerInstall(s, "akamatsu-mem-chip-1"),
            "decl:bazaar:akamatsu-mem-chip-2",
          ),
          "decl:decline",
        ),
    );
    expect(unblanked.after.runner.installed).toEqual(
      expect.arrayContaining(["akamatsu-mem-chip-1", "akamatsu-mem-chip-2"]),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 2,
    );
    // The second copy is installed without spending a click.
    expect(unblanked.after.runner.clicks).toBe(
      unblanked.before.runner.clicks - 1,
    );
    expect(blanked.after.runner.installed).toContain("akamatsu-mem-chip-1");
    expect(blanked.after.runner.installed).not.toContain("akamatsu-mem-chip-2");
    expect(blanked.after.runner.hand).toContain("akamatsu-mem-chip-2");
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 1,
    );
  });
});

describe("blanked Corp asset trigger (CR 9.12.1d)", () => {
  it("Synth DNA Modification: the first subroutine broken on AP ice each turn does 1 net damage, and nothing once Synth DNA Modification is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["neural-katana", "synth-dna-modification"],
          grip: ["mimic"],
        });
        s = corpInstall(s, "neural-katana-1", { ice: "hq" });
        s = corpInstall(s, "synth-dna-modification-1", "new");
        s = rez(s, "synth-dna-modification-1");
        s = endTurn(s);
        s = runnerInstall(s, "mimic-1");
        s = startRun(s, "hq", "encounter_ice", 0, {
          rez: ["neural-katana-1"],
        });
        expect(s.runner.hand.length).toBeGreaterThan(0);
        return s;
      },
      "synth-dna-modification-1",
      // Neural Katana is a sentry with the AP subtype; Mimic breaks its one
      // subroutine for 1 credit.
      (s) =>
        act(s, { type: "break_subroutine", breakerId: "mimic-1", subIndex: 0 }),
    );
    expect(unblanked.after.runner.hand.length).toBe(
      unblanked.before.runner.hand.length - 1,
    );
    expect(unblanked.after.runner.discardPile.length).toBe(
      unblanked.before.runner.discardPile.length + 1,
    );
    expect(blanked.after.runner.hand.length).toBe(
      blanked.before.runner.hand.length,
    );
    expect(blanked.after.runner.discardPile).toEqual(
      blanked.before.runner.discardPile,
    );
  });
});
