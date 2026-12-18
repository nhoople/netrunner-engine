/**
 * Galahad's reveal of grail ice from HQ does not tell the Runner or a
 * spectator what HQ holds.
 *
 * - Galahad (ice: barrier, grail): "When the Runner encounters this ice,
 *   you may reveal up to 2 pieces of grail ice in HQ. For the remainder of
 *   this run, this ice gains the subroutines of each revealed piece of ice
 *   in the order of your choice. [subroutine] End the run." Lancelot and
 *   Merlin are grail ice with the same first ability; Hedge Fund is an
 *   operation.
 * - CR 10.2.2a: hidden information includes "cards in HQ".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." Before the Corp reveals, whether a choice opens and what
 *   the Runner and a spectator see of it must not depend on how many grail
 *   ice HQ holds.
 * - CR 10.2.3a: "the number of cards in HQ" is open information, so HQ is
 *   the same size in every position.
 * - CR 1.21.3: "To reveal a card is to show its front face to all players".
 *
 * Form: games that differ only in the definitions of `hq-1` to `hq-3`:
 * (a) Lancelot, Merlin, Hedge Fund; (b) Lancelot and two Hedge Fund;
 * (c) three Hedge Fund. On turn 1 the Corp installs Galahad protecting HQ;
 * on the Runner's turn 1 the Runner runs HQ, the Corp rezzes Galahad on
 * approach, and the views are taken at the first stop of the encounter.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { corpInstall, newGame, startRun } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const GALAHAD = "galahad-1";

type Position = "a" | "b" | "c";

const HQ: Record<Position, readonly [string, string, string]> = {
  a: ["lancelot", "merlin", "hedge-fund"],
  b: ["lancelot", "hedge-fund", "hedge-fund"],
  c: ["hedge-fund", "hedge-fund", "hedge-fund"],
};

/** Galahad installed protecting HQ, which then holds exactly `hq-1` to `hq-3`. */
function build(position: Position): GameState {
  const s = newGame({ hq: ["galahad"] });
  HQ[position].forEach((defId, i) =>
    putCard(s, defId, "corp:hq", { id: `hq-${i + 1}` }),
  );
  setZone(s, "corp:hq", [GALAHAD, "hq-1", "hq-2", "hq-3"]);
  return corpInstall(s, GALAHAD, { ice: "hq" });
}

/** The Runner runs HQ; the Corp rezzes Galahad; the first stop of the encounter. */
function encounter(position: Position): GameState {
  const s = startRun(build(position), "hq", "encounter_ice", 0, {
    rez: [GALAHAD],
  });
  expect(s.cards[GALAHAD]!.rezzed, `${position}: Galahad rezzed`).toBe(true);
  return s;
}

/** A seat's whole view, the open choice's options in no particular order. */
function seen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    ...view,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
  };
}

const OTHER_SEATS: readonly Viewer[] = ["runner", "spectator"];

describe("Galahad: the Runner and a spectator cannot tell how many grail ice in HQ the Corp could reveal (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions look alike to the Runner before the run: same HQ size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "runner").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("a")[0]).toBe(3);
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("c")).toEqual(opp("a"));
  });

  it("control: in (a) the Corp is offered both Lancelot and Merlin to reveal, and not Hedge Fund (Galahad)", () => {
    const s = encounter("a");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = getPublicView(s, "corp").pendingChoice!.options.map(
      (o) => o.label,
    );
    expect(labels.filter((l) => l.includes("Lancelot"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Merlin"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Hedge Fund"))).toHaveLength(0);
  });

  it("at the encounter, the Runner and a spectator see the same thing whether HQ holds two grail ice (a) or one (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = encounter("a");
    const b = encounter("b");
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) one grail ice vs (a) two`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("at the encounter, the Runner and a spectator see the same thing (a Corp choice open, the same prompt and options) whether HQ holds two grail ice (a) or none (c) (CR 10.2.2a, 10.2.2b)", () => {
    const a = encounter("a");
    const c = encounter("c");
    for (const viewer of OTHER_SEATS) {
      expect(getPublicView(c, viewer).pendingChoice?.chooser, viewer).toBe(
        "corp",
      );
      expect(
        seen(getPublicView(c, viewer)),
        `${viewer}: (c) no grail ice vs (a) two`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("with HQ empty, which everyone can see, the Corp is not asked: there is nothing to reveal (CR 10.2.3a)", () => {
    let s = newGame({ hq: ["galahad"] });
    setZone(s, "corp:hq", [GALAHAD]);
    s = corpInstall(s, GALAHAD, { ice: "hq" });
    expect(s.corp.hand).toEqual([]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [GALAHAD] });
    expect(s.cards[GALAHAD]!.rezzed).toBe(true);
    expect(s.pendingChoice?.chooser).not.toBe("corp");
  });
});
