/**
 * Once both players of a psi game have bid, the bids are revealed: every
 * seat sees them (CR 10.14.4, 10.2.3a), and none does before (CR 10.14.2).
 *
 * Set directly: both credit pools, so that every bid can be paid.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  explainAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  payWith,
  play,
  serverOf,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const shown = (s: GameState) =>
  (["corp", "runner", "spectator"] as const).map(
    (seat) => getPublicView(s, seat).revealedBids,
  );
/** The amounts the Corp is offered to guess. */
const guesses = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "psi_corp_bid" ? [a.amount] : []));
const toEverySeat = <T>(bids: T) => [bids, bids, bids];

describe("The revealed bids of a psi game", () => {
  it("Caprice Nisei: the Runner's 2 and the Corp's 1 are shown to every seat once both are in, and to none before", () => {
    let s = newGame({ hq: ["caprice-nisei", "ice-wall"] });
    s = corpInstall(s, "caprice-nisei-1", "new");
    // Caprice Nisei is rezzed as the Runner passes the unrezzed Ice Wall.
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "caprice-nisei-1") });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 5;
    s.corp.credits = 10;
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "caprice-nisei-1"),
    });
    s = walk(s, (x) => !!x.psi, { rez: ["caprice-nisei-1"] });
    expect(shown(s)).toEqual(toEverySeat(null));
    s = act(s, { type: "psi_runner_bid", amount: 2 });
    expect(shown(s)).toEqual(toEverySeat(null));
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    expect(shown(s)).toEqual(
      toEverySeat({ runner: 2, corp: 1, corpGuessed: false }),
    );
  });

  it("Caprice Nisei: a Corp with 10 credits is refused a bid of 3, and the game still waits for its bid (CR 10.14.3)", () => {
    let s = newGame({ hq: ["caprice-nisei", "ice-wall"] });
    s = corpInstall(s, "caprice-nisei-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "caprice-nisei-1") });
    s = toRunnerAction(endTurn(s));
    s.corp.credits = 10;
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "caprice-nisei-1"),
    });
    s = walk(s, (x) => !!x.psi, { rez: ["caprice-nisei-1"] });
    s = act(s, { type: "psi_runner_bid", amount: 0 });
    expect(applyAction(s, { type: "psi_corp_bid", amount: 3 }).ok).toBe(false);
    expect(s.psi?.corpBid).toBeNull();
    expect(guesses(s)).toEqual([0, 1, 2]);
  });

  it("Rigged Results: the Corp's guess of 1 is shown as a guess", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["rigged-results"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 5;
    s = play(s, "rigged-results-1");
    s = act(s, { type: "psi_runner_bid", amount: 2 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    expect(shown(s)).toEqual(
      toEverySeat({ runner: 2, corp: 1, corpGuessed: true }),
    );
  });

  it.each([
    [0, "even"],
    [1, "odd"],
  ] as const)(
    "Push Your Luck: the Corp's guess %i is shown as the word %s",
    (amount, word) => {
      let s = endTurn(newGame({ grip: ["push-your-luck"] }));
      s.runner.credits = 5;
      s = play(s, "push-your-luck-1");
      s = act(s, { type: "psi_runner_bid", amount: 3 });
      s = act(s, { type: "psi_corp_bid", amount });
      expect(shown(s)).toEqual(
        toEverySeat({ runner: 3, corp: word, corpGuessed: true }),
      );
    },
  );

  it("Rigged Results twice in one turn: the second game starts with no bids shown, and the next Corp turn shows none", () => {
    let s = newGame({ grip: ["rigged-results", "rigged-results"] });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 5;
    s = play(s, "rigged-results-1");
    s = act(s, { type: "psi_runner_bid", amount: 1 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    expect(shown(s)).toEqual(
      toEverySeat({ runner: 1, corp: 1, corpGuessed: true }),
    );
    s = play(toRunnerAction(s), "rigged-results-2");
    expect(shown(s)).toEqual(toEverySeat(null));
    s = act(s, { type: "psi_runner_bid", amount: 2 });
    expect(shown(s)).toEqual(toEverySeat(null));
    s = act(s, { type: "psi_corp_bid", amount: 2 });
    expect(shown(s)).toEqual(
      toEverySeat({ runner: 2, corp: 2, corpGuessed: true }),
    );
    s = toCorpAction(s);
    expect(shown(s)).toEqual(toEverySeat(null));
  });

  it("Rigged Results: a Corp with 0 credits may guess any amount, since a guess costs nothing", () => {
    let s = toRunnerAction(newGame({ grip: ["rigged-results"] }));
    s.runner.credits = 5;
    s.corp.credits = 0;
    s = play(s, "rigged-results-1");
    s = act(s, { type: "psi_runner_bid", amount: 2 });
    expect(guesses(s)).toEqual([0, 1, 2]);
    s = takeListed(s, { type: "psi_corp_bid", amount: 2 }).state;
    expect(s.corp.credits).toBe(0);
  });

  it("Push Your Luck: a Corp with 0 credits may guess even or odd, and nothing else", () => {
    let s = toRunnerAction(newGame({ grip: ["push-your-luck"] }));
    s.runner.credits = 5;
    s.corp.credits = 0;
    s = play(s, "push-your-luck-1");
    s = act(s, { type: "psi_runner_bid", amount: 3 });
    expect(guesses(s)).toEqual([0, 1]);
    expect(applyAction(s, { type: "psi_corp_bid", amount: 2 }).ok).toBe(false);
  });

  it("Caprice Nisei: the bids are already shown while the Runner chooses which credits pay for theirs (CR 10.14.4c)", () => {
    let s = newGame({ hq: ["caprice-nisei", "ice-wall"] });
    s = corpInstall(s, "caprice-nisei-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "caprice-nisei-1") });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 5;
    s.corp.credits = 10;
    s.corp.badPublicity = 1;
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "caprice-nisei-1"),
    });
    s = walk(s, (x) => !!x.psi, { rez: ["caprice-nisei-1"] });
    s = act(s, { type: "psi_runner_bid", amount: 2 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    expect(s.pendingCost?.credits).toBeDefined();
    expect(shown(s)).toEqual(
      toEverySeat({ runner: 2, corp: 1, corpGuessed: false }),
    );
    s = payWith(s, 1);
    expect(s.runner.credits).toBe(4);
    expect(shown(s)).toEqual(
      toEverySeat({ runner: 2, corp: 1, corpGuessed: false }),
    );
  });

  it("Rigged Results: a Runner with 1 credit is refused a bid of 2, and the game still waits for a bid (CR 10.14.3)", () => {
    let s = toRunnerAction(newGame({ grip: ["rigged-results"] }));
    s.runner.credits = 1;
    s = play(s, "rigged-results-1");
    const bid = { type: "psi_runner_bid", amount: 2 } as const;
    expect(explainAction(s, bid)).toMatchObject({
      legal: false,
      reason: "Cannot bid 2¢.",
      cites: [{ number: "10.14.3" }],
    });
    expect(applyAction(s, bid).ok).toBe(false);
    expect(s.runner.credits).toBe(1);
    expect(s.psi?.runnerBid).toBeNull();
    expect(explainAction(s, { ...bid, amount: 1 }).legal).toBe(true);
    s = act(s, { ...bid, amount: 1 });
    expect(s.psi?.runnerBid).toBe(1);
  });

  it("Government Investigations: the Runner cannot secretly spend 2 credits for Rigged Results, though the Corp may guess 2", () => {
    let s = toRunnerAction(
      newGame({ grip: ["government-investigations", "rigged-results"] }),
    );
    s.runner.credits = 5;
    s = toRunnerAction(play(s, "government-investigations-1"));
    s = play(s, "rigged-results-1");
    const amounts = (type: "psi_runner_bid" | "psi_corp_bid") =>
      [0, 1, 2].filter((amount) => explainAction(s, { type, amount }).legal);
    expect(amounts("psi_runner_bid")).toEqual([0, 1]);
    s = act(s, { type: "psi_runner_bid", amount: 1 });
    expect(amounts("psi_corp_bid")).toEqual([0, 1, 2]);
  });
});
