/**
 * Meeting of Minds' reveal from the grip does not tell the Corp or a
 * spectator what the grip holds.
 *
 * - Meeting of Minds (event): "Choose connection or virtual. You may search
 *   your stack for 1 resource with the chosen subtype and reveal it. Add
 *   that card to your grip. Reveal any number of cards with the chosen
 *   subtype in your grip. Gain 1 credit for each card revealed this way."
 * - Kati Jones is a connection resource; Sure Gamble is an event with no
 *   subtype.
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." Until the Runner reveals, whether a choice opens and what
 *   the Corp and a spectator see of it must not depend on which cards in
 *   the grip have the chosen subtype.
 * - CR 10.2.3a: "the number of cards in ... the grip" is open information,
 *   so the grip is the same size in every position.
 * - CR 1.21.3: "To reveal a card is to show its front face to all players".
 *
 * Form: games that differ only in the definitions of `grip-1` and `grip-2`:
 * (a) two Kati Jones, (b) two Sure Gamble, (c) one Kati Jones and one Sure
 * Gamble. The Runner, untagged, plays Meeting of Minds on turn 1, chooses
 * connection and declines to search the stack.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, newGame, play, toRunnerAction } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const MOM = "meeting-of-minds-1";

type Position = "a" | "b" | "c";

const GRIP: Record<Position, readonly [string, string]> = {
  a: ["kati-jones", "kati-jones"],
  b: ["sure-gamble", "sure-gamble"],
  c: ["kati-jones", "sure-gamble"],
};

/** The Runner's first action, the grip exactly Meeting of Minds, `grip-1` and `grip-2`. */
function build(position: Position): GameState {
  const s = newGame({ grip: ["meeting-of-minds"] });
  const [first, second] = GRIP[position];
  putCard(s, first, "runner:grip", { id: "grip-1" });
  putCard(s, second, "runner:grip", { id: "grip-2" });
  setZone(s, "runner:grip", [MOM, "grip-1", "grip-2"]);
  return toRunnerAction(s);
}

/** Play Meeting of Minds, choose connection, decline to search the stack. */
function toReveal(position: Position): GameState {
  let s = play(build(position), MOM);
  s = act(s, { type: "choose_option", optionId: "connection" });
  const decline = s.pendingChoice?.options.find((o) =>
    /decline/i.test(o.label),
  );
  if (!decline) throw new Error("no offer to decline the stack search");
  return act(s, { type: "choose_option", optionId: decline.id });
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

const OTHER_SEATS: readonly Viewer[] = ["corp", "spectator"];

describe("Meeting of Minds: the Corp and a spectator cannot tell which grip cards have the chosen subtype (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions look alike to the Corp before Meeting of Minds is played: same grip size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "corp").opponent;
      return [o.handCount, o.clicks, o.credits, o.tags];
    };
    expect(opp("a")).toEqual([3, 4, 5, 0]);
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("c")).toEqual(opp("a"));
  });

  it("control: in (a) the Runner is offered both Kati Jones to reveal, and revealing both gains 2 credits (Meeting of Minds; CR 1.21.3)", () => {
    let s = toReveal("a");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const kati = (x: GameState) =>
      anyOrder(
        x
          .pendingChoice!.options.filter((o) => o.label.includes("Kati Jones"))
          .map((o) => o.id),
      );
    expect(kati(s)).toHaveLength(2);
    const before = snapshot(s);
    for (let i = 0; i < 2; i++) {
      const next = s.pendingChoice?.options.find((o) =>
        o.label.includes("Kati Jones"),
      );
      if (!next) throw new Error(`no Kati Jones to reveal at pick ${i + 1}`);
      s = act(s, { type: "choose_option", optionId: next.id });
    }
    expectStateDelta(before, s, { "runner.credits": 2 });
  });

  it("after choosing connection and declining the search, the Corp and a spectator see the same thing (a choice open, the same prompt and options) whether the grip holds two connection cards (a) or none (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = toReveal("a");
    const b = toReveal("b");
    for (const viewer of OTHER_SEATS) {
      expect(getPublicView(b, viewer).pendingChoice?.chooser, viewer).toBe(
        "runner",
      );
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) no connection card vs (a) two`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("after choosing connection and declining the search, the Corp and a spectator see the same thing whether the grip holds two connection cards (a) or one (c) (CR 10.2.2a, 10.2.2b)", () => {
    const a = toReveal("a");
    const c = toReveal("c");
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(c, viewer)),
        `${viewer}: (c) one connection card vs (a) two`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });
});
