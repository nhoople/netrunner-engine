/**
 * Continuous gained-subroutine collectors (framework migration M1 / L2 / W1).
 * Graph applies the lists; collectors own the continuous math.
 */
import { abilitiesSuppressed } from "./abilities.js";
import { badPublicityConsidered } from "../keywordsAndCredits/badPublicity.js";
import {
  iceCannotGainAbilities,
  resolveIceSubtypes,
} from "./continuousEffects.js";
import type { Effect } from "../../effects/ir/effect.js";
import type {
  ContinuousGainedSubDecl,
  Subroutine,
} from "../types/abilities.js";
import type { GameState } from "../types/game.js";

export type ContinuousGainedSub = {
  sourceId: string;
  iceId: string;
  subId: string;
  text: string;
  effect: Effect;
  /** Insert before printed subs vs after printed. */
  position: "before" | "after";
};

/** The id of TL;DR's second copy of a subroutine ends with this. */
export const TLDR_COPY_SUFFIX = "-tldr-copy";

/** The subroutine Stick and Poke gives before the ice's others. */
export const STICK_AND_POKE_SUB_SUFFIX = "-stick-and-poke";

/** The id of a subroutine Sub Boost gives starts with this. */
export const SUB_BOOST_SUB_PREFIX = "sub-boost-etr-";

/** The id of a subroutine Warden Fatuma gives starts with this. */
export const FATUMA_SUB_PREFIX = "warden-lose-click-";

const FATUMA_LOSE_CLICK_SUB = {
  id: "warden-lose-click",
  text: "The Runner loses [click].",
  effect: {
    op: "do" as const,
    action: {
      kind: "lose_clicks" as const,
      side: "runner" as const,
      amount: 1,
    },
  },
};

const SUB_BOOST_ETR_SUB = {
  id: "sub-boost-etr",
  text: "End the run.",
  effect: { op: "do" as const, action: { kind: "end_the_run" as const } },
};

const TOUR_GUIDE_ETR_SUB = {
  id: "etr-asset",
  text: "End the run.",
  effect: { op: "do" as const, action: { kind: "end_the_run" as const } },
};

function gainedSubDecls(
  card: GameState["cards"][string] | undefined,
): ContinuousGainedSubDecl[] {
  return card?.continuousGainedSubDecls ?? [];
}

export function firstDecl<K extends ContinuousGainedSubDecl["kind"]>(
  card: GameState["cards"][string] | undefined,
  kind: K,
): Extract<ContinuousGainedSubDecl, { kind: K }> | undefined {
  return gainedSubDecls(card).find(
    (d): d is Extract<ContinuousGainedSubDecl, { kind: K }> => d.kind === kind,
  );
}

/** True when ice carries a Winchester-family continuous gained-sub declaration. */
export function iceHasWinchesterFamilyDecl(
  card: GameState["cards"][string] | undefined,
): boolean {
  return gainedSubDecls(card).some((d) =>
    (
      [
        "hq_protect_subs",
        "archives_faceup_per",
        "per_advancement",
        "per_bad_publicity",
        "per_rezzed_subtype",
        "grip_size_on_encounter",
        "etr_per_rezzed_asset",
      ] as const
    ).includes(d.kind as never),
  );
}

/** Warden Fatuma-class: bioroid ice gains lose-click before printed. */
export function collectFatumaGainedSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const bioroid = resolveIceSubtypes(state, iceId).some(
    (s) => s.toLowerCase() === "bioroid",
  );
  if (!bioroid) return [];
  // Hush: the host ice cannot gain abilities (CR 1.2.1).
  if (iceCannotGainAbilities(state, iceId)) return [];
  const out: ContinuousGainedSub[] = [];
  for (const card of Object.values(state.cards)) {
    if (!card.rezzed) continue;
    if (abilitiesSuppressed(state, card.id)) continue;
    for (const decl of gainedSubDecls(card)) {
      if (decl.kind !== "fatuma_lose_click") continue;
      const sub = decl.subroutine ?? FATUMA_LOSE_CLICK_SUB;
      out.push({
        sourceId: card.id,
        iceId,
        subId: `${sub.id}-${card.id}`,
        text: sub.text,
        effect: structuredClone(sub.effect),
        position: decl.position ?? "before",
      });
    }
  }
  return out;
}

/** Wetwork Refit-class: hosted condition grants listed subs before printed. */
export function collectHostedConditionSubsBeforePrinted(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  // Hush: the host ice cannot gain abilities (CR 1.2.1).
  if (iceCannotGainAbilities(state, iceId)) return [];
  const out: ContinuousGainedSub[] = [];
  for (const hid of ice.hostedCardIds ?? []) {
    if (abilitiesSuppressed(state, hid)) continue;
    const hosted = state.cards[hid];
    for (const decl of gainedSubDecls(hosted)) {
      if (decl.kind !== "wetwork_hosted_before") continue;
      const subs = decl.subroutines ?? [];
      for (const sub of subs) {
        out.push({
          sourceId: hid,
          iceId,
          subId: `${sub.id}-${hid}`,
          text: sub.text,
          effect: structuredClone(sub.effect),
          position: decl.position ?? "before",
        });
      }
    }
  }
  return out;
}

/** Sub Boost-class: hosted condition grants ETR after printed. */
export function collectSubBoostEtrSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  // Hush: the host ice cannot gain abilities (CR 1.2.1).
  if (iceCannotGainAbilities(state, iceId)) return [];
  const out: ContinuousGainedSub[] = [];
  for (const hid of ice.hostedCardIds ?? []) {
    if (abilitiesSuppressed(state, hid)) continue;
    const hosted = state.cards[hid];
    for (const decl of gainedSubDecls(hosted)) {
      if (decl.kind !== "sub_boost_etr") continue;
      const sub = decl.subroutine ?? SUB_BOOST_ETR_SUB;
      out.push({
        sourceId: hid,
        iceId,
        subId: `${sub.id}-${hid}`,
        text: sub.text,
        effect: structuredClone(sub.effect),
        position: decl.position ?? "after",
      });
    }
  }
  return out;
}

/** Winchester-class: while protecting HQ, gains listed subs after printed. */
export function collectWinchesterHqSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  if (state.run?.attackedServerId !== "hq") return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  const decl = firstDecl(ice, "hq_protect_subs");
  if (!decl) return [];
  const subs = decl.subroutines;
  return subs.map((sub) => ({
    sourceId: iceId,
    iceId,
    subId: `${sub.id}-hq`,
    text: sub.text,
    effect: structuredClone(sub.effect),
    position: (decl?.position ?? "after") as "before" | "after",
  }));
}

/** Blockchain-class: floor(faceup Archives type+subtype / per) before printed. */
export function collectBlockchainArchivesSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  const decl = firstDecl(ice, "archives_faceup_per");
  if (!decl) return [];
  const spec = {
    type: decl.type,
    subtype: decl.subtype,
    per: decl.per,
    subroutine: decl.subroutine,
    position: decl.position ?? "before",
  };
  let faceup = 0;
  for (const id of state.corp.discardPile) {
    const c = state.cards[id];
    if (!c?.faceup) continue;
    if (c.type !== spec.type) continue;
    if (!(c.subtypes ?? []).includes(spec.subtype)) continue;
    faceup += 1;
  }
  const per = Math.max(1, spec.per);
  const n = Math.floor(faceup / per);
  return Array.from({ length: n }, (_, i) => ({
    sourceId: iceId,
    iceId,
    subId: `${spec.subroutine.id}-${i}`,
    text: spec.subroutine.text,
    effect: structuredClone(spec.subroutine.effect),
    position: spec.position,
  }));
}

/** Woodcutter/Tyrant-class: one sub per advancement after printed. */
export function collectAdvancementGainedSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  const decl = firstDecl(ice, "per_advancement");
  const subroutine = decl?.subroutine;
  if (!subroutine) return [];
  const n = Math.max(0, ice.advancementCounters ?? 0);
  return Array.from({ length: n }, (_, i) => ({
    sourceId: iceId,
    iceId,
    subId: `${subroutine.id}-${i}`,
    text: subroutine.text,
    effect: structuredClone(subroutine.effect),
    position: (decl?.position ?? "after") as "before" | "after",
  }));
}

/**
 * Ireress: "This ice gains [a subroutine] for each bad publicity you have",
 * after its printed ones (CR 9.8.3d, 10.6.1).
 */
export function collectBadPublicityGainedSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  const decl = firstDecl(ice, "per_bad_publicity");
  const subroutine = decl?.subroutine;
  if (!subroutine) return [];
  const n = badPublicityConsidered(state);
  return Array.from({ length: n }, (_, i) => ({
    sourceId: iceId,
    iceId,
    subId: `${subroutine.id}-${i}`,
    text: subroutine.text,
    effect: structuredClone(subroutine.effect),
    position: (decl?.position ?? "after") as "before" | "after",
  }));
}

/**
 * NEXT Opal-class: one sub per rezzed ice with subtype (layered subtypes).
 */
export function collectNextOpalSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  const decl = firstDecl(ice, "per_rezzed_subtype");
  const subtype = decl?.subtype;
  const subroutine = decl?.subroutine;
  if (!subtype || !subroutine) return [];
  let n = 0;
  for (const server of Object.values(state.servers)) {
    for (const id of server.ice) {
      const c = state.cards[id];
      if (!c?.rezzed) continue;
      if (
        resolveIceSubtypes(state, id).some(
          (t) => t.toLowerCase() === subtype.toLowerCase(),
        )
      ) {
        n += 1;
      }
    }
  }
  return Array.from({ length: n }, (_, i) => ({
    sourceId: iceId,
    iceId,
    subId: `${subroutine.id}-${i}`,
    text: subroutine.text,
    effect: structuredClone(subroutine.effect),
    position: (decl?.position ?? "after") as "before" | "after",
  }));
}

/** Brainstorm-class: X core-damage subs = grip size after printed (once per run). */
export function collectBrainstormGripSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  const decl = firstDecl(ice, "grip_size_on_encounter");
  const template = decl?.subroutine;
  if (!template) return [];
  const x = state.runner.hand.length;
  return Array.from({ length: x }, (_, i) => ({
    sourceId: iceId,
    iceId,
    subId: `${template.id}-${i}`,
    text: template.text,
    effect: structuredClone(template.effect),
    position: (decl?.position ?? "after") as "before" | "after",
  }));
}

/** Tour Guide-class: one ETR before printed per rezzed asset. */
export function collectTourGuideEtrSubs(
  state: GameState,
  iceId: string,
): ContinuousGainedSub[] {
  const ice = state.cards[iceId];
  if (!ice) return [];
  const decl = firstDecl(ice, "etr_per_rezzed_asset");
  if (!decl) return [];
  if (abilitiesSuppressed(state, iceId)) return [];
  let n = 0;
  for (const c of Object.values(state.cards)) {
    if (!c?.rezzed || c.type !== "asset") continue;
    if (
      (c.zone ?? "").includes(":root") ||
      (c.zone ?? "").startsWith("hosted:")
    ) {
      n += 1;
    }
  }
  const sub = decl?.subroutine ?? TOUR_GUIDE_ETR_SUB;
  const subIdBase = decl?.subroutine?.id ?? `${ice.defId}-etr-asset`;
  return Array.from({ length: n }, (_, i) => ({
    sourceId: iceId,
    iceId,
    subId: `${subIdBase}-${i}`,
    text: sub.text,
    effect: structuredClone(sub.effect),
    position: (decl?.position ?? "before") as "before" | "after",
  }));
}

function looksLikeContinuousGainedSubId(
  ice: NonNullable<GameState["cards"][string]>,
  subId: string,
): boolean {
  // Stryker disable next-line ConditionalExpression,MethodExpression,BooleanLiteral: survivor: the encounter gives Warden Fatuma's again after this, so only its place beside a later "before" subroutine would differ, and that order is wrong today (CR 9.8.3a, area 11)
  if (subId.startsWith(FATUMA_SUB_PREFIX)) return true;
  if (subId.startsWith("sub-boost-etr-")) return true;
  if (subId.startsWith(`${ice.defId}-etr-asset-`)) return true;
  if (subId.endsWith("-hq") && firstDecl(ice, "hq_protect_subs")) {
    return true;
  }
  const templates = [
    firstDecl(ice, "archives_faceup_per")?.subroutine.id,
    firstDecl(ice, "per_advancement")?.subroutine.id,
    firstDecl(ice, "per_bad_publicity")?.subroutine.id,
    firstDecl(ice, "per_rezzed_subtype")?.subroutine.id,
    firstDecl(ice, "grip_size_on_encounter")?.subroutine.id,
    firstDecl(ice, "etr_per_rezzed_asset")?.subroutine?.id,
  ].filter(Boolean) as string[];
  return templates.some((t) => subId === t || subId.startsWith(`${t}-`));
}

/**
 * Rebuild ice.subroutines from printed base + continuous gained lists.
 * Pass every collector for this sync moment in one call so families do not wipe each other.
 */
export function applyContinuousGainedSubs(
  state: GameState,
  iceId: string,
  gained: ContinuousGainedSub[],
  opts?: { ensureBase?: boolean },
): { before: number; after: number } {
  const ice = state.cards[iceId];
  if (!ice) return { before: 0, after: 0 };
  const before = ice.subroutines?.length ?? 0;
  if (opts?.ensureBase !== false && !ice.baseSubroutines) {
    ice.baseSubroutines = structuredClone(
      // Stryker disable next-line MethodExpression: survivor: the encounter gives Warden Fatuma's and Sub Boost's again after this, and the other cards' come only with a base already kept
      (ice.subroutines ?? []).filter(
        (sub) => !looksLikeContinuousGainedSubId(ice, sub.id),
      ),
    );
  }
  const base = structuredClone(ice.baseSubroutines ?? ice.subroutines ?? []);
  const beforeSubs = gained
    .filter((g) => g.position === "before")
    .map(toSubroutine);
  const afterSubs = gained
    .filter((g) => g.position === "after")
    .map(toSubroutine);
  ice.subroutines = [...beforeSubs, ...base, ...afterSubs];
  return { before, after: ice.subroutines.length };
}

function toSubroutine(g: ContinuousGainedSub): Subroutine {
  return {
    id: g.subId,
    text: g.text,
    effect: g.effect,
  };
}
