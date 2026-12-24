/**
 * Mindscaping's damage mode counts the Runner's tags, up to 3 (area 9,
 * damage; written from the rules and the printed text alone).
 *
 * Mindscaping: "Resolve 1 of the following: Gain 4[credit] and draw 2 cards.
 * Add 1 card from HQ to the top of R&D. / Do X net damage. X is equal to the
 * number of tags the Runner has, up to 3."
 *
 * Its rulings: with no tags the Corp may still choose the damage, and does
 * 0; "up to" limits how large X can be, and the Corp must do X damage.
 * CR 10.4.2a: each point of net damage trashes 1 card from the grip.
 * CR 9.12.2b: an amount of 0 does not take place at all.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, newGame, play } from "../../helpers/game.js";

/** What the Runner sees of their own tags, hand size, grip and heap. */
function runnerSees(s: GameState) {
  const self = getPublicView(s, "runner").self;
  return {
    tags: self.tags,
    coreDamage: self.coreDamage,
    maxHandSize: self.maxHandSize,
    handCount: self.handCount,
    heapCount: self.discardPile.length,
  };
}

describe("Mindscaping's damage mode: 1 net damage for each tag, at most 3 (CR 1.2.1, 10.4.2a)", () => {
  it.each([
    { tags: 0, damage: 0 },
    { tags: 2, damage: 2 },
    { tags: 3, damage: 3 },
    { tags: 5, damage: 3 },
  ])(
    "with $tags tags the Runner suffers $damage net damage and keeps their tags (CR 9.12.2b, 10.4.2a)",
    ({ tags, damage }) => {
      let s = newGame({
        hq: ["mindscaping"],
        grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
      });
      // How the Runner got the tags is not what this test is about.
      s.runner.tags = tags;
      const was = runnerSees(s);
      expect(was).toMatchObject({ tags, handCount: 5 });
      const { credits, handCount } = getPublicView(s, "corp").self;
      s = play(s, "mindscaping-1");
      s = act(s, { type: "choose_option", optionId: "net-tags" });
      expect(runnerSees(s)).toEqual({
        ...was,
        handCount: was.handCount - damage,
        heapCount: was.heapCount + damage,
      });
      // The play cost only: the other mode's credits and cards do not come.
      const corp = getPublicView(s, "corp").self;
      expect(corp.credits).toBe(credits - 2);
      expect(corp.handCount).toBe(handCount - 1);
      expect(s.pendingChoice).toBeNull();
    },
  );
});
