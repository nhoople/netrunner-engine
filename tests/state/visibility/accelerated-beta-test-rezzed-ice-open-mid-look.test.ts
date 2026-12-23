/**
 * Accelerated Beta Test: an ice the Corp has installed and rezzed is open
 * to the Runner while the Corp is still deciding about the next card it
 * looked at.
 *
 * Accelerated Beta Test: "When you score Accelerated Beta Test, you may
 * look at the top 3 cards of R&D. If any of those cards are ice, you may
 * install and rez them, ignoring all costs. Trash the rest of the cards you
 * looked at."
 *
 * CR 10.2.3a: open information is "any information about the game, game
 * state, cards, or abilities that is available to both players"; a rezzed
 * card is faceup. CR 10.2.2a: cards in R&D are hidden information, so the
 * look itself is the Corp's only.
 *
 * The board is reached by legal moves: Ice Wall then Enigma are dealt on
 * top of R&D under the card the Corp draws on turn 2, and Accelerated Beta
 * Test is installed, advanced and scored with the Corp's actions.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { installAndScore, newGame } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function choose(s: GameState, test: (id: string) => boolean): GameState {
  const option = s.pendingChoice?.options.find((o) => test(o.id));
  if (!option) {
    throw new Error(
      `no such option at ${s.timingKey}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  const r = applyAction(s, { type: "choose_option", optionId: option.id });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("Accelerated Beta Test: the ice installed and rezzed from the look is open to the Runner while the Corp decides about the next card (CR 10.2.3a)", () => {
  it("while the Corp is asked about the second looked-at card (Enigma), the Runner's view shows the first (Ice Wall) installed, rezzed and named, though only the Corp looked at it (CR 10.2.3a)", () => {
    const s0 = newGame({ hq: ["accelerated-beta-test"] });
    putCard(s0, "hedge-fund", "corp:rd", { id: "rd-draw", index: 0 });
    putCard(s0, "ice-wall", "corp:rd", { id: "seen-0", index: 1 });
    putCard(s0, "enigma", "corp:rd", { id: "seen-1", index: 2 });
    let s = installAndScore(s0, "accelerated-beta-test-1");

    s = choose(s, (id) => id.includes("look"));
    s = choose(s, (id) => id.includes("install") && id.includes("seen-0"));
    // Where to install: a new remote server.
    s = choose(s, (id) => id.includes("new_remote"));

    // The Corp is now asked about Enigma, the second card it looked at.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(
      s.pendingChoice?.options.some((o) => o.id.includes("seen-1")),
      "the open choice is about the second looked-at card",
    ).toBe(true);

    const runnerIce = engineIdView(s, "runner").servers.flatMap((x) => x.ice);
    expect(runnerIce).toContainEqual(
      expect.objectContaining({
        id: "seen-0",
        title: "Ice Wall",
        rezzed: true,
      }),
    );
  });
});
