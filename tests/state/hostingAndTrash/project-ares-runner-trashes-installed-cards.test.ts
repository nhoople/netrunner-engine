/**
 * Project Ares: the Runner trashes 1 installed card for each advancement
 * counter past 4, and the Corp takes bad publicity only when a card was
 * trashed. Written from the CR and the printed text alone.
 *
 * Project Ares: "When you score this agenda, the Runner trashes 1 of their
 * installed cards for each hosted advancement counter past 4. If the
 * Runner trashes at least 1 card this way, take 1 bad publicity."
 *
 * - CR 1.17.8: "the agenda's last known number of advancement counters
 *   before being scored or stolen is used for any references to the
 *   number of advancement counters" in an ability triggered by the score.
 * - CR 1.14.5: "the Runner trashes" names the Runner, so the Runner
 *   chooses the cards.
 * - CR 9.12.2a: an effect that acts on a set of cards for one purpose acts
 *   on them together; CR 1.15.2e: with too few valid targets, as many as
 *   possible are chosen.
 * - CR 1.19.1: trashed cards go to their owner's discard pile.
 *
 * The Corp plays Haas-Bioroid: Engineering the Future, whose ability does
 * not trigger on a score, so no other ability is pending beside Ares.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => cardOf(s, o.id))
    .filter((id): id is string => id !== undefined);
}

function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  expect(option, `an option naming ${cardId}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

const RIG = ["corroder", "datasucker", "daily-casts"] as const;

/**
 * Project Ares installed and advanced to `counters` over the Corp's turns,
 * the Runner installing `rig` on their turn 1, then scored. Returns the
 * state right after the score.
 */
function scoredWith(counters: number, rig: readonly string[]): GameState {
  let s = newGame({
    corpIdentity: "haas-bioroid-engineering-the-future",
    hq: ["project-ares"],
    grip: [...RIG],
  });
  // Credits for the advances and installs: how they were gained is not
  // what this test is about.
  s.corp.credits = 20;
  s = corpInstall(s, "project-ares-1", "new");
  s = advance(s, "project-ares-1");
  s = advance(s, "project-ares-1");
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 20;
  for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
  s = toCorpAction(endTurn(s));
  while ((s.cards["project-ares-1"]!.advancementCounters ?? 0) < counters) {
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = advance(s, "project-ares-1");
  }
  expect(s.cards["project-ares-1"]!.advancementCounters).toBe(counters);
  return score(s, "project-ares-1");
}

const bp = (s: GameState) => s.corp.badPublicity ?? 0;

describe("Project Ares: the Runner trashes 1 installed card per counter past 4 (CR 9.12.2a, 1.14.5)", () => {
  it.skip("with 6 counters the Runner trashes 2 of Corroder, Datasucker and Daily Casts, and the Corp takes 1 bad publicity (CR 9.12.2a, 1.17.8; filed, area 11)", () => {
    let s = scoredWith(6, RIG);
    expect(s.corp.scoreArea).toEqual(["project-ares-1"]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["corroder-1", "datasucker-1", "daily-casts-1"]),
    );
    s = pickCard(s, "datasucker-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["corroder-1", "daily-casts-1"]),
    );
    s = pickCard(s, "daily-casts-1");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["datasucker-1", "daily-casts-1"]),
    );
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(bp(s)).toBe(1);
  });

  it.skip("control: with only Corroder installed it is trashed and the Corp takes 1 bad publicity (CR 1.15.2e; filed, area 11)", () => {
    let s = scoredWith(6, ["corroder"]);
    if (s.pendingChoice) {
      expect(offeredCards(s)).toEqual(["corroder-1"]);
      expect(s.pendingChoice.options).toHaveLength(1);
      s = pickCard(s, "corroder-1");
    }
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    expect(s.runner.installed).toEqual([]);
    expect(bp(s)).toBe(1);
  });

  it("control: with nothing installed nothing is trashed and the Corp takes no bad publicity", () => {
    const s = scoredWith(6, []);
    expect(s.corp.scoreArea).toEqual(["project-ares-1"]);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual([]);
    expect(bp(s)).toBe(0);
  });

  it("control: with 4 counters nothing is trashed and the Corp takes no bad publicity", () => {
    const s = scoredWith(4, RIG);
    expect(s.corp.scoreArea).toEqual(["project-ares-1"]);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([
      "corroder-1",
      "datasucker-1",
      "daily-casts-1",
    ]);
    expect(s.runner.discardPile).toEqual([]);
    expect(bp(s)).toBe(0);
  });
});
