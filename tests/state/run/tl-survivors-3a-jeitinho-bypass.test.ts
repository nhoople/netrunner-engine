/**
 * Jeitinho: "Threat 3 → Whenever you bypass a piece of ice, you may spend
 * [click] to install this hardware from your heap." Each test plays a real
 * bypass (Inside Job, S-Dobrado) with Jeitinho discarded to the heap by the
 * hand size, and a threat level reached by stealing or scoring an agenda.
 *
 * The players' credits are set directly: how they got them is not what
 * these tests are about. That a player without the credit for the install
 * cost cannot install it is in `rulings-3b-hardware-2.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";

const answer = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

interface Setup {
  /** Agenda the Runner steals on their first turn. */
  steal?: string;
  /** Agenda the Corp scores before the Runner's run. */
  score?: string;
  /** Ice protecting R&D, innermost first. */
  ice?: readonly string[];
  /** The Runner's card for the run. */
  card: string;
  /** Copies of Jeitinho discarded to the heap. */
  inHeap?: number;
  /** Copies of Jeitinho kept in the grip. */
  inGrip?: number;
}

/** At the Runner's action with everything set up, 4 clicks and 10 credits. */
function setup(o: Setup): GameState {
  const ice = o.ice ?? ["enigma"];
  const inHeap = o.inHeap ?? 1;
  const inGrip = o.inGrip ?? 0;
  const agendas = [o.steal, o.score].filter((x) => x !== undefined);
  // The Runner's default card, the run card and the rest fill a hand of 5;
  // the copies dealt last are discarded to hand size (CR 5.5.4).
  let s = newGame({
    hq: [...agendas, ...ice],
    grip: [
      o.card,
      ...Array<string>(inGrip).fill("jeitinho"),
      ...Array<string>(3 - inGrip).fill("sure-gamble"),
      ...Array<string>(inHeap).fill("jeitinho"),
    ],
  });
  s.corp.credits = 40;
  for (const defId of ice) s = corpInstall(s, `${defId}-1`, { ice: "rd" });
  if (o.steal) {
    s = corpInstall(s, `${o.steal}-1`, "new");
    const remote = serverOf(s, `${o.steal}-1`);
    s = passRun(startRun(s, remote, "breach", null));
    expect(s.cards[`${o.steal}-1`]!.zone).toBe("runner:score");
  }
  if (o.score) {
    const id = o.score === o.steal ? `${o.score}-2` : `${o.score}-1`;
    s = installAndScore(s, id);
    if (s.pendingChoice) s = answer(s, "decline");
    expect(s.cards[id]!.zone).toBe("corp:score");
  }
  s = toRunnerAction(s.activeSide === "runner" ? endTurn(s) : s);
  for (let i = 1; i <= inHeap + inGrip; i++) {
    expect(s.cards[`jeitinho-${i}`]!.zone).toBe(
      i <= inGrip ? "runner:grip" : "runner:heap",
    );
  }
  s.runner.credits = 10;
  return s;
}

const runWith = (s: GameState, defId: string) =>
  act(s, { type: "play_event", cardId: `${defId}-1`, serverId: "rd" });

/** Go on with the run, the Corp rezzing what it may, until a choice opens or `stop`. */
function goOn(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 20 && s.run && !s.pendingChoice && !stop(s); i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = act(s, next);
  }
  return s;
}

/** Past the ice at `position`: the bypass and what it set off are over. */
const passed = (s: GameState) => s.run?.phase === "movement";

/** The option that spends the click to install a copy of Jeitinho, if offered. */
function installOption(s: GameState): string | undefined {
  const choice = s.pendingChoice;
  if (!choice?.sourceId.startsWith("jeitinho")) return undefined;
  return choice.options.find((o) => o.id === "install-from-heap")?.id;
}

/** Two copies wait for the same bypass: the Runner picks which goes first (CR 9.2.8d). */
function orderFirst(s: GameState): GameState {
  const choice = s.pendingChoice;
  if (!choice?.options.every((o) => o.id.startsWith("trigger:"))) return s;
  expect(choice.chooser).toBe("runner");
  expect(choice.options).toHaveLength(2);
  return answer(s, choice.options[0]!.id);
}

/** The Runner passed the ice: the run is successful, breaches R&D and ends. */
function expectRunGoesOn(s: GameState): void {
  expect(s.run).toMatchObject({ attackedServerId: "rd", phase: "movement" });
  const breach = goOn(s, (x) => Boolean(x.run?.breaching));
  expect(breach.run).toMatchObject({ successful: true, breaching: true });
  expect(passRun(breach).run).toBeNull();
}

describe("Jeitinho offered when ice is bypassed", () => {
  it("threat 3 from a stolen Priority Requisition: for a click and its install cost of 1 it is installed from the heap, and the run goes on (CR 9.3.6f, 6.5.8a, 1.16.4b)", () => {
    let s = goOn(
      runWith(
        setup({ steal: "priority-requisition", card: "inside-job" }),
        "inside-job",
      ),
    );
    expect(s.runner.scoreArea).toEqual(["priority-requisition-1"]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual([
      "decline",
      "install-from-heap",
    ]);
    const before = snapshot(s);
    s = answer(s, "install-from-heap");
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "runner.credits": -1,
      "cards.jeitinho-1.zone": {
        from: "runner:heap",
        to: "runner:installed",
      },
    });
    expect(s.runner.discardPile).not.toContain("jeitinho-1");
    expect(s.pendingChoice).toBeNull();
    // Enigma was bypassed: it took no click and did not end the run.
    expectRunGoesOn(s);
  });

  it("the Runner may decline: no click or credit is spent, and it stays in the heap (CR 9.1.6)", () => {
    let s = goOn(
      runWith(
        setup({ steal: "priority-requisition", card: "inside-job" }),
        "inside-job",
      ),
    );
    const before = snapshot(s);
    s = answer(s, "decline");
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.cards["jeitinho-1"]!.zone).toBe("runner:heap");
    expect(s.pendingChoice).toBeNull();
    expectRunGoesOn(s);
  });

  it("threat 3 from the Corp's score counts the same (CR 1.17.1a, 9.3.6f)", () => {
    const s = goOn(
      runWith(
        setup({ score: "priority-requisition", card: "inside-job" }),
        "inside-job",
      ),
    );
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(installOption(s)).toBeDefined();
  });
});

describe("Jeitinho not offered", () => {
  /** Enigma is bypassed and the Runner is past it with nothing asked or spent. */
  function expectNoOffer(start: GameState): void {
    const before = snapshot(start);
    const s = goOn(runWith(start, "inside-job"), passed);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(before.runner.clicks - 1);
    expect(s.runner.credits).toBe(before.runner.credits - 2);
    expect(s.cards["jeitinho-1"]!.zone).toBe(before.cards["jeitinho-1"]!.zone);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expectRunGoesOn(s);
  }

  it("at threat 2, from a stolen Offworld Office (CR 9.3.6f)", () => {
    expectNoOffer(setup({ steal: "offworld-office", card: "inside-job" }));
  });

  it("with 2 points for each player, since the threat level is the greater score and not the sum (CR 1.17.1a, 9.3.6f)", () => {
    const s = setup({
      steal: "offworld-office",
      score: "offworld-office",
      card: "inside-job",
    });
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(s.corp.scoreArea).toHaveLength(1);
    expectNoOffer(s);
  });

  it("from the grip: it installs only from the heap (CR 9.1.8b)", () => {
    expectNoOffer(
      setup({
        steal: "priority-requisition",
        card: "inside-job",
        inHeap: 0,
        inGrip: 1,
      }),
    );
  });

  it.skip("with no click left to spend after the last one went on Inside Job (filed, area 11, CR 1.16.1)", () => {
    let s = setup({ steal: "priority-requisition", card: "inside-job" });
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    expect(s.runner.clicks).toBe(1);
    expectNoOffer(s);
  });

  it("when the ice is passed by breaking its subroutines, not bypassed (CR 6.5.8)", () => {
    let s = setup({ steal: "priority-requisition", card: "gordian-blade" });
    s = runnerInstall(s, "gordian-blade-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["enigma-1"] });
    for (const subIndex of [0, 1]) {
      const action = legalActions(s).find(
        (a) => a.type === "break_subroutine" && a.subIndex === subIndex,
      );
      expect(action).toBeDefined();
      s = act(s, action!);
    }
    s = goOn(s, passed);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["jeitinho-1"]!.zone).toBe("runner:heap");
    expectRunGoesOn(s);
  });
});

describe("two copies of Jeitinho in the heap", () => {
  const bypassed = (clicksSpentFirst: number) => {
    let s = setup({
      steal: "priority-requisition",
      card: "inside-job",
      inHeap: 2,
    });
    for (let i = 0; i < clicksSpentFirst; i++) {
      s = act(s, { type: "basic_gain_credit" });
    }
    return goOn(runWith(s, "inside-job"));
  };

  // Jeitinho is unique: the copy that became active first is trashed.
  it("one bypass offers each copy in turn, for a click and a credit apiece; the second install trashes the first copy (CR 9.6.2, 9.2.8d, 10.1.1)", () => {
    let s = orderFirst(bypassed(0));
    const before = snapshot(s);
    const first = s.pendingChoice!.sourceId;
    s = answer(s, installOption(s)!);
    expect(s.cards[first]!.zone).toBe("runner:installed");
    const second = s.pendingChoice!.sourceId;
    expect([first, second].sort()).toEqual(["jeitinho-1", "jeitinho-2"]);
    s = answer(s, installOption(s)!);
    expectStateDelta(before, s, {
      "runner.clicks": -2,
      "runner.credits": -2,
      [`cards.${second}.zone`]: {
        from: "runner:heap",
        to: "runner:installed",
      },
    });
    expect(s.cards[first]!.zone).toBe("runner:heap");
    expect(s.pendingChoice).toBeNull();
    expectRunGoesOn(s);
  });

  it("declining the first copy still leaves the second (CR 9.2.8c, 9.1.6)", () => {
    let s = orderFirst(bypassed(0));
    const first = s.pendingChoice!.sourceId;
    s = answer(s, "decline");
    const second = s.pendingChoice!.sourceId;
    expect(second).not.toBe(first);
    s = answer(s, installOption(s)!);
    expect(s.cards[first]!.zone).toBe("runner:heap");
    expect(s.cards[second]!.zone).toBe("runner:installed");
    expectRunGoesOn(s);
  });

  it.skip("with one click left, only one copy can be installed (filed, area 11, CR 1.16.1)", () => {
    // Two clicks for credits and one for Inside Job leave one.
    let s = orderFirst(bypassed(2));
    expect(s.runner.clicks).toBe(1);
    const first = s.pendingChoice!.sourceId;
    s = answer(s, installOption(s)!);
    expect(s.runner.clicks).toBe(0);
    expect(s.cards[first]!.zone).toBe("runner:installed");
    expect(
      installOption(s),
      "the other copy's install cannot be paid for",
    ).toBeUndefined();
    const other = first === "jeitinho-1" ? "jeitinho-2" : "jeitinho-1";
    expect(s.cards[other]!.zone).toBe("runner:heap");
  });
});

describe("two pieces of ice bypassed in one run (S-Dobrado at threat 4)", () => {
  /** S-Dobrado on R&D behind Enigma then Ice Wall, at the first bypass's offer. */
  const firstBypass = (inHeap = 1) =>
    goOn(
      runWith(
        setup({
          steal: "vanity-project",
          card: "s-dobrado",
          ice: ["ice-wall", "enigma"],
          inHeap,
        }),
        "s-dobrado",
      ),
    );

  /** From the first ice, on to the second, bypassing it for a click. */
  function secondBypass(s: GameState): GameState {
    s = goOn(s);
    expect(s.pendingChoice?.sourceId).toBe("s-dobrado-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const clicks = s.runner.clicks;
    const yes = s.pendingChoice!.options.find((o) => o.id !== "decline")!;
    s = answer(s, yes.id);
    expect(s.runner.clicks).toBe(clicks - 1);
    return s;
  }

  it("declined at the first ice, it is offered again at the second and installs (CR 9.6.2, 6.5.8a)", () => {
    let s = firstBypass();
    expect(installOption(s)).toBeDefined();
    s = secondBypass(answer(s, "decline"));
    expect(installOption(s)).toBeDefined();
    const before = snapshot(s);
    s = answer(s, "install-from-heap");
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "runner.credits": -1,
      "cards.jeitinho-1.zone": {
        from: "runner:heap",
        to: "runner:installed",
      },
    });
    expectRunGoesOn(s);
  });

  it("installed at the first ice, it is not offered at the second, though the Runner still has a click (CR 9.1.8b)", () => {
    let s = answer(firstBypass(), "install-from-heap");
    expect(s.cards["jeitinho-1"]!.zone).toBe("runner:installed");
    s = secondBypass(s);
    expect(s.runner.clicks).toBe(1);
    expect(installOption(s)).toBeUndefined();
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(7);
    expectRunGoesOn(s);
  });

  it("two copies, one installed at each ice: the second ice offers only the copy still in the heap, which trashes the other when installed (CR 9.6.2, 9.1.8b, 10.1.1)", () => {
    let s = orderFirst(firstBypass(2));
    const first = s.pendingChoice!.sourceId;
    s = answer(s, installOption(s)!);
    const second = s.pendingChoice!.sourceId;
    s = secondBypass(answer(s, "decline"));
    expect(s.runner.clicks).toBe(1);
    expect(s.pendingChoice?.sourceId).toBe(second);
    s = answer(s, installOption(s)!);
    expect(s.runner.clicks).toBe(0);
    expect(s.cards[second]!.zone).toBe("runner:installed");
    expect(s.cards[first]!.zone).toBe("runner:heap");
    expect(s.pendingChoice).toBeNull();
  });
});
