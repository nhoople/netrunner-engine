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

  it.each([
    [1, true],
    [0, false],
  ])(
    "Planned Assault with Prepaid VoicePAD: %i credit in the pool plays Dirty Laundry (cost 2): %s",
    (credits, played) => {
      let s = game([5, credits], ["prepaid-voicepad"]);
      s.cards["prepaid-voicepad"]!.recurringCredits = 1;
      putCard(s, "planned-assault", "runner:play-area", { id: "assault" });
      putCard(s, "dirty-laundry", "runner:stack", { id: "laundry" });
      run(s, "assault", { kind: "play_run_event_from_stack" });
      // An event the Runner cannot pay for is not one they can find (CR 8.7.2b).
      expect((options(s) ?? []).includes("choose-card:laundry")).toBe(played);
      if (played) {
        s = act(s, { type: "choose_option", optionId: "choose-card:laundry" });
      }
      expect(s.cards["laundry"]!.zone).toBe(
        played ? "runner:play-area" : "runner:stack",
      );
      expect(s.runner.credits).toBe(0);
      expect(s.cards["prepaid-voicepad"]!.recurringCredits).toBe(
        played ? 0 : 1,
      );
    },
  );

  it.each([
    [1, undefined],
    [2, ["cm:accept", "cm:decline"]],
  ])(
    "Councilman: with %i credits, derezzing a card with rez cost 2 offers %s",
    (credits, choice) => {
      const s = game([5, credits], ["councilman"]);
      const root = `server:${newRemote(s)}:root` as const;
      const campaign = putCard(s, "pad-campaign", root, { id: "campaign" });
      campaign.rezzed = campaign.faceup = true;
      run(s, "councilman", { kind: "may_derez_rezzed", cardId: "campaign" });
      expect(options(s)).toEqual(choice);
    },
  );

  it.each([
    [0, false],
    [1, true],
  ])(
    "Early Premiere: with %i credits the Corp is asked for a card to advance: %s",
    (credits, asked) => {
      const s = game([credits, 5]);
      const id = putCard(s, "early-premiere", "corp:play-area").id;
      const root = `server:${newRemote(s)}:root` as const;
      putCard(s, "hostile-takeover", root, { id: "agenda" });
      run(s, id, { kind: "pay_place_advancement" });
      expect(s.pendingChoice !== null).toBe(asked);
    },
  );

  it.each([
    [1, false],
    [2, true],
  ])(
    "Algernon: with %i credits the Runner is asked to pay 2 for a click: %s",
    (credits, asked) => {
      const s = game([5, credits], ["algernon"]);
      run(s, "algernon", {
        kind: "may_pay_credits_gain_click_trash_at_turn_end_if_no_successful_run",
        credits: 2,
      });
      expect(s.pendingChoice !== null).toBe(asked);
    },
  );
});

describe("The most a chosen install cost can be (CR 8.5.11b)", () => {
  it("Career Fair and Bug Out Bag: Paladin Poemu's 2 credits raise the highest X from 4 to 6", () => {
    const highest = (credits: number) => {
      const s = game([5, 1], ["paladin-poemu"]);
      s.cards["paladin-poemu"]!.hostedCredits = credits;
      putCard(s, "bug-out-bag", "runner:grip", { id: "bag" });
      putCard(s, "career-fair", "runner:grip", { id: "fair" });
      let after = act(s, { type: "play_event", cardId: "fair" });
      const bag = options(after)!.find((id) => id.includes("bag"))!;
      after = act(after, { type: "choose_option", optionId: bag });
      return options(after)!.at(-1);
    };
    expect(highest(0)).toBe("install-cost-x:4");
    expect(highest(2)).toBe("install-cost-x:6");
  });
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

describe("What an offer to pay costs and does (CR 1.16.1)", () => {
  it("Darwin: 1 credit places 1 virus counter; declining does neither", () => {
    const s = game([5, 3], ["darwin"]);
    run(s, "darwin", {
      kind: "may_pay_credits_add_virus_counter",
      credits: 1,
      amount: 1,
    });
    expect(options(s)).toEqual(["pay", "decline"]);
    const paid = act(s, { type: "choose_option", optionId: "pay" });
    expect(paid.runner.credits).toBe(2);
    expect(paid.cards["darwin"]!.virusCounters).toBe(1);
    const declined = act(s, { type: "choose_option", optionId: "decline" });
    expect(declined.runner.credits).toBe(3);
    expect(declined.cards["darwin"]!.virusCounters ?? 0).toBe(0);
  });

  it("Neurostasis: the Corp pays 3, whatever the number of cards to shuffle", () => {
    const s = game([5, 3], ["corroder", "daily-casts"]);
    const ambush = putCard(s, "neurostasis", `server:${newRemote(s)}:root`);
    ambush.advancementCounters = 2;
    run(s, ambush.id, {
      kind: "may_pay_credits_for_shuffle_installed_runner_per_advancement",
      amount: 3,
    });
    expect(s.pendingChoice!.chooser).toBe("corp");
    expect(options(s)).toEqual(["pay", "decline"]);
    const paid = act(s, { type: "choose_option", optionId: "pay" });
    expect(pools(paid)).toEqual([2, 3]);
  });

  it("Bug Out Bag with no X set: the Runner may pay any amount up to what they have", () => {
    const s = game([5, 2], ["bug-out-bag"]);
    run(s, "bug-out-bag", { kind: "choose_x_and_load_power" });
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(options(s)).toEqual(["x:0", "x:1", "x:2"]);
    const paid = act(s, { type: "choose_option", optionId: "x:2" });
    expect(paid.runner.credits).toBe(0);
    expect(paid.cards["bug-out-bag"]!.powerCounters).toBe(2);
  });

  it("Political Operative: only rezzed cards whose trash cost is X are offered", () => {
    const s = game([5, 3], ["political-operative"]);
    const put = (defId: string, faceup = true) => {
      const card = putCard(s, defId, `server:${newRemote(s)}:root`, {
        id: defId,
      });
      card.rezzed = card.faceup = faceup;
    };
    put("pad-campaign"); // trash cost 4
    put("adonis-campaign"); // trash cost 3
    put("marilyn-campaign"); // trash cost 3
    put("eve-campaign", false); // unrezzed
    run(s, "political-operative", {
      kind: "trash_rezzed_paying_trash_cost",
      x: 3,
    });
    expect(options(s)).toEqual(["po:adonis-campaign", "po:marilyn-campaign"]);
  });
});
