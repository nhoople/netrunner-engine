/**
 * A card played through another card's ability costs what it costs now, not
 * what is printed on it. Written from the CR and the printed text alone.
 *
 * - CR 1.16.2a: the value of a cost is "its default value, applying each
 *   effect that increases the cost, and then applying each effect that lowers
 *   the cost".
 * - CR 1.16.4a: play costs "are automatically applied to any ability that
 *   performs the corresponding effects".
 * - CR 1.16.4b: "If they cannot, the card is not installed, rezzed, or
 *   played."
 * - CR 1.16.10b: "A player must pay all additional costs simultaneously with
 *   the cost that is being added to".
 * - CR 8.7.2b: a card found to be played must be one the player can play.
 * - Donut Taganes: "The play cost of operations and events is increased by 1."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { step } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** Whether the open choice offers a card by its title. */
const offers = (s: GameState, title: string): boolean =>
  (s.pendingChoice?.options ?? []).some((o) => o.label.includes(title));

/** The use of an installed card's one paid ability, or undefined when it is not listed. */
const abilityOf = (s: GameState, cardId: string) =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

/** Use an installed card's one paid ability. */
function use(s: GameState, cardId: string): GameState {
  const ability = abilityOf(s, cardId);
  if (!ability) throw new Error(`${cardId}'s ability is not listed`);
  return act(s, ability);
}

/** Turn down each offer that opens before one that offers `title`: installs, an order, a card to find. */
function declineUntil(s: GameState, title: string): GameState {
  for (let i = 0; i < 5 && s.pendingChoice && !offers(s, title); i++) {
    const options = s.pendingChoice.options;
    const no =
      options.find((o) => /none|nothing|done|decline|no more/i.test(o.label)) ??
      options.find((o) => /none|nothing|done|decline/i.test(o.id));
    if (!no) {
      throw new Error(
        `cannot decline: ${options.map((o) => `${o.id}: ${o.label}`).join(", ")}`,
      );
    }
    s = step(s, { type: "choose_option", optionId: no.id });
  }
  return s;
}

interface Played {
  /** The card whose ability plays another, and where from. */
  by: string;
  /** The card it plays, its printed play cost, and the credits it gains. */
  card: string;
  printed: number;
  gains: number;
  /** A card it could play instead that costs less. */
  cheap: string;
  /** Who pays. */
  side: "corp" | "runner";
  /** The game with the choice of what to play open and `credits` left to pay with. */
  open: (donut: boolean, credits: number) => GameState;
}

/** The Runner's first turn, with Donut Taganes installed when `donut`. */
function runnerTurn(s: GameState, donut: boolean): GameState {
  s = toRunnerAction(s);
  return donut ? runnerInstall(s, "donut-taganes-1") : s;
}

/** What a card costs to play here: Donut Taganes adds 1. */
const price = (printed: number, donut: boolean) => printed + (donut ? 1 : 0);

const ICE = Array<string>(8).fill("ice-wall");

/** On the Corp's second turn, an operation from HQ that plays another. */
function playing(
  op: string,
  printed: number,
  donut: boolean,
  credits: number,
  rd: readonly string[] = ICE,
): GameState {
  let s = newGame({
    hq: [op, "restructure", "beanstalk-royalties"],
    rd,
    grip: ["donut-taganes"],
  });
  s = toCorpAction(runnerTurn(s, donut));
  // The Runner's tag (for Subcontract) and the Corp's credits: how they came
  // about does not matter here.
  s.runner.tags = 1;
  s.corp.credits = price(printed, donut) + credits;
  return play(s, `${op}-1`);
}

const cases: Played[] = [
  {
    by: "Subcontract (from HQ)",
    card: "Restructure",
    printed: 10,
    gains: 15,
    cheap: "Beanstalk Royalties",
    side: "corp",
    open: (donut, credits) => playing("subcontract", 0, donut, credits),
  },
  {
    by: "Sudden Commandment (from HQ)",
    card: "Restructure",
    printed: 10,
    gains: 15,
    cheap: "Beanstalk Royalties",
    side: "corp",
    open: (donut, credits) => playing("sudden-commandment", 1, donut, credits),
  },
  {
    by: "Humanoid Resources (from HQ)",
    card: "Restructure",
    printed: 10,
    gains: 15,
    cheap: "Beanstalk Royalties",
    side: "corp",
    open: (donut, credits) => {
      let s = newGame({
        hq: ["humanoid-resources", "restructure", "beanstalk-royalties"],
        rd: ICE,
        grip: ["donut-taganes"],
      });
      s = rez(
        corpInstall(s, "humanoid-resources-1", "new"),
        "humanoid-resources-1",
      );
      s = toCorpAction(runnerTurn(s, donut));
      // Its own ability gains 4 first. How the rest came about does not matter.
      s.corp.credits = credits - 4;
      return declineUntil(
        use(s, "humanoid-resources-1"),
        "Beanstalk Royalties",
      );
    },
  },
  {
    by: "Plutus (from Archives)",
    card: "Restructure",
    printed: 10,
    gains: 15,
    cheap: "Beanstalk Royalties",
    side: "corp",
    open: (donut, credits) => {
      let s = newGame({
        hq: ["plutus", "restructure", "beanstalk-royalties", "hedge-fund"],
        rd: ICE,
        grip: ["donut-taganes"],
      });
      setZone(s, "corp:hq", [
        "plutus-1",
        "restructure-1",
        "beanstalk-royalties-1",
        "hedge-fund-1",
      ]);
      s = corpInstall(s, "plutus-1", "new");
      // Plutus's own rez cost trashes the 3 transactions faceup.
      s = takeOffer(rez(s, "plutus-1"));
      s = runnerTurn(s, donut);
      // How the Corp came to have this many credits does not matter here.
      s.corp.credits = credits;
      return toTurnBeginChoice(s, "corp");
    },
  },
  {
    by: "Consulting Visit (from R&D)",
    card: "Restructure",
    printed: 10,
    gains: 15,
    cheap: "Beanstalk Royalties",
    side: "corp",
    open: (donut, credits) =>
      playing("consulting-visit", 2, donut, credits, [
        "ice-wall",
        "ice-wall",
        "restructure",
        "beanstalk-royalties",
      ]),
  },
  {
    by: "Mumbad City Hall (from R&D)",
    card: "Heritage Committee",
    printed: 1,
    gains: 0,
    cheap: "Product Recall",
    side: "corp",
    open: (donut, credits) => {
      let s = newGame({
        hq: ["mumbad-city-hall"],
        rd: [
          "ice-wall",
          "ice-wall",
          "heritage-committee",
          "product-recall",
          ...ICE,
        ],
        grip: ["donut-taganes"],
      });
      s = rez(
        corpInstall(s, "mumbad-city-hall-1", "new"),
        "mumbad-city-hall-1",
      );
      s = toCorpAction(runnerTurn(s, donut));
      // How the Corp came to have this many credits does not matter here.
      s.corp.credits = credits;
      return use(s, "mumbad-city-hall-1");
    },
  },
  {
    by: "Pivot at threat 3 (from HQ)",
    card: "Restructure",
    printed: 10,
    gains: 15,
    cheap: "Beanstalk Royalties",
    side: "corp",
    open: (donut, credits) => {
      let s = newGame({
        hq: ["pivot", "restructure", "beanstalk-royalties"],
        rd: ["ice-wall", "government-contracts", ...ICE],
        grip: ["donut-taganes"],
      });
      s = runnerTurn(s, donut);
      // The Runner steals 3 agenda points from the top of R&D: threat 3.
      s = passRun(startRun(s, "rd", "breach", null));
      s = toCorpAction(s);
      expect(s.runner.scoreArea).toContain("government-contracts-1");
      // How the Corp came to have this many credits does not matter here.
      s.corp.credits = price(1, donut) + credits;
      return declineUntil(play(s, "pivot-1"), "Beanstalk Royalties");
    },
  },
  {
    by: "Same Old Thing (from the heap)",
    card: "Sure Gamble",
    printed: 5,
    gains: 9,
    cheap: "Easy Mark",
    side: "runner",
    open: (donut, credits) => {
      let s = newGame({
        grip: ["sure-gamble", "easy-mark", "same-old-thing", "donut-taganes"],
      });
      s = toRunnerAction(s);
      s = play(s, "sure-gamble-1");
      s = play(s, "easy-mark-1");
      s = runnerInstall(s, "same-old-thing-1");
      if (donut) s = runnerInstall(s, "donut-taganes-1");
      s = toRunnerAction(endTurn(s));
      // How the Runner came to have this many credits does not matter here.
      s.runner.credits = credits;
      return use(s, "same-old-thing-1");
    },
  },
  {
    by: "Planned Assault (from the stack)",
    card: "Dirty Laundry",
    printed: 2,
    gains: 0,
    cheap: "Overclock",
    side: "runner",
    open: (donut, credits) => {
      let s = newGame({
        grip: ["planned-assault", "donut-taganes"],
        stack: ["dirty-laundry", "overclock"],
      });
      s = runnerTurn(s, donut);
      // How the Runner came to have this many credits does not matter here.
      s.runner.credits = price(2, donut) + credits;
      return play(s, "planned-assault-1");
    },
  },
];

/** Choose to play `card`, and answer what its play asks, until it is paid for and has gained its credits. */
function playIt(s: GameState, c: Played): GameState {
  const before = s[c.side].credits;
  s = takeOffer(s, c.card);
  for (
    let i = 0;
    i < 5 && s.pendingChoice && s[c.side].credits === before;
    i++
  ) {
    s = step(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
  }
  return s;
}

const named = cases.map((c) => [`${c.by}, ${c.card}`, c] as const);
/** Consulting Visit and Mumbad City Hall: "play it (paying all costs)". */
const fromRd = named.filter(([, c]) => c.by.includes("from R&D"));
const fromElsewhere = named.filter(([, c]) => !c.by.includes("from R&D"));
/** The cards whose ability is also tried 1 credit short with nothing raising the price. */
const shortAtPrinted = named.filter(([, c]) =>
  /^(Plutus|Sudden Commandment|Subcontract) /.test(c.by),
);

/** Without Donut Taganes, the card is offered at its printed play cost, which is what is paid. */
function expectPrintedPricePaid(c: Played): void {
  const s = c.open(false, c.printed);
  expect(offers(s, c.card)).toBe(true);
  expectStateDelta(snapshot(s), playIt(s, c), {
    [`${c.side}.credits`]: c.gains - c.printed,
  });
}

describe("An operation found in R&D and played 'paying all costs' is paid for (CR 1.16.4a, 8.6.7b, 8.7.2b)", () => {
  it.each(fromRd)(
    "%s: with its printed play cost to pay with, it is offered and that is what is paid (CR 1.16.4a, 8.6.7b)",
    (_, c) => expectPrintedPricePaid(c),
  );

  it.each(fromRd)(
    "%s: with 1 credit less than its printed play cost, it cannot be found (CR 1.16.4b, 8.7.2b)",
    (_, c) => {
      const s = c.open(false, c.printed - 1);
      expect(offers(s, c.cheap)).toBe(true);
      expect(offers(s, c.card)).toBe(false);
    },
  );
});

describe("Mumbad City Hall plays the alliance operation it finds (CR 8.6.7b)", () => {
  it("Heritage Committee is paid for and played, not added to HQ: it goes to Archives, 3 cards are drawn and 1 is put back (CR 8.6.7b)", () => {
    const c = cases.find((x) => x.card === "Heritage Committee")!;
    const s = c.open(false, c.printed);
    let after = takeOffer(s, c.card);
    // The card to add to the top of R&D.
    for (let i = 0; i < 5 && after.pendingChoice; i++) {
      after = step(after, {
        type: "choose_option",
        optionId: after.pendingChoice.options[0]!.id,
      });
    }
    expect(after.cards["heritage-committee-1"]!.zone).toBe("corp:archives");
    expect(after.corp.hand).toHaveLength(s.corp.hand.length + 3 - 1);
    expect(after.corp.credits).toBe(s.corp.credits - c.printed);
  });
});

describe("A card played by another card's ability costs its play cost as Donut Taganes raises it (CR 1.16.2a, 1.16.4a, 1.16.4b, 8.6.7b)", () => {
  it.each(fromElsewhere)(
    "control: %s: without Donut Taganes it is offered at its printed play cost, and that is what is paid (CR 1.16.4a)",
    (_, c) => expectPrintedPricePaid(c),
  );

  it.each(shortAtPrinted)(
    "%s: without Donut Taganes and with 9 credits, it costs 10 and is not offered (CR 1.16.1, 1.16.4b)",
    (_, c) => {
      const s = c.open(false, 9);
      expect(s.corp.credits).toBe(9);
      expect(offers(s, c.cheap)).toBe(true);
      expect(offers(s, c.card)).toBe(false);
    },
  );

  it.each(named)(
    "%s: with Donut Taganes and only the printed play cost to pay with, it is not offered (CR 1.16.2a, 1.16.4b)",
    (_, c) => {
      const s = c.open(true, c.printed);
      expect(offers(s, c.cheap)).toBe(true);
      expect(offers(s, c.card)).toBe(false);
    },
  );

  it.each(named)(
    "%s: with Donut Taganes and 1 credit more, it is offered and 1 more than printed is paid (CR 1.16.2a, 8.6.7b)",
    (_, c) => {
      const s = c.open(true, c.printed + 1);
      expect(offers(s, c.card)).toBe(true);
      expectStateDelta(snapshot(s), playIt(s, c), {
        [`${c.side}.credits`]: c.gains - c.printed - 1,
      });
    },
  );
});

describe("Same Old Thing playing a double from the heap: Lucky Find, 3 credits and an additional [click] (CR 1.16.10, 1.16.10b, 8.6.7b)", () => {
  /**
   * The Runner's second turn with Lucky Find and Easy Mark in the heap,
   * `clicks` left of 4 and `credits` in the pool.
   */
  function doubleInHeap(clicks: number, credits: number, donut = false) {
    let s = newGame({
      grip: ["lucky-find", "easy-mark", "same-old-thing", "donut-taganes"],
    });
    s = toRunnerAction(s);
    s = play(s, "lucky-find-1");
    s = play(s, "easy-mark-1");
    s = runnerInstall(s, "same-old-thing-1");
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    if (donut) s = toRunnerAction(runnerInstall(s, "donut-taganes-1"));
    while (s.runner.clicks > clicks) {
      s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
    }
    expect(s.runner.clicks).toBe(clicks);
    // How the Runner came to have this many credits does not matter here.
    s.runner.credits = credits;
    return s;
  }

  it("with 3 clicks it is played, and the ability's 2 clicks, the additional click and the play cost are all paid (CR 1.16.10b)", () => {
    const s = doubleInHeap(3, 3);
    const after = takeOffer(use(s, "same-old-thing-1"), "Lucky Find");
    expectStateDelta(s, after, {
      "runner.clicks": -3,
      "runner.credits": 9 - 3,
      "cards.same-old-thing-1.zone": { to: "runner:heap" },
    });
    expect(after.runner.clicks).toBe(0);
  });

  it("with 2 clicks it is not offered beside an event with no additional cost (CR 1.16.4b, 1.16.10b)", () => {
    const s = use(doubleInHeap(2, 3), "same-old-thing-1");
    expect(offers(s, "Easy Mark")).toBe(true);
    expect(offers(s, "Lucky Find")).toBe(false);
  });

  it("with 3 clicks and Donut Taganes it costs 4 credits: 3 are not enough, 4 are (CR 1.16.2a, 1.16.10b)", () => {
    const short = use(doubleInHeap(3, 3, true), "same-old-thing-1");
    expect(offers(short, "Easy Mark")).toBe(true);
    expect(offers(short, "Lucky Find")).toBe(false);
    const s = doubleInHeap(3, 4, true);
    const after = takeOffer(use(s, "same-old-thing-1"), "Lucky Find");
    expectStateDelta(s, after, {
      "runner.clicks": -3,
      "runner.credits": 9 - 4,
    });
  });
});
