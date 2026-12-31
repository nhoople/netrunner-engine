/**
 * What `getPublicView` (`src/api/library.ts`) shows of the cards accessed in
 * a run when one card is accessed in HQ, installed from there, trashed,
 * installed again in the root of HQ and accessed there. Mutation testing
 * found that no test had such a card, so nothing checked that the later
 * access is paired with the object it was made on.
 *
 * Every move is by printed cards: Legwork's additional accesses keep the
 * breach of HQ going, and each Ganked! the Runner accesses there is trashed
 * to encounter Drafter, whose second subroutine installs a card.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { act, corpInstall, endTurn, newGame } from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { accessFromHq } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DATA = "experiential-data-1";

/** The breach waits for the Runner to pick the next card to access. */
const picking = (s: GameState): boolean =>
  !s.pendingChoice && legalActions(s).some((a) => a.type === "access_card");

/**
 * The Runner accesses the Ganked! `id` in the root of HQ, the Corp trashes
 * it and the Runner encounters Drafter. `answers` answers each question that
 * opens until the breach goes on, in order, each by a part of its option's id.
 */
function accessGanked(
  s: GameState,
  id: string,
  answers: readonly string[],
): GameState {
  let asked = 0;
  s = walk(step(s, { type: "access_card", cardId: id }), picking, {
    answer: (x, n) => {
      asked = n + 1;
      const part = answers[n];
      if (part === undefined) return undefined;
      return x.pendingChoice!.options.find((o) => o.id.includes(part))?.id;
    },
  });
  expect(asked).toBe(answers.length);
  return s;
}

/** The breach of HQ in which the Runner has accessed the card there, and three Ganked! wait in the root. */
function accessedInHq(
  onAccess: (s: GameState) => GameState = (s) => s,
): GameState {
  let s = newGame({
    hq: ["drafter", "ganked", "ganked", "ganked", "experiential-data"],
    rd: ["marilyn-campaign"],
    grip: ["legwork"],
  });
  s = corpInstall(s, "drafter-1", { ice: "hq" });
  s = corpInstall(s, "ganked-1", { root: "hq" });
  s = corpInstall(s, "ganked-2", { root: "hq" });
  s = endTurn(endTurn(s));
  s = corpInstall(s, "ganked-3", { root: "hq" });
  s = endTurn(s);
  s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
  // Drafter's own encounter: the Corp declines both subroutines.
  s = walk(s, picking, {
    rez: ["drafter-1"],
    answer: (x) =>
      x.pendingChoice!.options.find((o) =>
        ["decline", "choose-cards-done"].includes(o.id),
      )?.id,
  });

  // First access: the random card from HQ (CR 7.3.4a).
  return walk(onAccess(accessFromHq(s, DATA)), picking);
}

describe("a card accessed in HQ, then installed twice in the same breach and accessed again (CR 1.12.1, 7.4.6a)", () => {
  /** The state while the Runner accesses the card for the second time. */
  function secondAccess(): GameState {
    let s = accessedInHq();
    // Installed from HQ in a new remote.
    s = accessGanked(s, "ganked-1", [
      "trash-encounter",
      "decline",
      `choose-card:${DATA}`,
      "new_remote",
    ]);
    expect(s.cards[DATA]!.zone).toBe("server:remote-1:root");
    // Trashed for another card installed there (CR 8.5.6).
    s = accessGanked(s, "ganked-2", [
      "trash-encounter",
      "decline",
      "choose-card:marilyn-campaign-1",
      "install-dest-trash:remote-1",
      `choose-card:${DATA}`,
    ]);
    expect(s.cards[DATA]!.zone).toBe("corp:archives");
    // Installed from Archives in the root of HQ, where the Runner makes it a
    // candidate (CR 7.4.6a).
    s = accessGanked(s, "ganked-3", [
      "trash-encounter",
      "decline",
      `choose-card:${DATA}`,
      "install-dest:hq",
      "root-access:yes",
    ]);
    s = step(s, { type: "access_card", cardId: DATA });
    expect(s.run?.accessingCardId).toBe(DATA);
    return s;
  }

  it("a spectator sees that the fifth access is of the card in the root of HQ, and not which card the first access, in HQ, was of (CR 10.2.2a, 10.2.3a)", () => {
    const s = secondAccess();
    const run = engineIdView(s, "spectator").run!;
    // The card in HQ, then the three Ganked! (each since trashed), then the
    // card in the root.
    expect(run.accessedCardIds).toEqual([null, null, null, null, DATA]);
    // The same accesses by place: each keeps its own zone.
    expect(run.accessedCardZones).toEqual([
      { cardId: null, zone: "corp:hq" },
      { cardId: null, zone: "server:hq:root" },
      { cardId: null, zone: "server:hq:root" },
      { cardId: null, zone: "server:hq:root" },
      { cardId: DATA, zone: "server:hq:root" },
    ]);
  });

  it("the Runner, who did not follow the card back to HQ's root, is not told that the first access was of the same card (CR 1.12.1, 10.2.2a)", () => {
    const run = engineIdView(secondAccess(), "runner").run!;
    expect(run.accessedCardIds).toEqual([null, null, null, null, DATA]);
    // Nor that the facedown card they saw trashed from Remote 1 was it.
    expect(
      run.accessedCardZones?.filter((note) => note.cardId === DATA),
    ).toEqual([{ cardId: DATA, zone: "server:hq:root" }]);
  });
});

describe("a card accessed in HQ and trashed, then added back to HQ, accessed there and installed from there (CR 1.12.1, 7.3.1a)", () => {
  it("the Runner, who followed it from HQ into the remote, sees which access was of it, and not that the first one was", () => {
    let s = accessedInHq((x) =>
      step(x, { type: "trash_accessed", cardId: DATA }),
    );
    expect(s.cards[DATA]!.zone).toBe("corp:archives");
    // Drafter's first subroutine adds it to HQ; the second installs nothing.
    s = accessGanked(s, "ganked-1", [
      "trash-encounter",
      "take",
      `choose-card:${DATA}`,
      "choose-cards-done",
    ]);
    expect(s.cards[DATA]!.zone).toBe("corp:hq");
    s = walk(accessFromHq(s, DATA), picking);
    s = accessGanked(s, "ganked-2", [
      "trash-encounter",
      "decline",
      `choose-card:${DATA}`,
      "new_remote",
    ]);
    expect(s.cards[DATA]!.zone).toBe("server:remote-1:root");
    expect(engineIdView(s, "runner").run!.accessedCardIds).toEqual([
      null,
      null,
      DATA,
      null,
    ]);
  });
});

describe("a card accessed in HQ, then installed in the root of HQ and accessed there in the same breach (CR 7.3.1a, 7.4.6a)", () => {
  /** The state while the Runner accesses the installed card. */
  function accessedAgain(): GameState {
    let s = accessedInHq();
    s = accessGanked(s, "ganked-1", [
      "trash-encounter",
      "decline",
      `choose-card:${DATA}`,
      "install-dest-trash:hq",
      "choose-cards-done",
      "root-access:yes",
    ]);
    s = step(s, { type: "access_card", cardId: DATA });
    expect(s.run?.accessingCardId).toBe(DATA);
    return s;
  }

  it("the Runner, who followed the card from HQ into the root, still sees that both accesses were of it (CR 7.3.1a)", () => {
    const run = engineIdView(accessedAgain(), "runner").run!;
    expect(run.accessedCardIds).toEqual([DATA, null, DATA]);
  });

  it("the Corp sees both accesses, and a spectator only the one of the installed card (CR 10.2.2a, 10.2.3a)", () => {
    const s = accessedAgain();
    expect(engineIdView(s, "corp").run!.accessedCardIds).toEqual([
      DATA,
      "ganked-1",
      DATA,
    ]);
    expect(engineIdView(s, "spectator").run!.accessedCardIds).toEqual([
      null,
      null,
      DATA,
    ]);
  });
});
