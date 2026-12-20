/**
 * Official rulings on identities (CR audit tool 1.14, TL-rulings-2, batch
 * identity-2).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Each game is set up by legal moves with the game builder
 * (tests/helpers/game.ts); the expected values come from the printed text
 * and the CR, not from the engine.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
  setupGame,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { startRunAt } from "../helpers/setup.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.9");
});

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/**
 * Pass priority windows until `legalActions` lists an action `match`
 * accepts, and take it. Throws when a choice opens or no window is left to
 * pass first.
 */
function takeWhenListed(
  s: GameState,
  match: (a: Action) => boolean,
): GameState {
  for (let step = 0; step < 10; step++) {
    const legal = legalActions(s);
    const wanted = legal.find(match);
    if (wanted) return take(s, wanted);
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass || s.pendingChoice) break;
    s = take(s, pass);
  }
  throw new Error(`the action was never listed (at ${s.timingKey})`);
}

/** In the approach of the run in progress, the Corp rezzes `iceId` (CR 6.9.2b). */
const rezOnApproach = (s: GameState, iceId: string) =>
  takeWhenListed(s, (a) => a.type === "rez_ice" && a.cardId === iceId);

describe("The Foundry: Refining the Process", () => {
  /**
   * The Foundry with a Tithe protecting HQ and another Tithe in R&D. The
   * Runner runs HQ and the Corp rezzes the Tithe on approach: its first ice
   * rez this turn. Returns the state at the Foundry's search, with the R&D
   * order before it.
   */
  function foundrySearch(): { s: GameState; rdBefore: string[] } {
    let s = newGame({
      corpIdentity: "the-foundry-refining-the-process",
      hq: ["tithe"],
      // The top card goes to HQ in the mandatory draw; the second Tithe
      // stays in R&D.
      rd: ["hedge-fund", "tithe"],
    });
    expect(s.corp.deck).toContain("tithe-2");
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = startRunAt(s, "hq", "approach_ice", 0);
    s = rezOnApproach(s, "tithe-1");
    // The printed "you may search": the Corp takes the search.
    const search = s.pendingChoice?.options.find((o) =>
      /search/i.test(o.label),
    );
    expect(search, "The Foundry offers its search").toBeDefined();
    const rdBefore = [...s.corp.deck];
    s = take(s, { type: "choose_option", optionId: search!.id });
    return { s, rdBefore };
  }

  /** The R&D order with `found` taken out, to see whether it was shuffled. */
  const without = (deck: readonly string[], found: string) =>
    deck.filter((id) => id !== found);

  // The 2017 FAQ answer (the Corp must find the ice if able) was replaced
  // by an NSG rules team update (2025-01). CR 8.7.2e: a player searching a
  // deck for cards with specified criteria may fail to find anything even
  // when a match is there. The printed "Shuffle R&D." follows the search
  // whatever it found.
  it("The Foundry: the Corp may find nothing when another copy of the rezzed ice is in R&D, and R&D is still shuffled (ruling 1; revised, CR 8.7.2e)", () => {
    const { s, rdBefore } = foundrySearch();
    const findNothing = s.pendingChoice?.options.find(
      (o) => o.id !== "choose-card:tithe-2" && !/tithe/i.test(o.label),
    );
    expect(
      findNothing,
      "an option to find nothing beside the Tithe in R&D",
    ).toBeDefined();
    const handBefore = [...s.corp.hand];
    const after = take(s, { type: "choose_option", optionId: findNothing!.id });
    expect(after.pendingChoice).toBeNull();
    expect(after.corp.deck).toContain("tithe-2");
    expect(after.corp.hand).toEqual(handBefore);
    // Shuffled: the same cards, in another order (the seeded shuffle of six
    // cards does not give back the order it was given).
    expect([...after.corp.deck].sort()).toEqual([...rdBefore].sort());
    expect(after.corp.deck).not.toEqual(rdBefore);
  });

  it("The Foundry: the Corp may instead find the other copy, which goes to HQ, and R&D is shuffled (ruling 1; revised, CR 8.7.2e)", () => {
    const { s, rdBefore } = foundrySearch();
    const tithe = s.pendingChoice?.options.find(
      (o) => o.id === "choose-card:tithe-2",
    );
    expect(tithe, "the Tithe in R&D can be found").toBeDefined();
    const after = take(s, { type: "choose_option", optionId: tithe!.id });
    expect(after.corp.hand).toContain("tithe-2");
    expect(after.corp.deck).not.toContain("tithe-2");
    expect([...after.corp.deck].sort()).toEqual(
      without(rdBefore, "tithe-2").sort(),
    );
    expect(after.corp.deck).not.toEqual(without(rdBefore, "tithe-2"));
  });
});

describe("The Outfit: Family Owned and Operated", () => {
  // Valencia Estevez: "The Corp starts the game with 1 bad publicity." The
  // Corp does not take that bad publicity, so The Outfit's "Whenever you
  // take 1 or more bad publicity, gain 3[credit]" does not fire. The Corp
  // starts with 5 credits (CR 1.6.4); setup identity abilities apply at
  // CR 1.6.1a, 1.6.2.
  //
  // The game is set up from two decks with the engine's setupGame (CR 1.6),
  // since newGame swaps the identities in after setup, too late for
  // Valencia's setup ability. Both players keep their hands and the game
  // plays to the Corp's first action.
  /**
   * A game set up with setupGame from two decks, `corpIdentity` against
   * Valencia Estevez, played to the Corp's first action with both starting
   * hands kept. toCorpAction throws if any choice opens on the way.
   */
  function againstValencia(corpIdentity: string): GameState {
    const deck = (side: string, defId: string, n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `${side}-${i}`, defId }));
    return toCorpAction(
      setupGame({
        corp: { identityId: corpIdentity, cards: deck("c", "hedge-fund", 45) },
        runner: {
          identityId: "valencia-estevez-the-angel-of-cayambe",
          cards: deck("r", "sure-gamble", 45),
        },
        random: () => 0.5,
      }),
    );
  }

  it.skip("The Outfit: against Valencia Estevez the Corp starts with 1 bad publicity but does not gain 3 credits for it (ruling 1; filed, area 15, CR 1.2.1: Valencia's starting bad publicity is never applied)", () => {
    const s = againstValencia("the-outfit-family-owned-and-operated");
    expect(s.corp.badPublicity ?? 0).toBe(1);
    expect(s.corp.credits).toBe(5);
  });

  // Control: the same setup with a Corp identity other than The Outfit.
  // Valencia's "The Corp starts the game with 1 bad publicity." gives that
  // Corp 1 bad publicity and nothing else (5 credits, CR 1.6.4).
  it.skip("The Outfit: control, against Valencia Estevez a Corp that is not The Outfit starts with 1 bad publicity and 5 credits (filed, area 15, CR 1.2.1: Valencia's starting bad publicity is never applied)", () => {
    const s = againstValencia("haas-bioroid-engineering-the-future");
    expect(s.corp.badPublicity ?? 0).toBe(1);
    expect(s.corp.credits).toBe(5);
  });

  // Control: when the Corp does take bad publicity (Too Big to Fail: "Gain
  // 7[credit] and take 1 bad publicity."), The Outfit gains 3 credits.
  it("The Outfit: control, taking bad publicity from Too Big to Fail gains 3 credits beside its own 7", () => {
    let s = newGame({
      corpIdentity: "the-outfit-family-owned-and-operated",
      hq: ["too-big-to-fail"],
    });
    const before = snapshot(s);
    s = play(s, "too-big-to-fail-1");
    expectStateDelta(before, s, {
      "corp.credits": 10,
      "corp.badPublicity": { to: 1 },
    });
  });
});

describe("Weyland Consortium: Builder of Nations", () => {
  /**
   * Builder of Nations with `ice` protecting HQ. When `treeLine` is set,
   * the Corp reveals and trashes Tree Line from HQ ("Place 3 advancement
   * counters on 1 installed piece of ice") onto that ice. When
   * `satelliteGrid` is set, Satellite Grid is installed in the root of HQ
   * and rezzed. Plays to the Runner's first action.
   */
  function builderBoard(opts: {
    ice: string;
    treeLine?: boolean;
    satelliteGrid?: boolean;
  }): GameState {
    const hq = [opts.ice];
    if (opts.treeLine) hq.push("tree-line");
    if (opts.satelliteGrid) hq.push("satellite-grid");
    let s = newGame({
      corpIdentity: "weyland-consortium-builder-of-nations",
      hq,
    });
    const iceId = `${opts.ice}-1`;
    s = corpInstall(s, iceId, { ice: "hq" });
    if (opts.treeLine) {
      s = takeWhenListed(
        s,
        (a) => a.type === "use_paid_ability" && a.cardId === "tree-line-1",
      );
      // The only installed ice is the one target; a choice of target, if
      // the engine opens one, names it.
      if (s.pendingChoice) {
        const target = s.pendingChoice.options.find((o) =>
          o.id.includes(iceId),
        );
        expect(target, `Tree Line may target ${iceId}`).toBeDefined();
        s = take(s, { type: "choose_option", optionId: target!.id });
      }
      expect(s.cards[iceId]?.advancementCounters ?? 0).toBe(3);
    }
    if (opts.satelliteGrid) {
      s = corpInstall(s, "satellite-grid-1", { root: "hq" });
      s = rez(s, "satellite-grid-1");
    }
    return toRunnerAction(endTurn(s));
  }

  /** Run HQ, rez `iceId` on approach, and play the run to its end. */
  function runHq(s: GameState, iceId: string): GameState {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [iceId] });
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    return s;
  }

  // It's a Trap!: "[subroutine] The Runner trashes 1 of their installed
  // cards. Trash this ice." Trashing the encountered ice ends the encounter
  // (CR 8.5.10), and an ice with advancement counters is advanced
  // (CR 1.18.4), so Builder of Nations does 1 meat damage.
  it.skip("Weyland Consortium: Builder of Nations: an advanced ice trashed while encountered ends the encounter, so Builder of Nations does 1 meat damage (ruling 1; filed, area 11, CR 8.5.10: trashed advanced ice gives no meat damage)", () => {
    const s = builderBoard({ ice: "its-a-trap", treeLine: true });
    const after = runHq(s, "its-a-trap-1");
    expect(after.cards["its-a-trap-1"]?.zone).toBe("corp:archives");
    expect(after.runner.hand.length).toBe(s.runner.hand.length - 1);
    expect(after.runner.discardPile.length).toBe(
      s.runner.discardPile.length + 1,
    );
  });

  // Control: the same trashed ice with no advancement counters is not
  // advanced (CR 1.18.4), so no meat damage.
  it("Weyland Consortium: Builder of Nations: control, an unadvanced ice trashed while encountered does no meat damage", () => {
    const s = builderBoard({ ice: "its-a-trap" });
    const after = runHq(s, "its-a-trap-1");
    expect(after.cards["its-a-trap-1"]?.zone).toBe("corp:archives");
    expect(after.runner.hand.length).toBe(s.runner.hand.length);
  });

  // Satellite Grid: "Each piece of ice protecting this server is considered
  // to have 1 additional advancement token on it." So an Ice Wall with no
  // counters protecting its server counts as advanced (CR 1.18.4), and its
  // encounter ending (End the run, CR 6.1.4) triggers Builder of Nations.
  it.skip("Weyland Consortium: Builder of Nations: ice with no advancement counters protecting a server with a rezzed Satellite Grid counts as advanced, so Builder of Nations does 1 meat damage (ruling 1; follow-up; filed, area 12, CR 1.18.4: ice protected by Satellite Grid does not count as advanced)", () => {
    const s = builderBoard({ ice: "ice-wall", satelliteGrid: true });
    const after = runHq(s, "ice-wall-1");
    expect(after.runner.hand.length).toBe(s.runner.hand.length - 1);
    expect(after.runner.discardPile.length).toBe(
      s.runner.discardPile.length + 1,
    );
  });

  // Control: the same Ice Wall without Satellite Grid is not advanced.
  it("Weyland Consortium: Builder of Nations: control, the same unadvanced Ice Wall with no Satellite Grid does no meat damage", () => {
    const s = builderBoard({ ice: "ice-wall" });
    const after = runHq(s, "ice-wall-1");
    expect(after.runner.hand.length).toBe(s.runner.hand.length);
  });

  // Control: an Ice Wall with real advancement counters (Tree Line) whose
  // encounter ends with End the run does 1 meat damage, so the run above
  // reaches Builder of Nations.
  it("Weyland Consortium: Builder of Nations: control, an advanced Ice Wall whose encounter ends with End the run does 1 meat damage", () => {
    const s = builderBoard({ ice: "ice-wall", treeLine: true });
    const after = runHq(s, "ice-wall-1");
    expect(after.runner.hand.length).toBe(s.runner.hand.length - 1);
  });
});
