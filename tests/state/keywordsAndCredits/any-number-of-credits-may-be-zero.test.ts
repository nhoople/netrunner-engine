/**
 * "Any number of" credits may be 0, written from the CR and the printed text
 * alone.
 *
 * - CR 1.1.3: "All numbers used in the game are integers. Unless otherwise
 *   stated, a given value can be positive, negative, or zero." So a player
 *   who takes "any number of credits" may take 0.
 * - Bank Job (resource): "Whenever you make a successful run on a remote
 *   server, instead of breaching that server, you may take any number of
 *   credits from this resource." Taking 0 is using it: no breach. Declining
 *   is not using it: the server is breached.
 * - Sealed Vault (asset): "[click]: Take any number of credits from this
 *   asset." (Its [trash] ability is in trash-cost-keeps-hosted-credits.)
 * - Long-Term Investment (asset): with at least 8[credit] on it, "[click]:
 *   Take any number of credits from Long-Term Investment."
 * - Jackpot! (resource): "Whenever an agenda is added to your score area,
 *   you may take any number of credits from Jackpot!. If you do, trash
 *   Jackpot!." Taking 0 is doing so, and trashes it; declining keeps it.
 */
import { describe, expect, it } from "vitest";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { playRunToEnd } from "../../helpers/setup.js";

const hostedOn = (s: GameState, id: string): number =>
  s.cards[id]!.hostedCredits ?? 0;

/** The options that name a number of credits, with that number. */
const amounts = (s: GameState) =>
  (s.pendingChoice?.options ?? [])
    .filter((o) => /^take \d+/i.test(o.label))
    .map((o) => ({ id: o.id, n: Number(/\d+/.exec(o.label)![0]) }));

/** The action that takes `n` credits in the open choice. */
function taking(s: GameState, n: number): Action {
  const found = amounts(s).find((o) => o.n === n);
  expect(
    found,
    `an answer that takes ${n} (${s.pendingChoice?.options.map((o) => o.label).join(", ") ?? "nothing is asked"})`,
  ).toBeDefined();
  return { type: "choose_option", optionId: found!.id };
}

/** Who is asked, for which card, in the view of the player asked. */
function expectAsked(s: GameState, side: "corp" | "runner", id: string): void {
  const choice = engineIdView(s, side).pendingChoice;
  expect(choice?.chooser).toBe(side);
  expect(choice?.sourceId).toBe(id);
}

describe("Bank Job: the Runner may take 0 credits instead of breaching (card text; CR 1.1.3)", () => {
  const BANK_JOB = "bank-job-1";
  const PAD = "pad-campaign-1";

  /** A successful run on PAD Campaign's remote, with Bank Job's 8 credits offered. */
  function offered(): GameState {
    let s = newGame({ hq: ["pad-campaign"], grip: ["bank-job"] });
    s = corpInstall(s, PAD, "new");
    const server = serverOf(s, PAD);
    s = runnerInstall(endTurn(s), BANK_JOB);
    expect(hostedOn(s, BANK_JOB)).toBe(8);
    s = passRun(act(s, { type: "basic_run", serverId: server }));
    expectAsked(s, "runner", BANK_JOB);
    return s;
  }

  /** Answer the offer and play the run out, with every event on the way. */
  function answer(s: GameState, action: Action) {
    const events: GameEvent[] = [];
    const taken = takeListed(s, action);
    events.push(...taken.events);
    const after = playRunToEnd(taken.state, (e) => events.push(...e));
    return { after, events };
  }

  it("0 is one of the answers, beside every number up to the 8 hosted", () => {
    expect(
      amounts(offered())
        .map((o) => o.n)
        .sort((a, b) => a - b),
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("taking 0 replaces the breach: PAD Campaign is not accessed, no credit is gained, and Bank Job keeps its 8", () => {
    const s = offered();
    const { after, events } = answer(s, taking(s, 0));
    expect(ofKind(events, "breach_server")).toEqual([]);
    expect(ofKind(events, "access_card")).toEqual([]);
    expect(after.runner.credits).toBe(s.runner.credits);
    expect(hostedOn(after, BANK_JOB)).toBe(8);
    expect(after.runner.installed).toContain(BANK_JOB);
  });

  it("control: declining breaches the server, and Bank Job keeps its 8", () => {
    const s = offered();
    const decline = s.pendingChoice!.options.find(
      (o) => !/^take/i.test(o.label),
    )!;
    expect(decline.label).toBe("Breach normally");
    const { after, events } = answer(s, {
      type: "choose_option",
      optionId: decline.id,
    });
    expect(ofKind(events, "breach_server")).toHaveLength(1);
    expect(ofKind(events, "access_card").map((e) => e.card)).toEqual([PAD]);
    expect(after.runner.credits).toBe(s.runner.credits);
    expect(hostedOn(after, BANK_JOB)).toBe(8);
  });

  it("control: taking 3 replaces the breach and moves 3 credits to the Runner", () => {
    const s = offered();
    const { after, events } = answer(s, taking(s, 3));
    expect(ofKind(events, "breach_server")).toEqual([]);
    expect(after.runner.credits).toBe(s.runner.credits + 3);
    expect(hostedOn(after, BANK_JOB)).toBe(5);
  });
});

describe('Sealed Vault\'s "1[credit]: Move any number of credits from your credit pool to this asset" (card text; CR 1.1.3)', () => {
  it("the Corp chooses any number from 0 to all it has left after the cost, and must answer", () => {
    const id = "sealed-vault-1";
    let s = newGame({ hq: ["sealed-vault"] });
    s = rez(corpInstall(s, id, "new"), id);
    const before = s.corp.credits;
    s = takeListed(s, {
      type: "use_paid_ability",
      cardId: id,
      abilityId: "sealed-vault-store",
    }).state;
    expectAsked(s, "corp", id);
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual(
      Array.from({ length: before }, (_, n) => `Store ${n}¢ on Sealed Vault`),
    );
    s = takeOffer(s, `Store ${before - 1}¢`);
    expect(s.corp.credits).toBe(0);
    expect(hostedOn(s, id)).toBe(before - 1);
  });
});

describe('Corp assets with "[click]: Take any number of credits" (card text; CR 1.1.3)', () => {
  /** Sealed Vault rezzed with 3 credits moved onto it, at the Corp's action. */
  function vault(): GameState {
    const id = "sealed-vault-1";
    let s = newGame({ hq: ["sealed-vault"] });
    s = rez(corpInstall(s, id, "new"), id);
    s = act(s, {
      type: "use_paid_ability",
      cardId: id,
      abilityId: "sealed-vault-store",
    });
    return toCorpAction(takeOffer(s, "Store 3¢"));
  }

  /** Long-Term Investment rezzed on turn 1, on the turn it reaches 8 credits. */
  function investment(): GameState {
    const id = "long-term-investment-1";
    let s = newGame({
      hq: ["long-term-investment"],
      rd: Array<string>(10).fill("hedge-fund"),
    });
    s = rez(corpInstall(s, id, "new"), id);
    for (let turn = 0; turn < 4; turn++) s = toCorpAction(endTurn(s));
    return s;
  }

  for (const { title, id, abilityId, board, hosted } of [
    {
      title: "Sealed Vault",
      id: "sealed-vault-1",
      abilityId: "sealed-vault-take-click",
      board: vault,
      hosted: 3,
    },
    {
      title: "Long-Term Investment",
      id: "long-term-investment-1",
      abilityId: "lti-take",
      board: investment,
      hosted: 8,
    },
  ]) {
    /** The state before the [click], and the one where the Corp is asked how many. */
    function asked() {
      const before = board();
      expect(hostedOn(before, id)).toBe(hosted);
      const s = takeListed(before, {
        type: "use_paid_ability",
        cardId: id,
        abilityId,
      }).state;
      expectAsked(s, "corp", id);
      return { before, s };
    }

    it(`${title}: the Corp may take any number from 0 to the ${hosted} hosted`, () => {
      expect(
        amounts(asked().s)
          .map((o) => o.n)
          .sort((a, b) => a - b),
      ).toEqual(Array.from({ length: hosted + 1 }, (_, n) => n));
    });

    it(`${title}: taking 0 spends the [click], gains nothing and leaves the ${hosted} on it`, () => {
      const { before, s } = asked();
      const after = takeListed(s, taking(s, 0)).state;
      expect(after.pendingChoice).toBeNull();
      expectStateDelta(before, after, { "corp.clicks": -1 });
      expect(after.corp.credits).toBe(before.corp.credits);
      expect(hostedOn(after, id)).toBe(hosted);
    });

    it(`${title}: control, taking 2 moves 2 credits to the Corp and leaves the rest`, () => {
      const { before, s } = asked();
      expectStateDelta(before, takeListed(s, taking(s, 2)).state, {
        "corp.clicks": -1,
        "corp.credits": 2,
        [`cards.${id}.hostedCredits`]: -2,
      });
    });
  }
});

describe("Jackpot!: taking 0 credits trashes it, declining does not (card text; CR 1.1.3)", () => {
  const JACKPOT = "jackpot-1";
  const AGENDA = "hostile-takeover-1";

  /** The Runner steals an agenda with 2 credits on Jackpot!, and it asks. */
  function offered(): GameState {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["jackpot"] });
    s = corpInstall(s, AGENDA, "new");
    const server = serverOf(s, AGENDA);
    s = runnerInstall(endTurn(s), JACKPOT);
    for (let turn = 0; turn < 2; turn++) {
      s = takeOffer(toTurnBeginChoice(s, "runner"), "Place 1");
    }
    s = runToAccess(s, server, AGENDA);
    s = act(s, { type: "steal_agenda", cardId: AGENDA });
    expect(hostedOn(s, JACKPOT)).toBe(2);
    expectAsked(s, "runner", JACKPOT);
    return s;
  }

  /** Say yes, if that is asked before the number, and take `n`. */
  function take(s: GameState, n: number): GameState {
    if (amounts(s).length === 0) s = takeOffer(s);
    return act(s, taking(s, n));
  }

  it("taking 0 of 2 gains nothing and trashes Jackpot!", () => {
    const s = offered();
    const before = snapshot(s);
    const after = take(s, 0);
    expect(after.runner.credits).toBe(before.runner.credits);
    expect(after.runner.installed).not.toContain(JACKPOT);
    expect(after.runner.discardPile).toContain(JACKPOT);
    expect(hostedOn(after, JACKPOT)).toBe(0);
  });

  it("the Runner may take any number from 0 to the 2 hosted", () => {
    let s = offered();
    if (amounts(s).length === 0) s = takeOffer(s);
    expectAsked(s, "runner", JACKPOT);
    expect(
      amounts(s)
        .map((o) => o.n)
        .sort((a, b) => a - b),
    ).toEqual([0, 1, 2]);
  });

  it("control: declining leaves Jackpot! installed with its 2 credits, and gains nothing", () => {
    const s = offered();
    const after = toRunnerAction(declineOffer(s));
    expect(after.runner.credits).toBe(s.runner.credits);
    expect(after.runner.installed).toContain(JACKPOT);
    expect(hostedOn(after, JACKPOT)).toBe(2);
  });

  it("control: taking 2 of 2 gains 2 and trashes Jackpot!", () => {
    const s = offered();
    const after = take(s, 2);
    expect(after.runner.credits).toBe(s.runner.credits + 2);
    expect(after.runner.discardPile).toContain(JACKPOT);
  });
});
