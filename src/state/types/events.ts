/**
 * What a step did, as structured events (TL-events). Each applied step
 * returns its events beside the new state (`applyAction`'s `events`), never
 * inside it, and no engine rule reads them: history a rule needs ("the first
 * time each turn") stays in the state. A legality trial keeps none, and a
 * refused action returns none (CR 1.16.1).
 *
 * Events are named like effect kinds: a verb from `PROCEDURE_VERBS`
 * (`src/effects/primitiveNames.ts`) then the object, snake_case, with
 * camelCase fields (tests/effects/effect-ir-names.test.ts checks them).
 * Each names cards by engine id, so an event is not for a seat: no seat sees
 * events yet (CR 1.21, 10.2.2a).
 *
 * Each helper that owns a procedure records its own events, and only it
 * (the writer is `recordEvent` in `src/state/events.ts`). Areas 1–4's helpers
 * record the events below; each later area adds its own (the CR audit
 * program's recipe step 9).
 */
import type { TrashBy, TrashCause } from "../hostingAndTrash/trash.js";
import type { IcePlacement } from "../uninstallAndPosition/rearrange.js";
import type { UninstallDestination } from "../uninstallAndPosition/uninstall.js";
import type { GameState } from "./game.js";
import type { RunPhase } from "./run.js";
import type { ServerId } from "./servers.js";
import type { DamageType, Side, ZoneId } from "./shared.js";

/** A card moved from one zone to another, or within one (`moveCard`, CR 4.1.2). */
interface MoveCardEvent {
  kind: "move_card";
  card: string;
  from: ZoneId;
  to: ZoneId;
}

/**
 * A card was installed (`installCorpCard`, `installRunnerCard`, CR 8.5.16).
 * Where it came from, and any new remote's creation, show in the
 * `move_card` events before it. A Runner card has no server.
 */
interface InstallCardEvent {
  kind: "install_card";
  card: string;
  /** The server it is in the root of or protects, or null on a host. */
  server: ServerId | null;
  /** The card it is installed onto (CR 8.5.1a), or null. */
  host: string | null;
  /** The install created this remote server (CR 8.5.16e). */
  newServer: boolean;
  /** The install cost paid (CR 8.5.11), 0 when ignored. */
  cost: number;
  /**
   * The zone a Runner card was installed from: the grip, the heap or the
   * stack ("install a program from your grip", Autoscripter; "from your
   * heap", Exile).
   */
  from?: ZoneId;
}

/** A card was hosted on another (`hostCard`, CR 1.13.1). */
interface HostCardEvent {
  kind: "host_card";
  card: string;
  host: string;
  /** Installed onto the host (CR 8.5.16b), not only hosted (CR 1.13.2a). */
  installed: boolean;
}

/** A card stopped being hosted (`unhostCard`, CR 1.13.12). */
interface UnhostCardEvent {
  kind: "unhost_card";
  card: string;
  host: string;
}

/**
 * A card was trashed (`trashCard`, CR 1.19.1). A prevented or refused trash
 * did not occur, so it is no event (CR 8.2.2a, 9.9.5b); a trash whose
 * destination is replaced is still a trash (CR 8.2.2). Where it went
 * follows as a `move_card` (or the replacement's own event: Skorpios's
 * `remove_card_from_game`).
 */
interface TrashCardEvent {
  kind: "trash_card";
  card: string;
  /** The player who carried it out (CR 1.14.5), or null for none. */
  by: TrashBy | null;
  /** Why, when the caller said; `checkpoint` for a checkpoint's trash (CR 10.3.1). */
  cause: TrashCause | null;
}

/** A card was discarded, which is not a trash (`discardCard`, CR 1.19.3). */
interface DiscardCardEvent {
  kind: "discard_card";
  card: string;
}

/**
 * An instruction uninstalled an installed card (`uninstallCard`, CR 8.5.1b).
 * A card trashed from play also stops being installed (CR 8.5.1b), but that
 * is its `trash_card` and `move_card`, not this event.
 */
interface UninstallCardEvent {
  kind: "uninstall_card";
  card: string;
  to: UninstallDestination;
}

/** A card was removed from the game (CR 4.9.2). */
interface RemoveCardFromGameEvent {
  kind: "remove_card_from_game";
  card: string;
}

/** Installed ice was rearranged (`rearrangeIce`, CR 8.3.1). */
interface RearrangeIceEvent {
  kind: "rearrange_ice";
  /** Each listed server's ice, outermost first, after the rearrangement. */
  arrangement: Partial<Record<ServerId, string[]>>;
}

/** Installed ice moved to another position (`moveIce`, CR 6.2.2a, 6.2.2b). */
interface MoveIceEvent {
  kind: "move_ice";
  card: string;
  server: ServerId;
  placement: IcePlacement;
}

/** Two cards were swapped (`swapCards`, CR 8.8.1). */
interface SwapCardsEvent {
  kind: "swap_cards";
  cards: [string, string];
}

/**
 * The Runner moved to a position, or to no position: moving inward
 * (CR 6.9.4d) or an ability moving them (CR 6.2.8), through
 * `setRunnerPosition` and the moves in `runPosition.ts`. A move to the
 * position they are already in is none (CR 6.2.8d).
 */
interface MoveRunnerEvent {
  kind: "move_runner";
  server: ServerId;
  /** Index into the server's ice, outermost 0 (CR 4.6.9b), or null. */
  position: number | null;
  /** The ice in that position, if any. */
  ice: string | null;
}

/**
 * An ability changed the attacked server directly, without a new position
 * (`setAttackedServer`, CR 6.1.2b, 6.1.2d).
 */
interface SetAttackedServerEvent {
  kind: "set_attacked_server";
  server: ServerId;
}

/** The Runner initiated a run on `server` (`initiateRun`, CR 6.9.1a). */
interface RunServerEvent {
  kind: "run_server";
  server: ServerId;
  /** The card whose ability started the run, or null for the basic action. */
  source: string | null;
}

/** The run entered one of its six phases (`setRunPhase`, CR 6.9). */
interface SetRunPhaseEvent {
  kind: "set_run_phase";
  phase: RunPhase;
}

/** The Runner approached the ice in their position (CR 6.9.2a). */
interface ApproachIceEvent {
  kind: "approach_ice";
  ice: string;
}

/** The Runner encountered a piece of ice (CR 6.9.3a, 6.5.9a). */
interface EncounterIceEvent {
  kind: "encounter_ice";
  ice: string;
}

/** The Runner passed the ice in their position (CR 6.9.4a). */
interface PassIceEvent {
  kind: "pass_ice";
  ice: string;
}

/** The Runner bypassed the ice they were about to encounter (CR 6.5.8). */
interface BypassIceEvent {
  kind: "bypass_ice";
  ice: string;
}

/** The Runner jacked out (CR 6.9.4c, 6.1.5). */
interface JackOutEvent {
  kind: "jack_out";
  server: ServerId;
}

/** The Runner approached the attacked server (CR 6.9.4g). */
interface ApproachServerEvent {
  kind: "approach_server";
  server: ServerId;
}

/** The run was declared successful (CR 6.9.5a, 6.7.2). */
interface DeclareRunSuccessfulEvent {
  kind: "declare_run_successful";
  server: ServerId;
}

/** The run was declared unsuccessful (CR 6.9.6c, 6.8.4). */
interface DeclareRunUnsuccessfulEvent {
  kind: "declare_run_unsuccessful";
  server: ServerId;
}

/** The Runner began to breach a server (CR 6.9.5b, 7.3.1). */
interface BreachServerEvent {
  kind: "breach_server";
  server: ServerId;
}

/**
 * The run ended (CR 6.9.6d): declared successful, declared unsuccessful, or
 * neither (CR 6.8.4a, 6.8.4b).
 */
interface EndRunEvent {
  kind: "end_run";
  server: ServerId;
  outcome: RunOutcome;
}

/** How a run ended (CR 6.7.2, 6.8.4). */
export type RunOutcome = "successful" | "unsuccessful" | "neither";

/**
 * The Corp rezzed a card (`state/rez/rez.ts`, CR 8.1.2e): by the rez action
 * or an ability (CR 8.1.2a, 8.1.2b), paying `paid` credits from its pool,
 * or null when its credit costs or all its costs were ignored (CR 1.16.5b,
 * 1.16.5c), and forfeiting an
 * agenda to pay for it when it did (CR 1.16.2e).
 */
interface RezCardEvent {
  kind: "rez_card";
  card: string;
  by: "action" | "ability";
  paid: number | null;
  forfeited?: string;
}

/**
 * A rezzed Corp card was derezzed (`state/rez/rez.ts` `derezCard`, CR
 * 8.1.3): turned facedown by a card effect (CR 8.1.3a) of the player `by`.
 */
interface DerezCardEvent {
  kind: "derez_card";
  card: string;
  by: Side;
}

/**
 * The Runner accessed a card (`accessCard` in `state/access/accessCard.ts`,
 * CR 7.2.1), in the zone it was accessed from.
 */
interface AccessCardEvent {
  kind: "access_card";
  card: string;
  from: ZoneId;
}

/** The Runner stole the agenda they were accessing (`stealAccessedAgenda`, CR 7.1.6). */
interface StealAgendaEvent {
  kind: "steal_agenda";
  card: string;
}

/**
 * The Runner suffered damage (`resolveDamage` in
 * `state/damageAndPrevention/damage.ts`, CR 10.4.1): the amount that
 * resolved after prevention, and the grip cards it trashed together
 * (CR 10.4.3). Damage prevented to 0 does not occur and is no event
 * (CR 9.9.7d).
 */
interface SufferDamageEvent {
  kind: "suffer_damage";
  damage: DamageType;
  amount: number;
  /** The card responsible for it (CR 10.4.1). */
  source: string;
  /** The grip cards it trashed, chosen as one set (CR 10.4.3). */
  trashed: string[];
}

/**
 * Damage that would be suffered was prevented (`preventDamage` in
 * `state/damageAndPrevention/prevent.ts`, CR 9.9.5, 9.9.7b): `amount`
 * points of it, or all of it.
 */
interface PreventDamageEvent {
  kind: "prevent_damage";
  damage: DamageType;
  amount: number;
  /** "Prevent all" removed the damage from the expected effects (CR 9.9.7b). */
  all: boolean;
  /** The card whose ability prevented it, or null. */
  by: string | null;
}

/**
 * Another imminent instruction was prevented (`preventInstruction` in
 * `state/damageAndPrevention/prevent.ts`, CR 9.9.5): tags, an installed
 * card's trash, an expose, a subroutine being broken, the run ending, or a
 * "when encountered" ability.
 */
interface PreventInstructionEvent {
  kind: "prevent_instruction";
  instruction: PreventedInstruction;
  /** For tags, how many were prevented; otherwise 1. */
  amount: number;
  /** The card whose ability prevented it, or null. */
  by: string | null;
}

/** What `preventInstruction` prevents (CR 9.9.5). */
export type PreventedInstruction =
  | "tags"
  | "trash"
  | "expose"
  | "break_subroutine"
  | "end_run"
  | "when_encountered";

/**
 * The game ended (`endGame` in `state/setupAndEnd/gameEnd.ts`, CR 1.7.1): a
 * player met a win condition, or both did at once and it is a draw
 * (CR 1.7.1a). The first ending stands.
 */
interface EndGameEvent {
  kind: "end_game";
  winner: Side | "draw";
  reason: NonNullable<GameState["winReason"]>;
}

/**
 * A player chose whether to take a mulligan (CR 1.6.6a). With `take`, they
 * shuffled their starting hand back into their deck and drew a new one, each
 * card a `move_card`; without it, they kept the hand.
 */
interface ChooseMulliganEvent {
  kind: "choose_mulligan";
  side: Side;
  take: boolean;
}

/** The types of counter a card can host (CR 1.9.1). */
export type CounterType =
  "advancement" | "power" | "virus" | "agenda" | "bad_publicity" | "credit";

/**
 * Counters were placed on a card (`placeCounters` in
 * `state/counters/counters.ts`): from the bank (CR 1.9.2a), or, with `from`,
 * moved from that card (CR 1.9.2b).
 */
interface PlaceCountersEvent {
  kind: "place_counters";
  card: string;
  counter: CounterType;
  amount: number;
  from: string | null;
}

/**
 * Counters left a card: removed, spent, moved to another card, or returned to
 * the bank with a card that left play (CR 10.3.1g, 10.3.1l).
 */
interface RemoveCountersEvent {
  kind: "remove_counters";
  card: string;
  counter: CounterType;
  amount: number;
}

export type GameEvent =
  | EndGameEvent
  | ChooseMulliganEvent
  | SufferDamageEvent
  | PreventDamageEvent
  | PreventInstructionEvent
  | AccessCardEvent
  | StealAgendaEvent
  | RezCardEvent
  | DerezCardEvent
  | MoveCardEvent
  | InstallCardEvent
  | HostCardEvent
  | UnhostCardEvent
  | TrashCardEvent
  | DiscardCardEvent
  | UninstallCardEvent
  | RemoveCardFromGameEvent
  | RearrangeIceEvent
  | MoveIceEvent
  | SwapCardsEvent
  | MoveRunnerEvent
  | SetAttackedServerEvent
  | RunServerEvent
  | SetRunPhaseEvent
  | ApproachIceEvent
  | EncounterIceEvent
  | PassIceEvent
  | BypassIceEvent
  | JackOutEvent
  | ApproachServerEvent
  | DeclareRunSuccessfulEvent
  | DeclareRunUnsuccessfulEvent
  | BreachServerEvent
  | EndRunEvent
  | PlaceCountersEvent
  | RemoveCountersEvent;

export type GameEventKind = GameEvent["kind"];
