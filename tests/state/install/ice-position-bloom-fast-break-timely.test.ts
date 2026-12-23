/**
 * Ice installed by an ability goes where its text says (row R38).
 *
 * - Bloom: "[subroutine] You may install 1 piece of ice from HQ protecting
 *   another server, ignoring all costs." and "[subroutine] You may install
 *   1 piece of ice from HQ directly inward from this ice, ignoring all
 *   costs."
 * - Fast Break: "Gain X[credit]. Draw up to X cards. Install up to X cards
 *   in the root of and/or protecting a single remote server. X is equal to
 *   the number of agendas in the Runner's score area."
 * - Timely Public Release: "Hosted agenda counter: Install 1 piece of ice
 *   from HQ or Archives in any position protecting a server, ignoring all
 *   costs."
 *
 * Rules:
 * - CR 6.2.2a / 8.5.2d: "If an instruction to install a piece of ice does
 *   not explicitly specify otherwise, the ice is installed in the outermost
 *   position."
 * - CR 6.2.2c: "directly inward" is inward from that ice's position and
 *   outward from the next position inward.
 * - CR 6.2.2d: "in any position": "outward from all existing positions,
 *   inward from all existing positions, or between any two existing
 *   consecutive positions, as the Corp chooses."
 * - CR 4.6.6j: on a card protecting a server, "another server" means "any
 *   server except "this server"".
 * - CR 8.5.11a: the install cost of ice is 1 credit per ice already
 *   protecting the destination server; CR 1.16.5c: ignoring "all costs"
 *   makes it 0. Fast Break does not say to ignore it, so it is paid.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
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
import type { Action, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  installAndScore,
  newGame,
  passRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ENIGMA = "enigma-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(`${action.type} at ${s.timingKey}: ${result.error}`);
  }
  return result.state;
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  if (!optionIds(s).includes(optionId)) {
    throw new Error(`no option ${optionId}: ${optionIds(s).join(", ")}`);
  }
  return step(s, { type: "choose_option", optionId });
}

describe("Bloom: ice to another server's outermost position, or directly inward (CR 4.6.6j, 6.2.2a, 6.2.2c, 1.16.5c)", () => {
  const BLOOM = "bloom-1";
  const WALL = "ice-wall-1";
  const REMOTE_WALL = "ice-wall-2";

  /**
   * Ice Wall alone protects a new remote (remote-1); HQ is protected by
   * Bloom (outermost) and another Ice Wall. The Runner runs HQ, the Corp
   * rezzes Bloom, and the walk stops at the subroutine numbered `sub`
   * (the Runner lets both resolve: the first one's offer is declined when
   * `sub` is 1).
   */
  function toBloomSub(sub: 0 | 1): GameState {
    let s = newGame({ hq: ["bloom", "ice-wall", "ice-wall", "enigma"] });
    // Set directly: credits to install and rez Bloom; not under test.
    s.corp.credits = 20;
    s = corpInstall(s, REMOTE_WALL, "new");
    expect(s.servers["remote-1"]?.ice).toEqual([REMOTE_WALL]);
    s = corpInstall(s, WALL, { ice: "hq" });
    s = corpInstall(s, BLOOM, { ice: "hq" });
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "hq" });
    for (let i = 0; i < 40 && !s.pendingChoice; i++) {
      const legal = legalActions(s);
      s = step(
        s,
        legal.find((a) => a.type === "rez_ice" && a.cardId === BLOOM) ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    if (sub === 1) s = choose(s, "choose-cards-done");
    return choose(s, `choose-card:${ENIGMA}`);
  }

  it("first subroutine: the attacked server is not a destination, and the ice goes outermost on the other server without the Corp paying credits (CR 4.6.6j, 6.2.2a, 1.16.5c)", () => {
    let s = toBloomSub(0);
    expect(optionIds(s)).not.toContain("install-dest:hq");
    expect(optionIds(s)).not.toContain("install-dest-trash:hq");
    expect(optionIds(s)).toContain("install-dest:remote-1");
    const credits = s.corp.credits;
    s = choose(s, "install-dest:remote-1");
    expect(s.servers["remote-1"]?.ice).toEqual([ENIGMA, REMOTE_WALL]);
    expect(s.servers.hq.ice).toEqual([BLOOM, WALL]);
    // One ice already protects remote-1: an install cost of 1, ignored.
    expect(s.corp.credits).toBe(credits);
  });

  it("second subroutine: the ice goes directly inward from Bloom without the Corp paying credits (CR 6.2.2c, 1.16.5c)", () => {
    let s = toBloomSub(1);
    const credits = s.corp.credits;
    if (optionIds(s).includes("install-dest:hq")) {
      s = choose(s, "install-dest:hq");
    }
    expect(s.servers.hq.ice).toEqual([BLOOM, ENIGMA, WALL]);
    expect(s.corp.credits).toBe(credits);
  });
});

describe("Fast Break: install protecting a single remote server, paying costs (CR 6.2.2a, 8.5.11a)", () => {
  const AGENDA = "hostile-takeover-1";
  const WALL = "ice-wall-1";

  /**
   * The Corp installs Hostile Takeover in remote-1 and Ice Wall alone in
   * remote-2; the Runner runs remote-1 and steals the agenda (X = 1). On
   * the Corp's next turn it plays Fast Break, draws none, and chooses
   * Enigma to install.
   */
  function toFastBreakInstall(): GameState {
    let s = newGame({
      hq: ["hostile-takeover", "ice-wall", "fast-break", "enigma"],
    });
    // Set directly: credits to play Fast Break and measure; not under test.
    s.corp.credits = 20;
    s = corpInstall(s, AGENDA, "new");
    s = corpInstall(s, WALL, "new");
    expect(s.servers["remote-2"]?.ice).toEqual([WALL]);
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "remote-1" });
    s = passRun(s);
    expect(s.runner.scoreArea).toEqual([AGENDA]);
    s = toCorpAction(s);
    s = step(s, { type: "play_operation", cardId: "fast-break-1" });
    s = choose(s, "draw-up-to:0");
    return choose(s, `choose-card:${ENIGMA}`);
  }

  it('offers no central server as a destination (printed text: "a single remote server")', () => {
    const s = toFastBreakInstall();
    for (const central of ["hq", "rd", "archives"]) {
      expect(optionIds(s)).not.toContain(`install-dest:${central}`);
      expect(optionIds(s)).not.toContain(`install-dest-trash:${central}`);
    }
    expect(optionIds(s)).toContain("install-dest:remote-2");
  });

  it("puts the ice outermost and the Corp pays its install cost of 1 credit (CR 6.2.2a, 8.5.11a)", () => {
    let s = toFastBreakInstall();
    const credits = s.corp.credits;
    s = choose(s, "install-dest:remote-2");
    expect(s.servers["remote-2"]?.ice).toEqual([ENIGMA, WALL]);
    expect(s.corp.credits).toBe(credits - 1);
  });
});

describe("Timely Public Release: install ice in any position, ignoring all costs (CR 6.2.2d, 1.16.5c)", () => {
  const TPR = "timely-public-release-1";
  const OUTER = "ice-wall-2";
  const INNER = "ice-wall-1";

  /**
   * HQ is protected by two Ice Walls; the Corp scores Timely Public Release
   * (one agenda counter), uses its ability, chooses Enigma and HQ, and the
   * walk stops at the position choice.
   */
  function toPositionChoice(): GameState {
    let s = newGame({
      hq: ["timely-public-release", "ice-wall", "enigma", "ice-wall"],
    });
    // Set directly: credits to advance and measure; not under test.
    s.corp.credits = 20;
    s = corpInstall(s, INNER, { ice: "hq" });
    s = corpInstall(s, OUTER, { ice: "hq" });
    s = installAndScore(s, TPR);
    // Haas-Bioroid: Precision Design (the default identity) offers to add a
    // card from Archives to HQ on a score; the Corp declines.
    if (optionIds(s).includes("decline")) s = choose(s, "decline");
    expect(s.cards[TPR]!.agendaCounters).toBe(1);
    s = step(s, {
      type: "use_paid_ability",
      cardId: TPR,
      abilityId: "timely-install-ice",
    });
    s = choose(s, `choose-card:${ENIGMA}`);
    return choose(s, "install-dest:hq");
  }

  it("offers all three positions on a server with two ice: outermost, between them, and innermost (CR 6.2.2d)", () => {
    const s = toPositionChoice();
    expect(optionIds(s)).toEqual(
      anyOrder(["install-pos:0", "install-pos:1", "install-pos:2"]),
    );
  });

  it("installs the ice between the two ice protecting HQ without the Corp paying credits (CR 6.2.2d, 1.16.5c)", () => {
    let s = toPositionChoice();
    const credits = s.corp.credits;
    s = choose(s, "install-pos:1");
    expect(s.servers.hq.ice).toEqual([OUTER, ENIGMA, INNER]);
    // Two ice already protect HQ: an install cost of 2, ignored.
    expect(s.corp.credits).toBe(credits);
  });

  it("installs the ice innermost when the Corp chooses it (CR 6.2.2d)", () => {
    let s = toPositionChoice();
    s = choose(s, "install-pos:2");
    expect(s.servers.hq.ice).toEqual([OUTER, INNER, ENIGMA]);
  });
});
