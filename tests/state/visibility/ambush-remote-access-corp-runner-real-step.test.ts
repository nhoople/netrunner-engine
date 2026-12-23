/**
 * The Corp and the Runner both see a facedown ambush accessed in a remote,
 * and the Corp's choice it opens, at the step where it really is.
 *
 * CR 7.1.2: "While the Runner is accessing a card, the Runner is allowed to
 * look at that card, even if it would normally not be visible to them.
 * While the Runner is accessing a card, the Corp is allowed to look at it
 * as well, except when the card is being accessed from R&D." CR 7.2.1 (and
 * the appendix, 11.6_1): "The card is accessed. Conditions related to
 * accessing this card are met." The ambush's "when accessed" ability opens
 * its choice there, before the Runner's mid-access step (CR 7.2.2, 11.6_2).
 *
 * Printed text:
 * - Snare! (asset): "When the Runner accesses this asset anywhere except in
 *   Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and
 *   do 3 net damage."
 * - Ganked! (upgrade): "When the Runner accesses this upgrade, you may
 *   trash it to choose a rezzed piece of ice protecting this server. The
 *   Runner encounters that ice."
 *
 * So while the Corp's choice is open, the Corp's and the Runner's views
 * each hold that choice and show the real step, 11.6_1 "The card is
 * accessed.", not the later mid-access step. (A spectator's view of the
 * same run is covered by ambush-remote-access-spectator-same-steps.)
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
  corpInstall,
  newGame,
  passRun,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const X = "ambush-card";

/**
 * `defId` installed facedown (unrezzed) in a new remote; the Runner runs it
 * and the run is walked passively until the first choice opens.
 */
function accessed(defId: string): GameState {
  // Cards in the grip, so Snare!'s 3 net damage would not flatline.
  let s = newGame({ grip: ["sure-gamble", "sure-gamble", "sure-gamble"] });
  // Set directly: enough for Snare!'s 4[credit]; how the Corp came by them
  // is not what the test is about.
  s.corp.credits = 10;
  putCard(s, defId, "corp:hq", { id: X });
  s = corpInstall(s, X, "new");
  const server = serverOf(s, X);
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: server });
  return passRun(s);
}

/** The Corp's options listed as legal moves now. */
function corpOptions(s: GameState): number {
  return legalActions(s).filter((a) => a.type === "choose_option").length;
}

describe("An ambush accessed facedown in a remote: the Corp and the Runner see the Corp's choice at the step 'The card is accessed' (CR 7.1.2, 7.2.1, 11.6_1)", () => {
  for (const [defId, title] of [
    ["snare", "Snare!"],
    ["ganked", "Ganked!"],
  ] as const) {
    it(`control: accessing a facedown ${title} in a remote opens the Corp's "you may" choice, two options (${title})`, () => {
      const s = accessed(defId);
      expect(s.run, "the run is still in progress").not.toBeNull();
      expect(corpOptions(s)).toBe(2);
    });

    for (const viewer of ["corp", "runner"] as const) {
      it(`${title}: the ${viewer}'s view holds the Corp's choice and shows the real step 11.6_1 "The card is accessed.", not the mid-access step (CR 7.1.2, 7.2.1)`, () => {
        const s = accessed(defId);
        const view = getPublicView(s, viewer);
        expect(view.pendingChoice, "pending choice").not.toBeNull();
        expect(view.pendingChoice?.options).toHaveLength(2);
        expect(view.timingKey).toBe(s.timingKey);
        expect(view.timingKey).toBe("access.cardAccessed");
        expect(view.timing.stepNumber).toBe("11.6_1");
        expect(view.timing.label).toBe("The card is accessed.");
      });
    }
  }
});
