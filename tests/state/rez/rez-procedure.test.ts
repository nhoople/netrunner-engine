/**
 * Area 7, slice 7a: the rez procedure (`rezCard` in src/state/rez/rez.ts),
 * complete. One "cannot rez" check for every rez (CR 1.2.2, 8.1.2), the
 * alternate payments Biawak and Tithonium give (CR 1.16.2e), credits that
 * pay only rez costs (CR 1.10.4b), and the steps after a rez running on
 * once a choice one of them opened resolves (CR 8.1.2e).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  evalEffect,
  fx,
  getPublicView,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { instantiateCard } from "../../../src/cards/instantiateCard.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { rezCard } from "../../../src/state/rez/rez.js";
import { newGame, toCorpAction } from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function step(
  state: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result;
}

const choose = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });
const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

/** A card put in a zone, rezzed and faceup when `rezzed`. */
function card(
  s: GameState,
  defId: string,
  id: string,
  zone: ZoneId,
  rezzed = false,
) {
  const server = /^server:([^:]+):/.exec(zone)?.[1] as ServerId | undefined;
  if (server && !s.servers[server]) newRemote(s, server);
  const c = putCard(s, defId, zone, { id });
  c.rezzed = rezzed;
  c.faceup = rezzed;
  return c;
}

/**
 * The Corp's turn on the engine's default board.
 */
function corpTurn(credits: number): GameState {
  const s = createInitialState();
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

/**
 * Replace a side's identity with `defId`, keeping its id and zone. An
 * identity is in no zone list (CR 4.6.4a), so it is not moved there.
 */
function setIdentity(s: GameState, side: "corp" | "runner", defId: string) {
  const id = s[side].identityId;
  s.cards[id] = instantiateCard(defId, id, s.cards[id]!.zone);
}

/** An agenda in the Corp's score area. */
function scored(s: GameState, defId: string, id: string) {
  return card(s, defId, id, "corp:score");
}

describe("A card that cannot be rezzed is not rezzed, whoever rezzes it and however it is paid (CR 1.2.2, 8.1.2)", () => {
  it("Careful Planning: the card the Runner names cannot be rezzed this turn, even ignoring its rez cost", () => {
    const s = corpTurn(10);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "careful-planning", "cp-1", "runner:play-area");
    runKind(s, "cp-1", "choose_remote_card_cannot_rez_this_turn");
    const t = choose(s, "forbid:pad-1").state;
    for (const costMode of ["pay", "ignore"] as const) {
      const r = rezCard(t, "pad-1", { costMode });
      expect(r.ok).toBe(false);
      expect(t.cards["pad-1"]!.rezzed).toBe(false);
    }
    expect(t.corp.credits).toBe(10);
  });

  it("a card that cannot be scored or rezzed this turn is not rezzed by an ability", () => {
    const s = corpTurn(10);
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    s.turn.cannotScoreOrRezCardIds.push("iw-1");
    expect(rezCard(s, "iw-1", { costMode: "ignore" }).ok).toBe(false);
    expect(s.cards["iw-1"]!.rezzed).toBe(false);
  });

  it("Blackmail: the Corp cannot rez ice during that run, by an ability either", () => {
    const s = corpTurn(10);
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    s.runner.credits = 5;
    s.corp.badPublicity = 1;
    card(s, "blackmail", "bm-1", "runner:grip");
    const t = step(s, {
      type: "play_event",
      cardId: "bm-1",
      serverId: "hq",
    } as Action).state;
    expect(t.run).not.toBeNull();
    const r = rezCard(t, "iw-1", { costMode: "ignore" });
    expect(r.ok).toBe(false);
    expect(t.cards["iw-1"]!.rezzed).toBe(false);
  });

  it("DDoS: the outermost ice cannot be rezzed during a run this turn, by an ability either", () => {
    const s = corpTurn(10);
    card(s, "ice-wall", "iw-in", "server:hq:ice");
    card(s, "enigma", "en-out", "server:hq:ice");
    card(s, "ddos", "ddos-1", "runner:installed");
    runKind(s, "ddos-1", "cannot_arm_rez_outermost_ice_this_turn");
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    const t = step(s, { type: "basic_run", serverId: "hq" }).state;
    expect(t.run).not.toBeNull();
    const outermost = t.servers.hq.ice[0]!;
    const inner = t.servers.hq.ice[1]!;
    expect(rezCard(t, outermost, { costMode: "ignore" }).ok).toBe(false);
    expect(t.cards[outermost]!.rezzed).toBe(false);
    expect(rezCard(t, inner, { costMode: "ignore" }).ok).toBe(true);
    expect(t.cards[inner]!.rezzed).toBe(true);
  });

  it("Front Company: 'rez only during your turn' stops an ability's rez on the Runner's turn", () => {
    const s = corpTurn(10);
    card(s, "front-company", "fc-1", "server:remote-1:root");
    s.activeSide = "runner";
    expect(rezCard(s, "fc-1", { costMode: "ignore" }).ok).toBe(false);
    expect(s.cards["fc-1"]!.rezzed).toBe(false);
  });
});

describe("Forfeiting an agenda pays part or all of a rez cost: an alternate payment that does not change its value (CR 1.16.2e)", () => {
  it("Biawak: an ability's rez lets the Corp forfeit an agenda to pay for 10 of its rez cost", () => {
    const s = corpTurn(4);
    card(s, "biawak", "bi-1", "server:hq:ice");
    scored(s, "hostile-takeover", "ag-1");
    expect(rezCard(s, "bi-1", { costMode: "pay" }).ok).toBe(true);
    // 14 less the 10 the forfeit pays is 4: credits alone cannot pay 14.
    expect(optionIds(s)).toEqual(["rez-forfeit:ag-1"]);
    const { state: t, events } = choose(s, "rez-forfeit:ag-1");
    expect(t.cards["bi-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
    expect(t.corp.scoreArea).not.toContain("ag-1");
    expect(t.cards["ag-1"]!.zone).toBe("removed-from-game");
    expect(events).toContainEqual({
      kind: "rez_card",
      card: "bi-1",
      by: "ability",
      paid: 4,
      forfeited: "ag-1",
    });
  });

  it("Biawak: the Corp that can pay in credits may still do so and keep its agenda", () => {
    const s = corpTurn(14);
    card(s, "biawak", "bi-1", "server:hq:ice");
    scored(s, "hostile-takeover", "ag-1");
    rezCard(s, "bi-1", { costMode: "pay" });
    expect(optionIds(s)).toEqual(["rez-pay-credits", "rez-forfeit:ag-1"]);
    const t = choose(s, "rez-pay-credits").state;
    expect(t.cards["bi-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
    expect(t.corp.scoreArea).toContain("ag-1");
  });

  it("Biawak with Reina Roja: the forfeit pays 10 and the Corp pays the other 5, Reina's +1 among them", () => {
    const s = corpTurn(5);
    setIdentity(s, "runner", "reina-roja-freedom-fighter");
    card(s, "biawak", "bi-1", "server:hq:ice");
    scored(s, "hostile-takeover", "ag-1");
    rezCard(s, "bi-1", { costMode: "pay" });
    expect(optionIds(s)).toEqual(["rez-forfeit:ag-1"]);
    const t = choose(s, "rez-forfeit:ag-1").state;
    expect(t.cards["bi-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
  });

  it("Tithonium with Reina Roja: forfeiting an agenda pays the whole rez cost, Reina's +1 included, so the rez costs no credit (Reina Roja ruling 1)", () => {
    const s = corpTurn(0);
    setIdentity(s, "runner", "reina-roja-freedom-fighter");
    card(s, "tithonium", "ti-1", "server:hq:ice");
    scored(s, "hostile-takeover", "ag-1");
    rezCard(s, "ti-1", { costMode: "pay" });
    expect(optionIds(s)).toEqual(["rez-forfeit:ag-1"]);
    const t = choose(s, "rez-forfeit:ag-1").state;
    expect(t.cards["ti-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
    expect(t.corp.scoreArea).not.toContain("ag-1");
  });

  it("Reanimation Protocol: after the Corp chooses to forfeit an agenda for Biawak's rez, it still takes the bad publicity for non-liability ice", () => {
    const s = corpTurn(10);
    card(s, "biawak", "bi-1", "corp:archives");
    card(s, "reanimation-protocol", "rp-1", "corp:play-area");
    scored(s, "hostile-takeover", "ag-1");
    const badPublicity = s.corp.badPublicity ?? 0;
    runKind(s, "rp-1", "install_and_rez_ice_from_archives", {
      totalDiscount: 10,
      badPublicityIfNotSubtype: "liability",
    });
    let t = s;
    if (optionIds(t).includes("choose-card:bi-1")) {
      t = choose(t, "choose-card:bi-1").state;
    }
    t = choose(t, "install-dest:hq").state;
    // All 10 off the rez cost: 14 − 10 = 4 to rez, 1 to install.
    t = choose(t, "split-install:0").state;
    expect(optionIds(t)).toContain("rez-forfeit:ag-1");
    // Biawak is still facedown: the Runner and a spectator see that the
    // Corp is choosing, not how it may pay (CR 10.2.2a).
    for (const viewer of ["runner", "spectator"] as const) {
      const shown = getPublicView(t, viewer).pendingChoice?.options ?? [];
      expect(shown.length).toBeGreaterThan(0);
      for (const o of shown) {
        expect(o.id).toMatch(/^hidden:/);
        expect(o.label).not.toMatch(/Pay|Forfeit|Hostile Takeover/);
      }
    }
    t = choose(t, "rez-forfeit:ag-1").state;
    expect(t.cards["bi-1"]!.rezzed).toBe(true);
    expect(t.corp.scoreArea).not.toContain("ag-1");
    expect(t.corp.badPublicity ?? 0).toBe(badPublicity + 1);
  });

  it("with no agenda to forfeit, a Corp that cannot pay is refused and nothing changes (CR 1.16.4b)", () => {
    const s = corpTurn(0);
    card(s, "tithonium", "ti-1", "server:hq:ice");
    const r = rezCard(s, "ti-1", { costMode: "pay" });
    expect(r.ok).toBe(false);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["ti-1"]!.rezzed).toBe(false);
  });
});

describe("Credits that pay only rez costs pay any rez (CR 1.10.4b)", () => {
  it("Restore: the card it installs from Archives is rezzed with Mumba Temple's credits", () => {
    const s = corpTurn(0);
    const mumba = card(s, "mumba-temple", "mt-1", "server:remote-1:root", true);
    mumba.recurringCredits = 2;
    card(s, "pad-campaign", "pad-1", "corp:archives");
    card(s, "restore", "rs-1", "corp:play-area");
    // Restore: install from Archives, rez paying, remove other copies.
    runKind(s, "rs-1", "install_corp_card", {
      from: ["archives"],
      required: true,
      rez: true,
      rezPaying: true,
      thenRemoveOtherCopiesInArchives: true,
    });
    let t = s;
    if (optionIds(t).some((id) => id.includes("pad-1"))) {
      t = choose(
        t,
        optionIds(t).find((id) => id.includes("pad-1"))!,
      ).state;
    }
    t = choose(t, "install-dest:__new_remote__").state;
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.cards["mt-1"]!.recurringCredits).toBe(0);
    expect(t.corp.credits).toBe(0);
  });

  it("the rez action pays an asset's rez cost with Mumba Temple's credits", () => {
    const s = corpTurn(0);
    const mumba = card(s, "mumba-temple", "mt-1", "server:remote-1:root", true);
    mumba.recurringCredits = 2;
    card(s, "pad-campaign", "pad-1", "server:remote-2:root");
    s.timingKey = "corp.actionPaw";
    const t = step(s, { type: "rez_asset", cardId: "pad-1" }).state;
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.cards["mt-1"]!.recurringCredits).toBe(0);
    expect(t.corp.credits).toBe(0);
  });
});

describe("The steps after a rez wait for a choice one of them opens, then run (CR 8.1.2e)", () => {
  it("Reduced Service: once the Corp places its power counters, Councilman is offered, and the card it derezzes cannot be rezzed again this turn", () => {
    const s = corpTurn(5);
    card(s, "reduced-service", "rs-1", "server:remote-1:root");
    // Installed faceup: a facedown Councilman's ability is off (CR 8.1.4a).
    card(s, "councilman", "cm-1", "runner:installed").faceup = true;
    expect(rezCard(s, "rs-1", { costMode: "pay" }).ok).toBe(true);
    expect(s.cards["rs-1"]!.rezzed).toBe(true);
    // The first step's choice: Councilman waits for it.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toContain("rez-power:2");
    let t = choose(s, "rez-power:2").state;
    expect(t.cards["rs-1"]!.powerCounters).toBe(2);
    expect(t.corp.credits).toBe(3);
    // Then Councilman's "whenever the Corp rezzes an asset or upgrade".
    expect(t.pendingChoice?.chooser).toBe("runner");
    expect(t.pendingChoice?.sourceId).toBe("cm-1");
    const accept = optionIds(t).find((id) => id !== "decline")!;
    t = choose(t, accept).state;
    expect(t.cards["rs-1"]!.rezzed).toBe(false);
    // Councilman: "The Corp cannot rez it for the remainder of this turn."
    expect(rezCard(t, "rs-1", { costMode: "ignore" }).ok).toBe(false);
    expect(t.cards["rs-1"]!.rezzed).toBe(false);
  });
});

describe("The rez procedure's follow-up kinds", () => {
  it("rez_card_resolve: the Corp's choice to forfeit an agenda pays Biawak's rez and rezzes it (CR 1.16.2e)", () => {
    coversKind("rez_card_resolve");
    const s = corpTurn(4);
    card(s, "biawak", "bi-1", "server:hq:ice");
    scored(s, "hostile-takeover", "ag-1");
    const before = snapshot(s);
    runKind(s, "bi-1", "rez_card_resolve", {
      cardId: "bi-1",
      less: 0,
      forfeitId: "ag-1",
    });
    expectStateDelta(before, s, {
      "cards.bi-1.rezzed": { from: false, to: true },
      "corp.credits": -4,
      "cards.ag-1.zone": { to: "removed-from-game" },
    });
  });

  it("rez_card_continue: the rest of a rez's steps run, here Councilman's offer for the rezzed upgrade (CR 8.1.2e)", () => {
    coversKind("rez_card_continue");
    const s = corpTurn(5);
    card(s, "reduced-service", "rs-1", "server:remote-1:root", true);
    // Installed faceup: a facedown Councilman's ability is off (CR 8.1.4a).
    card(s, "councilman", "cm-1", "runner:installed").faceup = true;
    const before = snapshot(s);
    runKind(s, "rs-1", "rez_card_continue", {
      cardId: "rs-1",
      from: 2,
      how: { by: "ability", paid: 0 },
    });
    expectStateDelta(before, s, {
      "pendingChoice.sourceId": { to: "cm-1" },
    });
  });
});

describe("An additional cost to rez while another choice is open (CR 1.16.4c, 8.5.13d)", () => {
  /** Archer unrezzed at HQ, two agendas to forfeit and 10 credits. */
  function twoAgendas(): GameState {
    const s = toCorpAction(newGame({}));
    putCard(s, "archer", "server:hq:ice", { id: "ar-1" });
    putCard(s, "hostile-takeover", "corp:score", { id: "ag-1" });
    putCard(s, "hostile-takeover", "corp:score", { id: "ag-2" });
    s.corp.credits = 10;
    return s;
  }
  /** The same, with an unrelated Corp choice already on the table. */
  function busy(): GameState {
    const s = twoAgendas();
    s.pendingChoice = {
      sourceId: "ag-1",
      chooser: "corp",
      options: [
        {
          id: "other",
          label: "Another choice",
          effect: {
            op: "do",
            action: { kind: "draw", side: "corp", amount: 1 },
          },
        },
      ],
    };
    return s;
  }

  it("with no other choice open, the Corp is asked which agenda to forfeit and nothing is paid yet", () => {
    const s = twoAgendas();
    expect(rezCard(s, "ar-1", {})).toEqual({ ok: true, state: s });
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual([
      "rez-additional:ag-1",
      "rez-additional:ag-2",
    ]);
    expect(s.cards["ar-1"]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(10);
  });

  it("an 'if able' rez pays the first way the Corp can", () => {
    const s = busy();
    expect(rezCard(s, "ar-1", { ifAble: true }).ok).toBe(true);
    expect(s.cards["ar-1"]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual(["ag-2"]);
    expect(s.corp.credits).toBe(6);
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(["other"]);
  });

  it("any other rez is refused, and nothing is paid", () => {
    const s = busy();
    expect(rezCard(s, "ar-1", {})).toMatchObject({
      ok: false,
      error: "The Corp does not pay the additional cost to rez Archer.",
      cites: [{ number: "1.16.4c" }],
    });
    expect(s.cards["ar-1"]!.rezzed).toBe(false);
    expect(s.corp.scoreArea).toEqual(["ag-1", "ag-2"]);
    expect(s.corp.credits).toBe(10);
  });
});
