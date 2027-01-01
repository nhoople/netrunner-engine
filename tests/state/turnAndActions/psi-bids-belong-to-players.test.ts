/**
 * In a psi game each player selects their own bid (CR 10.14.1, 10.14.2), so
 * the legal-move list names the Runner as the one who may make the Runner's
 * bids and the Corp as the one who may make the Corp's. Each player may bid
 * 0, 1 or 2 credits (CR 10.14.6b), never more than they can spend, and
 * always 0 (CR 10.14.3).
 *
 * The Future Perfect: "When the Runner accesses this agenda while it is not
 * installed, play a Psi Game. [...] If the bids differ, the Runner cannot
 * steal this agenda during this access."
 *
 * No rule sets which player a table asks first, so `playPsi` takes the bids
 * in whichever order the engine lists them. Set directly: the credit pools,
 * since how each player came by their credits is not what is tested.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { actorSideForAction } from "../../../src/legality/priority.js";
import {
  corpInstall,
  newGame,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AGENDA = "the-future-perfect-1";
const SNOWFLAKE = "snowflake-1";

type Player = "runner" | "corp";
type Amounts = Record<Player, number>;

const BID = { runner: "psi_runner_bid", corp: "psi_corp_bid" } as const;

/** The moves listed now that make `player`'s bid: whose move each is, and its amount. */
function bidsOf(s: GameState, player: Player) {
  return queryLegality(s)
    .legal.flatMap(({ action, actor }) =>
      action.type === BID[player] ? [{ actor, amount: action.amount }] : [],
    )
    .sort((a, b) => a.amount - b.amount);
}

const bidding = (s: GameState): boolean =>
  legalActions(s).some((a) => a.type === BID.runner || a.type === BID.corp);

/** The Runner has accessed The Future Perfect in HQ and the psi game is open. */
function accessFuturePerfect(credits: Amounts): GameState {
  let s = toRunnerAction(newGame({ hq: ["the-future-perfect"] }));
  s.runner.credits = credits.runner;
  s.corp.credits = credits.corp;
  s = accessFromHq(startRun(s, "hq", "breach", null), AGENDA);
  return walk(s, bidding);
}

/** The Runner has encountered Snowflake on HQ and its subroutine's psi game is open. */
function encounterSnowflake(credits: Amounts): GameState {
  let s = newGame({ hq: ["snowflake"] });
  s = toRunnerAction(corpInstall(s, SNOWFLAKE, { ice: "hq" }));
  s.runner.credits = credits.runner;
  // Snowflake's rez cost is 1 credit, paid on the way to the psi game.
  s.corp.credits = credits.corp + 1;
  s = step(s, { type: "basic_run", serverId: "hq" });
  return walk(s, bidding, { rez: [SNOWFLAKE] });
}

/**
 * Both players bid. `points` holds each state in which a bid was still to be
 * made, `offered` each player's listed bids just before they made theirs.
 */
function playPsi(s: GameState, bids: Amounts) {
  const points: GameState[] = [];
  const offered = {
    runner: [] as ReturnType<typeof bidsOf>,
    corp: [] as ReturnType<typeof bidsOf>,
  };
  const waiting = new Set<Player>(["runner", "corp"]);
  while (waiting.size > 0) {
    const player = [...waiting].find((p) => bidsOf(s, p).length > 0);
    if (!player) throw new Error(`no bid is listed at ${s.timingKey}`);
    points.push(s);
    offered[player] = bidsOf(s, player);
    waiting.delete(player);
    s = step(s, { type: BID[player], amount: bids[player] });
  }
  return { state: s, points, offered };
}

const own = (actor: Player, ...amounts: number[]) =>
  amounts.map((amount) => ({ actor, amount }));

const amounts = (bids: Array<{ amount: number }>) => bids.map((b) => b.amount);

/** Whose move each move listed at `points` is, without repeats. */
const movers = (points: GameState[]) => [
  ...new Set(
    points.flatMap((s) => queryLegality(s).legal.map((entry) => entry.actor)),
  ),
];

describe("The Future Perfect accessed in HQ: each player selects their own bid (CR 10.14.1, 10.14.2)", () => {
  const WELL_OFF = { runner: 5, corp: 5 };

  it("the Runner's bids of 0, 1 and 2 are the Runner's moves (CR 10.14.2, 10.14.6b)", () => {
    const { offered } = playPsi(accessFuturePerfect(WELL_OFF), {
      runner: 1,
      corp: 0,
    });
    expect(offered.runner).toEqual(own("runner", 0, 1, 2));
  });

  it("the Corp's bids of 0, 1 and 2 are the Corp's moves (CR 10.14.2, 10.14.6b)", () => {
    const { offered } = playPsi(accessFuturePerfect(WELL_OFF), {
      runner: 1,
      corp: 0,
    });
    expect(offered.corp).toEqual(own("corp", 0, 1, 2));
  });

  it("every move listed while the psi game is open belongs to the Runner or the Corp (CR 10.14.2)", () => {
    const { points } = playPsi(accessFuturePerfect(WELL_OFF), {
      runner: 1,
      corp: 0,
    });
    expect(
      movers(points).filter((m) => m !== "runner" && m !== "corp"),
    ).toEqual([]);
  });

  it.each([
    { runner: 1, corp: 0 },
    { runner: 0, corp: 1 },
  ])(
    "with $runner credit(s) the Runner, and with $corp the Corp, may make only the bids they can spend, 0 included (CR 10.14.3)",
    (credits) => {
      const { offered } = playPsi(accessFuturePerfect(credits), {
        runner: 0,
        corp: 0,
      });
      const affordable = { 0: [0], 1: [0, 1] };
      expect(offered).toEqual({
        runner: own("runner", ...affordable[credits.runner as 0 | 1]),
        corp: own("corp", ...affordable[credits.corp as 0 | 1]),
      });
    },
  );
});

describe("Passing a player's idle windows asks whose move a bid is (CR 10.14.2)", () => {
  it("every bid listed is its own player's there too, as in the legal-move list (CR 10.14.2)", () => {
    const { points } = playPsi(accessFuturePerfect({ runner: 5, corp: 5 }), {
      runner: 0,
      corp: 0,
    });
    const owners = points.flatMap((s) =>
      legalActions(s)
        .filter((a) => a.type === BID.runner || a.type === BID.corp)
        .map((a) => `${a.type}: ${actorSideForAction(a, s)}`),
    );
    expect([...new Set(owners)].sort()).toEqual([
      "psi_corp_bid: corp",
      "psi_runner_bid: runner",
    ]);
  });
});

describe("controls: the psi game is open and works as the rules say", () => {
  it("control: both players are offered 0, 1 and 2, whoever the list says may bid (CR 10.14.6b)", () => {
    const { offered } = playPsi(accessFuturePerfect({ runner: 5, corp: 5 }), {
      runner: 0,
      corp: 0,
    });
    expect(amounts(offered.runner)).toEqual([0, 1, 2]);
    expect(amounts(offered.corp)).toEqual([0, 1, 2]);
  });

  it("control: a player with 1 credit cannot bid 2, and one with none cannot bid 1 (CR 10.14.3)", () => {
    const { points, offered } = playPsi(
      accessFuturePerfect({ runner: 1, corp: 0 }),
      { runner: 0, corp: 0 },
    );
    expect(amounts(offered.runner)).toEqual([0, 1]);
    expect(amounts(offered.corp)).toEqual([0]);
    for (const s of points) {
      expect(applyAction(s, { type: BID.runner, amount: 2 }).ok).toBe(false);
      expect(applyAction(s, { type: BID.corp, amount: 1 }).ok).toBe(false);
    }
  });

  it("control: each player spends their own bid, and the agenda can be stolen only if the bids match (CR 10.14.4, 10.14.6d)", () => {
    const open = accessFuturePerfect({ runner: 5, corp: 5 });
    const canSteal = (s: GameState) =>
      legalActions(s).some((a) => a.type === "steal_agenda");

    const before = snapshot(open);
    const differ = playPsi(open, { runner: 2, corp: 1 }).state;
    expectStateDelta(before, differ, {
      "runner.credits": -2,
      "corp.credits": -1,
    });
    expect(canSteal(differ)).toBe(false);

    const match = playPsi(open, { runner: 1, corp: 1 }).state;
    expectStateDelta(before, match, {
      "runner.credits": -1,
      "corp.credits": -1,
    });
    expect(canSteal(match)).toBe(true);
  });
});

describe("Snowflake's subroutine: each player selects their own bid during an encounter (CR 10.14.1, 10.14.2)", () => {
  it("the Runner's bids are the Runner's moves and the Corp's are the Corp's, each up to what they can spend (CR 10.14.2, 10.14.3, 10.14.6b)", () => {
    const { offered, points } = playPsi(
      encounterSnowflake({ runner: 5, corp: 1 }),
      { runner: 0, corp: 0 },
    );
    expect(offered).toEqual({
      runner: own("runner", 0, 1, 2),
      corp: own("corp", 0, 1),
    });
    expect(
      movers(points).filter((m) => m !== "runner" && m !== "corp"),
    ).toEqual([]);
  });

  it("control: the same psi game offers the Runner 0, 1 and 2 and the Corp, with 1 credit, 0 and 1 (CR 10.14.3, 10.14.6b)", () => {
    const { offered } = playPsi(encounterSnowflake({ runner: 5, corp: 1 }), {
      runner: 0,
      corp: 0,
    });
    expect(amounts(offered.runner)).toEqual([0, 1, 2]);
    expect(amounts(offered.corp)).toEqual([0, 1]);
  });
});
