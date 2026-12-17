/**
 * Concerto: the Runner reveals the top card of the stack, places credits
 * equal to its printed play or install cost on Concerto, adds it to the
 * grip, and runs; the credits on Concerto can be spent during that run.
 * Expected values come from the printed text and the Comprehensive Rules
 * (v26.03) alone.
 *
 * - Concerto: "Reveal the top card of your stack and place credits equal to
 *   its printed play or install cost on this event. Add the revealed card to
 *   your grip. Run any server. You can spend hosted credits during that
 *   run." Play cost 0.
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 * - Sure Gamble's play cost is 5, Corroder's install cost 2, Hostile
 *   Infrastructure's trash cost 5.
 *
 * The credits on Concerto are checked by spending them: the Runner's pool
 * is 0, Concerto runs the remote holding an unrezzed Hostile Infrastructure,
 * and paying its trash cost of 5 is possible only with 5 credits on
 * Concerto.
 *
 * Set up by legal play: the Corp installs Hostile Infrastructure (from HQ)
 * in a new remote on its first turn, unrezzed; the Runner plays Concerto
 * from their first action.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { drive } from "../../rulings/rulings-helpers.js";
import {
  act,
  corpInstall,
  newGame,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const CONCERTO = "concerto-1";
const INFRASTRUCTURE = "hostile-infrastructure-1";
const MARJANAH = "runner-program-1";

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

/** The Runner's first action, Concerto in the grip, `top` on the stack. */
function runnerWithConcerto(top: string | null): {
  s: GameState;
  remote: ServerId;
} {
  let s = newGame({
    hq: ["hostile-infrastructure"],
    grip: ["concerto"],
    stack: top ? [top] : [],
  });
  s = corpInstall(s, INFRASTRUCTURE, "new");
  const remote = serverOf(s, INFRASTRUCTURE);
  s = toRunnerAction(s);
  // The stack is emptied: how it ran out is not what this test is about.
  if (!top) setZone(s, "runner:stack", []);
  // The Runner's pool is set to 0 so only Concerto's credits can pay a cost
  // during the run; how the pool got there is not what this test is about.
  s.runner.credits = 0;
  expect(s.cards[INFRASTRUCTURE]!.rezzed).toBe(false);
  return { s, remote };
}

/** Walk the run to its end, noting whether trashing the accessed card was ever legal. */
function trashOffered(s: GameState): { s: GameState; offered: boolean } {
  let offered = false;
  s = drive(s, (x) => {
    if (
      legalActions(x).some(
        (a) => a.type === "trash_accessed" && a.cardId === INFRASTRUCTURE,
      )
    ) {
      offered = true;
      return true;
    }
    return !x.run;
  });
  return { s, offered };
}

describe("Concerto reveals the top of the stack, adds it to the grip and places its cost on Concerto for the run (card text, CR 1.2.4, 1.21.3)", () => {
  it("Sure Gamble on top is shown to both seats and is in the grip, and the run on the chosen server starts", () => {
    const { s: start, remote } = runnerWithConcerto("sure-gamble");
    const s = act(start, {
      type: "play_event",
      cardId: CONCERTO,
      serverId: remote,
    });
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(start, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.by).toBe("runner");
      expect(shown[0]!.revealedBy).toBe("runner");
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Sure Gamble"]);
      expect(getPublicView(s, viewer).run?.attackedServerId).toBe(remote);
    }
    expect(s.cards["sure-gamble-1"]!.zone).toBe("runner:grip");
    expect(s.runner.hand).toEqual([MARJANAH, "sure-gamble-1"]);
    expect(s.runner.deck).not.toContain("sure-gamble-1");
  });

  it("the 5 credits placed for Sure Gamble pay Hostile Infrastructure's trash cost of 5 during the run, with the Runner's pool at 0", () => {
    const { s: start, remote } = runnerWithConcerto("sure-gamble");
    let s = act(start, {
      type: "play_event",
      cardId: CONCERTO,
      serverId: remote,
    });
    const walked = trashOffered(s);
    expect(walked.offered, "paying the trash cost of 5 is legal").toBe(true);
    s = act(walked.s, { type: "trash_accessed", cardId: INFRASTRUCTURE });
    expect(s.cards[INFRASTRUCTURE]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(0);
  });

  it("control: Corroder on top places only its install cost of 2, so the trash cost of 5 cannot be paid", () => {
    const { s: start, remote } = runnerWithConcerto("corroder");
    const s = act(start, {
      type: "play_event",
      cardId: CONCERTO,
      serverId: remote,
    });
    expect(s.cards["corroder-1"]!.zone).toBe("runner:grip");
    const walked = trashOffered(s);
    expect(walked.offered).toBe(false);
    expect(walked.s.cards[INFRASTRUCTURE]!.zone).not.toBe("corp:archives");
  });

  it("with an empty stack nothing is revealed or added and nothing is placed, and the run still starts (CR 1.2.4)", () => {
    const { s: start, remote } = runnerWithConcerto(null);
    const s = act(start, {
      type: "play_event",
      cardId: CONCERTO,
      serverId: remote,
    });
    expect(s.pendingChoice).toBeNull();
    expect(revealsSince(start, s, "corp")).toEqual([]);
    expect(revealsSince(start, s, "runner")).toEqual([]);
    expect(s.runner.hand).toEqual([MARJANAH]);
    for (const viewer of ["corp", "runner"] as const) {
      expect(getPublicView(s, viewer).run?.attackedServerId).toBe(remote);
    }
    const walked = trashOffered(s);
    expect(walked.offered).toBe(false);
  });
});
