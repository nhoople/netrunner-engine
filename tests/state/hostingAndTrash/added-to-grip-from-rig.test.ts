/**
 * TL-backfill-6: an installed Runner card added to the grip during a run.
 * Written from the CR and the printed text only.
 *
 * - Saker: "2[credit], add this program to your grip: Derez 1 barrier this
 *   program fully broke during this encounter."
 * - Archangel: "[subroutine] Trace[6]. If successful, add 1 installed Runner
 *   card to the grip."
 * - Leprechaun: "Leprechaun can host up to 2 programs."
 * - CR 4.1.2b: "When a card is moved from one zone to another, the move is
 *   instantaneous. The card is never in both zones at once, and it is never
 *   not in any zone at all."
 * - CR 1.20.3: "Programs have a memory cost that is continually applied
 *   against the memory limit." CR 8.5.6c: "When installing a program, the
 *   Runner may first trash any number of programs already installed. They
 *   must do so if installing the new program would exceed their memory
 *   limit." CR 1.20.2: the starting memory limit is 4 MU unless the identity
 *   says otherwise.
 * - CR 1.13.13: "If a host card changes zones ... all objects hosted on that
 *   card ... are trashed during the next checkpoint." CR 10.3.3: "Whenever a
 *   player would receive priority, first a checkpoint occurs."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const installMimic: Action = {
  type: "basic_install",
  cardId: "mimic-1",
  destination: { kind: "installed" },
};

/**
 * Saker and three Datasuckers installed (4 MU of programs, the Runner's
 * whole memory limit), Mimic (1 MU) in the grip, at the Runner's second
 * turn, with Ice Wall on HQ.
 */
function sakerBoard(): GameState {
  let s = newGame({
    hq: ["ice-wall"],
    grip: ["saker", "datasucker", "datasucker", "datasucker", "mimic"],
  });
  // Credits to rez, install and break: not under test.
  s.corp.credits = 30;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 30;
  s = runnerInstall(s, "saker-1");
  s = runnerInstall(s, "datasucker-1");
  s = runnerInstall(s, "datasucker-2");
  s = runnerInstall(s, "datasucker-3");
  return toRunnerAction(endTurn(s));
}

describe("Saker added to the grip to pay its cost is in the grip only (CR 4.1.2b, 1.20.3)", () => {
  it("(control) while Saker is installed, installing Mimic would exceed the memory limit: the Runner must first trash a program (CR 8.5.6c)", () => {
    const s = sakerBoard();
    const result = applyAction(s, installMimic);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const view = engineIdView(result.state, "runner");
    expect(view.self.installed).not.toContain("mimic-1");
    expect(view.pendingChoice?.chooser).toBe("runner");
  });

  it("after Saker's derez ability, Saker is in the grip, no longer installed, and uses no memory: Mimic then installs without trashing a program", () => {
    let s = sakerBoard();
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, { type: "break_subroutine", breakerId: "saker-1", subIndex: 0 });
    s = act(s, {
      type: "use_paid_ability",
      cardId: "saker-1",
      abilityId: "saker-derez",
    });

    const view = engineIdView(s, "runner");
    expect(view.self.hand).toContain("saker-1");
    expect(view.self.installed).not.toContain("saker-1");
    expect(engineIdView(s, "corp").opponent.installed).not.toContain("saker-1");
    // "Derez 1 barrier this program fully broke."
    expect(
      engineIdView(s, "corp")
        .servers.find((x) => x.id === "hq")!
        .ice.find((i) => i.id === "ice-wall-1")?.rezzed,
    ).toBe(false);

    s = toRunnerAction(passRun(s));
    const result = applyAction(s, installMimic);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const after = engineIdView(result.state, "runner");
    expect(after.pendingChoice).toBeNull();
    expect(after.self.installed).toEqual(
      expect.arrayContaining([
        "mimic-1",
        "datasucker-1",
        "datasucker-2",
        "datasucker-3",
      ]),
    );
    expect(after.self.discardPile).toEqual([]);
  });
});

/**
 * Leprechaun with Datasucker installed on it, and Akamatsu Mem Chip, at the
 * Runner's encounter with Archangel on HQ. Walks on (every window passed,
 * no trace boost from either side, so the trace succeeds: 6 against link 0)
 * to the Corp's choice of the card to add to the grip.
 */
function atArchangelChoice(): GameState {
  let s = newGame({
    hq: ["archangel"],
    grip: ["leprechaun", "datasucker", "akamatsu-mem-chip"],
  });
  // Credits to rez and install: not under test.
  s.corp.credits = 30;
  s = corpInstall(s, "archangel-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 30;
  s = runnerInstall(s, "leprechaun-1");
  s = act(s, {
    type: "basic_install",
    cardId: "datasucker-1",
    destination: { kind: "host_card", hostId: "leprechaun-1" },
  });
  s = runnerInstall(s, "akamatsu-mem-chip-1");
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["archangel-1"] });
  for (let i = 0; i < 50 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "spend_link" && a.amount === 0) ??
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  if (!s.pendingChoice) throw new Error("Archangel's choice did not open");
  return s;
}

/** The Corp adds `cardId` to the grip; the state right after, nothing passed. */
function addToGrip(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice!.options.find((o) => o.id.includes(cardId));
  if (!option) throw new Error(`no option for ${cardId}`);
  const result = applyAction(s, {
    type: "choose_option",
    optionId: option.id,
  });
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

describe("A Runner card Archangel adds to the grip loses its hosted cards to the trash before anyone acts (CR 1.13.13, 10.3.3)", () => {
  it("Archangel adds Leprechaun to the grip: the Datasucker hosted on it is in the heap at the next point a player may act", () => {
    const s = addToGrip(atArchangelChoice(), "leprechaun-1");

    // A player may act here, so the checkpoint has happened (CR 10.3.3).
    expect(legalActions(s).length).toBeGreaterThan(0);
    const view = engineIdView(s, "runner");
    expect(view.self.hand).toContain("leprechaun-1");
    expect(view.self.installed).not.toContain("leprechaun-1");
    expect(view.self.installed).not.toContain("datasucker-1");
    expect(view.self.discardPile).toContain("datasucker-1");
  });

  it("(control) Archangel adds Akamatsu Mem Chip to the grip instead: the Datasucker on Leprechaun stays installed", () => {
    const s = addToGrip(atArchangelChoice(), "akamatsu-mem-chip-1");

    const view = engineIdView(s, "runner");
    expect(view.self.hand).toContain("akamatsu-mem-chip-1");
    expect(view.self.installed).toEqual(
      expect.arrayContaining(["leprechaun-1", "datasucker-1"]),
    );
    expect(view.self.discardPile).not.toContain("datasucker-1");
  });
});
