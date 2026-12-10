/**
 * An agenda a swap moves into the Corp's score area is not scored
 * (CR 1.17.3e), so its "when you score" ability does not fire. Exchange of
 * Information swaps an agenda in the Corp's score area with one in the
 * Runner's (CR 8.8.4): Hostile Takeover, stolen by the Runner, comes back
 * to the Corp without its 7 credits and bad publicity. The control scores
 * Hostile Takeover normally.
 *
 * Every step is a legal action through the game builder
 * (tests/helpers/game.ts); only the Runner's tag is set directly.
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
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

const HT = "hostile-takeover-1";
const MERGER = "merger-1";
const EOI = "exchange-of-information-1";
/**
 * The default Corp identity (Precision Design) adds a card from Archives
 * whenever the Corp scores; this one has no ability on scoring or on a gray
 * ops operation, so only the agendas and Exchange of Information act here.
 */
const IDENTITY = "weyland-consortium-building-a-better-world";

/**
 * The Corp scores Merger (no "when scored" text), installs Hostile Takeover
 * in a new remote, and the Runner runs that remote and steals it. Returns
 * the state at the Corp's next action, Exchange of Information in HQ.
 */
function htStolenMergerScored(): GameState {
  let s = newGame({
    hq: ["merger", "hostile-takeover", "exchange-of-information"],
    corpIdentity: IDENTITY,
  });
  s = installAndScore(s, MERGER);
  s = toCorpAction(s);
  s = corpInstall(s, HT, "new");
  const remote = serverOf(s, HT);
  s = toRunnerAction(endTurn(s));
  s = act(s, { type: "basic_run", serverId: remote });
  s = passRun(s);
  s = toCorpAction(endTurn(s));
  return s;
}

describe("Exchange of Information swapping Hostile Takeover into the Corp's score area (CR 1.17.3e, 8.8.4)", () => {
  it("setup: Merger is in the Corp's score area and Hostile Takeover in the Runner's", () => {
    const s = htStolenMergerScored();
    expect(s.corp.scoreArea).toContain(MERGER);
    expect(s.runner.scoreArea).toContain(HT);
  });

  it("Hostile Takeover swapped into the Corp's score area is not scored: the Corp gains no 7 credits and takes no bad publicity (CR 1.17.3e)", () => {
    let s = htStolenMergerScored();
    // The tag only makes Exchange of Information playable ("Play only if
    // the Runner is tagged."); how the Runner got it is not what this test
    // is about.
    s.runner.tags = 1;
    const before = snapshot(s);
    s = play(s, EOI);
    // Pass the window after the action: anything the swap set off has
    // resolved by the Corp's next action.
    s = toCorpAction(s);

    // The two agendas trade score areas at once (CR 8.8.4).
    expectStateDelta(before, s, {
      "corp.scoreArea": { from: [MERGER], to: [HT] },
      "runner.scoreArea": { from: [HT], to: [MERGER] },
      "corp.clicks": -1,
    });
    // Exchange of Information costs 0; Hostile Takeover was not scored, so
    // "gain 7[credit] and take 1 bad publicity" does not happen.
    expect(s.corp.credits, "Corp credits").toBe(before.corp.credits);
    expect(s.corp.badPublicity ?? 0, "Corp bad publicity").toBe(
      before.corp.badPublicity ?? 0,
    );
  });

  it("control: the Corp scoring Hostile Takeover gains 7 credits and takes 1 bad publicity (CR 1.17.3)", () => {
    let s = newGame({ hq: ["hostile-takeover"], corpIdentity: IDENTITY });
    s = corpInstall(s, HT, "new");
    s = advance(s, HT);
    s = advance(s, HT);
    const before = snapshot(s);
    s = score(s, HT);
    s = toCorpAction(s);

    expect(s.corp.scoreArea).toEqual([HT]);
    expectStateDelta(before, s, { "corp.credits": 7 });
    expect(s.corp.badPublicity ?? 0, "Corp bad publicity").toBe(
      (before.corp.badPublicity ?? 0) + 1,
    );
  });
});
