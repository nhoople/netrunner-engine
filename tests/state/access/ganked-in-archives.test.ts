/**
 * Ganked! in the root of Archives is accessed, trashed by its own ability, and
 * accessed again in Archives in the same breach. The Corp cannot trash it a
 * second time, so there is no second encounter.
 *
 * - Ganked!: "When the Runner accesses this upgrade, you may trash it to
 *   choose a rezzed piece of ice protecting this server. The Runner
 *   encounters that ice."
 * - CR 7.4.5: "The new object for the upgrade's existence in the Corp's
 *   discard pile becomes a candidate, so the Runner will access the same
 *   physical card twice during this breach" (its example). CR 7.4.6d: "If a
 *   card enters the Corp's discard pile during a breach of Archives, that card
 *   becomes a candidate."
 * - CR 9.1.8a: "Conditional abilities that meet their conditions when their
 *   source card is accessed are active even while that card is inactive." So
 *   the ability also triggers in Archives, and only its cost stands in the
 *   way.
 * - CR 1.16.11: the trash is a nested cost, "a cost appearing within an
 *   ability's instructions that must be paid while the ability is resolving in
 *   order for some or all of the rest of the effects of that ability to
 *   resolve." CR 1.16.1: "If a player cannot pay the full cost of an action or
 *   ability all at once with cards and counters they control, they cannot use
 *   the effect associated with that cost."
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's discard
 *   pile." A card already there cannot be moved there. The CR says so in as
 *   many words only for the Runner (CR 7.1.5b); a ruling on Ganked! says it of
 *   the Corp and this cost (2020-04-15).
 *
 * Every step is a legal action by real cards. Errand Boy (three times
 * "[subroutine] The Corp gains 1[credit] or draws 1 card.") protects Archives,
 * rezzed as the Runner approaches it, so each encounter shows as credits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, corpInstall, endTurn, newGame } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";
import { must, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ERRAND_BOY = "errand-boy-1";
const GANKED = "ganked-1";
const TRASH = "trash-encounter";

const offered = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && offered(s).length > 0;

/** The Corp trashes Ganked! whenever it may, and takes Errand Boy's credits. */
const corpAnswer = (s: GameState) =>
  optionIds(s).find((id) => id === TRASH || id.startsWith("errand-gain"));

/** Run Archives past Errand Boy, which the Corp rezzes, to the first choice. */
const breachArchives = (s: GameState) =>
  walk(act(s, { type: "basic_run", serverId: "archives" }), choosingAccess, {
    rez: [ERRAND_BOY],
    answer: corpAnswer,
  });

const accessGanked = (s: GameState) =>
  must(s, { type: "access_card", cardId: GANKED });

/** Ganked! installed in the root of Archives, and the Runner accessing it. */
function firstAccess(): GameState {
  let s = newGame({ hq: ["errand-boy", "ganked"] });
  // Enough to rez Errand Boy; where the credits came from is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, ERRAND_BOY, { ice: "archives" });
  s = corpInstall(s, GANKED, { root: "archives" });
  s = breachArchives(endTurn(s));
  expect(offered(s)).toEqual([GANKED]);
  return accessGanked(s);
}

/** The Corp trashes Ganked!; stops at the next choice of a card. */
function afterFirstEncounter(): GameState {
  const s = must(firstAccess(), { type: "choose_option", optionId: TRASH });
  return walk(s, choosingAccess, { answer: corpAnswer });
}

/** Ganked! discarded from HQ, so in Archives before the run begins. */
function discardedThenBreached(): GameState {
  // The mandatory draw is Ganked!, and the Corp discards the last card drawn.
  let s = newGame({
    hq: [
      "errand-boy",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
    ],
    rd: ["ganked"],
  });
  // Enough to rez Errand Boy; where the credits came from is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, ERRAND_BOY, { ice: "archives" });
  s = endTurn(s);
  expect(s.corp.discardPile).toContain(GANKED);
  return breachArchives(s);
}

/** The ice the Runner is shown they are encountering, if any. */
const encountered = (s: GameState): string | null =>
  engineIdView(s, "runner").run?.encounter?.iceId ?? null;

/** Play on, the Corp trashing Ganked! if asked, to an encounter or the end of the run. */
const toEncounterOrEnd = (s: GameState) =>
  walk(s, (x) => !x.run || encountered(x) !== null, { answer: corpAnswer });

const IN_ARCHIVES = [
  [
    "accessed in Archives in the breach in which its own ability trashed it from the root",
    afterFirstEncounter,
  ],
  ["accessed in Archives, where it was discarded", discardedThenBreached],
] as const;

for (const [when, toChoice] of IN_ARCHIVES) {
  describe(`Ganked! ${when} (CR 1.16.1, 1.16.11, 1.19.1)`, () => {
    it.skip("the Corp is not offered to trash it, and cannot (filed, area 11, CR 1.16.1, 1.19.1)", () => {
      const s = accessGanked(toChoice());
      expect(s.cards[GANKED]!.zone).toBe("corp:archives");
      expect(s.cards[ERRAND_BOY]!.rezzed).toBe(true);
      expect(optionIds(s)).not.toContain(TRASH);
      expect(
        applyAction(s, { type: "choose_option", optionId: TRASH }).ok,
      ).toBe(false);
    });

    it.skip("with the Corp trashing it if ever asked, the Runner encounters no ice and the Corp gains nothing for the rest of the run (filed, area 11, CR 1.16.1, 1.16.11)", () => {
      const s = accessGanked(toChoice());
      const end = toEncounterOrEnd(s);
      expect(encountered(end)).toBeNull();
      expect(end.run).toBeNull();
      expect(end.cards[GANKED]!.zone).toBe("corp:archives");
      expect(end.corp.credits).toBe(s.corp.credits);
      expect(end.corp.hand).toEqual(s.corp.hand);
    });
  });
}

describe("Ganked! in the root of Archives, with a rezzed piece of ice protecting Archives (CR 1.16.11, 7.4.5, 7.4.6d)", () => {
  it("control: accessed in the root, the Corp may trash it, and the Runner encounters the ice (CR 1.16.11)", () => {
    const s = firstAccess();
    expect(s.cards[GANKED]!.zone).toBe("server:archives:root");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toContain(TRASH);
    const encounter = toEncounterOrEnd(s);
    expect(encountered(encounter)).toBe(ERRAND_BOY);
    const after = walk(encounter, choosingAccess, { answer: corpAnswer });
    expect(after.cards[GANKED]!.zone).toBe("corp:archives");
    expect(after.corp.credits).toBe(s.corp.credits + 3);
  });

  it("control: once trashed by its own ability it is a candidate in Archives, and the Runner accesses it again (CR 7.4.5, 7.4.6d)", () => {
    const s = afterFirstEncounter();
    expect(anyOrder(offered(s))).toEqual([GANKED]);
    expect(engineIdView(accessGanked(s), "runner").run!.accessingCardId).toBe(
      GANKED,
    );
  });
});
