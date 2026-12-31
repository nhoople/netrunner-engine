/**
 * Short-game setup from card data for integration tests / library hosts.
 */
import { emptyGameState } from "../state/setupAndEnd/createGame.js";
import type { CardInstance } from "../state/types/card.js";
import type { GameConfig, GameState } from "../state/types/game.js";
import { instantiateCard } from "./instantiateCard.js";

/**
 * Scripted short game: Corp has Hedge Fund + Send a Message + Ice Wall;
 * Runner has Sure Gamble + Marjanah. Agenda points to win = 3.
 */
export function createShortGameState(
  config: Partial<GameConfig> = {},
): GameState {
  const cards: Record<string, CardInstance> = {};
  const put = (c: CardInstance) => {
    cards[c.id] = c;
  };

  put(
    instantiateCard(
      "haas-bioroid-precision-design",
      "corp-id",
      "corp:identity",
    ),
  );
  const runnerId = instantiateCard(
    "the-catalyst-convention-breaker",
    "runner-id",
    "runner:identity",
  );
  runnerId.link = 0;
  put(runnerId);

  put(instantiateCard("hedge-fund", "corp-hedge", "corp:rd"));
  put(instantiateCard("send-a-message", "corp-agenda", "corp:rd"));
  put(instantiateCard("ice-wall", "corp-ice-1", "corp:rd"));
  put(instantiateCard("pad-campaign", "corp-pad", "corp:rd"));
  for (let i = 1; i <= 4; i++) {
    put(instantiateCard("hedge-fund", `corp-fill-${i}`, "corp:rd"));
  }

  put(instantiateCard("sure-gamble", "runner-sg", "runner:stack"));
  put(instantiateCard("marjanah", "runner-program-1", "runner:grip"));
  put(instantiateCard("aesops-pawnshop", "runner-aesop", "runner:stack"));
  for (let i = 1; i <= 3; i++) {
    put(instantiateCard("sure-gamble", `runner-fill-${i}`, "runner:stack"));
  }

  const state = emptyGameState(
    { stopAfterFirstCycle: false, agendaPointsToWin: 3, ...config },
    // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
    "Short game start — Gateway / SU21 cards.",
  );
  state.cards = cards;
  state.corp.identityId = "corp-id";
  state.corp.deck = [
    "corp-hedge",
    "corp-agenda",
    "corp-ice-1",
    "corp-pad",
    "corp-fill-1",
    "corp-fill-2",
    "corp-fill-3",
    "corp-fill-4",
  ];
  state.corp.credits = 10;
  state.runner.identityId = "runner-id";
  state.runner.deck = [
    "runner-sg",
    "runner-aesop",
    "runner-fill-1",
    "runner-fill-2",
    "runner-fill-3",
  ];
  state.runner.hand = ["runner-program-1"];
  return state;
}
