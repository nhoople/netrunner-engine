/**
 * Metamorph (printed): "[subroutine] Swap 2 other installed pieces of ice
 * or 2 of your installed non-ice cards."
 *
 * Written from the rules (CR 8.8.2 and its example, 8.8.3) and the printed
 * text only. Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ICE = ["metamorph-1", "ice-wall-1", "enigma-1"];
const NON_ICE = ["hostile-takeover-1", "pad-campaign-1", "akitaro-watanabe-1"];

/** The installed cards of `ICE` and `NON_ICE` an option's id names. */
function named(optionId: string): string[] {
  return [...ICE, ...NON_ICE].filter((id) => optionId.includes(id));
}

/** Choose the open choice's option whose id names `cardId`. */
function chooseNaming(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/**
 * Hostile Takeover alone in one remote (protected by Enigma); PAD Campaign
 * with Akitaro Watanabe in a second remote; Metamorph protecting HQ and
 * Ice Wall protecting R&D, all installed by the Corp's actions. The Runner
 * runs HQ, the Corp rezzes Metamorph and its subroutine resolves unbroken.
 * Returns the state with the Corp's Metamorph choice open.
 */
function board(): {
  s: GameState;
  agendaRemote: ServerId;
  assetRemote: ServerId;
} {
  let s = newGame({
    hq: [
      "metamorph",
      "ice-wall",
      "enigma",
      "hostile-takeover",
      "pad-campaign",
      "akitaro-watanabe",
    ],
  });
  // Credits are not what these tests are about: enough to rez Metamorph.
  s.corp.credits = 20;
  s = corpInstall(s, "hostile-takeover-1", "new");
  const agendaRemote = serverOf(s, "hostile-takeover-1");
  s = corpInstall(s, "pad-campaign-1", "new");
  const assetRemote = serverOf(s, "pad-campaign-1");
  s = corpInstall(s, "akitaro-watanabe-1", { root: assetRemote });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "metamorph-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "enigma-1", { ice: agendaRemote });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["metamorph-1"] });
  s = passRun(s);
  if (s.pendingChoice?.sourceId !== "metamorph-1") {
    throw new Error(`Metamorph's choice did not open at ${s.timingKey}`);
  }
  return { s, agendaRemote, assetRemote };
}

describe("Metamorph offers only legal pairs (CR 8.8.2)", () => {
  it("the ice option offers the other ice, never Metamorph itself and never a non-ice card", () => {
    let { s } = board();
    s = act(s, { type: "choose_option", optionId: "meta-ice" });
    const first = (s.pendingChoice?.options ?? []).flatMap((o) => named(o.id));
    expect(anyOrder(first)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
    s = chooseNaming(s, "ice-wall-1");
    // With one ice left to pair, the choice may close at once.
    const second = (s.pendingChoice?.options ?? []).flatMap((o) => named(o.id));
    expect(second).not.toContain("metamorph-1");
    expect(second.filter((id) => NON_ICE.includes(id))).toEqual([]);
  });

  it("the non-ice option never pairs ice with non-ice, and never sends the agenda into the root beside the asset (CR 8.8.2, example)", () => {
    let { s } = board();
    s = act(s, { type: "choose_option", optionId: "meta-nonice" });
    const pairs = (s.pendingChoice?.options ?? []).map((o) => named(o.id));
    for (const pair of pairs) {
      expect(pair.filter((id) => ICE.includes(id))).toEqual([]);
    }
    expect(
      pairs.some(
        (p) =>
          p.includes("hostile-takeover-1") && p.includes("akitaro-watanabe-1"),
      ),
    ).toBe(false);
    // Control: the agenda may trade places with the asset.
    expect(
      pairs.some(
        (p) => p.includes("hostile-takeover-1") && p.includes("pad-campaign-1"),
      ),
    ).toBe(true);
  });
});

describe("Metamorph's swap moves the two cards and nothing else (CR 8.8.3)", () => {
  it("two other ice trade places; Metamorph stays protecting HQ", () => {
    const { s: start, agendaRemote } = board();
    let s = act(start, { type: "choose_option", optionId: "meta-ice" });
    s = chooseNaming(s, "ice-wall-1");
    if (s.pendingChoice?.sourceId === "metamorph-1") {
      s = chooseNaming(s, "enigma-1");
    }
    expect(s.servers.rd.ice).toEqual(["enigma-1"]);
    expect(s.servers[agendaRemote]?.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.hq.ice).toEqual(["metamorph-1"]);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
  });

  it("the agenda and the asset trade roots; the agenda joins Akitaro Watanabe", () => {
    const { s: start, agendaRemote, assetRemote } = board();
    let s = act(start, { type: "choose_option", optionId: "meta-nonice" });
    const option = s.pendingChoice!.options.find(
      (o) =>
        o.id.includes("hostile-takeover-1") && o.id.includes("pad-campaign-1"),
    )!;
    s = act(s, { type: "choose_option", optionId: option.id });
    expect(s.servers[agendaRemote]?.root).toEqual(["pad-campaign-1"]);
    expect(anyOrder(s.servers[assetRemote]?.root)).toEqual(
      anyOrder(["hostile-takeover-1", "akitaro-watanabe-1"]),
    );
    expect(s.cards["hostile-takeover-1"]?.rezzed).toBe(false);
    expect(s.cards["pad-campaign-1"]?.rezzed).toBe(false);
  });
});
