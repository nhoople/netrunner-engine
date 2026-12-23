/**
 * Casting Call: "Install 1 agenda from HQ faceup and host this operation on
 * that agenda as a condition counter with "Whenever the Runner accesses
 * host agenda, they take 2 tags.""
 *
 * The install is a normal install (CR 8.5.16) of an agenda only, in the
 * root of a remote server (CR 8.5.2b), faceup as the text says instead of
 * facedown (CR 8.5.2, 1.2.1). An agenda where an asset is trashes it
 * (CR 8.5.6a). Casting Call is then hosted on the agenda (CR 1.13.1,
 * 1.13.14), so it does not go to Archives as a played operation would.
 *
 * Option ids: `choose-card:<id>` picks a card, `install-dest:<server>` or
 * `install-dest-trash:<server>` declares the destination (`__new_remote__`
 * for a new remote).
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
import { act, corpInstall, newGame, serverOf } from "../../helpers/game.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/** Answer each open choice: Hostile Takeover, then `server` (no trash asked). */
function answer(s: GameState, server: string): GameState {
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const ids = optionIds(s);
    const next =
      ids.find((id) => id === "choose-card:hostile-takeover-1") ??
      ids.find((id) => id === `install-dest:${server}`) ??
      ids.find((id) => id === `install-dest-trash:${server}`) ??
      // The asset there must go: a one-card pick of it, if asked.
      ids.find((id) => id === "choose-card:pad-campaign-1");
    if (!next) throw new Error(`unexpected choice: ${ids.join(", ")}`);
    s = choose(s, next);
  }
  return s;
}

function played(): GameState {
  const s = newGame({
    hq: ["casting-call", "hostile-takeover", "pad-campaign", "ice-wall"],
  });
  return act(s, { type: "play_operation", cardId: "casting-call-1" });
}

describe("Casting Call installs an agenda from HQ faceup and is hosted on it (CR 8.5.16, 1.13.1)", () => {
  it("only the agenda is offered, not an asset or ice (printed text)", () => {
    const s = played();
    expect(optionIds(s).filter((id) => id.startsWith("choose-card:"))).toEqual([
      "choose-card:hostile-takeover-1",
    ]);
  });

  it("the agenda is faceup in a new remote's root, and Casting Call is hosted on it rather than trashed (CR 8.5.2b, 1.13.1)", () => {
    const s = answer(played(), NEW);
    const server = serverOf(s, "hostile-takeover-1");
    expect(s.servers[server as never]!.root).toEqual(["hostile-takeover-1"]);
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(true);
    expect(s.cards["casting-call-1"]!.zone).toBe("hosted:hostile-takeover-1");
    expect(s.corp.discardPile).not.toContain("casting-call-1");
  });

  it("an agenda installed where PAD Campaign is trashes PAD Campaign (CR 8.5.6a)", () => {
    let s = newGame({
      hq: ["casting-call", "hostile-takeover", "pad-campaign"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = act(s, { type: "play_operation", cardId: "casting-call-1" });
    s = answer(s, remote);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expect(s.servers[remote as never]!.root).toEqual(["hostile-takeover-1"]);
    expect(s.cards["hostile-takeover-1"]!.faceup).toBe(true);
  });
});
