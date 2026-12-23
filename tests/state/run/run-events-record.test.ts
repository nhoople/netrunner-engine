/**
 * The events a run records (TL-backfill-6), written from the rules alone:
 * - starting a run sets the Runner's position to the outermost ice
 *   protecting the attacked server (CR 6.9.1d), recorded as the Runner's
 *   move to that position;
 * - the run's end is recorded with whether it was successful: a run that
 *   reached the Success Phase is successful (CR 6.9.5a), and one the
 *   Runner jacked out of before it is unsuccessful (CR 6.9.4c, 6.9.6c).
 *
 * The game is set up by legal moves (tests/helpers/game.ts); each step's
 * events are the ones `applyAction` returns beside the state.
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
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import { playRunToEnd, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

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

const PASSIVE: readonly Action["type"][] = [
  "access_card",
  "finish_access",
  "finish_breach",
  "continue_run",
  "pass_window",
];

/**
 * Local walker: `playRunToEnd` (tests/helpers/setup.ts) throws on the
 * hidden "breach or not" question a grip card stands in for after a
 * successful run on HQ, since it checks for an open choice before
 * answering it. This answers it with `answerBreachOnly` (that step
 * accesses nothing and does not end the run), passes every window, does
 * not jack out, accesses as offered, and keeps each step's events until
 * the run is over.
 */
function walk(s: GameState, events: GameEvent[]): GameState {
  for (let n = 0; n < 200 && s.run; n++) {
    s = answerBreachOnly(s);
    if (s.pendingChoice) throw new Error(`walk: a choice at ${s.timingKey}`);
    const legal = legalActions(s);
    const next = PASSIVE.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!next) throw new Error(`walk: no passive step at ${s.timingKey}`);
    s = step(s, next, events);
  }
  return s;
}

/** The Runner's first action, with Ice Wall installed unrezzed on HQ. */
function iceWallOnHq(): GameState {
  let s = newGame({ hq: ["ice-wall"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  return toRunnerAction(endTurn(s));
}

describe("the events a run records (CR 6.9.1d, 6.9.6)", () => {
  it("starting a run on HQ records the Runner moving to the position of the outermost ice, after the run is initiated (CR 6.9.1a, 6.9.1d)", () => {
    const s = iceWallOnHq();
    const events: GameEvent[] = [];
    step(s, { type: "basic_run", serverId: "hq" }, events);
    const run = events.findIndex((e) => e.kind === "run_server");
    const move = events.findIndex((e) => e.kind === "move_runner");
    expect(events[run]).toEqual({
      kind: "run_server",
      server: "hq",
      source: null,
    });
    expect(events[move]).toEqual({
      kind: "move_runner",
      server: "hq",
      position: 0,
      ice: "ice-wall-1",
    });
    expect(move).toBeGreaterThan(run);
  });

  it("a run that reaches the Success Phase records its end as successful (CR 6.9.5a, 6.9.6d)", () => {
    let s = toRunnerAction(endTurn(newGame()));
    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    s = walk(s, events);
    expect(s.run).toBeNull();
    expect(events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "successful" },
    ]);
  });

  it("a run the Runner jacks out of records its end as unsuccessful (CR 6.9.4c, 6.9.6c, 6.9.6d)", () => {
    // Ice Wall stays unrezzed, so the Runner passes it (CR 6.9.2c) and
    // reaches the jack out choice (CR 6.9.4c).
    let s = startRunAt(iceWallOnHq(), "hq", "movement", 0, {
      step: "run.jackOutWindow",
    });
    const events: GameEvent[] = [];
    s = step(s, { type: "jack_out" }, events);
    if (s.run) playRunToEnd(s, (e) => events.push(...e));
    expect(events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "unsuccessful" },
    ]);
  });
});
