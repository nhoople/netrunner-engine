/**
 * Once both players of a psi game have bid, the bids are revealed: every
 * seat sees them (CR 10.14.4, 10.2.3a), and none does before (CR 10.14.2).
 *
 * Set directly: both credit pools, so that every bid can be paid.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  serverOf,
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
});
