/**
 * TL-rulings batch f: run items seen in TL-backfill-6 (engine #1229, #1230)
 * and not tested. Expected values come from the CR (v26.03) and the printed
 * card text only.
 *
 * Ice order: a server's ice list starts with the outermost piece, the one
 * installed last.
 */
import { describe, expect, it } from "vitest";
import {
  corpInstall,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

describe("Boomerang prints no bypass (CR 6.5.8a)", () => {
  /** Ichi 2.0 on HQ, Boomerang installed choosing it; encountering it. */
  function encounterIchiWithBoomerang(): GameState {
    let s = newGame({ hq: ["ichi-2-0"], grip: ["boomerang"] });
    s.corp.credits = 20; // pool for the rez; how it got there is not under test
    s = corpInstall(s, "ichi-2-0-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install
    s = runnerInstall(s, "boomerang-1");
    // "When you install this hardware, choose 1 installed piece of ice."
    s = take(s, {
      type: "choose_option",
      optionId: choiceIds(s).find((id) => id.includes("ichi-2-0-1"))!,
    });
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["ichi-2-0-1"] });
  }

  it("control: without Boomerang, encountering Ichi 2.0 opens no bypass choice; the Runner may break or pass", () => {
    let s = newGame({ hq: ["ichi-2-0"] });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "ichi-2-0-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ichi-2-0-1"] });
    for (let i = 0; i < 4 && !s.pendingChoice; i++) {
      if (listed(s, (a) => a.type === "break_bioroid_subroutine")) break;
      s = take(s, { type: "pass_window" });
    }
    expect(choiceIds(s)).toEqual([]);
    expect(listed(s, (a) => a.type === "break_bioroid_subroutine")).toBe(true);
  });

  it("control: during an encounter with its chosen ice, Boomerang's [trash]: break ability is offered (CR 9.5.6a)", () => {
    let s = encounterIchiWithBoomerang();
    if (choiceIds(s).includes("decline")) {
      s = take(s, { type: "choose_option", optionId: "decline" });
    }
    expect(
      listed(
        s,
        (a) => a.type === "use_paid_ability" && a.cardId === "boomerang-1",
      ),
    ).toBe(true);
  });

  // TL-rulings finding: with Boomerang installed on Ichi 2.0, the encounter opens a choice "Bypass Ichi 2.0 for 3¢" that no card in play prints; a bypass needs an effect that allows it, CR 6.5.8a (filed, area 11)
  it.skip("Boomerang gives no option to bypass its chosen ice: no card in play allows a bypass (CR 6.5.8a; filed, area 11)", () => {
    let s = encounterIchiWithBoomerang();
    for (let i = 0; i < 4 && !s.pendingChoice; i++) {
      if (!listed(s, (a) => a.type === "pass_window")) break;
      s = take(s, { type: "pass_window" });
    }
    const bypassOffered =
      choiceIds(s).some((id) => id.includes("bypass")) ||
      listed(s, (a) => JSON.stringify(a).includes("bypass"));
    expect(bypassOffered).toBe(false);
  });
});

describe("Off the Grid: the Runner cannot initiate a run on its server (CR 1.2.2)", () => {
  function withOffTheGrid(rezzed: boolean) {
    let s = newGame({ hq: ["off-the-grid"] });
    s.corp.credits = 10; // pool for the rez; how it got there is not under test
    s = corpInstall(s, "off-the-grid-1", "new");
    const server = serverOf(s, "off-the-grid-1");
    if (rezzed) s = rez(s, "off-the-grid-1");
    return { s: toRunnerAction(s), server };
  }

  it("with Off the Grid rezzed, a run on its server is not a legal action and is refused", () => {
    const { s, server } = withOffTheGrid(true);
    expect(
      listed(s, (a) => a.type === "basic_run" && a.serverId === server),
    ).toBe(false);
    expect(applyAction(s, { type: "basic_run", serverId: server }).ok).toBe(
      false,
    );
  });

  it("control: with Off the Grid unrezzed (inactive, CR 9.1.7), a run on that server is legal", () => {
    const { s, server } = withOffTheGrid(false);
    expect(
      listed(s, (a) => a.type === "basic_run" && a.serverId === server),
    ).toBe(true);
  });
});

describe("Konjin's forced encounter keeps the run's timing point and position (CR 6.1.3c, 6.5.9a)", () => {
  /** Mirāju rezzed on R&D, Konjin rezzed on HQ; encountering Konjin. */
  function encounterKonjin(): GameState {
    let s = newGame({ hq: ["konjin", "miraju"] });
    s.corp.credits = 20; // pool for the rezzes
    s = corpInstall(s, "konjin-1", { ice: "hq" });
    s = corpInstall(s, "miraju-1", { ice: "rd" });
    // A first run on R&D, where the Corp rezzes Mirāju on approach.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["miraju-1"] });
    s = passRun(s);
    while (s.pendingChoice) {
      s = take(s, {
        type: "choose_option",
        optionId:
          choiceIds(s).find((id) => id === "decline") ?? choiceIds(s)[0]!,
      });
      if (s.run) s = passRun(s);
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["konjin-1"] });
    for (let i = 0; i < 4; i++) {
      if (listed(s, (a) => a.type === "psi_runner_bid")) break;
      s = take(s, { type: "pass_window" });
    }
    return s;
  }

  it("control: when the psi bids match, the Runner stays encountering Konjin at HQ position 0", () => {
    let s = encounterKonjin();
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 0 });
    const run = getPublicView(s, "runner").run!;
    expect([run.attackedServerId, run.phase, run.position]).toEqual([
      "hq",
      "encounter_ice",
      0,
    ]);
  });

  // TL-rulings finding: Konjin's forced encounter with Mirāju moves the run to the Approach Ice Phase (phase approach_ice, a rez-on-approach window) before the encounter; a forced encounter resolves an Encounter Ice Phase only and keeps the timing point, CR 6.1.3c, 6.5.9a (filed, area 11)
  it.skip("Konjin: the Runner encounters the chosen ice without an Approach Ice Phase, still at HQ position 0, in the state and the Runner's view (CR 6.1.3c, 6.5.9a; filed, area 11)", () => {
    let s = encounterKonjin();
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    s = take(s, { type: "psi_corp_bid", amount: 1 });
    s = take(s, {
      type: "choose_option",
      optionId: choiceIds(s).find((id) => id.includes("miraju-1"))!,
    });
    expect(s.run!.phase).not.toBe("approach_ice");
    const run = getPublicView(s, "runner").run!;
    expect([run.attackedServerId, run.phase, run.position]).toEqual([
      "hq",
      "encounter_ice",
      0,
    ]);
  });
});

describe("Ganked!'s forced encounter is not an approach (CR 6.1.3c, 6.5.9a)", () => {
  // TL-rulings finding: trashing Ganked! on access sends the run to the Approach Ice Phase (phase approach_ice) before the encounter; a forced encounter resolves an Encounter Ice Phase only and keeps the timing point, CR 6.1.3c, 6.5.9a (filed, area 11)
  it.skip("Ganked!: the Runner encounters the chosen ice without an Approach Ice Phase, in the state and the Runner's view (CR 6.1.3c, 6.5.9a; filed, area 11)", () => {
    let s = newGame({ hq: ["ganked", "miraju"] });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "ganked-1", "new");
    const server = serverOf(s, "ganked-1");
    s = corpInstall(s, "miraju-1", { ice: server });
    s = startRun(s, server, "encounter_ice", 0, { rez: ["miraju-1"] });
    s = passRun(s);
    // Mirāju's subroutine: decline the draw.
    s = take(s, { type: "choose_option", optionId: "decline" });
    s = passRun(s);
    expect(choiceIds(s)).toContain("trash-encounter");
    s = take(s, { type: "choose_option", optionId: "trash-encounter" });
    expect(s.run!.phase).not.toBe("approach_ice");
    const run = getPublicView(s, "runner").run!;
    expect(run.phase).not.toBe("approach_ice");
    expect(run.attackedServerId).toBe(server);
  });

  // TL-rulings question: the test-writer reads CR 6.5.9a ("resolve an
  // Encounter Ice Phase") as the run being in its Encounter Ice Phase while
  // the Runner encounters Mirāju; the second reader reads CR 6.2.5d and
  // 6.5.9a as the run staying in its Success Phase, with the encounter
  // nested in it. No ruling settles which phase a seat's view names during a
  // forced encounter from the Success Phase. This test encodes the
  // test-writer's reading. Owner: area 11 (CR 6.5, forced encounters).
  it.skip("question, CR 6.5.9a vs 6.2.5d: during Ganked!'s forced encounter the Runner's view names the Encounter Ice Phase, not the Success Phase (filed, area 11)", () => {
    let s = newGame({ hq: ["ganked", "miraju"] });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "ganked-1", "new");
    const server = serverOf(s, "ganked-1");
    s = corpInstall(s, "miraju-1", { ice: server });
    s = startRun(s, server, "encounter_ice", 0, { rez: ["miraju-1"] });
    s = passRun(s);
    s = take(s, { type: "choose_option", optionId: "decline" });
    s = passRun(s);
    s = take(s, { type: "choose_option", optionId: "trash-encounter" });
    expect(getPublicView(s, "runner").run!.phase).toBe("encounter_ice");
  });
});

describe("Flip Switch's jack out cannot override Whirlpool (CR 1.2.2, 1.2.4)", () => {
  /** Whirlpool rezzed on HQ, Flip Switch installed; encountering Whirlpool. */
  function encounterWhirlpool(): GameState {
    let s = newGame({ hq: ["whirlpool"], grip: ["flip-switch"] });
    s = corpInstall(s, "whirlpool-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "flip-switch-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["whirlpool-1"] });
  }

  const jackOut: Action = {
    type: "use_paid_ability",
    cardId: "flip-switch-1",
    abilityId: "flip-switch-jack-out",
  };

  it("control: before Whirlpool's subroutine resolves, Flip Switch's [trash]: Jack out ends the run", () => {
    let s = encounterWhirlpool();
    s = take(s, jackOut);
    expect(s.run).toBeNull();
    expect(s.runner.discardPile).toContain("flip-switch-1");
  });

  it("after Whirlpool's subroutine, using Flip Switch's jack out does not end the run", () => {
    let s = encounterWhirlpool();
    // Pass the encounter windows: Whirlpool's subroutine resolves.
    for (let i = 0; i < 3 && s.run?.phase === "encounter_ice"; i++) {
      s = take(s, { type: "pass_window" });
    }
    expect(s.run?.phase).toBe("movement");
    // Either the jack out is refused, or it resolves and the run goes on.
    const r = applyAction(s, jackOut);
    if (r.ok) expect(r.state.run).not.toBeNull();
    expect(s.run).not.toBeNull();
  });
});

describe("Tāo Salonga: swapping the encountered ice moves the Runner with it (CR 6.2.7d)", () => {
  /**
   * Kitsune rezzed on Archives; R&D has Ice Wall (outer, unrezzed) and
   * Enigma (inner, unrezzed). The Runner encounters Kitsune, whose
   * subroutine makes them breach HQ and access Hostile Takeover first; they
   * steal it and Tāo swaps Kitsune with `swapWith`. Kitsune is trashed when
   * that breach ends (its text), so the encounter ends (CR 6.2.7c).
   */
  function swapKitsuneWith(swapWith: string): GameState {
    let s = newGame({
      hq: ["kitsune", "ice-wall", "enigma", "hostile-takeover"],
      runnerIdentity: "tao-salonga-telepresence-magician",
    });
    s.corp.credits = 20; // pool for the rez
    s = corpInstall(s, "kitsune-1", { ice: "archives" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    expect(s.servers.rd!.ice).toEqual(["ice-wall-1", "enigma-1"]);
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["kitsune-1"] });
    s = take(s, { type: "pass_window" });
    s = take(s, { type: "pass_window" });
    s = take(s, {
      type: "choose_option",
      optionId: "kitsune:hostile-takeover-1",
    });
    s = take(s, { type: "access_card", cardId: "hq:random-card" });
    s = take(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = take(s, { type: "choose_option", optionId: "tenma:kitsune-1" });
    return take(s, { type: "choose_option", optionId: `tenma:${swapWith}` });
  }

  /** Play the run on passively; the ice the Runner approaches on the way. */
  function approachedOnTheWay(s: GameState): string[] {
    const approached: string[] = [];
    for (let i = 0; i < 60 && s.run; i++) {
      if (s.run.phase === "approach_ice" && s.run.position !== null) {
        const ice = s.servers[s.run.attackedServerId]!.ice[s.run.position]!;
        if (!approached.includes(ice)) approached.push(ice);
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run") ??
        l.find((a) => a.type === "access_card") ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "choose_option");
      if (!next) break;
      s = take(s, next);
    }
    return approached;
  }

  it("swapped with R&D's inner Enigma, the Runner continues on R&D from that inner position and never approaches Ice Wall", () => {
    const s = swapKitsuneWith("enigma-1");
    expect(s.servers.archives!.ice).toEqual(["enigma-1"]);
    expect(s.run!.attackedServerId).toBe("rd");
    expect(getPublicView(s, "runner").run!.attackedServerId).toBe("rd");
    expect(approachedOnTheWay(s)).toEqual([]);
  });

  it("control: swapped with R&D's outer Ice Wall, the Runner continues from the outer position and next approaches Enigma", () => {
    const s = swapKitsuneWith("ice-wall-1");
    expect(s.run!.attackedServerId).toBe("rd");
    expect(approachedOnTheWay(s)).toEqual(["enigma-1"]);
  });
});

describe("Hippo removes itself from the game to trash the ice (card text; CR 8.5.10)", () => {
  /** Ice Wall outside Enigma on HQ; Corroder breaks Ice Wall's only subroutine. */
  function fullyBreakIceWall(): GameState {
    let s = newGame({
      hq: ["ice-wall", "enigma"],
      grip: ["hippo", "corroder"],
    });
    s.corp.credits = 20; // pool for the rezzes
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 20; // pool for the installs and the break
    s = runnerInstall(s, "hippo-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    return take(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
  }

  it("control: fully breaking the outermost ice offers Hippo's removal", () => {
    const s = fullyBreakIceWall();
    expect(choiceIds(s).some((id) => id.includes("hippo-1"))).toBe(true);
  });

  // TL-rulings finding: using Hippo puts Hippo in the heap, not removed from the game, and Ice Wall stays installed; the card removes itself from the game to trash that ice, card text and CR 8.5.10 (filed, area 11)
  it.skip("using Hippo removes it from the game and trashes Ice Wall, leaving Enigma as the only ice (CR 8.5.10; filed, area 11)", () => {
    let s = fullyBreakIceWall();
    s = take(s, {
      type: "choose_option",
      optionId: choiceIds(s).find((id) => id.includes("hippo-1"))!,
    });
    expect(s.runner.discardPile).not.toContain("hippo-1");
    expect(s.cards["hippo-1"]!.zone).toBe("removed-from-game");
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.servers.hq!.ice).toEqual(["enigma-1"]);
  });
});
