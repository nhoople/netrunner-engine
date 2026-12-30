/**
 * Peer Review: "Reveal all but 1 card in HQ. Gain 7[credit]. You may
 * install 1 card from HQ in the root of a remote server."
 *
 * The install is a normal install (CR 8.5.16) limited by its text to a
 * remote server's root: an existing remote or a new one (CR 8.5.2a), never
 * a central root, even for an upgrade that could go there (CR 8.5.2c).
 * Ice is never installed in a root (CR 4.6.6e, 8.5.2d), so it is not a
 * card this install can choose (CR 1.15.2b). An asset put where an asset
 * already is trashes it (CR 8.5.6a).
 *
 * Setup by legal moves on turn 1: PAD Campaign in a new remote, then Peer
 * Review is played (5 credits: pays 4, gains 7), and the Corp keeps one
 * card unrevealed.
 *
 * Option ids: `choose-card:<id>` picks a card, `choose-cards-done` stops,
 * `install-dest:<server>` or `install-dest-trash:<server>` declares the
 * destination (`__new_remote__` for a new remote).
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
import { corpInstall, newGame, play, serverOf } from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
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

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/**
 * Turn 1: PAD Campaign in `remote`, Peer Review played and its card to keep
 * unrevealed chosen (the default card, corp-asset-1): the Corp is choosing
 * the card to install.
 */
function played(more: string[] = []): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "peer-review",
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "manegarm-skunkworks",
      "calibration-testing",
      ...more,
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = play(s, "peer-review-1");
  s = choose(s, "choose-card:corp-asset-1");
  return { s, remote };
}

describe("Peer Review installs from HQ in the root of a remote server (CR 8.5.2a, 8.5.16)", () => {
  it("ice is not a card it can install, and gaining 7 left the Corp at 8 credits (CR 1.15.2b, 4.6.6e)", () => {
    const { s } = played();
    expect(optionIds(s)).not.toContain("choose-card:ice-wall-1");
    expect(optionIds(s)).toContain("choose-card:adonis-campaign-1");
    expect(s.corp.credits).toBe(5 - 4 + 7);
  });

  it("an agenda, an asset and an upgrade are each offered, and the Corp may install none", () => {
    const { s } = played(["project-atlas"]);
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder([
        "choose-card:project-atlas-1",
        "choose-card:adonis-campaign-1",
        "choose-card:manegarm-skunkworks-1",
        "choose-card:calibration-testing-1",
        "choose-card:corp-asset-1",
        "choose-cards-done",
      ]),
    );
  });

  it("an asset may go in the existing remote's root or a new remote (CR 8.5.2a, 8.5.2b)", () => {
    const { s, remote } = played();
    const t = choose(s, "choose-card:adonis-campaign-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("an asset installed where PAD Campaign is trashes PAD Campaign (CR 8.5.6a)", () => {
    const { s, remote } = played();
    let t = choose(s, "choose-card:adonis-campaign-1");
    t = choose(
      t,
      optionIds(t).find((id) => id.endsWith(`:${remote}`))!,
    );
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.zone).toBe(`server:${remote}:root`);
    expect(t.cards["adonis-campaign-1"]!.faceup).toBe(false);
  });

  it("an upgrade that may go in any root is still offered only remote roots, as the text says (CR 8.5.2c, 1.2.1)", () => {
    const { s, remote } = played();
    const t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it('Calibration Testing, "Remote server only.", may go in the existing remote\'s root (CR 8.5.12)', () => {
    const { s, remote } = played();
    let t = choose(s, "choose-card:calibration-testing-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
    t = choose(
      t,
      optionIds(t).find((id) => id.endsWith(`:${remote}`))!,
    );
    if (optionIds(t).includes("choose-cards-done")) {
      // An upgrade trashes nothing there unless the Corp picks it (CR 8.5.6a).
      t = choose(t, "choose-cards-done");
    }
    expect(t.cards["calibration-testing-1"]!.zone).toBe(
      `server:${remote}:root`,
    );
    expect(t.cards["pad-campaign-1"]!.zone).toBe(`server:${remote}:root`);
  });
});
