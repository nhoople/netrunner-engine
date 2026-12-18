/**
 * Emergent Creativity's trash from the grip does not tell the Corp or a
 * spectator whether the grip holds a program or a piece of hardware.
 *
 * - Emergent Creativity (event): "As an additional cost to play this event,
 *   spend [click]. Trash any number of programs and/or pieces of hardware
 *   from your grip. Search your stack for 1 program or piece of hardware.
 *   Install it, paying X[credit] less. X is equal to the total install cost
 *   of the trashed cards." Play cost 2.
 * - Corroder: program, install cost 2. Gordian Blade: program, install cost
 *   4 (the printed card data; the brief said 3). Sure Gamble: an event.
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip or
 *   stack". CR 10.2.2b: "A player cannot learn hidden information without
 *   the aid of a game effect, rule, or another player verbally
 *   communicating the information."
 * - CR 10.2.3a: the number of cards in the grip is open information.
 * - "Any number" includes zero, so the Runner may trash nothing.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts). The grip is
 * exactly Emergent Creativity and `grip-2`: (a) Corroder, (b) Sure Gamble.
 * The stack is exactly Sure Gamble, Gordian Blade (`stack-2`), Sure Gamble.
 * On turn 1 the Runner, with 4 clicks, plays Emergent Creativity.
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
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const EC = "emergent-creativity-1";
const OTHER = "grip-2";
const GORDIAN = "stack-2";
const STACK: ReadonlyArray<readonly [string, string]> = [
  ["stack-1", "sure-gamble"],
  [GORDIAN, "gordian-blade"],
  ["stack-3", "sure-gamble"],
];

type Position = "a" | "b";

/** The Runner's first action, 10 credits, grip exactly Emergent Creativity and `grip-2`. */
function build(position: Position): GameState {
  let s = newGame({ grip: ["emergent-creativity"] });
  putCard(s, position === "a" ? "corroder" : "sure-gamble", "runner:grip", {
    id: OTHER,
  });
  for (const [id, defId] of STACK) putCard(s, defId, "runner:stack", { id });
  setZone(s, "runner:grip", [EC, OTHER]);
  setZone(
    s,
    "runner:stack",
    STACK.map(([id]) => id),
  );
  s = toRunnerAction(s);
  // Set directly: how the Runner came to have 10 credits is not what this
  // file is about; it pays for the event and the install.
  s.runner.credits = 10;
  return s;
}

/**
 * Play Emergent Creativity and go on to the question of what to trash
 * from the grip (taking the single "begin" step the engine opens first).
 */
function toTrash(s: GameState): GameState {
  s = play(s, EC);
  const begin = s.pendingChoice?.options.find((o) => o.id === "begin");
  if (s.pendingChoice?.options.length === 1 && begin) {
    s = act(s, { type: "choose_option", optionId: begin.id });
  }
  return s;
}

/** The Runner's option (in the Runner's view) whose id names `cardId`, else one that names no card. */
function option(s: GameState, cardId: string | null): string {
  const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
  const found =
    (cardId ? options.find((o) => o.id.includes(cardId)) : undefined) ??
    options.find((o) => !o.id.includes(OTHER) && !/stack-\d/.test(o.id));
  if (!found) {
    throw new Error(
      `no option for ${cardId ?? "none"}: ${options.map((o) => o.id).join(", ")}`,
    );
  }
  return found.id;
}

/**
 * Trash `grip-2` when `trash` (and it is offered), stop trashing, then
 * find Gordian Blade and install it; play on to the Runner's next action.
 */
function finish(s: GameState, trash: boolean): GameState {
  if (trash) s = act(s, { type: "choose_option", optionId: option(s, OTHER) });
  if (
    s.pendingChoice &&
    !s.pendingChoice.options.some((o) => o.id.includes(GORDIAN))
  ) {
    s = act(s, { type: "choose_option", optionId: option(s, null) });
  }
  s = act(s, { type: "choose_option", optionId: option(s, GORDIAN) });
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

describe("Emergent Creativity: the Corp and a spectator cannot tell whether the grip holds a program or hardware to trash (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: in (a) the Runner is offered Corroder to trash from the grip (Emergent Creativity)", () => {
    const s = toTrash(build("a"));
    const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
    expect(options.some((o) => o.id.includes(OTHER))).toBe(true);
  });

  it("while the Runner chooses what to trash from the grip, the Corp and a spectator see the same thing whether the other grip card is Corroder (a) or Sure Gamble (b) (CR 10.2.2a, 10.2.2b)", () => {
    const a = toTrash(build("a"));
    const b = toTrash(build("b"));
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) Sure Gamble vs (a) Corroder`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("in (a), trashing Corroder (install cost 2) installs Gordian Blade (install cost 4) for 2 credits: 2 to play and 2 to install (Emergent Creativity)", () => {
    const start = build("a");
    const before = snapshot(start);
    const s = finish(toTrash(start), true);
    expectStateDelta(before, s, {
      "runner.credits": -4,
      "runner.clicks": -2,
      [`cards.${OTHER}.zone`]: { from: "runner:grip", to: "runner:heap" },
      [`cards.${GORDIAN}.zone`]: {
        from: "runner:stack",
        to: "runner:installed",
      },
    });
  });

  it("in (b), trashing nothing installs Gordian Blade at its full install cost of 4: 2 to play and 4 to install (Emergent Creativity)", () => {
    const start = build("b");
    const before = snapshot(start);
    const s = finish(toTrash(start), false);
    expectStateDelta(before, s, {
      "runner.credits": -6,
      "runner.clicks": -2,
      [`cards.${GORDIAN}.zone`]: {
        from: "runner:stack",
        to: "runner:installed",
      },
    });
    expect(s.cards[OTHER]?.zone).toBe("runner:grip");
  });
});
