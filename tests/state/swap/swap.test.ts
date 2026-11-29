/**
 * CR audit area 3: swapping cards (CR 8.8). Every swap goes through
 * `swapCards` (`src/state/swap/swap.ts`); the cards reach it through their
 * own effect kinds and the one leaf kind `swap_cards`.
 *
 * Setup goes through the engine (tests/helpers/setup.ts): cards are placed
 * with `putCard`, remote servers are made by the engine's Corp install, and
 * runs are started and walked with `startRunAt`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  evalEffect,
  fx,
  instantiateCard,
} from "../../../src/index.js";
import { installCorp } from "../../../src/actions/installCorp.js";
import { fireScoreOrStealSideEffects } from "../../../src/actions/score.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import {
  canSwapCards,
  swapCards,
  swapLocationOf,
} from "../../../src/state/swap/swap.js";
import { iceAtRunnerPosition } from "../../../src/state/uninstallAndPosition/runPosition.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { CR } from "../../../src/timing/labels.js";
import { moveCard } from "../../../src/state/zones.js";
import {
  hostCard,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.2");
});

/** The demo state, with its Runner cards not marked rezzed (CR 8.1.4f). */
function board(): GameState {
  const s = createInitialState();
  for (const card of Object.values(s.cards)) {
    if (card.side === "runner") card.rezzed = false;
  }
  return s;
}

function rez(s: GameState, id: string): void {
  s.cards[id]!.rezzed = true;
  s.cards[id]!.faceup = true;
}

/** Install a Corp card from HQ into a new remote with the engine's install (CR 8.5.16e). */
function newRemote(s: GameState, defId: string, id: string): ServerId {
  putCard(s, defId, "corp:hq", { id });
  const r = installCorp(
    s,
    id,
    { kind: "new_remote" },
    {
      byAbility: true,
      ignoreInstallCost: true,
    },
  );
  if (!r.ok) throw new Error(r.error);
  const zone = s.cards[id]!.zone;
  return zone.split(":")[1] as ServerId;
}

/** Replace a player's identity card (Tāo Salonga for the Runner). */
function setIdentity(s: GameState, side: "corp" | "runner", defId: string) {
  const id = s[side].identityId;
  s.cards[id] = instantiateCard(defId, id, s.cards[id]!.zone);
}

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(`${optionId}: ${r.error}`);
  return passIdle(r.state);
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** An agenda is stolen: Tāo Salonga's ability becomes pending and resolves. */
function steal(s: GameState): GameState {
  const agenda = putCard(s, "hostile-takeover", "runner:score");
  fireScoreOrStealSideEffects(s, agenda.id, "steal");
  return passIdle(s);
}

describe("Tāo Salonga: Telepresence Magician swaps 2 installed pieces of ice (CR 8.8.1, 8.8.3)", () => {
  it("Tāo Salonga swaps the two ice the Runner chooses, not only the first one / the Runner chooses", () => {
    const s = board();
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-hq" });
    putCard(s, "enigma", "server:rd:ice", { id: "en-rd" });
    putCard(s, "tollbooth", "server:archives:ice", { id: "tb-arc" });
    let t = steal(s);
    expect(t.pendingChoice?.chooser).toBe("runner");
    // "You may": the Runner may decline (CR 9.6.9a).
    expect(optionIds(t)).toContain("decline");
    // Unrezzed ice is named by its place, not its title (CR 10.2.2a).
    const labels = (t.pendingChoice?.options ?? []).map((o) => o.label);
    expect(labels.join("\n")).not.toMatch(/Enigma|Tollbooth|Ice Wall/);
    t = choose(t, "tenma:en-rd");
    expect(optionIds(t)).toEqual(["tenma:iw-hq", "tenma:tb-arc"]);
    const before = snapshot(t);
    t = choose(t, "tenma:tb-arc");
    coversKind("may_swap_two_installed_ice");
    coversKind("swap_cards");
    expectStateDelta(before, t, {
      "servers.rd.ice": { from: ["en-rd"], to: ["tb-arc"] },
      "servers.archives.ice": { from: ["tb-arc"], to: ["en-rd"] },
      "cards.en-rd.zone": { from: "server:rd:ice", to: "server:archives:ice" },
      "cards.tb-arc.zone": { from: "server:archives:ice", to: "server:rd:ice" },
    });
    // Both stay installed, unrezzed as they were (CR 8.8.3).
    expect(t.cards["en-rd"]?.rezzed).toBe(false);
    expect(t.servers.hq.ice).toEqual(["iw-hq"]);
  });

  it("swapping the ice being encountered to another server moves the Runner and the run with it (CR 6.2.7d, ruling 1)", () => {
    const s = board();
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-hq" });
    putCard(s, "enigma", "server:rd:ice", { id: "en-rd" });
    s.corp.credits = 10;
    let t = startRunAt(playToRunnerAction(s), "hq", "encounter", 0, {
      rez: ["iw-hq"],
    });
    expect(t.run?.encounter?.iceId).toBe("iw-hq");
    t = steal(t);
    t = choose(t, "tenma:iw-hq");
    const before = snapshot(t);
    t = choose(t, "tenma:en-rd");
    expectStateDelta(before, t, {
      "run.attackedServerId": { from: "hq", to: "rd" },
      "servers.rd.ice": { from: ["en-rd"], to: ["iw-hq"] },
    });
    expect(t.run?.encounter?.iceId).toBe("iw-hq");
    expect(t.run?.position).toBe(0);
    expect(iceAtRunnerPosition(t)).toBe("iw-hq");
  });

  it("ice hosted on Awakening Center may be swapped only with a rezzed bioroid, which the Runner can see is legal (CR 8.8.2, ruling 2)", () => {
    const s = board();
    setIdentity(s, "runner", "tao-salonga-telepresence-magician");
    const remote = newRemote(s, "awakening-center", "ac-1");
    rez(s, "ac-1");
    putCard(s, "ansel-1-0", "corp:hq", { id: "ansel-1" });
    const hosted = installCorp(
      s,
      "ansel-1",
      { kind: "host_upgrade", hostId: "ac-1" },
      { byAbility: true, ignoreInstallCost: true },
    );
    expect(hosted.ok).toBe(true);
    putCard(s, "bran-1-0", "server:hq:ice", { id: "bran-1" });
    rez(s, "bran-1");
    putCard(s, "ice-wall", "server:rd:ice", { id: "iw-1" });
    rez(s, "iw-1");
    // A bioroid the Runner cannot see: unrezzed.
    putCard(s, "ravana-1-0", "server:archives:ice", { id: "rav-1" });
    expect(swapLocationOf(s, "ansel-1")?.installed).toBe(true);
    let t = steal(s);
    t = choose(t, "tenma:ansel-1");
    expect(optionIds(t)).toEqual(["tenma:bran-1"]);
    expect(canSwapCards(t, "ansel-1", "rav-1", { chooser: "runner" })).toBe(
      false,
    );
    // The Corp knows its own ice is a bioroid.
    expect(canSwapCards(t, "ansel-1", "rav-1", { chooser: "corp" })).toBe(true);
    const before = snapshot(t);
    t = choose(t, "tenma:bran-1");
    expectStateDelta(before, t, {
      "servers.hq.ice": { from: ["bran-1"], to: ["ansel-1"] },
      "cards.bran-1.zone": { from: "server:hq:ice", to: "hosted:ac-1" },
      "cards.bran-1.hostId": { to: "ac-1" },
      "cards.ansel-1.zone": { from: "hosted:ac-1", to: "server:hq:ice" },
    });
    expect(t.cards["ansel-1"]?.hostId).toBeUndefined();
    expect(t.cards["ac-1"]?.hostedCardIds).toEqual(["bran-1"]);
    expect(t.cards["bran-1"]?.rezzed).toBe(true);
    expect(t.servers[remote]?.root).toEqual(["ac-1"]);
  });
});

describe("one card installed: it is uninstalled and the other installed in its place (CR 8.8.4b)", () => {
  it("Toshiyuki Sakai goes to HQ unrezzed with no counters, and the agenda takes his place with his advancement tokens (CR 8.8.4a, 8.8.4b, 1.2.1)", () => {
    const s = board();
    const remote = newRemote(s, "toshiyuki-sakai", "sakai-1");
    rez(s, "sakai-1");
    s.cards["sakai-1"]!.advancementCounters = 2;
    putCard(s, "hostile-takeover", "corp:hq", { id: "ht-1" });
    expect(
      evalEffect(
        { state: s, sourceId: "sakai-1" },
        fx.do({ kind: "may_swap_with_hq" }),
      ).ok,
    ).toBe(true);
    const before = snapshot(s);
    const t = choose(s, "toshiyuki-swap:ht-1");
    coversKind("may_swap_with_hq");
    expectStateDelta(before, t, {
      [`servers.${remote}.root`]: { from: ["sakai-1"], to: ["ht-1"] },
      "cards.sakai-1.zone": { from: `server:${remote}:root`, to: "corp:hq" },
      "cards.sakai-1.rezzed": { from: true, to: false },
      "cards.sakai-1.faceup": { from: true, to: false },
      "cards.sakai-1.advancementCounters": { from: 2, to: undefined },
      "cards.ht-1.zone": { from: "corp:hq", to: `server:${remote}:root` },
      "cards.ht-1.advancementCounters": { to: 2 },
    });
    expect(t.cards["ht-1"]?.rezzed).toBe(false);
    expect(t.corp.hand).toContain("sakai-1");
  });

  it("Tatu-Bola lets the Corp choose which ice from HQ to swap in, then gains 4 (CR 1.2.1, 8.8.4b)", () => {
    const s = board();
    putCard(s, "tatu-bola", "server:hq:ice", { id: "tb-1" });
    rez(s, "tb-1");
    putCard(s, "ice-wall", "corp:hq", { id: "iw-1" });
    putCard(s, "enigma", "corp:hq", { id: "en-1" });
    s.corp.credits = 1;
    evalEffect(
      { state: s, sourceId: "tb-1" },
      fx.do({ kind: "swap_ice_with_hq", gainCredits: 4 }),
    );
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(["swap-hq:iw-1", "swap-hq:en-1"]);
    // How much ice HQ holds stays hidden from the Runner (CR 10.2.2a).
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    const before = snapshot(s);
    const t = choose(s, "swap-hq:en-1");
    coversKind("swap_ice_with_hq");
    expectStateDelta(before, t, {
      "servers.hq.ice": { from: ["tb-1"], to: ["en-1"] },
      "cards.tb-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "cards.tb-1.rezzed": { from: true, to: false },
      "corp.credits": 4,
    });
    expect(t.cards["iw-1"]?.zone).toBe("corp:hq");
  });

  it("Aghora swapped with a deva from the grip leaves as a new object with no counters, and the deva takes its place (CR 8.8.4b, 1.12.1)", () => {
    const s = board();
    putCard(s, "aghora", "runner:installed", { id: "ag-1" });
    putCard(s, "vamadeva", "runner:grip", { id: "va-1" });
    s.cards["ag-1"]!.virusCounters = 1;
    const before = snapshot(s);
    evalEffect(
      { state: s, sourceId: "ag-1" },
      fx.do({ kind: "swap_with_grip_subtype", subtype: "deva" }),
    );
    coversKind("swap_with_grip_subtype");
    expectStateDelta(before, s, {
      "cards.ag-1.zone": { from: "runner:installed", to: "runner:grip" },
      "cards.ag-1.virusCounters": { from: 1, to: undefined },
      "cards.va-1.zone": { from: "runner:grip", to: "runner:installed" },
    });
    expect(s.runner.installed).toContain("va-1");
    expect(s.runner.hand).toContain("ag-1");
  });

  it("a swap choice whose card has moved since does nothing: Aghora is not swapped with a deva that left the grip (CR 8.8.1)", () => {
    const s = board();
    putCard(s, "aghora", "runner:installed", { id: "ag-1" });
    putCard(s, "vamadeva", "runner:grip", { id: "va-1" });
    putCard(s, "sadyojata", "runner:grip", { id: "sa-1" });
    evalEffect(
      { state: s, sourceId: "ag-1" },
      fx.do({ kind: "swap_with_grip_subtype", subtype: "deva" }),
    );
    expect(optionIds(s)).toEqual(["swap:va-1", "swap:sa-1"]);
    // Vamadeva leaves the grip while the choice is open.
    moveCard(s, "va-1", "runner:heap");
    const t = choose(s, "swap:va-1");
    expect(t.cards["ag-1"]?.zone).toBe("runner:installed");
    expect(t.cards["va-1"]?.zone).toBe("runner:heap");
  });

  it("an installed card swapped out leaves its hosted cards to be trashed at the next checkpoint (CR 8.8.4b, 10.3.1g)", () => {
    const s = board();
    putCard(s, "palisade", "server:hq:ice", { id: "pal-1" });
    rez(s, "pal-1");
    hostCard(s, "botulus", "pal-1", { id: "bot-1", installed: true });
    putCard(s, "ice-wall", "corp:hq", { id: "iw-1" });
    const before = snapshot(s);
    const result = swapCards(s, "pal-1", "iw-1");
    expect(result).toEqual({ swapped: true, choiceOpened: false });
    expectStateDelta(before, s, {
      "cards.bot-1.zone": { from: "runner:installed", to: "runner:heap" },
      "cards.pal-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "servers.hq.ice": { from: ["pal-1"], to: ["iw-1"] },
    });
    expect(s.log.join("\n")).toContain(CR.swapBecomeInstalled.number);
  });

  it("a rezzed ice swapped into Archives enters faceup, an unrezzed one facedown (CR 8.8.4a)", () => {
    const s = board();
    putCard(s, "palisade", "server:hq:ice", { id: "pal-1" });
    rez(s, "pal-1");
    putCard(s, "enigma", "server:rd:ice", { id: "en-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "iw-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "iw-2" });
    swapCards(s, "pal-1", "iw-1");
    swapCards(s, "en-1", "iw-2");
    expect(s.cards["pal-1"]?.faceup).toBe(true);
    expect(s.cards["en-1"]?.faceup).toBe(false);
    expect(s.log.join("\n")).toContain(
      `Palisade enters Archives faceup (CR ${CR.swapIntoZone.number}).`,
    );
    expect(s.log.join("\n")).not.toContain("Enigma");
  });

  it("the approached ice swapped with ice from HQ: the Runner stays in their position and approaches the new ice (CR 6.2.4, 6.2.7b)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "outer" });
    putCard(s, "enigma", "server:hq:ice", { id: "inner" });
    putCard(s, "tollbooth", "corp:hq", { id: "tb-1" });
    const t = startRunAt(playToRunnerAction(s), "hq", "approach_ice", 1);
    const before = snapshot(t);
    swapCards(t, "inner", "tb-1");
    expectStateDelta(before, t, {
      "servers.hq.ice": { from: ["outer", "inner"], to: ["outer", "tb-1"] },
    });
    expect(t.run?.position).toBe(1);
    expect(t.run?.phase).toBe("approach_ice");
    expect(t.run?.positionVacated ?? false).toBe(false);
    expect(t.run?.approachedIceUninstalled ?? false).toBe(false);
    expect(iceAtRunnerPosition(t)).toBe("tb-1");
    // Outward of the Runner: the position index still names the same ice (CR 6.2.6).
    putCard(t, "ice-wall", "corp:hq", { id: "iw-2" });
    swapCards(t, "outer", "iw-2");
    expect(t.run?.position).toBe(1);
    expect(iceAtRunnerPosition(t)).toBe("tb-1");
  });
});

describe("two installed cards trade places and stay installed (CR 8.8.3, 8.8.3a)", () => {
  it("Inversificator swaps the passed ice with ice on another server, and each card's zone follows it (CR 8.8.3)", () => {
    const s = board();
    putCard(s, "inversificator", "runner:installed", { id: "inv-1" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-hq" });
    putCard(s, "enigma", "server:rd:ice", { id: "en-rd" });
    evalEffect(
      { state: s, sourceId: "inv-1" },
      fx.do({ kind: "may_swap_passed_ice", iceId: "iw-hq" }),
    );
    expect(optionIds(s)).toEqual(["decline", "swap:en-rd"]);
    const before = snapshot(s);
    const t = choose(s, "swap:en-rd");
    coversKind("may_swap_passed_ice");
    expectStateDelta(before, t, {
      "cards.iw-hq.zone": { from: "server:hq:ice", to: "server:rd:ice" },
      "cards.en-rd.zone": { from: "server:rd:ice", to: "server:hq:ice" },
      "servers.hq.ice": { from: ["iw-hq"], to: ["en-rd"] },
    });
  });

  it("two ice on one server trade positions whichever is named first (CR 8.8.1)", () => {
    for (const [a, b] of [
      ["x", "z"],
      ["z", "x"],
    ] as const) {
      const s = board();
      for (const id of ["x", "y", "z"]) {
        putCard(s, "ice-wall", "server:hq:ice", { id });
      }
      const before = snapshot(s);
      swapCards(s, a, b);
      expectStateDelta(before, s, {
        "servers.hq.ice": { from: ["x", "y", "z"], to: ["z", "y", "x"] },
      });
    }
  });

  it("a rezzed ice and the card it hosts keep their state through the swap (CR 8.8.3a)", () => {
    const s = board();
    putCard(s, "palisade", "server:hq:ice", { id: "pal-1" });
    rez(s, "pal-1");
    hostCard(s, "botulus", "pal-1", { id: "bot-1", installed: true });
    putCard(s, "ice-wall", "server:rd:ice", { id: "iw-1" });
    const before = snapshot(s);
    swapCards(s, "pal-1", "iw-1");
    expectStateDelta(before, s, {
      "servers.rd.ice": { from: ["iw-1"], to: ["pal-1"] },
    });
    expect(s.cards["pal-1"]?.rezzed).toBe(true);
    expect(s.cards["bot-1"]?.hostId).toBe("pal-1");
    expect(s.cards["pal-1"]?.hostedCardIds).toEqual(["bot-1"]);
    expect(s.checkpoints).toHaveLength(0);
  });

  it("Mumbad City Grid's swap of the passed ice goes through the one swap (CR 8.8.3)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "a" });
    putCard(s, "enigma", "server:hq:ice", { id: "b" });
    const before = snapshot(s);
    evalEffect(
      { state: s, sourceId: "a" },
      fx.do({ kind: "swap_cards", cardId: "a", otherCardId: "b" }),
    );
    coversKind("swap_cards");
    expectStateDelta(before, s, {
      "servers.hq.ice": { from: ["a", "b"], to: ["b", "a"] },
    });
  });
});

describe("a swap moves a card only into a location it may occupy (CR 8.8.2)", () => {
  it("refuses ice into a root, an agenda into HQ's root, an asset beside an agenda, and a card swapped with itself, and changes nothing", () => {
    const s = board();
    const remote = newRemote(s, "pad-campaign", "pad-1");
    putCard(s, "hostile-takeover", "corp:hq", { id: "ht-1" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-1" });
    putCard(s, "manhunt", "corp:hq", { id: "op-1" });
    expect(canSwapCards(s, "iw-1", "pad-1")).toBe(false);
    expect(canSwapCards(s, "iw-1", "iw-1")).toBe(false);
    expect(canSwapCards(s, "iw-1", "ht-1")).toBe(false);
    expect(canSwapCards(s, "pad-1", "ht-1")).toBe(true);
    expect(canSwapCards(s, "pad-1", "op-1")).toBe(false);
    const before = snapshot(s);
    expect(swapCards(s, "iw-1", "pad-1")).toEqual({ swapped: false });
    expect(s.servers[remote]?.root).toEqual(before.servers[remote]?.root);
    expect(s.log.at(-1)).toContain(CR.swapOnlyToValidLocation.number);
  });

  it("an upgrade may take a central root's place, an agenda may not; a score area takes only an agenda (CR 8.8.2, 8.5.2b)", () => {
    const s = board();
    putCard(s, "manta-grid", "server:hq:root", { id: "up-1" });
    putCard(s, "corporate-troubleshooter", "corp:hq", { id: "up-2" });
    putCard(s, "hostile-takeover", "corp:hq", { id: "ht-1" });
    putCard(s, "priority-requisition", "corp:score", { id: "pr-1" });
    putCard(s, "hedge-fund", "corp:archives", { id: "hf-1" });
    expect(canSwapCards(s, "up-1", "up-2")).toBe(true);
    expect(canSwapCards(s, "up-1", "ht-1")).toBe(false);
    expect(canSwapCards(s, "pr-1", "hf-1")).toBe(false);
    expect(canSwapCards(s, "pr-1", "ht-1")).toBe(true);
  });
});

describe("two cards swapped between other zones (CR 8.8.4, 8.8.4c)", () => {
  it("Exchange of Information: the agendas keep their hosted counters (CR 8.8.4c)", () => {
    const s = board();
    putCard(s, "exchange-of-information", "corp:play-area", { id: "eoi-1" });
    putCard(s, "project-yagi-uda", "corp:score", { id: "yagi-1" });
    putCard(s, "hostile-takeover", "runner:score", { id: "ht-1" });
    s.cards["yagi-1"]!.agendaCounters = 2;
    const before = snapshot(s);
    evalEffect(
      { state: s, sourceId: "eoi-1" },
      fx.do({ kind: "swap_scored_agendas" }),
    );
    coversKind("swap_scored_agendas");
    expectStateDelta(before, s, {
      "cards.yagi-1.zone": { from: "corp:score", to: "runner:score" },
      "cards.ht-1.zone": { from: "runner:score", to: "corp:score" },
    });
    expect(s.cards["yagi-1"]?.agendaCounters).toBe(2);
    expect(s.log.join("\n")).toContain(CR.swapScoreAreas.number);
  });

  it("a card in HQ and a faceup card in Archives trade zones: HQ takes it facedown, Archives takes the HQ card facedown (CR 8.8.4a)", () => {
    const s = board();
    putCard(s, "hedge-fund", "corp:hq", { id: "hf-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "iw-1" });
    s.cards["iw-1"]!.faceup = true;
    const before = snapshot(s);
    expect(swapCards(s, "hf-1", "iw-1")).toEqual({
      swapped: true,
      choiceOpened: false,
    });
    expectStateDelta(before, s, {
      "cards.hf-1.zone": { from: "corp:hq", to: "corp:archives" },
      "cards.iw-1.zone": { from: "corp:archives", to: "corp:hq" },
      "cards.iw-1.faceup": { from: true, to: false },
    });
    expect(s.cards["hf-1"]?.faceup).toBe(false);
    expect(s.log.join("\n")).not.toContain("Hedge Fund");
  });

  it("Raman Rai: the Corp loses a click, reveals both cards and swaps the drawn card with the Archives card (CR 8.8.4, 8.8.4a)", () => {
    const s = board();
    putCard(s, "raman-rai", "server:hq:root", { id: "raman-1" });
    rez(s, "raman-1");
    putCard(s, "hedge-fund", "corp:hq", { id: "drawn-1" });
    putCard(s, "beanstalk-royalties", "corp:archives", { id: "arch-1" });
    s.corp.clicks = 2;
    const before = snapshot(s);
    evalEffect(
      { state: s, sourceId: "raman-1" },
      fx.do({
        kind: "swap_drawn_card",
        drawnId: "drawn-1",
        archivesId: "arch-1",
      }),
    );
    coversKind("swap_drawn_card");
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      "cards.drawn-1.zone": { from: "corp:hq", to: "corp:archives" },
      "cards.arch-1.zone": { from: "corp:archives", to: "corp:hq" },
      "turn.siRamanRaiUsedThisTurn": { to: true },
    });
    // Revealed as it moved, so it enters Archives faceup (CR 8.8.4a).
    expect(s.cards["drawn-1"]?.faceup).toBe(true);
    expect(s.cards["arch-1"]?.faceup).toBe(false);
  });

  it("Allele Repression swaps once per advancement token, one HQ card for one Archives card each time (CR 8.8.4, 1.2.1)", () => {
    const s = board();
    putCard(s, "allele-repression", "server:hq:root", { id: "ar-1" });
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-1" });
    putCard(s, "beanstalk-royalties", "corp:hq", { id: "hq-2" });
    putCard(s, "ice-wall", "corp:archives", { id: "arch-1" });
    putCard(s, "enigma", "corp:archives", { id: "arch-2" });
    evalEffect(
      { state: s, sourceId: "ar-1" },
      fx.do({ kind: "swap_hq_card_with_archives_card", remaining: 2 }),
    );
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    const before = snapshot(s);
    let t = choose(s, "allele:hq-1:arch-1");
    // The second swap follows: no option stops it early (CR 1.2.1).
    expect(optionIds(t)).not.toContain("stop");
    t = choose(t, "allele:hq-2:arch-2");
    coversKind("swap_hq_card_with_archives_card");
    expectStateDelta(before, t, {
      "cards.hq-1.zone": { from: "corp:hq", to: "corp:archives" },
      "cards.hq-2.zone": { from: "corp:hq", to: "corp:archives" },
      "cards.arch-1.zone": { from: "corp:archives", to: "corp:hq" },
      "cards.arch-2.zone": { from: "corp:archives", to: "corp:hq" },
    });
    expect(t.pendingChoice).toBeNull();
  });

  it("Nihongai Grid: the R&D card and the HQ card each take the other's place, R&D keeping its order (CR 8.8.4)", () => {
    const s = board();
    putCard(s, "enigma", "corp:rd", { id: "rd-2", index: 0 });
    putCard(s, "ice-wall", "corp:rd", { id: "rd-1", index: 0 });
    putCard(s, "hedge-fund", "corp:rd", { id: "rd-0", index: 0 });
    putCard(s, "hostile-takeover", "corp:hq", { id: "hq-1" });
    const before = snapshot(s);
    swapCards(s, "rd-1", "hq-1");
    expectStateDelta(before, s, {
      // The second card from the top of R&D (CR 4.1.7a).
      "corp.deck.1": { from: "rd-1", to: "hq-1" },
      "corp.hand": { from: ["hq-1"], to: ["rd-1"] },
    });
  });
});
