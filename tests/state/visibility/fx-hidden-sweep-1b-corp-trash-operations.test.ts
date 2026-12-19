/**
 * Corp operations that trash, or remove from the game, an installed Runner
 * card of a given card type, subtype or install cost never take a facedown
 * installed Runner card on that basis, whatever card is underneath
 * (fx-hidden-sweep-1b, group A).
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card is not a
 *   program, a piece of hardware or a resource, has no subtype, and has no
 *   install cost, so it is never "an installed program", "a chip", or "a
 *   card with an install cost equal to or less than" a number.
 * - CR 8.1.4b: "Facedown installed Runner cards are distinct. The origin of
 *   each such card ... is open information."
 * - CR 10.2.2a: hidden information includes "facedown cards in play". So
 *   what the Corp and a spectator see (their views, each prompt and its
 *   options) is the same whatever card is facedown (CR 1.21.1: "Facedown
 *   cards are oriented so that the face containing the card's information
 *   is not visible.").
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown." It puts the card facedown here. Apex also
 *   reads "You cannot install non-virtual resources.", so the faceup
 *   resource in a control is Crypt (virtual).
 *
 * Printed text of each operation, quoted where it is tested.
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). Turn 1:
 * the Corp takes what its card needs (an agenda or asset installed), then
 * the Runner's turn begins and Apex installs `hidden-card` facedown (or, in
 * a control, the Runner installs it faceup); the Runner takes the run the
 * operation's play condition needs. Turn 2: the Corp plays the operation
 * and the game is walked to the Corp's next action. A comparison builds two
 * games that differ only in the definition of `hidden-card` (a card that
 * would match faceup, and Sure Gamble, an event). Where noted, a number in
 * a player's pool is set directly: how it got there is not what this file
 * is about.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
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

interface Build {
  /** Cards dealt into HQ (the operation and anything else the Corp needs). */
  hq: readonly string[];
  /** The definition of `hidden-card`. */
  hidden: string;
  /** Install `hidden-card` faceup with the install action instead of facedown by Apex. */
  faceup?: boolean;
  /** The Corp's turn 1, from its first action. */
  corpTurn?: (s: GameState) => GameState;
  /** The Runner's turn 1, after `hidden-card` is installed. */
  runnerTurn?: (s: GameState) => GameState;
}

/**
 * Turn 1 as `build` says, then on to the Corp's first action of turn 2.
 */
function build(b: Build): GameState {
  let s = newGame({ hq: b.hq, runnerIdentity: APEX });
  putCard(s, b.hidden, "runner:grip", { id: HIDDEN });
  if (b.corpTurn) s = b.corpTurn(s);
  s = drive(spendClicks(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  if (b.faceup) {
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = runnerInstall(s, HIDDEN);
    if (!s.cards[HIDDEN]?.faceup) throw new Error("not installed faceup");
  } else {
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = act(s, { type: "choose_option", optionId: `apex-fd:${HIDDEN}` });
    if (s.cards[HIDDEN]?.faceup !== false) {
      throw new Error("not installed facedown");
    }
  }
  if (s.cards[HIDDEN]?.zone !== "runner:installed") {
    throw new Error(`${HIDDEN} is not installed`);
  }
  if (b.runnerTurn) s = b.runnerTurn(s);
  return toCorpAction(endTurn(s));
}

/** The Runner runs `server` and the run is played to its end, passively. */
function runOn(server: "archives" | "hq" | "rd") {
  return (s: GameState) => passRun(startRun(s, server, "initiation", null));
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
  "steal_agenda",
  "finish_access",
  "finish_breach",
  "pass_window",
];

/**
 * Walk the game from `s` to the active player's next action. At each step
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
    if (!s.run && s.timingKey === `${side}.takeAction`) {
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

/** Play `cardId` from HQ and walk on to the Corp's next action. */
function playAndWalk(
  s: GameState,
  cardId: string,
  answers: readonly string[] = [HIDDEN],
): Walk {
  return walk(play(s, cardId), answers);
}

const offeredHidden = (w: Walk) =>
  w.offered.filter((id) => id.includes(HIDDEN));

/** Each operation and how its game is set up. */
interface Case {
  name: string;
  /** The operation's card id. */
  op: string;
  /** Printed text the test reads. */
  text: string;
  /** The facedown card that would match if it were faceup. */
  match: string;
  /** Build the turn-2 game for `hidden`, faceup or not. */
  game: (hidden: string, faceup: boolean) => GameState;
  /** Option ids to take at each choice, in order of preference. */
  answers: readonly string[];
  /** The zone the faceup card ends in, in the control. */
  faceupTo: "runner:heap" | "removed-from-game";
}

const CASES: readonly Case[] = [
  {
    name: "Retribution",
    op: "retribution-1",
    text: '"Play only if the Runner is tagged. Trash 1 installed program or piece of hardware."',
    match: "corroder",
    game: (hidden, faceup) => {
      const s = build({ hq: ["retribution"], hidden, faceup });
      // Set directly: Retribution's play condition; how the Runner got the
      // tag is not what this test is about.
      s.runner.tags = 1;
      return s;
    },
    answers: [HIDDEN],
    faceupTo: "runner:heap",
  },
  {
    name: "Best Defense",
    op: "best-defense-1",
    text: '"Trash 1 installed card with an install cost equal to or less than the number of tags the Runner has."',
    match: "corroder",
    game: (hidden, faceup) => {
      const s = build({ hq: ["best-defense"], hidden, faceup });
      // Set directly: Corroder's install cost is 2, so 2 tags let Best
      // Defense trash it faceup; how the tags got there is not the point.
      s.runner.tags = 2;
      return s;
    },
    answers: [HIDDEN],
    faceupTo: "runner:heap",
  },
  {
    name: "Power Grid Overload",
    op: "power-grid-overload-1",
    text: '"Play only if the Runner made a successful run during their last turn. Trace[2]. If successful, trash 1 installed piece of hardware with an install cost of X or less, where X is equal to the amount by which your trace strength exceeded the Runner\'s link strength." Apex has 0 link, so X is at least 2; Akamatsu Mem Chip costs 1.',
    match: "akamatsu-mem-chip",
    game: (hidden, faceup) =>
      build({
        hq: ["power-grid-overload"],
        hidden,
        faceup,
        runnerTurn: runOn("archives"),
      }),
    answers: [HIDDEN],
    faceupTo: "runner:heap",
  },
  {
    name: "Trojan Horse",
    op: "trojan-horse-1",
    text: '"Play only if the Runner accessed a card during their last turn. Trace[4]. If successful, trash 1 installed program with an install cost of X or less, where X is equal to the amount by which your trace strength exceeded the Runner\'s link strength." Apex has 0 link, so X is at least 4; Corroder costs 2.',
    match: "corroder",
    game: (hidden, faceup) =>
      build({
        hq: ["trojan-horse", "hostile-takeover"],
        hidden,
        faceup,
        runnerTurn: runOn("hq"),
      }),
    answers: [HIDDEN],
    faceupTo: "runner:heap",
  },
  {
    name: "Power Shutdown",
    op: "power-shutdown-1",
    text: '"Play only if the Runner made a run during their last turn. Trash any number of cards from the top of R&D. The Runner trashes an installed program or piece of hardware with an install cost equal to or less than the number of cards you trashed this way." Akamatsu Mem Chip costs 1.',
    match: "akamatsu-mem-chip",
    game: (hidden, faceup) =>
      build({
        hq: ["power-shutdown"],
        hidden,
        faceup,
        runnerTurn: runOn("archives"),
      }),
    answers: [HIDDEN, "2"],
    faceupTo: "runner:heap",
  },
  {
    name: "Scapenet",
    op: "scapenet-1",
    text: '"Play only if the Runner made a successful run during their last turn. Trace[7]. If successful, remove 1 installed chip or virtual card from the game." Akamatsu Mem Chip is a chip.',
    match: "akamatsu-mem-chip",
    game: (hidden, faceup) =>
      build({
        hq: ["scapenet"],
        hidden,
        faceup,
        runnerTurn: runOn("archives"),
      }),
    answers: [HIDDEN],
    faceupTo: "removed-from-game",
  },
  {
    name: "Foxfire",
    op: "foxfire-1",
    text: '"Trace[7]. If successful, trash 1 virtual resource or 1 link." Crypt is a virtual resource.',
    match: "crypt",
    game: (hidden, faceup) => build({ hq: ["foxfire"], hidden, faceup }),
    answers: [HIDDEN],
    faceupTo: "runner:heap",
  },
  {
    name: "The All-Seeing I",
    op: "the-all-seeing-i-1",
    text: '"Play only if the Runner is tagged. Trash all installed resources unless the Runner removes 1 bad publicity." The Corp has no bad publicity to remove.',
    match: "crypt",
    game: (hidden, faceup) => {
      const s = build({ hq: ["the-all-seeing-i"], hidden, faceup });
      // Set directly: the play condition; how the Runner got the tag is not
      // what this test is about.
      s.runner.tags = 1;
      return s;
    },
    answers: [HIDDEN, "decline"],
    faceupTo: "runner:heap",
  },
  {
    name: "Game Over",
    op: "game-over-1",
    text: '"Play only if the Runner stole an agenda during their last turn. Choose a Runner card type. Trash all installed non-icebreaker cards of the chosen type. For each card that would be trashed this way, the Runner may pay 3[credit] to prevent that card from being trashed." The Corp chooses hardware; the Runner does not pay.',
    match: "akamatsu-mem-chip",
    game: (hidden, faceup) =>
      build({
        hq: ["game-over", "hostile-takeover"],
        hidden,
        faceup,
        corpTurn: (s) => corpInstall(s, "hostile-takeover-1", "new"),
        runnerTurn: (s) =>
          passRun(
            startRun(s, serverOf(s, "hostile-takeover-1"), "initiation", null),
          ),
      }),
    // The Corp chooses hardware; the Runner lets each card be trashed.
    answers: ["hardware", "trash:"],
    faceupTo: "runner:heap",
  },
];

describe.each(CASES)(
  "$name never takes a facedown installed Runner card, which has no card type, subtype or cost (CR 8.1.4a, 10.2.2a)",
  (c) => {
    it(`control: with ${c.match} installed faceup, ${c.name} takes it (${c.name}: ${c.text})`, () => {
      const w = playAndWalk(c.game(c.match, true), c.op, c.answers);
      expect(w.s.cards[HIDDEN]?.zone).toBe(c.faceupTo);
    });

    it(`with ${c.match} installed facedown, ${c.name} never offers it and it stays installed facedown (CR 8.1.4a)`, () => {
      const w = playAndWalk(c.game(c.match, false), c.op, c.answers);
      expect(offeredHidden(w), "options naming the facedown card").toEqual([]);
      expect(w.s.cards[HIDDEN]?.zone).toBe("runner:installed");
      expect(w.s.cards[HIDDEN]?.faceup).toBe(false);
    });

    it(`the Corp and a spectator see every step of ${c.name} the same whether the facedown card is ${c.match} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const matching = playAndWalk(c.game(c.match, false), c.op, c.answers);
      const event = playAndWalk(c.game("sure-gamble", false), c.op, c.answers);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          event.views[viewer],
          `${viewer}: facedown Sure Gamble vs facedown ${c.match}`,
        ).toEqual(matching.views[viewer]);
      }
    });
  },
);

describe("Wake Up Call cannot be played when the Runner's only installed card is facedown, which is not hardware or a resource (CR 8.1.4a, 10.2.2a)", () => {
  /**
   * Turn 1: the Corp installs PAD Campaign in a new remote; the Runner's
   * `hidden-card` is installed, the Runner takes a credit, runs the remote
   * and pays 4[credit] to trash PAD Campaign. Turn 2: the Corp's action.
   */
  function wakeUpGame(hidden: string, faceup: boolean): GameState {
    return build({
      hq: ["wake-up-call", "pad-campaign"],
      hidden,
      faceup,
      corpTurn: (s) => corpInstall(s, "pad-campaign-1", "new"),
      runnerTurn: (s) => {
        s = act(s, { type: "basic_gain_credit" });
        s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
        s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
        s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
        if (s.run) s = passRun(s);
        if (s.cards["pad-campaign-1"]?.zone !== "corp:archives") {
          throw new Error("PAD Campaign was not trashed");
        }
        return s;
      },
    });
  }
  const playable = (s: GameState) =>
    legalActions(s).some(
      (a) => a.type === "play_operation" && a.cardId === "wake-up-call-1",
    );

  it('control: with Akamatsu Mem Chip installed faceup, Wake Up Call may be played (Wake Up Call: "Play only if the Runner trashed a Corp card during their last turn and the Runner has at least 1 installed piece of hardware or non-virtual resource.")', () => {
    expect(playable(wakeUpGame("akamatsu-mem-chip", true))).toBe(true);
  });

  it("with Akamatsu Mem Chip installed facedown as the Runner's only installed card, Wake Up Call may not be played (CR 8.1.4a)", () => {
    expect(playable(wakeUpGame("akamatsu-mem-chip", false))).toBe(false);
  });

  it("the Corp's legal actions and the Corp's and a spectator's views are the same whether the facedown card is Akamatsu Mem Chip or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const chip = wakeUpGame("akamatsu-mem-chip", false);
    const event = wakeUpGame("sure-gamble", false);
    expect(legalActions(event)).toEqual(legalActions(chip));
    for (const viewer of ["corp", "spectator"] as const) {
      expect(getPublicView(event, viewer), viewer).toEqual(
        getPublicView(chip, viewer),
      );
    }
  });
});
