/**
 * Subcontract's plays from HQ do not tell the Runner or a spectator whether
 * HQ holds an operation.
 *
 * - Subcontract (operation): "Play only if the Runner is tagged. Play up to
 *   2 operations from HQ (paying all costs), resolving them one at a time."
 *   "Up to" lets the Corp play none.
 * - CR 10.2.2a: hidden information includes "cards in HQ or R&D".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." Whether a Corp choice is open, and what the Runner and a
 *   spectator are shown of it, must not depend on which hidden cards HQ
 *   holds.
 * - CR 10.2.3a: "the number of cards in HQ" is open information, so the
 *   positions compared hold the same number of cards in HQ.
 *
 * Form: games that differ only in the definitions of the two other HQ cards,
 * given the same ids (`hq-1`, `hq-2`) in each:
 * (a) Hedge Fund, PAD Campaign; (b) PAD Campaign, PAD Campaign;
 * (c) Hedge Fund, Hedge Fund. Each is the Corp's first action of turn 1,
 * where the Corp plays Subcontract, a listed action.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, newGame, play } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const SUBCONTRACT = "subcontract-1";
const HQ = ["hq-1", "hq-2"] as const;

type Position = "a" | "b" | "c";

const HQS: Record<Position, readonly [string, string]> = {
  a: ["hedge-fund", "pad-campaign"],
  b: ["pad-campaign", "pad-campaign"],
  c: ["hedge-fund", "hedge-fund"],
};

/** The Corp's first action, HQ exactly Subcontract and the two cards of `position`. */
function build(position: Position): GameState {
  const s = newGame({ hq: ["subcontract"] });
  HQS[position].forEach((defId, i) => {
    putCard(s, defId, "corp:hq", { id: HQ[i] });
  });
  setZone(s, "corp:hq", [SUBCONTRACT, ...HQ]);
  // Set directly: how the Runner came to be tagged is not what this tests,
  // only that Subcontract may be played (its printed play restriction).
  s.runner.tags = 1;
  return s;
}

/** The Corp picks the Hedge Fund in `hq-1` at the open choice. */
function playHedgeFund(s: GameState): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => o.label.includes("Hedge Fund") && o.id.includes("hq-1"),
  );
  if (!option) throw new Error("Hedge Fund (hq-1) is not offered");
  const listed = legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId === option.id,
  );
  if (!listed) throw new Error("playing Hedge Fund is not a listed action");
  return act(s, { type: "choose_option", optionId: option.id });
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
  };
}

const OTHER_SEATS: readonly Viewer[] = ["runner", "spectator"];

describe("Subcontract: the Runner and a spectator cannot tell whether HQ holds an operation (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions start alike in what the Runner sees: same HQ size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "runner").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("c")).toEqual(opp("a"));
  });

  it("control: in (a) the Corp is asked, offered Hedge Fund and a way to stop, and playing it through Subcontract pays 5 and gains 9 (Subcontract, Hedge Fund)", () => {
    let s = play(build("a"), SUBCONTRACT);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Hedge Fund"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("PAD Campaign"))).toHaveLength(0);
    // Hedge Fund once, and one more option: playing none ("up to").
    expect(labels).toHaveLength(2);
    const before = snapshot(s);
    s = playHedgeFund(s);
    expectStateDelta(before, s, {
      "corp.credits": 4,
      "cards.hq-1.zone": { from: "corp:hq", to: "corp:archives" },
    });
  });

  it("after Subcontract is played, the Runner and a spectator are shown the same thing (a Corp choice open, the same options) whether HQ holds an operation (a) or none (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = play(build("a"), SUBCONTRACT);
    const b = play(build("b"), SUBCONTRACT);
    for (const viewer of OTHER_SEATS) {
      expect(getPublicView(b, viewer).pendingChoice?.chooser, viewer).toBe(
        "corp",
      );
      expect(
        choiceSeen(getPublicView(b, viewer)),
        `${viewer}: (b) no operation vs (a) Hedge Fund`,
      ).toEqual(choiceSeen(getPublicView(a, viewer)));
    }
  });

  it("control: in (c), after one Hedge Fund through Subcontract, the Corp is asked again with the second Hedge Fund offered (Subcontract: up to 2)", () => {
    const s = playHedgeFund(play(build("c"), SUBCONTRACT));
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(
      s.pendingChoice!.options.filter((o) => o.label.includes("Hedge Fund")),
    ).toHaveLength(1);
  });

  it("after the Corp plays Hedge Fund through Subcontract, the Runner and a spectator are shown the same next step whether HQ still holds an operation (c) or not (a) (CR 10.2.2a, 10.2.2b)", () => {
    const a = playHedgeFund(play(build("a"), SUBCONTRACT));
    const c = playHedgeFund(play(build("c"), SUBCONTRACT));
    for (const viewer of OTHER_SEATS) {
      expect(
        choiceSeen(getPublicView(a, viewer)),
        `${viewer}: (a) no operation left vs (c) Hedge Fund left`,
      ).toEqual(choiceSeen(getPublicView(c, viewer)));
    }
  });

  it("they are shown the same whether HQ's only operation is one the Corp can pay for (a) or cannot (Restructure, cost 10), at the first and the second play (CR 1.16.4b, 10.2.2a, 10.2.2b)", () => {
    const withRestructure = (first: string): GameState => {
      const s = newGame({ hq: ["subcontract"] });
      putCard(s, first, "corp:hq", { id: HQ[0] });
      putCard(s, "restructure", "corp:hq", { id: HQ[1] });
      setZone(s, "corp:hq", [SUBCONTRACT, ...HQ]);
      s.runner.tags = 1;
      return s;
    };
    const first = play(withRestructure("pad-campaign"), SUBCONTRACT);
    const second = playHedgeFund(
      play(withRestructure("hedge-fund"), SUBCONTRACT),
    );
    // The Corp has 5 credits, then 9: Restructure is offered neither time.
    for (const s of [first, second]) {
      expect(
        s.pendingChoice!.options.some((o) => o.label.includes("Restructure")),
      ).toBe(false);
    }
    const a = play(build("a"), SUBCONTRACT);
    const c = playHedgeFund(play(build("c"), SUBCONTRACT));
    for (const viewer of OTHER_SEATS) {
      expect(choiceSeen(getPublicView(first, viewer)), viewer).toEqual(
        choiceSeen(getPublicView(a, viewer)),
      );
      expect(choiceSeen(getPublicView(second, viewer)), viewer).toEqual(
        choiceSeen(getPublicView(c, viewer)),
      );
    }
  });
});
