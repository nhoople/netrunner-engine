/**
 * Hosted credits that pay to advance cards (written from the rules and the
 * printed text alone).
 *
 * - Weyland Consortium: Because We Built It: "1[recurring-credit] Use this
 *   credit to advance ice."
 * - Simone Diego: "2[recurring-credit] You can spend hosted credits to take
 *   the basic action to advance cards in the root of or protecting this
 *   server."
 * - The Root: "3[recurring-credit] Use these credits to advance, install,
 *   and rez cards."
 * - Employee Strike: "The Corp's identity loses its printed abilities."
 * - Rumor Mill: "Each unique non-region asset and upgrade loses its printed
 *   abilities."
 *
 * CR 1.10.4: "Credits on a player's card are not in that player's credit
 * pool; the player can only interact with those credits as instructed by card
 * abilities." CR 1.10.4b lets them be spent only "for the specified actions".
 *
 * Set directly: the credit pools, and the Corp's clicks on turn 1 while the
 * board is installed. How the players got them is not what is tested. Each
 * check is made on a later Corp turn, with its own 3 clicks.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  serverOf,
  toCorpAction,
  toRunnerAction,
  payFromCards,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";

const BUILT_IT = "weyland-consortium-because-we-built-it";
const IDENTITY = `${BUILT_IT}-1`;
const WALL = "ice-wall-1";
const SIMONE = "simone-diego-1";
const ROOT = "the-root-1";
const TAKEOVER = "hostile-takeover-1";
const VITRUVIUS = "project-vitruvius-1";

/** The recurring credits hosted on `id`. */
const hosted = (s: GameState, id: string) => s.cards[id]!.recurringCredits ?? 0;
const counters = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;

/** Turn 1 of the Corp, with credits and clicks enough to install the board. */
function setUp(cards: Deal): GameState {
  const s = newGame(cards);
  s.corp.credits = 40;
  s.corp.clicks = 8;
  return s;
}

/** The Corp's next turn, its first action, with `pool` credits. */
function nextCorpTurn(s: GameState, pool: number): GameState {
  s = toCorpAction(toRunnerAction(s));
  expect(s.corp.clicks).toBe(3);
  s.corp.credits = pool;
  return s;
}

/** Advance `id` once, and play on to the Corp's next action this turn. */
function advanceOnce(s: GameState, id: string): GameState {
  const before = { clicks: s.corp.clicks, counters: counters(s, id) };
  s = payFromCards(advance(s, id));
  expect(counters(s, id)).toBe(before.counters + 1);
  expect(s.corp.clicks).toBe(before.clicks - 1);
  return s.corp.clicks > 0 ? toCorpAction(s) : s;
}

const advanceListed = (s: GameState, id: string) =>
  legalActions(s).some((a) => a.type === "advance" && a.cardId === id);

/**
 * The Corp, with an empty pool, cannot advance `id`, and only for want of a
 * credit: with 1 credit in the pool it can, and the pool pays, so no hosted
 * credit on `sources` moves.
 */
function expectOnlyThePoolPays(
  s: GameState,
  id: string,
  sources: readonly string[] = [],
): void {
  expect(s.timingKey).toBe("corp.takeAction");
  expect(s.corp.clicks).toBeGreaterThan(0);
  expect(s.corp.credits).toBe(0);
  expect(advanceListed(s, id), `${id} with an empty pool`).toBe(false);
  expect(applyAction(s, { type: "advance", cardId: id }).ok).toBe(false);

  const onCards = sources.map((c) => hosted(s, c));
  const paid = structuredClone(s);
  paid.corp.credits = 1;
  const after = advanceOnce(paid, id);
  expect(after.corp.credits).toBe(0);
  expect(sources.map((c) => hosted(after, c))).toEqual(onCards);
}

describe("Because We Built It: the hosted credit advances ice", () => {
  /** Ice Wall protects HQ and Hostile Takeover is in a remote's root. */
  function board(grip: readonly string[] = []): GameState {
    let s = setUp({
      corpIdentity: BUILT_IT,
      hq: ["ice-wall", "hostile-takeover"],
      grip,
    });
    expect(hosted(s, IDENTITY)).toBe(1);
    s = corpInstall(s, WALL, { ice: "hq" });
    return corpInstall(s, TAKEOVER, "new");
  }

  it("pays for one advance of Ice Wall with an empty pool, not for a second, and is refilled to 1 as the next Corp turn begins (CR 1.10.4b, 1.10.5a, 1.10.5c)", () => {
    let s = nextCorpTurn(board(), 0);
    s = advanceOnce(s, WALL);
    expect(counters(s, WALL)).toBe(1);
    expect(hosted(s, IDENTITY)).toBe(0);
    expect(s.corp.credits).toBe(0);
    expectOnlyThePoolPays(s, WALL, [IDENTITY]);

    s = endTurn(s);
    expect(hosted(s, IDENTITY), "not in the Runner's turn").toBe(0);
    s = nextCorpTurn(s, 0);
    expect(hosted(s, IDENTITY)).toBe(1);
    s = advanceOnce(s, WALL);
    expect(counters(s, WALL)).toBe(2);
    expect(hosted(s, IDENTITY)).toBe(0);
  });

  it("does not pile up when it is not spent: still 1 credit after two more Corp turns begin (CR 1.10.5d)", () => {
    let s = nextCorpTurn(board(), 0);
    expect(hosted(s, IDENTITY)).toBe(1);
    s = nextCorpTurn(endTurn(s), 0);
    expect(hosted(s, IDENTITY)).toBe(1);
    s = advanceOnce(s, WALL);
    expectOnlyThePoolPays(s, WALL, [IDENTITY]);
  });

  it("does not pay to advance Hostile Takeover: that takes a credit from the pool, and the hosted credit stays (CR 1.10.4, 1.10.4b)", () => {
    const s = nextCorpTurn(board(), 0);
    expect(hosted(s, IDENTITY)).toBe(1);
    expectOnlyThePoolPays(s, TAKEOVER, [IDENTITY]);
    expect(advanceListed(s, WALL), "control: the ice").toBe(true);
  });

  it("cannot be spent while Employee Strike takes the identity's abilities, though it is still on the identity (CR 1.10.4, 3.7.1b, 9.12.1d)", () => {
    let s = endTurn(board(["employee-strike"]));
    s = play(s, "employee-strike-1");
    s = nextCorpTurn(s, 0);
    expect(hosted(s, IDENTITY)).toBe(1);
    expectOnlyThePoolPays(s, WALL, [IDENTITY]);
  });
});

describe("Simone Diego: hosted credits advance cards in and protecting her server", () => {
  interface Board {
    agenda: "project-vitruvius" | "hostile-takeover";
    /** Where the agenda is: beside Simone, or alone in another remote. */
    beside: boolean;
    ice: "hers" | "hq";
    rezzed?: boolean;
    corpIdentity?: string;
    grip?: readonly string[];
  }

  /** Simone in remote 1's root, an agenda and Ice Wall placed as asked. */
  function board(b: Board): GameState {
    let s = setUp({
      corpIdentity: b.corpIdentity,
      hq: ["simone-diego", b.agenda, "ice-wall"],
      grip: b.grip,
    });
    if (!b.corpIdentity) {
      expect(hosted(s, s.corp.identityId), "another identity").toBe(0);
    }
    s = corpInstall(s, SIMONE, "new");
    const hers: ServerId = serverOf(s, SIMONE);
    s = corpInstall(s, `${b.agenda}-1`, b.beside ? { root: hers } : "new");
    expect(serverOf(s, `${b.agenda}-1`) === hers).toBe(b.beside);
    s = corpInstall(s, WALL, { ice: b.ice === "hers" ? hers : "hq" });
    if (b.rezzed === false) return s;
    s = rez(s, SIMONE);
    expect(hosted(s, SIMONE)).toBe(2);
    return s;
  }

  it("pays for 2 advances of the agenda in her root with an empty pool, and not for a third (CR 1.10.4b, 1.10.5a)", () => {
    let s = board({ agenda: "project-vitruvius", beside: true, ice: "hers" });
    s = nextCorpTurn(s, 0);
    s = advanceOnce(s, VITRUVIUS);
    expect(hosted(s, SIMONE)).toBe(1);
    s = advanceOnce(s, VITRUVIUS);
    expect(counters(s, VITRUVIUS)).toBe(2);
    expect(hosted(s, SIMONE)).toBe(0);
    expect(s.corp.credits).toBe(0);
    expectOnlyThePoolPays(s, VITRUVIUS, [SIMONE]);
  });

  it("pays for 1 advance of the agenda in her root and 1 of the ice protecting her server (CR 1.10.4b, 1.10.5a)", () => {
    let s = board({ agenda: "project-vitruvius", beside: true, ice: "hers" });
    s = nextCorpTurn(s, 0);
    s = advanceOnce(s, VITRUVIUS);
    s = advanceOnce(s, WALL);
    expect(counters(s, VITRUVIUS)).toBe(1);
    expect(counters(s, WALL)).toBe(1);
    expect(hosted(s, SIMONE)).toBe(0);
    expect(s.corp.credits).toBe(0);
    expectOnlyThePoolPays(s, WALL, [SIMONE]);
    expectOnlyThePoolPays(s, VITRUVIUS, [SIMONE]);
  });

  it("does not pay for an agenda in another remote, nor for ice protecting HQ (CR 1.10.4, 1.10.4b)", () => {
    let s = board({ agenda: "hostile-takeover", beside: false, ice: "hq" });
    s = nextCorpTurn(s, 0);
    expect(hosted(s, SIMONE)).toBe(2);
    expectOnlyThePoolPays(s, TAKEOVER, [SIMONE]);
    expectOnlyThePoolPays(s, WALL, [SIMONE]);
  });

  it("pays for nothing while she is unrezzed: no credit is placed on her until she is rezzed (CR 1.10.5b, 1.8.4a)", () => {
    let s = board({
      agenda: "hostile-takeover",
      beside: true,
      ice: "hers",
      rezzed: false,
    });
    s = nextCorpTurn(s, 0);
    expect(hosted(s, SIMONE)).toBe(0);
    expectOnlyThePoolPays(s, TAKEOVER, [SIMONE]);
    expectOnlyThePoolPays(s, WALL, [SIMONE]);
  });

  it("pays for nothing while Rumor Mill takes her abilities, though her 2 credits stay on her (CR 1.10.4, 9.12.1d)", () => {
    const at = {
      agenda: "hostile-takeover",
      beside: true,
      ice: "hers",
    } as const;
    let s = endTurn(board({ ...at, grip: ["rumor-mill"] }));
    s = play(s, "rumor-mill-1");
    s = nextCorpTurn(s, 0);
    expect(hosted(s, SIMONE)).toBe(2);
    expectOnlyThePoolPays(s, TAKEOVER, [SIMONE]);
    expectOnlyThePoolPays(s, WALL, [SIMONE]);
    // Control: the same game without Rumor Mill.
    const without = nextCorpTurn(board(at), 0);
    expect(advanceListed(without, TAKEOVER)).toBe(true);
    expect(advanceListed(without, WALL)).toBe(true);
  });

  it("with Because We Built It, the ice protecting her server is advanced 3 times from the identity's credit and her 2 (CR 1.10.4b)", () => {
    let s = board({
      agenda: "project-vitruvius",
      beside: true,
      ice: "hers",
      corpIdentity: BUILT_IT,
    });
    s = nextCorpTurn(s, 0);
    expect(hosted(s, IDENTITY)).toBe(1);
    expect(hosted(s, SIMONE)).toBe(2);
    for (let i = 0; i < 3; i++) s = advanceOnce(s, WALL);
    expect(counters(s, WALL)).toBe(3);
    expect(hosted(s, IDENTITY)).toBe(0);
    expect(hosted(s, SIMONE)).toBe(0);
    expect(s.corp.credits).toBe(0);
  });

  it("with Because We Built It, the agenda in her root is advanced only twice: the identity's credit does not pay for it (CR 1.10.4b)", () => {
    let s = board({
      agenda: "project-vitruvius",
      beside: true,
      ice: "hers",
      corpIdentity: BUILT_IT,
    });
    s = nextCorpTurn(s, 0);
    s = advanceOnce(s, VITRUVIUS);
    s = advanceOnce(s, VITRUVIUS);
    expect(hosted(s, SIMONE)).toBe(0);
    expect(hosted(s, IDENTITY)).toBe(1);
    expectOnlyThePoolPays(s, VITRUVIUS, [IDENTITY, SIMONE]);
    // The credit left on the identity still advances the ice.
    s = advanceOnce(s, WALL);
    expect(hosted(s, IDENTITY)).toBe(0);
  });
});

describe("The Root: hosted credits advance cards on any server", () => {
  /** The Root alone in remote 1, Ice Wall on HQ, Hostile Takeover in remote 2. */
  function board(rezzed: boolean): GameState {
    let s = setUp({ hq: ["the-root", "ice-wall", "hostile-takeover"] });
    expect(hosted(s, s.corp.identityId)).toBe(0);
    s = corpInstall(s, ROOT, "new");
    s = corpInstall(s, WALL, { ice: "hq" });
    s = corpInstall(s, TAKEOVER, "new");
    expect(serverOf(s, TAKEOVER)).not.toBe(serverOf(s, ROOT));
    if (rezzed) s = rez(s, ROOT);
    s = nextCorpTurn(s, 0);
    expect(hosted(s, ROOT)).toBe(rezzed ? 3 : 0);
    return s;
  }

  it("pays for 3 advances of ice protecting HQ with an empty pool, and has no credit for a fourth (CR 1.10.4b, 1.10.5a)", () => {
    let s = board(true);
    for (let i = 0; i < 3; i++) s = advanceOnce(s, WALL);
    expect(counters(s, WALL)).toBe(3);
    expect(hosted(s, ROOT)).toBe(0);
    expect(s.corp.credits).toBe(0);
  });

  it.skip("pays for 2 advances of ice protecting HQ and 1 of an agenda in another remote, with an empty pool (filed, area 15, CR 1.10.4b, 1.10.5a)", () => {
    let s = board(true);
    s = advanceOnce(s, WALL);
    s = advanceOnce(s, WALL);
    expect(hosted(s, ROOT)).toBe(1);
    // Control: the agenda can be advanced now with a credit from the pool.
    const paid = structuredClone(s);
    paid.corp.credits = 1;
    expect(advanceListed(paid, TAKEOVER)).toBe(true);

    expect(advanceListed(s, TAKEOVER), "from The Root's credit").toBe(true);
    s = advanceOnce(s, TAKEOVER);
    expect(counters(s, WALL)).toBe(2);
    expect(counters(s, TAKEOVER)).toBe(1);
    expect(hosted(s, ROOT)).toBe(0);
    expect(s.corp.credits).toBe(0);
  });

  it("pays for neither while it is unrezzed (CR 1.10.5b, 1.8.4a)", () => {
    const s = board(false);
    expectOnlyThePoolPays(s, WALL, [ROOT]);
    expectOnlyThePoolPays(s, TAKEOVER, [ROOT]);
  });
});
