/**
 * Game Over: the Corp chooses the card type, the Runner decides card by card
 * whether to pay 3 credits to keep it, and icebreakers are never part of the
 * set. Expected values come from the printed text and the Comprehensive
 * Rules (v26.03) alone.
 *
 * - Game Over: "Play only if the Runner stole an agenda during their last
 *   turn. Choose a Runner card type. Trash all installed non-icebreaker
 *   cards of the chosen type. For each card that would be trashed this way,
 *   the Runner may pay 3[credit] to prevent that card from being trashed.
 *   Take 1 bad publicity."
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability carries
 *   out its effects and makes any choices required. If a player is specified
 *   to perform all or part of an effect, the specified player carries out
 *   that part of the effect and makes any choices required instead."
 * - CR 8.2.2a: "If a movement is replaced or prevented entirely or otherwise
 *   cannot be carried out, that movement does not take place".
 * - CR 9.12.2a: "If an effect acts on a set of cards for a single purpose,
 *   then the effect acts on all of those cards together simultaneously".
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 *
 * Set up by legal actions: the Corp installs Hostile Takeover in a new
 * remote, the Runner installs Corroder, Datasucker and Clot and steals it on
 * their turn, and the Corp plays Game Over on the next turn.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

const CORRODER = "corroder-1";
const DATASUCKER = "datasucker-1";
const CLOT = "clot-1";
const GAME_OVER = "game-over-1";
const AGENDA = "hostile-takeover-1";

/** The Corp's action on the turn after the Runner stole Hostile Takeover. */
function afterTheSteal(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "game-over"],
    grip: ["corroder", "datasucker", "clot"],
  });
  s = corpInstall(s, AGENDA, "new");
  const remote = serverOf(s, AGENDA);
  s = endTurn(s);
  s = runnerInstall(s, CORRODER);
  s = runnerInstall(s, DATASUCKER);
  s = runnerInstall(s, CLOT);
  s = act(s, { type: "basic_run", serverId: remote });
  s = passRun(s);
  expect(s.runner.scoreArea).toEqual([AGENDA]);
  s = endTurn(s);
  expect(s.timingKey).toBe("corp.takeAction");
  // The credits each player has are set, not earned: how they got them is
  // not what this test is about.
  s.corp.credits = 8;
  s.runner.credits = 4;
  return s;
}

const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe(
  "Game Over: the Runner may pay 3 credits for each non-icebreaker card of the chosen type (card text, CR 1.14.5, 8.2.2a, 9.12.2a)",
  { timeout: 60_000 },
  () => {
    it("with program chosen, Corroder is never offered; the Runner pays 3 to keep the first card offered and, at 1 credit, can only let the other be trashed; the Corp ends at 4 credits with 1 bad publicity", () => {
      let s = afterTheSteal();
      expect(s.corp.badPublicity ?? 0).toBe(0);
      s = play(s, GAME_OVER);
      expect(s.pendingChoice?.chooser, "the Corp chooses the card type").toBe(
        "corp",
      );
      expect(anyOrder(optionIds(s))).toEqual(
        anyOrder([
          "go-type:event",
          "go-type:hardware",
          "go-type:program",
          "go-type:resource",
        ]),
      );
      s = act(s, { type: "choose_option", optionId: "go-type:program" });

      // The first offer: the Runner, at 4 credits, may pay 3 or let it go.
      expect(s.pendingChoice?.chooser, "the Runner decides to prevent").toBe(
        "runner",
      );
      const first = optionIds(s);
      expect(first.join(" ")).not.toContain(CORRODER);
      const kept = [DATASUCKER, CLOT].find((id) =>
        first.includes(`go-prevent:${id}`),
      );
      expect(
        kept,
        `an offer to pay for Datasucker or Clot: ${first.join(", ")}`,
      ).toBeDefined();
      expect(anyOrder(first)).toEqual(
        anyOrder([`go-prevent:${kept}`, `go-trash:${kept}`]),
      );
      s = act(s, { type: "choose_option", optionId: `go-prevent:${kept}` });
      expect(s.runner.credits).toBe(1);

      // The second offer: at 1 credit only the trash remains.
      const other = kept === DATASUCKER ? CLOT : DATASUCKER;
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(optionIds(s)).toEqual([`go-trash:${other}`]);
      s = act(s, { type: "choose_option", optionId: `go-trash:${other}` });

      expect(s.pendingChoice).toBeNull();
      expect(s.cards[CORRODER]!.zone).toBe("runner:installed");
      expect(s.cards[kept!]!.zone).toBe("runner:installed");
      expect(s.cards[other]!.zone).toBe("runner:heap");
      expect(s.runner.discardPile).toEqual([other]);
      expect(s.runner.installed).toHaveLength(2);
      expect(s.runner.credits).toBe(1);
      expect(s.corp.credits).toBe(4);
      expect(s.corp.badPublicity).toBe(1);
      expect(s.cards[GAME_OVER]!.zone).toBe("corp:archives");
    });

    it("control: with resource chosen and no resource installed, nothing is trashed or offered, and the Corp still takes 1 bad publicity", () => {
      let s = afterTheSteal();
      s = play(s, GAME_OVER);
      s = act(s, { type: "choose_option", optionId: "go-type:resource" });
      expect(s.pendingChoice).toBeNull();
      for (const id of [CORRODER, DATASUCKER, CLOT]) {
        expect(s.cards[id]!.zone).toBe("runner:installed");
      }
      expect(s.runner.discardPile).toEqual([]);
      expect(s.runner.credits).toBe(4);
      expect(s.corp.credits).toBe(4);
      expect(s.corp.badPublicity).toBe(1);
    });
  },
);
