/**
 * Pinhole Threading run on HQ: the access in another server's root replaces
 * the breach of HQ (written from the rules and the printed text alone).
 *
 * Pinhole Threading: "Run any server. If successful, instead of breaching
 * the attacked server, access 1 card in the root of another server. If that
 * card is an agenda, you cannot steal or trash it during this access."
 * Hostile Takeover: an agenda worth 1 agenda point.
 *
 * CR 6.7.4b: ""If successful" abilities frequently create lingering effects
 * (see section 9.10) that modify the procedure for accessing cards or
 * replace breaching the attacked server with another effect entirely."
 * CR 7.1.1: "Accessing is the process of the Corp showing one of their cards
 * to the Runner for potential interaction." So the Runner accesses Hostile
 * Takeover in Server 1's root and cannot steal it, accesses no card in HQ
 * (HQ is not breached), and the run ends successful.
 *
 * The game is set up by legal actions (tests/helpers/game.ts).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { corpInstall, endTurn, newGame, serverOf } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const PINHOLE = "pinhole-threading-1";
const HT = (n: number) => `hostile-takeover-${n}`;

/** Take `action`, which must be legal now, and add its events to `seen`. */
function take(s: GameState, action: Action, seen: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  seen.push(...result.events);
  return result.state;
}

/** Pass or go on with the run, keeping the events, until `stop` holds or a choice or access step opens. */
function passUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  seen: GameEvent[],
): GameState {
  for (let i = 0; i < 40; i++) {
    if (stop(s) || s.pendingChoice) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = take(s, next, seen);
  }
  throw new Error("passUntil: the stop was not reached");
}

/**
 * HQ with no ice holding 2 Hostile Takeovers; a third Hostile Takeover in
 * the root of Server 1. Returns the Runner's first action, Pinhole Threading
 * in the grip.
 */
function pinholeReady(): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["hostile-takeover", "hostile-takeover", "hostile-takeover"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign"],
    grip: ["pinhole-threading"],
  });
  // Only the real cards dealt: PAD Campaign 1 was the Corp's first draw.
  setZone(s, "corp:hq", [HT(1), HT(2), HT(3)]);
  setZone(s, "corp:rd", ["pad-campaign-2", "pad-campaign-3"]);
  setZone(s, "runner:grip", [PINHOLE]);
  s = corpInstall(s, HT(1), "new");
  const server1 = serverOf(s, HT(1));
  s = endTurn(s);
  expect(s.servers.hq.ice).toEqual([]);
  expect(s.corp.hand).toEqual([HT(2), HT(3)]);
  expect(s.runner.clicks).toBe(4);
  return { s, server1 };
}

describe("Pinhole Threading: the access in another root replaces the HQ breach (CR 6.7.4b, 7.1.1)", () => {
  it("the Runner accesses Hostile Takeover in Server 1's root, cannot steal it, accesses no HQ card, and the run ends successful", () => {
    const ready = pinholeReady();
    let s = ready.s;
    const seen: GameEvent[] = [];
    s = take(s, { type: "play_event", cardId: PINHOLE, serverId: "hq" }, seen);
    s = passUntil(
      s,
      (x) =>
        legalActions(x).some((a) =>
          ["access_card", "steal_agenda", "finish_access"].includes(a.type),
        ),
      seen,
    );
    // If a choice of root card opens, Hostile Takeover is the only card in
    // the root of another server.
    if (s.pendingChoice) {
      const option = s.pendingChoice.options.find((o) => o.id.includes(HT(1)));
      expect(option, "Hostile Takeover is offered").toBeDefined();
      s = take(s, { type: "choose_option", optionId: option!.id }, seen);
    }
    expect(seen.filter((e) => e.kind === "access_card")).toMatchObject([
      { card: HT(1) },
    ]);
    // "you cannot steal or trash it during this access."
    expect(legalActions(s).some((a) => a.type === "steal_agenda")).toBe(false);
    expect(legalActions(s).some((a) => a.type === "trash_accessed")).toBe(
      false,
    );
    s = take(s, { type: "finish_access" }, seen);
    s = passUntil(
      s,
      (x) => !x.run && x.timingKey === "runner.takeAction",
      seen,
    );

    expect(s.cards[HT(1)]?.zone).toBe(`server:${ready.server1}:root`);
    expect(s.runner.scoreArea).toEqual([]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(0);
    // No HQ card accessed, HQ not breached.
    expect(s.corp.hand).toEqual([HT(2), HT(3)]);
    expect(seen.filter((e) => e.kind === "access_card")).toHaveLength(1);
    expect(seen.filter((e) => e.kind === "breach_server")).toEqual([]);
    // The run on HQ ended successful.
    expect(
      seen.filter((e) => e.kind === "declare_run_successful"),
    ).toMatchObject([{ server: "hq" }]);
    expect(seen.filter((e) => e.kind === "declare_run_unsuccessful")).toEqual(
      [],
    );
    expect(seen.filter((e) => e.kind === "end_run")).toHaveLength(1);
    // Back in the Runner's action phase.
    expect(s.pendingChoice).toBeNull();
    expect(getPublicView(s, "runner").run).toBeNull();
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.takeAction");
    expect(s.runner.clicks).toBe(3);
    expect(legalActions(s)).toContainEqual({ type: "basic_gain_credit" });
  });
});
