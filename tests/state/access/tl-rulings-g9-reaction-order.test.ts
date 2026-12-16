/**
 * TL-rulings batch g9, item G9-3: Power to the People and Kill Switch both
 * meet their conditions as the Runner accesses an agenda from R&D.
 *
 * CR 9.2.8b: "Reaction windows give both players priority, starting with the
 * active player."
 * CR 9.2.8d: "The player with priority during a reaction window may trigger
 * their pending abilities in any order until they decide to pass ... Each
 * ability they trigger must be fully resolved before another is chosen."
 * CR 9.2.8e: "The player with priority cannot pass if they control any
 * pending mandatory abilities."
 * CR 10.8.3: "After the Corp spends their credits, the Runner has the
 * opportunity to spend credits to establish their link strength."
 * CR 10.8.4: "If the link strength is equal to or greater than the trace
 * strength, then the trace attempt is unsuccessful".
 * CR 1.21.3: a revealed card is shown to all players.
 *
 * Power to the People: "Play only as your first [click]. The first time you
 * access an agenda this turn, gain 7[credit]."
 * Kill Switch: "This operation is not trashed until another current is
 * played or an agenda is stolen. While the Runner is accessing an agenda in
 * R&D, they must reveal it. Whenever an agenda is accessed or scored,
 * Trace[3]. If successful, do 1 core damage."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { newGame, play, startRun, toRunnerAction } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * Kill Switch is active; on the Runner's turn, with 0 credits, they play
 * Power to the People as their first click, run R&D and access the agenda
 * on top (Project Beale, 2 points).
 */
function accessAgendaFromRd(): GameState {
  let s = newGame({
    hq: ["kill-switch"],
    // The first card is drawn at the Corp's turn 1; Project Beale is then on top.
    rd: ["hedge-fund", "project-beale"],
    grip: ["power-to-the-people", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = play(s, "kill-switch-1");
  s = toRunnerAction(s);
  // The Runner has no credits; how they spent them is not the point.
  s.runner.credits = 0;
  s = play(s, "power-to-the-people-1");
  s = startRun(s, "rd", "breach", null);
  return step(s, { type: "access_card", cardId: "project-beale-1" });
}

describe("Power to the People resolves before Kill Switch's trace, so its credits can go on link (CR 9.2.8b, 9.2.8d, 10.8.3)", () => {
  // TL-rulings finding (area 11, CR 10.8.3, 10.8.6d, 9.2.8b): Kill Switch's trace resolves at once, with no Corp boost step and no Runner link spend, so the Runner cannot spend Power to the People's credits on link.
  it.skip("G9-3: the Runner gains 7 first, spends 4 on link against Trace[3] with no Corp boost, and takes no core damage (filed, area 11)", () => {
    let s = accessAgendaFromRd();
    const grip = s.runner.hand.length;
    let offered = false;
    // The Corp spends nothing on trace strength (CR 10.8.6c); the Runner
    // spends 4 on link when offered (CR 10.8.6d). Stop when the Runner may
    // steal the agenda: the access ability window is over.
    for (let i = 0; i < 30; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "steal_agenda")) break;
      const link = legal.find((a) => a.type === "spend_link" && a.amount === 4);
      if (link) offered = true;
      const next =
        link ??
        legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
        legal.find((a) => a.type === "resolve_trace") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expect(offered, "the Runner was offered to spend 4 on link").toBe(true);
    expect(s.runner.coreDamage, "the trace failed: no core damage").toBe(0);
    expect(s.runner.hand.length).toBe(grip);
    expect(s.runner.credits, "7 gained, 4 spent on link").toBe(3);
  });

  // TL-rulings finding (cut C, CR 1.21.3, 7.1.2): Kill Switch says the Runner reveals an agenda accessed; accessed from R&D, the Corp's seat view shows no reveal of it.
  it.skip("G9-3: the agenda accessed from R&D is revealed, so the Corp's seat sees it (Kill Switch; CR 1.21.3) (filed, cut C)", () => {
    const s = accessAgendaFromRd();
    for (const seat of ["corp", "runner"] as const) {
      const titles = engineIdView(s, seat).reveals.flatMap((r) =>
        r.cards.map((c) => c.title),
      );
      expect(titles, `${seat} sees Project Beale revealed`).toContain(
        "Project Beale",
      );
    }
  });

  it("G9-3: when the Runner steals the agenda, Kill Switch is trashed (Kill Switch printed text)", () => {
    let s = accessAgendaFromRd();
    for (let i = 0; i < 30; i++) {
      const legal = legalActions(s);
      const steal = legal.find((a) => a.type === "steal_agenda");
      if (steal) {
        s = step(s, steal);
        break;
      }
      const next =
        legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
        legal.find((a) => a.type === "spend_link" && a.amount === 0) ??
        legal.find((a) => a.type === "resolve_trace") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expect(s.runner.scoreArea).toContain("project-beale-1");
    expect(s.cards["kill-switch-1"]!.zone).toBe("corp:archives");
  });
});
