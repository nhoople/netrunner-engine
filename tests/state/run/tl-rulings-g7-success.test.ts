/**
 * TL-rulings batch g7: the Success Phase (CR 6.7), from the gap-finder report
 * run-G7-cr-6.6-6.7.md, situations G7-2 to G7-6.
 *
 * Written from the rules, the printed text and the official rulings only.
 *
 * - CR 6.7.3: "Declaring a run to be successful is not the same as the
 *   Success Phase beginning. Accordingly, abilities that have trigger
 *   conditions related to a successful run are not subject to rule 9.2.8f."
 * - CR 6.8.2c: an open priority window "is completed normally, except that
 *   new timing structures ... cannot be initiated."
 * - CR 9.2.8b: "Reaction windows give both players priority, starting with
 *   the active player." CR 9.2.8d: the player with priority "may trigger
 *   their pending abilities in any order".
 * - CR 6.7.4: "If successful" means "After the run created this way becomes
 *   successful". CR 6.7.4a: if the attacked server changed and "no longer is
 *   a server that could have been chosen for this run, the 'If successful'
 *   abilities do not meet their trigger conditions." CR 6.7.4b: their effects
 *   "apply to the breach permitted by the rules for this run ... and they
 *   expire when the run is complete." CR 6.7.4c: an option "instead of
 *   breaching" is decided "at the time the breach would begin, in step
 *   6.9.5b."
 * - CR 6.1.4a: "an instruction to end the run also ends any breach and/or
 *   access taking place."
 * - CR 6.1.2d: "A few abilities change the attacked server directly ...
 *   These abilities do not change the current timing step of the run."
 * - Giordano Memorial Field ruling (2022-07-08): "After a run has been
 *   declared successful, it cannot be made unsuccessful."
 * - Jailbreak ruling (2021-10-10): the Runner draws "When the run is declared
 *   successful at step 5a."
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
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
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must, walkThrough } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const GIORDANO = "giordano-memorial-field-1";
const EMERGENCY_SHUTDOWN = "emergency-shutdown";

const legal = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

const shutdownPlayable = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "play_event" && a.cardId.startsWith(EMERGENCY_SHUTDOWN),
  );

/** The option of the open choice whose label matches `label`. */
function optionByLabel(s: GameState, label: RegExp): string | undefined {
  return s.pendingChoice?.options.find((o) => label.test(o.label))?.id;
}

/**
 * Corp turn 1: Hostile Takeover in a new remote and the `upgrades` in the
 * root of HQ, rezzed. Runner turn 1: the Runner runs the remote and steals
 * Hostile Takeover, so 1 agenda is in their score area. Returns the
 * Runner's next action.
 */
function hqUpgradesAndOneStolenAgenda(
  upgrades: readonly string[],
  grip: readonly string[],
): GameState {
  let s = newGame({
    hq: ["hostile-takeover", ...upgrades],
    grip,
  });
  // Credits are not what these tests are about: enough to rez the upgrades.
  s.corp.credits = 10;
  s = corpInstall(s, "hostile-takeover-1", "new");
  const remote = serverOf(s, "hostile-takeover-1");
  for (const id of upgrades) {
    s = corpInstall(s, `${id}-1`, { root: "hq" });
  }
  for (const id of upgrades) s = rez(s, `${id}-1`);
  s = endTurn(s);
  s = act(s, { type: "basic_run", serverId: remote });
  s = toRunnerAction(passRun(s));
  expect(s.runner.scoreArea, "setup: 1 stolen agenda").toEqual([
    "hostile-takeover-1",
  ]);
  return s;
}

/**
 * Play on through the run in progress, answering each choice:
 * - the Corp's order of its pending abilities: Giordano Memorial Field first;
 * - the Runner's order: the named Runner card (`runnerFirst`) first;
 * - Giordano Memorial Field: the Runner declines to pay, so the run ends;
 * - any other choice: `other` (default the first option).
 * Records whether an access was ever offered after Giordano resolved.
 */
function playThroughGiordano(
  s: GameState,
  runnerFirst: RegExp,
  other: (s: GameState) => string = (x) => x.pendingChoice!.options[0]!.id,
): {
  s: GameState;
  giordanoResolved: boolean;
  accessAfterGiordano: boolean;
  choices: string[][];
} {
  let giordanoResolved = false;
  let accessAfterGiordano = false;
  const choices: string[][] = [];
  for (let i = 0; i < 60 && (s.run || s.pendingChoice); i++) {
    if (giordanoResolved && legal(s, "access_card")) accessAfterGiordano = true;
    const choice = s.pendingChoice;
    if (!choice) {
      s = drive(
        s,
        (x) => !x.run || (giordanoResolved && legal(x, "access_card")),
      );
      if (giordanoResolved && legal(s, "access_card")) {
        accessAfterGiordano = true;
        break;
      }
      continue;
    }
    choices.push(choice.options.map((o) => `${o.id}=${o.label}`));
    let id: string | undefined;
    if (choice.sourceId === GIORDANO) {
      // "end the run unless they pay": the Runner does not pay.
      id = choice.options.find((o) => !/^pay/i.test(o.label))?.id;
      giordanoResolved = true;
    } else if (choice.chooser === "corp") {
      id = optionByLabel(s, /Giordano/);
    } else {
      id = optionByLabel(s, runnerFirst);
    }
    s = must(s, { type: "choose_option", optionId: id ?? other(s) });
  }
  return { s, giordanoResolved, accessAfterGiordano, choices };
}

describe("G7-2: Giordano Memorial Field ends a successful run on HQ; Hokusai Grid still does its damage and the run stays successful (CR 6.7.3, 6.8.2c, 9.2.8d)", () => {
  it("the Corp resolves Giordano first and the Runner does not pay: no breach, Hokusai Grid does 1 net damage, and Emergency Shutdown becomes playable", () => {
    let s = hqUpgradesAndOneStolenAgenda(
      ["giordano-memorial-field", "hokusai-grid"],
      // Two copies: Hokusai Grid's net damage trashes a random grip card.
      ["emergency-shutdown", "emergency-shutdown"],
    );
    expect(shutdownPlayable(s), "control: no successful run on HQ yet").toBe(
      false,
    );
    const hqBefore = [...s.corp.hand].sort();
    const before = snapshot(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    const r = playThroughGiordano(s, /^$/);
    s = r.s;
    expect(r.giordanoResolved, "control: Giordano asked the Runner").toBe(true);
    expect(r.accessAfterGiordano, "no breach after the run ends").toBe(false);
    expect(s.run).toBeNull();
    // Hokusai Grid: "do 1 net damage" (1 card from the grip to the heap).
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
    expect([...s.corp.hand].sort(), "nothing accessed from HQ").toEqual(
      hqBefore,
    );
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
    s = toRunnerAction(s);
    // The run was declared successful and cannot become unsuccessful
    // (Giordano ruling), so "you made a successful run on HQ this turn".
    expect(shutdownPlayable(s), "a successful run on HQ was made").toBe(true);
  });
});

describe('G7-3: Giordano Memorial Field ends the run before an "If successful" breach replacement or extra access applies (CR 6.7.4c, 6.1.4a)', () => {
  it.skip("question, CR 9.2.8b vs 6.7.4c: Account Siphon on HQ with Giordano rezzed: is the Runner, the active player, offered Account Siphon's ability before Giordano resolves? (filed, cut C)", () => {
    // TL-rulings question: the test-writer reads Account Siphon's "if
    // successful" ability as pending at the successful run beside
    // Giordano Memorial Field's, so the Runner, with priority, is offered
    // it first (CR 9.2.8b); the engine resolves Giordano first. The second
    // reader reads Account Siphon's choice as made only when the breach
    // would begin (CR 6.7.4c, 6.1.4a), so the Runner's first choice is
    // Giordano's pay-or-end-the-run. Both readings give the Runner priority.
    // No ruling settles it. This test encodes the test-writer's reading.
    // Owner: cut C (CR 9.2 belongs to the finished fidelity work).
    let s = hqUpgradesAndOneStolenAgenda(
      ["giordano-memorial-field"],
      ["account-siphon"],
    );
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    s = drive(s, () => false);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).not.toBe(GIORDANO);
    expect(optionByLabel(s, /Account Siphon/)).toBeDefined();
  });

  it("Account Siphon: the Runner does not pay Giordano: Corp credits unchanged, the Runner gains nothing and takes no tags, and HQ is not breached", () => {
    let s = hqUpgradesAndOneStolenAgenda(
      ["giordano-memorial-field"],
      ["account-siphon"],
    );
    const hqBefore = [...s.corp.hand].sort();
    const corpCredits = s.corp.credits;
    const runnerCredits = s.runner.credits;
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    // Account Siphon's cost is 0. If a breach-instead choice is offered,
    // the Runner takes the siphon when it is there.
    const r = playThroughGiordano(
      s,
      /Account Siphon/,
      (x) =>
        optionByLabel(x, /siphon|lose up to/i) ??
        x.pendingChoice!.options[0]!.id,
    );
    s = r.s;
    expect(r.giordanoResolved, "control: Giordano asked the Runner").toBe(true);
    expect(r.accessAfterGiordano, "no breach after the run ends").toBe(false);
    expect(s.run).toBeNull();
    expect(s.corp.credits).toBe(corpCredits);
    expect(s.runner.credits).toBe(runnerCredits);
    expect(s.runner.tags).toBe(0);
    expect([...s.corp.hand].sort()).toEqual(hqBefore);
  });

  it("Jailbreak: the Runner does not pay Giordano: they draw 1 card, and nothing is accessed", () => {
    let s = hqUpgradesAndOneStolenAgenda(
      ["giordano-memorial-field"],
      ["jailbreak"],
    );
    const topOfStack = s.runner.deck[0]!;
    const hqBefore = [...s.corp.hand].sort();
    s = act(s, { type: "play_event", cardId: "jailbreak-1", serverId: "hq" });
    const before = snapshot(s);
    const r = playThroughGiordano(s, /Jailbreak/);
    s = r.s;
    expect(r.giordanoResolved, "control: Giordano asked the Runner").toBe(true);
    expect(r.accessAfterGiordano, "no breach after the run ends").toBe(false);
    expect(s.run).toBeNull();
    expectStateDelta(before, s, { "runner.deck.length": -1 });
    expect(s.runner.hand).toContain(topOfStack);
    expect([...s.corp.hand].sort()).toEqual(hqBefore);
  });
});

/**
 * Play on through the run in progress, answering each choice with
 * `answer`, and count the accesses (`access_card` taken) until the next
 * choice from `stopAt` opens or the run ends. Returns the labels of every
 * choice offered on the way.
 */
function countAccesses(
  s: GameState,
  answer: (s: GameState) => string,
  stopAt?: string,
): { s: GameState; accesses: number; offered: string[] } {
  let accesses = 0;
  const offered: string[] = [];
  for (let i = 0; i < 80 && (s.run || s.pendingChoice); i++) {
    const choice = s.pendingChoice;
    if (choice) {
      if (choice.sourceId === stopAt) break;
      offered.push(...choice.options.map((o) => o.label));
      s = must(s, { type: "choose_option", optionId: answer(s) });
      continue;
    }
    const access = legalActions(s).find((a) => a.type === "access_card");
    if (access) {
      const result = applyAction(s, access);
      if (!result.ok) throw new Error(result.error);
      accesses++;
      s = result.state;
      continue;
    }
    s = drive(s, (x) => !x.run || legal(x, "access_card") || !!x.pendingChoice);
  }
  return { s, accesses, offered };
}

const DOPPELGANGER = "doppelganger-1";

describe("G7-4: a run event's \"If successful\" effects expire with its run: Doppelgänger's second run on HQ gets none of them (CR 6.7.4, 6.7.4b)", () => {
  function doppelgangerBoard(event: string): GameState {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall", "ice-wall"],
      grip: ["doppelganger", event],
    });
    s = endTurn(s);
    // Credits are not what this test is about: Doppelgänger costs 3 and
    // Legwork 2.
    s.runner.credits = 10;
    return runnerInstall(s, DOPPELGANGER);
  }

  it("Legwork: the first breach of HQ accesses 3 cards, and Doppelgänger's run on HQ after it accesses 1", () => {
    let s = doppelgangerBoard("legwork");
    s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
    const first = countAccesses(
      s,
      (x) => x.pendingChoice!.options[0]!.id,
      DOPPELGANGER,
    );
    expect(first.accesses, "control: Legwork's run accesses 1 + 2").toBe(3);
    s = first.s;
    const runHq = s.pendingChoice?.options.find((o) => /hq/i.test(o.id))?.id;
    expect(runHq, "Doppelgänger offers a run on HQ").toBeDefined();
    s = must(s, { type: "choose_option", optionId: runHq! });
    const second = countAccesses(s, (x) => x.pendingChoice!.options[0]!.id);
    expect(second.accesses).toBe(1);
  });

  it("Account Siphon: the second run on HQ offers no siphon and the Runner takes no second pair of tags", () => {
    let s = doppelgangerBoard("account-siphon");
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    const siphon = (x: GameState) =>
      optionByLabel(x, /siphon|lose up to/i) ??
      optionByLabel(x, /Account Siphon/) ??
      x.pendingChoice!.options[0]!.id;
    const first = countAccesses(s, siphon, DOPPELGANGER);
    s = first.s;
    expect(s.runner.tags, "control: the siphon was used, 2 tags").toBe(2);
    expect(first.accesses, "control: the siphon replaced the breach").toBe(0);
    const runHq = s.pendingChoice?.options.find((o) => /hq/i.test(o.id))?.id;
    expect(runHq, "Doppelgänger offers a run on HQ").toBeDefined();
    s = must(s, { type: "choose_option", optionId: runHq! });
    const corpCredits = s.corp.credits;
    const second = countAccesses(s, siphon);
    expect(second.offered.filter((l) => /siphon|lose up to/i.test(l))).toEqual(
      [],
    );
    expect(second.accesses, "the second run breaches HQ").toBe(1);
    expect(second.s.runner.tags).toBe(2);
    expect(second.s.corp.credits).toBe(corpCredits);
  });
});

describe("G7-5: Sneakdoor Beta's run on Archives becomes a successful run on HQ (CR 6.7.2, 6.1.2d)", () => {
  it("Gabriel Santiago gains 2, Emergency Shutdown becomes playable, and a later basic run on HQ that turn gains nothing", () => {
    let s = newGame({
      grip: ["sneakdoor-beta", "emergency-shutdown"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    s = endTurn(s);
    // Credits are not what this test is about: Sneakdoor Beta costs 4.
    s.runner.credits = 10;
    s = runnerInstall(s, "sneakdoor-beta-1");
    s = toRunnerAction(s);
    expect(shutdownPlayable(s), "control: no successful run on HQ yet").toBe(
      false,
    );
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "sneakdoor-beta-1",
      abilityId: "sneakdoor-run",
      serverId: "archives",
    });
    const first = walkThrough(s);
    s = first.state;
    expectStateDelta(before, s, { "runner.credits": 2 });
    expect(first.accessed, "the Runner breaches HQ, 1 card").toHaveLength(1);
    expect(shutdownPlayable(s)).toBe(true);
    const credits = s.runner.credits;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walkThrough(s).state;
    expect(s.runner.credits, "only the first successful run on HQ").toBe(
      credits,
    );
  });
});

describe('G7-6: Sand Storm moves a run event\'s run; its "If successful" ability applies only on a server the event could have run (CR 6.7.4a)', () => {
  /**
   * Sand Storm protects `stormOn`; the Runner plays `event` on it, the Corp
   * rezzes Sand Storm, its subroutine resolves, and the Corp moves it (and
   * the run) to `moveTo`. Plays to the end of the run.
   */
  function sandStorm(
    stormOn: "hq" | "rd",
    event: string,
    moveTo: "hq" | "rd" | "archives",
  ): { before: GameState; s: GameState; accessed: string[]; rdTop: string[] } {
    let s = newGame({ hq: ["sand-storm"], grip: [event] });
    // Credits are not what this test is about: enough to rez Sand Storm.
    s.corp.credits = 10;
    s = corpInstall(s, "sand-storm-1", { ice: stormOn });
    s = endTurn(s);
    const before = snapshot(s);
    const rdTop = s.corp.deck.slice(0, 3);
    s = act(s, {
      type: "play_event",
      cardId: `${event}-1`,
      serverId: stormOn,
    });
    s = drive(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "sand-storm-1",
      ),
    );
    s = must(s, { type: "rez_ice", cardId: "sand-storm-1" });
    // The Runner breaks nothing: the subroutine resolves.
    s = drive(s, (x) => x.pendingChoice?.sourceId === "sand-storm-1");
    const name = { hq: /\bhq\b/i, rd: /\brd\b|R&D/i, archives: /archives/i }[
      moveTo
    ];
    const move = s.pendingChoice?.options.find((o) => name.test(o.label))?.id;
    expect(move, `Sand Storm offers ${moveTo}`).toBeDefined();
    s = must(s, { type: "choose_option", optionId: move! });
    const rest = walkThrough(s);
    return { before, s: rest.state, accessed: rest.accessed, rdTop };
  }

  it("Jailbreak on HQ moved to R&D: the Runner draws 1 and accesses 2 cards from R&D", () => {
    const { before, s, accessed, rdTop } = sandStorm("hq", "jailbreak", "rd");
    expectStateDelta(before, s, { "runner.deck.length": -1 });
    expect(accessed).toHaveLength(2);
    for (const id of accessed) expect(rdTop).toContain(id);
  });

  it("Jailbreak on HQ moved to Archives: the Runner draws no card", () => {
    const { before, s } = sandStorm("hq", "jailbreak", "archives");
    expect(s.runner.deck.length).toBe(before.runner.deck.length);
  });

  it("The Maker's Eye on R&D moved to HQ: the breach of HQ accesses 1 card", () => {
    const { s, accessed } = sandStorm("rd", "the-makers-eye", "hq");
    expect(accessed).toHaveLength(1);
    expect(s.run).toBeNull();
  });
});
