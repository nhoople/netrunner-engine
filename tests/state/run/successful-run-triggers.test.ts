/**
 * Abilities that trigger on a successful run or when one ends
 * (TL-backfill-6), written from the Comprehensive Rules and the printed
 * text alone.
 *
 * - CR 9.6.6: "Trigger conditions look for an instantaneous change in the
 *   game state. The next checkpoint after that change takes place marks an
 *   instance of the ability as pending for each occurrence of the change
 *   that was looked for." One successful run is one occurrence.
 * - CR 6.9.6d: "The Run Ends Phase and the run as a whole are both
 *   complete."
 * - CR 7.3.5: the random access limit is determined before the Runner
 *   begins accessing cards and does not change for the rest of the breach;
 *   7.3.5b: "access additional cards" increases it, at the beginning of the
 *   breach.
 *
 * Each game is set up by legal actions (tests/helpers/game.ts). R&D is
 * stacked with Hostile Takeovers (1 agenda point each), so each card the
 * Runner accesses in R&D is stolen (CR 7.2.3) and shows in their score area.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SIX_AGENDAS = [
  "hostile-takeover",
  "hostile-takeover",
  "hostile-takeover",
  "hostile-takeover",
  "hostile-takeover",
  "hostile-takeover",
];

/**
 * The Runner's first action, with R&D topped by Hostile Takeovers (the
 * Corp drew the first one into HQ on turn 1).
 */
function agendasOnRd(grip: readonly string[]): GameState {
  const s = newGame({ rd: SIX_AGENDAS, grip });
  return toRunnerAction(endTurn(s));
}

/** Answer the open choice with `optionId`, which must be one of its options. */
function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

/** The open choice's source and option ids, or null. */
function openChoice(s: GameState) {
  const choice = s.pendingChoice;
  return choice
    ? { sourceId: choice.sourceId, options: choice.options.map((o) => o.id) }
    : null;
}

describe("Psych Mike: the first successful R&D run each turn gains 1 credit per access in R&D (CR 6.9.6d; Psych Mike ruling)", () => {
  /** Psych Mike installed, The Maker's Eye played on R&D and run to its end. */
  function makersEyeRun(): GameState {
    let s = agendasOnRd(["psych-mike", "the-makers-eye"]);
    s = runnerInstall(s, "psych-mike-1");
    s = act(s, {
      type: "play_event",
      cardId: "the-makers-eye-1",
      serverId: "rd",
    });
    return passRun(s);
  }

  it("a successful R&D run with The Maker's Eye accesses 3 cards, and Psych Mike gains exactly 3 credits when it ends (CR 6.9.6d)", () => {
    const s = makersEyeRun();
    // "Run R&D. If successful, access 2 additional cards": three accesses.
    expect(s.runner.scoreArea).toHaveLength(3);
    expect(openChoice(s)?.sourceId).toBe("psych-mike-1");
    const before = snapshot(s);
    const after = choose(s, "gain");
    expectStateDelta(before, after, { "runner.credits": 3 });
  });

  it("a second successful R&D run in the same turn gains nothing from Psych Mike (CR 9.6.6: only the first each turn)", () => {
    let s = choose(makersEyeRun(), "gain");
    s = toRunnerAction(s);
    const credits = s.runner.credits;
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = passRun(s);
    // The run was successful: it accessed (and stole) one more agenda.
    expect(s.runner.scoreArea).toHaveLength(4);
    expect(openChoice(s)).toBeNull();
    expect(s.runner.credits).toBe(credits);
  });
});

describe("one successful run triggers Hokusai Grid and Giordano Memorial Field once each (CR 9.6.6)", () => {
  it("Hokusai Grid does exactly 1 net damage on a successful run on its server (CR 9.6.6, 10.4.2a)", () => {
    let s = newGame({
      hq: ["hokusai-grid"],
      rd: ["hedge-fund"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "hokusai-grid-1", { root: "hq" });
    s = rez(s, "hokusai-grid-1");
    s = toRunnerAction(endTurn(s));
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    expect(s.run).toBeNull();
    // Net damage trashes one random card from the grip (CR 10.4.2a) for
    // each point: one point, one card.
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expect(s.runner.discardPile).toHaveLength(1);
  });

  it("Giordano Memorial Field asks the Runner once per successful run on its server: paying 2 credits for the one agenda scored lets the run go on to the breach (CR 9.6.6, 6.9.5b)", () => {
    let s = newGame({
      hq: ["hostile-takeover", "giordano-memorial-field"],
      rd: ["hostile-takeover"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = corpInstall(s, "giordano-memorial-field-1", { root: "hq" });
    s = rez(s, "giordano-memorial-field-1");
    s = toRunnerAction(endTurn(s));
    // The Runner steals the agenda in the remote: one agenda in their score
    // area.
    s = passRun(act(s, { type: "basic_run", serverId: remote }));
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    s = toRunnerAction(s);
    const credits = s.runner.credits;

    s = passRun(act(s, { type: "basic_run", serverId: "hq" }));
    let asked = 0;
    while (s.pendingChoice) {
      expect(s.pendingChoice.sourceId).toBe("giordano-memorial-field-1");
      asked += 1;
      if (asked > 3) break;
      // "unless they pay 2[credit] for each agenda in their score area": pay.
      const pay = s.pendingChoice.options.find((o) => /pay/i.test(o.label));
      if (!pay) throw new Error("Giordano Memorial Field offered no payment");
      s = choose(s, pay.id);
      if (s.run) s = passRun(s);
    }
    expect(asked).toBe(1);
    expect(s.run).toBeNull();
    expect(s.runner.credits).toBe(credits - 2);
    // The run went on: HQ was breached and its agenda stolen.
    expect(s.runner.scoreArea).toEqual([
      "hostile-takeover-1",
      "hostile-takeover-2",
    ]);
  });
});

describe("Conduit: the counter is placed when the R&D run ends, and X is read as the breach begins (CR 7.3.5, 7.3.5b; Conduit rulings)", () => {
  /** Conduit installed, at the Runner's next action. */
  function withConduit(): GameState {
    let s = agendasOnRd(["conduit"]);
    s = runnerInstall(s, "conduit-1");
    return toRunnerAction(s);
  }

  const conduitRun: Action = {
    type: "use_paid_ability",
    cardId: "conduit-1",
    abilityId: "run-rd",
    serverId: "rd",
  };

  function useConduit(s: GameState): GameState {
    expect(
      legalActions(s).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "conduit-1",
      ),
    ).toBe(true);
    return passRun(act(s, conduitRun));
  }

  it("a Conduit run with no counters accesses 1 card; the counter is offered only after the run ends and does not add to that run's accesses (CR 7.3.5; Conduit rulings 1 and 3)", () => {
    const s = useConduit(withConduit());
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toHaveLength(1);
    expect(openChoice(s)?.sourceId).toBe("conduit-1");
    const before = snapshot(s);
    const after = choose(s, "virus");
    expectStateDelta(before, after, {
      "cards.conduit-1.virusCounters": { to: 1 },
    });
    // Placing the counter after the run accesses nothing more.
    expect(after.runner.scoreArea).toHaveLength(1);
  });

  it("a Conduit run with 1 virus counter accesses 1 additional card: 2 in all (CR 7.3.5b)", () => {
    let s = useConduit(withConduit());
    s = toRunnerAction(choose(s, "virus"));
    expect(s.runner.scoreArea).toHaveLength(1);
    s = useConduit(s);
    expect(s.runner.scoreArea).toHaveLength(3);
  });
});

describe("Light the Fire!: when the run is successful, the cards in the root of the attacked server are trashed (CR 6.9.5a; Light the Fire! rulings)", () => {
  it("the agenda in the root of the remote is trashed, not stolen: nothing is left to access when the Runner breaches (CR 6.9.5a, 6.9.5b)", () => {
    let s = newGame({
      hq: ["hostile-takeover"],
      rd: ["hedge-fund"],
      grip: ["light-the-fire", "sure-gamble"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(endTurn(s));
    s = toRunnerAction(runnerInstall(s, "light-the-fire-1"));
    s = act(s, {
      type: "use_paid_ability",
      cardId: "light-the-fire-1",
      abilityId: "ltf-run",
      serverId: remote,
    });
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).toEqual([]);
  });
});
