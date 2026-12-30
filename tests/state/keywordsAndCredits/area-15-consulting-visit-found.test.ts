/**
 * Consulting Visit: "Search R&D for an operation and play it (paying all
 * costs). Shuffle R&D."
 *
 * - CR 8.6.7f, 8.6.7g: a played operation is trashed after it resolves.
 * - CR 8.6.6a, 8.6.6c: an operation that is no longer in the play area, or
 *   that says it is not trashed yet, is not trashed.
 * - CR 8.7.2c: a player who finds a card need not reveal it unless told to.
 * - CR 8.7.2e: the searching player may find nothing, so an additional cost
 *   is declined there (CR 1.16.4c), and nothing tells the Runner that the
 *   card had one (CR 10.2.2b).
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const labels = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

const OLD = ["old-1", "old-2", "old-3", "old-4"];

describe("Consulting Visit: the operation found is trashed after it resolves (CR 8.6.7f, 8.6.7g)", () => {
  it("Archived Memories may take Hedge Fund back, but not itself", () => {
    let s = newGame({
      hq: ["consulting-visit"],
      rd: ["ice-wall", "archived-memories", "enigma"],
    });
    putCard(s, "hedge-fund", "corp:archives", { id: "old-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "old-2" });
    setZone(s, "corp:archives", ["old-1", "old-2"]);
    s = takeOffer(play(s, "consulting-visit-1"), "Archived Memories");
    expect(labels(s).join()).toContain("Hedge Fund");
    expect(labels(s).join()).not.toContain("Archived Memories");
    s = takeOffer(s, "Hedge Fund");
    expect(s.cards["old-1"]!.zone).toBe("corp:hq");
    expect(s.cards["archived-memories-1"]!.zone).toBe("corp:archives");
  });
});

describe("Consulting Visit: an operation that is not trashed when it resolves (CR 8.6.6a, 8.6.6c)", () => {
  const found = (defId: string, title: string) =>
    takeOffer(
      play(
        newGame({
          hq: ["consulting-visit"],
          rd: ["ice-wall", defId, "enigma"],
        }),
        "consulting-visit-1",
      ),
      title,
    );

  it("NAPD Cordon stays in play until the Corp's next turn begins", () => {
    let s = found("napd-cordon", "NAPD Cordon");
    expect(s.cards["napd-cordon-1"]!.zone).toBe("corp:play-area");
    s = toCorpAction(endTurn(toRunnerAction(s)));
    expect(s.cards["napd-cordon-1"]!.zone).toBe("corp:archives");
  });

  it("Preemptive Action is removed from the game instead of trashed", () => {
    const s = found("preemptive-action", "Preemptive Action");
    expect(s.cards["preemptive-action-1"]!.zone).toBe("removed-from-game");
    expect(s.corp.discardPile).not.toContain("preemptive-action-1");
    expect(s.removedFromGame).toContain("preemptive-action-1");
  });

  /** Preemptive Action played with 4 other cards in Archives: 3 to choose. */
  function shuffling(how: "with a click" | "by Consulting Visit"): GameState {
    const byClick = how === "with a click";
    const s = newGame({
      hq: [byClick ? "preemptive-action" : "consulting-visit"],
      rd: ["ice-wall", byClick ? "ice-wall" : "preemptive-action", "enigma"],
    });
    // How these cards came to be in Archives does not matter here.
    for (const id of OLD) putCard(s, "vanilla", "corp:archives", { id });
    setZone(s, "corp:archives", OLD);
    return byClick
      ? play(s, "preemptive-action-1")
      : takeOffer(play(s, "consulting-visit-1"), "Preemptive Action");
  }

  it.each(["with a click", "by Consulting Visit"] as const)(
    "Preemptive Action played %s shuffles 3 cards in, then leaves the game once",
    (how) => {
      let s = shuffling(how);
      expect(s.pendingChoice?.chooser).toBe("corp");
      for (const id of OLD.slice(0, 3)) {
        s = act(s, { type: "choose_option", optionId: `choose-card:${id}` });
      }
      expect(s.pendingChoice).toBeNull();
      expect(s.corp.discardPile.filter((id) => OLD.includes(id)).length).toBe(
        1,
      );
      expect(s.cards["preemptive-action-1"]!.zone).toBe("removed-from-game");
      expect(s.removedFromGame).toEqual(["preemptive-action-1"]);
    },
  );

  it.skip("Preemptive Action stays in the play area while its 3 cards are chosen (CR 8.6.7f, 8.6.7g; filed, area 11)", () => {
    for (const how of ["with a click", "by Consulting Visit"] as const) {
      const s = shuffling(how);
      expect(s.cards["preemptive-action-1"]!.zone, how).toBe("corp:play-area");
    }
  });
});

describe("Consulting Visit: what finding a card does besides playing it", () => {
  it("nothing is revealed: the Runner learns the card only as it is played (CR 8.7.2c)", () => {
    const s = newGame({
      hq: ["consulting-visit"],
      rd: ["ice-wall", "hedge-fund", "enigma"],
    });
    s.corp.credits = 20;
    const after = takeOffer(play(s, "consulting-visit-1"), "Hedge Fund");
    expect(after.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(after.reveals ?? []).toEqual([]);
  });

  it("a current found this way ends the current already in play", () => {
    let s = newGame({
      hq: ["scarcity-of-resources", "consulting-visit"],
      rd: ["ice-wall", "enhanced-login-protocol", "enigma"],
    });
    s.corp.credits = 20;
    s = toCorpAction(play(s, "scarcity-of-resources-1"));
    expect(s.cards["scarcity-of-resources-1"]!.zone).toBe("corp:play-area");
    s = takeOffer(play(s, "consulting-visit-1"), "Enhanced Login Protocol");
    expect(s.cards["enhanced-login-protocol-1"]!.zone).toBe("corp:play-area");
    expect(s.cards["scarcity-of-resources-1"]!.zone).toBe("corp:archives");
  });
});

describe("Consulting Visit finding Mutate, whose additional cost is to trash a rezzed piece of ice (CR 1.16.10b)", () => {
  /** Vanilla protects R&D, rezzed unless the test says otherwise. */
  function searching(vanillaRezzed = true): GameState {
    let s = newGame({
      hq: ["consulting-visit", "ice-wall", "vanilla"],
      rd: ["ice-wall", "mutate", "enigma", "enigma", "enigma"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    // How the second piece of ice was installed does not matter here.
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s.corp.clicks = 3;
    s.corp.credits = 20;
    s.cards["ice-wall-1"]!.rezzed = true;
    s.cards["ice-wall-1"]!.faceup = true;
    s.cards["vanilla-1"]!.rezzed = vanillaRezzed;
    s.cards["vanilla-1"]!.faceup = vanillaRezzed;
    return play(s, "consulting-visit-1");
  }

  it("the Corp picks which ice to trash, and is not asked again whether to play it", () => {
    let s = takeOffer(searching(), "Mutate");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.prompt).toBe(
      "Choose a card to trash as an additional cost.",
    );
    expect(labels(s)).toEqual(["Ice Wall", "Vanilla"]);
    s = takeOffer(s, "Vanilla");
    expect(s.cards["vanilla-1"]!.zone).toBe("corp:archives");
    expect(s.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["mutate-1"]!.zone).toBe("corp:archives");
    // Consulting Visit 2 and Mutate 2.
    expect(s.corp.credits).toBe(16);
  });

  it("with one rezzed piece of ice there is nothing to pick: it is trashed at once", () => {
    const s = takeOffer(searching(false), "Mutate");
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
    // Mutate is already resolving: it installs the ice it found.
    expect(s.pendingChoice?.prompt).toBe("Choose where to install the card.");
  });

  it("picking the ice does not shuffle R&D once more: it ends as when there is nothing to pick (CR 8.7.3)", () => {
    const picked = takeOffer(takeOffer(searching(), "Mutate"), "Ice Wall");
    const unasked = takeOffer(searching(false), "Mutate");
    expect(picked.corp.deck).toEqual(unasked.corp.deck);
  });

  it("while the Corp searches, the Runner and a spectator are not told that Mutate or its cost is there (CR 8.7.2c, 10.2.2b)", () => {
    const s = searching();
    for (const viewer of ["runner", "spectator"] as const) {
      const seen = JSON.stringify(getPublicView(s, viewer).pendingChoice);
      expect(seen, viewer).not.toContain("utate");
      expect(seen, viewer).not.toContain("additional cost");
    }
  });

  it("while the Corp picks the ice, the Runner and a spectator see the ice, which is open, and not Mutate (CR 10.2.2b, 10.2.3b)", () => {
    const s = takeOffer(searching(), "Mutate");
    for (const viewer of ["runner", "spectator"] as const) {
      const choice = getPublicView(s, viewer).pendingChoice!;
      expect(
        choice.options.map((o) => o.label),
        viewer,
      ).toEqual(["Ice Wall", "Vanilla"]);
      expect(JSON.stringify(choice), viewer).not.toMatch(/mutate/i);
    }
  });
});

describe("Consulting Visit finding 24/7 News Cycle, whose additional cost is to forfeit an agenda (CR 1.16.10b)", () => {
  it("the Corp picks the agenda once, after the search, and forfeits that one", () => {
    let s = newGame({
      hq: ["consulting-visit"],
      rd: ["ice-wall", "24-7-news-cycle", "enigma"],
    });
    for (const id of ["hostile-takeover", "priority-requisition"]) {
      putCard(s, id, "corp:score", { id });
    }
    s = takeOffer(play(s, "consulting-visit-1"), "24/7 News Cycle");
    expect(s.pendingChoice?.prompt).toBe(
      "Choose a card to forfeit as an additional cost.",
    );
    expect(labels(s)).toEqual(["Hostile Takeover", "Priority Requisition"]);
    s = takeOffer(s, "Hostile Takeover");
    expect(s.corp.scoreArea).toEqual(["priority-requisition"]);
    expect(s.pendingChoice?.prompt).not.toBe(
      "Choose a card to forfeit as an additional cost.",
    );
  });
});

describe("Consulting Visit finding a current (CR 8.6.6c)", () => {
  const current = (): GameState =>
    takeOffer(
      play(
        newGame({
          hq: ["consulting-visit"],
          rd: ["ice-wall", "surveillance-sweep", "enigma"],
        }),
        "consulting-visit-1",
      ),
      "Surveillance Sweep",
    );

  it("Surveillance Sweep stays in play as the Corp's current", () => {
    const s = current();
    expect(s.cards["surveillance-sweep-1"]!.zone).toBe("corp:play-area");
    expect(s.cards["consulting-visit-1"]!.zone).toBe("corp:archives");
  });

  it("control: a found Hedge Fund is trashed and leaves the current in play", () => {
    let s = newGame({
      hq: ["consulting-visit", "surveillance-sweep"],
      rd: ["ice-wall", "hedge-fund", "enigma"],
    });
    s.corp.credits = 10;
    s = toCorpAction(play(s, "surveillance-sweep-1"));
    s = takeOffer(play(s, "consulting-visit-1"), "Hedge Fund");
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(s.cards["surveillance-sweep-1"]!.zone).toBe("corp:play-area");
  });
});
