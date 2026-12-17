/**
 * Lab Dog's "The Runner trashes an installed piece of hardware" is a trash
 * the Runner carries out, so Death and Taxes sees the Runner trash an
 * installed card.
 *
 * Lab Dog: "[subroutine] The Runner trashes an installed piece of
 * hardware. Trash Lab Dog."
 * Death and Taxes: "Whenever the Runner installs a card or trashes an
 * installed card, you may gain 1[credit]."
 *
 * CR 1.14.5: a player the text names carries out that part of the effect.
 * CR 1.14.5a: a condition about an effect a player performs is met only
 * when that player carries it out.
 */
import { describe, expect, it } from "vitest";
import {
  corpInstall,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

describe("Lab Dog makes the Runner trash their hardware, which Death and Taxes counts as the Runner trashing an installed card (CR 1.14.5, 1.14.5a)", () => {
  it("the Runner's only hardware goes to the heap, Lab Dog to Archives, and the Corp gains 1 (5 -> 6)", () => {
    let s = newGame({
      hq: ["lab-dog", "death-and-taxes"],
      grip: ["detente"],
    });
    s = corpInstall(s, "lab-dog-1", { ice: "hq" });
    s = toRunnerAction(s);
    // Installed before Death and Taxes is active, so that install gains nothing.
    s = runnerInstall(s, "detente-1");
    s = toCorpAction(s);
    s = play(s, "death-and-taxes-1");
    expect(s.corp.playArea).toContain("death-and-taxes-1");

    // The Corp rezzes Lab Dog as the Runner approaches it; the Runner
    // breaks nothing.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["lab-dog-1"] });
    expect(s.cards["lab-dog-1"]!.rezzed).toBe(true);
    expect(s.runner.installed).toEqual(["detente-1"]);
    expect(s.corp.credits).toBe(5);

    const before = snapshot(s);
    s = passRun(s);

    expectStateDelta(before, s, {
      "corp.credits": { from: 5, to: 6 },
      "cards.detente-1.zone": { from: "runner:installed", to: "runner:heap" },
      "cards.lab-dog-1.zone": { from: "server:hq:ice", to: "corp:archives" },
    });
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["detente-1"]);
    expect(s.corp.discardPile).toEqual(["lab-dog-1"]);
    expect(s.servers.hq!.ice).toEqual([]);
    // Death and Taxes is still the active current.
    expect(s.corp.playArea).toContain("death-and-taxes-1");
  });
});
