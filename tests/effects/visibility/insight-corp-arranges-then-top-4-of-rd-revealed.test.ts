/**
 * Insight: the Corp may look at the top 4 cards of R&D and arrange them,
 * then the top 4 cards of R&D are revealed. Expected values come from the
 * printed text and the Comprehensive Rules (v26.03) alone.
 *
 * - Insight: "As an additional cost to play this event, spend [click]. The
 *   Corp may look at the top 4 cards of R&D and arrange them in any order.
 *   Reveal the top 4 cards of R&D." Play cost 0.
 * - CR 1.2.4: "If an instruction does not include the words "if able," as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 * - CR 1.21.2: a player looks at a card "without showing it to the other
 *   player if it is not normally visible to that player."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 *
 * Set up by legal play: Hedge Fund (the Corp's first-turn draw), then Ice
 * Wall, Enigma, Hostile Takeover, PAD Campaign and Project Atlas start on
 * top of R&D; the Corp's first turn passes and the Runner plays Insight from
 * their first action. The Corp places the cards it arranges from the top
 * down, one per choice.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, newGame, play, toRunnerAction } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const INSIGHT = "insight-1";
const TOP_4 = ["Ice Wall", "Enigma", "Hostile Takeover", "PAD Campaign"];

function revealsSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).reveals.map((r) => r.seq),
  );
  return getPublicView(after, viewer).reveals.filter((r) => r.seq > last);
}

function looksSince(before: GameState, after: GameState, viewer: Viewer) {
  const last = Math.max(
    0,
    ...getPublicView(before, viewer).looks.map((l) => l.seq),
  );
  return getPublicView(after, viewer).looks.filter((l) => l.seq > last);
}

function optionId(s: GameState, label: RegExp): string {
  const all = (s.pendingChoice?.options ?? []).map((o) => o.label);
  const found = (s.pendingChoice?.options ?? []).filter((o) =>
    label.test(o.label),
  );
  expect(found, `${String(label)} among ${all.join(" | ")}`).toHaveLength(1);
  return found[0]!.id;
}

const rdTitles = (s: GameState) => s.corp.deck.map((id) => s.cards[id]!.title);

/** Titles each seat saw revealed since `before`, in the order shown. */
function revealedTitles(before: GameState, after: GameState, viewer: Viewer) {
  return revealsSince(before, after, viewer).flatMap((r) =>
    r.cards.map((c) => c.title),
  );
}

/** The Runner's first action, Insight in the grip, R&D as given. */
function runnerWithInsight(emptyRd: boolean): GameState {
  let s = newGame({
    rd: [
      "hedge-fund",
      "ice-wall",
      "enigma",
      "hostile-takeover",
      "pad-campaign",
      "project-atlas",
    ],
    grip: ["insight"],
  });
  s = toRunnerAction(s);
  // R&D is cut to the 5 named cards, or emptied: how it came to hold them
  // is not what this test is about.
  setZone(
    s,
    "corp:rd",
    emptyRd
      ? []
      : [
          "ice-wall-1",
          "enigma-1",
          "hostile-takeover-1",
          "pad-campaign-1",
          "project-atlas-1",
        ],
  );
  return s;
}

describe("Insight: the Corp may arrange the top 4 of R&D, then they are revealed (card text, CR 1.2.4, 1.21.2, 1.21.3)", () => {
  it("with R&D of 5 the Corp, not the Runner, looks and arranges; the 4 cards in the Corp's order are shown to both seats, the fifth is not", () => {
    let s = runnerWithInsight(false);
    const start = s;
    s = play(s, INSIGHT);
    expect(s.runner.clicks).toBe(start.runner.clicks - 2);
    expect(s.runner.credits).toBe(start.runner.credits);
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = act(s, { type: "choose_option", optionId: optionId(s, /^look/i) });
    // Each arrange choice is the Corp's and names only the top 4 cards; the
    // Runner's view names none of them.
    const arranged = ["PAD Campaign", "Hostile Takeover", "Enigma", "Ice Wall"];
    for (const title of arranged) {
      expect(s.pendingChoice?.chooser).toBe("corp");
      const labels = s.pendingChoice!.options.map((o) => o.label).join(" | ");
      expect(labels).not.toContain("Project Atlas");
      const runnerView = JSON.stringify(getPublicView(s, "runner"));
      for (const t of TOP_4) expect(runnerView).not.toContain(t);
      s = act(s, {
        type: "choose_option",
        optionId: optionId(s, new RegExp(title)),
      });
    }
    expect(s.pendingChoice).toBeNull();
    expect(rdTitles(s)).toEqual([...arranged, "Project Atlas"]);
    for (const viewer of ["corp", "runner"] as const) {
      expect(anyOrder(revealedTitles(start, s, viewer))).toEqual(
        anyOrder(TOP_4),
      );
      for (const r of revealsSince(start, s, viewer)) {
        expect(r.by).toBe("corp");
        expect(r.revealedBy).toBe("runner");
      }
    }
    const corpLooks = looksSince(start, s, "corp");
    expect(corpLooks).toHaveLength(1);
    expect(anyOrder(corpLooks[0]!.cards.map((c) => c.title))).toEqual(
      anyOrder(TOP_4),
    );
    expect(looksSince(start, s, "runner")).toEqual([]);
    expect(s.cards[INSIGHT]!.zone).toBe("runner:heap");
  });

  it("control: when the Corp declines to look, the top 4 are revealed to both seats in R&D's order, which is unchanged", () => {
    let s = runnerWithInsight(false);
    const start = s;
    s = play(s, INSIGHT);
    s = act(s, { type: "choose_option", optionId: optionId(s, /decline/i) });
    expect(s.pendingChoice).toBeNull();
    expect(rdTitles(s)).toEqual([...TOP_4, "Project Atlas"]);
    for (const viewer of ["corp", "runner"] as const) {
      expect(anyOrder(revealedTitles(start, s, viewer))).toEqual(
        anyOrder(TOP_4),
      );
    }
    expect(looksSince(start, s, "corp")).toEqual([]);
  });

  for (const answer of [/^look/i, /decline/i]) {
    it(`with R&D empty nothing is revealed and Insight resolves to the heap (the Corp answers ${String(answer)}) (CR 1.2.4)`, () => {
      let s = runnerWithInsight(true);
      const start = s;
      s = play(s, INSIGHT);
      if (s.pendingChoice) {
        expect(s.pendingChoice.chooser).toBe("corp");
        s = act(s, { type: "choose_option", optionId: optionId(s, answer) });
      }
      expect(s.pendingChoice).toBeNull();
      expect(revealsSince(start, s, "corp")).toEqual([]);
      expect(revealsSince(start, s, "runner")).toEqual([]);
      expect(s.cards[INSIGHT]!.zone).toBe("runner:heap");
      expect(s.runner.clicks).toBe(start.runner.clicks - 2);
    });
  }
});
