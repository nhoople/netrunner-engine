/**
 * Comparing a choice's options without their order (TL-test-quality).
 *
 * The rules say which options a player has, not the order a table lists
 * them in: no rule orders a choice's options. A test
 * that compares the exact order of `pendingChoice.options` ids fails when
 * the engine lists the same options differently, and passes a wrong order
 * nobody meant to check. `anyOrder` sorts a list of ids so two lists with
 * the same members compare equal:
 *
 *     expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
 *       anyOrder(["accept", "decline"]),
 *     );
 *
 * A test about an order the rules do set (cards arranged on top of a deck,
 * CR 8.3.3) compares that order as it is.
 */
export function anyOrder(ids: readonly string[]): string[];
export function anyOrder(
  ids: readonly string[] | undefined,
): string[] | undefined;
export function anyOrder(
  ids: readonly string[] | undefined,
): string[] | undefined {
  return ids === undefined ? undefined : [...ids].sort();
}
