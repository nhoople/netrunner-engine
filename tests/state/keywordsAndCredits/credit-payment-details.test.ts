/**
 * Smaller points of paying and holding credits: what a trace's or a guess's
 * payment is called, whose empty pool Order of Sol watches, and what an
 * effect offers when a payment cannot be made (CR 1.10, 1.16).
 *
 * Set directly: both pools, bad publicity, tags and the credits on Net
 * Mercur, since how they got there is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
} from "../../../src/index.js";
import type { Effect, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  payWith,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const offered = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** The state after `effect` resolves for the card `sourceId`. */
function resolve(s: GameState, sourceId: string, effect: Effect): GameState {
  const r = evalEffect({ state: s, sourceId }, effect);
  if (!r.ok) throw new Error(r.error);
  return s;
}

/** The Runner's action phase with `cards` installed and both pools set. */
function board(corp: number, runner: number, ...cards: string[]): GameState {
  const s = toRunnerAction(endTurn(newGame({})));
  for (const id of cards) putCard(s, id, "runner:installed", { id });
  s.corp.credits = corp;
  s.runner.credits = runner;
  return s;
}

describe("what the credit question says a payment is for (CR 1.10.3c)", () => {
  it("a trace, when Net Mercur's credit may pay for the link (CR 10.8.3)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["net-mercur"] });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s = runnerInstall(s, "net-mercur-1");
    putCard(s, "security-nexus", "runner:installed", { id: "nexus" });
    s.runner.credits = 5;
    s.cards["net-mercur-1"]!.hostedCredits = 1;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, { type: "choose_option", optionId: "nexus-trace" });
    s = act(s, { type: "boost_trace", credits: 0 });
    s = act(s, { type: "spend_link", amount: 1 });
    expect(s.pendingChoice?.prompt).toBe(
      "Paying 1[credit] for the trace: choose how many come from Net Mercur.",
    );
    s = payWith(s, 1);
    expect(s.cards["net-mercur-1"]!.hostedCredits ?? 0).toBe(0);
  });

  it("a cost, when the Runner pays for the other player's card: Pop-up Window (CR 1.16.1)", () => {
    let s = newGame({ hq: ["pop-up-window"], grip: ["net-mercur"] });
    s = endTurn(corpInstall(s, "pop-up-window-1", { ice: "hq" }));
    s = runnerInstall(s, "net-mercur-1");
    s.runner.credits = 5;
    s.cards["net-mercur-1"]!.hostedCredits = 1;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["pop-up-window-1"] });
    s = passRun(s);
    const pay = s.pendingChoice!.options.find((o) => /pay/i.test(o.label));
    s = act(s, { type: "choose_option", optionId: pay!.id });
    expect(s.pendingChoice?.prompt).toBe(
      "Paying 1[credit] for a cost: choose how many come from Net Mercur.",
    );
    s = payWith(s, 1);
    expect(s.runner.credits).toBe(5);
    expect(s.run).not.toBeNull();
  });

  it.each([
    ["push-your-luck", "spend_push_your_luck_secret_guess", 3, 0, "even"],
    ["push-your-luck", "spend_push_your_luck_secret_guess", 2, 1, "odd"],
    ["rigged-results", "spend_rigged_results_secret_guess", 2, 1, "1"],
  ] as const)(
    "%s (%s): the Runner's bid of %i, with the Corp's guess of %i named as %s (CR 10.14.4c)",
    (card, kind, bid, guess, named) => {
      let s = board(5, 5, "net-mercur");
      s.cards["net-mercur"]!.hostedCredits = 1;
      putCard(s, card, "runner:play-area", { id: card });
      resolve(s, card, { op: "do", action: { kind } } as Effect);
      s = act(s, { type: "psi_runner_bid", amount: bid });
      s = act(s, { type: "psi_corp_bid", amount: guess });
      expect(s.pendingChoice?.prompt).toBe(
        `Paying ${bid}[credit] for the psi game (Runner bid ${bid}, Corp guessed ${named}): choose how many come from Net Mercur.`,
      );
    },
  );
});

describe("whose credits are compared or counted", () => {
  const gainIf = (op: string, side: string): Effect =>
    ({
      op: "if",
      cond: { op, side },
      then: { op: "do", action: { kind: "gain_clicks", side, amount: 1 } },
    }) as Effect;

  it.each([
    ["runner", 4, 5, 1],
    ["runner", 5, 4, 0],
    ["runner", 5, 5, 0],
    ["corp", 5, 4, 1],
    ["corp", 4, 5, 0],
  ] as const)(
    "the %s has more credits than the other player: Corp %i, Runner %i (CR 1.10.2)",
    (side, corp, runner, clicks) => {
      const s = board(corp, runner);
      putCard(s, "ice-wall", "corp:hq", { id: "source" });
      const before = s[side].clicks;
      resolve(s, "source", gainIf("credits_gt_other_side", side));
      expect(s[side].clicks - before).toBe(clicks);
    },
  );

  it("Sealed Vault with Order of Sol: the Corp storing credits does not empty the Runner's pool, already at 0 (CR 1.10.2)", () => {
    let s = board(6, 0, "order-of-sol");
    putCard(s, "sealed-vault", `server:${newRemote(s)}:root`, { id: "vault" });
    s.cards["vault"]!.rezzed = true;
    resolve(s, "vault", {
      op: "do",
      action: { kind: "sealed_vault_store_from_pool" },
    } as Effect);
    s = act(s, { type: "choose_option", optionId: "sealed-store:2" });
    expect(s.corp.credits).toBe(4);
    // Order of Sol gains its credit at the next checkpoint, if it fires.
    s = act(s, { type: "basic_draw" });
    expect(s.runner.credits).toBe(0);
  });
});

describe("what is offered when a payment cannot be made (CR 1.16.1)", () => {
  const pay3 = {
    op: "seq",
    effects: [
      {
        op: "do",
        action: { kind: "lose_credits", side: "corp", amount: 3 },
      },
      { op: "do", action: { kind: "gain_clicks", side: "corp", amount: 1 } },
    ],
  };
  /** The ids offered to a Corp with `credits`, whose option pays 3 only if they have `min`. */
  function offeredWith(credits: number, min: number): string[] | undefined {
    const s = board(credits, 5);
    putCard(s, "ice-wall", "corp:hq", { id: "source" });
    resolve(s, "source", {
      op: "choose",
      chooser: "corp",
      options: [
        {
          id: "pay",
          label: "Pay",
          effect: {
            op: "if",
            cond: { op: "credits_gte", side: "corp", amount: min },
            then: pay3,
          },
        },
        {
          id: "gain",
          label: "Gain",
          effect: {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 1 },
          },
        },
      ],
    } as Effect);
    return offered(s);
  }

  it("an option that would ask for 3 credits is left out when the Corp has 2", () => {
    expect(offeredWith(2, 1)).toEqual(["gain"]);
    expect(offeredWith(3, 1)).toEqual(["pay", "gain"]);
  });

  it("an option whose condition is not met asks for no payment, so it stays", () => {
    expect(offeredWith(2, 9)).toEqual(["pay", "gain"]);
  });

  // Femme Fatale's chosen ice is set directly.
  it.each([
    [0, 1],
    [2, 0],
  ])(
    "Femme Fatale on Thoth with %i credits: tags already given when the encounter can be answered: %i (CR 6.5.8a, 9.2.8f)",
    (credits, tags) => {
      let s = newGame({ hq: ["thoth"] });
      s = toRunnerAction(endTurn(corpInstall(s, "thoth-1", { ice: "rd" })));
      putCard(s, "femme-fatale", "runner:installed", { id: "femme" });
      s.cards["femme"]!.chosenIceId = "thoth-1";
      s.runner.credits = credits;
      s.corp.credits = 7;
      s = startRun(s, "rd", "encounter_ice", 0, { rez: ["thoth-1"] });
      expect(s.runner.tags).toBe(tags);
    },
  );
});
