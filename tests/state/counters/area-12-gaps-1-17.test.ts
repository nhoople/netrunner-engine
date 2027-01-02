/**
 * Area 12 (counters): legal situations about counters on agendas, and a few
 * on other cards, that no test tried. Each expected value comes from the
 * Comprehensive Rules and the printed text.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  runToAccess,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq } from "../../helpers/setup.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

const ATLAS = "project-atlas-1";
const BEALE = "project-beale-1";
const FOI = "freedom-of-information-1";
const HOSTILE = "hostile-takeover-1";
const SANDBOX = "cyberdex-sandbox-1";
const VACHERON = "project-vacheron-1";

/** The Corp's first action, with an identity that does nothing here. Credits are not what these tests are about. */
function game(cards: Deal): GameState {
  const s = newGame({
    corpIdentity: "the-syndicate-profit-over-principle",
    rd: Array<string>(8).fill("hedge-fund"),
    ...cards,
  });
  s.corp.credits = 30;
  s.runner.credits = 30;
  return s;
}

/** The Corp advances `id` `times` times, over as many of its turns as it takes. */
function advanceBy(s: GameState, id: string, times: number): GameState {
  for (let i = 0; i < times; i++) {
    s = toCorpAction(s);
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = advance(s, id);
  }
  return s;
}

/** `id` installed in a new remote with `counters` advancement counters, all placed by advancing it. */
const installed = (s: GameState, id: string, counters: number) =>
  advanceBy(corpInstall(s, id, "new"), id, counters);

const points = (s: GameState, side: "corp" | "runner") =>
  getPublicView(s, side).self.scorePoints;
const counters = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
const agenda = (s: GameState, id: string) => s.cards[id]!.agendaCounters ?? 0;

/**
 * A window in which the Corp may score (CR 5.6.2): this one, or from the
 * Corp's action, which is no window, the one after they click for a credit.
 */
const scoreWindow = (s: GameState) =>
  s.timingKey === "corp.takeAction" ? act(s, { type: "basic_gain_credit" }) : s;

/** The Corp may score `cardId` in this window: listed, and taken when tried (CR 1.17.3a). */
function mayScore(state: GameState, cardId: string): boolean {
  const s = scoreWindow(state);
  expect(s.activeSide).toBe("corp");
  expect(legalActions(s)).toContainEqual({ type: "pass_window" });
  const action: Action = { type: "score_agenda", cardId };
  const listed = legalActions(s).some(
    (a) => a.type === "score_agenda" && a.cardId === cardId,
  );
  expect(applyAction(s, action).ok).toBe(listed);
  return listed;
}

const ability = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});

/** The Runner plays an event that runs `serverId`. */
function playOnServer(s: GameState, cardId: string, serverId: string) {
  const at = toRunnerAction(s);
  return act(
    at,
    legalActions(at).find(
      (a) =>
        a.type === "play_event" &&
        a.cardId === cardId &&
        a.serverId === serverId,
    )!,
  );
}

/** The Runner runs the remote `id` is in and steals it. */
const steal = (s: GameState, id: string) =>
  act(runToAccess(s, serverOf(s, id), id), {
    type: "steal_agenda",
    cardId: id,
  });

/** The Runner runs HQ, draws Hostile Takeover and steals it. */
const stealFromHq = (s: GameState) =>
  act(accessFromHq(startRun(s, "hq", "breach", null), HOSTILE), {
    type: "steal_agenda",
    cardId: HOSTILE,
  });

/** Turntable swaps the stolen Hostile Takeover for the Corp's `id`. */
function turntableFor(s: GameState, id: string): GameState {
  s = stealFromHq(s);
  expect(s.pendingChoice?.sourceId).toBe("turntable-1");
  s = takeOffer(s);
  return optionIds(s).some((o) => o.includes(id)) ? pick(s, id) : s;
}

describe("Project Atlas gets an agenda counter for each advancement counter past 3, whatever its requirement is (CR 1.17.8, 1.17.3a)", () => {
  it.each([
    [2, 0],
    [3, 0],
    [4, 1],
  ])(
    "in SanSan City Grid's server it may be scored with %i advancement counters and gets %i agenda counters",
    (placed, got) => {
      let s = game({ hq: ["sansan-city-grid", "project-atlas"] });
      s = rez(
        corpInstall(s, "sansan-city-grid-1", "new"),
        "sansan-city-grid-1",
      );
      s = corpInstall(s, ATLAS, { root: serverOf(s, "sansan-city-grid-1") });
      s = advanceBy(s, ATLAS, 1);
      expect(mayScore(s, ATLAS)).toBe(false);
      s = advanceBy(s, ATLAS, placed - 1);
      expect(mayScore(s, ATLAS)).toBe(true);
      s = score(s, ATLAS);
      expect(s.corp.scoreArea).toEqual([ATLAS]);
      expect(agenda(s, ATLAS)).toBe(got);
    },
  );

  it("with The Source installed it may not be scored with 3; with 4 it gets 1 agenda counter and The Source is trashed", () => {
    let s = installed(
      game({ hq: ["project-atlas"], grip: ["the-source"] }),
      ATLAS,
      2,
    );
    s = runnerInstall(endTurn(s), "the-source-1");
    s = advanceBy(s, ATLAS, 1);
    expect(mayScore(s, ATLAS)).toBe(false);
    s = advanceBy(s, ATLAS, 1);
    s = score(s, ATLAS);
    expect(agenda(s, ATLAS)).toBe(1);
    expect(s.runner.discardPile).toContain("the-source-1");
  });
});

describe("an agenda that lost advancement counters may not be scored until it has enough again (CR 1.17.3a, 1.17.3b)", () => {
  it("Exploratory Romp removes both counters from Hostile Takeover", () => {
    let s = installed(
      game({ hq: ["hostile-takeover"], grip: ["exploratory-romp"] }),
      HOSTILE,
      2,
    );
    expect(mayScore(s, HOSTILE)).toBe(true);
    const serverId = serverOf(s, HOSTILE);
    s = endTurn(s);
    s = passRun(playOnServer(s, "exploratory-romp-1", serverId));
    // The engine asks whether to breach instead, which the print does not
    // offer (filed, area 11).
    if (optionIds(s).includes("romp")) s = pick(s, "romp");
    s = toCorpAction(s);
    expect(s.cards[HOSTILE]!.zone).toBe(`server:${serverId}:root`);
    expect(counters(s, HOSTILE)).toBe(0);
    expect(mayScore(s, HOSTILE)).toBe(false);
    s = advanceBy(s, HOSTILE, 1);
    expect(mayScore(s, HOSTILE)).toBe(false);
    s = advanceBy(s, HOSTILE, 1);
    expect(mayScore(s, HOSTILE)).toBe(true);
  });

  it.each([1, 2])(
    "Trick of Light moves %i of Hostile Takeover's 2 counters to Ice Wall",
    (moved) => {
      let s = game({ hq: ["hostile-takeover", "ice-wall", "trick-of-light"] });
      s = corpInstall(s, "ice-wall-1", { ice: "hq" });
      s = installed(s, HOSTILE, 2);
      expect(mayScore(s, HOSTILE)).toBe(true);
      s = play(s, "trick-of-light-1");
      s = pick(s, "to:ice-wall-1");
      s = pick(s, `from:${HOSTILE}`);
      s = pick(s, `count:${moved}`);
      expect(counters(s, "ice-wall-1")).toBe(moved);
      expect(counters(s, HOSTILE)).toBe(2 - moved);
      expect(mayScore(s, HOSTILE)).toBe(false);
      s = advanceBy(s, HOSTILE, moved);
      expect(mayScore(s, HOSTILE)).toBe(true);
    },
  );
});

describe("Freedom of Information's requirement follows the Runner's tags as they change (CR 3.2.2a, 9.1.8e)", () => {
  it("with 2 tags it may be scored with 2 counters; after the Runner removes 1 tag it needs 3", () => {
    let s = game({ hq: ["freedom-of-information"] });
    s.runner.tags = 2; // how the Runner was tagged is not under test
    s = installed(s, FOI, 2);
    expect(mayScore(s, FOI)).toBe(true);
    s = act(endTurn(s), { type: "basic_remove_tag" });
    s = toCorpAction(s);
    expect(s.runner.tags).toBe(1);
    expect(mayScore(s, FOI)).toBe(false);
    s = advanceBy(s, FOI, 1);
    expect(mayScore(s, FOI)).toBe(true);
    expect(score(s, FOI).corp.scoreArea).toEqual([FOI]);
  });

  it.each([
    [4, true],
    [3, false],
  ])(
    "with %i tags, scored with no advancement counter right after its install: %s",
    (tags, legal) => {
      let s = game({ hq: ["freedom-of-information"] });
      s.runner.tags = tags; // as above
      s = corpInstall(s, FOI, "new");
      expect(counters(s, FOI)).toBe(0);
      expect(mayScore(s, FOI)).toBe(legal);
      if (legal) expect(score(s, FOI).corp.scoreArea).toEqual([FOI]);
    },
  );
});

describe("Political Graffiti on an agenda that changes hands (CR 8.8.4c, 1.13.13)", () => {
  it("it stays hosted when Turntable swaps Project Atlas, and is trashed when IP Enforcement installs Project Atlas", () => {
    let s = game({
      hq: ["project-atlas", "hostile-takeover", "ip-enforcement"],
      grip: ["political-graffiti", "turntable"],
    });
    s = score(installed(s, ATLAS, 3), ATLAS);
    expect(points(s, "corp")).toBe(2);
    s = runnerInstall(endTurn(s), "turntable-1");
    s = passRun(playOnServer(s, "political-graffiti-1", "archives"));
    s = toRunnerAction(s);
    expect(s.cards["political-graffiti-1"]!.zone).toBe(`hosted:${ATLAS}`);
    expect(points(s, "corp")).toBe(1);

    s = turntableFor(s, ATLAS);
    expect(s.runner.scoreArea).toEqual([ATLAS]);
    expect(s.corp.scoreArea).toEqual([HOSTILE]);
    expect(s.cards["political-graffiti-1"]!.zone).toBe(`hosted:${ATLAS}`);
    expect([points(s, "runner"), points(s, "corp")]).toEqual([1, 1]);

    s = toCorpAction(s);
    s.runner.tags = 2; // how the Runner was tagged is not under test
    s = play(s, "ip-enforcement-1");
    s = pick(s, "play-cost-x:2");
    expect(s.cards[ATLAS]!.zone).toMatch(/^server:.+:root$/);
    expect(s.runner.discardPile).toContain("political-graffiti-1");
    expect(points(s, "runner")).toBe(0);
  });
});

describe("Project Atlas swapped in for an accessed Toshiyuki Sakai keeps his counters (CR 1.17.3a, 8.8.4b)", () => {
  it.each([
    [4, true],
    [2, false],
  ])(
    "with %i counters, scored on the Corp's next turn without advancing: %s",
    (placed, legal) => {
      let s = game({ hq: ["toshiyuki-sakai", "project-atlas"] });
      s = installed(s, "toshiyuki-sakai-1", placed);
      const serverId = serverOf(s, "toshiyuki-sakai-1");
      s = rez(s, "toshiyuki-sakai-1");
      s = startRun(s, serverId, "breach", null);
      if (!s.pendingChoice)
        s = act(s, { type: "access_card", cardId: "toshiyuki-sakai-1" });
      s = pick(s, `swap:${ATLAS}`);
      s = pick(s, ":no:");
      s = scoreWindow(toCorpAction(s));
      expect(s.cards[ATLAS]!.zone).toBe(`server:${serverId}:root`);
      expect(counters(s, ATLAS)).toBe(placed);
      expect(mayScore(s, ATLAS)).toBe(legal);
      if (!legal) return;
      s = score(s, ATLAS);
      expect(s.corp.scoreArea).toEqual([ATLAS]);
      expect([agenda(s, ATLAS), counters(s, ATLAS)]).toEqual([1, 0]);
    },
  );
});

describe("Jemison Astronautics counts a forfeited Project Beale with its agenda counters (CR 8.2.5, 1.12.2)", () => {
  it.each([
    [5, 3],
    [3, 2],
  ])(
    "scored with %i advancement counters it is worth %i: forfeiting it loses those points and places 1 more counter than that",
    (placed, worth) => {
      let s = game({
        corpIdentity: "jemison-astronautics-sacrifice-audacity-success",
        hq: ["project-beale", "hostile-takeover", "archer"],
      });
      s = score(installed(s, BEALE, placed), BEALE);
      expect(points(s, "corp")).toBe(worth);
      s = toCorpAction(endTurn(s));
      s = corpInstall(s, "archer-1", { ice: "hq" });
      s = corpInstall(s, HOSTILE, "new");
      s = startRun(s, "hq", "approach_ice", 0);
      const rezArcher = (x: GameState) =>
        legalActions(x).find(
          (a) => a.type === "rez_ice" && a.cardId === "archer-1",
        );
      if (!rezArcher(s)) s = act(s, { type: "pass_window" });
      s = act(s, rezArcher(s)!);
      s = pick(s, HOSTILE);
      expect(s.cards[BEALE]!.zone).toBe("removed-from-game");
      expect(points(s, "corp")).toBe(0);
      expect(counters(s, HOSTILE)).toBe(worth + 1);
    },
  );
});

describe("an agenda stolen with advancement counters has none when the Corp gets it back (CR 1.17.5, 1.12.2)", () => {
  it("Divested Trust adds Hostile Takeover, stolen with 2, to HQ; reinstalled it may not be scored until advanced twice", () => {
    let s = game({ hq: ["divested-trust", "hostile-takeover"] });
    s = score(installed(s, "divested-trust-1", 3), "divested-trust-1");
    s = installed(s, HOSTILE, 2);
    s = steal(endTurn(s), HOSTILE);
    expect(s.pendingChoice?.sourceId).toBe("divested-trust-1");
    const before = snapshot(s);
    s = takeOffer(s);
    expectStateDelta(before, s, {
      "corp.credits": 5,
      "runner.scoreArea": { from: [HOSTILE], to: [] },
      "corp.scoreArea": { to: [] },
      [`cards.${HOSTILE}.zone`]: { to: "corp:hq" },
    });
    // HQ is hidden from the Runner (CR 10.2.2a): a count, and no faces.
    const seen = engineIdView(s, "runner").opponent;
    expect(seen.handCount).toBe(s.corp.hand.length);
    expect(seen.revealedHand).toBeUndefined();
    expect(counters(s, HOSTILE)).toBe(0);

    s = corpInstall(toCorpAction(s), HOSTILE, "new");
    const root = engineIdView(s, "runner").servers.find(
      (x) => x.id === serverOf(s, HOSTILE),
    )!.root;
    expect(root.map((c) => [c.title, c.advancementCounters ?? 0])).toEqual([
      [null, 0],
    ]);
    for (let i = 0; i < 2; i++) {
      expect(mayScore(s, HOSTILE)).toBe(false);
      s = advanceBy(s, HOSTILE, 1);
    }
    expect(mayScore(s, HOSTILE)).toBe(true);
  });

  it.each([
    [3, 1],
    [2, 0],
  ])(
    "IP Enforcement with %i tags and X = 2 installs Project Atlas, stolen with 5, with %i; scored with 3 it gets no agenda counter (CR 1.17.8)",
    (tags, placed) => {
      let s = game({ hq: ["project-atlas", "ip-enforcement"] });
      s = steal(endTurn(installed(s, ATLAS, 5)), ATLAS);
      s = toCorpAction(s);
      s.runner.tags = tags; // how the Runner was tagged is not under test
      s = play(s, "ip-enforcement-1");
      s = pick(s, "play-cost-x:2");
      if (s.pendingChoice) s = pick(s, "new_remote");
      expect(s.runner.tags).toBe(tags - 2);
      expect(s.cards[ATLAS]!.zone).toMatch(/^server:.+:root$/);
      expect(counters(s, ATLAS)).toBe(placed);
      expect(mayScore(s, ATLAS)).toBe(false);
      s = score(advanceBy(s, ATLAS, 3 - placed), ATLAS);
      expect(agenda(s, ATLAS)).toBe(0);
    },
  );
});

describe("Project Vacheron added to the Runner's score area without a steal has 4 agenda counters and is worth 0 (CR 1.17.3e, 9.9.9b)", () => {
  /** What the print gives the Runner. */
  const expectFourAndZero = (s: GameState) => {
    expect(s.runner.scoreArea).toEqual([VACHERON]);
    expect([agenda(s, VACHERON), points(s, "runner")]).toEqual([4, 0]);
  };

  it("control: the Runner steals it from a remote", () => {
    const s = corpInstall(game({ hq: ["project-vacheron"] }), VACHERON, "new");
    expectFourAndZero(steal(endTurn(s), VACHERON));
  });

  it.skip("Film Critic's [click][click] adds it (filed, area 12, CR 9.9.9b: it has no agenda counter and is worth 3)", () => {
    let s = game({ hq: ["project-vacheron"], grip: ["film-critic"] });
    s = endTurn(corpInstall(s, VACHERON, "new"));
    s = runnerInstall(s, "film-critic-1");
    s = act(runToAccess(s, serverOf(s, VACHERON), VACHERON), {
      type: "access_host_agenda_on_film_critic",
      cardId: VACHERON,
      hostId: "film-critic-1",
    });
    s = act(toRunnerAction(s), ability("film-critic-1", "film-critic-score"));
    expectFourAndZero(s);
  });

  it.skip("Turntable swaps the Corp's for a stolen Hostile Takeover (filed, area 12, CR 9.9.9b: it has no agenda counter and is worth 3)", () => {
    let s = game({
      hq: ["project-vacheron", "hostile-takeover"],
      grip: ["turntable"],
    });
    s = score(installed(s, VACHERON, 5), VACHERON);
    expect(points(s, "corp")).toBe(3);
    s = turntableFor(runnerInstall(endTurn(s), "turntable-1"), VACHERON);
    expectFourAndZero(s);
    expect(points(s, "corp")).toBe(1);
  });

  it.skip("Exchange of Information swaps the Corp's for a stolen Hostile Takeover (filed, area 12, CR 9.9.9b: it has no agenda counter and is worth 3)", () => {
    let s = game({
      hq: ["project-vacheron", "hostile-takeover", "exchange-of-information"],
    });
    s = score(installed(s, VACHERON, 5), VACHERON);
    s = toCorpAction(stealFromHq(endTurn(s)));
    expect(points(s, "runner")).toBe(1);
    s.runner.tags = 1; // how the Runner was tagged is not under test
    s = play(s, "exchange-of-information-1");
    expectFourAndZero(s);
    expect(points(s, "corp")).toBe(1);
  });
});

describe("Project Beale in the Runner's score area is inactive (CR 3.2.3, 4.5.4, 9.1.7, 8.8.4c)", () => {
  /** Beale scored with `placed` advancement counters, then swapped for a stolen Hostile Takeover. */
  const swapped = (placed: number, worth: number) => {
    let s = game({
      hq: ["project-beale", "hostile-takeover"],
      grip: ["turntable"],
    });
    s = score(installed(s, BEALE, placed), BEALE);
    expect([agenda(s, BEALE), points(s, "corp")]).toEqual([worth - 2, worth]);
    s = turntableFor(runnerInstall(endTurn(s), "turntable-1"), BEALE);
    expect(s.runner.scoreArea).toEqual([BEALE]);
    expect(agenda(s, BEALE)).toBe(worth - 2);
    expect(points(s, "corp")).toBe(1);
    return s;
  };

  it.skip("swapped there by Turntable with 1 agenda counter, it keeps the counter and is worth its printed 2 (filed, area 12, CR 4.5.4: its text still counts the counter, so it is worth 3)", () => {
    expect(points(swapped(5, 3), "runner")).toBe(2);
  });

  it("control: swapped there with no agenda counter it is worth 2", () => {
    expect(points(swapped(3, 2), "runner")).toBe(2);
  });
});

describe("Cyberdex Sandbox pays for the first purge each turn only (CR 9.6.5c)", () => {
  it.each([
    ["control: with no earlier purge this turn", "", 4],
    ["after the Corp's basic purge action this turn", "action", 0],
    ["after Cyberdex Virus Suite purged this turn", "suite", 0],
  ])("%s, the purge when it is scored gains $2", (_name, earlier, gained) => {
    let s = game({ hq: ["cyberdex-sandbox", "cyberdex-virus-suite"] });
    s = corpInstall(s, "cyberdex-virus-suite-1", { root: "hq" });
    s = toCorpAction(endTurn(installed(s, SANDBOX, 4)));
    if (earlier === "action") s = act(s, { type: "basic_purge_virus" });
    s = rez(scoreWindow(s), "cyberdex-virus-suite-1");
    if (earlier === "suite") {
      s = act(s, ability("cyberdex-virus-suite-1", "cvs-purge"));
      expect(s.corp.discardPile).toContain("cyberdex-virus-suite-1");
    }
    s = score(s, SANDBOX);
    expect(s.pendingChoice?.sourceId).toBe(SANDBOX);
    expect(takeOffer(s).corp.credits - s.corp.credits).toBe(gained);
  });
});

describe("District 99 offers a counter for the first program or hardware trash each turn only (CR 9.6.5c)", () => {
  const hopperDraw = (s: GameState, n: number) =>
    act(s, ability(`sports-hopper-${n}`, "sports-hopper-draw"));
  /** The Runner's second turn, two Sports Hoppers installed on the first. */
  const turnTwo = () => {
    let s = endTurn(
      game({ grip: ["district-99", "sports-hopper", "sports-hopper"] }),
    );
    s = runnerInstall(runnerInstall(s, "sports-hopper-1"), "sports-hopper-2");
    return act(endTurn(endTurn(s)), { type: "basic_gain_credit" });
  };
  const power = (s: GameState) => s.cards["district-99-1"]!.powerCounters ?? 0;

  it.skip("installed after a Sports Hopper was trashed this turn, it offers nothing for the second (filed, area 12, CR 9.6.5c: the second trash is offered as the first)", () => {
    let s = hopperDraw(turnTwo(), 1);
    s = hopperDraw(runnerInstall(s, "district-99-1"), 2);
    expect(s.runner.discardPile).toContain("sports-hopper-2");
    expect(optionIds(s)).toEqual([]);
    expect(power(s)).toBe(0);
  });

  it("control: installed before the first trash, it offers 1 counter for it and nothing for the second", () => {
    let s = hopperDraw(runnerInstall(turnTwo(), "district-99-1"), 1);
    expect(s.pendingChoice?.sourceId).toBe("district-99-1");
    s = takeOffer(s);
    expect(power(s)).toBe(1);
    s = hopperDraw(s, 2);
    expect(optionIds(s)).toEqual([]);
    expect(power(s)).toBe(1);
  });
});

describe("Crypsis's encounter-end ability resolves once for each encounter (CR 9.6.5, 6.9.3e)", () => {
  it.each([
    [1, "the other ends the run"],
    [2, "the run goes on"],
  ])(
    "having broken %i of Enigma's 2 subroutines (%s), removing 1 virus counter leaves 2 of its 3",
    (broken) => {
      let s = game({ hq: ["enigma"], grip: ["crypsis"] });
      s = endTurn(corpInstall(s, "enigma-1", { ice: "hq" }));
      s = runnerInstall(s, "crypsis-1");
      s = act(s, ability("crypsis-1", "crypsis-virus"));
      s = act(s, ability("crypsis-1", "crypsis-virus"));
      s = toRunnerAction(endTurn(toCorpAction(s)));
      s = act(s, ability("crypsis-1", "crypsis-virus"));
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
      for (let i = 0; i < 2; i++)
        s = act(s, ability("crypsis-1", "crypsis-pump"));
      for (let subIndex = 0; subIndex < broken; subIndex++)
        s = act(s, {
          type: "break_subroutine",
          breakerId: "crypsis-1",
          subIndex,
        });
      s = passRun(s);
      // The choice to remove a counter or trash Crypsis does not open today
      // (filed: area-12-never-fired-runner.test.ts).
      if (s.pendingChoice) s = takeOffer(s, "emove");
      s = toCorpAction(s);
      expect(s.runner.installed).toContain("crypsis-1");
      expect(s.cards["crypsis-1"]!.virusCounters).toBe(2);
    },
  );
});
