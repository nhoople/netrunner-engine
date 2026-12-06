/**
 * The rez actions: rezzing ice in the approach paid ability window and
 * assets and upgrades in a window marked (R) (CR 8.1.2a). The cost quote
 * and what happens once the card is rezzed are the shared rez step
 * (`state/rez/rez.ts`).
 */
import { moveForfeitedAgendaOutOfGame } from "../state/turnAndActions/scoring.js";
import { iceAtRunnerPosition } from "../state/uninstallAndPosition/runPosition.js";
import { log } from "../state/setupAndEnd/createGame.js";
import { getCardDef } from "../cards/load.js";
import { corpMayRez, currentWindow } from "../cards/stubs.js";
import { withCostCheckpoint } from "../legality/checkpoints.js";
import { ensurePriorityWindow } from "../legality/priority.js";
import { evalEffect } from "../effects/eval.js";
import { fireOnForfeit } from "../state/triggers/cardLifecycleHooks.js";
import { abilitiesSuppressed } from "../state/continuous/abilities.js";
import type { ApplyResult } from "../state/types/actions.js";
import type { GameState } from "../state/types/game.js";
import type { RuleCite } from "../state/types/restrictions.js";
import { CR } from "../timing/labels.js";
import { openPendingChoose } from "../state/triggers/pendingChoice.js";
import { random } from "../state/rng.js";
import { trashCard } from "../state/hostingAndTrash/trash.js";
import { withCorpCardsInstalledOnThem } from "../state/hostingAndTrash/host.js";
import {
  bioroidRezDiscount,
  finishRez,
  forfeitableAgendas,
  payRezCost,
  quoteRezCost,
  rezCreditsFromPool,
  rezForfeitPays,
  rezRefusal,
  type RezPayment,
} from "../state/rez/rez.js";

function fail(error: string, cites: RuleCite[]): ApplyResult {
  return { ok: false, error, cites };
}

function ok(state: GameState): ApplyResult {
  return { ok: true, state };
}

/** Hacktivist Meeting-class: current forces random HQ trash to rez non-ice. */
export function hacktivistMeetingRequiresHqTrash(state: GameState): boolean {
  return Object.values(state.cards).some(
    (c) =>
      c?.rezNonIceAdditionalCostRandomTrashHq &&
      c.lingerAsCurrent &&
      !abilitiesSuppressed(state, c.id),
  );
}

export function approachedIceId(state: GameState): string | null {
  return iceAtRunnerPosition(state);
}

function forfeitSpecificAgenda(state: GameState, id: string): void {
  if (!state.corp.scoreArea.includes(id)) return;
  const card = state.cards[id];
  if (!card || card.cannotForfeit) return;
  state.corp.scoreArea = state.corp.scoreArea.filter((x) => x !== id);
  state.lastForfeitedAgendaPoints = card.agendaPoints ?? 0;
  state.lastForfeitedAdvancementRequirement =
    card.advancementRequirement ??
    (card.defId ? getCardDef(card.defId)?.advancementRequirement : undefined) ??
    0;
  fireOnForfeit(state, id);
  // Jemison Astronautics identity
  const jemisonId = state.corp.identityId;
  const jemison = state.cards[jemisonId];
  if (jemison?.jemisonOnForfeitPlaceAdvancementsEqualAgendaPointsPlus1) {
    const jr = evalEffect(
      { state, sourceId: jemisonId },
      {
        op: "do",
        action: {
          kind: "place_advancements_on_forfeit",
          agendaPoints: state.lastForfeitedAgendaPoints,
        },
      },
    );
    if (!jr.ok) {
      log(state, `Jemison forfeit trigger failed: ${jr.error}`);
    }
  }
  moveForfeitedAgendaOutOfGame(state, id);
  log(
    state,
    `Forfeit ${card.title}: it is removed from the game (CR ${CR.forfeit.number}).`,
  );
}

export { forfeitSpecificAgenda };

/** Rezzed ice another card's rez cost may derez (Bloop). */
export function derezCostTargets(state: GameState, cardId: string): string[] {
  const subtype = state.cards[cardId]?.rezAdditionalCostDerezSubtype;
  if (!subtype) return [];
  const targets: string[] = [];
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      if (id === cardId) continue;
      const c = state.cards[id];
      if (c?.rezzed && (c.subtypes ?? []).includes(subtype)) targets.push(id);
    }
  }
  return targets;
}

function forfeitAgenda(state: GameState): void {
  const pool = state.corp.scoreArea.filter(
    (x) => !state.cards[x]?.cannotForfeit,
  );
  // The Corp's pick for this cost comes with the action (CR 1.16.1).
  const id = (state.costCardIds ?? []).find((x) => pool.includes(x)) ?? pool[0];
  if (!id) return;
  forfeitSpecificAgenda(state, id);
}

function iceServerId(state: GameState, iceId: string): string | null {
  for (const [sid, server] of Object.entries(state.servers)) {
    if (server.ice.includes(iceId)) return sid;
  }
  return null;
}

/**
 * Rime-class ice: "During runs against this server, you can rez this ice any
 * time you could rez non-ice cards" (CR 1.2.1, 8.1.2b). The rez window gate
 * and `rezIce` both read this.
 */
export function rezzesAsNonIce(state: GameState, cardId: string): boolean {
  const card = state.cards[cardId];
  return (
    Boolean(card?.rezAsNonIceDuringRunsOnServer) &&
    !abilitiesSuppressed(state, cardId) &&
    Boolean(state.run) &&
    iceServerId(state, cardId) === state.run!.attackedServerId
  );
}

export function rezIce(state: GameState, cardId: string): ApplyResult {
  const card = state.cards[cardId];
  if (!card || card.type !== "ice") {
    return fail("Not ice.", [CR.rezProcedure]);
  }
  // Only an unrezzed card can be rezzed, in any window (CR 8.1.2).
  if (card.rezzed) {
    return fail("Ice is already rezzed.", [CR.rezUnrezzed, CR.rezProcedure]);
  }
  const asNonIce = rezzesAsNonIce(state, cardId);
  if (asNonIce) {
    if (!corpMayRez(state.timingKey)) {
      return fail(
        "This ice may be rezzed as a non-ice card only in a window where the Corp may rez.",
        [CR.rezInPaw, CR.rezProcedure],
      );
    }
  } else if (state.timingKey !== "run.approachPaw") {
    return fail("Ice can only be rezzed during the approach PAW.", [
      CR.rezInPaw,
      CR.rezIceRestriction,
    ]);
  }
  ensurePriorityWindow(state);
  if (!asNonIce) {
    const approached = approachedIceId(state);
    if (approached !== cardId) {
      return fail("Only the approached ice may be rezzed here.", [
        CR.rezIceRestriction,
      ]);
    }
  }
  // What forbids any rez of this card (CR 1.2.2, 8.1.2).
  const refused = rezRefusal(state, cardId);
  if (refused) return refused;
  // The rez cost with its modifiers (CR 8.1.2d, 1.16.2a).
  const { cost, increase, discount } = quoteRezCost(state, cardId, {
    byAction: true,
  });
  // Biawak and Tithonium: the Corp may forfeit an agenda to pay part or all
  // of the rez cost (CR 1.16.2e). It chooses first, then the action resumes.
  const forfeitPays = rezForfeitPays(state, cardId);
  const agendas = forfeitableAgendas(state);
  const resumed = state.pendingRezCardId === cardId;
  if (resumed && !card.rezAdditionalCost) state.pendingRezCardId = null;
  let payment: RezPayment = "credits";
  if (state.turn.rezIceForfeitDiscountCardId === cardId) {
    state.turn.rezIceForfeitDiscountCardId = null;
    // The Corp's pick for this cost comes with the action (CR 1.16.1).
    const forfeit =
      (state.costCardIds ?? []).find((x) => agendas.includes(x)) ?? agendas[0];
    if (forfeit && forfeitPays !== null) payment = { forfeit };
  } else if (forfeitPays !== null && agendas.length > 0 && !resumed) {
    const full = rezCreditsFromPool(state, cardId, cost);
    const withForfeit = rezCreditsFromPool(state, cardId, cost, {
      forfeit: agendas[0]!,
    });
    const canPayFull = state.corp.credits >= full;
    if (!canPayFull && state.corp.credits < withForfeit) {
      return fail("Insufficient credits to rez.", [
        CR.inherentRezCost,
        CR.rezProcedure,
      ]);
    }
    state.pendingRezCardId = cardId;
    openPendingChoose(state, {
      sourceId: cardId,
      chooser: "corp",
      options: [
        ...(canPayFull
          ? [
              {
                id: "rez-full",
                label: `Rez paying ${full}¢`,
                effect: {
                  op: "do" as const,
                  action: {
                    kind: "set_rez_ice_forfeit_discount" as const,
                    cardId,
                    forfeit: false,
                  },
                },
              },
            ]
          : []),
        {
          id: "rez-forfeit-discount",
          label:
            withForfeit > 0
              ? `Forfeit 1 agenda and rez paying ${withForfeit}¢`
              : `Forfeit 1 agenda to rez`,
          effect: {
            op: "do" as const,
            action: {
              kind: "set_rez_ice_forfeit_discount" as const,
              cardId,
              forfeit: true,
            },
          },
        },
      ],
      logLine: `${card.title} — may forfeit an agenda to pay its rez cost (CR ${CR.alternatePayment.number}).`,
    });
    return ok(state);
  }
  if (state.corp.credits < rezCreditsFromPool(state, cardId, cost, payment)) {
    return fail("Insufficient credits to rez.", [
      CR.inherentRezCost,
      CR.rezProcedure,
    ]);
  }
  if (card.rezAdditionalCostForfeitAgenda) {
    if (!state.corp.scoreArea.some((id) => !state.cards[id]?.cannotForfeit)) {
      return fail("Rez requires forfeiting 1 agenda.", [CR.rezProcedure]);
    }
  }
  let derezTarget: string | null = null;
  if (card.rezAdditionalCostDerezSubtype) {
    const subtype = card.rezAdditionalCostDerezSubtype;
    const targets = derezCostTargets(state, cardId);
    if (targets.length === 0) {
      return fail(`Rez requires derezzing another rezzed ${subtype} ice.`, [
        CR.rezProcedure,
      ]);
    }
    // The Corp's pick comes with the action (CR 1.16.1).
    derezTarget =
      (state.costCardIds ?? []).find((id) => targets.includes(id)) ??
      targets[0]!;
  }
  // Valentão-class: additional rez cost Effect (may open a choice).
  if (card.rezAdditionalCost) {
    if (state.pendingRezCardId === cardId) {
      state.pendingRezCardId = null;
    } else {
      state.pendingRezCardId = cardId;
      const r = evalEffect({ state, sourceId: cardId }, card.rezAdditionalCost);
      if (!r.ok) {
        state.pendingRezCardId = null;
        return fail(r.error, r.cites);
      }
      if (state.pendingChoice) {
        // Drop remove-tag when Runner has no tags (must take bad publicity).
        if (state.runner.tags <= 0) {
          state.pendingChoice.options = state.pendingChoice.options.filter(
            (o) => o.id !== "remove-tag",
          );
        }
        if (state.pendingChoice.options.length === 1) {
          const only = state.pendingChoice.options[0]!;
          state.pendingChoice = null;
          const paid = evalEffect({ state, sourceId: cardId }, only.effect);
          if (!paid.ok) {
            state.pendingRezCardId = null;
            return fail(paid.error, paid.cites);
          }
          state.pendingRezCardId = null;
        } else if (state.pendingChoice.options.length === 0) {
          state.pendingRezCardId = null;
          state.pendingChoice = null;
          return fail("No legal additional rez cost.", [CR.rezProcedure]);
        } else {
          return ok(state);
        }
      } else {
        state.pendingRezCardId = null;
      }
    }
  }
  let payCost = 0;
  withCostCheckpoint(state, "rez_ice", () => {
    payCost = payRezCost(state, cardId, cost, payment);
    if (card.rezAdditionalCostForfeitAgenda) {
      forfeitAgenda(state);
    }
    if (derezTarget) {
      const t = state.cards[derezTarget];
      t.rezzed = false;
      t.faceup = false;
      log(
        state,
        `Additional rez cost: derez ${t.title} (${card.rezAdditionalCostDerezSubtype}).`,
      );
    }
  });
  // Haas-Bioroid: Architects of Tomorrow: only a bioroid card is rezzed
  // paying 4 less (CR 1.2.1), so only that rez uses the discount.
  if (bioroidRezDiscount(state, card) > 0) {
    state.turn.pendingBioroidRezDiscount = 0;
  }
  finishRez(state, cardId, {
    by: "action",
    paid: payCost,
    increase,
    discount,
    ...(payment === "credits" ? {} : { forfeited: payment.forfeit }),
  });
  return ok(state);
}

export function rezAsset(state: GameState, cardId: string): ApplyResult {
  const paw = currentWindow(state.timingKey);
  // The target comes before the window (CR 8.1.2, 8.1.2a).
  const card = state.cards[cardId];
  if (!card || (card.type !== "asset" && card.type !== "upgrade")) {
    return fail("Not an asset/upgrade.", [CR.rezProcedure]);
  }
  if (card.rezzed) {
    return fail("Already rezzed.", [CR.rezUnrezzed, CR.rezProcedure]);
  }
  if (!corpMayRez(state.timingKey)) {
    return fail(
      "Rez an asset or upgrade only in a paid ability window marked (R).",
      [CR.rezInPaw, CR.rezProcedure],
    );
  }
  ensurePriorityWindow(state);
  // What forbids any rez of this card (CR 1.2.2, 8.1.2).
  const refused = rezRefusal(state, cardId);
  if (refused) return refused;
  // A card installed onto a root card is in that root (CR 8.5.1a, 1.13.12).
  const inRootOf = (srv: { root: readonly string[] }) =>
    withCorpCardsInstalledOnThem(state, srv.root).includes(cardId);
  if (!Object.values(state.servers).some(inRootOf)) {
    return fail("Card is not installed in a server root.", [CR.rezProcedure]);
  }
  if (paw === "approach_server_paw") {
    const sid = state.run?.attackedServerId;
    if (!sid || !inRootOf(state.servers[sid])) {
      return fail("Only upgrades on the attacked server may be rezzed here.", [
        CR.rezProcedure,
      ]);
    }
  }
  const { cost } = quoteRezCost(state, cardId, { byAction: true });
  if (state.corp.credits < rezCreditsFromPool(state, cardId, cost)) {
    return fail("Insufficient credits to rez.", [
      CR.inherentRezCost,
      CR.rezProcedure,
    ]);
  }
  // Hacktivist Meeting: additional cost to rez non-ice — randomly trash HQ.
  {
    if (hacktivistMeetingRequiresHqTrash(state)) {
      if (state.corp.hand.length === 0) {
        return fail(
          "Hacktivist Meeting — must randomly trash a card from HQ.",
          [CR.rezProcedure],
        );
      }
      const pick =
        state.corp.hand[Math.floor(random(state) * state.corp.hand.length)]!;
      const trashed = state.cards[pick];
      // An additional cost to rez, paid by the Corp; facedown from HQ
      // (CR 1.16.1a, 4.4.6b).
      trashCard(state, pick, { by: "corp", cause: "cost" });
      log(
        state,
        `Hacktivist Meeting — randomly trash ${trashed?.title ?? pick} from HQ.`,
      );
    }
  }
  if (card.rezAdditionalCostForfeitAgenda) {
    if (!state.corp.scoreArea.some((id) => !state.cards[id]?.cannotForfeit)) {
      return fail("Rez requires forfeiting 1 agenda.", [CR.rezProcedure]);
    }
  }
  let paid = 0;
  withCostCheckpoint(state, "rez_asset", () => {
    paid = payRezCost(state, cardId, cost);
    if (card.rezAdditionalCostForfeitAgenda) {
      forfeitAgenda(state);
    }
  });
  finishRez(state, cardId, { by: "action", paid });
  return ok(state);
}
