/**
 * A facedown installed Runner card is not an icebreaker, so an ability that
 * hosts a card on "an installed icebreaker" (or "a non-AI icebreaker")
 * never offers it, never hosts on it, and the Corp and a spectator see the
 * same thing whatever card is facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card has no card
 *   type and no subtype, so it is not an icebreaker, AI or not.
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - CR 1.13.6c: "If a card has an ability stipulating that it can only be
 *   installed hosted onto another card, then during the installation
 *   process a player that wishes to install that card must choose a valid
 *   destination matching the description provided. If no such destination
 *   exists before the installation process begins, the card cannot be
 *   installed."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown."
 * - Gebrselassie: "[click]: Host this hardware on an installed non-AI
 *   icebreaker."
 * - Adjusted Matrix: "Install only on an icebreaker."
 * - Dedicated Processor: "Install Dedicated Processor on a non-AI
 *   icebreaker."
 * - The Personal Touch: "Install The Personal Touch only on an icebreaker."
 * - GAMEDRAGON Pro: "When you install this hardware and when your turn
 *   begins, you may host this hardware on an installed non-AI icebreaker."
 * - Corroder: "runner program · icebreaker, fracter": a non-AI icebreaker.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with Apex as the
 * Runner's identity; Apex's own turn-begin ability installs the facedown
 * card. The Runner's credits are set directly before the mod is installed:
 * how they got them is not what this file is about.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, newGame, toRunnerAction } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";

const APEX = "apex-invasive-predator";
/** The card under the mod: installed facedown by Apex, or faceup in a control. */
const UNDER = "rig-under";

/** Take a credit with each click the active player has left. */
function spendClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/**
 * Turn 1, the Runner's action: `underDef` installed facedown by Apex (or
 * faceup by the install action when `faceup`), `modDef` in the grip, and
 * 10 credits in the Runner's pool, at the Runner's next action.
 */
function build(modDef: string, underDef: string, faceup: boolean): GameState {
  let s = newGame({ grip: [modDef], runnerIdentity: APEX });
  putCard(s, underDef, "runner:grip", { id: UNDER });
  setZone(s, "runner:grip", [`${modDef}-1`, UNDER]);
  s = drive(spendClicks(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  if (faceup) {
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = act(s, {
      type: "basic_install",
      cardId: UNDER,
      destination: { kind: "installed" },
    });
  } else {
    s = act(s, { type: "choose_option", optionId: "accept" });
    const option = engineIdView(s, "runner").pendingChoice?.options.find((o) =>
      o.id.includes(UNDER),
    );
    if (!option) throw new Error(`Apex does not offer ${UNDER}`);
    s = act(s, { type: "choose_option", optionId: option.id });
    if (s.cards[UNDER]?.zone !== "runner:installed" || s.cards[UNDER]?.faceup) {
      throw new Error(`${UNDER} was not installed facedown`);
    }
  }
  if (s.pendingChoice) throw new Error(`a choice is open at ${s.timingKey}`);
  // Set directly: the Runner's credits to pay for the mod are not what this
  // file is about.
  s.runner.credits = 10;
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
 * chooser's own view and the Corp's and a spectator's views, then take the
 * option naming `UNDER`, else "accept", else the first. The views after the
 * last choice are recorded too.
 */
function walk(s: GameState): Walk {
  const offered: string[] = [];
  const views: Walk["views"] = [];
  const record = (x: GameState) => {
    for (const viewer of ["corp", "spectator"] as const) {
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

/** The Runner's listed installs of `cardId`. */
function installsOf(s: GameState, cardId: string) {
  return legalActions(s).filter(
    (a): a is Extract<Action, { type: "basic_install" }> =>
      a.type === "basic_install" && a.cardId === cardId,
  );
}

/** The listed paid abilities of `cardId` that host it. */
function hostAbilitiesOf(s: GameState, cardId: string) {
  return legalActions(s).filter(
    (a): a is Extract<Action, { type: "use_paid_ability" }> =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId.includes("host"),
  );
}

/** Each mod, and how the Runner tries to host it once the card under it is installed. */
interface Mod {
  defId: string;
  /** Install the mod and try to host it: the state after, with any choice still open. */
  host: (s: GameState) => GameState;
}

/**
 * Install a mod that may be installed only on an icebreaker: the listed
 * install onto `UNDER` if there is one, else the first listed install, else
 * nothing.
 */
function installOnly(s: GameState, cardId: string): GameState {
  const listed = installsOf(s, cardId);
  const action =
    listed.find(
      (a) =>
        a.destination.kind === "host_card" && a.destination.hostId === UNDER,
    ) ?? listed[0];
  return action ? act(s, action) : s;
}

/** Install a mod in the rig, then use its click ability to host it, if listed. */
function installThenUse(s: GameState, cardId: string): GameState {
  s = act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "installed" },
  });
  s = toRunnerAction(s);
  const ability = hostAbilitiesOf(s, cardId)[0];
  return ability ? act(s, ability) : s;
}

/** Install a mod in the rig; its "when you install" ability asks the rest. */
function installInRig(s: GameState, cardId: string): GameState {
  return act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "installed" },
  });
}

const MODS: readonly Mod[] = [
  {
    defId: "gebrselassie",
    host: (s) => installThenUse(s, "gebrselassie-1"),
  },
  {
    defId: "adjusted-matrix",
    host: (s) => installOnly(s, "adjusted-matrix-1"),
  },
  {
    defId: "dedicated-processor",
    host: (s) => installOnly(s, "dedicated-processor-1"),
  },
  {
    defId: "the-personal-touch",
    host: (s) => installOnly(s, "the-personal-touch-1"),
  },
  {
    defId: "gamedragon-pro",
    host: (s) => installInRig(s, "gamedragon-pro-1"),
  },
];

describe.each(MODS)(
  "$defId: a facedown card is not an icebreaker, so the mod is never hosted on it (CR 8.1.4a, 10.2.2a)",
  ({ defId, host }) => {
    const MOD = `${defId}-1`;

    it(`control: with Corroder installed faceup, ${defId} is hosted on Corroder (CR 1.13.6c)`, () => {
      const { s } = walk(host(build(defId, "corroder", true)));
      expect(s.cards[MOD]?.hostId).toBe(UNDER);
    });

    it(`with Corroder installed facedown, ${defId} is never offered the facedown card and is not hosted on it (CR 8.1.4a, 1.15.2b)`, () => {
      const w = walk(host(build(defId, "corroder", false)));
      expect(
        w.offered.filter((id) => id.includes(UNDER)),
        "options naming the facedown card",
      ).toEqual([]);
      expect(w.s.cards[MOD]?.hostId, "the mod's host").not.toBe(UNDER);
      expect(w.s.cards[UNDER]?.faceup).toBe(false);
    });

    it(`the Corp and a spectator see the same thing whether the facedown card under ${defId}'s reach is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a, 10.2.2b)`, () => {
      const breaker = walk(host(build(defId, "corroder", false)));
      const event = walk(host(build(defId, "sure-gamble", false)));
      expect(
        event.views.map((v) => v.viewer),
        "the seats and choices recorded",
      ).toEqual(breaker.views.map((v) => v.viewer));
      event.views.forEach(({ viewer, view }, i) => {
        expect(
          view,
          `${viewer} view ${i}: facedown Sure Gamble vs facedown Corroder`,
        ).toEqual(breaker.views[i]?.view);
      });
    });
  },
);

describe.each(["adjusted-matrix", "dedicated-processor", "the-personal-touch"])(
  "%s may be installed only on an icebreaker, and a facedown card is not one (CR 1.13.6c, 8.1.4a)",
  (defId) => {
    const MOD = `${defId}-1`;

    it(`control: with Corroder installed faceup, installing ${defId} onto Corroder is legal`, () => {
      const s = build(defId, "corroder", true);
      expect(installsOf(s, MOD).length).toBeGreaterThan(0);
    });

    it(`with only a facedown Corroder installed, no install of ${defId} is legal (CR 1.13.6c, 8.1.4a)`, () => {
      const s = build(defId, "corroder", false);
      expect(installsOf(s, MOD), "listed installs").toEqual([]);
      const onto = applyAction(s, {
        type: "basic_install",
        cardId: MOD,
        destination: { kind: "host_card", hostId: UNDER },
      });
      expect(onto.ok, "install hosted on the facedown card").toBe(false);
    });
  },
);
