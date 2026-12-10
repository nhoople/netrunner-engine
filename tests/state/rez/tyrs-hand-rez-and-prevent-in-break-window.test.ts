/**
 * TL-backfill-1, D1. Tyr's Hand: "[interrupt] → When a subroutine would be
 * broken on a piece of bioroid ice protecting this server, you may rez this
 * upgrade. [interrupt] → [trash]: Prevent 1 subroutine from being broken on
 * a piece of bioroid ice protecting this server."
 *
 * The interrupt window before the break gives both players priority,
 * starting with the active player (the Runner, on their turn), and closes
 * only when a player who received priority from their opponent passes
 * (CR 9.2.9, 9.2.9c, 9.2.9d). So once the Runner passes, the Corp holds
 * priority, may rez Tyr's Hand and trash it to prevent the break, and the
 * subroutine is then not broken.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";
import {
  corpInstall,
  newGame,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const TYR = "tyrs-hand-1";
const ELI = "eli-1-0-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Turn 1: the Corp installs Tyr's Hand in a new remote and Eli 1.0 (barrier,
 * bioroid) protecting it. The Runner runs that remote; the Corp rezzes Eli on
 * approach and the Runner encounters it with clicks to spend.
 */
function atEliEncounter(): GameState {
  let s = newGame({ hq: ["tyrs-hand", "eli-1-0"] });
  s = corpInstall(s, TYR, "new");
  const server = serverOf(s, TYR);
  s = corpInstall(s, ELI, { ice: server });
  return startRun(s, server, "encounter_ice", 0, { rez: [ELI] });
}

const rezTyr: Action = { type: "rez_asset", cardId: TYR };

describe("Tyr's Hand in the interrupt window before a bioroid subroutine is broken (CR 9.2.9c)", () => {
  it("the Runner holds priority first, then the Corp may rez Tyr's Hand and trash it, and the subroutine is not broken (CR 9.2.9c, 9.2.9d)", () => {
    let s = atEliEncounter();
    // Eli 1.0: "Lose [click]: Break 1 subroutine on this ice."
    s = step(s, { type: "break_bioroid_subroutine", subIndex: 0 });

    // The Runner, the active player, receives priority first (CR 9.2.9c).
    expect(engineIdView(s, "runner").pendingSubroutineBreak).toMatchObject({
      iceId: ELI,
      subIndex: 0,
      priorityHolder: "runner",
    });
    expect(legalActions(s)).not.toContainEqual(rezTyr);

    // The Runner passes; the Corp receives priority (CR 9.2.9c).
    s = step(s, { type: "pass_window" });
    expect(engineIdView(s, "runner").pendingSubroutineBreak).toMatchObject({
      priorityHolder: "corp",
    });
    expect(legalActions(s)).toContainEqual(rezTyr);

    // The Corp rezzes Tyr's Hand, paying its rez cost of 1.
    const beforeRez = snapshot(s);
    s = step(s, rezTyr);
    expectStateDelta(beforeRez, s, { "corp.credits": -1 });
    const root = engineIdView(s, "runner").servers.flatMap((x) => x.root);
    expect(root.find((c) => c.id === TYR)).toMatchObject({
      title: "Tyr's Hand",
      rezzed: true,
    });

    // "[trash]: Prevent 1 subroutine from being broken."
    const prevent = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === TYR,
    );
    expect(prevent).toBeDefined();
    s = step(s, prevent!);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(TYR);

    // The subroutine is not broken: the Runner still sees it unbroken.
    expect(engineIdView(s, "runner").run?.encounter?.broken[0]).toBe(false);
  });

  it("control: when the Corp passes instead, the subroutine is broken", () => {
    let s = atEliEncounter();
    s = step(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = step(s, { type: "pass_window" }); // the Runner passes
    s = step(s, { type: "pass_window" }); // the Corp passes: the window closes
    expect(engineIdView(s, "runner").run?.encounter?.broken[0]).toBe(true);
  });
});
