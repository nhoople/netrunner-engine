/**
 * Quest Completed and Hangeki can access a Corp card installed onto another
 * installed card, through the normal access (written from the rules and the
 * printed text alone, TL-backfill-2).
 *
 * Quest Completed: "Play only if you made a successful run on R&D, HQ, and
 * Archives this turn. Access 1 installed card (non-ice)."
 * Hangeki: "Play only if the Runner trashed a Corp card during their last
 * turn and you have at least 1 installed card. Choose 1 of your installed
 * cards. The Runner may access that card. If they do, remove this operation
 * from the game; otherwise, add this operation to the Runner's score area as
 * an agenda worth -1 agenda point."
 * Full Immersion RecStudio: "can host up to 2 assets and/or agendas."
 * Worlds Plaza: "[click]: Install an asset from HQ on Worlds Plaza and rez
 * it, lowering its rez cost by 2, if able."
 *
 * CR 8.5.1a: "Cards and counters can also be installed onto other cards if
 * either the card being installed onto or the card or counter being
 * installed has an ability allowing this. The relationship created this way
 * is called hosting". CR 1.13.2: "The state of being hosted is distinct, but
 * not exclusive from, the state of being installed." CR 1.13.6a: such a host
 * "is permitted as an eligible installation destination". So a card on
 * RecStudio or Worlds Plaza is an installed card, and each card can choose it.
 *
 * The access follows CR 7.2: 7.1.5 "The Runner always has the ability
 * "Access → Pay the trash cost of the accessed card: Trash it."" and 7.2.3
 * "If the accessed card is an agenda, the Runner must steal it."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const STUDIO = "full-immersion-recstudio-1";
const PLAZA = "worlds-plaza-1";
const PAD = "pad-campaign-1";
const PAD2 = "pad-campaign-2";
const SLEEPERS = "domestic-sleepers-1";
const QUEST = "quest-completed-1";
const HANGEKI = "hangeki-1";

function hostOn(s: GameState, cardId: string, hostId: string): GameState {
  return act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "host_card", hostId },
  });
}

/** The option of the open choice that names `cardId`. */
function optionFor(s: GameState, cardId: string): string {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option for ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return option.id;
}

/** Take `action`, which must be legal now, without passing any window first. */
function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * The Runner's turn after the Corp hosts `hosted` on a rezzed RecStudio in a
 * remote: they make successful runs on R&D, HQ and Archives (3 clicks) so
 * Quest Completed may be played with the 4th.
 */
function questCompletedReadyOnStudio(hosted: string): GameState {
  let s = newGame({
    hq: ["full-immersion-recstudio", "pad-campaign", "domestic-sleepers"],
    grip: ["quest-completed"],
  });
  // Only the real cards dealt, out of the way of the access choices.
  setZone(s, "corp:hq", [STUDIO, PAD, SLEEPERS]);
  setZone(s, "runner:grip", [QUEST]);
  s = corpInstall(s, STUDIO, "new");
  s = rez(s, STUDIO);
  s = hostOn(s, hosted, STUDIO);
  s = endTurn(s);
  for (const server of ["rd", "hq", "archives"] as const) {
    s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
    s = passRun(s);
  }
  // Enough credits to pay a trash cost of 4: how they got there is not
  // what this test is about.
  s.runner.credits = 10;
  return toRunnerAction(s);
}

describe("Quest Completed accesses a card installed onto another installed card (CR 8.5.1a, 1.13.2, 1.13.6a)", () => {
  it("an asset installed on Full Immersion RecStudio can be chosen, and the Runner may pay its trash cost to trash it (CR 7.1.5)", () => {
    let s = questCompletedReadyOnStudio(PAD);
    expect(s.cards[PAD]?.hostId).toBe(STUDIO);
    s = play(s, QUEST);
    s = act(s, { type: "choose_option", optionId: optionFor(s, PAD) });
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: PAD,
    });
    const before = snapshot(s);
    const after = take(s, { type: "trash_accessed", cardId: PAD });
    expect(after.corp.discardPile).toContain(PAD);
    expectStateDelta(before, after, { "runner.credits": -4 });
  });

  it("an agenda installed on Full Immersion RecStudio can be chosen, and the Runner steals it (CR 7.2.3)", () => {
    let s = questCompletedReadyOnStudio(SLEEPERS);
    expect(s.cards[SLEEPERS]?.hostId).toBe(STUDIO);
    s = play(s, QUEST);
    s = act(s, { type: "choose_option", optionId: optionFor(s, SLEEPERS) });
    s = act(s, { type: "steal_agenda", cardId: SLEEPERS });
    expect(s.runner.scoreArea).toContain(SLEEPERS);
  });

  it("an asset installed on Worlds Plaza can be chosen, and the Runner may pay its trash cost to trash it (CR 7.1.5)", () => {
    let s = newGame({
      hq: ["worlds-plaza", "pad-campaign"],
      grip: ["quest-completed"],
    });
    setZone(s, "corp:hq", [PLAZA, PAD]);
    setZone(s, "runner:grip", [QUEST]);
    s = corpInstall(s, PLAZA, "new");
    s = rez(s, PLAZA);
    s = act(s, {
      type: "use_paid_ability",
      cardId: PLAZA,
      abilityId: "worlds-plaza-install",
    });
    if (s.pendingChoice) {
      s = act(s, { type: "choose_option", optionId: optionFor(s, PAD) });
    }
    expect(s.cards[PAD]?.hostId).toBe(PLAZA);
    s = endTurn(s);
    for (const server of ["rd", "hq", "archives"] as const) {
      s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
      s = passRun(s);
    }
    // Enough credits to pay a trash cost of 4 (not what this test is about).
    s.runner.credits = 10;
    s = play(toRunnerAction(s), QUEST);
    s = act(s, { type: "choose_option", optionId: optionFor(s, PAD) });
    const before = snapshot(s);
    const after = act(s, { type: "trash_accessed", cardId: PAD });
    expect(after.corp.discardPile).toContain(PAD);
    expectStateDelta(before, after, { "runner.credits": -4 });
  });
});

/**
 * The Corp's second turn: RecStudio rezzed in a remote with `hosted` on it,
 * and the Runner trashed PAD Campaign 2 from another remote during their
 * last turn, so Hangeki may be played.
 */
function hangekiReady(hosted: string): GameState {
  let s = newGame({
    hq: [
      "full-immersion-recstudio",
      "pad-campaign",
      "pad-campaign",
      "domestic-sleepers",
      "hangeki",
    ],
  });
  setZone(s, "corp:hq", [STUDIO, PAD, PAD2, SLEEPERS, HANGEKI]);
  setZone(s, "runner:grip", []);
  s = corpInstall(s, STUDIO, "new");
  s = rez(s, STUDIO);
  s = hostOn(s, hosted, STUDIO);
  s = corpInstall(s, PAD2, "new");
  s = startRun(s, serverOf(s, PAD2), "breach", null);
  s = take(s, { type: "access_card", cardId: PAD2 });
  s = take(s, { type: "trash_accessed", cardId: PAD2 });
  if (s.run) s = passRun(s);
  expect(s.corp.discardPile).toContain(PAD2);
  s = toCorpAction(s);
  // Enough Runner credits to pay a trash cost of 4 (not what this test is about).
  s.runner.credits = 10;
  return s;
}

describe("Hangeki lets the Runner access a card installed onto another installed card (CR 8.5.1a, 1.13.2, 1.13.6a)", () => {
  it("the Corp chooses an asset on Full Immersion RecStudio; the Runner accesses it and may pay its trash cost to trash it (CR 7.1.5)", () => {
    let s = hangekiReady(PAD);
    s = play(s, HANGEKI);
    s = act(s, { type: "choose_option", optionId: optionFor(s, PAD) });
    // The Runner may access it: take the option that accesses.
    if (s.pendingChoice) {
      const access = s.pendingChoice.options.find((o) =>
        /access/i.test(`${o.id} ${o.label}`),
      );
      expect(access, "the Runner is offered the access").toBeDefined();
      s = act(s, { type: "choose_option", optionId: access!.id });
    }
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: PAD,
    });
    const before = snapshot(s);
    const after = take(s, { type: "trash_accessed", cardId: PAD });
    expect(after.corp.discardPile).toContain(PAD);
    expectStateDelta(before, after, { "runner.credits": -4 });
  });

  it("the Corp chooses an agenda on Full Immersion RecStudio; the Runner accesses it and steals it (CR 7.2.3)", () => {
    let s = hangekiReady(SLEEPERS);
    s = play(s, HANGEKI);
    s = act(s, { type: "choose_option", optionId: optionFor(s, SLEEPERS) });
    if (s.pendingChoice) {
      const access = s.pendingChoice.options.find((o) =>
        /access/i.test(`${o.id} ${o.label}`),
      );
      expect(access, "the Runner is offered the access").toBeDefined();
      s = act(s, { type: "choose_option", optionId: access!.id });
    }
    s = act(s, { type: "steal_agenda", cardId: SLEEPERS });
    expect(s.runner.scoreArea).toContain(SLEEPERS);
    // The Runner accessed it, so Hangeki is removed from the game, not
    // added to their score area.
    expect(s.runner.scoreArea).not.toContain(HANGEKI);
  });
});
