/**
 * Fear the Masses' reveal from the grip does not tell the Corp or a
 * spectator whether the grip holds another copy.
 *
 * - Fear the Masses (event): "Run HQ. If successful, instead of breaching
 *   HQ, reveal any number of copies of Fear the Masses from your grip. The
 *   Corp trashes X cards from the top of R&D, where X is equal to 1 plus
 *   the number of cards you revealed."
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip or
 *   stack". CR 10.2.2b: "A player cannot learn hidden information without
 *   the aid of a game effect, rule, or another player verbally
 *   communicating the information."
 * - CR 10.2.3a: "the number of cards in HQ, R&D, the stack, and the grip"
 *   is open information, so the grip is the same size in (a) and (b).
 * - "Any number" includes zero, so the Runner may reveal nothing.
 *
 * So while the Runner decides what to reveal, whether a choice is open and
 * what the Corp and a spectator see of it cannot depend on whether the
 * other grip card is a second Fear the Masses.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts). HQ has no ice;
 * R&D is made exactly five cards. The grip is exactly Fear the Masses and
 * `grip-2`: (a) a second Fear the Masses, (b) Sure Gamble; (c) the grip is
 * only the Fear the Masses being played. The Runner, on turn 1 with 4
 * clicks and 5 credits, plays Fear the Masses and the run on HQ succeeds.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, newGame, passRun, toRunnerAction } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const FTM = "fear-the-masses-1";
const OTHER = "grip-2";
const RD = ["rd-1", "rd-2", "rd-3", "rd-4", "rd-5"];

type Position = "a" | "b" | "c";

/** The Runner's first action: grip exactly Fear the Masses (and `grip-2`), R&D five cards. */
function build(position: Position): GameState {
  const s = newGame({ grip: ["fear-the-masses"] });
  if (position !== "c") {
    putCard(
      s,
      position === "a" ? "fear-the-masses" : "sure-gamble",
      "runner:grip",
      { id: OTHER },
    );
  }
  setZone(s, "runner:grip", position === "c" ? [FTM] : [FTM, OTHER]);
  for (const id of RD) putCard(s, "hedge-fund", "corp:rd", { id });
  setZone(s, "corp:rd", RD);
  return toRunnerAction(s);
}

/** Play Fear the Masses on HQ and walk the run to its first choice or its end. */
function toReveal(s: GameState): GameState {
  s = act(s, { type: "play_event", cardId: FTM, serverId: "hq" });
  return passRun(s);
}

/**
 * Answer every open Runner choice of the reveal: reveal `grip-2` when
 * `reveal` and it is offered, otherwise the option that reveals no card.
 * Then play on to the Runner's next action.
 */
function finish(s: GameState, reveal: boolean): GameState {
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
    const names = (o: { id: string }) => o.id.includes(OTHER);
    const option =
      (reveal ? options.find(names) : undefined) ??
      options.find((o) => !names(o) && !o.id.includes(FTM));
    if (!option) {
      throw new Error(
        `no option to answer: ${options.map((o) => o.id).join(", ")}`,
      );
    }
    s = act(s, { type: "choose_option", optionId: option.id });
    if (s.run && !s.pendingChoice) s = passRun(s);
  }
  return toRunnerAction(s);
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

describe("Fear the Masses: the Corp and a spectator cannot tell whether the grip holds another Fear the Masses (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions look alike to the Corp before Fear the Masses is played: same grip size, clicks, credits and R&D size (CR 10.2.3a)", () => {
    const open = (p: Position) => {
      const v = getPublicView(build(p), "corp");
      return [
        v.opponent.handCount,
        v.opponent.clicks,
        v.opponent.credits,
        v.self.deckCount,
      ];
    };
    expect(open("a")).toEqual([2, 4, 5, 5]);
    expect(open("b")).toEqual(open("a"));
  });

  it("control: in (a) the Runner is asked whether to reveal the second Fear the Masses (Fear the Masses)", () => {
    const s = toReveal(build("a"));
    const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
    expect(options.some((o) => o.id.includes(OTHER))).toBe(true);
  });

  it("the Corp and a spectator cannot tell from the open choice whether the grip holds another Fear the Masses: their views are the same in (a) and (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = toReveal(build("a"));
    const b = toReveal(build("b"));
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) Sure Gamble vs (a) a second Fear the Masses`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("in (a), revealing the second Fear the Masses makes the Corp trash 2 cards from the top of R&D (Fear the Masses)", () => {
    const start = build("a");
    const before = snapshot(start);
    const s = finish(toReveal(start), true);
    expectStateDelta(before, s, {
      "corp.deck.length": -2,
      "corp.discardPile.length": 2,
    });
  });

  it("in (b), revealing nothing makes the Corp trash 1 card from the top of R&D (Fear the Masses)", () => {
    const start = build("b");
    const before = snapshot(start);
    const s = finish(toReveal(start), false);
    expectStateDelta(before, s, {
      "corp.deck.length": -1,
      "corp.discardPile.length": 1,
    });
  });

  it("in (c), with no other card in the grip, the Corp trashes 1 card from the top of R&D (Fear the Masses)", () => {
    const start = build("c");
    const before = snapshot(start);
    const s = finish(toReveal(start), false);
    expectStateDelta(before, s, {
      "corp.deck.length": -1,
      "corp.discardPile.length": 1,
    });
  });

  it("in (c), with the grip empty once Fear the Masses is played, the Runner is asked nothing: the grip's size is open (Fear the Masses; CR 10.2.3a)", () => {
    const s = toReveal(build("c"));
    expect(s.runner.hand).toEqual([]);
    expect(s.pendingChoice).toBeNull();
  });
});
