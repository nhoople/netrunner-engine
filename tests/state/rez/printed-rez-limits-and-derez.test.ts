/**
 * Corp cards whose printed text limits when a card is rezzed, how many are
 * derezzed, or what a derez pays (TL-backfill-6), written from the CR and
 * the printed text alone.
 *
 * - Daily Quest: "Rez only during your action phase." Card text wins over
 *   the paid ability windows of the draw phase (CR 5.6.1b), the discard
 *   phase (CR 5.6.3b) and the Runner's turn, where the Corp may otherwise
 *   rez non-ice cards (CR 1.2.1, 5.6.2a).
 * - Lightning Laboratory: "... rez up to 2 pieces of ice protecting the
 *   attacked server, ignoring all costs. When this turn ends, derez 2
 *   pieces of ice protecting that server." "Derez 2" is not "up to 2": the
 *   Corp chooses 2 rezzed ice, or as many as there are (CR 1.15.2b,
 *   1.15.2e), with no option to stop early (CR 8.1.3).
 * - realloc(): "Choose 2 rezzed pieces of ice. For each chosen piece of ice,
 *   gain credits equal to its printed rez cost, then derez it." The printed
 *   rez cost, not the cost after Xanadu ("The rez cost of each piece of ice
 *   is increased by 1[credit]."; CR 1.16.2a).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** No score or turn trigger of its own. */
const CORP_ID = "nbn-making-news";
const HQ = "hq" as ServerId;
const RD = "rd" as ServerId;

describe("Daily Quest: rez only during the Corp's action phase (CR 1.2.1, 5.6.2a)", () => {
  type Phase = "corp-draw" | "corp-action" | "corp-discard" | "runner-turn";

  /**
   * The phase a priority window is in, from the timing step the Corp's
   * view names (the CR timing appendix: 11.2_1 the Corp's draw phase,
   * 11.2_2 its action phase, 11.2_3 its discard phase, 11.3 the Runner's
   * turn).
   */
  function phaseOf(s: GameState): Phase | null {
    const { structure, stepNumber } = getPublicView(s, "corp").timing;
    if (structure === "runner_turn") return "runner-turn";
    if (structure !== "corp_turn") return null;
    if (stepNumber.startsWith("11.2_1")) return "corp-draw";
    if (stepNumber.startsWith("11.2_2")) return "corp-action";
    if (stepNumber.startsWith("11.2_3")) return "corp-discard";
    return null;
  }

  /**
   * From the Corp's turn 1, with Daily Quest and Melange Mining Corp.
   * installed unrezzed, play on passively to the Corp's turn 3 and record,
   * for each phase, whether a rez of each card was ever listed.
   */
  function rezWindowsByPhase(): Record<string, Set<Phase>> {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["daily-quest", "melange-mining-corp"],
    });
    s = corpInstall(s, "daily-quest-1", "new");
    s = corpInstall(s, "melange-mining-corp-1", "new");
    const listed: Record<string, Set<Phase>> = {
      "daily-quest-1": new Set(),
      "melange-mining-corp-1": new Set(),
    };
    for (let step = 0; step < 300 && s.turnNumber < 3; step++) {
      if (s.pendingChoice) throw new Error(`a choice opened at ${s.timingKey}`);
      const legal = legalActions(s);
      const phase = phaseOf(s);
      for (const a of legal) {
        if (a.type === "rez_asset" && phase && listed[a.cardId]) {
          listed[a.cardId]!.add(phase);
        }
      }
      const next =
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`no passive step at ${s.timingKey}`);
      const result = applyAction(s, next);
      if (!result.ok) throw new Error(result.error);
      s = result.state;
    }
    return listed;
  }

  it("Daily Quest cannot be rezzed in the Corp's draw or discard phase or on the Runner's turn (CR 1.2.1)", () => {
    const listed = rezWindowsByPhase();
    expect([...listed["daily-quest-1"]!]).not.toContain("corp-draw");
    expect([...listed["daily-quest-1"]!]).not.toContain("corp-discard");
    expect([...listed["daily-quest-1"]!]).not.toContain("runner-turn");
  });

  it("Daily Quest can be rezzed in the Corp's action phase (CR 5.6.2a)", () => {
    expect([...rezWindowsByPhase()["daily-quest-1"]!]).toContain("corp-action");
  });

  it("control: Melange Mining Corp. can be rezzed in every phase walked (CR 5.6.1b, 5.6.2a, 5.6.3b)", () => {
    expect(
      anyOrder([...rezWindowsByPhase()["melange-mining-corp-1"]!]),
    ).toEqual(
      anyOrder(["corp-draw", "corp-action", "corp-discard", "runner-turn"]),
    );
  });
});

describe("Lightning Laboratory derezzes exactly 2 ice, or every rezzed one if fewer (CR 1.15.2e, 8.1.3)", () => {
  const ICE = ["ice-wall-1", "ice-wall-2", "ice-wall-3"] as const;

  /**
   * Lightning Laboratory scored (1 agenda counter) and three Ice Walls
   * protecting HQ, unrezzed, at the Runner's turn 3 action.
   */
  function scoredWithThreeIce(): GameState {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["lightning-laboratory", "ice-wall", "ice-wall", "ice-wall"],
    });
    // Credits to advance and to rez on approach; not under test.
    s.corp.credits = 20;
    s = installAndScore(s, "lightning-laboratory-1");
    s = corpInstall(s, "ice-wall-1", { ice: HQ });
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = corpInstall(s, "ice-wall-2", { ice: HQ });
    s = corpInstall(s, "ice-wall-3", { ice: HQ });
    return toRunnerAction(endTurn(s));
  }

  function rezzedIce(s: GameState): string[] {
    const hq = engineIdView(s, "corp").servers.find((sv) => sv.id === HQ);
    return (hq?.ice ?? []).filter((i) => i.rezzed).map((i) => i.id);
  }

  function optionFor(s: GameState, cardId: string): string {
    const id = (s.pendingChoice?.options ?? [])
      .map((o) => o.id)
      .find((o) => o.includes(cardId));
    if (!id) throw new Error(`no option names ${cardId}`);
    return id;
  }

  function noStopOption(s: GameState): string[] {
    return (s.pendingChoice?.options ?? [])
      .filter((o) => /^(done|decline|none|skip|cancel|stop)\b/i.test(o.label))
      .map((o) => o.label);
  }

  /**
   * Start a run on HQ, take Lightning Laboratory's offer and rez `viaLab`
   * with it (then Done if fewer than 2), and play the Runner's turn out
   * passively, the Corp rezzing `onApproach` when the Runner approaches it.
   * `onChoice` makes each choice that opens after the run begins and
   * returns the option taken. Stops at the Corp's next action.
   */
  function runAndEndTurn(
    s: GameState,
    viaLab: readonly string[],
    onApproach: readonly string[],
    onChoice: (s: GameState) => string,
  ): GameState {
    s = act(s, { type: "basic_run", serverId: HQ });
    const spend = (s.pendingChoice?.options ?? []).find(
      (o) => !/^decline\b/i.test(o.label),
    );
    if (!spend) throw new Error("Lightning Laboratory's offer did not open");
    s = act(s, { type: "choose_option", optionId: spend.id });
    for (const id of viaLab) {
      s = act(s, { type: "choose_option", optionId: optionFor(s, id) });
    }
    if (viaLab.length < 2 && s.pendingChoice) {
      const done = s.pendingChoice.options.find((o) =>
        /^done\b/i.test(o.label),
      );
      if (!done) throw new Error("no Done after rezzing fewer than 2");
      s = act(s, { type: "choose_option", optionId: done.id });
    }
    for (let step = 0; step < 300; step++) {
      if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") {
        return s;
      }
      if (s.pendingChoice) {
        const result = applyAction(s, {
          type: "choose_option",
          optionId: onChoice(s),
        });
        if (!result.ok) throw new Error(result.error);
        s = result.state;
        continue;
      }
      const legal = legalActions(s);
      const next =
        legal.find(
          (a) => a.type === "rez_ice" && onApproach.includes(a.cardId),
        ) ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`no passive step at ${s.timingKey}`);
      const result = applyAction(s, next);
      if (!result.ok) throw new Error(result.error);
      s = result.state;
    }
    throw new Error("the Corp's next action was not reached");
  }

  it("with 3 rezzed ice at the end of the turn, the Corp chooses 2 among all 3, with no option to stop (CR 1.15.2e)", () => {
    const choices: Array<{ ids: string[]; stops: string[] }> = [];
    const picks = ["ice-wall-3", "ice-wall-1"];
    runAndEndTurn(
      scoredWithThreeIce(),
      ["ice-wall-1", "ice-wall-2"],
      ["ice-wall-3"],
      (s) => {
        choices.push({
          ids: (s.pendingChoice?.options ?? []).map((o) => o.id),
          stops: noStopOption(s),
        });
        return optionFor(s, picks[choices.length - 1] ?? "none");
      },
    );
    expect(choices).toHaveLength(2);
    expect(
      anyOrder(
        choices[0]!.ids.map((id) => ICE.find((ice) => id.includes(ice))!),
      ),
    ).toEqual(anyOrder([...ICE]));
    expect(choices[0]!.stops).toEqual([]);
    expect(choices[1]!.stops).toEqual([]);
  });

  it("with 3 rezzed ice at the end of the turn, exactly the 2 chosen are derezzed (CR 8.1.3)", () => {
    const picks = ["ice-wall-3", "ice-wall-1"];
    let n = 0;
    let s = scoredWithThreeIce();
    s = runAndEndTurn(s, ["ice-wall-1", "ice-wall-2"], ["ice-wall-3"], (x) =>
      optionFor(x, picks[n++] ?? "none"),
    );
    expect(rezzedIce(s)).toEqual(["ice-wall-2"]);
  });

  it("with 1 rezzed ice at the end of the turn, that one is derezzed, with no option to stop (CR 1.15.2e)", () => {
    const stops: string[] = [];
    let s = scoredWithThreeIce();
    s = runAndEndTurn(s, ["ice-wall-1"], [], (x) => {
      stops.push(...noStopOption(x));
      return optionFor(x, "ice-wall-1");
    });
    expect(stops).toEqual([]);
    expect(rezzedIce(s)).toEqual([]);
  });
});

describe("realloc() gains each chosen ice's printed rez cost (CR 1.16.2a)", () => {
  /**
   * Ice Wall (printed rez cost 1) on HQ and Enigma (3) on R&D, rezzed on
   * the Runner's turn 1 with Xanadu installed, at the Corp's turn 2.
   */
  function bothRezzedUnderXanadu(): {
    s: GameState;
    paidForIceWall: number;
    paidForEnigma: number;
  } {
    let s = newGame({
      corpIdentity: CORP_ID,
      hq: ["ice-wall", "enigma", "realloc"],
      grip: ["xanadu"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: HQ });
    s = corpInstall(s, "enigma-1", { ice: RD });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "xanadu-1");
    // Credits to rez the ice; how the Corp got them is not under test.
    s.corp.credits = 10;
    let before = s.corp.credits;
    s = startRun(s, HQ, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const paidForIceWall = before - s.corp.credits;
    s = passRun(s);
    before = s.corp.credits;
    s = startRun(s, RD, "encounter_ice", 0, { rez: ["enigma-1"] });
    const paidForEnigma = before - s.corp.credits;
    s = passRun(s);
    s = toCorpAction(endTurn(s));
    return { s, paidForIceWall, paidForEnigma };
  }

  it("control: Xanadu raised the rez costs the Corp paid to 2 and 4 (CR 1.16.2a)", () => {
    const { paidForIceWall, paidForEnigma } = bothRezzedUnderXanadu();
    expect(paidForIceWall).toBe(2);
    expect(paidForEnigma).toBe(4);
  });

  it("realloc() on Ice Wall and Enigma gains 1 + 3 credits and derezzes both (CR 1.16.2a)", () => {
    let { s } = bothRezzedUnderXanadu();
    const before = snapshot(s);
    s = play(s, "realloc-1");
    for (const id of ["ice-wall-1", "enigma-1"]) {
      const option = (s.pendingChoice?.options ?? []).find((o) =>
        o.id.includes(id),
      );
      expect(option).toBeDefined();
      s = act(s, { type: "choose_option", optionId: option!.id });
    }
    expect(s.pendingChoice).toBeNull();
    // Play cost 0; the additional cost is a click, not credits.
    expectStateDelta(before, s, { "corp.credits": 4 });
    const view = engineIdView(s, "corp");
    const ice = view.servers.flatMap((sv) => sv.ice);
    expect(ice.filter((i) => i.rezzed).map((i) => i.id)).toEqual([]);
  });
});
