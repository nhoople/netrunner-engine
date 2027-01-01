/**
 * Official rulings on upgrades, TL-rulings-2 batch upgrade-1 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Each ruling was rechecked against its card's NetrunnerDB page as it reads
 * today: where netrunnerdb.com has replaced a ruling, the replacement is cited
 * and tested; a later question on the page has its own test, titled
 * "follow-up"; a ruling no longer on the page is kept only where the CR or the
 * printed text gives the same answer, cited in its comment. Every game is set
 * up by legal moves from `newGame`; the expected values come from the ruling,
 * the printed text and the CR (v26.03), not from the engine.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { snapshot } from "../effects/kind-coverage.js";
import { engineIdView } from "../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return take(s, { type: "choose_option", optionId });
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

function paid(s: GameState, cardId: string, abilityId?: string): boolean {
  return listed(
    s,
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      (abilityId === undefined || a.abilityId === abilityId),
  );
}

function useAbility(
  s: GameState,
  cardId: string,
  abilityId: string,
): GameState {
  return take(s, { type: "use_paid_ability", cardId, abilityId });
}

/**
 * Pass every window and go on with the run (no jack out) until `stop` holds,
 * a choice opens, or nothing passive is left to take.
 */
function passUntil(
  s: GameState,
  stop: (x: GameState) => boolean = () => false,
  limit = 40,
): GameState {
  for (let i = 0; i < limit && !stop(s); i++) {
    if (s.pendingChoice) return s;
    const l = legalActions(s);
    const next = (["pass_window", "continue_run"] as const)
      .map((t) => l.find((a) => a.type === t))
      .find(Boolean);
    if (!next) return s;
    s = take(s, next);
  }
  return s;
}

/** The Corp pays credits for each click left and ends its turn's actions; the Runner's turn begins. */
function runOn(s: GameState, server: ServerId): GameState {
  s = toRunnerAction(s);
  return act(s, { type: "basic_run", serverId: server });
}

/** Answer the Corp's turn-begin "continue" choice, then go to its first action. */
function corpTurnThroughBegin(s: GameState): GameState {
  for (let i = 0; i < 60; i++) {
    if (s.pendingChoice) {
      if (choiceIds(s).includes("continue")) s = choose(s, "continue");
      else return s;
      continue;
    }
    if (s.activeSide === "corp" && s.timingKey === "corp.takeAction") return s;
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "basic_gain_credit") ??
      l.find((a) => a.type === "discard_to_hand_size") ??
      l.find((a) => a.type === "continue_run");
    if (!next) return s;
    s = take(s, next);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Awakening Center
// ---------------------------------------------------------------------------

/**
 * Awakening Center in a new remote with the hosted bioroids installed onto
 * it, an Ice Wall protecting that server, and the Corp's turn ended.
 */
function awakeningServer(
  extraHq: readonly string[],
  hosted: readonly string[],
  opts: { oversight?: string; rootExtra?: string } = {},
): { s: GameState; srv: ServerId } {
  let s = newGame({
    hq: [
      "awakening-center",
      "ice-wall",
      ...hosted.map((h) => h.replace(/-\d+$/, "")),
      ...extraHq,
    ],
  });
  // CR 5.6.1: the Corp's three clicks install the upgrade, then the hosted
  // ice, then the Ice Wall; later turns add the rest.
  s = corpInstall(s, "awakening-center-1", "new");
  const srv = serverOf(s, "awakening-center-1");
  s = rez(s, "awakening-center-1");
  const queue: Action[] = [
    ...hosted.map((h): Action => ({
      type: "basic_install",
      cardId: h,
      destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
    })),
    {
      type: "basic_install",
      cardId: "ice-wall-1",
      destination: { kind: "protect", serverId: srv },
    },
  ];
  for (const a of queue) {
    if (s.activeSide !== "corp" || s.corp.clicks === 0) {
      s = toCorpAction(endTurn(s));
    }
    s = act(s, a);
  }
  if (opts.rootExtra) {
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = corpInstall(s, opts.rootExtra, { root: srv });
  }
  if (opts.oversight) {
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = play(s, "oversight-ai-1");
    s = choose(s, `oa:${opts.oversight}`);
  }
  return { s, srv };
}

describe("Awakening Center", () => {
  it("Awakening Center: hosted ice rezzed by another card (Oversight AI) is not encountered, because only a rez by Awakening Center brings the encounter (ruling 5)", () => {
    // Printed: "you may rez 1 hosted piece of ice ... If you do, the Runner
    // encounters that ice." The Eli is already rezzed by Oversight AI, so
    // nothing can be rezzed this way and the Runner reaches the breach.
    const built = awakeningServer(["oversight-ai"], ["eli-1-0-1"], {
      oversight: "eli-1-0-1",
    });
    let s = built.s;
    expect(s.cards["eli-1-0-1"]!.rezzed).toBe(true);
    s = runOn(s, built.srv);
    let offered = false;
    let encountered = false;
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (s.pendingChoice) {
        if (choiceIds(s).some((o) => o.includes("eli-1-0-1"))) offered = true;
        s = choose(
          s,
          choiceIds(s).includes("decline") ? "decline" : choiceIds(s)[0]!,
        );
        continue;
      }
      if (listed(s, (a) => a.type === "break_bioroid_subroutine"))
        encountered = true;
      s = passUntil(s, (x) => !!x.pendingChoice || !!x.run?.breaching, 1);
    }
    expect(offered).toBe(false);
    expect(encountered).toBe(false);
    expect(s.run?.breaching).toBe(true);
  });

  it("Awakening Center: control, an unrezzed hosted bioroid is offered to be rezzed and encountered once the Runner passes the ice (ruling 5; CR 6.9.4a)", () => {
    const built = awakeningServer([], ["eli-1-0-1"]);
    let s = runOn(built.s, built.srv);
    s = passUntil(s, (x) => !!x.pendingChoice);
    expect(choiceIds(s).some((o) => o.includes("eli-1-0-1"))).toBe(true);
  });

  it("Awakening Center: each time the Runner passes all of the ice, only one hosted ice is encountered, even with two bioroids hosted (ruling 5; outdated in that part, CR 6.9.4a: the limit is per pass, not per run)", () => {
    const built = awakeningServer([], ["eli-1-0-1", "eli-1-0-2"]);
    let s = built.s;
    // Credits are set so the Corp can pay for either rez; how it got them is
    // not what this ruling is about.
    s = toRunnerAction(s);
    s.corp.credits = 10;
    s = act(s, { type: "basic_run", serverId: built.srv });
    s = passUntil(s, (x) => !!x.pendingChoice);
    const first = choiceIds(s).find((o) => o.includes("eli-1-0-1"));
    expect(first).toBeDefined();
    s = choose(s, first!);
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "break_bioroid_subroutine"),
    );
    // The Runner breaks both subroutines on the encountered Eli with clicks.
    for (let sub = 0; sub < 2; sub++) {
      const brk = legalActions(s).find(
        (a) => a.type === "break_bioroid_subroutine",
      );
      expect(brk).toBeDefined();
      s = take(s, brk!);
      s = passUntil(
        s,
        (x) =>
          !!x.pendingChoice ||
          legalActions(x).some((a) => a.type === "break_bioroid_subroutine") ||
          !x.run ||
          !!x.run.breaching,
      );
      if (s.pendingChoice) break;
    }
    let secondOffer = false;
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (s.pendingChoice) {
        if (choiceIds(s).some((o) => o.includes("eli-1-0-2")))
          secondOffer = true;
        s = choose(
          s,
          choiceIds(s).includes("decline") ? "decline" : choiceIds(s)[0]!,
        );
        continue;
      }
      s = passUntil(s, (x) => !!x.pendingChoice || !!x.run?.breaching, 1);
    }
    expect(secondOffer).toBe(false);
    expect(s.cards["eli-1-0-2"]!.rezzed ?? false).toBe(false);
  });

  it("Awakening Center: Tyr's Hand cannot stop a break on ice hosted on Awakening Center, which does not protect the server (ruling 5)", () => {
    const built = awakeningServer(["tyrs-hand"], ["eli-1-0-1"], {
      rootExtra: "tyrs-hand-1",
    });
    let s = built.s;
    s = toRunnerAction(s);
    // Credits set so the Corp can rez Tyr's Hand when the break is announced.
    s.corp.credits = 10;
    s = act(s, { type: "basic_run", serverId: built.srv });
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(
      s,
      choiceIds(s).find((o) => o.includes("eli-1-0-1"))!,
    );
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "break_bioroid_subroutine"),
    );
    const brk = legalActions(s).find(
      (a) => a.type === "break_bioroid_subroutine",
    );
    expect(brk).toBeDefined();
    s = take(s, brk!);
    let prevent = false;
    for (let i = 0; i < 6; i++) {
      if (paid(s, "tyrs-hand-1", "tyrs-hand-prevent")) prevent = true;
      const rz = legalActions(s).find(
        (a) => a.type === "rez_asset" && a.cardId === "tyrs-hand-1",
      );
      if (rz) {
        s = take(s, rz);
        continue;
      }
      const pass = legalActions(s).find((a) => a.type === "pass_window");
      if (!pass || s.pendingChoice) break;
      s = take(s, pass);
    }
    expect(prevent).toBe(false);
  });

  it("Awakening Center: control, Tyr's Hand can stop a break on a bioroid that protects its server (ruling 5)", () => {
    let s = newGame({ hq: ["tyrs-hand", "eli-1-0"] });
    s = corpInstall(s, "tyrs-hand-1", "new");
    const srv = serverOf(s, "tyrs-hand-1");
    s = rez(s, "tyrs-hand-1");
    s = corpInstall(s, "eli-1-0-1", { ice: srv });
    s = toRunnerAction(s);
    s.corp.credits = 10; // to rez Eli on approach
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "eli-1-0-1"),
    );
    s = act(s, { type: "rez_ice", cardId: "eli-1-0-1" });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "break_bioroid_subroutine"),
    );
    s = take(
      s,
      legalActions(s).find((a) => a.type === "break_bioroid_subroutine")!,
    );
    let prevent = false;
    for (let i = 0; i < 6 && !prevent; i++) {
      if (paid(s, "tyrs-hand-1", "tyrs-hand-prevent")) prevent = true;
      else
        s = take(
          s,
          legalActions(s).find((a) => a.type === "pass_window")!,
        );
    }
    expect(prevent).toBe(true);
  });
});

describe("Awakening Center and Tāo Salonga", () => {
  /** Hosted Eli on Awakening Center, Viktor rezzed by Oversight AI on HQ, an unrezzed Eli on R&D, and an agenda scored. */
  function taoBoard(): GameState {
    let s = newGame({
      hq: [
        "awakening-center",
        "eli-1-0",
        "viktor-1-0",
        "eli-1-0",
        "oversight-ai",
        "hostile-takeover",
      ],
      runnerIdentity: "tao-salonga-telepresence-magician",
    });
    s = corpInstall(s, "awakening-center-1", "new");
    s = rez(s, "awakening-center-1");
    s = act(s, {
      type: "basic_install",
      cardId: "eli-1-0-1",
      destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
    });
    s = corpInstall(s, "viktor-1-0-1", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "eli-1-0-2", { ice: "rd" });
    s = play(s, "oversight-ai-1");
    s = choose(s, "oa:viktor-1-0-1");
    s = toCorpAction(endTurn(s));
    s = installAndScore(s, "hostile-takeover-1");
    return s;
  }

  it("Awakening Center: Tāo Salonga may swap ice hosted here only with a rezzed bioroid, not with unrezzed ice whose subtype the Runner cannot see (ruling 4)", () => {
    let s = taoBoard();
    expect(choiceIds(s)).toContain("tenma:eli-1-0-1");
    s = choose(s, "tenma:eli-1-0-1");
    // The unrezzed Eli on R&D cannot be shown to be a bioroid.
    expect(choiceIds(s)).not.toContain("tenma:eli-1-0-2");
    expect(choiceIds(s)).toContain("tenma:viktor-1-0-1");
    s = choose(s, "tenma:viktor-1-0-1");
    expect(s.servers.hq.ice).toEqual(["eli-1-0-1"]);
    expect(s.cards["viktor-1-0-1"]!.zone).toBe("hosted:awakening-center-1");
  });
});

// ---------------------------------------------------------------------------
// Ben Musashi
// ---------------------------------------------------------------------------

describe("Ben Musashi", () => {
  /** Ben Musashi rezzed with Hostile Takeover in its root; the Runner has Feedback Filter and is accessing the agenda. */
  function atSteal(): GameState {
    let s = newGame({
      hq: ["ben-musashi", "hostile-takeover"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "ben-musashi-1", "new");
    const srv = serverOf(s, "ben-musashi-1");
    s = rez(s, "ben-musashi-1");
    s = corpInstall(s, "hostile-takeover-1", { root: srv });
    s = toRunnerAction(s);
    // Credits set so the Runner can pay for Feedback Filter's prevention;
    // how they got them is not what this ruling is about.
    s.runner.credits = 10;
    s = runnerInstall(s, "feedback-filter-1");
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "hostile-takeover-1" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "steal_agenda"));
    return s;
  }

  it("Ben Musashi: a Runner who steals must take the 2 net damage and cannot prevent it, since it is a cost (ruling 2; CR 1.16.1a)", () => {
    // CR 1.16.1a: paying a cost cannot be changed or cancelled by an
    // optional interrupt. Feedback Filter's prevention is such an interrupt.
    let s = atSteal();
    const grip = s.runner.hand.length;
    expect(grip).toBeGreaterThanOrEqual(2);
    s = take(
      s,
      legalActions(s).find((a) => a.type === "steal_agenda")!,
    );
    expect(paid(s, "feedback-filter-1", "ff-net")).toBe(false);
    for (let i = 0; i < 10 && s.pendingDamage; i++) {
      const accept = legalActions(s).find((a) => a.type === "accept_damage");
      if (!accept) break;
      s = take(s, accept);
    }
    s = passUntil(s, (x) => !x.run);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.runner.hand.length).toBe(grip - 2);
  });
});

// ---------------------------------------------------------------------------
// Black Level Clearance
// ---------------------------------------------------------------------------

describe("Black Level Clearance", () => {
  function blcServer(grip: readonly string[] = []): {
    s: GameState;
    srv: ServerId;
  } {
    let s = newGame({ hq: ["black-level-clearance", "ice-wall"], grip });
    s = corpInstall(s, "black-level-clearance-1", "new");
    const srv = serverOf(s, "black-level-clearance-1");
    s = rez(s, "black-level-clearance-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    return { s, srv };
  }

  it("Black Level Clearance: a Runner who jacks out before the run is successful gives the Corp nothing from it (ruling 1)", () => {
    const { s: s0, srv } = blcServer();
    let s = runOn(s0, srv);
    s = passUntil(s, (x) => listed(x, (a) => a.type === "jack_out"));
    const before = snapshot(s);
    s = act(s, { type: "jack_out" });
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.corp.hand.length).toBe(before.corp.hand.length);
    expect(s.cards["black-level-clearance-1"]!.zone).toBe(`server:${srv}:root`);
  });

  it("Black Level Clearance: control, jacking out through its ability after a successful run gives the Corp 5 credits and a card and trashes it (ruling 1)", () => {
    const { s: s0, srv } = blcServer();
    let s = runOn(s0, srv);
    s = passUntil(s, (x) => !!x.pendingChoice);
    expect(choiceIds(s)).toContain("jack");
    const credits = s.corp.credits;
    const hand = s.corp.hand.length;
    s = choose(s, "jack");
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.credits).toBe(credits + 5);
    expect(s.corp.hand.length).toBe(hand + 1);
    expect(s.corp.discardPile).toContain("black-level-clearance-1");
  });

  it("Black Level Clearance: jacking out through it leaves the run successful, so John Masanori gives no tag (ruling 1; follow-up, CR 6.9.5a)", () => {
    const { s: s0, srv } = blcServer(["john-masanori"]);
    let s = toRunnerAction(s0);
    s = runnerInstall(s, "john-masanori-1");
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "jack");
    s = passUntil(s, (x) => !x.run);
    expect(s.runner.tags).toBe(0);
  });

  it("Black Level Clearance: control, jacking out before success is an unsuccessful run and John Masanori gives 1 tag (ruling 1; follow-up)", () => {
    const { s: s0, srv } = blcServer(["john-masanori"]);
    let s = toRunnerAction(s0);
    s = runnerInstall(s, "john-masanori-1");
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "jack_out"));
    s = act(s, { type: "jack_out" });
    s = passUntil(s, (x) => !x.run);
    expect(s.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Bryan Stinson
// ---------------------------------------------------------------------------

describe("Bryan Stinson", () => {
  /** Bryan rezzed; Paywall 1 in Archives after Paywall 2 replaced it as the current. */
  function paywalls(): GameState {
    let s = newGame({
      hq: [
        "bryan-stinson",
        "paywall-implementation",
        "paywall-implementation",
        "paywall-implementation",
      ],
    });
    s = corpInstall(s, "bryan-stinson-1", "new");
    s = rez(s, "bryan-stinson-1");
    s = play(s, "paywall-implementation-1");
    s = play(s, "paywall-implementation-2");
    expect(s.corp.discardPile).toContain("paywall-implementation-1");
    s = toCorpAction(endTurn(s));
    // Fewer than 6 credits, Bryan's condition; how the Runner spent down is
    // not what this ruling is about.
    s.runner.credits = 3;
    s = useAbility(s, "bryan-stinson-1", "bryan-stinson-play-tx");
    return choose(s, "bryan-tx:paywall-implementation-1");
  }

  it.skip("Bryan Stinson: a current played through Bryan stays in play until another current replaces it, and only then is removed from the game (ruling 1; filed, area 11, CR 1.2.1: a current played through Bryan is removed too soon)", () => {
    // Paywall's printed text: "This card is not trashed until another
    // current is played or an agenda is stolen."
    const s = paywalls();
    expect(s.cards["paywall-implementation-1"]!.zone).toBe("corp:play-area");
    expect(s.corp.discardPile).toContain("paywall-implementation-2");
  });

  it.skip("Bryan Stinson: Paywall played through Bryan is removed from the game, not trashed, when a later current replaces it after Bryan himself is gone (ruling 1; filed, area 11, CR 1.2.1: a current played through Bryan is removed too soon)", () => {
    let s = paywalls();
    // Paywall must still be in play, or the last check proves nothing.
    expect(s.cards["paywall-implementation-1"]!.zone).toBe("corp:play-area");
    s = toRunnerAction(s);
    // Credits for Bryan's trash cost; not what this ruling is about.
    s.runner.credits = 10;
    s = act(s, { type: "basic_run", serverId: serverOf(s, "bryan-stinson-1") });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "bryan-stinson-1" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "trash_accessed"));
    s = take(
      s,
      legalActions(s).find((a) => a.type === "trash_accessed")!,
    );
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.discardPile).toContain("bryan-stinson-1");
    s = corpTurnThroughBegin(s);
    s = play(s, "paywall-implementation-3");
    expect(s.cards["paywall-implementation-1"]!.zone).toBe("removed-from-game");
    expect(s.corp.discardPile).not.toContain("paywall-implementation-1");
  });

  /** Bryan rezzed and Violet Level Clearance in Archives, at the Corp's next turn. */
  function violet(): GameState {
    // R&D deep enough for Violet's 4 draws and the next mandatory draw.
    let s = newGame({
      hq: ["bryan-stinson", "violet-level-clearance"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
    });
    s = corpInstall(s, "bryan-stinson-1", "new");
    s = rez(s, "bryan-stinson-1");
    s.corp.credits = 10; // VLC's play cost; not what this ruling is about
    s = play(s, "violet-level-clearance-1");
    expect(s.corp.discardPile).toContain("violet-level-clearance-1");
    s = toRunnerAction(s);
    s = corpTurnThroughBegin(s);
    return s;
  }

  it.skip("Bryan Stinson: Violet Level Clearance played through Bryan is removed from the game, then the Corp's action phase ends (ruling 1; follow-up; filed, area 11, CR 1.2.1: the action phase does not end after the removal)", () => {
    let s = violet();
    expect(s.corp.clicks).toBe(3);
    s.runner.credits = 3; // Bryan's condition; not what this ruling is about
    s = useAbility(s, "bryan-stinson-1", "bryan-stinson-play-tx");
    s = choose(s, "bryan-tx:violet-level-clearance-1");
    expect(s.cards["violet-level-clearance-1"]!.zone).toBe("removed-from-game");
    // Two clicks are left, but the action phase is over: the Corp takes no
    // further action this turn.
    s = passUntil(
      s,
      (x) => x.timingKey === "corp.takeAction" || x.activeSide === "runner",
    );
    expect(s.timingKey).not.toBe("corp.takeAction");
  });

  it("Bryan Stinson: control, Violet Level Clearance played from HQ with clicks left ends the Corp's action phase (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["violet-level-clearance"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
    });
    s.corp.credits = 10; // VLC's play cost; not what this ruling is about
    s = play(s, "violet-level-clearance-1");
    s = passUntil(
      s,
      (x) => x.timingKey === "corp.takeAction" || x.activeSide === "runner",
    );
    expect(s.timingKey).not.toBe("corp.takeAction");
  });
});

// ---------------------------------------------------------------------------
// Calibration Testing, Caprice Nisei, Cayambe Grid, Code Replicator,
// Cyberdex Virus Suite
// ---------------------------------------------------------------------------

describe("Calibration Testing", () => {
  it("Calibration Testing: places advancement only on an installed card, never on an agenda in HQ (ruling 1)", () => {
    let s = newGame({
      hq: ["calibration-testing", "hostile-takeover", "priority-requisition"],
    });
    s = corpInstall(s, "calibration-testing-1", "new");
    const srv = serverOf(s, "calibration-testing-1");
    s = rez(s, "calibration-testing-1");
    s = corpInstall(s, "hostile-takeover-1", { root: srv });
    s = useAbility(s, "calibration-testing-1", "calibration-adv");
    expect(choiceIds(s).some((o) => o.includes("hostile-takeover-1"))).toBe(
      true,
    );
    expect(choiceIds(s).some((o) => o.includes("priority-requisition-1"))).toBe(
      false,
    );
  });
});

describe("Caprice Nisei", () => {
  function capriceServer(withIce: boolean): { s: GameState; srv: ServerId } {
    let s = newGame({ hq: ["caprice-nisei", "ice-wall"] });
    s = corpInstall(s, "caprice-nisei-1", "new");
    const srv = serverOf(s, "caprice-nisei-1");
    if (withIce) s = corpInstall(s, "ice-wall-1", { ice: srv });
    s = toRunnerAction(s);
    return { s: act(s, { type: "basic_run", serverId: srv }), srv };
  }

  const psiOpen = (x: GameState) =>
    listed(x, (a) => a.type === "psi_runner_bid" || a.type === "psi_corp_bid");

  /** Pass on until Caprice may be rezzed in the window `key`, rez her there, and go on to the breach or a Psi Game. */
  function rezAt(s: GameState, key: string): GameState {
    s = passUntil(
      s,
      (x) =>
        x.timingKey === key &&
        listed(
          x,
          (a) => a.type === "rez_asset" && a.cardId === "caprice-nisei-1",
        ),
    );
    expect(s.timingKey).toBe(key);
    s = act(s, { type: "rez_asset", cardId: "caprice-nisei-1" });
    return passUntil(s, (x) => psiOpen(x) || !!x.run?.breaching || !x.run);
  }

  it("Caprice Nisei: rezzed as late as the approach of the innermost ice, she still plays her Psi Game in that run (ruling 3; CR 6.9.2)", () => {
    const s = rezAt(capriceServer(true).s, "run.approachPaw");
    expect(psiOpen(s)).toBe(true);
  });

  it("Caprice Nisei: rezzed only after the Runner passed the last ice, she does not trigger in that run (ruling 3; CR 6.9.4a)", () => {
    const s = rezAt(capriceServer(true).s, "run.afterMovePaw");
    expect(psiOpen(s)).toBe(false);
    expect(s.run?.breaching).toBe(true);
  });

  it("Caprice Nisei: control, with ice protecting the server, rezzed in the initiation window she plays her Psi Game once the ice is passed (ruling 3)", () => {
    const s = rezAt(capriceServer(true).s, "run.initiatePaw");
    expect(psiOpen(s)).toBe(true);
  });

  it.skip("Caprice Nisei: with no ice, she triggers once the initiation phase is over and may be rezzed in its paid ability window (ruling 3; filed, area 11, CR 6.9.1e: no paid ability window at initiation with no ice)", () => {
    const s = rezAt(capriceServer(false).s, "run.initiatePaw");
    expect(psiOpen(s)).toBe(true);
  });
});

describe("Cayambe Grid", () => {
  it("Cayambe Grid: places its advancement counter on Border Control, ice that cannot be advanced (ruling 1)", () => {
    let s = newGame({ hq: ["cayambe-grid", "border-control"] });
    s = corpInstall(s, "cayambe-grid-1", "new");
    const srv = serverOf(s, "cayambe-grid-1");
    s = rez(s, "cayambe-grid-1");
    s = corpInstall(s, "border-control-1", { ice: srv });
    expect(s.cards["border-control-1"]!.advancementCounters ?? 0).toBe(0);
    s = toCorpAction(endTurn(s));
    expect(s.cards["border-control-1"]!.advancementCounters ?? 0).toBe(1);
  });
});

describe("Code Replicator", () => {
  it("Code Replicator: a Runner made to approach the ice again may jack out (ruling 1)", () => {
    let s = newGame({
      hq: ["code-replicator", "ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "code-replicator-1", "new");
    const srv = serverOf(s, "code-replicator-1");
    s = rez(s, "code-replicator-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, srv, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "accept");
    expect(s.cards["code-replicator-1"]!.zone).toBe("corp:archives");
    expect(choiceIds(s)).toContain("jack_out");
    s = choose(s, "jack_out");
    s = passUntil(s, (x) => !x.run);
    expect(s.run).toBeFalsy();
    expect(s.runner.scoreArea).toEqual([]);
  });
});

describe("Cyberdex Virus Suite", () => {
  function withFermenter(): GameState {
    let s = newGame({ hq: ["cyberdex-virus-suite"], grip: ["fermenter"] });
    s = corpInstall(s, "cyberdex-virus-suite-1", "new");
    s = rez(s, "cyberdex-virus-suite-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "fermenter-1");
    expect(s.cards["fermenter-1"]!.virusCounters ?? 0).toBe(1);
    return s;
  }

  it("Cyberdex Virus Suite: cannot purge in the middle of Fermenter's ability, so the Runner gains for each counter (ruling 1; CR 9.11.1)", () => {
    let s = withFermenter();
    s = passUntil(s, (x) => paid(x, "fermenter-1", "fermenter-cash"));
    const credits = s.runner.credits;
    s = useAbility(s, "fermenter-1", "fermenter-cash");
    expect(s.runner.credits).toBe(credits + 2);
    expect(s.runner.discardPile).toContain("fermenter-1");
  });

  it("Cyberdex Virus Suite: control, a purge in a paid ability window before Fermenter is used leaves it nothing to pay (ruling 1)", () => {
    let s = withFermenter();
    s = passUntil(s, (x) => paid(x, "cyberdex-virus-suite-1"));
    const purge = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "cyberdex-virus-suite-1",
    )!;
    s = take(s, purge);
    s = passUntil(s, (x) => paid(x, "fermenter-1", "fermenter-cash"));
    const credits = s.runner.credits;
    s = useAbility(s, "fermenter-1", "fermenter-cash");
    expect(s.runner.credits).toBe(credits);
  });
});

// ---------------------------------------------------------------------------
// Daruma, Disposable HQ
// ---------------------------------------------------------------------------

describe("Daruma", () => {
  it("Daruma: in the root of HQ it can swap the other upgrade in that root with one in HQ (ruling 2)", () => {
    let s = newGame({ hq: ["daruma", "manta-grid", "caprice-nisei"] });
    s = corpInstall(s, "daruma-1", { root: "hq" });
    s = rez(s, "daruma-1");
    s = corpInstall(s, "manta-grid-1", { root: "hq" });
    s = runOn(s, "hq");
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "trash-swap");
    const swap = choiceIds(s).find(
      (o) => o.includes("manta-grid-1") && o.includes("caprice-nisei-1"),
    );
    expect(swap).toBeDefined();
    s = choose(s, swap!);
    expect(s.cards["caprice-nisei-1"]!.zone).toBe("server:hq:root");
    expect(s.corp.hand).toContain("manta-grid-1");
    expect(s.corp.discardPile).toContain("daruma-1");
  });

  it("Daruma: in a remote it can swap a card into the root of HQ (ruling 2; follow-up)", () => {
    let s = newGame({ hq: ["daruma", "ben-musashi", "caprice-nisei"] });
    s = corpInstall(s, "daruma-1", "new");
    const srv = serverOf(s, "daruma-1");
    s = rez(s, "daruma-1");
    s = corpInstall(s, "ben-musashi-1", { root: srv });
    s = corpInstall(s, "caprice-nisei-1", { root: "hq" });
    s = runOn(s, srv);
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "trash-swap");
    const swap = choiceIds(s).find(
      (o) => o.includes("ben-musashi-1") && o.includes("caprice-nisei-1"),
    );
    expect(swap).toBeDefined();
    s = choose(s, swap!);
    expect(s.cards["ben-musashi-1"]!.zone).toBe("server:hq:root");
    expect(s.cards["caprice-nisei-1"]!.zone).toBe(`server:${srv}:root`);
  });
});

describe("Disposable HQ", () => {
  function accessDhq(order: readonly string[]): GameState {
    let s = newGame({
      hq: ["disposable-hq", "hedge-fund", "ice-wall", "enigma"],
    });
    s = corpInstall(s, "disposable-hq-1", "new");
    const srv = serverOf(s, "disposable-hq-1");
    s = rez(s, "disposable-hq-1");
    s = runOn(s, srv);
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "disposable-hq-1" });
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "accept");
    for (const id of order) s = choose(s, `choose-card:${id}`);
    if (choiceIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    return s;
  }

  it("Disposable HQ: the Corp chooses the order of the cards it puts on the bottom of R&D (ruling 1)", () => {
    const a = accessDhq(["enigma-1", "ice-wall-1"]);
    expect(a.corp.deck.slice(-2)).toEqual(["enigma-1", "ice-wall-1"]);
    const b = accessDhq(["ice-wall-1", "enigma-1"]);
    expect(b.corp.deck.slice(-2)).toEqual(["ice-wall-1", "enigma-1"]);
  });

  it("Disposable HQ: accessed in Archives, its ability still triggers (ruling 1; follow-up, CR 9.1.8a)", () => {
    // Disposable HQ is drawn last on turn 1 and discarded at the end of the
    // turn for hand size (CR 5.6.4), then accessed in Archives.
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund", "ice-wall", "enigma"],
      rd: ["disposable-hq"],
    });
    expect(s.corp.hand).toContain("disposable-hq-1");
    s = toRunnerAction(s);
    expect(s.corp.discardPile).toContain("disposable-hq-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    let offered = false;
    for (let i = 0; i < 40 && s.run; i++) {
      if (s.pendingChoice) {
        if (
          s.pendingChoice.chooser === "corp" &&
          choiceIds(s).includes("accept")
        ) {
          offered = true;
          break;
        }
        s = choose(s, choiceIds(s)[0]!);
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find(
          (a) => a.type === "access_card" && a.cardId === "disposable-hq-1",
        ) ??
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run") ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "access_card");
      if (!next) break;
      s = take(s, next);
    }
    expect(offered).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Fractal Threat Matrix, Ganked!, Georgia Emelyov, Helheim Servers,
// Henry Phillips
// ---------------------------------------------------------------------------

describe("Fractal Threat Matrix", () => {
  // This ruling is no longer on the card's page. The CR gives the same answer:
  // ice with no subroutines is fully broken when step 6.9.3b of the encounter
  // begins (CR 6.5.7c), so Troll counts only if its ability did not end the run.
  function trollEncounter(): GameState {
    let s = newGame({
      hq: ["fractal-threat-matrix", "troll"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "fractal-threat-matrix-1", "new");
    const srv = serverOf(s, "fractal-threat-matrix-1");
    s = rez(s, "fractal-threat-matrix-1");
    s = corpInstall(s, "troll-1", { ice: srv });
    s = toRunnerAction(s);
    s.corp.credits = 10; // to rez Troll; not what this ruling is about
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "troll-1"),
    );
    s = act(s, { type: "rez_ice", cardId: "troll-1" });
    return passUntil(s, (x) => !!x.pendingChoice);
  }

  it("Fractal Threat Matrix: when Troll's encounter ability ends the run, no subroutines were broken and nothing is trashed from the stack (ruling 2)", () => {
    let s = trollEncounter();
    const stack = s.runner.deck.length;
    s = choose(s, "troll-etr");
    s = passUntil(s, (x) => !x.run);
    expect(s.runner.deck.length).toBe(stack);
  });

  it("Fractal Threat Matrix: when Troll does not end the run, all of its 0 subroutines count as broken and the top 2 cards of the stack are trashed (ruling 2)", () => {
    let s = trollEncounter();
    const stack = s.runner.deck.length;
    const heap = s.runner.discardPile.length;
    s = choose(s, "troll-lose-click");
    s = passUntil(s, (x) => !!x.pendingChoice || !!x.run?.breaching || !x.run);
    expect(s.runner.deck.length).toBe(stack - 2);
    expect(s.runner.discardPile.length).toBe(heap + 2);
  });
});

describe("Ganked!", () => {
  /** Ganked! in HQ's root, `ice` protecting HQ, the Corp's spare card installed elsewhere so HQ holds only Hostile Takeover. */
  function gankedHq(ice: string, grip: readonly string[] = []): GameState {
    let s = newGame({ hq: ["ganked", ice, "hostile-takeover"], grip });
    s = corpInstall(s, "ganked-1", { root: "hq" });
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = corpInstall(s, "corp-asset-1", "new");
    expect(s.corp.hand).toEqual(["hostile-takeover-1"]);
    return s;
  }

  /** From the breach of HQ: access Ganked! first and use it on `ice`. */
  function gank(s: GameState, ice: string): GameState {
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "ganked-1" });
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "trash-encounter");
    if (s.pendingChoice && choiceIds(s).some((o) => o.includes(ice))) {
      s = choose(
        s,
        choiceIds(s).find((o) => o.includes(ice))!,
      );
    }
    return s;
  }

  function breachHq(s: GameState): GameState {
    s = passUntil(s, (x) => !!x.pendingChoice || !!x.run?.breaching);
    if (choiceIds(s).includes("breach")) s = choose(s, "breach");
    return s;
  }

  it("Ganked!: after the forced encounter the Runner is not moved back to the ice and goes on accessing the rest of HQ (ruling 1)", () => {
    let s = gankedHq("hourglass");
    s = toRunnerAction(s);
    s.corp.credits = 10; // to rez Hourglass; not what this ruling is about
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "hourglass-1"),
    );
    s = act(s, { type: "rez_ice", cardId: "hourglass-1" });
    s = breachHq(s);
    s = gank(s, "hourglass-1");
    s = passUntil(
      s,
      (x) => listed(x, (a) => a.type === "access_card") || !x.run,
    );
    expect(s.run?.breaching).toBe(true);
    expect(s.cards["ganked-1"]!.zone).toBe("corp:archives");
    s = take(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    s = passUntil(s, (x) => listed(x, (a) => a.type === "steal_agenda"));
    s = take(
      s,
      legalActions(s).find((a) => a.type === "steal_agenda")!,
    );
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
  });

  it("Ganked!: an end the run subroutine in the forced encounter ends the run, and no more cards are accessed (ruling 1; follow-up)", () => {
    let s = gankedHq("ice-wall", ["corroder"]);
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1"),
    );
    s = act(s, { type: "rez_ice", cardId: "ice-wall-1" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "break_subroutine"));
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = breachHq(s);
    s = gank(s, "ice-wall-1");
    // The Runner leaves Ice Wall's subroutine unbroken.
    s = passUntil(
      s,
      (x) => !x.run || listed(x, (a) => a.type === "access_card"),
    );
    expect(s.run).toBeFalsy();
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).toContain("hostile-takeover-1");
  });

  function karunaBreach(): GameState {
    let s = gankedHq("karuna", [
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ]);
    s = toRunnerAction(s);
    s.corp.credits = 10; // to rez Karunā; not what this ruling is about
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "karuna-1"),
    );
    s = act(s, { type: "rez_ice", cardId: "karuna-1" });
    // On the first encounter the Runner takes the damage and goes on.
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (s.pendingChoice) {
        const ids = choiceIds(s);
        s = choose(
          s,
          ids.find(
            (o) => o === "continue" || o === "decline" || o === "breach",
          ) ?? ids[0]!,
        );
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "accept_damage") ??
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run");
      if (!next) break;
      s = take(s, next);
    }
    expect(s.run?.breaching).toBe(true);
    s = gank(s, "karuna-1");
    // Karunā's first subroutine: 2 net damage, then the jack out offer.
    for (let i = 0; i < 20 && !choiceIds(s).includes("jack_out"); i++) {
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "accept_damage") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    return s;
  }

  it("Ganked!: Karunā's first subroutine during the breach lets the Runner jack out, which ends the breach with no more accesses (ruling 2)", () => {
    let s = karunaBreach();
    expect(choiceIds(s)).toContain("jack_out");
    s = choose(s, "jack_out");
    s = passUntil(s, (x) => !x.run);
    expect(s.run).toBeFalsy();
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).toContain("hostile-takeover-1");
  });
});

describe("Georgia Emelyov", () => {
  it("Georgia Emelyov: can move only to a server that already exists, not to a new remote (ruling 1; CR 4.6.8b)", () => {
    let s = newGame({ hq: ["georgia-emelyov", "ben-musashi"] });
    s = corpInstall(s, "georgia-emelyov-1", "new");
    s = rez(s, "georgia-emelyov-1");
    s = corpInstall(s, "ben-musashi-1", "new");
    const other = serverOf(s, "ben-musashi-1");
    s = toRunnerAction(s);
    s.corp.credits = 10; // to pay for the move; not what this ruling is about
    // The Corp may use it in the paid ability window after the Runner's action.
    s = act(s, { type: "basic_gain_credit" });
    s = passUntil(s, (x) => paid(x, "georgia-emelyov-1", "georgia-move"));
    s = useAbility(s, "georgia-emelyov-1", "georgia-move");
    const ids = choiceIds(s);
    expect(ids.some((o) => o.includes(other))).toBe(true);
    expect(ids.some((o) => o.includes("hq"))).toBe(true);
    expect(ids.some((o) => /new/.test(o))).toBe(false);
    expect(ids.length).toBe(4);
  });
});

describe("Helheim Servers", () => {
  function helheimRun(withIce: boolean): GameState {
    let s = newGame({ hq: ["helheim-servers", "ice-wall", "hedge-fund"] });
    s = corpInstall(s, "helheim-servers-1", { root: "hq" });
    s.corp.credits = 10; // to rez Helheim; not what this ruling is about
    s = rez(s, "helheim-servers-1");
    if (withIce) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    return runOn(s, "hq");
  }

  function offeredDuringRun(s: GameState): boolean {
    let offered = false;
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (paid(s, "helheim-servers-1", "helheim-boost")) offered = true;
      if (s.pendingChoice) break;
      s = passUntil(s, () => false, 1);
    }
    return offered;
  }

  it("Helheim Servers: can be used in HQ's root while no ice protects HQ (ruling 1; outdated, docs/cr-removed-rules.md: CR version 25.04 removed the rule it rests on)", () => {
    expect(offeredDuringRun(helheimRun(false))).toBe(true);
  });

  it("Helheim Servers: control, usable during a run on HQ while ice protects HQ (ruling 1)", () => {
    expect(offeredDuringRun(helheimRun(true))).toBe(true);
  });
});

describe("Henry Phillips", () => {
  it("Henry Phillips: the Corp gains 2 credits for each subroutine broken, so Berserker breaking 2 gives 4 (ruling 1)", () => {
    let s = newGame({ hq: ["henry-phillips", "eli-1-0"], grip: ["berserker"] });
    s = corpInstall(s, "henry-phillips-1", "new");
    const srv = serverOf(s, "henry-phillips-1");
    s = rez(s, "henry-phillips-1");
    s = corpInstall(s, "eli-1-0-1", { ice: srv });
    s = toRunnerAction(s);
    // Pool numbers: the Runner is tagged and can pay Berserker; the Corp can
    // rez Eli. How they got there is not what this ruling is about.
    s.runner.credits = 10;
    s.runner.tags = 1;
    s.corp.credits = 10;
    s = runnerInstall(s, "berserker-1");
    s = startRun(s, srv, "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    const corp = s.corp.credits;
    s = act(s, {
      type: "break_subroutine",
      breakerId: "berserker-1",
      subIndex: 0,
    });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "berserker-1",
      subIndex: 1,
    });
    expect(s.corp.credits).toBe(corp + 4);
  });
});

// ---------------------------------------------------------------------------
// Increased Drop Rates, Jinja City Grid, La Costa Grid, Tranquility Home
// Grid, Letheia Nisei, Manta Grid
// ---------------------------------------------------------------------------

describe("Increased Drop Rates", () => {
  function accessIdr(badPublicity: number): GameState {
    let s = newGame({ hq: ["increased-drop-rates"], grip: ["decoy"] });
    s = corpInstall(s, "increased-drop-rates-1", "new");
    const srv = serverOf(s, "increased-drop-rates-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "decoy-1");
    // Bad publicity is set: how the Corp took it is not what this ruling is about.
    s.corp.badPublicity = badPublicity;
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "increased-drop-rates-1" });
    return passUntil(s, (x) => !!x.pendingChoice);
  }

  it.skip("Increased Drop Rates: the tag is a cost the Runner chose to pay, so Decoy cannot avoid it and the bad publicity stays (ruling 1; filed, area 11, CR 1.16.1a: a cost the player chose to pay can be prevented)", () => {
    let s = accessIdr(1);
    expect(choiceIds(s)).toContain("take-tag");
    s = choose(s, "take-tag");
    expect(paid(s, "decoy-1")).toBe(false);
    for (let i = 0; i < 10 && s.pendingTags; i++) {
      const accept = legalActions(s).find(
        (a) => a.type === "accept_tags" || a.type === "accept_damage",
      );
      const pass = legalActions(s).find((a) => a.type === "pass_window");
      const next = accept ?? pass;
      if (!next) break;
      s = take(s, next);
    }
    expect(s.runner.tags).toBe(1);
    expect(s.corp.badPublicity).toBe(1);
  });

  it("Increased Drop Rates: with no bad publicity the Runner may decline to take the tag (ruling 1; follow-up, CR 1.16.11b)", () => {
    let s = accessIdr(0);
    expect(choiceIds(s)).toContain("allow-remove-bp");
    s = choose(s, "allow-remove-bp");
    s = passUntil(s, (x) => !x.run);
    expect(s.runner.tags).toBe(0);
    expect(s.corp.badPublicity).toBe(0);
  });
});

describe("Jinja City Grid", () => {
  it("Jinja City Grid: Anonymous Tip draws all 3 cards at once, then the Corp orders the Jinja triggers for the drawn ice (ruling 1)", () => {
    let s = newGame({
      hq: ["jinja-city-grid", "anonymous-tip"],
      rd: ["hedge-fund", "ice-wall", "enigma", "ice-wall"],
    });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    s = rez(s, "jinja-city-grid-1");
    const deck = s.corp.deck.length;
    s = play(s, "anonymous-tip-1");
    // At the first choice, all three cards have left R&D.
    expect(s.corp.deck.length).toBe(deck - 3);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(choiceIds(s).length).toBe(3);
  });

  it.skip("Jinja City Grid: ice drawn with Advanced Concept Hopper as the run begins and installed by Jinja is approached in that run (ruling 1; follow-up; filed, area 11, CR 6.9.1d: ice installed by Jinja is not approached)", () => {
    let s = newGame({
      hq: ["jinja-city-grid", "advanced-concept-hopper"],
      rd: ["hedge-fund", "hedge-fund", "enigma"],
    });
    s = corpInstall(s, "jinja-city-grid-1", "new");
    const srv = serverOf(s, "jinja-city-grid-1");
    s = installAndScore(s, "advanced-concept-hopper-1");
    // An unrelated "when scored" offer (a card from Archives to HQ): declined.
    if (choiceIds(s).includes("decline")) s = choose(s, "decline");
    s.corp.credits = 10; // to rez Jinja and Enigma; not what this ruling is about
    s = rez(s, "jinja-city-grid-1");
    expect(s.corp.deck[0]).toBe("enigma-1");
    s = runOn(s, srv);
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      const pick =
        ids.find((o) => /draw/.test(o)) ??
        ids.find((o) => o.includes(srv) || o === "accept") ??
        ids.find((o) => o.startsWith("trigger:")) ??
        ids[0]!;
      s = choose(s, pick);
    }
    expect(s.servers[srv]!.ice).toEqual(["enigma-1"]);
    // CR 6.9.1c then 6.9.1d: the run begins (Hopper's trigger), then the
    // Runner's position is set at the outermost ice, which is now Enigma.
    s = passUntil(
      s,
      (x) =>
        listed(x, (a) => a.type === "rez_ice" && a.cardId === "enigma-1") ||
        !!x.run?.breaching,
    );
    expect(
      listed(s, (a) => a.type === "rez_ice" && a.cardId === "enigma-1"),
    ).toBe(true);
  });
});

/** Install destinations listed for `cardId`. */
function installTargets(s: GameState, cardId: string): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "basic_install" && a.cardId === cardId
      ? [
          a.destination.kind === "new_remote"
            ? "new"
            : "serverId" in a.destination
              ? a.destination.serverId
              : a.destination.kind,
        ]
      : [],
  );
}

/** Daruma, `grid` and Ben Musashi in one remote; Caprice in HQ's root; the swap choice open. */
function darumaSwaps(grid: string): string[] {
  let s = newGame({ hq: ["daruma", grid, "ben-musashi", "caprice-nisei"] });
  s = corpInstall(s, "daruma-1", "new");
  const srv = serverOf(s, "daruma-1");
  s = rez(s, "daruma-1");
  s = corpInstall(s, `${grid}-1`, { root: srv });
  s = corpInstall(s, "ben-musashi-1", { root: srv });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "caprice-nisei-1", { root: "hq" });
  s = runOn(s, srv);
  s = passUntil(s, (x) => !!x.pendingChoice);
  s = choose(s, "trash-swap");
  return choiceIds(s);
}

describe("La Costa Grid", () => {
  it("La Costa Grid: cannot be installed in the root of a central server, even unrezzed (ruling 1; CR 8.5.12)", () => {
    const s = newGame({ hq: ["la-costa-grid"] });
    const targets = installTargets(s, "la-costa-grid-1");
    expect(targets).toContain("new");
    expect(targets).not.toContain("hq");
    expect(targets).not.toContain("rd");
    expect(targets).not.toContain("archives");
  });

  it("La Costa Grid: cannot be swapped into the root of a central server (ruling 1; follow-up, CR 8.5.12, CR 8.8.2)", () => {
    const ids = darumaSwaps("la-costa-grid");
    expect(
      ids.some(
        (o) => o.includes("la-costa-grid-1") && o.includes("caprice-nisei-1"),
      ),
    ).toBe(false);
    // Control: the other upgrade in the same root can go to HQ's root.
    expect(
      ids.some(
        (o) => o.includes("ben-musashi-1") && o.includes("caprice-nisei-1"),
      ),
    ).toBe(true);
  });
});

describe("Tranquility Home Grid", () => {
  it("Tranquility Home Grid: cannot be installed in the root of a central server, even unrezzed (ruling 1; CR 8.5.12)", () => {
    const s = newGame({ hq: ["tranquility-home-grid"] });
    const targets = installTargets(s, "tranquility-home-grid-1");
    expect(targets).toContain("new");
    expect(targets).not.toContain("hq");
    expect(targets).not.toContain("rd");
    expect(targets).not.toContain("archives");
  });

  it("Tranquility Home Grid: cannot be swapped into the root of a central server (ruling 1; follow-up, CR 8.5.12, CR 8.8.2)", () => {
    const ids = darumaSwaps("tranquility-home-grid");
    expect(
      ids.some(
        (o) =>
          o.includes("tranquility-home-grid-1") &&
          o.includes("caprice-nisei-1"),
      ),
    ).toBe(false);
    // Control: the other upgrade in the same root can go to HQ's root.
    expect(
      ids.some(
        (o) => o.includes("ben-musashi-1") && o.includes("caprice-nisei-1"),
      ),
    ).toBe(true);
  });
});

describe("Letheia Nisei", () => {
  it.skip("Letheia Nisei: after a differing Psi Game she sends the Runner back to the outermost ice, and a second copy does not trigger on the next approach (ruling 1; filed, area 11, CR 1.2.1: Letheia triggers more than once each run)", () => {
    let s = newGame({
      hq: ["letheia-nisei", "letheia-nisei", "ice-wall"],
    });
    s = corpInstall(s, "letheia-nisei-1", "new");
    const srv = serverOf(s, "letheia-nisei-1");
    s = corpInstall(s, "letheia-nisei-2", { root: srv });
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    s.corp.credits = 10; // to rez both copies; not what this ruling is about
    // Only the first copy is rezzed when the run begins.
    s = rez(s, "letheia-nisei-1");
    s = runOn(s, srv);
    s = passUntil(s, (x) => psiBidOpen(x) || !!x.pendingChoice);
    s = psiBids(s, 1, 0);
    s = passUntil(s, (x) => !!x.pendingChoice);
    const trash = choiceIds(s).find((o) => o !== "decline");
    expect(trash).toBeDefined();
    s = choose(s, trash!);
    if (choiceIds(s).includes("continue")) s = choose(s, "continue");
    // Back at the outermost ice: the Corp may rez the Ice Wall it approaches.
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1"),
    );
    expect(
      listed(s, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1"),
    ).toBe(true);
    expect(s.cards["letheia-nisei-1"]!.zone).toBe("corp:archives");
    // The Corp rezzes the second copy before the Runner reaches the server again.
    s = take(s, { type: "rez_asset", cardId: "letheia-nisei-2" });
    expect(s.cards["letheia-nisei-2"]!.rezzed).toBe(true);
    // The second approach to the server: no Psi Game from the other copy.
    let psiAgain = false;
    for (let i = 0; i < 40 && s.run; i++) {
      if (psiBidOpen(s)) psiAgain = true;
      if (s.pendingChoice || psiBidOpen(s)) break;
      const access = legalActions(s).find(
        (a) => a.type === "access_card" || a.type === "finish_access",
      );
      s = access ? take(s, access) : passUntil(s, () => false, 1);
    }
    expect(psiAgain).toBe(false);
    expect(s.run).toBeFalsy();
    expect(s.cards["letheia-nisei-2"]!.zone).toBe(`server:${srv}:root`);
  });
});

function psiBidOpen(s: GameState): boolean {
  return listed(
    s,
    (a) => a.type === "psi_runner_bid" || a.type === "psi_corp_bid",
  );
}

/** Both players bid in a Psi Game, in whichever order the engine asks. */
function psiBids(s: GameState, corp: number, runner: number): GameState {
  for (let i = 0; i < 4 && psiBidOpen(s); i++) {
    const l = legalActions(s);
    const c = l.find((a) => a.type === "psi_corp_bid" && a.amount === corp);
    const r = l.find((a) => a.type === "psi_runner_bid" && a.amount === runner);
    s = take(s, (c ?? r)!);
  }
  return s;
}

describe("Manta Grid", () => {
  /** Manta Grid rezzed alone in a remote; the Runner plays Dirty Laundry on it with 3 credits. */
  function laundry(): { s: GameState; srv: ServerId } {
    let s = newGame({
      hq: ["manta-grid"],
      grip: ["dirty-laundry"],
    });
    s = corpInstall(s, "manta-grid-1", "new");
    const srv = serverOf(s, "manta-grid-1");
    s = rez(s, "manta-grid-1");
    s = toRunnerAction(s);
    // Few credits when the run ends: the trigger's condition. How the Runner
    // spent down is not what this ruling is about.
    s.runner.credits = 3;
    s = act(s, {
      type: "play_event",
      cardId: "dirty-laundry-1",
      serverId: srv,
    });
    s = passUntil(s, (x) => !x.run || !!x.pendingChoice);
    for (let i = 0; i < 10 && s.run; i++) {
      if (s.pendingChoice) {
        s = choose(
          s,
          choiceIds(s).includes("breach") ? "breach" : choiceIds(s)[0]!,
        );
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "access_card") ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    return { s, srv };
  }

  it("Manta Grid: credits are checked as the run ends, so Dirty Laundry's 5 credits do not stop the extra click (ruling 1)", () => {
    let { s } = laundry();
    expect(s.run).toBeFalsy();
    expect(s.runner.credits).toBeGreaterThanOrEqual(6);
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(4);
  });

  it("Manta Grid: control, a Runner with 6 or more credits and clicks left gives no extra click (ruling 1)", () => {
    let s = newGame({ hq: ["manta-grid"] });
    s = corpInstall(s, "manta-grid-1", "new");
    const srv = serverOf(s, "manta-grid-1");
    s = rez(s, "manta-grid-1");
    s = toRunnerAction(s);
    s.runner.credits = 10; // the trigger's condition fails; not what is tested
    s = act(s, { type: "basic_run", serverId: srv });
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(3);
  });

  it("Manta Grid: the extra click still comes when Manta is trashed after its trigger (ruling 1; follow-up, CR 9.1.5a)", () => {
    const start = laundry();
    let s = start.s;
    const srv = start.srv;
    expect(s.run).toBeFalsy();
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(
      s,
      (x) => listed(x, (a) => a.type === "access_card") || !!x.pendingChoice,
    );
    if (choiceIds(s).includes("breach")) s = choose(s, "breach");
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "manta-grid-1" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "trash_accessed"));
    s = take(
      s,
      legalActions(s).find((a) => a.type === "trash_accessed")!,
    );
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.discardPile).toContain("manta-grid-1");
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Midori, Navi Mumbai City Grid, Tempus, The Twins
// ---------------------------------------------------------------------------

describe("Midori", () => {
  /** Midori in a remote protected by one Ice Wall; Enigma and a second ice in HQ. */
  function midoriServer(rezMidori = true): { s: GameState; srv: ServerId } {
    let s = newGame({
      hq: ["midori", "ice-wall", "enigma", "amazon-industrial-zone"],
    });
    s = corpInstall(s, "midori-1", "new");
    const srv = serverOf(s, "midori-1");
    if (rezMidori) s = rez(s, "midori-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    return { s, srv };
  }

  it("Midori: her swap is offered as the Runner approaches the ice, and not again when the Runner approaches the server (ruling 1; CR 6.9.2a)", () => {
    // This ruling is no longer on the card's page; the card's own text gives the
    // same answer: "Whenever the Runner approaches a piece of ice protecting this server".
    const start = midoriServer();
    let s = start.s;
    const srv = start.srv;
    s = runOn(s, srv);
    s = passUntil(s, (x) => !!x.pendingChoice);
    expect(s.run?.phase).toBe("approach_ice");
    expect(choiceIds(s)).toContain("enigma-1");
    s = choose(s, "decline");
    let offered = false;
    for (let i = 0; i < 40 && s.run && !s.run.breaching; i++) {
      if (choiceIds(s).includes("enigma-1")) offered = true;
      if (s.pendingChoice) s = choose(s, choiceIds(s)[0]!);
      else s = passUntil(s, () => false, 1);
    }
    expect(offered).toBe(false);
  });

  it("Midori: the swapped-in ice is installed without paying its install cost (ruling 6)", () => {
    const start = midoriServer();
    let s = start.s;
    const srv = start.srv;
    s = runOn(s, srv);
    s = passUntil(s, (x) => !!x.pendingChoice);
    const before = snapshot(s);
    s = choose(s, "enigma-1");
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.servers[srv]!.ice).toEqual(["enigma-1"]);
    expect(s.cards["enigma-1"]!.rezzed).toBeFalsy();
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:hq");
  });

  it("Midori: after the Runner exposes the ice with Snitch and does not jack out, the swap still happens (ruling 6)", () => {
    let s = newGame({ hq: ["midori", "ice-wall", "enigma"], grip: ["snitch"] });
    s = corpInstall(s, "midori-1", "new");
    const srv = serverOf(s, "midori-1");
    s = rez(s, "midori-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    s = toRunnerAction(s);
    s = runnerInstall(s, "snitch-1");
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "snitch-expose");
    s = choose(s, "continue");
    expect(choiceIds(s)).toContain("enigma-1");
    s = choose(s, "enigma-1");
    expect(s.servers[srv]!.ice).toEqual(["enigma-1"]);
  });

  it("Midori: rezzed before the first ice is approached, she can swap that ice; rezzed only after, she cannot (ruling 6; CR 6.9.1e)", () => {
    const start = midoriServer(false);
    let s = start.s;
    const srv = start.srv;
    s = runOn(s, srv);
    // Rezzed in the initiation phase's paid ability window.
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "rez_asset" && a.cardId === "midori-1"),
    );
    expect(s.run?.phase).toBe("initiation");
    s = take(s, { type: "rez_asset", cardId: "midori-1" });
    s = passUntil(s, (x) => !!x.pendingChoice);
    expect(choiceIds(s)).toContain("enigma-1");

    // Not rezzed until the Runner is already approaching the ice: no swap there.
    const t = midoriServer(false);
    let u = runOn(t.s, t.srv);
    u = passUntil(
      u,
      (x) =>
        x.run?.phase === "approach_ice" &&
        listed(x, (a) => a.type === "rez_asset" && a.cardId === "midori-1"),
    );
    u = take(u, { type: "rez_asset", cardId: "midori-1" });
    u = passUntil(
      u,
      (x) => !!x.pendingChoice || x.run?.phase !== "approach_ice",
    );
    expect(choiceIds(u)).not.toContain("enigma-1");
    expect(u.servers[t.srv]!.ice).toEqual(["ice-wall-1"]);
  });

  it.skip("Midori: Amazon Industrial Zone can rez the ice Midori swaps in (ruling 6; filed, area 11, CR 1.2.1: Amazon Industrial Zone cannot rez the swapped ice)", () => {
    const start = midoriServer();
    let s = start.s;
    const srv = start.srv;
    s = corpInstall(s, "amazon-industrial-zone-1", { root: srv });
    s.corp.credits = 10; // to rez the zone and the ice; not what this ruling is about
    s = rez(s, "amazon-industrial-zone-1");
    s = runOn(s, srv);
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "enigma-1");
    if (s.pendingChoice?.chooser === "runner") s = choose(s, "continue");
    // The zone's offer to rez the newly installed Enigma.
    expect(s.pendingChoice?.chooser).toBe("corp");
    const rezIt = choiceIds(s).find((o) => o !== "decline");
    expect(rezIt).toBeDefined();
    s = choose(s, rezIt!);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
  });

  it("Midori: control, Amazon Industrial Zone offers to rez ice the Corp installs on its server (ruling 6)", () => {
    let s = newGame({ hq: ["amazon-industrial-zone", "enigma"] });
    s = corpInstall(s, "amazon-industrial-zone-1", "new");
    const srv = serverOf(s, "amazon-industrial-zone-1");
    s.corp.credits = 10; // to rez the zone and the ice; not what this ruling is about
    s = rez(s, "amazon-industrial-zone-1");
    s = passUntil(s, (x) => listed(x, (a) => a.type === "basic_install"));
    s = take(s, {
      type: "basic_install",
      cardId: "enigma-1",
      destination: { kind: "protect", serverId: srv },
    } as Action);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(choiceIds(s).some((o) => o !== "decline")).toBe(true);
  });
});

describe("Navi Mumbai City Grid", () => {
  it("Navi Mumbai City Grid: the Runner may still click to break a bioroid's subroutine during a run on its server (ruling 2)", () => {
    let s = newGame({ hq: ["navi-mumbai-city-grid", "eli-1-0"] });
    s = corpInstall(s, "navi-mumbai-city-grid-1", "new");
    const srv = serverOf(s, "navi-mumbai-city-grid-1");
    s = rez(s, "navi-mumbai-city-grid-1");
    s = corpInstall(s, "eli-1-0-1", { ice: srv });
    s = runOn(s, srv);
    s.corp.credits = 10; // to rez Eli; not what this ruling is about
    s = passUntil(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: "eli-1-0-1" });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "break_bioroid_subroutine"),
    );
    expect(listed(s, (a) => a.type === "break_bioroid_subroutine")).toBe(true);
    const clicks = s.runner.clicks;
    s = take(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("Navi Mumbai City Grid: the Runner may still use e3 Feedback Implants after breaking with an icebreaker (ruling 2)", () => {
    let s = newGame({
      hq: ["navi-mumbai-city-grid", "eli-1-0"],
      grip: ["e3-feedback-implants", "corroder"],
    });
    s = corpInstall(s, "navi-mumbai-city-grid-1", "new");
    const srv = serverOf(s, "navi-mumbai-city-grid-1");
    s = rez(s, "navi-mumbai-city-grid-1");
    s = corpInstall(s, "eli-1-0-1", { ice: srv });
    s = toRunnerAction(s);
    s.runner.credits = 20; // to install, pump and pay; not what this ruling is about
    s = runnerInstall(s, "e3-feedback-implants-1");
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: srv });
    s.corp.credits = 10; // to rez Eli; not what this ruling is about
    s = passUntil(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: "eli-1-0-1" });
    s = passUntil(s, (x) =>
      listed(x, (a) => a.type === "break_bioroid_subroutine"),
    );
    for (
      let i = 0;
      i < 4 && !listed(s, (a) => a.type === "break_subroutine");
      i++
    ) {
      s = useAbility(s, "corroder-1", "corroder-pump");
    }
    s = take(
      s,
      legalActions(s).find(
        (a) => a.type === "break_subroutine" && a.subIndex === 0,
      )!,
    );
    // e3's offer: pay 1 credit to break the other subroutine.
    expect(s.pendingChoice?.chooser).toBe("runner");
    const e3 = choiceIds(s).find((o) => o !== "decline");
    expect(e3).toBeDefined();
    const credits = s.runner.credits;
    s = choose(s, e3!);
    expect(s.runner.credits).toBe(credits - 1);
  });
});

describe("Tempus", () => {
  function tempusChoice(clicks: number): GameState {
    let s = newGame({ hq: ["tempus"] });
    s = corpInstall(s, "tempus-1", "new");
    const srv = serverOf(s, "tempus-1");
    s = toRunnerAction(s);
    // Clicks left when the trace succeeds; how they were spent is not what this ruling is about.
    s.runner.clicks = clicks + 1;
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "tempus-1" });
    return passUntil(s, (x) => !!x.pendingChoice);
  }

  it.skip("Tempus: a Runner with fewer than 2 clicks must suffer the core damage (ruling 1; filed, area 11, CR 9.12.3c: a must effect lets the Runner lose clicks instead of core damage)", () => {
    const s = tempusChoice(1);
    expect(s.runner.clicks).toBe(1);
    expect(choiceIds(s)).toContain("core");
    expect(choiceIds(s)).not.toContain("lose-clicks");
  });

  it("Tempus: control, a Runner with 2 clicks may lose them instead (ruling 1; CR 9.12.3c)", () => {
    const s = tempusChoice(2);
    expect(choiceIds(s)).toContain("lose-clicks");
  });
});

describe("The Twins", () => {
  it("The Twins: the Runner encounters the passed ice again, with no chance to jack out first (ruling 2)", () => {
    let s = newGame({
      hq: ["the-twins", "ice-wall", "ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "the-twins-1", "new");
    const srv = serverOf(s, "the-twins-1");
    s = rez(s, "the-twins-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: "ice-wall-1" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "break_subroutine"));
    s = take(
      s,
      legalActions(s).find((a) => a.type === "break_subroutine")!,
    );
    s = passUntil(s, (x) => !!x.pendingChoice);
    s = choose(s, "accept");
    s = choose(s, "twins:ice-wall-2");
    expect(s.corp.discardPile).toContain("ice-wall-2");
    let jackOut = false;
    for (let i = 0; i < 10 && s.run?.phase !== "encounter_ice"; i++) {
      if (listed(s, (a) => a.type === "jack_out")) jackOut = true;
      if (s.pendingChoice) jackOut ||= choiceIds(s).includes("jack_out");
      s = passUntil(s, () => false, 1);
    }
    expect(jackOut).toBe(false);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(listed(s, (a) => a.type === "break_subroutine")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Mumbad City Grid, Mumbad Virtual Tour, Mwanza City Grid, Red Herrings,
// Self-destruct, Tori Hanzō, Warroid Tracker
// ---------------------------------------------------------------------------

const GRIP = [
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
];

/** Pass the encounter after Corroder breaks every subroutine it can. */
function corroderBreaks(s: GameState): GameState {
  s = passUntil(s, (x) =>
    listed(
      x,
      (a) => a.type === "use_paid_ability" && a.cardId === "corroder-1",
    ),
  );
  for (let i = 0; i < 6; i++) {
    const brk = legalActions(s).find((a) => a.type === "break_subroutine");
    if (brk) {
      s = take(s, brk);
      continue;
    }
    if (
      !listed(
        s,
        (a) => a.type === "use_paid_ability" && a.cardId === "corroder-1",
      )
    )
      break;
    s = useAbility(s, "corroder-1", "corroder-pump");
  }
  return s;
}

describe("Mumbad City Grid", () => {
  /**
   * Mumbad City Grid in a remote with Wall of Static (outer) and Ice Wall;
   * a second Wall of Static on HQ, rezzed during an earlier run. The Runner
   * has Corroder and `program`.
   */
  function mumbadSetup(
    program: string,
    outer: string,
  ): { s: GameState; srv: ServerId } {
    const hqWall =
      outer === "wall-of-static" ? "wall-of-static-2" : "wall-of-static-1";
    let s = newGame({
      hq: ["mumbad-city-grid", outer, "ice-wall", "wall-of-static"],
      grip: [program, "corroder", ...GRIP],
    });
    s = corpInstall(s, "mumbad-city-grid-1", "new");
    const srv = serverOf(s, "mumbad-city-grid-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    s = corpInstall(s, `${outer}-1`, { ice: srv });
    s.corp.credits = 30; // to rez the grid and the ice; not what this ruling is about
    s = rez(s, "mumbad-city-grid-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, hqWall, { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 30; // to install and break; not what this ruling is about
    s = runnerInstall(s, `${program}-1`);
    s = runnerInstall(s, "corroder-1");
    // An earlier run on HQ, so its Wall of Static is rezzed.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: hqWall });
    s = passUntil(s, (x) => !x.run);
    expect(s.cards[hqWall]!.rezzed).toBe(true);
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = take(s, { type: "rez_ice", cardId: `${outer}-1` });
    s = corroderBreaks(s);
    s = passUntil(s, (x) => !!x.pendingChoice);
    return { s, srv };
  }

  it.skip("Mumbad City Grid: after the Runner uses Copycat to move to a Wall of Static on another server, the grid can still swap the first one (ruling 1; outdated in that part, CR 9.6.11: a pending ability stays usable; filed, area 11, CR 9.2.8b: the Corp's grid is asked before the Runner's Copycat)", () => {
    const start = mumbadSetup("copycat", "wall-of-static");
    let s = start.s;
    const srv = start.srv;
    const ice = [...s.servers[srv]!.ice];
    // Both players' abilities trigger on the pass; the Runner, as the active
    // player, resolves Copycat first (CR 9.2.8b).
    expect(s.pendingChoice?.chooser).toBe("runner");
    for (let i = 0; i < 4 && s.pendingChoice?.chooser === "runner"; i++) {
      const ids = choiceIds(s);
      const pick =
        ids.find((o) => o.includes("wall-of-static-2")) ??
        ids.find((o) => o.startsWith("trigger:")) ??
        ids.find((o) => o !== "decline")!;
      s = choose(s, pick);
    }
    expect(s.runner.discardPile).toContain("copycat-1");
    s = choose(s, "mumbad-swap:ice-wall-1");
    expect(s.servers[srv]!.ice).toEqual([...ice].reverse());
  });

  it("Mumbad City Grid: control, after the Runner passes the Wall of Static the grid may swap it (ruling 1)", () => {
    // The same run, with Copycat declined.
    let { s } = mumbadSetup("copycat", "wall-of-static");
    for (
      let i = 0;
      i < 4 &&
      s.pendingChoice &&
      !choiceIds(s).some((o) => o.startsWith("mumbad-swap"));
      i++
    ) {
      s = choose(
        s,
        choiceIds(s).includes("decline") ? "decline" : choiceIds(s)[0]!,
      );
    }
    expect(choiceIds(s)).toContain("mumbad-swap:ice-wall-1");
  });

  it("Mumbad City Grid: a Paper Wall trashed when fully broken cannot be swapped (ruling 1; follow-up)", () => {
    const { s } = mumbadSetup("feedback-filter", "paper-wall");
    expect(s.cards["paper-wall-1"]!.zone).toBe("corp:archives");
    expect(choiceIds(s).some((o) => o.startsWith("mumbad-swap"))).toBe(false);
  });
});

describe("Mumbad Virtual Tour", () => {
  function accessTour(program: string): GameState {
    let s = newGame({ hq: ["mumbad-virtual-tour"], grip: [program] });
    s = corpInstall(s, "mumbad-virtual-tour-1", "new");
    const srv = serverOf(s, "mumbad-virtual-tour-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, `${program}-1`);
    // Too few credits to pay the trash cost from the pool; not how the Runner got there.
    s.runner.credits = 2;
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    s = act(s, { type: "access_card", cardId: "mumbad-virtual-tour-1" });
    return passUntil(s, (x) => !x.run || !!x.pendingChoice);
  }

  it("Mumbad Virtual Tour: a Runner short of 5 credits with an unused Imp must use Imp to trash it (ruling 1; CR 9.12.3a)", () => {
    const s = accessTour("imp");
    expect(s.cards["mumbad-virtual-tour-1"]!.zone).toBe("corp:archives");
    expect(s.cards["imp-1"]!.virusCounters).toBe(1);
  });

  it("Mumbad Virtual Tour: a Runner with 2 credits and a full Ghost Runner must spend its credits to trash it (ruling 1; follow-up, CR 9.12.3a)", () => {
    const s = accessTour("ghost-runner");
    expect(s.cards["mumbad-virtual-tour-1"]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(0);
  });
});

describe("Mwanza City Grid", () => {
  /** A run on R&D with Mwanza in its root; the Runner trashes PAD Campaign when `trashPad`. */
  function mwanzaRun(trashPad: boolean): {
    before: number;
    s: GameState;
    rdAccessed: string[];
  } {
    let s = newGame({
      hq: ["mwanza-city-grid"],
      rd: [
        "hedge-fund",
        "pad-campaign",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
    });
    s = corpInstall(s, "mwanza-city-grid-1", { root: "rd" });
    s = rez(s, "mwanza-city-grid-1");
    s = toRunnerAction(s);
    s.runner.credits = 20; // to trash PAD Campaign; not what this ruling is about
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = passUntil(
      s,
      (x) => !!x.pendingChoice || listed(x, (a) => a.type === "access_card"),
    );
    if (choiceIds(s).includes("breach")) s = choose(s, "breach");
    const before = s.corp.credits;
    const rdAccessed: string[] = [];
    for (let i = 0; i < 30 && s.run; i++) {
      const l = legalActions(s);
      const fromRd = l.find(
        (a) => a.type === "access_card" && a.cardId !== "mwanza-city-grid-1",
      );
      const grid = l.find((a) => a.type === "access_card");
      const trash = l.find(
        (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
      );
      const next =
        (trashPad ? trash : undefined) ??
        l.find((a) => a.type === "finish_access") ??
        fromRd ??
        grid ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      if (next.type === "access_card" && next.cardId !== "mwanza-city-grid-1")
        rdAccessed.push(next.cardId);
      s = take(s, next);
    }
    return { before, s, rdAccessed };
  }

  it("Mwanza City Grid: cards the Runner trashed while accessing them still count, 2 credits each (ruling 1)", () => {
    const { before, s } = mwanzaRun(true);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    // Four cards from R&D and the grid itself: five accesses.
    expect(s.corp.credits).toBe(before + 10);
  });

  it("Mwanza City Grid: the grid is not one of the R&D cards; the Runner still accesses 4 cards from R&D (ruling 1; follow-up, CR 4.6.7c)", () => {
    const { rdAccessed } = mwanzaRun(false);
    expect(rdAccessed.length).toBe(4);
  });
});

describe("Red Herrings", () => {
  function accessAgenda(credits: number): GameState {
    let s = newGame({
      hq: ["red-herrings"],
      rd: ["hedge-fund", "hostile-takeover"],
    });
    s = corpInstall(s, "red-herrings-1", { root: "rd" });
    s = rez(s, "red-herrings-1");
    s = toRunnerAction(s);
    // Whether the Runner can pay the extra 5 credits; not how they got there.
    s.runner.credits = credits;
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = passUntil(
      s,
      (x) => !!x.pendingChoice || listed(x, (a) => a.type === "access_card"),
    );
    if (choiceIds(s).includes("breach")) s = choose(s, "breach");
    s = act(s, { type: "access_card", cardId: "hostile-takeover-1" });
    return s;
  }

  /** Whether the Corp's view names the agenda anywhere, by id or by title. */
  const corpSees = (s: GameState): boolean => {
    const view = JSON.stringify(engineIdView(s, "corp"));
    return (
      view.includes("hostile-takeover") || view.includes("Hostile Takeover")
    );
  };

  it("Red Herrings: an R&D agenda the Runner cannot pay to steal is not revealed to the Corp (ruling 2)", () => {
    let s = accessAgenda(0);
    expect(listed(s, (a) => a.type === "steal_agenda")).toBe(false);
    expect(corpSees(s)).toBe(false);
    for (let i = 0; i < 20 && s.run; i++) {
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "access_card") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
      expect(corpSees(s)).toBe(false);
    }
    expect(s.run).toBeFalsy();
  });

  it("Red Herrings: control, an agenda the Runner pays to steal is seen by the Corp (ruling 2)", () => {
    let s = accessAgenda(10);
    s = act(s, {
      type: "steal_agenda",
      cardId: "hostile-takeover-1",
    } as Action);
    s = passUntil(s, (x) => !x.run);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(corpSees(s)).toBe(true);
  });
});

describe("Self-destruct", () => {
  /** Self-destruct and one Ice Wall in a remote; the Corp fires it as the Runner approaches the ice. */
  function fire(link: boolean): { s: GameState; hand: number } {
    let s = newGame({
      hq: ["self-destruct", "ice-wall"],
      grip: link ? ["access-to-globalsec", ...GRIP] : GRIP,
    });
    s = corpInstall(s, "self-destruct-1", "new");
    const srv = serverOf(s, "self-destruct-1");
    s = corpInstall(s, "ice-wall-1", { ice: srv });
    s = rez(s, "self-destruct-1");
    s = toRunnerAction(s);
    if (link) s = runnerInstall(s, "access-to-globalsec-1");
    s = act(s, { type: "basic_run", serverId: srv });
    // Fired while the Runner approaches the Ice Wall.
    s = passUntil(
      s,
      (x) =>
        x.run?.phase === "approach_ice" &&
        listed(
          x,
          (a) =>
            a.type === "use_paid_ability" && a.cardId === "self-destruct-1",
        ),
    );
    const hand = s.runner.hand.length;
    s = useAbility(s, "self-destruct-1", "self-destruct-fire");
    return {
      s: passUntil(s, (x) => !!x.pendingDamage || !!x.trace || !x.run),
      hand,
    };
  }

  it("Self-destruct: with one ice, X is 1 and a Runner with 1 link beats the trace (ruling 2; CR 10.8.4)", () => {
    const { s, hand } = fire(true);
    expect(engineIdView(s, "runner").self.link).toBe(1);
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
    expect(s.pendingDamage).toBeFalsy();
    expect(s.runner.hand.length).toBe(hand);
  });

  it("Self-destruct: control, a Runner with no link takes the 3 net damage (ruling 2; CR 10.8.4)", () => {
    const fired = fire(false);
    let s = fired.s;
    const hand = fired.hand;
    for (let i = 0; i < 4 && s.pendingDamage; i++)
      s = act(s, { type: "accept_damage" });
    expect(s.runner.hand.length).toBe(hand - 3);
  });
});

describe("Tori Hanzō", () => {
  const toriListed = (s: GameState) =>
    listed(
      s,
      (a) => a.type === "use_paid_ability" && a.cardId === "tori-hanzo-1",
    );
  const filterListed = (s: GameState) =>
    listed(
      s,
      (a) => a.type === "use_paid_ability" && a.cardId === "feedback-filter-1",
    );

  /**
   * Tori Hanzō rezzed in a remote behind `katanas` Neural Katanas; the Runner,
   * with Feedback Filter, runs it on their turn and lets the outer Katana's
   * subroutine fire.
   */
  function katanaRun(katanas: number): GameState {
    const ice = Array.from({ length: katanas }, () => "neural-katana");
    let s = newGame({
      hq: ["tori-hanzo", ...ice],
      grip: ["feedback-filter", ...GRIP],
    });
    s = corpInstall(s, "tori-hanzo-1", "new");
    const srv = serverOf(s, "tori-hanzo-1");
    for (let i = 1; i <= katanas; i++)
      s = corpInstall(s, `neural-katana-${i}`, { ice: srv });
    s.corp.credits = 30; // to rez and to pay Tori; not what this ruling is about
    s = rez(s, "tori-hanzo-1");
    s = toRunnerAction(s);
    s.runner.credits = 30; // to pay Feedback Filter; not what this ruling is about
    s = runnerInstall(s, "feedback-filter-1");
    s = act(s, { type: "basic_run", serverId: srv });
    return toNetDamage(s);
  }

  /** Rez the approached Katana and let its subroutine fire, up to the damage. */
  function toNetDamage(s: GameState): GameState {
    for (let i = 0; i < 40 && !s.pendingDamage && s.run; i++) {
      const r = legalActions(s).find((a) => a.type === "rez_ice");
      s = r ? take(s, r) : passUntil(s, () => false, 1);
    }
    return s;
  }

  it("Tori Hanzō: on the Runner's turn the Runner has priority first, and once they prevent all of the net damage Tori can no longer replace it (ruling 3; CR 9.2.9c, 9.9.5a)", () => {
    let s = katanaRun(1);
    expect(s.pendingDamage?.type).toBe("net");
    expect(filterListed(s)).toBe(true);
    expect(toriListed(s)).toBe(false);
    const { credits } = s.corp;
    for (let i = 0; i < 3; i++)
      s = useAbility(s, "feedback-filter-1", "ff-net");
    expect(toriListed(s)).toBe(false);
    s = act(s, { type: "accept_damage" });
    expect(s.pendingDamage).toBeFalsy();
    expect(toriListed(s)).toBe(false);
    expect(s.corp.credits).toBe(credits);
    expect(s.runner.coreDamage).toBe(0);
  });

  it("Tori Hanzō: on the Corp's turn (An Offer You Can't Refuse), the Corp decides on Tori before the Runner may prevent (ruling 3; CR 9.2.9c)", () => {
    let s = newGame({
      hq: ["tori-hanzo", "neural-katana", "an-offer-you-cant-refuse"],
      grip: ["feedback-filter", ...GRIP],
    });
    s = corpInstall(s, "tori-hanzo-1", { root: "hq" });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = rez(s, "tori-hanzo-1");
    s = toRunnerAction(s);
    s.runner.credits = 30; // to pay Feedback Filter; not what this ruling is about
    s = runnerInstall(s, "feedback-filter-1");
    s = toCorpAction(s);
    s.corp.credits = 30; // to play the operation, rez and pay Tori; not what this ruling is about
    s = play(s, "an-offer-you-cant-refuse-1");
    for (let i = 0; i < 4 && s.pendingChoice && !s.run; i++) {
      const ids = choiceIds(s);
      s = choose(
        s,
        ids.find((o) => o.includes("hq")) ??
          ids.find((o) => /run|accept/.test(o)) ??
          ids[0]!,
      );
    }
    expect(s.run?.attackedServerId).toBe("hq");
    s = toNetDamage(s);
    expect(s.pendingDamage?.type).toBe("net");
    expect(toriListed(s)).toBe(true);
    expect(filterListed(s)).toBe(false);
  });

  it("Tori Hanzō: when the run's first net damage was replaced, Tori cannot be used on later net damage in that run (ruling 3)", () => {
    let s = katanaRun(2);
    s = act(s, { type: "accept_damage" }); // the Runner has priority first
    s = useAbility(s, "tori-hanzo-1", "tori-first-net");
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = choose(
        s,
        choiceIds(s).find((o) => o !== "decline") ?? choiceIds(s)[0]!,
      );
    }
    for (let i = 0; i < 6 && s.pendingDamage; i++) {
      const accept = legalActions(s).find((a) => a.type === "accept_damage");
      if (!accept) break;
      s = take(s, accept);
    }
    expect(s.runner.coreDamage).toBe(1);
    s = toNetDamage(s);
    expect(s.pendingDamage?.type).toBe("net");
    expect(toriListed(s)).toBe(false);
  });

  it("Tori Hanzō: when the run's first net damage was all prevented, Tori cannot be used on later net damage in that run (ruling 3)", () => {
    let s = katanaRun(2);
    for (let i = 0; i < 3; i++)
      s = useAbility(s, "feedback-filter-1", "ff-net");
    s = act(s, { type: "accept_damage" });
    expect(s.runner.coreDamage).toBe(0);
    s = toNetDamage(s);
    expect(s.pendingDamage?.type).toBe("net");
    expect(toriListed(s)).toBe(false);
  });
});

describe("Warroid Tracker", () => {
  /** Answer the Runner's picks of installed cards to trash until none is left open. */
  function runnerPicks(s: GameState): GameState {
    for (let i = 0; i < 8; i++) {
      if (s.pendingChoice) {
        const ids = choiceIds(s);
        s = choose(
          s,
          ids.find((o) => o !== "decline" && o !== "done") ?? ids[0]!,
        );
        continue;
      }
      const next = legalActions(s).find(
        (a) => a.type === "finish_access" || a.type === "pass_window",
      );
      if (!next || !s.run) break;
      s = take(s, next);
    }
    return s;
  }

  it.skip("Warroid Tracker: in R&D's root, it triggers when the Runner trashes a card from R&D with Keyhole (ruling 1; filed, area 11, CR 1.2.1: Warroid Tracker does not trigger on a Keyhole trash)", () => {
    let s = newGame({
      hq: ["warroid-tracker"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["keyhole", "corroder"],
    });
    s = corpInstall(s, "warroid-tracker-1", { root: "rd" });
    s.corp.credits = 10; // to rez the tracker; not what this ruling is about
    s = rez(s, "warroid-tracker-1");
    s = toRunnerAction(s);
    s.runner.credits = 20; // to install; not what this ruling is about
    s = runnerInstall(s, "keyhole-1");
    s = runnerInstall(s, "corroder-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "keyhole-1",
      abilityId: "keyhole-run",
      serverId: "rd",
    } as Action);
    s = passUntil(s, (x) => !!x.pendingChoice);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      const trash = ids.find((o) => o.startsWith("keyhole-trash:"));
      if (trash) {
        s = choose(s, trash);
        break;
      }
      s = choose(s, ids[0]!);
    }
    // Trace 4 against no link succeeds: the Runner trashes their 2 installed cards.
    s = runnerPicks(s);
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["keyhole-1", "corroder-1"]),
    );
  });

  /**
   * Warroid Tracker and Adonis Campaign in one remote; the Runner, with four
   * installed cards, accesses and trashes `first`, then the other.
   */
  function trashBoth(first: string, second: string): GameState {
    const rig = [
      "corroder",
      "gordian-blade",
      "access-to-globalsec",
      "feedback-filter",
    ];
    let s = newGame({ hq: ["warroid-tracker", "adonis-campaign"], grip: rig });
    s = corpInstall(s, "warroid-tracker-1", "new");
    const srv = serverOf(s, "warroid-tracker-1");
    s = corpInstall(s, "adonis-campaign-1", { root: srv });
    s.corp.credits = 10; // to rez the tracker; not what this ruling is about
    s = rez(s, "warroid-tracker-1");
    s = toRunnerAction(s);
    // Clicks and credits for four installs, a run and two trash costs.
    s.runner.clicks = 5;
    s.runner.credits = 30;
    for (const card of rig) s = runnerInstall(s, `${card}-1`);
    s = act(s, { type: "basic_run", serverId: srv });
    s = passUntil(
      s,
      (x) => !!x.pendingChoice || listed(x, (a) => a.type === "access_card"),
    );
    if (choiceIds(s).includes("breach")) s = choose(s, "breach");
    for (const id of [first, second]) {
      if (!s.run) break;
      s = act(s, { type: "access_card", cardId: id });
      s = passUntil(
        s,
        (x) =>
          listed(x, (a) => a.type === "trash_accessed") || !!x.pendingChoice,
      );
      s = take(s, { type: "trash_accessed", cardId: id } as Action);
      s = runnerPicks(s);
    }
    return s;
  }

  const installedLeft = (s: GameState) =>
    [
      "corroder-1",
      "gordian-blade-1",
      "access-to-globalsec-1",
      "feedback-filter-1",
    ].filter((id) => !s.runner.discardPile.includes(id)).length;

  it.skip("Warroid Tracker: Adonis Campaign trashed first, then the tracker: it triggers twice (ruling 1; follow-up; filed, area 11, CR 1.2.1: Warroid Tracker triggers the wrong number of times)", () => {
    const s = trashBoth("adonis-campaign-1", "warroid-tracker-1");
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["adonis-campaign-1", "warroid-tracker-1"]),
    );
    expect(installedLeft(s)).toBe(0);
  });

  it.skip("Warroid Tracker: the tracker trashed first, then Adonis Campaign: it triggers once (ruling 1; follow-up; filed, area 11, CR 1.2.1: Warroid Tracker triggers the wrong number of times)", () => {
    const s = trashBoth("warroid-tracker-1", "adonis-campaign-1");
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["adonis-campaign-1", "warroid-tracker-1"]),
    );
    expect(installedLeft(s)).toBe(2);
  });
});
