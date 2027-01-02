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
