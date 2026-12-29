/**
 * More bad publicity cases (CR 10.6): what resolves between paying bad
 * publicity as a cost and the rez it pays for, the first time each turn, the
 * order of abilities that answer the same bad publicity, every way the Corp
 * takes it, bad publicity that is prevented, the bad publicity fund, and
 * removing more than there is. Written from the Comprehensive Rules and the
 * printed cards alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
  setupGame,
} from "../../../src/index.js";
import type { Action, GameState, SetupCard } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { unblankedThenBlanked } from "../../blanked/blanked-helpers.js";
import { snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  score,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const EDITORIAL = "editorial-division-ad-nihilum";
const OUTFIT = "the-outfit-family-owned-and-operated";
const FLINT = "raymond-flint-1";
const LUANA = "luana-campos-1";
const MILLS = "elizabeth-mills-1";
const SQUARE = "broadcast-square-1";
const SQUARE_2 = "broadcast-square-2";
/** Reality Threedee: rez cost 0, "When you rez this asset, take 1 bad publicity." */
const THREEDEE = "reality-threedee-1";
const THREEDEE_2 = "reality-threedee-2";
const THREEDEE_3 = "reality-threedee-3";
const TRAIL = "public-trail-1";
const VALENTAO = "valentao-1";

const GAIN_CREDIT = { type: "basic_gain_credit" } as const;

const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;
const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/** The listed rez of `cardId`, if there is one. */
const rezOf = (s: GameState, cardId: string): Action | undefined =>
  legalActions(s).find(
    (a) =>
      (a.type === "rez_asset" || a.type === "rez_ice") && a.cardId === cardId,
  );

/** Play on through the run in progress until `cardId` may be rezzed, and rez it: that one action only. */
function rezInRun(s: GameState, cardId: string): GameState {
  s = walk(s, (x) => !x.run || !!rezOf(x, cardId));
  const listed = rezOf(s, cardId);
  expect(listed, `${cardId} may be rezzed during the run`).toBeDefined();
  return step(s, listed!);
}

/** Resolve the open trace; the Corp spends nothing and the Runner `spent` (CR 10.8). A seat with nothing to do passes after it. */
function resolveTrace(s: GameState, spent: number): GameState {
  expect(s.trace, "a trace is open").toBeTruthy();
  s = step(s, { type: "boost_trace", credits: 0 });
  s = step(s, { type: "spend_link", amount: spent });
  return act(s, { type: "resolve_trace" });
}

/** Whether Editorial Division's search is being offered to the Corp. */
const searchOffered = (s: GameState) =>
  s.pendingChoice?.chooser === "corp" &&
  s.pendingChoice.options.some((o) => o.id === "search");

/** The Corp searches R&D and adds Public Trail to HQ. */
function findTrail(s: GameState): GameState {
  s = step(s, { type: "choose_option", optionId: "search" });
  s = step(s, optionFor(s, "Public Trail"));
  expect(zoneOf(s, TRAIL)).toBe("corp:hq");
  return s;
}

describe("Valentão rezzed by taking 1 bad publicity, with Editorial Division: the search resolves after the cost is paid and before the ice is turned faceup (CR 8.1.2e, 10.3.4, 10.3.2, 9.6.5a)", () => {
  /** The Runner, with `tags`, approaches Valentão on HQ, and the Corp starts to rez it. */
  function rezValentao(tags: number, corpIdentity = EDITORIAL) {
    let s = newGame({
      corpIdentity,
      hq: ["valentao"],
      rd: ["hedge-fund", "hedge-fund", "public-trail"],
    });
    s = endTurn(corpInstall(s, VALENTAO, { ice: "hq" }));
    s.runner.tags = tags; // how the Runner got the tag is not the subject
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !!rezOf(x, VALENTAO));
    const before = snapshot(s);
    return { before, after: step(s, rezOf(s, VALENTAO)!) };
  }
  const rezzed = (s: GameState) => !!s.cards[VALENTAO]!.rezzed;
  /** What the Runner's own view shows of the one piece of ice on HQ. */
  const seenByRunner = (s: GameState) =>
    JSON.stringify(
      getPublicView(s, "runner").servers.find((x) => x.id === "hq")!.ice,
    ).includes("Valentão");

  it("the 5 credits and the bad publicity are paid when the search is offered, and Valentão is still facedown (CR 8.1.2e, 10.3.4)", () => {
    const { before, after } = rezValentao(0);
    expect(searchOffered(after)).toBe(true);
    expect(after.corp.credits).toBe(before.corp.credits - 5);
    expect(badPublicity(after)).toBe(1);
    expect(rezzed(after)).toBe(false);
    expect(seenByRunner(after)).toBe(false);
  });

  it("control: once the Corp has the found card in HQ, Valentão is rezzed, paid for once, and encountered (CR 9.6.5a, 8.1.2e)", () => {
    const { before, after } = rezValentao(0);
    expect(searchOffered(after)).toBe(true);
    const s = findTrail(after);
    expect(s.corp.hand).toHaveLength(before.corp.hand.length + 1);
    expect(rezzed(s)).toBe(true);
    expect(seenByRunner(s)).toBe(true);
    // The rez is paid once.
    expect(s.corp.credits).toBe(before.corp.credits - 5);
    expect(badPublicity(s)).toBe(1);
    const met = walk(s, (x) => !x.run || x.run.phase === "encounter_ice");
    expect(met.run?.phase).toBe("encounter_ice");
  });

  it("control: when the Corp declines the search, Valentão is rezzed (CR 9.6.9c, 8.1.2e)", () => {
    const { after } = rezValentao(0);
    expect(searchOffered(after)).toBe(true);
    const s = declineOffer(after);
    expect(rezzed(s)).toBe(true);
    expect(zoneOf(s, TRAIL)).toBe("corp:rd");
  });

  it("with a tag on the Runner, the Corp picks the bad publicity, and the search is offered before the rez is finished (CR 8.1.2e, 1.16.3)", () => {
    const { after } = rezValentao(1);
    const s = step(after, optionFor(after, "Take 1 bad publicity"));
    expect(searchOffered(s)).toBe(true);
    expect(s.runner.tags).toBe(1);
    expect(rezzed(s)).toBe(false);
  });

  it("control: when the Corp removes the tag instead, no search is offered and Valentão is rezzed (CR 9.6.5c)", () => {
    const { after } = rezValentao(1);
    const s = step(after, optionFor(after, "Remove 1 tag"));
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.tags).toBe(0);
    expect(badPublicity(s)).toBe(0);
    expect(rezzed(s)).toBe(true);
  });

  it("control: with The Outfit, nothing is asked and Valentão is rezzed at once (CR 8.1.2e)", () => {
    const { after } = rezValentao(0, OUTFIT);
    expect(after.pendingChoice).toBeFalsy();
    expect(badPublicity(after)).toBe(1);
    expect(rezzed(after)).toBe(true);
  });
});

describe("Editorial Division answers the first bad publicity of the turn, whether or not it was active for it (CR 9.6.5b, 9.6.5c)", () => {
  /**
   * Three Reality Threedees are installed. On the Runner's first turn they
   * play Direct Access and run Archives, so identities have no abilities;
   * the Corp rezzes one Reality Threedee in that run if `duringRun`. Then the
   * Runner's action window after it, where Editorial Division is active.
   */
  function afterDirectAccess(duringRun: boolean): GameState {
    let s = newGame({
      corpIdentity: EDITORIAL,
      hq: ["reality-threedee", "reality-threedee", "reality-threedee"],
      rd: ["hedge-fund", "hedge-fund", "public-trail"],
      grip: ["direct-access"],
    });
    for (const id of [THREEDEE, THREEDEE_2, THREEDEE_3]) {
      s = corpInstall(s, id, "new");
    }
    s = endTurn(s);
    s = act(s, {
      type: "play_event",
      cardId: "direct-access-1",
      serverId: "archives",
    });
    expect(s.run).toBeTruthy();
    if (duringRun) {
      s = rezInRun(s, THREEDEE);
      expect(badPublicity(s)).toBe(1);
      expect(searchOffered(s)).toBe(false);
    }
    s = passRun(s);
    if (s.pendingChoice) s = declineOffer(s); // Direct Access is not shuffled
    s = toRunnerAction(s);
    return act(s, GAIN_CREDIT);
  }

  it("control: with no bad publicity taken while the identity had no abilities, the next is the first this turn, and the search is offered (CR 9.6.5c)", () => {
    const s = rez(afterDirectAccess(false), THREEDEE_2);
    expect(badPublicity(s)).toBe(1);
    expect(searchOffered(s)).toBe(true);
  });

  it("after 1 bad publicity taken while the identity had no abilities, the next that turn is the second, and no search is offered (CR 9.6.5b, 9.6.5c)", () => {
    const s = rez(afterDirectAccess(true), THREEDEE_2);
    expect(badPublicity(s)).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
  });

  it("control: after 1 bad publicity taken while the identity had no abilities, the first of the next turn is offered the search (CR 9.6.5c)", () => {
    let s = toCorpAction(afterDirectAccess(true));
    s = rez(act(s, GAIN_CREDIT), THREEDEE_2);
    expect(badPublicity(s)).toBe(2);
    expect(searchOffered(s)).toBe(true);
    findTrail(s);
  });

  it("control: a search turned down is still used up: the second bad publicity that turn offers none (CR 9.6.5c)", () => {
    let s = declineOffer(rez(afterDirectAccess(false), THREEDEE));
    s = rez(s, THREEDEE_2);
    expect(badPublicity(s)).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
  });

  it("control: bad publicity taken as Valentão's cost is the first that turn: a Reality Threedee rezzed later in the run offers no search (CR 1.16.11b, 9.6.5c)", () => {
    let s = newGame({
      corpIdentity: EDITORIAL,
      hq: ["valentao", "reality-threedee"],
      rd: ["hedge-fund", "hedge-fund", "public-trail"],
    });
    s = corpInstall(s, VALENTAO, { ice: "hq" });
    s = endTurn(corpInstall(s, THREEDEE, "new"));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = rezInRun(s, VALENTAO);
    if (s.pendingChoice) s = declineOffer(s);
    s = rezInRun(s, THREEDEE);
    expect(badPublicity(s)).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
  });
});

describe("The Outfit and Raymond Flint answer the same bad publicity: the player whose turn it is goes first (CR 9.2.8b, 9.2.8d)", () => {
  /** Raymond Flint is installed; the Corp rezzes Reality Threedee on `turn`'s turn, and play goes on to the breach's first access. */
  function flintBreaches(turn: "corp" | "runner") {
    let s = newGame({
      corpIdentity: OUTFIT,
      hq: ["reality-threedee"],
      grip: ["raymond-flint"],
    });
    s = endTurn(corpInstall(s, THREEDEE, "new"));
    s = runnerInstall(s, FLINT);
    if (turn === "corp") s = act(toCorpAction(endTurn(s)), GAIN_CREDIT);
    expect(s.activeSide).toBe(turn);
    const credits = s.corp.credits;
    s = rez(s, THREEDEE);
    expect(badPublicity(s)).toBe(1);
    const accessing = walk(s, (x) =>
      legalActions(x).some((a) => a.type === "access_card"),
    );
    const done = walk(
      accessing,
      (x) => !x.run && !legalActions(x).some((a) => a.type === "finish_breach"),
    );
    return {
      atBreach: accessing.corp.credits - credits,
      afterwards: done.corp.credits - credits,
    };
  }

  it("on the Runner's turn HQ is breached before the Corp gains the 3 credits (CR 9.2.8b)", () => {
    expect(flintBreaches("runner")).toEqual({ atBreach: 0, afterwards: 3 });
  });

  it("on the Corp's turn the Corp gains the 3 credits before HQ is breached (CR 9.2.8b)", () => {
    expect(flintBreaches("corp")).toEqual({ atBreach: 3, afterwards: 3 });
  });
});

describe("The Outfit gains 3 credits for each time bad publicity is taken, not for each bad publicity (CR 9.12.2b, 9.12.2c, 9.6.2)", () => {
  it("2 bad publicity taken at once for Leverage gain 3 credits (CR 9.12.2c)", () => {
    let s = endTurn(newGame({ corpIdentity: OUTFIT, grip: ["leverage"] }));
    s = toRunnerAction(passRun(act(s, { type: "basic_run", serverId: "hq" })));
    s = play(s, "leverage-1");
    const credits = s.corp.credits;
    s = act(s, optionFor(s, "Take 2 bad publicity"));
    expect(badPublicity(s)).toBe(2);
    expect(s.corp.credits).toBe(credits + 3);
  });

  it("2 bad publicity taken one at a time, from two Reality Threedees rezzed in the same window, gain 6 credits (CR 9.6.2)", () => {
    let s = newGame({
      corpIdentity: OUTFIT,
      hq: ["reality-threedee", "reality-threedee"],
    });
    s = corpInstall(corpInstall(s, THREEDEE, "new"), THREEDEE_2, "new");
    const credits = s.corp.credits;
    s = rez(s, THREEDEE);
    expect(s.corp.credits).toBe(credits + 3);
    s = rez(s, THREEDEE_2);
    expect(badPublicity(s)).toBe(2);
    expect(s.corp.credits).toBe(credits + 6);
  });
});

describe("every way the Corp takes bad publicity meets The Outfit (CR 10.6.1, 9.6.5a)", () => {
  const game = (hq: readonly string[], grip: readonly string[] = []) => {
    const s = newGame({ corpIdentity: OUTFIT, hq, grip });
    s.corp.credits = 20; // the cards' prices are not the subject
    return s;
  };

  it("Grim's 1 bad publicity when it is rezzed gains 3 credits, after its rez cost of 5 (CR 9.6.5a)", () => {
    let s = endTurn(corpInstall(game(["grim"]), "grim-1", { ice: "hq" }));
    const credits = s.corp.credits;
    s = rezInRun(act(s, { type: "basic_run", serverId: "hq" }), "grim-1");
    expect(badPublicity(s)).toBe(1);
    expect(s.corp.credits).toBe(credits - 5 + 3);
  });

  it("the bad publicity taken as Valentão's cost gains 3 credits, though the Corp has only the 5 the rez costs (CR 1.16.3, 9.6.5a)", () => {
    let s = endTurn(corpInstall(game(["valentao"]), VALENTAO, { ice: "hq" }));
    s.corp.credits = 5; // exactly the rez cost
    s = rezInRun(act(s, { type: "basic_run", serverId: "hq" }), VALENTAO);
    expect(s.cards[VALENTAO]!.rezzed).toBe(true);
    expect(badPublicity(s)).toBe(1);
    expect(s.corp.credits).toBe(3);
  });

  it("Hostile Takeover gives 7 credits and 1 bad publicity when scored, and The Outfit 3 more (CR 9.6.5a)", () => {
    const takeover = "hostile-takeover-1";
    let s = corpInstall(game(["hostile-takeover"]), takeover, "new");
    s = advance(advance(s, takeover), takeover);
    const credits = s.corp.credits;
    s = score(s, takeover);
    expect(badPublicity(s)).toBe(1);
    expect(s.corp.credits).toBe(credits + 7 + 3);
  });

  /** The Runner accesses Illegal Arms Factory, rezzed or not, and pays 6 to trash it. */
  function factoryTrashed(rezzed: boolean) {
    const factory = "illegal-arms-factory-1";
    let s = corpInstall(game(["illegal-arms-factory"]), factory, "new");
    if (rezzed) s = rez(s, factory);
    s = endTurn(s);
    s.runner.credits = 6; // the trash cost
    s = runToAccess(s, serverOf(s, factory), factory);
    const credits = s.corp.credits;
    s = takeListed(s, { type: "trash_accessed", cardId: factory }).state;
    s = toRunnerAction(s);
    expect(zoneOf(s, factory)).toBe("corp:archives");
    return { taken: badPublicity(s), gained: s.corp.credits - credits };
  }

  it("the Runner trashing a rezzed Illegal Arms Factory gives 1 bad publicity, and The Outfit 3 credits (CR 9.1.8g)", () => {
    expect(factoryTrashed(true)).toEqual({ taken: 1, gained: 3 });
  });

  it("control: the Runner trashing an unrezzed Illegal Arms Factory gives no bad publicity and no credits (CR 9.1.8)", () => {
    expect(factoryTrashed(false)).toEqual({ taken: 0, gained: 0 });
  });

  /** Tallie Perrault's offer after Neural EMP is trashed; the Runner takes it if `gives`. */
  function tallie(gives: boolean) {
    let s = game(["neural-emp"], ["tallie-perrault", "sure-gamble"]);
    s = runnerInstall(endTurn(s), "tallie-perrault-1");
    s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
    s = toCorpAction(s);
    s = play(s, "neural-emp-1");
    s = walk(s, (x) => !!x.pendingChoice);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(zoneOf(s, "neural-emp-1")).toBe("corp:archives");
    const credits = s.corp.credits;
    s = gives ? takeOffer(s) : declineOffer(s);
    return {
      taken: badPublicity(s),
      tags: s.runner.tags,
      gained: s.corp.credits - credits,
    };
  }

  it("Tallie Perrault's 1 bad publicity gains 3 credits (CR 10.6.1, 9.6.5a)", () => {
    expect(tallie(true)).toEqual({ taken: 1, tags: 1, gained: 3 });
  });

  it("control: when the Runner turns Tallie Perrault's offer down, nothing is taken or gained", () => {
    expect(tallie(false)).toEqual({ taken: 0, tags: 0, gained: 0 });
  });

  it("control: hosting is not the first bad publicity taken this turn: Editorial Division is not asked for it, and is for a Reality Threedee rezzed after it (CR 1.13.3, 9.6.5c)", () => {
    let s = newGame({
      corpIdentity: EDITORIAL,
      hq: ["luana-campos", "reality-threedee"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "public-trail"],
    });
    s.corp.badPublicity = 1; // where it came from is not the subject
    s = rez(corpInstall(s, LUANA, "new"), LUANA);
    s = corpInstall(s, THREEDEE, "new");
    s = toCorpAction(takeOffer(toTurnBeginChoice(s, "corp")));
    expect(badPublicity(s)).toBe(0);
    s = rez(act(s, GAIN_CREDIT), THREEDEE);
    expect(badPublicity(s)).toBe(1);
    expect(searchOffered(s)).toBe(true);
  });

  /** Luana Campos hosts both of the Corp's 2 bad publicity after two Corp turns have begun; a second copy is in the next remote. */
  function luanaHosts2(): GameState {
    let s = game(["luana-campos", "luana-campos"]);
    s.corp.badPublicity = 2; // where they came from is not the subject
    s = rez(corpInstall(s, LUANA, "new"), LUANA);
    s = corpInstall(s, "luana-campos-2", "new");
    for (let i = 0; i < 2; i++) s = takeOffer(toTurnBeginChoice(s, "corp"));
    s = act(toCorpAction(s), GAIN_CREDIT);
    expect(badPublicity(s)).toBe(0);
    return s;
  }

  it("hosting 1 bad publicity on Luana Campos is not taking it: the Corp gains her 3 credits, draws 1 card, and gets nothing from The Outfit (CR 1.13.3, 10.6.1)", () => {
    let s = game(["luana-campos"]);
    s.corp.badPublicity = 1; // where it came from is not the subject
    s = toTurnBeginChoice(rez(corpInstall(s, LUANA, "new"), LUANA), "corp");
    const { credits, hand } = s.corp;
    s = takeOffer(s);
    expect(badPublicity(s)).toBe(0);
    expect(s.corp.credits).toBe(credits + 3);
    // Her card, and the mandatory draw if play has gone on to it.
    const s2 = toCorpAction(s);
    expect(s2.corp.credits).toBe(credits + 3);
    expect(s2.corp.hand).toHaveLength(hand.length + 2);
  });

  it("her bad publicity is the Corp's to take: on the Corp's turn it comes before the Runner's Gravedigger, and nobody is asked for an order (CR 9.2.8c)", () => {
    const s0 = luanaHosts2();
    putCard(s0, "gravedigger", "runner:installed", { id: "gravedigger-1" });
    const s = rez(s0, "luana-campos-2");
    expect(s.pendingChoice ?? null).toBeNull();
    expect(badPublicity(s)).toBe(2);
    expect(s.cards["gravedigger-1"]!.virusCounters).toBe(1);
  });

  it("a second Luana Campos rezzed trashes the first: the Corp takes the 2 bad publicity hosted on her at once, and The Outfit gains 3 credits (CR 10.3.1d, 9.12.2c)", () => {
    let s = luanaHosts2();
    const credits = s.corp.credits;
    s = rez(s, "luana-campos-2");
    expect(zoneOf(s, LUANA)).toBe("corp:archives");
    expect(badPublicity(s)).toBe(2);
    expect(s.corp.credits).toBe(credits - 1 + 3);
  });

  it("the Runner trashing Luana Campos makes the Corp take the 2 hosted on her at once, and The Outfit gains 3 credits (CR 10.6.1, 9.12.2c)", () => {
    let s = endTurn(luanaHosts2());
    s = runToAccess(s, serverOf(s, LUANA), LUANA);
    const credits = s.corp.credits;
    s = takeListed(s, { type: "trash_accessed", cardId: LUANA }).state;
    s = toRunnerAction(s);
    expect(zoneOf(s, LUANA)).toBe("corp:archives");
    expect(badPublicity(s)).toBe(2);
    expect(s.corp.credits).toBe(credits + 3);
  });
});

describe("Broadcast Square traces only while its ability is active (CR 9.9.4b, 9.1.8)", () => {
  /** Broadcast Square, rezzed or not, and Reality Threedee are installed in the Corp's first turn. */
  function withSquare(rezzed: boolean): GameState {
    let s = newGame({ hq: ["broadcast-square", "reality-threedee"] });
    s = corpInstall(s, SQUARE, "new");
    if (rezzed) s = rez(s, SQUARE);
    return corpInstall(s, THREEDEE, "new");
  }

  it("control, then with its abilities blank: rezzed, it traces and prevents Reality Threedee's 1 bad publicity; blank, there is no trace and the Corp takes it (CR 9.12.1d, 9.9.4b)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => withSquare(true),
      SQUARE,
      (s) => rez(s, THREEDEE),
    );
    expect(badPublicity(resolveTrace(unblanked.after, 0))).toBe(0);
    expect(blanked.after.trace).toBeFalsy();
    expect(badPublicity(blanked.after)).toBe(1);
  });

  it("unrezzed, there is no trace and the Corp takes the 1 bad publicity (CR 9.9.4b)", () => {
    const s = rez(withSquare(false), THREEDEE);
    expect(s.trace).toBeFalsy();
    expect(badPublicity(s)).toBe(1);
  });
});

describe("Broadcast Square is unique (◆), so a second rezzed copy trashes the first and there is one trace (CR 10.1.1, 10.3.1d)", () => {
  /** The second Broadcast Square is rezzed after the first; Reality Threedee is rezzed and the trace is open. */
  function secondCopyTraces(): GameState {
    let s = newGame({
      hq: ["broadcast-square", "broadcast-square", "reality-threedee"],
    });
    s = rez(corpInstall(s, SQUARE, "new"), SQUARE);
    s = rez(corpInstall(s, SQUARE_2, "new"), SQUARE_2);
    expect(zoneOf(s, SQUARE)).toBe("corp:archives");
    expect(s.cards[SQUARE_2]!.rezzed).toBe(true);
    s = corpInstall(s, THREEDEE, "new");
    s.runner.credits = 6; // enough to tie two traces of 3
    return rez(s, THREEDEE);
  }

  it.each([
    ["the trace succeeds, all of the bad publicity is prevented", 0, 0],
    ["the Runner beats the trace, the Corp takes the 1 bad publicity", 3, 1],
  ])(
    "control: when %s, and there is no second trace (CR 10.8.4, 9.9.5)",
    (_what, spent, taken) => {
      const s = resolveTrace(secondCopyTraces(), spent);
      expect(s.trace).toBeFalsy();
      expect(badPublicity(s)).toBe(taken);
      expect(s.runner.credits).toBe(6 - spent);
      expect(badPublicity(toRunnerAction(s))).toBe(taken);
    },
  );
});

describe("bad publicity that was prevented was not taken (CR 9.9.5, 9.9.5b)", () => {
  /** Broadcast Square is rezzed beside two Reality Threedees; the first is rezzed and the Runner spends `spent` on the trace. */
  function firstOf2(corpIdentity: string, spent: 0 | 3) {
    let s = newGame({
      corpIdentity,
      hq: ["broadcast-square", "reality-threedee", "reality-threedee"],
      rd: ["hedge-fund", "hedge-fund", "public-trail"],
    });
    s.corp.clicks = 5; // so that the action window is not the turn's last
    s = rez(corpInstall(s, SQUARE, "new"), SQUARE);
    s = corpInstall(corpInstall(s, THREEDEE, "new"), THREEDEE_2, "new");
    s.runner.credits = 6; // enough to tie two traces of 3
    const credits = s.corp.credits;
    s = resolveTrace(rez(s, THREEDEE), spent);
    return { s, gained: s.corp.credits - credits };
  }

  /** The search if it is offered now, or else after one pass; when it must come is the last test's subject. */
  const searchOrPass = (s: GameState) =>
    searchOffered(s) ? s : step(s, { type: "pass_window" });

  it("The Outfit gains nothing for 1 bad publicity that Broadcast Square prevented (CR 9.9.5b)", () => {
    const { s, gained } = firstOf2(OUTFIT, 0);
    expect(badPublicity(s)).toBe(0);
    expect(gained).toBe(0);
  });

  it("control: when the Runner beats the trace, the Corp takes it and The Outfit gains 3 credits (CR 10.8.4)", () => {
    const { s, gained } = firstOf2(OUTFIT, 3);
    expect(badPublicity(s)).toBe(1);
    expect(gained).toBe(3);
  });

  it("control: Editorial Division is not offered the search for prevented bad publicity, and is offered it for the next bad publicity that turn (CR 9.9.5b, 9.6.5c)", () => {
    let { s } = firstOf2(EDITORIAL, 0);
    expect(badPublicity(s)).toBe(0);
    expect(searchOffered(searchOrPass(s))).toBe(false);
    s = searchOrPass(resolveTrace(rez(s, THREEDEE_2), 3));
    expect(badPublicity(s)).toBe(1);
    expect(searchOffered(s)).toBe(true);
    findTrail(s);
  });

  it("control: when the first was taken, the search is offered for it, and not for the second (CR 9.6.5c)", () => {
    let s = searchOrPass(firstOf2(EDITORIAL, 3).s);
    expect(badPublicity(s)).toBe(1);
    expect(searchOffered(s)).toBe(true);
    s = act(declineOffer(s), GAIN_CREDIT);
    s = resolveTrace(rez(s, THREEDEE_2), 3);
    expect(badPublicity(s)).toBe(2);
    expect(searchOffered(searchOrPass(s))).toBe(false);
  });

  it("after the Runner beats the trace, the search for the bad publicity taken is offered before the Corp may rez another card (CR 10.3.2, 9.6.5a)", () => {
    const { s } = firstOf2(EDITORIAL, 3);
    expect(badPublicity(s)).toBe(1);
    expect(rezOf(s, THREEDEE_2)).toBeUndefined();
    expect(searchOffered(s)).toBe(true);
  });
});

describe("the bad publicity fund is filled once, as the run begins (CR 10.6.2, 10.6.3)", () => {
  const run = (s: GameState, serverId: ServerId) =>
    step(toRunnerAction(s), { type: "basic_run", serverId });
  const fund = (s: GameState) => getPublicView(s, "runner").badPublicityFund;
  const mayTrash = (s: GameState, cardId: string) =>
    legalActions(s).some(
      (a) => a.type === "trash_accessed" && a.cardId === cardId,
    );

  it.each([
    [0, "without", 0],
    [0, "with", 1],
    [2, "without", 2],
    [2, "with", 3],
  ])(
    "the Corp has %i bad publicity of its own, %s Corporate Scandal: the run's fund gets %i (CR 10.6.3a, 1.9.4)",
    (own, scandal, filled) => {
      let s = endTurn(newGame({ grip: ["corporate-scandal"] }));
      s.corp.badPublicity = own; // where it came from is not the subject
      if (scandal === "with") s = play(s, "corporate-scandal-1");
      s = run(s, "archives");
      expect(fund(s)).toBe(filled);
      expect(badPublicity(s)).toBe(own);
    },
  );

  /** The Corp has `own` bad publicity and an unrezzed Elizabeth Mills (trash cost 1) and Reality Threedee; the Runner's turn with 0 credits. */
  function brokeRunner(own: number): GameState {
    let s = newGame({ hq: ["elizabeth-mills", "reality-threedee"] });
    s = corpInstall(corpInstall(s, MILLS, "new"), THREEDEE, "new");
    s = endTurn(s);
    s.corp.badPublicity = own; // where it came from is not the subject
    s.runner.credits = 0; // so only the fund can pay
    return s;
  }
  const atMills = (x: GameState) => !x.run || x.run.accessingCardId === MILLS;

  it("1 bad publicity taken during a run adds nothing to that run's fund: with no credits the Runner cannot trash Elizabeth Mills, and in the next run they can (CR 10.6.3c, 10.6.3a)", () => {
    let s = brokeRunner(0);
    s = rezInRun(run(s, serverOf(s, MILLS)), THREEDEE);
    expect(badPublicity(s)).toBe(1);
    expect(fund(s)).toBe(0);
    s = walk(s, atMills);
    expect(s.run?.accessingCardId).toBe(MILLS);
    expect(mayTrash(s, MILLS)).toBe(false);
    s = walk(s, (x) => !x.run);
    expect(fund(s)).toBe(0);
    s = walk(run(s, serverOf(s, MILLS)), atMills);
    expect(fund(s)).toBe(1);
    expect(mayTrash(s, MILLS)).toBe(true);
  });

  it("1 bad publicity removed during a run takes nothing from that run's fund: the Runner trashes Elizabeth Mills with it, and the next run's fund is empty (CR 10.6.3c, 10.6.2, 10.6.3a)", () => {
    let s = brokeRunner(1);
    s = rezInRun(run(s, serverOf(s, MILLS)), MILLS);
    expect(badPublicity(s)).toBe(0);
    expect(fund(s)).toBe(1);
    s = walk(s, atMills);
    s = takeListed(s, { type: "trash_accessed", cardId: MILLS }).state;
    expect(zoneOf(s, MILLS)).toBe("corp:archives");
    expect(fund(s)).toBe(0);
    s = run(
      walk(s, (x) => !x.run),
      "archives",
    );
    expect(fund(s)).toBe(0);
  });

  it("credits left in the fund go back to the bank as the run ends, not to the Runner (CR 10.6.3b)", () => {
    let s = run(brokeRunner(2), "archives");
    expect(fund(s)).toBe(2);
    s = walk(s, (x) => !x.run);
    expect(fund(s)).toBe(0);
    expect(s.runner.credits).toBe(0);
  });
});

describe("removing more bad publicity than the Corp has removes what there is (CR 1.2.4, 1.9.4)", () => {
  const EXPOSE = "expose-1";
  const trashExpose: Action = {
    type: "use_paid_ability",
    cardId: EXPOSE,
    abilityId: "expose-remove-bp",
  };

  const nextFund = (s: GameState) =>
    step(toRunnerAction(s), { type: "basic_run", serverId: "archives" })
      .badPublicityFund;

  /** The Corp, with `own` bad publicity, plays Scapegoat and the Runner chooses "Remove 2 bad publicity"; Corporate Scandal was played if `scandal`. */
  function scapegoat(own: number, scandal: boolean): GameState {
    let s = newGame({
      hq: ["scapegoat"],
      grip: ["raymond-flint", "corporate-scandal"],
    });
    s = runnerInstall(endTurn(s), FLINT);
    if (scandal) s = play(s, "corporate-scandal-1");
    s = toCorpAction(endTurn(s));
    s.corp.badPublicity = own; // where it came from is not the subject
    s = play(s, "scapegoat-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const remove = s.pendingChoice!.options.filter((o) =>
      /bad publicity/i.test(o.label),
    );
    expect(remove).toHaveLength(1);
    s = step(s, { type: "choose_option", optionId: remove[0]!.id });
    expect(zoneOf(s, FLINT)).toBe("runner:installed");
    return s;
  }

  it.each([
    [3, 1],
    [1, 0],
  ])(
    "control: of %i bad publicity, Scapegoat's 2 leaves %i, and the next run's fund gets that many (CR 1.2.4, 10.6.3a)",
    (own, left) => {
      const s = scapegoat(own, false);
      expect(badPublicity(s)).toBe(left);
      expect(nextFund(s)).toBe(left);
    },
  );

  it("with Corporate Scandal, Scapegoat's 2 removes the Corp's only 1, and the additional 1 still fills the fund (CR 1.9.4, 1.2.4)", () => {
    const s = scapegoat(1, true);
    expect(badPublicity(s)).toBe(0);
    expect(nextFund(s)).toBe(1);
  });

  /** Elizabeth Mills ("remove 1 bad publicity") is rezzed on the Runner's first turn, the Corp having none; Corporate Scandal was played first if `scandal`. */
  function millsRezzedAtNone(scandal: boolean): GameState {
    let s = newGame({
      hq: ["elizabeth-mills", "reality-threedee"],
      grip: ["corporate-scandal"],
    });
    s = corpInstall(corpInstall(s, MILLS, "new"), THREEDEE, "new");
    s = endTurn(s);
    s = scandal ? play(s, "corporate-scandal-1") : act(s, GAIN_CREDIT);
    s = rez(s, MILLS);
    expect(badPublicity(s)).toBe(0);
    return s;
  }

  it("with Corporate Scandal and none of the Corp's own, Elizabeth Mills removes nothing, and the additional 1 still fills the fund (CR 1.9.4, 1.2.4)", () => {
    expect(nextFund(millsRezzedAtNone(true))).toBe(1);
  });

  it("control: Elizabeth Mills removing 1 from none owes nothing: the next 1 bad publicity is taken in full (CR 1.2.4)", () => {
    const s = rez(millsRezzedAtNone(false), THREEDEE);
    expect(badPublicity(s)).toBe(1);
    expect(nextFund(s)).toBe(1);
  });

  it("Exposé with 3 advancement counters removes the Corp's only 1 bad publicity (CR 9.5.5, 1.2.4)", () => {
    let s = newGame({ hq: ["expose"] });
    s = toCorpAction(endTurn(corpInstall(s, EXPOSE, "new")));
    for (let i = 0; i < 3; i++) s = advance(s, EXPOSE);
    s.corp.badPublicity = 1; // where it came from is not the subject
    s = act(rez(s, EXPOSE), trashExpose);
    expect(zoneOf(s, EXPOSE)).toBe("corp:archives");
    expect(badPublicity(s)).toBe(0);
  });
});

describe("GRNDL: Power Unleashed starts the game with its bad publicity (CR 1.2.1, 1.6.1a)", () => {
  /** 45 cards of 15 real titles (CR 1.4.3), ids `<prefix>-<n>`. */
  const deck = (prefix: string, defIds: readonly string[]): SetupCard[] =>
    [...defIds, ...defIds, ...defIds].map((defId, i) => ({
      id: `${prefix}-${i}`,
      defId,
    }));

  it("the Corp has it before the first priority window of its first turn, and the Runner's first run has 1 credit in the fund (CR 1.6.1a, 5.6.1, 10.6.3a)", () => {
    let s = setupGame({
      corp: {
        identityId: "grndl-power-unleashed",
        cards: deck("c", [
          "hedge-fund",
          "ice-wall",
          "enigma",
          "pad-campaign",
          "tithe",
          "palisade",
          "nico-campaign",
          "hostile-takeover",
          "regolith-mining-license",
          "offworld-office",
          "government-subsidy",
          "manegarm-skunkworks",
          "rashida-jaheem",
          "superconducting-hub",
          "send-a-message",
        ]),
      },
      runner: {
        identityId: "the-catalyst-convention-breaker",
        cards: deck("r", [
          "sure-gamble",
          "creative-commission",
          "overclock",
          "mayfly",
          "carmen",
          "tranquilizer",
          "red-team",
          "vrcation",
          "docklands-pass",
          "pennyshaver",
          "leech",
          "unity",
          "telework-contract",
          "jailbreak",
          "marjanah",
        ]),
      },
      random: () => 0.5,
    });
    const keep: Action = { type: "keep_starting_hand" };
    s = step(step(s, keep), keep);
    expect(badPublicity(s)).toBe(1);
    // The first window either player may act in.
    s = walk(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "pass_window" || a.type === "basic_gain_credit",
      ),
    );
    expect(s.activeSide).toBe("corp");
    expect(badPublicity(s)).toBe(1);
    s = step(toRunnerAction(s), { type: "basic_run", serverId: "archives" });
    expect(s.badPublicityFund).toBe(1);
  });
});
