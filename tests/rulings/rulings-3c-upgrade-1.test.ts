/**
 * Official rulings on upgrades, TL-rulings-3c batch upgrade-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the expected values come
 * from the CR (v26.03) and the printed text, not from the engine. A pool
 * (credits, bad publicity) is set directly only where how it got there is not
 * what the test is about, and a comment says so.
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
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { setZone } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import { optionIds, pick } from "./rulings-helpers.js";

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

type Match = (a: Action) => boolean;

const listed = (s: GameState, match: Match): boolean =>
  legalActions(s).some(match);

/** Take the first listed action that matches. */
function use(s: GameState, match: Match): GameState {
  const a = legalActions(s).find(match);
  if (!a) {
    const types = legalActions(s).map((x) => x.type);
    throw new Error(`not listed at ${s.timingKey}: ${types.join(", ")}`);
  }
  return step(s, a);
}

/**
 * A new game at the Corp's first action. HQ holds exactly `cards.hq`, in that
 * order, and `cards.rd` is what the Corp draws from its second turn on. The
 * Corp's 20 credits are for costs.
 */
function game(cards: Deal & { hq: readonly string[] }): GameState {
  const filler = Array<string>(12).fill("hedge-fund");
  const s = newGame({
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...filler],
    stack: [...(cards.stack ?? []), ...Array<string>(12).fill("sure-gamble")],
  });
  const count: Record<string, number> = {};
  setZone(
    s,
    "corp:hq",
    cards.hq.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`),
  );
  s.corp.credits = 20;
  return s;
}

/** 4 or 5 cards to keep in HQ, so a card dealt after them is discarded facedown to Archives as the turn ends. */
const keep = (n: number) => Array<string>(n).fill("hedge-fund");

/** A choice other than the one-option question that begins a breach. */
const asks = (s: GameState) =>
  !!s.pendingChoice && optionIds(s).join() !== "breach";

/** Walk the run until a choice, `stop`, or its end; the Corp rezzes `rezIds`. */
const goOn = (
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
  rezIds: readonly string[] = [],
) => walk(s, (x) => !x.run || !!x.done || asks(x) || stop(x), { rez: rezIds });

const run = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

const canAccess = (s: GameState) => listed(s, (a) => a.type === "access_card");

const access = (s: GameState, cardId: string) =>
  step(goOn(s, canAccess), { type: "access_card", cardId });

const trashAccessed = (s: GameState, cardId: string) =>
  step(s, { type: "trash_accessed", cardId });

const zone = (s: GameState, id: string) => s.cards[id]!.zone;

const encountering = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

const abilityOf =
  (cardId: string): Match =>
  (a) =>
    a.type === "use_paid_ability" && a.cardId === cardId;

/** Every ice in play, as `server: ice, ...` from innermost to outermost. */
const iceInPlay = (s: GameState) =>
  Object.fromEntries(
    Object.entries(s.servers)
      .filter(([, x]) => x!.ice.length > 0)
      .map(([id, x]) => [id, [...x!.ice]]),
  );

// ---------------------------------------------------------------------------
// Mitra Aman
// ---------------------------------------------------------------------------

describe("Mitra Aman (CR 8.2.1, 8.8.4, 8.8.4b)", () => {
  const MITRA = "mitra-aman-1";
  const ENIGMA = "enigma-1";

  /**
   * Forked's run on a remote with Mitra Aman and one sentry: the Corp declines
   * Mitra Aman, and Mimic breaks both subroutines of the rezzed sentry.
   */
  function forked(sentry: "architect" | "drafter") {
    let s = game({
      hq: ["mitra-aman", sentry, ...keep(5), "enigma"],
      grip: ["forked", "mimic", "diesel"],
    });
    s = rez(corpInstall(s, MITRA, "new"), MITRA);
    const remote = serverOf(s, MITRA);
    s = endTurn(corpInstall(s, `${sentry}-1`, { ice: remote }));
    expect(s.corp.discardPile).toEqual([ENIGMA]);
    s.runner.credits = 20; // pool for Mimic, Forked and the breaks
    s = runnerInstall(s, "mimic-1");
    s = act(s, {
      type: "play_event",
      cardId: "forked-1",
      serverId: remote,
    });
    s = pick(goOn(s), "decline");
    s = goOn(s, encountering(`${sentry}-1`), [`${sentry}-1`]);
    for (let i = 0; i < 2; i++)
      s = use(s, (a) => a.type === "break_subroutine");
    s = goOn(s, canAccess);
    expect(canAccess(s)).toBe(true);
    return { s: goOn(s), remote };
  }

  it("Mitra Aman: the approached Architect is swapped with Enigma from Archives, although no player can trash it; it arrives faceup and Mitra Aman is the only card trashed (ruling 1)", () => {
    const { s: before, remote } = forked("architect");
    let s = goOn(run(before, remote));
    s = pick(s, "activate");
    s = pick(s, `mitra-swap:${ENIGMA}`);
    expect(s.corp.credits).toBe(before.corp.credits + 3);
    expect(s.corp.discardPile).toHaveLength(2);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder([MITRA, "architect-1"]),
    );
    expect(s.cards["architect-1"]!.faceup).toBe(true);
    expect(s.servers[remote]!.ice).toEqual([ENIGMA]);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
  });

  it("Mitra Aman: control, Forked trashes a fully broken Drafter but not Architect, which cannot be trashed (ruling 1; CR 1.2.2)", () => {
    expect(zone(forked("drafter").s, "drafter-1")).toBe("corp:archives");
    const { s, remote } = forked("architect");
    expect(s.servers[remote]!.ice).toEqual(["architect-1"]);
    expect(s.cards["architect-1"]!.rezzed).toBe(true);
  });

  /** The Runner approaches the outermost ice of Mitra Aman's remote; HQ holds `hq`. */
  function approach(ice: readonly string[], hq: readonly string[]) {
    let s = game({ hq: ["mitra-aman", ...ice, ...hq] });
    s = rez(corpInstall(s, MITRA, "new"), MITRA);
    const remote = serverOf(s, MITRA);
    for (const id of ice) s = corpInstall(s, `${id}-1`, { ice: remote });
    s = endTurn(s);
    s = goOn(run(s, remote));
    expect(s.pendingChoice?.sourceId).toBe(MITRA);
    expect(s.pendingChoice?.chooser).toBe("corp");
    return { s, remote };
  }

  it("Mitra Aman: the swap costs nothing and never offers to trash other ice: Palisade goes to HQ, Enigma takes its outer position unrezzed, and Ice Wall stays (ruling 2; CR 8.8.4b)", () => {
    const { s: before, remote } = approach(
      ["ice-wall", "palisade"],
      ["enigma"],
    );
    let s = pick(before, "activate");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["decline", `mitra-swap:${ENIGMA}`]),
    );
    s = pick(s, `mitra-swap:${ENIGMA}`);
    expect(asks(s)).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits + 3);
    expect(s.corp.hand).toEqual(["palisade-1"]);
    // Outermost first.
    expect(s.servers[remote]!.ice).toEqual([ENIGMA, "ice-wall-1"]);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
    expect(s.corp.discardPile).toEqual([MITRA]);
  });

  it("Mitra Aman: control, the basic action to install Enigma there offers to trash ice first and charges 2 for the 2 ice that stay (ruling 2; CR 8.5.6, 8.5.11)", () => {
    let s = game({
      hq: ["mitra-aman", "ice-wall", "palisade", "enigma"],
      rd: ["hedge-fund"],
    });
    s = corpInstall(s, MITRA, "new");
    const remote = serverOf(s, MITRA);
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = endTurn(corpInstall(s, "palisade-1", { ice: remote }));
    s = endTurn(s);
    const trash = legalActions(s).find(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === ENIGMA &&
        a.destination.kind === "protect" &&
        a.destination.serverId === remote &&
        a.trashFirst === true,
    );
    expect(trash).toBeDefined();
    const offered = optionIds(step(s, trash!)).join();
    expect(offered).toContain("ice-wall-1");
    expect(offered).toContain("palisade-1");
    const credits = s.corp.credits;
    s = corpInstall(s, ENIGMA, { ice: remote });
    expect(s.corp.credits).toBe(credits - 2);
    expect(s.servers[remote]!.ice).toHaveLength(3);
  });

  it("Mitra Aman: with no ice in HQ or Archives the Corp may still trash it for 3 credits, and Ice Wall is still the ice approached (ruling 3)", () => {
    const { s: before, remote } = approach(["ice-wall"], ["hedge-fund"]);
    let s = pick(before, "activate");
    expect(optionIds(s).filter((id) => id !== "decline")).toEqual([]);
    if (s.pendingChoice) s = pick(s, "decline");
    expect(s.corp.credits).toBe(before.corp.credits + 3);
    expect(zone(s, MITRA)).toBe("corp:archives");
    expect(s.servers[remote]!.ice).toEqual(["ice-wall-1"]);
    s = goOn(s, encountering("ice-wall-1"), ["ice-wall-1"]);
    expect(encountering("ice-wall-1")(s)).toBe(true);
  });

  it("Mitra Aman: the Corp may trash it for 3 credits and decline the swap, and Enigma stays in HQ (ruling 3)", () => {
    const { s: before, remote } = approach(["ice-wall"], ["enigma"]);
    let s = pick(before, "activate");
    expect(optionIds(s)).toContain(`mitra-swap:${ENIGMA}`);
    s = pick(s, "decline");
    expect(s.corp.credits).toBe(before.corp.credits + 3);
    expect(zone(s, MITRA)).toBe("corp:archives");
    expect(s.servers[remote]!.ice).toEqual(["ice-wall-1"]);
    expect(s.corp.hand).toEqual([ENIGMA]);
  });

  it("Mitra Aman: control, a Corp that does not trash it gains nothing and is offered no swap (ruling 3)", () => {
    const { s: before, remote } = approach(["ice-wall"], ["enigma"]);
    const s = goOn(pick(before, "decline"), canAccess);
    expect(canAccess(s)).toBe(true);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.servers[remote]).toMatchObject({
      root: [MITRA],
      ice: ["ice-wall-1"],
    });
  });
});

// ---------------------------------------------------------------------------
// Mr. Hendrik
// ---------------------------------------------------------------------------

describe("Mr. Hendrik (CR 7.3.4)", () => {
  /** The Runner accesses the first copy, and the Corp pays for its damage. */
  function firstHendrik() {
    let s = game({
      hq: ["mr-hendrik", "mr-hendrik"],
      grip: ["diesel", "diesel", "diesel"],
    });
    s = corpInstall(s, "mr-hendrik-1", "new");
    const remote = serverOf(s, "mr-hendrik-1");
    s = endTurn(corpInstall(s, "mr-hendrik-2", { root: remote }));
    const start = s;
    s = pick(access(run(s, remote), "mr-hendrik-1"), "pay");
    expect(s.corp.credits).toBe(start.corp.credits - 2);
    expect(s.runner.clicks).toBe(3);
    expect(prevents(s)).toBe(true);
    return { start, s };
  }
  const prevents = (s: GameState) =>
    listed(s, (a) => a.type === "prevent_damage_lose_all_clicks");
  const secondHendrik = (s: GameState) =>
    pick(access(step(s, { type: "finish_access" }), "mr-hendrik-2"), "pay");
  const loss = (from: GameState, to: GameState) => ({
    cards: from.runner.hand.length - to.runner.hand.length,
    core: to.runner.coreDamage - from.runner.coreDamage,
    handSize: from.runner.maxHandSize - to.runner.maxHandSize,
  });

  it("Mr. Hendrik: losing all clicks to prevent the first copy's damage leaves none for the second copy, whose damage the Runner takes (ruling 1)", () => {
    const { start, s: first } = firstHendrik();
    let s = use(first, (a) => a.type === "prevent_damage_lose_all_clicks");
    expect(s.runner.clicks).toBe(0);
    expect(loss(start, s)).toEqual({ cards: 0, core: 0, handSize: 0 });
    s = secondHendrik(s);
    expect(prevents(s)).toBe(false);
    s = use(s, (a) => a.type === "accept_damage");
    expect(loss(start, s)).toEqual({ cards: 1, core: 1, handSize: 1 });
    expect(s.corp.credits).toBe(start.corp.credits - 4);
  });

  it("Mr. Hendrik: control, a Runner who takes the first copy's damage keeps their clicks and may lose them to prevent the second (ruling 1)", () => {
    const { start, s: first } = firstHendrik();
    let s = use(first, (a) => a.type === "accept_damage");
    expect(loss(start, s)).toEqual({ cards: 1, core: 1, handSize: 1 });
    s = secondHendrik(s);
    s = use(s, (a) => a.type === "prevent_damage_lose_all_clicks");
    expect(s.runner.clicks).toBe(0);
    expect(loss(start, s)).toEqual({ cards: 1, core: 1, handSize: 1 });
  });
});

// ---------------------------------------------------------------------------
// Nanisivik Grid
// ---------------------------------------------------------------------------

describe("Nanisivik Grid (CR 6.9.4g, 4.4.4)", () => {
  const GRID = "nanisivik-grid-1";
  const ENIGMA = "enigma-1";

  /**
   * The Runner approaches a remote with a rezzed Nanisivik Grid and no ice.
   * `ice` is facedown in Archives, the last card of the Corp's hand; HQ holds
   * Enigma and copies of Hedge Fund. `installs` protect the named servers.
   */
  function approach(
    ice: string,
    installs: readonly (readonly [string, ServerId])[] = [],
    before: (s: GameState) => GameState = (s) => s,
    grip: readonly string[] = [],
  ) {
    let s = game({
      hq: [
        "nanisivik-grid",
        ...installs.map(([id]) => id),
        ...keep(4),
        "enigma",
        ice,
      ],
      grip,
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    const remote = serverOf(s, GRID);
    const count: Record<string, number> = {};
    for (const [id, server] of installs) {
      const n = (count[id] = (count[id] ?? 0) + 1);
      s = corpInstall(s, `${id}-${n}`, { ice: server });
    }
    s = before(endTurn(s));
    expect(s.corp.discardPile).toEqual([`${ice}-1`]);
    expect(s.cards[`${ice}-1`]!.faceup).toBe(false);
    s = goOn(run(s, remote));
    expect(s.pendingChoice?.sourceId).toBe(GRID);
    return { s, remote };
  }

  /** The Corp turns the ice faceup and resolves the subroutine at `index`. */
  function flip(s: GameState, ice: string, index: number): GameState {
    const next = pick(s, `flip:${ice}-1:${index}`);
    expect(zone(next, `${ice}-1`)).toBe("corp:archives");
    expect(next.cards[`${ice}-1`]!.faceup).toBe(true);
    return next;
  }

  /** The approach goes on to a successful run on the remote. */
  function breaches(s: GameState, remote: ServerId): GameState {
    const at = goOn(s, canAccess);
    expect(canAccess(at)).toBe(true);
    expect(at.run?.attackedServerId).toBe(remote);
    return at;
  }

  it("Nanisivik Grid: Drafter's first subroutine, resolved from Archives, may add that same Drafter to HQ (ruling 1; CR 1.15.2c)", () => {
    const { s: before } = approach("drafter");
    // With one card in Archives, taking a card takes Drafter.
    const s = pick(flip(before, "drafter", 0), "take");
    expect(zone(s, "drafter-1")).toBe("corp:hq");
    expect(s.corp.hand).toHaveLength(before.corp.hand.length + 1);
    expect(s.corp.discardPile).toEqual([]);
  });

  it("Nanisivik Grid: control, a Corp that adds no card leaves Drafter faceup in Archives (ruling 1; CR 1.15.2c)", () => {
    const { s: before, remote } = approach("drafter");
    const s = breaches(pick(flip(before, "drafter", 0), "decline"), remote);
    expect(s.corp.discardPile).toEqual(["drafter-1"]);
    expect(s.cards["drafter-1"]!.faceup).toBe(true);
    expect(s.corp.hand).toHaveLength(before.corp.hand.length);
  });

  /** The subroutine at `index` of `ice` installs nothing, and the run goes on. */
  function installsNothing(ice: string, index: number) {
    const { s: before, remote } = approach(ice);
    const s = breaches(flip(before, ice, index), remote);
    expect(zone(s, ENIGMA)).toBe("corp:hq");
    expect(iceInPlay(s)).toEqual({});
    expect(s.corp.discardPile).toEqual([`${ice}-1`]);
    expect(s.cards[`${ice}-1`]!.faceup).toBe(true);
  }

  it("Nanisivik Grid: Brân 1.0's first subroutine installs nothing, since ice in Archives has no position to install inward from (ruling 2; CR 8.5.14)", () => {
    installsNothing("bran-1-0", 0);
  });

  it("Nanisivik Grid: Bloom's second subroutine installs nothing, since ice in Archives has no position to install inward from (ruling 2; CR 8.5.14)", () => {
    installsNothing("bloom", 1);
  });

  /** The Runner encounters `ice`, rezzed and protecting HQ; Enigma is in HQ, or protects `enigmaOn`. */
  function encounter(ice: string, enigmaOn?: ServerId) {
    let s = game({ hq: [ice, "enigma"] });
    if (enigmaOn) s = corpInstall(s, ENIGMA, { ice: enigmaOn });
    s = endTurn(corpInstall(s, `${ice}-1`, { ice: "hq" }));
    s = goOn(run(s, "hq"), encountering(`${ice}-1`), [`${ice}-1`]);
    expect(encountering(`${ice}-1`)(s)).toBe(true);
    return s;
  }

  it("Nanisivik Grid: control, an encountered Brân 1.0 installs Enigma directly inward from it at no cost (ruling 2; CR 8.5.14)", () => {
    const before = encounter("bran-1-0");
    let s = pick(goOn(before), ENIGMA);
    s = pick(s, "install-dest:hq");
    // Outermost first.
    expect(s.servers.hq!.ice).toEqual(["bran-1-0-1", ENIGMA]);
    expect(s.cards[ENIGMA]!.rezzed).toBe(false);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it.skip("Nanisivik Grid: Bloom's first subroutine, resolved from Archives, installs Enigma protecting any server but Archives, at no cost (ruling 3; filed, area 11, CR 4.6.6j: Archives is offered and the attacked server is not)", () => {
    const { s: before, remote } = approach("bloom");
    const s = pick(flip(before, "bloom", 0), ENIGMA);
    const places = optionIds(s).filter((id) => id.startsWith("install-dest:"));
    expect(anyOrder(places)).toEqual(
      anyOrder([
        "install-dest:hq",
        "install-dest:rd",
        `install-dest:${remote}`,
        "install-dest:__new_remote__",
      ]),
    );
    for (const server of ["hq", "rd", remote]) {
      const done = pick(s, `install-dest:${server}`);
      expect(iceInPlay(done)).toEqual({ [server]: [ENIGMA] });
      expect(done.cards[ENIGMA]!.rezzed).toBe(false);
      expect(done.corp.credits).toBe(before.corp.credits);
    }
    const inNew = pick(s, "install-dest:__new_remote__");
    expect(serverOf(inNew, ENIGMA)).toMatch(/^remote-/);
    expect(serverOf(inNew, ENIGMA)).not.toBe(remote);
    expect(inNew.corp.credits).toBe(before.corp.credits);
  });

  it("Nanisivik Grid: control, Bloom encountered while protecting HQ may install Enigma on Archives but not on HQ (ruling 3; CR 4.6.6j)", () => {
    const s = pick(goOn(encounter("bloom")), ENIGMA);
    const places = optionIds(s).filter((id) => id.startsWith("install-dest:"));
    expect(anyOrder(places)).toEqual(
      anyOrder([
        "install-dest:rd",
        "install-dest:archives",
        "install-dest:__new_remote__",
      ]),
    );
  });

  it("Nanisivik Grid: Surveyor in Archives protects no server, so its trace is 0 against 0 link and gives no tags, although ice protects Archives and HQ (ruling 4; CR 9.12.2e, 4.4.4)", () => {
    const { s: before, remote } = approach("surveyor", [
      ["ice-wall", "archives"],
      ["ice-wall", "hq"],
    ]);
    expect(before.runner.link).toBe(0);
    const s = breaches(flip(before, "surveyor", 0), remote);
    expect(s.runner.tags).toBe(0);
  });

  /** Tags from an encountered Surveyor protecting HQ, with `inner` Ice Walls behind it, against `link` Rabbit Holes. */
  function surveyorTags(inner: 0 | 1, link: number): number {
    const holes = Array<string>(link).fill("rabbit-hole");
    let s = game({ hq: ["ice-wall", "surveyor"], grip: holes });
    if (inner) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(corpInstall(s, "surveyor-1", { ice: "hq" }));
    s.runner.credits = 10; // pool for the Rabbit Holes
    for (let i = 1; i <= link; i++) {
      s = runnerInstall(s, `rabbit-hole-${i}`);
      if (asks(s)) s = pick(s, "do-not-search");
    }
    expect(s.runner.link).toBe(link);
    s = goOn(run(s, "hq"), encountering("surveyor-1"), ["surveyor-1"]);
    expect(encountering("surveyor-1")(s)).toBe(true);
    return goOn(
      s,
      (x) => !encountering("surveyor-1")(x) && x.timingKey !== "run.resolveSub",
    ).runner.tags;
  }

  it("Nanisivik Grid: control, an encountered Surveyor traces at twice the ice protecting its server: 2 alone, 4 with Ice Wall (ruling 4; CR 9.12.2e)", () => {
    expect(surveyorTags(0, 1)).toBe(2);
    expect(surveyorTags(0, 2)).toBe(0);
    expect(surveyorTags(1, 3)).toBe(2);
  });

  it.skip("Nanisivik Grid: the Corp may still spend credits to raise the trace of a Surveyor in Archives (ruling 4; filed, area 11, CR 10.8.2: the trace has no boost window)", () => {
    const { s: before } = approach("surveyor");
    let s = flip(before, "surveyor", 0);
    const boosts: Match = (a) => a.type === "boost_trace";
    s = goOn(s, (x) => listed(x, boosts) || canAccess(x));
    s = act(s, { type: "boost_trace", credits: 1 });
    expect(s.corp.credits).toBe(before.corp.credits - 1);
    expect(goOn(s, canAccess).runner.tags).toBe(2);
  });

  it.skip("Nanisivik Grid: NEXT Sapphire's first subroutine, resolved from Archives, draws no cards although a rezzed NEXT ice is installed (ruling 4; filed, area 11, CR 9.12.2e: X counts the rezzed NEXT ice, so a draw of 1 is offered)", () => {
    const { s: before, remote } = approach(
      "next-sapphire",
      [["next-bronze", "hq"]],
      // A first run on HQ, which NEXT Bronze ends, rezzes it.
      (s) => goOn(run(s, "hq"), undefined, ["next-bronze-1"]),
    );
    expect(before.cards["next-bronze-1"]!.rezzed).toBe(true);
    let s = flip(before, "next-sapphire", 0);
    if (asks(s)) {
      expect(optionIds(s)).toEqual(["sapphire-draw:0"]);
      s = pick(s, "sapphire-draw:0");
    }
    s = breaches(s, remote);
    expect(s.corp.hand).toHaveLength(before.corp.hand.length);
    expect(s.corp.deck).toHaveLength(before.corp.deck.length);
  });

  /** The bids are 0 from the Runner and 1 from the Corp, and the Corp chooses `server`. */
  function mindGame(s: GameState, server: string): GameState {
    s = goOn(s, (x) => listed(x, (a) => a.type === "psi_runner_bid"));
    s = act(s, { type: "psi_runner_bid", amount: 0 });
    s = act(s, { type: "psi_corp_bid", amount: 1 });
    s = pick(s, server);
    return s;
  }

  /** Mind Game is resolved on the approach to the remote, and the Corp chooses HQ. */
  function mindGameFromArchives() {
    const { s: before, remote } = approach(
      "mind-game",
      [],
      (s) => runnerInstall(s, "scrubber-1"),
      ["scrubber"],
    );
    const s = mindGame(flip(before, "mind-game", 0), "hq");
    expect(s.corp.credits).toBe(before.corp.credits - 1);
    return { s, remote };
  }

  it.skip("Nanisivik Grid: with Mind Game in Archives the Runner passes no ice, so they are not moved, and a Runner who does not jack out breaches the remote (ruling 5; filed, area 11, CR 9.9.8, 6.9.4a: the run moves to the chosen server)", () => {
    const { s: after, remote } = mindGameFromArchives();
    expect(after.run?.attackedServerId).toBe(remote);
    const s = breaches(asks(after) ? pick(after, "continue") : after, remote);
    expect(legalActions(s)).toEqual([{ type: "access_card", cardId: GRID }]);
  });

  it("Nanisivik Grid: with Mind Game in Archives the Runner may still jack out, by adding an installed card to the bottom of the stack (ruling 5; CR 9.10.1)", () => {
    const { s: after } = mindGameFromArchives();
    let s = asks(after)
      ? pick(after, "jack_out")
      : use(after, (a) => a.type === "jack_out");
    if (asks(s)) s = pick(s, "scrubber-1");
    s = goOn(s);
    expect(s.run).toBeNull();
    expect(zone(s, "scrubber-1")).toBe("runner:stack");
    expect(s.runner.deck.at(-1)).toBe("scrubber-1");
  });

  it("Nanisivik Grid: control, an encountered Mind Game moves the Runner to the chosen server instead of passing it (ruling 5; CR 9.9.8)", () => {
    let s = mindGame(encounter("mind-game", "archives"), "archives");
    expect(s.run?.attackedServerId).toBe("archives");
    s = goOn(s, encountering(ENIGMA), [ENIGMA]);
    expect(encountering(ENIGMA)(s)).toBe(true);
  });

  const loses = abilityOf("free-lunch-1");

  it("Nanisivik Grid: Free Lunch in Archives gets no power counter, so the Corp has nothing to spend (ruling 6; CR 1.13.1a, 10.3.1l)", () => {
    const { s: before, remote } = approach("free-lunch");
    let offered = false;
    const s = goOn(flip(before, "free-lunch", 0), (x) => {
      offered ||= listed(x, loses);
      return canAccess(x);
    });
    breaches(s, remote);
    expect(offered).toBe(false);
    expect(s.cards["free-lunch-1"]!.powerCounters ?? 0).toBe(0);
    expect(s.corp.discardPile).toEqual(["free-lunch-1"]);
    expect(s.cards["free-lunch-1"]!.faceup).toBe(true);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Nanisivik Grid: control, each unbroken subroutine of an encountered Free Lunch places a power counter the Corp can spend (ruling 6; CR 1.13.1a)", () => {
    const before = goOn(
      encounter("free-lunch"),
      (x) => x.run?.phase !== "encounter_ice" && listed(x, loses),
    );
    expect(before.cards["free-lunch-1"]!.powerCounters).toBe(2);
    const s = use(before, loses);
    expect(s.cards["free-lunch-1"]!.powerCounters).toBe(1);
    expect(s.runner.credits).toBe(before.runner.credits - 1);
  });
});

// ---------------------------------------------------------------------------
// Perfect Recall
// ---------------------------------------------------------------------------

describe("Perfect Recall (CR 1.2.2, 9.10.1, 9.1.5a)", () => {
  const RECALL = "perfect-recall-1";

  /** The Corp spends the hosted power counter to reveal `cardId` in HQ. */
  function reveal(s: GameState, cardId: string): GameState {
    s = use(
      goOn(s, (x) => listed(x, abilityOf(RECALL))),
      abilityOf(RECALL),
    );
    s = pick(s, `reveal:${cardId}`);
    expect(s.cards[RECALL]!.powerCounters).toBe(0);
    expect(zone(s, cardId)).toBe("corp:hq");
    return s;
  }

  /** Light the Fire! runs the remote of a PAD Campaign while HQ's copy is revealed. */
  function lightTheFire(padRezzed: boolean): GameState {
    let s = game({
      hq: ["perfect-recall", "pad-campaign", "pad-campaign"],
      grip: ["light-the-fire", "diesel", "diesel"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    if (padRezzed) s = rez(s, "pad-campaign-1");
    s = rez(corpInstall(s, RECALL, { root: "hq" }), RECALL);
    s = runnerInstall(endTurn(s), "light-the-fire-1");
    s = walk(s, (x) => x.timingKey === "runner.takeAction");
    s = use(s, abilityOf("light-the-fire-1"));
    if (asks(s)) s = pick(s, serverOf(s, "pad-campaign-1"));
    s = goOn(reveal(s, "pad-campaign-2"));
    expect(s.run).toBeNull();
    return s;
  }

  it("Perfect Recall: Light the Fire! trashes the unrezzed PAD Campaign in the remote, because the Runner cannot see that it is a copy of the revealed card (ruling 1; followed)", () => {
    const s = lightTheFire(false);
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(zone(s, "pad-campaign-2")).toBe("corp:hq");
  });

  it.skip("Perfect Recall: control, Light the Fire! does not trash a rezzed PAD Campaign, which the Runner can see is a copy of the revealed card (ruling 1; filed, area 11, CR 1.2.2: it is trashed; followed)", () => {
    const s = lightTheFire(true);
    expect(zone(s, "pad-campaign-1")).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
  });

  it.skip("Perfect Recall: Clan Vengeance trashes the revealed PAD Campaign, the only card in HQ, at random as usual (ruling 1; filed, area 12, CR 1.12.6: its counters are counted after it is trashed for the cost, so it trashes nothing; followed)", () => {
    let s = game({
      hq: ["perfect-recall", "pad-campaign"],
      grip: ["clan-vengeance", "wake-implant-v2a-jrj", "diesel"],
    });
    s = endTurn(rez(corpInstall(s, RECALL, "new"), RECALL));
    // WAKE Implant's 1 meat damage puts the counter on Clan Vengeance.
    s = runnerInstall(s, "clan-vengeance-1");
    s = runnerInstall(s, "wake-implant-v2a-jrj-1");
    expect(s.cards["clan-vengeance-1"]!.powerCounters).toBe(1);
    s = reveal(run(s, "archives"), "pad-campaign-1");
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);
    const clan = abilityOf("clan-vengeance-1");
    s = use(
      goOn(s, (x) => listed(x, clan)),
      clan,
    );
    expect(s.run).not.toBeNull();
    expect(zone(s, "clan-vengeance-1")).toBe("runner:heap");
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
  });

  const TAKEOVER = "hostile-takeover-1";
  const steals: Match = (a) =>
    a.type === "steal_agenda" && a.cardId === TAKEOVER;

  /** Perfect Recall and a Hostile Takeover are in a remote, another copy in HQ. */
  function twoTakeovers() {
    let s = game({
      hq: ["perfect-recall", "hostile-takeover", "hostile-takeover"],
    });
    s = rez(corpInstall(s, RECALL, "new"), RECALL);
    const remote = serverOf(s, RECALL);
    s = endTurn(corpInstall(s, TAKEOVER, { root: remote }));
    s.runner.credits = 10; // pool for Perfect Recall's trash cost
    return { s: run(s, remote), remote };
  }
  /** Perfect Recall is accessed first and trashed, then the agenda is accessed. */
  function trashThenAccess(s: GameState): GameState {
    s = trashAccessed(access(s, RECALL), RECALL);
    expect(zone(s, RECALL)).toBe("corp:archives");
    expect(s.runner.credits).toBe(7);
    return access(s, TAKEOVER);
  }

  it.skip("Perfect Recall: trashed after its ability is used, it still stops the Runner from stealing the installed Hostile Takeover until the run ends; on a later run they can steal it (ruling 2; filed, area 11, CR 9.10.1: the agenda can be stolen)", () => {
    const { s: begun, remote } = twoTakeovers();
    let s = trashThenAccess(reveal(begun, "hostile-takeover-2"));
    expect(listed(s, steals)).toBe(false);
    expect(applyAction(s, { type: "steal_agenda", cardId: TAKEOVER }).ok).toBe(
      false,
    );
    s = goOn(s);
    expect(zone(s, TAKEOVER)).toBe(`server:${remote}:root`);
    s = access(
      run(
        walk(s, (x) => x.timingKey === "runner.takeAction"),
        remote,
      ),
      TAKEOVER,
    );
    expect(zone(use(s, steals), TAKEOVER)).toBe("runner:score");
  });

  it("Perfect Recall: control, a Corp that never used the ability in that run loses Hostile Takeover to the Runner (ruling 2; CR 7.2.3)", () => {
    const s = use(trashThenAccess(twoTakeovers().s), steals);
    expect(zone(s, TAKEOVER)).toBe("runner:score");
    expect(getPublicView(s, "runner").self.scorePoints).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Reduced Service
// ---------------------------------------------------------------------------

describe("Reduced Service (CR 6.3.2b, 6.9.1b, 10.6.2)", () => {
  /** The Runner's first action, with `counters` on Reduced Service and 1 bad publicity. */
  function reduced(counters: 0 | 1, credits: number) {
    let s = game({ hq: ["reduced-service"] });
    s = rez(corpInstall(s, "reduced-service-1", "new"), "reduced-service-1");
    s = pick(s, `rez-power:${counters}`);
    expect(s.cards["reduced-service-1"]!.powerCounters ?? 0).toBe(counters);
    s = endTurn(s);
    // Pools: how the bad publicity and the credits came about does not matter.
    s.corp.badPublicity = 1;
    s.runner.credits = credits;
    return { s, remote: serverOf(s, "reduced-service-1") };
  }
  const runs =
    (serverId: ServerId): Match =>
    (a) =>
      a.type === "basic_run" && a.serverId === serverId;

  it("Reduced Service: a Runner with 1 credit cannot run its server, since the bad publicity credit comes only after the cost is paid (ruling 1)", () => {
    const { s, remote } = reduced(1, 1);
    expect(listed(s, runs("hq"))).toBe(true);
    expect(listed(s, runs(remote))).toBe(false);
    expect(applyAction(s, { type: "basic_run", serverId: remote }).ok).toBe(
      false,
    );
  });

  it("Reduced Service: a Runner with 2 credits pays both to run its server, and still has the bad publicity credit to spend (ruling 1)", () => {
    const { s: before, remote } = reduced(1, 2);
    const s = run(before, remote);
    expect(s.run?.attackedServerId).toBe(remote);
    expect(s.runner.credits).toBe(0);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
  });

  it("Reduced Service: control, with no power counters a Runner with 1 credit runs its server and keeps the credit (ruling 1)", () => {
    const { s: before, remote } = reduced(0, 1);
    const s = run(before, remote);
    expect(s.run?.attackedServerId).toBe(remote);
    expect(s.runner.credits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// SanSan City Grid
// ---------------------------------------------------------------------------

describe("SanSan City Grid (CR 10.13.2)", () => {
  /** Agenda counters on Project Ingatan, scored with 3 advancement counters beside SanSan City Grid. */
  function ingatan(sansanRezzed: boolean): number {
    let s = game({ hq: ["sansan-city-grid", "project-ingatan"] });
    s = corpInstall(s, "sansan-city-grid-1", "new");
    const remote = serverOf(s, "sansan-city-grid-1");
    if (sansanRezzed) s = rez(s, "sansan-city-grid-1");
    s = corpInstall(s, "project-ingatan-1", { root: remote });
    s = endTurn(endTurn(advance(s, "project-ingatan-1")));
    s = advance(advance(s, "project-ingatan-1"), "project-ingatan-1");
    expect(s.cards["project-ingatan-1"]!.advancementCounters).toBe(3);
    s = score(s, "project-ingatan-1");
    expect(zone(s, "project-ingatan-1")).toBe("corp:score");
    return s.cards["project-ingatan-1"]!.agendaCounters ?? 0;
  }

  it("SanSan City Grid: Project Ingatan scored there with 3 advancement counters gets 1 agenda counter, since its requirement is 2 (ruling 2)", () => {
    expect(ingatan(true)).toBe(1);
  });

  it("SanSan City Grid: control, while it is unrezzed Project Ingatan scored with 3 advancement counters gets no agenda counter (ruling 2)", () => {
    expect(ingatan(false)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Shackleton Grid
// ---------------------------------------------------------------------------

describe("Shackleton Grid (CR 9.1.7, 9.12.5a, 10.6.2, 1.16.3)", () => {
  const GRID = "shackleton-grid-1";
  const PAD = "pad-campaign-1";

  /** The Runner runs a remote with a rezzed Shackleton Grid and a PAD Campaign. */
  function shackleton(o: {
    install?: string;
    grip: number;
    credits: number;
    badPublicity?: number;
  }) {
    let s = game({
      hq: ["shackleton-grid", "pad-campaign"],
      grip: [
        ...(o.install ? [o.install] : []),
        ...Array<string>(o.grip).fill("diesel"),
      ],
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    const remote = serverOf(s, GRID);
    s = endTurn(corpInstall(s, PAD, { root: remote }));
    s.runner.credits = 10; // pool for the install
    if (o.install) s = runnerInstall(s, `${o.install}-1`);
    // The grip holds only the copies of Diesel: a default card sits there too.
    setZone(
      s,
      "runner:grip",
      Array.from({ length: o.grip }, (_, i) => `diesel-${i + 1}`),
    );
    // Pools: how they came about does not matter.
    s.corp.badPublicity = o.badPublicity ?? 0;
    s.runner.credits = o.credits;
    return run(s, remote);
  }
  const offersDamage = (s: GameState) =>
    s.pendingChoice?.chooser === "corp" && s.pendingChoice.sourceId === GRID;
  /** The Corp uses the ability, and the Runner takes the damage. */
  function doDamage(s: GameState): GameState {
    expect(offersDamage(s)).toBe(true);
    s = act(s, {
      type: "choose_option",
      optionId: optionIds(s).find((id) => id !== "decline")!,
    });
    const accept: Match = (a) => a.type === "accept_damage";
    return listed(s, accept) ? use(s, accept) : s;
  }

  // Paricia pays only for assets, so all 3 credits for the upgrade come from
  // the pool; the engine would spend Scrubber's credits on it unasked.
  it("Shackleton Grid: trashed first with credits from the pool, it does nothing when PAD Campaign is then trashed with Paricia's credits (ruling 1)", () => {
    let s = shackleton({ install: "paricia", grip: 4, credits: 5 });
    s = trashAccessed(access(s, GRID), GRID);
    expect(offersDamage(s)).toBe(false);
    expect(s.runner.credits).toBe(2);
    expect(s.cards["paricia-1"]!.recurringCredits).toBe(2);
    s = trashAccessed(access(s, PAD), PAD);
    expect(s.runner.credits).toBe(0);
    expect(s.cards["paricia-1"]!.recurringCredits).toBe(0);
    s = goOn(s);
    expect(s.run).toBeNull();
    expect(asks(s)).toBe(false);
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder([GRID, PAD]));
    expect(s.runner.hand).toHaveLength(4);
  });

  /** PAD Campaign is trashed first, with 2 credits from `source` and 2 from the pool. */
  function padFirst(source: "scrubber" | "paricia") {
    let s = shackleton({ install: source, grip: 4, credits: 5 });
    s = trashAccessed(access(s, PAD), PAD);
    expect(s.cards[`${source}-1`]!.recurringCredits).toBe(0);
    expect(s.runner.credits).toBe(3);
    expect(doDamage(s).runner.hand).toEqual([]);
  }

  it.skip("Shackleton Grid: control, still rezzed there when PAD Campaign is trashed with credits from Scrubber or Paricia, it may do 4 meat damage (ruling 1; filed, area 15, CR 1.10.4: hosted credits spent on a trash cost do not trigger it)", () => {
    padFirst("scrubber");
    padFirst("paricia");
  });

  it.skip("Shackleton Grid: trashed with the bad publicity credit and 2 from the pool, it may do 4 meat damage before it is trashed (ruling 2; filed, area 15, CR 10.6.2: the bad publicity credit cannot pay a trash cost)", () => {
    let s = shackleton({ grip: 5, credits: 2, badPublicity: 1 });
    s = trashAccessed(access(s, GRID), GRID);
    expect(s.runner.credits).toBe(0);
    expect(zone(s, GRID)).toMatch(/^server:/);
    s = doDamage(s);
    expect(s.runner.hand).toHaveLength(1);
    s = goOn(s, canAccess);
    expect(zone(s, GRID)).toBe("corp:archives");
  });

  it.skip("Shackleton Grid: with 3 cards in the grip that damage flatlines the Runner, and the Corp wins with Shackleton Grid still installed (ruling 2; filed, area 15, CR 10.6.2: the bad publicity credit cannot pay a trash cost)", () => {
    let s = shackleton({ grip: 3, credits: 2, badPublicity: 1 });
    s = doDamage(trashAccessed(access(s, GRID), GRID));
    expect(getPublicView(s, "corp").winner).toBe("corp");
    expect(zone(s, GRID)).toMatch(/^server:/);
  });

  it("Shackleton Grid: control, trashed with 3 credits from the pool it offers the Corp no damage (ruling 2)", () => {
    let s = shackleton({ grip: 5, credits: 3 });
    s = trashAccessed(access(s, GRID), GRID);
    expect(s.runner.credits).toBe(0);
    expect(asks(s)).toBe(false);
    s = goOn(s, canAccess);
    expect(zone(s, GRID)).toBe("corp:archives");
    expect(s.runner.hand).toHaveLength(5);
  });
});

// ---------------------------------------------------------------------------
// The Holo Man
// ---------------------------------------------------------------------------

describe("The Holo Man (CR 8.4.2b, 4.8.3, 1.18.2, 1.18.3, 4.6.8b, 8.2.1a)", () => {
  const HOLO = "the-holo-man-1";
  const ENIGMA = "enigma-1";
  // A card that can be advanced: the counters on one that cannot are ruling 2.
  const AGENDA = "project-ingatan";

  /** The Corp's second turn begins, with The Holo Man and `beside` in one remote; Enigma is on top of R&D. */
  function secondTurn(beside: string, others: Deal["hq"] = []) {
    let s = game({ hq: ["the-holo-man", beside, ...others!], rd: ["enigma"] });
    s = rez(corpInstall(s, HOLO, "new"), HOLO);
    const remote = serverOf(s, HOLO);
    s = corpInstall(s, `${beside}-1`, { root: remote });
    if (others!.includes("jinja-city-grid")) {
      s = corpInstall(s, "jinja-city-grid-1", { root: "hq" });
      s = rez(s, "jinja-city-grid-1");
    } else if (others!.length) {
      s = corpInstall(s, `${others![0]!}-1`, "new");
    }
    s = endTurn(s);
    for (let i = 0; i < 4; i++) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, asks);
    expect(s.pendingChoice?.sourceId).toBe(HOLO);
    return { s, remote };
  }
  const idle = (s: GameState) =>
    walk(s, (x) => asks(x) || x.timingKey === "corp.takeAction");

  /** The Holo Man's paid ability on `target`: the counters it places. */
  function holo(s: GameState, target: string): number {
    s = idle(s);
    const { clicks, credits } = s.corp;
    const had = s.cards[target]!.advancementCounters ?? 0;
    s = pick(use(s, abilityOf(HOLO)), target);
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.corp.credits).toBe(credits - 4);
    return (s.cards[target]!.advancementCounters ?? 0) - had;
  }

  /** Enigma is drawn; Jinja City Grid installs it, or it goes to HQ and the basic action does. */
  function afterEnigma(withJinja: boolean): GameState {
    let s = idle(pick(secondTurn(AGENDA, ["jinja-city-grid"]).s, "decline"));
    expect(s.pendingChoice?.sourceId).toBe("jinja-city-grid-1");
    if (withJinja) {
      s = pick(pick(s, "accept"), "install-dest:hq");
      s = idle(s);
      expect(s.corp.clicks).toBe(3);
    } else {
      s = idle(pick(s, "decline"));
      expect(zone(s, ENIGMA)).toBe("corp:hq");
      s = corpInstall(s, ENIGMA, { ice: "hq" });
    }
    expect(s.servers.hq!.ice).toEqual([ENIGMA]);
    return s;
  }

  it("The Holo Man: after Jinja City Grid installs the Enigma being drawn, it places 3 advancement counters, because Enigma was not installed from HQ (ruling 1)", () => {
    expect(holo(afterEnigma(true), `${AGENDA}-1`)).toBe(3);
  });

  it("The Holo Man: control, after Enigma is drawn into HQ and installed with the basic action it places only 2 (ruling 1)", () => {
    expect(holo(afterEnigma(false), `${AGENDA}-1`)).toBe(2);
  });

  const CONTRACT = "reconstruction-contract-1";
  const contract = () =>
    idle(pick(secondTurn("reconstruction-contract").s, "decline"));

  it.skip("The Holo Man: it can place its 3 advancement counters on Reconstruction Contract, which cannot be advanced (ruling 2; filed, area 12, CR 1.18.2: only cards that can be advanced are offered)", () => {
    expect(holo(contract(), CONTRACT)).toBe(3);
  });

  it.skip("The Holo Man: it places 2 advancement counters on Reconstruction Contract after an install from HQ (ruling 2; filed, area 12, CR 1.18.2: only cards that can be advanced are offered)", () => {
    expect(holo(corpInstall(contract(), ENIGMA, { ice: "hq" }), CONTRACT)).toBe(
      2,
    );
  });

  it("The Holo Man: control, the basic action to advance a card is not offered for Reconstruction Contract, but is for Ice Wall (ruling 2; CR 1.18.3)", () => {
    let s = game({ hq: ["reconstruction-contract", "ice-wall"] });
    s = corpInstall(s, CONTRACT, "new");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = walk(s, (x) => x.timingKey === "corp.takeAction");
    const advances = legalActions(s).filter((a) => a.type === "advance");
    expect(advances).toEqual([{ type: "advance", cardId: "ice-wall-1" }]);
  });

  it("The Holo Man: as the turn begins it may move to the root of HQ, R&D, Archives or the other remote, but not to a new remote (ruling 3; CR 4.6.8b, 8.2.1a)", () => {
    const { s: before } = secondTurn("pad-campaign", ["city-surveillance"]);
    const other = serverOf(before, "city-surveillance-1");
    const moves = optionIds(before).filter((id) => id !== "decline");
    expect(anyOrder(moves)).toEqual(
      anyOrder(["hq", "rd", "archives", other].map((x) => `move-root:${x}`)),
    );
    const s = pick(before, `move-root:${other}`);
    expect(serverOf(s, HOLO)).toBe(other);
    expect(Object.keys(s.servers)).toHaveLength(
      Object.keys(before.servers).length,
    );
  });

  it("The Holo Man: control, the basic install action can create a new remote for a card from HQ (ruling 3; CR 4.6.8b)", () => {
    let s = game({ hq: ["the-holo-man", "pad-campaign"] });
    s = corpInstall(s, HOLO, "new");
    const servers = Object.keys(s.servers).length;
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(serverOf(s, "pad-campaign-1")).not.toBe(serverOf(s, HOLO));
    expect(Object.keys(s.servers)).toHaveLength(servers + 1);
  });
});
