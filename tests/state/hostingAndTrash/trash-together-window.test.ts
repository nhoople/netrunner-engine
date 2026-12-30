/**
 * One instruction that trashes several cards gives the Runner one chance to
 * modify it, before any of them leaves (CR 9.9.4, 9.12.2a): Fall Guy
 * may save whichever of them the Runner likes.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameEvent, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { ofKind } from "../../helpers/events.js";
import { trashCardsTogether } from "../../../src/state/hostingAndTrash/trash.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walkAndTake } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ARMITAGE = "armitage-codebusting-1";
const DAILY = "daily-casts-1";
const FALL_GUY = "fall-guy-1";
const FALL_GUY_2 = "fall-guy-2";
const KATI = "kati-jones-1";
const PAPARAZZI = "paparazzi-1";
const GEIST = "armand-geist-walker-tech-lord";

const INSTALLED = "runner:installed";
const HEAP = "runner:heap";

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/** Fall Guy's interrupt, if it is listed now; its other ability gains 2 credits. */
const saveWith = (s: GameState, id = FALL_GUY) =>
  s.pendingTrashPrevent
    ? legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === id,
      )
    : undefined;

function save(s: GameState, id = FALL_GUY): GameState {
  const ability = saveWith(s, id);
  expect(ability, `${id} can prevent the trash`).toBeDefined();
  return act(s, ability!);
}

/** The Runner lets the trash they are asked about go ahead. */
function pass(s: GameState): GameState {
  const accept = legalActions(s).find(
    (a) => a.type === "accept_installed_trash",
  );
  expect(accept, "the Runner is asked about a trash").toBeDefined();
  return act(s, accept!);
}

/** `resources` are installed, the Runner is tagged, and the Corp plays `operation`. */
function corpPlays(operation: string, resources: readonly string[]): GameState {
  const all = [PAPARAZZI, ...resources];
  let s = newGame({
    hq: [operation],
    grip: all.map((id) => id.replace(/-\d+$/, "")),
  });
  s = endTurn(s);
  s.runner.credits = 20; // installing them is not the subject
  s.runner.clicks = all.length;
  for (const id of all) s = runnerInstall(s, id);
  s = toCorpAction(endTurn(s));
  return step(s, { type: "play_operation", cardId: `${operation}-1` });
}

function pick(s: GameState, id: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(id));
  expect(option, `${id} can be chosen`).toBeDefined();
  return step(s, { type: "choose_option", optionId: option!.id });
}

describe("Freelancer trashes two resources with one instruction, and Fall Guy may answer for either (CR 1.15.2, 9.9.4)", () => {
  const chosen = (first: string, second: string, resources: string[]) =>
    pick(pick(corpPlays("freelancer", resources), first), second);
  const three = [KATI, DAILY, FALL_GUY];

  it("each seat sees which other resource is about to be trashed (CR 1.15.2a, 10.2.3b)", () => {
    const s = chosen(KATI, DAILY, three);
    expect(s.pendingTrashPrevent!.cardId).toBe(KATI);
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const shown = engineIdView(s, seat).pendingTrashPrevent;
      expect(shown!.withCardIds, seat).toEqual([DAILY]);
    }
  });

  it("neither resource has left while Fall Guy can still be used (CR 1.15.2)", () => {
    const s = chosen(KATI, DAILY, three);
    expect(saveWith(s)).toBeDefined();
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, DAILY)).toBe(INSTALLED);
  });

  it("Fall Guy saves the first resource chosen, and the second is trashed (CR 9.9.4)", () => {
    const s = toCorpAction(save(chosen(KATI, DAILY, three)));
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, FALL_GUY)).toBe(HEAP);
  });

  it("the Runner may pass on the first and save the second with Fall Guy instead (CR 1.15.2, 9.9.4)", () => {
    let s = pass(chosen(KATI, DAILY, three));
    expect(zoneOf(s, KATI)).toBe(INSTALLED); // trashed together, so not yet
    s = toCorpAction(save(s));
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(zoneOf(s, DAILY)).toBe(INSTALLED);
  });

  it("when Fall Guy is one of the two chosen, it may still save the other (CR 1.15.2, 9.12.2a)", () => {
    for (const [first, second] of [
      [KATI, FALL_GUY],
      [FALL_GUY, KATI],
    ] as const) {
      const s = toCorpAction(save(chosen(first, second, three)));
      expect(zoneOf(s, KATI)).toBe(INSTALLED);
      expect(zoneOf(s, FALL_GUY)).toBe(HEAP);
    }
  });

  it("two Fall Guys save both resources (CR 9.9.4)", () => {
    let s = chosen(KATI, DAILY, [...three, FALL_GUY_2]);
    s = toCorpAction(save(save(s), FALL_GUY_2));
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, DAILY)).toBe(INSTALLED);
  });

  it("control: the Runner who passes on both loses both and keeps Fall Guy (CR 9.12.2a)", () => {
    const s = toCorpAction(pass(pass(chosen(KATI, DAILY, three))));
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, FALL_GUY)).toBe(INSTALLED);
  });

  it("control: with no Fall Guy nothing is asked and both are trashed (CR 9.12.2a)", () => {
    const s = chosen(KATI, DAILY, [KATI, DAILY]);
    expect(s.pendingTrashPrevent).toBeFalsy();
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
  });
});

describe("The All-Seeing I trashes every resource with one instruction, and Fall Guy may save one of them (CR 9.9.4, 9.12.2a)", () => {
  it.each([
    [KATI, DAILY],
    [DAILY, KATI],
  ])(
    "with %s and %s installed in that order, Fall Guy may save the second (CR 9.9.4)",
    (first, second) => {
      let s = corpPlays("the-all-seeing-i", [first, second, FALL_GUY]);
      s = pick(s, "trash-resources");
      while (s.pendingTrashPrevent?.cardId !== second) {
        s = pass(s);
        expect(zoneOf(s, first)).toBe(INSTALLED);
      }
      s = toCorpAction(save(s));
      expect(zoneOf(s, second)).toBe(INSTALLED);
      expect(zoneOf(s, first)).toBe(HEAP);
      expect(zoneOf(s, FALL_GUY)).toBe(HEAP);
      expect(zoneOf(s, PAPARAZZI)).toBe(HEAP);
    },
  );

  it("control: the Runner who saves nothing loses every resource at once (CR 9.12.2a)", () => {
    let s = corpPlays("the-all-seeing-i", [KATI, DAILY, FALL_GUY]);
    s = pick(s, "trash-resources");
    while (s.pendingTrashPrevent) s = pass(s);
    for (const id of [KATI, DAILY, FALL_GUY, PAPARAZZI]) {
      expect(zoneOf(s, id)).toBe(HEAP);
    }
  });
});

describe("Jarogniew Mercs, which the Corp cannot trash beside another resource (CR 1.2.2)", () => {
  const MERCS = "jarogniew-mercs-1";

  it("The All-Seeing I leaves it out, and looking at the table while Fall Guy can be used changes nothing in the game", () => {
    let s = corpPlays("the-all-seeing-i", [MERCS, KATI, FALL_GUY]);
    s = pick(s, "trash-resources");
    expect(saveWith(s)).toBeDefined();
    const before = structuredClone(s);
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const pending = engineIdView(s, seat).pendingTrashPrevent;
      expect([pending!.cardId, ...pending!.withCardIds]).not.toContain(MERCS);
    }
    expect(s).toEqual(before);
    while (s.pendingTrashPrevent) s = pass(s);
    expect(zoneOf(s, MERCS)).toBe(INSTALLED);
    expect(zoneOf(s, KATI)).toBe(HEAP);
  });
});

describe("a facedown resource is not a resource (CR 8.1.4a)", () => {
  it("The All-Seeing I leaves it installed, and no seat's view names it among the cards about to be trashed (CR 10.2.2a)", () => {
    let s = corpPlays("the-all-seeing-i", [DAILY, KATI, FALL_GUY]);
    s.cards[DAILY]!.faceup = false; // how it was turned is not the subject
    s = pick(s, "trash-resources");
    expect(saveWith(s)).toBeDefined();
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const pending = engineIdView(s, seat).pendingTrashPrevent;
      expect([pending!.cardId, ...pending!.withCardIds]).not.toContain(DAILY);
      expect([pending!.cardId, ...pending!.withCardIds]).toContain(KATI);
    }
    while (s.pendingTrashPrevent) s = pass(s);
    expect(zoneOf(s, DAILY)).toBe(INSTALLED);
    expect(zoneOf(s, KATI)).toBe(HEAP);
  });
});

describe("Sacrificial Clone trashes the Runner's cards with one instruction, and Fall Guy may answer before the next ones (CR 9.1.2, 9.9.4, 9.12.2a)", () => {
  const CLONE = "sacrificial-clone-1";
  const SNARE = "snare-1";

  /** The Runner accesses Snare!, the Corp pays, and Sacrificial Clone answers the damage. */
  function cloneUsed(
    resources: readonly string[],
    runnerIdentity?: string,
  ): GameState {
    const all = [CLONE, ...resources];
    let s = newGame({
      hq: ["snare"],
      grip: [...all.map((id) => id.replace(/-\d+$/, "")), "sure-gamble"],
      stack: ["diesel", "diesel", "diesel", "diesel"],
      ...(runnerIdentity ? { runnerIdentity } : {}),
    });
    s = corpInstall(s, SNARE, "new");
    const server = serverOf(s, SNARE);
    s = endTurn(s);
    s.runner.credits = 20; // installing them is not the subject
    s.runner.clicks = all.length + 1;
    for (const id of all) s = runnerInstall(s, id);
    s = startRun(s, server, "breach", null);
    s = step(s, { type: "access_card", cardId: SNARE });
    const pay = s.pendingChoice?.options.find((o) => /^Pay/.test(o.label));
    s = step(s, { type: "choose_option", optionId: pay!.id });
    const clone = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === CLONE,
    );
    expect(clone, "Sacrificial Clone can prevent the damage").toBeDefined();
    return step(s, clone!);
  }

  it("the credits and tags are still there while Fall Guy can be used, and Fall Guy saves one resource (CR 9.1.2, 9.9.4)", () => {
    let s = cloneUsed([KATI, FALL_GUY]);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(s.runner.credits).toBeGreaterThan(0);
    expect(s.runner.tags).toBe(1);
    s = save(s);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, FALL_GUY)).toBe(HEAP);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.tags).toBe(0);
    expect(s.pendingDamage ?? null).toBeNull();
  });

  it("no one but the Runner sees which grip cards go while Fall Guy can be used (CR 10.2.2a, 10.2.3a)", () => {
    const s = cloneUsed([DAILY, KATI, FALL_GUY]);
    const asked = s.pendingTrashPrevent!.cardId;
    const others = [DAILY, KATI, FALL_GUY].filter((id) => id !== asked);
    for (const seat of ["corp", "runner", "spectator"] as const) {
      const shown = engineIdView(s, seat).pendingTrashPrevent;
      expect([...shown!.withCardIds].sort(), seat).toEqual(others.sort());
    }
  });

  it('Armand "Geist" Walker draws a card for Fall Guy while the window is open, and that card is trashed with the grip (CR 9.9.2)', () => {
    let s = cloneUsed([KATI, FALL_GUY], GEIST);
    const inStack = s.runner.deck.length;
    s = save(s);
    expect(s.runner.deck, "Geist draws for Fall Guy").toHaveLength(inStack - 1);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(s.runner.hand).toEqual([]);
  });

  it("control: with no Fall Guy, everything happens at once (CR 9.12.2a)", () => {
    const s = cloneUsed([KATI]);
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.tags).toBe(0);
  });

  it("Empiricist's tag is given after Sacrificial Clone has removed all tags (CR 9.1.2a)", () => {
    const all = [CLONE, KATI, FALL_GUY];
    let s = newGame({
      hq: ["empiricist"],
      grip: [...all.map((id) => id.replace(/-\d+$/, "")), "sure-gamble"],
    });
    s = corpInstall(s, "empiricist-1", { ice: "hq" });
    s = endTurn(s);
    s.corp.credits = 20; // rezzing is not the subject
    s.runner.credits = 20;
    s.runner.clicks = all.length + 1;
    for (const id of all) s = runnerInstall(s, id);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["empiricist-1"] });
    const useClone = (x: GameState) =>
      walkAndTake(x, (legal) =>
        legal.find((a) => a.type === "use_paid_ability" && a.cardId === CLONE),
      );
    // The first subroutine draws a card and may put one back.
    s = useClone(declineOffer(passRun(s)));
    s = save(s);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.tags).toBe(1);
  });
});

describe("Paper Trail trashes every connection and job resource together (CR 9.9.4, 9.12.2a)", () => {
  /** Paper Trail is scored and its trace succeeds, with Kati Jones, Armitage Codebusting (a job) and `extra` installed. */
  function paperTrail(extra: readonly string[]): {
    state: GameState;
    events: GameEvent[];
  } {
    const all = [KATI, ARMITAGE, ...extra];
    let s = newGame({
      // An identity that asks nothing when an agenda is scored.
      corpIdentity: "the-outfit-family-owned-and-operated",
      hq: ["paper-trail"],
      grip: all.map((id) => id.replace(/-\d+$/, "")),
    });
    s = endTurn(s);
    s.runner.credits = 20; // installing them is not the subject
    s.runner.clicks = all.length;
    for (const id of all) s = runnerInstall(s, id);
    s = toCorpAction(endTurn(s));
    s.corp.credits = 20; // to advance the agenda
    s = corpInstall(s, "paper-trail-1", "new");
    const needed = s.cards["paper-trail-1"]!.advancementRequirement!;
    while ((s.cards["paper-trail-1"]!.advancementCounters ?? 0) < needed) {
      s =
        s.corp.clicks > 0
          ? act(s, { type: "advance", cardId: "paper-trail-1" })
          : toCorpAction(endTurn(s));
    }
    return takeListed(s, { type: "score_agenda", cardId: "paper-trail-1" });
  }

  it("the Corp trashes both: Paper Trail names no other player (CR 1.14.5)", () => {
    const { state, events } = paperTrail([]);
    expect(zoneOf(state, KATI)).toBe(HEAP);
    expect(zoneOf(state, ARMITAGE)).toBe(HEAP);
    const trashed = ofKind(events, "trash_card");
    expect(trashed.map(({ card, by }) => ({ card, by }))).toEqual([
      { card: KATI, by: "corp" },
      { card: ARMITAGE, by: "corp" },
    ]);
  });

  it("Fall Guy may save one of them, and the others are trashed (CR 9.9.4)", () => {
    let s = paperTrail([FALL_GUY]).state;
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, ARMITAGE)).toBe(INSTALLED);
    s = save(s);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, ARMITAGE)).toBe(HEAP);
    expect(zoneOf(s, FALL_GUY)).toBe(HEAP);
  });
});

describe("The Noble Path trashes the grip together (CR 9.12.2a)", () => {
  it("the Runner trashes each card (CR 1.14.5)", () => {
    let s = newGame({ grip: ["the-noble-path", "sure-gamble", "easy-mark"] });
    s = toRunnerAction(endTurn(s));
    const grip = s.runner.hand.filter((id) => id !== "the-noble-path-1");
    const { state, events } = takeListed(s, {
      type: "play_event",
      cardId: "the-noble-path-1",
      serverId: "hq",
    });
    expect(state.runner.hand).toEqual([]);
    const byRunner = ofKind(events, "trash_card").filter(
      (e) => e.by === "runner",
    );
    expect(byRunner.map((e) => e.card)).toEqual(expect.arrayContaining(grip));
  });
});

describe("Guinea Pig trashes the grip as the Runner (CR 1.14.5, 9.12.2a)", () => {
  it("the Runner, whose card it is, trashes each card", () => {
    let s = newGame({ grip: ["guinea-pig", "sure-gamble", "easy-mark"] });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 10; // to play it; not the subject
    const grip = s.runner.hand.filter((id) => id !== "guinea-pig-1");
    const { state, events } = takeListed(s, {
      type: "play_event",
      cardId: "guinea-pig-1",
    });
    expect(state.runner.hand).toEqual([]);
    const byRunner = ofKind(events, "trash_card").filter(
      (e) => e.by === "runner",
    );
    expect(byRunner.map((e) => e.card)).toEqual(expect.arrayContaining(grip));
  });
});

describe("the window on a set trashed together, from its opening to the trash (CR 1.14.5, 9.9.4, 9.12.2a)", () => {
  /** `resources` are installed in the Runner's action phase; the Corp trashes `ids` with one instruction. */
  function corpTrashes(
    resources: readonly string[],
    ids: readonly string[],
    grip: readonly string[] = [],
  ): GameState {
    const s = toRunnerAction(endTurn(newGame({})));
    setZone(s, "runner:grip", []);
    for (const id of resources) {
      putCard(s, id.replace(/-\d+$/, ""), INSTALLED, { id });
    }
    for (const id of grip) {
      putCard(s, id.replace(/-\d+$/, ""), "runner:grip", { id });
    }
    trashCardsTogether(s, ids, { by: "corp", cause: "cost" });
    return s;
  }
  const DUMMY_BOX = "dummy-box-1";
  const accept = (s: GameState) =>
    takeListed(
      s,
      legalActions(s).find((a) => a.type === "accept_installed_trash")!,
    );
  const trashed = (events: GameEvent[]) =>
    ofKind(events, "trash_card").map(({ card, by, cause }) => ({
      card,
      by,
      cause,
    }));

  it("the question and the trash both say that the Corp trashes them, and why (CR 1.14.5)", () => {
    let s = corpTrashes([KATI, DAILY, FALL_GUY], [KATI, DAILY]);
    for (const cardId of [KATI, DAILY]) {
      expect(s.pendingTrashPrevent).toMatchObject({
        cardId,
        by: "corp",
        cause: "cost",
      });
      const passed = accept(s);
      s = passed.state;
      expect(trashed(passed.events)).toEqual(
        cardId === KATI
          ? []
          : [
              { card: KATI, by: "corp", cause: "cost" },
              { card: DAILY, by: "corp", cause: "cost" },
            ],
      );
    }
  });

  it("a Fall Guy of the set that paid with its own trash is no longer one of the cards about to be trashed (CR 1.15.2a)", () => {
    const all = [KATI, FALL_GUY, FALL_GUY_2, DAILY];
    let s = corpTrashes(all, all);
    const others = () =>
      engineIdView(s, "corp").pendingTrashPrevent!.withCardIds;
    expect(others()).toEqual([FALL_GUY, FALL_GUY_2, DAILY]);
    s = save(s); // Fall Guy saves Kati Jones
    // It left as a cost, so it is not asked about and not trashed again.
    expect(s.pendingTrashPrevent!.cardId).not.toBe(FALL_GUY);
    expect(others()).not.toContain(FALL_GUY);
    expect(others()).not.toContain(KATI);
  });

  it("a card of the set that left while the Runner decided is not trashed a second time (CR 9.12.2a)", () => {
    // Asked about Fall Guy first and passed, then it pays for Daily Casts.
    const all = [FALL_GUY, DAILY, KATI, FALL_GUY_2];
    let s = corpTrashes(all, all);
    expect(s.pendingTrashPrevent!.cardId).toBe(FALL_GUY);
    s = pass(s);
    expect(s.pendingTrashPrevent!.cardId).toBe(DAILY);
    s = save(s);
    expect(s.pendingTrashPrevent!.cardId).toBe(KATI);
    expect(engineIdView(s, "corp").pendingTrashPrevent!.withCardIds).toEqual([
      FALL_GUY_2,
    ]);
    expect(s.runner.discardPile.filter((id) => id === FALL_GUY)).toHaveLength(
      1,
    );
    const last = accept(s);
    s = last.state;
    expect(trashed(last.events).map(({ card }) => card)).toEqual([
      KATI,
      FALL_GUY_2,
    ]);
    expect(s.runner.discardPile.filter((id) => id === FALL_GUY)).toHaveLength(
      1,
    );
    expect(zoneOf(s, DAILY)).toBe(INSTALLED);
  });

  it("a named set asks about its own cards only, not about others installed beside them (CR 1.15.2)", () => {
    const s = corpTrashes([KATI, DAILY, ARMITAGE, FALL_GUY], [KATI, DAILY]);
    expect(engineIdView(s, "corp").pendingTrashPrevent!.withCardIds).toEqual([
      DAILY,
    ]);
    const after = pass(pass(s));
    expect(zoneOf(after, ARMITAGE)).toBe(INSTALLED);
    expect(zoneOf(after, FALL_GUY)).toBe(INSTALLED);
  });

  it("after one set is trashed, the next instruction opens a window of its own (CR 9.9.2)", () => {
    const s = pass(
      pass(corpTrashes([KATI, DAILY, ARMITAGE, FALL_GUY], [KATI, DAILY])),
    );
    expect(s.pendingTrashPrevent).toBeFalsy();
    trashCardsTogether(s, [ARMITAGE], { by: "corp", cause: "cost" });
    expect(s.pendingTrashPrevent?.cardId).toBe(ARMITAGE);
    expect(zoneOf(save(s), ARMITAGE)).toBe(INSTALLED);
  });

  it("Dummy Box saves one of the set by trashing a resource from the grip, and the Runner is then asked about the next (CR 9.9.4)", () => {
    let s = corpTrashes(
      [KATI, DAILY, DUMMY_BOX],
      [KATI, DAILY],
      [ARMITAGE, PAPARAZZI],
    );
    expect(s.pendingTrashPrevent!.cardId).toBe(KATI);
    s = step(s, saveWith(s, DUMMY_BOX)!);
    if (s.pendingChoice) s = pick(s, ARMITAGE);
    expect(zoneOf(s, ARMITAGE)).toBe(HEAP);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
    expect(zoneOf(s, DAILY)).toBe(INSTALLED); // still undecided
    expect(s.pendingTrashPrevent?.cardId).toBe(DAILY);
    s = pass(s);
    expect(zoneOf(s, DAILY)).toBe(HEAP);
    expect(zoneOf(s, KATI)).toBe(INSTALLED);
  });
});
