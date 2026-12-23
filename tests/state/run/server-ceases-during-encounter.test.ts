/**
 * A remote server that loses its last card while the Runner encounters
 * that card ceases to exist, and the run on it ends (CR 4.6.8d, 4.6.8e,
 * 6.2.7c). The run is neither successful nor unsuccessful (CR 4.6.8e,
 * 6.8.4b), and the game goes on: the Runner is back at their action with
 * the basic actions open (CR 5.7.1, 6.9.6d).
 *
 * Written from the rules and the printed text alone (TL-backfill-6). Each
 * game is set up by legal moves (tests/helpers/game.ts) and the ice leaves
 * its server through a printed card:
 * - Knifed (Runner): "Run any server. The first time you fully break a
 *   barrier during that run, trash that barrier."
 * - Data Mine (Corp ice): "[subroutine] Do 1 net damage. Trash Data Mine."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PASSIVE: readonly Action["type"][] = [
  "access_card",
  "finish_access",
  "finish_breach",
  "continue_run",
  "pass_window",
];

/**
 * Take one listed action and keep its events. Throws when the engine
 * refuses it.
 */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  events.push(...result.events);
  return result.state;
}

/**
 * Local walker (no shared helper walks a run a card started and keeps its
 * events): every window passed, no jack out, the breach accessed as
 * offered, and the Corp rezzes the ice in `rez` on approach. Stops when
 * `until` holds, a choice opens, or the Runner is back at their action.
 */
function walk(
  s: GameState,
  events: GameEvent[],
  opts: { rez?: readonly string[]; until?: (s: GameState) => boolean } = {},
): GameState {
  for (let n = 0; n < 200; n++) {
    s = answerBreachOnly(s);
    if (opts.until?.(s)) return s;
    if (s.pendingChoice || s.done) return s;
    if (!s.run && s.timingKey === "runner.takeAction") return s;
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "rez_ice" && (opts.rez ?? []).includes(a.cardId),
      ) ?? PASSIVE.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (!next) {
      throw new Error(
        `walk: no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next, events);
  }
  throw new Error("walk: did not stop");
}

/** Where the Runner may take a basic action again (CR 5.7.1). */
function runnerMayAct(s: GameState) {
  const legal = legalActions(s);
  return {
    run: s.run,
    activeSide: s.activeSide,
    gainCredit: legal.some((a) => a.type === "basic_gain_credit"),
    draw: legal.some((a) => a.type === "basic_draw"),
  };
}

const MAY_ACT = {
  run: null,
  activeSide: "runner",
  gainCredit: true,
  draw: true,
};

const endRuns = (events: readonly GameEvent[]) =>
  events.filter((e) => e.kind === "end_run");

describe("a remote server that loses its last card during an encounter ceases to exist and the run ends (CR 4.6.8e, 6.2.7c)", () => {
  it("Knifed trashes the only ice of a remote while the Runner encounters it: the server is gone, the run ends neither successful nor unsuccessful, and the Runner takes basic actions again (CR 4.6.8d, 4.6.8e, 6.8.4b, 6.9.6d)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["knifed", "corroder"] });
    s = corpInstall(s, "ice-wall-1", "new");
    const remote: ServerId = serverOf(s, "ice-wall-1");
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");

    const events: GameEvent[] = [];
    s = act(s, { type: "play_event", cardId: "knifed-1", serverId: remote });
    s = walk(s, events, {
      rez: ["ice-wall-1"],
      until: (x) => x.run?.phase === "encounter_ice" && !x.pendingChoice,
    });
    expect(s.run?.phase).toBe("encounter_ice");
    expect(events).toContainEqual({ kind: "encounter_ice", ice: "ice-wall-1" });

    // Corroder: "Interface → 1[credit]: Break 1 barrier subroutine." Ice
    // Wall has one subroutine, so this fully breaks the barrier.
    s = step(
      s,
      { type: "break_subroutine", breakerId: "corroder-1", subIndex: 0 },
      events,
    );
    s = walk(s, events);

    // Ice Wall went to Archives; the remote held nothing else (CR 4.6.8d).
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(
      getPublicView(s, "runner").servers.map((server) => server.id),
    ).not.toContain(remote);
    // The run ended once, neither successful nor unsuccessful (CR 4.6.8e).
    expect(endRuns(events)).toEqual([
      { kind: "end_run", server: remote, outcome: "neither" },
    ]);
    // The game goes on: the Runner may take basic actions (CR 6.9.6d).
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });

  it("Data Mine trashes itself, the only card of a remote, during the encounter: the server is gone, the run ends neither successful nor unsuccessful, and the Runner takes basic actions again (CR 4.6.8d, 4.6.8e, 6.8.4b, 6.9.6d)", () => {
    let s = newGame({ hq: ["data-mine"] });
    s = corpInstall(s, "data-mine-1", "new");
    const remote: ServerId = serverOf(s, "data-mine-1");
    s = endTurn(s);

    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: remote }, events);
    // Nobody breaks the subroutine: it resolves (CR 6.9.3c).
    s = walk(s, events, { rez: ["data-mine-1"] });

    expect(s.corp.discardPile).toContain("data-mine-1");
    expect(
      getPublicView(s, "runner").servers.map((server) => server.id),
    ).not.toContain(remote);
    expect(endRuns(events)).toEqual([
      { kind: "end_run", server: remote, outcome: "neither" },
    ]);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });
});
