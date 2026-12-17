/**
 * Khusyuk replaces the breach of R&D: the Corp sets aside the top X cards
 * of R&D faceup and the Runner accesses one of them (written from the
 * rules and the printed text alone).
 *
 * Khusyuk: "Run R&D. If successful, instead of breaching R&D, choose an
 * install cost greater than 0[credit]. The Corp sets aside the top X cards
 * of R&D faceup, where X is equal to the number of your installed cards
 * with that printed install cost, up to 6. Access 1 of the set-aside cards.
 * The Corp shuffles the set-aside cards into R&D."
 *
 * CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 * out its effects and makes any choices required." So the Runner chooses
 * the install cost and the card to access; the Corp sets aside and
 * shuffles. CR 6.7.4b: "If successful" abilities can "replace breaching the
 * attacked server with another effect entirely". CR 4.8.2: a card "set
 * aside" is "moved from its current zone to the set-aside zone". CR 4.1.4:
 * the set-aside zone is a public zone, "where cards are freely visible to
 * both players unless they are facedown". CR 7.1.1: "Accessing is the
 * process of the Corp showing one of their cards to the Runner".
 *
 * The rig: Corroder (install cost 2), Kati Jones (install cost 2) and
 * Akamatsu Mem Chip (install cost 1), so a cost of 2 makes X = 2 and a
 * cost of 1 makes X = 1.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { playRunToEnd, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

const RIG = ["corroder-1", "kati-jones-1", "akamatsu-mem-chip-1"];

/**
 * Deal the rig and Khusyuk into the grip and `rd` on top of R&D, then play:
 * the Corp draws `rd[0]` on turn 1 and `rd[1]` on turn 2 (CR 5.6.2); the
 * Runner installs the rig on turn 1 (5 credits pay 2 + 2 + 1) and takes
 * credits to 3 on turn 2, then plays Khusyuk and the run on R&D (no ice)
 * is walked to its success, where the install-cost choice opens.
 * `deck`, when given, is what R&D holds right after the Corp's first draw:
 * a small Corp deck (the placeholder cards the new game starts R&D with
 * leave the game).
 */
function toCostChoice(rd: readonly string[], deck?: readonly string[]) {
  let s = newGame({
    grip: ["corroder", "kati-jones", "akamatsu-mem-chip", "khusyuk"],
    rd,
  });
  if (deck) setZone(s, "corp:rd", deck);
  s = toRunnerAction(s);
  for (const id of RIG) s = runnerInstall(s, id);
  s = endTurn(s);
  s = toRunnerAction(s);
  s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "basic_gain_credit" });
  expect(s.runner.credits).toBe(3);
  expect(s.runner.installed).toEqual(RIG);
  s = act(s, { type: "play_event", cardId: "khusyuk-1", serverId: "rd" });
  return passRun(s);
}

/** Apply one listed action, keeping its events. */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  events.push(...result.events);
  return result.state;
}

/** The install costs the open choice offers, read from its option ids. */
function offeredCosts(s: GameState): number[] {
  return (s.pendingChoice?.options ?? []).map((o) =>
    Number(o.id.replace("khusyuk-cost:", "")),
  );
}

function accessed(events: readonly GameEvent[]): string[] {
  return events.flatMap((e) => (e.kind === "access_card" ? [e.card] : []));
}

const RD_DEAL = [
  "ice-wall",
  "enigma",
  "hedge-fund",
  "hostile-takeover",
  "pad-campaign",
  "neural-katana",
  "beanstalk-royalties",
  "project-atlas",
];

describe("Khusyuk sets aside the top X cards of R&D and the Runner accesses one (Khusyuk, CR 1.14.5, 4.8.2, 4.1.4, 6.7.4b, 7.1.1)", () => {
  it("the Runner chooses a cost of 2, the top 2 cards are set aside faceup and seen by both seats, and the Runner accesses and steals the second; the other is shuffled back and R&D is not breached", () => {
    let s = toCostChoice(RD_DEAL);
    expect(s.corp.deck.slice(0, 3)).toEqual([
      "hedge-fund-1",
      "hostile-takeover-1",
      "pad-campaign-1",
    ]);
    const rdBefore = s.corp.deck.length;
    expect(rdBefore).toBeGreaterThanOrEqual(8);

    // a. The Runner, not the Corp, chooses an install cost greater than 0.
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    const costs = offeredCosts(s);
    expect(costs).toContain(1);
    expect(costs).toContain(2);
    expect(costs).not.toContain(0);
    for (const cost of costs) expect(cost).toBeGreaterThan(0);

    // b. A cost of 2: X = 2 (Corroder and Kati Jones).
    const events: GameEvent[] = [];
    s = step(s, { type: "choose_option", optionId: "khusyuk-cost:2" }, events);
    expect(s.corp.deck.length).toBe(rdBefore - 2);
    expect(s.corp.deck).toContain("pad-campaign-1");
    expect(s.corp.deck[0]).toBe("pad-campaign-1");
    for (const seat of ["corp", "runner"] as const) {
      const view = engineIdView(s, seat);
      expect(anyOrder(view.setAside.map((c) => c.id))).toEqual(
        anyOrder(["hedge-fund-1", "hostile-takeover-1"]),
      );
      expect(anyOrder(view.setAside.map((c) => c.title ?? ""))).toEqual(
        anyOrder(["Hedge Fund", "Hostile Takeover"]),
      );
      for (const card of view.setAside) expect(card.faceup).toBe(true);
    }

    // c. The Runner, not the Corp, is offered exactly the two set-aside cards.
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder([
        "khusyuk-access:hedge-fund-1",
        "khusyuk-access:hostile-takeover-1",
      ]),
    );

    // d. The Runner accesses the second card, Hostile Takeover, and steals it.
    s = step(
      s,
      {
        type: "choose_option",
        optionId: "khusyuk-access:hostile-takeover-1",
      },
      events,
    );
    s = step(s, { type: "steal_agenda", cardId: "hostile-takeover-1" }, events);
    s = playRunToEnd(s, (e) => events.push(...e));

    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(engineIdView(s, "runner").self.scorePoints).toBe(1);
    expect(accessed(events)).toEqual(["hostile-takeover-1"]);

    // e. Hedge Fund is shuffled back into R&D; nothing stays set aside and
    // R&D is never breached.
    expect(s.corp.deck.length).toBe(rdBefore - 1);
    expect(s.corp.deck).toContain("hedge-fund-1");
    expect(s.corp.deck).toContain("pad-campaign-1");
    expect(engineIdView(s, "corp").setAside).toEqual([]);
    expect(engineIdView(s, "runner").setAside).toEqual([]);
    expect(events.some((e) => e.kind === "breach_server")).toBe(false);
  });

  it("control: a cost of 1 sets aside only the top card (X = 1, Akamatsu Mem Chip) and offers only it", () => {
    let s = toCostChoice(RD_DEAL);
    const rdBefore = s.corp.deck.length;
    s = act(s, { type: "choose_option", optionId: "khusyuk-cost:1" });

    expect(s.corp.deck.length).toBe(rdBefore - 1);
    expect(s.corp.deck[0]).toBe("hostile-takeover-1");
    expect(engineIdView(s, "runner").setAside.map((c) => c.id)).toEqual([
      "hedge-fund-1",
    ]);
    expect(engineIdView(s, "corp").setAside.map((c) => c.id)).toEqual([
      "hedge-fund-1",
    ]);
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "khusyuk-access:hedge-fund-1",
    ]);
  });
});

describe('Khusyuk with fewer cards in R&D than X sets aside what is there ("the top X cards", CR 4.8.2, 7.1.1)', () => {
  it("R&D holds only Hostile Takeover: a cost of 2 sets aside that one card, the Runner is offered only it, steals it, and R&D ends empty", () => {
    // The Corp's deck is a small one: after its first draw R&D holds
    // Enigma (drawn on turn 2) and Hostile Takeover.
    let s = toCostChoice(
      ["ice-wall", "enigma", "hostile-takeover"],
      ["enigma-1", "hostile-takeover-1"],
    );
    expect(s.corp.deck).toEqual(["hostile-takeover-1"]);

    const events: GameEvent[] = [];
    s = step(s, { type: "choose_option", optionId: "khusyuk-cost:2" }, events);
    expect(s.corp.deck).toEqual([]);
    expect(engineIdView(s, "corp").setAside.map((c) => c.id)).toEqual([
      "hostile-takeover-1",
    ]);
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "khusyuk-access:hostile-takeover-1",
    ]);

    s = step(
      s,
      {
        type: "choose_option",
        optionId: "khusyuk-access:hostile-takeover-1",
      },
      events,
    );
    s = step(s, { type: "steal_agenda", cardId: "hostile-takeover-1" }, events);
    s = playRunToEnd(s, (e) => events.push(...e));

    expect(s.done).toBe(false);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(accessed(events)).toEqual(["hostile-takeover-1"]);
    expect(s.corp.deck).toEqual([]);
    expect(engineIdView(s, "corp").setAside).toEqual([]);
    expect(engineIdView(s, "runner").setAside).toEqual([]);
  });
});

describe("Khusyuk on an empty R&D sets aside and accesses nothing (Khusyuk, CR 4.8.2, 6.7.4b)", () => {
  it("R&D is empty: after a cost of 2 nothing is set aside or accessed, no choice stays open, and the run ends successful", () => {
    // The Corp's deck is a small one: it draws its last card, Enigma, at
    // the start of turn 2 and has not lost.
    let s = toCostChoice(["ice-wall", "enigma"], ["enigma-1"]);
    expect(s.corp.deck).toEqual([]);
    expect(s.done).toBe(false);

    const events: GameEvent[] = [];
    s = step(s, { type: "choose_option", optionId: "khusyuk-cost:2" }, events);
    expect(s.pendingChoice).toBeNull();
    s = playRunToEnd(s, (e) => events.push(...e));

    expect(s.done).toBe(false);
    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(accessed(events)).toEqual([]);
    expect(events.some((e) => e.kind === "breach_server")).toBe(false);
    expect(
      events.some((e) => e.kind === "end_run" && e.outcome === "successful"),
    ).toBe(true);
    expect(engineIdView(s, "corp").setAside).toEqual([]);
    expect(s.runner.scoreArea).toEqual([]);
    // Play continues: the Runner may take their next action.
    s = toRunnerAction(s);
    expect(s.timingKey).toBe("runner.takeAction");
  });
});
