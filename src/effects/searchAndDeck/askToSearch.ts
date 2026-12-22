/**
 * "You may search your deck": the question a player answers before they see
 * any card in it (CR 4.1.5, 8.7.1, 9.6.9c).
 */
import type { EffectCtx, EvalResult } from "../eval.js";
import type { Primitive } from "../ir/primitive.js";
import type { Side } from "../../state/types/shared.js";
import { deferContinuationAfter } from "../continuation.js";
import { fx } from "../ir/fx.js";
import { openPendingChoose } from "../../state/triggers/pendingChoice.js";

/** The searches that ask first. Each handles `chosen` and `declined` itself. */
type AsksToSearch = Extract<
  Primitive,
  {
    kind:
      | "may_search_rd_install_rez_ignore_costs"
      | "may_search_rd_non_agenda_any_subtype_to_hq"
      | "search_rd_install_rez_by_printed_rez_cost"
      | "search_stack_take_to_grip";
  }
>;

/** Ask `chooser` whether to search, then run `action` again with the answer. */
export function askToSearch(
  ctx: EffectCtx,
  chooser: Side,
  label: string,
  action: AsksToSearch,
  declineLabel = "Do not search",
): EvalResult {
  const { state, sourceId } = ctx;
  // Another choice is open: this question waits its turn instead of being
  // lost.
  if (state.pendingChoice) {
    deferContinuationAfter(state, { sourceId, effects: [fx.do(action)] });
    return { ok: true };
  }
  openPendingChoose(state, {
    sourceId,
    chooser,
    options: [
      { id: "search", label, effect: fx.do({ ...action, chosen: true }) },
      {
        id: "decline",
        label: declineLabel,
        effect: fx.do({ ...action, declined: true }),
      },
    ],
  });
  return { ok: true };
}
