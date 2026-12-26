/**
 * The question of which credits to pay with is seen by both players and by a
 * spectator, so it does not name a card one of them may not see.
 *
 * - An accessed card: "the Corp is allowed to look at it as well, except when
 *   the card is being accessed from R&D" (CR 7.1.2). A spectator may look at
 *   neither that card nor a facedown one in a root (CR 1.21.2, 10.2.2a).
 * - A facedown installed card the Corp pays for: the Runner is told which card
 *   it is by its place, which is open (CR 4.6.3, 10.2.3a, 10.2.3b).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";

/** The Runner, with Paricia installed, is asked how to pay for trashing PAD Campaign. */
function payingToTrash(s: GameState, server: ServerId): GameState {
  s = toRunnerAction(runnerInstall(toRunnerAction(s), "paricia-1"));
  s = runToAccess(s, server, PAD);
  return takeListed(s, { type: "trash_accessed", cardId: PAD }).state;
}

describe("the question of how to pay an accessed card's trash cost (CR 1.10.3c)", () => {
  it("does not tell the Corp or a spectator which R&D card it is (CR 7.1.2, 10.2.2a)", () => {
    // The Corp draws the first card on their turn.
    const s = payingToTrash(
      newGame({ rd: ["hedge-fund", "pad-campaign"], grip: ["paricia"] }),
      "rd",
    );
    const prompt =
      "Paying 4[credit] for trashing the accessed card: choose how many come from Paricia.";
    expect(s.pendingChoice).toMatchObject({ chooser: "runner", prompt });
    for (const viewer of ["corp", "spectator"] as const) {
      const view = getPublicView(s, viewer);
      expect(view.pendingChoice).toMatchObject({ prompt });
      expect(JSON.stringify(view)).not.toMatch(/PAD Campaign|pad-campaign/);
    }
  });

  it("does not tell a spectator which facedown card in a remote it is (CR 1.21.2, 10.2.2a)", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["paricia"] });
    s = endTurn(corpInstall(s, PAD, "new"));
    s = payingToTrash(s, serverOf(s, PAD));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(JSON.stringify(getPublicView(s, "spectator"))).not.toMatch(
      /PAD Campaign|pad-campaign/,
    );
  });
});

describe("the question of how the Corp pays to rez a facedown card (CR 8.1.2e, 1.10.3c)", () => {
  it("tells the Runner where the card is, and not which card it is (CR 10.2.2a, 10.2.3b)", () => {
    let s = newGame({ hq: ["mumba-temple", "pad-campaign"] });
    s = rez(corpInstall(s, "mumba-temple-1", "new"), "mumba-temple-1");
    s = corpInstall(s, PAD, "new");
    s = rez(s, PAD);
    expect(s.pendingChoice).toMatchObject({
      chooser: "corp",
      prompt:
        "Paying 2[credit] for rezzing the facedown card in the root of Remote 2: choose how many come from Mumba Temple.",
    });
    expect(JSON.stringify(getPublicView(s, "runner"))).not.toMatch(
      /PAD Campaign|pad-campaign/,
    );
  });
});
