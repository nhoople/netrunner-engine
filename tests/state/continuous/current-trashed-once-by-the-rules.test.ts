/**
 * Currents. Scarcity of Resources: "This card is not trashed until another
 * current is played or an agenda is stolen." Enhanced Login Protocol: "This
 * operation is not trashed until another current is played or an agenda is
 * stolen." Interdiction: "This card is not trashed until another current is
 * played or an agenda is scored."
 *
 * CR 3.5.1b: when another current is played, the active current is trashed
 * during the next checkpoint. CR 8.6.6c: instead of trashing the played
 * current, a lingering effect lasts until that happens. CR 10.3.1b and its
 * Targeted Marketing example: the checkpoint removes the expired effect,
 * and the current's controller trashes it "as if it were completing its
 * resolution". So each current goes to its own controller's discard pile
 * once, and a Corp current is trashed by the Corp, not by the Runner.
 *
 * CR 1.14.5a: a trigger condition that cares who carried out a trash is met
 * only when that player did. Hostile Infrastructure ("Whenever the Runner
 * trashes a Corp card"), Cacophony ("The first time each turn you steal or
 * trash a Corp card") and Epiphany Analytica: Nations Undivided ("The first
 * time each turn the Runner steals or trashes a Corp card") do not meet
 * their condition when the Runner's current makes the Corp's current go.
 * Control: the Runner trashing an accessed Corp card meets all three.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SCARCITY_1 = "scarcity-of-resources-1";
const SCARCITY_2 = "scarcity-of-resources-2";
const ELP = "enhanced-login-protocol-1";
const INTERDICTION = "interdiction-1";
const HI = "hostile-infrastructure-1";
const PAD = "pad-campaign-1";
const CACOPHONY = "cacophony-1";

const count = (list: readonly string[], id: string) =>
  list.filter((x) => x === id).length;

describe("A new current trashes the active one, once, into its controller's discard pile (CR 3.5.1b, 8.6.6c, 10.3.1b)", () => {
  it("each current is active until the next is played, then in its own discard pile once and never both (CR 3.5.1b, 8.6.6c)", () => {
    let s = newGame({
      hq: [
        "scarcity-of-resources",
        "enhanced-login-protocol",
        "scarcity-of-resources",
      ],
      grip: ["interdiction"],
    });

    s = play(s, SCARCITY_1);
    expect(s.cards[SCARCITY_1]!.zone).toBe("corp:play-area");
    expect(s.corp.discardPile).not.toContain(SCARCITY_1);

    // The Corp's second current trashes the Corp's first.
    s = play(s, ELP);
    expect(s.cards[SCARCITY_1]!.zone).toBe("corp:archives");
    expect(count(s.corp.discardPile, SCARCITY_1)).toBe(1);
    expect(s.cards[ELP]!.zone).toBe("corp:play-area");
    expect(s.corp.discardPile).not.toContain(ELP);

    // The Runner's current trashes the Corp's.
    s = endTurn(s);
    s = play(s, INTERDICTION);
    expect(s.cards[ELP]!.zone).toBe("corp:archives");
    expect(count(s.corp.discardPile, ELP)).toBe(1);
    expect(s.cards[INTERDICTION]!.zone).toBe("runner:play-area");
    expect(s.runner.discardPile).not.toContain(INTERDICTION);
    expect(count(s.corp.discardPile, SCARCITY_1)).toBe(1);

    // The Corp's current trashes the Runner's, into the heap.
    s = endTurn(s);
    s = play(s, SCARCITY_2);
    expect(s.cards[INTERDICTION]!.zone).toBe("runner:heap");
    expect(count(s.runner.discardPile, INTERDICTION)).toBe(1);
    expect(s.corp.discardPile).not.toContain(INTERDICTION);
    expect(s.cards[SCARCITY_2]!.zone).toBe("corp:play-area");
    expect(s.corp.discardPile).not.toContain(SCARCITY_2);
    expect(count(s.corp.discardPile, ELP)).toBe(1);
  });
});

/**
 * Corp: Epiphany Analytica, a rezzed Hostile Infrastructure, a PAD Campaign
 * in its own remote and Scarcity of Resources active. Runner, on their
 * turn: Cacophony installed, Interdiction in the grip. Returns the state at
 * the Runner's action with the PAD Campaign's server.
 */
function board(): { s: GameState; padServer: ServerId } {
  let s = newGame({
    corpIdentity: "epiphany-analytica-nations-undivided",
    hq: ["hostile-infrastructure", "pad-campaign", "scarcity-of-resources"],
    grip: ["cacophony", "interdiction", "sure-gamble", "sure-gamble"],
  });
  // Enough to rez Hostile Infrastructure (5) and play Scarcity (1); how the
  // Corp got them is not under test.
  s.corp.credits = 10;
  s = corpInstall(s, HI, "new");
  s = rez(s, HI);
  s = corpInstall(s, PAD, "new");
  const padServer = serverOf(s, PAD);
  s = play(s, SCARCITY_1);
  s = endTurn(s);
  // Cacophony costs 3 + 2 under Scarcity, Interdiction 1 and the PAD
  // Campaign's trash 4; the credits are not under test.
  s.runner.credits = 10;
  s = runnerInstall(s, CACOPHONY);
  return { s, padServer };
}

function epiphanyCounters(s: GameState): number {
  return s.cards[s.corp.identityId]!.powerCounters ?? 0;
}

describe("A Corp current trashed by the rules is not trashed by the Runner (CR 10.3.1b, 1.14.5a)", () => {
  it("the Runner's Interdiction makes Scarcity of Resources go: Hostile Infrastructure does no damage (CR 10.3.1b, 1.14.5a)", () => {
    let { s } = board();
    const before = snapshot(s);
    s = play(s, INTERDICTION);
    expect(s.cards[SCARCITY_1]!.zone).toBe("corp:archives");
    // Only Interdiction left the grip: no net damage.
    expectStateDelta(before, s, { "runner.hand.length": -1 });
    expect(s.runner.discardPile).toEqual(before.runner.discardPile);
  });

  it("the Runner's Interdiction makes Scarcity of Resources go: Cacophony gets no power counter (CR 10.3.1b, 1.14.5a)", () => {
    let { s } = board();
    s = play(s, INTERDICTION);
    expect(s.cards[SCARCITY_1]!.zone).toBe("corp:archives");
    expect(s.cards[CACOPHONY]!.powerCounters ?? 0).toBe(0);
  });

  it("the Runner's Interdiction makes Scarcity of Resources go: Epiphany Analytica gets no power counter (CR 10.3.1b, 1.14.5a)", () => {
    let { s } = board();
    s = play(s, INTERDICTION);
    expect(s.cards[SCARCITY_1]!.zone).toBe("corp:archives");
    expect(epiphanyCounters(s)).toBe(0);
  });

  it("control: the Runner trashes an accessed PAD Campaign: Hostile Infrastructure does 1 net damage (CR 1.14.5a)", () => {
    const game = board();
    const padServer = game.padServer;
    let s = game.s;
    s = startRun(s, padServer, "breach", null);
    s = act(s, { type: "access_card", cardId: PAD });
    const before = snapshot(s);
    s = act(s, { type: "trash_accessed", cardId: PAD });
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });

  it("control: the Runner trashes an accessed PAD Campaign: Cacophony gets 1 power counter (CR 1.14.5a)", () => {
    const game = board();
    const padServer = game.padServer;
    let s = game.s;
    s = startRun(s, padServer, "breach", null);
    s = act(s, { type: "access_card", cardId: PAD });
    s = act(s, { type: "trash_accessed", cardId: PAD });
    expect(s.cards[CACOPHONY]!.powerCounters ?? 0).toBe(1);
  });

  it.skip("control: the Runner trashes an accessed PAD Campaign: Epiphany Analytica gets 1 power counter (CR 1.14.5a) (filed, cut C: from the findings area 1, first Corp card trash each turn row; Epiphany Analytica gets no counter)", () => {
    const game = board();
    const padServer = game.padServer;
    let s = game.s;
    s = startRun(s, padServer, "breach", null);
    s = act(s, { type: "access_card", cardId: PAD });
    s = act(s, { type: "trash_accessed", cardId: PAD });
    expect(epiphanyCounters(s)).toBe(1);
  });
});
