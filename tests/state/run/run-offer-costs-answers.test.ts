/**
 * What the Runner may answer when a run has an additional cost: how high X may
 * be for Bribery, where Reprise may run once a card has left its server, and
 * whether a run Always Be Running asks for may be declined. Written from the
 * rules and the printed text alone.
 *
 * A cost to run a server is paid when that server is announced (CR 6.3.2b).
 * For a run event that is while its play abilities resolve (CR 8.6.7f): after
 * the play cost is paid (8.6.7b), after the abilities that met "you play a run
 * event" resolve (8.6.7d, 8.6.7e), and after the event's earlier instructions.
 * All costs of the run are paid at once or not at all (CR 1.16.10b).
 *
 * Every board, credit and click here is reached by legal actions.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  optionFor,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { snapshot } from "../../effects/kind-coverage.js";

const basic = (serverId: ServerId): Action => ({ type: "basic_run", serverId });
const event = (cardId: string, serverId: ServerId): Action => ({
  type: "play_event",
  cardId,
  serverId,
});

/** The Runner's pool, checked so a test says what its position is. */
function expectPool(
  s: GameState,
  pool: { clicks: number; credits?: number },
): GameState {
  expect(s.runner, "setup: the Runner's pool").toMatchObject(pool);
  return s;
}

/** Install `cards` from the grip one after the other, paying for each. */
function install(s: GameState, ...cards: string[]): GameState {
  for (const id of cards) s = toRunnerAction(runnerInstall(s, id));
  return s;
}

/** Take credits with the basic action until the Runner has `clicks` left. */
function downToClicks(s: GameState, clicks: number): GameState {
  while (s.runner.clicks > clicks) {
    s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
  }
  return s;
}

/** The action is not listed; sent anyway, it is refused and changes nothing. */
function expectNotAllowed(s: GameState, action: Action) {
  expect(legalActions(s), "the actions offered").not.toContainEqual(action);
  const before = snapshot(s);
  expect(applyAction(s, action).ok, "sent anyway").toBe(false);
  expect(s.runner, "nothing spent").toEqual(before.runner);
  expect(s.run, "no run").toBeNull();
}

/** Which server is attacked, if any, and what the Runner has left. */
const outcome = (s: GameState) => ({
  runs: s.run?.attackedServerId ?? null,
  clicks: s.runner.clicks,
  credits: s.runner.credits,
});

/** `s`, or with a choice open, the state after each answer the engine takes. */
function answers(s: GameState): GameState[] {
  if (!s.pendingChoice) return [s];
  return s.pendingChoice.options.flatMap((o) => {
    const result = applyAction(s, { type: "choose_option", optionId: o.id });
    return result.ok ? [result.state] : [];
  });
}

// --- Bribery, Ken "Express" Tenma and Earth Station ------------------------

const EARTH_STATION = "earth-station-sea-headquarters";
const KEN = "ken-express-tenma-disappeared-clone";
const X_OPTION = /^bribery-x:(\d+)$/;

/**
 * The Runner's first action of turn 2 against Earth Station, Bribery in the
 * grip and no event played this turn. On turn 1 the Runner spends all 5
 * credits on Corroder (2) and Mimic (3), then takes `credits` credits and
 * draws with the clicks left.
 */
function briberyReady(credits: 0 | 2, runnerIdentity?: string): GameState {
  let s = newGame({
    corpIdentity: EARTH_STATION,
    ...(runnerIdentity ? { runnerIdentity } : {}),
    grip: ["corroder", "mimic", "bribery"],
  });
  s = install(toRunnerAction(s), "corroder-1", "mimic-1");
  for (let click = 0; click < 2; click++) {
    s = act(s, { type: click < credits ? "basic_gain_credit" : "basic_draw" });
  }
  return expectPool(toRunnerAction(s), { clicks: 4, credits });
}

/**
 * Turn 1 as Ken against Earth Station, after a first Bribery on R&D: with 5
 * credits, X = 4 leaves 1 and Ken's credit makes 2; X = 5 leaves 0 and Ken's
 * credit makes 1, which then installs Mayfly.
 */
function kenAlreadyUsed(credits: 0 | 2): GameState {
  let s = newGame({
    corpIdentity: EARTH_STATION,
    runnerIdentity: KEN,
    // No agenda on top, so the run on R&D steals nothing. The first is drawn.
    rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["bribery", "bribery", "mayfly"],
  });
  s = act(toRunnerAction(s), event("bribery-1", "rd"));
  s = act(s, {
    type: "choose_option",
    optionId: `bribery-x:${credits === 2 ? 4 : 5}`,
  });
  s = toRunnerAction(s);
  if (credits === 0) s = install(s, "mayfly-1");
  return expectPool(s, { clicks: credits === 0 ? 2 : 3, credits });
}

/**
 * Each X the Runner may choose for this Bribery, with where it leads. Bribery
 * not offered allows none; played without a question, X was 0.
 */
function briberyX(s: GameState, cardId: string, serverId: ServerId) {
  const action = event(cardId, serverId);
  const listed = legalActions(s).some(
    (a) =>
      a.type === "play_event" && a.cardId === cardId && a.serverId === serverId,
  );
  if (!listed) return {};
  const asked = takeListed(s, action).state;
  const options = asked.pendingChoice?.options ?? [];
  if (!options.some((o) => X_OPTION.test(o.id))) return { 0: outcome(asked) };
  return Object.fromEntries(
    options.flatMap((o) => {
      const x = X_OPTION.exec(o.id)?.[1];
      if (x === undefined) return [];
      const choose: Action = { type: "choose_option", optionId: o.id };
      return [[x, outcome(takeListed(asked, choose).state)]];
    }),
  );
}

describe("Bribery on HQ against Earth Station: Ken's credit arrives after X is paid and before HQ is announced, so it pays the 1 credit to run HQ (CR 6.3.2b, 8.6.7b, 8.6.7e, 8.6.7f, 1.16.2c)", () => {
  it("as Ken with 0 credits, Bribery is played on HQ with X = 0 and Ken's credit pays for the run (CR 8.6.7e, 6.3.2b)", () => {
    expect(briberyX(briberyReady(0, KEN), "bribery-1", "hq")).toEqual({
      0: { runs: "hq", clicks: 3, credits: 0 },
    });
  });

  it("as Ken with 2 credits, X may be 0, 1 or 2 on HQ, not 3, and after X = 2 the run starts with 0 credits left (CR 1.16.2c, 8.6.7e, 6.3.2b)", () => {
    expect(briberyX(briberyReady(2, KEN), "bribery-1", "hq")).toEqual({
      0: { runs: "hq", clicks: 3, credits: 2 },
      1: { runs: "hq", clicks: 3, credits: 1 },
      2: { runs: "hq", clicks: 3, credits: 0 },
    });
  });

  it("control: as another Runner with 0 credits, Bribery cannot be played on HQ (CR 1.16.10b)", () => {
    expectNotAllowed(briberyReady(0), event("bribery-1", "hq"));
  });

  it("control: as another Runner with 2 credits, X may be 0 or 1 on HQ, not 2 (CR 1.16.10b, 6.3.2b)", () => {
    expect(briberyX(briberyReady(2), "bribery-1", "hq")).toEqual({
      0: { runs: "hq", clicks: 3, credits: 1 },
      1: { runs: "hq", clicks: 3, credits: 0 },
    });
  });

  it("control: as Ken with 0 credits, after a run event earlier this turn, Bribery cannot be played on HQ (CR 1.16.10b)", () => {
    expectNotAllowed(kenAlreadyUsed(0), event("bribery-2", "hq"));
  });

  it("control: as Ken with 2 credits, after a run event earlier this turn, X may be 0 or 1 on HQ, not 2 (CR 1.16.10b, 6.3.2b)", () => {
    expect(briberyX(kenAlreadyUsed(2), "bribery-2", "hq")).toEqual({
      0: { runs: "hq", clicks: 2, credits: 1 },
      1: { runs: "hq", clicks: 2, credits: 0 },
    });
  });

  it("control: as Ken with 2 credits, X may be 0, 1 or 2 on R&D, which costs nothing to run, and Ken's credit is left over (CR 8.6.7b, 8.6.7e)", () => {
    expect(briberyX(briberyReady(2, KEN), "bribery-1", "rd")).toEqual({
      0: { runs: "rd", clicks: 3, credits: 3 },
      1: { runs: "rd", clicks: 3, credits: 2 },
      2: { runs: "rd", clicks: 3, credits: 1 },
    });
  });

  it("control: as another Runner with 2 credits, X may be 0, 1 or 2 on R&D (CR 1.16.2c)", () => {
    expect(briberyX(briberyReady(2), "bribery-1", "rd")).toEqual({
      0: { runs: "rd", clicks: 3, credits: 2 },
      1: { runs: "rd", clicks: 3, credits: 1 },
      2: { runs: "rd", clicks: 3, credits: 0 },
    });
  });
});

// --- Reprise and Ruhr Valley -----------------------------------------------

const RUHR = "ruhr-valley-1";
const PAD = "pad-campaign-1";

/**
 * Turn 1, with an agenda stolen from HQ this turn, Reprise in the grip, Ruhr
 * Valley rezzed in the root of R&D and PAD Campaign in a remote. The Corp
 * installs both, takes 1 credit (5 + 1) and rezzes Ruhr Valley for 6; the
 * Runner runs HQ, then takes credits down to `clicks` clicks.
 */
function repriseReady(clicks: 1 | 2): GameState {
  let s = newGame({
    hq: ["ruhr-valley", "pad-campaign", "priority-requisition"],
    grip: ["reprise"],
  });
  s = corpInstall(s, RUHR, { root: "rd" });
  s = corpInstall(s, PAD, "new");
  s = act(s, { type: "basic_gain_credit" });
  s = rez(s, RUHR);
  s = accessFromHq(startRun(s, "hq", "breach", null), "priority-requisition-1");
  s = act(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
  s = downToClicks(toRunnerAction(s), clicks);
  expect(s.runner.scoreArea, "setup: the steal").toEqual([
    "priority-requisition-1",
  ]);
  expect(s.servers.rd.root, "setup: R&D's root").toEqual([RUHR]);
  expect(s.cards[RUHR]?.rezzed, "setup: Ruhr Valley").toBe(true);
  // 5 credits, and 1 for each click taken after the run on HQ.
  return expectPool(s, { clicks, credits: 8 - clicks });
}

/** Play Reprise for a run on `serverId` and add `returned` to HQ. */
function reprise(s: GameState, serverId: ServerId, returned: string) {
  const action = event("reprise-1", serverId);
  expect(legalActions(s), "the actions offered").toContainEqual(action);
  const played = takeListed(s, action).state;
  const option = played.pendingChoice?.options.find((o) =>
    o.id.includes(returned),
  );
  expect(option, `the choice to add ${returned} to HQ`).toBeDefined();
  const { state } = takeListed(played, {
    type: "choose_option",
    optionId: option!.id,
  });
  expect(state.corp.hand, "added to HQ").toContain(returned);
  return state;
}

describe("Reprise adds a card to HQ before its run, so what R&D costs to run is what it costs then (CR 8.6.7f, 6.3.2b)", () => {
  it("with 1 click, Reprise is played for R&D, and with Ruhr Valley added to HQ the Runner runs R&D for no click (CR 8.6.7f, 6.3.2b)", () => {
    const s = repriseReady(1);
    const after = reprise(s, "rd", RUHR);
    expect(answers(after).map(outcome)).toContainEqual({
      runs: "rd",
      clicks: 0,
      credits: s.runner.credits - 2,
    });
  });

  it("with 1 click, Reprise is played for R&D, and with PAD Campaign added to HQ no run on R&D starts, since Ruhr Valley's click cannot be paid, and the game goes on (CR 1.16.10b, 6.3.2b)", () => {
    const s = repriseReady(1);
    const after = reprise(s, "rd", PAD);
    expect(answers(after).map((x) => outcome(x).runs)).not.toContain("rd");
    expect(after.servers.rd.root, "Ruhr Valley stays").toEqual([RUHR]);
    // Another server may still be offered: "You may run any server."
    const done = after.pendingChoice ? declineOffer(after) : after;
    expect(outcome(done)).toEqual({
      runs: null,
      clicks: 0,
      credits: s.runner.credits - 2,
    });
    expect(done.runner.discardPile, "Reprise is done").toContain("reprise-1");
    // The Runner's turn ends and the Corp takes its next action.
    expect(toCorpAction(done).activeSide).toBe("corp");
  });

  it.each([RUHR, PAD])(
    "control: with 1 click, Reprise is played for HQ and runs it with %s added to HQ (CR 8.6.7f)",
    (returned) => {
      const s = repriseReady(1);
      expect(answers(reprise(s, "hq", returned)).map(outcome)).toContainEqual({
        runs: "hq",
        clicks: 0,
        credits: s.runner.credits - 2,
      });
    },
  );

  it.each([
    { returned: RUHR, clicks: 1 },
    { returned: PAD, clicks: 0 },
  ])(
    "control: with 2 clicks, Reprise runs R&D with $returned added to HQ and leaves $clicks click(s) (CR 6.3.2b, 1.16.10b)",
    ({ returned, clicks }) => {
      const s = repriseReady(2);
      expect(answers(reprise(s, "rd", returned)).map(outcome)).toContainEqual({
        runs: "rd",
        clicks,
        credits: s.runner.credits - 2,
      });
    },
  );
});

// --- Always Be Running and Enhanced Login Protocol -------------------------

/**
 * The Runner's first action of turn 2 with Always Be Running installed on
 * turn 1, and with `login`, Enhanced Login Protocol played on the Corp's turn
 * 1. With `clicks` 1, three Beach Parties took the other clicks as the turn
 * began: a lost click is not a spent one, so the last is the first the Runner
 * spends (CR 1.11.4). With `ruhr`, the Corp also plays Hedge Fund and rezzes
 * Ruhr Valley in the root of Archives (5 + 4 - 2 - 6 credits). `extra` cards
 * stay in the grip.
 */
function mustRun(
  opts: { login: boolean; clicks: 1 | 4; ruhr?: boolean },
  extra: string[] = [],
): GameState {
  const parties = opts.clicks === 1 ? [1, 2, 3] : [];
  let s = newGame({
    hq: [
      ...(opts.login ? ["enhanced-login-protocol"] : []),
      ...(opts.ruhr ? ["hedge-fund", "ruhr-valley"] : []),
    ],
    grip: ["always-be-running", ...parties.map(() => "beach-party"), ...extra],
  });
  if (opts.ruhr) s = play(s, "hedge-fund-1");
  if (opts.login) s = play(s, "enhanced-login-protocol-1");
  if (opts.ruhr) {
    s = corpInstall(s, RUHR, { root: "archives" });
    s = rez(s, RUHR);
  }
  s = install(
    toRunnerAction(s),
    "always-be-running-1",
    ...parties.map((n) => `beach-party-${n}`),
  );
  // Four installs were all of turn 1's clicks, so play is at turn 2 already.
  if (opts.clicks === 4) s = toRunnerAction(endTurn(s));
  expect(
    s.corp.playArea.includes("enhanced-login-protocol-1"),
    "setup: the current",
  ).toBe(opts.login);
  return expectPool(s, { clicks: opts.clicks });
}

const GAIN: Action = { type: "basic_gain_credit" };

/** No run event in the grip, so the basic action to run is all the "must" asks. */
function expectNoRunEvent(s: GameState) {
  expect(
    s.runner.hand.filter((id) => s.cards[id]?.subtypes?.includes("run")),
    "setup: run events in the grip",
  ).toEqual([]);
}

/**
 * The states in which the Runner has declined to run: at their action again
 * with no run, nothing spent and other actions open. The engine may offer the
 * decline as an action or as an answer to one, so each listed action is tried,
 * with each answer to what it asks.
 */
function declined(s: GameState): GameState[] {
  const tried = legalActions(s).flatMap((a) => {
    const result = applyAction(s, a);
    return result.ok ? answers(result.state) : [];
  });
  return [s, ...tried].filter(
    (x) =>
      !x.run &&
      !x.pendingChoice &&
      x.activeSide === "runner" &&
      x.runner.clicks === s.runner.clicks &&
      x.runner.credits === s.runner.credits &&
      legalActions(x).some((a) => a.type === "basic_gain_credit"),
  );
}

/** Having declined, the Runner takes 1 credit with their first click. */
function expectGainAfterDecline(s: GameState) {
  const ways = declined(s);
  expect(
    ways.length,
    "ways to decline the additional click, spend nothing and take another action",
  ).toBeGreaterThan(0);
  for (const way of ways) {
    expect(outcome(takeListed(way, GAIN).state)).toEqual({
      runs: null,
      clicks: s.runner.clicks - 1,
      credits: s.runner.credits + 1,
    });
  }
}

describe("Always Be Running with Enhanced Login Protocol: the Runner may decline the additional click to run, and then spend their first click on another action (CR 9.12.3e, 1.16.10a)", () => {
  it("with 4 clicks, the Runner declines Enhanced Login Protocol's click, spends nothing, starts no run, and takes 1 credit instead (CR 9.12.3e, 1.16.10a)", () => {
    const s = mustRun({ login: true, clicks: 4 });
    expectNoRunEvent(s);
    expectGainAfterDecline(s);
  });

  it("with 1 click, the Runner cannot pay for the first basic run, declines it and takes 1 credit instead of being stuck (CR 9.12.3e, 1.16.10a, 1.16.10b)", () => {
    const s = mustRun({ login: true, clicks: 1 });
    expectNoRunEvent(s);
    expectGainAfterDecline(s);
  });

  it("control: with 4 clicks, the Runner may pay both clicks and run HQ (CR 1.16.10, 5.2.7f)", () => {
    const s = mustRun({ login: true, clicks: 4 });
    expect(legalActions(s)).toContainEqual(basic("hq"));
    const asked = takeListed(s, basic("hq")).state;
    expect(answers(asked).map(outcome)).toContainEqual({
      runs: "hq",
      clicks: 2,
      credits: s.runner.credits,
    });
  });

  it("the question names the additional [click], and taking it pays both clicks and starts the run (CR 1.16.10b)", () => {
    const s = mustRun({ login: true, clicks: 4 });
    const asked = takeListed(s, basic("hq")).state;
    const pay = "Spend an additional [click] and make the run";
    expect(asked.pendingChoice!.options.map((o) => o.label)).toEqual([
      pay,
      "Decline the additional cost",
    ]);
    const ran = act(asked, optionFor(asked, pay));
    expect(ran.run?.attackedServerId).toBe("hq");
    expect(ran.runner.clicks).toBe(2);
    expect(ran.runner.credits).toBe(s.runner.credits);
  });

  it("with 1 click, the only answer is to decline the additional cost (CR 1.16.10b)", () => {
    const s = mustRun({ login: true, clicks: 1 });
    const asked = takeListed(s, basic("hq")).state;
    expect(asked.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Decline the additional cost",
    ]);
  });

  it("with 1 click and Ruhr Valley rezzed in the root of Archives, the basic run on HQ is still asked about and the one on Archives is not offered (CR 1.16.10b, 6.3.2b)", () => {
    const s = mustRun({ login: true, clicks: 1, ruhr: true });
    expect(s.cards[RUHR]?.rezzed, "setup: Ruhr Valley").toBe(true);
    expect(legalActions(s)).toContainEqual(basic("hq"));
    expectNotAllowed(s, basic("archives"));
  });

  it("control: with 1 click, no answer starts a run on HQ, since it costs 2 clicks (CR 1.16.10b)", () => {
    const s = mustRun({ login: true, clicks: 1 });
    const sent = applyAction(s, basic("hq"));
    const runs = sent.ok ? answers(sent.state).map((x) => outcome(x).runs) : [];
    expect(runs).not.toContain("hq");
  });

  it.each([4, 1] as const)(
    "control: without Enhanced Login Protocol, with %i click(s), the Runner may not take a credit, draw or play Diesel first (Always Be Running, CR 9.12.3a)",
    (clicks) => {
      const s = mustRun({ login: false, clicks }, ["diesel", "dirty-laundry"]);
      expect(declined(s), "ways not to run").toEqual([]);
      expectNotAllowed(s, GAIN);
      expectNotAllowed(s, { type: "basic_draw" });
      expectNotAllowed(s, { type: "play_event", cardId: "diesel-1" });
    },
  );

  it.each([4, 1] as const)(
    "control: without Enhanced Login Protocol, with %i click(s), the basic run and Dirty Laundry each start a run on HQ for 1 click and ask nothing (Always Be Running, CR 5.2.7e, 5.2.7f)",
    (clicks) => {
      const s = mustRun({ login: false, clicks }, ["diesel", "dirty-laundry"]);
      const { credits } = s.runner;
      const ran = takeListed(s, basic("hq")).state;
      expect(ran.pendingChoice, "nothing asked").toBeNull();
      expect(outcome(ran)).toEqual({ runs: "hq", clicks: clicks - 1, credits });
      const played = takeListed(s, event("dirty-laundry-1", "hq")).state;
      expect(played.pendingChoice, "nothing asked").toBeNull();
      expect(outcome(played)).toEqual({
        runs: "hq",
        clicks: clicks - 1,
        credits: credits - 2,
      });
    },
  );
});
