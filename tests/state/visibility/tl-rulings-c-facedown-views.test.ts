/**
 * TL-rulings batch c: what each seat's view holds of the Runner's facedown
 * and hosted installed cards.
 *
 * CR 10.2.2a: hidden information includes "facedown cards in play". CR
 * 1.21.1: "Faceup cards are freely visible to all players. Facedown cards
 * are oriented so that the face containing the card's information is not
 * visible." CR 1.21.2a: "A player may look at facedown cards they control
 * at any time." CR 10.2.3a: open information is "any other information
 * continuously available to both players", so where a facedown card is
 * installed is open; what it is is not.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive, pick } from "../../rulings/rulings-helpers.js";

const text = (s: GameState, viewer: "corp" | "runner" | "spectator") =>
  JSON.stringify(getPublicView(s, viewer));

describe("Hunting Grounds' facedown installs in each seat's view (CR 10.2.2a, 1.21.1, 1.21.2a)", () => {
  // Hunting Grounds: "[trash]: Install the top 3 cards of your stack
  // facedown."
  function afterHuntingGrounds(): GameState {
    let s = newGame({
      grip: ["hunting-grounds"],
      stack: ["sure-gamble", "datasucker", "clone-chip"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "hunting-grounds-1");
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "hunting-grounds-1",
    );
    if (!use) throw new Error("Hunting Grounds' ability is not offered");
    return act(s, use);
  }
  const FACEDOWN = ["sure-gamble-1", "datasucker-1", "clone-chip-1"];

  it("the 3 cards are installed facedown and Hunting Grounds is in the heap", () => {
    const s = afterHuntingGrounds();
    for (const id of FACEDOWN) {
      expect(s.runner.installed).toContain(id);
      expect(s.cards[id]!.faceup).toBe(false);
    }
    expect(s.runner.discardPile).toContain("hunting-grounds-1");
  });

  it("the Corp's and a spectator's views hold where the 3 facedown cards are but name none of them", () => {
    const s = afterHuntingGrounds();
    expect(engineIdView(s, "corp").opponent.installed).toEqual(
      expect.arrayContaining(FACEDOWN),
    );
    for (const viewer of ["corp", "spectator"] as const) {
      const seen = text(s, viewer);
      for (const name of [
        "Sure Gamble",
        "sure-gamble",
        "Datasucker",
        "datasucker",
        "Clone Chip",
        "clone-chip",
      ]) {
        expect(seen, `${viewer} view names ${name}`).not.toContain(name);
      }
    }
  });

  it("the Runner's own view holds the 3 facedown cards they control", () => {
    const s = afterHuntingGrounds();
    expect(engineIdView(s, "runner").self.installed).toEqual(
      expect.arrayContaining(FACEDOWN),
    );
  });
});

describe("Apex's facedown install in each seat's view (CR 10.2.2a, 1.21.2a)", () => {
  // Apex: Invasive Predator: "When your turn begins, you may install 1 card
  // from your grip facedown."
  function atApexPick(): GameState {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["sure-gamble"],
    });
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, atRunnerAction);
    expect(s.pendingChoice?.sourceId).toBe("apex-invasive-predator-1");
    return pick(s, "accept");
  }

  it("while the Runner picks the card, the Corp's view names no grip card; the Runner's view does", () => {
    const s = atApexPick();
    expect(text(s, "corp")).not.toContain("Sure Gamble");
    expect(text(s, "spectator")).not.toContain("Sure Gamble");
    expect(text(s, "runner")).toContain("Sure Gamble");
  });

  it("after the install, the Corp's view holds where the facedown card is but does not name it; the Runner's view holds it", () => {
    let s = atApexPick();
    s = pick(s, "sure-gamble-1");
    expect(s.cards["sure-gamble-1"]!.faceup).toBe(false);
    expect(engineIdView(s, "corp").opponent.installed).toContain(
      "sure-gamble-1",
    );
    expect(text(s, "corp")).not.toContain("Sure Gamble");
    expect(engineIdView(s, "runner").self.installed).toContain("sure-gamble-1");
  });
});

describe("a program hosted on Leprechaun in each seat's view (CR 1.21.1)", () => {
  // Leprechaun: "Leprechaun can host up to 2 programs."
  it("both seats' views hold Leprechaun and the faceup Datasucker it hosts", () => {
    let s = newGame({ grip: ["leprechaun", "datasucker"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "leprechaun-1");
    s = act(s, {
      type: "basic_install",
      cardId: "datasucker-1",
      destination: { kind: "host_card", hostId: "leprechaun-1" },
    });
    expect(s.cards["datasucker-1"]!.hostId).toBe("leprechaun-1");
    expect(engineIdView(s, "runner").self.installed).toEqual(
      expect.arrayContaining(["leprechaun-1", "datasucker-1"]),
    );
    expect(engineIdView(s, "corp").opponent.installed).toEqual(
      expect.arrayContaining(["leprechaun-1", "datasucker-1"]),
    );
  });
});
