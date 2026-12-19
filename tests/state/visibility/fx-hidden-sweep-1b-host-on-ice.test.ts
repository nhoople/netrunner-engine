/**
 * A facedown installed Runner card hosted on ice is neither a Caïssa nor a
 * program. So a Caïssa's host ability may move onto ice that hosts only a
 * facedown card, Magnet never chooses the facedown card, and the Corp and a
 * spectator see the same thing whatever card is facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card has no card
 *   type and no subtype: it is not a program and not a Caïssa.
 * - CR 1.13.7: "Cards can be hosted faceup or facedown."
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that
 *   instruction..."
 * - Knight ("runner program · icebreaker, ai, caïssa, trojan"): "[click]:
 *   Host this program on a piece of ice that is not hosting a Caïssa
 *   program."
 * - Rook ("runner program · caïssa, trojan"): "[click]: Host this program on
 *   a piece of ice that is not hosting a Caïssa program."
 * - Bishop ("runner program · caïssa, trojan"): "[click]: Host this program
 *   on a piece of ice that is not hosting a Caïssa program."
 * - Magnet (ice): "When you rez this ice, choose 1 installed program hosted
 *   on a piece of ice. Host that program on this ice."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts). No legal move
 * leaves a facedown Runner card hosted on ice: Apex and Reboot install
 * facedown into the rig, and Apocalypse, which turns installed Runner cards
 * facedown, first trashes all installed Corp cards, ice included. So the
 * facedown card on Ice Wall is hosted directly, as installed and facedown,
 * with the engine's own `hostCard` (`tests/helpers/setup.ts`). The faceup
 * Caïssa or program in each control gets onto Ice Wall by its own [click]
 * ability.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { hostCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const ICE_WALL = "ice-wall-1";
/** The facedown card hosted directly on Ice Wall. */
const HOSTED = "ice-hosted";

/** What a walk saw: every option the chooser was offered, and the views of the viewers asked for. */
interface Walk {
  s: GameState;
  offered: string[];
  views: Array<{ viewer: Viewer; view: PublicView }>;
}

/**
 * Answer each open choice until none is open: record the options in the
 * chooser's own view and the views of `viewers`, then take the first option
 * naming one of `prefer`, else the first. The views after the last choice
 * are recorded too.
 */
function walk(
  s: GameState,
  prefer: readonly string[],
  viewers: readonly Viewer[],
): Walk {
  const offered: string[] = [];
  const views: Walk["views"] = [];
  const record = (x: GameState) => {
    for (const viewer of viewers) {
      views.push({ viewer, view: getPublicView(x, viewer) });
    }
  };
  for (let i = 0; i < 20 && s.pendingChoice; i++) {
    record(s);
    const options =
      engineIdView(s, s.pendingChoice.chooser).pendingChoice?.options ?? [];
    offered.push(...options.map((o) => o.id));
    const option =
      prefer.map((p) => options.find((o) => o.id.includes(p))).find(Boolean) ??
      options[0];
    if (!option) throw new Error(`a choice with no option at ${s.timingKey}`);
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  record(s);
  return { s, offered, views };
}

/** Expect two walks to have shown each viewer the same views, choice by choice. */
function expectSameViews(a: Walk, b: Walk, what: string): void {
  expect(
    b.views.map((v) => v.viewer),
    "the seats and choices recorded",
  ).toEqual(a.views.map((v) => v.viewer));
  b.views.forEach(({ viewer, view }, i) => {
    expect(view, `${viewer} view ${i}: ${what}`).toEqual(a.views[i]?.view);
  });
}

/** The listed [click] ability of `cardId` that hosts it on ice. */
function hostAbility(s: GameState, cardId: string): Action {
  const ability = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (!ability) {
    throw new Error(`${cardId}'s host ability is not listed at ${s.timingKey}`);
  }
  return ability;
}

/**
 * Turn 1: the Corp installs Ice Wall protecting HQ and `rdIce` protecting
 * R&D; returns at the Runner's first action with `grip` in the grip.
 */
function board(grip: readonly string[], rdIce: string): GameState {
  let s = newGame({ hq: ["ice-wall", rdIce], grip });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  s = corpInstall(s, `${rdIce}-1`, { ice: "rd" });
  return toRunnerAction(s);
}

/**
 * Put `hostedDef` on Ice Wall: faceup by its own [click] ability (it must be
 * a Caïssa, dealt to the grip as `<hostedDef>-1`), or facedown, hosted
 * directly (see the file comment) as `HOSTED`.
 */
function hostOnIceWall(
  s: GameState,
  hostedDef: string,
  faceup: boolean,
): GameState {
  if (!faceup) {
    hostCard(s, hostedDef, ICE_WALL, {
      id: HOSTED,
      installed: true,
      faceup: false,
    });
    return s;
  }
  const id = `${hostedDef}-1`;
  s = toRunnerAction(runnerInstall(s, id));
  s = walk(act(s, hostAbility(s, id)), [ICE_WALL], []).s;
  if (s.cards[id]?.hostId !== ICE_WALL) {
    throw new Error(`${id} was not hosted on Ice Wall`);
  }
  return toRunnerAction(s);
}

/** Each Caïssa that moves, and the Caïssa that may already sit on Ice Wall. */
const CAISSAS: ReadonlyArray<{ mover: string; hosted: string }> = [
  { mover: "knight", hosted: "rook" },
  { mover: "rook", hosted: "knight" },
  { mover: "bishop", hosted: "rook" },
];

describe.each(CAISSAS)(
  "$mover: a facedown card hosted on ice is not a Caïssa program, so $mover may be hosted on that ice (CR 8.1.4a, 1.15.2b)",
  ({ mover, hosted }) => {
    const MOVER = `${mover}-1`;

    /**
     * Turn 1: Ice Wall protects HQ and Enigma R&D; `hostedDef` is on Ice
     * Wall (faceup by its own ability, or facedown); the Runner installs
     * `mover` and uses its [click] ability, preferring Ice Wall.
     */
    function moveCaissa(
      hostedDef: string,
      faceup: boolean,
      viewers: readonly Viewer[],
    ): Walk {
      let s = board(faceup ? [mover, hostedDef] : [mover], "enigma");
      s = hostOnIceWall(s, hostedDef, faceup);
      s = toRunnerAction(runnerInstall(s, MOVER));
      return walk(act(s, hostAbility(s, MOVER)), [ICE_WALL], viewers);
    }

    it(`control: with ${hosted} hosted faceup on Ice Wall, ${mover} is never offered Ice Wall and is hosted on Enigma (${mover})`, () => {
      const w = moveCaissa(hosted, true, []);
      expect(
        w.offered.filter((id) => id.includes(ICE_WALL)),
        "options naming Ice Wall",
      ).toEqual([]);
      expect(w.s.cards[MOVER]?.hostId, `${mover}'s host`).toBe("enigma-1");
    });

    it(`with ${hosted} hosted facedown on Ice Wall, ${mover} may be hosted on Ice Wall (CR 8.1.4a, 1.15.2b)`, () => {
      const w = moveCaissa(hosted, false, []);
      expect(
        w.offered.filter((id) => id.includes(ICE_WALL)).length,
        "options naming Ice Wall",
      ).toBeGreaterThan(0);
      expect(w.s.cards[MOVER]?.hostId, `${mover}'s host`).toBe(ICE_WALL);
      expect(w.s.cards[HOSTED]?.faceup).toBe(false);
    });

    it(`the Corp and a spectator see the same thing whether the facedown card on Ice Wall is ${hosted} or Corroder (CR 8.1.4a, 10.2.2a, 10.2.2b)`, () => {
      const viewers = ["corp", "spectator"] as const;
      expectSameViews(
        moveCaissa(hosted, false, viewers),
        moveCaissa("corroder", false, viewers),
        `facedown Corroder vs facedown ${hosted}`,
      );
    });
  },
);

describe("Magnet: a facedown card hosted on ice is not a program, so Magnet never chooses it (CR 8.1.4a, 1.15.2b)", () => {
  const MAGNET = "magnet-1";

  /**
   * Turn 1: Ice Wall protects HQ and Magnet R&D; `hostedDef` is on Ice
   * Wall (faceup Rook by its own ability, or facedown). The Runner runs R&D
   * and the Corp rezzes Magnet as the Runner approaches it; Magnet's
   * choice is answered preferring the hosted card.
   */
  function rezMagnet(
    hostedDef: string,
    faceup: boolean,
    viewers: readonly Viewer[],
  ): Walk {
    let s = board(faceup ? [hostedDef] : [], "magnet");
    s = hostOnIceWall(s, hostedDef, faceup);
    s = startRun(s, "rd", "approach_ice", 0);
    // Pass the approach window until the Corp may rez Magnet (CR 6.9.2b).
    const rezMagnetAction = (x: GameState) =>
      legalActions(x).find((a) => a.type === "rez_ice" && a.cardId === MAGNET);
    for (let i = 0; i < 4 && !rezMagnetAction(s); i++) {
      s = act(s, { type: "pass_window" });
    }
    const rezAction = rezMagnetAction(s);
    if (!rezAction)
      throw new Error(`Magnet cannot be rezzed at ${s.timingKey}`);
    s = act(s, rezAction);
    return walk(s, [HOSTED, `${hostedDef}-1`], viewers);
  }

  it("control: with Rook hosted faceup on Ice Wall, Magnet hosts Rook (Magnet)", () => {
    const w = rezMagnet("rook", true, []);
    expect(w.s.cards["rook-1"]?.hostId).toBe(MAGNET);
  });

  it("with Rook hosted facedown on Ice Wall, Magnet never offers the Corp the facedown card and it stays on Ice Wall (CR 8.1.4a, 1.15.2b)", () => {
    const w = rezMagnet("rook", false, []);
    expect(
      w.offered.filter((id) => id.includes(HOSTED)),
      "options naming the facedown card",
    ).toEqual([]);
    expect(w.s.cards[HOSTED]?.hostId, "the facedown card's host").toBe(
      ICE_WALL,
    );
    expect(w.s.cards[HOSTED]?.faceup).toBe(false);
  });

  it("the Corp and a spectator see the same thing whether the facedown card on Ice Wall is Rook or Akamatsu Mem Chip (CR 8.1.4a, 10.2.2a, 10.2.2b)", () => {
    const viewers = ["corp", "spectator"] as const;
    expectSameViews(
      rezMagnet("rook", false, viewers),
      rezMagnet("akamatsu-mem-chip", false, viewers),
      "facedown Akamatsu Mem Chip vs facedown Rook",
    );
  });
});
