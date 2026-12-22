/**
 * A player picks cards from a zone they can look at, one pick at a time,
 * and the engine then moves all of the picked cards at once.
 *
 * CR 1.15.2: the player resolving an instruction makes its choices. The
 * engine does not pick a card for a player when more than one result is
 * possible. CR 5.5.4c: cards discarded to hand size are chosen by the
 * discarding player and discarded simultaneously.
 */
import {
  canSeeCard,
  openCardName,
} from "../../state/visibility/seatVisibility.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { shuffleInPlace } from "../../state/rng.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import type { GameState } from "../../state/types/game.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import { CR } from "../../timing/labels.js";
import { deferContinuationAfter } from "../continuation.js";
import type { EffectCtx } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { trashCard, whoTrashes } from "../../state/hostingAndTrash/trash.js";
import { revealCards } from "../../state/visibility/reveal.js";
import { moveCard } from "../../state/zones.js";
import { facesHiddenFromOthers } from "../../state/visibility/hiddenZoneChoice.js";
import type { Side } from "../../state/types/shared.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

type ChooseCards = Extract<Primitive, { kind: "choose_cards" }>;
type Purpose = ChooseCards["purpose"];

function verb(purpose: Purpose, label?: string): string {
  switch (purpose) {
    case "shuffle_hq_to_rd":
      return "shuffle into R&D from HQ";
    case "trash_grip":
      return "trash from the grip";
    case "shuffle_grip_to_stack":
      return "shuffle into the stack from the grip";
    case "resume":
      return label ?? "choose";
    case "discard_to_hand_size":
      return "discard";
    case "trash_hq":
      return "trash from HQ";
    case "reveal_trash_hq":
      return "reveal and trash from HQ";
    case "archives_to_hq":
      return "add to HQ from Archives";
    case "shuffle_archives_to_rd":
      return "shuffle into R&D from Archives";
  }
}

/** Does the other player see the face of this card where it is now? */
export function openToOpponent(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  if (!card) return false;
  if (card.zone === "corp:archives" || card.zone === "runner:heap") {
    return Boolean(card.faceup);
  }
  if (card.zone.startsWith("server:")) return Boolean(card.rezzed);
  if (card.zone === "runner:installed") return card.faceup !== false;
  // Anywhere else (hosted, set aside, a score area, the play area, a hand
  // or deck), the other player sees what a spectator sees: a faceup,
  // revealed or removed-from-game card is open to both players
  // (CR 10.2.3a, 10.2.3b).
  return canSeeCard(state, cardId, "spectator");
}

/**
 * Whether the Corp's `zones` hold a card the chooser's opponent or a
 * spectator cannot see: a card in HQ, or a facedown card in Archives
 * (CR 10.2.2a).
 */
function zonesHoldHidden(
  state: GameState,
  chooser: Side,
  zones: ReadonlyArray<"hq" | "archives">,
): boolean {
  return facesHiddenFromOthers(state, chooser, [
    // Stryker disable next-line ArrayDeclaration: equivalent: facesHiddenFromOthers counts only a card hidden from a spectator, and Stryker's placeholder is no card's id
    ...(zones.includes("hq") ? state.corp.hand : []),
    // Stryker disable next-line ArrayDeclaration: equivalent: facesHiddenFromOthers counts only a card hidden from a spectator, and Stryker's placeholder is no card's id
    ...(zones.includes("archives") ? state.corp.discardPile : []),
  ]);
}

/** A card in R&D or the stack. */
function inDeck(state: GameState, cardId: string): boolean {
  return state.corp.deck.includes(cardId) || state.runner.deck.includes(cardId);
}

/** Two cards the chooser cannot tell apart for this pick. */
function sameForChoice(state: GameState, a: string, b: string): boolean {
  const x = state.cards[a];
  const y = state.cards[b];
  if (!x || !y) return false;
  return x.defId === y.defId && Boolean(x.faceup) === Boolean(y.faceup);
}

function finish(
  ctx: EffectCtx,
  action: ChooseCards,
  evalEffect: (ctx: EffectCtx, effect: Effect) => PrimResult,
): PrimResult {
  const { state } = ctx;
  const ids = action.picked.filter((id) => state.cards[id]);
  switch (action.purpose) {
    case "discard_to_hand_size": {
      // The discard step itself moves the cards (CR 5.5.4c).
      state.turn.chosenDiscardIds = ids;
      return { ok: true };
    }
    case "trash_hq": {
      for (const id of ids) {
        if (!state.corp.hand.includes(id)) continue;
        trashCard(state, id, { by: "corp" });
      }
      log(
        state,
        `Corp trashes ${ids.length} card(s) from HQ (CR ${CR.trashing.number}).`,
      );
      break;
    }
    case "reveal_trash_hq": {
      // Revealed cards are seen by the Runner, so they go to Archives
      // faceup (CR 1.21.3, 4.4.6b).
      const inHq = ids.filter((id) => state.corp.hand.includes(id));
      revealCards(state, inHq, ctx.sourceId);
      for (const id of inHq) {
        trashCard(state, id, { by: "corp", faceup: true });
      }
      log(
        state,
        `Corp reveals and trashes ${inHq.length} card(s) from HQ (CR ${CR.reveal.number}).`,
      );
      break;
    }
    case "archives_to_hq": {
      for (const id of ids) {
        if (!state.corp.discardPile.includes(id)) continue;
        moveCard(state, id, "corp:hq");
        state.cards[id]!.faceup = false;
      }
      log(
        state,
        `Add ${ids.length} card(s) from Archives to HQ (CR ${CR.announceTargets.number}).`,
      );
      break;
    }
    case "shuffle_hq_to_rd": {
      for (const id of ids) {
        if (!state.corp.hand.includes(id)) continue;
        moveCard(state, id, "corp:rd");
        state.cards[id]!.faceup = false;
      }
      shuffleInPlace(state, state.corp.deck);
      log(
        state,
        `Shuffle ${ids.length} card(s) from HQ into R&D (CR ${CR.announceTargets.number}).`,
      );
      break;
    }
    case "trash_grip": {
      for (const id of ids) {
        if (!state.runner.hand.includes(id)) continue;
        const title = state.cards[id]!.title;
        trashCard(state, id, { by: whoTrashes(state, ctx.sourceId, id) });
        log(
          state,
          `Runner trashes ${title} from the grip (CR ${CR.trashing.number}).`,
        );
      }
      break;
    }
    case "shuffle_grip_to_stack": {
      for (const id of ids) {
        const moved = evalEffect(ctx, {
          op: "do",
          action: { kind: "shuffle_grip_card_into_stack", cardId: id },
        });
        if (!moved.ok) return moved;
      }
      shuffleInPlace(state, state.runner.deck);
      log(
        state,
        `Runner shuffles ${ids.length} revealed card(s) from the grip into the stack (CR ${CR.reveal.number}).`,
      );
      break;
    }
    case "resume": {
      if (!action.resume) break;
      const resumed = evalEffect(ctx, {
        op: "do",
        action: {
          ...structuredClone(action.resume),
          cardIds: ids,
        } as Primitive,
      });
      if (!resumed.ok) return resumed;
      break;
    }
    case "shuffle_archives_to_rd": {
      for (const id of ids) {
        if (!state.corp.discardPile.includes(id)) continue;
        removeCardFromCurrentZone(state, id);
        state.corp.deck.push(id);
        state.cards[id]!.zone = "corp:rd";
        state.cards[id]!.faceup = false;
      }
      shuffleInPlace(state, state.corp.deck);
      log(
        state,
        `Shuffle ${ids.length} card(s) from Archives into R&D (CR ${CR.announceTargets.number}).`,
      );
      break;
    }
  }
  if (action.then) return evalEffect(ctx, action.then);
  return { ok: true };
}

/**
 * Start or continue a pick. Opens a choice when the player has a real
 * decision; otherwise finishes at once.
 */
export function applyChooseCards(
  ctx: EffectCtx,
  action: Primitive,
  evalEffect: (ctx: EffectCtx, effect: Effect) => PrimResult,
): PrimResult | null {
  if (action.kind !== "choose_cards") return null;
  const { state, sourceId } = ctx;
  const pickedTitles = new Set(
    action.picked.map((id) => state.cards[id]?.title),
  );
  const firstTitle = state.cards[action.picked[0] ?? ""]?.title;
  const left = action.candidates.filter((id) => {
    const card = state.cards[id];
    if (!card || action.picked.includes(id)) return false;
    if (action.titles === "distinct") return !pickedTitles.has(card.title);
    if (action.titles === "same" && firstTitle !== undefined) {
      return card.title === firstTitle;
    }
    return true;
  });
  // A search of a hidden deck asks for `count` cards whatever matches, so
  // the other player cannot tell how many matches exist (CR 8.7.2e, 10.2.2b).
  const search = Boolean(action.search);
  // How many cards pass the filter is hidden too while the zones they are
  // drawn from hold a hidden card (`countHiddenIn`): whether one of those
  // qualifies is itself hidden, even when the open cards qualify. Or the
  // count follows a hidden card (`optionCountHidden`). Such a pick is asked
  // like a search: for `count` cards, and even when none qualifies, with
  // only "None" to pick (CR 1.15.2e, 10.2.2a).
  const countHidden =
    !action.open &&
    (Boolean(action.optionCountHidden) ||
      // Stryker disable next-line ArrayDeclaration: equivalent: zonesHoldHidden reads only "hq" and "archives", and Stryker's placeholder is neither
      zonesHoldHidden(state, action.chooser, action.countHiddenIn ?? []));
  const total =
    search || countHidden
      ? action.count
      : Math.min(action.count, action.candidates.length);
  const need = total - action.picked.length;
  if (need <= 0 || (left.length === 0 && !search && !countHidden)) {
    return finish(ctx, action, evalEffect);
  }

  // Nothing to decide: every remaining card must be taken, or the remaining
  // cards cannot be told apart. How many cards there are is open (CR
  // 10.2.3a); that every card left in a deck shares one title is not, so a
  // pick from R&D or the stack is always asked: skipping it would tell the
  // other player what the deck holds (CR 10.2.2a, 10.2.2b; The Future is
  // Now with one title left in R&D). Nor is it open that hidden cards share
  // a title, so a pick among cards the other seat cannot see is asked too.
  if (!action.upTo && !search && !countHidden) {
    const forced =
      left.length <= need ||
      (!facesHiddenFromOthers(state, action.chooser, left) &&
        left.every((id) => sameForChoice(state, id, left[0]!)));
    if (forced) {
      return finish(
        ctx,
        { ...action, picked: [...action.picked, ...left.slice(0, need)] },
        evalEffect,
      );
    }
  }

  // A candidate in a deck is one the chooser looks at or searches
  // (CR 1.21.2, 8.7.1a): they see it while the pick is open, and the other
  // player does not. Any other candidate is named as the chooser sees it
  // (`openCardName`).
  const looking = left.filter((id) => inDeck(state, id));
  const options: Array<{ id: string; label: string; effect: Effect }> =
    left.map((id) => ({
      id: `choose-card:${id}`,
      label: looking.includes(id)
        ? state.cards[id]!.title
        : openCardName(state, id, action.chooser),
      effect: {
        op: "do",
        action: { ...structuredClone(action), picked: [...action.picked, id] },
      },
    }));
  // A required pick with nothing left to pick is done as far as it can be
  // (CR 1.15.2e); with its count hidden, the chooser says so.
  const mayStop = action.upTo || search || left.length === 0;
  if (
    mayStop &&
    pickMayStop(state, action.picked, action.mustPick, action.min)
  ) {
    options.push({
      id: "choose-cards-done",
      label: action.picked.length === 0 ? "None" : "Done",
      effect: {
        op: "do",
        action: {
          ...structuredClone(action),
          count: action.picked.length,
        },
      },
    });
  }
  // Another choice is open: this pick waits its turn instead of being lost.
  if (state.pendingChoice) {
    deferContinuationAfter(state, {
      sourceId,
      effects: [{ op: "do", action: structuredClone(action) }],
    });
    return { ok: true };
  }
  // The look starts when the pick opens, not while it waits.
  for (const id of looking) state.cards[id]!.lookedBy = action.chooser;
  const who = action.chooser === "corp" ? "The Corp" : "The Runner";
  const upTo = action.upTo || search;
  openPendingChoose(state, {
    sourceId,
    chooser: action.chooser,
    options,
    // The other player may not learn which hidden cards are on offer.
    hiddenFromOpponent:
      !action.open &&
      (search || countHidden || left.some((id) => !openToOpponent(state, id))),
    ...((search && !action.open) || countHidden
      ? { optionCountHidden: true }
      : {}),
    // A search looks at the whole deck whatever it finds, so the flag does
    // not tell the other player whether any card matched (CR 8.7.1a,
    // 10.2.2b).
    // Stryker disable next-line ConditionalExpression,EqualityOperator: equivalent: a look with no looked-at cards and no search shows nothing more
    ...(looking.length > 0 || search ? { look: true } : {}),
    ...(action.open ? { shownToOpponent: true } : {}),
    // With the count following a hidden card, the prompt does not say it.
    prompt: action.optionCountHidden
      ? `Choose a card to ${verb(action.purpose, action.label)} (pick ${action.picked.length + 1}).`
      : `Choose a card to ${verb(action.purpose, action.label)} (${action.picked.length + 1} of ${upTo ? "up to " : ""}${total}).`,
    logLine:
      action.picked.length === 0
        ? action.optionCountHidden
          ? `${who} chooses cards to ${verb(action.purpose, action.label)} (CR ${CR.announceTargets.number}).`
          : `${who} chooses ${upTo ? "up to " : ""}${total} card(s) to ${verb(action.purpose, action.label)} (CR ${CR.announceTargets.number}).`
        : undefined,
  });
  if (!state.pendingChoice) return finish(ctx, action, evalEffect);
  return { ok: true };
}

/**
 * Whether a pick that may stop short may stop now: every card the rules
 * trash anyway (`mustPick`), which the chooser picks itself, is picked, and
 * so are at least `min` cards (CR 8.5.6a, 1.16.1). Shared by `choose_cards`
 * and the basic install's trash-first pick.
 */
export function pickMayStop(
  state: GameState,
  picked: readonly string[],
  mustPick: readonly string[] | undefined,
  min = 0,
): boolean {
  const mustLeft = (mustPick ?? []).filter(
    (id) => state.cards[id] && !picked.includes(id),
  );
  return mustLeft.length === 0 && picked.length >= min;
}

/** Build the first step of a pick. */
export function chooseCards(args: {
  chooser: "corp" | "runner";
  candidates: string[];
  count: number;
  upTo?: boolean;
  /** With `upTo` or `search`: the fewest picks the player may stop at. */
  min?: number;
  purpose: Purpose;
  resume?: Primitive;
  label?: string;
  open?: boolean;
  /** A search of a hidden deck with criteria (CR 8.7.2e); see the IR field. */
  search?: boolean;
  /** Zones whose hidden cards hide how many pass the filter; see the IR field. */
  countHiddenIn?: Array<"hq" | "archives">;
  /** How many cards are on offer follows a hidden card; see the IR field. */
  optionCountHidden?: boolean;
  /** Candidates the chooser must pick before stopping; see the IR field. */
  mustPick?: string[];
  /** Each pick a different title, or every pick the first pick's title. */
  titles?: "distinct" | "same";
  then?: Effect;
}): Effect {
  return {
    op: "do",
    action: {
      kind: "choose_cards",
      chooser: args.chooser,
      candidates: [...args.candidates],
      count: args.count,
      ...(args.upTo ? { upTo: true } : {}),
      ...((args.min ?? 0) > 0 ? { min: args.min } : {}),
      picked: [],
      purpose: args.purpose,
      ...(args.resume ? { resume: structuredClone(args.resume) } : {}),
      ...(args.label ? { label: args.label } : {}),
      ...(args.open ? { open: true } : {}),
      ...(args.search ? { search: true } : {}),
      ...(args.countHiddenIn?.length
        ? { countHiddenIn: [...args.countHiddenIn] }
        : {}),
      ...(args.optionCountHidden ? { optionCountHidden: true } : {}),
      ...(args.mustPick?.length ? { mustPick: [...args.mustPick] } : {}),
      ...(args.titles ? { titles: args.titles } : {}),
      ...(args.then ? { then: structuredClone(args.then) } : {}),
    },
  };
}
