/**
 * What `getPublicView` (`src/api/library.ts`) sends each seat while a
 * sabotage or an interrupt window is open. Mutation testing found these
 * fields unchecked once it read the whole file (slice 15a of the CR audit).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEATS = ["corp", "runner", "spectator"] as const;

describe("a sabotage while the Corp is picking cards from HQ (CR 10.12.2)", () => {
  /** Chastushka's run on HQ succeeds: sabotage 4, the Corp to pick. */
  function sabotage(): GameState {
    let s = endTurn(
      newGame({
        corpIdentity: "nbn-making-news",
        hq: ["hostile-takeover", "pad-campaign", "hedge-fund"],
        rd: Array<string>(8).fill("hedge-fund"),
        grip: ["chastushka"],
      }),
    );
    s = act(toRunnerAction(s), {
      type: "play_event",
      cardId: "chastushka-1",
      serverId: "hq",
    });
    s = walk(s, (x) => !!x.pendingSabotage);
    expect(s.pendingSabotage?.amount).toBe(4);
    return s;
  }

  it("the Corp sees the cards it has picked so far; the Runner and a spectator are told only the amount, not even that a card was picked (CR 10.2.2a, 10.12.2)", () => {
    const before = sabotage();
    const after = act(before, {
      type: "choose_option",
      optionId: "sabotage-hq:hostile-takeover-1",
    });
    expect(after.pendingSabotage?.picked).toEqual(["hostile-takeover-1"]);

    expect(engineIdView(after, "corp").pendingSabotage).toEqual({
      sourceId: "chastushka-1",
      amount: 4,
      picked: ["hostile-takeover-1"],
    });
    for (const seat of ["runner", "spectator"] as const) {
      const shown = engineIdView(after, seat).pendingSabotage;
      expect(shown).toEqual({ sourceId: "chastushka-1", amount: 4 });
      expect(shown).not.toHaveProperty("picked");
      expect(shown).toEqual(engineIdView(before, seat).pendingSabotage);
    }
  });
});

describe("an interrupt window on a card about to be trashed (CR 9.2.9)", () => {
  it("every seat sees that the trash is expected, and that it no longer is once it was prevented (CR 9.9.4c, 10.2.3a)", () => {
    let s = toRunnerAction(
      endTurn(newGame({ grip: ["harbinger", "sacrificial-construct"] })),
    );
    s = runnerInstall(s, "harbinger-1");
    s = runnerInstall(s, "sacrificial-construct-1");
    trashCard(s, "harbinger-1", { by: null });
    for (const seat of SEATS) {
      expect(engineIdView(s, seat).pendingTrashPrevent).toEqual({
        cardId: "harbinger-1",
        pendingInterruptIds: ["harbinger-1"],
        trashExpected: true,
      });
    }

    s = act(s, {
      type: "use_paid_ability",
      cardId: "sacrificial-construct-1",
      abilityId: "sacrificial-prevent-trash",
    });
    for (const seat of SEATS) {
      expect(engineIdView(s, seat).pendingTrashPrevent).toEqual({
        cardId: "harbinger-1",
        pendingInterruptIds: ["harbinger-1"],
        trashExpected: false,
      });
    }
  });
});

describe("a game in which nothing has been revealed (CR 1.21.3)", () => {
  it.each(SEATS)("the %s's view lists no reveals", (seat) => {
    const s = newGame({ corpIdentity: "nbn-making-news" });
    expect(engineIdView(s, seat).reveals).toEqual([]);
  });
});
