/**
 * Charm Offensive: when the Archives run ends, the Runner may trash 1
 * rezzed copy of a card they accessed in Archives; an unrezzed copy and a
 * card of another title are not valid targets. Expected values come from the
 * printed text and the Comprehensive Rules (v26.03) alone.
 *
 * - Charm Offensive: "Run Archives. When that run ends, you may trash 1
 *   rezzed copy of a card you accessed in Archives during that run."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that instruction".
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Corp installs three PAD Campaigns, each in a
 * new remote, and rezzes the second; the Runner runs the first one's server
 * and pays to trash it, so a faceup PAD Campaign is in Archives. On its
 * next turn the Corp installs and rezzes Adonis Campaign in a new remote,
 * and the Runner plays Charm Offensive.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const IN_ARCHIVES = "pad-campaign-1";
const REZZED_PAD = "pad-campaign-2";
const UNREZZED_PAD = "pad-campaign-3";
const ADONIS = "adonis-campaign-1";
const CHARM = "charm-offensive-1";

/** The choice Charm Offensive opens as its Archives run ends. */
function atRunEnd(): GameState {
  let s = newGame({
    hq: ["pad-campaign", "pad-campaign", "pad-campaign", "adonis-campaign"],
    grip: ["charm-offensive"],
  });
  s = corpInstall(s, IN_ARCHIVES, "new");
  s = corpInstall(s, REZZED_PAD, "new");
  s = corpInstall(s, UNREZZED_PAD, "new");
  s = rez(s, REZZED_PAD);
  s = startRun(s, serverOf(s, IN_ARCHIVES), "breach", null);
  s = act(s, { type: "access_card", cardId: IN_ARCHIVES });
  s = act(s, { type: "trash_accessed", cardId: IN_ARCHIVES });
  expect(s.corp.discardPile).toEqual([IN_ARCHIVES]);
  expect(s.cards[IN_ARCHIVES]!.faceup).toBe(true);

  s = toCorpAction(s);
  // Enough credits to rez Adonis Campaign: set, not earned.
  s.corp.credits = 10;
  s = corpInstall(s, ADONIS, "new");
  s = rez(s, ADONIS);
  s = toRunnerAction(s);
  s = act(s, { type: "play_event", cardId: CHARM, serverId: "archives" });
  s = passRun(s);
  expect(s.run).toBeNull();
  return s;
}

describe("Charm Offensive trashes a rezzed copy of a card accessed in Archives (card text, CR 1.15.2b)", () => {
  it("the Runner is offered exactly the rezzed PAD Campaign and declining; trashing it puts it in Archives, and the unrezzed PAD Campaign and Adonis Campaign stay", () => {
    let s = atRunEnd();
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice!.options;
    expect(anyOrder(options.map((o) => o.id))).toEqual(
      anyOrder([REZZED_PAD, "decline"]),
    );
    expect(options.find((o) => o.id === REZZED_PAD)!.label).toContain(
      "PAD Campaign",
    );
    const credits = s.runner.credits;
    s = act(s, { type: "choose_option", optionId: REZZED_PAD });
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[REZZED_PAD]!.zone).toBe("corp:archives");
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder([IN_ARCHIVES, REZZED_PAD]),
    );
    expect(s.cards[UNREZZED_PAD]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[ADONIS]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[ADONIS]!.rezzed).toBe(true);
    expect(s.runner.credits).toBe(credits);
  });

  it("control: declining moves nothing", () => {
    let s = atRunEnd();
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual([IN_ARCHIVES]);
    expect(s.cards[REZZED_PAD]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[REZZED_PAD]!.rezzed).toBe(true);
    expect(s.cards[UNREZZED_PAD]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[ADONIS]!.zone).toMatch(/^server:remote-\d+:root$/);
  });
});
