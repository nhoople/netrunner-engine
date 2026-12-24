/**
 * Slice MV: `moveCard` (src/state/zones.ts), the one function that moves a
 * card between zones. A card's location is its `zone` and the list that
 * holds its id; `moveCard` writes both together, so each card is in exactly
 * 1 zone (CR 4.1.1c) and a move never leaves it in both zones or in none
 * (CR 4.1.2b).
 *
 * The area 1 and area 2 helpers (hosting, trash, discard, uninstall, remove
 * from the game, rearrange) move cards only through it; the last block checks
 * that each leaves the card's `zone` and its list in step.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  checkInvariants,
  createInitialState,
  crDataPresent,
  instantiateCard,
} from "../../src/index.js";
import { hostCard } from "../../src/state/hostingAndTrash/host.js";
import {
  discardCard,
  trashCard,
} from "../../src/state/hostingAndTrash/trash.js";
import { removeCardFromCurrentZone } from "../../src/state/turnAndActions/scoring.js";
import {
  moveIce,
  rearrangeIce,
} from "../../src/state/uninstallAndPosition/rearrange.js";
import { addOutermostIce } from "../../src/state/uninstallAndPosition/runPosition.js";
import {
  removeCardFromGame,
  uninstallCard,
  type UninstallDestination,
} from "../../src/state/uninstallAndPosition/uninstall.js";
import type { GameState } from "../../src/state/types/game.js";
import { putCard } from "../helpers/setup.js";
import type { RunState } from "../../src/state/types/run.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import {
  cardsInZone,
  moveCard,
  removeIcePositions,
} from "../../src/state/zones.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Zone problems the invariant checker reports (CR 4.1.1c, 4.1.2b). */
const ZONE_PROBLEMS = new Set([
  "LISTED_NOT_A_CARD",
  "MULTIPLE_ZONES",
  "NO_ZONE",
  "ZONE_MISMATCH",
  "ICE_NOT_IN_SERVER",
]);

function zoneProblems(s: GameState, id: string): string[] {
  return checkInvariants(s)
    .filter((p) => p.id === id && ZONE_PROBLEMS.has(p.code))
    .map((p) => `${p.code}: ${p.message}`);
}

/** Every zone list (and hosted zone) that names `id`. */
function listsHolding(s: GameState, id: string): string[] {
  const out: string[] = [];
  const zones: ZoneId[] = [
    "corp:rd",
    "corp:hq",
    "corp:archives",
    "corp:score",
    "corp:play-area",
    "corp:set-aside",
    "runner:stack",
    "runner:grip",
    "runner:heap",
    "runner:score",
    "runner:installed",
    "runner:play-area",
    "runner:set-aside",
    "runner:outside-game-identities",
    "removed-from-game",
  ];
  for (const z of zones) {
    for (const x of cardsInZone(s, z)) if (x === id) out.push(z);
  }
  for (const server of Object.values(s.servers)) {
    for (const x of server.ice)
      if (x === id) out.push(`server:${server.id}:ice`);
    for (const x of server.root)
      if (x === id) out.push(`server:${server.id}:root`);
  }
  for (const x of s.corp.setAside ?? [])
    if (x === id) out.push("corp:setAside");
  for (const x of s.corp.installed) if (x === id) out.push("corp:installed");
  for (const x of s.runner.corpSetAside ?? [])
    if (x === id) out.push("runner:corpSetAside");
  return out;
}

/** A Corp card and a piece of ice in HQ, a Runner card in the grip, and a remote server. */
function board(): GameState {
  const s = createInitialState();
  s.cards.corpCard = instantiateCard("hedge-fund", "corpCard", "corp:hq");
  s.cards.iceCard = instantiateCard("enigma", "iceCard", "corp:hq");
  s.corp.hand.push("corpCard", "iceCard");
  s.cards.runnerCard = instantiateCard("corroder", "runnerCard", "runner:grip");
  s.runner.hand.push("runnerCard");
  s.servers["remote-1"] = { id: "remote-1", kind: "remote", ice: [], root: [] };
  return s;
}

/** Each zone a card can be moved into, with the card that goes there and the zone it comes back to. */
const ZONES: Array<{ name: string; zone: ZoneId; id: string; home: ZoneId }> = [
  { name: "R&D", zone: "corp:rd", id: "corpCard", home: "corp:hq" },
  { name: "HQ", zone: "corp:hq", id: "corpCard", home: "corp:archives" },
  { name: "Archives", zone: "corp:archives", id: "corpCard", home: "corp:hq" },
  {
    name: "the Corp's score area",
    zone: "corp:score",
    id: "corpCard",
    home: "corp:hq",
  },
  {
    name: "the Corp's play area",
    zone: "corp:play-area",
    id: "corpCard",
    home: "corp:hq",
  },
  {
    name: "the Corp's set-aside zone",
    zone: "corp:set-aside",
    id: "corpCard",
    home: "corp:hq",
  },
  {
    name: "a server's ice",
    zone: "server:hq:ice",
    id: "iceCard",
    home: "corp:hq",
  },
  {
    name: "a central server's root",
    zone: "server:hq:root",
    id: "corpCard",
    home: "corp:hq",
  },
  {
    name: "a remote server's root",
    zone: "server:remote-1:root",
    id: "corpCard",
    home: "corp:hq",
  },
  {
    name: "the stack",
    zone: "runner:stack",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the grip",
    zone: "runner:grip",
    id: "runnerCard",
    home: "runner:heap",
  },
  {
    name: "the heap",
    zone: "runner:heap",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the Runner's score area",
    zone: "runner:score",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the rig (installed)",
    zone: "runner:installed",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the Runner's play area",
    zone: "runner:play-area",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the Runner's set-aside zone",
    zone: "runner:set-aside",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the outside-game identities pile",
    zone: "runner:outside-game-identities",
    id: "runnerCard",
    home: "runner:grip",
  },
  {
    name: "the removed-from-game zone",
    zone: "removed-from-game",
    id: "runnerCard",
    home: "runner:grip",
  },
];

describe("moveCard: a card's zone and the list it sits in always agree (CR 4.1.1c, 4.1.2b)", () => {
  for (const { name, zone, id, home } of ZONES) {
    it(`a card moved into ${name} is listed there and nowhere else, and leaves it whole when moved out`, () => {
      const s = board();
      expect(moveCard(s, id, zone)).toBe(true);
      expect(s.cards[id]!.zone).toBe(zone);
      expect(listsHolding(s, id)).toEqual([zone]);
      expect(zoneProblems(s, id)).toEqual([]);

      // A card removed from the game never leaves that zone (CR 4.9.5).
      if (zone === "removed-from-game") {
        expect(moveCard(s, id, home)).toBe(false);
        expect(listsHolding(s, id)).toEqual([zone]);
        return;
      }
      expect(moveCard(s, id, home)).toBe(true);
      expect(s.cards[id]!.zone).toBe(home);
      expect(listsHolding(s, id)).toEqual([home]);
      expect(cardsInZone(s, zone)).not.toContain(id);
      expect(zoneProblems(s, id)).toEqual([]);
    });
  }

  it("a card hosted without being installed has its host as its location, and is in no zone list (CR 4.1.7c)", () => {
    const s = board();
    moveCard(s, "runnerCard", "runner:installed");
    s.cards.hostedCard = instantiateCard(
      "datasucker",
      "hostedCard",
      "runner:grip",
    );
    s.runner.hand.push("hostedCard");
    hostCard(s, "hostedCard", "runnerCard");
    expect(s.cards.hostedCard!.zone).toBe("hosted:runnerCard");
    expect(listsHolding(s, "hostedCard")).toEqual([]);
    expect(s.cards.runnerCard!.hostedCardIds).toEqual(["hostedCard"]);
    expect(zoneProblems(s, "hostedCard")).toEqual([]);
  });

  it("index 0 is the top of a deck (CR 4.1.7a); no index puts the card at the bottom", () => {
    const s = board();
    const deck = [...s.corp.deck];
    moveCard(s, "corpCard", "corp:rd", { index: 0 });
    expect(s.corp.deck).toEqual(["corpCard", ...deck]);
    moveCard(s, "corpCard", "corp:rd");
    expect(s.corp.deck).toEqual([...deck, "corpCard"]);
    moveCard(s, "corpCard", "corp:rd", { index: 2 });
    expect(s.corp.deck.indexOf("corpCard")).toBe(2);
    expect(s.corp.deck).toHaveLength(deck.length + 1);
  });

  it("index 0 is the outermost ice of a server (CR 4.6.9a); no index makes it the innermost", () => {
    const s = board();
    s.cards.iceA = instantiateCard("enigma", "iceA", "corp:hq");
    s.cards.iceB = instantiateCard("enigma", "iceB", "corp:hq");
    s.corp.hand.push("iceA", "iceB");
    moveCard(s, "iceA", "server:remote-1:ice");
    moveCard(s, "iceB", "server:remote-1:ice", { index: 0 });
    expect(s.servers["remote-1"].ice).toEqual(["iceB", "iceA"]);
    moveCard(s, "iceB", "server:remote-1:ice");
    expect(s.servers["remote-1"].ice).toEqual(["iceA", "iceB"]);
  });

  it("a card listed in two zones by a stray write ends up in exactly the one it moves to (CR 4.1.1c)", () => {
    const s = board();
    s.runner.discardPile.push("runnerCard");
    expect(listsHolding(s, "runnerCard")).toEqual([
      "runner:grip",
      "runner:heap",
    ]);
    moveCard(s, "runnerCard", "runner:installed");
    expect(listsHolding(s, "runnerCard")).toEqual(["runner:installed"]);
    expect(zoneProblems(s, "runnerCard")).toEqual([]);
  });

  it("a card leaving the outside-game pile is not left listed there; a card removed from the game does not leave (CR 4.1.1c, 4.9.5)", () => {
    const s = board();
    moveCard(s, "corpCard", "removed-from-game");
    moveCard(s, "runnerCard", "runner:outside-game-identities");
    expect(removeCardFromCurrentZone(s, "corpCard")).toBe(false);
    removeCardFromCurrentZone(s, "runnerCard");
    expect(listsHolding(s, "corpCard")).toEqual(["removed-from-game"]);
    expect(listsHolding(s, "runnerCard")).toEqual([]);
    moveCard(s, "runnerCard", "runner:grip");
    expect(listsHolding(s, "runnerCard")).toEqual(["runner:grip"]);
  });

  it("an id that is not a card leaves no zone, and changes nothing", () => {
    const s = board();
    const before = structuredClone(s);
    expect(removeCardFromCurrentZone(s, "nobody")).toBe(true);
    expect(s).toEqual(before);
  });

  it("a move to a host that is not a card changes nothing", () => {
    const s = board();
    expect(moveCard(s, "runnerCard", "hosted:nobody")).toBe(false);
    expect(s.cards.runnerCard!.zone).toBe("runner:grip");
    expect(listsHolding(s, "runnerCard")).toEqual(["runner:grip"]);
  });

  it("a move to a server that does not exist changes nothing", () => {
    const s = board();
    expect(moveCard(s, "corpCard", "server:remote-9:root")).toBe(false);
    expect(s.cards.corpCard!.zone).toBe("corp:hq");
    expect(listsHolding(s, "corpCard")).toEqual(["corp:hq"]);
  });

  it("a card that does not exist is not listed anywhere", () => {
    const s = board();
    expect(moveCard(s, "nobody", "corp:hq")).toBe(false);
    expect(s.corp.hand).not.toContain("nobody");
  });
});

describe("the area 1 and 2 helpers move cards only through moveCard (CR 4.1.1c, 4.1.2b)", () => {
  /** An installed Runner program and an installed rezzed Corp asset in a remote root. */
  function installed(): GameState {
    const s = board();
    moveCard(s, "runnerCard", "runner:installed");
    s.cards.asset = instantiateCard("adonis-campaign", "asset", "corp:hq");
    s.corp.hand.push("asset");
    moveCard(s, "asset", "server:remote-1:root");
    s.cards.asset!.rezzed = true;
    return s;
  }

  it("trashing an installed Runner card leaves it in the heap and nowhere else", () => {
    const s = installed();
    trashCard(s, "runnerCard", { by: "corp", cause: "cost" });
    expect(s.cards.runnerCard!.zone).toBe("runner:heap");
    expect(listsHolding(s, "runnerCard")).toEqual(["runner:heap"]);
    expect(zoneProblems(s, "runnerCard")).toEqual([]);
  });

  it("trashing an installed Corp card leaves it in Archives and nowhere else", () => {
    const s = installed();
    trashCard(s, "asset", { by: "runner" });
    expect(s.cards.asset!.zone).toBe("corp:archives");
    expect(listsHolding(s, "asset")).toEqual(["corp:archives"]);
    expect(zoneProblems(s, "asset")).toEqual([]);
  });

  it("discarding a card from HQ leaves it in Archives and nowhere else", () => {
    const s = board();
    discardCard(s, "corpCard");
    expect(s.cards.corpCard!.zone).toBe("corp:archives");
    expect(listsHolding(s, "corpCard")).toEqual(["corp:archives"]);
  });

  const destinations: Array<[UninstallDestination, ZoneId]> = [
    ["hand", "runner:grip"],
    ["deck-top", "runner:stack"],
    ["deck-bottom", "runner:stack"],
    ["deck-shuffle", "runner:stack"],
    ["removed-from-game", "removed-from-game"],
    ["score-area", "runner:score"],
  ];
  for (const [destination, zone] of destinations) {
    it(`uninstalling a card to ${destination} leaves it in ${zone} and nowhere else (CR 8.5.1b)`, () => {
      const s = installed();
      expect(uninstallCard(s, "runnerCard", destination)).toBe(true);
      expect(s.cards.runnerCard!.zone).toBe(zone);
      expect(listsHolding(s, "runnerCard")).toEqual([zone]);
      expect(zoneProblems(s, "runnerCard")).toEqual([]);
      if (destination === "deck-top")
        expect(s.runner.deck[0]).toBe("runnerCard");
      if (destination === "deck-bottom")
        expect(s.runner.deck.at(-1)).toBe("runnerCard");
    });
  }

  it("removing a card in hand from the game leaves it in the removed-from-game zone and nowhere else (CR 4.9.2)", () => {
    const s = board();
    removeCardFromGame(s, "corpCard");
    expect(s.cards.corpCard!.zone).toBe("removed-from-game");
    expect(listsHolding(s, "corpCard")).toEqual(["removed-from-game"]);
  });

  it("ice installed outermost, moved and rearranged stays in one server's ice list (CR 4.6.9a, 8.3.1)", () => {
    const s = board();
    for (const id of ["iceA", "iceB"]) {
      s.cards[id] = instantiateCard("enigma", id, "corp:hq");
      s.corp.hand.push(id);
      removeCardFromCurrentZone(s, id);
      addOutermostIce(s, "remote-1", id);
    }
    expect(s.servers["remote-1"].ice).toEqual(["iceB", "iceA"]);
    expect(s.cards.iceA!.zone).toBe("server:remote-1:ice");
    expect(rearrangeIce(s, { "remote-1": ["iceA", "iceB"] })).toBe(true);
    expect(s.servers["remote-1"].ice).toEqual(["iceA", "iceB"]);
    expect(moveIce(s, "iceA", "hq", "innermost")).toBe(true);
    expect(s.cards.iceA!.zone).toBe("server:hq:ice");
    expect(listsHolding(s, "iceA")).toEqual(["server:hq:ice"]);
    expect(s.servers.hq.ice.at(-1)).toBe("iceA");
    for (const id of ["iceA", "iceB"]) expect(zoneProblems(s, id)).toEqual([]);
  });

  it("with Blacklist rezzed, a virus in the heap is not removed from the game and stays in the heap (CR 1.2.1)", () => {
    const s = board();
    s.cards.blacklist = instantiateCard("blacklist", "blacklist", "corp:hq");
    s.corp.hand.push("blacklist");
    moveCard(s, "blacklist", "server:remote-1:root");
    s.cards.blacklist!.rezzed = true;
    s.cards.virus = instantiateCard("datasucker", "virus", "runner:grip");
    s.runner.hand.push("virus");
    moveCard(s, "virus", "runner:heap");
    expect(removeCardFromGame(s, "virus")).toBe(false);
    expect(s.cards.virus!.zone).toBe("runner:heap");
    expect(listsHolding(s, "virus")).toEqual(["runner:heap"]);
    // Nor can it be hosted out of the heap.
    moveCard(s, "runnerCard", "runner:installed");
    // `hostCard` says it hosted nothing (CR 1.2.1, 1.13.1).
    expect(hostCard(s, "virus", "runnerCard")).toBe(false);
    expect(s.cards.virus!.zone).toBe("runner:heap");
    expect(s.cards.virus!.hostId).toBeUndefined();
    expect(s.cards.runnerCard!.hostedCardIds ?? []).toEqual([]);
    expect(zoneProblems(s, "virus")).toEqual([]);
    // Without Blacklist rezzed it leaves (CR 4.9.2).
    s.cards.blacklist!.rezzed = false;
    expect(removeCardFromGame(s, "virus")).toBe(true);
    expect(listsHolding(s, "virus")).toEqual(["removed-from-game"]);
  });

  it("ice that is not a card is not installed, and the Runner's position stays (CR 6.2.6a)", () => {
    const s = board();
    s.run = {
      attackedServerId: "remote-1",
      phase: "approach_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    } as RunState;
    moveCard(s, "iceCard", "server:remote-1:ice");
    addOutermostIce(s, "remote-1", "nobody");
    expect(s.servers["remote-1"].ice).toEqual(["iceCard"]);
    expect(s.run!.position).toBe(0);
    addOutermostIce(s, "remote-1", "corpCard");
    expect(s.servers["remote-1"].ice).toEqual(["corpCard", "iceCard"]);
    expect(s.run!.position).toBe(1);
  });

  it("a ceased ice position, one no ice occupies, drops out of the server's ice list (CR 10.3.1i)", () => {
    const s = board();
    moveCard(s, "iceCard", "server:remote-1:ice");
    // The id of a card that is no longer in the game marks a vacant position.
    s.servers["remote-1"].ice.push("gone");
    removeIcePositions(s, "remote-1", [1]);
    expect(s.servers["remote-1"].ice).toEqual(["iceCard"]);
    expect(zoneProblems(s, "iceCard")).toEqual([]);
  });
});

describe("moves through any path (CR 1.12, 1.13.12, 4.9.5)", () => {
  it("a hosted card moved to another zone by any path is no longer hosted (CR 1.13.12)", () => {
    const s = board();
    moveCard(s, "runnerCard", "runner:installed");
    putCard(s, "datasucker", "runner:grip", { id: "virus" });
    expect(hostCard(s, "virus", "runnerCard")).toBe(true);
    expect(s.cards.virus!.zone).toBe("hosted:runnerCard");
    moveCard(s, "virus", "runner:grip");
    expect(s.cards.virus!.hostId).toBeUndefined();
    expect(s.cards.runnerCard!.hostedCardIds ?? []).toEqual([]);
    expect(zoneProblems(s, "virus")).toEqual([]);
  });

  it("a card removed from the game cannot leave that zone (CR 4.9.5)", () => {
    const s = board();
    expect(removeCardFromGame(s, "runnerCard")).toBe(true);
    expect(moveCard(s, "runnerCard", "runner:grip")).toBe(false);
    expect(removeCardFromCurrentZone(s, "runnerCard")).toBe(false);
    expect(listsHolding(s, "runnerCard")).toEqual(["removed-from-game"]);
  });

  it("effects on a card end when any path moves it: Test Run's return no longer applies (CR 1.12.1, 1.12.2)", () => {
    const s = board();
    moveCard(s, "runnerCard", "runner:installed");
    s.cards.runnerCard!.bounceToStackAtTurnEnd = true;
    moveCard(s, "runnerCard", "runner:grip");
    expect(s.cards.runnerCard!.bounceToStackAtTurnEnd).toBeUndefined();
  });
});
