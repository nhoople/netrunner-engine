/**
 * Méliès U: Only the Brightest: the copy the Corp sets secretly is the one
 * whose back side answers a successful run on the matching central server.
 * Expected values come from the printed text and the Comprehensive Rules
 * (v26.03) alone.
 *
 * - Méliès U: "When your discard phase ends, secretly set your identity to
 *   any copy of Méliès U: Only the Brightest. When the Runner makes a
 *   successful run on a central server, flip this identity."
 * - CR 1.5.2b: "the player secretly chooses either their current identity
 *   card or 1 of the Méliès U identity cards outside the game, and the
 *   chosen copy becomes their active identity."
 * - CR 2.18.1: each back face's icon "represent[s] a particular central
 *   server referred to in the trigger condition of the card's first
 *   ability."
 * - CR 3.1.1a: "Only the side of a double-sided identity that is currently
 *   faceup is active at any given time."
 *
 * The back side's text is not in the lookup's printed text; what the R&D
 * copy does when it answers (look at the top card of R&D, the Corp may
 * trash it, and if it does add 1 card from Archives to HQ) is taken from
 * the case description this file was written from.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, newGame, toRunnerAction } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

const MELIES = "melies-u-only-the-brightest";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/**
 * Turn 1 with Méliès U: the Corp draws Hedge Fund (dealt on top of R&D),
 * plays it so Archives holds 1 card, takes a credit with each other click
 * and plays on to the end of its discard phase, where the setting opens.
 * PAD Campaign is then the top card of R&D.
 */
function toSetting(): GameState {
  let s = newGame({
    corpIdentity: MELIES,
    rd: ["hedge-fund", "pad-campaign", "pad-campaign", "pad-campaign"],
  });
  s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
  s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "basic_gain_credit" });
  s = drive(s, () => false);
  expect(
    engineIdView(s, "corp").self.discardPile,
    "Archives holds the Hedge Fund just played",
  ).toEqual(["hedge-fund-1"]);
  return s;
}

/** HQ, R&D and Archives sizes, as the Corp sees them. */
function corpCounts(s: GameState) {
  const corp = getPublicView(s, "corp").self;
  return {
    hq: corp.handCount,
    rd: corp.deckCount,
    archives: corp.discardPile.length,
  };
}

describe("Méliès U: the copy set at the end of the discard phase answers a run on its server (Méliès U card text, CR 1.2.1, 1.5.2b, 3.1.1a)", () => {
  it("when the Corp's discard phase ends, the Corp (not the Runner) is offered exactly three settings: HQ, R&D and Archives (CR 1.5.2b, 2.18.1)", () => {
    const s = toSetting();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(s.corp.identityId);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["melies-face:hq", "melies-face:rd", "melies-face:archives"]),
    );
  });

  it("set to R&D, a successful run on R&D flips it; the Corp looks at the top card of R&D, trashes it and adds Hedge Fund from Archives to HQ (HQ +1, R&D -1)", () => {
    let s = choose(toSetting(), "melies-face:rd");
    const id = s.corp.identityId;
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => !x.run);

    // The run is successful and the identity's back side answers it.
    expect(s.cards[id]!.identityFlipped, "the identity flipped").toBe(true);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(id);
    expect(s.pendingChoice?.options).toHaveLength(2);
    const looks = getPublicView(s, "corp").looks;
    expect(looks.at(-1)?.by).toBe("corp");
    expect(looks.at(-1)?.cards.map((c) => c.defId)).toEqual(["pad-campaign"]);
    const leave = s.pendingChoice!.options.find((o) => /leave/i.test(o.label));
    const trash = s.pendingChoice!.options.find((o) => /trash/i.test(o.label));
    expect(leave, "the Corp may leave the card on top").toBeDefined();
    expect(trash, "the Corp may trash the card").toBeDefined();

    const before = corpCounts(s);
    s = choose(s, trash!.id);
    // The Corp picks the card from Archives: Hedge Fund.
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, "choose-card:hedge-fund-1");

    expect(corpCounts(s)).toEqual({
      hq: before.hq + 1,
      rd: before.rd - 1,
      archives: before.archives,
    });
    const corp = engineIdView(s, "corp").self;
    expect(corp.hand).toContain("hedge-fund-1");
    expect(corp.discardPile).toEqual(["pad-campaign-1"]);
  });

  it("control: set to HQ, a successful run on R&D flips it but the identity offers nothing: no look at R&D, no trash, HQ, R&D and Archives unchanged", () => {
    let s = choose(toSetting(), "melies-face:hq");
    const id = s.corp.identityId;
    s = toRunnerAction(s);
    const before = corpCounts(s);
    const looksBefore = getPublicView(s, "corp").looks.length;
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice, "no choice opened during the run").toBeNull();
    expect(s.run, "the run ended").toBeNull();
    expect(s.cards[id]!.identityFlipped, "the identity flipped").toBe(true);
    expect(getPublicView(s, "corp").looks).toHaveLength(looksBefore);
    expect(corpCounts(s)).toEqual(before);
  });
});
