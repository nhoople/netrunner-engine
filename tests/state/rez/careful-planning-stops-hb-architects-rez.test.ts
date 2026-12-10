/**
 * A card Careful Planning chose cannot be rezzed by Haas-Bioroid:
 * Architects of Tomorrow that turn (area 7, rez; written from the rules
 * and printed text alone).
 *
 * Careful Planning: "Play only as your first [click]. Choose 1 card
 * installed in the root of or protecting a remote server. That card cannot
 * be rezzed this turn."
 *
 * Haas-Bioroid: Architects of Tomorrow: "The first time each turn the
 * Runner passes a rezzed piece of bioroid ice, you may rez 1 bioroid card,
 * paying 4[credit] less."
 *
 * CR 8.1.2b: "Card abilities can direct or allow the Corp to rez cards at
 * other times." CR 1.2.2: "If a rule or ability directs something to
 * happen, but another effect states that it cannot happen, the "cannot"
 * ability takes precedence." So HB's ability cannot rez the chosen card.
 *
 * Zed 1.0 (bioroid ice, rez cost 2): its subroutines do core damage only
 * "If the Runner has lost [click] to break a subroutine during this run",
 * so a Runner who breaks none passes it. One Zed 1.0 protects HQ, and one
 * each of two remote servers. The Runner chooses one remote's Zed with Careful
 * Planning, runs HQ, and passes the HQ Zed (rezzed on approach); HB's
 * ability then lets the Corp rez a bioroid card for 2 - 4, so 0. It can
 * still rez the other remote's Zed (so the ability does resolve), but not
 * the chosen one. Control: without Careful Planning, it can rez that one.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  startRun,
} from "../../helpers/game.js";

const ZED_HQ = "zed-1-0-1";
const ZED_REMOTE = "zed-1-0-2";
const ZED_OTHER = "zed-1-0-3";

/**
 * Zed 1.0 on HQ and on two remotes, HB the Corp's identity; on the Runner's
 * first turn the first click is Careful Planning on the remote's Zed (or,
 * for the control, a credit), then a run on HQ passes the HQ Zed, rezzed
 * by the Corp on approach. Returns the state once the Runner has passed it.
 */
function passHqZed(carefulPlanning: boolean): GameState {
  let s = newGame({
    hq: ["zed-1-0", "zed-1-0", "zed-1-0"],
    grip: ["careful-planning"],
    corpIdentity: "haas-bioroid-architects-of-tomorrow",
  });
  s = corpInstall(s, ZED_HQ, { ice: "hq" });
  s = corpInstall(s, ZED_REMOTE, "new");
  s = corpInstall(s, ZED_OTHER, "new");
  s = endTurn(s);
  if (carefulPlanning) {
    s = play(s, "careful-planning-1");
    const target = s.pendingChoice?.options.find((o) =>
      o.id.endsWith(ZED_REMOTE),
    );
    expect(target, "Careful Planning offers the remote's Zed").toBeDefined();
    s = act(s, { type: "choose_option", optionId: target!.id });
  } else {
    s = act(s, { type: "basic_gain_credit" });
  }
  return startRun(s, "hq", "movement", 0, { rez: [ZED_HQ] });
}

/** Each state the Corp can reach by answering the choice open now. */
function answers(s: GameState): GameState[] {
  const options = legalActions(s).filter((a) => a.type === "choose_option");
  if (options.length === 0) return [s];
  return options.map((option) => {
    const result = applyAction(s, option);
    if (!result.ok) throw new Error(`${option.type}: ${result.error}`);
    return result.state;
  });
}

describe("Careful Planning's chosen card cannot be rezzed by Haas-Bioroid: Architects of Tomorrow (CR 1.2.2, 8.1.2b)", () => {
  it("after the Runner passes rezzed bioroid ice, no answer to HB's ability rezzes the Zed 1.0 Careful Planning chose", () => {
    const s = passHqZed(true);
    expect(s.cards[ZED_HQ]!.rezzed).toBe(true);
    const outcomes = answers(s);
    expect(
      outcomes.some((after) => after.cards[ZED_OTHER]!.rezzed),
      "HB's ability can rez the Zed Careful Planning did not choose",
    ).toBe(true);
    const rezzed = outcomes.map((after) => after.cards[ZED_REMOTE]!.rezzed);
    expect(rezzed).not.toContain(true);
  });

  it("control: without Careful Planning, HB's ability can rez that Zed 1.0 for 0", () => {
    const s = passHqZed(false);
    const rezzedFor0 = answers(s).filter(
      (after) =>
        after.cards[ZED_REMOTE]!.rezzed &&
        after.corp.credits === s.corp.credits,
    );
    expect(rezzedFor0).toHaveLength(1);
  });
});
