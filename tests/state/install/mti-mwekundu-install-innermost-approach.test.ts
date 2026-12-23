/**
 * Mti Mwekundu: Life Improved (row R27): "Once per turn → When the Runner
 * approaches a server, you may install 1 piece of ice from HQ in the
 * innermost position protecting that server, ignoring all costs. The
 * Runner moves to that ice and approaches it. If this is not the first
 * time they have approached ice this run, they may jack out."
 *
 * Rules:
 * - CR 6.9.4g: "The Runner approaches the attacked server. Conditions
 *   related to the Runner approaching a server are met."
 * - CR 6.2.2b: ice installed in the innermost position goes "inward from
 *   the innermost already-existing position".
 * - CR 1.16.5c: ignoring "all costs" makes the total cost 0 (the install
 *   cost of ice is 1 credit per ice already protecting the server,
 *   8.5.11a).
 * - CR 6.2.8a: when an ability moves the Runner to a piece of ice, "the
 *   Runner's position becomes the position corresponding to that ice" and
 *   the run goes to the Approach Ice Phase.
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
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const WALL = "ice-wall-1";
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

/** Pass every window (no rez, no jack out) until a choice opens. */
function toChoice(s: GameState): GameState {
  for (let i = 0; i < 60 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

/** The ice the Runner is approaching, by the server's current order. */
function approachedIce(s: GameState): string | undefined {
  if (s.run?.phase !== "approach_ice" || s.run.position === null) {
    return undefined;
  }
  return s.servers[s.run.attackedServerId]?.ice[s.run.position];
}

/**
 * Mti Mwekundu is the Corp's identity; `withWall` puts an unrezzed Ice
 * Wall protecting HQ. The Runner runs HQ, passes the ice, and the walk
 * stops at Mti's offer when the Runner approaches HQ.
 */
function toMtiOffer(withWall: boolean): GameState {
  let s = newGame({
    corpIdentity: "mti-mwekundu-life-improved",
    hq: ["ice-wall", "enigma"],
  });
  if (withWall) s = corpInstall(s, WALL, { ice: "hq" });
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: "hq" });
  s = toChoice(s);
  expect(s.run?.phase).toBe("movement");
  return s;
}

describe("Mti Mwekundu: install ice innermost when the Runner approaches a server, and the Runner approaches it (CR 6.9.4g, 6.2.2b, 6.2.8a)", () => {
  it("installs the ice from HQ inward from the existing ice without the Corp paying credits (CR 6.2.2b, 1.16.5c)", () => {
    let s = toMtiOffer(true);
    const credits = s.corp.credits;
    s = choose(s, "accept");
    s = choose(s, `choose-card:${ENIGMA}`);
    if (optionIds(s).includes("install-dest:hq")) {
      s = choose(s, "install-dest:hq");
    }
    expect(s.servers.hq.ice).toEqual([WALL, ENIGMA]);
    // One ice already protects HQ: an install cost of 1, ignored.
    expect(s.corp.credits).toBe(credits);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
  });

  it("moves the Runner to the new ice to approach it, after the Runner may jack out because they approached ice before (CR 6.2.8a, printed text)", () => {
    let s = toMtiOffer(true);
    s = choose(s, "accept");
    s = choose(s, `choose-card:${ENIGMA}`);
    if (optionIds(s).includes("install-dest:hq")) {
      s = choose(s, "install-dest:hq");
    }
    expect(optionIds(s)).toContain("jack_out");
    s = choose(s, "continue");
    for (let i = 0; i < 10 && s.run && approachedIce(s) === undefined; i++) {
      s = step(s, { type: "pass_window" });
    }
    expect(approachedIce(s)).toBe(ENIGMA);
  });

  it("on a server with no ice, installs the ice and the Runner approaches it with no offer to jack out (printed text, CR 6.2.8a)", () => {
    let s = toMtiOffer(false);
    s = choose(s, "accept");
    s = choose(s, `choose-card:${ENIGMA}`);
    if (optionIds(s).includes("install-dest:hq")) {
      s = choose(s, "install-dest:hq");
    }
    expect(s.servers.hq.ice).toEqual([ENIGMA]);
    expect(optionIds(s)).not.toContain("jack_out");
    for (let i = 0; i < 10 && s.run && approachedIce(s) === undefined; i++) {
      s = step(s, { type: "pass_window" });
    }
    expect(approachedIce(s)).toBe(ENIGMA);
  });
});
