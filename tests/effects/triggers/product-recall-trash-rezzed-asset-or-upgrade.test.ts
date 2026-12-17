/**
 * Product Recall: the Corp trashes a rezzed asset or upgrade of its choice
 * and gains its trash cost; unrezzed cards and ice are not valid targets.
 * Expected values come from the printed text and the Comprehensive Rules
 * (v26.03) alone.
 *
 * - Product Recall: "Trash a rezzed asset or upgrade. If you do, gain
 *   credits equal to its trash cost."
 * - PAD Campaign: trash cost 4. Caprice Nisei: trash cost 1. Adonis
 *   Campaign: trash cost 3.
 * - CR 2.6.1: "Assets, upgrades, and some ice and operations have trash
 *   costs. A trash cost is a number appearing in the lower-right corner of
 *   the card within a {trashcost} symbol."
 * - CR 1.14.5: the controller of an ability makes any choices required.
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction."
 *
 * Set up by legal actions: the Corp installs Ice Wall on HQ, PAD Campaign
 * and Caprice Nisei each in a new remote, rezzing both; the Runner runs HQ
 * and the Corp rezzes Ice Wall on approach (it ends the run); on its next
 * turn the Corp installs Adonis Campaign in a new remote, unrezzed.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  play,
  rez,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const ICE_WALL = "ice-wall-1";
const PAD = "pad-campaign-1";
const CAPRICE = "caprice-nisei-1";
const ADONIS = "adonis-campaign-1";
const RECALL = "product-recall-1";

/** The Corp's action with Product Recall in HQ and 0 credits. */
function board(withPad: boolean): GameState {
  let s = newGame({
    hq: [
      "ice-wall",
      "pad-campaign",
      "caprice-nisei",
      "adonis-campaign",
      "product-recall",
    ],
  });
  s = corpInstall(s, ICE_WALL, { ice: "hq" });
  if (withPad) {
    s = corpInstall(s, PAD, "new");
    s = rez(s, PAD);
  }
  s = corpInstall(s, CAPRICE, "new");
  s = rez(s, CAPRICE);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
  s = passRun(s);
  s = toCorpAction(s);
  s = corpInstall(s, ADONIS, "new");
  s = toCorpAction(s);
  expect(s.cards[ICE_WALL]!.rezzed).toBe(true);
  expect(s.cards[CAPRICE]!.rezzed).toBe(true);
  expect(s.cards[ADONIS]!.rezzed).toBe(false);
  if (withPad) expect(s.cards[PAD]!.rezzed).toBe(true);
  // The gain is counted from 0: set, not spent.
  s.corp.credits = 0;
  return s;
}

describe("Product Recall: the Corp chooses a rezzed asset or upgrade and gains its trash cost (card text, CR 2.6.1, 1.14.5, 1.15.2b)", () => {
  it("the Corp is offered exactly PAD Campaign and Caprice Nisei; choosing PAD Campaign trashes it and gains 4", () => {
    let s = board(true);
    s = play(s, RECALL);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const ids = s.pendingChoice!.options.map((o) => o.id);
    expect(ids).toHaveLength(2);
    expect(ids.some((id) => id.includes(PAD))).toBe(true);
    expect(ids.some((id) => id.includes(CAPRICE))).toBe(true);
    const titles = s.pendingChoice!.options.map((o) =>
      o.label.includes("PAD Campaign")
        ? "PAD Campaign"
        : o.label.includes("Caprice Nisei")
          ? "Caprice Nisei"
          : o.label,
    );
    expect(anyOrder(titles)).toEqual(
      anyOrder(["PAD Campaign", "Caprice Nisei"]),
    );
    const before = snapshot(s);
    s = act(s, {
      type: "choose_option",
      optionId: ids.find((id) => id.includes(PAD))!,
    });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": 4,
      [`cards.${PAD}.zone`]: { to: "corp:archives" },
    });
    expect(s.cards[CAPRICE]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[ADONIS]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[ICE_WALL]!.zone).toBe("server:hq:ice");
  });

  it("control: with only the rezzed Caprice Nisei and the unrezzed Adonis Campaign, Caprice Nisei is trashed with no choice and the Corp gains 1", () => {
    let s = board(false);
    const before = snapshot(s);
    s = play(s, RECALL);
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": 1,
      [`cards.${CAPRICE}.zone`]: { to: "corp:archives" },
    });
    expect(s.cards[ADONIS]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[ICE_WALL]!.zone).toBe("server:hq:ice");
  });
});
