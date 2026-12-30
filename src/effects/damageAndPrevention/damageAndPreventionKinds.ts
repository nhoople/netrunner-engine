/**
 * Primitive kinds for damage, and preventing damage and other events. The kind
 * registry (`applyCoreKinds`) dispatches here.
 */
import { giveTags, removeTags } from "../../state/keywordsAndCredits/tags.js";
import { creditUseOf } from "../../state/keywordsAndCredits/creditSources.js";
import { payOffered } from "../keywordsAndCredits/paidOptions.js";
import {
  creditsAvailable,
  loseCredits,
  creditsInPool,
} from "../../state/keywordsAndCredits/spendCredits.js";
import { jackOutRefusal } from "../../state/run/jackOutCosts.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { currentReactionWindow } from "../../state/triggers/pendingAbilities.js";
import { deferContinuationBefore } from "../continuation.js";
import { resumeExposeUpTo } from "../visibility/exposeAndReveal.js";
import {
  applyPrimitive,
  evalEffect,
  type EffectCtx,
  type EvalResult,
} from "../eval.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { catalogCardNames } from "../visibility/cardNames.js";
import {
  dealDamage,
  replacePendingDamage,
  resolveRibsPick,
} from "../../state/damageAndPrevention/damage.js";
import {
  preventDamage,
  preventDamageAllButN,
  preventInstruction,
} from "../../state/damageAndPrevention/prevent.js";
import {
  controllerOf,
  trashCard,
  trashAllTogether,
} from "../../state/hostingAndTrash/trash.js";
import { tagCostPrevented } from "../../state/damageAndPrevention/preventedCosts.js";
import { autoResolveTrace } from "../../state/turnAndActions/trace.js";
import { fx } from "../ir/fx.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { random } from "../../state/rng.js";
import { CR } from "../../timing/labels.js";
import { rezzedIceIds } from "../rez/rezKinds.js";
import type { ServerId } from "../../state/types/servers.js";
import { memoryLimit, usedMemory } from "../../state/turnAndActions/turn.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";

function serverIdForCard(
  state: EffectCtx["state"],
  cardId: string,
): ServerId | null {
  const zone = state.cards[cardId]?.zone ?? "";
  if (!zone.startsWith("server:")) return null;
  const parts = zone.split(":");
  return (parts[1] as ServerId) ?? null;
}

export function countRezzedNextIce(state: EffectCtx["state"]): number {
  let n = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      const c = state.cards[id];
      if (c?.rezzed && (c.subtypes ?? []).includes("next")) n += 1;
    }
  }
  return n;
}

export function applyDamageAndPreventionKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "prevent_pending_subroutine_break":
      preventInstruction(state, "break_subroutine", sourceId);
      return { ok: true };

    case "prevent_pending_end_the_run_from_corp_card_ability":
      preventInstruction(state, "end_run", sourceId);
      return { ok: true };

    case "prevent_pending_expose": {
      preventInstruction(state, "expose", sourceId, action.amount);
      resumeExposeUpTo(state);
      return { ok: true };
    }

    case "prevent_pending_installed_trash":
      preventInstruction(state, "trash", sourceId);
      return { ok: true };

    case "prevent_current_ice_on_encounter":
      preventInstruction(state, "when_encountered", sourceId);
      return { ok: true };

    case "name_net_damage_loop": {
      // Complete Image: "Choose a card name" (CR 1.2.1). Any Runner card name
      // may be named; the list comes from the catalog, not from the Runner's
      // grip and stack, which the Corp may not see (CR 10.2.2a, 10.2.2b).
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: catalogCardNames((def) => def.side === "runner").map(
          (title) => ({
            id: `ci-name:${title}`,
            label: `Name ${title}`,
            effect: {
              op: "do" as const,
              action: {
                kind: "net_named" as const,
                title,
              },
            },
          }),
        ),
        logLine: `${source.title} — choose a card name for net damage loop.`,
      });
      return { ok: true };
    }

    case "net_named": {
      const title = action.title;
      const before = new Set(state.runner.hand);
      const namedInGrip = state.runner.hand.filter(
        (id) => state.cards[id]?.title === title,
      );
      dealDamage(state, "net", 1, sourceId);
      // If interrupt pending, stash continuation to resume loop.
      if (state.pendingDamage) {
        state.pendingEffectContinuation = {
          sourceId,
          effects: [
            {
              op: "do" as const,
              action: { kind: "net_named" as const, title },
            },
          ],
        };
        // Mark so after damage resolves we check trash — use a simpler immediate path:
        // clear continuation; instead check after non-interactive damage below.
        state.pendingEffectContinuation = null;
        log(
          state,
          `${source.title} — net damage pending; Complete Image loop pauses (fail-closed until accepted).`,
        );
        return { ok: true };
      }
      // Non-interactive: check whether a named card left grip into heap.
      const trashedNamed = [...before].some(
        (id) =>
          state.cards[id]?.title === title &&
          state.runner.discardPile.includes(id) &&
          !state.runner.hand.includes(id),
      );
      if (
        trashedNamed ||
        namedInGrip.some((id) => state.runner.discardPile.includes(id))
      ) {
        // "Repeat this process": choose a card name again, then 1 net damage.
        log(
          state,
          `${source.title} — trashed ${title}; repeat Complete Image.`,
        );
        return applyPrimitive(ctx, { kind: "name_net_damage_loop" });
      }
      log(state, `${source.title} — no ${title} trashed; Complete Image ends.`);
      return { ok: true };
    }
    case "self_destruct_ability": {
      // Printed: only during a run on this server. After paying the [trash]
      // cost the upgrade is in Archives, so use the run's attacked server
      // (CR 1.2.1).
      const sid = state.run?.attackedServerId;
      if (!sid) {
        log(state, `Self-destruct — only during a run on this server.`);
        return { ok: true };
      }
      const installedOn = serverIdForCard(state, sourceId);
      if (installedOn && installedOn !== sid) {
        log(state, `Self-destruct — only during a run on this server.`);
        return { ok: true };
      }
      const server = state.servers[sid];
      if (!server) return { ok: true };
      const toTrash = [...server.root, ...server.ice].filter(
        (id) => id !== sourceId,
      );
      // "Trace[X], where X is equal to the number of cards trashed": the
      // cards this instruction trashes. Self-destruct was trashed before, as
      // the cost, so it does not count (CR 1.2.1).
      let trashed = 0;
      for (const id of toTrash) {
        const card = state.cards[id];
        if (!card) continue;
        trashCard(state, id, { by: "corp" });
        if (card.zone !== "corp:archives") continue;
        trashed += 1;
        log(state, `Self-destruct — trash ${card.title}.`);
      }
      const r = autoResolveTrace(
        state,
        sourceId,
        trashed,
        fx.do({ kind: "trace_self_destruct_success" }),
      );
      if (!r.ok) return { ok: false, error: r.error, cites: [] };
      return { ok: true };
    }
    case "leverage": {
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "take-bp",
            label: "Take 2 bad publicity",
            // "may [cost]. If they do not, [instructions]" (CR 1.16.11b).
            effect: fx.do({
              kind: "give_bad_publicity",
              amount: 2,
              asCost: true,
            }),
          },
          {
            id: "decline",
            label: "Decline — Runner prevents all damage until their next turn",
            effect: fx.do({ kind: "leverage_shield_runner" }),
          },
        ],
        logLine: `Leverage — Corp may take 2 bad publicity.`,
      });
      return { ok: true };
    }
    case "leverage_shield_runner": {
      state.turn.leveragePreventRunnerDamage = true;
      log(
        state,
        `Leverage — Runner prevents all damage until next turn begins.`,
      );
      return { ok: true };
    }

    case "brain_rewiring_spend_credits_force_bottom_draw": {
      const max = creditsAvailable(state, "corp", creditUseOf(state, sourceId));
      if (max <= 0) {
        log(state, `Brain Rewiring — no credits.`);
        return { ok: true };
      }
      // Any number, even more than the grip holds (CR 1.2.4 moves what it can).
      const options: { id: string; label: string; effect: Effect }[] = [];
      for (let n = 1; n <= max; n++) {
        options.push({
          id: `br:${n}`,
          label: `Spend ${n}¢`,
          effect: fx.do({
            kind: "brain_rewiring_resolve",
            amount: n,
          }),
        });
      }
      openPendingChoose(state, { sourceId, chooser: "corp", options });
      return { ok: true };
    }

    case "brain_rewiring_resolve": {
      const n = action.amount ?? 0;
      if (n <= 0) return { ok: true };
      payOffered(ctx, "corp", n);
      const grip = [...state.runner.hand];
      const take = Math.min(n, grip.length);
      // Random bottom
      for (let i = 0; i < take; i++) {
        const idx = Math.floor(random(state) * grip.length);
        const id = grip.splice(idx, 1)[0]!;
        state.runner.hand = state.runner.hand.filter((x) => x !== id);
        state.runner.deck.push(id);
        state.cards[id]!.zone = "runner:stack";
      }
      log(state, `Brain Rewiring — Runner bottoms ${take} at random.`);
      return evalEffect(ctx, fx.draw("runner", 1));
    }

    case "core_or_jack_out": {
      // "They must either suffer 1 core damage or jack out": when the Runner
      // cannot jack out, the core damage is the only choice that can fully
      // resolve (CR 9.12.3c, 1.2.2), as when they cannot pay the additional
      // costs to jack out (CR 1.16.10b).
      if (jackOutRefusal(state)) {
        return evalEffect(ctx, fx.coreDamage(1));
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "core",
            label: "Suffer 1 core damage",
            effect: fx.coreDamage(1),
          },
          {
            id: "jack",
            label: "Jack out (Corp gains 5¢, draws 1, trashes this)",
            // "If the Runner jacks out this way, gain 5 credits, draw 1
            // card, and trash this upgrade."
            effect: fx.do({
              kind: "jack_out",
              then: fx.seq(
                fx.gainCredits("corp", 5),
                fx.draw("corp", 1),
                fx.trashSelf(),
              ),
            }),
          },
        ],
      });
      return { ok: true };
    }
    case "prevent_all_but_n_pending_damage":
      preventDamageAllButN(state, action.leave ?? 1, sourceId);
      return { ok: true };

    case "may_core_if_rezzed_next_ice": {
      const hasNext = rezzedIceIds(state).some((id) =>
        (state.cards[id]?.subtypes ?? []).includes("next"),
      );
      if (!hasNext) {
        log(state, `NEXT Wave 2 — no rezzed NEXT ice.`);
        return { ok: true };
      }
      return evalEffect(ctx, {
        op: "choose",
        chooser: "corp",
        options: [
          {
            id: "accept",
            label: "Do 1 core damage",
            effect: fx.do({ kind: "core_damage", amount: 1 }),
          },
          {
            id: "decline",
            label: "Decline",
            effect: fx.do({ kind: "gain_credits", side: "corp", amount: 0 }),
          },
        ],
      });
    }

    case "checkpoint_schedule_meat_on_successful_run": {
      // Checkpoint: "do 3 meat damage when this run becomes successful", a
      // delayed ability that outlives the subroutine (CR 9.6.13c).
      const amount = (action as { amount?: number }).amount ?? 3;
      if (state.run) {
        state.run.delayedMeatDamageOnSuccess = [
          ...(state.run.delayedMeatDamageOnSuccess ?? []),
          { sourceId, amount },
        ];
        log(
          state,
          `${source?.title ?? sourceId} — ${amount} meat damage when this run becomes successful.`,
        );
      }
      return { ok: true };
    }

    case "prevent_all_damage": {
      preventDamage(state, "all", sourceId);
      // Trash all installed hardware, non-virtual resources, all grip; lose
      // credits; remove tags. The cards are trashed as one set (CR 9.12.2a),
      // so Skorpios sees them together.
      trashAllTogether(
        state,
        {
          installed: [
            { type: "hardware" },
            { type: "resource", withoutSubtype: "virtual" },
          ],
          grip: true,
        },
        { by: controllerOf(state, sourceId) },
      );
      if (state.trashingTogether) {
        // The next instructions wait until the Runner has decided which of
        // those cards to save (CR 9.1.2, 9.9.4). They are this newer
        // ability's, so they come before what is left of the ability that
        // does the damage (CR 9.1.2a).
        deferContinuationBefore(state, {
          sourceId,
          effects: [
            // Stryker disable next-line StringLiteral: equivalent: any side but "corp" is read as the Runner's
            fx.do({ kind: "lose_all_credits", side: "runner" }),
            fx.removeAllTags(),
          ],
          windowId: currentReactionWindow(state)?.id,
          // Stryker disable next-line BooleanLiteral: survivor: what this checkpoint marks waits for the whole ability (CR 9.1.2a), and no card meets a static condition between its two instructions
          checkpointFirst: true,
        });
        return { ok: true };
      }
      loseCredits(state, "runner", creditsInPool(state, "runner"), sourceId);
      removeTags(state, "all", "runner");
      return { ok: true };
    }

    case "trace_to_prevent_tags_or_net_damage": {
      const mode = (action as { mode?: string }).mode ?? "tags";
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: [
          {
            id: "noh-trace",
            label: "Trace[0]",
            effect: {
              op: "do",
              action: {
                kind: "trace",
                strength: 0,
                onSuccess: fx.do({
                  kind: "gain_credits",
                  side: "corp",
                  amount: 0,
                }),
                onFailure: fx.do({
                  kind: "prevent_all_tags_or_net_damage",
                  mode,
                }),
              },
            },
          },
        ],
      });
      return { ok: true };
    }

    case "prevent_all_tags_or_net_damage": {
      const mode = (action as { mode?: string }).mode ?? "tags";
      if (mode === "tags") preventInstruction(state, "tags", sourceId);
      else preventDamage(state, "all", sourceId);
      return { ok: true };
    }
    case "prevent_x_damage": {
      // Recon Drone: X was chosen and paid with the trash, as the cost
      // (CR 1.16.1, 9.1.6a), so the ability prevents that many.
      preventDamage(state, state.costX ?? 0, sourceId);
      return { ok: true };
    }

    case "run_chosen_server_prevent_first_subroutine": {
      const serverId = source.chosenServerId as ServerId | undefined;
      if (!serverId || !state.servers[serverId]) {
        log(state, `Tracker — no chosen server.`);
        return { ok: true };
      }
      if (state.run) {
        log(state, `Tracker — already running.`);
        return { ok: true };
      }
      // The run goes through the run procedure, which checks the server
      // may be run (CR 6.3.2a) and its costs (CR 6.3.2b).
      state.pendingStartRun = {
        sourceId,
        serverId,
        preventFirstSubroutine: true,
      };
      log(
        state,
        `Tracker — run ${serverId}; first subroutine that would resolve is prevented.`,
      );
      return { ok: true };
    }
    case "prevent_ramujan_damage_trash_stack": {
      if (!source) return { ok: true };
      const copies = state.runner.installed.filter(
        // A facedown card has no name, so it is no copy (CR 8.1.4a).
        (id) =>
          id !== sourceId &&
          withCharacteristics(state, id)?.defId === source.defId,
      ).length;
      const x = 1 + copies;
      const pending = state.pendingDamage;
      if (!pending || pending.remaining <= 0) {
        log(state, `${source.title} — no pending damage.`);
        return { ok: true };
      }
      if (pending.type !== "net" && pending.type !== "core") {
        log(state, `${source.title} — not net/core damage.`);
        return { ok: true };
      }
      const prevent = Math.min(x, pending.remaining);
      preventDamage(state, prevent, sourceId);
      for (let i = 0; i < prevent; i++) {
        const top = state.runner.deck.shift();
        if (!top) break;
        trashCard(state, top, { by: controllerOf(state, sourceId) });
      }
      log(
        state,
        `${source.title} — prevent ${prevent} ${pending.type} damage; trash ${prevent} from stack.`,
      );
      return { ok: true };
    }
    case "resolve_tempus": {
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "lose-clicks",
            label: "Lose [click][click]",
            effect: fx.do({ kind: "lose_tempus_clicks" }),
          },
          {
            id: "core",
            label: "Suffer 1 core damage",
            effect: fx.do({ kind: "core_damage", amount: 1 }),
          },
        ],
      });
      return { ok: true };
    }

    case "tdatd_city_works_meat": {
      const adv = source?.advancementCounters ?? 0;
      const amount = 2 + adv;
      return evalEffect(ctx, {
        op: "do",
        action: { kind: "meat_damage", amount },
      });
    }

    case "win_viral_weaponization": {
      const n = state.runner.hand.length;
      if (n <= 0) {
        log(state, `Viral Weaponization — grip empty.`);
        return { ok: true };
      }
      return evalEffect(ctx, fx.do({ kind: "net_damage", amount: n }));
    }
    case "offer_prevent": {
      const cardId = (action as { cardId: string }).cardId;
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          // A cost that would be prevented cannot be paid (CR 1.16.1b).
          ...(tagCostPrevented(state, 1, false)
            ? []
            : [
                {
                  id: "snatch-take-tag",
                  label: "Take 1 tag to prevent trash",
                  effect: fx.do({ kind: "prevent_with_tag" }),
                },
              ]),
          {
            id: "snatch-allow",
            // Stryker disable next-line OptionalChaining: equivalent: the card or list is always there; the fallback only satisfies the type
            label: `Allow trash of ${state.cards[cardId]?.title ?? cardId}`,
            effect: fx.do({
              kind: "trash_connection",
              cardId,
            }),
          },
        ],
      });
      return { ok: true };
    }
    case "prevent_with_tag": {
      // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
      log(state, `Snatch and Grab — Runner takes 1 tag to prevent trash.`);
      giveTags(state, 1, sourceId, { asCost: true });
      return { ok: true };
    }

    case "next_gold_net_damage": {
      const x = countRezzedNextIce(state);
      if (x <= 0) {
        log(state, `NEXT Gold — X=0, no net damage.`);
        return { ok: true };
      }
      dealDamage(state, "net", x, sourceId);
      log(state, `NEXT Gold — do ${x} net damage (rezzed NEXT ice).`);
      return { ok: true };
    }

    case "net_damage_equal_unused_mu": {
      const unused = Math.max(0, memoryLimit(state) - usedMemory(state));
      if (unused <= 0) {
        log(state, `Cortex Lock — 0 unused MU.`);
        return { ok: true };
      }
      dealDamage(state, "net", unused, sourceId);
      log(state, `Cortex Lock — do ${unused} net damage (unused MU).`);
      return { ok: true };
    }

    case "prevent_tags_or_damage": {
      const max = Math.max(0, action.max ?? 3);
      const pendingTags = state.pendingTags?.remaining ?? 0;
      const pendingDmg = state.pendingDamage?.remaining ?? 0;
      const options: { id: string; label: string; effect: Effect }[] = [];
      if (pendingTags > 0) {
        const n = Math.min(max, pendingTags);
        options.push({
          id: "prevent-tags",
          label: `Prevent ${n} tag(s)`,
          effect: fx.do({ kind: "prevent_pending_tags", amount: n }),
        });
      }
      if (pendingDmg > 0) {
        const n = Math.min(max, pendingDmg);
        options.push({
          id: "prevent-dmg",
          label: `Prevent ${n} damage`,
          effect: fx.do({ kind: "prevent_pending_damage", amount: n }),
        });
      }
      if (options.length === 0) {
        log(state, `On the Lam — nothing to prevent.`);
        return { ok: true };
      }
      if (options.length === 1) {
        return evalEffect(ctx, options[0]!.effect);
      }
      openPendingChoose(state, { sourceId, chooser: "runner", options });
      return { ok: true };
    }
    case "spend_shi_kyu_for_net_damage": {
      // Printed: spend any number of credits; Runner suffers that much net
      // unless they add this asset to their score area as −1 AP (CR 1.2.1).
      const max = creditsAvailable(state, "corp", creditUseOf(state, sourceId));
      const opts: { id: string; label: string; effect: Effect }[] = [];
      for (let n = 0; n <= Math.min(max, 20); n++) {
        if (n === 0) {
          opts.push({
            id: "shi:0",
            label: "Spend 0¢",
            effect: fx.gainCredits("corp", 0),
          });
          continue;
        }
        opts.push({
          id: `shi:${n}`,
          label: `Spend ${n}¢`,
          effect: fx.seq(
            fx.do({ kind: "corp_pay_credits", amount: n }),
            fx.choose("runner", [
              {
                id: "shi-net",
                label: `Suffer ${n} net damage`,
                effect: fx.do({ kind: "net_damage", amount: n }),
              },
              {
                id: "shi-score",
                label: "Add to score area as −1 agenda",
                effect: fx.do({
                  kind: "add_to_runner_score_as_agenda",
                  agendaPoints: -1,
                }),
              },
            ]),
          ),
        });
      }
      openPendingChoose(state, { sourceId, chooser: "corp", options: opts });
      return { ok: true };
    }
    case "pay_or_net": {
      const amt = action.amount ?? 1;
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "pup-pay",
            label: `Pay ${amt}¢`,
            effect: fx.do({ kind: "runner_pay_credits", amount: amt }),
          },
          {
            id: "pup-net",
            label: `Take ${amt} net damage`,
            effect: fx.do({ kind: "net_damage", amount: amt }),
          },
        ],
      });
      return { ok: true };
    }
    case "pay_tori_hanzo_instead_net": {
      // Printed: you may pay 2¢ to do 1 core instead. The may/pay is the
      // damage_interrupt paid ability (creditCost 2); this leaf only replaces
      // the imminent expected effect (CR 9.9.10 / 1.2.1).
      const pending = state.pendingDamage;
      if (
        state.run?.netDamageWould !== 1 ||
        pending?.type !== "net" ||
        pending.remaining <= 0
      ) {
        log(
          state,
          `Tori Hanzō — not the first time the Corp would do net damage this run (CR ${CR.ordinalWould.number}).`,
        );
        return { ok: true };
      }
      replacePendingDamage(state, "core", 1);
      log(
        state,
        `Tori Hanzō — replace net damage with 1 core damage (CR ${CR.ordinalWould.number}).`,
      );
      return { ok: true };
    }
    case "prevent_trash_resource":
      // Fall Guy: "another installed resource". The trash interrupt's
      // relevance check offers it only for that (CR 9.9.3a, 1.2.1).
      preventInstruction(state, "trash", sourceId);
      return { ok: true };
    default:
      return null;
  }
}

export function applyDamageAndPreventionKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "suffer_chosen_damage": {
      resolveRibsPick(state, {
        type: action.damage,
        amount: action.amount,
        sourceId: action.damageSourceId,
        beforeCore: action.beforeCore,
        count: action.count,
        picked: [...action.picked],
      });
      return { ok: true };
    }
    default:
      return null;
  }
}
