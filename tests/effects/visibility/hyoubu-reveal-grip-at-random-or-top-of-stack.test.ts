/**
 * Hyoubu Institute: Absolute Clarity: a click reveals 1 card from the grip
 * at random or the top card of the stack, and the first reveal each turn
 * gains the Corp 1 credit. Expected values come from the printed text and
 * the Comprehensive Rules (v26.03) alone.
 *
 * - Hyoubu Institute: "The first time each turn you reveal a card, gain
 *   1[credit]. [click]: Reveal 1 card from the grip at random or the top
 *   card of the stack."
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 *
 * Set up by legal play from the Corp's first action. The grip and stack
 * are set with `setZone` to the cards each case names (they are starting
 * zones; what they hold, not how, is what the test is about). The 20-seed
 * case seeds the game's random number generator for each deal.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { seedRng } from "../../../src/state/rng.js";
import { act, newGame, toCorpAction } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const USE_HYOUBU = {
  type: "use_identity_ability",
  abilityId: "hyoubu-reveal",
} as const;
const GRIP_LABEL = "Reveal 1 card from the grip at random";
const STACK_LABEL = "Reveal the top card of the stack";

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

function optionId(s: GameState, label: string): string {
  const found = (s.pendingChoice?.options ?? []).filter(
    (o) => o.label === label,
  );
  expect(found, label).toHaveLength(1);
  return found[0]!.id;
}

/** The Corp's first action with Hyoubu as identity, grip and stack as given. */
function hyoubuGame(grip: string[], stack: string[]): GameState {
  const s = newGame({
    corpIdentity: "hyoubu-institute-absolute-clarity",
    grip: ["sure-gamble", "corroder"],
    stack: ["easy-mark", "dirty-laundry", "daily-casts"],
  });
  setZone(s, "runner:grip", grip);
  setZone(s, "runner:stack", stack);
  expect(s.activeSide).toBe("corp");
  expect(s.corp.clicks).toBe(3);
  return s;
}

const GRIP = ["sure-gamble-1", "corroder-1"];
const STACK = ["easy-mark-1", "dirty-laundry-1", "daily-casts-1"];

describe("Hyoubu Institute reveals a grip card at random or the top of the stack, and gains 1 credit for the first reveal (card text, CR 1.2.4, 1.21.3)", () => {
  it("the Corp, not the Runner, chooses between the grip and the stack", () => {
    const start = hyoubuGame(GRIP, STACK);
    const s = act(start, USE_HYOUBU);
    expect(s.corp.clicks).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label).sort()).toEqual(
      [GRIP_LABEL, STACK_LABEL].sort(),
    );
  });

  it("choosing the stack shows Easy Mark, its top card, to both seats, leaves it on top, and the Corp gains 1 credit", () => {
    const start = hyoubuGame(GRIP, STACK);
    let s = act(start, USE_HYOUBU);
    s = act(s, { type: "choose_option", optionId: optionId(s, STACK_LABEL) });
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(start, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.revealedBy).toBe("corp");
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Easy Mark"]);
    }
    expect(s.runner.deck).toEqual(STACK);
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(2);
    expect(s.corp.credits).toBe(start.corp.credits + 1);
  });

  it("with the grip empty, only the stack is offered (CR 1.2.4)", () => {
    const s = act(hyoubuGame([], STACK), USE_HYOUBU);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([STACK_LABEL]);
  });

  it("with the stack empty, only the grip is offered; choosing it shows one grip card to both seats, keeps it in the grip, and the Corp gains 1 credit (CR 1.2.4)", () => {
    const start = hyoubuGame(GRIP, []);
    let s = act(start, USE_HYOUBU);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([GRIP_LABEL]);
    s = act(s, { type: "choose_option", optionId: optionId(s, GRIP_LABEL) });
    const corpShown = revealsSince(start, s, "corp");
    expect(corpShown).toHaveLength(1);
    expect(corpShown[0]!.cards).toHaveLength(1);
    const title = corpShown[0]!.cards[0]!.title;
    expect(["Sure Gamble", "Corroder"]).toContain(title);
    const runnerShown = revealsSince(start, s, "runner");
    expect(runnerShown.map((r) => r.cards.map((c) => c.title))).toEqual([
      [title],
    ]);
    expect(s.runner.hand).toEqual(GRIP);
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(start.corp.credits + 1);
  });

  it("over 20 seeds the grip card revealed is chosen at random: each of the 2 grip cards comes up at least once", () => {
    const counts: Record<string, number> = {};
    for (let seed = 1; seed <= 20; seed++) {
      const start = hyoubuGame(GRIP, []);
      seedRng(start, seed);
      let s = act(start, USE_HYOUBU);
      s = act(s, {
        type: "choose_option",
        optionId: optionId(s, GRIP_LABEL),
      });
      const shown = revealsSince(start, s, "corp");
      expect(shown).toHaveLength(1);
      const title = shown[0]!.cards[0]!.title;
      counts[title] = (counts[title] ?? 0) + 1;
    }
    expect(Object.keys(counts).sort()).toEqual(["Corroder", "Sure Gamble"]);
  });

  it("with grip and stack both empty, the click is spent, no choice opens, nothing is revealed and no credit is gained (CR 1.2.4)", () => {
    const start = hyoubuGame([], []);
    const result = applyAction(start, USE_HYOUBU);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    let s = result.state;
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.clicks).toBe(2);
    expect(revealsSince(start, s, "corp")).toEqual([]);
    expect(revealsSince(start, s, "runner")).toEqual([]);
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(2);
    expect(s.corp.credits).toBe(start.corp.credits);
  });
});
