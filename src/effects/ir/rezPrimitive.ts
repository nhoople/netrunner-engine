/**
 * Effect IR: the `Primitive` members whose procedure is rez.
 * Their handlers live in the area folders under `effects/`; the kind registry is `effects/coreKinds.ts`.
 * Part of the Effect IR in `effects/ir/`: import each name from the file that declares it.
 */
export type RezPrimitive =
  /**
   * The Corp rezzes this ice (False Echo, Forged Activation Orders), or
   * when it does not, `otherwise`: add it to HQ (the default) or trash it.
   */
  | { kind: "rez_ice_by_id"; iceId: string; otherwise?: "hq" | "trash" }
  /** Oversight AI: rez chosen ice ignore costs; host this card on it. */
  | { kind: "rez_and_host" }
  /** Bioroid Efficiency Research: rez chosen unrezzed bioroid ice; host this card. */
  | { kind: "rez_bioroid_and_host" }
  /**
   * Unleash: rez 1 installed unrezzed ice ignoring costs, then may resolve
   * 1 subroutine on that ice.
   */
  | { kind: "rez_may_resolve_sub" }
  /**
   * Leaf: rez specific ice ignore costs, then may resolve one of its subs.
   * `afterRez`: the rez is done, and a choice it opened (Lycian
   * Multi-Munition's subtypes) has resolved.
   */
  | { kind: "rez_ice_then_may_resolve_sub"; cardId: string; afterRez?: boolean }
  /**
   * Awakening Center: whenever the Runner passes all ice protecting this
   * server, the Corp may rez 1 hosted piece of bioroid ice paying 7 less,
   * forcing the Runner to encounter it; trashed at run end.
   */
  | { kind: "rez_hosted"; cardId: string; afterRez?: boolean }
  | { kind: "rez_ice_ignoring_costs" }
  /** Eliza's Toybox: rez any installed card, ignoring all costs. */
  | { kind: "rez_card_ignoring_costs" }
  /**
   * Formicary-class: rez source ice (optional discount), move to innermost
   * protecting the attacked server, then encounter — blocked when
   * `run.forbidNewTimingStructures` (CR 6.8.2c).
   */
  | { kind: "rez_move_innermost"; rezDiscount?: number }
  | { kind: "may_rez_event_derezzed_ice_ignore_costs" }
  /** `rezzed`: the ice this ability has already rezzed, in order. */
  | {
      kind: "rez_up_to_ice_protecting_attacked_ignore_costs";
      maxIce: number;
      rezzed?: string[];
    }
  | {
      kind: "rez_one_protecting_attacked_ignore_costs";
      cardId: string;
      remaining: number;
      rezzed?: string[];
    }
  /**
   * The Corp may rez 1 installed card paying `discount` less (Executive
   * Boot Camp), only one with `subtype` when given (Haas-Bioroid:
   * Architects of Tomorrow's bioroid card).
   */
  | {
      kind: "may_rez_card_with_discount";
      discount: number;
      subtype?: string;
    }
  /**
   * Reduced Service rez helper: pay `amount` credits, place that many power.
   */
  | { kind: "rez_spend_credits_for_power_counters"; amount: number }
  | { kind: "rez_for_expose_interrupt"; cardId: string }
  | { kind: "corp_rez"; iceId: string }
  | { kind: "rez_ice_per_tag" }
  /**
   * Shoot the Moon: rez `cardId`, then offer the next; without it, the next.
   * `rezzed`: the ice it has already rezzed, in order.
   */
  | { kind: "rez_pick"; cardId?: string; rezzed?: string[] }
  | { kind: "may_corp_rez_ignoring_cost" }
  | { kind: "rez_emp_device_limit_ice_this_run" }
  | { kind: "may_rez_surat_discount"; discount?: number }
  | { kind: "rez_sensor_net_bioroid_ignoring_costs_derez_turn_end" }
  | { kind: "rez_sensor_net_bioroid_resolve"; cardId: string }
  | { kind: "rez_up_to_3_ice_discount" }
  /**
   * The rez procedure's follow-up (`state/rez/rez.ts`), and the rez a
   * sequence waits on: rez `cardId` through `rezCard`. `credits` or
   * `forfeitId` is the Corp's choice of how to pay the rez cost
   * (CR 1.16.2e); left out, the Corp is asked when it has a choice.
   * `additionalPaid` with `additionalForfeitId` / `additionalDerezId`: the
   * Corp agreed to pay the additional costs with these picks
   * (CR 1.16.4c). `effectCostPaid` with `quotedCost` /
   * `quotedAdditionalCredits`: the card's own additional cost is paid, and
   * the rest is paid at the price quoted before it (CR 1.16.10b). A card
   * the Corp can no longer rez is not rezzed.
   */
  | {
      kind: "rez_card_resolve";
      cardId: string;
      less: number;
      costMode?: "ignore" | "ignore_credits" | "ignore_all";
      byAction?: boolean;
      credits?: boolean;
      forfeitId?: string;
      additionalPaid?: boolean;
      additionalForfeitId?: string;
      additionalDerezId?: string;
      ifAble?: boolean;
      effectCostPaid?: boolean;
      quotedCost?: number;
      quotedAdditionalCredits?: number;
    }
  /**
   * The rez procedure's follow-up: the steps of a rez after a choice one of
   * them opened has resolved, from step `from` (CR 8.1.2e).
   */
  | {
      kind: "rez_card_continue";
      cardId: string;
      from: number;
      how: import("../../state/rez/rez.js").RezPaid;
    }
  | {
      kind: "rez_continue";
      remaining: number;
      discount: number;
      cardIds: string[];
    }
  | {
      kind: "rez_one";
      cardId: string;
      discount: number;
      remaining: number;
      cardIds: string[];
    }
  /** Mycoweb: may rez 1 installed unrezzed ice paying `discount`¢ less. */
  | { kind: "may_rez_installed_ice_discount"; discount: number };
