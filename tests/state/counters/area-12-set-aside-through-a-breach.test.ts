/**
 * Reconstruction Contract's "[trash]: Move any number of advancement tokens
 * from Reconstruction Contract to a card that can be advanced", when paying
 * its cost sets off a breach of HQ before the ability resolves. Written from
 * the Comprehensive Rules and the printed cards alone:
 *
 * - CR 10.3.4: "Whenever a player pays a cost, a checkpoint occurs immediately
 *   afterward, before continuing with the effect".
 * - CR 10.3.2: a checkpoint that marked conditional abilities as pending opens
 *   a reaction window at once, "even if this takes place during another
 *   reaction window. After a reaction window closes, the game proceeds to
 *   whatever was due to occur after the checkpoint that caused it to open."
 * - CR 9.5.5: counters hosted on a card trashed for its own ability's cost are
 *   set aside and "still considered 'hosted' for purposes of this ability".
 *   Its third example is this card: the Corp chooses the card to move the
 *   counters to only after the cost's checkpoint and its reaction window.
 *
 * So the order is: the cost is paid; Ob Superheavy Logistics installs and
 * rezzes Reality Threedee ("When you rez this asset, take 1 bad publicity");
 * Raymond Flint breaches HQ ("Whenever the Corp takes bad publicity, breach
 * HQ"); and only then does the Corp move the counters, all 3 of them. Used
 * during a run on R&D, the run then goes on, and the Runner breaches R&D.
 *
 * Every board is reached by legal moves from `newGame`; nothing is set
 * directly. Mushin No Shin places the 3 counters.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CONTRACT = "reconstruction-contract-1";
const FLINT = "raymond-flint-1";
const REALITY = "reality-threedee-1";
const WALL = "ice-wall-1";

const ACCESS = "the Runner accesses a card in HQ";
const ASK_TRASH = "the Runner is asked whether to trash PAD Campaign";
const ASK_SNARE = "the Corp is asked whether to pay for Snare!";
const MOVE = "the Corp is asked where to move the counters";
const ACCESS_RD = "the Runner accesses a card in R&D";

interface Board {
  /** The card the Corp draws on turn 2, the last one in HQ. */
  lastInHq: "pad-campaign" | "snare";
  /** The Runner installs Raymond Flint on turn 1 (default true). */
  flint?: boolean;
  /** The Corp installs that last card too, so HQ is empty. */
  emptyHq?: boolean;
}

/**
 * The Corp's turn 2, in the paid ability window after an install:
 * Reconstruction Contract rezzed with 3 advancement counters, an Ice Wall
 * with none, and only `lastInHq` in HQ, or nothing.
 */
function board({ lastInHq, flint = true, emptyHq = false }: Board): GameState {
  let s = newGame({
    corpIdentity: "ob-superheavy-logistics-extract-export-excel",
    hq: ["mushin-no-shin", "reconstruction-contract", "ice-wall"],
    rd: ["pad-campaign", lastInHq, "reality-threedee"],
    grip: ["raymond-flint"],
  });
  s = takeOffer(play(s, "mushin-no-shin-1"), `choose-card:${CONTRACT}`);
  if (s.pendingChoice) s = takeOffer(s); // A new server is the only place.
  s = corpInstall(s, WALL, { ice: "hq" });
  s = endTurn(s);
  if (flint) s = runnerInstall(s, FLINT);
  s = toCorpAction(s);
  s = corpInstall(s, "pad-campaign-1", "new");
  if (emptyHq) s = corpInstall(s, "pad-campaign-2", "new");
  s = rez(s, CONTRACT);

  const last = lastInHq === "snare" ? "snare-1" : "pad-campaign-2";
  expect(s.corp.hand, "setup: HQ").toEqual(emptyHq ? [] : [last]);
  expect(s.cards[CONTRACT]!.advancementCounters, "setup: counters").toBe(3);
  return s;
}

/**
 * The same board on the Runner's next turn, in the first window of a run on
 * R&D where the Corp may use Reconstruction Contract (CR 6.9.1). No ice
 * protects R&D.
 */
function runOnRd(options: Board): GameState {
  const s = step(toRunnerAction(board(options)), {
    type: "basic_run",
    serverId: "rd",
  });
  return walk(s, (x) => !x.run || !!contractAbility(x));
}

/** Reconstruction Contract's [trash] ability, if it may be used now. */
const contractAbility = (s: GameState) =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === CONTRACT,
  );

/**
 * Use Reconstruction Contract, find Reality Threedee with Ob, and play on to
 * the Corp's next action, or to the end of the run in progress. The Runner
 * declines to trash, the Corp declines to pay for Snare!, and the Corp moves
 * 3 counters to Ice Wall if it may. Returns what happened, in order, and the
 * state before and after.
 */
function useContract(s: GameState) {
  const inRun = !!s.run;
  const before = snapshot(s);
  const ability = contractAbility(s);
  if (!ability) throw new Error("Reconstruction Contract cannot be used");
  s = act(s, ability);
  s = takeOffer(s, "search");
  s = takeOffer(s, `choose-card:${REALITY}`);
  // One listed step at a time from here, so nothing is passed unseen.
  s = step(s, {
    type: "choose_option",
    optionId: "install-dest:__new_remote__",
  });

  const order: string[] = [];
  const see = (what: string) => {
    if (order.at(-1) !== what) order.push(what);
  };
  const after = walk(
    s,
    (x) =>
      !x.pendingChoice && (inRun ? !x.run : x.timingKey === "corp.takeAction"),
    {
      record: (x) => {
        for (const a of legalActions(x)) {
          // The Runner's access from HQ is a random card (CR 7.3.4a).
          if (a.type === "access_card") {
            see(a.cardId === "hq:random-card" ? ACCESS : ACCESS_RD);
          }
          if (a.type === "trash_accessed" && a.cardId === "pad-campaign-2") {
            see(ASK_TRASH);
          }
        }
        if (x.pendingChoice?.sourceId === "snare-1") see(ASK_SNARE);
        if (x.pendingChoice?.sourceId === CONTRACT) see(MOVE);
      },
      answer: (x) => {
        const ids = x.pendingChoice!.options.map((o) => o.id);
        if (x.pendingChoice!.sourceId === CONTRACT) {
          const three = `rc:${WALL}:3`;
          // Fewer than 3 on offer: take the most, and the test's count fails.
          return ids.includes(three) ? three : ids.at(-1);
        }
        return ids.find((id) => id === "decline");
      },
    },
  );
  return { order, before, after };
}

/** The Corp took the bad publicity, and all 3 counters are on Ice Wall. */
function expectAllThreeMoved(before: GameState, after: GameState) {
  expectStateDelta(before, after, {
    "corp.badPublicity": { to: 1 },
    [`cards.${WALL}.advancementCounters`]: { to: 3 },
    [`cards.${CONTRACT}.zone`]: { to: "corp:archives" },
  });
}

describe("Reconstruction Contract's counters through a breach its cost sets off (CR 9.5.5, 10.3.2, 10.3.4)", () => {
  describe("the breach finishes before the Corp moves the counters (CR 10.3.2, 10.3.4)", () => {
    it("when the Runner is asked whether to trash the accessed PAD Campaign", () => {
      const { order } = useContract(board({ lastInHq: "pad-campaign" }));
      expect(order).toEqual([ACCESS, ASK_TRASH, MOVE]);
    });

    it("when the Corp is asked whether to pay for the accessed Snare!", () => {
      const { order } = useContract(board({ lastInHq: "snare" }));
      expect(order).toEqual([ACCESS, ASK_SNARE, MOVE]);
    });
  });

  describe("all 3 counters can still be moved to Ice Wall (CR 9.5.5)", () => {
    it("when the Runner declined to trash PAD Campaign during the breach", () => {
      const { before, after } = useContract(
        board({ lastInHq: "pad-campaign" }),
      );
      expectAllThreeMoved(before, after);
    });

    it("when the Corp declined to pay for Snare! during the breach", () => {
      const { before, after } = useContract(board({ lastInHq: "snare" }));
      expectAllThreeMoved(before, after);
    });
  });

  describe("controls: nothing is asked between the cost and the move", () => {
    it("without Raymond Flint there is no breach, and all 3 counters move (CR 9.5.5)", () => {
      const { order, before, after } = useContract(
        board({ lastInHq: "pad-campaign", flint: false }),
      );
      expect(order).toEqual([MOVE]);
      expectAllThreeMoved(before, after);
    });

    it("with Raymond Flint and no card in HQ to access, all 3 counters move (CR 9.5.5)", () => {
      const { order, before, after } = useContract(
        board({ lastInHq: "pad-campaign", emptyHq: true }),
      );
      expect(order).toEqual([MOVE]);
      expectAllThreeMoved(before, after);
    });
  });

  describe("during a run on R&D, the breach of HQ finishes, then the Corp moves the counters, then the run goes on (CR 10.3.2, 10.3.4)", () => {
    it("when the Runner is asked whether to trash the accessed PAD Campaign", () => {
      const { order } = useContract(runOnRd({ lastInHq: "pad-campaign" }));
      expect(order).toEqual([ACCESS, ASK_TRASH, MOVE, ACCESS_RD]);
    });

    it("when the Corp is asked whether to pay for the accessed Snare!", () => {
      const { order } = useContract(runOnRd({ lastInHq: "snare" }));
      expect(order).toEqual([ACCESS, ASK_SNARE, MOVE, ACCESS_RD]);
    });
  });

  describe("during a run on R&D, all 3 counters can still be moved to Ice Wall (CR 9.5.5)", () => {
    it("when the Runner declined to trash PAD Campaign during the breach of HQ", () => {
      const { before, after } = useContract(
        runOnRd({ lastInHq: "pad-campaign" }),
      );
      expectAllThreeMoved(before, after);
    });

    it("when the Corp declined to pay for Snare! during the breach of HQ", () => {
      const { before, after } = useContract(runOnRd({ lastInHq: "snare" }));
      expectAllThreeMoved(before, after);
    });
  });

  describe("controls during a run on R&D: nothing is asked between the cost and the move", () => {
    it("with no card in HQ to access, all 3 counters move and the run goes on (CR 9.5.5)", () => {
      const { order, before, after } = useContract(
        runOnRd({ lastInHq: "pad-campaign", emptyHq: true }),
      );
      expect(order).toEqual([MOVE, ACCESS_RD]);
      expectAllThreeMoved(before, after);
    });

    it("without Raymond Flint there is no breach of HQ, all 3 counters move and the run goes on (CR 9.5.5)", () => {
      const { order, before, after } = useContract(
        runOnRd({ lastInHq: "pad-campaign", flint: false }),
      );
      expect(order).toEqual([MOVE, ACCESS_RD]);
      expectAllThreeMoved(before, after);
    });
  });
});
