/**
 * Jacking out by a card's effect is the same jack out as the basic one
 * (CR 6.1.5, 6.9.4c, 6.9.6), so "whenever you jack out" abilities fire on
 * it, and a "cannot jack out" effect stops it (CR 1.2.2, 1.16.1b). Written
 * from the rules and the printed text alone (TL-backfill-6), each game set
 * up by legal moves (tests/helpers/game.ts):
 * - Au Revoir: "Gain 1[credit] whenever you jack out."
 * - Ancestral Imager (agenda, scored): "Whenever the Runner jacks out, do 1
 *   net damage."
 * - Flip Switch: "Use this hardware only during your turn. [trash]: Jack
 *   out."
 * - Lionsmane: "[subroutine] Do 2 net damage. [subroutine] Do 2 net damage
 *   unless the Runner pays 3[credit]. [subroutine] Do 2 net damage unless
 *   the Runner jacks out."
 * - Whirlpool: "[subroutine] The Runner cannot jack out for the remainder of
 *   this run. Trash Whirlpool."
 *
 * CR 6.1.5: "Jacking out is the process by which a Runner voluntarily ends a
 * run. Jacking out follows the usual process for ending the run as described
 * in section 6.1.4." CR 1.16.11b: "[instructions] unless [player] [cost]
 * ... If the indicated player pays the indicated cost, the indicated
 * instructions are not resolved." CR 1.16.1b: "If a static ability ... would
 * prevent the steps of paying a cost from being carried out if they were
 * performed as an effect, that cost cannot be paid."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const IMAGER = "ancestral-imager-1";
const AU_REVOIR = "au-revoir-1";
const FLIP = "flip-switch-1";
const ICE_WALL = "ice-wall-1";
const LIONSMANE = "lionsmane-1";
const WHIRLPOOL = "whirlpool-1";

/**
 * The Corp scores Ancestral Imager over two turns, the Runner installs Au
 * Revoir and Flip Switch, and the Corp installs `ice` protecting HQ (the
 * first one innermost). Returns the state at the Runner's first action of
 * their second turn.
 */
function board(ice: readonly string[]): GameState {
  let s = newGame({
    hq: ["ancestral-imager", ...ice.map((id) => id.replace(/-1$/, ""))],
    grip: [
      "au-revoir",
      "flip-switch",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  s = corpInstall(s, IMAGER, "new");
  s = advance(s, IMAGER);
  s = advance(s, IMAGER);
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, AU_REVOIR);
  s = runnerInstall(s, FLIP);
  s = toCorpAction(endTurn(s));
  // Set directly: enough for the advance and the ice; how the Corp got the
  // credits is not what this test is about.
  s.corp.credits = 20;
  s = advance(s, IMAGER);
  s = score(s, IMAGER);
  // The default Corp identity's "when you score" offer: the Corp declines.
  s = act(s, { type: "choose_option", optionId: "decline" });
  expect(s.corp.scoreArea).toContain(IMAGER);
  for (const id of ice) s = corpInstall(s, id, { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  // Set directly: enough to pay Lionsmane's 3[credit]; how the Runner got
  // the credits is not what this test is about.
  s.runner.credits = 10;
  return s;
}

function runIsOver(s: GameState): boolean {
  return getPublicView(s, "runner").run === null;
}

/** Pass priority until a choice opens or the encounter ends. */
function passToChoice(s: GameState): GameState {
  for (let i = 0; i < 20 && !s.pendingChoice; i++) {
    if (s.run?.phase !== "encounter_ice") break;
    s = act(s, { type: "pass_window" });
  }
  return s;
}

describe("Whenever-you-jack-out abilities fire on every jack out (CR 6.1.5, 6.9.4c)", () => {
  it("control: a basic jack out after passing ice gives Au Revoir's 1[credit] and Ancestral Imager's 1 net damage (CR 6.9.4c)", () => {
    let s = board([ICE_WALL]);
    s = startRun(s, "hq", "movement", 0, { step: "run.jackOutWindow" });
    expect(legalActions(s)).toContainEqual({ type: "jack_out" });
    const before = s;
    s = act(s, { type: "jack_out" });
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.credits).toBe(before.runner.credits + 1);
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
    expect(s.runner.discardPile.length).toBe(
      before.runner.discardPile.length + 1,
    );
  });

  it("Flip Switch's jack out gives Au Revoir's 1[credit] and Ancestral Imager's 1 net damage (CR 6.1.5)", () => {
    let s = board([ICE_WALL]);
    s = startRun(s, "hq", "approach_ice", 0);
    const before = s;
    s = act(s, {
      type: "use_paid_ability",
      cardId: FLIP,
      abilityId: "flip-switch-jack-out",
    });
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.discardPile).toContain(FLIP);
    expect(s.runner.credits).toBe(before.runner.credits + 1);
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
    // Flip Switch and the card the net damage trashed.
    expect(s.runner.discardPile.length).toBe(
      before.runner.discardPile.length + 2,
    );
  });

  it("when the Runner jacks out for Lionsmane's third subroutine, its damage is not done and Au Revoir and Ancestral Imager fire (CR 1.16.11b, 6.1.5)", () => {
    let s = board([LIONSMANE]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [LIONSMANE] });
    s = passToChoice(s);
    // The second subroutine: the Runner pays 3[credit].
    expect(optionIds(s)).toContain("unless-pay");
    s = act(s, { type: "choose_option", optionId: "unless-pay" });
    // The third subroutine: the Runner jacks out.
    expect(s.pendingChoice).not.toBeNull();
    expect(runIsOver(s)).toBe(false);
    const before = s;
    s = act(s, { type: "choose_option", optionId: "unless-pay" });
    expect(runIsOver(s)).toBe(true);
    expect(s.runner.credits).toBe(before.runner.credits + 1);
    // Only Ancestral Imager's 1 net damage, not the subroutine's 2.
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 1);
  });
});

describe("A 'cannot jack out' effect stops a jack out an effect asks for (CR 1.2.2, 1.16.1b)", () => {
  it("after Whirlpool, the Runner cannot jack out to stop Lionsmane's third subroutine: it does 2 net damage, the run goes on, and no jack-out ability fires (CR 1.16.1b)", () => {
    let s = board([LIONSMANE, WHIRLPOOL]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [WHIRLPOOL] });
    // Whirlpool's subroutine resolves; the Runner goes on to Lionsmane.
    s = walkUntil(
      s,
      (x) =>
        x.run?.phase === "encounter_ice" &&
        x.run.encounter?.iceId === LIONSMANE,
      LIONSMANE,
    );
    s = passToChoice(s);
    expect(optionIds(s)).toContain("unless-pay");
    const before = s;
    // The second subroutine: the Runner pays 3[credit].
    s = act(s, { type: "choose_option", optionId: "unless-pay" });
    // The third subroutine offers no jack out: its damage is done.
    expect(s.pendingChoice).toBeNull();
    expect(runIsOver(s)).toBe(false);
    expect(s.runner.credits).toBe(before.runner.credits - 3);
    expect(s.runner.hand.length).toBe(before.runner.hand.length - 2);
  });

  it("after Whirlpool, Flip Switch does not end the run: the Runner cannot jack out (CR 1.2.2)", () => {
    let s = board([ICE_WALL, WHIRLPOOL]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [WHIRLPOOL] });
    s = walkUntil(s, (x) => x.run?.phase === "approach_ice");
    expect(s.cards[WHIRLPOOL]!.zone).toBe("corp:archives");
    const before = s;
    const flip = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === FLIP &&
        a.abilityId === "flip-switch-jack-out",
    );
    if (flip) s = act(s, flip);
    expect(runIsOver(s)).toBe(false);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.hand.length).toBe(before.runner.hand.length);
  });

  it("after Whirlpool, the basic jack out is not offered after passing the next ice (CR 1.2.2, 6.9.4c)", () => {
    let s = board([ICE_WALL, WHIRLPOOL]);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [WHIRLPOOL] });
    s = walkUntil(s, (x) => x.run?.phase === "approach_ice");
    s = walkUntil(s, (x) => x.timingKey === "run.jackOutWindow");
    expect(legalActions(s)).not.toContainEqual({ type: "jack_out" });
  });
});

/**
 * Walk the run on, passing every window and rezzing `rez` when it is
 * approached, until `stop` holds.
 */
function walkUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  rez?: string,
): GameState {
  for (let i = 0; i < 40; i++) {
    if (stop(s)) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === rez) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error(`the stop was not reached (at ${s.timingKey})`);
}
