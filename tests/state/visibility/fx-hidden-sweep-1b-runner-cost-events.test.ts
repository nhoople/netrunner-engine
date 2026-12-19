/**
 * A facedown installed Runner card is not a resource or a program, so it
 * cannot pay an event's additional cost to "trash 1 installed resource",
 * "trash 1 installed program" or "trash 1 installed connection resource".
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect." CR 1.16.10b: "If they
 *   cannot pay for all of the costs at once, then they do not pay any of the
 *   costs and the corresponding effects cannot occur."
 * - Isolation: "As an additional cost to play this event, trash 1 installed
 *   resource. Gain 7[credit]."
 * - Sell Out: "As an additional cost to play this event, trash 1 installed
 *   resource. Gain 4[credit] and draw 2 cards."
 * - Scavenge: "As an additional cost to play this event, trash 1 installed
 *   program. Install 1 program from your grip or heap, paying X[credit]
 *   less. X is equal to the install cost of the program you trashed."
 * - Spec Work: "As an additional cost to play this event, trash 1 installed
 *   program. Gain 4[credit] and draw 2 cards."
 * - The Price of Freedom: "As an additional cost to play this event, trash
 *   1 installed connection resource. The Corp cannot advance cards during
 *   their next turn. Remove this event from the game."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds is
 * installed and trashed to install the top 3 cards of the stack facedown:
 * the card under test (`rig-x`) and two Sure Gamble, or (control) three
 * Sure Gamble with `rig-x` installed faceup from the grip. The event is
 * played on the Runner's second turn.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HG = "hunting-grounds-1";
const RIG = "rig-x";

interface EventCase {
  event: string;
  /** A card of the type (and subtype) the additional cost trashes. */
  target: string;
  what: string;
  /** The Runner's credits change when the control plays the event. */
  credits: number;
}

const EVENTS: readonly EventCase[] = [
  {
    event: "isolation",
    target: "kati-jones",
    what: "trash 1 installed resource",
    credits: 7 - 2,
  },
  {
    event: "sell-out",
    target: "kati-jones",
    what: "trash 1 installed resource",
    credits: 4 - 1,
  },
  {
    event: "scavenge",
    target: "corroder",
    what: "trash 1 installed program",
    credits: 0,
  },
  {
    event: "spec-work",
    target: "corroder",
    what: "trash 1 installed program",
    credits: 4 - 1,
  },
  {
    event: "the-price-of-freedom",
    target: "kati-jones",
    what: "trash 1 installed connection resource",
    credits: 0,
  },
];

/**
 * To the Runner's second action. `rig-x` is `rigDef`: installed facedown by
 * Hunting Grounds, or with `faceup` installed faceup from the grip while
 * Hunting Grounds installs three Sure Gamble facedown.
 */
function build(event: string, rigDef: string, faceup: boolean): GameState {
  let s = newGame({
    grip: ["hunting-grounds", event],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  putCard(s, rigDef, faceup ? "runner:grip" : "runner:stack", {
    id: RIG,
    index: 0,
  });
  setZone(s, "runner:grip", [HG, `${event}-1`, ...(faceup ? [RIG] : [])]);
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  if (faceup) s = runnerInstall(s, RIG);
  if (s.cards[RIG]?.zone !== "runner:installed") {
    throw new Error(`${RIG} was not installed`);
  }
  if (s.cards[RIG]?.faceup !== faceup) {
    throw new Error(`${RIG} is not ${faceup ? "faceup" : "facedown"}`);
  }
  // The Runner's second turn: enough credits for every event here.
  return toRunnerAction(endTurn(s));
}

function listed(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "play_event" && a.cardId === cardId,
  );
}

/**
 * Answer each open choice with the option naming `rig-x`, else the first,
 * until the additional cost is paid (`rig-x` is in the heap): Scavenge
 * then asks which program to install, which is not what this file is about.
 */
function answer(s: GameState): { s: GameState; offered: string[] } {
  const offered: string[] = [];
  for (
    let i = 0;
    i < 10 && s.pendingChoice && s.cards[RIG]?.zone !== "runner:heap";
    i++
  ) {
    const options =
      engineIdView(s, s.pendingChoice.chooser).pendingChoice?.options ?? [];
    offered.push(...options.map((o) => o.id));
    const option = options.find((o) => o.id.includes(RIG)) ?? options[0];
    if (!option) break;
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return { s, offered };
}

/** Play the event when the engine allows it, answering its choices; else leave the game as it is. */
function tryPlay(s: GameState, cardId: string): GameState {
  const action = { type: "play_event", cardId } as const;
  if (!applyAction(s, action).ok) return s;
  return answer(act(s, action)).s;
}

describe.each(EVENTS)(
  "$event: a facedown card cannot pay the additional cost to $what (CR 8.1.4a, 1.16.10b)",
  ({ event, target, what, credits }) => {
    const card = `${event}-1`;

    it(`control: with ${target} installed faceup, ${event} may be played, and playing it trashes ${target} (CR 1.16.10)`, () => {
      const s = build(event, target, true);
      expect(listed(s, card), `${event} listed`).toBe(true);
      const before = snapshot(s);
      const after = answer(act(s, { type: "play_event", cardId: card })).s;
      expectStateDelta(before, after, {
        [`cards.${RIG}.zone`]: { from: "runner:installed", to: "runner:heap" },
        ...(credits !== 0 ? { "runner.credits": credits } : {}),
      });
    });

    it(`with only facedown cards installed (${target} underneath one), ${event} cannot be played: no installed card can be trashed to ${what} (CR 8.1.4a, 1.16.10b)`, () => {
      const s = build(event, target, false);
      expect(
        applyAction(s, { type: "play_event", cardId: card }).ok,
        `${event} played`,
      ).toBe(false);
    });

    it(`with only facedown cards installed, trying to play ${event} leaves ${target} installed facedown and the Runner's credits as they were (CR 8.1.4a, 1.16.10b)`, () => {
      const s = build(event, target, false);
      const after = tryPlay(s, card);
      expect(after.cards[RIG]?.zone).toBe("runner:installed");
      expect(after.cards[RIG]?.faceup).toBe(false);
      expect(after.runner.credits).toBe(s.runner.credits);
    });

    it(`control: before ${event} is tried, the Corp and a spectator see the same game whether the facedown card is ${target} or Sure Gamble (CR 10.2.2a)`, () => {
      const real = build(event, target, false);
      const other = build(event, "sure-gamble", false);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(getPublicView(other, viewer), viewer).toEqual(
          getPublicView(real, viewer),
        );
      }
    });

    it(`after the Runner tries to play ${event}, the Corp and a spectator see the same game whether the facedown card is ${target} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const real = tryPlay(build(event, target, false), card);
      const other = tryPlay(build(event, "sure-gamble", false), card);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(getPublicView(other, viewer), viewer).toEqual(
          getPublicView(real, viewer),
        );
      }
    });
  },
);

/**
 * Isolation, Sell Out and Spec Work also carry a play condition ("trash 1
 * installed resource/program" needs one to be there). With only facedown
 * cards installed there is none (CR 8.1.4a), so the engine must not list
 * the event as a move it then refuses (CR 1.16.10b).
 */
describe.each(
  EVENTS.filter((e) =>
    ["isolation", "sell-out", "spec-work"].includes(e.event),
  ),
)(
  "$event: not listed as playable when only a facedown card could pay its additional cost (CR 8.1.4a, 1.16.10b)",
  ({ event, target }) => {
    it(`with only facedown cards installed (${target} underneath one), legalActions does not list ${event} (CR 8.1.4a, 1.16.10b)`, () => {
      const s = build(event, target, false);
      expect(listed(s, `${event}-1`), `${event} listed`).toBe(false);
    });

    it(`with only facedown cards installed (${target} underneath one), playing ${event} is refused by its play condition, which finds no installed ${event === "spec-work" ? "program" : "resource"} (CR 8.1.4a)`, () => {
      const s = build(event, target, false);
      const kind = event === "spec-work" ? "program" : "resource";
      const result = applyAction(s, {
        type: "play_event",
        cardId: `${event}-1`,
      });
      expect(result.ok, `${event} played`).toBe(false);
      expect(result.ok ? "" : result.error).toBe(
        `Play requires an installed ${kind}.`,
      );
    });
  },
);
