/**
 * The game builder's own tests (tests/helpers/game.ts): it reaches each
 * situation only by legal actions, and refuses what the rules do not allow.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import {
  act,
  actWithEvents,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  passRun,
  runToAccess,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "./game.js";
import { ofKind } from "./events.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

describe("game builder (tests/helpers/game.ts)", () => {
  it("deals cards into HQ, R&D, the grip and the stack and plays to the Corp's first action, after the mandatory draw (CR 1.6.6, 5.6.2)", () => {
    const s = newGame({
      hq: ["pad-campaign"],
      rd: ["hedge-fund"],
      grip: ["sure-gamble"],
      stack: ["easy-mark"],
    });
    expect(s.activeSide).toBe("corp");
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.corp.clicks).toBe(3);
    expect(s.corp.hand).toEqual(
      expect.arrayContaining(["pad-campaign-1", "hedge-fund-1"]),
    );
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.runner.deck[0]).toBe("easy-mark-1");
  });

  it("installs, rezzes and plays by legal actions, and ends turns by taking credits (CR 5.6.1, 5.7.1)", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["daily-casts", "sure-gamble"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    expect(s.servers[server]!.root).toEqual(["pad-campaign-1"]);
    s = rez(s, "pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    s = endTurn(s);
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.takeAction");
    const credits = s.runner.credits;
    s = play(s, "sure-gamble-1");
    expect(s.runner.credits).toBe(credits + 4);
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    s = runnerInstall(s, "daily-casts-1");
    expect(s.runner.installed).toContain("daily-casts-1");
    expect(s.runner.credits).toBe(credits + 4 - 3);
    expect(s.runner.clicks).toBe(2);
    s = toCorpAction(s);
    expect(s.activeSide).toBe("corp");
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
  });

  it("refuses an action legalActions does not list: the Corp cannot play a Runner event", () => {
    const s = newGame({ grip: ["sure-gamble"] });
    expect(() => play(s, "sure-gamble-1")).toThrow(/not a legal action/);
    expect(() =>
      act(s, {
        type: "basic_install",
        cardId: "sure-gamble-1",
        destination: { kind: "installed" },
      }),
    ).toThrow(/not a legal action/);
  });

  it("deals a named identity in place of the default one (CR 1.6.1)", () => {
    const s = newGame({ runnerIdentity: "akiko-nisei-head-case" });
    const id = s.runner.identityId;
    expect(s.cards[id]!.defId).toBe("akiko-nisei-head-case");
    expect(s.cards[id]!.zone).toBe("runner:identity");
  });

  it("installs into a root that already holds a card, trashing none (CR 8.5.6, 8.5.16c)", () => {
    let s = newGame({ hq: ["pad-campaign", "adrian-seis"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "adrian-seis-1", { root: server });
    expect(s.servers[server]!.root).toEqual(
      expect.arrayContaining(["pad-campaign-1", "adrian-seis-1"]),
    );
    expect(s.pendingChoice).toBeFalsy();
  });

  it("walks a run passively and steals the accessed agenda (CR 7.2.3)", () => {
    let s = newGame({ hq: ["15-minutes"] });
    s = corpInstall(s, "15-minutes-1", "new");
    const server = serverOf(s, "15-minutes-1");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: server });
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expect(s.runner.scoreArea).toContain("15-minutes-1");
  });

  it("ends a turn over hand size by discarding the cards last added to the hand (CR 5.5.4c, 5.7.2)", () => {
    let s = newGame({ grip: Array<string>(5).fill("sure-gamble") });
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(6);
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.discardPile).toEqual(["sure-gamble-5"]);
  });

  it("returns the events one action recorded, without the ones recorded before it", () => {
    let s = toRunnerAction(
      newGame({ grip: ["corroder"], stack: ["sure-gamble"] }),
    );
    s = runnerInstall(s, "corroder-1");
    const { state, events } = actWithEvents(s, { type: "basic_draw" });
    expect(state.runner.hand).toContain("sure-gamble-1");
    // The one card drawn (CR 5.2.7c), through the set-aside zone, and nothing of the install before it.
    expect(events.filter((e) => e.kind === "move_card")).toEqual([
      {
        kind: "move_card",
        card: "sure-gamble-1",
        from: "runner:set-aside",
        to: "runner:grip",
      },
    ]);
    expect(events.some((e) => e.kind === "install_card")).toBe(false);
    expect(() => actWithEvents(state, { type: "basic_purge_virus" })).toThrow(
      /not a legal action/,
    );
  });

  it("plays on to the choice that opens as a turn begins, and says when none does (CR 5.7.1d, 9.2.8d)", () => {
    let s = toRunnerAction(
      newGame({ grip: ["aesops-pawnshop", "daily-casts"] }),
    );
    expect(() => toTurnBeginChoice(s, "runner")).toThrow(
      "no choice opened as the runner's turn began",
    );
    s.runner.credits = 10; // Enough for both; the pool is not the subject.
    s = runnerInstall(s, "aesops-pawnshop-1");
    s = runnerInstall(s, "daily-casts-1");
    const turn = s.turnNumber;
    s = toTurnBeginChoice(s, "runner");
    expect(s.activeSide).toBe("runner");
    expect(s.turnNumber).toBe(turn + 1);
    expect(s.timingKey).toBe("runner.turnBegins");
    // Both abilities are pending; the Runner picks which resolves first.
    expect(s.pendingChoice?.options.map((o) => o.label).sort()).toEqual([
      "Aesop\u2019s Pawnshop",
      "Daily Casts",
    ]);
    // Named by part of its label: Daily Casts gives its 2 credits (CR 10.9.1).
    const before = s.runner.credits;
    s = takeOffer(s, "Daily Casts");
    expect(s.runner.credits).toBe(before + 2);
  });

  it('takes and declines an offer, and throws when there is none (Snare!\'s "you may pay", CR 1.16.11a)', () => {
    // The Corp draws Hedge Fund, which leaves Snare! on top of R&D.
    const s = toRunnerAction(newGame({ rd: ["hedge-fund", "snare"] }));
    expect(() => takeOffer(s)).toThrow("no choice is open");
    const offered = passRun(startRun(s, "rd", "breach", null));
    expect(offered.pendingChoice?.sourceId).toBe("snare-1");
    const paid = takeOffer(offered);
    expect(paid.corp.credits).toBe(offered.corp.credits - 4);
    expect(paid.runner.tags).toBe(1);
    const declined = declineOffer(offered);
    expect(declined.corp.credits).toBe(offered.corp.credits);
    expect(declined.runner.tags).toBe(0);
    expect(() => takeOffer(offered, "no such option")).toThrow(
      "0 options match",
    );
  });

  it("walks a run past a choice that opens early when told its answer, and throws without one (Manegarm Skunkworks, CR 6.9.4g)", () => {
    let s = newGame({ hq: ["manegarm-skunkworks"] });
    s = corpInstall(s, "manegarm-skunkworks-1", "new");
    s = rez(s, "manegarm-skunkworks-1");
    s = toRunnerAction(s);
    s.runner.credits = 10; // Enough to pay 5; the pool is not the subject.
    const remote = serverOf(s, "manegarm-skunkworks-1");
    expect(() => startRun(s, remote, "breach", null)).toThrow(
      /a choice opened at .*pay-credits/,
    );
    const breach = startRun(s, remote, "breach", null, {
      answer: () => "pay-credits",
    });
    expect(breach.run?.breaching).toBeTruthy();
    expect(breach.runner.credits).toBe(5);
  });

  it("stops while a named card is accessed, and takes one listed action there and nothing else (PAD Campaign, CR 7.2.2)", () => {
    let s = newGame({ hq: ["pad-campaign"] });
    s = toRunnerAction(corpInstall(s, "pad-campaign-1", "new"));
    const at = runToAccess(s, serverOf(s, "pad-campaign-1"), "pad-campaign-1");
    expect(at.run?.accessingCardId).toBe("pad-campaign-1");
    const { before, state, events } = takeListed(at, {
      type: "trash_accessed",
      cardId: "pad-campaign-1",
    });
    expect(before.runner.credits - state.runner.credits).toBe(4);
    expect(ofKind(events, "trash_card").map((e) => e.card)).toEqual([
      "pad-campaign-1",
    ]);
    // An action that is not listed there is refused, not waited for.
    expect(() => takeListed(at, { type: "jack_out" })).toThrow(
      /jack_out.* is not listed/,
    );
    // With 1 credit the Runner may only finish the access: it still stops.
    const poor = structuredClone(s);
    poor.runner.credits = 1; // How it got there is not the subject.
    const only = runToAccess(
      poor,
      serverOf(s, "pad-campaign-1"),
      "pad-campaign-1",
    );
    expect(legalActions(only).map((a) => a.type)).toEqual(["finish_access"]);
    expect(() => runToAccess(s, "hq", "pad-campaign-1")).toThrow(
      "the run ended without accessing pad-campaign-1",
    );
  });

  it("picks an option by its whole label", () => {
    const s = toRunnerAction(newGame({ rd: ["hedge-fund", "snare"] }));
    const offered = passRun(startRun(s, "rd", "breach", null));
    const decline = optionFor(offered, "Decline");
    expect(act(offered, decline).runner.tags).toBe(0);
    expect(() => optionFor(offered, "Dec")).toThrow(
      '0 options are labelled "Dec"',
    );
  });
});
