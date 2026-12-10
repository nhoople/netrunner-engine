/**
 * TL-backfill-1, D5. Corp choices whose options could show what the Corp can
 * afford or what a facedown card is:
 * - Zaibatsu Loyalty: "[interrupt] → When a card would be exposed, you may
 *   rez this asset. [interrupt] → 1[credit] or [trash]: Prevent 1 card from
 *   being exposed."
 * - Forged Activation Orders: "Choose 1 unrezzed piece of ice. The Corp may
 *   rez that ice. If they do not, they trash it."
 * - Cyber Threat: "Choose a server. The Corp may rez 1 piece of ice
 *   protecting that server. If they do not, run that server."
 *
 * A facedown card, and so whether the Corp could pay to rez it, is hidden
 * information (CR 10.2.2a, 1.21.1). What the Runner and a spectator see
 * while the Corp's choice is open, and after the Corp declines, must not
 * differ between two games that differ only in that hidden fact. The Corp's
 * credits are open, so in a credits pair that one number is left out.
 */
import { describe, expect, it } from "vitest";
import { applyAction, getPublicView } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  newGame,
  play,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

function withoutCorpCredits(view: PublicView): PublicView {
  const copy = structuredClone(view);
  const corpPool = view.viewer === "runner" ? copy.opponent : copy.self;
  (corpPool as { credits?: number }).credits = undefined;
  return copy;
}

/**
 * Compare the Runner's and a spectator's views in both games, then take each
 * action in both (each must be legal in both) and compare again.
 */
function expectSameViews(
  a: GameState,
  b: GameState,
  actions: readonly Action[],
  shape: (v: PublicView) => PublicView = (v) => v,
): void {
  const compare = (label: string) => {
    for (const viewer of ["runner", "spectator"] as Viewer[]) {
      expect(
        shape(getPublicView(b, viewer)),
        `${viewer}'s view ${label}`,
      ).toEqual(shape(getPublicView(a, viewer)));
    }
  };
  compare("at the start");
  for (const action of actions) {
    const ra = applyAction(a, action);
    const rb = applyAction(b, action);
    expect(ra.ok, `${JSON.stringify(action)} in the first game`).toBe(true);
    expect(rb.ok, `${JSON.stringify(action)} in the second game`).toBe(true);
    if (!ra.ok || !rb.ok) return;
    a = ra.state;
    b = rb.state;
    compare(`after ${JSON.stringify(action)}`);
  }
}

const choose = (optionId: string): Action => ({
  type: "choose_option",
  optionId,
});

/**
 * Turn 1: the Corp installs `rootDefId` (as `facedown-root`) in a new remote
 * and Ice Wall protecting HQ. At the Runner's action the Corp has
 * `corpCredits` (set directly). The Runner plays Infiltration ("Gain 2[credit]
 * or expose 1 card"); the steps choose to expose Ice Wall.
 */
function infiltration(rootDefId: string, corpCredits: number): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["infiltration"] });
  putCard(s, rootDefId, "corp:hq", { id: "facedown-root" });
  s = corpInstall(s, "facedown-root", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.corp.credits = corpCredits;
  return play(s, "infiltration-1");
}
const EXPOSE_ICE_WALL_THEN_DECLINE: Action[] = [
  choose("expose"),
  choose("expose:ice-wall-1"),
  // The Corp does not rez Zaibatsu Loyalty (where it could).
  choose("decline-rez"),
  { type: "pass_window" },
];

/**
 * Turn 1: the Corp installs PAD Campaign in a new remote and `iceDefId` (as
 * `facedown-ice`) protecting it. At the Runner's action the Corp has
 * `corpCredits` (set directly) and the Runner has `event` in the grip.
 */
function iceGame(
  iceDefId: string,
  corpCredits: number,
  event: string,
): GameState {
  let s = newGame({ hq: ["pad-campaign"], grip: [event] });
  putCard(s, iceDefId, "corp:hq", { id: "facedown-ice" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "facedown-ice", { ice: serverOf(s, "pad-campaign-1") });
  s = toRunnerAction(s);
  s.corp.credits = corpCredits;
  return s;
}

// Forged Activation Orders: the one unrezzed ice is chosen; the Corp does
// not rez it, so trashes it.
const FAO: Action[] = [
  { type: "play_event", cardId: "forged-activation-orders-1" },
  choose("fao-trash"),
  { type: "pass_window" },
];

// Cyber Threat: the Runner chooses the remote; the Corp does not rez.
const CYBER_THREAT: Action[] = [
  { type: "play_event", cardId: "cyber-threat-1" },
  choose("cyber:remote-1"),
  choose("decline"),
  { type: "pass_window" },
];

describe("A Corp choice shows the Runner nothing of a facedown card or what the Corp can afford (CR 10.2.2a)", () => {
  it("Zaibatsu Loyalty: the same views with Zaibatsu Loyalty or PAD Campaign facedown when a card would be exposed (CR 10.2.2a, 1.21.1)", () => {
    expectSameViews(
      infiltration("zaibatsu-loyalty", 5),
      infiltration("pad-campaign", 5),
      EXPOSE_ICE_WALL_THEN_DECLINE,
    );
  });

  it("Zaibatsu Loyalty: the same views whether the Corp has credits for its prevention or none (CR 10.2.2a)", () => {
    expectSameViews(
      infiltration("zaibatsu-loyalty", 10),
      infiltration("zaibatsu-loyalty", 0),
      EXPOSE_ICE_WALL_THEN_DECLINE,
      withoutCorpCredits,
    );
  });

  it("Forged Activation Orders: the same views whether the chosen ice is Ice Wall (affordable) or Tollbooth (not) (CR 10.2.2a, 1.21.1)", () => {
    expectSameViews(
      iceGame("ice-wall", 1, "forged-activation-orders"),
      iceGame("tollbooth", 1, "forged-activation-orders"),
      FAO,
    );
  });

  it("Forged Activation Orders: the same views whether or not the Corp can afford to rez the chosen ice (CR 10.2.2a)", () => {
    expectSameViews(
      iceGame("tollbooth", 10, "forged-activation-orders"),
      iceGame("tollbooth", 0, "forged-activation-orders"),
      FAO,
      withoutCorpCredits,
    );
  });

  it("Cyber Threat: the same views whether the ice protecting the server is Ice Wall (affordable) or Tollbooth (not) (CR 10.2.2a, 1.21.1)", () => {
    expectSameViews(
      iceGame("ice-wall", 1, "cyber-threat"),
      iceGame("tollbooth", 1, "cyber-threat"),
      CYBER_THREAT,
    );
  });

  it("Cyber Threat: the same views whether or not the Corp can afford to rez the ice (CR 10.2.2a)", () => {
    expectSameViews(
      iceGame("tollbooth", 10, "cyber-threat"),
      iceGame("tollbooth", 0, "cyber-threat"),
      CYBER_THREAT,
      withoutCorpCredits,
    );
  });
});
