/**
 * Thomas Haas's "[trash]: Gain 2[credit] for each advancement token on Thomas
 * Haas", when paying its cost sets off a breach of HQ: Ob Superheavy Logistics
 * installs and rezzes Reality Threedee, whose bad publicity makes the Runner
 * breach HQ (Raymond Flint). The ability asks nobody anything, so it resolves
 * by itself as the breach ends (CR 10.3.2, 10.3.4). Its counters are set aside
 * until then, and "return to the bank" once it has resolved (CR 9.5.5).
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

const HAAS = "thomas-haas-1";

const ability = (s: GameState) =>
  legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === HAAS,
  );

/** Thomas Haas rezzed with 2 advancement counters, Raymond Flint installed, and only PAD Campaign in HQ. */
function board(): GameState {
  let s = newGame({
    corpIdentity: "ob-superheavy-logistics-extract-export-excel",
    hq: ["thomas-haas"],
    rd: ["enigma", "pad-campaign", "reality-threedee", "hedge-fund"],
    grip: ["raymond-flint"],
  });
  s = advance(advance(corpInstall(s, HAAS, "new"), HAAS), HAAS);
  s = toCorpAction(runnerInstall(endTurn(s), "raymond-flint-1"));
  s = rez(corpInstall(s, "enigma-1", { ice: "archives" }), HAAS);
  expect(s.corp.hand, "setup: HQ").toEqual(["pad-campaign-1"]);
  expect(s.cards[HAAS]!.advancementCounters, "setup: counters").toBe(2);
  return s;
}

/** The Corp's credits, and the counters set aside as the Runner sees them. */
const seen = (s: GameState) => ({
  credits: s.corp.credits,
  aside: getPublicView(s, "runner").countersSetAside.map(
    ({ type, count }) => `${count} ${type}`,
  ),
});

const trashPad = (s: GameState) =>
  legalActions(s).find(
    (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
  );

/** Trash Thomas Haas for his ability, and play on to the access from HQ. */
function toAccessFromHq(s: GameState): GameState {
  s = takeOffer(act(s, ability(s)!), "search");
  s = takeOffer(s, "choose-card:reality-threedee-1");
  s = takeOffer(s, "install-dest:__new_remote__");
  return walk(s, (x) => !!trashPad(x));
}

/** The Runner trashes PAD Campaign, or leaves it, and the breach ends. */
function expectGainAfterBreach(before: GameState, trash: boolean) {
  const { credits } = seen(before);
  const accessing = toAccessFromHq(before);
  expect(seen(accessing), "during the breach").toEqual({
    credits,
    aside: ["2 advancement"],
  });
  const answered = trash ? step(accessing, trashPad(accessing)!) : accessing;
  const gained = walk(answered, (x) => seen(x).credits !== credits);
  expect(seen(gained), "as soon as the Corp gains credits").toEqual({
    credits: credits + 4,
    aside: [],
  });
}

describe("Thomas Haas's counters stay set aside until the breach his cost set off is over, then go to the bank (CR 9.5.5, 10.3.2, 10.3.4)", () => {
  describe.each([
    ["the Runner leaves the accessed PAD Campaign", false],
    ["the Runner trashes the accessed PAD Campaign", true],
  ])("when %s", (_, trash) => {
    it("on the Corp's turn", () => {
      expectGainAfterBreach(board(), trash);
    });

    it("during a run on R&D", () => {
      const s = walk(
        step(toRunnerAction(board()), { type: "basic_run", serverId: "rd" }),
        (x) => !x.run || !!ability(x),
      );
      expectGainAfterBreach(s, trash);
    });
  });
});

/**
 * No two cards in the pool meet like this today, so the first card's counters
 * are set aside by hand: 3 virus counters, as Fermenter's would be.
 */
it("a second [trash] ability whose card has no virus counters leaves the ones set aside for the first (CR 9.5.5)", () => {
  const s = structuredClone(board());
  s.resolvingSetAsideVirus = { sourceId: "raymond-flint-1", count: 3 };
  expect(seen(act(s, ability(s)!)).aside).toEqual(["2 advancement", "3 virus"]);
});

/**
 * Alarm Clock asks whether to run HQ, and the run starts as part of the same
 * answer. Nothing is resolving by then that could use counters set aside, so
 * they are gone, also when an answer moves the game on like this. They are set
 * aside by hand: no card in the pool sets some aside and then starts a run.
 */
it("counters set aside are gone once the answer has resolved, also when it starts a run (CR 9.5.5)", () => {
  let s = newGame({ hq: ["ice-wall"], grip: ["alarm-clock"] });
  s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
  s = endTurn(toRunnerAction(runnerInstall(s, "alarm-clock-1")));
  for (const click of [1, 2, 3]) {
    expect(s.corp.clicks, `setup: click ${click}`).toBe(4 - click);
    s = act(s, { type: "basic_gain_credit" });
  }
  s = structuredClone(
    walk(s, (x) => x.pendingChoice?.sourceId === "alarm-clock-1"),
  );
  s.resolvingSetAsideVirus = { sourceId: "alarm-clock-1", count: 3 };
  expect(seen(s).aside).toEqual(["3 virus"]);
  const running = takeOffer(s, "run:hq");
  expect(running.run?.attackedServerId, "setup: a run").toBe("hq");
  expect(seen(running).aside).toEqual([]);
});

/**
 * Prāna Condenser's "[trash]: Do 1 net damage for each hosted power counter"
 * sets off the same breach, which accesses Snare!. The Runner answers its 3
 * net damage with Deus X, "[trash]: Prevent any amount of net damage": a
 * second card trashed for its own ability while the first waits. Deus X's
 * ability uses nothing it hosts, so nothing is set aside for it, and the one set
 * aside for Prāna Condenser is still hosted as its ability resolves (CR 9.5.5).
 */
describe("a second [trash] ability used while the first one's counters are set aside (CR 9.5.5)", () => {
  const PRANA = "prana-condenser-1";
  const DEUS = "deus-x-1";

  /** Prāna Condenser with 1 power counter, and only Snare! in HQ. */
  function condenser(): GameState {
    let s = newGame({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["prana-condenser"],
      rd: ["neural-emp", "snare", "reality-threedee", "hedge-fund"],
      grip: ["raymond-flint", "deus-x", "diesel", "diesel", "diesel"],
    });
    s = rez(corpInstall(s, PRANA, "new"), PRANA);
    s = act(act(s, { type: "basic_gain_credit" }), {
      type: "basic_gain_credit",
    });
    s = runnerInstall(endTurn(s), "raymond-flint-1");
    s = toRunnerAction(runnerInstall(s, DEUS));
    s = step(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(toRunnerAction(walk(s, (x) => !x.run)));
    // Neural EMP's 1 net damage, prevented with Prāna Condenser.
    s = walk(play(s, "neural-emp-1"), (x) => !!prevent(x, PRANA));
    s = act(s, prevent(s, PRANA)!);
    s = step(s, { type: "accept_damage" });
    s = toCorpAction(step(s, { type: "accept_damage" }));
    expect(s.cards[PRANA]!.powerCounters, "setup: counters").toBe(1);
    expect(s.corp.hand, "setup: HQ").toEqual(["snare-1"]);
    return s;
  }

  const prevent = (s: GameState, cardId: string) =>
    legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === cardId,
    );

  it("Prāna Condenser still does its 1 net damage after Deus X prevented Snare!'s", () => {
    let s = condenser();
    const grip = s.runner.hand.length;
    s = takeOffer(act(s, prevent(s, PRANA)!), "search");
    s = takeOffer(s, "choose-card:reality-threedee-1");
    s = takeOffer(s, "install-dest:__new_remote__");
    s = walk(s, (x) => !!x.pendingChoice);
    expect(
      s.pendingChoice!.options.map((o) => o.id),
      "the Corp may pay for Snare!",
    ).toEqual(["pay", "decline"]);
    s = walk(takeOffer(s, "pay"), (x) => !!prevent(x, DEUS));
    s = step(s, prevent(s, DEUS)!);
    expect(s.runner.discardPile, "Deus X is trashed for its cost").toEqual([
      DEUS,
    ]);
    expect(seen(s).aside, "Prāna Condenser's counter").toEqual(["1 power"]);
    s = step(s, { type: "accept_damage" });
    s = walk(s, (x) => seen(x).aside.length === 0);
    expect(s.runner.hand.length, "cards left in the grip").toBe(grip - 1);
  });
});
