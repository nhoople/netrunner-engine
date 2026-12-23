/**
 * TL-rulings batch g: swaps between the two score areas (CR 8.8.4c).
 *
 * Written from the rules and the printed text only:
 *
 * - Exchange of Information: "Play only if the Runner is tagged. Swap an
 *   agenda in your score area with an agenda in the Runner's score area."
 * - CR 10.3.1c: "If the agendas in either player's score area total 7 or
 *   more agenda points, that player wins the game." A checkpoint follows
 *   each resolved instruction (CR 9.3.4, 10.3), so a swap that brings the
 *   Corp to 7 points ends the game at once, before anything else happens.
 * - CR 3.2.3: "Agendas are active in the Corp's score area. Agendas are
 *   inactive in the Runner's score area unless the agenda's card text
 *   specifies otherwise."
 * - Remote Data Farm: "Your maximum hand size is increased by 2." Active
 *   only in the Corp's score area (CR 3.2.3).
 * - Global Food Initiative (3 points): "Global Food Initiative is worth 1
 *   fewer agenda point while in the Runner's score area." Its text says so,
 *   so this ability applies in the Runner's score area (CR 3.2.3).
 * - CR 5.5.3a: "Players begin the game with a maximum hand size of five
 *   cards." CR 5.6.3a: "The Corp discards cards to reach their maximum hand
 *   size." (The identity used here, NBN: Making News, does not change it.)
 *
 * Every game is set up by legal actions (tests/helpers/game.ts): the Corp
 * installs, advances and scores its agendas, the Runner runs a remote and
 * steals the agenda installed there, and the Corp plays Exchange of
 * Information.
 */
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

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const EXCHANGE = "exchange-of-information-1";
/** Extra cards for HQ, so it holds more than 5 cards at the end of a turn. */
const HEDGE_FUNDS = ["hedge-fund", "hedge-fund", "hedge-fund"];

/**
 * The Corp (NBN: Making News, which changes neither hand size nor points)
 * scores each agenda in `corpScores`, in order; the Runner steals each
 * agenda in `runnerSteals`, each installed alone in a new remote on the
 * Corp's first turn. `hqExtra` is dealt into HQ as well. Returns the Corp's next action with Exchange of
 * Information in HQ and the Runner tagged.
 */
function board(
  corpScores: string[],
  runnerSteals: string[],
  hqExtra: string[] = [],
): GameState {
  let s = newGame({
    hq: [...runnerSteals, ...corpScores, "exchange-of-information", ...hqExtra],
    corpIdentity: "nbn-making-news",
  });
  // Credits are not what these tests are about: enough to advance.
  s.corp.credits = 40;
  const remotes = runnerSteals.map((defId) => {
    s = corpInstall(s, `${defId}-1`, "new");
    return serverOf(s, `${defId}-1`);
  });
  for (const defId of corpScores) s = installAndScore(s, `${defId}-1`);
  s = toRunnerAction(s);
  for (const remote of remotes) {
    s = act(s, { type: "basic_run", serverId: remote });
    s = passRun(s);
  }
  for (const defId of runnerSteals) {
    if (!s.runner.scoreArea.includes(`${defId}-1`)) {
      throw new Error(`the Runner did not steal ${defId}`);
    }
  }
  // Exchange of Information needs the Runner tagged; how the tag got there
  // is not what these tests are about.
  s.runner.tags = 1;
  return toCorpAction(s);
}

/**
 * Play Exchange of Information and swap `corpAgenda` with `runnerAgenda`.
 * With one agenda in each score area there is one swap to make and no
 * choice opens; the test checks the score areas afterwards.
 */
function exchange(
  s: GameState,
  corpAgenda: string,
  runnerAgenda: string,
): GameState {
  s = play(s, EXCHANGE);
  if (!s.pendingChoice) return s;
  const option = s.pendingChoice?.options.find(
    (o) => o.id.includes(corpAgenda) && o.id.includes(runnerAgenda),
  );
  if (!option) {
    throw new Error(
      `no option swaps ${corpAgenda} and ${runnerAgenda}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/** Score points as the Runner and the spectator see them. */
function points(s: GameState) {
  const runnerView = getPublicView(s, "runner");
  const spectator = getPublicView(s, "spectator");
  return {
    corp: runnerView.opponent.scorePoints,
    runner: runnerView.self.scorePoints,
    spectatorCorp: spectator.self.scorePoints,
    spectatorRunner: spectator.opponent.scorePoints,
  };
}

describe("A swap between score areas that brings the Corp to 7 points wins at the next checkpoint (CR 10.3.1c, 8.8.4)", () => {
  const scored = () =>
    board(["vanity-project", "hostile-takeover"], ["global-food-initiative"]);

  it("control: the Corp has 5 points (Vanity Project 4, Hostile Takeover 1), the Runner 2 (Global Food Initiative, 1 fewer in their area), and the game goes on", () => {
    const s = scored();
    expect(s.done).toBe(false);
    expect(points(s)).toEqual({
      corp: 5,
      runner: 2,
      spectatorCorp: 5,
      spectatorRunner: 2,
    });
  });

  it("swapping Hostile Takeover for Global Food Initiative gives the Corp 4 + 3 = 7 points: the Corp wins at once, and both seats see it", () => {
    const s = exchange(
      scored(),
      "hostile-takeover-1",
      "global-food-initiative-1",
    );
    expect(s.corp.scoreArea).toContain("global-food-initiative-1");
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    for (const viewer of ["runner", "corp", "spectator"] as const) {
      const view = getPublicView(s, viewer);
      expect(view.done, `${viewer} sees the game over`).toBe(true);
      expect(view.winner, `${viewer} sees the Corp win`).toBe("corp");
    }
  });

  it("control: swapping Vanity Project instead gives the Corp 1 + 3 = 4 and the Runner 4: nobody wins and the game goes on", () => {
    const s = exchange(
      scored(),
      "vanity-project-1",
      "global-food-initiative-1",
    );
    expect(s.done).toBe(false);
    expect(s.winner).toBeNull();
    expect(points(s)).toEqual({
      corp: 4,
      runner: 4,
      spectatorCorp: 4,
      spectatorRunner: 4,
    });
  });
});

describe("An agenda swapped into the other score area works as its text says there (CR 3.2.3)", () => {
  it("Global Food Initiative swapped into the Corp's score area is worth its full 3 points; the Runner loses only the 2 it was worth there", () => {
    let s = board(["hostile-takeover"], ["global-food-initiative"]);
    expect(points(s)).toMatchObject({ corp: 1, runner: 2 });
    s = exchange(s, "hostile-takeover-1", "global-food-initiative-1");
    expect(s.corp.scoreArea).toEqual(["global-food-initiative-1"]);
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(points(s)).toEqual({
      corp: 3,
      runner: 1,
      spectatorCorp: 3,
      spectatorRunner: 1,
    });
  });

  // TL-rulings finding: after Remote Data Farm is swapped into the Runner's
  // score area the Corp's maximum hand size stays 7 (both views) and the
  // Corp keeps 6 cards at the end of its turn; it must drop to 5 because the
  // agenda is inactive there, CR 3.2.3, 4.3.6, 5.6.3a.
  it.skip("Remote Data Farm swapped into the Runner's score area no longer raises the Corp's maximum hand size: 7 before, 5 after, and the Corp discards to 5 at the end of its turn (filed, area 11)", () => {
    let s = board(["remote-data-farm"], ["hostile-takeover"], HEDGE_FUNDS);
    expect(getPublicView(s, "corp").self.maxHandSize, "control").toBe(7);
    s = exchange(s, "remote-data-farm-1", "hostile-takeover-1");
    expect(s.runner.scoreArea).toContain("remote-data-farm-1");
    expect(getPublicView(s, "corp").self.maxHandSize).toBe(5);
    expect(getPublicView(s, "runner").opponent.maxHandSize).toBe(5);
    expect(getPublicView(s, "spectator").self.maxHandSize).toBe(5);
    // The Runner's own maximum is not raised either: the ability is
    // inactive in the Runner's score area.
    expect(getPublicView(s, "runner").self.maxHandSize).toBe(
      getPublicView(board([], []), "runner").self.maxHandSize,
    );
    const hand = s.corp.hand.length;
    expect(hand, "control: more than 5 cards in HQ").toBeGreaterThan(5);
    s = endTurn(s);
    expect(s.corp.hand.length).toBe(5);
  });

  it("control: Remote Data Farm left in the Corp's score area keeps the Corp's maximum hand size at 7 at the end of its turn", () => {
    let s = board(["remote-data-farm"], ["hostile-takeover"], HEDGE_FUNDS);
    const hand = s.corp.hand.length;
    expect(hand).toBeGreaterThan(5);
    expect(hand).toBeLessThanOrEqual(7);
    s = endTurn(s);
    expect(s.corp.hand.length).toBe(hand);
  });

  // TL-rulings finding: after Remote Data Farm is swapped into the Corp's
  // score area the Corp's maximum hand size stays 5; it must be 7 because the
  // agenda is active there, CR 3.2.3, 4.3.6.
  it.skip("Remote Data Farm swapped from the Runner's score area into the Corp's raises the Corp's maximum hand size from 5 to 7 (filed, area 11)", () => {
    let s = board(["hostile-takeover"], ["remote-data-farm"]);
    expect(getPublicView(s, "corp").self.maxHandSize, "control").toBe(5);
    s = exchange(s, "hostile-takeover-1", "remote-data-farm-1");
    expect(s.corp.scoreArea).toContain("remote-data-farm-1");
    expect(getPublicView(s, "corp").self.maxHandSize).toBe(7);
    expect(getPublicView(s, "runner").opponent.maxHandSize).toBe(7);
  });
});
