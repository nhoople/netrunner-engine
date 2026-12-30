/**
 * Restoring Face reveals and trashes 1 installed sysop, executive or clone
 * card and, if it does, removes up to 2 bad publicity, written from the CR
 * and the printed text alone.
 *
 * Restoring Face: "Reveal and trash 1 of your installed sysop, executive,
 * or clone cards. If you do, remove up to 2 bad publicity."
 * Elizabeth Mills and Tori Hanzo are executive cards.
 *
 * - CR 1.21.2a: the Corp may look at facedown cards it controls, so its
 *   options name them.
 * - CR 1.15.2b: the Corp picks among valid cards only; a lone valid card is
 *   the only pick.
 * - CR 1.19.1: trashing moves a card to its owner's discard pile; a revealed
 *   card trashed from the root is seen by both players (CR 1.13).
 * - CR 1.14.2 ("If you do"): with no card trashed, no bad publicity is
 *   removed.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  type Deal,
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  play,
  runnerInstall,
  takeOffer,
  toCorpAction,
} from "../../helpers/game.js";

/**
 * Corp turn 1: `installs` (Elizabeth Mills in a new remote, Tori Hanzo in
 * the root of HQ, both unrezzed), with Restoring Face in HQ and 3 bad
 * publicity.
 */
function board(
  installs: readonly ("elizabeth-mills" | "tori-hanzo")[],
  cards: Deal = {},
) {
  let s = newGame({ hq: ["restoring-face", ...installs], ...cards });
  for (const c of installs) {
    s = corpInstall(s, `${c}-1`, c === "tori-hanzo" ? { root: "hq" } : "new");
  }
  // Bad publicity to remove: how the Corp got it is not under test.
  s.corp.badPublicity = 3;
  return act(s, { type: "play_operation", cardId: "restoring-face-1" });
}

/** Removes the most bad publicity offered ("up to 2"), if a choice opens. */
function removeMost(s: GameState): GameState {
  if (!s.pendingChoice) return s;
  expect(s.pendingChoice.chooser).toBe("corp");
  const ids = s.pendingChoice.options.map((o) => o.id);
  expect(ids).toHaveLength(3);
  return act(s, {
    type: "choose_option",
    optionId: ids.find((id) => id.endsWith("2"))!,
  });
}

describe("Restoring Face: reveal and trash 1 installed sysop, executive or clone card; if you do, remove up to 2 bad publicity (CR 1.15.2b, 1.14.2)", () => {
  it("only Elizabeth Mills installed: the Corp is still asked, since she is unrezzed (CR 10.2.2b); she is trashed faceup, and bad publicity goes 3 to 1", () => {
    let s = board(["elizabeth-mills"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "restoring-face:elizabeth-mills-1",
    ]);
    s = act(s, {
      type: "choose_option",
      optionId: "restoring-face:elizabeth-mills-1",
    });
    s = removeMost(s);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["elizabeth-mills-1"]!.zone).toBe("corp:archives");
    expect(s.cards["elizabeth-mills-1"]!.faceup).toBe(true);
    expect(s.corp.badPublicity).toBe(1);
  });

  it("Elizabeth Mills and Tori Hanzo installed: the Corp is offered both, picks Tori Hanzo, which is trashed faceup; Elizabeth stays; bad publicity goes 3 to 1", () => {
    let s = board(["elizabeth-mills", "tori-hanzo"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice!.options;
    expect(options).toHaveLength(2);
    const named = ["elizabeth-mills-1", "tori-hanzo-1"].filter((id) =>
      options.some((o) => o.id.includes(id)),
    );
    expect(anyOrder(named)).toEqual(
      anyOrder(["elizabeth-mills-1", "tori-hanzo-1"]),
    );
    const tori = options.find((o) => o.id.includes("tori-hanzo-1"))!;
    s = removeMost(act(s, { type: "choose_option", optionId: tori.id }));
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["tori-hanzo-1"]!.zone).toBe("corp:archives");
    expect(s.cards["tori-hanzo-1"]!.faceup).toBe(true);
    expect(s.cards["elizabeth-mills-1"]!.zone).not.toBe("corp:archives");
    expect(s.corp.badPublicity).toBe(1);
  });

  it("the Corp's options name its own unrezzed executives by title, since it may look at facedown cards it controls (CR 1.21.2a)", () => {
    const s = board(["elizabeth-mills", "tori-hanzo"]);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice!.options.map((o) => o.label).sort()).toEqual([
      "Trash Elizabeth Mills",
      "Trash Tori Hanzō",
    ]);
  });

  it("the card is revealed, so Hyoubu Institute gains 1 credit for the turn's first reveal, and both players may see it (CR 1.21.3)", () => {
    const played = board(["elizabeth-mills"], {
      corpIdentity: "hyoubu-institute-absolute-clarity",
    });
    const credits = played.corp.credits;
    const s = removeMost(
      act(played, {
        type: "choose_option",
        optionId: "restoring-face:elizabeth-mills-1",
      }),
    );
    expect(s.corp.credits).toBe(credits + 1);
    expect(
      s.reveals?.flatMap((event) => event.cards.map((c) => c.title)),
    ).toEqual(["Elizabeth Mills"]);
  });

  it("abilities met by the reveal resolve before the card is trashed (CR 9.11.4e): PAD Tap is offered while Elizabeth Mills is still installed", () => {
    let s = newGame({
      corpIdentity: "hyoubu-institute-absolute-clarity",
      hq: ["restoring-face", "elizabeth-mills"],
      rd: Array<string>(8).fill("ice-wall"),
      grip: ["pad-tap"],
    });
    s = corpInstall(s, "elizabeth-mills-1", "new");
    s = runnerInstall(endTurn(s), "pad-tap-1");
    s = toCorpAction(endTurn(s));
    s.corp.badPublicity = 3;
    s = takeOffer(
      play(s, "restoring-face-1"),
      "restoring-face:elizabeth-mills-1",
    );
    expect(s.pendingChoice?.sourceId).toBe("pad-tap-1");
    expect(s.cards["elizabeth-mills-1"]!.zone).not.toBe("corp:archives");
    s = removeMost(declineOffer(s));
    expect(s.cards["elizabeth-mills-1"]!.zone).toBe("corp:archives");
    expect(s.cards["elizabeth-mills-1"]!.faceup).toBe(true);
    expect(s.corp.badPublicity).toBe(1);
  });

  it("control: with no sysop, executive or clone installed, nothing is trashed and bad publicity stays 3", () => {
    const s = board([]);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["restoring-face-1"]);
    expect(s.corp.badPublicity).toBe(3);
  });
});
