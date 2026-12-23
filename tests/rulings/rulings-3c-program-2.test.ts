/**
 * Official rulings on programs, TL-rulings-3c batch program-2 (CR audit tool
 * 1.14): Saci, Sipa, Stowaway, Tremolo, Tunnel Vision, Umbrella and World
 * Tree.
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how the credits were earned is not
 * what a test is about) and which cards a player starts with in hand and
 * deck. The expected values come from the printed text and the CR (v26.03),
 * not from the engine.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
  optionIds,
  paidAbility,
  pick,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const hostOf = (s: GameState, id: string) => s.cards[id]!.hostId;
const iceOn = (s: GameState, server: ServerId) => s.servers[server]!.ice;

/** Ice to install, each by card and instance, and the server it protects ("new" for a new remote). */
type Ice = Array<[id: string, to: ServerId | "new"]>;

/** At the start of the game, the stack holds exactly these cards, first on top. */
const stackIs = (s: GameState, ...ids: string[]) =>
  setZone(s, "runner:stack", ids);

/** Where the Runner's first turn begins: its first choice or action. The Corp has installed `ice` in order. */
function runnerTurnBegins(deal: Deal, ice: Ice = []): GameState {
  let s = newGame({
    // The Corp draws one card each turn: the padding keeps R&D from running out.
    rd: Array<string>(12).fill("hedge-fund"),
    ...deal,
    hq: [...ice.map(([id]) => id.replace(/-\d+$/, "")), ...(deal.hq ?? [])],
  });
  if (deal.stack) stackIs(s, ...deal.stack.map((id) => `${id}-1`));
  s.corp.credits = 30;
  for (const [cardId, to] of ice) {
    s =
      to === "new"
        ? act(s, {
            type: "basic_install",
            cardId,
            destination: { kind: "new_remote" },
          })
        : corpInstall(s, cardId, { ice: to });
  }
  s = corpTakesCredits(s);
  s.runner.credits = 40;
  return s;
}

/** The Runner's first action, after the Corp has installed `ice`. */
function runnerFirst(deal: Deal, ice: Ice = []): GameState {
  const s = runnerTurnBegins(deal, ice);
  expect(s.pendingChoice).toBeNull();
  return s;
}

/** The Corp spends its clicks on credits; stops at the Runner's first choice or action. */
function corpTakesCredits(s: GameState): GameState {
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atRunnerAction);
}

/** The Runner spends the turn's other clicks on credits; stops at the Corp's first action. */
function runnerTakesCredits(s: GameState): GameState {
  s = goOn(s);
  while (s.activeSide === "runner" && s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = drive(s, atCorpAction);
  expect(atCorpAction(s)).toBe(true);
  return s;
}

/** From the Runner's action to where the Runner's next turn begins: its first choice or action. */
const nextTurnBegins = (s: GameState) =>
  corpTakesCredits(runnerTakesCredits(s));

/** Install cards from the grip in turn, over as many turns as it takes, up to the next action. */
function installAll(s: GameState, ...ids: string[]): GameState {
  for (const id of ids) s = toRunnerAction(runnerInstall(s, id));
  return s;
}

/** Install a trojan from the grip on a piece of ice. */
function installOnIce(s: GameState, cardId: string, iceId: string): GameState {
  s = toRunnerAction(
    act(s, {
      type: "basic_install",
      cardId,
      destination: { kind: "host_ice", iceId },
    }),
  );
  expect(hostOf(s, cardId)).toBe(iceId);
  return s;
}

const run = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

/** Play a run event that names its server as it is played. */
const playOn = (s: GameState, cardId: string, serverId: ServerId) =>
  act(s, { type: "play_event", cardId, serverId });

const listed = (s: GameState, match: (a: Action) => boolean) =>
  legalActions(s).find(match);

/** In the run in progress, the Corp rezzes `iceId` as it is approached. */
function rezOnApproach(s: GameState, iceId: string): GameState {
  const rezzes = (a: Action) => a.type === "rez_ice" && a.cardId === iceId;
  s = drive(s, (x) => listed(x, rezzes) !== undefined);
  const action = listed(s, rezzes);
  if (!action) throw new Error(`${iceId} cannot be rezzed at ${s.timingKey}`);
  s = must(s, action);
  expect(isRezzed(s, iceId)).toBe(true);
  return s;
}

/** Go on with the run to the encounter with `iceId`, which the Corp rezzes on approach if it is not rezzed. */
function toEncounter(s: GameState, iceId: string): GameState {
  if (!isRezzed(s, iceId)) s = rezOnApproach(s, iceId);
  const met = (x: GameState) =>
    x.run?.phase === "encounter_ice" && x.run.encounter?.iceId === iceId;
  s = drive(s, met);
  expect(met(s)).toBe(true);
  return s;
}

const breaks = (breakerId: string) => (a: Action) =>
  a.type === "break_subroutine" && a.breakerId === breakerId;

/** Fully break the ice being encountered, with a breaker that breaks `n` subroutines one at a time. */
function breakAll(s: GameState, breakerId: string, n: number): GameState {
  for (let i = 0; i < n; i++) s = must(s, listed(s, breaks(breakerId))!);
  expect(listed(s, breaks(breakerId))).toBeUndefined();
  return s;
}

/** Either player's next action: the Corp's once the Runner has no clicks left. */
const atAction = (s: GameState) => atRunnerAction(s) || atCorpAction(s);

/** Go on to the next choice, or to the next action when none opens. */
const goOn = (s: GameState) => drive(s, atAction);

/** Which card asks which player now, or null when nothing is asked. */
const asked = (s: GameState) =>
  s.pendingChoice
    ? { chooser: s.pendingChoice.chooser, sourceId: s.pendingChoice.sourceId }
    : null;

/** Go on from here to the next action, showing no choice opens on the way. */
function goOnUnasked(s: GameState): GameState {
  s = goOn(s);
  expect(asked(s)).toBeNull();
  expect(atAction(s)).toBe(true);
  return s;
}

const mark = (s: GameState) => getPublicView(s, "runner").markServerId;

/** Which of `ids` the open choice names in its options. */
const offered = (s: GameState, ...ids: string[]) =>
  ids.filter((id) => optionIds(s).some((o) => o.split(/[:|]/).includes(id)));

// ---------------------------------------------------------------------------
// Saci
// ---------------------------------------------------------------------------

describe("Saci (CR 9.6.5b, 9.1.9a, 10.3.1a)", () => {
  const SACI = "saci-1";
  const MAGNET = "magnet-1";
  const ENIGMA = "enigma-1";

  /** Go on past Magnet's own choice of a hosted program: Saci is the only one. */
  function magnetTakesSaci(s: GameState): GameState {
    if (s.pendingChoice) {
      expect(asked(s)).toEqual({ chooser: "corp", sourceId: MAGNET });
      s = pick(s, SACI);
    }
    expect(hostOf(s, SACI)).toBe(MAGNET);
    return s;
  }

  /** Saci is on the rezzed Magnet, Enigma is rezzed too, and HQ has been run successfully this turn. */
  function afterHqRun(): GameState {
    let s = runnerFirst({ grip: ["saci", "emergency-shutdown"] }, [
      [MAGNET, "rd"],
      [ENIGMA, "archives"],
    ]);
    s = installOnIce(s, SACI, MAGNET);
    s = goOnUnasked(
      toEncounter(magnetTakesSaci(rezOnApproach(run(s, "rd"), MAGNET)), MAGNET),
    );
    s = goOnUnasked(toEncounter(run(s, "archives"), ENIGMA));
    s = goOnUnasked(nextTurnBegins(s));
    s = goOnUnasked(run(s, "hq"));
    expect(hostOf(s, SACI)).toBe(MAGNET);
    expect([isRezzed(s, MAGNET), isRezzed(s, ENIGMA)]).toEqual([true, true]);
    return s;
  }

  /** The credits gained by derezzing `iceId` with Emergency Shutdown. */
  function shutDown(iceId: string): number {
    let s = afterHqRun();
    const credits = s.runner.credits;
    s = goOnUnasked(pick(play(s, "emergency-shutdown-1"), iceId));
    expect(isRezzed(s, iceId)).toBe(false);
    expect(hostOf(s, SACI)).toBe(MAGNET);
    expect(zone(s, SACI)).toBe("runner:installed");
    return s.runner.credits - credits;
  }

  it("Saci: derezzing the Magnet that hosts it gives it its ability back in time to gain 3 credits (ruling 1)", () => {
    expect(shutDown(MAGNET)).toBe(3);
  });

  it("Saci: control, derezzing another piece of ice gains nothing (ruling 1)", () => {
    expect(shutDown(ENIGMA)).toBe(0);
  });

  /** The credits gained as the Corp rezzes the ice Saci is hosted on. */
  function rezHost(iceId: string): number {
    let s = runnerFirst({ grip: ["saci"] }, [[iceId, "rd"]]);
    s = installOnIce(s, SACI, iceId);
    const credits = s.runner.credits;
    s = rezOnApproach(run(s, "rd"), iceId);
    if (iceId === MAGNET) s = magnetTakesSaci(s);
    s = toEncounter(s, iceId);
    expect(hostOf(s, SACI)).toBe(iceId);
    return s.runner.credits - credits;
  }

  it("Saci: when the Magnet hosting it is rezzed it has already lost its ability, so the Runner gains nothing (ruling 2)", () => {
    expect(rezHost(MAGNET)).toBe(0);
  });

  it("Saci: control, when the Enigma hosting it is rezzed the Runner gains 3 credits (ruling 2)", () => {
    expect(rezHost(ENIGMA)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Sipa
// ---------------------------------------------------------------------------

describe("Sipa (CR 9.6.6, 9.6.2, 1.12.4, 6.1.3f, 9.2.8b, 9.2.8d, 8.8.3, 8.8.4b, 9.3.2b)", () => {
  const SIPA = "sipa-1";
  const WHITESPACE = "whitespace-1";
  const PALISADE = "palisade-1";
  const VANILLA = "vanilla-1";
  const ENIGMA = "enigma-1";
  const TATU = "tatu-bola-1";
  const ICE_WALL = "ice-wall-1";

  /** Whitespace on R&D has been fully broken and passed with these Sipas installed. */
  function whitespacePassed(...sipas: string[]) {
    let s = runnerFirst(
      { grip: ["akamatsu-mem-chip", ...sipas, "gordian-blade"] },
      [
        [WHITESPACE, "rd"],
        [PALISADE, "new"],
        [VANILLA, "hq"],
      ],
    );
    const ids = sipas.map((_, i) => `sipa-${i + 1}`);
    s = installAll(s, "akamatsu-mem-chip-1", ...ids, "gordian-blade-1");
    const remote = serverOf(s, PALISADE);
    s = breakAll(toEncounter(run(s, "rd"), WHITESPACE), "gordian-blade-1", 2);
    s = goOn(s);
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      // The Runner orders the two copies: either one first.
      s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(ids).toContain(s.pendingChoice?.sourceId);
    return { s, remote };
  }

  const layout = (s: GameState, remote: ServerId) => ({
    rd: iceOn(s, "rd"),
    hq: iceOn(s, "hq"),
    remote: iceOn(s, remote),
  });

  it.skip("Sipa: two copies both trigger on one pass, and the second moves the passed ice again, from where the first put it (ruling 1; filed, area 10, CR 9.6.6: only one copy offers its swap)", () => {
    const { s, remote } = whitespacePassed("sipa", "sipa");
    const first = s.pendingChoice!.sourceId;
    const once = pick(s, PALISADE);
    expect(layout(once, remote)).toEqual({
      rd: [PALISADE],
      hq: [VANILLA],
      remote: [WHITESPACE],
    });
    expect(once.pendingChoice?.chooser).toBe("runner");
    expect(["sipa-1", "sipa-2"]).toContain(once.pendingChoice?.sourceId);
    expect(once.pendingChoice?.sourceId).not.toBe(first);

    const vanilla = goOn(pick(once, VANILLA));
    expect(layout(vanilla, remote)).toEqual({
      rd: [PALISADE],
      hq: [WHITESPACE],
      remote: [VANILLA],
    });
    expect(
      [WHITESPACE, PALISADE, VANILLA].map((id) => isRezzed(vanilla, id)),
    ).toEqual([true, false, false]);

    // Swapping with Palisade again puts both back.
    expect(layout(goOn(pick(once, PALISADE)), remote)).toEqual({
      rd: [WHITESPACE],
      hq: [VANILLA],
      remote: [PALISADE],
    });
  });

  it("Sipa: control, one copy makes one swap and offers no more (ruling 1)", () => {
    const { s, remote } = whitespacePassed("sipa");
    const once = goOnUnasked(pick(s, PALISADE));
    expect(layout(once, remote)).toEqual({
      rd: [PALISADE],
      hq: [VANILLA],
      remote: [WHITESPACE],
    });
    expect(isRezzed(once, WHITESPACE)).toBe(true);
    expect(isRezzed(once, PALISADE)).toBe(false);
  });

  /**
   * This turn Whitespace was fully broken and passed behind an unrezzed
   * Enigma. Spooned has since trashed Enigma, and the Runner encounters
   * Whitespace again, now outermost, with 10 credits.
   */
  function whitespaceAgain(): GameState {
    let s = runnerFirst({ grip: ["sipa", "gordian-blade", "spooned"] }, [
      [WHITESPACE, "rd"],
      [ENIGMA, "rd"],
      [VANILLA, "hq"],
    ]);
    expect(iceOn(s, "rd")).toEqual([ENIGMA, WHITESPACE]);
    s = installAll(s, SIPA, "gordian-blade-1");

    s = breakAll(toEncounter(run(s, "rd"), WHITESPACE), "gordian-blade-1", 2);
    // Not outermost: no offer.
    s = goOnUnasked(s);
    expect(isRezzed(s, ENIGMA)).toBe(false);
    expect(iceOn(s, "rd")).toEqual([ENIGMA, WHITESPACE]);

    s = toEncounter(playOn(s, "spooned-1", "rd"), ENIGMA);
    s = breakAll(s, "gordian-blade-1", 2);
    s = toEncounter(s, WHITESPACE);
    expect(zone(s, ENIGMA)).toMatch(/^corp:archives/);
    expect(iceOn(s, "rd")).toEqual([WHITESPACE]);
    s.runner.credits = 10; // the pool: enough to get past Whitespace unbroken
    return s;
  }

  it("Sipa: does nothing for ice passed behind another piece, nor for ice that is outermost later that turn but passed unbroken (ruling 2)", () => {
    const s = goOnUnasked(whitespaceAgain());
    expect(s.runner.credits).toBe(7);
    expect(iceOn(s, "rd")).toEqual([WHITESPACE]);
    expect(iceOn(s, "hq")).toEqual([VANILLA]);
  });

  it("Sipa: control, fully breaking the ice again once it is outermost lets the Runner swap it (ruling 2)", () => {
    let s = goOn(breakAll(whitespaceAgain(), "gordian-blade-1", 2));
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: SIPA });
    s = goOnUnasked(pick(s, VANILLA));
    expect(iceOn(s, "rd")).toEqual([VANILLA]);
    expect(iceOn(s, "hq")).toEqual([WHITESPACE]);
  });

  /** Tatu-Bola on R&D has been fully broken and passed; Vanilla is on a remote and Enigma in HQ. */
  function tatuPassed() {
    let s = runnerFirst({ hq: ["enigma"], grip: ["sipa", "corroder"] }, [
      [TATU, "rd"],
      [VANILLA, "new"],
    ]);
    const remote = serverOf(s, VANILLA);
    s = installAll(s, SIPA, "corroder-1");
    s = breakAll(toEncounter(run(s, "rd"), TATU), "corroder-1", 1);
    s = goOn(s);
    // The active player's ability comes first (CR 9.2.8b).
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: SIPA });
    return { s, remote };
  }

  /** The Corp uses Tatu-Bola to swap itself with Enigma. */
  function tatuSwaps(s: GameState): GameState {
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: TATU });
    const credits = s.corp.credits;
    s = pick(s, "swap");
    if (s.pendingChoice) s = pick(s, ENIGMA);
    s = goOnUnasked(s);
    expect(s.corp.credits).toBe(credits + 4);
    expect(zone(s, TATU)).toBe("corp:hq");
    expect(isRezzed(s, ENIGMA)).toBe(false);
    return s;
  }

  it("Sipa: resolves before Tatu-Bola's own swap, which then puts ice from HQ where Sipa moved Tatu-Bola (ruling 3)", () => {
    const { s, remote } = tatuPassed();
    const moved = pick(s, VANILLA);
    expect(iceOn(moved, "rd")).toEqual([VANILLA]);
    expect(iceOn(moved, remote)).toEqual([TATU]);
    const done = tatuSwaps(moved);
    expect(iceOn(done, "rd")).toEqual([VANILLA]);
    expect(iceOn(done, remote)).toEqual([ENIGMA]);
  });

  it("Sipa: control, when the Runner declines, Tatu-Bola's swap puts the ice from HQ on R&D (ruling 3)", () => {
    const { s, remote } = tatuPassed();
    const done = tatuSwaps(pick(s, "decline"));
    expect(iceOn(done, "rd")).toEqual([ENIGMA]);
    expect(iceOn(done, remote)).toEqual([VANILLA]);
  });

  /** Vanilla protects R&D, Ice Wall HQ and Enigma a remote; Sipa and Corroder are installed. */
  function twoBarriers(): GameState {
    const s = runnerFirst({ grip: ["sipa", "corroder"] }, [
      [VANILLA, "rd"],
      [ICE_WALL, "hq"],
      [ENIGMA, "new"],
    ]);
    return installAll(s, SIPA, "corroder-1");
  }

  /** Run `server`, fully break its one barrier and pass it. */
  const breakAndPass = (s: GameState, server: ServerId, iceId: string) =>
    goOn(breakAll(toEncounter(run(s, server), iceId), "corroder-1", 1));

  it("Sipa: only the first fully broken outermost ice passed each turn counts, even on another server and whether or not the first offer was used (ruling 4; CR 9.3.2b)", () => {
    const first = breakAndPass(twoBarriers(), "rd", VANILLA);
    expect(asked(first)).toEqual({ chooser: "runner", sourceId: SIPA });

    const used = goOnUnasked(pick(first, ENIGMA));
    expect(iceOn(used, "rd")).toEqual([ENIGMA]);
    const declined = goOnUnasked(pick(first, "decline"));
    expect(iceOn(declined, "rd")).toEqual([VANILLA]);

    for (const s of [used, declined]) {
      const after = breakAndPass(s, "hq", ICE_WALL);
      expect(asked(after)).toBeNull();
      expect(atAction(after)).toBe(true);
      expect(iceOn(after, "hq")).toEqual([ICE_WALL]);
    }
  });

  it("Sipa: control, an unrezzed ice passed earlier does not use up the turn's first time (ruling 4; CR 9.3.2b)", () => {
    let s = goOnUnasked(run(twoBarriers(), "rd"));
    expect(isRezzed(s, VANILLA)).toBe(false);
    s = breakAndPass(s, "hq", ICE_WALL);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: SIPA });
    s = goOnUnasked(pick(s, ENIGMA));
    expect(iceOn(s, "hq")).toEqual([ENIGMA]);
  });
});

// ---------------------------------------------------------------------------
// Stowaway
// ---------------------------------------------------------------------------

describe("Stowaway (CR 9.6.5b, 6.9.5a)", () => {
  const STOWAWAY = "stowaway-1";
  const VANILLA = "vanilla-1";
  const ILLUMINATION = "illumination-1";

  const start = () =>
    runnerFirst({ grip: ["stowaway", "illumination"] }, [[VANILLA, "rd"]]);

  /** Answer Illumination's offers with "no more" to the end of the run. */
  function declineInstalls(s: GameState): GameState {
    s = goOn(s);
    while (s.pendingChoice) {
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: ILLUMINATION });
      s = goOn(pick(s, "decline"));
    }
    return s;
  }

  it("Stowaway: installed by Illumination after the run was successful, it gives nothing for that run, but 2 credits for the next (ruling 1)", () => {
    let s = start();
    const credits = s.runner.credits;
    s = goOn(playOn(s, ILLUMINATION, "rd"));
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: ILLUMINATION });
    s = declineInstalls(pick(s, STOWAWAY));
    expect(hostOf(s, STOWAWAY)).toBe(VANILLA);
    expect(s.runner.credits).toBe(credits);

    s = goOnUnasked(run(s, "rd"));
    expect(s.runner.credits).toBe(credits + 2);
  });

  it("Stowaway: control, already on the ice before Illumination is played, it gives 2 credits for that run (ruling 1)", () => {
    let s = installOnIce(start(), STOWAWAY, VANILLA);
    const credits = s.runner.credits;
    s = goOn(playOn(s, ILLUMINATION, "rd"));
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      // Both abilities are pending: the Runner takes either first.
      s = must(s, { type: "choose_option", optionId: optionIds(s)[0]! });
    }
    s = declineInstalls(s);
    expect(s.runner.credits).toBe(credits + 2);
  });
});

// ---------------------------------------------------------------------------
// Tremolo
// ---------------------------------------------------------------------------

describe("Tremolo (CR 1.16.2a)", () => {
  const TREMOLO = "tremolo-1";
  const ICE_WALL = "ice-wall-1";

  /** The encounter with Ice Wall, with Tremolo and this cybernetic hardware installed and `credits` left. */
  function facingIceWall(hardware: string[], credits: number): GameState {
    // Each piece does 1 core damage as it is installed, and the last card of
    // the grip is trashed: one of the Sure Gambles.
    setRng(() => 0.99);
    let s = runnerFirst(
      {
        grip: [
          "tremolo",
          ...hardware.map((id) => id.replace(/-\d+$/, "")),
          ...Array<string>(5).fill("sure-gamble"),
        ],
      },
      [[ICE_WALL, "hq"]],
    );
    s = installAll(s, TREMOLO, ...hardware);
    for (const id of [TREMOLO, ...hardware]) {
      expect(zone(s, id)).toBe("runner:installed");
    }
    s = toEncounter(run(s, "hq"), ICE_WALL);
    s.runner.credits = credits; // the pool: what is left to break with
    return s;
  }

  it("Tremolo: with 4 cybernetic hardware installed breaking costs 0 credits, and the 1 credit too many is not gained (ruling 1)", () => {
    let s = facingIceWall(
      ["brain-cage-1", "skulljack-1", "ghosttongue-1", "zenit-chip-jz-2mj-1"],
      0,
    );
    s = breakAll(s, TREMOLO, 1);
    expect(s.runner.credits).toBe(0);
    // Ice Wall's one subroutine is broken: it does not end the run.
    s = drive(s, (x) => x.run?.phase === "success" || !x.run);
    expect(s.run?.phase).toBe("success");
    expect(goOn(s).runner.credits).toBe(0);
  });

  it("Tremolo: control, with 2 cybernetic hardware installed breaking costs 1 credit, so it cannot be used with 0 (ruling 1)", () => {
    const hardware = ["brain-cage-1", "skulljack-1"];
    expect(listed(facingIceWall(hardware, 0), breaks(TREMOLO))).toBeUndefined();
    const s = breakAll(facingIceWall(hardware, 1), TREMOLO, 1);
    expect(s.runner.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tunnel Vision
// ---------------------------------------------------------------------------

describe("Tunnel Vision (CR 10.11.2, 10.11.2a, 10.11.3, 10.11.4, 9.6.5b)", () => {
  const TUNNEL = "tunnel-vision-1";
  const VIRTUOSO = "virtuoso-1";
  const CARPE = "carpe-diem-1";
  const BACKSTITCHING = "backstitching-1";
  const CENTRALS = ["hq", "rd", "archives"] as const;
  /** One roll in each third: each central server is as likely as the others (CR 10.11.2a). */
  const ROLLS = [0.1, 0.5, 0.9];

  /** A Vanilla protecting each central server. */
  const VANILLAS: Record<string, string> = {
    hq: "vanilla-1",
    rd: "vanilla-2",
    archives: "vanilla-3",
  };
  const VANILLA_ICE: Ice = CENTRALS.map((id) => [VANILLAS[id]!, id]);

  /** Do `step` with the next random pick falling on `roll`. */
  function rolling(roll: number, step: () => GameState): GameState {
    setRng(() => roll);
    const s = step();
    setRng(null);
    return s;
  }

  /** Play Carpe Diem: `run` its mark, or decline to. */
  function carpeDiem(s: GameState, answer: "run" | "decline"): GameState {
    s = play(s, CARPE);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: CARPE });
    return pick(s, answer);
  }

  /** The second Runner turn begins with Tunnel Vision and Virtuoso both waiting. */
  function bothPending(): GameState {
    const s = nextTurnBegins(
      installAll(
        runnerFirst({ grip: ["tunnel-vision", "virtuoso", "carpe-diem"] }),
        TUNNEL,
        VIRTUOSO,
      ),
    );
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.label).sort()).toEqual([
      "Tunnel Vision",
      "Virtuoso",
    ]);
    expect(mark(s)).toBeNull();
    return s;
  }

  /** Resolve the turn-begin ability of the card titled `title` first, and the other after it. */
  function orderedFrom(s: GameState, title: string): GameState {
    const option = s.pendingChoice!.options.find((o) => o.label === title)!;
    return goOnUnasked(must(s, { type: "choose_option", optionId: option.id }));
  }

  it("Tunnel Vision: with Virtuoso too, one server is picked as the turn begins, whichever goes first, and Carpe Diem keeps and runs it (ruling 1)", () => {
    const s = bothPending();
    for (const title of ["Tunnel Vision", "Virtuoso"]) {
      // The first pick is always the same roll; each later one would differ.
      const picks = [0.5, 0.1, 0.9, 0.1, 0.9];
      let rolls = 0;
      setRng(() => picks[Math.min(rolls++, picks.length - 1)]!);
      const begun = orderedFrom(s, title);
      const chosen = mark(begun)!;
      expect(CENTRALS).toContain(chosen);
      // One pick was made, not two.
      expect(rolls).toBe(1);

      const ran = carpeDiem(begun, "run");
      expect(mark(ran)).toBe(chosen);
      expect(ran.run?.attackedServerId).toBe(chosen);
      expect(rolls).toBe(1);
      setRng(null);
    }
  });

  it("Tunnel Vision: control, the mark ends with the turn, and the next turn picks among all three central servers again (ruling 1)", () => {
    const first = rolling(0.5, () => orderedFrom(bothPending(), "Virtuoso"));
    expect(CENTRALS).toContain(mark(first)!);
    const corp = runnerTakesCredits(first);
    expect(mark(corp)).toBeNull();
    const next = corpTakesCredits(corp);
    expect(mark(next)).toBeNull();
    const marks = ROLLS.map((roll) =>
      mark(rolling(roll, () => orderedFrom(next, "Virtuoso")))!,
    );
    expect(anyOrder(marks)).toEqual(anyOrder(CENTRALS));
  });

  /** Run `server` to the encounter with its Vanilla. */
  const faceVanilla = (s: GameState, server: string) =>
    toEncounter(run(s, server as ServerId), VANILLAS[server]!);

  it("Tunnel Vision: installed during the turn it sets no mark, so it breaks nothing on any central server until the next turn begins and sets one (ruling 2)", () => {
    let s = installAll(
      runnerFirst({ grip: ["tunnel-vision"] }, VANILLA_ICE),
      TUNNEL,
    );
    expect(mark(s)).toBeNull();
    for (const server of CENTRALS) {
      s = faceVanilla(s, server);
      expect(mark(s)).toBeNull();
      expect(listed(s, breaks(TUNNEL))).toBeUndefined();
      // The Runner can use its other ability here, so credits are not why.
      expect(paidAbility(s, TUNNEL)).toMatchObject({
        abilityId: "tunnel-vision-pump",
      });
      s = drive(s, (x) => !x.run);
    }

    const corp = runnerTakesCredits(s);
    expect(mark(corp)).toBeNull();
    s = goOnUnasked(corpTakesCredits(corp));
    const chosen = mark(s)!;
    expect(CENTRALS).toContain(chosen);
    // Control: installed as the turn began, it breaks ice on the mark only.
    const other = CENTRALS.find((id) => id !== chosen)!;
    expect(listed(faceVanilla(s, other), breaks(TUNNEL))).toBeUndefined();
    s = faceVanilla(s, chosen);
    const credits = s.runner.credits;
    s = breakAll(s, TUNNEL, 1);
    expect(s.runner.credits).toBe(credits - 2);
  });

  it("Tunnel Vision: the mark Backstitching set stays after Backstitching is trashed, and Carpe Diem runs that server; the mark ends with the turn (ruling 3)", () => {
    let s = installAll(
      runnerFirst({ grip: ["backstitching", "carpe-diem"] }, VANILLA_ICE),
      BACKSTITCHING,
    );
    s = rolling(0.5, () => goOnUnasked(nextTurnBegins(s)));
    const chosen = mark(s)!;
    expect(CENTRALS).toContain(chosen);

    s = must(faceVanilla(s, chosen), paidAbilityOf(BACKSTITCHING, s, chosen));
    s = goOnUnasked(s);
    expect(zone(s, BACKSTITCHING)).toBe("runner:heap");
    expect(mark(s)).toBe(chosen);

    for (const roll of ROLLS) {
      const ran = rolling(roll, () => carpeDiem(s, "run"));
      expect(mark(ran)).toBe(chosen);
      expect(ran.run?.attackedServerId).toBe(chosen);
    }

    s = runnerTakesCredits(s);
    expect(mark(s)).toBeNull();
    // Control: with no card left to identify a mark, the next turn has none.
    s = goOnUnasked(corpTakesCredits(s));
    expect(s.activeSide).toBe("runner");
    expect(mark(s)).toBeNull();
  });

  /** Backstitching's bypass, as listed at the encounter with the Vanilla on `server`. */
  function paidAbilityOf(cardId: string, s: GameState, server: string): Action {
    const action = paidAbility(faceVanilla(s, server), cardId);
    if (!action) throw new Error(`${cardId} has no ability to use`);
    return action;
  }

  it("Tunnel Vision: breaks ice on the mark that Carpe Diem set earlier in the turn, with the event already in the heap; the mark ends with the turn (ruling 3)", () => {
    const start = runnerFirst(
      { grip: ["carpe-diem", "tunnel-vision"] },
      VANILLA_ICE,
    );
    expect(mark(start)).toBeNull();
    const marks = ROLLS.map((roll) => {
      let s = rolling(roll, () => goOnUnasked(carpeDiem(start, "decline")));
      const chosen = mark(s)!;
      expect(zone(s, CARPE)).toBe("runner:heap");
      s = installAll(s, TUNNEL);
      expect(mark(s)).toBe(chosen);

      s = faceVanilla(s, chosen);
      const credits = s.runner.credits;
      s = breakAll(s, TUNNEL, 1);
      expect(s.runner.credits).toBe(credits - 2);
      // The broken subroutine does not end the run: Vanilla is passed.
      s = drive(s, (x) => x.run?.phase !== "encounter_ice");
      expect(s.run?.phase).toBe("movement");
      expect(mark(runnerTakesCredits(goOnUnasked(s)))).toBeNull();
      return chosen;
    });
    expect(anyOrder(marks)).toEqual(anyOrder(CENTRALS));
  });
});

// ---------------------------------------------------------------------------
// Umbrella
// ---------------------------------------------------------------------------

describe("Umbrella (CR 8.4.4a)", () => {
  const UMBRELLA = "umbrella-1";
  const ENIGMA = "enigma-1";

  const hands = (s: GameState) => ({
    runner: s.runner.hand.length,
    corp: s.corp.hand.length,
  });

  /** Umbrella has broken both subroutines of the Enigma that hosts Saci, and the Runner is asked about the draw. */
  function broken(): GameState {
    let s = runnerFirst({ grip: ["umbrella", "saci"] }, [[ENIGMA, "hq"]]);
    s = installOnIce(installAll(s, UMBRELLA), "saci-1", ENIGMA);
    s = toEncounter(run(s, "hq"), ENIGMA);
    const credits = s.runner.credits;
    const before = hands(s);
    s = must(s, paidAbility(s, UMBRELLA)!);
    expect(s.runner.credits).toBe(credits - 2);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: UMBRELLA });
    expect(hands(s)).toEqual(before);
    return s;
  }

  it.skip("Umbrella: the Runner says whether to draw, then the Corp does, and only then do both draw (ruling 1; filed, area 11, CR 8.4.4a: the Runner draws before the Corp is asked)", () => {
    let s = broken();
    const { runner, corp } = hands(s);
    s = pick(s, "draw");
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: UMBRELLA });
    // Nothing is drawn until both have answered.
    expect(hands(s)).toEqual({ runner, corp });
    s = pick(s, "draw");
    expect(hands(s)).toEqual({ runner: runner + 1, corp: corp + 1 });
  });

  it("Umbrella: control, a player who says no draws nothing while the other draws 1 (ruling 1)", () => {
    const s = broken();
    const { runner, corp } = hands(s);
    const declined = pick(s, "decline");
    expect(asked(declined)).toEqual({ chooser: "corp", sourceId: UMBRELLA });
    expect(hands(pick(declined, "draw"))).toEqual({ runner, corp: corp + 1 });
    expect(hands(pick(pick(s, "draw"), "decline"))).toEqual({
      runner: runner + 1,
      corp,
    });
    // Both subroutines were broken: Enigma does not end the run.
    const on = drive(
      pick(declined, "decline"),
      (x) => x.run?.phase === "success" || !x.run,
    );
    expect(on.run?.phase).toBe("success");
    expect(hands(on)).toEqual({ runner, corp });
  });
});

// ---------------------------------------------------------------------------
// World Tree
// ---------------------------------------------------------------------------

describe("World Tree (CR 8.7.2a, 8.7.2b, 8.7.3, 8.1.4a, 1.16.3, 10.3.1e, 9.1.2a, 6.9.5a)", () => {
  const TREE = "world-tree-1";
  const CACHE = "cache-1";
  const CORRODER = "corroder-1";

  /** Run `server` to World Tree's offer as the run is declared successful. */
  function treeOffer(s: GameState, server: ServerId): GameState {
    s = goOn(run(s, server));
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: TREE });
    expect(s.run?.phase).toBe("success");
    return s;
  }

  /** Install the found card, trashing nothing first, still during the run. */
  function installFound(s: GameState, id: string): GameState {
    s = pick(s, `:${id}`);
    if (optionIds(s).includes("choose-cards-done")) {
      s = pick(s, "choose-cards-done");
    }
    expect(zone(s, id)).toBe("runner:installed");
    return s;
  }

  /** Apex's first turn: Cache is installed facedown or faceup, and World Tree faceup. */
  function apex(facedown: boolean): GameState {
    let s = runnerTurnBegins({
      runnerIdentity: "apex-invasive-predator",
      grip: ["world-tree", "cache"],
      stack: STACK.map((id) => id.replace(/-\d+$/, "")),
    });
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = goOnUnasked(
      facedown ? pick(pick(s, "accept"), CACHE) : pick(s, "decline"),
    );
    s = installAll(s, TREE, ...(facedown ? [] : [CACHE]));
    expect(zone(s, CACHE)).toBe("runner:installed");
    expect(s.cards[CACHE]!.faceup).toBe(!facedown);
    expect(s.runner.deck).toEqual(STACK);
    return s;
  }
  const STACK = [
    "gordian-blade-1",
    "akamatsu-mem-chip-1",
    "sure-gamble-1",
    "diesel-1",
  ];

  it("World Tree: a facedown card can be trashed to it but has no type, so no card can be found, and the stack is still shuffled (ruling 1)", () => {
    let s = treeOffer(apex(true), "archives");
    const credits = s.runner.credits;
    const installed = s.runner.installed.filter((id) => id !== CACHE);
    setRng(() => 0); // a shuffle that changes the order
    s = pick(s, CACHE);
    expect(zone(s, CACHE)).toBe("runner:heap");
    expect(offered(s, ...STACK)).toEqual([]);
    while (s.pendingChoice) {
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: TREE });
      s = goOn(pick(s, "nothing"));
    }
    expect(s.runner.installed).toEqual(installed);
    expect(anyOrder(s.runner.deck)).toEqual(anyOrder(STACK));
    expect(s.runner.deck).not.toEqual(STACK);
    expect(s.runner.credits).toBe(credits);
  });

  it("World Tree: control, a faceup Cache is a program, so a program is found and installed for 3 credits less (ruling 1)", () => {
    let s = treeOffer(apex(false), "archives");
    const credits = s.runner.credits;
    s = pick(s, CACHE);
    expect(offered(s, ...STACK)).toEqual(["gordian-blade-1"]);
    s = installFound(s, "gordian-blade-1");
    expect(s.runner.credits).toBe(credits - 1);
  });

  /** World Tree, Akamatsu Mem Chip and these programs are installed; T400 Memory Diamond is in the stack, and the chip is trashed to World Tree. */
  function chipTrashed(...programs: string[]): GameState {
    let s = runnerFirst({
      grip: [
        "akamatsu-mem-chip",
        "world-tree",
        ...programs.map((id) => id.replace(/-\d+$/, "")),
      ],
      stack: ["sure-gamble", "t400-memory-diamond"],
    });
    s = installAll(s, "akamatsu-mem-chip-1", TREE, ...programs);
    expect(s.runner.deck).toEqual(["sure-gamble-1", T400]);
    s = pick(treeOffer(s, "archives"), "akamatsu-mem-chip-1");
    expect(zone(s, "akamatsu-mem-chip-1")).toBe("runner:heap");
    return s;
  }
  const T400 = "t400-memory-diamond-1";

  it.skip("World Tree: trashing the Akamatsu Mem Chip that holds 5 memory of programs makes the Runner trash one before searching, though the T400 Memory Diamond found gives the memory back (ruling 2; filed, area 11, CR 1.16.3, 10.3.1e: once the program is trashed, the search never happens)", () => {
    let s = chipTrashed(CORRODER, CACHE, "rezeki-1");
    // The program to trash is chosen before the search shows anything.
    expect(s.pendingChoice?.chooser).toBe("runner");
    const programs = [TREE, CORRODER, CACHE, "rezeki-1"];
    expect(anyOrder(offered(s, ...programs))).toEqual(anyOrder(programs));
    expect(offered(s, T400)).toEqual([]);
    s = pick(s, "rezeki-1");
    expect(zone(s, "rezeki-1")).toBe("runner:heap");

    const credits = s.runner.credits;
    expect(offered(s, T400)).toEqual([T400]);
    s = goOnUnasked(installFound(s, T400));
    // 2 credits, 3 less.
    expect(s.runner.credits).toBe(credits);
    expect(zone(s, "rezeki-1")).toBe("runner:heap");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([TREE, CORRODER, CACHE, T400]),
    );
  });

  it("World Tree: control, with only 4 memory in use no program is trashed before the search (ruling 2; CR 10.3.1e)", () => {
    let s = chipTrashed(CORRODER, CACHE);
    expect(offered(s, T400)).toEqual([T400]);
    s = goOnUnasked(installFound(s, T400));
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([TREE, CORRODER, CACHE, T400]),
    );
  });

  /** Corroder is on top of a stack of events; Cache is trashed to World Tree, the first installed card trashed this turn. */
  function cacheTrashed(...others: string[]): GameState {
    let s = runnerFirst({
      grip: ["world-tree", "cache", ...others.map((id) => id.slice(0, -2))],
      stack: ["corroder", "sure-gamble", "diesel", "dirty-laundry"],
    });
    s = installAll(s, TREE, CACHE, ...others);
    expect(s.runner.deck).toEqual([CORRODER, ...EVENTS]);
    setRng(() => 0); // a shuffle that changes the order
    return pick(treeOffer(s, "archives"), CACHE);
  }
  const EVENTS = ["sure-gamble-1", "diesel-1", "dirty-laundry-1"];

  it("World Tree: Reaver draws the stack's only program before the search, which then finds nothing (ruling 3; CR 1.16.3, 9.1.2a)", () => {
    let s = cacheTrashed("reaver-1");
    expect(zone(s, CACHE)).toBe("runner:heap");
    expect(zone(s, CORRODER)).toBe("runner:grip");
    expect(offered(s, CORRODER, ...EVENTS)).toEqual([]);
    while (s.pendingChoice) {
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: TREE });
      s = goOn(pick(s, "nothing"));
    }
    s = goOnUnasked(s);
    expect(zone(s, CORRODER)).toBe("runner:grip");
    expect(anyOrder(s.runner.deck)).toEqual(anyOrder(EVENTS));
    expect(s.runner.deck).not.toEqual(EVENTS);
  });

  it("World Tree: control, without Reaver nothing is drawn and the program is found and installed (ruling 3; CR 8.7.2a)", () => {
    let s = cacheTrashed();
    const grip = [...s.runner.hand];
    expect(offered(s, CORRODER, ...EVENTS)).toEqual([CORRODER]);
    s = installFound(s, CORRODER);
    expect(s.runner.hand).toEqual(grip);
  });

  /** World Tree and Cache are installed, Tapwrm and Corroder are in the stack, and a remote holds PAD Campaign. */
  function tapwrmInStack(): { s: GameState; remote: ServerId } {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["world-tree", "cache"],
      stack: ["tapwrm", "corroder"],
    });
    stackIs(s, TAPWRM, CORRODER);
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpTakesCredits(s);
    s.runner.credits = 40;
    s = installAll(s, TREE, CACHE);
    expect(s.runner.deck).toEqual([TAPWRM, CORRODER]);
    return { s, remote };
  }
  const TAPWRM = "tapwrm-1";

  it("World Tree: the successful run on R&D that triggers it already lets Tapwrm be found and installed, during that same run (ruling 4; CR 6.9.5a, 8.7.2b)", () => {
    let s = pick(treeOffer(tapwrmInStack().s, "rd"), CACHE);
    const credits = s.runner.credits;
    expect(anyOrder(offered(s, TAPWRM, CORRODER))).toEqual(
      anyOrder([TAPWRM, CORRODER]),
    );
    s = installFound(s, TAPWRM);
    expect(s.runner.credits).toBe(credits);
    expect(s.run?.attackedServerId).toBe("rd");
  });

  it("World Tree: control, on a remote server with no central server run this turn Tapwrm cannot be found, though Corroder can (ruling 4; CR 8.7.2b)", () => {
    const { s: start, remote } = tapwrmInStack();
    let s = pick(treeOffer(start, remote), CACHE);
    expect(offered(s, TAPWRM, CORRODER)).toEqual([CORRODER]);
    s = installFound(s, CORRODER);
    expect(zone(s, TAPWRM)).toBe("runner:stack");
  });
});
