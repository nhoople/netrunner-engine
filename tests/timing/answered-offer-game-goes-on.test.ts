/**
 * After a player answers an offer, the game goes on (CR 5.6.2, 5.7.1, 7.1.7,
 * 7.3.4, 9.2.4), written from the Comprehensive Rules and the printed cards.
 *
 * An offer made while an access or an action resolves is part of it. Once it
 * is answered, a breach goes on to the cards not yet accessed and the run
 * ends; an action finishes, the paid ability window after it opens, and with
 * no clicks left passing that window leads to the other player's turn.
 *
 * Each test checks the answer's printed effect, then that the game goes on.
 * The controls play the same position without the offer, or with an offer
 * the game already goes on from, through the same checks.
 *
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Only pool numbers are set by hand (credits, tags), where how the player got
 * them is not what the test is about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { expectStateDelta } from "../effects/kind-coverage.js";
import type { Deal } from "../helpers/game.js";
import {
  act,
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
  toRunnerAction,
} from "../helpers/game.js";
import { walk } from "../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type Side = "corp" | "runner";

const CHRONOS = "chronos-protocol-selective-mind-mapping";
const ESA = "esa-afontov-eco-insurrectionist";
/** Breaker Bay Grid: an upgrade with nothing to do when it is accessed. */
const GRID = "breaker-bay-grid-1";

/**
 * A game with an R&D deep enough for the turns played. The Outfit is the
 * Corp's identity unless a test names another: it does nothing without bad
 * publicity.
 */
const game = (cards: Deal): GameState =>
  newGame({
    corpIdentity: "the-outfit-family-owned-and-operated",
    rd: Array<string>(14).fill("ice-wall"),
    ...cards,
  });

/** The kinds of action some player may take now; none when the game is stuck. */
const moves = (s: GameState): string[] => [
  ...new Set(legalActions(s).map((a) => a.type)),
];

/** The labels of the open choice's options; none when nothing is asked. */
const asked = (s: GameState): string[] =>
  s.pendingChoice?.options.map((o) => o.label) ?? [];

/** Answer the open choice with the option labelled `label`. */
const answer = (s: GameState, label: string): GameState =>
  act(s, optionFor(s, label));

/** `side`'s next action with `clicks` clicks left, the others spent for credits. */
function downTo(s: GameState, side: Side, clicks: number): GameState {
  const toAction = side === "corp" ? toCorpAction : toRunnerAction;
  s = toAction(s);
  while (s[side].clicks > clicks) {
    s = toAction(act(s, { type: "basic_gain_credit" }));
  }
  expect(s[side].clicks).toBe(clicks);
  return s;
}

/**
 * The action is over: the paid ability window after it is open (CR 5.6.2a,
 * 5.7.1e), where the active player may pass and may not take an action.
 */
function expectWindowAfterAction(s: GameState, side: Side): void {
  expect(moves(s), "the paid ability window is open").toContain("pass_window");
  expect(moves(s), "it is not yet time for an action").not.toContain(
    "basic_gain_credit",
  );
  expect(s.timingKey).toBe(`${side}.actionPaw`);
}

/**
 * The last click's action is over: the window after it is open and, once it
 * is passed, the turn ends and the other player's turn begins (CR 5.6.2,
 * 5.7.1, 9.2.4). Returns that player's first action.
 */
function expectTurnEnds(s: GameState, side: Side, clicksNext?: number) {
  expectWindowAfterAction(s, side);
  expect(s[side].clicks).toBe(0);
  const other = side === "corp" ? "runner" : "corp";
  const next = endTurn(s);
  expect(next.activeSide).toBe(other);
  expect(moves(next)).toContain("basic_gain_credit");
  expect(next[other].clicks).toBe(clicksNext ?? (other === "corp" ? 3 : 4));
  return next;
}

/**
 * `first` in a new remote server, with Breaker Bay Grid beside it, on the
 * Corp's first turn.
 */
function serverOfTwo(s: GameState, first: string): GameState {
  s = corpInstall(s, first, "new");
  return corpInstall(s, GRID, { root: serverOf(s, first) });
}

/** The Runner runs `first`'s server and accesses it before Breaker Bay Grid. */
function accessFirst(s: GameState, first: string): GameState {
  s = startRun(s, serverOf(s, first), "breach", null);
  return takeListed(s, { type: "access_card", cardId: first }).state;
}

/** The Runner accesses `first` before Breaker Bay Grid and pays to trash it. */
function trashFirst(s: GameState, first: string): GameState {
  s = accessFirst(s, first);
  return takeListed(s, { type: "trash_accessed", cardId: first }).state;
}

/**
 * The access ended when its card moved: the Runner accesses Breaker Bay Grid
 * next, the run ends and the Runner has their next action (CR 7.1.7, 7.3.4).
 */
function expectBreachGoesOn(s: GameState): void {
  expect(moves(s), "a player may act").not.toEqual([]);
  const accessed = new Set<string>();
  const after = walk(s, (x) => !x.run, {
    record: (x) => {
      if (x.run?.accessingCardId) accessed.add(x.run.accessingCardId);
    },
  });
  expect([...accessed]).toContain(GRID);
  expect(after.run).toBeNull();
  expect(toRunnerAction(after).runner.clicks).toBe(s.runner.clicks);
}

describe("an offer answered during an access: the Runner accesses the server's other card and the run ends (CR 7.1.7, 7.3.4)", () => {
  const GRIP = ["sure-gamble", "diesel", "corroder"];

  it("Sting! is stolen and the Corp picks the card its net damage trashes, with Chronos Protocol: the Runner goes on to the other card (CR 7.1.7, 7.3.4)", () => {
    let s = game({
      corpIdentity: CHRONOS,
      hq: ["sting", "breaker-bay-grid"],
      grip: GRIP,
    });
    s = accessFirst(endTurn(serverOfTwo(s, "sting-1")), "sting-1");
    s = takeListed(s, { type: "steal_agenda", cardId: "sting-1" }).state;
    s = answer(s, "Trash Diesel");
    expect(s.runner.scoreArea).toEqual(["sting-1"]);
    expect(s.runner.discardPile).toEqual(["diesel-1"]);
    expectBreachGoesOn(s);
  });

  it("PAD Campaign is trashed and the Corp picks the card Hostile Infrastructure's net damage trashes, with Chronos Protocol: the Runner goes on to the other card (CR 7.1.7, 7.3.4)", () => {
    let s = game({
      corpIdentity: CHRONOS,
      hq: ["pad-campaign", "breaker-bay-grid", "hostile-infrastructure"],
      grip: GRIP,
    });
    s = serverOfTwo(s, "pad-campaign-1");
    s = corpInstall(s, "hostile-infrastructure-1", "new");
    s.corp.credits = 5; // Hostile Infrastructure's rez cost.
    s = endTurn(rez(s, "hostile-infrastructure-1"));
    s = answer(trashFirst(s, "pad-campaign-1"), "Trash Diesel");
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(s.runner.discardPile).toEqual(["diesel-1"]);
    expectBreachGoesOn(s);
  });

  it.each([
    ["takes", "Gain 1¢", 1],
    ["turns down", "Decline", 0],
  ] as const)(
    "Nanoetching Matrix is trashed, the Corp gains 2 credits and the Runner %s PAD Tap's credit: the Runner goes on to the other card (CR 7.1.7, 7.3.4)",
    (_, label, gained) => {
      let s = game({
        hq: ["nanoetching-matrix", "breaker-bay-grid"],
        grip: ["pad-tap"],
      });
      s = rez(serverOfTwo(s, "nanoetching-matrix-1"), "nanoetching-matrix-1");
      s = runnerInstall(endTurn(s), "pad-tap-1");
      const trashed = trashFirst(s, "nanoetching-matrix-1");
      const offered = answer(trashed, "Gain 2¢");
      expectStateDelta(trashed, offered, { "corp.credits": 2 });
      s = answer(offered, label);
      expect(s.runner.credits - offered.runner.credits).toBe(gained);
      expectBreachGoesOn(s);
    },
  );

  it("control: PAD Campaign is trashed and nothing is offered: the Runner goes on to the other card (CR 7.1.7, 7.3.4)", () => {
    let s = game({ hq: ["pad-campaign", "breaker-bay-grid"] });
    s = endTurn(serverOfTwo(s, "pad-campaign-1"));
    s = trashFirst(s, "pad-campaign-1");
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expectBreachGoesOn(s);
  });
});

describe("an offer answered during the Corp's action: the window after the action opens (CR 5.6.2, 9.2.4)", () => {
  /** Hedge Fund in HQ on the Corp's second turn, PAD Tap installed or not. */
  function hedgeFund(clicks: number, padTap = true): GameState {
    let s = endTurn(game({ hq: ["hedge-fund"], grip: ["pad-tap"] }));
    if (padTap) s = runnerInstall(s, "pad-tap-1");
    return downTo(s, "corp", clicks);
  }
  const PAD_TAP = [
    ["takes", "Gain 1¢", 1],
    ["turns down", "Decline", 0],
  ] as const;

  it.each(PAD_TAP)(
    "Hedge Fund on the Corp's last click, and the Runner %s PAD Tap's credit: the window opens, then the Runner's turn begins (CR 5.6.2, 9.2.4)",
    (_, label, gained) => {
      const before = hedgeFund(1);
      const after = answer(play(before, "hedge-fund-1"), label);
      expectStateDelta(before, after, { "corp.credits": 4 }); // Pay 5, gain 9.
      expect(after.runner.credits - before.runner.credits).toBe(gained);
      expectTurnEnds(after, "corp");
    },
  );

  it.each(PAD_TAP)(
    "Hedge Fund with a click left over, and the Runner %s PAD Tap's credit: the window opens before the Corp's next action (CR 5.6.2a, 5.6.2c)",
    (_, label, gained) => {
      const before = hedgeFund(2);
      const after = answer(play(before, "hedge-fund-1"), label);
      expect(after.runner.credits - before.runner.credits).toBe(gained);
      expectWindowAfterAction(after, "corp");
      const next = act(after, { type: "pass_window" });
      expect(moves(next)).toContain("basic_gain_credit");
      expect([next.activeSide, next.corp.clicks]).toEqual(["corp", 1]);
    },
  );

  it("control: Hedge Fund on the last click without PAD Tap: the window opens, then the Runner's turn begins (CR 5.6.2, 9.2.4)", () => {
    expectTurnEnds(play(hedgeFund(1, false), "hedge-fund-1"), "corp");
  });

  it("control: Hedge Fund with a click left over without PAD Tap: the window opens before the Corp's next action (CR 5.6.2a, 5.6.2c)", () => {
    const after = play(hedgeFund(2, false), "hedge-fund-1");
    expectWindowAfterAction(after, "corp");
    const next = act(after, { type: "pass_window" });
    expect([next.activeSide, next.corp.clicks]).toEqual(["corp", 1]);
  });

  it("Neural EMP on the Corp's last click, and the Corp picks the card it trashes with Chronos Protocol: the window opens, then the Runner's turn begins (CR 5.6.2, 9.2.4)", () => {
    let s = game({
      corpIdentity: CHRONOS,
      hq: ["neural-emp"],
      grip: ["sure-gamble", "diesel", "corroder"],
    });
    // Neural EMP needs a run in the Runner's last turn.
    s = act(endTurn(s), { type: "basic_run", serverId: "archives" });
    const before = downTo(s.run ? passRun(s) : s, "corp", 1);
    const after = answer(play(before, "neural-emp-1"), "Trash Diesel");
    expect(after.runner.discardPile).toEqual(["diesel-1"]);
    expect(after.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expectTurnEnds(after, "corp");
  });

  it("Bad Times on the Corp's last click, and the Runner picks which of 3 programs to trash for a memory limit of 2: the window opens, then the Runner's turn begins (CR 10.3.1e, 5.6.2, 9.2.4)", () => {
    const programs = ["corroder-1", "gordian-blade-1", "ninja-1"];
    let s = endTurn(
      game({ hq: ["bad-times"], grip: ["corroder", "gordian-blade", "ninja"] }),
    );
    s.runner.credits = 10; // The three programs cost 2, 4 and 4.
    for (const id of programs) s = runnerInstall(s, id);
    s.runner.tags = 1; // Bad Times needs a tagged Runner.
    s = play(downTo(s, "corp", 1), "bad-times-1");
    s = answer(s, "Trash Ninja");
    expect(s.runner.discardPile).toEqual(["ninja-1"]);
    expect(s.runner.installed).toEqual(["corroder-1", "gordian-blade-1"]);
    expectTurnEnds(s, "corp");
  });

  // The engine never makes this offer when a tag is avoided (area 15d).
  it.skip.each([
    ["draws", "Draw 1 card", 1],
    ["does not draw", "Decline", 0],
  ] as const)(
    "Bigger Picture on the Corp's last click, the Runner avoids its tag with Decoy and the Corp %s for Net Analytics (filed, area 15): the window opens, then the Runner's turn begins (CR 9.9.5, 5.6.2, 9.2.4)",
    (_, label, drawn) => {
      let s = game({
        hq: ["net-analytics", "bigger-picture"],
        grip: ["decoy"],
      });
      s = rez(corpInstall(s, "net-analytics-1", "new"), "net-analytics-1");
      s = runnerInstall(endTurn(s), "decoy-1");
      s.runner.tags = 1; // Bigger Picture needs a tagged Runner.
      s = play(downTo(s, "corp", 1), "bigger-picture-1");
      s = answer(s, "Give the Runner 1 tag");
      const before = s;
      s = act(s, {
        type: "use_paid_ability",
        cardId: "decoy-1",
        abilityId: "decoy-prevent-tag",
      });
      expect(s.runner.discardPile).toEqual(["decoy-1"]);
      expect(s.runner.tags).toBe(1);
      expect(asked(s), "Net Analytics asks the Corp").toContain(label);
      s = answer(s, label);
      expect(s.corp.hand.length - before.corp.hand.length).toBe(drawn);
      expectTurnEnds(s, "corp");
    },
  );

  /** Bigger Picture's tag on the Corp's last click, Decoy installed or not. */
  function biggerPicture(decoy: boolean): GameState {
    let s = endTurn(game({ hq: ["bigger-picture"], grip: ["decoy"] }));
    if (decoy) s = runnerInstall(s, "decoy-1");
    s.runner.tags = 1; // Bigger Picture needs a tagged Runner.
    s = play(downTo(s, "corp", 1), "bigger-picture-1");
    return answer(s, "Give the Runner 1 tag");
  }

  it("Bigger Picture on the Corp's last click gives 1 tag and the Runner does not use Decoy: the window opens, then the Runner's turn begins (CR 5.6.2, 9.2.4)", () => {
    const s = act(biggerPicture(true), { type: "accept_tags" });
    expect(s.runner.tags).toBe(2);
    expect(s.runner.installed).toEqual(["decoy-1"]);
    expectTurnEnds(s, "corp");
  });

  it("Bigger Picture on the Corp's last click gives 1 tag and the Runner avoids it with Decoy: the window opens, then the Runner's turn begins (CR 9.9.5, 5.6.2, 9.2.4)", () => {
    const s = act(biggerPicture(true), {
      type: "use_paid_ability",
      cardId: "decoy-1",
      abilityId: "decoy-prevent-tag",
    });
    expect(s.runner.tags).toBe(1);
    expect(s.runner.discardPile).toEqual(["decoy-1"]);
    expectTurnEnds(s, "corp");
  });

  it("control: Bigger Picture on the Corp's last click gives 1 tag and the Runner has no Decoy: the window opens, then the Runner's turn begins (CR 5.6.2, 9.2.4)", () => {
    const s = biggerPicture(false);
    expect(s.runner.tags).toBe(2);
    expectTurnEnds(s, "corp");
  });

  /** Mindscaping's net damage on the Corp's last click, to a Runner with 2 tags. */
  function mindscaping(filter: boolean) {
    let s = game({
      hq: ["mindscaping"],
      grip: ["feedback-filter", "diesel", "diesel", "diesel"],
    });
    s = endTurn(s);
    if (filter) s = runnerInstall(s, "feedback-filter-1");
    s.runner.tags = 2; // X, the net damage.
    const before = downTo(s, "corp", 1);
    s = play(before, "mindscaping-1");
    return { before, s: answer(s, "Do X net damage (X = tags, max 3)") };
  }

  it("Mindscaping on the Corp's last click does 2 net damage and the Runner does not use Feedback Filter: the window opens, then the Runner's turn begins (CR 10.4.2a, 5.6.2, 9.2.4)", () => {
    const { before, s } = mindscaping(true);
    const after = act(s, { type: "accept_damage" });
    expectStateDelta(before, after, { "runner.hand.length": -2 });
    expect(after.runner.installed).toEqual(["feedback-filter-1"]);
    expect(after.runner.credits).toBe(before.runner.credits);
    expectTurnEnds(after, "corp");
  });

  it("control: Mindscaping on the Corp's last click does 2 net damage and the Runner has no Feedback Filter installed: the window opens, then the Runner's turn begins (CR 10.4.2a, 5.6.2, 9.2.4)", () => {
    const { before, s } = mindscaping(false);
    expectStateDelta(before, s, { "runner.hand.length": -2 });
    expectTurnEnds(s, "corp");
  });

  /** Hypoxia played on the Corp's last click against Esâ Afontov, who is asked. */
  function hypoxia() {
    const s = game({
      hq: ["hypoxia", "ice-wall", "ice-wall"],
      grip: ["diesel", "diesel", "diesel"],
      runnerIdentity: ESA,
    });
    s.runner.tags = 1; // Hypoxia needs a tagged Runner.
    const before = downTo(s, "corp", 1);
    return { before, s: play(before, "hypoxia-1") };
  }

  /** Hypoxia finishes: it leaves the game, and the Runner's next turn has 3 clicks. */
  function expectHypoxiaFinishes(s: GameState): void {
    const next = expectTurnEnds(s, "corp", 3);
    expect(next.cards["hypoxia-1"]!.zone).toBe("removed-from-game");
  }

  it.each([
    ["2 cards from HQ", 2],
    ["none from HQ and 2 from R&D", 0],
  ] as const)(
    "Hypoxia on the Corp's last click, Esâ Afontov draws and sabotages 2, and the Corp trashes %s: Hypoxia finishes, the window opens, then the Runner's turn begins (CR 10.12.2, 5.6.2, 9.2.4)",
    (_, fromHq) => {
      const { before, s: played } = hypoxia();
      let s = answer(played, "Draw 1 and sabotage 2");
      const hq = ["ice-wall-1", "ice-wall-2"];
      if (fromHq) {
        for (const id of hq) {
          s = act(s, { type: "choose_option", optionId: `sabotage-hq:${id}` });
        }
      } else {
        s = act(s, { type: "resolve_sabotage", hqCardIds: [] });
      }
      const trashed = fromHq ? hq : before.corp.deck.slice(0, 2);
      expect(s.corp.discardPile).toEqual(expect.arrayContaining(trashed));
      expect(s.corp.deck).toHaveLength(before.corp.deck.length - (2 - fromHq));
      // 1 core damage, then 1 card drawn.
      expect(s.runner.discardPile).toHaveLength(1);
      expect(s.runner.hand).toHaveLength(before.runner.hand.length);
      expectHypoxiaFinishes(s);
    },
  );

  it("control: Hypoxia on the Corp's last click, and Esâ Afontov does not draw or sabotage: Hypoxia finishes, the window opens, then the Runner's turn begins (CR 5.6.2, 9.2.4)", () => {
    const { before, s: played } = hypoxia();
    const s = answer(played, "Decline");
    expect(s.corp.deck).toEqual(before.corp.deck);
    expectHypoxiaFinishes(s);
  });
});

describe("an offer answered during the Runner's action: the action finishes and the window after it opens (CR 5.7.1, 9.2.4)", () => {
  /** Sure Gamble played on the Runner's last click, Comet installed or not. */
  function sureGamble(comet: boolean) {
    let s = endTurn(game({ grip: ["comet", "sure-gamble", "diesel"] }));
    s.runner.credits = 10; // Comet and Sure Gamble cost 9.
    if (comet) s = runnerInstall(s, "comet-1");
    const before = downTo(s, "runner", 1);
    return { before, s: play(before, "sure-gamble-1") };
  }

  it("Sure Gamble on the Runner's last click, and they turn down Comet's second event: the window opens, then the Corp's turn begins (CR 5.7.1, 9.2.4)", () => {
    const { before, s } = sureGamble(true);
    const after = answer(s, "Decline");
    expect(moves(after), "a player may act").not.toEqual([]);
    expectStateDelta(before, after, { "runner.credits": 4 }); // Pay 5, gain 9.
    expect(after.runner.discardPile).toEqual(["sure-gamble-1"]);
    expect(after.runner.hand).toContain("diesel-1");
    expectTurnEnds(after, "runner");
  });

  it("control: Sure Gamble on the Runner's last click without Comet: the window opens, then the Corp's turn begins (CR 5.7.1, 9.2.4)", () => {
    expectTurnEnds(sureGamble(false).s, "runner");
  });

  const NET_ANALYTICS = [
    ["draws", "Draw 1 card", 1],
    ["does not draw", "Decline", 0],
  ] as const;

  /** Net Analytics rezzed, and the Runner's turn with 2 tags to remove. */
  function netAnalytics(clicks: number): GameState {
    let s = game({
      hq: ["net-analytics"],
      grip: ["lawyer-up"],
      stack: Array<string>(6).fill("diesel"),
    });
    s = corpInstall(s, "net-analytics-1", "new");
    s = endTurn(rez(s, "net-analytics-1"));
    s.runner.tags = 2;
    return downTo(s, "runner", clicks);
  }

  it.each(NET_ANALYTICS)(
    "Lawyer Up on the Runner's last 2 clicks removes 2 tags, and the Corp %s for Net Analytics: the window opens, then the Corp's turn begins (CR 5.7.1, 9.2.4)",
    (_, label, drawn) => {
      const before = netAnalytics(2);
      const removed = answer(play(before, "lawyer-up-1"), "Remove 2 tag(s)");
      const s = answer(removed, label);
      expect(s.runner.tags).toBe(0);
      expect(s.corp.hand.length - before.corp.hand.length).toBe(drawn);
      expectTurnEnds(s, "runner");
    },
  );

  it.each(NET_ANALYTICS)(
    "control: the Runner's last click is the basic action to remove a tag, and the Corp %s for Net Analytics: the window opens, then the Corp's turn begins (CR 5.7.1, 9.2.4)",
    (_, label, drawn) => {
      const before = netAnalytics(1);
      const s = answer(act(before, { type: "basic_remove_tag" }), label);
      expect(s.runner.tags).toBe(1);
      expect(s.corp.hand.length - before.corp.hand.length).toBe(drawn);
      expectTurnEnds(s, "runner");
    },
  );

  const CITIZEN = [
    ["gives", "Give the Runner 1 tag", 1],
    ["does not give", "Decline", 0],
  ] as const;

  /** The Runner's last click, Better Citizen Program scored or not. */
  function betterCitizen(scored: boolean, inGrip: string): GameState {
    let s = game({
      hq: ["better-citizen-program"],
      grip: [inGrip],
      stack: ["sure-gamble"],
    });
    if (scored) s = installAndScore(s, "better-citizen-program-1");
    return downTo(endTurn(s), "runner", 1);
  }

  /** Carpe Diem resolves: 4 credits, no run on the mark, and the turn ends. */
  function expectCarpeDiemResolves(before: GameState, s: GameState): void {
    expect(moves(s), "a player may act").not.toEqual([]);
    expect(asked(s)).toContain("Make a run on the mark");
    s = answer(s, "Decline");
    expectStateDelta(before, s, { "runner.credits": 3 }); // Pay 1, gain 4.
    expect(s.runner.discardPile).toEqual(["carpe-diem-1"]);
    expectTurnEnds(s, "runner");
  }

  it.each(CITIZEN)(
    "Carpe Diem on the Runner's last click, and the Corp %s Better Citizen Program's tag: the event resolves, the window opens, then the Corp's turn begins (CR 8.6.7, 5.7.1, 9.2.4)",
    (_, label, tags) => {
      const before = betterCitizen(true, "carpe-diem");
      const s = answer(play(before, "carpe-diem-1"), label);
      expect(s.runner.tags).toBe(tags);
      expectCarpeDiemResolves(before, s);
    },
  );

  it("control: Carpe Diem on the Runner's last click without Better Citizen Program: the event resolves, the window opens, then the Corp's turn begins (CR 8.6.7, 5.7.1, 9.2.4)", () => {
    const before = betterCitizen(false, "carpe-diem");
    expectCarpeDiemResolves(before, play(before, "carpe-diem-1"));
  });

  const concerto = (s: GameState): GameState =>
    act(s, {
      type: "play_event",
      cardId: "concerto-1",
      serverId: "archives",
    });

  /** Concerto resolves: the revealed card, the run, and the turn ends. */
  function expectConcertoResolves(s: GameState): void {
    expect(moves(s), "a player may act").not.toEqual([]);
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.run?.attackedServerId).toBe("archives");
    s = passRun(s);
    expect(s.runner.discardPile).toEqual(["concerto-1"]);
    expectTurnEnds(s, "runner");
  }

  it.each(CITIZEN)(
    "Concerto on the Runner's last click, and the Corp %s Better Citizen Program's tag: the run happens, the window opens, then the Corp's turn begins (CR 8.6.7, 5.7.1, 9.2.4)",
    (_, label, tags) => {
      const s = answer(concerto(betterCitizen(true, "concerto")), label);
      expect(s.runner.tags).toBe(tags);
      expectConcertoResolves(s);
    },
  );

  it("control: Concerto on the Runner's last click without Better Citizen Program: the run happens, the window opens, then the Corp's turn begins (CR 8.6.7, 5.7.1, 9.2.4)", () => {
    expectConcertoResolves(concerto(betterCitizen(false, "concerto")));
  });

  it.each(CITIZEN)(
    "control: Corroder is installed on the Runner's last click, and the Corp %s Better Citizen Program's tag: the window opens, then the Corp's turn begins (CR 5.7.1, 9.2.4)",
    (_, label, tags) => {
      const s = runnerInstall(betterCitizen(true, "corroder"), "corroder-1");
      const after = answer(s, label);
      expect(after.runner.tags).toBe(tags);
      expect(after.runner.installed).toEqual(["corroder-1"]);
      expectTurnEnds(after, "runner");
    },
  );

  /** Running Hot played on the last click by Esâ Afontov, who is asked. */
  function runningHot(): GameState {
    const s = game({
      grip: ["running-hot", "diesel", "diesel", "diesel"],
      runnerIdentity: ESA,
    });
    return play(downTo(endTurn(s), "runner", 1), "running-hot-1");
  }

  /** Running Hot resolves: 3 clicks, the window, then the next action. */
  function expectRunningHotResolves(s: GameState): void {
    expectWindowAfterAction(s, "runner");
    expect(s.runner.clicks).toBe(3);
    const next = act(s, { type: "pass_window" });
    expect(next.activeSide).toBe("runner");
    expect(moves(next)).toContain("basic_gain_credit");
  }

  it("Running Hot on the Runner's last click, and Esâ Afontov draws and sabotages 2 for its core damage: the Runner still gains 3 clicks and the window opens before their next action (CR 10.3.4, 8.6.7, 5.7.1)", () => {
    const played = runningHot();
    let s = answer(played, "Draw 1 and sabotage 2");
    s = act(s, { type: "resolve_sabotage", hqCardIds: [] });
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(played.corp.deck.slice(0, 2)),
    );
    expect(s.runner.hand).toHaveLength(played.runner.hand.length + 1);
    expectRunningHotResolves(s);
  });

  it("control: Running Hot on the Runner's last click, and Esâ Afontov does not draw or sabotage: the Runner gains 3 clicks and the window opens before their next action (CR 10.3.4, 8.6.7, 5.7.1)", () => {
    expectRunningHotResolves(answer(runningHot(), "Decline"));
  });

  /** Infiltration exposes Psychic Field: both players bid 0 or 1 credit. */
  function exposePsychicField(clicks: number, runner: number, corp: number) {
    let s = game({
      hq: ["psychic-field"],
      grip: ["infiltration", "sure-gamble", "diesel"],
    });
    s = endTurn(corpInstall(s, "psychic-field-1", "new"));
    s = play(downTo(s, "runner", clicks), "infiltration-1");
    s = answer(s, "Expose 1 card");
    s = answer(s, "Decline to rez");
    expect(s.psi, "the psi game is on").toBeTruthy();
    expect(s.runner.hand).toHaveLength(3);
    s = act(s, { type: "psi_runner_bid", amount: runner });
    return act(s, { type: "psi_corp_bid", amount: corp });
  }

  /** The two bids, and how many cards the Runner has left after them. */
  const BIDS = [
    ["bid the same: no damage", 0, 0, 3],
    ["bid different amounts: 3 net damage", 0, 1, 0],
  ] as const;

  it.each(BIDS)(
    "Infiltration on the Runner's last click exposes Psychic Field, and the players %s: the window opens, then the Corp's turn begins (CR 10.14.5, 5.7.1, 9.2.4)",
    (_, runner, corp, left) => {
      const s = exposePsychicField(1, runner, corp);
      expect(s.runner.hand).toHaveLength(left);
      expectTurnEnds(s, "runner");
    },
  );

  it.each(BIDS)(
    "Infiltration with a click left over exposes Psychic Field, and the players %s: the window opens before the Runner's next action (CR 10.14.5, 5.7.1)",
    (_, runner, corp, left) => {
      const s = exposePsychicField(2, runner, corp);
      expect(s.runner.hand).toHaveLength(left);
      expectWindowAfterAction(s, "runner");
      const next = toRunnerAction(s);
      expect(next.turnNumber).toBe(s.turnNumber);
      expect(next.runner.clicks).toBe(1);
      expect(moves(next)).toContain("basic_gain_credit");
    },
  );

  it("Dirty Laundry on the Runner's last click, and Snowflake's bids differ: the run ends, Dirty Laundry is trashed, and the Corp's turn begins (CR 8.6.7g, 10.14.5, 9.2.4)", () => {
    let s = game({ hq: ["snowflake"], grip: ["dirty-laundry"] });
    s = endTurn(corpInstall(s, "snowflake-1", { ice: "hq" }));
    s = downTo(s, "runner", 1);
    s = act(s, {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: "hq",
    });
    s = walk(s, (x) => x.psi != null, { rez: ["snowflake-1"] });
    s = act(s, { type: "psi_runner_bid", amount: 0 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    expect(s.run).toBeNull();
    expect(s.runner.discardPile).toEqual(["dirty-laundry-1"]);
    expectTurnEnds(s, "runner");
  });
});

describe("an answer during a run: what it opened is settled first, and the run goes on once (CR 9.2.9, 6.9.3c, 7.3.4)", () => {
  it("Ichi 1.0's first subroutine trashes Corroder: Sacrificial Construct's interrupt window opens, and the second subroutine asks only after it is passed (CR 9.2.9, 6.9.3c)", () => {
    let s = game({
      hq: ["ichi-1-0"],
      grip: ["corroder", "mimic", "marjanah", "sacrificial-construct"],
    });
    s.corp.credits = 20;
    s.runner.credits = 20;
    s = endTurn(corpInstall(s, "ichi-1-0-1", { ice: "rd" }));
    const rig = ["corroder-1", "mimic-1", "marjanah-1"];
    for (const id of [...rig, "sacrificial-construct-1"]) {
      s = runnerInstall(toRunnerAction(s), id);
    }
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => x.pendingTrashProgram != null, { rez: ["ichi-1-0-1"] });

    s = act(s, { type: "choose_trash_program", cardId: "corroder-1" });
    expect(moves(s)).toEqual(
      expect.arrayContaining(["accept_installed_trash", "use_paid_ability"]),
    );
    expect(s.runner.discardPile).toEqual([]);
    expect(s.pendingTrashProgram, "the next subroutine waits").toBeNull();

    s = takeListed(s, { type: "accept_installed_trash" }).state;
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    expect(moves(s), "the second subroutine asks").toEqual([
      "choose_trash_program",
    ]);
  });

  it("Akiko Nisei's bids match and the first card accessed is Snare!: after the Corp's answer the Runner accesses 1 more card, and the breach does not begin again (CR 7.3.4, 10.14.5)", () => {
    let s = game({
      runnerIdentity: "akiko-nisei-head-case",
      rd: ["ice-wall", "snare", "snare", ...Array<string>(4).fill("ice-wall")],
      grip: Array<string>(5).fill("sure-gamble"),
    });
    s.corp.credits = 20;
    s = act(toRunnerAction(endTurn(s)), { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => x.psi != null);
    s = act(s, { type: "psi_runner_bid", amount: 0 });
    s = act(s, { type: "psi_corp_bid", amount: 0 });

    for (const id of ["snare-1", "snare-2"]) {
      s = takeListed(s, { type: "access_card", cardId: id }).state;
      s = answer(s, "Pay 4¢: tag + 3 net");
      expect(moves(s), "the access of Snare! goes on").toContain(
        "finish_access",
      );
      s = takeListed(s, { type: "trash_accessed", cardId: id }).state;
    }
    expect(s.run, "2 cards were accessed, so the run ends").toBeNull();
    expectWindowAfterAction(s, "runner");
  });
});
