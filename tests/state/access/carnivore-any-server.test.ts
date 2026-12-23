/**
 * Carnivore: "Access, once per turn → Trash 2 cards from your grip: Trash
 * the card you are accessing." The printed text names no server, so the
 * mid-access ability (CR 7.1.4, 7.2.2) works on a card accessed in a remote
 * server as well as in HQ (CR 1.2.1: the card's text is what it does).
 * Every test sets the game up by legal actions (tests/helpers/game.ts).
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
  runnerInstall,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";
const GRIP_COST = ["sure-gamble-1", "sure-gamble-2"];

/** Use Carnivore on the accessed PAD Campaign, paying with the two Sure Gambles. */
function useCarnivore(s: GameState): GameState {
  expect(legalActions(s)).toContainEqual({ type: "access_trash_from_grip" });
  s = act(s, { type: "access_trash_from_grip" });
  for (const id of GRIP_COST) {
    if (s.runner.hand.includes(id) && s.pendingChoice) {
      s = act(s, { type: "choose_option", optionId: `cost-card:${id}` });
    }
  }
  return s;
}

function expectCarnivoreResolved(before: GameState, after: GameState) {
  expect(after.cards[PAD]!.zone).toBe("corp:archives");
  for (const id of GRIP_COST) {
    expect(after.cards[id]!.zone).toBe("runner:heap");
    expect(after.runner.discardPile).toContain(id);
  }
  expect(after.runner.hand.length).toBe(before.runner.hand.length - 2);
}

describe("Carnivore trashes a card accessed in any server (CR 7.1.4, 1.2.1)", () => {
  it("Carnivore trashes a PAD Campaign accessed in a remote server, trashing 2 grip cards (CR 7.1.4, 1.2.1)", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["carnivore", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, PAD, "new");
    const server = serverOf(s, PAD);
    s = endTurn(s);
    s = runnerInstall(s, "carnivore-1");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: PAD });
    const before = s;
    s = useCarnivore(s);
    expectCarnivoreResolved(before, s);
  });

  it("control: Carnivore trashes a PAD Campaign accessed in HQ, trashing 2 grip cards (CR 7.1.4)", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["carnivore", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "carnivore-1");
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, PAD);
    const before = s;
    s = useCarnivore(s);
    expectCarnivoreResolved(before, s);
  });
});
