/**
 * An ability paused by an interrupt finishes before its controller is asked
 * about, or gets anything from, another ability pending in the same window.
 *
 * - CR 9.2.8d: "Each ability they trigger must be fully resolved before
 *   another is chosen."
 * - CR 9.1.2: "To resolve an ability means to resolve each of that ability's
 *   instructions in the order they appear."
 * - CR 9.11.3: "the next instruction becomes imminent, allowing interrupts
 *   relevant to that instruction to resolve in an interrupt window."
 * - CR 10.3.2: once a reaction window closes, "the game proceeds to whatever
 *   was due to occur after the checkpoint that caused it to open."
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
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** Spend the active player's clicks on credits, then play on to the choice that opens as `side`'s turn begins. */
function toTurnBegins(s: GameState, side: "corp" | "runner"): GameState {
  while (s[s.activeSide].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return walk(
    s,
    (x) => x.timingKey === `${side}.turnBegins` && !!x.pendingChoice,
  );
}

const actionTypes = (s: GameState) => legalActions(s).map((a) => a.type);

// Bladderwort: "When your turn begins, gain 1[credit]. Then, if you have
// 4[credit] or less, do 1 net damage." Reaper Function: "When your turn begins,
// you may trash this asset to do 2 net damage." Feedback Filter: "[interrupt]
// → 3[credit]: Prevent 1 net damage."
describe("Bladderwort and Reaper Function are pending and Feedback Filter may interrupt Bladderwort's damage", () => {
  it("Bladderwort's net damage is done before the Corp is asked about Reaper Function, which may still be used (CR 9.2.8d, 9.11.3)", () => {
    const REAPER = "reaper-function-1";
    let s = newGame({
      hq: ["bladderwort", "reaper-function"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // to install and rez both; not what this tests
    for (const id of ["bladderwort-1", REAPER]) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    s = toRunnerAction(s);
    s.runner.credits = 20; // to install and be able to use Feedback Filter
    s = runnerInstall(s, "feedback-filter-1");
    s.corp.credits = 1; // so that Bladderwort finds 4 credits or fewer
    s = toTurnBegins(s, "corp");
    expect(s.runner.hand).toHaveLength(3);

    const begins = snapshot(s);
    const bladderwort = s.pendingChoice!.options.find((o) =>
      o.label.includes("Bladderwort"),
    )!;
    const paused = choose(s, bladderwort.id);
    // The credit is gained, and the damage waits on Feedback Filter.
    expectStateDelta(begins, paused, { "corp.credits": 1 });
    expect(paused.runner.hand).toHaveLength(3);
    expect(paused.pendingChoice, "no other choice is open").toBeFalsy();
    expect(actionTypes(paused)).toContain("use_paid_ability");

    const beforeDamage = snapshot(paused);
    const between = act(paused, { type: "accept_damage" });
    // Bladderwort's 1 damage only; Reaper Function is offered, unused.
    expectStateDelta(beforeDamage, between, { "runner.hand.length": -1 });
    expect(between.pendingChoice).toMatchObject({
      sourceId: REAPER,
      chooser: "corp",
    });
    expect(between.cards[REAPER]!.zone).toMatch(/^server:/);

    const beforeReaper = snapshot(between);
    const trash = between.pendingChoice!.options.find((o) =>
      o.label.startsWith("Trash Reaper Function"),
    )!;
    const after = act(choose(between, trash.id), { type: "accept_damage" });
    expectStateDelta(beforeReaper, after, {
      "runner.hand.length": -2,
      [`cards.${REAPER}.zone`]: { to: "corp:archives" },
    });
  });
});

// Nihilo Agent: "When you rez this asset, load 3 power counters onto it. When
// it is empty, trash it. [...] When your discard phase ends, give the Runner 1
// tag, take 1 bad publicity, and remove 1 hosted power counter." Forger:
// "[interrupt] → [trash]: Prevent 1 tag." Decoy: "[interrupt] → [trash]:
// Prevent 1 tag."
describe("Two Nihilo Agents are pending as the Corp's discard phase ends and Forger may interrupt a tag", () => {
  const NIHILOS = ["nihilo-agent-1", "nihilo-agent-2"] as const;
  const FORGER_PREVENT = {
    type: "use_paid_ability",
    cardId: "forger-1",
    abilityId: "forger-prevent-tag",
  } as const;

  /** The interrupt to the first Nihilo Agent's tag, with `others` installed beside Forger. */
  function atFirstTag(others: readonly string[] = []): GameState {
    let s = newGame({
      hq: ["nihilo-agent", "nihilo-agent"],
      grip: ["forger", ...others],
    });
    for (const id of NIHILOS) s = corpInstall(s, id, "new");
    s = runnerInstall(toRunnerAction(s), "forger-1");
    for (const defId of others) s = runnerInstall(s, `${defId}-1`);
    // Rezzed on the Corp's second turn, so no earlier discard phase used them.
    s = act(toCorpAction(s), { type: "basic_gain_credit" });
    for (const id of NIHILOS) s = rez(s, id);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, mayPreventTag);
    // Nothing of either ability has happened yet.
    expect(tally(s)).toEqual({
      tags: 0,
      badPublicity: 0,
      counters: [3, 3],
      forger: "runner:installed",
    });
    return s;
  }

  const mayPreventTag = (s: GameState) =>
    actionTypes(s).includes("accept_tags");

  /** The counters are sorted: which of the two resolves first is not what this tests. */
  const tally = (s: GameState) => ({
    tags: s.runner.tags,
    badPublicity: s.corp.badPublicity ?? 0,
    counters: NIHILOS.map((id) => s.cards[id]!.powerCounters).sort(),
    forger: s.cards["forger-1"]!.zone,
  });

  it("the first Nihilo Agent gives its tag, its bad publicity and loses its counter before the second one's tag may be prevented (CR 9.2.8d, 9.11.3)", () => {
    const first = atFirstTag();
    const second = step(first, { type: "accept_tags" });
    expectStateDelta(first, second, { "runner.tags": 1 });
    expect(tally(second)).toEqual({
      tags: 1,
      badPublicity: 1,
      counters: [2, 3],
      forger: "runner:installed",
    });
    // The second ability's own interrupt is what is open now.
    expect(legalActions(second)).toContainEqual(FORGER_PREVENT);
  });

  it("with Forger unused, each Nihilo Agent gives 1 tag and 1 bad publicity and loses 1 counter (CR 9.2.8d, 10.3.2)", () => {
    const first = atFirstTag();
    const second = step(first, { type: "accept_tags" });
    const both = step(second, { type: "accept_tags" });
    expectStateDelta(first, both, {
      "runner.tags": 2,
      "cards.nihilo-agent-1.powerCounters": -1,
      "cards.nihilo-agent-2.powerCounters": -1,
    });
    expect(tally(both)).toEqual({
      tags: 2,
      badPublicity: 2,
      counters: [2, 2],
      forger: "runner:installed",
    });
    expect(mayPreventTag(both), "no third tag").toBe(false);
  });

  // With Forger trashed nothing could interrupt the second tag, so the game
  // would not stop between the abilities: Decoy, never used, makes it stop.
  it("when Forger prevents the first tag, that Nihilo Agent still finishes before the second one's tag may be prevented (CR 9.2.8d, 9.9.7d, 9.11.3)", () => {
    const first = atFirstTag(["decoy"]);
    const prevented = step(first, FORGER_PREVENT);
    expectStateDelta(first, prevented, {
      "cards.forger-1.zone": { from: "runner:installed", to: "runner:heap" },
    });
    // The first tag is down to 0, and Decoy could still lower it while it is
    // imminent (CR 9.9.7a): the Runner passes, and the ability goes on.
    expect(tally(prevented).badPublicity, "not yet").toBe(0);
    const second = step(prevented, { type: "accept_tags" });
    expect(tally(second)).toEqual({
      tags: 0,
      badPublicity: 1,
      counters: [2, 3],
      forger: "runner:heap",
    });
    expect(mayPreventTag(second), "the second tag may be prevented").toBe(true);
  });

  it("when Forger prevents the first tag and nothing else can prevent the second, only the second tag is given (CR 9.2.8d, 9.9.7d)", () => {
    const first = atFirstTag();
    const both = step(first, FORGER_PREVENT);
    expectStateDelta(first, both, { "runner.tags": 1 });
    expect(tally(both)).toEqual({
      tags: 1,
      badPublicity: 2,
      counters: [2, 2],
      forger: "runner:heap",
    });
  });
});
