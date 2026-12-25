/**
 * Dividends (CR 10.13.1, 10.13.2): "When you score this agenda, place N
 * agenda counters on it for each hosted advancement counter past its
 * advancement requirement." What happens when the requirement was raised,
 * when another ability is pending on the same score, when the agenda is
 * scored outside the Corp's usual window, and when it is not scored at all.
 *
 * The four agendas with dividends each need 3 advancement counters. Every
 * position is played with the game builder (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  type Deal,
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const INGATAN = "project-ingatan-1";
const BOOKS = "off-the-books-1";
const REPORTING = "embedded-reporting-1";
const SERICULTURE = "sericulture-expansion-1";
const HOSTILE = "hostile-takeover-1";
const TITAN = "titan-transnational-investing-in-your-future";

const hedgeFunds = (n: number) => Array<string>(n).fill("hedge-fund");

/** A game whose Corp identity does nothing here, so no other choice opens. */
const deal = (cards: Deal) =>
  newGame({ corpIdentity: "nbn-making-news", rd: hedgeFunds(30), ...cards });

const agendaCounters = (s: GameState, id: string) =>
  s.cards[id]!.agendaCounters ?? 0;

/** The Corp's score, as its own view shows it. */
const corpPoints = (s: GameState) => engineIdView(s, "corp").self.scorePoints;

const optionIds = (s: GameState) =>
  s.pendingChoice?.options.map((o) => o.id) ?? [];

const pick = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });

/** Advance `id` to `n` advancement counters, over as many Corp turns as it takes. */
function advanceTo(s: GameState, id: string, n: number): GameState {
  while ((s.cards[id]!.advancementCounters ?? 0) < n) {
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    s = s.corp.clicks > 0 ? advance(s, id) : toCorpAction(endTurn(s));
  }
  return s;
}

/** End the Corp's turn, stopping where a choice opens, or in the Runner's turn. */
function endCorpTurn(s: GameState): GameState {
  while (s.activeSide === "corp" && s.corp.clicks > 0 && !s.pendingChoice) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return walk(s, (x) => !!x.pendingChoice || x.activeSide === "runner");
}

/** The Corp's turn ends and it is offered nothing. */
function expectNothingOffered(s: GameState) {
  s = endCorpTurn(s);
  expect(optionIds(s)).toEqual([]);
  expect(s.activeSide).toBe("runner");
}

describe("Dividends counts past the requirement the agenda had as it began to be scored (CR 10.13.2, 1.17.3a)", () => {
  /** Project Ingatan with `counters` advancement counters, The Source installed or not. */
  function ingatan(counters: number, source: boolean): GameState {
    let s = deal({ hq: ["project-ingatan"], grip: ["the-source"] });
    s = endTurn(corpInstall(s, INGATAN, "new"));
    if (source) s = runnerInstall(s, "the-source-1");
    return advanceTo(toCorpAction(endTurn(s)), INGATAN, counters);
  }

  it("with The Source installed, 3 advancement counters are not enough to score, 4 give no agenda counter and 5 give one, though The Source is trashed by the score", () => {
    expect(() => score(ingatan(3, true), INGATAN)).toThrow(
      /not a legal action/,
    );
    for (const [counters, gained] of [
      [4, 0],
      [5, 1],
    ] as const) {
      const s = score(ingatan(counters, true), INGATAN);
      expect(s.corp.scoreArea).toEqual([INGATAN]);
      expect(s.runner.discardPile).toContain("the-source-1");
      expect(agendaCounters(s, INGATAN), `${counters} counters`).toBe(gained);
    }
  });

  it("control: without The Source, 3 advancement counters give no agenda counter, 4 give one and 5 give two", () => {
    for (const [counters, gained] of [
      [3, 0],
      [4, 1],
      [5, 2],
    ] as const) {
      const s = score(ingatan(counters, false), INGATAN);
      expect(agendaCounters(s, INGATAN), `${counters} counters`).toBe(gained);
    }
  });

  /** One Project Ingatan scored with no excess; a second one installed and advanced. */
  function secondIngatan(counters: number, jam: boolean): GameState {
    let s = deal({
      hq: ["project-ingatan", "project-ingatan"],
      grip: ["traffic-jam"],
    });
    s = toCorpAction(installAndScore(s, INGATAN));
    s = corpInstall(s, "project-ingatan-2", "new");
    s = endTurn(s);
    if (jam) s = play(s, "traffic-jam-1");
    return advanceTo(toCorpAction(endTurn(s)), "project-ingatan-2", counters);
  }

  it("with Traffic Jam in play and one Project Ingatan scored, a second one needs 4 advancement counters, and 5 give it exactly one agenda counter", () => {
    expect(() => score(secondIngatan(3, true), "project-ingatan-2")).toThrow(
      /not a legal action/,
    );
    const s = score(secondIngatan(5, true), "project-ingatan-2");
    expect(s.corp.scoreArea).toHaveLength(2);
    expect(s.runner.discardPile).toContain("traffic-jam-1");
    expect(agendaCounters(s, "project-ingatan-2")).toBe(1);
    expect(agendaCounters(s, INGATAN)).toBe(0);
  });

  it("control: without Traffic Jam, a second Project Ingatan with 5 advancement counters gets two agenda counters", () => {
    const s = score(secondIngatan(5, false), "project-ingatan-2");
    expect(agendaCounters(s, "project-ingatan-2")).toBe(2);
  });
});

describe("Titan Transnational and Dividends trigger on the same score (CR 9.2.8d, 9.2.8e, 10.13.1)", () => {
  /** As Titan, score `agenda` with `counters` advancement counters. */
  function titanScores(agenda: string, counters: number): GameState {
    let s = deal({ corpIdentity: TITAN, hq: [agenda] });
    s = corpInstall(s, `${agenda}-1`, "new");
    return score(advanceTo(s, `${agenda}-1`, counters), `${agenda}-1`);
  }

  it("with 1 advancement counter to spare, Off the Books gets one agenda counter from Dividends and one from Titan", () => {
    const s = takeOffer(titanScores("off-the-books", 4));
    expect(agendaCounters(s, BOOKS)).toBe(2);
  });

  it("when the Corp declines Titan's counter, Dividends still places its own", () => {
    const s = declineOffer(titanScores("off-the-books", 4));
    expect(agendaCounters(s, BOOKS)).toBe(1);
  });

  it("with exactly 3 advancement counters, Off the Books gets only Titan's counter, and its ability is offered as that same turn's discard phase ends", () => {
    let s = takeOffer(titanScores("off-the-books", 3));
    expect(agendaCounters(s, BOOKS)).toBe(1);
    s = endCorpTurn(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(BOOKS);
  });

  it("control: with exactly 3 advancement counters and Titan declined, there is no counter and nothing is offered as the discard phase ends", () => {
    const s = declineOffer(titanScores("off-the-books", 3));
    expect(agendaCounters(s, BOOKS)).toBe(0);
    expectNothingOffered(s);
  });

  it("with 1 advancement counter to spare, Embedded Reporting gets two agenda counters from Dividends 2 and one from Titan", () => {
    const s = takeOffer(titanScores("embedded-reporting", 4));
    expect(agendaCounters(s, REPORTING)).toBe(3);
  });
});

describe("Tucana finds Archer as an agenda with dividends is scored (CR 9.6.10, 9.2.8d, 8.2.5)", () => {
  const ARCHER = "archer-1";

  /**
   * Off the Books was just scored from Tucana's server with 4 advancement
   * counters: its Dividends 1 and Tucana's search are both pending.
   */
  function scoreBesideTucana(): GameState {
    let s = deal({
      hq: ["off-the-books", "tucana"],
      rd: [...hedgeFunds(6), "archer", ...hedgeFunds(12)],
    });
    s = corpInstall(s, BOOKS, "new");
    s = corpInstall(s, "tucana-1", { root: serverOf(s, BOOKS) });
    s = toCorpAction(endTurn(rez(s, "tucana-1")));
    return score(advanceTo(s, BOOKS, 4), BOOKS);
  }

  /** The Corp orders its pending abilities, if it is asked, `card` first. */
  const orderFirst = (s: GameState, card: string) =>
    optionIds(s).some((id) => id.startsWith("trigger:"))
      ? step(s, optionFor(s, card))
      : s;

  /** Tucana installs Archer in a new remote, up to the offer to forfeit. */
  function tucanaFindsArcher(s: GameState): GameState {
    s = pick(s, "search");
    s = pick(s, `choose-card:${ARCHER}`);
    s = pick(s, "install-dest:__new_remote__");
    return pick(s, "split-install:0");
  }

  it("when the Corp uses Tucana first and forfeits the agenda just scored to rez Archer, its Dividends never resolves and nothing is offered later", () => {
    let s = orderFirst(scoreBesideTucana(), "Tucana");
    s = tucanaFindsArcher(s);
    s = pick(s, `rez-additional:${BOOKS}`);
    expect(s.cards[ARCHER]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual([]);
    expect(corpPoints(s)).toBe(0);
    expect(s.cards[BOOKS]!.zone).toBe("removed-from-game");
    expect(agendaCounters(s, BOOKS)).toBe(0);
    expectNothingOffered(s);
  });

  it.skip("control: the Corp may resolve Dividends first, for one agenda counter, and then forfeit the agenda to Tucana's Archer (filed, area 11)", () => {
    let s = orderFirst(scoreBesideTucana(), "Off the Books");
    expect(agendaCounters(s, BOOKS), "Dividends resolved first").toBe(1);
    s = tucanaFindsArcher(orderFirst(s, "Tucana"));
    s = pick(s, `rez-additional:${BOOKS}`);
    expect(s.cards[ARCHER]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual([]);
  });

  it.skip("control: when the Corp uses Tucana first and declines to forfeit, Archer stays unrezzed and Dividends still places one agenda counter (filed, area 11, CR 1.16.10a, 9.2.8e)", () => {
    let s = orderFirst(scoreBesideTucana(), "Tucana");
    s = pick(tucanaFindsArcher(s), "rez-decline");
    expect(s.cards[ARCHER]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toEqual([BOOKS]);
    expect(agendaCounters(s, BOOKS)).toBe(1);
  });
});

describe("two agendas with dividends trigger as the same discard phase ends (CR 5.6.3d, 9.2.8d)", () => {
  const ICE = "ice-wall-1";

  /** Answers what opens on the way: declines each offer before the last turn. */
  const answer = (x: GameState) =>
    optionIds(x).find((id) => id === "continue" || id === "decline");

  /** End the Corp's turn and play the Runner's passively, to the Corp's next action. */
  function nextCorpTurn(s: GameState): GameState {
    const until = (at: string) => (x: GameState) =>
      !x.pendingChoice && x.timingKey === at;
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, until("runner.takeAction"), { answer });
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    return walk(s, until("corp.takeAction"), { answer });
  }

  /**
   * Project Ingatan and Sericulture Expansion are scored, each with one
   * agenda counter. Hostile Takeover is in Archives and Ice Wall protects
   * HQ. Returns as the Corp's discard phase ends, at its first choice.
   */
  function bothPending(): GameState {
    let s = deal({
      hq: [
        "project-ingatan",
        "sericulture-expansion",
        "ice-wall",
        ...hedgeFunds(3),
      ],
      rd: ["hostile-takeover", ...hedgeFunds(30)],
    });
    // The Corp discards the agenda, the card it drew last.
    s = endTurn(corpInstall(s, INGATAN, "new"));
    expect(s.corp.discardPile).toEqual([HOSTILE]);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, (x) => !x.pendingChoice && x.timingKey === "corp.takeAction", {
      answer,
    });
    // Credits set so the Corp can pay; how it got them is not under test.
    s.corp.credits = 20;
    // Hedge Funds are played so that no turn ends with a card to discard.
    s = play(play(advance(s, INGATAN), "hedge-fund-1"), "hedge-fund-2");
    s = nextCorpTurn(s);
    s = play(advance(advance(s, INGATAN), INGATAN), "hedge-fund-3");
    s = nextCorpTurn(s);
    s = score(advance(s, INGATAN), INGATAN);
    s = play(corpInstall(s, SERICULTURE, "new"), "hedge-fund-4");
    s = nextCorpTurn(s);
    for (let n = 0; n < 3; n++) s = advance(s, SERICULTURE);
    s = nextCorpTurn(s);
    s = score(advance(s, SERICULTURE), SERICULTURE);
    s = corpInstall(s, ICE, { ice: "hq" });
    expect(agendaCounters(s, INGATAN)).toBe(1);
    expect(agendaCounters(s, SERICULTURE)).toBe(1);
    return endCorpTurn(s);
  }

  it("the Corp chooses which ability goes first", () => {
    const s = bothPending();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual(
      anyOrder(["Project Ingatan", "Sericulture Expansion"]),
    );
  });

  it("with Project Ingatan first, the agenda it installs from Archives may get Sericulture Expansion's 2 advancement counters, each for one agenda counter of its own", () => {
    let s = bothPending();
    s = step(s, optionFor(s, "Project Ingatan"));
    s = takeOffer(s, "install");
    s = pick(s, `choose-card:${HOSTILE}`);
    s = pick(s, "install-dest:__new_remote__");
    expect(agendaCounters(s, INGATAN)).toBe(0);
    expect(agendaCounters(s, SERICULTURE)).toBe(1);
    s = pick(takeOffer(s, "advance"), `adv:${HOSTILE}`);
    expect(s.cards[HOSTILE]!.advancementCounters).toBe(2);
    expect(agendaCounters(s, SERICULTURE)).toBe(0);
    expect(toRunnerAction(s).activeSide).toBe("runner");
  });

  it("with Sericulture Expansion first, the agenda still in Archives cannot be chosen, and Project Ingatan's ability is still offered after it", () => {
    let s = bothPending();
    s = step(s, optionFor(s, "Sericulture Expansion"));
    s = takeOffer(s, "advance");
    expect(optionIds(s)).toContain(`adv:${ICE}`);
    expect(optionIds(s)).not.toContain(`adv:${HOSTILE}`);
    s = pick(s, `adv:${ICE}`);
    expect(s.cards[ICE]!.advancementCounters).toBe(2);
    expect(agendaCounters(s, INGATAN)).toBe(1);
    s = pick(takeOffer(s, "install"), `choose-card:${HOSTILE}`);
    s = pick(s, "install-dest:__new_remote__");
    expect(s.corp.discardPile).not.toContain(HOSTILE);
    expect(s.cards[HOSTILE]!.advancementCounters ?? 0).toBe(0);
    expect(agendaCounters(s, INGATAN)).toBe(0);
  });

  it("when the Corp declines the first ability, the second is still offered, and the first agenda keeps its counter", () => {
    let s = bothPending();
    s = declineOffer(step(s, optionFor(s, "Project Ingatan")));
    s = pick(takeOffer(s, "advance"), `adv:${ICE}`);
    expect(agendaCounters(s, INGATAN)).toBe(1);
    expect(agendaCounters(s, SERICULTURE)).toBe(0);
  });
});

describe("Big Deal places 4 advancement counters on an agenda with dividends and scores it (CR 10.13.1, 10.13.2)", () => {
  /** Big Deal has put its 4 counters on the unadvanced agenda; may it be scored? */
  function bigDeal(agenda: string): GameState {
    let s = deal({ hq: [agenda, "big-deal"] });
    s = corpInstall(s, `${agenda}-1`, "new");
    // Credits set to Big Deal's play cost; how the Corp got them is not
    // under test.
    s.corp.credits = 17;
    return pick(play(s, "big-deal-1"), `adv:${agenda}-1`);
  }

  for (const [agenda, title, gained, counters] of [
    ["project-ingatan", "Project Ingatan", 1, "1 agenda counter"],
    ["embedded-reporting", "Embedded Reporting", 2, "2 agenda counters"],
  ] as const) {
    const id = `${agenda}-1`;

    it.skip(`${title} scored by Big Deal gets ${counters} for the 1 to spare, and its ability is offered as that same turn's discard phase ends (filed, area 11, CR 5.6.3d)`, () => {
      let s = pick(bigDeal(agenda), `score:${id}`);
      expect(s.corp.scoreArea).toEqual([id]);
      expect(agendaCounters(s, id)).toBe(gained);
      s = walk(s, (x) => !!x.pendingChoice || x.activeSide === "runner");
      expect(s.pendingChoice?.sourceId).toBe(id);
    });

    it(`control: when the Corp declines to score ${title} with Big Deal and scores it on its next turn with the same 4 counters, it gets ${counters}`, () => {
      let s = pick(bigDeal(agenda), "decline");
      expect(s.corp.scoreArea).toEqual([]);
      s = toCorpAction(toRunnerAction(s));
      // The Corp may score in the window after an action.
      s = score(act(s, { type: "basic_gain_credit" }), id);
      expect(agendaCounters(s, id)).toBe(gained);
    });
  }
});

describe("an agenda with dividends that has no advancement counters of its own (CR 10.13.1, 10.13.2)", () => {
  it("Embedded Reporting scored from HQ by a Plan B with 5 advancement counters gives 2 points and no agenda counter, and nothing is offered as either discard phase ends", () => {
    let s = deal({ hq: ["plan-b", "embedded-reporting"] });
    s = corpInstall(s, "plan-b-1", "new");
    s = endTurn(advanceTo(s, "plan-b-1", 5));
    const server = serverOf(s, "plan-b-1");
    s = passRun(step(s, { type: "basic_run", serverId: server }));
    s = pick(s, `pb:${REPORTING}`);
    expect(s.corp.scoreArea).toEqual([REPORTING]);
    expect(corpPoints(s)).toBe(2);
    expect(agendaCounters(s, REPORTING)).toBe(0);
    // The helper throws if a choice opens as the Runner's turn ends.
    s = toCorpAction(s);
    expect(agendaCounters(s, REPORTING)).toBe(0);
    expectNothingOffered(s);
  });
});

describe("an agenda with dividends that is stolen and then swapped to the Corp was never scored (CR 1.17.3e, 10.13.1)", () => {
  it("Project Ingatan stolen with 5 advancement counters gets no agenda counter from the steal or from Exchange of Information, and nothing is offered as the discard phase ends", () => {
    let s = deal({
      hq: ["hostile-takeover", "project-ingatan", "exchange-of-information"],
    });
    s = toCorpAction(installAndScore(s, HOSTILE));
    s = corpInstall(s, INGATAN, "new");
    s = endTurn(advanceTo(s, INGATAN, 5));
    const server = serverOf(s, INGATAN);
    s = passRun(step(s, { type: "basic_run", serverId: server }));
    expect(s.runner.scoreArea).toEqual([INGATAN]);
    expect(agendaCounters(s, INGATAN)).toBe(0);

    s = toCorpAction(endTurn(s));
    // A tag, so that the operation may be played; its source is not under test.
    s.runner.tags = 1;
    s = play(s, "exchange-of-information-1");
    expect(s.corp.scoreArea).toEqual([INGATAN]);
    expect(s.runner.scoreArea).toEqual([HOSTILE]);
    expect(agendaCounters(s, INGATAN)).toBe(0);
    expectNothingOffered(s);
  });
});
