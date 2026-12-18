/**
 * Lakshmi Smartfabrics' reveal does not tell the Runner or a spectator how
 * many agendas in HQ the Corp could reveal.
 *
 * - Lakshmi Smartfabrics (asset): "Whenever you rez a card, place 1 power
 *   counter on Lakshmi Smartfabrics. X hosted power counters: Reveal an
 *   agenda worth X points from HQ. The Runner cannot steal copies of that
 *   agenda for the remainder of this turn."
 * - Hostile Takeover and Breaking News are agendas worth 1 point; Hedge
 *   Fund is an operation.
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." Before the reveal, whether the Corp is asked which agenda
 *   to reveal and what the Runner and a spectator are shown must not depend
 *   on how many eligible agendas HQ holds.
 * - CR 1.21.3: "To reveal a card is to show its front face to all players".
 * - CR 10.2.3a: "the number of cards in HQ" is open information.
 *
 * Form: games that differ only in the definition of `hq-2`: (a) Hostile
 * Takeover and Breaking News in HQ (two 1-point agendas); (b) Hostile
 * Takeover and Hedge Fund (one). On turn 1 the Corp installs Lakshmi in a
 * new remote and rezzes it, then uses its ability with X = 1. Lakshmi is
 * active at the checkpoint after its own rez completes (CR 9.6.5b), so its
 * own rez places its 1 power counter; the first control checks the setup
 * holds that counter.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, corpInstall, newGame, rez } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const LAKSHMI = "lakshmi-smartfabrics-1";

type Position = "a" | "b";

const HQ_2: Record<Position, string> = {
  a: "breaking-news",
  b: "hedge-fund",
};

/** Lakshmi installed and rezzed, HQ exactly `hq-1` and `hq-2`. */
function build(position: Position): GameState {
  let s = newGame({ hq: ["lakshmi-smartfabrics"] });
  putCard(s, "hostile-takeover", "corp:hq", { id: "hq-1" });
  putCard(s, HQ_2[position], "corp:hq", { id: "hq-2" });
  setZone(s, "corp:hq", [LAKSHMI, "hq-1", "hq-2"]);
  s = corpInstall(s, LAKSHMI, "new");
  return rez(s, LAKSHMI);
}

function useLakshmi(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: LAKSHMI,
    abilityId: "lakshmi-reveal",
  });
}

/** What a seat is shown of the open choice, its options in no particular order. */
function choiceSeen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    timingKey: view.timingKey,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
    pendingExclusiveChoices: view.pendingExclusiveChoices,
    reveals: view.reveals,
  };
}

const OTHER_SEATS: readonly Viewer[] = ["runner", "spectator"];

describe("Lakshmi Smartfabrics: the Runner and a spectator cannot tell how many agendas in HQ the Corp could reveal (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: in both positions Lakshmi holds 1 power counter after its rez, and the positions look alike to the Runner: same HQ size, clicks and credits (Lakshmi; CR 9.6.5b, 10.2.3a)", () => {
    for (const p of ["a", "b"] as const) {
      expect(build(p).cards[LAKSHMI]!.powerCounters, p).toBe(1);
    }
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "runner").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("b")).toEqual(opp("a"));
  });

  it("control: in (a) the Corp is asked which agenda to reveal, offered both; revealing Hostile Takeover shows it to both seats, leaves it in HQ and spends the counter (Lakshmi; CR 1.21.3)", () => {
    // Measured across the use and the pick: the counter is the cost, spent
    // when the ability is used (CR 1.16.2c, 9.5.7b); the engine spends it at
    // the pick (second reader, filed in area 11), so neither is pinned here.
    const start = build("a");
    const before = snapshot(start);
    let s = useLakshmi(start);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Hostile Takeover"))).toHaveLength(
      1,
    );
    expect(labels.filter((l) => l.includes("Breaking News"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Hedge Fund"))).toHaveLength(0);
    const option = s.pendingChoice!.options.find((o) =>
      o.label.includes("Hostile Takeover"),
    )!;
    const last = (viewer: Viewer) =>
      Math.max(0, ...getPublicView(s, viewer).reveals.map((r) => r.seq));
    const seen = { corp: last("corp"), runner: last("runner") };
    s = act(s, { type: "choose_option", optionId: option.id });
    for (const viewer of ["corp", "runner"] as const) {
      const shown = getPublicView(s, viewer).reveals.filter(
        (r) => r.seq > seen[viewer],
      );
      expect(shown, `${viewer}'s view`).toHaveLength(1);
      expect(shown[0]!.cards.map((c) => c.title)).toEqual(["Hostile Takeover"]);
    }
    expect(s.cards["hq-1"]!.zone).toBe("corp:hq");
    expectStateDelta(before, s, {
      [`cards.${LAKSHMI}.powerCounters`]: { from: 1, to: 0 },
    });
  });

  it("before the reveal, the Runner and a spectator are shown the same thing (a Corp choice open, the same options) whether HQ holds two eligible agendas (a) or one (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = useLakshmi(build("a"));
    const b = useLakshmi(build("b"));
    for (const viewer of OTHER_SEATS) {
      expect(getPublicView(b, viewer).pendingChoice?.chooser, viewer).toBe(
        "corp",
      );
      expect(
        choiceSeen(getPublicView(b, viewer)),
        `${viewer}: (b) one agenda vs (a) two`,
      ).toEqual(choiceSeen(getPublicView(a, viewer)));
    }
  });
});
