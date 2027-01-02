/**
 * The choices cards give about bad publicity: who is asked, what each option
 * says, and what it does (CR 1.15.2, 10.6.1).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";
import { giveTags } from "../../../src/state/keywordsAndCredits/tags.js";

const ACTION = "corp.takeAction";
/** The option whose id names this card, or is this id. */
const optionById = (s: GameState, id: string): Action => {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(id));
  expect(option, `${id} can be chosen`).toBeDefined();
  return { type: "choose_option", optionId: option!.id };
};

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const corpIdentity = "the-outfit-family-owned-and-operated";

/** Who is asked, and what each option says. */
const asked = (s: GameState) => ({
  chooser: s.pendingChoice?.chooser,
  labels: s.pendingChoice?.options.map(({ label }) => label),
});
const answer = (s: GameState, label: string) => {
  const option = s.pendingChoice!.options.find((o) => o.label === label)!;
  return act(s, { type: "choose_option", optionId: option.id });
};
/** The Corp has `n` bad publicity; how it was taken is not the subject. */
const withBadPublicity = (s: GameState, n: number) => {
  s.corp.badPublicity = n;
  return s;
};

describe("The All-Seeing I: the Runner may remove 1 bad publicity to keep their resources (CR 1.15.2, 10.6.1)", () => {
  function played(taken: number): GameState {
    let s = newGame({ hq: ["the-all-seeing-i"], grip: ["kati-jones"] });
    s = toCorpAction(runnerInstall(endTurn(s), "kati-jones-1"));
    s.runner.tags = 1; // how the Runner became tagged is not the subject
    return play(withBadPublicity(s, taken), "the-all-seeing-i-1");
  }

  it("asks the Runner, and removing 1 of 2 leaves 1 and keeps the resource", () => {
    let s = played(2);
    expect(asked(s)).toEqual({
      chooser: "runner",
      labels: ["Remove 1 bad publicity", "Trash all installed resources"],
    });
    s = answer(s, "Remove 1 bad publicity");
    expect(s.corp.badPublicity).toBe(1);
    expect(s.runner.installed).toContain("kati-jones-1");
  });

  it("trashes the resource when the Runner does not, and the bad publicity stays", () => {
    const s = answer(played(2), "Trash all installed resources");
    expect(s.corp.badPublicity).toBe(2);
    expect(s.runner.discardPile).toContain("kati-jones-1");
  });
});

describe("Luana Campos: the Corp may host 1 bad publicity as its turn begins (CR 10.6.1)", () => {
  function turnBegins(): GameState {
    let s = newGame({ hq: ["luana-campos"], corpIdentity });
    s = rez(corpInstall(s, "luana-campos-1", "new"), "luana-campos-1");
    return toTurnBeginChoice(withBadPublicity(endTurn(s), 2), "corp");
  }

  it("asks the Corp; hosting 1 gains 3 credits and draws 1 card", () => {
    let s = turnBegins();
    const { credits, hand } = s.corp;
    expect(asked(s)).toEqual({
      chooser: "corp",
      labels: ["Host 1 bad publicity; gain 3¢ and draw 1", "Decline"],
    });
    s = answer(s, "Host 1 bad publicity; gain 3¢ and draw 1");
    expect(s.corp.badPublicity).toBe(1);
    expect(s.cards["luana-campos-1"]!.badPublicityCounters).toBe(1);
    expect(s.corp.credits).toBe(credits + 3);
    expect(s.corp.hand.length).toBeGreaterThan(hand.length);
  });

  it("changes nothing when the Corp declines", () => {
    let s = turnBegins();
    const { credits } = s.corp;
    s = answer(s, "Decline");
    expect(s.corp.badPublicity).toBe(2);
    expect(s.corp.credits).toBe(credits);
  });
});

describe("Witness Tampering: the Corp removes up to 2 bad publicity (CR 1.15.2, 10.6.1)", () => {
  function played(taken: number): GameState {
    const s = withBadPublicity(newGame({ hq: ["witness-tampering"] }), taken);
    return play(s, "witness-tampering-1");
  }

  it("asks the Corp how many, up to 2, and removes that many", () => {
    let s = played(3);
    expect(asked(s)).toEqual({
      chooser: "corp",
      labels: [
        "Remove 0 bad publicity",
        "Remove 1 bad publicity",
        "Remove 2 bad publicity",
      ],
    });
    s = answer(s, "Remove 2 bad publicity");
    expect(s.corp.badPublicity).toBe(1);
  });

  it("offers no more than the Corp has", () => {
    expect(asked(played(1)).labels).toEqual([
      "Remove 0 bad publicity",
      "Remove 1 bad publicity",
    ]);
  });
});

describe("Profiteering: the Corp takes up to 3 bad publicity for 5 credits each (CR 1.15.2, 10.6.1)", () => {
  function scored(): GameState {
    return installAndScore(
      newGame({ hq: ["profiteering"], corpIdentity }),
      "profiteering-1",
    );
  }

  it("asks the Corp how many, and says what each number gains", () => {
    expect(asked(scored())).toEqual({
      chooser: "corp",
      labels: [
        "Take no bad publicity",
        "Take 1 bad publicity — gain 5¢",
        "Take 2 bad publicity — gain 10¢",
        "Take 3 bad publicity — gain 15¢",
      ],
    });
  });

  it("taking none takes none and gains nothing", () => {
    let s = scored();
    const { credits, badPublicity } = s.corp;
    s = answer(s, "Take no bad publicity");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.badPublicity).toBe(badPublicity);
    expect(s.corp.credits).toBe(credits);
  });
});

describe("Tallie Perrault: the Runner may give 1 bad publicity and take 1 tag (CR 8.6.7h)", () => {
  it("asks the Runner, who may decline and change nothing", () => {
    let s = newGame({ hq: ["witness-tampering"], grip: ["tallie-perrault"] });
    s = toCorpAction(runnerInstall(endTurn(s), "tallie-perrault-1"));
    s = answer(
      play(withBadPublicity(s, 1), "witness-tampering-1"),
      "Remove 0 bad publicity",
    );
    s = walk(s, (x) => !!x.pendingChoice);
    expect(asked(s)).toEqual({
      chooser: "runner",
      labels: ["Give the Corp 1 bad publicity and take 1 tag", "Decline"],
    });
    const { credits } = s.corp;
    s = answer(s, "Decline");
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.badPublicity).toBe(1);
    expect(s.runner.tags).toBe(0);
  });

  /** The Corp plays Freelancer with the Runner tagged, and Tallie Perrault and Daily Casts installed. */
  function freelancer(): GameState {
    let s = newGame({
      hq: ["freelancer"],
      grip: ["tallie-perrault", "daily-casts"],
    });
    s = runnerInstall(endTurn(s), "tallie-perrault-1");
    s = toCorpAction(runnerInstall(s, "daily-casts-1"));
    giveTags(s, 1, "test");
    return play(s, "freelancer-1");
  }
  /** Freelancer trashes this resource and no second one; on to the next choice or the Corp's next action. */
  function trashing(id: string): GameState {
    let s = freelancer();
    s = step(s, optionById(s, id));
    s = step(s, optionById(s, "decline"));
    return walk(s, (x) => !!x.pendingChoice || x.timingKey === ACTION);
  }

  it("asks nothing when Freelancer trashed Tallie Perrault before it was trashed itself (CR 8.6.7f, 9.6.5b)", () => {
    const s = trashing("tallie-perrault-1");
    expect(s.cards["tallie-perrault-1"]!.zone).toBe("runner:heap");
    expect(s.pendingChoice).toBeFalsy();
    expect([s.corp.badPublicity ?? 0, s.runner.tags]).toEqual([0, 1]);
  });

  it("asks when Freelancer trashed another resource", () => {
    const s = trashing("daily-casts-1");
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:heap");
    expect(asked(s).labels).toContain("Decline");
  });
});
