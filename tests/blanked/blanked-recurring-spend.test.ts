/**
 * Blanked Cyberfeeder, Cezve, Azimat, Dedicated Server and NBN: Making News
 * lend no hosted credits, and a blanked Always Be Running no longer binds
 * the Runner's first click (CR 9.12.1d). Credits on a card can be spent
 * only as a card ability says (CR 1.10.4, 1.10.4b), and a blank card has
 * none. Each test sets the game up by legal actions (tests/helpers/game.ts),
 * leaves the payer's credit pool empty, takes the action the hosted credits
 * pay for with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks whether it happened.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if the engine accepts it; otherwise the state is unchanged. */
function attempt(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

const hosted = (s: GameState, id: string) => s.cards[id]!.recurringCredits;

describe("blanked recurring credits (CR 9.12.1d, 1.10.4)", () => {
  it("Cyberfeeder: its credit pays to install a virus program, and not once Cyberfeeder is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["cyberfeeder", "datasucker"] }));
        s = toRunnerAction(runnerInstall(s, "cyberfeeder-1"));
        // Set directly: the Runner's empty pool is not what the test is about.
        s.runner.credits = 0;
        return s;
      },
      "cyberfeeder-1",
      // Datasucker, a virus program, costs 1 to install.
      (s) =>
        attempt(s, {
          type: "basic_install",
          cardId: "datasucker-1",
          destination: { kind: "installed" },
        }),
    );
    expect(unblanked.after.runner.installed).toContain("datasucker-1");
    expect(hosted(unblanked.after, "cyberfeeder-1")).toBe(0);
    expect(blanked.after.runner.hand).toContain("datasucker-1");
    expect(hosted(blanked.after, "cyberfeeder-1")).toBe(1);
  });

  it("Cezve: its credits can be spent during a run on a central server, and not once Cezve is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ grip: ["cezve", "corroder"], rd: ["ice-wall"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "cezve-1");
        s = runnerInstall(s, "corroder-1");
        // Set directly: the Runner's empty pool is not what the test is about.
        s.runner.credits = 0;
        return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      },
      "cezve-1",
      // Corroder breaks Ice Wall's subroutine for 1 credit.
      (s) =>
        attempt(s, {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        }),
    );
    expect(hosted(unblanked.after, "cezve-1")).toBe(1);
    expect(hosted(blanked.after, "cezve-1")).toBe(2);
  });

  it("Azimat: its credits pay a trash cost, and not once Azimat is blank (CR 9.12.1d)", () => {
    let server: ServerId = "hq";
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["red-herrings"], grip: ["azimat"] });
        s = corpInstall(s, "red-herrings-1", "new");
        server = serverOf(s, "red-herrings-1");
        s = endTurn(s);
        s = runnerInstall(s, "azimat-1");
        // Set directly: the Runner's empty pool is not what the test is about.
        s.runner.credits = 0;
        s = startRun(s, server, "breach", null);
        // Red Herrings has a trash cost of 1.
        return attempt(s, { type: "access_card", cardId: "red-herrings-1" });
      },
      "azimat-1",
      (s) => attempt(s, { type: "trash_accessed", cardId: "red-herrings-1" }),
    );
    expect(unblanked.after.corp.discardPile).toContain("red-herrings-1");
    expect(hosted(unblanked.after, "azimat-1")).toBe(1);
    expect(blanked.after.cards["red-herrings-1"]!.zone).toBe(
      `server:${server}:root`,
    );
    expect(hosted(blanked.after, "azimat-1")).toBe(2);
  });

  it("Dedicated Server: its credits pay to rez ice, and not once Dedicated Server is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["dedicated-server"], rd: ["ice-wall"] });
        s = corpInstall(s, "dedicated-server-1", "new");
        s = rez(s, "dedicated-server-1");
        s = corpInstall(s, "ice-wall-1", { ice: "rd" });
        s = endTurn(s);
        // Set directly: the Corp's empty pool is not what the test is about.
        s.corp.credits = 0;
        // The Runner approaches Ice Wall and passes priority: the Corp may
        // rez it (CR 6.9.2b).
        s = startRun(s, "rd", "approach_ice", 0);
        return attempt(s, { type: "pass_window" });
      },
      "dedicated-server-1",
      // Ice Wall costs 1 to rez.
      (s) => attempt(s, { type: "rez_ice", cardId: "ice-wall-1" }),
    );
    expect(unblanked.after.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(hosted(unblanked.after, "dedicated-server-1")).toBe(1);
    expect(blanked.after.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(hosted(blanked.after, "dedicated-server-1")).toBe(2);
  });

  // The engine resolves a trace started in play without the Corp's spend
  // step (CR 10.8.6), so no credits, from the pool or from NBN: Making
  // News, can be spent on it: `boost_trace` is refused.
  it.skip("NBN: Making News: its credits can be spent during a trace, and not once Making News is blank (CR 9.12.1d) (filed, area 11)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // The Corp's identity is NBN: Making News from the start of the game
        // (CR 1.6.1).
        let s = newGame({
          corpIdentity: "nbn-making-news",
          hq: ["sea-source"],
        });
        s = endTurn(s);
        // A successful run on HQ lets the Corp play SEA Source.
        s = passRun(startRun(s, "hq", "breach", null));
        s = toCorpAction(endTurn(s));
        // Set directly: SEA Source costs 2, which leaves the pool empty.
        s.corp.credits = 2;
        return s;
      },
      "nbn-making-news-1",
      // SEA Source: "Trace[3]. If successful, give the Runner 1 tag."
      (s) =>
        attempt(play(s, "sea-source-1"), { type: "boost_trace", credits: 2 }),
    );
    expect(hosted(unblanked.after, "nbn-making-news-1")).toBe(0);
    expect(hosted(blanked.after, "nbn-making-news-1")).toBe(2);
  });
});

describe("blanked Always Be Running (CR 9.12.1d)", () => {
  it("Always Be Running: the first click each turn must be spent to run or play a run event, and nothing once Always Be Running is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["always-be-running"] }));
        s = runnerInstall(s, "always-be-running-1");
        // The Runner's next turn, before any click is spent.
        return toRunnerAction(endTurn(s));
      },
      "always-be-running-1",
      (s) => attempt(s, { type: "basic_gain_credit" }),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits,
    );
    expect(unblanked.after.runner.clicks).toBe(unblanked.before.runner.clicks);
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits + 1,
    );
    expect(blanked.after.runner.clicks).toBe(blanked.before.runner.clicks - 1);
  });
});
