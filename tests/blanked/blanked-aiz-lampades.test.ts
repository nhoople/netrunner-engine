/**
 * Blanked Amazon Industrial Zone, Hacktivist Meeting, Clot, Lampades,
 * Gourmand and Open Forum do nothing (CR 9.12.1d). Each test sets the game
 * up by legal actions (tests/helpers/game.ts), fires the card's real
 * trigger with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks what a player sees: credits, cards in
 * HQ, R&D, Archives and the heap, counters, or whether an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Take `action` if it is legal now; otherwise return `s` unchanged. */
function tryAction(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

/**
 * From the Runner's action, click for credits and pass every window until
 * the Corp's next turn opens a choice or reaches the Corp's first action.
 * `toCorpAction` throws on the choice; this stops there so the test can
 * see whether it opened.
 */
function toCorpTurnChoiceOrAction(s: GameState): GameState {
  for (let step = 0; step < 100; step++) {
    if (s.pendingChoice) return s;
    if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    s = result.state;
  }
  throw new Error("the Corp's turn was not reached");
}

describe("blanked Corp install and rez effects (CR 9.12.1d)", () => {
  it("Amazon Industrial Zone: ice installed protecting its server may be rezzed at once for 3 less, and not once the Zone is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["amazon-industrial-zone", "enigma"] });
        s = corpInstall(s, "amazon-industrial-zone-1", "new");
        s = rez(s, "amazon-industrial-zone-1");
        return toCorpAction(endTurn(s));
      },
      "amazon-industrial-zone-1",
      // Enigma (rez cost 3) is the first ice protecting the Zone's server:
      // it costs nothing to install.
      (s) => {
        s = corpInstall(s, "enigma-1", {
          ice: serverOf(s, "amazon-industrial-zone-1"),
        });
        return tryAction(s, {
          type: "choose_option",
          optionId: "aiz-rez:enigma-1",
        });
      },
    );
    expect(unblanked.after.cards["enigma-1"]!.rezzed).toBe(true);
    expect(unblanked.after.corp.credits).toBe(unblanked.before.corp.credits);
    expect(blanked.after.cards["enigma-1"]!.rezzed).toBe(false);
    expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
  });

  it("Hacktivist Meeting: rezzing a non-ice card costs the Corp a random card from HQ, and nothing once Hacktivist Meeting is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["pad-campaign", "hedge-fund", "hedge-fund"],
          grip: ["hacktivist-meeting"],
        });
        s = corpInstall(s, "pad-campaign-1", "new");
        s = endTurn(s);
        s = play(s, "hacktivist-meeting-1");
        return toCorpAction(endTurn(s));
      },
      "hacktivist-meeting-1",
      // The Corp clicks for a credit, then rezzes PAD Campaign in the paid
      // ability window after that action.
      (s) => rez(act(s, { type: "basic_gain_credit" }), "pad-campaign-1"),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["pad-campaign-1"]!.rezzed).toBe(true);
    }
    expect(unblanked.after.corp.hand).toHaveLength(
      unblanked.before.corp.hand.length - 1,
    );
    expect(unblanked.after.corp.discardPile).toHaveLength(
      unblanked.before.corp.discardPile.length + 1,
    );
    expect(blanked.after.corp.hand).toEqual(blanked.before.corp.hand);
    expect(blanked.after.corp.discardPile).toEqual(
      blanked.before.corp.discardPile,
    );
  });

  it("Clot: the Corp cannot score an agenda the turn it installed it, and can once Clot is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["hostile-takeover"], grip: ["clot"] });
        s = endTurn(s);
        s = runnerInstall(s, "clot-1");
        s = toCorpAction(endTurn(s));
        s = corpInstall(s, "hostile-takeover-1", "new");
        return advance(s, "hostile-takeover-1");
      },
      "clot-1",
      // Hostile Takeover's advancement requirement is 2.
      (s) => advance(s, "hostile-takeover-1"),
    );
    const mayScore = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "score_agenda" && a.cardId === "hostile-takeover-1",
      );
    expect(
      unblanked.after.cards["hostile-takeover-1"]!.advancementCounters,
    ).toBe(2);
    expect(mayScore(unblanked.after)).toBe(false);
    expect(mayScore(blanked.after)).toBe(true);
  });
});

describe("blanked Runner access abilities (CR 9.12.1d)", () => {
  it("Lampades: spending a power counter and the accessed card's printed rez cost from stealth credits trashes it, and Lampades cannot once blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["pad-campaign"],
          grip: ["lampades", "ghost-runner"],
        });
        s = endTurn(s);
        // Lampades places 3 power counters on itself; Ghost Runner, a
        // stealth card, 3 credits on itself.
        s = runnerInstall(s, "lampades-1");
        s = runnerInstall(s, "ghost-runner-1");
        return startRun(s, "hq", "breach", null);
      },
      "lampades-1",
      // The Runner accesses PAD Campaign (rez cost 2) from HQ.
      (s) =>
        tryAction(accessFromHq(s, "pad-campaign-1"), {
          type: "access_trash_paying_printed_cost_from_stealth",
          cardId: "pad-campaign-1",
          lampadesId: "lampades-1",
        }),
    );
    expect(unblanked.after.corp.discardPile).toContain("pad-campaign-1");
    expect(unblanked.after.cards["lampades-1"]!.powerCounters).toBe(2);
    expect(unblanked.after.cards["ghost-runner-1"]!.hostedCredits).toBe(1);
    expect(blanked.after.corp.discardPile).not.toContain("pad-campaign-1");
    expect(blanked.after.cards["lampades-1"]!.powerCounters).toBe(3);
    expect(blanked.after.cards["ghost-runner-1"]!.hostedCredits).toBe(3);
  });

  it("Gourmand: trashing Gourmand trashes the accessed non-agenda card and draws 1, and Gourmand cannot once blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["pad-campaign"],
          grip: ["gourmand"],
          stack: ["sure-gamble"],
        });
        s = endTurn(s);
        s = runnerInstall(s, "gourmand-1");
        return startRun(s, "hq", "breach", null);
      },
      "gourmand-1",
      (s) =>
        tryAction(accessFromHq(s, "pad-campaign-1"), {
          type: "access_trash_self_non_agenda_draw",
          cardId: "pad-campaign-1",
          gourmandId: "gourmand-1",
        }),
    );
    expect(unblanked.after.corp.discardPile).toContain("pad-campaign-1");
    expect(unblanked.after.runner.discardPile).toContain("gourmand-1");
    expect(unblanked.after.runner.hand).toContain("sure-gamble-1");
    expect(blanked.after.corp.discardPile).not.toContain("pad-campaign-1");
    expect(blanked.after.runner.installed).toContain("gourmand-1");
    expect(blanked.after.runner.hand).not.toContain("sure-gamble-1");
  });
});

describe("blanked turn-begin abilities (CR 9.12.1d)", () => {
  it("Open Forum: after the Corp's mandatory draw the top card of R&D goes to HQ and a card from HQ goes on top, and nothing once Open Forum is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // Hedge Fund is drawn on turn 1; Ice Wall is next turn's mandatory
        // draw; Enigma is the card Open Forum reveals.
        let s = newGame({
          hq: ["open-forum"],
          rd: ["hedge-fund", "ice-wall", "enigma"],
        });
        s = corpInstall(s, "open-forum-1", "new");
        s = rez(s, "open-forum-1");
        return toRunnerAction(endTurn(s));
      },
      "open-forum-1",
      // The Runner's turn ends and the Corp's begins; Open Forum asks which
      // card from HQ goes on top of R&D: Hedge Fund.
      (s) =>
        tryAction(toCorpTurnChoiceOrAction(s), {
          type: "choose_option",
          optionId: "of:hedge-fund-1",
        }),
    );
    expect(unblanked.after.corp.hand).toContain("ice-wall-1");
    expect(unblanked.after.corp.hand).toContain("enigma-1");
    expect(unblanked.after.corp.deck[0]).toBe("hedge-fund-1");
    expect(blanked.after.corp.hand).toContain("ice-wall-1");
    expect(blanked.after.corp.hand).toContain("hedge-fund-1");
    expect(blanked.after.corp.deck[0]).toBe("enigma-1");
  });
});
