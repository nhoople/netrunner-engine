/**
 * Losing credits (CR 1.10.3b): only from the credit pool, never more than are
 * there, and not the same thing as paying (CR 1.10.3c).
 *
 * Set directly: the cards in play are put where they are with putCard, and
 * the pools are set to numbers that tell the cases apart, since how they got
 * there is not what these tests are about.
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
import type { Action, GameState } from "../../../src/index.js";
import { noteCorpAbilityCausedRunnerCreditLossOrSpend } from "../../../src/state/keywordsAndCredits/corpCausedCreditLoss.js";
import { loseCredits } from "../../../src/state/keywordsAndCredits/spendCredits.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  payWith,
  play,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const pools = (s: GameState) => ({
  corp: s.corp.credits,
  runner: s.runner.credits,
});

function putRezzed(s: GameState, defId: string, zone: "hq" | "rd" | string) {
  const card = putCard(s, defId, `server:${zone}:root`, { id: `${defId}-1` });
  card.rezzed = true;
  card.faceup = true;
}

describe("Ixodidae: the Runner gains 1 when the Corp loses credits (CR 1.10.3b)", () => {
  /** The Corp installs a card in a new server with Hijacked Router in play: it loses 1. */
  function newServer(
    corp: number,
    change: (s: GameState) => void = () => {},
  ): { corp: number; runner: number } {
    const s = newGame({ hq: ["pad-campaign"] });
    putCard(s, "hijacked-router", "runner:installed", { id: "router" });
    putCard(s, "ixodidae", "runner:installed", { id: "ixodidae" });
    s.corp.credits = corp;
    s.runner.credits = 3;
    change(s);
    return pools(corpInstall(s, "pad-campaign-1", "new"));
  }

  it("when Hijacked Router makes the Corp lose 1 for a new server", () => {
    expect(newServer(5)).toEqual({ corp: 4, runner: 4 });
  });

  it("not when the Corp has no credits to lose", () => {
    expect(newServer(0)).toEqual({ corp: 0, runner: 3 });
  });

  it("not while Ixodidae is facedown (CR 8.1.4a)", () => {
    expect(
      newServer(5, (s) => {
        s.cards["ixodidae"]!.faceup = false;
      }),
    ).toEqual({ corp: 4, runner: 3 });
  });

  it("not when the Corp pays to rez a card (CR 1.10.3c)", () => {
    const s = newGame({ hq: ["ice-wall"] });
    const remote = newRemote(s);
    putCard(s, "pad-campaign", `server:${remote}:root`, { id: "pad" });
    putCard(s, "ixodidae", "runner:installed", { id: "ixodidae" });
    const before = pools(s);
    const cost = s.cards["pad"]!.rezCost!;
    expect(cost).toBeGreaterThan(0);
    expect(
      pools(rez(corpInstall(s, "ice-wall-1", { ice: "rd" }), "pad")),
    ).toEqual({
      corp: before.corp - cost,
      runner: before.runner,
    });
  });
});

describe('Corporate "Grant": the first card the Runner installs each turn makes the Corp lose 1 (CR 1.10.3b)', () => {
  it("the first and not the second, and Ixodidae gains for it", () => {
    let s = newGame({
      grip: ["corporate-grant", "ixodidae", "corroder", "mimic"],
    });
    s = play(toRunnerAction(endTurn(s)), "corporate-grant-1");
    s.corp.credits = 5;
    s.runner.credits = 10;
    // The loss follows the install, so Ixodidae is there to see it.
    s = runnerInstall(s, "ixodidae-1");
    expect(pools(s)).toEqual({ corp: 4, runner: 10 });
    s = runnerInstall(s, "corroder-1");
    expect(pools(s)).toEqual({ corp: 4, runner: 8 });
  });
});

describe("Spark Agency: the first advertisement rezzed each turn makes the Runner lose 1 (CR 1.10.3b)", () => {
  /**
   * A run against Spark Agency with two facedown PAD Campaigns: by `event`,
   * or by the basic action. The Corp may rez them during it.
   */
  function spark(event?: string): GameState {
    let s = toRunnerAction(
      newGame({
        corpIdentity: "spark-agency-worldswide-reach",
        grip: event ? [event] : [],
      }),
    );
    for (const id of ["pad-1", "pad-2"]) {
      putCard(s, "pad-campaign", `server:${newRemote(s)}:root`, { id });
    }
    s.corp.credits = 10;
    s = event
      ? act(s, { type: "play_event", cardId: `${event}-1`, serverId: "hq" })
      : act(s, { type: "basic_run", serverId: "hq" });
    return s;
  }
  const rezPad = (s: GameState, n: 1 | 2) => {
    const pad = { type: "rez_asset", cardId: `pad-${n}` } as const;
    const offered = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "rez_asset" && a.cardId === pad.cardId,
      );
    return act(walk(s, offered), pad);
  };

  it("from the pool, and only for the first one", () => {
    let s = spark();
    s.runner.credits = 3;
    s = rezPad(s, 1);
    expect(s.runner.credits).toBe(2);
    s = rezPad(s, 2);
    expect(s.runner.credits).toBe(2);
  });

  it("nothing from an empty pool", () => {
    const s = spark();
    s.runner.credits = 0;
    expect(rezPad(s, 1).runner.credits).toBe(0);
  });

  it("never from a card's credits (CR 1.10.3b)", () => {
    const s = spark();
    putCard(s, "net-mercur", "runner:installed", { id: "mercur" });
    s.cards["mercur"]!.hostedCredits = 2;
    s.runner.credits = 0;
    const after = rezPad(s, 1);
    expect(after.pendingChoice ?? null).toBeNull();
    expect(after.cards["mercur"]!.hostedCredits).toBe(2);
  });

  it("the last credit of the pool lost is what Order of Sol waits for", () => {
    const s = spark();
    putCard(s, "order-of-sol", "runner:installed", { id: "sol" });
    s.runner.credits = 1;
    expect(rezPad(s, 1).runner.credits).toBe(1);
    const two = spark();
    putCard(two, "order-of-sol", "runner:installed", { id: "sol" });
    two.runner.credits = 2;
    expect(rezPad(two, 1).runner.credits).toBe(1);
  });

  it("Stimhack's credits are in the pool, so the Runner says which are lost (CR 1.2.1, 1.14.5)", () => {
    let s = spark("stimhack");
    s.runner.credits = 3;
    s = rezPad(s, 1);
    expect({
      who: s.pendingChoice?.chooser,
      prompt: s.pendingChoice?.prompt,
      labels: s.pendingChoice?.options.map((o) => o.label),
    }).toEqual({
      who: "runner",
      prompt: "Losing 1[credit]: choose how many come from Stimhack.",
      labels: ["0 from Stimhack", "1 from Stimhack"],
    });
    const left = (x: GameState) => [x.runner.credits, x.run!.eventCredits];
    expect(left(payWith(s, 0))).toEqual([2, 9]);
    expect(left(payWith(s, 1))).toEqual([3, 8]);
  });

  it("the Corp never loses Stimhack's credits, which are the Runner's (CR 1.10.3b)", () => {
    const s = spark("stimhack");
    s.corp.credits = 1;
    loseCredits(s, "corp", 2);
    expect([s.corp.credits, s.run!.eventCredits]).toEqual([0, 9]);
  });

  it("while Aircheck is active the Runner loses none (Aircheck's text, CR 1.2.1)", () => {
    let s = spark("aircheck");
    s.runner.credits = 3;
    s = rezPad(s, 1);
    expect([s.runner.credits, s.run!.eventCredits]).toEqual([3, 4]);
  });

  it("while Aircheck is active the Corp still loses its credits", () => {
    const s = spark("aircheck");
    s.corp.credits = 3;
    loseCredits(s, "corp", 2);
    expect(s.corp.credits).toBe(1);
  });
});

describe("GameNET: a Corp card that makes the Runner lose credits during a run (CR 9.3.7c)", () => {
  /** A run on HQ against GameNET; a card there makes the Runner lose 1. */
  function lost(causedBy: string): number {
    let s = toRunnerAction(
      newGame({ corpIdentity: "gamenet-where-dreams-are-real" }),
    );
    putRezzed(s, "pad-campaign", newRemote(s));
    putCard(s, "corroder", "runner:installed");
    s = act(s, { type: "basic_run", serverId: "hq" });
    const before = s.corp.credits;
    loseCredits(s, "runner", 1, causedBy);
    return s.corp.credits - before;
  }

  it("gains the Corp 1", () => {
    expect(lost("pad-campaign-1")).toBe(1);
  });

  it("nothing when a Runner card caused the loss", () => {
    expect(lost("corroder-1")).toBe(0);
  });

  it("nothing for a loss of 0", () => {
    let s = toRunnerAction(
      newGame({ corpIdentity: "gamenet-where-dreams-are-real" }),
    );
    putRezzed(s, "pad-campaign", newRemote(s));
    s = act(s, { type: "basic_run", serverId: "hq" });
    const before = s.corp.credits;
    noteCorpAbilityCausedRunnerCreditLossOrSpend(s, 0, "pad-campaign-1");
    expect(s.corp.credits).toBe(before);
    noteCorpAbilityCausedRunnerCreditLossOrSpend(s, 1, "pad-campaign-1");
    expect(s.corp.credits).toBe(before + 1);
  });

  it("nothing when Closed Accounts takes the Runner's credits outside a run (CR 1.16.2b)", () => {
    let s = newGame({
      corpIdentity: "gamenet-where-dreams-are-real",
      hq: ["closed-accounts"],
    });
    s.runner.tags = 1; // Its source is not the subject.
    const before = s.corp.credits;
    s = play(s, "closed-accounts-1");
    expect(s.runner.credits).toBe(0);
    expect(s.corp.credits).toBe(
      before - s.cards["closed-accounts-1"]!.playCost!,
    );
  });
});

describe("Heinlein Grid: a click lost or spent during a run on its server costs the Runner the whole pool (CR 1.10.3b, 1.11.3b)", () => {
  /** Encounter Markus 1.0 on HQ, with a rezzed Heinlein Grid in `gridOn`, and lose a click to break. */
  function breakMarkus(
    gridOn: "hq" | "rd",
    change: (s: GameState) => void = () => {},
  ): GameState {
    return breakWithClicks("markus-1-0", 1, gridOn, change, {
      type: "break_bioroid_subroutine",
      subIndex: 0,
    });
  }

  function breakWithClicks(
    ice: string,
    clicksLost: number,
    gridOn: "hq" | "rd",
    change: (s: GameState) => void,
    breaking: Action,
  ): GameState {
    let s = newGame({ hq: [ice] });
    s = toRunnerAction(endTurn(corpInstall(s, `${ice}-1`, { ice: "hq" })));
    putRezzed(s, "heinlein-grid", gridOn);
    s.corp.credits = 10;
    change(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
    s.runner.credits = 7;
    const clicks = s.runner.clicks;
    // Applied directly: the engine takes the one-step form without listing it.
    const broken = applyAction(s, breaking);
    if (!broken.ok) throw new Error(broken.error);
    s = broken.state;
    expect(s.runner.clicks).toBe(clicks - clicksLost);
    return s;
  }

  it("breaking a bioroid's subroutine with a click", () => {
    expect(pools(breakMarkus("hq")).runner).toBe(0);
  });

  it("breaking its chosen subroutines in one step", () => {
    // Eli 2.0: lose 2 clicks to break up to 2 subroutines.
    const s = breakWithClicks("eli-2-0", 2, "hq", () => {}, {
      type: "break_bioroid_subroutines",
      subIndexes: [0, 1],
    });
    expect(pools(s).runner).toBe(0);
  });

  it("not when the grid is in another server", () => {
    expect(pools(breakMarkus("rd")).runner).toBe(7);
  });

  it("not while the grid is unrezzed (CR 9.1.7)", () => {
    const s = breakMarkus("hq", (x) => {
      x.cards["heinlein-grid-1"]!.rezzed = false;
      x.cards["heinlein-grid-1"]!.faceup = false;
    });
    expect(s.runner.credits).toBe(7);
  });

  it("credits on the Runner's cards stay (CR 1.10.3b)", () => {
    const s = breakMarkus("hq", (x) => {
      putCard(x, "net-mercur", "runner:installed", { id: "mercur" });
      x.cards["mercur"]!.hostedCredits = 2;
    });
    expect([s.runner.credits, s.cards["mercur"]!.hostedCredits]).toEqual([
      0, 2,
    ]);
  });
});
