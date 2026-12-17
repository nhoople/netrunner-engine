/**
 * Madani's host ability does not tell the Corp or a spectator how many
 * programs the grip holds, or whether it holds any.
 *
 * - Madani (hardware, console): "[click]: Host any number of programs from
 *   your grip faceup on this hardware. (They are not installed.)"
 * - CR 10.2.2a: hidden information includes "cards in the Runner's grip".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." Whether a Runner choice is open, its prompt and the
 *   options another seat is shown must not depend on how many programs the
 *   grip holds.
 * - CR 10.2.3a: "the number of cards in ... the grip" is open information,
 *   so the positions compared all have a grip of the same size.
 * - CR 1.15.2: the Runner, resolving the instruction, chooses its targets;
 *   only valid ones (1.15.2b): a program in the grip, not Sure Gamble.
 *   "Any number" includes zero, so the Runner may stop at any point.
 * - CR 1.13.2a: a card hosted without reference to installing it is not
 *   installed.
 *
 * Form: three games that differ only in the definitions of the three grip
 * cards, given the same ids (`grip-1` to `grip-3`) in each:
 * (a) Corroder, Gordian Blade, Sure Gamble; (b) Corroder, Sure Gamble,
 * Sure Gamble; (c) Sure Gamble x3. In each, Madani is installed on the
 * Runner's first turn by a legal install, with the same clicks and credits
 * left, and the Runner uses Madani's host ability.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, endTurn, newGame, runnerInstall } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const MADANI = "madani-1";
const GRIP = ["grip-1", "grip-2", "grip-3"] as const;

type Position = "a" | "b" | "c";

/** The three grip cards of each position, dealt as `grip-1` to `grip-3`. */
const GRIPS: Record<Position, readonly [string, string, string]> = {
  a: ["corroder", "gordian-blade", "sure-gamble"],
  b: ["corroder", "sure-gamble", "sure-gamble"],
  c: ["sure-gamble", "sure-gamble", "sure-gamble"],
};

/** The program titles in each position's grip. */
const PROGRAMS: Record<Position, readonly string[]> = {
  a: ["Corroder", "Gordian Blade"],
  b: ["Corroder"],
  c: [],
};

/**
 * The Runner's first action with Madani installed (a legal install from
 * the grip) and the grip exactly the three cards of `position`.
 */
function build(position: Position): GameState {
  let s = newGame({ grip: ["madani"] });
  GRIPS[position].forEach((defId, i) => {
    putCard(s, defId, "runner:grip", { id: GRIP[i] });
  });
  setZone(s, "runner:grip", [MADANI, ...GRIP]);
  s = endTurn(s);
  return runnerInstall(s, MADANI);
}

/** The Runner clicks Madani's host ability, a listed action. */
function useMadani(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: MADANI,
    abilityId: "madani-host",
  });
}

/**
 * The Runner picks Corroder (`grip-1`) at the open choice. The targets are
 * all chosen before the instruction resolves (CR 1.15.2), so Corroder is
 * hosted once the Runner stops choosing.
 */
function pickCorroder(s: GameState): GameState {
  const option = s.pendingChoice?.options.find((o) =>
    o.label.includes("Corroder"),
  );
  if (!option) throw new Error("Corroder is not offered");
  const listed = legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId === option.id,
  );
  if (!listed) throw new Error("hosting Corroder is not a listed action");
  return act(s, { type: "choose_option", optionId: option.id });
}

/**
 * What a seat is shown of the open choice: the step, the choice (its
 * options in no particular order, since no rule orders them) and any
 * multi-pick continuation.
 */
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

/** The Runner's own view of the open choice: chooser and option labels. */
function runnerChoice(s: GameState) {
  const choice = getPublicView(s, "runner").pendingChoice;
  return choice
    ? { chooser: choice.chooser, labels: choice.options.map((o) => o.label) }
    : null;
}

const named = (labels: readonly string[], title: string) =>
  labels.filter((l) => l.includes(title)).length;

describe("Madani's host ability: the Corp and a spectator cannot tell how many programs the grip holds (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: in (a), picking Corroder and stopping spends a click and hosts it faceup on Madani, not installed (Madani; CR 1.13.2a, 1.15.2)", () => {
    const start = build("a");
    const before = snapshot(start);
    // The Runner stops choosing: the option that names no grip card.
    const s = act(pickCorroder(useMadani(start)), {
      type: "choose_option",
      optionId: "choose-cards-done",
    });
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "cards.grip-1.zone": { from: "runner:grip", to: `hosted:${MADANI}` },
    });
    expect(s.cards["grip-1"]!.faceup).toBe(true);
    expect(s.runner.installed).not.toContain("grip-1");
  });

  it("control: the three positions start alike in what the Corp sees: same grip size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const o = getPublicView(build(p), "corp").opponent;
      return [o.handCount, o.clicks, o.credits];
    };
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("c")).toEqual(opp("a"));
  });

  it("after the Runner clicks Madani, the Corp and a spectator are shown the same thing (whether a Runner choice is open, its prompt, its options) whether the grip holds two programs, one or none (CR 10.2.2b)", () => {
    const after = {
      a: useMadani(build("a")),
      b: useMadani(build("b")),
      c: useMadani(build("c")),
    };
    for (const viewer of OTHER_SEATS) {
      const seen = (p: Position) => choiceSeen(getPublicView(after[p], viewer));
      expect(seen("b"), `${viewer}: (b) one program vs (a) two`).toEqual(
        seen("a"),
      );
      expect(seen("c"), `${viewer}: (c) no program vs (a) two`).toEqual(
        seen("a"),
      );
    }
  });

  it("after the Runner clicks Madani, the Runner is asked, offered exactly the programs in the grip and a way to stop, and in (c) a choice with nothing to host but a way to stop (Madani; CR 1.15.2, 1.15.2b)", () => {
    for (const p of ["a", "b", "c"] as const) {
      const choice = runnerChoice(useMadani(build(p)));
      expect(choice?.chooser, `(${p}) the Runner is asked`).toBe("runner");
      const labels = choice?.labels ?? [];
      for (const title of PROGRAMS[p]) {
        expect(named(labels, title), `(${p}) ${title} offered once`).toBe(1);
      }
      expect(named(labels, "Sure Gamble"), `(${p}) Sure Gamble`).toBe(0);
      // Each program once, and one more option: stopping (any number includes zero).
      expect(labels, `(${p}) the options`).toHaveLength(PROGRAMS[p].length + 1);
    }
  });

  it("after the Runner picks Corroder to host, the Corp and a spectator are shown the same next step whether one program (a) or none (b) is left in the grip (CR 10.2.2b)", () => {
    const a = pickCorroder(useMadani(build("a")));
    const b = pickCorroder(useMadani(build("b")));
    for (const viewer of OTHER_SEATS) {
      expect(
        choiceSeen(getPublicView(b, viewer)),
        `${viewer}: (b) no program left vs (a) one`,
      ).toEqual(choiceSeen(getPublicView(a, viewer)));
    }
  });
});
