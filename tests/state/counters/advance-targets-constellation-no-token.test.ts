/**
 * Constellation Protocol with no advancement token on any ice.
 *
 * Constellation Protocol: "When your turn begins, you may move an
 * advancement token from a piece of ice to an installed piece of ice that
 * can be advanced."
 *
 * CR 1.2.4: "as much of that instruction as possible is carried out. Any
 * parts of the instruction that are not possible to carry out are
 * ignored." The advancement counters on a card are open information, so
 * when no ice holds one there is nothing to move and nothing to ask the
 * Corp, whatever the facedown ice is (CR 10.2.2a, 10.2.2b). CR 1.18.2:
 * moving an advancement counter is not advancing. CR 1.18.3: Ice Wall
 * ("You can advance this ice") can be advanced even while unrezzed.
 *
 * Setup by legal moves: on the Corp's first turn, Constellation Protocol
 * (unrezzed) and two Ice Walls, facedown, protecting HQ and R&D. On turn 2
 * the Corp either advances the Ice Wall on HQ (the control) or takes a
 * credit, then rezzes Constellation Protocol (rez cost 0). The Runner
 * takes credits with its clicks and turn 3 begins.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CP = "constellation-protocol-1";
const ICE = ["ice-wall-1", "ice-wall-2"];

const adv = (s: GameState, id: string) => s.cards[id]?.advancementCounters ?? 0;

/**
 * The game at the start of the Corp's turn 3, stopped at the first choice
 * or at the Corp's first action.
 */
function turnThreeBegins(advanceFirstIce: boolean): GameState {
  let s = newGame({ hq: ["constellation-protocol", "ice-wall", "ice-wall"] });
  s = corpInstall(s, CP, "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-2", { ice: "rd" });
  s = toCorpAction(endTurn(endTurn(s)));
  s = advanceFirstIce
    ? advance(s, "ice-wall-1")
    : act(s, { type: "basic_gain_credit" });
  s = rez(s, CP);
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atCorpAction);
}

describe("Constellation Protocol moves nothing when no ice holds an advancement token (CR 1.2.4, 10.2.2a)", () => {
  it("control: with an advancement token on a facedown Ice Wall, Constellation Protocol asks the Corp when its turn begins (CR 1.2.4)", () => {
    const s = turnThreeBegins(true);
    expect(adv(s, "ice-wall-1"), "setup: Ice Wall on HQ has 1 token").toBe(1);
    expect(s.pendingChoice?.sourceId, "Constellation Protocol asks").toBe(CP);
  });

  it("with no advancement token on any ice and facedown ice installed, taking Constellation Protocol's ability opens no further choice and nothing moves (CR 1.2.4, 10.2.2a)", () => {
    let s = turnThreeBegins(false);
    expect(s.cards[CP]?.rezzed, "setup: Constellation Protocol is rezzed").toBe(
      true,
    );
    // The printed "you may" is asked whatever the ice holds; it shows nothing.
    expect(s.pendingChoice?.sourceId, 'the Corp\'s "you may"').toBe(CP);
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = drive(s, atCorpAction);
    expect(s.pendingChoice ?? null, "no choice of ice opens").toBeNull();
    expect(s.timingKey, "play reaches the Corp's first action").toBe(
      "corp.takeAction",
    );
    for (const id of ICE) expect(adv(s, id), `tokens on ${id}`).toBe(0);
  });
});
