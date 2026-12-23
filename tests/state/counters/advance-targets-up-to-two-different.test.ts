/**
 * Placing 1 advancement counter on each of up to 2 different installed
 * cards the Corp can advance.
 *
 * Shipment from Kaguya: "Place 1 advancement token on each of up to 2
 * different installed cards that can be advanced." Business As Usual, first
 * mode: "Place 1 advancement counter on each of up to 2 installed cards you
 * can advance."
 *
 * CR 1.18.3: "If a card other than an agenda says that it 'can be advanced'
 * or that 'you can advance' that card, the card can be advanced even while
 * it is unrezzed." Ice Wall: "You can advance this ice." "Up to 2" lets
 * the Corp stop after 0 or 1 card; "each of ... 2 different cards" places
 * at most 1 counter on any one card and at most 2 in all.
 *
 * Setup by legal moves: three Ice Walls (A, B, C) installed facedown
 * protecting HQ, R&D and Archives on the Corp's first turn; the operation
 * is played with the Corp's first action of turn 2. The "way to stop" is
 * an option that names none of A, B and C.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
} from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const A = "ice-wall-1";
const B = "ice-wall-2";
const C = "ice-wall-3";
const CARDS = [A, B, C];

const adv = (s: GameState, id: string) => s.cards[id]?.advancementCounters ?? 0;

const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** The option naming `cardId`. */
function optionFor(s: GameState, cardId: string): string {
  const id = optionIds(s).find((o) => o.includes(cardId));
  if (!id) {
    throw new Error(`no option names ${cardId}: ${optionIds(s).join(", ")}`);
  }
  return id;
}

/** The options that name none of A, B and C. */
const stopOptions = (s: GameState) =>
  optionIds(s).filter((o) => !CARDS.some((c) => o.includes(c)));

interface Case {
  title: string;
  source: string;
  /** The game at the first choice of where the counters go. */
  build: () => GameState;
}

/** A, B and C installed facedown; the Corp's first action of turn 2. */
function threeIceWalls(extra: string): GameState {
  let s = newGame({ hq: ["ice-wall", "ice-wall", "ice-wall", extra] });
  s = corpInstall(s, A, { ice: "hq" });
  s = corpInstall(s, B, { ice: "rd" });
  s = corpInstall(s, C, { ice: "archives" });
  return toCorpAction(endTurn(endTurn(s)));
}

const CASES: Case[] = [
  {
    title: "Shipment from Kaguya",
    source: "shipment-from-kaguya-1",
    build: () =>
      play(threeIceWalls("shipment-from-kaguya"), "shipment-from-kaguya-1"),
  },
  {
    title: "Business As Usual",
    source: "business-as-usual-1",
    build: () => {
      const s = play(threeIceWalls("business-as-usual"), "business-as-usual-1");
      // "Resolve 1 of the following": the first mode.
      return act(s, { type: "choose_option", optionId: "adv" });
    },
  },
];

describe.each(CASES)(
  "$title places 1 advancement counter on each of up to 2 different installed cards the Corp can advance (CR 1.18.3)",
  ({ title, source, build }) => {
    it(`${title}: the first choice offers a way to stop, and stopping there places no counter (CR 1.18.3)`, () => {
      const s = build();
      expect(s.pendingChoice?.sourceId, "the card asks the Corp").toBe(source);
      const stops = stopOptions(s);
      expect(stops, "an option that names none of A, B and C").not.toEqual([]);
      const before = snapshot(s);
      const after = act(s, { type: "choose_option", optionId: stops[0]! });
      expect(after.pendingChoice ?? null, "no further choice").toBeNull();
      for (const id of CARDS) {
        expect(adv(after, id), `counters on ${id}`).toBe(adv(before, id));
      }
    });

    it(`${title}: after A takes a counter, the second choice offers B, C and a way to stop, and does not offer A again (CR 1.18.3)`, () => {
      let s = build();
      s = act(s, { type: "choose_option", optionId: optionFor(s, A) });
      expect(adv(s, A), "A has 1 counter").toBe(1);
      expect(s.pendingChoice?.sourceId, "a second choice opens").toBe(source);
      const ids = optionIds(s);
      expect(
        ids.filter((o) => o.includes(A)),
        "options naming A",
      ).toEqual([]);
      expect(
        ids.some((o) => o.includes(B)),
        "an option names B",
      ).toBe(true);
      expect(
        ids.some((o) => o.includes(C)),
        "an option names C",
      ).toBe(true);
      expect(stopOptions(s), "a way to stop").not.toEqual([]);
    });

    it(`${title}: A then B each take 1 counter and no third choice opens, so C has none (CR 1.18.3)`, () => {
      let s = build();
      s = act(s, { type: "choose_option", optionId: optionFor(s, A) });
      s = act(s, { type: "choose_option", optionId: optionFor(s, B) });
      expect(s.pendingChoice ?? null, "no third choice").toBeNull();
      expect(adv(s, A), "A").toBe(1);
      expect(adv(s, B), "B").toBe(1);
      expect(adv(s, C), "C").toBe(0);
    });

    it(`${title}: stopping at the second choice leaves A at 1 and B and C at 0 (CR 1.18.3)`, () => {
      let s = build();
      s = act(s, { type: "choose_option", optionId: optionFor(s, A) });
      const stops = stopOptions(s);
      expect(stops, "a way to stop").not.toEqual([]);
      s = act(s, { type: "choose_option", optionId: stops[0]! });
      expect(s.pendingChoice ?? null, "no further choice").toBeNull();
      expect(adv(s, A), "A").toBe(1);
      expect(adv(s, B), "B").toBe(0);
      expect(adv(s, C), "C").toBe(0);
    });
  },
);
