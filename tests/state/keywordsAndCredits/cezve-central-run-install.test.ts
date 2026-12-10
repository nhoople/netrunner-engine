/**
 * Cezve: "2[recurring-credit] ... You can spend hosted credits during runs
 * on central servers." (CR 1.10.5a, 1.10.5b, 1.10.5c)
 *
 * Written from the rules and the printed text alone (TL-backfill-sample,
 * behavior 19). Cezve's recurring credits are placed when it is installed
 * and refilled to 2 before the Runner's turn begins (CR 1.10.5a-c). Its
 * text lets them be spent during a run on a central server, with no limit
 * on what they pay for, so they pay an install cost the Runner pays during
 * a run on HQ; they may not be spent during a run on a remote server.
 *
 * The install during the run is Clone Chip's "[trash]: Install a program
 * from your heap (paying the install cost)." Its trigger cost has no
 * credits, so the only credits spent are Corroder's install cost, 2.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const CEZVE = "cezve-1";
const CLONE_CHIP = "clone-chip-1";
const CORRODER = "corroder-1";

interface Board {
  s: GameState;
  remote: ServerId;
}

/**
 * The Runner's second turn, at their first action: Cezve and Clone Chip are
 * installed, Corroder is in the heap and the Corp has PAD Campaign in a
 * remote server. Corroder got to the heap by the Runner's discard step at
 * the end of their first turn, which discards the card last added to the
 * grip (tests/helpers/game.ts). The Runner's credit pool is then 0.
 */
function board(): Board {
  let s = newGame({
    hq: ["pad-campaign"],
    grip: [
      "cezve",
      "clone-chip",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "corroder",
    ],
  });
  s = corpInstall(s, "pad-campaign-1", "new");
  const remote = serverOf(s, "pad-campaign-1");
  s = toRunnerAction(endTurn(s));
  s = toRunnerAction(runnerInstall(s, CEZVE));
  s = toRunnerAction(runnerInstall(s, CLONE_CHIP));
  s = toRunnerAction(endTurn(s));
  expect(engineIdView(s, "runner").self.discardPile).toEqual([CORRODER]);
  // An empty credit pool, so only Cezve's credits could pay Corroder's
  // install cost; how the pool got there is not what this test is about.
  s.runner.credits = 0;
  return { s, remote };
}

/**
 * Start a run on `server`, use Clone Chip at the first paid ability window
 * and choose Corroder from the heap, declining to trash programs first
 * (CR 8.5.6c), when those choices are offered.
 */
function cloneChipCorroder(s: GameState, server: ServerId): GameState {
  s = act(s, { type: "basic_run", serverId: server });
  s = act(s, {
    type: "use_paid_ability",
    cardId: CLONE_CHIP,
    abilityId: "clone-chip-install",
  });
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const ids = legalActions(s).flatMap((a) =>
      a.type === "choose_option" ? [a.optionId] : [],
    );
    const next =
      ids.find((id) => id.endsWith(`:${CORRODER}`)) ??
      ids.find((id) => id.endsWith("done"));
    if (!next) break;
    s = act(s, { type: "choose_option", optionId: next });
  }
  return s;
}

function installed(s: GameState): string[] {
  return engineIdView(s, "runner").self.installed;
}

describe("Cezve's credits pay for an install during a run on a central server (CR 1.10.5a)", () => {
  it("during a run on HQ, Cezve's 2 credits pay Corroder's install cost from Clone Chip (CR 1.10.5a)", () => {
    const { s: start } = board();
    expect(start.cards[CEZVE]!.recurringCredits).toBe(2);
    const s = cloneChipCorroder(start, "hq");
    expect(installed(s)).toContain(CORRODER);
    expect(engineIdView(s, "runner").self.discardPile).not.toContain(CORRODER);
    expect(s.runner.credits).toBe(0);
    expect(s.cards[CEZVE]!.recurringCredits).toBe(0);
  });

  it("control: during a run on a remote server, Cezve's credits cannot pay, and Corroder stays in the heap (CR 1.10.5a)", () => {
    const { s: start, remote } = board();
    const s = cloneChipCorroder(start, remote);
    expect(installed(s)).not.toContain(CORRODER);
    expect(engineIdView(s, "runner").self.discardPile).toContain(CORRODER);
    expect(s.cards[CEZVE]!.recurringCredits).toBe(2);
  });
});
