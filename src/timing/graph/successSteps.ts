/** The run's success phase (CR 11.4 step 5, CR 6.9.5); part of STEPS in timing/graph.ts. */
import { canSpendCredits } from "../../state/keywordsAndCredits/spendCredits.js";
import {
  openBreachReplacementChoice,
  skipSecurityTesting,
  hasCompetingBreachReplacement,
  runEventReplacesBreach,
} from "../breachReplacementOrder.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { setAttackedServer } from "../../state/uninstallAndPosition/runPosition.js";
import { abilitiesSuppressed } from "../../state/continuous/abilities.js";
import { noteRunHooks } from "../../state/run/runHooks.js";
import { checkpointAfterInstruction } from "../../legality/checkpoints.js";
import { onSuccessfulRunEnded } from "../../state/cardFlags/cardDeclarations.js";
import { noteInlineConditional } from "../../state/triggers/inlineConditionalHooks.js";
import { fireCorpIdentityFlippedSuccessfulHqOrRdRun } from "../../state/setupAndEnd/identityFlipHooks.js";
import { runnerAbilityCarrierIds } from "../../state/setupAndEnd/additionalIdentities.js";
import { runnerAvailableCredits } from "../../state/keywordsAndCredits/runnerCredits.js";
import type { GameState } from "../../state/types/game.js";
import type { ServerId } from "../../state/types/servers.js";
import type { Effect } from "../../effects/ir/effect.js";
import { serversMatchingSpec } from "../../state/run/runStart.js";
import { CR } from "../labels.js";
import { evalEffect } from "../../effects/eval.js";
import { noteValSuccessfulRunTrigger } from "../../effects/triggers/firstTimeEachTurnTriggers.js";
import { run } from "./stepHelpers.js";
import type { TimingStepDef } from "../graph.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import {
  SHARD_SERVERS,
  faceHiddenFromOpponent,
  gripInsteadOfBreachCards,
  hiddenGripCard,
} from "../../state/access/gripInsteadOfBreach.js";
import { declareRunSuccessful, setRunPhase } from "../../state/run/run.js";

export const SUCCESS_STEP_DEFS: Record<string, TimingStepDef> = {
  "run.success": run(
    "run.success",
    "sec_appendix_timing_structure_of_a_run_5_a",
    "11.4_5_a",
    "The run is declared successful.",
    "auto",
    (s) => {
      // The Runner breaches whether or not the run was declared successful
      // (CR 6.9.5b): Crisium Grid stops the declaration, not the breach.
      // Remote cease at the post-success checkpoint ends the run (CR 4.6.8e /
      // 10.3.1h) before breach.
      if (s.run?.endedTheRun) return "run.closePriorityWindows";
      // A choice open at this step (the hidden "Breach" question, Top Hat)
      // kept the competing breach replacements' choice waiting (CR 9.9.11a):
      // come back here to open it before the breach.
      if (s.run?.deferBreachReplacement && !s.pendingChoice)
        return "run.success";
      // An optional "instead of breaching" choice waits for the time the
      // breach would begin (CR 6.7.4c): come back here to open it.
      if (s.run?.breachInsteadDecisionFrom && !s.pendingChoice)
        return "run.success";
      // An access that replaces the breach (Pinhole Threading, Khusyuk)
      // happens where the breach would begin (CR 6.7.4b, 6.7.4c).
      if (s.run?.skipBreach && !s.pendingAccess?.replacesBreach)
        return "run.closePriorityWindows";
      return "run.breachLink";
    },
    {
      onResolve: (s) => {
        // The run is declared successful once (CR 6.9.5a), so its
        // successful-run abilities meet their trigger once (CR 9.6.4b). A psi
        // game or trace an ability started here (Adrian Seis) brings the
        // walk back to this step when it finishes: move on.
        if (!s.run) return;
        setRunPhase(s, "success");
        if (s.run.successPhaseResolved) {
          // The breach replacement the Runner chooses between (Security
          // Testing and Account Siphon) waits for any choice open then.
          if (s.run.deferBreachReplacement && !s.pendingChoice) {
            // A Shard installed or Top Hat already replaced the breach, so
            // Security Testing has nothing to replace and its first time is
            // spent (CR 9.9.11a, 9.3.2b); Account Siphon's was not applied.
            if (s.run.skipBreach) skipSecurityTesting(s);
            else openBreachReplacementChoice(s);
            // Nothing left to choose between: do not come back again.
            s.run.deferBreachReplacement = false;
          }
          if (s.run.breachInsteadDecisionFrom && !s.pendingChoice) {
            decideBreachInsteadNow(s);
          }
          return;
        }
        s.run.successPhaseResolved = true;
        // Track first successful HQ before the flag is set (PAN-Weave-class).
        let firstSuccessfulHq = false;
        // Track first successful central before HQ/RD/Archives flags (Zenit-class).
        let firstSuccessfulCentral = false;
        // "If successful" replacements (Sneakdoor Beta, Omar Keung) apply
        // only when the run can be declared successful on this server
        // (CR 6.9.5a): with Crisium Grid there, the run stays on it.
        if (
          (s.run?.redirectSuccessTo || s.run?.redirectSuccessChooseHqOrRd) &&
          successBlockedOn(s, s.run.attackedServerId)
        ) {
          s.run.redirectSuccessTo = undefined;
          s.run.redirectSuccessChooseHqOrRd = false;
        }
        // Sneakdoor: redirect attacked server before declaring success.
        if (s.run?.redirectSuccessChooseHqOrRd && !s.pendingChoice) {
          s.run.redirectSuccessChooseHqOrRd = false;
          openPendingChoose(s, {
            sourceId: s.run.runSourceId ?? s.runner.identityId,
            chooser: "runner",
            options: [
              {
                id: "hq",
                label: "Change attacked server to HQ",
                effect: {
                  op: "do",
                  action: { kind: "redirect_omar_success", serverId: "hq" },
                },
              },
              {
                id: "rd",
                label: "Change attacked server to R&D",
                effect: {
                  op: "do",
                  action: { kind: "redirect_omar_success", serverId: "rd" },
                },
              },
            ],
            logLine: `Omar Keung — choose HQ or R&D for successful run.`,
          });
        }
        if (s.run?.redirectSuccessTo) {
          const dest = s.run.redirectSuccessTo;
          log(
            s,
            `Redirect successful run from ${s.run.attackedServerId} to ${dest}.`,
          );
          setAttackedServer(s, dest);
          s.run.redirectSuccessTo = undefined;
        }
        // Crisium Grid / Flagship: runs against this server cannot be declared
        // successful. Leave successful as null — reaching Success Phase means
        // the run is also not declared unsuccessful (CR 6.8.4a). The Runner
        // still breaches (CR 6.9.5b), without what the run's source grants
        // "if successful" (Jailbreak's additional access).
        if (successBlockedOn(s, s.run!.attackedServerId)) {
          s.run!.successful = null;
          // A run-start "if successful, instead of breaching" (Burner,
          // Embezzle, Feint) never applies, so the Runner breaches (CR 6.7.4).
          if (s.run!.skipBreachFromRunStart) s.run!.skipBreach = false;
          const lost = s.run!.bonusAccessIfSuccessful ?? 0;
          if (lost > 0) {
            s.run!.bonusAccess = Math.max(0, (s.run!.bonusAccess ?? 0) - lost);
            s.run!.bonusAccessIfSuccessful = 0;
          }
          log(
            s,
            `Run reached Success Phase but cannot be declared successful (CR 6.8.4a).`,
          );
        } else {
          declareRunSuccessful(s);
          s.turn.successfulRunThisTurn = true;
          onSuccessfulRunEnded(s);
          s.turn.successfulRunCountThisTurn =
            (s.turn.successfulRunCountThisTurn ?? 0) + 1;
          // Embolus: remove 1 power counter from any rezzed Corp card with the flag.
          for (const card of Object.values(s.cards)) {
            if (
              !card?.rezzed ||
              card.side !== "corp" ||
              !card.removePowerCounterOnAnySuccessfulRun
            ) {
              continue;
            }
            if ((card.powerCounters ?? 0) <= 0) continue;
            card.powerCounters = (card.powerCounters ?? 0) - 1;
            log(
              s,
              `${card.title} — remove 1 power counter (successful run) → ${card.powerCounters}.`,
            );
          }
          // Checkpoint: the delayed meat damage of a successful trace
          // resolves now (CR 9.6.13c).
          for (const delayed of s.run!.delayedMeatDamageOnSuccess ?? []) {
            noteInlineConditional(s, {
              cardId: delayed.sourceId,
              abilityKey: "delayed-meat-on-successful-run",
              controller: "corp",
              mandatory: true,
              effect: {
                op: "do",
                action: { kind: "meat_damage", amount: delayed.amount },
              },
              logLine: `${s.cards[delayed.sourceId]?.title ?? delayed.sourceId}'s delayed ability becomes pending — the run is successful.`,
              independentOfSource: true,
            });
          }
          s.run!.delayedMeatDamageOnSuccess = [];
          // Bandwidth: remove tags granted this run if successful.
          {
            const n = s.run!.bandwidthTagsToRemoveOnSuccess ?? 0;
            if (n > 0) {
              const removed = Math.min(n, s.runner.tags);
              s.runner.tags -= removed;
              s.run!.bandwidthTagsToRemoveOnSuccess = 0;
              if (removed > 0) {
                log(
                  s,
                  `Bandwidth — remove ${removed} tag(s) (run successful) → ${s.runner.tags}.`,
                );
              }
            }
          }
          {
            const sid = s.run!.attackedServerId;
            if (!s.turn.successfulRunServersThisTurn.includes(sid)) {
              s.turn.successfulRunServersThisTurn.push(sid);
            }
            const isCentral =
              sid === "hq" || sid === "rd" || sid === "archives";
            if (
              isCentral &&
              !s.turn.successfulHqRunThisTurn &&
              !s.turn.successfulRdRunThisTurn &&
              !s.turn.successfulArchivesRunThisTurn
            ) {
              firstSuccessfulCentral = true;
            }
          }
          if (s.run!.attackedServerId === "hq") {
            firstSuccessfulHq = !s.turn.successfulHqRunThisTurn;
            s.turn.successfulHqRunThisTurn = true;
            for (const server of Object.values(s.servers)) {
              for (const id of server.root) {
                const up = s.cards[id];
                if (up?.trashSelfOnCorpSuccessfulHqRun && up.rezzed) {
                  noteInlineConditional(s, {
                    cardId: id,
                    abilityKey: "trash-self-on-corp-successful-hq-run",
                    controller: "corp",
                    mandatory: true,
                    effect: { op: "do", action: { kind: "trash_self" } },
                    logLine: `${up.title} becomes pending — Corp successful HQ run (trash self).`,
                  });
                }
              }
            }
          }
          if (s.run!.attackedServerId === "rd") {
            s.turn.successfulRdRunThisTurn = true;
          }
          if (
            s.run!.successful &&
            (s.run!.attackedServerId === "hq" ||
              s.run!.attackedServerId === "rd")
          ) {
            fireCorpIdentityFlippedSuccessfulHqOrRdRun(
              s,
              s.run!.attackedServerId,
            );
          }
          if (s.run!.successful) {
            const corpId = s.cards[s.corp.identityId];
            if (
              corpId?.flipIdentityOnSuccessfulCentralRun &&
              !corpId.identityFlipped &&
              (s.run!.attackedServerId === "hq" ||
                s.run!.attackedServerId === "rd" ||
                s.run!.attackedServerId === "archives")
            ) {
              noteInlineConditional(s, {
                cardId: s.corp.identityId,
                abilityKey: "flip-identity-on-successful-central-run",
                controller: "corp",
                mandatory: true,
                effect: { op: "do", action: { kind: "flip_identity" } },
                logLine: `${corpId.title} becomes pending — successful central run (flip identity).`,
              });
            }
          }
          if (s.run!.attackedServerId === "archives") {
            s.turn.successfulArchivesRunThisTurn = true;
          }
          s.turn.lastRunPassedUnrezzedIceIds = [
            ...(s.turn.currentRunPassedUnrezzedIceIds ?? []),
          ];
          log(s, `Run successful (CR 6.7.2).`);
          // Successful run (CR 6.9.5a): note its hooks for 10.3.1a, once the
          // turn's first-run facts are known. The
          // checkpoint marks them before the run's own "if successful"
          // effect resolves (CR 6.7.4c example 1: Ash's trace first).
          noteRunHooks(s, "successful_run", {
            firstSuccessfulHq,
            firstSuccessfulCentral,
          });
          if (
            (s.turn.successfulRunServerPending ?? []).length > 0 ||
            (s.turn.successfulRunPendingIds ?? []).length > 0 ||
            (s.turn.successfulRunOnRdPendingIds ?? []).length > 0 ||
            (s.turn.otherServerSuccessPendingIds ?? []).length > 0
          ) {
            checkpointAfterInstruction(s, "run.success");
          }
        }
        // Eden, Hades and Utopia Shard: "Whenever you make a successful run
        // on R&D (Archives, HQ), instead of breaching it, you may install
        // this resource from your grip, ignoring all costs." A conditional
        // ability that works from the grip (CR 9.1.8b), so it does not depend
        // on the card being active; the Runner chooses as it resolves. Only
        // a card in the grip when the run is declared successful meets the
        // trigger, so a card the run's own "if successful" draws (Jailbreak)
        // does not; they are noted after that draw, whose checkpoint would
        // otherwise stop for them with the drawn card still set aside
        // (CR 8.4.5b, 9.2.8a).
        // The Shard for this server is limit 1 per deck; a second copy
        // could only find the breach already replaced (CR 9.9.11a), so one
        // is noted, as one stand-in is.
        const noted: string[] = [];
        let standIn = false;
        if (s.run!.successful) {
          const server = s.run!.attackedServerId;
          noted.push(...gripInsteadOfBreachCards(s, server).slice(0, 1));
          // The Runner is asked here whenever a grip card the Corp or a
          // spectator cannot see could be a Shard, so whether the run stops
          // here does not tell them what the grip holds (CR 10.2.2a,
          // 10.2.2b). With no Shard it can install, the Runner's only
          // option is to breach as usual. The stand-in is picked when it is
          // noted, from the cards still hidden in the grip then.
          standIn =
            noted.length === 0 &&
            Boolean(server && SHARD_SERVERS.has(server)) &&
            hiddenGripCard(s) !== undefined;
        }
        // Steve Cambridge: "The first time each turn you make a successful
        // run on HQ" is spent by that run, whatever the heap holds
        // (CR 9.3.2b). The ability is optional and pending at the
        // checkpoint (CR 9.6.9): the Runner chooses 2 heap cards and the
        // Corp chooses which is removed (CR 1.14.5).
        if (
          s.run!.successful &&
          s.run!.attackedServerId === "hq" &&
          !s.turn.steveCambridgeUsedThisTurn
        ) {
          s.turn.steveCambridgeUsedThisTurn = true;
          // With fewer than 2 heap cards it can do nothing (CR 1.2.4), so it
          // is not made pending.
          for (const carrierId of s.runner.discardPile.length >= 2
            ? runnerAbilityCarrierIds(s)
            : []) {
            if (abilitiesSuppressed(s, carrierId)) continue;
            const idCard = s.cards[carrierId];
            if (!idCard?.steveCambridge) continue;
            noteInlineConditional(s, {
              cardId: carrierId,
              abilityKey: "steve-cambridge-heap",
              controller: "runner",
              mandatory: true,
              effect: {
                op: "choose",
                chooser: "runner",
                options: [
                  {
                    id: "accept",
                    label: "Choose 2 cards in your heap",
                    effect: {
                      op: "do",
                      action: { kind: "choose_heap_cards_corp_removes_one" },
                    },
                  },
                  {
                    id: "decline",
                    label: "Decline",
                    effect: {
                      op: "do",
                      action: {
                        kind: "gain_credits",
                        side: "runner",
                        amount: 0,
                      },
                    },
                  },
                ],
              },
              logLine: `${idCard.title} becomes pending — first successful HQ run this turn.`,
            });
            checkpointAfterInstruction(s, "run.success");
            break;
          }
        }
        // Security Testing ("gain 2¢") and Patron ("draw 2 cards"): the
        // first successful run each turn on the chosen server, instead of
        // breaching it. Pending in the run's success window, so the Runner
        // orders them with a Shard or the run's own "if successful" effect;
        // one that comes after the breach is replaced has nothing to
        // replace (CR 9.9.11, 9.9.11a, 9.2.8d). Against Account Siphon or
        // Showing Off the Runner chooses at the breach (CR 6.7.4c). Noted
        // after Steve Cambridge's checkpoint, with the run's own "if
        // successful", so they share a window.
        if (s.run!.successful) {
          const server = s.run!.attackedServerId;
          for (const id of s.runner.installed) {
            const card = s.cards[id];
            if (card?.namedServerId !== server) continue;
            if (card.securityTesting) {
              if (hasCompetingBreachReplacement(s)) {
                s.run!.deferBreachReplacement = true;
                continue;
              }
              noteInlineConditional(s, {
                cardId: id,
                abilityKey: "security-testing-instead-of-breach",
                controller: "runner",
                mandatory: true,
                effect: {
                  op: "do",
                  action: {
                    kind: "resolve_breach_replacement",
                    mode: "security_testing",
                  },
                },
                logLine: `${card.title} becomes pending — first successful run on ${server} this turn (gain 2¢ instead of breaching).`,
              });
            } else if (
              typeof card.patronChooseServerDrawInsteadOfBreach === "number"
            ) {
              noteInlineConditional(s, {
                cardId: id,
                abilityKey: "patron-instead-of-breach",
                controller: "runner",
                mandatory: true,
                effect: {
                  op: "do",
                  action: {
                    kind: "resolve_breach_replacement",
                    mode: "patron",
                  },
                },
                logLine: `${card.title} becomes pending — first successful run on ${server} this turn (draw instead of breaching).`,
              });
            }
          }
        }
        // onSuccessfulRun — note for 10.3.1a when actually successful.
        if (s.run!.successful) {
          for (const id of s.runner.installed) {
            const card = s.cards[id];
            if (!card?.caissaAdvanceOnSuccessfulRun || !card.hostId) continue;
            noteInlineConditional(s, {
              cardId: id,
              abilityKey: "caissa-advance-on-successful-run",
              controller: "runner",
              mandatory: true,
              effect: {
                op: "do",
                action: { kind: "advance_caissa_host_inward_or_install" },
              },
              logLine: `${card.title} becomes pending — successful run (Caïssa advance).`,
            });
          }
          // Mu Safecracker-class: may pay for bonus access on successful HQ/R&D.
          for (const id of s.runner.installed) {
            const card = s.cards[id];
            if (!card) continue;
            const attackedSid = s.run!.attackedServerId;
            const spec =
              attackedSid === "hq"
                ? card.onSuccessfulHqRunMayPayForBonusAccess
                : attackedSid === "rd"
                  ? card.onSuccessfulRdRunMayPayForBonusAccess
                  : undefined;
            if (!spec || spec.credits <= 0 || spec.bonusAccess <= 0) continue;
            const stealthOnly = Boolean(
              card.paidAbilitiesUseStealthCreditsOnly,
            );
            const canPay = stealthOnly
              ? canSpendCredits(
                  s,
                  "runner",
                  spec.credits,
                  { for: "use", cardId: id },
                  { stealth: "all" },
                )
              : runnerAvailableCredits(s) >= spec.credits;
            const options: Array<{
              id: string;
              label: string;
              effect: Effect;
            }> = [
              {
                id: "decline",
                label: "Decline",
                effect: {
                  op: "do",
                  action: { kind: "gain_credits", side: "runner", amount: 0 },
                },
              },
            ];
            if (canPay) {
              options.unshift({
                id: "pay-bonus-access",
                label: `Pay ${spec.credits}¢${stealthOnly ? " (stealth)" : ""} for +${spec.bonusAccess} access`,
                effect: {
                  op: "seq",
                  effects: [
                    stealthOnly
                      ? {
                          op: "do",
                          action: {
                            kind: "spend_stealth_credits",
                            amount: spec.credits,
                          },
                        }
                      : {
                          op: "do",
                          action: {
                            kind: "lose_credits",
                            side: "runner",
                            amount: spec.credits,
                          },
                        },
                    {
                      op: "do",
                      action: {
                        kind: "bonus_access",
                        amount: spec.bonusAccess,
                      },
                    },
                  ],
                },
              });
            }
            noteInlineConditional(s, {
              cardId: id,
              abilityKey: "may-pay-for-bonus-access-on-successful-central",
              controller: "runner",
              mandatory: true,
              effect: { op: "choose", chooser: "runner", options },
              logLine: `${card.title} becomes pending — successful ${attackedSid} run (may pay for bonus access).`,
            });
          }
          // Puppet Master: may place 1 advancement on a card that can be advanced.
          for (const id of s.corp.scoreArea) {
            const card = s.cards[id];
            if (!card?.onSuccessfulRunMayPlaceAdvancementOnCanBeAdvanced)
              continue;
            if (abilitiesSuppressed(s, id)) continue;
            noteInlineConditional(s, {
              cardId: id,
              abilityKey: "puppet-master-place-advancement-on-successful-run",
              controller: "corp",
              mandatory: true,
              effect: {
                op: "do",
                action: { kind: "tlm_puppet_master_place_advancement" },
              },
              logLine: `${card.title} becomes pending — successful run (may place advancement).`,
            });
          }
          // Dedicated Neural Net: first successful HQ each turn → psi; Corp chooses access.
          if (
            s.run!.attackedServerId === "hq" &&
            !s.turn.tlmDedicatedNeuralNetUsedThisTurn
          ) {
            for (const id of s.corp.scoreArea) {
              const card = s.cards[id];
              if (!card?.firstSuccessfulHqRunEachTurnPsiCorpChoosesAccess)
                continue;
              if (abilitiesSuppressed(s, id)) continue;
              s.turn.tlmDedicatedNeuralNetUsedThisTurn = true;
              noteInlineConditional(s, {
                cardId: id,
                abilityKey: "dedicated-neural-net-psi-on-first-successful-hq",
                controller: "corp",
                mandatory: true,
                effect: {
                  op: "do",
                  action: {
                    kind: "play_psi_game",
                    maxBid: 2,
                    // Only a psi win gives the Corp the choice (CR 7.3.4b).
                    ifBidsDiffer: {
                      op: "do",
                      action: { kind: "corp_choose_hq_access" },
                    },
                  },
                },
                logLine: `${card.title} becomes pending — first successful HQ (psi; Corp may choose access).`,
              });
              break;
            }
          }
          const src = s.run!.runSourceId;
          const fxRun = s.run!.onSuccessfulRunEffect;
          const tied = s.run!.successTiedToServers;
          const stillAllowed =
            !tied ||
            !src ||
            serversMatchingSpec(s, { servers: tied }).includes(
              s.run!.attackedServerId,
            );
          if (src && fxRun && !stillAllowed) {
            // Its "instead of breaching" does not apply either, so the
            // Runner breaches the server normally (CR 6.7.4a, 6.7.4b).
            if (s.run!.skipBreachFromRunStart) s.run!.skipBreach = false;
            log(
              s,
              `If successful does not trigger — ${s.run!.attackedServerId} is not a server this run could have chosen (CR ${CR.ifSuccessfulTiedToServer.number}).`,
            );
          } else if (
            src &&
            fxRun &&
            !(s.run!.deferBreachReplacement && runEventReplacesBreach(s))
          ) {
            // "If successful" is a conditional ability (CR 6.7.4): pending
            // with the Runner's other successful-run abilities, which the
            // Runner orders (CR 9.2.8d). It works from wherever its source
            // went (a played event is in the heap, CR 6.7.4b).
            noteInlineConditional(s, {
              cardId: src,
              abilityKey: "if-successful",
              controller: "runner",
              mandatory: true,
              effect: fxRun,
              logLine: `${s.cards[src]?.title ?? "The run"}'s "if successful" ability becomes pending (CR ${CR.ifSuccessful.number}).`,
              independentOfSource: true,
            });
          }

          if (standIn) {
            const id = hiddenGripCard(s);
            if (id) noted.push(id);
          }
          for (const id of noted) {
            noteInlineConditional(s, {
              cardId: id,
              abilityKey: "install-instead-of-breach",
              controller: "runner",
              mandatory: true,
              effect: {
                op: "do",
                action: { kind: "may_install_instead_of_breach" },
              },
              // The card is in the grip: the line does not name it
              // (CR 10.2.2a).
              logLine: `A card in the grip becomes pending — successful run (may install it instead of breaching).`,
              independentOfSource: true,
              // Hidden from the Corp and spectators even if the card leaves
              // the grip before it resolves, so a stand-in is never named
              // (CR 10.2.2a, 10.2.2b). A Shard they can see (a revealed
              // grip) stays open (CR 10.2.3b).
              sourceHiddenFromOpponent:
                standIn || faceHiddenFromOpponent(s, id),
            });
          }

          // Chrome City: Analog Dreamers — may instead of breaching R&D.
          if (
            s.turn.ccAnalogDreamersRun &&
            s.run!.attackedServerId === "rd" &&
            src
          ) {
            s.turn.ccAnalogDreamersRun = false;
            noteInlineConditional(s, {
              cardId: src,
              abilityKey: "analog-dreamers-may-instead-of-breach",
              controller: "runner",
              mandatory: true,
              effect: {
                op: "do",
                action: { kind: "may_breach_instead_analog_dreamers" },
              },
              logLine: `${s.cards[src]?.title ?? "Analog Dreamers"} becomes pending — successful R&D run (may instead of breach).`,
            });
          }

          // Top Hat: may access 1 of top N instead of breaching R&D.
          if (s.run!.successful && s.run!.attackedServerId === "rd") {
            for (const rid of s.runner.installed) {
              const hat = s.cards[rid];
              const n = hat?.mayInsteadOfBreachRdAccessOneOfTopN;
              if (!n) continue;
              noteInlineConditional(s, {
                cardId: rid,
                abilityKey: "top-hat-may-instead-of-breach",
                controller: "runner",
                mandatory: true,
                effect: {
                  op: "do",
                  action: { kind: "top_hat_may_instead_of_breach", n },
                },
                logLine: `${hat.title} becomes pending — successful R&D run (may instead of breach).`,
              });
              break;
            }
          }

          // First/second successful run this turn (Pravdivost / John / DreamNet /
          // Enhanced Vision genetics via Gene Conditioning Shoppe) plus
          // HQ / HQ-or-R&D / central / mark first-* above. Queue for 10.3.1a;
          // checkpoint after this instruction marks pending (phase 3) and may
          // cease an empty remote before breach (CR 10.3.1h).
          noteValSuccessfulRunTrigger(s);
          checkpointAfterInstruction(s, "run.success");
          if (s.run!.deferBreachReplacement && !s.pendingChoice) {
            openBreachReplacementChoice(s);
          }
        } else {
          // Crisium still fires server onSuccessfulRun? No — run wasn't successful.
          // Hokusai requires successful run — correctly skipped.
        }
      },
    },
  ),
  "run.breachLink": run(
    "run.breachLink",
    "sec_appendix_timing_structure_of_a_run_5_b",
    "11.4_5_b",
    "The Runner breaches the attacked server.",
    "auto",
    // An access replaced the breach (CR 6.7.4b): it happened at this step
    // (`startPendingAccess`), and the run goes on to its Run Ends Phase.
    (s) => (s.run?.skipBreach ? "run.closePriorityWindows" : "breach.begin"),
  ),
};

/**
 * The breach would begin (CR 6.9.5b): the Runner now decides whether to
 * carry out the "if successful" effect instead of breaching (CR 6.7.4c).
 * If another replacement applied meanwhile, the breach is no longer
 * expected and the effect has nothing to replace (CR 9.9.11a).
 */
function decideBreachInsteadNow(s: GameState): void {
  const run = s.run!;
  const sourceId = run.breachInsteadDecisionFrom!;
  const action = run.breachInsteadDecisionAction;
  run.breachInsteadDecisionFrom = undefined;
  run.breachInsteadDecisionAction = undefined;
  if (!action) return;
  run.breachInsteadDecidingNow = true;
  try {
    evalEffect({ state: s, sourceId }, { op: "do", action });
  } finally {
    if (s.run) s.run.breachInsteadDecidingNow = false;
  }
}

/**
 * A run on `serverId` cannot be declared successful: an ability of the
 * run (Flagship) or a rezzed upgrade in its root (Crisium Grid) says so.
 */
function successBlockedOn(s: GameState, serverId: ServerId): boolean {
  if (s.run?.cannotDeclareSuccessful) return true;
  const server = s.servers[serverId];
  if (!server) return false;
  return server.root.some((id) => {
    const c = s.cards[id];
    return c.rezzed && c.runsCannotBeSuccessful && !abilitiesSuppressed(s, id);
  });
}
