/**
 * Smaller points of recurring credits: which cards Mirror offers to refill, how
 * a replaced credit is counted, and what a card without them holds
 * (CR 1.10.5a, 1.10.5d).
 *
 * Set directly: the recurring credits on the card and how many were spent,
 * since how they were spent is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  setupGame,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A successful R&D run with Mirror and Multithreader, holding and spent as said. */
function afterRdRun(holding: number, spent: number): GameState {
  const s = toRunnerAction(endTurn(newGame({})));
  putCard(s, "mirror", "runner:installed", { id: "mirror" });
  const threads = putCard(s, "multithreader", "runner:installed", {
    id: "threads",
  });
  threads.recurringCredits = holding;
  threads.recurringCreditsSpent = spent;
  return passRun(act(s, { type: "basic_run", serverId: "rd" }));
}

describe("Mirror: replace 1 spent recurring credit (CR 1.10.5a)", () => {
  it("offers Multithreader with 1 of its 2 credits spent, and names it", () => {
    let s = afterRdRun(1, 1);
    expect(s.pendingChoice?.options).toMatchObject([
      {
        id: "decl:mirror:threads",
        label: "Replace 1 spent recurring credit on Multithreader",
      },
      { id: "decl:decline", label: "Decline" },
    ]);
    s = act(s, { type: "choose_option", optionId: "decl:mirror:threads" });
    expect(s.cards["threads"]).toMatchObject({
      recurringCredits: 2,
      recurringCreditsSpent: 0,
    });
  });

  it("with both credits spent, 1 comes back and 1 is still spent", () => {
    let s = afterRdRun(0, 2);
    s = act(s, { type: "choose_option", optionId: "decl:mirror:threads" });
    expect(s.cards["threads"]).toMatchObject({
      recurringCredits: 1,
      recurringCreditsSpent: 1,
    });
  });

  it("does not offer a card that already holds its full number", () => {
    const s = afterRdRun(2, 1);
    expect(
      (s.pendingChoice?.options ?? []).filter((o) =>
        o.id.startsWith("decl:mirror:"),
      ),
    ).toEqual([]);
  });
});

it("a card without recurring credits holds none, not even 0, once installed (CR 1.10.5a)", () => {
  let s = toRunnerAction(endTurn(newGame({ grip: ["corroder"] })));
  s = runnerInstall(s, "corroder-1");
  expect(s.cards["corroder-1"]!.recurringCredits).toBeUndefined();
});

describe("recurring credits on a card that becomes active (CR 1.10.5b)", () => {
  it("Khondi Plaza rezzed with two remote servers gets 2 credits; the central servers do not count", () => {
    let s = newGame({ hq: ["khondi-plaza"] });
    s.corp.credits = 9;
    putCard(s, "pad-campaign", `server:${newRemote(s)}:root`);
    s = corpInstall(s, "khondi-plaza-1", "new");
    s = rez(s, "khondi-plaza-1");
    expect(s.cards["khondi-plaza-1"]!.recurringCredits).toBe(2);
  });

  it('Ele "Smoke" Scovak holds her credit from the start of the game, before any turn begins', () => {
    const s = setupGame({
      corp: { identityId: "haas-bioroid-precision-design", cards: [] },
      runner: {
        identityId: "ele-smoke-scovak-cynosure-of-the-net",
        cards: [],
      },
      random: () => 0.5,
    });
    expect(s.cards[s.runner.identityId]!.recurringCredits).toBe(1);
  });
});
