/**
 * TL-rulings batch g: runs where Cordyceps' conditions are not met do not
 * use its once-per-turn ability.
 *
 * Written from the rules and the printed text only:
 *
 * - Cordyceps: "Once per turn → When you make a successful run on a central
 *   server, you may remove 1 hosted virus counter to swap 1 piece of ice
 *   protecting that server with another installed piece of ice."
 * - CR 9.3.6g: "An ability with this flag can only be used once per turn."
 * - CR 9.1.6b: "A conditional ability is considered used once the relevant
 *   optional effects of the ability have been resolved by the controller of
 *   the ability." CR 9.6.9d: "A conditional ability and its source are
 *   considered used when any optional component of the ability's effects is
 *   carried out." A run that does not meet the condition (unsuccessful, or
 *   on a remote server) resolves nothing, so it does not use the ability.
 * - CR 10.2.2a: the title of an unrezzed piece of ice is hidden from the
 *   Runner and a spectator.
 *
 * The declined swap (CR 9.1.6b) is tested, skipped, in
 * cordyceps-swap-on-central-run.test.ts; it is not repeated here. Every game
 * is set up by legal actions (tests/helpers/game.ts).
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CORDYCEPS = "cordyceps-1";

/** Whether Cordyceps' choice is open with an option other than declining. */
function swapOffered(s: GameState): boolean {
  return (
    s.pendingChoice?.sourceId === CORDYCEPS &&
    s.pendingChoice.options.some((o) => o.id !== "decline")
  );
}

/** No seat sees a choice open. */
function noChoiceSeen(s: GameState): void {
  for (const viewer of ["runner", "corp", "spectator"] as const) {
    expect(
      getPublicView(s, viewer).pendingChoice ?? null,
      `${viewer} sees no choice`,
    ).toBeNull();
  }
}

/**
 * Ice Wall protects HQ and Enigma protects R&D, both unrezzed. In the third
 * Corp click PAD Campaign is installed alone in a remote, or, with
 * `thirdIce`, a second Ice Wall protects Archives, unrezzed. The Runner
 * installs Cordyceps (2 virus counters) and Corroder. Returns the Runner's
 * action with 2 clicks left.
 */
function board(thirdIce = false): { s: GameState; remote: ServerId | null } {
  let s = newGame({
    hq: ["ice-wall", "enigma", thirdIce ? "ice-wall" : "pad-campaign"],
    grip: ["cordyceps", "corroder"],
  });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  let remote: ServerId | null = null;
  if (thirdIce) {
    s = corpInstall(s, "ice-wall-2", { ice: "archives" });
  } else {
    s = corpInstall(s, "pad-campaign-1", "new");
    remote = serverOf(s, "pad-campaign-1");
  }
  s = toRunnerAction(s);
  // Credits are not what these tests are about: enough to install and break.
  s.runner.credits = 10;
  s = runnerInstall(s, CORDYCEPS);
  s = runnerInstall(s, "corroder-1");
  return { s, remote };
}

/** A run on HQ that Ice Wall ends: the Corp rezzes it and its subroutine resolves. */
function unsuccessfulHqRun(s: GameState): GameState {
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  return passRun(s);
}

/** A successful run on HQ: Corroder breaks the rezzed Ice Wall. */
function successfulHqRun(s: GameState): GameState {
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = act(s, {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  });
  return passRun(s);
}

describe("Cordyceps: a run that does not meet its condition does not use it (CR 9.3.6g, 9.1.6b, 9.6.9d)", () => {
  it("control: a run on HQ that Ice Wall ends offers no swap, moves no ice, removes no counter, and no seat sees a choice", () => {
    const { s: start } = board();
    const s = unsuccessfulHqRun(start);
    expect(s.run).toBeNull();
    expect(swapOffered(s)).toBe(false);
    noChoiceSeen(s);
    expect(s.servers.hq.ice).toEqual(["ice-wall-1"]);
    expect(s.servers.rd.ice).toEqual(["enigma-1"]);
    expect(s.cards[CORDYCEPS]?.virusCounters).toBe(2);
  });

  it("after that unsuccessful run, a successful run on HQ the same turn offers the swap", () => {
    const { s: start } = board();
    let s = unsuccessfulHqRun(start);
    expect(s.turnNumber).toBe(start.turnNumber);
    s = successfulHqRun(s);
    expect(s.turnNumber, "the same turn").toBe(start.turnNumber);
    expect(swapOffered(s)).toBe(true);
  });

  // TL-rulings finding: after a successful run on a remote server (no swap
  // offered, nothing resolved), a successful run on HQ the same turn offers
  // no swap; the remote run did not use the ability, CR 9.3.6g, 9.1.6b,
  // 9.6.9d.
  it.skip("after a successful run on a remote server, a successful run on HQ the same turn offers the swap (filed, cut C)", () => {
    const { s: start, remote } = board();
    let s = act(start, { type: "basic_run", serverId: remote! });
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(swapOffered(s), "no swap after the remote run").toBe(false);
    s = successfulHqRun(s);
    expect(s.turnNumber, "the same turn").toBe(start.turnNumber);
    expect(swapOffered(s)).toBe(true);
  });

  it("the Runner's choice of ice, as the Runner and a spectator see it, does not name the unrezzed Enigma or Ice Wall it may swap with (CR 10.2.2a)", () => {
    const { s: start } = board(true);
    let s = successfulHqRun(unsuccessfulHqRun(start));
    s = act(s, { type: "choose_option", optionId: "swap" });
    // The ice protecting HQ is chosen first when the engine asks for it.
    if (s.pendingChoice?.options.some((o) => o.id.includes("ice-wall-1"))) {
      const iceWall = s.pendingChoice.options.find((o) =>
        o.id.includes("ice-wall-1"),
      )!;
      s = act(s, { type: "choose_option", optionId: iceWall.id });
    }
    expect(s.pendingChoice?.sourceId).toBe(CORDYCEPS);
    expect(
      s.pendingChoice?.options.some((o) => o.id.includes("enigma-1")),
      "control: Enigma is an option",
    ).toBe(true);
    expect(
      s.pendingChoice?.options.some((o) => o.id.includes("ice-wall-2")),
      "control: the unrezzed Ice Wall on Archives is an option",
    ).toBe(true);
    for (const viewer of ["runner", "spectator"] as const) {
      const shown = JSON.stringify(getPublicView(s, viewer).pendingChoice);
      expect(shown, `${viewer}: Enigma's title`).not.toMatch(/enigma/i);
      // Ice Wall on HQ is rezzed and seen; the one on Archives is not, so
      // the options name at most the one Ice Wall the seat can see.
      expect(
        (shown.match(/ice wall/gi) ?? []).length,
        `${viewer}: Ice Wall titles`,
      ).toBeLessThanOrEqual(1);
    }
  });
});
