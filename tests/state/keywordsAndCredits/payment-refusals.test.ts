/**
 * What the engine says when a player cannot pay, and what it offers a player
 * who can pay for only some of the cards an effect names (CR 1.16.1, 1.16.4b).
 *
 * Set directly: credits, clicks, and the cards already in Archives, in a score
 * area or on the table, since how they got there is not what these tests are
 * about.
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
import {
  optionFor,
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Refused with exactly this error, naming the rules `cites`. */
function expectError(
  s: GameState,
  action: Action,
  error: string,
  cites: string[],
): void {
  const result = applyAction(s, action);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error).toBe(error);
  expect(result.cites.map((c) => c.number)).toEqual(cites);
}

const labels = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

/** A card on the table, faceup and (for the Corp) rezzed. */
function active(s: GameState, defId: string, zone: string): string {
  const card = putCard(s, defId, zone as never);
  card.rezzed = true;
  card.faceup = true;
  return card.id;
}

describe("A player who cannot pay is told so (CR 1.16.1)", () => {
  it("advancing with 0 credits", () => {
    const s = toCorpAction(
      corpInstall(newGame({ hq: ["ice-wall"] }), "ice-wall-1", { ice: "hq" }),
    );
    s.corp.credits = 0;
    const action: Action = { type: "advance", cardId: "ice-wall-1" };
    expect(legalActions(s)).not.toContainEqual(action);
    expectError(s, action, "Need 1¢ to advance.", ["1.18.1"]);
  });

  it("installing a second piece of ice with 0 credits", () => {
    const s = toCorpAction(
      corpInstall(newGame({ hq: ["ice-wall", "enigma"] }), "ice-wall-1", {
        ice: "hq",
      }),
    );
    s.corp.credits = 0;
    const action: Action = {
      type: "basic_install",
      cardId: "enigma-1",
      destination: { kind: "protect", serverId: "hq" },
    };
    expect(legalActions(s)).not.toContainEqual(action);
    expectError(s, action, "Insufficient credits for install cost.", [
      "8.5.11",
    ]);
  });

  it("a run on a server with Ruhr Valley needs a second click", () => {
    const s = toRunnerAction(endTurn(newGame({})));
    active(s, "ruhr-valley", "server:hq:root");
    const action: Action = { type: "basic_run", serverId: "hq" };
    s.runner.clicks = 2;
    expect(legalActions(s)).toContainEqual(action);
    s.runner.clicks = 1;
    expect(legalActions(s)).not.toContainEqual(action);
    expectError(
      s,
      action,
      "Cannot pay additional 1 [click] to initiate this run.",
      ["5.2.7f", "1.16.3"],
    );
  });

  it("a run event on a server with Ruhr Valley needs a second click too", () => {
    const s = toRunnerAction(endTurn(newGame({ grip: ["dirty-laundry"] })));
    active(s, "ruhr-valley", "server:hq:root");
    const action: Action = {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: "hq",
    };
    s.runner.clicks = 2;
    expect(legalActions(s)).toContainEqual(action);
    s.runner.clicks = 1;
    expect(legalActions(s)).not.toContainEqual(action);
    expect(legalActions(s)).toContainEqual({ ...action, serverId: "rd" });
  });

  it("a run as Earth Station needs 1 more credit", () => {
    const s = toRunnerAction(
      endTurn(newGame({ corpIdentity: "earth-station-sea-headquarters" })),
    );
    s.runner.credits = 0;
    const action: Action = { type: "basic_run", serverId: "hq" };
    expect(legalActions(s)).not.toContainEqual(action);
    expectError(s, action, "Cannot pay additional 1¢ to initiate this run.", [
      "5.2.7f",
      "1.16.3",
    ]);
  });
});

describe("An operation played by an effect is paid for, or not played (CR 1.16.4b)", () => {
  it("Petty Cash from Archives costs 3 credits", () => {
    const s = toCorpAction(newGame({}));
    putCard(s, "petty-cash", "corp:archives", { id: "petty" });
    const uses = (x: GameState) =>
      legalActions(x).filter(
        (a) => a.type === "use_paid_ability" && a.cardId === "petty",
      );
    const action = uses(s)[0]!;
    s.corp.credits = 2;
    expectError(
      s,
      action,
      "Insufficient credits to play operation from Archives.",
      ["5.2.6e"],
    );
    s.corp.credits = 3;
    const after = act(s, action);
    expect(after.corp.credits).toBe(5);
  });

  it("Plutus cannot play a transaction operation the Corp cannot pay for", () => {
    let s = toCorpAction(newGame({}));
    active(s, "plutus", `server:${newRemote(s)}:root`);
    putCard(s, "hedge-fund", "corp:archives", { id: "hedge" }).faceup = true;
    s = toTurnBeginChoice(toRunnerAction(endTurn(s)), "corp");
    const hedge = s.pendingChoice!.options.find((o) =>
      /Hedge Fund/.test(o.label),
    )!;
    const action: Action = { type: "choose_option", optionId: hedge.id };
    s.corp.credits = 4;
    expectError(
      s,
      action,
      "Insufficient credits to play operation from Archives.",
      ["5.2.6e"],
    );
    s.corp.credits = 5;
    expect(act(s, action).corp.credits).toBe(9);
  });

  it("Sudden Commandment cannot play an operation the Corp cannot pay for", () => {
    let s = toCorpAction(newGame({ hq: ["sudden-commandment", "hedge-fund"] }));
    s = play(s, "sudden-commandment-1");
    const hedge = s.pendingChoice!.options.find((o) =>
      /Hedge Fund/.test(o.label),
    )!;
    const action: Action = { type: "choose_option", optionId: hedge.id };
    s.corp.credits = 4;
    expectError(s, action, "Insufficient credits to play operation.", [
      "5.2.6e",
    ]);
    s.corp.credits = 5;
    expect(act(s, action).corp.credits).toBe(9);
  });
});

describe("Prepaid VoicePAD's credit pays for events (CR 1.10.4b)", () => {
  /** Prepaid VoicePAD installed, with its credit. */
  function voicePad(pool: number, grip: string[], corp?: string): GameState {
    const s = toRunnerAction(
      endTurn(newGame({ grip, ...(corp ? { corpIdentity: corp } : {}) })),
    );
    putCard(s, "prepaid-voicepad", "runner:installed").recurringCredits = 1;
    s.runner.credits = pool;
    return s;
  }

  it("an event played from the heap", () => {
    const s = voicePad(1, []);
    putCard(s, "same-old-thing", "runner:installed");
    putCard(s, "dirty-laundry", "runner:heap");
    putCard(s, "sure-gamble", "runner:heap");
    const x = act(s, {
      type: "use_paid_ability",
      cardId: "same-old-thing-1",
      abilityId: "sot-play",
    });
    // 2 credits in all: enough for Dirty Laundry, not for Sure Gamble.
    expect(labels(x)).toEqual(["Play Dirty Laundry (2¢)"]);
    const played = act(x, optionFor(x, "Play Dirty Laundry (2¢)"));
    expect([
      played.runner.credits,
      played.cards["prepaid-voicepad-1"]!.recurringCredits,
    ]).toEqual([0, 0]);
  });

  it("an event whose cost is X", () => {
    const s = voicePad(2, ["bribery"]);
    const x = act(s, {
      type: "play_event",
      cardId: "bribery-1",
      serverId: "hq",
    });
    expect(labels(x)).toEqual(["X = 0", "X = 1", "X = 2", "X = 3"]);
  });

  it("an event whose cost is X, when the run's additional cost cannot be paid", () => {
    // Bribery with X = 0 costs nothing, and a run on Earth Station's HQ 1.
    // Prepaid VoicePAD's credit is only for the event.
    const s = voicePad(0, ["bribery"], "earth-station-sea-headquarters");
    expectError(
      s,
      { type: "play_event", cardId: "bribery-1", serverId: "hq" },
      "Cannot pay additional 1¢ to initiate this run.",
      ["5.2.7e", "1.16.3"],
    );
  });

  it("the event, but not the additional cost of its run", () => {
    // Dirty Laundry costs 2, and a run on Earth Station's HQ 1 more.
    const offered = (pool: number) => {
      const s = voicePad(
        pool,
        ["dirty-laundry"],
        "earth-station-sea-headquarters",
      );
      return legalActions(s).some(
        (a) => a.type === "play_event" && a.serverId === "hq",
      );
    };
    expect(offered(1)).toBe(false);
    expect(offered(2)).toBe(true);
  });
});

describe("A player forbidden to run (CR 1.2.2)", () => {
  it("is not offered the basic action to run", () => {
    const s = toRunnerAction(newGame({}));
    const runs = () => legalActions(s).some((a) => a.type === "basic_run");
    expect(runs()).toBe(true);
    s.restrictions.push({
      forbid: "basic_run",
      cite: { number: "1.2.2", id: "test" },
      source: "test",
    });
    expect(runs()).toBe(false);
  });
});
