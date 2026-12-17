/**
 * Blue Sun: Powering the Future adds a rezzed card to HQ when the Corp's
 * turn begins (written from the rules and the printed text alone).
 *
 * Blue Sun: Powering the Future: "When your turn begins, you may add 1
 * rezzed card to HQ and gain credits equal to its rez cost."
 *
 * CR 1.14.5: the controller of an ability makes any choices it requires, so
 * the Corp chooses. CR 1.15.2b: only targets "valid for that instruction"
 * may be chosen, so an unrezzed card is not offered. "may" makes the
 * ability optional (CR 9.6.9), so the Corp may decline. Ice Wall's rez cost
 * is 1 and Enigma's is 3.
 */
import { describe, expect, it } from "vitest";
import { createInitialState } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  passRun,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard, replaceIdentity } from "../../helpers/setup.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/**
 * Turn 1: the Corp installs Ice Wall protecting HQ, Enigma protecting R&D
 * and a second Ice Wall protecting Archives. The Runner runs HQ and R&D and
 * the Corp rezzes Ice Wall (1) and Enigma (3) as each is approached; each
 * ends its run. The Runner takes credits with its last click and play goes
 * on to the start of the Corp's turn 2, where Blue Sun's choice is open.
 *
 * `newGame` throws at the choice Blue Sun opens as turn 1 begins, so the
 * game is started with `createInitialState` and played forward by its
 * listed actions to that choice, which the Corp declines (nothing is
 * rezzed yet).
 */
function toBlueSunChoice(): GameState {
  let s = createInitialState();
  // As `newGame` does: play past the first turn cycle.
  s.config.stopAfterFirstCycle = false;
  for (const defId of ["ice-wall", "enigma", "ice-wall"]) {
    putCard(s, defId, "corp:hq");
  }
  replaceIdentity(
    s,
    "corp",
    putCard(s, "blue-sun-powering-the-future", "corp:identity").id,
  );
  s = act(s, { type: "keep_starting_hand" });
  s = act(s, { type: "keep_starting_hand" });
  s = drive(s, atCorpAction);
  expect(s.pendingChoice?.options.map((o) => o.id)).toEqual(["decline"]);
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toCorpAction(s);

  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  s = corpInstall(s, "ice-wall-2", { ice: "archives" });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passRun(s);
  s = startRun(s, "rd", "encounter_ice", 0, { rez: ["enigma-1"] });
  s = passRun(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);

  expect(s.activeSide).toBe("corp");
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  expect(s.cards["enigma-1"]!.rezzed).toBe(true);
  expect(s.cards["ice-wall-2"]!.rezzed).toBe(false);
  expect(s.servers.rd.ice).toEqual(["enigma-1"]);
  return s;
}

describe("Blue Sun: Powering the Future at the start of the Corp's turn (Blue Sun, CR 1.14.5, 1.15.2b, 9.6.9)", () => {
  it("the Corp is offered decline, the rezzed Ice Wall and Enigma but not the unrezzed Ice Wall; picking Enigma adds it to HQ and gains exactly 3 credits", () => {
    let s = toBlueSunChoice();

    expect(engineIdView(s, "corp").pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe("blue-sun-powering-the-future-1");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["decline", "blue-sun:ice-wall-1", "blue-sun:enigma-1"]),
    );
    expect(
      s.pendingChoice?.options.some((o) => o.id.includes("ice-wall-2")),
    ).toBe(false);

    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "blue-sun:enigma-1" });

    expectStateDelta(before, s, {
      "corp.credits": 3,
      "cards.enigma-1.zone": { from: "server:rd:ice", to: "corp:hq" },
      "servers.rd.ice": { from: ["enigma-1"], to: [] },
    });
    expect(s.corp.hand).toContain("enigma-1");
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.servers.archives.ice).toEqual(["ice-wall-2"]);
  });

  it("control: the Corp declines; nothing moves and its credits do not change", () => {
    let s = toBlueSunChoice();
    const credits = s.corp.credits;

    s = act(s, { type: "choose_option", optionId: "decline" });

    expect(s.corp.credits).toBe(credits);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.rd.ice).toEqual(["enigma-1"]);
    expect(s.servers.archives.ice).toEqual(["ice-wall-2"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.corp.hand).not.toContain("ice-wall-1");
    expect(s.corp.hand).not.toContain("enigma-1");
  });
});
