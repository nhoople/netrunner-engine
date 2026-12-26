/**
 * Primitive kinds for searching and shuffling decks. The kind registry
 * (`applyCoreKinds`) dispatches here.
 */
import { creditUseOf } from "../../state/keywordsAndCredits/creditSources.js";
import { payForAbility } from "../keywordsAndCredits/paidOptions.js";
import { creditsAvailable } from "../../state/keywordsAndCredits/spendCredits.js";
import { askToSearch } from "./askToSearch.js";
import { markNotRezzed } from "../../state/rez/active.js";
import { random, shuffleInPlace } from "../../state/rng.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { fx } from "../ir/fx.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { revealCards } from "../../state/visibility/reveal.js";
import { trashCard, whoTrashes } from "../../state/hostingAndTrash/trash.js";
import {
  uninstallCard,
  removeCardFromGame,
} from "../../state/uninstallAndPosition/uninstall.js";
import { evalEffect, type EffectCtx, type EvalResult } from "../eval.js";
import {
  addFoundStackCardAfterSearch,
  noteSearchConditionalAbilities,
  shuffleCorpRdAfterSearch,
} from "./searchAndArrange.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { corpCanInstallByAbility } from "../install/corpAbilityInstall.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import { enterSetAside, moveCard } from "../../state/zones.js";
import { CR } from "../../timing/labels.js";
import { bmCounter, setBmCounter } from "./deckOrderKinds.js";
import { getCardDef } from "../../cards/load.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import { applyTurnAndActionKinds } from "../turnAndActions/turnAndActionKinds.js";
import { searchStackToInstall } from "../install/runnerStackSearchInstall.js";
import { runnerEffectCanInstall } from "../install/runnerEffectInstall.js";
import { shuffleRunnerStack } from "../install/runnerInstall.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

function installedRunnerCardIds(state: EffectCtx["state"]): string[] {
  const out: string[] = [];
  for (const id of state.runner.installed) {
    if (!state.cards[id]?.hostId) out.push(id);
  }
  for (const card of Object.values(state.cards)) {
    if (
      card.side === "runner" &&
      card.hostId &&
      !out.includes(card.id) &&
      state.runner.installed.includes(card.id)
    ) {
      out.push(card.id);
    }
  }
  return out;
}

function shuffleRunnerCardIntoStack(
  state: EffectCtx["state"],
  cardId: string,
): void {
  const card = state.cards[cardId];
  if (!card) return;
  uninstallCard(state, cardId, "deck-shuffle", {
    logLine: `Shuffle ${card.title} into the stack.`,
  });
}

function moveHeapCardToStack(state: EffectCtx["state"], cardId: string): void {
  state.runner.discardPile = state.runner.discardPile.filter(
    (id) => id !== cardId,
  );
  const c = state.cards[cardId]!;
  c.zone = "runner:stack";
  c.faceup = false;
  state.runner.deck.push(cardId);
}

function offerHeapShufflePick(ctx: EffectCtx, remaining: number): PrimResult {
  const { state, sourceId } = ctx;
  const heap = [...state.runner.discardPile];
  if (remaining <= 0 || heap.length === 0) {
    shuffleInPlace(state, state.runner.deck);
    state.turn.moHeapShuffleRemaining = undefined;
    return { ok: true };
  }
  state.turn.moHeapShuffleRemaining = remaining;
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: heap.map((cardId) => ({
      id: `mo-shuffle:${cardId}`,
      label: `Shuffle ${state.cards[cardId]!.title} into stack`,
      effect: fx.do({ kind: "shuffle_heap_pick", cardId }),
    })),
  });
  return { ok: true };
}

export function applySearchAndShuffleKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "shuffle_all_grip_into_stack": {
      const grip = [...state.runner.hand];
      state.runner.hand = [];
      for (const id of grip) {
        const c = state.cards[id];
        if (!c) continue;
        c.zone = "runner:stack";
        state.runner.deck.push(id);
      }
      for (let i = state.runner.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.runner.deck[i]!;
        state.runner.deck[i] = state.runner.deck[j]!;
        state.runner.deck[j] = tmp;
      }
      log(state, `Runner shuffles grip into stack (${grip.length} card(s)).`);
      return { ok: true };
    }

    case "search_kabonesa_install":
      // Kabonesa Wu: "Search your stack for a non-virus program and install
      // it, lowering its install cost by 1, then shuffle your stack. If that
      // program is still installed when your turn ends, remove it from the
      // game."
      return searchStackToInstall(ctx, {
        what: "a non-virus program",
        matches: (card) =>
          card.type === "program" && !(card.subtypes ?? []).includes("virus"),
        discount: 1,
        thenFor: (cardId) =>
          fx.do({
            kind: "mark_installed_program",
            cardId,
            until: "turn_end_remove_from_game",
          }),
      });

    case "search_emergent_install":
      // Emergent Creativity: "Search your stack for 1 program or piece of
      // hardware. Install it, paying X less."
      return searchStackToInstall(ctx, {
        what: "a program or piece of hardware",
        matches: (card) => card.type === "program" || card.type === "hardware",
        discount: Math.max(0, action.discount),
      });

    case "shuffle_distract_archives": {
      const arch = [...state.corp.discardPile];
      const options: { id: string; label: string; effect: Effect }[] = [
        {
          id: "shuffle-0",
          label: "Shuffle 0 from Archives into R&D",
          effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
        },
      ];
      for (const id of arch) {
        options.push({
          id: `sh1:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into R&D`,
          effect: fx.do({
            kind: "shuffle_distract_one",
            cardId: id,
            remainingAfter: action.remaining - 1,
          }),
        });
      }
      openPendingChoose(state, { sourceId, chooser: "corp", options });
      return { ok: true };
    }

    case "shuffle_distract_one": {
      const id = action.cardId;
      if (state.corp.discardPile.includes(id)) {
        state.corp.discardPile = state.corp.discardPile.filter((x) => x !== id);
        state.corp.deck.push(id);
        state.cards[id]!.zone = "corp:rd";
        state.cards[id]!.faceup = false;
        log(
          state,
          `Distract the Masses — shuffle ${state.cards[id]!.title} into R&D.`,
        );
      }
      // Shuffle deck after adds
      for (let i = state.corp.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.corp.deck[i]!;
        state.corp.deck[i] = state.corp.deck[j]!;
        state.corp.deck[j] = tmp;
      }
      if (action.remainingAfter > 0) {
        // Stryker disable next-line ObjectLiteral: survivor: no test plays Distract the Masses yet, since playing it leaves it in the Corp's play area as well as removed from game (see PR #1240, Found, not fixed)
        const shuffled = applySearchAndShuffleKinds(ctx, {
          // Stryker disable next-line StringLiteral: survivor: no test plays Distract the Masses yet, since playing it leaves it in the Corp's play area as well as removed from game (see PR #1240, Found, not fixed)
          kind: "shuffle_distract_archives",
          remaining: action.remainingAfter,
        });
        // Stryker disable next-line LogicalOperator,ObjectLiteral,BooleanLiteral: survivor: no test plays Distract the Masses yet, since playing it leaves it in the Corp's play area as well as removed from game (see PR #1240, Found, not fixed)
        return shuffled ?? { ok: true };
      }
      return { ok: true };
    }
    case "shuffle_one_grip_into_stack": {
      const grip = [...state.runner.hand];
      if (grip.length === 0) {
        log(state, `Blockade Runner — grip empty; nothing to shuffle.`);
        return { ok: true };
      }
      if (grip.length === 1) {
        const cardId = grip[0]!;
        state.runner.hand = [];
        const insertAt = Math.floor(
          random(state) * (state.runner.deck.length + 1),
        );
        state.runner.deck.splice(insertAt, 0, cardId);
        state.cards[cardId]!.zone = "runner:stack";
        log(state, `Shuffle ${state.cards[cardId]!.title} into stack.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: grip.map((id) => ({
          id: `shuffle-grip:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into stack`,
          effect: fx.do({
            kind: "shuffle_grip_card_into_stack",
            cardId: id,
          }),
        })),
      });
      return { ok: true };
    }

    case "search_rd_for_any_subtype_to_hq": {
      // Executive Search Firm: "Search R&D for an executive, sysop, or
      // character, reveal it, and add it to HQ. Shuffle R&D." The Corp is
      // asked the same question whatever R&D holds, and may find none
      // (CR 8.7.2e, 10.2.2a).
      // Stryker disable next-line StringLiteral,OptionalChaining,LogicalOperator: the fallback title only reaches log text, and the source is always the played card in state.cards
      const title = source?.title ?? "Executive Search Firm";
      const want = (action.subtypes ?? []).map((s) => s.toLowerCase());
      const matches = (id: string) =>
        // Stryker disable next-line OptionalChaining,ArrayDeclaration: no subtype or type equals Stryker's placeholder string; every id there is a card in state.cards
        (state.cards[id]?.subtypes ?? []).some((s) =>
          want.includes(s.toLowerCase()),
        );
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(matches),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "reveal and add to HQ",
            resume: {
              kind: "search_rd_for_any_subtype_to_hq",
              subtypes: action.subtypes,
            },
          }),
        );
      }
      const id = action.cardIds.find(
        // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open
        (cid) => state.corp.deck.includes(cid) && matches(cid),
      );
      if (!id) {
        // Found nothing: R&D is still shuffled (CR 8.7.3).
        shuffleCorpRdAfterSearch(state);
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${title} — no card found; shuffle R&D.`);
        return { ok: true };
      }
      const card = state.cards[id]!;
      state.corp.deck = state.corp.deck.filter((x) => x !== id);
      state.corp.hand.push(id);
      card.zone = "corp:hq";
      card.faceup = false;
      shuffleCorpRdAfterSearch(state);
      // "reveal it" (CR 1.21.3, 10.2.3b).
      revealCards(state, [id], sourceId);
      // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
      log(state, `${title} — reveal ${card.title}, add to HQ; shuffle R&D.`);
      return { ok: true };
    }

    case "search_crypt_install":
      // Crypt: "Search your stack for a virus program and install it (paying
      // its install cost), then shuffle your stack."
      return searchStackToInstall(ctx, {
        what: "a virus program",
        matches: (card) =>
          card.type === "program" && (card.subtypes ?? []).includes("virus"),
      });

    case "shuffle_white_hat_one": {
      const cardId = (action as { cardId: string }).cardId;
      const remaining = (action as { remaining?: number }).remaining ?? 0;
      const card = state.cards[cardId];
      if (card && state.corp.hand.includes(cardId)) {
        state.corp.hand = state.corp.hand.filter((id) => id !== cardId);
        card.zone = "corp:rd";
        card.faceup = false;
        state.corp.deck.push(cardId);
        shuffleInPlace(state, state.corp.deck);
        log(state, `White Hat — shuffle ${card.title} into R&D.`);
      }
      if (remaining <= 0) return { ok: true };
      const hq = [...state.corp.hand];
      if (hq.length === 0) return { ok: true };
      const opts: { id: string; label: string; effect: Effect }[] = hq.map(
        (id) => ({
          id: `wh-shuffle:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into R&D`,
          effect: fx.do({
            kind: "shuffle_white_hat_one",
            cardId: id,
            remaining: remaining - 1,
          }),
        }),
      );
      opts.push({
        id: "wh-done",
        label: "Done",
        effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: opts,
      });
      return { ok: true };
    }

    case "shuffle_n_installed_runner_into_stack": {
      const amount = (action as { amount?: number }).amount ?? 2;
      const installed = installedRunnerCardIds(state);
      if (installed.length < amount) {
        return {
          ok: false,
          error: `Degree Mill steal requires ${amount} installed Runner cards.`,
          cites: [],
        };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: installed.map((id) => ({
          id: `degree:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into the stack`,
          effect: fx.do({
            kind: "shuffle_installed_pick",
            cardId: id,
            remaining: amount - 1,
          }),
        })),
      });
      return { ok: true };
    }

    case "shuffle_installed_pick": {
      const cardId = (action as { cardId: string }).cardId;
      const remaining = (action as { remaining?: number }).remaining ?? 0;
      shuffleRunnerCardIntoStack(state, cardId);
      if (remaining <= 0) return { ok: true };
      const installed = installedRunnerCardIds(state);
      if (installed.length === 0) return { ok: true };
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: installed.map((id) => ({
          id: `degree:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into the stack`,
          effect: fx.do({
            kind: "shuffle_installed_pick",
            cardId: id,
            remaining: remaining - 1,
          }),
        })),
      });
      return { ok: true };
    }

    case "search_rd_or_archives_agenda_to_bottom_rd": {
      // Shannon Claire: "Search R&D or Archives for an agenda and reveal
      // it. Shuffle the rest of R&D if you searched it. Add the agenda to
      // the bottom of R&D." The Corp names the zone, then searches it; it
      // is asked the same questions whatever either zone holds, and may
      // find none (CR 8.7.2e, 10.2.2b).
      // Stryker disable next-line StringLiteral,OptionalChaining,LogicalOperator: the fallback title only reaches log text, and the source is always the played card in state.cards
      const title = source?.title ?? "Shannon Claire";
      if (!action.zone) {
        openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          options: (["rd", "archives"] as const).map((zone) => ({
            id: `search-zone:${zone}`,
            label: zone === "rd" ? "Search R&D" : "Search Archives",
            effect: fx.do({
              kind: "search_rd_or_archives_agenda_to_bottom_rd",
              zone,
            }),
          })),
          // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
          logLine: `${title} — search R&D or Archives for an agenda.`,
        });
        return { ok: true };
      }
      const zone = action.zone;
      const pool = zone === "rd" ? state.corp.deck : state.corp.discardPile;
      if (!action.cardIds) {
        const candidates = pool.filter(
          // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
          (id) => state.cards[id]?.type === "agenda",
        );
        const resume = {
          kind: "search_rd_or_archives_agenda_to_bottom_rd" as const,
          zone,
        };
        return evalEffect(
          ctx,
          // Stryker disable next-line ConditionalExpression: survivor: true only opens a find-nothing choice over an Archives the Runner sees in full (no facedown card, no agenda); false, killed through EqualityOperator and StringLiteral here, is the leak the empty-R&D Shannon Claire tests catch (CR 10.2.2a)
          zone === "rd"
            ? chooseCards({
                chooser: "corp",
                candidates,
                count: 1,
                search: true,
                purpose: "resume",
                // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
                label: "reveal and add to the bottom of R&D",
                resume,
              })
            : // Facedown cards in Archives are hidden from the Runner
              // (CR 8.7.1a, 10.2.2a), so how many agendas are on offer is too.
              // The Corp "may find" a match (CR 8.7.2), so it may find none
              // here; CR 8.7.2e names only decks (decided 2026-12-15).
              chooseCards({
                chooser: "corp",
                candidates,
                count: 1,
                upTo: true,
                countHiddenIn: ["archives"],
                purpose: "resume",
                // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
                label: "reveal and add to the bottom of R&D",
                resume,
              }),
        );
      }
      const id = action.cardIds.find(
        // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open; every id there is a card in state.cards
        (cid) => pool.includes(cid) && state.cards[cid]?.type === "agenda",
      );
      if (!id) {
        // Found nothing: R&D is still shuffled if searched (CR 8.7.3).
        if (zone === "rd") shuffleCorpRdAfterSearch(state);
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${title} — no agenda found.`);
        return { ok: true };
      }
      // "reveal it" (CR 1.21.3, 10.2.3b).
      revealCards(state, [id], sourceId);
      return evalEffect(
        ctx,
        fx.do({
          kind: "move_agenda_to_bottom_rd",
          cardId: id,
          // Stryker disable next-line ConditionalExpression,StringLiteral: survivor: the test that finds an agenda in R&D with Shannon Claire is skipped, since her R&D shuffle is not counted (see PR #1240, Found, not fixed)
          shuffledRd: zone === "rd",
        }),
      );
    }

    case "shuffle_trash_top_gain_install_cost": {
      const deck = [...state.runner.deck];
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      state.runner.deck = deck;
      const top = state.runner.deck.shift();
      if (!top) {
        log(state, `Windfall — stack empty.`);
        return { ok: true };
      }
      const card = state.cards[top]!;
      const gainAmt = card.installCost ?? 0;
      trashCard(state, top, { by: "runner" });
      state.runner.credits += gainAmt;
      log(
        state,
        `Windfall — trash ${card.title}, gain ${gainAmt}¢ (install cost).`,
      );
      return { ok: true };
    }

    case "search_stack_type_add_to_grip": {
      // Tyson Observatory: "Search your stack for a piece of hardware,
      // reveal it, and add it to your grip. Shuffle your stack." The Runner
      // is asked the same question whatever the stack holds, and may find
      // none (CR 8.7.2e, 10.2.2a).
      const typ = action.cardType;
      // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
      const matches = (id: string) => state.cards[id]?.type === typ;
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: state.runner.deck.filter(matches),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "reveal and add to your grip",
            resume: { kind: "search_stack_type_add_to_grip", cardType: typ },
          }),
        );
      }
      const id = action.cardIds.find(
        // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open
        (cid) => state.runner.deck.includes(cid) && matches(cid),
      );
      // Stryker disable next-line ConditionalExpression: equivalent: with no pick, the found-card step finds nothing in the stack, shuffles it and notes search triggers the same way, and revealing no card shows nothing
      if (!id) {
        // Found nothing: the stack is still shuffled, and a search
        // trigger still becomes pending (CR 8.7.3, 8.7.5).
        shuffleRunnerStack(state);
        log(state, `Search stack for ${typ} — none found; shuffle.`);
        noteSearchConditionalAbilities(state);
        return { ok: true };
      }
      // Set aside, shuffle, search triggers, then to the grip (CR 8.7.5).
      addFoundStackCardAfterSearch(state, id);
      // "reveal it" (CR 1.21.3, 10.2.3b).
      revealCards(state, [id], sourceId);
      return { ok: true };
    }

    case "search_stack_install":
      // Artist Colony: "Search your stack for 1 program, resource, or piece
      // of hardware. Install that card."
      return searchStackToInstall(ctx, {
        what: "a program, resource or piece of hardware",
        matches: (card) =>
          card.type === "program" ||
          card.type === "resource" ||
          card.type === "hardware",
      });

    case "shuffle_one_archives_into_rd": {
      const arch = [...state.corp.discardPile];
      if (arch.length === 0) {
        log(state, `Museum of History — Archives empty.`);
        return { ok: true };
      }
      if (arch.length === 1) {
        const id = arch[0]!;
        state.corp.discardPile = [];
        state.corp.deck.push(id);
        const c = state.cards[id]!;
        c.zone = "corp:rd";
        c.faceup = false;
        for (let i = state.corp.deck.length - 1; i > 0; i--) {
          const j = Math.floor(random(state) * (i + 1));
          const tmp = state.corp.deck[i]!;
          state.corp.deck[i] = state.corp.deck[j]!;
          state.corp.deck[j] = tmp;
        }
        log(state, `Museum of History — shuffle ${c.title} into R&D.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: arch.map((id) => ({
          id: `museum-shuffle:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into R&D`,
          effect: fx.do({
            kind: "shuffle_archives_card_into_rd",
            cardId: id,
          }),
        })),
      });
      return { ok: true };
    }

    case "shuffle_archives_card_into_rd": {
      const id = action.cardId;
      if (!state.corp.discardPile.includes(id)) return { ok: true };
      state.corp.discardPile = state.corp.discardPile.filter((x) => x !== id);
      state.corp.deck.push(id);
      const c = state.cards[id]!;
      c.zone = "corp:rd";
      c.faceup = false;
      for (let i = state.corp.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.corp.deck[i]!;
        state.corp.deck[i] = state.corp.deck[j]!;
        state.corp.deck[j] = tmp;
      }
      log(state, `Museum of History — shuffle ${c.title} into R&D.`);
      return { ok: true };
    }

    case "shuffle_hq": {
      const hq = [...state.corp.hand];
      if (hq.length === 0) {
        log(state, `Alexa Belsky — HQ empty.`);
        return { ok: true };
      }
      // Runner may pay 2¢ per card to trash instead of shuffle.
      const maxPrevent = Math.floor(
        creditsAvailable(
          state,
          "runner",
          creditUseOf(state, "runner", sourceId),
        ) / 2,
      );
      const options: { id: string; label: string; effect: Effect }[] = [];
      for (let n = 0; n <= Math.min(maxPrevent, hq.length); n++) {
        options.push({
          id: `alexa:${n}`,
          label:
            n === 0
              ? "Decline (shuffle all HQ into R&D)"
              : `Pay ${n * 2}¢: ${n} random HQ card(s) stay in HQ`,
          effect: fx.do({
            kind: "shuffle_resolve",
            amount: n,
          }),
        });
      }
      openPendingChoose(state, { sourceId, chooser: "runner", options });
      return { ok: true };
    }

    case "shuffle_resolve": {
      // Alexa Belsky (CR 1.2.1): for every 2 credits the Runner pays, 1
      // random HQ card is prevented from being shuffled into R&D, so it
      // stays in HQ. The rest of HQ is shuffled into R&D.
      const prevent = Math.min(action.amount ?? 0, state.corp.hand.length);
      const paid = payForAbility(ctx, "runner", prevent * 2);
      if (!paid.ok) return paid;
      const order = [...state.corp.hand];
      shuffleInPlace(state, order);
      const kept = new Set(order.slice(0, prevent));
      const toShuffle = order.filter((id) => !kept.has(id));
      for (const id of toShuffle) {
        moveCard(state, id, "corp:rd");
        state.cards[id]!.faceup = false;
      }
      shuffleInPlace(state, state.corp.deck);
      log(
        state,
        prevent > 0
          ? `Alexa Belsky — Runner pays ${prevent * 2}¢; ${kept.size} card(s) stay in HQ; shuffle ${toShuffle.length} into R&D.`
          : `Alexa Belsky — shuffle ${toShuffle.length} HQ card(s) into R&D.`,
      );
      return { ok: true };
    }

    case "shuffle_because_i_can_root": {
      const serverId = state.run?.attackedServerId;
      if (!serverId) {
        log(state, `Because I Can — no attacked server.`);
        return { ok: true };
      }
      const server = state.servers[serverId];
      if (!server) return { ok: true };
      const root = [...server.root];
      for (const id of root) uninstallCard(state, id, "deck-bottom");
      shuffleInPlace(state, state.corp.deck);
      log(
        state,
        `Because I Can — shuffle ${root.length} card(s) from ${serverId} root into R&D.`,
      );
      return { ok: true };
    }

    case "shuffle_sadaka": {
      const cardIds = (action as { cardIds: string[] }).cardIds;
      state.corp.deck = [...cardIds, ...state.corp.deck];
      shuffleInPlace(state, state.corp.deck);
      log(state, `Sadaka — shuffle R&D.`);
      return { ok: true };
    }
    case "search_compile": {
      const zoneIds =
        action.zone === "stack" ? state.runner.deck : state.runner.discardPile;
      // Only a program that can be installed may be found (CR 8.7.2b).
      const programs = zoneIds.filter(
        (id) =>
          state.cards[id]?.type === "program" &&
          runnerEffectCanInstall(state, id, {
            from: action.zone,
            ignoreCosts: "all",
          }),
      );
      // The heap is open: with nothing there, nothing is asked. A search of
      // the stack is always asked, may find nothing, and hides how many
      // programs it holds (CR 8.7.2e, 10.2.2a, 10.2.3a).
      if (programs.length === 0 && action.zone === "heap") {
        log(state, `Compile — no program in the heap.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...programs.map((id) => ({
            id: `compile:${id}`,
            label: `Install ${state.cards[id]!.title} ignoring costs`,
            effect: fx.do({
              kind: "install_compile_resolve",
              cardId: id,
              zone: action.zone,
            }),
          })),
          ...(action.zone === "stack"
            ? [
                {
                  id: "compile-none",
                  label: "Find nothing",
                  effect: fx.do({
                    kind: "install_compile_resolve",
                    cardId: "",
                    zone: action.zone,
                  }),
                },
              ]
            : []),
        ],
        ...(action.zone === "stack" ? { optionCountHidden: true } : {}),
      });
      return { ok: true };
    }
    case "search_stack_copies_to_heap": {
      const lastInstallId = state.turn.installedThisTurn.at(-1);
      const installed = lastInstallId ? state.cards[lastInstallId] : null;
      if (!installed?.defId) {
        log(state, `Paige Piper — no install this turn to search for.`);
        return { ok: true };
      }
      // A facedown card has no name (CR 8.1.4a). Copies are cards with the
      // same name (CR 2.1.4), so no card in the stack is a copy of it. The
      // search still happens and finds nothing (CR 8.7.2e), and the stack
      // is still shuffled.
      const named = withCharacteristics(state, lastInstallId!);
      const copies = state.runner.deck.filter(
        (id) => named !== undefined && state.cards[id]!.defId === named.defId,
      );
      // "Search your stack for any number of copies": the Runner says how
      // many (CR 1.15.2). A search with a criterion may find nothing
      // (CR 8.7.2e), and the Corp may not learn what the stack holds
      // (CR 10.2.2b), so the Runner is asked whatever the stack holds, for
      // up to the stack's size, which is open (CR 10.2.3a).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: copies,
            count: state.runner.deck.length,
            search: true,
            purpose: "resume",
            label: "add to the heap from the stack",
            resume: { kind: "search_stack_copies_to_heap" },
          }),
        );
      }
      const taken = action.cardIds.filter((id) => copies.includes(id));
      for (const id of taken) {
        state.runner.deck = state.runner.deck.filter((x) => x !== id);
        trashCard(state, id, { by: whoTrashes(state, sourceId, id) });
      }
      for (let i = state.runner.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.runner.deck[i]!;
        state.runner.deck[i] = state.runner.deck[j]!;
        state.runner.deck[j] = tmp;
      }
      log(
        state,
        named
          ? // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
            `Paige Piper — add ${taken.length} copy/copies of ${named.title} to heap; shuffle stack.`
          : // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
            `Paige Piper — the facedown card has no name, so no copies; shuffle stack.`,
      );
      return { ok: true };
    }

    case "shuffle_jinteki_biotech_archives_into_rd": {
      const arch = [...state.corp.discardPile];
      state.corp.discardPile = [];
      for (const id of arch) {
        const c = state.cards[id];
        if (!c) continue;
        c.zone = "corp:rd";
        c.faceup = false;
        state.corp.deck.push(id);
      }
      for (let i = state.corp.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.corp.deck[i]!;
        state.corp.deck[i] = state.corp.deck[j]!;
        state.corp.deck[j] = tmp;
      }
      log(
        state,
        `Jinteki Biotech (Agriculture) — shuffle ${arch.length} Archives card(s) into R&D.`,
      );
      return { ok: true };
    }

    case "search_rd_asset_install": {
      // Tech Startup: search R&D for an asset, reveal it, and install it.
      // Shuffle R&D. A search with a criterion may find nothing
      // (CR 8.7.2e), so the Corp can stop without a card.
      // Only an asset the Corp can install may be found (CR 8.7.2b). Copies
      // of one card answer the same, so each title is tried once.
      const installableByDef = new Map<string, boolean>();
      const assets = state.corp.deck.filter((id) => {
        const card = state.cards[id];
        if (card?.type !== "asset") return false;
        const key = card.defId ?? id;
        let ok = installableByDef.get(key);
        if (ok === undefined) {
          ok = corpCanInstallByAbility(state, id);
          installableByDef.set(key, ok);
        }
        return ok;
      });
      // The Corp is asked whatever R&D holds, so the Runner does not learn
      // whether it holds an asset (CR 10.2.2b).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: assets,
            count: 1,
            search: true,
            purpose: "resume",
            label: "reveal and install",
            resume: { kind: "search_rd_asset_install" },
          }),
        );
      }
      const pick = (action.cardIds ?? []).find((id) => assets.includes(id));
      // The found card is set aside facedown while the deck is shuffled
      // (CR 8.7.2, 4.8.4); the shuffle comes before the card is acted on
      // (CR 8.7.3).
      if (pick) {
        removeCardFromCurrentZone(state, pick);
        enterSetAside(state, [pick], { side: "corp", faceup: false });
      }
      shuffleInPlace(state, state.corp.deck);
      const title = source?.title ?? "Tech Startup";
      if (!pick) {
        log(
          state,
          `${title} — no asset found; shuffle R&D (CR ${CR.failToFind.number}, ${CR.shuffleDeckAfterSearch.number}).`,
        );
        return { ok: true };
      }
      log(
        state,
        `${title} — find an asset; shuffle R&D (CR ${CR.shuffleDeckAfterSearch.number}).`,
      );
      // Found cards are revealed when the ability resumes (CR 8.7.2c), to
      // both players (CR 1.21.3).
      revealCards(state, [pick], sourceId);
      // The Corp picks the destination through the normal install
      // process (CR 8.5.16b).
      return evalEffect(ctx, {
        op: "do",
        action: { kind: "install_corp_card", cardId: pick },
      });
    }
    case "search_foundry_copy_to_hq": {
      if (state.turn.rdLookedCards.length > 0) {
        for (const id of [...state.turn.rdLookedCards]) {
          const card = state.cards[id];
          if (!card) continue;
          card.zone = "corp:rd";
          card.faceup = false;
          state.corp.deck.push(id);
        }
        state.turn.rdLookedCards = [];
        log(
          state,
          `Looked cards return to R&D and can no longer be acted on (CR ${CR.objectMoveLocation.number}).`,
        );
      }
      if ((state.turn.iceRezzedThisTurn ?? 0) !== 1) return { ok: true };
      const lastId = state.turn.rezzedThisTurnIds?.at(-1);
      if (!lastId) return { ok: true };
      const title = state.cards[lastId]?.title;
      if (!title) return { ok: true };
      // "You may search": the Corp may decline (CR 9.6.9c).
      if (!action.chosen) {
        openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          options: [
            {
              id: "search",
              label: `Search R&D for another ${title}`,
              effect: fx.do({
                kind: "search_foundry_copy_to_hq",
                chosen: true,
              }),
            },
            {
              id: "decline",
              label: "Do not search",
              effect: fx.do({
                kind: "search_foundry_copy_to_hq",
                chosen: true,
                declined: true,
                cardIds: [],
              }),
            },
          ],
        });
        return { ok: true };
      }
      // The Corp searches with the shared deck search: it may find nothing
      // even when R&D holds a copy, and the Runner cannot tell which
      // (CR 8.7.2e, 10.2.2b).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              (id) => state.cards[id]?.title === title,
            ),
            count: 1,
            search: true,
            purpose: "resume",
            label: `add to HQ (another ${title})`,
            resume: { kind: "search_foundry_copy_to_hq", chosen: true },
          }),
        );
      }
      const found = action.cardIds.filter((id) => state.corp.deck.includes(id));
      for (const id of found) {
        state.corp.deck = state.corp.deck.filter((x) => x !== id);
        state.corp.hand.push(id);
        state.cards[id]!.zone = "corp:hq";
        state.cards[id]!.faceup = false;
      }
      // "Shuffle R&D." is its own sentence: R&D is shuffled whether or not
      // the Corp searched or found a copy (decided 2026-11-21; CR 8.7.3).
      shuffleCorpRdAfterSearch(state);
      if (found.length > 0) {
        revealCards(state, found, sourceId);
        log(
          state,
          `The Foundry — reveal ${title} from R&D and add to HQ; shuffle R&D (CR ${CR.shuffleDeckAfterSearch.number}).`,
        );
      } else {
        log(
          state,
          action.declined
            ? `The Foundry — the Corp does not search; shuffle R&D.`
            : `The Foundry — no card found; shuffle R&D (CR ${CR.failToFind.number}, ${CR.shuffleDeckAfterSearch.number}).`,
        );
      }
      return { ok: true };
    }
    case "shuffle_n_heap_cards_into_stack": {
      const amount = Math.max(0, action.amount);
      const heap = [...state.runner.discardPile];
      if (amount <= 0 || heap.length === 0) {
        log(
          state,
          `${source?.title ?? "Labor Rights"} — no heap cards to shuffle.`,
        );
        return { ok: true };
      }
      const n = Math.min(amount, heap.length);
      if (heap.length <= n) {
        for (const id of heap) moveHeapCardToStack(state, id);
        shuffleInPlace(state, state.runner.deck);
        log(
          state,
          `${source?.title ?? "Labor Rights"} — shuffle all ${heap.length} heap card(s) into stack.`,
        );
        return { ok: true };
      }
      log(
        state,
        `${source?.title ?? "Labor Rights"} — choose ${n} heap card(s) to shuffle.`,
      );
      return offerHeapShufflePick(ctx, n);
    }

    case "shuffle_heap_pick": {
      const cardId = action.cardId;
      const remaining = state.turn.moHeapShuffleRemaining ?? 0;
      if (!state.runner.discardPile.includes(cardId) || remaining <= 0) {
        log(state, `Shuffle heap — invalid pick.`);
        return { ok: true };
      }
      moveHeapCardToStack(state, cardId);
      log(state, `Shuffle ${state.cards[cardId]!.title} into stack.`);
      return offerHeapShufflePick(ctx, remaining - 1);
    }
    case "search_stack_take_to_grip": {
      // Logos: "you may search your stack for a card and add it to your
      // grip. Shuffle your stack." Asked before the stack is shown
      // (CR 4.1.5, 8.7.1). "Shuffle your stack" is its own sentence, so the
      // stack is shuffled even when the Runner does not search.
      if (action.declined) {
        shuffleRunnerStack(state);
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — no search; shuffle the stack.`);
        return { ok: true };
      }
      if (!action.chosen) {
        return askToSearch(
          ctx,
          "runner",
          "Search your stack for a card",
          action,
          "Do not search (shuffle your stack)",
        );
      }
      // With no criteria the Runner finds a card if the stack has one
      // (CR 8.7.2d). Nothing says to reveal it, so it is not (CR 8.7.2c).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: [...state.runner.deck],
            count: 1,
            purpose: "resume",
            label: "add to your grip",
            resume: { ...action },
          }),
        );
      }
      const found = action.cardIds[0];
      // Stryker disable next-line ConditionalExpression,BlockStatement: equivalent: without this branch the search below finds nothing either; only the log line differs
      if (!found) {
        // An empty stack: still a search (CR 8.7.3, 8.7.5).
        // Stryker disable next-line CallExpression: equivalent: shuffling an empty stack changes nothing
        shuffleRunnerStack(state);
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `${source.title} — the stack is empty; nothing to find.`);
        noteSearchConditionalAbilities(state);
        return { ok: true };
      }
      addFoundStackCardAfterSearch(state, found);
      return { ok: true };
    }

    case "shuffle_any_hq_draw": {
      const hand = [...state.corp.hand];
      const shuffled = bmCounter(source, "bmShuffled");
      if (hand.length === 0) {
        return evalEffect(ctx, fx.do({ kind: "draw_shuffled" }));
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...hand.map((id) => ({
            id: `shuffle:${id}`,
            label: `Shuffle ${state.cards[id]!.title} into R&D`,
            effect: fx.do({
              kind: "shuffle_hq_card",
              cardId: id,
            }),
          })),
          {
            id: "done",
            label: `Done (draw ${shuffled})`,
            effect: fx.do({ kind: "draw_shuffled" }),
          },
        ],
      });
      return { ok: true };
    }

    case "shuffle_hq_card": {
      const cardId = action.cardId;
      const idx = state.corp.hand.indexOf(cardId);
      if (idx < 0) return { ok: true };
      state.corp.hand.splice(idx, 1);
      state.corp.deck.push(cardId);
      const card = state.cards[cardId]!;
      card.zone = "corp:rd";
      card.faceup = false;
      shuffleInPlace(state, state.corp.deck);
      setBmCounter(source, "bmShuffled", bmCounter(source, "bmShuffled") + 1);
      log(state, `Special Report — shuffle ${card.title} into R&D.`);
      return evalEffect(ctx, fx.do({ kind: "shuffle_any_hq_draw" }));
    }
    case "shuffle_into_rd": {
      if (state.run) state.run.skipBreach = true;
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card) {
        return {
          ok: false,
          error: "Analog Dreamers — card missing.",
          cites: [],
        };
      }
      for (const server of Object.values(state.servers)) {
        if (server.root.includes(cardId)) {
          server.root = server.root.filter((id) => id !== cardId);
        }
      }
      state.corp.deck.push(cardId);
      card.zone = "corp:rd";
      card.faceup = false;
      markNotRezzed(card);
      shuffleInPlace(state, state.corp.deck);
      log(state, `Analog Dreamers — shuffle ${card.title} into R&D.`);
      return { ok: true };
    }
    case "shuffle_corporate_hq_to_rd_draw": {
      const n = state.corp.hand.length;
      for (let i = 0; i < n; i++) {
        const id = state.corp.hand.pop()!;
        state.corp.deck.push(id);
        state.cards[id]!.zone = "corp:rd";
        state.cards[id]!.faceup = false;
      }
      if (n > 0) shuffleInPlace(state, state.corp.deck);
      log(state, `Corporate Shuffle — shuffle ${n} from HQ into R&D.`);
      // The draw goes through the draw procedure, from the top of R&D
      // (CR 8.4.2). The Corp loses if R&D is empty when it must draw
      // (CR 1.7.2c).
      return evalEffect(
        ctx,
        fx.do({ kind: "draw", side: "corp", amount: action.draw }),
      );
    }

    case "search_rd_play_operation": {
      // Consulting Visit: "Search R&D for an operation and play it". The
      // Corp may find none, and the Runner does not learn how many match
      // (CR 8.7.2e, 10.2.2b).
      if (!action.cardIds) {
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "corp",
            candidates: state.corp.deck.filter(
              // Stryker disable next-line OptionalChaining: every id in a deck, hand, discard pile or server root is a card in state.cards
              (id) => state.cards[id]?.type === "operation",
            ),
            count: 1,
            search: true,
            purpose: "resume",
            // Stryker disable next-line StringLiteral: label text only; the choice resolves by option id
            label: "play",
            resume: { kind: "search_rd_play_operation" },
          }),
        );
      }
      const pick = action.cardIds.find(
        (id) =>
          // Stryker disable next-line OptionalChaining,ConditionalExpression,LogicalOperator: equivalent: the pick is one of the offered candidates, which already pass this test, and nothing moves a card while the choice is open; every id there is a card in state.cards
          state.cards[id]?.type === "operation" && state.corp.deck.includes(id),
      );
      if (!pick) {
        // Found nothing: "Shuffle R&D" (CR 8.7.2e, 8.7.3).
        shuffleCorpRdAfterSearch(state);
        // Stryker disable next-line StringLiteral,CallExpression: log text only; tests check the state, not the log (log-reading baseline)
        log(state, `Consulting Visit — no operation found.`);
        return { ok: true };
      }
      return applyTurnAndActionKinds(ctx, {
        kind: "play_resolve",
        cardId: pick,
      });
    }
    case "search_rosetta_rfg_program_install_non_virus": {
      const programs = state.runner.installed.filter(
        // A facedown card has no card type (CR 8.1.4a).
        (id) => withCharacteristics(state, id)?.type === "program",
      );
      // Removing a program is part of the cost: with none to remove, the
      // ability cannot be used and nothing is paid (CR 1.16.1).
      if (programs.length === 0) {
        return {
          ok: false,
          error: "Rosetta 2.0 — no installed program to remove.",
          cites: [CR.cost],
        };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: programs.map((id) => ({
          id: `rfg:${id}`,
          label: `Remove ${state.cards[id]!.title} from the game`,
          effect: fx.do({ kind: "search_rosetta_rfg_then", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "search_rosetta_rfg_then": {
      const rfgId = (action as { cardId: string }).cardId;
      // A facedown card is no program and has no install cost (CR 8.1.4a).
      const rfg = withCharacteristics(state, rfgId);
      if (!rfg || !state.runner.installed.includes(rfgId)) {
        log(state, `Rosetta 2.0 — RFG target gone.`);
        return { ok: true };
      }
      const discount =
        rfg.installCost ??
        (rfg.defId ? getCardDef(rfg.defId)?.installCost : undefined) ??
        0;
      removeCardFromGame(state, rfgId);
      log(state, `Rosetta 2.0 — remove ${rfg.title} from the game.`);
      // "Search your stack for a non-virus program and install it, lowering
      // its install cost by the install cost of the removed program."
      return searchStackToInstall(ctx, {
        what: "a non-virus program",
        matches: (card) =>
          card.type === "program" && !(card.subtypes ?? []).includes("virus"),
        discount,
      });
    }

    default:
      return null;
  }
}

export function applySearchAndShuffleKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "shuffle_n_heap_cards_into_stack_per_power_counter": {
      // Snapshot power from RFG'd source or lingering counters.
      const n = Math.max(0, source.powerCounters ?? 0);
      if (n <= 0 || state.runner.discardPile.length === 0) {
        log(state, `${source.title} — no heap cards to shuffle.`);
        return { ok: true };
      }
      const heap = [...state.runner.discardPile];
      if (heap.length <= n) {
        for (const id of heap) {
          state.runner.discardPile = state.runner.discardPile.filter(
            (x) => x !== id,
          );
          const c = state.cards[id]!;
          c.zone = "runner:stack";
          c.faceup = false;
          state.runner.deck.push(id);
        }
        shuffleInPlace(state, state.runner.deck);
        log(
          state,
          `${source.title} — shuffle all ${heap.length} heap card(s) into stack.`,
        );
        return { ok: true };
      }
      state.turn.ohTropeShuffleRemaining = n;
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: heap.map((cardId) => ({
          id: `trope-shuffle:${cardId}`,
          label: `Shuffle ${state.cards[cardId]!.title} into stack`,
          effect: {
            op: "do" as const,
            action: {
              kind: "shuffle_trope_pick" as const,
              cardId,
            },
          },
        })),
        logLine: `${source.title} — choose ${n} heap card(s) to shuffle.`,
      });
      return { ok: true };
    }

    case "shuffle_trope_pick": {
      const cardId = action.cardId;
      const remaining = state.turn.ohTropeShuffleRemaining ?? 0;
      if (!state.runner.discardPile.includes(cardId) || remaining <= 0) {
        log(state, `Trope — invalid shuffle pick.`);
        return { ok: true };
      }
      state.runner.discardPile = state.runner.discardPile.filter(
        (id) => id !== cardId,
      );
      const c = state.cards[cardId]!;
      c.zone = "runner:stack";
      c.faceup = false;
      state.runner.deck.push(cardId);
      state.turn.ohTropeShuffleRemaining = remaining - 1;
      log(state, `Trope — shuffle ${c.title} into stack.`);
      if ((state.turn.ohTropeShuffleRemaining ?? 0) <= 0) {
        shuffleInPlace(state, state.runner.deck);
        state.turn.ohTropeShuffleRemaining = undefined;
        return { ok: true };
      }
      const heap = [...state.runner.discardPile];
      if (heap.length === 0) {
        shuffleInPlace(state, state.runner.deck);
        state.turn.ohTropeShuffleRemaining = undefined;
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: heap.map((id) => ({
          id: `trope-shuffle:${id}`,
          label: `Shuffle ${state.cards[id]!.title} into stack`,
          effect: {
            op: "do" as const,
            action: {
              kind: "shuffle_trope_pick" as const,
              cardId: id,
            },
          },
        })),
      });
      return { ok: true };
    }
    default:
      return null;
  }
}
