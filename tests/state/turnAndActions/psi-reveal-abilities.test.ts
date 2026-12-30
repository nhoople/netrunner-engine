/**
 * What the cards that watch secretly spent credits do once both bids are
 * revealed (CR 10.14.5): each is an ability of its own, resolved in the
 * checkpoint after the reveal and before the psi game's outcome
 * (CR 10.14.6c, 10.3.5). Set directly: the credit pools, for the setup.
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
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const LAB = "hyoubu-research-facility";

const bids = (s: GameState, runner: number, corp: number): GameState => {
  s = step(s, { type: "psi_runner_bid", amount: runner });
  return step(s, { type: "psi_corp_bid", amount: corp });
};

/** HQ holds two copies of Cerebral Cast; the assets are in remotes and the Runner has just run Archives. */
function labs(rezzed: string[], assets = [LAB]): GameState {
  let s = newGame({
    hq: [...assets, "cerebral-cast", "cerebral-cast"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s.corp.credits = 20;
  for (const id of assets) s = corpInstall(s, `${id}-1`, "new");
  s = passRun(
    act(toRunnerAction(s), { type: "basic_run", serverId: "archives" }),
  );
  for (const id of rezzed) s = rez(s, id);
  s = toCorpAction(endTurn(s));
  s.corp.credits = 20;
  return s;
}

describe("abilities that watch secretly spent credits", () => {
  it("Fumiko Yamamori: Plascrete Carapace may prevent the damage while the run Caprice Nisei ends is still on (CR 10.14.5, 10.14.6c)", () => {
    let s = newGame({
      hq: ["fumiko-yamamori", "caprice-nisei", "ice-wall"],
      grip: ["plascrete-carapace", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10;
    s = rez(corpInstall(s, "fumiko-yamamori-1", "new"), "fumiko-yamamori-1");
    s = rez(
      corpInstall(s, "caprice-nisei-1", { root: "hq" }),
      "caprice-nisei-1",
    );
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "plascrete-carapace-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => Boolean(x.psi));
    s = bids(s, 1, 0);

    expect(s.pendingDamage).toBeTruthy();
    expect(s.run?.attackedServerId).toBe("hq");

    const grip = s.runner.hand.length;
    s = act(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(s.run).toBeFalsy();
  });

  it("the Corp orders Hyoubu Research Facility and Fumiko Yamamori, both before Cerebral Cast's outcome (CR 9.2.8d, 10.14.5)", () => {
    let s = labs([`${LAB}-1`, "fumiko-yamamori-1"], [LAB, "fumiko-yamamori"]);
    s = play(s, "cerebral-cast-1");
    const before = s.corp.credits;
    const grip = s.runner.hand.length;
    s = bids(s, 0, 2);
    const fumiko = s.pendingChoice!.options.find((o) =>
      /Fumiko/.test(o.label),
    )!;
    expect(s.pendingChoice!.chooser).toBe("corp");
    s = act(s, { type: "choose_option", optionId: fumiko.id });
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(s.corp.credits).toBe(before - 2 + 2);
    // Only now the outcome: the Runner picks core damage or a tag.
    expect(s.pendingChoice!.chooser).toBe("runner");
  });

  it("with only the Runner spending, the Corp is not asked to order anything: Fumiko Yamamori does 1 damage and Hyoubu Research Facility has nothing to gain (CR 9.6.5, 9.12.2b)", () => {
    let s = labs([`${LAB}-1`, "fumiko-yamamori-1"], [LAB, "fumiko-yamamori"]);
    s = play(s, "cerebral-cast-1");
    const before = s.corp.credits;
    const grip = s.runner.hand.length;
    s = bids(s, 1, 0);
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(s.corp.credits).toBe(before);
    // Already the outcome: the Runner picks core damage or a tag.
    expect(s.pendingChoice!.chooser).toBe("runner");
  });

  it("Fumiko Yamamori does nothing when both players spend the same (CR 10.14.5)", () => {
    let s = labs(["fumiko-yamamori-1"], ["fumiko-yamamori"]);
    s = play(s, "cerebral-cast-1");
    const grip = s.runner.hand.length;
    s = bids(s, 1, 1);
    expect(s.pendingDamage).toBeFalsy();
    expect(s.runner.hand).toHaveLength(grip);
  });

  it("while unrezzed neither does anything (CR 9.1.8)", () => {
    let s = labs([], [LAB, "fumiko-yamamori"]);
    s = play(s, "cerebral-cast-1");
    const before = s.corp.credits;
    const grip = s.runner.hand.length;
    s = bids(s, 0, 2);
    expect(s.runner.hand).toHaveLength(grip);
    expect(s.corp.credits).toBe(before - 2);
    expect(s.pendingChoice!.chooser).toBe("runner");
  });

  it("Hyoubu Research Facility gains only from the first reveal each turn (CR 9.3.2b)", () => {
    let s = labs([`${LAB}-1`]);
    s = bids(play(s, "cerebral-cast-1"), 0, 2);
    s = answerCast(s);
    s = play(s, "cerebral-cast-2");
    const before = s.corp.credits;
    s = bids(s, 0, 2);
    expect(s.corp.credits).toBe(before - 2);
  });

  it("Hyoubu Research Facility rezzed after the turn's first reveal gains nothing from the second (CR 9.3.2b, 9.6.5c)", () => {
    let s = labs([]);
    s = bids(play(s, "cerebral-cast-1"), 0, 2);
    s = answerCast(s);
    s = rez(s, `${LAB}-1`);
    s = play(s, "cerebral-cast-2");
    const before = s.corp.credits;
    s = bids(s, 0, 2);
    expect(s.corp.credits).toBe(before - 2);
  });
});

describe("Peer Review", () => {
  it("Hyoubu Institute's credit for the reveal comes before the 7 credits (CR 9.11.3, 10.3.5)", () => {
    let s = newGame({
      corpIdentity: "hyoubu-institute-absolute-clarity",
      hq: ["peer-review", "hedge-fund", "hedge-fund"],
      grip: ["pad-tap"],
    });
    s = runnerInstall(toRunnerAction(s), "pad-tap-1");
    s = toCorpAction(endTurn(s));
    s.corp.credits = 10;
    s = play(s, "peer-review-1");
    const before = s.corp.credits;
    // One card stays hidden, then PAD Tap sees the turn's first gain.
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    expect(s.pendingChoice?.sourceId).toBe("pad-tap-1");
    expect(s.corp.credits).toBe(before + 1);
  });
});

/** The Runner answers Cerebral Cast's "1 core damage or 1 tag" with the tag. */
function answerCast(s: GameState): GameState {
  const tag = s.pendingChoice!.options.find((o) => /tag/i.test(o.label))!;
  return act(s, { type: "choose_option", optionId: tag.id });
}
