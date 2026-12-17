/**
 * Balanced Coverage: when the Corp's turn begins, the Corp may choose a card
 * type and look at the top card of R&D; if it has that type, the Corp may
 * reveal it and gain 2. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Balanced Coverage: "When your turn begins, you may choose a card type to
 *   look at the top card of R&D. If that card has the chosen type, you may
 *   reveal it and gain 2[credit]."
 * - CR 1.21.2: "A player should look at that card without showing it to the
 *   other player if it is not normally visible to that player."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 * - CR 10.2.2a: hidden information "includes facedown cards in play or in
 *   Archives, cards in HQ or R&D, cards in the Runner's grip or stack, etc."
 * - CR 5.6.1d, 5.6.1e: the Corp's turn formally begins, then the Corp
 *   performs their mandatory draw.
 * - CR 1.7.2c: "The Runner wins if the Corp is required to draw a card from
 *   R&D but cannot because R&D is empty."
 *
 * Set up by legal play: Balanced Coverage starts in HQ, Ice Wall then Hedge
 * Fund on top of R&D (Ice Wall is the Corp's first-turn draw). The Corp
 * installs and rezzes Balanced Coverage, both players take credits for the
 * rest of their turns, and the Corp's second turn begins.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const COVERAGE = "balanced-coverage-1";
const HEDGE_FUND = "hedge-fund-1";

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

function optionId(s: GameState, label: RegExp): string {
  const all = (s.pendingChoice?.options ?? []).map((o) => o.label);
  const found = (s.pendingChoice?.options ?? []).filter((o) =>
    label.test(o.label),
  );
  expect(found, `${String(label)} among ${all.join(" | ")}`).toHaveLength(1);
  return found[0]!.id;
}

/**
 * The Corp's second turn as it begins, Balanced Coverage's question open.
 * With `emptyRd`, R&D is emptied during the Runner's turn.
 */
function corpTurnBegins(emptyRd = false): GameState {
  let s = newGame({
    hq: ["balanced-coverage"],
    rd: ["ice-wall", "hedge-fund"],
  });
  s = corpInstall(s, COVERAGE, "new");
  s = rez(s, COVERAGE);
  s = endTurn(s);
  // R&D is emptied: how it ran out is not what this test is about.
  if (emptyRd) setZone(s, "corp:rd", []);
  else expect(s.corp.deck[0]).toBe(HEDGE_FUND);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  // On to the Corp's first action, stopping at the choice that opens first.
  s = drive(s, atCorpAction);
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(s.pendingChoice?.sourceId).toBe(COVERAGE);
  return s;
}

/** The Corp chooses to look, naming `type`. */
function chooseType(s: GameState, type: RegExp): GameState {
  s = act(s, { type: "choose_option", optionId: optionId(s, /look/i) });
  return act(s, { type: "choose_option", optionId: optionId(s, type) });
}

describe("Balanced Coverage: the Corp looks at the top card of R&D and may reveal it for 2 credits (card text, CR 1.21.2, 1.21.3, 10.2.2a)", () => {
  it("naming operation over Hedge Fund, the Corp is offered to reveal Hedge Fund and gain 2 or decline; the Runner's view shows one hidden option and no title", () => {
    let s = corpTurnBegins();
    const credits = s.corp.credits;
    s = chooseType(s, /operation/i);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(2);
    optionId(s, /reveal.*Hedge Fund.*gain 2/i);
    optionId(s, /decline/i);
    const runnerView = getPublicView(s, "runner");
    expect(runnerView.pendingChoice?.options).toHaveLength(1);
    expect(JSON.stringify(runnerView)).not.toContain("Hedge Fund");
    expect(JSON.stringify(getPublicView(s, "corp"))).toContain("Hedge Fund");
    expect(s.corp.credits).toBe(credits);
  });

  it("revealing gives the Corp 2 credits and shows Hedge Fund to both seats, still on top of R&D until the mandatory draw takes it (CR 1.21.3, 5.6.1e)", () => {
    let s = corpTurnBegins();
    const credits = s.corp.credits;
    s = chooseType(s, /operation/i);
    const before = s;
    const result = applyAction(s, {
      type: "choose_option",
      optionId: optionId(s, /reveal.*Hedge Fund/i),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    s = result.state;
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits + 2);
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(before, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.by).toBe("corp");
      expect(shown[0]!.revealedBy).toBe("corp");
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Hedge Fund"]);
    }
    expect(s.cards[HEDGE_FUND]!.zone).toBe("corp:rd");
    expect(s.corp.deck[0]).toBe(HEDGE_FUND);
    // The mandatory draw that follows takes the card still on top.
    s = toCorpAction(s);
    expect(s.corp.hand).toContain(HEDGE_FUND);
    expect(s.corp.credits).toBe(credits + 2);
  });

  it("control: declining to reveal gains nothing and shows Hedge Fund to no one", () => {
    let s = corpTurnBegins();
    const credits = s.corp.credits;
    s = chooseType(s, /operation/i);
    const before = s;
    s = act(s, { type: "choose_option", optionId: optionId(s, /decline/i) });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits);
    expect(revealsSince(before, s, "corp")).toEqual([]);
    expect(revealsSince(before, s, "runner")).toEqual([]);
  });

  it("control: naming ice, which Hedge Fund is not, offers no reveal and gains nothing", () => {
    let s = corpTurnBegins();
    const credits = s.corp.credits;
    s = chooseType(s, /\bice\b/i);
    const before = s;
    const offered = (s.pendingChoice?.options ?? []).map((o) => o.label);
    expect(offered.join(" | ")).not.toMatch(/Hedge Fund|gain/i);
    if (s.pendingChoice) {
      s = act(s, { type: "choose_option", optionId: optionId(s, /decline/i) });
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits);
    expect(revealsSince(before, s, "runner")).toEqual([]);
  });

  it("with R&D empty, naming a type opens no choice and gains nothing; the mandatory draw then gives the Runner the win (CR 1.2.4, 1.7.2c)", () => {
    let s = corpTurnBegins(true);
    const credits = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: optionId(s, /look/i) });
    const before = s;
    const result = applyAction(s, {
      type: "choose_option",
      optionId: optionId(s, /operation/i),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    s = result.state;
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits);
    expect(revealsSince(before, s, "corp")).toEqual([]);
    expect(revealsSince(before, s, "runner")).toEqual([]);
    s = drive(s, (x) => x.done);
    expect(s.winner).toBe("runner");
    expect(s.corp.credits).toBe(credits);
  });
});
