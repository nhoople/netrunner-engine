/**
 * TL-rulings batch e: a facedown Corp card in Archives. Expected values
 * come from the rules and the printed text only:
 *
 * - CR 4.4.4: "Cards in a discard pile are inactive."
 * - CR 4.4.6c: "The facedown cards in Archives are visible only to the
 *   Corp. The Corp may look through the facedown cards in Archives at any
 *   time, but the Runner cannot look at them."
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information."
 * - PAD Campaign: "When your turn begins, gain 1[credit]." (active only
 *   while installed and rezzed). Hedge Fund prints no turn-begin ability.
 * - Subliminal Messaging: "When your turn begins, if this card is in
 *   Archives and the Runner did not initiate any runs during their last
 *   turn, you may reveal this card and add it to HQ."
 *
 * So when the Corp's turn begins after a Runner turn with no run, what the
 * Runner and a spectator see must not tell a facedown Subliminal Messaging
 * (whose offer is the Corp's alone until it reveals) from any other
 * facedown card. The engine gives the Corp a private "Continue" stop
 * whenever a facedown card is in Archives (area 4's decision of
 * 2026-11-21); these tests guard that the other seats cannot tell the
 * cards apart.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, endTurn, newGame, rez } from "../../helpers/game.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";

/** The Runner takes a credit with each click; returns there. */
function runnerSpendsClicks(s: GameState): GameState {
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/**
 * The Corp draws `asset` at turn 1 and, holding 6 cards, discards it
 * facedown to Archives at the end of the turn (CR 5.5.4c: the discard the
 * game builder makes is the card last added to HQ).
 */
function assetInArchives(asset: string): GameState {
  const s = endTurn(
    newGame({
      hq: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      rd: [asset],
    }),
  );
  return runnerSpendsClicks(s);
}

describe("A facedown Corp card in Archives: inactive, and hidden from the Runner and a spectator when the Corp's turn begins (CR 4.4.4, 4.4.6c, 10.2.2b)", () => {
  it("control: a rezzed PAD Campaign gains the Corp 1 credit when its turn begins, with no choice to make (PAD Campaign's printed text)", () => {
    let s = newGame({ hq: ["pad-campaign"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    s = runnerSpendsClicks(endTurn(s));
    const credits = s.corp.credits;
    s = drive(s, atCorpAction);
    expect(getPublicView(s, "corp").pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits + 1);
  });

  it("control: PAD Campaign is the one card in Archives, facedown, at the end of the Runner's turn (CR 4.4.6b)", () => {
    const s = assetInArchives("pad-campaign");
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(s.cards["pad-campaign-1"]!.faceup).toBe(false);
  });

  /** Each case: one facedown card in Archives; the Runner made no run last turn. */
  const CASES = ["pad-campaign", "hedge-fund", "subliminal-messaging"] as const;

  function atTurnBegin(card: string): GameState {
    const s = assetInArchives(card);
    // With six Hedge Funds in HQ the Corp picks which copy to discard (the
    // choice opens whatever HQ holds, CR 10.2.2b), so any copy will do.
    expect(s.corp.discardPile).toHaveLength(1);
    const discarded = s.corp.discardPile[0]!;
    expect(discarded.startsWith(`${card}-`)).toBe(true);
    expect(s.cards[discarded]!.faceup).toBe(false);
    return drive(s, atCorpAction);
  }

  for (const viewer of ["runner", "spectator"] as const) {
    it(`when the Corp's turn begins, the ${viewer} sees no pending choice and the same view whether the facedown card in Archives is PAD Campaign, Hedge Fund or Subliminal Messaging (CR 4.4.6c, 10.2.2b)`, () => {
      const views = CASES.map((card) =>
        getPublicView(atTurnBegin(card), viewer),
      );
      for (const v of views) expect(v.pendingChoice).toBeNull();
      expect(views[1]).toEqual(views[0]);
      expect(views[2]).toEqual(views[0]);
    });
  }

  it("with PAD Campaign facedown in Archives, the Corp is offered no credit from it: it sees only a Continue stop, and its credits are unchanged at its first action (CR 4.4.4)", () => {
    let s = assetInArchives("pad-campaign");
    const credits = s.corp.credits;
    s = drive(s, atCorpAction);
    const options = getPublicView(s, "corp").pendingChoice?.options ?? [];
    expect(options.map((o) => o.label)).toEqual(["Continue"]);
    s = act(s, { type: "choose_option", optionId: options[0]!.id });
    s = drive(s, atCorpAction);
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.corp.credits).toBe(credits);
  });
});
