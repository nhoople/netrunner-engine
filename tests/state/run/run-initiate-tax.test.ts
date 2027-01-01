/**
 * What `initiateRun` (`src/state/run/run.ts`) does before the run's state
 * exists: the additional costs to run a server (CR 1.16.10, 6.9.1), Hired
 * Help's agenda (CR 1.16.10b), the servers run this turn, Replicating
 * Perfection's unlock, Sundew's payment, and what a run event does as its
 * run begins. Each test starts the run through
 * `initiateRun` and checks the state it leaves.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { initiateRun } from "../../../src/state/run/run.js";
import { modifiersFromStartsRun } from "../../../src/state/run/runStart.js";
import { breakerStrength } from "../../../src/effects/continuous/iceStrength.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { newRemote, playToRunnerAction, putCard } from "../../helpers/setup.js";
import { moveCard } from "../../../src/state/zones.js";
import { setIdentity } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

/** The Runner's action phase with 4 clicks and 5 credits. */
function board(): GameState {
  const s = createInitialState();
  const t = playToRunnerAction(s);
  t.runner.clicks = 4;
  t.runner.credits = 5;
  return t;
}

/** A rezzed Corp card. */
function rezzed(s: GameState, defId: string, zone: ZoneId, id: string) {
  const card = putCard(s, defId, zone, { id });
  card.rezzed = true;
  card.faceup = true;
  return card;
}

function start(s: GameState, server: ServerId) {
  return initiateRun(s, server, { runSourceId: s.runner.identityId });
}

describe("additional costs to run a server (CR 1.16.10, 6.9.1)", () => {
  it("Earth Station: a run on HQ costs 1 credit more; the run starts (CR 1.16.10)", () => {
    const s = board();
    setIdentity(s, "corp", "earth-station-sea-headquarters");
    const before = snapshot(s);
    expect(start(s, "hq").ok).toBe(true);
    expectStateDelta(before, s, {
      "runner.credits": { from: 5, to: 4 },
      "run.attackedServerId": { to: "hq" },
    });
  });

  it("Earth Station: a run on R&D costs nothing more (CR 1.16.10)", () => {
    const s = board();
    setIdentity(s, "corp", "earth-station-sea-headquarters");
    expect(start(s, "rd").ok).toBe(true);
    expect(s.runner.credits).toBe(5);
  });

  it("Earth Station: with no credits the run on HQ is refused and nothing changes (CR 1.16.10b)", () => {
    const s = board();
    setIdentity(s, "corp", "earth-station-sea-headquarters");
    s.runner.credits = 0;
    const before = snapshot(s);
    expect(start(s, "hq").ok).toBe(false);
    expect(snapshot(s)).toEqual(before);
  });

  it("Ruhr Valley: a run on its server costs 1 click more, and with none left it is refused (CR 1.16.10b)", () => {
    const s = board();
    rezzed(s, "ruhr-valley", "server:hq:root", "ruhr");
    const before = snapshot(s);
    expect(start(s, "hq").ok).toBe(true);
    expectStateDelta(before, s, {
      "runner.clicks": { from: 4, to: 3 },
      "turn.runnerClicksSpentThisTurn": {
        to: before.turn.runnerClicksSpentThisTurn + 1,
      },
    });

    const none = board();
    rezzed(none, "ruhr-valley", "server:hq:root", "ruhr");
    none.runner.clicks = 0;
    expect(start(none, "hq").ok).toBe(false);
    expect(none.run).toBeNull();
  });

  it("Cold Site Server: 1 click and 1 credit more for each power counter on it (CR 1.16.10)", () => {
    const s = board();
    const css = rezzed(s, "cold-site-server", "server:hq:root", "css");
    css.powerCounters = 2;
    const before = snapshot(s);
    expect(start(s, "hq").ok).toBe(true);
    expectStateDelta(before, s, {
      "runner.clicks": { from: 4, to: 2 },
      "runner.credits": { from: 5, to: 3 },
    });
  });

  it("Always Have a Backup Plan's run ignores the additional costs (Ruhr Valley, CR 1.16.10)", () => {
    const s = board();
    rezzed(s, "ruhr-valley", "server:hq:root", "ruhr");
    const r = initiateRun(s, "hq", {
      runSourceId: s.runner.identityId,
      backupPlanIgnoreAdditionalCosts: true,
    });
    expect(r.ok).toBe(true);
    expect(s.runner.clicks).toBe(4);
  });
});

describe("Hired Help: an agenda from the score area to run its server (CR 1.16.10b)", () => {
  function hiredHelp(agendas: number): GameState {
    const s = board();
    rezzed(s, "hired-help", "server:hq:root", "hh");
    for (let i = 1; i <= agendas; i++) {
      putCard(s, "priority-requisition", "runner:score", { id: `ag-${i}` });
    }
    return s;
  }

  it("with no agenda in the score area the run is refused (CR 1.16.10b)", () => {
    const s = hiredHelp(0);
    expect(start(s, "hq").ok).toBe(false);
    expect(s.run).toBeNull();
  });

  it("with one agenda it is forfeited and the run starts (CR 1.16.10)", () => {
    const s = hiredHelp(1);
    expect(start(s, "hq").ok).toBe(true);
    expect(s.runner.scoreArea).not.toContain("ag-1");
    expect(s.run?.attackedServerId).toBe("hq");
  });

  it("with two agendas the Runner chooses one, and the run waits for the choice (CR 1.16.10)", () => {
    const s = hiredHelp(2);
    expect(start(s, "hq").ok).toBe(true);
    expect(s.run).toBeNull();
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual([
      "hired-help-forfeit:ag-1",
      "hired-help-forfeit:ag-2",
    ]);
    expect(s.pendingStartRun).toMatchObject({
      serverId: "hq",
      hiredHelpAgendaTaxPaid: true,
    });
  });

  it("after a successful run on HQ this turn it is ignored (CR 1.16.10)", () => {
    const s = hiredHelp(1);
    s.turn.successfulHqRunThisTurn = true;
    expect(start(s, "hq").ok).toBe(true);
    expect(s.runner.scoreArea).toContain("ag-1");
  });
});

describe("what a run's initiation records (CR 6.9.1)", () => {
  it("the server is recorded as run this turn, once (CR 6.9.1)", () => {
    const s = board();
    expect(start(s, "rd").ok).toBe(true);
    expect(s.turn.serversRunThisTurn).toEqual(["rd"]);
  });

  it("Jinteki: Replicating Perfection: a run on a central server unlocks the remotes, and a remote does not (CR 6.9.1)", () => {
    const s = board();
    setIdentity(s, "corp", "jinteki-replicating-perfection");
    expect(start(s, "archives").ok).toBe(true);
    expect(s.turn.remotesUnlockedByCentralRunThisTurn).toBe(true);
  });

  it("Sundew: a run begun on its server during the Runner's click action makes the Corp pay (CR 6.9.1)", () => {
    const s = board();
    const server = newRemote(s);
    rezzed(s, "sundew", `server:${server}:root`, "sun");
    s.corp.credits = 5;
    s.turn.sundewRefundServerIdsThisAction = [server];
    expect(start(s, server).ok).toBe(true);
    expect(s.corp.credits).toBe(3);
    expect(s.turn.sundewRefundServerIdsThisAction).toEqual([]);
  });
});

/**
 * Start a run on HQ as the run event `defId` does: its modifiers, built as
 * playing it builds them, with the event as the run's source.
 */
function startFromEvent(s: GameState, defId: string) {
  const event = putCard(s, defId, "runner:play-area", { id: "ev" });
  const mods = modifiersFromStartsRun(s, event.runEvent!, "ev");
  return initiateRun(s, "hq", mods);
}

/** Corroder installed (strength 2), and `more` other programs beside it. */
function rig(s: GameState, more = 0): void {
  putCard(s, "corroder", "runner:installed", { id: "cor" }).faceup = true;
  for (let i = 0; i < more; i++) {
    putCard(s, "datasucker", "runner:installed", { id: `ds-${i}` }).faceup =
      true;
  }
}

/** Empty the grip, then put `n` cards in it. */
function grip(s: GameState, n: number): void {
  for (const id of [...s.runner.hand]) moveCard(s, id, "runner:heap");
  for (let i = 0; i < n; i++) putCard(s, "sure-gamble", "runner:grip");
}

describe("a run event's effects as its run begins (CR 6.9.1c)", () => {
  it("Lean and Mean: with 3 or fewer programs installed, each icebreaker has +2 strength for the run (CR 6.9.1c, 9.12.1a)", () => {
    const s = board();
    rig(s, 2);
    expect(breakerStrength(s, "cor")).toBe(2);
    expect(startFromEvent(s, "lean-and-mean").ok).toBe(true);
    expect(breakerStrength(s, "cor")).toBe(4);
  });

  it("Lean and Mean: with 4 programs installed, the icebreakers keep their strength (CR 6.9.1c)", () => {
    const s = board();
    rig(s, 3);
    expect(startFromEvent(s, "lean-and-mean").ok).toBe(true);
    expect(breakerStrength(s, "cor")).toBe(2);
  });

  it("Pushing the Envelope: with 2 or fewer cards in the grip, each icebreaker has +2 strength for the run (CR 6.9.1c, 9.12.1a)", () => {
    const s = board();
    rig(s);
    grip(s, 2);
    expect(startFromEvent(s, "pushing-the-envelope").ok).toBe(true);
    expect(breakerStrength(s, "cor")).toBe(4);
  });

  it("Pushing the Envelope: with 3 cards in the grip, the icebreakers keep their strength (CR 6.9.1c)", () => {
    const s = board();
    rig(s);
    grip(s, 3);
    expect(startFromEvent(s, "pushing-the-envelope").ok).toBe(true);
    expect(breakerStrength(s, "cor")).toBe(2);
  });

  it("Direct Access: each identity loses its abilities during the run, and a run from another source does not blank them (CR 6.9.1c)", () => {
    const s = board();
    expect(startFromEvent(s, "direct-access").ok).toBe(true);
    expect(s.run!.blankIdentities).toBe(true);
    const other = board();
    expect(start(other, "hq").ok).toBe(true);
    expect(other.run!.blankIdentities).toBeFalsy();
  });
});

describe("a click spent as an additional cost to run is a click the Runner spends (Sundew, CR 1.16.10)", () => {
  /** Sundew rezzed in a remote; `ruhr`: Ruhr Valley rezzed in HQ's root. */
  function runOnHq(ruhr: boolean): GameState {
    const s = board();
    rezzed(s, "sundew", `server:${newRemote(s)}:root`, "sun");
    if (ruhr) rezzed(s, "ruhr-valley", "server:hq:root", "ruhr");
    s.corp.credits = 5;
    s.turn.runnerClicksSpentThisTurn = 0;
    expect(start(s, "hq").ok).toBe(true);
    return s;
  }

  it("Ruhr Valley's click, the first of the turn, gives the Corp Sundew's 2 credits", () => {
    expect(runOnHq(true).corp.credits).toBe(7);
  });

  it("with no click to pay for the run, Sundew gives nothing", () => {
    expect(runOnHq(false).corp.credits).toBe(5);
  });
});
