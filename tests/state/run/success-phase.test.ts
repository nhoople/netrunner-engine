/**
 * CR adherence M1: Crisium / Flagship success ternary (CR 6.8.4a).
 * Reaching Success Phase with runsCannotBeSuccessful must leave
 * `run.successful === null` — not collapse to unsuccessful.
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  CR,
  evalEffect,
  fx,
  getCardDef,
  instantiateCard,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { passIdle } from "../../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return passIdle(r.state);
}

/** Runner turn, empty archives, optional rezzed upgrade on a central. */
function runnerReadyWithUpgrade(
  defId: "crisium-grid" | "flagship",
  serverId: ServerId,
): GameState {
  let s = createInitialState();
  s = structuredClone(s);
  const up = instantiateCard(defId, "up-1", `server:${serverId}:root`);
  up.rezzed = true;
  up.faceup = true;
  s.cards["up-1"] = up;
  s.servers[serverId]!.root = ["up-1"];
  s.servers[serverId]!.ice = [];
  s.servers.archives.ice = [];
  s.activeSide = "runner";
  s.timingKey = "runner.takeAction";
  s.runner.clicks = 4;
  return s;
}

describe("CR M1 — success ternary (6.8.4a)", () => {
  it("CR cite resolves for notUnsuccessfulWhenReachedSuccessPhase", () => {
    expect(CR.notUnsuccessfulWhenReachedSuccessPhase).toEqual({
      number: "6.8.4a",
      id: "rule_not_unsuccessful_when_reached_success_phase",
    });
    expect(getCardDef("crisium-grid").runsCannotBeSuccessful).toBe(true);
    expect(getCardDef("flagship").runsCannotBeSuccessful).toBe(true);
  });

  it("Flagship on HQ: blocked success is not run_unsuccessful (CR 6.8.4a)", () => {
    let s = runnerReadyWithUpgrade("flagship", "hq");
    // Empty ice so the run walks to Success Phase immediately.
    s.servers.hq.ice = [];

    // Capture ternary mid-success by evaluating conds against a synthetic
    // post-success state that mirrors the host outcome.
    const mid = structuredClone(s);
    mid.run = {
      attackedServerId: "hq",
      phase: "success",
      position: null,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    const src = instantiateCard("phoneutria", "ph-1", "server:hq:ice");
    mid.cards["ph-1"] = src;
    expect(
      evalEffect(
        { state: mid, sourceId: "ph-1" },
        {
          op: "if",
          cond: { op: "run_unsuccessful" },
          then: fx.do({ kind: "give_tags", amount: 1 }),
        },
      ).ok,
    ).toBe(true);
    expect(mid.runner.tags).toBe(0);
    expect(
      evalEffect(
        { state: mid, sourceId: "ph-1" },
        {
          op: "if",
          cond: { op: "run_successful" },
          then: fx.do({ kind: "give_tags", amount: 1 }),
        },
      ).ok,
    ).toBe(true);
    expect(mid.runner.tags).toBe(0);

    s = must(s, { type: "basic_run", serverId: "hq" });
    // The Runner does not jack out (CR 6.9.4c).
    // Both players pass until the run ends, keeping the events.
    const events: GameEvent[] = [];
    let action: Action = { type: "continue_run" };
    for (let i = 0; i < 20 && s.run; i++) {
      const r = applyAction(s, action);
      if (!r.ok) throw new Error(r.error);
      events.push(...r.events);
      s = r.state;
      action = { type: "pass_window" };
    }
    expect(s.run).toBeNull();
    expect(s.turn.successfulRunThisTurn).toBe(false);
    expect(s.turn.successfulHqRunThisTurn).toBe(false);
    // Neither declared successful nor unsuccessful.
    expect(
      events.filter(
        (e) =>
          e.kind === "declare_run_successful" ||
          e.kind === "declare_run_unsuccessful",
      ),
    ).toEqual([]);
    expect(events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "neither" },
    ]);
  });

  it("ETR still declares unsuccessful (successful === false)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: { iceId: "corp-ice-1", broken: [false] },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    const r = evalEffect({ state: s, sourceId: "corp-ice-1" }, fx.etr());
    expect(r.ok).toBe(true);
    expect(s.run!.successful).toBe(false);
    expect(s.run!.endedTheRun).toBe(true);
    expect(
      evalEffect(
        { state: s, sourceId: "corp-ice-1" },
        {
          op: "if",
          cond: { op: "run_unsuccessful" },
          then: fx.do({ kind: "give_tags", amount: 1 }),
        },
      ).ok,
    ).toBe(true);
    expect(s.runner.tags).toBe(1);
  });
});
