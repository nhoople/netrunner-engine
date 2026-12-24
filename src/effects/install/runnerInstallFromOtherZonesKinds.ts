/**
 * Primitive kinds for Runner installs from the stack, the heap, hosted cards
 * and set-aside cards. The kind registry (`applyCoreKinds`) dispatches here.
 */
import {
  type EffectCtx,
  type EvalResult,
  evalEffect,
  applyPrimitive,
} from "../eval.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { chooseCards } from "../triggers/chooseCards.js";
import {
  runnerEffectCanInstall,
  type RunnerEffectInstall,
} from "./runnerEffectInstall.js";
import {
  gripCardsToInstall,
  installLabel,
  installRunnerCardEffect,
} from "./runnerInstallFromGripKinds.js";
import {
  shuffleRunnerStack,
  shuffleRunnerSetAsideIntoStack,
} from "./runnerInstall.js";
import { applyInstallFoundStackCard } from "./runnerStackSearchInstall.js";
import { enterSetAside } from "../../state/zones.js";
import { isBeingInstalled } from "../../state/install/playArea.js";
import { uninstallCard } from "../../state/uninstallAndPosition/uninstall.js";
import type { GameState } from "../../state/types/game.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import { createPendingAbilityInstance } from "../../state/triggers/pendingAbilities.js";
import { nameCardInRun } from "../../state/visibility/runCardNames.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";
import { openHiddenZoneChoice } from "../../state/visibility/hiddenZoneChoice.js";

/** Compile's run-end ability: the program it installed goes to the bottom of the stack. */
export function addCompileInstalledToBottom(state: GameState): void {
  const id = state.run?.winCompileInstalledProgramId;
  if (!id) return;
  const card = state.cards[id];
  if (!card || !state.runner.installed.includes(id)) return;
  uninstallCard(state, id, "deck-bottom", {
    logLine: `Compile — add ${card.title} to bottom of stack.`,
  });
}

type MarkInstalledProgram = Extract<
  Primitive,
  { kind: "mark_installed_program" }
>;

/** Note the program in the run, for the step where the run ends. */
function markForRunEnd(state: GameState, mark: MarkInstalledProgram): void {
  const run = state.run;
  if (!run) return;
  if (mark.until === "run_end_add_to_stack_bottom") {
    // Compile: "When the run ends, add that program to the bottom of your
    // stack if it is still installed."
    nameCardInRun(run, "winCompileInstalledProgramId", mark.cardId);
  } else if (mark.unlessSubtype !== undefined) {
    // Arissana: "When that run ends, trash that program if it is not a
    // trojan."
    nameCardInRun(run, "identityInstalledProgramId", mark.cardId);
    run.identityInstalledProgramTrashUnlessSubtype = mark.unlessSubtype;
  } else {
    // Diana's Hunt: "When that run ends, trash all programs installed this
    // way."
    run.dianaInstalledProgramIds = [
      // Stryker disable next-line ArrayDeclaration: a run starts with an empty list
      ...(run.dianaInstalledProgramIds ?? []),
      mark.cardId,
    ];
  }
}

export function applyRunnerInstallFromOtherZonesKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "install_set_aside":
      // Gachapon: "You may install a program or virtual resource from among
      // them, paying 2 less" (CR 8.5.16, set aside per CR 4.8.3).
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: "set-aside",
          discount: Math.max(0, action.discount),
        }),
      );

    case "mark_installed_program": {
      // The program an ability found and installed: the new object the
      // install put into play (CR 1.12.1, 9.1.6).
      if (!state.runner.installed.includes(action.cardId)) return { ok: true };
      if (action.until === "turn_end_remove_from_game") {
        // Kabonesa Wu: "If that program is still installed when your turn
        // ends, remove it from the game."
        (state.turn.dtwnKabonesaTrackedInstallIds ??= []).push(action.cardId);
        return { ok: true };
      }
      if (action.until !== "run_end_return_to_stack") {
        markForRunEnd(state, action);
        return { ok: true };
      }
      // Beta Build: "When that run ends, if that program has not been
      // uninstalled, add it to the top of your stack."
      if (state.run) {
        nameCardInRun(state.run, "betaBuildTrackedInstallId", action.cardId);
      } else {
        // The run starts after the install; it takes the id from Beta Build.
        (
          source as { betaBuildPendingTrackId?: string }
        ).betaBuildPendingTrackId = action.cardId;
      }
      return { ok: true };
    }

    case "may_install_one_hosted_program": {
      // Madani: "Install 1 hosted program (paying its install cost)". The
      // hosted programs are faceup; one that cannot be installed is not
      // offered (CR 8.5.14).
      const hosted = (source.hostedCardIds ?? []).filter(
        (id) =>
          state.cards[id]?.type === "program" &&
          runnerEffectCanInstall(state, id, fromHost(sourceId)),
      );
      if (hosted.length === 0) {
        log(state, `${source.title} — no hosted program can be installed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: hosted.map((cardId) => ({
          id: cardId,
          label: installLabel(state, cardId, fromHost(sourceId)),
          effect: fx.do({ kind: "install_hosted_program", cardId }),
        })),
        logLine: `${source.title} — install 1 hosted program.`,
      });
      return { ok: true };
    }

    case "install_hosted_program": {
      const card = state.cards[action.cardId];
      if (
        card?.type !== "program" ||
        !(source.hostedCardIds ?? []).includes(action.cardId)
      ) {
        log(state, `${source.title} — that program is not hosted here.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, fromHost(sourceId)),
      );
    }

    case "may_install_one_hosted_card": {
      // Paule's Café: "1[credit]: Install 1 hosted card. The first card you
      // install this way during each of your turns costs 1[credit] less to
      // install for each unique connection resource you have installed."
      const discountFlag = Boolean(
        action.firstThisTurnDiscountPerUniqueConnection,
      );
      const spec = (): RunnerEffectInstall => ({
        ...fromHost(sourceId),
        discount: discountFlag ? paulesCafeDiscount(state) : 0,
      });
      const hosted = (source.hostedCardIds ?? []).filter((id) => {
        const t = state.cards[id]?.type;
        return (
          (t === "program" || t === "hardware") &&
          runnerEffectCanInstall(state, id, spec())
        );
      });
      if (hosted.length === 0) {
        log(state, `${source.title} — no hosted card can be installed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: hosted.map((cardId) => ({
          id: cardId,
          label: installLabel(state, cardId, spec()),
          effect: {
            op: "do" as const,
            action: {
              kind: "install_hosted_card" as const,
              cardId,
              ...(discountFlag
                ? { firstThisTurnDiscountPerUniqueConnection: true }
                : {}),
            },
          },
        })),
        logLine: `${source.title} — install 1 hosted card.`,
      });
      return { ok: true };
    }

    case "install_hosted_card": {
      const card = state.cards[action.cardId];
      if (
        (card?.type !== "program" && card?.type !== "hardware") ||
        !(source.hostedCardIds ?? []).includes(action.cardId)
      ) {
        log(state, `${source.title} — that card is not hosted here.`);
        return { ok: true };
      }
      const discount = action.firstThisTurnDiscountPerUniqueConnection
        ? paulesCafeDiscount(state)
        : 0;
      const usesDiscount =
        Boolean(action.firstThisTurnDiscountPerUniqueConnection) &&
        state.activeSide === "runner" &&
        !state.turn.paulesCafeInstallUsedThisTurn;
      const installed = evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          ...fromHost(sourceId),
          ...(discount ? { discount } : {}),
        }),
      );
      // The first card installed this way this turn used the discount. The
      // install may still wait in the play area for the Runner to trash
      // programs for memory (CR 8.5.6c); it counts once it got that far.
      if (
        usesDiscount &&
        (state.runner.installed.includes(action.cardId) ||
          isBeingInstalled(state, action.cardId))
      ) {
        state.turn.paulesCafeInstallUsedThisTurn = true;
      }
      return installed;
    }

    case "install_program_from_stack_or_heap_free": {
      // The printed "Search either your stack or your heap for 1 program."
      //
      // The player searching picks where to look, then the card it finds
      // (CR 8.7.1, 1.15.2).
      if (!action.from) {
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: (["stack", "heap"] as const).map((from) => ({
            id: `search-${from}`,
            label: `Search your ${from} for 1 program`,
            effect: fx.do({
              kind: "install_program_from_stack_or_heap_free",
              from,
            }),
          })),
          logLine: `${source?.title ?? "Test Run"} — the Runner chooses to search the stack or the heap.`,
        });
        return { ok: true };
      }
      const fromStackSearch = action.from === "stack";
      if (!action.cardIds) {
        const zone = fromStackSearch
          ? state.runner.deck
          : state.runner.discardPile;
        // A deck search may find nothing, and the Corp does not learn how
        // many programs the stack holds (CR 8.7.2e, 10.2.2b). The heap is
        // not a deck: a program there must be found (8.7.2e grants failing
        // to find only for a deck), and the heap is open to both players.
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: zone.filter(
              (cid) =>
                state.cards[cid]?.type === "program" &&
                runnerEffectCanInstall(state, cid, {
                  from: action.from!,
                  ignoreCosts: "all",
                }),
            ),
            count: 1,
            ...(fromStackSearch ? { search: true } : { open: true }),
            purpose: "resume",
            label: "install ignoring all costs",
            resume: {
              kind: "install_program_from_stack_or_heap_free",
              from: action.from,
            },
          }),
        );
      }
      const zoneNow = fromStackSearch
        ? state.runner.deck
        : state.runner.discardPile;
      const id = action.cardIds.find((cid) => zoneNow.includes(cid));
      // The stack is shuffled once the search is complete, before the found
      // card is installed (CR 8.7.3).
      if (fromStackSearch) {
        shuffleRunnerStack(state);
        log(
          state,
          `${source?.title ?? "Test Run"} — shuffle the stack after searching it (CR ${CR.shuffleDeckAfterSearch.number}).`,
        );
      }
      if (!id) {
        log(
          state,
          `${source?.title ?? "Test Run"} — no program found in the ${action.from}.`,
        );
        return { ok: true };
      }
      const card = state.cards[id]!;
      const title = source?.title ?? "Test Run";
      // "When your turn ends, if that program has not been uninstalled, add
      // it to the top of your stack": a lingering effect, independent of
      // Test Run (CR 9.1.6). The turn-end step checks it is still installed.
      log(
        state,
        `${title} creates a lingering effect: ${card.title} returns to the stack at the end of the turn, independent of ${title}. ${title} is fully resolved (CR ${CR.playingLingeringEffects.number}).`,
      );
      // Exile treats a program found in the heap, then installed, as
      // installed from the heap (CR 4.8.3): the procedure fires it.
      return evalEffect(
        ctx,
        installRunnerCardEffect(id, {
          from: action.from,
          ignoreCosts: "all",
          returnToStackAtTurnEnd: true,
        }),
      );
    }

    case "may_install_from_heap": {
      const types = new Set(action.types);
      const spec: RunnerEffectInstall = {
        from: "heap",
        discount: Math.max(0, action.discount ?? 0),
      };
      const candidates = state.runner.discardPile.filter((id) => {
        const c = state.cards[id];
        return (
          c &&
          types.has(c.type as "program" | "hardware" | "resource") &&
          runnerEffectCanInstall(state, id, spec)
        );
      });
      if (candidates.length === 0) {
        log(
          state,
          `${source.title} — may install from heap: none can be installed.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...candidates.map((id) => ({
            id: `install:${id}`,
            label: installLabel(state, id, spec),
            effect: installRunnerCardEffect(id, spec),
          })),
          {
            id: "decline",
            label: "Decline",
            effect: fx.gainCredits("runner", 0),
          },
        ],
        logLine: `${source.title} — may install from heap (${[...types].join("/")}).`,
      });
      return { ok: true };
    }

    case "install_scavenge_program": {
      const discount = Math.max(
        0,
        state.turn.lastTrashedOwnProgramInstallCost ?? 0,
      );
      const fromGrip: RunnerEffectInstall = { from: "grip", discount };
      const fromHeap: RunnerEffectInstall = { from: "heap", discount };
      const options = [
        ...gripCardsToInstall(state, fromGrip, { types: ["program"] }).map(
          (id) => ({
            id: `scavenge-grip:${id}`,
            label: `${installLabel(state, id, fromGrip)} (from grip)`,
            effect: installRunnerCardEffect(id, fromGrip),
          }),
        ),
        ...state.runner.discardPile
          .filter(
            (id) =>
              state.cards[id]?.type === "program" &&
              runnerEffectCanInstall(state, id, fromHeap),
          )
          .map((id) => ({
            id: `scavenge-heap:${id}`,
            label: `${installLabel(state, id, fromHeap)} (from heap)`,
            effect: installRunnerCardEffect(id, fromHeap),
          })),
      ];
      // Asked whenever the grip holds a card the Corp cannot see, even with
      // one program or none, its count hidden whichever zones hold them:
      // whether the choice opens, or what it shows, would tell the Corp
      // whether a grip program qualifies (CR 10.2.2a, 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "runner",
        pool: state.runner.hand,
        options,
        logLine: `${source.title} — choose a program to install (${discount}¢ discount; CR ${CR.runnerBasicInstall.number}).`,
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) log(state, `${source.title} — no program can be installed.`);
      return { ok: true };
    }

    case "install_from_heap": {
      const types = new Set(action.types);
      const spec: RunnerEffectInstall = {
        from: "heap",
        discount: Math.max(0, action.discount ?? 0),
      };
      const candidates = state.runner.discardPile.filter((id) => {
        const c = state.cards[id];
        return (
          c &&
          types.has(c.type as "program" | "hardware" | "resource") &&
          runnerEffectCanInstall(state, id, spec)
        );
      });
      if (candidates.length === 0) {
        log(
          state,
          `${source.title} — install from heap: none can be installed.`,
        );
        return { ok: true };
      }
      if (candidates.length === 1) {
        return evalEffect(ctx, installRunnerCardEffect(candidates[0]!, spec));
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => ({
          id: `install:${id}`,
          label: installLabel(state, id, spec),
          effect: installRunnerCardEffect(id, spec),
        })),
        logLine: `${source.title} — install from heap (${[...types].join("/")}).`,
      });
      return { ok: true };
    }

    case "install_set_aside_program": {
      // Spark of Inspiration: "You may install that program, paying 10
      // less. Shuffle the remaining cards into your stack." The rest are
      // shuffled in whether or not the install goes ahead.
      const shuffle = fx.shuffleRunnerSetAsideIntoStack();
      return evalEffect(
        ctx,
        installRunnerCardEffect(
          action.cardId,
          { from: "set-aside", discount: Math.max(0, action.discount) },
          shuffle,
          shuffle,
        ),
      );
    }

    case "install_heap_card":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: "heap",
          discount: action.discount,
        }),
      );

    case "install_stack_card":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: "stack",
          discount: Math.max(0, action.discount),
        }),
      );

    case "install_hosted_card_ignore_costs": {
      // Personal Workshop: "When there are no power counters left on a
      // hosted card, install it, ignoring all costs." Marked pending by
      // `markWorkshopInstalls`. If it cannot be installed it stays hosted
      // (CR 1.2.3, 8.5.14), and the ability waits for the next timing
      // step before it can be marked again (CR 9.6.7d).
      const card = state.cards[action.cardId];
      if (
        (card?.type !== "program" && card?.type !== "hardware") ||
        !(source.hostedCardIds ?? []).includes(action.cardId)
      ) {
        log(state, `${source.title} — that card is not hosted here.`);
        return { ok: true };
      }
      const installed = evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          ...fromHost(sourceId),
          ignoreCosts: "all",
        }),
      );
      if (state.cards[action.cardId]?.zone === `hosted:${sourceId}`) {
        noteStaticConditionNoEffect(state, sourceId);
      }
      return installed;
    }

    case "install_up_to_from_heap_facedown": {
      return applyPrimitive(ctx, {
        kind: "install_up_to_from_heap_facedown_continue",
        remaining: Math.max(0, action.max),
      });
    }

    case "install_up_to_from_heap_facedown_continue": {
      // Reboot: "install up to 5 cards from your heap facedown", one at a
      // time (CR 8.5.5), each through the install procedure (CR 8.1.4).
      let remaining = Math.max(0, action.remaining);
      const spec: RunnerEffectInstall = { from: "heap", facedown: true };
      if (action.justInstalledId) {
        const installed = evalEffect(
          ctx,
          installRunnerCardEffect(action.justInstalledId, spec),
        );
        if (!installed.ok) return installed;
        if (state.runner.installed.includes(action.justInstalledId)) {
          remaining = Math.max(0, remaining - 1);
        }
      }
      const heap = state.runner.discardPile.filter((id) =>
        runnerEffectCanInstall(state, id, spec),
      );
      if (remaining <= 0 || heap.length === 0) {
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "done-heap-facedown",
            label: "Done",
            effect: fx.gainCredits("runner", 0),
          },
          ...heap.map((id) => ({
            id: `heap-fd:${id}`,
            label: installLabel(state, id, spec),
            effect: {
              op: "do" as const,
              action: {
                kind: "install_up_to_from_heap_facedown_continue" as const,
                remaining,
                justInstalledId: id,
              },
            },
          })),
        ],
        logLine: `Install up to ${remaining} more from heap facedown.`,
      });
      return { ok: true };
    }

    case "install_on_daemon":
      // Muse: "Otherwise, install it on this program."
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: action.from,
          hostId: sourceId,
        }),
      );

    case "install_wizard_chest": {
      // "Install it, ignoring all costs", then the rest of the set-aside
      // cards are shuffled into the stack.
      const shuffle = fx.shuffleRunnerSetAsideIntoStack();
      return evalEffect(
        ctx,
        installRunnerCardEffect(
          action.cardId,
          { from: "set-aside", ignoreCosts: "all" },
          shuffle,
          shuffle,
        ),
      );
    }

    case "install_heap_paying_click": {
      // Jeitinho-class: spend [click] to install it from the heap, paying
      // its install cost.
      const spec: RunnerEffectInstall = { from: "heap" };
      if (!runnerEffectCanInstall(state, action.cardId, spec)) {
        log(state, `install_heap_paying_click — the card cannot be installed.`);
        return { ok: true };
      }
      if (state.runner.clicks < action.clickCost) {
        log(state, `install_heap_paying_click — not enough clicks.`);
        return { ok: true };
      }
      state.runner.clicks -= action.clickCost;
      return evalEffect(ctx, installRunnerCardEffect(action.cardId, spec));
    }

    case "wizard_chest_for_type": {
      const aside: string[] = [];
      const matches: string[] = [];
      while (
        state.runner.deck.length > 0 &&
        matches.length < action.untilCount
      ) {
        const id = state.runner.deck.shift()!;
        aside.push(id);
        if (state.cards[id]!.type === action.cardType) {
          matches.push(id);
        }
      }
      enterSetAside(state, aside, {
        side: "runner",
        faceup: true,
        replace: true,
      });
      log(
        state,
        `${source.title} — set aside ${aside.length} card(s); ${matches.length} ${action.cardType}(s).`,
      );
      if (matches.length === 0) {
        shuffleRunnerSetAsideIntoStack(state);
        return { ok: true };
      }
      const installable = matches.filter((id) =>
        runnerEffectCanInstall(state, id, WIZARD_CHEST),
      );
      const options: Array<{ id: string; label: string; effect: Effect }> = [
        ...installable.map((id) => ({
          id: `wizard-install:${id}`,
          label: installLabel(state, id, WIZARD_CHEST),
          effect: {
            op: "do" as const,
            action: {
              kind: "install_wizard_chest" as const,
              cardId: id,
            },
          },
        })),
        {
          id: "decline",
          label: "Decline",
          effect: {
            op: "do" as const,
            action: { kind: "shuffle_runner_set_aside_into_stack" as const },
          },
        },
      ];
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — may install 1 of ${matches.length} ${action.cardType}(s) ignoring costs.`,
      });
      return { ok: true };
    }

    case "install_reclaim_from_heap": {
      // Reclaim: "Install a program, piece of hardware, or virtual resource
      // from your heap, paying its install cost."
      const spec: RunnerEffectInstall = { from: "heap" };
      const candidates = state.runner.discardPile.filter((id) => {
        const c = state.cards[id];
        if (!c) return false;
        const type =
          c.type === "program" ||
          c.type === "hardware" ||
          (c.type === "resource" && (c.subtypes ?? []).includes("virtual"));
        return type && runnerEffectCanInstall(state, id, spec);
      });
      if (candidates.length === 0) {
        log(state, `Reclaim — no card in the heap can be installed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => ({
          id: `reclaim:${id}`,
          label: `${installLabel(state, id, spec)} from the heap`,
          effect: fx.do({ kind: "install_reclaim_resolve", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "install_reclaim_resolve":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, { from: "heap" }),
      );

    case "install_supplier_turn_begin": {
      // The Supplier: "When your turn begins, you may install a hosted card,
      // lowering the install cost by 2."
      const spec: RunnerEffectInstall = { ...fromHost(sourceId), discount: 2 };
      const hosted = (source.hostedCardIds ?? []).filter((id) =>
        runnerEffectCanInstall(state, id, spec),
      );
      if (hosted.length === 0) return { ok: true };
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "decline",
            label: "Do not install hosted card",
            effect: fx.gainCredits("runner", 0),
          },
          ...hosted.map((id) => ({
            id: `install:${id}`,
            label: installLabel(state, id, spec),
            effect: fx.do({ kind: "install_supplier_hosted", cardId: id }),
          })),
        ],
      });
      return { ok: true };
    }
    case "install_supplier_hosted": {
      if (!(source.hostedCardIds ?? []).includes(action.cardId)) {
        log(state, `${source.title} — that card is not hosted here.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          ...fromHost(sourceId),
          discount: 2,
        }),
      );
    }

    case "install_top_n_of_stack_facedown": {
      // Hunting Grounds: "Install the top 3 cards of your stack facedown",
      // one at a time (CR 8.5.5), each through the install procedure
      // (CR 8.1.4).
      const n = action.amount ?? 3;
      for (let i = 0; i < n; i++) {
        const id = state.runner.deck[0];
        if (!id) break;
        const installed = evalEffect(
          ctx,
          installRunnerCardEffect(id, { from: "stack", facedown: true }),
        );
        if (!installed.ok) return installed;
        if (!state.runner.installed.includes(id)) break;
      }
      return { ok: true };
    }

    case "win_compile_bottom_of_stack": {
      addCompileInstalledToBottom(state);
      return { ok: true };
    }

    case "may_install_crowdfunding_from_heap_ignore_costs": {
      const minRuns = action.minSuccessfulRuns ?? 3;
      const spec: RunnerEffectInstall = { from: "heap", ignoreCosts: "all" };
      if (!runnerEffectCanInstall(state, sourceId, spec)) {
        log(state, `Crowdfunding — cannot be installed from the heap.`);
        return { ok: true };
      }
      const runs = state.turn.successfulRunCountThisTurn ?? 0;
      if (runs < minRuns) {
        log(
          state,
          `Crowdfunding — need ${minRuns} successful runs this turn (have ${runs}).`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "accept",
            label: "Install Crowdfunding from heap, ignoring all costs",
            effect: fx.do({ kind: "install_crowdfunding_resolve" }),
          },
          {
            id: "decline",
            label: "Decline",
            effect: fx.gainCredits("runner", 0),
          },
        ],
        logLine: `Crowdfunding — may install from heap ignoring costs (${runs} successful runs).`,
      });
      return { ok: true };
    }

    case "install_crowdfunding_resolve":
      return evalEffect(
        ctx,
        installRunnerCardEffect(sourceId, { from: "heap", ignoreCosts: "all" }),
      );

    case "install_customized_secretary_hosted_program": {
      // Customized Secretary: "[click]: Install a hosted program, paying all
      // install costs."
      const hosted = (source?.hostedCardIds ?? []).filter(
        (id) =>
          state.cards[id]?.type === "program" &&
          runnerEffectCanInstall(state, id, fromHost(sourceId)),
      );
      if (hosted.length === 0) {
        log(
          state,
          `Customized Secretary — no hosted program can be installed.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: hosted.map((cardId) => ({
          id: `install:${cardId}`,
          label: installLabel(state, cardId, fromHost(sourceId)),
          effect: fx.do({ kind: "install_hosted_program", cardId }),
        })),
      });
      return { ok: true };
    }

    case "install_found_stack_card":
      // Rosetta 2.0, Self-modifying Code, Into the Depths: the search is
      // complete (CR 8.7.3, 8.7.4).
      return applyInstallFoundStackCard(ctx, action);

    default:
      return null;
  }
}

export function applyRunnerInstallFromOtherZonesKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "install_hosted": {
      // Street Peddler: "Install 1 card hosted on Street Peddler, lowering
      // its install cost by 1." Its [trash] cost set the hosted cards aside,
      // still hosted for this ability (CR 9.5.5). They are facedown, so the
      // Corp sees how many there are but not which can be installed: the
      // Runner is always asked, and how many options there are is hidden, as
      // is a count in the log (CR 10.2.2a).
      const discount = action.discount ?? 1;
      const hosted = (source.hostedCardIds ?? []).filter((id) =>
        runnerEffectCanInstall(
          state,
          id,
          peddlerSpec(state, id, sourceId, discount),
        ),
      );
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options:
          hosted.length > 0
            ? hosted.map((cardId) => ({
                id: `peddler:${cardId}`,
                label: installLabel(
                  state,
                  cardId,
                  peddlerSpec(state, cardId, sourceId, discount),
                ),
                effect: {
                  op: "do" as const,
                  action: {
                    kind: "install_street_peddler_hosted_card" as const,
                    cardId,
                    discount,
                  },
                },
              }))
            : [
                {
                  // No hosted card can be installed (CR 8.5.14).
                  id: "peddler:none",
                  label: "Install nothing: no hosted card can be installed",
                  effect: fx.do({
                    kind: "install_street_peddler_hosted_card",
                    cardId: "",
                    discount,
                  }),
                },
              ],
        optionCountHidden: true,
        prompt: `Choose a card hosted on ${source.title} to install.`,
        logLine: `${source.title} — the Runner chooses a hosted card to install.`,
      });
      return { ok: true };
    }

    case "install_street_peddler_hosted_card": {
      const cardId = action.cardId;
      if (!cardId || !(source.hostedCardIds ?? []).includes(cardId)) {
        log(state, `${source.title} — the Runner installs nothing.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(
          cardId,
          peddlerSpec(state, cardId, sourceId, action.discount ?? 1),
        ),
      );
    }
    default:
      return null;
  }
}

/** "Ignoring all costs" from the set-aside cards (Wizard's Chest class). */
const WIZARD_CHEST: RunnerEffectInstall = {
  from: "set-aside",
  ignoreCosts: "all",
};

/** A card hosted on `hostId`, installed from there (CR 8.5.16a). */
function fromHost(hostId: string): RunnerEffectInstall {
  return { from: "hosted", hostedOn: hostId };
}

/**
 * Street Peddler's card: set aside by the [trash] cost (CR 9.5.5), or still
 * on Street Peddler when the ability resolves without it.
 */
function peddlerSpec(
  state: GameState,
  cardId: string,
  hostId: string,
  discount: number,
): RunnerEffectInstall {
  const setAside = state.cards[cardId]?.zone === "runner:set-aside";
  return {
    ...(setAside ? { from: "set-aside" as const } : fromHost(hostId)),
    discount: Math.max(0, discount),
  };
}

/**
 * Paule's Café: 1 less per unique connection resource installed, for the
 * first card installed this way during each of the Runner's turns.
 */
function paulesCafeDiscount(state: GameState): number {
  // "during each of your turns" (CR 1.2.1): not on the Corp's turn.
  if (state.activeSide !== "runner") return 0;
  if (state.turn.paulesCafeInstallUsedThisTurn) return 0;
  return state.runner.installed.filter((id) => {
    // A facedown card is not unique and has no subtypes (CR 8.1.4a).
    const c = withCharacteristics(state, id);
    return Boolean(c?.unique) && (c?.subtypes ?? []).includes("connection");
  }).length;
}

const WORKSHOP_INSTALL_KEY = "static:workshop-install";

/**
 * The static-condition ability's source resolved with no effect: it cannot
 * be marked pending again until a timing structure step is completed
 * (CR 9.6.7d).
 */
function noteStaticConditionNoEffect(state: GameState, sourceId: string): void {
  const recorded = state.turn.staticConditionNoEffect;
  if (!recorded || recorded.timingKey !== state.timingKey) {
    state.turn.staticConditionNoEffect = {
      timingKey: state.timingKey,
      sourceIds: [sourceId],
    };
  } else if (!recorded.sourceIds.includes(sourceId)) {
    recorded.sourceIds.push(sourceId);
  }
  log(
    state,
    `${state.cards[sourceId]?.title ?? sourceId}'s ability installed nothing; it waits for the next step (CR ${CR.staticConditionNoEffect.number}).`,
  );
}

/**
 * Personal Workshop: "When there are no power counters left on a hosted
 * card, install it, ignoring all costs" is a conditional ability with a
 * static condition (CR 9.6.7). During each checkpoint, a Workshop hosting a
 * program or piece of hardware with no power counters at the beginning of
 * the checkpoint marks it pending (CR 9.6.7a, 9.6.7b), unless an instance
 * from that Workshop is already pending, imminent or resolving (CR 9.6.7c)
 * or it last resolved with no effect in this timing step (CR 9.6.7d). The
 * Runner resolves it in the checkpoint's reaction window (CR 10.3.2).
 */
export function markWorkshopInstalls(state: GameState): void {
  const quiet = state.turn.staticConditionNoEffect;
  for (const id of state.runner.installed) {
    const workshop = state.cards[id];
    if (!workshop?.personalWorkshop || abilitiesSuppressed(state, id)) continue;
    if (quiet?.timingKey === state.timingKey && quiet.sourceIds.includes(id)) {
      continue;
    }
    const ready = (workshop.hostedCardIds ?? []).find((hid) => {
      const card = state.cards[hid];
      return (
        (card?.type === "program" || card?.type === "hardware") &&
        (card.powerCounters ?? 0) === 0
      );
    });
    if (!ready) continue;
    const open = state.pendingAbilities.some(
      (p) =>
        p.sourceId === id &&
        p.abilityKey === WORKSHOP_INSTALL_KEY &&
        (p.status === "pending" ||
          p.status === "imminent" ||
          p.status === "resolving"),
    );
    if (open) continue;
    createPendingAbilityInstance(state, {
      abilityKey: WORKSHOP_INSTALL_KEY,
      sourceId: id,
      controller: "runner",
      mandatory: true,
      payload: {
        kind: "inline_conditional",
        effect: {
          op: "do",
          action: { kind: "install_hosted_card_ignore_costs", cardId: ready },
        },
      },
    });
    log(
      state,
      `${workshop.title} becomes pending — ${state.cards[ready]!.title} has no power counters (CR ${CR.staticConditionPending.number}).`,
    );
  }
}
