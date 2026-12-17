/**
 * Otoroshi's access during the encounter does not use up the card's place
 * as a candidate in the breach that follows, and the subroutine resolves
 * once (written from the rules and the printed text alone).
 *
 * Otoroshi: "[subroutine] You may place up to 3 advancement counters on 1
 * card installed in the root of a remote server. If you do, the Runner
 * accesses that card unless they pay 3[credit]."
 * PAD Campaign: an asset with a trash cost of 4.
 *
 * CR 6.9.3c: "If there are unbroken subroutines that have not yet resolved
 * this encounter, the Corp resolves the next such subroutine in order.
 * Otherwise, skip to (e)." So Otoroshi's one subroutine resolves once, and
 * the encounter ends (6.9.3e) and the run goes on to the Movement Phase.
 * CR 7.1.1: "Accessing is the process of the Corp showing one of their cards
 * to the Runner for potential interaction." The access is the subroutine's,
 * not a breach. CR 7.4.1a: "Each card in the root of the breached server is
 * a candidate." CR 7.4.3: "Once the Runner chooses a candidate for access,
 * it ceases to be a candidate for the remainder of that breach." PAD
 * Campaign was not chosen during the breach of Server 1, so it is a
 * candidate there (CR 7.3.1: a breach is "the Runner accessing a particular
 * set of cards associated with that server").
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
  passRun,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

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
 * Server 1: PAD Campaign unrezzed in the root, Otoroshi its only ice. The
 * Runner (no icebreakers, 5 credits) runs it, the Corp rezzes Otoroshi on
 * approach (CR 8.1.2a) and its subroutine resolves. Returns at the Corp's
 * choice of where to place counters.
 */
function otoroshiResolves(): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["otoroshi", "pad-campaign"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign"],
  });
  // Only the real cards dealt: PAD Campaign 2 was the Corp's first draw.
  setZone(s, "corp:hq", [OTOROSHI, PAD]);
  setZone(s, "corp:rd", ["pad-campaign-3", "pad-campaign-4"]);
  setZone(s, "runner:grip", []);
  s = corpInstall(s, OTOROSHI, "new");
  const server1 = serverOf(s, OTOROSHI);
  s = corpInstall(s, PAD, { root: server1 });
  s = endTurn(s);
  s = startRun(s, server1, "encounter_ice", 0, { rez: [OTOROSHI] });
  expect(s.runner.credits).toBe(5);
  expect(s.runner.installed).toEqual([]);
  s = passRun(s);
  return { s, server1 };
}

describe("Otoroshi's access does not use up the breach's candidate; the subroutine resolves once (CR 6.9.3, 7.1.1, 7.3.1, 7.4.1, 7.4.3)", () => {
  it("after the Runner accesses PAD Campaign during the encounter, the run goes on, is successful, and the breach of Server 1 offers PAD Campaign again", () => {
    const ready = otoroshiResolves();
    let s = ready.s;
    const seen: GameEvent[] = [];
    // The Corp may place up to 3 counters on the card in the remote's root.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect((s.pendingChoice?.options ?? []).map((o) => o.id)).toContainEqual(
      `otoroshi:${PAD}:3`,
    );
    s = take(s, { type: "choose_option", optionId: `otoroshi:${PAD}:3` }, seen);
    expect(s.cards[PAD]?.advancementCounters).toBe(3);
    // The Runner pays 3 or is accessed; they decline to pay.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder((s.pendingChoice?.options ?? []).map((o) => o.id))).toEqual(
      anyOrder(["pay-avoid-access", "access-card"]),
    );
    s = take(s, { type: "choose_option", optionId: "access-card" }, seen);
    expect(seen.filter((e) => e.kind === "access_card")).toMatchObject([
      { card: PAD },
    ]);
    // The Runner may pay 4 to trash it, and declines.
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: PAD,
    });
    s = take(s, { type: "finish_access" }, seen);
    expect(s.runner.credits).toBe(5);
    expect(s.cards[PAD]?.zone).toBe(`server:${ready.server1}:root`);

    // On through the run, the Runner not jacking out, to the breach.
    for (let i = 0; i < 30 && s.run && !s.run.breaching; i++) {
      // No choice opens: the Corp is not asked to place counters again.
      expect(s.pendingChoice, `a choice at ${s.timingKey}`).toBeNull();
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`no step at ${s.timingKey}`);
      s = take(s, next, seen);
    }
    expect(s.pendingChoice).toBeNull();
    expect(seen.filter((e) => e.kind === "pass_ice")).toMatchObject([
      { ice: OTOROSHI },
    ]);
    expect(
      seen.filter((e) => e.kind === "declare_run_successful"),
    ).toHaveLength(1);
    expect(seen.filter((e) => e.kind === "breach_server")).toMatchObject([
      { server: ready.server1 },
    ]);
    expect(s.run?.breaching).toBeTruthy();
    // Otoroshi's subroutine resolved once: 3 counters, not 6.
    expect(s.cards[PAD]?.advancementCounters).toBe(3);
    // PAD Campaign is a candidate in this breach.
    expect(legalActions(s)).toContainEqual({
      type: "access_card",
      cardId: PAD,
    });
    expect(s.runner.credits).toBe(5);
  });
});
