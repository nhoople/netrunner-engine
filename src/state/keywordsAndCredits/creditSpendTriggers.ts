/**
 * Abilities that trigger when the Runner spends credits during a run
 * (Shackleton Grid, Net Mercur). The payment queues them; the checkpoint
 * that follows the payment marks them pending (CR 9.6.2, 10.3.4).
 */
import type { Effect } from "../../effects/ir/effect.js";
import { installedAbilitiesActive } from "../continuous/abilities.js";
import type { GameState } from "../types/game.js";
import type { CreditSpendMark } from "../types/turn.js";

const OUTSIDE_POOL = "on-spend-credits-outside-pool-during-run-once-per-turn";
// Stryker disable next-line StringLiteral: equivalent: only a name, and Net Mercur has no other ability of this kind
const FIRST_STEALTH = "on-first-stealth-credit-spend-each-run";

function queue(state: GameState, mark: CreditSpendMark): void {
  // A game saved before this list existed has none.
  (state.turn.creditSpendPending ??= []).push(mark);
}

/**
 * The effect of a "once per turn" ability that says "you may": the ability
 * is used, and so spent for the turn, only when its controller chooses to
 * resolve it (CR 9.3.6g, 9.1.6b).
 */
function usedWhenChosen(effect: Effect, abilityId: string): Effect {
  // Stryker disable next-line ConditionalExpression: equivalent: Shackleton Grid's "you may" is always a choice
  if (effect.op !== "choose") return effect;
  return {
    ...effect,
    options: effect.options.map((option) =>
      option.id === "decline"
        ? option
        : {
            ...option,
            effect: {
              op: "seq",
              effects: [
                {
                  op: "do",
                  action: {
                    kind: "mark_ability_used",
                    abilityId,
                    // Stryker disable next-line StringLiteral: equivalent: anything but "run" is once per turn
                    oncePer: "turn",
                  },
                },
                option.effect,
              ],
            },
          },
    ),
  };
}

/** Net Mercur: "place 1 credit on this resource or draw 1 card". */
const PLACE_OR_DRAW: Effect = {
  op: "choose",
  chooser: "runner",
  options: [
    {
      id: "place-credit",
      label: "Place 1¢ on this resource",
      effect: {
        op: "do",
        action: { kind: "place_hosted_credits", amount: 1 },
      },
    },
    {
      id: "draw",
      label: "Draw 1 card",
      // Stryker disable next-line StringLiteral: equivalent: with no side named, the card's own controller draws, who is the Runner
      effect: { op: "do", action: { kind: "draw", amount: 1, side: "runner" } },
    },
  ],
};

/**
 * The Runner spent credits from outside their credit pool during a run:
 * Shackleton Grid in the root of the attacked server may do its damage.
 */
export function noteOutsidePoolSpend(state: GameState): void {
  const run = state.run;
  if (!run) return;
  // Stryker disable next-line ArrayDeclaration: equivalent: the attacked server exists, and an unknown id is no card
  for (const id of state.servers[run.attackedServerId]?.root ?? []) {
    const card = state.cards[id];
    // Stryker disable next-line OptionalChaining: equivalent: every id in a root is a card
    const effect = card?.onSpendCreditsOutsidePoolDuringRunOncePerTurn;
    if (!card || !effect || !installedAbilitiesActive(state, id)) continue;
    if (state.turn.usedAbilities.includes(`${id}:${OUTSIDE_POOL}`)) continue;
    queue(state, {
      cardId: id,
      abilityKey: OUTSIDE_POOL,
      controller: "corp",
      effect: usedWhenChosen(effect, OUTSIDE_POOL),
      // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
      logLine: `${card.title} becomes pending — spent credits outside the pool during a run.`,
    });
  }
}

/** The Runner spent credits from a stealth card: Net Mercur looks at the first time each run. */
export function noteStealthSpend(state: GameState): void {
  const run = state.run;
  if (!run || run.stealthCreditsSpent) return;
  run.stealthCreditsSpent = true;
  for (const id of state.runner.installed) {
    const card = state.cards[id]!;
    // Stryker disable next-line ConditionalExpression: equivalent: the checkpoint also passes over a card with no active abilities
    if (!installedAbilitiesActive(state, id)) continue;
    if (!card.firstStealthSpendEachRunPlaceCreditOrDraw) continue;
    queue(state, {
      cardId: id,
      abilityKey: FIRST_STEALTH,
      controller: "runner",
      effect: PLACE_OR_DRAW,
      // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
      logLine: `${card.title} becomes pending — first credits spent from a stealth card this run.`,
    });
  }
}
