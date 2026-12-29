/**
 * Choices that link and counters bring, and what each answer does: Security
 * Chip, Rex Campaign and Reconstruction Contract. The field check
 * (docs/field-check.md) named the settings that no test caught.
 *
 * Credits, tags, link and bad publicity are set directly, since how the
 * players got them is not what the tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  effectiveBreakerStrength,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { setLink } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const optionIds = (s: GameState) =>
  s.pendingChoice?.options.map((o) => o.id) ?? [];
/** The action by which a seat answers with one option, or undefined. */
const answer = (s: GameState, optionId: string) =>
  legalActions(s).find(
    (a) => a.type === "choose_option" && a.optionId === optionId,
  );

describe("Security Chip: 1 icebreaker or any number of cloud icebreakers get +1 strength for each link (CR 1.2.1, 9.10.1)", () => {
  const BREAKERS = ["corroder-1", "creeper-1", "zu-13-key-master-1"];
  /** Security Chip is trashed in a run on HQ, with 2 link. */
  function chipUsed(): GameState {
    let s = newGame({
      grip: ["security-chip", "corroder", "creeper", "zu-13-key-master"],
      stack: Array<string>(8).fill("sure-gamble"),
    });
    s = endTurn(s);
    s.runner.credits = 20;
    s.runner.clicks = 6;
    for (const id of [...BREAKERS, "security-chip-1"]) s = runnerInstall(s, id);
    setLink(s, 2);
    const use = (now: GameState) =>
      legalActions(now).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "security-chip-1",
      );
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), (now) =>
      Boolean(use(now)),
    );
    return act(s, use(s)!);
  }
  const gains = (before: GameState, after: GameState) =>
    BREAKERS.map(
      (id) =>
        effectiveBreakerStrength(after, id) -
        effectiveBreakerStrength(before, id),
    );

  it("the Runner chooses among the cloud group and each icebreaker, and must choose one", () => {
    const s = chipUsed();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual([
      "sc-clouds",
      ...BREAKERS.map((id) => `sc:${id}`),
    ]);
    const one = takeOffer(s, "sc:corroder-1");
    expect(gains(s, one)).toEqual([2, 0, 0]);
  });

  it.each([
    [
      "both",
      ["choose-card:creeper-1", "choose-card:zu-13-key-master-1"],
      [0, 2, 2],
    ],
    ["one", ["choose-card:zu-13-key-master-1", "choose-cards-done"], [0, 0, 2]],
    ["none", ["choose-cards-done"], [0, 0, 0]],
  ] as const)(
    "%s of the cloud icebreakers may be chosen, by the Runner",
    (_, picks, expected) => {
      const s = chipUsed();
      const asked = takeOffer(s, "sc-clouds");
      expect(asked.pendingChoice?.chooser).toBe("runner");
      expect(optionIds(asked)).toEqual([
        "choose-card:creeper-1",
        "choose-card:zu-13-key-master-1",
        "choose-cards-done",
      ]);
      const after = picks.reduce((now, id) => takeOffer(now, id), asked);
      expect(gains(s, after)).toEqual(expected);
    },
  );
});

describe("Rex Campaign, emptied, asks the Corp, and removes 1 bad publicity of the Corp's 3 (CR 10.6.1, 10.9.1)", () => {
  it("the Corp chooses, and 2 bad publicity are left", () => {
    let s = newGame({ hq: ["rex-campaign"] });
    s = rez(corpInstall(s, "rex-campaign-1", "new"), "rex-campaign-1");
    s = toCorpAction(endTurn(endTurn(s)));
    s = toCorpAction(endTurn(endTurn(s)));
    s.corp.badPublicity = 3;
    s = toTurnBeginChoice(endTurn(s), "corp");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(answer(s, "gain-5")).toBeDefined();
    const after = takeOffer(s, "remove-bp");
    expect(after.corp.badPublicity).toBe(2);
    expect(after.cards["rex-campaign-1"]?.zone).toBe("corp:archives");
  });
});

describe("Reconstruction Contract: when the Runner suffers meat damage, the Corp may place 1 advancement counter on it (CR 1.18.3, 10.4)", () => {
  const CONTRACT = "reconstruction-contract-1";
  /** Scorched Earth has done its 4 meat damage. */
  function burnt(): GameState {
    let s = newGame({
      hq: ["reconstruction-contract", "scorched-earth"],
      grip: Array<string>(5).fill("sure-gamble"),
      stack: Array<string>(8).fill("sure-gamble"),
    });
    s = rez(corpInstall(s, CONTRACT, "new"), CONTRACT);
    s = toCorpAction(endTurn(endTurn(s)));
    s.runner.tags = 1;
    s.corp.credits = 10;
    return walk(play(s, "scorched-earth-1"), (now) =>
      optionIds(now).includes("accept"),
    );
  }

  it("the Corp is asked, and accepting places 1", () => {
    const s = burnt();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(takeOffer(s, "accept").cards[CONTRACT]?.advancementCounters).toBe(1);
  });

  it("the Corp may decline, and none is placed", () => {
    const s = burnt();
    expect(answer(s, "decline")).toBeDefined();
    const after = act(s, answer(s, "decline")!);
    expect(after.cards[CONTRACT]?.advancementCounters ?? 0).toBe(0);
    expect(after.corp.credits).toBe(s.corp.credits);
  });
});
