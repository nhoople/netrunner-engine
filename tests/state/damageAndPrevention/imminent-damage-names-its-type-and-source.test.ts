/**
 * A prevention question says which damage is imminent, how much of it and
 * from which card (CR 9.9.2, 10.4.1): the players need all three to decide
 * whether to use an interrupt, and an interrupt can prevent only the type it
 * names (CR 9.9.4d).
 *
 * Each test has one card about to do damage while the Runner has an
 * interrupt that could prevent it: Feedback Filter ("Prevent 1 net damage" /
 * "Prevent up to 2 core damage") or Plascrete Carapace ("Prevent 1 meat
 * damage"). Cards and credits are put in place directly: how they got there
 * is not what these tests are about.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, evalEffect, fx } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, newRemote, putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

/** The Runner has Feedback Filter and the credits for either ability. */
function withFilter(s: GameState): GameState {
  putCard(s, "feedback-filter", "runner:installed", { id: "filter" });
  s.runner.credits = 20;
  return s;
}

/** The Runner has Plascrete Carapace with its 4 power counters. */
function withPlascrete(s: GameState): GameState {
  putCard(s, "plascrete-carapace", "runner:installed", {
    id: "plascrete",
  }).powerCounters = 4;
  return s;
}

const expectImminent = (
  s: GameState,
  type: "net" | "meat" | "core",
  remaining: number,
  sourceId: string,
): void => expect(s.pendingDamage).toMatchObject({ type, remaining, sourceId });

describe("the damage of an effect (CR 9.9.2, 10.4.1)", () => {
  /** A board with `defId` in play as "src", and Feedback Filter. */
  function board(defId: string): GameState {
    const s = withFilter(createInitialState());
    putCard(s, defId, `server:${newRemote(s)}:root`, { id: "src" });
    return s;
  }
  const resolve = (s: GameState, kind: string): void => {
    evalEffect(
      { state: s, sourceId: "src" },
      fx.do({ kind } as unknown as Primitive),
    );
  };

  it("net damage for the agenda points scored this turn: 3 points, 3 net damage", () => {
    const s = board("pad-campaign");
    s.turn.agendaPointsScoredThisTurn = 3;
    resolve(s, "net_damage_agenda_points_this_turn");
    expectImminent(s, "net", 3, "src");
  });

  it("net damage for the rezzed NEXT ice: 2 rezzed, 2 net damage", () => {
    const s = board("pad-campaign");
    for (const id of ["next-a", "next-b"]) {
      const ice = putCard(s, "next-gold", "server:hq:ice", { id });
      ice.rezzed = true;
      ice.faceup = true;
    }
    resolve(s, "next_gold_net_damage");
    expectImminent(s, "net", 2, "src");
  });

  it("net damage for the Runner's unused memory: 4 unused, 4 net damage", () => {
    const s = board("pad-campaign");
    resolve(s, "net_damage_equal_unused_mu");
    expectImminent(s, "net", 4, "src");
  });

  it("a successful Self-destruct trace: 3 net damage", () => {
    const s = board("self-destruct");
    resolve(s, "trace_self_destruct_success");
    expectImminent(s, "net", 3, "src");
  });

  it("an interrupt that raises the damage by 2 changes the expected damage too: 3 net damage (CR 9.9.2, 9.9.7a)", () => {
    const s = board("pad-campaign");
    s.turn.agendaPointsScoredThisTurn = 1;
    resolve(s, "net_damage_agenda_points_this_turn");
    expectImminent(s, "net", 1, "src");
    evalEffect(
      { state: s, sourceId: "src" },
      fx.do({ kind: "add_pending_damage", amount: 2 }),
    );
    expectImminent(s, "net", 3, "src");
    expect(s.pendingDamage!.expectedEffects?.damage).toEqual({
      type: "net",
      amount: 3,
    });
  });

  it('Stim Dealer\'s "cannot be prevented" core damage asks nobody, though Feedback Filter prevents core damage (CR 1.2.1, 1.2.2)', () => {
    const s = withFilter(createInitialState());
    putCard(s, "stim-dealer", "runner:installed", {
      id: "src",
    }).powerCounters = 2;
    resolve(s, "stim_dealer_turn_begin");
    expect(s.pendingDamage).toBeNull();
    expect(s.runner.coreDamage).toBe(1);
  });
});

describe("the damage of a card in play (CR 9.9.2, 10.4.1)", () => {
  it("Synth DNA Modification: 1 net damage when the first AP subroutine of the turn is broken", () => {
    let s = newGame({ hq: ["cobra"], grip: ["sure-gamble", "sure-gamble"] });
    s = corpInstall(s, "cobra-1", { ice: "hq" });
    s = endTurn(s);
    putCard(s, "synth-dna-modification", `server:${newRemote(s)}:root`, {
      id: "synth",
    }).rezzed = true;
    putCard(s, "mimic", "runner:installed", { id: "mimic" });
    withFilter(s);
    s.corp.credits = 20;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["cobra-1"] });
    s = act(s, { type: "break_subroutine", breakerId: "mimic", subIndex: 0 });
    expectImminent(s, "net", 1, "synth");
  });

  for (const [credits, trashed] of [
    [2, false],
    [0, true],
  ] as const) {
    it(`By Any Means: 1 meat damage when the accessed card is ${trashed ? "trashed" : "one the Runner cannot trash"} (CR 1.2.4)`, () => {
      let s = newGame({
        hq: ["vertigo", "hedge-fund"],
        grip: ["by-any-means", "sure-gamble", "sure-gamble"],
      });
      s = corpInstall(s, "vertigo-1", { ice: "hq" });
      s = play(endTurn(s), "by-any-means-1");
      for (let i = 0; i < credits; i++) {
        s = act(s, { type: "basic_gain_credit" });
      }
      s = startRun(s, "hq", "breach", null, { rez: ["vertigo-1"] });
      s = accessFromHq(withPlascrete(s), "hedge-fund-1");
      expectImminent(s, "meat", 1, "by-any-means");
      expect(s.cards["hedge-fund-1"]!.zone).toBe(
        trashed ? "corp:archives" : "corp:hq",
      );
    });
  }

  it("Ancestral Imager: 1 net damage when the Runner jacks out (CR 6.1.5a)", () => {
    let s = newGame({
      hq: ["ancestral-imager", "ice-wall"],
      grip: ["easy-mark", "easy-mark"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = installAndScore(s, "ancestral-imager-1");
    // Haas-Bioroid: Precision Design's offer of a card from Archives.
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = startRun(s, "hq", "movement", 0, { step: "run.jackOutWindow" });
    s = act(withFilter(s), { type: "jack_out" });
    expectImminent(s, "net", 1, "ancestral-imager-1");
  });

  it("Djupstad Grid: 1 core damage when an agenda is scored from its server", () => {
    let s = newGame({
      hq: ["djupstad-grid", "hostile-takeover"],
      corpIdentity: "the-outfit-family-owned-and-operated",
    });
    s = corpInstall(s, "djupstad-grid-1", "new");
    const server = serverOf(s, "djupstad-grid-1");
    s.corp.credits = 20;
    s = rez(s, "djupstad-grid-1");
    s = corpInstall(s, "hostile-takeover-1", { root: server });
    s.cards["hostile-takeover-1"]!.advancementCounters = 2;
    s = act(withFilter(s), {
      type: "score_agenda",
      cardId: "hostile-takeover-1",
    });
    expectImminent(s, "core", 1, "djupstad-grid-1");
  });

  it("Saisentan: trashing a card of the chosen type with its net damage does 1 more net damage, asked about on its own", () => {
    let s = newGame({
      hq: ["saisentan"],
      grip: ["mimic", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "saisentan-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.corp.credits = 20;
    s.runner.credits = 20;
    s = runnerInstall(s, "mimic-1");
    withFilter(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["saisentan-1"] });
    s = walk(s, (x) => x.pendingChoice !== null);
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options.find((o) => /event/i.test(o.id))!.id,
    });
    // Only the first subroutine is left to resolve.
    for (const subIndex of [1, 2]) {
      s = act(s, { type: "break_subroutine", breakerId: "mimic-1", subIndex });
    }
    s = walk(s, (x) => x.pendingDamage !== null);
    expectImminent(s, "net", 1, "saisentan-1");
    const grip = s.runner.hand.length;
    s = act(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(grip - 1);
    expectImminent(s, "net", 1, "saisentan-1");
  });
});
