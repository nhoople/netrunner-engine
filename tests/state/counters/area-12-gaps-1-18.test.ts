/**
 * Advancing, placing and moving advancement counters, and counters a card is
 * "considered" to have: legal situations no other engine test tries (area
 * 12). Each expected outcome comes from the printed text and these rules:
 *
 * - CR 1.18.1, 1.18.2: placing or moving a counter directly is not
 *   advancing. CR 1.18.3: only agendas and cards that say so can be
 *   advanced. CR 1.18.4: an advanced card hosts 1 or more.
 * - CR 1.9.4: a counter considered to exist "conveys all the same
 *   information and effects as a counter of the specified type would, except
 *   that it cannot be moved or removed".
 * - CR 9.2.8d: a player triggers their pending abilities in any order.
 *   CR 9.6.5d: a requirement in the instructions is checked as they resolve.
 *   CR 9.6.6a: "had no advancement counters" looks at the checkpoint before.
 *   CR 9.6.4b, 9.6.2: each time a condition is met, and each copy, is its
 *   own instance. CR 9.6.6: a trigger condition looks for a change in the
 *   game state, whatever made it. CR 9.6.9: "may" makes each its own offer.
 * - CR 1.15.2b, 1.15.2c: a target is an installed card unless the
 *   instruction names another zone. CR 1.2.2: "cannot" wins.
 *
 * Every board is reached by legal moves from `newGame`. Set by hand: the
 * Corp's credits where a board would run short, and the Runner's tag that
 * Scorched Earth needs; how either got them is not tested.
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
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectSameViews, walk } from "../../helpers/walk.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import { optionIds, paidAbility, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** An identity with no abilities, so nothing but the cards named reacts. */
const PLAIN = "the-syndicate-profit-over-principle";
const BUILT_TO_LAST = "weyland-consortium-built-to-last";
const HT = "hostile-takeover-1";
const OAKTOWN = "oaktown-renovation-1";
const OBERTH = "oberth-protocol-1";
const WALL = "ice-wall-1";
const WALL_B = "ice-wall-2";
const GRID = "satellite-grid-1";
const KATI = "kati-jones-1";
const GAIN = { type: "basic_gain_credit" } as const;

const counters = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
/** The Corp's next turn, at its first action. */
const nextTurn = (s: GameState) => toCorpAction(endTurn(s));
const optionLabels = (s: GameState) =>
  anyOrder((s.pendingChoice?.options ?? []).map((o) => o.label));
const canAdvance = (s: GameState, id: string) =>
  legalActions(s).some((a) => a.type === "advance" && a.cardId === id);
const use = (s: GameState, id: string) => act(s, paidAbility(s, id)!);

/** From the Corp's action, advance `id`; the change in credits once `order` is resolved first if asked. */
function advanceFor(s: GameState, id: string, order?: string) {
  const credits = s.corp.credits;
  s = advance(s, id);
  if (order && s.pendingChoice) s = act(s, optionFor(s, order));
  expect(s.pendingChoice, "no question left open").toBeNull();
  return { s, gained: s.corp.credits - credits };
}

describe("abilities that meet their condition on one advance", () => {
  it("Built to Last and Oaktown Renovation both pay for the first advance, in either order, and only Oaktown for the second (CR 9.2.8d, 9.6.6a)", () => {
    let start = newGame({
      corpIdentity: BUILT_TO_LAST,
      hq: ["oaktown-renovation"],
    });
    start = corpInstall(start, OAKTOWN, "new");
    const titles = ["Oaktown Renovation", "Weyland Consortium: Built to Last"];
    expect(optionLabels(advance(start, OAKTOWN))).toEqual(titles);
    for (const title of titles) {
      const first = advanceFor(start, OAKTOWN, title);
      expect(first.gained, `-1 +2 +2, ${title} first`).toBe(3);
      expect(counters(first.s, OAKTOWN)).toBe(1);
      const second = advanceFor(first.s, OAKTOWN);
      expect(second.gained, "-1 +2").toBe(1);
      expect(counters(second.s, OAKTOWN)).toBe(2);
    }
  });

  /** Turn 4: Oberth Protocol rezzed beside Oaktown Renovation, which has 3 counters. */
  function oaktownAtThree(): GameState {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["hostile-takeover", "oaktown-renovation", "oberth-protocol"],
    });
    s = nextTurn(installAndScore(s, HT));
    s = corpInstall(s, OAKTOWN, "new");
    s = corpInstall(s, OBERTH, { root: serverOf(s, OAKTOWN) });
    s = nextTurn(advance(s, OAKTOWN));
    s = nextTurn(advance(advance(s, OAKTOWN), OAKTOWN));
    s = rez(act(s, GAIN), OBERTH);
    expect(s.corp.scoreArea, "setup: Hostile Takeover forfeited").toEqual([]);
    expect(counters(s, OAKTOWN), "setup").toBe(3);
    return s;
  }

  it("with Oberth Protocol's counter placed first, Oaktown Renovation resolves with 5 counters and gains 3 once (CR 9.6.5d, 1.18.2)", () => {
    const { s, gained } = advanceFor(
      oaktownAtThree(),
      OAKTOWN,
      "Oberth Protocol",
    );
    expect(gained, "-1 +3").toBe(2);
    expect(counters(s, OAKTOWN)).toBe(5);
  });

  it.skip("the Corp may resolve Oaktown Renovation before Oberth Protocol: with 4 counters it gains 2, and Oberth then makes it 5 (CR 9.2.8d, 9.6.5d) (filed, area 12, CR 9.2.8d: Oberth's counter is always placed first, with no order offered)", () => {
    const start = oaktownAtThree();
    expect(optionLabels(advance(start, OAKTOWN)), "the order is asked").toEqual(
      ["Oaktown Renovation", "Oberth Protocol"],
    );
    const { s, gained } = advanceFor(start, OAKTOWN, "Oaktown Renovation");
    expect(gained, "-1 +2").toBe(1);
    expect(counters(s, OAKTOWN)).toBe(5);
  });

  it("Built to Last pays 2 once for a first advance that Oberth Protocol adds a counter to (CR 9.6.6a)", () => {
    let s = newGame({
      corpIdentity: BUILT_TO_LAST,
      hq: ["hostile-takeover", "ice-wall", "oberth-protocol"],
    });
    s = nextTurn(installAndScore(s, HT));
    s = corpInstall(s, OBERTH, "new");
    s = corpInstall(s, WALL, { ice: serverOf(s, OBERTH) });
    s = rez(s, OBERTH);
    const after = advanceFor(s, WALL, "Oberth Protocol");
    expect(after.gained, "-1 +2").toBe(1);
    expect(counters(after.s, WALL)).toBe(2);
  });

  it("Built to Last pays again for a card whose counter Trick of Light moved away, and not for the card that got it (CR 9.6.6a, 1.18.2)", () => {
    let s = newGame({
      corpIdentity: BUILT_TO_LAST,
      hq: ["ice-wall", "ice-wall", "trick-of-light"],
    });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = nextTurn(corpInstall(s, WALL_B, { ice: "rd" }));
    const first = advanceFor(s, WALL);
    expect(first.gained, "-1 +2").toBe(1);
    s = pick(play(first.s, "trick-of-light-1"), WALL_B);
    s = pick(s, WALL);
    expect([counters(s, WALL), counters(s, WALL_B)]).toEqual([0, 1]);
    expect(s.corp.credits, "the play cost, and no gain").toBe(
      first.s.corp.credits - 1,
    );
    expect(advanceFor(s, WALL).gained, "-1 +2").toBe(1);
    expect(advanceFor(s, WALL_B).gained, "-1").toBe(-1);
  });
});

describe("Oberth Protocol: 'the first time each turn you advance a card in the root of or protecting this server'", () => {
  /** Turn 3: Priority Requisition beside a rezzed Oberth Protocol, Ice Wall on HQ. */
  function board(): GameState {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: [
        "hostile-takeover",
        "priority-requisition",
        "oberth-protocol",
        "ice-wall",
        "seamless-launch",
      ],
    });
    s = nextTurn(installAndScore(s, HT));
    s = corpInstall(s, "priority-requisition-1", "new");
    s = corpInstall(s, OBERTH, { root: serverOf(s, "priority-requisition-1") });
    s = corpInstall(s, WALL, { ice: "hq" });
    return nextTurn(rez(s, OBERTH));
  }
  const PRIORITY = "priority-requisition-1";

  it("Seamless Launch's 2 counters are placed, not advanced, so the next advance still gets 1 more, and the one after does not (CR 1.18.2)", () => {
    let s = pick(play(board(), "seamless-launch-1"), PRIORITY);
    expect(counters(s, PRIORITY)).toBe(2);
    s = advance(s, PRIORITY);
    expect(counters(s, PRIORITY)).toBe(4);
    s = advance(s, PRIORITY);
    expect(counters(s, PRIORITY)).toBe(5);
  });

  it("an advance in another server does not use it, and it works again the next turn (CR 1.18.1)", () => {
    let s = advance(board(), WALL);
    expect(counters(s, WALL)).toBe(1);
    s = advance(s, PRIORITY);
    expect(counters(s, PRIORITY)).toBe(2);
    s = advance(nextTurn(s), PRIORITY);
    expect(counters(s, PRIORITY)).toBe(4);
  });
});

describe("Success advances Oaktown Renovation", () => {
  /** Turn 3: Hostile Takeover (advancement requirement 2) scored, Oaktown Renovation installed. */
  function board(): GameState {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["hostile-takeover", "oaktown-renovation", "success"],
    });
    s = nextTurn(installAndScore(s, HT));
    return nextTurn(corpInstall(s, OAKTOWN, "new"));
  }

  it.skip("2 times for a forfeited Hostile Takeover, and Oaktown gains 2 credits for each (CR 9.6.4b) (filed, area 12, CR 9.6.4b: Oaktown gains nothing when Success advances it)", () => {
    const before = board();
    const s = pick(play(before, "success-1"), OAKTOWN);
    expect(s.corp.scoreArea).toEqual([]);
    expect(counters(s, OAKTOWN)).toBe(2);
    // Success costs 0 credits.
    expect(s.corp.credits - before.corp.credits, "+2 +2").toBe(4);
  });

  it("control: 2 basic advance actions gain 2 credits each (CR 1.18.1)", () => {
    const before = board();
    const s = advance(advance(before, OAKTOWN), OAKTOWN);
    expect(counters(s, OAKTOWN)).toBe(2);
    expect(s.corp.credits - before.corp.credits, "-2 +4").toBe(2);
  });
});

describe("cards that cannot be advanced", () => {
  it("after Efficiency Committee's ability no card can be advanced that turn, Seamless Launch still places counters, and the next turn cards can be advanced (CR 1.2.2, 1.18.2)", () => {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: [
        "efficiency-committee",
        "ice-wall",
        "hostile-takeover",
        "seamless-launch",
      ],
    });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = nextTurn(corpInstall(s, HT, "new"));
    s = nextTurn(installAndScore(s, "efficiency-committee-1"));
    for (const id of [WALL, HT]) expect(canAdvance(s, id)).toBe(true);
    s = toCorpAction(use(s, "efficiency-committee-1"));
    expect(s.corp.clicks, "3 - 1 + 2").toBe(4);
    for (const id of [WALL, HT]) {
      expect(canAdvance(s, id), id).toBe(false);
      expect(applyAction(s, { type: "advance", cardId: id }).ok, id).toBe(
        false,
      );
    }
    s = pick(play(s, "seamless-launch-1"), WALL);
    expect(counters(s, WALL)).toBe(2);
    expect(canAdvance(toCorpAction(s), WALL), "later that turn").toBe(false);
    s = nextTurn(s);
    for (const id of [WALL, HT]) expect(canAdvance(s, id), id).toBe(true);
  });

  /** Turn 2: Ice Wall on HQ, `defId` installed by Mushin No Shin with 3 counters. */
  function mushin(defId: "pad-campaign" | "hostile-takeover"): GameState {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: [
        "mushin-no-shin",
        "pad-campaign",
        "hostile-takeover",
        "ice-wall",
        "trick-of-light",
      ],
    });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = pick(pick(play(s, "mushin-no-shin-1"), defId), "new");
    expect(counters(s, `${defId}-1`), "setup").toBe(3);
    return nextTurn(s);
  }
  const PAD = "pad-campaign-1";

  it("PAD Campaign with 3 counters from Mushin No Shin still cannot be advanced; Ice Wall can (CR 1.18.3, 1.18.4)", () => {
    const s = mushin("pad-campaign");
    expect(canAdvance(s, PAD)).toBe(false);
    expect(applyAction(s, { type: "advance", cardId: PAD }).ok).toBe(false);
    expect(canAdvance(s, WALL)).toBe(true);
  });

  it("Trick of Light offers that PAD Campaign as the card to take counters from, not to move them to (CR 1.18.3, 1.15.2b)", () => {
    let s = play(mushin("pad-campaign"), "trick-of-light-1");
    expect(optionLabels(s)).toEqual(["Move counters to Ice Wall"]);
    s = pick(s, WALL);
    expect(optionLabels(s)).toEqual(["Move counters from PAD Campaign"]);
    s = pick(pick(s, PAD), "2");
    expect([counters(s, PAD), counters(s, WALL)]).toEqual([1, 2]);
  });

  it("the Runner sees the same whether the facedown card with 3 counters is PAD Campaign or an agenda, which can be advanced (CR 10.2.2a)", () => {
    const agenda = mushin("hostile-takeover");
    expect(canAdvance(agenda, HT), "the games differ in this").toBe(true);
    // Each card's view id is its own; which one it is tells nothing.
    const shape = (v: unknown): unknown =>
      JSON.parse(JSON.stringify(v).replace(/obj[0-9a-f]+/g, "card"));
    expectSameViews(mushin("pad-campaign"), agenda, { shape });
  });
});

describe("Satellite Grid: the counter each piece of ice is considered to have", () => {
  /** Turn 1: `ice` on HQ with `real` counters, Satellite Grid in HQ's root. */
  function gridOnHq(ice: string, more: string[], rezGrid = true, real = 0) {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["satellite-grid", ice, ...more],
      grip: ["corroder", "kati-jones"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, GRID, { root: "hq" });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    if (rezGrid) s = rez(s, GRID);
    if (real > 0) s = nextTurn(s);
    for (let i = 0; i < real; i++) s = advance(s, `${ice}-1`);
    return s;
  }
  /** The Runner encounters `ice` on HQ, rezzed as they approach it. */
  const encounter = (s: GameState, ice: string) =>
    startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  /** What both players see of the outermost ice on HQ. */
  const hqIce = (s: GameState) =>
    getPublicView(s, "runner").servers.find((v) => v.id === "hq")!.ice[0]!;

  it("cannot be removed for Mestnichestvo's encounter ability, which takes no credits; 1 real counter can, for 3 (CR 1.9.4)", () => {
    const MEST = "mestnichestvo-1";
    for (const real of [0, 1]) {
      let s = endTurn(gridOnHq("mestnichestvo", [], true, real));
      const credits = s.runner.credits;
      s = encounter(s, MEST);
      if (real > 0) {
        expect(optionIds(s), "the Corp may remove 1").toContain("remove-adv");
      }
      if (s.pendingChoice) s = pick(s, "remove-adv");
      expect(s.run?.phase, "still at the encounter").toBe("encounter_ice");
      expect(credits - s.runner.credits, `${real} real`).toBe(3 * real);
      expect(counters(s, MEST)).toBe(0);
    }
  });

  it("cannot be moved by Trick of Light: only a card with a real counter is offered to take from (CR 1.9.4)", () => {
    for (const real of [0, 1]) {
      let s = gridOnHq("ice-wall", [
        "ice-wall",
        "hostile-takeover",
        "trick-of-light",
      ]);
      s = nextTurn(corpInstall(s, WALL_B, { ice: "rd" }));
      s = advance(corpInstall(s, HT, "new"), HT);
      if (real > 0) s = advance(s, WALL);
      s = pick(play(nextTurn(s), "trick-of-light-1"), WALL_B);
      expect(optionLabels(s), `${real} real on Ice Wall`).toEqual([
        "Move counters from Hostile Takeover",
        ...(real > 0 ? ["Move counters from Ice Wall"] : []),
      ]);
    }
  });

  it.skip("counts for Mass Commercialization, which gains 2 for Enigma with no real counter (CR 1.9.4) (filed, area 12, CR 1.9.4: Mass Commercialization does not count a considered counter)", () => {
    const before = gridOnHq("enigma", ["mass-commercialization"]);
    const s = play(before, "mass-commercialization-1");
    expect(s.corp.credits - before.corp.credits).toBe(2);
  });

  it("control: Mass Commercialization gains 2 for Ice Wall with 1 real counter, the Grid unrezzed (CR 1.18.4)", () => {
    const before = gridOnHq("ice-wall", ["mass-commercialization"], false, 1);
    const s = play(before, "mass-commercialization-1");
    expect(s.corp.credits - before.corp.credits).toBe(2);
  });

  /** Enigma on HQ is rezzed; as turn 2 ends, Isaac Liberdade has just moved from a remote to HQ. */
  function isaacMoves(rezGrid: boolean): GameState {
    const ISAAC = "isaac-liberdade-1";
    let s = gridOnHq("enigma", ["isaac-liberdade"], rezGrid);
    s = corpInstall(s, ISAAC, "new");
    s = passRun(encounter(endTurn(s), "enigma-1"));
    s = rez(act(toCorpAction(s), GAIN), ISAAC);
    expect(hqIce(s).strength, "printed, with Isaac elsewhere").toBe(2);
    while (s.corp.clicks > 0) s = act(s, GAIN);
    s = pick(
      walk(s, (x) => !!x.pendingChoice),
      "move-root:hq",
    );
    expect(s.cards[ISAAC]!.zone).toBe("server:hq:root");
    return s;
  }

  it.skip("leaves Isaac Liberdade no ice with no counters to place 1 on, so none is offered (CR 1.9.4, 1.18.4) (filed, area 12, CR 1.9.4: Isaac is offered ice that has a considered counter)", () => {
    expect(optionIds(isaacMoves(true))).not.toContain("place-ice");
  });

  it.skip("makes Enigma an advanced piece of ice for Isaac Liberdade: strength 2 + 2 = 4 (CR 1.9.4, 1.18.4) (filed, area 12, CR 1.9.4: Isaac does not count a considered counter)", () => {
    expect(hqIce(isaacMoves(true)).strength).toBe(4);
  });

  it("control: with the Grid unrezzed Isaac Liberdade may place 1 on Enigma, which then has strength 4, and strength 2 if he does not (CR 1.18.4)", () => {
    for (const [answer, strength] of [
      ["place-ice", 4],
      ["decline", 2],
    ] as const) {
      const s = pick(isaacMoves(false), answer);
      expect(hqIce(s).strength, answer).toBe(strength);
    }
  });

  /** Colossus on HQ with `real` counters; the Runner, with Corroder and Kati Jones, encounters it. */
  function atColossus(rezGrid: boolean, real: number): GameState {
    let s = endTurn(gridOnHq("colossus", [], rezGrid));
    s = runnerInstall(runnerInstall(s, "corroder-1"), KATI);
    s = toCorpAction(s);
    for (let i = 0; i < real; i++) s = advance(s, "colossus-1");
    return encounter(s, "colossus-1");
  }
  const tagsAndRig = (s: GameState) => {
    s = passRun(s);
    return [s.runner.tags, s.cards["corroder-1"]!.zone, s.cards[KATI]!.zone];
  };

  it.skip("gives Colossus with 2 real counters strength 4 + 3 = 7 (CR 1.9.4) (filed, area 12, CR 1.9.4: Colossus's strength does not count a considered counter)", () => {
    expect(hqIce(atColossus(true, 2)).strength).toBe(7);
  });

  it.skip("gives Colossus with 2 real counters 3: unbroken it gives 2 tags and trashes a program and a resource (CR 1.9.4) (filed, area 12, CR 1.9.4: Colossus's subroutines do not count a considered counter)", () => {
    expect(tagsAndRig(atColossus(true, 2))).toEqual([
      2,
      "runner:heap",
      "runner:heap",
    ]);
  });

  it("control: with the Grid unrezzed Colossus has strength 7 and does both at 3 real counters; at 2 it has strength 6, gives 1 tag and trashes only the program (CR 1.18.4)", () => {
    const three = atColossus(false, 3);
    expect(hqIce(three).strength).toBe(7);
    expect(tagsAndRig(three)).toEqual([2, "runner:heap", "runner:heap"]);
    const two = atColossus(false, 2);
    expect(hqIce(two).strength).toBe(6);
    expect(tagsAndRig(two)).toEqual([1, "runner:heap", "runner:installed"]);
  });
});

describe("Hollywood Renovation places counters on another card, which does not advance it (CR 1.18.2)", () => {
  const HOLLYWOOD = "hollywood-renovation-1";

  it("a second Hollywood Renovation or Oaktown Renovation gets 1 counter and does nothing (CR 1.18.2)", () => {
    for (const other of ["hollywood-renovation-2", OAKTOWN]) {
      let s = newGame({
        corpIdentity: PLAIN,
        hq: [
          "hollywood-renovation",
          "hollywood-renovation",
          "oaktown-renovation",
        ],
      });
      s = corpInstall(s, HOLLYWOOD, "new");
      s = corpInstall(s, other, "new");
      const credits = s.corp.credits;
      s = pick(advance(s, HOLLYWOOD), other);
      expect(s.pendingChoice, `${other} asks nothing`).toBeNull();
      expect([counters(s, HOLLYWOOD), counters(s, other)]).toEqual([1, 1]);
      expect(s.corp.credits - credits, "the advance's cost").toBe(-1);
    }
  });

  it("the fifth advance places 1, and the sixth places 2 on one card (CR 1.18.2, 1.18.3)", () => {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["hollywood-renovation", "ice-wall", "ice-wall"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, HOLLYWOOD, "new");
    s = corpInstall(s, WALL, { ice: "hq" });
    s = nextTurn(corpInstall(s, WALL_B, { ice: "rd" }));
    for (let n = 1; n <= 6; n++) {
      s = advance(toCorpAction(s), HOLLYWOOD);
      expect(s.pendingChoice?.sourceId, `advance ${n}`).toBe(HOLLYWOOD);
      s = pick(s, n < 5 ? "decline" : WALL);
      if (n === 3) s = nextTurn(s);
      expect(s.pendingChoice, `advance ${n}`).toBeNull();
      expect(
        [counters(s, HOLLYWOOD), counters(s, WALL), counters(s, WALL_B)],
        `advance ${n}`,
      ).toEqual([n, n < 5 ? 0 : n === 5 ? 1 : 3, 0]);
    }
  });
});

describe("Mumbad Construction Co.'s ability", () => {
  const MUMBAD = "mumbad-construction-co-1";

  /**
   * Turn 2: 1 counter on Mumbad Construction Co., Satellite Grid rezzed in
   * HQ's root if `grid`, Kati Jones installed if `kati`, Hostile Takeover
   * scored if `scored`.
   */
  function oneOnMumbad(grid: boolean, kati: boolean, scored: boolean) {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["mumbad-construction-co", "satellite-grid", "hostile-takeover"],
      grip: ["kati-jones"],
    });
    s.corp.credits = 20;
    s = rez(corpInstall(s, MUMBAD, "new"), MUMBAD);
    s = corpInstall(s, GRID, { root: "hq" });
    if (grid) s = rez(s, GRID);
    s = endTurn(s);
    if (kati) s = runnerInstall(s, KATI);
    s = toCorpAction(s);
    s = scored ? installAndScore(s, HT) : act(s, GAIN);
    expect(counters(s, MUMBAD), "setup").toBe(1);
    return s;
  }
  /** Use Mumbad's ability, on `target` if the Corp is asked; the counters on each card after. */
  function moved(s: GameState, target: string) {
    s = use(s, MUMBAD);
    if (s.pendingChoice) {
      expect(optionIds(s).join(), "the cards offered").toContain(target);
      expect(optionIds(s).join(), "the cards offered").not.toContain(HT);
      s = pick(s, target);
    }
    return Object.values(s.cards)
      .filter((c) => c.advancementCounters)
      .map((c) => [c.id, c.advancementCounters]);
  }

  it("control: Mumbad Construction Co.'s ability moves 1 to rezzed Satellite Grid (CR 1.15.2b)", () => {
    expect(moved(oneOnMumbad(true, false, false), GRID)).toEqual([[GRID, 1]]);
  });

  it.skip("a scored Hostile Takeover is not installed, so the ability cannot move the counter to it, only to rezzed Satellite Grid (CR 1.15.2c) (filed, area 12, CR 1.15.2c: a scored agenda is offered)", () => {
    expect(moved(oneOnMumbad(true, false, true), GRID)).toEqual([[GRID, 1]]);
  });

  it.skip("installed Kati Jones is a faceup card, so the ability can move the counter to it (CR 1.15.2b, 1.15.2c) (filed, area 12, CR 1.15.2c: an installed Runner card is not offered)", () => {
    expect(moved(oneOnMumbad(false, true, false), KATI)).toEqual([[KATI, 1]]);
  });
});

describe("advancement counters on an installed Runner card", () => {
  const ISOBEL = "api-s-keeper-isobel-1";
  /**
   * Turn 3: Ice Wall on HQ, Kati Jones installed, `others` installed, and
   * the 2 counters Jemison Astronautics placed on `target` when Oberth
   * Protocol's rez forfeited Hostile Takeover (1 agenda point plus 1).
   */
  function board(others: string[], target: string): GameState {
    let s = newGame({
      corpIdentity: "jemison-astronautics-sacrifice-audacity-success",
      hq: ["ice-wall", "hostile-takeover", "oberth-protocol", ...others],
      grip: ["kati-jones"],
    });
    s.corp.credits = 20;
    s = endTurn(corpInstall(s, WALL, { ice: "hq" }));
    s = toCorpAction(runnerInstall(s, KATI));
    s = nextTurn(installAndScore(s, HT));
    s = corpInstall(s, OBERTH, "new");
    if (others.includes("ice-wall")) s = corpInstall(s, WALL_B, { ice: "rd" });
    else s = rez(corpInstall(s, ISOBEL, "new"), ISOBEL);
    s = pick(rez(s, OBERTH), target);
    expect(counters(s, target), "setup").toBe(2);
    return s;
  }
  const couriers = (target: string) => {
    const s = nextTurn(board(["ice-wall", "red-planet-couriers"], target));
    const played = play(s, "red-planet-couriers-1");
    return played.pendingChoice ? pick(played, `move:${WALL}`) : played;
  };

  it.skip("Red Planet Couriers moves Kati Jones's 2 to Ice Wall: 'all installed cards' includes the Runner's (CR 1.15.2c) (filed, area 12, CR 1.15.2c: counters on a Runner card stay)", () => {
    const s = couriers(KATI);
    expect([counters(s, KATI), counters(s, WALL)]).toEqual([0, 2]);
  });

  it("control: Red Planet Couriers moves the 2 from another Ice Wall (CR 1.18.2)", () => {
    const s = couriers(WALL_B);
    expect([counters(s, WALL_B), counters(s, WALL)]).toEqual([0, 2]);
  });

  /** The Corp's next turn begins: at Isobel's question, or at their action if she asks none. */
  function turnBegins(target: string): GameState {
    let s = endTurn(board(["api-s-keeper-isobel"], target));
    while (s.runner.clicks > 0) s = act(s, GAIN);
    return walk(
      s,
      (x) =>
        x.activeSide === "corp" &&
        (!!x.pendingChoice || x.timingKey === "corp.takeAction"),
    );
  }
  function takesOneFrom(target: string) {
    const before = turnBegins(target);
    expect(before.pendingChoice?.sourceId, "Isobel asks").toBe(ISOBEL);
    expect(optionIds(before).join(), "the cards offered").toContain(target);
    expectStateDelta(before, pick(before, target), {
      "corp.credits": 3,
      [`cards.${target}.advancementCounters`]: -1,
    });
  }

  it.skip("API-S Keeper Isobel may remove 1 from Kati Jones to gain 3 credits (CR 1.15.2c) (filed, area 12, CR 1.15.2c: a Runner card is not offered)", () => {
    takesOneFrom(KATI);
  });

  it("control: API-S Keeper Isobel may remove 1 from Ice Wall to gain 3 credits (CR 1.15.2c)", () => {
    takesOneFrom(WALL);
  });
});

describe("offers to place 1 counter", () => {
  /** Lotus Haze scored; Isaac Liberdade rezzed in R&D's root; Ice Wall with no counters protects a remote. */
  function isaacAndLotusHaze(): GameState {
    let s = newGame({
      corpIdentity: PLAIN,
      hq: ["lotus-haze", "isaac-liberdade", "pad-campaign", "ice-wall"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "isaac-liberdade-1", { root: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, WALL, { ice: serverOf(s, "pad-campaign-1") });
    s = installAndScore(nextTurn(s), "lotus-haze-1");
    return rez(s, "isaac-liberdade-1");
  }
  /** Move Isaac Liberdade to the remote with `option`; then place the counter if offered. */
  function moveAndPlace(s: GameState, option: string): GameState {
    const id = optionIds(s).find((o) => o.startsWith(option))!;
    s = takeListed(s, { type: "choose_option", optionId: id }).state;
    expect(s.cards["isaac-liberdade-1"]!.zone).toBe(
      s.cards["pad-campaign-1"]!.zone,
    );
    expect(optionIds(s), "the Corp may place 1").toContain("place-ice");
    return pick(s, "place-ice");
  }

  it.skip("Isaac Liberdade moved to a remote by Lotus Haze's agenda counter may place 1 on the Ice Wall there (CR 9.6.6, 9.6.9) (filed, area 12, CR 9.6.6: his ability does not trigger on a move by Lotus Haze)", () => {
    const start = isaacAndLotusHaze();
    const s = pick(use(start, "lotus-haze-1"), "isaac");
    const remote = serverOf(s, "pad-campaign-1");
    expect(
      counters(
        moveAndPlace(s, `move-rezzed:isaac-liberdade-1:${remote}`),
        WALL,
      ),
    ).toBe(1);
  });

  it("control: Isaac Liberdade moved to that remote by his own ability may place 1 on the Ice Wall there (CR 9.6.6, 9.6.9)", () => {
    let start = isaacAndLotusHaze();
    while (start.corp.clicks > 0) start = act(start, GAIN);
    start = walk(start, (x) => !!x.pendingChoice);
    const remote = serverOf(start, "pad-campaign-1");
    expect(counters(moveAndPlace(start, `move-root:${remote}`), WALL)).toBe(1);
  });

  /** `copies` rezzed Reconstruction Contracts; Scorched Earth does 4 meat damage and the Corp says yes to all. */
  function contracts(copies: number): number[] {
    const ids = ["reconstruction-contract-1", "reconstruction-contract-2"];
    let s = newGame({
      corpIdentity: PLAIN,
      hq: [
        "reconstruction-contract",
        "reconstruction-contract",
        "scorched-earth",
      ],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    for (const id of ids.slice(0, copies)) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    s.runner.tags = 1;
    const grip = s.runner.hand.length;
    s = walk(play(s, "scorched-earth-1"), (x) => !x.pendingChoice, {
      answer: (x) => optionIds(x).find((id) => !id.startsWith("decline")),
    });
    expect(grip - s.runner.hand.length, "4 meat damage").toBe(4);
    return ids.slice(0, copies).map((id) => counters(s, id));
  }

  it.skip("each of two Reconstruction Contracts may place 1 when the Runner suffers meat damage once (CR 9.6.2, 9.6.9) (filed, area 12, CR 9.6.2: only one copy asks)", () => {
    expect(contracts(2)).toEqual([1, 1]);
  });

  it("control: one Reconstruction Contract places 1 (CR 9.6.9)", () => {
    expect(contracts(1)).toEqual([1]);
  });
});
