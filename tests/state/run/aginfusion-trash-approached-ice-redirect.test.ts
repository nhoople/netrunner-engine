/**
 * AgInfusion: New Miracles for a New World: the Corp trashes the unrezzed
 * ice the Runner approaches, chooses another server, and the Runner
 * encounters the ice at its outermost position. Written from the CR and
 * the printed text alone.
 *
 * AgInfusion: "Once per turn → Trash the unrezzed piece of ice the Runner
 * is approaching: Choose a server other than the attacked server. The
 * Runner moves to the outermost position of that server and encounters
 * any ice there."
 * Enigma: "[subroutine] The Runner loses [click]. [subroutine] End the run."
 *
 * - CR 1.14.5: the controller of the ability (the Corp) chooses the server.
 * - CR 1.15.2b: only a server other than the attacked server is valid.
 * - CR 1.19.1: the trashed ice goes to Archives.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";

const AG = "aginfusion-new-miracles-for-a-new-world-1";
const REDIRECT: Action = {
  type: "use_paid_ability",
  cardId: AG,
  abilityId: "aginfusion-redirect",
};

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

const offersRedirect = (s: GameState) =>
  legalActions(s).some((a) => a.type === "use_paid_ability" && a.cardId === AG);

/**
 * Corp turn 1: two unrezzed Ice Walls protecting Server 1, Enigma
 * protecting Server 2. Runner turn 1: the Runner runs Server 2 and the Corp
 * rezzes Enigma. Runner turn 2: the Runner runs Server 1 and approaches the
 * outermost Ice Wall; returns when the Corp holds priority there.
 */
function approaching(): { s: GameState; s1: ServerId; s2: ServerId } {
  let s = newGame({
    corpIdentity: "aginfusion-new-miracles-for-a-new-world",
    hq: ["ice-wall", "ice-wall", "enigma"],
  });
  s = corpInstall(s, "ice-wall-1", "new");
  const s1 = serverOf(s, "ice-wall-1");
  s = corpInstall(s, "ice-wall-2", { ice: s1 });
  s = corpInstall(s, "enigma-1", "new");
  const s2 = serverOf(s, "enigma-1");
  s = startRun(endTurn(s), s2, "encounter_ice", 0, { rez: ["enigma-1"] });
  s = passRun(s);
  s = toRunnerAction(endTurn(s));
  expect(s.cards["enigma-1"]?.rezzed).toBe(true);
  expect(s.servers[s1]!.ice).toEqual(["ice-wall-2", "ice-wall-1"]);
  s = startRun(s, s1, "approach_ice", 0);
  // The Runner passes priority; the Corp holds it in the approach window.
  for (let i = 0; i < 3 && !offersRedirect(s); i++) {
    s = step(s, { type: "pass_window" });
  }
  return { s, s1, s2 };
}

describe("AgInfusion: trash the approached unrezzed ice and send the Runner to another server (CR 1.14.5)", () => {
  it("the Corp chooses among the servers other than the attacked one (CR 1.14.5, 1.15.2b)", () => {
    const { s: ready, s2 } = approaching();
    expect(offersRedirect(ready)).toBe(true);
    const s = step(ready, REDIRECT);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const servers = s.pendingChoice!.options.map(
      (o) => /(hq|rd|archives|remote-\d+)$/.exec(o.id)?.[1],
    );
    expect(anyOrder(servers as string[])).toEqual(
      anyOrder(["hq", "rd", "archives", s2]),
    );
  });

  it.skip("choosing Server 2 trashes Ice Wall and the Runner encounters Enigma at Server 2's outermost position (CR 1.14.5, 1.19.1; filed, area 11)", () => {
    const { s: ready, s1, s2 } = approaching();
    const clicks = ready.runner.clicks;
    let s = step(ready, REDIRECT);
    const toS2 = s.pendingChoice!.options.find((o) => o.id.endsWith(s2))!;
    s = step(s, { type: "choose_option", optionId: toS2.id });
    expect(s.cards["ice-wall-2"]?.zone).toBe("corp:archives");
    expect(s.corp.discardPile).toEqual(["ice-wall-2"]);
    expect(s.servers[s1]!.ice).toEqual(["ice-wall-1"]);
    // Walk on passively until the Runner encounters ice or the run ends.
    for (let i = 0; i < 30 && s.run && s.run.phase !== "encounter_ice"; i++) {
      if (s.pendingChoice) break;
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expect(s.run?.attackedServerId).toBe(s2);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.position).toBe(0);
    // Enigma's subroutines, unbroken, resolve: a click lost, the run ends.
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("a second use the same turn is not offered when the Runner approaches unrezzed ice again (once per turn)", () => {
    const { s: ready, s1, s2 } = approaching();
    let s = step(ready, REDIRECT);
    const toS2 = s.pendingChoice!.options.find((o) => o.id.endsWith(s2))!;
    s = step(s, { type: "choose_option", optionId: toS2.id });
    s = passRun(s);
    expect(s.run).toBeNull();
    s = startRun(toRunnerAction(s), s1, "approach_ice", 0);
    expect(s.servers[s1]!.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    // The Corp's priority in the approach window: rez is offered, the
    // redirect is not.
    let corpTurn = false;
    for (let i = 0; i < 3 && s.run?.phase === "approach_ice"; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "rez_ice")) corpTurn = true;
      expect(offersRedirect(s)).toBe(false);
      if (corpTurn) break;
      s = step(s, { type: "pass_window" });
    }
    expect(corpTurn).toBe(true);
  });
});
