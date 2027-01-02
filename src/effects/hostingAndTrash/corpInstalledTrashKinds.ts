/**
 * Primitive kinds for trashing installed Corp cards. The kind registry
 * (`applyCoreKinds`) dispatches here.
 */
import { powerCountersOnSource } from "../../state/counters/powerCounters.js";
import { gainCredits } from "../../state/keywordsAndCredits/gainCredits.js";
import { runnerTrashCostForCard } from "../../cards/stubs.js";
import { rezzedCardsWithTrashCost } from "../../state/keywordsAndCredits/costs.js";
import { withCostCheckpoint } from "../../legality/checkpoints.js";
import { askForSetCosts, trashCorpCardSet } from "./corpCardSetTrash.js";
import { canPayForAbility } from "../keywordsAndCredits/paidOptions.js";
import { derezCard } from "../../state/rez/rez.js";
import { removeCardFromGame } from "../../state/uninstallAndPosition/uninstall.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { CR } from "../../timing/labels.js";
import {
  applyPrimitive,
  type EvalResult,
  evalEffect,
  serverHostingCard,
  type EffectCtx,
} from "../eval.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import {
  deferContinuationAfter,
  windowStillResolving,
} from "../continuation.js";
import { currentReactionWindow } from "../../state/triggers/pendingAbilities.js";
import { payByTrashingSource } from "../keywordsAndCredits/paidOptions.js";
import { type Effect } from "../ir/effect.js";
import { fx } from "../ir/fx.js";
import { type Primitive } from "../ir/primitive.js";
import {
  controllerOf,
  trashCard,
  trashCardsTogether,
} from "../../state/hostingAndTrash/trash.js";
import { catalogCardNames } from "../visibility/cardNames.js";
import {
  unhostAllFrom,
  unhostCard,
  withCorpCardsInstalledOnThem,
} from "../../state/hostingAndTrash/host.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import { gripRevealed } from "../../state/cardFlags/cardDeclarations.js";
import { markRemainingSubroutinesNotBrokenByRunner } from "../../state/turnAndActions/break.js";
import { iceStrength } from "../continuous/iceStrength.js";
import { runnerEffectCanInstall } from "../install/runnerEffectInstall.js";
import {
  installLabel,
  installRunnerCardEffect,
} from "../install/runnerInstallFromGripKinds.js";
import { revealCards, lookAtCards } from "../../state/visibility/reveal.js";
import { installedRunnerIds } from "../visibility/visibilityKinds.js";
import { random } from "../../state/rng.js";
import type { ServerId } from "../../state/types/servers.js";
import { applyDeckOrderKinds } from "../searchAndDeck/deckOrderKinds.js";
import { installedTrashCostPool } from "../../state/keywordsAndCredits/costs.js";
import { askAdditionalTrashCost } from "../../state/access/additionalTrashCost.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";
import { openHiddenZoneChoice } from "../../state/visibility/hiddenZoneChoice.js";

function rfgCard(state: EffectCtx["state"], cardId: string): void {
  removeCardFromGame(state, cardId);
}

/**
 * Every installed Corp card: those in a root or protecting a server, and
 * the Corp cards installed onto them (CR 8.5.1a, 1.13.12). Apocalypse's set
 * includes the hosted ones, so they are trashed with it, by the Runner, not
 * left for the 10.3.1g checkpoint (CR 9.12.2a).
 */
function installedCorpIds(state: EffectCtx["state"]): string[] {
  const out: string[] = [];
  for (const server of Object.values(state.servers)) {
    out.push(...server.root, ...server.ice);
  }
  return withCorpCardsInstalledOnThem(state, out);
}

function rfgFromHeap(state: EffectCtx["state"], cardId: string): void {
  const card = state.cards[cardId];
  if (!card) return;
  state.runner.discardPile = state.runner.discardPile.filter(
    (id) => id !== cardId,
  );
  card.zone = "removed-from-game";
  card.faceup = true;
  state.removedFromGame = state.removedFromGame ?? [];
  if (!state.removedFromGame.includes(cardId)) {
    state.removedFromGame.push(cardId);
  }
}

/**
 * "Trash any number of your rezzed cards" (Liquidation, Mutually Assured
 * Destruction): the Corp chooses the cards one at a time, and once it is done
 * they are trashed together (CR 9.12.2a). Returns the ids trashed, or null
 * while the Corp still chooses.
 */
function trashAnyOfYourRezzed(
  ctx: EffectCtx,
  action: Extract<
    Primitive,
    { kind: "trash_any_rezzed_give_tags" | "trash_any_rezzed_gain_3_each" }
  >,
  text: { optionPrefix: string; reward: string; prompt: string },
): string[] | null {
  const { state, sourceId } = ctx;
  // Stryker disable next-line ArrayDeclaration: equivalent: an id of no card is never trashed or offered
  const chosen = action.chosen ?? [];
  const left = Object.values(state.servers)
    .flatMap((server) => [...server.ice, ...server.root])
    .filter((id) => state.cards[id]!.rezzed && !chosen.includes(id));
  if (!action.done && left.length > 0) {
    openPendingChoose(state, {
      sourceId,
      chooser: "corp",
      options: [
        ...left.map((id) => ({
          id: `${text.optionPrefix}:${id}`,
          label: `Trash ${state.cards[id]!.title} (${text.reward})`,
          effect: fx.do({ kind: action.kind, chosen: [...chosen, id] }),
        })),
        {
          id: "done",
          label: "Done",
          effect: fx.do({ kind: action.kind, chosen, done: true }),
        },
      ],
      logLine: text.prompt,
    });
    return null;
  }
  return trashCardsTogether(state, chosen, {
    by: controllerOf(state, sourceId),
  });
}

export function applyCorpInstalledTrashKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "rfg_self": {
      removeCardFromGame(state, sourceId);
      log(
        state,
        `${source.title} is removed from the game (CR ${CR.playOperation.number}).`,
      );
      return { ok: true };
    }

    case "rfg_installed_card": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card || !state.runner.installed.includes(cardId)) {
        log(state, `RFG installed — ${cardId} not in Runner installed.`);
        return { ok: true };
      }
      removeCardFromGame(state, cardId);
      log(
        state,
        `Remove ${card.title} from the game (CR ${CR.playOperation.number}).`,
      );
      return { ok: true };
    }

    case "rfg_installed_with_any_subtype": {
      const wanted = new Set(action.subtypes);
      const candidates = state.runner.installed.filter((id) => {
        // A facedown card has no characteristics (CR 8.1.4a).
        const subs = withCharacteristics(state, id)?.subtypes ?? [];
        return subs.some((s) => wanted.has(s));
      });
      if (candidates.length === 0) {
        log(
          state,
          `${source.title} — RFG installed (${action.subtypes.join("/")}): none.`,
        );
        return { ok: true };
      }
      if (action.pick === "first" || candidates.length === 1) {
        return applyPrimitive(ctx, {
          kind: "rfg_installed_card",
          cardId: candidates[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: candidates.map((id) => ({
          id: `rfg-installed:${id}`,
          label: `Remove ${state.cards[id]!.title} from the game`,
          effect: {
            op: "do" as const,
            action: {
              kind: "rfg_installed_card" as const,
              cardId: id,
            },
          },
        })),
        logLine: `${source.title} — choose an installed ${action.subtypes.join("/")} to remove from the game.`,
      });
      return { ok: true };
    }

    case "rfg_self_then_derez_bypassed_ice": {
      const bypassed = state.run?.bypassedIceIds ?? [];
      const targetId = bypassed[bypassed.length - 1];
      const rfg = applyPrimitive(ctx, { kind: "rfg_self" });
      if (!rfg.ok) return rfg;
      if (!targetId) {
        log(state, `${source.title} — RFG; no bypassed ice to derez.`);
        return { ok: true };
      }
      const ice = state.cards[targetId];
      if (!ice?.rezzed) {
        log(
          state,
          `${source.title} — RFG; ${ice?.title ?? targetId} already unrezzed.`,
        );
        return { ok: true };
      }
      derezCard(state, targetId, {
        by: source.side,
        logLine: `${source.title} — RFG and derez ${ice.title} (CR ${CR.derez.number}).`,
      });
      return { ok: true };
    }

    case "game_over_after_type": {
      const targets = state.runner.installed.filter((id) => {
        // A facedown card has no characteristics (CR 8.1.4a).
        const c = withCharacteristics(state, id);
        if (!c || c.type !== action.cardType) return false;
        if (c.breaker) return false;
        if ((c.subtypes ?? []).includes("icebreaker")) return false;
        return true;
      });
      if (targets.length === 0) {
        log(
          state,
          `${source.title} — no installed non-icebreaker ${action.cardType} cards.`,
        );
        return { ok: true };
      }
      return applyPrimitive(ctx, {
        kind: "game_over_continue",
        remaining: targets,
      });
    }

    case "game_over_continue": {
      const remaining = [...action.remaining];
      const next = remaining.shift();
      if (!next) {
        log(state, `${source.title} — Game Over trash queue complete.`);
        return { ok: true };
      }
      return applyPrimitive(ctx, {
        kind: "game_over_process_card",
        cardId: next,
        remaining,
      });
    }

    case "game_over_process_card": {
      const card = state.cards[action.cardId];
      if (!card || !state.runner.installed.includes(action.cardId)) {
        return applyPrimitive(ctx, {
          kind: "game_over_continue",
          remaining: action.remaining,
        });
      }
      const canPay = canPayForAbility(ctx, "runner", 3);
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...(canPay
            ? [
                {
                  id: `go-prevent:${action.cardId}`,
                  label: `Pay 3¢ to prevent trashing ${card.title}`,
                  effect: {
                    op: "seq" as const,
                    effects: [
                      {
                        op: "do" as const,
                        action: {
                          kind: "runner_pay_credits" as const,
                          amount: 3,
                        },
                      },
                      {
                        op: "do" as const,
                        action: {
                          kind: "game_over_continue" as const,
                          remaining: action.remaining,
                        },
                      },
                    ],
                  },
                },
              ]
            : []),
          {
            id: `go-trash:${action.cardId}`,
            label: `Trash ${card.title}`,
            effect: {
              op: "seq" as const,
              effects: [
                {
                  op: "do" as const,
                  action: {
                    kind: "trash_runner_rig_card" as const,
                    cardId: action.cardId,
                  },
                },
                {
                  op: "do" as const,
                  action: {
                    kind: "game_over_continue" as const,
                    remaining: action.remaining,
                  },
                },
              ],
            },
          },
        ],
        logLine: `${source.title} — Runner may pay 3¢ to prevent trashing ${card.title}.`,
      });
      return { ok: true };
    }

    case "trash_ice_rezzed_this_run": {
      const ids = new Set(state.run?.iceRezzedThisRunIds);
      const targets = [...ids].filter((id) => {
        const c = state.cards[id];
        if (!c || c.type !== "ice") return false;
        // Still installed protecting a server.
        for (const server of Object.values(state.servers)) {
          if (server.ice.includes(id)) return true;
        }
        return false;
      });
      if (targets.length === 0) {
        log(
          state,
          `Trash ice rezzed this run — none available (CR ${CR.trashing.number}).`,
        );
        return { ok: true };
      }
      if (action.pick === "choose" && targets.length > 1) {
        openPendingChoose(state, {
          sourceId,
          chooser: "runner",
          options: targets.map((id) => ({
            id: `trash-ice-rezzed:${id}`,
            label: `Trash ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: { kind: "trash_corp_card" as const, cardId: id },
            },
          })),
          logLine: `Trash ice rezzed this run — Runner chooses among ${targets.length}.`,
        });
        return { ok: true };
      }
      const iceId = targets[0]!;
      const title = state.cards[iceId]!.title;
      const r = applyPrimitive(ctx, {
        kind: "trash_corp_card",
        cardId: iceId,
      });
      if (!r.ok) return r;
      log(
        state,
        `Trash ice ${title} rezzed this run (CR ${CR.trashing.number}).`,
      );
      return { ok: true };
    }

    case "corp_trash_ice_protecting_server": {
      const sid =
        action.serverId as import("../../state/types/servers.js").ServerId;
      const ice = [...(state.servers[sid]?.ice ?? [])];
      if (ice.length === 0) {
        log(state, `${source.title} — no ice protecting ${action.serverId}.`);
        return { ok: true };
      }
      if (ice.length === 1) {
        return applyPrimitive(ctx, {
          kind: "corp_trash_ice_card",
          cardId: ice[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: ice.map((id) => ({
          id: `kraken-trash:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: { kind: "corp_trash_ice_card" as const, cardId: id },
          },
        })),
        logLine: `${source.title} — Corp trashes 1 ice protecting ${action.serverId}.`,
      });
      return { ok: true };
    }

    case "corp_trash_ice_card": {
      const card = state.cards[action.cardId];
      if (!card || card.type !== "ice") {
        log(state, `Corp trash ice — invalid target.`);
        return { ok: true };
      }
      const r = applyPrimitive(ctx, {
        kind: "trash_corp_card",
        cardId: action.cardId,
      });
      if (!r.ok) return r;
      log(state, `Corp trashes ice ${card.title}.`);
      return { ok: true };
    }

    case "trash_any_rezzed_give_tags": {
      // Mutually Assured Destruction. Two sentences: the chosen cards are
      // trashed together, then the Runner is given all the tags at once
      // (CR 9.11.3, 9.12.2a, 9.12.2b).
      const trashed = trashAnyOfYourRezzed(ctx, action, {
        optionPrefix: "trash-tag",
        reward: "give 1 tag",
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        prompt: `${source.title} — trash any number of rezzed cards, 1 tag each (CR ${CR.trashing.number}, ${CR.tags.number}).`,
      });
      // Stryker disable next-line ConditionalExpression: equivalent: with no card trashed, giving 0 tags gives none
      if (!trashed || trashed.length === 0) return { ok: true };
      return evalEffect(ctx, {
        op: "seq",
        // Stryker disable next-line BooleanLiteral: survivor: the trash has ended its own instruction by now, so abilities it met are asked first either way
        oneInstruction: false,
        effects: [{ op: "seq", effects: [] }, fx.giveTags(trashed.length)],
      });
    }

    case "trash_project_ares_next": {
      const remaining = state.turn.projectAresTrashRemaining ?? 0;
      if (remaining <= 0) {
        if ((state.turn.projectAresTrashedCount ?? 0) > 0) {
          return applyPrimitive(ctx, { kind: "give_bad_publicity", amount: 1 });
        }
        return { ok: true };
      }
      const cands = [...state.runner.installed];
      if (cands.length === 0) {
        state.turn.projectAresTrashRemaining = 0;
        if ((state.turn.projectAresTrashedCount ?? 0) > 0) {
          return applyPrimitive(ctx, { kind: "give_bad_publicity", amount: 1 });
        }
        return { ok: true };
      }
      if (cands.length === 1) {
        const r1 = applyPrimitive(ctx, {
          kind: "trash_installed_runner_card",
          cardId: cands[0]!,
        });
        if (!r1.ok) return r1;
        return applyPrimitive(ctx, { kind: "trash_project_ares_next" });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: cands.map((cardId) => ({
          id: `trash:${cardId}`,
          label: `Trash ${state.cards[cardId]!.title}`,
          effect: {
            op: "seq" as const,
            effects: [
              {
                op: "do" as const,
                action: {
                  kind: "trash_installed_runner_card",
                  cardId,
                },
              },
              {
                op: "do" as const,
                action: { kind: "trash_project_ares_next" },
              },
            ],
          },
        })),
      });
      return { ok: true };
    }

    case "trash_next": {
      const remaining = state.turn.invasionPrivacyTrashRemaining ?? 0;
      if (remaining <= 0) return { ok: true };
      const targets = state.runner.hand.filter((id) => {
        const t = state.cards[id]?.type;
        return t === "resource" || t === "event";
      });
      if (targets.length === 0) {
        state.turn.invasionPrivacyTrashRemaining = 0;
        return { ok: true };
      }
      const invasionOpts: Array<{ id: string; label: string; effect: Effect }> =
        targets.map((cardId) => ({
          id: `trash:${cardId}`,
          label: `Trash ${state.cards[cardId]!.title}`,
          effect: {
            op: "seq",
            effects: [
              {
                op: "do",
                action: {
                  kind: "trash_from_grip" as const,
                  cardId,
                },
              },
              {
                op: "do",
                action: { kind: "trash_next" as const },
              },
            ],
          },
        }));
      invasionOpts.push({
        id: "done",
        label: "Done",
        effect: {
          op: "do",
          action: { kind: "invasion_of_privacy_finish" as const },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: invasionOpts,
      });
      return { ok: true };
    }

    case "trash_self": {
      // Its own ability trashes it, so its controller does (CR 1.14.5).
      trashCard(state, sourceId, { by: source.side });
      log(state, `${source.title} trashed (CR ${CR.trashing.number}).`);
      return { ok: true };
    }

    case "trash_attacked_server_root": {
      const sid = state.run?.attackedServerId;
      if (!sid) {
        log(state, `Trash attacked-server root — no run.`);
        return { ok: true };
      }
      const server = state.servers[sid];
      const rootIds = [...server.root];
      if (rootIds.length === 0) {
        log(state, `Trash ${sid} root — empty.`);
      }
      const ids = askForSetCosts(ctx, action, rootIds);
      if (ids === null) return { ok: true };
      trashCorpCardSet(state, ids, {
        by: controllerOf(state, sourceId),
        // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
        instruction: "trash_attacked_server_root",
        // Stryker disable next-line StringLiteral,ArrowFunction: log line only; tests check state, not the log (log-reading baseline)
        logEach: (title) =>
          // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
          `Trash ${title} from ${sid} root (CR ${CR.trashing.number}).`,
      });
      return { ok: true };
    }

    case "may_corp_trash_climactic_ice": {
      const sid =
        action.serverId as import("../../state/types/servers.js").ServerId;
      const server = state.servers[sid];
      const iceIds = server?.ice ?? [];
      if (iceIds.length === 0) {
        return applyPrimitive(ctx, {
          kind: "climactic_register_bonus_access",
          amount: 2,
        });
      }
      const options: Array<{ id: string; label: string; effect: Effect }> =
        iceIds.map((id) => ({
          id: `climactic-trash:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "trash_climactic_ice" as const,
              cardId: id,
            },
          },
        }));
      options.push({
        id: "climactic-decline",
        label: "Decline — Runner gets +2 access on first HQ/R&D breach",
        effect: {
          op: "do" as const,
          action: {
            kind: "climactic_register_bonus_access" as const,
            amount: 2,
          },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — Corp may trash 1 ice protecting ${sid}.`,
      });
      return { ok: true };
    }

    case "trash_climactic_ice": {
      const ice = state.cards[action.cardId];
      if (!ice || ice.type !== "ice") {
        log(state, `Climactic trash ice — not ice.`);
        return { ok: true };
      }
      trashCard(state, action.cardId, { by: source.side });
      log(state, `Climactic Showdown — trash ${ice.title}.`);
      return { ok: true };
    }

    case "may_trash_name_agenda_steal_ignore_costs": {
      if (!state.run) {
        log(state, `${source.title} — no run for Whistleblower.`);
        return { ok: true };
      }
      // "Choose a card name" (CR 1.2.1): any name may be chosen, so the
      // list comes from the catalog's agendas, the only cards the steal can
      // apply to. Built from the game's cards, it would show the Runner what
      // is in HQ and R&D (CR 10.2.2a, 10.2.2b).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "decline-wb",
            label: "Decline",
            effect: {
              op: "do" as const,
              action: { kind: "gain_credits", side: "runner", amount: 0 },
            },
          },
          ...catalogCardNames((def) => def.type === "agenda").map((title) => ({
            id: `wb-name:${title}`,
            label: `Trash Whistleblower — name ${title}`,
            effect: {
              op: "seq" as const,
              effects: [
                {
                  op: "do" as const,
                  action: { kind: "trash_self" as const },
                },
                {
                  op: "do" as const,
                  action: {
                    kind: "name_agenda" as const,
                    title,
                  },
                },
              ],
            },
          })),
        ],
        logLine: `${source.title} — may trash to name an agenda for steal-ignore-costs.`,
      });
      return { ok: true };
    }

    case "trash_corp_card": {
      const card = state.cards[action.cardId];
      if (!card || card.side !== "corp") {
        log(
          state,
          `Trash corp card — ${card?.title ?? action.cardId} not a Corp card (CR ${CR.trashing.number}).`,
        );
        return { ok: true };
      }
      const installed =
        card.zone.endsWith(":ice") || card.zone.endsWith(":root");
      if (!installed) {
        log(
          state,
          `Trash corp card — ${card.title} not installed (CR ${CR.trashing.number}).`,
        );
        return { ok: true };
      }
      if (source.side === "runner" && !action.additionalCostPaid) {
        const asked = askAdditionalTrashCost(state, {
          cardId: action.cardId,
          sourceId,
          paid: { op: "do", action: { ...action, additionalCostPaid: true } },
          notPaid: { op: "seq", effects: [] },
        });
        if (asked !== "none") return { ok: true };
      }
      trashCard(state, action.cardId, { by: source.side });
      log(state, `Trash ${card.title} (CR ${CR.trashing.number}).`);
      return { ok: true };
    }

    case "trash_n_installed_corp": {
      // Every target is chosen before any card is trashed, each once, and as
      // many as there are when they are too few (CR 1.15.2, 1.15.2e). The
      // chosen cards are then trashed together (CR 9.12.2a).
      const chosen = action.alreadyChosen ?? [];
      const targets = installedCorpIds(state).filter(
        (id) => !chosen.includes(id),
      );
      if (chosen.length < action.count && targets.length > 0) {
        openPendingChoose(state, {
          sourceId,
          chooser: action.chooser,
          options: targets.map((id) => ({
            id: `trash-n:${id}`,
            label: `Trash ${state.cards[id]!.title}`,
            effect: fx.do({ ...action, alreadyChosen: [...chosen, id] }),
          })),
          // Stryker disable next-line StringLiteral,ArithmeticOperator: log line only; tests check state, not the log (log-reading baseline)
          logLine: `${source.title} — choose ${action.count - chosen.length} installed Corp card(s) to trash (${action.chooser} chooses).`,
        });
        return { ok: true };
      }
      const ids = askForSetCosts(ctx, action, chosen);
      if (ids === null) return { ok: true };
      trashCorpCardSet(state, ids, {
        by: controllerOf(state, sourceId),
        // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
        instruction: "trash_n_installed_corp",
        // Stryker disable next-line StringLiteral,ArrowFunction: log line only; tests check state, not the log (log-reading baseline)
        logEach: (title) => `Trash ${title} (CR ${CR.trashing.number}).`,
      });
      return { ok: true };
    }

    case "may_trash_installed": {
      const excludeSelf = action.excludeSelf !== false;
      const rezzedOnly = Boolean(action.rezzedOnly);
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.ice, ...server.root]) {
          if (excludeSelf && id === sourceId) continue;
          const c = state.cards[id];
          if (!c || c.side !== "corp") continue;
          if (rezzedOnly && !c.rezzed) continue;
          targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(
          state,
          `May trash installed — no other installed Corp cards (CR ${CR.trashing.number}).`,
        );
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> =
        targets.map((id) => {
          const title = state.cards[id]!.title;
          const effects: Effect[] = [
            { op: "do", action: { kind: "trash_corp_card", cardId: id } },
          ];
          if (action.then) {
            effects.push(structuredClone(action.then));
          }
          return {
            id: `trash:${id}`,
            label: `Trash ${title}`,
            effect:
              effects.length === 1
                ? effects[0]!
                : { op: "seq" as const, effects },
          };
        });
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "corp", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may trash another installed card (CR ${CR.trashing.number}).`,
      });
      return { ok: true };
    }

    case "trash_rezzed_accessed": {
      const run = state.run;
      if (!run) {
        log(state, `Charm Offensive — no run at run end.`);
        return { ok: true };
      }
      const titles = new Set<string>();
      for (const id of run.accessedCardIds ?? []) {
        const c = state.cards[id];
        if (c?.title) titles.add(c.title);
      }
      const candidates: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.root, ...server.ice]) {
          const c = state.cards[id];
          if (!c?.rezzed || !titles.has(c.title)) continue;
          candidates.push(id);
        }
      }
      if (candidates.length === 0) {
        log(state, `Charm Offensive — no rezzed copy of an accessed card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...candidates.map((cardId) => ({
            id: cardId,
            label: `Trash ${state.cards[cardId]!.title}`,
            effect: {
              op: "do" as const,
              action: { kind: "trash_corp_card" as const, cardId },
            },
          })),
          {
            id: "decline",
            label: "Decline",
            effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
          },
        ],
        logLine: `Charm Offensive — may trash 1 rezzed copy of an accessed card.`,
      });
      return { ok: true };
    }

    case "trash_rezzed_ice_gain_credits": {
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (state.cards[id]?.rezzed) targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(state, `${source.title} — no rezzed ice to trash.`);
        return { ok: true };
      }
      if (targets.length === 1) {
        return applyPrimitive(ctx, {
          kind: "trash_rezzed_ice_gain_credits_resolve",
          cardId: targets[0]!,
          amount: action.amount,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `trash-rezzed-ice:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "trash_rezzed_ice_gain_credits_resolve" as const,
              cardId: id,
              amount: action.amount,
            },
          },
        })),
        logLine: `${source.title} — choose a rezzed ice to trash.`,
      });
      return { ok: true };
    }

    case "trash_rezzed_ice_gain_credits_resolve": {
      const card = state.cards[action.cardId];
      if (!card?.rezzed || card.type !== "ice") {
        log(state, `Trash rezzed ice — invalid target.`);
        return { ok: true };
      }
      trashCard(state, action.cardId, { by: source.side });
      gainCredits(state, "corp", action.amount, sourceId);
      log(
        state,
        `${source.title} — trash ${card.title}, gain ${action.amount}¢.`,
      );
      return { ok: true };
    }

    case "trash_all_hosted_cards": {
      const hosted = [...(source.hostedCardIds ?? [])];
      unhostAllFrom(state, source.id);
      for (const id of hosted) {
        const card = state.cards[id];
        if (!card) continue;
        unhostCard(state, card.id);
        if (card.side === "runner") {
          trashCard(state, id, { by: controllerOf(state, sourceId) });
        } else {
          trashCard(state, id, { by: source.side });
        }
        log(state, `${source.title} — trash hosted ${card.title}.`);
      }
      return { ok: true };
    }

    case "trash_passed_unrezzed_ice": {
      // En Passant: trash 1 unrezzed ice passed during the last run (CR 1.2.1).
      const ids = (state.turn.lastRunPassedUnrezzedIceIds ?? []).filter(
        (id) => {
          const c = state.cards[id];
          return c && c.type === "ice" && !c.rezzed && c.zone.endsWith(":ice");
        },
      );
      if (ids.length === 0) {
        log(state, `Trash passed unrezzed ice — none available.`);
        return { ok: true };
      }
      const apply = (id: string): EvalResult => {
        const card = state.cards[id];
        if (!card) return { ok: true };
        trashCard(state, id, { by: source.side });
        log(state, `Trash unrezzed ${card.title} (passed last run).`);
        return { ok: true };
      };
      if (ids.length === 1) return apply(ids[0]!);
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: ids.map((id) => ({
          id: `en-passant:${id}`,
          label: `Trash ${openCardName(state, id, "runner")}`,
          effect: fx.do({
            kind: "trash_passed_unrezzed_ice_resolve",
            cardId: id,
          }),
        })),
      });
      return { ok: true };
    }

    case "trash_passed_unrezzed_ice_resolve": {
      const id = action.cardId;
      const card = state.cards[id];
      if (
        !card ||
        card.type !== "ice" ||
        card.rezzed ||
        !card.zone.endsWith(":ice")
      ) {
        return { ok: true };
      }
      trashCard(state, id, { by: source.side });
      log(state, `Trash unrezzed ${card.title} (passed last run).`);
      return { ok: true };
    }

    case "may_trash_other_installed_gain_printed_install_and_draw": {
      const targets = state.runner.installed.filter((id) => id !== sourceId);
      if (targets.length === 0) {
        log(state, `${source.title} — no other installed cards to trash.`);
        return { ok: true };
      }
      const options: import("../ir/effect.js").ChoiceOption[] = targets.map(
        (id) => {
          const c = state.cards[id]!;
          // "its printed install cost" reads the card as it was trashed: a
          // facedown card has no cost (CR 8.1.4a), and it turning faceup in
          // the heap (CR 8.1.4c) does not give it one (NISEI Uprising
          // Release Notes, Simulchip), so the Runner gains nothing.
          const printed = withCharacteristics(state, id)?.installCost ?? 0;
          return {
            id: `trash:${id}`,
            label: `Trash ${c.title} (gain ${printed}¢, draw 1)`,
            effect: {
              op: "seq" as const,
              effects: [
                {
                  op: "do" as const,
                  action: {
                    kind: "trash_runner_rig_card" as const,
                    cardId: id,
                  },
                },
                {
                  op: "do" as const,
                  action: {
                    kind: "gain_credits" as const,
                    side: "runner" as const,
                    amount: printed,
                  },
                },
                {
                  op: "do" as const,
                  action: {
                    kind: "draw" as const,
                    side: "runner" as const,
                    amount: 1,
                  },
                },
              ],
            },
          };
        },
      );
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do" as const,
          action: {
            kind: "gain_credits" as const,
            side: "runner" as const,
            amount: 0,
          },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — may trash another installed card for printed install cost.`,
      });
      return { ok: true };
    }

    case "trash_encounter_ice_resolve_subroutine": {
      const enc = state.run?.encounter;
      if (!enc) {
        log(state, `Trash encounter ice — no encounter.`);
        return { ok: true };
      }
      const ice = state.cards[enc.iceId];
      if (!ice) {
        log(state, `Trash encounter ice — missing ice.`);
        return { ok: true };
      }
      const sub = ice.subroutines?.[action.subIndex];
      if (!sub) {
        log(state, `Trash encounter ice — no subroutine ${action.subIndex}.`);
        return { ok: true };
      }
      // The cost moves the ice. "This server" stays the server it protected
      // for the rest of this ability (CR 4.6.6i).
      ice.thisServerWhileResolving = state.run?.attackedServerId;
      // Trash the ice: the cost of a nested "you may" (CR 1.16.11a). No other
      // subroutine fires, and none was broken by the Runner (CR 6.5.7a). The
      // checkpoint after the cost returns the counters it hosted to the bank
      // before the subroutine reads them (CR 10.3.4, 10.3.1l).
      withCostCheckpoint(state, sourceId, () => {
        trashCard(state, enc.iceId, { by: "corp", cause: "cost" });
        markRemainingSubroutinesNotBrokenByRunner(enc, ice.subroutines!.length);
      });
      log(state, `Trash ${ice.title}; resolve "${sub.text}" (ZATO City Grid).`);
      if (windowStillResolving(state)) {
        deferContinuationAfter(state, {
          sourceId: enc.iceId,
          // Stryker disable next-line StringLiteral: equivalent: with no payer named, the source's own side pays, and ice is the Corp's
          payerSide: "corp",
          effects: [sub.effect],
        });
        return { ok: true };
      }
      const resolved = evalEffect({ state, sourceId: enc.iceId }, sub.effect);
      ice.thisServerWhileResolving = undefined;
      return resolved;
    }

    case "trash_encounter_ice_if_strength_lte": {
      const iceId = state.run?.encounter?.iceId;
      if (!iceId) {
        log(state, `Trash encounter ice — no encounter.`);
        return { ok: true };
      }
      const str = iceStrength(state, iceId);
      if (str > action.maxStrength) {
        log(
          state,
          `Trash encounter ice — strength ${str} > ${action.maxStrength}.`,
        );
        return { ok: true };
      }
      const ice = state.cards[iceId]!;
      trashCard(state, iceId, { by: source.side });
      log(
        state,
        `Trash encountered ${ice.title} (strength ${str} ≤ ${action.maxStrength}) (CR ${CR.trashing.number}).`,
      );
      return { ok: true };
    }

    case "trash_top_n_may_install_discount": {
      const count = Math.max(0, action.count);
      const discount = Math.max(0, action.discount);
      // The top cards are trashed together (CR 9.12.2a).
      const milled = trashCardsTogether(
        state,
        state.runner.deck.slice(0, count),
        { by: controllerOf(state, sourceId) },
      );
      log(
        state,
        `${source.title} — trash top ${milled.length} of stack to heap.`,
      );
      // The Price: "You may install 1 of those cards, paying 3 less": they
      // are in the heap now.
      const spec = { from: "heap" as const, discount };
      const candidates = milled.filter((id) =>
        runnerEffectCanInstall(state, id, spec),
      );
      if (candidates.length === 0) {
        log(
          state,
          `${source.title} — none of the trashed cards can be installed.`,
        );
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> =
        candidates.map((id) => ({
          id: `install:${id}`,
          label: installLabel(state, id, spec),
          effect: installRunnerCardEffect(id, spec),
        }));
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do" as const,
          action: { kind: "gain_credits" as const, side: "runner", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — may install 1 of ${candidates.length} milled card(s) (${discount}¢ discount).`,
      });
      return { ok: true };
    }

    case "trash_type_may_pay_3_prevent": {
      const types: Array<import("../../state/types/shared.js").CardType> = [
        "event",
        "hardware",
        "program",
        "resource",
      ];
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: types.map((t) => ({
          id: `go-type:${t}`,
          label: `Choose ${t}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "game_over_after_type" as const,
              cardType: t,
            },
          },
        })),
        logLine: `${source.title} — choose a Runner card type.`,
      });
      return { ok: true };
    }

    case "trash_self_choose_rezzed_protecting_ice_encounter": {
      // Capture host server before trash (Ganked! leaves the root).
      const host = serverHostingCard(state, sourceId);
      const serverId = host?.id ?? state.run?.attackedServerId;
      payByTrashingSource(ctx);
      log(state, `${source.title} trashed (CR ${CR.trashing.number}).`);
      if (!serverId || !state.run) {
        log(
          state,
          `${source.title} — no server to force encounter after trash.`,
        );
        return { ok: true };
      }
      const server = state.servers[serverId];
      const iceIds = (server?.ice ?? []).filter((id) => {
        const ice = state.cards[id];
        return ice?.type === "ice" && ice.rezzed;
      });
      if (iceIds.length === 0) {
        log(
          state,
          `${source.title} — no rezzed ice protecting ${serverId} to encounter.`,
        );
        return { ok: true };
      }
      const encounter = (iceId: string): Effect =>
        fx.do({ kind: "set_reencounter_ice", iceId });
      const rest: Effect =
        iceIds.length === 1
          ? encounter(iceIds[0]!)
          : {
              op: "choose",
              chooser: "corp",
              options: iceIds.map((id) => ({
                id: `ganked-encounter:${id}`,
                label: `Runner encounters ${state.cards[id]!.title}`,
                effect: encounter(id),
              })),
            };
      // A choice that the cost's checkpoint opened comes first (CR 10.3.4).
      // Its window's other abilities wait until it has finished (CR 9.2.8d).
      deferContinuationAfter(state, {
        sourceId,
        windowId: currentReactionWindow(state)?.id,
        effects: [rest],
      });
      return { ok: true };
    }

    case "corp_trash": {
      const cardId = (action as { cardId: string }).cardId;
      if (state.cards[cardId]) {
        trashCard(state, cardId, { by: controllerOf(state, sourceId) });
        log(state, `Standoff — Corp trashes ${state.cards[cardId]?.title}.`);
      }
      return { ok: true };
    }

    case "trash_per_power": {
      const n = powerCountersOnSource(state, sourceId);
      if (n <= 0) {
        log(state, `Estelle Moon — no power counters.`);
        return { ok: true };
      }
      gainCredits(state, "corp", 2 * n, sourceId);
      log(state, `Estelle Moon — gain ${2 * n}¢ and draw ${n}.`);
      return evalEffect(ctx, fx.draw("corp", n));
    }

    case "rfg_resolve": {
      // The removal is the price ("If you do", CR 1.16.11a): a checkpoint
      // follows it before the credits are gained (CR 1.16.3).
      withCostCheckpoint(state, sourceId, () => rfgCard(state, action.cardId));
      const n = action.credits ?? 2;
      gainCredits(state, "runner", n, sourceId);
      log(
        state,
        `Bloo Moose — RFG ${state.cards[action.cardId]?.title ?? action.cardId}; gain ${n}¢ → ${state.runner.credits}¢.`,
      );
      return { ok: true };
    }

    case "trash_emergent_continue": {
      const candidates = state.runner.hand.filter((id) => {
        const t = state.cards[id]?.type;
        return t === "program" || t === "hardware";
      });
      const options: { id: string; label: string; effect: Effect }[] = [
        {
          id: "done-trash",
          label: `Done trashing (X=${action.trashedCost}) — search stack`,
          effect: fx.do({
            kind: "search_emergent_install",
            discount: action.trashedCost,
          }),
        },
      ];
      for (const id of candidates) {
        const c = state.cards[id]!;
        const cost = c.installCost ?? 0;
        options.push({
          id: `trash:${id}`,
          label: `Trash ${c.title} (install cost ${cost})`,
          effect: fx.do({
            kind: "trash_emergent_one",
            cardId: id,
            trashedCost: action.trashedCost + cost,
          }),
        });
      }
      // How many grip cards are programs or hardware is hidden from the
      // Corp, so it sees only that a choice is open (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        optionCountHidden: !gripRevealed(state),
      });
      return { ok: true };
    }

    case "trash_emergent_one": {
      const id = action.cardId;
      if (!state.runner.hand.includes(id)) return { ok: true };
      const card = state.cards[id]!;
      trashCard(state, id, { by: "runner" });
      log(state, `Emergent Creativity — trash ${card.title} from grip.`);
      // Stryker disable LogicalOperator,ObjectLiteral,BooleanLiteral: equivalent and unreachable: trash_emergent_continue is handled here and always returns { ok: true }, so the fallback never runs
      return (
        applyCorpInstalledTrashKinds(ctx, {
          kind: "trash_emergent_continue",
          trashedCost: action.trashedCost,
        }) ?? { ok: true }
      );
    }

    // Stryker restore LogicalOperator,ObjectLiteral,BooleanLiteral
    case "trash_bacterial_one": {
      const looked =
        (source as { dtwnBacterialLooked?: string[] }).dtwnBacterialLooked ??
        [];
      const id = action.cardId;
      (source as { dtwnBacterialLooked?: string[] }).dtwnBacterialLooked =
        looked.filter((x) => x !== id);
      // The Corp's agenda trashes it (CR 1.14.5).
      // Trashed from R&D: facedown, and not named (CR 4.4.6b).
      trashCard(state, id, { by: "corp", faceup: false });
      log(state, `Bacterial Programming — trash 1 card.`);
      // Stryker disable LogicalOperator,ObjectLiteral,BooleanLiteral: equivalent: dtwn_bacterial_partition is handled in applyDeckOrderKinds and always returns { ok: true }, so the fallback never runs
      return (
        applyDeckOrderKinds(ctx, {
          kind: "dtwn_bacterial_partition",
        }) ?? { ok: true }
      );
    }

    // Stryker restore LogicalOperator,ObjectLiteral,BooleanLiteral
    case "trash_rezzed_paying_trash_cost": {
      // X was chosen and paid with the rest of the cost (CR 1.16.2c); the card
      // is chosen now, after it (CR 9.5.7c).
      const x = action.x ?? 0;
      const targets = rezzedCardsWithTrashCost(state, x);
      if (targets.length === 0) {
        log(state, `Political Operative — no rezzed card has trash cost ${x}.`);
        return { ok: true };
      }
      if (targets.length === 1) {
        return evalEffect(
          ctx,
          fx.do({
            kind: "trash_political_operative_resolve",
            cardId: targets[0]!,
          }),
        );
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: targets.map((cardId) => ({
          id: `po:${cardId}`,
          label: `Trash ${state.cards[cardId]!.title}`,
          effect: fx.do({ kind: "trash_political_operative_resolve", cardId }),
        })),
      });
      return { ok: true };
    }
    case "trash_political_operative_resolve": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card?.rezzed) return { ok: true };
      log(state, `Political Operative — trash ${card.title}.`);
      return evalEffect(ctx, fx.do({ kind: "trash_corp_card", cardId }));
    }

    case "trash_named": {
      // "The Runner reveals the grip and trashes all cards with the chosen
      // name revealed this way": the whole grip is revealed first (CR 1.21.3),
      // then the Runner, named by the text, trashes the matches (CR 1.14.5).
      const grip = [...state.runner.hand];
      const name = source?.title ?? "Salem's Hospitality";
      revealCards(state, grip, sourceId, undefined, "runner");
      const titles = grip.map((id) => state.cards[id]?.title ?? id);
      log(
        state,
        grip.length > 0
          ? `${name} — the Runner reveals the grip: ${titles.join(", ")}.`
          : `${name} — the Runner reveals an empty grip.`,
      );
      const matches = grip.filter(
        (id) => state.cards[id]?.title === action.title,
      );
      for (const id of matches) {
        trashCard(state, id, { by: "runner", cause: "ability" });
      }
      log(
        state,
        `${name} — the Runner trashes ${matches.length} ${matches.length === 1 ? "copy" : "copies"} of ${action.title}.`,
      );
      return { ok: true };
    }

    case "cotc_code_replicator": {
      const iceId =
        state.run?.encounter?.iceId ?? state.turn.cotcLastPassedIceId;
      if (!iceId || !state.run) {
        log(state, `Code Replicator — no passed ice.`);
        return { ok: true };
      }
      trashCard(state, sourceId, { by: controllerOf(state, sourceId) });
      // "The Runner must approach that ice again": the step becomes the
      // Approach Ice Phase for the ice in the Runner's position, with no
      // move and none of the Movement Phase's remaining steps (CR 6.1.3b,
      // 6.1.3d). "They may jack out" is the card's own (CR 1.2.1).
      state.run.approachAfterMove = true;
      log(
        state,
        `Code Replicator — trash self; the Runner approaches ${state.cards[iceId]?.title} again (CR 6.1.3b).`,
      );
      return evalEffect(ctx, fx.do({ kind: "may_jack_out" }));
    }

    case "trash_all_installed_corp_cards": {
      // One instruction trashes the whole set (CR 9.12.2a): Hostile
      // Infrastructure has one instance per card, pending with the set's
      // other trash triggers in one reaction window (CR 9.6.4b, 9.2.8d).
      const ids = askForSetCosts(ctx, action, installedCorpIds(state));
      if (ids === null) return { ok: true };
      log(state, `Apocalypse — trash all installed Corp cards.`);
      trashCorpCardSet(state, ids, {
        by: controllerOf(state, sourceId),
        // Stryker disable next-line StringLiteral: equivalent: it only names the checkpoint in the log
        instruction: "trash_all_installed_corp_cards",
      });
      return { ok: true };
    }

    case "trash_installed_prevent_damage": {
      // Heartbeat: "Trash 1 of your installed cards", Heartbeat included.
      const cands = installedRunnerIds(state);
      if (cands.length === 0) {
        log(state, `Heartbeat — no installed card to trash.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: cands.map((id) => ({
          id: `hb:${id}`,
          label: `Trash ${state.cards[id]!.title} to prevent 1 damage`,
          effect: fx.seq(
            fx.do({ kind: "trash_own_installed", cardId: id }),
            fx.do({ kind: "prevent_pending_damage", amount: action.amount }),
          ),
        })),
      });
      return { ok: true };
    }

    case "rfg_named": {
      const defId = action.defId;
      if (!defId) return { ok: true };
      const matches = state.runner.discardPile.filter(
        (id) =>
          state.cards[id]?.defId === defId || state.cards[id]?.id === defId,
      );
      for (const id of [...matches]) {
        rfgFromHeap(state, id);
      }
      log(
        state,
        `Ark Lockdown — remove ${matches.length} copy(ies) of ${defId} from the heap.`,
      );
      return { ok: true };
    }

    case "win_embezzle": {
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: ["asset", "ice", "operation", "upgrade"].map((t) => ({
          id: `embezzle:${t}`,
          label: `Name ${t}`,
          effect: fx.do({ kind: "win_embezzle_named", cardType: t }),
        })),
      });
      return { ok: true };
    }

    case "win_embezzle_named": {
      const hq = [...state.corp.hand];
      for (let i = hq.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = hq[i]!;
        hq[i] = hq[j]!;
        hq[j] = tmp;
      }
      const revealed = hq.slice(0, Math.min(2, hq.length));
      let trashed = 0;
      for (const id of revealed) {
        const c = state.cards[id];
        if (!c) continue;
        revealCards(state, [c.id], sourceId);
        log(state, `Embezzle — reveal ${c.title} from HQ.`);
        if (c.type === action.cardType) {
          // Revealed, so faceup (CR 1.21.6, 4.4.6b).
          trashCard(state, id, { by: "runner" });
          trashed += 1;
          log(state, `Embezzle — trash ${c.title}.`);
        }
      }
      if (trashed > 0) {
        gainCredits(state, "runner", trashed * 4, sourceId);
        log(state, `Embezzle — gain ${trashed * 4}¢.`);
      }
      return { ok: true };
    }

    case "trash_named_type": {
      // Ibrahim Salem: "Look at the Runner's grip and trash 1 card in it of
      // the named type." The Corp looks; nothing is revealed (CR 1.21.2).
      lookAtCards(state, [...state.runner.hand], sourceId, "corp");
      const matches = state.runner.hand.filter(
        (id) => state.cards[id]?.type === action.cardType,
      );
      // The Corp picks even from one match, and is asked with none: a
      // spectator may not see the grip, so trashing at once, or not asking,
      // would tell them which grip cards are of that type (CR 10.2.2a,
      // 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool: state.runner.hand,
        options: matches.map((id) => ({
          id: `ibrahim-trash:${id}`,
          label: `Trash ${openCardName(state, id, "corp")}`,
          effect: fx.do({
            kind: "trash_resolve",
            cardId: id,
          }),
        })),
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) log(state, `Ibrahim Salem — no ${action.cardType} in grip.`);
      return { ok: true };
    }

    case "trash_resolve": {
      if (!state.runner.hand.includes(action.cardId)) return { ok: true };
      trashCard(state, action.cardId, { by: "corp" });
      log(state, `Ibrahim Salem — trash ${state.cards[action.cardId]!.title}.`);
      return { ok: true };
    }

    case "trash_rezzed_gain_trash_cost": {
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.root) {
          const c = state.cards[id];
          if (c?.rezzed && (c.type === "asset" || c.type === "upgrade")) {
            targets.push(id);
          }
        }
      }
      if (targets.length === 0) {
        log(state, `Product Recall — no rezzed asset/upgrade.`);
        return { ok: true };
      }
      if (targets.length === 1) {
        return evalEffect(
          ctx,
          fx.do({ kind: "resolve_product_recall", cardId: targets[0]! }),
        );
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => {
          const card = state.cards[id]!;
          const gainAmt = runnerTrashCostForCard(state, id);
          return {
            id: `recall:${id}`,
            label: `Trash ${card.title} → gain ${gainAmt}¢`,
            effect: fx.do({
              kind: "resolve_product_recall",
              cardId: id,
            }),
          };
        }),
      });
      return { ok: true };
    }

    case "resolve_product_recall": {
      const id = action.cardId;
      const card = state.cards[id];
      if (!card?.rezzed) return { ok: true };
      // Its trash cost as it was while installed, with what raises or lowers
      // it (CR 1.2.1, 1.16.2).
      const gainAmt = runnerTrashCostForCard(state, id);
      trashCard(state, id, { by: controllerOf(state, sourceId) });
      gainCredits(state, "corp", gainAmt, sourceId);
      log(state, `Product Recall — trash ${card.title}; gain ${gainAmt}¢.`);
      return { ok: true };
    }

    case "trash_any_rezzed_gain_3_each": {
      // Liquidation. One sentence: the chosen cards are trashed together, and
      // the credits for all of them are one gain (CR 9.12.2a, 9.12.2b).
      const trashed = trashAnyOfYourRezzed(ctx, action, {
        optionPrefix: "liq",
        reward: "+3¢",
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        prompt: `${source.title} — trash any number of rezzed cards, 3¢ each (CR ${CR.trashing.number}).`,
      });
      if (!trashed) return { ok: true };
      gainCredits(state, "corp", 3 * trashed.length, sourceId);
      log(state, `${source.title} — gain ${3 * trashed.length}¢.`);
      return { ok: true };
    }

    case "trash_rezzed_copy": {
      const defId = action.defId;
      const rezzed = Object.values(state.cards).filter(
        (c) =>
          c &&
          c.defId === defId &&
          c.type === "ice" &&
          c.rezzed &&
          (c.zone?.includes(":ice") ||
            Object.values(state.servers).some((s) => s.ice.includes(c.id))),
      );
      const ids = rezzed.map((c) => c!.id);
      if (ids.length === 0) {
        log(state, `Immolation Script — no rezzed copy of ${defId}.`);
        return { ok: true };
      }
      if (ids.length === 1) {
        state.turn.ccImmolationScriptUsedThisRun = true;
        return evalEffect(ctx, {
          op: "do",
          action: { kind: "trash_corp_card", cardId: ids[0]! },
        });
      }
      state.turn.ccImmolationScriptUsedThisRun = true;
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: ids.map((id) => ({
          id: `imm:${id}`,
          label: `Trash ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: { kind: "trash_corp_card" as const, cardId: id },
          },
        })),
      });
      return { ok: true };
    }
    case "trash_installed_corp_card": {
      const id = action.cardId;
      const card = state.cards[id];
      if (!card || card.side !== "corp") return { ok: true };
      // "Reveal and trash": the reveal is its own event (CR 1.21.3), and the
      // card goes to Archives faceup (CR 1.21.6, 4.4.6b).
      // Abilities met by the reveal resolve before the trash (CR 9.11.4e).
      if (action.revealed) {
        revealCards(state, [id], sourceId);
        return evalEffect(ctx, {
          op: "seq",
          oneInstruction: false,
          effects: [
            { op: "seq", effects: [] },
            {
              op: "do",
              action: { kind: action.kind, cardId: id, faceup: true },
            },
          ],
        });
      }
      trashCard(state, id, {
        by: controllerOf(state, sourceId),
        faceup: action.faceup,
      });
      log(state, `Trash installed ${card.title}.`);
      return { ok: true };
    }

    case "resolve_trash": {
      const amount = Math.max(0, action.amount ?? 0);
      if (state.runner.deck.length > 0) {
        const top = state.runner.deck.shift()!;
        trashCard(state, top, { by: controllerOf(state, sourceId) });
        log(state, `Persephone — trash ${state.cards[top]?.title} from stack.`);
      }
      for (let i = 0; i < amount; i++) {
        if (state.corp.deck.length === 0) break;
        const top = state.corp.deck.shift()!;
        trashCard(state, top, { by: controllerOf(state, sourceId) });
        log(state, `Persephone — trash ${state.cards[top]?.title} from R&D.`);
      }
      return { ok: true };
    }

    case "trash_aginfusion_approached_unrezzed_redirect": {
      // The approached ice was trashed to pay for this (CR 9.5.7b).
      const attacked = state.run?.attackedServerId;
      const servers = (Object.keys(state.servers) as ServerId[]).filter(
        (sid) => sid !== attacked,
      );
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: servers.map((sid) => ({
          id: `server:${sid}`,
          label: `Move Runner to ${sid}`,
          effect: fx.do({ kind: "redirect_aginfusion_resolve", serverId: sid }),
        })),
      });
      return { ok: true };
    }
    case "trash_rezzed_ice_additional_cost": {
      const rezzed = installedTrashCostPool(state, action);
      if (rezzed.length === 0) {
        return {
          ok: false,
          error: "No rezzed ice to trash for Mutate.",
          cites: [],
        };
      }
      if (rezzed.length === 1) {
        return applyPrimitive(ctx, {
          kind: "mutate_record_trashed_ice",
          iceId: rezzed[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: rezzed.map((id) => ({
          id: `mutate-trash:${id}`,
          label: `Trash ${state.cards[id]!.title} (additional cost)`,
          effect: fx.do({ kind: "mutate_record_trashed_ice", iceId: id }),
        })),
      });
      return { ok: true };
    }
    default:
      return null;
  }
}

export function applyCorpInstalledTrashKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "trash_remote_root": {
      const targets: string[] = [];
      for (const [sid, server] of Object.entries(state.servers)) {
        if (sid === "hq" || sid === "rd" || sid === "archives") continue;
        for (const id of server.root) {
          if (state.cards[id]) targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(state, `Back Channels — no remote root card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((cardId) => ({
          id: `back-ch:${cardId}`,
          label: `Trash ${state.cards[cardId]!.title} (3¢ × adv)`,
          effect: {
            op: "do" as const,
            action: {
              kind: "resolve_back_channels" as const,
              cardId,
            },
          },
        })),
      });
      return { ok: true };
    }

    case "resolve_back_channels": {
      const cardId = action.cardId;
      const card = state.cards[cardId];
      if (!card) return { ok: true };
      const adv = card.advancementCounters ?? 0;
      const gain = 3 * adv;
      gainCredits(state, "corp", gain, sourceId);
      // The Corp's operation trashes the card (CR 1.14.5).
      trashCard(state, cardId, { by: "corp" });
      log(
        state,
        `Back Channels — trash ${card.title} (${adv} adv) → gain ${gain}¢.`,
      );
      return { ok: true };
    }
    default:
      return null;
  }
}
