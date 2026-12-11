/**
 * TL-backfill-6: the Runner's position during Konjin's forced encounter, and
 * after the next ice is trashed in it. Written from the CR and the printed
 * text only.
 *
 * - Konjin: "When the Runner encounters this ice, play a Psi Game. ... If
 *   the bids differ, you may choose another rezzed piece of ice. The Runner
 *   encounters that ice. (When that encounter ends, if the run has not
 *   ended, finish encountering this ice.)"
 * - Universal Connectivity Fee: "[subroutine] If the Runner is not tagged,
 *   they lose 1[credit]. If the Runner is tagged, they lose all credits in
 *   their credit pool and you trash this ice."
 * - CR 6.5.9a: "If an ability directs the Runner to encounter a piece of ice
 *   without first changing their position, resolve an Encounter Ice Phase
 *   but do not change the Runner's position, if any. After the encounter,
 *   return to the effect that caused the encounter and proceed from there."
 * - CR 6.2.4: "If a piece of ice leaves its position, except by being
 *   swapped with another piece of ice, its former position ceases to exist.
 *   This happens during step 10.3.1i of the next checkpoint, unless the
 *   Runner is in that position ..."
 * - CR 6.9.4d: "The Runner's position moves to the next position inward, if
 *   any." CR 6.9.4f: "... return to step 6.9.2, Approach Ice Phase,
 *   approaching the piece of ice in their new position."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  passRun,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const KONJIN = "konjin-1";
const FEE = "universal-connectivity-fee-1";
const ENIGMA = "enigma-1";

interface Seen {
  /** The Runner's view of the run after each step: encounter, position, server. */
  views: {
    encounter: string | null;
    position: number | null;
    server: string;
  }[];
  events: GameEvent[];
  state: GameState;
}

/**
 * Walk the run on from Konjin's encounter, collecting each step's events and
 * the Runner's view of the run, until `stop` holds: the Runner bids 1 and
 * the Corp 0 in the Psi Game (the bids differ), the Corp chooses Universal
 * Connectivity Fee, every window is passed and the Runner does not jack out.
 * (Local: no shared helper answers a psi game.)
 */
function walk(s: GameState, stop: (s: GameState) => boolean): Seen {
  const seen: Seen = { views: [], events: [], state: s };
  for (let i = 0; i < 200; i++) {
    if (stop(s)) return { ...seen, state: s };
    let action: Action | undefined;
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      const id =
        ids.find((x) => x.includes(FEE)) ?? ids.find((x) => x === "continue");
      if (!id) throw new Error(`walk: unanswered choice: ${ids.join(", ")}`);
      action = { type: "choose_option", optionId: id };
    } else {
      const legal = legalActions(s);
      action =
        legal.find((a) => a.type === "psi_runner_bid" && a.amount === 1) ??
        legal.find((a) => a.type === "psi_corp_bid" && a.amount === 0) ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!action) throw new Error(`walk: no passive step at ${s.timingKey}`);
    }
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    seen.events.push(...result.events);
    s = result.state;
    const run = engineIdView(s, "runner").run;
    if (run) {
      seen.views.push({
        encounter: run.encounter?.iceId ?? null,
        position: run.position,
        server: run.attackedServerId,
      });
    }
  }
  throw new Error("walk: stop not reached");
}

/**
 * HQ protected by Konjin (outermost), Universal Connectivity Fee, then
 * Enigma (innermost). A first run rezzes the Fee (the Runner, untagged,
 * loses 1 credit to it); a second run reaches Konjin's encounter, rezzed on
 * approach.
 */
function atKonjin(tagged: boolean): GameState {
  let s = newGame({ hq: ["konjin", "universal-connectivity-fee", "enigma"] });
  // Credits to install and rez: not under test.
  s.corp.credits = 30;
  s = corpInstall(s, ENIGMA, { ice: "hq" });
  s = corpInstall(s, FEE, { ice: "hq" });
  s = corpInstall(s, KONJIN, { ice: "hq" });
  s = toRunnerAction(s);
  // Credits for the bids: not under test.
  s.runner.credits = 20;
  s = startRun(s, "hq", "encounter_ice", 1, { rez: [FEE] });
  s = passRun(s);
  // A tag, so the Fee trashes itself: how the Runner got it is not under test.
  if (tagged) s.runner.tags = 1;
  return startRun(s, "hq", "encounter_ice", 0, { rez: [KONJIN] });
}

/** The run ended, or the Runner approaches ice inward of Konjin's position. */
const pastKonjin = (x: GameState) =>
  !x.run || (x.run.phase === "approach_ice" && (x.run.position ?? 0) > 0);

const firstPassIndex = (events: GameEvent[]) =>
  events.findIndex((e) => e.kind === "pass_ice");

/** The first ice approached after Konjin is passed. */
function approachedAfterKonjin(events: GameEvent[]): string | undefined {
  const pass = events.findIndex(
    (e) => e.kind === "pass_ice" && e.ice === KONJIN,
  );
  const next = events
    .slice(pass + 1)
    .find((e) => e.kind === "approach_ice" || e.kind === "approach_server");
  if (!next) return undefined;
  return next.kind === "approach_ice" ? next.ice : `server:${next.server}`;
}

describe("Konjin's forced encounter does not move the Runner (CR 6.5.9a)", () => {
  it("the Runner encounters the chosen ice while their position stays at Konjin, finishes encountering Konjin, then passes it and approaches the next position (CR 6.5.9a, 6.9.4d)", () => {
    const seen = walk(atKonjin(false), pastKonjin);

    const duringFee = seen.views.filter((v) => v.encounter === FEE);
    expect(duringFee.length).toBeGreaterThan(0);
    for (const v of duringFee) {
      expect(v).toEqual({ encounter: FEE, position: 0, server: "hq" });
    }
    // After the Fee's encounter, the Runner is encountering Konjin again.
    const lastFee = seen.views.map((v) => v.encounter).lastIndexOf(FEE);
    expect(
      seen.views.slice(lastFee + 1).find((v) => v.encounter !== null),
    ).toEqual({ encounter: KONJIN, position: 0, server: "hq" });
    // The first ice passed is Konjin, not the Fee.
    const firstPass = seen.events[firstPassIndex(seen.events)];
    expect(firstPass).toEqual({ kind: "pass_ice", ice: KONJIN });
    // Then the next position inward: the Fee's, which they approach.
    expect(approachedAfterKonjin(seen.events)).toBe(FEE);
    const run = engineIdView(seen.state, "runner").run;
    expect(run?.position).toBe(1);
    expect(run?.phase).toBe("approach_ice");
  });
});

describe("Ice trashed before the Runner moves inward to it leaves no position to approach (CR 6.2.4, 6.9.4d)", () => {
  it("Universal Connectivity Fee trashes itself during Konjin's forced encounter: after passing Konjin the Runner approaches Enigma, not the Fee's old position", () => {
    const seen = walk(atKonjin(true), pastKonjin);

    // The Fee was trashed (it is in Archives).
    expect(engineIdView(seen.state, "corp").self.discardPile).toContain(FEE);
    expect(firstPassIndex(seen.events)).toBeGreaterThanOrEqual(0);
    expect(seen.events[firstPassIndex(seen.events)]).toEqual({
      kind: "pass_ice",
      ice: KONJIN,
    });
    expect(approachedAfterKonjin(seen.events)).toBe(ENIGMA);
    const view = engineIdView(seen.state, "runner");
    const hqIce = view.servers.find((x) => x.id === "hq")!.ice.map((i) => i.id);
    expect(hqIce).toEqual([KONJIN, ENIGMA]);
    expect(view.run?.phase).toBe("approach_ice");
    expect(view.run?.position).toBe(hqIce.indexOf(ENIGMA));
  });

  it("(control) untagged, the Fee stays installed: after passing Konjin the Runner approaches the Fee", () => {
    const seen = walk(atKonjin(false), pastKonjin);

    expect(engineIdView(seen.state, "corp").self.discardPile).not.toContain(
      FEE,
    );
    expect(approachedAfterKonjin(seen.events)).toBe(FEE);
  });
});
