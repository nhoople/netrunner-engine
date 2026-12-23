/**
 * A choice whose source is a facedown (unrezzed) installed Corp card, open
 * outside any access, is shown to a spectator as open: what the card is
 * stays hidden, but that a choice is open does not.
 *
 * CR 10.2.2a: "facedown cards in play" are hidden information. CR 10.2.3a:
 * open information is "any information about the game, game state, cards,
 * or abilities that is available to both players"; that an installed card
 * is there is available to both players, and the game stopping for a
 * player's choice is something both players see. A spectator sees open
 * information.
 *
 * Printed text:
 * - Zaibatsu Loyalty (asset): "[interrupt] → When a card would be exposed,
 *   you may rez this asset." The ability works while it is facedown and
 *   unrezzed (it rezzes itself).
 * - Infiltration (event): "Gain 2[credit] or expose 1 card."
 *
 * The Corp installs Zaibatsu Loyalty and PAD Campaign facedown in two
 * remotes; the Runner plays Infiltration and exposes one of them. Nothing
 * is accessed (CR 7.1).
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
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ZAIBATSU = "zaibatsu-loyalty-1";
const PAD = "pad-campaign-1";

function option(s: GameState, test: (id: string) => boolean): Action {
  const a = legalActions(s).find(
    (x) => x.type === "choose_option" && test(x.optionId),
  );
  if (!a) throw new Error(`no such option at ${s.timingKey}`);
  return a;
}

/**
 * Zaibatsu Loyalty and PAD Campaign facedown in two remotes; the Runner
 * plays Infiltration, chooses to expose, and picks `target`. Returns the
 * state after the pick.
 */
function expose(target: string): GameState {
  let s = newGame({
    hq: ["zaibatsu-loyalty", "pad-campaign"],
    grip: ["infiltration"],
  });
  s = corpInstall(s, ZAIBATSU, "new");
  s = corpInstall(s, PAD, "new");
  s = toRunnerAction(s);
  s = play(s, "infiltration-1");
  s = act(
    s,
    option(s, (id) => id === "expose"),
  );
  return act(
    s,
    option(s, (id) => id.includes(target)),
  );
}

describe("A choice from a facedown installed Corp card outside any access is open to a spectator (CR 10.2.2a, 10.2.3a)", () => {
  for (const [target, what] of [
    [PAD, "another facedown card"],
    [ZAIBATSU, "Zaibatsu Loyalty itself"],
  ] as const) {
    it(`control: when the Runner exposes ${what}, the Corp is asked, outside any run, and may rez the facedown Zaibatsu Loyalty (Zaibatsu Loyalty)`, () => {
      const s = expose(target);
      expect(getPublicView(s, "corp").run).toBeNull();
      const choices = legalActions(s).filter((a) => a.type === "choose_option");
      expect(choices.length).toBeGreaterThan(0);
      // One of the Corp's options rezzes Zaibatsu Loyalty: the spectator
      // then sees it faceup in its remote.
      const rezzedTitles = choices.map((a) =>
        getPublicView(act(s, a), "spectator")
          .servers.flatMap((x) => x.root)
          .filter((c) => c.rezzed)
          .map((c) => c.title),
      );
      expect(rezzedTitles).toContainEqual(["Zaibatsu Loyalty"]);
    });

    it(`exposing ${what}: the spectator's view shows the Corp's pending choice, at the real step (CR 10.2.3a)`, () => {
      const s = expose(target);
      const view = getPublicView(s, "spectator");
      expect(view.pendingChoice, "pending choice").not.toBeNull();
      expect(view.timingKey).toBe(s.timingKey);
      expect(view.timingKey.startsWith("access.")).toBe(false);
    });
  }
});
