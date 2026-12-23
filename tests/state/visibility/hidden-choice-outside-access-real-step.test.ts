/**
 * A choice a seat may not learn the content of, open outside any access,
 * is shown to that seat at the step where the game really is.
 *
 * CR 10.2.2a: "hidden information is any information about the game, game
 * state, or cards unavailable to one or more players. This includes
 * facedown cards in play or in Archives, cards in HQ or R&D, cards in the
 * Runner's grip or stack, etc." CR 10.2.3a: open information is what is
 * "available to both players". Which step of the turn or run the game is
 * at is not hidden, and no card is being accessed (CR 7.1), so the seat
 * the choice is hidden from is shown the real current step, not a step of
 * accessing a card (CR 11.6).
 *
 * Two choices whose options name hidden cards:
 * - The Corp's discard to maximum hand size at the end of its turn picks
 *   cards in HQ (CR 5.6.3a; hidden from the Runner and a spectator).
 * - Eden Shard (in the grip): "Whenever you make a successful run on R&D,
 *   instead of breaching R&D, you may install this resource from your
 *   grip, ignoring all costs." The question comes from a card in the grip
 *   (hidden from the Corp and a spectator).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, newGame, toRunnerAction } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const choiceListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "choose_option");

/**
 * The Corp holds more than its maximum hand size (5) and takes a credit
 * with each click; at the end of its turn the discard choice opens.
 */
function corpDiscardOpen(): GameState {
  let s = newGame({
    hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
  });
  for (let i = 0; i < 40 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

/**
 * Eden Shard in the grip; the Runner runs R&D (no ice) and passes every
 * window until the run is successful and the Runner's question opens.
 */
function edenShardOpen(): GameState {
  let s = newGame();
  putCard(s, "eden-shard", "runner:grip", { id: "grip-card" });
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: "rd" });
  for (let i = 0; i < 20 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

describe("A choice hidden from a seat, open outside any access, is shown to that seat at the real current step (CR 10.2.2a, 10.2.3a)", () => {
  it("control: at the end of the Corp's turn with more than 5 cards in HQ, the Corp's discard choice is open (CR 5.6.3a)", () => {
    const s = corpDiscardOpen();
    expect(choiceListed(s)).toBe(true);
    expect(getPublicView(s, "runner").activeSide).toBe("corp");
  });

  for (const viewer of ["runner", "spectator"] as const) {
    it(`the Corp's discard from HQ: the ${viewer} is shown the real step, not an access step (CR 10.2.2a)`, () => {
      const s = corpDiscardOpen();
      const view = getPublicView(s, viewer);
      expect(view.timingKey).toBe(s.timingKey);
      expect(view.timing).toEqual(s.timing);
      expect(view.timingKey.startsWith("access.")).toBe(false);
    });
  }

  it("control: on a successful run on R&D, the Runner is asked whether to install Eden Shard instead of breaching (Eden Shard)", () => {
    const s = edenShardOpen();
    expect(
      getPublicView(s, "corp").run,
      "the run is in progress",
    ).not.toBeNull();
    expect(choiceListed(s)).toBe(true);
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`Eden Shard's question from the grip: the ${viewer} is shown the real step, not an access step (CR 10.2.2a)`, () => {
      const s = edenShardOpen();
      const view = getPublicView(s, viewer);
      expect(view.timingKey).toBe(s.timingKey);
      expect(view.timing).toEqual(s.timing);
      expect(view.timingKey.startsWith("access.")).toBe(false);
    });
  }
});
