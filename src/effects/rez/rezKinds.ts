/**
 * Primitive kinds whose procedure is rez.
 * The effect switch in eval.ts dispatches here.
 */
import {
  advancementCountersOnSource,
  placeCounters,
  removeCounters,
} from "../../state/counters/counters.js";
import { chooseCards } from "../triggers/chooseCards.js";
import { effectiveRunnerTags } from "../../state/keywordsAndCredits/tags.js";
import {
  canPayForAbility,
  payOffered,
} from "../keywordsAndCredits/paidOptions.js";
import { creditUseOf } from "../../state/keywordsAndCredits/creditSources.js";
import { canSpendCredits } from "../../state/keywordsAndCredits/spendCredits.js";
import { objectNamedInRun } from "../../state/visibility/runCardNames.js";
import { moveRunnerToIce } from "../../state/uninstallAndPosition/runPosition.js";
import {
  type EffectCtx,
  type EvalResult,
  applyPrimitive,
  evalEffect,
} from "../eval.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { countHarmonicIceRezzedTogether } from "../../state/counters/powerCounters.js";
import { CR } from "../../timing/labels.js";
import { moveIce } from "../../state/uninstallAndPosition/rearrange.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import { installCorpCard } from "../../state/install/installCorp.js";
import {
  afterWaitingRez,
  canRez,
  continueRez,
  derezCard,
  quoteRezCost,
  rezCard,
  rezOptionLabel,
} from "../../state/rez/rez.js";
import { withCostCheckpoint } from "../../legality/checkpoints.js";
import { trashCard } from "../../state/hostingAndTrash/trash.js";
import {
  deferContinuationAfter,
  effectResolutionBlocked,
} from "../continuation.js";
import { withCorpCardsInstalledOnThem } from "../../state/hostingAndTrash/host.js";
import type { ServerId } from "../../state/types/servers.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { GameState } from "../../state/types/game.js";
import {
  applyContinuousGainedSubs,
  collectTourGuideEtrSubs,
  firstDecl,
} from "../../state/continuous/continuousSubs.js";
import { getCardDef } from "../../cards/load.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

/** The ice an ability last rezzed counts the others it rezzed (CR 9.12.2a). */
function noteRezzedTogether(
  state: EffectCtx["state"],
  rezzed: readonly string[],
): void {
  const last = rezzed.at(-1);
  if (last) countHarmonicIceRezzedTogether(state, last, rezzed.slice(0, -1));
}

function applyShootTheMoonPick(ctx: EffectCtx, rezzed: string[]): PrimResult {
  const { state, sourceId } = ctx;
  const unrezzed = rezzableInstalled(
    state,
    { costMode: "ignore_all" },
    { iceOnly: true },
  );
  if (unrezzed.length === 0) {
    state.turn.shootTheMoonRemaining = undefined;
    return { ok: true };
  }
  const remaining = state.turn.shootTheMoonRemaining ?? 0;
  openPendingChoose(state, {
    sourceId,
    chooser: "corp",
    options: [
      ...unrezzed.map((id) => ({
        id: `stm-rez:${id}`,
        label: `Rez ${state.cards[id]!.title} (ignoring costs) [${remaining} left]`,
        effect: fx.do({ kind: "rez_pick", cardId: id, rezzed }),
      })),
      {
        id: "stm-done",
        label: "Done rezzing",
        effect: fx.gainCredits("corp", 0),
      },
    ],
  });
  return { ok: true };
}

function installedIce(state: EffectCtx["state"]): string[] {
  const out: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      if (state.cards[id]) out.push(id);
    }
  }
  return out;
}

function remoteIce(state: EffectCtx["state"]): string[] {
  const out: string[] = [];
  for (const [sid, server] of Object.entries(state.servers)) {
    if (sid === "hq" || sid === "rd" || sid === "archives") continue;
    for (const id of server.ice) {
      if (state.cards[id]) out.push(id);
    }
  }
  return out;
}

export function rezzedIceIds(state: EffectCtx["state"]): string[] {
  const out: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const iceId of server.ice) {
      const ice = state.cards[iceId];
      if (ice?.rezzed && ice.type === "ice") out.push(iceId);
    }
  }
  return out;
}

export function syncAllTourGuideSubs(state: EffectCtx["state"]): void {
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      const ice = state.cards[id];
      if (!ice || !firstDecl(ice, "etr_per_rezzed_asset")) continue;
      // Blanked Tour Guide keeps only printed base subs (CR 9.12.1d).
      applyContinuousGainedSubs(state, id, collectTourGuideEtrSubs(state, id));
    }
  }
}

function serverIdHostingCard(
  state: GameState,
  cardId: string,
): ServerId | null {
  const card = state.cards[cardId];
  if (!card?.zone) return null;
  const m = /^server:([^:]+):/.exec(card.zone);
  return m ? (m[1] as ServerId) : null;
}

/** Fire Councilman / Surat after Corp rezzes an installed card. */
export function fireDagAfterCorpRez(state: GameState, rezzedId: string): void {
  const rezzed = state.cards[rezzedId];
  if (!rezzed?.rezzed) return;

  // Councilman: asset or upgrade
  if (rezzed.type === "asset" || rezzed.type === "upgrade") {
    for (const rid of [...state.runner.installed]) {
      const cm = state.cards[rid];
      if (!cm?.onCorpRezAssetOrUpgradeMayPayRezCostTrashSelfDerez) continue;
      // A facedown or blanked card's ability is not active (CR 8.1.4a).
      if (abilitiesSuppressed(state, rid)) continue;
      const r = applyRezKinds(
        { state, sourceId: rid },
        { kind: "may_derez_rezzed", cardId: rezzedId },
      );
      if (r && !r.ok) {
        log(state, `Councilman failed: ${r.error}`);
      }
      if (state.pendingChoice) return;
    }
  }

  // Surat City Grid: whenever you rez another card in root/protecting this server
  const rezzedServer = serverIdHostingCard(state, rezzedId);
  if (!rezzedServer) return;
  const server = state.servers[rezzedServer];
  if (!server) return;
  for (const upId of server.root) {
    if (upId === rezzedId) continue;
    const up = state.cards[upId];
    if (!up?.rezzed) continue;
    const discount = up.onRezOtherCardInRootOrProtectingMayRezDiscount;
    if (typeof discount !== "number") continue;
    // Triggering rez is in root or ice of this server
    const inRoot = server.root.includes(rezzedId);
    const inIce = server.ice.includes(rezzedId);
    if (!inRoot && !inIce) continue;
    const r = applyRezKinds(
      { state, sourceId: upId },
      { kind: "may_rez_surat_discount", discount },
    );
    if (r && !r.ok) {
      log(state, `Surat City Grid failed: ${r.error}`);
    }
    if (state.pendingChoice) return;
  }
}

function icePrintedRezCost(state: EffectCtx["state"], iceId: string): number {
  const c = state.cards[iceId];
  if (!c) return 0;
  const def = c.defId ? getCardDef(c.defId) : undefined;
  return def?.rezCost ?? c.rezCost ?? 0;
}

/** "Rez `cardId`" as an effect: the rez procedure, through `rezCard`. */
function rezEffect(
  cardId: string,
  options: { less?: number; costMode?: "ignore" | "ignore_all" } = {},
): Effect {
  return fx.do({
    kind: "rez_card_resolve",
    cardId,
    less: options.less ?? 0,
    ...(options.costMode ? { costMode: options.costMode } : {}),
  });
}

/**
 * Every installed Corp card in a server (only ice, with `iceOnly`), with
 * the cards installed onto them (CR 8.5.1a): a bioroid ice installed onto
 * Awakening Center is installed ice, which "rez a piece of ice" can rez.
 */
function installedCorpCards(state: GameState, iceOnly: boolean): string[] {
  const out: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of withCorpCardsInstalledOnThem(state, [
      ...server.ice,
      ...server.root,
    ])) {
      if (!iceOnly || state.cards[id]?.type === "ice") out.push(id);
    }
  }
  return out;
}

/** Installed unrezzed cards the Corp could rez this way, ice first. */
function rezzableInstalled(
  state: GameState,
  options: Parameters<typeof canRez>[2],
  {
    iceOnly = false,
    filter = () => true,
  }: { iceOnly?: boolean; filter?: (id: string) => boolean } = {},
): string[] {
  return installedCorpCards(state, iceOnly).filter(
    (id) => filter(id) && canRez(state, id, options),
  );
}

/**
 * Whether an installed Corp card (only ice, with `iceOnly`) is unrezzed:
 * all the Runner knows of the targets of an offer to rez one. Such an
 * offer opens whenever this is true, with its options hidden
 * (`optionCountHidden`), so neither its opening nor its options tell
 * which facedown cards the Corp could rez or afford (CR 10.2.2a).
 */
function anyUnrezzedInstalled(state: GameState, iceOnly = false): boolean {
  return installedCorpCards(state, iceOnly).some(
    (id) => state.cards[id] && !state.cards[id]!.rezzed,
  );
}

export function applyRezKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "rez_card_resolve": {
      // The rez, with the Corp's choices of how to pay (CR 1.16.2e) and
      // of the additional costs (CR 1.16.4c) once it has made them.
      const r = rezCard(state, action.cardId, {
        costMode: action.costMode ?? "pay",
        less: action.less,
        sourceId,
        ...(action.byAction ? { by: "action" as const } : {}),
        ...(action.forfeitId
          ? { payment: { forfeit: action.forfeitId } }
          : action.credits
            ? { payment: "credits" as const }
            : {}),
        ...(action.additionalPaid
          ? {
              additional: {
                forfeit: action.additionalForfeitId,
                derez: action.additionalDerezId,
              },
            }
          : {}),
        ...(action.cardIds
          ? {
              effectCost: chooseCards({
                // Stryker disable next-line StringLiteral: equivalent: the cards are chosen already; this only says what the cost needs
                chooser: "corp",
                candidates: action.cardIds,
                count: action.cardIds.length,
                purpose: "reveal_trash_hq",
              }),
            }
          : action.effectCost
            ? { effectCost: action.effectCost }
            : {}),
      });
      // A card the Corp can no longer rez is not rezzed (CR 1.16.4b).
      if (!r.ok) log(state, `${r.error} It is not rezzed.`);
      return { ok: true };
    }

    case "rez_card_continue": {
      // The rest of a rez once a choice one of its steps opened resolved
      // (CR 8.1.2e).
      continueRez(state, action.cardId, action.how, action.from);
      return { ok: true };
    }

    case "rez_and_host": {
      // Oversight AI: "Rez a piece of ice, ignoring all costs" (CR 1.16.5c).
      const targets = rezzableInstalled(
        state,
        { costMode: "ignore_all" },
        { iceOnly: true },
      );
      if (targets.length === 0) {
        log(state, `${source.title} — no ice it can rez.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `oa:${id}`,
          label: `Rez ${state.cards[id]!.title} (ignore costs); host Oversight AI`,
          effect: {
            op: "do" as const,
            action: {
              kind: "oversight_ai_host_on_ice" as const,
              iceId: id,
            },
          },
        })),
        logLine: `${source.title} — choose ice to rez ignoring costs.`,
      });
      return { ok: true };
    }

    case "rez_bioroid_and_host": {
      // Bioroid Efficiency Research: "Rez a piece of bioroid ice, ignoring
      // all costs" (CR 1.16.5c). The choice opens whenever a piece of ice
      // is unrezzed, with "Rez nothing" only when no bioroid can be
      // rezzed, and its options hidden: whether it opens, or how many
      // options it has, would tell the Runner how many facedown ice are
      // bioroid (CR 10.2.2a).
      const targets = rezzableInstalled(
        state,
        { costMode: "ignore_all" },
        {
          iceOnly: true,
          filter: (id) => (state.cards[id]?.subtypes ?? []).includes("bioroid"),
        },
      );
      if (!anyUnrezzedInstalled(state, true)) {
        log(state, `${source.title} — no unrezzed ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options:
          targets.length > 0
            ? targets.map((id) => ({
                id: `ber:${id}`,
                label: `Rez ${state.cards[id]!.title} (ignore costs); host Bioroid Efficiency Research`,
                effect: {
                  op: "do" as const,
                  action: {
                    kind: "host_on_ice" as const,
                    iceId: id,
                  },
                },
              }))
            : [
                {
                  id: "ber:none",
                  label: "Rez nothing: no bioroid ice can be rezzed",
                  effect: fx.gainCredits("corp", 0),
                },
              ],
        logLine: `${source.title} — rez a piece of bioroid ice, ignoring all costs.`,
      });
      return { ok: true };
    }

    case "rez_ice_by_id": {
      // False Echo ("rez that ice or add it to HQ") and Forged Activation
      // Orders ("may rez that ice; if they do not, they trash it"): the
      // rez procedure, else the other branch (CR 1.16.4b). The Corp's pick
      // of the rez, whose label names any additional cost, was its
      // agreement to pay it (CR 1.16.4c): a second choice with a decline
      // would tell the Runner the ice has an additional cost (CR 10.2.2a).
      const iceId = action.iceId;
      const ice = state.cards[iceId];
      if (!ice || ice.type !== "ice" || ice.rezzed) return { ok: true };
      const otherwise: Effect =
        action.otherwise === "trash"
          ? fx.do({ kind: "trash_installed_corp_card", cardId: iceId })
          : fx.do({ kind: "move_unrezzed_ice_to_hq", iceId });
      const rezzed = rezCard(state, iceId, { sourceId });
      if (rezzed.ok) return { ok: true };
      log(state, `${rezzed.error} It is not rezzed.`);
      return evalEffect(ctx, otherwise);
    }

    case "rez_may_resolve_sub": {
      // Unleash: "Rez 1 installed piece of ice, ignoring all costs."
      const targets = rezzableInstalled(
        state,
        { costMode: "ignore_all" },
        { iceOnly: true },
      );
      if (targets.length === 0) {
        log(state, `Unleash — no installed ice it can rez.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `unleash-rez:${id}`,
          label: `Rez ${state.cards[id]!.title} ignoring costs`,
          effect: {
            op: "do" as const,
            action: {
              kind: "rez_ice_then_may_resolve_sub" as const,
              cardId: id,
            },
          },
        })),
        logLine: `${source.title} — choose an installed ice to rez ignoring costs.`,
      });
      return { ok: true };
    }

    case "rez_ice_then_may_resolve_sub": {
      if (!action.afterRez) {
        const rez = rezCard(state, action.cardId, { costMode: "ignore_all" });
        if (!rez.ok) log(state, `${rez.error} It is not rezzed.`);
        // A choice the rez opened (Lycian Multi-Munition's "when you rez
        // this ice, choose 1 or more subtypes") resolves first; then the
        // Corp may resolve a subroutine, on the ice as it now is
        // (CR 8.1.2e, 6.1.4c).
        // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent: with nothing to wait for the rest goes on at once, and ice that is not rezzed offers no subroutine
        if (rez.ok && effectResolutionBlocked(state)) {
          deferContinuationAfter(state, {
            sourceId,
            effects: [
              fx.do({
                kind: "rez_ice_then_may_resolve_sub",
                cardId: action.cardId,
                // Stryker disable next-line BooleanLiteral: equivalent: a second rez of rezzed ice is refused and only logged
                afterRez: true,
              }),
            ],
          });
          return { ok: true };
        }
      }
      const ice = state.cards[action.cardId];
      const subs = ice?.subroutines ?? [];
      if (!ice?.rezzed || subs.length === 0) {
        log(
          state,
          `Unleash — no subroutines to resolve on ${ice?.title ?? action.cardId}.`,
        );
        return { ok: true };
      }
      const options: import("../ir/effect.js").ChoiceOption[] = subs.map(
        (sub, i) => ({
          id: `unleash-sub:${action.cardId}:${i}`,
          label: `Resolve "${sub.text}" on ${ice.title}`,
          effect: sub.effect,
        }),
      );
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do" as const,
          action: {
            kind: "gain_credits" as const,
            side: "corp" as const,
            amount: 0,
          },
        },
      });
      // The subroutine is the ice's: "if this ice is a barrier" reads the
      // ice, not Unleash (CR 6.1.4c).
      openPendingChoose(state, {
        sourceId: action.cardId,
        chooser: "corp",
        options,
        logLine: `${source.title} — may resolve 1 subroutine on ${ice.title}.`,
      });
      return { ok: true };
    }

    case "rez_hosted": {
      // Awakening Center: "you may rez 1 hosted piece of ice, paying 7
      // less. If you do, the Runner encounters that ice." The rez is the
      // rez procedure (CR 8.1.2b); `afterRez` is the "if you do" once a
      // choice the rez opened has resolved.
      const ice = state.cards[action.cardId];
      if (
        !ice ||
        ice.type !== "ice" ||
        ice.hostId !== sourceId ||
        !(source.hostedCardIds ?? []).includes(action.cardId)
      ) {
        log(state, `${source.title} — invalid hosted ice.`);
        return { ok: true };
      }
      if (!state.run) {
        log(state, `${source.title} — no run.`);
        return { ok: true };
      }
      if (!action.afterRez) {
        if (ice.rezzed) {
          log(state, `${ice.title} already rezzed.`);
          return { ok: true };
        }
        const rezzed = rezCard(state, action.cardId, {
          less: 7,
          sourceId,
        });
        if (!rezzed.ok) {
          log(state, `${source.title} — ${rezzed.error}`);
          return { ok: true };
        }
        if (!ice.rezzed) {
          afterWaitingRez(
            state,
            action.cardId,
            sourceId,
            fx.do({
              kind: "rez_hosted",
              cardId: action.cardId,
              afterRez: true,
            }),
          );
          return { ok: true };
        }
      }
      if (!ice.rezzed) return { ok: true };
      state.run.awakeningCenterHostedIceIds = [
        ...(state.run.awakeningCenterHostedIceIds ?? []),
        action.cardId,
      ];
      // Force the Runner to encounter this ice (Konjin-class nested divert;
      // consumed by chooseOption's "Konjin-class" block in apply.ts).
      state.run.forceEncounterIceId = action.cardId;
      state.run.reencounterIceId = action.cardId;
      state.run.resumeEncounterIceId = sourceId;
      log(
        state,
        `Runner will encounter ${ice.title} (${source.title}); trashed when this run ends.`,
      );
      return { ok: true };
    }

    case "rez_card_ignoring_costs": {
      // Eliza's Toybox: "Rez a card, ignoring all costs." Any installed
      // card it can rez: ice, an asset or an upgrade (CR 8.1.1, 8.1.2c),
      // that nothing forbids it to rez (CR 1.2.2, 1.16.5c). Not "may":
      // with a card to rez, the Corp rezzes one. The choice opens whenever
      // a card is unrezzed, with "Rez nothing" only when none can be
      // rezzed: whether it opens would tell the Runner that every facedown
      // card is an agenda (CR 10.2.2a).
      const unrezzed = rezzableInstalled(state, { costMode: "ignore_all" });
      if (!anyUnrezzedInstalled(state)) {
        log(state, `${source.title} — no unrezzed card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options:
          unrezzed.length > 0
            ? unrezzed.map((id) => ({
                id: `rez-free:${id}`,
                label: `Rez ${state.cards[id]!.title} ignoring all costs`,
                effect: rezEffect(id, { costMode: "ignore_all" }),
              }))
            : [
                {
                  id: "rez-free:none",
                  label: "Rez nothing: no card can be rezzed",
                  effect: fx.gainCredits("corp", 0),
                },
              ],
        // The option count is hidden information: it would tell the Runner
        // how many facedown cards are agendas (CR 10.2.2a).
        optionCountHidden: true,
        logLine: `${source.title} — rez a card, ignoring all costs.`,
      });
      return { ok: true };
    }
    case "rez_ice_ignoring_costs": {
      // Priority Requisition / Send a Message: "you may rez a piece of ice
      // ignoring all costs" (CR 1.16.5c).
      const unrezzed = rezzableInstalled(
        state,
        { costMode: "ignore_all" },
        { iceOnly: true },
      );
      if (unrezzed.length === 0) {
        log(state, `Rez ice ignoring costs — no ice it can rez.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "decline",
            label: "Decline",
            effect: fx.gainCredits("corp", 0),
          },
          ...unrezzed.map((id) => ({
            id: `rez-ice-free:${id}`,
            label: `Rez ${state.cards[id]!.title} (ignore costs)`,
            effect: rezEffect(id, { costMode: "ignore_all" }),
          })),
        ],
        logLine: `${source.title} — may rez ice ignoring all costs.`,
      });
      return { ok: true };
    }

    case "rez_spend_credits_for_power_counters": {
      const amount = Math.max(0, action.amount);
      if (amount > 0) {
        payOffered(ctx, "corp", amount);
        placeCounters(state, source.id, "power", amount);
        log(
          state,
          `${source.title} — pay ${amount}¢ → ${amount} power counter(s) (now ${source.powerCounters}).`,
        );
      } else {
        log(state, `${source.title} — place 0 power counters.`);
      }
      return { ok: true };
    }

    case "rez_for_expose_interrupt": {
      // The Corp may rez this card before it is exposed, through the rez
      // procedure (CR 8.1.2b); then the expose goes on. Its pick was its
      // agreement to any additional cost (CR 1.16.4c).
      const goOn: Effect = fx.do({ kind: "may_expose_after_rez_continue" });
      const card = state.cards[action.cardId];
      if (!card || card.rezzed) return evalEffect(ctx, goOn);
      const rezzed = rezCard(state, action.cardId, { sourceId });
      if (!rezzed.ok) {
        log(state, `${rezzed.error} It is not rezzed.`);
        return evalEffect(ctx, goOn);
      }
      // Stryker disable next-line ConditionalExpression,LogicalOperator,BooleanLiteral,BlockStatement: equivalent: only Zaibatsu Loyalty is rezzed here, and no pinned card answers a cost added to its rez by asking a player
      if (!card.rezzed && afterWaitingRez(state, card.id, sourceId, goOn)) {
        return { ok: true };
      }
      return evalEffect(ctx, goOn);
    }

    case "may_rez_installed_ice_discount": {
      // Mycoweb: "You may rez 1 installed piece of ice, paying 2 less."
      const discount = Math.max(0, action.discount);
      const targets = rezzableInstalled(
        state,
        { less: discount },
        { iceOnly: true },
      );
      if (!anyUnrezzedInstalled(state, true)) {
        log(state, `May rez ice — no unrezzed ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options: [
          ...targets.map((id) => ({
            id: `rez:${id}`,
            label: `${rezOptionLabel(state, id, { less: discount })} (−${discount})`,
            effect: rezEffect(id, { less: discount }),
          })),
          {
            id: "decline",
            label: "Decline",
            effect: fx.gainCredits("corp", 0),
          },
        ],
        logLine: `${source.title} — may rez installed ice (−${discount}¢).`,
      });
      return { ok: true };
    }

    case "rez_move_innermost": {
      // Formicary-class (CR 6.8.2c.ex1): rez (discount), move innermost;
      // encounter only when new timing structures are still allowed.
      if (!state.run || source.type !== "ice") {
        log(state, `Formicary response — no run or source is not ice.`);
        return { ok: true };
      }
      const discount = action.rezDiscount ?? 2;
      if (!source.rezzed) {
        // "You may rez this ice. If you do, ..." The rez procedure
        // (CR 8.1.2b); the move waits for a choice the rez opens.
        const rezzed = rezCard(state, sourceId, {
          less: discount,
          sourceId,
        });
        if (!rezzed.ok) {
          log(state, `Formicary response — ${rezzed.error}`);
          return { ok: true };
        }
        if (!source.rezzed) {
          afterWaitingRez(
            state,
            sourceId,
            sourceId,
            fx.do({ kind: "rez_move_innermost", rezDiscount: discount }),
          );
          return { ok: true };
        }
      }
      const attacked = state.run.attackedServerId;
      let fromServer: import("../../state/types/servers.js").Server | null =
        null;
      for (const server of Object.values(state.servers)) {
        if (server.ice.includes(sourceId)) {
          fromServer = server;
          break;
        }
      }
      if (!fromServer) {
        log(state, `Formicary response — source not installed as ice.`);
        return { ok: true };
      }
      if (!moveIce(state, sourceId, attacked, "innermost")) return { ok: true };
      log(state, `Move ${source.title} to innermost protecting ${attacked}.`);
      if (state.run.forbidNewTimingStructures || state.run.endedTheRun) {
        log(
          state,
          `Cannot move Runner position or initiate encounter after end the run (CR ${CR.runEndsOtherPriorityWindows.number}).`,
        );
        return { ok: true };
      }
      // "The Runner moves to this ice and encounters it" (CR 6.2.8a).
      moveRunnerToIce(state, sourceId);
      state.run.reencounterIceId = sourceId;
      log(
        state,
        `Runner will encounter ${source.title} after Formicary response.`,
      );
      return { ok: true };
    }

    case "may_rez_event_derezzed_ice_ignore_costs": {
      const iceId =
        state.run && objectNamedInRun(state.run, "eventDerezzedIceId");
      if (!iceId || !canRez(state, iceId, { costMode: "ignore_all" })) {
        log(state, `May rez event-derezzed ice — none it can rez.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "decline-window-rez",
            label: "Decline to rez",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
          {
            id: `window-rez:${iceId}`,
            label: `Rez ${state.cards[iceId]!.title} ignoring costs`,
            effect: rezEffect(iceId, { costMode: "ignore_all" }),
          },
        ],
        logLine: `Window — Corp may rez the derezzed ice ignoring costs.`,
      });
      return { ok: true };
    }

    case "rez_up_to_ice_protecting_attacked_ignore_costs": {
      const rezzed = action.rezzed ?? [];
      noteRezzedTogether(state, rezzed);
      if (!state.run) {
        log(state, `Rez protecting ice — no run.`);
        return { ok: true };
      }
      const maxIce = Math.max(0, action.maxIce);
      if (maxIce <= 0) return { ok: true };
      const server = state.servers[state.run.attackedServerId];
      // A remote whose last card is trashed in a paid ability window is gone
      // before its run ends (CR 4.6.8e).
      // Stryker disable next-line ArrayDeclaration: equivalent: an id with no card cannot be rezzed
      const unrezzed = (server ? server.ice : []).filter((id) =>
        canRez(state, id, { costMode: "ignore_all" }),
      );
      if (unrezzed.length === 0) {
        log(state, `Rez protecting ice — none it can rez.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "done-rez-protecting",
            label: "Done",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
          ...unrezzed.map((id) => ({
            id: `rez-protecting:${id}`,
            label: `Rez ${state.cards[id]!.title} ignoring costs`,
            effect: {
              op: "do" as const,
              action: {
                kind: "rez_one_protecting_attacked_ignore_costs" as const,
                cardId: id,
                remaining: maxIce - 1,
                rezzed,
              },
            },
          })),
        ],
        logLine: `Rez up to ${maxIce} ice protecting the attacked server ignoring costs.`,
      });
      return { ok: true };
    }

    case "rez_one_protecting_attacked_ignore_costs": {
      // Lightning Laboratory: one of "up to 2 pieces of ice", ignoring all
      // costs (CR 1.16.5c), then the offer of the next, once any choice the
      // rez opened has resolved.
      const remaining = Math.max(0, action.remaining ?? 0);
      return evalEffect(
        ctx,
        fx.seq(
          rezEffect(action.cardId, { costMode: "ignore_all" }),
          fx.do({
            kind: "rez_up_to_ice_protecting_attacked_ignore_costs",
            maxIce: remaining,
            rezzed: [...action.rezzed, action.cardId],
          }),
        ),
      );
    }

    case "may_rez_card_with_discount": {
      // Executive Boot Camp ("you may rez a card, lowering the rez cost by
      // 1"), Haas-Bioroid: Architects of Tomorrow ("you may rez 1 bioroid
      // card, paying 4 less"): the rez procedure (CR 8.1.2b, 1.16.2a).
      const discount = Math.max(0, action.discount);
      const subtype = action.subtype;
      const targets = rezzableInstalled(
        state,
        { less: discount },
        {
          filter: (id) =>
            !subtype || (state.cards[id]?.subtypes ?? []).includes(subtype),
        },
      );
      if (!anyUnrezzedInstalled(state)) {
        log(state, `May rez with discount — no unrezzed card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options: [
          {
            id: "decline-rez-discount",
            label: "Decline",
            effect: fx.gainCredits("corp", 0),
          },
          ...targets.map((id) => ({
            id: `rez-discount:${id}`,
            label: `${rezOptionLabel(state, id, { less: discount })} (−${discount})`,
            effect: rezEffect(id, { less: discount }),
          })),
        ],
        logLine: `May rez 1 ${subtype ? `${subtype} ` : ""}card (−${discount}¢).`,
      });
      return { ok: true };
    }

    case "spend_lightning_counter_rez_up_to_protecting_attacked": {
      if ((source.agendaCounters ?? 0) < 1) {
        log(state, `${source.title} — no agenda counters.`);
        return { ok: true };
      }
      removeCounters(state, source.id, "agenda", 1);
      const maxIce = Math.max(0, action.maxIce);
      const serverId = state.run?.attackedServerId;
      if (serverId) {
        state.turn.lightningPendingDerez = { serverId, maxIce };
      }
      log(
        state,
        `${source.title} — remove 1 agenda counter → ${source.agendaCounters}; rez up to ${maxIce} ice.`,
      );
      return applyPrimitive(ctx, {
        kind: "rez_up_to_ice_protecting_attacked_ignore_costs",
        maxIce,
      });
    }

    case "pick_second": {
      const rezzed: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (id === action.firstIceId) continue;
          if (state.cards[id]?.rezzed) rezzed.push(id);
        }
      }
      if (rezzed.length === 0) {
        return {
          ok: false,
          error: "realloc() — no second rezzed ice.",
          cites: [CR.playOperation],
        };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: rezzed.map((id) => ({
          id: `realloc-second:${id}`,
          label: `Choose ${state.cards[id]!.title} (2 of 2)`,
          effect: {
            op: "do" as const,
            action: {
              kind: "resolve_realloc" as const,
              iceIds: [action.firstIceId, id] as [string, string],
            },
          },
        })),
        logLine: `${source.title} — choose second rezzed ice.`,
      });
      return { ok: true };
    }

    case "offer_forged_activation_orders_rez": {
      const iceId = action.cardId;
      const ice = iceId ? state.cards[iceId] : undefined;
      if (!ice || ice.rezzed) return { ok: true };
      const options: { id: string; label: string; effect: Effect }[] = [];
      if (canRez(state, iceId)) {
        options.push({
          id: "fao-rez",
          label: rezOptionLabel(state, iceId),
          // Stryker disable next-line StringLiteral: equivalent: the rez is offered only when it can be made, so "otherwise" is not reached
          effect: fx.do({ kind: "rez_ice_by_id", iceId, otherwise: "trash" }),
        });
      }
      options.push({
        id: "fao-trash",
        label: `Trash ${ice.title}`,
        effect: fx.do({ kind: "trash_installed_corp_card", cardId: iceId }),
      });
      // Whether the rez is offered would tell the Runner what the
      // facedown ice costs (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options,
        optionCountHidden: true,
      });
      return { ok: true };
    }

    case "realloc_two_rezzed_ice": {
      const rezzed: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (state.cards[id]?.rezzed) rezzed.push(id);
        }
      }
      if (rezzed.length < 2) {
        return {
          ok: false,
          error: "realloc() requires 2 rezzed ice.",
          cites: [CR.playOperation],
        };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: rezzed.map((id) => ({
          id: `realloc-first:${id}`,
          label: `Choose ${state.cards[id]!.title} (1 of 2)`,
          effect: {
            op: "do" as const,
            action: {
              kind: "pick_second" as const,
              firstIceId: id,
            },
          },
        })),
        logLine: `${source.title} — choose first rezzed ice.`,
      });
      return { ok: true };
    }

    case "forged_activation_orders": {
      // Printed: "Choose 1 unrezzed piece of ice. The Corp may rez that
      // ice. If they do not, they trash it." The Runner chooses the ice;
      // the Corp chooses rez-or-trash.
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (!state.cards[id].rezzed) targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(state, `Forged Activation Orders — no unrezzed ice.`);
        return { ok: true };
      }
      if (targets.length === 1) {
        return applyPrimitive(ctx, {
          kind: "offer_forged_activation_orders_rez",
          cardId: targets[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: targets.map((id) => ({
          id: `fao:${id}`,
          label: `Choose ${openCardName(state, id, "runner")}`,
          effect: fx.do({
            kind: "offer_forged_activation_orders_rez",
            cardId: id,
          }),
        })),
      });
      return { ok: true };
    }
    case "rez_ice_per_tag": {
      const tags = effectiveRunnerTags(state);
      if (tags <= 0) {
        log(state, `Shoot the Moon — Runner has no tags.`);
        return { ok: true };
      }
      const unrezzed = rezzableInstalled(
        state,
        { costMode: "ignore_all" },
        { iceOnly: true },
      );
      if (unrezzed.length === 0) {
        log(state, `Shoot the Moon — no ice it can rez.`);
        return { ok: true };
      }
      state.turn.shootTheMoonRemaining = Math.min(tags, unrezzed.length);
      return applyShootTheMoonPick(ctx, []);
    }
    case "rez_pick": {
      // Shoot the Moon: rez the chosen ice ignoring all costs (CR 1.16.5c),
      // then offer the next once any choice the rez opened has resolved.
      if (action.cardId) {
        return evalEffect(
          ctx,
          fx.seq(
            rezEffect(action.cardId, { costMode: "ignore_all" }),
            fx.do({
              kind: "rez_pick",
              rezzed: [...action.rezzed, action.cardId],
            }),
          ),
        );
      }
      noteRezzedTogether(state, action.rezzed);
      state.turn.shootTheMoonRemaining =
        (state.turn.shootTheMoonRemaining ?? 1) - 1;
      if ((state.turn.shootTheMoonRemaining ?? 0) > 0) {
        return applyShootTheMoonPick(ctx, action.rezzed);
      }
      state.turn.shootTheMoonRemaining = undefined;
      return { ok: true };
    }
    case "derez_ice_rez_cost_lte_x": {
      const x = state.turn.lastPlayCostX ?? 0;
      const candidates = installedIce(state).filter((id) => {
        const ice = state.cards[id];
        return ice?.rezzed && (ice.rezCost ?? 0) <= x;
      });
      if (candidates.length === 0) {
        log(state, `Brute-Force Hack — no rezzed ice with rez cost ≤ ${x}.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => ({
          id: `derez:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: fx.do({ kind: "derez_card", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "derez_remote_ice": {
      const candidates = remoteIce(state).filter(
        (id) => state.cards[id]?.rezzed,
      );
      if (candidates.length === 0) {
        log(state, `Maxwell James — no rezzed remote ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => ({
          id: `derez:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: fx.do({ kind: "derez_card", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "choose_remote_card_cannot_rez_this_turn": {
      const candidates: string[] = [];
      for (const [sid, server] of Object.entries(state.servers)) {
        if (sid === "hq" || sid === "rd" || sid === "archives") continue;
        for (const id of [...server.root, ...server.ice]) {
          if (state.cards[id] && !state.cards[id]!.rezzed) candidates.push(id);
        }
      }
      if (candidates.length === 0) {
        log(state, `Careful Planning — no unrezzed remote cards.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => ({
          id: `forbid:${id}`,
          label: `Cannot rez ${openCardName(state, id, "runner")} this turn`,
          effect: fx.do({
            kind: "forbid_rez",
            cardId: id,
          }),
        })),
      });
      return { ok: true };
    }
    case "derez_up_to_ice": {
      const max = action.max ?? 3;
      const ice = rezzedIceIds(state);
      if (ice.length === 0 || max <= 0) {
        log(state, `Exploit — no rezzed ice to derez.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        fx.do({
          kind: "derez_up_to_ice_continue",
          remaining: max,
          cardIds: ice,
        }),
      );
    }

    case "derez_up_to_ice_continue": {
      const remaining = action.remaining ?? 0;
      const cardIds = (action.cardIds ?? []).filter((id) => {
        const c = state.cards[id];
        return c?.rezzed && c.type === "ice";
      });
      if (remaining <= 0 || cardIds.length === 0) {
        return { ok: true };
      }
      const options: { id: string; label: string; effect: Effect }[] =
        cardIds.map((id) => ({
          id: `derez:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: {
            op: "seq",
            effects: [
              fx.do({ kind: "derez_card", cardId: id }),
              fx.do({
                kind: "derez_up_to_ice_continue",
                remaining: remaining - 1,
                cardIds: cardIds.filter((x) => x !== id),
              }),
            ],
          },
        }));
      options.push({
        id: "done",
        label: "Done",
        effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
      });
      openPendingChoose(state, { sourceId, chooser: "runner", options });
      return { ok: true };
    }

    case "rez_up_to_3_ice_discount": {
      // "2[credit] for each printed agenda point on the forfeited agenda"
      const discountPer = 2 * state.lastForfeitedPrintedAgendaPoints;
      const unrezzed: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const iceId of server.ice) {
          const ice = state.cards[iceId];
          if (ice && !ice.rezzed && ice.type === "ice") unrezzed.push(iceId);
        }
      }
      if (unrezzed.length === 0) {
        log(state, `Quarantine System — no unrezzed ice.`);
        return { ok: true };
      }
      return evalEffect(
        ctx,
        fx.do({
          kind: "rez_continue",
          remaining: 3,
          discount: discountPer,
          cardIds: unrezzed,
        }),
      );
    }

    case "rez_continue": {
      // Quarantine System: "Rez up to 3 pieces of ice, lowering the cost of
      // each by 2 for each printed agenda point", one at a time through the
      // rez procedure (CR 8.1.2b).
      // The offer opens while any of that ice is unrezzed, with its options
      // hidden: which the Corp can afford is not shown (CR 10.2.2a).
      const remaining = action.remaining ?? 0;
      const discount = action.discount ?? 0;
      const unrezzed = (action.cardIds ?? []).filter(
        (id) => state.cards[id] && !state.cards[id]!.rezzed,
      );
      if (remaining <= 0 || unrezzed.length === 0) return { ok: true };
      const cardIds = unrezzed.filter((id) =>
        canRez(state, id, { less: discount }),
      );
      const options: { id: string; label: string; effect: Effect }[] =
        cardIds.map((id) => ({
          id: `rez:${id}`,
          label: `${rezOptionLabel(state, id, { less: discount })} (−${discount})`,
          effect: fx.do({
            kind: "rez_one",
            cardId: id,
            discount,
            remaining: remaining - 1,
            cardIds: unrezzed.filter((x) => x !== id),
          }),
        }));
      options.push({
        id: "done",
        label: "Done",
        effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options,
      });
      return { ok: true };
    }

    case "rez_one": {
      // One of Quarantine System's rezzes, then the offer of the next once
      // any choice the rez opened has resolved.
      const discount = action.discount ?? 0;
      return evalEffect(
        ctx,
        fx.seq(
          rezEffect(action.cardId!, { less: discount }),
          fx.do({
            kind: "rez_continue",
            remaining: action.remaining ?? 0,
            discount,
            cardIds: action.cardIds ?? [],
          }),
        ),
      );
    }
    case "derez_all_ice_rezzed_this_run": {
      const ids = state.run?.iceRezzedThisRunIds ?? [];
      for (const id of ids) {
        const ice = state.cards[id];
        if (!ice || ice.type !== "ice" || !ice.rezzed) continue;
        derezCard(state, id, {
          by: source?.side ?? "runner",
          logLine: `Leave No Trace — derez ${ice.title}.`,
        });
      }
      return { ok: true };
    }

    case "derez_encountered_ice": {
      const iceId = state.run?.encounter?.iceId;
      if (!iceId) return { ok: true };
      const ice = state.cards[iceId];
      if (!ice?.rezzed) return { ok: true };
      derezCard(state, iceId, {
        by: source?.side ?? "runner",
        logLine: `${source?.title ?? "Flashbang"} — derez ${ice.title}.`,
      });
      return { ok: true };
    }

    case "may_derez_rezzed": {
      const rezzedId = action.cardId;
      const rezzed = state.cards[rezzedId];
      if (!rezzed?.rezzed || !source) return { ok: true };
      // Its rez cost as it is now, with what raises or lowers it
      // (CR 1.16.2, 9.12.1a).
      const cost = quoteRezCost(state, rezzedId).cost;
      if (!canPayForAbility(ctx, "runner", cost)) {
        log(
          state,
          `Councilman — cannot pay ${cost}¢ to derez ${rezzed.title}.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "cm:accept",
            label: `Pay ${cost}¢ and trash Councilman: derez ${rezzed.title}`,
            effect: fx.do({
              kind: "derez_resolve",
              cardId: rezzedId,
            }),
          },
          {
            id: "cm:decline",
            label: "Decline",
            effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
          },
        ],
      });
      return { ok: true };
    }

    case "derez_resolve": {
      const rezzedId = action.cardId;
      const rezzed = state.cards[rezzedId];
      if (!rezzed?.rezzed || !source) return { ok: true };
      if (!action.paid) {
        // Its rez cost as it is now, with what raises or lowers it
        // (CR 1.16.2, 9.12.1a).
        const cost = quoteRezCost(state, rezzedId).cost;
        // The credits and Councilman are one cost, paid at once before the
        // card is derezzed (CR 1.16.1, 1.16.11a). It is not a {trash} ability,
        // so Tech Trader does not meet it (CR 1.19.4a).
        // Stryker disable next-line StringLiteral: equivalent: the name only words the log and the checkpoint's note
        withCostCheckpoint(state, "councilman", () => {
          payOffered(ctx, "runner", cost);
          trashCard(state, sourceId, { by: "runner", cause: "cost" });
        });
        const derez = fx.do({
          kind: "derez_resolve",
          cardId: rezzedId,
          paid: true,
        });
        // Stryker disable next-line ConditionalExpression: equivalent: with nothing open, a queued derez resolves at once
        if (!effectResolutionBlocked(state)) return evalEffect(ctx, derez);
        // A choice that the cost's checkpoint opened comes first (CR 10.3.4).
        deferContinuationAfter(state, { sourceId, effects: [derez] });
        return { ok: true };
      }
      derezCard(state, rezzedId, {
        by: "runner",
        // Stryker disable next-line StringLiteral: log line only; tests check state, not the log (log-reading baseline)
        logLine: `Councilman — derez ${rezzed.title}; cannot rez again this turn.`,
      });
      state.turn.dagCannotRezCardIds = [
        ...(state.turn.dagCannotRezCardIds ?? []),
        rezzedId,
      ];
      return { ok: true };
    }

    case "may_rez_surat_discount": {
      // Surat City Grid: "you may rez 1 card, paying 2 less" (CR 8.1.2b).
      const discount = action.discount ?? 2;
      const candidates = rezzableInstalled(state, { less: discount });
      if (!anyUnrezzedInstalled(state)) {
        log(state, `Surat City Grid — no unrezzed card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options: [
          ...candidates.map((cardId) => ({
            id: `surat:${cardId}`,
            label: `${rezOptionLabel(state, cardId, { less: discount })} (−${discount})`,
            effect: rezEffect(cardId, { less: discount }),
          })),
          {
            id: "surat:decline",
            label: "Decline",
            effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
          },
        ],
      });
      return { ok: true };
    }

    case "rez_sensor_net_bioroid_ignoring_costs_derez_turn_end": {
      const candidates = rezzableInstalled(
        state,
        { costMode: "ignore_all" },
        {
          filter: (id) => (state.cards[id]?.subtypes ?? []).includes("bioroid"),
        },
      );
      // The choice opens whenever an installed card is unrezzed, with
      // "Rez nothing" only when no bioroid can be rezzed, and its options
      // hidden: whether it opens, or how many options it has, would tell
      // the Runner how many facedown cards are bioroids (CR 10.2.2a).
      if (!anyUnrezzedInstalled(state)) {
        log(state, `Sensor Net Activation — no unrezzed card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        optionCountHidden: true,
        options:
          candidates.length > 0
            ? candidates.map((id) => ({
                id: `sensor-net:${id}`,
                label: `Rez ${state.cards[id]!.title} ignoring all costs`,
                effect: fx.do({
                  kind: "rez_sensor_net_bioroid_resolve",
                  cardId: id,
                }),
              }))
            : [
                {
                  id: "sensor-net:none",
                  label: "Rez nothing: no bioroid can be rezzed",
                  effect: fx.gainCredits("corp", 0),
                },
              ],
      });
      return { ok: true };
    }

    case "rez_sensor_net_bioroid_resolve": {
      const cardId = action.cardId;
      const card = cardId ? state.cards[cardId] : undefined;
      if (!card || card.rezzed) {
        log(state, `Sensor Net Activation — invalid bioroid.`);
        return { ok: true };
      }
      // "Rez a bioroid, ignoring all costs" (CR 1.16.5c). "When the turn
      // ends, derez that bioroid."
      const rezzed = rezCard(state, cardId, { costMode: "ignore_all" });
      if (!rezzed.ok) {
        log(state, `Sensor Net Activation — ${rezzed.error}`);
        return { ok: true };
      }
      if (!state.turn.sensorNetPendingDerezIds) {
        state.turn.sensorNetPendingDerezIds = [];
      }
      state.turn.sensorNetPendingDerezIds.push(cardId);
      log(
        state,
        `Sensor Net Activation — ${card.title} is derezzed when the turn ends.`,
      );
      return { ok: true };
    }
    case "rez_emp_device_limit_ice_this_run": {
      // "The Corp cannot rez more than 1 piece of ice for the remainder of
      // this run": ice rezzed before EMP Device was used do not count. A
      // second use keeps the count the first one started, so it lifts
      // nothing (CR 1.2.2).
      if (state.run && state.run.bfMaxIceRezThisRun === undefined) {
        state.run.bfMaxIceRezThisRun = 1;
        state.run.bfIceRezzedThisRun = 0;
      }
      log(
        state,
        `${source?.title ?? "EMP Device"} — Corp cannot rez more than 1 ice this run.`,
      );
      return { ok: true };
    }

    case "derez_rezzed_this_turn": {
      const rezzedThisTurn = state.turn.rezzedThisTurnIds ?? [];
      const candidates = installedIce(state).filter((id) => {
        const ice = state.cards[id];
        return ice?.rezzed && rezzedThisTurn.includes(id);
      });
      if (candidates.length === 0) {
        log(state, `Rubicon Switch — no ice rezzed this turn.`);
        return { ok: true };
      }
      const options: { id: string; label: string; effect: Effect }[] = [];
      for (const id of candidates) {
        const x = icePrintedRezCost(state, id);
        if (!canSpendCredits(state, "runner", x, creditUseOf(state, sourceId)))
          continue;
        options.push({
          id: `derez:${id}`,
          label: `Pay ${x}¢: Derez ${state.cards[id]!.title}`,
          effect: fx.seq(
            fx.do({ kind: "runner_pay_credits", amount: x }),
            fx.do({ kind: "derez_card", cardId: id }),
          ),
        });
      }
      if (options.length === 0) {
        log(
          state,
          `Rubicon Switch — cannot pay printed rez cost of any candidate.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, { sourceId, chooser: "runner", options });
      return { ok: true };
    }
    case "corp_rez": {
      // Cyber Threat: "The Corp may rez 1 piece of ice protecting that
      // server. If they do not, run that server. The Corp cannot rez ice
      // during that run." The rez procedure (CR 8.1.2b); the Corp's pick
      // was its agreement to any additional cost (CR 1.16.4c).
      const iceId = action.iceId;
      const serverId = Object.entries(state.servers).find(([, sv]) =>
        sv.ice.includes(iceId),
      )?.[0] as ServerId | undefined;
      const run: Effect = serverId
        ? fx.do({
            kind: "run_server",
            serverId,
            forbidCorpRezIceDuringRun: true,
          })
        : fx.gainCredits("corp", 0);
      const rezzed = rezCard(state, iceId, { sourceId });
      if (rezzed.ok) return { ok: true };
      log(state, `Cyber Threat — ${rezzed.error}`);
      return evalEffect(ctx, run);
    }
    case "social_engineering": {
      const unrezzed: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (!state.cards[id]?.rezzed) unrezzed.push(id);
        }
      }
      if (unrezzed.length === 0) {
        log(state, `Social Engineering — no unrezzed ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: unrezzed.map((id) => ({
          id: `soc:${id}`,
          label: `Choose ${openCardName(state, id, "runner")}`,
          effect: fx.do({ kind: "social_engineering_mark", iceId: id }),
        })),
      });
      return { ok: true };
    }
    case "social_engineering_mark": {
      const iceId = (action as { iceId: string }).iceId;
      state.turn.socialEngineeringMarkedIce = iceId;
      log(state, `Social Engineering — marked ${state.cards[iceId]!.title}.`);
      return { ok: true };
    }
    default:
      return null;
  }
}

export function applyRezKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "resolve_worlds_plaza": {
      const cardId = action.cardId;
      const discount = action.discount;
      if (!state.corp.hand.includes(cardId)) return { ok: true };
      const card = state.cards[cardId]!;
      if (card.type !== "asset") return { ok: true };
      const max = source.maxHostedCards ?? 3;
      if ((source.hostedCardIds?.length ?? 0) >= max) return { ok: true };
      // "Install an asset from HQ on Worlds Plaza and rez it, lowering its
      // rez cost by 2, if able": the install is the Corp install procedure,
      // onto Worlds Plaza by its own ability (CR 8.5.1a, 1.13.6b); then the
      // rez procedure, when the Corp can rez it (CR 8.5.15). A card it
      // cannot rez stays installed, unrezzed, and is revealed (CR 8.5.13d).
      const installed = installCorpCard(
        state,
        cardId,
        { kind: "host_card", hostId: sourceId },
        {
          byAbility: true,
          source: "hq",
          byHostAbility: true,
          rezAfter: "pay",
          rezLess: discount,
          // "If able": an additional cost it can pay is paid
          // (CR 8.5.13d.ex2).
          rezNoDecline: true,
        },
      );
      if (!installed.ok) {
        log(state, `Worlds Plaza — ${installed.error} Nothing is installed.`);
      }
      return { ok: true };
    }

    case "corp_derez_a_card": {
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.ice, ...server.root]) {
          const c = state.cards[id];
          if (c?.rezzed) targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(state, `Muertos — no rezzed Corp card to derez.`);
        return { ok: true };
      }
      if (targets.length === 1) {
        const id = targets[0]!;
        derezCard(state, id, {
          by: "corp",
          logLine: `Muertos — Corp derezzes ${state.cards[id]!.title}.`,
        });
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `muertos-derez:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "derez_card" as const,
              cardId: id,
              by: "corp" as const,
            },
          },
        })),
        logLine: `Muertos — Corp must choose a card to derez.`,
      });
      return { ok: true };
    }

    case "may_corp_rez_ignoring_cost": {
      // "The Corp may rez a card, ignoring the rez cost": additional costs
      // still apply (CR 1.16.5a).
      const targets = rezzableInstalled(state, { costMode: "ignore" });
      if (!anyUnrezzedInstalled(state)) {
        log(state, `Muertos — no unrezzed Corp card.`);
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> =
        targets.map((id) => ({
          id: `muertos-rez:${id}`,
          label: rezOptionLabel(state, id, { costMode: "ignore" }),
          effect: rezEffect(id, { costMode: "ignore" }),
        }));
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
        optionCountHidden: true,
        options,
        logLine: `Muertos — Corp may rez a card, ignoring rez cost.`,
      });
      return { ok: true };
    }

    case "derez_per_advancement_on_self": {
      const n = advancementCountersOnSource(state, sourceId);
      if (n <= 0) {
        log(state, `${source.title} — no advancements; nothing to derez.`);
        return { ok: true };
      }
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.ice, ...server.root]) {
          const c = state.cards[id];
          if (c?.rezzed && id !== sourceId) targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(state, `${source.title} — no rezzed cards to derez.`);
        return { ok: true };
      }
      const max = Math.min(n, targets.length);
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          ...targets.map((id) => ({
            id: `tg-derez:${id}`,
            label: `Derez ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "derez_n_from_list" as const,
                cardIds: [id],
                remaining: max - 1,
              },
            },
          })),
        ],
        logLine: `${source.title} — derez up to ${max} card(s).`,
      });
      return { ok: true };
    }

    case "derez_n_from_list": {
      for (const id of action.cardIds) {
        const c = state.cards[id];
        if (c?.rezzed) derezCard(state, id, { by: source?.side ?? "corp" });
      }
      const remaining = action.remaining ?? 0;
      if (remaining <= 0) return { ok: true };
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of [...server.ice, ...server.root]) {
          const c = state.cards[id];
          if (c?.rezzed && id !== sourceId && !action.cardIds.includes(id)) {
            targets.push(id);
          }
        }
      }
      if (targets.length === 0) return { ok: true };
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `tg-derez:${id}`,
          label: `Derez ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "derez_n_from_list" as const,
              cardIds: [...action.cardIds, id],
              remaining: remaining - 1,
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
