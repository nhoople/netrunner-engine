/**
 * Freelance Coding Contract's trash from the grip does not tell the Corp or
 * a spectator whether the grip holds a program.
 *
 * - Freelance Coding Contract (event): "Trash up to 5 programs from your
 *   grip. Gain 2[credit] for each program trashed." "Up to" lets the Runner
 *   trash none.
 * - Corroder and Gordian Blade are programs; Sure Gamble is an event.
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." While the grip is not empty and not revealed, whether a
 *   Runner choice is open (first, and again after a program is trashed,
 *   fewer than 5 being trashed) and what the Corp and a spectator are shown
 *   of it must not depend on whether the grip holds a program.
 * - CR 10.2.3a: "the number of cards in ... the grip" is open information,
 *   so the positions compared have grips of the same size.
 *
 * Form: games that differ only in the definitions of the grip cards, given
 * the same ids in each. Two-card grips: (a) Corroder, Sure Gamble; (b) Sure
 * Gamble, Sure Gamble. Three-card grips: (c) Corroder, Gordian Blade, Sure
 * Gamble; (d) Corroder, Sure Gamble, Sure Gamble. The Runner plays
 * Freelance Coding Contract at their first action.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, endTurn, newGame, play } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const FCC = "freelance-coding-contract-1";

type Position = "a" | "b" | "c" | "d";

const GRIPS: Record<Position, readonly string[]> = {
  a: ["corroder", "sure-gamble"],
  b: ["sure-gamble", "sure-gamble"],
  c: ["corroder", "gordian-blade", "sure-gamble"],
  d: ["corroder", "sure-gamble", "sure-gamble"],
};

/** The Runner's first action, the grip exactly the contract and the cards of `position` (`grip-1`, ...). */
function build(position: Position): GameState {
  let s = newGame({ grip: ["freelance-coding-contract"] });
  const ids = GRIPS[position].map((defId, i) => {
    return putCard(s, defId, "runner:grip", { id: `grip-${i + 1}` }).id;
  });
  setZone(s, "runner:grip", [FCC, ...ids]);
  s = endTurn(s);
  return s;
}

/** The Runner picks Corroder (`grip-1`) at the open choice, a listed action. */
function pickCorroder(s: GameState): GameState {
  const option = s.pendingChoice?.options.find((o) =>
    o.label.includes("Corroder"),
  );
  if (!option) throw new Error("Corroder is not offered");
  const listed = legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId === option.id,
  );
  if (!listed) throw new Error("trashing Corroder is not a listed action");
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

const OTHER_SEATS: readonly Viewer[] = ["corp", "spectator"];

describe("Freelance Coding Contract: the Corp and a spectator cannot tell whether the grip holds a program (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions of each size look alike to the Corp: same grip size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "corp").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("d")).toEqual(opp("c"));
  });

  it("control: in (a) the Runner is asked, offered Corroder and a way to stop; trashing it and stopping gains 2 credits and puts Corroder in the heap (Freelance Coding Contract)", () => {
    let s = play(build("a"), FCC);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const labels = s.pendingChoice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Corroder"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Sure Gamble"))).toHaveLength(0);
    expect(labels).toHaveLength(2);
    const before = snapshot(s);
    s = pickCorroder(s);
    if (s.pendingChoice) {
      const stop = s.pendingChoice.options.find(
        (o) => !o.label.includes("Corroder"),
      );
      if (!stop) throw new Error("no way to stop is offered");
      s = act(s, { type: "choose_option", optionId: stop.id });
    }
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "runner.credits": 2,
      "cards.grip-1.zone": { from: "runner:grip", to: "runner:heap" },
    });
  });

  it("after Freelance Coding Contract is played, the Corp and a spectator are shown the same thing (a Runner choice open, the same options) whether the grip holds a program (a) or not (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = play(build("a"), FCC);
    const b = play(build("b"), FCC);
    for (const viewer of OTHER_SEATS) {
      expect(getPublicView(b, viewer).pendingChoice?.chooser, viewer).toBe(
        "runner",
      );
      expect(
        choiceSeen(getPublicView(b, viewer)),
        `${viewer}: (b) no program vs (a) Corroder`,
      ).toEqual(choiceSeen(getPublicView(a, viewer)));
    }
  });

  it("control: in (c), after the Runner picks Corroder, they are asked again with Gordian Blade offered (Freelance Coding Contract: up to 5)", () => {
    const s = pickCorroder(play(build("c"), FCC));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(
      s.pendingChoice!.options.filter((o) => o.label.includes("Gordian Blade")),
    ).toHaveLength(1);
  });

  it("after the Runner picks Corroder, the Corp and a spectator are shown the same next step whether the grip still holds a program (c) or not (d) (CR 10.2.2a, 10.2.2b)", () => {
    const c = pickCorroder(play(build("c"), FCC));
    const d = pickCorroder(play(build("d"), FCC));
    for (const viewer of OTHER_SEATS) {
      expect(
        choiceSeen(getPublicView(d, viewer)),
        `${viewer}: (d) no program left vs (c) Gordian Blade left`,
      ).toEqual(choiceSeen(getPublicView(c, viewer)));
    }
  });
});
