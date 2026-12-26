/**
 * The choices a player makes as they pay for something on their turn: who
 * chooses, what is offered, and what each option reads. X goes only as high
 * as the player can pay (CR 1.16.1).
 *
 * Set directly: credits, tags, and the agendas already scored or stolen,
 * since how they got there is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const read = (s: GameState) => ({
  who: s.pendingChoice?.chooser,
  labels: s.pendingChoice?.options.map((o) => o.label),
});

describe("choosing X as a card is played or installed (CR 1.16.1, 1.16.2c)", () => {
  it("Psychographics: the Corp chooses X, no higher than the Runner's tags", () => {
    let s = newGame({ hq: ["psychographics", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s.corp.credits = 5;
    s.runner.tags = 2;
    s = toCorpAction(s);
    s = act(s, { type: "play_operation", cardId: "psychographics-1" });
    expect(read(s)).toEqual({
      who: "corp",
      labels: ["X = 0", "X = 1", "X = 2"],
    });
  });

  it("Bribery: the Runner chooses X, no higher than their credits", () => {
    let s = toRunnerAction(endTurn(newGame({ grip: ["bribery"] })));
    s.runner.credits = 3;
    s = act(s, { type: "play_event", cardId: "bribery-1", serverId: "hq" });
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["X = 0", "X = 1", "X = 2", "X = 3"],
    });
  });

  it("Bug Out Bag: the Runner chooses X, no higher than their credits (CR 8.5.11b)", () => {
    let s = toRunnerAction(endTurn(newGame({ grip: ["bug-out-bag"] })));
    s.runner.credits = 2;
    s = runnerInstall(s, "bug-out-bag-1");
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["X = 0", "X = 1", "X = 2"],
    });
  });
});

describe("choosing an agenda as an additional cost (CR 1.16.10)", () => {
  it("24/7 News Cycle: the Corp chooses which of their agendas to forfeit", () => {
    let s = newGame({ hq: ["24-7-news-cycle"] });
    putCard(s, "hostile-takeover", "corp:score", { id: "ht" });
    putCard(s, "breaking-news", "corp:score", { id: "bn" });
    s = play(s, "24-7-news-cycle-1");
    expect(read(s)).toEqual({
      who: "corp",
      labels: ["Forfeit Hostile Takeover", "Forfeit Breaking News"],
    });
  });

  it("Hired Help: the Runner chooses which of their agendas to give up", () => {
    let s = newGame({ hq: ["hired-help"] });
    s = rez(corpInstall(s, "hired-help-1", { root: "hq" }), "hired-help-1");
    putCard(s, "hostile-takeover", "runner:score", { id: "ht" });
    putCard(s, "breaking-news", "runner:score", { id: "bn" });
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);
  });
});

describe("paying as a card is rezzed (CR 8.1.2)", () => {
  it("Tithonium: the Corp chooses between its rez cost and an agenda", () => {
    let s = newGame({ hq: ["tithonium"] });
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s.corp.credits = 9;
    putCard(s, "hostile-takeover", "corp:score", { id: "ht" });
    s = startRun(endTurn(s), "hq", "approach_ice", 0);
    s = act(s, { type: "pass_window" });
    s = takeListed(s, { type: "rez_ice", cardId: "tithonium-1" }).state;
    expect(read(s)).toEqual({
      who: "corp",
      labels: ["Pay 9¢", "Forfeit Hostile Takeover"],
    });
  });

  it("Reduced Service: the Corp chooses how much to pay for counters, no higher than their credits", () => {
    let s = newGame({ hq: ["reduced-service"] });
    s = corpInstall(s, "reduced-service-1", { root: "hq" });
    s.corp.credits = 2;
    s = takeListed(s, { type: "rez_asset", cardId: "reduced-service-1" }).state;
    expect(read(s)).toEqual({
      who: "corp",
      labels: [
        "Place 0 power counters",
        "Pay 1¢ → place 1 power counter(s)",
        "Pay 2¢ → place 2 power counter(s)",
      ],
    });
  });
});

describe("Same Old Thing: playing an event from the heap (CR 8.6)", () => {
  it("the Runner chooses among the events in the heap they can pay for", () => {
    let s = newGame({ grip: ["same-old-thing"] });
    s = toRunnerAction(runnerInstall(endTurn(s), "same-old-thing-1"));
    putCard(s, "sure-gamble", "runner:heap", { id: "gamble" });
    putCard(s, "dirty-laundry", "runner:heap", { id: "laundry" });
    putCard(s, "stimhack", "runner:heap", { id: "stim" });
    putCard(s, "corroder", "runner:heap", { id: "breaker" });
    s.runner.credits = 4;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "same-old-thing-1",
      abilityId: "sot-play",
    });
    expect(read(s)).toEqual({
      who: "runner",
      labels: ["Play Dirty Laundry (2¢)", "Play Stimhack (0¢)"],
    });
  });
});
