/**
 * Does a paid ability refer to or act on what is hosted on its source? If so,
 * a cost that trashes the source sets that aside for it (CR 9.5.5). Otherwise
 * it leaves play with the card, at the checkpoint after the cost (CR 10.3.4).
 */

/**
 * Kinds that act on the source's hosted cards: Street Peddler, Read-Write
 * Share, Bookmark. The same guard as below checks it.
 */
const HOSTED_CARD_KINDS = new Set([
  "install_hosted",
  "shuffle_hosted_cards_into_stack",
  "add_all_hosted_to_grip",
]);

/**
 * Kinds that count, move or take the source's own counters, credits among
 * them. A kind missing here costs its card every counter: the guard in
 * area-12-own-trash-ability-gets-its-counters.test.ts compares this with the
 * printed text of the whole pool.
 */
const OWN_COUNTER_KINDS = new Set([
  "add_facedown_archives_to_hq_per_advancement",
  "derez_per_advancement_on_self",
  "install_from_grip_ignore_cost",
  "move_any_advancements_from_self_to_advanceable",
  "move_virus_counters",
  "swap_hq_archives_per_advancement_on_self",
  "take_hosted_credits",
  "take_to_pool",
  "trash_per_power",
  "trash_random_hq_per_power_on_self",
]);

/** An amount counted from the source's own counters. */
const OWN_COUNTER_TALLIES = new Set([
  "source_advancement_counters",
  "source_power_counters",
  "source_virus_counters",
]);

export function effectActsOnHostedCards(effect: unknown): boolean {
  return effectTreeHas(effect, (node) =>
    HOSTED_CARD_KINDS.has((node as { kind?: string }).kind ?? ""),
  );
}

export function effectUsesOwnCounters(effect: unknown): boolean {
  return effectTreeHas(effect, (node) => {
    const action = node as { kind?: string; tally?: { count?: string } };
    return (
      OWN_COUNTER_KINDS.has(action.kind ?? "") ||
      OWN_COUNTER_TALLIES.has(action.tally?.count ?? "")
    );
  });
}

function effectTreeHas(
  effect: unknown,
  match: (node: object) => boolean,
): boolean {
  const seen = new Set<object>();
  const walk = (node: unknown): boolean => {
    if (!node || typeof node !== "object") return false;
    if (seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) return node.some(walk);
    if (match(node)) return true;
    return Object.values(node as Record<string, unknown>).some(walk);
  };
  return walk(effect);
}
