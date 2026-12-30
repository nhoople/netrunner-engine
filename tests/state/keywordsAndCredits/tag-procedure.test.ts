/**
 * The one place that gives and removes tags (CR 10.5): what it counts, whose
 * avoiding and removing it is, and when a tag is taken while another ability
 * waits for the next checkpoint (CR 9.9.4d, 10.3.5).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import {
  giveTags,
  removeTags,
} from "../../../src/state/keywordsAndCredits/tags.js";
import {
  conditionsNoted,
  noteInlineConditional,
} from "../../../src/state/triggers/inlineConditionalHooks.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";
const JESMINDER = "jesminder-sareen-girl-behind-the-curtain";

/** How many times this turn the Runner avoided or removed tags. */
const avoided = (s: GameState) =>
  s.turn.timesRunnerAvoidedOrRemovedTagsThisTurn ?? 0;

/**
 * The Runner's action phase, with PAD Campaign rezzed. `prevents` is Qianju
 * PT's 1 tag, still to be used.
 */
function runnerTurn(
  prevents = 0,
  board: { runnerIdentity?: string; grip?: string[] } = {},
): GameState {
  let s = newGame({ hq: ["pad-campaign"], ...board });
  s = rez(corpInstall(s, PAD, "new"), PAD);
  s = toRunnerAction(endTurn(s));
  if (prevents > 0) s.runner.tagsPreventedNextTime = prevents;
  return s;
}

/** An ability that gains the Corp 1 credit became pending: it waits for a checkpoint. */
function noteCorpGain(s: GameState): void {
  noteInlineConditional(s, {
    cardId: PAD,
    abilityKey: "test-gain",
    controller: "corp",
    mandatory: true,
    effect: fx.gainCredits("corp", 1),
    logLine: "PAD Campaign becomes pending",
  });
}

describe("what is counted (CR 10.5.1)", () => {
  it("the tags taken this turn add up over two givings (CR 10.5.1)", () => {
    const s = runnerTurn();
    giveTags(s, 1, PAD);
    giveTags(s, 2, PAD);
    expect(s.turn.tagsGivenThisTurn).toBe(3);
    expect(s.runner.tags).toBe(3);
  });

  it("the tags removed this turn add up over two removals (CR 10.5.1)", () => {
    const s = runnerTurn();
    giveTags(s, 3, PAD);
    expect(removeTags(s, 1, "runner")).toBe(1);
    expect(removeTags(s, "all", "runner")).toBe(2);
    expect(s.turn.tagsRemovedThisTurn).toBe(3);
    expect(s.runner.tags).toBe(0);
  });

  it("giving 0 tags does not happen: it is not the first time Qianju PT waits for (CR 9.12.2b)", () => {
    const s = runnerTurn(1);
    giveTags(s, 0, PAD);
    expect(s.runner.tagsPreventedNextTime).toBe(1);
    expect(s.turn.tagsOrNetDamageWouldThisTurn ?? 0).toBe(0);
    giveTags(s, 1, PAD);
    expect(s.runner.tags).toBe(0);
    expect(s.turn.tagsOrNetDamageWouldThisTurn).toBe(1);
  });
});

describe("who avoided or removed a tag (CR 9.9.5, 1.14.5)", () => {
  it("Dorm Computer's prevention avoids the tags once (CR 9.9.5)", () => {
    let s = runnerTurn(0, { grip: ["dorm-computer"] });
    s = toRunnerAction(runnerInstall(s, "dorm-computer-1"));
    s = act(s, {
      type: "use_paid_ability",
      cardId: "dorm-computer-1",
      abilityId: "dorm-computer-run",
    });
    s = takeOffer(s, "run:hq");
    expect(s.run?.attackedServerId).toBe("hq");
    giveTags(s, 2, PAD);
    expect(s.runner.tags).toBe(0);
    expect(avoided(s)).toBe(1);
  });

  it("Qianju PT avoids 1 tag of 1 (CR 9.9.5)", () => {
    const s = runnerTurn(1);
    giveTags(s, 1, PAD);
    expect(s.runner.tags).toBe(0);
    expect(avoided(s)).toBe(1);
  });

  it("control: with nothing that prevents it, no tag is avoided (CR 9.9.5)", () => {
    const s = runnerTurn();
    giveTags(s, 1, PAD);
    expect(s.runner.tags).toBe(1);
    expect(avoided(s)).toBe(0);
  });

  it.each([
    [2, 2, "each avoid one of 2 tags"],
    [1, 1, "leave Qianju PT nothing to avoid when there is only 1"],
  ])(
    "of %i tags in a run, Jesminder Sareen and Qianju PT avoid %i: they %s (CR 9.9.7a)",
    (tags, times) => {
      const s = startRunAt(
        runnerTurn(1, { runnerIdentity: JESMINDER }),
        "hq",
        "movement",
        null,
      );
      giveTags(s, tags, PAD);
      expect(s.runner.tags).toBe(0);
      expect(avoided(s)).toBe(times);
    },
  );

  it("Breaking News has the Runner remove its tags, and Witch Hunt has the Corp remove them (CR 1.14.5)", () => {
    for (const [defId, times] of [
      ["breaking-news", 1],
      ["witch-hunt", 0],
    ] as const) {
      const s = runnerTurn();
      s.runner.tags = 2;
      putCard(s, defId, "corp:score", { id: `${defId}-1` });
      const r = evalEffect(
        { state: s, sourceId: `${defId}-1` },
        fx.do({ kind: "remove_tags", amount: 2 }),
      );
      expect(r.ok).toBe(true);
      expect(s.runner.tags).toBe(0);
      expect(avoided(s), defId).toBe(times);
    }
  });
});

describe("an ability that waits for the next checkpoint while tags are given (CR 9.9.4d, 10.3.5)", () => {
  it("with nothing prevented, the tag is taken and the ability goes on waiting (CR 9.9.6a, 10.3.5)", () => {
    const s = runnerTurn();
    const credits = s.corp.credits;
    noteCorpGain(s);
    giveTags(s, 1, PAD);
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(credits);
    expect(conditionsNoted(s)).toBe(true);
  });

  it("with Decoy to use and nothing prevented, the ability goes on waiting while the Runner may use it (CR 9.9.4, 10.3.5)", () => {
    const s = toRunnerAction(
      runnerInstall(runnerTurn(0, { grip: ["decoy"] }), "decoy-1"),
    );
    const credits = s.corp.credits;
    noteCorpGain(s);
    giveTags(s, 1, PAD);
    expect(s.pendingTags?.remaining).toBe(1);
    expect(s.corp.credits).toBe(credits);
    expect(conditionsNoted(s)).toBe(true);
  });

  it("once a tag is prevented the ability resolves first, and with nothing to ask the other tag is then taken (CR 9.9.4d)", () => {
    const s = runnerTurn(1);
    const credits = s.corp.credits;
    noteCorpGain(s);
    giveTags(s, 2, PAD);
    expect(s.corp.credits).toBe(credits + 1);
    expect(s.pendingTags ?? null).toBeNull();
    expect(s.runner.tags).toBe(1);
  });
});

describe("Mr. Stone does 1 meat damage whenever the Runner takes tags (CR 9.6.4b)", () => {
  /** The Runner's action phase, with a card in the grip that takes 1 tag as it is installed. */
  function withStone(rezzed: boolean): GameState {
    let s = newGame({
      hq: ["mr-stone"],
      grip: ["jarogniew-mercs", "sure-gamble", "diesel", "easy-mark"],
    });
    s.corp.credits = 20; // rezzing is not the subject
    s = corpInstall(s, "mr-stone-1", "new");
    if (rezzed) s = rez(s, "mr-stone-1");
    return toRunnerAction(endTurn(s));
  }
  const takeTag = (s: GameState) =>
    toRunnerAction(runnerInstall(s, "jarogniew-mercs-1"));

  it("rezzed, it does the damage and asks nobody (CR 10.4.1)", () => {
    const before = withStone(true);
    const s = takeTag(before);
    expect(s.runner.tags).toBe(1);
    // Jarogniew Mercs was installed and 1 card trashed.
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 2);
    expect(s.runner.discardPile).toHaveLength(1);
  });

  it("unrezzed, it does none (CR 9.1.7)", () => {
    const before = withStone(false);
    const s = takeTag(before);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expect(s.runner.discardPile).toHaveLength(0);
  });

  it("two takings before one checkpoint are two instances: 2 damage (CR 9.6.4b)", () => {
    const s = withStone(true);
    giveTags(s, 1, PAD);
    giveTags(s, 1, PAD);
    const cards = s.runner.hand.length;
    // The next action's checkpoint resolves both.
    const after = toCorpAction(endTurn(s));
    expect(after.runner.tags).toBe(2);
    expect(after.runner.hand).toHaveLength(cards - 2);
  });
});
