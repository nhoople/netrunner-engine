/**
 * The cost of a paid ability is paid as the ability is used, all of it at
 * once, before anything the ability does. Written from the CR and the
 * printed text alone.
 *
 * - CR 1.16.1: "If a player cannot pay the full cost of an action or ability
 *   all at once with cards and counters they control, they cannot use the
 *   effect associated with that cost."
 * - CR 9.5.7b: "Pay the trigger cost. The ability and its source are
 *   considered used."; the ability's first instruction comes after
 *   (9.5.7c-e).
 * - AgInfusion: "Once per turn → Trash the unrezzed piece of ice the Runner is
 *   approaching: Choose a server other than the attacked server. ..."
 * - Rosetta 2.0: "[click], remove an installed program from the game: Search
 *   your stack for a non-virus program, shuffle your stack, then install that
 *   program, lowering the install cost by the cost of the program removed
 *   from the game."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  approachedUnrezzedIce,
  payCost,
} from "../../../src/state/keywordsAndCredits/costs.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The use of an installed card's one paid ability, or undefined when it is not listed. */
const abilityOf = (s: GameState, cardId: string) =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

/** The refusal of a "Once per turn" ability used before in the turn. */
const USED_THIS_TURN = {
  ok: false,
  cites: expect.arrayContaining([
    expect.objectContaining({ number: "9.3.6g" }),
  ]),
};

const zoneOf = (s: GameState, id: string) => s.cards[id]!.zone;

/**
 * Every state reached from `s` by answering the open choice in every way,
 * and the choices after it, each with the state it came from.
 */
function everyAnswer(s: GameState): { from: GameState; to: GameState }[] {
  return (s.pendingChoice?.options ?? []).flatMap((o) => {
    const to = step(s, { type: "choose_option", optionId: o.id });
    return [{ from: s, to }, ...everyAnswer(to)];
  });
}

describe("an identity's ability that costs no click, used in a run (CR 9.2.7b)", () => {
  it("Arissana Rocha Nahu installs 1 program; the second use in the turn is refused (CR 9.3.6g)", () => {
    // "Once per turn → 0[credit]: Install 1 program from your grip."
    const use: Action = {
      type: "use_identity_ability",
      abilityId: "arissana-install-program",
    };
    let s = newGame({
      runnerIdentity: "arissana-rocha-nahu-street-artist",
      hq: ["ice-wall"],
      grip: ["corroder", "gordian-blade", "sure-gamble"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = startRun(toRunnerAction(s), "hq", "approach_ice", 0);
    s = step(s, use);
    const corroder = s.pendingChoice!.options.find((o) =>
      o.id.includes("corroder-1"),
    )!;
    s = step(s, { type: "choose_option", optionId: corroder.id });
    s = walk(
      s,
      (x) => !x.pendingChoice && x.runner.installed.includes("corroder-1"),
      { limit: 5 },
    );
    expect(s.run?.phase).toBe("approach_ice");
    expect(applyAction(s, use)).toMatchObject(USED_THIS_TURN);
  });
});

describe("AgInfusion's cost is the unrezzed ice being approached (CR 1.16.1, 9.5.7b)", () => {
  const AG = "aginfusion-new-miracles-for-a-new-world-1";
  const REDIRECT: Action = {
    type: "use_paid_ability",
    cardId: AG,
    abilityId: "aginfusion-redirect",
  };

  /** Corp turn 1: an unrezzed Ice Wall protects HQ and an unrezzed Enigma protects R&D. */
  function board(): GameState {
    let s = newGame({
      corpIdentity: "aginfusion-new-miracles-for-a-new-world",
      hq: ["ice-wall", "enigma"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    return corpInstall(s, "enigma-1", { ice: "rd" });
  }

  /** The states where the ability can be used: it is listed, or it is taken when sent. */
  const usableAt = (states: GameState[]) =>
    states
      .filter((s) => abilityOf(s, AG) || applyAction(s, REDIRECT).ok)
      .map((s) => `${s.timingKey}${abilityOf(s, AG) ? " (listed)" : ""}`);

  /** Take `action`, then pass on until `stop`; every state on the way. */
  function statesAfter(
    s: GameState,
    action: Action,
    stop: (s: GameState) => boolean,
    rezzing: string[] = [],
  ): GameState[] {
    const states: GameState[] = [s];
    walk(step(s, action), stop, {
      rez: rezzing,
      record: (x) => states.push(x),
    });
    return states;
  }

  /** On a run on HQ, the Corp's priority while the Runner approaches the Ice Wall. */
  function approachingIceWall(s: GameState, rezzed: boolean): GameState {
    s = startRun(s, "hq", "approach_ice", 0);
    s = walk(
      s,
      (x) =>
        legalActions(x).some(
          (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
        ),
      { limit: 5 },
    );
    if (rezzed) {
      s = step(s, { type: "rez_ice", cardId: "ice-wall-1" });
    }
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(rezzed);
    return s;
  }

  it("outside a run it cannot be used in either player's turn (CR 1.16.1)", () => {
    const corp = toCorpAction(board());
    const inCorpTurn = statesAfter(
      corp,
      { type: "basic_gain_credit" },
      (x) => x.timingKey === "runner.takeAction",
    );
    const runner = toRunnerAction(corp);
    const inRunnerTurn = statesAfter(
      runner,
      { type: "basic_gain_credit" },
      (x) => x.timingKey === "runner.takeAction",
    );
    expect(inCorpTurn.some((s) => s.timingKey === "corp.actionPaw")).toBe(true);
    expect(usableAt([...inCorpTurn, ...inRunnerTurn])).toEqual([]);
  });

  it("in a run on a server with no ice, it cannot be used at any step (CR 1.16.1)", () => {
    const states = statesAfter(
      toRunnerAction(board()),
      { type: "basic_run", serverId: "archives" },
      (x) => !x.run,
    );
    expect(usableAt(states)).toEqual([]);
  });

  it("used once this turn, it cannot be used on a second unrezzed ice in the next run (CR 9.3.6g)", () => {
    let s = approachingIceWall(toRunnerAction(board()), false);
    s = step(step(s, REDIRECT), {
      type: "choose_option",
      optionId: "server:archives",
    });
    expect(zoneOf(s, "ice-wall-1")).toBe("corp:archives");
    s = walk(s, (x) => x.timingKey === "runner.takeAction");
    s = startRun(s, "rd", "approach_ice", 0);
    s = walk(
      s,
      (x) =>
        legalActions(x).some(
          (a) => a.type === "rez_ice" && a.cardId === "enigma-1",
        ),
      { limit: 5 },
    );
    expect(abilityOf(s, AG)).toBeUndefined();
    expect(applyAction(s, REDIRECT)).toMatchObject(USED_THIS_TURN);
  });

  it("in a run past an unrezzed ice, it cannot be used once the approach is over (CR 1.16.1)", () => {
    const states = statesAfter(
      toRunnerAction(board()),
      { type: "basic_run", serverId: "hq" },
      (x) => !x.run,
    ).filter((s) => s.run?.phase !== "approach_ice");
    expect(states.some((s) => s.run?.phase === "movement")).toBe(true);
    expect(usableAt(states)).toEqual([]);
  });

  it("an unrezzed ice counts as being approached only during the approach step (CR 6.9.2)", () => {
    // Every step of a run past an ice the Corp never rezzes.
    const states = statesAfter(
      toRunnerAction(board()),
      { type: "basic_run", serverId: "hq" },
      (x) => !x.run,
    );
    const counted = states.map((s) => approachedUnrezzedIce(s).join());
    expect(counted).toEqual(
      states.map((s) =>
        s.run?.phase === "approach_ice" && s.run.position !== null
          ? "ice-wall-1"
          : "",
      ),
    );
    expect(counted).toContain("ice-wall-1");
  });

  it("while the Runner approaches a rezzed ice, it is not offered and is refused (CR 1.16.1)", () => {
    const s = approachingIceWall(board(), true);
    expect(abilityOf(s, AG)).toBeUndefined();
    expect(applyAction(s, REDIRECT).ok).toBe(false);
  });

  /** From the approach to the rezzed Ice Wall: that run ends, and the next one approaches Enigma. */
  function nextRunToEnigma(s: GameState): GameState {
    // Ice Wall ends the first run.
    s = startRun(passRun(s), "rd", "approach_ice", 0);
    return walk(
      s,
      (x) =>
        legalActions(x).some(
          (a) => a.type === "rez_ice" && a.cardId === "enigma-1",
        ),
      { limit: 5 },
    );
  }

  it("control: not tried at the rezzed ice, it can be used at an unrezzed ice on the next run that turn (CR 9.5.7b)", () => {
    const s = nextRunToEnigma(approachingIceWall(board(), true));
    expect(abilityOf(s, AG)).toBeDefined();
  });

  it("trying it at a rezzed ice does not use it up: on the next run that turn it can be used at an unrezzed ice (CR 1.16.1, 9.5.7b)", () => {
    let s = approachingIceWall(board(), true);
    const tried = applyAction(s, REDIRECT);
    if (tried.ok) s = tried.state;
    s = nextRunToEnigma(s);
    expect(abilityOf(s, AG)).toBeDefined();
  });

  it("control: while the Runner approaches an unrezzed ice, it is in Archives facedown before the Corp chooses a server (CR 4.4.6b, 9.5.7b)", () => {
    const s = approachingIceWall(board(), false);
    expect(abilityOf(s, AG)).toBeDefined();
    // Another cost paid during the approach leaves the ice alone.
    const other = structuredClone(s);
    payCost(other, "corp", { credits: 1 }, AG);
    expect(zoneOf(other, "ice-wall-1")).toBe("server:hq:ice");
    const used = applyAction(s, REDIRECT);
    if (!used.ok) throw new Error(used.error);
    const after = used.state;
    // The Corp trashed it, and as a cost (CR 1.16.1).
    expect(used.events).toContainEqual(
      expect.objectContaining({
        kind: "trash_card",
        card: "ice-wall-1",
        by: "corp",
        cause: "cost",
      }),
    );
    expect(after.pendingChoice?.chooser).toBe("corp");
    // Every other server, by name, and not HQ, which is being attacked.
    expect(after.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Move Runner to rd",
      "Move Runner to archives",
    ]);
    expectStateDelta(s, after, {
      "cards.ice-wall-1.zone": { from: "server:hq:ice", to: "corp:archives" },
    });
    // The Runner is not shown which card it is.
    expect(engineIdView(after, "corp").self.discardPile).toContain(
      "ice-wall-1",
    );
    expect(
      engineIdView(after, "runner").opponent.discardPileFaceup,
    ).not.toContain("ice-wall-1");
  });
});

describe("Rosetta 2.0's cost is [click] and a program removed from the game (CR 1.16.1, 9.5.7b)", () => {
  const ROSETTA = "rosetta-2-0-1";
  const SEARCH: Action = {
    type: "use_paid_ability",
    cardId: ROSETTA,
    abilityId: "rosetta-2-0-search",
  };
  const REMOVED = "removed-from-game";

  /** The Runner's second turn, Rosetta 2.0 and `programs` installed, and only `stack` in the stack. */
  function board(programs: string[], stack = ["gordian-blade"]): GameState {
    let s = newGame({ grip: ["rosetta-2-0", ...programs], stack });
    setZone(
      s,
      "runner:stack",
      stack.map((defId) => `${defId}-1`),
    );
    s = toRunnerAction(s);
    // Enough to install everything: how it came about does not matter here.
    s.runner.credits = 20;
    s = runnerInstall(s, ROSETTA);
    for (const p of programs) s = runnerInstall(s, `${p}-1`);
    return toRunnerAction(endTurn(s));
  }

  /** The programs in `ids` removed from the game. */
  const removed = (s: GameState, ids: string[]) =>
    ids.filter((id) => zoneOf(s, id) === REMOVED);

  it("with no program installed, it is not offered and is refused, with 4 clicks left (CR 1.16.1)", () => {
    const s = board([]);
    expect(s.runner.clicks).toBe(4);
    expect(abilityOf(s, ROSETTA)).toBeUndefined();
    expect(applyAction(s, SEARCH).ok).toBe(false);
  });

  it("a facedown installed program is not a program, so it cannot be removed to pay (CR 1.16.1, 8.1.4a)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["rosetta-2-0", "corroder"],
    });
    // Apex may install 1 card facedown as each of the Runner's turns begins.
    s = toTurnBeginChoice(s, "runner");
    s = toRunnerAction(takeOffer(takeOffer(s), "Corroder"));
    s = runnerInstall(s, ROSETTA);
    s = toRunnerAction(s);
    expect(zoneOf(s, "corroder-1")).toBe("runner:installed");
    expect(s.cards["corroder-1"]!.faceup).toBe(false);
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(abilityOf(s, ROSETTA)).toBeUndefined();
    expect(applyAction(s, SEARCH).ok).toBe(false);
  });

  it("the click is spent and the chosen program removed together: never one without the other (CR 1.16.1, 9.5.7b)", () => {
    const ids = ["corroder-1", "mimic-1"];
    const s = board(["corroder", "mimic"]);
    const used = step(s, SEARCH);
    const states = [used, ...everyAnswer(used).map((x) => x.to)];
    for (const x of states) {
      expect({
        clicksSpent: s.runner.clicks - x.runner.clicks,
        programsRemoved: removed(x, ids).length,
      }).toEqual(
        removed(x, ids).length > 0
          ? { clicksSpent: 1, programsRemoved: 1 }
          : { clicksSpent: 0, programsRemoved: 0 },
      );
    }
  });

  it("the Runner chooses which program, and no answer goes on without removing one (CR 1.16.1)", () => {
    const ids = ["corroder-1", "mimic-1"];
    const used = step(board(["corroder", "mimic"]), SEARCH);
    expect(used.pendingChoice?.chooser).toBe("runner");
    expect(used.pendingChoice!.prompt).toBe(
      "Choose a card to remove from the game as a cost (1 of 1).",
    );
    // Installed programs are open information, so the Corp sees the choice too.
    expect(engineIdView(used, "corp").pendingChoice).toMatchObject({
      prompt: used.pendingChoice!.prompt,
      options: used.pendingChoice!.options.map(({ id, label }) => ({
        id,
        label,
      })),
    });
    const after = used.pendingChoice!.options.map((o) =>
      removed(step(used, { type: "choose_option", optionId: o.id }), ids),
    );
    expect(after.map((x) => x.join()).sort()).toEqual(ids);
  });

  it("the program is out of the game before the stack is searched, and the found one costs that much less (CR 9.5.7b)", () => {
    const s = board(["corroder"]);
    const finds = (x: GameState) =>
      x.pendingChoice?.options.find((o) => o.label.includes("Gordian Blade"));
    let x = step(s, SEARCH);
    if (!finds(x)) {
      x = step(x, {
        type: "choose_option",
        optionId: x.pendingChoice!.options[0]!.id,
      });
    }
    expect(finds(x)).toBeDefined();
    expect(zoneOf(x, "corroder-1")).toBe(REMOVED);
    expect(zoneOf(x, "gordian-blade-1")).toBe("runner:stack");
    x = step(x, { type: "choose_option", optionId: finds(x)!.id });
    // Gordian Blade costs 4, lowered by Corroder's 2.
    expectStateDelta(s, x, {
      "runner.clicks": -1,
      "runner.credits": -2,
      "cards.gordian-blade-1.zone": { to: "runner:installed" },
    });
  });

  it("with no non-virus program in the stack, the cost is still paid and the stack is shuffled (CR 1.16.1, 9.5.7b)", () => {
    // A stack of cards the search cannot find: a virus program and events.
    const s = board(
      ["corroder"],
      [
        "imp",
        "sure-gamble",
        "easy-mark",
        "dirty-laundry",
        "lucky-find",
        "overclock",
        "hostage",
        "game-day",
      ],
    );
    const before = snapshot(s);
    expect(abilityOf(s, ROSETTA)).toBeDefined();
    let x = step(s, SEARCH);
    // The program to remove, then finding nothing, if asked.
    for (let i = 0; i < 3 && x.pendingChoice; i++) {
      expect(x.pendingChoice.options).toHaveLength(1);
      x = step(x, {
        type: "choose_option",
        optionId: x.pendingChoice.options[0]!.id,
      });
    }
    expectStateDelta(before, x, {
      "runner.clicks": -1,
      "cards.corroder-1.zone": { from: "runner:installed", to: REMOVED },
    });
    expect([...x.runner.deck].sort()).toEqual([...before.runner.deck].sort());
    expect(x.runner.deck).not.toEqual(before.runner.deck);
  });
});
