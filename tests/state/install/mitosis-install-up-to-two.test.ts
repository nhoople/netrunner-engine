/**
 * Mitosis: "Install up to 2 cards from HQ, creating a new remote server
 * each time. Place 2 advancement counters on each of those cards. You
 * cannot score or rez either of those cards this turn."
 *
 * The Corp chooses which cards, up to 2, and may choose none (CR 1.15.2e;
 * ruling 2022-10-22: "once they are resolving the operation, they can
 * choose not to install any cards"). Each card creates a new remote server
 * (CR 8.5.2a, 8.5.16e; ruling 2022-10-22: "cannot be installed to the same
 * server as each other or to any other server that already exists"). The
 * card text forbids scoring (CR 1.17.3a) and rezzing them this turn; card
 * text wins (CR 1.2.1).
 *
 * Setup by legal moves on turn 1: PAD Campaign in a new remote (remote-1),
 * then Mitosis is played (its click and 3 credits).
 *
 * Option ids: `choose-card:<id>` picks a card, `choose-cards-done` stops,
 * `install-dest:<server>` or `install-dest-trash:<server>` declares the
 * destination (`__new_remote__` for a new remote).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const NEW = "__new_remote__";

/** Answer the open choice with one step, so the next choice stays open. */
function choose(s: GameState, optionId: string): GameState {
  const result = applyAction(s, { type: "choose_option", optionId });
  if (!result.ok) throw new Error(`${optionId}: ${result.error}`);
  return result.state;
}

/** The servers the open destination choice offers. */
function destinations(s: GameState): string[] {
  const servers = new Set<string>();
  for (const id of optionIds(s)) {
    const m = /^install-dest(?:-trash)?:(.+)$/.exec(id);
    if (m) servers.add(m[1]!);
  }
  return anyOrder([...servers]);
}

/** Turn 1: PAD Campaign in `remote`, Mitosis played: the Corp is choosing a card. */
function played(): { s: GameState; remote: string } {
  let s = newGame({
    hq: [
      "mitosis",
      "pad-campaign",
      "hostile-takeover",
      "adonis-campaign",
      "ice-wall",
    ],
  });
  // Credits to rez Adonis Campaign after Mitosis; how the Corp got them is
  // not what these tests are about.
  s.corp.credits = 10;
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = play(s, "mitosis-1");
  return { s, remote };
}

/** Install `cardId` in a new remote with Mitosis. */
function installNew(s: GameState, cardId: string): GameState {
  s = choose(s, `choose-card:${cardId}`);
  return choose(s, `install-dest:${NEW}`);
}

describe("Mitosis installs up to 2 cards, each in a new remote with 2 advancement counters", () => {
  it("offers only a new remote, for an asset and for ice (CR 8.5.2a)", () => {
    const { s } = played();
    expect(destinations(choose(s, "choose-card:adonis-campaign-1"))).toEqual([
      NEW,
    ]);
    expect(destinations(choose(s, "choose-card:ice-wall-1"))).toEqual([NEW]);
  });

  it("installs 2 chosen cards, each in its own new remote, facedown, with 2 advancement counters (CR 8.5.16e, 8.5.2)", () => {
    const { s, remote } = played();
    let t = installNew(s, "hostile-takeover-1");
    t = installNew(t, "ice-wall-1");
    const a = serverOf(t, "hostile-takeover-1");
    const b = serverOf(t, "ice-wall-1");
    expect(new Set([a, b, remote]).size).toBe(3);
    expect(t.cards["hostile-takeover-1"]!.zone).toBe(`server:${a}:root`);
    expect(t.cards["ice-wall-1"]!.zone).toBe(`server:${b}:ice`);
    for (const id of ["hostile-takeover-1", "ice-wall-1"]) {
      expect(t.cards[id]!.advancementCounters, id).toBe(2);
      expect(t.cards[id]!.faceup, id).toBe(false);
    }
    expect(t.cards["pad-campaign-1"]!.advancementCounters ?? 0).toBe(0);
    expect(t.corp.hand).toContain("adonis-campaign-1");
  });

  it("the Corp may install no card (CR 1.15.2e)", () => {
    const { s } = played();
    expect(optionIds(s)).toContain("choose-cards-done");
    const servers = Object.keys(s.servers);
    const t = choose(s, "choose-cards-done");
    expect(t.pendingChoice).toBeFalsy();
    expect(Object.keys(t.servers)).toEqual(servers);
    for (const id of [
      "hostile-takeover-1",
      "adonis-campaign-1",
      "ice-wall-1",
    ]) {
      expect(t.cards[id]!.zone, id).toBe("corp:hq");
    }
  });

  it("the Corp may stop after 1 card (CR 1.15.2e)", () => {
    const { s } = played();
    let t = installNew(s, "adonis-campaign-1");
    expect(optionIds(t)).toContain("choose-cards-done");
    t = choose(t, "choose-cards-done");
    expect(t.cards["adonis-campaign-1"]!.advancementCounters).toBe(2);
    expect(t.cards["hostile-takeover-1"]!.zone).toBe("corp:hq");
    expect(t.cards["ice-wall-1"]!.zone).toBe("corp:hq");
  });

  it("the asset it installed cannot be rezzed this turn; PAD Campaign, the control, can (CR 1.2.1)", () => {
    const { s } = played();
    let t = installNew(s, "adonis-campaign-1");
    t = choose(t, "choose-cards-done");
    const rezzable = legalActions(t)
      .filter((a) => a.type === "rez_asset")
      .map((a) => (a as { cardId: string }).cardId);
    expect(rezzable).toContain("pad-campaign-1");
    expect(rezzable).not.toContain("adonis-campaign-1");
  });

  it("Hostile Takeover, advanced to its requirement, cannot be scored this turn but can the next (CR 1.17.3a, 1.2.1)", () => {
    const { s } = played();
    let t = installNew(s, "hostile-takeover-1");
    t = choose(t, "choose-cards-done");
    const scorable = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "score_agenda" && a.cardId === "hostile-takeover-1",
      );
    expect(t.cards["hostile-takeover-1"]!.advancementCounters).toBe(
      t.cards["hostile-takeover-1"]!.advancementRequirement,
    );
    expect(scorable(t)).toBe(false);
    // Next turn, in the paid ability window after the Corp's first action
    // (CR 5.6.2a, 9.2.7d).
    t = act(toCorpAction(endTurn(t)), { type: "basic_gain_credit" });
    expect(scorable(t)).toBe(true);
  });
});
