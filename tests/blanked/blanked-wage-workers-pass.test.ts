/**
 * Blanked Wage Workers, False Echo and The Twins no longer trigger: no click
 * for a third action of a kind, no trash of False Echo as the Runner passes
 * unrezzed ice, no second encounter with ice the Runner passes (CR 9.12.1d).
 * Each test sets the game up by legal actions (tests/helpers/game.ts), fires
 * the real event with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: credits, the
 * choices offered, where the cards are, whether the Runner encounters the
 * ice again.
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
  rez,
  runnerInstall,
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

/**
 * Pass every window with `act` until a choice opens or `stop` holds: for a
 * stop inside the run, where `passRun` would go on to the run's end.
 */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 100; step++) {
    if (stop(s) || s.pendingChoice) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) throw new Error(`passUntil: stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("passUntil: the stop was not reached");
}

/** The ids of the open choice's options. */
const options = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** Whether the Runner may break a subroutine with Corroder now. */
const mayBreakIceWall = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
  );

describe("blanked Wage Workers (CR 9.12.1d)", () => {
  it("Wage Workers: finishing the same action the third time in a turn gains [click], and nothing once Wage Workers is blank (CR 1.11.3)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["wage-workers"] });
        s = corpInstall(s, "wage-workers-1", "new");
        s = rez(s, "wage-workers-1");
        return toCorpAction(endTurn(s));
      },
      "wage-workers-1",
      // The Corp takes the basic action to gain 1[credit] three times; any
      // click left takes a credit too as the turn ends.
      (s) => {
        for (let n = 0; n < 3; n++) s = act(s, { type: "basic_gain_credit" });
        return toRunnerAction(s);
      },
    );
    // Three clicks, and the fourth Wage Workers gives.
    expect(unblanked.after.corp.credits).toBe(
      unblanked.before.corp.credits + 4,
    );
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits + 3);
  });
});

describe("blanked pass-ice triggers (CR 9.12.1d)", () => {
  it("False Echo: passing unrezzed ice lets the Runner trash False Echo to make the Corp rez the ice or add it to HQ, and nothing once False Echo is blank (CR 6.9.4a)", () => {
    const offered: string[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ice-wall"], grip: ["false-echo"] });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "false-echo-1");
        // The Corp does not rez Ice Wall as the Runner approaches it.
        return startRun(s, "hq", "approach_ice", 0);
      },
      "false-echo-1",
      (s) => {
        s = passRun(s);
        offered.push(options(s));
        if (s.pendingChoice) {
          s = act(s, { type: "choose_option", optionId: "trash" });
          // The Corp adds Ice Wall to HQ.
          s = act(s, { type: "choose_option", optionId: "hq" });
        }
        return s;
      },
    );
    expect(offered[0]).toEqual(["trash", "decline"]);
    expect(unblanked.after.runner.discardPile).toContain("false-echo-1");
    expect(unblanked.after.corp.hand).toContain("ice-wall-1");
    expect(unblanked.after.servers.hq.ice).not.toContain("ice-wall-1");
    expect(offered[1]).toEqual([]);
    expect(blanked.after.runner.installed).toContain("false-echo-1");
    expect(blanked.after.servers.hq.ice).toEqual(["ice-wall-1"]);
  });

  it("The Twins: when the Runner passes rezzed ice protecting its server the Corp may trash a copy from HQ to make the Runner encounter it again, and not once The Twins is blank (CR 6.9.4a)", () => {
    const offered: string[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["the-twins", "ice-wall", "ice-wall"],
          grip: ["corroder"],
        });
        s = corpInstall(s, "the-twins-1", { root: "hq" });
        s = rez(s, "the-twins-1");
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = endTurn(s);
        s = runnerInstall(s, "corroder-1");
        s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
        // Corroder breaks Ice Wall's one subroutine for 1[credit].
        return act(s, {
          type: "break_subroutine",
          breakerId: "corroder-1",
          subIndex: 0,
        });
      },
      "the-twins-1",
      (s) => {
        s = passRun(s);
        offered.push(options(s));
        if (s.pendingChoice) {
          s = act(s, { type: "choose_option", optionId: "accept" });
          s = act(s, { type: "choose_option", optionId: "twins:ice-wall-2" });
          s = passUntil(
            s,
            (t) => t.run === null || t.run.phase === "encounter_ice",
          );
        }
        return s;
      },
    );
    expect(offered[0]).toEqual(["accept", "decline"]);
    expect(unblanked.after.corp.discardPile).toContain("ice-wall-2");
    expect(unblanked.after.corp.hand).not.toContain("ice-wall-2");
    // The Runner encounters Ice Wall again, and may break its subroutine.
    expect(unblanked.after.run?.phase).toBe("encounter_ice");
    expect(unblanked.after.run?.position).toBe(0);
    expect(mayBreakIceWall(unblanked.after)).toBe(true);
    expect(offered[1]).toEqual([]);
    expect(blanked.after.corp.hand).toContain("ice-wall-2");
    expect(blanked.after.run?.phase).not.toBe("encounter_ice");
    expect(mayBreakIceWall(blanked.after)).toBe(false);
  });
});
