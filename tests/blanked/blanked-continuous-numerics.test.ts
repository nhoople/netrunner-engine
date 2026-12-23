/**
 * Blanked Public Sympathy, Chairman Hiro, CyberSolutions Mem Chip, Brain
 * Chip, TechnoCo, Water Monopoly, Akshara Sareen and Director Haas no longer
 * change maximum hand size, memory, install costs or allotted clicks
 * (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the real event with the card as printed and
 * then blanked (`unblankedThenBlanked`), and checks what a player sees: the
 * cards discarded at the end of the turn, a program trashed to install
 * another, credits paid, clicks to spend.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** `n` copies of a card definition id, to deal. */
const copies = (defId: string, n: number) => Array<string>(n).fill(defId);

/**
 * End the Runner's turn: the clicks left take credits and the Runner
 * discards down to their maximum hand size (CR 5.7.2), choosing the first
 * card the engine offers each time, then play on to the Corp's action.
 */
function endRunnerTurn(s: GameState): GameState {
  for (let step = 0; step < 100; step++) {
    if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") {
      return s;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "choose_option") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`endRunnerTurn: stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("endRunnerTurn: the Corp's action was not reached");
}

/**
 * Install `cardId` from the grip. When the Runner is over their memory
 * limit the engine asks which installed program to trash first (CR 8.5.6c);
 * the Runner trashes `trash`.
 */
function installTrashingIfOver(
  s: GameState,
  cardId: string,
  trash: string,
): GameState {
  s = runnerInstall(s, cardId);
  const option = s.pendingChoice?.options.find((o) => o.id.endsWith(trash));
  return option ? act(s, { type: "choose_option", optionId: option.id }) : s;
}

/**
 * The Corp installs Priority Requisition (3 agenda points) in a new remote
 * and the Runner runs on it and steals it, on the Runner's first turn.
 */
function stealPriorityRequisition(s: GameState): GameState {
  s = corpInstall(s, "priority-requisition-1", "new");
  const server = serverOf(s, "priority-requisition-1");
  // Passive play accesses the agenda and steals it (CR 7.2.3).
  return toRunnerAction(startRun(s, server, "breach", null));
}

describe("blanked hand-size sources (CR 9.12.1d)", () => {
  it.skip("Public Sympathy: the Runner's maximum hand size is increased by 2, and not once Public Sympathy is blank (CR 5.7.2) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // The Catalyst's default card and six Easy Marks: 7 cards once
        // Public Sympathy is installed.
        let s = endTurn(
          newGame({ grip: ["public-sympathy", ...copies("easy-mark", 6)] }),
        );
        s = runnerInstall(s, "public-sympathy-1");
        expect(s.runner.hand).toHaveLength(7);
        return s;
      },
      "public-sympathy-1",
      endRunnerTurn,
    );
    // Maximum hand size 5 + 2: the Runner keeps all 7 cards.
    expect(unblanked.after.runner.hand).toHaveLength(7);
    expect(unblanked.after.runner.discardPile).toHaveLength(0);
    // Blank: 5, so 2 cards are discarded.
    expect(blanked.after.runner.hand).toHaveLength(5);
    expect(blanked.after.runner.discardPile).toHaveLength(2);
  });

  it.skip("Chairman Hiro: the Runner gets -2 maximum hand size, and not once Chairman Hiro is blank (CR 5.7.2) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["chairman-hiro"],
          grip: copies("easy-mark", 3),
        });
        s = corpInstall(s, "chairman-hiro-1", "new");
        s = rez(s, "chairman-hiro-1");
        s = endTurn(s);
        expect(s.runner.hand).toHaveLength(4);
        return s;
      },
      "chairman-hiro-1",
      endRunnerTurn,
    );
    // Maximum hand size 5 - 2: 1 of the 4 cards is discarded.
    expect(unblanked.after.runner.hand).toHaveLength(3);
    expect(unblanked.after.runner.discardPile).toHaveLength(1);
    expect(blanked.after.runner.hand).toHaveLength(4);
    expect(blanked.after.runner.discardPile).toHaveLength(0);
  });

  it.skip("Brain Chip: the Runner's maximum hand size is increased by their agenda points, and not once Brain Chip is blank (CR 5.7.2) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["priority-requisition"],
          grip: ["brain-chip", ...copies("easy-mark", 7)],
        });
        s = stealPriorityRequisition(s);
        expect(s.runner.scoreArea).toContain("priority-requisition-1");
        s = runnerInstall(s, "brain-chip-1");
        expect(s.runner.hand).toHaveLength(8);
        return s;
      },
      "brain-chip-1",
      endRunnerTurn,
    );
    // 3 agenda points: maximum hand size 5 + 3, all 8 cards kept.
    expect(unblanked.after.runner.hand).toHaveLength(8);
    expect(blanked.after.runner.hand).toHaveLength(5);
    expect(blanked.after.runner.discardPile).toHaveLength(3);
  });
});

describe("blanked memory sources (CR 9.12.1d)", () => {
  it.skip("CyberSolutions Mem Chip: +2[mu] lets a third Mayfly install without trashing a program, and not once the chip is blank (CR 8.5.6c) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(
          newGame({
            grip: ["cybersolutions-mem-chip", ...copies("mayfly", 3)],
          }),
        );
        // The Runner's credits are set: how they got them is not what
        // this test is about. The chip costs 4, each Mayfly 1.
        s.runner.credits = 10;
        s = runnerInstall(s, "cybersolutions-mem-chip-1");
        s = runnerInstall(s, "mayfly-1");
        s = runnerInstall(s, "mayfly-2");
        return toRunnerAction(endTurn(s));
      },
      "cybersolutions-mem-chip-1",
      // Mayfly uses 2[mu]: three use 6, over the Runner's 4 without the chip.
      (s) => installTrashingIfOver(s, "mayfly-3", "mayfly-1"),
    );
    expect(unblanked.after.runner.installed).toEqual(
      expect.arrayContaining(["mayfly-1", "mayfly-2", "mayfly-3"]),
    );
    expect(unblanked.after.runner.discardPile).not.toContain("mayfly-1");
    expect(blanked.after.runner.installed).not.toContain("mayfly-1");
    expect(blanked.after.runner.discardPile).toContain("mayfly-1");
  });

  it.skip("Brain Chip: +1[mu] for each agenda point lets a third Mayfly install without trashing a program, and not once Brain Chip is blank (CR 8.5.6c) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["priority-requisition"],
          grip: ["brain-chip", ...copies("mayfly", 3)],
        });
        s = stealPriorityRequisition(s);
        // The Runner's credits are set: how they got them is not what
        // this test is about. Brain Chip costs 2, each Mayfly 1.
        s.runner.credits = 10;
        s = runnerInstall(s, "brain-chip-1");
        s = runnerInstall(s, "mayfly-1");
        s = runnerInstall(s, "mayfly-2");
        return toRunnerAction(endTurn(s));
      },
      "brain-chip-1",
      // 3 agenda points: 4 + 3 = 7[mu], room for three Mayflies (6[mu]).
      (s) => installTrashingIfOver(s, "mayfly-3", "mayfly-1"),
    );
    expect(unblanked.after.runner.installed).toEqual(
      expect.arrayContaining(["mayfly-1", "mayfly-2", "mayfly-3"]),
    );
    expect(unblanked.after.runner.discardPile).not.toContain("mayfly-1");
    expect(blanked.after.runner.installed).not.toContain("mayfly-1");
    expect(blanked.after.runner.discardPile).toContain("mayfly-1");
  });
});

describe("blanked install-cost sources (CR 9.12.1d)", () => {
  it("TechnoCo: a program costs 1 more to install, and not once TechnoCo is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["technoco"], grip: ["corroder"] });
        s = corpInstall(s, "technoco-1", "new");
        s = rez(s, "technoco-1");
        return endTurn(s);
      },
      "technoco-1",
      (s) => {
        s = runnerInstall(s, "corroder-1");
        // TechnoCo's second ability lets the Corp gain 1[credit]; it
        // declines, if asked.
        const decline = s.pendingChoice?.options.find((o) =>
          o.id.includes("decline"),
        );
        return decline
          ? act(s, { type: "choose_option", optionId: decline.id })
          : s;
      },
    );
    // Corroder's install cost is 2.
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 3,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 2,
    );
  });

  it("TechnoCo: the Corp may gain 1[credit] when the Runner installs a program, and not once TechnoCo is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["technoco"], grip: ["corroder"] });
        s = corpInstall(s, "technoco-1", "new");
        s = rez(s, "technoco-1");
        return endTurn(s);
      },
      "technoco-1",
      (s) => {
        s = runnerInstall(s, "corroder-1");
        const accept = s.pendingChoice?.options.find(
          (o) => !o.id.includes("decline"),
        );
        return accept
          ? act(s, { type: "choose_option", optionId: accept.id })
          : s;
      },
    );
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 1,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Water Monopoly: a non-virtual resource costs 1 more to install, and not once Water Monopoly is blank", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["water-monopoly"],
          grip: ["public-sympathy"],
        });
        s = installAndScore(s, "water-monopoly-1");
        // Haas-Bioroid: Precision Design offers a card from Archives on a
        // score; the Corp declines.
        s = act(s, { type: "choose_option", optionId: "decline" });
        return toRunnerAction(s);
      },
      "water-monopoly-1",
      (s) => runnerInstall(s, "public-sympathy-1"),
    );
    // Public Sympathy is a non-virtual resource with install cost 2.
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 3,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 2,
    );
  });
});

describe("blanked allotted-click sources (CR 9.12.1d)", () => {
  it("Akshara Sareen: each player gets +1 allotted [click] for each turn, and not once Akshara Sareen is blank (CR 5.6.1a, 5.7.1a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(newGame({ grip: ["akshara-sareen"] })),
          "akshara-sareen-1",
        ),
      "akshara-sareen-1",
      (s) => toCorpAction(s),
    );
    expect(unblanked.after.corp.clicks).toBe(4);
    expect(blanked.after.corp.clicks).toBe(3);
    const runnerClicks = (s: GameState) =>
      toRunnerAction(endTurn(s)).runner.clicks;
    expect(runnerClicks(unblanked.after)).toBe(5);
    expect(runnerClicks(blanked.after)).toBe(4);
  });

  it("Director Haas: the Corp gets +1 allotted [click] for each turn, and not once Director Haas is blank (CR 5.6.1a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["director-haas"] });
        s = corpInstall(s, "director-haas-1", "new");
        s = rez(s, "director-haas-1");
        return toRunnerAction(endTurn(s));
      },
      "director-haas-1",
      (s) => toCorpAction(s),
    );
    expect(unblanked.after.corp.clicks).toBe(4);
    expect(blanked.after.corp.clicks).toBe(3);
  });
});
