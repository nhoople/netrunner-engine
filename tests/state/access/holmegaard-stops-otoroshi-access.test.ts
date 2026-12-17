/**
 * Holmegaard's "cannot access cards" stops the access Otoroshi gives later
 * in the same run (written from the rules and the printed text alone).
 *
 * Holmegaard: "[subroutine] Trace[4]. If successful, the Runner cannot
 * access cards or breach the attacked server for the remainder of this run.
 * [subroutine] Trash 1 installed icebreaker."
 * Otoroshi: "[subroutine] You may place up to 3 advancement counters on 1
 * card installed in the root of a remote server. If you do, the Runner
 * accesses that card unless they pay 3[credit]."
 * PAD Campaign: an asset with a trash cost of 4.
 *
 * CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 * object, that object ceases to be a candidate. It cannot become a candidate
 * as long as accessing it remains prohibited." With the trace successful
 * (base strength 4 against the Runner's link 0 and 0 credits), the Runner
 * may not access PAD Campaign when Otoroshi's subroutine says they do, and
 * the run is not followed by a breach. The counters are still placed: that
 * part of the subroutine is not an access.
 *
 * The game is set up by legal actions (tests/helpers/game.ts).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  endTurn,
  newGame,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const HOLMEGAARD = "holmegaard-1";
const OTOROSHI = "otoroshi-1";
const PAD = "pad-campaign-1";

/** Take `action`, which must be legal now, and add its events to `seen`. */
function take(s: GameState, action: Action, seen: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  seen.push(...result.events);
  return result.state;
}

/**
 * Go on with the run, passing every window and not jacking out, keeping the
 * events, until a choice opens or the run ends. The Corp rezzes the ice in
 * `rez` as the Runner approaches it. A breach, if one comes, is stepped
 * through by accessing what it offers.
 */
function walk(
  s: GameState,
  seen: GameEvent[],
  rez: readonly string[] = [],
): GameState {
  for (let i = 0; i < 60 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = take(s, next, seen);
  }
  return s;
}

/**
 * Server 1: PAD Campaign unrezzed in the root, Otoroshi innermost and
 * Holmegaard outermost. On the Runner's first turn, with no icebreakers and
 * 0 credits, they run Server 1 and the Corp rezzes the ice named in `rez` as
 * the Runner approaches it (CR 8.1.2a). Returns at the Corp's choice of
 * where to place Otoroshi's counters.
 */
function otoroshiAfter(
  rez: readonly string[],
  seen: GameEvent[],
): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["otoroshi", "pad-campaign", "holmegaard"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign", "pad-campaign"],
  });
  // Only the real cards dealt: PAD Campaign 2 was the Corp's first draw.
  setZone(s, "corp:hq", [OTOROSHI, PAD, HOLMEGAARD]);
  setZone(s, "corp:rd", ["pad-campaign-3", "pad-campaign-4", "pad-campaign-5"]);
  setZone(s, "runner:grip", []);
  s = corpInstall(s, OTOROSHI, "new");
  const server1 = serverOf(s, OTOROSHI);
  s = corpInstall(s, PAD, { root: server1 });
  s = corpInstall(s, HOLMEGAARD, { ice: server1 });
  expect(s.servers[server1]?.ice).toEqual([HOLMEGAARD, OTOROSHI]);
  s = endTurn(s);
  // Pools set directly: how they got there is not what this test is about.
  // The Corp has the 9 credits both rez costs take (7 and 2); the Runner has
  // 0, so they cannot pay 3 or boost the trace.
  s.corp.credits = 9;
  s.runner.credits = 0;
  expect(s.runner.installed).toEqual([]);
  s = startRun(s, server1, "approach_ice", 0, { rez });
  s = walk(s, seen, rez);
  expect(s.cards[OTOROSHI]?.rezzed).toBe(true);
  expect(s.pendingChoice?.chooser).toBe("corp");
  return { s, server1 };
}

describe("Holmegaard's \"cannot access cards\" refuses Otoroshi's access (CR 7.4.2)", () => {
  it("after Holmegaard's trace succeeds, PAD Campaign is not accessed when Otoroshi places 3 counters on it, and the run goes on with no breach", () => {
    const seen: GameEvent[] = [];
    const ready = otoroshiAfter([HOLMEGAARD, OTOROSHI], seen);
    let s = ready.s;
    expect(s.cards[HOLMEGAARD]?.rezzed).toBe(true);
    s = take(s, { type: "choose_option", optionId: `otoroshi:${PAD}:3` }, seen);
    expect(s.cards[PAD]?.advancementCounters).toBe(3);
    // No access: no access step, no trash offer.
    expect(legalActions(s).some((a) => a.type === "trash_accessed")).toBe(
      false,
    );
    expect(legalActions(s).some((a) => a.type === "finish_access")).toBe(false);
    // The run goes on.
    expect(s.run).not.toBeNull();
    s = walk(s, seen);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(seen.filter((e) => e.kind === "access_card")).toEqual([]);
    expect(seen.filter((e) => e.kind === "breach_server")).toEqual([]);
    expect(seen.filter((e) => e.kind === "pass_ice")).toMatchObject([
      { ice: HOLMEGAARD },
      { ice: OTOROSHI },
    ]);
    expect(s.cards[PAD]?.zone).toBe(`server:${ready.server1}:root`);
    expect(s.cards[PAD]?.rezzed).toBeFalsy();
    expect(s.cards[PAD]?.advancementCounters).toBe(3);
    expect(s.corp.discardPile).not.toContain(PAD);
  });

  it("control: with Holmegaard left unrezzed, the Runner who cannot pay 3 accesses PAD Campaign when Otoroshi places 3 counters on it", () => {
    const seen: GameEvent[] = [];
    const ready = otoroshiAfter([OTOROSHI], seen);
    let s = ready.s;
    expect(s.cards[HOLMEGAARD]?.rezzed).toBeFalsy();
    s = take(s, { type: "choose_option", optionId: `otoroshi:${PAD}:3` }, seen);
    // With 0 credits the Runner cannot pay 3; if asked, they are accessed.
    if (s.pendingChoice) {
      expect(
        s.pendingChoice.options.some((o) => o.id === "pay-avoid-access"),
      ).toBe(false);
      s = take(s, { type: "choose_option", optionId: "access-card" }, seen);
    }
    expect(seen.filter((e) => e.kind === "access_card")).toMatchObject([
      { card: PAD },
    ]);
    expect(s.cards[PAD]?.advancementCounters).toBe(3);
  });
});
