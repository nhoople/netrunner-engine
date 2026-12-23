/**
 * A breach of HQ: the random card is chosen when it is accessed, so before
 * the access no seat's view tells which HQ card it will be.
 *
 * CR 7.3.4a: "When presented with candidates during a breach of HQ, the
 * Runner chooses either a specific candidate that is not in the Corp's
 * hand or to access a random candidate from among the ones in the Corp's
 * hand. A card randomly chosen this way is treated as though the Runner
 * had chosen it."
 * CR 10.2.2a: the cards in HQ are hidden information; CR 10.2.2b: a player
 * cannot learn hidden information without a game effect, a rule, or the
 * other player telling them. Which hand card the random draw will fall on
 * is decided by no player until the access, so no seat may see it before.
 * CR 7.1.2: once it is being accessed, the Runner and the Corp may look at
 * it (the positive checks); a spectator, who sees open information only
 * (CR 10.2.3a), may not.
 *
 * Form: two games that differ only in where the random draw falls, stepped
 * the same way; every seat's views up to the access are identical, and the
 * access itself shows the two games did fall on different cards.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  getPublicView,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { newGame, toCorpAction, toRunnerAction } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Three HQ cards, each with a fixed id so the two games name them alike. */
const HAND: ReadonlyArray<readonly [id: string, defId: string]> = [
  ["hq-a", "hedge-fund"],
  ["hq-b", "pad-campaign"],
  ["hq-c", "ice-wall"],
];

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

/** One host move: the action alone, nothing answered for either player. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The Runner's first action of a game whose HQ holds `hand` (in that
 * order), built from `createInitialState` with the random seed `seed`.
 */
function build(
  seed: number | undefined,
  hand: ReadonlyArray<readonly [string, string]>,
): GameState {
  let s: GameState;
  if (seed === undefined) {
    s = newGame();
  } else {
    s = createInitialState({ seed, stopAfterFirstCycle: false });
    s = toCorpAction(s);
  }
  for (const [id, defId] of hand) putCard(s, defId, "corp:hq", { id });
  return toRunnerAction(s);
}

interface Walk {
  /** Each viewer's view at every stop, from the run action to the random access. */
  views: Record<Viewer, PublicView[]>;
  /** The state right after the random access. */
  accessed: GameState;
}

/**
 * Run on HQ and walk to the breach's access, taking the same passive step
 * at each stop (no jack out, breach, every window passed), recording each
 * viewer's view; then access a random card from HQ.
 */
function runToRandomAccess(s: GameState): Walk {
  s = hostStep(s, { type: "basic_run", serverId: "hq" });
  const views = Object.fromEntries(
    VIEWERS.map((v) => [v, [getPublicView(s, v)]]),
  ) as Record<Viewer, PublicView[]>;
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    const random = legal.find(
      (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
    );
    if (random) {
      return { views, accessed: hostStep(s, random) };
    }
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = hostStep(s, next);
    for (const v of VIEWERS) views[v].push(getPublicView(s, v));
  }
  throw new Error("the breach's random access was not reached");
}

/** The card the Runner is accessing, by engine id, in `viewer`'s view. */
function accessing(s: GameState, viewer: Viewer): string | null {
  return engineIdView(s, viewer).run?.accessingCardId ?? null;
}

describe("A breach of HQ chooses the random card when it is accessed (CR 7.3.4a, 10.2.2a, 10.2.2b)", () => {
  // Two seeds whose random access falls on different HQ cards. The seed is
  // the engine's hidden random stream: no seat sees it.
  const SEED_A = 1;
  const SEED_B = 4;

  it("control: the two seeds' random accesses fall on different HQ cards, which the Runner and the Corp may look at (CR 7.1.2) and a spectator may not (CR 10.2.3a)", () => {
    const a = runToRandomAccess(build(SEED_A, HAND)).accessed;
    const b = runToRandomAccess(build(SEED_B, HAND)).accessed;
    const drawnA = accessing(a, "runner");
    const drawnB = accessing(b, "runner");
    expect(HAND.map(([id]) => id)).toContain(drawnA);
    expect(HAND.map(([id]) => id)).toContain(drawnB);
    expect(drawnA).not.toBe(drawnB);
    expect(accessing(a, "corp")).toBe(drawnA);
    expect(accessing(b, "corp")).toBe(drawnB);
    expect(accessing(a, "spectator")).toBeNull();
  });

  for (const viewer of VIEWERS) {
    it(`before the access, the ${viewer} sees the same run whichever HQ card the random access will fall on (CR 7.3.4a, 10.2.2b)`, () => {
      const a = runToRandomAccess(build(SEED_A, HAND)).views[viewer];
      const b = runToRandomAccess(build(SEED_B, HAND)).views[viewer];
      expect(a.length).toBeGreaterThan(1);
      expect(a).toEqual(b);
    });
  }

  // The same cards in a different order in HQ: the same draw falls on a
  // different card. The Corp's own view lists its hand in order, so only
  // the seats that may not see into HQ are compared here (CR 4.1.6).
  const REORDERED = [...HAND].reverse();

  it("control: with the HQ cards in another order, the random access falls on a different card", () => {
    const a = runToRandomAccess(build(undefined, HAND)).accessed;
    const b = runToRandomAccess(build(undefined, REORDERED)).accessed;
    expect(accessing(a, "runner")).not.toBe(accessing(b, "runner"));
  });

  for (const viewer of ["runner", "spectator"] as const) {
    it(`before the access, the ${viewer} sees the same run whatever order the HQ cards are in (CR 7.3.4a, 10.2.2a)`, () => {
      const a = runToRandomAccess(build(undefined, HAND)).views[viewer];
      const b = runToRandomAccess(build(undefined, REORDERED)).views[viewer];
      expect(a).toEqual(b);
    });
  }
});
