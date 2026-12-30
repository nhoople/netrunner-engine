/**
 * More tag cases (CR 10.5): removing a tag the Runner does not have, trashing
 * several resources at once beside Jarogniew Mercs, and what happens while a
 * tag is about to be taken and some or all of it is prevented (CR 9.9).
 * Written from the Comprehensive Rules and the printed cards alone.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ANALYTICS = "net-analytics-1";
const DAILY = "daily-casts-1";
const DECOY = "decoy-1";
const DECOY_2 = "decoy-2";
const GALLERY = "thunder-art-gallery-1";
const HOME = "no-one-home-1";
const JUDGE = "zealous-judge-1";
const KATI = "kati-jones-1";
const MERCS = "jarogniew-mercs-1";
const PAPARAZZI = "paparazzi-1";

const INSTALLED = "runner:installed";
const HEAP = "runner:heap";

const REMOVE_TAG = { type: "basic_remove_tag" } as const;

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/** The listed use of `cardId`'s paid ability, if there is one. */
const abilityOf = (s: GameState, cardId: string): Action | undefined =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

/** Use `cardId`'s paid ability, which must be listed now. */
function use(s: GameState, cardId: string): GameState {
  const ability = abilityOf(s, cardId);
  expect(ability, `${cardId}'s ability is listed`).toBeDefined();
  return act(s, ability!);
}

/** Pick the open choice's one option that names `what` in its id. */
function pick(s: GameState, what: string): GameState {
  const found = s.pendingChoice?.options.filter((o) => o.id.includes(what));
  if (found?.length !== 1) {
    throw new Error(
      `pick: ${found?.length} options name ${what} (${s.pendingChoice?.options.map((o) => o.id).join(", ")})`,
    );
  }
  return step(s, { type: "choose_option", optionId: found[0]!.id });
}

/** Resolve the open trace, if one is, with neither player spending credits (CR 10.8). */
function nobodySpends(s: GameState): GameState {
  if (!s.trace) return s;
  s = step(s, { type: "boost_trace", credits: 0 });
  s = step(s, { type: "spend_link", amount: 0 });
  return step(s, { type: "resolve_trace" });
}

/** The Runner uses nothing more: the tags still about to be taken are taken. */
function takeTheTags(s: GameState): GameState {
  const accept = legalActions(s).find((a) => a.type === "accept_tags");
  return accept ? act(s, accept) : s;
}

/** Trash No One Home; nobody spends on its trace[0], which is unsuccessful (CR 10.8.4). */
function useHome(s: GameState): GameState {
  s = use(s, HOME);
  while (s.trace || s.pendingChoice?.sourceId === HOME) {
    if (s.trace) {
      s = nobodySpends(s);
      continue;
    }
    // With only tags about to be taken, there is one thing to choose.
    const { options } = s.pendingChoice!;
    expect(options).toHaveLength(1);
    s = step(s, { type: "choose_option", optionId: options[0]!.id });
  }
  expect(zoneOf(s, HOME)).toBe(HEAP);
  return s;
}

describe("a tagged Runner with no tag may still spend [click] and 2 credits to remove one, and none is removed (CR 10.5.2, 10.5.4, 1.2.4)", () => {
  /**
   * The Runner's second turn with 10 credits: Net Analytics is rezzed,
   * Thunder Art Gallery and `resources` are installed, and Daily Casts and
   * Jarogniew Mercs are in the grip. `informant` hosts MCA Informant on Kati.
   */
  function runnerTurn(
    resources: readonly string[],
    informant = false,
  ): GameState {
    let s = newGame({
      hq: ["net-analytics", "mca-informant"],
      grip: [
        "thunder-art-gallery",
        "paparazzi",
        "kati-jones",
        "daily-casts",
        "jarogniew-mercs",
      ],
    });
    s = endTurn(rez(corpInstall(s, ANALYTICS, "new"), ANALYTICS));
    s.runner.credits = 10; // the price of the installs is not the subject
    for (const id of [GALLERY, ...resources]) s = runnerInstall(s, id);
    s = toCorpAction(endTurn(s));
    if (informant) {
      s = play(s, "mca-informant-1");
      if (s.pendingChoice) s = pick(s, KATI);
      expect(s.cards["mca-informant-1"]!.hostId).toBe(KATI);
    }
    s = toRunnerAction(s);
    s.runner.credits = 10; // the same
    expect(s.runner.tags).toBe(0);
    return s;
  }

  /** The action is taken for its full price, and no card answers it. */
  function expectNothingRemoved(s: GameState): GameState {
    expect(legalActions(s)).toContainEqual(REMOVE_TAG);
    const { before, state } = takeListed(s, REMOVE_TAG);
    expectStateDelta(before, state, {
      "runner.credits": -2,
      "runner.clicks": -1,
    });
    expect(state.runner.tags).toBe(0);
    expect(state.pendingChoice).toBeFalsy();
    // No choice opens before the Runner's next action, or this throws.
    const next = toRunnerAction(state);
    expect(next.runner.tags).toBe(0);
    expect(next.corp.hand).toHaveLength(before.corp.hand.length);
    expect(next.runner.hand).toEqual(before.runner.hand);
    return next;
  }

  it("with Paparazzi installed the action costs the click and 2 credits, the Runner still has 0 tags, and neither Thunder Art Gallery nor Net Analytics answers (CR 10.5.4, 1.2.4)", () => {
    expectNothingRemoved(runnerTurn([PAPARAZZI]));
  });

  it("with MCA Informant on Kati Jones the action is the same: the additional tag is not one that can be removed (CR 10.5.4, 1.2.4)", () => {
    const s = expectNothingRemoved(runnerTurn([KATI], true));
    expect(zoneOf(s, "mca-informant-1")).not.toBe("corp:archives");
    expect(legalActions(s)).toContainEqual(REMOVE_TAG);
  });

  it("removing no tag is not the first tag removed this turn: Thunder Art Gallery and Net Analytics answer a real tag removed after it (CR 10.5.1, 9.6.5c)", () => {
    let s = expectNothingRemoved(runnerTurn([PAPARAZZI]));
    s = toRunnerAction(runnerInstall(s, MERCS));
    expect(s.runner.tags).toBe(1);
    s = takeListed(s, REMOVE_TAG).state;
    expect(s.runner.tags).toBe(0);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe(GALLERY);
    s = declineOffer(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(ANALYTICS);
  });

  it("control: with no tag, no Paparazzi and no MCA Informant, the action is not listed and is refused (CR 10.5.4)", () => {
    const s = runnerTurn([KATI]);
    expect(legalActions(s)).not.toContainEqual(REMOVE_TAG);
    expect(applyAction(s, REMOVE_TAG).ok).toBe(false);
  });
});

describe("The All-Seeing I trashes every resource at once, and Jarogniew Mercs cannot be trashed beside another (CR 1.2.2, 9.12.2a)", () => {
  /** The Runner installs `resources` in this order, then the Corp plays The All-Seeing I. */
  function allSeeing(resources: readonly string[]): GameState {
    let s = newGame({
      hq: ["the-all-seeing-i"],
      grip: ["daily-casts", "jarogniew-mercs"],
    });
    s = endTurn(s);
    for (const id of resources) s = runnerInstall(s, id);
    s = toCorpAction(endTurn(s));
    expect(s.runner.tags).toBe(1); // from installing Jarogniew Mercs
    for (const id of resources) expect(zoneOf(s, id)).toBe(INSTALLED);
    s = play(s, "the-all-seeing-i-1");
    // The Corp has no bad publicity for the Runner to remove.
    if (s.pendingChoice) s = pick(s, "trash-resources");
    expect(zoneOf(s, "the-all-seeing-i-1")).toBe("corp:archives");
    return s;
  }

  it("with Daily Casts installed before Jarogniew Mercs, Daily Casts is trashed and Jarogniew stays (CR 1.2.2, 9.12.2a)", () => {
    const s = allSeeing([DAILY, MERCS]);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, MERCS)).toBe(INSTALLED);
  });

  it("control: with Jarogniew Mercs installed first, it is the same (CR 1.2.2, 9.12.2a)", () => {
    const s = allSeeing([MERCS, DAILY]);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, MERCS)).toBe(INSTALLED);
  });

  it("control: Jarogniew Mercs alone is trashed (CR 1.19.1)", () => {
    expect(zoneOf(allSeeing([MERCS]), MERCS)).toBe(HEAP);
  });
});

describe("Freelancer: the Corp chooses up to 2 resources, then both are trashed at once (CR 1.15.2, 9.12.2a, 1.2.2)", () => {
  const ALL = [DAILY, KATI, MERCS];

  /** `resources` are installed in this order, and the Corp has just played Freelancer. */
  function freelancer(resources: readonly string[]): GameState {
    let s = newGame({
      hq: ["freelancer"],
      grip: ["daily-casts", "jarogniew-mercs", "kati-jones"],
    });
    s = endTurn(s);
    for (const id of resources) s = runnerInstall(s, id);
    s = toCorpAction(endTurn(s));
    expect(s.runner.tags).toBe(1); // from installing Jarogniew Mercs
    s = step(s, { type: "play_operation", cardId: "freelancer-1" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }

  /** The Corp chooses `first`, nothing is trashed yet, then `second`. */
  function chooseTwo(s: GameState, first: string, second: string): GameState {
    const before = [...s.runner.installed];
    s = pick(s, first);
    expect(s.runner.installed).toEqual(before);
    expect(s.pendingChoice?.chooser).toBe("corp");
    return toCorpAction(pick(s, second));
  }

  for (const [first, second] of [
    [MERCS, DAILY],
    [DAILY, MERCS],
  ] as const) {
    it(`choosing ${first} and then ${second}: nothing is trashed before the second choice, then Daily Casts is trashed and Jarogniew Mercs stays (CR 1.15.2, 1.2.2)`, () => {
      const s = chooseTwo(freelancer([DAILY, MERCS]), first, second);
      expect(zoneOf(s, DAILY)).toBe(HEAP);
      expect(zoneOf(s, MERCS)).toBe(INSTALLED);
    });

    it(`choosing ${first} and then ${second} with Kati Jones installed too: only Daily Casts is trashed (CR 1.15.2, 1.2.2)`, () => {
      const s = chooseTwo(freelancer(ALL), first, second);
      expect(zoneOf(s, DAILY)).toBe(HEAP);
      expect(zoneOf(s, MERCS)).toBe(INSTALLED);
      expect(zoneOf(s, KATI)).toBe(INSTALLED);
    });
  }

  it("choosing Daily Casts and Kati Jones trashes both, once both are chosen (CR 1.15.2, 9.12.2a)", () => {
    const s = chooseTwo(freelancer(ALL), DAILY, KATI);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(zoneOf(s, MERCS)).toBe(INSTALLED);
  });

  it('control: the Corp may stop after one: only Daily Casts is trashed (Freelancer: "up to 2"; CR 1.15.2)', () => {
    const s = toCorpAction(declineOffer(pick(freelancer(ALL), DAILY)));
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, MERCS)).toBe(INSTALLED);
  });

  it('control: the Corp may choose none, and nothing is trashed (Freelancer: "up to 2"; CR 1.15.2)', () => {
    const s = toCorpAction(declineOffer(freelancer(ALL)));
    for (const id of ALL) expect(zoneOf(s, id)).toBe(INSTALLED);
    expect(zoneOf(s, "freelancer-1")).toBe("corp:archives");
  });
});

/**
 * The Corp's second turn: `corpCards` are installed and rezzed, the Runner
 * has Paparazzi (tagged with 0 tags, so Big Brother can be played and Zealous
 * Judge rezzed) and `resources` installed, and Daily Casts in the grip.
 */
function taggedByPaparazzi(
  corpCards: readonly string[],
  resources: readonly string[],
): GameState {
  const defId = (id: string) => id.replace(/-\d+$/, "");
  let s = newGame({
    hq: ["big-brother", ...corpCards.map(defId)],
    grip: ["paparazzi", "daily-casts", ...resources.map(defId)],
  });
  s.corp.credits = 20; // rezzing and using the cards is not the subject
  for (const id of corpCards) s = corpInstall(s, id, "new");
  s = endTurn(s);
  s.runner.credits = 20; // nor is installing them
  s = runnerInstall(s, PAPARAZZI);
  for (const id of corpCards) s = rez(s, id);
  for (const id of resources) s = runnerInstall(s, id);
  s = toCorpAction(endTurn(s));
  expect(s.runner.tags).toBe(0);
  return s;
}

describe("tags that No One Home prevents were avoided, so cards that watch for it answer (CR 9.9.5)", () => {
  /** Big Brother's 2 tags are about to be taken, and No One Home prevents them. */
  const preventAll = (s: GameState) => useHome(play(s, "big-brother-1"));

  it("Thunder Art Gallery lets the Runner install Daily Casts for 1 less (CR 9.9.5)", () => {
    let s = preventAll(taggedByPaparazzi([], [HOME, GALLERY]));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe(GALLERY);
    const credits = s.runner.credits;
    s = toCorpAction(takeOffer(takeOffer(s, "Install a card"), "Daily"));
    expect(zoneOf(s, DAILY)).toBe(INSTALLED);
    expect(s.runner.credits).toBe(credits - 2);
    expect(s.runner.tags).toBe(0);
  });

  it("Net Analytics lets the Corp draw 1 card, once for the 2 tags (CR 9.9.5)", () => {
    let s = preventAll(taggedByPaparazzi([ANALYTICS], [HOME]));
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(ANALYTICS);
    const cards = s.corp.hand.length;
    // No second draw is offered before the Corp's next action, or this throws.
    s = toCorpAction(takeOffer(s));
    expect(s.corp.hand).toHaveLength(cards + 1);
    expect(s.runner.tags).toBe(0);
  });

  it("control: when the Runner does not use No One Home the 2 tags are taken, and neither card answers (CR 9.9.5)", () => {
    let s = taggedByPaparazzi([ANALYTICS], [HOME, GALLERY]);
    s = play(s, "big-brother-1");
    expect(abilityOf(s, HOME)).toBeDefined();
    s = toCorpAction(takeTheTags(s));
    expect(s.runner.tags).toBe(2);
    expect(zoneOf(s, HOME)).toBe(INSTALLED);
  });
});

describe("Jesminder Sareen prevents 1 of 2 tags, and Thunder Art Gallery answers while the other is about to be taken (CR 9.9.4c, 9.9.4d, 10.3.5)", () => {
  /**
   * Jesminder accesses Ghost Branch with 2 advancement counters and the Corp
   * gives 2 tags. Returns the first point where something is asked after that.
   */
  function twoTags(gallery: boolean): GameState {
    let s = newGame({
      runnerIdentity: "jesminder-sareen-girl-behind-the-curtain",
      hq: ["ghost-branch"],
      grip: ["thunder-art-gallery", "decoy"],
    });
    const ghost = "ghost-branch-1";
    s = corpInstall(s, ghost, "new");
    s = endTurn(advance(advance(s, ghost), ghost));
    if (gallery) s = toRunnerAction(runnerInstall(s, GALLERY));
    s.runner.credits = 5; // enough for Decoy; the pool is not the subject
    s = step(s, { type: "basic_run", serverId: serverOf(s, ghost) });
    s = walk(s, (x) => !!x.pendingChoice);
    expect(s.pendingChoice!.chooser).toBe("corp");
    expect(s.pendingChoice!.sourceId).toBe(ghost);
    return takeOffer(s);
  }

  it("control: without Thunder Art Gallery the Runner takes 1 tag of the 2 (CR 9.9.6a)", () => {
    const s = toRunnerAction(takeTheTags(twoTags(false)));
    expect(s.runner.tags).toBe(1);
  });

  it("the Runner is offered the install before any tag is taken (CR 9.9.4d, 10.3.5)", () => {
    const s = twoTags(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe(GALLERY);
    expect(s.runner.tags).toBe(0);
  });

  it("the Runner installs Decoy with it, uses Decoy on the other tag, and ends with 0 tags (CR 9.9.4d)", () => {
    let s = twoTags(true);
    s = takeOffer(takeOffer(s, "Install a card"), "Decoy");
    expect(zoneOf(s, DECOY)).toBe(INSTALLED);
    expect(s.runner.credits).toBe(5); // Decoy costs 1, lowered by 1
    expect(s.runner.tags).toBe(0);
    s = toRunnerAction(takeTheTags(use(s, DECOY)));
    expect(zoneOf(s, DECOY)).toBe(HEAP);
    expect(s.runner.tags).toBe(0);
  });

  it("control: a Runner who installs nothing takes the other tag (CR 9.9.6a)", () => {
    const s = toRunnerAction(takeTheTags(declineOffer(twoTags(true))));
    expect(zoneOf(s, DECOY)).toBe("runner:grip");
    expect(s.runner.tags).toBe(1);
  });
});

describe("a tag already prevented can be prevented again while the instruction is imminent (CR 9.9.7a, 9.9.7b)", () => {
  /** Zealous Judge is giving 1 tag, and the Runner has 2 Decoys and `others`. */
  const oneTag = (others: readonly string[] = [], corp = [JUDGE]) =>
    use(taggedByPaparazzi(corp, [DECOY, DECOY_2, ...others]), JUDGE);

  it("after the first Decoy the second is still listed, and using it leaves the Runner with 0 tags (CR 9.9.7a, 9.9.7d)", () => {
    let s = use(oneTag(), DECOY);
    expect(zoneOf(s, DECOY)).toBe(HEAP);
    expect(abilityOf(s, DECOY_2)).toBeDefined();
    s = toCorpAction(takeTheTags(use(s, DECOY_2)));
    expect(zoneOf(s, DECOY_2)).toBe(HEAP);
    expect(s.runner.tags).toBe(0);
  });

  it("control: the Runner may pass after the first Decoy: 0 tags, and the second Decoy stays and is no longer listed (CR 9.2.9c, 9.9.7d)", () => {
    const s = toCorpAction(takeTheTags(use(oneTag(), DECOY)));
    expect(s.runner.tags).toBe(0);
    expect(zoneOf(s, DECOY_2)).toBe(INSTALLED);
    expect(abilityOf(s, DECOY_2)).toBeUndefined();
  });

  it("the second Decoy avoids no tag, so Net Analytics lets the Corp draw only for the first (CR 9.9.5)", () => {
    let s = use(oneTag([], [JUDGE, ANALYTICS]), DECOY);
    expect(s.pendingChoice?.sourceId).toBe(ANALYTICS);
    const cards = s.corp.hand.length;
    s = takeOffer(s);
    expect(s.corp.hand).toHaveLength(cards + 1);
    s = takeTheTags(use(s, DECOY_2));
    expect(zoneOf(s, DECOY_2)).toBe(HEAP);
    expect(s.pendingChoice).toBeFalsy();
    // No second draw is offered before the Corp's next action, or this throws.
    s = toCorpAction(s);
    expect(s.corp.hand).toHaveLength(cards + 1);
    expect(s.runner.tags).toBe(0);
  });

  it("control: once No One Home prevents all tags there is no tag left to change, and no Decoy is listed (CR 9.9.7b)", () => {
    let s = oneTag([HOME]);
    expect(abilityOf(s, DECOY)).toBeDefined();
    s = useHome(s);
    expect(abilityOf(s, DECOY)).toBeUndefined();
    expect(abilityOf(s, DECOY_2)).toBeUndefined();
    s = toCorpAction(s);
    expect(s.runner.tags).toBe(0);
    expect(zoneOf(s, DECOY)).toBe(INSTALLED);
    expect(zoneOf(s, DECOY_2)).toBe(INSTALLED);
  });
});

describe("Qianju PT prevents 1 tag the first time the Runner would take tags until their next turn begins (CR 9.9.5a, 9.9.6a)", () => {
  /**
   * The Runner's second turn has begun with Qianju PT, Paparazzi and Kati
   * Jones installed, and they lost [click] to Qianju PT or declined.
   */
  function turnTwo(loseClick: boolean): GameState {
    let s = newGame({
      hq: ["zealous-judge", "big-brother", "big-brother", "snatch-and-grab"],
      grip: ["qianju-pt", "paparazzi", "kati-jones", "jarogniew-mercs"],
    });
    s.corp.credits = 20; // rezzing and using the cards is not the subject
    s = endTurn(corpInstall(s, JUDGE, "new"));
    s.runner.credits = 20; // nor is installing them
    s = rez(runnerInstall(s, PAPARAZZI), JUDGE);
    s = runnerInstall(runnerInstall(s, "qianju-pt-1"), KATI);
    s = toTurnBeginChoice(s, "runner");
    s = toRunnerAction(loseClick ? takeOffer(s) : declineOffer(s));
    expect(s.runner.clicks).toBe(loseClick ? 3 : 4);
    expect(s.runner.tags).toBe(0);
    return s;
  }
  const corpTurn = (loseClick: boolean) =>
    toCorpAction(endTurn(turnTwo(loseClick)));
  const judge = (s: GameState) => toCorpAction(takeTheTags(use(s, JUDGE)));
  const bigBrother = (s: GameState, copy: 1 | 2) =>
    toCorpAction(takeTheTags(play(s, `big-brother-${copy}`)));

  it("on the Corp's next turn an effect that gives 1 tag gives none, and the next one gives 1 (CR 9.9.5a, 9.9.6a)", () => {
    let s = judge(corpTurn(true));
    expect(s.runner.tags).toBe(0);
    s = judge(s);
    expect(s.runner.tags).toBe(1);
  });

  it("on the Corp's next turn Big Brother's 2 tags are 1 the first time, and 2 the second time (CR 9.9.5a, 9.9.6a)", () => {
    let s = bigBrother(corpTurn(true), 1);
    expect(s.runner.tags).toBe(1);
    s = bigBrother(s, 2);
    expect(s.runner.tags).toBe(3);
  });

  it("control: a Runner who did not lose [click] takes the tag (CR 1.16.11a)", () => {
    expect(judge(corpTurn(false)).runner.tags).toBe(1);
  });

  it('it covers the Runner\'s own turn too: installing Jarogniew Mercs gives no tag ("from now until your next turn begins"; CR 9.9.6a)', () => {
    const s = toRunnerAction(takeTheTags(runnerInstall(turnTwo(true), MERCS)));
    expect(zoneOf(s, MERCS)).toBe(INSTALLED);
    expect(s.runner.tags).toBe(0);
  });

  it("control: unused, it ends as the Runner's next turn begins: installing Jarogniew Mercs then gives 1 tag (CR 9.6.13b)", () => {
    let s = toTurnBeginChoice(turnTwo(true), "runner");
    s = toRunnerAction(declineOffer(s));
    expect(s.runner.clicks).toBe(4);
    s = toRunnerAction(takeTheTags(runnerInstall(s, MERCS)));
    expect(s.runner.tags).toBe(1);
  });

  /** Snatch and Grab's trace[3] succeeds and the Corp chooses Kati Jones. */
  function snatchKati(loseClick: boolean): GameState {
    let s = step(corpTurn(loseClick), {
      type: "play_operation",
      cardId: "snatch-and-grab-1",
    });
    while (s.trace || s.pendingChoice?.chooser === "corp") {
      s = s.trace ? nobodySpends(s) : pick(s, KATI);
    }
    return s;
  }

  it("while it would prevent the tag, the Runner cannot take 1 tag to save Kati Jones from Snatch and Grab, and Kati is trashed (CR 1.16.1b)", () => {
    let s = snatchKati(true);
    const listed = legalActions(s).flatMap((a) =>
      a.type === "choose_option" ? [a.optionId] : [],
    );
    expect(listed).not.toContain("snatch-take-tag");
    if (s.pendingChoice) s = pick(s, "snatch-allow");
    s = toCorpAction(s);
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(s.runner.tags).toBe(0);
  });

  it("control: with nothing to prevent it, the Runner takes 1 tag and Kati Jones stays (CR 1.16.11a)", () => {
    const s = toCorpAction(pick(snatchKati(false), "snatch-take-tag"));
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(s.runner.tags).toBe(1);
  });
});
