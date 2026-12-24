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
import { eventsOf } from "../../helpers/events.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The demo state, with its Runner cards not marked rezzed (CR 8.1.4f). */
function board(): GameState {
  const s = createInitialState();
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

/** Nothing but the text log differs. */
function expectNothingChanged(before: GameState, after: GameState) {
  expect({ ...after, log: [] }).toEqual({ ...before, log: [] });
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
    let t = startRunAt(playToRunnerAction(s), "hq", "encounter_ice", 0, {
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
    // Not ice, so it may not take her place (CR 8.8.2).
    putCard(s, "hedge-fund", "corp:hq", { id: "hf-1" });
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
    // The Runner is asked even for one deva, so the Corp cannot count the
    // grip's devas by whether they are asked (CR 10.2.2a).
    expect(optionIds(s)).toEqual(["swap:va-1"]);
    const t = choose(s, "swap:va-1");
    expectStateDelta(before, t, {
      "cards.ag-1.zone": { from: "runner:installed", to: "runner:grip" },
      "cards.ag-1.virusCounters": { from: 1, to: undefined },
      "cards.va-1.zone": { from: "runner:grip", to: "runner:installed" },
    });
    expect(t.runner.installed).toContain("va-1");
    expect(t.runner.hand).toContain("ag-1");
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
    eventsOf(s);
    const result = swapCards(s, "pal-1", "iw-1");
    expect(result).toEqual({ swapped: true, choiceOpened: false });
    expectStateDelta(before, s, {
      "cards.bot-1.zone": { from: "runner:installed", to: "runner:heap" },
      "cards.pal-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "servers.hq.ice": { from: ["pal-1"], to: ["iw-1"] },
    });
    // Palisade is uninstalled into HQ and Ice Wall installed in its place
    // (CR 8.8.4b); the checkpoint then trashes Botulus (CR 10.3.1g).
    expect(eventsOf(s)).toEqual(
      expect.arrayContaining([
        { kind: "swap_cards", cards: ["pal-1", "iw-1"] },
        { kind: "uninstall_card", card: "pal-1", to: "hand" },
        {
          kind: "move_card",
          card: "iw-1",
          from: "corp:hq",
          to: "server:hq:ice",
        },
        { kind: "trash_card", card: "bot-1", by: null, cause: "checkpoint" },
      ]),
    );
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
    expect(s.cards["pal-1"]?.zone).toBe("corp:archives");
    expect(s.cards["en-1"]?.zone).toBe("corp:archives");
    // The Runner sees Palisade in Archives, not Enigma (CR 4.4.6b).
    const archives = engineIdView(s, "runner").opponent.discardPileFaceup;
    expect(archives).toContain("pal-1");
    expect(archives).not.toContain("en-1");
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

  it("Midori swaps the approached ice only with ice that is in HQ: with any other card nothing happens, and her one use this run is not spent (CR 1.2.1, 8.8.2, 9.6.9d)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-1" });
    const t = startRunAt(playToRunnerAction(s), "hq", "approach_ice", 0);
    putCard(t, "midori", "server:hq:root", { id: "midori-1" });
    rez(t, "midori-1");
    putCard(t, "enigma", "corp:hq", { id: "in-hq" });
    putCard(t, "tollbooth", "corp:archives", { id: "in-archives" });
    putCard(t, "hedge-fund", "corp:hq", { id: "not-ice" });
    const swapWith = (replacementIceId: string) =>
      evalEffect(
        { state: t, sourceId: "midori-1" },
        fx.do({ kind: "swap_approached_ice_with_hq", replacementIceId }),
      );
    const fired = t.run!.approachIceTriggersFiredIds ?? [];
    for (const id of ["in-archives", "not-ice"]) {
      const before = snapshot(t);
      expect(swapWith(id), id).toMatchObject({ ok: true });
      expectNothingChanged(before, t);
      expect(t.run!.approachIceTriggersFiredIds ?? [], id).toEqual(fired);
    }
    // Control: ice in HQ takes the place, and the use is spent.
    expect(swapWith("in-hq")).toMatchObject({ ok: true });
    expect(t.servers.hq.ice).toEqual(["in-hq"]);
    expect(t.run!.approachIceTriggersFiredIds).toContain("midori-1");
  });

  it("with no ice approached, ice in HQ takes no place", () => {
    const s = board();
    putCard(s, "enigma", "corp:hq", { id: "in-hq" });
    const before = snapshot(s);
    expect(
      evalEffect(
        { state: s, sourceId: s.corp.identityId },
        fx.do({
          kind: "swap_approached_ice_with_hq",
          replacementIceId: "in-hq",
        }),
      ),
    ).toMatchObject({ ok: true });
    expectNothingChanged(before, s);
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
      for (const id of ["x", "y", "z", "w"]) {
        putCard(s, "ice-wall", "server:hq:ice", { id });
      }
      const before = snapshot(s);
      swapCards(s, a, b);
      expectStateDelta(before, s, {
        "servers.hq.ice": {
          from: ["x", "y", "z", "w"],
          to: ["z", "y", "x", "w"],
        },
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
    eventsOf(s);
    expect(swapCards(s, "iw-1", "pad-1")).toEqual({ swapped: false });
    expect(s.servers[remote]?.root).toEqual(before.servers[remote]?.root);
    // Nothing happened.
    expect(eventsOf(s)).toEqual([]);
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
    const swaps = eventsOf(s).filter((e) => e.kind === "swap_cards");
    expect(swaps.map((e) => [...e.cards].sort())).toEqual([["ht-1", "yagi-1"]]);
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
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).not.toContain(
      "hf-1",
    );
  });

  it("Raman Rai: the Corp loses a click, reveals both cards and swaps the drawn card with the Archives card (CR 8.8.4, 8.8.4a)", () => {
    const s = board();
    newRemote(s, "raman-rai", "raman-1");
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

  it("Raman Rai with an Archives card that has left Archives: no click is lost and nothing is revealed or swapped (CR 8.8.2)", () => {
    const s = board();
    newRemote(s, "raman-rai", "raman-1");
    rez(s, "raman-1");
    putCard(s, "hedge-fund", "corp:hq", { id: "drawn-1" });
    putCard(s, "beanstalk-royalties", "corp:hq", { id: "left-1" });
    s.corp.clicks = 2;
    const before = snapshot(s);
    expect(
      evalEffect(
        { state: s, sourceId: "raman-1" },
        fx.do({
          kind: "swap_drawn_card",
          drawnId: "drawn-1",
          archivesId: "left-1",
        }),
      ),
    ).toMatchObject({ ok: true });
    expectNothingChanged(before, s);
    expect(s.turn.siRamanRaiUsedThisTurn ?? false).toBe(false);
  });

  it("Allele Repression swaps once per advancement token, one HQ card for one Archives card each time (CR 8.8.4, 1.2.1)", () => {
    const s = board();
    newRemote(s, "allele-repression", "ar-1");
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

describe("swapCards, each rule it follows (CR 8.8.2, 8.8.4a–d, 6.2.7)", () => {
  it("a rig takes only Runner programs, hardware and resources; HQ only Corp cards; the grip only Runner cards; a score area only agendas (CR 8.8.2)", () => {
    const s = board();
    putCard(s, "aghora", "runner:installed", { id: "ag-1" });
    putCard(s, "sure-gamble", "runner:grip", { id: "sg-1" });
    putCard(s, "vamadeva", "runner:grip", { id: "va-1" });
    putCard(s, "hedge-fund", "corp:hq", { id: "hf-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "iw-1" });
    putCard(s, "hostile-takeover", "corp:score", { id: "ht-1" });
    putCard(s, "beanstalk-royalties", "corp:hq", { id: "br-1" });
    expect(canSwapCards(s, "ag-1", "sg-1")).toBe(false);
    expect(canSwapCards(s, "ag-1", "va-1")).toBe(true);
    expect(canSwapCards(s, "hf-1", "va-1")).toBe(false);
    expect(canSwapCards(s, "sg-1", "iw-1")).toBe(false);
    expect(canSwapCards(s, "ht-1", "br-1")).toBe(false);
    // Two HQ cards trade places in HQ; nothing else changes.
    const before = snapshot(s);
    expect(swapCards(s, "hf-1", "br-1").swapped).toBe(true);
    expectStateDelta(before, s, {
      "corp.hand": { from: ["hf-1", "br-1"], to: ["br-1", "hf-1"] },
    });
    expect(s.cards["hf-1"]?.zone).toBe("corp:hq");
  });

  it("a root keeps a card's server limit, the remote-only rule, one region, and one agenda or asset (CR 8.8.2, 8.5.12, 3.6.5, 8.5.2c)", () => {
    const s = board();
    putCard(s, "manta-grid", "server:hq:root", { id: "manta-1" });
    putCard(s, "crisium-grid", "server:rd:root", { id: "cris-1" });
    putCard(s, "bamboo-dome", "corp:hq", { id: "dome-1" });
    putCard(s, "bio-vault", "corp:hq", { id: "vault-1" });
    putCard(s, "breaker-bay-grid", "corp:hq", { id: "bay-1" });
    // Bamboo Dome is limited to R&D; Bio Vault to remotes.
    expect(canSwapCards(s, "manta-1", "dome-1")).toBe(false);
    expect(canSwapCards(s, "manta-1", "vault-1")).toBe(false);
    // A region may replace the only region, not sit beside one.
    expect(canSwapCards(s, "cris-1", "bay-1")).toBe(true);
    expect(canSwapCards(s, "manta-1", "bay-1")).toBe(true);
    putCard(s, "cayambe-grid", "server:hq:root", { id: "cay-1" });
    expect(canSwapCards(s, "manta-1", "bay-1")).toBe(false);
    const remote = newRemote(s, "pad-campaign", "pad-1");
    putCard(s, "sundew", "corp:hq", { id: "sun-1" });
    putCard(s, "hostile-takeover", "corp:hq", { id: "ht-1" });
    expect(canSwapCards(s, "pad-1", "ht-1")).toBe(true);
    putCard(s, "manta-grid", `server:${remote}:root`, { id: "manta-2" });
    // Sundew may take the upgrade's place only if no other asset is there.
    expect(canSwapCards(s, "manta-2", "sun-1")).toBe(false);
  });

  it("an installed card cannot be swapped with a set-aside card (CR 8.8.2)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-1" });
    putCard(s, "enigma", "corp:set-aside", { id: "en-1" });
    expect(canSwapCards(s, "iw-1", "en-1")).toBe(false);
    newRemote(s, "awakening-center", "ac-1");
    rez(s, "ac-1");
    putCard(s, "ansel-1-0", "corp:hq", { id: "ansel-1" });
    installCorp(
      s,
      "ansel-1",
      { kind: "host_upgrade", hostId: "ac-1" },
      { byAbility: true, ignoreInstallCost: true },
    );
    putCard(s, "bran-1-0", "corp:hq", { id: "brn-hq" });
    expect(swapLocationOf(s, "ansel-1")?.installed).toBe(true);
    // Ice that is hosted but not installed is not installed ice.
    putCard(s, "ice-wall", "server:rd:ice", { id: "host-ice" });
    hostCard(s, "sure-gamble", "host-ice", { id: "hosted-sg" });
    expect(swapLocationOf(s, "hosted-sg")?.installed).toBe(false);
  });

  it("a program hosted on a card is swapped with a program from the grip, which takes the host; a hardware may not (CR 8.8.4b)", () => {
    const s = board();
    putCard(s, "dinosaurus", "runner:installed", { id: "dino-1" });
    hostCard(s, "aghora", "dino-1", { id: "ag-1", installed: true });
    putCard(s, "vamadeva", "runner:grip", { id: "va-1" });
    putCard(s, "akamatsu-mem-chip", "runner:grip", { id: "mem-1" });
    expect(canSwapCards(s, "ag-1", "mem-1")).toBe(false);
    const before = snapshot(s);
    swapCards(s, "ag-1", "va-1");
    expectStateDelta(before, s, {
      "cards.va-1.hostId": { to: "dino-1" },
      "cards.ag-1.hostId": { from: "dino-1", to: undefined },
      "cards.dino-1.hostedCardIds": { from: ["ag-1"], to: ["va-1"] },
    });
    expect(s.cards["va-1"]?.faceup).toBe(true);
  });

  it("a card swapped in is no longer revealed, enters facedown and unrezzed, and keeps no tokens it did not have (CR 1.21.6, 8.8.4a)", () => {
    const s = board();
    putCard(s, "palisade", "server:hq:ice", { id: "pal-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "iw-1" });
    s.cards["iw-1"]!.faceup = true;
    s.cards["iw-1"]!.revealing = true;
    swapCards(s, "pal-1", "iw-1", { keepAdvancements: true });
    expect(s.cards["iw-1"]?.zone).toBe("server:hq:ice");
    expect(s.cards["iw-1"]?.faceup).toBe(false);
    expect(s.cards["iw-1"]?.rezzed).toBe(false);
    expect(s.cards["iw-1"]?.revealing).toBeUndefined();
    expect(s.cards["iw-1"]?.advancementCounters).toBeUndefined();
    // An unrezzed ice is not visible to the Runner, so Archives takes it facedown.
    expect(s.cards["pal-1"]?.zone).toBe("corp:archives");
    expect(s.cards["pal-1"]?.faceup).toBe(false);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toEqual([]);
  });

  it("an installed agenda swapped with one in the Runner's score area goes to the Runner's score area (CR 8.8.4b)", () => {
    const s = board();
    const remote = newRemote(s, "hostile-takeover", "ht-1");
    putCard(s, "priority-requisition", "runner:score", { id: "pr-1" });
    const before = snapshot(s);
    swapCards(s, "ht-1", "pr-1");
    expectStateDelta(before, s, {
      "cards.ht-1.zone": { from: `server:${remote}:root`, to: "runner:score" },
      "cards.pr-1.zone": { from: "runner:score", to: `server:${remote}:root` },
    });
    expect(s.corp.discardPile).toEqual(before.corp.discardPile);
  });

  it("nothing leaves a heap Blacklist locks, so the swap does nothing (CR 1.2.1, 8.8.2)", () => {
    const s = board();
    newRemote(s, "blacklist", "bl-1");
    rez(s, "bl-1");
    putCard(s, "aghora", "runner:installed", { id: "ag-1" });
    putCard(s, "vamadeva", "runner:heap", { id: "va-1" });
    putCard(s, "sadyojata", "runner:stack", { id: "sa-1" });
    expect(swapCards(s, "ag-1", "va-1")).toEqual({ swapped: false });
    expect(swapCards(s, "sa-1", "va-1")).toEqual({ swapped: false });
    expect(s.cards["va-1"]?.zone).toBe("runner:heap");
    expect(s.cards["ag-1"]?.zone).toBe("runner:installed");
    expect(s.cards["sa-1"]?.zone).toBe("runner:stack");
  });

  it("a card swapped with the first drawn card joins the draw's group in its place (CR 8.8.4d, 8.4.3b)", () => {
    const s = board();
    putCard(s, "hedge-fund", "corp:set-aside", { id: "drawn-1" });
    putCard(s, "enigma", "corp:set-aside", { id: "drawn-2" });
    s.cards["drawn-1"]!.setAsideGroupId = "draw";
    s.cards["drawn-2"]!.setAsideGroupId = "draw";
    s.pendingDrawSetAside = { side: "corp", cardIds: ["drawn-1", "drawn-2"] };
    putCard(s, "beanstalk-royalties", "corp:archives", { id: "arch-1" });
    s.cards["arch-1"]!.faceup = true;
    swapCards(s, "drawn-1", "arch-1");
    expect(s.pendingDrawSetAside?.cardIds).toEqual(["arch-1", "drawn-2"]);
    expect(s.cards["arch-1"]?.setAsideGroupId).toBe("draw");
    expect(s.cards["arch-1"]?.faceup).toBe(false);
    expect(s.cards["drawn-1"]?.setAsideGroupId).toBeUndefined();
    expect(s.cards["drawn-1"]?.zone).toBe("corp:archives");
    expect(s.cards["arch-1"]?.zone).toBe("corp:set-aside");
  });

  it("A Teia's install opens at the checkpoint after Tatu-Bola's swap, and Tatu-Bola's 4 credits wait for it (CR 8.8.4b.ex1)", () => {
    const s = board();
    const tatuServer = newRemote(s, "tatu-bola", "tb-1");
    rez(s, "tb-1");
    newRemote(s, "pad-campaign", "pad-1");
    setIdentity(s, "corp", "a-teia-ip-recovery");
    putCard(s, "palisade", "corp:hq", { id: "pal-1" });
    putCard(s, "sundew", "corp:hq", { id: "sun-1" });
    s.turn.firstRemoteInstallThisTurnUsed = false;
    s.corp.credits = 0;
    evalEffect(
      { state: s, sourceId: "tb-1" },
      fx.do({ kind: "swap_ice_with_hq", gainCredits: 4 }),
    );
    let t = choose(s, "swap-hq:pal-1");
    expect(t.servers[tatuServer]?.ice).toEqual(["pal-1"]);
    // A Teia's install is open; the swap's next instruction waits for it.
    expect(t.pendingChoice).not.toBeNull();
    expect(t.corp.credits).toBe(0);
    expect(t.turn.firstRemoteInstallThisTurnUsed).toBe(true);
    expect(
      t.pendingAbilities.some(
        (p) =>
          p.payload?.kind === "swap_install_trigger" && p.status === "pending",
      ),
    ).toBe(false);
    const decline = optionIds(t).find((id) => /decline/.test(id));
    t = choose(t, decline ?? optionIds(t).at(-1)!);
    expect(t.corp.credits).toBe(4);
    expect(t.pendingAbilities.every((p) => p.status !== "done")).toBe(true);
  });

  it("each swap follows its run rule: approach (6.2.7b), movement (6.2.7e), the encounter ends (6.2.7c) or follows the ice (6.2.7d)", () => {
    const base = board();
    putCard(base, "ice-wall", "server:hq:ice", { id: "outer" });
    putCard(base, "enigma", "server:hq:ice", { id: "inner" });
    putCard(base, "ice-wall", "server:rd:ice", { id: "rd-ice" });
    putCard(base, "tollbooth", "corp:hq", { id: "tb-1" });
    base.corp.credits = 20;
    const ready = playToRunnerAction(base);
    const moves = (s: GameState) =>
      eventsOf(s).filter((e) => e.kind === "move_runner");

    // Movement: the Runner stays in position (CR 6.2.7e).
    const moving = startRunAt(structuredClone(ready), "hq", "movement", 0, {
      step: "run.passIcePaw",
    });
    eventsOf(moving);
    swapCards(moving, "outer", "tb-1");
    expect(moving.run?.position).toBe(0);
    expect(iceAtRunnerPosition(moving)).toBe("tb-1");
    expect(moves(moving)).toEqual([]);

    // Approach: swapping other ice changes nothing for the Runner; swapping
    // the approached ice, they approach the new ice (CR 6.2.7b).
    const approaching = startRunAt(
      structuredClone(ready),
      "hq",
      "approach_ice",
      0,
    );
    eventsOf(approaching);
    swapCards(approaching, "inner", "tb-1");
    expect(iceAtRunnerPosition(approaching)).toBe("outer");
    swapCards(approaching, "outer", "inner");
    expect(approaching.run?.position).toBe(0);
    expect(iceAtRunnerPosition(approaching)).toBe("inner");
    expect(approaching.run?.approachedIceUninstalled).toBeFalsy();
    expect(moves(approaching)).toEqual([]);

    // Encounter, ice swapped with installed ice: the Runner goes with it
    // (CR 6.2.7d).
    const meeting = startRunAt(
      structuredClone(ready),
      "hq",
      "encounter_ice",
      0,
      {
        rez: ["outer"],
      },
    );
    eventsOf(meeting);
    swapCards(meeting, "outer", "rd-ice");
    expect(meeting.run?.attackedServerId).toBe("rd");
    expect(moves(meeting)).toEqual([
      { kind: "move_runner", server: "rd", position: 0, ice: "outer" },
    ]);

    // Encounter, ice swapped out of play: the encounter ends (CR 6.2.7c).
    const ending = startRunAt(
      structuredClone(ready),
      "hq",
      "encounter_ice",
      0,
      {
        rez: ["outer"],
      },
    );
    swapCards(ending, "outer", "tb-1");
    expect(ending.run?.encounter?.iceUninstalled).toBe(true);
  });
});

describe("swapCards, the edges of each rule (CR 8.8.2, 8.8.4b–d, 6.2.7)", () => {
  it("a root with an agenda takes no asset; two cards in one root trade places whatever they are; a remote takes a remote-only upgrade (CR 8.8.2, 8.5.2c)", () => {
    const s = board();
    const remote = newRemote(s, "hostile-takeover", "ht-1");
    putCard(s, "manta-grid", `server:${remote}:root`, { id: "manta-1" });
    putCard(s, "sundew", "corp:hq", { id: "sun-1" });
    putCard(s, "bio-vault", "corp:hq", { id: "vault-1" });
    expect(canSwapCards(s, "manta-1", "sun-1")).toBe(false);
    expect(canSwapCards(s, "manta-1", "vault-1")).toBe(true);
    expect(canSwapCards(s, "ht-1", "manta-1")).toBe(true);
    putCard(s, "crisium-grid", "server:hq:root", { id: "cris-1" });
    putCard(s, "cayambe-grid", "server:hq:root", { id: "cay-1" });
    // Two regions already share HQ's root here; trading their places adds none.
    expect(canSwapCards(s, "cris-1", "cay-1")).toBe(true);
  });

  it("ice installed on Awakening Center takes the place of no asset and no ice but a bioroid (CR 8.8.2)", () => {
    const s = board();
    newRemote(s, "awakening-center", "ac-1");
    rez(s, "ac-1");
    putCard(s, "ansel-1-0", "corp:hq", { id: "ansel-1" });
    installCorp(
      s,
      "ansel-1",
      { kind: "host_upgrade", hostId: "ac-1" },
      { byAbility: true, ignoreInstallCost: true },
    );
    newRemote(s, "pad-campaign", "pad-1");
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-1" });
    rez(s, "iw-1");
    expect(canSwapCards(s, "ansel-1", "pad-1")).toBe(false);
    expect(canSwapCards(s, "ansel-1", "iw-1", { chooser: "corp" })).toBe(false);
    // A card hosted without being installed has no installed place to give.
    putCard(s, "ice-wall", "server:rd:ice", { id: "host-ice" });
    hostCard(s, "sure-gamble", "host-ice", { id: "hosted-sg" });
    putCard(s, "sure-gamble", "runner:grip", { id: "sg-2" });
    expect(canSwapCards(s, "sg-2", "hosted-sg")).toBe(false);
  });

  it("a program hosted on Dinosaurus and one in the rig trade places and hosts; a hardware may not take the hosted place (CR 8.8.3, 8.8.2)", () => {
    const s = board();
    putCard(s, "dinosaurus", "runner:installed", { id: "dino-1" });
    hostCard(s, "aghora", "dino-1", { id: "ag-1", installed: true });
    putCard(s, "corroder", "runner:installed", { id: "cor-1" });
    putCard(s, "akamatsu-mem-chip", "runner:installed", { id: "mem-1" });
    expect(canSwapCards(s, "ag-1", "mem-1")).toBe(false);
    const before = snapshot(s);
    expect(swapCards(s, "ag-1", "cor-1")).toEqual({
      swapped: true,
      choiceOpened: false,
    });
    expectStateDelta(before, s, {
      "cards.cor-1.hostId": { to: "dino-1" },
      "cards.ag-1.hostId": { from: "dino-1", to: undefined },
    });
    expect(s.cards["cor-1"]?.zone).toBe("runner:installed");
    expect(s.cards["ag-1"]?.zone).toBe("runner:installed");
  });

  it("a deva swapped in onto a host stays in the rig, installed on it (CR 8.8.4b)", () => {
    const s = board();
    putCard(s, "dinosaurus", "runner:installed", { id: "dino-1" });
    hostCard(s, "aghora", "dino-1", { id: "ag-1", installed: true });
    putCard(s, "vamadeva", "runner:grip", { id: "va-1" });
    swapCards(s, "ag-1", "va-1");
    expect(s.cards["va-1"]?.zone).toBe("runner:installed");
    expect(s.runner.installed).toContain("va-1");
    expect(s.cards["va-1"]?.hostId).toBe("dino-1");
  });

  it("an installed agenda swapped with one in the Corp's score area goes to the Corp's (CR 8.8.4b)", () => {
    const s = board();
    const remote = newRemote(s, "hostile-takeover", "ht-1");
    putCard(s, "priority-requisition", "corp:score", { id: "pr-1" });
    swapCards(s, "ht-1", "pr-1");
    expect(s.cards["ht-1"]?.zone).toBe("corp:score");
    expect(s.cards["pr-1"]?.zone).toBe(`server:${remote}:root`);
  });

  it("a scored agenda and an agenda in HQ trade zones: HQ takes it facedown, the score area faceup (CR 8.8.4, 8.8.4a)", () => {
    const s = board();
    putCard(s, "priority-requisition", "corp:score", { id: "pr-1" });
    s.cards["pr-1"]!.faceup = true;
    putCard(s, "hostile-takeover", "corp:hq", { id: "ht-1" });
    expect(swapCards(s, "pr-1", "ht-1")).toEqual({
      swapped: true,
      choiceOpened: false,
    });
    expect(s.cards["pr-1"]?.zone).toBe("corp:hq");
    expect(s.cards["pr-1"]?.faceup).toBe(false);
    expect(s.cards["ht-1"]?.zone).toBe("corp:score");
    expect(s.cards["ht-1"]?.faceup).toBe(true);
  });

  it("without Blacklist a heap card may be swapped, and with it cards outside the heap still may (CR 8.8.2)", () => {
    const s = board();
    putCard(s, "aghora", "runner:installed", { id: "ag-1" });
    putCard(s, "vamadeva", "runner:heap", { id: "va-1" });
    putCard(s, "sadyojata", "runner:stack", { id: "sa-1" });
    putCard(s, "corroder", "runner:grip", { id: "cor-1" });
    expect(swapCards(s, "sa-1", "va-1").swapped).toBe(true);
    newRemote(s, "blacklist", "bl-1");
    rez(s, "bl-1");
    expect(swapCards(s, "ag-1", "cor-1").swapped).toBe(true);
    // Vamadeva is in the stack now, Sadyojata in the heap Blacklist locks.
    expect(swapCards(s, "va-1", "ag-1").swapped).toBe(true);
  });

  it("A Teia's install after the swap may be declined: the swap's 4 credits follow and the swap trigger is cleared (CR 8.8.4b)", () => {
    let s = board();
    newRemote(s, "tatu-bola", "tb-1");
    rez(s, "tb-1");
    putCard(s, "palisade", "corp:hq", { id: "pal-1" });
    setIdentity(s, "corp", "a-teia-ip-recovery");
    s.turn.firstRemoteInstallThisTurnUsed = false;
    s.corp.credits = 0;
    const r = evalEffect(
      { state: s, sourceId: "tb-1" },
      fx.do({
        kind: "swap_cards",
        cardId: "tb-1",
        otherCardId: "pal-1",
        then: fx.gainCredits("corp", 4),
      }),
    );
    expect(r.ok).toBe(true);
    // One remote: A Teia may install in a new one, "another remote server".
    expect(optionIds(s)).toContain("choose-cards-done");
    expect(s.corp.credits).toBe(0);
    s = choose(s, "choose-cards-done");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(4);
    expect(s.turn.firstRemoteInstallThisTurnUsed).toBe(true);
    expect(s.pendingAbilities.every((p) => p.status !== "done")).toBe(true);
    expect(
      s.pendingAbilities.some(
        (p) => p.payload?.kind === "swap_install_trigger",
      ),
    ).toBe(false);
  });

  it("a card swapped into a set-aside group from either side joins it, and a set-aside card outside a draw swaps plainly (CR 8.8.4d)", () => {
    const s = board();
    putCard(s, "hedge-fund", "corp:set-aside", { id: "drawn-1" });
    s.cards["drawn-1"]!.setAsideGroupId = "draw";
    s.pendingDrawSetAside = { side: "corp", cardIds: ["drawn-1"] };
    putCard(s, "beanstalk-royalties", "corp:archives", { id: "arch-1" });
    swapCards(s, "arch-1", "drawn-1");
    expect(s.pendingDrawSetAside?.cardIds).toEqual(["arch-1"]);
    expect(s.cards["arch-1"]?.setAsideGroupId).toBe("draw");
    // Only the card swapped in joins the group; Hedge Fund enters Archives
    // facedown.
    expect(s.cards["drawn-1"]?.setAsideGroupId).toBeUndefined();
    expect(s.cards["drawn-1"]?.zone).toBe("corp:archives");
    expect(s.cards["drawn-1"]?.faceup).toBe(false);
    const t = board();
    putCard(t, "hedge-fund", "corp:set-aside", { id: "aside-1" });
    putCard(t, "beanstalk-royalties", "corp:archives", { id: "arch-2" });
    expect(swapCards(t, "aside-1", "arch-2").swapped).toBe(true);
    expect(t.cards["arch-2"]?.zone).toBe("corp:set-aside");
  });

  it("a revealed Archives card swapped into HQ is no longer revealed, and the HQ card enters Archives facedown (CR 1.21.6, 8.8.4a)", () => {
    const s = board();
    putCard(s, "hedge-fund", "corp:hq", { id: "hf-1" });
    putCard(s, "ice-wall", "corp:archives", { id: "iw-1" });
    s.cards["iw-1"]!.revealing = true;
    swapCards(s, "hf-1", "iw-1");
    expect(s.cards["iw-1"]?.revealing).toBeUndefined();
    expect(s.cards["hf-1"]?.zone).toBe("corp:archives");
    expect(s.cards["hf-1"]?.faceup).toBe(false);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).not.toContain(
      "hf-1",
    );
  });

  it("the run rule follows the encountered ice whichever card is named first, and none is named for other ice (CR 6.2.7d)", () => {
    const base = board();
    putCard(base, "ice-wall", "server:hq:ice", { id: "outer" });
    putCard(base, "enigma", "server:hq:ice", { id: "inner" });
    putCard(base, "ice-wall", "server:rd:ice", { id: "rd-ice" });
    base.corp.credits = 20;
    const s = startRunAt(playToRunnerAction(base), "hq", "encounter_ice", 0, {
      rez: ["outer"],
    });
    const moves = () => eventsOf(s).filter((e) => e.kind === "move_runner");
    moves();
    swapCards(s, "inner", "rd-ice");
    // Not the encountered ice: the Runner stays where they are.
    expect(moves()).toEqual([]);
    expect(s.run?.attackedServerId).toBe("hq");
    // Enigma is on R&D now; the encountered Ice Wall goes there.
    swapCards(s, "inner", "outer");
    expect(moves()).toEqual([
      { kind: "move_runner", server: "rd", position: 0, ice: "outer" },
    ]);
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.encounter?.iceId).toBe("outer");
  });
});
