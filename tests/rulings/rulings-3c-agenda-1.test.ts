/**
 * Official rulings on agendas, TL-rulings-3c batch agenda-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states in our own words what the rules require, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Expected values come from the printed text and the CR (v26.03), never from
 * the engine. Every board is reached by legal moves with the game builder
 * (tests/helpers/game.ts) from a starting HQ, R&D, grip and stack. Only a pool
 * of credits is set directly, where how it got there is not what the test is
 * about, and a comment says so.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import type { ServerId } from "../../src/state/types/servers.js";
import type { Side } from "../../src/state/types/shared.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { engineIdView } from "../helpers/seatView.js";
import { setZone } from "../helpers/setup.js";
import { must, optionIds, pick } from "./rulings-helpers.js";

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

/** Identities with no ability that touches these games. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

const copies = (n: number, defId: string): string[] =>
  Array.from({ length: n }, () => defId);

/** The ids the game builder gives the dealt cards: `<defId>-<n>`. */
function dealtIds(defIds: readonly string[]): string[] {
  const seen: Record<string, number> = {};
  return defIds.map((d) => `${d}-${(seen[d] = (seen[d] ?? 0) + 1)}`);
}

/**
 * The Corp's first action with exactly the dealt HQ and grip. The first
 * mandatory draw is taken from a spare card, so `rd` is still on top of R&D.
 * Hedge Funds and Sure Gambles lie under the dealt cards.
 */
function game(cards: Deal = {}): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    rd: ["vanilla", ...(cards.rd ?? []), ...copies(14, "hedge-fund")],
    stack: [...(cards.stack ?? []), ...copies(10, "sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(cards.hq ?? []));
  setZone(s, "runner:grip", dealtIds(cards.grip ?? []));
  s.corp.credits = 40; // pool for the installs, advances and rezzes
  return s;
}

type Match = (a: Action) => boolean;

const listed = (s: GameState, match: Match): boolean =>
  legalActions(s).some(match);

/** Take the listed action `match` finds, with no passing before it. */
function use(s: GameState, match: Match): GameState {
  const a = legalActions(s).find(match);
  if (!a) {
    const types = legalActions(s).map((x) => JSON.stringify(x));
    throw new Error(`not listed at ${s.timingKey}: ${types.join(", ")}`);
  }
  return must(s, a);
}

const ability =
  (cardId: string, abilityId: string): Match =>
  (a) =>
    a.type === "use_paid_ability" &&
    a.cardId === cardId &&
    a.abilityId === abilityId;

/** Any ability of `cardId` a player could use now. */
const anyAbility =
  (cardId: string): Match =>
  (a) =>
    a.type === "use_paid_ability" && a.cardId === cardId;

const agendaCounters = (s: GameState, id: string) =>
  s.cards[id]!.agendaCounters ?? 0;
const advancements = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const defIds = (s: GameState, ids: readonly string[]) =>
  ids.map((id) => s.cards[id]!.defId ?? "");
const iceOf = (s: GameState, serverId: ServerId) => s.servers[serverId]!.ice;
const scoreArea = (s: GameState, side: Side) =>
  engineIdView(s, side).self.scoreArea;

/** The cards the Runner has been shown, in order. */
const shownToRunner = (s: GameState) =>
  getPublicView(s, "runner").reveals.flatMap((r) =>
    r.cards.map((c) => c.defId),
  );

/** Who is asked, and by which card. */
const asked = (s: GameState) =>
  s.pendingChoice && {
    chooser: s.pendingChoice.chooser,
    sourceId: s.pendingChoice.sourceId,
  };

/**
 * Take credits, pass windows and discard Hedge Funds and Sure Gambles, until
 * `stop` holds or any other choice opens.
 */
function walk(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 150 && !stop(s); i++) {
    if (s.pendingChoice) {
      const filler = s.timingKey.endsWith(".discard")
        ? optionIds(s).find((id) => /hedge-fund|sure-gamble/.test(id))
        : undefined;
      if (!filler) return s;
      s = pick(s, filler);
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`nothing to do at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

const atAction = (side: Side) => (s: GameState) =>
  s.timingKey === `${side}.takeAction` && !s.pendingChoice && !s.run;

/** Advance `id` to `n` counters, over as many Corp turns as it takes. */
function advanceTo(s: GameState, id: string, n: number): GameState {
  while (advancements(s, id) < n) {
    s = toCorpAction(s.corp.clicks === 0 ? endTurn(s) : s);
    s = advance(s, id);
  }
  return s;
}

// --- Runs ------------------------------------------------------------------

const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

const PASSIVE: Action["type"][] = [
  "pass_window",
  "continue_run",
  "accept_damage",
  "access_card",
  "finish_access",
  "finish_breach",
];

/**
 * Pass, go on with the run and access what is offered, until `stop` holds,
 * the run ends or a choice other than the breach itself opens. The Corp
 * rezzes each ice in `rezIce` when it is approached.
 */
function goOn(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  rezIce: readonly string[] = [],
): GameState {
  for (let i = 0; i < 100 && s.run && !stop(s) && !s.done; i++) {
    if (s.pendingChoice) {
      if (optionIds(s).join() !== "breach") return s;
      s = pick(s, "breach");
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      PASSIVE.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

/** The paid ability window of the encounter with `iceId` (CR 6.9.3b). */
const inEncounter = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** Go on to the encounter with `iceId`, the Corp rezzing it if need be. */
function encounter(s: GameState, iceId: string): GameState {
  s = goOn(s, inEncounter(iceId), [iceId]);
  expect(inEncounter(iceId)(s)).toBe(true);
  return s;
}

const offersJackOut = (s: GameState) => listed(s, (a) => a.type === "jack_out");

/** Break every subroutine `breakerId` can break now. */
function breakAll(s: GameState, breakerId = "gordian-blade-1"): GameState {
  const breaks: Match = (a) =>
    a.type === "break_subroutine" && a.breakerId === breakerId;
  expect(listed(s, breaks)).toBe(true);
  while (listed(s, breaks)) s = use(s, breaks);
  return s;
}

/**
 * How many times Gordian Blade must be pumped (+1 strength each) before it can
 * break the encountered code gate. Its strength is the ice's strength less
 * this number, when the number is over 0.
 */
function pumpsNeeded(s: GameState): number {
  for (let n = 0; n < 15; n++) {
    if (
      listed(
        s,
        (a) =>
          a.type === "break_subroutine" && a.breakerId === "gordian-blade-1",
      )
    ) {
      return n;
    }
    s = use(s, ability("gordian-blade-1", "gordian-pump"));
  }
  throw new Error("Gordian Blade cannot break this ice");
}

/** Steal the agenda `id` from a new remote on the Runner's first turn. */
function stolen(id: string, defId: string): GameState {
  let s = corpInstall(game({ hq: [defId] }), id, "new");
  s = passRun(startRun(s, serverOf(s, id), "breach", null));
  s = toRunnerAction(s);
  expect(scoreArea(s, "runner")).toContain(id);
  return s;
}

// ---------------------------------------------------------------------------
// Click abilities of a stolen agenda
// ---------------------------------------------------------------------------

describe("the Runner cannot use the ability of an agenda they stole; the Corp can (CR 1.14.4, 1.14.4a)", () => {
  it("Next Big Thing: from the Runner's score area only the Corp may use it, on their own turn (ruling 1)", () => {
    const NBT = "next-big-thing-1";
    const draw: Action = {
      type: "use_paid_ability",
      cardId: NBT,
      abilityId: "next-big-thing-draw",
    };
    let s = stolen(NBT, "next-big-thing");
    expect(agendaCounters(s, NBT)).toBe(1);
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(listed(s, anyAbility(NBT))).toBe(false);
    expect(applyAction(s, draw).ok).toBe(false);

    s = toCorpAction(s);
    const before = { clicks: s.corp.clicks, hq: s.corp.hand.length };
    s = must(s, draw);
    expect(s.corp.clicks).toBe(before.clicks - 1);
    expect(agendaCounters(s, NBT)).toBe(0);
    expect(s.corp.hand).toHaveLength(before.hq + 4);
    // Then any number of cards from HQ go into R&D; here, one.
    const rd = s.corp.deck.length;
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: NBT });
    s = pick(s, "hedge-fund");
    s = pick(s, "done");
    expect(s.corp.hand).toHaveLength(before.hq + 3);
    expect(s.corp.deck).toHaveLength(rd + 1);
  });

  it("Oracle Thinktank: from the Runner's score area only the Corp may use it, on their own turn (ruling 1)", () => {
    const ORACLE = "oracle-thinktank-1";
    const shuffle: Action = {
      type: "use_paid_ability",
      cardId: ORACLE,
      abilityId: "oracle-shuffle",
    };
    let s = stolen(ORACLE, "oracle-thinktank");
    expect(s.runner.tags).toBe(1);
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(listed(s, anyAbility(ORACLE))).toBe(false);
    expect(applyAction(s, shuffle).ok).toBe(false);

    s = toCorpAction(s);
    const before = { clicks: s.corp.clicks, rd: s.corp.deck.length };
    s = must(s, shuffle);
    expect(s.corp.clicks).toBe(before.clicks - 1);
    expect(s.runner.tags).toBe(0);
    expect(scoreArea(s, "runner")).toEqual([]);
    expect(s.corp.deck).toHaveLength(before.rd + 1);
    expect(defIds(s, s.corp.deck)).toContain("oracle-thinktank");
  });
});

// ---------------------------------------------------------------------------
// Dividends
// ---------------------------------------------------------------------------

/**
 * `defId` scored with 3 advancement counters beside SanSan City Grid. Rezzed,
 * SanSan City Grid lowers the requirement of 3 to 2.
 */
function scoredBesideSanSan(
  defId: string,
  sansanRezzed: boolean,
  hq: readonly string[] = [],
): GameState {
  const id = `${defId}-1`;
  let s = game({ hq: [defId, "sansan-city-grid", ...hq] });
  s = corpInstall(s, id, "new");
  s = corpInstall(s, "sansan-city-grid-1", { root: serverOf(s, id) });
  if (sansanRezzed) s = rez(s, "sansan-city-grid-1");
  s = advanceTo(s, id, 3);
  expect(isRezzed(s, "sansan-city-grid-1")).toBe(sansanRezzed);
  s = score(s, id);
  expect(scoreArea(s, "corp")).toEqual([id]);
  return s;
}

describe("Dividends counts against the lowered advancement requirement (CR 10.13.1, 10.13.2)", () => {
  /** Its counters once scored beside a rezzed, then an unrezzed, SanSan. */
  function dividends(defId: string) {
    return [true, false].map((sansanRezzed) => {
      const s = scoredBesideSanSan(defId, sansanRezzed);
      return {
        agenda: agendaCounters(s, `${defId}-1`),
        advancement: advancements(s, `${defId}-1`),
      };
    });
  }

  const ONE_THEN_NONE = [
    { agenda: 1, advancement: 0 },
    { agenda: 0, advancement: 0 },
  ];

  it("Off the Books: scored with 3 advancement counters beside a rezzed SanSan City Grid it gets 1 agenda counter, and none beside an unrezzed one (ruling 1)", () => {
    expect(dividends("off-the-books")).toEqual(ONE_THEN_NONE);
  });

  it("Project Ingatan: scored with 3 advancement counters beside a rezzed SanSan City Grid it gets 1 agenda counter, and none beside an unrezzed one (ruling 1)", () => {
    expect(dividends("project-ingatan")).toEqual(ONE_THEN_NONE);
  });

  it("Sericulture Expansion: scored with 3 advancement counters beside a rezzed SanSan City Grid it gets 1 agenda counter, and none beside an unrezzed one (ruling 1)", () => {
    expect(dividends("sericulture-expansion")).toEqual(ONE_THEN_NONE);
  });
});

// ---------------------------------------------------------------------------
// When the discard phase ends
// ---------------------------------------------------------------------------

describe("abilities as the discard phase ends come after the discard step (CR 5.6.3a, 5.6.3d)", () => {
  it("Off the Books: the card it finds may be a sixth card in HQ, and the Corp does not discard again (ruling 2)", () => {
    const OTB = "off-the-books-1";
    let s = scoredBesideSanSan("off-the-books", true, copies(5, "hedge-fund"));
    // Control: the discard step itself does take HQ down to 5.
    s = walk(s, (x) => !!x.pendingChoice);
    expect(s.timingKey).toBe("corp.discard");
    expect(s.corp.hand.length).toBeGreaterThan(5);
    s = walk(s);
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: OTB });
    expect(s.corp.hand).toHaveLength(5);
    const archives = s.corp.discardPile.length;
    expect(archives).toBeGreaterThan(0);

    s = pick(s, "search");
    s = pick(s, "hedge-fund"); // an operation, so it cannot be installed
    expect(shownToRunner(s)).toEqual(["hedge-fund"]);
    expect(agendaCounters(s, OTB)).toBe(0);
    expect(s.corp.hand).toHaveLength(6);

    s = walk(s, atAction("runner"));
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.takeAction");
    expect(s.corp.hand).toHaveLength(6);
    expect(s.corp.discardPile).toHaveLength(archives);
  });

  /** Project Ingatan scored, PAD Campaign the one card discarded this turn. */
  function discardsPad(sansanRezzed: boolean): GameState {
    let s = scoredBesideSanSan("project-ingatan", sansanRezzed, [
      "pad-campaign",
      ...copies(4, "hedge-fund"),
    ]);
    expect(s.corp.discardPile).toEqual([]);
    s = walk(s, (x) => !!x.pendingChoice);
    expect(s.timingKey).toBe("corp.discard");
    s = pick(s, "pad-campaign-1");
    // More than one card over the maximum hand size: discard the rest.
    s = walk(s, (x) => atAction("runner")(x));
    expect(defIds(s, s.corp.discardPile)).toContain("pad-campaign");
    return s;
  }

  it("Project Ingatan: a card discarded in this same discard phase may be installed from Archives (ruling 2)", () => {
    const INGATAN = "project-ingatan-1";
    let s = discardsPad(true);
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: INGATAN });
    const credits = s.corp.credits;
    s = pick(s, "install");
    expect(agendaCounters(s, INGATAN)).toBe(0);
    s = pick(s, "pad-campaign");
    s = pick(s, "new_remote");
    s = walk(s, atAction("runner"));
    const remotes = Object.values(s.servers).filter((x) =>
      defIds(s, x.root).includes("pad-campaign"),
    );
    expect(remotes).toHaveLength(1);
    const pad = remotes[0]!.root[0]!;
    expect(isRezzed(s, pad)).toBe(false);
    expect(s.corp.credits).toBe(credits);
    expect(defIds(s, s.corp.discardPile)).not.toContain("pad-campaign");
  });

  it("control: with no agenda counter on Project Ingatan the Corp is offered no install (CR 5.6.3d)", () => {
    const s = discardsPad(false);
    expect(s.pendingChoice).toBeFalsy();
    expect(atAction("runner")(s)).toBe(true);
    expect(defIds(s, s.corp.discardPile)).toContain("pad-campaign");
  });
});

// ---------------------------------------------------------------------------
// Personality Profiles
// ---------------------------------------------------------------------------

describe("Personality Profiles trashes from the grip before the found card is added to it (CR 8.7.5, 9.11.4d)", () => {
  const RANDOM = [0, 0.5, 0.99];

  /** The Runner plays Hostage and finds Kati Jones, `roll` deciding the trash. */
  function hostage(profiles: boolean, gambles: number, roll: number) {
    let s = game({
      hq: ["personality-profiles"],
      grip: ["hostage", ...copies(gambles, "sure-gamble")],
      stack: ["kati-jones"],
    });
    if (profiles) s = installAndScore(s, "personality-profiles-1");
    s = toRunnerAction(s);
    const clicks = s.runner.clicks;
    setRng(() => roll);
    s = play(s, "hostage-1");
    s = pick(s, "kati-jones");
    expect(s.runner.clicks).toBe(clicks - 2);
    return s;
  }

  const trashed = (s: GameState) =>
    defIds(s, s.runner.discardPile).filter((d) => d !== "hostage");

  /** Install Kati Jones for her cost of 2, as Hostage allows. */
  function installsKati(s: GameState): void {
    const credits = s.runner.credits;
    s = pick(s, "install");
    expect(s.runner.credits).toBe(credits - 2);
    expect(defIds(s, engineIdView(s, "runner").self.installed)).toContain(
      "kati-jones",
    );
  }

  it.skip("Personality Profiles: Hostage's search trashes a card from the grip, never the connection it found (ruling 2; filed, area 13, CR 8.7.5: Hostage's search does not trigger Personality Profiles)", () => {
    for (const roll of RANDOM) {
      const s = hostage(true, 2, roll);
      expect(trashed(s)).toEqual(["sure-gamble"]);
      expect(s.runner.hand).toHaveLength(2);
      expect(anyOrder(defIds(s, s.runner.hand))).toEqual(
        anyOrder(["kati-jones", "sure-gamble"]),
      );
      installsKati(s);
    }
  });

  it("Personality Profiles: with Hostage the only card in the grip nothing is trashed, and the connection is still added and installed (ruling 2)", () => {
    for (const roll of RANDOM) {
      const s = hostage(true, 0, roll);
      expect(trashed(s)).toEqual([]);
      expect(defIds(s, s.runner.hand)).toEqual(["kati-jones"]);
      installsKati(s);
    }
  });

  it("control: without Personality Profiles scored, Hostage trashes no card from the grip (CR 8.7.5)", () => {
    const s = hostage(false, 2, 0);
    expect(trashed(s)).toEqual([]);
    expect(anyOrder(defIds(s, s.runner.hand))).toEqual(
      anyOrder(["kati-jones", "sure-gamble", "sure-gamble"]),
    );
    installsKati(s);
  });
});

// ---------------------------------------------------------------------------
// Proprionegation
// ---------------------------------------------------------------------------

describe("Proprionegation moves the Runner to Archives in the middle of a run (CR 6.2.8b, 6.9.4c)", () => {
  const PROP = "proprionegation-1";
  const moveToArchives = ability(PROP, "proprionegation-archives");

  /**
   * Proprionegation used in the encounter with the Wall of Static or Enigma
   * protecting R&D. `archivesIce` is installed there first, and rezzed
   * in an earlier run when `rezzed`.
   */
  function moved(archivesIce: boolean, rezzed = false): GameState {
    let s = game({
      hq: [
        "proprionegation",
        "enigma",
        "wall-of-static",
        "beanstalk-royalties",
      ],
    });
    if (archivesIce) s = corpInstall(s, "enigma-1", { ice: "archives" });
    // A card in Archives for a breach there to access.
    s = play(s, "beanstalk-royalties-1");
    s = corpInstall(s, "wall-of-static-1", { ice: "rd" });
    s = toRunnerAction(installAndScore(s, PROP));
    expect(agendaCounters(s, PROP)).toBe(1);
    if (rezzed) {
      s = goOn(encounter(run(s, "archives"), "enigma-1"));
      expect(s.run).toBeFalsy();
      s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
      expect(isRezzed(s, "enigma-1")).toBe(true);
    }
    s = encounter(run(s, "rd"), "wall-of-static-1");
    s = goOn(s, (x) => listed(x, moveToArchives));
    expect(inEncounter("wall-of-static-1")(s)).toBe(true);
    s = use(s, moveToArchives);
    expect(agendaCounters(s, PROP)).toBe(0);
    return s;
  }

  it("Proprionegation: with no ice on Archives the Runner has no position and may jack out before approaching it (ruling 1)", () => {
    let s = moved(false);
    expect(s.run?.attackedServerId).toBe("archives");
    expect(s.run?.position).toBeNull();
    s = goOn(s, offersJackOut);
    expect(offersJackOut(s)).toBe(true);
    expect(s.run?.attackedServerId).toBe("archives");
    expect(s.run?.phase).toBe("movement");

    const accesses: Match = (a) => a.type === "access_card";
    const breaches = (x: GameState) => listed(x, accesses);
    const out = goOn(
      use(s, (a) => a.type === "jack_out"),
      breaches,
    );
    expect(breaches(out)).toBe(false);
    expect(out.run).toBeFalsy();

    // Control: going on, the run on Archives succeeds and breaches it.
    s = goOn(s, breaches);
    expect(s.run?.phase).toBe("success");
    expect(s.run?.attackedServerId).toBe("archives");
    expect(legalActions(s).filter(accesses)).toEqual([
      { type: "access_card", cardId: "beanstalk-royalties-1" },
    ]);
  });

  /** Go on to `stop`, checking the Runner is not offered to jack out before it. */
  function withoutJackOut(
    s: GameState,
    stop: (s: GameState) => boolean,
    rezIce: readonly string[] = [],
  ): GameState {
    s = goOn(s, (x) => stop(x) || offersJackOut(x), rezIce);
    expect(offersJackOut(s)).toBe(false);
    expect(stop(s)).toBe(true);
    return s;
  }

  const approachesEnigma = (s: GameState) =>
    s.run?.phase === "approach_ice" &&
    s.run.attackedServerId === "archives" &&
    s.run.position === 0;

  it("Proprionegation: with ice on Archives the Runner approaches and encounters it before any chance to jack out (ruling 2)", () => {
    let s = withoutJackOut(moved(true, true), approachesEnigma);
    s = withoutJackOut(s, inEncounter("enigma-1"));
    expect(s.run?.attackedServerId).toBe("archives");

    // Unrezzed, Enigma is approached the same way and may be rezzed then.
    s = withoutJackOut(moved(true), approachesEnigma);
    s = withoutJackOut(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "enigma-1"),
    );
    const rezzed = withoutJackOut(s, inEncounter("enigma-1"), ["enigma-1"]);
    expect(isRezzed(rezzed, "enigma-1")).toBe(true);

    // Control: left unrezzed it is passed, and then the Runner may jack out.
    const passed = goOn(
      s,
      (x) => offersJackOut(x) || inEncounter("enigma-1")(x),
    );
    expect(offersJackOut(passed)).toBe(true);
    expect(isRezzed(passed, "enigma-1")).toBe(false);
    expect(passed.run?.phase).toBe("movement");
  });

  it("Proprionegation: the first chance to jack out comes after the rezzed ice on Archives is passed (ruling 2)", () => {
    let s = game({
      hq: ["proprionegation", "enigma", "wall-of-static"],
      grip: ["gordian-blade"],
    });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = corpInstall(s, "wall-of-static-1", { ice: "rd" });
    s = toRunnerAction(installAndScore(s, PROP));
    s.runner.credits = 20; // pool for the install and breaks
    s = runnerInstall(s, "gordian-blade-1");
    s = encounter(run(s, "rd"), "wall-of-static-1");
    s = use(
      goOn(s, (x) => listed(x, moveToArchives)),
      moveToArchives,
    );
    s = withoutJackOut(s, inEncounter("enigma-1"), ["enigma-1"]);
    s = goOn(breakAll(s), offersJackOut);
    expect(offersJackOut(s)).toBe(true);
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.attackedServerId).toBe("archives");
  });
});

// ---------------------------------------------------------------------------
// Sacrifice Zone Expansion
// ---------------------------------------------------------------------------

describe("advancement counters leave an agenda as it is scored (CR 1.17.5)", () => {
  const SZE = "sacrifice-zone-expansion-1";
  const remove = "remove-adv";

  const installed = (): GameState =>
    corpInstall(
      game({
        hq: ["sacrifice-zone-expansion"],
        grip: copies(3, "sure-gamble"),
      }),
      SZE,
      "new",
    );

  it("Sacrifice Zone Expansion: once scored it has no advancement counters, so a successful run costs the Runner no cards (ruling 1)", () => {
    let s = advanceTo(installed(), SZE, 4);
    s = score(s, SZE);
    expect(scoreArea(s, "corp")).toEqual([SZE]);
    expect(advancements(s, SZE)).toBe(0);
    s = toRunnerAction(s);
    const grip = s.runner.hand.length;
    s = goOn(run(s, "rd"), (x) => x.run?.phase === "success");
    expect(s.run?.phase).toBe("success");
    s = goOn(s);
    expect(s.run).toBeFalsy();
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.hand).toHaveLength(grip);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("control: while it is installed, a successful run on another server lets the Corp remove 1 counter for 1 meat damage, once per turn (CR 1.17.5)", () => {
    let s = advanceTo(installed(), SZE, 2);
    s = toRunnerAction(s);
    const grip = s.runner.hand.length;
    s = goOn(run(s, "rd"));
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: SZE });
    s = goOn(pick(s, remove));
    expect(s.run).toBeFalsy();
    expect(advancements(s, SZE)).toBe(1);
    expect(s.runner.hand).toHaveLength(grip - 1);
    // The second successful run of the turn offers nothing.
    s = goOn(run(toRunnerAction(s), "rd"));
    expect(s.run).toBeFalsy();
    expect(s.pendingChoice).toBeFalsy();
    expect(advancements(s, SZE)).toBe(1);
    expect(s.runner.hand).toHaveLength(grip - 1);
  });
});

// ---------------------------------------------------------------------------
// Sisyphus Protocol
// ---------------------------------------------------------------------------

describe("Sisyphus Protocol: when it triggers, and the encounter it forces (CR 6.5.9a, 9.6.5c)", () => {
  const SISYPHUS = "sisyphus-protocol-1";
  const GORDIAN = "gordian-blade-1";

  /**
   * The Runner's next action, `n` copies of Sisyphus Protocol scored, `ice`
   * installed on the servers named (outermost last), and `grip` installed
   * except for events.
   */
  function sisyphus(
    ice: readonly (readonly [string, ServerId])[],
    grip: readonly string[],
    n = 1,
  ): GameState {
    let s = game({
      hq: [
        ...copies(n, "sisyphus-protocol"),
        ...ice.map(([id]) => id.replace(/-\d+$/, "")),
      ],
      grip: [...grip],
    });
    s.corp.credits = 60; // pool for the installs and advances
    for (const [id, server] of ice) s = corpInstall(s, id, { ice: server });
    for (let i = 1; i <= n; i++) {
      s = installAndScore(s, `sisyphus-protocol-${i}`);
    }
    s = toRunnerAction(s);
    s.corp.credits = 40; // pools for the rezzes, installs, breaks and payments
    s.runner.credits = 40;
    return s;
  }

  const askedBySisyphus = (s: GameState, id = SISYPHUS) =>
    s.pendingChoice?.chooser === "corp" && s.pendingChoice.sourceId === id;

  /** The Corp is asked to pay 1 credit or trash a card, and has both to give. */
  function expectSisyphus(s: GameState): void {
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: SISYPHUS });
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["pay", "trash-hq", "decline"]),
    );
  }

  /** The Corp pays 1 credit. */
  function pays(s: GameState): GameState {
    const credits = s.corp.credits;
    s = pick(s, "pay");
    expect(s.corp.credits).toBe(credits - 1);
    return s;
  }

  /**
   * Finish the run, the Corp declining and the Runner breaking nothing.
   * Returns the ice encountered on the way, and whether Sisyphus was offered.
   */
  function finish(s: GameState) {
    const encountered: string[] = [];
    let offered = false;
    for (let i = 0; i < 20 && s.run; i++) {
      s = goOn(s, (x) => {
        const iceId = x.run?.encounter?.iceId;
        if (iceId && encountered.at(-1) !== iceId) encountered.push(iceId);
        return false;
      });
      if (s.pendingChoice) {
        offered ||= askedBySisyphus(s);
        s = pick(s, "decline");
      }
    }
    expect(s.run).toBeFalsy();
    return { state: s, encountered, offered };
  }

  describe("Knowledge Seeker (CR 6.9.3e, 6.9.4a)", () => {
    const SEEKER = "knowledge-seeker-1";

    /** Encounter Knowledge Seeker and break only its last subroutine. */
    function throughSeeker(s: GameState): GameState {
      s = encounter(run(s, "rd"), SEEKER);
      for (let i = 0; i < 3; i++) s = use(s, ability(GORDIAN, "gordian-pump"));
      s = use(
        s,
        (a) =>
          a.type === "break_subroutine" &&
          a.breakerId === GORDIAN &&
          a.subIndex === 2,
      );
      s = goOn(s);
      // The second subroutine: the Corp keeps the order of its top 4 cards.
      while (optionIds(s)[0]?.startsWith("rd-arrange:")) {
        s = goOn(pick(s, "rd-arrange:"));
      }
      return s;
    }

    /** The Corp orders its own abilities, if asked, Sisyphus Protocol first. */
    function toSisyphus(s: GameState): GameState {
      const first = s.pendingChoice?.options.find(
        (o) => o.id.startsWith("trigger:") && o.label.includes("Sisyphus"),
      );
      return first ? pick(s, first.id) : s;
    }

    const setUp = () =>
      runnerInstall(sisyphus([[SEEKER, "rd"]], ["gordian-blade"]), GORDIAN);

    /** Finish the run with the Corp declining Sisyphus Protocol. */
    function declines(s: GameState): GameState {
      for (let i = 0; i < 5 && s.run; i++) {
        s = goOn(s);
        if (s.pendingChoice) s = pick(toSisyphus(s), "decline");
      }
      expect(s.run).toBeFalsy();
      return s;
    }

    it.skip("Sisyphus Protocol: Knowledge Seeker derezzed by its third virus counter as the encounter ends is passed unrezzed, so the Corp is offered nothing (ruling 1; filed, area 11, CR 6.9.3e: Sisyphus Protocol is offered beside the derez)", () => {
      let s = declines(throughSeeker(setUp()));
      s = declines(throughSeeker(toRunnerAction(s)));
      expect(virus(s, SEEKER)).toBe(2);
      // A new turn, so this is the first pass of a code gate this turn.
      s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
      s = throughSeeker(s);
      expect(s.pendingChoice).toBeFalsy();
      expect(s.run).toBeFalsy();
      expect(isRezzed(s, SEEKER)).toBe(false);
      expect(virus(s, SEEKER)).toBe(0);
    });

    it("control: after its first virus counter Knowledge Seeker stays rezzed, and the Corp may pay to have it encountered again (CR 6.9.4a)", () => {
      let s = toSisyphus(throughSeeker(setUp()));
      expect(virus(s, SEEKER)).toBe(1);
      expect(isRezzed(s, SEEKER)).toBe(true);
      expectSisyphus(s);
      s = encounter(pays(s), SEEKER);
      expect(isRezzed(s, SEEKER)).toBe(true);
    });
  });

  /** Enigma on R&D hosting the trojan `trojan`, met by Gordian Blade. */
  function hosting(trojan: string): GameState {
    let s = sisyphus([["enigma-1", "rd"]], ["gordian-blade", trojan]);
    s = runnerInstall(s, GORDIAN);
    return act(s, {
      type: "basic_install",
      cardId: `${trojan}-1`,
      destination: { kind: "host_ice", iceId: "enigma-1" },
    });
  }

  /** Pass Enigma hosting Kyuban, fully broken, and gain 2 credits for it. */
  function passesKyuban(s: GameState): GameState {
    s = breakAll(encounter(run(s, "rd"), "enigma-1"));
    const credits = s.runner.credits;
    s = goOn(s, offersJackOut);
    expect(s.run?.phase).toBe("movement");
    expect(s.runner.credits).toBe(credits + 2);
    return s;
  }

  it.skip("Sisyphus Protocol: Kyuban pays 2 credits once for a pass, and nothing after the forced encounter (ruling 2; filed, area 11, CR 6.5.9a: the forced encounter ends in a second pass, and Kyuban pays again)", () => {
    let s = passesKyuban(hosting("kyuban"));
    expectSisyphus(s);
    s = breakAll(encounter(pays(s), "enigma-1"));
    const credits = s.runner.credits;
    // Back in the Movement Phase of the same run, then on to R&D.
    s = goOn(s, offersJackOut);
    expect(s.run?.phase).toBe("movement");
    expect(s.runner.credits).toBe(credits);
    s = goOn(s);
    expect(s.run).toBeFalsy();
    expect(s.runner.credits).toBe(credits);
  });

  it("control: Kyuban pays 2 credits for each pass of its ice in a new run (CR 6.9.4a)", () => {
    let s = passesKyuban(hosting("kyuban"));
    expectSisyphus(s);
    s = goOn(pick(s, "decline"));
    expect(s.run).toBeFalsy();
    s = passesKyuban(toRunnerAction(s));
    expect(s.pendingChoice).toBeFalsy(); // not the first pass this turn
  });

  it("Sisyphus Protocol: Physarum Entangler may bypass Enigma in the forced encounter, which ends at once with the run going on (ruling 3)", () => {
    let s = hosting("physarum-entangler");
    s = goOn(breakAll(encounter(run(s, "rd"), "enigma-1")));
    expectSisyphus(s);
    const again = encounter(pays(s), "enigma-1");
    const { credits, clicks } = again.runner;

    s = use(again, ability("physarum-entangler-1", "physarum-bypass"));
    expect(s.runner.credits).toBe(credits - 2);
    s = goOn(s, offersJackOut);
    expect(offersJackOut(s)).toBe(true);
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.runner.clicks).toBe(clicks);
    s = goOn(s, (x) => x.run?.phase === "success");
    expect(s.run?.phase).toBe("success");

    // Control: not paying, both subroutines resolve and the run ends.
    const stopped = goOn(again, (x) => x.run?.phase === "success");
    expect(stopped.run).toBeFalsy();
    expect(stopped.runner.credits).toBe(credits);
    expect(stopped.runner.clicks).toBe(clicks - 1);
  });

  const TWO_ENIGMAS = [
    ["enigma-1", "rd"],
    ["enigma-2", "rd"],
  ] as const;

  describe("Hippo trashes the outermost ice before it is passed (CR 8.5.10)", () => {
    /** Both copies of Enigma, the outermost (enigma-2) fully broken. */
    function outerBroken(): GameState {
      let s = sisyphus(TWO_ENIGMAS, ["gordian-blade", "hippo"]);
      s = runnerInstall(runnerInstall(s, GORDIAN), "hippo-1");
      s = breakAll(encounter(run(s, "rd"), "enigma-2"));
      if (!s.pendingChoice) s = goOn(s);
      expect(s.pendingChoice?.chooser).toBe("runner");
      return s;
    }

    it.skip("Sisyphus Protocol: ice trashed with Hippo is never passed, so passing the next Enigma is what triggers it (ruling 4; filed, area 11, CR 8.5.10: Hippo goes to the heap and the ice stays installed)", () => {
      let s = pick(outerBroken(), "hippo:hippo-1");
      expect(iceOf(s, "rd")).toEqual(["enigma-1"]);
      expect(defIds(s, s.corp.discardPile)).toContain("enigma");
      expect(s.runner.discardPile).toEqual([]);
      s = encounter(s, "enigma-1");
      s = goOn(breakAll(s));
      expectSisyphus(s);
      s = encounter(pays(s), "enigma-1");
      expect(s.run?.attackedServerId).toBe("rd");
    });

    it("control: without Hippo, passing the outermost Enigma triggers Sisyphus Protocol and passing the inner one does not (CR 9.6.5c)", () => {
      let s = goOn(pick(outerBroken(), "decline"));
      expectSisyphus(s);
      expect(iceOf(s, "rd")).toHaveLength(2);
      s = encounter(pays(s), "enigma-2");
      s = breakAll(encounter(breakAll(s), "enigma-1"));
      const end = finish(s);
      expect(end.offered).toBe(false);
      expect(end.state.runner.discardPile).toEqual([]);
    });
  });

  describe("Capybara derezzes the bypassed ice (CR 6.5.8a, 6.1.3d)", () => {
    /** Inside Job has bypassed the outermost Enigma; Capybara asks the Runner. */
    function bypassed(): GameState {
      let s = sisyphus(TWO_ENIGMAS, [
        "gordian-blade",
        "capybara",
        "inside-job",
      ]);
      s = runnerInstall(runnerInstall(s, GORDIAN), "capybara-1");
      s = act(s, {
        type: "play_event",
        cardId: "inside-job-1",
        serverId: "rd",
      });
      s = goOn(s, undefined, ["enigma-2"]);
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: "capybara-1" });
      return s;
    }

    it.skip("Sisyphus Protocol: it still resolves for a bypassed Enigma that Capybara derezzed, but paying forces no encounter, and it is used up for the turn (ruling 5; filed, area 11, CR 6.5.8a: Sisyphus Protocol is not offered for the derezzed ice, and is offered for the next one)", () => {
      let s = pick(bypassed(), "rfg-derez");
      expect(isRezzed(s, "enigma-2")).toBe(false);
      s = goOn(s, inEncounter("enigma-1"), ["enigma-1"]);
      expectSisyphus(s);
      s = goOn(pays(s), (x) => !!x.run?.encounter, ["enigma-1"]);
      expect(s.run?.encounter?.iceId).toBe("enigma-1");
      s = breakAll(encounter(s, "enigma-1"));
      const end = finish(s);
      expect(end.offered).toBe(false);
      expect(end.encountered).toEqual(["enigma-1"]);
    });

    it.skip("control: with Capybara declined, the bypassed Enigma is still rezzed and is encountered again when the Corp pays (filed, area 11, CR 6.5.9a: Inside Job bypasses the forced encounter as well)", () => {
      let s = goOn(pick(bypassed(), "decline"));
      expectSisyphus(s);
      s = encounter(pays(s), "enigma-2");
      expect(isRezzed(s, "enigma-2")).toBe(true);
      expect(iceOf(s, "rd")).toEqual(["enigma-2", "enigma-1"]);
    });
  });

  describe("the passed ice is swapped to another server (CR 9.2.8b, 1.12.4, 6.2.7e)", () => {
    /** Enigma, just passed, has been swapped with HQ's Wall of Static. */
    function swapped(): GameState {
      let s = sisyphus(
        [
          ["enigma-1", "rd"],
          ["wall-of-static-1", "hq"],
        ],
        ["inversificator"],
      );
      // A first run on HQ, where the Corp rezzes Wall of Static.
      s = goOn(encounter(run(s, "hq"), "wall-of-static-1"));
      s = runnerInstall(toRunnerAction(s), "inversificator-1");
      s = encounter(run(s, "rd"), "enigma-1");
      s = goOn(breakAll(s, "inversificator-1"));
      expect(asked(s)).toEqual({
        chooser: "runner",
        sourceId: "inversificator-1",
      });
      s = goOn(pick(s, "wall-of-static"));
      expect(iceOf(s, "hq")).toEqual(["enigma-1"]);
      expect(iceOf(s, "rd")).toEqual(["wall-of-static-1"]);
      expectSisyphus(s);
      return s;
    }

    it.skip("Sisyphus Protocol: after Inversificator swaps the passed Enigma to HQ, the Runner encounters Enigma again, not the ice that took its place (ruling 6; filed, area 11, CR 6.5.9a: the Corp pays and no second encounter happens)", () => {
      let s = goOn(pays(swapped()), (x) => !!x.run?.encounter);
      expect(s.run?.encounter?.iceId).toBe("enigma-1");
      expect(s.run?.attackedServerId).toBe("rd");
      s = breakAll(encounter(s, "enigma-1"), "inversificator-1");
      s = goOn(s, offersJackOut);
      expect(s.run?.phase).toBe("movement");
      expect(s.run?.attackedServerId).toBe("rd");
      const end = finish(s);
      expect(end.encountered).toEqual([]);
    });

    it("control: when the Corp does not pay, the swapped Enigma is not encountered again (CR 6.5.9a)", () => {
      const end = finish(pick(swapped(), "decline"));
      expect(end.encountered).toEqual([]);
      expect(end.offered).toBe(false);
      expect(iceOf(end.state, "hq")).toEqual(["enigma-1"]);
    });
  });

  describe("two scored copies (CR 9.6.2, 9.2.8c, 9.2.8d)", () => {
    /** Break Enigma fully each time and pay whenever a copy asks. */
    function encounters(n: number) {
      let s = sisyphus([["enigma-1", "rd"]], ["gordian-blade"], n);
      s = encounter(run(runnerInstall(s, GORDIAN), "rd"), "enigma-1");
      const credits = s.corp.credits;
      let count = 0;
      for (let i = 0; i < 10 && s.run; i++) {
        if (inEncounter("enigma-1")(s)) {
          count++;
          s = goOn(breakAll(s));
        } else if (optionIds(s).includes("pay")) {
          s = goOn(pays(s), inEncounter("enigma-1"));
        } else if (s.pendingChoice) {
          s = goOn(pick(s, "trigger:")); // the Corp orders its two copies
        } else {
          s = goOn(s, inEncounter("enigma-1"));
        }
      }
      expect(s.run).toBeFalsy();
      return { count, paid: credits - s.corp.credits };
    }

    it.skip("Sisyphus Protocol: two scored copies each force an encounter for the same pass, three encounters in all (ruling 7; filed, area 11, CR 9.6.2: after the first copy's encounter the second copy is never offered)", () => {
      expect(encounters(2)).toEqual({ count: 3, paid: 2 });
    });

    it("control: one scored copy makes two encounters (CR 6.5.9a)", () => {
      expect(encounters(1)).toEqual({ count: 2, paid: 1 });
    });
  });
});

// ---------------------------------------------------------------------------
// Slash and Burn Agriculture
// ---------------------------------------------------------------------------

describe("Slash and Burn Agriculture is used from HQ (CR 4.4.6b, 9.1.8b, 1.21.6)", () => {
  const SLASH = "slash-and-burn-agriculture-1";
  const expend = ability(SLASH, "sab-expend");
  const EXPEND: Action = {
    type: "use_paid_ability",
    cardId: SLASH,
    abilityId: "sab-expend",
  };

  /** The Corp's action, an unrezzed Ice Wall on HQ. */
  const withIceWall = (): GameState =>
    toCorpAction(
      corpInstall(
        game({ hq: ["slash-and-burn-agriculture", "ice-wall"] }),
        "ice-wall-1",
        { ice: "hq" },
      ),
    );

  const faceupInArchives = (s: GameState) =>
    engineIdView(s, "runner").opponent.discardPileFaceup;

  function usesIt(): GameState {
    let s = withIceWall();
    const { clicks, credits } = s.corp;
    s = pick(use(s, expend), "ice-wall-1");
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.corp.credits).toBe(credits - 1);
    return s;
  }

  it("Slash and Burn Agriculture: used from HQ, it is shown to the Runner and lies faceup in Archives (ruling 1)", () => {
    const s = usesIt();
    expect(shownToRunner(s)).toEqual(["slash-and-burn-agriculture"]);
    expect(faceupInArchives(s)).toEqual([SLASH]);
    expect(engineIdView(s, "corp").self.discardPile).toEqual([SLASH]);
    expect(advancements(s, "ice-wall-1")).toBe(2);
    expect(isRezzed(s, "ice-wall-1")).toBe(false);
  });

  it("control: discarded from HQ in the discard step, Slash and Burn Agriculture is facedown in Archives (CR 4.4.6b)", () => {
    let s = game({
      hq: ["slash-and-burn-agriculture", ...copies(5, "ice-wall")],
    });
    s = walk(s);
    expect(s.timingKey).toBe("corp.discard");
    s = walk(pick(s, SLASH), atAction("runner"));
    expect(engineIdView(s, "corp").self.discardPile).toEqual([SLASH]);
    expect(faceupInArchives(s)).toEqual([]);
    expect(shownToRunner(s)).toEqual([]);
  });

  const refused = (s: GameState) => {
    expect(atAction("corp")(s)).toBe(true);
    expect(s.corp.clicks).toBeGreaterThan(0);
    expect(s.corp.credits).toBeGreaterThan(0);
    expect(iceOf(s, "hq")).toEqual(["ice-wall-1"]);
    expect(listed(s, anyAbility(SLASH))).toBe(false);
    expect(applyAction(s, EXPEND).ok).toBe(false);
  };

  it("Slash and Burn Agriculture: its ability works from HQ, and not from a server or Archives (ruling 2)", () => {
    const inHq = withIceWall();
    expect(listed(inHq, expend)).toBe(true);
    const used = usesIt();
    expect(used.corp.hand).not.toContain(SLASH);
    expect(advancements(used, "ice-wall-1")).toBe(2);

    // In Archives, where using it put it.
    expect(used.corp.discardPile).toEqual([SLASH]);
    refused(toCorpAction(used));

    // Installed in a remote server.
    const installed = toCorpAction(corpInstall(inHq, SLASH, "new"));
    expect(installed.cards[SLASH]!.zone).toMatch(/^server:remote-\d+:root$/);
    refused(installed);
  });

  it.skip("Slash and Burn Agriculture: its ability cannot be used from the Corp's score area (ruling 2; filed, area 10, CR 9.1.8b: it is offered there, and using it trashes the scored agenda)", () => {
    const scored = toCorpAction(installAndScore(withIceWall(), SLASH));
    expect(scoreArea(scored, "corp")).toEqual([SLASH]);
    refused(scored);
  });
});

// ---------------------------------------------------------------------------
// Stegodon MK IV
// ---------------------------------------------------------------------------

describe("Stegodon MK IV weakens icebreakers for a run in which ice was derezzed (CR 9.4.1, 9.1.3a)", () => {
  const ENIGMA_STRENGTH = 2;

  /**
   * The Runner's next action: `n` copies scored, a rezzed Ice Wall on HQ and
   * Enigma on R&D.
   */
  function stegodon(n: number, grip: string[], stack: string[] = []) {
    let s = game({
      hq: [...copies(n, "stegodon-mk-iv"), "ice-wall", "enigma"],
      grip,
      stack,
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = goOn(encounter(run(toRunnerAction(s), "hq"), "ice-wall-1"));
    for (let i = 1; i <= n; i++) s = installAndScore(s, `stegodon-mk-iv-${i}`);
    s = toRunnerAction(s);
    expect(isRezzed(s, "ice-wall-1")).toBe(true);
    s.corp.credits = 40; // pools for the rezzes, installs and pumps
    s.runner.credits = 40;
    return s;
  }

  /** Run R&D, the Corp derezzing Ice Wall with 1 copy or declining them all. */
  function runRd(s: GameState, derez: boolean): GameState {
    s = run(s, "rd");
    if (derez) {
      expect(s.pendingChoice?.chooser).toBe("corp");
      const credits = s.corp.credits;
      s = pick(s, "derez:ice-wall-1");
      expect(s.corp.credits).toBe(credits + 1);
      expect(isRezzed(s, "ice-wall-1")).toBe(false);
    }
    while (s.pendingChoice) s = pick(s, "decline");
    return encounter(s, "enigma-1");
  }

  it("Stegodon MK IV: with two scored copies one derez gives each icebreaker -4 strength for that run (ruling 1)", () => {
    const after = (n: number) => {
      const s = runnerInstall(
        stegodon(n, ["gordian-blade"]),
        "gordian-blade-1",
      );
      return runRd(s, true);
    };
    let s = after(2);
    expect(ENIGMA_STRENGTH - pumpsNeeded(s)).toBe(-2);
    // The run over, Gordian Blade is back to 2: it matches Enigma unpumped.
    s = toRunnerAction(goOn(s));
    expect(pumpsNeeded(runRd(s, false))).toBe(0);
    // Control: with one copy, -2.
    expect(ENIGMA_STRENGTH - pumpsNeeded(after(1))).toBe(0);
  });

  it("Stegodon MK IV: ice derezzed by something else, Cell Portal by its own subroutine, weakens icebreakers too (ruling 2)", () => {
    const CELL_PORTAL_STRENGTH = 7;
    let s = game({
      hq: ["stegodon-mk-iv", "cell-portal"],
      grip: ["gordian-blade"],
    });
    s = corpInstall(s, "cell-portal-1", { ice: "rd" });
    s = toRunnerAction(installAndScore(s, "stegodon-mk-iv-1"));
    s.corp.credits = 40; // pools for the two rezzes, the install and the pumps
    s.runner.credits = 40;
    s = runnerInstall(s, "gordian-blade-1");
    s = encounter(run(s, "rd"), "cell-portal-1");
    // Control: before the subroutine resolves, the printed strength of 2.
    expect(CELL_PORTAL_STRENGTH - pumpsNeeded(s)).toBe(2);

    s = goOn(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pick(s, "continue");
    expect(isRezzed(s, "cell-portal-1")).toBe(false);
    // Outermost again, the Runner meets Cell Portal once the Corp rezzes it.
    s = encounter(s, "cell-portal-1");
    expect(CELL_PORTAL_STRENGTH - pumpsNeeded(s)).toBe(0);
  });

  it("Stegodon MK IV: an icebreaker installed after the derez has -2 strength at once, until the run ends (ruling 3)", () => {
    const SMC = "self-modifying-code-1";
    const installedMidRun = (derez: boolean): GameState => {
      let s = stegodon(1, ["self-modifying-code"], ["gordian-blade"]);
      s = runRd(runnerInstall(s, SMC), derez);
      s = pick(use(s, ability(SMC, "smc-search")), "gordian-blade-1");
      expect(engineIdView(s, "runner").self.installed).toContain(
        "gordian-blade-1",
      );
      expect(inEncounter("enigma-1")(s)).toBe(true);
      return s;
    };
    let s = installedMidRun(true);
    expect(ENIGMA_STRENGTH - pumpsNeeded(s)).toBe(0);
    s = toRunnerAction(goOn(s));
    expect(pumpsNeeded(runRd(s, false))).toBe(0);
    // Control: with no ice derezzed, it can break Enigma as installed.
    expect(pumpsNeeded(installedMidRun(false))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Stoke the Embers
// ---------------------------------------------------------------------------

describe("a card installed as it is drawn is not installed from HQ (CR 8.4.2, 8.4.2a, 8.4.3a, 4.8.3)", () => {
  const STOKE = "stoke-the-embers-1";

  it("Stoke the Embers: installed with Political Dealings as it is drawn, it is installed from R&D and its ability triggers (ruling 1)", () => {
    let s = game({
      hq: ["political-dealings", "ice-wall"],
      rd: ["stoke-the-embers"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "political-dealings-1", "new");
    s = rez(s, "political-dealings-1");
    s = walk(s); // to the choice at the Corp's next mandatory draw
    expect(asked(s)).toEqual({
      chooser: "corp",
      sourceId: "political-dealings-1",
    });
    const hq = () => getPublicView(s, "corp").self.handCount;
    expect(hq()).toBe(0);
    const credits = s.corp.credits;
    s = pick(s, "pd:install");
    expect(hq()).toBe(0);
    s = pick(s, "new_remote");
    expect(shownToRunner(s)).toContain("stoke-the-embers");
    expect(s.cards[STOKE]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(hq()).toBe(0);

    expect(asked(s)).toEqual({ chooser: "corp", sourceId: STOKE });
    s = pick(s, "reveal");
    expect(s.corp.credits).toBe(credits + 2);
    expect(optionIds(s).some((id) => id.includes(STOKE))).toBe(true);
    s = pick(s, "ice-wall-1");
    expect(advancements(s, "ice-wall-1")).toBe(1);
    expect(advancements(s, STOKE)).toBe(0);
    s = walk(s, atAction("corp"));
    expect(hq()).toBe(0);
  });

  it("control: installed from HQ with the basic action, Stoke the Embers offers nothing (CR 8.4.2)", () => {
    let s = game({ hq: ["stoke-the-embers", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    const credits = s.corp.credits;
    s = corpInstall(s, STOKE, "new");
    expect(s.pendingChoice).toBeFalsy();
    s = toCorpAction(s);
    expect(s.cards[STOKE]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.corp.credits).toBe(credits);
    expect(advancements(s, "ice-wall-1")).toBe(0);
    expect(advancements(s, STOKE)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// The Basalt Spire
// ---------------------------------------------------------------------------

describe("a cost is paid before the card is chosen (CR 9.5.7b, 9.5.7c)", () => {
  const SPIRE = "the-basalt-spire-1";

  /** Use The Basalt Spire with Hedge Fund on top of R&D. */
  function usesSpire(royalties: boolean) {
    let s = game({
      hq: ["the-basalt-spire", ...(royalties ? ["beanstalk-royalties"] : [])],
    });
    s = installAndScore(s, SPIRE);
    expect(agendaCounters(s, SPIRE)).toBe(2);
    if (royalties) s = play(toCorpAction(s), "beanstalk-royalties-1");
    expect(defIds(s, s.corp.discardPile)).toEqual(
      royalties ? ["beanstalk-royalties"] : [],
    );
    expect(s.cards[s.corp.deck[0]!]!.defId).toBe("hedge-fund");
    const before = s;
    const after = use(s, ability(SPIRE, "basalt-archives"));
    expect(agendaCounters(after, SPIRE)).toBe(1);
    expect(after.corp.deck).toHaveLength(before.corp.deck.length - 1);
    return { before, after };
  }

  it("The Basalt Spire: the card trashed from R&D to pay for the ability may be the card added to HQ (ruling 1)", () => {
    const { before, after } = usesSpire(false);
    let s = after;
    // Hedge Fund is the only card in Archives, so the Corp need not be asked.
    if (s.pendingChoice) s = pick(s, "hedge-fund");
    expect(s.corp.hand).toHaveLength(before.corp.hand.length + 1);
    expect(defIds(s, s.corp.hand).at(-1)).toBe("hedge-fund");
    expect(s.corp.discardPile).toEqual([]);
    expect(agendaCounters(s, SPIRE)).toBe(1);

    // Control: with another card in Archives, the Corp may take that one.
    s = usesSpire(true).after;
    expect(optionIds(s).some((id) => id.includes("hedge-fund"))).toBe(true);
    s = pick(s, "beanstalk-royalties");
    expect(defIds(s, s.corp.hand)).toContain("beanstalk-royalties");
    expect(defIds(s, s.corp.discardPile)).toEqual(["hedge-fund"]);
  });
});
