/**
 * Imp: "When you install this program, place 2 virus counters on it.
 * Access, once per turn → Hosted virus counter: Trash the card you are
 * accessing."
 *
 * The ability is a mid-access paid ability (CR 7.1.4): its cost is 1 hosted
 * virus counter, its effect trashes the accessed card, which goes to the
 * Corp's discard pile (CR 1.19.1), with no other choice and no credits paid.
 * It can be used once per turn: a second access the same turn does not offer
 * it, while Imp still hosts a counter; the next turn it is offered again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const IMP = "imp-1";
const IN_REMOTE = "pad-campaign-1";

const impOn = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) =>
      a.type === "access_trash_with_virus" &&
      a.cardId === cardId &&
      a.sourceId === undefined,
  );

/** PAD Campaign in a remote, two more in HQ; the Runner installs Imp. */
function withImp(): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: ["pad-campaign", "pad-campaign", "pad-campaign"],
    grip: ["imp"],
  });
  s = corpInstall(s, IN_REMOTE, "new");
  const remote = serverOf(s, IN_REMOTE);
  s = toRunnerAction(endTurn(s));
  // Set directly: enough credits that the basic trash is also offered, so
  // each access stops at its mid-access step; how the Runner got them is not
  // what this test is about.
  s.runner.credits = 20;
  s = runnerInstall(s, IMP);
  return { s, remote };
}

/** Run on the remote, access its PAD Campaign and use Imp on it. */
function impTheRemote(s: GameState, remote: ServerId): GameState {
  s = startRun(s, remote, "breach", null);
  const accessed = applyAction(s, { type: "access_card", cardId: IN_REMOTE });
  if (!accessed.ok) throw new Error(accessed.error);
  return act(accessed.state, {
    type: "access_trash_with_virus",
    cardId: IN_REMOTE,
  });
}

describe("Imp trashes the accessed card for a hosted virus counter, once per turn (CR 7.1.4, 7.1.5, 1.19.1)", () => {
  it("Imp spends 1 of its virus counters to trash an accessed PAD Campaign to Archives, with no credits paid and no other choice (CR 7.1.4, 1.19.1)", () => {
    const { s: start, remote } = withImp();
    expect(start.cards[IMP]!.virusCounters).toBe(2);
    let s = startRun(start, remote, "breach", null);
    const accessed = applyAction(s, { type: "access_card", cardId: IN_REMOTE });
    expect(accessed.ok).toBe(true);
    if (!accessed.ok) return;
    s = accessed.state;
    expect(impOn(s, IN_REMOTE)).toBe(true);

    const before = snapshot(s);
    const used = applyAction(s, {
      type: "access_trash_with_virus",
      cardId: IN_REMOTE,
    });
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.state.pendingChoice).toBeNull();
    expectStateDelta(before, used.state, {
      [`cards.${IN_REMOTE}.zone`]: { to: "corp:archives" },
      [`cards.${IMP}.virusCounters`]: -1,
    });
    expect(used.state.corp.discardPile).toContain(IN_REMOTE);
    expect(used.state.runner.credits).toBe(before.runner.credits);
  });

  it("Imp is not offered on a second access the same turn, though it still hosts a counter (CR 7.1.4, once per turn)", () => {
    const { s: start, remote } = withImp();
    let s = impTheRemote(start, remote);
    s = toRunnerAction(s);
    expect(s.cards[IMP]!.virusCounters).toBe(1);
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "pad-campaign-2");
    // The access stops at its mid-access step: the basic trash is offered.
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: "pad-campaign-2",
    });
    expect(impOn(s, "pad-campaign-2")).toBe(false);
  });

  it("control: on the Runner's next turn Imp is offered again on a PAD Campaign accessed in HQ (CR 7.1.4)", () => {
    const { s: start, remote } = withImp();
    let s = impTheRemote(start, remote);
    s = toRunnerAction(endTurn(toRunnerAction(s)));
    expect(s.cards[IMP]!.virusCounters).toBe(1);
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "pad-campaign-2");
    expect(impOn(s, "pad-campaign-2")).toBe(true);
    s = act(s, { type: "access_trash_with_virus", cardId: "pad-campaign-2" });
    expect(s.cards["pad-campaign-2"]!.zone).toBe("corp:archives");
    expect(s.cards[IMP]!.virusCounters).toBe(0);
  });
});
