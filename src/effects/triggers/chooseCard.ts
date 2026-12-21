/**
 * Choose one card the player can already see and bind it into one effect
 * (CR 1.15.2, 1.15.4). Hidden zones stay out of this primitive (CR 1.21.2).
 */
import { noteAbilityPrimitive } from "../../debug/abilityFire.js";
import {
  openCardName,
  runnerSeesAccessedCard,
} from "../../state/visibility/seatVisibility.js";
import { log } from "../../state/setupAndEnd/createGame.js";
import { isCentral } from "../../state/access/access.js";
import type { CardInstance } from "../../state/types/card.js";
import type { GameState } from "../../state/types/game.js";
import type { RuleCite } from "../../state/types/restrictions.js";
import type { ServerId } from "../../state/types/servers.js";
import { CR } from "../../timing/labels.js";
import type { EffectCtx } from "../eval.js";
import type { Effect } from "../ir/effect.js";
import type { Primitive } from "../ir/primitive.js";
import { hasNoCharacteristics } from "../../state/visibility/facedown.js";
import { openHiddenZoneChoice } from "../../state/visibility/hiddenZoneChoice.js";

type PrimResult =
  { ok: true } | { ok: false; error: string; cites: RuleCite[] };

const CHOSEN = "$chosen";

type ChooseZone = Extract<Primitive, { kind: "choose_card" }>["zone"];

function bindChosen(value: unknown, cardId: string): unknown {
  if (value === CHOSEN) return cardId;
  if (Array.isArray(value))
    return value.map((item) => bindChosen(item, cardId));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      out[key] = bindChosen(child, cardId);
    }
    return out;
  }
  return value;
}

function visibleIds(
  state: GameState,
  chooser: "corp" | "runner",
  zone: ChooseZone,
): { ids: string[] } | { error: string } {
  if (zone === "hq" && chooser !== "corp") {
    return {
      error:
        "HQ is hidden from the Runner. Look or reveal before choosing (CR 1.21.2).",
    };
  }
  if (zone === "grip" && chooser !== "runner") {
    return {
      error:
        "The grip is hidden from the Corp. Look or reveal before choosing (CR 1.21.2).",
    };
  }
  const ids = (() => {
    switch (zone) {
      case "hq":
        return [...state.corp.hand];
      case "grip":
        return [...state.runner.hand];
      case "installed":
        return [...state.runner.installed];
      case "heap":
        return state.runner.discardPile.filter((id) => state.cards[id]?.faceup);
      case "archives":
        return state.corp.discardPile.filter((id) => state.cards[id]?.faceup);
      case "corp_score":
        return [...state.corp.scoreArea];
      case "runner_score":
        return [...state.runner.scoreArea];
      case "remote_root":
        return Object.entries(state.servers)
          .filter(([serverId]) => !isCentral(serverId as ServerId))
          .flatMap(([, server]) => server.root);
    }
  })();
  return { ids: ids.filter((id) => state.cards[id]) };
}

function seenBy(
  state: GameState,
  card: CardInstance,
  chooser: "corp" | "runner",
): boolean {
  if (card.side === chooser || card.rezzed || card.faceup) return true;
  // A card the Runner accessed this breach is not faceup, but they may
  // look at it (CR 7.1.2, 7.3.1a).
  return chooser === "runner" && runnerSeesAccessedCard(state, card.id);
}

export function applyChooseCard(
  ctx: EffectCtx,
  action: Primitive,
): PrimResult | null {
  // The first step of every `do`: each primitive passes here
  // (src/debug/abilityFire.ts).
  noteAbilityPrimitive(ctx, action);
  if (action.kind !== "choose_card") return null;
  const { state, sourceId } = ctx;
  const zone = visibleIds(state, action.chooser, action.zone);
  if ("error" in zone) {
    return {
      ok: false,
      error: zone.error,
      cites: [CR.look, CR.announceTargets],
    };
  }
  const want = action.cardType?.toLowerCase();
  const subtypes = action.includeSubtypes?.map((st) => st.toLowerCase());
  const ids = zone.ids.filter((id) => {
    const card = state.cards[id]!;
    if (action.rezzedOnly && !card.rezzed) return false;
    if (!want && !subtypes?.length) return true;
    // A type or subtype filter matches only a card the chooser can see, so
    // the choice does not reveal a facedown card (CR 1.21.2).
    if (!seenBy(state, card, action.chooser)) return false;
    // A facedown card has no card type or subtypes, even to the Runner who
    // may look at it (CR 8.1.4a).
    if (hasNoCharacteristics(state, id)) return false;
    if (want && card.type.toLowerCase() !== want) return false;
    if (
      subtypes?.length &&
      !(card.subtypes ?? []).some((st) => subtypes.includes(st.toLowerCase()))
    ) {
      return false;
    }
    return true;
  });
  const options: Array<{ id: string; label: string; effect: Effect }> = ids.map(
    (id) => ({
      id: `choose-card:${id}`,
      label: openCardName(state, id, action.chooser),
      effect: bindChosen(structuredClone(action.then), id) as Effect,
    }),
  );
  if (action.optional && options.length > 0) {
    options.push({
      id: "choose-card-decline",
      label: "Decline",
      effect: {
        op: "do",
        action: { kind: "gain_credits", side: action.chooser, amount: 0 },
      },
    });
  }
  // A type or subtype filter over cards the other seat cannot see is asked
  // whenever the zone holds one, its count hidden: which cards pass the
  // filter is hidden information (CR 10.2.2a, 10.2.2b).
  const opened = openHiddenZoneChoice(state, {
    sourceId,
    chooser: action.chooser,
    // Stryker disable next-line ArrayDeclaration: equivalent: facesHiddenFromOthers counts only a card hidden from a spectator, and Stryker's placeholder is no card's id
    pool: want || subtypes?.length ? zone.ids : [],
    options,
    logLine: `Choose 1 card (CR ${CR.announceTargets.number}).`,
  });
  // Stryker disable next-line ConditionalExpression,BooleanLiteral,BlockStatement: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
  if (!opened) {
    // Stryker disable next-line CallExpression: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
    log(
      state,
      // Stryker disable next-line StringLiteral: the line only writes the log, and tests may not read the log (tests/known-failures/log-reading-tests.test.ts)
      `No valid target — the instruction does not act on a card (CR ${CR.targetsGone.number}).`,
    );
  }
  return { ok: true };
}
