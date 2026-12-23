/**
 * What each seat sees of a card while it is being installed.
 *
 * CR 8.5.16a: "Place the card into the play area with the same faceup or
 * facedown status it will have when the installation is complete. It is
 * not yet installed or active." Trashing like cards (CR 8.5.16c, 8.5.6b,
 * 8.5.6c) comes after that step, so while the installing player chooses
 * what to trash the card is in the play area, out of HQ or the grip.
 *
 * The number of cards in HQ and the grip is open information (CR 10.2.3a)
 * and may not be hidden (CR 10.2.3b). A facedown Corp card is hidden
 * information (CR 10.2.2a) the Runner may not learn without a game effect
 * or rule (CR 10.2.2b). Runner programs are installed faceup
 * (CR 4.6.4c), so the Corp sees which program it is.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The two games
 * of a comparison differ only in the definition of the card being
 * installed, given the same id (`installing-card`) in both. The pause is
 * reached with `applyAction` on the install the engine lists with the
 * offer to trash first, with no test driver answering the choice.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const INSTALLING = "installing-card";

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** The listed install of `cardId` with the offer to trash first (CR 8.5.6). */
function trashFirstInstall(
  s: GameState,
  cardId: string,
  kind: "protect" | "installed",
): Action {
  const install = legalActions(s).find(
    (a) =>
      a.type === "basic_install" &&
      a.cardId === cardId &&
      a.destination.kind === kind &&
      (kind === "installed" ||
        (a.destination.kind === "protect" &&
          a.destination.serverId === "hq")) &&
      a.trashFirst === true,
  );
  if (!install) throw new Error(`no trash-first install of ${cardId}`);
  return install;
}

/**
 * The Corp's action with Ice Wall protecting HQ and `iceDef` (as
 * `installing-card`) in HQ; and the state once the Corp installs it
 * protecting HQ too and is asked which ice to trash first (CR 8.5.6b).
 */
function corpIcePause(iceDef: string): {
  before: GameState;
  paused: GameState;
} {
  let s = newGame({ hq: ["ice-wall"] });
  putCard(s, iceDef, "corp:hq", { id: INSTALLING });
  s = toCorpAction(corpInstall(s, "ice-wall-1", { ice: "hq" }));
  const paused = hostStep(s, trashFirstInstall(s, INSTALLING, "protect"));
  return { before: s, paused };
}

/**
 * The Runner's action with Corroder installed and `programDef` (as
 * `installing-card`) in the grip; and the state once the Runner installs
 * it and is asked which programs to trash first (CR 8.5.6c).
 */
function runnerProgramPause(programDef: string): {
  before: GameState;
  paused: GameState;
} {
  let s = newGame({ grip: ["corroder"] });
  putCard(s, programDef, "runner:grip", { id: INSTALLING });
  s = toRunnerAction(runnerInstall(toRunnerAction(s), "corroder-1"));
  const paused = hostStep(s, trashFirstInstall(s, INSTALLING, "installed"));
  return { before: s, paused };
}

describe("a Corp card being installed facedown (CR 8.5.16a, 10.2.2a, 10.2.3a)", () => {
  it("while the Corp chooses ice to trash, the card is in the Corp's play area and HQ holds one card fewer, in every seat's view (CR 8.5.16a, 10.2.3a)", () => {
    const { before, paused } = corpIcePause("enigma");
    expect(paused.pendingChoice?.chooser).toBe("corp");

    const corp = engineIdView(paused, "corp");
    expect(corp.self.playArea.map((c) => c.id)).toEqual([INSTALLING]);
    expect(corp.self.hand).not.toContain(INSTALLING);
    expect(corp.self.handCount).toBe(
      engineIdView(before, "corp").self.handCount - 1,
    );

    const runner = getPublicView(paused, "runner");
    expect(runner.opponent.playArea).toHaveLength(1);
    expect(runner.opponent.handCount).toBe(
      getPublicView(before, "runner").opponent.handCount - 1,
    );

    // For a spectator, `self` is the Corp as a non-owner sees it.
    const spectator = getPublicView(paused, "spectator");
    expect(spectator.self.playArea).toHaveLength(1);
    expect(spectator.self.handCount).toBe(
      getPublicView(before, "spectator").self.handCount - 1,
    );
  });

  for (const viewer of ["runner", "spectator"] as const) {
    it(`the ${viewer} sees the card being installed only as a facedown card, never its identity (CR 8.5.16a, 10.2.2a)`, () => {
      const { paused } = corpIcePause("enigma");
      const view = getPublicView(paused, viewer);
      const corpSide = viewer === "runner" ? view.opponent : view.self;
      expect(corpSide.playArea).toHaveLength(1);
      expect(corpSide.playArea[0]).toMatchObject({
        faceup: false,
        title: null,
        type: null,
      });
    });

    it(`the ${viewer} sees the same game whichever ice the Corp is installing, before and during the pause (CR 10.2.2b)`, () => {
      const enigma = corpIcePause("enigma");
      const wall = corpIcePause("wall-of-static");
      expect(getPublicView(enigma.before, viewer)).toEqual(
        getPublicView(wall.before, viewer),
      );
      expect(getPublicView(enigma.paused, viewer)).toEqual(
        getPublicView(wall.paused, viewer),
      );
    });
  }

  it("control: the Corp sees which ice it is installing, so the two games differ in what is hidden (CR 1.21.2a)", () => {
    const titleOf = (iceDef: string) =>
      engineIdView(corpIcePause(iceDef).paused, "corp").self.playArea.find(
        (c) => c.id === INSTALLING,
      )?.title;
    expect(titleOf("enigma")).toBe("Enigma");
    expect(titleOf("wall-of-static")).toBe("Wall of Static");
  });
});

describe("a Runner program being installed faceup (CR 8.5.16a, 4.6.4c, 10.2.3a)", () => {
  for (const viewer of ["corp", "spectator"] as const) {
    it(`while the Runner chooses programs to trash, the ${viewer} sees the program faceup in the Runner's play area and the grip one card smaller (CR 8.5.16a, 10.2.3a)`, () => {
      const { before, paused } = runnerProgramPause("datasucker");
      expect(paused.pendingChoice?.chooser).toBe("runner");

      const view = engineIdView(paused, viewer);
      expect(view.opponent.playArea).toHaveLength(1);
      expect(view.opponent.playArea[0]).toMatchObject({
        id: INSTALLING,
        title: "Datasucker",
        faceup: true,
      });
      expect(view.opponent.handCount).toBe(
        engineIdView(before, viewer).opponent.handCount - 1,
      );
    });

    it(`the ${viewer} sees which program is being installed: Cache in place of Datasucker (CR 8.5.16a, 10.2.3a)`, () => {
      const view = engineIdView(runnerProgramPause("cache").paused, viewer);
      expect(view.opponent.playArea.map((c) => c.title)).toEqual(["Cache"]);
    });
  }

  it("the program being installed is out of the grip in the Runner's own view (CR 8.5.16a)", () => {
    const { paused } = runnerProgramPause("datasucker");
    const runner = engineIdView(paused, "runner");
    expect(runner.self.hand).not.toContain(INSTALLING);
    expect(runner.self.playArea.map((c) => c.id)).toEqual([INSTALLING]);
  });
});
