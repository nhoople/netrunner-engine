/**
 * Himitsu-Bako returns itself to HQ and the program hosted on it is trashed
 * (written from the rules and the printed text alone).
 *
 * Himitsu-Bako: "1[credit]: Add Himitsu-Bako to HQ."
 * Pichação: "Install only on a piece of ice."
 *
 * CR 1.13.13: "If a host card changes zones ... all objects hosted on that
 * card ... are trashed during the next checkpoint. This cannot be
 * prevented." CR 8.5.1b: a card added to HQ stops being installed, and a
 * card in HQ is not rezzed. CR 5.6.2a: in the Corp's action phase a paid
 * ability window occurs before each action, where the Corp may use a paid
 * ability.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

describe("Himitsu-Bako added to HQ trashes the program hosted on it (Himitsu-Bako, CR 1.13.13, 8.5.1b, 5.6.2a)", () => {
  it("the Corp pays 1 credit: Himitsu-Bako is in HQ, not installed and not rezzed, HQ has no ice, and Pichação is in the heap", () => {
    // Turn 1: the Corp installs Himitsu-Bako protecting HQ; the Runner runs
    // HQ, the Corp rezzes it on approach and it ends the run; the Runner
    // installs Pichação on it.
    let s = newGame({ hq: ["himitsu-bako"], grip: ["pichacao"] });
    s = corpInstall(s, "himitsu-bako-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["himitsu-bako-1"] });
    s = passRun(s);
    s = act(s, {
      type: "basic_install",
      cardId: "pichacao-1",
      destination: { kind: "host_ice", iceId: "himitsu-bako-1" },
    });
    expect(s.cards["himitsu-bako-1"]!.rezzed).toBe(true);
    expect(s.cards["pichacao-1"]!.hostId).toBe("himitsu-bako-1");
    expect(s.runner.installed).toContain("pichacao-1");

    // Turn 2: the Corp takes a credit; in the paid ability window of its
    // action phase that follows, it uses Himitsu-Bako.
    s = toCorpAction(endTurn(s));
    s = must(s, { type: "basic_gain_credit" });
    const ability = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "himitsu-bako-1",
    );
    expect(ability).toBeDefined();
    const before = snapshot(s);
    s = must(s, ability!);

    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.himitsu-bako-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "servers.hq.ice": { from: ["himitsu-bako-1"], to: [] },
      "cards.pichacao-1.zone": { to: "runner:heap" },
    });
    expect(s.corp.hand).toContain("himitsu-bako-1");
    expect(s.cards["himitsu-bako-1"]!.rezzed).toBe(false);
    expect(s.runner.discardPile).toContain("pichacao-1");
    expect(s.runner.installed).not.toContain("pichacao-1");
    expect(s.runner.hand).not.toContain("pichacao-1");
  });
});
