/**
 * Preventing damage and other imminent instructions (CR 9.9.3–9.9.7).
 *
 * Two things live here, so that no card keeps its own copy of them:
 *
 * - `damageInterruptRefusal`, the one check of whether a damage interrupt is
 *   relevant to the damage now imminent (CR 9.9.3). The window opener, the
 *   legal-action list, the legality query and the paid ability all ask it.
 * - `preventDamage` and `preventInstruction`, the one prevent helper every
 *   `prevent_*` kind calls (CR 9.9.5, 9.9.7). Each records what it
 *   prevented as an event.
 */
import type { Effect } from "../../effects/ir/effect.js";
import { CR } from "../../timing/labels.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { recordEvent } from "../events.js";
import { preventPendingInstalledTrash } from "../hostingAndTrash/trashPrevent.js";
import { preventPendingTags } from "../keywordsAndCredits/tags.js";
import { log } from "../setupAndEnd/createGame.js";
import type { PaidAbility } from "../types/abilities.js";
import type { PreventedInstruction } from "../types/events.js";
import type { GameState } from "../types/game.js";
import type { PendingDamage } from "../types/pendingChoices.js";
import type { RuleCite } from "../types/restrictions.js";
import type { DamageType } from "../types/shared.js";
import { preventPendingExpose } from "../visibility/expose.js";

/** Core damage and its older "brain damage" alias are one type (CR 10.4.2c). */
export function damageKind(type: DamageType): "net" | "meat" | "core" {
  return type === "brain" ? "core" : type;
}

/**
 * "The first time each turn you would suffer <type> damage" (CR 9.9.5a),
 * read from the ability id until paired cut B writes
 * `onlyFirstDamageWouldThisTurn` and `mandatoryInterrupt` into the card data.
 * Muresh Bodysuit prints no "may", so its interrupt is mandatory
 * (CR 9.6.9b); Net Shield's "you may pay" is optional.
 */
const FIRST_DAMAGE_WOULD_INTERRUPTS: Record<
  string,
  { type: DamageType; mandatory?: true }
> = {
  "net-shield-prevent": { type: "net" },
  "muresh-bodysuit-prevent": { type: "meat", mandatory: true },
};

/** The damage type an ability's "first time each turn you would suffer" names. */
function firstDamageWouldType(
  ability: Pick<PaidAbility, "id" | "onlyFirstDamageWouldThisTurn">,
): DamageType | undefined {
  return (
    ability.onlyFirstDamageWouldThisTurn ??
    FIRST_DAMAGE_WOULD_INTERRUPTS[ability.id]?.type
  );
}

/** A mandatory conditional interrupt (CR 9.6.9b): Muresh Bodysuit. */
function isMandatoryInterrupt(
  ability: Pick<PaidAbility, "id" | "mandatoryInterrupt">,
): boolean {
  return (
    ability.mandatoryInterrupt ??
    FIRST_DAMAGE_WOULD_INTERRUPTS[ability.id]?.mandatory === true
  );
}

/**
 * A conditional interrupt, whose trigger condition is met as the window
 * opens: it is pending only if its card was active then (CR 9.2.9a,
 * 9.9.4c). "The first time each turn you would" is such a condition.
 */
function isConditionalDamageInterrupt(ability: PaidAbility): boolean {
  return (
    firstDamageWouldType(ability) !== undefined ||
    Boolean(ability.onlyFirstTagsOrNetDamageThisTurn)
  );
}

/** The single `do` kind an ability's effect runs, if it is one. */
function soleKind(effect: Effect): string | undefined {
  return effect.op === "do" ? effect.action.kind : undefined;
}

/** "Damage from a card you are accessing" (Recon Drone; CR 1.2.1). */
function preventsOnlyDamageFromAccessedCard(ability: PaidAbility): boolean {
  return soleKind(ability.effect) === "prevent_x_damage";
}

/** "Prevent all but N": relevant only above N net damage (CR 9.9.7c). */
function allButNLeave(effect: Effect): number | null {
  if (
    effect.op === "do" &&
    effect.action.kind === "prevent_all_but_n_pending_damage"
  ) {
    return effect.action.leave ?? 1;
  }
  if (effect.op === "seq") {
    for (const child of effect.effects) {
      const leave = allButNLeave(child);
      if (leave !== null) return leave;
    }
  }
  return null;
}

/**
 * Bio-Modeled Network is relevant only when imminent net damage is greater
 * than the amount the ability would leave (CR 9.9.7c).
 */
function allButNDamageRelevant(
  pending: PendingDamage | null,
  ability: PaidAbility,
): boolean {
  const leave = allButNLeave(ability.effect);
  if (leave === null) return true;
  if (!pending || pending.type !== "net") return false;
  return pending.remaining > leave;
}

/**
 * Tori Hanzō: the first time net damage would be dealt this run, while it
 * is installed in the attacked server (CR 9.9.5a).
 */
function firstNetDamageWouldThisRun(state: GameState, cardId: string): boolean {
  const run = state.run;
  if (!run || run.netDamageWould !== 1) return false;
  return state.servers[run.attackedServerId]?.root.includes(cardId) ?? false;
}

export interface Refusal {
  reason: string;
  cites: RuleCite[];
}

/**
 * Why `cardId`'s damage interrupt `ability` is not relevant to `pending`, or
 * null when it is (CR 9.9.3). Costs are checked by the caller. `pending` is
 * the damage now imminent, or the damage about to become imminent when the
 * window is deciding whether to open.
 */
export function damageInterruptRefusal(
  state: GameState,
  pending: PendingDamage | null,
  cardId: string,
  ability: PaidAbility,
): Refusal | null {
  const card = state.cards[cardId];
  if (!pending || !card) {
    return { reason: "No damage is imminent.", cites: [CR.preventDamage] };
  }
  if (!ability.windows.includes("damage_interrupt")) {
    return {
      reason: "That ability is not a damage interrupt.",
      cites: [CR.preventRelevant],
    };
  }
  const textRestricted =
    (ability.onlyDuringOwnTurn && state.activeSide !== card.side) ||
    (ability.requireDuringRun && !state.run) ||
    (ability.forbidDuringRun && state.run) ||
    (ability.onlyDuringHqRun && state.run?.attackedServerId !== "hq") ||
    (ability.onlyDuringArchivesRun &&
      state.run?.attackedServerId !== "archives");
  if (textRestricted) {
    return {
      reason: "That ability cannot be used now.",
      cites: [CR.paidAbilityTextRestriction],
    };
  }
  if (
    ability.requirePendingDamageTypes &&
    !ability.requirePendingDamageTypes.includes(pending.type)
  ) {
    return {
      reason: `That ability does not prevent ${pending.type} damage.`,
      cites: [CR.preventRelevant],
    };
  }
  if (
    ability.onlyFirstNetDamageWouldThisRun &&
    !firstNetDamageWouldThisRun(state, cardId)
  ) {
    return {
      reason: "Not the first time net damage would be done this run.",
      cites: [CR.ordinalWould],
    };
  }
  const firstType = firstDamageWouldType(ability);
  if (
    firstType !== undefined &&
    pending.firstOfTypeThisTurn !== damageKind(firstType)
  ) {
    return {
      reason: `Not the first time this turn the Runner would suffer ${damageKind(firstType)} damage.`,
      cites: [CR.ordinalWould],
    };
  }
  if (
    ability.onlyFirstTagsOrNetDamageThisTurn &&
    !pending.firstTagsOrNetThisTurn
  ) {
    return {
      reason:
        "Not the first time this turn the Runner would take tags or suffer net damage.",
      cites: [CR.ordinalWould],
    };
  }
  if (
    isConditionalDamageInterrupt(ability) &&
    card.side === "runner" &&
    pending.activeAtOpen &&
    !pending.activeAtOpen.includes(cardId)
  ) {
    return {
      reason: `${card.title} was not active when the interrupt window opened, so its ability is not pending.`,
      cites: [CR.conditionalInterruptStillRelevant],
    };
  }
  if (!allButNDamageRelevant(pending, ability)) {
    return {
      reason:
        "Prevent all but 1 is relevant only when net damage is 2 or more.",
      cites: [CR.preventAllButOne],
    };
  }
  if (
    preventsOnlyDamageFromAccessedCard(ability) &&
    (!state.run?.accessingCardId ||
      state.run.accessingCardId !== pending.sourceId)
  ) {
    return {
      reason: "That ability prevents only damage from a card being accessed.",
      cites: [CR.preventRelevant],
    };
  }
  if (
    (card.side === "corp" || ability.oncePerPendingDamageInstance) &&
    pending.interruptUsedSourceIds?.includes(cardId)
  ) {
    return {
      reason: "Interrupt already used for this damage instance.",
      cites: [CR.preventDamage],
    };
  }
  return null;
}

/** The cards whose damage interrupts may answer damage, by who pays. */
export function damageInterruptCarriers(
  state: GameState,
): Array<{ id: string; payer: "runner" | "corp" }> {
  const out: Array<{ id: string; payer: "runner" | "corp" }> = [];
  for (const id of state.runner.installed) out.push({ id, payer: "runner" });
  // Corp rezzed assets, upgrades and ice, the identity (Prāna Condenser)
  // and scored agendas.
  for (const id of [state.corp.identityId, ...state.corp.scoreArea]) {
    out.push({ id, payer: "corp" });
  }
  for (const server of Object.values(state.servers)) {
    for (const id of [...server.root, ...server.ice]) {
      if (state.cards[id]?.rezzed) out.push({ id, payer: "corp" });
    }
  }
  return out.filter(({ id }) => !abilitiesSuppressed(state, id));
}

/**
 * The mandatory damage interrupts still pending and relevant (Muresh
 * Bodysuit), as `cardId:abilityId`. While there is one, its controller
 * cannot pass the window by accepting the damage (CR 9.2.9f, 9.6.9b).
 * An ability already used this turn is no longer pending (CR 9.3.6g).
 */
export function pendingMandatoryDamageInterrupts(state: GameState): string[] {
  const pending = state.pendingDamage;
  if (!pending) return [];
  const out: string[] = [];
  for (const { id } of damageInterruptCarriers(state)) {
    for (const ab of state.cards[id]?.paidAbilities ?? []) {
      if (!isMandatoryInterrupt(ab)) continue;
      if (state.turn.usedAbilities.includes(`${id}:${ab.id}`)) continue;
      if (damageInterruptRefusal(state, pending, id, ab)) continue;
      out.push(`${id}:${ab.id}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The prevent helper
// ---------------------------------------------------------------------------

function syncExpectedDamage(pending: PendingDamage): void {
  pending.expectedEffects = {
    ...(pending.expectedEffects ?? {}),
    damage: { type: pending.type, amount: pending.remaining },
  };
}

/**
 * Prevent `amount` points of the imminent damage, or all of it (CR 9.9.5,
 * 9.9.7b). Preventing all removes the damage from the expected effects;
 * preventing points lowers the amount, which may go to 0 or below while
 * the instruction stays imminent (CR 9.9.7a). Returns how many points were
 * prevented. `by` is the card whose ability prevents it.
 */
export function preventDamage(
  state: GameState,
  amount: number | "all",
  by: string | null,
): number {
  const pending = state.pendingDamage;
  if (!pending) return 0;
  const title = by ? (state.cards[by]?.title ?? by) : "Prevention";
  if (amount === "all") {
    const prevented = Math.max(0, pending.remaining);
    state.pendingDamage = null;
    recordEvent(state, {
      kind: "prevent_damage",
      damage: pending.type,
      amount: prevented,
      all: true,
      by,
    });
    log(
      state,
      `${title} — damage is no longer an expected effect (CR ${CR.preventAllDamage.number}).`,
    );
    return prevented;
  }
  if (amount <= 0) return 0;
  pending.remaining -= amount;
  syncExpectedDamage(pending);
  recordEvent(state, {
    kind: "prevent_damage",
    damage: pending.type,
    amount,
    all: false,
    by,
  });
  log(
    state,
    pending.remaining <= 0
      ? `Expected ${pending.type} damage is ${pending.remaining}. The instruction is still imminent (CR ${CR.negativeDamageValue.number}).`
      : `Prevent ${amount} ${pending.type} damage → ${pending.remaining} remaining (CR ${CR.preventDamage.number}).`,
  );
  return amount;
}

/**
 * "Prevent all but N" (Bio-Modeled Network): the imminent net damage is set
 * to N when it is more than N (CR 9.9.7c). Returns how many were prevented.
 */
export function preventDamageAllButN(
  state: GameState,
  leave: number,
  by: string | null,
): number {
  const pending = state.pendingDamage;
  if (!pending || pending.type !== "net" || pending.remaining <= leave) {
    log(
      state,
      `Prevent all but ${leave} is relevant only when net damage is ${leave + 1} or more (CR ${CR.preventAllButOne.number}).`,
    );
    return 0;
  }
  const prevented = preventDamage(state, pending.remaining - leave, by);
  log(
    state,
    `Expected ${pending.type} damage is set to ${leave} (CR ${CR.preventAllButOne.number}).`,
  );
  return prevented;
}

/**
 * Damage prevented in full as it becomes imminent, by a continuous
 * prevention (Paparazzi, Chrome Parlor, Leverage, The Noble Path): it never
 * reaches the interrupt window (CR 9.9.7b).
 */
export function preventDamageAsImminent(
  state: GameState,
  type: DamageType,
  amount: number,
  by: string | null,
  why: string,
  detail = "",
): void {
  recordEvent(state, {
    kind: "prevent_damage",
    damage: type,
    amount,
    all: true,
    by,
  });
  log(
    state,
    `${why} — prevent all ${amount} ${type} damage${detail ? ` ${detail}` : ""}. Damage is no longer an expected effect (CR ${CR.preventAllDamage.number}).`,
  );
}

/**
 * Prevent another imminent instruction (CR 9.9.5): tags (`amount` of them,
 * or all), an installed card's trash, an expose, a subroutine being broken,
 * a Corp card's ability ending the run, or the encountered ice's "when
 * encountered" ability. Returns whether anything was prevented.
 */
export function preventInstruction(
  state: GameState,
  instruction: PreventedInstruction,
  by: string | null,
  amount: number | "all" = "all",
): boolean {
  let prevented = 0;
  switch (instruction) {
    case "tags": {
      const pending = state.pendingTags;
      if (!pending) break;
      const before = pending.remaining;
      preventPendingTags(state, amount === "all" ? before : amount);
      prevented = before - (state.pendingTags?.remaining ?? 0);
      break;
    }
    case "trash":
      if (!state.pendingTrashPrevent) break;
      preventPendingInstalledTrash(state);
      prevented = 1;
      break;
    case "expose":
      if (!state.pendingExpose || amount === 0) break;
      preventPendingExpose(state, 1);
      prevented = 1;
      break;
    case "break_subroutine":
      if (!state.pendingSubroutineBreak) break;
      state.pendingSubroutineBreak.prevented = true;
      prevented = 1;
      break;
    case "end_run":
      if (!state.pendingEndTheRun?.fromCorpCardAbility) break;
      state.pendingEndTheRun = null;
      prevented = 1;
      break;
    case "when_encountered": {
      const enc = state.run?.encounter;
      if (!enc) break;
      enc.onEncounterPrevented = true;
      enc.onEncounterPending = false;
      prevented = 1;
      break;
    }
  }
  const title = by ? (state.cards[by]?.title ?? by) : "Prevention";
  if (prevented <= 0) {
    log(state, `${title} — nothing to prevent.`);
    return false;
  }
  recordEvent(state, {
    kind: "prevent_instruction",
    instruction,
    amount: prevented,
    by,
  });
  log(
    state,
    `${title} — prevent ${instruction.replace(/_/g, " ")} (CR ${CR.preventDamage.number}).`,
  );
  return true;
}
