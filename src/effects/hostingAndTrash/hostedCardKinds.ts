/**
 * Primitive kinds for hosting cards on other cards, and taking hosted cards
 * back. The kind registry (`applyCoreKinds`) dispatches here.
 */
import { markFaceupWithoutRez, markNotRezzed } from "../../state/rez/active.js";
import { derezCard, rezCard } from "../../state/rez/rez.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { removeCardFromCurrentZone } from "../../state/turnAndActions/scoring.js";
import {
  hostCard,
  installConditionOnHost,
  unhostCard,
  unhostAllFrom,
} from "../../state/hostingAndTrash/host.js";
import { type Effect } from "../ir/effect.js";
import { fx } from "../ir/fx.js";
import { type Primitive } from "../ir/primitive.js";
import {
  evalEffect,
  applyPrimitive,
  type EffectCtx,
  type EvalResult,
} from "../eval.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { serverIdForIce } from "../../cards/stubs.js";
import { CR } from "../../timing/labels.js";
import { openCardName } from "../../state/visibility/seatVisibility.js";
import { controllerOf, trashCard } from "../../state/hostingAndTrash/trash.js";
import { gripRevealed } from "../../state/cardFlags/cardDeclarations.js";
import { random } from "../../state/rng.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import {
  runnerEffectCanInstall,
  type RunnerEffectInstall,
} from "../install/runnerEffectInstall.js";
import { installRunnerCardEffect } from "../install/runnerInstallFromGripKinds.js";
import { withCharacteristics } from "../../state/visibility/facedown.js";
import { openHiddenZoneChoice } from "../../state/visibility/hiddenZoneChoice.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

function offerBookmarkHostChoice(ctx: EffectCtx): PrimResult {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId]!;
  const remaining = state.turn.uotBookmarkHostRemaining ?? 0;
  if (remaining <= 0 || state.runner.hand.length === 0) {
    state.turn.uotBookmarkHostRemaining = undefined;
    return { ok: true };
  }
  openPendingChoose(state, {
    sourceId,
    chooser: "runner",
    options: [
      ...state.runner.hand.map((cardId) => ({
        id: `bookmark-host:${cardId}`,
        label: `Host ${state.cards[cardId]!.title} facedown`,
        effect: {
          op: "do" as const,
          action: {
            kind: "uot_bookmark_host_one" as const,
            cardId,
          },
        },
      })),
      {
        id: "bookmark-done",
        label: "Done hosting",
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
    logLine: `${source.title} — host from grip (${remaining} remaining capacity).`,
  });
  return { ok: true };
}

function installedNonAiIcebreakers(state: EffectCtx["state"]): string[] {
  return state.runner.installed.filter((id) => {
    // A facedown card has no characteristics (CR 8.1.4a).
    const c = withCharacteristics(state, id);
    if (!c || c.type !== "program") return false;
    if ((c.subtypes ?? []).includes("ai")) return false;
    return Boolean(c.breaker) || (c.subtypes ?? []).includes("icebreaker");
  });
}

function connectionResources(state: EffectCtx["state"]): string[] {
  return state.runner.installed.filter((id) => {
    // A facedown card has no characteristics (CR 8.1.4a).
    const c = withCharacteristics(state, id);
    return (
      c &&
      c.type === "resource" &&
      (c.subtypes ?? []).some((s) => s.toLowerCase() === "connection")
    );
  });
}

/** London Library's install: from the grip onto it, ignoring the install cost. */
function londonLibraryInstall(hostId: string): RunnerEffectInstall {
  return { from: "grip", hostId, ignoreCosts: "install" };
}

export function applyHostedCardKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "oversight_ai_host_on_ice": {
      const ice = state.cards[action.iceId];
      if (!ice || ice.type !== "ice") {
        log(state, `Oversight AI — invalid ice.`);
        return { ok: true };
      }
      // "Rez a piece of ice, ignoring all costs" (CR 1.16.5c), by the rez
      // procedure; then Oversight AI is hosted on it as a condition.
      const rezzed = rezCard(state, action.iceId, { costMode: "ignore_all" });
      if (!rezzed.ok) {
        log(state, `Oversight AI — ${rezzed.error}`);
        return { ok: true };
      }
      // "Install Oversight AI on that ice as a hosted condition counter":
      // installed onto its host (CR 1.13.6d, 8.5.16b).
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

    case "caissa_pawn_host_outermost_central": {
      const options: Array<{ id: string; label: string; effect: Effect }> = [];
      for (const [sid, server] of Object.entries(state.servers)) {
        if (server.kind !== "central" || server.ice.length === 0) continue;
        const iceId = server.ice[0]!;
        options.push({
          id: `host:${iceId}`,
          label: `Host on ${state.cards[iceId]!.title} (${sid})`,
          effect: {
            op: "do",
            action: {
              kind: "host_program_on_ice",
              programId: sourceId,
              iceId,
            },
          },
        });
      }
      if (options.length === 0) {
        log(state, `${source.title} — no outermost ice on a central server.`);
        return { ok: true };
      }
      if (options.length === 1) return evalEffect(ctx, options[0]!.effect);
      openPendingChoose(state, { sourceId, chooser: "runner", options });
      return { ok: true };
    }

    case "caissa_rook_host": {
      const isCaissa = (id: string) => {
        // A facedown card has no characteristics (CR 8.1.4a).
        // Stryker disable next-line ArrayDeclaration: equivalent: Stryker's placeholder subtype is not Caïssa
        const subs = (withCharacteristics(state, id)?.subtypes ?? []).map((s) =>
          s.toLowerCase(),
        );
        return subs.includes("caïssa") || subs.includes("caissa");
      };
      const candidates: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const iceId of server.ice) {
          const taken = state.runner.installed.some(
            (rid) => state.cards[rid]?.hostId === iceId && isCaissa(rid),
          );
          if (!taken) candidates.push(iceId);
        }
      }
      if (candidates.length === 0) {
        log(state, `${source.title} — no valid host ice.`);
        return { ok: true };
      }
      const currentHost = source.hostId;
      const currentServer = currentHost
        ? serverIdForIce(state, currentHost)
        : null;
      const inwardFromInnermost = (
        serverIce: string[],
        iceId: string,
      ): number => serverIce.length - 1 - serverIce.indexOf(iceId);
      const currentInward =
        currentHost && currentServer
          ? inwardFromInnermost(state.servers[currentServer].ice, currentHost)
          : -1;
      // Once hosted on ice, the printed limit on where it may move next:
      // Rook to ice protecting the same server or in the same position
      // (counted from the innermost); Knight anywhere but the next ice
      // inward or outward (CR 1.2.1).
      const filtered = candidates.filter((iceId) => {
        if (iceId === currentHost) return false;
        if (!currentHost) return true;
        const sid = serverIdForIce(state, iceId);
        if (!sid) return false;
        const position = inwardFromInnermost(state.servers[sid].ice, iceId);
        if (action.move === "not_adjacent") {
          return !(
            sid === currentServer && Math.abs(position - currentInward) === 1
          );
        }
        return sid === currentServer || position === currentInward;
      });
      const pickFrom = currentHost ? filtered : candidates;
      if (pickFrom.length === 0) {
        log(
          state,
          `${source.title} — no ice it may move to (CR ${CR.countPositions.number}).`,
        );
        return { ok: true };
      }
      // An unrezzed ice is named by where it is, not by its title: the
      // Runner may not see its face (CR 1.21.1, 10.2.2a).
      const iceName = (iceId: string): string =>
        openCardName(state, iceId, "runner");
      if (pickFrom.length === 1) {
        return applyPrimitive(ctx, {
          kind: "host_program_on_ice",
          programId: sourceId,
          iceId: pickFrom[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: pickFrom.map((iceId) => ({
          id: `host:${iceId}`,
          label: `Host on ${iceName(iceId)}`,
          effect: {
            op: "do",
            action: {
              kind: "host_program_on_ice",
              programId: sourceId,
              iceId,
            },
          },
        })),
      });
      return { ok: true };
    }

    case "caissa_bishop_host": {
      const isCaissa = (id: string) => {
        // A facedown card has no characteristics (CR 8.1.4a).
        // Stryker disable next-line ArrayDeclaration: equivalent: Stryker's placeholder subtype is not Caïssa
        const subs = (withCharacteristics(state, id)?.subtypes ?? []).map((s) =>
          s.toLowerCase(),
        );
        return subs.includes("caïssa") || subs.includes("caissa");
      };
      const hostId = source.hostId;
      let requireCentral: boolean | null = null;
      if (hostId) {
        const sid = serverIdForIce(state, hostId);
        if (sid) {
          requireCentral = state.servers[sid].kind === "central";
        }
      }
      const candidates: string[] = [];
      for (const server of Object.values(state.servers)) {
        if (requireCentral !== null) {
          const isCentral = server.kind === "central";
          if (requireCentral && isCentral) continue;
          if (!requireCentral && !isCentral) continue;
        }
        for (const iceId of server.ice) {
          const taken = state.runner.installed.some(
            (rid) => state.cards[rid]?.hostId === iceId && isCaissa(rid),
          );
          if (!taken) candidates.push(iceId);
        }
      }
      if (candidates.length === 0) {
        log(state, `${source.title} — no valid host ice.`);
        return { ok: true };
      }
      if (candidates.length === 1) {
        return applyPrimitive(ctx, {
          kind: "host_program_on_ice",
          programId: sourceId,
          iceId: candidates[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((iceId) => ({
          id: `host:${iceId}`,
          label: `Host on ${openCardName(state, iceId, "runner")}`,
          effect: {
            op: "do",
            action: {
              kind: "host_program_on_ice",
              programId: sourceId,
              iceId,
            },
          },
        })),
      });
      return { ok: true };
    }

    case "advance_caissa_host_inward_or_install": {
      const hostId = source.hostId;
      if (!hostId) return { ok: true };
      const sid = serverIdForIce(state, hostId);
      if (!sid) return { ok: true };
      const iceList = state.servers[sid].ice;
      const pos = iceList.indexOf(hostId);
      const nextId =
        pos >= 0 && pos + 1 < iceList.length ? iceList[pos + 1]! : null;
      if (nextId) {
        return applyPrimitive(ctx, {
          kind: "host_program_on_ice",
          programId: sourceId,
          iceId: nextId,
        });
      }
      trashCard(state, sourceId, { by: controllerOf(state, sourceId) });
      const isCaissa = (id: string) => {
        const c = state.cards[id];
        return (
          c?.type === "program" &&
          ((c.subtypes ?? []).some((s) => s.toLowerCase().includes("caissa")) ||
            (c.subtypes ?? []).some((s) => s.toLowerCase().includes("caïssa")))
        );
      };
      // Pawn: "install 1 other Caïssa program from your grip or heap,
      // ignoring all costs".
      const caissaIds = [
        ...state.runner.hand,
        ...state.runner.discardPile,
      ].filter(
        (id) =>
          isCaissa(id) &&
          id !== sourceId &&
          runnerEffectCanInstall(state, id, {
            from: state.runner.hand.includes(id) ? "grip" : "heap",
            ignoreCosts: "all",
          }),
      );
      // Asked whenever the grip holds a card the Corp cannot see, even with
      // no Caïssa there, its count hidden (CR 10.2.2a, 10.2.2b).
      openHiddenZoneChoice(state, {
        sourceId,
        chooser: "runner",
        pool: state.runner.hand,
        options: caissaIds.map((cardId) => ({
          id: `install:${cardId}`,
          label: `Install ${openCardName(state, cardId, "runner")} ignoring all costs`,
          effect: {
            op: "do",
            action: {
              kind: "install_caissa_from_zone_ignore_costs",
              cardId,
            },
          },
        })),
      });
      return { ok: true };
    }

    case "gamedragon_may_host_on_icebreaker": {
      const allowAi = Boolean(action.allowAi);
      const requireHost = Boolean(action.requireHost);
      // A mod installed onto its icebreaker chose the host at 8.5.16b
      // (CR 1.13.6c); its install ability only grants the host its text.
      const installedOn = source.hostId ? state.cards[source.hostId] : null;
      if (requireHost && installedOn) {
        return applyPrimitive(ctx, {
          kind: "host_hardware_on_icebreaker",
          icebreakerId: installedOn.id,
        });
      }
      const breakers = state.runner.installed.filter((id) => {
        // A facedown card has no characteristics (CR 8.1.4a).
        const c = withCharacteristics(state, id);
        if (!c) return false;
        if (!c.breaker && !(c.subtypes ?? []).includes("icebreaker")) {
          return false;
        }
        if (!allowAi && (c.subtypes ?? []).includes("ai")) return false;
        return true;
      });
      if (breakers.length === 0) {
        log(
          state,
          allowAi
            ? `${source.title} — no icebreaker to host on.`
            : `${source.title} — no non-AI icebreaker to host on.`,
        );
        return { ok: true };
      }
      const options: Array<{ id: string; label: string; effect: Effect }> =
        breakers.map((icebreakerId) => ({
          id: icebreakerId,
          label: `Host on ${state.cards[icebreakerId]!.title}`,
          effect: {
            op: "do" as const,
            action: {
              kind: "host_hardware_on_icebreaker" as const,
              icebreakerId,
            },
          },
        }));
      if (!requireHost) {
        options.push({
          id: "decline",
          label: "Decline",
          effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options,
        logLine: requireHost
          ? `${source.title} — host on an icebreaker.`
          : `${source.title} — may host on a${allowAi ? "" : " non-AI"} icebreaker.`,
      });
      return { ok: true };
    }

    case "rehost_on_other_ice": {
      const currentHost = source.hostId;
      const others: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const iceId of server.ice) {
          if (iceId !== currentHost) others.push(iceId);
        }
      }
      if (others.length === 0) {
        log(state, `${source.title} — no other installed ice to host on.`);
        return { ok: true };
      }
      if (others.length === 1) {
        const iceId = others[0]!;
        hostCard(state, source.id, iceId, { installed: true });
        log(state, `${source.title} hosts on ${state.cards[iceId]!.title}.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: others.map((iceId) => ({
          id: `rehost:${iceId}`,
          label: `Host on ${openCardName(state, iceId, "runner")}`,
          effect: {
            op: "do" as const,
            action: { kind: "rehost_to_ice" as const, iceId },
          },
        })),
        logLine: `${source.title} — choose another installed ice to host on.`,
      });
      return { ok: true };
    }

    case "rehost_to_ice": {
      const ice = state.cards[action.iceId];
      if (!ice || ice.type !== "ice") {
        log(state, `Rehost — ${action.iceId} is not ice.`);
        return { ok: true };
      }
      let installed = false;
      for (const server of Object.values(state.servers)) {
        if (server.ice.includes(action.iceId)) {
          installed = true;
          break;
        }
      }
      if (!installed) {
        log(state, `Rehost — ${ice.title} is not installed.`);
        return { ok: true };
      }
      hostCard(state, source.id, action.iceId, { installed: true });
      log(state, `${source.title} hosts on ${ice.title}.`);
      return { ok: true };
    }

    case "trash_self_and_derez_host": {
      const hostId = source.hostId;
      const trashed = applyPrimitive(ctx, { kind: "trash_self" });
      if (!trashed.ok) return trashed;
      if (!hostId) {
        log(state, `${source.title} — trashed; no host ice to derez.`);
        return { ok: true };
      }
      const host = state.cards[hostId];
      if (!host || host.type !== "ice" || !host.rezzed) {
        log(
          state,
          `${source.title} — trashed; ${host?.title ?? hostId} not rezzed ice.`,
        );
        return { ok: true };
      }
      derezCard(state, hostId, {
        by: source.side,
        logLine: `${source.title} — trashed and derez ${host.title} (CR ${CR.derez.number}).`,
      });
      return { ok: true };
    }
    case "supplier_host_from_grip": {
      const host = state.cards[sourceId];
      if (!host?.supplierHost) return { ok: true };
      const candidates = state.runner.hand.filter((id) => {
        const t = state.cards[id]?.type;
        return t === "resource" || t === "hardware";
      });
      // Asked whenever the grip holds a card the Corp cannot see, even with
      // no resource or hardware there, its count hidden (CR 10.2.2a,
      // 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "runner",
        pool: state.runner.hand,
        options: candidates.map((id) => ({
          id: `host:${id}`,
          label: `Host ${openCardName(state, id, "runner")}`,
          effect: fx.do({ kind: "resolve_supplier_host", cardId: id }),
        })),
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) log(state, `The Supplier — nothing to host from grip.`);
      return { ok: true };
    }
    case "resolve_supplier_host": {
      const cardId = (action as { cardId: string }).cardId;
      const host = state.cards[sourceId];
      const card = state.cards[cardId];
      if (!host || !card || card.zone !== "runner:grip") return { ok: true };
      // "Host a resource or piece of hardware from your grip on The
      // Supplier": hosted, not installed (CR 1.13.2), so it leaves the grip
      // for The Supplier's zone and waits there faceup.
      hostCard(state, card.id, sourceId, { faceup: true });
      log(state, `The Supplier — host ${card.title}.`);
      return { ok: true };
    }

    case "host_on_agenda": {
      // Every installed agenda, faceup or facedown: the Corp turns it faceup.
      // Stryker disable next-line ArrayDeclaration: equivalent: an id that is no card is hidden from no one, so it never opens the choice (facesHiddenFromOthers)
      const roots: string[] = [];
      const agendas: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.root) {
          roots.push(id);
          const c = state.cards[id];
          if (c?.type === "agenda") agendas.push(id);
        }
      }
      // Asked whenever a root holds an unrezzed card, even with no agenda
      // installed, its count hidden (CR 10.2.2a, 10.2.2b).
      const opened = openHiddenZoneChoice(state, {
        sourceId,
        chooser: "corp",
        pool: roots,
        options: agendas.map((id) => ({
          id: `ti:${id}`,
          label: `Host on ${openCardName(state, id, "corp")}`,
          effect: fx.do({
            kind: "resolve_transparency_initiative_host",
            agendaId: id,
          }),
        })),
      });
      // Stryker disable next-line ConditionalExpression,BooleanLiteral,StringLiteral,CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      if (!opened) log(state, `Transparency Initiative — no installed agenda.`);
      return { ok: true };
    }

    case "resolve_transparency_initiative_host": {
      const agendaId = action.agendaId;
      const agenda = state.cards[agendaId];
      if (!agenda || !source) return { ok: true };
      agenda.faceup = true;
      if (!(agenda.subtypes ?? []).includes("public")) {
        agenda.subtypes = [...(agenda.subtypes ?? []), "public"];
      }
      // "Install Transparency Initiative on that agenda as a hosted
      // condition counter": installed onto its host (CR 1.13.6d, 8.5.16b).
      if (!installConditionOnHost(state, source.id, agendaId)) {
        return { ok: true };
      }
      // "Whenever you advance host agenda, gain 1 credit" is the hosted
      // card's own advance ability, which advanceCard resolves from the
      // hosted cards; nothing is added to the agenda, so the gain is 1
      // and ends when Transparency Initiative leaves (CR 1.2.1).
      log(
        state,
        `Transparency Initiative — host on ${agenda.title} (public; +1¢ on advance).`,
      );
      return { ok: true };
    }

    case "host_on_rezzed_ice_as_condition": {
      const iceIds: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          if (state.cards[id]?.rezzed) iceIds.push(id);
        }
      }
      if (iceIds.length === 0) {
        log(state, `Rover Algorithm — no rezzed ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: iceIds.map((id) => ({
          id: `rover:${id}`,
          label: `Host on ${state.cards[id]?.title ?? id}`,
          effect: fx.do({
            kind: "host_self_as_condition",
            hostId: id,
          }),
        })),
      });
      return { ok: true };
    }

    case "glenn_host_from_hq": {
      const hq = [...state.corp.hand];
      if (hq.length === 0) {
        log(state, `Glenn Station — HQ empty.`);
        return { ok: true };
      }
      const hosted = Object.values(state.cards).filter(
        (c) => c.hostId === sourceId,
      );
      if (hosted.length >= (source?.maxHostedCards ?? 1)) {
        log(state, `Glenn Station — already hosting a card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: hq.map((id) => ({
          id: `glenn-host:${id}`,
          label: `Host ${state.cards[id]!.title} facedown`,
          effect: fx.do({ kind: "glenn_host_card", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "glenn_host_card": {
      const cardId = (action as { cardId: string }).cardId;
      const card = state.cards[cardId];
      if (!card || !state.corp.hand.includes(cardId)) {
        return { ok: false, error: "Glenn host target not in HQ.", cites: [] };
      }
      // Hosted facedown without being installed (CR 1.13.2a, 1.13.7d).
      hostCard(state, card.id, sourceId, { faceup: false });
      markNotRezzed(card);
      log(state, `Glenn Station — host ${card.title} facedown.`);
      return { ok: true };
    }

    case "glenn_retrieve_to_hq": {
      const hosted = Object.values(state.cards).filter(
        (c) => c.hostId === sourceId,
      );
      if (hosted.length === 0) {
        log(state, `Glenn Station — no hosted card.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: hosted.map((c) => ({
          id: `glenn-ret:${c.id}`,
          label: `Add ${c.title} to HQ`,
          effect: fx.do({ kind: "glenn_retrieve_card", cardId: c.id }),
        })),
      });
      return { ok: true };
    }

    case "glenn_retrieve_card": {
      const cardId = (action as { cardId: string }).cardId;
      const card = state.cards[cardId];
      if (!card || card.hostId !== sourceId) {
        return {
          ok: false,
          error: "Glenn retrieve target not hosted.",
          cites: [],
        };
      }
      unhostCard(state, card.id);
      card.zone = "corp:hq";
      state.corp.hand.push(cardId);
      log(state, `Glenn Station — add ${card.title} to HQ.`);
      return { ok: true };
    }
    case "host_on_scored_agenda": {
      if (!state.run) return { ok: true };
      state.run.skipBreach = true;
      const agendas = state.corp.scoreArea.filter(
        (id) => state.cards[id]?.type === "agenda",
      );
      if (agendas.length === 0) {
        log(state, `Political Graffiti — no agenda in Corp score area.`);
        return { ok: true };
      }
      if (agendas.length === 1) {
        return applyHostedCardKinds(ctx, {
          kind: "resolve_political_graffiti_host",
          agendaId: agendas[0]!,
        });
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: agendas.map((agendaId) => {
          const a = state.cards[agendaId]!;
          return {
            id: `pg:${agendaId}`,
            label: `Host on ${a.title}`,
            effect: fx.do({
              kind: "resolve_political_graffiti_host",
              agendaId,
            }),
          };
        }),
      });
      return { ok: true };
    }

    case "resolve_political_graffiti_host": {
      const agendaId = action.agendaId;
      const agenda = state.cards[agendaId];
      if (!agenda || !state.corp.scoreArea.includes(agendaId)) {
        log(state, `Political Graffiti — agenda no longer in score area.`);
        return { ok: true };
      }
      if (!source) return { ok: true };
      // Hosted on the agenda, not installed (CR 1.13.2a, 1.13.7b).
      if (!hostCard(state, source.id, agendaId, { faceup: true })) {
        return { ok: true };
      }
      log(
        state,
        `Political Graffiti — host on ${agenda.title} (−1 agenda point while hosted; trash on virus purge).`,
      );
      return { ok: true };
    }

    case "host_on_rezzed_bioroid_ice_as_condition": {
      const targets: string[] = [];
      for (const server of Object.values(state.servers)) {
        for (const id of server.ice) {
          const ice = state.cards[id];
          if (
            ice?.type === "ice" &&
            ice.rezzed &&
            (ice.subtypes ?? []).includes("bioroid")
          ) {
            targets.push(id);
          }
        }
      }
      if (targets.length === 0) {
        log(state, `${source?.title ?? "Wetwork"} — no rezzed bioroid ice.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: targets.map((id) => ({
          id: `wetwork-host:${id}`,
          label: `Host on ${state.cards[id]!.title}`,
          effect: fx.do({
            kind: "host_self_as_condition",
            hostId: id,
          }),
        })),
        logLine: `${source?.title ?? "Wetwork"} — choose rezzed bioroid ice to host on.`,
      });
      return { ok: true };
    }

    case "host_non_virus_program_ignore_cost": {
      // London Library: "Install a non-virus program from your grip on
      // London Library, ignoring the install cost."
      const grip = state.runner.hand.filter((id) => {
        const c = state.cards[id];
        return (
          c?.type === "program" &&
          !(c.subtypes ?? []).includes("virus") &&
          runnerEffectCanInstall(state, id, londonLibraryInstall(sourceId))
        );
      });
      // Asked whenever the grip holds a card, as Madani is: whether the
      // choice opens, and how many programs it offers, would tell the Corp
      // what the hidden grip holds (CR 10.2.2a, 10.2.2b).
      if (state.runner.hand.length === 0) {
        // Stryker disable next-line StringLiteral,CallExpression: log line only; tests check state, not the log (log-reading baseline)
        log(state, `London Library — the grip is empty.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        optionCountHidden: !gripRevealed(state),
        options: [
          ...grip.map((id) => ({
            id: `ll-host:${id}`,
            label: `Install ${state.cards[id]!.title} on London Library`,
            effect: {
              op: "do" as const,
              action: {
                kind: "host_program" as const,
                cardId: id,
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
      });
      return { ok: true };
    }

    case "host_program":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, londonLibraryInstall(sourceId)),
      );

    case "add_hosted_program_to_grip": {
      const hosted = (source.hostedCardIds ?? []).filter(
        (id) => state.cards[id]?.type === "program",
      );
      if (hosted.length === 0) {
        log(state, `London Library — no hosted program.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          ...hosted.map((id) => ({
            id: `ll-grip:${id}`,
            label: `Add ${state.cards[id]!.title} to grip`,
            effect: {
              op: "do" as const,
              action: {
                kind: "return_program" as const,
                cardId: id,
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
      });
      return { ok: true };
    }

    case "win_gebrselassie_host": {
      const targets = installedNonAiIcebreakers(state);
      if (targets.length === 0) {
        log(state, `Gebrselassie — no installed non-AI icebreaker.`);
        return { ok: true };
      }
      if (targets.length === 1) {
        return evalEffect(
          ctx,
          fx.do({
            kind: "resolve_gebrselassie_host",
            cardId: targets[0]!,
          }),
        );
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: targets.map((id) => ({
          id: `geb:${id}`,
          label: `Host on ${state.cards[id]!.title}`,
          effect: fx.do({ kind: "resolve_gebrselassie_host", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "resolve_gebrselassie_host": {
      const host = state.cards[action.cardId];
      const mod = state.cards[sourceId];
      if (!host || !mod) return { ok: true };
      hostCard(state, mod.id, action.cardId, { installed: true });
      log(state, `Gebrselassie — host on ${host.title}.`);
      return { ok: true };
    }

    case "host_on_installed_resource_as_condition": {
      const resources = state.runner.installed.filter(
        // A facedown card has no characteristics (CR 8.1.4a).
        (id) => withCharacteristics(state, id)?.type === "resource",
      );
      if (resources.length === 0) {
        log(state, `On the Lam — no installed resource to host on.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: resources.map((id) => ({
          id: `host:${id}`,
          label: `Host on ${state.cards[id]!.title}`,
          effect: fx.do({
            kind: "host_self_as_condition",
            hostId: id,
          }),
        })),
      });
      return { ok: true };
    }

    case "host_continue": {
      const cardIds = (action.cardIds ?? []).filter((id) => state.cards[id]);
      if (cardIds.length === 0) {
        for (let i = state.runner.deck.length - 1; i > 0; i--) {
          const j = Math.floor(random(state) * (i + 1));
          [state.runner.deck[i], state.runner.deck[j]] = [
            state.runner.deck[j]!,
            state.runner.deck[i]!,
          ];
        }
        log(state, `Customized Secretary — shuffle stack.`);
        return { ok: true };
      }
      const options: { id: string; label: string; effect: Effect }[] =
        cardIds.map((id) => ({
          id: `host:${id}`,
          label: `Host ${state.cards[id]!.title}`,
          effect: {
            op: "seq",
            effects: [
              fx.do({ kind: "host_one", cardId: id }),
              fx.do({
                kind: "host_continue",
                cardIds: cardIds.filter((x) => x !== id),
              }),
            ],
          },
        }));
      options.push({
        id: "done",
        label: "Done hosting",
        effect: fx.do({
          kind: "host_continue",
          cardIds: [],
          returnRest: cardIds,
        }),
      });
      // When declining further hosts, return remaining to stack then shuffle.
      const doneOpt = options[options.length - 1]!;
      doneOpt.effect = {
        op: "seq",
        effects: [
          fx.do({
            kind: "return_to_stack",
            cardIds,
          }),
          fx.do({
            kind: "host_continue",
            cardIds: [],
          }),
        ],
      };
      openPendingChoose(state, { sourceId, chooser: "runner", options });
      return { ok: true };
    }

    case "host_one": {
      const cardId = action.cardId;
      if (!cardId || !source) return { ok: true };
      const card = state.cards[cardId];
      if (!card) return { ok: true };
      // Hosted without being installed (CR 1.13.2a, 1.13.7b).
      hostCard(state, card.id, sourceId, { faceup: true });
      log(state, `Customized Secretary hosts ${card.title}.`);
      return { ok: true };
    }

    case "host_on_connection": {
      const hosts = connectionResources(state);
      if (hosts.length === 0) {
        log(state, `MCA Informant — no installed connection resource.`);
        // Operation already played; linger in play-area as condition without host?
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "corp",
        options: hosts.map((id) => ({
          id: `host:${id}`,
          label: `Host on ${state.cards[id]!.title}`,
          effect: fx.do({
            kind: "host_resolve",
            cardId: id,
          }),
        })),
      });
      return { ok: true };
    }

    case "host_resolve": {
      const hostId = action.cardId;
      if (!hostId || !source) return { ok: true };
      const host = state.cards[hostId];
      if (!host) return { ok: true };
      // Remove MCA from play-area / wherever
      // Hosted as a condition, not installed (CR 1.13.2a, 1.13.7b).
      if (!hostCard(state, source.id, hostId, { faceup: true })) {
        return { ok: true };
      }
      source.mcaInformantCondition = true;
      source.additionalTagsWhileHosted = 1;
      host.mcaInformantHosted = true;
      // Host gains [click], 2¢: trash this resource.
      if (!host.paidAbilities) host.paidAbilities = [];
      host.paidAbilities.push({
        id: "mca-informant-host-trash",
        label: "[click], 2¢: Trash this resource",
        clickCost: 1,
        creditCost: 2,
        cost: { clicks: 1, credits: 2, trashSelf: true },
        windows: ["runner_action_paw"],
        effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
        usableByRunnerOnSelfIce: true,
      });
      log(
        state,
        `MCA Informant — host on ${host.title} as condition (+1 tag; host trash ability).`,
      );
      return { ok: true };
    }
    default:
      return null;
  }
}

export function applyHostedCardKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "host_up_to_3_from_grip_facedown": {
      // Bookmark: "Host up to 3 cards from your grip" each time it is used;
      // the card has no limit on how many it hosts in all (CR 1.2.1).
      if (state.runner.hand.length === 0) {
        log(state, `${source.title} — no card in the grip to host.`);
        return { ok: true };
      }
      state.turn.uotBookmarkHostRemaining = 3;
      return offerBookmarkHostChoice(ctx);
    }

    case "uot_bookmark_host_one": {
      const cardId = action.cardId;
      if (!state.runner.hand.includes(cardId)) return { ok: true };
      if ((state.turn.uotBookmarkHostRemaining ?? 0) <= 0) return { ok: true };
      const card = state.cards[cardId]!;
      // Hosted facedown without being installed (CR 1.13.2a, 1.13.7d).
      hostCard(state, card.id, sourceId, { faceup: false });
      state.turn.uotBookmarkHostRemaining =
        (state.turn.uotBookmarkHostRemaining ?? 1) - 1;
      log(state, `${source.title} hosts a card facedown from grip.`);
      if (
        (state.turn.uotBookmarkHostRemaining ?? 0) <= 0 ||
        state.runner.hand.length === 0
      ) {
        state.turn.uotBookmarkHostRemaining = undefined;
        return { ok: true };
      }
      return offerBookmarkHostChoice(ctx);
    }

    case "add_all_hosted_to_grip": {
      const hosted = [...(source.hostedCardIds ?? [])];
      unhostAllFrom(state, source.id);
      for (const id of hosted) {
        const card = state.cards[id];
        if (!card) continue;
        // Set aside as the [trash] cost was paid (CR 9.5.5): leave set-aside.
        removeCardFromCurrentZone(state, id);
        unhostCard(state, card.id);
        card.faceup = true;
        card.zone = "runner:grip";
        state.runner.hand.push(id);
      }
      log(
        state,
        `${source.title} — add ${hosted.length} hosted card(s) to grip.`,
      );
      return { ok: true };
    }
    case "host_top_n_of_stack_facedown": {
      const n = action.amount;
      for (let i = 0; i < n; i++) {
        const top = state.runner.deck[0];
        if (!top) {
          log(state, `${source.title} — stack empty while hosting.`);
          break;
        }
        const card = state.cards[top]!;
        // Hosted facedown without being installed (CR 1.13.2a, 1.13.7d).
        hostCard(state, card.id, sourceId, { faceup: false });
        log(state, `${source.title} hosts a card facedown from stack.`);
      }
      return { ok: true };
    }
    default:
      return null;
  }
}
