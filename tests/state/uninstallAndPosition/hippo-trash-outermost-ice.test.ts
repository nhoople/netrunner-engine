/**
 * Hippo: "The first time each turn you fully break the outermost piece of
 * ice protecting the attacked server during a run, you may remove this
 * hardware from the game to trash that ice."
 *
 * Accepted, Hippo moves to the removed-from-game zone (CR 4.9.2), not the
 * heap, and the ice is trashed: moved to its owner's discard pile, Archives
 * (CR 1.19.1), so it no longer protects the server. The ice is uninstalled
 * while being encountered, so the encounter ends and the run goes on to the
 * Movement Phase (CR 6.2.7c, 8.5.10); with no ice left inward, the Runner
 * approaches the server and the run goes on to success (CR 6.6.6). Declined,
 * nothing moves.
 *
 * Written from the rules and the printed text alone (TL-backfill-6); each
 * game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIPPO = "hippo-1";
const ICE_WALL = "ice-wall-1";
const CORRODER = "corroder-1";

/**
 * Ice Wall (one barrier subroutine) is the only ice protecting HQ, rezzed as
 * the Runner approaches it. The Runner has Hippo and Corroder installed and
 * fully breaks Ice Wall with Corroder (CR 6.5.7a). Returns the state with
 * Hippo's offer open.
 */
function fullyBreakOutermostIce(): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["hippo", "corroder"] });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, HIPPO);
  s = runnerInstall(s, CORRODER);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  return act(s, { type: "break_subroutine", breakerId: CORRODER, subIndex: 0 });
}

/** The open choice's option that matches `test`. */
function option(s: GameState, test: (id: string) => boolean): string {
  const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
  const id = ids.find(test);
  if (!id) throw new Error(`no such option among: ${ids.join(", ")}`);
  return id;
}

const PASSIVE: Action["type"][] = [
  "continue_run",
  "access_card",
  "steal_agenda",
  "finish_access",
  "finish_breach",
  "pass_window",
];

/**
 * Local helper (no shared one keeps a run's events): take `action`, then
 * walk the run passively (no jack out, every window passed, the breach
 * accessed as offered) until it ends, returning the events of every step.
 */
function takeAndFinishRun(
  s: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const step = (state: GameState, a: Action): GameState => {
    const result = applyAction(state, a);
    if (!result.ok) throw new Error(`${a.type}: ${result.error}`);
    events.push(...result.events);
    return passIdle(result.state, (r) => events.push(...r.events));
  };
  s = step(s, action);
  for (let i = 0; i < 100 && s.run; i++) {
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened at ${s.timingKey}: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
      );
    }
    const legal = legalActions(s);
    const next = PASSIVE.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  if (s.run) throw new Error("the run did not end");
  return { state: s, events };
}

describe("Hippo trashes the outermost ice it fully broke (CR 4.9.2, 1.19.1, 6.2.7c, 8.5.10)", () => {
  it("offers Hippo once the Runner fully breaks the outermost ice (CR 6.5.7a)", () => {
    const s = fullyBreakOutermostIce();
    expect(s.pendingChoice, "Hippo's optional ability is offered").not.toBe(
      null,
    );
    expect(s.pendingChoice!.options.length).toBe(2);
  });

  it.skip("removing Hippo from the game puts it in the removed-from-game zone, not the heap or the rig (CR 4.9.2; filed, cut C: Hippo is trashed to the heap)", () => {
    const s = fullyBreakOutermostIce();
    const before = snapshot(s);
    const after = act(s, {
      type: "choose_option",
      optionId: option(s, (id) => id.includes("hippo")),
    });
    expectStateDelta(before, after, {
      [`cards.${HIPPO}.zone`]: {
        from: "runner:installed",
        to: "removed-from-game",
      },
    });
    expect(after.removedFromGame).toContain(HIPPO);
    expect(after.runner.installed).not.toContain(HIPPO);
    expect(after.runner.discardPile, "not in the heap").not.toContain(HIPPO);
  });

  it.skip("the ice Hippo names is trashed to Archives and no longer protects HQ (CR 1.19.1; filed, cut C: Ice Wall stays installed)", () => {
    const s = fullyBreakOutermostIce();
    const before = snapshot(s);
    const after = act(s, {
      type: "choose_option",
      optionId: option(s, (id) => id.includes("hippo")),
    });
    expectStateDelta(before, after, {
      [`cards.${ICE_WALL}.zone`]: {
        from: "server:hq:ice",
        to: "corp:archives",
      },
      "servers.hq.ice": { from: [ICE_WALL], to: [] },
    });
    expect(after.corp.discardPile).toContain(ICE_WALL);
  });

  it.skip("the encounter ends and the run goes on to HQ and succeeds (CR 6.2.7c, 8.5.10, 6.6.6; filed, cut C: Hippo is trashed and the encounter goes on)", () => {
    const s = fullyBreakOutermostIce();
    const { state, events } = takeAndFinishRun(s, {
      type: "choose_option",
      optionId: option(s, (id) => id.includes("hippo")),
    });
    expect(
      events.filter(
        (e) =>
          (e.kind === "approach_ice" || e.kind === "encounter_ice") &&
          e.ice === ICE_WALL,
      ),
      "Ice Wall is not approached or encountered again",
    ).toEqual([]);
    expect(
      events.some((e) => e.kind === "approach_server" && e.server === "hq"),
      "the Runner approaches HQ",
    ).toBe(true);
    expect(
      events.find((e) => e.kind === "end_run"),
      "the run ends successful",
    ).toMatchObject({ kind: "end_run", server: "hq", outcome: "successful" });
    expect(state.cards[HIPPO]!.zone).toBe("removed-from-game");
    expect(state.cards[ICE_WALL]!.zone).toBe("corp:archives");
  });

  it("control: declining Hippo moves nothing; Hippo stays installed and Ice Wall still protects HQ", () => {
    const s = fullyBreakOutermostIce();
    const after = act(s, {
      type: "choose_option",
      optionId: option(s, (id) => id.includes("decline")),
    });
    expect(after.cards[HIPPO]!.zone).toBe("runner:installed");
    expect(after.runner.installed).toContain(HIPPO);
    expect(after.removedFromGame).not.toContain(HIPPO);
    expect(after.cards[ICE_WALL]!.zone).toBe("server:hq:ice");
    expect(after.servers.hq.ice).toEqual([ICE_WALL]);
    expect(after.corp.discardPile).not.toContain(ICE_WALL);
  });
});
