/**
 * What the Runner sees while Crick installs a facedown card from Archives
 * (CR 10.2.2a). Expected values come from the rules and the printed text
 * only:
 *
 * - Crick: "[subroutine] Install a card from Archives (paying its install
 *   cost)."
 * - CR 10.2.2a: hidden information "includes facedown cards in play or in
 *   Archives". CR 5.5.2a: "Cards discarded from HQ are always sent to
 *   Archives facedown".
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed". CR 8.5.13b:
 *   the Corp does not reveal an installed card to verify server limits.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { must } from "../../rulings/rulings-helpers.js";

/** Take the open choice's option `optionId`, which must be offered. */
function choose(s: GameState, optionId: string): GameState {
  const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
  expect(ids, `option ${optionId} is offered`).toContain(optionId);
  return act(s, { type: "choose_option", optionId } as Action);
}

/**
 * Test-local run walker: the Runner runs `server`, the Corp rezzes the ice
 * in `rez` on approach, every window is passed and no subroutine is broken,
 * until a choice opens or the run ends.
 */
function runUntilChoice(
  s: GameState,
  server: ServerId,
  rez: readonly string[],
): GameState {
  s = must(toRunnerAction(s), { type: "basic_run", serverId: server });
  for (let i = 0; i < 100 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`runUntilChoice: stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

/**
 * Turn 1: Crick protecting HQ, Ice Wall protecting R&D, PAD Campaign in a
 * new remote (remote-1); the discard to hand size puts Enigma and Melange
 * Mining Corp. facedown in Archives (CR 5.5.2a). On the Runner's turn the
 * Runner installs Astrolabe and runs HQ; the Corp rezzes Crick, and its
 * subroutine resolves unbroken. Returns the subroutine's choice of a card
 * from Archives.
 */
function newGameAtCrickChoice(): GameState {
  let s = newGame({
    hq: [
      "crick",
      "ice-wall",
      "pad-campaign",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "enigma",
      "melange-mining-corp",
    ],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["astrolabe"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // HQ is unordered (CR 4.3.3): the cards to discard go last.
  const last = ["enigma-1", "melange-mining-corp-1"];
  setZone(s, "corp:hq", [
    ...s.corp.hand.filter((id) => !last.includes(id)),
    ...last,
  ]);
  s = corpInstall(s, "crick-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual(expect.arrayContaining(last));
  s = runnerInstall(s, "astrolabe-1");
  s = runUntilChoice(s, "hq", ["crick-1"]);
  expect(s.pendingChoice?.sourceId).toBe("crick-1");
  return s;
}

/** As `newGameAtCrickChoice`, with `cardId` chosen. */
function crickInstalls(cardId: string): GameState {
  return choose(newGameAtCrickChoice(), `choose-card:${cardId}`);
}

/** Every string in the Runner's view, to search for a hidden card's title. */
function runnerViewText(s: GameState): string {
  return JSON.stringify(engineIdView(s, "runner"));
}

describe("the Runner does not learn which facedown Archives card Crick installs (CR 10.2.2a)", () => {
  it("the Runner's view of the choice of a card from Archives names no card in it", () => {
    let s = newGameAtCrickChoice();
    // Control: the Corp, who may look at Archives, sees the cards named.
    expect(JSON.stringify(engineIdView(s, "corp"))).toContain("Enigma");
    const view = runnerViewText(s);
    expect(view).not.toContain("Enigma");
    expect(view).not.toContain("Melange Mining Corp.");
    s = choose(s, "choose-card:enigma-1");
    expect(runnerViewText(s)).not.toContain("Enigma");
  });

  it("the installed ice is facedown in the Runner's view, with no title", () => {
    const s = choose(crickInstalls("enigma-1"), "install-dest:__new_remote__");
    const view = engineIdView(s, "runner");
    const ice = view.servers
      .flatMap((server) => server.ice)
      .find((i) => i.id === "enigma-1");
    expect(ice).toBeDefined();
    expect(ice!.title).toBeNull();
    expect(ice!.rezzed).toBe(false);
    expect(JSON.stringify(view)).not.toContain("Enigma");
  });
});
