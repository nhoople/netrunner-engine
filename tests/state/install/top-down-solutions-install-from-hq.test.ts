/**
 * Top-Down Solutions: "Draw 2 cards. Install up to 2 cards from HQ (one at
 * a time)."
 *
 * Each install is a normal install (CR 8.5.16): the text names no
 * destination, so the Corp may declare any server the card may go in, an
 * existing one or a new remote (CR 8.5.2a): an asset in a remote's root
 * (CR 8.5.2b, 4.6.6e), an upgrade in any root (CR 8.5.2c) unless it says
 * "Remote server only." (CR 8.5.12), ice protecting any server. An asset
 * put where an asset already is trashes it (CR 8.5.6a), and ice pays its
 * install cost (CR 1.16.6b).
 *
 * Setup by legal moves on turn 1: PAD Campaign in a new remote (remote-1),
 * Ice Wall protecting HQ, then Top-Down Solutions is played.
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
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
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

/** Turn 1: PAD Campaign in remote-1, Ice Wall on HQ, Top-Down Solutions played. */
function played(): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "top-down-solutions",
      "pad-campaign",
      "adonis-campaign",
      "ice-wall",
      "enigma",
      "manegarm-skunkworks",
      "calibration-testing",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  const remote = serverOf(s, "pad-campaign-1");
  s = play(s, "top-down-solutions-1");
  return { s, remote };
}

describe("Top-Down Solutions installs from HQ as a normal install (CR 8.5.2a, 8.5.16)", () => {
  it("an asset may go in the root of the existing remote or a new one, not a central root (CR 8.5.2a, 8.5.2b)", () => {
    const { s, remote } = played();
    const t = choose(s, "choose-card:adonis-campaign-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("an asset installed where PAD Campaign is trashes PAD Campaign, and goes in facedown (CR 8.5.6a, 8.5.2)", () => {
    const { s, remote } = played();
    let t = choose(s, "choose-card:adonis-campaign-1");
    const to = optionIds(t).find((id) => id.endsWith(`:${remote}`));
    expect(to, `an option for ${remote}`).toBeDefined();
    t = choose(t, to!);
    // The asset already there must be trashed (CR 8.5.6a).
    if (optionIds(t).includes("choose-card:pad-campaign-1")) {
      t = choose(t, "choose-card:pad-campaign-1");
    }
    expect(t.corp.discardPile).toContain("pad-campaign-1");
    expect(t.cards["adonis-campaign-1"]!.zone).toBe(`server:${remote}:root`);
    expect(t.cards["adonis-campaign-1"]!.faceup).toBe(false);
  });

  it("an upgrade may go in the root of any server, central or remote (CR 8.5.2c)", () => {
    const { s, remote } = played();
    const t = choose(s, "choose-card:manegarm-skunkworks-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
  });

  it('Calibration Testing, "Remote server only.", is not offered a central root (CR 8.5.12)', () => {
    const { s, remote } = played();
    const t = choose(s, "choose-card:calibration-testing-1");
    expect(destinations(t)).toEqual(anyOrder([NEW, remote]));
  });

  it("ice may protect any server, and pays 1 credit to go on HQ over Ice Wall (CR 1.16.6b, 8.5.2d)", () => {
    const { s, remote } = played();
    const before = snapshot(s);
    let t = choose(s, "choose-card:enigma-1");
    expect(destinations(t)).toEqual(
      anyOrder([NEW, "hq", "rd", "archives", remote]),
    );
    t = choose(t, "install-dest:hq");
    expectStateDelta(before, t, {
      "corp.credits": -1,
      "cards.enigma-1.zone": { from: "corp:hq", to: "server:hq:ice" },
    });
  });

  it("installs a second card, one at a time, and then offers no third (CR 1.15.2)", () => {
    const { s, remote } = played();
    let t = choose(s, "choose-card:manegarm-skunkworks-1");
    t = choose(t, "install-dest:rd");
    expect(t.cards["manegarm-skunkworks-1"]!.zone).toBe("server:rd:root");
    // The second card is chosen after the first is installed.
    expect(optionIds(t)).toContain("choose-card:calibration-testing-1");
    t = choose(t, "choose-card:calibration-testing-1");
    const to = optionIds(t).find((id) => id.endsWith(`:${remote}`));
    t = choose(t, to!);
    if (t.pendingChoice?.options.some((o) => o.id === "choose-cards-done")) {
      // Installing an upgrade, the Corp may trash none there (CR 8.5.6a).
      t = choose(t, "choose-cards-done");
    }
    expect(t.cards["calibration-testing-1"]!.zone).toBe(
      `server:${remote}:root`,
    );
    expect(t.cards["pad-campaign-1"]!.zone).toBe(`server:${remote}:root`);
    expect(optionIds(t).filter((id) => id.startsWith("choose-card:"))).toEqual(
      [],
    );
  });
});
