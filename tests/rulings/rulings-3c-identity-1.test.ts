/**
 * Official rulings on identities, TL-rulings-3c batch identity-1 (CR audit
 * tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves; the expected values come from the
 * printed text and the CR (v26.03), not from the engine. A test the engine
 * fails is skipped, with its rule and area in the title.
 *
 * Nova Initiumia: Catalyst & Impetus (ruling 1) is about building a deck, so
 * no game reaches it.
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
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { accessFromHq } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import { must, optionIds, paidAbility, pick } from "./rulings-helpers.js";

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

/** A Corp identity whose one ability (bioroid ice strength) acts in none of these games. */
const PLAIN_CORP = "haas-bioroid-stronger-together";

/**
 * A new game with 12 Hedge Funds under the dealt R&D, so no draw or access
 * runs out, and 40 credits for the Corp's installs and rezzes: how the Corp
 * has them is not what these tests are about.
 */
function game(cards: Deal): GameState {
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    ...cards,
    rd: [
      ...(cards.rd ?? []),
      ...Array.from({ length: 12 }, () => "hedge-fund"),
    ],
  });
  s.corp.credits = 40;
  return s;
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** The card whose ability opened the choice, or undefined with no choice open. */
const chooserCard = (s: GameState) => s.pendingChoice?.sourceId;

/** The first listed action of this type (on this card, when named). */
function find(s: GameState, type: Action["type"], cardId?: string): Action {
  const found = legalActions(s).find(
    (a) =>
      a.type === type &&
      (cardId === undefined || ("cardId" in a && a.cardId === cardId)),
  );
  if (!found) {
    throw new Error(
      `${type} ${cardId ?? ""} is not listed at ${s.timingKey} (${legalActions(
        s,
      )
        .map((a) => a.type)
        .join(", ")})`,
    );
  }
  return found;
}

const listed = (s: GameState, type: Action["type"], cardId?: string) =>
  legalActions(s).some(
    (a) =>
      a.type === type &&
      (cardId === undefined || ("cardId" in a && a.cardId === cardId)),
  );

/** Use the card's paid ability that is offered. */
const use = (s: GameState, cardId: string) => must(s, paidAbility(s, cardId)!);

const startRunOn = (s: GameState, serverId: ServerId) =>
  act(toRunnerAction(s), { type: "basic_run", serverId });

/** Play an event that starts a run, on `serverId` when it has a choice. */
function playRunEvent(s: GameState, cardId: string, serverId?: ServerId) {
  s = toRunnerAction(s);
  const played = legalActions(s).find(
    (a) =>
      a.type === "play_event" &&
      a.cardId === cardId &&
      (serverId === undefined || a.serverId === serverId),
  );
  expect(played, `${cardId} can be played`).toBeDefined();
  return must(s, played!);
}

interface GoOn {
  /** Corp cards rezzed as soon as the engine lists it. */
  rez?: readonly string[];
  /** A part of the option id that answers each choice, in order. */
  answers?: readonly string[];
  stop?: (s: GameState) => boolean;
}

/**
 * Go on with the run passively (no jack out, damage accepted, agendas
 * stolen, accesses taken as offered) until it ends, `stop` holds, or a
 * choice opens that `answers` has no answer left for. Also returns the
 * cards accessed on the way, in order.
 */
function goOn(s: GameState, options: GoOn = {}) {
  const { rez: rezzes = [], stop = () => false } = options;
  const answers = [...(options.answers ?? [])];
  const accessed: string[] = [];
  for (let i = 0; i < 200 && (s.run || s.pendingChoice) && !stop(s); i++) {
    if (s.pendingChoice) {
      if (optionIds(s).join() === "breach") {
        s = pick(s, "breach");
        continue;
      }
      const answer = answers.shift();
      if (answer === undefined) break;
      s = pick(s, answer);
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezzes.includes(a.cardId)) ??
      (
        [
          "access_card",
          "steal_agenda",
          "finish_access",
          "finish_breach",
          "accept_damage",
          "continue_run",
          "pass_window",
        ] as const
      )
        .map((type) => legal.find((a) => a.type === type))
        .find(Boolean);
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    if (next.type !== "access_card") {
      s = must(s, next);
      continue;
    }
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(result.error);
    // From HQ the action names no card, and the result says which it was.
    accessed.push(result.accessedCardId ?? next.cardId);
    s = result.state;
  }
  expect(answers, "every choice was asked").toEqual([]);
  return { state: s, accessed };
}

const encountering = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

/** Break the subroutine at `subIndex` of the encountered ice. */
function breakSub(s: GameState, breakerId: string, subIndex: number) {
  const found = legalActions(s).find(
    (a) =>
      a.type === "break_subroutine" &&
      a.breakerId === breakerId &&
      a.subIndex === subIndex,
  );
  expect(found, `${breakerId} breaks subroutine ${subIndex}`).toBeDefined();
  return must(s, found!);
}

/** How the Runner sees the ice protecting a server, outermost first. */
const iceSeen = (s: GameState, server: ServerId) =>
  engineIdView(s, "runner").servers.find((x) => x.id === server)?.ice ?? [];

/**
 * After a terminal operation: the Corp reaches its discard phase without an
 * action window on the way (CR 5.4.3e), then the Runner's turn begins.
 */
function expectActionPhaseOver(s: GameState): void {
  s = walk(
    s,
    (x) => x.timingKey === "corp.discard" || x.timingKey === "corp.takeAction",
  );
  expect(s.timingKey).toBe("corp.discard");
  s = toRunnerAction(s);
  expect(s.activeSide).toBe("runner");
  expect(s.corp.clicks).toBe(0);
}

// ---------------------------------------------------------------------------
// Mercury: Chrome Libertador
// ---------------------------------------------------------------------------

describe("Mercury: Chrome Libertador (CR 6.5.7c, 9.8.5, 9.3.6g, 7.3.5b, 6.7.4b)", () => {
  const MERCURY = "mercury-chrome-libertador-1";

  it.skip("Mercury: passing Konjin, which has no subroutines, is not breaking one, so she may access 1 more card (ruling 1; filed, area 11, CR 10.14.6d: matching bids start Konjin's psi game again without end)", () => {
    let s = game({
      runnerIdentity: "mercury-chrome-libertador",
      hq: ["konjin"],
    });
    s = corpInstall(s, "konjin-1", { ice: "rd" });
    s = startRunOn(s, "rd");
    s = walk(s, (x) => listed(x, "psi_runner_bid"), { rez: ["konjin-1"] });
    s = must(s, { type: "psi_runner_bid", amount: 0 });
    s = must(s, { type: "psi_corp_bid", amount: 0 });
    // The bids match, so Konjin does nothing more.
    expect(listed(s, "psi_runner_bid")).toBe(false);
    s = goOn(s).state;
    expect(chooserCard(s)).toBe(MERCURY);
    const top = s.corp.deck.slice(0, 2);
    expect(goOn(s, { answers: ["mercury-bonus"] }).accessed).toEqual(top);
  });

  it("Mercury: control, after Corroder breaks Ice Wall's subroutine she is offered nothing and accesses 1 card (ruling 1)", () => {
    let s = game({
      runnerIdentity: "mercury-chrome-libertador",
      hq: ["ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = runnerInstall(toRunnerAction(s), "corroder-1");
    s = goOn(startRunOn(s, "rd"), {
      rez: ["ice-wall-1"],
      stop: encountering("ice-wall-1"),
    }).state;
    const top = s.corp.deck.slice(0, 1);
    const { state, accessed } = goOn(breakSub(s, "corroder-1", 0));
    expect(state.pendingChoice).toBeNull();
    expect(accessed).toEqual(top);
  });

  it("Mercury: with Divide and Conquer the extra access goes to HQ or to R&D, never both, and is offered again when declined (ruling 2)", () => {
    const start = goOn(
      playRunEvent(
        game({
          runnerIdentity: "mercury-chrome-libertador",
          hq: ["enigma", "ice-wall", "pad-campaign"],
          grip: ["divide-and-conquer"],
        }),
        "divide-and-conquer-1",
      ),
    );
    const from = (s: GameState, accessed: readonly string[]) => [
      accessed.filter((id) => zone(s, id) === "corp:hq").length,
      accessed.filter((id) => zone(s, id) === "corp:rd").length,
    ];
    expect(start.accessed).toEqual([]);
    expect(chooserCard(start.state)).toBe(MERCURY);

    const used = goOn(start.state, { answers: ["mercury-bonus"] });
    expect(used.state.pendingChoice).toBeNull();
    expect(from(used.state, used.accessed)).toEqual([2, 1]);

    const declined = goOn(start.state, { answers: ["decline"] });
    expect(from(declined.state, declined.accessed)).toEqual([1, 0]);
    expect(chooserCard(declined.state)).toBe(MERCURY);
    const later = goOn(declined.state, { answers: ["mercury-bonus"] });
    expect(later.state.pendingChoice).toBeNull();
    expect(from(later.state, later.accessed)).toEqual([0, 2]);

    const never = goOn(declined.state, { answers: ["decline"] });
    expect(from(never.state, never.accessed)).toEqual([0, 1]);
  });

  /** Eru Ayase-Pessoa installed; Ice Wall protects Archives if `ice`. */
  function eruRuns(ice: boolean): GameState {
    let s = game({
      runnerIdentity: "mercury-chrome-libertador",
      hq: ["ice-wall"],
      grip: ["eru-ayase-pessoa", "corroder"],
    });
    if (ice) s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = runnerInstall(toRunnerAction(s), "eru-ayase-pessoa-1");
    s = runnerInstall(s, "corroder-1");
    s = use(toRunnerAction(s), "eru-ayase-pessoa-1");
    expect(s.runner.tags).toBe(1);
    expect(s.run?.attackedServerId).toBe("archives");
    return s;
  }

  it("Mercury: with Eru Ayase-Pessoa's run on Archives, which breaches R&D instead, she may access 1 more card from R&D (ruling 3)", () => {
    const s = goOn(eruRuns(false)).state;
    expect(chooserCard(s)).toBe(MERCURY);
    const top = s.corp.deck.slice(0, 2);
    expect(goOn(s, { answers: ["mercury-bonus"] }).accessed).toEqual(top);
  });

  it("Mercury: control, breaking Ice Wall's subroutine on the way to Archives leaves 1 card accessed from R&D (ruling 3)", () => {
    const s = goOn(eruRuns(true), {
      rez: ["ice-wall-1"],
      stop: encountering("ice-wall-1"),
    }).state;
    const top = s.corp.deck.slice(0, 1);
    const { state, accessed } = goOn(breakSub(s, "corroder-1", 0));
    expect(state.pendingChoice).toBeNull();
    expect(accessed).toEqual(top);
  });
});

// ---------------------------------------------------------------------------
// MirrorMorph: Endless Iteration
// ---------------------------------------------------------------------------

describe("MirrorMorph: Endless Iteration (CR 5.2.2a, 5.2.2d, 5.2.5a, 5.2.5b, 5.6.2b)", () => {
  const MM = "mirrormorph-endless-iteration";
  const MIRROR = `${MM}-1`;
  const gainCredit: Action = { type: "basic_gain_credit" };
  const draw: Action = { type: "basic_draw" };

  /** One action, then play on to the Corp's next action. */
  const action = (s: GameState, a: Action) => toCorpAction(act(s, a));

  /** Petty Cash is in Archives on the Corp's second turn. */
  function pettyInArchives(cards: Deal, setUp = (s: GameState) => s) {
    let s = game(cards);
    s = setUp(play(s, "petty-cash-1"));
    s = toCorpAction(endTurn(s));
    expect(zone(s, "petty-cash-1")).toBe("corp:archives");
    return s;
  }

  /** Petty Cash's own ability: 3 to play, 5 credits, its click back, then it leaves the game. */
  function pettyFromArchives(s: GameState): GameState {
    const { credits, clicks } = s.corp;
    s = toCorpAction(use(s, "petty-cash-1"));
    expect(s.corp.credits).toBe(credits - 3 + 5);
    expect(s.corp.clicks).toBe(clicks);
    expect(zone(s, "petty-cash-1")).toBe("removed-from-game");
    return s;
  }

  it("MirrorMorph: Petty Cash's own ability is a different action from the basic play of an operation (ruling 2)", () => {
    let s = pettyInArchives({ corpIdentity: MM, hq: ["petty-cash"] });
    s = pettyFromArchives(s);
    s = toCorpAction(play(s, "hedge-fund-1"));
    s = act(s, draw);
    expect(chooserCard(s)).toBe(MIRROR);
    expect(s.pendingChoice?.chooser).toBe("corp");
  });

  it("MirrorMorph: control, two operations played from HQ are the same action, so it offers nothing (ruling 2)", () => {
    let s = pettyInArchives({
      corpIdentity: MM,
      hq: ["petty-cash", "petty-cash"],
    });
    s = toCorpAction(play(s, "petty-cash-2"));
    s = toCorpAction(play(s, "hedge-fund-1"));
    s = act(s, draw);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.clicks).toBe(0);
  });

  it("MirrorMorph: Wage Workers counts Petty Cash's own ability apart, so it pays after the third basic play (ruling 2)", () => {
    let s = pettyInArchives(
      {
        hq: ["petty-cash", "wage-workers", "hedge-fund", "hedge-fund"],
      },
      (x) => rez(corpInstall(x, "wage-workers-1", "new"), "wage-workers-1"),
    );
    s = pettyFromArchives(s);
    const start = s.corp.clicks;
    s = toCorpAction(play(s, "hedge-fund-1"));
    expect(s.corp.clicks).toBe(start - 1);
    s = toCorpAction(play(s, "hedge-fund-2"));
    expect(s.corp.clicks).toBe(start - 2);
    s = toCorpAction(play(s, "hedge-fund-3"));
    // One spent, one given by Wage Workers.
    expect(s.corp.clicks).toBe(start - 2);
  });

  /** The Runner's Employee Strike is active and the Corp has gained a credit and drawn. */
  function underStrike(): GameState {
    let s = game({
      corpIdentity: MM,
      hq: ["scarcity-of-resources", "hedge-fund"],
      grip: ["employee-strike"],
    });
    s = play(toRunnerAction(s), "employee-strike-1");
    s = action(toCorpAction(s), gainCredit);
    s = action(s, draw);
    expect(zone(s, "employee-strike-1")).toBe("runner:play-area");
    return s;
  }

  it("MirrorMorph: a current played as the third action ends Employee Strike in time for the offer (ruling 4)", () => {
    const s = play(underStrike(), "scarcity-of-resources-1");
    expect(zone(s, "employee-strike-1")).toBe("runner:heap");
    expect(chooserCard(s)).toBe(MIRROR);
  });

  it("MirrorMorph: control, with Employee Strike still active after the third action there is no offer (ruling 4)", () => {
    const s = play(underStrike(), "hedge-fund-1");
    expect(zone(s, "employee-strike-1")).toBe("runner:play-area");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.clicks).toBe(0);
  });

  const calvin = (s: GameState) => paidAbility(s, "calvin-b4l3y-1");

  it("MirrorMorph: Calvin B4L3Y installed as the third action cannot be rezzed before the offer, so his ability is not the extra action (ruling 4)", () => {
    let s = game({ corpIdentity: MM, hq: ["calvin-b4l3y"] });
    s = action(action(s, gainCredit), draw);
    // One step at a time, so no window is passed for the players.
    s = step(s, find(s, "basic_install", "calvin-b4l3y-1"));
    expect(chooserCard(s)).toBe(MIRROR);
    expect(listed(s, "rez_asset", "calvin-b4l3y-1")).toBe(false);
    s = step(s, { type: "choose_option", optionId: "extra-action" });
    expect(listed(s, "rez_asset", "calvin-b4l3y-1")).toBe(false);
    expect(calvin(s)).toBeUndefined();
    expect(listed(s, "play_operation", "hedge-fund-1")).toBe(true);
  });

  it("MirrorMorph: control, Calvin B4L3Y rezzed earlier can be the extra action (ruling 4)", () => {
    let s = game({ corpIdentity: MM, hq: ["calvin-b4l3y"] });
    s = rez(corpInstall(s, "calvin-b4l3y-1", "new"), "calvin-b4l3y-1");
    s = action(toCorpAction(s), gainCredit);
    s = pick(act(s, draw), "extra-action");
    expect(calvin(s)).toBeDefined();
    const inHq = s.corp.hand.length;
    s = use(s, "calvin-b4l3y-1");
    expect(s.corp.hand).toHaveLength(inHq + 2);
  });

  /**
   * The Corp's second turn: Clone Chip is installed, Clot is in the heap
   * (discarded to hand size) and the Runner has at least 3 credits.
   */
  function clotReady(hq: string[], setUp = (s: GameState) => s): GameState {
    let s = game({
      corpIdentity: MM,
      hq,
      grip: ["clone-chip", "clot", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = runnerInstall(toRunnerAction(setUp(s)), "clone-chip-1");
    s = act(s, draw);
    s = act(act(s, gainCredit), gainCredit);
    s = walk(s, (x) => x.timingKey === "corp.takeAction", {
      answer: () => "choose-card:clot-1",
    });
    expect(zone(s, "clot-1")).toBe("runner:heap");
    expect(s.runner.credits).toBeGreaterThanOrEqual(3);
    return s;
  }

  /** The Runner trashes Clone Chip in the open window to install Clot. */
  function installClot(s: GameState): GameState {
    s = walk(s, (x) => paidAbility(x, "clone-chip-1") !== undefined);
    s = use(s, "clone-chip-1");
    if (s.pendingChoice) s = pick(s, "clot-1");
    expect(zone(s, "clot-1")).toBe("runner:installed");
    return s;
  }

  /**
   * From the credit taken as the third action, Hostile Takeover needing 1
   * more counter: the extra action advances it and the Corp scores it, with
   * no point on the way at which the Runner may use Clone Chip.
   */
  function advanceAndScore(s: GameState): void {
    const chip = (x: GameState) => paidAbility(x, "clone-chip-1");
    s = step(s, gainCredit);
    expect(chooserCard(s)).toBe(MIRROR);
    s = step(s, { type: "choose_option", optionId: "extra-action" });
    expect(chip(s)).toBeUndefined();
    s = step(s, { type: "advance", cardId: "hostile-takeover-1" });
    expect(chip(s)).toBeUndefined();
    const { credits } = s.corp;
    s = step(s, { type: "score_agenda", cardId: "hostile-takeover-1" });
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.corp.credits).toBe(credits + 7);
    expect(s.corp.badPublicity).toBe(1);
  }

  /** Turn 2: Hostile Takeover installed, then 1 counter from Shipment from Kaguya. */
  function shipped(): GameState {
    let s = clotReady(["hostile-takeover", "shipment-from-kaguya"]);
    s = toCorpAction(corpInstall(s, "hostile-takeover-1", "new"));
    s = pick(play(s, "shipment-from-kaguya-1"), "hostile-takeover-1");
    if (s.pendingChoice) s = pick(s, "done");
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(1);
    return s;
  }

  it.skip("MirrorMorph: after an install, Shipment from Kaguya and a credit, the extra action advances Hostile Takeover and it is scored before Clone Chip can fetch Clot (ruling 4; filed, area 11, CR 5.2.5b: an operation that asks for a choice is not counted as an action, so nothing is offered)", () => {
    advanceAndScore(toCorpAction(shipped()));
  });

  /**
   * The same with SanSan City Grid rezzed on turn 1 in the server, so that
   * Hostile Takeover needs 1 counter less and no operation is played.
   */
  function besideSanSan(): GameState {
    let s = clotReady(["sansan-city-grid", "hostile-takeover"], (x) =>
      rez(corpInstall(x, "sansan-city-grid-1", "new"), "sansan-city-grid-1"),
    );
    const remote = serverOf(s, "sansan-city-grid-1");
    s = corpInstall(s, "hostile-takeover-1", { root: remote });
    return action(s, draw);
  }

  it("MirrorMorph: the Runner has no window between the third action and the extra one, nor before the Corp scores the agenda it advanced (ruling 4)", () => {
    advanceAndScore(besideSanSan());
  });

  it("MirrorMorph: control, Clot installed with Clone Chip before the third action stops the score this turn (ruling 4)", () => {
    let s = clotReady(["sansan-city-grid", "hostile-takeover"], (x) =>
      rez(corpInstall(x, "sansan-city-grid-1", "new"), "sansan-city-grid-1"),
    );
    const remote = serverOf(s, "sansan-city-grid-1");
    s = corpInstall(s, "hostile-takeover-1", { root: remote });
    s = installClot(act(toCorpAction(s), draw));
    s = act(toCorpAction(s), gainCredit);
    s = advance(pick(s, "extra-action"), "hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(1);
    expect(listed(s, "score_agenda")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// NBN: Reality Plus
// ---------------------------------------------------------------------------

describe("NBN: Reality Plus (CR 9.11.3, 9.6.5a, 10.3.5, 7.4.7a)", () => {
  const REALITY = "nbn-reality-plus-1";

  /** Transfer of Wealth's run on HQ, the Corp with `credits`, up to its first choice. */
  function transfer(credits: number, setUp = (s: GameState) => s) {
    let s = game({
      corpIdentity: "nbn-reality-plus",
      hq: ["funhouse"],
      grip: ["transfer-of-wealth"],
    });
    s = setUp(s);
    s = toRunnerAction(s);
    s.corp.credits = credits; // the amount the ruling is about
    const before = s.runner.credits;
    s = goOn(playRunEvent(s, "transfer-of-wealth-1", "hq")).state;
    return { s, before };
  }

  it.skip("NBN: Reality Plus: with Transfer of Wealth it resolves after the tag and the loss, and before the Runner gains credits (ruling 5; filed, area 11, CR 9.6.5a: the Runner has already gained them when the identity's choice opens)", () => {
    for (const [credits, lost] of [
      [5, 3],
      [2, 2],
    ] as const) {
      const { s, before } = transfer(credits);
      expect(chooserCard(s)).toBe(REALITY);
      expect(s.runner.tags).toBe(1);
      expect(s.corp.credits).toBe(credits - lost);
      expect(s.runner.credits).toBe(before);
      const after = goOn(pick(s, "gain2")).state;
      expect(after.corp.credits).toBe(credits - lost + 2);
      expect(after.runner.credits).toBe(before + 2 * lost);
    }
  });

  it("NBN: Reality Plus: its 2 credits come too late to be lost to Transfer of Wealth, so the Runner gains 6 from 5 credits and 4 from 2 (ruling 5)", () => {
    for (const [credits, end, gained] of [
      [5, 4, 6],
      [2, 2, 4],
    ] as const) {
      const { s, before } = transfer(credits);
      expect(chooserCard(s)).toBe(REALITY);
      const after = goOn(pick(s, "gain2")).state;
      expect(after.corp.credits).toBe(end);
      expect(after.runner.credits).toBe(before + gained);
    }
  });

  it("NBN: Reality Plus: control, after an earlier tag this turn Transfer of Wealth gives the Corp nothing (ruling 5)", () => {
    // The Runner takes Funhouse's tag on an earlier run this turn.
    const { s, before } = transfer(5, (x) => {
      x = corpInstall(x, "funhouse-1", { ice: "rd" });
      x = goOn(startRunOn(x, "rd"), {
        rez: ["funhouse-1"],
        answers: ["unless-pay", "gain2", "unless-pay"],
      }).state;
      expect(x.runner.tags).toBe(1);
      return x;
    });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.tags).toBe(2);
    expect(s.corp.credits).toBe(2);
    expect(s.runner.credits).toBe(before + 6);
  });

  /** The Maker's Eye with this top of R&D; the Corp pays for Behold!, then `reward`. */
  function makersEye(top: string[], reward: "draw2" | "gain2") {
    let s = game({
      corpIdentity: "nbn-reality-plus",
      rd: ["hedge-fund", ...top],
      grip: ["the-makers-eye"],
    });
    s = toRunnerAction(s);
    expect(s.corp.deck.slice(0, top.length)).toEqual(
      top.map((defId) => `${defId}-1`),
    );
    const { credits } = s.corp;
    const { state, accessed } = goOn(
      playRunEvent(s, "the-makers-eye-1", "rd"),
      {
        answers: ["pay", reward],
      },
    );
    expect(state.runner.tags).toBe(2);
    expect(state.corp.credits).toBe(credits - (reward === "draw2" ? 4 : 2));
    return { hand: state.corp.hand, accessed };
  }

  it("NBN: Reality Plus: cards it draws because of Behold! during a breach of R&D leave the deck, and the accesses go on from the new top (ruling 6)", () => {
    const second = makersEye(["ice-wall", "behold", "enigma"], "draw2");
    expect(second.accessed).toEqual(["ice-wall-1", "behold-1", "enigma-1"]);
    expect(second.hand).toEqual(
      expect.arrayContaining(["ice-wall-1", "behold-1"]),
    );

    const first = makersEye(
      ["behold", "ice-wall", "enigma", "vanilla"],
      "draw2",
    );
    expect(first.accessed).toEqual(["behold-1", "enigma-1", "vanilla-1"]);
    expect(first.hand).toEqual(
      expect.arrayContaining(["ice-wall-1", "behold-1"]),
    );
  });

  it("NBN: Reality Plus: control, when it gains credits instead the second access is the next card (ruling 6)", () => {
    const { accessed, hand } = makersEye(
      ["behold", "ice-wall", "enigma", "vanilla"],
      "gain2",
    );
    expect(accessed).toEqual(["behold-1", "ice-wall-1", "enigma-1"]);
    expect(hand).not.toContain("behold-1");
  });
});

// ---------------------------------------------------------------------------
// Terminal operations: Nebula Talent Management and Nuvem SA
// ---------------------------------------------------------------------------

describe("Nebula Talent Management: Making Stars (CR 5.4.3, 5.4.3e, 5.2.4, 5.6.3c)", () => {
  /** The Corp's second turn, the identity flipped on turn 1, after a run on Archives. */
  function flipped(): GameState {
    let s = game({
      corpIdentity: "nebula-talent-management-making-stars",
      hq: ["hedge-fund", "hedge-fund", "hard-hitting-news"],
    });
    s = toRunnerAction(play(s, "hedge-fund-1"));
    s = goOn(startRunOn(s, "archives")).state;
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(3);
    return s;
  }

  it.skip("Nebula Talent Management: on its flipped side, Hard-Hitting News as the first operation still ends the action phase, click or no click (ruling 1; filed, area 11, CR 5.4.3e: the click it gives is kept and the Corp gets another action)", () => {
    const s = play(flipped(), "hard-hitting-news-1");
    expect(s.runner.tags).toBe(4);
    expectActionPhaseOver(s);
  });

  it("Nebula Talent Management: control, on its flipped side Hedge Fund as the first operation gives a click, and the Corp goes on (ruling 1)", () => {
    const s = toCorpAction(play(flipped(), "hedge-fund-2"));
    expect(s.corp.clicks).toBe(3);
    expect(listed(s, "basic_gain_credit")).toBe(true);
  });
});

describe("Nuvem SA: Law of the Land (CR 5.4.3d, 8.6.7h, 9.2.8d, 10.12.1, 10.12.2)", () => {
  const NUVEM = "nuvem-sa-law-of-the-land-1";

  /** Hard-Hitting News has resolved on turn 2, with Enigma on top of R&D. */
  function newsPlayed(): GameState {
    let s = game({
      corpIdentity: "nuvem-sa-law-of-the-land",
      hq: ["hard-hitting-news"],
      rd: ["hedge-fund", "hedge-fund", "enigma"],
    });
    s = goOn(startRunOn(s, "archives")).state;
    s = toCorpAction(s);
    expect(s.corp.deck[0]).toBe("enigma-1");
    expect(s.corp.clicks).toBe(3);
    s = play(s, "hard-hitting-news-1");
    // The trace is over: the 4 tags are there when the identity asks.
    expect(s.runner.tags).toBe(4);
    expect(chooserCard(s)).toBe(NUVEM);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.some((o) => /Enigma/.test(o.label))).toBe(
      true,
    );
    return s;
  }

  it("Nuvem SA: after Hard-Hitting News the Corp still looks at the top of R&D and may trash it for 2 credits, then its action phase is over (ruling 1)", () => {
    const before = newsPlayed();
    const s = pick(before, "trash-top");
    expect(zone(s, "enigma-1")).toBe("corp:archives");
    expect(s.corp.credits).toBe(before.corp.credits + 2);
    expectActionPhaseOver(s);
  });

  it("Nuvem SA: control, leaving the card there gives no credits and R&D stays as it was (ruling 1)", () => {
    const before = newsPlayed();
    const s = pick(before, "leave-top");
    expect(s.corp.deck).toEqual(before.corp.deck);
    expect(s.corp.credits).toBe(before.corp.credits);
    expectActionPhaseOver(s);
  });

  /** Offworld Office is scored with Marrow installed; the sabotage of 1 trashes `hqCardIds`, or the top of R&D. */
  function sabotaged(from: "hq" | "rd") {
    let s = game({
      corpIdentity: "nuvem-sa-law-of-the-land",
      hq: ["offworld-office"],
      grip: ["marrow", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "offworld-office-1", "new");
    s = advance(s, "offworld-office-1");
    s = runnerInstall(toRunnerAction(s), "marrow-1");
    s = toCorpAction(s);
    for (let i = 0; i < 3; i++) s = advance(s, "offworld-office-1");
    const { credits, deck, hand } = s.corp;
    s = score(s, "offworld-office-1");
    s = must(s, {
      type: "resolve_sabotage",
      hqCardIds: from === "hq" ? [hand[0]!] : [],
    });
    return {
      gained: s.corp.credits - credits,
      trashed: s.corp.discardPile,
      top: deck[0],
      inHq: hand[0],
    };
  }

  it("Nuvem SA: the top of R&D trashed by the Corp for Marrow's sabotage pays it 2 credits (ruling 2)", () => {
    const { gained, trashed, top } = sabotaged("rd");
    expect(trashed).toEqual([top]);
    expect(gained).toBe(7 + 2);
  });

  it("Nuvem SA: control, a card trashed from HQ for the sabotage pays nothing (ruling 2)", () => {
    const { gained, trashed, inHq } = sabotaged("hq");
    expect(trashed).toEqual([inHq]);
    expect(gained).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// Nova Initiumia: Catalyst & Impetus
// ---------------------------------------------------------------------------

describe("Nova Initiumia: Catalyst & Impetus (CR 2.13.1, 2.13.2)", () => {
  /** Storgotic Resonator's counters after Tithe's net damage trashes the grip's one card. */
  function countersAfter(runnerIdentity: string, held: string) {
    let s = game({
      runnerIdentity,
      hq: ["storgotic-resonator", "tithe"],
      grip: [held],
    });
    s = corpInstall(s, "storgotic-resonator-1", "new");
    s = corpInstall(rez(s, "storgotic-resonator-1"), "tithe-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "runner-program-1");
    expect(s.runner.hand).toEqual([`${held}-1`]);
    s = goOn(startRunOn(s, "hq"), { rez: ["tithe-1"] }).state;
    expect(s.runner.discardPile).toEqual([`${held}-1`]);
    return s.cards["storgotic-resonator-1"]!.powerCounters ?? 0;
  }

  it.skip("Nova Initiumia: a neutral card does not match its faction, so Storgotic Resonator gets no counter when one is trashed (ruling 2; filed, area 10, CR 2.13.1: a neutral card counts as matching a neutral identity, so it gets 1)", () => {
    expect(
      countersAfter("nova-initiumia-catalyst-impetus", "sure-gamble"),
    ).toBe(0);
  });

  it("Nova Initiumia: control, Corroder trashed from Topan: Ormas Leader's grip gives Storgotic Resonator 1 counter (ruling 2)", () => {
    expect(countersAfter("topan-ormas-leader", "corroder")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Ob Superheavy Logistics: Extract. Export. Excel.
// ---------------------------------------------------------------------------

describe("Ob Superheavy Logistics: Extract. Export. Excel. (CR 1.16.10b, 1.16.10c, 8.7.2a, 9.2.8b, 8.5.8)", () => {
  const OB = "ob-superheavy-logistics-extract-export-excel";
  const BAZ = "barry-baz-wong-tri-maf-veteran";
  const WORD = "word-on-the-street-1";

  /**
   * On turn 2 the Corp scores Azef Protocol, trashing the rezzed Enigma for
   * it, and Ob installs and rezzes Whitespace, up to Baz's question. The
   * agenda was installed this turn (Biotic Labor for the clicks) or on turn
   * 1. The grip holds Marjanah and 3 Sure Gambles besides Word on the
   * Street.
   */
  function azefScored(installed: "this turn" | "turn 1", wordFirst = false) {
    let s = game({
      corpIdentity: OB,
      runnerIdentity: BAZ,
      hq: ["azef-protocol", "enigma", "biotic-labor"],
      rd: ["hedge-fund", "hedge-fund", "whitespace"],
      grip: ["word-on-the-street", "sure-gamble", "sure-gamble", "sure-gamble"],
      stack: ["easy-mark"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    if (installed === "turn 1") {
      s = corpInstall(s, "azef-protocol-1", "new");
      s = advance(s, "azef-protocol-1");
    }
    s = toRunnerAction(s);
    if (wordFirst) s = runnerInstall(s, WORD);
    s = goOn(startRunOn(s, "hq"), { rez: ["enigma-1"] }).state;
    if (s.pendingChoice) s = goOn(s, { answers: ["decline"] }).state;
    s = toCorpAction(s);
    if (installed === "this turn") {
      s = play(s, "biotic-labor-1");
      s = corpInstall(s, "azef-protocol-1", "new");
    }
    while ((s.cards["azef-protocol-1"]!.advancementCounters ?? 0) < 3) {
      s = advance(s, "azef-protocol-1");
    }
    s = pick(score(s, "azef-protocol-1"), "enigma-1");
    expect(zone(s, "enigma-1")).toBe("corp:archives");
    s = pick(pick(s, "search"), "whitespace-1");
    s = pick(s, "install-dest:hq");
    expect(s.cards["whitespace-1"]!.rezzed).toBe(true);
    expect(chooserCard(s)).toBe(`${BAZ}-1`);
    return s;
  }

  const corpPoints = (s: GameState) =>
    getPublicView(s, "corp").self.scorePoints;

  it.skip("Ob Superheavy Logistics: Word on the Street that Baz installs during the score adds no cost to an Azef Protocol installed this turn (ruling 22; filed, area 11, CR 1.16.10b: its additional cost is still taken after the others)", () => {
    const before = azefScored("this turn");
    const s = pick(before, WORD);
    expect(s.corp.scoreArea).toEqual(["azef-protocol-1"]);
    expect(corpPoints(s)).toBe(2);
    expect(zone(s, WORD)).toBe("runner:installed");
    expect(s.runner.credits).toBe(before.runner.credits - 2);
    // 2 of the 4 other cards go to the meat damage, and none is drawn.
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.runner.hand).toHaveLength(2);
  });

  it("Ob Superheavy Logistics: Word on the Street that Baz installs during the score pays the Runner when Azef Protocol was installed on an earlier turn (ruling 22)", () => {
    const before = azefScored("turn 1");
    const s = pick(before, WORD);
    expect(corpPoints(s)).toBe(2);
    expect(zone(s, WORD)).toBe("runner:heap");
    expect(s.runner.credits).toBe(before.runner.credits - 2 + 4);
    // 4 other cards, less 2 meat damage, plus the card drawn.
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.runner.hand).toHaveLength(3);
    expect(zone(s, "easy-mark-1")).not.toBe("runner:stack");
  });

  it.skip("Ob Superheavy Logistics: control, Word on the Street installed before the score starts must go to the Corp's score area, for 1 point less (ruling 22; filed, area 10, CR 8.1.4f: Word on the Street counts as rezzed in the Corp's score area)", () => {
    const s = pick(azefScored("this turn", true), "decline");
    expect(anyOrder(s.corp.scoreArea)).toEqual(
      anyOrder(["azef-protocol-1", WORD]),
    );
    expect(corpPoints(s)).toBe(1);
  });

  /** On turn 2 the Corp trashes the rezzed Funhouse, with Hostile Takeover scored on turn 1. */
  function funhouseTrashed(): GameState {
    let s = game({
      corpIdentity: OB,
      hq: ["hostile-takeover", "funhouse", "security-subcontract"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "biawak",
        "neural-katana",
        "enigma",
        "konjin",
        "ice-wall",
      ],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    s = score(s, "hostile-takeover-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    s = corpInstall(s, "security-subcontract-1", "new");
    s = rez(s, "security-subcontract-1");
    s = goOn(startRunOn(s, "hq"), {
      rez: ["funhouse-1"],
      answers: ["unless-instruction"],
    }).state;
    s = use(toCorpAction(s), "security-subcontract-1");
    if (chooserCard(s) !== `${OB}-1`) s = pick(s, "funhouse-1");
    expect(zone(s, "funhouse-1")).toBe("corp:archives");
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    return pick(s, "search");
  }

  it("Ob Superheavy Logistics: only the printed rez cost counts, so for Funhouse (5) it finds Neural Katana (4) and never Biawak, whatever could be forfeited (ruling 23)", () => {
    let s = funhouseTrashed();
    expect(optionIds(s)).toContain("choose-card:neural-katana-1");
    expect(optionIds(s).filter((id) => id.startsWith("choose-card:"))).toEqual([
      "choose-card:neural-katana-1",
    ]);
    const { credits } = s.corp;
    s = pick(pick(s, "neural-katana-1"), "install-dest:hq");
    expect(zone(s, "neural-katana-1")).toBe("server:hq:ice");
    expect(s.cards["neural-katana-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("Ob Superheavy Logistics: control, finding nothing installs nothing and R&D is shuffled (ruling 23)", () => {
    const before = funhouseTrashed();
    setRng(() => 0);
    const s = pick(before, "choose-cards-done");
    expect(s.servers.hq!.ice).toEqual([]);
    expect(zone(s, "neural-katana-1")).toBe("corp:rd");
    const order = toCorpAction(s).corp.deck;
    expect(order[0]).not.toBe("biawak-1");
    expect(order).toEqual(
      expect.arrayContaining(["biawak-1", "neural-katana-1", "enigma-1"]),
    );
  });

  /**
   * The Runner approaches Stavka protecting HQ and the Corp rezzes it. A
   * rezzed Enigma protects R&D, Hafrún is in R&D and Boomerang in the grip.
   * With `program`, the Runner has Marjanah installed.
   */
  function stavkaRezzed(program = false): GameState {
    let s = game({
      corpIdentity: OB,
      runnerIdentity: BAZ,
      hq: ["stavka", "enigma", "hedge-fund"],
      rd: ["hedge-fund", "hedge-fund", "hafrun"],
      grip: ["boomerang"],
    });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "stavka-1", { ice: "hq" });
    if (program) s = runnerInstall(toRunnerAction(s), "runner-program-1");
    s = goOn(startRunOn(s, "rd"), {
      rez: ["enigma-1"],
      answers: ["decline"],
    }).state;
    return goOn(startRunOn(s, "hq"), { rez: ["stavka-1"] }).state;
  }

  /** Whether the open choice is Baz's install, with Boomerang to choose. */
  const bazOffers = (s: GameState) =>
    chooserCard(s) === `${BAZ}-1` &&
    optionIds(s).some((id) => id.includes("boomerang-1"));

  /** Stavka trashes Enigma; Ob finds Hafrún and installs it outermost on HQ. */
  function hafrunInstalled(s: GameState): GameState {
    expect(chooserCard(s)).toBe("stavka-1");
    s = pick(pick(s, "trash:enigma-1"), "search");
    s = pick(pick(s, "hafrun-1"), "install-dest:hq");
    expect(s.cards["hafrun-1"]!.rezzed).toBe(true);
    return s;
  }

  /** Baz installs Boomerang and chooses Stavka, the ice met next. */
  const installBoomerang = (s: GameState) =>
    pick(pick(s, "boomerang-1"), "stavka-1");

  /** Hafrún's own ability: trash a card from HQ, choose Boomerang. */
  function hafrunChooses(s: GameState): GameState {
    expect(chooserCard(s)).toBe("hafrun-1");
    s = pick(s, "trash-hq:");
    if (s.pendingChoice) s = pick(s, "boomerang-1");
    return s;
  }

  /** Whether Boomerang may be used in the encounter with Stavka. */
  function boomerangBreaks(s: GameState): boolean {
    const atStavka = (x: GameState) =>
      x.run?.phase === "encounter_ice" && x.run.encounter?.iceId === "stavka-1";
    const toStavka = (x: GameState) => goOn(x, { stop: atStavka }).state;
    s = toStavka(s);
    // The engine asks about a bypass Boomerang does not print (filed, area 11).
    if (optionIds(s).includes("decline")) s = toStavka(pick(s, "decline"));
    expect(atStavka(s)).toBe(true);
    expect(s.pendingChoice).toBeNull();
    return legalActions(s).some(
      (a) =>
        ("cardId" in a && a.cardId === "boomerang-1") ||
        ("breakerId" in a && a.breakerId === "boomerang-1"),
    );
  }

  it.skip("Ob Superheavy Logistics: Baz installs Boomerang on Stavka's rez, before Stavka's ability and the search, and Hafrún may choose it (ruling 24; filed, area 11, CR 9.2.8b: the ice's own abilities resolve before his)", () => {
    let s = stavkaRezzed();
    expect(bazOffers(s)).toBe(true);
    s = installBoomerang(s);
    expect(zone(s, "enigma-1")).toBe("server:rd:ice");
    s = hafrunInstalled(s);
    // Baz may be asked again, with nothing left to install.
    if (chooserCard(s) === `${BAZ}-1`) s = pick(s, "decline");
    expect(boomerangBreaks(hafrunChooses(s))).toBe(false);
  });

  it.skip("Ob Superheavy Logistics: Baz installs Boomerang on Hafrún's rez, before Hafrún's ability, which may choose it (ruling 24; filed, area 11, CR 9.2.8b: the ice's own abilities resolve before his)", () => {
    let s = stavkaRezzed();
    expect(bazOffers(s)).toBe(true);
    s = hafrunInstalled(pick(s, "decline"));
    expect(bazOffers(s)).toBe(true);
    s = installBoomerang(s);
    expect(boomerangBreaks(hafrunChooses(s))).toBe(false);
  });

  /** Answer every choice of the two rezzes, before Stavka is encountered; `baz` answers his. */
  function resolveAll(s: GameState, baz: (s: GameState) => GameState) {
    let offers = 0;
    let offersAfterHafrun = 0;
    let hafrunDone = false;
    for (let i = 0; i < 12 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      // Boomerang's question as Stavka is encountered: the rezzes are over.
      if (ids.includes("bypass")) break;
      if (chooserCard(s) === `${BAZ}-1`) {
        offers += 1;
        if (hafrunDone) offersAfterHafrun += 1;
        s = baz(s);
        continue;
      }
      if (chooserCard(s) === "hafrun-1") hafrunDone = true;
      const next = [
        "trash:enigma-1",
        "search",
        "hafrun-1",
        "install-dest:hq",
        "trash-hq:",
        "runner-program-1",
      ].find((part) => ids.some((id) => id.includes(part)));
      s = pick(s, next ?? ids[0]!);
    }
    expect(zone(s, "hafrun-1")).toBe("server:hq:ice");
    return { s, offers, offersAfterHafrun };
  }

  it("Ob Superheavy Logistics: when Baz declines at both rezzes, Boomerang stays in the grip and he gets no later chance to install it (ruling 24)", () => {
    const { s, offers } = resolveAll(stavkaRezzed(), (x) => pick(x, "decline"));
    expect(offers).toBe(2);
    expect(zone(s, "boomerang-1")).toBe("runner:grip");
    const next = goOn(s, {
      stop: (x) => x.run?.encounter?.iceId === "stavka-1",
    }).state;
    expect(next.run?.encounter?.iceId).toBe("stavka-1");
    expect(chooserCard(next)).not.toBe(`${BAZ}-1`);
    expect(zone(next, "boomerang-1")).toBe("runner:grip");
  });

  it.skip("Ob Superheavy Logistics: once Hafrún's ability has resolved, Baz is not asked again about these rezzes (ruling 24; filed, area 11, CR 9.2.8b: the ice's own abilities resolve before his)", () => {
    const { offers, offersAfterHafrun } = resolveAll(stavkaRezzed(), (x) =>
      pick(x, "decline"),
    );
    expect(offers).toBe(2);
    expect(offersAfterHafrun).toBe(0);
  });

  it("Ob Superheavy Logistics: control, when Hafrún chooses Marjanah, the Boomerang Baz installed can still break Stavka's subroutines (ruling 24)", () => {
    const { s } = resolveAll(stavkaRezzed(true), (x) =>
      bazOffers(x) ? installBoomerang(x) : pick(x, "decline"),
    );
    expect(zone(s, "boomerang-1")).toBe("runner:installed");
    expect(boomerangBreaks(s)).toBe(true);
  });

  /**
   * The Runner pays Lamplighter and steals Offworld Office from the remote;
   * Lamplighter is trashed and Ob finds AMAZE Amusements, up to its server.
   */
  function amazeFound(iceWall: boolean) {
    let s = game({
      corpIdentity: OB,
      hq: ["offworld-office", "lamplighter", "ice-wall"],
      rd: ["hedge-fund", "amaze-amusements"],
    });
    s = corpInstall(s, "offworld-office-1", "new");
    const remote = serverOf(s, "offworld-office-1");
    s = corpInstall(s, "lamplighter-1", { ice: remote });
    if (iceWall) s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = goOn(startRunOn(s, remote), {
      rez: ["lamplighter-1"],
      answers: ["unless-pay", "search", "amaze-amusements-1"],
    }).state;
    expect(s.runner.scoreArea).toEqual(["offworld-office-1"]);
    expect(zone(s, "lamplighter-1")).toBe("corp:archives");
    const servers = optionIds(s).filter((id) => id.startsWith("install-dest:"));
    return { s, remote, servers };
  }

  it("Ob Superheavy Logistics: once Lamplighter is trashed the emptied remote is gone, so AMAZE Amusements goes elsewhere and gives no tags (ruling 25)", () => {
    const { s, remote, servers } = amazeFound(false);
    expect(servers).not.toContain(`install-dest:${remote}`);
    expect(anyOrder(servers)).toEqual(
      anyOrder([
        "install-dest:__new_remote__",
        "install-dest:hq",
        "install-dest:rd",
        "install-dest:archives",
      ]),
    );
    const after = goOn(pick(s, "__new_remote__")).state;
    expect(after.run).toBeNull();
    expect(after.cards["amaze-amusements-1"]!.rezzed).toBe(true);
    expect(after.runner.tags).toBe(0);
  });

  it("Ob Superheavy Logistics: control, with Ice Wall also protecting the remote AMAZE Amusements may go in its root (ruling 25)", () => {
    const { s, remote, servers } = amazeFound(true);
    expect(servers).toContain(`install-dest:${remote}`);
    const after = pick(s, `install-dest:${remote}`);
    expect(zone(after, "amaze-amusements-1")).toBe(`server:${remote}:root`);
    // The Runner says whether it may be accessed at the checkpoint after the
    // rez cost is paid, and only then is it turned faceup (CR 8.1.2e, 10.3.1j).
    expect(after.pendingChoice?.chooser).toBe("runner");
    expect(after.cards["amaze-amusements-1"]!.rezzed).toBe(false);
    const said = pick(after, "root-access:no");
    expect(said.cards["amaze-amusements-1"]!.rezzed).toBe(true);
  });

  it.skip("Ob Superheavy Logistics: control, AMAZE Amusements installed in the remote that Ice Wall keeps gives 2 tags as the run ends (ruling 25; filed, area 10, CR 9.6.5b: AMAZE Amusements that enters play during the run gives no tags)", () => {
    const { s, remote, servers } = amazeFound(true);
    expect(servers).toContain(`install-dest:${remote}`);
    // The Runner leaves the new card alone.
    const after = goOn(pick(s, `install-dest:${remote}`), {
      answers: ["root-access:no"],
    }).state;
    expect(after.run).toBeNull();
    expect(zone(after, "amaze-amusements-1")).toBe(`server:${remote}:root`);
    expect(after.cards["amaze-amusements-1"]!.rezzed).toBe(true);
    expect(after.runner.tags).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Poétrï Luxury Brands: All the Rage
// ---------------------------------------------------------------------------

describe("Poétrï Luxury Brands: All the Rage (CR 7.3.1a, 8.5.13a, 7.4.6a, 4.1.7a, 4.2.3, 10.2.3b)", () => {
  const POETRI = "poetri-luxury-brands-all-the-rage";
  const toAccess = (s: GameState) =>
    goOn(s, { stop: (x) => listed(x, "access_card") }).state;

  /** Legwork accessed Palisade, then stole Offworld Office: Poétrï may install from HQ. */
  function legworkSteals(): GameState {
    let s = game({
      corpIdentity: POETRI,
      hq: ["palisade", "enigma", "offworld-office"],
      grip: ["legwork"],
    });
    s = toAccess(playRunEvent(s, "legwork-1", "hq"));
    s = toAccess(accessFromHq(s, "palisade-1"));
    s = accessFromHq(s, "offworld-office-1");
    s = must(s, find(s, "steal_agenda"));
    expect(chooserCard(s)).toBe(`${POETRI}-1`);
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        "choose-card:palisade-1",
        "choose-card:enigma-1",
      ]),
    );
    return s;
  }
  /** The cards the Runner is shown in HQ by this breach. */
  const shownInHq = (s: GameState) =>
    engineIdView(s, "runner").run?.accessedCardIds;

  it("Poétrï Luxury Brands: Palisade, already accessed in HQ, is still known to the Runner once installed (ruling 1)", () => {
    const s = pick(pick(legworkSteals(), "palisade-1"), "install-dest:hq");
    expect(iceSeen(s, "hq")).toMatchObject([
      { title: "Palisade", rezzed: false },
    ]);
  });

  it("Poétrï Luxury Brands: when Enigma, not yet accessed, is installed the Runner sees an unknown card, and Palisade still in HQ (ruling 1)", () => {
    const s = pick(pick(legworkSteals(), "enigma-1"), "install-dest:hq");
    const ice = iceSeen(s, "hq");
    expect(ice).toHaveLength(1);
    expect(ice[0]!.title).toBeNull();
    expect(ice[0]!.rezzed).toBe(false);
    expect(zone(s, "palisade-1")).toBe("corp:hq");
    expect(shownInHq(s)).toContain("palisade-1");
    expect(shownInHq(s)).not.toContain("enigma-1");
  });

  it("Poétrï Luxury Brands: control, with no install Palisade stays visible in HQ until the breach ends (ruling 1)", () => {
    const s = pick(legworkSteals(), "choose-cards-done");
    expect(iceSeen(s, "hq")).toEqual([]);
    expect(shownInHq(s)).toContain("palisade-1");
    const after = goOn(s).state;
    expect(zone(after, "palisade-1")).toBe("corp:hq");
    expect(after.run).toBeNull();
    expect(JSON.stringify(getPublicView(after, "runner"))).not.toContain(
      "Palisade",
    );
  });

  /** Offworld Office is stolen from a remote behind Ice Wall; Byte! is the Corp's choice. */
  function byteChosen() {
    let s = game({
      corpIdentity: POETRI,
      hq: ["offworld-office", "ice-wall", "byte"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "offworld-office-1", "new");
    const remote = serverOf(s, "offworld-office-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    const { state, accessed } = goOn(startRunOn(s, remote), {
      answers: ["byte-1"],
    });
    expect(accessed).toEqual(["offworld-office-1"]);
    expect(state.runner.scoreArea).toEqual(["offworld-office-1"]);
    return { s: state, remote };
  }

  it("Poétrï Luxury Brands: Byte! installed in the server being breached is accessed only if the Runner makes it a candidate (ruling 2)", () => {
    const { s: chosen, remote } = byteChosen();
    const s = pick(chosen, `install-dest:${remote}`);
    expect(zone(s, "byte-1")).toBe(`server:${remote}:root`);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const grip = s.runner.hand.length;

    const no = goOn(s, { answers: ["root-access:no"] });
    expect(no.accessed).toEqual([]);
    expect(no.state.run).toBeNull();
    expect(no.state.runner.tags).toBe(0);
    expect(no.state.runner.hand).toHaveLength(grip);

    const yes = goOn(s, { answers: ["root-access:yes", "pay"] });
    expect(yes.accessed).toEqual(["byte-1"]);
    expect(yes.state.corp.credits).toBe(s.corp.credits - 4);
    expect(yes.state.runner.tags).toBe(1);
    expect(yes.state.runner.hand).toHaveLength(grip - 3);
  });

  it("Poétrï Luxury Brands: control, Byte! installed in another remote is not accessed in this breach, and the Runner is not asked (ruling 2)", () => {
    const { s: chosen, remote } = byteChosen();
    const s = pick(chosen, "__new_remote__");
    expect(zone(s, "byte-1")).toMatch(/^server:remote-\d+:root$/);
    expect(serverOf(s, "byte-1")).not.toBe(remote);
    const { state, accessed } = goOn(s);
    expect(state.pendingChoice).toBeNull();
    expect(state.run).toBeNull();
    expect(accessed).toEqual([]);
    expect(state.runner.tags).toBe(0);
  });

  /** Hostile Takeover is scored with these cards on top of R&D. */
  function scoredLook(top: string[]): GameState {
    let s = game({
      corpIdentity: POETRI,
      hq: ["hostile-takeover"],
      rd: ["hedge-fund", ...top],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    s = score(s, "hostile-takeover-1");
    expect(chooserCard(s)).toBe(`${POETRI}-1`);
    return s;
  }
  const installPad = (s: GameState) =>
    pick(pick(s, "pad-campaign-1"), "new_remote");

  it.skip("Poétrï Luxury Brands: the Runner can tell that the card installed from R&D was the second from the top, not the third (ruling 3; filed, area 13, CR 4.1.7a, 10.2.3b: the Runner's view is the same whichever of the 3 cards was installed)", () => {
    const second = installPad(
      scoredLook(["enigma", "pad-campaign", "ice-wall", "vanilla"]),
    );
    const third = installPad(
      scoredLook(["enigma", "ice-wall", "pad-campaign", "vanilla"]),
    );
    expect(getPublicView(second, "runner")).not.toEqual(
      getPublicView(third, "runner"),
    );
  });

  /** None of these titles is anywhere in what the Runner sees. */
  function expectUnseen(s: GameState, titles: string[]): void {
    const seen = JSON.stringify(getPublicView(s, "runner"));
    for (const title of titles) expect(seen).not.toContain(title);
  }

  it.skip("Poétrï Luxury Brands: a PAD Campaign it installs from the top 3 of R&D is hidden from the Runner, and the other two stay in order, unseen (ruling 3; filed, area 13, CR 4.1.2b: while the Corp looks, the cards are in no zone list)", () => {
    const s = installPad(
      scoredLook(["enigma", "pad-campaign", "ice-wall", "vanilla"]),
    );
    const remote = engineIdView(s, "runner").servers.find((x) =>
      x.root.some((c) => c.id === "pad-campaign-1"),
    );
    expect(remote?.root).toMatchObject([{ title: null, rezzed: false }]);
    expect(s.corp.deck.slice(0, 3)).toEqual([
      "enigma-1",
      "ice-wall-1",
      "vanilla-1",
    ]);
    expectUnseen(s, ["PAD Campaign", "Enigma", "Ice Wall"]);
  });

  it.skip("Poétrï Luxury Brands: control, installing none of the 3 cards leaves R&D unchanged and shows the Runner nothing (ruling 3; filed, area 13, CR 4.1.2b: while the Corp looks, the cards are in no zone list)", () => {
    const s = pick(
      scoredLook(["enigma", "pad-campaign", "ice-wall", "vanilla"]),
      "decline",
    );
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.corp.deck.slice(0, 4)).toEqual([
      "enigma-1",
      "pad-campaign-1",
      "ice-wall-1",
      "vanilla-1",
    ]);
    expectUnseen(s, ["PAD Campaign", "Enigma", "Ice Wall"]);
  });
});

// ---------------------------------------------------------------------------
// Ryō "Phoenix" Ōno: Out of the Ashes
// ---------------------------------------------------------------------------

describe("Ryō “Phoenix” Ōno: Out of the Ashes (CR 6.9.5a, 6.9.5b, 10.3.5, 9.6.5c)", () => {
  const RYO = "ryo-phoenix-ono-out-of-the-ashes";

  /** HQ holds 2 Fire Walls and Tithe protects it. */
  function titheOnHq(...grip: string[]): GameState {
    let s = game({
      runnerIdentity: RYO,
      hq: ["tithe", "fire-wall"],
      rd: ["fire-wall"],
      grip: [...grip, "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, "tithe-1", { ice: "hq" }));
    expect(s.corp.hand).toHaveLength(2);
    return s;
  }

  it("Ryō “Phoenix” Ōno: his credit and the card the Corp trashes from HQ come before the breach, which finds 1 card left (ruling 1)", () => {
    const start = titheOnHq();
    const { state: s, accessed } = goOn(startRunOn(start, "hq"), {
      rez: ["tithe-1"],
    });
    expect(accessed).toEqual([]);
    expect(chooserCard(s)).toBe(`${RYO}-1`);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.credits).toBe(start.runner.credits + 1);
    const [first, second] = s.corp.hand;
    const after = goOn(pick(s, `choose-card:${first}`));
    expect(after.state.corp.discardPile).toEqual([first]);
    expect(after.state.corp.hand).toEqual([second]);
    expect(after.accessed).toEqual([second]);
  });

  it("Ryō “Phoenix” Ōno: control, when every subroutine of Tithe is broken he gains nothing and HQ keeps its 2 cards (ruling 1)", () => {
    let s = runnerInstall(titheOnHq("mimic"), "mimic-1");
    s = goOn(startRunOn(s, "hq"), {
      rez: ["tithe-1"],
      stop: encountering("tithe-1"),
    }).state;
    s = breakSub(breakSub(s, "mimic-1", 0), "mimic-1", 1);
    const { credits } = s.runner;
    const { state, accessed } = goOn(s);
    expect(state.pendingChoice).toBeNull();
    expect(accessed).toHaveLength(1);
    expect(state.runner.credits).toBe(credits);
    expect(state.corp.hand).toHaveLength(2);
    expect(state.corp.discardPile).toEqual([]);
  });

  /** After a first run that did not trigger him: two runs on R&D through Tithe. */
  function thenTitheTwice(before: GameState): void {
    const { state: s } = goOn(startRunOn(before, "rd"), { rez: ["tithe-1"] });
    expect(chooserCard(s)).toBe(`${RYO}-1`);
    expect(s.runner.credits).toBe(before.runner.credits + 1);
    const trashed = s.corp.hand[0]!;
    const second = goOn(pick(s, `choose-card:${trashed}`)).state;
    expect(second.corp.discardPile).toEqual([trashed]);
    expect(second.corp.hand).toHaveLength(before.corp.hand.length - 1);

    const third = goOn(startRunOn(second, "rd"));
    expect(third.accessed).toHaveLength(1);
    expect(third.state.pendingChoice).toBeNull();
    // Tithe did its net damage again, and nothing else changed.
    expect(third.state.runner.hand).toHaveLength(second.runner.hand.length - 1);
    expect(third.state.runner.credits).toBe(second.runner.credits);
    expect(third.state.corp.hand).toEqual(second.corp.hand);
  }

  /** Tithe protects R&D and Enigma protects HQ; HQ holds 3 cards. */
  function titheOnRd(): GameState {
    let s = game({
      runnerIdentity: RYO,
      hq: ["enigma", "tithe", "fire-wall", "fire-wall"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "tithe-1", { ice: "rd" });
    return toRunnerAction(corpInstall(s, "enigma-1", { ice: "hq" }));
  }

  /** A run that gives him nothing, with no choice asked. */
  function runForNothing(s: GameState, server: ServerId): GameState {
    const { state } = goOn(startRunOn(s, server), { rez: ["enigma-1"] });
    expect(state.pendingChoice).toBeNull();
    expect(state.run).toBeNull();
    expect(state.runner.credits).toBe(s.runner.credits);
    expect(state.corp.hand).toEqual(s.corp.hand);
    return state;
  }

  it("Ryō “Phoenix” Ōno: a run that Enigma ended does not use up his ability; the next success through Tithe does (ruling 2)", () => {
    const s = runForNothing(titheOnRd(), "hq");
    // The run's click, and the one Enigma's first subroutine takes.
    expect(s.runner.clicks).toBe(2);
    thenTitheTwice(s);
  });

  it("Ryō “Phoenix” Ōno: a successful run where no subroutine resolved does not use up his ability; the next success through Tithe does (ruling 3)", () => {
    const s = runForNothing(titheOnRd(), "archives");
    expect(s.runner.clicks).toBe(3);
    thenTitheTwice(s);
  });
});

// ---------------------------------------------------------------------------
// Sebastião Souza Pessoa: Activist Organizer
// ---------------------------------------------------------------------------

describe("Sebastião Souza Pessoa: Activist Organizer (CR 1.9.4, 9.6.6a, 10.5.1, 1.16.10, 5.2.3a, 1.15.2)", () => {
  const SEBASTIAO = "sebastiao-souza-pessoa-activist-organizer";
  const OFFER = `${SEBASTIAO}-1`;

  /** Against Acme Consulting, the Runner takes the encounter tag of Funhouse on HQ. */
  function acmeFunhouse(outermost: boolean): GameState {
    let s = game({
      corpIdentity: "acme-consulting-the-truth-you-need",
      runnerIdentity: SEBASTIAO,
      hq: ["funhouse", "ice-wall"],
      grip: ["kati-jones"],
    });
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    if (!outermost) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = goOn(startRunOn(s, "hq"), {
      rez: ["funhouse-1"],
      answers: ["unless-pay"],
    }).state;
    expect(s.runner.tags).toBe(1);
    expect(s.run?.encounter?.iceId).toBe("funhouse-1");
    return s;
  }

  it("Sebastião Souza Pessoa: with Acme Consulting's additional tag at the outermost ice he already had a tag, so Funhouse's tag offers no install (ruling 1)", () => {
    const s = acmeFunhouse(true);
    // The next question is Funhouse's subroutine, not his install.
    expect(chooserCard(s)).toBe("funhouse-1");
    expect(zone(s, "kati-jones-1")).toBe("runner:grip");
  });

  /** He is asked, and Kati Jones (2 credits) is installed for 0. */
  function expectKatiFree(s: GameState): void {
    expect(chooserCard(s)).toBe(OFFER);
    const after = pick(s, "kati-jones-1");
    expect(zone(after, "kati-jones-1")).toBe("runner:installed");
    expect(after.runner.credits).toBe(s.runner.credits);
  }

  it("Sebastião Souza Pessoa: control, at an inner Funhouse Acme Consulting adds no tag, so he may install Kati Jones for 0 (ruling 1)", () => {
    expectKatiFree(acmeFunhouse(false));
  });

  /** With Paparazzi installed and no tags, the Runner takes Funhouse's encounter tag. */
  function paparazziFunhouse(): GameState {
    let s = game({
      runnerIdentity: SEBASTIAO,
      hq: ["funhouse"],
      grip: ["kati-jones", "paparazzi"],
    });
    s = toRunnerAction(corpInstall(s, "funhouse-1", { ice: "hq" }));
    s = runnerInstall(s, "paparazzi-1");
    expect(s.runner.tags).toBe(0);
    s = goOn(startRunOn(s, "hq"), {
      rez: ["funhouse-1"],
      answers: ["unless-pay"],
    }).state;
    expect(s.runner.tags).toBe(1);
    return s;
  }

  it("Sebastião Souza Pessoa: being tagged through Paparazzi is not having a tag, so his first tag lets him install Kati Jones for 0 (ruling 2)", () => {
    expectKatiFree(paparazziFunhouse());
  });

  it("Sebastião Souza Pessoa: control, a second tag taken while he has 1 offers no install (ruling 2)", () => {
    const s = goOn(paparazziFunhouse(), {
      answers: ["decline", "unless-instruction"],
    }).state;
    expect(s.runner.tags).toBe(2);
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, "kati-jones-1")).toBe("runner:grip");
  });

  /**
   * The Corp's second turn: Kati Jones and Daily Casts are installed and the
   * Runner took a tag at Funhouse. HQ holds Hedge Fund and Enigma, or, once
   * the Corp has used them, nothing.
   */
  function taggedWithResources(hqEmpty: boolean): GameState {
    let s = game({
      runnerIdentity: SEBASTIAO,
      hq: ["funhouse"],
      rd: ["hedge-fund", "enigma"],
      grip: ["kati-jones", "daily-casts"],
    });
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    if (hqEmpty) s = play(s, "hedge-fund-1");
    s = runnerInstall(toRunnerAction(s), "kati-jones-1");
    s = runnerInstall(s, "daily-casts-1");
    s = startRunOn(s, "hq");
    s = goOn(s, { rez: ["funhouse-1"], answers: ["unless-pay"] }).state;
    if (chooserCard(s) === OFFER) s = pick(s, "decline");
    // With no credits the Runner cannot pay for Funhouse's subroutine.
    s = toCorpAction(goOn(s).state);
    if (hqEmpty) s = toCorpAction(corpInstall(s, "enigma-1", { ice: "rd" }));
    expect(s.runner.tags).toBeGreaterThanOrEqual(1);
    expect(s.corp.hand).toHaveLength(hqEmpty ? 0 : 2);
    return s;
  }

  it("Sebastião Souza Pessoa: to trash Kati Jones the Corp also trashes a card of its choice from HQ, and cannot do it with HQ empty (ruling 3)", () => {
    const start = taggedWithResources(false);
    for (const cost of ["hedge-fund-1", "enigma-1"]) {
      let s = act(start, find(start, "basic_trash_resource", "kati-jones-1"));
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(anyOrder(optionIds(s).filter((id) => /-1$/.test(id)))).toEqual(
        anyOrder(["cost-card:hedge-fund-1", "cost-card:enigma-1"]),
      );
      s = pick(s, cost);
      expect(zone(s, cost)).toBe("corp:archives");
      expect(s.corp.hand).toHaveLength(1);
      expect(zone(s, "kati-jones-1")).toBe("runner:heap");
      expect(s.corp.clicks).toBe(start.corp.clicks - 1);
      expect(s.corp.credits).toBe(start.corp.credits - 2);
    }

    const empty = taggedWithResources(true);
    expect(listed(empty, "basic_trash_resource", "daily-casts-1")).toBe(true);
    expect(listed(empty, "basic_trash_resource", "kati-jones-1")).toBe(false);
  });

  it("Sebastião Souza Pessoa: control, trashing Daily Casts, not a connection, costs no card from HQ (ruling 3)", () => {
    const start = taggedWithResources(false);
    const s = act(start, find(start, "basic_trash_resource", "daily-casts-1"));
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, "daily-casts-1")).toBe("runner:heap");
    expect(s.corp.hand).toEqual(start.corp.hand);
    expect(s.corp.credits).toBe(start.corp.credits - 2);
  });
});

// ---------------------------------------------------------------------------
// Skorpios Defense Systems and The Zwicky Group
// ---------------------------------------------------------------------------

describe("Skorpios Defense Systems: Persuasive Power (CR 9.1.8b, 9.9.4)", () => {
  /** Tithe's net damage is trashing I've Had Worse, the grip's only card. */
  function worseTrashed(): GameState {
    let s = game({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      hq: ["tithe"],
      grip: ["ive-had-worse"],
      stack: Array.from({ length: 5 }, () => "easy-mark"),
    });
    s = toRunnerAction(corpInstall(s, "tithe-1", { ice: "hq" }));
    s = runnerInstall(s, "runner-program-1");
    expect(s.runner.hand).toEqual(["ive-had-worse-1"]);
    s = goOn(startRunOn(s, "hq"), { rez: ["tithe-1"] }).state;
    expect(chooserCard(s)).toBe("skorpios-defense-systems-persuasive-power-1");
    return s;
  }

  it("Skorpios Defense Systems: I've Had Worse removed from the game instead of trashed never reaches the heap, so the Runner draws nothing (ruling 2)", () => {
    const s = goOn(worseTrashed(), { answers: ["skorpios-rfg"] }).state;
    expect(zone(s, "ive-had-worse-1")).toBe("removed-from-game");
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.hand).toEqual([]);
  });

  it("Skorpios Defense Systems: control, when the Corp lets it go to the heap the Runner draws 3 cards (ruling 2)", () => {
    const s = goOn(worseTrashed(), { answers: ["skorpios-heap"] }).state;
    expect(s.runner.discardPile).toEqual(["ive-had-worse-1"]);
    expect(s.runner.hand).toHaveLength(3);
  });
});

describe("The Zwicky Group: Invisible Hands (CR 9.6.5a, 9.11.3, 10.3.5)", () => {
  const ZWICKY = "the-zwicky-group-invisible-hands";

  /** Mindscaping's first mode, up to the identity's question. Ice Wall, Enigma and PAD Campaign are on top of R&D. */
  function mindscaping() {
    const before = game({
      corpIdentity: ZWICKY,
      hq: ["mindscaping"],
      rd: ["hedge-fund", "ice-wall", "enigma", "pad-campaign", "vanilla"],
    });
    const paid = play(before, "mindscaping-1");
    const s = pick(paid, "gain-draw");
    expect(chooserCard(s)).toBe(`${ZWICKY}-1`);
    expect(s.corp.credits).toBe(paid.corp.credits + 4);
    return s;
  }

  it("The Zwicky Group: its extra draw is offered only after Mindscaping's 4 credits and 2 cards (ruling 1, CR 9.11.3)", () => {
    // The 2 cards count as drawn while they are set aside (CR 8.4.5a), and the
    // offer opens at the draw's checkpoint (CR 8.4.5b).
    const s = mindscaping();
    for (const id of ["ice-wall-1", "enigma-1"]) {
      expect(s.cards[id]!.zone).toBe("corp:set-aside");
    }
    expect(s.corp.deck.slice(0, 2)).toEqual(["pad-campaign-1", "vanilla-1"]);
  });

  it("The Zwicky Group: the card drawn with the identity can be the one Mindscaping puts back on R&D (ruling 1)", () => {
    let s = pick(mindscaping(), "draw");
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(["hedge-fund-1", "ice-wall-1", "enigma-1", "pad-campaign-1"]),
    );
    expect(chooserCard(s)).toBe("mindscaping-1");
    s = pick(s, "pad-campaign-1");
    expect(s.corp.deck.slice(0, 2)).toEqual(["pad-campaign-1", "vanilla-1"]);
    expect(s.corp.hand).toHaveLength(3);
  });

  it("The Zwicky Group: control, declining leaves the 2 cards drawn before one goes back (ruling 1)", () => {
    let s = pick(mindscaping(), "decline");
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(["hedge-fund-1", "ice-wall-1", "enigma-1"]),
    );
    expect(chooserCard(s)).toBe("mindscaping-1");
    s = pick(s, "enigma-1");
    expect(s.corp.deck.slice(0, 2)).toEqual(["enigma-1", "pad-campaign-1"]);
  });
});

// ---------------------------------------------------------------------------
// Thule Subsea: Safety Below
// ---------------------------------------------------------------------------

describe("Thule Subsea: Safety Below (CR 7.3.2a, 7.3.4, 7.4.6d, 10.12.2a, 1.16.11b, 9.9.5, 9.11.4f)", () => {
  const THULE = "thule-subsea-safety-below-1";

  /** Offworld Office, alone in Archives, is stolen there by Esâ: Thule's demand is open. */
  function stolenFromArchives(): GameState {
    let s = game({
      corpIdentity: "thule-subsea-safety-below",
      runnerIdentity: "esa-afontov-eco-insurrectionist",
      hq: [
        "offworld-office",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
      grip: ["sure-gamble", "sure-gamble"],
    });
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    // The Corp discards to hand size: 6 cards, so the agenda goes.
    s = walk(s, (x) => x.timingKey === "runner.takeAction", {
      answer: () => "choose-card:offworld-office-1",
    });
    expect(s.corp.discardPile).toEqual(["offworld-office-1"]);
    s = goOn(startRunOn(s, "archives")).state;
    expect(s.runner.scoreArea).toEqual(["offworld-office-1"]);
    expect(chooserCard(s)).toBe(THULE);
    return s;
  }

  it("Thule Subsea: cards that Esâ's sabotage puts in Archives during its breach are accessed too, and stay facedown (ruling 1)", () => {
    let s = pick(stolenFromArchives(), "unless-instruction");
    s = goOn(s, {
      answers: ["draw-sabotage"],
      stop: (x) => listed(x, "resolve_sabotage"),
    }).state;
    expect(s.runner.coreDamage).toBe(1);
    const trashed = [s.corp.hand[0]!, s.corp.deck[0]!];
    s = must(s, { type: "resolve_sabotage", hqCardIds: [trashed[0]!] });
    expect(anyOrder(s.corp.discardPile)).toEqual(anyOrder(trashed));
    const { state, accessed } = goOn(s);
    expect(anyOrder(accessed)).toEqual(anyOrder(trashed));
    expect(state.run).toBeNull();
    expect(anyOrder(state.corp.discardPile)).toEqual(anyOrder(trashed));
    expect(trashed.map((id) => state.cards[id]!.faceup ?? false)).toEqual([
      false,
      false,
    ]);
  });

  it("Thule Subsea: control, paying a click and 2 credits means no core damage, no sabotage and nothing more to access (ruling 1)", () => {
    const before = stolenFromArchives();
    const { state, accessed } = goOn(before, { answers: ["unless-pay"] });
    expect(state.run).toBeNull();
    expect(accessed).toEqual([]);
    expect(state.runner.clicks).toBe(before.runner.clicks - 1);
    expect(state.runner.credits).toBe(before.runner.credits - 2);
    expect(state.runner.coreDamage).toBe(0);
    expect(state.corp.discardPile).toEqual([]);
  });

  /** An agenda is stolen, the Runner refuses to pay, and the core damage is about to happen. */
  function damageComing(): GameState {
    let s = game({
      corpIdentity: "thule-subsea-safety-below",
      hq: ["offworld-office"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "offworld-office-1", "new");
    const remote = serverOf(s, "offworld-office-1");
    s = runnerInstall(toRunnerAction(s), "feedback-filter-1");
    s = goOn(startRunOn(s, remote)).state;
    expect(chooserCard(s)).toBe(THULE);
    // The Runner could pay the click and the 2 credits.
    expect(optionIds(s)).toContain("unless-pay");
    s = pick(s, "unless-instruction");
    expect(paidAbility(s, "feedback-filter-1")).toBeDefined();
    return s;
  }
  const maxHandSize = (s: GameState) =>
    getPublicView(s, "runner").self.maxHandSize;

  it("Thule Subsea: Feedback Filter may prevent the core damage, and the Runner keeps the click and the credits (ruling 2)", () => {
    const before = damageComing();
    const s = goOn(use(before, "feedback-filter-1")).state;
    expect(s.run).toBeNull();
    expect(zone(s, "feedback-filter-1")).toBe("runner:heap");
    expect(s.runner.coreDamage).toBe(0);
    expect(maxHandSize(s)).toBe(5);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Thule Subsea: control, with nothing prevented there is 1 core damage, and the click and credits are kept (ruling 2)", () => {
    const before = damageComing();
    const s = goOn(before).state;
    expect(s.run).toBeNull();
    expect(s.runner.coreDamage).toBe(1);
    expect(maxHandSize(s)).toBe(4);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(s.runner.credits).toBe(before.runner.credits);
  });
});

// ---------------------------------------------------------------------------
// Thunderbolt Armaments: Peace Through Power
// ---------------------------------------------------------------------------

describe("Thunderbolt Armaments: Peace Through Power (CR 9.10.1, 9.8.3e)", () => {
  /** On turn 2, with 7 cards in the grip and Marjanah installed: a run on HQ, up to the ice the Corp rezzes on approach. */
  function encounter(ice: string): GameState {
    let s = game({
      corpIdentity: "thunderbolt-armaments-peace-through-power",
      hq: [ice],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(corpInstall(s, `${ice}-1`, { ice: "hq" }));
    s = act(runnerInstall(s, "runner-program-1"), { type: "basic_draw" });
    s = toRunnerAction(toCorpAction(s));
    for (let i = 0; i < 2; i++) {
      s = act(toRunnerAction(s), { type: "basic_draw" });
    }
    expect(s.runner.hand).toHaveLength(7);
    return goOn(startRunOn(s, "hq"), {
      rez: [`${ice}-1`],
      stop: encountering(`${ice}-1`),
    }).state;
  }
  const strength = (s: GameState) => iceSeen(s, "hq")[0]!.strength;

  it("Thunderbolt Armaments: the strength and the subroutine Neural Katana gains last for the run in which it was rezzed, not for the next (ruling 1)", () => {
    let s = encounter("neural-katana");
    expect(strength(s)).toBe(4);
    // Its own subroutine first (3 net damage), then the one it gained.
    s = goOn(s).state;
    expect(s.runner.hand).toHaveLength(4);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["unless-pay", "unless-instruction"]),
    );
    const first = goOn(s, { answers: ["unless-instruction"] });
    expect(first.accessed).toEqual([]);
    s = first.state;
    expect(s.run).toBeNull();
    expect(zone(s, "runner-program-1")).toBe("runner:installed");
    expect(strength(s)).toBe(3);

    s = goOn(startRunOn(s, "hq"), {
      stop: encountering("neural-katana-1"),
    }).state;
    expect(strength(s)).toBe(3);
    const second = goOn(s);
    expect(second.state.pendingChoice).toBeNull();
    expect(second.state.runner.hand).toHaveLength(1);
    expect(second.accessed).toHaveLength(1);
  });

  it("Thunderbolt Armaments: control, Ice Wall, neither AP nor destroyer, gains no strength and no subroutine (ruling 1)", () => {
    const s = encounter("ice-wall");
    expect(strength(s)).toBe(1);
    const { state, accessed } = goOn(s);
    expect(state.pendingChoice).toBeNull();
    expect(state.run).toBeNull();
    expect(accessed).toEqual([]);
    expect(zone(state, "runner-program-1")).toBe("runner:installed");
  });
});

// ---------------------------------------------------------------------------
// Topan: Ormas Leader
// ---------------------------------------------------------------------------

describe("Topan: Ormas Leader (CR 8.5.16f, 9.2.8d)", () => {
  /** The turn after Masterwork (v37) was installed, Topan's ability installs `cardId`. */
  function topanInstalls(cardId: string) {
    let s = game({
      runnerIdentity: "topan-ormas-leader",
      grip: ["masterwork-v37", "feedback-filter", "sure-gamble"],
      stack: ["easy-mark", "easy-mark", "easy-mark"],
    });
    s = runnerInstall(toRunnerAction(s), "masterwork-v37-1");
    s = toRunnerAction(toCorpAction(s));
    const before = s;
    s = pick(must(s, find(s, "use_identity_ability")), cardId);
    expect(zone(s, cardId)).toBe("runner:installed");
    expect(s.runner.credits).toBe(before.runner.credits);
    // The rest of the grip, before the damage and the draw.
    const grip = before.runner.hand.filter((id) => id !== cardId);
    return { s, grip, drawn: before.runner.deck[0]! };
  }

  /** The abilities finish: the draw is taken, the damage accepted. */
  function finish(s: GameState): GameState {
    for (let i = 0; i < 5; i++) {
      if (listed(s, "accept_damage")) s = must(s, { type: "accept_damage" });
      else if (s.pendingChoice) {
        const ids = optionIds(s);
        s = pick(s, ids.includes("draw") ? "draw" : ids[0]!);
      }
    }
    return s;
  }

  it.skip("Topan: with Feedback Filter as the first hardware of the turn, the Runner chooses whether Masterwork (v37)'s draw or the meat damage comes first, and both happen (ruling 1; filed, area 11, CR 9.2.8d: the damage is done at once and Masterwork never draws)", () => {
    const { s, grip, drawn } = topanInstalls("feedback-filter-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const options = s.pendingChoice?.options ?? [];
    expect(options).toHaveLength(2);
    const draw = options.filter((o) => /Masterwork/i.test(o.label));
    expect(draw).toHaveLength(1);
    for (const option of options) {
      const trashed = new Set<string>();
      for (const x of [0.01, 0.99]) {
        setRng(() => x);
        const after = finish(pick(s, option.id));
        expect(after.runner.hand).toHaveLength(grip.length);
        expect(after.runner.discardPile).toHaveLength(1);
        trashed.add(after.runner.discardPile[0]!);
      }
      // Only when the draw comes first can the drawn card be the one trashed.
      expect(trashed.has(drawn)).toBe(option.id === draw[0]!.id);
    }
  });

  it("Topan: control, a program installed with his ability brings only the meat damage (ruling 1)", () => {
    const { s, grip, drawn } = topanInstalls("runner-program-1");
    const after = finish(s);
    expect(after.pendingChoice).toBeNull();
    expect(after.runner.hand).toHaveLength(grip.length - 1);
    expect(after.runner.discardPile).toHaveLength(1);
    expect(after.runner.deck[0]).toBe(drawn);
  });
});
