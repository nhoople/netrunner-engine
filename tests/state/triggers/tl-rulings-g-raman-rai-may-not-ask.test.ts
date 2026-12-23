/**
 * TL-rulings batch g: draws Raman Rai may not swap after, and the draw when
 * the Corp declines. Each draw must still happen normally, with no swap.
 *
 * Written from the rules and the printed text only:
 *
 * - Raman Rai (asset): "Once per turn → When you draw a card, you may lose
 *   [click]. If you do, reveal that card and 1 card in Archives of the same
 *   type. Swap those cards."
 * - CR 3.3.2, 9.1.7: an asset is inactive until rezzed, and so are its
 *   abilities; an unrezzed Raman Rai does not trigger.
 * - CR 9.6.9a: "Players are not required to trigger optional conditional
 *   abilities." CR 9.6.9d: the ability is used once an optional component
 *   of its effect is carried out (losing [click]); a once-per-turn ability
 *   that is used does not trigger again that turn.
 * - CR 1.16.11a: "[player] may [cost]. If [you/they] do, [instructions]" is a
 *   nested cost; if it is not paid, the instructions do not resolve.
 *   CR 1.16.1: a player who cannot pay the full cost cannot use the effect.
 *   With no click left, the Corp cannot lose [click], so nothing is
 *   revealed or swapped.
 * - CR 8.4.2: the drawn card is added to HQ once the abilities that react to
 *   the draw are resolved.
 * - CR 10.2.2a: cards in HQ, R&D and facedown in Archives are hidden from
 *   the Runner and a spectator.
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). On
 * turn 1 the Corp installs Raman Rai (rezzed unless said otherwise) and
 * plays Beanstalk Royalties, an operation, to Archives. R&D is dealt PAD
 * Campaign (drawn on turn 1), Ice Wall (the mandatory draw of turn 2) and
 * Hedge Fund (an operation, the type of Beanstalk Royalties, drawn by the
 * Corp's draw action on turn 2). An answer that loses [click] is told apart
 * from one that does not by the Corp's clicks, not by its label or id.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
} from "../../helpers/game.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const RAMAN = "raman-rai-1";
const HEDGE_FUND = "hedge-fund-1";
const BEANSTALK = "beanstalk-royalties-1";
const VIEWERS: Viewer[] = ["runner", "spectator"];

/**
 * The game at the first choice of the Corp's turn 2, or at its first action
 * if none opens. Raman Rai is rezzed when `rezzed`.
 */
function turnTwo(rezzed = true): GameState {
  let s = newGame({
    hq: ["raman-rai", "beanstalk-royalties"],
    rd: ["pad-campaign", "ice-wall", "hedge-fund", "enigma"],
  });
  s = corpInstall(s, RAMAN, "new");
  if (rezzed) s = rez(s, RAMAN);
  s = play(s, BEANSTALK);
  s = endTurn(s);
  while (s.activeSide === "runner" && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return drive(s, atCorpAction);
}

/** Every state reached by answering Raman Rai's choice, one per path. */
function answers(s: GameState): GameState[] {
  if (s.pendingChoice?.sourceId !== RAMAN) return [s];
  return legalActions(s)
    .filter((a) => a.type === "choose_option")
    .flatMap((a) => answers(must(s, a)));
}

/** The one answer that keeps the Corp's clicks (the decline). */
function decline(s: GameState): GameState {
  const clicks = s.corp.clicks;
  const kept = answers(s).filter((x) => x.corp.clicks === clicks);
  expect(kept.length, "an answer that keeps the Corp's clicks").toBe(1);
  return kept[0]!;
}

/** The one answer that loses [click]. */
function loseClick(s: GameState): GameState {
  const clicks = s.corp.clicks;
  const lost = answers(s).filter((x) => x.corp.clicks === clicks - 1);
  expect(lost.length, "an answer that loses [click]").toBe(1);
  return lost[0]!;
}

/** The reveals `viewer` sees in `s` that it did not see in `from`. */
function newReveals(from: GameState, s: GameState, viewer: Viewer) {
  const seen = new Set(getPublicView(from, viewer).reveals.map((r) => r.seq));
  return getPublicView(s, viewer)
    .reveals.filter((r) => !seen.has(r.seq))
    .flatMap((r) => r.cards);
}

/**
 * The Corp takes its draw action (Hedge Fund) and every answer it may give
 * to any question Raman Rai then asks; returns each resulting state.
 */
function drawHedgeFund(s: GameState): GameState[] {
  expect(s.corp.deck[0], "control: Hedge Fund on top of R&D").toBe(HEDGE_FUND);
  return answers(act(s, { type: "basic_draw" }));
}

/** Hedge Fund is in HQ, Archives holds only Beanstalk Royalties, faceup. */
function expectDrawnNormally(s: GameState) {
  expect(s.corp.hand).toContain(HEDGE_FUND);
  expect(s.corp.discardPile).toEqual([BEANSTALK]);
  expect(s.cards[BEANSTALK]?.zone).toBe("corp:archives");
}

describe("Raman Rai: the draw happens normally when it may not swap (CR 9.1.7, 9.6.9, 1.16.11a)", () => {
  it("control: rezzed, it asks after the Corp draws Hedge Fund, and losing [click] swaps Hedge Fund with Beanstalk Royalties from Archives", () => {
    const s = decline(turnTwo());
    const after = drawHedgeFund(s);
    const swapped = after.filter((x) => x.corp.clicks === s.corp.clicks - 2);
    expect(swapped.length, "an answer that loses [click]").toBe(1);
    expect(swapped[0]!.corp.hand).toContain(BEANSTALK);
    expect(swapped[0]!.corp.discardPile).toContain(HEDGE_FUND);
  });

  it("unrezzed, it does not ask: the Corp's turn reaches its action with Ice Wall drawn into HQ, no seat sees a choice, and the draw action adds Hedge Fund to HQ with Archives unchanged (CR 9.1.7)", () => {
    const s = turnTwo(false);
    expect(s.cards[RAMAN]?.rezzed, "control: unrezzed").toBe(false);
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.corp.hand).toContain("ice-wall-1");
    const after = drawHedgeFund(s);
    expect(after).toHaveLength(1);
    expectDrawnNormally(after[0]!);
    expect(after[0]!.pendingChoice ?? null).toBeNull();
    for (const viewer of VIEWERS) {
      expect(getPublicView(after[0]!, viewer).pendingChoice ?? null).toBeNull();
      expect(newReveals(s, after[0]!, viewer), viewer).toEqual([]);
    }
  });

  it("already used this turn (the Corp lost [click] after drawing Ice Wall), the draw action adds Hedge Fund to HQ with no swap and no question any seat sees (CR 9.6.9d)", () => {
    const s = loseClick(turnTwo());
    expect(s.corp.hand, "control: Ice Wall in HQ").toContain("ice-wall-1");
    const after = drawHedgeFund(s);
    expect(after).toHaveLength(1);
    expectDrawnNormally(after[0]!);
    for (const viewer of VIEWERS) {
      expect(getPublicView(after[0]!, viewer).pendingChoice ?? null).toBeNull();
      expect(newReveals(s, after[0]!, viewer), viewer).toEqual([]);
    }
  });

  it("with no click left after its draw action, no answer reveals or swaps: Hedge Fund ends in HQ and Archives is unchanged (CR 1.16.1, 1.16.11a)", () => {
    let s = decline(turnTwo());
    while (s.corp.clicks > 1) s = act(s, { type: "basic_gain_credit" });
    const after = drawHedgeFund(s);
    expect(after.length).toBeGreaterThan(0);
    for (const x of after) {
      expect(x.corp.clicks).toBe(0);
      expectDrawnNormally(x);
      for (const viewer of VIEWERS) {
        expect(newReveals(s, x, viewer), viewer).toEqual([]);
      }
    }
  });

  it("declined, the draw action adds Hedge Fund to HQ: no click lost, nothing revealed to the Runner or a spectator, Archives unchanged (CR 9.6.9a)", () => {
    const s = decline(turnTwo());
    const asked = act(s, { type: "basic_draw" });
    expect(asked.pendingChoice?.sourceId, "control: Raman Rai asks").toBe(
      RAMAN,
    );
    // The question does not name the drawn card to the Runner or a spectator.
    for (const viewer of VIEWERS) {
      expect(JSON.stringify(getPublicView(asked, viewer))).not.toMatch(
        /hedge fund/i,
      );
    }
    const declined = decline(asked);
    expectDrawnNormally(declined);
    expect(declined.corp.clicks).toBe(s.corp.clicks - 1);
    for (const viewer of VIEWERS) {
      expect(newReveals(s, declined, viewer), viewer).toEqual([]);
      expect(getPublicView(declined, viewer).pendingChoice ?? null).toBeNull();
    }
  });
});
