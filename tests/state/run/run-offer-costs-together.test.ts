/**
 * Which runs the Runner is offered when several costs to run apply at once,
 * and when something is gained between the cost to play a run event and the
 * cost to run.
 *
 * The basic action to run costs [click] (CR 5.2.7f). Every additional cost is
 * paid together with the cost it is added to, all or nothing (CR 1.16.10b), so
 * a run is offered only to a Runner who can pay the sum. A cost to run a server
 * is paid when that server is announced (CR 6.3.2b), which for a run event is
 * while it resolves (CR 8.6.7f): after its play cost is paid (8.6.7b) and after
 * the "when you play a run event" abilities resolve (8.6.7d, 8.6.7e). What
 * those give the Runner can pay the cost to run.
 *
 * Every board, credit and click here is reached by legal actions.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

type Central = "archives" | "hq" | "rd";

const EARTH_STATION = "earth-station-sea-headquarters";
const KEN = "ken-express-tenma-disappeared-clone";

const basic = (serverId: Central): Action => ({ type: "basic_run", serverId });
const event = (cardId: string, serverId: Central): Action => ({
  type: "play_event",
  cardId,
  serverId,
});
const earlyBird = (serverId: Central) => event("early-bird-1", serverId);

/** Every listed action that starts a run on a central server. */
function runOffers(s: GameState): Action[] {
  return legalActions(s).filter(
    (a) =>
      a.type === "basic_run" ||
      (a.type === "play_event" && a.serverId !== undefined),
  );
}

/** The Runner's pool, checked so a test says what its position is. */
function expectPool(
  s: GameState,
  pool: { clicks?: number; credits?: number },
): GameState {
  expect(s.runner, "setup: the Runner's pool").toMatchObject(pool);
  return s;
}

/** The action is not listed; sent anyway, it is refused and spends nothing. */
function expectNotOffered(s: GameState, action: Action) {
  expect(runOffers(s), "the runs offered").not.toContainEqual(action);
  const before = snapshot(s);
  expect(applyAction(s, action).ok, "sent anyway").toBe(false);
  expect(s.runner, "nothing spent").toEqual(before.runner);
  expect(s.run, "no run").toEqual(before.run);
}

/** The action is listed, and taking it starts the run and leaves `left`. */
function expectRunStarts(
  s: GameState,
  action: Action & { serverId?: string },
  left: { clicks: number; credits: number },
): GameState {
  expect(runOffers(s), "the runs offered").toContainEqual(action);
  const { state } = takeListed(s, action);
  expect(state.run?.attackedServerId, "the attacked server").toBe(
    action.serverId,
  );
  expect(
    { clicks: state.runner.clicks, credits: state.runner.credits },
    "what the Runner has left",
  ).toEqual(left);
  return state;
}

/** Take credits with the basic action until the Runner has `clicks` left. */
function downToClicks(s: GameState, clicks: number): GameState {
  while (s.runner.clicks > clicks) {
    s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
  }
  return expectPool(s, { clicks });
}

/** Install `cards` from the grip one after the other, paying for each. */
function install(s: GameState, ...cards: string[]): GameState {
  for (const id of cards) s = toRunnerAction(runnerInstall(s, id));
  return s;
}

/**
 * The Runner's first action of turn 1, with Ruhr Valley rezzed in the root of
 * Archives: the Corp installs it, takes 2 credits (5 + 2) and rezzes it for 6.
 */
function ruhrValley(cards: Deal = {}): GameState {
  let s = newGame({
    // Hedge Fund on top, so no run on R&D meets an agenda. The first is drawn.
    rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
    ...cards,
    hq: ["ruhr-valley", ...(cards.hq ?? [])],
  });
  s = corpInstall(s, "ruhr-valley-1", { root: "archives" });
  s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "basic_gain_credit" });
  s = toRunnerAction(rez(s, "ruhr-valley-1"));
  expect(s.cards["ruhr-valley-1"]?.rezzed, "setup: Ruhr Valley").toBe(true);
  return s;
}

/** `ruhrValley`, then Enhanced Login Protocol on the Corp's turn 2. */
function loginProtocol(clicks: number): GameState {
  let s = ruhrValley({
    hq: ["enhanced-login-protocol"],
    grip: ["dirty-laundry"],
  });
  s = act(endTurn(s), { type: "basic_gain_credit" });
  s = toRunnerAction(play(s, "enhanced-login-protocol-1"));
  expect(s.corp.playArea, "setup: the current").toContain(
    "enhanced-login-protocol-1",
  );
  return downToClicks(s, clicks);
}

describe("Enhanced Login Protocol and Ruhr Valley: the first basic run on Archives costs 3 clicks (CR 1.16.10b, 6.3.2b, 5.2.7f)", () => {
  it("with 2 clicks left, the basic run on Archives is not offered (CR 1.16.10b)", () => {
    expectNotOffered(loginProtocol(2), basic("archives"));
  });

  it("control: with 3 clicks left, the basic run on Archives is offered and spends all 3 (CR 1.16.10b)", () => {
    const s = loginProtocol(3);
    const { credits } = s.runner;
    expectRunStarts(s, basic("archives"), { clicks: 0, credits });
  });

  it("control: with 2 clicks left, the basic run on HQ, without Ruhr Valley, is offered and spends both (CR 1.16.10b)", () => {
    const s = loginProtocol(2);
    const { credits } = s.runner;
    expectRunStarts(s, basic("hq"), { clicks: 0, credits });
  });

  it("control: after the first basic run of the turn, the basic run on Archives costs only 2 clicks (CR 1.16.10)", () => {
    const s = toRunnerAction(act(loginProtocol(4), basic("rd")));
    expectPool(s, { clicks: 2 });
    const { credits } = s.runner;
    expectRunStarts(s, basic("archives"), { clicks: 0, credits });
  });

  it("control: with 2 clicks left, Dirty Laundry runs Archives, since Enhanced Login Protocol adds only to the basic action to run (CR 5.2.7e, 5.2.7f)", () => {
    const s = loginProtocol(2);
    const credits = s.runner.credits - 2;
    expectRunStarts(s, event("dirty-laundry-1", "archives"), {
      clicks: 0,
      credits,
    });
  });
});

/**
 * Turn 1 against Earth Station with Service Outage played. The Runner starts
 * with 5 credits and installs one program: Gordian Blade (4) leaves 1, Mimic
 * (3) leaves 2.
 */
function serviceOutage(credits: 1 | 2): GameState {
  let s = newGame({
    corpIdentity: EARTH_STATION,
    hq: ["service-outage"],
    rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["gordian-blade", "mimic"],
  });
  s = toRunnerAction(play(s, "service-outage-1"));
  s = install(s, credits === 1 ? "gordian-blade-1" : "mimic-1");
  expect(s.corp.playArea, "setup: the current").toContain("service-outage-1");
  return expectPool(s, { credits, clicks: 3 });
}

describe("Service Outage and Earth Station: the first run of the turn costs 2 credits on HQ (CR 1.16.10b, 6.3.2b)", () => {
  it("with 1 credit, the first run on HQ is not offered (CR 1.16.10b)", () => {
    expectNotOffered(serviceOutage(1), basic("hq"));
  });

  it("control: with 2 credits, the first run on HQ is offered and spends both (CR 1.16.10b)", () => {
    expectRunStarts(serviceOutage(2), basic("hq"), { clicks: 2, credits: 0 });
  });

  it("control: with 1 credit, the first run on R&D is offered and spends it (CR 1.16.10b)", () => {
    expectRunStarts(serviceOutage(1), basic("rd"), { clicks: 2, credits: 0 });
  });

  it("control: after the first run of the turn, a run on HQ costs only 1 credit (CR 1.16.10)", () => {
    const s = toRunnerAction(act(serviceOutage(2), basic("rd")));
    expectPool(s, { credits: 1, clicks: 2 });
    expectRunStarts(s, basic("hq"), { clicks: 1, credits: 0 });
  });

  it("control: after the first run of the turn, a run on HQ is not offered with no credits (CR 1.16.1)", () => {
    const s = toRunnerAction(act(serviceOutage(1), basic("rd")));
    expectNotOffered(expectPool(s, { credits: 0, clicks: 2 }), basic("hq"));
  });
});

/**
 * The Runner's first action of turn 2, Always Be Running installed, against
 * Earth Station and Service Outage. On turn 1 the Runner (5 credits) installs
 * it for 0, then two programs for 5 or 4 credits, then takes 1 credit.
 */
function alwaysBeRunning(credits: 1 | 2): GameState {
  let s = newGame({
    corpIdentity: EARTH_STATION,
    hq: ["service-outage"],
    grip: ["always-be-running", "corroder", "corroder", "mimic"],
  });
  s = toRunnerAction(play(s, "service-outage-1"));
  s = install(
    s,
    "always-be-running-1",
    "corroder-1",
    credits === 1 ? "mimic-1" : "corroder-2",
  );
  s = toRunnerAction(endTurn(s));
  return expectPool(s, { credits, clicks: 4 });
}

/** Where one way to run leads: the server run, if any, and the Runner's pool. */
type Outcome =
  | { runs: string | null; clicks: number; credits: number }
  | { refused: string };

const outcome = (x: GameState): Outcome => ({
  runs: x.run?.attackedServerId ?? null,
  clicks: x.runner.clicks,
  credits: x.runner.credits,
});

/**
 * Everywhere the basic run on `serverId` can lead: straight into the run, or
 * through each option of the question whether to pay the additional costs.
 * Refused, it leads nowhere.
 */
function waysToRun(s: GameState, serverId: Central): Outcome[] {
  const sent = applyAction(s, basic(serverId));
  if (!sent.ok) return [];
  const asked = sent.state;
  if (!asked.pendingChoice) return [outcome(asked)];
  return asked.pendingChoice.options.map((o) => {
    const answered = applyAction(asked, {
      type: "choose_option",
      optionId: o.id,
    });
    return answered.ok ? outcome(answered.state) : { refused: o.label };
  });
}

describe("Always Be Running with Service Outage and Earth Station: the Runner may decline the additional costs, and may pay them only all together (CR 9.12.3e, 1.16.10a, 1.16.10b)", () => {
  it("with 1 credit, the Runner is not asked to pay for a run on HQ: at most they may decline, which spends nothing (CR 1.16.10b)", () => {
    const ways = waysToRun(alwaysBeRunning(1), "hq");
    const declined: Outcome = { runs: null, clicks: 4, credits: 1 };
    expect(
      ways.filter((w) => JSON.stringify(w) !== JSON.stringify(declined)),
      "answers offered other than declining",
    ).toEqual([]);
  });

  it("control: with 2 credits, the Runner may pay both and run HQ, or decline and spend nothing (CR 1.16.10a, 9.12.3e)", () => {
    const ways = waysToRun(alwaysBeRunning(2), "hq");
    expect(ways).toHaveLength(2);
    expect(ways).toContainEqual({ runs: "hq", clicks: 3, credits: 0 });
    expect(ways).toContainEqual({ runs: null, clicks: 4, credits: 2 });
  });

  it("control: with 1 credit, the Runner may pay Service Outage and run R&D, or decline and spend nothing (CR 1.16.10a, 9.12.3e)", () => {
    const ways = waysToRun(alwaysBeRunning(1), "rd");
    expect(ways).toHaveLength(2);
    expect(ways).toContainEqual({ runs: "rd", clicks: 3, credits: 0 });
    expect(ways).toContainEqual({ runs: null, clicks: 4, credits: 1 });
  });
});

/** Turn 1 with Ruhr Valley rezzed and Swift installed (5 - 2 = 3 credits). */
function swift(): GameState {
  const s = ruhrValley({ grip: ["swift", "dirty-laundry", "dirty-laundry"] });
  return expectPool(install(s, "swift-1"), { clicks: 3, credits: 3 });
}

describe("Swift's click comes before the server is announced, so it can pay Ruhr Valley (CR 8.6.7b, 8.6.7e, 8.6.7f, 6.3.2b)", () => {
  it("with 1 click left and no run event played this turn, Dirty Laundry runs Archives: its click plays the event and Swift's click pays Ruhr Valley (CR 8.6.7e, 6.3.2b)", () => {
    const s = expectPool(downToClicks(swift(), 1), { credits: 5 });
    expectRunStarts(s, event("dirty-laundry-1", "archives"), {
      clicks: 0,
      credits: 3,
    });
  });

  it("control: with 1 click left and Swift already used this turn, Dirty Laundry on Archives is not offered, and on HQ it is (CR 1.16.10b)", () => {
    let s = toRunnerAction(act(swift(), event("dirty-laundry-1", "rd")));
    // 3 clicks - 1 to play + 1 from Swift; 3 credits - 2 + 5 for the success.
    expectPool(s, { clicks: 3, credits: 6 });
    s = downToClicks(s, 1);
    expectNotOffered(s, event("dirty-laundry-2", "archives"));
    expectRunStarts(s, event("dirty-laundry-2", "hq"), {
      clicks: 0,
      credits: 6,
    });
  });

  it("control: with 1 click left, the basic run on Archives is not offered, since Swift gives nothing for it (CR 1.16.10b)", () => {
    expectNotOffered(downToClicks(swift(), 1), basic("archives"));
  });
});

/**
 * The Runner's first action of turn 2 with 1 click: three Beach Parties each
 * took a click as the turn began. Losing clicks is not spending them, so a
 * priority event may still be played (CR 1.11.4).
 */
function earlyBirdWithOneClick(): GameState {
  let s = ruhrValley({
    grip: ["beach-party", "beach-party", "beach-party", "early-bird"],
  });
  s = install(s, "beach-party-1", "beach-party-2", "beach-party-3");
  s = toRunnerAction(endTurn(s));
  return expectPool(s, { clicks: 1, credits: 6 });
}

describe("Early Bird gains its click before the server is announced, so it can pay Ruhr Valley (CR 8.6.7f, 6.3.2b)", () => {
  it("with 1 click, Early Bird runs Archives: its click plays the event and the click it gains pays Ruhr Valley (CR 8.6.7f, 6.3.2b)", () => {
    expectRunStarts(earlyBirdWithOneClick(), earlyBird("archives"), {
      clicks: 0,
      credits: 5,
    });
  });

  it("control: with 1 click, Early Bird on HQ leaves the click it gained (CR 8.6.7f)", () => {
    expectRunStarts(earlyBirdWithOneClick(), earlyBird("hq"), {
      clicks: 1,
      credits: 5,
    });
  });

  it("control: with 1 click, the basic run on Archives is not offered (CR 1.16.10b)", () => {
    expectNotOffered(earlyBirdWithOneClick(), basic("archives"));
  });
});

/**
 * The Runner's first action of turn 2 against Earth Station. On turn 1 the
 * Runner spends all 5 credits on Corroder (2) and Mimic (3), then takes
 * `credits` credits and draws with the clicks left.
 */
function earlyBirdAtEarthStation(
  credits: 0 | 1 | 2,
  runnerIdentity?: string,
): GameState {
  let s = newGame({
    corpIdentity: EARTH_STATION,
    ...(runnerIdentity ? { runnerIdentity } : {}),
    grip: ["corroder", "mimic", "early-bird"],
  });
  s = install(toRunnerAction(s), "corroder-1", "mimic-1");
  for (let click = 0; click < 2; click++) {
    s = act(s, {
      type: click < credits ? "basic_gain_credit" : "basic_draw",
    });
  }
  s = toRunnerAction(s);
  return expectPool(s, { clicks: 4, credits });
}

/** Turn 1 as Ken against Earth Station with Mimic installed (5 - 3 = 2 credits). */
function kenWithDirtyLaundry(): GameState {
  let s = newGame({
    corpIdentity: EARTH_STATION,
    runnerIdentity: KEN,
    rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["mimic", "gordian-blade", "dirty-laundry", "dirty-laundry"],
  });
  s = install(toRunnerAction(s), "mimic-1");
  return expectPool(s, { clicks: 3, credits: 2 });
}

describe('Ken "Express" Tenma\'s credit comes before the server is announced, so it can pay Earth Station (CR 8.6.7b, 8.6.7e, 8.6.7f, 6.3.2b)', () => {
  it("with 1 credit, Early Bird runs HQ: the credit plays the event and Ken's credit pays Earth Station (CR 8.6.7e, 6.3.2b)", () => {
    expectRunStarts(earlyBirdAtEarthStation(1, KEN), earlyBird("hq"), {
      clicks: 4,
      credits: 0,
    });
  });

  it("control: without Ken, with 1 credit, Early Bird on HQ is not offered, and on R&D it is (CR 1.16.10b)", () => {
    const s = earlyBirdAtEarthStation(1);
    expectNotOffered(s, earlyBird("hq"));
    expectRunStarts(s, earlyBird("rd"), { clicks: 4, credits: 0 });
  });

  it("control: without Ken, with 2 credits, Early Bird on HQ is offered and spends both (CR 6.3.2b)", () => {
    expectRunStarts(earlyBirdAtEarthStation(2), earlyBird("hq"), {
      clicks: 4,
      credits: 0,
    });
  });

  it("control: with no credits, Ken's credit comes too late to play Early Bird at all (CR 8.6.7b)", () => {
    const s = earlyBirdAtEarthStation(0, KEN);
    expectNotOffered(s, earlyBird("rd"));
    expectNotOffered(s, earlyBird("hq"));
  });

  it("with 2 credits and no run event played this turn, Dirty Laundry runs HQ on Ken's credit (CR 8.6.7e, 6.3.2b)", () => {
    expectRunStarts(kenWithDirtyLaundry(), event("dirty-laundry-1", "hq"), {
      clicks: 2,
      credits: 0,
    });
  });

  it("control: with 2 credits and Ken's ability already used this turn, Dirty Laundry on HQ is not offered (CR 1.16.10b)", () => {
    let s = act(kenWithDirtyLaundry(), event("dirty-laundry-1", "rd"));
    // 2 credits - 2 to play + 1 from Ken + 5 for the success - 4 for the program.
    s = install(toRunnerAction(s), "gordian-blade-1");
    expectPool(s, { clicks: 1, credits: 2 });
    expectNotOffered(s, event("dirty-laundry-2", "hq"));
  });
});

describe("every run offered can be taken (CR 1.16.1, 1.16.10b)", () => {
  const POSITIONS: { position: string; build: () => GameState }[] = [
    ...[1, 2, 3, 4].map((clicks) => ({
      position: `${clicks} click(s), Login Protocol, Ruhr Valley`,
      build: () => loginProtocol(clicks),
    })),
    ...([1, 2] as const).map((credits) => ({
      position: `${credits} credit(s), Outage, Earth Station`,
      build: () => serviceOutage(credits),
    })),
    {
      position: "Swift and Ruhr Valley, 1 click left",
      build: () => downToClicks(swift(), 1),
    },
    {
      position: "Early Bird and Ruhr Valley, 1 click",
      build: earlyBirdWithOneClick,
    },
    {
      position: "Ken and Earth Station, 1 credit",
      build: () => earlyBirdAtEarthStation(1, KEN),
    },
  ];

  it.each(POSITIONS)(
    "$position: each run listed starts when it is taken (CR 1.16.1)",
    ({ build }) => {
      const s = build();
      expect(runOffers(s).length, "runs offered").toBeGreaterThan(0);
      const results = runOffers(s).map((action) => {
        const result = applyAction(structuredClone(s), action);
        return {
          action,
          runs: result.ok ? result.state.run?.attackedServerId : result.error,
        };
      });
      expect(
        results.filter(
          ({ action, runs }) =>
            !("serverId" in action) || runs !== action.serverId,
        ),
        "offered, but no run started",
      ).toEqual([]);
    },
  );
});
