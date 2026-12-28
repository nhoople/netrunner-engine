/**
 * Cards that raise and lower trash costs (written from the rules and the
 * printed text alone).
 *
 * - Mahkota Langit Grid (trash 2): "Persistent → The trash cost of each asset
 *   in the root of this server is increased by 2[credit]."
 * - Oaktown Grid (trash 1): "The trash cost of each card in the root of this
 *   server is increased by 3."
 * - Encryption Protocol (trash 2): "The trash cost of all installed cards is
 *   increased by 1."
 * - Demolisher: "The trash cost of each Corp card is lowered by 1[credit].
 *   The first time each turn you trash a Corp card, gain 1[credit]."
 * - Skulljack: "The trash cost of each Corp card is lowered by 1."
 * - Industrial Genomics: "The trash cost of each card is increased by 1 for
 *   each facedown card in Archives."
 * - Employee Strike: "The Corp's identity loses its printed abilities."
 *
 * CR 7.1.5: "Access → Pay the trash cost of the accessed card: Trash it."
 * CR 1.16.2a: the cost is the default value, raised, then lowered, and never
 * less than 0. So a trash cost of N is what a Runner with exactly N credits
 * can pay, ending at 0, and a Runner with N - 1 cannot. The Runner has seen
 * the card, so it goes to Archives faceup (CR 4.4.6b).
 *
 * Set directly: both credit pools, and the Corp's clicks on turn 1 while the
 * board is installed. How the players got them is not what is tested.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
  runnerTrashCostForCard,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const PAD = "pad-campaign-1";
const PAD_2 = "pad-campaign-2";
const RASHIDA = "rashida-jaheem-1";
const MAHKOTA = "mahkota-langit-grid-1";
const OAKTOWN = "oaktown-grid-1";
const SUITE = "cyberdex-virus-suite-1";
const PROTOCOL = "encryption-protocol-1";
const PROTOCOL_2 = "encryption-protocol-2";

/** Turn 1 of the Corp, with credits and clicks enough to install the board. */
function setUp(cards: Deal): GameState {
  const s = newGame(cards);
  s.corp.credits = 60;
  s.corp.clicks = 10;
  return s;
}

/** The Runner's next action, with `credits` in their pool. */
function runnerWith(s: GameState, credits: number): GameState {
  s = toRunnerAction(s);
  s.runner.credits = credits;
  return s;
}

const has = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

/** Start a run on `server` and play on to the breach's first offer. */
function breach(s: GameState, server: ServerId): GameState {
  s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
  return walk(s, (x) => has(x, "access_card"));
}

/** Access `id`, which the breach offers now. The Corp uses no ability on it. */
function access(s: GameState, id: string): GameState {
  const offer = legalActions(s).find(
    (a) => a.type === "access_card" && a.cardId === id,
  );
  expect(offer, `the breach offers ${id}`).toBeDefined();
  s = step(s, offer!);
  if (id === SUITE) {
    // "When the Runner accesses this upgrade, you may purge": the Corp's choice.
    expect(s.pendingChoice?.chooser).toBe("corp");
    const no = s.pendingChoice!.options.find((o) => !o.id.includes("purge"));
    expect(no, "the Corp may decline to purge").toBeDefined();
    s = step(s, { type: "choose_option", optionId: no!.id });
  }
  expect(s.run?.accessingCardId).toBe(id);
  return s;
}

/** Run the server `id` is in and access it, the Runner choosing it first. */
const runAndAccess = (s: GameState, id: string): GameState =>
  access(breach(s, serverOf(s, id)), id);

const trash = (cardId: string): Action => ({ type: "trash_accessed", cardId });

/**
 * The Runner is accessing `id`: its trash cost is `cost`. With exactly
 * `cost` credits they may trash it, and have `gain` after (0, but for
 * Demolisher's credit); with 1 credit less they may not, and may still
 * leave it there. `s` is not changed.
 */
function expectTrashCost(
  s: GameState,
  id: string,
  cost: number,
  gain = 0,
): void {
  if (cost > 0) {
    const short = structuredClone(s);
    short.runner.credits = cost - 1;
    expect(has(short, "trash_accessed"), `${id} with ${cost - 1}`).toBe(false);
    expect(applyAction(short, trash(id)).ok).toBe(false);
    expect(has(short, "finish_access")).toBe(true);
  }
  const exact = structuredClone(s);
  exact.runner.credits = cost;
  expect(legalActions(exact), `${id} with ${cost}`).toContainEqual(trash(id));
  const after = step(exact, trash(id));
  expect(after.runner.credits, `credits left after trashing ${id}`).toBe(gain);
  expect(after.cards[id]!.zone).toBe("corp:archives");
  expect(after.cards[id]!.faceup).toBe(true);
}

describe("Mahkota Langit Grid: assets in the root of its server cost 2 more to trash", () => {
  /** The Grid and PAD Campaign in one remote, another PAD Campaign in a second. */
  function board(rezzed: boolean): GameState {
    let s = setUp({
      hq: ["pad-campaign", "pad-campaign", "mahkota-langit-grid"],
    });
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, MAHKOTA, { root: serverOf(s, PAD) });
    s = corpInstall(s, PAD_2, "new");
    if (rezzed) s = rez(s, MAHKOTA);
    return runnerWith(s, 40);
  }

  it("rezzed: PAD Campaign beside it costs 6, the Grid itself, an upgrade, 2, and PAD Campaign in another remote 4 (CR 7.1.5, 1.16.2a, 9.4.1)", () => {
    const s = board(true);
    expectTrashCost(runAndAccess(s, PAD), PAD, 6);
    expectTrashCost(runAndAccess(s, MAHKOTA), MAHKOTA, 2);
    expectTrashCost(runAndAccess(s, PAD_2), PAD_2, 4);
  });

  it("unrezzed: PAD Campaign beside it, accessed before the Grid, costs 4 (CR 9.4.1, 1.8.4a)", () => {
    expectTrashCost(runAndAccess(board(false), PAD), PAD, 4);
  });

  it("unrezzed and trashed first for 2, it has no active ability to persist: PAD Campaign accessed next costs 4 (CR 9.12.5a, 1.8.4a)", () => {
    let s = runAndAccess(board(false), MAHKOTA);
    expectTrashCost(s, MAHKOTA, 2);
    s = walk(step(s, trash(MAHKOTA)), (x) => has(x, "access_card"));
    expect(s.cards[MAHKOTA]!.zone).toBe("corp:archives");
    expectTrashCost(access(s, PAD), PAD, 4);
  });

  /** The rezzed Grid trashed first for 2 of 12 credits, then PAD Campaign accessed. */
  function gridTrashedFirst(): GameState {
    let s = board(true);
    s.runner.credits = 12;
    s = runAndAccess(s, MAHKOTA);
    s = walk(step(s, trash(MAHKOTA)), (x) => has(x, "access_card"));
    expect(s.runner.credits).toBe(10);
    expect(s.cards[MAHKOTA]!.zone).toBe("corp:archives");
    return access(s, PAD);
  }

  it.skip("rezzed and trashed first for 2, its ability persists: PAD Campaign accessed next in that breach costs 6 (filed, area 10, CR 9.12.5a, 9.12.5b)", () => {
    expectTrashCost(gridTrashedFirst(), PAD, 6);
  });

  it("rezzed and trashed first for 2, its ability is gone after that run: declined and accessed in a second run that turn, PAD Campaign costs 4 (CR 9.12.5c)", () => {
    let s = gridTrashedFirst();
    s = walk(step(s, { type: "finish_access" }), (x) => !x.run);
    expect(s.cards[PAD]!.zone).toBe(`server:${serverOf(s, PAD)}:root`);
    expect(s.runner.credits).toBe(10);
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
    s = runAndAccess(s, PAD);
    expect(s.runner.clicks).toBe(2);
    expectTrashCost(s, PAD, 4);
  });
});

describe("Oaktown Grid: each card in the root of its server costs 3 more to trash", () => {
  /** The Grid, PAD Campaign and the Suite in one remote, PAD Campaign in a second. */
  function board(rezzed: boolean): GameState {
    let s = setUp({
      hq: [
        "pad-campaign",
        "pad-campaign",
        "oaktown-grid",
        "cyberdex-virus-suite",
      ],
    });
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, OAKTOWN, { root: serverOf(s, PAD) });
    s = corpInstall(s, SUITE, { root: serverOf(s, PAD) });
    s = corpInstall(s, PAD_2, "new");
    if (rezzed) s = rez(s, OAKTOWN);
    return runnerWith(s, 40);
  }

  it("rezzed: PAD Campaign beside it costs 7, Cyberdex Virus Suite 4 and the Grid itself 4, and PAD Campaign in another remote 4 (CR 7.1.5, 1.16.2a)", () => {
    const s = board(true);
    expectTrashCost(runAndAccess(s, PAD), PAD, 7);
    expectTrashCost(runAndAccess(s, SUITE), SUITE, 4);
    expectTrashCost(runAndAccess(s, OAKTOWN), OAKTOWN, 4);
    expectTrashCost(runAndAccess(s, PAD_2), PAD_2, 4);
  });

  it("unrezzed: PAD Campaign beside it costs 4, the Suite 1 and the Grid itself 1 (CR 9.4.1, 1.8.4a)", () => {
    const s = board(false);
    expectTrashCost(runAndAccess(s, PAD), PAD, 4);
    expectTrashCost(runAndAccess(s, SUITE), SUITE, 1);
    expectTrashCost(runAndAccess(s, OAKTOWN), OAKTOWN, 1);
  });

  it("rezzed and trashed first for 4, its ability, not marked persistent, is gone: PAD Campaign accessed next costs 4 (CR 1.8.4a, 9.12.5a)", () => {
    let s = runAndAccess(board(true), OAKTOWN);
    s = walk(step(s, trash(OAKTOWN)), (x) => has(x, "access_card"));
    expect(s.cards[OAKTOWN]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(36);
    expectTrashCost(access(s, PAD), PAD, 4);
  });
});

describe("Encryption Protocol: all installed cards cost 1 more to trash", () => {
  /** Two Protocols and a PAD Campaign, each in its own remote; `rezzed` Protocols rezzed. */
  function board(rezzed: 0 | 1 | 2): GameState {
    let s = setUp({
      hq: [
        "encryption-protocol",
        "encryption-protocol",
        "pad-campaign",
        "pad-campaign",
      ],
      // The Corp draws the first card on turn 1; the second is then on top.
      rd: ["hedge-fund", "pad-campaign"],
    });
    s = corpInstall(s, PROTOCOL, "new");
    s = corpInstall(s, PROTOCOL_2, "new");
    s = corpInstall(s, PAD, "new");
    if (rezzed > 0) s = rez(s, PROTOCOL);
    if (rezzed > 1) s = rez(s, PROTOCOL_2);
    return runnerWith(s, 40);
  }

  it.each([
    [0, 4, 2],
    [1, 5, 3],
    [2, 6, 4],
  ] as const)(
    "with %i rezzed, PAD Campaign in another remote costs %i and the Protocol %i (CR 7.1.5, 1.16.2a, 9.4.1)",
    (rezzed, pad, protocol) => {
      const s = board(rezzed);
      expectTrashCost(runAndAccess(s, PAD), PAD, pad);
      expectTrashCost(runAndAccess(s, PROTOCOL), PROTOCOL, protocol);
    },
  );

  it.skip("a card accessed from HQ is not installed: PAD Campaign costs its printed 4 there (filed, area 10, CR 1.2.1, 7.1.5)", () => {
    const s = board(1);
    const inHq = accessFromHq(breach(s, "hq"), PAD_2);
    expect(inHq.cards[PAD_2]!.zone).toBe("corp:hq");
    expectTrashCost(inHq, PAD_2, 4);
  });

  it.skip("a card accessed from R&D is not installed: PAD Campaign costs its printed 4 there (filed, area 10, CR 1.2.1, 7.1.5)", () => {
    const s = board(1);
    const PAD_3 = "pad-campaign-3";
    expect(s.corp.deck[0]).toBe(PAD_3);
    const atRd = breach(s, "rd");
    const inRd = step(
      atRd,
      legalActions(atRd).find((a) => a.type === "access_card")!,
    );
    expect(inRd.run?.accessingCardId).toBe(PAD_3);
    expectTrashCost(inRd, PAD_3, 4);
  });
});

describe("A trash cost of 0 is raised before it is lowered (CR 1.16.2a)", () => {
  // Shattered Remains has trash cost 0: 1 more for Encryption Protocol, then
  // 1 less for Skulljack. Lowered first it would stop at 0 and end at 1.
  it("Shattered Remains with Encryption Protocol and Skulljack costs 0", () => {
    const REMAINS = "shattered-remains-1";
    let s = setUp({
      hq: ["shattered-remains", "encryption-protocol"],
      // Skulljack's core damage takes one of the cards left in the grip.
      grip: ["skulljack", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, REMAINS, "new");
    s = rez(corpInstall(s, PROTOCOL, "new"), PROTOCOL);
    s = runnerInstall(runnerWith(s, 6), "skulljack-1");
    s = runnerWith(s, 0);
    expect(runnerTrashCostForCard(s, REMAINS)).toBe(0);
    s.cards["skulljack-1"]!.corpCardTrashCostReduction = 0;
    expect(runnerTrashCostForCard(s, REMAINS)).toBe(1);
  });
});

describe("Demolisher and Skulljack: each Corp card costs 1 less to trash, down to 0", () => {
  /**
   * PAD Campaign and Rashida Jaheem in remotes, a Protocol in a third; the
   * Runner installs Demolisher and Skulljack if `hardware`, then the turn
   * goes round so Demolisher's first trash of the turn is still to come.
   */
  function board(o: { hardware: boolean; protocol?: boolean }): GameState {
    let s = setUp({
      hq: ["pad-campaign", "rashida-jaheem", "encryption-protocol"],
      // Skulljack's core damage takes one of the cards left in the grip.
      grip: ["demolisher", "skulljack", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, PAD, "new");
    s = corpInstall(s, RASHIDA, "new");
    s = corpInstall(s, PROTOCOL, "new");
    if (o.protocol) s = rez(s, PROTOCOL);
    s = runnerWith(s, 6);
    if (o.hardware) {
      s = runnerInstall(s, "demolisher-1");
      s = runnerInstall(s, "skulljack-1");
      expect(s.runner.installed).toEqual(["demolisher-1", "skulljack-1"]);
    }
    return runnerWith(s, 0);
  }

  it("Rashida Jaheem costs 0, not less: a Runner with no credit trashes her, then has Demolisher's 1; PAD Campaign, trashed next, costs 2 and gives none (CR 1.16.2a, 7.1.5)", () => {
    let s = runAndAccess(board({ hardware: true }), RASHIDA);
    expect(s.runner.credits).toBe(0);
    expectTrashCost(s, RASHIDA, 0, 1);
    s = walk(step(s, trash(RASHIDA)), (x) => !x.run);
    expect(s.runner.credits).toBe(1);
    s = runAndAccess(s, PAD);
    expect(s.runner.credits).toBe(1);
    expectTrashCost(s, PAD, 2);
  });

  it("a cost of 0 is not paid for the Runner: with no credit they may leave Rashida Jaheem where she is (CR 1.16.1d)", () => {
    let s = runAndAccess(board({ hardware: true }), RASHIDA);
    const root = s.cards[RASHIDA]!.zone;
    s = walk(step(s, { type: "finish_access" }), (x) => !x.run);
    expect(s.cards[RASHIDA]!.zone).toBe(root);
    expect(s.runner.credits).toBe(0);
  });

  it("control: without them Rashida Jaheem costs 1 and PAD Campaign 4 (CR 7.1.5)", () => {
    const s = runnerWith(board({ hardware: false }), 40);
    expectTrashCost(runAndAccess(s, RASHIDA), RASHIDA, 1);
    expectTrashCost(runAndAccess(s, PAD), PAD, 4);
  });

  it("with a rezzed Encryption Protocol the increase comes first: Rashida Jaheem costs 1 + 1 - 2 = 0, and a Runner with no credit trashes her (CR 1.16.2a)", () => {
    const s = board({ hardware: true, protocol: true });
    const atRashida = runAndAccess(s, RASHIDA);
    expect(atRashida.runner.credits).toBe(0);
    expectTrashCost(atRashida, RASHIDA, 0, 1);
  });

  it("with a rezzed Encryption Protocol PAD Campaign costs 4 + 1 - 2 = 3 (CR 1.16.2a)", () => {
    const s = board({ hardware: true, protocol: true });
    expectTrashCost(runAndAccess(s, PAD), PAD, 3, 1);
  });
});

describe("Industrial Genomics: each card costs 1 more to trash per facedown card in Archives", () => {
  const FUND = "hedge-fund-1";

  /**
   * PAD Campaign installed (beside a rezzed Oaktown Grid if `oaktown`) and
   * another in HQ. Archives holds Hedge Fund faceup, played, and `facedown`
   * cards the Corp discarded to its hand size.
   */
  function board(o: {
    facedown: 0 | 2;
    oaktown?: boolean;
    grip?: readonly string[];
  }): GameState {
    let s = setUp({
      corpIdentity: "industrial-genomics-growing-solutions",
      hq: [
        "pad-campaign",
        "pad-campaign",
        "hedge-fund",
        ...(o.oaktown ? ["oaktown-grid"] : []),
        // Beside PAD Campaign and the card drawn, up to the hand size of 5.
        ...Array<string>(3 + o.facedown).fill("vanilla"),
      ],
      grip: o.grip,
    });
    s = play(s, FUND);
    s = corpInstall(s, PAD, "new");
    if (o.oaktown) {
      s = corpInstall(s, OAKTOWN, { root: serverOf(s, PAD) });
      s = rez(s, OAKTOWN);
    }
    s = runnerWith(endTurn(s), 40);
    expect(s.corp.hand).toHaveLength(5);
    expect(s.corp.discardPile).toHaveLength(1 + o.facedown);
    const seen = getPublicView(s, "runner").opponent.discardPileFaceup;
    expect(seen, "faceup in Archives").toHaveLength(1);
    return s;
  }

  it("2 facedown and 1 faceup: PAD Campaign costs 6 in a remote and 6 accessed from HQ (CR 1.16.2a, 7.1.5)", () => {
    const s = board({ facedown: 2 });
    expectTrashCost(runAndAccess(s, PAD), PAD, 6);
    expectTrashCost(accessFromHq(breach(s, "hq"), PAD_2), PAD_2, 6);
  });

  it("only the faceup card in Archives: PAD Campaign costs its printed 4, in a remote and from HQ (CR 7.1.5)", () => {
    const s = board({ facedown: 0 });
    expectTrashCost(runAndAccess(s, PAD), PAD, 4);
    expectTrashCost(accessFromHq(breach(s, "hq"), PAD_2), PAD_2, 4);
  });

  it("while Employee Strike takes the identity's abilities PAD Campaign costs 4 with the same 2 facedown cards (CR 9.12.1d)", () => {
    let s = board({ facedown: 2, grip: ["employee-strike"] });
    expectTrashCost(runAndAccess(s, PAD), PAD, 6);
    s = play(s, "employee-strike-1");
    expect(s.corp.discardPile).toHaveLength(3);
    expectTrashCost(runAndAccess(s, PAD), PAD, 4);
  });

  it("with a rezzed Oaktown Grid beside it the increases add up: PAD Campaign costs 4 + 2 + 3 = 9 (CR 1.16.2a)", () => {
    const s = board({ facedown: 2, oaktown: true });
    expectTrashCost(runAndAccess(s, PAD), PAD, 9);
    expectTrashCost(runAndAccess(s, OAKTOWN), OAKTOWN, 6);
    expectTrashCost(accessFromHq(breach(s, "hq"), PAD_2), PAD_2, 6);
  });
});
