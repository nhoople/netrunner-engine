/**
 * Muresh Bodysuit: "[interrupt] → The first time each turn you would suffer
 * meat damage, prevent 1 meat damage."
 *
 * The ability has no "may" and no cost, so it is mandatory: the Runner cannot
 * pass the meat damage's interrupt window while it is pending and relevant
 * (CR 9.2.9f, 9.6.9b). "The first time ... would" counts the first meat
 * damage that becomes imminent in the turn only (CR 9.9.5a).
 *
 * Breached Dome: "When the Runner accesses this asset, do 1 meat damage and
 * trash the top card of the stack." It stays on top of R&D after an access
 * the Runner does not trash it in, so a second R&D run accesses it again.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { CR } from "../../../src/timing/labels.js";
import {
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";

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

function bodysuitOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === "muresh-bodysuit-1",
  );
}

/**
 * Resolve the meat damage the way a Runner who wants to skip Bodysuit would:
 * accept the damage whenever that is listed, and use Bodysuit only when it is
 * the one thing left to do. Stops at the access's next step.
 */
function takeDamagePassively(s: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    const legal = legalActions(s);
    const accept = legal.find((a) => a.type === "accept_damage");
    if (accept) {
      s = step(s, accept);
      continue;
    }
    if (legal.length === 1 && bodysuitOffered(s)) {
      s = step(s, legal[0]!);
      continue;
    }
    return s;
  }
  throw new Error("the meat damage did not resolve");
}

/** The Runner's first turn with Muresh Bodysuit installed and Breached Dome on top of R&D. */
function runnerTurnWithBodysuit(): GameState {
  let s = newGame({
    // Breached Dome is on top of R&D once the Corp's first draw takes Hedge Fund.
    rd: ["hedge-fund", "breached-dome"],
    grip: ["muresh-bodysuit", "sure-gamble", "sure-gamble", "sure-gamble"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = endTurn(s);
  return runnerInstall(s, "muresh-bodysuit-1");
}

function accessBreachedDome(s: GameState): GameState {
  s = startRun(s, "rd", "breach", null);
  return step(s, { type: "access_card", cardId: "breached-dome-1" });
}

describe("Muresh Bodysuit prevents 1 of the first meat damage each turn, and cannot be skipped (CR 9.2.9f, 9.9.5a)", () => {
  it("accepting the damage while Bodysuit is pending is refused, and says why (CR 9.2.9f)", () => {
    const s = accessBreachedDome(runnerTurnWithBodysuit());
    expect(applyAction(s, { type: "accept_damage" })).toMatchObject({
      ok: false,
      error: "A mandatory interrupt on this damage must resolve first.",
      cites: [CR.interruptMandatoryBeforePass],
    });
  });

  it("control: the first meat damage of the turn is prevented even when the Runner accepts the damage as soon as that is listed (CR 9.2.9f)", () => {
    let s = runnerTurnWithBodysuit();
    const handBefore = s.runner.hand.length;
    s = accessBreachedDome(s);
    s = takeDamagePassively(s);
    // 1 meat damage, 1 prevented: the grip is unchanged.
    expect(s.runner.hand.length).toBe(handBefore);
  });

  it("does not prevent the second meat damage of the turn (CR 9.9.5a)", () => {
    let s = accessBreachedDome(runnerTurnWithBodysuit());
    s = takeDamagePassively(s);
    s = step(s, { type: "finish_access" });
    const handBefore = s.runner.hand.length;
    s = accessBreachedDome(s);
    expect(bodysuitOffered(s)).toBe(false);
    s = takeDamagePassively(s);
    // 1 meat damage, none prevented: 1 card leaves the grip.
    expect(s.runner.hand.length).toBe(handBefore - 1);
  });
});
