/**
 * Effect IR: the `Primitive` members whose procedure is install.
 * Their handlers live in the area folders under `effects/`; the kind registry is `effects/coreKinds.ts`.
 * Part of the Effect IR in `effects/ir/`: import each name from the file that declares it.
 */
import type { Effect } from "./effect.js";

export type InstallPrimitive =
  | { kind: "install_caissa_from_zone_ignore_costs"; cardId: string }
  /** Leaf: install Muse-picked program (trojan → choose ice; else host on Muse). */
  | {
      kind: "install_picked";
      cardId: string;
      from: "stack" | "heap" | "grip";
    }
  /** Leaf: install Muse-picked non-trojan hosted on Muse. */
  | {
      kind: "install_on_daemon";
      cardId: string;
      from: "stack" | "heap" | "grip";
    }
  /** Leaf: install a set-aside card ignoring costs (Wizard's Chest). */
  | { kind: "install_wizard_chest"; cardId: string }
  /** Leaf: spend clicks and install a heap hardware (Jeitinho bypass). */
  | {
      kind: "install_heap_paying_click";
      cardId: string;
      clickCost: number;
    }
  /**
   * Successful Field Test: iteratively install any number of cards from HQ
   * ignoring all costs (Done allowed at each step).
   */
  | { kind: "install_any_number_from_hq_ignore_costs" }
  /** Leaf: install+rez one card from `turn.rdLookedCards` ignoring costs. */
  | {
      kind: "install_rez_rd_looked_card_ignore_costs";
      cardId: string;
      /** false: install only, without rezzing (Architect). */
      rez?: boolean;
    }
  /** Leaf: install one card from `turn.rdLookedCards` paying installCost. */
  | { kind: "install_rd_looked_card_paying_costs"; cardId: string }
  /**
   * Install up to `max` cards from HQ into new remotes, place `advancements`
   * on each, and forbid scoring/rezzing those cards this turn (Mitosis).
   * Pays install costs; skips cards that cannot be afforded.
   */
  | {
      kind: "install_hq_new_remotes_with_advancements";
      max: number;
      advancements: number;
    }
  /**
   * Install 1 card from HQ or Archives. The Corp picks the card and its
   * destination (CR 1.15.2, 8.5.16b) and pays the install cost unless
   * `ignoreInstallCost` is set.
   */
  | {
      kind: "install_from_hq_or_archives";
      /** The card may not be an agenda. */
      excludeAgenda?: boolean;
      /** The destination may not be the source's server. */
      excludeSourceServer?: boolean;
      /** The text ignores the install cost, or all costs. */
      ignoreInstallCost?: boolean;
      /** The text has no "may": a card is installed if one can be. */
      required?: boolean;
      /** Set by the engine: the card the Corp picked. */
      cardIds?: string[];
    }
  /**
   * May install 1 facedown card from Archives. The Corp picks the card
   * and its destination.
   */
  | { kind: "may_install_facedown_from_archives"; cardIds?: string[] }
  /**
   * An ability has the Corp install a Corp card through the install
   * procedure (CR 8.5.16). Without `cardId` the Corp first picks the card
   * from `from` (CR 1.15.2); then, without `serverId`, the destination
   * (CR 8.5.16b), among those the fields allow; then the cards to trash
   * first (CR 8.5.6).
   */
  | {
      kind: "install_corp_card";
      /** The card. Omitted: the Corp picks one from `from`. */
      cardId?: string;
      /** Where the Corp picks the card from. Default HQ. */
      from?: Array<"hq" | "archives">;
      /** The card types it may pick. Default any installable Corp card. */
      cardTypes?: Array<"agenda" | "asset" | "ice" | "upgrade">;
      /** A subtype the card must have: "a barrier" (Building Blocks). */
      subtype?: string;
      /** The text has no "may": a card is installed if one can be. */
      required?: boolean;
      /** "Install up to N cards (one at a time)": the picks left. */
      count?: number;
      /** The destination, once declared; `__new_remote__` for a new remote. */
      serverId?: string;
      /** "Ignoring the install cost" (CR 1.16.5a). */
      ignoreInstallCost?: boolean;
      /** "Ignoring all costs": additional costs too (CR 1.16.5c). */
      ignoreAllCosts?: boolean;
      /**
       * "Install and rez ..., ignoring credit costs" (Ob Superheavy
       * Logistics): the install and the rez ignore every cost in credits,
       * additional costs in credits too; one that is not credits still
       * applies (CR 1.16.5b).
       */
      ignoreCreditCosts?: boolean;
      /** "Paying N less" (CR 1.16.2). */
      discount?: number;
      /** Rezzed once installed, ignoring its credit cost (CR 8.5.15). */
      rez?: boolean;
      /** That rez ignores all costs, additional costs too (CR 1.16.5c). */
      rezIgnoringAllCosts?: boolean;
      /**
       * That rez pays the rez cost: "(paying all costs)" (Restore, Ad
       * Blitz), "paying a total of N less" (Reanimation Protocol). A card
       * the Corp then cannot pay to rez is installed and revealed
       * (CR 8.5.13d, 8.7.2b.ex3).
       */
      rezPaying?: boolean;
      /**
       * "If able" (Ad Blitz): only a card the Corp can then pay to rez is
       * offered (CR 8.5.13d.ex2).
       */
      rezIfAble?: boolean;
      /**
       * "Paying a total of N less": the Corp divides N between the install
       * cost and the rez cost (CR 1.16.2f).
       */
      totalLess?: number;
      /**
       * Set by the engine: the part of `totalLess` the Corp declared off
       * the install cost, at the start of step 8.5.16d (CR 1.16.2f).
       */
      installDiscount?: number;
      /**
       * "If you rezzed a piece of non-liability ice this way, take 1 bad
       * publicity" (Reanimation Protocol).
       */
      badPublicityIfRezzedNotSubtype?: string;
      /** A server that may not be the destination. */
      excludeServerId?: string;
      /** A server whose root may not be the destination (Vaporframe Fabricator). */
      excludeRootOfServerId?: string;
      /** The only server that may be the destination (Minelayer). */
      onlyServerId?: string;
      /** "A remote server" or "a central server". */
      serverKind?: "remote" | "central";
      /** "In the root of": not protecting a server. */
      inRoot?: boolean;
      /** "In a new server" / "creating a new remote server" (CR 8.5.2a). */
      newRemote?: boolean;
      /** Advancement counters placed on it once installed. */
      advancements?: number;
      /** "You cannot score that card this turn." */
      cannotScoreThisTurn?: boolean;
      /** "You cannot score or rez that card this turn" (Mitosis). */
      cannotScoreOrRezThisTurn?: boolean;
      /**
       * "You cannot score or rez that card until your next turn begins"
       * (Saraswati Mnemonics, Mushin No Shin).
       */
      cannotScoreOrRezUntilNextTurn?: boolean;
      /**
       * Every card of "up to N" goes in one server: "in the root of and/or
       * protecting that server" (Director Haas' Pet Project). The first
       * card picks it; each later one goes there.
       */
      oneServer?: boolean;
      /**
       * Each card of "up to N" in a different server: "no more than a
       * single piece of ice per server" (NEXT Design).
       */
      differentServers?: boolean;
      /**
       * Set by the engine: the cards earlier picks of this instruction
       * installed, for `oneServer` and `differentServers`.
       */
      earlierCardIds?: string[];
      /**
       * "If the Runner is still tagged, place N advancement counters on
       * that agenda" (IP Enforcement).
       */
      advancementsIfRunnerTagged?: number;
      /**
       * Then host the source operation on the installed card as a
       * condition counter (Casting Call; CR 3.5.1a, 1.13.6d).
       */
      thenHostSourceAsCondition?: boolean;
      /**
       * Then remove every other copy of the card in Archives from the game
       * (Restore).
       */
      thenRemoveOtherCopiesInArchives?: boolean;
      /** "Reveal and install" (Synapse Global; CR 1.21.3). */
      reveal?: boolean;
      /** Greasing the Palm: then may remove 1 tag to place 1 advancement on it. */
      thenMayRemoveTagToAdvance?: boolean;
      /** Mercia B4LL4RD: then move the source to the root of that server. */
      thenMoveSourceToServerRoot?: boolean;
      /** BANGUN: installed faceup, by the Corp's choice (CR 1.2.1). */
      faceup?: boolean;
      /**
       * Where a set-aside card goes when it is not installed: "If you do
       * not, add it to HQ" (Off the Books), or back into R&D, shuffled.
       */
      ifNotInstalled?: "add_to_hq" | "shuffle_into_rd";
      /**
       * "Directly inward from this ice" (Brân 1.0, Bloom, Howler): the
       * source ice's server, directly inward of it (CR 8.5.2d).
       */
      inwardOfSource?: boolean;
      /**
       * Ice at a position protecting the server, counted from the
       * outermost (0): "in the innermost position" (Mti Mwekundu), "in the
       * same position as the ice that was trashed" (Mutate). Set by the
       * engine once the Corp picks a position for `anyPosition`.
       */
      icePosition?: number | "innermost";
      /**
       * "In any position protecting a server" (Timely Public Release): the
       * Corp picks the position with the server (CR 8.5.16b).
       */
      anyPosition?: boolean;
      /**
       * Howler: "When this run ends, if you installed a piece of ice this
       * way, trash this ice and derez the ice you installed."
       */
      thenTrashSourceAndDerezAtRunEnd?: boolean;
      /**
       * Mti Mwekundu: "The Runner moves to that ice and approaches it. If
       * this is not the first time they have approached ice this run, they
       * may jack out."
       */
      thenRunnerApproachesIt?: boolean;
      trashFirst?: boolean;
      /**
       * Set by the engine: the card the Corp picked (before `cardId` is
       * set), then the cards it trashes first.
       */
      cardIds?: string[];
    }
  /**
   * Brân 1.0: install 1 ice from HQ or Archives directly inward from this
   * ice, ignoring all costs. `trashFirst` asks which ice protecting the
   * server to trash first (CR 8.5.6b); `cardIds` are the ones chosen.
   */
  | {
      kind: "install_ice_inward_free";
      cardId?: string;
      trashFirst?: boolean;
      cardIds?: string[];
    }
  /**
   * Howler: install and rez a bioroid ice from HQ or Archives, inward of
   * source, ignoring all costs; trash Howler and derez it at run end.
   */
  | { kind: "may_install_rez_bioroid_inward" }
  | {
      kind: "may_install_from_heap";
      types: Array<"program" | "hardware" | "resource">;
      discount?: number;
    }
  | {
      kind: "install_from_heap";
      types: Array<"program" | "hardware" | "resource">;
      discount?: number;
    }
  | {
      kind: "may_install_from_grip";
      discount?: number;
      types?: Array<"program" | "hardware" | "resource">;
      subtype?: string;
    }
  /**
   * Greasing the Palm: may install one HQ card paying printed install cost.
   */
  | {
      kind: "may_install_from_hq_paying_costs";
      thenMayRemoveTagToAdvance?: boolean;
      /** Warm Reception: installed card cannot be scored this turn. */
      cannotScoreInstalledCardThisTurn?: boolean;
      excludeAgenda?: boolean;
    }
  /**
   * Advanced Assembly Lines: install one HQ card paying its install cost,
   * with no Decline (the printed install is not optional).
   */
  | {
      kind: "install_from_hq_paying_costs";
      excludeAgenda?: boolean;
    }
  /**
   * Digital Rights Management: may install 1 HQ card in a remote root paying costs.
   */
  | { kind: "may_install_from_hq_in_remote_root_paying_costs" }
  | { kind: "may_install_ice_from_hq_other_server_ignore_costs" }
  /**
   * Minelayer: may install 1 ice from HQ protecting the server that contains
   * the source ice, ignoring install cost.
   */
  | { kind: "may_install_ice_from_hq_protecting_this_server_ignore_costs" }
  | { kind: "may_install_and_rez_from_hq"; totalDiscount: number }
  | { kind: "install_hosted_card_ignore_costs"; cardId: string }
  /**
   * Arella Salvatore: may install from HQ ignoring costs, then place
   * `amount` advancement counters on the installed card.
   */
  | {
      kind: "may_install_from_hq_ignore_costs_then_place_advancements";
      amount: number;
    }
  /**
   * Reboot: install up to `max` cards from heap into the installed area facedown
   * (ignore costs); interactive multi-pick with Done.
   */
  | { kind: "install_up_to_from_heap_facedown"; max: number }
  /** Internal: continue Reboot after each facedown install. */
  | {
      kind: "install_up_to_from_heap_facedown_continue";
      remaining: number;
      justInstalledId?: string;
    }
  /**
   * Saraswati: install 1 HQ card on a remote root, place `amount`
   * advancements, forbid score/rez until next Corp turn begins.
   */
  | {
      kind: "install_from_hq_on_remote_root_place_advancement_cannot_score_or_rez_until_next_corp_turn";
      amount: number;
    }
  | {
      kind: "may_install_ice_from_hq_discount_then_move_source";
      discount: number;
    }
  /** A Teia: may install from HQ on another remote ignoring costs. */
  | {
      kind: "may_install_from_hq_on_other_remote_ignore_costs";
      cannotScoreInstalledCardThisTurn?: boolean;
    }
  /**
   * "You may install 1 card from Archives, ignoring all costs" (Project
   * Ingatan); Mycoweb's "1 piece of ice" is `cardTypes: ["ice"]`.
   */
  | {
      kind: "may_install_from_archives_ignore_costs";
      cardTypes?: Array<"agenda" | "asset" | "ice" | "upgrade">;
    }
  /**
   * Retirement Plan: install 1 agenda/asset/ice from Archives paying
   * install cost (mandatory; no Decline).
   */
  | {
      kind: "install_from_archives";
      types: Array<"agenda" | "asset" | "ice" | "upgrade">;
    }
  /** Synapse Global: may install from HQ ignoring costs. */
  | {
      kind: "may_install_from_hq_ignore_costs";
      /** "Reveal and install" (Synapse Global, CR 1.21.3). */
      reveal?: boolean;
    }
  /**
   * Vaporframe Fabricator onTrash: may install from HQ ignoring costs, but
   * cannot install into the root of the server that hosted the source.
   * Ice protecting that server remains legal.
   */
  | { kind: "may_install_from_hq_ignore_costs_exclude_source_server" }
  /** Arissana: install program from grip paying full install cost. */
  | {
      kind: "install_program_from_grip_paying_cost";
      cardId?: string;
      trackOnRunEndTrashUnlessSubtype?: string;
    }
  /**
   * Kakurenbo: may install 1 agenda/asset/upgrade from Archives in a remote
   * root (paying install cost), then place `amount` advancements on it.
   */
  | {
      kind: "may_install_from_archives_in_remote_root_with_advancements";
      amount: number;
    }
  /** Internal: install set-aside program/virtual without shuffling rest. */
  | { kind: "install_set_aside"; cardId: string; discount: number }
  /** Internal: after Gachapon install/decline — choose shuffle then RFG rest. */
  | { kind: "install_gachapon_after_choice" }
  /**
   * The program a search found and installed: Beta Build returns it to the
   * top of the stack when the run ends, Kabonesa Wu removes it from the
   * game when the turn ends.
   */
  | {
      kind: "mark_installed_program";
      cardId: string;
      until: "run_end_return_to_stack" | "turn_end_remove_from_game";
    }
  /**
   * Reanimation Protocol: install and rez 1 ice from Archives paying
   * `totalDiscount` less combined; if rezzed ice lacks subtype
   * `badPublicityIfNotSubtype`, take 1 bad publicity.
   */
  | {
      kind: "install_and_rez_ice_from_archives";
      totalDiscount: number;
      badPublicityIfNotSubtype?: string;
    }
  | {
      kind: "install_and_rez_asset_or_upgrade_free";
      cardId?: string;
      cardIds?: string[];
    }
  /**
   * Install and rez 1 card from Archives ignoring all costs
   * (Trust Operation). Targets asset / upgrade / ice (and agendas install
   * without rez). The Corp picks the card; `cardIds` is that pick, set by
   * the engine, and card data does not author it. The card goes to a new
   * remote server.
   */
  | { kind: "install_and_rez_from_archives_free"; cardIds?: string[] }
  | { kind: "install_resource_discount"; discount: number }
  /**
   * Install 1 card from grip among `types`, paying `discount`¢ less
   * (Rigging Up / Career Fair–class). Opens a choice when multiple
   * affordable candidates exist; sole candidate auto-installs.
   * When `mayCharge`, after install offer may-charge of that card if able
   * (CR §10.10; Hyperbaric ruling — onInstall / powerCountersOnInstall
   * resolve before the may-charge check).
   */
  | {
      kind: "install_from_grip_discount";
      types: Array<"program" | "hardware" | "resource">;
      discount: number;
      mayCharge?: boolean;
      /** Topan: Effect after the chosen card installs (baked into choice options). */
      thenOnInstall?: Effect;
    }
  /** KPI: install 1 ice from HQ ignoring costs (any server; mandatory choose). */
  | { kind: "install_ice_from_hq_ignore_costs" }
  /**
   * Monolith: on install, may install up to `remaining` programs from grip,
   * each paying `discount`¢ less.
   */
  | {
      kind: "install_up_to_n_programs_from_grip_discount";
      remaining: number;
      discount: number;
    }
  /**
   * Scavenge: install 1 program from grip or heap, paying the install cost
   * of the program most recently trashed via `trash_own_program` less
   * (`state.turn.lastTrashedOwnProgramInstallCost`).
   */
  | { kind: "install_scavenge_program" }
  | {
      kind: "may_install_program_hardware_from_last_runner_discarded";
    }
  | { kind: "install_from_runner_score" }
  | { kind: "may_install_one_hosted_program" }
  | { kind: "install_hosted_program"; cardId: string }
  /**
   * Paule's Café: may install 1 hosted program/hardware; optional first-this-turn
   * −1¢ per unique ♦ connection installed.
   */
  | {
      kind: "may_install_one_hosted_card";
      firstThisTurnDiscountPerUniqueConnection?: boolean;
    }
  | {
      kind: "install_hosted_card";
      cardId: string;
      firstThisTurnDiscountPerUniqueConnection?: boolean;
    }
  /** Shipment from MirrorMorph: install up to max from HQ paying costs. */
  | { kind: "install_up_to_from_hq_paying_costs"; max: number }
  | { kind: "install_program_from_grip" }
  | { kind: "install_supplier_turn_begin" }
  | { kind: "install_supplier_hosted"; cardId: string }
  | { kind: "install_hayley_same_type_from_grip" }
  | { kind: "install_hayley_grip_card"; cardId: string }
  | { kind: "install_hosted"; discount?: number }
  | {
      kind: "install_street_peddler_hosted_card";
      cardId: string;
      discount?: number;
    }
  | { kind: "install_agenda_faceup" }
  | { kind: "install_from_grip_ignore_cost" }
  | { kind: "install_davinci_resolve"; cardId: string }
  | { kind: "may_install_from_hq_or_archives_ignore_costs" }
  | {
      kind: "install_asset_from_hq_rez_discount";
      discount?: number;
    }
  | { kind: "install_and_rez_x_advertisements_from_hq_or_archives" }
  | { kind: "install_from_grip_facedown" }
  | { kind: "install_facedown"; cardId: string }
  | { kind: "install_top_n_of_stack_facedown"; amount: number }
  | { kind: "install_chatterjee_program_discount" }
  | {
      kind: "install_chatterjee_program_resolve";
      cardId: string;
      discount: number;
    }
  | { kind: "install_from_hq_new_remote" }
  | { kind: "may_install_drawn_agenda"; cardId: string }
  | { kind: "install_agenda"; cardId: string }
  | {
      kind: "install_resolve";
      cardId: string;
      lookedIds: string[];
      discount?: number;
    }
  | { kind: "install_up_to_n_from_archives_paying"; max?: number }
  | { kind: "install_remote"; cardId: string }
  | { kind: "install_customized_secretary_hosted_program" }
  | { kind: "may_install_ice_from_hq_inward_of_source_ignore_costs" }
  | { kind: "install_2_from_hq_ignore_costs" }
  /**
   * Leaf: a search of the stack is complete. The stack is shuffled
   * (CR 8.7.3), then the found card, if any (`cardId` empty: the Runner
   * found nothing, CR 8.7.2e), is installed through `install_runner_card`
   * (`effects/install/runnerStackSearchInstall.ts`).
   */
  | {
      kind: "install_found_stack_card";
      cardId: string;
      /** "Paying N less". */
      discount?: number;
      /** "Ignoring the install cost" or "ignoring all costs" (CR 1.16.5). */
      ignoreCosts?: "install" | "all";
      /** What the text does to the card once it is installed. */
      then?: Effect;
      /** The Runner declined a "you may search" (CR 9.6.9c): only the printed shuffle (CR 1.2.1). */
      declined?: boolean;
    }
  | {
      kind: "install_ice_from_hq_outermost_remote_ignore_costs_place_advancements";
      advancements?: number;
    }
  | { kind: "install_and_rez_from_archives_paying_costs_rfg_other_copies" }
  | { kind: "may_install_diana_program_from_grip_ignoring_costs" }
  | { kind: "install_diana_program_resolve"; cardId: string }
  | { kind: "install_asa_non_agenda_same_server" }
  | {
      kind: "install_jinja_drawn_ice";
      cardId: string;
      serverId: string;
      discount?: number;
    }
  | { kind: "install_compile_program" }
  | {
      kind: "install_compile_resolve";
      cardId: string;
      zone: "stack" | "heap";
    }
  | { kind: "install_reclaim_from_heap" }
  | { kind: "install_reclaim_resolve"; cardId: string }
  | { kind: "install_mti_ice_innermost_from_hq" }
  | {
      kind: "may_install_crowdfunding_from_heap_ignore_costs";
      minSuccessfulRuns: number;
    }
  | { kind: "install_crowdfunding_resolve" }
  | { kind: "install_ice_hq_or_archives_any_position_ignore_costs" }
  | { kind: "install_mushin_from_hq_root" }
  /**
   * Retrieval Run: if successful, instead of breaching Archives, the Runner
   * may install 1 program from the heap, ignoring all costs.
   */
  | { kind: "may_install_heap_program_instead_of_breach" }
  | {
      /** Test Run. Engine-built steps fill `from`, then `cardIds`. */
      kind: "install_program_from_stack_or_heap_free";
      from?: "stack" | "heap";
      cardIds?: string[];
    }
  /**
   * NEXT Design onGameStart: may install up to `remaining` ice from HQ, ≤1
   * per server, ignoring all costs; then draw until HQ has `thenDrawToHq`.
   */
  | {
      kind: "may_install_next_design_ice";
      remaining: number;
      usedServerIds: string[];
      thenDrawToHq: number;
    }
  /** Leaf: install a set-aside program paying `discount`¢ less; shuffle remainder. */
  | { kind: "install_set_aside_program"; cardId: string; discount: number }
  /** Leaf: install a specific heap card paying `discount`¢ less. */
  | { kind: "install_heap_card"; cardId: string; discount: number }
  /**
   * Leaf: an ability installs the Runner card `cardId` from `from` through
   * the Runner install procedure (CR 8.5.16;
   * `effects/install/runnerEffectInstall.ts`). The engine fills `onto`
   * (the destination, CR 8.5.16b), `cardIds` (the programs trashed first,
   * CR 8.5.6c) and `installCostX` (CR 8.5.11b) as the Runner chooses them.
   */
  | {
      kind: "install_runner_card";
      cardId: string;
      from: "grip" | "heap" | "stack" | "set-aside" | "hosted";
      /** The host of a card installed from `hosted`. */
      hostedOn?: string;
      /** "Paying N less". */
      discount?: number;
      /** "Ignoring the install cost" or "ignoring all costs" (CR 1.16.5). */
      ignoreCosts?: "install" | "all";
      /** Installed facedown (CR 8.1.4). */
      facedown?: boolean;
      /** The Runner card the text says to install it onto. */
      hostId?: string;
      /** The text says to install it on a piece of ice (Muse). */
      onIce?: boolean;
      /** The declared destination: the rig, a piece of ice or a card. */
      onto?: "rig" | { iceId: string } | { hostId: string };
      /** The installed programs trashed first. */
      cardIds?: string[];
      /** X in an install cost of X, once chosen. */
      installCostX?: number;
      /** The grip card trashed for Patchwork's discount, once chosen. */
      patchworkGripCardId?: string;
      /**
       * Test Run's lingering effect: once installed, the card returns to the
       * top of the stack when the turn ends (CR 9.1.6). Marked after the
       * install, as the move makes it a new object (CR 1.12.1).
       */
      returnToStackAtTurnEnd?: boolean;
      /**
       * What the text does to "that card" once it is installed (Topan's meat
       * damage, Rigging Up's power counter). Skipped when nothing is
       * installed: the instruction refers to an install that did not happen.
       */
      then?: Effect;
      /**
       * What the text does when the card is not installed: "If you do not,
       * add it to your grip" (Mutual Favor), "otherwise, trash it"
       * (Eureka!). Runs once the card is back where it was (CR 8.5.14).
       */
      otherwise?: Effect;
    }
  /**
   * Rejig: bounce 1 installed program/hardware to grip, then install 1
   * program/hardware from grip paying X¢ less (X = printed install cost of
   * the bounced card).
   */
  | { kind: "install_rejig_bounce" }
  /** Leaf: install a specific stack card paying `discount`¢ less; shuffle rest. */
  | {
      kind: "install_stack_card";
      cardId: string;
      discount: number;
    };
