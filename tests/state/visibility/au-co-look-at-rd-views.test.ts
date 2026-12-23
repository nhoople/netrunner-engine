/**
 * AU Co.: The Gold Standard in Clones looks at the top 3 cards of R&D, and
 * only the Corp sees them. Expected values come from the rules and the
 * printed text only:
 *
 * - AU Co.: "Whenever you do damage or trash 1 or more cards from HQ, place
 *   1 power counter on this identity. When your turn begins, you may remove
 *   2 hosted power counters to look at the top 3 cards of R&D. Trash 1 of
 *   those cards and add the rest to HQ."
 * - Hansei Review: "Gain 10[credit]. If there are any cards in HQ, trash 1
 *   of them." (the legal way the counters get there).
 * - CR 1.21.2: "A player should look at that card without showing it to the
 *   other player if it is not normally visible to that player."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D". CR
 *   10.2.2b: "A player cannot learn hidden information without the aid of a
 *   game effect, rule, or another player verbally communicating the
 *   information." CR 10.2.3a: a spectator sees open information only.
 * - CR 4.4.6b: "If a Corp card is not visible to the Runner when it is
 *   trashed or discarded, then it is put in Archives facedown." CR 4.4.6c:
 *   "The facedown cards in Archives are visible only to the Corp."
 *
 * Form: two games that differ only in the definitions of the three cards
 * the Corp looks at (the same ids, `seen-0` to `seen-2`), stepped the same
 * way with `applyAction`; the Runner's and the spectator's views are
 * compared at each stop.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { act, endTurn, play } from "../../helpers/game.js";
import { putCard, replaceIdentity, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEEN = ["seen-0", "seen-1", "seen-2"] as const;
/** Two sets of three cards for the top of R&D: what the Corp looks at. */
const MIXED = ["hedge-fund", "ice-wall", "enigma"] as const;
const OTHER = ["hostile-takeover", "pad-campaign", "hedge-fund"] as const;

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function chooseListed(s: GameState, test: (id: string) => boolean): GameState {
  const a = legalActions(s).find(
    (x) => x.type === "choose_option" && test(x.optionId),
  );
  if (!a) {
    throw new Error(
      `no such option at ${s.timingKey}: ${legalActions(s)
        .map((x) => JSON.stringify(x))
        .join(" | ")}`,
    );
  }
  return hostStep(s, a);
}

/**
 * Play passively (keep hands, take credits, discard to hand size, pass)
 * until a choice opens or `stop` holds. A test-local walk: `newGame` and
 * `endTurn` throw on AU Co.'s turn-begin offer, which is this test's to
 * answer.
 */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 80; i++) {
    if (s.pendingChoice || stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "keep_starting_hand") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = hostStep(s, next);
  }
  throw new Error(`passUntil: no stop (at ${s.timingKey})`);
}

/**
 * A game with AU Co. as the Corp's identity and `top` as the three cards
 * under R&D's top card. Turn 1: the Corp declines AU Co.'s offer if it is
 * made, draws, and plays two Hansei Reviews, each trashing a Hedge Fund from
 * HQ (2 power counters). The Runner takes credits. Returns the first
 * choice of the Corp's turn 2.
 */
function toTurnTwoOffer(top: readonly string[]): GameState {
  let s = createInitialState();
  s.config.stopAfterFirstCycle = false;
  const rd = [
    putCard(s, "hedge-fund", "corp:rd", { id: "rd-draw" }).id,
    ...top.map((defId, i) => putCard(s, defId, "corp:rd", { id: SEEN[i] }).id),
    putCard(s, "hedge-fund", "corp:rd", { id: "rd-rest-1" }).id,
    putCard(s, "hedge-fund", "corp:rd", { id: "rd-rest-2" }).id,
  ];
  setZone(s, "corp:rd", rd);
  setZone(s, "corp:hq", [
    putCard(s, "hansei-review", "corp:hq", { id: "hansei-1" }).id,
    putCard(s, "hansei-review", "corp:hq", { id: "hansei-2" }).id,
    putCard(s, "hedge-fund", "corp:hq", { id: "fodder-1" }).id,
    putCard(s, "hedge-fund", "corp:hq", { id: "fodder-2" }).id,
  ]);
  replaceIdentity(
    s,
    "corp",
    putCard(s, "au-co-the-gold-standard-in-clones", "corp:identity").id,
  );
  const atCorpAction = (x: GameState) =>
    x.activeSide === "corp" && x.timingKey === "corp.takeAction";
  s = passUntil(s, atCorpAction);
  // Turn 1, no counters yet: decline the offer if the engine makes one.
  if (s.pendingChoice) s = chooseListed(s, (id) => id === "decline");
  s = passUntil(s, atCorpAction);
  for (const [hansei, fodder] of [
    ["hansei-1", "fodder-1"],
    ["hansei-2", "fodder-2"],
  ] as const) {
    s = play(s, hansei);
    // The Corp picks the Hedge Fund to trash when asked (the test driver may
    // already have answered); either way 1 card is trashed from HQ.
    if (s.pendingChoice) {
      s = act(s, { type: "choose_option", optionId: `choose-card:${fodder}` });
    }
  }
  s = endTurn(s);
  s = passUntil(s, () => false);
  return s;
}

/** From the turn-2 offer, choose AU Co.'s look (through an ordering choice if one opens). */
function look(s: GameState): GameState {
  if (
    !legalActions(s).some(
      (a) => a.type === "choose_option" && a.optionId === "look",
    )
  ) {
    const auCo = s.pendingChoice?.options.find((o) =>
      o.label?.startsWith("AU Co."),
    );
    if (!auCo) throw new Error("AU Co.'s ability is not offered");
    s = hostStep(s, { type: "choose_option", optionId: auCo.id });
  }
  return chooseListed(s, (id) => id === "look");
}

const VIEWERS: readonly Viewer[] = ["runner", "spectator"];

describe("AU Co.: the Corp looks at the top 3 cards of R&D, the Runner and a spectator do not see them (CR 1.21.2, 10.2.2b)", () => {
  it("the Runner's and the spectator's views at the turn-begin offer are the same whatever the top 3 cards are (CR 10.2.2a)", () => {
    const a = toTurnTwoOffer(MIXED);
    const b = toTurnTwoOffer(OTHER);
    expect(a.timingKey).toBe("corp.turnBegins");
    expect(b.timingKey).toBe(a.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(b, viewer), viewer).toEqual(
        getPublicView(a, viewer),
      );
    }
  });

  it("while the Corp chooses which looked-at card to trash, the Runner's and the spectator's views are the same whatever the 3 cards are (CR 1.21.2, 10.2.2b)", () => {
    const a = look(toTurnTwoOffer(MIXED));
    const b = look(toTurnTwoOffer(OTHER));
    expect(a.pendingChoice?.chooser).toBe("corp");
    expect(b.timingKey).toBe(a.timingKey);
    expect(b.pendingChoice?.options.length).toBe(
      a.pendingChoice?.options.length,
    );
    for (const viewer of VIEWERS) {
      expect(getPublicView(b, viewer), viewer).toEqual(
        getPublicView(a, viewer),
      );
    }
  });

  it("control: the Corp, who looks, sees the cards, so its views of the two games differ at the same stop (CR 1.21.2)", () => {
    const a = look(toTurnTwoOffer(MIXED));
    const b = look(toTurnTwoOffer(OTHER));
    expect(b.timingKey).toBe(a.timingKey);
    expect(getPublicView(b, "corp")).not.toEqual(getPublicView(a, "corp"));
  });

  it("after the Corp trashes 1, it is facedown in Archives and the other 2 are in HQ; the Runner's and the spectator's views are still the same whatever the cards were (CR 4.4.6b, 4.4.6c)", () => {
    const results = [MIXED, OTHER].map((top) => {
      const atLook = look(toTurnTwoOffer(top));
      const before = engineIdView(atLook, "runner");
      const after = chooseListed(atLook, (id) => id.includes("seen-1"));
      return { before, after };
    });
    const [a, b] = results as [(typeof results)[0], (typeof results)[0]];
    expect(b.after.timingKey).toBe(a.after.timingKey);
    for (const viewer of VIEWERS) {
      expect(getPublicView(b.after, viewer), viewer).toEqual(
        getPublicView(a.after, viewer),
      );
    }
    for (const { before, after } of results) {
      const corp = engineIdView(after, "corp");
      expect(corp.self.discardPile).toContain("seen-1");
      expect(corp.self.hand).toEqual(
        expect.arrayContaining(["seen-0", "seen-2"]),
      );
      const runner = engineIdView(after, "runner");
      expect(runner.opponent.discardPileFaceup).not.toContain("seen-1");
      expect(runner.opponent.handCount).toBe(before.opponent.handCount + 2);
      expect(runner.opponent.deckCount).toBe(before.opponent.deckCount - 3);
    }
  });
});
