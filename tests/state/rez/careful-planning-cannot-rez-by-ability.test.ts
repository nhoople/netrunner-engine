/**
 * Careful Planning stops a card ability's rez too, not only the rez action
 * (area 7, rez; TL-backfill-1 B1, written from the rules and printed text
 * alone).
 *
 * Careful Planning: "Play only as your first [click]. Choose 1 card
 * installed in the root of or protecting a remote server. That card cannot
 * be rezzed this turn."
 *
 * CR 1.2.2: "If a rule or ability directs something to happen, but another
 * effect states that it cannot happen, the "cannot" ability takes
 * precedence." CR 8.1.2b: "Card abilities can direct or allow the Corp to
 * rez cards at other times." CR 8.1.2: "To rez an unrezzed card is to turn
 * it faceup." A rez by a card ability is a rez, so "cannot be rezzed"
 * stops it.
 *
 * Formicary: "Whenever the Runner approaches a server, you may rez this
 * ice. If you do, move this ice to the innermost position protecting the
 * approached server. The Runner moves to this ice and encounters it."
 * Surat City Grid: "Whenever you rez another card in the root of or
 * protecting this server, you may rez 1 card, paying 2[credit] less."
 *
 * (Executive Boot Camp rezzes only when the Corp's turn begins and Amazon
 * Industrial Zone only when the Corp installs ice; Careful Planning lasts
 * only the Runner's turn, so neither can reach the chosen card.)
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { startRunAt } from "../../helpers/setup.js";

const CP = "careful-planning-1";
const FORMICARY = "formicary-1";
const PAD = "pad-campaign-1";
const SURAT = "surat-city-grid-1";
const ICE_WALL = "ice-wall-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** The Runner plays Careful Planning as their first click, choosing `cardId`. */
function carefulPlanning(s: GameState, cardId: string): GameState {
  s = play(s, CP);
  const choose = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!choose) {
    throw new Error(`Careful Planning does not offer ${cardId}`);
  }
  s = act(s, { type: "choose_option", optionId: choose.id });
  return toRunnerAction(s);
}

/**
 * Formicary protecting Remote 1 (with PAD Campaign in its root), at the
 * Runner's first action of turn 1, the Runner holding Careful Planning.
 */
function formicaryBoard(): GameState {
  let s = newGame({
    hq: ["formicary", "pad-campaign"],
    grip: ["careful-planning"],
  });
  s = corpInstall(s, FORMICARY, "new");
  s = corpInstall(s, PAD, { root: serverOf(s, FORMICARY) });
  s = toRunnerAction(s);
  // The Corp's credit pool: enough for any rez here; how it got there is
  // not what this test is about.
  s.corp.credits = 10;
  return s;
}

/**
 * Run HQ to the Runner's approach of the server (CR 6.9.4g), where
 * Formicary's ability may be used, and have the Corp use it if it is
 * offered.
 */
function runHqAndTryFormicary(s: GameState): GameState {
  s = startRunAt(s, "hq", "movement", null, { step: "run.approachServerPaw" });
  for (let i = 0; i < 4; i++) {
    const legal = legalActions(s);
    const formicary = legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId === FORMICARY,
    );
    if (formicary) return step(s, formicary);
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass || s.timingKey !== "run.approachServerPaw") return s;
    s = step(s, pass);
  }
  return s;
}

describe("Careful Planning: the chosen card cannot be rezzed this turn, by a card ability either (CR 1.2.2, 8.1.2b)", () => {
  it("Formicary chosen by Careful Planning is not rezzed by its own ability when the Runner approaches HQ", () => {
    let s = carefulPlanning(formicaryBoard(), FORMICARY);
    const credits = s.corp.credits;
    s = runHqAndTryFormicary(s);
    expect(s.cards[FORMICARY]?.rezzed).toBe(false);
    expect(s.cards[FORMICARY]?.zone).toBe("server:remote-1:ice");
    expect(s.corp.credits).toBe(credits);
  });

  it("control: without Careful Planning, the Corp rezzes Formicary with its ability, paying 2, and it moves to HQ", () => {
    let s = formicaryBoard();
    const credits = s.corp.credits;
    s = runHqAndTryFormicary(s);
    expect(s.cards[FORMICARY]?.rezzed).toBe(true);
    expect(s.cards[FORMICARY]?.zone).toBe("server:hq:ice");
    expect(s.corp.credits).toBe(credits - 2);
  });

  /**
   * Surat City Grid rezzed in Remote 1 with Ice Wall protecting it, PAD
   * Campaign in Remote 2; the Runner runs Remote 1 and the Corp rezzes Ice
   * Wall as the Runner approaches it, so Surat City Grid lets it rez 1
   * card. The Corp picks PAD Campaign if offered.
   */
  function suratBoard(withCarefulPlanning: boolean): GameState {
    let s = newGame({
      hq: ["surat-city-grid", "ice-wall", "pad-campaign"],
      grip: ["careful-planning"],
    });
    s = corpInstall(s, SURAT, "new");
    const remote = serverOf(s, SURAT);
    s = rez(s, SURAT);
    s = corpInstall(s, ICE_WALL, { ice: remote });
    s = corpInstall(s, PAD, "new");
    s = toRunnerAction(s);
    // The Corp's credit pool: enough for every rez here; how it got there
    // is not what this test is about.
    s.corp.credits = 10;
    if (withCarefulPlanning) s = carefulPlanning(s, PAD);
    s = startRunAt(s, remote, "approach_ice", 0);
    for (let i = 0; i < 4; i++) {
      const rezIce = legalActions(s).find(
        (a) => a.type === "rez_ice" && a.cardId === ICE_WALL,
      );
      if (rezIce) {
        s = step(s, rezIce);
        break;
      }
      s = step(s, { type: "pass_window" });
    }
    expect(s.cards[ICE_WALL]?.rezzed, "Ice Wall rezzed").toBe(true);
    const pad = s.pendingChoice?.options.find((o) => o.id.includes(PAD));
    return pad ? step(s, { type: "choose_option", optionId: pad.id }) : s;
  }

  it("PAD Campaign chosen by Careful Planning is not rezzed by Surat City Grid's ability", () => {
    const s = suratBoard(true);
    expect(s.cards[PAD]?.rezzed).toBe(false);
  });

  it("control: without Careful Planning, Surat City Grid's ability rezzes PAD Campaign", () => {
    const s = suratBoard(false);
    expect(s.cards[PAD]?.rezzed).toBe(true);
  });
});
