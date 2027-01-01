/**
 * Setting up a game (CR 1.6) in one place, `src/state/setupAndEnd/setupGame.ts`:
 * identities faceup in the play area (CR 1.6.1, 4.6.4a), decks facedown and
 * shuffled (CR 1.6.5), Adam's directives installed (CR 1.5.3b), then the
 * starting hands (CR 1.6.6) and the Corp's mulligan (CR 1.6.6a). Every card
 * moves through `moveCard`, so each move is a `move_card` event.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  fx,
  setupGame,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { emptyGameState } from "../../../src/state/setupAndEnd/createGame.js";
import { instantiateCard } from "../../../src/cards/instantiateCard.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { SetupGameOptions } from "../../../src/state/setupAndEnd/setupGame.js";
import { checkInvariants } from "../../../src/debug/invariants.js";
import { isPlayAreaZone } from "../../../src/state/zones.js";
import { eventsOf } from "../../helpers/events.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run `npm run fetch-cr` before tests.");
  if (!cardsDataPresent()) throw new Error("Run `npm run fetch-cards`.");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function deck(prefix: string, defId: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, defId }));
}

function setup(patch: Partial<SetupGameOptions> = {}): GameState {
  return setupGame({
    corp: {
      identityId: "haas-bioroid-precision-design",
      cards: deck("c", "hedge-fund", 44),
    },
    runner: {
      identityId: "the-catalyst-convention-breaker",
      cards: deck("r", "sure-gamble", 45),
    },
    random: () => 0.5,
    ...patch,
  });
}

describe("setting up a game (CR 1.6)", () => {
  it("puts each identity faceup in the play area, in no hand or deck (CR 1.6.1, 1.6.1b, 4.6.4a)", () => {
    const s = setup();
    for (const side of ["corp", "runner"] as const) {
      const identity = s.cards[s[side].identityId]!;
      expect(identity.zone).toBe(`${side}:identity`);
      expect(isPlayAreaZone(identity.zone)).toBe(true);
      expect(identity.faceup).toBe(true);
      expect(s[side].hand).not.toContain(identity.id);
      expect(s[side].deck).not.toContain(identity.id);
    }
    // A Runner card is never rezzed (CR 8.1.4f).
    expect(s.cards[s.runner.identityId]!.rezzed).toBe(false);
    // Every card is in exactly one zone (CR 4.1.1c).
    expect(checkInvariants(s)).toEqual([]);
  });

  it("gives each player 5 credits, deals 5 cards each, and stops at the Corp's mulligan (CR 1.6.4, 1.6.6, 1.6.6a)", () => {
    const s = setup();
    expect(s.corp.credits).toBe(5);
    expect(s.runner.credits).toBe(5);
    expect(s.corp.hand).toHaveLength(5);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.corp.deck).toHaveLength(39);
    expect(s.runner.deck).toHaveLength(40);
    for (const id of s.corp.hand) expect(s.cards[id]!.faceup).toBe(false);
    for (const id of s.corp.deck) expect(s.cards[id]!.faceup).toBe(false);
    expect(s.timingKey).toBe("opening.corpMulligan");
  });

  it("is won at 7 agenda points, or at the number the host gives for a shorter game (CR 1.7.2a, 10.3.1c)", () => {
    expect(setup().config.agendaPointsToWin).toBe(7);
    expect(setup({ agendaPointsToWin: 6 }).config.agendaPointsToWin).toBe(6);
  });

  it("moves every card with moveCard: each deck card to its deck, then each starting hand from the top (CR 1.6.5, 1.6.6)", () => {
    const s = setup();
    const moves = eventsOf(s).filter((e) => e.kind === "move_card");
    // 44 + 45 deck cards, then 5 + 5 cards drawn. Each identity is placed
    // where it starts, so it has no move (CR 8.3.1a).
    expect(moves).toHaveLength(44 + 45 + 10);
    const intoDecks = moves.slice(0, 89);
    expect(
      intoDecks.every((e) => e.to === "corp:rd" || e.to === "runner:stack"),
    ).toBe(true);
    const draws = moves.slice(89);
    expect(
      draws.filter((e) => e.from === "corp:rd" && e.to === "corp:hq"),
    ).toHaveLength(5);
    expect(
      draws.filter((e) => e.from === "runner:stack" && e.to === "runner:grip"),
    ).toHaveLength(5);
  });

  it("shuffles each deck with the host's random stream, so the same stream deals the same game (CR 1.6.5)", () => {
    let n = 0;
    const stream = () => () => (n = (n * 9301 + 49297) % 233280) / 233280;
    n = 1;
    const a = setup({ random: stream() });
    n = 1;
    const b = setup({ random: stream() });
    expect(a.corp.hand).toEqual(b.corp.hand);
    expect(a.runner.deck).toEqual(b.runner.deck);
    expect(a.rngState).toBe(b.rngState);
    // Not the order the deck was given in.
    expect(a.runner.deck).not.toEqual(
      deck("r", "sure-gamble", 45)
        .map((c) => c.id)
        .slice(5),
    );
  });

  it("installs Adam's first 3 differently named directives, which are not part of the deck (CR 1.5.3b, 1.5.3c)", () => {
    const s = setup({
      runner: {
        identityId: "adam-compulsive-hacker",
        cards: deck("r", "sure-gamble", 45),
        directives: [
          { id: "d-1", defId: "always-be-running" },
          { id: "d-2", defId: "always-be-running" },
          { id: "d-3", defId: "neutralize-all-threats" },
          { id: "d-4", defId: "safety-first" },
        ],
      },
    });
    expect(s.runner.installed).toEqual(["d-1", "d-3", "d-4"]);
    expect(s.cards["d-2"]).toBeUndefined();
    for (const id of s.runner.installed) {
      expect(s.cards[id]!.zone).toBe("runner:installed");
      expect(s.cards[id]!.faceup).toBe(true);
    }
    expect([...s.runner.hand, ...s.runner.deck]).toHaveLength(45);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("ignores directives for any identity but Adam (CR 1.5.3a)", () => {
    const s = setup({
      runner: {
        identityId: "the-catalyst-convention-breaker",
        cards: deck("r", "sure-gamble", 45),
        directives: [{ id: "d-1", defId: "always-be-running" }],
      },
    });
    expect(s.runner.installed).toEqual([]);
    expect(s.cards["d-1"]).toBeUndefined();
  });
  it("ends the game when the Corp cannot draw its starting hand from R&D (CR 1.6.6, 1.7.2c)", () => {
    const s = setup({
      corp: {
        identityId: "haas-bioroid-precision-design",
        cards: deck("c", "hedge-fund", 3),
      },
    });
    expect(s.corp.hand).toHaveLength(3);
    expect(s.winner).toBe("runner");
    expect(s.winReason).toBe("empty_rd");
    expect(eventsOf(s)).toContainEqual({
      kind: "end_game",
      winner: "runner",
      reason: "empty_rd",
    });
    // The Runner does not go on to draw.
    expect(s.runner.hand).toEqual([]);
  });
});

describe("A game with no cards yet", () => {
  it("starts in the Corp's draw phase, with no identities and nothing forbidden (CR 1.6)", () => {
    const s = emptyGameState({}, "start");
    expect(s).toMatchObject({
      activeSide: "corp",
      turnPhase: "corp_draw",
      restrictions: [],
      cannotScoreOrRezUntilNextCorpTurnCardIds: [],
      rfgPrintedTitlesOnAccess: [],
    });
    expect([s.corp.identityId, s.runner.identityId]).toEqual(["", ""]);
  });
});

describe("what an identity's game-start ability gives before the first turn (CR 1.6.1a)", () => {
  /** The game as set up, with a Corp identity whose game-start ability is `effect`. */
  function startingWith(effect: Effect): GameState {
    return setup({
      instantiate: (defId, id, zone) => {
        const card = instantiateCard(defId, id, zone);
        if (zone === "corp:identity") card.onGameStart = effect;
        return card;
      },
    });
  }
  const gain = (side: "corp" | "runner", amount: number) =>
    fx.do({ kind: "gain_credits", side, amount });
  const has = (s: GameState) => [
    s.corp.credits,
    s.runner.credits,
    s.corp.badPublicity ?? 0,
  ];

  it.each<[string, Effect, number[]]>([
    [
      "credits alone are what the Corp starts with, in place of 5",
      gain("corp", 8),
      [8, 5, 0],
    ],
    [
      "credits and bad publicity are both in place at once",
      fx.seq(
        gain("corp", 10),
        fx.do({ kind: "give_bad_publicity", amount: 1 }),
      ),
      [10, 5, 1],
    ],
    [
      "credits for the Runner wait for the ability",
      gain("runner", 2),
      [5, 5, 0],
    ],
    [
      "an ability that also does something else is no starting amount",
      fx.seq(
        gain("corp", 10),
        fx.do({ kind: "draw", side: "corp", amount: 1 }),
      ),
      [5, 5, 0],
    ],
    [
      "an ability that asks something is no starting amount",
      fx.seq(gain("corp", 10), fx.choose("corp", [])),
      [5, 5, 0],
    ],
  ])("%s", (_, effect, expected) => {
    expect(has(startingWith(effect))).toEqual(expected);
  });
});
