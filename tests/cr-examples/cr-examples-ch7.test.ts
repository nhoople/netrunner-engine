/**
 * Comprehensive Rules examples from chapter 7.
 * Each test plays that example's board.
 */
import { setZone } from "../helpers/setup.js";
import { moveCard } from "../../src/state/zones.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  enterStep,
  evalEffect,
  instantiateCard,
  legalActions,
} from "../../src/index.js";
import {
  beginBreachAccess,
  clearBreachAccesses,
  refreshHqHandCandidate,
  refreshRdDeckCandidate,
} from "../../src/state/access/access.js";
import {
  HQ_RANDOM_CANDIDATE,
  eligibleForRandomAccess,
} from "../../src/state/access/candidateZones.js";
import { applyRunAccessRestrictions } from "../../src/state/access/accessFilter.js";
import { engineIdView } from "../helpers/seatView.js";
import { putCard } from "../helpers/setup.js";
import { passIdle } from "../../src/demo/passIdle.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { trashCard } from "../../src/state/hostingAndTrash/trash.js";
import { hostCard } from "../../src/state/hostingAndTrash/host.js";
import { anyOrder } from "../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(state: GameState, action: Action): GameState {
  return step(state, action).state;
}

/** Apply `action`; the new state and the cards that step accessed (CR 7.2.1). */
function step(
  state: GameState,
  action: Action,
): { state: GameState; accessed: string[] } {
  const result = applyAction(state, action);
  if (!result.ok)
    throw new Error(`${result.error} ${JSON.stringify(result.cites)}`);
  const accessed = result.events.flatMap((e) =>
    e.kind === "access_card" ? [e.card] : [],
  );
  return { state: result.state, accessed };
}

function breach(
  state: GameState,
  server: ServerId,
  accessedInHq: string[] = [],
): void {
  state.run = {
    attackedServerId: server,
    phase: "success",
    breaching: true,
    position: null,
    successful: true,
    accessedCardIds: [...accessedInHq],
    accessedCardZones: accessedInHq.map((cardId) => ({
      cardId,
      zone: "corp:hq" as const,
    })),
    accessCandidates: [],
    randomAccessLimit: null,
    encounter: null,
    endedTheRun: false,
    cannotJackOut: false,
    accessingCardId: null,
    breached: true,
  };
  enterStep(state, "breach.awaitAccess");
}

describe("CR examples, chapter 7", () => {
  it("tells the Runner whether Poétrï installed a card they already accessed (CR 7.3.1a.ex1)", () => {
    const s = createInitialState();
    const scatter = instantiateCard("hedge-fund", "scatter-1", "corp:hq");
    scatter.title = "Scatter Field";
    const palisade = instantiateCard("ice-wall", "palisade-1", "corp:hq");
    palisade.title = "Palisade";
    const unknown = instantiateCard("hostile-takeover", "unknown-1", "corp:hq");
    unknown.title = "Offworld Office";
    s.cards["scatter-1"] = scatter;
    s.cards["palisade-1"] = palisade;
    s.cards["unknown-1"] = unknown;
    setZone(s, "corp:hq", ["scatter-1", "palisade-1", "unknown-1"]);
    s.corp.credits = 10;
    breach(s, "hq", ["scatter-1", "palisade-1"]);
    const known = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId: "palisade-1",
          serverId: "hq",
        },
      },
    );
    expect(known.ok).toBe(true);
    const hidden = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: {
          kind: "install_corp_card",
          cardId: "unknown-1",
          serverId: "__new_remote__",
        },
      },
    );
    expect(hidden.ok).toBe(true);
    // Both are installed facedown. The Runner's view names the card they
    // accessed, Palisade, and not the one they did not (CR 7.3.1a).
    expect(s.cards["palisade-1"]!.zone).toMatch(/^server:hq:/);
    expect(s.cards["unknown-1"]!.zone).toMatch(/^server:remote/);
    const view = engineIdView(s, "runner");
    const installed = view.servers.flatMap((server) => [
      ...server.ice,
      ...server.root,
    ]);
    expect(installed.find((c) => c.id === "palisade-1")?.title).toBe(
      "Palisade",
    );
    expect(
      installed.find((c) => c.id === "unknown-1")?.title ?? null,
    ).toBeNull();
    expect(JSON.stringify(view)).not.toContain("Offworld Office");
  });

  it("does not count an Archives Interface replacement toward Zahya's accesses (CR 7.3.6.ex1)", () => {
    let s = createInitialState();
    const face = instantiateCard(
      "archives-interface",
      "ai-1",
      "runner:installed",
    );
    const first = instantiateCard("hedge-fund", "arch-1", "corp:archives");
    first.title = "Replacement Target";
    const second = instantiateCard("hedge-fund", "arch-2", "corp:archives");
    second.title = "Real Access";
    s.cards["ai-1"] = face;
    s.cards["arch-1"] = first;
    s.cards["arch-2"] = second;
    setZone(s, "runner:installed", ["ai-1"]);
    setZone(s, "corp:archives", ["arch-1", "arch-2"]);
    expect(face.archivesAccessMayRfgInstead).toBeTruthy();
    breach(s, "archives");
    beginBreachAccess(s);
    const accessed: string[] = [];
    const go = (action: Action) => {
      const done = step(s, action);
      accessed.push(...done.accessed);
      s = done.state;
    };
    go({ type: "access_card", cardId: "arch-1" });
    expect(
      anyOrder(s.pendingChoice?.options.map((option) => option.id)),
    ).toEqual(anyOrder(["archives-rfg:arch-1", "archives-access:arch-1"]));
    go({ type: "choose_option", optionId: "archives-rfg:arch-1" });
    expect(s.run?.accessedCardIds).not.toContain("arch-1");
    expect(s.removedFromGame).toContain("arch-1");
    go({ type: "access_card", cardId: "arch-2" });
    expect(accessed).toEqual(["arch-2"]);
  });

  it("lets Immolation Script replace the first Archives ice, then blocks a later replacement after a real access (CR 7.3.6.ex2)", () => {
    let s = createInitialState();
    const ice = instantiateCard("ice-wall", "arch-ice", "corp:archives");
    const copy = instantiateCard("ice-wall", "rezzed-ice", "server:hq:ice");
    copy.rezzed = true;
    copy.faceup = true;
    const other = instantiateCard("hedge-fund", "arch-op", "corp:archives");
    s.cards["arch-ice"] = ice;
    s.cards["rezzed-ice"] = copy;
    s.cards["arch-op"] = other;
    s.servers.hq.ice = ["rezzed-ice"];
    setZone(s, "corp:archives", ["arch-ice", "arch-op"]);
    breach(s, "archives");
    s.run!.immolationScriptAccessReplace = true;
    beginBreachAccess(s);
    s = must(s, { type: "access_card", cardId: "arch-op" });
    expect(s.run?.accessedCardIds).toContain("arch-op");
    evalEffect(
      { state: s, sourceId: "rezzed-ice" },
      { op: "do", action: { kind: "cap_run_access_remaining", max: 1 } },
    );
    // Having accessed a card, the Runner may access no more this run, so
    // Archives' ice is no longer offered and no access is left to replace
    // (CR 1.2.2, 7.3.6).
    expect(legalActions(s).filter((a) => a.type === "access_card")).toEqual([]);
  });

  it("Hudson 1.0 prohibits only other cards: a second breach in the run may access the card already accessed, and no other (CR 7.4.2b)", () => {
    let s = createInitialState();
    const op = putCard(s, "hedge-fund", "corp:archives").id;
    const other = putCard(s, "hedge-fund", "corp:archives").id;
    breach(s, "archives");
    beginBreachAccess(s);
    s = must(s, { type: "access_card", cardId: op });
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      { op: "do", action: { kind: "cap_run_access_remaining", max: 1 } },
    );
    const offered = (x: GameState) =>
      legalActions(x).flatMap((a) =>
        a.type === "access_card" ? [a.cardId] : [],
      );
    // The other card ceases to be a candidate (CR 7.4.2).
    expect(offered(s)).toEqual([]);
    // A second breach of Archives during the same run.
    clearBreachAccesses(s.run!);
    beginBreachAccess(s);
    enterStep(s, "breach.awaitAccess");
    expect(offered(s)).toEqual([op]);
    expect(applyAction(s, { type: "access_card", cardId: other }).ok).toBe(
      false,
    );
    s = must(s, { type: "access_card", cardId: op });
    expect(s.cards[other]!.zone).toBe("corp:archives");
  });

  it("finishes the current breach before Raymond Flint's HQ breach begins (CR 7.3.8.ex1)", () => {
    const s = createInitialState();
    const agenda = instantiateCard("clone-retirement", "clone-1", "corp:hq");
    const flint = instantiateCard(
      "raymond-flint",
      "flint-1",
      "runner:installed",
    );
    s.cards["clone-1"] = agenda;
    s.cards["flint-1"] = flint;
    setZone(s, "runner:installed", ["flint-1"]);
    setZone(s, "corp:hq", []);
    s.corp.hand = ["clone-1", "hq-other"];
    const other = instantiateCard("hedge-fund", "hq-other", "corp:hq");
    s.cards["hq-other"] = other;
    breach(s, "hq");
    beginBreachAccess(s);
    const before = [...s.run!.accessCandidates];
    const queued = evalEffect(
      { state: s, sourceId: "flint-1" },
      { op: "do", action: { kind: "breach_hq_no_root" } },
    );
    expect(queued.ok).toBe(true);
    expect(s.run?.accessCandidates).toEqual(before);
    expect(s.run?.queuedBreachesAfterCurrent).toEqual([
      { server: "hq", cannotAccessRoot: true },
    ]);
  });

  it("leaves Ash as the only access candidate after the trace (CR 7.4.2.ex1)", () => {
    const s = createInitialState();
    const ash = instantiateCard(
      "ash-2x3zb9cy",
      "ash-1",
      "server:remote-1:root",
    );
    const other = instantiateCard(
      "pad-campaign",
      "pad-1",
      "server:remote-1:root",
    );
    ash.rezzed = true;
    ash.faceup = true;
    other.rezzed = true;
    other.faceup = true;
    s.cards["ash-1"] = ash;
    s.cards["pad-1"] = other;
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: [],
      root: ["ash-1", "pad-1"],
    };
    breach(s, "remote-1");
    s.run!.accessOnlyCardIds = ["ash-1"];
    beginBreachAccess(s);
    expect(s.run?.accessCandidates).toEqual(["ash-1"]);
    const accessed = must(s, { type: "access_card", cardId: "ash-1" });
    expect(accessed.run?.accessCandidates).toEqual([]);
  });

  it("restores the other HQ cards when Flagship is hosted on Cupellation (CR 7.4.2a.ex1)", () => {
    let s = createInitialState();
    const flagship = instantiateCard("flagship", "flag-1", "server:hq:root");
    flagship.rezzed = true;
    flagship.faceup = true;
    const docklands = instantiateCard(
      "docklands-pass",
      "dock-1",
      "runner:installed",
    );
    const seen = instantiateCard("hedge-fund", "hq-seen", "corp:hq");
    const other = instantiateCard("hedge-fund", "hq-other", "corp:hq");
    s.cards["flag-1"] = flagship;
    s.cards["dock-1"] = docklands;
    s.cards["hq-seen"] = seen;
    s.cards["hq-other"] = other;
    setZone(s, "runner:installed", ["dock-1"]);
    s.servers.hq.root = ["flag-1"];
    setZone(s, "corp:hq", ["hq-other", "hq-seen"]);
    breach(s, "hq");
    beginBreachAccess(s);
    // The cards in HQ are offered as one random choice (CR 7.3.4a).
    expect(s.run?.accessCandidates).toEqual([HQ_RANDOM_CANDIDATE, "flag-1"]);
    expect(s.run?.randomAccessLimit).toBe(2);
    // A card in HQ stops once at mid-access (CR 10.2.2b); nothing to do.
    s = passIdle(must(s, { type: "access_card", cardId: HQ_RANDOM_CANDIDATE }));
    const seenId = s.run!.accessedCardIds.at(-1)!;
    const otherId = seenId === "hq-seen" ? "hq-other" : "hq-seen";
    expect(["hq-seen", "hq-other"]).toContain(seenId);
    // Flagship's restriction applies: the other cards in HQ cease.
    refreshHqHandCandidate(s);
    expect(s.run?.accessCandidates).toEqual(["flag-1"]);
    s = passIdle(must(s, { type: "access_card", cardId: "flag-1" }));
    s.servers.hq.root = [];
    const cupellation = instantiateCard(
      "cupellation",
      "cup-1",
      "runner:installed",
    );
    s.cards["cup-1"] = cupellation;
    s.runner.installed.push("cup-1");
    hostCard(s, "flag-1", "cup-1");
    applyRunAccessRestrictions(s);
    // The breach's next step offers HQ again, without the accessed card.
    refreshHqHandCandidate(s);
    expect(s.run?.accessCandidates).toEqual([HQ_RANDOM_CANDIDATE]);
    expect(s.run?.accessCandidates).not.toContain(otherId);
    expect(eligibleForRandomAccess(s, s.corp.hand)).toEqual([otherId]);
  });

  it("keeps HQ cards out until Flagship's restriction ends, then allows two accesses (CR 7.4.2b.ex1)", () => {
    const s = createInitialState();
    const flagship = instantiateCard("flagship", "flag-1", "server:hq:root");
    flagship.rezzed = true;
    flagship.faceup = true;
    const docklands = instantiateCard(
      "docklands-pass",
      "dock-1",
      "runner:installed",
    );
    const prior = instantiateCard("hedge-fund", "hq-prior", "corp:hq");
    const a = instantiateCard("hedge-fund", "hq-a", "corp:hq");
    const b = instantiateCard("hedge-fund", "hq-b", "corp:hq");
    s.cards["flag-1"] = flagship;
    s.cards["dock-1"] = docklands;
    s.cards["hq-prior"] = prior;
    s.cards["hq-a"] = a;
    s.cards["hq-b"] = b;
    setZone(s, "runner:installed", ["dock-1"]);
    s.servers.hq.root = ["flag-1"];
    setZone(s, "corp:hq", ["hq-b", "hq-a", "hq-prior"]);
    breach(s, "hq");
    s.run!.accessedCardIds = ["hq-prior"];
    beginBreachAccess(s);
    expect(s.run?.accessCandidates).toEqual(["flag-1"]);
    expect(s.run?.randomAccessLimit).toBeGreaterThanOrEqual(2);
    flagship.rezzed = false;
    applyRunAccessRestrictions(s);
    // The breach's next step offers HQ as one random choice again
    // (CR 7.3.4a, 7.4.2a), drawn from the cards not yet accessed.
    refreshHqHandCandidate(s);
    expect(s.run?.accessCandidates).toContain(HQ_RANDOM_CANDIDATE);
    expect(eligibleForRandomAccess(s, s.corp.hand).sort()).toEqual([
      "hq-a",
      "hq-b",
    ]);
    expect(s.run?.randomAccessLimit).toBeGreaterThanOrEqual(2);
  });

  it("removes Immolation Script's chosen ice as a candidate without accessing it (CR 7.4.3.ex1)", () => {
    let s = createInitialState();
    const ice = instantiateCard("ice-wall", "arch-ice", "corp:archives");
    const copy = instantiateCard("ice-wall", "rezzed-ice", "server:hq:ice");
    copy.rezzed = true;
    copy.faceup = true;
    s.cards["arch-ice"] = ice;
    s.cards["rezzed-ice"] = copy;
    s.servers.hq.ice = ["rezzed-ice"];
    setZone(s, "corp:archives", ["arch-ice"]);
    breach(s, "archives");
    s.run!.immolationScriptAccessReplace = true;
    beginBreachAccess(s);
    s = must(s, { type: "access_card", cardId: "arch-ice" });
    s = must(s, {
      type: "choose_option",
      optionId: "immolation-replace:arch-ice:rezzed-ice",
    });
    expect(s.run?.accessedCardIds).not.toContain("arch-ice");
    expect(s.run?.accessCandidates).not.toContain("arch-ice");
    expect(s.corp.discardPile).toContain("rezzed-ice");
  });

  it("drops a remote card from the candidates when the Runner declines Gagarin's cost (CR 7.4.3.ex2)", () => {
    let s = createInitialState();
    s.cards[s.corp.identityId]!.additionalCreditsToAccessRemoteRoot = 1;
    const asset = instantiateCard(
      "pad-campaign",
      "pad-1",
      "server:remote-1:root",
    );
    asset.rezzed = true;
    asset.faceup = true;
    s.cards["pad-1"] = asset;
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: [],
      root: ["pad-1"],
    };
    s.runner.credits = 0;
    breach(s, "remote-1");
    beginBreachAccess(s);
    s = must(s, { type: "access_card", cardId: "pad-1" });
    s = must(s, {
      type: "choose_option",
      optionId: "access-tax-decline:pad-1",
    });
    expect(s.run?.accessedCardIds).not.toContain("pad-1");
    expect(s.run?.accessCandidates).not.toContain("pad-1");
    expect(s.runner.credits).toBe(0);
  });

  it("accesses an upgrade again after it is trashed into Archives during that breach (CR 7.4.5.ex1)", () => {
    let s = createInitialState();
    const upgrade = instantiateCard(
      "ash-2x3zb9cy",
      "up-1",
      "server:archives:root",
    );
    upgrade.rezzed = true;
    upgrade.faceup = true;
    s.cards["up-1"] = upgrade;
    const filler = instantiateCard("hedge-fund", "arch-fill", "corp:archives");
    s.cards["arch-fill"] = filler;
    setZone(s, "corp:archives", ["arch-fill"]);
    s.servers.archives.root = ["up-1"];
    breach(s, "archives");
    beginBreachAccess(s);
    const first = step(s, { type: "access_card", cardId: "up-1" });
    s = first.state;
    trashCard(s, "up-1", { by: null });
    expect(s.cards["up-1"]!.zone).toBe("corp:archives");
    expect(s.run?.accessCandidates).toContain("up-1");
    enterStep(s, "breach.awaitAccess");
    // Now in Archives, it offers no trash (CR 7.1.5b), so the second access
    // completes by itself and the breach may end; count both accesses.
    const second = step(s, { type: "access_card", cardId: "up-1" });
    expect([...first.accessed, ...second.accessed]).toEqual(["up-1", "up-1"]);
  });

  it("accesses Celebrity Gift again when Bacterial Programming leaves a new copy on top (CR 7.4.7a.ex1)", () => {
    const s = createInitialState();
    const gift = instantiateCard("hedge-fund", "gift-1", "corp:rd");
    gift.title = "Celebrity Gift";
    const agenda = instantiateCard("clone-retirement", "agenda-1", "corp:rd");
    agenda.title = "Bacterial Programming";
    s.cards["gift-1"] = gift;
    s.cards["agenda-1"] = agenda;
    setZone(s, "corp:rd", [
      "gift-1",
      "agenda-1",
      ...s.corp.deck.filter((id) => id !== "gift-1" && id !== "agenda-1"),
    ]);
    breach(s, "rd");
    s.run!.bonusAccess = 2;
    beginBreachAccess(s);
    expect(s.run?.accessCandidates[0]).toBe("gift-1");
    const next = must(s, { type: "access_card", cardId: "gift-1" });
    refreshRdDeckCandidate(next);
    expect(next.run?.accessCandidates[0]).toBe("agenda-1");
    next.corp.deck = next.corp.deck.filter((id) => id !== "agenda-1");
    const giftAgain = instantiateCard("hedge-fund", "gift-2", "corp:rd");
    giftAgain.title = "Celebrity Gift";
    next.cards["gift-2"] = giftAgain;
    setZone(next, "corp:rd", [
      "gift-2",
      ...next.corp.deck.filter((id) => id !== "gift-2"),
    ]);
    refreshRdDeckCandidate(next);
    expect(next.run?.accessCandidates[0]).toBe("gift-2");
    expect(next.run?.accessedCardIds).toContain("gift-1");
  });

  it("offers Seidr's new top card before the card under the one already accessed (CR 7.4.7a.ex2)", () => {
    const s = createInitialState();
    const first = instantiateCard("hedge-fund", "rd-1", "corp:rd");
    const agenda = instantiateCard("clone-retirement", "rd-2", "corp:rd");
    const third = instantiateCard("hedge-fund", "rd-3", "corp:rd");
    const fourth = instantiateCard("hedge-fund", "rd-4", "corp:rd");
    const strongbox = instantiateCard("strongbox", "box-1", "server:rd:root");
    strongbox.rezzed = true;
    strongbox.faceup = true;
    s.cards["rd-1"] = first;
    s.cards["rd-2"] = agenda;
    s.cards["rd-3"] = third;
    s.cards["rd-4"] = fourth;
    s.cards["box-1"] = strongbox;
    s.servers.rd.root = ["box-1"];
    setZone(s, "corp:rd", ["rd-1", "rd-2", "rd-3", "rd-4"]);
    breach(s, "rd");
    s.run!.bonusAccess = 3;
    beginBreachAccess(s);
    expect(s.run?.randomAccessLimit).toBeGreaterThanOrEqual(4);
    expect(s.run?.accessCandidates[0]).toBe("rd-1");
    // A card in R&D stops once at mid-access (CR 10.2.2b); nothing to do.
    let next = passIdle(must(s, { type: "access_card", cardId: "rd-1" }));
    refreshRdDeckCandidate(next);
    expect(next.run?.accessCandidates[0]).toBe("rd-2");
    moveCard(next, "rd-2", "removed-from-game");
    const added = instantiateCard("hedge-fund", "rd-new", "corp:rd");
    next.cards["rd-new"] = added;
    setZone(next, "corp:rd", ["rd-new", ...next.corp.deck]);
    refreshRdDeckCandidate(next);
    expect(next.run?.accessCandidates[0]).toBe("rd-new");
    next = passIdle(must(next, { type: "access_card", cardId: "rd-new" }));
    refreshRdDeckCandidate(next);
    expect(next.run?.accessCandidates[0]).toBe("rd-3");
  });
});
