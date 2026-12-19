/**
 * A facedown installed Runner card is not a resource, so a condition that
 * hosts itself on "an installed resource" or "an installed connection
 * resource" never offers it, never hosts on it, and the Corp and a
 * spectator see the same thing whatever card is facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card has no card
 *   type and no subtype: it is not a resource, connection or not.
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 * - CR 1.13.6d: "Some operations and events convert themselves into
 *   condition counters and install themselves hosted onto other cards."
 * - Apex: Invasive Predator: "You cannot install non-virtual resources.
 *   When your turn begins, you may install 1 card from your grip facedown."
 * - MCA Informant (operation): "Host this operation on an installed
 *   connection resource as a condition counter with ..."
 * - On the Lam (event): "Host this event on an installed resource as a
 *   condition counter with ..."
 * - Kati Jones: "runner resource · connection". Mystic Maemi: "runner
 *   resource · companion, virtual", which Apex may install faceup.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts). The facedown
 * card is installed by Apex's own turn-begin ability. Apex cannot install a
 * non-virtual resource faceup, so MCA Informant's control (Kati Jones
 * faceup) uses the default Runner identity. The players' credits are set
 * directly before the card is played: how they got them is not what this
 * file is about.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";

const APEX = "apex-invasive-predator";
/** The resource (or other card) the condition may be hosted on. */
const UNDER = "rig-under";

/** Take a credit with each click the active player has left. */
function spendClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/**
 * Turn 1: the Corp takes credits; the Runner's `underDef` is installed
 * facedown by Apex or, with `faceup`, by the install action (with Apex
 * unless `apex` is false). Returns at the Runner's next action, with
 * `extraGrip` in the grip too.
 */
function buildRig(
  underDef: string,
  faceup: boolean,
  options: { apex?: boolean; hq?: string[]; grip?: string[] } = {},
): GameState {
  const apex = options.apex ?? true;
  let s = newGame({
    hq: options.hq ?? [],
    grip: options.grip ?? [],
    ...(apex ? { runnerIdentity: APEX } : {}),
  });
  putCard(s, underDef, "runner:grip", { id: UNDER });
  setZone(s, "runner:grip", [
    ...(options.grip ?? []).map((d) => `${d}-1`),
    UNDER,
  ]);
  s = drive(spendClicks(s), atRunnerAction);
  if (apex) {
    if (s.pendingChoice?.sourceId !== s.runner.identityId) {
      throw new Error(`Apex asked nothing at ${s.timingKey}`);
    }
    if (faceup) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    } else {
      s = act(s, { type: "choose_option", optionId: "accept" });
      const option = engineIdView(s, "runner").pendingChoice?.options.find(
        (o) => o.id.includes(UNDER),
      );
      if (!option) throw new Error(`Apex does not offer ${UNDER}`);
      s = act(s, { type: "choose_option", optionId: option.id });
    }
  }
  if (faceup) s = runnerInstall(s, UNDER);
  if (
    s.cards[UNDER]?.zone !== "runner:installed" ||
    s.cards[UNDER]?.faceup !== faceup
  ) {
    throw new Error(
      `${UNDER} was not installed ${faceup ? "faceup" : "facedown"}`,
    );
  }
  return toRunnerAction(s);
}

/** What a walk saw: every option the chooser was offered, and the other seats' views. */
interface Walk {
  s: GameState;
  offered: string[];
  views: Array<{ viewer: Viewer; view: PublicView }>;
}

/**
 * Answer each open choice until none is open: record the options in the
 * chooser's own view and the views of `viewers`, then take the option
 * naming `UNDER`, else "accept", else the first. The views after the last
 * choice are recorded too.
 */
function walk(s: GameState, viewers: readonly Viewer[]): Walk {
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
      options.find((o) => o.id.includes(UNDER)) ??
      options.find((o) => o.id === "accept") ??
      options[0];
    if (!option) throw new Error(`a choice with no option at ${s.timingKey}`);
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  record(s);
  return { s, offered, views };
}

/** Play `cardId` from the hand if `legalActions` lists it, then answer its choices. */
function playAndWalk(
  s: GameState,
  cardId: string,
  viewers: readonly Viewer[],
): Walk {
  const listed = legalActions(s).find(
    (a) =>
      (a.type === "play_operation" || a.type === "play_event") &&
      a.cardId === cardId,
  );
  if (listed) s = act(s, listed);
  return walk(s, viewers);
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

describe("MCA Informant: a facedown card is not a connection resource, so the operation is never hosted on it (CR 8.1.4a, 10.2.2a)", () => {
  const MCA = "mca-informant-1";

  /**
   * Turn 2, the Corp's action, with `underDef` installed by the Runner on
   * turn 1 and 10 credits in the Corp's pool; MCA Informant is played and
   * its choices answered.
   */
  function playMca(
    underDef: string,
    faceup: boolean,
    viewers: readonly Viewer[],
  ): Walk {
    let s = buildRig(underDef, faceup, {
      apex: !faceup,
      hq: ["mca-informant"],
    });
    s = endTurn(s);
    // Set directly: the Corp's credits to play MCA Informant are not what
    // this file is about.
    s.corp.credits = 10;
    return playAndWalk(s, MCA, viewers);
  }

  it("control: with Kati Jones installed faceup, MCA Informant is hosted on it (MCA Informant)", () => {
    const w = playMca("kati-jones", true, ["runner"]);
    expect(w.s.cards[MCA]?.hostId).toBe(UNDER);
  });

  it("with Kati Jones installed facedown, MCA Informant never offers the Corp the facedown card and is not hosted on it (CR 8.1.4a, 1.15.2b)", () => {
    const w = playMca("kati-jones", false, ["runner"]);
    expect(
      w.offered.filter((id) => id.includes(UNDER)),
      "options naming the facedown card",
    ).toEqual([]);
    expect(w.s.cards[MCA]?.hostId, "MCA Informant's host").not.toBe(UNDER);
    expect(w.s.cards[UNDER]?.faceup).toBe(false);
  });

  it("the Corp and a spectator see the same thing whether the facedown card is Kati Jones or Sure Gamble (CR 8.1.4a, 10.2.2a, 10.2.2b)", () => {
    const viewers = ["corp", "spectator"] as const;
    expectSameViews(
      playMca("kati-jones", false, viewers),
      playMca("sure-gamble", false, viewers),
      "facedown Sure Gamble vs facedown Kati Jones",
    );
  });
});

describe("On the Lam: a facedown card is not a resource, so the event is never hosted on it (CR 8.1.4a, 10.2.2a)", () => {
  const LAM = "on-the-lam-1";

  /**
   * Turn 1, the Runner's action after `underDef` is installed, with 10
   * credits in the Runner's pool; On the Lam is played and its choices
   * answered.
   */
  function playLam(
    underDef: string,
    faceup: boolean,
    viewers: readonly Viewer[],
  ): Walk {
    const s = buildRig(underDef, faceup, { grip: ["on-the-lam"] });
    // Set directly: the Runner's credits to play On the Lam are not what
    // this file is about.
    s.runner.credits = 10;
    return playAndWalk(s, LAM, viewers);
  }

  it("control: with Mystic Maemi installed faceup, On the Lam is hosted on it (On the Lam)", () => {
    const w = playLam("mystic-maemi", true, ["corp"]);
    expect(w.s.cards[LAM]?.hostId).toBe(UNDER);
  });

  it("with Mystic Maemi installed facedown, On the Lam is never offered the facedown card and is not hosted on it (CR 8.1.4a, 1.15.2b)", () => {
    const w = playLam("mystic-maemi", false, ["corp"]);
    expect(
      w.offered.filter((id) => id.includes(UNDER)),
      "options naming the facedown card",
    ).toEqual([]);
    expect(w.s.cards[LAM]?.hostId, "On the Lam's host").not.toBe(UNDER);
    expect(w.s.cards[UNDER]?.faceup).toBe(false);
  });

  it("the Corp and a spectator see the same thing whether the facedown card is Mystic Maemi or Sure Gamble (CR 8.1.4a, 10.2.2a, 10.2.2b)", () => {
    const viewers = ["corp", "spectator"] as const;
    expectSameViews(
      playLam("mystic-maemi", false, viewers),
      playLam("sure-gamble", false, viewers),
      "facedown Sure Gamble vs facedown Mystic Maemi",
    );
  });
});
