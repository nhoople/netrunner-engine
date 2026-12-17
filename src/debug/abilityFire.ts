/**
 * Records which card abilities resolve (CR audit tool 1.18). A debug hook
 * like `applyHook.ts`: unset by default, and the engine never sets it. The
 * engine's tests and full-game run open a sink to count each ability's
 * fires, and so does netrunner-game's visibility fuzz, which plays the
 * built engine.
 *
 * An ability is one record of a supported card's `abilities` of class
 * `paid`, `conditional`, `play` or `subroutine` (CR 9.5 to 9.8) with
 * instructions, keyed `card-id#n` by its index in the card's list.
 *
 * Three engine functions report here, where they are defined:
 * - `evalEffect` (src/effects/eval.ts) as other modules call it, which sees
 *   the root of each tree the engine resolves for a card. The nested trees
 *   `evalEffect` resolves itself do not reach it.
 * - `applyChooseCard` (src/effects/triggers/chooseCard.ts), the first step
 *   of every `do`, which sees each primitive, including those `eval.ts`
 *   resolves itself.
 * - `collectCandidateActions` (src/legality/candidates.ts), which builds the
 *   legal actions, records nothing while it runs: to see whether an
 *   agenda's steal costs can be paid it tries the steal on a copy of the
 *   state, and nothing on that copy resolves.
 *
 * Each passes the source card (`ctx.sourceId`). A tree that equals one of
 * that card's ability records (its instructions, or the `if` the engine
 * wraps around a record with a condition, or a `seq` of them, the way load
 * merges two records on one hook) marks those records. A primitive that
 * appears in exactly one of that card's records, or only in records with
 * the same instructions, marks them too. Records with the same instructions
 * on one card cannot be told apart and are marked together.
 *
 * Outside a recording each report costs one check.
 */
import { getCardDef, supportedCardIds } from "../cards/load.js";
import type { Effect } from "../effects/ir/effect.js";
import type { Primitive } from "../effects/ir/primitive.js";
import type { GameState } from "../state/types/game.js";

/** The ability classes counted (CR 9.5 to 9.8). */
const CLASSES = new Set(["paid", "conditional", "play", "subroutine"]);

/** One counted ability record of a supported card. */
export interface AbilityFireRecord {
  /** `card-id#n`. */
  key: string;
  cardId: string;
  /** Its index in the card's `abilities`. */
  index: number;
  class: "paid" | "conditional" | "play" | "subroutine";
  name?: string;
  trigger?: string;
  instructions: Effect;
  condition?: unknown;
}

let records: AbilityFireRecord[] | undefined;

/** Every counted ability on every supported card, in card then index order. */
export function abilityFireRecords(): AbilityFireRecord[] {
  if (records) return records;
  const list: AbilityFireRecord[] = [];
  for (const cardId of [...supportedCardIds()].sort()) {
    // Stryker disable next-line ArrayDeclaration: a string in place of the empty list has no class, so it is skipped like no list.
    (getCardDef(cardId).abilities ?? []).forEach((record, index) => {
      if (!CLASSES.has(record.class) || !record.instructions) return;
      list.push({
        key: `${cardId}#${index}`,
        cardId,
        index,
        class: record.class as AbilityFireRecord["class"],
        name: record.id ?? record.label ?? record.text,
        trigger: record.trigger,
        // Copies, so a caller cannot change the card definitions.
        instructions: structuredClone(record.instructions),
        condition: structuredClone(record.condition),
      });
    });
  }
  records = list;
  return list;
}

/** JSON with object keys sorted, so two equal trees give the same string. */
export function canonicalTree(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort())
      sorted[k] = (v as Record<string, unknown>)[k];
    return sorted;
  });
}

interface CardIndex {
  /** Canonical tree → keys of the records it is. */
  roots: Map<string, string[]>;
  /** Canonical primitive → keys of the records that contain it. */
  leaves: Map<string, string[]>;
}

let index: Map<string, CardIndex> | undefined;

function add(map: Map<string, string[]>, at: string, key: string): void {
  const list = map.get(at);
  if (!list) map.set(at, [key]);
  else if (!list.includes(key)) list.push(key);
}

// Stryker disable next-line ArrayDeclaration: a string in the list would be a primitive no action is.
function leavesOf(tree: unknown, out: unknown[] = []): unknown[] {
  if (!tree || typeof tree !== "object") return out;
  // Stryker disable next-line ConditionalExpression,BlockStatement: an array walked as an object visits the same items.
  if (Array.isArray(tree)) {
    for (const item of tree) leavesOf(item, out);
    return out;
  }
  const node = tree as Record<string, unknown>;
  if (node.op === "do" && node.action) out.push(node.action);
  for (const value of Object.values(node)) leavesOf(value, out);
  return out;
}

function buildIndex(): Map<string, CardIndex> {
  const byCard = new Map<string, CardIndex>();
  const sameTree = new Map<string, string>();
  for (const ability of abilityFireRecords()) {
    let entry = byCard.get(ability.cardId);
    if (!entry) {
      entry = { roots: new Map(), leaves: new Map() };
      byCard.set(ability.cardId, entry);
    }
    const tree = canonicalTree(ability.instructions);
    sameTree.set(ability.key, tree);
    add(entry.roots, tree, ability.key);
    if (ability.condition) {
      add(
        entry.roots,
        canonicalTree({
          op: "if",
          cond: ability.condition,
          then: ability.instructions,
        }),
        ability.key,
      );
    }
    for (const leaf of leavesOf(ability.instructions)) {
      add(entry.leaves, canonicalTree(leaf), ability.key);
    }
  }
  // A primitive shared by records with different instructions says nothing
  // about which one resolved: drop it.
  for (const entry of byCard.values()) {
    for (const [leaf, keys] of entry.leaves) {
      const trees = new Set(keys.map((key) => sameTree.get(key)));
      if (trees.size > 1) entry.leaves.delete(leaf);
    }
  }
  return byCard;
}

/**
 * Receives the key of each ability that resolves while it is open. It runs
 * in the middle of the engine's step and must not throw: an error would
 * leave the step half done.
 */
export type AbilityFireSink = (key: string) => void;

let sink: AbilityFireSink | null = null;

/** Open `next` (or close, with null). Returns the previous sink. */
export function setAbilityFireSink(
  next: AbilityFireSink | null,
): AbilityFireSink | null {
  const previous = sink;
  sink = next;
  return previous;
}

/** Runs `fn` with recording paused. */
export function abilityFirePaused<T>(fn: () => T): T {
  const previous = setAbilityFireSink(null);
  try {
    return fn();
  } finally {
    setAbilityFireSink(previous);
  }
}

interface Ctx {
  state: GameState;
  sourceId: string;
}

function cardIndex(ctx: Ctx): CardIndex | undefined {
  const defId = ctx.state?.cards?.[ctx.sourceId]?.defId;
  // Stryker disable next-line ConditionalExpression: with no defId, index.get(undefined) is undefined too; the check only skips building the index.
  if (!defId) return undefined;
  index ??= buildIndex();
  return index.get(defId);
}

function mark(keys: readonly string[] | undefined): boolean {
  if (!keys) return false;
  for (const key of keys) sink!(key);
  return true;
}

/** `evalEffect(ctx, effect)`, as another module calls it, is about to run. */
export function noteAbilityTree(ctx: Ctx, effect: Effect): void {
  if (!sink) return;
  const entry = cardIndex(ctx);
  if (!entry) return;
  if (mark(entry.roots.get(canonicalTree(effect)))) return;
  if (effect.op === "seq") {
    for (const child of effect.effects)
      mark(entry.roots.get(canonicalTree(child)));
  }
}

/** `applyChooseCard(ctx, action)`, the first step of every `do`, is about to run. */
export function noteAbilityPrimitive(ctx: Ctx, action: Primitive): void {
  if (!sink) return;
  const entry = cardIndex(ctx);
  if (!entry) return;
  mark(entry.leaves.get(canonicalTree(action)));
}
