/**
 * Corp agendas and assets that trash an installed Runner card of a given
 * card type, subtype or install cost never take a facedown installed Runner
 * card on that basis, whatever card is underneath (fx-hidden-sweep-1b,
 * group A).
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card is not a
 *   program or a resource, is not a connection, and has no install cost,
 *   so it is never "a card with a printed install cost equal to or less
 *   than" a number.
 * - CR 8.1.4b: "Facedown installed Runner cards are distinct. The origin of
 *   each such card ... is open information."
 * - CR 10.2.2a: hidden information includes "facedown cards in play". So
 *   what the Corp and a spectator see is the same whatever card is
 *   facedown (CR 1.21.1).
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown." Apex also reads "You cannot install
 *   non-virtual resources.", so a faceup resource under Apex is Crypt
 *   (virtual).
 * - Hunting Grounds: "[trash]: Install the top 3 cards of your stack
 *   facedown." It puts a connection (Kati Jones) facedown under the
 *   default identity, which may also install Kati Jones faceup in the
 *   control.
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). A
 * comparison builds two games that differ only in the definition of
 * `hidden-card` (a card that would match faceup, and Sure Gamble, an
 * event). Where noted, a number in a player's pool is set directly: how it
 * got there is not what this file is about.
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
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive, must } from "../../rulings/rulings-helpers.js";

const APEX = "apex-invasive-predator";
const HIDDEN = "hidden-card";

/** Take a credit with each click the active player has left. */
function spendClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/**
 * From the Corp's action, play on to the Runner's turn: Apex installs
 * `hidden-card` facedown, or the Runner declines and installs it faceup.
 */
function apexTurn(s: GameState, faceup: boolean): GameState {
  s = drive(spendClicks(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  if (faceup) {
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = runnerInstall(s, HIDDEN);
  } else {
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = act(s, { type: "choose_option", optionId: `apex-fd:${HIDDEN}` });
  }
  return checkInstalled(s, faceup);
}

/**
 * Under the default identity, from the Runner's action: the Runner installs
 * Hunting Grounds and uses it, putting `hidden-card` (on top of the stack)
 * and the next 2 cards facedown, or installs `hidden-card` faceup from the
 * grip.
 */
function huntingGroundsTurn(s: GameState, faceup: boolean): GameState {
  if (faceup) return checkInstalled(runnerInstall(s, HIDDEN), true);
  s = runnerInstall(s, "hunting-grounds-1");
  s = act(s, {
    type: "use_paid_ability",
    cardId: "hunting-grounds-1",
    abilityId: "hunting-grounds-install",
  });
  return checkInstalled(s, false);
}

/** Put `hidden-card` where the turn above installs it from. */
function dealHidden(
  s: GameState,
  hidden: string,
  faceup: boolean,
  route: "apex" | "hunting-grounds",
): void {
  if (route === "hunting-grounds" && !faceup) {
    putCard(s, hidden, "runner:stack", { id: HIDDEN, index: 0 });
  } else {
    putCard(s, hidden, "runner:grip", { id: HIDDEN });
  }
}

function checkInstalled(s: GameState, faceup: boolean): GameState {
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
 * Walk the game from `s` to the active player's next action, or the
 * discard step of their turn when no click is left. At each step
 * record the Corp's and a spectator's view; at each choice record the
 * options in the chooser's own view and take the first one naming a part
 * of `answers` (in that order), else the first option.
 */
function walk(s: GameState, answers: readonly string[]): Walk {
  const side = s.activeSide;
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
    // The next action, or the end of the turn when no click is left.
    if (
      !s.run &&
      (s.timingKey === `${side}.takeAction` ||
        s.timingKey === `${side}.discard`)
    ) {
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

/** Each card and how its game is played. */
interface Case {
  name: string;
  /** Printed text the test reads. */
  text: string;
  /** The facedown card that would match if it were faceup. */
  match: string;
  /** Play the game for `hidden`, faceup or not, and walk the card's ability. */
  play: (hidden: string, faceup: boolean) => Walk;
}

/**
 * Turn 1: the Corp installs `agenda` in a new remote and advances it twice;
 * the Runner's turn (`runnerTurn`) installs `hidden-card`. Turn 2: the Corp
 * advances it twice more and scores it (advancement requirement 4), and
 * the "when scored" ability is walked.
 */
function scoreAgenda(
  agenda: string,
  route: "apex" | "hunting-grounds",
  hidden: string,
  faceup: boolean,
  answers: readonly string[],
): Walk {
  let s = newGame({
    hq: [agenda],
    grip: route === "apex" ? [] : ["hunting-grounds"],
    runnerIdentity: route === "apex" ? APEX : undefined,
  });
  dealHidden(s, hidden, faceup, route);
  const id = `${agenda}-1`;
  s = corpInstall(s, id, "new");
  s = advance(advance(s, id), id);
  s =
    route === "apex"
      ? apexTurn(s, faceup)
      : huntingGroundsTurn(toRunnerAction(endTurn(s)), faceup);
  s = toCorpAction(endTurn(s));
  s = advance(advance(s, id), id);
  return walk(score(s, id), answers);
}

const CASES: readonly Case[] = [
  {
    name: "Paper Trail",
    text: '"When you score Paper Trail, Trace[6]. If successful, trash all connection and job resources." Kati Jones is a connection resource.',
    match: "kati-jones",
    play: (hidden, faceup) =>
      scoreAgenda("paper-trail", "hunting-grounds", hidden, faceup, [HIDDEN]),
  },
  {
    name: "Character Assassination",
    text: '"When you score Character Assassination, trash 1 resource (cannot be prevented)." Crypt is a resource.',
    match: "crypt",
    play: (hidden, faceup) =>
      scoreAgenda("character-assassination", "apex", hidden, faceup, [HIDDEN]),
  },
  {
    name: "Kimberlite Field",
    text: '"When you score this agenda, you may trash 1 of your rezzed cards. If you do, trash 1 installed Runner card with a printed install cost equal to or less than the printed rez cost of the Corp card you trashed." The Corp trashes PAD Campaign (rez cost 2); Corroder costs 2.',
    match: "corroder",
    play: (hidden, faceup) => {
      let s = newGame({
        hq: ["kimberlite-field", "pad-campaign"],
        runnerIdentity: APEX,
      });
      putCard(s, hidden, "runner:grip", { id: HIDDEN });
      const kf = "kimberlite-field-1";
      s = corpInstall(s, kf, "new");
      s = advance(advance(s, kf), kf);
      s = toCorpAction(endTurn(apexTurn(s, faceup)));
      // Set directly: the Corp's credits to rez PAD Campaign and advance;
      // how it got them is not what this test is about.
      s.corp.credits = 10;
      s = corpInstall(s, "pad-campaign-1", "new");
      s = rez(s, "pad-campaign-1");
      s = advance(advance(s, kf), kf);
      return walk(score(s, kf), ["pad-campaign", HIDDEN, "accept"]);
    },
  },
  {
    name: "Contract Killer",
    text: '"If there are at least 2 advancement tokens on Contract Killer, it gains: \\"[click], [trash]: Trash a connection or do 2 meat damage.\\"" The Corp chooses to trash a connection. Kati Jones is a connection.',
    match: "kati-jones",
    play: (hidden, faceup) => {
      // Two Sure Gamble in the grip so 2 meat damage does not flatline the Runner.
      let s = newGame({
        hq: ["contract-killer"],
        grip: ["hunting-grounds", "sure-gamble", "sure-gamble"],
      });
      dealHidden(s, hidden, faceup, "hunting-grounds");
      const ck = "contract-killer-1";
      s = corpInstall(s, ck, "new");
      s = advance(advance(s, ck), ck);
      s = rez(s, ck);
      s = huntingGroundsTurn(toRunnerAction(endTurn(s)), faceup);
      s = toCorpAction(endTurn(s));
      s = act(s, {
        type: "use_paid_ability",
        cardId: ck,
        abilityId: "contract-killer-fire",
      });
      return walk(s, [HIDDEN, "connection"]);
    },
  },
  {
    name: "Aggressive Secretary",
    text: '"Aggressive Secretary can be advanced. If you pay 2[credit] when the Runner accesses Aggressive Secretary, trash 1 program for each advancement token on Aggressive Secretary." It has 2 advancement tokens and the Corp pays; Corroder is a program.',
    match: "corroder",
    play: (hidden, faceup) => {
      let s = newGame({ hq: ["aggressive-secretary"], runnerIdentity: APEX });
      putCard(s, hidden, "runner:grip", { id: HIDDEN });
      const as = "aggressive-secretary-1";
      s = corpInstall(s, as, "new");
      s = advance(advance(s, as), as);
      s = apexTurn(s, faceup);
      s = startRun(s, serverOf(s, as), "initiation", null);
      return walk(s, [HIDDEN, "accept", "pay"]);
    },
  },
];

describe.each(CASES)(
  "$name never trashes a facedown installed Runner card, which has no card type, subtype or cost (CR 8.1.4a, 10.2.2a)",
  (c) => {
    it(`control: with ${c.match} installed faceup, ${c.name} trashes it (${c.name}: ${c.text})`, () => {
      expect(c.play(c.match, true).s.cards[HIDDEN]?.zone).toBe("runner:heap");
    });

    it(`with ${c.match} installed facedown, ${c.name} never offers it and it stays installed facedown (CR 8.1.4a)`, () => {
      const w = c.play(c.match, false);
      expect(offeredHidden(w), "options naming the facedown card").toEqual([]);
      expect(w.s.cards[HIDDEN]?.zone).toBe("runner:installed");
      expect(w.s.cards[HIDDEN]?.faceup).toBe(false);
    });

    it(`the Corp and a spectator see every step of ${c.name} the same whether the facedown card is ${c.match} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const matching = c.play(c.match, false);
      const event = c.play("sure-gamble", false);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          event.views[viewer],
          `${viewer}: facedown Sure Gamble vs facedown ${c.match}`,
        ).toEqual(matching.views[viewer]);
      }
    });
  },
);
