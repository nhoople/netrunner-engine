/**
 * Howler (row R8): "[subroutine] You may install and rez 1 piece of
 * bioroid ice from HQ or Archives directly inward from this ice, ignoring
 * all costs. When this run ends, if you installed a piece of ice this way,
 * trash this ice and derez the ice you installed."
 *
 * Written from the rules and the printed text only:
 *
 * - CR 8.5.15: "install and rez": "the Corp first installs the card
 *   normally. After the installation is complete, the Corp rezzes the card."
 * - CR 6.2.2c: "directly inward" from a piece of ice is inward from that
 *   ice's position and outward from the next position inward.
 * - CR 1.16.5c: ignoring "all costs" makes the total cost 0, so neither the
 *   install cost (1 credit per ice already protecting the server, 8.5.11a)
 *   nor the rez cost (1.16.8) is paid.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts). Eli 1.0 is
 * a bioroid (rez cost 3); Enigma is not.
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
import { anyOrder } from "../../helpers/choices.js";
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HOWLER = "howler-1";
const WALL = "ice-wall-1";
const ELI = "eli-1-0-1";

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

/**
 * Test-local run walker: rez Howler when offered, break each bioroid
 * subroutine the Runner may (Eli 1.0's ends the run otherwise), and take
 * the passive step (continue, access, pass) until `until` holds. Throws
 * when a choice other than the breach opens first.
 */
function walk(s: GameState, until: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 150; i++) {
    if (until(s)) return s;
    if (optionIds(s).includes("breach")) {
      s = choose(s, "breach");
      continue;
    }
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened at ${s.timingKey}: ${optionIds(s).join(", ")}`,
      );
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === HOWLER) ??
      legal.find((a) => a.type === "break_bioroid_subroutine") ??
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

/**
 * HQ protected by Howler (outermost) and Ice Wall; the rest of `hq` in
 * HQ. The Runner runs HQ and the walk stops at Howler's subroutine.
 */
function toHowlerSub(hq: readonly string[]): GameState {
  let s = newGame({ hq: ["howler", "ice-wall", ...hq] });
  // Set directly: credits to rez Howler and to measure; not under test.
  s.corp.credits = 20;
  s = corpInstall(s, WALL, { ice: "hq" });
  s = corpInstall(s, HOWLER, { ice: "hq" });
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: "hq" });
  return walk(
    s,
    (x) => Boolean(x.pendingChoice) && !optionIds(x).includes("breach"),
  );
}

describe("Howler: install and rez bioroid ice directly inward, ignoring all costs (CR 8.5.15, 6.2.2c, 1.16.5c)", () => {
  it("offers only bioroid ice from HQ, installs it directly inward from Howler and rezzes it without the Corp paying credits (CR 8.5.15, 6.2.2c, 1.16.5c)", () => {
    let s = toHowlerSub(["eli-1-0", "enigma"]);
    // Enigma is not a bioroid: only Eli 1.0, or none.
    expect(optionIds(s)).toEqual(
      anyOrder([`choose-card:${ELI}`, "choose-cards-done"]),
    );
    const credits = s.corp.credits;
    s = choose(s, `choose-card:${ELI}`);
    if (optionIds(s).includes("install-dest:hq"))
      s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual([HOWLER, ELI, WALL]);
    expect(s.cards[ELI]!.rezzed).toBe(true);
    // Install cost 2 (two ice protect HQ) and rez cost 3, both ignored.
    expect(s.corp.credits).toBe(credits);
  });

  it("when the run ends, trashes Howler and derezzes the ice it installed, which stays in its position (printed text)", () => {
    let s = toHowlerSub(["eli-1-0"]);
    s = choose(s, `choose-card:${ELI}`);
    if (optionIds(s).includes("install-dest:hq"))
      s = choose(s, "install-dest:hq");
    s = walk(s, (x) => !x.run);
    expect(s.corp.discardPile).toContain(HOWLER);
    expect(s.servers.hq.ice).toEqual([ELI, WALL]);
    expect(s.cards[ELI]!.rezzed).toBe(false);
  });

  it('control: when the Corp installs nothing, Howler is not trashed when the run ends (printed text: "if you installed a piece of ice this way")', () => {
    let s = toHowlerSub(["eli-1-0"]);
    s = choose(s, "choose-cards-done");
    s = walk(s, (x) => !x.run);
    expect(s.servers.hq.ice).toEqual([HOWLER, WALL]);
    expect(s.corp.discardPile).not.toContain(HOWLER);
    expect(s.corp.hand).toContain(ELI);
  });

  it('installs and rezzes bioroid ice from Archives, without the Corp paying credits (printed text "from HQ or Archives", CR 1.16.5c)', () => {
    // Nine cards in HQ; after two installs the Corp discards down to five
    // in its discard phase (CR 5.6.3), the cards last added first: the
    // card drawn this turn, then Eli 1.0. Eli is then in Archives.
    let s = toHowlerSub([
      "enigma",
      "enigma",
      "enigma",
      "enigma",
      "enigma",
      "eli-1-0",
    ]);
    expect(s.corp.discardPile).toContain(ELI);
    expect(optionIds(s)).toContain(`choose-card:${ELI}`);
    const credits = s.corp.credits;
    s = choose(s, `choose-card:${ELI}`);
    if (optionIds(s).includes("install-dest:hq"))
      s = choose(s, "install-dest:hq");
    expect(s.servers.hq.ice).toEqual([HOWLER, ELI, WALL]);
    expect(s.cards[ELI]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });
});
