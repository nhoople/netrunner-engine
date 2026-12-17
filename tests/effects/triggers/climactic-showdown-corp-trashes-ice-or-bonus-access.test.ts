/**
 * Climactic Showdown: the Runner chooses the server, the Corp chooses
 * whether to trash a piece of ice there, and only a Corp that declines
 * gives the extra access. Written from the CR and the printed text alone.
 *
 * Climactic Showdown: "When your turn begins, remove this resource from
 * the game. Choose a server protected by ice. The Corp may trash 1 piece
 * of ice protecting that server. If they do not, the first time this turn
 * you breach either R&D or HQ, access 2 additional cards."
 *
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability
 *   carries out its effects and makes any choices required. If a player
 *   is specified to perform all or part of an effect, the specified
 *   player carries out that part of the effect and makes any choices
 *   required instead." The Runner chooses the server; "The Corp may
 *   trash" names the Corp for the trash.
 * - CR 4.9.2: a card removed from the game moves to the removed-from-game
 *   zone. CR 1.19.1: a trashed card moves to its owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

/**
 * Corp turn 1: Ice Wall and Enigma protecting Server 1, R&D topped with
 * Hedge Funds. Runner turn 1: Climactic Showdown installed. Corp turn 2
 * played passively; returns at the Runner's turn-begin choice of turn 2.
 */
function atTurnBegin(): { s: GameState; server: ServerId } {
  let s = newGame({
    hq: ["ice-wall", "enigma"],
    rd: Array<string>(8).fill("hedge-fund"),
    grip: ["climactic-showdown"],
  });
  s = corpInstall(s, "ice-wall-1", "new");
  const server = serverOf(s, "ice-wall-1");
  s = corpInstall(s, "enigma-1", { ice: server });
  s = endTurn(s);
  s = runnerInstall(s, "climactic-showdown-1");
  s = toCorpAction(endTurn(s));
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, () => false);
  return { s, server };
}

/** The Runner chooses `server`; returns at the Corp's choice. */
function serverChosen(): { s: GameState; server: ServerId } {
  const { s: ready, server } = atTurnBegin();
  const option = ready.pendingChoice?.options.find((o) =>
    o.id.endsWith(server),
  );
  expect(option).toBeDefined();
  const s = act(ready, { type: "choose_option", optionId: option!.id });
  return { s, server };
}

/**
 * Run R&D and walk the breach passively, accessing each card offered.
 * Returns the state after the run and how many cards were accessed.
 */
function runRd(s: GameState): { s: GameState; accessed: number } {
  s = act(s, { type: "basic_run", serverId: "rd" });
  let accessed = 0;
  for (let i = 0; i < 100 && s.run; i++) {
    s = answerBreachOnly(s);
    if (s.pendingChoice) throw new Error(`a choice opened at ${s.timingKey}`);
    const legal = legalActions(s);
    const order: Action["type"][] = [
      "continue_run",
      "access_card",
      "finish_access",
      "finish_breach",
      "pass_window",
    ];
    const next = order
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    accessed += result.events.filter((e) => e.kind === "access_card").length;
    s = result.state;
  }
  expect(s.run).toBeNull();
  return { s, accessed };
}

describe("Climactic Showdown: Runner chooses the server, Corp chooses the ice or no trash (CR 1.14.5)", () => {
  it("when the turn begins the Runner chooses among the servers protected by ice (CR 1.14.5)", () => {
    const { s, server } = atTurnBegin();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(1);
    expect(s.pendingChoice!.options[0]!.id.endsWith(server)).toBe(true);
  });

  it("the resource is removed from the game and the Corp is offered Ice Wall, Enigma or no trash (CR 4.9.2, 1.14.5)", () => {
    const { s } = serverChosen();
    expect(s.cards["climactic-showdown-1"]?.zone).toBe("removed-from-game");
    expect(s.removedFromGame).toContain("climactic-showdown-1");
    expect(s.runner.installed).not.toContain("climactic-showdown-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const cards = s
      .pendingChoice!.options.map((o) => cardOf(s, o.id))
      .filter((id): id is string => id !== undefined);
    expect(anyOrder(cards)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
    // The two ice and one option not to trash.
    expect(s.pendingChoice!.options).toHaveLength(3);
  });

  it("the Corp trashes Ice Wall: it goes to Archives and the R&D breach accesses 1 card (CR 1.19.1)", () => {
    const { s: open, server } = serverChosen();
    const iceWall = open.pendingChoice!.options.find(
      (o) => cardOf(open, o.id) === "ice-wall-1",
    )!;
    let s = act(open, { type: "choose_option", optionId: iceWall.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
    expect(s.servers[server]!.ice).toEqual(["enigma-1"]);
    const deck = s.corp.deck.length;
    const run = runRd(s);
    s = run.s;
    expect(run.accessed).toBe(1);
    expect(s.corp.deck).toHaveLength(deck);
  });

  it("control: the Corp declines: both ice stay and the first R&D breach this turn accesses 3 cards, the second 1 (CR 1.14.5)", () => {
    const { s: open, server } = serverChosen();
    const decline = open.pendingChoice!.options.find(
      (o) => cardOf(open, o.id) === undefined,
    )!;
    const s = act(open, { type: "choose_option", optionId: decline.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual([]);
    expect(s.servers[server]!.ice).toEqual(["enigma-1", "ice-wall-1"]);
    const first = runRd(s);
    expect(first.accessed).toBe(3);
    const second = runRd(first.s);
    expect(second.accessed).toBe(1);
  });
});
