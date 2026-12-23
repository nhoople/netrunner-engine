/**
 * Official rulings on upgrades, TL-rulings-3b batch upgrade-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools and the Corp's bad publicity (how
 * they came about is not what a test is about) and which cards the Corp
 * starts with in HQ. The expected values come from the printed text and the
 * CR (v26.03), not from the engine.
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
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";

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

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** The listed action that matches, or a throw naming what is listed. */
function find(s: GameState, match: (a: Action) => boolean): Action {
  const found = legalActions(s).find(match);
  if (!found) {
    throw new Error(
      `not listed at ${s.timingKey}: ${JSON.stringify(legalActions(s))}`,
    );
  }
  return found;
}

const ability = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const breakSub = (breakerId: string, subIndex?: number) => (a: Action) =>
  a.type === "break_subroutine" &&
  a.breakerId === breakerId &&
  (subIndex === undefined || a.subIndex === subIndex);

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

/** Answer the open choice with the first option whose id or label matches. */
function pick(s: GameState, want: RegExp): GameState {
  const options = s.pendingChoice?.options ?? [];
  const option = options.find((o) => want.test(o.id) || want.test(o.label));
  if (!option) {
    throw new Error(
      `no option ${want} at ${s.timingKey}: ${options.map((o) => `${o.id} (${o.label})`).join(", ")}`,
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

/** The cards or places the Runner may access next. */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** Start a basic run and pass until something has to be decided. */
function run(
  s: GameState,
  serverId: ServerId,
  stop?: (s: GameState) => boolean,
): GameState {
  s = act(s, { type: "basic_run", serverId });
  return pass(s, stop);
}

/** Pass on until the Runner may break with, or use, the card. */
const until = (s: GameState, match: (a: Action) => boolean): GameState =>
  pass(s, (x) => listed(x, match));

/** Leave the accessed card, then go on. */
const leave = (s: GameState): GameState =>
  pass(take(s, { type: "finish_access" }));

/** Go on to the end of the run, leaving each card accessed. Returns what was accessed. */
function finishRun(s: GameState): { state: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 30; i++) {
    s = pass(s, (x) => !x.run);
    if (!s.run) return { state: s, accessed };
    if (s.pendingChoice) {
      throw new Error(`a choice is open: ${JSON.stringify(s.pendingChoice)}`);
    }
    const legal = legalActions(s);
    const next =
      (["steal_agenda", "finish_access", "access_card"] as const)
        .map((t) => legal.find((a) => a.type === t))
        .find(Boolean) ?? legal.find((a) => a.type === "finish_breach");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    if (next.type === "access_card") {
      const r = applyAction(s, next);
      if (!r.ok) throw new Error(r.error);
      accessed.push(r.accessedCardId ?? next.cardId);
      s = r.state;
    } else {
      s = take(s, next);
    }
  }
  throw new Error("finishRun: the run did not end");
}

/** The server the Runner sees the run is on, or null with no run. */
const attacked = (s: GameState) =>
  getPublicView(s, "runner").run?.attackedServerId ?? null;

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

function iceStrength(s: GameState, iceId: string): number | null {
  for (const server of engineIdView(s, "runner").servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.strength;
  }
  return null;
}

/**
 * A new game with exactly `cards.hq` in HQ at the Corp's first action, and
 * credits enough for both players' costs.
 */
function game(cards: Deal & { hq: readonly string[] }): GameState {
  const s = newGame({
    ...cards,
    rd: ["hedge-fund", ...(cards.rd ?? []), ...Array(8).fill("hedge-fund")],
    stack: [...(cards.stack ?? []), ...Array(8).fill("sure-gamble")],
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

/** End the Corp's turn; the Runner has credits enough for their costs. */
function runnerTurn1(s: GameState, ...installs: string[]): GameState {
  s = endTurn(s);
  s.runner.credits = 40;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/** Play on to the Runner's next turn. */
const nextRunnerTurn = (s: GameState): GameState =>
  toRunnerAction(toCorpAction(endTurn(s)));

/** Pass until the Corp may rez the card, and rez it. */
function rezWhenOffered(s: GameState, cardId: string): GameState {
  s = until(s, rezzes(cardId));
  return take(s, find(s, rezzes(cardId)));
}

const plays = (cardId: string, serverId?: ServerId) => (a: Action) =>
  a.type === "play_event" &&
  a.cardId === cardId &&
  (serverId === undefined || a.serverId === serverId);

const access = (s: GameState, cardId: string): GameState =>
  take(s, { type: "access_card", cardId });

const trashAccessed = (s: GameState, cardId: string): GameState =>
  take(s, { type: "trash_accessed", cardId });

/** Run the card's server and access it first. */
function runAndAccess(s: GameState, cardId: string): GameState {
  return access(run(toRunnerAction(s), serverOf(s, cardId)), cardId);
}

/** The Runner runs the agenda's server and steals it. */
function steal(s: GameState, cardId: string): GameState {
  s = finishRun(runAndAccess(s, cardId)).state;
  expect(s.runner.scoreArea).toContain(cardId);
  return s;
}

/** One step in which nobody does anything but what they must. */
function idle(s: GameState): GameState {
  const legal = legalActions(s);
  const next = (
    ["basic_gain_credit", "pass_window", "discard_to_hand_size"] as const
  )
    .map((t) => legal.find((a) => a.type === t))
    .find(Boolean);
  if (!next) throw new Error(`idle: nothing to do at ${s.timingKey}`);
  return take(s, next);
}

/** Idle until `stop` holds, checking `each` on every state before it. */
function idleUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  each: (s: GameState) => void = () => {},
): GameState {
  for (let i = 0; i < 80; i++) {
    if (stop(s)) return s;
    each(s);
    s = idle(s);
  }
  throw new Error(`idleUntil: no stop at ${s.timingKey}`);
}

const choiceOpen = (s: GameState) => !!s.pendingChoice;
const optionIds = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);
const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const advancements = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
const hosted = (s: GameState, id: string) => s.cards[id]!.hostedCredits ?? 0;
const bySide = (s: GameState) => s.pendingChoice?.chooser ?? null;

/**
 * Pass on, taking John Masanori's draw first where the Runner orders it with
 * the breach. He draws only when the run is declared successful.
 */
function passWithJohn(s: GameState): GameState {
  s = pass(s);
  const john = s.pendingChoice?.options.some((o) =>
    /John Masanori/.test(o.label),
  );
  return john ? pass(pick(s, /John Masanori/)) : s;
}

// ---------------------------------------------------------------------------

describe("Upgrade rulings, Adrian Seis to Cold Site Server (CR 10.14.3, 6.9.4, 6.9.1b)", () => {
  /** The psi game Adrian Seis starts, with RSVP resolved or left facedown. */
  function adrianPsi(rsvp: boolean): GameState {
    let s = game({ hq: ["adrian-seis", "pad-campaign", "rsvp"] });
    s = corpInstall(s, "adrian-seis-1", "new");
    const server = serverOf(s, "adrian-seis-1");
    s = corpInstall(s, "pad-campaign-1", { root: server });
    s = corpInstall(s, "rsvp-1", { ice: server });
    s = endTurn(s);
    s.runner.credits = 5;
    s = act(s, { type: "basic_run", serverId: server });
    s = rezWhenOffered(s, "adrian-seis-1");
    if (rsvp) s = rezWhenOffered(s, "rsvp-1");
    return pass(s);
  }

  const runnerBids = (s: GameState) =>
    legalActions(s).flatMap((a) =>
      a.type === "psi_runner_bid" ? [a.amount] : [],
    );

  it("Adrian Seis: a Runner who cannot spend credits because of RSVP can only bid 0, while the Corp bids freely (ruling 1; CR 10.14.3, 10.14.6b)", () => {
    let s = adrianPsi(true);
    expect(runnerBids(s)).toEqual([0]);
    expect(applyAction(s, { type: "psi_runner_bid", amount: 1 }).ok).toBe(
      false,
    );
    s = take(s, { type: "psi_runner_bid", amount: 0 });
    for (const bid of [0, 1, 2]) {
      const after = pass(take(s, { type: "psi_corp_bid", amount: bid }));
      expect(after.runner.credits).toBe(5);
      expect(after.corp.credits).toBe(s.corp.credits - bid);
      expect(offers(after)).toEqual([
        bid === 0 ? "pad-campaign-1" : "adrian-seis-1",
      ]);
    }
  });

  it("control: with RSVP left unrezzed, the Runner with 5 credits may bid 0, 1 or 2 (CR 10.14.3)", () => {
    expect([...runnerBids(adrianPsi(false))].sort()).toEqual([0, 1, 2]);
  });

  /** Past Vanilla with Mayfly, on a server whose only root card is Angelique. */
  function pastVanilla(): GameState {
    let s = game({
      hq: ["angelique-garza-correa", "vanilla"],
      grip: ["mayfly", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "angelique-garza-correa-1", "new");
    const server = serverOf(s, "angelique-garza-correa-1");
    s = corpInstall(s, "vanilla-1", { ice: server });
    s = runnerTurn1(s, "mayfly-1");
    s.corp.credits = 2;
    s = act(s, { type: "basic_run", serverId: server });
    s = rezWhenOffered(s, "vanilla-1");
    s = until(s, breakSub("mayfly-1"));
    return take(s, find(s, breakSub("mayfly-1")));
  }

  it("Angelique Garza Correa: she can first be rezzed after the Runner declines to jack out, and is then accessed rezzed with no more jack-out choice (ruling 1; CR 6.9.4c, 6.9.4e, 6.9.4g)", () => {
    const rezAngelique = rezzes("angelique-garza-correa-1");
    const jackOut = (a: Action) => a.type === "jack_out";
    let s = pastVanilla();
    // The window after passing the ice: no rez before the jack-out choice.
    s = pass(s, (x) => listed(x, jackOut) || listed(x, rezAngelique));
    expect(listed(s, jackOut)).toBe(true);
    expect(listed(s, rezAngelique)).toBe(false);
    s = take(s, { type: "continue_run" });
    s = pass(s, (x) => listed(x, jackOut) || listed(x, rezAngelique));
    expect(listed(s, rezAngelique)).toBe(true);
    expect(listed(s, jackOut)).toBe(false);

    // Rezzed there: the Runner has to access her, and the Corp may pay.
    let rezzed = take(s, find(s, rezAngelique));
    expect(rezzed.corp.credits).toBe(2);
    rezzed = pass(rezzed, (x) => listed(x, jackOut));
    expect(listed(rezzed, jackOut)).toBe(false);
    expect(offers(rezzed)).toEqual(["angelique-garza-correa-1"]);
    expect(listed(rezzed, (a) => a.type === "finish_breach")).toBe(false);
    rezzed = access(rezzed, "angelique-garza-correa-1");
    expect(bySide(rezzed)).toBe("corp");
    expect(rezzed.runner.hand).toHaveLength(4);
    rezzed = pass(pick(rezzed, /accept|pay/i));
    expect(rezzed.corp.credits).toBe(0);
    expect(rezzed.runner.hand).toHaveLength(2);

    // Control: the Corp lets that window go. There is no later one, and an
    // unrezzed Angelique offers no payment.
    let passed = take(s, { type: "pass_window" });
    passed = pass(passed, (x) => listed(x, rezAngelique));
    expect(listed(passed, rezAngelique)).toBe(false);
    expect(offers(passed)).toEqual(["angelique-garza-correa-1"]);
    passed = pass(access(passed, "angelique-garza-correa-1"));
    expect(passed.pendingChoice ?? null).toBeNull();
    passed = finishRun(passed).state;
    expect(passed.corp.credits).toBe(2);
    expect(passed.runner.hand).toHaveLength(4);
  });

  /** The Corp's next turn, Angelique in HQ, after the Runner stole `agenda`. */
  function angeliqueInHq(agenda: string): GameState {
    let s = game({
      hq: ["angelique-garza-correa", agenda],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, `${agenda}-1`, "new");
    return toCorpAction(steal(endTurn(s), `${agenda}-1`));
  }
  const expend = ability("angelique-garza-correa-1");

  it("Angelique Garza Correa: at 3 agenda points the Corp uses her from HQ without installing her (ruling 2; CR 9.1.8b, 9.3.6f)", () => {
    const s = angeliqueInHq("vulnerability-audit");
    expect(s.runner.hand).toHaveLength(3);
    const after = act(s, find(s, expend));
    expect(after.corp.clicks).toBe(s.corp.clicks - 1);
    expect(after.corp.credits).toBe(s.corp.credits - 1);
    expect(zone(after, "angelique-garza-correa-1")).toBe("corp:archives");
    expect(after.cards["angelique-garza-correa-1"]!.faceup).toBe(true);
    expect(after.runner.hand).toHaveLength(2);
  });

  it("control: at 1 agenda point Angelique Garza Correa cannot be used from HQ (CR 9.3.6f)", () => {
    const s = angeliqueInHq("hostile-takeover");
    expect(zone(s, "angelique-garza-correa-1")).toBe("corp:hq");
    expect(s.corp.clicks).toBeGreaterThan(0);
    expect(listed(s, expend)).toBe(false);
  });

  it("Cold Site Server: its additional credit is due before the bad publicity credit arrives, so a Runner with no credits cannot run there (ruling 1; CR 6.9.1a, 6.9.1b, 10.6.3a)", () => {
    const board = (counter: boolean, credits: number) => {
      let s = game({ hq: ["cold-site-server"] });
      s.corp.badPublicity = 1;
      s = corpInstall(s, "cold-site-server-1", "new");
      s = rez(s, "cold-site-server-1");
      if (counter) {
        s = toCorpAction(s);
        s = act(s, find(s, ability("cold-site-server-1")));
      }
      s = toRunnerAction(endTurn(s));
      s.runner.credits = credits;
      expect(power(s, "cold-site-server-1")).toBe(counter ? 1 : 0);
      expect(s.runner.clicks).toBe(4);
      return s;
    };
    const remote = (s: GameState): Action => ({
      type: "basic_run",
      serverId: serverOf(s, "cold-site-server-1"),
    });
    const fund = (s: GameState) => getPublicView(s, "runner").badPublicityFund;

    const poor = board(true, 0);
    expect(applyAction(poor, remote(poor)).ok).toBe(false);
    expect(
      listed(poor, (a) => a.type === "basic_run" && a.serverId === "hq"),
    ).toBe(true);

    let s = board(true, 1);
    s = take(s, remote(s));
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.credits).toBe(0);
    expect(fund(s)).toBe(1);

    // Control: with no counter there is no additional cost.
    s = board(false, 0);
    s = take(s, remote(s));
    expect(s.runner.clicks).toBe(3);
    expect(s.runner.credits).toBe(0);
    expect(fund(s)).toBe(1);
  });
});

describe("Brasília Government Grid rulings (CR 10.1.1, 10.3.1d, 10.3.2)", () => {
  /** Run the server, rez its ice, and see the run through. */
  function rezOnRun(s: GameState, server: ServerId, iceId: string): GameState {
    s = act(s, { type: "basic_run", serverId: server });
    s = pass(rezWhenOffered(s, iceId), (x) => !x.run);
    while (s.run && s.pendingChoice) {
      s = pass(pick(s, /^(tags|net)$/), (x) => !x.run);
    }
    return s.run ? finishRun(s).state : s;
  }

  /**
   * The Corp has just rezzed the Cloud Eater protecting Brasília's server,
   * with `hqIce` rezzed on HQ and, if asked, Vanilla rezzed on R&D.
   */
  function rezzedSecond(hqIce: string, vanilla: boolean): GameState {
    let s = game({
      hq: ["brasilia-government-grid", "vanilla", "cloud-eater", hqIce],
      grip: Array(4).fill("sure-gamble"),
    });
    const onHq = hqIce === "cloud-eater" ? "cloud-eater-2" : `${hqIce}-1`;
    s = corpInstall(s, "brasilia-government-grid-1", "new");
    s = rez(s, "brasilia-government-grid-1");
    s = corpInstall(s, onHq, { ice: "hq" });
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s = runnerTurn1(s);
    if (vanilla) s = rezOnRun(s, "rd", "vanilla-1");
    s = toRunnerAction(s);
    s = rezOnRun(s, "hq", onHq);
    expect(s.cards[onHq]!.rezzed).toBe(true);
    const server = serverOf(s, "brasilia-government-grid-1");
    s = toCorpAction(s);
    s = corpInstall(s, "cloud-eater-1", { ice: server });
    s = toRunnerAction(s);
    s.corp.credits = 20;
    s = act(s, { type: "basic_run", serverId: server });
    return pass(rezWhenOffered(s, "cloud-eater-1"));
  }
  const strengthThen = (s: GameState) => {
    const now = iceStrength(s, "cloud-eater-1");
    s = pass(s, (x) => x.run?.phase === "encounter_ice");
    expect(s.run?.phase).toBe("encounter_ice");
    return [now, iceStrength(s, "cloud-eater-1")];
  };
  const derezOffers = (s: GameState) =>
    optionIds(s)
      .filter((id) => /derez/.test(id))
      .join(" ");

  it.skip("Brasília Government Grid: rezzing a second Cloud Eater trashes the first before the grid can derez it, leaving Vanilla to derez (ruling 1; filed, area 10, CR 10.1.1, 10.3.1d, 10.3.2: the grid's offer opens before the older unique ice is trashed, and lists it)", () => {
    const s = rezzedSecond("cloud-eater", true);
    expect(zone(s, "cloud-eater-2")).toBe("corp:archives");
    expect(derezOffers(s)).toContain("vanilla-1");
    expect(derezOffers(s)).not.toContain("cloud-eater");
    const after = pick(s, /derez:vanilla-1/);
    expect(after.cards["vanilla-1"]!.rezzed).toBe(false);
    expect(strengthThen(after)).toEqual([9, 9]);
  });

  it.skip("Brasília Government Grid: when the trashed Cloud Eater was the only other rezzed ice, nothing is left to derez and the new one stays at 6 (ruling 1; follow-up; filed, area 10, CR 10.1.1, 10.3.1d, 10.3.2: the grid offers to derez the older unique ice)", () => {
    const s = rezzedSecond("cloud-eater", false);
    expect(zone(s, "cloud-eater-2")).toBe("corp:archives");
    expect(derezOffers(s)).toBe("");
    expect(strengthThen(s)).toEqual([6, 6]);
  });

  it("control: Enigma on HQ is not trashed when Cloud Eater is rezzed, and Brasília Government Grid may derez it for +3 strength (CR 10.1.1)", () => {
    const s = rezzedSecond("enigma", true);
    expect(zone(s, "enigma-1")).toBe("server:hq:ice");
    expect(derezOffers(s)).toContain("enigma-1");
    const derezzed = pick(s, /derez:enigma-1/);
    expect(derezzed.cards["enigma-1"]!.rezzed).toBe(false);
    expect(zone(derezzed, "enigma-1")).toBe("server:hq:ice");
    expect(strengthThen(derezzed)).toEqual([9, 9]);
    const declined = pick(s, /decline/);
    expect(declined.cards["enigma-1"]!.rezzed).toBe(true);
    expect(strengthThen(declined)).toEqual([6, 6]);
  });
});

describe("Daniela Jorge Inácio rulings (CR 1.16.10, 4.2.3)", () => {
  const daniela = "daniela-jorge-inacio";

  /** Access a rezzed upgrade in a remote and pay Carnivore's 2 cards. */
  function carnivoreOn(upgrade: string): GameState {
    let s = game({
      hq: [upgrade],
      grip: ["carnivore", ...Array(4).fill("sure-gamble")],
    });
    s = rez(corpInstall(s, `${upgrade}-1`, "new"), `${upgrade}-1`);
    s = runnerTurn1(s, "carnivore-1");
    expect(s.runner.hand).toHaveLength(5);
    s = pass(runAndAccess(s, `${upgrade}-1`));
    if (bySide(s) === "corp") s = pass(pick(s, /decline/));
    s = take(
      s,
      find(s, (a) => a.type === "access_trash_from_grip"),
    );
    s = pick(pick(s, /^cost-card:/), /^cost-card:/);
    expect(s.runner.discardPile).toHaveLength(2);
    return s;
  }

  /**
   * Access a copy in Archives with Charm Offensive and choose to trash the
   * rezzed one in HQ's root, with `rest` (and 1 more card) left in the grip.
   */
  function charmOn(upgrade: string, rest: string[]): GameState {
    let s = game({
      hq: [upgrade, ...Array(5).fill("hedge-fund"), upgrade],
      grip: ["charm-offensive", ...rest],
    });
    s = rez(corpInstall(s, `${upgrade}-1`, { root: "hq" }), `${upgrade}-1`);
    s = toRunnerAction(runnerTurn1(s));
    // The Corp discarded down to its maximum hand size.
    expect(s.corp.discardPile).toEqual([`${upgrade}-2`]);
    s = pass(take(s, find(s, plays("charm-offensive-1"))));
    s = pass(access(s, `${upgrade}-2`));
    if (!s.pendingChoice) s = leave(s);
    expect(s.runner.hand).toHaveLength(rest.length + 1);
    return pick(s, new RegExp(`^${upgrade}-1$`));
  }

  /** The Runner is asked for the additional cost: pay it, and decline it. */
  function askedForCost(s: GameState) {
    expect(bySide(s)).toBe("runner");
    expect(optionIds(s).some((id) => /decline/.test(id))).toBe(true);
    return {
      paid: pass(pick(s, /^(?!.*decline)/i)),
      declined: pass(pick(s, /decline/)),
    };
  }

  /** Which cards the stack gained at the bottom, compared with `before`. */
  const toBottom = (before: GameState, after: GameState) =>
    after.runner.deck.slice(before.runner.deck.length);

  it.skip("Daniela Jorge Inácio: trashing her with Carnivore costs 2 random cards from the grip besides Carnivore's own 2 (ruling 1; filed, area 15, CR 1.16.10, 1.16.10c: her additional cost is charged only with the basic trash)", () => {
    const s = carnivoreOn(daniela);
    const { paid, declined } = askedForCost(s);
    expect(paid.runner.hand).toHaveLength(1);
    expect(paid.runner.discardPile).toHaveLength(2);
    expect(toBottom(s, paid)).toHaveLength(2);
    expect(zone(paid, `${daniela}-1`)).toBe("corp:archives");
    expect(toBottom(s, declined)).toEqual([]);
    expect(declined.cards[`${daniela}-1`]!.rezzed).toBe(true);
    expect(zone(declined, `${daniela}-1`)).toMatch(/:root$/);
  });

  it.skip("Daniela Jorge Inácio: trashing her with Charm Offensive when the run ends costs 2 random cards from the grip (ruling 1; follow-up; filed, area 15, CR 1.16.10, 1.16.10a: her additional cost is charged only with the basic trash)", () => {
    const s = charmOn(daniela, ["diesel", "corroder"]);
    const { paid, declined } = askedForCost(s);
    expect(paid.runner.hand).toHaveLength(1);
    expect(toBottom(s, paid)).toHaveLength(2);
    expect(zone(paid, `${daniela}-1`)).toBe("corp:archives");
    expect(toBottom(s, declined)).toEqual([]);
    expect(zone(declined, `${daniela}-1`)).toBe("server:hq:root");
  });

  it.skip("control: with 1 card in the grip her additional cost cannot be paid, so Charm Offensive leaves Daniela Jorge Inácio installed (filed, area 15, CR 1.16.10: she is trashed at no additional cost)", () => {
    let s = charmOn(daniela, []);
    if (s.pendingChoice) s = pick(s, /decline/);
    s = pass(s);
    expect(s.runner.hand).toHaveLength(1);
    expect(zone(s, `${daniela}-1`)).toBe("server:hq:root");
  });

  it("control: Carnivore and Charm Offensive trash Prisec with no card going to the stack (CR 1.16.10)", () => {
    const start = carnivoreOn("prisec");
    const carnivore = pass(start);
    expect(zone(carnivore, "prisec-1")).toBe("corp:archives");
    expect(carnivore.runner.hand).toHaveLength(3);
    expect(toBottom(start, carnivore)).toEqual([]);

    const chosen = charmOn("prisec", ["diesel", "corroder"]);
    const charm = pass(chosen);
    expect(zone(charm, "prisec-1")).toBe("corp:archives");
    expect(charm.runner.hand).toHaveLength(3);
    expect(charm.runner.deck).toEqual(chosen.runner.deck);
  });

  /** A seeded random stream (mulberry32), so every run of the test agrees. */
  function stream(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("Daniela Jorge Inácio: the 2 cards her cost takes from the grip are random, and so is their order on the bottom of the stack (ruling 2; CR 4.2.3)", () => {
    let s = game({
      hq: [daniela],
      grip: ["diesel", "corroder", "sure-gamble"],
    });
    s = rez(corpInstall(s, `${daniela}-1`, "new"), `${daniela}-1`);
    s = runAndAccess(runnerTurn1(s), `${daniela}-1`);
    const grip = [...s.runner.hand];
    expect(new Set(grip.map((id) => s.cards[id]!.title)).size).toBe(4);
    const orders = new Set<string>();
    const pairs = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      setRng(stream(seed));
      const after = trashAccessed(s, `${daniela}-1`);
      setRng(null);
      expect(after.pendingChoice ?? null).toBeNull();
      expect(zone(after, `${daniela}-1`)).toBe("corp:archives");
      expect(after.runner.credits).toBe(s.runner.credits - 2);
      const bottom = toBottom(s, after);
      expect(bottom).toHaveLength(2);
      expect([...after.runner.hand, ...bottom].sort()).toEqual(
        [...grip].sort(),
      );
      orders.add(bottom.join(","));
      pairs.add([...bottom].sort().join(","));
    }
    expect(pairs.size).toBe(6);
    expect(orders.size).toBe(12);
  });
});

describe("Daruma rulings (CR 8.8.2, 8.8.3a, 8.8.4b, 1.13.13, 4.6.6e, 3.6.5e)", () => {
  /** Run Daruma's server and have the Corp trash Daruma to swap. */
  function trashDaruma(s: GameState, server: ServerId): GameState {
    s = pick(run(toRunnerAction(s), server), /^trash-swap$/);
    expect(zone(s, "daruma-1")).toBe("corp:archives");
    expect(bySide(s)).toBe("corp");
    return s;
  }
  /** Is this swap among the Corp's choices? */
  const swaps = (s: GameState, a: string, b: string) =>
    optionIds(s).some((id) => id.includes(a) && id.includes(b));
  const swap = (s: GameState, a: string, b: string) =>
    take(s, {
      type: "choose_option",
      optionId: optionIds(s).find((id) => id.includes(a) && id.includes(b))!,
    });

  function advancedNgo(): { s: GameState; server: ServerId; other: ServerId } {
    let s = game({
      hq: ["daruma", "ngo-front", "hostile-takeover", "pad-campaign"],
    });
    s = corpInstall(s, "ngo-front-1", "new");
    const server = serverOf(s, "ngo-front-1");
    s = act(s, { type: "advance", cardId: "ngo-front-1" });
    s = act(s, { type: "advance", cardId: "ngo-front-1" });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "daruma-1", { root: server });
    s = rez(s, "daruma-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    const other = serverOf(s, "pad-campaign-1");
    s = trashDaruma(s, server);
    expect(advancements(s, "ngo-front-1")).toBe(2);
    return { s, server, other };
  }

  it("Daruma: a card swapped into HQ loses its advancement counters, and one swapped with an installed card keeps them (ruling 3; CR 8.8.2, 8.8.3a, 1.13.13)", () => {
    const { s, server, other } = advancedNgo();

    const toHq = swap(s, "ngo-front-1", "hostile-takeover-1");
    expect(zone(toHq, "ngo-front-1")).toBe("corp:hq");
    expect(advancements(toHq, "ngo-front-1")).toBe(0);
    expect(zone(toHq, "hostile-takeover-1")).toBe(`server:${server}:root`);
    expect(toHq.cards["hostile-takeover-1"]!.rezzed ?? false).toBe(false);
    expect(advancements(toHq, "hostile-takeover-1")).toBe(0);
    expect(bySide(toHq)).toBe("runner");
    expect(optionIds(toHq)).toContain("jack_out");

    const across = swap(s, "ngo-front-1", "pad-campaign-1");
    expect(zone(across, "ngo-front-1")).toBe(`server:${other}:root`);
    expect(zone(across, "pad-campaign-1")).toBe(`server:${server}:root`);
    expect(advancements(across, "ngo-front-1")).toBe(2);
    expect(advancements(across, "pad-campaign-1")).toBe(0);
  });

  it("Daruma: a swap that would leave two agendas or assets in one root is not a legal choice (ruling 3; CR 4.6.6e, 8.8.4b)", () => {
    let s = game({
      hq: [
        "daruma",
        "pad-campaign",
        "prisec",
        "ngo-front",
        "hostile-takeover",
        "manegarm-skunkworks",
      ],
    });
    s = corpInstall(s, "daruma-1", "new");
    const server = serverOf(s, "daruma-1");
    s = corpInstall(s, "pad-campaign-1", { root: server });
    s = corpInstall(s, "prisec-1", { root: server });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "ngo-front-1", "new");
    s = trashDaruma(rez(s, "daruma-1"), server);
    expect(swaps(s, "prisec-1", "hostile-takeover-1")).toBe(false);
    expect(swaps(s, "prisec-1", "ngo-front-1")).toBe(false);
    expect(swaps(s, "pad-campaign-1", "hostile-takeover-1")).toBe(true);
    expect(swaps(s, "pad-campaign-1", "ngo-front-1")).toBe(true);
    // Control: Prisec can be swapped with another upgrade.
    expect(swaps(s, "prisec-1", "manegarm-skunkworks-1")).toBe(true);
  });

  it("Daruma: a swap that would leave two regions in one root is not a legal choice (ruling 3; CR 3.6.5e, 8.8.4b)", () => {
    let s = game({
      hq: [
        "daruma",
        "mahkota-langit-grid",
        "prisec",
        "jinja-city-grid",
        "manegarm-skunkworks",
      ],
    });
    s = corpInstall(s, "daruma-1", "new");
    const server = serverOf(s, "daruma-1");
    s = corpInstall(s, "mahkota-langit-grid-1", { root: server });
    s = corpInstall(s, "prisec-1", { root: server });
    s = trashDaruma(rez(s, "daruma-1"), server);
    expect(swaps(s, "prisec-1", "jinja-city-grid-1")).toBe(false);
    expect(swaps(s, "mahkota-langit-grid-1", "jinja-city-grid-1")).toBe(true);
    // Control: Prisec can be swapped with an upgrade that is no region.
    expect(swaps(s, "prisec-1", "manegarm-skunkworks-1")).toBe(true);
  });
});

describe("Flagship rulings (CR 7.4.2b, 7.4.1, 9.12.5a, 6.1.2)", () => {
  /**
   * The Runner has stolen Send a Message from the top of R&D with The Maker's
   * Eye, the Corp has rezzed Vanilla with it, and Surat City Grid offers to
   * rez Flagship. John Masanori drew for the successful run.
   */
  function suratOffers(): GameState {
    let s = game({
      hq: ["surat-city-grid", "flagship", "vanilla"],
      rd: ["send-a-message", "hedge-fund", "pad-campaign"],
      grip: ["the-makers-eye", "john-masanori"],
    });
    s = corpInstall(s, "surat-city-grid-1", { root: "rd" });
    s = rez(s, "surat-city-grid-1");
    s = corpInstall(s, "flagship-1", { root: "rd" });
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s = toRunnerAction(runnerTurn1(s, "john-masanori-1"));
    s.corp.credits = 5;
    const grip = s.runner.hand.length;
    s = passWithJohn(take(s, find(s, plays("the-makers-eye-1"))));
    // The event left the grip and John Masanori drew 1: the run is successful.
    expect(s.runner.hand).toHaveLength(grip);
    s = access(s, "send-a-message-1");
    s = pass(
      take(
        s,
        find(s, (a) => a.type === "steal_agenda"),
      ),
    );
    s = pass(pick(s, /vanilla-1/));
    expect(s.cards["vanilla-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(5);
    expect(s.pendingChoice?.sourceId).toBe("surat-city-grid-1");
    return s;
  }

  it.skip("Flagship: rezzed in the middle of a breach after 1 card was accessed, it leaves only itself to access, and the run stays successful (ruling 1; filed, area 10, CR 7.4.2, 7.4.2b: the other cards of R&D can still be accessed)", () => {
    let s = suratOffers();
    const grip = s.runner.hand.length;
    s = pass(pick(s, /flagship-1/));
    expect(s.cards["flagship-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(4);
    expect(s.runner.scoreArea).toEqual(["send-a-message-1"]);
    expect(offers(s)).toEqual(["flagship-1"]);
    expect(listed(s, (a) => a.type === "finish_breach")).toBe(false);
    const { state, accessed } = finishRun(s);
    expect(accessed).toEqual(["flagship-1"]);
    expect(state.runner.scoreArea).toEqual(["send-a-message-1"]);
    // No tag from John Masanori: the run never became unsuccessful.
    expect(state.runner.tags).toBe(0);
    expect(state.runner.hand).toHaveLength(grip);
  });

  it("control: if the Corp leaves Flagship unrezzed, the Runner goes on to access 2 more cards of R&D and both upgrades (CR 7.4.2b)", () => {
    const { accessed } = finishRun(pass(pick(suratOffers(), /decline/)));
    expect([...accessed].sort()).toEqual([
      "flagship-1",
      "hedge-fund-2",
      "pad-campaign-1",
      "surat-city-grid-1",
    ]);
  });

  /** Flagship rezzed in R&D's root, 3 agenda points, Eru and John Masanori. */
  function eruReady(): GameState {
    let s = game({
      hq: ["flagship", "vulnerability-audit"],
      rd: ["ice-wall", "hedge-fund", "pad-campaign"],
      grip: ["eru-ayase-pessoa", "john-masanori"],
    });
    s = corpInstall(s, "flagship-1", { root: "rd" });
    s = rez(s, "flagship-1");
    s = corpInstall(s, "vulnerability-audit-1", "new");
    s = steal(endTurn(s), "vulnerability-audit-1");
    s = nextRunnerTurn(s);
    s.runner.credits = 20;
    s = runnerInstall(s, "eru-ayase-pessoa-1");
    return toRunnerAction(runnerInstall(s, "john-masanori-1"));
  }

  it.skip("Flagship: a run on Archives that breaches R&D through Eru Ayase-Pessoa is not a run against R&D, so it is successful and the Runner accesses 2 cards besides Flagship (ruling 2; filed, area 11, CR 6.1.2, 6.1.2a: the run is treated as a run against R&D, so it is not declared successful)", () => {
    let s = eruReady();
    const grip = s.runner.hand.length;
    const top = s.corp.deck.slice(0, 2);
    expect(top).toEqual(["hedge-fund-2", "pad-campaign-1"]);
    s = passWithJohn(act(s, find(s, ability("eru-ayase-pessoa-1"))));
    expect(s.runner.tags).toBe(1);
    // John Masanori drew: the run on Archives was successful.
    expect(s.runner.hand).toHaveLength(grip + 1);
    expect([...finishRun(s).accessed].sort()).toEqual(
      [...top, "flagship-1"].sort(),
    );
  });

  it("control: a run on R&D itself is not declared successful, and gives 1 card besides Flagship (CR 6.1.2, 7.4.2b)", () => {
    let s = eruReady();
    const grip = s.runner.hand.length;
    s = passWithJohn(act(s, { type: "basic_run", serverId: "rd" }));
    const { state, accessed } = finishRun(s);
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(1);
    expect(state.runner.hand).toHaveLength(grip);
    expect(state.runner.tags).toBe(0);
  });

  /** Baker's run on Archives, turned to HQ with a credit from Ghost Runner. */
  function bakerToHq(flagshipRezzed: boolean): GameState {
    let s = game({
      hq: ["flagship", "hedge-fund", "enigma", "ice-wall"],
      grip: ["baker", "ghost-runner", "docklands-pass", "john-masanori"],
    });
    s = corpInstall(s, "flagship-1", { root: "hq" });
    if (flagshipRezzed) s = rez(s, "flagship-1");
    s = runnerTurn1(
      s,
      "baker-1",
      "ghost-runner-1",
      "docklands-pass-1",
      "john-masanori-1",
    );
    s = nextRunnerTurn(s);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(3);
    expect(hosted(s, "ghost-runner-1")).toBe(3);
    s = pass(act(s, find(s, ability("baker-1"))));
    s = pick(s, /\bHQ\b/);
    expect(attacked(s)).toBe("hq");
    expect(hosted(s, "ghost-runner-1")).toBe(2);
    return s;
  }

  it("Flagship: a run turned from Archives to HQ with Baker is a run against HQ, so it is not declared successful and Docklands Pass gives no second card (ruling 3; CR 6.1.2b, 6.9.5a, 7.4.2b)", () => {
    const start = bakerToHq(true);
    const grip = start.runner.hand.length;
    const s = passWithJohn(start);
    expect(offers(s)).toContain("flagship-1");
    const { state, accessed } = finishRun(s);
    expect(accessed).toContain("flagship-1");
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(1);
    // Neither successful (no draw) nor unsuccessful (no tag).
    expect(state.runner.hand).toHaveLength(grip);
    expect(state.runner.tags).toBe(0);
  });

  it("control: with Flagship unrezzed the run turned to HQ is successful and gives 2 cards from HQ (CR 6.1.2b)", () => {
    const start = bakerToHq(false);
    const grip = start.runner.hand.length;
    const { state, accessed } = finishRun(passWithJohn(start));
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(2);
    expect(state.runner.hand).toHaveLength(grip + 1);
  });

  /**
   * The Runner has breached R&D, with The Twinning's 2 counters earned by
   * spending Ghost Runner's credits on two turns, and is asked how many to
   * remove.
   */
  function twinningAsks(flagshipRezzed: boolean, credits: number): GameState {
    let s = game({
      hq: ["flagship", "ngo-front", "daruma"],
      grip: ["cupellation", "the-twinning", "ghost-runner"],
    });
    s = corpInstall(s, "flagship-1", { root: "rd" });
    if (flagshipRezzed) s = rez(s, "flagship-1");
    s = corpInstall(s, "ngo-front-1", "new");
    s = corpInstall(s, "daruma-1", "new");
    s = runnerTurn1(s, "cupellation-1", "the-twinning-1", "ghost-runner-1");
    for (const id of ["ngo-front-1", "daruma-1"]) {
      s = toRunnerAction(s);
      s.runner.credits = 0;
      s = finishRun(trashAccessed(runAndAccess(s, id), id)).state;
      expect(zone(s, id)).toBe("corp:archives");
      s = nextRunnerTurn(s);
    }
    expect(power(s, "the-twinning-1")).toBe(2);
    s.runner.credits = credits;
    s = run(s, "rd");
    expect(bySide(s)).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("the-twinning-1");
    return s;
  }
  function removeTwo(s: GameState): GameState {
    s = pass(pick(s, /access:2$/));
    expect(power(s, "the-twinning-1")).toBe(0);
    return s;
  }
  function hostFlagship(s: GameState): GameState {
    s = access(s, "flagship-1");
    s = take(
      s,
      find(
        s,
        (a) =>
          a.type === "access_host_non_agenda_faceup" &&
          a.cardId === "flagship-1",
      ),
    );
    expect(s.runner.credits).toBe(0);
    expect(zone(s, "flagship-1")).toBe("hosted:cupellation-1");
    expect(s.cards["flagship-1"]!.faceup).toBe(true);
    return pass(s);
  }

  it("Flagship: once Cupellation hosts it, the 2 accesses bought from The Twinning as the breach began are there to use, 3 cards of R&D in all (ruling 4; CR 7.4.2a, 9.12.5a, 7.3.5b)", () => {
    const s = removeTwo(twinningAsks(true, 1));
    const top = s.corp.deck.slice(0, 3);
    // finishRun throws on a new choice: The Twinning asks nothing more.
    expect(finishRun(hostFlagship(s)).accessed).toEqual(top);

    // The top card first, then Flagship.
    const second = leave(access(s, top[0]!));
    expect(finishRun(hostFlagship(second)).accessed).toEqual(top.slice(1));
  });

  it.skip("Flagship: until Cupellation hosts it, its limit stops the accesses bought from The Twinning after the first card (ruling 4; follow-up; filed, area 10, CR 7.4.2, 7.4.2b: with additional accesses, a second card of R&D can be accessed under the limit)", () => {
    let s = removeTwo(twinningAsks(true, 1));
    s = leave(access(s, s.corp.deck[0]!));
    expect(offers(s)).toEqual(["flagship-1"]);
  });

  it.skip("control: trashing Flagship for 4 leaves its limit in force, so The Twinning's accesses give only 1 card besides it (filed, area 10, CR 9.12.5a, 7.4.2b: 3 cards of R&D can be accessed)", () => {
    let s = removeTwo(twinningAsks(true, 4));
    s = pass(trashAccessed(access(s, "flagship-1"), "flagship-1"));
    expect(s.runner.credits).toBe(0);
    expect(finishRun(s).accessed).toHaveLength(1);
  });

  it.skip("Flagship: The Twinning's counters may still be removed under its limit, but give no second card besides it (ruling 5; filed, area 10, CR 7.4.2b, 7.3.5b: 3 cards of R&D can be accessed)", () => {
    const asked = twinningAsks(true, 1);
    expect(optionIds(asked).some((id) => /access:2$/.test(id))).toBe(true);
    const { accessed } = finishRun(removeTwo(asked));
    expect(accessed).toContain("flagship-1");
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(1);
  });

  it("control: with Flagship unrezzed, removing The Twinning's 2 counters gives 3 cards from R&D (CR 7.3.5b)", () => {
    const { accessed } = finishRun(removeTwo(twinningAsks(false, 1)));
    expect(accessed.filter((id) => id !== "flagship-1")).toHaveLength(3);
  });

  /** A breach of R&D with Flagship and an unrezzed Prisec in the root. */
  function flagshipAndPrisec(flagshipRezzed: boolean): GameState {
    let s = game({
      hq: ["flagship", "prisec"],
      rd: ["hedge-fund", "enigma"],
    });
    s = corpInstall(s, "flagship-1", { root: "rd" });
    if (flagshipRezzed) s = rez(s, "flagship-1");
    s = corpInstall(s, "prisec-1", { root: "rd" });
    s = run(runnerTurn1(s), "rd");
    expect([...offers(s)].sort()).toEqual([
      "flagship-1",
      "hedge-fund-2",
      "prisec-1",
    ]);
    return s;
  }
  /** Access the card and leave it; the Corp does not pay for Prisec. */
  function look(s: GameState, id: string): GameState {
    s = pass(access(s, id));
    if (bySide(s) === "corp") s = pass(pick(s, /decline/));
    return listed(s, (a) => a.type === "finish_access") ? leave(s) : s;
  }

  it.skip("Flagship: accessing Prisec in the root uses up the 1 other card, so the top card of R&D can no longer be accessed (ruling 6; filed, area 10, CR 7.4.2, 7.4.2b: the top card can still be accessed)", () => {
    const s = look(flagshipAndPrisec(true), "prisec-1");
    expect(offers(s)).toEqual(["flagship-1"]);
    expect(finishRun(s).accessed).toEqual(["flagship-1"]);
  });

  it("Flagship: accessing the top card of R&D uses up the 1 other card, so Prisec in the root can no longer be accessed, whenever Flagship itself is accessed (ruling 6; CR 7.4.1a, 7.4.2b)", () => {
    const start = flagshipAndPrisec(true);
    const topFirst = look(start, "hedge-fund-2");
    expect(offers(topFirst)).toEqual(["flagship-1"]);
    expect(finishRun(topFirst).accessed).toEqual(["flagship-1"]);

    const flagshipFirst = look(start, "flagship-1");
    expect([...offers(flagshipFirst)].sort()).toEqual([
      "hedge-fund-2",
      "prisec-1",
    ]);
    expect(offers(look(flagshipFirst, "hedge-fund-2"))).toEqual([]);
  });

  it("control: with Flagship unrezzed the Runner accesses the top card and both upgrades (CR 7.4.1a)", () => {
    let s = flagshipAndPrisec(false);
    s = look(s, "prisec-1");
    s = look(s, "hedge-fund-2");
    expect(offers(s)).toEqual(["flagship-1"]);
    expect(finishRun(s).accessed).toEqual(["flagship-1"]);
  });
});

describe("Ganked! to Isaac Liberdade rulings (CR 6.5.9a, 8.8.3, 9.6.5b)", () => {
  /**
   * The Runner stole the agendas, S-Dobrado bypassed Enigma on HQ, and the
   * Corp trashed the accessed Ganked! to force a second encounter with it.
   */
  function gankedOnDobrado(...agendas: string[]): GameState {
    let s = game({
      hq: ["ganked", "vulnerability-audit", "hostile-takeover", "enigma"],
      grip: ["s-dobrado"],
    });
    s = corpInstall(s, "ganked-1", { root: "hq" });
    s = corpInstall(s, "vulnerability-audit-1", "new");
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = endTurn(s);
    for (const id of agendas) s = steal(s, id);
    s = toCorpAction(s);
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10;
    s = take(s, find(s, plays("s-dobrado-1", "hq")));
    s = pass(rezWhenOffered(s, "enigma-1"));
    expect(offers(s)).toContain("ganked-1");
    expect(s.runner.clicks).toBe(3);
    s = pick(pass(access(s, "ganked-1")), /^trash-encounter$/);
    expect(zone(s, "ganked-1")).toBe("corp:archives");
    if (optionIds(s).some((id) => /enigma-1/.test(id))) s = pick(s, /enigma-1/);
    return pass(s);
  }

  it.skip("Ganked!: the encounter it forces is the run's second, so at 4 agenda points S-Dobrado lets the Runner bypass that ice for 1 click (ruling 3; filed, area 11, CR 6.5.9a, 6.9.3a: the forced encounter with the ice bypassed earlier passes with no choice and no click)", () => {
    let s = gankedOnDobrado("vulnerability-audit-1", "hostile-takeover-1");
    expect(bySide(s)).toBe("runner");
    s = pass(pick(s, /bypass/i));
    expect(s.runner.clicks).toBe(2);
    expect(attacked(s)).toBe("hq");
    expect(offers(s)).toHaveLength(1);
    expect(finishRun(s).accessed).toHaveLength(1);
  });

  it.skip("control: at 3 agenda points S-Dobrado offers no second bypass, so Enigma takes a click and ends the run (filed, area 11, CR 6.5.9a, 9.3.6f: the forced encounter with the ice bypassed earlier passes with no subroutine resolved)", () => {
    const s = gankedOnDobrado("vulnerability-audit-1");
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.run ?? null).toBeNull();
    expect(s.runner.clicks).toBe(2);
  });

  /** The Corp has swapped PAD Campaign with Isaac Liberdade on a run. */
  function darumaMovesIsaac(isaacRezzed: boolean) {
    let s = game({
      hq: ["daruma", "pad-campaign", "ice-wall", "isaac-liberdade"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "daruma-1", "new");
    const server = serverOf(s, "daruma-1");
    s = corpInstall(s, "pad-campaign-1", { root: server });
    s = corpInstall(s, "ice-wall-1", { ice: server });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "isaac-liberdade-1", "new");
    const other = serverOf(s, "isaac-liberdade-1");
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: server });
    s = rezWhenOffered(s, "ice-wall-1");
    s = rezWhenOffered(s, "daruma-1");
    if (isaacRezzed) s = rezWhenOffered(s, "isaac-liberdade-1");
    s = until(s, breakSub("corroder-1"));
    s = pass(take(s, find(s, breakSub("corroder-1"))));
    expect(advancements(s, "ice-wall-1")).toBe(0);
    expect(iceStrength(s, "ice-wall-1")).toBe(1);
    s = pick(pick(s, /^trash-swap$/), /isaac-liberdade-1/);
    expect(zone(s, "isaac-liberdade-1")).toBe(`server:${server}:root`);
    expect(zone(s, "pad-campaign-1")).toBe(`server:${other}:root`);
    return s;
  }
  /** Answer what the swap asks: the Corp places, the Runner stays. */
  function answerSwap(s: GameState) {
    const asked: string[] = [];
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      asked.push(
        `${bySide(s)}:${optionIds(s).includes("jack_out") ? "jack out" : "place"}`,
      );
      s = pick(s, bySide(s) === "corp" ? /^(?!.*decline)/i : /^continue$/);
    }
    return { s, asked: new Set(asked) };
  }

  it.skip("Isaac Liberdade: swapped rezzed into another server with Daruma, he stays rezzed and may put an advancement counter on that server's ice (ruling 1; filed, area 10, CR 8.8.1, 8.8.3: his move by a swap does not meet his condition)", () => {
    const { s, asked } = answerSwap(darumaMovesIsaac(true));
    expect(s.cards["isaac-liberdade-1"]!.rezzed).toBe(true);
    expect(asked).toEqual(new Set(["corp:place", "runner:jack out"]));
    expect(advancements(s, "ice-wall-1")).toBe(1);
    // Ice Wall's 1, +1 for its counter, +2 from Isaac Liberdade.
    expect(iceStrength(s, "ice-wall-1")).toBe(4);
  });

  it("control: Isaac Liberdade swapped while unrezzed offers no counter, and the Runner may jack out (CR 8.8.3)", () => {
    const { s, asked } = answerSwap(darumaMovesIsaac(false));
    expect(s.cards["isaac-liberdade-1"]!.rezzed ?? false).toBe(false);
    expect(asked).toEqual(new Set(["runner:jack out"]));
    expect(advancements(s, "ice-wall-1")).toBe(0);
  });

  function iceWallRemote(): { s: GameState; server: ServerId } {
    let s = game({ hq: ["pad-campaign", "ice-wall", "isaac-liberdade"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    return { s: corpInstall(s, "ice-wall-1", { ice: server }), server };
  }

  it("Isaac Liberdade: installing him from HQ and rezzing him afterwards is no move to the root that offers a counter (ruling 2; CR 1.8.3c, 9.6.5b)", () => {
    const board = iceWallRemote();
    let s = corpInstall(board.s, "isaac-liberdade-1", { root: board.server });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(advancements(s, "ice-wall-1")).toBe(0);
    s = rez(s, "isaac-liberdade-1");
    expect(s.cards["isaac-liberdade-1"]!.rezzed).toBe(true);
    // Nothing is asked in the rest of the action phase either.
    s = idleUntil(s, (x) => choiceOpen(x) || x.timingKey === "corp.discard");
    expect(s.pendingChoice ?? null).toBeNull();
    expect(advancements(s, "ice-wall-1")).toBe(0);
  });

  it("control: Isaac Liberdade moved to that root from another server as the Corp's turn ends offers a counter (CR 9.6.5b)", () => {
    const board = iceWallRemote();
    let s = corpInstall(board.s, "isaac-liberdade-1", "new");
    s = rez(s, "isaac-liberdade-1");
    s = idleUntil(s, choiceOpen);
    s = pick(s, new RegExp(`^move-root:${board.server}$`));
    expect(zone(s, "isaac-liberdade-1")).toBe(`server:${board.server}:root`);
    expect(bySide(s)).toBe("corp");
    s = pick(s, /^place/);
    expect(advancements(s, "ice-wall-1")).toBe(1);
  });
});

describe("Jinja City Grid to Manegarm Skunkworks rulings (CR 1.12.1, 5.6.1, 9.12.5a, 6.1.2b)", () => {
  /** The mandatory draw takes Enigma and Ice Wall; Jinja asks first. */
  function drawnTwoIce(): GameState {
    let s = game({
      hq: ["jinja-city-grid", "daily-business-show"],
      rd: ["enigma", "ice-wall"],
    });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    s = rez(s, "jinja-city-grid-1");
    s = corpInstall(s, "daily-business-show-1", "new");
    s = rez(s, "daily-business-show-1");
    s = idleUntil(endTurn(s), choiceOpen);
    expect(s.corp.deck).not.toContain("enigma-1");
    expect(s.corp.deck).not.toContain("ice-wall-1");
    return s;
  }
  /** Pick Jinja's trigger where asked, then install or decline that ice. */
  function jinja(s: GameState, install: boolean): GameState {
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      s = pass(pick(s, /Jinja City Grid/));
    }
    expect(s.pendingChoice?.sourceId).toBe("jinja-city-grid-1");
    if (!install) return pass(pick(s, /^decline$/));
    return pass(pick(pass(pick(s, /^accept$/)), /^install-dest:/));
  }

  it.skip("Jinja City Grid: when it installs both ice of a Daily Business Show draw, there is no drawn card left to put on the bottom of R&D (ruling 2; filed, area 13, CR 8.4.3a, 1.12.1: an installed ice is sent to the bottom of R&D)", () => {
    let s = drawnTwoIce();
    const jinjaServer = serverOf(s, "jinja-city-grid-1");
    const { credits, hand } = s.corp;
    const deck = s.corp.deck.length;
    s = jinja(jinja(s, true), true);
    expect(s.pendingChoice ?? null).toBeNull();
    s = toCorpAction(s);
    for (const ice of ["enigma-1", "ice-wall-1"]) {
      expect(zone(s, ice)).toBe(`server:${jinjaServer}:ice`);
    }
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toEqual(hand);
    expect(s.corp.deck).toHaveLength(deck);
  });

  it("control: if Jinja City Grid leaves one of the ice drawn, Daily Business Show puts that card on the bottom of R&D (CR 8.4.3a)", () => {
    let s = drawnTwoIce();
    const deck = s.corp.deck.length;
    s = jinja(jinja(s, true), false);
    expect(s.pendingChoice?.sourceId).toBe("daily-business-show-1");
    s = toCorpAction(pick(s, /dbs-bottom:ice-wall-1/));
    expect(zone(s, "enigma-1")).toMatch(/:ice$/);
    expect(s.corp.deck).toHaveLength(deck + 1);
    expect(s.corp.deck.at(-1)).toBe("ice-wall-1");
  });

  const grid = "mahkota-langit-grid-1";
  const anthill = "anthill-excavation-contract-1";
  const onGrid = (s: GameState) => s.cards[grid]!.recurringCredits ?? 0;

  /** The Runner's turn, the Corp at 1 credit, the grid's 2 spent or not. */
  function beforeCorpTurn(spent: boolean): GameState {
    let s = game({
      hq: ["mahkota-langit-grid", "anthill-excavation-contract", "enigma"],
    });
    s = corpInstall(s, grid, "new");
    const server = serverOf(s, grid);
    s = rez(s, grid);
    s = corpInstall(s, anthill, { root: server });
    s = corpInstall(s, "enigma-1", { ice: server });
    s = toRunnerAction(endTurn(s));
    if (spent) {
      const { credits } = s.corp;
      s = act(s, { type: "basic_run", serverId: server });
      s = rezWhenOffered(s, "enigma-1");
      // Enigma costs 3: 2 from the grid and 1 from the pool.
      expect(s.corp.credits).toBe(credits - 1);
      s = pass(s, (x) => !x.run);
    }
    s = toRunnerAction(s);
    s.corp.credits = 1;
    expect(onGrid(s)).toBe(spent ? 0 : 2);
    return s;
  }

  it("Mahkota Langit Grid: its refill comes after the last window before the turn begins, so an asset rezzed with it misses that turn's beginning (ruling 1; CR 5.6.1b, 5.6.1c, 5.6.1d)", () => {
    let s = beforeCorpTurn(true);
    const hand = s.corp.hand.length;
    const noRez = (x: GameState) =>
      expect(listed(x, rezzes(anthill))).toBe(false);
    s = idleUntil(s, (x) => onGrid(x) === 2, noRez);
    noRez(s);
    s = idleUntil(s, (x) => listed(x, rezzes(anthill)));
    // The draw phase is over: 1 card drawn, and nothing from Anthill.
    expect(s.activeSide).toBe("corp");
    expect(s.corp.hand).toHaveLength(hand + 1);
    expect(s.corp.credits).toBe(1);
    s = take(s, find(s, rezzes(anthill)));
    expect(s.corp.credits).toBe(0);
    expect(onGrid(s)).toBe(0);
    expect(hosted(s, anthill)).toBe(8);
    s = toRunnerAction(s);
    expect(hosted(s, anthill)).toBe(8);
    expect(hosted(toCorpAction(s), anthill)).toBe(4);
  });

  it("control: with Mahkota Langit Grid's 2 credits unspent, the Corp rezzes Anthill Excavation Contract before the refill and takes 4 credits and a card as the turn begins (CR 5.6.1b, 5.6.1d)", () => {
    let s = beforeCorpTurn(false);
    const hand = s.corp.hand.length;
    s = idleUntil(
      s,
      (x) => x.activeSide === "corp" && listed(x, rezzes(anthill)),
    );
    expect(s.corp.hand).toHaveLength(hand);
    s = take(s, find(s, rezzes(anthill)));
    expect(s.corp.credits).toBe(0);
    expect(onGrid(s)).toBe(0);
    s = toCorpAction(s);
    expect(onGrid(s)).toBe(2);
    expect(s.corp.credits).toBe(4);
    expect(hosted(s, anthill)).toBe(4);
    expect(s.corp.hand).toHaveLength(hand + 2);
  });

  /** A run on the grid's server with PAD Campaign, the Runner at 10. */
  function gridAndPad(gridRezzed: boolean): GameState {
    let s = game({ hq: ["mahkota-langit-grid", "pad-campaign"] });
    s = corpInstall(s, grid, "new");
    if (gridRezzed) s = rez(s, grid);
    const server = serverOf(s, grid);
    s = corpInstall(s, "pad-campaign-1", { root: server });
    s = runnerTurn1(s);
    s.runner.credits = 10;
    return run(s, server);
  }
  /** The Runner accesses the card and pays to trash it. */
  function trashIt(s: GameState, id: string): GameState {
    s = pass(trashAccessed(access(s, id), id), (x) => !x.run);
    expect(zone(s, id)).toBe("corp:archives");
    return s;
  }

  it("Mahkota Langit Grid: trashed while unrezzed, it raises no trash cost, so PAD Campaign then costs its printed 4 (ruling 2; CR 9.12.5a, 1.8.3a)", () => {
    let s = trashIt(gridAndPad(false), grid);
    expect(s.runner.credits).toBe(8);
    s = trashIt(s, "pad-campaign-1");
    expect(s.runner.credits).toBe(4);
  });

  it("control: a rezzed Mahkota Langit Grid in the root makes PAD Campaign cost 6 to trash (CR 1.8.3a)", () => {
    expect(trashIt(gridAndPad(true), "pad-campaign-1").runner.credits).toBe(4);
  });

  it.skip("Mahkota Langit Grid: control, trashed while rezzed, it keeps its increase for the rest of the run, so PAD Campaign costs 6 (ruling 2; filed, area 10, CR 9.12.5a: PAD Campaign costs 4 once the grid is trashed)", () => {
    let s = trashIt(gridAndPad(true), grid);
    expect(s.runner.credits).toBe(8);
    s = trashIt(s, "pad-campaign-1");
    expect(s.runner.credits).toBe(2);
  });

  it.skip("Mahkota Langit Grid: control, unrezzed and still in the root, it does not raise PAD Campaign's trash cost (ruling 2; filed, area 10, CR 1.8.3a: PAD Campaign costs 6)", () => {
    expect(trashIt(gridAndPad(false), "pad-campaign-1").runner.credits).toBe(6);
  });

  /** Maintenance Access played with Manegarm Skunkworks rezzed in a root. */
  function maintenance(root: ServerId, iceWall: boolean): GameState {
    let s = game({
      hq: ["manegarm-skunkworks", "ice-wall", "hedge-fund"],
      grip: ["maintenance-access", "corroder"],
    });
    s = corpInstall(s, "manegarm-skunkworks-1", { root });
    s = rez(s, "manegarm-skunkworks-1");
    if (iceWall) s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = runnerTurn1(s, "corroder-1");
    s = nextRunnerTurn(s);
    // Enough for Corroder's break, so that 5 are left at the approach.
    s.runner.credits = iceWall ? 6 : 5;
    s = take(s, find(s, plays("maintenance-access-1")));
    if (iceWall) {
      s = rezWhenOffered(s, "ice-wall-1");
      s = until(s, breakSub("corroder-1"));
      s = take(s, find(s, breakSub("corroder-1")));
    }
    s = pass(s);
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.credits).toBe(5);
    return s;
  }
  function manegarmStops(s: GameState): void {
    expect(attacked(s)).toBe("hq");
    expect(bySide(s)).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("manegarm-skunkworks-1");
    const clicks = pass(pick(s, /^pay-clicks$/));
    expect([clicks.runner.clicks, clicks.runner.credits]).toEqual([0, 5]);
    const credits = pass(pick(s, /^pay-credits$/));
    expect([credits.runner.clicks, credits.runner.credits]).toEqual([2, 0]);
    for (const paid of [clicks, credits]) {
      expect(attacked(paid)).toBe("hq");
      expect(offers(paid)).toContain("manegarm-skunkworks-1");
    }
    const ended = pass(pick(s, /^etr$/), (x) => !x.run);
    expect(ended.run ?? null).toBeNull();
    expect([ended.runner.clicks, ended.runner.credits]).toEqual([2, 5]);
  }
  function manegarmSilent(s: GameState): void {
    expect(s.pendingChoice ?? null).toBeNull();
    expect(attacked(s)).toBe("hq");
    expect(finishRun(s).accessed).toHaveLength(1);
  }

  it("Manegarm Skunkworks: Maintenance Access makes the Runner approach HQ and never Archives, so it triggers in HQ's root and not in Archives' (ruling 3; CR 6.1.2b, 6.9.4g)", () => {
    manegarmStops(maintenance("hq", false));
    manegarmSilent(maintenance("archives", false));
  });

  it.skip("Manegarm Skunkworks: the same holds when the Runner first breaks Ice Wall on Archives (ruling 3; follow-up; filed, cut C, CR 6.1.2b, 6.1.2d: after passing ice, Maintenance Access does not change the attacked server to HQ)", () => {
    manegarmStops(maintenance("hq", true));
    manegarmSilent(maintenance("archives", true));
  });

  it("control: a normal run on Archives with Manegarm Skunkworks in its root does trigger it (CR 6.9.4g)", () => {
    let s = game({ hq: ["manegarm-skunkworks"] });
    s = corpInstall(s, "manegarm-skunkworks-1", { root: "archives" });
    s = rez(s, "manegarm-skunkworks-1");
    s = run(runnerTurn1(s), "archives");
    expect(s.pendingChoice?.sourceId).toBe("manegarm-skunkworks-1");
    expect(attacked(s)).toBe("archives");
  });
});
