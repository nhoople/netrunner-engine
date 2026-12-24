/**
 * Abilities that wait for a piece of ice to be rezzed or derezzed: once per
 * matching event, never on the opposite event or on other ice, in the order
 * CR 9.2.8 sets, and only while their card is active.
 *
 * Credits, tags and bad publicity are set directly: how the players got them
 * is not what these tests are about. Everything else is played.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { unblankedThenBlanked } from "../../blanked/blanked-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const answer = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

const optionIds = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.id));

const installOnIce = (s: GameState, cardId: string, iceId: string) =>
  act(toRunnerAction(s), {
    type: "basic_install",
    cardId,
    destination: { kind: "host_ice", iceId },
  });

/** Run `server`, and have the Corp rez `iceId` as the Runner approaches it. */
const rezOnApproach = (s: GameState, server: ServerId, iceId: string) =>
  rezInWindow(startRun(s, server, "approach_ice", 0), iceId);

/** Pass each window of the Approach Ice Phase (CR 6.9.2b, 6.9.2c). */
function passApproach(s: GameState): GameState {
  for (let i = 0; i < 5 && s.run?.phase === "approach_ice"; i++) {
    s = act(s, { type: "pass_window" });
  }
  return s;
}

/** If the trace waits for credits to be spent, spend none (CR 10.8.2, 10.8.3). */
function spendNothingOnTrace(s: GameState): GameState {
  for (let i = 0; i < 4; i++) {
    if (!legalActions(s).some((a) => a.type === "resolve_trace")) break;
    s = act(s, { type: "resolve_trace" });
  }
  return s;
}

const mayRez = (s: GameState, cardId: string) =>
  legalActions(s).some(
    (a) =>
      (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId,
  );

/** Pass to the Corp's priority in the approach window (CR 6.9.2b) and rez `iceId`. */
function rezInWindow(s: GameState, iceId: string): GameState {
  for (let i = 0; i < 5 && !mayRez(s, iceId); i++) {
    s = act(s, { type: "pass_window" });
  }
  return rez(s, iceId);
}

/** Deal, install `ice` (card id to server) on turn 1, and stop at the Runner's action. */
function withIce(
  grip: readonly string[],
  ice: readonly (readonly [string, ServerId])[],
  runnerIdentity?: string,
): GameState {
  let s = newGame({
    hq: ice.map(([defId]) => defId),
    grip,
    ...(runnerIdentity ? { runnerIdentity } : {}),
  });
  s.corp.credits = 30;
  for (const [defId, server] of ice) {
    s = corpInstall(s, `${defId}-1`, { ice: server });
  }
  s = endTurn(s);
  s.runner.credits = 10;
  return s;
}

describe("each trigger fires once for its own event", () => {
  it("one run that rezzes and then derezzes the ice: Saci pays 3 for each, Compromised Employee 1 for the rez only, Keros Mcintyre 2 for the derez only (CR 8.1.2, 8.1.3, 9.6.2)", () => {
    let s = withIce(
      ["saci", "compromised-employee", "keros-mcintyre", "leave-no-trace"],
      [["enigma", "rd"]],
    );
    s.runner.credits = 20;
    s = installOnIce(s, "saci-1", "enigma-1");
    s = runnerInstall(s, "compromised-employee-1");
    s = runnerInstall(s, "keros-mcintyre-1");
    s = act(s, {
      type: "play_event",
      cardId: "leave-no-trace-1",
      serverId: "rd",
    });
    while (!mayRez(s, "enigma-1")) s = act(s, { type: "pass_window" });
    const approached = snapshot(s);
    s = rez(s, "enigma-1");
    // Saci 3 and Compromised Employee 1; Keros waits for a derez.
    expectStateDelta(approached, s, {
      "runner.credits": 4,
      "corp.credits": -3,
      "cards.enigma-1.rezzed": { from: false, to: true },
    });
    const rezzed = snapshot(s);
    s = passRun(s);
    expect(s.run).toBeNull();
    // Saci 3 and Keros 2; Compromised Employee waits for a rez.
    expectStateDelta(rezzed, s, {
      "runner.credits": 5,
      "cards.enigma-1.rezzed": { from: true, to: false },
    });
    expect(s.corp.credits).toBe(rezzed.corp.credits);
    expect(s.cards["saci-1"]!.hostId).toBe("enigma-1");
    expect(s.pendingChoice).toBeNull();
  });

  it("Collective Consciousness draws exactly 1 card for each piece of ice rezzed, and none for ice left unrezzed (CR 9.6.2)", () => {
    let s = withIce(
      ["collective-consciousness"],
      [
        ["enigma", "rd"],
        ["ice-wall", "hq"],
        ["wraparound", "archives"],
      ],
    );
    s = runnerInstall(s, "collective-consciousness-1");
    const before = snapshot(s);
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.runner.hand).toHaveLength(before.runner.hand.length + 1);
    s = passRun(s);
    s = rezOnApproach(s, "hq", "ice-wall-1");
    expect(s.runner.hand).toEqual([
      ...before.runner.hand,
      ...before.runner.deck.slice(0, 2),
    ]);
    expect(s.runner.deck).toEqual(before.runner.deck.slice(2));
    s = passRun(s);
    s = passRun(startRun(s, "archives", "approach_ice", 0));
    expect(s.cards["wraparound-1"]!.rezzed).toBe(false);
    expect(s.runner.deck).toEqual(before.runner.deck.slice(2));
  });

  it("Los: Data Hijacker pays 2 for the first rez of a turn, nothing for the second, and 2 again next turn (CR 9.3.2b, 9.6.2)", () => {
    let s = withIce(
      [],
      [
        ["enigma", "rd"],
        ["ice-wall", "hq"],
        ["wraparound", "archives"],
      ],
      "los-data-hijacker",
    );
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.runner.credits).toBe(12);
    s = passRun(s);
    s = rezOnApproach(s, "hq", "ice-wall-1");
    expect(s.runner.credits).toBe(12);
    s = toCorpAction(passRun(s));
    s = toRunnerAction(endTurn(s));
    const nextTurn = s.runner.credits;
    s = rezOnApproach(s, "archives", "wraparound-1");
    expect(s.runner.credits).toBe(nextTurn + 2);
  });

  it("Los: Data Hijacker: the first rez happens while Direct Access takes the identity's abilities away, so nothing is paid, and the second rez that turn is not the first (CR 9.3.2b, 9.6.5b, 9.12.1d)", () => {
    let s = withIce(
      ["direct-access"],
      [
        ["enigma", "rd"],
        ["ice-wall", "hq"],
      ],
      "los-data-hijacker",
    );
    s = act(s, {
      type: "play_event",
      cardId: "direct-access-1",
      serverId: "rd",
    });
    expect(s.runner.credits).toBe(9);
    s = rezInWindow(s, "enigma-1");
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.runner.credits).toBe(9);
    s = passRun(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = answer(s, "decline-shuffle");
    s = rezOnApproach(s, "hq", "ice-wall-1");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(s.runner.credits).toBe(9);
  });
});

describe("a rez during the approach leaves the run at the right step", () => {
  it("after Saci pays, the Runner is still approaching that ice, and encounters it next (CR 6.9.2b, 6.9.2c)", () => {
    let s = installOnIce(
      withIce(["saci"], [["enigma", "rd"]]),
      "saci-1",
      "enigma-1",
    );
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.runner.credits).toBe(12);
    expect(s.run).toMatchObject({ phase: "approach_ice", position: 0 });
    s = passApproach(s);
    expect(s.run).toMatchObject({
      phase: "encounter_ice",
      position: 0,
      attackedServerId: "rd",
    });
  });
});

/** Answer Surat City Grid's "you may" with no (CR 9.1.6). */
function declineSurat(s: GameState): GameState {
  const no = s.pendingChoice!.options.find((o) => o.label === "Decline");
  return answer(s, no!.id);
}

describe("a Corp upgrade that watches ice protecting its server", () => {
  function withUpgrade(defId: string, rezIt: boolean): GameState {
    let s = newGame({ hq: [defId, "enigma", "ice-wall"] });
    s.corp.credits = 30;
    s = corpInstall(s, `${defId}-1`, { root: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    if (rezIt) s = rez(s, `${defId}-1`);
    return endTurn(s);
  }

  it("Traffic Analyzer: rezzing ice protecting its server pays the Corp 1 when the trace succeeds against no link; ice protecting another server pays nothing (CR 9.6.2, 10.8.4)", () => {
    let s = withUpgrade("traffic-analyzer", true);
    let before = snapshot(s);
    s = spendNothingOnTrace(rezOnApproach(s, "hq", "ice-wall-1"));
    expectStateDelta(before, s, { "corp.credits": -1 });
    s = passRun(s);
    before = snapshot(s);
    s = spendNothingOnTrace(rezOnApproach(s, "rd", "enigma-1"));
    // Enigma costs 3; the trace pays 1.
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(passApproach(s).run).toMatchObject({
      phase: "encounter_ice",
      position: 0,
    });
  });

  it.skip("Traffic Analyzer: the Runner spends 2 credits on link, so the trace fails and the Corp gains nothing (filed, area 11, CR 10.8.3, 10.8.4)", () => {
    let s = withUpgrade("traffic-analyzer", true);
    s.runner.credits = 5;
    const before = snapshot(s);
    s = rezOnApproach(s, "rd", "enigma-1");
    const traceOpen = () =>
      legalActions(s).some((a) => a.type === "resolve_trace");
    expect(traceOpen(), "the trace waits for the players to spend").toBe(true);
    s = act(s, { type: "resolve_trace" });
    s = act(s, { type: "boost_trace", credits: 2 });
    if (traceOpen()) s = act(s, { type: "resolve_trace" });
    expectStateDelta(before, s, { "corp.credits": -3, "runner.credits": -2 });
  });

  it.each([
    ["traffic-analyzer", "Traffic Analyzer"],
    ["surat-city-grid", "Surat City Grid"],
  ])(
    "%s left unrezzed does nothing when ice protecting its server is rezzed, and the Runner's view does not name it (CR 8.5.2, 9.6.5b, 10.2.2)",
    (defId, title) => {
      let s = withUpgrade(defId, false);
      const before = snapshot(s);
      s = rezOnApproach(s, "rd", "enigma-1");
      expectStateDelta(before, s, { "corp.credits": -3 });
      expect(s.runner.credits).toBe(before.runner.credits);
      expect(s.pendingChoice).toBeNull();
      expect(s.cards[`${defId}-1`]!.rezzed).toBe(false);
      const seen = JSON.stringify(getPublicView(s, "runner"));
      expect(seen).not.toContain(defId);
      expect(seen).not.toContain(title);
      expect(seen).toContain("Enigma");
      expect(JSON.stringify(getPublicView(s, "corp"))).toContain(title);
    },
  );

  it("Surat City Grid: ice protecting another server offers nothing; ice protecting its own lets the Corp rez 1 other card for 2 less (CR 9.6.2, 1.14.5)", () => {
    let s = withUpgrade("surat-city-grid", true);
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const offered = s.pendingChoice!.options;
    expect(offered.some((o) => o.id.includes("ice-wall-1"))).toBe(true);
    expect(offered.some((o) => o.id.includes("enigma-1"))).toBe(false);
    const credits = s.corp.credits;
    const rezzed = answer(
      s,
      offered.find((o) => o.id.includes("ice-wall-1"))!.id,
    );
    // Ice Wall costs 1, less 2.
    expect(rezzed.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(rezzed.corp.credits).toBe(credits);
    // Ice Wall protects HQ, so Surat is not asked again.
    expect(rezzed.pendingChoice).toBeNull();
    const declined = declineSurat(s);
    expect(declined.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(declined.corp.credits).toBe(credits);
    expect(passApproach(declined).run).toMatchObject({
      phase: "encounter_ice",
      position: 0,
    });

    const other = rezOnApproach(
      withUpgrade("surat-city-grid", true),
      "hq",
      "ice-wall-1",
    );
    expect(other.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(other.pendingChoice).toBeNull();
  });
});

describe("two abilities waiting for the same rez", () => {
  it("two copies of Saci on one piece of ice each pay 3 (CR 9.6.2, 9.2.8d)", () => {
    let s = withIce(["saci", "saci"], [["enigma", "rd"]]);
    s = installOnIce(s, "saci-1", "enigma-1");
    s = installOnIce(s, "saci-2", "enigma-1");
    expect(s.runner.credits).toBe(8);
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.runner.credits).toBe(14);
    expect(passApproach(s).run?.phase).toBe("encounter_ice");
  });

  it("Saci and Los: Data Hijacker both pay, 3 and 2 (CR 9.6.2, 9.2.8d)", () => {
    let s = withIce(["saci"], [["enigma", "rd"]], "los-data-hijacker");
    s = installOnIce(s, "saci-1", "enigma-1");
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.runner.credits).toBe(14);
    expect(passApproach(s).run?.phase).toBe("encounter_ice");
  });

  function bazAndSaci(): GameState {
    let s = withIce(
      ["saci", "compromised-employee", "mimic", "sure-gamble"],
      [["enigma", "rd"]],
      "barry-baz-wong-tri-maf-veteran",
    );
    s = installOnIce(s, "saci-1", "enigma-1");
    s.runner.credits = 0;
    return s;
  }

  it("Saci and Barry “Baz” Wong both resolve: Saci's 3 credits, and an install of a resource or hardware, not a program or event (CR 9.6.2)", () => {
    let s = rezOnApproach(bazAndSaci(), "rd", "enigma-1");
    // If the Runner is asked for an order, Saci goes first here.
    const saciFirst = s.pendingChoice?.options.find((o) =>
      /saci/i.test(o.label),
    );
    if (saciFirst) s = answer(s, saciFirst.id);
    expect(s.runner.credits).toBe(3);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s)).toEqual(
      anyOrder(["decline", "compromised-employee-1"]),
    );
    s = answer(s, "compromised-employee-1");
    expect(s.cards["compromised-employee-1"]!.zone).toBe("runner:installed");
    // Installed after the rez, it is not paid for it (CR 9.6.5b).
    expect(s.runner.credits).toBe(1);
    expect(passApproach(s).run?.phase).toBe("encounter_ice");
  });

  it.skip("Saci and Barry “Baz” Wong are both the Runner's, so the Runner is asked which resolves first (filed, area 11, CR 9.2.8d)", () => {
    const s = rezOnApproach(bazAndSaci(), "rd", "enigma-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options).toHaveLength(2);
    expect(s.runner.credits, "neither ability has resolved yet").toBe(0);
  });

  it.skip("on the Runner's turn, the Runner's Saci pays before the Corp is asked about Surat City Grid (filed, area 11, CR 9.2.8b)", () => {
    let s = newGame({
      hq: ["surat-city-grid", "enigma", "ice-wall"],
      grip: ["saci"],
    });
    s.corp.credits = 30;
    s = corpInstall(s, "surat-city-grid-1", { root: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rez(s, "surat-city-grid-1");
    s = installOnIce(s, "saci-1", "enigma-1");
    const before = s.runner.credits;
    s = rezOnApproach(s, "rd", "enigma-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.credits, "Saci has paid").toBe(before + 3);
  });

  it("on the Corp's turn, the Corp is asked about Surat City Grid before the Runner's Saci pays (CR 9.2.8b)", () => {
    let s = newGame({
      hq: ["surat-city-grid", "enigma", "priority-requisition", "ice-wall"],
      grip: ["saci"],
    });
    s.corp.credits = 30;
    s = corpInstall(s, "surat-city-grid-1", { root: "rd" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "priority-requisition-1", "new");
    s = rez(s, "surat-city-grid-1");
    s = installOnIce(s, "saci-1", "enigma-1");
    s = toCorpAction(s);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = scorePriorityRequisition(s);
    const before = snapshot(s);
    s = answer(s, "rez-ice-free:enigma-1");
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.corp.credits, "all costs are ignored").toBe(before.corp.credits);
    expect(s.activeSide).toBe("corp");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.credits, "Saci waits").toBe(before.runner.credits);
    s = declineSurat(s);
    expect(s.runner.credits).toBe(before.runner.credits + 3);
  });
});

/** Advance the installed Priority Requisition to 5 over the Corp's next turns and score it. */
function scorePriorityRequisition(s: GameState): GameState {
  s = toCorpAction(s);
  for (let counters = 0; counters < 5; counters++) {
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = advance(s, "priority-requisition-1");
  }
  s = score(s, "priority-requisition-1");
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s;
}

describe("a rez on the Corp's own turn", () => {
  function scoreWith(grip: string[], runnerIdentity?: string) {
    let s = newGame({
      hq: ["enigma", "ice-wall", "priority-requisition"],
      grip,
      ...(runnerIdentity ? { runnerIdentity } : {}),
    });
    s.corp.credits = 30;
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "priority-requisition-1", "new");
    s = endTurn(s);
    return scorePriorityRequisition(s);
  }

  it("Los: Data Hijacker pays for the first rez of the Corp's turn and again for the first of the Runner's (CR 9.3.2b)", () => {
    let s = scoreWith([], "los-data-hijacker");
    let before = s.runner.credits;
    s = answer(s, "rez-ice-free:enigma-1");
    expect(s.runner.credits).toBe(before + 2);
    s = toRunnerAction(endTurn(s));
    before = s.runner.credits;
    s = rezOnApproach(s, "hq", "ice-wall-1");
    expect(s.runner.credits).toBe(before + 2);
  });

  it("ice rezzed on the Corp's turn is not ice rezzed on the Runner's turn: Underdome Irregulars is trashed (CR 9.6.2)", () => {
    let s = answer(
      scoreWith(["underdome-irregulars"]),
      "rez-ice-free:enigma-1",
    );
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "underdome-irregulars-1");
    expect(s.cards["underdome-irregulars-1"]!.zone).toBe("runner:installed");
    const before = snapshot(s);
    s = toCorpAction(s);
    expect(s.cards["underdome-irregulars-1"]!.zone).toBe("runner:heap");
    expect(s.runner.deck).toEqual(before.runner.deck);
  });
});

describe("the card is gone or blank before the rez", () => {
  it("Compromised Employee, trashed by the Corp before the ice is rezzed, pays nothing (CR 9.6.5b)", () => {
    let s = withIce(["compromised-employee"], [["enigma", "rd"]]);
    s = runnerInstall(s, "compromised-employee-1");
    s.runner.tags = 1;
    s = toCorpAction(s);
    s = act(s, {
      type: "basic_trash_resource",
      cardId: "compromised-employee-1",
    });
    expect(s.cards["compromised-employee-1"]!.zone).toBe("runner:heap");
    s = endTurn(s);
    const before = snapshot(s);
    s = rezOnApproach(s, "rd", "enigma-1");
    expectStateDelta(before, s, { "corp.credits": -3 });
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it.each([
    ["saci", 3],
    ["compromised-employee", 1],
  ])("%s pays %i, and nothing once blank (CR 9.12.1d)", (defId, amount) => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        const s = withIce([defId], [["enigma", "rd"]]);
        return defId === "saci"
          ? installOnIce(s, "saci-1", "enigma-1")
          : runnerInstall(s, `${defId}-1`);
      },
      `${defId}-1`,
      (s) => rezOnApproach(s, "rd", "enigma-1"),
    );
    expectStateDelta(unblanked.before, unblanked.after, {
      "runner.credits": amount,
    });
    expect(blanked.after.cards["enigma-1"]!.rezzed).toBe(true);
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  it.skip("Collective Consciousness draws 1, and nothing once blank (filed, area 10, CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          withIce(["collective-consciousness"], [["enigma", "rd"]]),
          "collective-consciousness-1",
        ),
      "collective-consciousness-1",
      (s) => rezOnApproach(s, "rd", "enigma-1"),
    );
    expect(unblanked.after.runner.hand).toHaveLength(
      unblanked.before.runner.hand.length + 1,
    );
    expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
  });

  for (const defId of ["traffic-analyzer", "surat-city-grid"]) {
    it.skipIf(defId === "surat-city-grid")(
      `${defId} does nothing once blank (CR 9.12.1d) (Surat City Grid: filed, area 10)`,
      () => {
        const { unblanked, blanked } = unblankedThenBlanked(
          () => {
            let s = newGame({ hq: [defId, "enigma", "ice-wall"] });
            s.corp.credits = 30;
            s = corpInstall(s, `${defId}-1`, { root: "rd" });
            s = corpInstall(s, "enigma-1", { ice: "rd" });
            s = corpInstall(s, "ice-wall-1", { ice: "hq" });
            return endTurn(rez(s, `${defId}-1`));
          },
          `${defId}-1`,
          (s) => spendNothingOnTrace(rezOnApproach(s, "rd", "enigma-1")),
        );
        if (defId === "traffic-analyzer") {
          expectStateDelta(unblanked.before, unblanked.after, {
            "corp.credits": -2,
          });
        } else {
          expect(unblanked.after.pendingChoice?.chooser).toBe("corp");
        }
        expectStateDelta(blanked.before, blanked.after, { "corp.credits": -3 });
        expect(blanked.after.pendingChoice).toBeNull();
      },
    );
  }
});

describe("Light the Fire! takes the abilities of the cards in the attacked root", () => {
  for (const defId of ["traffic-analyzer", "surat-city-grid"]) {
    it.skipIf(defId === "surat-city-grid")(
      `${defId} does nothing when ice protecting its server is rezzed during that run (CR 9.6.5b, 9.12.1d) (Surat City Grid: filed, area 10)`,
      () => {
        const upgradeId = `${defId}-1`;
        let s = newGame({
          hq: [defId, "enigma", "ice-wall"],
          grip: ["light-the-fire"],
        });
        s.corp.credits = 30;
        s = corpInstall(s, upgradeId, "new");
        const remote = serverOf(s, upgradeId);
        s = corpInstall(s, "enigma-1", { ice: remote });
        s = corpInstall(s, "ice-wall-1", { ice: "hq" });
        s = runnerInstall(endTurn(rez(s, upgradeId)), "light-the-fire-1");
        s = toRunnerAction(s);
        s = act(s, {
          type: "use_paid_ability",
          cardId: "light-the-fire-1",
          abilityId: "ltf-run",
          serverId: remote,
        });
        expect(s.cards["light-the-fire-1"]!.zone).toBe("runner:heap");
        expect(s.run?.attackedServerId).toBe(remote);
        const before = snapshot(s);
        s = rezInWindow(s, "enigma-1");
        expect(s.cards["enigma-1"]!.rezzed).toBe(true);
        expect(s.pendingChoice).toBeNull();
        expectStateDelta(before, s, { "corp.credits": -3 });
        expect(s.runner.credits).toBe(before.runner.credits);
      },
    );
  }
});

describe("Leave No Trace", () => {
  it("derezzes the ice rezzed during its run and leaves ice rezzed earlier that turn; the Corp may rez the derezzed ice again for its cost (CR 8.1.3, 9.6.2)", () => {
    let s = withIce(
      ["leave-no-trace"],
      [
        ["enigma", "rd"],
        ["ice-wall", "hq"],
      ],
    );
    s = passRun(rezOnApproach(s, "rd", "enigma-1"));
    s = act(s, {
      type: "play_event",
      cardId: "leave-no-trace-1",
      serverId: "hq",
    });
    s = passRun(rezInWindow(s, "ice-wall-1"));
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    const before = snapshot(s);
    s = rezOnApproach(s, "hq", "ice-wall-1");
    expectStateDelta(before, s, {
      "corp.credits": -1,
      "cards.ice-wall-1.rezzed": { from: false, to: true },
    });
  });

  it("with no ice rezzed during its run it does nothing, and the Runner's turn goes on (CR 1.2.4)", () => {
    let s = withIce(
      ["leave-no-trace"],
      [
        ["enigma", "rd"],
        ["ice-wall", "hq"],
      ],
    );
    s = passRun(rezOnApproach(s, "rd", "enigma-1"));
    s = act(s, {
      type: "play_event",
      cardId: "leave-no-trace-1",
      serverId: "rd",
    });
    s = passRun(s);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(s.cards["leave-no-trace-1"]!.zone).toBe("runner:heap");
    expect(s.pendingChoice).toBeNull();
    s = toRunnerAction(s);
    expect(applyAction(s, { type: "basic_gain_credit" }).ok).toBe(true);
  });
});
