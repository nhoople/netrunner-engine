/**
 * Corp operations whose printed text sets a target, an X or a "when scored"
 * ability to resolve (TL-backfill-6), written from the CR and the printed
 * text alone.
 *
 * - Seamless Launch: "Place 2 advancement counters on 1 installed card that
 *   you did not install this turn." The Corp chooses the target (CR 1.15.2);
 *   the text has no "may", so no Decline. Award Bait: "you may place up to 2
 *   advancement counters on 1 installed card you can advance." has one.
 * - Psychographics: "X must be equal to or less than the number of tags the
 *   Runner has. Place X advancement counters on 1 installed card you can
 *   advance." Play cost X (CR 1.16.2c, 8.6.2a); 0 is a cost that can be
 *   paid (CR 1.16.1d).
 * - IP Enforcement: "As an additional cost to play this operation, remove X
 *   tags. Install 1 agenda from the Runner's score area with a printed
 *   agenda point value equal to X. If the Runner is still tagged, place 1
 *   advancement counter on that agenda."
 * - 24/7 News Cycle: "As an additional cost to play 24/7 News Cycle, forfeit
 *   an agenda. Resolve the "when scored" ability on an agenda in your score
 *   area." (CR 9.6.14c, 9.6.14d). Hostile Takeover: "When you score this
 *   agenda, gain 7[credit] and take 1 bad publicity."
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

/** No score trigger of its own, so scoring opens no identity choice. */
const CORP_ID = "nbn-making-news";

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** An option that lets the chooser do nothing: Decline, Done, None, Skip, Cancel. */
function declineOptions(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .filter((o) => /^(decline|done|none|skip|cancel|no)\b/i.test(o.label))
    .map((o) => o.id);
}

/** Advancement counters on an installed card, as the Corp sees them (none shows as null). */
function counters(s: GameState, cardId: string): number | null | undefined {
  for (const server of engineIdView(s, "corp").servers) {
    const card = server.root.find((c) => c.id === cardId);
    if (card) return card.advancementCounters ?? 0;
  }
  return undefined;
}

describe("Placing advancement counters on a chosen card (CR 1.15.2)", () => {
  /** Hostile Takeovers 1 and 2 installed on turn 1, 3 on turn 2, then Seamless Launch played. */
  function seamlessLaunchPlayed(): GameState {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: [
        "hostile-takeover",
        "hostile-takeover",
        "hostile-takeover",
        "seamless-launch",
      ],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = corpInstall(s, "hostile-takeover-3", "new");
    return play(s, "seamless-launch-1");
  }

  it("Seamless Launch asks the Corp to choose among the cards not installed this turn, with no Decline (CR 1.15.2, 1.15.2b)", () => {
    const s = seamlessLaunchPlayed();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(declineOptions(s)).toEqual([]);
    expect(s.pendingChoice?.options).toHaveLength(2);
    const named = (s.pendingChoice?.options ?? []).map((o) =>
      ["hostile-takeover-1", "hostile-takeover-2", "hostile-takeover-3"].find(
        (id) => o.id.includes(id),
      ),
    );
    expect(anyOrder(named as string[])).toEqual(
      anyOrder(["hostile-takeover-1", "hostile-takeover-2"]),
    );
  });

  it("Seamless Launch places 2 advancement counters on the card the Corp chose (CR 1.15.2)", () => {
    let s = seamlessLaunchPlayed();
    const option = optionIds(s).find((id) => id.includes("hostile-takeover-2"));
    expect(option).toBeDefined();
    s = choose(s, option!);
    expect(counters(s, "hostile-takeover-2")).toBe(2);
    expect(counters(s, "hostile-takeover-1")).toBe(0);
  });

  it('control: Award Bait\'s "you may place" offers a Decline (CR 1.15.2, 9.6.9)', () => {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["award-bait", "hostile-takeover"],
    });
    s = corpInstall(s, "award-bait-1", "new");
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: serverOf(s, "award-bait-1") });
    s = passRun(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(declineOptions(s)).toHaveLength(1);
  });
});

describe("Psychographics: X is the play cost, at most the Runner's tags (CR 1.16.2c, 8.6.2a)", () => {
  function psychographicsReady(tags: number): GameState {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["hostile-takeover", "psychographics"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    // The Runner's tags and the Corp's credits: how they got there is not
    // under test.
    s.runner.tags = tags;
    s.corp.credits = 10;
    return toCorpAction(s);
  }

  /** The X values the Corp is offered, read from the option labels ("X = n"). */
  function offeredX(s: GameState): number[] {
    return (s.pendingChoice?.options ?? [])
      .map((o) => /X\s*=\s*(\d+)/.exec(o.label)?.[1])
      .filter((x): x is string => x !== undefined)
      .map(Number)
      .sort((a, b) => a - b);
  }

  it("with 2 tags, the Corp may choose X = 0, 1 or 2 and no more (CR 1.16.2c)", () => {
    const s = play(psychographicsReady(2), "psychographics-1");
    expect(offeredX(s)).toEqual([0, 1, 2]);
  });

  it("with 2 tags and X = 2, the Corp pays 2 credits and places 2 advancement counters (CR 8.6.2a)", () => {
    const ready = psychographicsReady(2);
    const before = snapshot(ready);
    let s = play(ready, "psychographics-1");
    const x2 = (s.pendingChoice?.options ?? []).find((o) =>
      /X\s*=\s*2\b/.test(o.label),
    );
    expect(x2).toBeDefined();
    s = choose(s, x2!.id);
    while (s.pendingChoice) {
      const target = optionIds(s).find((id) =>
        id.includes("hostile-takeover-1"),
      );
      expect(target).toBeDefined();
      s = choose(s, target!);
    }
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(counters(s, "hostile-takeover-1")).toBe(2);
  });

  it("with 0 tags, Psychographics can be played with X = 0, paying nothing and placing nothing (CR 1.16.1d, 1.16.2c)", () => {
    const ready = psychographicsReady(0);
    expect(
      legalActions(ready).some(
        (a) => a.type === "play_operation" && a.cardId === "psychographics-1",
      ),
    ).toBe(true);
    let s = play(ready, "psychographics-1");
    if (s.pendingChoice) expect(offeredX(s)).toEqual([0]);
    while (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    expect(s.corp.discardPile).toContain("psychographics-1");
    expect(s.corp.credits).toBe(ready.corp.credits);
    expect(counters(s, "hostile-takeover-1")).toBe(0);
  });
});

describe("IP Enforcement removes exactly X tags, X at most the Runner's tags (CR 1.16.1, 1.16.2c)", () => {
  /** The Runner stole Hostile Takeover (1 agenda point) on turn 1 and has 3 tags at the Corp's turn 2. */
  function ipEnforcementPlayed(): GameState {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["hostile-takeover", "ip-enforcement"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toRunnerAction(endTurn(s));
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "hostile-takeover-1"),
    });
    s = passRun(s);
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    s = toCorpAction(endTurn(s));
    // The Runner's tags and the Corp's credits: how they got there is not
    // under test.
    s.runner.tags = 3;
    s.corp.credits = 10;
    return play(s, "ip-enforcement-1");
  }

  function offeredX(s: GameState): number[] {
    return (s.pendingChoice?.options ?? [])
      .map((o) => /X\s*=\s*(\d+)/.exec(o.label)?.[1])
      .filter((x): x is string => x !== undefined)
      .map(Number);
  }

  it("with 3 tags, no X above 3 is offered, and X = 1 is (CR 1.16.1)", () => {
    const s = ipEnforcementPlayed();
    const xs = offeredX(s);
    expect(xs).toContain(1);
    expect(Math.max(...xs)).toBeLessThanOrEqual(3);
  });

  it("X = 1 removes exactly 1 tag and installs the 1-point agenda with 1 advancement counter, the Runner still tagged", () => {
    let s = ipEnforcementPlayed();
    const before = snapshot(s);
    const x1 = (s.pendingChoice?.options ?? []).find((o) =>
      /X\s*=\s*1\b/.test(o.label),
    );
    expect(x1).toBeDefined();
    s = choose(s, x1!.id);
    while (s.pendingChoice) {
      const target = optionIds(s).find((id) =>
        id.includes("hostile-takeover-1"),
      );
      expect(target).toBeDefined();
      s = choose(s, target!);
    }
    expectStateDelta(before, s, { "runner.tags": -1 });
    const view = engineIdView(s, "corp");
    expect(view.opponent.scoreArea).not.toContain("hostile-takeover-1");
    expect(counters(s, "hostile-takeover-1")).toBe(1);
  });
});

describe('24/7 News Cycle resolves a scored agenda\'s "when scored" ability (CR 9.6.14c, 9.6.14d)', () => {
  it("resolving Hostile Takeover's ability gives the Corp 7 credits and 1 bad publicity", () => {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["hostile-takeover", "hostile-takeover", "24-7-news-cycle"],
    });
    s = installAndScore(s, "hostile-takeover-1");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = installAndScore(s, "hostile-takeover-2");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder(["hostile-takeover-1", "hostile-takeover-2"]),
    );
    const before = snapshot(s);
    s = play(s, "24-7-news-cycle-1");
    // The additional cost: forfeit Hostile Takeover 1.
    const forfeit = optionIds(s).find((id) =>
      id.includes("hostile-takeover-1"),
    );
    expect(forfeit).toBeDefined();
    s = choose(s, forfeit!);
    // Resolve the other one's "when scored" ability.
    while (s.pendingChoice) {
      const resolve = optionIds(s).find((id) =>
        id.includes("hostile-takeover-2"),
      );
      expect(resolve).toBeDefined();
      s = choose(s, resolve!);
    }
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-2"]);
    // Play cost 0: the credits change is the 7 Hostile Takeover gives.
    expectStateDelta(before, s, {
      "corp.credits": 7,
      "corp.badPublicity": 1,
    });
  });
});
