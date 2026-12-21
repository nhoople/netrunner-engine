/**
 * Salem's Hospitality and Ibrahim Salem: the Corp names a card name or a
 * card type and trashes from the grip what matches. Written from the CR
 * and the printed text alone.
 *
 * Salem's Hospitality (play cost 2): "Choose a card name. The Runner
 * reveals the grip and trashes all cards with the chosen name revealed
 * this way."
 * Ibrahim Salem (rez cost 2): "As an additional cost to rez Ibrahim Salem,
 * forfeit an agenda. When your turn begins, name a card type. Look at the
 * Runner's grip and trash 1 card in it of the named type."
 *
 * The grip is 2 Sure Gamble (event) and Corroder (program); the default
 * program dealt to the grip is installed first.
 *
 * - CR 1.21.6: a card looked at or revealed stays visible until the
 *   ability finishes resolving.
 * - CR 1.14.5: the Corp controls both cards and makes the choices.
 * - CR 1.2.4: as much of an instruction as possible is carried out: with
 *   no card of the named type there is nothing to trash.
 * - CR 1.19.1: trashed cards go to the heap.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

const GRIP = ["sure-gamble", "sure-gamble", "corroder"];

function option(s: GameState, text: string): string {
  const found = (s.pendingChoice?.options ?? []).filter(
    (o) =>
      o.id.endsWith(`:${text}`) ||
      o.label === text ||
      o.label.toLowerCase() === text.toLowerCase(),
  );
  expect(found, `one option for ${text}`).toHaveLength(1);
  return found[0]!.id;
}

function choose(s: GameState, text: string): GameState {
  return act(s, { type: "choose_option", optionId: option(s, text) });
}

/** Corp turn 2 at its first action, the grip exactly 2 Sure Gamble and Corroder. */
function salemsReady(): GameState {
  let s = newGame({ hq: ["salems-hospitality"], grip: GRIP });
  s = endTurn(s);
  s = runnerInstall(s, "runner-program-1");
  s = toCorpAction(endTurn(s));
  expect(anyOrder(s.runner.hand)).toEqual(
    anyOrder(["sure-gamble-1", "sure-gamble-2", "corroder-1"]),
  );
  return s;
}

/**
 * Corp turn 1 scores Hostile Takeover; Runner turn 1 installs the default
 * program; Corp turn 2 installs Ibrahim Salem and rezzes it, forfeiting
 * Hostile Takeover; Runner turn 2 spends its clicks. Returns at Ibrahim
 * Salem's choice when the Corp's turn 3 begins.
 */
function ibrahimChoice(): GameState {
  let s = newGame({
    corpIdentity: "haas-bioroid-engineering-the-future",
    hq: ["hostile-takeover", "ibrahim-salem"],
    grip: GRIP,
  });
  s = installAndScore(s, "hostile-takeover-1");
  s = endTurn(s);
  s = runnerInstall(s, "runner-program-1");
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "ibrahim-salem-1", "new");
  s = act(s, { type: "rez_asset", cardId: "ibrahim-salem-1" });
  expect(s.cards["ibrahim-salem-1"]?.rezzed).toBe(true);
  expect(s.corp.scoreArea).toEqual([]);
  s = endTurn(s);
  while (s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = drive(s, () => false);
  expect(s.activeSide).toBe("corp");
  expect(anyOrder(s.runner.hand)).toEqual(
    anyOrder(["sure-gamble-1", "sure-gamble-2", "corroder-1"]),
  );
  return s;
}

describe("Salem's Hospitality trashes every grip card with the chosen name (CR 1.21.6)", () => {
  it("naming Sure Gamble trashes both copies and leaves Corroder (CR 1.21.6, 1.19.1)", () => {
    let s = play(salemsReady(), "salems-hospitality-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, "Sure Gamble");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(["corroder-1"]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["sure-gamble-1", "sure-gamble-2"]),
    );
  });

  it("control: naming Daily Casts, which is not in the grip, trashes nothing (CR 1.2.4)", () => {
    let s = play(salemsReady(), "salems-hospitality-1");
    s = choose(s, "Daily Casts");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["sure-gamble-1", "sure-gamble-2", "corroder-1"]),
    );
    expect(s.runner.discardPile).toEqual([]);
  });
});

describe("Ibrahim Salem trashes 1 grip card of the named type when the Corp's turn begins (CR 1.21.6)", () => {
  it("the Corp names a card type (CR 1.14.5)", () => {
    const s = ibrahimChoice();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(4);
    for (const type of ["event", "hardware", "program", "resource"]) {
      option(s, type);
    }
  });

  it("naming program trashes Corroder, the grip's one program, which the Corp picks so a spectator cannot count matches (CR 1.21.6, 1.19.1, 10.2.2b)", () => {
    let s = choose(ibrahimChoice(), "program");
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = choose(s, "Trash Corroder");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["sure-gamble-1", "sure-gamble-2"]),
    );
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
  });

  it("naming event: the Corp picks 1 of the 2 Sure Gambles, and only that one is trashed (CR 1.14.5)", () => {
    let s = choose(ibrahimChoice(), "event");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const ids = s.pendingChoice!.options.map((o) => o.id);
    expect(ids).toHaveLength(2);
    expect(ids.filter((id) => id.endsWith("sure-gamble-1"))).toHaveLength(1);
    expect(ids.filter((id) => id.endsWith("sure-gamble-2"))).toHaveLength(1);
    s = act(s, {
      type: "choose_option",
      optionId: ids.find((id) => id.endsWith("sure-gamble-2"))!,
    });
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["sure-gamble-1", "corroder-1"]),
    );
    expect(s.runner.discardPile).toEqual(["sure-gamble-2"]);
  });

  it("control: naming resource, with none in the grip, trashes nothing (CR 1.2.4); the Corp is still asked, so a spectator does not learn it from the choice (CR 10.2.2b)", () => {
    let s = choose(ibrahimChoice(), "resource");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "hidden-zone:none",
    ]);
    s = act(s, { type: "choose_option", optionId: "hidden-zone:none" });
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["sure-gamble-1", "sure-gamble-2", "corroder-1"]),
    );
    expect(s.runner.discardPile).toEqual([]);
  });
});
