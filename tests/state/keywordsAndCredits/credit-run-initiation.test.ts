/**
 * Which credits pay an additional cost to run (CR 1.16.10, 6.3.2b) that a run
 * event's own run asks for. Aircheck's credits can be spent the whole time the
 * event is active, and the pool's cannot, so they pay it; Overclock's can be
 * spent only during the run, which begins after the cost is paid (CR 6.3.4), so
 * the pool pays it.
 *
 * Written from the Comprehensive Rules and the cards' printed text alone.
 * Every position is played with the game builder (tests/helpers/game.ts). What
 * is left on the event is counted through play: how many times Corroder's
 * "1 credit: +1 strength" can be paid during the run while the pool pays
 * nothing. Set directly: credit pools, since how they got there is not what
 * these tests are about.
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  actFromCards,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AIRCHECK = "aircheck-1"; // play cost 1, 4 credits on it
const OVERCLOCK = "overclock-1"; // play cost 1, 5 credits on it
const COLD_SITE = "cold-site-server-1";
const pump = {
  type: "use_paid_ability",
  cardId: "corroder-1",
  abilityId: "corroder-pump",
} as const satisfies Action;

const playOn = (cardId: string, serverId: ServerId): Action => ({
  type: "play_event",
  cardId,
  serverId,
});

/** Take `action`: the engine accepts it, asks nothing more, and the run is on `server`. */
function runsOn(s: GameState, action: Action, server: ServerId): GameState {
  const result = applyAction(s, action);
  expect(result.ok ? "accepted" : result.error).toBe("accepted");
  if (!result.ok) throw new Error(result.error);
  expect(result.state.pendingChoice, "one way to pay asks nothing").toBeNull();
  expect(result.state.run?.attackedServerId).toBe(server);
  return result.state;
}

/**
 * Taking `action` begins no run on `server`: the engine refuses it, or the
 * cost goes unpaid and the run does not initiate (CR 1.16.10a).
 */
function expectNoRunOn(s: GameState, action: Action, server: ServerId): void {
  const result = applyAction(s, action);
  if (result.ok) {
    expect(result.state.run?.attackedServerId).not.toBe(server);
  }
}

/** Go on in the run to the encounter with the Ice Wall `ice`, rezzed on approach. */
const encounter = (s: GameState, ice: string): GameState =>
  walk(s, (x) => x.run?.phase === "encounter_ice", { rez: [ice] });

/**
 * At the encounter with `ice`, pay for Corroder's strength ability until the
 * Runner cannot: how many credits they could spend, and the pool after.
 */
function spendAll(s: GameState, ice: string): { paid: number; pool: number } {
  s = encounter(s, ice);
  let paid = 0;
  const canPump = (x: GameState) =>
    legalActions(x).some(
      (a) => a.type === "use_paid_ability" && a.abilityId === pump.abilityId,
    );
  while (paid < 20 && canPump(s)) {
    s = actFromCards(s, pump);
    paid++;
  }
  return { paid, pool: s.runner.credits };
}

describe("an additional cost to run HQ, under Earth Station: SEA Headquarters (CR 1.16.10, 6.3.2b)", () => {
  /**
   * The Runner's action, with `pool` credits, Corroder installed and both
   * events in the grip. Ice Wall protects `ice`.
   */
  function board(pool: number, ice: "hq" | "rd"): GameState {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: ["ice-wall"],
      grip: ["aircheck", "overclock", "corroder"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice }));
    s = runnerInstall(s, "corroder-1");
    s = walk(s, (x) => x.timingKey === "runner.takeAction");
    s.runner.credits = pool;
    return s;
  }

  it("Aircheck's credits pay it: the pool pays only the play cost, and 3 credits are left on the event for the run (CR 1.10.3c, 1.10.4c)", () => {
    const s = board(5, "hq");
    expect(legalActions(s)).toContainEqual(playOn(AIRCHECK, "hq"));
    const run = runsOn(s, playOn(AIRCHECK, "hq"), "hq");
    expect(run.runner.credits, "the pool pays the play cost of 1").toBe(4);
    expect(spendAll(run, "ice-wall-1")).toEqual({ paid: 3, pool: 4 });
  });

  it("Aircheck's credits pay it when the play cost took the Runner's last credit (CR 1.10.4c, 1.16.1)", () => {
    const s = board(1, "hq");
    expect(legalActions(s)).toContainEqual(playOn(AIRCHECK, "hq"));
    const run = runsOn(s, playOn(AIRCHECK, "hq"), "hq");
    expect(run.runner.credits).toBe(0);
    expect(spendAll(run, "ice-wall-1")).toEqual({ paid: 3, pool: 0 });
  });

  it("control: Aircheck on R&D has no additional cost, so all 4 credits are left on the event (CR 1.16.10)", () => {
    const run = runsOn(board(5, "rd"), playOn(AIRCHECK, "rd"), "rd");
    expect(run.runner.credits).toBe(4);
    expect(spendAll(run, "ice-wall-1")).toEqual({ paid: 4, pool: 4 });
  });

  it("control: with no credits, the Runner cannot play Aircheck, whose credits do not pay its play cost (CR 1.16.1, 8.6.7b)", () => {
    const s = board(0, "hq");
    expect(legalActions(s)).not.toContainEqual(playOn(AIRCHECK, "hq"));
    expect(applyAction(s, playOn(AIRCHECK, "hq")).ok).toBe(false);
  });

  it("control: the pool pays it for Overclock, whose 5 credits can be spent only once the run has begun (CR 1.10.4c, 6.3.4)", () => {
    const run = runsOn(board(2, "hq"), playOn(OVERCLOCK, "hq"), "hq");
    expect(run.runner.credits, "1 to play, 1 to run HQ").toBe(0);
    expect(spendAll(run, "ice-wall-1")).toEqual({ paid: 5, pool: 0 });
  });

  it("control: when the play cost took the Runner's last credit, Overclock cannot run HQ, and can run R&D (CR 1.16.1, 6.3.4)", () => {
    const s = board(1, "hq");
    expectNoRunOn(s, playOn(OVERCLOCK, "hq"), "hq");
    const run = runsOn(s, playOn(OVERCLOCK, "rd"), "rd");
    expect(run.runner.credits).toBe(0);
  });
});

describe("an additional cost to run a remote server, on Aircheck's second run (CR 1.16.10, 6.3.2b, 8.6.5)", () => {
  /**
   * The Runner, with 10 credits, plays Aircheck on R&D, spends `spent` of its
   * credits to pass Ice Wall, and is asked about the second run, with 9 in the
   * pool. A remote server holds a rezzed Cold Site Server, with 1 power
   * counter on it if `counter`, behind another Ice Wall.
   */
  function asked(spent: number, counter = true) {
    let s = newGame({
      hq: ["cold-site-server", "ice-wall", "ice-wall"],
      grip: ["aircheck", "corroder"],
    });
    s = rez(corpInstall(s, COLD_SITE, "new"), COLD_SITE);
    const remote = serverOf(s, COLD_SITE);
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(corpInstall(s, "ice-wall-2", { ice: remote }));
    s = endTurn(runnerInstall(s, "corroder-1"));
    if (counter) {
      s = act(s, {
        type: "use_paid_ability",
        cardId: COLD_SITE,
        abilityId: "cold-site-power",
      });
    }
    s = endTurn(s);
    s.runner.credits = 10;
    s = encounter(runsOn(s, playOn(AIRCHECK, "rd"), "rd"), "ice-wall-1");
    for (let i = 1; i < spent; i++) s = actFromCards(s, pump);
    s = actFromCards(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = walk(s, (x) => !x.run || x.pendingChoice?.sourceId === AIRCHECK);
    expect(s.pendingChoice?.sourceId, "the second run is offered").toBe(
      AIRCHECK,
    );
    expect(s.runner.credits, "the pool paid only the play cost").toBe(9);
    const runRemote: Action = {
      type: "choose_option",
      optionId: `run:${remote}`,
    };
    return { s, remote, runRemote };
  }

  it("what is left on Aircheck pays Cold Site Server's 1 credit, and the rest can be spent in the remote run (CR 1.10.3c, 1.10.4c)", () => {
    const { s, remote, runRemote } = asked(1);
    const run = runsOn(s, runRemote, remote);
    expect(run.runner.clicks).toBe(s.runner.clicks - 1);
    expect(run.runner.credits).toBe(9);
    expect(spendAll(run, "ice-wall-2")).toEqual({ paid: 2, pool: 9 });
  });

  it("the last credit on Aircheck pays Cold Site Server's 1 credit, and none is left for the remote run (CR 1.10.3c, 1.10.4c)", () => {
    const { s, remote, runRemote } = asked(3);
    const run = runsOn(s, runRemote, remote);
    expect(run.runner.credits).toBe(9);
    expect(spendAll(run, "ice-wall-2")).toEqual({ paid: 0, pool: 9 });
  });

  it("control: with no power counter there is no additional cost, and what is left on Aircheck can be spent in the remote run (CR 1.10.4c, 8.6.5)", () => {
    const { s, remote, runRemote } = asked(1, false);
    const run = runsOn(s, runRemote, remote);
    expect(run.runner.clicks).toBe(s.runner.clicks);
    expect(run.runner.credits).toBe(9);
    expect(spendAll(run, "ice-wall-2")).toEqual({ paid: 3, pool: 9 });
  });

  it("control: with nothing left on Aircheck, the 9 credits in the pool do not pay it, and the remote run does not begin (CR 1.10.3c, 1.16.1)", () => {
    const { s, remote, runRemote } = asked(4);
    expectNoRunOn(s, runRemote, remote);
  });
});

describe("a run whose costs cannot all be paid is not begun, and nothing is asked first (CR 1.16.10b)", () => {
  /**
   * Earth Station with Hired Help rezzed in HQ, so a run on HQ costs 1 credit
   * and 1 of the Runner's two scored agendas. `event` is in the grip.
   */
  function twoCosts(event: string, pool: number): GameState {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: ["hired-help", "ice-wall"],
      grip: [event, "corroder"],
    });
    s = corpInstall(s, "hired-help-1", { root: "hq" });
    s = endTurn(
      rez(corpInstall(s, "ice-wall-1", { ice: "hq" }), "hired-help-1"),
    );
    s = runnerInstall(s, "corroder-1");
    putCard(s, "hostile-takeover", "runner:score", { id: "takeover" });
    putCard(s, "project-atlas", "runner:score", { id: "atlas" });
    s = walk(s, (x) => x.timingKey === "runner.takeAction");
    s.runner.credits = pool;
    return s;
  }
  const takeover = {
    type: "choose_option",
    optionId: "hired-help-forfeit:takeover",
  } as const;

  it("Overclock on HQ is not listed, and no agenda is asked for, when the pool cannot pay the credit as well (CR 1.16.10b)", () => {
    const s = twoCosts("overclock", 1);
    expect(legalActions(s)).not.toContainEqual(playOn(OVERCLOCK, "hq"));
    const result = applyAction(s, playOn(OVERCLOCK, "hq"));
    expect(result.ok ? "accepted" : result.error).toBe(
      "Cannot pay additional 1¢ to initiate this run.",
    );
  });

  it("Overclock with 1 credit more asks which agenda, then runs with all 5 of its credits (CR 1.10.4c)", () => {
    const s = twoCosts("overclock", 2);
    expect(legalActions(s)).toContainEqual(playOn(OVERCLOCK, "hq"));
    const asked = act(s, playOn(OVERCLOCK, "hq"));
    expect(asked.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Forfeit Hostile Takeover to run",
      "Forfeit Project Atlas to run",
    ]);
    const run = runsOn(asked, takeover, "hq");
    expect(run.runner.scoreArea).toEqual(["atlas"]);
    expect(run.runner.credits).toBe(0);
    expect(spendAll(run, "ice-wall-1")).toEqual({ paid: 5, pool: 0 });
  });

  it("Aircheck's credits pay the credit after the agenda is chosen, and 3 are left for the run (CR 1.10.4c)", () => {
    const s = twoCosts("aircheck", 1);
    const run = runsOn(act(s, playOn(AIRCHECK, "hq")), takeover, "hq");
    expect(run.runner.credits).toBe(0);
    expect(spendAll(run, "ice-wall-1")).toEqual({ paid: 3, pool: 0 });
  });

  /** Earth Station with two unrezzed ice on HQ, and `event` in the grip. */
  function twoIce(event: string, pool: number): GameState {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: ["ice-wall", "enigma"],
      grip: [event, "corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(corpInstall(s, "enigma-1", { ice: "hq" }));
    s = walk(s, (x) => x.timingKey === "runner.takeAction");
    s.runner.credits = pool;
    return s;
  }

  it("Bribery on HQ needs 1 credit beside its X: not listed with none, and X stops 1 short of the pool (CR 1.16.2c)", () => {
    const bribery = playOn("bribery-1", "hq");
    const none = twoIce("bribery", 0);
    expect(legalActions(none)).not.toContainEqual(bribery);
    expect(applyAction(none, bribery).ok).toBe(false);
    const asked = act(twoIce("bribery", 3), bribery);
    expect(asked.pendingChoice?.options.map((o) => o.label)).toEqual([
      "X = 0",
      "X = 1",
      "X = 2",
    ]);
    const run = runsOn(
      asked,
      { type: "choose_option", optionId: "bribery-x:2" },
      "hq",
    );
    expect(run.runner.credits).toBe(0);
  });

  it("control: Bribery on R&D costs only its X, up to the whole pool (CR 1.16.2c)", () => {
    const asked = act(twoIce("bribery", 1), playOn("bribery-1", "rd"));
    expect(asked.pendingChoice?.chooser).toBe("runner");
    expect(asked.pendingChoice?.options.map((o) => o.label)).toEqual([
      "X = 0",
      "X = 1",
    ]);
  });

  it("Window of Opportunity on HQ is listed only when the pool pays its play cost and the cost to run (CR 1.16.10b)", () => {
    const play = playOn("window-of-opportunity-1", "hq");
    expect(legalActions(twoIce("window-of-opportunity", 1))).not.toContainEqual(
      play,
    );
    expect(legalActions(twoIce("window-of-opportunity", 2))).toContainEqual(
      play,
    );
    expect(
      legalActions(twoIce("window-of-opportunity", 1)),
      "running R&D costs nothing more",
    ).toContainEqual(playOn("window-of-opportunity-1", "rd"));
  });
});
