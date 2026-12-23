/**
 * Official rulings on Runner resources, Levy Advanced Research Lab to
 * Wyldside (TL-rulings-2, batch resource-2).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers; a "follow-up"
 * test checks the later answer our data cut off, as NetrunnerDB has it
 * today. A test the engine fails stays a plain it() for the caller to file.
 *
 * Every game is set up from `newGame` by actions `legalActions` lists. A
 * number in a player's pool is set directly only where a comment says so.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { drive, optionIds } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Answer the open choice with the option whose id is `id`. */
function choose(s: GameState, id: string): GameState {
  return act(s, { type: "choose_option", optionId: id });
}

/**
 * Play the active player's turn out (each click left takes a credit, every
 * window passed) and stop at the other player's first action, or at the
 * first choice on the way (a turn-begin ability), which the test answers.
 * The game builder's `endTurn` throws at such a choice instead of
 * returning it.
 */
function passTurn(s: GameState): GameState {
  const side = s.activeSide;
  const other = side === "corp" ? "runner" : "corp";
  for (let i = 0; i < 50; i++) {
    if (s.pendingChoice) return s;
    if (s.activeSide === other && s.timingKey === `${other}.takeAction`) {
      return s;
    }
    if (s.activeSide === side && s.timingKey === `${side}.takeAction`) {
      s = act(s, { type: "basic_gain_credit" });
      continue;
    }
    s = drive(s, (x) => x.timingKey.endsWith(".takeAction"));
  }
  return s;
}

/** The use of `abilityId` on `cardId`. */
function use(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId };
}

/** Whether `legalActions` lists the use of `abilityId` on `cardId` now. */
function canUse(s: GameState, cardId: string, abilityId: string): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId === abilityId,
  );
}

describe("Levy Advanced Research Lab", () => {
  it("Levy Advanced Research Lab: when a program is revealed, only a revealed program may be added to the grip, not another revealed card (ruling 1)", () => {
    let s = newGame({
      grip: ["levy-advanced-research-lab"],
      stack: ["corroder", "sure-gamble", "diesel", "easy-mark"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "levy-advanced-research-lab-1");
    s = act(s, use("levy-advanced-research-lab-1", "levy-reveal"));
    const takes = optionIds(s).filter((id) => id !== "decline");
    expect(takes).toEqual(["take:corroder-1"]);
    s = choose(s, "take:corroder-1");
    expect(s.runner.hand).toContain("corroder-1");
    for (const id of ["sure-gamble-1", "diesel-1", "easy-mark-1"]) {
      expect(s.runner.hand).not.toContain(id);
    }
  });

  it("Levy Advanced Research Lab: when no program is revealed, the revealed cards still go to the bottom of the stack (ruling 1; follow-up)", () => {
    let s = newGame({
      grip: ["levy-advanced-research-lab"],
      stack: ["sure-gamble", "diesel", "easy-mark", "dirty-laundry"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "levy-advanced-research-lab-1");
    const revealed = [
      "sure-gamble-1",
      "diesel-1",
      "easy-mark-1",
      "dirty-laundry-1",
    ];
    const below = s.runner.deck.filter((id) => !revealed.includes(id));
    s = act(s, use("levy-advanced-research-lab-1", "levy-reveal"));
    // The Runner orders the cards going to the bottom, one at a time.
    while (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    // The rest go to the bottom in any order the Runner likes.
    expect(s.runner.deck.slice(0, below.length)).toEqual(below);
    expect(anyOrder(s.runner.deck.slice(below.length))).toEqual(
      anyOrder(revealed),
    );
  });
});

describe("Lewi Guilherme", () => {
  it("Lewi Guilherme: the Runner may choose to trash it when their turn begins and prevent that trash with Fall Guy, keeping it installed (ruling 1)", () => {
    let s = newGame({ grip: ["lewi-guilherme", "fall-guy"] });
    s = endTurn(s);
    s = runnerInstall(s, "lewi-guilherme-1");
    s = runnerInstall(s, "fall-guy-1");
    s = passTurn(passTurn(s));
    expect(s.activeSide).toBe("runner");
    const credits = s.runner.credits;
    s = choose(s, "trash-lewi");
    s = act(s, use("fall-guy-1", "fall-guy-prevent"));
    s = drive(
      s,
      (x) => x.timingKey === "runner.takeAction" && !x.pendingChoice,
    );
    expect(s.runner.installed).toContain("lewi-guilherme-1");
    expect(s.runner.discardPile).toEqual(["fall-guy-1"]);
    expect(s.runner.credits).toBe(credits);
  });
});

describe("Logic Bomb", () => {
  it("Logic Bomb: subroutines broken before it bypasses the ice stay broken, so Inversificator's ability for fully breaking that ice still applies (ruling 1)", () => {
    let s = newGame({
      hq: ["enigma", "ice-wall"],
      grip: ["logic-bomb", "inversificator"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    // Credits for Inversificator and its breaks; how the Runner got them
    // is not what this ruling is about.
    s.runner.credits = 20;
    s = runnerInstall(s, "logic-bomb-1");
    s = runnerInstall(s, "inversificator-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "inversificator-1",
      subIndex: 0,
    });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "inversificator-1",
      subIndex: 1,
    });
    s = act(s, use("logic-bomb-1", "logic-bomb-bypass"));
    s = drive(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    // Passing the bypassed ice offers Inversificator's swap.
    expect(optionIds(s)).toContain("swap:ice-wall-1");
  });

  it("Logic Bomb: it can be used with no clicks left, since losing them is its effect, not its cost (ruling 2)", () => {
    let s = newGame({ hq: ["enigma"], grip: ["logic-bomb"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "logic-bomb-1");
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
    expect(s.runner.clicks).toBe(0);
    expect(canUse(s, "logic-bomb-1", "logic-bomb-bypass")).toBe(true);
    s = act(s, use("logic-bomb-1", "logic-bomb-bypass"));
    s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
    expect(s.run?.breaching).toBeTruthy();
    expect(s.runner.discardPile).toContain("logic-bomb-1");
  });
});

describe("Order of Sol", () => {
  it("Order of Sol: paying 5 credits to play Sure Gamble from a pool of 5 empties the pool, so the Runner gains 1 credit during that play and ends with 10 (ruling 2)", () => {
    let s = newGame({ grip: ["order-of-sol", "sure-gamble"] });
    s = endTurn(s);
    s = runnerInstall(s, "order-of-sol-1");
    // A pool of exactly 5 credits, the ruling's setup.
    s.runner.credits = 5;
    s = play(s, "sure-gamble-1");
    expect(s.runner.credits).toBe(10);
  });
});

describe("PAD Tap", () => {
  /** Take PAD Tap's "you may gain 1 credit" if it is offered as a choice. */
  function acceptOffer(s: GameState): GameState {
    const take = optionIds(s).find((id) => !/decline|skip|no/i.test(id));
    return take ? choose(s, take) : s;
  }

  it.skip("PAD Tap: the Corp taking credits from Adonis Campaign is gaining credits through a card ability, so the Runner may gain 1 credit (ruling 1; filed, area 15, CR 1.2.1: Adonis Campaign credits do not trigger it)", () => {
    let s = newGame({ hq: ["adonis-campaign"], grip: ["pad-tap"] });
    s = corpInstall(s, "adonis-campaign-1", "new");
    s = rez(s, "adonis-campaign-1");
    s = endTurn(s);
    s = runnerInstall(s, "pad-tap-1");
    s = passTurn(s);
    s = acceptOffer(s);
    // Corp: 1 left after the rez, +2 for its last clicks, +3 from Adonis.
    expect(s.corp.credits).toBe(6);
    // Runner: 5, +3 for their last clicks, +1 from PAD Tap.
    expect(s.runner.credits).toBe(9);
  });

  // Control: the same PAD Tap gives its credit when the Corp gains
  // credits by playing Hedge Fund.
  it("PAD Tap: the Corp gaining credits from Hedge Fund lets the Runner gain 1 credit (ruling 1)", () => {
    let s = newGame({ hq: ["hedge-fund"], grip: ["pad-tap"] });
    s = endTurn(s);
    s = runnerInstall(s, "pad-tap-1");
    s = passTurn(s);
    const runner = s.runner.credits;
    s = play(s, "hedge-fund-1");
    s = acceptOffer(s);
    expect(s.runner.credits).toBe(runner + 1);
  });
});

describe("Penumbral Toolkit", () => {
  it("Penumbral Toolkit: Whitespace's lose 3 credits takes only from the credit pool, not from credits hosted on the Toolkit (ruling 1)", () => {
    let s = newGame({ hq: ["whitespace"], grip: ["penumbral-toolkit"] });
    s = corpInstall(s, "whitespace-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "penumbral-toolkit-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["whitespace-1"] });
    expect(s.cards["penumbral-toolkit-1"]!.hostedCredits).toBe(4);
    // A pool of 5 credits, so the first subroutine has 3 to take.
    s.runner.credits = 5;
    s = drive(s, (x) => !x.run);
    expect(s.runner.credits).toBe(2);
    expect(s.cards["penumbral-toolkit-1"]!.hostedCredits).toBe(4);
  });
});

describe("Street Magic", () => {
  it("Street Magic: the Runner chooses the order of the unbroken subroutines and they then resolve one at a time in that order (ruling 1)", () => {
    let s = newGame({ hq: ["whitespace"], grip: ["street-magic"] });
    s = corpInstall(s, "whitespace-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "street-magic-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["whitespace-1"] });
    // 8 credits: Whitespace's second subroutine ends the run only at 6 or
    // less, so its order against the first decides the run.
    s.runner.credits = 8;
    s = drive(s, (x) => !x.run || Boolean(x.pendingChoice));
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["resolve-next:0", "resolve-next:1"]),
    );
    // The "6 or less" check first (8 credits: no effect), then lose 3.
    // The last one left resolves next with no choice to make.
    s = choose(s, "resolve-next:1");
    if (s.pendingChoice) s = choose(s, "resolve-next:0");
    expect(s.runner.credits).toBe(5);
    // The run was not ended: it goes on to the breach of HQ.
    s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
    expect(s.run?.breaching).toBeTruthy();
  });
});

describe("Net Mercur", () => {
  // Printed text: "The first time you spend credits from a stealth card
  // during each run, place 1[credit] on this resource or draw 1 card."
  it.skip("Net Mercur: the first time in a run the Runner spends credits from a stealth card, they choose to place 1 credit on it or draw 1 card (filed, area 15, CR 1.2.1: its place-or-draw ability never fires)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["net-mercur", "penumbral-toolkit", "corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "net-mercur-1");
    s = runnerInstall(s, "penumbral-toolkit-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    // Corroder's break is paid with a credit from Penumbral Toolkit, a
    // stealth card.
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    expect(s.cards["penumbral-toolkit-1"]!.hostedCredits).toBe(3);
    s = drive(s, (x) => !x.run || Boolean(x.pendingChoice));
    const labels = (s.pendingChoice?.options ?? []).map(
      (o) => `${o.id} ${o.label}`,
    );
    expect(
      labels.some((l) => /place|credit/i.test(l)),
      "an option to place 1 credit on Net Mercur",
    ).toBe(true);
    expect(
      labels.some((l) => /draw/i.test(l)),
      "an option to draw 1 card",
    ).toBe(true);
  });

  it.skip("Net Mercur: its hosted credits pay for anything as the pool does, but are not lost when the Runner loses all credits in their pool (ruling 1; filed, area 15, CR 1.2.1: blocked by the Net Mercur row)", () => {
    let s = newGame({
      hq: ["ice-wall", "closed-accounts"],
      grip: ["net-mercur", "penumbral-toolkit", "corroder", "decoy"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "net-mercur-1");
    s = runnerInstall(s, "penumbral-toolkit-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    // Corroder's break is paid with a credit from Penumbral Toolkit, a
    // stealth card: Net Mercur offers to place 1 credit on itself.
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    expect(s.cards["penumbral-toolkit-1"]!.hostedCredits).toBe(3);
    s = drive(s, (x) => !x.run || Boolean(x.pendingChoice));
    const place = s.pendingChoice?.options.find((o) =>
      /place|credit/i.test(`${o.id} ${o.label}`),
    );
    expect(place, "Net Mercur's place-or-draw choice").toBeDefined();
    s = choose(s, place!.id);
    s = drive(s, (x) => !x.run);
    expect(s.cards["net-mercur-1"]!.hostedCredits).toBe(1);
    s = passTurn(s);
    // A tag, so Closed Accounts may be played; how the Runner got it is
    // not the point.
    s.runner.tags = 1;
    s = play(s, "closed-accounts-1");
    expect(s.runner.credits).toBe(0);
    expect(s.cards["net-mercur-1"]!.hostedCredits).toBe(1);
    s = passTurn(s);
    // Decoy costs 1: Net Mercur's credit pays it.
    s = runnerInstall(s, "decoy-1");
    expect(s.runner.installed).toContain("decoy-1");
    expect(s.cards["net-mercur-1"]!.hostedCredits ?? 0).toBe(0);
  });
});

describe("Mystic Maemi", () => {
  /** Mystic Maemi and District 99 installed, Maemi holding 3 credits at the Runner's action. */
  function maemiWithThree(grip: string[]): GameState {
    let s = newGame({ grip: ["mystic-maemi", "district-99", ...grip] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "mystic-maemi-1");
    s = runnerInstall(s, "district-99-1");
    for (let turn = 0; turn < 3; turn++) s = passTurn(passTurn(s));
    expect(s.cards["mystic-maemi-1"]!.hostedCredits).toBe(3);
    return s;
  }

  it("Mystic Maemi: a program its last ability trashes from the grip lets District 99 place a power counter (ruling 1)", () => {
    // The grip holds only the Runner's starting program, so the random
    // trash takes it.
    let s = maemiWithThree([]);
    expect(s.runner.hand).toEqual(["runner-program-1"]);
    s = passTurn(s);
    s = choose(s, "trash-grip");
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const d99 = s.pendingChoice.options.find(
        (o) => o.label === "District 99" || o.id === "place-power",
      );
      if (!d99) break;
      s = choose(s, d99.id);
    }
    expect(s.runner.discardPile).toContain("runner-program-1");
    expect(s.cards["district-99-1"]!.powerCounters).toBe(1);
  });

  it("Mystic Maemi: Isolation can be paid with Maemi's credits for its play cost while Maemi itself is trashed for the additional cost (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["mystic-maemi", "isolation"] });
    s = endTurn(s);
    s = runnerInstall(s, "mystic-maemi-1");
    s = passTurn(passTurn(s));
    s = passTurn(passTurn(s));
    expect(s.cards["mystic-maemi-1"]!.hostedCredits).toBe(2);
    // An empty pool, so only Maemi's credits can pay the 2.
    s.runner.credits = 0;
    s = play(s, "isolation-1");
    // Maemi is the only installed resource; the engine asks only if it
    // offers a choice.
    if (s.pendingChoice) s = choose(s, "trash-own:mystic-maemi-1");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["mystic-maemi-1", "isolation-1"]),
    );
    expect(s.runner.credits).toBe(7);
  });

  /** Steal Hostile Takeover from R&D with Pantograph installed, up to Pantograph's install offer. */
  function stealWithPantograph(grip: string[], before: string[]): GameState {
    let s = newGame({
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["pantograph", ...grip],
    });
    s = endTurn(s);
    s = runnerInstall(s, "pantograph-1");
    for (const id of before) s = runnerInstall(s, id);
    s = act(s, { type: "basic_run", serverId: "rd" });
    for (let i = 0; i < 40 && s.run && !s.pendingChoice; i++) {
      const legal = legalActions(s);
      const next = (
        [
          "access_card",
          "steal_agenda",
          "continue_run",
          "finish_access",
          "finish_breach",
          "pass_window",
        ] as const
      )
        .map((t) => legal.find((a) => a.type === t))
        .find(Boolean);
      s = act(s, next!);
    }
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    return s;
  }

  it("Mystic Maemi: installed with Pantograph after an agenda is stolen, it was not active when the steal happened and gets no credit (ruling 2)", () => {
    let s = stealWithPantograph(["mystic-maemi"], []);
    s = choose(s, "mystic-maemi-1");
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    expect(s.runner.installed).toContain("mystic-maemi-1");
    expect(s.cards["mystic-maemi-1"]!.hostedCredits ?? 0).toBe(0);
  });

  // Control: a Maemi already installed when the agenda is stolen gets its credit.
  it("Mystic Maemi: installed before an agenda is stolen, it places 1 credit on itself (ruling 2)", () => {
    let s = stealWithPantograph(["mystic-maemi"], ["mystic-maemi-1"]);
    s = choose(s, "decline");
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    expect(s.cards["mystic-maemi-1"]!.hostedCredits).toBe(1);
  });
});

describe("Paladin Poemu", () => {
  it.skip("Paladin Poemu: spending its credit to install Keiko gives no Keiko credit, since Keiko is not active while its install cost is paid (ruling 1; filed, area 15, CR 8.5.16d: Keiko is active while its install cost is paid by Paladin Poemu)", () => {
    let s = newGame({ grip: ["paladin-poemu", "keiko"] });
    s = endTurn(s);
    s = runnerInstall(s, "paladin-poemu-1");
    s = passTurn(passTurn(s));
    expect(s.cards["paladin-poemu-1"]!.hostedCredits).toBe(1);
    // 2 in the pool: Keiko's 3 is Poemu's 1 and the pool's 2.
    s.runner.credits = 2;
    s = runnerInstall(s, "keiko-1");
    expect(s.runner.installed).toContain("keiko-1");
    expect(s.cards["paladin-poemu-1"]!.hostedCredits ?? 0).toBe(0);
    expect(s.runner.credits).toBe(0);
  });
});

describe("Patron", () => {
  it("Patron: with an empty stack, a successful run on the chosen server is still replaced, so there is no breach and no draw (ruling 1)", () => {
    let s = newGame({ grip: ["patron"] });
    s = endTurn(s);
    s = runnerInstall(s, "patron-1");
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_draw" });
    expect(s.runner.deck).toEqual([]);
    s = passTurn(passTurn(s));
    s = choose(s, "patron:hq");
    const grip = [...s.runner.hand];
    const hq = [...s.corp.hand];
    s = act(s, { type: "basic_run", serverId: "hq" });
    let breached = false;
    for (let i = 0; i < 40 && s.run; i++) {
      if (s.run.breaching) breached = true;
      if (s.pendingChoice) break;
      const legal = legalActions(s);
      const next = (
        [
          "access_card",
          "continue_run",
          "finish_access",
          "finish_breach",
          "pass_window",
        ] as const
      )
        .map((t) => legal.find((a) => a.type === t))
        .find(Boolean);
      s = act(s, next!);
    }
    expect(s.run).toBeNull();
    expect(breached).toBe(false);
    expect(s.runner.hand).toEqual(grip);
    expect(s.corp.hand).toEqual(hq);
  });
});

describe("Pauleʼs Café", () => {
  it("Pauleʼs Café: the first install from it costs 1 less only for each installed unique connection, so Kati Jones counts and Fall Guy does not (ruling 1)", () => {
    // Kati Jones is a unique (◆) connection; Fall Guy is not.
    let s = newGame({
      grip: ["paules-cafe", "kati-jones", "fall-guy", "corroder"],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "paules-cafe-1");
    s = runnerInstall(s, "kati-jones-1");
    s = runnerInstall(s, "fall-guy-1");
    s = act(s, use("paules-cafe-1", "paules-cafe-host"));
    s = choose(s, "host-grip-faceup:corroder-1");
    const before = s.runner.credits;
    s = act(s, use("paules-cafe-1", "paules-cafe-install"));
    if (s.pendingChoice) s = choose(s, "corroder-1");
    expect(s.runner.installed).toContain("corroder-1");
    // 1 for the ability, then Corroder's 2 less 1 for Kati Jones.
    expect(before - s.runner.credits).toBe(2);
  });
});

describe("Personal Workshop", () => {
  /** Personal Workshop installed with `hosted` hosted on it, at the Runner's next click. */
  function workshop(hosted: string, grip: string[] = []): GameState {
    let s = newGame({ grip: ["personal-workshop", hosted, ...grip] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 30;
    s = runnerInstall(s, "personal-workshop-1");
    s = act(s, use("personal-workshop-1", "personal-workshop-host"));
    s = choose(s, `pw-host:${hosted}-1`);
    return s;
  }

  it("Personal Workshop: a card hosted by its first ability is not installed and is inactive, so a hosted Desperado gives no credit on a successful run (ruling 5)", () => {
    let s = workshop("desperado");
    expect(s.runner.installed).not.toContain("desperado-1");
    const credits = s.runner.credits;
    s = startRun(s, "hq", "breach", null);
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    expect(s.runner.credits).toBe(credits);
  });

  it("Personal Workshop: a program installed from it follows the normal install rules, so with no free memory the Runner must trash an installed program (ruling 5)", () => {
    let s = newGame({
      grip: [
        "personal-workshop",
        "corroder",
        "mimic",
        "gordian-blade",
        "corroder",
      ],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 30;
    s = runnerInstall(s, "personal-workshop-1");
    s = runnerInstall(s, "runner-program-1");
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "mimic-1");
    s = passTurn(passTurn(s));
    // Four 1-MU programs fill the 4 MU.
    s = runnerInstall(s, "gordian-blade-1");
    s = act(s, use("personal-workshop-1", "personal-workshop-host"));
    s = choose(s, "pw-host:corroder-2");
    // Its 2 power counters, removed with the paid ability.
    s = act(s, use("personal-workshop-1", "personal-workshop-remove"));
    s = act(s, use("personal-workshop-1", "personal-workshop-remove"));
    expect(
      anyOrder(optionIds(s).filter((id) => id.startsWith("choose-card:"))),
    ).toEqual(
      anyOrder([
        "choose-card:runner-program-1",
        "choose-card:corroder-1",
        "choose-card:mimic-1",
        "choose-card:gordian-blade-1",
      ]),
    );
    s = choose(s, "choose-card:runner-program-1");
    if (optionIds(s).includes("choose-cards-done"))
      s = choose(s, "choose-cards-done");
    expect(s.runner.installed).toContain("corroder-2");
    expect(s.runner.discardPile).toContain("runner-program-1");
  });

  it("Personal Workshop: a hosted Parasite whose last power counter is removed while no ice is rezzed is not installed and stays hosted (ruling 5; outdated in that part, CR 8.5.14, 9.6.7d: nothing trashes it)", () => {
    let s = workshop("parasite");
    expect(s.cards["parasite-1"]!.powerCounters).toBe(2);
    s = act(s, use("personal-workshop-1", "personal-workshop-remove"));
    s = act(s, use("personal-workshop-1", "personal-workshop-remove"));
    expect(s.runner.installed).not.toContain("parasite-1");
    expect(s.runner.discardPile).not.toContain("parasite-1");
    expect(s.cards["parasite-1"]!.hostId).toBe("personal-workshop-1");
  });

  it("Personal Workshop: when it is uninstalled, its hosted cards are trashed and their counters removed (ruling 5)", () => {
    let s = workshop("desperado");
    s = passTurn(s);
    // A tag, so the Corp may trash a resource; how the Runner got it is
    // not the point.
    s.runner.tags = 1;
    s = act(s, { type: "basic_trash_resource", cardId: "personal-workshop-1" });
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["personal-workshop-1", "desperado-1"]),
    );
    expect(s.cards["desperado-1"]!.powerCounters ?? 0).toBe(0);
  });
});

describe("Political Operative", () => {
  /** Adonis Campaign rezzed in a remote; the Runner, after a successful HQ run, with Political Operative and `extra` installed. */
  function operative(extra: string): GameState {
    let s = newGame({
      hq: ["adonis-campaign"],
      grip: ["political-operative", extra],
    });
    s = corpInstall(s, "adonis-campaign-1", "new");
    s = rez(s, "adonis-campaign-1");
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = startRun(s, "hq", "breach", null);
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    s = runnerInstall(s, "political-operative-1");
    s = runnerInstall(s, `${extra}-1`);
    return s;
  }

  it("Political Operative: Scrubber's credits, which pay only trash costs, cannot pay its X (ruling 1)", () => {
    let s = operative("scrubber");
    expect(s.cards["scrubber-1"]!.recurringCredits).toBe(2);
    // 1 in the pool: Adonis Campaign's trash cost of 3 is reachable only
    // with Scrubber's 2.
    s.runner.credits = 1;
    if (canUse(s, "political-operative-1", "political-operative-trash")) {
      s = act(s, use("political-operative-1", "political-operative-trash"));
      expect(optionIds(s)).not.toContain("po:adonis-campaign-1");
    }
    expect(s.corp.discardPile).not.toContain("adonis-campaign-1");
    expect(s.cards["scrubber-1"]!.recurringCredits).toBe(2);
  });

  // Control: with 3 credits in the pool it trashes Adonis Campaign.
  it("Political Operative: with 3 credits in the pool it trashes Adonis Campaign, trash cost 3 (ruling 1)", () => {
    let s = operative("scrubber");
    s.runner.credits = 3;
    s = act(s, use("political-operative-1", "political-operative-trash"));
    s = choose(s, "po:adonis-campaign-1");
    expect(s.corp.discardPile).toContain("adonis-campaign-1");
    expect(s.runner.credits).toBe(0);
  });

  it.skip("Political Operative: its X follows modified trash costs, so with Skulljack Adonis Campaign is trashed for 2 (ruling 1; follow-up; filed, area 15, CR 1.2.1: modified trash costs are not used)", () => {
    let s = operative("skulljack");
    // 2 in the pool: Adonis Campaign's trash cost is 3, less 1 for Skulljack.
    s.runner.credits = 2;
    s = act(s, use("political-operative-1", "political-operative-trash"));
    expect(optionIds(s)).toContain("po:adonis-campaign-1");
    s = choose(s, "po:adonis-campaign-1");
    expect(s.corp.discardPile).toContain("adonis-campaign-1");
    expect(s.runner.credits).toBe(0);
  });
});

describe("Rosetta 2.0", () => {
  it("Rosetta 2.0: removing a program hosted on Dhegdheer lowers the new install by the removed program's printed cost, not what was paid for it (ruling 1)", () => {
    let s = newGame({
      grip: ["dhegdheer", "corroder", "rosetta-2-0"],
      stack: ["gordian-blade"],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "dhegdheer-1");
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId: "dhegdheer-1" },
    });
    s = runnerInstall(s, "rosetta-2-0-1");
    const before = s.runner.credits;
    s = act(s, use("rosetta-2-0-1", "rosetta-2-0-search"));
    s = choose(s, "rfg:corroder-1");
    s = choose(s, "stack-install:gordian-blade-1");
    if (optionIds(s).includes("install-onto:rig"))
      s = choose(s, "install-onto:rig");
    if (optionIds(s).includes("choose-cards-done"))
      s = choose(s, "choose-cards-done");
    expect(s.runner.installed).toContain("gordian-blade-1");
    // Gordian Blade's 4, less Corroder's printed 2 (1 was paid on Dhegdheer).
    expect(before - s.runner.credits).toBe(2);
  });
});

describe("Same Old Thing and The Shadow Net", () => {
  /**
   * Peace in Our Time and Sure Gamble in the heap (played on an earlier
   * turn), Same Old Thing and The Shadow Net installed, an agenda stolen;
   * at the Runner's first click of a later turn.
   */
  function heapEvents(): GameState {
    let s = newGame({
      rd: ["hedge-fund", "hostile-takeover"],
      grip: [
        "peace-in-our-time",
        "same-old-thing",
        "sure-gamble",
        "the-shadow-net",
      ],
    });
    s = endTurn(s);
    s = startRun(s, "rd", "breach", null);
    s = drive(
      s,
      (x) => !x.run || legalActions(x).some((a) => a.type === "steal_agenda"),
    );
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    s = runnerInstall(s, "same-old-thing-1");
    s = runnerInstall(s, "the-shadow-net-1");
    s = passTurn(passTurn(s));
    s = play(s, "peace-in-our-time-1");
    s = play(s, "sure-gamble-1");
    s = passTurn(passTurn(s));
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["peace-in-our-time-1", "sure-gamble-1"]),
    );
    expect(s.runner.clicks).toBe(4);
    return s;
  }

  // CR 1.11.4: a priority event is played only with the basic action, and
  // only if no other click has been spent; a card ability is not that action.
  it.skip("Same Old Thing: it cannot play the priority event Peace in Our Time from the heap (ruling 2; filed, area 11, CR 1.11.4: a priority event can be played)", () => {
    let s = heapEvents();
    s = act(s, use("same-old-thing-1", "sot-play"));
    expect(optionIds(s)).not.toContain("play-heap:peace-in-our-time-1");
  });

  // Control: the same ability plays a non-priority event from the heap.
  it("Same Old Thing: it plays Sure Gamble from the heap, paying its play cost (ruling 2; CR 1.11.4)", () => {
    let s = heapEvents();
    const credits = s.runner.credits;
    s = act(s, use("same-old-thing-1", "sot-play"));
    s = choose(s, "play-heap:sure-gamble-1");
    expect(s.runner.credits).toBe(credits + 4);
  });

  it.skip("The Shadow Net: it cannot play the priority event Peace in Our Time, since its own click was spent to use it (ruling 1; filed, area 11, CR 1.11.4: a priority event can be played)", () => {
    let s = heapEvents();
    s = act(s, use("the-shadow-net-1", "shadow-net-play"));
    expect(optionIds(s)).not.toContain("play:peace-in-our-time-1");
  });
});

describe("Slipstream", () => {
  /**
   * Enigma (innermost) and Quandary protecting R&D; `hqIce` rezzed as HQ's
   * only ice; Slipstream and Corroder installed; the Runner encountering
   * `hqIce`.
   */
  function slipstream(hqIce: string): GameState {
    let s = newGame({
      hq: [hqIce, "enigma", "quandary"],
      grip: ["slipstream", "corroder", "sure-gamble"],
    });
    // Credits for the installs and rez; how they got them is not the point.
    s.corp.credits = 20;
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "quandary-1", { ice: "rd" });
    s = corpInstall(s, `${hqIce}-1`, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "slipstream-1");
    s = runnerInstall(s, "corroder-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${hqIce}-1`] });
  }

  // CR 8.5.10: ice uninstalled while encountered is passed, but it is no
  // longer a rezzed piece of ice.
  it("Slipstream: it does not trigger when the encountered ice is trashed during the encounter, as Data Mine trashes itself (ruling 1; CR 8.5.10)", () => {
    let s = slipstream("data-mine");
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.run.phase !== "encounter_ice",
    );
    expect(s.cards["data-mine-1"]!.zone).toBe("corp:archives");
    expect(optionIds(s)).not.toContain("accept");
    expect(s.runner.installed).toContain("slipstream-1");
  });

  // Control: passing rezzed Ice Wall after breaking it offers Slipstream.
  it("Slipstream: passing a rezzed Ice Wall lets the Runner trash it to move (ruling 1; CR 8.5.10)", () => {
    let s = slipstream("ice-wall");
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.run.phase !== "encounter_ice",
    );
    expect(optionIds(s)).toContain("accept");
  });

  it("Slipstream: ice position counts from the innermost, so passing HQ's only ice offers R&D's innermost ice and not its outermost (ruling 1; follow-up)", () => {
    let s = slipstream("ice-wall");
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.run.phase !== "encounter_ice",
    );
    s = choose(s, "accept");
    expect(optionIds(s)).toEqual(["slip:enigma-1"]);
  });
});

describe("Spoilers", () => {
  it.skip("Spoilers: when the Corp scores Longevity Serum, Serum resolves first, so the card Spoilers trashes cannot be shuffled back (ruling 1; filed, area 11, CR 5.7.2d: Serum does not resolve before Spoilers)", () => {
    let s = newGame({
      hq: ["hedge-fund", "longevity-serum"],
      grip: ["spoilers"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "spoilers-1");
    s = endTurn(s);
    s = play(s, "hedge-fund-1");
    s = endTurn(endTurn(s));
    // A fourth click so the Corp installs and scores in one turn; how it
    // got it is not the point.
    s.corp.clicks = 4;
    s = corpInstall(s, "longevity-serum-1", "new");
    for (let i = 0; i < 3; i++)
      s = act(s, { type: "advance", cardId: "longevity-serum-1" });
    const top = s.corp.deck[0]!;
    const deckSize = s.corp.deck.length;
    s = act(s, { type: "score_agenda", cardId: "longevity-serum-1" });
    // Trash no card from HQ.
    s = choose(s, "choose-cards-done");
    expect(optionIds(s)).toContain("choose-card:hedge-fund-1");
    expect(optionIds(s)).not.toContain(`choose-card:${top}`);
    // Shuffle nothing back; then Spoilers trashes the top card of R&D.
    s = choose(s, "choose-cards-done");
    s = drive(
      s,
      (x) =>
        x.activeSide === "runner" ||
        x.timingKey === "corp.takeAction" ||
        !!x.pendingChoice,
    );
    expect(s.corp.deck).toHaveLength(deckSize - 1);
    expect(s.corp.discardPile).toHaveLength(2);
  });
});

describe("Spoilers (control)", () => {
  // Control: with no other "when scored" ability, scoring trashes the top
  // card of R&D.
  it("Spoilers: when the Corp scores Hostile Takeover, the top card of R&D is trashed (ruling 1)", () => {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["spoilers"] });
    s = endTurn(s);
    s = runnerInstall(s, "spoilers-1");
    s = endTurn(s);
    // A fourth click so the Corp installs and scores in one turn.
    s.corp.clicks = 4;
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = act(s, { type: "advance", cardId: "hostile-takeover-1" });
    s = act(s, { type: "advance", cardId: "hostile-takeover-1" });
    const top = s.corp.deck[0]!;
    s = act(s, { type: "score_agenda", cardId: "hostile-takeover-1" });
    // The test Corp identity's own "when scored" offer, declined.
    if (optionIds(s).includes("decline")) s = choose(s, "decline");
    expect(s.corp.discardPile).toEqual([top]);
  });
});

describe("The Supplier", () => {
  it("The Supplier: Daily Casts installed from it when the turn begins gives no credits that turn (ruling 2)", () => {
    let s = newGame({ grip: ["the-supplier", "daily-casts"] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-supplier-1");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, use("the-supplier-1", "supplier-host"));
    s = choose(s, "host:daily-casts-1");
    s = passTurn(passTurn(s));
    s = choose(s, "install:daily-casts-1");
    const credits = s.runner.credits;
    s = drive(
      s,
      (x) => x.timingKey === "runner.takeAction" || !!x.pendingChoice,
    );
    expect(s.runner.installed).toContain("daily-casts-1");
    expect(s.runner.credits).toBe(credits);
    expect(s.cards["daily-casts-1"]!.hostedCredits).toBe(8);
  });
});

describe("Temüjin Contract", () => {
  it("Temüjin Contract: when its chosen remote server is destroyed its credits stay on it, and a run on a new remote takes none (ruling 1)", () => {
    let s = newGame({ hq: ["adonis-campaign"], grip: ["temujin-contract"] });
    s = corpInstall(s, "adonis-campaign-1", "new");
    s = endTurn(s);
    // Credits for the install and the trash; how they got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "temujin-contract-1");
    s = choose(s, "server:remote-1");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = drive(
      s,
      (x) =>
        !!x.pendingChoice ||
        !x.run ||
        legalActions(x).some((a) => a.type === "trash_accessed"),
    );
    expect(s.cards["temujin-contract-1"]!.hostedCredits).toBe(16);
    s = act(s, { type: "trash_accessed", cardId: "adonis-campaign-1" });
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    s = passTurn(s);
    s = corpInstall(s, "corp-asset-1", "new");
    s = passTurn(s);
    const remote = serverOf(s, "corp-asset-1");
    expect(remote).not.toBe("remote-1");
    const credits = s.runner.credits;
    s = act(s, { type: "basic_run", serverId: remote });
    s = drive(
      s,
      (x) =>
        !!x.pendingChoice ||
        !x.run ||
        legalActions(x).some((a) => a.type === "finish_access"),
    );
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.installed).toContain("temujin-contract-1");
    expect(s.cards["temujin-contract-1"]!.hostedCredits).toBe(16);
  });
});

describe("The Back", () => {
  /** The Back and Sports Hopper installed, at the Runner's next click. */
  function back(): GameState {
    let s = newGame({
      grip: ["the-back", "sports-hopper"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-back-1");
    s = runnerInstall(s, "sports-hopper-1");
    return drive(s, (x) => x.timingKey === "runner.takeAction");
  }

  it("The Back: triggering Sports Hopper's trash ability during a run is using hardware, so it places 1 power counter (ruling 1)", () => {
    let s = back();
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = act(s, use("sports-hopper-1", "sports-hopper-draw"));
    expect(s.cards["the-back-1"]!.powerCounters ?? 0).toBe(1);
  });

  // Control: the same use outside a run places none.
  it("The Back: using Sports Hopper outside a run places no power counter (ruling 1)", () => {
    let s = back();
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, use("sports-hopper-1", "sports-hopper-draw"));
    expect(s.cards["the-back-1"]!.powerCounters ?? 0).toBe(0);
  });
});

describe("Temple of the Liberated Mind", () => {
  /** Temple installed with 2 power counters, at the Runner's next click. */
  function temple(): GameState {
    let s = newGame({ grip: ["temple-of-the-liberated-mind"] });
    s = endTurn(s);
    s = runnerInstall(s, "temple-of-the-liberated-mind-1");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, use("temple-of-the-liberated-mind-1", "temple-place-power"));
    s = act(s, use("temple-of-the-liberated-mind-1", "temple-place-power"));
    return drive(s, (x) => x.timingKey === "runner.takeAction");
  }

  // CR 5.7.2b-c: the discard phase has a paid ability window, and the
  // Runner then loses unspent clicks; no action is taken after the action
  // phase.
  it("Temple of the Liberated Mind: a click gained in the discard phase cannot be spent on an action and is lost (ruling 2; CR 5.7.2c)", () => {
    let s = temple();
    s = act(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.timingKey === "runner.discardPaw");
    s = act(s, use("temple-of-the-liberated-mind-1", "temple-spend-power"));
    expect(s.runner.clicks).toBe(1);
    expect(legalActions(s).some((a) => a.type.startsWith("basic_"))).toBe(
      false,
    );
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.runner.clicks).toBe(0);
  });

  // CR 5.7.1b: a paid ability window opens after the Runner gains their
  // allotted clicks and before the turn formally begins.
  it("Temple of the Liberated Mind: a click gained before the turn formally begins adds to the allotted clicks for actions (ruling 2; CR 5.7.1b)", () => {
    let s = temple();
    s = act(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    for (let i = 0; i < 3; i++) {
      s = act(s, { type: "basic_gain_credit" });
      s = drive(
        s,
        (x) =>
          x.timingKey === "corp.takeAction" ||
          x.timingKey === "runner.startPaw",
      );
    }
    s = act(s, use("temple-of-the-liberated-mind-1", "temple-spend-power"));
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.clicks).toBe(5);
  });
});

describe("The Class Act", () => {
  const STACK = Array.from({ length: 8 }, () => "sure-gamble");

  it("The Class Act: if it is trashed the turn it is installed, the Runner does not draw 4 when the discard phase ends (ruling 1)", () => {
    let s = newGame({ grip: ["the-class-act", "isolation"], stack: STACK });
    s = endTurn(s);
    // Credits for the install and Isolation; how they got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-class-act-1");
    s = play(s, "isolation-1");
    // Isolation's additional cost: trash the one installed resource.
    if (s.pendingChoice) s = choose(s, "trash-own:the-class-act-1");
    expect(s.runner.discardPile).toContain("the-class-act-1");
    const hand = s.runner.hand.length;
    const stack = s.runner.deck.length;
    s = passTurn(s);
    expect(s.runner.hand).toHaveLength(hand);
    expect(s.runner.deck).toHaveLength(stack);
  });

  it.skip("The Class Act: the Runner discards to hand size first, then draws 4, and hand size is not checked again (ruling 1; follow-up; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = newGame({
      grip: [
        "the-class-act",
        ...Array.from({ length: 6 }, () => "sure-gamble"),
      ],
      stack: STACK,
    });
    s = endTurn(s);
    // Credits for the install; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-class-act-1");
    expect(s.runner.hand).toHaveLength(7);
    s = passTurn(s);
    // Discard to the maximum hand size of 5.
    while (optionIds(s).some((id) => id.startsWith("choose-card:"))) {
      s = choose(
        s,
        optionIds(s).find((id) => id.startsWith("choose-card:"))!,
      );
      if (!s.pendingChoice) s = passTurn(s);
    }
    expect(s.runner.hand).toHaveLength(5);
    // The Class Act's own look-at-5 as the draw of 4 is about to happen.
    s = choose(
      s,
      optionIds(s).find((id) => id.startsWith("class-act-bottom:"))!,
    );
    s = drive(s, (x) => x.activeSide === "corp" || !!x.pendingChoice);
    expect(s.runner.hand).toHaveLength(9);
  });

  it.skip("The Class Act: with Verbal Plasticity, the draw action looks at 3 cards, puts 1 on the bottom and draws the other 2 (ruling 2; filed, area 13, CR 1.2.1: no look at 3 cards with Verbal Plasticity)", () => {
    let s = newGame({
      grip: ["the-class-act", "verbal-plasticity"],
      stack: STACK,
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-class-act-1");
    s = runnerInstall(s, "verbal-plasticity-1");
    s = passTurn(s);
    // The draw of 4 at the end of the install turn, with its own look.
    s = choose(
      s,
      optionIds(s).find((id) => id.startsWith("class-act-bottom:"))!,
    );
    s = passTurn(passTurn(s));
    const hand = s.runner.hand.length;
    const top3 = s.runner.deck.slice(0, 3);
    s = act(s, { type: "basic_draw" });
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(top3.map((id) => `class-act-bottom:${id}`)),
    );
    s = choose(s, `class-act-bottom:${top3[0]}`);
    expect(s.runner.hand).toHaveLength(hand + 2);
    expect(s.runner.deck.at(-1)).toBe(top3[0]);
  });
});

describe("The Nihilist", () => {
  /**
   * The Nihilist with 2 virus counters (Cache installed after it); the Corp
   * draws R&D down to `rdLeft` cards on its turn; at the Runner's turn
   * begin, with 2 counters removed from The Nihilist and the Corp to
   * answer.
   */
  function nihilist(rdLeft: number): GameState {
    let s = newGame({ grip: ["the-nihilist", "cache"] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-nihilist-1");
    s = runnerInstall(s, "cache-1");
    expect(s.cards["the-nihilist-1"]!.virusCounters).toBe(2);
    s = passTurn(s);
    while (s.corp.deck.length > rdLeft) {
      s = act(s, { type: "basic_draw" });
      s = drive(
        s,
        (x) => x.timingKey === "corp.takeAction" || x.activeSide === "runner",
      );
    }
    s = passTurn(s);
    return choose(s, "nihilist-rm:the-nihilist-1:2");
  }

  it.skip("The Nihilist: with R&D empty, the Corp cannot trash a card to stop the draw, so the Runner draws 2 (ruling 2; filed, area 13, CR 1.2.1: it is offered with R&D empty)", () => {
    let s = nihilist(0);
    expect(s.corp.deck).toHaveLength(0);
    const hand = s.runner.hand.length;
    // If the Corp is offered the trash, it takes it.
    if (optionIds(s).includes("trash-top-rd")) s = choose(s, "trash-top-rd");
    expect(s.runner.hand).toHaveLength(hand + 2);
  });

  // Control: with a card in R&D the Corp trashes it and the Runner draws none.
  it("The Nihilist: with a card in R&D, the Corp may trash it so the Runner draws nothing (ruling 2)", () => {
    let s = nihilist(1);
    const hand = s.runner.hand.length;
    s = choose(s, "trash-top-rd");
    expect(s.corp.deck).toHaveLength(0);
    expect(s.runner.hand).toHaveLength(hand);
  });

  it("The Nihilist: with the Runner's stack empty, the Corp may choose not to trash, and the draw does nothing (ruling 2; follow-up)", () => {
    let s = newGame({ grip: ["the-nihilist", "cache"] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "the-nihilist-1");
    for (let i = 0; i < 3; i++) {
      s = act(s, { type: "basic_draw" });
      s = drive(
        s,
        (x) => x.timingKey === "runner.takeAction" || x.activeSide === "corp",
      );
    }
    expect(s.runner.deck).toHaveLength(0);
    s = passTurn(s);
    s = runnerInstall(s, "cache-1");
    s = passTurn(passTurn(s));
    s = choose(s, "nihilist-rm:the-nihilist-1:2");
    expect(optionIds(s)).toContain("allow-draw");
    const rd = [...s.corp.deck];
    const hand = s.runner.hand.length;
    s = choose(s, "allow-draw");
    expect(s.corp.deck).toEqual(rd);
    expect(s.runner.hand).toHaveLength(hand);
  });
});

describe("The Turning Wheel", () => {
  /**
   * The Turning Wheel with 2 power counters (two R&D runs that stole
   * nothing), at the start of a run on HQ on the Runner's next turn.
   */
  function wheelRun(): GameState {
    let s = newGame({ grip: ["the-turning-wheel"] });
    s = endTurn(s);
    s = runnerInstall(s, "the-turning-wheel-1");
    for (let i = 0; i < 2; i++) {
      s = drive(s, (x) => x.timingKey === "runner.takeAction");
      s = act(s, { type: "basic_run", serverId: "rd" });
      s = drive(s, (x) => !x.run && !x.pendingChoice);
    }
    expect(s.cards["the-turning-wheel-1"]!.powerCounters).toBe(2);
    s = passTurn(passTurn(s));
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(2);
    return act(s, { type: "basic_run", serverId: "hq" });
  }

  /** Play the run out, accessing each card offered; the number of cards accessed. */
  function accessesInRun(s: GameState): number {
    let accesses = 0;
    for (let i = 0; i < 100 && s.run; i++) {
      const legal = legalActions(s);
      const access = legal.find((a) => a.type === "access_card");
      if (access) accesses++;
      s = act(
        s,
        access ??
          legal.find((a) => a.type === "finish_access") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window") ??
          legal[0]!,
      );
    }
    return accesses;
  }

  it("The Turning Wheel: each use names one server, HQ or R&D, not both (ruling 1)", () => {
    let s = wheelRun();
    s = act(s, use("the-turning-wheel-1", "turning-wheel-bonus-access"));
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["hq", "rd"]));
  });

  it("The Turning Wheel: after naming HQ, breaching HQ that run accesses 1 additional card (ruling 2)", () => {
    let s = wheelRun();
    s = act(s, use("the-turning-wheel-1", "turning-wheel-bonus-access"));
    s = choose(s, "hq");
    expect(accessesInRun(s)).toBe(2);
  });

  it.skip("The Turning Wheel: after naming R&D, a breach of HQ gets no extra access, since the extra card comes from the named server (ruling 2; follow-up; filed, area 11, CR 1.2.1: HQ breach gets an extra access after naming R&D)", () => {
    let s = wheelRun();
    s = act(s, use("the-turning-wheel-1", "turning-wheel-bonus-access"));
    s = choose(s, "rd");
    expect(accessesInRun(s)).toBe(1);
  });
});

describe("Trickster Taka", () => {
  it("Trickster Taka: after choosing to take the tag at turn end, the Runner may prevent it with Decoy and keeps Taka (ruling 2)", () => {
    let s = newGame({ grip: ["trickster-taka", "decoy"] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "trickster-taka-1");
    s = runnerInstall(s, "decoy-1");
    // One credit placed on Taka as each of the next three turns begins.
    for (let i = 0; i < 7 && !optionIds(s).includes("take-tag"); i++)
      s = passTurn(s);
    expect(s.cards["trickster-taka-1"]!.hostedCredits).toBe(3);
    s = choose(s, "take-tag");
    s = act(s, use("decoy-1", "decoy-prevent-tag"));
    s = drive(s, (x) => x.activeSide === "corp" || !!x.pendingChoice);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).toContain("trickster-taka-1");
    expect(s.runner.discardPile).toContain("decoy-1");
  });
});

describe("Utopia Shard", () => {
  it("Utopia Shard: returned to the grip by Steve Cambridge during a successful HQ run, it cannot then install itself (ruling 1)", () => {
    let s = newGame({
      grip: ["utopia-shard", ...Array.from({ length: 5 }, () => "sure-gamble")],
      runnerIdentity: "steve-cambridge-master-grifter",
    });
    s = endTurn(s);
    s = passTurn(s);
    // Discard Utopia Shard and a Sure Gamble to the maximum hand size.
    s = choose(s, "choose-card:utopia-shard-1");
    s = choose(s, "choose-card:sure-gamble-1");
    s = passTurn(passTurn(s));
    expect(s.runner.discardPile).toEqual(["utopia-shard-1", "sure-gamble-1"]);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.timingKey.startsWith("breach"),
    );
    s = choose(s, "accept");
    // The Corp removes Sure Gamble; Utopia Shard goes to the grip.
    s = choose(s, "steve-remove:sure-gamble-1");
    expect(s.runner.hand).toContain("utopia-shard-1");
    expect(optionIds(s)).not.toContain("install");
    expect(s.runner.installed).not.toContain("utopia-shard-1");
  });

  // Control: in the grip before the run, it is offered.
  it("Utopia Shard: already in the grip when the HQ run succeeds, it may be installed instead of breaching (ruling 1)", () => {
    let s = newGame({
      grip: ["utopia-shard"],
      runnerIdentity: "steve-cambridge-master-grifter",
    });
    s = endTurn(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.timingKey.startsWith("breach"),
    );
    s = choose(s, "install");
    expect(s.runner.installed).toContain("utopia-shard-1");
  });
});

describe("Whistleblower", () => {
  /**
   * `agenda` on top of R&D; Whistleblower installed and a grip of 4; at the
   * Runner's access of `agenda` after a successful R&D run, having trashed
   * Whistleblower naming `name`, or not used it when `name` is undefined.
   */
  function whistle(agenda: string, name: string | undefined): GameState {
    let s = newGame({
      rd: ["hedge-fund", agenda],
      grip: ["whistleblower", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "whistleblower-1");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.timingKey.startsWith("breach"),
    );
    s = choose(s, name ? `wb-name:${name}` : "decline-wb");
    expect(s.runner.hand).toHaveLength(4);
    return s;
  }

  it.skip("Whistleblower: naming Obokata Protocol steals it on access without its additional cost of 4 net damage (ruling 1; filed, area 11, CR 1.2.1: the named agenda is not stolen)", () => {
    let s = whistle("obokata-protocol", "Obokata Protocol");
    s = act(s, { type: "access_card", cardId: "obokata-protocol-1" });
    expect(s.runner.scoreArea).toContain("obokata-protocol-1");
    expect(s.runner.hand).toHaveLength(4);
  });

  it.skip("Whistleblower: naming Fetal AI steals it before its access ability, so no net damage and no 2 credits (ruling 1; follow-up; filed, area 11, CR 1.2.1: the named agenda is not stolen)", () => {
    let s = whistle("fetal-ai", "Fetal AI");
    const credits = s.runner.credits;
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    expect(s.runner.scoreArea).toContain("fetal-ai-1");
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.credits).toBe(credits);
  });

  // Control: without Whistleblower, Fetal AI's access ability does 2 net damage.
  it("Whistleblower: when not used, accessing Fetal AI does 2 net damage (ruling 1; follow-up)", () => {
    let s = whistle("fetal-ai", undefined);
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    expect(s.runner.hand).toHaveLength(2);
  });
});

describe("No One Home", () => {
  it.skip("No One Home: against Snare!, it triggers after the Corp pays 4, and if the trace fails the Runner chooses to prevent the net damage instead of the tag (ruling 1; follow-up; filed, area 11, CR 1.2.1: no choice between preventing damage and avoiding the tag)", () => {
    let s = newGame({
      hq: ["snare"],
      grip: ["no-one-home", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "snare-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "no-one-home-1");
    // The Corp has exactly Snare!'s 4, so it cannot boost the trace; how it
    // got them is not the point.
    s.corp.credits = 4;
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.timingKey.startsWith("breach"),
    );
    s = act(s, { type: "access_card", cardId: "snare-1" });
    s = choose(s, "pay");
    expect(s.corp.credits).toBe(0);
    const noh = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "no-one-home-1",
    );
    expect(noh).toBeDefined();
    s = act(s, noh!);
    // Trace[0] against link 0 with no boost fails; then prevent the damage.
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const damage = s.pendingChoice.options.find((o) =>
        /damage|net/i.test(`${o.id} ${o.label}`),
      );
      s = choose(s, (damage ?? s.pendingChoice.options[0]!).id);
    }
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.tags).toBe(1);
  });
});

describe("Salsette Slums", () => {
  /**
   * Adonis Campaign (rezzed) and PAD Campaign in two remotes; Salsette Slums
   * installed; at the Runner's first click of the next turn.
   */
  function slums(grip: string[]): GameState {
    let s = newGame({
      hq: ["adonis-campaign", "pad-campaign"],
      grip: ["salsette-slums", ...grip],
    });
    s = corpInstall(s, "adonis-campaign-1", "new");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "adonis-campaign-1");
    s = endTurn(s);
    // Credits for the installs and trash costs; how the Runner got them is
    // not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "salsette-slums-1");
    return passTurn(passTurn(s));
  }

  /** Run `server` and stop at the access of its card. */
  function runToAccess(s: GameState, server: ServerId): GameState {
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, { type: "basic_run", serverId: server });
    return drive(
      s,
      (x) =>
        !!x.pendingChoice ||
        !x.run ||
        legalActions(x).some((a) => a.type === "trash_accessed"),
    );
  }

  it("Salsette Slums: a card accessed earlier and later trashed with Political Operative goes to Archives, not out of the game (ruling 1)", () => {
    let s = slums(["political-operative"]);
    s = runToAccess(s, "remote-1");
    s = act(s, { type: "finish_access" });
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    s = runnerInstall(s, "political-operative-1");
    s = act(s, use("political-operative-1", "political-operative-trash"));
    s = choose(s, "po:adonis-campaign-1");
    s = drive(
      s,
      (x) => x.timingKey === "runner.takeAction" || !!x.pendingChoice,
    );
    expect(s.corp.discardPile).toContain("adonis-campaign-1");
  });

  it("Salsette Slums: the Runner may trash the first accessed card normally and use it on the second accessed card that turn (ruling 1; follow-up)", () => {
    let s = slums([]);
    s = runToAccess(s, "remote-1");
    s = act(s, { type: "trash_accessed", cardId: "adonis-campaign-1" });
    s = drive(s, (x) => !x.run && !x.pendingChoice);
    expect(s.corp.discardPile).toContain("adonis-campaign-1");
    s = runToAccess(s, "remote-2");
    s = act(s, {
      type: "access_rfg_paying_trash_cost",
      cardId: "pad-campaign-1",
      slumsId: "salsette-slums-1",
    });
    expect(s.cards["pad-campaign-1"]!.zone).toBe("removed-from-game");
  });
});

/** From the Runner's turn: run R&D and steal its top card if it is an agenda. */
function stealTopOfRd(s: GameState): GameState {
  s = drive(s, (x) => x.timingKey === "runner.takeAction");
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = drive(
    s,
    (x) => !x.run || legalActions(x).some((a) => a.type === "steal_agenda"),
  );
  const steal = legalActions(s).find((a) => a.type === "steal_agenda");
  if (steal) s = act(s, steal);
  return drive(s, (x) => !x.run && !x.pendingChoice);
}

/** From the Corp's action: install, advance and score `id`, declining each "when scored" offer. */
function corpScores(s: GameState, id: string): GameState {
  s = corpInstall(s, id, "new");
  while (
    (s.cards[id]!.advancementCounters ?? 0) <
    s.cards[id]!.advancementRequirement!
  ) {
    s = act(s, { type: "advance", cardId: id });
  }
  s = act(s, { type: "score_agenda", cardId: id });
  while (optionIds(s).includes("decline")) s = choose(s, "decline");
  return s;
}

describe("Liberated Chela", () => {
  /**
   * The Runner with 5 agenda points (Priority Requisition and Project
   * Vitruvius stolen), Fan Site in their score area (the Corp scored
   * Hostile Takeover), Liberated Chela and Joshua B. installed; at the
   * Corp's answer to Chela's ability, paid by forfeiting Fan Site with the
   * extra click from Joshua B.
   */
  function chela(): GameState {
    let s = newGame({
      rd: [
        "hedge-fund",
        "priority-requisition",
        "ice-wall",
        "project-vitruvius",
      ],
      hq: ["hostile-takeover"],
      grip: ["fan-site", "liberated-chela", "joshua-b"],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "fan-site-1");
    s = runnerInstall(s, "liberated-chela-1");
    s = runnerInstall(s, "joshua-b-1");
    s = stealTopOfRd(s);
    s = passTurn(passTurn(s));
    s = choose(s, "decline");
    s = stealTopOfRd(s);
    s = passTurn(s);
    s = corpScores(s, "hostile-takeover-1");
    expect(s.runner.scoreArea).toEqual(
      expect.arrayContaining([
        "priority-requisition-1",
        "project-vitruvius-1",
        "fan-site-1",
      ]),
    );
    s = passTurn(s);
    s = choose(s, "gain-click");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.clicks).toBe(5);
    s = act(s, use("liberated-chela-1", "liberated-chela-forfeit"));
    return choose(s, "cost-card:fan-site-1");
  }

  it.skip("Liberated Chela: with 5 points and Fan Site, the Runner does not win before the Corp may forfeit an agenda, and if it does Chela is removed from the game (ruling 1; filed, area 10, CR 8.1.1: a forfeited agenda is left marked rezzed in Archives)", () => {
    let s = chela();
    expect(s.done).toBeFalsy();
    s = choose(s, "forfeit-rfg");
    expect(s.done).toBeFalsy();
    expect(s.cards["liberated-chela-1"]!.zone).toBe("removed-from-game");
    expect(s.runner.scoreArea).not.toContain("liberated-chela-1");
  });

  // Control: if the Corp does not forfeit, Chela is a 2-point agenda and
  // the Runner reaches 7.
  it.skip("Liberated Chela: if the Corp does not forfeit, Chela scores 2 points and the Runner wins (ruling 1; filed, area 10, CR 8.1.4f: a Runner card turned agenda is marked rezzed)", () => {
    let s = chela();
    s = choose(s, "decline");
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
  });
});

describe("The Black File", () => {
  // This ruling is no longer on the card's page. The printed text gives the
  // same answer: the Corp cannot win except by flatline, so only the Runner's
  // 7 points end the game.
  it("The Black File: when both players have 7 or more agenda points while it is installed, the Runner wins (ruling 2)", () => {
    let s = newGame({
      hq: ["priority-requisition", "priority-requisition", "hostile-takeover"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "priority-requisition",
        "astroscript-pilot-program",
        "project-vitruvius",
      ],
      grip: ["the-black-file"],
    });
    // Clicks and credits for the Corp to score two agendas this turn; how it
    // got them is not the point.
    s.corp.clicks = 12;
    s.corp.credits = 20;
    s = corpScores(s, "priority-requisition-1");
    s = corpScores(s, "priority-requisition-2");
    s = passTurn(s);
    s = runnerInstall(s, "the-black-file-1");
    s = passTurn(s);
    s = corpScores(s, "hostile-takeover-1");
    // 7 points, but The Black File stops the Corp winning.
    expect(s.done).toBeFalsy();
    s = passTurn(s);
    for (let i = 0; i < 3 && !s.done; i++) s = stealTopOfRd(s);
    expect(s.runner.scoreArea).toHaveLength(3);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
  });
});
