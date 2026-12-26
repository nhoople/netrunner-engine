/**
 * TL-rulings batch g10: determining candidates (CR 7.4), from the
 * gap-finder run G10 (run-G10-cr-7.4-7.5.md), situations G10-1 to G10-6
 * and G10-12.
 *
 * CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 * object, that object ceases to be a candidate. It cannot become a candidate
 * as long as accessing it remains prohibited." CR 9.10.1: "Once a lingering
 * effect is created, it exists independently of its source even if the
 * source becomes inactive." CR 7.4.2b: "as long as the Runner has accessed
 * a card during the indicated run, they are prohibited from accessing other
 * cards during that run." CR 7.4.4: "When the random access limit is reached
 * during a breach of HQ or R&D, all candidates in the zone corresponding to
 * the breached server cease to be candidates, and no cards in that zone can
 * become candidates for the remainder of that breach." CR 7.4.6d: "If a card
 * enters the Corp's discard pile during a breach of Archives, that card
 * becomes a candidate." CR 7.4.7b: with Showing Off, "treat rule 7.4.1c as
 * if it said "bottom" instead of "top" and rule 7.4.7a as if it said
 * "bottommost" instead of "topmost"."
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must, pick } from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

const HQ_RANDOM = "hq:random-card";

/** The cards the breach offers for access now (a random HQ card is `hq:random-card`). */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

function listed(s: GameState, type: Action["type"]): boolean {
  return legalActions(s).some((a) => a.type === type);
}

/**
 * Walk the run passively (every window passed, no jack out, the breach
 * option taken) until the breach offers a card, a choice other than the
 * breach opens, or the run ends.
 */
function toBreach(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    s = drive(s, (x) => !x.run || offers(x).length > 0);
    if (s.pendingChoice?.options.some((o) => o.id === "breach")) {
      s = pick(s, "breach");
      continue;
    }
    return s;
  }
  throw new Error("toBreach: no breach");
}

/** Finish the access in progress, when the engine has not finished it already. */
function finishAccess(s: GameState): GameState {
  return listed(s, "finish_access") ? must(s, { type: "finish_access" }) : s;
}

/** Pass the windows of the Corp's action until the upgrade `cardId` may be rezzed in this run, and rez it. */
function rezDuringRun(s: GameState, cardId: string): GameState {
  s = drive(s, (x) =>
    legalActions(x).some((a) => a.type === "rez_asset" && a.cardId === cardId),
  );
  return must(s, { type: "rez_asset", cardId });
}

describe("Ash's trace keeps HQ cards from being candidates after Ash is trashed (CR 7.4.2, 9.10.1) [G10-1]", () => {
  function ashGame(rezAsh: boolean): GameState {
    let s = newGame({
      hq: ["ash-2x3zb9cy", "hedge-fund", "hedge-fund", "pad-campaign"],
      grip: ["docklands-pass"],
    });
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: "hq" });
    if (rezAsh) s = rez(s, "ash-2x3zb9cy-1");
    s = endTurn(s);
    // Docklands Pass costs 2: the Runner keeps 3, Ash's trash cost.
    s = runnerInstall(s, "docklands-pass-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    return toBreach(s);
  }

  it("after the successful trace the Runner accesses Ash, pays 3 to trash it, and no HQ card becomes a candidate: the breach ends after 1 access", () => {
    let s = ashGame(true);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(2);
    expect(offers(s)).toEqual(["ash-2x3zb9cy-1"]);
    s = must(s, { type: "access_card", cardId: "ash-2x3zb9cy-1" });
    const credits = s.runner.credits;
    s = must(s, { type: "trash_accessed", cardId: "ash-2x3zb9cy-1" });
    expect(s.runner.credits).toBe(credits - 3);
    expect(s.cards["ash-2x3zb9cy-1"]!.zone).toBe("corp:archives");
    s = finishAccess(s);
    // "the Runner cannot access any cards other than Ash 2X3ZB9CY for the
    // remainder of this run": a lingering effect that outlives Ash.
    expect(offers(s)).toEqual([]);
    expect(applyAction(s, { type: "access_card", cardId: HQ_RANDOM }).ok).toBe(
      false,
    );
  });

  it("control: Ash unrezzed (no trace), Docklands Pass lets the Runner access Ash and 2 random HQ cards", () => {
    let s = ashGame(false);
    expect(anyOrder(offers(s))).toEqual(
      anyOrder(["ash-2x3zb9cy-1", HQ_RANDOM]),
    );
    let random = 0;
    for (let i = 0; i < 10 && offers(s).includes(HQ_RANDOM); i++) {
      s = finishAccess(must(s, { type: "access_card", cardId: HQ_RANDOM }));
      random++;
    }
    expect(random).toBe(2);
  });
});

describe("Adrian Seis's psi game decides which candidates remain (CR 7.4.2) [G10-2]", () => {
  function adrianGame(runnerBid: number, corpBid: number): GameState {
    let s = newGame({
      hq: ["adrian-seis", "hedge-fund", "hedge-fund", "pad-campaign"],
    });
    s = corpInstall(s, "adrian-seis-1", { root: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    // Rezzed during the run: Adrian's own "when your turn ends" move is not
    // what this tests.
    s = rezDuringRun(s, "adrian-seis-1");
    s = drive(s, (x) => listed(x, "psi_runner_bid"));
    s = must(s, { type: "psi_runner_bid", amount: runnerBid });
    s = must(s, { type: "psi_corp_bid", amount: corpBid });
    return toBreach(s);
  }

  it("bids match: Adrian is never a candidate, and 1 random HQ card is accessed", () => {
    let s = adrianGame(0, 0);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(2);
    expect(offers(s)).toEqual([HQ_RANDOM]);
    expect(
      applyAction(s, { type: "access_card", cardId: "adrian-seis-1" }).ok,
    ).toBe(false);
    s = finishAccess(must(s, { type: "access_card", cardId: HQ_RANDOM }));
    expect(offers(s)).toEqual([]);
  });

  it("bids differ: the Runner accesses Adrian and pays 2 to trash it, and the HQ cards stay non-candidates", () => {
    let s = adrianGame(0, 1);
    expect(offers(s)).toEqual(["adrian-seis-1"]);
    s = must(s, { type: "access_card", cardId: "adrian-seis-1" });
    const credits = s.runner.credits;
    s = must(s, { type: "trash_accessed", cardId: "adrian-seis-1" });
    expect(s.runner.credits).toBe(credits - 2);
    s = finishAccess(s);
    expect(offers(s)).toEqual([]);
    expect(applyAction(s, { type: "access_card", cardId: HQ_RANDOM }).ok).toBe(
      false,
    );
  });
});

describe("Queen's Gambit's card is not a candidate in the same turn (CR 7.4.2) [G10-3]", () => {
  function gambitRemote(): { s: GameState; remote: ServerId } {
    let s = newGame({
      hq: ["priority-requisition", "strongbox"],
      grip: ["queens-gambit"],
    });
    s = corpInstall(s, "priority-requisition-1", "new");
    const remote = serverOf(s, "priority-requisition-1");
    s = corpInstall(s, "strongbox-1", { root: remote });
    return { s: endTurn(s), remote };
  }

  it("after Queen's Gambit places 3 counters on the agenda, a run on its remote offers only the upgrade, and the agenda cannot be accessed or stolen", () => {
    const g = gambitRemote();
    let s = g.s;
    const credits = s.runner.credits;
    s = play(s, "queens-gambit-1");
    // "Place up to 3 advancement counters on 1 unrezzed card in the root of
    // a remote server": 3 on the agenda.
    s = act(s, {
      type: "choose_option",
      optionId: "qg:priority-requisition-1:3",
    });
    expect(s.cards["priority-requisition-1"]!.advancementCounters).toBe(3);
    expect(s.runner.credits).toBe(credits + 6);
    s = act(s, { type: "basic_run", serverId: g.remote });
    s = toBreach(s);
    expect(offers(s)).toEqual(["strongbox-1"]);
    expect(
      applyAction(s, { type: "access_card", cardId: "priority-requisition-1" })
        .ok,
    ).toBe(false);
    s = finishAccess(must(s, { type: "access_card", cardId: "strongbox-1" }));
    expect(offers(s)).toEqual([]);
    expect(s.runner.scoreArea).not.toContain("priority-requisition-1");
  });

  it("control: without Queen's Gambit, the run offers both the agenda and the upgrade", () => {
    const g = gambitRemote();
    let s = act(g.s, { type: "basic_run", serverId: g.remote });
    s = toBreach(s);
    expect(anyOrder(offers(s))).toEqual(
      anyOrder(["priority-requisition-1", "strongbox-1"]),
    );
  });
});

describe("Showing Off presents R&D candidates from the bottom up (CR 7.4.7b) [G10-4]", () => {
  it("with R&D Interface, the first access is the bottom card of R&D, then the second from the bottom; the top card is never offered or shown to the Runner", () => {
    let s = newGame({
      rd: ["hedge-fund", "pad-campaign", "ice-wall", "enigma"],
      grip: ["r-d-interface", "showing-off"],
    });
    s = endTurn(s);
    // R&D Interface costs 4 and Showing Off 2: the Runner takes a credit
    // between them.
    s = runnerInstall(s, "r-d-interface-1");
    s = act(s, { type: "basic_gain_credit" });
    const deck = [...s.corp.deck];
    expect(deck.length).toBeGreaterThanOrEqual(3);
    const top = deck[0]!;
    const bottom = deck[deck.length - 1]!;
    const nextUp = deck[deck.length - 2]!;
    s = act(s, {
      type: "play_event",
      cardId: "showing-off-1",
      serverId: "rd",
    });
    s = toBreach(s);
    const seen = (x: GameState) =>
      JSON.stringify(engineIdView(x, "runner")).includes(top);
    expect(offers(s)).toEqual([bottom]);
    expect(seen(s)).toBe(false);
    s = must(s, { type: "access_card", cardId: bottom });
    // The Runner's view names the card accessed, so it would name the top
    // card if the Runner had seen it.
    expect(JSON.stringify(engineIdView(s, "runner"))).toContain(bottom);
    s = finishAccess(s);
    expect(offers(s)).toEqual([nextUp]);
    expect(seen(s)).toBe(false);
    s = finishAccess(must(s, { type: "access_card", cardId: nextUp }));
    expect(offers(s)).toEqual([]);
    expect(seen(s)).toBe(false);
  });
});

describe("A card Seidr Laboratories adds to R&D after the limit is reached is not a candidate (CR 7.4.4, 7.4.6c) [G10-5]", () => {
  it("the Runner steals the top agenda paying Strongbox's click; the Corp adds an Archives card to the top of R&D; only Strongbox is still offered", () => {
    let s = newGame({
      corpIdentity: "seidr-laboratories-destiny-defined",
      hq: ["strongbox", "hedge-fund"],
      rd: ["pad-campaign", "priority-requisition"],
    });
    // Hedge Fund leaves Archives holding a faceup card and pays for Strongbox.
    s = play(s, "hedge-fund-1");
    s = corpInstall(s, "strongbox-1", { root: "rd" });
    s = rez(s, "strongbox-1");
    s = endTurn(s);
    expect(s.corp.deck[0]).toBe("priority-requisition-1");
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = toBreach(s);
    expect(anyOrder(offers(s))).toEqual(
      anyOrder(["priority-requisition-1", "strongbox-1"]),
    );
    s = must(s, { type: "access_card", cardId: "priority-requisition-1" });
    const clicks = s.runner.clicks;
    s = must(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
    expect(s.runner.clicks).toBe(clicks - 1);
    // Seidr Laboratories: "you may add 1 card from Archives to the top of R&D".
    // Paying the click starts it, and it resolves before the steal (CR 1.16.10c).
    expect(s.runner.scoreArea).toEqual([]);
    const add = s.pendingChoice?.options.find((o) =>
      o.id.includes("hedge-fund-1"),
    );
    expect(add, "Seidr's offer to add Hedge Fund").toBeDefined();
    s = must(s, { type: "choose_option", optionId: add!.id });
    expect(s.corp.deck[0]).toBe("hedge-fund-1");
    expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
    s = finishAccess(s);
    expect(offers(s)).toEqual(["strongbox-1"]);
  });
});

describe("Maw's card trashed into Archives during its breach becomes a candidate and stays facedown (CR 7.4.6d, 7.3.2a) [G10-6]", () => {
  it("the Runner accesses the upgrade in the root of Archives and leaves it; a random HQ card goes to Archives facedown, is offered, and stays facedown after the access", () => {
    let s = newGame({
      hq: ["strongbox", "hedge-fund", "pad-campaign", "enigma"],
      grip: ["maw"],
    });
    s = corpInstall(s, "strongbox-1", { root: "archives" });
    s = endTurn(s);
    const hq = [...s.corp.hand];
    expect(hq.length).toBeGreaterThanOrEqual(1);
    // Maw costs 6: the Runner takes a credit first.
    s = act(s, { type: "basic_gain_credit" });
    s = runnerInstall(s, "maw-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toBreach(s);
    expect(offers(s)).toEqual(["strongbox-1"]);
    s = finishAccess(must(s, { type: "access_card", cardId: "strongbox-1" }));
    expect(s.cards["strongbox-1"]!.zone).toBe("server:archives:root");
    const trashed = s.corp.discardPile.filter((id) => hq.includes(id));
    expect(trashed.length, "Maw trashed 1 card from HQ").toBe(1);
    const card = trashed[0]!;
    expect(s.cards[card]!.faceup).toBe(false);
    expect(offers(s)).toEqual([card]);
    s = finishAccess(must(s, { type: "access_card", cardId: card }));
    expect(s.cards[card]!.zone).toBe("corp:archives");
    expect(s.cards[card]!.faceup).toBe(false);
    expect(engineIdView(s, "spectator").self.discardPile).not.toContain(card);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).not.toContain(
      card,
    );
  });
});

describe("Hudson 1.0's subroutine ends the breach after the first access (CR 7.4.2b) [G10-12]", () => {
  function hudsonGame(rezHudson: boolean): GameState {
    let s = newGame({
      hq: ["hudson-1-0", "strongbox", "hedge-fund", "pad-campaign", "enigma"],
      grip: ["docklands-pass"],
    });
    s = corpInstall(s, "hudson-1-0-1", { ice: "hq" });
    s = corpInstall(s, "strongbox-1", { root: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "docklands-pass-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    if (rezHudson) {
      s = drive(s, (x) => listed(x, "rez_ice"));
      s = must(s, { type: "rez_ice", cardId: "hudson-1-0-1" });
    }
    // The Runner breaks nothing: both subroutines resolve.
    return toBreach(s);
  }

  for (const first of ["strongbox-1", HQ_RANDOM]) {
    it(`the Runner lets a subroutine fire; with Docklands Pass, after accessing ${first === HQ_RANDOM ? "a random HQ card" : "the unrezzed upgrade"} first, nothing else is offered`, () => {
      let s = hudsonGame(true);
      expect(anyOrder(offers(s))).toEqual(anyOrder(["strongbox-1", HQ_RANDOM]));
      s = finishAccess(must(s, { type: "access_card", cardId: first }));
      expect(offers(s)).toEqual([]);
    });
  }

  it("control: Hudson left unrezzed, after the upgrade and a random HQ card a second random HQ card is still offered", () => {
    let s = hudsonGame(false);
    s = finishAccess(must(s, { type: "access_card", cardId: "strongbox-1" }));
    s = finishAccess(must(s, { type: "access_card", cardId: HQ_RANDOM }));
    expect(offers(s)).toEqual([HQ_RANDOM]);
  });
});
