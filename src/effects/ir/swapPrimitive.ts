/**
 * Effect IR: the `Primitive` members whose procedure is swap (CR 8.8).
 * Their handlers live in the area folders under `effects/`; the kind registry is `effects/coreKinds.ts`.
 * Part of the Effect IR in `effects/ir/`: import each name from the file that declares it.
 *
 * Every swap resolves through `swap_cards`, which calls `swapCards`
 * (`state/swap/swap.ts`). The other kinds find the cards a card's text names
 * and ask a player to choose.
 */
import type { Effect } from "./effect.js";

export type SwapPrimitive =
  /**
   * Swap two cards (CR 8.8.1): `swapCards`. Does nothing when the swap is
   * not legal (CR 8.8.2). Built by the engine from a choice.
   */
  | {
      kind: "swap_cards";
      cardId: string;
      otherCardId: string;
      /** The player making the swap's choices; the Runner relies only on what they may see (CR 8.8.2). */
      chooser?: "corp" | "runner";
      /** Printed: the card swapped in keeps the advancement tokens of the card swapped out (Toshiyuki Sakai, CR 1.2.1). */
      keepAdvancements?: boolean;
      /** "If you do": what follows once the swap happened (CR 8.8.4b). */
      then?: Effect;
      /**
       * The zones the choice found the two cards in. When either card has
       * moved since, the swap does nothing: the choice named those cards
       * where they were.
       */
      zones?: [string, string];
    }
  /** Midori: may swap approached ice with ice from HQ (unrezzed), then Runner may jack out. */
  | { kind: "may_swap_approached_ice_with_hq" }
  | {
      kind: "swap_approached_ice_with_hq";
      replacementIceId: string;
    }
  /**
   * Project Yagi-Uda: swap 1 HQ card with 1 card in the root of or protecting
   * the attacked server (choose both).
   */
  | { kind: "swap_yagi_hq_with_attacked_root_or_ice" }
  /**
   * Daruma: swap 1 card in the root of this server with 1 card in another
   * server's root or 1 agenda/asset/upgrade in HQ. Optional onSuccess when
   * a swap actually occurs (offer_jack_out).
   */
  | {
      kind: "swap_this_root_with_other_root_or_hq";
      onSuccess?: Effect;
    }
  /** ezaM: swap this ice with another installed ice. */
  | { kind: "swap_source_ice_with_other" }
  /**
   * May swap a piece of ice with another installed piece of ice. The ice is
   * the source unless `iceId` names it (Sipa: the ice just passed, set by
   * the engine).
   */
  | { kind: "may_swap_ice_with_other_installed"; iceId?: string }
  /**
   * Cordyceps: Runner may swap one ice protecting the attacked server with
   * another installed ice (decline allowed).
   */
  | { kind: "may_swap_protecting_attacked_ice_with_other_installed" }
  /** Internal: after choosing protecting ice, choose other ice to swap with. */
  | {
      kind: "swap_protecting_attacked_ice_pick_other";
      protectingIceId: string;
    }
  /**
   * Swap source ice with a piece of ice from HQ that the Corp chooses
   * (same server and position). New ice installs unrezzed ignoring costs.
   * Optional gainCredits if swapped (Tatu-Bola).
   */
  | { kind: "swap_ice_with_hq"; gainCredits?: number }
  | {
      kind: "swap_approached_ice_with_hq_or_archives";
      replacementIceId: string;
    }
  | { kind: "may_swap_with_hq" }
  /** Chrome City (cc) */
  | { kind: "swap_stolen_with_corp_scored" }
  | { kind: "swap_hq_archives_per_advancement_on_self" }
  /** Allele Repression: swap 1 HQ card with 1 Archives card, `remaining` times. */
  | { kind: "swap_hq_card_with_archives_card"; remaining: number }
  | { kind: "swap_encounter_barrier_adjacent" }
  | { kind: "swap_with_grip_subtype"; subtype: string }
  /**
   * Raman Rai: lose [click], reveal a drawn card and a same-type Archives
   * card, and swap them (CR 8.4.3b, 8.8.4d).
   */
  | { kind: "swap_drawn_card"; drawnId: string; archivesId?: string }
  | { kind: "swap_scored_agendas" }
  | { kind: "may_swap_passed_ice"; iceId?: string }
  | { kind: "swap_2_other_ice_or_2_non_ice" }
  /**
   * Metamorph: swap 2 installed non-ice cards. `cardIds` is the Corp's
   * pick, set by the engine; card data does not author it.
   */
  | { kind: "swap_2_non_ice"; cardIds?: string[] }
  | { kind: "swap_2_unrezzed_ice"; cardIds?: string[] }
  /**
   * Swap 2 installed pieces of ice (Tenma Line; Tāo Salonga with the Runner
   * choosing). `cardIds` is the pair, filled one pick at a time.
   */
  | {
      kind: "may_swap_two_installed_ice";
      cardIds?: string[];
      /** "2 other installed pieces of ice": not the source (Metamorph). */
      otherThanSource?: boolean;
      /** Who chooses the ice. Default: the Corp. */
      chooser?: "corp" | "runner";
      /** Printed "you may": the first choice can be declined (Tāo Salonga). */
      mayDecline?: boolean;
    };
