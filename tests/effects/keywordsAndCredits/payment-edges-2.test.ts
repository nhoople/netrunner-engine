/**
 * Payments and credit comparisons at their edges, continued: costs a card
 * charges for its own effect, bids and traces paid from cards, and effects
 * that read or move the credit pools. The cards are put in place and the
 * credits set directly; each effect then runs through the engine's own code.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  fx,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { act, newGame } from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import {
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A game with `corp` and `runner` credits in the pools. */
function game(corp: number, runner: number, corpIdentity?: string): GameState {
  const s = newGame({
    corpIdentity: corpIdentity ?? "weyland-consortium-building-a-better-world",
  });
  s.corp.credits = corp;
  s.runner.credits = runner;
  return s;
}

const run = (s: GameState, sourceId: string, effect: Effect) =>
  evalEffect({ state: s, sourceId }, effect);

const offered = (s: GameState) =>
  s.pendingChoice && {
    who: s.pendingChoice.chooser,
    options: s.pendingChoice.options.map((o) => o.id),
  };

const pools = (s: GameState) => [s.corp.credits, s.runner.credits];

/** The amounts of one kind of bid or boost that are legal now. */
const amounts = (s: GameState, type: "boost_trace" | "spend_link") =>
  legalActions(s).flatMap((a) =>
    a.type === "boost_trace" && type === a.type
      ? [a.credits]
      : a.type === "spend_link" && type === a.type
        ? [a.amount]
        : [],
  );

/** The Runner encounters the ice on HQ, with cards installed. */
function encounter(
  iceDef: string,
  credits: [corp: number, runner: number],
  installed: string[] = [],
  corpRoot: string[] = [],
): GameState {
  const s = playToRunnerAction(
    newGame({ corpIdentity: "weyland-consortium-building-a-better-world" }),
  );
  const ice = putCard(s, iceDef, "server:hq:ice", { id: "the-ice" });
  ice.rezzed = true;
  ice.faceup = true;
  for (const defId of installed)
    putCard(s, defId, "runner:installed", { id: defId });
  for (const defId of corpRoot) {
    const card = putCard(s, defId, "server:hq:root", { id: defId });
    card.rezzed = true;
    card.faceup = true;
  }
  [s.corp.credits, s.runner.credits] = credits;
  return startRunAt(s, "hq", "encounter_ice", 0);
}

describe("A cost inside an effect (CR 1.16.1)", () => {
  it.each([
    [2, false, [5, 2]],
    [3, true, [5, 0]],
  ])(
    "Tollbooth: with %i credits the run goes on: %s",
    (credits, goesOn, after) => {
      const s = encounter("enigma", [5, credits]);
      const id = putCard(s, "tollbooth", "server:hq:ice", { id: "toll" }).id;
      run(
        s,
        id,
        fx.do({ kind: "pay_credits_or_etr", side: "runner", amount: 3 }),
      );
      expect(pools(s)).toEqual(after);
      expect(s.run?.endedTheRun ?? s.run === null).toBe(!goesOn);
    },
  );

  it.each([
    [0, undefined, 0],
    [1, "the-ice", 0],
  ])(
    "Sisyphus Protocol: with %i credits the Runner encounters again: %s",
    (credits, again, left) => {
      // The Runner passes a rezzed sentry, so the scored agenda triggers.
      let s = encounter("hunter", [credits, 5]);
      const id = putCard(s, "sisyphus-protocol", "corp:score").id;
      s = walk(s, (x) => x.pendingChoice?.sourceId === id);
      const pay = { kind: "pay_credits_reencounter_passed_ice", credits: 1 };
      s.pendingChoice = null;
      expect(run(s, id, fx.do(pay as never)).ok).toBe(true);
      expect(s.run!.reencounterIceId).toBe(again);
      expect(s.run!.pendingReencounterIceId).toBeUndefined();
      expect(s.corp.credits).toBe(left);
    },
  );

  it("Rubicon Switch: offers only the ice whose printed rez cost the Runner can pay", () => {
    const s = encounter("enigma", [5, 3]);
    const sw = putCard(s, "rubicon-switch", "runner:installed").id;
    const dear = putCard(s, "tollbooth", "server:rd:ice", { id: "dear" });
    dear.rezzed = dear.faceup = true;
    s.turn.rezzedThisTurnIds = ["the-ice", "dear"];
    run(s, sw, fx.do({ kind: "derez_rezzed_this_turn" }));
    expect(offered(s)).toEqual({ who: "runner", options: ["derez:the-ice"] });
  });

  it.each([
    [1, ["bug-skip"]],
    [2, ["bug-pay", "bug-skip"]],
  ])("Bug: a Runner with %i credits is offered %j", (credits, options) => {
    const s = game(5, credits);
    const id = putCard(s, "bug", "runner:installed").id;
    run(s, id, fx.do({ kind: "may_pay_reveal_top" }));
    expect(offered(s)).toEqual({ who: "runner", options });
  });

  it.each([
    [1, "corp:hq", 1],
    [2, "corp:play-area", 0],
  ])(
    "A Corp with %i credits and a current that costs 2: it ends in %s",
    (credits, zone, left) => {
      const s = game(credits, 9);
      const card = putCard(s, "enhanced-login-protocol", "corp:hq");
      const effect = fx.do({ kind: "play_current_card", cardId: card.id });
      expect(run(s, card.id, effect)).toEqual({ ok: true });
      expect(s.cards[card.id]!.zone).toBe(zone);
      expect(pools(s)).toEqual([left, 9]);
    },
  );
});

describe("Comparing credit pools (CR 1.10.2)", () => {
  it.each([
    ["valentao", "credits_gt_other_side", 5, 4, true],
    ["valentao", "credits_gt_other_side", 5, 5, false],
    ["valentao", "credits_gt_other_side", 4, 5, false],
    ["supercorridor", "credits_eq_other_side", 5, 5, true],
    ["supercorridor", "credits_eq_other_side", 5, 4, false],
    ["supercorridor", "credits_eq_other_side", 4, 5, false],
  ] as const)("%s: %s with %i and %i: %s", (defId, op, corp, runner, holds) => {
    const s = game(corp, runner);
    const mine = defId === "valentao";
    const id = putCard(
      s,
      defId,
      mine ? "server:hq:ice" : "runner:installed",
    ).id;
    const gain = fx.do({ kind: "give_tags", amount: 1 });
    const side = mine ? "corp" : "runner";
    run(s, id, {
      op: "if",
      cond: { op, side },
      then: gain,
    } as unknown as Effect);
    expect(s.runner.tags).toBe(holds ? 1 : 0);
  });
});

describe("Credits that pay only for traces (CR 1.10.4b)", () => {
  const trace = (defIds: string[], corpIdentity?: string) => {
    const s = game(0, 0, corpIdentity);
    for (const defId of defIds) {
      const card = putCard(s, defId, "runner:installed");
      card.recurringCredits = card.recurringCreditsMax;
    }
    s.cards[s.corp.identityId]!.recurringCredits =
      s.cards[s.corp.identityId]!.recurringCreditsMax;
    const source = putCard(s, "hunter", "server:hq:ice").id;
    run(
      s,
      source,
      fx.do({
        kind: "trace",
        interactive: true,
        strength: 3,
        onSuccess: fx.do({ kind: "give_tags", amount: 1 }),
      } as never),
    );
    return s;
  };

  it("NBN: Making News lets a Corp with no credits boost by up to 2", () => {
    const s = trace([], "nbn-making-news");
    expect(amounts(s, "boost_trace")).toEqual([0, 1, 2]);
    expect(amounts(trace([]), "boost_trace")).toEqual([0]);
  });

  it("Compromised Employee lets a Runner with no credits spend 1 on link", () => {
    // The Corp spends first (CR 10.8.6c).
    const corpSpent = act(trace(["compromised-employee"]), {
      type: "boost_trace",
      credits: 0,
    });
    expect(amounts(corpSpent, "spend_link")).toEqual([0, 1]);
  });
});
