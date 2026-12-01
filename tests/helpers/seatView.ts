/**
 * A seat's view with each card named by its engine id again, so a test can
 * ask which cards the seat may hold by the ids the test gave them.
 *
 * `getPublicView` names every card by a ref that changes when the card
 * becomes a new object (`src/state/visibility/seatRefs.ts`; CR 1.12.1,
 * 10.2.2a). This turns the refs back with the engine's own `fromSeatRefs`,
 * as a host does for an intent. An id the view may not hold is still left
 * out. `tests/state/visibility/fx-card-id.test.ts` checks the refs
 * themselves.
 */
import { getPublicView } from "../../src/api/library.js";
import type { GameState } from "../../src/state/types/game.js";
import type { PublicView, Viewer } from "../../src/state/types/publicView.js";
import { fromSeatRefs, seatRefs } from "../../src/state/visibility/seatRefs.js";

export function engineIdView(state: GameState, viewer: Viewer): PublicView {
  return fromSeatRefs(getPublicView(state, viewer), seatRefs(state, viewer));
}
