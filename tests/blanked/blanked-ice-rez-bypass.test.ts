/**
 * Blanked Lethe gives no tag when the Runner bypasses it (CR 9.12.1d). The
 * test sets the game up by legal actions (tests/helpers/game.ts), fires the
 * real bypass with Lethe as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: the Runner's
 * tags.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * Pass every window with `act`, the run going on and the Runner accessing
 * what the breach offers, until `stop` holds or a choice opens. When
 * `rez` is named, the Corp rezzes it as soon as it may.
 */
function passUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  rez?: string,
): GameState {
  for (let step = 0; step < 100; step++) {
    if (stop(s) || s.pendingChoice) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === rez) ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach");
    if (!next) throw new Error(`passUntil: stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("passUntil: the stop was not reached");
}

describe("blanked ice bypass trigger (CR 9.12.1d)", () => {
  it("Lethe: the Runner bypassing Lethe takes 1 tag, and nothing once Lethe is blank (CR 6.5.8a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["lethe"], grip: ["inside-job"] });
        s = corpInstall(s, "lethe-1", { ice: "hq" });
        s = endTurn(s);
        // The Corp's credits are set: how it got 9 to rez Lethe is not
        // what this test is about.
        s.corp.credits = 9;
        // Inside Job: "Run any server. The first time you encounter a
        // piece of ice during that run, bypass it."
        s = act(s, {
          type: "play_event",
          cardId: "inside-job-1",
          serverId: "hq",
        });
        // The Corp rezzes Lethe as the Runner approaches it.
        return passUntil(
          s,
          (t) => t.cards["lethe-1"]!.rezzed === true,
          "lethe-1",
        );
      },
      "lethe-1",
      passRun,
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["lethe-1"]!.rezzed).toBe(true);
    }
    expect(unblanked.after.runner.tags).toBe(unblanked.before.runner.tags + 1);
    expect(blanked.after.runner.tags).toBe(blanked.before.runner.tags);
  });
});
