/**
 * Two full breaks that no icebreaker finishes, written from the CR, the
 * printed text and the verified rulings alone.
 *
 * - Hippo (hardware): "The first time each turn you fully break the
 *   outermost piece of ice protecting the attacked server during a run, you
 *   may remove this hardware from the game to trash that ice."
 * - CR 6.5.7a: "During each encounter, the Runner fully breaks the
 *   encountered ice the first time all subroutines on that ice are broken."
 *
 * 1. Unbroken subroutines are lost, and only a broken one is left.
 *    - Ashigaru (ice): "This ice gains "End the run." for each card in HQ."
 *    - Utopia Shard (resource): "[trash]: The Corp discards 2 cards from HQ
 *      at random."
 *    - CR 9.8.3d, its example: with 3 cards in HQ, the Runner breaks
 *      Ashigaru's first subroutine, then uses Utopia Shard. "Ashigaru
 *      correspondingly loses its last 2 subroutines, leaving behind the
 *      subroutine that was already broken."
 *    What the loss of every subroutine during an encounter does is not
 *    settled by the rules, so nothing here checks it.
 *
 * 2. Subroutines that will not resolve are still unbroken.
 *    - Mass-Driver (icebreaker): "Whenever this program fully breaks a piece
 *      of ice, the first 3 subroutines of the next encounter this run do not
 *      resolve." Ruling (2024-04-12, verified): those subroutines can still
 *      be broken.
 *    - N-Pot (ice, 3 subroutines): "3[credit]: Break 1 subroutine on this
 *      ice. Only the Runner can use this ability." Ruling (2025-06-29,
 *      verified): the subroutines whose threat level is not reached still
 *      count for whether the Runner fully breaks the ice.
 *    - CR 9.8.5: to break a subroutine is to change its status from unbroken
 *      to broken. CR 9.8.6: only unbroken subroutines can be chosen to be
 *      broken.
 *    - Letheia Nisei (upgrade): when the Runner first approaches its server
 *      in a run and the psi bids differ, the Corp may trash it, and "the
 *      Runner moves to the outermost position of this server". It lets
 *      Mass-Driver fully break an inner ice and the next encounter be with
 *      the outermost one, the only ice Hippo is about.
 */
import { describe, expect, it } from "vitest";
import type { Action, GameState } from "../../../src/index.js";
import { effectiveMaxHandSize } from "../../../src/state/continuous/handSize.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  takeOffer,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

const use = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

const HIPPO = "hippo-1";

/** Hippo asks the Runner, and the answers say what each does to `ice`. */
function expectHippoOffer(s: GameState, ice: string): void {
  const choice = engineIdView(s, "runner").pendingChoice;
  expect(choice?.sourceId, "the card asking the Runner").toBe(HIPPO);
  expect(choice?.chooser).toBe("runner");
  expect(anyOrder(choice?.options.map((o) => o.label))).toEqual(
    anyOrder([`Remove Hippo from the game to trash ${ice}`, "Decline"]),
  );
}

/** Nothing is asked, by Hippo or any other card, and Hippo stays installed. */
function expectNoOffer(s: GameState): void {
  expect(s.pendingChoice).toBeNull();
  expect(s.runner.installed).toContain(HIPPO);
}

/** Which of the encountered ice's subroutines the Runner sees as broken, in order. */
const brokenSeen = (s: GameState): boolean[] | undefined =>
  engineIdView(s, "runner").run?.encounter?.broken;

describe("Ashigaru loses its unbroken subroutines to Utopia Shard (CR 6.5.7a, 9.8.3d)", () => {
  const ASHIGARU = "ashigaru-1";
  const CORRODER = "corroder-1";
  const UTOPIA = "utopia-shard-1";

  /**
   * The Runner, with Hippo, Corroder and Utopia Shard, encounters Ashigaru,
   * the only ice on R&D, with `cardsInHq` cards in HQ, and has raised
   * Corroder to Ashigaru's strength.
   */
  function encounter(cardsInHq: number): GameState {
    // HQ holds the dealt cards and the Corp's first draw; Ashigaru leaves it.
    const others = Array.from({ length: cardsInHq - 1 }, () => "hedge-fund");
    let s = newGame({
      hq: ["ashigaru", ...others],
      grip: ["hippo", "corroder", "utopia-shard"],
    });
    // Credits for the rez, installs and breaks: not what is under test.
    s.corp.credits = 30;
    s = endTurn(corpInstall(s, ASHIGARU, { ice: "rd" }));
    s.runner.credits = 30;
    for (const id of [HIPPO, CORRODER, UTOPIA]) s = runnerInstall(s, id);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: [ASHIGARU] });
    for (let strength = 2; strength < 4; strength++) {
      s = takeListed(s, {
        type: "use_paid_ability",
        cardId: CORRODER,
        abilityId: "corroder-pump",
      }).state;
    }
    expect(s.corp.hand).toHaveLength(cardsInHq);
    expect(brokenSeen(s)).toEqual(Array(cardsInHq).fill(false));
    return s;
  }

  const breakSub = (s: GameState, subIndex: number): GameState =>
    takeListed(s, { type: "break_subroutine", breakerId: CORRODER, subIndex })
      .state;

  /** The Runner breaks only the first subroutine, then the Corp discards 2 cards at random. */
  function breakFirstThenDiscardTwo(cardsInHq: number): GameState {
    let s = breakSub(encounter(cardsInHq), 0);
    // One of several is broken: not a full break yet.
    expectNoOffer(s);
    s = takeListed(s, {
      type: "use_paid_ability",
      cardId: UTOPIA,
      abilityId: "utopia-discard",
    }).state;
    expect(s.runner.discardPile).toContain(UTOPIA);
    expect(s.corp.hand).toHaveLength(cardsInHq - 2);
    expect(s.run?.encounter?.iceId).toBe(ASHIGARU);
    return s;
  }

  it("with 3 cards in HQ, the discard leaves only the broken subroutine, so the ice is fully broken and Hippo is offered (CR 6.5.7a, 9.8.3d)", () => {
    expectHippoOffer(breakFirstThenDiscardTwo(3), "Ashigaru");
  });

  it("taking that offer removes Hippo from the game and trashes Ashigaru (card text; CR 6.5.7a)", () => {
    let s = breakFirstThenDiscardTwo(3);
    expectHippoOffer(s, "Ashigaru");
    s = act(s, optionFor(s, "Remove Hippo from the game to trash Ashigaru"));
    expect(s.corp.discardPile).toContain(ASHIGARU);
    expect(s.cards[HIPPO]!.zone).toBe("removed-from-game");
  });

  it("control: with 4 cards in HQ, an unbroken subroutine is left after the discard, so nothing is offered until the Runner breaks it too (CR 6.5.7a, 9.8.3d)", () => {
    const s = breakFirstThenDiscardTwo(4);
    expectNoOffer(s);
    expect(brokenSeen(s)).toEqual([true, false]);
    expectHippoOffer(breakSub(s, 1), "Ashigaru");
  });

  // Ashigaru's count is read again as step 6.9.3c begins, whatever changed
  // HQ. The card is put there by hand: how it came is not the subject.
  it("a card that reached HQ during the encounter gives one more subroutine to resolve (CR 9.8.3d, 6.9.3c)", () => {
    const subsAtResolution = (cards: number) => {
      const s = encounter(1);
      for (let i = 0; i < cards; i++) putCard(s, "hedge-fund", "corp:hq");
      return walk(s, (x) => x.run?.phase !== "encounter_ice" || !x.run).cards[
        ASHIGARU
      ]!.subroutines;
    };
    expect(subsAtResolution(0)).toHaveLength(1);
    expect(subsAtResolution(2)).toHaveLength(3);
  });

  it("a card that left HQ during the encounter takes the last unbroken subroutine with it, so the ice is fully broken as step 6.9.3c begins (CR 6.5.7a, 9.8.3d, 6.9.3c)", () => {
    const atResolution = (cardLeaves: boolean) => {
      const s = breakSub(encounter(2), 0);
      if (cardLeaves) setZone(s, "corp:hq", s.corp.hand.slice(1));
      return walk(
        s,
        (x) => x.pendingChoice?.sourceId === HIPPO || !x.run?.encounter,
      );
    };
    expectHippoOffer(atResolution(true), "Ashigaru");
    expectNoOffer(atResolution(false));
  });
});

describe("N-Pot's own break ability on subroutines Mass-Driver keeps from resolving (CR 9.8.5, 9.8.6, 6.5.7a)", () => {
  type Breaker = "mass-driver" | "gordian-blade";
  const N_POT = "n-pot-1";
  const QUANDARY = "quandary-1";
  const LETHEIA = "letheia-nisei-1";

  /** The Runner pays N-Pot's 3 credits to break one of its subroutines. */
  function useNPot(s: GameState): GameState {
    const { before, state } = takeListed(s, {
      type: "use_paid_ability",
      cardId: N_POT,
      abilityId: "n-pot-break",
    });
    expect(state.runner.credits).toBe(before.runner.credits - 3);
    return state;
  }

  /** `useNPot` this many times, none of which is a full break: nothing is offered. */
  function useNPotTimes(s: GameState, uses: number): GameState {
    for (let i = 0; i < uses; i++) {
      s = useNPot(s);
      expectNoOffer(s);
    }
    return s;
  }

  /**
   * HQ has N-Pot outermost, then Quandary, and Letheia Nisei in its root. In
   * one run the Runner, with Hippo, gets past N-Pot by breaking only its
   * first subroutine (the threat level is 0, so the others do nothing),
   * fully breaks Quandary with `breaker`, and is moved by Letheia Nisei back
   * to N-Pot. Returns the state as that second encounter with N-Pot begins.
   */
  function backAtNPot(breaker: Breaker): GameState {
    let s = newGame({
      hq: ["quandary", "n-pot", "letheia-nisei"],
      grip: ["hippo", breaker],
    });
    // Credits for the rezzes, installs, bids and breaks: not what is under test.
    s.corp.credits = 30;
    s = corpInstall(s, QUANDARY, { ice: "hq" });
    s = corpInstall(s, N_POT, { ice: "hq" });
    s = corpInstall(s, LETHEIA, { root: "hq" });
    s = endTurn(rez(s, LETHEIA));
    s.runner.credits = 30;
    s = runnerInstall(s, HIPPO);
    s = runnerInstall(s, `${breaker}-1`);
    expect(s.servers.hq.ice).toEqual([N_POT, QUANDARY]);

    s = startRun(s, "hq", "encounter_ice", 0, { rez: [N_POT] });
    s = useNPotTimes(s, 1);
    s = walk(s, (x) => x.run?.encounter?.iceId === QUANDARY, {
      rez: [QUANDARY],
    });
    s = takeListed(s, {
      type: "break_subroutine",
      breakerId: `${breaker}-1`,
      subIndex: 0,
    }).state;
    // Fully broken, but not the outermost ice: Hippo's first time is still to come.
    expectNoOffer(s);

    s = walk(s, (x) => !!x.psi);
    s = act(s, { type: "psi_runner_bid", amount: 0 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    expect(s.pendingChoice?.sourceId).toBe(LETHEIA);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = takeOffer(s);
    expect(s.corp.discardPile).toContain(LETHEIA);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = act(s, optionFor(s, "Continue the run"));
    s = walk(s, (x) => x.run?.encounter?.iceId === N_POT);
    expectNoOffer(s);
    return s;
  }

  /**
   * Let the encounter with N-Pot finish: does the Runner get past it to
   * Quandary, the next ice, or does the run end? A question asked on the way
   * throws.
   */
  const getsPastNPot = (s: GameState): boolean =>
    !!walk(s, (x) => !x.run || x.run.encounter?.iceId === QUANDARY).run;

  it("three uses break the three subroutines Mass-Driver keeps from resolving, and the third is a full break, so Hippo is offered then and not before (CR 9.8.5, 9.8.6, 6.5.7a; ruling 2024-04-12)", () => {
    const s = useNPotTimes(backAtNPot("mass-driver"), 2);
    expectHippoOffer(useNPot(s), "N-Pot");
  });

  it.each([0, 1, 2])(
    "control: after %i use(s), the other subroutines do not resolve and are not broken by that: the Runner gets past N-Pot and Hippo is not offered (CR 9.8.5, 6.5.7a)",
    (uses) => {
      const s = useNPotTimes(backAtNPot("mass-driver"), uses);
      expect(getsPastNPot(s)).toBe(true);
    },
  );

  it("control: with Gordian Blade in Mass-Driver's place, each use breaks one subroutine and the third is a full break, so Hippo is offered (CR 9.8.5, 6.5.7a)", () => {
    let s = backAtNPot("gordian-blade");
    expect(brokenSeen(s)).toEqual([false, false, false]);
    for (const broken of [1, 2]) {
      s = useNPotTimes(s, 1);
      expect(brokenSeen(s)?.filter(Boolean)).toHaveLength(broken);
    }
    s = useNPot(s);
    expect(brokenSeen(s)).toEqual([true, true, true]);
    expectHippoOffer(s, "N-Pot");
  });

  it("control: with Gordian Blade in Mass-Driver's place, N-Pot's first subroutine, not broken, resolves and ends the run (CR 9.8.7)", () => {
    expect(getsPastNPot(backAtNPot("gordian-blade"))).toBe(false);
  });
});

describe("Takobi counts a full break no icebreaker finished (CR 6.5.7a)", () => {
  // Takobi (program): "Whenever you fully break a piece of ice, you may place
  // 1 power counter on this program."
  const TAKOBI = "takobi-1";

  /** Takobi asks the Runner; taking the offer places its counter. */
  function expectTakobiCounter(s: GameState): void {
    const choice = engineIdView(s, "runner").pendingChoice;
    expect(choice?.sourceId, "the card asking the Runner").toBe(TAKOBI);
    expect(choice?.chooser).toBe("runner");
    expect(s.cards[TAKOBI]!.powerCounters ?? 0).toBe(0);
    expect(takeOffer(s).cards[TAKOBI]!.powerCounters).toBe(1);
  }

  it("the third use of N-Pot's own ability fully breaks it, so Takobi is offered its counter then and not before", () => {
    let s = newGame({ hq: ["n-pot"], grip: ["takobi"] });
    s.corp.credits = 30;
    s = endTurn(corpInstall(s, "n-pot-1", { ice: "hq" }));
    s.runner.credits = 30;
    s = runnerInstall(s, TAKOBI);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["n-pot-1"] });
    for (let use = 1; use <= 3; use++) {
      expect(s.pendingChoice).toBeNull();
      s = takeListed(s, {
        type: "use_paid_ability",
        cardId: "n-pot-1",
        abilityId: "n-pot-break",
      }).state;
    }
    expectTakobiCounter(s);
  });

  it("Ashigaru losing its unbroken subroutines to Utopia Shard fully breaks it, so Takobi is offered its counter (CR 9.8.3d)", () => {
    let s = newGame({
      hq: ["ashigaru", "hedge-fund", "hedge-fund"],
      grip: ["takobi", "corroder", "utopia-shard"],
    });
    s.corp.credits = 30;
    s = endTurn(corpInstall(s, "ashigaru-1", { ice: "rd" }));
    s.runner.credits = 30;
    for (const id of [TAKOBI, "corroder-1", "utopia-shard-1"])
      s = runnerInstall(s, id);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ashigaru-1"] });
    for (let i = 0; i < 2; i++)
      s = takeListed(s, use("corroder-1", "corroder-pump")).state;
    s = takeListed(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    }).state;
    expect(s.pendingChoice).toBeNull();
    s = takeListed(s, {
      type: "use_paid_ability",
      cardId: "utopia-shard-1",
      abilityId: "utopia-discard",
    }).state;
    expectTakobiCounter(s);
  });
});

describe("a subroutine gained after a full break, then broken, is not a second full break (CR 6.5.7d)", () => {
  // Ashigaru gains a subroutine for each card in HQ. Eden Shard (resource):
  // "[trash]: The Corp draws 2 cards." Curupira (icebreaker): "Whenever this
  // program fully breaks a piece of ice, place 1 power counter on this
  // program."
  const ASHIGARU = "ashigaru-1";

  /** The Runner encounters Ashigaru, 1 card in HQ, with the breaker at strength 4. */
  function encounter(grip: string[], pump: Action, pumps: number): GameState {
    let s = newGame({ hq: ["ashigaru"], grip });
    s.corp.credits = 30;
    putCard(s, "eden-shard", "runner:installed");
    s = endTurn(corpInstall(s, ASHIGARU, { ice: "archives" }));
    s.runner.credits = 30;
    for (const id of grip) s = runnerInstall(s, `${id}-1`);
    s = startRun(s, "archives", "encounter_ice", 0, { rez: [ASHIGARU] });
    for (let i = 0; i < pumps; i++) s = takeListed(s, pump).state;
    expect(brokenSeen(s)).toEqual([false]);
    return s;
  }

  /** The Corp draws 2 cards for Eden Shard: Ashigaru gains two subroutines. */
  function gainTwo(s: GameState): GameState {
    s = takeListed(s, use("eden-shard-1", "eden-draw")).state;
    expect(brokenSeen(s)).toEqual([true, false, false]);
    return s;
  }

  it("Corroder breaks the gained subroutines: Takobi was offered its counter at the first full break and is not offered it again", () => {
    let s = encounter(
      ["takobi", "corroder"],
      use("corroder-1", "corroder-pump"),
      2,
    );
    const breakSub = (subIndex: number) =>
      (s = takeListed(s, {
        type: "break_subroutine",
        breakerId: "corroder-1",
        subIndex,
      }).state);
    breakSub(0);
    expect(s.pendingChoice?.sourceId).toBe("takobi-1");
    s = gainTwo(takeOffer(s));
    breakSub(1);
    breakSub(2);
    expect(brokenSeen(s)).toEqual([true, true, true]);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["takobi-1"]!.powerCounters).toBe(1);
  });

  it("Curupira breaks every subroutine: it gets one power counter, at the first full break", () => {
    const curupira = (abilityId: string) => use("curupira-1", abilityId);
    let s = encounter(["curupira"], curupira("curupira-pump"), 3);
    s = takeListed(s, curupira("curupira-break")).state;
    expect(s.cards["curupira-1"]!.powerCounters).toBe(1);
    s = gainTwo(s);
    s = takeListed(s, curupira("curupira-break")).state;
    s = takeListed(s, curupira("curupira-break")).state;
    expect(brokenSeen(s)).toEqual([true, true, true]);
    expect(s.cards["curupira-1"]!.powerCounters).toBe(1);
  });

  // Valley Grid (upgrade): "Whenever the Runner fully breaks a piece of ice
  // protecting this server, they get -1 maximum hand size until the beginning
  // of your next turn."
  it("Valley Grid takes 1 from the Runner's maximum hand size at the first full break, and no more for the gained subroutines", () => {
    let s = encounter(["corroder"], use("corroder-1", "corroder-pump"), 2);
    putCard(s, "valley-grid", "server:archives:root").rezzed = true;
    const before = effectiveMaxHandSize(s, "runner");
    const breakSub = (subIndex: number) =>
      (s = takeListed(s, {
        type: "break_subroutine",
        breakerId: "corroder-1",
        subIndex,
      }).state);
    breakSub(0);
    expect(effectiveMaxHandSize(s, "runner")).toBe(before - 1);
    s = gainTwo(s);
    breakSub(1);
    breakSub(2);
    expect(brokenSeen(s)).toEqual([true, true, true]);
    expect(effectiveMaxHandSize(s, "runner")).toBe(before - 1);
  });
});
