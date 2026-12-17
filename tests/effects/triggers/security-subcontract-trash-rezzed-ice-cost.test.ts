/**
 * Security Subcontract: the Corp pays [click] and trashes a rezzed piece of
 * ice of its choice to gain 4 credits; an unrezzed piece of ice cannot pay
 * the cost. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Security Subcontract: "[click], trash a rezzed piece of ice: Gain
 *   4[credit]."
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 *   out its effects and makes any choices required."
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Corp installs Ice Wall on HQ, Enigma on R&D
 * and Ice Wall on Archives; the Runner runs HQ and then R&D, and the Corp
 * rezzes the ice there as the Runner approaches it (each ends the run). On
 * its next turn the Corp installs and rezzes Security Subcontract.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const HQ_ICE_WALL = "ice-wall-1";
const ENIGMA = "enigma-1";
const ARCHIVES_ICE_WALL = "ice-wall-2";
const SUBCONTRACT = "security-subcontract-1";
const ABILITY = {
  type: "use_paid_ability",
  cardId: SUBCONTRACT,
  abilityId: "security-subcontract-gain",
} as const;

/** The Corp's action with Security Subcontract rezzed and 0 credits. */
function board(withEnigma: boolean): GameState {
  let s = newGame({
    hq: ["ice-wall", "enigma", "ice-wall", "security-subcontract"],
  });
  s = corpInstall(s, HQ_ICE_WALL, { ice: "hq" });
  if (withEnigma) s = corpInstall(s, ENIGMA, { ice: "rd" });
  s = corpInstall(s, ARCHIVES_ICE_WALL, { ice: "archives" });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [HQ_ICE_WALL] });
  s = passRun(s);
  if (withEnigma) {
    s = startRun(toRunnerAction(s), "rd", "encounter_ice", 0, {
      rez: [ENIGMA],
    });
    s = passRun(s);
  }
  s = toCorpAction(s);
  s = corpInstall(s, SUBCONTRACT, "new");
  s = rez(s, SUBCONTRACT);
  s = toCorpAction(s);
  expect(s.cards[HQ_ICE_WALL]!.rezzed).toBe(true);
  expect(s.cards[ARCHIVES_ICE_WALL]!.rezzed).toBe(false);
  if (withEnigma) expect(s.cards[ENIGMA]!.rezzed).toBe(true);
  // The gain is counted from 0: set, not spent.
  s.corp.credits = 0;
  return s;
}

describe("Security Subcontract: the Corp chooses the rezzed ice its cost trashes (card text, CR 1.14.5)", () => {
  it("the Corp is offered exactly the rezzed Ice Wall and Enigma; choosing Enigma trashes it, spends a click and gains 4", () => {
    let s = board(true);
    const before = snapshot(s);
    s = act(s, ABILITY);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const options = s.pendingChoice!.options;
    expect(anyOrder(options.map((o) => o.label))).toEqual(
      anyOrder(["Trash Ice Wall", "Trash Enigma"]),
    );
    expect(options.map((o) => o.id).join(" ")).not.toContain(ARCHIVES_ICE_WALL);
    s = act(s, {
      type: "choose_option",
      optionId: options.find((o) => o.id.includes(ENIGMA))!.id,
    });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": 4,
      "corp.clicks": -1,
      [`cards.${ENIGMA}.zone`]: { from: "server:rd:ice", to: "corp:archives" },
    });
    expect(s.servers.rd.ice).toEqual([]);
    expect(s.servers.hq.ice).toEqual([HQ_ICE_WALL]);
    expect(s.servers.archives.ice).toEqual([ARCHIVES_ICE_WALL]);
  });

  it("control: with only the rezzed Ice Wall and the unrezzed one, the rezzed Ice Wall is trashed with no choice and the Corp gains 4", () => {
    let s = board(false);
    const before = snapshot(s);
    s = act(s, ABILITY);
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.credits": 4,
      "corp.clicks": -1,
      [`cards.${HQ_ICE_WALL}.zone`]: {
        from: "server:hq:ice",
        to: "corp:archives",
      },
    });
    expect(s.servers.archives.ice).toEqual([ARCHIVES_ICE_WALL]);
  });
});
