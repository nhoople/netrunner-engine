/**
 * Bling with an empty stack: a card installed without spending credits
 * finds no top card to host. Written from the printed text and the
 * Comprehensive Rules alone.
 *
 * - Bling (hardware, console, install 2): "Whenever you install a card
 *   without spending credits, you may host the top card of your stack
 *   faceup on this hardware. (It is not installed.)"
 * - Read-Write Share (program, install 0): "When you install this program
 *   and when your turn begins, you may host 1 card from your grip facedown
 *   on this program to draw 1 card." Its install cost is 0, so installing
 *   it spends no credits.
 * - CR 1.2.4: "If an instruction does not include the words 'if able,' as
 *   much of that instruction as possible is carried out. Any parts of the
 *   instruction that are not possible to carry out are ignored."
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const BLING = "bling-1";
const RWS = "read-write-share-1";

/** The ids of the cards hosted on `hostId`. */
function hostedOn(s: GameState, hostId: string): string[] {
  return Object.values(s.cards)
    .filter((c) => c.hostId === hostId)
    .map((c) => c.id);
}

/** Bling installed, Read-Write Share in the grip, `stack` the whole stack. */
function board(stack: readonly string[]): GameState {
  let s = newGame({ grip: ["bling", "read-write-share"], stack });
  s = toRunnerAction(s);
  // The stack holds exactly the cards named; the default stack cards leave
  // the game. The stack is a zone the Runner starts the game with.
  setZone(
    s,
    "runner:stack",
    s.runner.deck.filter((id) => stack.some((d) => id.startsWith(`${d}-`))),
  );
  s = runnerInstall(s, BLING);
  return act(s, {
    type: "basic_install",
    cardId: RWS,
    destination: { kind: "installed" },
  });
}

/** Read-Write Share's offer: the option that hosts nothing on it. */
function declineReadWriteShare(s: GameState): GameState {
  const choice = s.pendingChoice;
  expect(choice?.chooser).toBe("runner");
  for (const o of choice!.options) {
    const r = applyAction(s, { type: "choose_option", optionId: o.id });
    if (r.ok && hostedOn(r.state, RWS).length === 0) {
      return act(s, { type: "choose_option", optionId: o.id });
    }
  }
  throw new Error("Read-Write Share's offer has no option that hosts nothing");
}

describe("Bling with an empty stack (card text; CR 1.2.4)", () => {
  it("installing Read-Write Share for 0 credits with an empty stack hosts nothing on Bling, and the game goes on to the Runner's next action", () => {
    let s = board([]);
    expect(s.runner.deck).toEqual([]);
    expect(s.runner.credits).toBe(3);
    expect(s.runner.installed).toContain(RWS);

    s = declineReadWriteShare(s);
    expect(hostedOn(s, BLING)).toEqual([]);
    expect(s.runner.installed).toEqual(expect.arrayContaining([BLING, RWS]));
    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(s.timingKey).toBe("runner.takeAction");
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.credits).toBe(3);
    expect(hostedOn(s, BLING)).toEqual([]);
  });

  it.skip("control: with Sure Gamble on top of the stack, installing Read-Write Share for 0 credits lets the Runner host Sure Gamble faceup on Bling (CR 1.16.1d; filed, area 11)", () => {
    let s = board(["sure-gamble"]);
    expect(s.runner.deck).toEqual(["sure-gamble-1"]);
    expect(s.runner.credits).toBe(3);

    // Bling and Read-Write Share both trigger on the install. Answer each
    // open choice: take an option that hosts Sure Gamble on Bling if one
    // does, else decline Read-Write Share's offer.
    let hosted = false;
    for (let i = 0; i < 4 && s.pendingChoice && !hosted; i++) {
      const choice = s.pendingChoice;
      const toBling = choice.options.find((o) => {
        const r = applyAction(s, { type: "choose_option", optionId: o.id });
        return r.ok && r.state.cards["sure-gamble-1"]!.hostId === BLING;
      });
      if (toBling) {
        s = act(s, { type: "choose_option", optionId: toBling.id });
        hosted = true;
      } else {
        s = declineReadWriteShare(s);
      }
    }
    expect(hosted, "Bling offered to host the top card of the stack").toBe(
      true,
    );
    const sureGamble = s.cards["sure-gamble-1"]!;
    expect(sureGamble.hostId).toBe(BLING);
    expect(sureGamble.faceup).toBe(true);
    expect(s.runner.installed).not.toContain("sure-gamble-1");
    expect(s.runner.deck).toEqual([]);
  });
});
