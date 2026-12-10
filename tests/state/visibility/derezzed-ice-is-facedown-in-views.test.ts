/**
 * TL-backfill-1, D6. To derez a card is to turn it facedown (CR 8.1.3), and
 * a facedown card's face is not visible (CR 1.21.1); what it is becomes
 * hidden information again (CR 10.2.2a). So after a rezzed piece of ice is
 * derezzed, the Runner's and a spectator's view no longer shows its title,
 * card code (its definition id) or strength.
 *
 * Two derezzes by printed cards:
 * - Emergency Shutdown: "Play only if you made a successful run on HQ this
 *   turn. Derez 1 installed piece of ice."
 * - Bloop: "As an additional cost to rez this ice, derez another piece of
 *   harmonic ice." (Echo is harmonic ice.)
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const VIEWERS: Viewer[] = ["runner", "spectator"];

function iceSeen(s: GameState, viewer: Viewer, server: ServerId, id: string) {
  const entry = engineIdView(s, viewer)
    .servers.find((x) => x.id === server)
    ?.ice.find((i) => i.id === id);
  expect(entry, `${id} in ${viewer}'s view of ${server}`).toBeDefined();
  return entry!;
}

function expectFacedownInViews(
  s: GameState,
  server: ServerId,
  id: string,
  defId: string,
  title: string,
): void {
  for (const viewer of VIEWERS) {
    expect(iceSeen(s, viewer, server, id)).toMatchObject({
      title: null,
      rezzed: false,
      strength: null,
    });
    // Nothing else in the view names it either.
    const text = JSON.stringify(getPublicView(s, viewer));
    expect(text, `${viewer}'s view names ${title}`).not.toContain(
      JSON.stringify(title),
    );
    expect(text, `${viewer}'s view holds ${defId}`).not.toContain(
      JSON.stringify(defId),
    );
  }
}

describe("A derezzed card is facedown again in the Runner's and a spectator's view (CR 8.1.3, 1.21.1)", () => {
  it("Emergency Shutdown: derezzed Ice Wall no longer shows its title or id to the Runner or a spectator (CR 8.1.3, 1.21.1)", () => {
    let s = newGame({
      hq: ["ice-wall", "pad-campaign"],
      grip: ["emergency-shutdown"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: server });
    // The Runner runs the remote; the Corp rezzes Ice Wall on approach, and
    // its subroutine ends the run.
    s = startRun(s, server, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    // A successful run on HQ, then Emergency Shutdown on Ice Wall.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    for (const viewer of VIEWERS) {
      expect(iceSeen(s, viewer, server, "ice-wall-1")).toMatchObject({
        title: "Ice Wall",
        rezzed: true,
      });
    }
    s = act(s, { type: "play_event", cardId: "emergency-shutdown-1" });
    const target = s.pendingChoice?.options.find((o) =>
      o.id.includes("ice-wall-1"),
    );
    if (target) s = act(s, { type: "choose_option", optionId: target.id });
    expectFacedownInViews(s, server, "ice-wall-1", "ice-wall", "Ice Wall");
  });

  it("Bloop: Echo derezzed for Bloop's additional cost no longer shows its title or id to the Runner or a spectator (CR 8.1.3, 1.21.1)", () => {
    let s = newGame({ hq: ["pad-campaign", "echo", "bloop"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "echo-1", { ice: server });
    s = corpInstall(s, "bloop-1", { ice: server });
    s = toRunnerAction(s);
    // Enough for Echo (2) and Bloop (3); how the Corp got them is not tested.
    s.corp.credits = 10;
    // First run: the Corp rezzes Echo (inner) on approach.
    s = startRun(s, server, "encounter_ice", 1, { rez: ["echo-1"] });
    for (const viewer of VIEWERS) {
      expect(iceSeen(s, viewer, server, "echo-1")).toMatchObject({
        title: "Echo",
        rezzed: true,
      });
    }
    s = passRun(s);
    // Second run: the Corp rezzes Bloop (outer) on approach, derezzing Echo.
    s = act(s, { type: "basic_run", serverId: server });
    for (let i = 0; i < 20 && s.run; i++) {
      const legal = legalActions(s);
      const rezBloop = legal.find(
        (a) => a.type === "rez_ice" && a.cardId === "bloop-1",
      );
      if (rezBloop) {
        const r = applyAction(s, rezBloop);
        if (!r.ok) throw new Error(r.error);
        s = r.state;
        break;
      }
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`stuck at ${s.timingKey}`);
      const r = applyAction(s, next);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    expect(iceSeen(s, "runner", server, "bloop-1")).toMatchObject({
      title: "Bloop",
      rezzed: true,
    });
    expectFacedownInViews(s, server, "echo-1", "echo", "Echo");
  });
});
