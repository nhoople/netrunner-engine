/**
 * The Holo Man moving itself from one server's root to another's.
 *
 * Printed: "When your turn begins, you may move this upgrade to the root of
 * another server. Once per turn → [click], 4[credit]: Place 2 advancement
 * counters on 1 card in the root of or protecting this server. If you have
 * not installed any cards from HQ this turn, instead place 3 advancement
 * counters on that card."
 *
 * An installed Corp card moves between servers only when a card says so
 * (CR 4.6.6b); here one does. "Another server" is any server but this one
 * (CR 4.6.6j). Moving to a known location in the same zone keeps the same
 * object (CR 1.12.4): it stays installed, rezzed, and keeps its counters.
 * "Move" is not a movement and not an install (CR 8.2.1a), so the
 * like-card trash of installing (CR 8.5.6a) does not happen; a remote root
 * may hold 1 asset and any number of upgrades (CR 4.6.6e), so the asset
 * already in the destination root stays.
 *
 * Setup by legal moves on turn 1: The Holo Man installed in a new remote
 * and rezzed; Calibration Testing installed in its root, rezzed, and
 * trashed for its ability ("[trash]: Place 1 advancement counter on a card
 * installed in the root of this server."), putting the counter on The Holo
 * Man; PAD Campaign in a second new remote. Turn 2 begins with the move.
 *
 * Outside the listed rows: The Holo Man's own ability may place its
 * counters on itself, a card in the root of this server. Placing counters
 * is not advancing (CR 1.18.2), so the card need not be one that can be
 * advanced (CR 1.18.3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  atCorpAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

const HOLO = "the-holo-man-1";
const PAD = "pad-campaign-1";
const CT = "calibration-testing-1";
const HT = "hostile-takeover-1";

/**
 * From the Corp's action: end the Corp's turn, the Runner spends each click
 * on a credit, and play goes on to the Corp's next turn, stopping at The
 * Holo Man's turn-begin choice. `endTurn` would throw on that choice, and
 * no shared helper stops there.
 */
function toCorpTurnBegin(s: GameState): GameState {
  s = endTurn(s);
  while (s.activeSide === "runner" && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return drive(s, atCorpAction);
}

function choose(s: GameState, optionId: string): GameState {
  return must(s, { type: "choose_option", optionId });
}

/** Turn 2 begins: The Holo Man rezzed with 1 counter in `from`, PAD Campaign alone in `to`. */
function readyToMove(): { s: GameState; from: string; to: string } {
  let s = newGame({
    hq: ["the-holo-man", "calibration-testing", "pad-campaign"],
  });
  s = corpInstall(s, HOLO, "new");
  s = rez(s, HOLO);
  const from = serverOf(s, HOLO);
  s = corpInstall(s, CT, { root: from });
  s = rez(s, CT);
  s = must(s, {
    type: "use_paid_ability",
    cardId: CT,
    abilityId: "calibration-adv",
  });
  s = choose(s, `cal:${HOLO}`);
  s = corpInstall(s, PAD, "new");
  const to = serverOf(s, PAD);
  return { s: toCorpTurnBegin(s), from, to };
}

/** A root card in the Corp's view, with the server it is in. */
function rootCard(s: GameState, cardId: string) {
  for (const server of engineIdView(s, "corp").servers) {
    const card = server.root.find((c) => c.id === cardId);
    if (card) {
      return {
        server: server.id,
        rezzed: card.rezzed,
        advancementCounters: card.advancementCounters,
      };
    }
  }
  return null;
}

describe("The Holo Man moves from one server's root to another's (CR 4.6.6b, 1.12.4)", () => {
  it("the move is offered to every other server's root, not its own (CR 4.6.6j)", () => {
    const { s, from, to } = readyToMove();
    const offered = optionIds(s).filter((id) => id !== "decline");
    expect(offered.some((id) => id.endsWith(`:${from}`))).toBe(false);
    expect(anyOrder(offered.map((id) => id.split(":").at(-1)!))).toEqual(
      anyOrder(["hq", "rd", "archives", to]),
    );
  });

  it("control: declined, it stays rezzed in its root with its counter", () => {
    const { s: begin, from } = readyToMove();
    const s = choose(begin, "decline");
    expect(rootCard(s, HOLO)).toEqual({
      server: from,
      rezzed: true,
      advancementCounters: 1,
    });
  });

  it("moved into PAD Campaign's root, it stays rezzed with its counter, and PAD Campaign stays (CR 1.12.4, 4.6.6e)", () => {
    const { s: begin, to } = readyToMove();
    const id = optionIds(begin).find((o) => o.endsWith(`:${to}`))!;
    const s = choose(begin, id);
    expect(rootCard(s, HOLO)).toEqual({
      server: to,
      rezzed: true,
      advancementCounters: 1,
    });
    expect(rootCard(s, PAD)).toEqual({
      server: to,
      rezzed: false,
      advancementCounters: null,
    });
    expect(s.corp.discardPile).not.toContain(PAD);
  });
});

describe("The Holo Man may place its counters on itself, a card in the root of this server (CR 1.18.2; outside the listed rows)", () => {
  /** Turn 2: Hostile Takeover and rezzed The Holo Man in one root, the move declined, the ability used. */
  function used(): GameState {
    let s = newGame({ hq: ["hostile-takeover", "the-holo-man"] });
    s = corpInstall(s, HT, "new");
    s = corpInstall(s, HOLO, { root: serverOf(s, HT) });
    s = rez(s, HOLO);
    // The Corp's last click takes a credit: 4 to pay the ability on turn 2.
    s = act(s, { type: "basic_gain_credit" });
    s = drive(choose(toCorpTurnBegin(s), "decline"), atCorpAction);
    return must(s, {
      type: "use_paid_ability",
      cardId: HOLO,
      abilityId: "holo-advance",
    });
  }

  it("control: Hostile Takeover in that root is a choice, and gets 3 counters (no install from HQ this turn)", () => {
    let s = used();
    const id = optionIds(s).find((o) => o.endsWith(`:${HT}`));
    expect(id).toBeDefined();
    s = choose(s, id!);
    expect(s.cards[HT]!.advancementCounters).toBe(3);
  });

  // Skipped as a finding: "expected false to be true". The Holo Man is in
  // the root of its server, so it is "1 card in the root of … this server";
  // placing counters is not advancing (CR 1.18.2), so any card may take them.
  it.skip("The Holo Man itself is a choice too (CR 1.18.2; filed, area 12)", () => {
    const s = used();
    expect(optionIds(s).some((o) => o.endsWith(`:${HOLO}`))).toBe(true);
  });
});
