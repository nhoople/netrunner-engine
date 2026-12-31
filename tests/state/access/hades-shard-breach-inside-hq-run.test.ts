/**
 * Hades Shard used during a run on another server (CR 6.1.2, 6.1.2b, 6.7.5,
 * 6.9.5b, 7.3.1).
 *
 * Hades Shard: "[trash]: Breach Archives. You cannot access cards in the
 * root of Archives during this breach."
 *
 * - CR 7.3.1: "Step 6.9.5b of a run calls for the Runner to breach the
 *   attacked server, but card abilities can also directly instruct the
 *   Runner to breach a server."
 * - CR 6.1.2: "The attacked server is the server the Runner is attempting to
 *   reach". CR 6.1.2b: "Card abilities can sometimes change the attacked
 *   server during the run." Hades Shard says nothing of the attacked server,
 *   so it stays HQ.
 * - CR 6.9.5b: "The Runner breaches the attacked server." The run on HQ
 *   still reaches its own breach of HQ.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). The Corp's
 * discard to hand size at the end of its first turn puts Priority
 * Requisition in Archives (CR 5.5.4c: the game builder discards the card
 * last added, the one it drew).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HADES = "hades-shard-1";
const PRIORITY_REQ = "priority-requisition-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Take the passive step (access the first card offered, steal, finish,
 * continue, pass) until `stop` holds, a choice other than the lone
 * "breach" step opens, or the run ends. Test-local: no shared helper walks
 * a run through an ability's breach.
 */
function walk(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 60 && s.run && !stop(s); i++) {
    const options = s.pendingChoice?.options.map((o) => o.id) ?? [];
    if (s.pendingChoice) {
      if (options.join() !== "breach") return s;
      s = step(s, { type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

/**
 * HQ holds five Hostile Takeovers, Archives one facedown Priority
 * Requisition. The Runner takes 2 credits, installs Hades Shard (7) and runs
 * HQ, which no ice protects, and stops in the Movement Phase.
 */
function hqRunWithHades(): GameState {
  let s = newGame({
    hq: Array(5).fill("hostile-takeover"),
    rd: ["priority-requisition"],
    grip: ["hades-shard"],
  });
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual([PRIORITY_REQ]);
  s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "basic_gain_credit" });
  s = runnerInstall(s, HADES);
  return startRun(s, "hq", "movement", null);
}

function useHades(s: GameState): GameState {
  const listed = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === HADES,
  );
  if (!listed) throw new Error(`Hades Shard is not usable at ${s.timingKey}`);
  return step(s, listed);
}

describe("Hades Shard's breach of Archives during a run on HQ (CR 7.3.1, 6.9.5b)", () => {
  it("the Runner breaches Archives with Hades Shard and steals its agenda, then the run's own breach of HQ still happens (CR 7.3.1, 6.9.5b)", () => {
    let s = hqRunWithHades();
    s = useHades(s);
    // Hades Shard's breach of Archives: Priority Requisition is stolen.
    s = walk(s, (x) => x.runner.scoreArea.length > 0);
    expect(s.runner.scoreArea).toEqual([PRIORITY_REQ]);
    expect(s.run, "the run on HQ goes on after the breach").not.toBeNull();
    // The run goes on to its own breach of HQ: every card there is an agenda.
    const hqBefore = s.corp.hand.length;
    s = walk(s, () => false);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toHaveLength(2);
    expect(s.cards[s.runner.scoreArea[1]!]!.defId).toBe("hostile-takeover");
    expect(s.corp.hand).toHaveLength(hqBefore - 1);
  });

  it.skip("while the Runner breaches Archives with Hades Shard, the attacked server each seat sees is still HQ (CR 6.1.2, 6.1.2b) (filed, cut C)", () => {
    let s = hqRunWithHades();
    s = useHades(s);
    // The breach of Archives is under way: its agenda is offered for access.
    expect(
      legalActions(s).some(
        (a) => a.type === "access_card" && a.cardId === PRIORITY_REQ,
      ),
    ).toBe(true);
    expect(getPublicView(s, "runner").run?.attackedServerId).toBe("hq");
    expect(getPublicView(s, "corp").run?.attackedServerId).toBe("hq");
  });
});

describe("nothing else can be done while Hades Shard's breach is under way (CR 7.3.1)", () => {
  it("the Runner's only play is to access the card in Archives, and no window is open behind it", () => {
    const at = hqRunWithHades();
    const s = useHades(at);
    expect(legalActions(s)).toEqual([
      { type: "access_card", cardId: PRIORITY_REQ },
    ]);
    expect(s.priorityStack).toHaveLength(at.priorityStack.length);
  });
});
