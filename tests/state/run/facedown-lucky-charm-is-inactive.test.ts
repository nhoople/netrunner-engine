/**
 * A Lucky Charm installed facedown is inactive, so it offers nothing when
 * Ice Wall's "End the run" resolves (CR 1.8.4a, 6.1.4, 6.9.6c).
 *
 * - CR 1.8.4a: "Facedown cards in the play area are also inactive."
 * - Hunting Grounds: "[trash]: Install the top 3 cards of your stack
 *   facedown."
 * - Lucky Charm: "[interrupt] → Remove this hardware from the game:
 *   Prevent a Corp card ability from ending the run. Use this ability only
 *   if you made a successful run on HQ this turn."
 * - Ice Wall: "[subroutine] End the run."
 * - CR 6.1.4: when the run ends, the game moves to the Run Ends Phase;
 *   CR 6.9.6c: a run that did not reach the Success Phase is unsuccessful.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts): the Corp
 * installs Ice Wall on R&D; the Runner installs Hunting Grounds, trashes it
 * to install the top 3 cards of the stack (Lucky Charm among them)
 * facedown, makes a successful run on HQ, and runs R&D, where the Corp
 * rezzes Ice Wall on approach. Only the facedown face keeps Lucky Charm
 * from working: the faceup case is in lucky-charm-prevents-end-the-run.test.ts.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { playRunToEnd } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const LUCKY_CHARM = "lucky-charm-1";
const ICE_WALL = "ice-wall-1";
const FACEDOWN = [LUCKY_CHARM, "armitage-codebusting-1", "sure-gamble-1"];

/** Whether the Runner is offered Lucky Charm or the choice to let the run end. */
function endTheRunOffered(s: GameState): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "accept_end_the_run" ||
      (a.type === "use_paid_ability" && a.cardId === LUCKY_CHARM),
  );
}

/**
 * The Runner's first turn up to their encounter with Ice Wall, rezzed on
 * approach, on their R&D run, after a successful run on HQ and with Lucky
 * Charm installed facedown by Hunting Grounds.
 */
function atIceWall(): GameState {
  let s = newGame({
    hq: ["ice-wall"],
    rd: ["hedge-fund", "beanstalk-royalties", "hedge-fund"],
    grip: ["hunting-grounds"],
    stack: ["lucky-charm", "armitage-codebusting", "sure-gamble"],
  });
  s = corpInstall(s, ICE_WALL, { ice: "rd" });
  s = endTurn(s);
  s = runnerInstall(s, "hunting-grounds-1");
  s = act(s, {
    type: "use_paid_ability",
    cardId: "hunting-grounds-1",
    abilityId: "hunting-grounds-install",
  });
  for (const id of FACEDOWN) {
    expect(s.cards[id]!.zone).toBe("runner:installed");
    expect(s.cards[id]!.faceup).toBe(false);
  }
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = passRun(s);
  expect(s.run).toBeNull();
  s = startRun(s, "rd", "encounter_ice", 0, { rez: [ICE_WALL] });
  expect(s.cards[ICE_WALL]!.rezzed).toBe(true);
  return s;
}

describe("A facedown Lucky Charm is inactive and cannot prevent End the run (CR 1.8.4a)", () => {
  it("Ice Wall's End the run ends the run at once, unsuccessful, with no prompt to the Runner, and Lucky Charm stays installed facedown (CR 1.8.4a, 6.1.4, 6.9.6c)", () => {
    const atIce = atIceWall();
    const stop = drive(atIce, (x) => !x.run || endTheRunOffered(x));
    expect(stop.run).toBeNull();
    expect(stop.pendingChoice ?? null).toBeNull();
    expect(endTheRunOffered(stop)).toBe(false);
    expect(stop.cards[LUCKY_CHARM]!.zone).toBe("runner:installed");
    expect(stop.cards[LUCKY_CHARM]!.faceup).toBe(false);
    const events: GameEvent[] = [];
    playRunToEnd(atIce, (e) => events.push(...e));
    expect(events).toEqual(
      expect.arrayContaining([
        { kind: "declare_run_unsuccessful", server: "rd" },
        { kind: "end_run", server: "rd", outcome: "unsuccessful" },
      ]),
    );
    const kinds = events.map((e) => e.kind);
    expect(kinds).not.toContain("access_card");
    expect(kinds).not.toContain("declare_run_successful");
  });
});
