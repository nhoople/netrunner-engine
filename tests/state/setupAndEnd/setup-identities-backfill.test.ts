/**
 * Game setup and identities, written from the rules alone (TL-backfill-6):
 *
 * - Ayla "Bios" Rahim: Simulant Specialist: "Before drawing your starting
 *   hand, set aside the top 6 cards of your stack facedown. (You may look at
 *   those cards at any time.) Shuffle 2 of those cards into your stack."
 *   (CR 1.6.1a, 1.6.6, 1.6.6a; ruling 2022-04-24: a mulligan does not touch
 *   the set-aside cards).
 * - Runner cards are never rezzed (CR 8.1.4f).
 * - Identities are faceup in the play area, not in HQ, the grip or a deck
 *   (CR 1.6.1, 3.1.1, 4.6.4a), and the play area is public (CR 4.1.4).
 * - Méliès U: Only the Brightest: "When your discard phase ends, secretly
 *   set your identity to any copy of Méliès U: Only the Brightest."
 *   (CR 1.5.2b, 5.6.3d, 5.6.3e).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions, setupGame } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import type { SetupCard } from "../../../src/state/setupAndEnd/setupGame.js";
import { checkInvariants } from "../../../src/debug/invariants.js";
import { newGame, runnerInstall, toRunnerAction } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

/** 3 copies of each card, ids `<prefix>-<n>` (CR 1.4.3, 1.4.4: a deck of real cards). */
function deck(prefix: string, defIds: readonly string[]): SetupCard[] {
  const cards: SetupCard[] = [];
  for (const defId of defIds) {
    for (let copy = 0; copy < 3; copy++) {
      cards.push({ id: `${prefix}-${cards.length}`, defId });
    }
  }
  return cards;
}

const CORP_CARDS = [
  "hedge-fund",
  "ice-wall",
  "enigma",
  "pad-campaign",
  "hostile-takeover",
  "tithe",
  "palisade",
  "nico-campaign",
  "regolith-mining-license",
  "offworld-office",
  "government-subsidy",
  "manegarm-skunkworks",
  "rashida-jaheem",
  "superconducting-hub",
  "send-a-message",
];

const RUNNER_CARDS = [
  "sure-gamble",
  "creative-commission",
  "overclock",
  "mayfly",
  "carmen",
  "tranquilizer",
  "red-team",
  "vrcation",
  "docklands-pass",
  "pennyshaver",
  "leech",
  "unity",
  "telework-contract",
  "jailbreak",
  "marjanah",
];

/** A game set up from two 45-card decks, at its first setup decision (CR 1.6). */
function setup(runnerIdentity: string): GameState {
  return setupGame({
    corp: {
      identityId: "haas-bioroid-precision-design",
      cards: deck("c", CORP_CARDS),
    },
    runner: { identityId: runnerIdentity, cards: deck("r", RUNNER_CARDS) },
    random: () => 0.5,
  });
}

/** Apply a listed action, returning the new state and the step's events. */
function step(
  s: GameState,
  action: Action,
): { s: GameState; events: GameEvent[] } {
  expect(legalActions(s)).toContainEqual(action);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return { s: result.state, events: result.events };
}

/** The ids of the cards each seat sees in the set-aside zone. */
function setAsideIds(s: GameState): string[] {
  return engineIdView(s, "runner").setAside.map((c) => c.id ?? "?");
}

describe('Ayla "Bios" Rahim sets aside 6 cards before the starting hand and shuffles 2 back (CR 1.6.1a, 1.6.6)', () => {
  it("leaves 4 cards set aside, 36 in the stack and 5 in the grip, and the mulligan does not bring the set-aside cards back (CR 1.6.6a)", () => {
    let s = setup("ayla-bios-rahim-simulant-specialist");

    // Before the starting hand: the top 6 of the 45-card stack are set aside
    // facedown, and no card is drawn yet.
    const runnerView = engineIdView(s, "runner");
    expect(runnerView.self.deckCount).toBe(39);
    expect(runnerView.self.handCount).toBe(0);
    expect(runnerView.setAside).toHaveLength(6);
    const firstSix = setAsideIds(s);

    // The Runner shuffles 2 of those cards into the stack, one choice each.
    for (let i = 0; i < 2; i++) {
      const choice = legalActions(s).find((a) => a.type === "choose_option");
      expect(choice, "the Runner chooses a card to shuffle back").toBeDefined();
      s = step(s, choice!).s;
    }

    // Then the starting hands are drawn: 45 - 6 + 2 - 5 = 36 in the stack.
    const kept = setAsideIds(s);
    expect(kept).toHaveLength(4);
    for (const id of kept) expect(firstSix).toContain(id);
    expect(engineIdView(s, "runner").self.deckCount).toBe(36);
    expect(engineIdView(s, "runner").self.handCount).toBe(5);
    expect(engineIdView(s, "corp").opponent.deckCount).toBe(36);
    expect(engineIdView(s, "corp").opponent.handCount).toBe(5);
    for (const id of kept) {
      expect(s.runner.hand).not.toContain(id);
      expect(s.runner.deck).not.toContain(id);
    }
    // The 2 chosen went back into the stack (or were drawn from it).
    for (const id of firstSix.filter((x) => !kept.includes(x))) {
      expect([...s.runner.deck, ...s.runner.hand]).toContain(id);
    }

    // The Runner may look at the set-aside cards; the Corp may not (facedown).
    for (const card of engineIdView(s, "runner").setAside) {
      expect(card.title).not.toBeNull();
    }
    expect(engineIdView(s, "corp").setAside).toHaveLength(4);
    for (const card of engineIdView(s, "corp").setAside) {
      expect(card.faceup).toBe(false);
      expect(card.title).toBeNull();
    }

    // The Corp keeps, then the Runner takes a mulligan (CR 1.6.6a).
    const keep = step(s, { type: "keep_starting_hand" });
    expect(keep.events).toContainEqual({
      kind: "choose_mulligan",
      side: "corp",
      take: false,
    });
    const firstHand = [...keep.s.runner.hand];
    const mulligan = step(keep.s, { type: "mulligan" });
    s = mulligan.s;
    expect(mulligan.events).toContainEqual({
      kind: "choose_mulligan",
      side: "runner",
      take: true,
    });
    // The old hand went back into the stack and a new one was drawn: each
    // a card move.
    for (const id of firstHand) {
      expect(mulligan.events).toContainEqual({
        kind: "move_card",
        card: id,
        from: "runner:grip",
        to: "runner:stack",
      });
    }

    // The set-aside cards are not in the deck, so the mulligan leaves them.
    expect(setAsideIds(s)).toEqual(expect.arrayContaining(kept));
    expect(setAsideIds(s)).toHaveLength(4);
    expect(engineIdView(s, "runner").self.deckCount).toBe(36);
    expect(engineIdView(s, "runner").self.handCount).toBe(5);
    for (const id of kept) {
      expect(s.runner.hand).not.toContain(id);
      expect(s.runner.deck).not.toContain(id);
      expect(
        mulligan.events.filter((e) => e.kind === "move_card" && e.card === id),
      ).toEqual([]);
    }
    expect(checkInvariants(s)).toEqual([]);
  });

  it("control: a Runner identity without a setup ability sets nothing aside: 40 in the stack, 5 in the grip (CR 1.6.6)", () => {
    const s = setup("the-catalyst-convention-breaker");
    const view = engineIdView(s, "runner");
    expect(view.setAside).toEqual([]);
    expect(view.self.deckCount).toBe(40);
    expect(view.self.handCount).toBe(5);
  });
});

describe("Runner cards are never rezzed (CR 8.1.4f)", () => {
  it("no Runner card in the grip, the stack or the identity is rezzed after setup, nor Marjanah once installed", () => {
    let s = newGame({ grip: ["marjanah"], stack: ["marjanah"] });
    const runnerCards = [
      s.runner.identityId,
      ...s.runner.hand,
      ...s.runner.deck,
    ];
    expect(runnerCards).toContain("marjanah-1");
    expect(runnerCards).toContain("marjanah-2");
    for (const id of runnerCards) {
      expect(s.cards[id]!.rezzed, `${id} is rezzed`).not.toBe(true);
    }

    s = runnerInstall(toRunnerAction(s), "marjanah-1");
    expect(engineIdView(s, "runner").self.installed).toContain("marjanah-1");
    expect(s.cards["marjanah-1"]!.rezzed).not.toBe(true);
  });

  it("control: a Corp card the Corp rezzes is rezzed (CR 8.1.2)", () => {
    let s = newGame({ hq: ["pad-campaign"] });
    s = step(s, {
      type: "basic_install",
      cardId: "pad-campaign-1",
      destination: { kind: "new_remote" },
    }).s;
    const rez = legalActions(s).find(
      (a) => a.type === "rez_asset" && a.cardId === "pad-campaign-1",
    );
    expect(rez).toBeDefined();
    s = step(s, rez!).s;
    const root = engineIdView(s, "runner").servers.flatMap((v) => v.root);
    expect(root.find((c) => c.id === "pad-campaign-1")?.rezzed).toBe(true);
  });
});

describe("identities are faceup in the play area, not in HQ or the grip (CR 1.6.1, 3.1.1b, 4.6.4a)", () => {
  it("HQ and the grip hold only the 5-card starting hands as each seat counts them, and each seat sees both identities", () => {
    const s = setup("the-catalyst-convention-breaker");
    const corp = engineIdView(s, "corp");
    const runner = engineIdView(s, "runner");

    // HQ: the starting hand, not the identity (CR 1.6.6).
    expect(corp.self.handCount).toBe(5);
    expect(corp.self.hand).toHaveLength(5);
    expect(corp.self.hand).not.toContain("corp-id");
    expect(runner.opponent.handCount).toBe(5);
    // The grip likewise.
    expect(runner.self.handCount).toBe(5);
    expect(runner.self.hand).toHaveLength(5);
    expect(runner.self.hand).not.toContain("runner-id");
    expect(corp.opponent.handCount).toBe(5);
    // Each deck is the 45 cards less the 5 drawn (CR 1.4.3a: the identity
    // is not part of the deck).
    expect(corp.self.deckCount).toBe(40);
    expect(runner.opponent.deckCount).toBe(40);
    expect(runner.self.deckCount).toBe(40);
    expect(corp.opponent.deckCount).toBe(40);

    // Both identities are faceup in the play area, which is public
    // (CR 4.1.4): each seat sees its own and the other's.
    for (const view of [corp, runner]) {
      const own = view.viewer === "corp" ? "corp-id" : "runner-id";
      const other = view.viewer === "corp" ? "runner-id" : "corp-id";
      expect(view.self.identityId).toBe(own);
      expect(view.opponent.identityId).toBe(other);
    }
    for (const side of ["corp", "runner"] as const) {
      expect(s.cards[`${side}-id`]!.faceup).toBe(true);
    }
  });
});

/** Whether the Corp's view shows Méliès U's choice open. */
function meliesChoiceOpen(s: GameState): boolean {
  const view = engineIdView(s, "corp");
  return (
    view.pendingChoice?.sourceId === view.self.identityId &&
    view.pendingChoice.chooser === "corp"
  );
}

/**
 * Play on passively until the next player's first action: each click takes
 * a credit, each window is passed, a discard to hand size discards any card,
 * and Méliès U's choice keeps the first option offered. Returns the state
 * there and how many times Méliès U's choice opened.
 */
function playTo(
  s: GameState,
  side: "corp" | "runner",
): { s: GameState; meliesChoices: number } {
  let meliesChoices = 0;
  for (let i = 0; i < 300; i++) {
    const view = engineIdView(s, side);
    if (
      view.activeSide === side &&
      view.self.clicks > 0 &&
      !s.run &&
      !s.pendingChoice &&
      legalActions(s).some((a) => a.type === "basic_gain_credit")
    ) {
      return { s, meliesChoices };
    }
    if (meliesChoiceOpen(s)) meliesChoices++;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "choose_option") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(`stuck at ${s.timingKey}: ${legal.map((a) => a.type)}`);
    }
    s = step(s, next).s;
  }
  throw new Error(`the ${side}'s action was not reached`);
}

describe("Méliès U: Only the Brightest resolves once when the Corp's discard phase ends (CR 1.5.2b, 5.6.3d)", () => {
  it("its choice opens once at the end of each Corp turn, then the Runner's turn begins (CR 5.6.3e)", () => {
    let s = newGame({ corpIdentity: "melies-u-only-the-brightest" });
    expect(engineIdView(s, "corp").activeSide).toBe("corp");

    // The Corp's turn ends: the ability resolves once, then the Runner's turn.
    let played = playTo(s, "runner");
    s = played.s;
    expect(played.meliesChoices).toBe(1);
    expect(engineIdView(s, "runner").activeSide).toBe("runner");
    expect(engineIdView(s, "runner").self.clicks).toBe(4);

    // Control: the Runner's discard phase is not "your discard phase".
    played = playTo(s, "corp");
    s = played.s;
    expect(played.meliesChoices).toBe(0);
    expect(engineIdView(s, "corp").activeSide).toBe("corp");

    // The next Corp turn's end triggers it once again.
    played = playTo(s, "runner");
    expect(played.meliesChoices).toBe(1);
    expect(engineIdView(played.s, "runner").activeSide).toBe("runner");
  });
});
