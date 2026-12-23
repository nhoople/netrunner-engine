/**
 * TL-rulings batch G2-7: an identity's influence limit is a deckbuilding
 * value only (CR 3.1.2), so switching to an identity with a lower limit
 * during the game does not make the game stop or refuse an action.
 *
 * CR 3.1.2: "Only identity cards have minimum deck sizes and influence
 * limits. These values do not apply during the game; instead, they determine
 * deckbuilding constraints for decks associated with that identity."
 * CR 1.5.4a: "A player may bring any number of additional Runner identity
 * cards along with their deck. These cards are kept in a pile outside the
 * game."
 * Rebirth: "Switch your identity with another identity from the same
 * faction. Remove Rebirth from the game instead of trashing it."
 * The Professor: Keeper of Knowledge prints influence limit 1; Kate "Mac"
 * McCaffrey: Digital Tinker prints 15. Both are shapers.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  cardsDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  endTurn,
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertCardsPinnedTag("v1.148.10");
});

function identityDef(s: GameState): string | undefined {
  return s.cards[s.runner.identityId]?.defId;
}

/** Kate's game, at the Runner's next action after Rebirth switched to The Professor. */
function afterRebirth(): GameState {
  // Out-of-faction influence in the deck: Rebirth 1, Desperado 3 x 2,
  // Corroder 2 x 2, Datasucker 1 = 12, under Kate's 15.
  let s = newGame({
    runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
    grip: ["rebirth", "desperado"],
    stack: ["desperado", "corroder", "corroder", "datasucker"],
  });
  // The extra identity the Runner brought, in the pile outside the game
  // from the start (CR 1.5.4a). newGame has no option for this pile, so it
  // is put there before the Runner's first turn.
  putCard(
    s,
    "the-professor-keeper-of-knowledge",
    "runner:outside-game-identities",
  );

  s = toRunnerAction(s);
  s = play(s, "rebirth-1");
  // Rebirth switches to "another identity from the same faction": The
  // Professor is the only one; if the engine asks, choose it.
  if (s.pendingChoice) s = pick(s, "professor");
  // On to the Runner's next action, past the paid ability window.
  return toRunnerAction(s);
}

describe("G2-7: The Professor's influence limit does not apply during the game (CR 3.1.2, 1.5.4a)", () => {
  it("Kate plays Rebirth and chooses The Professor (limit 1) with about 12 out-of-faction influence in her deck: the switch happens and play goes on (CR 3.1.2)", () => {
    let s = afterRebirth();
    expect(identityDef(s)).toBe("the-professor-keeper-of-knowledge");

    // Nothing ends the game: neither seat sees it over.
    expect(s.done).toBeFalsy();
    expect(getPublicView(s, "corp").done).toBe(false);
    expect(getPublicView(s, "runner").winner).toBe(null);

    // A later action with an out-of-faction card is not refused: Desperado
    // (criminal, influence 3) installs.
    expect(
      legalActions(s).some(
        (a) => a.type === "basic_install" && a.cardId === "desperado-1",
      ),
    ).toBe(true);
    s = runnerInstall(s, "desperado-1");
    expect(s.runner.installed).toContain("desperado-1");

    // And the game goes on into the Corp's next turn.
    s = endTurn(s);
    expect(s.done).toBeFalsy();
    expect(s.activeSide).toBe("corp");
    expect(identityDef(s)).toBe("the-professor-keeper-of-knowledge");
  });

  // TL-rulings finding: after Rebirth resolves it is in the heap, not
  // removed from the game; its printed "Remove Rebirth from the game instead
  // of trashing it" is not applied at the trash step, CR 8.6.7g, 1.2.1.
  it.skip("Rebirth is removed from the game instead of trashed (Rebirth's printed text; CR 8.6.7g, 4.9.2; filed, area 11)", () => {
    const s = afterRebirth();
    expect(s.cards["rebirth-1"]?.zone).toBe("removed-from-game");
    expect(s.removedFromGame).toContain("rebirth-1");
    expect(s.runner.discardPile).not.toContain("rebirth-1");
    // Removed-from-game cards are open information (CR 4.9.6): the Corp's
    // seat does not see Rebirth among the Runner's faceup heap.
    expect(getPublicView(s, "corp").opponent.discardPileFaceup).toHaveLength(0);
  });
});
