/**
 * Corp operations that take an installed Runner card by what it is not
 * ("non-program", "non-virtual", "does not match the faction of the
 * Runner's identity") may take a facedown installed Runner card, whatever
 * card is underneath (fx-hidden-sweep-1b, non-type targets).
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card has no card
 *   type, so it is a non-program card; it has no subtype, so it is a
 *   non-virtual card; it has no faction, so it does not match the faction
 *   of the Runner's identity (Nathaniel, 2026-12-18).
 * - CR 2.16.3: "Some abilities reference cards by a lack of subtype, such
 *   as "non-virus". These abilities can only affect cards that do not have
 *   the specified subtype, regardless of any other subtypes the cards do
 *   have."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that instruction
 *   or can otherwise be acted upon by that instruction." The facedown card
 *   meets each requirement, so the Corp may choose it.
 * - CR 10.2.2a: hidden information includes "facedown cards in play". So
 *   what the Corp and a spectator see (their views, each prompt and its
 *   options) is the same whatever card is facedown.
 * - Apex: Invasive Predator: "When your turn begins, you may install 1 card
 *   from your grip facedown." It puts each hidden card facedown here. Apex
 *   also reads "You cannot install non-virtual resources.", so the faceup
 *   resources here are virtual (Crypt, Hunting Grounds).
 *
 * Printed text of each operation, quoted where it is tested.
 *
 * Form: each game is set up by legal moves (tests/helpers/game.ts). The
 * Corp takes its turn 1 (an asset installed, where the operation's play
 * condition needs one). On each Runner turn Apex installs one hidden card
 * facedown (or, in a faceup game, the Runner declines and installs it with
 * the install action); on the first Runner turn the Runner also installs
 * Akamatsu Mem Chip faceup, a card each operation may take faceup, so the
 * Corp always has a choice to make. On the last Runner turn the Runner
 * takes what the play condition needs. Then the Corp plays the operation
 * and the game is walked to the Corp's next action. A comparison builds two
 * games that differ only in the definition of the hidden cards (a card the
 * operation could not take faceup, and Sure Gamble, an event). Nothing is set
 * directly: every credit is taken with a click.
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
  play,
  runnerInstall,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive, must } from "../../rulings/rulings-helpers.js";

const APEX = "apex-invasive-predator";
const HIDDEN = "hidden-card";
/** The ids of the hidden cards, one installed on each Runner turn. */
const HIDDEN_IDS = [`${HIDDEN}-a`, `${HIDDEN}-b`] as const;
/** A faceup card each operation may take: a Shaper chip (non-program, non-virtual). */
const CHIP = "akamatsu-mem-chip-1";

/** Take a credit with each click the active player has left. */
function spendClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

interface Build {
  /** Cards dealt into HQ (the operation and anything else the Corp needs). */
  hq: readonly string[];
  /** The definitions of the hidden cards, one installed per Runner turn. */
  hidden: readonly string[];
  /** Install the hidden cards faceup with the install action instead of facedown by Apex. */
  faceup: boolean;
  /** The Corp's turn 1, from its first action. */
  corpTurn?: (s: GameState) => GameState;
  /** The Runner's last turn, after its hidden card is installed. */
  lastRunnerTurn?: (s: GameState) => GameState;
}

/**
 * The turns as `b` says, then on to the Corp's first action after the
 * Runner's last turn.
 */
function build(b: Build): GameState {
  let s = newGame({
    hq: b.hq,
    grip: ["akamatsu-mem-chip"],
    runnerIdentity: APEX,
  });
  b.hidden.forEach((defId, i) => {
    putCard(s, defId, "runner:grip", { id: HIDDEN_IDS[i]! });
  });
  if (b.corpTurn) s = b.corpTurn(s);
  for (let turn = 0; turn < b.hidden.length; turn++) {
    const id = HIDDEN_IDS[turn]!;
    // The Corp's turn: each click takes a credit.
    s = drive(spendClicks(s), atRunnerAction);
    if (s.pendingChoice?.sourceId !== s.runner.identityId) {
      throw new Error(`Apex asked nothing at ${s.timingKey}`);
    }
    if (b.faceup) {
      s = act(s, { type: "choose_option", optionId: "decline" });
      s = runnerInstall(s, id);
      if (!s.cards[id]?.faceup) throw new Error(`${id} not installed faceup`);
    } else {
      s = act(s, { type: "choose_option", optionId: "accept" });
      s = act(s, { type: "choose_option", optionId: `apex-fd:${id}` });
      if (s.cards[id]?.faceup !== false) {
        throw new Error(`${id} not installed facedown`);
      }
    }
    if (s.cards[id]?.zone !== "runner:installed") {
      throw new Error(`${id} is not installed`);
    }
    if (turn === 0) s = runnerInstall(s, CHIP);
    if (turn === b.hidden.length - 1 && b.lastRunnerTurn) {
      s = b.lastRunnerTurn(s);
    }
    // Each click left takes a credit; on to the Corp's next action.
    s = endTurn(s);
  }
  return s;
}

/** What a walk saw. */
interface Walk {
  s: GameState;
  /** Every option id offered to the player choosing, at every step. */
  offered: string[];
  /** The Corp's and a spectator's view at every step. */
  views: { corp: PublicView[]; spectator: PublicView[] };
}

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

/** Play `cardId` from HQ and walk on to the Corp's next action, choosing hidden cards first. */
function playAndWalk(s: GameState, cardId: string): Walk {
  return walk(play(s, cardId), [HIDDEN]);
}

/** The hidden cards some option offered to a chooser names. */
function offeredOf(w: Walk, ids: readonly string[]): string[] {
  return ids.filter((id) => w.offered.some((o) => o.includes(id)));
}

/**
 * The Runner's turn for Hellion Beta Test's play condition: run the PAD
 * Campaign remote, access it and pay its trash cost (4), taking credits
 * with the clicks before the run until the Runner can pay it.
 */
function trashPadOnAccess(s: GameState): GameState {
  while (s.runner.credits < 4 && s.runner.clicks > 1) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
  s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
  s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
  if (s.cards["pad-campaign-1"]?.zone !== "corp:archives") {
    throw new Error("PAD Campaign was not trashed on access");
  }
  return s;
}

/** Each operation and how its game is set up. */
interface Case {
  name: string;
  /** The operation's card id. */
  op: string;
  /** Printed text the test reads. */
  text: string;
  /** Faceup cards the operation may take, installed in the control. */
  takes: readonly string[];
  /** Cards the operation may not take faceup, installed facedown. */
  excluded: readonly string[];
  /** Build the game for `hidden`, faceup or not. */
  game: (hidden: readonly string[], faceup: boolean) => GameState;
  /** The zone a card the operation takes ends in. */
  to: "runner:heap" | "runner:grip";
}

const CASES: readonly Case[] = [
  {
    name: "Hellion Beta Test",
    op: "hellion-beta-test-1",
    text: '"Play only if the Runner trashed a card while accessing it during their last turn. Trace[2]. If successful, trash 2 installed non-program cards. If unsuccessful, take 1 bad publicity." Corroder is a program; Crypt and Hunting Grounds are resources.',
    takes: ["crypt", "hunting-grounds"],
    excluded: ["corroder", "corroder"],
    game: (hidden, faceup) =>
      build({
        hq: ["hellion-beta-test", "pad-campaign"],
        hidden,
        faceup,
        corpTurn: (s) => corpInstall(s, "pad-campaign-1", "new"),
        lastRunnerTurn: trashPadOnAccess,
      }),
    to: "runner:heap",
  },
  {
    name: "Hatchet Job",
    op: "hatchet-job-1",
    text: '"As an additional cost to play this operation, spend [click]. Trace[5]. If successful, add an installed non-virtual card to the Runner\'s grip." Corroder is not virtual; Crypt is a virtual resource.',
    takes: ["corroder"],
    excluded: ["crypt"],
    game: (hidden, faceup) => build({ hq: ["hatchet-job"], hidden, faceup }),
    to: "runner:grip",
  },
  {
    name: "Enforcing Loyalty",
    op: "enforcing-loyalty-1",
    text: "\"As an additional cost to play this operation, spend [click]. Trace[3]. If successful, trash an installed card that does not match the faction of the Runner's identity.\" Apex's faction is Apex; Corroder is Anarch, Heartbeat is Apex.",
    takes: ["corroder"],
    excluded: ["heartbeat"],
    game: (hidden, faceup) =>
      build({ hq: ["enforcing-loyalty"], hidden, faceup }),
    to: "runner:heap",
  },
];

describe.each(CASES)(
  "$name may take a facedown installed Runner card, which has no card type, subtype or faction (CR 8.1.4a, 2.16.3, 1.15.2b, 10.2.2a)",
  (c) => {
    const ids = HIDDEN_IDS.slice(0, c.excluded.length);

    it(`control: with ${c.takes.join(" and ")} installed faceup, ${c.name} takes ${c.takes.length > 1 ? "them" : "it"} (${c.name}: ${c.text})`, () => {
      const w = playAndWalk(c.game(c.takes, true), c.op);
      expect(offeredOf(w, ids), "faceup cards offered").toEqual(ids);
      for (const id of ids) expect(w.s.cards[id]?.zone, id).toBe(c.to);
      expect(w.s.cards[CHIP]?.zone).toBe("runner:installed");
    });

    it(`control: with ${c.excluded.join(" and ")} installed faceup, ${c.name} does not offer ${c.excluded.length > 1 ? "them" : "it"} and takes Akamatsu Mem Chip`, () => {
      const w = playAndWalk(c.game(c.excluded, true), c.op);
      expect(offeredOf(w, ids), "faceup excluded cards offered").toEqual([]);
      for (const id of ids) {
        expect(w.s.cards[id]?.zone, id).toBe("runner:installed");
      }
      expect(w.s.cards[CHIP]?.zone).toBe(c.to);
    });

    it(`with ${c.excluded.join(" and ")} installed facedown, ${c.name} offers the facedown card${ids.length > 1 ? "s" : ""} and choosing ${ids.length > 1 ? "them" : "it"} moves ${ids.length > 1 ? "them" : "it"} to ${c.to} (CR 8.1.4a, 1.15.2b)`, () => {
      const w = playAndWalk(c.game(c.excluded, false), c.op);
      expect(offeredOf(w, ids), "facedown cards offered to the Corp").toEqual(
        ids,
      );
      for (const id of ids) expect(w.s.cards[id]?.zone, id).toBe(c.to);
      expect(w.s.cards[CHIP]?.zone).toBe("runner:installed");
    });

    it(`the Corp and a spectator see every step of ${c.name} the same whether the facedown card${ids.length > 1 ? "s are" : " is"} ${c.excluded.join(" and ")} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const excluded = playAndWalk(c.game(c.excluded, false), c.op);
      const event = playAndWalk(
        c.game(
          c.excluded.map(() => "sure-gamble"),
          false,
        ),
        c.op,
      );
      for (const viewer of ["corp", "spectator"] as const) {
        expect(
          event.views[viewer],
          `${viewer}: facedown Sure Gamble vs facedown ${c.excluded.join(", ")}`,
        ).toEqual(excluded.views[viewer]);
      }
    });
  },
);

/**
 * Hellion Beta Test asks the Corp twice, one card each time. The second
 * time, a faceup program is still not a non-program card (CR 1.15.2b).
 */
describe("Hellion Beta Test's second target is also a non-program card (CR 1.15.2b, 8.1.4a)", () => {
  it("control: with Corroder and Crypt installed faceup, Hellion Beta Test trashes Crypt and Akamatsu Mem Chip and never offers Corroder", () => {
    const [corroder, crypt] = HIDDEN_IDS;
    const w = playAndWalk(
      CASES[0]!.game(["corroder", "crypt"], true),
      "hellion-beta-test-1",
    );
    expect(
      w.offered.filter((o) => o.includes(corroder)),
      "Corroder offered",
    ).toEqual([]);
    expect(w.s.cards[crypt]?.zone, "Crypt").toBe("runner:heap");
    expect(w.s.cards[CHIP]?.zone, "Akamatsu Mem Chip").toBe("runner:heap");
    expect(w.s.cards[corroder]?.zone, "Corroder").toBe("runner:installed");
  });
});
