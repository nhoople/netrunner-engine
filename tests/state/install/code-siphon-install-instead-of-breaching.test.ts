/**
 * Code Siphon: an install from the stack instead of breaching R&D
 * (CR 6.7.4c, 8.5.16, 8.5.6c, 3.9.3b, 8.7.2e, 8.7.4, 1.16.2a).
 *
 * Code Siphon: "Run R&D. If successful, instead of breaching R&D, you may
 * search your stack for 1 program. Install it, paying 3[credit] less for
 * each piece of ice protecting R&D, and then take 1 tag."
 *
 * - CR 6.7.4c: "If an "If successful" effect gives the Runner an effect they
 *   can optionally carry out instead of breaching, that decision is made at
 *   the time the breach would begin, in step 6.9.5b."
 * - CR 6.9.5b: "The Runner breaches the attacked server." Declined, the
 *   replacement does not apply and R&D is breached.
 * - CR 8.5.16d: "Pay the appropriate install cost." CR 1.16.2a: lowering
 *   effects apply last, and "if the value determined by this process is
 *   less than 0, set the value to 0."
 * - CR 8.5.6c: "When installing a program, the Runner may first trash any
 *   number of programs already installed. They must do so if installing the
 *   new program would exceed their memory limit." (also CR 3.9.3b)
 * - CR 8.7.2b: the found card must be one the Runner can install, so an
 *   event is never found. CR 8.7.2e: "they may choose to fail to find
 *   anything". CR 8.7.4: "If no cards were found during the search, any
 *   effects referencing found cards fail to resolve, but as much of the
 *   remaining effects resolve as possible." Taking the tag does not refer
 *   to the found card.
 * - "and then take 1 tag": the tag follows the install, so the Runner has
 *   no tag while still installing (choosing programs to trash, 8.5.16c).
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). The Corp
 * draws Hedge Fund on its first turn, so Breaking News is on top of R&D on
 * the Runner's first turn: a breach of R&D would steal it.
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
  passRun,
  runnerInstall,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const AGENDA = "breaking-news-1";

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/**
 * Corp turn 1: install `ice` Ice Walls protecting R&D (unrezzed, so the
 * Runner passes them). On to the Runner's first action.
 */
function game(
  ice: number,
  grip: readonly string[],
  stack: readonly string[],
): GameState {
  let s = newGame({
    hq: Array.from({ length: ice }, () => "ice-wall"),
    rd: ["hedge-fund", "breaking-news"],
    grip: [...grip, "code-siphon"],
    stack,
  });
  for (let i = 1; i <= ice; i++) {
    s = corpInstall(s, `ice-wall-${i}`, { ice: "rd" });
  }
  return endTurn(s);
}

/** Play Code Siphon and walk the run to its success question. */
function siphon(s: GameState): GameState {
  s = act(s, {
    type: "play_event",
    cardId: "code-siphon-1",
    serverId: "rd",
  });
  s = passRun(s);
  expect(s.pendingChoice?.sourceId).toBe("code-siphon-1");
  return s;
}

/** Walk on to the end of the run, the breach (if any) accessed passively. */
function finish(s: GameState): GameState {
  if (s.run) s = passRun(s);
  expect(s.pendingChoice ?? null).toBeNull();
  expect(s.run).toBeNull();
  return s;
}

describe("Code Siphon installs the program it finds, 3 less for each ice protecting R&D (CR 8.5.16d, 1.16.2a)", () => {
  it("with one ice protecting R&D, Magnum Opus (install cost 5) costs 2, then the Runner takes 1 tag and R&D is not breached (CR 8.5.16d, 6.7.4c)", () => {
    let s = game(1, [], ["magnum-opus", "sure-gamble"]);
    const before = snapshot(s);
    s = siphon(s);
    s = choose(s, "code-siphon-search");
    s = choose(s, "choose-card:magnum-opus-1");
    s = finish(s);
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "runner.tags": 1,
      "cards.magnum-opus-1.zone": {
        from: "runner:stack",
        to: "runner:installed",
      },
    });
    expect(s.cards["magnum-opus-1"]!.faceup).toBe(true);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.deck).toContain(AGENDA);
  });

  it("with two ice protecting R&D, Magnum Opus costs 0, not less: the reduction of 6 cannot make the cost negative (CR 1.16.2a)", () => {
    let s = game(2, [], ["magnum-opus", "sure-gamble"]);
    const credits = s.runner.credits;
    s = siphon(s);
    s = choose(s, "code-siphon-search");
    s = choose(s, "choose-card:magnum-opus-1");
    s = finish(s);
    expect(s.runner.installed).toContain("magnum-opus-1");
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.tags).toBe(1);
  });
});

describe("Code Siphon's install over the memory limit (CR 8.5.6c, 3.9.3b, 8.5.16c)", () => {
  it("the Runner must trash an installed program to make room for Battering Ram, has no tag while doing so, and takes it once the install is done", () => {
    let s = game(1, ["sage", "magnum-opus"], ["battering-ram", "corroder"]);
    // Set directly: enough credits to install Sage (4) and Magnum Opus (5)
    // first; how the Runner came by them is not what this test is about.
    s.runner.credits = 12;
    s = runnerInstall(s, "sage-1");
    s = runnerInstall(s, "magnum-opus-1");
    // Sage and Magnum Opus use 4 MU, the Runner's whole limit.
    expect(s.runner.memoryLimit).toBe(4);
    s = siphon(s);
    s = choose(s, "code-siphon-search");
    s = choose(s, "choose-card:battering-ram-1");
    // Battering Ram needs 2 MU: the Runner must trash first, and may not
    // stop before making room (CR 8.5.6c, 3.9.3b).
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["choose-card:sage-1", "choose-card:magnum-opus-1"]),
    );
    // The install is not complete, so the tag is not yet taken.
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).not.toContain("battering-ram-1");
    const before = snapshot(s);
    s = choose(s, "choose-card:magnum-opus-1");
    // Enough room now: the Runner may trash more, or stop (CR 8.5.6c).
    s = choose(s, "choose-cards-done");
    s = finish(s);
    expectStateDelta(before, s, {
      // 5, 3 less for the one ice.
      "runner.credits": -2,
      "runner.tags": 1,
      "cards.battering-ram-1.zone": { to: "runner:installed" },
      "cards.magnum-opus-1.zone": {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
    expect(s.runner.installed).toContain("sage-1");
    expect(s.runner.scoreArea).toEqual([]);
  });
});

describe("Code Siphon's search may find nothing (CR 8.7.2b, 8.7.2e, 8.7.4)", () => {
  it("only programs may be found, the Runner may find none, and then nothing is installed, R&D is still not breached and the Runner takes 1 tag", () => {
    let s = game(0, [], ["gordian-blade", "corroder", "sure-gamble"]);
    const before = snapshot(s);
    const stack = s.runner.deck.length;
    s = siphon(s);
    s = choose(s, "code-siphon-search");
    const ids = optionIds(s);
    expect(ids).toEqual(
      expect.arrayContaining([
        "choose-card:gordian-blade-1",
        "choose-card:corroder-1",
      ]),
    );
    // An event can never be installed, so it cannot be found (CR 8.7.2b).
    expect(ids).not.toContain("choose-card:sure-gamble-1");
    s = choose(s, "choose-cards-done");
    s = finish(s);
    expectStateDelta(before, s, { "runner.tags": 1 });
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.deck.length).toBe(stack);
    expect(s.runner.installed).toEqual([]);
    // The search replaced the breach: Breaking News is not accessed.
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.deck).toContain(AGENDA);
  });
});

describe("declining Code Siphon's search: R&D is breached as normal (CR 6.7.4c, 6.9.5b)", () => {
  it("the Runner breaches R&D and steals Breaking News, takes no tag and installs nothing", () => {
    let s = game(0, [], ["gordian-blade", "corroder"]);
    const before = snapshot(s);
    s = siphon(s);
    s = choose(s, "code-siphon-decline");
    s = finish(s);
    expectStateDelta(before, s, {
      "cards.breaking-news-1.zone": { from: "corp:rd", to: "runner:score" },
    });
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).toEqual([]);
  });
});
