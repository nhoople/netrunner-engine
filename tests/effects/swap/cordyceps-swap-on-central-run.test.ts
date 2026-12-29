/**
 * Cordyceps (printed): "When you install this program, place 2 virus
 * counters on it. Once per turn → When you make a successful run on a
 * central server, you may remove 1 hosted virus counter to swap 1 piece of
 * ice protecting that server with another installed piece of ice."
 *
 * Written from the rules (CR 8.8.1, 8.8.3, 8.8.3a, 9.3.6g, 9.6.9d) and the
 * printed text only. Every game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Choose the open choice's option whose id names `cardId`. */
function chooseNaming(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/** Whether Cordyceps' choice is open with an option other than declining. */
function swapOffered(s: GameState): boolean {
  return (
    s.pendingChoice?.sourceId === "cordyceps-1" &&
    s.pendingChoice.options.some((o) => o.id !== "decline")
  );
}

/** Run `server` passively, the Corp rezzing nothing, until a choice opens or the run ends. */
function runPassively(s: GameState, server: "hq" | "rd" | "archives") {
  return passRun(startRun(s, server, "initiation", 0));
}

/**
 * Enigma protects HQ, unrezzed. Ice Wall protects R&D, rezzed, with 1
 * advancement counter and a Tranquilizer hosted on it. A second Ice Wall
 * protects Archives, unrezzed. Cordyceps is installed with its 2 virus
 * counters. Returns the Runner's first action of their second turn.
 */
function board(): GameState {
  let s = newGame({
    hq: ["enigma", "ice-wall", "ice-wall"],
    grip: ["cordyceps", "tranquilizer"],
  });
  s = corpInstall(s, "enigma-1", { ice: "hq" });
  s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "ice-wall-2", { ice: "archives" });
  s = toRunnerAction(s);
  s = runnerInstall(s, "cordyceps-1");
  // The Corp rezzes Ice Wall on approach; its subroutine ends the run.
  s = passRun(startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] }));
  s = act(s, {
    type: "basic_install",
    cardId: "tranquilizer-1",
    destination: { kind: "host_ice", iceId: "ice-wall-1" },
  });
  s = toCorpAction(endTurn(s));
  s = advance(s, "ice-wall-1");
  return toRunnerAction(endTurn(s));
}

describe("Cordyceps swaps the ice protecting the central server it ran (CR 8.8.3, 8.8.3a)", () => {
  it("the HQ ice and the chosen ice trade places, each keeping its rez state, advancement counter and hosted card, and 1 virus counter is removed (CR 8.8.3, 8.8.3a)", () => {
    let s = board();
    expect(s.cards["cordyceps-1"]?.virusCounters).toBe(2);
    s = runPassively(s, "hq");
    expect(swapOffered(s)).toBe(true);
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "swap" });
    if (s.pendingChoice?.options.some((o) => o.id.includes("enigma-1"))) {
      s = chooseNaming(s, "enigma-1");
    }
    s = chooseNaming(s, "ice-wall-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": { from: ["enigma-1"], to: ["ice-wall-1"] },
      "servers.rd.ice": { from: ["ice-wall-1"], to: ["enigma-1"] },
      "cards.cordyceps-1.virusCounters": -1,
    });
    // The ice not chosen stays where it was.
    expect(s.servers.archives.ice).toEqual(["ice-wall-2"]);
    // Each ice keeps its rez state and what it hosts (CR 8.8.3a).
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    expect(s.cards["ice-wall-1"]?.advancementCounters).toBe(
      before.cards["ice-wall-1"]?.advancementCounters,
    );
    expect(s.cards["ice-wall-1"]?.advancementCounters).toBe(1);
    expect(s.cards["tranquilizer-1"]?.zone).toBe("runner:installed");
    expect(s.cards["tranquilizer-1"]?.hostId).toBe("ice-wall-1");
    expect(s.cards["tranquilizer-1"]?.virusCounters).toBe(
      before.cards["tranquilizer-1"]?.virusCounters,
    );
    // What the Runner sees of HQ's ice after the swap.
    const hq = engineIdView(s, "runner").servers.find((x) => x.id === "hq");
    expect(hq?.ice[0]).toMatchObject({
      id: "ice-wall-1",
      title: "Ice Wall",
      rezzed: true,
      advancementCounters: 1,
    });
    expect(hq?.ice[0]?.hostedCards.map((c) => c.id)).toEqual([
      "tranquilizer-1",
    ]);
  });

  it("the Runner may decline: no ice moves and no virus counter is removed (CR 9.6.9)", () => {
    let s = runPassively(board(), "hq");
    expect(swapOffered(s)).toBe(true);
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.servers.hq.ice).toEqual(["enigma-1"]);
    expect(s.servers.rd.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.archives.ice).toEqual(["ice-wall-2"]);
    expect(s.cards["cordyceps-1"]?.virusCounters).toBe(2);
  });

  it("the Runner's options name the unrezzed ice protecting HQ by its place, not its title (CR 10.2.2a)", () => {
    let s = runPassively(board(), "hq");
    s = act(s, { type: "choose_option", optionId: "swap" });
    // Control: the choice is open, and one of its options is the unrezzed
    // Enigma protecting HQ.
    expect(s.pendingChoice?.sourceId).toBe("cordyceps-1");
    expect(
      s.pendingChoice?.options.some((o) => o.id.includes("enigma-1")),
    ).toBe(true);
    // Control: the Corp's view names the card.
    expect(JSON.stringify(engineIdView(s, "corp").pendingChoice)).toMatch(
      /enigma-1/,
    );
    // The Runner's own seat view (seat refs, not engine ids) has the same
    // choice open, with an option naming the ice the Runner sees at HQ.
    const runnerView = getPublicView(s, "runner");
    const choice = runnerView.pendingChoice;
    expect(choice?.options.length).toBe(s.pendingChoice?.options.length);
    const hqIceRef = runnerView.servers.find((x) => x.id === "hq")?.ice[0]?.id;
    expect(hqIceRef).toBeTruthy();
    expect(choice?.options.some((o) => o.id.includes(String(hqIceRef)))).toBe(
      true,
    );
    // Neither the title nor the engine id of the unrezzed ice reaches it.
    expect(JSON.stringify(choice)).not.toMatch(/enigma/i);
  });
});

describe("Cordyceps is used once per turn (CR 9.3.6g, 9.1.6b, 9.6.9d)", () => {
  it("after a swap, a second successful run on HQ the same turn offers no swap; the next turn it is offered again", () => {
    let s = runPassively(board(), "hq");
    s = act(s, { type: "choose_option", optionId: "swap" });
    if (s.pendingChoice?.options.some((o) => o.id.includes("enigma-1"))) {
      s = chooseNaming(s, "enigma-1");
    }
    // Swap with the unrezzed Ice Wall on Archives so HQ stays open.
    s = chooseNaming(s, "ice-wall-2");
    expect(s.servers.hq.ice).toEqual(["ice-wall-2"]);
    expect(s.cards["cordyceps-1"]?.virusCounters).toBe(1);
    s = runPassively(toRunnerAction(s), "hq");
    expect(swapOffered(s)).toBe(false);
    expect(s.run).toBeNull();
    expect(s.servers.hq.ice).toEqual(["ice-wall-2"]);
    expect(s.cards["cordyceps-1"]?.virusCounters).toBe(1);
    // Control: on the Runner's next turn the ability may be used again.
    s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
    s = runPassively(s, "hq");
    expect(swapOffered(s)).toBe(true);
  });

  it.skip("declining does not use it: a second successful run on HQ the same turn offers the swap again (filed, cut C: TL-rulings' open CR 8.8 row lists Cordyceps' refused uses; a declined swap is counted as the once-per-turn use, CR 9.1.6b, 9.6.9d)", () => {
    let s = runPassively(board(), "hq");
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = runPassively(toRunnerAction(s), "hq");
    expect(swapOffered(s)).toBe(true);
  });
});

describe("Cordyceps triggers only on a central server (printed text)", () => {
  /**
   * PAD Campaign in a remote protected by an unrezzed Ice Wall; Enigma
   * protects HQ, unrezzed. Cordyceps installed; the Runner's first turn.
   */
  function remoteBoard(): {
    s: GameState;
    remote: ReturnType<typeof serverOf>;
  } {
    let s = newGame({
      hq: ["pad-campaign", "ice-wall", "enigma"],
      grip: ["cordyceps"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "cordyceps-1");
    return { s, remote };
  }

  it("a successful run on a remote server offers no swap of the ice protecting it", () => {
    const { s: start, remote } = remoteBoard();
    const s = passRun(startRun(start, remote, "initiation", 0));
    expect(swapOffered(s)).toBe(false);
    expect(s.run).toBeNull();
    expect(s.servers[remote]?.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.hq.ice).toEqual(["enigma-1"]);
    expect(s.cards["cordyceps-1"]?.virusCounters).toBe(2);
  });

  it("control: a successful run on HQ on the same board offers the swap", () => {
    const { s: start } = remoteBoard();
    const s = runPassively(start, "hq");
    expect(swapOffered(s)).toBe(true);
  });
});

describe("Cordyceps with no hosted virus counter cannot swap (printed text: the counter is what pays for the swap)", () => {
  /**
   * Enigma protects HQ and Ice Wall protects R&D, both unrezzed; Cordyceps
   * is installed. On the Corp's next turn the Corp purges virus counters
   * (CR 5.6.1) or not. Returns the Runner's next action.
   */
  function purgeBoard(purge: boolean): GameState {
    let s = newGame({ hq: ["enigma", "ice-wall"], grip: ["cordyceps"] });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = runnerInstall(toRunnerAction(s), "cordyceps-1");
    s = toCorpAction(endTurn(s));
    if (purge) s = act(s, { type: "basic_purge_virus" });
    return toRunnerAction(endTurn(s));
  }

  it("after a purge, a successful run on HQ offers no swap and no ice moves", () => {
    let s = purgeBoard(true);
    expect(s.cards["cordyceps-1"]?.virusCounters ?? 0).toBe(0);
    s = runPassively(s, "hq");
    expect(swapOffered(s)).toBe(false);
    expect(s.servers.hq.ice).toEqual(["enigma-1"]);
    expect(s.servers.rd.ice).toEqual(["ice-wall-1"]);
  });

  it("control: without the purge the same run offers the swap", () => {
    const s = runPassively(purgeBoard(false), "hq");
    expect(swapOffered(s)).toBe(true);
  });
});

describe("the turn's first successful run on a central server (CR 9.6.5c)", () => {
  it.each(["hq", "rd", "archives"] as const)(
    "a successful run on %s after one on a remote server this turn still offers the swap (CR 9.6.5c)",
    (server) => {
      let s = newGame({
        hq: ["enigma", "ice-wall", "pad-campaign"],
        grip: ["cordyceps"],
      });
      s = corpInstall(s, "enigma-1", { ice: server });
      s = corpInstall(s, "pad-campaign-1", "new");
      const remote = serverOf(s, "pad-campaign-1");
      s = corpInstall(s, "ice-wall-1", { ice: remote });
      s = runnerInstall(toRunnerAction(s), "cordyceps-1");
      s = passRun(startRun(s, remote, "initiation", 0));
      while (s.run) s = passRun(s);
      expect(s.turn.successfulRunCountThisTurn).toBe(1);
      expect(swapOffered(s)).toBe(false);

      s = passRun(startRun(toRunnerAction(s), server, "initiation", 0));
      expect(swapOffered(s)).toBe(true);
    },
  );
});
