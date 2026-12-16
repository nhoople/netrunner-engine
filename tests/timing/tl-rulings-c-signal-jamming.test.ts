/**
 * TL-rulings batch c: when the Corp may use Signal Jamming.
 *
 * Signal Jamming: "[trash]: Cards cannot be installed until the end of the
 * run. Use this ability only during a run on this server."
 *
 * CR 9.5.2f: a paid ability that is not an action, interrupt or mid-access
 * ability "can be used during a paid ability window ... as long as its cost
 * is paid each time and any restrictions specified in its text ... are
 * observed". CR 6.9.2b: in the Approach Ice Phase "a paid ability window
 * occurs, in which players may use paid abilities". CR 6.9.4b: a paid
 * ability window occurs after the Runner passes the ice. No rule asks that a
 * paid ability's effect would change anything (CR 9.5.6 restricts only
 * abilities that break subroutines or refer to approached or encountered
 * ice), and CR 1.2.4 carries out as much of an instruction as possible.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../src/index.js";
import type { GameState, ServerId } from "../../src/index.js";
import {
  corpInstall,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";

const USE = {
  type: "use_paid_ability",
  cardId: "signal-jamming-1",
  abilityId: "signal-jamming-forbid",
} as const;

const listed = (s: GameState) =>
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === USE.cardId &&
      a.abilityId === USE.abilityId,
  );

/**
 * Pass priority in the window at `s.timingKey` until Signal Jamming is
 * listed or the window closes; returns the state where it is listed, or
 * null when it never was. Both players get priority in the window
 * (CR 9.2.7), so the Corp's turn to act is reached by the Runner's pass.
 */
function inWindow(s: GameState): GameState | null {
  const step = s.timingKey;
  for (let i = 0; i < 6 && s.timingKey === step; i++) {
    if (listed(s)) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) throw new Error(`no priority window at ${s.timingKey}`);
    const r = applyAction(s, pass);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  return null;
}

/** Signal Jamming rezzed in a new remote, with unrezzed Ice Wall on it. */
function jammedRemote(): { s: GameState; remote: ServerId } {
  let s = newGame({ hq: ["signal-jamming", "ice-wall"] });
  s = corpInstall(s, "signal-jamming-1", "new");
  const remote = serverOf(s, "signal-jamming-1");
  s = corpInstall(s, "ice-wall-1", { ice: remote });
  s = rez(s, "signal-jamming-1");
  return { s, remote };
}

describe("Signal Jamming's paid ability (TL-rulings c)", () => {
  // TL-rulings finding: during a run on Signal Jamming's server, the approach-ice paid ability window lists only pass and rez for the Corp, not Signal Jamming's [trash] ability, CR 6.9.2b, 9.5.2f
  it.skip("the Corp may use Signal Jamming in the paid ability window as the Runner approaches ice protecting its server (CR 6.9.2b, 9.5.2f; filed, area 11)", () => {
    const { s, remote } = jammedRemote();
    const approach = startRun(s, remote, "approach_ice", 0);
    expect(inWindow(approach)).not.toBeNull();
  });

  it("control: with nothing the Runner could install, the Corp may still use Signal Jamming after the Runner passes ice, and it goes to Archives (CR 6.9.4b, 9.5.2f, 1.2.4)", () => {
    const { s, remote } = jammedRemote();
    const passed = startRun(s, remote, "movement", 0, {
      step: "run.passIcePaw",
    });
    // The grip is emptied so no card could be installed this run: what the
    // ability would stop cannot happen (CR 10.2.3a: the grip's count is open).
    setZone(passed, "runner:grip", []);
    const window = inWindow(passed);
    expect(window).not.toBeNull();
    const r = applyAction(window!, USE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.corp.discardPile).toContain("signal-jamming-1");
    expect(r.state.run).not.toBeNull();
  });

  it("Signal Jamming cannot be used during a run on another server (printed: 'Use this ability only during a run on this server')", () => {
    const { s } = jammedRemote();
    const onHq = startRun(s, "hq", "movement", null, {
      step: "run.afterMovePaw",
    });
    expect(inWindow(onHq)).toBeNull();
  });
});
