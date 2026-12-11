/**
 * Hostage: "As an additional cost to play this event, spend [click]. Search
 * your stack for a connection, reveal it, and add it to your grip. You may
 * install that connection (paying its install cost). Shuffle your stack."
 *
 * The install is optional and goes through the install procedure, paying
 * the connection's install cost (CR 8.5.16d); if the Runner declines, the
 * connection stays in the grip. Hostage costs 1[credit] and 2 clicks (the
 * play and the additional [click]); Kati Jones, a connection, costs
 * 2[credit] to install.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { act, newGame, play, toRunnerAction } from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The open choice's options, as ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Hostage played and Kati Jones found, at the offer to install it. */
function hostage() {
  let s = newGame({
    grip: ["hostage"],
    stack: ["sure-gamble", "kati-jones", "sure-gamble"],
  });
  s = toRunnerAction(s);
  const before = snapshot(s);
  s = play(s, "hostage-1");
  const find = optionIds(s).find((o) => o.endsWith("kati-jones-1"));
  if (!find) throw new Error(`Kati Jones not offered: ${optionIds(s)}`);
  s = act(s, { type: "choose_option", optionId: find });
  return { before, s };
}

describe("Hostage adds the connection it finds to the grip, and the Runner may install it paying its install cost (CR 8.5.16d)", () => {
  it("the Runner installs Kati Jones, paying its 2[credit] install cost", () => {
    const { before, s: open } = hostage();
    expect(open.runner.hand).toContain("kati-jones-1");
    const install = optionIds(open).find((o) => o.startsWith("install"));
    expect(install).toBeDefined();
    const s = act(open, { type: "choose_option", optionId: install! });
    expect(s.runner.installed).toContain("kati-jones-1");
    expect(s.runner.hand).not.toContain("kati-jones-1");
    expect(s.runner.deck).not.toContain("kati-jones-1");
    // Hostage's 1[credit] and Kati Jones's 2[credit]; [click] and the extra [click].
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.clicks": -2,
    });
  });

  it("control: when the Runner declines to install Kati Jones, it stays in the grip and only Hostage is paid for", () => {
    const { before, s: open } = hostage();
    const decline = optionIds(open).find((o) => !o.startsWith("install"));
    expect(decline).toBeDefined();
    const s = act(open, { type: "choose_option", optionId: decline! });
    expect(s.runner.hand).toContain("kati-jones-1");
    expect(s.runner.installed).not.toContain("kati-jones-1");
    expect(s.runner.deck).not.toContain("kati-jones-1");
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "runner.clicks": -2,
    });
  });
});
