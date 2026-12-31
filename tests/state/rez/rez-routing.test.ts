/**
 * Area 7, slice 7b: every rez goes through the rez procedure (`rezCard`
 * in src/state/rez/rez.ts). Each card below rezzed a card its own way
 * before; now each rez gets the "cannot rez" check (CR 1.2.2, 8.1.2), the
 * rez cost with its modifiers (CR 1.16.2a), the additional costs
 * (CR 1.16.4c), the alternate payments (CR 1.16.2e) and the steps after
 * the rez (CR 8.1.2e).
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
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { instantiateCard } from "../../../src/cards/instantiateCard.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { canRez } from "../../../src/state/rez/rez.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function step(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result.state;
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
 * The engine's default board. HQ holds `hq` Hedge Funds.
 */
function board(hq = 3): GameState {
  const s = createInitialState();
  for (let i = 0; i < hq; i++) card(s, "hedge-fund", `hq-${i}`, "corp:hq");
  return s;
}

/** The Corp's turn on `board(hq)`, with `credits`. */
function corpTurn(credits: number, hq = 3): GameState {
  const s = board(hq);
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

/**
 * Play on to the Runner's action, then run on `server` through the engine
 * to `phase` at `position` (startRunAt), with the Corp at `credits`.
 */
function runTo(
  s: GameState,
  server: ServerId,
  phase: "approach_ice" | "encounter_ice",
  position: number,
  credits: number,
): GameState {
  const t = startRunAt(playToRunnerAction(s), server, phase, position);
  t.corp.credits = credits;
  return t;
}

/**
 * Play Running Interference on HQ through the engine and play on to the
 * approach of the outermost ice, with the Corp at `credits`.
 */
function runningInterference(s: GameState, credits: number): GameState {
  let t = playToRunnerAction(s);
  card(t, "running-interference", "ri-1", "runner:grip");
  t.runner.credits = 10;
  t = step(t, { type: "play_event", cardId: "ri-1", serverId: "hq" } as Action);
  for (let i = 0; i < 50; i++) {
    if (t.run?.phase === "approach_ice" && t.run.position === 0) break;
    const legal = legalActions(t);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${t.timingKey}`);
    t = step(t, next);
  }
  t.corp.credits = credits;
  return t;
}

/** Careful Planning names `cardId`: it cannot be rezzed this turn. */
function carefulPlanning(s: GameState, cardId: string) {
  card(s, "careful-planning", "cp-1", "runner:play-area");
  runKind(s, "cp-1", "choose_remote_card_cannot_rez_this_turn");
  return choose(s, `forbid:${cardId}`);
}

/**
 * Replace a side's identity with `defId`, keeping its id and zone. An
 * identity is in no zone list (CR 4.6.4a), so it is not moved there.
 */
function setIdentity(s: GameState, side: "corp" | "runner", defId: string) {
  const id = s[side].identityId;
  s.cards[id] = instantiateCard(defId, id, s.cards[id]!.zone);
}

/** Hacktivist Meeting, the Runner's current, in the Runner's play area. */
function hacktivist(s: GameState) {
  card(s, "hacktivist-meeting", "hm-1", "runner:play-area").faceup = true;
}

describe("An ability's rez is refused when the card cannot be rezzed (CR 1.2.2, 8.1.2)", () => {
  it("Eliza's Toybox does not offer the card Careful Planning named, even ignoring all costs", () => {
    let s = corpTurn(10);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "launch-campaign", "lc-1", "server:remote-2:root");
    card(s, "elizas-toybox", "ez-1", "server:remote-3:root", true);
    s = carefulPlanning(s, "pad-1");
    runKind(s, "ez-1", "rez_card_ignoring_costs");
    expect(optionIds(s)).not.toContain("rez-free:pad-1");
    expect(optionIds(s)).toContain("rez-free:lc-1");
  });

  it("Executive Boot Camp does not offer the card Careful Planning named", () => {
    let s = corpTurn(10);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    s = carefulPlanning(s, "pad-1");
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    expect(optionIds(s)).not.toContain("rez-discount:pad-1");
  });
});

describe("An ability's rez pays the rez cost with its modifiers (CR 1.16.2a)", () => {
  it("Executive Boot Camp pays PAD Campaign's cost lowered by Breaker Bay Grid, then by 1", () => {
    const s = corpTurn(0);
    card(s, "breaker-bay-grid", "bbg-1", "server:remote-1:root", true);
    card(s, "eve-campaign", "eve-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    // Eve Campaign's rez cost is 5; Breaker Bay Grid lowers it to 0.
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const t = choose(s, "rez-discount:eve-1");
    expect(t.cards["eve-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
    // Its "when rezzed" ability resolved (CR 8.1.2e).
    expect(t.cards["eve-1"]!.hostedCredits).toBe(16);
  });

  it("Haas-Bioroid: Architects of Tomorrow offers a bioroid asset, paying 4 less, and not a non-bioroid card", () => {
    const s = corpTurn(0);
    setIdentity(s, "corp", "haas-bioroid-architects-of-tomorrow");
    card(s, "calvin-b4l3y", "cal-1", "server:remote-1:root");
    card(s, "pad-campaign", "pad-1", "server:remote-2:root");
    runKind(s, s.corp.identityId, "may_rez_card_with_discount", {
      discount: 4,
      subtype: "bioroid",
    });
    expect(optionIds(s)).toContain("rez-discount:cal-1");
    expect(optionIds(s)).not.toContain("rez-discount:pad-1");
    const t = choose(s, "rez-discount:cal-1");
    expect(t.cards["cal-1"]!.rezzed).toBe(true);
  });

  it("Nasir Meidan gains IQ's current rez cost, not its printed 0", () => {
    const s = board();
    card(s, "iq", "iq-1", "server:hq:ice", true);
    const t = runTo(s, "hq", "encounter_ice", 0, 5);
    const handSize = t.corp.hand.length;
    expect(handSize).toBeGreaterThan(0);
    t.runner.credits = 7;
    runKind(t, t.runner.identityId, "lose_nasir_all_credits");
    // "The rez cost of IQ is increased by 1 for each card in HQ."
    expect(t.runner.credits).toBe(handSize);
  });

  it("Tyr's Hand, rezzed in the break interrupt, pays its cost lowered by Breaker Bay Grid", () => {
    const s = board();
    card(s, "ichi-1-0", "ichi-1", "server:hq:ice", true);
    card(s, "breaker-bay-grid", "bbg-1", "server:hq:root", true);
    card(s, "tyrs-hand", "tyr-1", "server:hq:root");
    let t = runTo(s, "hq", "encounter_ice", 0, 0);
    t = step(t, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(t.pendingSubroutineBreak).toBeTruthy();
    // The Runner, the active player, passes priority to the Corp (CR 9.2.9c).
    t = step(t, { type: "pass_window" });
    // Tyr's Hand's rez cost is 1; Breaker Bay Grid lowers it to 0.
    t = step(t, { type: "rez_asset", cardId: "tyr-1" });
    expect(t.cards["tyr-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(0);
  });

  it("Tyr's Hand with Hacktivist Meeting active: the rez in the window trashes 1 random card from HQ without a second question", () => {
    const s = board();
    card(s, "ichi-1-0", "ichi-1", "server:hq:ice", true);
    card(s, "tyrs-hand", "tyr-1", "server:hq:root");
    let t = runTo(s, "hq", "encounter_ice", 0, 5);
    hacktivist(t);
    const hq = t.corp.hand.length;
    expect(hq).toBeGreaterThan(0);
    t = step(t, { type: "break_bioroid_subroutine", subIndex: 0 });
    t = step(t, { type: "pass_window" });
    t = step(t, { type: "rez_asset", cardId: "tyr-1" });
    expect(t.cards["tyr-1"]!.rezzed).toBe(true);
    expect(t.corp.hand.length).toBe(hq - 1);
    expect(t.pendingSubroutineBreak).toBeTruthy();
    expect(t.pendingChoice ?? null).toBeNull();
  });

  it("Amazon Industrial Zone rezzes the installed ice for 3 less, and offers only the decline for Archer with no agenda to forfeit", () => {
    const s = corpTurn(1);
    card(s, "amazon-industrial-zone", "aiz-1", "server:remote-1:root", true);
    card(s, "archer", "ar-1", "corp:hq");
    card(s, "ice-wall", "iw-1", "corp:hq");
    // Ice Wall: rez cost 1, lowered by 3 to 0; installed for 0.
    let t = step(s, {
      type: "basic_install",
      cardId: "iw-1",
      destination: { kind: "protect", serverId: "remote-1" },
    });
    expect(optionIds(t)).toContain("aiz-rez:iw-1");
    t = choose(t, "aiz-rez:iw-1");
    expect(t.cards["iw-1"]!.rezzed).toBe(true);
    expect(t.corp.credits).toBe(1);
    // Archer needs an agenda to forfeit, and the Corp has none: no offer.
    const u = corpTurn(10);
    card(u, "amazon-industrial-zone", "aiz-1", "server:remote-1:root", true);
    card(u, "archer", "ar-1", "corp:hq");
    t = step(u, {
      type: "basic_install",
      cardId: "ar-1",
      destination: { kind: "protect", serverId: "remote-1" },
    });
    // The offer still opens, with only its decline: whether the Corp can
    // rez the facedown ice is not shown (CR 10.2.2a).
    expect(optionIds(t)).toEqual(["decline"]);
    expect(t.pendingChoice?.optionCountHidden).toBe(true);
  });

  it("Formicary pays its rez cost lowered by 2 and moves only once rezzed", () => {
    const s = board();
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    card(s, "formicary", "fm-1", "server:remote-1:ice");
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    const t = runTo(s, "hq", "approach_ice", 0, 0);
    runKind(t, "fm-1", "rez_move_innermost", { rezDiscount: 2 });
    expect(t.cards["fm-1"]!.rezzed).toBe(true);
    expect(t.servers.hq.ice.at(-1)).toBe("fm-1");
  });

  it("the move waits while the Corp chooses how to pay the rez (CR 8.1.2e)", () => {
    const s = board();
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    // Formicary's ability on ice whose rez asks which agenda to forfeit.
    card(s, "archer", "fm-1", "server:remote-1:ice");
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "hostile-takeover", "ht-1", "corp:score");
    card(s, "hostile-takeover", "ht-2", "corp:score");
    let t = runTo(s, "hq", "approach_ice", 0, 10);
    runKind(t, "fm-1", "rez_move_innermost", { rezDiscount: 2 });
    expect(t.cards["fm-1"]!.rezzed).toBe(false);
    expect(t.servers["remote-1"]!.ice).toContain("fm-1");
    const pick = t.pendingChoice!.options.find((o) => o.id.includes("ht-1"))!;
    t = step(t, { type: "choose_option", optionId: pick.id });
    expect(t.cards["fm-1"]!.rezzed).toBe(true);
    expect(t.servers.hq.ice.at(-1)).toBe("fm-1");
  });

  it("Formicary is not moved when it cannot be rezzed", () => {
    const s = board();
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    card(s, "formicary", "fm-1", "server:remote-1:ice");
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    // Formicary's rez cost is 2, lowered by 2 to 0: Careful Planning
    // forbids the rez instead.
    let t = runTo(s, "hq", "approach_ice", 0, 0);
    t = carefulPlanning(t, "fm-1");
    runKind(t, "fm-1", "rez_move_innermost", { rezDiscount: 2 });
    expect(t.cards["fm-1"]!.rezzed).toBe(false);
    expect(t.servers["remote-1"]!.ice).toContain("fm-1");
  });
});

describe("Running Interference: X is the ice's rez cost as it is now (CR 1.16.2a, 1.16.4c)", () => {
  it("rezzing IQ costs 1 per card in HQ, plus that much again", () => {
    const s = board(3);
    card(s, "iq", "iq-1", "server:hq:ice");
    const t = runningInterference(s, 20);
    const x = t.corp.hand.length;
    expect(x).toBeGreaterThan(0);
    const u = step(t, { type: "rez_ice", cardId: "iq-1" });
    expect(u.cards["iq-1"]!.rezzed).toBe(true);
    expect(u.corp.credits).toBe(20 - x - x);
  });

  it("ice the Corp cannot pay twice for is not rezzed", () => {
    const s = board();
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    const t = runningInterference(s, 1);
    const r = applyAction(t, { type: "rez_ice", cardId: "iw-1" });
    expect(r.ok).toBe(false);
  });
});

describe("EMP Device counts every rez of ice, an ability's too (CR 1.2.2)", () => {
  it("after an ability rezzes 1 piece of ice, the rez action cannot rez another", () => {
    const s = board();
    card(s, "ice-wall", "iw-in", "server:hq:ice");
    card(s, "ice-wall", "iw-out", "server:hq:ice");
    card(s, "emp-device", "emp-1", "runner:installed");
    const t = runTo(s, "hq", "approach_ice", 0, 10);
    card(t, "executive-boot-camp", "ebc-1", "server:remote-1:root", true);
    runKind(t, "emp-1", "rez_emp_device_limit_ice_this_run");
    runKind(t, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const u = choose(t, `rez-discount:${t.servers.hq.ice[0]}`);
    const [outer, inner] = u.servers.hq.ice;
    expect(u.cards[outer!]!.rezzed).toBe(true);
    expect(canRez(u, inner!, { costMode: "pay" })).toBe(false);
  });
});

describe("Worlds Plaza: install, and rez if able (CR 8.5.13d, 8.5.15)", () => {
  function plaza(credits: number, assetDefId: string) {
    const s = corpTurn(credits);
    const wp = card(s, "worlds-plaza", "wp-1", "server:remote-1:root", true);
    wp.maxHostedCards = 3;
    card(s, assetDefId, "as-1", "corp:hq");
    return s;
  }

  it("rezzes Rex Campaign for 1 less 2, and its 'when you rez' ability loads 3 power counters", () => {
    const s = plaza(0, "rex-campaign");
    runKind(s, "wp-1", "install_asset_from_hq_rez_discount", { discount: 2 });
    const t = choose(s, "wp:as-1");
    expect(t.cards["as-1"]!.hostId).toBe("wp-1");
    expect(t.cards["as-1"]!.rezzed).toBe(true);
    expect(t.cards["as-1"]!.powerCounters).toBe(3);
  });

  it("installs Eve Campaign unrezzed when the Corp cannot pay 5 less 2", () => {
    const s = plaza(2, "eve-campaign");
    runKind(s, "wp-1", "install_asset_from_hq_rez_discount", { discount: 2 });
    const t = choose(s, "wp:as-1");
    expect(t.cards["as-1"]!.hostId).toBe("wp-1");
    expect(t.cards["as-1"]!.rezzed).toBe(false);
    expect(t.corp.credits).toBe(2);
  });
});

describe("Ad Blitz quotes the rez cost where the card is installed (CR 8.5.13d.ex2, 8.5.15)", () => {
  it("offers Eve Campaign with 0 credits for a server with Breaker Bay Grid, and rezzes it there", () => {
    const s = corpTurn(0);
    card(s, "breaker-bay-grid", "bbg-1", "server:remote-1:root", true);
    card(s, "eve-campaign", "eve-1", "corp:hq");
    card(s, "ad-blitz", "ab-1", "corp:play-area");
    s.turn.lastPlayCostX = 1;
    runKind(s, "ab-1", "install_and_rez_x_advertisements_from_hq_or_archives");
    let t = s;
    if (optionIds(t).includes("choose-card:eve-1")) {
      t = choose(t, "choose-card:eve-1");
    }
    // A facedown card going to a root that holds a card: the Corp says
    // what to trash first (CR 10.2.2a). No new server: there Eve Campaign
    // would cost 5.
    expect(optionIds(t)).toEqual(["install-dest-trash:remote-1"]);
    t = choose(t, "install-dest-trash:remote-1");
    t = choose(t, "choose-cards-done");
    expect(t.cards["eve-1"]!.zone).toBe("server:remote-1:root");
    expect(t.cards["eve-1"]!.rezzed).toBe(true);
  });

  it("does not offer an advertisement whose rez Hacktivist Meeting's cost would leave unpaid", () => {
    // Rex Campaign is the only card in HQ: once installed, HQ is empty and
    // the random trash cannot be paid (CR 1.16.4b).
    const s = corpTurn(5, 0);
    hacktivist(s);
    card(s, "rex-campaign", "rex-1", "corp:hq");
    card(s, "ad-blitz", "ab-1", "corp:play-area");
    s.turn.lastPlayCostX = 1;
    runKind(s, "ab-1", "install_and_rez_x_advertisements_from_hq_or_archives");
    expect(s.cards["rex-1"]!.zone).toBe("corp:hq");
    expect(optionIds(s)).not.toContain("choose-card:rex-1");
  });
});

describe("The rez action: the Corp picks which agenda it forfeits (CR 1.16.1, 1.16.4c)", () => {
  it("Archer forfeits the agenda the Corp named, not the first one", () => {
    const s = board();
    card(s, "archer", "ar-1", "server:hq:ice");
    card(s, "hostile-takeover", "ag-1", "corp:score").faceup = true;
    card(s, "hostile-takeover", "ag-2", "corp:score").faceup = true;
    const r = runTo(s, "hq", "approach_ice", 0, 10);
    const t = step(r, {
      type: "rez_ice",
      cardId: "ar-1",
      costCardIds: ["ag-2"],
    } as Action);
    expect(t.cards["ar-1"]!.rezzed).toBe(true);
    expect(t.corp.scoreArea).toContain("ag-1");
    expect(t.corp.scoreArea).not.toContain("ag-2");
  });
});

describe("Hacktivist Meeting's additional cost is paid on every rez of a non-ice card (CR 1.16.4c)", () => {
  it("an ability's rez the Corp picked pays it without a second question: 1 random card from HQ is trashed", () => {
    // Picking the card in Executive Boot Camp's offer is the Corp's
    // agreement to its costs. A second choice with a decline would leave
    // the card facedown and tell the Runner it has an additional cost
    // (CR 10.2.2a).
    const s = corpTurn(10);
    hacktivist(s);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    const hq = s.corp.hand.length;
    expect(hq).toBeGreaterThan(0);
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const t = choose(s, "rez-discount:pad-1");
    expect(t.pendingChoice ?? null).toBeNull();
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.corp.hand.length).toBe(hq - 1);
  });

  it("the Corp declines it by declining the offer, and nothing is paid (CR 1.16.4c)", () => {
    const s = corpTurn(10);
    hacktivist(s);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    const hq = s.corp.hand.length;
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const t = choose(s, "decline-rez-discount");
    expect(t.cards["pad-1"]!.rezzed).toBe(false);
    expect(t.corp.hand.length).toBe(hq);
    expect(t.corp.credits).toBe(10);
  });

  it("ignoring all costs pays no additional cost: Eliza's Toybox trashes nothing (CR 1.16.5c)", () => {
    const s = corpTurn(10);
    hacktivist(s);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "elizas-toybox", "ez-1", "server:remote-2:root", true);
    const hq = s.corp.hand.length;
    runKind(s, "ez-1", "rez_card_ignoring_costs");
    const t = choose(s, "rez-free:pad-1");
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.corp.hand.length).toBe(hq);
  });

  it("the rez action pays it too", () => {
    const s = board();
    hacktivist(s);
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    const r = runTo(s, "hq", "approach_ice", 0, 10);
    const hq = r.corp.hand.length;
    const t = step(r, { type: "rez_asset", cardId: "pad-1" });
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.corp.hand.length).toBe(hq - 1);
  });

  it("Hacktivist Meeting in the Runner's stack adds no cost: only an active current does", () => {
    const s = board();
    card(s, "hacktivist-meeting", "hm-1", "runner:stack");
    card(s, "pad-campaign", "pad-1", "server:remote-1:root");
    card(s, "ice-wall", "iw-1", "server:hq:ice");
    const r = runTo(s, "hq", "approach_ice", 0, 10);
    const hq = r.corp.hand.length;
    const t = step(r, { type: "rez_asset", cardId: "pad-1" });
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.corp.hand.length).toBe(hq);
  });
});

describe("A rez paused on a choice leaves nothing waiting once it resolves (CR 8.1.2e)", () => {
  it("Archer with two agendas: the Corp picks which to forfeit, with no decline, and a later offer is not affected", () => {
    const s = corpTurn(10);
    card(s, "archer", "ar-1", "server:hq:ice");
    card(s, "hostile-takeover", "ag-1", "corp:score").faceup = true;
    card(s, "hostile-takeover", "ag-2", "corp:score").faceup = true;
    card(s, "executive-boot-camp", "ebc-1", "server:remote-1:root", true);
    card(s, "pad-campaign", "pad-1", "server:remote-2:root");
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    let t = choose(s, "rez-discount:ar-1");
    expect(optionIds(t)).toEqual([
      "rez-additional:ag-1",
      "rez-additional:ag-2",
    ]);
    t = choose(t, "rez-additional:ag-2");
    expect(t.cards["ar-1"]!.rezzed).toBe(true);
    expect(t.corp.scoreArea).toEqual(["ag-1"]);
    runKind(t, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    t = choose(t, "rez-discount:pad-1");
    expect(t.cards["pad-1"]!.rezzed).toBe(true);
    expect(t.corp.scoreArea).toEqual(["ag-1"]);
  });
});

describe("A card's own additional cost to rez is charged (CR 1.16.10, 8.1.2e)", () => {
  it("the rez action rezzes Valentão, taking 1 bad publicity when the Runner has no tag", () => {
    const s = board();
    card(s, "valentao", "val-1", "server:hq:ice");
    const t = runTo(s, "hq", "approach_ice", 0, 10);
    const bp = t.corp.badPublicity ?? 0;
    const u = step(t, { type: "rez_ice", cardId: "val-1" });
    expect(u.cards["val-1"]!.rezzed).toBe(true);
    expect(u.corp.badPublicity ?? 0).toBe(bp + 1);
    expect(u.corp.credits).toBe(10 - 5);
  });

  it("with the Runner tagged, the Corp chooses: removing a tag rezzes Valentão", () => {
    const s = board();
    card(s, "valentao", "val-1", "server:hq:ice");
    const t = runTo(s, "hq", "approach_ice", 0, 10);
    t.runner.tags = 1;
    let u = step(t, { type: "rez_ice", cardId: "val-1" });
    expect(u.cards["val-1"]!.rezzed).toBe(false);
    expect(optionIds(u)).toEqual(["bad-pub", "remove-tag"]);
    u = choose(u, "remove-tag");
    expect(u.cards["val-1"]!.rezzed).toBe(true);
    expect(u.runner.tags).toBe(0);
    expect(u.corp.credits).toBe(10 - 5);
  });

  it("Plutus cannot be rezzed with no agenda to forfeit and fewer than 3 cards in HQ", () => {
    const s = corpTurn(10, 2);
    card(s, "plutus", "pl-1", "server:remote-1:root");
    expect(canRez(s, "pl-1")).toBe(false);
  });

  it("an ability's rez of Valentão the Corp picked pays its own cost: 1 bad publicity with the Runner untagged", () => {
    const s = corpTurn(10);
    card(s, "valentao", "val-1", "server:hq:ice");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-1:root", true);
    const bp = s.corp.badPublicity ?? 0;
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const t = choose(s, "rez-discount:val-1");
    expect(t.pendingChoice ?? null).toBeNull();
    expect(t.cards["val-1"]!.rezzed).toBe(true);
    expect(t.corp.badPublicity ?? 0).toBe(bp + 1);
    expect(t.corp.credits).toBe(10 - 4);
  });
});

describe("Worlds Plaza's 'if able' rez does not decline an additional cost (CR 8.5.13d.ex2)", () => {
  it("with Hacktivist Meeting active, the rez trashes a random card from HQ without asking", () => {
    const s = corpTurn(10);
    hacktivist(s);
    const wp = card(s, "worlds-plaza", "wp-1", "server:remote-1:root", true);
    wp.maxHostedCards = 3;
    card(s, "pad-campaign", "pad-1", "corp:hq");
    runKind(s, "wp-1", "install_asset_from_hq_rez_discount", { discount: 2 });
    const hq = s.corp.hand.length;
    const t = choose(s, "wp:pad-1");
    expect(optionIds(t)).not.toContain("rez-decline");
    if (t.pendingChoice) {
      expect(optionIds(t)).toEqual(["rez-additional:0"]);
    }
    const u = t.pendingChoice ? choose(t, "rez-additional:0") : t;
    expect(u.cards["pad-1"]!.rezzed).toBe(true);
    // PAD Campaign left HQ, and 1 more card was trashed from it.
    expect(u.corp.hand.length).toBe(hq - 2);
  });
});

describe("A cost paid before the rez is not checked again (CR 1.16.10b)", () => {
  it("Plutus is rezzed by forfeiting the Corp's only agenda with fewer than 3 cards in HQ", () => {
    const s = corpTurn(10, 1);
    card(s, "hostile-takeover", "ag-1", "corp:score").faceup = true;
    card(s, "plutus", "pl-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    let t = choose(s, "rez-discount:pl-1");
    expect(optionIds(t)).toEqual(["forfeit:ag-1"]);
    t = choose(t, "forfeit:ag-1");
    expect(t.cards["pl-1"]!.rezzed).toBe(true);
    expect(t.corp.scoreArea).toEqual([]);
  });

  it("the Corp chooses which cost of Plutus to pay: forfeit an agenda, or reveal and trash 3 cards from HQ (CR 1.16.10)", () => {
    const s = corpTurn(10, 3);
    card(s, "hostile-takeover", "ag-1", "corp:score").faceup = true;
    card(s, "plutus", "pl-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const t = choose(s, "rez-discount:pl-1");
    expect(t.pendingChoice!.chooser).toBe("corp");
    expect(t.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Forfeit Hostile Takeover",
      "Reveal and trash 3 cards from HQ",
    ]);
  });

  it("with Hacktivist Meeting active, Plutus is not offered trashing 3 from an HQ of 3", () => {
    const s = corpTurn(10, 3);
    hacktivist(s);
    card(s, "plutus", "pl-1", "server:remote-1:root");
    expect(canRez(s, "pl-1")).toBe(false);
  });

  it.each([
    [3, ["Forfeit Hostile Takeover"]],
    [4, ["Forfeit Hostile Takeover", "Reveal and trash 3 cards from HQ"]],
  ])(
    "with Hacktivist Meeting active and %i cards in HQ, the ways to pay for Plutus leave a card for its random trash: %j (CR 1.16.10b)",
    (cards, offered) => {
      const s = corpTurn(10, cards);
      hacktivist(s);
      card(s, "hostile-takeover", "ag-1", "corp:score").faceup = true;
      card(s, "plutus", "pl-1", "server:remote-1:root");
      card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
      runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
      const t = choose(s, "rez-discount:pl-1");
      expect(t.pendingChoice!.options.map((o) => o.label)).toEqual(offered);
    },
  );

  it("the Corp chooses which 3 cards of HQ to trash for Plutus (CR 1.16.10)", () => {
    const s = corpTurn(10, 4);
    card(s, "hostile-takeover", "ag-1", "corp:score").faceup = true;
    card(s, "plutus", "pl-1", "server:remote-1:root");
    card(s, "executive-boot-camp", "ebc-1", "server:remote-2:root", true);
    runKind(s, "ebc-1", "may_rez_card_with_discount", { discount: 1 });
    const t = choose(choose(s, "rez-discount:pl-1"), "trash-hq-3");
    expect(t.pendingChoice!.chooser).toBe("corp");
    expect(t.corp.hand).toHaveLength(4);
  });
});
