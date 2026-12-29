/**
 * One instruction that trashes several cards gives the Runner one chance to
 * modify it, before any of them leaves (CR 1.15.2, 9.9.4, 9.12.2a): Fall Guy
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
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { step } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DAILY = "daily-casts-1";
const FALL_GUY = "fall-guy-1";
const FALL_GUY_2 = "fall-guy-2";
const KATI = "kati-jones-1";
const PAPARAZZI = "paparazzi-1";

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

describe("The All-Seeing I trashes every resource with one instruction, and Fall Guy may save one of them (CR 1.15.2, 9.9.4)", () => {
  it.each([
    [KATI, DAILY],
    [DAILY, KATI],
  ])(
    "with %s and %s installed in that order, Fall Guy may save the second (CR 1.15.2)",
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

describe("Sacrificial Clone trashes the Runner's cards with one instruction, and Fall Guy may answer before the next ones (CR 9.1.2, 9.9.4, 9.12.2a)", () => {
  const CLONE = "sacrificial-clone-1";
  const SNARE = "snare-1";

  /** The Runner accesses Snare!, the Corp pays, and Sacrificial Clone answers the damage. */
  function cloneUsed(resources: readonly string[]): GameState {
    const all = [CLONE, ...resources];
    let s = newGame({
      hq: ["snare"],
      grip: [...all.map((id) => id.replace(/-\d+$/, "")), "sure-gamble"],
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

  it("control: with no Fall Guy, everything happens at once (CR 9.12.2a)", () => {
    const s = cloneUsed([KATI]);
    expect(zoneOf(s, KATI)).toBe(HEAP);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.tags).toBe(0);
  });
});
