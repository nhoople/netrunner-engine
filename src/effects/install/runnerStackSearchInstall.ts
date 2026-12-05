/**
 * An ability searches the Runner's stack for a card and installs it: "Search
 * your stack for 1 program. Install it." (Self-modifying Code, Into the
 * Depths, Rosetta 2.0). CR 8.7, then the Runner install procedure through
 * `install_runner_card` (CR 8.5.16).
 *
 * - The Runner may find only a card that matches the search and that can be
 *   installed as the text says (CR 8.7.2a, 8.7.2b).
 * - The search is always asked, with "Find nothing" (CR 8.7.2e), and the
 *   Corp and spectators are not shown how many cards could be found, nor is
 *   it logged (CR 10.2.2a): asking only when something matches, or
 *   installing a lone match at once, would tell them.
 * - Once the search is complete the stack is shuffled and search-triggered
 *   abilities resolve, before the found card is installed (CR 8.7.3–8.7.5):
 *   the `install_found_stack_card` kind. The found card stays in the stack
 *   list until step 8.5.16a moves it to the play area: the shuffle leaves
 *   the other cards just as random, and nothing in between acts on the
 *   stack (CR 4.2.3a).
 */
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import type { CardInstance } from "../../state/types/card.js";
import { CR } from "../../timing/labels.js";
import { evalEffect, type EffectCtx, type EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import {
  runnerEffectCanInstall,
  type RunnerEffectInstall,
} from "./runnerEffectInstall.js";
import { shuffleRunnerStack } from "./runnerInstall.js";
import { noteSearchConditionalAbilities } from "../searchAndDeck/searchAndArrange.js";
import {
  installLabel,
  installRunnerCardEffect,
} from "./runnerInstallFromGripKinds.js";

type InstallFoundStackCard = Extract<
  Primitive,
  { kind: "install_found_stack_card" }
>;

/** How a stack search's found card is installed. */
export interface StackSearchInstall {
  /** What the text searches for, for the prompt: "a program". */
  what: string;
  /** The search's criteria (CR 8.7.2a). */
  matches: (card: CardInstance) => boolean;
  /** "Paying N less" (CR 8.5.11). */
  discount?: number;
  /** "Ignoring all costs" (CR 1.16.5). */
  ignoreCosts?: "install" | "all";
  /** What the text does to the card once it is installed. */
  then?: Effect;
  /** What the text does to the found card once it is installed, by id. */
  thenFor?: (cardId: string) => Effect;
}

function specOf(search: {
  discount?: number;
  ignoreCosts?: "install" | "all";
}): RunnerEffectInstall {
  return {
    from: "stack",
    ...(search.discount ? { discount: search.discount } : {}),
    ...(search.ignoreCosts ? { ignoreCosts: search.ignoreCosts } : {}),
  };
}

/**
 * Open the Runner's search of the stack for a card to install
 * (CR 8.7.1–8.7.2e). Each option, and "Find nothing", resolves
 * `install_found_stack_card`.
 */
export function searchStackToInstall(
  ctx: EffectCtx,
  search: StackSearchInstall,
): EvalResult {
  const { state, sourceId } = ctx;
  const spec = specOf(search);
  const found = state.runner.deck.filter((id) => {
    const card = state.cards[id];
    return (
      card !== undefined &&
      search.matches(card) &&
      runnerEffectCanInstall(state, id, spec)
    );
  });
  const follow = (cardId: string): Effect => {
    const then =
      cardId && search.thenFor ? search.thenFor(cardId) : search.then;
    return {
      op: "do",
      action: {
        kind: "install_found_stack_card",
        cardId,
        ...(search.discount ? { discount: search.discount } : {}),
        ...(search.ignoreCosts ? { ignoreCosts: search.ignoreCosts } : {}),
        ...(then ? { then } : {}),
      },
    };
  };
  const title = state.cards[sourceId]?.title ?? "An ability";
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: [
      ...found.map((id) => ({
        id: `stack-install:${id}`,
        label: installLabel(state, id, spec),
        effect: follow(id),
      })),
      { id: "find-nothing", label: "Find nothing", effect: follow("") },
    ],
    // How many cards could be found is hidden (CR 8.7.2e, 10.2.2a).
    optionCountHidden: true,
    look: true,
    prompt: `Search your stack for ${search.what} to install.`,
    logLine: `${title} — the Runner searches the stack for ${search.what} (CR ${CR.search.number}).`,
  });
  return { ok: true };
}

/**
 * The search is complete: shuffle the stack (CR 8.7.3), then install the
 * found card, if any, through the Runner install procedure (CR 8.7.4).
 */
export function applyInstallFoundStackCard(
  ctx: EffectCtx,
  action: InstallFoundStackCard,
): EvalResult {
  const { state, sourceId } = ctx;
  const title = state.cards[sourceId]?.title ?? "The search";
  shuffleRunnerStack(state);
  if (action.declined) {
    log(state, `${title} — the Runner does not search; the stack is shuffled.`);
    return { ok: true };
  }
  // A search-triggered ability (Personality Profiles) resolves once the
  // stack is shuffled, before the found card is acted on (CR 8.7.5).
  noteSearchConditionalAbilities(state);
  if (!action.cardId || !state.runner.deck.includes(action.cardId)) {
    log(
      state,
      `${title} — the Runner finds nothing; the stack is shuffled (CR ${CR.failToFind.number}).`,
    );
    return { ok: true };
  }
  return evalEffect(
    ctx,
    installRunnerCardEffect(action.cardId, specOf(action), action.then),
  );
}
