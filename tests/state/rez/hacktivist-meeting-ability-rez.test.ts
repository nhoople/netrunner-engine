/**
 * Hacktivist Meeting's additional cost applies to a rez by a card ability
 * (area 7, rez and derez; written from the rules and printed text alone).
 *
 * Hacktivist Meeting: "As an additional cost to rez non-ice cards, the
 * Corp must randomly trash a card from HQ."
 * Executive Boot Camp: "When your turn begins, you may rez a card,
 * lowering the rez cost by 1[credit]." It lowers the rez cost and ignores
 * no cost.
 *
 * CR 8.1.2d: "Before rezzing a card, the Corp must pay that card's rez
 * cost. This includes both rezzing in a paid ability window and rezzing
 * through a card ability." CR 8.1.2e: the Corp pays its rez cost
 * "accounting for any modifiers or additional costs". CR 1.16.4c: "If an
 * effect directs a player to install, rez, or play a card, but doing so has
 * an additional cost, the player is not forced to pay the additional cost.
 * If they decline to do so, they do not pay the install, rez, or play cost
 * either, and the card is not installed, rezzed, or played." CR 1.16.1: "If
 * a player cannot pay the full cost of an action or ability all at once
 * with cards and counters they control, they cannot use the effect
 * associated with that cost."
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { drive, optionIds, pick } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const BOOT_CAMP = "executive-boot-camp-1";
const PAD = "pad-campaign-1";
const HACKTIVIST = "hacktivist-meeting-1";

/**
 * Turn 1: the Corp installs and rezzes Executive Boot Camp and installs PAD
 * Campaign (rez cost 2) unrezzed; the Runner plays Hacktivist Meeting when
 * `hacktivist` is set, and takes credits with its other clicks. Returns at
 * Executive Boot Camp's "when your turn begins" choice on the Corp's turn 2
 * (CR 5.6.1d), before the mandatory draw.
 */
function bootCampChoice(options: {
  hacktivist: boolean;
  emptyHq?: boolean;
}): GameState {
  let s = newGame({
    hq: ["executive-boot-camp", "pad-campaign"],
    grip: ["hacktivist-meeting"],
    corpIdentity: "weyland-consortium-building-a-better-world",
  });
  if (options.emptyHq) {
    // The Corp starts with only these two cards in HQ; both are installed
    // on turn 1, so HQ is empty when its turn 2 begins.
    setZone(s, "corp:hq", [BOOT_CAMP, PAD]);
  }
  s = corpInstall(s, BOOT_CAMP, "new");
  s = rez(s, BOOT_CAMP);
  s = corpInstall(s, PAD, "new");
  s = endTurn(s);
  if (options.hacktivist) s = play(s, HACKTIVIST);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, (x) => x.pendingChoice !== null && x.activeSide === "corp");
  expect(s.pendingChoice?.sourceId).toBe(BOOT_CAMP);
  if (options.emptyHq) expect(s.corp.hand).toEqual([]);
  else expect(s.corp.hand.length).toBeGreaterThan(0);
  return s;
}

describe("Hacktivist Meeting's additional cost applies when a card ability rezzes a non-ice card (CR 1.16.4c, 8.1.2d, 8.1.2e)", () => {
  it("Executive Boot Camp rezzing PAD Campaign under Hacktivist Meeting trashes a card from HQ", () => {
    const s = bootCampChoice({ hacktivist: true });
    const before = snapshot(s);
    const after = pick(s, PAD);
    expect(after.cards[PAD]?.rezzed).toBe(true);
    expectStateDelta(before, after, {
      "corp.credits": -1,
      "corp.hand.length": -1,
      "corp.discardPile.length": 1,
    });
  });

  it("with HQ empty, Executive Boot Camp cannot rez PAD Campaign under Hacktivist Meeting (CR 1.16.1)", () => {
    const s = bootCampChoice({ hacktivist: true, emptyHq: true });
    for (const id of optionIds(s)) {
      const chosen = applyAction(s, { type: "choose_option", optionId: id });
      const rezzed = chosen.ok && chosen.state.cards[PAD]?.rezzed === true;
      expect(rezzed, `option ${id} rezzed PAD Campaign`).toBe(false);
    }
  });

  it("control: without Hacktivist Meeting, Executive Boot Camp rezzes PAD Campaign and HQ is unchanged", () => {
    const s = bootCampChoice({ hacktivist: false });
    const before = snapshot(s);
    const after = pick(s, PAD);
    expect(after.cards[PAD]?.rezzed).toBe(true);
    expectStateDelta(before, after, { "corp.credits": -1 });
    expect(after.corp.hand).toEqual(before.corp.hand);
    expect(after.corp.discardPile).toEqual(before.corp.discardPile);
  });

  it("control: with HQ empty and no Hacktivist Meeting, Executive Boot Camp rezzes PAD Campaign", () => {
    const s = bootCampChoice({ hacktivist: false, emptyHq: true });
    const after = pick(s, PAD);
    expect(after.cards[PAD]?.rezzed).toBe(true);
  });
});
