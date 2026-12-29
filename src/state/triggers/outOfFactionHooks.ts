/**
 * "Whenever you rez or play an out-of-faction card" (Indian Union Stock
 * Exchange). Condition met at the rez or at 8.6.7d of a play; the gain
 * resolves at the next checkpoint (CR 10.3.1a, 8.6.7e).
 */
import { fx } from "../../effects/ir/fx.js";
import { installedAbilitiesActive } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import { noteInlineConditional } from "./inlineConditionalHooks.js";

/**
 * Whether a Corp card's faction is not the faction of the Corp's identity.
 * A neutral card is in no faction, and neither is a neutral identity.
 */
function isOutOfFaction(state: GameState, cardId: string): boolean {
  const faction = state.cards[cardId]?.faction;
  const own = state.cards[state.corp.identityId]?.faction;
  return faction !== own || faction === "neutral-corp";
}

/** A Corp card was rezzed or played. */
export function noteOutOfFactionRezOrPlay(
  state: GameState,
  cardId: string,
): void {
  if (!isOutOfFaction(state, cardId)) return;
  for (const server of Object.values(state.servers)) {
    for (const id of server.root) {
      if (!installedAbilitiesActive(state, id)) continue;
      const exchange = state.cards[id]!;
      const gain = exchange.onRezOrPlayOutOfFactionGainCredits;
      if (!gain) continue;
      noteInlineConditional(state, {
        cardId: id,
        abilityKey: `rez-or-play-out-of-faction:${cardId}`,
        controller: "corp",
        mandatory: true,
        effect: fx.gainCredits("corp", gain),
        logLine: `${exchange.title} becomes pending — ${state.cards[cardId]!.title} is out of faction.`,
      });
    }
  }
}
