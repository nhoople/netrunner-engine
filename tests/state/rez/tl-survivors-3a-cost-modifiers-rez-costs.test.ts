/**
 * Cards that lower rez costs (written from the rules and the printed text
 * alone).
 *
 * - Brain-Taping Warehouse: "The rez cost of bioroid ice is lowered by 1 for
 *   each unspent click the Runner has."
 * - Reverb (4): "The rez cost of this ice is lowered by 1[credit] for each
 *   other unrezzed piece of ice."
 * - NEXT Diamond (10): "The rez cost of this ice is lowered by 1[credit] for
 *   each other rezzed piece of NEXT ice."
 * - Hype Machine (6): "As long as an agenda was scored or stolen this turn,
 *   the rez cost of this upgrade is lowered by 6[credit]."
 * - Vovô Ozetti: "Threat 4 → The rez cost of each card in the root of this
 *   server is lowered by 2[credit]."
 * - Breaker Bay Grid: "The rez cost of each card in the root of this server
 *   is lowered by 5."
 * - Rumor Mill: "Each unique non-region asset and upgrade loses its printed
 *   abilities."
 *
 * CR 8.1.2d: the Corp pays the rez cost before rezzing. CR 1.16.2a: the cost
 * is the default value, raised, then lowered, and never less than 0. So a
 * rez cost of N is what a Corp with exactly N credits can pay, ending at 0,
 * and a Corp with N - 1 cannot.
 *
 * Set directly: both credit pools, and the clicks of a player who sets up
 * the board. How the players got them is not what is tested; where the
 * Runner's clicks are, they are spent with actions.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  installAndScore,
  newGame,
  play,
  rez,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

/**
 * Turn 1 of the Corp, with credits and clicks enough to set up the board. The
 * identity, Stronger Together ("All bioroid ice has +1 strength."),
 * does nothing to a rez cost or when an agenda is scored.
 */
function setUp(cards: Deal): GameState {
  const s = newGame({
    corpIdentity: "haas-bioroid-stronger-together",
    ...cards,
  });
  s.corp.credits = 200;
  s.corp.clicks = 20;
  return s;
}

const rezOf = (s: GameState, id: string): Action | undefined =>
  legalActions(s).find(
    (a) => (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === id,
  );

/**
 * Pass windows to the Corp's next chance to rez `id`, then check that its
 * rez cost is `cost` there: exactly `cost` credits pay for it and none are
 * left, and with 1 credit less the rez is refused. `s` is not changed.
 */
function expectRezCost(s: GameState, id: string, cost: number): void {
  const rich = structuredClone(s);
  rich.corp.credits = 200;
  const at = walk(rich, (x) => rezOf(x, id) !== undefined);
  expect(at.cards[id]!.rezzed).toBe(false);
  const action = rezOf(at, id)!;

  if (cost > 0) {
    const short = structuredClone(at);
    short.corp.credits = cost - 1;
    expect(rezOf(short, id), `${id} with ${cost - 1} credits`).toBeUndefined();
    expect(applyAction(short, action).ok).toBe(false);
  }
  const exact = structuredClone(at);
  exact.corp.credits = cost;
  expect(rezOf(exact, id), `${id} with ${cost} credits`).toBeDefined();
  const after = step(exact, action);
  expect(after.cards[id]!.rezzed).toBe(true);
  expect(after.corp.credits, `credits left after rezzing ${id}`).toBe(0);
}

/** The active player takes 1 credit; a paid ability window follows. */
const takeCredit = (s: GameState): GameState =>
  act(s, { type: "basic_gain_credit" });

const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

/** Run `server` to the end, the Corp rezzing `rezzes` as they are approached. */
function runToEnd(
  s: GameState,
  server: ServerId,
  rezzes: readonly string[] = [],
): GameState {
  s = walk(run(toRunnerAction(s), server), (x) => !x.run, { rez: rezzes });
  for (const id of rezzes) expect(s.cards[id]!.rezzed, id).toBe(true);
  return s;
}

describe("Brain-Taping Warehouse: 1 less for bioroid ice per unspent Runner click", () => {
  /**
   * Heimdall 1.0 or Fire Wall protects HQ and `rezzed` of 2 Warehouses are
   * rezzed. The Runner runs HQ with their first click, or their last.
   */
  function runOnHq(
    ice: "heimdall-1-0" | "fire-wall",
    rezzed: 0 | 1 | 2,
    click: "first" | "last",
  ): GameState {
    let s = setUp({
      hq: [ice, "brain-taping-warehouse", "brain-taping-warehouse"],
    });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = corpInstall(s, "brain-taping-warehouse-1", "new");
    s = corpInstall(s, "brain-taping-warehouse-2", "new");
    for (let n = 1; n <= rezzed; n++) {
      s = rez(s, `brain-taping-warehouse-${n}`);
    }
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(4);
    if (click === "last") for (let i = 0; i < 3; i++) s = takeCredit(s);
    s = run(s, "hq");
    expect(s.runner.clicks).toBe(click === "first" ? 3 : 0);
    return s;
  }

  it.each([
    [1, "first", 5],
    [1, "last", 8],
    [2, "first", 2],
    [2, "last", 8],
    [0, "first", 8],
  ] as const)(
    "with %i rezzed and the run made with the Runner's %s click, Heimdall 1.0 costs %i (CR 8.1.2d, 1.16.2a)",
    (rezzed, click, cost) => {
      expectRezCost(
        runOnHq("heimdall-1-0", rezzed, click),
        "heimdall-1-0-1",
        cost,
      );
    },
  );

  it.each([
    [1, "first"],
    [1, "last"],
    [2, "first"],
    [0, "first"],
  ] as const)(
    "with %i rezzed and the run made with the Runner's %s click, Fire Wall, which is not a bioroid, costs its printed 5 (CR 8.1.2d)",
    (rezzed, click) => {
      expectRezCost(runOnHq("fire-wall", rezzed, click), "fire-wall-1", 5);
    },
  );
});

describe("Reverb: 1 less for each other unrezzed piece of ice", () => {
  /** Vanilla and then Reverb (outermost) on HQ, with `others` elsewhere. */
  function board(others: readonly (readonly [string, ServerId])[]): GameState {
    let s = setUp({
      hq: ["reverb", ...others.map(([defId]) => defId)],
    });
    for (const [defId, server] of others) {
      s = corpInstall(s, `${defId}-1`, { ice: server });
    }
    return corpInstall(s, "reverb-1", { ice: "hq" });
  }

  it("counts unrezzed ice on every server, and neither itself nor rezzed ice: 2 unrezzed and 1 rezzed make it cost 2 (CR 8.1.2d, 1.16.2a)", () => {
    let s = board([
      ["vanilla", "hq"],
      ["ice-wall", "rd"],
      ["enigma", "archives"],
    ]);
    s = runToEnd(s, "hq", ["vanilla-1"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expectRezCost(run(toRunnerAction(s), "hq"), "reverb-1", 2);
  });

  it("costs its printed 4 as the only installed ice (CR 8.1.2d)", () => {
    expectRezCost(run(toRunnerAction(board([])), "hq"), "reverb-1", 4);
  });

  it("costs 0, not less, with 5 other unrezzed pieces of ice (CR 1.16.2a)", () => {
    const s = board([
      ["vanilla", "hq"],
      ["ice-wall", "rd"],
      ["fire-wall", "rd"],
      ["enigma", "archives"],
      ["heimdall-1-0", "archives"],
    ]);
    expectRezCost(run(toRunnerAction(s), "hq"), "reverb-1", 0);
  });
});

describe("NEXT Diamond: 1 less for each other rezzed piece of NEXT ice", () => {
  /** Bronze and Enigma on R&D, Silver on Archives, Gold and Diamond on HQ. */
  function board(): GameState {
    let s = setUp({
      hq: ["next-bronze", "enigma", "next-silver", "next-gold", "next-diamond"],
    });
    s = corpInstall(s, "next-bronze-1", { ice: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "next-silver-1", { ice: "archives" });
    s = corpInstall(s, "next-gold-1", { ice: "hq" });
    s = corpInstall(s, "next-diamond-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.clicks = 8;
    return s;
  }

  it("counts 2 rezzed NEXT ice on other servers, and not rezzed Enigma nor unrezzed NEXT Gold: 8 (CR 8.1.2d, 1.16.2a)", () => {
    let s = runToEnd(board(), "rd", ["next-bronze-1"]);
    s = runToEnd(s, "rd", ["enigma-1"]);
    s = runToEnd(s, "archives", ["next-silver-1"]);
    expect(s.cards["next-gold-1"]!.rezzed).toBe(false);
    expectRezCost(run(toRunnerAction(s), "hq"), "next-diamond-1", 8);
  });

  it("costs its printed 10 with none of the others rezzed (CR 8.1.2d)", () => {
    expectRezCost(run(board(), "hq"), "next-diamond-1", 10);
  });
});

describe("Hype Machine: 6 less while an agenda was scored or stolen this turn", () => {
  const HYPE = "hype-machine-1";
  /**
   * Hype Machine and the agenda, each in its own remote, on Corp turn 1.
   * Hostile Takeover is worth 1 point; Domestic Sleepers 0 (no agenda counter).
   */
  function board(agenda: string): GameState {
    let s = setUp({ hq: ["hype-machine", agenda] });
    s = corpInstall(s, HYPE, "new");
    return corpInstall(s, `${agenda}-1`, "new");
  }

  function scoredThisTurn(agenda: string): void {
    const id = `${agenda}-1`;
    let s = advance(advance(board(agenda), id), id);
    expectRezCost(s, HYPE, 6);
    s = act(s, { type: "score_agenda", cardId: id });
    expect(s.corp.scoreArea).toEqual([id]);
    expectRezCost(s, HYPE, 0);
    s = takeCredit(toCorpAction(s));
    expectRezCost(s, HYPE, 0);
    s = takeCredit(toRunnerAction(s));
    expectRezCost(s, HYPE, 6);
  }

  function stolenThisTurn(agenda: string): void {
    const id = `${agenda}-1`;
    let s = takeCredit(toRunnerAction(board(agenda)));
    expectRezCost(s, HYPE, 6);
    s = runToEnd(s, serverOf(s, id));
    expect(s.runner.scoreArea).toEqual([id]);
    s = takeCredit(toRunnerAction(s));
    expect(s.activeSide).toBe("runner");
    expectRezCost(s, HYPE, 0);
    s = takeCredit(toCorpAction(s));
    expectRezCost(s, HYPE, 6);
  }

  it("costs 6 until Hostile Takeover is scored, 0 the rest of that turn, and 6 again in the Runner's turn (CR 8.1.2d, 1.16.2a, 1.17.3)", () => {
    scoredThisTurn("hostile-takeover");
  });

  it.skip("costs 6 until Domestic Sleepers, worth 0 points, is scored, 0 the rest of that turn, and 6 again in the Runner's turn (filed, area 10, CR 8.1.2d, 1.16.2a, 1.17.3)", () => {
    scoredThisTurn("domestic-sleepers");
  });

  it("costs 6 until the Runner steals Hostile Takeover, 0 the rest of that turn, and 6 again in the Corp's turn (CR 8.1.2d, 1.16.2a, 1.17.3)", () => {
    stolenThisTurn("hostile-takeover");
  });

  it.skip("costs 6 until the Runner steals Domestic Sleepers, worth 0 points, 0 the rest of that turn, and 6 again in the Corp's turn (filed, area 10, CR 8.1.2d, 1.16.2a, 1.17.3)", () => {
    stolenThisTurn("domestic-sleepers");
  });
});

describe("Vovô Ozetti at threat 4: 2 less for each card in the root of his server", () => {
  const SUITE = "cyberdex-virus-suite-1";
  const VOVO = "vovo-ozetti-1";

  /**
   * The Suite alone in a remote with Vovô, or in another remote than his;
   * the Corp then scores `score`, and `steal` are installed for the Runner.
   */
  function board(o: {
    vovo?: "beside" | "elsewhere";
    score?: readonly string[];
    steal?: readonly string[];
    grip?: readonly string[];
  }): GameState {
    const { vovo = "beside", score = [], steal = [], grip = [] } = o;
    let s = setUp({
      hq: ["cyberdex-virus-suite", "vovo-ozetti", ...score, ...steal],
      grip,
    });
    s = corpInstall(s, SUITE, "new");
    const root = serverOf(s, SUITE);
    s = corpInstall(s, VOVO, vovo === "beside" ? { root } : "new");
    expect(serverOf(s, VOVO) === root).toBe(vovo === "beside");
    const count = new Map<string, number>();
    const idOf = (defId: string) => {
      const n = (count.get(defId) ?? 0) + 1;
      count.set(defId, n);
      return `${defId}-${n}`;
    };
    for (const defId of score) s = installAndScore(s, idOf(defId));
    expect(s.corp.scoreArea).toHaveLength(score.length);
    expect(s.turnNumber).toBe(1);
    s = toCorpAction(s);
    for (const defId of steal) s = corpInstall(s, idOf(defId), "new");
    return s;
  }

  const FOUR = ["project-vitruvius", "project-vitruvius"];
  const THREE = ["project-vitruvius", "hostile-takeover"];

  /** On the Runner's turn, they steal every agenda in a remote. */
  function stealAll(s: GameState, agendas: readonly string[]): GameState {
    s = toRunnerAction(s);
    for (const id of agendas) s = runToEnd(s, serverOf(s, id));
    expect(s.runner.scoreArea).toEqual(agendas);
    return takeCredit(toRunnerAction(s));
  }

  it("Cyberdex Virus Suite costs 1 when only the Corp has 4 points (CR 9.3.6f, 1.17.1a, 1.16.2a)", () => {
    const s = takeCredit(board({ score: FOUR }));
    expectRezCost(s, SUITE, 3);
    expectRezCost(rez(s, VOVO), SUITE, 1);
  });

  it("Cyberdex Virus Suite costs 1 when only the Runner has 4 points (CR 9.3.6f, 1.17.1a, 1.16.2a)", () => {
    let s = board({ steal: FOUR });
    s = stealAll(s, ["project-vitruvius-1", "project-vitruvius-2"]);
    expect(s.corp.scoreArea).toEqual([]);
    expectRezCost(rez(s, VOVO), SUITE, 1);
  });

  it("Cyberdex Virus Suite costs its printed 3 when a player has 3 points (CR 9.3.6f, 1.17.1a)", () => {
    const s = takeCredit(board({ score: THREE }));
    expectRezCost(rez(s, VOVO), SUITE, 3);
  });

  it("the threat level is the greatest score, not the sum: 3 points and 1 point leave the cost at 3 (CR 1.17.1a)", () => {
    let s = board({ score: THREE, steal: ["hostile-takeover"] });
    s = stealAll(s, ["hostile-takeover-2"]);
    expectRezCost(rez(s, VOVO), SUITE, 3);
  });

  it("a card in another server's root costs its printed 3 (CR 8.1.2d)", () => {
    const s = takeCredit(board({ vovo: "elsewhere", score: FOUR }));
    expectRezCost(rez(s, VOVO), SUITE, 3);
  });

  it("the discount is gone while Rumor Mill takes his abilities (CR 9.12.1d)", () => {
    let s = board({ score: FOUR, grip: ["rumor-mill"] });
    s = takeCredit(toRunnerAction(s));
    s = rez(s, VOVO);
    expectRezCost(s, SUITE, 1);
    s = play(s, "rumor-mill-1");
    expect(s.cards[VOVO]!.rezzed).toBe(true);
    expectRezCost(s, SUITE, 3);
  });
});

describe("Breaker Bay Grid: 5 less for each card in the root of its server", () => {
  const HYPE = "hype-machine-1";
  const GRID = "breaker-bay-grid-1";

  function board(grid: "beside" | "elsewhere"): GameState {
    let s = setUp({ hq: ["hype-machine", "breaker-bay-grid"] });
    s = corpInstall(s, HYPE, "new");
    const root = serverOf(s, HYPE);
    s = corpInstall(s, GRID, grid === "beside" ? { root } : "new");
    expect(serverOf(s, GRID) === root).toBe(grid === "beside");
    return s;
  }

  it("Hype Machine beside it costs 6 while the Grid is unrezzed and 1 once it is rezzed (CR 8.1.2d, 1.16.2a, 1.8.4a)", () => {
    const s = board("beside");
    expectRezCost(s, HYPE, 6);
    expectRezCost(rez(s, GRID), HYPE, 1);
  });

  it("Hype Machine in another server costs its printed 6 (CR 8.1.2d)", () => {
    expectRezCost(rez(board("elsewhere"), GRID), HYPE, 6);
  });
});
