/**
 * Chrysopoeian Skimming: the Corp may reveal an agenda from HQ; if they do,
 * the Runner gains a click and draws 1, otherwise the Runner looks at the
 * top 3 cards of R&D. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Chrysopoeian Skimming: "The Corp may reveal an agenda from HQ. If they
 *   do, gain [click] and draw 1 card. Otherwise, look at the top 3 cards of
 *   R&D." Play cost 1.
 * - CR 1.14.5: "If a player is specified to perform all or part of an
 *   effect, the specified player carries out that part of the effect and
 *   makes any choices required instead." The card names the Corp as the
 *   player who reveals.
 * - CR 1.21.2: "When a player looks at a card, they are allowed to see the
 *   front face of the card ... A player should look at that card without
 *   showing it to the other player if it is not normally visible to that
 *   player."
 * - CR 1.21.3: "To reveal a card is to show its front face to all players,
 *   then return it to its previous state."
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D".
 *
 * Set up by legal play: Hostile Takeover starts in HQ and Hedge Fund on top
 * of R&D, the Corp's first-turn draw; Enigma, Ice Wall and PAD Campaign are
 * the next cards of R&D. The Corp's first turn passes and the Runner plays
 * Chrysopoeian Skimming from their first action.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import { choiceCountHiddenFrom } from "../../../src/state/visibility/seatVisibility.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { act, newGame, play, toRunnerAction } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";

const SKIMMING = "chrysopoeian-skimming-1";
const TAKEOVER = "hostile-takeover-1";
const HEDGE_FUND = "hedge-fund-1";
const MARJANAH = "runner-program-1";
const STACK_TOP = "runner-fill-1";
const R_AND_D_TOP_3 = ["Enigma", "Ice Wall", "PAD Campaign"];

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

/** The Runner's first action, Chrysopoeian Skimming in the grip. */
function runnerWithSkimming(hq: string[]): GameState {
  let s = newGame({
    hq,
    rd: ["hedge-fund", "enigma", "ice-wall", "pad-campaign"],
    grip: ["chrysopoeian-skimming"],
  });
  s = toRunnerAction(s);
  expect([...s.corp.hand].sort()).toEqual(
    [...hq.map((d) => `${d}-1`), HEDGE_FUND].sort(),
  );
  expect(s.runner.hand).toEqual([MARJANAH, SKIMMING]);
  expect(s.runner.clicks).toBe(4);
  return s;
}

/** What the Runner looked at, by title, in each seat's view since `before`. */
function expectRunnerLookedAtTop3(before: GameState, after: GameState) {
  const runnerLooks = looksSince(before, after, "runner");
  expect(runnerLooks).toHaveLength(1);
  expect(runnerLooks[0]!.by).toBe("runner");
  expect(runnerLooks[0]!.cards.map((c) => c.title)).toEqual(R_AND_D_TOP_3);
  expect(looksSince(before, after, "corp")).toEqual([]);
  const corpView = JSON.stringify(getPublicView(after, "corp"));
  for (const title of R_AND_D_TOP_3) expect(corpView).not.toContain(title);
}

describe("Chrysopoeian Skimming: the Corp may reveal an agenda from HQ (card text, CR 1.14.5, 1.21.2, 1.21.3, 10.2.2a)", () => {
  it("with Hedge Fund and Hostile Takeover in HQ the Corp is asked, offered to reveal Hostile Takeover or decline, never Hedge Fund; the Runner's view names neither", () => {
    let s = runnerWithSkimming(["hostile-takeover"]);
    s = play(s, SKIMMING);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels).toHaveLength(2);
    optionId(s, /reveal.*Hostile Takeover/i);
    optionId(s, /decline/i);
    expect(labels.join(" | ")).not.toContain("Hedge Fund");
    const runnerView = JSON.stringify(getPublicView(s, "runner"));
    expect(runnerView).not.toContain("Hostile Takeover");
    expect(runnerView).not.toContain("Hedge Fund");
  });

  it("revealing shows Hostile Takeover to both seats and leaves it in HQ; the Runner gains a click and draws 1", () => {
    let s = runnerWithSkimming(["hostile-takeover"]);
    s = play(s, SKIMMING);
    const before = s;
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /reveal.*Hostile Takeover/i),
    });
    expect(s.pendingChoice).toBeNull();
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(before, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.by, `${viewer}'s view: whose card`).toBe("corp");
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Hostile Takeover"]);
    }
    expect(s.cards[TAKEOVER]!.zone).toBe("corp:hq");
    expect([...s.corp.hand].sort()).toEqual([HEDGE_FUND, TAKEOVER].sort());
    // 4 clicks, 1 spent to play, 1 gained.
    expect(s.runner.clicks).toBe(4);
    expect(s.runner.hand).toEqual([MARJANAH, STACK_TOP]);
    expect(s.runner.deck).not.toContain(STACK_TOP);
    expect(looksSince(before, s, "runner")).toEqual([]);
  });

  it.skip("the Corp, whom the card names, is the player who reveals Hostile Takeover, in both seats' views (CR 1.14.5; filed, area 11)", () => {
    let s = runnerWithSkimming(["hostile-takeover"]);
    s = play(s, SKIMMING);
    const before = s;
    s = act(s, {
      type: "choose_option",
      optionId: optionId(s, /reveal.*Hostile Takeover/i),
    });
    for (const viewer of ["corp", "runner"] as const) {
      const shown = revealsSince(before, s, viewer);
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.revealedBy, `${viewer}'s view: who reveals`).toBe(
        "corp",
      );
    }
  });

  it("control: when the Corp declines, the Runner gains no click and draws nothing, and looks at the top 3 cards of R&D, which only the Runner's view names", () => {
    let s = runnerWithSkimming(["hostile-takeover"]);
    s = play(s, SKIMMING);
    const before = s;
    const deck = [...s.runner.deck];
    s = act(s, { type: "choose_option", optionId: optionId(s, /decline/i) });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(3);
    expect(s.runner.hand).toEqual([MARJANAH]);
    expect(s.runner.deck).toEqual(deck);
    expect(revealsSince(before, s, "runner")).toEqual([]);
    expectRunnerLookedAtTop3(before, s);
  });

  it("with only Hedge Fund in HQ there is no agenda to reveal: the Corp is still asked, as for a decline, so the Runner does not learn that HQ holds no agenda; no click, no draw, and the Runner looks at the top 3 cards of R&D (CR 10.2.2a, 10.2.2b)", () => {
    let s = runnerWithSkimming([]);
    const before = s;
    const deck = [...s.runner.deck];
    s = play(s, SKIMMING);
    // The Corp is asked as when it holds an agenda, with only decline to
    // pick, so the Runner cannot tell the two apart (second reader,
    // tls2-chrysopoeian-skimming#c).
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(
      s.pendingChoice!.options.map((o) => o.label).join(" | "),
    ).not.toMatch(/Hedge Fund/);
    // The lone Decline is shown to the Runner and a spectator as one
    // hidden option, as the agendas beside it would be, and the
    // engine's count check says so (choiceCountHiddenFrom).
    for (const viewer of ["runner", "spectator"] as const) {
      expect(choiceCountHiddenFrom(s, viewer), viewer).toBe(true);
      expect(getPublicView(s, viewer).pendingChoice?.options).toEqual([
        expect.objectContaining({ id: "hidden:0", label: "Hidden" }),
      ]);
    }
    expect(choiceCountHiddenFrom(s, "corp")).toBe(false);
    s = act(s, { type: "choose_option", optionId: optionId(s, /decline/i) });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(3);
    expect(s.runner.hand).toEqual([MARJANAH]);
    expect(s.runner.deck).toEqual(deck);
    expect(revealsSince(before, s, "runner")).toEqual([]);
    expectRunnerLookedAtTop3(before, s);
  });
  it("with HQ empty there is nothing hidden to protect: no choice opens, and the Runner gains no click, draws nothing and looks at the top 3 cards of R&D (CR 1.2.4, 10.2.2b)", () => {
    let s = runnerWithSkimming([]);
    setZone(s, "corp:hq", []);
    const before = s;
    const deck = [...s.runner.deck];
    s = play(s, SKIMMING);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(3);
    expect(s.runner.hand).toEqual([MARJANAH]);
    expect(s.runner.deck).toEqual(deck);
    expectRunnerLookedAtTop3(before, s);
  });

  it("with every card in HQ shown to both players, the Corp is asked about Hostile Takeover and the choice's count is not hidden (CR 1.21.3, 10.2.2a)", () => {
    let s = runnerWithSkimming(["hostile-takeover"]);
    for (const id of s.corp.hand) s.cards[id]!.revealing = true;
    s = play(s, SKIMMING);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label).join(" | ")).toMatch(
      /Hostile Takeover/,
    );
    for (const viewer of ["runner", "spectator"] as const) {
      expect(choiceCountHiddenFrom(s, viewer), viewer).toBe(false);
    }
  });

  it("the Runner and a spectator are shown the same Corp choice whether HQ holds an agenda or not (CR 10.2.2a, 10.2.2b)", () => {
    const seen = (hq: string[], viewer: Viewer) =>
      engineIdView(play(runnerWithSkimming(hq), SKIMMING), viewer)
        .pendingChoice;
    for (const viewer of ["runner", "spectator"] as const) {
      const without = seen([], viewer);
      expect(without?.chooser, viewer).toBe("corp");
      expect(without, viewer).toEqual(seen(["hostile-takeover"], viewer));
    }
  });
});
