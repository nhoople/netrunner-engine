/**
 * When a prohibition on access stops applying during a breach of HQ, the
 * cards in HQ become candidates again (CR 7.4.2a), and they are still
 * accessed at random: the Runner chooses "a random candidate from among
 * the ones in the Corp's hand", never one of them by name (CR 7.3.4a).
 *
 * This plays CR 7.4.2a's own example: Flagship rezzed in the root of HQ,
 * Docklands Pass making the random access limit 2, and Cupellation
 * hosting Flagship so its restriction no longer applies.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const HQ_CARDS = ["pad-campaign-1", "hedge-fund-1"];

/**
 * Corp turn 1: Flagship installed in the root of HQ and rezzed; HQ holds
 * PAD Campaign and Hedge Fund. Runner turn 1: Cupellation and Docklands
 * Pass installed, then a run on HQ, walked to the breach. The Runner
 * accesses the random card from HQ, then Flagship. Returns the state
 * while Flagship is being accessed, and the HQ card accessed first.
 */
function accessFlagshipAfterOneHqCard(): {
  s: GameState;
  first: string;
} {
  let s = newGame({
    hq: ["flagship", "pad-campaign", "hedge-fund"],
    grip: ["cupellation", "docklands-pass"],
  });
  setZone(s, "corp:hq", ["flagship-1", ...HQ_CARDS]);
  s = corpInstall(s, "flagship-1", { root: "hq" });
  s = rez(s, "flagship-1");
  s = endTurn(s);
  s = runnerInstall(s, "cupellation-1");
  s = runnerInstall(s, "docklands-pass-1");
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) => accessOffers(x).length > 0);
  expect(s.run?.randomAccessLimit).toBe(2);

  const random = applyAction(s, {
    type: "access_card",
    cardId: HQ_RANDOM_CANDIDATE,
  });
  if (!random.ok) throw new Error(random.error);
  const first = random.accessedCardId!;
  expect(HQ_CARDS).toContain(first);
  s = step(random.state, { type: "finish_access" });
  // Flagship: "the Runner cannot access more than 1 card other than this
  // upgrade", so HQ's cards are no longer candidates (CR 7.4.2).
  expect(accessOffers(s)).toEqual(["flagship-1"]);

  s = step(s, { type: "access_card", cardId: "flagship-1" });
  expect(s.run?.accessingCardId).toBe("flagship-1");
  return { s, first };
}

describe("the 7.4.2a restore during a breach of HQ (CR 7.4.2a, 7.3.4a)", () => {
  it("once Flagship's restriction stops applying, the Runner accesses a random card from HQ, not one picked by name (CR 7.3.4a, 7.4.2a)", () => {
    const setup = accessFlagshipAfterOneHqCard();
    const first = setup.first;
    let s = setup.s;
    // Cupellation hosts Flagship faceup: it is uninstalled and its
    // restriction no longer applies (CR 7.4.2a's example).
    s = step(s, {
      type: "access_host_non_agenda_faceup",
      cardId: "flagship-1",
    });
    expect(s.cards["flagship-1"]?.hostId).toBe("cupellation-1");
    s = drive(s, (x) => accessOffers(x).length > 0 || !x.run);

    const offers = accessOffers(s);
    expect(offers).toEqual([HQ_RANDOM_CANDIDATE]);
    for (const id of HQ_CARDS) expect(offers).not.toContain(id);

    // "except for the card the Runner previously accessed" (CR 7.4.2a's
    // example): the random card is the other one.
    const random = applyAction(s, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    expect(random.ok).toBe(true);
    expect(random.ok && random.accessedCardId).toBe(
      HQ_CARDS.find((id) => id !== first),
    );
  });

  it("control: while Flagship's restriction still applies, HQ's cards are not candidates (CR 7.4.2)", () => {
    let { s } = accessFlagshipAfterOneHqCard();
    s = step(s, { type: "finish_access" });
    s = drive(s, (x) => accessOffers(x).length > 0 || !x.run);
    expect(accessOffers(s)).toEqual([]);
  });
});
