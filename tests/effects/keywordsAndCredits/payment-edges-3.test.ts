/**
 * Payments and credit losses at their edges, the last part: what a card does
 * when its cost cannot be paid, triggers that count or take the Runner's
 * credits, credits moved from the pool onto a card, and notes left by a spend
 * from an installed card. The cards are put in place and the credits set
 * directly; each effect then runs through the engine's own code.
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
import { act, newGame, startRun } from "../../helpers/game.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner's first action, with cards installed and the credits set. */
function game(
  [corp, runner]: [corp: number, runner: number],
  installed: string[] = [],
  corpIdentity = "weyland-consortium-building-a-better-world",
): GameState {
  const s = playToRunnerAction(
    newGame({
      corpIdentity,
      runnerIdentity: "the-catalyst-convention-breaker",
    }),
  );
  for (const defId of installed)
    putCard(s, defId, "runner:installed", { id: defId });
  s.corp.credits = corp;
  s.runner.credits = runner;
  return s;
}

const run = (s: GameState, sourceId: string, effect: unknown) =>
  evalEffect({ state: s, sourceId }, fx.do(effect as never) as Effect);

const options = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

const pools = (s: GameState) => [s.corp.credits, s.runner.credits];

/** Rezzed ice or an upgrade of the Corp's on or in HQ. */
function rezzed(s: GameState, defId: string, zone: "ice" | "root"): string {
  const card = putCard(s, defId, `server:hq:${zone}`, { id: defId });
  card.rezzed = card.faceup = true;
  return card.id;
}

describe("A cost a player cannot pay (CR 1.16.1)", () => {
  it.each([
    [1, true, ["pay", "trash"], 1, 1],
    [0, true, undefined, 0, 0],
    [1, false, undefined, 0, 0],
    [0, false, undefined, 0, 0],
  ])(
    "Fairchild 2.0: with %i credits and a card installed (%s) the choice is %s",
    (credits, card, choice, creditsLeft, cardsLeft) => {
      const s = game([5, credits], card ? ["corroder"] : []);
      const ice = rezzed(s, "fairchild-2-0", "ice");
      const pay = { kind: "pay_credits_or_trash_installed", amount: 1 };
      expect(run(s, ice, pay).ok).toBe(true);
      if (choice) expect(options(s)).toEqual(choice);
      else {
        expect(s.runner.credits).toBe(creditsLeft);
        // With one card there is one choice of what to trash.
        const id = s.pendingChoice?.options[0]?.id;
        const after = id ? act(s, { type: "choose_option", optionId: id }) : s;
        expect(after.runner.installed.length).toBe(cardsLeft);
      }
    },
  );

  it.each(["corp_pay_credits_to_prevent", "corp_pay_credits"])(
    "%s: a Corp with 4 credits cannot pay 5, one with 5 can",
    (kind) => {
      const at = (corp: number) => {
        const s = game([corp, 5]);
        putCard(s, "mining-accident", "runner:play-area", {
          id: "mining-accident",
        });
        return s;
      };
      const poor = at(4);
      expect(run(poor, "mining-accident", { kind, amount: 5 }).ok).toBe(false);
      expect(pools(poor)).toEqual([4, 5]);
      const able = at(5);
      expect(run(able, "mining-accident", { kind, amount: 5 }).ok).toBe(true);
      expect(pools(able)).toEqual([0, 5]);
    },
  );

  it.each([
    [0, ["decline"]],
    [1, ["pay", "decline"]],
  ])("Darwin: with %i credits the Runner may choose %s", (credits, choice) => {
    const s = game([5, credits], ["darwin"]);
    const kind = "may_pay_credits_add_virus_counter";
    run(s, "darwin", { kind, credits: 1, amount: 1 });
    expect(options(s)).toEqual(choice);
  });

  it.each([
    [0, undefined],
    [1, ["pay-break:1", "decline"]],
  ])(
    "e3 Feedback Implants: after a break with %i credits left the Runner may choose %s",
    (credits, choice) => {
      let s = game([5, credits], ["e3-feedback-implants"]);
      rezzed(s, "ansel-1-0", "ice");
      s = startRunAt(s, "hq", "encounter_ice", 0);
      s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
      expect(options(s)).toEqual(choice);
    },
  );
});

describe("Cards that count or take the Runner's credits", () => {
  it("Gold Farmer: breaking a printed subroutine with Corroder costs 1 and loses 1 more", () => {
    let s = game([5, 4], ["corroder"]);
    rezzed(s, "gold-farmer", "ice");
    s = startRunAt(s, "hq", "encounter_ice", 0);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder",
      subIndex: 0,
    });
    expect(pools(s)).toEqual([5, 2]);
  });

  it.each([
    [6, 1, 1],
    [6, 2, 0],
    [5, 2, 1],
  ])(
    "Manta Grid: the Runner ends a successful run with %i credits, having had %i clicks: %s more Corp click",
    (credits, clicks, extra) => {
      let s = game([5, credits]);
      rezzed(s, "manta-grid", "root");
      s.runner.clicks = clicks;
      s = walk(act(s, { type: "basic_run", serverId: "hq" }), (x) => !x.run);
      expect(s.corpAllottedClicksDeltaNextTurn ?? 0).toBe(extra);
    },
  );

  it.each([
    ["nbn-controlling-the-message", true, 1],
    ["ghost-branch", false, 0],
  ])(
    "%s: a tag that cannot be avoided (%s) is not held for Decoy",
    (source, cannotBeAvoided, tags) => {
      const s = game([5, 5], ["decoy"]);
      const id = putCard(s, source, "corp:play-area", { id: "source" }).id;
      run(s, id, {
        kind: "give_tags",
        amount: 1,
        ...(cannotBeAvoided ? { cannotBeAvoided } : {}),
      });
      expect(s.runner.tags).toBe(tags);
      expect(Boolean(s.pendingTags)).toBe(!cannotBeAvoided);
    },
  );
});

describe("Credits moved from the pool onto a card (CR 1.10.3b)", () => {
  it.each([
    [2, 0, 1],
    [1, 1, 0],
  ])(
    "Algo Trading: moving %i of 2 credits leaves %i, and Order of Sol gains %i for an empty pool",
    (amount, left, sol) => {
      const s = game([5, 2], ["algo-trading", "order-of-sol"]);
      run(s, "algo-trading", {
        kind: "move_credits_from_pool_to_self_resolve",
        amount,
      });
      expect(s.cards["algo-trading"]!.hostedCredits).toBe(amount);
      expect(s.runner.credits).toBe(left);
      // The next action's checkpoint finds what Order of Sol waited for.
      const after = act(s, { type: "basic_gain_credit" });
      expect(after.runner.credits).toBe(left + sol + 1);
    },
  );

  it("C.I. Fund: the Corp emptying its own pool is nothing to Order of Sol", () => {
    const s = game([2, 0], ["order-of-sol"]);
    const fund = putCard(s, "c-i-fund", `server:${newRemote(s)}:root`).id;
    run(s, fund, {
      kind: "move_credits_from_pool_to_self_resolve",
      amount: 3,
    });
    expect(s.cards[fund]!.hostedCredits).toBe(2);
    expect(pools(s)).toEqual([0, 0]);
  });
});

describe("Lucky Charm (CR 9.9.3a)", () => {
  it("prevents a Corp card's ability from ending the run, and the run goes on", () => {
    let s = game([5, 5], ["lucky-charm"]);
    const ice = putCard(s, "ice-wall", "server:rd:ice", { id: "wall" });
    ice.rezzed = ice.faceup = true;
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), (x) => !x.run);
    s = startRun(s, "rd", "encounter_ice", 0);
    expect(run(s, ice.id, { kind: "end_the_run" })).toEqual({ ok: true });
    // Using it from its own window is a skipped test filed under area 11, in
    // tests/state/run/lucky-charm-prevents-end-the-run.test.ts.
    run(s, "lucky-charm", {
      kind: "prevent_pending_end_the_run_from_corp_card_ability",
    });
    expect(s.pendingEndTheRun ?? null).toBeNull();
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.endedTheRun).toBeFalsy();
  });
});
