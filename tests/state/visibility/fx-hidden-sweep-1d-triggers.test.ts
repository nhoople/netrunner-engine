/**
 * A facedown installed Runner card's abilities are not active, so none of
 * its triggered or static abilities may fire or change the game; and a
 * faceup Takobi's trigger fires when another icebreaker fully breaks ice.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 8.1.4d: "A Runner card turned facedown is not considered to be
 *   uninstalled and simply remains in the play area."
 * - CR 9.3.7c: conditional abilities "always contain a trigger condition or
 *   static condition and at least one instruction".
 * - Dadiana Chacon: "Whenever you have 0[credit], trash Dadiana Chacon and
 *   take 3 meat damage."
 * - Snatch and Grab: "Trace[3]. If successful, trash 1 connection. The
 *   Runner can take 1 tag to prevent this."
 * - Rachel Beckman: "If you are tagged, trash this resource."
 * - Zona Sul Shipping: "Trash Zona Sul Shipping if you are tagged."
 * - Councilman: "Whenever the Corp rezzes an asset or upgrade, you may pay
 *   credits equal to its rez cost and trash Councilman. If you do, derez
 *   that asset or upgrade."
 * - e3 Feedback Implants: "Whenever you break a subroutine on a piece of
 *   ice, you may pay 1[credit] to break 1 subroutine on that ice."
 * - Whitespace (the loss): "[subroutine] The Runner loses 3[credit]."
 * - Ixodidae: "Whenever the Corp loses at least 1[credit], gain 1[credit]."
 * - Lamprey (the loss): "Whenever you make a successful run on HQ, the Corp
 *   loses 1[credit]."
 * - Paige Piper: "The first time you install a card each turn (including
 *   Paige Piper), you may search your stack for any number of copies of
 *   that card and add them to your heap."
 * - GAMEDRAGON Pro: "When you install this hardware and when your turn
 *   begins, you may host this hardware on an installed non-AI icebreaker."
 * - Takobi: "Whenever you fully break a piece of ice, you may place 1 power
 *   counter on this program."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds is
 * installed from the grip and trashed, installing the top 3 cards of the
 * stack facedown (the cards under test, then Sure Gamble to make up 3).
 * The faceup cards are then installed from the grip. Each control builds
 * the same game with the card under test installed faceup from the grip
 * instead, and three Sure Gamble installed facedown.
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
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { getCardDef } from "../../../src/cards/load.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HG = "hunting-grounds-1";

interface Deal {
  /** On top of the stack, installed facedown by Hunting Grounds. */
  facedown?: readonly string[];
  /** Installed faceup from the grip after Hunting Grounds, in this order. */
  faceup?: readonly string[];
  /** Kept in the grip. */
  grip?: readonly string[];
  /** Into the stack, under the 3 cards Hunting Grounds installs. */
  stack?: readonly string[];
  /** Into HQ. */
  hq?: readonly string[];
  /** The Corp's first turn, from its first action. */
  corp?: (s: GameState) => GameState;
  /** The Runner's credits at the start of their first turn. */
  credits: number;
}

/** Each card dealt here is the first of its title: `<defId>-1`. */
const id = (defId: string) => `${defId}-1`;

/**
 * At the Runner's first turn, after Hunting Grounds installed the
 * `facedown` cards (and Sure Gamble to make up 3) facedown and the
 * `faceup` cards were installed from the grip.
 */
function build(deal: Deal): GameState {
  const top = [
    ...(deal.facedown ?? []),
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
  ].slice(0, 3);
  const faceup = deal.faceup ?? [];
  let s = newGame({
    hq: deal.hq,
    grip: ["hunting-grounds", ...faceup, ...(deal.grip ?? [])],
    stack: [...top, ...(deal.stack ?? [])],
  });
  if (deal.corp) s = deal.corp(s);
  s = toRunnerAction(endTurn(s));
  // Enough credits for the installs here; how the Runner got them is not
  // what this file is about.
  s.runner.credits = deal.credits;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  for (const defId of faceup) s = runnerInstall(s, id(defId));
  for (const defId of deal.facedown ?? []) {
    const card = s.cards[id(defId)];
    if (card?.zone !== "runner:installed" || card.faceup) {
      throw new Error(`${defId} is not installed facedown`);
    }
  }
  for (const defId of faceup) {
    const card = s.cards[id(defId)];
    if (card?.zone !== "runner:installed" || !card.faceup) {
      throw new Error(`${defId} is not installed faceup`);
    }
  }
  return s;
}

/** The ids of the options the player may choose now. */
function offered(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
}

/** Take the option that accepts (any option that is not a decline). */
function accept(s: GameState): GameState {
  const option = offered(s).find((o) => !/decline/i.test(o));
  if (!option) throw new Error(`no accept option: ${offered(s).join(", ")}`);
  return act(s, { type: "choose_option", optionId: option });
}

/** Take the option that declines. */
function decline(s: GameState): GameState {
  const option = offered(s).find((o) => /decline/i.test(o));
  if (!option) throw new Error(`no decline option: ${offered(s).join(", ")}`);
  return act(s, { type: "choose_option", optionId: option });
}

function expectInstalledFacedown(s: GameState, cardId: string): void {
  expect(s.cards[cardId]?.zone, `${cardId}'s zone`).toBe("runner:installed");
  expect(s.cards[cardId]?.faceup, `${cardId} faceup`).toBe(false);
}

describe("Dadiana Chacon facedown is not trashed at 0 credits (CR 8.1.4a)", () => {
  const dadiana = id("dadiana-chacon");
  const whitespace = id("whitespace");
  // Four Sure Gamble stay in the grip so 3 meat damage does not flatline
  // the Runner.
  const grip = ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"];

  /**
   * The Runner, at exactly 3 credits, encounters rezzed Whitespace on HQ
   * and breaks nothing: its subroutines are about to resolve.
   */
  function encounterWhitespace(deal: {
    facedown?: string[];
    faceup?: string[];
  }) {
    let s = build({
      ...deal,
      grip,
      hq: ["whitespace"],
      // Hunting Grounds costs 2 and Dadiana Chacon 0: 3 credits are left.
      credits: 5,
      corp: (c) => corpInstall(c, whitespace, { ice: "hq" }),
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [whitespace] });
    if (s.runner.credits !== 3) {
      throw new Error(`the Runner has ${s.runner.credits} credits, not 3`);
    }
    return s;
  }

  it("Whitespace's 'The Runner loses 3[credit]' at 3 credits neither trashes a facedown Dadiana Chacon nor deals meat damage (CR 8.1.4a)", () => {
    let s = encounterWhitespace({ facedown: ["dadiana-chacon"] });
    const before = snapshot(s);
    s = passRun(s);
    expectStateDelta(before, s, { "runner.credits": -3 });
    expectInstalledFacedown(s, dadiana);
    expect(s.runner.hand.length, "cards in the grip").toBe(
      before.runner.hand.length,
    );
  });

  it("control: Whitespace's 'The Runner loses 3[credit]' at 3 credits trashes a faceup Dadiana Chacon and deals 3 meat damage (CR 9.3.7c)", () => {
    let s = encounterWhitespace({ faceup: ["dadiana-chacon"] });
    const before = snapshot(s);
    s = passRun(s);
    expectStateDelta(before, s, {
      "runner.credits": -3,
      [`cards.${dadiana}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
      "runner.hand.length": -3,
    });
  });
});

describe("Snatch and Grab with a facedown Rachel Beckman or Zona Sul Shipping (CR 8.1.4a)", () => {
  const kati = id("kati-jones");

  /** Corp's second turn: Snatch and Grab played, the trace won. */
  function snatch(deal: { facedown?: string[]; faceup?: string[] }) {
    let s = build({
      ...deal,
      faceup: [...(deal.faceup ?? []), "kati-jones"],
      hq: ["snatch-and-grab"],
      // Rachel Beckman costs 8, Kati Jones 2, Hunting Grounds 2.
      credits: 12,
    });
    s = toCorpAction(endTurn(s));
    return play(s, id("snatch-and-grab"));
  }

  /** The Corp picks Kati Jones; the Runner takes the tag to prevent it. */
  function takeTag(s: GameState): GameState {
    const pickKati = offered(s).find((o) => o.includes(kati));
    if (!pickKati) throw new Error(`Kati not offered: ${offered(s).join()}`);
    s = act(s, { type: "choose_option", optionId: pickKati });
    const tag = offered(s).find((o) => /tag/.test(o));
    if (!tag) throw new Error(`no take-tag option: ${offered(s).join()}`);
    return act(s, { type: "choose_option", optionId: tag });
  }

  it("a facedown card is not offered as the connection to trash (CR 8.1.4a)", () => {
    const s = snatch({ facedown: ["rachel-beckman", "zona-sul-shipping"] });
    const options = offered(s);
    expect(
      options.some((o) => o.includes(kati)),
      `Kati Jones offered (${options.join(", ")})`,
    ).toBe(true);
    for (const facedown of ["rachel-beckman", "zona-sul-shipping"]) {
      expect(
        options.some((o) => o.includes(id(facedown))),
        `facedown ${facedown} offered (${options.join(", ")})`,
      ).toBe(false);
    }
  });

  for (const card of ["rachel-beckman", "zona-sul-shipping"]) {
    it(`a facedown ${card} stays installed facedown when the Runner takes the tag (CR 8.1.4a)`, () => {
      let s = snatch({ facedown: [card] });
      const before = snapshot(s);
      s = takeTag(s);
      expectStateDelta(before, s, { "runner.tags": 1 });
      expect(s.cards[kati]?.zone, "Kati Jones's zone").toBe("runner:installed");
      expectInstalledFacedown(s, id(card));
    });

    it(`control: a faceup ${card} is trashed when the Runner takes the tag (CR 9.3.7c)`, () => {
      let s = snatch({ faceup: [card] });
      const before = snapshot(s);
      s = takeTag(s);
      expectStateDelta(before, s, {
        "runner.tags": 1,
        [`cards.${id(card)}.zone`]: {
          from: "runner:installed",
          to: "runner:heap",
        },
      });
      expect(s.cards[kati]?.zone, "Kati Jones's zone").toBe("runner:installed");
    });
  }
});

describe("Councilman facedown offers nothing when the Corp rezzes an asset (CR 8.1.4a)", () => {
  const pad = id("pad-campaign");

  /** Corp's second turn: PAD Campaign (installed on turn 1) rezzed after a click. */
  function rezPad(deal: { facedown?: string[]; faceup?: string[] }) {
    let s = build({
      ...deal,
      hq: ["pad-campaign"],
      credits: 8,
      corp: (c) => corpInstall(c, pad, "new"),
    });
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_gain_credit" });
    return rez(s, pad);
  }

  it("the Runner is offered nothing when the Corp rezzes PAD Campaign with Councilman facedown (CR 8.1.4a)", () => {
    const s = rezPad({ facedown: ["councilman"] });
    expect(s.cards[pad]?.rezzed, "PAD Campaign rezzed").toBe(true);
    expect(offered(s), "options offered after the rez").toEqual([]);
    expectInstalledFacedown(s, id("councilman"));
  });

  it("control: a faceup Councilman offers to pay 2 and derez PAD Campaign (CR 9.3.7c)", () => {
    let s = rezPad({ faceup: ["councilman"] });
    expect(offered(s).length, "options offered after the rez").toBeGreaterThan(
      0,
    );
    const before = snapshot(s);
    s = accept(s);
    expectStateDelta(before, s, {
      "runner.credits": -2,
      [`cards.${pad}.rezzed`]: { from: true, to: false },
      [`cards.${id("councilman")}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
  });
});

describe("e3 Feedback Implants facedown offers no extra break (CR 8.1.4a)", () => {
  const gordian = id("gordian-blade");

  /** Encountering rezzed Enigma on HQ, one subroutine broken by Gordian Blade. */
  function breakOne(deal: { facedown?: string[]; faceup?: string[] }) {
    let s = build({
      ...deal,
      faceup: ["gordian-blade", ...(deal.faceup ?? [])],
      hq: ["enigma"],
      credits: 14,
      corp: (c) => corpInstall(c, id("enigma"), { ice: "hq" }),
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    return act(s, {
      type: "break_subroutine",
      breakerId: gordian,
      subIndex: 0,
    });
  }

  it("breaking a subroutine with e3 Feedback Implants facedown offers no 1-credit break (CR 8.1.4a)", () => {
    const s = breakOne({ facedown: ["e3-feedback-implants"] });
    expect(offered(s), "options offered after the break").toEqual([]);
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === gordian &&
          a.subIndex === 1,
      ),
      "Gordian Blade may still break the second subroutine",
    ).toBe(true);
  });

  it("control: a faceup e3 Feedback Implants offers to pay 1 to break another subroutine (CR 9.3.7c)", () => {
    let s = breakOne({ faceup: ["e3-feedback-implants"] });
    expect(
      offered(s).length,
      "options offered after the break",
    ).toBeGreaterThan(0);
    const before = snapshot(s);
    s = accept(s);
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(
      legalActions(s).some((a) => a.type === "break_subroutine"),
      "a subroutine is left to break",
    ).toBe(false);
  });
});

describe("Ixodidae facedown gains nothing when the Corp loses credits (CR 8.1.4a)", () => {
  /** A successful run on HQ with Lamprey installed: the Corp loses 1. */
  function runHq(deal: { facedown?: string[]; faceup?: string[] }) {
    let s = build({
      ...deal,
      faceup: ["lamprey", ...(deal.faceup ?? [])],
      credits: 6,
    });
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    return { before, s };
  }

  it("the Runner gains nothing from a facedown Ixodidae when Lamprey makes the Corp lose 1 (CR 8.1.4a)", () => {
    const { before, s } = runHq({ facedown: ["ixodidae"] });
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(s.runner.credits, "the Runner's credits").toBe(
      before.runner.credits,
    );
  });

  it("control: a faceup Ixodidae gains the Runner 1 when the Corp loses 1 (CR 9.3.7c)", () => {
    const { before, s } = runHq({ faceup: ["ixodidae"] });
    expectStateDelta(before, s, { "corp.credits": -1, "runner.credits": 1 });
  });
});

describe("Paige Piper facedown offers no search (CR 8.1.4a)", () => {
  const corroder = id("corroder");

  /** Turn 2: the Runner's first install is Corroder, with 2 more in the stack. */
  function installCorroder(deal: { facedown?: string[]; faceup?: string[] }) {
    let s = build({
      ...deal,
      grip: ["corroder"],
      stack: ["corroder", "corroder"],
      credits: 6,
    });
    s = toRunnerAction(endTurn(s));
    return runnerInstall(s, corroder);
  }

  it("the first install of a later turn offers no stack search with Paige Piper facedown (CR 8.1.4a)", () => {
    const s = installCorroder({ facedown: ["paige-piper"] });
    expect(s.cards[corroder]?.zone, "Corroder's zone").toBe("runner:installed");
    expect(offered(s), "options offered after the install").toEqual([]);
  });

  it("control: a faceup Paige Piper offers the stack search on the first install of a later turn (CR 9.3.7c)", () => {
    const s = installCorroder({ faceup: ["paige-piper"] });
    expect(
      offered(s).length,
      "options offered after the install",
    ).toBeGreaterThan(0);
  });
});

describe("GAMEDRAGON Pro and facedown cards (CR 8.1.4a)", () => {
  const gordian = id("gordian-blade");
  const corroder = id("corroder");
  const gamedragon = id("gamedragon-pro");

  it("a facedown card is not offered as the installed non-AI icebreaker to host on (CR 8.1.4a)", () => {
    let s = build({
      facedown: ["corroder"],
      faceup: ["gordian-blade"],
      grip: ["gamedragon-pro"],
      credits: 12,
    });
    s = runnerInstall(s, gamedragon);
    const options = offered(s);
    expect(
      options.some((o) => o.includes(gordian)),
      `Gordian Blade offered (${options.join(", ")})`,
    ).toBe(true);
    expect(
      options.some((o) => o.includes(corroder)),
      `facedown Corroder offered (${options.join(", ")})`,
    ).toBe(false);
  });

  it("control: a faceup Corroder is offered as a host (CR 9.3.7c)", () => {
    let s = build({
      faceup: ["gordian-blade", "corroder"],
      grip: ["gamedragon-pro"],
      credits: 12,
    });
    s = runnerInstall(s, gamedragon);
    const options = offered(s);
    expect(
      options.some((o) => o.includes(corroder)),
      `Corroder offered (${options.join(", ")})`,
    ).toBe(true);
  });

  /** On to the Runner's next turn, stopping at a turn-begin choice. */
  function toNextRunnerTurn(s: GameState): GameState {
    s = toCorpAction(endTurn(s));
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    return drive(
      s,
      (x) =>
        x.activeSide === "runner" &&
        x.timingKey === "runner.takeAction" &&
        !x.run,
    );
  }

  it("a facedown GAMEDRAGON Pro offers nothing when the Runner's turn begins (CR 8.1.4a)", () => {
    let s = build({
      facedown: ["gamedragon-pro"],
      faceup: ["gordian-blade"],
      credits: 12,
    });
    s = toNextRunnerTurn(s);
    expect(offered(s), "options offered as the turn begins").toEqual([]);
    expectInstalledFacedown(s, gamedragon);
  });

  it("control: a faceup GAMEDRAGON Pro offers to host on Gordian Blade when the Runner's turn begins (CR 9.3.7c)", () => {
    let s = build({ faceup: ["gordian-blade", "gamedragon-pro"], credits: 12 });
    // Its install offer is declined, so it is still unhosted next turn.
    s = decline(s);
    s = toNextRunnerTurn(s);
    const options = offered(s);
    expect(
      options.some((o) => o.includes(gordian)),
      `Gordian Blade offered (${options.join(", ")})`,
    ).toBe(true);
  });
});

describe("Takobi gets a power counter when another icebreaker fully breaks ice (CR 9.3.7c)", () => {
  it("fully breaking Enigma with Gordian Blade offers Takobi's power counter, and accepting places it (CR 9.3.7c)", () => {
    const gordian = id("gordian-blade");
    const takobi = id("takobi");
    let s = build({
      faceup: ["gordian-blade", "takobi", "cyberdelia"],
      hq: ["enigma"],
      credits: 14,
      corp: (c) => corpInstall(c, id("enigma"), { ice: "hq" }),
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    for (const subIndex of [0, 1]) {
      s = act(s, { type: "break_subroutine", breakerId: gordian, subIndex });
    }
    // The offer may open at once or as the encounter ends: play on until a
    // choice opens or the Runner reaches the breach.
    s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
    expect(
      offered(s).length,
      "options offered after Enigma is fully broken",
    ).toBeGreaterThan(0);
    const before = snapshot(s);
    s = accept(s);
    expectStateDelta(before, s, {
      [`cards.${takobi}.powerCounters`]: { to: 1 },
    });
  });
});

describe("Takobi's offer and Bukhgalter's credits both resolve after one full break (CR 9.6.2)", () => {
  it("fully breaking Rototurret with Bukhgalter places Takobi's counter and still gains Bukhgalter's 2 credits", () => {
    const bukhgalter = id("bukhgalter");
    const takobi = id("takobi");
    let s = build({
      faceup: ["bukhgalter", "takobi"],
      hq: ["rototurret"],
      credits: 14,
      corp: (c) => corpInstall(c, id("rototurret"), { ice: "hq" }),
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("rototurret")] });
    for (const subIndex of [0, 1]) {
      s = act(s, { type: "break_subroutine", breakerId: bukhgalter, subIndex });
    }
    const afterBreaks = s.runner.credits;
    // Answer every offer the full break opens, accepting each, until the
    // Runner reaches the breach.
    for (let i = 0; i < 10; i++) {
      s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
      if (!s.pendingChoice) break;
      s = accept(s);
    }
    expect(s.cards[takobi]!.powerCounters ?? 0, "Takobi's counter").toBe(1);
    expect(s.runner.credits - afterBreaks, "Bukhgalter's credits").toBe(2);
  });
});

describe("Takobi's offer and Cyberdelia's credit both resolve after one full break (CR 9.6.2)", () => {
  it("fully breaking Enigma with Gordian Blade places Takobi's counter and still gains Cyberdelia's 1 credit", () => {
    const gordian = id("gordian-blade");
    const takobi = id("takobi");
    let s = build({
      faceup: ["gordian-blade", "takobi", "cyberdelia"],
      hq: ["enigma"],
      credits: 20,
      corp: (c) => corpInstall(c, id("enigma"), { ice: "hq" }),
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    const beforeBreaks = s.runner.credits;
    for (const subIndex of [0, 1]) {
      s = act(s, { type: "break_subroutine", breakerId: gordian, subIndex });
    }
    for (let i = 0; i < 10; i++) {
      s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
      if (!s.pendingChoice) break;
      s = accept(s);
    }
    expect(s.cards[takobi]!.powerCounters ?? 0, "Takobi's counter").toBe(1);
    // Gordian Blade pays 1 credit for each of Enigma's 2 subroutines (its
    // strength already matches Enigma's 2); Cyberdelia gives 1 back.
    expect(
      s.runner.credits - beforeBreaks,
      "2 credits paid to break, 1 gained from Cyberdelia",
    ).toBe(-2 + 1);
  });
});

describe("Takobi's offer waits for the rest of Umbrella's ability, then resolves (CR 9.6.2)", () => {
  it("Umbrella fully breaks Enigma and opens its draw choice; once that is answered, Takobi's counter is placed", () => {
    const umbrella = id("umbrella");
    const takobi = id("takobi");
    let s = build({
      faceup: ["umbrella", "takobi"],
      hq: ["enigma"],
      credits: 20,
      corp: (c) => corpInstall(c, id("enigma"), { ice: "hq" }),
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    // Umbrella's interface needs a trojan on the ice; its break is run
    // directly so the test needs no trojan.
    s = structuredClone(s);
    const effect = getCardDef("umbrella").paidAbilities![0]!.effect;
    const r = evalEffect({ state: s, sourceId: umbrella }, effect);
    expect(r.ok, "Umbrella's break").toBe(true);
    expect(s.pendingChoice, "Umbrella's draw choice").toBeTruthy();
    for (let i = 0; i < 10; i++) {
      s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
      if (!s.pendingChoice) break;
      s = accept(s);
    }
    expect(s.cards[takobi]!.powerCounters ?? 0, "Takobi's counter").toBe(1);
  });
});
