/**
 * Brân 1.0's first subroutine (row R26): "You may install 1 piece of ice
 * from HQ or Archives directly inward from this ice, ignoring all costs."
 *
 * Written from the rules and the printed text only:
 *
 * - CR 6.2.2c: "If a piece of ice is being installed "directly inward" from
 *   another piece of ice, the new position is inward from that ice's
 *   position, and outward from the next already-existing position inward".
 * - CR 6.2.2: for ice being installed, "the position is created when the
 *   Corp declares an install destination for the ice (step 8.5.16b)", which
 *   is before like cards are trashed (8.5.16c).
 * - CR 1.16.5c: ignoring "all costs" makes the total cost 0; the install
 *   cost of ice is 1 credit per ice already protecting the server (8.5.11a).
 * - CR 8.5.2: "Corp cards are installed facedown, unrezzed".
 * - CR 8.5.6b: "When installing ice protecting a server, the Corp may first
 *   trash any number of other ice already installed protecting that
 *   server." CR 8.5.7: trashed cards go to Archives "with the same faceup or
 *   facedown status they had while installed".
 * - CR 8.5.10 / 6.2.7c: ice uninstalled while encountered ends the
 *   encounter "without completing any further steps"; the Runner passes
 *   its position and the run continues.
 * - CR 6.2.6, 6.2.6b: the Runner's position is "a specific element of the
 *   sequence of positions, not an index"; a position added inward from it
 *   is one the Runner will still approach.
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
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const BRAN = "bran-1-0-1";
const WALL = "ice-wall-1";
const ENIGMA = "enigma-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(`${action.type} at ${s.timingKey}: ${result.error}`);
  }
  return result.state;
}

/**
 * Test-local run walker: take `prefer`'s action when it names one, else
 * the passive step (continue, access, pass), until `until` holds. Throws
 * when a choice opens first or the walk gets stuck.
 */
function walk(
  s: GameState,
  until: (s: GameState) => boolean,
  prefer: (legal: Action[], s: GameState) => Action | undefined = () =>
    undefined,
): GameState {
  for (let i = 0; i < 120; i++) {
    if (until(s)) return s;
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened at ${s.timingKey}: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
      );
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      prefer(legal, s) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error(`walk did not stop (at ${s.timingKey})`);
}

function choose(s: GameState, optionId: string): GameState {
  const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
  if (!ids.includes(optionId)) {
    throw new Error(`no option ${optionId}: ${ids.join(", ")}`);
  }
  return step(s, { type: "choose_option", optionId });
}

/**
 * HQ is protected by `order` (outermost first), installed by the Corp's
 * install action; Enigma waits in HQ. The Runner runs HQ, the Corp rezzes
 * Brân on approach, the Runner breaks Brân's two "End the run" subroutines
 * when `breakEtrs` (by losing clicks, Brân's printed ability), and the walk
 * stops when the first subroutine offers its install.
 */
function toBranInstall(
  order: readonly string[],
  breakEtrs: boolean,
): GameState {
  let s = newGame({ hq: ["bran-1-0", "ice-wall", "enigma"] });
  // Set directly: enough credits to install and rez Brân; not under test.
  s.corp.credits = 20;
  for (const id of [...order].reverse()) {
    s = corpInstall(s, id, { ice: "hq" });
  }
  expect(s.servers.hq.ice).toEqual(order);
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: "hq" });
  const broken = new Set<number>();
  s = walk(
    s,
    (x) => Boolean(x.pendingChoice),
    (legal) => {
      const rezBran = legal.find(
        (a) => a.type === "rez_ice" && a.cardId === BRAN,
      );
      if (rezBran) return rezBran;
      if (!breakEtrs) return undefined;
      const brk = legal.find(
        (a) =>
          a.type === "break_bioroid_subroutine" &&
          a.subIndex > 0 &&
          !broken.has(a.subIndex),
      );
      if (brk && brk.type === "break_bioroid_subroutine") {
        broken.add(brk.subIndex);
      }
      return brk;
    },
  );
  return choose(s, `choose-card:${ENIGMA}`);
}

/** The ice the Runner is approaching, by the server's current order. */
function approachedIce(s: GameState): string | undefined {
  if (s.run?.phase !== "approach_ice" || s.run.position === null) {
    return undefined;
  }
  return s.servers[s.run.attackedServerId]?.ice[s.run.position];
}

describe("Brân 1.0: install ice directly inward, ignoring all costs (CR 6.2.2c, 1.16.5c, 8.5.6b)", () => {
  it("puts the ice directly inward from Brân, facedown and unrezzed, and the Corp pays no credits (CR 6.2.2c, 1.16.5c, 8.5.2)", () => {
    let s = toBranInstall([BRAN, WALL], true);
    const credits = s.corp.credits;
    s = choose(s, "install-dest:hq");
    // Inward from Brân, outward from Ice Wall, the next position inward.
    expect(s.servers.hq.ice).toEqual([BRAN, ENIGMA, WALL]);
    // Two ice already protect HQ: an install cost of 2, ignored.
    expect(s.corp.credits).toBe(credits);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
    expect(s.cards[ENIGMA]!.faceup).toBe(false);
  });

  it("lets the Corp trash other ice protecting the server as part of the install (CR 8.5.6b, 8.5.7)", () => {
    let s = toBranInstall([BRAN, WALL], true);
    const credits = s.corp.credits;
    s = choose(s, "install-dest-trash:hq");
    s = choose(s, `choose-card:${WALL}`);
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(s.servers.hq.ice).toEqual([BRAN, ENIGMA]);
    expect(s.corp.discardPile).toContain(WALL);
    // Ice Wall was installed facedown and never rezzed.
    expect(s.cards[WALL]!.faceup).toBe(false);
    expect(s.corp.credits).toBe(credits);
  });

  it("lets the Corp trash Brân itself: the encounter ends, its End the run subroutines do not resolve, and the Runner approaches the new ice next (CR 8.5.6b, 8.5.10, 6.2.2)", () => {
    let s = toBranInstall([BRAN, WALL], false);
    s = choose(s, "install-dest-trash:hq");
    s = choose(s, `choose-card:${BRAN}`);
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    // The new position was made inward from Brân's before Brân was trashed.
    expect(s.servers.hq.ice).toEqual([ENIGMA, WALL]);
    expect(s.corp.discardPile).toContain(BRAN);
    // Brân was rezzed while installed, so it is faceup in Archives.
    expect(s.cards[BRAN]!.faceup).toBe(true);
    // Neither "End the run" resolved: the run goes on.
    expect(s.run).not.toBeNull();
    s = walk(s, (x) => approachedIce(x) !== undefined || !x.run);
    expect(approachedIce(s)).toBe(ENIGMA);
  });

  it("keeps the Runner's position when the Corp trashes ice outward from it: the Runner still approaches the new ice inward from Brân (CR 6.2.6, 6.2.6b)", () => {
    // Ice Wall outermost (unrezzed, passed), Brân inward from it.
    let s = toBranInstall([WALL, BRAN], true);
    s = choose(s, "install-dest-trash:hq");
    s = choose(s, `choose-card:${WALL}`);
    if (s.pendingChoice) s = choose(s, "choose-cards-done");
    expect(s.servers.hq.ice).toEqual([BRAN, ENIGMA]);
    // Brân's last subroutine resolved; the Runner passes Brân next.
    s = walk(s, (x) => approachedIce(x) !== undefined || !x.run);
    expect(approachedIce(s)).toBe(ENIGMA);
  });
});
