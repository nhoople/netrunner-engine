/**
 * The test setup helpers (CR audit tool 1.21) set up only states the engine
 * reaches: a card put in a zone sits in that zone's list and nowhere else,
 * a hosted card is hosted the way the engine's `hostCard` hosts it, and a
 * run set up with `startRunAt` is the same state as a run played action by
 * action.
 */
import { describe, expect, it } from "vitest";
import { applyAction, createInitialState } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import { cardsInZone } from "../../src/state/zones.js";
import { installCorp } from "../../src/actions/installCorp.js";
import { isInstalled } from "../../src/state/uninstallAndPosition/uninstall.js";
import {
  hostCard,
  installCorpOnHost,
  playToRunnerAction,
  newRemote,
  putCard,
  startRunAt,
  accessFromHq,
  testCard,
  unreachableZone,
  type ReachableRunPhase,
} from "./setup.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";

/** Every zone a card id can be listed in on the default board. */
const ZONES: readonly ZoneId[] = [
  "corp:rd",
  "corp:hq",
  "corp:archives",
  "corp:score",
  "corp:play-area",
  "corp:set-aside",
  "runner:stack",
  "runner:grip",
  "runner:heap",
  "runner:score",
  "runner:installed",
  "runner:play-area",
  "runner:set-aside",
  "runner:outside-game-identities",
  "server:hq:ice",
  "server:hq:root",
  "server:rd:ice",
  "server:rd:root",
  "server:archives:ice",
  "server:archives:root",
  "removed-from-game",
];

/** The engine's default board. */
function board(): GameState {
  return createInitialState();
}

/** The zones whose list holds `id`. */
function zonesHolding(s: GameState, id: string): ZoneId[] {
  return ZONES.filter((zone) => cardsInZone(s, zone).includes(id));
}

describe("putCard places a card with moveCard", () => {
  it.each(ZONES)(
    "a card put in %s sits in that zone's list and nowhere else (CR 4.1.1c, 4.1.2b)",
    (zone) => {
      const s = board();
      // A card that can be in the zone: a program in the rig, an upgrade
      // in a root, ice anywhere else of the Corp's, an event elsewhere of
      // the Runner's.
      const defId =
        zone === "runner:installed"
          ? "corroder"
          : /^server:.+:root$/.test(zone)
            ? "ash-2x3zb9cy"
            : zone.startsWith("runner:")
              ? "sure-gamble"
              : "ice-wall";
      const card = putCard(s, defId, zone);
      expect(card.zone).toBe(zone);
      expect(s.cards[card.id]).toBe(card);
      expect(zonesHolding(s, card.id)).toEqual([zone]);
    },
  );

  it("a card put at index 0 of a deck is its top card, and at index 0 of a server's ice its outermost (CR 4.1.7a, 6.9.1d)", () => {
    const s = board();
    const top = putCard(s, "ice-wall", "corp:rd", { id: "top", index: 0 });
    expect(s.corp.deck[0]).toBe(top.id);
    putCard(s, "ice-wall", "server:hq:ice", { id: "inner" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "outer", index: 0 });
    expect(s.servers.hq.ice).toEqual(["outer", "inner"]);
  });

  it("a card put in a zone has the face instantiateCard gives it: a Corp card facedown and unrezzed, a Runner card faceup", () => {
    const s = board();
    const ice = putCard(s, "ice-wall", "server:hq:ice");
    const event = putCard(s, "sure-gamble", "runner:grip");
    expect([ice.faceup, ice.rezzed]).toEqual([false, false]);
    expect(event.faceup).toBe(true);
  });

  it("putCard refuses a server the engine has not created, a hosted zone, and a taken id, and leaves no card behind", () => {
    const s = board();
    const before = Object.keys(s.cards).length;
    expect(() => putCard(s, "ash-2x3zb9cy", "server:remote-1:root")).toThrow(
      /does not exist/,
    );
    expect(() => putCard(s, "ice-wall", "hosted:corp-ice-1")).toThrow(
      /hostCard/,
    );
    expect(() =>
      putCard(s, "ice-wall", "corp:hq", { id: "corp-ice-1" }),
    ).toThrow(/taken/);
    expect(Object.keys(s.cards)).toHaveLength(before);
  });

  it.each([
    ["sure-gamble", "runner:installed", /never installed \(CR 8\.5\.1\)/],
    ["hedge-fund", "server:remote-1:root", /never installed \(CR 8\.5\.1\)/],
    [
      "the-catalyst-convention-breaker",
      "runner:installed",
      /never installed \(CR 8\.5\.1\)/,
    ],
    ["ice-wall", "runner:stack", /Corp card.*CR 1\.14\.1/],
    ["clyde-van-rite", "runner:installed", /Corp card.*CR 1\.14\.1/],
    ["sure-gamble", "corp:rd", /Runner card.*CR 1\.14\.1/],
    ["neurospike", "runner:play-area", /Corp card.*CR 1\.14\.1/],
    ["ice-wall", "server:hq:root", /not installed in its root \(CR 4\.6\.6e\)/],
    ["pad-campaign", "server:hq:ice", /only ice is installed protecting/],
    [
      "pad-campaign",
      "server:hq:root",
      /root of a central server \(CR 4\.6\.6e\)/,
    ],
  ] as const)(
    "putCard refuses %s in %s, a zone the game never puts it in, and leaves no card behind",
    (defId, zone, reason) => {
      const s = board();
      if (zone === "server:remote-1:root") newRemote(s, "remote-1");
      const before = Object.keys(s.cards).length;
      expect(() => putCard(s, defId, zone)).toThrow(reason);
      expect(Object.keys(s.cards)).toHaveLength(before);
    },
  );

  it("putCard takes each of those cards where the game can put it: an event in the grip, an operation in HQ, an asset in a remote, ice protecting a server, an identity as the identity", () => {
    const s = board();
    putCard(s, "sure-gamble", "runner:grip");
    putCard(s, "hedge-fund", "corp:hq");
    putCard(s, "pad-campaign", `server:${newRemote(s)}:root`);
    putCard(s, "ice-wall", "server:hq:ice");
    putCard(s, "clyde-van-rite", "corp:hq");
    putCard(s, "neurospike", "corp:play-area");
    expect(
      unreachableZone("the-catalyst-convention-breaker", "runner:identity"),
    ).toBeNull();
    expect(unreachableZone("ice-wall", "runner:score")).toBeNull();
  });
});

describe("hostCard hosts a new card with the engine's hostCard", () => {
  it("a card hosted without being installed leaves its zone for its host, the way the engine's hostCard hosts it (CR 1.13.2a, 4.1.7c)", () => {
    const s = board();
    const host = putCard(s, "ice-wall", "server:hq:ice", { id: "host" });
    const gripBefore = [...s.runner.hand];
    const hosted = hostCard(s, "sure-gamble", host.id, {
      id: "hosted",
      faceup: false,
    });

    // Both ends of the link, as the engine's hostCard writes them (CR 1.13.4).
    expect(hosted.zone).toBe("hosted:host");
    expect(hosted.hostId).toBe("host");
    expect(hosted.faceup).toBe(false);
    expect(s.cards.host!.hostedCardIds).toEqual(["hosted"]);
    // It left the grip it was put in, and no zone list holds it.
    expect(s.runner.hand).toEqual(gripBefore);
    expect(zonesHolding(s, hosted.id)).toEqual([]);
  });

  it("a Runner card installed onto its host keeps its install zone and is hosted, as the engine's install onto Dinosaurus leaves it (CR 1.13.2, 8.5.16b)", () => {
    const s = board();
    putCard(s, "dinosaurus", "runner:installed", { id: "dino" });
    const breaker = hostCard(s, "corroder", "dino", {
      id: "corroder",
      installed: true,
    });

    // The engine installs Corroder onto Dinosaurus with the basic install
    // action (CR 8.5.16b).
    let played = playToRunnerAction(board());
    putCard(played, "dinosaurus", "runner:installed", { id: "dino" });
    putCard(played, "corroder", "runner:grip", { id: "corroder" });
    const result = applyAction(played, {
      type: "basic_install",
      cardId: "corroder",
      destination: { kind: "host_card", hostId: "dino" },
    } as Action);
    if (!result.ok) throw new Error(result.error);
    played = result.state;

    const where = (state: GameState) => ({
      zone: state.cards.corroder!.zone,
      hostId: state.cards.corroder!.hostId,
      hosted: state.cards.dino!.hostedCardIds,
      lists: zonesHolding(state, "corroder"),
    });
    expect(where(s)).toEqual(where(played));
    expect(breaker.zone).toBe("runner:installed");
  });

  it("hostCard will not install a Corp card onto a host, since the engine's Corp install sets that zone itself, nor install a Runner card onto one from outside the installed zone", () => {
    const s = board();
    putCard(s, "ash-2x3zb9cy", "server:hq:root", { id: "host" });
    expect(() => hostCard(s, "ice-wall", "host", { installed: true })).toThrow(
      /through the engine/,
    );
    putCard(s, "dinosaurus", "runner:installed", { id: "dino" });
    expect(() =>
      hostCard(s, "corroder", "dino", { installed: true, from: "runner:grip" }),
    ).toThrow(/runner:installed/);
  });
});

const pass: Action = { type: "pass_window" };
const continueRun: Action = { type: "continue_run" };

function play(s: GameState, actions: readonly Action[]): GameState {
  for (const action of actions) {
    const result = applyAction(s, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    // As startRunAt does, answer the one-option "Breach" question.
    s = answerBreachOnly(result.state);
  }
  return s;
}

/**
 * HQ protected by two Ice Walls, both unrezzed, at the Runner's first
 * action: `outer` at index 0, `inner` at index 1.
 */
function twoIceBoard(): GameState {
  const s = board();
  putCard(s, "ice-wall", "server:hq:ice", { id: "outer" });
  putCard(s, "ice-wall", "server:hq:ice", { id: "inner" });
  return playToRunnerAction(s);
}

const sixPasses: Action[] = [pass, pass, pass, pass, pass, pass];
const runHq: Action = { type: "basic_run", serverId: "hq" };
/** Approach the outer ice and pass it, unrezzed (CR 6.9.2c), to the jack-out choice. */
const passOuter: Action[] = [runHq, pass, pass, pass, pass, pass, pass];

const PLAYED: ReadonlyArray<{
  phase: ReachableRunPhase;
  position: number | null;
  step: string;
  cr: string;
  rez?: string[];
  /** Stop at this step, when the phase and position have more than one. */
  at?: string;
  actions: Action[];
}> = [
  {
    phase: "initiation",
    position: 0,
    step: "run.initiatePaw",
    cr: "6.9.1d, 6.9.1e",
    actions: [runHq],
  },
  {
    phase: "approach_ice",
    position: 0,
    step: "run.approachPaw",
    cr: "6.9.2b",
    actions: [runHq, pass, pass],
  },
  {
    phase: "movement",
    position: 0,
    step: "run.passIcePaw",
    cr: "6.9.4a, 6.9.4b",
    actions: [runHq, pass, pass, pass, pass],
  },
  {
    phase: "movement",
    position: 0,
    step: "run.jackOutWindow",
    cr: "6.9.4c",
    at: "run.jackOutWindow",
    actions: passOuter,
  },
  {
    phase: "movement",
    position: 1,
    step: "run.afterMovePaw",
    cr: "6.9.4d, 6.9.4e",
    actions: [...passOuter, continueRun],
  },
  {
    phase: "approach_ice",
    position: 1,
    step: "run.approachPaw",
    cr: "6.9.4f, 6.9.2b",
    actions: [...passOuter, continueRun, pass, pass],
  },
  {
    phase: "encounter_ice",
    position: 1,
    step: "run.encounterPaw",
    cr: "6.9.2c, 6.9.3b",
    rez: ["inner"],
    actions: [
      ...passOuter,
      continueRun,
      pass,
      pass,
      pass,
      { type: "rez_ice", cardId: "inner" },
      pass,
      pass,
    ],
  },
  {
    phase: "movement",
    position: null,
    step: "run.afterMovePaw",
    cr: "6.9.4d, 6.9.4e",
    actions: [...passOuter, continueRun, ...sixPasses, continueRun],
  },
];

/** A rezzed Corp card alone in a new remote, installed by the engine. */
function rezzedRemote(s: GameState, defId: string, id: string): void {
  putCard(s, defId, "corp:hq", { id });
  const installed = installCorp(
    s,
    id,
    { kind: "new_remote" },
    { byAbility: true, ignoreInstallCost: true },
  );
  if (!installed.ok) throw new Error(installed.error);
  s.cards[id]!.rezzed = true;
  s.cards[id]!.faceup = true;
}

describe("installCorpOnHost installs a Corp card onto a Corp host with the engine's Corp install", () => {
  it("bioroid ice installed onto a rezzed Awakening Center is hosted on it facedown and unrezzed and leaves HQ, as the engine's install leaves it (CR 1.13.2, 8.5.16b)", () => {
    const s = board();
    rezzedRemote(s, "awakening-center", "ac");
    const hqBefore = [...s.corp.hand];
    const ice = installCorpOnHost(s, "ravana-1-0", "ac", { id: "ravana" });

    expect(ice.zone).toBe("hosted:ac");
    expect(ice.hostId).toBe("ac");
    expect([ice.faceup, ice.rezzed]).toEqual([false, false]);
    expect(s.cards.ac!.hostedCardIds).toEqual(["ravana"]);
    expect(s.corp.hand).toEqual(hqBefore);
    expect(zonesHolding(s, ice.id)).toEqual([]);
  });

  it("an asset installed onto a rezzed Full Immersion RecStudio is hosted on it facedown and counts as installed (CR 8.5.1a, 8.5.16b)", () => {
    const s = board();
    rezzedRemote(s, "full-immersion-recstudio", "studio");
    const pad = installCorpOnHost(s, "pad-campaign", "studio", { id: "pad" });

    expect(pad.zone).toBe("hosted:studio");
    expect([pad.faceup, pad.rezzed]).toEqual([false, false]);
    expect(s.cards.studio!.hostedCardIds).toEqual(["pad"]);
    expect(isInstalled(s, "pad")).toBe(true);
  });

  it("installCorpOnHost refuses a host that does not let the card be installed onto it, and says so: ice onto Full Immersion RecStudio, ice that is not a bioroid onto Awakening Center, and a Runner card", () => {
    const s = board();
    rezzedRemote(s, "full-immersion-recstudio", "studio");
    rezzedRemote(s, "awakening-center", "ac");
    expect(() => installCorpOnHost(s, "ice-wall", "studio")).toThrow(
      /no Corp install of Ice Wall onto Full Immersion RecStudio/,
    );
    expect(() => installCorpOnHost(s, "ice-wall", "ac")).toThrow(
      /no Corp install of Ice Wall onto Awakening Center/,
    );
    expect(() => installCorpOnHost(s, "corroder", "ac")).toThrow(/Runner card/);
    expect(s.cards.studio!.hostedCardIds ?? []).toEqual([]);
    expect(s.cards.ac!.hostedCardIds ?? []).toEqual([]);
  });
});

describe("startRunAt starts a run with the basic run action and walks its steps", () => {
  it.each(PLAYED)(
    "a run set up at $phase, position $position is the same state as a run played action by action to $step (CR $cr)",
    ({ phase, position, step, rez, at, actions }) => {
      const s = startRunAt(twoIceBoard(), "hq", phase, position, {
        rez,
        step: at,
      });
      const played = play(twoIceBoard(), actions);
      expect(played.timingKey).toBe(step);
      expect(played.run?.phase).toBe(phase);
      expect(played.run?.position).toBe(position);
      expect(s).toEqual(played);
    },
  );

  it("a run set up at the approach to the server or the breach is the same state as a run played to it (CR 6.9.4g, 6.9.5b)", () => {
    const toServer = [
      ...passOuter,
      continueRun,
      ...sixPasses,
      continueRun,
      pass,
      pass,
    ];
    // Approaching the server is a step of the Movement Phase (CR 6.9.4g).
    const atServer = startRunAt(twoIceBoard(), "hq", "movement", null, {
      step: "run.approachServerPaw",
    });
    const playedServer = play(twoIceBoard(), toServer);
    expect(playedServer.timingKey).toBe("run.approachServerPaw");
    expect(atServer).toEqual(playedServer);

    const atBreach = startRunAt(twoIceBoard(), "hq", "breach", null);
    const playedBreach = play(twoIceBoard(), [...toServer, pass, pass]);
    expect(playedBreach.timingKey).toBe("breach.awaitAccess");
    expect(playedBreach.run?.successful).toBe(true);
    expect(atBreach).toEqual(playedBreach);
  });

  it("a run on a server with no ice has no position and goes from initiation to movement (CR 6.9.1d, 6.9.1f)", () => {
    const noIce = () => playToRunnerAction(board());
    const archives: ServerId = "archives";
    const atStart = startRunAt(noIce(), archives, "initiation", null);
    expect(atStart).toEqual(
      play(noIce(), [{ type: "basic_run", serverId: archives }]),
    );
    const moving = startRunAt(noIce(), archives, "movement", null);
    expect(moving.timingKey).toBe("run.passIcePaw");
    expect(moving).toEqual(
      play(noIce(), [{ type: "basic_run", serverId: archives }, pass, pass]),
    );
  });

  it("startRunAt will not set up an encounter with unrezzed ice: the Runner passes it and the walk reaches the breach (CR 6.9.2c)", () => {
    expect(() => startRunAt(twoIceBoard(), "hq", "encounter_ice", 0)).toThrow(
      /before encounter_ice\/0/,
    );
  });

  it("startRunAt needs the Runner's action: it does not start a run in the Corp's turn (CR 6.1.1)", () => {
    expect(() => startRunAt(board(), "hq", "initiation", null)).toThrow(
      /may not run/,
    );
  });

  it("accessFromHq takes the random card from HQ and the draw falls on the card named, for each card in HQ (CR 7.3.4a)", () => {
    const hq = ["hedge-fund", "pad-campaign", "ice-wall"];
    for (const [i] of hq.entries()) {
      const s = playToRunnerAction(board());
      const ids = hq.map(
        (defId, n) => putCard(s, defId, "corp:hq", { id: `fq-${n}` }).id,
      );
      const breached = startRunAt(s, "hq", "breach", null);
      const from = breached.log.length;
      const after = accessFromHq(breached, ids[i]!);
      const title = after.cards[ids[i]!]!.title;
      expect(
        after.log.slice(from).some((l) => l.startsWith(`Accessed ${title} `)),
      ).toBe(true);
    }
  });
});

describe("testCard makes a clearly named made-up card (TL-test-quality)", () => {
  it("a made-up card has the characteristics given, a title that says it is a test card, and the base card's other abilities", () => {
    const s = board();
    const card = testCard(s, "ice-wall", "server:hq:ice", {
      id: "test-ice-1",
      title: "Test card: ice with strength 5",
      strength: 5,
    });
    expect(card.strength).toBe(5);
    expect(card.title).toBe("Test card: ice with strength 5");
    expect(card.subroutines).toEqual(s.cards["corp-ice-1"]!.subroutines);
    expect(zonesHolding(s, "test-ice-1")).toEqual(["server:hq:ice"]);
  });

  it("testCard refuses a made-up card whose id or title does not say it is one, and a zone a card of its type can never be in", () => {
    const s = board();
    expect(() =>
      testCard(s, "ice-wall", "server:hq:ice", {
        id: "iw-1",
        title: "Test card: x",
      }),
    ).toThrow(/starts with "test-"/);
    expect(() =>
      testCard(s, "ice-wall", "server:hq:ice", {
        id: "test-iw-1",
        title: "Ice Wall",
      }),
    ).toThrow(/starts with "Test card: "/);
    expect(() =>
      testCard(s, "sure-gamble", "runner:installed", {
        id: "test-event-1",
        title: "Test card: an event",
      }),
    ).toThrow(/never installed/);
    expect(
      testCard(s, "sure-gamble", "runner:installed", {
        id: "test-hardware-1",
        title: "Test card: hardware",
        type: "hardware",
      }).zone,
    ).toBe("runner:installed");
  });
});
