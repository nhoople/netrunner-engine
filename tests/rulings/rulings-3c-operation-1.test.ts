/**
 * Official rulings on operations, TL-rulings-3c batch operation-1 (CR audit
 * tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. A pool of
 * credits, tags or bad publicity is set directly only where how it got there
 * is not what the test is about, and a comment says so.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { walk } from "../helpers/walk.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  atCorpAction,
  drive,
  optionIds,
  paidAbility,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** A Corp identity whose one ability (bioroid strength) touches nothing here. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Hedge Funds under the dealt cards, so no run on R&D finds an agenda and the Corp does not deck out. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

function game(cards: Deal = {}): GameState {
  return newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
}

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** Whether the Corp may play the operation `cardId` with the basic action now. */
function playable(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "play_operation" && a.cardId === cardId,
  );
}

/** Use the one paid ability `cardId` offers now. */
function use(s: GameState, cardId: string): GameState {
  const ability = paidAbility(s, cardId);
  if (!ability) throw new Error(`no ability of ${cardId} at ${s.timingKey}`);
  return act(s, ability);
}

const zone = (s: GameState, cardId: string) => s.cards[cardId]!.zone;
const counters = (s: GameState, cardId: string) =>
  s.cards[cardId]!.advancementCounters ?? 0;

/** The card names (definition ids) of `ids`. */
const names = (s: GameState, ids: readonly string[]) =>
  ids.map((id) => s.cards[id]!.defId ?? "?");

const REMOTE_ROOT = /^server:remote-\d+:root$/;

/** The Corp installs each agenda, the Runner steals them all; back at the Corp's action. */
function installAndLose(s: GameState, ...agendas: string[]): GameState {
  for (const id of agendas) s = corpInstall(s, id, "new");
  s = toRunnerAction(s);
  for (const id of agendas) {
    s = passRun(startRun(s, serverOf(s, id), "breach", null));
    expect(s.runner.scoreArea).toContain(id);
  }
  return toCorpAction(s);
}

const runnerScore = (s: GameState) =>
  getPublicView(s, "runner").self.scorePoints;

/**
 * From the Corp's or the Runner's turn, play on to the Corp's next first
 * action, each click left taking a credit. The engine may stop as the Corp's
 * turn begins with only "continue". Cards in `rezzed` are rezzed at the first
 * window of the Corp's new turn.
 */
function nextCorpTurn(s: GameState, rezzed: string[] = []): GameState {
  s = toRunnerAction(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  const answer = () => "continue";
  s = walk(s, (x) => x.activeSide === "corp", { answer });
  return walk(s, atCorpAction, { answer, rez: rezzed });
}

// ---------------------------------------------------------------------------
// Mindscaping
// ---------------------------------------------------------------------------

describe("Mindscaping (CR 9.12.6b, 1.1.3)", () => {
  /** Mindscaping played with `tags` tags, its damage mode chosen; the grip dealt `grip`. */
  function mindscape(tags: number, grip: string[]) {
    const s = game({ hq: ["mindscaping"], grip });
    s.runner.tags = tags; // how they came is not what the tests are about
    const before = snapshot(s);
    let after = play(s, "mindscaping-1");
    expect(after.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(after))).toEqual(
      anyOrder(["gain-draw", "net-tags"]),
    );
    after = choose(after, "net-tags");
    // No smaller amount is offered.
    expect(after.pendingChoice).toBeNull();
    return { before, after };
  }

  it("Mindscaping: with no tags the Corp may play it and pick the damage mode, which does nothing (ruling 1; outdated, see docs/cr-removed-rules.md)", () => {
    const { before, after } = mindscape(0, ["sure-gamble", "diesel"]);
    expect(before.runner.hand).toHaveLength(3);
    expect(after.runner.hand).toEqual(before.runner.hand);
    expect(after.runner.discardPile).toEqual([]);
    expectStateDelta(before, after, { "corp.credits": -2, "corp.clicks": -1 });
    expect(after.corp.deck).toHaveLength(before.corp.deck.length);
    expect(zone(after, "mindscaping-1")).toBe("corp:archives");
  });

  it("Mindscaping: control, with 1 tag the damage mode does 1 net damage (rulings 1, 2)", () => {
    const { before, after } = mindscape(1, ["sure-gamble", "diesel"]);
    expect(after.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expect(after.runner.discardPile).toHaveLength(1);
  });

  it("Mindscaping: the damage is exactly the number of tags, and 3 when there are more, with no smaller amount to pick (ruling 2)", () => {
    const grip = ["sure-gamble", "diesel", "overclock", "corroder"];
    const two = mindscape(2, grip);
    expect(two.before.runner.hand).toHaveLength(5);
    expect(two.after.runner.hand).toHaveLength(3);
    expect(two.after.runner.discardPile).toHaveLength(2);
    const five = mindscape(5, grip);
    expect(five.after.runner.hand).toHaveLength(2);
    expect(five.after.runner.discardPile).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Mitosis
// ---------------------------------------------------------------------------

describe("Mitosis (CR 4.6.8f, 8.5.5, 9.11.4b, 9.1.2a)", () => {
  const A_TEIA = "a-teia-ip-recovery-1";
  const remotes = (s: GameState) =>
    Object.keys(s.servers).filter((id) => id.startsWith("remote-"));

  /** Mitosis has installed PAD Campaign in the first remote, and A Teia triggers. */
  function firstInstalled(): GameState {
    let s = game({
      corpIdentity: "a-teia-ip-recovery",
      hq: ["mitosis", "pad-campaign", "nico-campaign", "ice-wall"],
    });
    expect(remotes(s)).toEqual([]);
    s = play(s, "mitosis-1");
    s = choose(s, "choose-card:pad-campaign-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(zone(s, "pad-campaign-1")).toMatch(REMOTE_ROOT);
    // The identity, before the second card of Mitosis.
    expect(s.pendingChoice?.sourceId).toBe(A_TEIA);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toContain("choose-card:ice-wall-1");
    return s;
  }

  it("Mitosis: A Teia's install comes between its two installs and makes the second remote, so no third is made and the second card stays in HQ (ruling 4)", () => {
    let s = firstInstalled();
    s = choose(s, "choose-card:ice-wall-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(serverOf(s, "ice-wall-1")).not.toBe(serverOf(s, "pad-campaign-1"));
    expect(remotes(s)).toHaveLength(2);
    // There is nowhere to put the second card, so it is not offered.
    expect(s.pendingChoice?.sourceId).toBe("mitosis-1");
    expect(optionIds(s)).toEqual(["choose-cards-done"]);
    s = choose(s, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toContain("nico-campaign-1");
    expect(remotes(s)).toHaveLength(2);
    expect(counters(s, "pad-campaign-1")).toBe(2);
    expect(counters(s, "ice-wall-1")).toBe(0);
  });

  it("Mitosis: control, with A Teia's install declined the second card gets the second remote and both get 2 counters (ruling 4)", () => {
    let s = firstInstalled();
    s = choose(s, "choose-cards-done");
    expect(s.pendingChoice?.sourceId).toBe("mitosis-1");
    s = choose(s, "choose-card:nico-campaign-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(s.pendingChoice).toBeNull();
    expect(remotes(s)).toHaveLength(2);
    expect(zone(s, "nico-campaign-1")).toMatch(REMOTE_ROOT);
    expect(counters(s, "pad-campaign-1")).toBe(2);
    expect(counters(s, "nico-campaign-1")).toBe(2);
    expect(s.corp.hand).toContain("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Nonequivalent Exchange
// ---------------------------------------------------------------------------

describe("Nonequivalent Exchange (CR 9.1.6)", () => {
  it("Nonequivalent Exchange: the Corp either has both players gain 2 or neither, never only one (ruling 1)", () => {
    const start = game({ hq: ["nonequivalent-exchange"] });
    const before = snapshot(start);
    const s = play(start, "nonequivalent-exchange-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["both-gain-2", "decline"]),
    );
    const accepted = choose(s, "both-gain-2");
    expect(accepted.pendingChoice).toBeNull();
    // 2 paid, 5 and 2 gained.
    expectStateDelta(before, accepted, {
      "corp.clicks": -1,
      "corp.credits": 5,
      "runner.credits": 2,
    });
    const declined = choose(s, "decline");
    expect(declined.pendingChoice).toBeNull();
    expectStateDelta(before, declined, {
      "corp.clicks": -1,
      "corp.credits": 3,
    });
  });
});

// ---------------------------------------------------------------------------
// Oppo Research
// ---------------------------------------------------------------------------

describe("Oppo Research (CR 9.7.1, 9.3.6f, 1.17.1a)", () => {
  const OPPO = "oppo-research-1";

  /** The Runner stole `agendas` last turn; the Corp has 3 clicks and `credits`. */
  function stolen(agendas: string[], credits = 20, more: Deal = {}): GameState {
    let s = game({ ...more, hq: ["oppo-research", ...agendas] });
    s = installAndLose(s, ...agendas.map((a) => `${a}-1`));
    s.corp.credits = credits; // how the Corp got them is not what the tests are about
    expect(s.corp.clicks).toBe(3);
    expect(s.runner.tags).toBe(0);
    return s;
  }

  /** After Oppo Research: the discard phase comes with no more action to take. */
  function expectActionPhaseEnds(s: GameState): void {
    const hand = [...s.corp.hand];
    const credits = s.corp.credits;
    const seen = new Set<Action["type"]>();
    s = walk(s, (x) => x.timingKey === "corp.discard", {
      record: (x) => {
        for (const a of legalActions(x)) seen.add(a.type);
      },
    });
    expect(
      [...seen].filter((t) => t.startsWith("basic_") || t === "play_operation"),
    ).toEqual([]);
    expect(getPublicView(s, "runner").activeSide).toBe("corp");
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toEqual(hand);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(4);
  }

  it("Oppo Research: the Corp's action phase ends once all of it has resolved, whether or not the 5 credits are paid (ruling 1)", () => {
    // 3 points and 1 point.
    const s = stolen(["vulnerability-audit", "hostile-takeover"]);
    expect(runnerScore(s)).toBe(4);
    const played = play(s, OPPO);
    // The threat ability is still to come, so the tags are 2 so far.
    expect(played.runner.tags).toBe(2);
    expect(anyOrder(optionIds(played))).toEqual(anyOrder(["pay", "decline"]));

    const paid = choose(played, "pay");
    expect(paid.runner.tags).toBe(4);
    expect(paid.corp.credits).toBe(20 - 2 - 5);
    expectActionPhaseEnds(paid);

    const declined = choose(played, "decline");
    expect(declined.runner.tags).toBe(2);
    expect(declined.corp.credits).toBe(20 - 2);
    expectActionPhaseEnds(declined);
  });

  it("Oppo Research: control, below threat 3 no payment is offered, and the action phase still ends (ruling 1)", () => {
    let s = stolen(["hostile-takeover"]);
    expect(runnerScore(s)).toBe(1);
    s = play(s, OPPO);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.tags).toBe(2);
    expectActionPhaseEnds(s);
  });

  describe("with NBN: Reality Plus (CR 9.7.2d, 9.1.2a)", () => {
    /** Played with exactly 5 credits; the identity asks after the first 2 tags. */
    function realityPlus(): GameState {
      let s = stolen(["vulnerability-audit"], 5, {
        corpIdentity: "nbn-reality-plus",
      });
      s = play(s, OPPO);
      expect(s.pendingChoice?.sourceId).toBe("nbn-reality-plus-1");
      expect(s.runner.tags).toBe(2);
      expect(s.corp.credits).toBe(3);
      return s;
    }

    it.skip("Oppo Research: Reality Plus resolves between its two abilities, so the 2 credits it gives help pay the 5 (ruling 2; filed, area 11, CR 9.7.1: once Reality Plus has resolved, the threat ability is dropped and the Corp is never asked to pay)", () => {
      let s = choose(realityPlus(), "gain2");
      expect(s.corp.credits).toBe(5);
      expect(s.pendingChoice?.sourceId).toBe(OPPO);
      s = choose(s, "pay");
      expect(s.corp.credits).toBe(0);
      expect(s.runner.tags).toBe(4);
    });

    it("Oppo Research: control, when Reality Plus draws 2 cards instead, 3 credits cannot pay the 5 and the Runner keeps 2 tags (ruling 2)", () => {
      let s = realityPlus();
      const hand = s.corp.hand.length;
      s = choose(s, "draw2");
      expect(s.corp.hand).toHaveLength(hand + 2);
      expect(s.corp.credits).toBe(3);
      expect(optionIds(s)).not.toContain("pay");
      expect(
        applyAction(s, { type: "choose_option", optionId: "pay" }).ok,
      ).toBe(false);
      if (s.pendingChoice) s = choose(s, "decline");
      expect(s.runner.tags).toBe(2);
      expect(s.corp.credits).toBe(3);
    });
  });

  describe("with No One Home (CR 9.9.4, 9.7.2b)", () => {
    const NO_ONE_HOME = "no-one-home-1";

    /** No One Home is installed, `agenda` was stolen, and Oppo Research is played: its first 2 tags are imminent. */
    function firstTags(agenda: string): GameState {
      let s = game({ hq: ["oppo-research", agenda], grip: ["no-one-home"] });
      s = corpInstall(s, `${agenda}-1`, "new");
      s = runnerInstall(toRunnerAction(s), NO_ONE_HOME);
      s = passRun(startRun(s, serverOf(s, `${agenda}-1`), "breach", null));
      expect(s.runner.scoreArea).toEqual([`${agenda}-1`]);
      s = toCorpAction(s);
      s.corp.credits = 20; // enough to pay the 5; not what the tests are about
      s = play(s, OPPO);
      // The Runner is asked now, before the Corp is asked to pay.
      expect(s.pendingChoice).toBeNull();
      expect(s.runner.tags).toBe(0);
      expect(paidAbility(s, NO_ONE_HOME)).toBeDefined();
      return s;
    }

    /** The Runner uses No One Home and the trace fails: strength 0 against link 0. */
    function prevented(s: GameState): GameState {
      expect(getPublicView(s, "runner").self.link).toBe(0);
      s = use(s, NO_ONE_HOME);
      expect(zone(s, NO_ONE_HOME)).toBe("runner:heap");
      expect(s.pendingChoice?.sourceId).toBe(NO_ONE_HOME);
      return choose(s, optionIds(s)[0]!);
    }

    it("Oppo Research: No One Home can stop only the first 2 tags, and is offered before the Corp decides on the payment (ruling 3)", () => {
      // Case A: used on the first 2 tags.
      let s = prevented(firstTags("vulnerability-audit"));
      expect(s.runner.tags).toBe(0);
      expect(s.corp.credits).toBe(18);
      expect(anyOrder(optionIds(s))).toEqual(anyOrder(["pay", "decline"]));
      s = choose(s, "pay");
      expect(s.corp.credits).toBe(13);
      expect(s.runner.tags).toBe(2);

      // Case B: saved for the second 2 tags, it is not offered.
      s = act(firstTags("vulnerability-audit"), { type: "accept_tags" });
      expect(s.runner.tags).toBe(2);
      s = choose(s, "pay");
      expect(paidAbility(s, NO_ONE_HOME)).toBeUndefined();
      expect(s.runner.tags).toBe(4);
      expect(zone(s, NO_ONE_HOME)).toBe("runner:installed");
    });

    it("Oppo Research: control, below threat 3 No One Home leaves the Runner with no tags at all (ruling 3)", () => {
      const s = prevented(firstTags("hostile-takeover"));
      expect(s.pendingChoice).toBeNull();
      expect(s.runner.tags).toBe(0);
      expect(s.corp.credits).toBe(18);
    });
  });

  it("Oppo Research: at threat 3, paying the 5 credits gives 2 tags on top of the first 2, for 4 in all (ruling 4)", () => {
    let s = stolen(["vulnerability-audit"]);
    expect(runnerScore(s)).toBe(3);
    s = play(s, OPPO);
    s = choose(s, "pay");
    expect(s.runner.tags).toBe(4);
    expect(s.corp.credits).toBe(20 - 2 - 5);
  });

  it("Oppo Research: control, with the payment declined or below threat 3 the Runner has 2 tags (ruling 4)", () => {
    const declined = choose(
      play(stolen(["vulnerability-audit"]), OPPO),
      "decline",
    );
    expect(declined.runner.tags).toBe(2);
    expect(declined.corp.credits).toBe(18);
    const low = play(stolen(["hostile-takeover"]), OPPO);
    expect(low.pendingChoice).toBeNull();
    expect(low.runner.tags).toBe(2);
    expect(low.corp.credits).toBe(18);
  });
});

// ---------------------------------------------------------------------------
// Peer Review
// ---------------------------------------------------------------------------

describe("Peer Review (CR 9.11.3, 9.7.2d, 9.1.2a, 1.21.6, 9.7.1, 8.5.13a)", () => {
  const ZWICKY = "the-zwicky-group-invisible-hands";

  /** Peer Review resolved up to the 7 credits; HQ is Ice Wall and Hedge Fund, PAD Campaign on top of R&D. */
  function reviewed(corpIdentity: string): GameState {
    let s = game({
      corpIdentity,
      hq: ["peer-review", "ice-wall"],
      rd: ["hedge-fund", "pad-campaign"],
    });
    const credits = s.corp.credits;
    s = play(s, "peer-review-1");
    expect(anyOrder(names(s, s.corp.hand))).toEqual(
      anyOrder(["ice-wall", "hedge-fund"]),
    );
    expect(names(s, s.corp.deck.slice(0, 1))).toEqual(["pad-campaign"]);
    // The one card not revealed.
    s = choose(s, "choose-card:ice-wall-1");
    expect(s.corp.credits).toBe(credits - 4 + 7);
    return s;
  }

  it.skip("Peer Review: The Zwicky Group draws after the 7 credits and before the install, so the drawn card can be installed (ruling 1; filed, area 10, CR 9.7.2d: The Zwicky Group's draw is never offered for the credits of Peer Review)", () => {
    let s = reviewed(ZWICKY);
    expect(s.pendingChoice?.sourceId).toBe(`${ZWICKY}-1`);
    expect(s.corp.hand).not.toContain("pad-campaign-1");
    s = choose(s, "draw");
    expect(s.corp.hand).toContain("pad-campaign-1");
    expect(s.pendingChoice?.sourceId).toBe("peer-review-1");
    s = choose(s, "choose-card:pad-campaign-1");
    if (s.pendingChoice) s = choose(s, "install-dest:__new_remote__");
    expect(zone(s, "pad-campaign-1")).toMatch(REMOTE_ROOT);
  });

  it.skip("Peer Review: control, with The Zwicky Group's draw declined nothing in HQ can go in a remote root (ruling 1; filed, area 10, CR 9.7.2d: The Zwicky Group's draw is never offered for the credits of Peer Review)", () => {
    let s = reviewed(ZWICKY);
    expect(s.pendingChoice?.sourceId).toBe(`${ZWICKY}-1`);
    s = choose(s, "decline");
    expect(optionIds(s).filter((id) => id.startsWith("choose-card:"))).toEqual(
      [],
    );
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toHaveLength(2);
    expect(Object.keys(s.servers)).toHaveLength(3);
  });

  it("Peer Review: control, The Zwicky Group's draw is offered after the credits of Hedge Fund, and with another identity Peer Review has nothing here to install (ruling 1)", () => {
    let s = game({ corpIdentity: ZWICKY, hq: ["hedge-fund"] });
    s = play(s, "hedge-fund-1");
    expect(s.pendingChoice?.sourceId).toBe(`${ZWICKY}-1`);
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["draw", "decline"]));
    s = reviewed(PLAIN_CORP);
    expect(optionIds(s).filter((id) => id.startsWith("choose-card:"))).toEqual(
      [],
    );
    expect(names(s, s.corp.deck.slice(0, 1))).toEqual(["pad-campaign"]);
  });

  it("Peer Review: the Runner is shown the revealed cards but not which card is then installed (ruling 2)", () => {
    let s = game({ hq: ["peer-review", "pad-campaign", "nico-campaign"] });
    s = play(s, "peer-review-1");
    // Nico Campaign is the one card not revealed.
    s = choose(s, "choose-card:nico-campaign-1");
    const reveal = getPublicView(s, "runner").reveals.at(-1)!;
    expect(anyOrder(reveal.cards.map((c) => c.defId))).toEqual(
      anyOrder(["pad-campaign", "hedge-fund"]),
    );

    /** The Runner's view without the record of past reveals. */
    const now = (x: GameState) => {
      const { reveals: _reveals, ...rest } = getPublicView(x, "runner");
      return JSON.stringify(rest);
    };
    const NAMES = /PAD Campaign|pad-campaign|Nico Campaign|nico-campaign/;
    // The Corp has its credits and is asked for the card: HQ is hidden again.
    expect(s.corp.credits).toBe(8);
    expect(optionIds(s)).toContain("choose-card:pad-campaign-1");
    expect(optionIds(s)).toContain("choose-card:nico-campaign-1");
    expect(now(s)).not.toMatch(NAMES);
    expect(now(s)).not.toMatch(/Hedge Fund|hedge-fund/);

    /** What the Runner sees in the new remote's root once `cardId` is installed. */
    const seen = (cardId: string) => {
      let x = choose(s, `choose-card:${cardId}`);
      if (x.pendingChoice) x = choose(x, "install-dest:__new_remote__");
      expect(zone(x, cardId)).toMatch(REMOTE_ROOT);
      expect(now(x)).not.toMatch(NAMES);
      const view = getPublicView(x, "runner");
      expect(view.reveals).toHaveLength(1);
      const remote = view.servers.find((v) => v.id === serverOf(x, cardId))!;
      expect(remote.root).toHaveLength(1);
      const { id: _id, ...card } = remote.root[0]!;
      return card;
    };
    // The revealed card and the one never shown look the same.
    const pad = seen("pad-campaign-1");
    expect(pad.title).toBeNull();
    expect(pad.rezzed).toBe(false);
    expect(seen("nico-campaign-1")).toEqual(pad);
  });
});

// ---------------------------------------------------------------------------
// Petty Cash
// ---------------------------------------------------------------------------

describe("Petty Cash (CR 5.2.1, 5.2.2a, 5.2.5a, 5.2.5b, 5.6.2b, 8.6.6d)", () => {
  const PETTY = "petty-cash-1";

  /** Petty Cash's own ability plays it from Archives. */
  function fromArchives(s: GameState): GameState {
    expect(zone(s, PETTY)).toBe("corp:archives");
    s = use(s, PETTY);
    expect(zone(s, PETTY)).toBe("removed-from-game");
    return s;
  }

  it("Petty Cash: played by its own ability it is not a basic play action, so Wage Workers waits for the third one after it (ruling 1)", () => {
    let s = game({
      hq: ["petty-cash", "wage-workers", "hedge-fund", "hedge-fund"],
    });
    s = play(s, PETTY);
    s = rez(corpInstall(s, "wage-workers-1", "new"), "wage-workers-1");
    s = nextCorpTurn(s);
    s.corp.credits = 20; // enough for three Hedge Funds
    expect(s.corp.clicks).toBe(3);
    s = toCorpAction(fromArchives(s));
    expect(s.corp.credits).toBe(22);
    // One spent, one given back.
    expect(s.corp.clicks).toBe(3);
    s = toCorpAction(play(s, "hedge-fund-1"));
    expect(s.corp.clicks).toBe(2);
    // The third operation this turn, but the second basic play action.
    s = toCorpAction(play(s, "hedge-fund-2"));
    expect(s.corp.clicks).toBe(1);
    s = toCorpAction(play(s, "hedge-fund-3"));
    expect(s.corp.clicks).toBe(1);
  });

  /** MirrorMorph with Petty Cash in Archives and another in HQ, on turn 2. */
  function mirrorMorph(): GameState {
    let s = game({
      corpIdentity: "mirrormorph-endless-iteration",
      hq: ["petty-cash", "petty-cash", "hedge-fund"],
    });
    s = nextCorpTurn(play(s, PETTY));
    s.corp.credits = 10; // enough for Hedge Fund
    return s;
  }
  const MIRROR = "mirrormorph-endless-iteration-1";

  it("Petty Cash: its own ability, a basic play and a basic credit are three different actions for MirrorMorph (ruling 1)", () => {
    let s = toCorpAction(fromArchives(mirrorMorph()));
    s = toCorpAction(play(s, "hedge-fund-1"));
    s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atCorpAction);
    expect(s.pendingChoice?.sourceId).toBe(MIRROR);
    expect(s.pendingChoice?.chooser).toBe("corp");
  });

  it("Petty Cash: control, played from HQ it is the same action as the next basic play, and MirrorMorph offers nothing (ruling 1)", () => {
    let s = toCorpAction(play(mirrorMorph(), "petty-cash-2"));
    s = toCorpAction(play(s, "hedge-fund-1"));
    expect(s.corp.clicks).toBe(1);
    s = act(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.timingKey === "corp.discard");
    expect(s.pendingChoice).toBeNull();
    expect(s.timingKey).toBe("corp.discard");
  });

  /**
   * Turn 3: Regenesis has 3 advancement counters, Petty Cash and a facedown
   * agenda (discarded to hand size) are in Archives, and a second Petty Cash
   * is in HQ.
   */
  function regenesisReady(): GameState {
    let s = game({
      hq: [
        "petty-cash",
        "petty-cash",
        "regenesis",
        ...Array<string>(4).fill("ice-wall"),
        "vulnerability-audit",
      ],
    });
    s = toCorpAction(play(s, PETTY));
    s = corpInstall(s, "regenesis-1", "new");
    s = advance(s, "regenesis-1");
    s = nextCorpTurn(s);
    s = toCorpAction(advance(s, "regenesis-1"));
    s = advance(s, "regenesis-1");
    s = nextCorpTurn(s);
    expect(counters(s, "regenesis-1")).toBe(3);
    expect(zone(s, "vulnerability-audit-1")).toBe("corp:archives");
    expect(s.cards["vulnerability-audit-1"]!.faceup).toBe(false);
    return s;
  }

  it("Petty Cash: played from Archives it leaves the game without going back there, so Regenesis still finds nothing added to Archives this turn (ruling 2)", () => {
    let s = regenesisReady();
    const archives = s.corp.discardPile.filter((id) => id !== PETTY);
    s = fromArchives(s);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder(archives));
    s = score(s, "regenesis-1");
    expect(s.pendingChoice?.sourceId).toBe("regenesis-1");
    s = choose(s, "regenesis:vulnerability-audit-1");
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder(["regenesis-1", "vulnerability-audit-1"]),
    );
  });

  it("Petty Cash: control, played from HQ it is trashed to Archives, and Regenesis offers nothing (ruling 2)", () => {
    let s = play(regenesisReady(), "petty-cash-2");
    expect(zone(s, "petty-cash-2")).toBe("corp:archives");
    s = score(s, "regenesis-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.scoreArea).toEqual(["regenesis-1"]);
    expect(zone(s, "vulnerability-audit-1")).toBe("corp:archives");
  });

  /** Humanoid Resources is rezzed, and HQ holds Petty Cash and Biotic Labor, on turn 2. */
  function humanoid(): GameState {
    let s = game({
      hq: ["humanoid-resources", "petty-cash", "biotic-labor"],
    });
    s = corpInstall(s, "humanoid-resources-1", "new");
    s = nextCorpTurn(rez(s, "humanoid-resources-1"));
    s.corp.credits = 10; // enough for every play cost here
    expect(s.corp.clicks).toBe(3);
    return s;
  }

  /** Use Humanoid Resources, install nothing, and stop at the offer to play an operation. */
  function humanoidLastStep(s: GameState): GameState {
    s = use(s, "humanoid-resources-1");
    expect(zone(s, "humanoid-resources-1")).toBe("corp:archives");
    for (let i = 0; i < 2 && optionIds(s).includes("choose-cards-done"); i++)
      s = choose(s, "choose-cards-done");
    return s;
  }

  it("Petty Cash: Humanoid Resources, used as the first action, can play it, since that action is not finished (ruling 3)", () => {
    let s = humanoidLastStep(humanoid());
    expect(s.corp.clicks).toBe(0);
    expect(s.corp.credits).toBe(14);
    const petty = optionIds(s).find((id) => id.includes(PETTY));
    expect(petty).toBeDefined();
    s = choose(s, petty!);
    // 3 paid, 5 gained, and no click, as it came from HQ.
    expect(s.corp.credits).toBe(16);
    expect(s.corp.clicks).toBe(0);
    expect(zone(s, PETTY)).toBe("corp:archives");
  });

  it("Petty Cash: control, after Biotic Labor an action is finished, so Humanoid Resources cannot play it (ruling 3; CR 5.2.2a)", () => {
    let s = toCorpAction(play(humanoid(), "biotic-labor-1"));
    expect(s.corp.clicks).toBe(4);
    expect(playable(s, PETTY)).toBe(false);
    s = humanoidLastStep(s);
    expect(s.corp.clicks).toBe(1);
    expect(zone(s, PETTY)).toBe("corp:hq");
    expect(optionIds(s).filter((id) => id.includes(PETTY))).toEqual([]);
  });

  /** Petty Cash 1 in Archives and Petty Cash 2 in HQ on turn 2; `asset` installed, and rezzed when `rezzed`. */
  function twoPetties(asset: string, rezzed: boolean): GameState {
    let s = game({ hq: ["petty-cash", "petty-cash", asset] });
    s = toCorpAction(play(s, PETTY));
    s = corpInstall(s, `${asset}-1`, "new");
    if (rezzed) s = rez(s, `${asset}-1`);
    return s;
  }
  /** The Corp uses the Archives ability: whether that plays Petty Cash (5 gained, and it leaves the game). */
  function playsFromArchives(s: GameState): boolean {
    const ability = paidAbility(s, PETTY);
    if (!ability) return false;
    const credits = s.corp.credits;
    s = act(s, ability);
    const played = zone(s, PETTY) === "removed-from-game";
    expect(s.corp.credits).toBe(played ? credits + 2 : credits);
    if (!played) expect(zone(s, PETTY)).toBe("corp:archives");
    return played;
  }
  /** Whether each Petty Cash can be played now: from HQ, and from Archives. */
  const both = (s: GameState) => ({
    hq: playable(s, "petty-cash-2"),
    archives: playsFromArchives(s),
  });

  it("Petty Cash: rezzing a card is not an action, so it can still be played after one (ruling 4)", () => {
    let s = nextCorpTurn(twoPetties("pad-campaign", false), ["pad-campaign-1"]);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    expect(both(s)).toEqual({ hq: true, archives: true });
    const before = snapshot(s);
    s = play(s, "petty-cash-2");
    expectStateDelta(before, s, { "corp.credits": 2, "corp.clicks": -1 });
  });

  it("Petty Cash: after a basic action, or a card's click ability, it can be played neither from HQ nor from Archives (ruling 4)", () => {
    const s = nextCorpTurn(twoPetties("reversed-accounts", true));
    // Control: before any action both are open.
    expect(both(s)).toEqual({ hq: true, archives: true });
    const basic = toCorpAction(act(s, { type: "basic_gain_credit" }));
    expect(basic.corp.clicks).toBe(2);
    expect(both(basic)).toEqual({ hq: false, archives: false });
    const ability = toCorpAction(use(s, "reversed-accounts-1"));
    expect(ability.corp.clicks).toBe(2);
    expect(zone(ability, "reversed-accounts-1")).toBe("corp:archives");
    expect(both(ability)).toEqual({ hq: false, archives: false });
  });
});

// ---------------------------------------------------------------------------
// Pivot
// ---------------------------------------------------------------------------

describe("Pivot (CR 8.6.1, 5.2.1, 5.2.2a, 5.2.5a, 5.2.5b)", () => {
  /** Pivot is played at threat 3 and finds a Hedge Fund; its threat ability asks. */
  function pivoted(s: GameState): GameState {
    expect(runnerScore(s)).toBe(3);
    expect(s.corp.clicks).toBe(3);
    s = play(s, "pivot-1");
    const found = s.corp.deck.find((id) => s.cards[id]!.defId === "hedge-fund");
    s = choose(s, `choose-card:${found}`);
    expect(s.corp.hand).toContain(found);
    expect(s.corp.clicks).toBe(1);
    expect(s.pendingChoice?.sourceId).toBe("pivot-1");
    return s;
  }

  it("Pivot: its threat ability can install Slash and Burn Agriculture but not use its ability from HQ, which needs an action of its own (ruling 1)", () => {
    const SLASH = "slash-and-burn-agriculture-1";
    let s = game({
      hq: [
        "pivot",
        "slash-and-burn-agriculture",
        "ice-wall",
        "vulnerability-audit",
      ],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = pivoted(installAndLose(s, "vulnerability-audit-1"));
    const offered = optionIds(s);
    // Only to install the agenda or to play an operation, or neither.
    expect(offered.filter((id) => id.includes(SLASH))).toEqual([
      `hq-install:${SLASH}`,
    ]);
    expect(
      offered.filter((id) => !/^hq-(play|install):|^decline$/.test(id)),
    ).toEqual([]);
    expect(offered.some((id) => id.startsWith("hq-play:hedge-fund"))).toBe(
      true,
    );
    expect(paidAbility(s, SLASH)).toBeUndefined();

    let installed = choose(s, `hq-install:${SLASH}`);
    if (installed.pendingChoice)
      installed = choose(installed, "install-dest:__new_remote__");
    expect(zone(installed, SLASH)).toMatch(REMOTE_ROOT);
    expect(counters(installed, "ice-wall-1")).toBe(0);

    // Control: after Pivot, with the last click and 1 credit.
    s = toCorpAction(choose(s, "decline"));
    expect(counters(s, "ice-wall-1")).toBe(0);
    const before = snapshot(s);
    s = use(s, SLASH);
    if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    expect(counters(s, "ice-wall-1")).toBe(2);
    expect(zone(s, SLASH)).toBe("corp:archives");
    expect(s.corp.clicks).toBe(0);
    expect(s.corp.credits).toBe(before.corp.credits - 1);
  });

  /** Pivot has resolved up to its threat ability, with Wage Workers rezzed. */
  function withWageWorkers(): GameState {
    let s = game({
      hq: ["pivot", "biotic-labor", "wage-workers", "vulnerability-audit"],
    });
    s = rez(corpInstall(s, "wage-workers-1", "new"), "wage-workers-1");
    s = installAndLose(s, "vulnerability-audit-1");
    s.corp.credits = 30; // enough for every play cost here
    return pivoted(s);
  }

  /** Play a Hedge Fund from HQ with the basic action and go on to the next action. */
  function hedge(s: GameState): GameState {
    const id = s.corp.hand.find((c) => s.cards[c]!.defId === "hedge-fund")!;
    return toCorpAction(play(s, id));
  }

  it.skip("Pivot: the operation its threat ability plays is not another play action, so Wage Workers counts one for both (ruling 2; filed, area 11, CR 5.2.5a: playing an operation that asks for a choice is not counted as taking the action)", () => {
    let s = withWageWorkers();
    s = toCorpAction(choose(s, "hq-play:biotic-labor-1"));
    expect(s.corp.clicks).toBe(3);
    // The third operation this turn, but the second basic play action.
    s = hedge(s);
    expect(s.corp.clicks).toBe(2);
    // The third basic play action: one spent, one gained.
    s = hedge(s);
    expect(s.corp.clicks).toBe(2);
  });

  it.skip("Pivot: control, with Biotic Labor played by a basic action instead, the third operation gives the click (ruling 2; filed, area 11, CR 5.2.5a: playing an operation that asks for a choice is not counted as taking the action)", () => {
    let s = toCorpAction(choose(withWageWorkers(), "decline"));
    s = toCorpAction(play(s, "biotic-labor-1"));
    expect(s.corp.clicks).toBe(2);
    s = hedge(s);
    expect(s.corp.clicks).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Power Shutdown
// ---------------------------------------------------------------------------

describe("Power Shutdown (CR 9.12.2a, 4.2.2, 1.2.4)", () => {
  const SHUTDOWN = "power-shutdown-1";

  /**
   * R&D was dealt `rd` Hedge Funds, the Runner installed `programs` and ran
   * last turn, and the Corp has played Power Shutdown: it is asked how many.
   */
  function shutdown(rd: number, programs: string[]): GameState {
    let s = newGame({
      corpIdentity: PLAIN_CORP,
      hq: ["power-shutdown"],
      rd: Array<string>(rd).fill("hedge-fund"),
      grip: programs,
    });
    s = toRunnerAction(s);
    s.runner.credits = 20; // enough to install every program here
    for (const id of programs) s = runnerInstall(s, `${id}-1`);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(drive(s, (x) => !x.run));
    s = play(s, SHUTDOWN);
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }

  it("Power Shutdown: the number is set before any card is seen, those cards go at once, and the Runner must trash the one program it reaches (ruling 1)", () => {
    const asked = shutdown(7, ["unity", "carmen"]);
    expect(asked.corp.deck).toHaveLength(10);
    // The Corp sees nothing of R&D while it settles on a number.
    expect(getPublicView(asked, "corp").looks).toEqual([]);
    const top = asked.corp.deck.slice(0, 3);
    let s = choose(asked, "trash-3");
    expect(s.corp.deck).toEqual(asked.corp.deck.slice(3));
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([SHUTDOWN, ...top]));
    // The Corp is not asked for more: the Runner has the only choice, Unity.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(["ps-trash:unity-1"]);
    s = choose(s, "ps-trash:unity-1");
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, "unity-1")).toBe("runner:heap");
    expect(zone(s, "carmen-1")).toBe("runner:installed");
  });

  it("Power Shutdown: control, with 2 cards no installed card is cheap enough and none is trashed (ruling 1)", () => {
    const s = choose(shutdown(7, ["unity", "carmen"]), "trash-2");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toHaveLength(8);
    expect(s.runner.discardPile).toEqual([]);
    expect(zone(s, "unity-1")).toBe("runner:installed");
    expect(zone(s, "carmen-1")).toBe("runner:installed");
  });

  it("Power Shutdown: the number stops at the size of R&D, so with 4 cards left Carmen is out of reach, and an empty R&D does not lose the game yet (ruling 2)", () => {
    const asked = shutdown(1, ["carmen"]);
    expect(asked.corp.deck).toHaveLength(4);
    expect(anyOrder(optionIds(asked))).toEqual(
      anyOrder([0, 1, 2, 3, 4].map((n) => `trash-${n}`)),
    );
    const s = choose(asked, "trash-4");
    expect(s.corp.deck).toEqual([]);
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, "carmen-1")).toBe("runner:installed");
    expect(s.winner).toBeNull();
    // The Corp's turn goes on.
    const next = toCorpAction(s);
    expect(next.corp.clicks).toBe(2);
    expect(legalActions(next).length).toBeGreaterThan(0);
  });

  it("Power Shutdown: control, with 5 cards in R&D it reaches Carmen (ruling 2)", () => {
    const asked = shutdown(2, ["carmen"]);
    expect(asked.corp.deck).toHaveLength(5);
    let s = choose(asked, "trash-5");
    expect(s.corp.deck).toEqual([]);
    expect(optionIds(s)).toEqual(["ps-trash:carmen-1"]);
    s = choose(s, "ps-trash:carmen-1");
    expect(zone(s, "carmen-1")).toBe("runner:heap");
  });
});

// ---------------------------------------------------------------------------
// Salem's Hospitality
// ---------------------------------------------------------------------------

describe("Salem's Hospitality (CR 5.2.6e, 1.2.4, 2.14.3)", () => {
  const SALEM = "salems-hospitality-1";
  const NAME = "salem:Sure Gamble";

  it("Salem's Hospitality: it can be played with no cards in the grip; the Corp still names a card and nothing is trashed (ruling 1; outdated, see docs/cr-removed-rules.md)", () => {
    let s = toRunnerAction(game({ hq: ["salems-hospitality"] }));
    s = toCorpAction(runnerInstall(s, "runner-program-1"));
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual([]);
    expect(playable(s, SALEM)).toBe(true);
    const before = snapshot(s);
    s = play(s, SALEM);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, NAME);
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "corp.credits": -2, "corp.clicks": -1 });
    expect(s.runner.discardPile).toEqual([]);
    expect(zone(s, SALEM)).toBe("corp:archives");
  });

  it("Salem's Hospitality: control, a Sure Gamble in the grip is revealed with the rest and trashed when named (ruling 1)", () => {
    let s = game({ hq: ["salems-hospitality"], grip: ["sure-gamble"] });
    s = choose(play(s, SALEM), NAME);
    const reveal = getPublicView(s, "corp").reveals.at(-1)!;
    expect(anyOrder(reveal.cards.map((c) => c.defId))).toEqual(
      anyOrder(names(s, ["sure-gamble-1", "runner-program-1"])),
    );
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
    expect(s.runner.hand).toEqual(["runner-program-1"]);
  });

  it("Salem's Hospitality: losing one of the 6 NBN cards that make it free of influence changes nothing during the game (ruling 3)", () => {
    // Six NBN cards without the alliance subtype, Spin Doctor among them.
    let s = game({
      hq: [
        "salems-hospitality",
        "spin-doctor",
        "oppo-research",
        "touch-ups",
        "scapegoat",
        "your-digital-life",
        "nonequivalent-exchange",
      ],
      grip: ["sure-gamble"],
    });
    s = rez(corpInstall(s, "spin-doctor-1", "new"), "spin-doctor-1");
    s = use(s, "spin-doctor-1");
    expect(zone(s, "spin-doctor-1")).toBe("removed-from-game");
    expect(s.winner).toBeNull();
    s = toCorpAction(s);
    const before = snapshot(s);
    s = choose(play(s, SALEM), NAME);
    expect(s.corp.credits).toBe(before.corp.credits - 2);
    expect(s.corp.clicks).toBe(before.corp.clicks - 1);
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
    expect(s.winner).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Scapegoat
// ---------------------------------------------------------------------------

describe("Scapegoat (CR 9.12.6b, 1.2.4)", () => {
  /** Scapegoat is played with `badPublicity`; Corroder and Unity are installed. */
  function scapegoat(badPublicity: number): GameState {
    let s = game({ hq: ["scapegoat"], grip: ["corroder", "unity"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = toCorpAction(runnerInstall(s, "unity-1"));
    s.corp.badPublicity = badPublicity; // how it came is not what the tests are about
    s = play(s, "scapegoat-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["remove-bp", "shuffle-installed"]),
    );
    return s;
  }

  it("Scapegoat: the Runner may pick the bad publicity mode with or without bad publicity to remove, and no card is shuffled away (ruling 1)", () => {
    for (const badPublicity of [1, 0]) {
      const s = choose(scapegoat(badPublicity), "remove-bp");
      expect(s.pendingChoice).toBeNull();
      expect(s.corp.badPublicity).toBe(0);
      expect(zone(s, "corroder-1")).toBe("runner:installed");
      expect(zone(s, "unity-1")).toBe("runner:installed");
    }
  });

  it("Scapegoat: control, with the other mode the Corp picks Corroder, which goes into the stack, and bad publicity stays (ruling 1)", () => {
    let s = scapegoat(1);
    const stack = s.runner.deck.length;
    s = choose(s, "shuffle-installed");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(
      s,
      optionIds(s).find((id) => id.includes("corroder-1"))!,
    );
    expect(zone(s, "corroder-1")).toBe("runner:stack");
    expect(s.runner.deck).toHaveLength(stack + 1);
    expect(zone(s, "unity-1")).toBe("runner:installed");
    expect(s.corp.badPublicity).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Service Outage
// ---------------------------------------------------------------------------

describe("Service Outage (CR 6.3.2b, 6.9.1a, 6.9.1b, 10.6.2)", () => {
  const RUN = { type: "basic_run", serverId: "rd" } as const;

  /** The Runner's first action, the Corp with 1 bad publicity, Service Outage played or not. */
  function outage(played: boolean, credits: number): GameState {
    let s = game({ hq: ["service-outage"] });
    if (played) s = play(s, "service-outage-1");
    s = toRunnerAction(s);
    // How they came is not what the tests are about.
    s.corp.badPublicity = 1;
    s.runner.credits = credits;
    return s;
  }
  const runs = (s: GameState) =>
    legalActions(s).filter((a) => a.type === "basic_run").length;

  it("Service Outage: its 1 credit is due before the bad publicity credit comes, so it must be in the credit pool (ruling 2)", () => {
    const broke = outage(true, 0);
    expect(runs(broke)).toBe(0);
    expect(applyAction(broke, RUN).ok).toBe(false);

    const s = act(outage(true, 1), RUN);
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.runner.credits).toBe(0);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
  });

  it("Service Outage: control, without it a Runner with no credits can run and gets the bad publicity credit (ruling 2)", () => {
    const s = act(outage(false, 0), RUN);
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.runner.credits).toBe(0);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Simulation Reset
// ---------------------------------------------------------------------------

describe("Simulation Reset (CR 9.12.2b, 9.12.2c, 8.7.3)", () => {
  const RESET = "simulation-reset-1";

  /** Hedge Fund is in Archives, Ice Wall and Enigma in HQ, and Simulation Reset asks what to trash. */
  function reset() {
    let s = game({ hq: ["simulation-reset", "ice-wall", "enigma"] });
    s = toCorpAction(play(s, "hedge-fund-1"));
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    const deck = s.corp.deck.length;
    s = play(s, RESET);
    expect(s.pendingChoice?.chooser).toBe("corp");
    return { s, deck };
  }

  it("Simulation Reset: the Corp may trash no cards; then none is shuffled in or drawn, and the operation still leaves the game (ruling 1)", () => {
    const { s: asked, deck } = reset();
    const s = choose(asked, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.hand)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    expect(s.corp.deck).toHaveLength(deck);
    expect(zone(s, RESET)).toBe("removed-from-game");
  });

  it("Simulation Reset: control, trashing 1 card shuffles 1 card from Archives into R&D and draws 1 (ruling 1)", () => {
    const { s: asked, deck } = reset();
    let s = choose(asked, "choose-card:ice-wall-1");
    s = choose(s, "choose-cards-done");
    expect(zone(s, "ice-wall-1")).toBe("corp:archives");
    s = choose(s, "choose-card:hedge-fund-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
    expect(zone(s, "hedge-fund-1")).toMatch(/^corp:(rd|hq)$/);
    // One in, one drawn.
    expect(s.corp.deck).toHaveLength(deck);
    expect(s.corp.hand).toHaveLength(2);
    expect(s.corp.hand).toContain("enigma-1");
    expect(zone(s, RESET)).toBe("removed-from-game");
  });
});

// ---------------------------------------------------------------------------
// Top-Down Solutions
// ---------------------------------------------------------------------------

describe("Top-Down Solutions (CR 8.5.5, 9.11.4b, 9.1.2a)", () => {
  const GRID = "tranquility-home-grid-1";
  const NICO = "nico-campaign-1";

  /**
   * Tranquility Home Grid is rezzed in a remote since last turn. Top-Down
   * Solutions has drawn 2 cards and installed PAD Campaign there, so the grid
   * asks; Nico Campaign is on top of R&D.
   */
  function firstInstall(): GameState {
    let s = game({
      hq: ["top-down-solutions", "tranquility-home-grid", "pad-campaign"],
      rd: [...Array<string>(4).fill("hedge-fund"), "nico-campaign"],
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    s = play(nextCorpTurn(s), "top-down-solutions-1");
    expect(s.corp.deck[0]).toBe(NICO);
    s = choose(s, "choose-card:pad-campaign-1");
    const remote = serverOf(s, GRID);
    s = choose(
      s,
      optionIds(s).find((id) => id.endsWith(`:${remote}`))!,
    );
    // The engine asks what to trash in that root first: nothing.
    if (s.pendingChoice?.sourceId !== GRID) s = choose(s, "choose-cards-done");
    expect(serverOf(s, "pad-campaign-1")).toBe(remote);
    expect(zone(s, GRID)).toBe(`server:${remote}:root`);
    // Before the second card is asked for.
    expect(s.pendingChoice?.sourceId).toBe(GRID);
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["credits", "draw"]));
    return s;
  }

  it("Top-Down Solutions: a card drawn with Tranquility Home Grid after the first install can be the second install (ruling 1)", () => {
    let s = choose(firstInstall(), "draw");
    expect(s.corp.hand).toContain(NICO);
    expect(s.pendingChoice?.sourceId).toBe("top-down-solutions-1");
    expect(optionIds(s)).toContain(`choose-card:${NICO}`);
    // The Corp may also stop.
    expect(optionIds(s)).toContain("choose-cards-done");
    s = choose(s, `choose-card:${NICO}`);
    s = choose(s, "install-dest:__new_remote__");
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, NICO)).toMatch(REMOTE_ROOT);
    expect(serverOf(s, NICO)).not.toBe(serverOf(s, GRID));
  });

  it("Top-Down Solutions: control, with the 2 credits taken Nico Campaign stays on top of R&D and cannot be installed (ruling 1)", () => {
    const start = firstInstall();
    let s = choose(start, "credits");
    expect(s.corp.credits).toBe(start.corp.credits + 2);
    expect(s.corp.deck[0]).toBe(NICO);
    expect(optionIds(s)).not.toContain(`choose-card:${NICO}`);
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, NICO)).toBe("corp:rd");
  });
});

// ---------------------------------------------------------------------------
// Touch-ups
// ---------------------------------------------------------------------------

describe("Touch-ups (CR 1.15.2)", () => {
  /** Touch-ups has put its counters on Ice Wall, and the Corp names `type`; the grip is 3 events and Corroder. */
  function touchUps(type: string): GameState {
    let s = game({
      hq: ["touch-ups", "ice-wall"],
      grip: ["sure-gamble", "diesel", "overclock", "corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    // The Runner's opening program leaves the grip.
    s = toCorpAction(runnerInstall(toRunnerAction(s), "runner-program-1"));
    expect(s.runner.hand).toHaveLength(4);
    s = play(s, "touch-ups-1");
    s = choose(s, "adv:ice-wall-1");
    expect(counters(s, "ice-wall-1")).toBe(2);
    s = choose(s, `type:${type}`);
    const reveal = getPublicView(s, "corp").reveals.at(-1)!;
    expect(anyOrder(reveal.cards.map((c) => c.defId))).toEqual(
      anyOrder(["sure-gamble", "diesel", "overclock", "corroder"]),
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }
  const picks = (s: GameState) =>
    optionIds(s).filter((id) => id.startsWith("choose-card:"));

  it("Touch-ups: the Corp, not the Runner, picks which 2 cards of the named type go into the stack (ruling 1)", () => {
    let s = touchUps("event");
    const stack = s.runner.deck.length;
    expect(anyOrder(picks(s))).toEqual(
      anyOrder(
        ["sure-gamble", "diesel", "overclock"].map((c) => `choose-card:${c}-1`),
      ),
    );
    s = choose(s, "choose-card:diesel-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, "choose-card:sure-gamble-1");
    // No third card.
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, "diesel-1")).toBe("runner:stack");
    expect(zone(s, "sure-gamble-1")).toBe("runner:stack");
    expect(s.runner.deck).toHaveLength(stack + 2);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["overclock-1", "corroder-1"]),
    );
  });

  it("Touch-ups: control, with program named only Corroder can be picked (ruling 1)", () => {
    let s = touchUps("program");
    expect(picks(s)).toEqual(["choose-card:corroder-1"]);
    s = choose(s, "choose-card:corroder-1");
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(zone(s, "corroder-1")).toBe("runner:stack");
    expect(s.runner.hand).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Unleash
// ---------------------------------------------------------------------------

describe("Unleash (CR 8.6.7b, 10.3.4, 9.1.2a, 8.6.7f, 8.1.2, 1.15.2b, 1.15.3)", () => {
  const UNLEASH = "unleash-1";
  const TITHE = "tithe-1";

  /** Synapse Global pays the tag for Unleash with Tithe in HQ and no ice installed. */
  function synapse(): GameState {
    let s = game({
      corpIdentity: "synapse-global-faster-than-thought",
      hq: ["unleash", "tithe"],
      grip: ["sure-gamble", "diesel"],
    });
    s.runner.tags = 1; // how it came is not what the test is about
    expect(s.runner.hand).toHaveLength(3);
    s = play(s, UNLEASH);
    // The tag is paid, and the identity asks before Unleash does.
    expect(s.runner.tags).toBe(0);
    expect(s.pendingChoice?.sourceId).toBe(
      "synapse-global-faster-than-thought-1",
    );
    expect(optionIds(s)).toContain(`choose-card:${TITHE}`);
    return s;
  }

  it("Unleash: Synapse Global installs ice as the tag is paid, and Unleash can then rez that ice and use a subroutine (ruling 1)", () => {
    let s = synapse();
    const credits = s.corp.credits;
    s = choose(s, `choose-card:${TITHE}`);
    s = choose(s, "install-dest:hq");
    expect(s.cards[TITHE]!.rezzed).toBe(false);
    expect(s.servers["hq"]!.ice).toEqual([TITHE]);
    expect(s.pendingChoice?.sourceId).toBe(UNLEASH);
    s = choose(s, `unleash-rez:${TITHE}`);
    expect(s.cards[TITHE]!.rezzed).toBe(true);
    // "Do 1 net damage."
    s = choose(s, `unleash-sub:${TITHE}:0`);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(1);
    // Both the install and the rez were free.
    expect(s.corp.credits).toBe(credits);
  });

  it("Unleash: control, with the install declined there is no ice to rez and no subroutine to use (ruling 1)", () => {
    const s = choose(synapse(), "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, TITHE)).toBe("corp:hq");
    expect(s.runner.hand).toHaveLength(3);
    expect(zone(s, UNLEASH)).toBe("corp:archives");
  });

  /** The Corp's one ice is Tithe over HQ, rezzed in a run last turn or not; the Runner has 1 tag. */
  function titheInstalled(rezzed: boolean): GameState {
    let s = game({
      hq: ["unleash", "tithe"],
      grip: ["sure-gamble", "diesel"],
    });
    s = toRunnerAction(corpInstall(s, TITHE, { ice: "hq" }));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run, { rez: rezzed ? [TITHE] : [] });
    s = toCorpAction(s);
    expect(s.cards[TITHE]!.rezzed).toBe(rezzed);
    s.runner.tags = 1; // how it came is not what the test is about
    return s;
  }

  it("Unleash: ice that is already rezzed cannot be chosen, so only the tag is removed (ruling 2)", () => {
    const start = titheInstalled(true);
    expect(playable(start, UNLEASH)).toBe(true);
    const before = snapshot(start);
    const s = play(start, UNLEASH);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.tags).toBe(0);
    expect(s.corp.clicks).toBe(before.corp.clicks - 1);
    expect(s.runner.hand).toEqual(start.runner.hand);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.cards[TITHE]!.rezzed).toBe(true);
    expect(zone(s, UNLEASH)).toBe("corp:archives");
  });

  it("Unleash: control, unrezzed ice is rezzed for free and the Corp may use one of its subroutines (ruling 2)", () => {
    const start = titheInstalled(false);
    let s = play(start, UNLEASH);
    expect(s.runner.tags).toBe(0);
    s = choose(s, `unleash-rez:${TITHE}`);
    expect(s.cards[TITHE]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(start.corp.credits);
    s = choose(s, `unleash-sub:${TITHE}:0`);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toHaveLength(start.runner.hand.length - 1);
  });

  it("Unleash: Lycian Multi-Munition's subtypes are chosen as it is rezzed, before a subroutine is used (CR 8.1.2e, 9.1.2a)", () => {
    const LYCIAN = "lycian-multi-munition-1";
    let s = game({
      hq: ["unleash", "lycian-multi-munition"],
      grip: ["sure-gamble", "diesel"],
    });
    s = toCorpAction(toRunnerAction(corpInstall(s, LYCIAN, { ice: "hq" })));
    s.runner.tags = 1; // how it came is not what the test is about
    const credits = s.corp.credits;
    s = play(s, UNLEASH);
    s = choose(s, `unleash-rez:${LYCIAN}`);
    expect(s.cards[LYCIAN]!.rezzed).toBe(true);
    // Lycian asks first.
    expect(s.pendingChoice?.sourceId).toBe(LYCIAN);
    const labelled = (what: RegExp) =>
      s.pendingChoice!.options.find((o) => what.test(o.label))!.id;
    s = choose(s, labelled(/barrier/i));
    expect(s.pendingChoice?.sourceId).toBe(LYCIAN);
    s = choose(s, labelled(/done|stop|finish|no more/i));
    // Then Unleash asks for a subroutine, once.
    expect(optionIds(s)).toContain(`unleash-sub:${LYCIAN}:2`);
    // "If this ice is a barrier, gain 1[credit] and end the run."
    s = choose(s, `unleash-sub:${LYCIAN}:2`);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits + 1);
  });
});

// ---------------------------------------------------------------------------
// Your Digital Life
// ---------------------------------------------------------------------------

describe("Your Digital Life (CR 8.6.7a, 8.6.7f)", () => {
  const YDL = "your-digital-life-1";

  it("Your Digital Life: it has left HQ when the cards there are counted, so from 5 cards it gains 4 credits (ruling 1)", () => {
    const start = game({
      hq: ["your-digital-life", "ice-wall", "enigma", "pad-campaign"],
    });
    expect(start.corp.hand).toHaveLength(5);
    const before = snapshot(start);
    const s = play(start, YDL);
    expect(s.corp.hand).toHaveLength(4);
    // 2 paid, 4 gained.
    expectStateDelta(before, s, { "corp.credits": 2, "corp.clicks": -1 });
  });

  it("Your Digital Life: control, as the only card in HQ it gains nothing (ruling 1)", () => {
    const start = toCorpAction(
      play(game({ hq: ["your-digital-life"] }), "hedge-fund-1"),
    );
    expect(start.corp.hand).toEqual([YDL]);
    const before = snapshot(start);
    const s = play(start, YDL);
    expect(s.corp.hand).toEqual([]);
    expectStateDelta(before, s, { "corp.credits": -2, "corp.clicks": -1 });
  });
});
