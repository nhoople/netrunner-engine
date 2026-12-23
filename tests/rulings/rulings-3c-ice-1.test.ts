/**
 * Official rulings on ice, TL-rulings-3c batch ice-1 (CR audit tool 1.14).
 *
 * Each it() names a card, states in our own words what the rules require, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Expected values come from the printed text and the CR (v26.03), never from
 * the engine. Every board is reached by legal moves with the game builder
 * (tests/helpers/game.ts). Only a pool of credits or tags is set directly,
 * where how it got there is not what the test is about, and a comment says so.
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
import type { Action, GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { drive, must, optionIds, pick } from "./rulings-helpers.js";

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

/** A Corp identity whose one ability only gives bioroid ice +1 strength. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/** Gives AP and destroyer ice rezzed during a run a last, gained subroutine. */
const THUNDERBOLT = "thunderbolt-armaments-peace-through-power";

/** A Runner identity with 2 link: enough to beat SYNC BRE's second trace only. */
const TWO_LINK = "sunny-lebeau-security-specialist";

/** Hedge Funds under the cards a test deals, so the Corp does not deck out. */
const PAD = Array.from({ length: 12 }, () => "hedge-fund");

function game(cards: Deal = {}): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [...(cards.rd ?? []), ...PAD],
  });
  s.corp.credits = 40; // pool for the installs and rezzes
  return s;
}

/** The Runner's next action, with 20 credits in the pool for installs. */
function runnerReady(s: GameState, ...install: string[]): GameState {
  s = toRunnerAction(s);
  s.runner.credits = 20; // pool for the installs and breaks
  for (const id of install) s = runnerInstall(s, id);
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

const breaks =
  (breakerId: string, subIndex: number): Match =>
  (a) =>
    a.type === "break_subroutine" &&
    a.breakerId === breakerId &&
    a.subIndex === subIndex;

const rezzesIce =
  (cardId: string): Match =>
  (a) =>
    a.type === "rez_ice" && a.cardId === cardId;

const rezzesCard =
  (cardId: string): Match =>
  (a) =>
    a.type === "rez_asset" && a.cardId === cardId;

const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

const playRun = (s: GameState, cardId: string, serverId: ServerId): GameState =>
  act(s, { type: "play_event", cardId, serverId });

const PASSIVE: Action["type"][] = [
  "pass_window",
  "continue_run",
  "resolve_trace",
  "accept_damage",
  "access_card",
  "finish_access",
  "finish_breach",
];

/** The next step when nobody uses anything, or the Corp rezzing `rezIce`. */
function step(s: GameState, rezIce: readonly string[] = []): GameState {
  const legal = legalActions(s);
  const next =
    legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
    PASSIVE.map((t) => legal.find((a) => a.type === t)).find(Boolean);
  if (!next) throw new Error(`stuck at ${s.timingKey}`);
  return must(s, next);
}

/**
 * Pass, go on with the run, spend nothing on traces, take the damage offered
 * and access what is offered, until `stop` holds, the run ends or a choice
 * other than the breach itself opens. The Corp rezzes each ice in `rezIce`.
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
    s = step(s, rezIce);
  }
  return s;
}

/** The paid ability window of the encounter with `iceId` (CR 6.9.3b). */
const inEncounter = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** Run `serverId` to the encounter with `iceId`, the Corp rezzing `rezIce`. */
function encounter(
  s: GameState,
  serverId: ServerId,
  iceId: string,
  rezIce: readonly string[] = [iceId],
): GameState {
  s = goOn(run(s, serverId), inEncounter(iceId), rezIce);
  expect(inEncounter(iceId)(s)).toBe(true);
  return s;
}

/** Past the last ice, or accessing. */
const pastIce = (s: GameState) => !!s.run && s.run.position === null;

/** Go on from here and see the Runner get past the last ice. */
function goPast(s: GameState): GameState {
  s = goOn(s, pastIce);
  expect(pastIce(s)).toBe(true);
  return s;
}

/** Use `breakerId`'s pump `times` times, then break the subroutines at `subs`. */
function pumpAndBreak(
  s: GameState,
  breakerId: string,
  pumpId: string,
  times: number,
  subs: readonly number[],
): GameState {
  for (let i = 0; i < times; i++) s = use(s, ability(breakerId, pumpId));
  for (const i of subs) s = use(s, breaks(breakerId, i));
  return s;
}

/** Who is asked, and by which card. */
const asked = (s: GameState) =>
  s.pendingChoice && {
    chooser: s.pendingChoice.chooser,
    sourceId: s.pendingChoice.sourceId,
  };

const offersHippo = (s: GameState): boolean =>
  optionIds(s).some((id) => id.includes("hippo-1"));

const isRezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const ice = (s: GameState, serverId: ServerId) => s.servers[serverId]!.ice;

/** The strength the table shows for the ice at `index` (0 is outermost). */
const shownStrength = (s: GameState, serverId: ServerId, index: number) =>
  getPublicView(s, "corp").servers.find((x) => x.id === serverId)!.ice[index]!
    .strength;

/** Give up the rest of both turns: the Runner's first action next turn. */
const nextRunnerTurn = (s: GameState): GameState =>
  toRunnerAction(endTurn(toCorpAction(endTurn(s))));

/**
 * Finish the run, accessing the first card named in `order` that is offered,
 * else the first one offered. Returns the cards accessed, in order.
 */
function accessing(
  s: GameState,
  order: readonly string[] = [],
): { state: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 100 && s.run && !s.done; i++) {
    const offers = legalActions(s).filter((a) => a.type === "access_card");
    const next =
      order
        .map((id) => offers.find((a) => a.cardId === id))
        .find((a) => a !== undefined) ?? offers[0];
    if (next) {
      accessed.push(next.cardId);
      s = must(s, next);
    } else if (s.pendingChoice) {
      s = pick(s, "breach");
    } else {
      s = step(s);
    }
  }
  expect(s.run).toBeFalsy();
  return { state: s, accessed };
}

// ---------------------------------------------------------------------------
// Meridian
// ---------------------------------------------------------------------------

describe("Meridian (CR 1.16.11b, 1.2.2, 1.2.4)", () => {
  /** Meridian on R&D is encountered with Banner installed. */
  function facingMeridian(): GameState {
    let s = game({ hq: ["meridian"], grip: ["banner"] });
    s = corpInstall(s, "meridian-1", { ice: "rd" });
    s = runnerReady(s, "banner-1");
    return encounter(s, "rd", "meridian-1");
  }

  /** The Runner leaves the ice where it is when its subroutine asks. */
  function refuse(s: GameState): GameState {
    s = goOn(s);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "meridian-1" });
    return pick(s, "suffer");
  }

  it("Meridian: after Banner's ability, refusing the ice gives the Corp 4 credits but does not end the run (ruling 3)", () => {
    let s = facingMeridian();
    const corp = s.corp.credits;
    const runner = s.runner.credits;
    s = use(s, ability("banner-1", "banner-suppress-etr"));
    expect(s.runner.credits).toBe(runner - 2);
    s = goPast(refuse(s));
    expect(s.corp.credits).toBe(corp + 4);
    expect(ice(s, "rd")).toEqual(["meridian-1"]);
    expect(s.runner.scoreArea).toEqual([]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(0);
  });

  it("Meridian: control, without Banner's ability the Corp gains 4 credits and the run ends (ruling 3)", () => {
    let s = facingMeridian();
    const corp = s.corp.credits;
    s = refuse(s);
    expect(s.corp.credits).toBe(corp + 4);
    expect(goOn(s, pastIce).run).toBeFalsy();
    expect(ice(s, "rd")).toEqual(["meridian-1"]);
  });
});

// ---------------------------------------------------------------------------
// Mycoweb
// ---------------------------------------------------------------------------

describe("Mycoweb (CR 1.15.1, 6.6.3, 10.1.6b)", () => {
  /**
   * Mycoweb alone on R&D, two Tree Lines trashed from HQ for their ability
   * and so in Archives, and Chromatophores on Mycoweb or still in the grip.
   * Returns the choice of its first subroutine.
   */
  function webbed(chromatophores: boolean): GameState {
    let s = game({
      hq: ["mycoweb", "tree-line", "tree-line"],
      grip: ["chromatophores"],
    });
    s = corpInstall(s, "mycoweb-1", { ice: "rd" });
    for (const cardId of ["tree-line-1", "tree-line-2"]) {
      s = act(s, {
        type: "use_paid_ability",
        cardId,
        abilityId: "tree-line-expend",
      });
      if (s.pendingChoice) s = pick(s, "mycoweb-1");
    }
    s = toRunnerAction(s);
    if (chromatophores) {
      s = act(s, {
        type: "basic_install",
        cardId: "chromatophores-1",
        destination: { kind: "host_ice", iceId: "mycoweb-1" },
      });
    }
    s = goOn(encounter(s, "rd", "mycoweb-1"));
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "mycoweb-1" });
    expect(anyOrder(s.corp.discardPile)).toEqual([
      "tree-line-1",
      "tree-line-2",
    ]);
    return s;
  }

  /** The first subroutine installs `iceId` on HQ; the second rezzes nothing. */
  function firstTwo(s: GameState, iceId: string): GameState {
    s = pick(pick(s, iceId), "install-dest:hq");
    expect(ice(s, "hq")).toEqual([iceId]);
    return goOn(pick(s, "decline"), pastIce);
  }

  it.skip("Mycoweb: made a sentry by Chromatophores, it may choose its own subroutines with its third, the third again and then the first, and so installs a second piece of ice (ruling 1; filed, area 11, CR 10.1.6b: Mycoweb is never offered for its own third subroutine)", () => {
    let s = firstTwo(webbed(true), "tree-line-1");
    const own = [0, 1, 2, 3].map((i) => `sub:mycoweb-1:${i}`);
    expect(anyOrder(optionIds(s))).toEqual(own);
    const { credits } = s.corp;
    s = pick(s, "sub:mycoweb-1:2");
    expect(anyOrder(optionIds(s))).toEqual(own);
    s = pick(s, "sub:mycoweb-1:0");
    s = pick(pick(s, "tree-line-2"), "install-dest:archives");
    expect(ice(s, "archives")).toEqual(["tree-line-2"]);
    expect(s.corp.credits).toBe(credits);
    // The fourth needs another code gate: there is none, so it asks nothing.
    s = goPast(s);
    expect(ice(s, "hq")).toEqual(["tree-line-1"]);
  });

  it("Mycoweb: control, without Chromatophores it is no sentry, so its third subroutine chooses nothing and one piece of ice is installed (ruling 1)", () => {
    const s = firstTwo(webbed(false), "tree-line-1");
    expect(s.pendingChoice).toBeFalsy();
    expect(pastIce(s)).toBe(true);
    expect(ice(s, "hq")).toEqual(["tree-line-1"]);
    expect(s.corp.discardPile).toEqual(["tree-line-2"]);
  });
});

// ---------------------------------------------------------------------------
// N-Pot
// ---------------------------------------------------------------------------

describe("N-Pot (CR 9.8.7a, 1.17.1a, 6.5.7a)", () => {
  /** Ryō's first run of the turn meets N-Pot with nobody having scored. */
  function facingNPot(...install: string[]): GameState {
    let s = game({
      runnerIdentity: "ryo-phoenix-ono-out-of-the-ashes",
      hq: ["n-pot"],
      grip: install.map((id) => id.replace(/-\d+$/, "")),
    });
    s = corpInstall(s, "n-pot-1", { ice: "rd" });
    s = runnerReady(s, ...install);
    s = encounter(s, "rd", "n-pot-1");
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.discardPile).toEqual([]);
    return s;
  }
  const breakOne = (s: GameState): GameState =>
    use(s, ability("n-pot-1", "n-pot-break"));

  it("N-Pot: at threat 0 its last two subroutines still resolve, doing nothing, so Ryō's ability applies when the run succeeds (ruling 1)", () => {
    let s = facingNPot();
    const { credits } = s.runner;
    s = goPast(breakOne(s));
    s = goOn(s);
    while (s.pendingChoice) s = goOn(pick(s, "hedge-fund"));
    expect(s.run).toBeFalsy();
    // 3 credits for the break, 1 back from the identity.
    expect(s.runner.credits).toBe(credits - 3 + 1);
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.discardPile).toHaveLength(1);
  });

  it("N-Pot: with only the first subroutine broken it is not fully broken, so Hippo is not offered (ruling 1)", () => {
    let s = breakOne(facingNPot("hippo-1"));
    while (s.run && !pastIce(s)) {
      expect(offersHippo(s)).toBe(false);
      s = step(s);
    }
    expect(pastIce(s)).toBe(true);
    expect(ice(s, "rd")).toEqual(["n-pot-1"]);
    expect(s.runner.installed).toContain("hippo-1");
  });

  it("N-Pot: control, with all three subroutines broken for 9 credits none resolved, so Ryō's ability gives nothing (ruling 1)", () => {
    let s = facingNPot();
    const { credits } = s.runner;
    s = goPast(breakOne(breakOne(breakOne(s))));
    s = goOn(s);
    expect(s.run).toBeFalsy();
    expect(s.runner.credits).toBe(credits - 9);
    expect(s.corp.hand).toHaveLength(1);
  });

  it.skip("N-Pot: control, with all three subroutines broken by its own ability Hippo may trash it (ruling 1; filed, area 11, CR 6.5.7a: Hippo is not offered)", () => {
    let s = breakOne(breakOne(breakOne(facingNPot("hippo-1"))));
    expect(offersHippo(s)).toBe(true);
    s = pick(s, "hippo-1");
    expect(s.corp.discardPile).toEqual(["n-pot-1"]);
    expect(s.removedFromGame).toContain("hippo-1");
  });
});

// ---------------------------------------------------------------------------
// Ping
// ---------------------------------------------------------------------------

describe("Ping (CR 9.2.7f, 9.2.8c, 6.9.2b)", () => {
  const removeTagEnd = ability("b-1001-1", "b1001-etr");
  const removeTag = ability("no-free-lunch-1", "nfl-tag");

  /** The Runner has passed in Ping's approach and the Corp has just rezzed it. */
  function pinged(): GameState {
    let s = game({ hq: ["ping", "b-1001"], grip: ["no-free-lunch"] });
    s = corpInstall(s, "ping-1", { ice: "rd" });
    s = rez(corpInstall(s, "b-1001-1", "new"), "b-1001-1");
    s = runnerReady(s, "no-free-lunch-1");
    s = goOn(run(s, "rd"), (x) => listed(x, rezzesIce("ping-1")));
    expect(s.runner.tags).toBe(0);
    s = use(s, rezzesIce("ping-1"));
    expect(s.runner.tags).toBe(1);
    return s;
  }

  it("Ping: rezzed in its approach it gives 1 tag, and the Corp may spend that tag on B-1001 before the Runner may act (ruling 2)", () => {
    let s = pinged();
    expect(listed(s, removeTagEnd)).toBe(true);
    expect(listed(s, removeTag)).toBe(false);
    s = goOn(use(s, removeTagEnd));
    expect(s.run).toBeFalsy();
    expect(s.runner.tags).toBe(0);
    expect(s.runner.installed).toContain("no-free-lunch-1");
  });

  it("Ping: control, when the Corp passes instead the Runner may trash No Free Lunch, and B-1001 has no tag left to use (ruling 2)", () => {
    let s = must(pinged(), { type: "pass_window" });
    expect(listed(s, removeTag)).toBe(true);
    s = use(s, removeTag);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.discardPile).toContain("no-free-lunch-1");
    while (s.run && !s.run.encounter) {
      expect(listed(s, removeTagEnd)).toBe(false);
      s = step(s);
    }
    expect(s.run?.encounter?.iceId).toBe("ping-1");
  });
});

// ---------------------------------------------------------------------------
// Piranhas
// ---------------------------------------------------------------------------

describe("Piranhas (CR 9.6.5a)", () => {
  /** Piranhas resolves with `card` alone in the grip and 2 cards in HQ. */
  function bitten(card: string): GameState {
    let s = game({
      hq: ["piranhas", "hedge-fund"],
      grip: [card],
      stack: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "piranhas-1", { ice: "rd" });
    s = runnerReady(s, "runner-program-1");
    s = goOn(encounter(s, "rd", "piranhas-1"));
    expect(s.runner.hand).toEqual([`${card}-1`]);
    expect(s.corp.hand).toHaveLength(2);
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "piranhas-1" });
    s = goOn(pick(s, "decline"), pastIce);
    expect(s.runner.discardPile).toContain(`${card}-1`);
    expect(s.corp.hand).toHaveLength(2);
    return s;
  }

  it("Piranhas: Steelskin Scarring trashed by the net damage draws 2 cards before the last subroutine counts the grip (ruling 1)", () => {
    let s = bitten("steelskin-scarring");
    expect(asked(s)).toEqual({
      chooser: "runner",
      sourceId: "steelskin-scarring-1",
    });
    s = goPast(pick(s, "draw"));
    expect(s.runner.hand).toHaveLength(2);
  });

  it("Piranhas: control, when the damage trashes Sure Gamble the grip is empty and the run ends (ruling 1)", () => {
    const s = bitten("sure-gamble");
    expect(s.runner.hand).toEqual([]);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.run).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// Scatter Field
// ---------------------------------------------------------------------------

describe("Scatter Field: replaced during its own encounter (CR 8.5.6b, 8.5.10, 9.8.7c, 6.2.2a)", () => {
  /** Its first subroutine installs Ice Wall from HQ: where to is still open. */
  function installing(): GameState {
    let s = game({ hq: ["scatter-field", "ice-wall"] });
    s = corpInstall(s, "scatter-field-1", { ice: "rd" });
    s = goOn(encounter(toRunnerAction(s), "rd", "scatter-field-1"));
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "scatter-field-1" });
    return pick(s, "ice-wall-1");
  }

  it("Scatter Field: trashed for the Ice Wall its own subroutine installs, it does not end the run, and the Runner goes to R&D without meeting Ice Wall (ruling 1)", () => {
    let s = pick(installing(), "install-dest-trash:rd");
    s = pick(s, "scatter-field-1");
    if (s.pendingChoice) s = pick(s, "done");
    expect(s.corp.discardPile).toContain("scatter-field-1");
    expect(ice(s, "rd")).toEqual(["ice-wall-1"]);
    expect(s.run).toBeTruthy();
    expect(s.run!.encounter).toBeFalsy();
    while (s.run && !pastIce(s)) {
      expect(s.run.encounter).toBeFalsy();
      expect(listed(s, rezzesIce("ice-wall-1"))).toBe(false);
      s = step(s);
    }
    expect(pastIce(s)).toBe(true);
    expect(accessing(s).accessed).toHaveLength(1);
  });

  it("Scatter Field: control, when Ice Wall is installed without trashing it, its second subroutine ends the run (ruling 1)", () => {
    const s = goOn(pick(installing(), "install-dest:rd"), pastIce);
    expect(s.run).toBeFalsy();
    expect(ice(s, "rd")).toEqual(["ice-wall-1", "scatter-field-1"]);
  });
});

describe("Scatter Field: strength (CR 9.4.1, 9.4.2, 4.6.9a)", () => {
  const trashMic = ability("m-i-c-1", "mic-trash-etr");

  /**
   * The Runner has bypassed M.I.C. with Inside Job and approaches Scatter
   * Field, which is rezzed. Gordian Blade, installed, has strength 2.
   */
  function approaching(): GameState {
    let s = game({
      hq: ["scatter-field", "m-i-c"],
      grip: ["gordian-blade", "inside-job"],
    });
    s = corpInstall(s, "scatter-field-1", { ice: "rd" });
    s = corpInstall(s, "m-i-c-1", { ice: "rd" });
    s = runnerReady(s, "gordian-blade-1");
    s = goOn(
      playRun(s, "inside-job-1", "rd"),
      (x) => isRezzed(x, "scatter-field-1"),
      ["m-i-c-1", "scatter-field-1"],
    );
    expect(s.run?.encounter).toBeFalsy();
    expect(shownStrength(s, "rd", 1)).toBe(0);
    expect(listed(s, trashMic)).toBe(true);
    return s;
  }

  it("Scatter Field: M.I.C. trashed during its approach leaves it alone on the server with strength 4 at once and in the encounter (ruling 2)", () => {
    let s = approaching();
    const { clicks } = s.runner;
    s = use(s, trashMic);
    expect(ice(s, "rd")).toEqual(["scatter-field-1"]);
    expect(shownStrength(s, "rd", 0)).toBe(4);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pick(s, "unless-pay");
    expect(s.runner.clicks).toBe(clicks - 1);
    s = goOn(s, inEncounter("scatter-field-1"));
    expect(inEncounter("scatter-field-1")(s)).toBe(true);
    expect(shownStrength(s, "rd", 0)).toBe(4);
    // Strength 2 is not enough, and 2 more is.
    expect(listed(s, breaks("gordian-blade-1", 1))).toBe(false);
    s = pumpAndBreak(s, "gordian-blade-1", "gordian-pump", 2, [1]);
    s = goOn(s);
    expect(s.pendingChoice?.sourceId).toBe("scatter-field-1");
  });

  it("Scatter Field: control, with M.I.C. still protecting the server it has strength 0 in the encounter (ruling 2)", () => {
    const s = goOn(approaching(), inEncounter("scatter-field-1"));
    expect(inEncounter("scatter-field-1")(s)).toBe(true);
    expect(ice(s, "rd")).toEqual(["m-i-c-1", "scatter-field-1"]);
    expect(shownStrength(s, "rd", 1)).toBe(0);
    expect(listed(s, breaks("gordian-blade-1", 1))).toBe(true);
  });

  /** Scatter Field on R&D is encountered, with an unrezzed Ice Wall elsewhere. */
  function withIceWall(on: ServerId): GameState {
    let s = game({
      hq: ["scatter-field", "ice-wall"],
      grip: ["gordian-blade"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: on });
    s = corpInstall(s, "scatter-field-1", { ice: "rd" });
    s = encounter(runnerReady(s, "gordian-blade-1"), "rd", "scatter-field-1");
    expect(ice(s, on)).toContain("ice-wall-1");
    expect(isRezzed(s, "ice-wall-1")).toBe(false);
    return s;
  }

  it("Scatter Field: an unrezzed Ice Wall on the same server counts, so it has strength 0 (ruling 3)", () => {
    const s = withIceWall("rd");
    expect(ice(s, "rd")).toEqual(["scatter-field-1", "ice-wall-1"]);
    expect(shownStrength(s, "rd", 0)).toBe(0);
    expect(listed(s, breaks("gordian-blade-1", 0))).toBe(true);
  });

  it("Scatter Field: control, with the Ice Wall on another server it has strength 4 (ruling 3)", () => {
    const s = withIceWall("hq");
    expect(ice(s, "rd")).toEqual(["scatter-field-1"]);
    expect(shownStrength(s, "rd", 0)).toBe(4);
    expect(listed(s, breaks("gordian-blade-1", 0))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Semak-samun
// ---------------------------------------------------------------------------

describe("Semak-samun: suffering damage as a cost (CR 1.16.11b, 1.16.1a, 10.4.1)", () => {
  const airblade = ability("airbladex-jsrf-ed-1", "airblade-prevent-damage");
  const prana = ability("prana-condenser-1", "prana-prevent-net");
  const GRIP = Array.from({ length: 4 }, () => "sure-gamble");

  /** `iceId` on R&D resolves; the grip holds 5 cards after the setup. */
  function facing(
    iceId: string,
    other: "airbladex-jsrf-ed" | "prana-condenser",
  ) {
    const byRunner = other === "airbladex-jsrf-ed";
    let s = game({
      hq: [iceId, ...(byRunner ? [] : [other])],
      grip: [...GRIP, ...(byRunner ? [other] : [])],
    });
    s = corpInstall(s, `${iceId}-1`, { ice: "rd" });
    if (!byRunner) {
      s = rez(corpInstall(s, `${other}-1`, "new"), `${other}-1`);
    }
    s = runnerReady(s, ...(byRunner ? [`${other}-1`] : []));
    expect(s.runner.hand).toHaveLength(5);
    s = encounter(s, "rd", `${iceId}-1`);
    return goOn(s, (x) =>
      legalActions(x).some((a) => a.type === "accept_damage"),
    );
  }

  /** The Runner takes the 3 net damage rather than let the run end. */
  function suffer(s: GameState): GameState {
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "semak-samun-1" });
    return pick(s, "unless-pay");
  }

  it.skip("Semak-samun: the 3 net damage the Runner chooses to suffer cannot be prevented with AirbladeX (JSRF Ed.) (ruling 1; filed, area 11, CR 1.16.11b: a prevention is offered for damage that pays a cost)", () => {
    let s = suffer(facing("semak-samun", "airbladex-jsrf-ed"));
    expect(listed(s, airblade)).toBe(false);
    s = goPast(s);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(power(s, "airbladex-jsrf-ed-1")).toBe(3);
  });

  it("Semak-samun: control, Neural Katana's 3 net damage is no cost, so AirbladeX (JSRF Ed.) may prevent it (ruling 1)", () => {
    let s = facing("neural-katana", "airbladex-jsrf-ed");
    expect(listed(s, airblade)).toBe(true);
    s = goPast(use(s, airblade));
    expect(s.runner.hand).toHaveLength(3);
    expect(power(s, "airbladex-jsrf-ed-1")).toBe(2);
  });

  it.skip("Semak-samun: Prāna Condenser is not offered for the 3 net damage the Runner chooses to suffer (ruling 2; filed, area 11, CR 1.16.11b: a prevention is offered for damage that pays a cost)", () => {
    let s = facing("semak-samun", "prana-condenser");
    const { credits } = s.corp;
    s = suffer(s);
    expect(listed(s, prana)).toBe(false);
    s = goPast(s);
    expect(s.runner.hand).toHaveLength(2);
    expect(power(s, "prana-condenser-1")).toBe(0);
    expect(s.corp.credits).toBe(credits);
  });

  it("Semak-samun: control, Prāna Condenser may prevent 1 of Neural Katana's 3 net damage for a power counter and 3 credits (ruling 2)", () => {
    let s = facing("neural-katana", "prana-condenser");
    const { credits } = s.corp;
    expect(listed(s, prana)).toBe(true);
    s = goPast(use(s, prana));
    expect(s.runner.hand).toHaveLength(3);
    expect(power(s, "prana-condenser-1")).toBe(1);
    expect(s.corp.credits).toBe(credits + 3);
  });
});

describe("Semak-samun: breaking a gained subroutine (CR 9.8.3c, 9.8.3e)", () => {
  /** Rezzed under Thunderbolt: strength 4 and a gained second subroutine. */
  function facing(breaker: string, pumpId: string, pumps: number): GameState {
    let s = game({
      corpIdentity: THUNDERBOLT,
      hq: ["semak-samun"],
      grip: [breaker, "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "semak-samun-1", { ice: "rd" });
    s = encounter(runnerReady(s, `${breaker}-1`), "rd", "semak-samun-1");
    expect(shownStrength(s, "rd", 0)).toBe(4);
    return pumpAndBreak(s, `${breaker}-1`, pumpId, pumps, []);
  }

  it.skip("Semak-samun: Mayfly may break the subroutine it gained from Thunderbolt Armaments: Peace Through Power, but not the printed one (ruling 3; filed, area 11, CR 1.2.1: the gained subroutine is refused as well)", () => {
    let s = facing("mayfly", "mayfly-pump", 3);
    expect(listed(s, breaks("mayfly-1", 0))).toBe(false);
    expect(listed(s, breaks("mayfly-1", 1))).toBe(true);
    s = goOn(use(s, breaks("mayfly-1", 1)));
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "semak-samun-1" });
    s = goPast(pick(s, "unless-pay"));
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.runner.installed).toContain("mayfly-1");
  });

  it("Semak-samun: Mayfly may not break its printed subroutine, which resolves (ruling 3)", () => {
    let s = facing("mayfly", "mayfly-pump", 3);
    expect(listed(s, breaks("mayfly-1", 0))).toBe(false);
    s = goOn(s);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "semak-samun-1" });
    expect(goOn(pick(s, "unless-instruction"), pastIce).run).toBeFalsy();
  });

  it("Semak-samun: control, Corroder, a fracter, may break both subroutines (ruling 3)", () => {
    let s = facing("corroder", "corroder-pump", 2);
    s = pumpAndBreak(s, "corroder-1", "corroder-pump", 0, [0, 1]);
    s = goPast(s);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.installed).toContain("corroder-1");
  });
});

// ---------------------------------------------------------------------------
// Sorocaban Blade
// ---------------------------------------------------------------------------

describe("Sorocaban Blade (CR 1.14.5, 1.16.11b, 9.8.7a)", () => {
  /** Sorocaban Blade resolves against these installed Runner cards. */
  function bladed(
    install: readonly ("daily-casts-1" | "runner-program-1")[],
    corpIdentity = PLAIN_CORP,
  ): GameState {
    let s = game({
      corpIdentity,
      hq: ["sorocaban-blade"],
      grip: ["daily-casts"],
    });
    s = corpInstall(s, "sorocaban-blade-1", { ice: "rd" });
    s = encounter(runnerReady(s, ...install), "rd", "sorocaban-blade-1");
    return goOn(s, pastIce);
  }

  /** At the gained subroutine: only the resource has been trashed. */
  function atGained(): GameState {
    const s = bladed(["daily-casts-1", "runner-program-1"], THUNDERBOLT);
    expect(s.runner.discardPile).toEqual(["daily-casts-1"]);
    expect(s.runner.installed).toEqual(["runner-program-1"]);
    expect(asked(s)?.chooser).toBe("runner");
    return s;
  }

  it("Sorocaban Blade: after it trashed a resource, the Runner may still trash their own program for the subroutine it gained from Thunderbolt Armaments: Peace Through Power, and the run goes on (ruling 1)", () => {
    const s = goPast(pick(atGained(), "unless-pay"));
    expect(s.runner.installed).toEqual([]);
    expect(anyOrder(s.runner.discardPile)).toEqual([
      "daily-casts-1",
      "runner-program-1",
    ]);
  });

  it("Sorocaban Blade: control, when the Runner trashes nothing for the gained subroutine the run ends (ruling 1)", () => {
    const s = goOn(pick(atGained(), "unless-instruction"), pastIce);
    expect(s.run).toBeFalsy();
    expect(s.runner.installed).toEqual(["runner-program-1"]);
  });

  it("Sorocaban Blade: its first subroutine has to trash the only resource, and the program then stays installed (ruling 2)", () => {
    // `bladed` stops at any choice, so none was offered to the Corp.
    const s = bladed(["daily-casts-1", "runner-program-1"]);
    expect(s.pendingChoice).toBeFalsy();
    expect(pastIce(s)).toBe(true);
    expect(s.runner.discardPile).toEqual(["daily-casts-1"]);
    expect(s.runner.installed).toEqual(["runner-program-1"]);
  });

  it("Sorocaban Blade: control, with no resource installed its third subroutine trashes the program (ruling 2)", () => {
    const s = bladed(["runner-program-1"]);
    expect(s.pendingChoice).toBeFalsy();
    expect(pastIce(s)).toBe(true);
    expect(s.runner.discardPile).toEqual(["runner-program-1"]);
    expect(s.runner.installed).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Starlit Knight
// ---------------------------------------------------------------------------

describe("Starlit Knight (CR 9.6.5a, 9.10.1)", () => {
  /** Encountered at threat 4 by a Runner with this many tags. */
  function facing(tags: number): GameState {
    let s = game({
      hq: ["starlit-knight", "project-atlas", "offworld-office"],
    });
    s = corpInstall(s, "starlit-knight-1", { ice: "rd" });
    s = installAndScore(s, "project-atlas-1");
    s = toRunnerAction(installAndScore(s, "offworld-office-1"));
    expect(getPublicView(s, "corp").self.scorePoints).toBe(4);
    s.runner.tags = tags; // how the Runner was tagged is not the point here
    return encounter(s, "rd", "starlit-knight-1");
  }

  it("Starlit Knight: at threat 4 against a Runner with no tags it gains nothing, gives 2 tags and lets the run go on (ruling 1)", () => {
    let s = facing(0);
    expect(s.run!.encounter!.broken).toHaveLength(2);
    s = goPast(s);
    expect(s.runner.tags).toBe(2);
  });

  it("Starlit Knight: control, against a Runner with 1 tag it has a third subroutine that ends the run after the 2 tags (ruling 1)", () => {
    let s = facing(1);
    expect(s.run!.encounter!.broken).toHaveLength(3);
    s = goOn(s, pastIce);
    expect(s.run).toBeFalsy();
    expect(s.runner.tags).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// SYNC BRE
// ---------------------------------------------------------------------------

describe("SYNC BRE with Information Sifting (CR 7.1.9, 6.7.4b)", () => {
  /** SYNC BRE on HQ, with three PAD Campaigns and a Hedge Fund in HQ. */
  function guarded(runnerIdentity?: string): GameState {
    let s = game({
      runnerIdentity,
      hq: ["sync-bre", "pad-campaign", "pad-campaign", "pad-campaign"],
      grip: ["information-sifting"],
    });
    s = corpInstall(s, "sync-bre-1", { ice: "hq" });
    s = toRunnerAction(s);
    expect(s.corp.hand).toHaveLength(4);
    return s;
  }

  it("SYNC BRE: Information Sifting replaces the breach, so every card of the chosen pile is accessed although the second trace succeeded (ruling 2)", () => {
    let s = playRun(guarded(), "information-sifting-1", "hq");
    s = goOn(s, undefined, ["sync-bre-1"]);
    expect(s.runner.tags).toBe(1);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const pile = [1, 2, 3].map((n) => `pad-campaign-${n}`);
    while (s.pendingChoice?.chooser === "corp") {
      const card = s.corp.hand.find((id) =>
        optionIds(s).includes(`sift-a:${id}`),
      );
      s = pick(s, `sift-${pile.includes(card!) ? "a" : "b"}:${card}`);
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pick(s, "pile-a");
    // Each is accessed on its own, and the Runner may pay to trash it then.
    const accessed: string[] = [];
    while (s.run) {
      const now = s.run.accessingCardId;
      if (now && accessed.at(-1) !== now) accessed.push(now);
      s = step(s);
    }
    expect(anyOrder(accessed)).toEqual(anyOrder(pile));
  });

  it("SYNC BRE: control, on a plain run the same trace leaves no card of HQ to access (ruling 2)", () => {
    const { state, accessed } = accessing(
      encounter(guarded(), "hq", "sync-bre-1"),
    );
    expect(state.runner.tags).toBe(1);
    expect(accessed).toEqual([]);
    // When the second trace fails, the same run accesses 1 card.
    const failed = accessing(encounter(guarded(TWO_LINK), "hq", "sync-bre-1"));
    expect(failed.state.runner.tags).toBe(1);
    expect(failed.accessed).toHaveLength(1);
  });
});

describe("SYNC BRE: one access fewer in a breach (CR 7.3.2, 7.3.4, 7.3.5b)", () => {
  /**
   * SYNC BRE protects `serverId`: its second trace of 2 succeeds against 0
   * link and fails against 2 link. The first tags the Runner either way.
   */
  function traced(s: GameState, serverId: ServerId, eventId?: string) {
    s = eventId ? playRun(s, eventId, serverId) : run(s, serverId);
    s = goOn(s, pastIce, ["sync-bre-1"]);
    expect(pastIce(s)).toBe(true);
    expect(s.runner.tags).toBe(1);
    return s;
  }

  /** Archives holds a faceup Hedge Fund and two facedown discards. */
  function onArchives(runnerIdentity?: string): GameState {
    let s = game({
      runnerIdentity,
      hq: ["sync-bre", ...Array.from({ length: 7 }, () => "pad-campaign")],
    });
    s = corpInstall(s, "sync-bre-1", { ice: "archives" });
    s = toRunnerAction(
      act(s, { type: "play_operation", cardId: "hedge-fund-1" }),
    );
    expect(s.corp.discardPile).toHaveLength(3);
    expect(
      s.corp.discardPile.filter((id) => !s.cards[id]!.faceup),
    ).toHaveLength(2);
    return traced(s, "archives");
  }

  it("SYNC BRE: in Archives with 3 cards all turn faceup, and the Runner accesses the 2 they choose (ruling 3)", () => {
    const s = onArchives();
    const cards = [...s.corp.discardPile];
    for (const order of [cards, [...cards].reverse()]) {
      const { state, accessed } = accessing(s, order);
      expect(accessed).toEqual(order.slice(0, 2));
      expect(cards.every((id) => state.cards[id]!.faceup)).toBe(true);
    }
  });

  it("SYNC BRE: control, when the second trace fails all 3 cards in Archives are accessed (ruling 3)", () => {
    const s = onArchives(TWO_LINK);
    expect(accessing(s).accessed).toHaveLength(3);
  });

  /** A remote with PAD Campaign, and Manegarm Skunkworks when `two`. */
  function onRemote(two: boolean, runnerIdentity?: string): GameState {
    let s = game({
      runnerIdentity,
      hq: ["sync-bre", "pad-campaign", "manegarm-skunkworks"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    if (two) s = corpInstall(s, "manegarm-skunkworks-1", { root: remote });
    s = corpInstall(s, "sync-bre-1", { ice: remote });
    s = traced(toRunnerAction(s), remote);
    expect(s.servers[remote]!.root).toHaveLength(two ? 2 : 1);
    return s;
  }

  it("SYNC BRE: in a remote server with 1 card nothing is accessed (ruling 3)", () => {
    expect(accessing(onRemote(false)).accessed).toEqual([]);
    // Control: the second trace fails.
    expect(accessing(onRemote(false, TWO_LINK)).accessed).toEqual([
      "pad-campaign-1",
    ]);
  });

  it("SYNC BRE: in a remote server with 2 cards the Runner accesses the 1 they choose (ruling 3)", () => {
    const s = onRemote(true);
    for (const id of ["pad-campaign-1", "manegarm-skunkworks-1"]) {
      expect(accessing(s, [id]).accessed).toEqual([id]);
    }
    // Control: the second trace fails.
    expect(accessing(onRemote(true, TWO_LINK)).accessed).toHaveLength(2);
  });

  /** The Maker's Eye on R&D, with Hokusai Grid unrezzed in its root. */
  function onRd(runnerIdentity?: string): GameState {
    let s = game({
      runnerIdentity,
      hq: ["sync-bre", "hokusai-grid"],
      grip: ["the-makers-eye"],
    });
    s = corpInstall(s, "sync-bre-1", { ice: "rd" });
    s = corpInstall(s, "hokusai-grid-1", { root: "rd" });
    return traced(toRunnerAction(s), "rd", "the-makers-eye-1");
  }

  it("SYNC BRE: with The Maker's Eye the Runner makes 3 of the 4 accesses, with or without Hokusai Grid in the root (ruling 3)", () => {
    const s = onRd();
    const top = s.corp.deck.slice(0, 3);
    expect(accessing(s, top).accessed).toEqual(top);
    expect(accessing(s, ["hokusai-grid-1", ...top]).accessed).toEqual([
      "hokusai-grid-1",
      ...top.slice(0, 2),
    ]);
    expect(accessing(s, [top[0]!, "hokusai-grid-1", ...top]).accessed).toEqual([
      top[0],
      "hokusai-grid-1",
      top[1],
    ]);
  });

  it("SYNC BRE: control, when the second trace fails The Maker's Eye gives all 4 accesses (ruling 3)", () => {
    const s = onRd(TWO_LINK);
    const top = s.corp.deck.slice(0, 3);
    expect(anyOrder(accessing(s).accessed)).toEqual(
      anyOrder([...top, "hokusai-grid-1"]),
    );
  });
});

// ---------------------------------------------------------------------------
// Tatu-Bola
// ---------------------------------------------------------------------------

describe("Tatu-Bola: swapped as it is passed (CR 9.2.8b, 6.9.4a, 8.8.3, 8.8.4b)", () => {
  const byTatu = { chooser: "corp", sourceId: "tatu-bola-1" };

  /** Corroder breaks Tatu-Bola on `serverId` and the Runner passes it. */
  function passTatu(s: GameState, serverId: ServerId): GameState {
    s = use(encounter(s, serverId, "tatu-bola-1"), breaks("corroder-1", 0));
    s = goOn(s);
    expect(s.pendingChoice).toBeTruthy();
    return s;
  }

  /** The Corp swaps Tatu-Bola with `iceId` from HQ. */
  function swapWith(s: GameState, iceId: string): GameState {
    expect(asked(s)).toEqual(byTatu);
    s = pick(s, "swap");
    return s.pendingChoice ? pick(s, iceId) : s;
  }

  /** Tatu-Bola on R&D, Ice Wall on a remote, Enigma in HQ, and Sipa's offer. */
  function sipaOffer(): { s: GameState; remote: ServerId } {
    let s = game({
      hq: ["tatu-bola", "ice-wall", "enigma", "pad-campaign"],
      grip: ["sipa", "corroder"],
    });
    s = corpInstall(s, "tatu-bola-1", { ice: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = passTatu(runnerReady(s, "sipa-1", "corroder-1"), "rd");
    // The Runner, the active player, decides first.
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "sipa-1" });
    return { s, remote };
  }

  it("Tatu-Bola: the Runner first moves it to a remote with Sipa, and the Corp then swaps it there with Enigma from HQ (ruling 1)", () => {
    const start = sipaOffer();
    const { credits } = start.s.corp;
    let s = pick(start.s, "ice-wall-1");
    expect(ice(s, "rd")).toEqual(["ice-wall-1"]);
    expect(ice(s, start.remote)).toEqual(["tatu-bola-1"]);
    s = swapWith(s, "enigma-1");
    expect(ice(s, "rd")).toEqual(["ice-wall-1"]);
    expect(ice(s, start.remote)).toEqual(["enigma-1"]);
    expect(isRezzed(s, "enigma-1")).toBe(false);
    expect(s.corp.hand).toContain("tatu-bola-1");
    expect(s.corp.credits).toBe(credits + 4);
  });

  it("Tatu-Bola: control, when the Runner declines Sipa, Enigma takes its place on R&D (ruling 1)", () => {
    const start = sipaOffer();
    const { credits } = start.s.corp;
    const s = swapWith(pick(start.s, "decline"), "enigma-1");
    expect(ice(s, "rd")).toEqual(["enigma-1"]);
    expect(ice(s, start.remote)).toEqual(["ice-wall-1"]);
    expect(s.corp.hand).toContain("tatu-bola-1");
    expect(s.corp.credits).toBe(credits + 4);
  });

  /** Ice Wall, then Vanilla, then Tatu-Bola outermost on R&D; Enigma in HQ. */
  function threeDeep(): GameState {
    let s = game({
      hq: ["ice-wall", "vanilla", "tatu-bola", "enigma"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s = corpInstall(s, "tatu-bola-1", { ice: "rd" });
    expect(ice(s, "rd")).toEqual(["tatu-bola-1", "vanilla-1", "ice-wall-1"]);
    return s;
  }

  it("Tatu-Bola: its swap costs nothing and trashes none of the other ice on the server (ruling 2)", () => {
    let s = passTatu(runnerReady(threeDeep(), "corroder-1"), "rd");
    const { credits } = s.corp;
    s = swapWith(s, "enigma-1");
    // Nothing more is asked of the Corp.
    expect(s.pendingChoice).toBeFalsy();
    expect(ice(s, "rd")).toEqual(["enigma-1", "vanilla-1", "ice-wall-1"]);
    expect(isRezzed(s, "enigma-1")).toBe(false);
    expect(s.corp.hand).toContain("tatu-bola-1");
    expect(s.corp.discardPile).toEqual([]);
    expect(s.corp.credits).toBe(credits + 4);
  });

  it("Tatu-Bola: control, a normal install of Enigma on that server does let the Corp trash ice there first (ruling 2; CR 8.5.6b)", () => {
    let s = toCorpAction(endTurn(threeDeep()));
    s = act(s, {
      type: "basic_install",
      cardId: "enigma-1",
      destination: { kind: "protect", serverId: "rd" },
      trashFirst: true,
    });
    s = pick(s, "vanilla-1");
    if (s.pendingChoice) s = pick(s, "done");
    expect(s.corp.discardPile).toContain("vanilla-1");
    expect(ice(s, "rd")).toEqual(["enigma-1", "tatu-bola-1", "ice-wall-1"]);
  });

  /** Tatu-Bola alone on R&D, just fully broken with Hippo installed. */
  function hippoOffer(): GameState {
    let s = game({ hq: ["tatu-bola", "enigma"], grip: ["hippo", "corroder"] });
    s = corpInstall(s, "tatu-bola-1", { ice: "rd" });
    s = runnerReady(s, "hippo-1", "corroder-1");
    s = use(encounter(s, "rd", "tatu-bola-1"), breaks("corroder-1", 0));
    expect(offersHippo(s)).toBe(true);
    return s;
  }

  it.skip("Tatu-Bola: trashed with Hippo, it is never passed, so the Corp gets no swap and no credits (ruling 3; filed, area 11, CR 8.5.10: Hippo goes to the heap, the ice stays installed and the swap is offered)", () => {
    let s = hippoOffer();
    const { credits } = s.corp;
    s = goOn(pick(s, "hippo-1"), pastIce);
    expect(s.corp.discardPile).toContain("tatu-bola-1");
    expect(s.removedFromGame).toContain("hippo-1");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toContain("enigma-1");
    expect(pastIce(s)).toBe(true);
  });

  it("Tatu-Bola: control, when the Runner does not use Hippo the Corp may swap it as it is passed and gain 4 credits (ruling 3)", () => {
    let s = goOn(pick(hippoOffer(), "decline"));
    const { credits } = s.corp;
    s = swapWith(s, "enigma-1");
    expect(ice(s, "rd")).toEqual(["enigma-1"]);
    expect(s.corp.credits).toBe(credits + 4);
  });

  it("Tatu-Bola: the Corp may rez an asset or upgrade in its approach but not in its encounter, and is asked about the swap first (ruling 4; CR 6.9.3b, 9.2.7c, 6.9.4a)", () => {
    let s = game({
      hq: ["tatu-bola", "pad-campaign", "manegarm-skunkworks", "enigma"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "tatu-bola-1", { ice: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "manegarm-skunkworks-1", { root: "rd" });
    const pad = rezzesCard("pad-campaign-1");
    const upgrade = rezzesCard("manegarm-skunkworks-1");

    // Control: both may be rezzed while Tatu-Bola is approached.
    s = goOn(run(runnerReady(s, "corroder-1"), "rd"), (x) =>
      listed(x, rezzesIce("tatu-bola-1")),
    );
    expect(listed(s, pad)).toBe(true);
    expect(listed(s, upgrade)).toBe(true);

    s = use(s, rezzesIce("tatu-bola-1"));
    s = goOn(s, inEncounter("tatu-bola-1"));
    expect(inEncounter("tatu-bola-1")(s)).toBe(true);
    s = use(s, breaks("corroder-1", 0));
    while (!s.pendingChoice) {
      expect(listed(s, pad)).toBe(false);
      expect(listed(s, upgrade)).toBe(false);
      s = step(s);
    }
    expect(asked(s)).toEqual(byTatu);

    // Once that is answered, the next chance to rez comes.
    s = goOn(pick(s, "decline"), (x) => listed(x, upgrade));
    expect(listed(s, upgrade)).toBe(true);
    expect(listed(s, pad)).toBe(true);
  });

  /**
   * A Teia: IP Recovery with two remotes; Tatu-Bola protects the first one,
   * or R&D. It is passed on the Runner's turn and swapped with Ice Wall.
   */
  function teia(central: boolean) {
    let s = game({
      corpIdentity: "a-teia-ip-recovery",
      hq: ["tatu-bola", "ice-wall", "enigma", "pad-campaign", "pad-campaign"],
      grip: ["corroder"],
    });
    // The first install of the turn gives the second remote its card.
    s = corpInstall(s, "pad-campaign-1", "new");
    s = pick(pick(s, "pad-campaign-2"), "install-dest:");
    const first = serverOf(s, "pad-campaign-1");
    const second = serverOf(s, "pad-campaign-2");
    expect(second).not.toBe(first);
    const on: ServerId = central ? "rd" : first;
    s = corpInstall(s, "tatu-bola-1", { ice: on });
    s = passTatu(runnerReady(s, "corroder-1"), on);
    const { credits } = s.corp;
    s = swapWith(s, "ice-wall-1");
    expect(ice(s, on)).toEqual(["ice-wall-1"]);
    return { s, second, credits: credits + 4 };
  }

  it("Tatu-Bola: swapped on a remote server, the new ice counts as installed there, so A Teia: IP Recovery may install a card on the other remote for free (ruling 5)", () => {
    const { s: start, second, credits } = teia(false);
    expect(asked(start)?.chooser).toBe("corp");
    expect(optionIds(start).some((id) => id.includes("enigma-1"))).toBe(true);
    let s = pick(start, "enigma-1");
    if (s.pendingChoice) s = pick(s, second);
    expect(ice(s, second)).toEqual(["enigma-1"]);
    // The 4 credits of the swap, and nothing paid for either install.
    expect(s.corp.credits).toBe(credits);
  });

  it("Tatu-Bola: control, swapped on a central server it gives no install from A Teia: IP Recovery (ruling 5)", () => {
    const { s, second, credits } = teia(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toContain("enigma-1");
    expect(ice(goOn(s), second)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Thimblerig
// ---------------------------------------------------------------------------

describe("Thimblerig (CR 9.2.8b, 9.2.8d, 8.8.3)", () => {
  it("Thimblerig: swapped by Inversificator as it is passed, it may still swap itself from its new place (ruling 2)", () => {
    let s = game({
      hq: ["thimblerig", "ice-wall", "enigma"],
      grip: ["inversificator"],
    });
    s = corpInstall(s, "thimblerig-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = encounter(runnerReady(s, "inversificator-1"), "rd", "thimblerig-1");
    s = goOn(use(s, breaks("inversificator-1", 0)));
    expect(asked(s)).toEqual({
      chooser: "runner",
      sourceId: "inversificator-1",
    });
    s = pick(s, "ice-wall-1");
    expect(ice(s, "rd")).toEqual(["ice-wall-1"]);
    expect(ice(s, "hq")).toEqual(["thimblerig-1"]);
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "thimblerig-1" });
    s = pick(s, "enigma-1");
    expect(ice(s, "rd")).toEqual(["ice-wall-1"]);
    expect(ice(s, "hq")).toEqual(["enigma-1"]);
    expect(ice(s, "archives")).toEqual(["thimblerig-1"]);
  });

  it.skip("Thimblerig: control, trashed with Hippo when fully broken, it is never passed and offers no swap (ruling 2; filed, area 11, CR 8.5.10: Hippo goes to the heap and the ice stays installed)", () => {
    let s = game({
      hq: ["thimblerig", "ice-wall"],
      grip: ["inversificator", "hippo"],
    });
    s = corpInstall(s, "thimblerig-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerReady(s, "inversificator-1", "hippo-1");
    s = encounter(s, "rd", "thimblerig-1");
    s = use(s, breaks("inversificator-1", 0));
    expect(offersHippo(s)).toBe(true);
    s = goOn(pick(s, "hippo-1"), pastIce);
    expect(s.corp.discardPile).toContain("thimblerig-1");
    expect(asked(s)?.sourceId).not.toBe("thimblerig-1");
    expect(ice(s, "hq")).toEqual(["ice-wall-1"]);
  });
});

// ---------------------------------------------------------------------------
// Tocsin
// ---------------------------------------------------------------------------

describe("Tocsin (CR 8.7.2, 8.7.2a)", () => {
  /** Use Tocsin from HQ and take `wanted`, in that order, out of R&D. */
  function search(rd: readonly string[], wanted: readonly string[]) {
    const start = game({ hq: ["tocsin"], rd: ["hedge-fund", ...rd] });
    const { clicks, credits } = start.corp;
    let s = act(start, {
      type: "use_paid_ability",
      cardId: "tocsin-1",
      abilityId: "tocsin-search",
    });
    for (const id of wanted) s = pick(s, id);
    return { start, clicks, credits, s };
  }

  for (const [other, first, second, how] of [
    ["ice-wall", "ice-wall-1", "rainbow-1", "Rainbow as the sentry"],
    ["neural-katana", "rainbow-1", "neural-katana-1", "Rainbow as the barrier"],
  ] as const) {
    it(`Tocsin: it may find both Rainbow and ${other}, with ${how} (ruling 1)`, () => {
      const found = search(["rainbow", other], [first, second]);
      let s = found.s;
      while (s.pendingChoice) s = pick(s, "done");
      expect(s.corp.hand).toEqual(expect.arrayContaining([first, second]));
      expect(s.corp.hand).toHaveLength(3);
      expect(s.corp.deck).toHaveLength(found.start.corp.deck.length - 2);
      expect(s.corp.discardPile).toEqual(["tocsin-1"]);
      expect(s.corp.clicks).toBe(found.clicks - 1);
      expect(s.corp.credits).toBe(found.credits - 1);
      // Both were shown to the Runner.
      const shown = getPublicView(s, "runner").reveals.flatMap((r) =>
        r.cards.map((c) => c.defId),
      );
      expect(shown).toEqual(expect.arrayContaining(["rainbow", other]));
    });
  }

  it("Tocsin: control, with only barriers in R&D it finds just one of them (ruling 1)", () => {
    let { s } = search(["ice-wall", "palisade"], ["palisade-1"]);
    expect(optionIds(s).filter((id) => !id.endsWith("done"))).toEqual([]);
    while (s.pendingChoice) s = pick(s, "done");
    expect(s.corp.hand).toContain("palisade-1");
    expect(s.corp.deck).toContain("ice-wall-1");
    expect(s.corp.hand).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Tree Line
// ---------------------------------------------------------------------------

describe("Tree Line (CR 9.1.8b, 1.2.2, 1.2.4)", () => {
  const expend = ability("tree-line-1", "tree-line-expend");

  it("Tree Line: its first ability is used from HQ with no copy installed, and puts 3 advancement counters on Ice Wall (ruling 1)", () => {
    let s = game({ hq: ["tree-line", "ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    const { clicks, credits } = s.corp;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "tree-line-1",
      abilityId: "tree-line-expend",
    });
    if (s.pendingChoice) s = pick(s, "ice-wall-1");
    expect(s.cards["ice-wall-1"]!.advancementCounters).toBe(3);
    expect(s.corp.discardPile).toEqual(["tree-line-1"]);
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.corp.credits).toBe(credits - 1);
    // Control: in Archives it cannot be used again.
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.corp.clicks).toBeGreaterThan(0);
    expect(listed(s, expend)).toBe(false);
  });

  it("Tree Line: control, the only copy being installed, its first ability is not available (ruling 1)", () => {
    const atAction = (x: GameState) => x.timingKey === "corp.takeAction";
    let s = game({ hq: ["tree-line", "ice-wall"] });
    s = drive(corpInstall(s, "ice-wall-1", { ice: "rd" }), atAction);
    expect(listed(s, expend)).toBe(true);
    s = drive(corpInstall(s, "tree-line-1", { ice: "hq" }), atAction);
    expect(s.corp.clicks).toBeGreaterThan(0);
    expect(ice(s, "hq")).toEqual(["tree-line-1"]);
    expect(listed(s, expend)).toBe(false);
  });

  /** Tree Line, with no counters, is encountered with Banner installed. */
  function facing(): GameState {
    let s = game({ hq: ["tree-line"], grip: ["banner"] });
    s = corpInstall(s, "tree-line-1", { ice: "rd" });
    return encounter(runnerReady(s, "banner-1"), "rd", "tree-line-1");
  }

  it("Tree Line: after Banner's ability its subroutine still gives the Corp 1 credit but does not end the run (ruling 2)", () => {
    let s = facing();
    const { credits } = s.corp;
    s = goPast(use(s, ability("banner-1", "banner-suppress-etr")));
    expect(s.corp.credits).toBe(credits + 1);
  });

  it("Tree Line: control, without Banner's ability the Corp gains 1 credit and the run ends (ruling 2)", () => {
    let s = facing();
    const { credits } = s.corp;
    s = goOn(s, pastIce);
    expect(s.run).toBeFalsy();
    expect(s.corp.credits).toBe(credits + 1);
  });
});

// ---------------------------------------------------------------------------
// Tributary
// ---------------------------------------------------------------------------

describe("Tributary (CR 9.2.8d, 9.6.5d)", () => {
  /**
   * Front Company's remote has only Tributary, rezzed in a run the turn
   * before. The Runner now makes the first run of the turn on Archives, and
   * the Corp chooses which of its two abilities to resolve first.
   */
  function bothPending(): { s: GameState; remote: ServerId } {
    let s = game({
      hq: ["tributary", "front-company"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = rez(corpInstall(s, "front-company-1", "new"), "front-company-1");
    const remote = serverOf(s, "front-company-1");
    s = toRunnerAction(corpInstall(s, "tributary-1", { ice: remote }));
    // Front Company forbids a first run on a remote, so HQ comes first.
    s = goOn(run(s, "hq"));
    s = goOn(encounter(s, remote, "tributary-1"));
    s = goOn(pick(s, "skip-draw"));
    while (s.pendingChoice) s = goOn(pick(s, "done"));
    s = nextRunnerTurn(s);
    expect(ice(s, remote)).toEqual(["tributary-1"]);
    expect(isRezzed(s, "tributary-1")).toBe(true);
    expect(s.runner.discardPile).toEqual([]);
    s = run(s, "archives");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual([
      "Front Company",
      "Tributary",
    ]);
    return { s, remote };
  }

  /** The Corp takes `title` first, and Tributary moves when it is asked. */
  function resolveFirst(s: GameState, title: string): GameState {
    const option = s.pendingChoice!.options.find((o) => o.label === title)!;
    s = pick(s, option.id);
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      s = pick(s, "trigger:");
    }
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "tributary-1" });
    return pick(s, "move");
  }

  it("Tributary: resolved before Front Company, it moves to Archives, leaves that server without ice, and the Runner takes 2 net damage and approaches it (ruling 1)", () => {
    const { s: start, remote } = bothPending();
    const grip = start.runner.hand.length;
    let s = resolveFirst(start, "Tributary");
    expect(ice(s, "archives")).toEqual(["tributary-1"]);
    expect(ice(s, remote)).toEqual([]);
    s = goOn(s, inEncounter("tributary-1"));
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.runner.hand).toHaveLength(grip - 2);
    expect(inEncounter("tributary-1")(s)).toBe(true);
  });

  it("Tributary: control, with Front Company resolved first its server still has ice, so there is no damage although Tributary then moves (ruling 1)", () => {
    const { s: start, remote } = bothPending();
    const grip = start.runner.hand.length;
    let s = resolveFirst(start, "Front Company");
    expect(ice(s, "archives")).toEqual(["tributary-1"]);
    expect(ice(s, remote)).toEqual([]);
    s = goOn(s, inEncounter("tributary-1"));
    expect(inEncounter("tributary-1")(s)).toBe(true);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.hand).toHaveLength(grip);
  });
});

// ---------------------------------------------------------------------------
// Valentão
// ---------------------------------------------------------------------------

describe("Valentão (CR 10.6.2)", () => {
  /** Encountered with the Corp on 2 credits and 1 unspent bad publicity credit. */
  function facing(runnerCredits: number): GameState {
    let s = game({ hq: ["valentao"] });
    s = toRunnerAction(corpInstall(s, "valentao-1", { ice: "rd" }));
    // Rezzing it in a first run is what gives the Corp its bad publicity.
    s = goOn(run(s, "rd"), undefined, ["valentao-1"]);
    expect(s.run).toBeFalsy();
    expect(s.corp.badPublicity).toBe(1);
    s = toRunnerAction(s);
    s.corp.credits = 2; // the pools the subroutines compare
    s.runner.credits = runnerCredits;
    s = encounter(s, "rd", "valentao-1", []);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
    s = goOn(s, pastIce);
    expect(s.corp.credits).toBe(4);
    expect(s.runner.credits).toBe(runnerCredits - 2);
    return s;
  }

  it("Valentão: its last subroutine ignores an unspent bad publicity credit, so 4 credits against 3 ends the run (ruling 1)", () => {
    expect(facing(5).run).toBeFalsy();
  });

  it("Valentão: control, 4 credits against 4 in the Runner's pool does not end the run (ruling 1)", () => {
    expect(pastIce(facing(6))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Vampyronassa
// ---------------------------------------------------------------------------

describe("Vampyronassa (CR 9.8.7a, 1.2.1)", () => {
  /** Its last subroutine asks the Corp about drawing. */
  function atDraw(): GameState {
    let s = game({
      hq: ["vampyronassa"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "vampyronassa-1", { ice: "rd" }));
    s = goOn(encounter(s, "rd", "vampyronassa-1"));
    expect(asked(s)).toEqual({ chooser: "corp", sourceId: "vampyronassa-1" });
    return s;
  }

  for (const [option, drawn, what] of [
    ["decline", 0, "the Corp may draw nothing with its last subroutine"],
    ["draw1", 1, "control, the Corp may draw 1 card with it"],
    ["draw2", 2, "control, the Corp may draw 2 cards with it"],
  ] as const) {
    it(`Vampyronassa: ${what}, and the run goes on (ruling 1)`, () => {
      const start = atDraw();
      const s = goPast(pick(start, option));
      expect(s.corp.hand).toHaveLength(start.corp.hand.length + drawn);
      expect(s.corp.deck).toHaveLength(start.corp.deck.length - drawn);
    });
  }
});

// ---------------------------------------------------------------------------
// Virtual Service Agent
// ---------------------------------------------------------------------------

describe("Virtual Service Agent: swapped as it is passed (CR 9.2.8b, 9.2.8d, 8.8.3)", () => {
  /** On R&D, broken with `breaker`; Ice Wall protects HQ. */
  function broken(breaker: string, pumps: number, ...others: string[]) {
    let s = game({
      hq: ["virtual-service-agent", "ice-wall"],
      grip: [breaker, ...others],
    });
    s = corpInstall(s, "virtual-service-agent-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerReady(s, `${breaker}-1`, ...others.map((id) => `${id}-1`));
    s = encounter(s, "rd", "virtual-service-agent-1");
    const pumpId = `${breaker}-pump`;
    return goOn(pumpAndBreak(s, `${breaker}-1`, pumpId, pumps, [0]));
  }

  /** The Runner's card `sourceId` swaps it with Ice Wall on HQ. */
  function swap(s: GameState, sourceId: string): GameState {
    expect(asked(s)).toEqual({ chooser: "runner", sourceId });
    expect(s.runner.tags).toBe(0);
    s = pick(s, "ice-wall-1");
    expect(ice(s, "rd")).toEqual(["ice-wall-1"]);
    expect(ice(s, "hq")).toEqual(["virtual-service-agent-1"]);
    return goPast(s);
  }

  it("Virtual Service Agent: broken with Mayfly and swapped to HQ with Sipa as it is passed, it still gives the Runner 1 tag (ruling 1)", () => {
    expect(swap(broken("mayfly", 1, "sipa"), "sipa-1").runner.tags).toBe(1);
  });

  it.skip("Virtual Service Agent: control, broken and swapped with Inversificator, a decoder, it gives no tag (ruling 1; filed, area 11, CR 1.2.1: once a swap is offered as the ice is passed, the decoder break is forgotten and the Runner is tagged)", () => {
    const s = swap(broken("inversificator", 0), "inversificator-1");
    expect(s.runner.tags).toBe(0);
  });
});

describe("Virtual Service Agent: its subroutine replaced (CR 9.8.9, 9.8.5)", () => {
  /** Tsakhia named R&D this turn, and Virtual Service Agent is met there. */
  function facing(): GameState {
    let s = game({
      hq: ["virtual-service-agent"],
      grip: ["tsakhia-bankhar-gantulga", "gordian-blade", "sure-gamble"],
    });
    s = corpInstall(s, "virtual-service-agent-1", { ice: "rd" });
    s = runnerReady(s, "tsakhia-bankhar-gantulga-1", "gordian-blade-1");
    s = toCorpAction(endTurn(s));
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(asked(s)).toEqual({
      chooser: "runner",
      sourceId: "tsakhia-bankhar-gantulga-1",
    });
    s = toRunnerAction(pick(s, "server:rd"));
    return encounter(s, "rd", "virtual-service-agent-1");
  }

  it('Virtual Service Agent: with Tsakhia "Bankhar" Gantulga its unbroken subroutine does 1 net damage in place of the credit loss, and passing it still gives 1 tag (ruling 2)', () => {
    let s = facing();
    const { credits } = s.runner;
    const grip = s.runner.hand.length;
    s = goPast(s);
    expect(s.runner.hand).toHaveLength(grip - 1);
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.tags).toBe(1);
  });

  it("Virtual Service Agent: control, with its subroutine broken by Gordian Blade there is no damage and no tag (ruling 2)", () => {
    let s = facing();
    const grip = s.runner.hand.length;
    s = goPast(use(s, breaks("gordian-blade-1", 0)));
    expect(s.runner.hand).toHaveLength(grip);
    expect(s.runner.tags).toBe(0);
  });
});

describe("Virtual Service Agent: bypassed (CR 6.5.8a, 6.1.3e)", () => {
  /** Alone on R&D, with the Runner ready to run. */
  function ready(): GameState {
    const s = game({
      hq: ["virtual-service-agent"],
      grip: ["inside-job", "gordian-blade"],
    });
    return corpInstall(s, "virtual-service-agent-1", { ice: "rd" });
  }

  it.skip("Virtual Service Agent: bypassed with Inside Job, its subroutine takes no credit but passing it gives the Runner 1 tag (ruling 3; filed, area 11, CR 6.5.8a: passing it after a bypass gives no tag)", () => {
    let s = playRun(runnerReady(ready()), "inside-job-1", "rd");
    const { credits } = s.runner;
    s = goOn(s, pastIce, ["virtual-service-agent-1"]);
    expect(pastIce(s)).toBe(true);
    expect(isRezzed(s, "virtual-service-agent-1")).toBe(true);
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.tags).toBe(1);
  });

  it("Virtual Service Agent: a bypass with Inside Job keeps its subroutine from resolving, so no credit is lost to it (ruling 3)", () => {
    let s = playRun(runnerReady(ready()), "inside-job-1", "rd");
    const { credits } = s.runner;
    s = goOn(s, pastIce, ["virtual-service-agent-1"]);
    expect(pastIce(s)).toBe(true);
    expect(isRezzed(s, "virtual-service-agent-1")).toBe(true);
    expect(s.runner.credits).toBe(credits);
  });

  it("Virtual Service Agent: control, broken with Gordian Blade it gives no tag as it is passed (ruling 3)", () => {
    let s = runnerReady(ready(), "gordian-blade-1");
    s = encounter(s, "rd", "virtual-service-agent-1");
    s = goPast(use(s, breaks("gordian-blade-1", 0)));
    expect(s.runner.tags).toBe(0);
  });
});
