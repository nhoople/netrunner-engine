/**
 * The legality agreement check (`src/debug/legalityAgreement.ts`) given a
 * hand-made list: a move apply accepts that the list leaves out is reported
 * as "accepted but not listed", a listed move apply refuses as "listed but
 * refused", and a move the list holds (in any of its forms) is not reported.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  legalityDisagreements,
  type Disagreement,
} from "../../src/debug/legalityAgreement.js";
import { newGame, toRunnerAction } from "../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

/** The Runner's first action, with Sure Gamble, Easy Mark, Dirty Laundry and Corroder in the grip. */
function runnerAction(): GameState {
  return toRunnerAction(
    newGame({
      grip: ["sure-gamble", "easy-mark", "dirty-laundry", "corroder"],
    }),
  );
}

const reported = (
  found: readonly Disagreement[],
  code: string,
  action: Action,
) =>
  found.filter(
    (d) =>
      d.code === code && JSON.stringify(d.action) === JSON.stringify(action),
  );

describe("a partial list: what is missing is reported, what is present is not (CR 5.7.1c, 5.2.7)", () => {
  const playAs = (cardId: string, serverId?: "hq" | "rd" | "archives") =>
    ({
      type: "play_event",
      cardId,
      ...(serverId ? { serverId } : {}),
    }) as Action;
  const list: Action[] = [
    { type: "basic_gain_credit" },
    { type: "basic_run", serverId: "hq" },
    playAs("sure-gamble-1"),
    playAs("dirty-laundry-1", "hq"),
    // Two moves of the wrong kind: Corroder is a program, Easy Mark an event.
    playAs("corroder-1"),
    {
      type: "basic_install",
      cardId: "easy-mark-1",
      destination: { kind: "installed" },
    },
  ];

  it("the Runner's moves the list leaves out are reported as accepted but not listed", () => {
    const s = runnerAction();
    const found = legalityDisagreements(s, list);
    const missing: Action[] = [
      { type: "basic_draw" },
      { type: "basic_run", serverId: "rd" },
      { type: "basic_run", serverId: "archives" },
      // Dirty Laundry: "Run any server."
      playAs("dirty-laundry-1", "rd"),
      playAs("dirty-laundry-1", "archives"),
      {
        type: "basic_install",
        cardId: "corroder-1",
        destination: { kind: "installed" },
      },
      playAs("easy-mark-1"),
    ];
    for (const move of missing) {
      expect(
        reported(found, "ACCEPTED_UNLISTED", move),
        JSON.stringify(move),
      ).toHaveLength(1);
    }
  });

  it("the listed moves apply takes are not reported, Sure Gamble with or without a server", () => {
    const s = runnerAction();
    const found = legalityDisagreements(s, list);
    const about = (d: Disagreement) => {
      const a = d.action;
      if (a.type === "basic_gain_credit") return true;
      if (a.type === "basic_run") return a.serverId === "hq";
      if (a.type !== "play_event") return false;
      if (a.cardId === "sure-gamble-1") return true;
      return a.cardId === "dirty-laundry-1" && a.serverId === "hq";
    };
    expect(found.filter(about)).toEqual([]);
  });

  it("the two moves of the wrong kind are reported as listed but refused", () => {
    const s = runnerAction();
    const found = legalityDisagreements(s, list);
    for (const move of list.slice(4)) {
      expect(
        reported(found, "LISTED_REFUSED", move),
        JSON.stringify(move),
      ).toHaveLength(1);
    }
    // Control: the real list offers neither.
    for (const move of list.slice(4)) {
      expect(legalActions(s)).not.toContainEqual(move);
    }
  });
});

describe("a partial list on the Corp's turn (CR 5.6.2b, 5.2.6)", () => {
  it("a list holding Hedge Fund only as an event: playing it as an operation is reported as accepted but not listed", () => {
    const s = newGame({ hq: ["hedge-fund"] });
    expect(s.corp.credits).toBeGreaterThanOrEqual(5);
    const asEvent = { type: "play_event", cardId: "hedge-fund-1" } as Action;
    const found = legalityDisagreements(s, [asEvent]);
    expect(
      reported(found, "ACCEPTED_UNLISTED", {
        type: "play_operation",
        cardId: "hedge-fund-1",
      }),
    ).toHaveLength(1);
    expect(reported(found, "LISTED_REFUSED", asEvent)).toHaveLength(1);
  });
});
