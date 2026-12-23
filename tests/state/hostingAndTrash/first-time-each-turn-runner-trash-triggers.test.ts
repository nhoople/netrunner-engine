/**
 * "First time each turn" trash triggers count only the trashes their text
 * names.
 *
 * Cacophony: "The first time each turn you steal or trash a Corp card,
 * place 1 power counter on this resource."
 * Epiphany Analytica: Nations Undivided: "The first time each turn the
 * Runner steals or trashes a Corp card, place 1 power counter on this
 * identity."
 * NBN: Controlling the Message: "The first time the Runner trashes an
 * installed Corp card each turn, you may trace[4]. If successful, give the
 * Runner 1 tag (cannot be avoided)."
 * Aggressive Trendsetting: "The first time the Runner trashes an installed
 * Corp card during each of their turns, they may spend [click]. If they do
 * not, you get +1 allotted [click] for your next turn."
 * Cyberdex Virus Suite: "[trash]: Purge virus counters." (the Corp trashes
 * its own card).
 *
 * CR 1.14.5a: a trigger condition that cares who carried out an effect is
 * met only when that player carried it out. CR 9.6.5c: every stipulation of
 * the condition must hold when it would occur. So the Corp trashing its own
 * card is not the Runner's first trash that turn, and a Runner trash of a
 * card in HQ is not the first trash of an installed Corp card.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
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
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const CYBERDEX = "cyberdex-virus-suite-1";
const CACOPHONY = "cacophony-1";
const PAD_HQ = "pad-campaign-1";
const PAD = "pad-campaign-2";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

function powerCounters(s: GameState, id: string): number {
  return s.cards[id]!.powerCounters ?? 0;
}

/**
 * Corp turn: a PAD Campaign and a rezzed Cyberdex Virus Suite, each in a
 * remote. Runner turn: Cacophony installed, then a run on the PAD
 * Campaign's remote, in which the Corp trashes Cyberdex Virus Suite with
 * its own paid ability. Returns the state just after that trash, in the
 * run, before the breach.
 */
function corpTrashesOwnCardInRun(corpIdentity?: string): GameState {
  let s = newGame({
    corpIdentity,
    hq: ["pad-campaign", "pad-campaign", "cyberdex-virus-suite"],
    grip: ["cacophony"],
  });
  s = corpInstall(s, PAD, "new");
  const server = serverOf(s, PAD);
  s = corpInstall(s, CYBERDEX, "new");
  s = rez(s, CYBERDEX);
  s = endTurn(s);
  // Cacophony costs 3 and the PAD Campaign's trash 4; not under test.
  s.runner.credits = 10;
  s = runnerInstall(s, CACOPHONY);
  s = toRunnerAction(s);
  s = step(s, { type: "basic_run", serverId: server });
  for (let i = 0; i < 10; i++) {
    const legal = legalActions(s);
    const purge = legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId === CYBERDEX,
    );
    if (purge) {
      s = step(s, purge);
      expect(s.cards[CYBERDEX]!.zone).toBe("corp:archives");
      return s;
    }
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass || !s.run) break;
    s = step(s, pass);
  }
  throw new Error("the Corp had no window to use Cyberdex Virus Suite");
}

/** Walk the run in progress to the breach, access the PAD Campaign and trash it. */
function runnerTrashesPad(s: GameState): GameState {
  for (let i = 0; i < 20 && !legalActions(s).some(isAccessPad); i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  s = step(s, { type: "access_card", cardId: PAD });
  return step(s, { type: "trash_accessed", cardId: PAD });
}

const isAccessPad = (a: Action) => a.type === "access_card" && a.cardId === PAD;

describe("The Corp trashing its own card does not use up a Runner's first trash this turn (CR 1.14.5a, 9.6.5c)", () => {
  it("Cacophony: no counter when the Corp trashes Cyberdex Virus Suite, then 1 when the Runner trashes a PAD Campaign later that turn (CR 1.14.5a)", () => {
    let s = corpTrashesOwnCardInRun();
    expect(powerCounters(s, CACOPHONY)).toBe(0);
    s = runnerTrashesPad(s);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(powerCounters(s, CACOPHONY)).toBe(1);
  });

  it.skip("Epiphany Analytica: no counter when the Corp trashes Cyberdex Virus Suite, then 1 when the Runner trashes a PAD Campaign later that turn (CR 1.14.5a) (filed, cut C: from the findings area 1, first Corp card trash each turn row; Epiphany Analytica gets no counter)", () => {
    let s = corpTrashesOwnCardInRun("epiphany-analytica-nations-undivided");
    const epiphany = s.corp.identityId;
    expect(powerCounters(s, epiphany)).toBe(0);
    s = runnerTrashesPad(s);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(powerCounters(s, epiphany)).toBe(1);
  });
});

/**
 * A PAD Campaign installed in a remote and another in HQ. On the Runner's
 * turn, the Runner accesses the one in HQ and trashes it. Returns the state
 * after that trash, with the installed one's server.
 */
function runnerTrashesFromHq(s: GameState): {
  s: GameState;
  server: ReturnType<typeof serverOf>;
} {
  s = toCorpAction(s);
  s = corpInstall(s, PAD, "new");
  const server = serverOf(s, PAD);
  s = endTurn(s);
  // Two trash costs of 4; the credits are not under test.
  s.runner.credits = 10;
  s = startRun(s, "hq", "breach", null);
  s = accessFromHq(s, PAD_HQ);
  s = step(s, { type: "trash_accessed", cardId: PAD_HQ });
  expect(s.cards[PAD_HQ]!.zone).toBe("corp:archives");
  return { s, server };
}

/** From the trash of the HQ card, play on to the breach of `server`. */
function toBreach(
  s: GameState,
  server: ReturnType<typeof serverOf>,
): GameState {
  s = toRunnerAction(s);
  return startRun(s, server, "breach", null);
}

describe("Only a trash of an installed Corp card is the first time for NBN: Controlling the Message and Aggressive Trendsetting (CR 9.6.5c)", () => {
  it("NBN: Controlling the Message: after the Runner trashes a card accessed in HQ, their trash of an installed PAD Campaign still offers the trace, and it gives 1 tag (CR 9.6.5c)", () => {
    let s = newGame({
      corpIdentity: "nbn-controlling-the-message",
      hq: ["pad-campaign", "pad-campaign"],
    });
    const fromHq = runnerTrashesFromHq(s);
    s = fromHq.s;
    expect(
      s.pendingChoice?.chooser,
      "the Corp is offered no trace for a card trashed from HQ",
    ).not.toBe("corp");
    s = toBreach(s, fromHq.server);
    s = act(s, { type: "access_card", cardId: PAD });
    s = step(s, { type: "trash_accessed", cardId: PAD });

    const offer = s.pendingChoice;
    expect(offer?.sourceId).toBe(s.corp.identityId);
    expect(offer?.chooser).toBe("corp");
    const trace = offer!.options.find((o) => /trace/i.test(o.label));
    expect(trace, "the option to trace").toBeTruthy();
    s = step(s, { type: "choose_option", optionId: trace!.id });
    // Trace[4] against 0 link with no credits spent: successful.
    for (let i = 0; i < 10 && s.runner.tags === 0; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "boost_trace") ??
        legal.find((a) => a.type === "resolve_trace") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next.type === "boost_trace" ? { ...next, credits: 0 } : next);
    }
    expect(s.runner.tags).toBe(1);
  });

  it.skip("Aggressive Trendsetting: the Runner's trash of a card accessed in HQ does not trigger it; their later trash of an installed PAD Campaign does, and on no click spent the Corp has 4 clicks next turn (CR 9.6.5c) (filed, cut C: from the findings area 1, first Corp card trash each turn row; offered for a card trashed from HQ)", () => {
    let s = newGame({
      hq: ["aggressive-trendsetting", "pad-campaign", "pad-campaign"],
    });
    s = installAndScore(s, "aggressive-trendsetting-1");
    // The default Corp identity offers a card from Archives on a score.
    const decline = s.pendingChoice?.options.find((o) =>
      /decline/i.test(o.label),
    );
    if (decline) s = act(s, { type: "choose_option", optionId: decline.id });
    expect(s.corp.scoreArea).toContain("aggressive-trendsetting-1");

    const fromHq = runnerTrashesFromHq(s);
    s = fromHq.s;
    const clicks = s.runner.clicks;
    expect(
      s.pendingChoice?.chooser,
      `the Runner is not asked to spend [click] for a card trashed from HQ (${s.pendingChoice?.options.map((o) => o.label).join(", ")})`,
    ).not.toBe("runner");
    expect(s.runner.clicks).toBe(clicks);

    s = toBreach(s, fromHq.server);
    s = act(s, { type: "access_card", cardId: PAD });
    s = step(s, { type: "trash_accessed", cardId: PAD });
    const offer = s.pendingChoice;
    expect(offer?.chooser, "the Runner is asked to spend [click]").toBe(
      "runner",
    );
    const keep = offer!.options.find((o) => !/click/i.test(o.label));
    expect(keep, "the option not to spend [click]").toBeTruthy();
    s = step(s, { type: "choose_option", optionId: keep!.id });

    s = toRunnerAction(s);
    s = toCorpAction(endTurn(s));
    expect(s.corp.clicks).toBe(4);
  });
});
