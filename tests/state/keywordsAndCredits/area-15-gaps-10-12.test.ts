/**
 * Sabotage (CR 10.12): cards that move while the sabotage, a run or another
 * ability is still resolving, two abilities pending at once, and which cards
 * the Corp may name.
 *
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Where the Corp picks cards, the test also compares what each seat sees
 * before and after the pick (CR 4.4.6c, 10.12.2a, 10.12.2b).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  type Deal,
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HOSTILE = "hostile-takeover-1";
const PAD = "pad-campaign-1";
const MARROW = "marrow-1";
const NGA = "nga-1";
const ESA = "esa-afontov-eco-insurrectionist";

const hedgeFunds = (n: number) => Array<string>(n).fill("hedge-fund");

/** A game whose Corp identity does nothing here, so no other choice opens. */
const deal = (cards: Deal) =>
  newGame({ corpIdentity: "nbn-making-news", ...cards });

/** The Corp trashes `fromHq`, and the rest from the top of R&D (CR 10.12.2). */
const sabotageWith = (fromHq: string[]) => ({
  type: "resolve_sabotage" as const,
  hqCardIds: fromHq,
});

const seats = (s: GameState) => ({
  corp: engineIdView(s, "corp"),
  runner: engineIdView(s, "runner"),
});

/** The Runner's whole view names neither the card nor its title. */
function expectHiddenFromRunner(s: GameState, ...ids: string[]) {
  const seen = JSON.stringify(engineIdView(s, "runner"));
  for (const id of ids) {
    expect(seen).not.toContain(id);
    expect(seen).not.toContain(s.cards[id]!.title);
  }
}

/** The Corp, and only the Corp, is choosing cards to sabotage. */
function expectCorpIsChoosing(s: GameState) {
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(legalActions(s).map((a) => a.type)).toContain("resolve_sabotage");
}

/** These cards are in Archives, in any order, each facedown or each faceup. */
function expectArchives(s: GameState, ids: string[], faceup: boolean) {
  expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder(ids));
  for (const id of ids) expect(s.cards[id]!.faceup).toBe(faceup);
}

/** The Runner installs Nga, runs `server` successfully and stops at its offer. */
function ngaRun(cards: Deal, server: ServerId): GameState {
  const s = runnerInstall(endTurn(deal({ ...cards, grip: ["nga"] })), NGA);
  return passRun(
    step(toRunnerAction(s), { type: "basic_run", serverId: server }),
  );
}

/** The run plays on, the Runner passing, accessing and stealing, until it ends. */
const finishRun = (s: GameState) => walk(s, (x) => !x.run);

const useNga = (s: GameState) => takeOffer(s, "sabotage");

describe("a card sabotaged by Nga before the breach (CR 6.9.5a, 6.9.5b, 10.12.2)", () => {
  const archives = () =>
    ngaRun(
      { hq: ["hostile-takeover"], rd: ["hedge-fund", "pad-campaign"] },
      "archives",
    );

  it("an agenda the Corp trashes from HQ as the run on Archives succeeds is turned faceup by the breach and must be stolen in that run (CR 7.5.2, 7.1.6)", () => {
    let s = useNga(archives());
    expectCorpIsChoosing(s);
    expectHiddenFromRunner(s, HOSTILE);

    s = walk(
      step(s, sabotageWith([HOSTILE])),
      (x) => !x.run || legalActions(x).some((a) => a.type === "access_card"),
    );
    expect(seats(s).runner.opponent.discardPileFaceup).toContain(HOSTILE);
    s = step(s, { type: "access_card", cardId: HOSTILE });
    s = walk(s, (x) => {
      const legal = legalActions(x).map((a) => a.type);
      return !x.run || legal.includes("steal_agenda");
    });
    expect(legalActions(s).map((a) => a.type)).not.toContain("finish_access");
    s = finishRun(s);
    expect(s.runner.scoreArea).toEqual([HOSTILE]);
    expect(s.corp.discardPile).toEqual([]);
  });

  it("a card trashed from the top of R&D as the run on Archives succeeds is faceup and accessed in that run (CR 7.5.2, 10.12.2a)", () => {
    let s = useNga(archives());
    expect(s.corp.deck[0]).toBe(PAD);
    expectHiddenFromRunner(s, PAD);
    s = step(s, sabotageWith([]));
    s = walk(
      s,
      (x) => !x.run || legalActions(x).some((a) => a.type === "access_card"),
    );
    expect(legalActions(s)).toContainEqual({
      type: "access_card",
      cardId: PAD,
    });
    s = finishRun(s);
    expectArchives(s, [PAD], true);
    expect(s.corp.hand).toContain(HOSTILE);
  });

  it("control: when the Runner declines Nga, the agenda stays in HQ and is not stolen", () => {
    const s = finishRun(declineOffer(archives()));
    expect(s.corp.hand).toContain(HOSTILE);
    expect(s.runner.scoreArea).toEqual([]);
  });

  const rd = () =>
    ngaRun(
      {
        hq: ["hedge-fund"],
        rd: ["hedge-fund", "hostile-takeover", "pad-campaign"],
      },
      "rd",
    );

  it("on a run on R&D, an agenda sabotaged from the top goes facedown to Archives and the Runner accesses the card under it, never seeing the agenda (CR 10.12.2a, 4.4.6c)", () => {
    let s = useNga(rd());
    expectCorpIsChoosing(s);
    expect(s.corp.deck.slice(0, 2)).toEqual([HOSTILE, PAD]);
    expectHiddenFromRunner(s, HOSTILE, PAD);
    // The Corp cannot look at the card before deciding (CR 10.12.2b).
    expect(JSON.stringify(seats(s).corp)).not.toContain(HOSTILE);

    s = step(s, sabotageWith([]));
    expect(seats(s).corp.self.discardPile).toEqual([HOSTILE]);
    expectHiddenFromRunner(s, HOSTILE);
    s = walk(s, (x) => !x.run || !!seats(x).runner.run?.accessingCardId);
    expect(seats(s).runner.run?.accessingCardId).toBe(PAD);
    s = finishRun(s);
    expect(s.runner.scoreArea).toEqual([]);
    expectArchives(s, [HOSTILE], false);
    expectHiddenFromRunner(s, HOSTILE);
  });

  it("control: on a run on R&D, when the Corp trashes a card from HQ instead, the Runner accesses the agenda on top and steals it", () => {
    const s = finishRun(step(useNga(rd()), sabotageWith(["hedge-fund-1"])));
    expect(s.runner.scoreArea).toEqual([HOSTILE]);
    expectArchives(s, ["hedge-fund-1"], false);
  });

  it("on a run on HQ, when the Corp trashes its only card in HQ, the Runner has no card there to access (CR 6.9.5a, 6.9.5b)", () => {
    // The Corp's one card is the agenda, drawn as turn 1 begins.
    let s = useNga(ngaRun({ rd: ["hostile-takeover"] }, "hq"));
    expect(s.corp.hand).toEqual([HOSTILE]);
    s = finishRun(step(s, sabotageWith([HOSTILE])));
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual([]);
    expectArchives(s, [HOSTILE], false);
    expectHiddenFromRunner(s, HOSTILE);
  });

  it("control: on a run on HQ, when the Corp trashes the top card of R&D, the Runner steals the agenda in HQ", () => {
    let s = useNga(ngaRun({ rd: ["hostile-takeover"] }, "hq"));
    s = finishRun(step(s, sabotageWith([])));
    expect(s.runner.scoreArea).toEqual([HOSTILE]);
  });
});

describe("two Time Bombs go off as the same turn begins (CR 9.2.8d, 10.12.3a)", () => {
  /**
   * The Runner's fourth turn begins: HQ holds 5 cards and R&D 4, and each
   * Time Bomb installed on turn 1 gets its third power counter.
   */
  function bombsGoOff(copies: number): GameState {
    let s = deal({
      hq: ["hostile-takeover"],
      rd: hedgeFunds(12),
      grip: Array<string>(copies).fill("time-bomb"),
    });
    // R&D starts at 7 cards; the Corp draws one on each of turns 2 to 4.
    setZone(s, "corp:rd", s.corp.deck.slice(0, 7));
    s = passRun(step(endTurn(s), { type: "basic_run", serverId: "archives" }));
    for (let n = 1; n <= copies; n++) s = runnerInstall(s, `time-bomb-${n}`);
    for (let turn = 0; turn < 5; turn++) s = endTurn(s);
    s = toTurnBeginChoice(s, "runner");
    // The Runner may be asked which of the two goes first.
    if (s.pendingChoice!.chooser === "runner") {
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice!.options[0]!.id,
      });
    }
    expect([s.corp.hand.length, s.corp.deck.length]).toEqual([5, 4]);
    return s;
  }

  it.skip("the Corp decides two separate sabotages of 3: after taking none from HQ for the first, it must take at least 2 from HQ for the second, as R&D has 1 card left (filed, area 15)", () => {
    let s = bombsGoOff(2);
    const top = s.corp.deck.slice(0, 3);
    const last = s.corp.deck[3]!;
    expectCorpIsChoosing(s);
    for (const id of s.corp.deck) {
      expect(JSON.stringify(seats(s).corp)).not.toContain(`"${id}"`);
    }

    s = step(s, sabotageWith([]));
    // The first is finished: the Corp may look at the 3 cards (CR 4.4.6c).
    expect(anyOrder(seats(s).corp.self.discardPile)).toEqual(anyOrder(top));
    expect(seats(s).runner.opponent.discardPileFaceup).toEqual([]);
    expect(s.pendingChoice?.chooser, "a second sabotage is open").toBe("corp");
    expect(JSON.stringify(seats(s).corp)).not.toContain(`"${last}"`);

    const [a, b, c] = s.corp.hand as [string, string, string];
    expect(applyAction(s, sabotageWith([])).ok).toBe(false);
    expect(applyAction(s, sabotageWith([a])).ok).toBe(false);
    const three = step(s, sabotageWith([a, b, c]));
    expect(three.corp.deck).toEqual([last]);
    s = step(s, sabotageWith([a, b]));
    expectArchives(s, [...top, last, a, b], false);
    expect(seats(s).runner.opponent.discardPileFaceup).toEqual([]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["time-bomb-1", "time-bomb-2"]),
    );
  });

  it("control: one Time Bomb in the same position trashes 3 cards, and the Corp may take none of them from HQ", () => {
    let s = bombsGoOff(1);
    const top = s.corp.deck.slice(0, 3);
    s = toRunnerAction(step(s, sabotageWith([])));
    expectArchives(s, top, false);
    expect(s.corp.hand).toHaveLength(5);
    expect(s.runner.discardPile).toEqual(["time-bomb-1"]);
  });
});

describe("Esâ Afontov sabotages while an agenda in R&D is being accessed (CR 7.1.7, 7.2.1)", () => {
  const ICE = "ice-wall-1";

  /**
   * Kill Switch does 1 core damage as the Runner accesses the agenda on top
   * of R&D, and Esâ is used. Returns at the Corp's sabotage 2, with 2 cards
   * in HQ.
   */
  function esaMidAccess(eye = false): GameState {
    let s = deal({
      runnerIdentity: ESA,
      hq: ["kill-switch", "hedge-fund"],
      rd: ["hedge-fund", "hostile-takeover", "pad-campaign", "ice-wall"],
      grip: [...(eye ? ["the-makers-eye"] : []), ...spareCards],
    });
    s = endTurn(play(s, "kill-switch-1"));
    expect(s.corp.deck.slice(0, 3)).toEqual([HOSTILE, PAD, ICE]);
    expect(s.corp.hand).toHaveLength(2);
    if (eye) {
      s = act(s, {
        type: "play_event",
        cardId: "the-makers-eye-1",
        serverId: "rd",
      });
    } else s = step(s, { type: "basic_run", serverId: "rd" });
    const cards = [s.runner.hand.length, s.runner.deck.length];
    s = walk(
      s,
      (x) => !!x.pendingChoice?.options.some((o) => o.id === "draw-sabotage"),
    );
    s = takeOffer(s, "draw-sabotage");
    // 1 core damage, then Esâ's draw, both before the Corp decides.
    expect([s.runner.hand.length, s.runner.deck.length]).toEqual([
      cards[0]!,
      cards[1]! - 1,
    ]);
    expectCorpIsChoosing(s);
    return s;
  }
  const spareCards = ["sure-gamble", "sure-gamble", "sure-gamble"];

  it.skip("when the agenda being accessed is trashed from the top of R&D, its access ends, nothing is stolen, and the run finishes (filed, area 15)", () => {
    let s = esaMidAccess();
    // The Corp cannot look at the second card before deciding (CR 10.12.2b).
    expect(JSON.stringify(seats(s).corp)).not.toContain(PAD);
    expectHiddenFromRunner(s, PAD);

    s = step(s, sabotageWith([]));
    expectArchives(s, [HOSTILE, PAD], false);
    expect(s.corp.deck[0]).toBe(ICE);
    expect(anyOrder(seats(s).corp.self.discardPile)).toEqual(
      anyOrder([HOSTILE, PAD]),
    );
    expectHiddenFromRunner(s, PAD);

    expect(legalActions(s), "a player has a legal action").not.toEqual([]);
    s = finishRun(s);
    expect(s.runner.scoreArea).toEqual([]);
    expectArchives(s, [HOSTILE, PAD], false);
    expect(toRunnerAction(s).runner.clicks).toBe(3);
  });

  it.skip("with accesses left from The Maker's Eye, the Runner goes on to access the new top card of R&D (filed, area 15, CR 7.4.7a)", () => {
    let s = step(esaMidAccess(true), sabotageWith([]));
    expect(legalActions(s), "a player has a legal action").not.toEqual([]);
    s = walk(
      s,
      (x) => !x.run || legalActions(x).some((a) => a.type === "access_card"),
    );
    expect(legalActions(s)).toContainEqual({
      type: "access_card",
      cardId: ICE,
    });
  });

  it("control: when the Corp trashes both cards from HQ, the Runner is still accessing the agenda and must steal it (CR 7.1.6)", () => {
    let s = esaMidAccess();
    const hq = [...s.corp.hand];
    s = step(s, sabotageWith(hq));
    s = walk(
      s,
      (x) => !x.run || legalActions(x).some((a) => a.type === "steal_agenda"),
    );
    expect(legalActions(s).map((a) => a.type)).not.toContain("finish_access");
    s = finishRun(s);
    expect(s.runner.scoreArea).toEqual([HOSTILE]);
    for (const id of hq) {
      expect(s.corp.discardPile).toContain(id);
      expect(s.cards[id]!.faceup).toBe(false);
    }
    expect(s.corp.deck[0]).toBe(PAD);
  });
});

/** Advance `agenda` to `n` counters, over as many Corp turns as it takes. */
function advanceOverTurns(s: GameState, agenda: string, n: number): GameState {
  while ((s.cards[agenda]!.advancementCounters ?? 0) < n) {
    s = s.corp.clicks > 0 ? advance(s, agenda) : toCorpAction(endTurn(s));
  }
  return s;
}

const marrowGrip = ["marrow", "sure-gamble", "sure-gamble"];

describe("Marrow and the scored agenda's own ability are both pending (CR 9.2.8b, 9.2.8e)", () => {
  it("the Corp draws Midnight-3 Arcology's 3 cards before it decides Marrow's sabotage, so a drawn card may be trashed, or the card that was fourth from the top of R&D", () => {
    let s = deal({
      hq: ["midnight-3-arcology"],
      rd: hedgeFunds(20),
      grip: marrowGrip,
    });
    s = corpInstall(s, "midnight-3-arcology-1", "new");
    s = toCorpAction(endTurn(runnerInstall(endTurn(s), MARROW)));
    s = advanceOverTurns(s, "midnight-3-arcology-1", 4);
    const hq = [...s.corp.hand];
    const drawn = s.corp.deck.slice(0, 3);
    const fourth = s.corp.deck[3]!;
    s = score(s, "midnight-3-arcology-1");
    expectCorpIsChoosing(s);
    expect(anyOrder(s.corp.hand)).toEqual(anyOrder([...hq, ...drawn]));
    expect(JSON.stringify(seats(s).corp)).not.toContain(`"${fourth}"`);
    const before = seats(s).runner.opponent;

    const fromHq = step(s, sabotageWith([drawn[2]!]));
    expectArchives(fromHq, [drawn[2]!], false);
    expect(fromHq.corp.deck[0]).toBe(fourth);

    s = step(s, sabotageWith([]));
    expectArchives(s, [fourth], false);
    const after = seats(s).runner.opponent;
    expect(seats(s).corp.self.discardPile).toEqual([fourth]);
    expect(after.discardPileFaceup).toEqual([]);
    expect(after.handCount).toBe(before.handCount);
    expect(after.deckCount).toBe(before.deckCount - 1);
  });

  /** Regenesis was just scored, with an agenda facedown in Archives from turn 1. */
  function scoreRegenesis(): GameState {
    let s = deal({
      hq: ["regenesis", ...hedgeFunds(5)],
      rd: ["hostile-takeover", ...hedgeFunds(20)],
      grip: marrowGrip,
    });
    s = corpInstall(s, "regenesis-1", "new");
    // The Corp discards down to 5: the agenda, the card it drew last.
    s = endTurn(s);
    expectArchives(s, [HOSTILE], false);
    s = toTurnBeginChoice(runnerInstall(s, MARROW), "corp");
    // The engine stops here once for the agenda in Archives.
    s = act(s, { type: "choose_option", optionId: "continue" });
    s = advanceOverTurns(toCorpAction(s), "regenesis-1", 3);
    expectArchives(s, [HOSTILE], false);
    return score(s, "regenesis-1");
  }

  it("the Corp may still add an agenda from Archives with Regenesis, as Marrow's sabotage puts a card there only later (CR 9.2.8b)", () => {
    let s = scoreRegenesis();
    expectArchives(s, [HOSTILE], false);
    s = takeOffer(s, "Hostile Takeover");
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder(["regenesis-1", HOSTILE]),
    );
  });

  it.skip("after the Corp uses Regenesis, Marrow's sabotage 1 still resolves (filed, area 11, CR 9.2.8b, 9.2.8e)", () => {
    let s = takeOffer(scoreRegenesis(), "Hostile Takeover");
    const top = s.corp.deck[0]!;
    expect(s.pendingChoice?.chooser, "Marrow's sabotage is open").toBe("corp");
    s = step(s, sabotageWith([]));
    expectArchives(s, [top], false);
  });
});

describe("Kimberlite Field may trash Marrow while Marrow's sabotage is pending (CR 9.6.10, 9.2.8b)", () => {
  const KIMBERLITE = "kimberlite-field-1";

  /** Kimberlite Field was just scored with Marrow installed. */
  function scoreKimberlite(pad: boolean): GameState {
    let s = deal({
      hq: ["kimberlite-field", "pad-campaign"],
      rd: hedgeFunds(20),
      grip: marrowGrip,
    });
    s = corpInstall(s, KIMBERLITE, "new");
    if (pad) s = rez(corpInstall(s, PAD, "new"), PAD);
    s = toCorpAction(endTurn(runnerInstall(endTurn(s), MARROW)));
    s = advanceOverTurns(s, KIMBERLITE, 4);
    expect(s.corp.discardPile).toEqual([]);
    return score(s, KIMBERLITE);
  }

  // Today Marrow's sabotage never opens after Kimberlite Field at all (the
  // skipped control below), so this test proves little until that is fixed.
  it("when the Corp trashes PAD Campaign and then Marrow, there is no sabotage and the Corp chooses nothing more", () => {
    let s = scoreKimberlite(true);
    const { hand, deck } = s.corp;
    s = act(s, { type: "choose_option", optionId: `trash:${PAD}` });
    // Marrow is the only card it may trash; the Corp may be asked to pick it.
    if (s.pendingChoice) s = takeOffer(s, "Marrow");
    expect(s.runner.discardPile).toContain(MARROW);
    expect(s.pendingChoice).toBeNull();
    s = toCorpAction(s);
    expect([s.corp.hand, s.corp.deck]).toEqual([hand, deck]);
    expect(s.corp.discardPile).toEqual([PAD]);
  });

  it.skip("control: when the Corp declines Kimberlite Field, Marrow is still installed and its sabotage 1 resolves (filed, area 11, CR 9.2.8)", () => {
    let s = declineOffer(scoreKimberlite(true));
    const top = s.corp.deck[0]!;
    expect(s.runner.discardPile).not.toContain(MARROW);
    expect(s.pendingChoice?.chooser, "Marrow's sabotage is open").toBe("corp");
    s = step(s, sabotageWith([]));
    expectArchives(s, [top], false);
  });

  it("control: when the Corp has no rezzed card to trash, Marrow's sabotage 1 resolves", () => {
    let s = scoreKimberlite(false);
    const top = s.corp.deck[0]!;
    expectCorpIsChoosing(s);
    s = step(s, sabotageWith([]));
    expectArchives(s, [top], false);
  });
});

describe("Nga's last power counter pays for its sabotage (CR 9.11.4f, 9.1.2a, 9.6.12)", () => {
  /** Nga's offer on a run on Archives, after `used` counters on earlier turns. */
  function ngaAfter(used: number): GameState {
    let s = ngaRun({ rd: hedgeFunds(20) }, "archives");
    for (let n = 0; n < used; n++) {
      s = finishRun(step(useNga(s), sabotageWith([])));
      s = toRunnerAction(endTurn(endTurn(toRunnerAction(s))));
      s = passRun(step(s, { type: "basic_run", serverId: "archives" }));
    }
    return s;
  }

  it("Nga is trashed as it empties, before the Corp chooses, the sabotage 1 still resolves, and later runs offer nothing", () => {
    let s = useNga(ngaAfter(2));
    expect(s.runner.discardPile).toContain(NGA);
    expectCorpIsChoosing(s);
    const archives = [...s.corp.discardPile];
    const top = s.corp.deck[0]!;
    s = finishRun(step(s, sabotageWith([])));
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([...archives, top]));

    s = toRunnerAction(endTurn(endTurn(toRunnerAction(s))));
    s = passRun(step(s, { type: "basic_run", serverId: "archives" }));
    expect([s.run, s.pendingChoice]).toEqual([null, null]);
  });

  it("control: Nga stays installed while the Corp chooses for its second counter", () => {
    const s = useNga(ngaAfter(1));
    expect(s.runner.discardPile).not.toContain(NGA);
    expect(s.cards[NGA]!.powerCounters).toBe(1);
    expectCorpIsChoosing(s);
  });
});

describe("which cards the Corp may name for a sabotage (CR 10.12.2)", () => {
  /** Time Bomb goes off: 4 cards in HQ, 10 in R&D, 1 installed, 1 in Archives. */
  function bombWithBoard(): GameState {
    let s = deal({
      hq: ["pad-campaign", "hedge-fund"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"].concat(
        ["hostile-takeover", "ice-wall", "enigma"],
        hedgeFunds(12),
      ),
      grip: ["time-bomb"],
    });
    setZone(s, "corp:rd", s.corp.deck.slice(0, 13));
    s = play(corpInstall(s, PAD, "new"), "hedge-fund-1");
    s = passRun(step(endTurn(s), { type: "basic_run", serverId: "archives" }));
    s = runnerInstall(s, "time-bomb-1");
    for (let turn = 0; turn < 5; turn++) s = endTurn(s);
    s = toTurnBeginChoice(s, "runner");
    expect([s.corp.hand.length, s.corp.deck.length]).toEqual([4, 10]);
    expect(s.corp.deck.slice(0, 3)).toEqual([
      HOSTILE,
      "ice-wall-1",
      "enigma-1",
    ]);
    return s;
  }

  it("only cards in HQ may be named: a card in R&D, an installed card and a card in Archives are refused, and the sabotage stays open", () => {
    const s = bombWithBoard();
    expectCorpIsChoosing(s);
    const named = [HOSTILE, "enigma-1", PAD, "hedge-fund-1"];
    const before = structuredClone(s);
    for (const id of named) {
      const one = applyAction(s, sabotageWith([id]));
      expect(one.ok, `naming ${id}`).toBe(false);
      const withHq = applyAction(s, sabotageWith([s.corp.hand[0]!, id]));
      expect(withHq.ok, `naming ${id} with a card in HQ`).toBe(false);
      const option = applyAction(s, {
        type: "choose_option",
        optionId: `sabotage-hq:${id}`,
      });
      expect(option.ok, `picking ${id}`).toBe(false);
    }
    expect(s).toEqual(before);
    // A refusal does not tell the Corp what a card in R&D is (CR 10.12.2b).
    for (const id of [HOSTILE, "enigma-1"]) {
      const refused = applyAction(s, sabotageWith([id]));
      expect(JSON.stringify(refused.ok ? "" : refused.error)).not.toContain(
        s.cards[id]!.title,
      );
    }
    // Control: a card in HQ may be named, with the rest from R&D.
    const hqCard = s.corp.hand[0]!;
    const after = step(s, sabotageWith([hqCard]));
    expectArchives(
      {
        ...after,
        corp: {
          ...after.corp,
          discardPile: after.corp.discardPile.filter(
            (id) => id !== "hedge-fund-1",
          ),
        },
      },
      [hqCard, HOSTILE, "ice-wall-1"],
      false,
    );
  });

  it("only the Corp chooses, and the Runner sees neither the cards offered nor the cards trashed (CR 10.12.2, 10.12.2a, 4.4.6c)", () => {
    let s = bombWithBoard();
    expect(s.pendingChoice?.chooser).toBe("corp");
    const offered = seats(s).corp.pendingChoice!.options.map((o) => o.id);
    expect(anyOrder(offered)).toEqual(
      anyOrder(s.corp.hand.map((id) => `sabotage-hq:${id}`)),
    );
    expectHiddenFromRunner(s, ...s.corp.hand, HOSTILE, "ice-wall-1");
    const before = seats(s).runner.opponent;

    const picked = s.corp.hand[0]!;
    s = step(s, sabotageWith([picked]));
    expectHiddenFromRunner(s, picked, HOSTILE, "ice-wall-1");
    const after = seats(s).runner.opponent;
    expect(after.discardPileFaceup).toEqual(before.discardPileFaceup);
    expect(after.handCount).toBe(before.handCount - 1);
    expect(after.deckCount).toBe(before.deckCount - 2);
    for (const id of [picked, HOSTILE, "ice-wall-1"]) {
      expect(seats(s).corp.self.discardPile).toContain(id);
    }
  });

  it("with 2 cards in HQ and a sabotage of 2, the Corp may take none, either one or both from HQ, and the rest from the top of R&D (CR 10.12.3b)", () => {
    // Stimhack's core damage as the run ends lets Esâ draw 1 and sabotage 2.
    let s = deal({
      runnerIdentity: ESA,
      hq: ["ipo"],
      rd: ["hostile-takeover", "pad-campaign", "enigma"],
      grip: ["stimhack", "sure-gamble", "sure-gamble"],
    });
    s = act(endTurn(s), {
      type: "play_event",
      cardId: "stimhack-1",
      serverId: "archives",
    });
    s = takeOffer(s, "draw-sabotage");
    expectCorpIsChoosing(s);
    expect(anyOrder(s.corp.hand)).toEqual(anyOrder(["ipo-1", HOSTILE]));
    const [first, second] = s.corp.deck as [string, string];
    const splits: [string[], string[]][] = [
      [[], [first, second]],
      [["ipo-1"], [first]],
      [[HOSTILE], [first]],
      [["ipo-1", HOSTILE], []],
    ];
    for (const [fromHq, fromRd] of splits) {
      const after = step(s, sabotageWith(fromHq));
      expectArchives(after, [...fromHq, ...fromRd], false);
    }
  });
});
