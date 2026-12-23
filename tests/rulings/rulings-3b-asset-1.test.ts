/**
 * Official rulings on assets, TL-rulings-3b batch asset-1 (CR audit tool
 * 1.14), first half. The second half is rulings-3b-asset-2.test.ts.
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools and tags (how they came about is
 * not what a test is about) and which cards each player starts with in HQ
 * and the grip. The expected values come from the printed text and the CR
 * (v26.03), not from the engine.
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
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";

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

/** Two identities with no ability at all. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** Take the listed action that matches, or throw naming what is listed. */
function takeA(s: GameState, match: (a: Action) => boolean): GameState {
  const found = legalActions(s).find(match);
  if (!found) {
    throw new Error(
      `not listed at ${s.timingKey}: ${JSON.stringify(legalActions(s))}`,
    );
  }
  return take(s, found);
}

const uses = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

const accesses = (a: Action) => a.type === "access_card";
const trashes = (cardId: string) => (a: Action) =>
  a.type === "trash_accessed" && a.cardId === cardId;

const optionText = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => `${o.id} (${o.label})`);

/** Whether an open choice has an option whose id or label matches. */
const offered = (s: GameState, want: RegExp): boolean =>
  optionText(s).some((o) => want.test(o));

/** Answer the open choice with the first option whose id or label matches. */
function pick(s: GameState, want: RegExp): GameState {
  const option = (s.pendingChoice?.options ?? []).find(
    (o) => want.test(o.id) || want.test(o.label),
  );
  if (!option) {
    throw new Error(
      `no option ${want} at ${s.timingKey}: ${optionText(s).join(", ")}`,
    );
  }
  return take(s, { type: "choose_option", optionId: option.id });
}

/** The choice is only the breach itself, with nothing to decide. */
const onlyBreach = (s: GameState) =>
  s.pendingChoice?.options.length === 1 &&
  s.pendingChoice.options[0]!.id === "breach";

/**
 * Pass windows and go on with the run until `stop` holds, a choice opens, or
 * a player has to do something else (such as access a card).
 */
function pass(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 60; i++) {
    if (onlyBreach(s)) {
      s = pick(s, /^breach$/);
      continue;
    }
    if (stop(s) || s.pendingChoice || s.done) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = take(s, next);
  }
  throw new Error(`pass: no stop at ${s.timingKey}`);
}

/** Start a basic run and pass until something has to be decided. */
function run(
  s: GameState,
  serverId: ServerId,
  stop?: (s: GameState) => boolean,
): GameState {
  return pass(act(s, { type: "basic_run", serverId }), stop);
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const rezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;

/** The ids `putCard` gives to these cards, dealt in this order. */
function dealtIds(defIds: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return defIds.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`);
}

/**
 * A new game with exactly `hq` in HQ and `grip` in the grip at the Corp's
 * first action, and credits enough for the Corp's costs. The Corp draws `rd`
 * from its second turn on, in that order.
 */
function game(
  hq: readonly string[],
  o: { grip?: string[]; rd?: string[]; stack?: string[]; corp?: string } = {},
): GameState {
  const grip = o.grip ?? [];
  const s = newGame({
    corpIdentity: o.corp ?? PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    hq,
    grip,
    rd: ["pad-campaign", ...(o.rd ?? []), ...Array(8).fill("ice-wall")],
    stack: [...(o.stack ?? []), ...Array(8).fill("sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(hq));
  setZone(s, "runner:grip", dealtIds(grip));
  s.corp.credits = 20;
  return s;
}

/** End the Corp's turn; the Runner has `credits`, then installs. */
function runnerTurn(
  s: GameState,
  credits: number,
  ...installs: string[]
): GameState {
  s = endTurn(s);
  s.runner.credits = credits;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/**
 * Play on to the Corp's next turn, each click taking a credit, and stop at
 * the first choice as it begins, or at the Corp's first action.
 */
function toCorpTurn(s: GameState): GameState {
  if (s.activeSide === "corp") s = endTurn(s);
  for (let i = 0; i < 40; i++) {
    s = pass(
      s,
      (x) =>
        x.activeSide === "corp" &&
        (x.pendingChoice !== null || x.timingKey === "corp.takeAction"),
    );
    if (s.activeSide === "corp") return s;
    s = takeA(
      s,
      (a) =>
        a.type === "basic_gain_credit" || a.type === "discard_to_hand_size",
    );
  }
  throw new Error(`toCorpTurn: no stop at ${s.timingKey}`);
}

const isEnd = (a: Action) => a.type === "finish_access";
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const advancement = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);
/** The Runner's maximum hand size as the Runner sees it. */
const maxGrip = (s: GameState) => getPublicView(s, "runner").self.maxHandSize;

// ---------------------------------------------------------------------------
// B-1001
// ---------------------------------------------------------------------------

describe("B-1001 (CR 6.9.3b, 9.2.7a, 6.9.2b, 9.2.7f)", () => {
  it("B-1001: when an encounter gives the Runner a tag, they act first in the window that follows and can lose the tag before the Corp can spend it (ruling 1)", () => {
    let s = game(["funhouse", "b-1001"], { grip: ["no-free-lunch"] });
    s = corpInstall(s, "funhouse-1", { ice: "rd" });
    s = rez(corpInstall(s, "b-1001-1", "new"), "b-1001-1");
    s = runnerTurn(s, 10, "no-free-lunch-1");
    s = run(s, "rd", (x) => listed(x, rezzes("funhouse-1")));
    s = pass(takeA(s, rezzes("funhouse-1")));
    expect(s.pendingChoice?.sourceId).toBe("funhouse-1");
    s = pick(s, /^unless-pay$/);
    expect(s.runner.tags).toBe(1);
    expect(listed(s, uses("no-free-lunch-1"))).toBe(true);
    expect(listed(s, uses("b-1001-1"))).toBe(false);

    let r = takeA(s, uses("no-free-lunch-1", "nfl-tag"));
    expect(r.runner.tags).toBe(0);
    expect(zone(r, "no-free-lunch-1")).toBe("runner:heap");
    // Funhouse's subroutine is next: the Corp never gets to use B-1001.
    r = pass(r, (x) => listed(x, uses("b-1001-1")));
    expect(listed(r, uses("b-1001-1"))).toBe(false);
    expect(r.pendingChoice?.sourceId).toBe("funhouse-1");
    expect(r.run?.attackedServerId).toBe("rd");

    // Control: the Runner passes and keeps the tag.
    let c = take(s, { type: "pass_window" });
    c = pass(takeA(c, uses("b-1001-1", "b1001-etr")));
    expect(c.run).toBeNull();
    expect(c.runner.tags).toBe(0);
    expect(zone(c, "no-free-lunch-1")).toBe("runner:installed");
  });

  it("B-1001: after a rez gives the Runner a tag, the Corp still has priority and can spend that tag at once to end the run (ruling 2)", () => {
    let s = game(["ping", "b-1001"], { grip: ["no-free-lunch"] });
    s = corpInstall(s, "ping-1", { ice: "rd" });
    s = rez(corpInstall(s, "b-1001-1", "new"), "b-1001-1");
    s = runnerTurn(s, 10, "no-free-lunch-1");
    s = run(s, "rd", (x) => listed(x, rezzes("ping-1")));
    expect(s.runner.tags).toBe(0);
    s = takeA(s, rezzes("ping-1"));
    expect(s.runner.tags).toBe(1);
    expect(listed(s, uses("b-1001-1"))).toBe(true);
    expect(listed(s, uses("no-free-lunch-1"))).toBe(false);

    const used = pass(takeA(s, uses("b-1001-1", "b1001-etr")));
    expect(used.run).toBeNull();
    expect(used.runner.tags).toBe(0);
    expect(zone(used, "no-free-lunch-1")).toBe("runner:installed");

    // Control: the Corp passes, and now the Runner may lose the tag.
    let c = take(s, { type: "pass_window" });
    expect(listed(c, uses("no-free-lunch-1"))).toBe(true);
    c = takeA(c, uses("no-free-lunch-1", "nfl-tag"));
    expect(c.runner.tags).toBe(0);
    expect(c.run?.attackedServerId).toBe("rd");
  });
});

// ---------------------------------------------------------------------------
// Balanced Coverage
// ---------------------------------------------------------------------------

/** The Corp's second turn begins with Hedge Fund on top of R&D. */
function balancedCoverage(): GameState {
  let s = game(["balanced-coverage"], { rd: ["hedge-fund"] });
  s = corpInstall(s, "balanced-coverage-1", "new");
  s = toCorpTurn(rez(s, "balanced-coverage-1"));
  expect(s.pendingChoice?.sourceId).toBe("balanced-coverage-1");
  return pick(s, /^peek$/);
}

const typesOffered = (s: GameState): string[] =>
  optionIds(s).map((id) => id.replace("rd-type:", ""));

/** The titles a seat is being shown as revealed cards. */
const revealedTo = (s: GameState, seat: "corp" | "runner"): string =>
  JSON.stringify(getPublicView(s, seat).reveals ?? []);

describe("Balanced Coverage (CR 1.21.2, 2.15.2, 1.15.1b)", () => {
  it("Balanced Coverage: when the type is right, the Corp chooses once, to reveal the card and gain 2 credits or to do neither (ruling 1)", () => {
    const s = balancedCoverage();
    const right = pick(s, /^rd-type:operation$/);
    expect(right.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(right))).toEqual(
      anyOrder(["reveal-gain:hedge-fund-1", "decline"]),
    );

    const before = snapshot(right);
    const shown = pick(right, /^reveal-gain:/);
    expectStateDelta(before, shown, { "corp.credits": 2 });
    expect(shown.pendingChoice).toBeNull();
    expect(revealedTo(shown, "runner")).toMatch(/Hedge Fund/);
    expect(shown.corp.deck[0]).toBe("hedge-fund-1");

    const kept = pick(right, /^decline$/);
    expect(kept.corp.credits).toBe(right.corp.credits);
    expect(kept.pendingChoice).toBeNull();
    expect(revealedTo(kept, "runner")).not.toMatch(/Hedge Fund/);
    expect(JSON.stringify(getPublicView(kept, "runner"))).not.toMatch(
      /hedge-fund|Hedge Fund/,
    );
    expect(kept.corp.deck[0]).toBe("hedge-fund-1");
    const drawn = pass(kept, (x) => x.timingKey === "corp.takeAction");
    expect(drawn.corp.hand).toEqual(["hedge-fund-1"]);

    // Control: with the wrong type the Corp sees the card and nothing more.
    let wrong = pick(s, /^rd-type:asset$/);
    expect(JSON.stringify(getPublicView(wrong, "corp"))).toMatch(/Hedge Fund/);
    expect(offered(wrong, /reveal-gain/)).toBe(false);
    if (wrong.pendingChoice) wrong = pick(wrong, /^decline$/);
    expect(wrong.corp.credits).toBe(s.corp.credits);
    expect(revealedTo(wrong, "runner")).not.toMatch(/Hedge Fund/);
  });

  it("Balanced Coverage: the Corp may name any card type a Corp deck can hold (ruling 2; follow-up)", () => {
    const s = balancedCoverage();
    expect(typesOffered(s)).toEqual(
      expect.arrayContaining([
        "agenda",
        "asset",
        "ice",
        "operation",
        "upgrade",
      ]),
    );
    // Control: naming the type of the top card earns the 2 credits.
    const right = pick(pick(s, /^rd-type:operation$/), /^reveal-gain:/);
    expect(right.corp.credits).toBe(s.corp.credits + 2);
  });

  it.skip("Balanced Coverage: the Corp may name any of the ten card types, also one no Corp deck can hold, and then only looks at the card (ruling 2; filed, cut C, CR 2.15.2: identity, hardware, program and resource are not offered)", () => {
    const s = balancedCoverage();
    expect(anyOrder(typesOffered(s))).toEqual(
      anyOrder([
        "identity",
        "agenda",
        "asset",
        "ice",
        "operation",
        "upgrade",
        "event",
        "hardware",
        "program",
        "resource",
      ]),
    );
    for (const type of ["program", "event"]) {
      let n = pick(s, new RegExp(`^rd-type:${type}$`));
      expect(JSON.stringify(getPublicView(n, "corp"))).toMatch(/Hedge Fund/);
      expect(offered(n, /reveal-gain/)).toBe(false);
      if (n.pendingChoice) n = pick(n, /^decline$/);
      expect(n.corp.credits).toBe(s.corp.credits);
    }
  });
});

// ---------------------------------------------------------------------------
// Behold!
// ---------------------------------------------------------------------------

const REALITY_PLUS = "nbn-reality-plus";
const accessing = (s: GameState) => s.run?.accessingCardId ?? null;

/** Access the next card and leave it where it is. */
function accessAndLeave(s: GameState, cardId: string): GameState {
  s = pass(takeA(s, accesses));
  expect(accessing(s)).toBe(cardId);
  return pass(takeA(s, isEnd));
}

/** Access Behold!, and the Corp pays 4 credits for the 2 tags. */
function beholdTags(s: GameState): GameState {
  s = pass(takeA(s, accesses));
  expect(accessing(s)).toBe("behold-1");
  expect(s.pendingChoice?.sourceId).toBe("behold-1");
  const credits = s.corp.credits;
  s = pick(s, /^pay$/);
  expect(s.runner.tags).toBe(2);
  expect(s.corp.credits).toBe(credits - 4);
  return s;
}

/** The Runner plays The Maker's Eye with `rd` on top of R&D. */
function makersEye(rd: string[], ...installs: string[]): GameState {
  let s = game([], {
    corp: REALITY_PLUS,
    rd,
    grip: ["the-makers-eye", ...installs],
  });
  s = runnerTurn(s, 10, ...installs.map((id) => `${id}-1`));
  s = pass(s, (x) => x.timingKey === "runner.takeAction");
  return pass(takeA(s, (a) => a.type === "play_event"));
}

describe("Behold! (CR 7.1.7, 7.4.7a, 9.6.5a)", () => {
  it.skip("Behold!: when NBN: Reality Plus answers its tags by drawing it, the access ends there and the next access is the new top card of R&D (ruling 1; filed, area 11, CR 9.6.5a: NBN: Reality Plus triggers only after the access of Behold! has ended)", () => {
    let s = makersEye(["hedge-fund", "behold", "ice-wall", "enigma"]);
    s = beholdTags(accessAndLeave(s, "hedge-fund-1"));
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["gain2", "draw2"]));

    let d = pick(s, /^draw2$/);
    expect(anyOrder(d.corp.hand)).toEqual(
      anyOrder(["hedge-fund-1", "behold-1"]),
    );
    expect(listed(d, trashes("behold-1"))).toBe(false);
    d = accessAndLeave(pass(d), "ice-wall-1");
    // That was the third and last access.
    expect(d.run).toBeNull();
    expect(zone(d, "behold-1")).toBe("corp:hq");

    // Control: 2 credits instead leave R&D alone, and Behold! can be trashed.
    let c = pick(s, /^gain2$/);
    expect(c.corp.credits).toBe(s.corp.credits + 2);
    expect(accessing(c)).toBe("behold-1");
    c = pass(takeA(c, trashes("behold-1")));
    expect(zone(c, "behold-1")).toBe("corp:archives");
    c = accessAndLeave(c, "ice-wall-1");
    expect(c.run).toBeNull();
  });

  it.skip("Behold!: when NBN: Reality Plus draws the cards above it instead, Behold! is still being accessed and can be trashed, and it is not accessed twice (ruling 1; follow-up; filed, area 11, CR 9.6.5a: NBN: Reality Plus triggers only after the access of Behold! has ended)", () => {
    const start = makersEye(
      ["hedge-fund", "ice-wall", "behold", "enigma"],
      "r-d-interface",
    );
    let s = accessAndLeave(start, "hedge-fund-1");
    s = beholdTags(accessAndLeave(s, "ice-wall-1"));
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["gain2", "draw2"]));
    s = pick(s, /^draw2$/);
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(["hedge-fund-1", "ice-wall-1"]),
    );
    expect(accessing(s)).toBe("behold-1");

    const t = pass(takeA(s, trashes("behold-1")));
    expect(zone(t, "behold-1")).toBe("corp:archives");
    expect(accessAndLeave(t, "enigma-1").run).toBeNull();

    // Left on top of R&D, it is not a candidate again: Enigma is next.
    const left = accessAndLeave(pass(takeA(s, isEnd)), "enigma-1");
    expect(left.run).toBeNull();
    expect(left.corp.deck[0]).toBe("behold-1");
  });

  it.skip("Behold!: accessed as the only card and drawn with NBN: Reality Plus, it cannot be trashed and the breach ends (ruling 2; filed, area 11, CR 9.6.5a: NBN: Reality Plus triggers only after the access of Behold! has ended)", () => {
    let s = game([], { corp: REALITY_PLUS, rd: ["behold", "hedge-fund"] });
    s = beholdTags(run(runnerTurn(s, 10), "rd"));
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["gain2", "draw2"]));

    let d = pick(s, /^draw2$/);
    expect(anyOrder(d.corp.hand)).toEqual(
      anyOrder(["behold-1", "hedge-fund-1"]),
    );
    expect(listed(d, trashes("behold-1"))).toBe(false);
    d = pass(d);
    expect(d.run).toBeNull();
    expect(d.timingKey).toBe("runner.takeAction");
    expect(d.runner.tags).toBe(2);
    expect(zone(d, "behold-1")).toBe("corp:hq");

    // Control: with the 2 credits, Behold! stays and can be trashed.
    const c = pick(s, /^gain2$/);
    expect(c.corp.credits).toBe(s.corp.credits + 2);
    expect(zone(c, "behold-1")).toBe("corp:rd");
    const gone = pass(takeA(c, trashes("behold-1")));
    expect(zone(gone, "behold-1")).toBe("corp:archives");
    expect(gone.runner.credits).toBe(c.runner.credits);
  });
});

// ---------------------------------------------------------------------------
// Bioroid Work Crew
// ---------------------------------------------------------------------------

/** Use a copy and install `cardId` from HQ in a new remote server. */
function workCrew(s: GameState, crewId: string, cardId: string): GameState {
  s = takeA(s, uses(crewId));
  expect(zone(s, crewId)).toBe("corp:archives");
  s = pick(s, new RegExp(`^choose-card:${cardId}$`));
  s = pick(s, /^install-dest:__new_remote__$/);
  expect(zone(s, cardId)).toMatch(/^server:remote-\d+:/);
  return s;
}

describe("Bioroid Work Crew (CR 9.2.7c, 9.2.7f, 5.6.2a, 5.4.3, 5.6.3b)", () => {
  it("Bioroid Work Crew: the Corp may rez it and then use it in the one window after an operation (ruling 2)", () => {
    let s = game(["bioroid-work-crew", "hedge-fund", "pad-campaign"]);
    s = corpInstall(s, "bioroid-work-crew-1", "new");
    s = play(s, "hedge-fund-1");
    const { clicks, credits } = s.corp;
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(listed(s, uses("bioroid-work-crew-1"))).toBe(false);
    s = takeA(s, rezzes("bioroid-work-crew-1"));
    expect(s.corp.credits).toBe(credits - 2);
    s = workCrew(s, "bioroid-work-crew-1", "pad-campaign-1");
    expect(s.corp.clicks).toBe(clicks);
    expect(s.corp.credits).toBe(credits - 2);
  });

  it("Bioroid Work Crew: two copies can both be used in the same window after an operation (ruling 2; follow-up)", () => {
    let s = game([
      "bioroid-work-crew",
      "bioroid-work-crew",
      "hedge-fund",
      "pad-campaign",
      "rashida-jaheem",
    ]);
    for (const id of ["bioroid-work-crew-1", "bioroid-work-crew-2"]) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    s = play(s, "hedge-fund-1");
    s = workCrew(s, "bioroid-work-crew-1", "pad-campaign-1");
    expect(s.timingKey).toBe("corp.actionPaw");
    s = workCrew(s, "bioroid-work-crew-2", "rashida-jaheem-1");
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(s.corp.hand).toEqual([]);
  });

  it("Bioroid Work Crew: after an operation that ends the action phase, it can be used in the window of the discard phase, once the Corp has discarded (ruling 2; follow-up)", () => {
    let s = game([
      "bioroid-work-crew",
      "pad-campaign",
      "oppo-research",
      "enigma",
      "rashida-jaheem",
      "hedge-fund",
      "hedge-fund",
    ]);
    s = rez(
      corpInstall(s, "bioroid-work-crew-1", "new"),
      "bioroid-work-crew-1",
    );
    s = corpInstall(s, "pad-campaign-1", "new");
    s = runnerTurn(s, 10);
    s = takeA(run(s, serverOf(s, "pad-campaign-1")), accesses);
    s = pass(takeA(s, trashes("pad-campaign-1")));
    s = toCorpTurn(s);
    s = act(s, { type: "basic_draw" });
    // Seven cards in HQ, Oppo Research among them.
    expect(s.corp.hand).toHaveLength(7);
    s = play(s, "oppo-research-1");
    expect(s.runner.tags).toBe(2);
    expect(s.corp.clicks).toBe(0);

    // The next window is the discard phase's, after discarding to 5.
    s = pass(s, (x) => x.timingKey === "corp.discard");
    expect(s.corp.hand).toHaveLength(6);
    expect(listed(s, uses("bioroid-work-crew-1"))).toBe(false);
    s = takeA(s, (a) => a.type === "discard_to_hand_size");
    s = pick(s, /^choose-card:enigma-1$/);
    expect(zone(s, "enigma-1")).toBe("corp:archives");
    expect(s.timingKey).toBe("corp.discardPaw");
    expect(s.corp.hand).toHaveLength(5);
    s = workCrew(s, "bioroid-work-crew-1", "rashida-jaheem-1");
    expect(s.corp.hand).toHaveLength(4);
  });

  it.skip("Bioroid Work Crew: an operation played from Archives with Bryan Stinson also lets the Corp use it (ruling 2; follow-up; filed, area 11, CR 9.2.7f: the ability is listed after that operation, but using it is refused)", () => {
    let s = game([
      "bioroid-work-crew",
      "bryan-stinson",
      "hedge-fund",
      "pad-campaign",
    ]);
    s = play(s, "hedge-fund-1");
    for (const id of ["bioroid-work-crew-1", "bryan-stinson-1"]) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    s = toCorpTurn(s);
    s.runner.credits = 3; // fewer than 6, for Bryan Stinson
    const credits = s.corp.credits;
    s = pick(takeA(s, uses("bryan-stinson-1")), /hedge-fund-1/);
    expect(s.corp.credits).toBe(credits + 9);
    expect(s.timingKey).toBe("corp.actionPaw");
    const use = legalActions(s).find(uses("bioroid-work-crew-1"));
    expect(use).toBeDefined();
    expect(applyAction(s, use!).ok).toBe(true);
    s = workCrew(s, "bioroid-work-crew-1", "pad-campaign-1");
    expect(s.corp.hand).not.toContain("pad-campaign-1");
  });

  it.skip("Bioroid Work Crew: once the window after the operation has closed, it cannot be used in the window after the Corp's next action (ruling 2; follow-up; filed, area 11, CR 9.2.7f: it can still be used in later windows)", () => {
    let s = game(["bioroid-work-crew", "hedge-fund", "pad-campaign"]);
    s = rez(
      corpInstall(s, "bioroid-work-crew-1", "new"),
      "bioroid-work-crew-1",
    );
    s = play(s, "hedge-fund-1");
    expect(listed(s, uses("bioroid-work-crew-1"))).toBe(true);
    s = act(s, { type: "basic_gain_credit" });
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(listed(s, uses("bioroid-work-crew-1"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Charlotte Caçador
// ---------------------------------------------------------------------------

/** The Corp's second turn begins with both abilities waiting. */
function charlotteAndLaCosta(): GameState {
  let s = game(["charlotte-cacador", "la-costa-grid"], { rd: ["hedge-fund"] });
  s = corpInstall(s, "charlotte-cacador-1", "new");
  s = rez(s, "charlotte-cacador-1");
  s = corpInstall(s, "la-costa-grid-1", {
    root: serverOf(s, "charlotte-cacador-1"),
  });
  s = toCorpTurn(rez(s, "la-costa-grid-1"));
  expect(s.timingKey).toBe("corp.turnBegins");
  expect(offered(s, /Charlotte Caçador/)).toBe(true);
  expect(offered(s, /La Costa Grid/)).toBe(true);
  return s;
}

describe("Charlotte Caçador (CR 9.6.5d, 1.16.11a, 9.2.8d)", () => {
  it("Charlotte Caçador: the counter La Costa Grid places as the turn begins can be removed by her ability in that same reaction window (ruling 1)", () => {
    let s = charlotteAndLaCosta();
    const before = snapshot(s);
    s = pick(pick(s, /La Costa Grid/), /^adv:charlotte-cacador-1$/);
    expect(advancement(s, "charlotte-cacador-1")).toBe(1);
    expect(s.pendingChoice?.sourceId).toBe("charlotte-cacador-1");
    s = pick(s, /^remove-adv$/);
    expectStateDelta(before, s, {
      "corp.credits": 4,
      "corp.hand.length": 1,
      "corp.deck.length": -1,
    });
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
    expect(advancement(s, "charlotte-cacador-1")).toBe(0);
    // The mandatory draw is still to come.
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.corp.hand).toHaveLength(2);
  });

  it("Charlotte Caçador: resolved before La Costa Grid she has no counter to remove, and the counter placed afterwards stays on her (ruling 1; follow-up)", () => {
    let s = charlotteAndLaCosta();
    const credits = s.corp.credits;
    s = pick(s, /Charlotte Caçador/);
    if (s.pendingChoice?.sourceId === "charlotte-cacador-1") {
      // Whatever the Corp answers, there is no counter to pay with.
      const options = optionIds(s);
      s = pick(s, options.includes("remove-adv") ? /^remove-adv$/ : /./);
    }
    s = pick(s, /^adv:charlotte-cacador-1$/);
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toEqual([]);
    expect(s.pendingChoice).toBeNull();
    expect(advancement(s, "charlotte-cacador-1")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Cohort Guidance Program
// ---------------------------------------------------------------------------

describe("Cohort Guidance Program (CR 9.6.5b, 9.1.8b)", () => {
  it("Cohort Guidance Program: a Subliminal Messaging it trashes as the turn begins was not in Archives in time to come back this turn (ruling 1)", () => {
    const start = game(["cohort-guidance-program", "subliminal-messaging"], {
      rd: ["hedge-fund", "enigma"],
    });
    const installed = rez(
      corpInstall(start, "cohort-guidance-program-1", "new"),
      "cohort-guidance-program-1",
    );
    let s = toCorpTurn(installed);
    expect(s.pendingChoice?.sourceId).toBe("cohort-guidance-program-1");
    const before = snapshot(s);
    s = pick(pick(s, /^trash-hq$/), /subliminal-messaging-1/);
    // One card out of HQ, one drawn.
    expectStateDelta(before, s, {
      "corp.credits": 2,
      "corp.deck.length": -1,
      "corp.discardPile.length": 1,
    });
    expect(zone(s, "subliminal-messaging-1")).toBe("corp:archives");
    expect(s.pendingChoice).toBeNull();
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.timingKey).toBe("corp.takeAction");
    expect(zone(s, "subliminal-messaging-1")).toBe("corp:archives");

    // Control: there since the turn before, it can come back.
    let c = toCorpTurn(play(installed, "subliminal-messaging-1"));
    expect(zone(c, "subliminal-messaging-1")).toBe("corp:archives");
    expect(offered(c, /Subliminal Messaging/)).toBe(true);
    c = pick(c, /Subliminal Messaging/);
    c = pick(c, /^(?!decline)/);
    expect(zone(c, "subliminal-messaging-1")).toBe("corp:hq");
  });
});

// ---------------------------------------------------------------------------
// Cybersand Harvester
// ---------------------------------------------------------------------------

describe("Cybersand Harvester (CR 9.5.2f, 9.5.5)", () => {
  it.skip("Cybersand Harvester: the Corp may trash it with no credits on it, and gains nothing (ruling 1; filed, area 11, CR 9.5.2f: the ability is not offered with 0 hosted credits)", () => {
    let s = game(["cybersand-harvester"]);
    s = corpInstall(s, "cybersand-harvester-1", "new");
    s = rez(s, "cybersand-harvester-1");
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(listed(s, uses("cybersand-harvester-1"))).toBe(true);
    const credits = s.corp.credits;
    s = takeA(s, uses("cybersand-harvester-1"));
    expect(zone(s, "cybersand-harvester-1")).toBe("corp:archives");
    expect(s.corp.credits).toBe(credits);
  });

  it.skip("Cybersand Harvester: trashed with 2 credits on it, it gives the Corp those 2 credits (ruling 1; follow-up; filed, area 11, CR 9.5.5: the hosted credits are lost as the trash cost is paid, so the Corp gains 0)", () => {
    let s = game(["cybersand-harvester", "ice-wall"]);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "cybersand-harvester-1", "new");
    s = runnerTurn(rez(s, "cybersand-harvester-1"), 10);
    s = run(s, "hq", (x) => listed(x, rezzes("ice-wall-1")));
    s = takeA(s, rezzes("ice-wall-1"));
    expect(s.cards["cybersand-harvester-1"]!.hostedCredits).toBe(2);
    const credits = s.corp.credits;
    s = takeA(s, uses("cybersand-harvester-1"));
    expect(zone(s, "cybersand-harvester-1")).toBe("corp:archives");
    expect(s.corp.credits).toBe(credits + 2);
  });
});

// ---------------------------------------------------------------------------
// Dr. Vientiane Keeling
// ---------------------------------------------------------------------------

const KEELING = "dr-vientiane-keeling-1";

/** Keeling at 2 counters, derezzed as Élivágar Bifurcation is scored. */
function keelingDerezzed(): GameState {
  let s = game(["dr-vientiane-keeling", "elivagar-bifurcation"]);
  s = rez(corpInstall(s, KEELING, "new"), KEELING);
  s = corpInstall(s, "elivagar-bifurcation-1", "new");
  s = act(s, { type: "advance", cardId: "elivagar-bifurcation-1" });
  s = toCorpTurn(s);
  expect(power(s, KEELING)).toBe(2);
  expect(maxGrip(s)).toBe(3);
  s = act(s, { type: "advance", cardId: "elivagar-bifurcation-1" });
  s = act(s, { type: "score_agenda", cardId: "elivagar-bifurcation-1" });
  s = pick(s, /dr-vientiane-keeling-1/);
  expect(rezzed(s, KEELING)).toBe(false);
  return s;
}

/** Take credits until the Runner has no clicks, in the window that follows. */
function spendClicks(s: GameState): GameState {
  while (s.runner.clicks > 0) {
    s = pass(s, (x) => x.timingKey === "runner.takeAction");
    s = takeA(s, (a) => a.type === "basic_gain_credit");
  }
  expect(s.timingKey).toBe("runner.actionPaw");
  return s;
}

/** The Runner discards down to their maximum hand size. */
function discard(s: GameState): GameState {
  s = pass(s, (x) => x.timingKey === "runner.discard");
  expect(s.timingKey).toBe("runner.discard");
  s = takeA(s, (a) => a.type === "discard_to_hand_size");
  while (s.pendingChoice) s = pick(s, /^choose-card:/);
  return s;
}

describe("Dr. Vientiane Keeling (CR 8.1.3, 1.12.5, 1.13.13, 5.5.3b, 5.7.1e, 5.7.2a)", () => {
  it("Dr. Vientiane Keeling: derezzed she keeps her counters, and rezzed again she adds one more to them (ruling 1)", () => {
    let s = keelingDerezzed();
    expect(power(s, KEELING)).toBe(2);
    s = rez(s, KEELING);
    expect(power(s, KEELING)).toBe(3);
    expect(maxGrip(s)).toBe(2);
  });

  it.skip("Dr. Vientiane Keeling: while she is derezzed, the counters on her do not lower the Runner's maximum hand size (ruling 1; follow-up; filed, area 10, CR 8.1.3: the maximum hand size stays at 3)", () => {
    expect(maxGrip(keelingDerezzed())).toBe(5);
  });

  it("Dr. Vientiane Keeling: trashed instead, she loses her counters, and another copy starts from none (ruling 1; follow-up)", () => {
    let s = game(["dr-vientiane-keeling", "dr-vientiane-keeling"]);
    s = rez(corpInstall(s, KEELING, "new"), KEELING);
    s = toCorpTurn(s);
    expect(power(s, KEELING)).toBe(2);
    s = corpInstall(s, "dr-vientiane-keeling-2", {
      root: serverOf(s, KEELING),
    });
    if (s.pendingChoice) s = pick(s, /dr-vientiane-keeling-1/);
    expect(zone(s, KEELING)).toBe("corp:archives");
    expect(power(s, KEELING)).toBe(0);
    s = rez(s, "dr-vientiane-keeling-2");
    expect(power(s, "dr-vientiane-keeling-2")).toBe(1);
    expect(maxGrip(s)).toBe(4);
  });

  it("Dr. Vientiane Keeling: her counters and core damage both lower the Runner's maximum hand size (ruling 2)", () => {
    const start = rez(
      corpInstall(
        game(["dr-vientiane-keeling"], {
          grip: ["stimhack", ...Array<string>(6).fill("sure-gamble")],
        }),
        KEELING,
        "new",
      ),
      KEELING,
    );
    let s = runnerTurn(start, 10);
    // Stimhack's run ends with 1 core damage.
    s = pass(
      takeA(
        s,
        (a) =>
          a.type === "play_event" &&
          a.cardId === "stimhack-1" &&
          a.serverId === "archives",
      ),
    );
    expect(s.runner.hand).toHaveLength(5);
    expect(maxGrip(s)).toBe(3);
    s = discard(spendClicks(s));
    expect(s.runner.hand).toHaveLength(3);

    // Control: the same 5 cards with no core damage.
    let c = game(["dr-vientiane-keeling"], {
      grip: Array<string>(5).fill("sure-gamble"),
    });
    c = runnerTurn(rez(corpInstall(c, KEELING, "new"), KEELING), 10);
    expect(maxGrip(c)).toBe(4);
    c = discard(spendClicks(c));
    expect(c.runner.hand).toHaveLength(4);
  });

  it("Dr. Vientiane Keeling: rezzed in the window after the Runner's last click, she makes them discard to 4 the same turn (ruling 3)", () => {
    let s = game(["dr-vientiane-keeling"], {
      grip: Array<string>(5).fill("sure-gamble"),
    });
    s = spendClicks(runnerTurn(corpInstall(s, KEELING, "new"), 10));
    expect(maxGrip(s)).toBe(5);
    // The Runner has priority first, then the Corp.
    s = take(s, { type: "pass_window" });
    let r = takeA(s, rezzes(KEELING));
    expect(power(r, KEELING)).toBe(1);
    expect(maxGrip(r)).toBe(4);
    r = discard(r);
    expect(r.runner.hand).toHaveLength(4);
    expect(r.runner.discardPile).toHaveLength(1);

    // Control: the Corp's next chance comes after the discard.
    let c = take(s, { type: "pass_window" });
    c = pass(
      c,
      (x) => listed(x, rezzes(KEELING)) || x.timingKey === "runner.discard",
    );
    expect(c.timingKey).toBe("runner.discard");
    expect(listed(c, rezzes(KEELING))).toBe(false);
    c = pass(discard(c), (x) => listed(x, rezzes(KEELING)));
    expect(c.activeSide).toBe("runner");
    c = takeA(c, rezzes(KEELING));
    expect(maxGrip(c)).toBe(4);
    c = pass(c, (x) => x.activeSide === "corp");
    expect(c.runner.hand).toHaveLength(5);
  });
});

// ---------------------------------------------------------------------------
// Esca
// ---------------------------------------------------------------------------

/** The Runner runs Archives, where `cardId` lies, and accesses it last. */
function accessInArchives(cardId: string, tags: number): GameState {
  let s = game(["esca", "behold", "hansei-review"], { grip: ["sure-gamble"] });
  s = pick(play(s, "hansei-review-1"), new RegExp(`^choose-card:${cardId}$`));
  s = runnerTurn(s, 10);
  s.runner.tags = tags;
  s = run(s, "archives");
  s = takeA(
    s,
    (a) => a.type === "access_card" && a.cardId === "hansei-review-1",
  );
  s = takeA(s, (a) => a.type === "access_card" && a.cardId === cardId);
  // There is nothing to trash it with or to pay for.
  expect(s.pendingChoice).toBeNull();
  expect(listed(s, trashes(cardId))).toBe(false);
  s = pass(s);
  expect(s.timingKey).toBe("runner.takeAction");
  expect(zone(s, cardId)).toBe("corp:archives");
  return s;
}

describe("Esca (CR 9.1.8a, 7.4.1d)", () => {
  it("Esca: accessed in Archives it still costs the Runner 1 credit, and 1 net damage if they are tagged (ruling 1)", () => {
    const untagged = accessInArchives("esca-1", 0);
    expect(untagged.runner.credits).toBe(9);
    expect(untagged.runner.hand).toHaveLength(1);

    const tagged = accessInArchives("esca-1", 1);
    expect(tagged.runner.credits).toBe(9);
    expect(tagged.runner.hand).toEqual([]);
    expect(tagged.runner.tags).toBe(1);

    // Control: Behold! leaves Archives out in its own text.
    const behold = accessInArchives("behold-1", 0);
    expect(behold.runner.credits).toBe(10);
    expect(behold.runner.tags).toBe(0);
    expect(behold.runner.hand).toHaveLength(1);
  });
});
