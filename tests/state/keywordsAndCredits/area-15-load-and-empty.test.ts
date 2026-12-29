/**
 * Loaded cards that run out (CR 10.9), by the last counter leaving in each
 * way the cards print: taken as a turn begins, taken by an action, or spent to
 * pay a cost.
 *
 * - CR 10.9.1: "A card is empty when it is no longer hosting any counters of
 *   a type that were previously loaded onto it."
 * - CR 9.6.5a, 10.3.2: the ability becomes pending at the next checkpoint
 *   and resolves in the reaction window that opens then.
 * - CR 10.3.4, 10.3.5: a checkpoint follows a paid cost, before the effect
 *   the cost was paid for, and follows each finished instruction. The card is
 *   still installed until then.
 * - CR 1.16.1: a cost is paid "all at once".
 * - CR 10.9.1, 9.6.7: "empty" is a state, so "when it is empty" is a static
 *   condition. A card saved by Fall Guy ("Prevent a player from trashing
 *   another installed resource") is still empty, so its ability becomes
 *   pending again (CR 9.6.7b to 9.6.7d) and the card is trashed all the same.
 *   The CR does not say so outright; decided by Nathaniel on 2026-12-29, also
 *   for "when there are no credits left".
 *
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Both players' credits are set once, at the first action, since how they got
 * them is not what the tests are about. Written from the rules and the
 * printed text alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { suppressAbilities } from "../../../src/state/continuous/lingeringEffects.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { coversKind, expectStateDelta } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  payWith,
  play,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FALL_GUY = "fall-guy-1";
const GAIN: Action = { type: "basic_gain_credit" };

/** The Corp's first action, with exactly these cards in HQ and the grip. */
function start(
  hq: readonly string[],
  grip: readonly string[],
  identities: { corp?: string; runner?: string } = {},
): GameState {
  const s = newGame({
    // Neither default identity has an ability.
    corpIdentity: identities.corp ?? "the-syndicate-profit-over-principle",
    runnerIdentity: identities.runner ?? "the-catalyst-convention-breaker",
    // Enough to draw from, and nothing the Runner can steal or trash.
    rd: Array<string>(20).fill("hedge-fund"),
    stack: Array<string>(12).fill("sure-gamble"),
  });
  const deal = (zone: "corp:hq" | "runner:grip", defIds: readonly string[]) =>
    setZone(
      s,
      zone,
      defIds.map((d) => putCard(s, d, zone).id),
    );
  deal("corp:hq", hq);
  deal("runner:grip", grip);
  s.corp.credits = 40;
  s.runner.credits = 40;
  return s;
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const credits = (s: GameState, id: string) => s.cards[id]!.hostedCredits ?? 0;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const timesIn = (pile: readonly string[], id: string) =>
  pile.filter((x) => x === id).length;

const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

/** The listed uses of `cardId`'s own abilities. */
const usesOf = (s: GameState, cardId: string) =>
  legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

const install = (s: GameState, ...ids: string[]) =>
  ids.reduce(runnerInstall, s);

/**
 * `n` more turns of the same player begin, each played passively. The Corp
 * first plays a Hedge Fund it drew, so that HQ never goes over its maximum
 * size however long the asset lasts.
 */
const later = (s: GameState, side: "corp" | "runner", n: number) => {
  const next = side === "corp" ? toCorpAction : toRunnerAction;
  for (let i = 0; i < n; i++) {
    const drawn = s.corp.hand.find((id) => s.cards[id]!.defId === "hedge-fund");
    if (side === "corp" && drawn && s.corp.clicks > 0) s = play(s, drawn);
    s = next(endTurn(s));
  }
  return s;
};

const times = (n: number, s: GameState, f: (s: GameState) => GameState) => {
  for (let i = 0; i < n; i++) s = f(s);
  return s;
};

/** Play on passively, each click taking a credit, until `stop` holds. */
function onTo(s: GameState, stop: (s: GameState) => boolean): GameState {
  const atAction = (x: GameState) =>
    x.timingKey.endsWith(".takeAction") && !x.run && !x.pendingChoice;
  for (let i = 0; i < 12 && !stop(s); i++) {
    if (atAction(s)) s = step(s, GAIN);
    s = walk(s, (x) => stop(x) || atAction(x), {
      // A discard to hand size is not what the tests are about.
      answer: (x) =>
        x.timingKey.endsWith(".discard")
          ? x.pendingChoice?.options[0]?.id
          : undefined,
    });
  }
  if (!stop(s)) throw new Error(`onTo: not reached (at ${s.timingKey})`);
  return s;
}

const prevent = use(FALL_GUY, "fall-guy-prevent");
const letItGo: Action = { type: "accept_installed_trash" };
const lists = (s: GameState, action: Action) =>
  legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action));
const fallGuyOffered = (s: GameState) => lists(s, prevent);

describe("a Corp asset is emptied as the Corp's turn begins (CR 10.9.1, 10.3.5, 5.6.1d)", () => {
  interface Row {
    card: string;
    /** The Corp turns that begin with it rezzed until it is empty. */
    turns: number;
    gains: number;
    /** Cards drawn besides the mandatory draw. */
    draws?: number;
    /** Clicks gained besides the usual three. */
    clicks?: number;
    /** What the Corp answers when the emptied card asks. */
    answer?: string;
  }
  const rows: Row[] = [
    { card: "anthill-excavation-contract", turns: 2, gains: 4, draws: 1 },
    { card: "adonis-campaign", turns: 4, gains: 3 },
    { card: "eve-campaign", turns: 8, gains: 2 },
    { card: "marilyn-campaign", turns: 4, gains: 2, answer: "Archives" },
    { card: "nico-campaign", turns: 3, gains: 3, draws: 1 },
    { card: "otto-campaign", turns: 3, gains: 2, clicks: 2 },
    { card: "launch-campaign", turns: 3, gains: 2 },
    { card: "rex-campaign", turns: 3, gains: 5, answer: "5" },
  ];

  it.each(rows)(
    "$card is still installed the turn before, then pays $gains and is in Archives once by the Corp's action, with nothing more the turn after",
    ({ card, turns, gains, draws = 0, clicks = 0, answer }) => {
      const id = `${card}-1`;
      let s = corpInstall(start([card], []), id, "new");
      s = later(rez(s, id), "corp", turns - 1);
      expect(zone(s, id)).toMatch(/^server:.+:root$/);
      expect(credits(s, id) + power(s, id)).toBeGreaterThan(0);

      const before = toRunnerAction(s);
      const after = toCorpAction(
        answer ? takeOffer(toTurnBeginChoice(before, "corp"), answer) : before,
      );
      expectStateDelta(before, after, { "corp.credits": gains });
      expect(before.corp.deck.length - after.corp.deck.length).toBe(1 + draws);
      expect(after.corp.clicks).toBe(3 + clicks);
      expect(timesIn(after.corp.discardPile, id)).toBe(1);
      expect(zone(after, id)).toBe("corp:archives");

      const waiting = toRunnerAction(after);
      const next = toCorpAction(waiting);
      expect(next.corp.credits).toBe(waiting.corp.credits);
      expect(next.corp.clicks).toBe(3);
      expect(waiting.corp.deck.length - next.corp.deck.length).toBe(1);
    },
  );

  it("Anthill Excavation Contract's card is drawn before the contract is trashed, since both parts of the take are one instruction (CR 10.3.5)", () => {
    const id = "anthill-excavation-contract-1";
    let s = corpInstall(start(["anthill-excavation-contract"], []), id, "new");
    s = toRunnerAction(later(rez(s, id), "corp", 1));
    // The Runner's fourth click, whose passes carry the game on.
    while (s.runner.clicks > 1) s = act(s, GAIN);
    const after = onTo(act(s, GAIN), (x) => zone(x, id) === "corp:archives");
    expect(after.corp.credits).toBe(s.corp.credits + 4);
    // One card: the contract's. The mandatory draw comes later (CR 5.6.1e).
    expect(s.corp.deck.length - after.corp.deck.length).toBe(1);
  });

  it("Public Support goes to the Corp's score area worth 1 agenda point, not to Archives (CR 10.1.3)", () => {
    const id = "public-support-1";
    let s = corpInstall(start(["public-support"], []), id, "new");
    s = later(rez(s, id), "corp", 2);
    expect(power(s, id)).toBe(1);
    expect(getPublicView(s, "corp").self.scorePoints).toBe(0);
    const after = later(s, "corp", 1);
    expect(zone(after, id)).toBe("corp:score");
    expect(timesIn(after.corp.scoreArea, id)).toBe(1);
    expect(after.corp.discardPile).not.toContain(id);
    expect(getPublicView(after, "corp").self.scorePoints).toBe(1);
    // It is there once the turn after, too.
    const next = later(after, "corp", 1);
    expect(timesIn(next.corp.scoreArea, id)).toBe(1);
    expect(getPublicView(next, "corp").self.scorePoints).toBe(1);
  });

  it("Urban Renewal is trashed and does its 4 meat damage once", () => {
    const id = "urban-renewal-1";
    let s = corpInstall(
      start(["urban-renewal"], Array<string>(5).fill("sure-gamble")),
      id,
      "new",
    );
    s = later(rez(s, id), "corp", 2);
    const before = toRunnerAction(s);
    expect(before.runner.hand).toHaveLength(5);
    const after = toCorpAction(before);
    expect(zone(after, id)).toBe("corp:archives");
    expect(after.runner.hand).toHaveLength(1);
    expect(after.runner.discardPile).toHaveLength(4);
    expect(later(after, "corp", 1).runner.hand).toHaveLength(1);
  });

  it("Superdeep Borehole wins the Corp the game as its sixth bad publicity is taken, and not at the fifth (CR 10.9.1, 1.13.3)", () => {
    const id = "superdeep-borehole-1";
    let s = corpInstall(start(["superdeep-borehole"], []), id, "new");
    s = later(rez(s, id), "corp", 5);
    expect(s.done).toBe(false);
    expect(s.corp.badPublicity).toBe(5);
    expect(s.cards[id]!.badPublicityCounters).toBe(1);
    const won = onTo(toRunnerAction(s), (x) => x.done);
    expect(won.winner).toBe("corp");
    expect(won.corp.badPublicity).toBe(6);
  });

  it("Superdeep Borehole, emptied while The Black File says the Corp cannot win, wins only once The Black File is gone (CR 1.2.2, 9.6.7d)", () => {
    const id = "superdeep-borehole-1";
    let s = corpInstall(start(["superdeep-borehole"], []), id, "new");
    s = later(rez(s, id), "corp", 4);
    putCard(s, "the-black-file", "runner:installed", { id: "black-file" });
    s = later(s, "corp", 2);
    expect([s.done, s.corp.badPublicity]).toEqual([false, 6]);
    expect(power(s, "black-file")).toBe(2);
    // The Runner's next turn places its third counter and removes it.
    const won = onTo(s, (x) => x.done);
    expect(won.cards["black-file"]!.zone).toBe("removed-from-game");
    coversKind("end_game");
    expectStateDelta(s, won, { winner: { to: "corp" } });
    expect([won.winner, won.winReason]).toEqual(["corp", "corp_alternate"]);
  });

  it("Superdeep Borehole, emptied under The Black File and then without its abilities, does not win once The Black File is gone (CR 9.1.9a, 9.6.7a)", () => {
    const id = "superdeep-borehole-1";
    let s = corpInstall(start(["superdeep-borehole"], []), id, "new");
    s = later(rez(s, id), "corp", 4);
    putCard(s, "the-black-file", "runner:installed", { id: "black-file" });
    s = later(s, "corp", 2);
    expect([s.done, s.corp.badPublicity]).toEqual([false, 6]);
    suppressAbilities(s, id);
    s = later(s, "corp", 1);
    expect(zone(s, "black-file")).toBe("removed-from-game");
    expect(s.done).toBe(false);
    expect(zone(s, id)).toMatch(/^server:.+:root$/);
  });

  it("Nihilo Agent, emptied as the Corp's third discard phase ends, is trashed after that turn's tag and bad publicity, and gives no more", () => {
    const id = "nihilo-agent-1";
    let s = corpInstall(start(["nihilo-agent"], []), id, "new");
    s = later(rez(s, id), "corp", 2);
    expect(power(s, id)).toBe(1);
    // The turn began by removing the last turn's tag and bad publicity.
    expect([s.runner.tags, s.corp.badPublicity]).toEqual([0, 0]);
    const after = toRunnerAction(endTurn(s));
    expect(zone(after, id)).toBe("corp:archives");
    expect([after.runner.tags, after.corp.badPublicity]).toEqual([1, 1]);
    const next = toRunnerAction(endTurn(toCorpAction(after)));
    expect([next.runner.tags, next.corp.badPublicity]).toEqual([1, 1]);
  });
});

describe("a Corp asset is emptied by an action (CR 10.9.1, 10.3.4, 10.3.5)", () => {
  it.each([
    ["regolith-mining-license", "regolith-take", 5, 3],
    ["private-contracts", "private-contracts-take", 7, 2],
  ] as const)(
    "%s is trashed after its last take, which is paid in full",
    (card, ability, uses, gain) => {
      const id = `${card}-1`;
      let s = rez(corpInstall(start([card], []), id, "new"), id);
      const take = use(id, ability);
      for (let i = 1; i < uses; i++) {
        if (s.corp.clicks === 0) s = toCorpAction(endTurn(toRunnerAction(s)));
        s = act(s, take);
      }
      if (s.corp.clicks === 0) s = toCorpAction(endTurn(toRunnerAction(s)));
      expect(credits(s, id)).toBe(gain);
      const after = act(s, take);
      expectStateDelta(s, after, { "corp.credits": gain, "corp.clicks": -1 });
      expect(zone(after, id)).toBe("corp:archives");
      expect(timesIn(after.corp.discardPile, id)).toBe(1);
      expect(usesOf(after, id)).toEqual([]);
    },
  );

  it("Drudge Work's third counter pays for the reveal: Drudge Work is trashed, and the agenda still gives its points in credits and goes into R&D (CR 10.3.4, 9.1.4)", () => {
    const id = "drudge-work-1";
    const agendas = ["merger", "offworld-office", "hostile-takeover"];
    let s = corpInstall(start(["drudge-work", ...agendas], []), id, "new");
    s = rez(s, id);
    s = toCorpAction(endTurn(s));
    const reveal = use(id, "drudge-work-reveal");
    s = takeOffer(act(s, reveal), "Merger");
    s = takeOffer(act(s, reveal), "Offworld Office");
    expect(power(s, id)).toBe(1);
    let after = act(s, reveal);
    if (after.pendingChoice) after = takeOffer(after);
    // Hostile Takeover is worth 1 point.
    expectStateDelta(s, after, { "corp.credits": 1, "corp.clicks": -1 });
    expect(zone(after, "hostile-takeover-1")).toBe("corp:rd");
    expect(zone(after, id)).toBe("corp:archives");
    expect(timesIn(after.corp.discardPile, id)).toBe(1);
  });
});

/**
 * Penumbral Toolkit with 1 credit left, on the Runner's turn after it was
 * installed with Study Guide: three uses of "2[credit]: Place 1 power counter
 * on this program" in a run on Archives each took 1 credit from the Toolkit
 * and 1 from the pool. An Ice Wall ended that run.
 */
const TOOLKIT = "penumbral-toolkit-1";
const STUDY = "study-guide-1";
const studyUse = use(STUDY, "study-guide-power");

function toolkitAtOne(
  hq: readonly string[],
  others: readonly string[] = [],
  corpFirst: (s: GameState) => GameState = (s) => s,
): GameState {
  let s = start(
    ["ice-wall", ...hq],
    ["penumbral-toolkit", "study-guide", ...others],
  );
  s = corpInstall(s, "ice-wall-1", { ice: "archives" });
  s = toRunnerAction(corpFirst(s));
  s = install(s, TOOLKIT, STUDY, ...others.map((d) => `${d}-1`));
  s = toRunnerAction(endTurn(s));
  expect(credits(s, TOOLKIT)).toBe(4);
  s = startRun(s, "archives", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = times(3, s, (x) => payWith(act(x, studyUse), 1));
  s = toRunnerAction(walk(s, (x) => !x.run));
  expect(credits(s, TOOLKIT)).toBe(1);
  expect(power(s, STUDY)).toBe(3);
  return s;
}

const meetIceWall = (s: GameState) =>
  startRun(s, "archives", "encounter_ice", 0);

describe("Penumbral Toolkit's last credit pays part of a cost during a run (CR 1.16.1, 10.3.4, 10.9.1, 1.10.3c)", () => {
  it("1 from the Toolkit and 1 from the pool pay for Study Guide's ability: the counter is placed, the Toolkit is trashed, and the run goes on", () => {
    const s = meetIceWall(toolkitAtOne([]));
    const after = payWith(act(s, studyUse), 1);
    expectStateDelta(s, after, {
      "runner.credits": -1,
      [`cards.${STUDY}.powerCounters`]: 1,
      [`cards.${TOOLKIT}.zone`]: { to: "runner:heap" },
    });
    expect(after.runner.discardPile).toEqual([TOOLKIT]);
    expect(after.run?.phase).toBe("encounter_ice");
    // The next use is paid from the pool alone, with nothing to ask.
    const again = act(after, studyUse);
    expect(again.pendingChoice).toBeNull();
    expectStateDelta(after, again, { "runner.credits": -2 });
  });

  it("control: with both credits from the pool, the Toolkit stays installed with 1", () => {
    const s = meetIceWall(toolkitAtOne([]));
    const after = payWith(act(s, studyUse), 0);
    expectStateDelta(s, after, { "runner.credits": -2 });
    expect(power(after, STUDY)).toBe(4);
    expect(zone(after, TOOLKIT)).toBe("runner:installed");
    expect(credits(after, TOOLKIT)).toBe(1);
  });

  it("with an empty pool, 1 credit does not pay for an ability that costs 2: it is not offered and the Toolkit keeps its credit (CR 1.16.1)", () => {
    const s = meetIceWall(toolkitAtOne([]));
    s.runner.credits = 0; // How the pool was emptied is not the subject.
    expect(usesOf(s, STUDY)).toEqual([]);
    expect(credits(s, TOOLKIT)).toBe(1);
  });

  const ADONIS = "adonis-campaign-1";
  const trashAdonis: Action = { type: "trash_accessed", cardId: ADONIS };
  /** The Runner accesses Adonis Campaign (trash cost 3), installed in a remote. */
  const accessing = (others: readonly string[] = []) => {
    const s = toolkitAtOne(["adonis-campaign"], others, (x) =>
      corpInstall(x, ADONIS, "new"),
    );
    return runToAccess(s, serverOf(s, ADONIS), ADONIS);
  };

  it("1 from the Toolkit and 2 from the pool pay an accessed Adonis Campaign's trash cost: both cards are trashed, each once", () => {
    const s = accessing();
    const after = payWith(act(s, trashAdonis), 1);
    expectStateDelta(s, after, { "runner.credits": -2 });
    expect(after.corp.discardPile).toEqual([ADONIS]);
    expect(after.runner.discardPile).toEqual([TOOLKIT]);
  });

  it("1 from the Toolkit and 2 from Miss Bones pay the same trash cost: the pool is not touched and Miss Bones keeps 10", () => {
    const s = accessing(["miss-bones"]);
    let after = act(s, trashAdonis);
    // Each source outside the pool is asked in turn: all the Toolkit has, and
    // what is left from Miss Bones.
    while (after.pendingCost?.credits) {
      const from = after.pendingChoice!.options.map((o) => o.label).join();
      after = payWith(after, from.includes("Toolkit") ? 1 : 2);
    }
    expect(after.runner.credits).toBe(s.runner.credits);
    expect(credits(after, "miss-bones-1")).toBe(10);
    expect(zone(after, "miss-bones-1")).toBe("runner:installed");
    expect(after.corp.discardPile).toEqual([ADONIS]);
    expect(after.runner.discardPile).toEqual([TOOLKIT]);
  });

  it("1 from the Toolkit and 3 from the pool pay the additional cost to steal NAPD Contract: it is stolen", () => {
    const NAPD = "napd-contract-1";
    let s = toolkitAtOne(["napd-contract"], [], (x) =>
      corpInstall(x, NAPD, "new"),
    );
    s = runToAccess(s, serverOf(s, NAPD), NAPD);
    const after = payWith(act(s, { type: "steal_agenda", cardId: NAPD }), 1);
    expectStateDelta(s, after, { "runner.credits": -3 });
    expect(after.runner.scoreArea).toEqual([NAPD]);
    expect(after.runner.discardPile).toEqual([TOOLKIT]);
  });

  it("Fall Guy is offered before the effect paid for resolves; used, the Toolkit is still empty and is trashed all the same; the cost stays paid and the asset is trashed once (CR 10.3.4, 1.16.1a, 9.6.7a)", () => {
    const s = accessing(["fall-guy"]);
    const asked = payWith(act(s, trashAdonis), 1);
    expect(fallGuyOffered(asked)).toBe(true);
    expect(asked.runner.credits).toBe(s.runner.credits - 2);
    expect(asked.corp.discardPile).toEqual([]);
    const after = act(asked, prevent);
    expect(after.runner.credits).toBe(s.runner.credits - 2);
    expect(after.corp.discardPile).toEqual([ADONIS]);
    // Still empty, so trashed all the same (CR 9.6.7; decided 2026-12-29).
    expect(after.runner.discardPile).toEqual([FALL_GUY, TOOLKIT]);
  });
});

describe("Open Market is emptied by paying for a resource outside a run (CR 1.16.1, 10.3.4, 10.9.1)", () => {
  const MARKET = "open-market-1";
  const TEAM = "red-team-1"; // A job that costs 5 to install.
  const installTeam: Action = {
    type: "basic_install",
    cardId: TEAM,
    destination: { kind: "installed" },
  };
  /** Open Market has 4 credits left after two turn begins. */
  const atFour = () => {
    let s = toRunnerAction(start([], ["open-market", "red-team"]));
    s = later(install(s, MARKET), "runner", 2);
    expect(credits(s, MARKET)).toBe(4);
    return s;
  };

  it("4 from Open Market and 1 from the pool install Red Team, which arrives with its 12 credits; Open Market is trashed", () => {
    const s = atFour();
    const after = payWith(act(s, installTeam), 4);
    expectStateDelta(s, after, { "runner.credits": -1, "runner.clicks": -1 });
    expect(zone(after, TEAM)).toBe("runner:installed");
    expect(credits(after, TEAM)).toBe(12);
    expect(after.runner.discardPile).toEqual([MARKET]);
  });

  it("control: 3 from Open Market leave it installed with 1", () => {
    const s = atFour();
    const after = payWith(act(s, installTeam), 3);
    expectStateDelta(s, after, { "runner.credits": -2 });
    expect(zone(after, MARKET)).toBe("runner:installed");
    expect(credits(after, MARKET)).toBe(1);
  });
});

describe("Miss Bones is emptied by paying trash costs (CR 10.9.1, 10.3.4)", () => {
  const BONES = "miss-bones-1";
  const ASSETS = [
    "superdeep-borehole-1",
    "eve-campaign-1",
    "adonis-campaign-1",
  ];

  /**
   * Miss Bones paid Superdeep Borehole's 6 and Eve Campaign's 5, and has 1
   * left as the Runner accesses Adonis Campaign, whose trash cost is 3.
   */
  function oneLeft(others: readonly string[] = []): GameState {
    let s = start(
      ["superdeep-borehole", "eve-campaign", "adonis-campaign"],
      ["miss-bones", ...others],
    );
    for (const id of ASSETS) s = corpInstall(s, id, "new");
    s = install(toRunnerAction(s), BONES, ...others.map((d) => `${d}-1`));
    s = toRunnerAction(endTurn(s));
    for (const [id, cost] of [
      [ASSETS[0]!, 6],
      [ASSETS[1]!, 5],
    ] as const) {
      s = runToAccess(s, serverOf(s, id), id);
      s = payWith(act(s, { type: "trash_accessed", cardId: id }), cost);
      s = toRunnerAction(s);
    }
    expect(credits(s, BONES)).toBe(1);
    expect(s.runner.discardPile).toEqual([]);
    return runToAccess(s, serverOf(s, ASSETS[2]!), ASSETS[2]!);
  }
  const trashLast: Action = { type: "trash_accessed", cardId: ASSETS[2]! };

  it("her last credit and 2 from the pool trash Adonis Campaign, and she is trashed once", () => {
    const s = oneLeft();
    const after = payWith(act(s, trashLast), 1);
    expectStateDelta(s, after, { "runner.credits": -2 });
    expect(after.corp.discardPile).toEqual(ASSETS);
    expect(after.runner.discardPile).toEqual([BONES]);
  });

  it("control: 3 from the pool leave her installed with 1", () => {
    const s = oneLeft();
    const after = payWith(act(s, trashLast), 0);
    expectStateDelta(s, after, { "runner.credits": -3 });
    expect(after.corp.discardPile).toEqual(ASSETS);
    expect(zone(after, BONES)).toBe("runner:installed");
    expect(credits(after, BONES)).toBe(1);
  });

  // "When there are no credits left on Miss Bones" is met again after the
  // prevented trash (CR 9.6.7; decided 2026-12-29).
  it("with Fall Guy, the Runner is asked once the cost is paid; using him, the asset is trashed once, 2 credits were paid from the pool, and Miss Bones is trashed all the same (CR 1.16.1a, 9.6.7)", () => {
    const s = oneLeft(["fall-guy"]);
    const asked = payWith(act(s, trashLast), 1);
    expect(fallGuyOffered(asked)).toBe(true);
    expect(asked.corp.discardPile).toEqual(ASSETS.slice(0, 2));
    const after = toRunnerAction(act(asked, prevent));
    expectStateDelta(s, after, { "runner.credits": -2 });
    expect(after.corp.discardPile).toEqual(ASSETS);
    expect(after.runner.discardPile).toEqual([FALL_GUY, BONES]);
  });
});

/** A Runner resource, one step from empty with Fall Guy installed. */
interface Emptied {
  card: string;
  /** From the Runner's first action, up to the step before the last one. */
  ready: (s: GameState, id: string) => GameState;
  /** The step that takes the last counter. */
  last: (s: GameState, id: string) => GameState;
  gains: number;
  draws?: number;
}

/** On to the Runner's next turn beginning, up to the trash of the card. */
const nextTurnBegins = (s: GameState, id: string) =>
  onTo(
    s,
    (x) =>
      fallGuyOffered(x) ||
      zone(x, id) === "runner:heap" ||
      (x.turnNumber > s.turnNumber && x.timingKey === "runner.takeAction"),
  );

const takes = (ability: string, n: number) => (s: GameState, id: string) =>
  times(n, install(s, id), (x) => {
    if (x.runner.clicks === 0) x = toRunnerAction(endTurn(x));
    return act(x, use(id, ability));
  });

const EMPTIED: Emptied[] = [
  {
    card: "daily-casts",
    ready: (s, id) => toCorpAction(later(install(s, id), "runner", 3)),
    last: nextTurnBegins,
    gains: 2,
  },
  {
    card: "liberated-account",
    ready: takes("lib-account", 3),
    last: (s, id) => act(toAction(s), use(id, "lib-account")),
    gains: 4,
  },
  {
    card: "telework-contract",
    ready: (s, id) =>
      times(2, install(s, id), (x) =>
        later(act(x, use(id, "telework-take")), "runner", 1),
      ),
    last: (s, id) => act(s, use(id, "telework-take")),
    gains: 3,
  },
  {
    card: "earthrise-hotel",
    ready: (s, id) => toCorpAction(later(install(s, id), "runner", 2)),
    last: nextTurnBegins,
    gains: 0,
    draws: 2,
  },
  {
    card: "dr-nuka-vrolyck",
    ready: (s, id) => act(install(s, id), use(id, "nuka-draw")),
    last: (s, id) => act(s, use(id, "nuka-draw")),
    gains: 0,
    draws: 3,
  },
  {
    // "When it is empty, trash it and draw 1 card."
    card: "crowdfunding",
    ready: (s, id) => toCorpAction(later(install(s, id), "runner", 2)),
    last: nextTurnBegins,
    gains: 1,
    draws: 1,
  },
  {
    card: "red-team",
    ready: (s, id) =>
      endTurnToRunner(
        (["hq", "rd", "archives"] as const).reduce(
          (x, server) => toRunnerAction(redTeamRun(x, id, server)),
          later(install(s, id), "runner", 1),
        ),
      ),
    last: (s, id) =>
      walk(
        redTeamRun(s, id, "hq"),
        (x) => fallGuyOffered(x) || zone(x, id) === "runner:heap",
      ),
    gains: 3,
  },
];

const endTurnToRunner = (s: GameState) => toRunnerAction(endTurn(s));

/** Red Team's ability, up to the start of its run on `serverId`. */
function redTeamRun(s: GameState, id: string, serverId: ServerId): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: id,
    abilityId: "run-central",
    serverId,
  });
}

/** The Runner's action, this turn's if a click is left. */
function toAction(s: GameState): GameState {
  return s.runner.clicks === 0 ? toRunnerAction(endTurn(s)) : s;
}

describe("Fall Guy and a resource's last counter (CR 10.9.1, 9.6.7, 9.9.4d)", () => {
  function emptied({ card, ready, last }: Emptied) {
    const id = `${card}-1`;
    const s = toRunnerAction(start([], [card, "fall-guy"]));
    const before = ready(install(s, FALL_GUY), id);
    expect(credits(before, id) + power(before, id)).toBeGreaterThan(0);
    expect(zone(before, id)).toBe("runner:installed");
    return { id, before, asked: last(before, id) };
  }

  // The rules do not say outright whether an empty card saved this way is
  // trashed again. These tests take "empty" as a state (CR 10.9.1), so the
  // ability repeats at the next checkpoint while it is true (CR 9.6.7), like
  // Parasite's in the example of CR 9.6.7d. The other reading, that the card
  // stays, takes "becoming empty" as an event (CR 10.9.2, 9.6.6). The choice
  // between them is the maintainer's, and is open (slice 15d).
  it.each(EMPTIED)(
    "$card: Fall Guy is offered while the card is empty and installed; used, he is trashed, and the card is still empty, so its ability trashes it all the same (CR 9.6.7a, 10.3.5)",
    (row) => {
      const { id, before, asked } = emptied(row);
      expect(fallGuyOffered(asked)).toBe(true);
      expect(zone(asked, id)).toBe("runner:installed");
      expect(credits(asked, id) + power(asked, id)).toBe(0);

      const after = toRunnerAction(act(asked, prevent));
      expect(timesIn(after.runner.discardPile, FALL_GUY)).toBe(1);
      expect(timesIn(after.runner.discardPile, id)).toBe(1);
      expect(after.runner.credits - before.runner.credits).toBe(row.gains);
      // Crowdfunding's ability also draws a card each time it resolves.
      expect(before.runner.deck.length - after.runner.deck.length).toBe(
        (row.draws ?? 0) + (row.card === "crowdfunding" ? 1 : 0),
      );
    },
  );

  it.each(EMPTIED)(
    "$card: control: without using Fall Guy the card is trashed once and Fall Guy stays; the last counter gave $gains credits",
    (row) => {
      const { id, before, asked } = emptied(row);
      const after = act(asked, letItGo);
      expect(timesIn(after.runner.discardPile, id)).toBe(1);
      expect(zone(after, FALL_GUY)).toBe("runner:installed");
      expect(after.runner.credits - before.runner.credits).toBe(row.gains);
      expect(before.runner.deck.length - after.runner.deck.length).toBe(
        row.draws ?? 0,
      );
    },
  );
});

describe("a card saved by Fall Guy whose text says 'no credits left' (CR 1.10.4a, 10.3.5)", () => {
  // This older wording is met again while the card stays empty (CR 9.6.7;
  // decided 2026-12-29).
  it("Armitage Codebusting's sixth use gives its 2 credits and asks for Fall Guy; he is trashed once, no more credits come, and Armitage Codebusting is trashed all the same", () => {
    const id = "armitage-codebusting-1";
    let s = toRunnerAction(start([], ["armitage-codebusting", "fall-guy"]));
    s = takes("armitage-codebusting-take", 5)(install(s, FALL_GUY), id);
    s = toAction(s);
    const asked = act(s, use(id, "armitage-codebusting-take"));
    expectStateDelta(s, asked, { "runner.credits": 2, "runner.clicks": -1 });
    expect(fallGuyOffered(asked)).toBe(true);
    expect(zone(asked, id)).toBe("runner:installed");
    const after = toRunnerAction(act(asked, prevent));
    expect(after.runner.credits).toBe(asked.runner.credits);
    expect(after.runner.discardPile).toEqual([FALL_GUY, id]);
    expect(usesOf(after, id)).toEqual([]);
  });
});

describe("a card that was never loaded has not become empty (CR 10.9.1, 10.9.2, 9.6.6)", () => {
  it("Daily Casts, installed facedown by Apex and turned faceup by Assimilator, holds no credits and stays installed through the next turn's take", () => {
    const CASTS = "daily-casts-1";
    let s = start([], ["assimilator", "daily-casts"], {
      runner: "apex-invasive-predator",
    });
    // Apex may install a card facedown as this turn begins, too.
    s = declineOffer(toTurnBeginChoice(s, "runner"));
    s = install(toRunnerAction(s), "assimilator-1");
    s = takeOffer(toTurnBeginChoice(endTurn(s), "runner"));
    s = takeOffer(s, "Daily Casts");
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain(CASTS);
    s = act(s, use("assimilator-1", "assimilator-faceup"));
    if (s.pendingChoice) s = takeOffer(s);
    expect(s.cards[CASTS]!.faceup).not.toBe(false);
    expect(credits(s, CASTS)).toBe(0);
    expect(zone(s, CASTS)).toBe("runner:installed");

    const before = toCorpAction(endTurn(s));
    // The Runner orders Daily Casts and Apex's own ability (CR 9.2.8d).
    let next = toTurnBeginChoice(before, "runner");
    next = act(next, optionFor(next, "Daily Casts"));
    expect(zone(next, CASTS)).toBe("runner:installed");
    if (next.pendingChoice) next = declineOffer(next);
    next = toRunnerAction(next);
    expect(zone(next, CASTS)).toBe("runner:installed");
    expect(next.runner.credits).toBe(before.runner.credits);
    expect(next.runner.discardPile).toEqual([]);
  });
});

describe("a card that answers the trash of an emptied card does so once, after the whole take (CR 10.3.5, 9.6.5a)", () => {
  it("Gravedigger gets 1 virus counter when Launch Campaign is emptied, and none when it was only taken from", () => {
    const LAUNCH = "launch-campaign-1";
    const DIGGER = "gravedigger-1";
    const virus = (x: GameState) => x.cards[DIGGER]!.virusCounters ?? 0;
    let s = corpInstall(
      start(["launch-campaign"], ["gravedigger"]),
      LAUNCH,
      "new",
    );
    s = install(toRunnerAction(rez(s, LAUNCH)), DIGGER);
    s = toCorpAction(endTurn(s));
    s = later(s, "corp", 1);
    expect(credits(s, LAUNCH)).toBe(2);
    expect(virus(s)).toBe(0);
    const before = toRunnerAction(s);
    const after = toCorpAction(before);
    expect(zone(after, LAUNCH)).toBe("corp:archives");
    expect(after.corp.credits).toBe(before.corp.credits + 2);
    expect(virus(after)).toBe(1);
  });

  it("Wasteland gives 1 credit when Liberated Account's last 4 credits are taken, and none for a take that leaves some", () => {
    const ACCOUNT = "liberated-account-1";
    const take = use(ACCOUNT, "lib-account");
    let s = toRunnerAction(start([], ["wasteland", "liberated-account"]));
    s = later(install(s, "wasteland-1", ACCOUNT), "runner", 1);
    for (let i = 0; i < 3; i++) {
      const next = act(s, take);
      expectStateDelta(s, next, { "runner.credits": 4, "runner.clicks": -1 });
      s = next;
    }
    const after = act(s, take);
    expect(after.runner.credits).toBe(s.runner.credits + 4 + 1);
    expect(after.runner.discardPile).toEqual([ACCOUNT]);
  });

  it("NGA's third counter pays for the last sabotage: the Corp trashes 1 card, NGA is trashed, and District 99 may take its counter", () => {
    const NGA = "nga-1";
    const DISTRICT = "district-99-1";
    let s = toRunnerAction(start([], ["nga", "district-99"]));
    s = install(s, NGA, DISTRICT);
    /** A successful run on Archives, using NGA and each offer it leads to. */
    const nga = (x: GameState) => {
      const sabotaging = (y: GameState) =>
        legalActions(y).some((a) => a.type === "resolve_sabotage");
      const answer = (y: GameState) =>
        y.pendingChoice!.options.find((o) => !/^(decline|skip)/.test(o.id))?.id;
      x = act(x, { type: "basic_run", serverId: "archives" });
      x = walk(x, sabotaging, { answer });
      // From HQ if the Corp has a card there, otherwise from R&D.
      x = step(x, {
        type: "resolve_sabotage",
        hqCardIds: x.corp.hand.slice(0, 1),
      });
      return toRunnerAction(walk(x, (y) => !y.run, { answer }));
    };
    const cardsOf = (x: GameState) => x.corp.hand.length + x.corp.deck.length;
    for (const left of [2, 1]) {
      const next = nga(s);
      expect(power(next, NGA)).toBe(left);
      expect(cardsOf(s) - cardsOf(next)).toBe(1);
      expect(power(next, DISTRICT)).toBe(0);
      s = later(next, "runner", 1);
    }
    const after = nga(s);
    expect(cardsOf(s) - cardsOf(after)).toBe(1);
    expect(after.runner.discardPile).toEqual([NGA]);
    expect(power(after, DISTRICT)).toBe(1);
  });

  it("control: District 99 may take its counter when a program is trashed to pay for its own ability", () => {
    const SMC = "self-modifying-code-1";
    const DISTRICT = "district-99-1";
    let s = toRunnerAction(start([], ["self-modifying-code", "district-99"]));
    s = install(s, SMC, DISTRICT);
    s = takeOffer(act(s, use(SMC, "smc-search")), "District 99");
    expect(power(s, DISTRICT)).toBe(1);
  });
});
