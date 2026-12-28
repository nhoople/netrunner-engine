/**
 * The choices of a card played by another card's ability: what each says, a
 * declined additional cost, and costs the ability ignores (CR 1.16.4c,
 * 1.16.10a, 1.16.10b).
 */
import { describe, expect, it } from "vitest";
import { evalEffect, getPublicView } from "../../../src/index.js";
import type { Action, Effect, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const labels = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

describe("Consulting Visit found by Mumbad City Hall costs an additional [click] (CR 1.16.4c, 1.16.10a)", () => {
  /** Mumbad City Hall used with 5 credits and Consulting Visit found. */
  function found(): GameState {
    let s = newGame({
      hq: ["mumbad-city-hall"],
      rd: ["ice-wall", "ice-wall", "consulting-visit", "hedge-fund"],
    });
    s = corpInstall(s, "mumbad-city-hall-1", "new");
    s = toCorpAction(endTurn(rez(s, "mumbad-city-hall-1")));
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = 5;
    const use: Action = {
      type: "use_paid_ability",
      cardId: "mumbad-city-hall-1",
      abilityId: "mumbad-city-hall-alliance",
    };
    return takeOffer(act(s, use), "Consulting Visit");
  }

  it("the Corp is asked whether to play it, or to decline its additional cost", () => {
    const s = found();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(labels(s)).toEqual([
      "Play Consulting Visit",
      "Decline to pay its additional cost",
    ]);
  });

  it("the Runner sees the name of the card found, since Mumbad City Hall revealed it (CR 8.7.2c, 10.2.3b)", () => {
    const seen = getPublicView(found(), "runner").pendingChoice!.options;
    expect(seen.map((o) => o.label)).toContain("Play Consulting Visit");
  });

  it("agreeing plays it at once, for 2[credit] and a [click]: the Corp is not asked a second time (CR 1.16.10b)", () => {
    const s = found();
    const after = takeOffer(s, "Play Consulting Visit");
    expect(after.corp.credits).toBe(s.corp.credits - 2);
    expect(after.corp.clicks).toBe(s.corp.clicks - 1);
    // Consulting Visit's own search is what the Corp chooses for now.
    expect(after.pendingChoice?.sourceId).toBe("consulting-visit-1");
    expect(labels(after)).not.toContain("Play Consulting Visit");
  });

  it("declining pays nothing, plays nothing, and leaves it in R&D (CR 1.16.4c)", () => {
    const s = found();
    const before = structuredClone(s);
    const after = declineOffer(s);
    expect(after.pendingChoice).toBeNull();
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.corp.clicks).toBe(before.corp.clicks);
    expect(after.cards["consulting-visit-1"]!.zone).toBe("corp:rd");
    expect(after.corp.deck).toContain("consulting-visit-1");
  });
});

describe("Same Old Thing: only an additional cost may be declined (CR 1.2.4, 1.16.4c)", () => {
  /** Same Old Thing used, with Fan Site installed and these events in the heap. */
  function used(...heap: string[]): GameState {
    let s = newGame({ grip: ["same-old-thing", "fan-site", ...heap] });
    s = runnerInstall(toRunnerAction(s), "same-old-thing-1");
    s = runnerInstall(s, "fan-site-1");
    s = toRunnerAction(endTurn(s));
    // How the events came to be in the heap does not matter here.
    setZone(
      s,
      "runner:heap",
      heap.map((id) => `${id}-1`),
    );
    s.runner.credits = 5;
    return act(s, {
      type: "use_paid_ability",
      cardId: "same-old-thing-1",
      abilityId: "sot-play",
    });
  }

  it("with Isolation in the heap the Runner may decline, and then pays and plays nothing", () => {
    const s = used("isolation", "easy-mark");
    expect(labels(s)).toEqual([
      "Play Isolation (2¢)",
      "Play Easy Mark (0¢)",
      "Decline to pay an additional cost",
    ]);
    const before = structuredClone(s);
    const after = declineOffer(s);
    expect(after.runner.credits).toBe(before.runner.credits);
    expect(after.runner.clicks).toBe(before.runner.clicks);
    expect(after.cards["isolation-1"]!.zone).toBe("runner:heap");
    expect(after.cards["easy-mark-1"]!.zone).toBe("runner:heap");
    expect(after.cards["fan-site-1"]!.zone).toBe("runner:installed");
  });

  it("control: with only Easy Mark there, it cannot be declined", () => {
    expect(labels(used("easy-mark"))).toEqual(["Play Easy Mark (0¢)"]);
  });
});

describe("Accelerated Diagnostics: the play cost is paid as modified, additional costs are not (CR 1.16.2a, 1.16.5a)", () => {
  const ad = "accelerated-diagnostics-1";

  /**
   * Accelerated Diagnostics resolving beside Donut Taganes, over Restructure,
   * Blue Level Clearance and Ice Wall. Its effect is run directly: a card
   * being looked at is in no zone list, which area 13 fixes.
   */
  function looked(credits: number): GameState {
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      grip: ["donut-taganes"],
    });
    s = runnerInstall(toRunnerAction(s), "donut-taganes-1");
    s = toCorpAction(endTurn(s));
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = credits;
    const top = ["restructure", "blue-level-clearance", "ice-wall"].map(
      (id) => putCard(s, id, "corp:rd", { id: `top-${id}` }).id,
    );
    setZone(s, "corp:rd", [...top, ...s.corp.deck.slice(0, 3)]);
    run(s, { op: "do", action: { kind: "accelerated_diagnostics" } });
    return s;
  }

  function run(s: GameState, effect: Effect): void {
    const result = evalEffect({ state: s, sourceId: ad }, effect);
    if (!result.ok) throw new Error(result.error);
  }

  it("with 10 credits Restructure is not offered, since Donut Taganes makes it cost 11", () => {
    expect(labels(looked(10))).toEqual([
      "Play Blue Level Clearance (3¢)",
      "Play no more of them",
    ]);
  });

  it("with 11 credits Restructure is offered at 11", () => {
    expect(labels(looked(11))).toEqual([
      "Play Restructure (11¢)",
      "Play Blue Level Clearance (3¢)",
      "Play no more of them",
    ]);
  });

  it("Blue Level Clearance costs 3 credits and no additional [click]", () => {
    const s = looked(10);
    const { clicks } = s.corp;
    const { effect } = s.pendingChoice!.options[0]!;
    s.pendingChoice = null;
    run(s, effect);
    expect(s.corp.credits).toBe(10 - 3 + 5);
    expect(s.corp.clicks).toBe(clicks);
  });
});

describe("Subcontract playing 24/7 News Cycle, whose additional cost is to forfeit an agenda (CR 1.16.10b)", () => {
  /** Subcontract resolving with these agendas in the Corp's score area. */
  function subcontract(...scored: string[]): GameState {
    const s = newGame({
      hq: ["subcontract", "24-7-news-cycle", "beanstalk-royalties"],
      rd: Array<string>(6).fill("ice-wall"),
    });
    // How the agendas were scored and the Runner tagged does not matter here.
    for (const id of scored) putCard(s, id, "corp:score", { id: `${id}-1` });
    s.runner.tags = 1;
    return play(s, "subcontract-1");
  }

  it("with no agenda scored it is not offered", () => {
    const seen = labels(subcontract()).join();
    expect(seen).toContain("Beanstalk Royalties");
    expect(seen).not.toContain("24/7 News Cycle");
  });

  it("with 2 agendas the Corp picks the one to forfeit, and the other's ability resolves", () => {
    let s = subcontract("hostile-takeover", "successful-field-test");
    s = takeOffer(s, "24/7 News Cycle");
    s = takeOffer(s, "Successful Field Test");
    if (s.pendingChoice && labels(s).join().includes("Hostile Takeover")) {
      s = takeOffer(s, "Hostile Takeover");
    }
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.cards["successful-field-test-1"]!.zone).toBe("removed-from-game");
    // Hostile Takeover: 7 credits and 1 bad publicity.
    expect(s.corp.credits).toBe(5 + 7);
    expect(s.corp.badPublicity).toBe(1);
  });
});

describe("Playing nothing from HQ (CR 1.2.4)", () => {
  /** The Corp's first action with these cards in HQ and plenty of credits. */
  function withHq(...hq: string[]): GameState {
    const s = newGame({ hq });
    setZone(
      s,
      "corp:hq",
      hq.map((id) => `${id}-1`),
    );
    s.corp.credits = 20;
    return s;
  }

  it("Subcontract's second play may be passed up: the option says the Corp is done, and the Hedge Fund left stays in HQ", () => {
    let s = withHq("subcontract", "beanstalk-royalties", "hedge-fund");
    s.runner.tags = 1;
    s = takeOffer(play(s, "subcontract-1"), "Play Beanstalk Royalties");
    expect(labels(s)).toEqual(["Play Hedge Fund", "Done playing operations"]);
    const before = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: "subcontract-done" });
    expect(s.corp.credits).toBe(before);
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
  });

  it("Humanoid Resources' play from HQ may be declined", () => {
    const s = withHq("hedge-fund");
    const r = evalEffect(
      { state: s, sourceId: "hedge-fund-1" },
      { op: "do", action: { kind: "may_play_operation_from_hq" } },
    );
    expect(r.ok).toBe(true);
    expect(labels(s)).toEqual(["Play Hedge Fund", "Decline"]);
  });
});
