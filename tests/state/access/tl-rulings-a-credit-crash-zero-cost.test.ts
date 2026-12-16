/**
 * TL-rulings batch a, item 5: Credit Crash on an accessed card whose rez
 * cost is 0.
 *
 * Credit Crash: "Make a run. Trash the first non-agenda card you access
 * during this run at no cost. The Corp can spend credits equal to the rez
 * or play cost of the accessed card to prevent this trash."
 * CR 1.16.1d: "A cost of 0 can still be paid by a player, even though no
 * items are paid. Costs of 0 are not paid automatically. A player pays a
 * cost of 0 by explicitly announcing they are paying it."
 * CR 1.16.11b: "[instructions] unless [player] [cost]": "If the indicated
 * player pays the indicated cost, the indicated instructions are not
 * resolved. Otherwise, that instruction is resolved."
 *
 * Jackson Howard (asset, rez cost 0); PAD Campaign (asset, rez cost 2).
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * `asset` installed alone in a remote; on the Runner's turn they play
 * Credit Crash on it, reach the breach and access it.
 */
function creditCrashAccess(asset: string): GameState {
  let s = newGame({ hq: [asset], grip: ["credit-crash"] });
  s = corpInstall(s, `${asset}-1`, "new");
  s = toRunnerAction(s);
  s = act(s, {
    type: "play_event",
    cardId: "credit-crash-1",
    serverId: "remote-1",
  });
  // Walk the run Credit Crash started to the breach, passing every window.
  s = walkToBreach(s);
  return step(s, { type: "access_card", cardId: `${asset}-1` });
}

/**
 * Pass every window of the run in progress until the breach (startRunAt
 * starts a run with the basic action; Credit Crash has started this one).
 */
function walkToBreach(s: GameState): GameState {
  for (let i = 0; i < 30 && !s.run?.breaching; i++) {
    const r = applyAction(s, { type: "pass_window" });
    if (!r.ok) {
      s = step(s, { type: "continue_run" });
      continue;
    }
    s = r.state;
  }
  return s;
}

const corpCreditCrashChoice = (s: GameState) =>
  s.pendingChoice?.sourceId === "credit-crash-1" &&
  s.pendingChoice.chooser === "corp"
    ? s.pendingChoice
    : null;

describe("Credit Crash: the Corp may pay the accessed card's rez cost to prevent the trash (CR 1.16.1d, 1.16.11b)", () => {
  // TL-rulings finding: on a card with rez cost 0 the Corp is not asked and the card is not trashed, as if the 0 were paid automatically, CR 1.16.1d
  it.skip("rez cost 0 (Jackson Howard): the Corp is asked whether to pay 0, and declining lets Credit Crash trash it (CR 1.16.1d; filed, area 11)", () => {
    let s = creditCrashAccess("jackson-howard");
    const choice = corpCreditCrashChoice(s);
    expect(choice, "the Corp is asked whether to pay the 0").not.toBeNull();
    expect(choice!.options.map((o) => o.id)).toHaveLength(2);
    s = step(s, { type: "choose_option", optionId: "unless-instruction" });
    expect(s.corp.discardPile).toContain("jackson-howard-1");
  });

  // TL-rulings finding: as above, the Corp cannot announce paying the 0 to keep the card, CR 1.16.1d
  it.skip("rez cost 0 (Jackson Howard): the Corp may pay 0 to keep it installed (CR 1.16.1d; filed, area 11)", () => {
    let s = creditCrashAccess("jackson-howard");
    expect(
      corpCreditCrashChoice(s),
      "the Corp is asked whether to pay the 0",
    ).not.toBeNull();
    const credits = s.corp.credits;
    s = step(s, { type: "choose_option", optionId: "unless-pay" });
    expect(s.cards["jackson-howard-1"]!.zone).toBe("server:remote-1:root");
    expect(s.corp.credits).toBe(credits);
  });

  it("control: rez cost 2 (PAD Campaign): the Corp is asked, and declining lets Credit Crash trash it (CR 1.16.11b)", () => {
    let s = creditCrashAccess("pad-campaign");
    expect(
      corpCreditCrashChoice(s),
      "the Corp is asked whether to pay the 2",
    ).not.toBeNull();
    s = step(s, { type: "choose_option", optionId: "unless-instruction" });
    expect(s.corp.discardPile).toContain("pad-campaign-1");
  });
});
