/**
 * Fall Guy: "[interrupt] → [trash]: Prevent a player from trashing another
 * installed resource."
 *
 * A paid ability interrupt is offered in the interrupt window of an imminent
 * trash it is relevant to (CR 9.9.3a, 9.9.4d). The card's text limits it to
 * another installed resource (CR 1.2.1): not Fall Guy itself, and not an
 * installed program or piece of hardware.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { endTurn, newGame, runnerInstall } from "../../helpers/game.js";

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

const fallGuyOffered = (s: GameState) =>
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === "fall-guy-1" &&
      a.abilityId === "fall-guy-prevent",
  );

/** Let the trash go ahead when the Runner is asked. */
function acceptTrash(s: GameState): GameState {
  return legalActions(s).some((a) => a.type === "accept_installed_trash")
    ? step(s, { type: "accept_installed_trash" })
    : s;
}

/**
 * The Corp's second turn, at its first action, after the Runner installed
 * `cards` on their first turn; the Runner is tagged.
 */
function corpTurnWithRig(cards: readonly string[], hq: string[] = []) {
  let s = newGame({ grip: [...cards], hq });
  s = endTurn(s);
  for (const defId of cards) s = runnerInstall(s, `${defId}-1`);
  s = endTurn(s);
  // Set directly: the Runner is tagged, so the Corp may trash a resource
  // (CR 5.6.1) and play Retribution; how the tag got there is not what these
  // tests are about.
  s.runner.tags = 1;
  return s;
}

describe("Fall Guy prevents the trash of another installed resource only (CR 1.2.1, 9.9.3a, 9.9.4d)", () => {
  it("control: offered when the Corp trashes another installed resource (Daily Casts), and using it keeps that resource installed", () => {
    let s = corpTurnWithRig(["fall-guy", "daily-casts"]);
    s = step(s, { type: "basic_trash_resource", cardId: "daily-casts-1" });
    expect(fallGuyOffered(s)).toBe(true);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-prevent",
    });
    s = acceptTrash(s);
    expect(s.runner.installed).toContain("daily-casts-1");
    expect(s.runner.discardPile).not.toContain("daily-casts-1");
    expect(s.runner.discardPile).toContain("fall-guy-1");
  });

  it("is not offered when the Corp trashes Fall Guy itself", () => {
    let s = corpTurnWithRig(["fall-guy", "daily-casts"]);
    s = step(s, { type: "basic_trash_resource", cardId: "fall-guy-1" });
    expect(fallGuyOffered(s)).toBe(false);
    s = acceptTrash(s);
    expect(s.runner.discardPile).toContain("fall-guy-1");
  });

  it("is not offered when Retribution trashes an installed program (Net Shield)", () => {
    let s = corpTurnWithRig(
      ["fall-guy", "net-shield", "akamatsu-mem-chip"],
      ["retribution"],
    );
    s = step(s, { type: "play_operation", cardId: "retribution-1" });
    s = step(s, { type: "choose_trash_program", cardId: "net-shield-1" });
    expect(fallGuyOffered(s)).toBe(false);
    s = acceptTrash(s);
    expect(s.runner.discardPile).toContain("net-shield-1");
  });

  it("is not offered when Retribution trashes an installed piece of hardware (Akamatsu Mem Chip)", () => {
    let s = corpTurnWithRig(
      ["fall-guy", "net-shield", "akamatsu-mem-chip"],
      ["retribution"],
    );
    s = step(s, { type: "play_operation", cardId: "retribution-1" });
    s = step(s, {
      type: "choose_trash_program",
      cardId: "akamatsu-mem-chip-1",
    });
    expect(fallGuyOffered(s)).toBe(false);
    s = acceptTrash(s);
    expect(s.runner.discardPile).toContain("akamatsu-mem-chip-1");
  });
});
