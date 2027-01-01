/**
 * A card played by another card's ability is played by the usual steps: its
 * play cost and every additional cost are paid together, or it is not played
 * (CR 1.16.4b, 1.16.10b, 8.6.7b).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** Whether the open choice offers a card by its title. */
const offers = (s: GameState, title: string): boolean =>
  (s.pendingChoice?.options ?? []).some((o) => o.label.includes(title));

describe("Same Old Thing playing Isolation from the heap (CR 1.16.10, 1.16.10b, 8.6.7b)", () => {
  const SAME_OLD_THING: Action = {
    type: "use_paid_ability",
    cardId: "same-old-thing-1",
    abilityId: "sot-play",
  };

  /**
   * Turn 1: the Runner plays Isolation, trashing the first Fan Site, and
   * installs Same Old Thing. Returns the Runner's second turn.
   */
  function isolationInHeap(options: {
    otherResource?: boolean;
    easyMark?: boolean;
  }): GameState {
    let s = newGame({
      grip: [
        "isolation",
        "same-old-thing",
        "fan-site",
        "fan-site",
        "easy-mark",
      ],
    });
    s = runnerInstall(toRunnerAction(s), "fan-site-1");
    s = play(s, "isolation-1");
    s = runnerInstall(s, "same-old-thing-1");
    if (options.otherResource) s = runnerInstall(s, "fan-site-2");
    if (options.easyMark) s = play(s, "easy-mark-1");
    s = toRunnerAction(endTurn(s));
    expect(s.cards["isolation-1"]!.zone).toBe("runner:heap");
    return s;
  }

  it("with another resource installed, that resource is trashed as Isolation is played (CR 1.16.10b, 8.6.7b)", () => {
    let s = isolationInHeap({ otherResource: true });
    const before = snapshot(s);
    s = act(s, SAME_OLD_THING);
    s = takeOffer(s, "Isolation");
    // Fan Site is the one resource left to trash, asked or not.
    if (s.pendingChoice) s = takeOffer(s, "Fan Site");
    expectStateDelta(before, s, {
      // Pays 2, gains 7.
      "runner.credits": 5,
      "cards.fan-site-2.zone": { from: "runner:installed", to: "runner:heap" },
    });
  });

  it("with no other resource installed, Isolation is not offered beside an event that can be played (CR 1.16.4b, 1.16.10b)", () => {
    const s = act(isolationInHeap({ easyMark: true }), SAME_OLD_THING);
    expect(offers(s, "Easy Mark")).toBe(true);
    expect(offers(s, "Isolation")).toBe(false);
  });

  it("with no other resource installed, Isolation stays in the heap with no credits paid or gained (CR 1.16.4b, 1.16.10b)", () => {
    let s = isolationInHeap({});
    const before = snapshot(s);
    // However far the Runner may go: use the ability, pick Isolation.
    if (
      legalActions(s).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "same-old-thing-1",
      )
    ) {
      s = act(s, SAME_OLD_THING);
    }
    if (offers(s, "Isolation")) s = takeOffer(s, "Isolation");
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.cards["isolation-1"]!.zone).toBe("runner:heap");
  });
});

describe("Subcontract playing Mutate from HQ (CR 1.16.10, 1.16.10b, 8.6.7b)", () => {
  /** The Corp's second turn: Subcontract resolving, Ice Wall protecting HQ, `credits` in the pool. */
  function subcontract(options: {
    rezzed: boolean;
    credits: number;
  }): GameState {
    let s = newGame({
      hq: ["subcontract", "mutate", "ice-wall"],
      rd: ["beanstalk-royalties", "enigma"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    if (options.rezzed) {
      s = passRun(
        startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }),
      );
    }
    s = toCorpAction(s);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(options.rezzed);
    // How the Runner was tagged and the Corp's credits do not matter here.
    s.runner.tags = 1;
    s.corp.credits = options.credits;
    return play(s, "subcontract-1");
  }

  it("control: with a rezzed ice and 2 credits, the ice is trashed and the play cost paid, and Mutate resolves (CR 1.16.10b, 8.6.7b)", () => {
    let s = subcontract({ rezzed: true, credits: 2 });
    const before = snapshot(s);
    s = takeOffer(s, "Mutate");
    // Where the found ice goes, and which ice to trash, if asked: one answer.
    while (s.pendingChoice && !offers(s, "Beanstalk Royalties")) {
      s = takeOffer(s);
    }
    expectStateDelta(before, s, {
      "corp.credits": -2,
      "cards.ice-wall-1.zone": { to: "corp:archives" },
      "cards.mutate-1.zone": { from: "corp:hq", to: "corp:archives" },
    });
    // The new ice stands rezzed where Ice Wall stood.
    expect(s.servers.hq!.ice).toHaveLength(1);
    expect(s.cards[s.servers.hq!.ice[0]!]!.rezzed).toBe(true);
  });

  it("with no rezzed ice, Mutate is not offered, stays in HQ, and costs nothing (CR 1.16.4b, 1.16.10b)", () => {
    const s = subcontract({ rezzed: false, credits: 10 });
    expect(offers(s, "Beanstalk Royalties")).toBe(true);
    expect(offers(s, "Mutate")).toBe(false);
    expect(s.cards["mutate-1"]!.zone).toBe("corp:hq");
    expect(s.corp.credits).toBe(10);
  });

  it("with a rezzed ice and 1 credit, Mutate is not offered, and the ice is not trashed (CR 1.16.10b)", () => {
    const s = subcontract({ rezzed: true, credits: 1 });
    expect(offers(s, "Beanstalk Royalties")).toBe(true);
    expect(offers(s, "Mutate")).toBe(false);
    expect(s.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
  });
});
