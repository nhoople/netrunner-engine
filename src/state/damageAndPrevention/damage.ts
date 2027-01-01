import type { Side } from "../types/shared.js";
import {
  interruptPriorityHolder,
  noteActWithInterruptPriority,
  passInterruptPriority,
} from "../turnAndActions/interruptPriority.js";
import { placePowerCounters } from "../counters/powerCounters.js";
import { loseClicks } from "../turnAndActions/clickHooks.js";
import { creditUseOf } from "../keywordsAndCredits/creditSources.js";
import { canSpendCredits } from "../keywordsAndCredits/spendCredits.js";
import { openPendingChoose } from "../triggers/pendingChoice.js";
/** Damage types + prevention hooks (CR 10.4). */

import { log } from "../setupAndEnd/createGame.js";
import {
  beginGripOrStackTrashBatch,
  endGripOrStackTrashBatch,
} from "../hostingAndTrash/trashHooks.js";
import { gripRevealed } from "../cardFlags/cardDeclarations.js";
import type { DamageType } from "../types/shared.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import { recomputeRunnerMaxHandSize } from "../continuous/handSize.js";
import { scoredAgendaMeatDamageIncrease } from "../continuous/breakerMods.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { pickRandomSubset } from "../rng.js";
import { fireRunnerValTrigger } from "../../effects/triggers/firstTimeEachTurnTriggers.js";
import { noteStoredConditionals } from "../triggers/storedConditionalHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import type { StoredConditionalMark } from "../triggers/storedTriggers.js";
import {
  allocateEffectIdentity,
  applyActiveReplacementsAtInterruptOpen,
} from "../triggers/replacements.js";
import { controllerOf, trashCard } from "../hostingAndTrash/trash.js";
import { activeInPlayArea } from "../continuous/active.js";
import { recordEvent } from "../events.js";
import { flatlineRunner } from "../setupAndEnd/gameEnd.js";
import type { PendingDamage } from "../types/pendingChoices.js";
import {
  damageInterruptCarriers,
  damageInterruptRefusal,
  damageKind,
  preventDamage,
  preventDamageAsImminent,
} from "./prevent.js";

function noteAndCheckpointStored(
  state: GameState,
  items: StoredConditionalMark[],
  openedBy: string,
): void {
  noteStoredConditionals(state, items);
  if ((state.turn.storedConditionalPending ?? []).length > 0) {
    checkpointAfterInstruction(state, openedBy);
  }
}

/**
 * A card trashed by damage: the player responsible for the damage trashes
 * it (CR 10.4.2a), the controller of the damage's source.
 */
function trashToHeap(state: GameState, cardId: string, sourceId: string): void {
  trashCard(state, cardId, {
    by: controllerOf(state, sourceId),
    cause: "damage",
  });
}

/** Titanium Ribs-class: Runner chooses which grip cards damage trashes. */
function titaniumRibsChoosesGripTrash(state: GameState): boolean {
  return state.runner.installed.some(
    (id) =>
      !abilitiesSuppressed(state, id) &&
      state.cards[id]?.runnerChoosesDamageTrashFromGrip,
  );
}

/**
 * Chronos Protocol: the Corp selects the first card, or selects none and
 * leaves all of them to chance ("you may"). The rest are random, and all
 * leave together (CR 10.4.3a). The damage then finishes as any other does,
 * so what follows suffering damage is met here too. A `selectedId` that names
 * no card in the grip means no card is selected.
 */
export function resolveChronosFirstNetPick(
  state: GameState,
  selectedId: string,
): void {
  const total = state.turn.uotChronosTrashRemaining ?? 0;
  const owed = state.turn.uotChronosNetAmount ?? total;
  const sourceId = state.turn.uotChronosSourceId ?? state.corp.identityId;
  state.turn.uotChronosTrashRemaining = undefined;
  state.turn.uotChronosNetAmount = undefined;
  state.turn.uotChronosSourceId = undefined;
  if (total <= 0) return;
  // The card may have left the grip since, for another cost to steal the same
  // agenda (Ben Musashi, Daniela Jorge Inácio). The damage is still suffered,
  // from the grip as it now is (CR 10.4.3, 1.16.10b).
  const cardId = state.runner.hand.find((id) => id === selectedId) ?? null;
  const first = cardId === null ? [] : [cardId];
  const rest = state.runner.hand.filter((id) => id !== cardId);
  const random = pickRandomSubset(
    state,
    rest,
    Math.min(total - first.length, rest.length),
  );
  const picks = [...first, ...random];
  log(
    state,
    cardId === null
      ? `Chronos Protocol — the Corp selects no card; ${picks.length} card(s) are chosen at random (CR ${CR.multipleDamageSimultaneous.number}).`
      : `Chronos Protocol — the Corp selects 1 card and ${random.length} more are chosen at random; all are trashed together (CR ${CR.sequentialDamageSelection.number}, ${CR.multipleDamageSimultaneous.number}).`,
  );
  sufferPickedDamage(
    state,
    "net",
    owed,
    sourceId,
    picks,
    state.runner.coreDamage,
  );
}

/** Core damage includes the older "brain damage" alias (CR §10.4.2c). */
export function isCoreDamageType(type: DamageType): boolean {
  return type === "core" || type === "brain";
}

/**
 * True when there is a payable damage interrupt relevant to `pending`
 * (AirbladeX, Plascrete Carapace, Net Shield, Prāna Condenser). Relevance is
 * `damageInterruptRefusal`'s (CR 9.9.3); the cost check is a light one, so
 * this module need not import `costs.ts` (which imports `dealDamage`). With
 * no `pending`, it asks about the damage now imminent, as one of `damageType`
 * if given. With a `side`, only that player's interrupts count.
 *
 * It reads open information only, so that which player is asked tells the
 * other nothing (CR 10.2.2a): a cost paid from the grip (Monolith) is not
 * checked here.
 */
export function hasPayableDamageInterrupt(
  state: GameState,
  pendingOrType?: PendingDamage | DamageType,
  side?: Side,
): boolean {
  const pending: PendingDamage | null =
    typeof pendingOrType === "object"
      ? pendingOrType
      : state.pendingDamage
        ? {
            ...state.pendingDamage,
            ...(pendingOrType ? { type: pendingOrType } : {}),
          }
        : pendingOrType
          ? { type: pendingOrType, remaining: 1, sourceId: "" }
          : null;
  if (!pending) return false;
  for (const { id, payer } of damageInterruptCarriers(state)) {
    if (side && payer !== side) continue;
    const card = state.cards[id];
    if (!card) continue;
    for (const ab of card.paidAbilities ?? []) {
      if (damageInterruptRefusal(state, pending, id, ab)) continue;
      if (state.turn.usedAbilities.includes(`${id}:${ab.id}`)) continue;
      const cost = ab.cost
        ? { ...ab.cost }
        : { clicks: ab.clickCost, credits: ab.creditCost };
      if ((cost.powerCounters ?? 0) > (card.powerCounters ?? 0)) continue;
      const pool = payer === "runner" ? state.runner : state.corp;
      if ((cost.clicks ?? 0) > pool.clicks) continue;
      if (
        !canSpendCredits(
          state,
          payer,
          cost.credits ?? 0,
          creditUseOf(state, id),
        )
      )
        continue;
      return true;
    }
  }
  return false;
}

/** Chrome Parlor: all damage from a cybernetic just installed this turn. */
function chromeParlorPreventsInstallDamage(
  state: GameState,
  sourceId: string,
): string | null {
  const srcCard = state.cards[sourceId];
  if (!srcCard || srcCard.type !== "hardware") return null;
  if (!(srcCard.subtypes ?? []).includes("cybernetic")) return null;
  if (!(state.turn.installedThisTurn ?? []).includes(sourceId)) return null;
  return (
    state.runner.installed.find(
      (id) =>
        state.cards[id]?.preventCyberneticInstallDamage &&
        !abilitiesSuppressed(state, id),
    ) ?? null
  );
}

/**
 * No One Home: "The first time each turn you would take tags or suffer net
 * damage" is met only by the first such instance; a later one this turn is
 * not the first, whatever happened to the first (CR 9.3.2b).
 */
export function firstTagsOrNetDamageThisTurnAllows(
  state: GameState,
  onlyFirst: boolean | undefined,
): boolean {
  return !onlyFirst || (state.turn.tagsOrNetDamageWouldThisTurn ?? 0) === 1;
}

/**
 * Damage of `type` becomes imminent: count it as one more time this turn the
 * Runner "would" suffer it, whatever happens to it next (CR 9.9.5a). Says
 * whether it is the first of its type this turn, and the first tags or net
 * damage (No One Home).
 */
function noteDamageWould(
  state: GameState,
  type: DamageType,
): { firstOfType: boolean; firstTagsOrNet: boolean } {
  const kind = damageKind(type);
  const counts = { ...(state.turn.damageWouldThisTurn ?? {}) };
  counts[kind] = (counts[kind] ?? 0) + 1;
  state.turn.damageWouldThisTurn = counts;
  let firstTagsOrNet = false;
  if (kind === "net") {
    state.turn.tagsOrNetDamageWouldThisTurn =
      (state.turn.tagsOrNetDamageWouldThisTurn ?? 0) + 1;
    firstTagsOrNet = state.turn.tagsOrNetDamageWouldThisTurn === 1;
  }
  return { firstOfType: counts[kind] === 1, firstTagsOrNet };
}

/**
 * Apply damage. If interactive prevention is desired, set pendingDamage and
 * return "pending". Otherwise resolve with random simultaneous grip trash
 * (CR 10.4.2a / 10.4.3).
 *
 * Net/meat/core open a damage interrupt PAW when a payable prevent ability
 * exists (CR 9.9.3a / 9.9.5 / 10.4) — AirbladeX-class and Plascrete-class
 * (`requirePendingDamageTypes`). Explicit `interactive` / Hendrik lose-clicks
 * paths unchanged.
 */
export function dealDamage(
  state: GameState,
  type: DamageType,
  amount: number,
  sourceId: string,
  opts: {
    interactive?: boolean;
    preventByLoseAllClicks?: boolean;
    /** Suppress free prevent_damage; only interrupt paid abilities + accept. */
    interruptPawOnly?: boolean;
    /** Flare-class: skip prevention windows entirely (CR §10.4). */
    cannotPrevent?: boolean;
    /** The Runner suffers this damage, so the Corp did not do it (CR 10.4.1). */
    runnerSuffers?: boolean;
  } = {},
): "applied" | "pending" | "flatline" {
  if (amount <= 0) return "applied";
  const would = noteDamageWould(state, type);
  state.turn.damageTrashedCardIds = [];
  if (type === "net" && state.run) {
    state.run.netDamageWould = (state.run.netDamageWould ?? 0) + 1;
    const watching = Object.values(state.servers).some((server) =>
      server.root.some((id) =>
        state.cards[id]?.paidAbilities?.some(
          (ab) => ab.onlyFirstNetDamageWouldThisRun,
        ),
      ),
    );
    if (watching) {
      log(
        state,
        `Net damage would be dealt (${state.run.netDamageWould}) this run (CR ${CR.ordinalWould.number}).`,
      );
    }
  }

  // The Cleaners-class: the Corp's interrupt raises meat damage it would do
  // (CR 9.9.4c). With a window open it resolves when the Corp has priority:
  // on the Runner's turn after the Runner's (CR 9.2.9c, 9.9.7f.ex1), on the
  // Corp's turn first, as the Corp cannot pass with it pending (CR 9.2.9f);
  // with no window it resolves now.
  const corpIncrease =
    type === "meat" && !opts.runnerSuffers
      ? scoredAgendaMeatDamageIncrease(state)
      : 0;
  const parlor = chromeParlorPreventsInstallDamage(state, sourceId);
  if (parlor) {
    preventDamageAsImminent(
      state,
      type,
      amount,
      parlor,
      "Chrome Parlor",
      "from the cybernetic install",
    );
    return "applied";
  }
  if (
    type === "meat" &&
    opts.runnerSuffers &&
    scoredAgendaMeatDamageIncrease(state) > 0
  ) {
    log(
      state,
      `The Runner suffers the meat damage — scored agendas do not increase it (CR ${CR.sufferDamage.number}).`,
    );
  }

  if (opts.cannotPrevent) {
    amount = increaseDamage(state, amount, corpIncrease);
    const cite =
      corpIncrease > 0 ? ` (CR ${CR.staticKeepsRestriction.number})` : "";
    log(
      state,
      `${amount} ${type} damage from ${sourceId} cannot be prevented${cite}.`,
    );
    return resolveDamage(state, type, amount, sourceId);
  }

  if (state.turn.leveragePreventRunnerDamage) {
    preventDamageAsImminent(state, type, amount, null, "Leverage");
    return "applied";
  }

  if (state.run?.preventAllDamageThisRun) {
    preventDamageAsImminent(
      state,
      type,
      amount,
      state.run.runSourceId ?? null,
      "Prevent all damage this run",
    );
    return "applied";
  }

  if (type === "meat") {
    // Paparazzi: prevent all meat damage while installed.
    for (const id of state.runner.installed) {
      if (abilitiesSuppressed(state, id)) continue;
      const card = state.cards[id];
      if (card?.preventAllMeatDamage) {
        preventDamageAsImminent(state, type, amount, id, card.title);
        return "applied";
      }
    }
  }

  // The damage as it becomes imminent: what decides whether a damage
  // interrupt is relevant and the window opens (CR 9.9.3, 9.2.9a).
  const imminent: PendingDamage = {
    type,
    remaining: amount,
    sourceId,
    ...(would.firstOfType ? { firstOfTypeThisTurn: damageKind(type) } : {}),
    ...(would.firstTagsOrNet ? { firstTagsOrNetThisTurn: true } : {}),
    activeAtOpen: [...state.runner.installed],
  };
  let interactive = Boolean(opts.interactive);
  let interruptPawOnly = Boolean(opts.interruptPawOnly);
  const canInterrupt = hasPayableDamageInterrupt(state, imminent);
  const damageOpensInterrupt =
    type === "net" || type === "meat" || isCoreDamageType(type);

  if (
    !interactive &&
    !opts.preventByLoseAllClicks &&
    damageOpensInterrupt &&
    canInterrupt
  ) {
    interactive = true;
    interruptPawOnly = true;
  }

  if (interactive) {
    const effectId = allocateEffectIdentity(state, `damage:${type}`);
    // Live expected effects; active replacements apply as the window opens
    // (CR 9.9.2 / 9.9.9b).
    const expectedEffects = applyActiveReplacementsAtInterruptOpen(
      state,
      { damage: { type, amount } },
      effectId,
    );
    const remaining = expectedEffects.damage?.amount ?? amount;
    state.pendingDamage = {
      ...imminent,
      type: expectedEffects.damage?.type ?? type,
      remaining,
      ...(opts.preventByLoseAllClicks ? { preventByLoseAllClicks: true } : {}),
      ...(interruptPawOnly ? { interruptPawOnly: true } : {}),
      ...(corpIncrease > 0 ? { corpIncrease } : {}),
      expectedEffects,
    };

    settleDamagePriority(state);
    log(
      state,
      `Pending ${state.pendingDamage.remaining} ${expectedEffects.damage?.type ?? type} damage from ${sourceId} (CR ${CR.sufferDamage.number}${
        interruptPawOnly ? `; interrupt PAW ${CR.preventDamage.number}` : ""
      }).`,
    );
    return "pending";
  }

  amount = increaseDamage(state, amount, corpIncrease);
  return resolveDamage(state, type, amount, sourceId);
}

/** The Cleaners-class increase resolves (CR 9.9.4c). */
function increaseDamage(state: GameState, amount: number, by: number): number {
  if (by <= 0) return amount;
  log(
    state,
    `Meat damage increased by ${by} from scored agenda(s) (The Cleaners-class).`,
  );
  return amount + by;
}

/**
 * Whether `side` has anything to do in the open damage window. Damage
 * prevented down to 0 is still imminent, so interrupts on it still count
 * (CR 9.9.7a).
 */
function mayActInDamageWindow(state: GameState, side: Side): boolean {
  const pending = state.pendingDamage;
  if (!pending) return false;
  // The damage itself lets the Runner prevent it (Mr. Hendrik).
  if (side === "runner" && !pending.interruptPawOnly) return true;
  return hasPayableDamageInterrupt(state, pending, side);
}

/**
 * Hand priority in the damage window to the next player who can act on it:
 * the active player first, then back and forth (CR 9.2.9c). A player with
 * nothing to do passes at once. A Corp interrupt that must resolve (The
 * Cleaners) does so when the Corp receives priority (CR 9.2.9f), while the
 * damage is still imminent, even at 0 (CR 9.9.7a.ex1). Returns true when a
 * pass closes the window.
 */
function settleDamagePriority(state: GameState): boolean {
  const pending = state.pendingDamage;
  if (!pending) return true;
  for (;;) {
    const holder = interruptPriorityHolder(pending, state);
    pending.priorityHolder = holder;
    if (holder === "corp" && pending.corpIncrease) {
      const by = pending.corpIncrease;
      pending.corpIncrease = undefined;
      pending.remaining = increaseDamage(state, pending.remaining, by);
      if (pending.expectedEffects?.damage) {
        pending.expectedEffects.damage.amount = pending.remaining;
      }
      noteActWithInterruptPriority(pending);
    }
    if (mayActInDamageWindow(state, holder)) return false;
    if (passInterruptPriority(pending, state)) return true;
  }
}

/**
 * The player holding priority in the damage window passes (CR 9.2.9c).
 * Returns true when the window closes and the damage is done.
 */
export function passDamagePriority(state: GameState): boolean {
  const pending = state.pendingDamage;
  if (!pending || passInterruptPriority(pending, state)) return true;
  return settleDamagePriority(state);
}

export function resolveDamage(
  state: GameState,
  type: DamageType,
  amount: number,
  sourceId: string,
): "applied" | "flatline" {
  const core = isCoreDamageType(type);
  const beforeCore = state.turn.coreDamageSufferedThisTurn;

  // Chrome Parlor: prevent all damage from a cybernetic installed this turn (CR 9.9.7b).
  const parlor = chromeParlorPreventsInstallDamage(state, sourceId);
  if (parlor) {
    preventDamageAsImminent(
      state,
      type,
      amount,
      parlor,
      "Chrome Parlor",
      "from the cybernetic install",
    );
    return "applied";
  }

  // Officer Frank: "if you suffered meat damage this turn" (CR 1.16.1c).
  if (type === "meat" && amount > 0) {
    state.turn.meatDamageSufferedThisTurn = true;
  }
  // First Responders / corp-sourced damage tracking.
  const src = state.cards[sourceId];
  if (src && src.side === "corp") {
    state.turn.esSufferedCorpDamageThisTurn = true;
  }

  // Jinteki: Potential Unleashed — on ≥1 net, trash top of stack.
  if (type === "net" && amount >= 1) {
    const idCard = state.cards[state.corp.identityId];
    if (
      idCard?.trashTopOfStackOnRunnerNetDamage &&
      state.runner.deck.length > 0
    ) {
      const top = state.runner.deck.shift()!;
      // The identity's own ability trashes it, not the damage (CR 1.14.5).
      trashCard(state, top, { by: "corp" });
      log(
        state,
        `Jinteki: Potential Unleashed — trash top of stack (${state.cards[top]?.title ?? top}).`,
      );
    }
  }

  if (core) {
    // Defective Brainchips: first core damage each turn +N.
    if (!state.turn.uwFirstCoreDamageIncreasedThisTurn) {
      let bump = 0;
      for (const c of Object.values(state.cards)) {
        if (
          c.zone === "corp:play-area" &&
          activeInPlayArea(state, c.id) &&
          c.increaseFirstCoreDamagePerTurn &&
          !abilitiesSuppressed(state, c.id)
        ) {
          bump = Math.max(bump, c.increaseFirstCoreDamagePerTurn);
        }
      }
      if (bump > 0) {
        amount += bump;
        state.turn.uwFirstCoreDamageIncreasedThisTurn = true;
        log(
          state,
          `Defective Brainchips — first core damage this turn +${bump}.`,
        );
      }
    }
    state.runner.coreDamage += amount;
    recomputeRunnerMaxHandSize(state);
    state.turn.coreDamageSufferedThisTurn += amount;
    log(
      state,
      `Core damage ${amount} → coreDamage=${state.runner.coreDamage}, max hand ${state.runner.maxHandSize} (CR ${CR.coreDamage.number}; brain alias ${CR.brainDamage.number}).`,
    );
    // Also trash from grip like net/meat for the damage amount
  }

  if (amount > 0) {
    state.turn.damageSufferedThisTurn =
      (state.turn.damageSufferedThisTurn ?? 0) + amount;
    state.turn.vanadisNextPawArmed = true;
  }

  const toTrash = Math.min(amount, state.runner.hand.length);
  // Chronos Protocol: first net damage each turn — Corp chooses grip cards.
  const chronosId = state.corp.identityId;
  const chronos = state.cards[chronosId];
  const chronosFirstNet =
    type === "net" &&
    chronos?.corpChoosesFirstNetDamageCardEachTurn &&
    !abilitiesSuppressed(state, chronosId) &&
    !state.turn.uotChronosNetDamageUsedThisTurn &&
    toTrash > 0;
  if (chronosFirstNet) {
    state.turn.uotChronosNetDamageUsedThisTurn = true;
    state.turn.uotChronosTrashRemaining = toTrash;
    state.turn.uotChronosNetAmount = amount;
    state.turn.uotChronosSourceId = sourceId;
    const grip = [...state.runner.hand];
    const ribsChoose = titaniumRibsChoosesGripTrash(state);
    const chooser =
      ribsChoose && state.activeSide === "runner" ? "runner" : "corp";
    if (
      !openPendingChoose(state, {
        sourceId: chronosId,
        chooser,
        // The Corp looks at the grip, so both players read these options.
        shownToOpponent: true,
        options: [
          ...grip.map((id) => ({
            id: `chronos:${id}`,
            label: `Trash ${state.cards[id]!.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "trash_chronos_pick" as const,
                cardId: id,
              },
            },
          })),
          // "You may ... select the card that is trashed": the Corp may leave
          // the card to chance.
          ...(chooser === "corp"
            ? [
                {
                  id: "chronos:random",
                  label: "Do not select a card: trash at random",
                  effect: {
                    op: "do" as const,
                    action: { kind: "trash_chronos_pick" as const, cardId: "" },
                  },
                },
              ]
            : []),
        ],
      })
    ) {
      state.turn.uotChronosNetDamageUsedThisTurn = false;
      state.turn.uotChronosTrashRemaining = 0;
      state.turn.uotChronosNetAmount = 0;
      state.turn.uotChronosSourceId = undefined;
    } else {
      if (ribsChoose) {
        log(
          state,
          `Chronos Protocol — look at the grip (CR ${CR.activePlayerChoice.number}).`,
        );
        log(
          state,
          `Only the active player chooses the first net damage card (CR ${CR.activePlayerChoice.number}).`,
        );
      } else {
        log(
          state,
          `Chronos Protocol — look at the grip and choose the first card. ${Math.max(0, toTrash - 1)} more will be random, then all are trashed together (CR ${CR.sequentialDamageSelection.number}).`,
        );
      }
      return "applied";
    }
  }
  // Titanium Ribs: "You choose the card(s) from your grip to trash whenever
  // you take damage." The Runner picks whenever the grip holds more cards
  // than the damage trashes, even all copies of one card: not asking would
  // tell the Corp what the grip holds (CR 10.2.2b). The damage
  // finishes once the picks are in (CR 1.15.2, CR 10.4.3a).
  if (titaniumRibsChoosesGripTrash(state) && toTrash > 0) {
    if (state.runner.hand.length > toTrash) {
      state.pendingDamage = null;
      const opened = openRibsPick(state, {
        type,
        amount,
        sourceId,
        beforeCore,
        count: toTrash,
        picked: [],
      });
      if (opened) return "applied";
    }
    return sufferPickedDamage(
      state,
      type,
      amount,
      sourceId,
      // Stryker disable next-line MethodExpression: equivalent: here the damage trashes the whole grip
      state.runner.hand.slice(0, toTrash),
      beforeCore,
    );
  }
  return sufferPickedDamage(
    state,
    type,
    amount,
    sourceId,
    pickRandomSubset(state, state.runner.hand, toTrash),
    beforeCore,
  );
}

/** A Titanium Ribs pick in progress: the damage it finishes. */
export interface RibsDamagePick {
  type: DamageType;
  amount: number;
  sourceId: string;
  beforeCore: number;
  count: number;
  picked: string[];
}

function openRibsPick(state: GameState, pick: RibsDamagePick): boolean {
  const left = state.runner.hand.filter((id) => !pick.picked.includes(id));
  const ribsId =
    state.runner.installed.find(
      (id) => state.cards[id]?.runnerChoosesDamageTrashFromGrip,
    ) ?? state.runner.identityId;
  return openPendingChoose(state, {
    sourceId: ribsId,
    chooser: "runner",
    // A revealed grip is open to both players (CR 10.2.3b).
    hiddenFromOpponent: !gripRevealed(state),
    prompt: `Titanium Ribs: choose a card to trash for the damage (${pick.picked.length + 1} of ${pick.count}).`,
    options: left.map((id) => ({
      id: `ribs:${id}`,
      label: state.cards[id]!.title,
      effect: {
        op: "do" as const,
        action: {
          kind: "suffer_chosen_damage" as const,
          damage: pick.type,
          amount: pick.amount,
          damageSourceId: pick.sourceId,
          beforeCore: pick.beforeCore,
          count: pick.count,
          picked: [...pick.picked, id],
        },
      },
    })),
  });
}

/** Take one Titanium Ribs pick; the last one trashes them all together. */
export function resolveRibsPick(state: GameState, pick: RibsDamagePick): void {
  const picked = pick.picked.filter((id) => state.runner.hand.includes(id));
  if (picked.length < Math.min(pick.count, state.runner.hand.length)) {
    if (openRibsPick(state, { ...pick, picked })) return;
  }
  sufferPickedDamage(
    state,
    pick.type,
    pick.amount,
    pick.sourceId,
    picked,
    pick.beforeCore,
  );
}

/**
 * The grip cards for this damage are chosen: trash them together and
 * finish the damage (CR 10.4.3).
 */
function sufferPickedDamage(
  state: GameState,
  type: DamageType,
  amount: number,
  sourceId: string,
  picks: string[],
  beforeCore: number,
): "applied" | "flatline" {
  const core = isCoreDamageType(type);
  let left = amount;
  const lethal = amount > state.runner.hand.length;
  if (lethal) state.turn.lethalDamageSkippingTrashTriggers = true;
  beginGripOrStackTrashBatch(state);
  state.turn.gripTrashDamageType = type;
  for (const id of picks) {
    trashToHeap(state, id, sourceId);
  }
  endGripOrStackTrashBatch(state);
  state.turn.gripTrashDamageType = undefined;
  if (lethal) state.turn.lethalDamageSkippingTrashTriggers = false;
  const trashed = picks.length;
  left -= trashed;
  state.turn.damageTrashedCardIds = [...picks];
  recordEvent(state, {
    kind: "suffer_damage",
    damage: type,
    amount,
    source: sourceId,
    trashed: [...picks],
  });

  const cite = core
    ? CR.coreDamage
    : type === "meat"
      ? CR.meatDamage
      : CR.netDamage;
  const label = core ? "core" : type;

  log(
    state,
    `${label} damage ${amount}: trashed ${trashed} from grip simultaneously (CR ${cite.number}, ${CR.multipleDamageSimultaneous.number}, ${CR.sufferDamage.number}) source=${sourceId}.`,
  );

  if (left > 0) {
    // Still owing damage with empty grip → flatline (CR 10.4.3 style).
    flatlineRunner(
      state,
      `Runner flatlined — could not suffer remaining ${left} ${label} damage (CR ${CR.flatline.number}).`,
    );
    state.pendingDamage = null;
    return "flatline";
  }

  // A maximum hand size below 0 flatlines the Runner only at the beginning
  // of their discard step (CR 1.7.2b): `flatlineAtDiscardStep`.
  state.pendingDamage = null;

  if (amount > 0 && !state.done) {
    fireRunnerValTrigger(
      state,
      "valDamageTriggerCount",
      "onFirstDamageEachTurn",
      "onFirstDamageEachTurn",
    );
    const idCard = state.cards[state.corp.identityId];
    if (idCard?.powerCounterOnDamageOrTrashFromHq) {
      placePowerCounters(state, idCard, 1);
      log(
        state,
        `${idCard.title} — place 1 power (damage) → ${idCard.powerCounters}.`,
      );
    }
    // Clan Vengeance: whenever you suffer any amount of damage, place 1 power.
    for (const rid of [...state.runner.installed]) {
      const rc = state.cards[rid];
      if (!rc?.placePowerCounterOnSufferAnyDamage) continue;
      placePowerCounters(state, rc, 1);
      log(
        state,
        `${rc.title} — place 1 power (suffered damage) → ${rc.powerCounters}.`,
      );
    }
    // Reconstruction Contract: whenever Runner suffers meat, Corp may place 1 advancement.
    if (type === "meat" && !state.pendingChoice) {
      for (const server of Object.values(state.servers)) {
        for (const id of server.root) {
          const c = state.cards[id];
          if (!c?.rezzed || !c.placeAdvancementOnSufferMeatDamage) continue;
          openPendingChoose(state, {
            sourceId: id,
            chooser: "corp",
            options: [
              {
                id: "accept",
                label: `Place 1 advancement on ${c.title}`,
                effect: {
                  op: "do" as const,
                  action: {
                    kind: "place_advancement_on_card" as const,
                    cardId: id,
                    amount: 1,
                  },
                },
              },
              {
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
              },
            ],
          });
          log(state, `${c.title} — may place 1 advancement (meat damage).`);
          break;
        }
        if (state.pendingChoice) break;
      }
    }
  }

  // Sentinel Defense Program: continuous while scored — whenever the Runner
  // suffers core damage, fire the scored agenda's effect.
  if (core && amount > 0 && !state.done) {
    const items: StoredConditionalMark[] = [];
    for (const id of [...state.corp.scoreArea]) {
      const scored = state.cards[id];
      // CR 9.12.1d — blanked scored agendas do not fire continuous abilities.
      if (abilitiesSuppressed(state, id)) continue;
      if (!scored?.onSufferCoreDamage) continue;
      items.push({
        abilityKey: "on-suffer-core-damage",
        sourceId: id,
        controller: "corp" as const,
        mandatory: true,
        effectKey: "onSufferCoreDamage" as const,
        logLine: `${scored.title} becomes pending — Runner suffered core damage.`,
      });
    }
    noteAndCheckpointStored(state, items, "damage.sufferCore");
  }

  // First core damage this turn → Runner identity trigger (Esâ).
  if (core && beforeCore === 0 && amount > 0 && !state.done) {
    const idCard = state.cards[state.runner.identityId];
    if (idCard?.onFirstCoreDamageThisTurn) {
      noteAndCheckpointStored(
        state,
        [
          {
            abilityKey: "on-first-core-damage",
            sourceId: idCard.id,
            controller: "runner",
            mandatory: true,
            effectKey: "onFirstCoreDamageThisTurn",
            logLine: `${idCard.title} becomes pending — first core damage this turn.`,
          },
        ],
        "damage.firstCore",
      );
    }
  }

  // Saisentan-class: when net damage from this encounter ice trashes cards of
  // the chosen type, do 1 net damage per such card (may chain).
  if (type === "net" && !state.done && picks.length > 0) {
    const enc = state.run?.encounter;
    const ice = enc ? state.cards[enc.iceId] : undefined;
    if (
      enc?.chosenCardType &&
      enc.iceId === sourceId &&
      ice?.amplifyNetDamageOnTrashChosenEncounterType
    ) {
      let amplify = 0;
      for (const id of picks) {
        if (state.cards[id]?.type === enc.chosenCardType) amplify += 1;
      }
      if (amplify > 0) {
        log(
          state,
          `${ice.title} — amplify ${amplify} net damage (trashed ${enc.chosenCardType}).`,
        );
        dealDamage(state, "net", amplify, sourceId);
      }
    }
  }

  maybeFireFirstEmptyGripTriggers(state);
  return "applied";
}

/** Another interrupt raises an imminent damage amount (CR 9.9.7a). */
export function addPendingDamage(state: GameState, amount: number): void {
  const pending = state.pendingDamage;
  if (!pending || amount <= 0) return;
  pending.remaining += amount;
  pending.expectedEffects = {
    ...(pending.expectedEffects ?? {}),
    damage: { type: pending.type, amount: pending.remaining },
  };
  log(
    state,
    `Expected ${pending.type} damage is now ${pending.remaining} (CR ${CR.negativeDamageValue.number}).`,
  );
}

/**
 * An interrupt replaces the imminent damage with damage of another type or
 * amount (Tori Hanzō: 1 core damage instead; CR 9.9.10).
 */
export function replacePendingDamage(
  state: GameState,
  type: DamageType,
  amount: number,
): void {
  const pending = state.pendingDamage;
  if (!pending) return;
  pending.type = type;
  pending.remaining = amount;
  pending.expectedEffects = {
    ...(pending.expectedEffects ?? {}),
    damage: { type, amount },
  };
}

/**
 * Guru Davinder's interrupt removes imminent net or meat damage.
 * The pay-or-trash ability meets its trigger only when that removal
 * prevents 1 or more damage (CR 9.9.7f).
 */
export function preventAllPendingNetOrMeat(
  state: GameState,
  sourceId: string,
): void {
  const pending = state.pendingDamage;
  const card = state.cards[sourceId];
  const title = card?.title ?? sourceId;
  if (!pending || (pending.type !== "net" && pending.type !== "meat")) {
    log(state, `${title} — no imminent net or meat damage.`);
    return;
  }
  const amount = preventDamage(state, "all", sourceId);
  const pay = card?.autoPreventNetOrMeatDamagePayOrTrash;
  if (typeof pay !== "number" || amount < 1) {
    log(
      state,
      `${title} prevented ${amount} damage — the Runner does not pay or trash it (CR ${CR.preventOneOrMore.number}).`,
    );
    return;
  }
  if (canSpendCredits(state, "runner", pay, creditUseOf(state, sourceId))) {
    openPendingChoose(state, {
      sourceId,
      chooser: "runner",
      options: [
        {
          id: "pay",
          label: `Pay ${pay}¢ to keep ${title}`,
          effect: {
            op: "do",
            action: { kind: "runner_pay_credits", amount: pay },
          },
        },
        {
          id: "trash",
          label: `Trash ${title}`,
          effect: { op: "do", action: { kind: "trash_self" } },
        },
      ],
    });
    return;
  }
  // The trash procedure uninstalls it, so its "when uninstalled" and
  // installed-trash triggers see it (CR 8.5.1b).
  trashCard(state, sourceId, { by: controllerOf(state, sourceId) });
  log(state, `${title} — trashed (cannot pay ${pay}¢).`);
}

/** Prevent all pending damage by losing all remaining clicks (Mr. Hendrik). */
export function preventPendingDamageLoseAllClicks(state: GameState): void {
  const pending = state.pendingDamage;
  if (!pending?.preventByLoseAllClicks) return;
  const lost = loseClicks(state, "runner", state.runner.clicks);
  log(state, `Runner loses ${lost} click(s) to prevent the damage.`);
  preventDamage(state, "all", pending.sourceId);
}

export function acceptPendingDamage(state: GameState): "applied" | "flatline" {
  if (!state.pendingDamage) return "applied";
  const { type, remaining, sourceId } = state.pendingDamage;
  state.pendingDamage = null;
  if (remaining <= 0) {
    log(
      state,
      `${type} damage does not occur — the amount is ${remaining} (CR ${CR.negativeDamageResolution.number}).`,
    );
    return "applied";
  }
  return resolveDamage(state, type, remaining, sourceId);
}

/** Respirocytes-class: first time each turn grip is empty. */
export function maybeFireFirstEmptyGripTriggers(state: GameState): void {
  if (state.runner.hand.length > 0) return;
  if (state.turn.respirocytesEmptyGripFiredThisTurn) return;
  state.turn.respirocytesEmptyGripFiredThisTurn = true;
  const items: StoredConditionalMark[] = [];
  for (const rid of [...state.runner.installed]) {
    const card = state.cards[rid];
    // CR 9.12.1d — blanked hardware does not fire continuous empty-grip triggers.
    if (abilitiesSuppressed(state, rid)) continue;
    if (!card?.onFirstEmptyGripEachTurn) continue;
    items.push({
      abilityKey: "on-first-empty-grip",
      sourceId: rid,
      controller: "runner" as const,
      mandatory: true,
      effectKey: "onFirstEmptyGripEachTurn" as const,
      logLine: `${card.title} becomes pending — first empty grip this turn.`,
    });
  }
  noteAndCheckpointStored(state, items, "damage.firstEmptyGrip");
}
