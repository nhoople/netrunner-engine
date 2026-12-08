/**
 * End of the Line: "As an additional cost to play this operation, remove 1
 * tag. Do 4 meat damage."
 *
 * An additional cost is paid along with the regular cost to initiate the
 * effect (CR 1.16.10). If a player cannot pay all the costs at once, they
 * pay none of them and the effect cannot occur (CR 1.16.10b). With no tag on
 * the Runner, the Corp cannot remove 1 tag, so End of the Line cannot be
 * played: no click or credit is spent, no meat damage is done, and the card
 * stays in HQ. With a tag, the Corp plays it: the tag is removed and the
 * Runner takes 4 meat damage.
 *
 * Written from the rules and the printed text alone (test-writer agent).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import { playToRunnerAction, putCard } from "../../helpers/setup.js";
import { toCorpTurn } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

const EOTL = "eotl";

/**
 * The Corp's first action of its second turn, with End of the Line in HQ
 * and four Sure Gambles plus the default card in the grip (five cards: the
 * Runner's maximum hand size, so no discard, and 4 meat damage
 * does not flatline the Runner), reached by legal moves. The Runner's tags
 * are set directly: how the tag got there is not what this test is about.
 */
function corpActionWithTags(tags: number): GameState {
  let s = createInitialState();
  putCard(s, "end-of-the-line", "corp:hq", { id: EOTL });
  for (let i = 0; i < 4; i++) putCard(s, "sure-gamble", "runner:grip");
  s = toCorpTurn(playToRunnerAction(s));
  expect(s.timingKey).toBe("corp.takeAction");
  expect(s.activeSide).toBe("corp");
  expect(s.cards[EOTL]!.zone).toBe("corp:hq");
  expect(s.corp.clicks).toBeGreaterThan(0);
  expect(s.corp.credits).toBeGreaterThanOrEqual(3);
  // Setup: the tag count is a number in the Runner's pool (see above).
  s.runner.tags = tags;
  return s;
}

function playsEotl(s: GameState): boolean {
  return legalActions(s).some(
    (a) => a.type === "play_operation" && a.cardId === EOTL,
  );
}

describe("End of the Line's additional cost of removing 1 tag (CR 1.16.10, 1.16.10b)", () => {
  it("End of the Line is not a legal play when the Runner has no tag to remove (CR 1.16.10b)", () => {
    const s = corpActionWithTags(0);
    expect(
      playsEotl(s),
      "play_operation End of the Line offered with 0 tags",
    ).toBe(false);
  });

  it("an attempt to play End of the Line with no tag to remove is refused (CR 1.16.10b)", () => {
    const s = corpActionWithTags(0);
    const result = applyAction(s, { type: "play_operation", cardId: EOTL });
    expect(result.ok, "play_operation End of the Line with 0 tags").toBe(false);
  });

  it("with no tag to remove, nothing happens: no click or credit spent, no meat damage, the card stays in HQ (CR 1.16.10b)", () => {
    const s = corpActionWithTags(0);
    const before = snapshot(s);
    const result = applyAction(s, { type: "play_operation", cardId: EOTL });
    const after = result.ok ? passIdle(result.state) : s;
    expect(after.corp.clicks, "Corp clicks").toBe(before.corp.clicks);
    expect(after.corp.credits, "Corp credits").toBe(before.corp.credits);
    expect(after.runner.hand.length, "Runner grip size").toBe(
      before.runner.hand.length,
    );
    expect(after.runner.discardPile.length, "Runner heap size").toBe(
      before.runner.discardPile.length,
    );
    expect(after.runner.tags, "Runner tags").toBe(0);
    expect(after.cards[EOTL]!.zone, "End of the Line's zone").toBe("corp:hq");
    expect(after.corp.hand, "HQ").toContain(EOTL);
  });

  it("control: with a tag, End of the Line is played, the tag is removed and the Runner takes 4 meat damage (CR 1.16.10)", () => {
    const s = corpActionWithTags(1);
    expect(playsEotl(s), "play_operation End of the Line with 1 tag").toBe(
      true,
    );
    const before = snapshot(s);
    const result = applyAction(s, { type: "play_operation", cardId: EOTL });
    expect(result.ok, "play_operation End of the Line with 1 tag").toBe(true);
    if (!result.ok) return;
    const after = passIdle(result.state);
    expectStateDelta(before, after, {
      "runner.tags": -1,
      "runner.hand.length": -4,
      "runner.discardPile.length": 4,
      "corp.credits": -3,
      "corp.clicks": -1,
      [`cards.${EOTL}.zone`]: { from: "corp:hq", to: "corp:archives" },
    });
  });
});
