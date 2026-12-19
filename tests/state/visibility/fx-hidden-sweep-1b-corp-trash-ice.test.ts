/**
 * Ice subroutines that trash an installed Runner card of a given card type
 * or subtype never take a facedown installed Runner card on that basis,
 * whatever card is underneath (fx-hidden-sweep-1b, group A).
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card is not a
 *   program, a piece of hardware or a resource, and is not an icebreaker,
 *   a virus, a console or virtual.
 * - CR 8.1.4b: "Facedown installed Runner cards are distinct. The origin of
 *   each such card ... is open information."
 * - CR 10.2.2a: hidden information includes "facedown cards in play". So
 *   what the Corp and a spectator see during the encounter is the same
 *   whatever card is facedown (CR 1.21.1).
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown." It puts the card facedown here. Apex also
 *   reads "You cannot install non-virtual resources.", so the faceup
 *   resource in a control is Crypt (virtual).
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). The
 * Corp installs the ice protecting HQ on turn 1; Apex installs
 * `hidden-card` facedown at the start of the Runner's turn (or, in a
 * control, the Runner installs it faceup); the Runner runs HQ, the Corp
 * rezzes the ice on approach, no subroutine is broken, and the run is
 * walked to its end. A comparison builds two games that differ only in the
 * definition of `hidden-card` (a card that would match faceup, and Sure
 * Gamble, an event). The Corp's credits to rez the ice are set directly:
 * how it got them is not what this file is about.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  runnerInstall,
  score,
  startRun,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
} from "../../rulings/rulings-helpers.js";

const APEX = "apex-invasive-predator";
const HIDDEN = "hidden-card";

/** Take a credit with each click the active player has left. */
function spendClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/** From the Corp's action, play on to Apex's question as the Runner's turn begins. */
function toApex(s: GameState): GameState {
  s = drive(spendClicks(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  return s;
}

/** Answer Apex: install `hidden-card` facedown, or decline and install it faceup. */
function installHidden(s: GameState, faceup: boolean): GameState {
  if (faceup) {
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = runnerInstall(s, HIDDEN);
  } else {
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = act(s, { type: "choose_option", optionId: `apex-fd:${HIDDEN}` });
  }
  if (
    s.cards[HIDDEN]?.zone !== "runner:installed" ||
    s.cards[HIDDEN]?.faceup !== faceup
  ) {
    throw new Error(`${HIDDEN} was not installed ${faceup ? "up" : "down"}`);
  }
  return s;
}

/** What a walk saw. */
interface Walk {
  s: GameState;
  /** Every option and card id offered to the player choosing, at every step. */
  offered: string[];
  /** The Corp's and a spectator's view at every step. */
  views: { corp: PublicView[]; spectator: PublicView[] };
}

/** Card-pick actions a player may take outside a `pendingChoice`. */
const PICKS: ReadonlySet<Action["type"]> = new Set(["choose_trash_program"]);

const PASSIVE: readonly Action["type"][] = [
  "continue_run",
  "access_card",
  "finish_access",
  "finish_breach",
  "pass_window",
];

/**
 * Walk the run in progress to the Runner's next action. At each step
 * record the Corp's and a spectator's view; at each choice record the
 * options in the chooser's own view and take the first one naming a part
 * of `answers` (in that order), else the first option. No subroutine is
 * broken.
 */
function walk(s: GameState, answers: readonly string[]): Walk {
  const offered: string[] = [];
  const views: Walk["views"] = { corp: [], spectator: [] };
  for (let i = 0; i < 150; i++) {
    s = answerBreachOnly(s);
    views.corp.push(getPublicView(s, "corp"));
    views.spectator.push(getPublicView(s, "spectator"));
    if (s.done) return { s, offered, views };
    const choice = s.pendingChoice;
    if (choice) {
      const ids = (
        engineIdView(s, choice.chooser).pendingChoice?.options ?? []
      ).map((o) => o.id);
      offered.push(...ids);
      const id =
        answers.map((a) => ids.find((o) => o.includes(a))).find(Boolean) ??
        ids[0];
      if (!id) throw new Error(`a choice with no option at ${s.timingKey}`);
      s = must(s, { type: "choose_option", optionId: id });
      continue;
    }
    if (!s.run && s.timingKey === "runner.takeAction") {
      return { s, offered, views };
    }
    const legal = legalActions(s);
    const picks = legal.filter((a) => PICKS.has(a.type));
    if (picks.length > 0) {
      const ids = picks.map((a) => ("cardId" in a ? a.cardId : a.type));
      offered.push(...ids);
      const at = ids.findIndex((id) => answers.some((a) => id.includes(a)));
      s = must(s, picks[Math.max(at, 0)]!);
      continue;
    }
    const next = PASSIVE.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    s = must(s, next);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

const offeredHidden = (w: Walk) =>
  w.offered.filter((id) => id.includes(HIDDEN));

/**
 * Turn 1: the Corp installs `ice` protecting HQ; `hidden-card` (`hidden`)
 * is installed facedown by Apex, or faceup. With `mayflyBreaks`, the Runner
 * also installs Mayfly and, in the encounter, raises its strength to the
 * ice's and breaks the subroutines at those indexes (Mayfly: "Interface →
 * 1[credit]: Break 1 subroutine. ... 1[credit]: +1 strength."). The Runner
 * runs HQ, the Corp rezzes the ice on approach, and the run is walked to
 * its end.
 */
function encounter(
  ice: string,
  hidden: string,
  faceup: boolean,
  answers: readonly string[],
  mayflyBreaks: readonly number[] = [],
): Walk {
  const mayfly = mayflyBreaks.length > 0;
  let s = newGame({
    hq: [ice],
    // Sure Gamble in the grip as well, so 1 core damage does not flatline the Runner.
    grip: mayfly ? ["sure-gamble", "mayfly"] : ["sure-gamble"],
    runnerIdentity: APEX,
  });
  putCard(s, hidden, "runner:grip", { id: HIDDEN });
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = installHidden(toApex(s), faceup);
  if (mayfly) s = runnerInstall(s, "mayfly-1");
  // Set directly: the Corp's credits to rez the ice (CR 8.1).
  s.corp.credits = 10;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  if (mayfly) {
    // Mayfly has strength 1 and the ice (Sadaka) strength 3: +1 twice.
    for (let i = 0; i < 2; i++) {
      s = must(s, {
        type: "use_paid_ability",
        cardId: "mayfly-1",
        abilityId: "mayfly-pump",
      });
    }
    for (const subIndex of mayflyBreaks) {
      s = must(s, {
        type: "break_subroutine",
        breakerId: "mayfly-1",
        subIndex,
      });
    }
  }
  return walk(s, answers);
}

/** Each ice subroutine tested, and the card it should take faceup. */
interface Case {
  ice: string;
  name: string;
  /** The subroutine's printed text. */
  sub: string;
  /** The facedown card that would match if it were faceup. */
  match: string;
  answers: readonly string[];
  /** Subroutines Mayfly breaks first (see `encounter`). */
  mayflyBreaks?: readonly number[];
  /** Where the faceup card ends, in the control: the heap, unless a later subroutine moves it on. */
  to?: "removed-from-game";
}

const CASES: readonly Case[] = [
  {
    ice: "hammer",
    name: "Hammer",
    sub: '"[subroutine] Trash 1 installed resource or piece of hardware."',
    match: "akamatsu-mem-chip",
    answers: [HIDDEN],
  },
  {
    ice: "hammer",
    name: "Hammer",
    sub: '"[subroutine] Trash 1 installed program that is not a decoder, fracter, or killer." Datasucker is a virus program.',
    match: "datasucker",
    answers: [HIDDEN],
  },
  {
    ice: "holmegaard",
    name: "Holmegaard",
    sub: '"[subroutine] Trash 1 installed icebreaker." Corroder is an icebreaker.',
    match: "corroder",
    answers: [HIDDEN],
  },
  {
    ice: "macrophage",
    name: "Macrophage",
    sub: '"[subroutine] Trace[3]. If successful, trash 1 virus." then "[subroutine] Trace[2]. If successful, remove a virus in the heap from the game." Apex has 0 link. Datasucker is a virus program.',
    to: "removed-from-game",
    match: "datasucker",
    answers: [HIDDEN],
  },
  {
    ice: "sadaka",
    name: "Sadaka",
    sub: '"[subroutine] You may trash 1 card in HQ. If you do, trash 1 resource. Trash Sadaka." The Corp trashes a card in HQ. Crypt is a resource.',
    match: "crypt",
    // Mayfly breaks the first subroutine; at the second the Corp trashes
    // its starting asset from HQ.
    answers: [HIDDEN, "corp-asset-1"],
    mayflyBreaks: [0],
  },
];

describe.each(CASES)(
  "$name never trashes a facedown installed Runner card, which has no card type or subtype (CR 8.1.4a, 10.2.2a)",
  (c) => {
    it(`control: with ${c.match} installed faceup, ${c.name} trashes it (${c.name}: ${c.sub})`, () => {
      const w = encounter(c.ice, c.match, true, c.answers, c.mayflyBreaks);
      expect(w.s.cards[HIDDEN]?.zone).toBe(c.to ?? "runner:heap");
    });

    it(`with ${c.match} installed facedown, ${c.name} never offers it and it stays installed facedown (CR 8.1.4a; ${c.sub})`, () => {
      const w = encounter(c.ice, c.match, false, c.answers, c.mayflyBreaks);
      expect(offeredHidden(w), "options naming the facedown card").toEqual([]);
      expect(w.s.cards[HIDDEN]?.zone).toBe("runner:installed");
      expect(w.s.cards[HIDDEN]?.faceup).toBe(false);
    });

    it(`the Corp and a spectator see every step of the ${c.name} encounter the same whether the facedown card is ${c.match} or Sure Gamble (CR 8.1.4a, 10.2.2a; ${c.sub})`, () => {
      const matching = encounter(
        c.ice,
        c.match,
        false,
        c.answers,
        c.mayflyBreaks,
      );
      const event = encounter(
        c.ice,
        "sure-gamble",
        false,
        c.answers,
        c.mayflyBreaks,
      );
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          event.views[viewer],
          `${viewer}: facedown Sure Gamble vs facedown ${c.match}`,
        ).toEqual(matching.views[viewer]);
      }
    });
  },
);

describe("Enforcer 1.0 never trashes a facedown installed Runner card, which has no subtype (CR 8.1.4a, 10.2.2a)", () => {
  const ENFORCER = "enforcer-1-0-1";
  const AGENDA = "hostile-takeover-1";

  /**
   * Turn 1: the Corp installs Enforcer 1.0 protecting HQ and Hostile
   * Takeover in a new remote, and advances it; `hidden-card` is installed
   * facedown by Apex, or faceup. Turn 2: the Corp advances and scores
   * Hostile Takeover; the Runner runs HQ and the Corp rezzes Enforcer 1.0,
   * forfeiting Hostile Takeover ("As an additional cost to rez this ice,
   * forfeit 1 agenda."), and the run is walked to its end.
   */
  function enforce(hidden: string, faceup: boolean): Walk {
    let s = newGame({
      hq: ["enforcer-1-0", "hostile-takeover"],
      grip: ["sure-gamble", "sure-gamble"],
      runnerIdentity: APEX,
    });
    putCard(s, hidden, "runner:grip", { id: HIDDEN });
    s = corpInstall(s, ENFORCER, { ice: "hq" });
    s = corpInstall(s, AGENDA, "new");
    s = advance(s, AGENDA);
    s = installHidden(toApex(s), faceup);
    s = drive(spendClicks(s), atCorpAction);
    s = score(advance(s, AGENDA), AGENDA);
    // The Corp's identity offers a card from Archives on the score; the Corp declines.
    if (s.pendingChoice?.sourceId === s.corp.identityId) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    s = toApex(s);
    s = act(s, { type: "choose_option", optionId: "decline" });
    // Set directly: the Corp's credits to rez the ice (CR 8.1).
    s.corp.credits = 10;
    s = startRun(s, "hq", "approach_ice", 0);
    // The Runner passes priority first; then the Corp rezzes (CR 6.9.2b).
    const rezEnforcer = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "rez_ice" && a.cardId === ENFORCER,
      );
    for (let i = 0; i < 4 && !rezEnforcer(s); i++) {
      s = must(s, { type: "pass_window" });
    }
    const rezAction = rezEnforcer(s);
    if (!rezAction)
      throw new Error(`Enforcer may not be rezzed at ${s.timingKey}`);
    s = must(s, rezAction);
    if (!s.cards[ENFORCER]?.rezzed || s.corp.scoreArea.includes(AGENDA)) {
      throw new Error("Enforcer was not rezzed by forfeiting Hostile Takeover");
    }
    return walk(s, [HIDDEN]);
  }

  const SUBS = [
    {
      match: "desperado",
      sub: '"[subroutine] Trash 1 installed console." Desperado is a console.',
    },
    {
      match: "crypt",
      sub: '"[subroutine] Trash all installed virtual resources." Crypt is a virtual resource.',
    },
  ] as const;

  describe.each(SUBS)("$match", ({ match, sub }) => {
    it(`control: with ${match} installed faceup, Enforcer 1.0 trashes it (Enforcer 1.0: ${sub})`, () => {
      expect(enforce(match, true).s.cards[HIDDEN]?.zone).toBe("runner:heap");
    });

    it(`with ${match} installed facedown, Enforcer 1.0 never offers it and it stays installed facedown (CR 8.1.4a; ${sub})`, () => {
      const w = enforce(match, false);
      expect(offeredHidden(w), "options naming the facedown card").toEqual([]);
      expect(w.s.cards[HIDDEN]?.zone).toBe("runner:installed");
      expect(w.s.cards[HIDDEN]?.faceup).toBe(false);
    });

    it(`the Corp and a spectator see every step of the encounter the same whether the facedown card is ${match} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const matching = enforce(match, false);
      const event = enforce("sure-gamble", false);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          event.views[viewer],
          `${viewer}: facedown Sure Gamble vs facedown ${match}`,
        ).toEqual(matching.views[viewer]);
      }
    });
  });
});
