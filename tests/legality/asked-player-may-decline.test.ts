/**
 * A player asked whether to use an interrupt, host an accessed card, or spend
 * credits in a trace has both answers among the moves listed for them: using
 * it and declining it. A match host offers a player only the moves
 * `queryLegality` lists with that player as the `actor`, so play here goes on
 * with those moves alone, and a move listed for nobody ("system") is never
 * taken.
 *
 * Each position is reached by listed actions from a new game
 * (tests/helpers/game.ts), with real cards. At every step until the players
 * are back at an action, the Corp or the Runner must have a listed move
 * (`playOn`).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  explainAction,
  getPublicView,
  queryLegality,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { actorFor } from "../../src/legality/query.js";
import { CR } from "../../src/timing/labels.js";
import type { Side } from "../../src/state/types/shared.js";
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type Match = (action: Action) => boolean;

/** The moves a match host would offer `side`. */
function movesOf(s: GameState, side: Side): Action[] {
  return queryLegality(s)
    .legal.filter((entry) => entry.actor === side)
    .map((entry) => entry.action);
}

const playerMoves = (s: GameState): Action[] => [
  ...movesOf(s, "corp"),
  ...movesOf(s, "runner"),
];

/** Passing, letting the imminent effect happen, or saying no to an offer. */
const declines: Match = (a) =>
  a.type === "pass_window" ||
  a.type.startsWith("accept_") ||
  (a.type === "choose_option" && a.optionId.startsWith("decline"));

/** How a passive player plays on, first match first. */
const PASSIVE: readonly Match[] = [
  declines,
  (a) => a.type === "steal_agenda",
  (a) => a.type === "finish_access",
  (a) => a.type === "finish_breach",
  (a) => a.type === "access_card",
  (a) => a.type === "continue_run",
  (a) => a.type === "resolve_trace",
  (a) => a.type === "boost_trace" && a.credits === 0,
  (a) => a.type === "spend_link" && a.amount === 0,
];

/** A player is back at their action: a basic action is listed (CR 5.6.2, 5.7.1). */
const atAnAction = (s: GameState): boolean =>
  playerMoves(s).some((a) => a.type === "basic_gain_credit");

const accessOffered = (s: GameState): boolean =>
  movesOf(s, "runner").some((a) => a.type === "access_card");

/**
 * Play on passively until `stop` holds or a player is at their action, taking
 * only moves listed for the Corp or the Runner. Fails at a step where neither
 * has one, and when those moves never bring play to an action.
 */
function playOn(
  s: GameState,
  stop: (s: GameState) => boolean = atAnAction,
): GameState {
  for (let step = 0; step < 60; step++) {
    if (s.done || stop(s) || atAnAction(s)) return s;
    const moves = playerMoves(s);
    expect(
      moves.length,
      `moves listed for the Corp or the Runner at ${s.timingKey}`,
    ).toBeGreaterThan(0);
    const next =
      PASSIVE.map((match) => moves.find(match)).find(Boolean) ??
      // A choice with one answer, such as "Breach" after a successful run.
      (moves.length === 1 && moves[0]!.type === "choose_option"
        ? moves[0]
        : undefined);
    expect(
      next,
      `a move listed for a player that goes on without using a card at ${s.timingKey} (listed: ${moves.map((a) => a.type).join(", ")})`,
    ).toBeDefined();
    s = takeListed(s, next!).state;
  }
  return expect.fail(
    `the moves listed for the Corp and the Runner never bring play to the next action from ${s.timingKey}`,
  );
}

/** `side` takes the move `match` finds among the moves listed for them. */
function takeAs(
  s: GameState,
  side: Side,
  match: Match,
  what: string,
): GameState {
  const move = movesOf(s, side).find(match);
  expect(move, `${what} is listed for the ${side}`).toBeDefined();
  return takeListed(s, move!).state;
}

/**
 * `side` is asked: both using it (`use`) and declining it are among the
 * moves listed for them (CR 9.2.9d, 9.2.9f).
 */
function expectAsked(s: GameState, side: Side, use: Match): void {
  const moves = movesOf(s, side);
  expect(
    { mayUse: moves.some(use), mayDecline: moves.some(declines) },
    `moves listed for the ${side} at ${s.timingKey}: ${moves.map((a) => a.type).join(", ") || "none"}`,
  ).toEqual({ mayUse: true, mayDecline: true });
}

const uses =
  (cardId: string): Match =>
  (a) =>
    a.type === "use_paid_ability" && a.cardId === cardId;

const option =
  (optionId: string): Match =>
  (a) =>
    a.type === "choose_option" && a.optionId === optionId;

describe("declining Feedback Filter's prevention of net damage (CR 9.2.9d, 9.2.9f, 9.9.4d, 10.4.2a)", () => {
  const filter = uses("feedback-filter-1");

  /**
   * The Runner, with 10 credits and Feedback Filter when `withFilter`,
   * accesses Snare! in HQ and the Corp pays: 3 net damage is imminent.
   */
  function payForSnare(withFilter: boolean): GameState {
    let s = newGame({
      hq: ["snare"],
      grip: ["feedback-filter", ...Array<string>(4).fill("sure-gamble")],
    });
    s = endTurn(s);
    if (withFilter) s = runnerInstall(s, "feedback-filter-1");
    // Credits to prevent all 3 damage; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = accessFromHq(startRun(s, "hq", "breach", null), "snare-1");
    return takeAs(s, "corp", option("pay"), "paying for Snare!");
  }

  const snareDamage = (): GameState =>
    playOn(payForSnare(true), (x) =>
      queryLegality(x).legal.some((e) => filter(e.action)),
    );

  it("the Runner may decline to prevent any of Snare!'s 3 net damage, and suffers all 3 (CR 9.2.9d, 9.2.9f)", () => {
    let s = snareDamage();
    expectAsked(s, "runner", filter);
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", declines, "declining to prevent"));
    expectStateDelta(before, s, {
      "runner.hand.length": -3,
      "runner.discardPile.length": 3,
    });
    expect(s.runner.credits).toBe(10);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.installed).toContain("feedback-filter-1");
  });

  it("the Runner may prevent 1 of Snare!'s net damage, then decline to prevent the other 2 (CR 9.2.9e, 9.2.9f)", () => {
    let s = snareDamage();
    const before = snapshot(s);
    s = takeAs(s, "runner", filter, "Feedback Filter");
    s = playOn(s, (x) => movesOf(x, "runner").some(filter));
    expectAsked(s, "runner", filter);
    s = playOn(takeAs(s, "runner", declines, "declining to prevent"));
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });

  it("when the Runner prevents all 3 of Snare!'s net damage, play goes on with the grip whole (CR 9.2.9c, 9.9.3a)", () => {
    let s = snareDamage();
    const before = snapshot(s);
    for (let n = 1; n <= 3; n++) {
      s = takeAs(s, "runner", filter, `Feedback Filter, use ${n}`);
    }
    s = playOn(s);
    expectStateDelta(before, s, { "runner.credits": -9 });
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it("control: without Feedback Filter, the Runner suffers all 3 of Snare!'s net damage (CR 10.4.2a)", () => {
    const s = playOn(payForSnare(false));
    // 6 cards in the grip, Feedback Filter among them.
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.runner.credits).toBe(10);
  });
});

/** The rules the listed `type` move cites. */
const citesOf = (s: GameState, type: Action["type"]) =>
  queryLegality(s).legal.find((entry) => entry.action.type === type)?.cites;

describe("a decline with nothing to decline is refused with its reason and rule", () => {
  for (const [type, reason, cite] of [
    ["accept_tags", "No pending tags.", CR.tags],
    ["accept_expose", "No pending expose.", CR.expose],
    ["accept_end_the_run", "The run is not about to end.", CR.endTheRun],
  ] as const) {
    it(`${type}: "${reason}" (CR ${cite.number})`, () => {
      expect(explainAction(newGame({}), { type })).toMatchObject({
        legal: false,
        reason,
        cites: [cite],
      });
    });
  }

  it("resolve_trace with no trace open is no player's move, and is refused (CR 10.8.6e)", () => {
    const s = newGame({});
    const compare: Action = { type: "resolve_trace" };
    expect(actorFor(compare, s)).toBe("system");
    expect(explainAction(s, compare).legal).toBe(false);
  });
});

describe("declining Forger's prevention of a tag (CR 9.2.9d, 9.2.9f, 9.9.4d)", () => {
  const forger = uses("forger-1");

  /** The Runner, with Forger, steals Tomorrow's Headline from HQ: 1 tag is imminent. */
  function headlineTag(): GameState {
    let s = newGame({ hq: ["tomorrows-headline"], grip: ["forger"] });
    s = runnerInstall(endTurn(s), "forger-1");
    s = accessFromHq(startRun(s, "hq", "breach", null), "tomorrows-headline-1");
    s = takeAs(s, "runner", (a) => a.type === "steal_agenda", "stealing");
    return playOn(s, (x) =>
      queryLegality(x).legal.some((e) => forger(e.action)),
    );
  }

  it("the Runner may keep Forger and take the tag (CR 9.2.9d, 9.2.9f)", () => {
    let s = headlineTag();
    expectAsked(s, "runner", forger);
    expect(citesOf(s, "accept_tags")).toEqual([CR.tags]);
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", declines, "declining to prevent"));
    expectStateDelta(before, s, { "runner.tags": 1 });
    expect(s.runner.installed).toContain("forger-1");
  });

  it("control: the Runner may trash Forger to prevent the tag (CR 9.9.3a)", () => {
    let s = headlineTag();
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", forger, "Forger"));
    expectStateDelta(before, s, {
      "cards.forger-1.zone": { to: "runner:heap" },
    });
    expect(s.runner.tags).toBe(0);
  });
});

describe("declining Zaibatsu Loyalty's prevention of an expose (CR 9.2.9c, 9.2.9d, 9.2.9f, 1.21.4)", () => {
  const loyalty = uses("zaibatsu-loyalty-1");

  /** Titles the Runner has been shown by a reveal (CR 1.21.3, 1.21.4). */
  const shownToRunner = (s: GameState): string[] =>
    getPublicView(s, "runner").reveals.flatMap((r) =>
      r.cards.map((c) => c.title),
    );

  /**
   * The Runner plays Infiltration and exposes the Corp's only unrezzed card,
   * PAD Campaign, with Zaibatsu Loyalty rezzed when `withLoyalty`.
   */
  function infiltration(withLoyalty: boolean): GameState {
    let s = newGame({
      hq: ["zaibatsu-loyalty", "pad-campaign"],
      grip: ["infiltration"],
    });
    if (withLoyalty) {
      s = corpInstall(s, "zaibatsu-loyalty-1", "new");
      s = rez(s, "zaibatsu-loyalty-1");
    }
    s = corpInstall(s, "pad-campaign-1", "new");
    s = play(endTurn(s), "infiltration-1");
    return takeAs(s, "runner", option("expose"), "exposing a card");
  }

  const untilAsked = (s: GameState): GameState =>
    playOn(s, (x) => queryLegality(x).legal.some((e) => loyalty(e.action)));

  it("the Corp may decline to prevent the expose, and PAD Campaign is exposed (CR 9.2.9d, 9.2.9f)", () => {
    let s = untilAsked(infiltration(true));
    expectAsked(s, "corp", loyalty);
    expect(citesOf(s, "accept_expose")).toEqual([CR.expose]);
    const credits = s.corp.credits;
    s = playOn(takeAs(s, "corp", declines, "declining to prevent"));
    expect(shownToRunner(s)).toContain("PAD Campaign");
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["zaibatsu-loyalty-1"]!.rezzed).toBe(true);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
  });

  it("control: the Corp may pay 1 credit to prevent the expose, and the Runner sees no card (CR 9.9.3a)", () => {
    let s = untilAsked(infiltration(true));
    const before = snapshot(s);
    s = playOn(takeAs(s, "corp", loyalty, "Zaibatsu Loyalty"));
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(shownToRunner(s)).toEqual([]);
  });

  it("control: without Zaibatsu Loyalty, PAD Campaign is exposed (CR 1.21.4)", () => {
    const s = playOn(infiltration(false));
    expect(shownToRunner(s)).toContain("PAD Campaign");
  });
});

describe("declining Sacrificial Construct's prevention of a trash (CR 9.2.9d, 9.2.9f, 9.9.4d)", () => {
  const construct = uses("sacrificial-construct-1");

  /**
   * The Runner, with Sacrificial Construct and one program (Marjanah), breaks
   * nothing on Rototurret: the Corp would trash Marjanah.
   */
  function rototurretTrash(): GameState {
    let s = newGame({ hq: ["rototurret"], grip: ["sacrificial-construct"] });
    s = corpInstall(s, "rototurret-1", { ice: "rd" });
    s = runnerInstall(endTurn(s), "runner-program-1");
    s = runnerInstall(s, "sacrificial-construct-1");
    // Credits for the rez; how the Corp got them is not the point.
    s.corp.credits = 10;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["rototurret-1"] });
    return playOn(s, (x) =>
      queryLegality(x).legal.some((e) => construct(e.action)),
    );
  }

  it("the Runner may keep Sacrificial Construct and let the program be trashed (CR 9.2.9d, 9.2.9f)", () => {
    let s = rototurretTrash();
    expectAsked(s, "runner", construct);
    expect(citesOf(s, "accept_installed_trash")).toEqual([CR.trashing]);
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", declines, "declining to prevent"));
    expectStateDelta(before, s, {
      "cards.runner-program-1.zone": { to: "runner:heap" },
    });
    expect(s.runner.installed).toContain("sacrificial-construct-1");
  });

  it("control: the Runner may trash Sacrificial Construct to save the program (CR 9.9.3a)", () => {
    let s = rototurretTrash();
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", construct, "Sacrificial Construct"));
    expectStateDelta(before, s, {
      "cards.sacrificial-construct-1.zone": { to: "runner:heap" },
    });
    expect(s.runner.installed).toContain("runner-program-1");
  });
});

describe("declining Lucky Charm's prevention of the end of the run (CR 9.2.9d, 9.2.9f, 9.9.4d)", () => {
  const charm = uses("lucky-charm-1");

  /**
   * The Runner, with Lucky Charm, encounters Vanilla protecting R&D and does
   * not break its "End the run", after a successful run on HQ this turn when
   * `ranOnHq`. Play stops when Lucky Charm is listed, or else when the run on
   * R&D has ended or reached an access.
   */
  function vanillaEndsTheRun(ranOnHq: boolean): GameState {
    let s = newGame({ hq: ["vanilla"], grip: ["lucky-charm"] });
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s = runnerInstall(endTurn(s), "lucky-charm-1");
    if (ranOnHq) s = playOn(startRun(s, "hq", "breach", null));
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["vanilla-1"] });
    return playOn(
      s,
      (x) => accessOffered(x) || movesOf(x, "runner").some(charm),
    );
  }

  it.skip("the Runner may keep Lucky Charm and let Vanilla end the run (CR 9.2.9d, 9.2.9f; filed, area 11, CR 1.2.1: Lucky Charm's prevention is never offered)", () => {
    let s = vanillaEndsTheRun(true);
    expectAsked(s, "runner", charm);
    expect(citesOf(s, "accept_end_the_run")).toEqual([CR.endTheRun]);
    s = takeAs(s, "runner", declines, "declining to prevent");
    s = playOn(s, accessOffered);
    expect(accessOffered(s)).toBe(false);
    expect(s.run).toBeNull();
    expect(s.runner.installed).toContain("lucky-charm-1");
  });

  it.skip("the Runner may remove Lucky Charm from the game, and the run goes on to access R&D (CR 9.9.3a; filed, area 11, CR 1.2.1: Lucky Charm's prevention is never offered)", () => {
    let s = vanillaEndsTheRun(true);
    s = takeAs(s, "runner", charm, "Lucky Charm");
    s = playOn(s, accessOffered);
    expect(accessOffered(s)).toBe(true);
    expect(s.cards["lucky-charm-1"]!.zone).toBe("removed-from-game");
  });

  it("control: with no successful run on HQ this turn, Lucky Charm cannot be used and Vanilla ends the run (CR 9.9.4d)", () => {
    const s = vanillaEndsTheRun(false);
    expect(movesOf(s, "runner").some(charm)).toBe(false);
    expect(accessOffered(s)).toBe(false);
    expect(s.run).toBeNull();
  });
});

describe("the Runner's choice against Mr. Hendrik's core damage (CR 1.14.5, 10.4.2b)", () => {
  const loseClicks: Match = (a) => a.type === "prevent_damage_lose_all_clicks";

  /** The Runner accesses Mr. Hendrik, installed, with 3 clicks left, and the Corp pays 2 credits. */
  function hendrikDamage(): GameState {
    let s = newGame({ hq: ["mr-hendrik"], grip: ["sure-gamble"] });
    s = corpInstall(s, "mr-hendrik-1", "new");
    const server = serverOf(s, "mr-hendrik-1");
    s = startRun(endTurn(s), server, "breach", null);
    s = takeAs(s, "runner", (a) => a.type === "access_card", "the access");
    s = takeAs(s, "corp", option("pay"), "paying for Mr. Hendrik");
    return playOn(s, (x) =>
      queryLegality(x).legal.some((e) => loseClicks(e.action)),
    );
  }

  it("the Runner may keep their clicks and suffer the core damage (CR 1.14.5, 10.4.2b)", () => {
    let s = hendrikDamage();
    expectAsked(s, "runner", loseClicks);
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", declines, "declining to lose clicks"));
    expectStateDelta(before, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
      "runner.coreDamage": 1,
      "runner.maxHandSize": -1,
    });
    expect(s.runner.clicks).toBe(3);
  });

  it("losing all their clicks to prevent the core damage is the Runner's own move (CR 1.14.5)", () => {
    let s = hendrikDamage();
    const before = snapshot(s);
    s = takeAs(s, "runner", loseClicks, "losing all clicks");
    s = playOn(s, (x) => !x.run);
    expectStateDelta(before, s, { "runner.clicks": -3 });
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.coreDamage).toBe(0);
  });
});

describe("hosting an accessed card is the Runner's move, and so is not hosting it (CR 7.1.4, 1.14.5)", () => {
  const onFilmCritic: Match = (a) =>
    a.type === "access_host_agenda_on_film_critic";
  const onCupellation: Match = (a) =>
    a.type === "access_host_non_agenda_faceup";

  /** The Runner, with `hostId` installed, accesses `accessed` in HQ. */
  function accessWith(host: string, accessed: string, use: Match): GameState {
    let s = newGame({ hq: [accessed], grip: [host] });
    s = runnerInstall(endTurn(s), `${host}-1`);
    s = accessFromHq(startRun(s, "hq", "breach", null), `${accessed}-1`);
    return playOn(s, (x) => queryLegality(x).legal.some((e) => use(e.action)));
  }

  const filmCritic = () =>
    accessWith("film-critic", "hostile-takeover", onFilmCritic);
  const cupellation = () =>
    accessWith("cupellation", "pad-campaign", onCupellation);

  it("the Runner may host an accessed agenda on Film Critic, and it is not stolen (CR 1.14.5)", () => {
    let s = filmCritic();
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", onFilmCritic, "hosting on Film Critic"));
    expectStateDelta(before, s, {
      "cards.hostile-takeover-1.zone": { to: "hosted:film-critic-1" },
    });
    expect(s.runner.scoreArea).toEqual([]);
  });

  it("control: the Runner may decline to host an accessed agenda on Film Critic, and steals it (CR 1.14.5, 7.2.3)", () => {
    const s = playOn(filmCritic());
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("the Runner may pay 1 credit to host an accessed non-agenda card on Cupellation (CR 7.1.4, 1.14.5)", () => {
    let s = cupellation();
    const before = snapshot(s);
    s = playOn(takeAs(s, "runner", onCupellation, "hosting on Cupellation"));
    expectStateDelta(before, s, {
      "runner.credits": -1,
      "cards.pad-campaign-1.zone": { to: "hosted:cupellation-1" },
      "cards.pad-campaign-1.faceup": { to: true },
    });
  });

  it("control: the Runner may decline to host an accessed card on Cupellation, and it stays in HQ (CR 7.1.4)", () => {
    let s = cupellation();
    const credits = s.runner.credits;
    s = playOn(s);
    expect(s.corp.hand).toContain("pad-campaign-1");
    expect(s.runner.credits).toBe(credits);
  });
});

describe("a trace is finished by the players' own moves (CR 10.8.6c, 10.8.6d, 10.8.6e)", () => {
  /** The Runner, with Security Nexus and 4 credits, encounters Vanilla protecting R&D and is offered the trace. */
  function nexusEncounter(): GameState {
    let s = newGame({ hq: ["vanilla"], grip: ["security-nexus"] });
    s = corpInstall(s, "vanilla-1", { ice: "rd" });
    s = endTurn(s);
    // 8 credits for Security Nexus and 4 for the trace; how the Runner got
    // them is not the point.
    s.runner.credits = 12;
    s = runnerInstall(s, "security-nexus-1");
    return startRun(s, "rd", "encounter_ice", 0, { rez: ["vanilla-1"] });
  }

  const nexusTrace = (): GameState =>
    takeAs(
      nexusEncounter(),
      "runner",
      option("nexus-trace"),
      "Security Nexus's trace",
    );

  it("when neither player spends credits, Security Nexus's trace[5] beats link 1: 1 tag and the run ends (CR 10.8.4, 10.8.6e)", () => {
    let s = nexusTrace();
    const before = snapshot(s);
    s = playOn(s, accessOffered);
    expectStateDelta(before, s, { "runner.tags": 1, run: { to: null } });
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("when the Corp spends nothing and the Runner spends 4 credits for link 5, the trace fails and Vanilla is bypassed (CR 10.8.3, 10.8.4)", () => {
    let s = nexusTrace();
    const before = snapshot(s);
    s = takeAs(
      s,
      "corp",
      (a) => a.type === "boost_trace" && a.credits === 0,
      "spending no credits",
    );
    const spendFour: Match = (a) => a.type === "spend_link" && a.amount === 4;
    s = playOn(s, (x) => movesOf(x, "runner").some(spendFour));
    s = takeAs(s, "runner", spendFour, "spending 4 credits");
    s = playOn(s, accessOffered);
    expectStateDelta(before, s, { "runner.credits": -4 });
    expect(accessOffered(s), "the run goes on past Vanilla").toBe(true);
    expect(s.runner.tags).toBe(0);
  });

  it("control: the Runner may decline Security Nexus's trace, and Vanilla ends the run with no tag (CR 1.14.5)", () => {
    let s = nexusEncounter();
    s = takeAs(s, "runner", declines, "declining the trace");
    s = playOn(s, accessOffered);
    expect(accessOffered(s)).toBe(false);
    expect(s.run).toBeNull();
    expect(s.runner.tags).toBe(0);
  });
});
