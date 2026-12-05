/**
 * Primitive kinds for Runner installs from the grip. The kind registry
 * (`applyCoreKinds`) dispatches here. Every install goes through
 * `install_runner_card` (`runnerEffectInstall.ts`), the one Runner install
 * procedure (CR 8.5.16), and every offer asks `runnerEffectCanInstall`, so
 * a card is offered exactly when it can be installed.
 */
import { gripRevealed } from "../../state/cardFlags/cardDeclarations.js";
import { type EffectCtx, type EvalResult, evalEffect } from "../eval.js";
import { type Effect } from "../ir/effect.js";
import { type Primitive } from "../ir/primitive.js";
import { fx } from "../ir/fx.js";
import { subtractRunnerCreditPool } from "../../state/keywordsAndCredits/runnerCredits.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";
import { CR } from "../../timing/labels.js";
import { random, shuffleInPlace } from "../../state/rng.js";
import {
  applyInstallRunnerCard,
  runnerEffectCanInstall,
  runnerEffectInstallCost,
  type RunnerEffectInstall,
} from "./runnerEffectInstall.js";

type InstallTypes = ReadonlyArray<"program" | "hardware" | "resource">;

/** The `install_runner_card` instruction for `cardId` installed as `spec` says. */
export function installRunnerCardEffect(
  cardId: string,
  spec: RunnerEffectInstall,
  then?: Effect,
): Effect {
  return {
    op: "do",
    action: {
      kind: "install_runner_card",
      cardId,
      from: spec.from,
      ...(spec.discount ? { discount: spec.discount } : {}),
      ...(spec.ignoreCosts ? { ignoreCosts: spec.ignoreCosts } : {}),
      ...(spec.facedown ? { facedown: true } : {}),
      ...(spec.hostId ? { hostId: spec.hostId } : {}),
      ...(spec.onIce ? { onIce: true } : {}),
      ...(spec.returnToStackAtTurnEnd ? { returnToStackAtTurnEnd: true } : {}),
      ...(then ? { then } : {}),
    },
  };
}

/**
 * The grip cards of `types` (all installable types when omitted) with
 * `subtype`, that an ability can install as `spec` says.
 */
export function gripCardsToInstall(
  state: EffectCtx["state"],
  spec: RunnerEffectInstall,
  filter: { types?: InstallTypes; subtype?: string } = {},
): string[] {
  const subtype = filter.subtype?.toLowerCase();
  return state.runner.hand.filter((id) => {
    const c = state.cards[id];
    if (!c) return false;
    if (filter.types && !filter.types.includes(c.type as never)) return false;
    if (
      subtype &&
      !(c.subtypes ?? []).some((s) => s.toLowerCase() === subtype)
    ) {
      return false;
    }
    return runnerEffectCanInstall(state, id, spec);
  });
}

/** "Install X for N¢", with the cost the procedure would charge. */
export function installLabel(
  state: EffectCtx["state"],
  cardId: string,
  spec: RunnerEffectInstall,
): string {
  const title = state.cards[cardId]?.title ?? cardId;
  if (spec.facedown) return `Install ${title} facedown`;
  if (spec.ignoreCosts === "all") return `Install ${title}, ignoring all costs`;
  if (spec.ignoreCosts === "install") {
    return `Install ${title}, ignoring its install cost`;
  }
  return `Install ${title} for ${runnerEffectInstallCost(state, cardId, spec)}¢`;
}

const DECLINE = {
  id: "decline",
  label: "Decline to install",
  effect: fx.gainCredits("runner", 0),
};

export function applyRunnerInstallFromGripKinds(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  switch (action.kind) {
    case "install_runner_card":
      return applyInstallRunnerCard(ctx, action);

    case "may_install_from_grip": {
      const spec: RunnerEffectInstall = {
        from: "grip",
        discount: action.discount ?? 0,
      };
      const installable = gripCardsToInstall(state, spec, {
        ...(action.types?.length ? { types: action.types } : {}),
        ...(action.subtype ? { subtype: action.subtype } : {}),
      });
      // Asked even with no card it can install: the Corp may not tell
      // "nothing to install" from "declined" (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          DECLINE,
          ...installable.map((id) => ({
            id,
            label: installLabel(state, id, spec),
            effect: installRunnerCardEffect(id, spec),
          })),
        ],
        optionCountHidden: !gripRevealed(state),
        logLine: `May install a card from grip.`,
      });
      return { ok: true };
    }

    case "install_resource_discount": {
      // "Install 1 resource from your grip, paying N less": the Runner
      // chooses which (CR 1.15.2).
      const spec: RunnerEffectInstall = {
        from: "grip",
        discount: action.discount,
      };
      const matches = gripCardsToInstall(state, spec, { types: ["resource"] });
      if (matches.length === 0) {
        log(state, `Install resource discounted — none can be installed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: matches.map((id) => ({
          id: `career-fair:${id}`,
          label: installLabel(state, id, spec),
          effect: installRunnerCardEffect(id, spec),
        })),
      });
      return { ok: true };
    }

    case "install_grip_card":
      return applyInstallRunnerCard(ctx, {
        kind: "install_runner_card",
        cardId: action.cardId,
        from: "grip",
        ...(action.discount ? { discount: action.discount } : {}),
        ...(action.hostId ? { hostId: action.hostId } : {}),
      });

    case "install_from_grip_discount": {
      const spec: RunnerEffectInstall = {
        from: "grip",
        discount: action.discount,
      };
      const candidates = gripCardsToInstall(state, spec, {
        types: action.types,
      });
      if (candidates.length === 0) {
        log(
          state,
          `Install from grip discounted — no ${action.types.join("/")} can be installed.`,
        );
        return { ok: true };
      }
      // "That card" (Rigging Up's counter, Topan's meat damage) is the card
      // installed: with nothing installed, the tail does not happen.
      const buildEffect = (id: string): Effect => {
        const tail: Effect[] = [];
        if (action.mayCharge) {
          tail.push(fx.do({ kind: "may_charge_card", cardId: id }));
        }
        if (action.thenOnInstall) tail.push(action.thenOnInstall);
        return installRunnerCardEffect(
          id,
          spec,
          tail.length <= 1 ? tail[0] : { op: "seq", effects: tail },
        );
      };
      // Asked even with one card the Runner can install: installing it at
      // once would tell the Corp no other grip card qualifies (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => ({
          id: `install-${id}`,
          label: installLabel(state, id, spec),
          effect: buildEffect(id),
        })),
        logLine: `Install from grip — choose a card (${action.discount}¢ discount).`,
      });
      return { ok: true };
    }

    case "may_install_program_hardware_from_last_runner_discarded": {
      // Magdalene Keino-Chemutai: "you may install 1 program or piece of
      // hardware from among those cards", now in the heap.
      const spec: RunnerEffectInstall = { from: "heap" };
      const ids = state.turn.runnerDiscardedToMaxHandIds.filter((id) => {
        const c = state.cards[id];
        return (
          c &&
          (c.type === "program" || c.type === "hardware") &&
          runnerEffectCanInstall(state, id, spec)
        );
      });
      if (ids.length === 0) {
        log(state, `Install from discarded — none can be installed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          DECLINE,
          ...ids.map((cardId) => ({
            id: cardId,
            label: `${installLabel(state, cardId, spec)} from the heap`,
            effect: installRunnerCardEffect(cardId, spec),
          })),
        ],
        logLine: `May install 1 program/hardware from cards just discarded.`,
      });
      return { ok: true };
    }

    case "install_up_to_n_programs_from_grip_discount": {
      // Monolith: "install up to 2 programs from your grip, lowering the
      // install cost of each by 4", one at a time (CR 8.5.5).
      const remaining = Math.max(0, action.remaining);
      if (remaining <= 0) return { ok: true };
      const spec: RunnerEffectInstall = {
        from: "grip",
        discount: action.discount,
      };
      const programs = gripCardsToInstall(state, spec, { types: ["program"] });
      // "Up to": asked even with no program left, so the Corp cannot tell
      // "none left" from "done" (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        optionCountHidden: !gripRevealed(state),
        options: [
          ...programs.map((id) => ({
            id: `monolith:${id}`,
            label: installLabel(state, id, spec),
            effect: {
              op: "seq" as const,
              effects: [
                installRunnerCardEffect(id, spec),
                fx.do({
                  kind: "install_up_to_n_programs_from_grip_discount",
                  remaining: remaining - 1,
                  discount: action.discount,
                }),
              ],
            },
          })),
          {
            id: "done",
            label: "Done installing",
            effect: fx.gainCredits("runner", 0),
          },
        ],
        logLine: `${source.title} — install up to ${remaining} program(s) from grip (${action.discount}¢ discount each; CR ${CR.runnerBasicInstall.number}).`,
      });
      return { ok: true };
    }

    case "install_rejig_bounce": {
      const candidates = state.runner.installed.filter((id) => {
        const t = state.cards[id]?.type;
        return t === "program" || t === "hardware";
      });
      if (candidates.length === 0) {
        log(state, `${source.title} — no installed program or hardware.`);
        return { ok: true };
      }
      const build = (cardId: string): Effect => {
        const printed = state.cards[cardId]!.installCost ?? 0;
        return {
          op: "seq" as const,
          effects: [
            {
              op: "do" as const,
              action: {
                kind: "return_rig_card_to_grip" as const,
                cardId,
              },
            },
            {
              op: "do" as const,
              action: {
                kind: "install_from_grip_discount" as const,
                types: ["program", "hardware"],
                discount: printed,
              },
            },
          ],
        };
      };
      if (candidates.length === 1) {
        return evalEffect({ state, sourceId }, build(candidates[0]!));
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((id) => {
          const c = state.cards[id]!;
          const printed = c.installCost ?? 0;
          return {
            id: `rejig:${id}`,
            label: `Add ${c.title} to grip (install −${printed}¢)`,
            effect: build(id),
          };
        }),
        logLine: `${source.title} — choose installed program/hardware to add to grip.`,
      });
      return { ok: true };
    }

    case "install_program_from_grip_paying_cost": {
      const spec: RunnerEffectInstall = { from: "grip" };
      const programs = gripCardsToInstall(state, spec, { types: ["program"] });
      if (programs.length === 0) {
        log(state, `Install program from grip — no program can be installed.`);
        return { ok: true };
      }
      const trackSubtype = action.trackOnRunEndTrashUnlessSubtype;
      const finish = (pick: string): EvalResult => {
        // Arissana: "When that run ends, trash that program if it is not a
        // trojan." The run-end step checks the program is still installed.
        if (state.run && trackSubtype !== undefined) {
          state.run.identityInstalledProgramId = pick;
          state.run.identityInstalledProgramTrashUnlessSubtype = trackSubtype;
        }
        return evalEffect(ctx, installRunnerCardEffect(pick, spec));
      };
      if (action.cardId && programs.includes(action.cardId)) {
        return finish(action.cardId);
      }
      // Asked even with one program, as the count is hidden (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: programs.map((id) => ({
          id: `arissana-install:${id}`,
          label: installLabel(state, id, spec),
          effect: {
            op: "do",
            action: {
              kind: "install_program_from_grip_paying_cost",
              cardId: id,
              trackOnRunEndTrashUnlessSubtype: trackSubtype,
            },
          },
        })),
        optionCountHidden: !gripRevealed(state),
        logLine: `Choose program from grip to install.`,
      });
      return { ok: true };
    }

    case "install_kabonesa_resolve": {
      const id = action.cardId;
      if (!state.runner.deck.includes(id)) return { ok: true };
      state.runner.deck = state.runner.deck.filter((x) => x !== id);
      for (let i = state.runner.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.runner.deck[i]!;
        state.runner.deck[i] = state.runner.deck[j]!;
        state.runner.deck[j] = tmp;
      }
      const card = state.cards[id]!;
      const printed = card.installCost ?? 0;
      const cost = Math.max(0, printed - 1);
      if (state.runner.credits < cost) {
        // Put back and shuffle — cannot afford.
        state.runner.deck.push(id);
        log(state, `Kabonesa Wu — cannot afford ${card.title}.`);
        return { ok: true };
      }
      subtractRunnerCreditPool(state, cost);
      state.runner.installed.push(id);
      card.zone = "runner:installed";
      card.faceup = true;
      if (!state.turn.dtwnKabonesaTrackedInstallIds) {
        state.turn.dtwnKabonesaTrackedInstallIds = [];
      }
      state.turn.dtwnKabonesaTrackedInstallIds.push(id);
      log(
        state,
        `Kabonesa Wu — install ${card.title} for ${cost}¢ (track RFG at turn end).`,
      );
      return { ok: true };
    }

    case "dtwn_emergent_creativity": {
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "begin",
            label: "Trash programs/hardware from grip (0 or more), then search",
            effect: fx.do({
              kind: "trash_emergent_continue",
              trashedCost: 0,
            }),
          },
        ],
        logLine: `Emergent Creativity — trash from grip then search stack.`,
      });
      return { ok: true };
    }

    case "install_emergent_resolve": {
      const id = action.cardId;
      if (!state.runner.deck.includes(id)) return { ok: true };
      state.runner.deck = state.runner.deck.filter((x) => x !== id);
      for (let i = state.runner.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random(state) * (i + 1));
        const tmp = state.runner.deck[i]!;
        state.runner.deck[i] = state.runner.deck[j]!;
        state.runner.deck[j] = tmp;
      }
      const card = state.cards[id]!;
      const cost = Math.max(0, (card.installCost ?? 0) - action.discount);
      if (state.runner.credits < cost) {
        state.runner.deck.push(id);
        log(state, `Emergent Creativity — cannot afford ${card.title}.`);
        return { ok: true };
      }
      subtractRunnerCreditPool(state, cost);
      state.runner.installed.push(id);
      card.zone = "runner:installed";
      card.faceup = true;
      log(
        state,
        `Emergent Creativity — install ${card.title} for ${cost}¢ (−${action.discount}).`,
      );
      return { ok: true };
    }

    case "may_install_diana_program_from_grip_ignoring_costs": {
      const spec: RunnerEffectInstall = { from: "grip", ignoreCosts: "all" };
      const programs = gripCardsToInstall(state, spec, { types: ["program"] });
      // "You may": asked even with no program, so the Corp cannot tell
      // "none" from a decline (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        optionCountHidden: !gripRevealed(state),
        options: [
          ...programs.map((id) => ({
            id: `diana:${id}`,
            label: installLabel(state, id, spec),
            effect: fx.do({
              kind: "install_diana_program_resolve",
              cardId: id,
            }),
          })),
          {
            id: "diana-decline",
            label: "Decline",
            effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
          },
        ],
      });
      return { ok: true };
    }

    case "install_diana_program_resolve": {
      // "When the run ends, trash each program installed this way": the
      // run-end step trashes those still installed.
      const id = action.cardId;
      if (state.run) {
        state.run.dianaInstalledProgramIds = [
          ...(state.run.dianaInstalledProgramIds ?? []),
          id,
        ];
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(id, { from: "grip", ignoreCosts: "all" }),
      );
    }

    case "install_from_grip_facedown": {
      // Apex: any card in the grip can be installed facedown (CR 8.1.4a).
      const spec: RunnerEffectInstall = { from: "grip", facedown: true };
      const grip = gripCardsToInstall(state, spec);
      if (grip.length === 0) {
        log(state, `Apex — no card in grip can be installed facedown.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: grip.map((id) => ({
          id: `apex-fd:${id}`,
          label: installLabel(state, id, spec),
          effect: fx.do({ kind: "install_facedown", cardId: id }),
        })),
      });
      return { ok: true };
    }

    case "install_facedown":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: "grip",
          facedown: true,
        }),
      );

    case "install_hayley_same_type_from_grip": {
      // Hayley Kaplan: "you may install another card of the same type from
      // your grip (paying its install cost)".
      const lastId = state.turn.installedThisTurn.at(-1);
      const last = lastId ? state.cards[lastId] : null;
      if (!last?.type || last.faceup === false) {
        log(state, `Hayley — no install this turn.`);
        return { ok: true };
      }
      const typ = last.type;
      const spec: RunnerEffectInstall = { from: "grip" };
      const grip = gripCardsToInstall(state, spec).filter(
        (id) => state.cards[id]?.type === typ,
      );
      // "You may": asked even with no card, so the Corp cannot tell "none"
      // from a decline (CR 10.2.2a).
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        optionCountHidden: !gripRevealed(state),
        options: [
          ...grip.map((id) => ({
            id: `hayley:${id}`,
            label: installLabel(state, id, spec),
            effect: fx.do({ kind: "install_hayley_grip_card", cardId: id }),
          })),
          {
            id: "decline",
            label: "Decline",
            effect: fx.gainCredits("runner", 0),
          },
        ],
        logLine: `Hayley — may install another ${typ} from grip.`,
      });
      return { ok: true };
    }

    case "install_hayley_grip_card":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, { from: "grip" }),
      );

    case "install_chatterjee_program_discount": {
      if (!source) return { ok: true };
      const discount = source.powerCounters ?? 0;
      const spec: RunnerEffectInstall = { from: "grip", discount };
      const programs = gripCardsToInstall(state, spec, { types: ["program"] });
      if (programs.length === 0) {
        log(
          state,
          `Chatterjee University — no program in grip can be installed.`,
        );
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: programs.map((id) => ({
          id: `chatterjee-install:${id}`,
          label: installLabel(state, id, spec),
          effect: fx.do({
            kind: "install_chatterjee_program_resolve",
            cardId: id,
            discount,
          }),
        })),
      });
      return { ok: true };
    }

    case "install_chatterjee_program_resolve": {
      if (!source) return { ok: true };
      if ((source.powerCounters ?? 0) > 0) {
        source.powerCounters = (source.powerCounters ?? 0) - 1;
        log(state, `Chatterjee University — remove 1 power counter.`);
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: "grip",
          discount: action.discount,
        }),
      );
    }

    case "install_compile_program": {
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: [
          {
            id: "stack",
            label: "Search stack for a program",
            effect: fx.do({ kind: "search_compile", zone: "stack" }),
          },
          {
            id: "heap",
            label: "Search heap for a program",
            effect: fx.do({ kind: "search_compile", zone: "heap" }),
          },
        ],
      });
      return { ok: true };
    }

    case "install_compile_resolve": {
      // Compile: "install it, ignoring all costs". The stack is shuffled
      // once the search is complete, before the install (CR 8.7.3).
      if (action.zone === "stack") shuffleInPlace(state, state.runner.deck);
      if (!state.cards[action.cardId]) {
        // The Runner found nothing (CR 8.7.2e).
        log(state, `Compile — the Runner finds nothing.`);
        return { ok: true };
      }
      if (state.run) {
        state.run.winCompileInstalledProgramId = action.cardId;
      }
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: action.zone,
          ignoreCosts: "all",
        }),
      );
    }
    case "install_program_from_grip": {
      const spec: RunnerEffectInstall = { from: "grip" };
      const programs = gripCardsToInstall(state, spec, { types: ["program"] });
      if (programs.length === 0) {
        log(state, `Savoir-faire — no program in grip can be installed.`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: programs.map((id) => ({
          id: `savoir-faire:${id}`,
          label: installLabel(state, id, spec),
          effect: fx.do({
            kind: "install_program_from_grip_paying_cost",
            cardId: id,
          }),
        })),
        logLine: `Savoir-faire — install a program from grip (pay install cost).`,
      });
      return { ok: true };
    }
    default:
      return null;
  }
}

export function applyRunnerInstallFromGripKindsWhenSourceExists(
  ctx: EffectCtx,
  action: Primitive,
): EvalResult | null {
  const { state, sourceId } = ctx;
  const source = state.cards[sourceId];
  if (!source) return null;
  switch (action.kind) {
    case "install_from_grip_ignore_cost": {
      // DaVinci: "install a card from your grip with an install cost equal
      // to or less than the number of power counters on DaVinci, ignoring
      // its install cost".
      const counters = source.powerCounters ?? 0;
      const spec: RunnerEffectInstall = {
        from: "grip",
        ignoreCosts: "install",
      };
      const candidates = gripCardsToInstall(state, spec).filter(
        (id) => (state.cards[id]?.installCost ?? 0) <= counters,
      );
      if (candidates.length === 0) {
        log(state, `DaVinci — no grip card can be installed (≤ ${counters}).`);
        return { ok: true };
      }
      openPendingChoose(state, {
        sourceId,
        chooser: "runner",
        options: candidates.map((cardId) => ({
          id: `davinci:${cardId}`,
          label: installLabel(state, cardId, spec),
          effect: {
            op: "do" as const,
            action: {
              kind: "install_davinci_resolve" as const,
              cardId,
            },
          },
        })),
        logLine: `DaVinci — choose grip card to install (≤ ${counters}).`,
      });
      return { ok: true };
    }

    case "install_davinci_resolve":
      return evalEffect(
        ctx,
        installRunnerCardEffect(action.cardId, {
          from: "grip",
          ignoreCosts: "install",
        }),
      );
    default:
      return null;
  }
}
