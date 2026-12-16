/**
 * TL-rulings batch g1 (gap-finder run G1, CR 1.7): how the game ends,
 * written from the rules and printed text alone.
 *
 * - CR 1.7.1: "The game ends when a player meets one of their win
 *   conditions."
 * - CR 1.7.2a: "A player with a score of 7 or more wins the game."
 *   CR 1.17.1: "The sum of all agenda points on agendas in a player's score
 *   area is that player's score." CR 10.3.1c: the win is checked at each
 *   checkpoint.
 * - CR 1.7.2b: "The Runner is flatlined immediately if they suffer more
 *   damage than they have cards in their grip. ... The Runner is also
 *   flatlined if, at the beginning of their discard step, their maximum
 *   hand size is less than 0." CR 5.5.3b: each core damage lowers the
 *   maximum hand size by 1.
 * - Notoriety: "Play only if you made a successful run on R&D, HQ, and
 *   Archives this turn. Add Notoriety to your score area as an agenda worth
 *   1 agenda point."
 * - The Black File: "The Corp cannot win the game except if you are
 *   flatlined. When your turn begins, place 1 power counter on this
 *   resource. If there are 3 or more hosted power counters, remove this
 *   resource from the game."
 * - Hangeki: "... add this operation to the Runner's score area as an agenda
 *   worth -1 agenda point."
 * - Public Sympathy: "Your maximum hand size is increased by 2."
 * - Cerebral Overwriter: "When the Runner accesses this asset while it is
 *   installed, you may pay 3[credit] to do X core damage. X is equal to the
 *   number of hosted advancement counters."
 * - Net Shield: "The first time each turn you would suffer net damage, you
 *   may pay 1[credit] to prevent 1 net damage."
 * - Snare!: "When the Runner accesses this asset anywhere except in
 *   Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and do
 *   3 net damage."
 * - Harmony Medtech: Biomedical Pioneer: "Each player needs 1 fewer agenda
 *   point to win the game." (card text wins, CR 1.2.1)
 * - Employee Strike: "This event is not trashed until another current is
 *   played or an agenda is scored. The Corp's identity loses its printed
 *   abilities." (CR 9.12.1d)
 * - Government Takeover is worth 6 agenda points, Hostile Takeover 1,
 *   Project Atlas 2.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  applyIntent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
} from "../../rulings/rulings-helpers.js";

/** Who has won, as the Runner's seat sees it (null while the game goes on). */
const winner = (s: GameState) => getPublicView(s, "runner").winner;
const runnerScore = (s: GameState) =>
  getPublicView(s, "runner").self.scorePoints;
const corpScore = (s: GameState) => getPublicView(s, "corp").self.scorePoints;

/**
 * Run HQ, take `cardId` as the random access, and steal it (CR 7.2.3). The
 * run is played on to its end unless the game ended.
 */
function stealFromHq(s: GameState, cardId: string): GameState {
  s = accessFromHq(startRun(s, "hq", "breach", null), cardId);
  s = must(s, { type: "steal_agenda", cardId });
  return !s.done && s.run ? passRun(s) : s;
}

/**
 * The default Corp identity may add a card from Archives to HQ when it
 * scores; it declines.
 */
function declineScoreChoice(s: GameState): GameState {
  const decline = s.pendingChoice?.options.find((o) => o.id === "decline");
  return decline ? act(s, { type: "choose_option", optionId: decline.id }) : s;
}

/**
 * Spend the active player's remaining clicks on credits, then play on to
 * `stop` (or a choice, or the game's end).
 */
function spendClicksThen(
  s: GameState,
  stop: (s: GameState) => boolean,
): GameState {
  const side = s.activeSide;
  const atAction = (x: GameState) =>
    x.timingKey === `${side}.takeAction` || x.activeSide !== side;
  for (s = drive(s, atAction); !s.done && atAction(s); s = drive(s, atAction)) {
    if (s.activeSide !== side || s[side].clicks === 0) break;
    s = must(s, { type: "basic_gain_credit" });
  }
  return s.done ? s : drive(s, stop);
}

describe("Notoriety as the 7th agenda point wins at once (CR 1.7.2a, 10.3.1c)", () => {
  // TL-rulings finding: the win itself holds, but playing Notoriety leaves it
  // in the Runner's score area marked rezzed, a new invariant problem
  // (RUNNER_CARD_REZZED, CR 8.1.4f: a Runner card is never rezzed) that
  // tests/setup/invariants.ts fails on. CR 8.1.4 was area 6 (done); filed to
  // area 10 (card flags), the next open area that touches the rezzed flag.
  it.skip("G1-7: the Runner at 6 points makes successful runs on R&D, HQ and Archives, plays Notoriety, and wins (CR 8.1.4f; filed, area 10)", () => {
    let s = newGame({ hq: ["government-takeover"], grip: ["notoriety"] });
    s = stealFromHq(s, "government-takeover-1");
    expect(runnerScore(s)).toBe(6);
    s = toRunnerAction(endTurn(s));

    for (const server of ["rd", "hq"] as const) {
      s = passRun(startRun(s, server, "breach", null));
    }
    // Archives is empty: the run is played to its end by passing.
    s = must(drive(s, atRunnerAction), {
      type: "basic_run",
      serverId: "archives",
    });
    s = drive(s, (x) => !x.run);
    s = play(s, "notoriety-1");
    expect(runnerScore(s)).toBe(7);
    expect(winner(s)).toBe("runner");
    expect(getPublicView(s, "corp").done).toBe(true);
  });
});

describe("The Black File leaving the game lets the Corp's 7 points win (CR 1.7.1, 10.3.1c)", () => {
  it("G1-8: the Corp reaches 7 points with The Black File installed and does not win; when its 3rd counter removes it from the game, the Corp wins without scoring again", () => {
    let s = newGame({
      hq: ["government-takeover", "hostile-takeover"],
      grip: ["the-black-file"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    });
    // Enough credits to advance both agendas; how the Corp got them is not
    // what this test is about.
    s.corp.credits = 20;

    // Corp turn 1: install Government Takeover (9 to advance), advance 2.
    s = corpInstall(s, "government-takeover-1", "new");
    s = advance(advance(s, "government-takeover-1"), "government-takeover-1");
    s = endTurn(endTurn(s));
    // Corp turn 2: advance 3 (5). Runner turn 2: install The Black File.
    for (let i = 0; i < 3; i++) s = advance(s, "government-takeover-1");
    s = endTurn(s);
    s = runnerInstall(s, "the-black-file-1");
    s = endTurn(s);
    // Corp turn 3: advance 3 (8). Runner turn 3: The Black File's 1st counter.
    for (let i = 0; i < 3; i++) s = advance(s, "government-takeover-1");
    s = endTurn(endTurn(s));
    // Corp turn 4: advance and score Government Takeover (6 points), then
    // install Hostile Takeover and advance it once. Runner turn 4: 2nd counter.
    s = declineScoreChoice(
      score(advance(s, "government-takeover-1"), "government-takeover-1"),
    );
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = endTurn(endTurn(s));
    // Corp turn 5: score Hostile Takeover: 7 points, and The Black File holds.
    s = declineScoreChoice(
      score(advance(s, "hostile-takeover-1"), "hostile-takeover-1"),
    );
    expect(corpScore(s)).toBe(7);
    expect(winner(s)).toBeNull();
    const scoredAreaBefore = [...s.corp.scoreArea];

    // The Runner's turn 5 begins: the 3rd counter removes The Black File.
    s = spendClicksThen(s, atRunnerAction);
    expect(s.cards["the-black-file-1"]!.zone).toBe("removed-from-game");
    expect(winner(s)).toBe("corp");
    expect(s.corp.scoreArea).toEqual(scoredAreaBefore);
  });
});

describe("a -1 agenda in the score area counts toward the score (CR 1.7.2a, 1.17.1)", () => {
  /**
   * Corp turn 1 installs Hostile Takeover and a PAD Campaign in remotes;
   * Runner turn 1 steals Government Takeover from HQ and trashes another
   * PAD Campaign accessed there; Corp turn 2 plays Hangeki or not; Runner
   * turn 2 steals Hostile Takeover from its remote.
   */
  function hangekiGame(playHangeki: boolean): GameState {
    let s = newGame({
      hq: [
        "government-takeover",
        "pad-campaign",
        "hangeki",
        "hostile-takeover",
        "pad-campaign",
      ],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "pad-campaign-2", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = endTurn(s);

    s = stealFromHq(s, "government-takeover-1");
    // The Runner trashes a Corp card this turn, paying its trash cost.
    s = accessFromHq(startRun(s, "hq", "breach", null), "pad-campaign-1");
    s = must(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    if (s.run) s = passRun(s);
    s = endTurn(s);

    if (playHangeki) {
      s = play(s, "hangeki-1");
      // The Corp chooses its installed PAD Campaign; the Runner declines to
      // access it, so Hangeki goes to the Runner's score area.
      const pad = s.pendingChoice?.options.find((o) =>
        o.id.includes("pad-campaign-2"),
      );
      if (pad) s = act(s, { type: "choose_option", optionId: pad.id });
      const decline = s.pendingChoice?.options.find(
        (o) => !o.id.includes("access") || o.id.includes("decline"),
      );
      if (decline) s = act(s, { type: "choose_option", optionId: decline.id });
      expect(engineIdScore(s)).toContain("hangeki-1");
      expect(runnerScore(s)).toBe(5);
    }
    s = toRunnerAction(endTurn(s));

    s = startRun(s, remote, "breach", null);
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    return must(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
  }

  const engineIdScore = (s: GameState) => s.runner.scoreArea;

  it("G1-9: at 5 points (Government Takeover 6, Hangeki -1) the Runner steals Hostile Takeover: 7 printed points, a score of 6, and no win", () => {
    const s = hangekiGame(true);
    expect(runnerScore(s)).toBe(6);
    expect(winner(s)).toBeNull();
  });

  it("G1-9 control: without Hangeki the same steal makes 7 and the Runner wins", () => {
    const s = hangekiGame(false);
    expect(runnerScore(s)).toBe(7);
    expect(winner(s)).toBe("runner");
  });
});

describe("a maximum hand size below 0 flatlines the Runner only at the beginning of its own discard step (CR 1.7.2b, 5.5.4a)", () => {
  /**
   * Cerebral Overwriter advanced 6 times over the Corp's first 3 turns; on
   * the Runner's turn 3 the Runner draws to 6 cards, runs its server and
   * the Corp pays 3 for 6 core damage, emptying the grip. The Runner then
   * draws Public Sympathy and, if `install`, installs it.
   */
  function overwritten(install: boolean): GameState {
    let s = newGame({
      hq: ["cerebral-overwriter"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
      stack: ["sure-gamble", "public-sympathy"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    });
    // Enough credits to advance 6 times and pay 3; how the Corp got them is
    // not what this test is about.
    s.corp.credits = 20;
    s = corpInstall(s, "cerebral-overwriter-1", "new");
    const remote = serverOf(s, "cerebral-overwriter-1");
    s = advance(advance(s, "cerebral-overwriter-1"), "cerebral-overwriter-1");
    s = endTurn(endTurn(s));
    for (let i = 0; i < 3; i++) s = advance(s, "cerebral-overwriter-1");
    s = endTurn(endTurn(s));
    s = advance(s, "cerebral-overwriter-1");
    s = toRunnerAction(endTurn(s));

    s = act(s, { type: "basic_draw" });
    expect(getPublicView(s, "runner").self.handCount).toBe(6);
    s = passRun(startRun(s, remote, "breach", null));
    const pay = s.pendingChoice?.options.find(
      (o) => !/decline|no|skip/i.test(o.id),
    );
    expect(pay, "the Corp may pay for Cerebral Overwriter").toBeDefined();
    s = act(s, { type: "choose_option", optionId: pay!.id });
    // The Runner has no prevention and suffers the damage.
    s = must(s, { type: "accept_damage" });
    if (s.run) s = passRun(s);
    expect(getPublicView(s, "runner").self.coreDamage).toBe(6);
    expect(getPublicView(s, "runner").self.handCount).toBe(0);
    expect(winner(s)).toBeNull();

    s = act(s, { type: "basic_draw" });
    if (install) s = runnerInstall(s, "public-sympathy-1");
    return s;
  }

  it("G1-10 (a): with 6 core damage, Public Sympathy installed before the discard step keeps the maximum hand size at 1: no flatline", () => {
    let s = overwritten(true);
    s = spendClicksThen(s, atCorpAction);
    expect(winner(s)).toBeNull();
    expect(getPublicView(s, "runner").opponent.clicks).toBe(3);
  });

  it("G1-10 (a) control: without Public Sympathy the maximum hand size is -1 and the Runner is flatlined at its discard step", () => {
    let s = overwritten(false);
    s = spendClicksThen(s, atCorpAction);
    expect(winner(s)).toBe("corp");
  });

  // TL-rulings finding: after the Corp trashes Public Sympathy, the Runner's
  // maximum hand size stays at 1 (6 core damage, +2 still counted), so the
  // Runner is never flatlined at its discard step. Public Sympathy's +2 must
  // end when it leaves play, leaving -1 (CR 1.7.2b, 5.5.3b). CR 1.7 was area
  // 16 (done); filed to cut C, as no open area owns a static ability that
  // outlives its card.
  it.skip("G1-10 (b): Public Sympathy trashed on the Corp's turn: no flatline at the Corp's discard step, nor at the Runner's next action; the Runner is flatlined at the beginning of its own discard step (CR 1.7.2b; filed, cut C)", () => {
    let s = overwritten(true);
    s = spendClicksThen(s, atCorpAction);
    expect(winner(s)).toBeNull();
    // The Runner is tagged; how the tag got there is not what this test is
    // about (CR 5.6.1: the Corp may trash a resource while it is).
    s.runner.tags = 1;
    s = act(s, { type: "basic_trash_resource", cardId: "public-sympathy-1" });
    expect(s.cards["public-sympathy-1"]!.zone).toBe("runner:heap");
    expect(winner(s)).toBeNull();

    s = spendClicksThen(s, atRunnerAction);
    expect(winner(s)).toBeNull();
    expect(getPublicView(s, "runner").self.clicks).toBe(4);
    expect(getPublicView(s, "runner").self.maxHandSize).toBe(-1);

    s = spendClicksThen(s, atCorpAction);
    expect(winner(s)).toBe("corp");
  });
});

describe("prevented damage is not suffered: the Runner is flatlined only by more damage than cards in the grip (CR 1.7.2b, 10.4)", () => {
  /** The Runner accesses Snare! in HQ with 2 cards in the grip; the Corp pays 4. */
  function snared(netShield: boolean): GameState {
    let s = newGame({
      hq: ["snare"],
      grip: netShield ? ["net-shield", "sure-gamble"] : ["sure-gamble"],
    });
    s = toRunnerAction(s);
    if (netShield) s = runnerInstall(s, "net-shield-1");
    expect(getPublicView(s, "runner").self.handCount).toBe(2);
    s = accessFromHq(startRun(s, "hq", "breach", null), "snare-1");
    s = drive(s, (x) => !!x.pendingChoice);
    const pay = s.pendingChoice?.options.find(
      (o) => !/decline|no|skip/i.test(o.id),
    );
    expect(pay, "the Corp may pay for Snare!").toBeDefined();
    s = act(s, { type: "choose_option", optionId: pay!.id });
    return s;
  }

  it("G1-11: with Net Shield the Runner prevents 1 of the 3 net damage, suffers 2, empties the grip and is not flatlined", () => {
    let s = snared(true);
    s = must(s, {
      type: "use_paid_ability",
      cardId: "net-shield-1",
      abilityId: "net-shield-prevent",
    });
    s = must(s, { type: "accept_damage" });
    s = drive(s, (x) => !x.run);
    const runner = getPublicView(s, "runner").self;
    expect(runner.handCount).toBe(0);
    expect(runner.discardPile).toHaveLength(2);
    expect(winner(s)).toBeNull();
  });

  it("G1-11 control: without Net Shield the 3 net damage is more than the 2 cards in the grip and the Runner is flatlined", () => {
    // With no prevention to offer, the damage is dealt at once.
    const s = snared(false);
    expect(winner(s)).toBe("corp");
  });
});

describe("no action is legal once the game has ended (CR 1.7.1)", () => {
  // TL-rulings finding: once the Runner has won, legalActions is empty but
  // applyAction and applyIntent still accept a pass_window (ok: true, no
  // events). After the game ends no action is taken, so the pass must be
  // refused (CR 1.7.1). CR 1.7 was area 16 (done); filed to area 11
  // (actions), the next open area that touches action legality.
  it.skip("G1-12: after the Runner's 7th point, legal actions are empty and a pass is refused (CR 1.7.1; filed, area 11)", () => {
    let s = newGame({ hq: ["government-takeover", "hostile-takeover"] });
    s = stealFromHq(s, "government-takeover-1");
    expect(winner(s)).toBeNull();
    s = stealFromHq(s, "hostile-takeover-1");
    expect(winner(s)).toBe("runner");

    expect(legalActions(s)).toEqual([]);
    // An action names no seat; the pass is refused for either.
    expect(applyAction(s, { type: "pass_window" }).ok).toBe(false);
    expect(applyIntent(s, { type: "pass_window" }).ok).toBe(false);
  });

  it("G1-12 control: before the 7th point the Runner may still act", () => {
    let s = newGame({ hq: ["government-takeover", "hostile-takeover"] });
    s = stealFromHq(s, "government-takeover-1");
    expect(legalActions(s).length).toBeGreaterThan(0);
  });
});

describe("Harmony Medtech: each player needs 1 fewer agenda point to win (CR 1.7.2a, 1.2.1)", () => {
  it("G1-15: the Runner steals to 6 points against Harmony Medtech and wins", () => {
    let s = newGame({
      corpIdentity: "harmony-medtech-biomedical-pioneer",
      hq: ["government-takeover"],
    });
    s = stealFromHq(s, "government-takeover-1");
    expect(runnerScore(s)).toBe(6);
    expect(winner(s)).toBe("runner");
  });

  it("G1-15 control: against a Corp identity without that ability, 6 points do not win", () => {
    let s = newGame({ hq: ["government-takeover"] });
    s = stealFromHq(s, "government-takeover-1");
    expect(runnerScore(s)).toBe(6);
    expect(winner(s)).toBeNull();
  });

  it("G1-15: Harmony Medtech scores to 6 points and wins", () => {
    let s = newGame({
      corpIdentity: "harmony-medtech-biomedical-pioneer",
      hq: ["government-takeover"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    });
    // Enough credits to advance 9 times; how the Corp got them is not what
    // this test is about.
    s.corp.credits = 20;
    s = installAndScore(s, "government-takeover-1");
    expect(corpScore(s)).toBe(6);
    expect(winner(s)).toBe("corp");
  });
});

describe("Employee Strike blanks Harmony Medtech until it is trashed (CR 9.12.1d, 1.7.2a)", () => {
  // TL-rulings finding: with Employee Strike in play (the Corp's identity
  // loses its printed abilities), the Runner still wins at 6 points: Harmony
  // Medtech's "1 fewer agenda point" is still applied (CR 9.12.1d: an effect
  // from an ability that is no longer present is not applied; CR 1.7.2a).
  // CR 9.12 is owned by the standardization program, not an open area;
  // filed to cut C.
  it.skip("G1-16: with Employee Strike active the Runner at 6 has not won; when the Corp scores 4 to 5, Strike is trashed and the Runner wins with 6 (CR 9.12.1d; filed, cut C)", () => {
    let s = newGame({
      corpIdentity: "harmony-medtech-biomedical-pioneer",
      hq: [
        "project-atlas",
        "project-atlas",
        "government-takeover",
        "hostile-takeover",
      ],
      grip: ["employee-strike"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    });
    // Enough credits to advance three agendas; how the Corp got them is not
    // what this test is about.
    s.corp.credits = 20;
    s = installAndScore(s, "project-atlas-1");
    s = installAndScore(s, "project-atlas-2");
    expect(corpScore(s)).toBe(4);
    s = toRunnerAction(endTurn(s));

    s = play(s, "employee-strike-1");
    s = stealFromHq(s, "government-takeover-1");
    expect(runnerScore(s)).toBe(6);
    expect(winner(s)).toBeNull();
    s = endTurn(s);

    s = installAndScore(s, "hostile-takeover-1");
    expect(corpScore(s)).toBe(5);
    expect(s.cards["employee-strike-1"]!.zone).toBe("runner:heap");
    expect(winner(s)).toBe("runner");
  });
});
