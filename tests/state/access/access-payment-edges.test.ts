/**
 * Payments around an access that the Runner cannot make, or that no longer
 * buy anything, and the amounts of credits some operations ask for.
 *
 * Written from the Comprehensive Rules and the cards' printed text:
 *
 * - CR 1.16.1: a player who cannot pay a cost in full cannot use the ability.
 * - CR 7.1.7: if the card being accessed moves, the access ends.
 * - Salsette Slums: "Access, once per turn → Pay the trash cost of the card
 *   you are accessing: Remove that card from the game."
 * - Cupellation: "Whenever you breach HQ, if this program has a hosted Corp
 *   card, you may pay 1[credit] and trash this program to access 2 additional
 *   cards."
 * - Financial Collapse, Observe and Destroy and Too Big to Fail: "Play only
 *   if" a player has at least 6, fewer than 6, or less than 10 credits.
 *
 * Set directly: each player's credits, the Runner's tags, and the card that
 * Cupellation hosts. The accessed card is moved to HQ with the engine's own
 * `moveCard` while the Runner may still act on it, since no card in the
 * pinned data moves it at that moment and leaves the Runner their choice.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { moveCard } from "../../../src/state/zones.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { hostCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ASSET = "launch-campaign-1"; // trash cost 2
const SLUMS = "salsette-slums-1";
const CUPELLATION = "cupellation-1";

const trash: Action = { type: "trash_accessed", cardId: ASSET };
const remove: Action = {
  type: "access_rfg_paying_trash_cost",
  cardId: ASSET,
  slumsId: SLUMS,
};

/** The Runner, with Salsette Slums and `credits`, is accessing the installed asset. */
function accessing(credits: number): GameState {
  let s = newGame({ hq: ["launch-campaign"], grip: ["salsette-slums"] });
  s = endTurn(corpInstall(s, ASSET, "new"));
  s = runnerInstall(s, SLUMS);
  s.runner.credits = credits;
  return runToAccess(s, serverOf(s, ASSET), ASSET);
}

function refused(s: GameState, action: Action) {
  const result = applyAction(s, action);
  if (result.ok) throw new Error(`${action.type} was accepted`);
  return { error: result.error, cites: result.cites.map((c) => c.number) };
}

describe("A trash cost the Runner cannot pay in full (CR 1.16.1)", () => {
  it("with 2 credits, the asset can be trashed, or removed from the game with Salsette Slums", () => {
    const listed = legalActions(accessing(2));
    expect(listed).toContainEqual(trash);
    expect(listed).toContainEqual(remove);
  });

  it("with 1 credit, neither is listed, and both are refused for want of credits", () => {
    const s = accessing(1);
    const listed = legalActions(s);
    expect(listed).not.toContainEqual(trash);
    expect(listed).not.toContainEqual(remove);
    expect(refused(s, trash).error).toBe("Insufficient credits to trash.");
    expect(refused(s, remove).error).toBe(
      "Insufficient credits to pay the trash cost.",
    );
  });
});

describe("An accessed card that has moved (CR 7.1.7)", () => {
  it("the Runner can no longer trash it or remove it from the game", () => {
    const s = accessing(5);
    moveCard(s, ASSET, "corp:hq");
    const listed = legalActions(s);
    expect(listed).not.toContainEqual(trash);
    expect(listed).not.toContainEqual(remove);
    expect(refused(s, trash)).toEqual({
      error: "Launch Campaign moved, so the access has ended.",
      cites: ["7.1.7"],
    });
  });
});

describe("Cupellation's offer as the Runner breaches HQ costs 1 credit (CR 1.16.1)", () => {
  /** A breach of HQ, Cupellation hosting a Corp card, with `credits`. */
  function breachHq(credits: number): GameState {
    let s = newGame({ hq: ["hedge-fund"], grip: ["cupellation"] });
    s = runnerInstall(endTurn(s), CUPELLATION);
    hostCard(s, "launch-campaign", CUPELLATION, { id: ASSET });
    s.runner.credits = credits;
    return startRun(s, "hq", "breach", null);
  }

  it("with 1 credit, the breach waits for the Runner's answer, and paying trashes Cupellation", () => {
    const s = breachHq(1);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const after = act(
      s,
      optionFor(s, "Pay 1¢ and trash Cupellation: access 2 additional cards"),
    );
    expect(after.runner.credits).toBe(0);
    expect(after.cards[CUPELLATION]!.zone).toBe("runner:heap");
  });

  it("no card is accessed while the Runner decides, and declining keeps Cupellation and its credit", () => {
    const s = breachHq(1);
    const accesses = (now: GameState) =>
      legalActions(now).filter((action) => action.type === "access_card");
    expect(accesses(s)).toEqual([]);
    const after = act(s, optionFor(s, "Decline"));
    expect(after.runner.credits).toBe(1);
    expect(after.cards[CUPELLATION]!.zone).toBe("runner:installed");
    expect(after.timingKey).toBe("breach.awaitAccess");
    expect(accesses(after)).toHaveLength(1);
  });

  it("with no credits, there is nothing to answer and the breach goes on", () => {
    const s = breachHq(0);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[CUPELLATION]!.zone).toBe("runner:installed");
  });
});

describe("Operations that ask for an amount of credits (CR 9.3.3b)", () => {
  /** Which of the three the Corp may play. */
  function playable(credits: { corp: number; runner: number }): string[] {
    const s = newGame({
      hq: ["financial-collapse", "observe-and-destroy", "too-big-to-fail"],
    });
    s.corp.credits = credits.corp;
    s.runner.credits = credits.runner;
    s.runner.tags = 1;
    return legalActions(s).flatMap((a) =>
      a.type === "play_operation" ? [a.cardId] : [],
    );
  }

  it("Financial Collapse needs a Runner with 6 credits, Observe and Destroy one with 5", () => {
    expect(playable({ corp: 20, runner: 6 })).toEqual(["financial-collapse-1"]);
    expect(playable({ corp: 20, runner: 5 })).toEqual([
      "observe-and-destroy-1",
    ]);
  });

  it("Too Big to Fail needs a Corp with 9 credits, not 10", () => {
    expect(playable({ corp: 9, runner: 6 })).toContain("too-big-to-fail-1");
    expect(playable({ corp: 10, runner: 6 })).not.toContain(
      "too-big-to-fail-1",
    );
  });
});
