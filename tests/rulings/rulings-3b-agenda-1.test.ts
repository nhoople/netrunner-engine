/**
 * Official rulings on agendas, TL-rulings-3b batch agenda-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. A pool of
 * credits is set directly only where how it got there is not what the test is
 * about, and a comment says so.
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
import type { Action, GameState, ServerId } from "../../src/index.js";
import type { Side } from "../../src/state/types/shared.js";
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
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { engineIdView } from "../helpers/seatView.js";
import { drive, must, optionIds, pick } from "./rulings-helpers.js";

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

/** Hedge Funds under the dealt cards, so the Corp does not deck out. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

/** A new game at the Corp's first action. The Corp's credits are for costs; a test about credits sets its own. */
function game(cards: Deal = {}): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
  s.corp.credits = 30;
  return s;
}

/** What a walk to the next turn answers by itself, or undefined. */
function idleAnswer(s: GameState): string | undefined {
  const ids = optionIds(s);
  // The Corp's prompt about its facedown cards in Archives.
  if (ids[0] === "continue") return "continue";
  // Lightning Laboratory's derez as the turn ends: whichever is first.
  if (ids[0]?.startsWith("derez-protecting:")) return ids[0];
  if (!s.timingKey.endsWith(".discard")) return undefined;
  return ids.find((id) => /hedge-fund|sure-gamble/.test(id));
}

/**
 * Play on to `side`'s next free action: both players take credits, and
 * discard Hedge Funds and Sure Gambles. `see` is shown every state.
 */
function goTo(
  s: GameState,
  side: Side,
  see: (s: GameState) => void = () => {},
): GameState {
  for (let i = 0; i < 150; i++) {
    see(s);
    if (
      s.activeSide === side &&
      s.timingKey === `${side}.takeAction` &&
      !s.pendingChoice &&
      !s.run
    ) {
      return s;
    }
    if (s.pendingChoice) {
      const optionId = idleAnswer(s);
      if (!optionId) {
        throw new Error(
          `a choice opened at ${s.timingKey}: ${optionIds(s).join(", ")}`,
        );
      }
      s = must(s, { type: "choose_option", optionId });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`nothing to do at ${s.timingKey}`);
    s = must(s, next);
  }
  throw new Error(`goTo: no ${side} action`);
}

const nextCorpTurn = (s: GameState) => goTo(goTo(s, "runner"), "corp");

const counters = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
const agendaCounters = (s: GameState, id: string) =>
  s.cards[id]!.agendaCounters ?? 0;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const zone = (s: GameState, id: string) => s.cards[id]!.zone;
/** Installed in some server's root or protecting it. */
const inAServer = (s: GameState, id: string) =>
  Object.values(s.servers).some(
    (x) => x.ice.includes(id) || x.root.includes(id),
  );

/** Advance `id` to `n` counters, over as many turns as it takes. */
function advanceTo(s: GameState, id: string, n: number): GameState {
  while (counters(s, id) < n) {
    if (s.corp.clicks === 0) s = nextCorpTurn(s);
    s = advance(s, id);
  }
  return s;
}

/** Install the agenda `id` in a new remote, advance it `n` times and score it. */
function installAndScore(s: GameState, id: string, n: number): GameState {
  return score(advanceTo(corpInstall(s, id, "new"), id, n), id);
}

/** Install ice protecting a new remote (its root stays empty). */
const iceNewRemote = (s: GameState, cardId: string): GameState =>
  act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "new_remote" },
  });

const listed = (s: GameState, match: (a: Action) => boolean): boolean =>
  legalActions(s).some(match);

/** Take the one listed action `match` accepts, now. */
function take(s: GameState, match: (a: Action) => boolean): GameState {
  const action = legalActions(s).find(match);
  if (!action) {
    throw new Error(
      `not listed at ${s.timingKey}: ${legalActions(s)
        .map((a) => a.type)
        .join(", ")}`,
    );
  }
  return must(s, action);
}

const uses = (cardId: string) => (a: Action) =>
  a.type === "use_paid_ability" && a.cardId === cardId;
const rezzes = (cardId: string) => (a: Action) =>
  a.type === "rez_ice" && a.cardId === cardId;
const ofType = (type: Action["type"]) => (a: Action) => a.type === type;

const credit = (s: GameState) => must(s, { type: "basic_gain_credit" });
const pass = (s: GameState) => must(s, { type: "pass_window" });

/** Every card the Runner has been shown by a reveal. */
const revealedToRunner = (s: GameState): string[] =>
  getPublicView(s, "runner").reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );

const corpPoints = (s: GameState) => getPublicView(s, "corp").self.scorePoints;

/** The remote servers there are. */
const remotes = (s: GameState): string[] =>
  Object.keys(s.servers).filter((id) => id.startsWith("remote"));

// ---------------------------------------------------------------------------
// Architect Deployment Test
// ---------------------------------------------------------------------------

describe("Architect Deployment Test (CR 8.5.15, 9.6.5b, 8.1.2e)", () => {
  const ADT = "architect-deployment-test-1";

  /** The agenda, 1 advancement short, at a turn's first action; 419 has been declined for its install. */
  function ready(): GameState {
    let s = game({
      runnerIdentity: "419-amoral-scammer",
      hq: ["architect-deployment-test", "ice-wall"],
      rd: Array.from({ length: 12 }, () => "pad-campaign"),
    });
    s = pick(corpInstall(s, ADT, "new"), "decline");
    return nextCorpTurn(advanceTo(s, ADT, 3));
  }

  /** Score the advanced agenda, and install a PAD Campaign it finds in a new remote. */
  function installPad(s: GameState): { s: GameState; pad: string } {
    s = score(s, ADT);
    const option = optionIds(s).find((id) => id.includes("pad-campaign"))!;
    const pad = option.slice(option.indexOf("pad-campaign"));
    return { s: pick(pick(s, option), "new_remote"), pad };
  }

  it.skip("Architect Deployment Test: 419: Amoral Scammer is offered its expose after the card is installed and before it is rezzed (ruling 2; filed, area 11, CR 8.5.15: the card is already rezzed when the expose is offered)", () => {
    const { s: offered, pad } = installPad(advanceTo(ready(), ADT, 4));
    expect(offered.pendingChoice?.chooser).toBe("runner");
    expect(inAServer(offered, pad)).toBe(true);
    expect(isRezzed(offered, pad)).toBe(false);

    const asked = pick(offered, "accept");
    expect(asked.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(asked))).toEqual(anyOrder(["pay", "expose"]));
    expect(isRezzed(asked, pad)).toBe(false);
    const credits = asked.corp.credits;

    const exposed = pick(asked, "expose");
    expect(revealedToRunner(exposed)).toContain("pad-campaign");
    expect(isRezzed(exposed, pad)).toBe(true);
    expect(exposed.corp.credits).toBe(credits);

    // The Corp pays instead: not exposed, and rezzed all the same.
    const paid = pick(asked, "pay");
    expect(revealedToRunner(paid)).not.toContain("pad-campaign");
    expect(isRezzed(paid, pad)).toBe(true);
    expect(paid.corp.credits).toBe(credits - 1);
  });

  it.skip("Architect Deployment Test: control, after another install this turn 419 is not offered, and the card is rezzed for free (ruling 2; filed, area 13, CR 4.1.2b: the card taken from R&D is for a moment in no zone)", () => {
    let s = pick(corpInstall(ready(), "ice-wall-1", { ice: "hq" }), "decline");
    s = advanceTo(s, ADT, 4);
    const credits = s.corp.credits;
    const done = installPad(s);
    s = done.s;
    expect(s.pendingChoice).toBeNull();
    expect(isRezzed(s, done.pad)).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });
});

// ---------------------------------------------------------------------------
// Azef Protocol
// ---------------------------------------------------------------------------

describe("Azef Protocol (CR 1.16.10c, 1.17.6)", () => {
  const AZEF = "azef-protocol-1";
  const WORD = "word-on-the-street-1";
  const MANEGARM = "manegarm-skunkworks-1";

  /**
   * Score Azef Protocol, trashing Manegarm Skunkworks for it, and use Ob to
   * install and rez Ice Wall. It stops at Baz's choice of an install. "this
   * turn" installs the agenda beside a rezzed SanSan City Grid.
   */
  function scoreAzef(
    installed: "this turn" | "last turn",
    wordFirst = false,
  ): GameState {
    let s = game({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      runnerIdentity: "barry-baz-wong-tri-maf-veteran",
      hq: ["azef-protocol", "manegarm-skunkworks", "sansan-city-grid"],
      rd: ["hedge-fund", "hedge-fund", "ice-wall"],
      grip: [
        "word-on-the-street",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
      stack: ["easy-mark", "easy-mark"],
    });
    s = rez(corpInstall(s, "sansan-city-grid-1", "new"), "sansan-city-grid-1");
    s = rez(corpInstall(s, MANEGARM, "new"), MANEGARM);
    const sansan = { root: serverOf(s, "sansan-city-grid-1") };
    if (installed === "last turn") s = corpInstall(s, AZEF, sansan);
    s = goTo(s, "runner");
    if (wordFirst) s = runnerInstall(s, WORD);
    s = goTo(s, "corp");
    if (installed === "this turn") s = corpInstall(s, AZEF, sansan);
    s = pick(score(advanceTo(s, AZEF, 2), AZEF), MANEGARM);
    // The cost is paid, and the agenda has not reached the score area.
    expect(zone(s, MANEGARM)).toBe("corp:archives");
    expect(zone(s, AZEF)).not.toBe("corp:scoreArea");
    s = pick(pick(pick(s, "search"), "ice-wall-1"), "install-dest:hq");
    expect(isRezzed(s, "ice-wall-1")).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(zone(s, AZEF)).not.toBe("corp:scoreArea");
    return s;
  }

  it.skip("Azef Protocol: Word on the Street installed with Baz after the cost was paid adds nothing to the cost of an agenda installed this turn (ruling 4; filed, area 11, CR 1.16.10c: its additional cost is still taken)", () => {
    let s = scoreAzef("this turn");
    const { credits } = s.runner;
    const grip = s.runner.hand.length;
    s = pick(s, WORD);
    expect(s.corp.scoreArea).toEqual([AZEF]);
    expect(zone(s, WORD)).toBe("runner:installed");
    expect(s.runner.credits).toBe(credits - 2);
    // Word on the Street left the grip, then 2 meat damage; no card drawn.
    expect(s.runner.hand).toHaveLength(grip - 1 - 2);
  });

  it("Azef Protocol: Word on the Street installed that late is trashed for 4 credits and a card when the agenda was installed on an earlier turn (ruling 4)", () => {
    let s = scoreAzef("last turn");
    const { credits } = s.runner;
    const grip = s.runner.hand.length;
    const stack = s.runner.deck.length;
    const heap = s.runner.discardPile.length;
    s = pick(s, WORD);
    expect(s.corp.scoreArea).toEqual([AZEF]);
    expect(zone(s, WORD)).toBe("runner:heap");
    expect(s.runner.credits).toBe(credits - 2 + 4);
    expect(s.runner.deck).toHaveLength(stack - 1);
    // Word on the Street left the grip, 2 meat damage, 1 card drawn.
    expect(s.runner.hand).toHaveLength(grip - 1 - 2 + 1);
    expect(s.runner.discardPile).toHaveLength(heap + 3);
  });

  it.skip("Azef Protocol: control, Word on the Street installed before the score is part of the cost and is worth -1 to the Corp (ruling 4; filed, area 10, CR 8.1.4f: Word on the Street counts as rezzed in the Corp's score area)", () => {
    const s = pick(scoreAzef("this turn", true), "decline");
    expect(anyOrder(s.corp.scoreArea)).toEqual(anyOrder([WORD, AZEF]));
    // Azef Protocol's 2 points, less 1.
    expect(corpPoints(s)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Embedded Reporting
// ---------------------------------------------------------------------------

describe("Embedded Reporting (CR 10.13.1, 10.13.2)", () => {
  /** Score it with 3 advancement counters, beside a SanSan City Grid, rezzed or not. */
  function scoreWithThree(sansanRezzed: boolean): GameState {
    let s = game({ hq: ["embedded-reporting", "sansan-city-grid"] });
    s = corpInstall(s, "embedded-reporting-1", "new");
    s = corpInstall(s, "sansan-city-grid-1", {
      root: serverOf(s, "embedded-reporting-1"),
    });
    if (sansanRezzed) s = rez(s, "sansan-city-grid-1");
    s = score(advanceTo(s, "embedded-reporting-1", 3), "embedded-reporting-1");
    expect(s.corp.scoreArea).toEqual(["embedded-reporting-1"]);
    return s;
  }

  it("Embedded Reporting: its dividends count from the requirement SanSan City Grid lowered, so 3 advancement counters give 2 agenda counters (ruling 1)", () => {
    expect(agendaCounters(scoreWithThree(true), "embedded-reporting-1")).toBe(
      2,
    );
    // Control: the printed requirement of 3 leaves no excess.
    expect(agendaCounters(scoreWithThree(false), "embedded-reporting-1")).toBe(
      0,
    );
  });
});

// ---------------------------------------------------------------------------
// Eminent Domain
// ---------------------------------------------------------------------------

describe("Eminent Domain (CR 9.5.7b, 4.4.6b, 8.5.13d)", () => {
  const ED = "eminent-domain-1";

  /**
   * From HQ, with `credits`, use its ability on `cardId`, protecting HQ and
   * trashing nothing. It stops where the Corp splits the discount.
   */
  function expend(s: GameState, cardId: string, credits: number): GameState {
    s = goTo(s, "corp");
    s.corp.credits = credits; // the pool is what the ruling is about
    s = pick(pick(act(s, use), cardId), "install-dest:hq");
    expect(s.corp.credits).toBe(credits - 1);
    return s;
  }
  const use: Action = {
    type: "use_paid_ability",
    cardId: ED,
    abilityId: "eminent-expend",
  };

  /** Two Vanillas already protect HQ. */
  function twoIceOnHq(card: string): GameState {
    let s = game({ hq: ["eminent-domain", card, "vanilla", "vanilla"] });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    return corpInstall(s, "vanilla-2", { ice: "hq" });
  }

  it("Eminent Domain: trashed from HQ as a cost, it is already faceup in Archives when Logjam is rezzed, and Logjam counts its card type (ruling 1)", () => {
    let s = expend(game({ hq: ["eminent-domain", "logjam"] }), "logjam-1", 2);
    expect(s.corp.discardPile).toEqual([ED]);
    expect(s.cards[ED]!.faceup).toBe(true);
    expect(isRezzed(s, "logjam-1")).toBe(false);
    s = pick(s, "split-install:0");
    expect(isRezzed(s, "logjam-1")).toBe(true);
    expect(s.corp.credits).toBe(0);
    expect(counters(s, "logjam-1")).toBe(2);
    expect(
      engineIdView(s, "runner").servers.find((x) => x.id === "hq")!.ice,
    ).toMatchObject([{ id: "logjam-1", strength: 2 }]);

    // Control: rezzed the usual way, with no card in Archives.
    let c = corpInstall(game({ hq: ["logjam"] }), "logjam-1", { ice: "hq" });
    c = act(goTo(c, "runner"), { type: "basic_run", serverId: "hq" });
    c = take(pass(c), rezzes("logjam-1"));
    expect(c.corp.discardPile).toEqual([]);
    expect(counters(c, "logjam-1")).toBe(1);
  });

  it("Eminent Domain: when scored it may find an agenda, which is installed and stays facedown, but is revealed (ruling 2; CR 8.1.2c, 8.5.13d)", () => {
    let s = game({
      hq: ["eminent-domain"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hostile-takeover",
        "pad-campaign",
      ],
    });
    s = pick(installAndScore(s, ED, 3), "search");
    const { credits } = s.corp;
    const agenda = pick(pick(s, "hostile-takeover-1"), "new_remote");
    expect(inAServer(agenda, "hostile-takeover-1")).toBe(true);
    expect(isRezzed(agenda, "hostile-takeover-1")).toBe(false);
    expect(revealedToRunner(agenda)).toContain("hostile-takeover");
    expect(agenda.corp.credits).toBe(credits);

    // Control: a card that can be rezzed is, for free.
    const asset = pick(pick(s, "pad-campaign-1"), "new_remote");
    expect(inAServer(asset, "pad-campaign-1")).toBe(true);
    expect(isRezzed(asset, "pad-campaign-1")).toBe(true);
    expect(asset.corp.credits).toBe(credits);
  });

  it("Eminent Domain: from HQ it may install a card the Corp cannot pay to rez, which stays unrezzed and is revealed (ruling 3; CR 1.16.4b, 8.5.13d)", () => {
    const hydra = (credits: number) =>
      pick(
        expend(game({ hq: ["eminent-domain", "hydra"] }), "hydra-1", credits),
        "split-install:0",
      );
    const poor = hydra(1);
    expect(poor.corp.credits).toBe(0);
    expect(poor.servers.hq!.ice).toEqual(["hydra-1"]);
    expect(isRezzed(poor, "hydra-1")).toBe(false);
    expect(revealedToRunner(poor)).toContain("hydra");
    expect(poor.corp.discardPile).toEqual([ED]);

    // Control: 5 more credits pay the rest of the rez cost of 10.
    const rich = hydra(6);
    expect(rich.corp.credits).toBe(0);
    expect(isRezzed(rich, "hydra-1")).toBe(true);
  });

  it("Eminent Domain: the 5 credit discount may be split between the install cost and the rez cost (ruling 4; CR 1.16.2f)", () => {
    let s = expend(twoIceOnHq("ice-wall"), "ice-wall-1", 1);
    s = pick(s, "split-install:2");
    expect(s.corp.credits).toBe(0);
    expect(s.servers.hq!.ice).toHaveLength(3);
    expect(isRezzed(s, "ice-wall-1")).toBe(true);

    // Control: 2 to install Logjam and 6 to rez it, less 5 in all.
    let c = expend(twoIceOnHq("logjam"), "logjam-1", 4);
    c = pick(c, "split-install:2");
    expect(c.corp.credits).toBe(0);
    expect(c.servers.hq!.ice).toHaveLength(3);
    expect(isRezzed(c, "logjam-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// False Lead
// ---------------------------------------------------------------------------

describe("False Lead (CR 9.3.7b, 9.5.2f, 1.2.3)", () => {
  /** The Corp has False Lead scored, and forfeits it when the Runner has `clicks` left. */
  function forfeitAt(clicks: number): GameState {
    let s = game({ hq: ["false-lead"] });
    s = goTo(installAndScore(s, "false-lead-1", 3), "runner");
    while (s.runner.clicks > clicks) s = credit(goOnActing(s));
    // The Runner passes the window after their action; the Corp has priority.
    s = pass(s);
    expect(s.runner.clicks).toBe(clicks);
    expect(corpPoints(s)).toBe(1);
    s = take(s, uses("false-lead-1"));
    expect(s.removedFromGame).toContain("false-lead-1");
    expect(s.corp.scoreArea).toEqual([]);
    expect(corpPoints(s)).toBe(0);
    return s;
  }

  /** To the Runner's next action this turn, spending no click. */
  const goOnActing = (s: GameState) =>
    s.timingKey === "runner.takeAction"
      ? s
      : drive(s, (x) => x.timingKey === "runner.takeAction");

  it("False Lead: the Corp may forfeit it while the Runner has 1 click left, and the Runner keeps the click (ruling 1; outdated, see docs/cr-removed-rules.md)", () => {
    expect(forfeitAt(1).runner.clicks).toBe(1);
    // Control: with 2 left the same forfeit takes both.
    expect(forfeitAt(2).runner.clicks).toBe(0);
  });

  it("False Lead: it takes 2 clicks or none, never a single click (ruling 3)", () => {
    expect(forfeitAt(1).runner.clicks).toBe(1);
    expect(forfeitAt(3).runner.clicks).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Fujii Asset Retrieval
// ---------------------------------------------------------------------------

describe("Fujii Asset Retrieval (CR 1.17.7, 10.3.1c, 9.2.8)", () => {
  /**
   * The Runner, with an empty grip, steals Project Atlas (2 points), then
   * `second`, then Fujii Asset Retrieval (3 points).
   */
  function stealThree(second: string, points: number): GameState {
    const targets = ["project-atlas-1", second, "fujii-asset-retrieval-1"];
    let s = game({
      hq: [
        "project-atlas",
        second.replace(/-\d+$/, ""),
        "fujii-asset-retrieval",
      ],
    });
    for (const id of targets) s = corpInstall(s, id, "new");
    const steal = (x: GameState, id: string) => {
      x = startRun(goTo(x, "runner"), serverOf(x, id), "breach", null);
      x = act(x, { type: "access_card", cardId: id });
      return must(x, { type: "steal_agenda", cardId: id });
    };
    // Empty the grip, for the damage to flatline.
    s = runnerInstall(goTo(s, "runner"), "runner-program-1");
    s = steal(steal(s, targets[0]!), targets[1]!);
    expect(s.runner.hand).toEqual([]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(points);
    return steal(s, targets[2]!);
  }

  it("Fujii Asset Retrieval: stealing it for the seventh point wins at once, before its net damage (ruling 1)", () => {
    const won = getPublicView(stealThree("project-atlas-2", 4), "runner");
    expect(won).toMatchObject({
      done: true,
      winner: "runner",
      winReason: "runner_agenda",
    });
    expect(won.self.scorePoints).toBe(7);

    // Control: with 6 points after the steal, the damage flatlines the Runner.
    const lost = getPublicView(stealThree("hostile-takeover-1", 3), "runner");
    expect(lost).toMatchObject({
      done: true,
      winner: "corp",
      winReason: "flatline",
    });
  });
});

// ---------------------------------------------------------------------------
// Greenmail
// ---------------------------------------------------------------------------

describe("Greenmail (CR 1.16.1, 1.16.3, 8.2.5, 9.2.7b)", () => {
  const GREENMAIL = "greenmail-1";

  it("Greenmail: the credits it gives when forfeited come too late to pay the rest of Biawak's rez cost (ruling 1)", () => {
    /** The Runner approaches Biawak and passes; the Corp has priority. */
    const approach = (credits: number): GameState => {
      let s = game({ hq: ["biawak", "greenmail", "mavirus"] });
      // Mavirus gives the Corp something else to do in the approach window.
      s = rez(corpInstall(s, "mavirus-1", "new"), "mavirus-1");
      s = corpInstall(s, "biawak-1", { ice: "hq" });
      s = goTo(installAndScore(s, GREENMAIL, 2), "runner");
      s = act(s, { type: "basic_run", serverId: "hq" });
      s.corp.credits = credits; // the pool is what the ruling is about
      s = drive(s, (x) => x.timingKey === "run.approachPaw");
      s = pass(s);
      expect(s.timingKey).toBe("run.approachPaw");
      return s;
    };
    const poor = approach(0);
    expect(listed(poor, uses("mavirus-1"))).toBe(true);
    expect(listed(poor, rezzes("biawak-1"))).toBe(false);
    expect(applyAction(poor, { type: "rez_ice", cardId: "biawak-1" }).ok).toBe(
      false,
    );
    expect(poor.corp.scoreArea).toEqual([GREENMAIL]);
    expect(poor.corp.credits).toBe(0);

    // Control: 4 credits and the forfeit pay for it, then Greenmail gives 4.
    let rich = take(approach(4), rezzes("biawak-1"));
    if (rich.pendingChoice) rich = pick(rich, GREENMAIL);
    expect(isRezzed(rich, "biawak-1")).toBe(true);
    expect(rich.removedFromGame).toContain(GREENMAIL);
    expect(rich.corp.credits).toBe(4);
  });

  it("Greenmail: it gives the Corp no way to forfeit it; only another card's cost does (ruling 2; CR 8.2.5, 9.2.7b)", () => {
    let s = game({ hq: ["greenmail", "plutus"] });
    s = advanceTo(corpInstall(s, GREENMAIL, "new"), GREENMAIL, 2);
    const before = s.corp.credits;
    s = score(s, GREENMAIL);
    expect(s.corp.credits).toBe(before + 2);

    // A whole round: the rest of this turn, the Runner's, and into the next.
    const clicks = s.corp.clicks;
    let windows = 0;
    const noForfeit = (x: GameState) => {
      if (listed(x, ofType("pass_window"))) windows++;
      expect(listed(x, (a) => "cardId" in a && a.cardId === GREENMAIL)).toBe(
        false,
      );
      expect(optionIds(x).some((id) => id.includes(GREENMAIL))).toBe(false);
    };
    s = goTo(goTo(s, "runner", noForfeit), "corp", noForfeit);
    expect(windows).toBeGreaterThan(0);
    expect(s.corp.scoreArea).toEqual([GREENMAIL]);
    // The clicks left were spent for a credit each; nothing else came in.
    expect(s.corp.credits).toBe(before + 2 + clicks);

    // Control: forfeited for Plutus's additional cost, it gives 4 credits.
    s = rez(corpInstall(s, "plutus-1", "new"), "plutus-1");
    const { credits } = s.corp;
    if (s.pendingChoice) s = pick(s, GREENMAIL);
    expect(isRezzed(s, "plutus-1")).toBe(true);
    expect(s.removedFromGame).toContain(GREENMAIL);
    expect(s.corp.credits).toBe(credits + 4);
  });
});

// ---------------------------------------------------------------------------
// Hybrid Release
// ---------------------------------------------------------------------------

describe("Hybrid Release (CR 1.17.6, 9.2.8b, 9.2.7c)", () => {
  const HYBRID = "hybrid-release-1";

  /**
   * PAD Campaign and Ice Wall are discarded facedown at the end of a turn,
   * Vanilla protects HQ, and Hybrid Release has just been scored with 3
   * credits left.
   */
  function scored(hermes: boolean): GameState {
    let s = game({
      hq: ["hybrid-release", "pad-campaign", "ice-wall", "vanilla", "enigma"],
      grip: hermes ? ["hermes"] : [],
    });
    s = corpInstall(s, HYBRID, "new");
    s = act(s, { type: "basic_draw" });
    s = act(s, { type: "basic_draw" });
    s = drive(s, (x) => x.timingKey === "corp.discard");
    s = take(s, ofType("discard_to_hand_size"));
    s = pick(pick(s, "pad-campaign-1"), "ice-wall-1");
    s = goTo(s, "runner");
    for (const id of ["pad-campaign-1", "ice-wall-1"]) {
      expect(zone(s, id)).toBe("corp:archives");
      expect(s.cards[id]!.faceup ?? false).toBe(false);
    }
    if (hermes) s = runnerInstall(s, "hermes-1");
    s = corpInstall(goTo(s, "corp"), "vanilla-1", { ice: "hq" });
    s = advanceTo(s, HYBRID, 2);
    s.corp.credits = 3; // the pool ruling 2 is about
    return score(s, HYBRID);
  }

  it.skip("Hybrid Release: the Corp installs its card first, and Hermes may then add that card to HQ (ruling 1; filed, area 11, CR 9.2.8b: Hermes is asked at once and Hybrid Release's install is never offered)", () => {
    let s = scored(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(pick(pick(s, "install"), "pad-campaign-1"), "new_remote");
    expect(inAServer(s, "pad-campaign-1")).toBe(true);
    expect(isRezzed(s, "pad-campaign-1")).toBe(false);
    // No window in between: the Runner's choice is already open.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(listed(s, ofType("pass_window"))).toBe(false);
    expect(optionIds(s)).toHaveLength(2);
    s = pick(s, "pad-campaign-1");
    expect(zone(s, "pad-campaign-1")).toBe("corp:hq");
    expect(inAServer(s, "vanilla-1")).toBe(true);
  });

  it.skip("Hybrid Release: control, when the Corp declines, Hermes has only the card that was already installed (ruling 1; filed, area 11, CR 9.2.8b: Hybrid Release's install is never offered)", () => {
    let s = scored(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "decline");
    // The Runner may not even be asked, with one card to add.
    if (s.pendingChoice) {
      expect(optionIds(s)).toHaveLength(1);
      s = pick(s, "vanilla-1");
    }
    expect(zone(s, "vanilla-1")).toBe("corp:hq");
    expect(zone(s, "pad-campaign-1")).toBe("corp:archives");
  });

  it("Hybrid Release: installing ice with it costs 1 credit for each piece of ice already protecting the server, and does not rez it (ruling 2; CR 1.16.4a, 8.5.11a)", () => {
    const s = pick(pick(scored(false), "install"), "ice-wall-1");
    const onHq = pick(s, "install-dest:hq");
    expect(onHq.corp.credits).toBe(2);
    expect(anyOrder(onHq.servers.hq!.ice)).toEqual(
      anyOrder(["ice-wall-1", "vanilla-1"]),
    );
    expect(isRezzed(onHq, "ice-wall-1")).toBe(false);
    // Control: no ice protects R&D.
    const onRd = pick(s, "install-dest:rd");
    expect(onRd.corp.credits).toBe(3);
    expect(onRd.servers.rd!.ice).toEqual(["ice-wall-1"]);
  });

  it("Hybrid Release: the Corp may trash the ice already on the server as part of that install, which lowers its cost (ruling 3; CR 8.5.6b)", () => {
    const s = pick(pick(scored(false), "install"), "ice-wall-1");
    const trashed = pick(pick(s, "install-dest-trash:hq"), "vanilla-1");
    expect(trashed.pendingChoice).toBeNull();
    expect(zone(trashed, "vanilla-1")).toBe("corp:archives");
    expect(trashed.servers.hq!.ice).toEqual(["ice-wall-1"]);
    expect(trashed.corp.credits).toBe(3);
    // Control: trashing nothing, both stay, for 1 credit.
    const kept = pick(s, "install-dest:hq");
    expect(inAServer(kept, "vanilla-1")).toBe(true);
    expect(kept.servers.hq!.ice).toHaveLength(2);
    expect(kept.corp.credits).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Kingmaking
// ---------------------------------------------------------------------------

describe("Kingmaking (CR 1.2.1: the printed text)", () => {
  it("Kingmaking: the Corp may draw any number of cards from 0 to 3, and with 0 it may still add an agenda from HQ to its score area (ruling 1)", () => {
    const s = installAndScore(
      game({ hq: ["kingmaking", "hostile-takeover"] }),
      "kingmaking-1",
      4,
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toHaveLength(4);
    const hq = [...s.corp.hand];
    const rd = [...s.corp.deck];
    for (const n of [0, 1, 2, 3]) {
      const drawn = pick(s, `draw-up-to:${n}`);
      expect(drawn.corp.deck).toEqual(rd.slice(n));
      expect(anyOrder(drawn.corp.hand)).toEqual(
        anyOrder([...hq, ...rd.slice(0, n)]),
      );
      expect(optionIds(drawn)).toContain("score-hq:hostile-takeover-1");
    }
    const added = pick(pick(s, "draw-up-to:0"), "score-hq:hostile-takeover-1");
    expect(anyOrder(added.corp.scoreArea)).toEqual(
      anyOrder(["kingmaking-1", "hostile-takeover-1"]),
    );
    expect(corpPoints(added)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Lightning Laboratory
// ---------------------------------------------------------------------------

describe("Lightning Laboratory (CR 1.15.2e, 1.2.4, 9.12.2a, 9.6.5b)", () => {
  const LAB = "lightning-laboratory-1";

  /**
   * It is scored, `ice` protects one new remote (first is innermost), and the
   * Runner runs there: the Corp is asked about the counter.
   */
  function runOn(ice: string[], grip: string[] = []) {
    const ids = ice.map((defId, i) => {
      const n = ice.slice(0, i + 1).filter((x) => x === defId).length;
      return `${defId}-${n}`;
    });
    let s = game({ hq: ["lightning-laboratory", ...ice], grip });
    s = nextCorpTurn(installAndScore(s, LAB, 4));
    expect(agendaCounters(s, LAB)).toBe(1);
    s = iceNewRemote(s, ids[0]!);
    const remote = serverOf(s, ids[0]!);
    for (const id of ids.slice(1)) s = corpInstall(s, id, { ice: remote });
    s = act(goTo(s, "runner"), { type: "basic_run", serverId: remote });
    return { s, remote, ids };
  }

  /** Spend the counter and rez `ids`, for free. */
  function rezWith(s: GameState, ...ids: string[]): GameState {
    const { credits } = s.corp;
    // "You may": the Corp is asked, and may keep the counter.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Decline",
      "Remove 1 agenda counter: rez up to 2 ice ignoring costs",
    ]);
    s = pick(s, "lightning-spend");
    // The Corp rezzes, so the Corp picks which ice.
    expect(s.pendingChoice?.chooser).toBe("corp");
    for (const id of ids) s = pick(s, `rez-protecting:${id}`);
    if (s.pendingChoice) s = pick(s, "done-rez-protecting");
    expect(agendaCounters(s, LAB)).toBe(0);
    for (const id of ids) expect(isRezzed(s, id)).toBe(true);
    expect(s.corp.credits).toBe(credits);
    return s;
  }

  const rezzedAt = (s: GameState, remote: ServerId) =>
    s.servers[remote]!.ice.filter((id) => isRezzed(s, id));

  const endRun = (s: GameState) => drive(s, (x) => !x.run);

  it("Lightning Laboratory: as the turn ends it derezzes as many of the 2 pieces of ice as it can, here only 1 (ruling 1; CR 1.15.2e, 1.2.4)", () => {
    const one = runOn(["vanilla", "ice-wall"]);
    let s = endRun(rezWith(one.s, "vanilla-1"));
    expect(rezzedAt(s, one.remote)).toEqual(["vanilla-1"]);
    s = goTo(s, "corp");
    expect(rezzedAt(s, one.remote)).toEqual([]);
    expect(s.servers[one.remote]!.ice).toHaveLength(2);
  });

  it("Lightning Laboratory: with its ice derezzed earlier in the turn, there is nothing to derez and the turn ends (ruling 1; CR 1.2.4)", () => {
    const { s: asked, remote } = runOn(["vanilla"], ["emergency-shutdown"]);
    let s = endRun(rezWith(asked, "vanilla-1"));
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = passRun(startRun(s, "hq", "breach", null));
    s = play(s, "emergency-shutdown-1");
    if (s.pendingChoice) s = pick(s, "vanilla-1");
    expect(rezzedAt(s, remote)).toEqual([]);
    expect(s.activeSide).toBe("runner");
    let asks = 0;
    s = goTo(s, "corp", (x) => {
      if (optionIds(x).some((id) => id.startsWith("derez"))) asks++;
    });
    expect(asks).toBe(0);
    expect(s.servers[remote]!.ice).toEqual(["vanilla-1"]);
  });

  it("Lightning Laboratory: control, with 3 rezzed pieces of ice exactly 2 are derezzed as the turn ends (ruling 1)", () => {
    const { s: asked, remote } = runOn(["vanilla", "ice-wall", "enigma"]);
    let s = rezWith(asked, "vanilla-1", "ice-wall-1");
    // The Runner approaches Enigma, and the Corp pays to rez it.
    s = endRun(take(pass(s), rezzes("enigma-1")));
    expect(rezzedAt(s, remote)).toHaveLength(3);
    s = goTo(s, "corp");
    expect(rezzedAt(s, remote)).toHaveLength(1);
    expect(s.servers[remote]!.ice).toHaveLength(3);
  });

  it("Lightning Laboratory: two copies of Echo it rezzes together each see both rezzes, for 2 power counters each (ruling 2; CR 9.12.2a, 9.6.5b, 9.6.4b)", () => {
    const { s: asked } = runOn(["echo", "echo"]);
    const s = rezWith(asked, "echo-1", "echo-2");
    expect([power(s, "echo-1"), power(s, "echo-2")]).toEqual([2, 2]);

    // Control: a lone Echo sees only its own rez.
    const alone = rezWith(runOn(["echo"]).s, "echo-1");
    expect(power(alone, "echo-1")).toBe(1);
  });

  it("Lightning Laboratory: control, Echo rezzed one after the other gives the first 2 power counters and the second 1 (ruling 2; CR 9.1.7, 9.6.5b)", () => {
    // The counter rezzes the inner one; the Corp pays for the outer one after.
    const { s: asked } = runOn(["echo", "echo"]);
    let s = rezWith(asked, "echo-1");
    s = take(pass(s), rezzes("echo-2"));
    expect(isRezzed(s, "echo-2")).toBe(true);
    expect(power(s, "echo-1")).toBe(2);
    expect(power(s, "echo-2")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Lotus Haze
// ---------------------------------------------------------------------------

describe("Lotus Haze (CR 9.10.1, 4.6.6b, 4.6.8b, 8.5.12)", () => {
  const HAZE = "lotus-haze-1";
  const GRID = "tranquility-home-grid-1";
  const MANEGARM = "manegarm-skunkworks-1";
  const SANSAN = "sansan-city-grid-1";
  const PADC = "pad-campaign-1";
  const MAVIRUS = "mavirus-1";

  /** Lotus Haze is scored with its 3 counters; the Corp's next turn begins. */
  function hazeScored(hq: string[], grip: string[] = []): GameState {
    const s = installAndScore(
      game({ hq: ["lotus-haze", ...hq], grip }),
      HAZE,
      4,
    );
    expect(agendaCounters(s, HAZE)).toBe(3);
    return nextCorpTurn(s);
  }

  /** Install an upgrade in a new remote and rez it. */
  const rezzedRemote = (s: GameState, id: string) =>
    rez(corpInstall(s, id, "new"), id);

  /** Use Lotus Haze on `upgrade`; the destination is still to choose. */
  function haze(s: GameState, upgrade: string): GameState {
    s = act(s, {
      type: "use_paid_ability",
      cardId: HAZE,
      abilityId: "lotus-haze-move",
    });
    return pick(s, `pick-upgrade:${upgrade}`);
  }

  /** The servers offered for the upgrade `haze` moves. */
  const destinations = (s: GameState): string[] =>
    optionIds(s).map((id) => id.slice(id.lastIndexOf(":") + 1));

  const moveTo = (s: GameState, server: ServerId) => {
    const option = optionIds(s).find((id) => id.endsWith(`:${server}`));
    if (!option) throw new Error(`cannot move to ${server}`);
    return pick(s, option);
  };

  const root = (s: GameState, server: ServerId) => s.servers[server]!.root;

  /**
   * A run with Light the Fire!: Mavirus is rezzed alone in one remote, PAD
   * Campaign in another. The Runner runs the first or the second, and the
   * Corp has priority before the run reaches the server.
   */
  function lightTheFire(attack: "mavirus" | "pad") {
    let s = hazeScored(
      ["mavirus", "pad-campaign"],
      ["light-the-fire", "fermenter"],
    );
    s = rezzedRemote(s, MAVIRUS);
    s = corpInstall(s, PADC, "new");
    const a = serverOf(s, MAVIRUS);
    const b = serverOf(s, PADC);
    s = runnerInstall(goTo(s, "runner"), "fermenter-1");
    s = runnerInstall(s, "light-the-fire-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "light-the-fire-1",
      abilityId: "ltf-run",
      serverId: attack === "mavirus" ? a : b,
    });
    s = pass(s);
    expect(s.run).not.toBeNull();
    expect(virus(s)).toBe(1);
    return { s, a, b };
  }
  const virus = (s: GameState) => s.cards["fermenter-1"]!.virusCounters ?? 0;

  it("Lotus Haze: Mavirus moved out of the server Light the Fire! attacks has its ability back at once (ruling 1; CR 9.10.1, 9.3.2c, 9.12.1d)", () => {
    const { s: running, b } = lightTheFire("mavirus");
    expect(listed(running, uses(MAVIRUS))).toBe(false);
    let s = moveTo(haze(running, MAVIRUS), b);
    expect(anyOrder(root(s, b))).toEqual(anyOrder([PADC, MAVIRUS]));
    expect(s.run).not.toBeNull();
    s = take(s, uses(MAVIRUS));
    expect(virus(s)).toBe(0);
    expect(zone(s, MAVIRUS)).toBe("corp:archives");
  });

  it("Lotus Haze: Mavirus moved into the server Light the Fire! attacks loses its ability, and is trashed with the rest of the root (ruling 1; CR 9.10.1, 9.3.2c, 9.12.1d)", () => {
    const { s: running, b } = lightTheFire("pad");
    expect(listed(running, uses(MAVIRUS))).toBe(true);
    let s = moveTo(haze(running, MAVIRUS), b);
    expect(anyOrder(root(s, b))).toEqual(anyOrder([PADC, MAVIRUS]));
    expect(listed(s, uses(MAVIRUS))).toBe(false);
    s = passRun(s);
    expect(zone(s, MAVIRUS)).toBe("corp:archives");
    expect(zone(s, PADC)).toBe("corp:archives");
    expect(virus(s)).toBe(1);
  });

  /**
   * A rezzed Tranquility Home Grid alone in remote `a`, and remote `b` with
   * ice and an empty root, at the start of a later Corp turn.
   */
  function gridAndEmptyRemote() {
    let s = hazeScored([
      "tranquility-home-grid",
      "ice-wall",
      "pad-campaign",
      "mavirus",
      "rashida-jaheem",
    ]);
    s = rezzedRemote(s, GRID);
    s = iceNewRemote(s, "ice-wall-1");
    const a = serverOf(s, GRID);
    const b = serverOf(s, "ice-wall-1");
    return { s: nextCorpTurn(s), a, b };
  }

  /** Whether the Grid has just asked for its 2 credits or 1 card. */
  const gridAsks = (s: GameState) =>
    s.pendingChoice?.sourceId === GRID &&
    s.pendingChoice.chooser === "corp" &&
    optionIds(s).length === 2;

  it.skip("Lotus Haze: Tranquility Home Grid moved after it triggered in one server triggers again for the first install in the root of the next (ruling 2; filed, area 10, CR 9.3.2b, 4.6.6i: it does not trigger a second time that turn)", () => {
    const { s: ready, a, b } = gridAndEmptyRemote();
    let s = corpInstall(ready, PADC, { root: a });
    expect(gridAsks(s)).toBe(true);
    s = pick(s, "credits");
    s = moveTo(haze(s, GRID), b);
    s = corpInstall(s, "rashida-jaheem-1", { root: b });
    expect(gridAsks(s)).toBe(true);
    const { credits } = s.corp;
    expect(pick(s, "credits").corp.credits).toBe(credits + 2);
  });

  it("Lotus Haze: control, the moved Tranquility Home Grid triggers for the first install this turn in its new server's root when it had not triggered yet (ruling 2; CR 4.6.6i, 9.3.2b)", () => {
    const { s: ready, b } = gridAndEmptyRemote();
    // First install in that root comes after the move (and after an action,
    // so that a paid ability window is open).
    let s = moveTo(haze(credit(ready), GRID), b);
    s = corpInstall(s, "rashida-jaheem-1", { root: b });
    expect(gridAsks(s)).toBe(true);
  });

  it.skip("Lotus Haze: control, an install in the new server's root before the move was the first one there, so the next does not trigger the moved Tranquility Home Grid (ruling 2; filed, area 10, CR 9.3.2b: it triggers)", () => {
    const { s: ready, b } = gridAndEmptyRemote();
    let s = corpInstall(ready, MAVIRUS, { root: b });
    s = moveTo(haze(s, GRID), b);
    s = corpInstall(s, "rashida-jaheem-1", { root: b });
    expect(inAServer(s, "rashida-jaheem-1")).toBe(true);
    expect(s.pendingChoice).toBeNull();
  });

  it.skip("Lotus Haze: a region cannot move to a server whose root already has a region (ruling 3; filed, area 10, CR 3.6.5e: that server is offered, and both regions end up in it)", () => {
    let s = hazeScored([
      "tranquility-home-grid",
      "sansan-city-grid",
      "pad-campaign",
    ]);
    s = rezzedRemote(s, GRID);
    s = corpInstall(s, SANSAN, "new");
    s = corpInstall(s, PADC, "new");
    const offered = haze(s, GRID);
    expect(destinations(offered)).toContain(serverOf(s, PADC));
    expect(destinations(offered)).not.toContain(serverOf(s, SANSAN));
    expect(inAServer(offered, SANSAN)).toBe(true);
  });

  it("Lotus Haze: control, the same region moves to a server with no region in its root (ruling 3; CR 3.6.5e)", () => {
    let s = hazeScored(["tranquility-home-grid", "pad-campaign"]);
    s = rezzedRemote(s, GRID);
    s = corpInstall(s, PADC, "new");
    const b = serverOf(s, PADC);
    s = moveTo(haze(s, GRID), b);
    expect(anyOrder(root(s, b))).toEqual(anyOrder([PADC, GRID]));
    expect(isRezzed(s, GRID)).toBe(true);
    expect(agendaCounters(s, HAZE)).toBe(2);
  });

  it.skip("Lotus Haze: an upgrade that is remote server only cannot move to a central server (ruling 4; filed, area 10, CR 8.5.12: HQ, R&D and Archives are offered)", () => {
    let s = hazeScored(["tranquility-home-grid", "pad-campaign"]);
    s = rezzedRemote(s, GRID);
    s = corpInstall(s, PADC, "new");
    expect(destinations(haze(s, GRID))).toEqual([serverOf(s, PADC)]);
  });

  it("Lotus Haze: control, an upgrade with no such limit can move to the root of HQ (ruling 4; CR 8.5.12)", () => {
    let s = rezzedRemote(hazeScored(["manegarm-skunkworks"]), MANEGARM);
    s = moveTo(haze(s, MANEGARM), "hq");
    expect(root(s, "hq")).toEqual([MANEGARM]);
    expect(isRezzed(s, MANEGARM)).toBe(true);
  });

  it("Lotus Haze: the move is not an install, so no card in the new root may be trashed for it (ruling 5; CR 8.5.6a, 4.6.6b)", () => {
    let s = hazeScored(["manegarm-skunkworks", "pad-campaign", "mavirus"]);
    s = rezzedRemote(s, MANEGARM);
    s = corpInstall(s, PADC, "new");
    const b = serverOf(s, PADC);
    s = goTo(s, "corp");
    // Control: an upgrade installed there from HQ may trash cards first.
    expect(
      listed(
        s,
        (a) =>
          a.type === "basic_install" &&
          a.cardId === MAVIRUS &&
          a.trashFirst === true &&
          a.destination.kind === "remote_root" &&
          a.destination.serverId === b,
      ),
    ).toBe(true);
    s = corpInstall(s, MAVIRUS, { root: b });
    const archives = [...s.corp.discardPile];
    s = moveTo(haze(s, MANEGARM), b);
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(root(s, b))).toEqual(anyOrder([PADC, MAVIRUS, MANEGARM]));
    expect(s.corp.discardPile).toEqual(archives);
  });

  it("Lotus Haze: the upgrade moves only to a server that already exists, not to a new remote (ruling 6; CR 4.6.8b)", () => {
    let s = hazeScored(["manegarm-skunkworks", "pad-campaign", "mavirus"]);
    s = rezzedRemote(s, MANEGARM);
    s = corpInstall(s, PADC, "new");
    const b = serverOf(s, PADC);
    // Control: an upgrade in HQ can be installed in a new remote.
    expect(
      listed(
        goTo(s, "corp"),
        (a) =>
          a.type === "basic_install" &&
          a.cardId === MAVIRUS &&
          a.destination.kind === "new_remote",
      ),
    ).toBe(true);
    const before = remotes(s).length;
    s = haze(s, MANEGARM);
    expect(anyOrder(destinations(s))).toEqual(
      anyOrder(["hq", "rd", "archives", b]),
    );
    s = moveTo(s, b);
    expect(remotes(s).length).toBeLessThanOrEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Méliès City Luxury Line
// ---------------------------------------------------------------------------

describe("Méliès City Luxury Line (CR 1.17.3d, 7.1.2)", () => {
  const MELIES = "melies-city-luxury-line-1";

  /** The Runner accesses it from the top of R&D, with `clicks` left. */
  function access(clicks: number): GameState {
    let s = game({ rd: ["hedge-fund", "melies-city-luxury-line"] });
    s = goTo(s, "runner");
    while (s.runner.clicks > clicks + 1) {
      s = drive(credit(s), (x) => x.timingKey === "runner.takeAction");
    }
    expect(s.corp.deck[0]).toBe(MELIES);
    s = take(startRun(s, "rd", "breach", null), ofType("access_card"));
    expect(s.runner.clicks).toBe(clicks);
    unseen(s);
    return s;
  }

  /** The Corp and a spectator have been shown nothing. */
  function unseen(s: GameState): void {
    for (const viewer of ["corp", "spectator"] as const) {
      const view = engineIdView(s, viewer);
      expect(view.run?.accessingCardId ?? null).toBeNull();
      expect(view.reveals).toEqual([]);
      expect(JSON.stringify(view)).not.toContain(MELIES);
    }
  }

  /** Not stolen, still on top of R&D, and the Corp has learned nothing. */
  function leftInRd(s: GameState): void {
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.deck[0]).toBe(MELIES);
    unseen(s);
  }

  it("Méliès City Luxury Line: accessed from R&D and not stolen, for want of a click or by choice, it stays there and only the Runner has seen it (ruling 1)", () => {
    const byChoice = access(2);
    expect(listed(byChoice, ofType("steal_agenda"))).toBe(true);
    expect(engineIdView(byChoice, "runner").run?.accessingCardId).toBe(MELIES);
    leftInRd(take(byChoice, ofType("finish_access")));
    // With no click the Runner has nothing to choose, and the access ends.
    const noClicks = access(0);
    expect(listed(noClicks, ofType("steal_agenda"))).toBe(false);
    leftInRd(noClicks);

    // Control: for the click it is stolen, and both players see it.
    const stolen = take(access(2), ofType("steal_agenda"));
    expect(stolen.runner.clicks).toBe(1);
    expect(stolen.runner.scoreArea).toEqual([MELIES]);
    for (const viewer of ["corp", "runner"] as const) {
      expect(JSON.stringify(engineIdView(stolen, viewer))).toContain(MELIES);
    }
  });
});
