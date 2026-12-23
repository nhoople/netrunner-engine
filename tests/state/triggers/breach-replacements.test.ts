/**
 * Effects that replace breaching the attacked server (TL-backfill-6),
 * written from the Comprehensive Rules and the printed text alone.
 *
 * - CR 6.7.4c: "If an 'If successful' effect gives the Runner an effect they
 *   can optionally carry out instead of breaching, that decision is made at
 *   the time the breach would begin, in step 6.9.5b."
 * - CR 9.9.11: "If multiple replacement effects would apply to any other
 *   effect, the controller of the base effect chooses the order in which
 *   the replacement effects apply." 9.9.11a: "A replacement effect cannot
 *   apply without something to replace." (Example: Security Testing and
 *   Account Siphon: "the effect not chosen to apply first has nothing to
 *   replace and does not apply.")
 * - CR 6.7.4a: if the attacked server has changed and "no longer is a
 *   server that could have been chosen for this run, the 'If successful'
 *   abilities do not meet their trigger conditions." (Example: Because I
 *   Can moved to a central server.)
 * - CR 6.2.7d: ice being encountered that moves to another server takes the
 *   Runner with it; the run continues from its new position.
 *
 * Security Testing: "When your turn begins, you may choose a server. The
 * first time each turn you make a successful run on the chosen server,
 * instead of breaching it, gain 2[credit]."
 * Retrieval Run: "Run Archives. If successful, instead of breaching
 * Archives, you may install 1 program from your heap, ignoring all costs."
 * Because I Can: "Run a remote server. If successful, instead of breaching
 * that server, you may force the Corp to shuffle all cards in the root of
 * that server into R&D."
 * Sand Storm: "[subroutine] If this ice is installed, move it to the
 * outermost position protecting another server. (The run continues from
 * this new position.) Trash this ice."
 *
 * Each game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** The open choice's option whose label matches `label`, chosen. */
function chooseLabelled(s: GameState, label: RegExp): GameState {
  const option = s.pendingChoice?.options.find((o) => label.test(o.label));
  if (!option) {
    throw new Error(
      `no option labelled ${String(label)}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(", ")}`,
    );
  }
  return choose(s, option.id);
}

/**
 * Local helper: play on passively (`drive`) until `stop` holds, answering
 * each choice that opens on the way with the first of `answers` it offers.
 * The game builder's helpers throw at a turn-begin choice, so a test that
 * plays through one walks with this. Throws on a choice none of `answers`
 * answers.
 */
function walk(
  s: GameState,
  stop: (s: GameState) => boolean,
  answers: readonly string[],
): GameState {
  for (let i = 0; i < 20; i++) {
    s = drive(s, stop);
    if (stop(s)) return s;
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
    const answer = answers.find((a) => ids.includes(a));
    if (!answer) {
      throw new Error(
        `walk: a choice from ${s.pendingChoice?.sourceId} opened at ${s.timingKey}: ${ids.join(", ")}`,
      );
    }
    s = choose(s, answer);
  }
  throw new Error(`walk: the stop was not reached (at ${s.timingKey})`);
}

const choiceFrom = (sourceId: string) => (s: GameState) =>
  s.pendingChoice?.sourceId === sourceId;

describe("Security Testing and Retrieval Run both replace the Archives breach: the Runner chooses which applies, and only that one does (CR 6.7.4c, 9.9.11, 9.9.11a)", () => {
  /**
   * Turn 2, Security Testing having chosen Archives as the Runner's turn
   * began, Corroder in the heap and a Hostile Takeover facedown in
   * Archives. Retrieval Run is played on Archives (no ice) and the run is
   * successful, up to the choice the breach step opens.
   */
  function atBreach(): GameState {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall", "ice-wall", "ice-wall"],
      rd: ["hostile-takeover"],
      grip: [
        "security-testing",
        "retrieval-run",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "corroder",
      ],
    });
    // The Corp holds six cards at the end of turn 1 and discards the card
    // it drew (CR 5.5.2a, 5.5.4c; the builder discards the card last added).
    s = endTurn(s);
    expect(s.corp.discardPile).toEqual(["hostile-takeover-1"]);
    s = runnerInstall(s, "security-testing-1");
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    // Six cards in the grip at the end of turn 1: the Runner discards
    // Corroder (CR 5.5.4c, the player's choice).
    s = walk(s, (x) => x.timingKey === "corp.takeAction" && !x.pendingChoice, [
      "choose-card:corroder-1",
      "continue",
    ]);
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    // Corp turn 2: install an Ice Wall so HQ holds five cards, take two
    // credits; then the Runner's turn begins.
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    for (let i = 0; i < 2; i++) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, choiceFrom("security-testing-1"), ["continue"]);
    s = chooseLabelled(s, /archives/i);
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "retrieval-run-1",
      serverId: "archives",
    });
    return passRun(s);
  }

  it("when the breach of Archives would begin, the Runner is offered the choice of applying Security Testing or Retrieval Run (CR 6.7.4c, 9.9.11)", () => {
    const s = atBreach();
    expect(s.run?.attackedServerId).toBe("archives");
    const choice = s.pendingChoice;
    expect(choice?.chooser).toBe("runner");
    const labels = (choice?.options ?? []).map((o) => o.label);
    expect(labels).toHaveLength(2);
    expect(labels.some((l) => /Security Testing/.test(l))).toBe(true);
    expect(labels.some((l) => /Retrieval Run/.test(l))).toBe(true);
  });

  it("Security Testing applied: the Runner gains 2 credits, does not breach Archives, and Retrieval Run has nothing left to replace (CR 9.9.11a)", () => {
    let s = atBreach();
    const credits = s.runner.credits;
    s = chooseLabelled(s, /Security Testing/);
    if (s.run) s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(credits + 2);
    // No breach: the agenda in Archives is not accessed, so not stolen.
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    // Retrieval Run did not apply: Corroder is still in the heap.
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(s.runner.installed).not.toContain("corroder-1");
  });

  it("Retrieval Run applied: Corroder is installed from the heap at no cost, Archives is not breached, and Security Testing has nothing left to replace (CR 9.9.11a)", () => {
    let s = atBreach();
    const credits = s.runner.credits;
    s = chooseLabelled(s, /Retrieval Run/);
    // "you may install 1 program from your heap": Corroder, if asked.
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = chooseLabelled(s, /Corroder|install/i);
    }
    if (s.run) s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(s.runner.installed).toContain("corroder-1");
    // "ignoring all costs", and Security Testing's 2 credits not gained.
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
  });
});

describe("Because I Can's replacement applies only while the run is on a remote server; otherwise the Runner breaches normally (CR 6.7.4a, 6.7.4b)", () => {
  /**
   * A Hostile Takeover in a new remote, protected by Sand Storm when
   * `sandStorm`; HQ holds one more Hostile Takeover; at the Runner's first
   * action, Because I Can is played on the remote.
   */
  function becauseICan(sandStorm: boolean): { s: GameState; remote: string } {
    let s = newGame({
      hq: sandStorm ? ["hostile-takeover", "sand-storm"] : ["hostile-takeover"],
      rd: ["hostile-takeover"],
      grip: ["because-i-can"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    if (sandStorm) s = corpInstall(s, "sand-storm-1", { ice: remote });
    s = toRunnerAction(endTurn(s));
    expect(s.corp.hand).toEqual(["hostile-takeover-2"]);
    s = act(s, {
      type: "play_event",
      cardId: "because-i-can-1",
      serverId: remote,
    });
    return { s, remote };
  }

  it("control: a successful run on the remote offers Because I Can's choice instead of the breach; forcing the shuffle puts the agenda in R&D, not in the score area (CR 6.7.4c)", () => {
    let { s } = becauseICan(false);
    s = passRun(s);
    expect(s.pendingChoice?.sourceId).toBe("because-i-can-1");
    s = chooseLabelled(s, /shuffle/i);
    if (s.run) s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.corp.deck).toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("Sand Storm moves the run to HQ: Because I Can's replacement does not trigger, and the Runner breaches HQ normally and steals its agenda (CR 6.2.7d, 6.7.4a, 6.7.4b)", () => {
    const moved = becauseICan(true);
    const remote = moved.remote;
    let s = moved.s;
    // The Runner passes priority as they approach Sand Storm; the Corp
    // rezzes it (CR 6.9.2b).
    while (!legalActions(s).some((a) => a.type === "rez_ice") && s.run) {
      s = act(s, { type: "pass_window" });
    }
    s = rez(s, "sand-storm-1");
    // The Runner breaks nothing: the subroutine resolves and the Corp
    // moves Sand Storm, and the run, to HQ.
    s = passRun(s);
    expect(s.pendingChoice?.sourceId).toBe("sand-storm-1");
    s = chooseLabelled(s, /\bhq\b/i);
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    // HQ was breached: its one card, the agenda, was stolen.
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-2"]);
    // The remote's agenda was not shuffled into R&D.
    expect(s.corp.deck).not.toContain("hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]?.zone).toBe(`server:${remote}:root`);
  });
});
