/**
 * Credits taken from a card are gained (CR 1.10.3a, 1.10.4a), and Dadiana
 * Chacon watches the credit pool whenever a checkpoint occurs (CR 9.6.7).
 *
 * Set directly: cards are put where they are with putCard, and credits are
 * set to the number each case needs, since how they got there is not what
 * these tests are about.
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
  newGame,
  play,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });
const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("credits taken from a card are gained (CR 1.10.3a, 1.10.4a)", () => {
  it("Sealed Vault: taking 3 credits lets the Corp spend up to 2 of them on NASX", () => {
    let s = toCorpAction(newGame({}));
    const vault = newRemote(s);
    const nasx = newRemote(s);
    putCard(s, "sealed-vault", `server:${vault}:root`, { id: "vault" });
    putCard(s, "nasx", `server:${nasx}:root`, { id: "nasx" });
    s.cards["vault"]!.rezzed = true;
    s.cards["nasx"]!.rezzed = true;
    s.cards["vault"]!.hostedCredits = 4;
    s.corp.credits = 0;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "vault",
      abilityId: "sealed-vault-take-click",
    });
    s = choose(s, "sealed-take:3");
    expect(s.corp.credits).toBe(3);
    expect(s.cards["vault"]!.hostedCredits).toBe(1);
    s = choose(s, "nasx-power:2");
    expect(s.corp.credits).toBe(1);
    expect(s.cards["nasx"]!.powerCounters).toBe(2);
  });

  it("Corporate Sales Team: the credit taken from the scored agenda lets The Zwicky Group draw", () => {
    let s = newGame({
      corpIdentity: "the-zwicky-group-invisible-hands",
    });
    s = toCorpAction(s);
    putCard(s, "corporate-sales-team", "corp:score", { id: "cst" });
    s.cards["cst"]!.hostedCredits = 5;
    // It is taken as the Runner's turn begins, inside the Corp's end of turn.
    s = toTurnBeginChoice(s, "runner");
    expect(s.cards["cst"]!.hostedCredits).toBe(4);
    expect(optionIds(s)).toEqual(["draw", "decline"]);
    const hand = s.corp.hand.length;
    s = choose(s, "draw");
    expect(s.corp.hand.length).toBe(hand + 1);
  });
});

describe("Dadiana Chacon: whenever the Runner has 0 credits (CR 9.6.7)", () => {
  /** Dadiana installed, `credits` in the pool and Isolation with 4 others in the grip. */
  function withDadiana(credits: number, others: string[] = []): GameState {
    const s = toRunnerAction(
      newGame({
        grip: ["isolation", "sure-gamble", "diesel", "corroder", "easy-mark"],
      }),
    );
    putCard(s, "dadiana-chacon", "runner:installed", { id: "dadiana" });
    for (const id of others) putCard(s, id, "runner:installed", { id });
    s.runner.credits = credits;
    return s;
  }

  it("Isolation with 2 credits and Daily Casts beside her: trashing her for the cost deals no damage", () => {
    let s = play(withDadiana(2, ["daily-casts"]), "isolation-1");
    expect(s.pendingChoice?.prompt).toBe(
      "Choose a card to trash as an additional cost (1 of 1).",
    );
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual(
      expect.arrayContaining(["Dadiana Chacon", "Daily Casts"]),
    );
    expect(s.runner.credits).toBe(2); // nothing is paid before the pick
    const hand = s.runner.hand.filter((id) => id !== "isolation-1");
    s = choose(s, "cost-card:dadiana");
    expect(s.runner.credits).toBe(7);
    expect(s.runner.hand).toEqual(hand);
    expect(s.runner.installed).toEqual(["daily-casts"]);
  });

  it("Isolation with 2 credits, trashing Daily Casts: she is trashed for 3 meat damage before the 7 credits come", () => {
    let s = play(withDadiana(2, ["daily-casts"]), "isolation-1");
    const hand = s.runner.hand.filter((id) => id !== "isolation-1").length;
    s = choose(s, "cost-card:daily-casts");
    expect(s.runner.credits).toBe(7);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.hand).toHaveLength(hand - 3);
  });

  it("facedown she has no abilities, so paying the last credit does nothing (CR 8.1.4a)", () => {
    const s = withDadiana(5);
    s.cards["dadiana"]!.faceup = false;
    const hand = s.runner.hand.length;
    const after = play(s, "sure-gamble-1");
    expect(after.runner.credits).toBe(9);
    expect(after.runner.installed).toEqual(["dadiana"]);
    expect(after.runner.hand).toHaveLength(hand - 1);
  });
});
