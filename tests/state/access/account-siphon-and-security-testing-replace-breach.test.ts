/**
 * Account Siphon and Security Testing both replace the breach of HQ
 * (CR 6.7.4c, 9.9.11, 9.9.11a).
 *
 * - Account Siphon: "Run HQ. If successful, instead of breaching HQ, you may
 *   force the Corp to lose up to 5[credit], then you gain 2[credit] for each
 *   credit lost and take 2 tags."
 * - Security Testing: "When your turn begins, you may choose a server. The
 *   first time each turn you make a successful run on the chosen server,
 *   instead of breaching it, gain 2[credit]."
 * - Desperado: "Gain 1[credit] whenever you make a successful run."
 * - CR 6.7.4c: "If an "If successful" effect gives the Runner an effect they
 *   can optionally carry out instead of breaching, that decision is made at
 *   the time the breach would begin, in step 6.9.5b."
 * - CR 9.9.11a, example: "The Runner chooses HQ with Security Testing when
 *   their turn begins, then plays Account Siphon. ... When step 6.9.5b of
 *   the run becomes imminent, the Runner must choose to apply either the
 *   replacement effect from Security Testing or the one from Account
 *   Siphon. Since neither effect creates a new instance of breaching the
 *   server, the effect not chosen to apply first has nothing to replace and
 *   does not apply."
 * - CR 6.9.5a: "The run is declared successful. Conditions related to a
 *   successful run are met." That is before 6.9.5b, so Desperado's gain
 *   comes before the choice.
 *
 * HQ holds only agendas, so a breach of HQ would steal one. Every game is
 * set up by legal actions (tests/helpers/game.ts).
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
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Take the passive step (access the first card offered, steal, finish,
 * continue, pass; the lone "breach" step) until a choice opens or the run
 * ends. Test-local: no shared helper answers the breach step and stops at
 * the next choice.
 */
function walk(s: GameState): GameState {
  for (let i = 0; i < 60 && s.run; i++) {
    if (s.pendingChoice) {
      const ids = s.pendingChoice.options.map((o) => o.id);
      if (ids.join() !== "breach") return s;
      s = step(s, { type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

/** The option of the open choice whose label names `title`. */
function optionNaming(s: GameState, title: string): string {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(title));
  if (!option) {
    throw new Error(
      `no option naming ${title}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(", ")}`,
    );
  }
  return option.id;
}

interface AtChoice {
  /** At the first choice of the Runner's Success Phase after the breach step. */
  s: GameState;
  /** The Runner's and the Corp's credits as the run began. */
  runnerAtRun: number;
  corpAtRun: number;
}

/**
 * Turn 1: the Runner installs Security Testing and Desperado. Turn 2: the
 * Runner chooses HQ with Security Testing, plays Account Siphon on HQ
 * (which no ice protects), and the run reaches the breach step.
 */
function siphonRunToChoice(): AtChoice {
  let s = newGame({
    hq: ["breaking-news"],
    rd: ["breaking-news", "breaking-news"],
    grip: ["security-testing", "desperado", "account-siphon"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "security-testing-1");
  s = runnerInstall(s, "desperado-1");
  s = endTurn(s);
  // The Corp's turn, then on to the Runner's turn-begin choice.
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, () => false);
  expect(s.pendingChoice?.sourceId).toBe("security-testing-1");
  s = act(s, { type: "choose_option", optionId: optionNaming(s, "hq") });
  s = toRunnerAction(s);
  expect(s.corp.hand.every((id) => s.cards[id]!.type === "agenda")).toBe(true);
  const runnerAtRun = s.runner.credits;
  const corpAtRun = s.corp.credits;
  s = act(s, {
    type: "play_event",
    cardId: "account-siphon-1",
    serverId: "hq",
  });
  s = walk(s);
  return { s, runnerAtRun, corpAtRun };
}

/** Answer each further choice with its first option and play out the run. */
function finish(s: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    s = walk(s);
    if (!s.run) return s;
    if (s.pendingChoice) {
      s = step(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options[0]!.id,
      });
    }
  }
  return s;
}

describe("Account Siphon and Security Testing both replace the breach of HQ (CR 6.7.4c, 9.9.11a)", () => {
  it("Desperado's successful-run gain resolves before the Runner chooses which replacement applies, and both replacements are offered then (CR 6.9.5a, 6.7.4c, 9.9.11)", () => {
    const { s, runnerAtRun, corpAtRun } = siphonRunToChoice();
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.runner.credits - runnerAtRun).toBe(1);
    expect(s.corp.credits).toBe(corpAtRun);
    expect(s.runner.scoreArea).toEqual([]);
    optionNaming(s, "Account Siphon");
    optionNaming(s, "Security Testing");
  });

  it("choosing Account Siphon: the Corp loses 5, the Runner gains 10 and takes 2 tags, Security Testing gives nothing and HQ is not breached (CR 9.9.11a)", () => {
    const at = siphonRunToChoice();
    let s = step(at.s, {
      type: "choose_option",
      optionId: optionNaming(at.s, "Account Siphon"),
    });
    // The Runner forces the Corp to lose the most: 5 of its credits.
    s = walk(s);
    s = step(s, {
      type: "choose_option",
      optionId: optionNaming(s, "loses 5"),
    });
    s = finish(s);
    expect(s.run).toBeNull();
    expect(s.corp.credits - at.corpAtRun).toBe(-5);
    // 1 from Desperado and 10 from Account Siphon.
    expect(s.runner.credits - at.runnerAtRun).toBe(11);
    expect(s.runner.tags).toBe(2);
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("choosing Security Testing: the Runner gains 2, Account Siphon does nothing and HQ is not breached (CR 9.9.11a)", () => {
    const at = siphonRunToChoice();
    let s = step(at.s, {
      type: "choose_option",
      optionId: optionNaming(at.s, "Security Testing"),
    });
    s = finish(s);
    expect(s.run).toBeNull();
    expect(s.corp.credits).toBe(at.corpAtRun);
    // 1 from Desperado and 2 from Security Testing.
    expect(s.runner.credits - at.runnerAtRun).toBe(3);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.scoreArea).toEqual([]);
  });
});
