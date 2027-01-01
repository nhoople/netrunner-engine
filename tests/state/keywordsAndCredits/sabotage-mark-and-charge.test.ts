/**
 * The rules the sabotage, mark and charge helpers check themselves: how many
 * cards must come from HQ (CR 10.12.3a), what the mark is (CR 10.11.4), and
 * which cards can be charged.
 *
 * Set directly: HQ and R&D are filled with putCard, since only their sizes
 * matter here.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { Effect, GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/index.js";
import {
  chargeableInstalledIds,
  currentMark,
  placeMark,
  resolveSabotageAmount,
  sabotageHqBounds,
} from "../../../src/state/keywordsAndCredits/keywords.js";
import { newGame, takeOffer } from "../../helpers/game.js";
import { newRemote, putCard, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A game with this many cards in HQ and in R&D, and their ids. */
function corpWith(hq: number, rd: number) {
  const s = newGame();
  setZone(s, "corp:hq", []);
  setZone(s, "corp:rd", []);
  const fill = (n: number, zone: "corp:hq" | "corp:rd") =>
    Array.from({ length: n }, () => putCard(s, "hedge-fund", zone).id);
  return { s, hq: fill(hq, "corp:hq"), rd: fill(rd, "corp:rd") };
}

const SOURCE = "time-bomb-1";
const sizes = (s: GameState) => [
  s.corp.hand.length,
  s.corp.deck.length,
  s.corp.discardPile.length,
];

describe("sabotage: the HQ cards the Corp must and may choose (CR 10.12.3a)", () => {
  it.each([
    ["1 card in R&D", 5, 1, { min: 2, max: 3 }],
    ["R&D larger than the number", 5, 9, { min: 0, max: 3 }],
    ["fewer cards in HQ than the number", 2, 9, { min: 0, max: 2 }],
  ])("sabotage 3 with %s", (_what, hq, rd, bounds) => {
    const { s } = corpWith(hq, rd);
    s.pendingSabotage = { amount: 3, sourceId: SOURCE };
    expect(sabotageHqBounds(s)).toEqual(bounds);
  });

  it("refuses too few HQ cards when R&D cannot make up the rest, even with exactly enough cards in all", () => {
    const { s, hq } = corpWith(2, 1);
    const refused = resolveSabotageAmount(s, SOURCE, 3, []);
    expect(refused).toMatchObject({
      ok: false,
      cites: [{ number: "10.12.3a" }, {}, {}, {}],
    });
    expect(sizes(s)).toEqual([2, 1, 0]);
    expect(resolveSabotageAmount(s, SOURCE, 3, hq)).toEqual({ ok: true });
    expect(sizes(s)).toEqual([0, 0, 3]);
  });

  it("refuses the same card twice, and more cards than the number", () => {
    const { s, hq } = corpWith(5, 5);
    for (const picks of [[hq[0]!, hq[0]!], hq.slice(0, 4)]) {
      expect(resolveSabotageAmount(s, SOURCE, 3, picks).ok).toBe(false);
      expect(sizes(s)).toEqual([5, 5, 0]);
    }
    expect(resolveSabotageAmount(s, SOURCE, 3, hq.slice(0, 3)).ok).toBe(true);
    expect(sizes(s)).toEqual([2, 5, 3]);
  });
});

/** Runs one instruction of an ability of `sourceId`. */
function run(s: GameState, sourceId: string, effect: Effect) {
  expect(evalEffect({ state: s, sourceId }, effect)).toEqual({ ok: true });
}

describe("the sabotage instruction (CR 10.12.2, 10.12.3b)", () => {
  const sabotage = (amount: number, interactive?: true): Effect => ({
    op: "do",
    action: {
      kind: "sabotage",
      amount,
      ...(interactive ? { interactive } : {}),
    },
  });
  /** A Corp with these cards, and Time Bomb whose ability sabotages. */
  function bomb(hq: number, rd: number) {
    const board = corpWith(hq, rd);
    const source = putCard(board.s, "time-bomb", "runner:installed").id;
    return { ...board, source };
  }

  it("waits for a question that is already open, then asks the Corp (CR 10.3.4)", () => {
    const { s, source } = bomb(3, 3);
    run(s, source, {
      op: "choose",
      chooser: "runner",
      options: [
        {
          id: "gain",
          label: "Gain 1 credit",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "runner", amount: 1 },
          },
        },
      ],
    });
    run(s, source, sabotage(2, true));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingSabotage ?? null).toBeNull();
    const after = takeOffer(s, "gain");
    expect(after.pendingChoice?.chooser).toBe("corp");
    expect(after.pendingSabotage).toMatchObject({
      sourceId: source,
      amount: 2,
    });
    expect(sizes(after)).toEqual([3, 3, 0]);
  });

  it("sabotage 0 trashes nothing and asks nothing", () => {
    const { s, source } = bomb(3, 3);
    run(s, source, sabotage(0));
    expect(s.pendingSabotage ?? null).toBeNull();
    expect(s.pendingChoice ?? null).toBeNull();
    expect(sizes(s)).toEqual([3, 3, 0]);
  });

  it("with fewer cards than the number, trashes them all and asks nothing; with exactly enough, the Corp is asked", () => {
    const few = bomb(1, 1);
    run(few.s, few.source, sabotage(3));
    expect(few.s.pendingSabotage ?? null).toBeNull();
    expect(sizes(few.s)).toEqual([0, 0, 2]);
    const enough = bomb(1, 2);
    run(enough.s, enough.source, sabotage(3));
    expect(enough.s.pendingSabotage).toMatchObject({ amount: 3 });
  });

  it("with no card in HQ, the top of R&D is trashed and nothing is asked", () => {
    const { s, source } = bomb(0, 4);
    run(s, source, sabotage(3));
    expect(s.pendingSabotage ?? null).toBeNull();
    expect(sizes(s)).toEqual([0, 1, 3]);
  });
});

describe("the mark (CR 10.11.4)", () => {
  it("is the server of the mark effect, not of another lingering effect, and ends with it", () => {
    const s = newGame();
    expect(currentMark(s)).toBeNull();
    placeMark(s, "rd", SOURCE);
    const mark = s.lingeringEffects.at(-1)!;
    expect(currentMark(s)).toBe("rd");
    // The same server named by an effect that is no mark.
    s.lingeringEffects = [
      { ...mark, kind: "another-effect", payload: { serverId: "hq" } },
      mark,
    ];
    expect(currentMark(s)).toBe("rd");
    mark.expired = true;
    expect(currentMark(s)).toBeNull();
  });
});

describe("cards that can be charged", () => {
  it("are the player's installed cards that hold a power counter, in the ice and the roots", () => {
    const s = newGame();
    const ice = putCard(s, "ice-wall", "server:hq:ice");
    const asset = putCard(s, "pad-campaign", `server:${newRemote(s)}:root`);
    putCard(s, "enigma", "server:rd:ice");
    const program = putCard(s, "corroder", "runner:installed");
    expect(chargeableInstalledIds(s, "corp")).toEqual([]);
    ice.powerCounters = 1;
    asset.powerCounters = 2;
    program.powerCounters = 1;
    expect(chargeableInstalledIds(s, "corp")).toEqual([ice.id, asset.id]);
    expect(chargeableInstalledIds(s, "runner")).toEqual([program.id]);
  });

  it("'charge this card' charges its source, though another card could be charged", () => {
    const s = newGame();
    const nga = putCard(s, "nga", "runner:installed");
    const other = putCard(s, "time-bomb", "runner:installed");
    nga.powerCounters = 2;
    other.powerCounters = 1;
    run(s, nga.id, { op: "do", action: { kind: "charge", pick: "self" } });
    expect(s.pendingChoice ?? null).toBeNull();
    expect([nga.powerCounters, other.powerCounters]).toEqual([3, 1]);
  });

  it("a charge with no card to charge asks nothing and adds no counter", () => {
    const s = newGame();
    const orca = putCard(s, "orca", "runner:installed");
    run(s, orca.id, { op: "do", action: { kind: "charge", pick: "choose" } });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(orca.powerCounters ?? 0).toBe(0);
  });
});
