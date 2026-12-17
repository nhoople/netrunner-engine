/**
 * Isabel McGuire adds 1 of the Corp's installed cards to HQ, and the Corp
 * chooses which (written from the rules and the printed text alone).
 *
 * Isabel McGuire: "[click]: Add 1 of your installed cards to HQ."
 *
 * CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 * out its effects and makes any choices required." The text names no other
 * player, so the Corp, who controls Isabel McGuire, chooses.
 * CR 1.15.2b: "The player resolving the instruction can only choose targets
 * that are valid for that instruction": the Corp's installed cards. The
 * text does not say "another", so Isabel McGuire herself is one of them.
 * CR 8.2.1a: "add" puts the card in the indicated location; CR 8.5.1b: "A
 * card or counter is uninstalled when it stops being installed for any
 * reason."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const INSTALLED = ["ice-wall-1", "isabel-mcguire-1", "pad-campaign-1"];

/**
 * Corp turn 1: Isabel McGuire in a new remote (rezzed, rez cost 0), Ice
 * Wall protecting HQ, PAD Campaign in another new remote (unrezzed).
 * Runner turn 1: the Runner runs HQ and the Corp rezzes Ice Wall on
 * approach; its subroutine ends the run. Then the Corp's turn 2 action
 * phase, 3 clicks.
 */
function corpTurnTwo(): GameState {
  let s = newGame({ hq: ["isabel-mcguire", "ice-wall", "pad-campaign"] });
  s = corpInstall(s, "isabel-mcguire-1", "new");
  s = rez(s, "isabel-mcguire-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = toCorpAction(s);
  // Setup guards: the position the rules question starts from.
  expect(s.corp.clicks).toBe(3);
  expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  expect(s.cards["isabel-mcguire-1"]!.rezzed).toBe(true);
  expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
  expect(serverOf(s, "isabel-mcguire-1")).not.toBe(
    serverOf(s, "pad-campaign-1"),
  );
  return s;
}

function useIsabel(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: "isabel-mcguire-1",
    abilityId: "isabel-to-hq",
  });
}

/** The installed card each open option names, by engine id. */
function optionCards(s: GameState): string[] {
  return (engineIdView(s, "corp").pendingChoice?.options ?? []).map(
    (o) => INSTALLED.find((id) => o.id.includes(id)) ?? o.id,
  );
}

describe("Isabel McGuire: the Corp chooses which of its installed cards goes to HQ (CR 1.14.5, 1.15.2b, 8.2.1a, 8.5.1b)", () => {
  it.skip("the Corp, not the Runner, is asked to choose, between Ice Wall, PAD Campaign and Isabel McGuire herself (CR 1.14.5, 1.15.2b; filed, area 10)", () => {
    let s = corpTurnTwo();

    s = useIsabel(s);

    // Isabel McGuire is the Corp's card and names no other player, so the
    // Corp makes the choice (CR 1.14.5).
    expect(
      engineIdView(s, "corp").pendingChoice?.chooser,
      "the player asked to choose the card Isabel McGuire adds to HQ",
    ).toBe("corp");
    // Every Corp installed card is a valid target, Isabel included
    // (CR 1.15.2b; the text does not say "another").
    expect(anyOrder(optionCards(s))).toEqual(anyOrder(INSTALLED));
  });

  it("with Ice Wall chosen, Ice Wall goes to HQ uninstalled, Isabel McGuire and PAD Campaign stay installed as they were, and the click is spent (CR 8.2.1a, 8.5.1b)", () => {
    let s = corpTurnTwo();
    const isabelRemote = serverOf(s, "isabel-mcguire-1");
    const padRemote = serverOf(s, "pad-campaign-1");
    const before = snapshot(s);

    s = useIsabel(s);
    const iceWallOption = s.pendingChoice?.options.find((o) =>
      o.id.includes("ice-wall-1"),
    );
    expect(iceWallOption, "an option names Ice Wall").toBeDefined();
    s = act(s, { type: "choose_option", optionId: iceWallOption!.id });

    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      "cards.ice-wall-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "servers.hq.ice": { from: ["ice-wall-1"], to: [] },
    });
    expect(s.corp.hand).toContain("ice-wall-1");
    // The other two cards are untouched.
    expect(s.cards["isabel-mcguire-1"]!.zone).toBe(
      `server:${isabelRemote}:root`,
    );
    expect(s.cards["isabel-mcguire-1"]!.rezzed).toBe(true);
    expect(s.cards["pad-campaign-1"]!.zone).toBe(`server:${padRemote}:root`);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    expect(s.corp.clicks).toBe(2);
  });
});
