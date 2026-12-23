/**
 * Blanked Ruhr Valley, Cold Site Server, SanSan City Grid, The Source and
 * Lewi Guilherme do not change the cost of a run, an agenda's advancement
 * requirement, or the Corp's maximum hand size (CR 9.12.1d). Each test sets
 * the game up by legal actions (tests/helpers/game.ts), takes the action
 * the card changes with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: clicks, credits,
 * cards in HQ, or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner's run action on `server`: the state after it, or the state given when it is refused. */
function runOn(s: GameState, server: "hq"): GameState {
  const result = applyAction(s, { type: "basic_run", serverId: server });
  return result.ok ? result.state : s;
}

/** The Corp scores `cardId` (CR 8.2.1): the state after it, or the state given when it is refused. */
function tryScore(s: GameState, cardId: string): GameState {
  const result = applyAction(s, { type: "score_agenda", cardId });
  return result.ok ? result.state : s;
}

describe("blanked run costs (CR 9.12.1d)", () => {
  it("Ruhr Valley: a run on its server costs the Runner 1 more click, and nothing more once Ruhr Valley is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["ruhr-valley"] });
        // Ruhr Valley's rez cost is 6; how the Corp got the credits is not
        // what this is about.
        s.corp.credits = 10;
        s = corpInstall(s, "ruhr-valley-1", { root: "hq" });
        s = rez(s, "ruhr-valley-1");
        return endTurn(s);
      },
      "ruhr-valley-1",
      (s) => runOn(s, "hq"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.run?.attackedServerId).toBe("hq");
    }
    expect(unblanked.after.runner.clicks).toBe(
      unblanked.before.runner.clicks - 2,
    );
    expect(blanked.after.runner.clicks).toBe(blanked.before.runner.clicks - 1);
  });

  it("Cold Site Server: a run on its server costs the Runner 1 click and 1 credit more for each power counter on it, and nothing more once Cold Site Server is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["cold-site-server"] });
        s = corpInstall(s, "cold-site-server-1", { root: "hq" });
        s = rez(s, "cold-site-server-1");
        // "[click]: Place 1 power counter on this upgrade."
        s = act(s, {
          type: "use_paid_ability",
          cardId: "cold-site-server-1",
          abilityId: s.cards["cold-site-server-1"]!.paidAbilities![0]!.id,
        });
        s = endTurn(s);
        expect(s.cards["cold-site-server-1"]!.powerCounters).toBe(1);
        return s;
      },
      "cold-site-server-1",
      (s) => runOn(s, "hq"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.run?.attackedServerId).toBe("hq");
    }
    expect(unblanked.after.runner.clicks).toBe(
      unblanked.before.runner.clicks - 2,
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 1,
    );
    expect(blanked.after.runner.clicks).toBe(blanked.before.runner.clicks - 1);
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});

describe("blanked advancement requirements (CR 9.12.1d)", () => {
  it("SanSan City Grid: an agenda in the root of its server can be scored with 1 advancement counter fewer, and not once SanSan City Grid is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["sansan-city-grid", "hostile-takeover"] });
        // SanSan City Grid's rez cost is 6; how the Corp got the credits is
        // not what this is about.
        s.corp.credits = 10;
        s = corpInstall(s, "sansan-city-grid-1", "new");
        const server = serverOf(s, "sansan-city-grid-1");
        s = rez(s, "sansan-city-grid-1");
        // Install Hostile Takeover in the same root, trashing nothing
        // (CR 8.5.6a).
        s = act(s, {
          type: "basic_install",
          cardId: "hostile-takeover-1",
          destination: { kind: "remote_root", serverId: server },
          trashFirst: true,
        });
        s = act(s, { type: "choose_option", optionId: "cost-card-done" });
        // Hostile Takeover's advancement requirement is 2: 1 advancement
        // counter on it.
        return advance(s, "hostile-takeover-1");
      },
      "sansan-city-grid-1",
      (s) => tryScore(s, "hostile-takeover-1"),
    );
    for (const { before } of [unblanked, blanked]) {
      expect(before.cards["hostile-takeover-1"]!.advancementCounters).toBe(1);
    }
    expect(unblanked.after.corp.scoreArea).toContain("hostile-takeover-1");
    expect(blanked.after.corp.scoreArea).not.toContain("hostile-takeover-1");
  });

  it("The Source: every agenda needs 1 advancement counter more to be scored, and not once The Source is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hostile-takeover"], grip: ["the-source"] });
        s = corpInstall(s, "hostile-takeover-1", "new");
        s = advance(s, "hostile-takeover-1");
        s = endTurn(s);
        s = runnerInstall(s, "the-source-1");
        s = toCorpAction(endTurn(s));
        // Hostile Takeover's printed advancement requirement is 2.
        return advance(s, "hostile-takeover-1");
      },
      "the-source-1",
      (s) => tryScore(s, "hostile-takeover-1"),
    );
    for (const { before } of [unblanked, blanked]) {
      expect(before.cards["hostile-takeover-1"]!.advancementCounters).toBe(2);
    }
    expect(unblanked.after.corp.scoreArea).not.toContain("hostile-takeover-1");
    expect(blanked.after.corp.scoreArea).toContain("hostile-takeover-1");
  });
});

describe("blanked Corp hand size (CR 9.12.1d)", () => {
  it("Lewi Guilherme: the Corp's maximum hand size is 1 less, so it discards down to 4 at the end of its turn, and to 5 once Lewi Guilherme is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
          grip: ["lewi-guilherme"],
        });
        s = endTurn(s);
        s = runnerInstall(s, "lewi-guilherme-1");
        s = toCorpAction(endTurn(s));
        expect(s.corp.hand.length).toBeGreaterThan(5);
        return s;
      },
      "lewi-guilherme-1",
      // The Corp clicks for credits and discards to its maximum hand size
      // (CR 5.6.4), choosing each card the engine asks for, until the
      // Runner's turn begins.
      (s) => {
        for (let step = 0; step < 40 && s.activeSide === "corp"; step++) {
          const legal = legalActions(s);
          const next = s.pendingChoice
            ? legal.find((a) => a.type === "choose_option")
            : (legal.find((a) => a.type === "basic_gain_credit") ??
              legal.find((a) => a.type === "discard_to_hand_size") ??
              legal.find((a) => a.type === "pass_window"));
          if (!next) throw new Error(`no step at ${s.timingKey}`);
          const result = applyAction(s, next);
          if (!result.ok) throw new Error(result.error);
          s = result.state;
        }
        return s;
      },
    );
    expect(unblanked.after.corp.hand.length).toBe(4);
    expect(blanked.after.corp.hand.length).toBe(5);
  });
});
