/**
 * The Runner may not learn hidden cards from the shape of a Corp choice
 * (CR 10.2.2a, 10.2.2b). When the Corp installs a card from HQ, or
 * searches R&D, the Runner's view of the choice is the same whatever
 * HQ or R&D holds: how many cards qualify, and which servers can take
 * the card, stay hidden.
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
import type { GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { moveCard } from "../../../src/state/zones.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * The Corp's turn on the engine's default board (HQ starts empty).
 */
function corpTurn(): GameState {
  const s = createInitialState();
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = 10;
  s.priorityStack = [];
  return s;
}

function put(s: GameState, defId: string, id: string, zone: ZoneId) {
  return putCard(s, defId, zone, { id });
}

function run(s: GameState, sourceId: string, action: object) {
  const r = evalEffect({ state: s, sourceId }, fx.do(action as never));
  if (!r.ok) throw new Error(r.error);
}

/** What the Runner sees of the open choice. */
const runnerSees = (s: GameState) => getPublicView(s, "runner").pendingChoice;

describe("an ability's install from HQ hides how many cards qualify (CR 10.2.2a)", () => {
  function installFromHq(hq: Array<[string, string]>): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    for (const [defId, id] of hq) put(s, defId, id, "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", {
      kind: "install_corp_card",
      from: ["hq"],
      cardTypes: ["asset"],
      required: true,
    });
    return s;
  }

  it("one asset in HQ or three: the Runner sees the same choice", () => {
    const one = installFromHq([
      ["pad-campaign", "a-1"],
      ["hedge-fund", "op-1"],
    ]);
    const three = installFromHq([
      ["pad-campaign", "a-1"],
      ["launch-campaign", "a-2"],
      ["marilyn-campaign", "a-3"],
    ]);
    // One qualifying card is still asked, not installed at once.
    expect(one.pendingChoice).not.toBeNull();
    expect(runnerSees(one)).toEqual(runnerSees(three));
    expect(runnerSees(one)?.options).toHaveLength(1);
  });
});

describe("an open card that qualifies does not show whether HQ holds one (CR 10.2.2a, 10.2.2b)", () => {
  /** License Acquisition: an asset or upgrade from HQ or Archives. */
  function licenseAcquisition(hq: Array<[string, string]>): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    const open = put(s, "pad-campaign", "arc-1", "corp:archives");
    open.faceup = true;
    for (const [defId, id] of hq) put(s, defId, id, "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", { kind: "install_and_rez_asset_or_upgrade_free" });
    return s;
  }

  it("a faceup Archives asset, with or without an asset in HQ: the Runner sees the same choice", () => {
    const without = licenseAcquisition([["hedge-fund", "op-1"]]);
    const withAsset = licenseAcquisition([["launch-campaign", "a-1"]]);
    expect(without.pendingChoice).not.toBeNull();
    expect(runnerSees(without)).toEqual(runnerSees(withAsset));
    expect(runnerSees(without)?.options).toHaveLength(1);
  });

  it("a required install of the one faceup Archives card is still asked while HQ holds a card", () => {
    const s = corpTurn();
    newRemote(s, "remote-1");
    const open = put(s, "pad-campaign", "arc-1", "corp:archives");
    open.faceup = true;
    put(s, "hedge-fund", "op-1", "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", { kind: "install_from_hq_or_archives", required: true });
    // Installing at once would tell the Runner no HQ card qualifies.
    expect(s.cards["arc-1"]?.zone).toBe("corp:archives");
    expect(runnerSees(s)?.options).toHaveLength(1);
  });

  it("with HQ empty and only open cards to pick, the count stays open (CR 10.2.3a)", () => {
    const s = corpTurn();
    newRemote(s, "remote-1");
    for (const id of [...s.corp.hand]) moveCard(s, id, "removed-from-game");
    for (const id of ["arc-1", "arc-2"]) {
      put(s, "pad-campaign", id, "corp:archives").faceup = true;
    }
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", { kind: "install_and_rez_asset_or_upgrade_free" });
    expect(runnerSees(s)?.options.length).toBeGreaterThan(1);
  });
});

describe("where a hidden card goes does not show its type (CR 10.2.2a)", () => {
  function destinationFor(defId: string): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    put(s, defId, "c-1", "corp:hq");
    put(s, "hedge-fund", "src-1", "corp:play-area");
    run(s, "src-1", {
      kind: "install_corp_card",
      cardId: "c-1",
      required: true,
    });
    return s;
  }

  it("an agenda, an asset or an upgrade: the Runner sees the same choice", () => {
    const agenda = destinationFor("hostile-takeover");
    const asset = destinationFor("pad-campaign");
    const upgrade = destinationFor("manta-grid");
    for (const s of [agenda, asset, upgrade]) {
      expect(s.pendingChoice?.options.length).toBeGreaterThan(1);
    }
    // The Corp's own options differ: an upgrade may go in a central root.
    expect(upgrade.pendingChoice!.options.length).toBeGreaterThan(
      asset.pendingChoice!.options.length,
    );
    expect(runnerSees(agenda)).toEqual(runnerSees(asset));
    expect(runnerSees(asset)).toEqual(runnerSees(upgrade));
  });
});

describe("a search of R&D is asked whatever R&D holds (CR 8.7.2e, 10.2.2b)", () => {
  function tucana(rd: Array<[string, string]>): GameState {
    const s = corpTurn();
    newRemote(s, "remote-1");
    const t = put(s, "tucana", "tuc-1", "server:remote-1:root");
    t.rezzed = true;
    t.faceup = true;
    // Only the cards each case names are in R&D.
    for (const id of [...s.corp.deck]) moveCard(s, id, "removed-from-game");
    for (const [defId, id] of rd) put(s, defId, id, "corp:rd");
    run(s, "tuc-1", {
      kind: "search_rd_install_and_rez_ice",
      totalDiscount: 3,
    });
    return s;
  }

  it("Tucana: no ice in R&D or two, the Runner sees the same choice", () => {
    const none = tucana([
      ["hedge-fund", "op-1"],
      ["pad-campaign", "a-1"],
    ]);
    const two = tucana([
      ["ice-wall", "iw-1"],
      ["enigma", "en-1"],
    ]);
    expect(none.pendingChoice).not.toBeNull();
    expect(runnerSees(none)).toEqual(runnerSees(two));
  });

  it("Tucana with no ice: the Corp finds nothing and R&D is shuffled", () => {
    const s = tucana([["hedge-fund", "op-1"]]);
    const r = applyAction(s, {
      type: "choose_option",
      optionId: "choose-cards-done",
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.pendingChoice ?? null).toBeNull();
  });
});

describe("Eminent Domain finds nothing only when R&D holds no card it can install (CR 8.7.2b, 8.7.2d, 8.7.3)", () => {
  it("finding nothing shuffles R&D and installs nothing", () => {
    let s = corpTurn();
    put(s, "eminent-domain", "ed-1", "corp:score");
    // Only an operation is in R&D, and it cannot be installed.
    for (const id of [...s.corp.deck]) moveCard(s, id, "removed-from-game");
    put(s, "hedge-fund", "op-1", "corp:rd");
    run(s, "ed-1", { kind: "may_search_rd_install_rez_ignore_costs" });
    // The Corp says whether it searches before it sees R&D (CR 8.7.1).
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "search",
      "decline",
    ]);
    const asked = applyAction(s, { type: "choose_option", optionId: "search" });
    if (!asked.ok) throw new Error(asked.error);
    s = asked.state;
    const ids = s.pendingChoice?.options.map((o) => o.id);
    expect(ids).toEqual(["choose-cards-done"]);
    // The Runner sees one hidden option, whatever R&D holds (CR 10.2.2b).
    expect(runnerSees(s)?.options).toHaveLength(1);
    const shuffles = s.rdShuffles ?? 0;
    const r = applyAction(s, {
      type: "choose_option",
      optionId: "choose-cards-done",
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards["op-1"]?.zone).toBe("corp:rd");
    expect(r.state.rdShuffles ?? 0).toBe(shuffles + 1);
  });
});

describe("Remote Enforcement may search R&D and find nothing (CR 8.7.2e, 8.7.3)", () => {
  it("finding nothing shuffles R&D and installs nothing", () => {
    const s = corpTurn();
    put(s, "remote-enforcement", "re-1", "corp:score");
    put(s, "ice-wall", "iw-1", "corp:rd");
    run(s, "re-1", { kind: "win_remote_enforcement" });
    expect(runnerSees(s)?.options).toHaveLength(1);
    const shuffles = s.rdShuffles ?? 0;
    const r = applyAction(s, { type: "choose_option", optionId: "re-none" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards["iw-1"]?.zone).toBe("corp:rd");
    expect(r.state.pendingChoice ?? null).toBeNull();
    expect(r.state.rdShuffles ?? 0).toBe(shuffles + 1);
  });
});
