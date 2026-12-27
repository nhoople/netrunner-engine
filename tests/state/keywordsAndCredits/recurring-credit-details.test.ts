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
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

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
