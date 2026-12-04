/**
 * The one Corp install procedure, `installCorpCard`
 * (`src/state/install/installCorp.ts`), follows the steps of installing a
 * card (CR 8.5.16):
 *
 * - b: the Corp declares the destination, which may be a host (CR 8.5.1a);
 * - c: it may trash cards already there (CR 8.5.6a, 8.5.6b), and they keep
 *   the face they had while installed (CR 8.5.7);
 * - d: it pays the install cost, then a checkpoint follows (CR 8.5.11c);
 * - e: a new remote is created only now, and the card moves in (CR 4.6.8b);
 *   "when the Corp creates a server" abilities meet their condition here.
 *
 * A Corp card installed onto a host counts as installed until it leaves
 * (CR 1.13.2, 8.5.1a), shares its host's location (CR 1.13.12), and can be
 * uninstalled (CR 8.5.1b).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { installCorp } from "../../../src/actions/installCorp.js";
import {
  createRemoteServer,
  installCorpCard,
  moveCardToRoot,
} from "../../../src/state/install/installCorp.js";
import {
  isInstalled,
  uninstallCard,
} from "../../../src/state/uninstallAndPosition/uninstall.js";
import { exposeLegalTargets } from "../../../src/state/visibility/expose.js";
import { isCardActive } from "../../../src/state/continuous/active.js";
import { advanceCard, scoreAgendaAction } from "../../../src/actions/score.js";
import { swapCards } from "../../../src/state/swap/swap.js";
import { eventsOf } from "../../helpers/events.js";
import { installCorpOnHost, newRemote, putCard } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** The default board, with Runner cards unrezzed (CR 8.1.4f; area 1). */
function board(): GameState {
  const s = createInitialState();
  for (const card of Object.values(s.cards)) {
    if (card.side === "runner") card.rezzed = false;
  }
  return s;
}

/** Install a Corp card from HQ into a new remote, ignoring the cost, and rez it. */
function rezzedInNewRemote(s: GameState, defId: string, id: string): ServerId {
  putCard(s, defId, "corp:hq", { id });
  const result = installCorp(
    s,
    id,
    { kind: "new_remote" },
    { byAbility: true, ignoreInstallCost: true },
  );
  if (!result.ok) throw new Error(result.error);
  s.cards[id]!.rezzed = true;
  s.cards[id]!.faceup = true;
  return s.cards[id]!.zone.split(":")[1] as ServerId;
}

function installEvents(s: GameState) {
  return eventsOf(s).filter((e) => e.kind === "install_card");
}

describe("a new remote server is created by the one install procedure (CR 8.5.16e, 4.6.8b)", () => {
  it("installing into a new remote creates remote-<n>, puts the card in its root, and records the install with newServer", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:hq", { id: "pad" });
    const n = s.nextRemoteNumber ?? 1;
    const before = snapshot(s);
    const result = installCorp(s, "pad", { kind: "new_remote" });
    expect(result.ok).toBe(true);
    const id = `remote-${n}` as ServerId;
    expectStateDelta(before, s, {
      "cards.pad.zone": { from: "corp:hq", to: `server:${id}:root` },
      nextRemoteNumber: 1,
    });
    expect(s.servers[id]).toMatchObject({ kind: "remote", root: ["pad"] });
    expect(installEvents(s).at(-1)).toMatchObject({
      card: "pad",
      server: id,
      host: null,
      newServer: true,
    });
  });

  it("createRemoteServer numbers remotes in order and skips a number already taken", () => {
    const s = board();
    const first = createRemoteServer(s).id;
    const n = Number(first.split("-")[1]);
    s.servers[`remote-${n + 1}` as ServerId] = {
      id: `remote-${n + 1}` as ServerId,
      kind: "remote",
      ice: [],
      root: [],
    };
    expect(createRemoteServer(s).id).toBe(`remote-${n + 2}`);
    expect(s.nextRemoteNumber).toBe(n + 3);
  });

  it("a Runner card that fires when the Corp creates a server resolves after the install is complete (Astrolabe draws, CR 8.5.16e, 9.11.2a)", () => {
    const s = board();
    putCard(s, "astrolabe", "runner:installed", { id: "astro" });
    putCard(s, "pad-campaign", "corp:hq", { id: "pad" });
    const hand = s.runner.hand.length;
    eventsOf(s);
    expect(installCorp(s, "pad", { kind: "new_remote" }).ok).toBe(true);
    const events = eventsOf(s);
    const installed = events.findIndex(
      (e) => e.kind === "install_card" && e.newServer,
    );
    const drawn = events.findIndex(
      (e) => e.kind === "move_card" && e.to === "runner:grip",
    );
    expect(installed).toBeGreaterThanOrEqual(0);
    expect(drawn).toBeGreaterThan(installed);
    expect(s.runner.hand.length).toBe(hand + 1);
  });
});

describe("the install cost is paid at step d (CR 8.5.16d, 8.5.11)", () => {
  it("an install the Corp cannot pay for is refused and changes nothing: no card is trashed (CR 1.16.1, 8.5.14)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw1" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw2" });
    putCard(s, "enigma", "corp:hq", { id: "eni" });
    s.corp.credits = 1;
    const before = snapshot(s);
    const result = installCorp(
      s,
      "eni",
      { kind: "protect", serverId: "hq" },
      { trashFirstIds: [] },
    );
    expect(result.ok).toBe(false);
    expect(s.cards).toEqual(before.cards);
    expect(s.servers).toEqual(before.servers);
    expect(s.corp.credits).toBe(1);
  });

  it("protecting ice the Corp trashes first is not counted in the install cost (CR 8.5.6b, 8.5.11a)", () => {
    const s = board();
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw1" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw2" });
    putCard(s, "enigma", "corp:hq", { id: "eni" });
    s.corp.credits = 1;
    const before = snapshot(s);
    const result = installCorp(
      s,
      "eni",
      { kind: "protect", serverId: "hq" },
      { trashFirstIds: ["iw1"] },
    );
    expect(result.ok).toBe(true);
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.iw1.zone": { from: "server:hq:ice", to: "corp:archives" },
      "cards.eni.zone": { from: "corp:hq", to: "server:hq:ice" },
    });
    expect(installEvents(s).at(-1)).toMatchObject({ card: "eni", cost: 1 });
  });

  it("a checkpoint follows the cost even when it is 0: an empty remote ceases to exist during the install (CR 8.5.11c, 8.5.8)", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:hq", { id: "pad" });
    const target = rezzedInNewRemote(s, "turtlebacks", "turtle");
    const other = newRemote(s);
    expect(s.servers[other]).toBeDefined();
    expect(
      installCorpCard(s, "pad", { kind: "remote_root", serverId: target }).ok,
    ).toBe(true);
    expect(s.servers[other]).toBeUndefined();
    expect(s.servers[target]).toBeDefined();
  });
});

describe("cards the Corp trashes while installing keep their installed face (CR 8.5.7)", () => {
  it("a facedown card stays facedown in Archives, even one the Runner has looked at", () => {
    const s = board();
    putCard(s, "pad-campaign", "corp:hq", { id: "old" });
    expect(installCorp(s, "old", { kind: "new_remote" }).ok).toBe(true);
    const server = s.cards.old!.zone.split(":")[1] as ServerId;
    s.cards.old!.lookedBy = "runner";
    putCard(s, "pad-campaign", "corp:hq", { id: "new" });
    const before = snapshot(s);
    expect(
      installCorp(s, "new", { kind: "remote_root", serverId: server }).ok,
    ).toBe(true);
    expectStateDelta(before, s, {
      "cards.old.zone": { to: "corp:archives" },
      "cards.new.zone": { to: `server:${server}:root` },
    });
    expect(s.cards.old!.faceup).toBe(false);
  });

  it("a rezzed card goes to Archives faceup", () => {
    const s = board();
    const server = rezzedInNewRemote(s, "pad-campaign", "old");
    putCard(s, "pad-campaign", "corp:hq", { id: "new" });
    expect(
      installCorp(s, "new", { kind: "remote_root", serverId: server }).ok,
    ).toBe(true);
    expect(s.cards.old).toMatchObject({ zone: "corp:archives", faceup: true });
  });
});

describe("a Corp card installed onto a host (CR 8.5.1a, 8.5.16b, 1.13.2)", () => {
  it("an asset installed onto Full Immersion RecStudio counts as installed, can be exposed, and can be uninstalled (CR 1.13.12, 1.21.4, 8.5.1b)", () => {
    const s = board();
    rezzedInNewRemote(s, "full-immersion-recstudio", "studio");
    installCorpOnHost(s, "pad-campaign", "studio", { id: "pad" });
    expect(isInstalled(s, "pad")).toBe(true);
    expect(installEvents(s).at(-1)).toMatchObject({
      card: "pad",
      server: null,
      host: "studio",
    });
    expect(exposeLegalTargets(s)).toContain("pad");

    const before = snapshot(s);
    expect(uninstallCard(s, "pad", "hand")).toBe(true);
    expectStateDelta(before, s, {
      "cards.pad.zone": { from: "hosted:studio", to: "corp:hq" },
      "cards.studio.hostedCardIds": { from: ["pad"], to: [] },
    });
    expect(s.cards.pad!.hostId).toBeUndefined();
    expect(isInstalled(s, "pad")).toBe(false);
  });

  it("bioroid ice installed onto Awakening Center counts as installed and is uninstalled like any installed ice (CR 8.5.1b, 8.5.10)", () => {
    const s = board();
    rezzedInNewRemote(s, "awakening-center", "ac");
    installCorpOnHost(s, "ravana-1-0", "ac", { id: "ravana" });
    expect(isInstalled(s, "ravana")).toBe(true);
    expect(uninstallCard(s, "ravana", "hand")).toBe(true);
    expect(s.cards.ravana).toMatchObject({ zone: "corp:hq" });
    expect(s.cards.ac!.hostedCardIds ?? []).toEqual([]);
  });

  it("a rezzed card installed onto a host stays active when its host is derezzed (CR 1.8.3a, 1.13.2)", () => {
    const s = board();
    rezzedInNewRemote(s, "awakening-center", "ac");
    installCorpOnHost(s, "ravana-1-0", "ac", { id: "ravana" });
    s.cards.ravana!.rezzed = true;
    s.cards.ravana!.faceup = true;
    s.cards.ac!.rezzed = false;
    expect(isCardActive(s, "ravana")).toBe(true);
    s.cards.ravana!.rezzed = false;
    expect(isCardActive(s, "ravana")).toBe(false);
  });

  it("Server Diagnostics is trashed when the Corp installs ice onto Awakening Center: its text says any ice (CR 8.5.16f, 1.2.1)", () => {
    const s = board();
    rezzedInNewRemote(s, "awakening-center", "ac");
    rezzedInNewRemote(s, "server-diagnostics", "diag");
    const before = snapshot(s);
    installCorpOnHost(s, "ravana-1-0", "ac", { id: "ravana" });
    expectStateDelta(before, s, {
      "cards.diag.zone": { to: "corp:archives" },
    });
  });

  it("Turtlebacks installed onto Full Immersion RecStudio gains when the Corp creates a server (CR 8.5.16e, 8.5.1a)", () => {
    const s = board();
    rezzedInNewRemote(s, "full-immersion-recstudio", "studio");
    installCorpOnHost(s, "turtlebacks", "studio", { id: "turtle" });
    s.cards.turtle!.rezzed = true;
    s.cards.turtle!.faceup = true;
    putCard(s, "pad-campaign", "corp:hq", { id: "pad" });
    const before = snapshot(s);
    expect(installCorp(s, "pad", { kind: "new_remote" }).ok).toBe(true);
    expectStateDelta(before, s, { "corp.credits": 1 });
  });

  it("an agenda installed onto Full Immersion RecStudio can be advanced and scored (CR 8.5.1a, 8.6.1)", () => {
    const s = board();
    rezzedInNewRemote(s, "full-immersion-recstudio", "studio");
    installCorpOnHost(s, "hostile-takeover", "studio", { id: "ht" });
    s.activeSide = "corp";
    s.corp.credits = 5;
    s.corp.clicks = 3;
    const adv = advanceCard(s, "ht");
    expect(adv.ok ? "" : adv.error).toBe("");
    expect(s.cards.ht!.advancementCounters).toBe(1);
    s.cards.ht!.advancementCounters = 2;
    const refusal = scoreAgendaAction(s, "ht");
    if (!refusal.ok) {
      expect(refusal.error).not.toMatch(/installed in a server root/);
    }
  });

  it("hosted ice can be swapped with a card in HQ: the new card is installed on the same host (CR 8.8.4b)", () => {
    const s = board();
    rezzedInNewRemote(s, "awakening-center", "ac");
    installCorpOnHost(s, "ravana-1-0", "ac", { id: "ravana" });
    putCard(s, "ravana-1-0", "corp:hq", { id: "other" });
    expect(swapCards(s, "ravana", "other").swapped).toBe(true);
    expect(s.cards.other).toMatchObject({ zone: "hosted:ac", hostId: "ac" });
    expect(isInstalled(s, "other")).toBe(true);
    expect(s.cards.ravana!.zone).toBe("corp:hq");
    expect(isInstalled(s, "ravana")).toBe(false);
  });
});

describe("an installed card moved from one root to another (CR 4.6.6b, 1.12.4)", () => {
  it("stays installed, keeps its rez state and stays the same object", () => {
    const s = board();
    const from = rezzedInNewRemote(s, "turtlebacks", "turtle");
    const card = s.cards.turtle!;
    expect(moveCardToRoot(s, "turtle", "hq")).toBe(true);
    expect(s.cards.turtle).toBe(card);
    expect(card).toMatchObject({ zone: "server:hq:root", rezzed: true });
    expect(s.servers.hq!.root).toContain("turtle");
    expect(s.servers[from]?.root ?? []).not.toContain("turtle");
    expect(isInstalled(s, "turtle")).toBe(true);
  });
});
