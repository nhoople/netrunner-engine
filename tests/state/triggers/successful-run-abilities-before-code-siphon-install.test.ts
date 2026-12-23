/**
 * The Runner's successful-run abilities and Code Siphon's install instead of
 * breaching (CR 6.9.5a, 6.9.5b, 6.7.4c, 9.2.8d, 8.7.2b).
 *
 * - Desperado: "+1[mu] Gain 1[credit] whenever you make a successful run."
 * - Datasucker: "Whenever you make a successful run on a central server,
 *   place 1 virus counter on Datasucker."
 * - Code Siphon: "Run R&D. If successful, instead of breaching R&D, you may
 *   search your stack for 1 program. Install it, paying 3[credit] less for
 *   each piece of ice protecting R&D, and then take 1 tag."
 * - CR 6.9.5a: "The run is declared successful. Conditions related to a
 *   successful run are met." CR 9.2.8d: "The player with priority during a
 *   reaction window may trigger their pending abilities in any order".
 * - CR 6.7.4c: the choice to carry out an "If successful" effect instead of
 *   breaching "is made at the time the breach would begin, in step
 *   6.9.5b", after the reaction window of 6.9.5a. So Desperado's credit,
 *   whichever order the Runner triggers the abilities in, is in the pool
 *   when Code Siphon's install is paid.
 * - CR 8.7.2b: "They also cannot find a program, hardware, or resource that
 *   they cannot afford to install." The control shows that without
 *   Desperado's credit, Corroder (install cost 2) cannot be found.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts): the Runner
 * spends 4 of their 5 credits installing Desperado (3) and Datasucker (1)
 * on their first turn, or Mimic (3) and Datasucker in the control, then
 * plays Code Siphon on R&D, which no ice protects.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** The option of the open choice whose label names `title`. */
function optionNaming(s: GameState, title: string): string {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(title));
  if (!option) {
    throw new Error(
      `no option naming ${title}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(", ")}`,
    );
  }
  return option.id;
}

/**
 * The Runner's first turn: `installs` installed from the grip (5 credits
 * less their costs), then Code Siphon played on R&D and the run walked to
 * its first choice.
 */
function siphonRun(installs: readonly string[]): GameState {
  let s = endTurn(
    newGame({
      rd: ["hedge-fund", "breaking-news"],
      grip: [...installs, "code-siphon"],
      stack: ["corroder", "pelangi"],
    }),
  );
  for (const id of installs) s = runnerInstall(s, `${id}-1`);
  expect(s.runner.credits).toBe(1);
  s = act(s, { type: "play_event", cardId: "code-siphon-1", serverId: "rd" });
  return passRun(s);
}

/** Search with Code Siphon, find Corroder, and trash no program for it. */
function findCorroder(s: GameState): GameState {
  expect(s.pendingChoice?.sourceId).toBe("code-siphon-1");
  s = choose(s, "code-siphon-search");
  expect(optionIds(s)).toContain("choose-card:corroder-1");
  s = choose(s, "choose-card:corroder-1");
  // The Runner may trash installed programs first (CR 8.5.6c), and does not.
  if (s.pendingChoice) s = choose(s, "choose-cards-done");
  if (s.run) s = passRun(s);
  expect(s.run).toBeNull();
  return s;
}

describe("successful-run abilities resolve before Code Siphon's install is paid (CR 6.9.5a, 6.7.4c, 9.2.8d)", () => {
  it.each([["Desperado"], ["Datasucker"]])(
    "%s triggered first: Desperado's credit pays for Corroder (1 credit short without it), and Datasucker gets its virus counter",
    (first) => {
      let s = siphonRun(["desperado", "datasucker"]);
      const before = snapshot(s);
      // Desperado and Datasucker are pending together; the Runner orders them.
      s = choose(s, optionNaming(s, first));
      s = findCorroder(s);
      expectStateDelta(before, s, {
        "cards.corroder-1.zone": {
          from: "runner:stack",
          to: "runner:installed",
        },
        "runner.tags": 1,
      });
      // 1 + 1 from Desperado, less Corroder's 2.
      expect(s.runner.credits).toBe(0);
      expect(s.cards["datasucker-1"]!.virusCounters).toBe(1);
    },
  );

  it("control: without Desperado the Runner has 1 credit, so Code Siphon cannot find Corroder (install cost 2) but can find Pelangi (1) (CR 8.7.2b)", () => {
    let s = siphonRun(["mimic", "datasucker"]);
    expect(s.pendingChoice?.sourceId).toBe("code-siphon-1");
    s = choose(s, "code-siphon-search");
    expect(optionIds(s)).toContain("choose-card:pelangi-1");
    expect(optionIds(s)).not.toContain("choose-card:corroder-1");
  });
});
