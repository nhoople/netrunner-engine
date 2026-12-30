/**
 * Area 7, slice 7c: Cortez Chip, Hernando Cortez and Bribery each make the
 * Corp pay credits "as an additional cost to rez" a piece of ice. They are
 * additional costs, not part of the rez cost (CR 1.16.4c), so:
 * - ignoring the rez cost leaves them to pay (CR 1.16.5a);
 * - ignoring credit costs removes them (CR 1.16.5b; Ob Superheavy
 *   Logistics, ruling 7);
 * - ignoring all costs removes them (CR 1.16.5c);
 * - paying the rez cost "N less" does not lower them (CR 1.16.2b).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { rezCard } from "../../../src/state/rez/rez.js";
import {
  hostCard,
  newRemote,
  playToRunnerAction,
  putCard,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${state.timingKey}: ${r.error}`);
  return r.state;
}

/** The default board with its Runner cards unrezzed, and Ice Wall on HQ. */
function board(): GameState {
  const s = createInitialState();
  putCard(s, "ice-wall", "server:hq:ice", { id: "wall-1" });
  return s;
}

/** The Corp's credits spent rezzing Ice Wall (rez cost 1) this way. */
function spent(
  s: GameState,
  costMode: "pay" | "ignore" | "ignore_credits" | "ignore_all",
): number {
  const before = s.corp.credits;
  const r = rezCard(s, "wall-1", { costMode });
  if (!r.ok) throw new Error(r.error);
  expect(s.cards["wall-1"]?.rezzed).toBe(true);
  return before - s.corp.credits;
}

describe("Hernando Cortez's credits are an additional cost to rez (CR 1.16.5a)", () => {
  // "If the Corp has at least 10 credits, as an additional cost to rez
  // each piece of ice, the Corp must spend credits equal to the number of
  // subroutines on that ice." Ice Wall has 1 subroutine.
  const withHernando = (): GameState => {
    const s = board();
    putCard(s, "hernando-cortez", "runner:installed", { id: "hc-1" });
    s.corp.credits = 10;
    return s;
  };

  it("paying: the rez cost and 1 more", () => {
    expect(spent(withHernando(), "pay")).toBe(2);
  });
  // A hosted condition counter gives its subroutine to the ice whether or not
  // the ice is rezzed (CR 1.9.5j), so it is one of "the number of subroutines".
  it.each(["sub-boost", "wetwork-refit"])(
    "paying with %s hosted on the ice: 2 more, one for each subroutine (CR 1.9.5j, 9.1.7)",
    (counter) => {
      const s = withHernando();
      const hosted = hostCard(s, counter, "wall-1");
      hosted.faceup = true;
      expect(spent(s, "pay")).toBe(3);
    },
  );
  it("ignoring the rez cost: the 1 additional credit is still paid", () => {
    expect(spent(withHernando(), "ignore")).toBe(1);
  });
  it("ignoring credit costs: nothing", () => {
    expect(spent(withHernando(), "ignore_credits")).toBe(0);
  });
  it("ignoring all costs: nothing", () => {
    expect(spent(withHernando(), "ignore_all")).toBe(0);
  });
});

describe("Cortez Chip's 2 credits are an additional cost to rez (CR 1.16.5a)", () => {
  // "The Corp must pay 2 credits as an additional cost to rez that ice
  // until the end of the turn."
  const withChip = (): GameState => {
    const s = board();
    s.turn.iceAdditionalRezCostThisTurn["wall-1"] = 2;
    s.corp.credits = 5;
    return s;
  };

  it("paying: the rez cost and 2 more", () => {
    expect(spent(withChip(), "pay")).toBe(3);
  });
  it("ignoring the rez cost: the 2 additional credits are still paid", () => {
    expect(spent(withChip(), "ignore")).toBe(2);
  });
  it("ignoring credit costs: nothing", () => {
    expect(spent(withChip(), "ignore_credits")).toBe(0);
  });
});

describe("Bribery's X is an additional cost to rez (CR 1.16.2b)", () => {
  it("the rez action paying 5 less still pays X", () => {
    let s = playToRunnerAction(board());
    putCard(s, "bribery", "runner:grip", { id: "br-1" });
    s.runner.credits = 10;
    s = must(s, { type: "play_event", cardId: "br-1", serverId: "hq" });
    s = must(s, { type: "choose_option", optionId: "bribery-x:3" });
    s.corp.credits = 10;
    // Paying less lowers the rez cost, never an additional cost
    // (CR 1.16.2b): Ice Wall's 1 goes to 0, Bribery's 3 stays.
    const r = rezCard(s, "wall-1", { costMode: "pay", by: "action", less: 5 });
    expect(r.ok).toBe(true);
    expect(s.cards["wall-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(7);
  });
});

describe("An additional cost to rez ice is not asked where it does not apply (CR 1.16.10)", () => {
  it("the rez action outside a run pays the rez cost alone", () => {
    const s = board();
    s.corp.credits = 5;
    expect(s.run).toBeNull();
    const r = rezCard(s, "wall-1", { costMode: "pay", by: "action" });
    expect(r.ok).toBe(true);
    expect(s.cards["wall-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(4);
  });

  it("Running Interference: rezzing an asset during its run pays the rez cost once", () => {
    // The card asks it for each piece of ice, and PAD Campaign is an asset.
    let s = playToRunnerAction(board());
    putCard(s, "pad-campaign", `server:${newRemote(s)}:root`, { id: "pad-1" });
    putCard(s, "running-interference", "runner:grip", { id: "ri-1" });
    s.runner.credits = 10;
    s = must(s, { type: "play_event", cardId: "ri-1", serverId: "hq" });
    expect(s.run?.iceRezAdditionalCostEqualsRezCost).toBe(true);
    s.corp.credits = 10;
    const r = rezCard(s, "pad-1", { costMode: "pay" });
    expect(r.ok).toBe(true);
    expect(s.cards["pad-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(8);
  });
});
