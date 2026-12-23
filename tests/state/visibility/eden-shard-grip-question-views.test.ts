/**
 * Eden Shard's question on a successful run on R&D does not tell the Corp
 * or a spectator that the Runner holds the Shard.
 *
 * Eden Shard: "Whenever you make a successful run on R&D, instead of
 * breaching R&D, you may install this resource from your grip, ignoring
 * all costs." The ability works from the grip (CR 9.1.8b). The cards in
 * the grip are hidden information (CR 10.2.2a), which the Corp may not
 * learn without a game effect or rule (CR 10.2.2b): whether the game
 * stops to ask the Runner, and what it shows while it does, must look the
 * same to the Corp and a spectator whether the grip holds the Shard or
 * another card, up to the Runner's answer.
 *
 * When a card says the grip is revealed, it is open information
 * (CR 10.2.3b): Harishchandra Ent.: Where You're the Star, "While the
 * Runner is tagged, they play with the grip revealed."
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). The two games
 * of a comparison differ only in the definition of one grip card, given
 * the same id (`grip-card`) in both: Eden Shard in one, Sure Gamble in the
 * other.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { act, newGame, toRunnerAction } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const GRIP_CARD = "grip-card";
const SHARD = "eden-shard";
const OTHER = "sure-gamble";

/** The Runner's first action, with `gripDef` (as `grip-card`) in the grip. */
function build(gripDef: string): GameState {
  const s = newGame();
  putCard(s, gripDef, "runner:grip", { id: GRIP_CARD });
  return toRunnerAction(s);
}

/**
 * One move as the match host takes it: the action alone, with no test
 * driver answering a question the engine leaves open afterwards.
 */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

const PASSIVE: Action["type"][] = ["continue_run", "pass_window"];

/**
 * Run on R&D from `s` with no ice in the way, taking the passive step at
 * each point, and return `viewer`'s view at each point until a choice of
 * the Runner opens (their answer is not taken) or the breach begins.
 */
function viewsToAnswer(s: GameState, viewer: Viewer): PublicView[] {
  s = hostStep(s, { type: "basic_run", serverId: "rd" });
  const views = [getPublicView(s, viewer)];
  for (let step = 0; step < 20; step++) {
    if (s.pendingChoice?.chooser === "runner") break;
    if (!s.run || s.timingKey.startsWith("breach.")) break;
    const legal = legalActions(s);
    const next = PASSIVE.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!next) break;
    s = hostStep(s, next);
    views.push(getPublicView(s, viewer));
  }
  return views;
}

describe("Eden Shard's question on a successful run on R&D (CR 10.2.2a, 10.2.2b, 9.1.8b)", () => {
  for (const viewer of ["corp", "spectator"] as const) {
    it(`the ${viewer} sees the same run whether the grip holds Eden Shard or another card, up to the Runner's answer (CR 10.2.2b)`, () => {
      const withShard = viewsToAnswer(build(SHARD), viewer);
      const withOther = viewsToAnswer(build(OTHER), viewer);
      expect(withShard).toEqual(withOther);
    });
  }

  it("control: the Runner is asked whether to install Eden Shard instead of breaching (Eden Shard)", () => {
    let s = build(SHARD);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = act(s, { type: "continue_run" });
    expect(s.run?.successful).toBe(true);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.length).toBe(2);
  });

  for (const viewer of ["corp", "spectator"] as const) {
    it(`control: with the grip revealed by Harishchandra Ent., the ${viewer} sees Eden Shard in the grip on the successful run (CR 10.2.3b)`, () => {
      const revealed = (gripDef: string) => {
        let s = newGame({
          corpIdentity: "harishchandra-ent-where-youre-the-star",
          grip: [gripDef],
        });
        s = toRunnerAction(s);
        // The Runner is tagged; how the tag was given is not what this
        // test is about.
        s.runner.tags = 1;
        s = act(s, { type: "basic_run", serverId: "rd" });
        s = act(s, { type: "continue_run" });
        expect(s.run?.successful).toBe(true);
        return engineIdView(s, viewer).opponent.revealedHand;
      };
      expect(revealed(SHARD)).toContain(`${SHARD}-1`);
      expect(revealed(OTHER)).toContain(`${OTHER}-1`);
      expect(revealed(OTHER)).not.toContain(`${SHARD}-1`);
    });
  }
});
