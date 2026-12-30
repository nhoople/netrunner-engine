/**
 * Which runs the Runner is offered when the attacked server has an
 * additional cost to run it.
 *
 * Any cost to run a server is paid when that server is announced as the
 * attacked server (CR 6.3.2b), together with the cost it is added to; a
 * player who cannot pay all of the costs at once pays none of them, and the
 * run does not happen (CR 1.16.1, 1.16.10, 1.16.10b). That holds however the
 * run starts: the basic action, a run event naming the server (Dirty Laundry,
 * Jailbreak), or an installed card's ability (Sneakdoor Beta runs Archives).
 *
 * Every board is played to by legal actions. The credits in a player's pool
 * are set directly, since how they got there is not what these tests check.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  takeListed,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";

const AGENDA = "hostile-takeover-1";

const basic = (serverId: "archives" | "hq" | "rd"): Action => ({
  type: "basic_run",
  serverId,
});
const dirtyLaundry = (serverId: "archives" | "hq" | "rd"): Action => ({
  type: "play_event",
  cardId: "dirty-laundry-1",
  serverId,
});
const jailbreak = (serverId: "hq" | "rd"): Action => ({
  type: "play_event",
  cardId: "jailbreak-1",
  serverId,
});
const sneakdoor: Action = {
  type: "use_paid_ability",
  cardId: "sneakdoor-beta-1",
  abilityId: "sneakdoor-run",
  serverId: "archives",
};

/** The three ways to run Archives, and the credits each one costs by itself. */
const WAYS: { way: string; action: Action; ownCredits: number }[] = [
  { way: "the basic action", action: basic("archives"), ownCredits: 0 },
  { way: "Dirty Laundry", action: dirtyLaundry("archives"), ownCredits: 2 },
  { way: "Sneakdoor Beta's ability", action: sneakdoor, ownCredits: 0 },
];

const RUN_CARDS = new Set([
  "dirty-laundry-1",
  "jailbreak-1",
  "sneakdoor-beta-1",
]);

/** Every listed action that starts a run. */
function runOffers(s: GameState): Action[] {
  return legalActions(s).filter(
    (a) =>
      a.type === "basic_run" ||
      ((a.type === "play_event" || a.type === "use_paid_ability") &&
        RUN_CARDS.has(a.cardId)),
  );
}

/** The action is not listed, and the engine refuses it when it is sent anyway. */
function expectNotOffered(s: GameState, action: Action) {
  expect(runOffers(s), "the runs offered").not.toContainEqual(action);
  expect(applyAction(s, action).ok, "sent anyway").toBe(false);
}

function expectOffered(s: GameState, action: Action) {
  expect(runOffers(s), "the runs offered").toContainEqual(action);
}

/**
 * The Runner's first action of turn 2. `upgrade` is rezzed in the root of
 * Archives and Sneakdoor Beta is installed; Dirty Laundry and Jailbreak are
 * in the grip. With `agenda`, the Runner stole Hostile Takeover from a remote
 * server on turn 1, so there was no run on HQ or on Archives.
 */
function board(
  upgrade: "hired-help" | "ruhr-valley" | "reduced-service",
  { agenda = false, counters = 0 } = {},
): GameState {
  let s = newGame({
    hq: [upgrade, "hostile-takeover"],
    grip: ["dirty-laundry", "sneakdoor-beta", "jailbreak"],
  });
  s.corp.credits = 20; // pool set directly: enough to rez the upgrade
  s = corpInstall(s, `${upgrade}-1`, { root: "archives" });
  s = rez(s, `${upgrade}-1`);
  if (upgrade === "reduced-service") s = takeOffer(s, `rez-power:${counters}`);
  if (agenda) s = corpInstall(s, AGENDA, "new");
  s = runnerInstall(toRunnerAction(s), "sneakdoor-beta-1");
  if (agenda) {
    s = act(toRunnerAction(s), {
      type: "basic_run",
      serverId: serverOf(s, AGENDA),
    });
    s = toRunnerAction(s);
  }
  s = toRunnerAction(endTurn(s));
  expect(s.runner.scoreArea, "setup: the Runner's score area").toEqual(
    agenda ? [AGENDA] : [],
  );
  s.runner.credits = 10; // pool set directly: credits do not matter here
  return s;
}

/** `board` with the pool holding exactly `credits`. */
function withCredits(s: GameState, credits: number): GameState {
  s.runner.credits = credits; // pool set directly
  return s;
}

/** Take credits with the basic action until the Runner has `clicks` left. */
function downToClicks(s: GameState, clicks: number): GameState {
  while (s.runner.clicks > clicks) {
    s = toRunnerAction(act(s, { type: "basic_gain_credit" }));
  }
  expect(s.runner.clicks, "setup: clicks left").toBe(clicks);
  return s;
}

/** Hired Help on Archives, no agenda, after a successful run on HQ this turn. */
function hiredHelpAfterHqRun(): GameState {
  const s = toRunnerAction(act(board("hired-help"), basic("hq")));
  expect(s.runner.scoreArea, "setup: nothing stolen from HQ").toEqual([]);
  return s;
}

/** Earth Station as the Corp's identity (1 credit more to run HQ), turn 1. */
function earthStation(credits: number): GameState {
  const s = newGame({
    grip: ["dirty-laundry", "jailbreak"],
    corpIdentity: "earth-station-sea-headquarters",
  });
  return withCredits(toRunnerAction(s), credits);
}

describe("Hired Help on Archives: running it costs an agenda from the Runner's score area (CR 1.16.1, 1.16.10b, 6.3.2b)", () => {
  it.each(WAYS)(
    "with no agenda to trash, a run on Archives by $way is not offered",
    ({ action }) => {
      expectNotOffered(board("hired-help"), action);
    },
  );

  it("control: with no agenda to trash, runs on HQ and R&D are still offered", () => {
    const s = board("hired-help");
    for (const server of ["hq", "rd"] as const) {
      expectOffered(s, basic(server));
      expectOffered(s, dirtyLaundry(server));
      expectOffered(s, jailbreak(server));
    }
  });

  it.each(WAYS)(
    "control: with one agenda, a run on Archives by $way is offered, and taking it takes the agenda from the score area",
    ({ action, ownCredits }) => {
      const s = board("hired-help", { agenda: true });
      expectOffered(s, action);
      const { before, state } = takeListed(s, action);
      expectStateDelta(before, state, {
        "runner.scoreArea": { from: [AGENDA], to: [] },
        "runner.clicks": -1,
      });
      expect(state.runner.credits).toBe(before.runner.credits - ownCredits);
      expect(state.run?.attackedServerId).toBe("archives");
    },
  );

  it.skip("the agenda is trashed to Archives, not forfeited (CR 1.19.1, 8.2.5; filed, area 11)", () => {
    // Hired Help says "trash": to its owner's discard pile. Forfeiting, a
    // different movement (CR 8.2.1), would remove it from the game.
    const s = board("hired-help", { agenda: true });
    const { before, state } = takeListed(s, basic("archives"));
    expectStateDelta(before, state, {
      [`cards.${AGENDA}.zone`]: { from: "runner:score", to: "corp:archives" },
    });
  });

  it.each(WAYS)(
    "control: with no agenda, after a successful run on HQ this turn, a run on Archives by $way is offered",
    ({ action, ownCredits }) => {
      const s = hiredHelpAfterHqRun();
      expectOffered(s, action);
      const { before, state } = takeListed(s, action);
      expectStateDelta(before, state, { "runner.clicks": -1 });
      expect(state.runner.credits).toBe(before.runner.credits - ownCredits);
      expect(state.run?.attackedServerId).toBe("archives");
    },
  );
});

describe("Ruhr Valley on Archives: running it costs one more click (CR 1.16.10b, 6.3.2b)", () => {
  it.each(WAYS)(
    "with 1 click left, a run on Archives by $way is not offered",
    ({ action }) => {
      expectNotOffered(downToClicks(board("ruhr-valley"), 1), action);
    },
  );

  it("control: with 1 click left, runs on HQ and R&D are still offered", () => {
    const s = downToClicks(board("ruhr-valley"), 1);
    for (const server of ["hq", "rd"] as const) {
      expectOffered(s, basic(server));
      expectOffered(s, dirtyLaundry(server));
      expectOffered(s, jailbreak(server));
    }
  });

  it.each(WAYS)(
    "control: with 2 clicks left, a run on Archives by $way is offered, and taking it spends both",
    ({ action }) => {
      const s = downToClicks(board("ruhr-valley"), 2);
      expectOffered(s, action);
      const { before, state } = takeListed(s, action);
      expectStateDelta(before, state, { "runner.clicks": { from: 2, to: 0 } });
      expect(state.run?.attackedServerId).toBe("archives");
    },
  );
});

describe("Reduced Service with 1 power counter on Archives: running it costs 2 credits (CR 1.16.10b, 6.3.2b)", () => {
  it.each(WAYS)(
    "one credit short of all the costs, a run on Archives by $way is not offered",
    ({ action, ownCredits }) => {
      const s = board("reduced-service", { counters: 1 });
      expectNotOffered(withCredits(s, ownCredits + 2 - 1), action);
    },
  );

  it.each(WAYS)(
    "control: with exactly the credits for all the costs, a run on Archives by $way is offered, and taking it spends them all",
    ({ action, ownCredits }) => {
      const s = withCredits(
        board("reduced-service", { counters: 1 }),
        ownCredits + 2,
      );
      expectOffered(s, action);
      const { before, state } = takeListed(s, action);
      expectStateDelta(before, state, {
        "runner.credits": { from: ownCredits + 2, to: 0 },
        "runner.clicks": -1,
      });
      expect(state.run?.attackedServerId).toBe("archives");
    },
  );
});

describe("Earth Station: running HQ costs 1 credit (CR 1.16.10b, 6.3.2b)", () => {
  const HQ_WAYS = [
    { way: "the basic action", action: basic("hq"), ownCredits: 0 },
    { way: "Dirty Laundry", action: dirtyLaundry("hq"), ownCredits: 2 },
    { way: "Jailbreak", action: jailbreak("hq"), ownCredits: 0 },
  ];

  it.each(HQ_WAYS)(
    "one credit short of all the costs, a run on HQ by $way is not offered",
    ({ action, ownCredits }) => {
      expectNotOffered(earthStation(ownCredits), action);
    },
  );

  it("control: with no credits, Jailbreak and the basic action still offer a run on R&D", () => {
    const s = earthStation(0);
    expectOffered(s, basic("rd"));
    expectOffered(s, jailbreak("rd"));
  });

  it.each(HQ_WAYS)(
    "control: with exactly the credits for all the costs, a run on HQ by $way is offered, and taking it spends them all",
    ({ action, ownCredits }) => {
      const s = earthStation(ownCredits + 1);
      expectOffered(s, action);
      const { before, state } = takeListed(s, action);
      expectStateDelta(before, state, {
        "runner.credits": { from: ownCredits + 1, to: 0 },
        "runner.clicks": -1,
      });
      expect(state.run?.attackedServerId).toBe("hq");
    },
  );
});

describe("every run that is offered can be taken (CR 1.16.1, 1.16.10b)", () => {
  const POSITIONS: { position: string; build: () => GameState }[] = [
    {
      position: "Hired Help, no agenda",
      build: () => board("hired-help"),
    },
    {
      position: "Hired Help, one agenda",
      build: () => board("hired-help", { agenda: true }),
    },
    {
      position: "Hired Help, no agenda, after a successful run on HQ",
      build: hiredHelpAfterHqRun,
    },
    ...[1, 2].map((clicks) => ({
      position: `Ruhr Valley, ${clicks} click(s) left`,
      build: () => downToClicks(board("ruhr-valley"), clicks),
    })),
    ...[0, 1, 2, 3, 4].map((credits) => ({
      position: `Reduced Service with 1 counter, ${credits} credit(s)`,
      build: () =>
        withCredits(board("reduced-service", { counters: 1 }), credits),
    })),
    ...[0, 1, 2, 3].map((credits) => ({
      position: `Earth Station, ${credits} credit(s)`,
      build: () => earthStation(credits),
    })),
  ];

  it.each(POSITIONS)("$position", ({ build }) => {
    const s = build();
    const offers = runOffers(s);
    expect(offers.length, "runs offered").toBeGreaterThan(0);
    const results = offers.map((action) => ({
      action,
      result: applyAction(structuredClone(s), action),
    }));
    expect(
      results.filter((r) => !r.result.ok).map((r) => r.action),
      "offered, but refused when taken",
    ).toEqual([]);
    for (const { action, result } of results) {
      expect(
        result.ok && result.state.run?.attackedServerId,
        `the server run by ${JSON.stringify(action)}`,
      ).toBe(serverNamed(action));
    }
  });
});

/** The server an action that starts a run names. */
function serverNamed(action: Action) {
  return "serverId" in action ? action.serverId : undefined;
}
