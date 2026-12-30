/**
 * Credits taken from a card are gained (CR 1.10.3a, 1.10.4a), and Dadiana
 * Chacon watches the credit pool whenever a checkpoint occurs (CR 9.6.7).
 *
 * Set directly: cards are put where they are with putCard, and credits are
 * set to the number each case needs, since how they got there is not what
 * these tests are about. So are Security Testing's named server and
 * Propeller's counters.
 */
import { loadCounters } from "../../../src/state/keywordsAndCredits/loadAndEmpty.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  optionFor,
  play,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";
import { markEmptyCreditPool } from "../../../src/state/keywordsAndCredits/emptyPoolCondition.js";
import { createPendingAbilityInstance } from "../../../src/state/triggers/pendingAbilities.js";
import { drive } from "../../rulings/rulings-helpers.js";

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

  it("Sealed Vault with PAD Tap and NASX: each player is asked in turn, the Corp first on its own turn (CR 9.2.8b)", () => {
    let s = toCorpAction(newGame({}));
    for (const id of ["sealed-vault", "nasx"]) {
      putCard(s, id, `server:${newRemote(s)}:root`, { id });
      s.cards[id]!.rezzed = true;
    }
    putCard(s, "pad-tap", "runner:installed", { id: "pad-tap" });
    s.cards["sealed-vault"]!.hostedCredits = 4;
    s.corp.credits = 0;
    const runner = s.runner.credits;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "sealed-vault",
      abilityId: "sealed-vault-take-click",
    });
    s = choose(s, "sealed-take:3");
    s = choose(s, "nasx-power:2");
    expect(s.corp.credits).toBe(1);
    expect(s.cards["nasx"]!.powerCounters).toBe(2);
    expect(optionIds(s)).toEqual(["pad-tap:gain", "decline"]);
    s = choose(s, "pad-tap:gain");
    expect(s.runner.credits).toBe(runner + 1);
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

  it.each([
    ["pad-tap", "pad-tap:gain"],
    ["nasx", "nasx-power:1"],
  ] as const)(
    "Marilyn Campaign's last 2 credits with %s: the Corp may still shuffle Marilyn into R&D, and the other card's offer is still made",
    (other, optionId) => {
      let s = toRunnerAction(newGame({}));
      putCard(s, "marilyn-campaign", `server:${newRemote(s)}:root`, {
        id: "marilyn",
      });
      s.cards["marilyn"]!.rezzed = true;
      loadCounters(s, s.cards["marilyn"]!, "hostedCredits", 2);
      if (other === "pad-tap") {
        putCard(s, other, "runner:installed", { id: other });
      } else {
        putCard(s, other, `server:${newRemote(s)}:root`, { id: other });
        s.cards[other]!.rezzed = true;
      }
      s.corp.credits = 0;
      s = toTurnBeginChoice(s, "corp");
      if (other === "nasx") {
        // NASX gains its own credit as the turn begins: Marilyn goes first.
        s = act(s, optionFor(s, "Marilyn Campaign"));
      }
      const runner = s.runner.credits;
      expect(s.corp.credits).toBe(2);
      if (other === "nasx") {
        // Both wait on this gain, and both are the Corp's (CR 9.2.8d).
        s = act(s, optionFor(s, "Marilyn Campaign"));
      }
      expect(optionIds(s)).toEqual([
        "marilyn-rd:marilyn",
        "marilyn-archives:marilyn",
      ]);
      s = choose(s, "marilyn-rd:marilyn");
      expect(s.corp.deck).toContain("marilyn");
      expect(optionIds(s)).toContain(optionId);
      // The gain's offer comes before NASX's own turn-begin credit, which
      // was waiting already (CR 9.1.2a).
      expect(s.corp.credits).toBe(2);
      s = choose(s, optionId);
      expect(s.corp.credits).toBe(2);
      expect(s.runner.credits).toBe(runner + (other === "pad-tap" ? 1 : 0));
      expect(s.cards[other]!.powerCounters ?? 0).toBe(other === "nasx" ? 1 : 0);
    },
  );
});

describe("an ability a question paused goes on before the others that wait (CR 9.2.8d)", () => {
  it("Rashida Jaheem with PAD Tap: the Corp draws 3 before Marilyn Campaign's credits", () => {
    let s = toRunnerAction(newGame({ rd: Array(12).fill("hedge-fund") }));
    putCard(s, "pad-tap", "runner:installed", { id: "pad-tap" });
    for (const id of ["rashida-jaheem", "marilyn-campaign"]) {
      putCard(s, id, `server:${newRemote(s)}:root`, { id });
      s.cards[id]!.rezzed = true;
    }
    loadCounters(s, s.cards["marilyn-campaign"]!, "hostedCredits", 2);
    s.corp.credits = 0;
    s = toTurnBeginChoice(s, "corp");
    const hand = s.corp.hand.length;
    s = act(s, optionFor(s, "Rashida Jaheem"));
    if (!optionIds(s).includes("pad-tap:gain")) {
      s = choose(
        s,
        optionIds(s).find((id) => id !== "decline")!,
      );
    }
    // "Gain 3 and draw 3" is one instruction (CR 9.11.3): PAD Tap's offer
    // opens at the draw's checkpoint, with the 3 cards drawn and still set
    // aside (CR 8.4.5a, 8.4.5b), and comes before Marilyn Campaign.
    expect(optionIds(s)).toEqual(["pad-tap:gain", "decline"]);
    expect(s.corp.credits).toBe(3);
    expect(s.corp.hand).toHaveLength(hand);
    expect(
      Object.values(s.cards).filter((c) => c.zone === "corp:set-aside"),
    ).toHaveLength(3);
    // No seat is told that other abilities wait on this answer.
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const view = getPublicView(s, seat);
      expect(view.pendingChoice).not.toBeNull();
      expect(JSON.stringify(view.pendingChoice)).not.toContain("windowId");
      expect(JSON.stringify(view.pendingEffectContinuation)).not.toContain(
        "windowId",
      );
    }
    s = choose(s, "decline");
    // Rashida is done before Marilyn Campaign is (its last credits: R&D?).
    expect(s.corp.hand).toHaveLength(hand + 3);
    expect(optionIds(s)).toContain("marilyn-rd:marilyn-campaign");
    expect(s.corp.credits).toBe(5);
  });

  it("Into the Depths with 2 ice passed: both picks are made before Security Testing's credits", () => {
    let s = toRunnerAction(
      newGame({
        rd: Array(9).fill("hedge-fund"),
        grip: ["into-the-depths"],
        runnerIdentity: "the-catalyst-convention-breaker",
        corpIdentity: "weyland-consortium-building-a-better-world",
      }),
    );
    putCard(s, "security-testing", "runner:installed", { id: "testing" });
    s.cards["testing"]!.namedServerId = "rd";
    putCard(s, "propeller", "runner:installed", { id: "propeller" });
    s.cards["propeller"]!.powerCounters = 2;
    for (const id of ["outer", "inner"]) {
      putCard(s, "ice-wall", "server:rd:ice", { id });
    }
    s = act(s, {
      type: "play_event",
      cardId: "into-the-depths-1",
      serverId: "rd",
    });
    s = drive(s, (x) => x.pendingChoice !== null);
    s.runner.credits = 0;
    s = act(s, optionFor(s, "Into the Depths"));
    s = choose(s, "credits");
    expect(s.runner.credits).toBe(4);
    expect(optionIds(s)).toEqual(["search", "charge"]);
    // Every seat sees the picks left, and not that another ability waits.
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const picks = getPublicView(s, seat).pendingExclusiveChoices;
      expect(picks).not.toBeNull();
      expect(picks).not.toHaveProperty("windowId");
    }
    s = choose(s, "charge");
    if (s.pendingChoice) s = choose(s, "propeller");
    expect(s.cards["propeller"]!.powerCounters).toBe(3);
    expect(s.runner.credits).toBe(6);
  });

  it("Into the Depths: the second pick still comes after the Runner names Chameleon's subtype", () => {
    let s = toRunnerAction(
      newGame({
        rd: Array(9).fill("hedge-fund"),
        grip: ["into-the-depths"],
        stack: ["chameleon", "sure-gamble", "sure-gamble"],
        runnerIdentity: "the-catalyst-convention-breaker",
        corpIdentity: "weyland-consortium-building-a-better-world",
      }),
    );
    for (const id of ["outer", "inner"]) {
      putCard(s, "ice-wall", "server:rd:ice", { id });
    }
    s = act(s, {
      type: "play_event",
      cardId: "into-the-depths-1",
      serverId: "rd",
    });
    s = drive(s, (x) => optionIds(x).includes("search"));
    s = choose(s, "search");
    s = act(s, optionFor(s, "Install Chameleon for 2¢"));
    expect(optionIds(s)).toContain("subtype:sentry");
    s = choose(s, "subtype:sentry");
    expect(optionIds(s)).toEqual(["credits", "charge"]);
    const credits = s.runner.credits;
    s = choose(s, "credits");
    expect(s.runner.credits).toBe(credits + 4);
    expect(s.pendingExclusiveChoices ?? null).toBeNull();
  });

  it("Red Level Clearance: Bug is asked about both cards drawn before the Corp's second pick (CR 9.2.8a)", () => {
    let s = toCorpAction(
      newGame({
        hq: ["red-level-clearance"],
        rd: Array(9).fill("hedge-fund"),
      }),
    );
    putCard(s, "bug", "runner:installed", { id: "bug" });
    s.runner.credits = 4;
    s = play(s, "red-level-clearance-1");
    s = act(s, optionFor(s, "Draw 2 cards"));
    for (const card of ["first", "second"]) {
      expect(s.pendingChoice?.sourceId, card).toBe("bug");
      expect(s.pendingChoice?.chooser, card).toBe("runner");
      s = choose(s, optionIds(s).at(-1)!);
    }
    expect(s.pendingChoice?.sourceId).toBe("red-level-clearance-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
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

  it("Lewi Guilherme takes the last credit as the turn begins: the Runner may use Fall Guy for her before Daily Casts gives its 2 credits (CR 9.2.8d, 10.3.5)", () => {
    const from = toCorpAction(newGame({ grip: Array(5).fill("sure-gamble") }));
    for (const id of [
      "dadiana-chacon",
      "lewi-guilherme",
      "fall-guy",
      "daily-casts",
    ])
      putCard(from, id, "runner:installed", { id });
    from.cards["daily-casts"]!.hostedCredits = 4;
    from.runner.credits = 1;
    let s = toTurnBeginChoice(from, "runner");
    s = act(s, optionFor(s, "Lewi Guilherme"));
    s = act(s, optionFor(s, "Lose 1¢"));
    expect(s.runner.credits).toBe(0);
    expect(s.cards["daily-casts"]!.hostedCredits).toBe(4);
    expect(s.pendingTrashPrevent?.cardId).toBe("dadiana-chacon");
  });

  it("her ability becomes pending once, as the Runner's mandatory ability, and again only after that one is done (CR 9.6.7a-c)", () => {
    const s = withDadiana(0);
    s.pendingAbilities = [];
    const hers = () =>
      s.pendingAbilities.filter((p) => p.sourceId === "dadiana");
    // Another card's pending ability is not hers.
    createPendingAbilityInstance(s, {
      abilityKey: "empty_credit_pool",
      sourceId: "isolation-1",
      controller: "runner",
      mandatory: true,
    });
    markEmptyCreditPool(s);
    expect(hers()).toHaveLength(1);
    expect(hers()[0]).toMatchObject({
      controller: "runner",
      mandatory: true,
      status: "pending",
    });
    for (const status of ["pending", "imminent", "resolving"] as const) {
      hers()[0]!.status = status;
      markEmptyCreditPool(s);
      expect(hers(), status).toHaveLength(1);
    }
    hers()[0]!.status = "done";
    markEmptyCreditPool(s);
    expect(hers().map((p) => p.status)).toEqual(["done", "pending"]);
  });

  it("another ability of hers that is waiting does not stand in for this one (CR 9.6.4)", () => {
    const s = withDadiana(0);
    s.pendingAbilities = [];
    createPendingAbilityInstance(s, {
      abilityKey: "another_ability",
      sourceId: "dadiana",
      controller: "runner",
      mandatory: true,
    });
    markEmptyCreditPool(s);
    expect(s.pendingAbilities).toHaveLength(2);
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
