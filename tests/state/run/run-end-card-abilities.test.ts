/**
 * Cards that act when a run ends, or that start a run, and the game going
 * on after the run (CR 6.9.6, 6.9.6d). Written from the rules and the
 * printed text alone (TL-backfill-6), with each game set up by legal moves
 * (tests/helpers/game.ts):
 * - Boomerang: "[trash]: Break up to 2 subroutines. When this run ends, if
 *   it was successful, you may shuffle 1 copy of Boomerang from your heap
 *   into your stack."
 * - Rigged Results: "Secretly spend up to 2[credit]. The Corp guesses how
 *   much you spent. Reveal spent credits. If the Corp guessed incorrectly,
 *   choose a piece of ice protecting a server and run that server. The
 *   first time during this run you encounter the chosen ice, bypass it."
 * - Window of Opportunity: "Run any server. When that run begins, derez 1
 *   piece of ice protecting that server. When that run ends, the Corp may
 *   rez the ice derezzed this way, ignoring all costs."
 * - Direct Access: "Run any server. When that run ends, you may shuffle
 *   this event into your stack."
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PASSIVE: readonly Action["type"][] = [
  "access_card",
  "finish_access",
  "finish_breach",
  "continue_run",
  "pass_window",
];

/** Take one listed action and keep its events. Throws when it is refused. */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  events.push(...result.events);
  return result.state;
}

/** Answer the open choice with `optionId`, which must be one of its options. */
function choose(s: GameState, optionId: string, events: GameEvent[]) {
  const options = s.pendingChoice?.options.map((o) => o.id) ?? [];
  if (!options.includes(optionId)) {
    throw new Error(`choose: ${optionId} is not among [${options.join(", ")}]`);
  }
  return step(s, { type: "choose_option", optionId }, events);
}

/**
 * Local walker (no shared helper walks a run a card started and keeps its
 * events): every window passed, no jack out, the breach accessed as
 * offered (`answerBreachOnly` answers the hidden breach question), and the
 * Corp rezzes the ice in `rez` on approach. Stops when a choice opens or
 * the Runner is back at their action with no run.
 */
function walk(
  s: GameState,
  events: GameEvent[],
  rez: readonly string[] = [],
): GameState {
  for (let n = 0; n < 200; n++) {
    s = answerBreachOnly(s);
    if (s.pendingChoice || s.done) return s;
    if (!s.run && s.timingKey === "runner.takeAction") return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      PASSIVE.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (!next) {
      throw new Error(
        `walk: no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next, events);
  }
  throw new Error("walk: did not stop");
}

/** Whether the Runner may take basic actions again, with no run (CR 5.7.1, 6.9.6d). */
function runnerMayAct(s: GameState) {
  const legal = legalActions(s);
  return {
    run: s.run,
    pendingChoice: s.pendingChoice,
    activeSide: s.activeSide,
    gainCredit: legal.some((a) => a.type === "basic_gain_credit"),
    draw: legal.some((a) => a.type === "basic_draw"),
  };
}

const MAY_ACT = {
  run: null,
  pendingChoice: null,
  activeSide: "runner",
  gainCredit: true,
  draw: true,
};

const endRuns = (events: readonly GameEvent[]) =>
  events.filter((e) => e.kind === "end_run");

describe("Boomerang shuffles itself into the stack when a successful run ends, and the turn goes on (CR 6.9.6d)", () => {
  it("Boomerang breaks Ice Wall's subroutine, the run on HQ succeeds, Boomerang goes from the heap to the stack, and the Runner takes basic actions again (CR 6.9.6d)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["boomerang"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "boomerang-1");
    // "When you install this hardware, choose 1 installed piece of ice."
    s = act(s, { type: "choose_option", optionId: "chosen-ice:ice-wall-1" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    // The engine offers "Bypass Ice Wall for 1¢" from Boomerang here, which
    // the card does not print; the Runner declines it.
    if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    const events: GameEvent[] = [];
    s = step(
      s,
      {
        type: "use_paid_ability",
        cardId: "boomerang-1",
        abilityId: "boomerang-break",
      },
      events,
    );
    s = walk(s, events);
    const shuffle = s.pendingChoice?.options.find((o) =>
      o.id.includes("boomerang-1"),
    );
    expect(shuffle, "the may-shuffle choice at the run's end").toBeDefined();
    const before = snapshot(s);
    s = choose(s, shuffle!.id, events);
    s = walk(s, events);

    expect(s.runner.discardPile).not.toContain("boomerang-1");
    expect(s.runner.deck).toContain("boomerang-1");
    expect(s.runner.deck.length).toBe(before.runner.deck.length + 1);
    expect(endRuns(events)).toEqual([
      { kind: "end_run", server: "hq", outcome: "successful" },
    ]);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });
});

describe("Rigged Results runs past the chosen ice when the Corp guesses wrong (CR 6.5.8a, 6.9.1)", () => {
  /** The Runner has played Rigged Results with Ice Wall on HQ, and secretly spent 1 credit. */
  function riggedResultsPlayed(): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["rigged-results"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = play(s, "rigged-results-1");
    return act(s, { type: "psi_runner_bid", amount: 1 });
  }

  it("the Corp guesses 0 of 1 spent: the Runner runs HQ, bypasses the rezzed Ice Wall on its first encounter, the run succeeds, and the Runner acts again (CR 6.5.8a, 6.9.1, 6.9.6d)", () => {
    let s = riggedResultsPlayed();
    const events: GameEvent[] = [];
    s = step(s, { type: "psi_corp_bid", amount: 0 }, events);
    // "choose a piece of ice protecting a server and run that server."
    const ice = s.pendingChoice?.options.find((o) =>
      o.id.includes("ice-wall-1"),
    );
    expect(ice, "the choice of ice").toBeDefined();
    s = choose(s, ice!.id, events);
    expect(events).toContainEqual({
      kind: "run_server",
      server: "hq",
      source: "rigged-results-1",
    });
    // The Corp rezzes Ice Wall as the Runner approaches it (CR 6.9.2b).
    s = walk(s, events, ["ice-wall-1"]);
    // The bypass the card makes mandatory, if the engine asks for it.
    while (s.pendingChoice && s.run) {
      const bypass = s.pendingChoice.options.find((o) =>
        o.id.includes("bypass"),
      );
      expect(bypass, "only the bypass is asked during the run").toBeDefined();
      s = choose(s, bypass!.id, events);
      s = walk(s, events, ["ice-wall-1"]);
    }

    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    // Ice Wall's "End the run." never resolved: the run reached the server.
    expect(endRuns(events)).toEqual([
      { kind: "end_run", server: "hq", outcome: "successful" },
    ]);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });

  it("control: the Corp guesses right and no run happens; the Runner acts again (CR 6.9.1)", () => {
    let s = riggedResultsPlayed();
    const events: GameEvent[] = [];
    s = step(s, { type: "psi_corp_bid", amount: 1 }, events);
    s = walk(s, events);
    expect(events.filter((e) => e.kind === "run_server")).toEqual([]);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });
});

describe("Window of Opportunity's run-end rez resolves once and the turn goes on (CR 6.9.6a, 6.9.6d)", () => {
  it("the Corp rezzes the ice Window of Opportunity derezzed, once and for free, the run ends once, and the Runner takes basic actions again (CR 6.9.6d)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["window-of-opportunity"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // A first run, in which the Corp rezzes Ice Wall and it ends the run.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);

    const events: GameEvent[] = [];
    s = act(s, {
      type: "play_event",
      cardId: "window-of-opportunity-1",
      serverId: "hq",
    });
    // "You may install 1 program or piece of hardware from your grip."
    s = choose(s, "decline", events);
    // A choice of the ice to derez, if the engine asks for one.
    if (s.pendingChoice && s.run) {
      const derez = s.pendingChoice.options.find((o) =>
        o.id.includes("ice-wall-1"),
      );
      expect(derez, "the derez choice names Ice Wall").toBeDefined();
      s = choose(s, derez!.id, events);
    }
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    // The Corp does not rez Ice Wall on approach: the Runner passes it.
    s = walk(s, events);
    const rezIt = s.pendingChoice?.options.find(
      (o) => o.id.includes("ice-wall-1") && !o.id.includes("decline"),
    );
    expect(rezIt, "the Corp's rez choice at the run's end").toBeDefined();
    const before = snapshot(s);
    s = choose(s, rezIt!.id, events);
    s = walk(s, events);

    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    // "ignoring all costs"
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(
      events.filter((e) => e.kind === "rez_card" && e.card === "ice-wall-1"),
    ).toEqual([
      { kind: "rez_card", card: "ice-wall-1", by: "ability", paid: null },
    ]);
    expect(endRuns(events)).toEqual([
      { kind: "end_run", server: "hq", outcome: "successful" },
    ]);
    expect(s.runner.discardPile).toContain("window-of-opportunity-1");
    // Two clicks spent: the first run and Window of Opportunity.
    expect(s.runner.clicks).toBe(2);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });
});

describe("Direct Access shuffles itself into the stack from the play area when its run ends (CR 8.6.5, 8.6.6a)", () => {
  /** Direct Access played on HQ and its run walked to its end. */
  function directAccessRunEnded(events: GameEvent[]): GameState {
    let s = toRunnerAction(endTurn(newGame({ grip: ["direct-access"] })));
    s = step(
      s,
      { type: "play_event", cardId: "direct-access-1", serverId: "hq" },
      events,
    );
    return walk(s, events);
  }

  it("the Runner shuffles Direct Access into the stack: it is in the stack, not the heap, the stack is one card larger, and it was never trashed (CR 8.6.5, 8.6.6a, 1.2.1)", () => {
    const events: GameEvent[] = [];
    const deckBefore = toRunnerAction(
      endTurn(newGame({ grip: ["direct-access"] })),
    ).runner.deck.length;
    let s = directAccessRunEnded(events);
    const shuffle = s.pendingChoice?.options.find(
      (o) => o.id.includes("direct-access-1") && !o.id.includes("decline"),
    );
    expect(shuffle, "the may-shuffle choice at the run's end").toBeDefined();
    s = choose(s, shuffle!.id, events);
    s = walk(s, events);

    expect(s.runner.discardPile).not.toContain("direct-access-1");
    expect(s.runner.deck).toContain("direct-access-1");
    expect(s.runner.deck.length).toBe(deckBefore + 1);
    expect(
      events.filter(
        (e) => e.kind === "trash_card" && e.card === "direct-access-1",
      ),
    ).toEqual([]);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });

  it("control: the Runner declines, and Direct Access is trashed to the heap once it has resolved (CR 8.6.7g)", () => {
    const events: GameEvent[] = [];
    const deckBefore = toRunnerAction(
      endTurn(newGame({ grip: ["direct-access"] })),
    ).runner.deck.length;
    let s = directAccessRunEnded(events);
    const decline = s.pendingChoice?.options.find((o) =>
      o.id.includes("decline"),
    );
    expect(decline, "the decline option").toBeDefined();
    s = choose(s, decline!.id, events);
    s = walk(s, events);

    expect(s.runner.discardPile).toContain("direct-access-1");
    expect(s.runner.deck).not.toContain("direct-access-1");
    expect(s.runner.deck.length).toBe(deckBefore);
    expect(runnerMayAct(s)).toEqual(MAY_ACT);
  });
});
