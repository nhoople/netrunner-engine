/**
 * An encounter ends (CR 6.9.3e): the one procedure every end of an
 * encounter calls, so its encounter-end conditions are met however it ended
 * (CR 6.1.3d, 6.1.4): the Runner passes the ice or an ability moves them
 * (run.movement), the ice leaves its position (CR 6.2.7c, 8.5.10), or the
 * run ends during it (CR 6.1.4, 6.9.6a). Each encounter's end is noted once.
 * Passing unrezzed ice is no encounter, so it notes nothing (CR 6.9.2c).
 */
import { STICK_AND_POKE_SUB_SUFFIX } from "../continuous/continuousSubs.js";
import { gainCredits } from "../keywordsAndCredits/gainCredits.js";
import { placePowerCounters } from "../counters/powerCounters.js";
import type { GameState } from "../types/game.js";
import { CR } from "../../timing/labels.js";
import {
  encounterFullyBrokenByRunner,
  subroutinesBrokenByRunnerCount,
} from "../turnAndActions/break.js";
import { noteRunHooks } from "./runHooks.js";
import { abilitiesSuppressed } from "../continuous/abilities.js";
import { noteInlineConditional } from "../triggers/inlineConditionalHooks.js";
import { noteRunnerClickLose } from "../turnAndActions/clickHooks.js";
import { trashCard } from "../hostingAndTrash/trash.js";
import { log } from "../setupAndEnd/createGame.js";

/**
 * Note the end of the encounter in progress, if it has not been noted:
 * the encounter-end hooks of the run hook table and the encounter-end
 * abilities of the ice, the Corp's identity, root cards and the breakers
 * the Runner used.
 */
export function noteEncounterEnds(s: GameState): void {
  const runState = s.run;
  const encounter = runState?.encounter;
  if (!runState || !encounter || encounter.endNoted) return;
  encounter.endNoted = true;
  const iceId = encounter.iceId;
  const ice = s.cards[iceId];
  if (!ice) return;
  // The encounter ends (CR 6.9.3e): note its hooks for 10.3.1a.
  noteRunHooks(s, "encounter_ends", { iceId });
  // Weyland Builder of Nations: first advanced-ice encounter end → 1 meat.
  if (
    !s.turn.bmFirstAdvancedIceEncounterEndMeatUsed &&
    (ice.advancementCounters ?? 0) > 0
  ) {
    const idCard = s.cards[s.corp.identityId];
    if (idCard?.firstAdvancedIceEncounterEndMeatDamageEachTurn) {
      s.turn.bmFirstAdvancedIceEncounterEndMeatUsed = true;
      noteInlineConditional(s, {
        cardId: idCard.id,
        abilityKey: "first-advanced-ice-encounter-end-meat",
        controller: "corp",
        mandatory: true,
        effect: {
          op: "do",
          action: { kind: "meat_damage", amount: 1 },
        },
        logLine: `${idCard.title} becomes pending — first advanced ice encounter ends (meat damage).`,
      });
    }
  }
  // Chum: if that boosted encounter ended without fully breaking → net.
  if (
    runState.chumActiveEncounter &&
    runState.chumActiveEncounter.iceId === iceId
  ) {
    const chumEnc = runState.chumActiveEncounter;
    runState.chumActiveEncounter = undefined;
    const fully = encounterFullyBrokenByRunner(runState.encounter);
    if (!fully && chumEnc.netDamageIfNotFullyBroken > 0) {
      // A delayed conditional ability met as this encounter ends;
      // it resolves in the reaction window after the encounter and
      // then expires (CR 9.6.13c), whether or not Chum is still
      // active (CR 9.10.1).
      const amount = chumEnc.netDamageIfNotFullyBroken;
      noteInlineConditional(s, {
        cardId: chumEnc.chumSourceId,
        abilityKey: "chum-net-damage-on-encounter-end",
        controller: "corp",
        mandatory: true,
        independentOfSource: true,
        effect: { op: "do", action: { kind: "net_damage", amount } },
        logLine: `Chum becomes pending — the encounter ended without the Runner fully breaking the ice (${amount} net damage; CR ${CR.delayedAbilityOnce.number}).`,
      });
    }
  }
  // Chief Slee: place power per unbroken sub when any encounter ends.
  // A subroutine that resolved is unbroken (CR 6.5.7a).
  {
    const unbroken =
      (runState.encounter?.broken.length ?? 0) -
      subroutinesBrokenByRunnerCount(runState.encounter);
    if (unbroken > 0) {
      for (const server of Object.values(s.servers)) {
        for (const rid of server.root) {
          const asset = s.cards[rid];
          if (
            !asset?.rezzed ||
            !asset.placePowerPerUnbrokenSubOnAnyEncounterEnd
          ) {
            continue;
          }
          placePowerCounters(s, asset, unbroken);
          log(
            s,
            `${asset.title} — place ${unbroken} power (unbroken subs on ${ice.title}) → ${asset.powerCounters}.`,
          );
        }
      }
    }
  }
  // Mason Bellamy: broke ≥1 sub → Runner loses [click]. A subroutine
  // that resolved was not broken (CR 6.5.7a).
  const brokeAny = subroutinesBrokenByRunnerCount(runState.encounter) > 0;
  if (brokeAny) {
    const server = s.servers[runState.attackedServerId];
    for (const rid of server?.root ?? []) {
      const up = s.cards[rid];
      if (!up?.rezzed || !up.loseClickOnProtectingIceEncounterEndIfBroke) {
        continue;
      }
      if (s.runner.clicks > 0) {
        s.runner.clicks -= 1;
        s.turn.runnerClicksSpentThisTurn += 1;
        noteRunnerClickLose(s);
      }
      log(
        s,
        `${up.title} — Runner loses [click] (broke a subroutine on ${ice.title}).`,
      );
    }
  }
  // Crypsis: if this breaker broke a sub, remove 1 virus or trash.
  // Tycoon: Corp gains credits if this breaker broke a sub.
  const brokeBreakers = new Set(encounter.breakersThatBrokeThisEncounter);
  for (const bid of brokeBreakers) {
    const br = s.cards[bid];
    if (!br) continue;
    if (typeof br.corpGainsCreditsOnEncounterEndIfBroke === "number") {
      const n = br.corpGainsCreditsOnEncounterEndIfBroke;
      gainCredits(s, "corp", n, br.id);
      log(s, `${br.title} — Corp gains ${n}¢ (broke a subroutine).`);
    }
    // "Whenever an encounter ends, if you used this program to
    // break a subroutine during that encounter, …" (Faerie trashes
    // itself; Brahman adds a program to the stack). A conditional
    // ability in card JSON (CR 9.3.7c), met as the encounter ends
    // (CR 9.6.4), not when the run ends.
    if (
      br.onEncounterEndIfBroke &&
      s.runner.installed.includes(bid) &&
      !abilitiesSuppressed(s, bid)
    ) {
      noteInlineConditional(s, {
        cardId: bid,
        abilityKey: "encounter-end-if-broke",
        controller: "runner",
        mandatory: true,
        effect: br.onEncounterEndIfBroke,
        logLine: `${br.title} becomes pending — it broke a subroutine during this encounter.`,
      });
    }
    if (!br.removeVirusOrTrashOnEncounterEndIfBroke) continue;
    if ((br.virusCounters ?? 0) >= 1) {
      br.virusCounters = (br.virusCounters ?? 0) - 1;
      log(s, `${br.title} — remove 1 virus counter (broke a subroutine).`);
    } else {
      // Its own ability trashes it (CR 1.14.5).
      trashCard(s, bid, { by: "runner" });
      log(s, `${br.title} — trash (broke a subroutine; no virus counters).`);
    }
  }
  // The Runner broke every subroutine; resolved ones do not count
  // (CR 6.5.7a).
  const allBroken = encounterFullyBrokenByRunner(runState.encounter);
  if (allBroken) {
    // Fractal Threat Matrix: trash top N of stack.
    const server = s.servers[runState.attackedServerId];
    if (server) {
      for (const rid of server.root) {
        const up = s.cards[rid];
        const n = up?.rezzed
          ? up.trashTopOfStackWhenAllSubsBrokenOnProtectingIce
          : undefined;
        if (!n) continue;
        for (let i = 0; i < n; i++) {
          const top = s.runner.deck[0];
          if (!top) break;
          const tc = s.cards[top];
          // The upgrade's ability: the Corp trashes it (CR 1.14.5).
          trashCard(s, top, { by: "corp" });
          log(s, `${up!.title} — trash top of stack (${tc?.title ?? top}).`);
        }
      }
    }
    // Only ice still installed can be trashed as the host: ice that left
    // play during the encounter (CR 6.2.7c, 8.5.10) is not.
    const installed = /^server:[^:]+:ice$/.test(ice.zone);
    for (const hid of installed ? (ice.hostedCardIds ?? []) : []) {
      const cond = s.cards[hid];
      if (!cond?.trashHostIfAllSubsBrokenThisEncounter) continue;
      // The hosted condition's ability: the Corp trashes the ice
      // (CR 1.14.5). The condition stays hosted and the next
      // checkpoint trashes it (CR 1.13.13, 10.3.1g).
      trashCard(s, iceId, { by: "corp" });
      log(
        s,
        `${cond.title} — trash host ${ice.title} (all subroutines broken).`,
      );
      break;
    }
  }
  // Stick and Poke: remove synthetic subroutine after encounter.
  if (runState.encounter?.stickAndPokeSynthetic) {
    const synId = `${ice.defId}${STICK_AND_POKE_SUB_SUFFIX}`;
    ice.subroutines = (ice.subroutines ?? []).filter((sub) => sub.id !== synId);
    runState.encounter.stickAndPokeSynthetic = false;
  }
  // Sensei: remove synthetic ETR after encounter.
  if (runState.encounter?.senseiEtrSynthetic) {
    const synId = `${ice.defId}-sensei-etr`;
    ice.subroutines = (ice.subroutines ?? []).filter((sub) => sub.id !== synId);
    runState.encounter.senseiEtrSynthetic = false;
  }
}
