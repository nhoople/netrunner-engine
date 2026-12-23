/**
 * Ansel 1.0's third subroutine: "The Runner cannot steal or trash Corp cards
 * for the remainder of this run."
 * Carnivore: "Access, once per turn → Trash 2 cards from your grip: Trash
 * the card you are accessing."
 *
 * CR 1.2.2: "If a rule or ability directs something to happen, but another
 * effect states that it cannot happen, the 'cannot' ability takes
 * precedence." Official ruling (2021-10-11): the Runner cannot use Carnivore
 * if the last subroutine on Ansel 1.0 resolved earlier in the run: "That
 * subroutine prohibits the Runner from trashing cards they access in any
 * way, not just by using the basic trash ability."
 *
 * The control is the same board where the Corp leaves Ansel unrezzed, so no
 * subroutine resolves: Carnivore trashes the accessed card.
 *
 * Set up by legal moves (tests/helpers/game.ts): Ansel 1.0 protects a remote
 * holding a PAD Campaign; the Corp rezzes it when the Runner approaches.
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
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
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

const PAD = "pad-campaign-1";
const ANSEL = "ansel-1-0-1";
const CARNIVORE = "carnivore-1";
const CORRODER = "corroder-1";
const GRIP_COST = ["sure-gamble-1", "sure-gamble-2"];

/**
 * Ansel 1.0 protects a remote with a PAD Campaign; the Runner installs
 * Carnivore and Corroder, keeps 2 Sure Gambles, and runs the remote. When
 * `rezAnsel`, the Corp rezzes Ansel, the Runner breaks nothing, the Corp
 * trashes Corroder with the first subroutine and installs nothing with the
 * second, and the third resolves. Returns the state at the access of the PAD
 * Campaign, before any window is passed.
 */
function accessPad(rezAnsel: boolean): GameState {
  let s = newGame({
    hq: ["pad-campaign", "ansel-1-0"],
    grip: ["carnivore", "corroder", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, PAD, "new");
  const server = serverOf(s, PAD);
  s = corpInstall(s, ANSEL, { ice: server });
  s = toRunnerAction(endTurn(s));
  expect(s.corp.credits).toBeGreaterThanOrEqual(6);
  // Set directly: enough to install the rig; how the Runner got the credits
  // is not what this test is about.
  s.runner.credits = 20;
  s = runnerInstall(s, CARNIVORE);
  s = runnerInstall(s, CORRODER);
  s = rezAnsel
    ? startRun(s, server, "encounter_ice", 0, { rez: [ANSEL] })
    : startRun(s, server, "breach", null);
  if (rezAnsel) {
    expect(s.cards[ANSEL]!.rezzed).toBe(true);
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      const legal = legalActions(s);
      const trashCorroder = legal.find(
        (a) => a.type === "choose_trash_program" && a.cardId === CORRODER,
      );
      if (trashCorroder) {
        s = act(s, trashCorroder);
      } else if (s.pendingChoice) {
        // The second subroutine: the Corp installs nothing.
        s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
      } else {
        s = act(
          s,
          legal.find((a) => a.type === "continue_run") ??
            legal.find((a) => a.type === "pass_window")!,
        );
      }
    }
    expect(s.cards[CORRODER]!.zone).toBe("runner:heap");
  }
  expect(s.run?.breaching).toBeTruthy();
  const accessed = applyAction(s, { type: "access_card", cardId: PAD });
  if (!accessed.ok) throw new Error(accessed.error);
  return accessed.state;
}

describe("Ansel 1.0's 'cannot trash' stops Carnivore's trash (CR 1.2.2)", () => {
  it("after Ansel 1.0's third subroutine resolves, Carnivore cannot trash the accessed PAD Campaign (CR 1.2.2)", () => {
    const s = accessPad(true);
    expect(legalActions(s)).not.toContainEqual({
      type: "access_trash_from_grip",
    });
    expect(applyAction(s, { type: "access_trash_from_grip" }).ok).toBe(false);
    const after = toRunnerAction(s);
    expect(after.cards[PAD]!.zone).toBe(s.cards[PAD]!.zone);
    for (const id of GRIP_COST) expect(after.runner.hand).toContain(id);
  });

  it("control: with Ansel 1.0 left unrezzed, Carnivore trashes the accessed PAD Campaign for 2 grip cards (CR 7.1.4)", () => {
    let s = accessPad(false);
    expect(legalActions(s)).toContainEqual({ type: "access_trash_from_grip" });
    s = act(s, { type: "access_trash_from_grip" });
    for (const id of GRIP_COST) {
      if (s.pendingChoice && s.runner.hand.includes(id)) {
        s = act(s, { type: "choose_option", optionId: `cost-card:${id}` });
      }
    }
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    for (const id of GRIP_COST) expect(s.runner.discardPile).toContain(id);
  });
});
