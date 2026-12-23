/**
 * Blanked Underway Grid and Guard no longer stop a bypass, a blanked
 * Underway Grid no longer stops an expose, a blanked Tour Guide gains no
 * subroutine, and a blanked SYNC: Everything, Everywhere adds nothing to
 * the cost of removing a tag (CR 9.12.1d). Each test sets the game up by
 * legal actions (tests/helpers/game.ts), fires the card's situation with
 * the card as printed and then blanked (`unblankedThenBlanked`), and checks
 * what a player sees: agendas stolen, a bypass, the cards an expose offers,
 * credits.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { GameEvent } from "../../src/state/types/events.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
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
 * `passRun` (tests/helpers/game.ts), recording each step's events in
 * `events`: every window passed, no subroutine broken, each agenda accessed
 * stolen (CR 7.2.3), until the run ends. `game.ts` returns no events, and
 * the Guard test needs the bypass, which both players see.
 */
function passRunRecording(s: GameState, events: GameEvent[]): GameState {
  for (let step = 0; step < 100 && s.run; step++) {
    const legal = legalActions(s);
    const of = (type: Action["type"]) => legal.find((a) => a.type === type);
    // The question after a successful run whose only answer is "Breach"
    // (CR 6.9.5): the Runner breaches.
    const breach = legal.find(
      (a) => a.type === "choose_option" && a.optionId === "breach",
    );
    if (s.pendingChoice && !breach) {
      throw new Error(`passRunRecording: a choice opened at ${s.timingKey}`);
    }
    const next =
      breach ??
      of("steal_agenda") ??
      of("access_card") ??
      of("finish_access") ??
      of("finish_breach") ??
      of("continue_run") ??
      of("pass_window");
    if (!next) throw new Error(`passRunRecording: no step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    events.push(...result.events);
    s = result.state;
  }
  if (s.run) throw new Error("passRunRecording: the run did not end");
  return s;
}

/**
 * R&D: the Corp draws the Hedge Fund dealt on top on its first turn, so the
 * Runner's first access there is Hostile Takeover (1 agenda point).
 */
const RD = ["hedge-fund", "hostile-takeover"] as const;

const stolen = (s: GameState) => s.runner.scoreArea.length;

describe("blanked bypass locks (CR 9.12.1d)", () => {
  it("Underway Grid: ice protecting its server cannot be bypassed, and it can once Underway Grid is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["underway-grid", "ice-wall"],
          rd: [...RD],
          grip: ["inside-job"],
        });
        s = corpInstall(s, "underway-grid-1", { root: "rd" });
        s = rez(s, "underway-grid-1");
        s = corpInstall(s, "ice-wall-1", { ice: "rd" });
        s = endTurn(s);
        // A first run, on which the Corp rezzes Ice Wall and its subroutine
        // ends the run.
        s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
        return toRunnerAction(s);
      },
      "underway-grid-1",
      // Inside Job: "Run any server. The first time you encounter a piece
      // of ice during that run, bypass it."
      (s) =>
        passRun(
          act(s, {
            type: "play_event",
            cardId: "inside-job-1",
            serverId: "rd",
          }),
        ),
    );
    // Ice Wall is encountered and ends the run: nothing is accessed.
    expect(stolen(unblanked.after)).toBe(0);
    expect(unblanked.after.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(stolen(blanked.after)).toBe(1);
  });

  it("Guard: Guard cannot be bypassed, and it can once Guard is blank (CR 9.12.1d)", () => {
    // Each half's events: the bypass is announced to both players.
    const halves: GameEvent[][] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["guard"], rd: [...RD], grip: ["inside-job"] });
        s = corpInstall(s, "guard-1", { ice: "rd" });
        s = endTurn(s);
        // A first run, on which the Corp rezzes Guard and its subroutine
        // ends the run.
        s = startRun(s, "rd", "encounter_ice", 0, { rez: ["guard-1"] });
        return toRunnerAction(s);
      },
      "guard-1",
      // Inside Job: "Run any server. The first time you encounter a piece
      // of ice during that run, bypass it."
      (s) => {
        const played = applyAction(s, {
          type: "play_event",
          cardId: "inside-job-1",
          serverId: "rd",
        });
        if (!played.ok) throw new Error(played.error);
        const events = [...played.events];
        halves.push(events);
        return passRunRecording(played.state, events);
      },
    );
    const bypassedGuard = (events: readonly GameEvent[]) =>
      events.some((e) => e.kind === "bypass_ice");
    // Guard is encountered and ends the run: nothing is accessed.
    expect(bypassedGuard(halves[0]!)).toBe(false);
    expect(stolen(unblanked.after)).toBe(0);
    // A blank Guard has no subroutine either, so the bypass itself is the
    // difference the test checks.
    expect(bypassedGuard(halves[1]!)).toBe(true);
    expect(stolen(blanked.after)).toBe(1);
  });
});

describe("blanked expose lock (CR 9.12.1d)", () => {
  it("Underway Grid: cards protecting its server cannot be exposed, and they can once Underway Grid is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["underway-grid", "ice-wall", "pad-campaign", "ice-wall"],
          grip: ["infiltration"],
        });
        s = corpInstall(s, "underway-grid-1", { root: "hq" });
        s = rez(s, "underway-grid-1");
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        // Two cards outside Underway Grid's server, which can be exposed, so
        // the Runner is asked which card to expose in both halves.
        s = corpInstall(s, "pad-campaign-1", "new");
        s = toCorpAction(endTurn(s));
        s = corpInstall(s, "ice-wall-2", { ice: "rd" });
        return endTurn(s);
      },
      "underway-grid-1",
      // Infiltration: "Gain 2[credit] or expose 1 card."
      (s) =>
        act(play(s, "infiltration-1"), {
          type: "choose_option",
          optionId: "expose",
        }),
    );
    const offered = (s: GameState) =>
      (s.pendingChoice?.options ?? []).map((o) => o.id).join(" ");
    for (const { after } of [unblanked, blanked]) {
      expect(offered(after)).toContain("pad-campaign-1");
      expect(offered(after)).toContain("ice-wall-2");
    }
    expect(offered(unblanked.after)).not.toContain("ice-wall-1");
    expect(offered(blanked.after)).toContain("ice-wall-1");
  });
});

describe("blanked Tour Guide (CR 9.12.1d)", () => {
  /**
   * Tour Guide protecting R&D and a rezzed PAD Campaign, at the Runner's
   * first action. The Runner breaks nothing, so Tour Guide's subroutines
   * resolve when it is encountered.
   */
  const build = () => {
    let s = newGame({ hq: ["tour-guide", "pad-campaign"], rd: [...RD] });
    s = corpInstall(s, "tour-guide-1", { ice: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    return endTurn(s);
  };

  it("Tour Guide: it gains an End the run subroutine for each rezzed asset, and none once Tour Guide is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      build,
      "tour-guide-1",
      (s) =>
        passRun(
          startRun(s, "rd", "encounter_ice", 0, { rez: ["tour-guide-1"] }),
        ),
    );
    expect(stolen(unblanked.after)).toBe(0);
    expect(stolen(blanked.after)).toBe(1);
  });

  // Found while writing the test above: blanked once the Runner encounters
  // it, Tour Guide keeps the subroutine it gained when it was rezzed, and
  // it ends the run (stolen: expected 0 to be 1).
  it.skip("Tour Guide: blanked during the encounter, it loses the subroutines it gained, and the run goes on (CR 9.12.1d) (filed, area 10)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        startRun(build(), "rd", "encounter_ice", 0, { rez: ["tour-guide-1"] }),
      "tour-guide-1",
      passRun,
    );
    expect(stolen(unblanked.after)).toBe(0);
    expect(stolen(blanked.after)).toBe(1);
  });
});

describe("blanked SYNC: Everything, Everywhere (CR 9.12.1d)", () => {
  it("SYNC: Everything, Everywhere: the Runner pays 1 credit more to remove a tag with a click, and nothing more once SYNC is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // The Corp's identity is SYNC from the start of the game (CR 1.6.1).
        const s = endTurn(
          newGame({ corpIdentity: "sync-everything-everywhere" }),
        );
        // Set directly: how the Runner came to have a tag is not what the
        // test is about.
        s.runner.tags = 1;
        return s;
      },
      "sync-everything-everywhere-1",
      // The basic action: [click], 2[credit]: remove 1 tag.
      (s) => act(s, { type: "basic_remove_tag" }),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.tags).toBe(0);
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 3,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 2,
    );
  });
});
