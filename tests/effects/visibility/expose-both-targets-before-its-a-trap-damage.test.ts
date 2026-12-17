/**
 * Satellite Uplink exposing It's a Trap! and a second card while Net
 * Shield can prevent the net damage (written from the rules and the
 * printed text alone).
 *
 * Satellite Uplink (event, play cost 2): "Expose up to 2 cards."
 * It's a Trap! (ice, rez cost 2): "Whenever this ice is exposed, do 2 net
 * damage."
 * Net Shield (program): "[interrupt] → The first time each turn you would
 * suffer net damage, you may pay 1[credit] to prevent 1 net damage."
 *
 * CR 1.15.2: "Immediately before an instruction becomes imminent, the
 * player resolving that instruction must first choose the targets required
 * by that instruction. For each time the instruction requires a player to
 * choose 1 or more objects ..., that player announces appropriate targets.
 * Once players are finished announcing targets for an instruction, the
 * instruction becomes imminent". CR 9.6.4b, example 2: "The Runner controls
 * Blackguard and plays Satellite Uplink, exposing 2 cards in a single
 * instruction. In the next checkpoint, two instances of Blackguard's
 * ability become pending". So both of Uplink's targets are announced before
 * either card is exposed, and It's a Trap!'s "whenever" ability resolves
 * after the expose, at the next checkpoint. CR 1.15.2e: "each object ...
 * can only be chosen as a target once for each announcement." CR 1.21.4:
 * only installed, unrezzed cards can be exposed.
 *
 * The Corp installs It's a Trap! protecting HQ and PAD Campaign in a new
 * remote on its first turn, both unrezzed. On the Runner's first turn the
 * Runner installs Net Shield (5 credits to 3) and plays Satellite Uplink (3
 * to 1) with four cards left in the grip.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
} from "../../helpers/game.js";
import { declineExposeRezOffer } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

const UPLINK = "satellite-uplink-1";
const TRAP = "its-a-trap-1";
const PAD = "pad-campaign-1";
const NET_SHIELD = "net-shield-1";

function uplinkPlayed(): GameState {
  let s = newGame({
    hq: ["its-a-trap", "pad-campaign"],
    grip: [
      "net-shield",
      "satellite-uplink",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  s = corpInstall(s, TRAP, { ice: "hq" });
  s = corpInstall(s, PAD, "new");
  s = endTurn(s);
  s = runnerInstall(s, NET_SHIELD);
  s = play(s, UPLINK);
  expect(s.runner.hand).toHaveLength(4);
  expect(s.runner.credits).toBe(1);
  return s;
}

function runnerOptions(s: GameState) {
  return engineIdView(s, "runner").pendingChoice?.options ?? [];
}

function revealedDefIds(s: GameState): string[] {
  return getPublicView(s, "runner").reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );
}

const exposeChoiceOffered = (s: GameState) =>
  legalActions(s).some(
    (a) =>
      a.type === "choose_option" &&
      (a.optionId.includes(PAD) || a.optionId.includes(TRAP)),
  );

describe("Satellite Uplink exposing It's a Trap! with Net Shield installed (CR 1.15.2, CR 9.6.4b)", () => {
  it.skip("the Runner announces the second target before It's a Trap! is exposed and its damage is done (CR 1.15.2, CR 1.15.2e, CR 9.6.4b; filed, area 10)", () => {
    let s = uplinkPlayed();
    const trap = runnerOptions(s).find((o) => o.id.includes(TRAP));
    s = act(s, { type: "choose_option", optionId: trap!.id });

    // Nothing is exposed yet: no damage is pending and the grip is whole.
    expect(getPublicView(s, "runner").pendingDamage).toBeNull();
    expect(s.runner.hand).toHaveLength(4);
    // The Runner announces the second target: PAD Campaign or stop, and
    // not It's a Trap! again.
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = runnerOptions(s);
    expect(options.filter((o) => o.id.includes(PAD))).toHaveLength(1);
    expect(options.filter((o) => o.id.includes(TRAP))).toHaveLength(0);
    expect(options).toHaveLength(2);
  });

  it.skip("both cards are exposed, then Net Shield prevents 1 of the 2 net damage and 1 card leaves the grip (CR 1.15.2, CR 9.6.4b; filed, area 10)", () => {
    let s = uplinkPlayed();
    const revealsBefore = revealedDefIds(s).length;
    const trap = runnerOptions(s).find((o) => o.id.includes(TRAP));
    s = act(s, { type: "choose_option", optionId: trap!.id });
    const pad = runnerOptions(s).find((o) => o.id.includes(PAD));
    expect(
      pad,
      "the Runner is offered PAD Campaign as the second target",
    ).toBeDefined();
    s = act(s, { type: "choose_option", optionId: pad!.id });
    s = declineExposeRezOffer(s);

    // 2 net damage is about to be done, and the Runner is offered Net
    // Shield's prevention, with no expose choice left open.
    expect(getPublicView(s, "runner").pendingDamage).toMatchObject({
      type: "net",
      remaining: 2,
    });
    const shield = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === NET_SHIELD,
    );
    expect(shield).toBeDefined();
    expect(exposeChoiceOffered(s)).toBe(false);
    expect(revealedDefIds(s).slice(revealsBefore).sort()).toEqual(
      ["its-a-trap", "pad-campaign"].sort(),
    );

    const before = snapshot(s);
    s = act(s, shield!);
    expectStateDelta(before, s, { "runner.credits": -1 });
    s = act(s, { type: "accept_damage" });

    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expect(s.runner.discardPile).toHaveLength(
      before.runner.discardPile.length + 1,
    );
    // Both targets were exposed already: nothing more to choose.
    expect(s.pendingChoice).toBeNull();
    expect(exposeChoiceOffered(s)).toBe(false);
  });
});
