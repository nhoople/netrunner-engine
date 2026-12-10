/**
 * LLDS Energy Regulator: "[interrupt] → 3[credit] or [trash]: Prevent a
 * player from trashing 1 installed piece of hardware."
 *
 * A paid ability interrupt is offered in the interrupt window of an imminent
 * trash it is relevant to (CR 9.9.3a, 9.9.4d), with either cost. The card's
 * text limits it to installed hardware (CR 1.2.1): not a program.
 *
 * Retribution: "Play only if the Runner is tagged. Trash 1 installed program
 * or piece of hardware."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const key = (a: Action) =>
  JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));

/** Take `action`, which must be one `legalActions` lists now. */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some((a) => key(a) === key(action));
  expect(listed, `${JSON.stringify(action)} is listed at ${s.timingKey}`).toBe(
    true,
  );
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

const lldsUses = (s: GameState) =>
  legalActions(s).filter(
    (a) =>
      a.type === "use_paid_ability" && a.cardId === "llds-energy-regulator-1",
  );

/** Let the trash go ahead when the Runner is asked. */
function acceptTrash(s: GameState): GameState {
  return legalActions(s).some((a) => a.type === "accept_installed_trash")
    ? step(s, { type: "accept_installed_trash" })
    : s;
}

/**
 * The Corp's second turn, Retribution played and `target` chosen to be
 * trashed: the Runner installed LLDS Energy Regulator, Net Shield and
 * Akamatsu Mem Chip on their first turn and is tagged.
 */
function retributionOn(target: string): GameState {
  const rig = ["llds-energy-regulator", "net-shield", "akamatsu-mem-chip"];
  let s = newGame({ grip: rig, hq: ["retribution"] });
  s = endTurn(s);
  for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
  s = endTurn(s);
  // Set directly: the Runner is tagged, so the Corp may play Retribution,
  // and has credits for LLDS's 3[credit] cost; how they came by them is not
  // what these tests are about.
  s.runner.tags = 1;
  s.runner.credits = 10;
  s = step(s, { type: "play_operation", cardId: "retribution-1" });
  return step(s, { type: "choose_trash_program", cardId: target });
}

describe("LLDS Energy Regulator prevents the trash of installed hardware, for 3 credits or by trashing itself (CR 1.2.1, 9.9.3a, 9.9.4d)", () => {
  it("control: offered when installed hardware would be trashed; paying 3 keeps the hardware and LLDS installed", () => {
    let s = retributionOn("akamatsu-mem-chip-1");
    // Two ways to pay: 3 credits, or trash LLDS.
    expect(lldsUses(s)).toHaveLength(2);
    const before = snapshot(s);
    const byCredits = lldsUses(s).find((a) => {
      const r = applyAction(s, a);
      return r.ok && r.state.runner.credits === s.runner.credits - 3;
    });
    expect(byCredits, "a use that pays 3 credits").toBeDefined();
    s = step(s, byCredits!);
    s = acceptTrash(s);
    expectStateDelta(before, s, { "runner.credits": -3 });
    expect(s.runner.installed).toContain("akamatsu-mem-chip-1");
    expect(s.runner.installed).toContain("llds-energy-regulator-1");
    expect(s.runner.discardPile).toEqual([]);
  });

  it("control: trashing LLDS instead keeps the hardware installed at no credit cost", () => {
    let s = retributionOn("akamatsu-mem-chip-1");
    const before = snapshot(s);
    const byTrash = lldsUses(s).find((a) => {
      const r = applyAction(s, a);
      return (
        r.ok && r.state.runner.discardPile.includes("llds-energy-regulator-1")
      );
    });
    expect(byTrash, "a use that trashes LLDS").toBeDefined();
    s = step(s, byTrash!);
    s = acceptTrash(s);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.installed).toContain("akamatsu-mem-chip-1");
    expect(s.runner.discardPile).toEqual(["llds-energy-regulator-1"]);
  });

  it("is not offered when an installed program (Net Shield) would be trashed", () => {
    let s = retributionOn("net-shield-1");
    expect(lldsUses(s)).toEqual([]);
    s = acceptTrash(s);
    expect(s.runner.discardPile).toContain("net-shield-1");
  });
});
