/**
 * A run a card starts announces its attacked server in the Initiation
 * Phase like the basic run action, so an ability that says the Runner
 * "cannot run on" or "cannot initiate a run on" a server refuses both
 * (CR 6.3.2a, 6.9.1a).
 *
 * Written from the rules and the printed text alone (TL-backfill-6), with
 * the game set up by legal moves (tests/helpers/game.ts):
 * - Off the Grid: "Install only in a remote server. The Runner cannot
 *   initiate a run on this server."
 * - Jinteki: Replicating Perfection: "The Runner cannot run on remote
 *   servers. Ignore this ability until the end of the turn whenever the
 *   Runner runs on a central server."
 * - Dirty Laundry and Inside Job each print "Run any server."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  serverOf,
  toRunnerAction,
} from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whether the engine lists `action` and accepts it when sent. */
function allowed(s: GameState, action: Action) {
  const fields = (a: Action) =>
    JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));
  const same = (a: Action) => fields(a) === fields(action);
  return {
    listed: legalActions(s).some(same),
    accepted: applyAction(s, action).ok,
  };
}

const ALLOWED = { listed: true, accepted: true };
const REFUSED = { listed: false, accepted: false };

/** The Runner's first action, with Off the Grid rezzed alone in a remote. */
function offTheGridBoard(): { s: GameState; remote: ServerId } {
  let s = newGame({ hq: ["off-the-grid"], grip: ["dirty-laundry"] });
  // Off the Grid's rez cost is 6; the Corp starts with 5 credits.
  s = act(s, { type: "basic_gain_credit" });
  s = corpInstall(s, "off-the-grid-1", "new");
  s = rez(s, "off-the-grid-1");
  const remote = serverOf(s, "off-the-grid-1");
  return { s: toRunnerAction(endTurn(s)), remote };
}

/** The Runner's first action against Replicating Perfection, with one remote. */
function replicatingPerfectionBoard(): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: ["ice-wall"],
    grip: ["dirty-laundry", "inside-job"],
    corpIdentity: "jinteki-replicating-perfection",
  });
  s = corpInstall(s, "ice-wall-1", "new");
  const remote = serverOf(s, "ice-wall-1");
  return { s: toRunnerAction(endTurn(s)), remote };
}

describe("a run event obeys the same restrictions on the attacked server as the basic run (CR 6.3.2a)", () => {
  it("Off the Grid: Dirty Laundry cannot be played on Off the Grid's server, as the basic run cannot be made on it (CR 6.3.2a)", () => {
    const { s, remote } = offTheGridBoard();
    expect(s.cards["off-the-grid-1"]?.rezzed).toBe(true);
    expect(allowed(s, { type: "basic_run", serverId: remote })).toEqual(
      REFUSED,
    );
    expect(
      allowed(s, {
        type: "play_event",
        cardId: "dirty-laundry-1",
        serverId: remote,
      }),
    ).toEqual(REFUSED);
  });

  it("control: with Off the Grid rezzed, Dirty Laundry may be played on HQ (CR 6.3.2a)", () => {
    const { s } = offTheGridBoard();
    expect(
      allowed(s, {
        type: "play_event",
        cardId: "dirty-laundry-1",
        serverId: "hq",
      }),
    ).toEqual(ALLOWED);
  });

  it("Replicating Perfection: before any run on a central server, Inside Job and Dirty Laundry cannot be played on a remote server, as the basic run cannot be made on it (CR 6.3.2a)", () => {
    const { s, remote } = replicatingPerfectionBoard();
    expect(allowed(s, { type: "basic_run", serverId: remote })).toEqual(
      REFUSED,
    );
    expect(
      allowed(s, {
        type: "play_event",
        cardId: "inside-job-1",
        serverId: remote,
      }),
    ).toEqual(REFUSED);
    expect(
      allowed(s, {
        type: "play_event",
        cardId: "dirty-laundry-1",
        serverId: remote,
      }),
    ).toEqual(REFUSED);
  });

  it("control: against Replicating Perfection, Inside Job may be played on HQ, and after that run on a central server Dirty Laundry may be played on the remote (CR 6.3.2a)", () => {
    const board = replicatingPerfectionBoard();
    const remote = board.remote;
    let s = board.s;
    expect(
      allowed(s, {
        type: "play_event",
        cardId: "inside-job-1",
        serverId: "hq",
      }),
    ).toEqual(ALLOWED);
    s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "hq" });
    s = toRunnerAction(passRun(s));
    expect(
      allowed(s, {
        type: "play_event",
        cardId: "dirty-laundry-1",
        serverId: remote,
      }),
    ).toEqual(ALLOWED);
  });
});
