/**
 * Primitive kinds whose procedure is host.
 * The effect switch in eval.ts dispatches here.
 */
import { placePowerCounters } from "../../state/counters/powerCounters.js";
import { random } from "../../state/rng.js";
import { rezCard } from "../../state/rez/rez.js";
import { markFaceupWithoutRez, markNotRezzed } from "../../state/rez/active.js";
import { gripRevealed } from "../../state/cardFlags/cardDeclarations.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import { facedownInstalledRunnerCard } from "../../state/continuous/active.js";
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import {
  hostOutsideGameIdentity,
  outsideGameIdentitiesToHost,
} from "../../state/setupAndEnd/additionalIdentities.js";
import { cancelPendingIfSourceInactive } from "../../state/triggers/pendingAbilities.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { applyPrimitive, evalEffect } from "../eval.js";
import { chooseCards } from "../triggers/chooseCards.js";
import {
  hostCard,
  installConditionOnHost,
} from "../../state/hostingAndTrash/host.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";

export function applyHostKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "host_on_ice": {
      const ice = state.cards[action.iceId];
      if (
        !ice ||
        ice.type !== "ice" ||
        !(ice.subtypes ?? []).includes("bioroid")
      ) {
        log(state, `Bioroid Efficiency Research — invalid bioroid ice.`);
        return { ok: true };
      }
      // "Rez a piece of bioroid ice, ignoring all costs" (CR 1.16.5c), by
      // the rez procedure; then the card is hosted on it.
      const rezzed = rezCard(state, action.iceId, { costMode: "ignore_all" });
      if (!rezzed.ok) {
        log(state, `Bioroid Efficiency Research — ${rezzed.error}`);
        return { ok: true };
      }
      // "Install Bioroid Efficiency Research on that ice as a hosted
      // condition counter": installed onto its host (CR 1.13.6d, 8.5.16b).
      if (!installConditionOnHost(state, source.id, action.iceId)) {
        return { ok: true };
      }
      markFaceupWithoutRez(source);
      source.convertedInto = "counter";
      log(
        state,
        `Rez ${ice.title} ignoring costs; host ${source.title} as condition counter.`,
      );
      return { ok: true };
    }

    case "may_host_one_from_grip_facedown_then_draw": {
      const max = source.maxHostedCards ?? Infinity;
      const have = source.hostedCardIds?.length ?? 0;
      if (have >= max) {
        log(state, `${source.title} — hosted card limit reached.`);
        return { ok: true };
      }
      const grip = [...state.runner.hand];
      if (grip.length === 0) {
        log(state, `${source.title} — grip empty; cannot host.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...grip.map((cardId) => ({
            id: `host-grip:${cardId}`,
            label: `Host ${state.cards[cardId]!.title} facedown: draw 1`,
            effect: {
              op: "do" as const,
              action: {
                kind: "host_grip_card_facedown_then_draw" as const,
                cardId,
              },
            },
          })),
          {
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
          },
        ],
        logLine: `${source.title} — may host 1 from grip facedown to draw 1.`,
      });
      return { ok: true };
    }

    case "host_grip_card_facedown_then_draw": {
      const max = source.maxHostedCards ?? Infinity;
      const have = source.hostedCardIds?.length ?? 0;
      if (have >= max) {
        log(state, `${source.title} — hosted card limit reached.`);
        return { ok: true };
      }
      if (!state.runner.hand.includes(action.cardId)) {
        log(state, `Host from grip — ${action.cardId} not in grip.`);
        return { ok: true };
      }
      const card = state.cards[action.cardId]!;
      // Hosted facedown without being installed (CR 1.13.2a, 1.13.7d).
      hostCard(state, card.id, sourceId, { faceup: false });
      log(state, `${source.title} hosts a card facedown from grip.`);
      // Draw 1
      if (state.runner.deck.length === 0) {
        log(state, `Draw — stack empty.`);
        return { ok: true };
      }
      const drawn = state.runner.deck.shift()!;
      state.runner.hand.push(drawn);
      state.cards[drawn]!.zone = "runner:grip";
      log(state, `Runner draws 1 card.`);
      return { ok: true };
    }

    case "host_all_programs_from_grip": {
      // Madani: "Host any number of programs from your grip faceup on this
      // hardware. (They are not installed.)" The Runner chooses which,
      // none included (CR 1.15.2), then they are hosted, not installed
      // (CR 1.13.2a).
      const programs = state.runner.hand.filter(
        (id) => state.cards[id]?.type === "program",
      );
      if (action.cardIds === undefined) {
        // Which grip cards are programs is hidden from the Corp, so with any
        // card in the grip the Runner is asked, for up to the grip's size,
        // and the Corp sees neither how many programs are on offer nor
        // whether any is (CR 10.2.2a, 10.2.2b; as Paule's Café). The grip's
        // size is open (CR 10.2.3a): with an empty grip nothing is asked, as
        // the Corp knows already.
        return evalEffect(
          ctx,
          chooseCards({
            chooser: "runner",
            candidates: programs,
            count: state.runner.hand.length,
            optionCountHidden: !gripRevealed(state),
            upTo: true,
            purpose: "resume",
            label: `host on ${source.title}`,
            resume: { kind: "host_all_programs_from_grip" },
          }),
        );
      }
      const chosen = action.cardIds.filter((id) => programs.includes(id));
      for (const id of chosen) {
        hostCard(state, id, sourceId, { faceup: true });
      }
      log(
        state,
        `${source.title} hosts ${chosen.length} program(s) from grip.`,
      );
      return { ok: true };
    }

    case "may_host_one_program_or_hardware_from_grip_faceup": {
      const max = source.maxHostedCards ?? Infinity;
      const have = source.hostedCardIds?.length ?? 0;
      if (have >= max) {
        log(state, `${source.title} — hosted card limit reached.`);
        return { ok: true };
      }
      const grip = state.runner.hand.filter((id) => {
        const t = state.cards[id]?.type;
        return t === "program" || t === "hardware";
      });
      // Which grip cards are programs or hardware is hidden from the Corp,
      // so with any card in the grip the Runner is asked, and the Corp sees
      // neither how many are on offer nor whether any is (CR 10.2.2a,
      // 10.2.2b). With an empty grip the Corp knows already.
      if (state.runner.hand.length === 0) {
        log(state, `${source.title} — no program/hardware in grip to host.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        optionCountHidden: !gripRevealed(state),
        options: [
          ...grip.map((cardId) => ({
            id: `host-grip-faceup:${cardId}`,
            label: `Host ${state.cards[cardId]!.title} faceup`,
            effect: {
              op: "do" as const,
              action: {
                kind: "host_grip_program_or_hardware_faceup" as const,
                cardId,
              },
            },
          })),
          {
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
          },
        ],
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        logLine: `${source.title} — may host 1 program or hardware from grip faceup.`,
      });
      return { ok: true };
    }

    case "host_grip_program_or_hardware_faceup": {
      const max = source.maxHostedCards ?? Infinity;
      const have = source.hostedCardIds?.length ?? 0;
      if (have >= max) {
        log(state, `${source.title} — hosted card limit reached.`);
        return { ok: true };
      }
      if (!state.runner.hand.includes(action.cardId)) {
        log(state, `Host from grip — ${action.cardId} not in grip.`);
        return { ok: true };
      }
      const card = state.cards[action.cardId]!;
      if (card.type !== "program" && card.type !== "hardware") {
        log(state, `Host from grip — not a program or hardware.`);
        return { ok: true };
      }
      // Hosted without being installed (CR 1.13.2a, 1.13.7b).
      hostCard(state, card.id, sourceId, { faceup: true });
      log(state, `${source.title} hosts ${card.title} faceup from grip.`);
      return { ok: true };
    }

    case "host_hardware_on_icebreaker": {
      const br = state.cards[action.icebreakerId];
      if (!br || !state.runner.installed.includes(action.icebreakerId)) {
        log(state, `host_hardware_on_icebreaker — invalid icebreaker.`);
        return { ok: true };
      }
      hostCard(state, source.id, action.icebreakerId, { installed: true });
      if (source.hostGainsAiSubtype) {
        const subs = new Set(br.subtypes ?? []);
        subs.add("ai");
        br.subtypes = [...subs];
        if (br.breaker && br.breaker.breaksSubtype !== "*") {
          // Adjusted Matrix: AI + break any via lose-click interface.
        }
        log(state, `${br.title} gains AI (${source.title}).`);
      }
      if (source.hostGainsLoseClickBreakAnySubroutine) {
        const abs = br.paidAbilities ? [...br.paidAbilities] : [];
        abs.push({
          id: `${source.defId}-lose-click-break`,
          label: "Lose [click]: Break 1 subroutine",
          clickCost: 1,
          creditCost: 0,
          cost: { clicks: 1 },
          windows: ["encounter_paw"],
          effect: {
            op: "do",
            action: { kind: "break_any_subroutine" },
          },
        });
        br.paidAbilities = abs;
        if (br.breaker) br.breaker.breaksSubtype = "*";
      }
      if (source.hostGainsPumpAbility) {
        const { credits, strength } = source.hostGainsPumpAbility;
        const abs = br.paidAbilities ? [...br.paidAbilities] : [];
        abs.push({
          id: `${source.defId}-pump`,
          label: `${credits}¢: +${strength} strength`,
          clickCost: 0,
          creditCost: credits,
          cost: { credits },
          windows: ["encounter_paw"],
          effect: {
            op: "do",
            action: { kind: "pump_strength", amount: strength },
          },
        });
        br.paidAbilities = abs;
      }
      log(state, `${source.title} hosted on ${br.title}.`);
      return { ok: true };
    }

    case "host_top_of_stack_on_source": {
      const top = state.runner.deck[0];
      if (!top) {
        log(state, `${source.title} — stack empty; cannot host.`);
        return { ok: true };
      }
      const card = state.cards[top]!;
      // Hosted without being installed (CR 1.13.2a, 1.13.7b).
      hostCard(state, card.id, sourceId, { faceup: true });
      log(state, `${source.title} hosts ${card.title} from stack faceup.`);
      return { ok: true };
    }

    case "host_gmod_identity_from_outside_game": {
      const requireMismatch =
        action.requireFactionMismatchWithRunnerIdentity !== false;
      const candidates = outsideGameIdentitiesToHost(state, requireMismatch);
      if (candidates.length === 0) {
        return {
          ok: false,
          error:
            "DJ Fenris requires a legal g-mod identity in the outside-game pile that does not match your identity's faction.",
          cites: [
            CR.additionalIdentity,
            CR.additionalIdentitiesPile,
            CR.whenInstalled,
          ],
        };
      }
      if (candidates.length === 1) {
        hostOutsideGameIdentity(state, sourceId, candidates[0]!);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((cardId) => ({
          id: `fenris-host:${cardId}`,
          label: `Host ${state.cards[cardId]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "host_gmod_identity" as const,
              cardId,
              requireFactionMismatchWithRunnerIdentity: requireMismatch,
            },
          },
        })),
        logLine: `${source.title} — choose a g-mod identity to host (CR 1.5.4a).`,
      });
      return { ok: true };
    }

    case "host_gmod_identity": {
      const requireMismatch =
        action.requireFactionMismatchWithRunnerIdentity !== false;
      const candidates = outsideGameIdentitiesToHost(state, requireMismatch);
      if (!candidates.includes(action.cardId)) {
        return {
          ok: false,
          error: `${action.cardId} is not a legal DJ Fenris host.`,
          cites: [CR.additionalIdentity, CR.additionalIdentitiesPile],
        };
      }
      hostOutsideGameIdentity(state, sourceId, action.cardId);
      return { ok: true };
    }

    case "host_random_hq": {
      const hq = state.corp.hand;
      if (hq.length === 0) {
        log(state, `${source.title} — HQ empty.`);
        return { ok: true };
      }
      // Detente: "host 1 card from HQ at random faceup on this hardware.
      // (It is not installed or rezzed.)"
      const cardId = hq[Math.floor(random(state) * hq.length)]!;
      const card = state.cards[cardId]!;
      hostCard(state, card.id, sourceId, { faceup: true });
      markNotRezzed(card);
      log(state, `${source.title} hosts ${card.title} from HQ faceup.`);
      return { ok: true };
    }

    case "host_stack_card_on_source": {
      if (!state.runner.deck.includes(action.cardId)) {
        log(state, `Host stack card — ${action.cardId} not in stack.`);
        return { ok: true };
      }
      const card = state.cards[action.cardId]!;
      // Hosted without being installed (CR 1.13.2a, 1.13.7b).
      hostCard(state, card.id, sourceId, { faceup: true });
      log(state, `${source.title} hosts ${card.title} faceup (not installed).`);
      return { ok: true };
    }

    case "host_copy_from_grip": {
      const match = state.runner.hand.find(
        (id) => state.cards[id]?.title === action.title,
      );
      if (!match) {
        log(state, `${source.title} — no ${action.title} in grip to host.`);
        return { ok: true };
      }
      const card = state.cards[match]!;
      // Hosted without being installed (CR 1.13.2a, 1.13.7b).
      hostCard(state, card.id, sourceId, { faceup: true });
      log(state, `${source.title} hosts ${card.title} faceup (not installed).`);
      return { ok: true };
    }

    case "host_ice_program_on_self": {
      // Magnet: "choose 1 installed program hosted on a piece of ice". A
      // program on a Runner card (Dinosaurus, NetChip) is not (CR 1.2.1).
      const hosted: string[] = [];
      for (const id of Object.keys(state.cards)) {
        // A facedown card has no characteristics (CR 8.1.4a).
        const c = withCharacteristics(state, id);
        if (
          c?.type === "program" &&
          c.hostId &&
          c.hostId !== sourceId &&
          state.cards[c.hostId]?.type === "ice" &&
          state.runner.installed.includes(id)
        ) {
          hosted.push(id);
        }
      }
      if (hosted.length === 0) {
        log(state, `${source.title} — no hosted programs on other ice.`);
        return { ok: true };
      }
      const chosenId = (action as { cardId?: string }).cardId;
      if (!chosenId) {
        if (hosted.length === 1) {
          return applyPrimitive(ctx, {
            kind: "host_ice_program_on_self",
            cardId: hosted[0]!,
          } as Primitive);
        }
        openPendingChoose(state, {
          sourceId,
          chooser: "corp",
          options: hosted.map((id) => ({
            id: `magnet:${id}`,
            label: `Host ${state.cards[id]!.title} on ${source.title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "host_ice_program_on_self" as const,
                cardId: id,
              },
            },
          })),
        });
        return { ok: true };
      }
      if (!hosted.includes(chosenId)) {
        log(
          state,
          `${source.title} — chosen program is not a valid host target.`,
        );
        return { ok: true };
      }
      const prog = state.cards[chosenId]!;
      hostCard(state, prog.id, sourceId, { installed: true });
      // Magnet blanks hosted programs via continuous 9.12 (hostedProgramsLoseAbilities),
      // not an abilitiesBlanked stamp (CR 9.12.1d/e; not 9.10.1).
      // Still-pending instances die when the ability is blanked (CR 9.6.10).
      cancelPendingIfSourceInactive(
        state,
        (inst) => inst.sourceId !== chosenId,
      );
      log(state, `${source.title} hosts ${prog.title} (abilities blanked).`);
      return { ok: true };
    }

    case "host_installed_trojan_on_attacked_ice": {
      if (!state.run) {
        log(state, `host trojan — no active run.`);
        return { ok: true };
      }
      const sid = state.run.attackedServerId;
      const iceIds = state.servers[sid]?.ice ?? [];
      // A facedown installed Runner card has no subtypes, so it is no
      // trojan (CR 2.16.4, 8.1.4a).
      const trojans = state.runner.installed.filter(
        (id) =>
          !facedownInstalledRunnerCard(state, id) &&
          // Stryker disable next-line OptionalChaining,ArrayDeclaration: equivalent: every installed id has a card, and a card with no subtypes is no trojan whatever the fallback holds
          (state.cards[id]?.subtypes ?? []).includes("trojan"),
      );
      if (iceIds.length === 0 || trojans.length === 0) {
        log(state, `host trojan — no ice or no installed trojan.`);
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      for (const tid of trojans) {
        for (const iid of iceIds) {
          options.push({
            id: `host:${tid}:${iid}`,
            // The ice is named as the Runner sees it: an unrezzed ice by
            // its position, not its title (CR 10.2.2a).
            label: `Host ${state.cards[tid]!.title} on ${openCardName(state, iid, "runner")}`,
            effect: {
              op: "do",
              action: {
                kind: "host_program_on_ice",
                programId: tid,
                iceId: iid,
              },
            },
          });
        }
      }
      options.push({
        id: "decline",
        label: "Decline",
        effect: {
          op: "do",
          action: { kind: "gain_credits", side: "runner", amount: 0 },
        },
      });
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: `${source.title} — host an installed trojan on attacked ice.`,
      });
      return { ok: true };
    }

    case "host_program_on_ice": {
      const prog = state.cards[action.programId];
      const ice = state.cards[action.iceId];
      if (!prog || !ice || !state.runner.installed.includes(action.programId)) {
        log(state, `host_program_on_ice — invalid targets.`);
        return { ok: true };
      }
      hostCard(state, prog.id, action.iceId, { installed: true });
      log(state, `Host ${prog.title} on ${ice.title}.`);
      return { ok: true };
    }

    case "host_grip_program_or_hardware_with_power_equal_install_cost": {
      const grip = state.runner.hand.filter((id) => {
        const t = state.cards[id]?.type;
        return t === "program" || t === "hardware";
      });
      // Asked whenever the grip holds a card: whether one is a program or
      // hardware is hidden from the Corp (CR 10.2.2a, 10.2.2b). An empty grip
      // is open (CR 10.2.3a).
      if (state.runner.hand.length === 0) {
        log(state, `${source.title} — no program/hardware in grip to host.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...grip.map((cardId) => ({
            id: `pw-host:${cardId}`,
            label: `Host ${state.cards[cardId]!.title} (power = install cost)`,
            effect: {
              op: "do" as const,
              action: {
                kind: "host_grip_pw_card_with_power_equal_install_cost" as const,
                cardId,
              },
            },
          })),
          // CR 1.2.4: nothing to host, nothing happens.
          ...(grip.length === 0
            ? [
                {
                  id: "host-none",
                  label: "No card can be hosted",
                  effect: {
                    op: "do" as const,
                    action: {
                      kind: "gain_credits" as const,
                      side: "runner" as const,
                      amount: 0,
                    },
                  },
                },
              ]
            : []),
        ],
        // How many programs and hardware the grip holds is hidden from the
        // Corp unless the grip is revealed (CR 10.2.2a, 10.2.3b).
        optionCountHidden: !gripRevealed(state),
        // Stryker disable next-line StringLiteral: log text only; tests check the state, not the log (log-reading baseline)
        logLine: `${source.title} — host a program or hardware from grip with power = install cost.`,
      });
      return { ok: true };
    }

    case "host_grip_pw_card_with_power_equal_install_cost": {
      if (!state.runner.hand.includes(action.cardId)) {
        log(state, `Personal Workshop host — ${action.cardId} not in grip.`);
        return { ok: true };
      }
      const card = state.cards[action.cardId]!;
      if (card.type !== "program" && card.type !== "hardware") {
        log(state, `Personal Workshop host — not a program or hardware.`);
        return { ok: true };
      }
      // Hosted, not installed (CR 1.13.2a): it leaves the grip for Personal
      // Workshop's zone, faceup.
      hostCard(state, card.id, sourceId, { faceup: true });
      placePowerCounters(state, card, card.installCost ?? 0);
      log(
        state,
        `${source.title} hosts ${card.title} with ${card.powerCounters} power (install cost).`,
      );
      // A card with no install cost has no power counters: Personal
      // Workshop's static condition installs it at the next checkpoint
      // (CR 9.6.7a).
      return { ok: true };
    }

    case "host_on_ice_as_condition": {
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          const ice = state.cards[id];
          if (ice?.type !== "ice") continue;
          // Patch and Sub Boost print "a rezzed piece of ice"; Eavesdrop
          // prints "a piece of ice".
          if (action.rezzedOnly && !ice.rezzed) continue;
          targets.push(id);
        }
      }
      if (targets.length === 0) {
        log(state, `${source.title} — no ice to host on.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `host-cond:${id}`,
          label: `Host on ${state.cards[id]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "host_self_as_condition" as const,
              hostId: id,
            },
          },
        })),
        logLine: `${source.title} — choose ice to host as condition counter.`,
      });
      return { ok: true };
    }

    case "host_self_as_condition": {
      // Condition counters: CR 10.1.4. Hosting: CR 1.13.1, 1.13.12.
      const host = state.cards[action.hostId];
      if (!host || !source) return { ok: true };
      // A condition counter is a counter, not a card (CR 10.1.4, 1.9.5j, 1.13.6d,
      // 3.5.1a), so "cannot host cards" (Tithonium) never refuses it, rezzed
      // or not, and the Runner learns nothing of an unrezzed host.
      hostCard(state, sourceId, action.hostId, { faceup: true });
      source.convertedInto = "counter";
      // The engine marks an active Corp card rezzed; a Runner card is never
      // rezzed (CR 8.1.4f).
      if (source.side === "corp") markFaceupWithoutRez(source);
      log(
        state,
        // Stryker disable next-line StringLiteral: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
        `Host ${source.title} on ${openCardName(state, host.id, "runner")} as a condition counter (CR ${CR.cardToCounter.number}).`,
      );
      return { ok: true };
    }
    default:
      return null;
  }
}
