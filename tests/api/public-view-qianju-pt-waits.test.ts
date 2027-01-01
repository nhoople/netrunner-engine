/**
 * What `getPublicView` (`src/api/library.ts`) shows of Qianju PT waiting to
 * prevent a tag: "When your turn begins, you may lose [click]. If you do, the
 * first time you would take tags from now until your next turn begins, prevent
 * 1 tag." Both players saw the Runner lose the [click], and what it did is
 * open information (CR 10.2.3a), so every viewer is shown that it waits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  declineOffer,
  endTurn,
  newGame,
  play,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** What the Corp, the Runner and a spectator are shown. */
const shown = (s: GameState): number[] =>
  (["corp", "runner", "spectator"] as const).map(
    (viewer) => getPublicView(s, viewer).tagsPreventedNextTime,
  );

/** The Runner's second turn begins with Qianju PT installed. */
function turnBegins(): GameState {
  // Paparazzi makes the Runner tagged with no tag to remove, so Big Brother
  // ("Play only if the Runner is tagged.") may be played on the Corp's turn.
  const s = newGame({ hq: ["big-brother"], grip: ["qianju-pt", "paparazzi"] });
  s.runner.credits = 20; // installing the cards is not the subject
  return toTurnBeginChoice(
    runnerInstall(
      runnerInstall(toRunnerAction(endTurn(s)), "qianju-pt-1"),
      "paparazzi-1",
    ),
    "runner",
  );
}

describe("every seat sees that Qianju PT waits to prevent a tag (CR 10.2.3a)", () => {
  it("nothing waits until the Runner loses the click; then 1 tag does, for the Corp, the Runner and a spectator", () => {
    const at = turnBegins();
    expect(shown(at)).toEqual([0, 0, 0]);
    expect(shown(takeOffer(at))).toEqual([1, 1, 1]);
    expect(shown(declineOffer(at))).toEqual([0, 0, 0]);
  });

  it("nothing waits any more once it has prevented a tag (CR 9.9.5a)", () => {
    let s = toCorpAction(endTurn(toRunnerAction(takeOffer(turnBegins()))));
    expect(shown(s)).toEqual([1, 1, 1]);
    s = toCorpAction(play(s, "big-brother-1"));
    expect(s.runner.tags).toBe(1);
    expect(shown(s)).toEqual([0, 0, 0]);
  });

  it("nothing waits any more when the Runner's next turn begins", () => {
    const s = toRunnerAction(takeOffer(turnBegins()));
    expect(shown(toTurnBeginChoice(endTurn(s), "runner"))).toEqual([0, 0, 0]);
  });
});
