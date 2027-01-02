/**
 * Corp counter abilities the seeded games never fire (CR audit, area 12):
 * each is fired once here by legal actions, and its printed effect checked.
 * Expected values come from the printed text and the CR.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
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
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { CorpInstallTo } from "../../helpers/game.js";
import { walk, walkToListed } from "../../helpers/walk.js";
import {
  must,
  optionIds,
  paidAbility,
  pick,
  settle,
} from "../../rulings/rulings-helpers.js";

/** An identity with no abilities. */
const NO_ABILITY = "the-syndicate-profit-over-principle";
const FILLER = Array<string>(10).fill("hedge-fund");

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const agenda = (s: GameState, id: string) => s.cards[id]!.agendaCounters ?? 0;
const advanced = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;

/** The cards the open choice offers, sorted. */
const offered = (s: GameState) =>
  anyOrder(
    Object.keys(s.cards).filter((id) =>
      optionIds(s).some((o) => o.includes(id)),
    ),
  );

const mayRun = (s: GameState, serverId: string) =>
  legalActions(s).some(
    (a) => a.type === "basic_run" && a.serverId === serverId,
  );

/**
 * The Corp's turn 2 with four unrezzed cards installed: Ice Wall on HQ and
 * Hostile Takeover, which can be advanced (CR 1.18.3), and Eli 1.0 on R&D
 * and PAD Campaign, which cannot. The Runner has Corroder installed.
 * Two clicks are left. `card` is in HQ.
 */
function board(card: string, corpIdentity = NO_ABILITY): GameState {
  let s = newGame({
    corpIdentity,
    hq: [card, "ice-wall", "eli-1-0", "pad-campaign", "hostile-takeover"],
    rd: FILLER,
    grip: ["corroder"],
  });
  // Credits are not what these tests are about.
  s.corp.credits = 30;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "eli-1-0-1", { ice: "rd" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = runnerInstall(endTurn(s), "corroder-1");
  return corpInstall(toCorpAction(s), "hostile-takeover-1", "new");
}

/** `card` scored from a small HQ, with money to advance it. */
function scored(card: string, hq: readonly string[] = []): GameState {
  const s = newGame({
    corpIdentity: NO_ABILITY,
    hq: [card, ...hq],
    rd: FILLER,
  });
  s.corp.credits = 30;
  return installAndScore(s, `${card}-1`);
}

describe("AstroScript Pilot Program", () => {
  const ASTRO = "astroscript-pilot-program-1";

  it("its agenda counter is spent to place 1 advancement counter, and only cards the Corp can advance are offered (CR 1.15.2b, 1.18.3)", () => {
    const before = installAndScore(board("astroscript-pilot-program"), ASTRO);
    expect(agenda(before, ASTRO)).toBe(1);
    let s = must(before, paidAbility(before, ASTRO)!);
    expect(offered(s)).toEqual(["hostile-takeover-1", "ice-wall-1"]);
    s = pick(s, "ice-wall-1");
    expectStateDelta(before, s, {
      [`cards.${ASTRO}.agendaCounters`]: -1,
      "cards.ice-wall-1.advancementCounters": { to: 1 },
    });
    expect(advanced(s, "hostile-takeover-1")).toBe(0);
    expect([s.corp.clicks, s.corp.credits]).toEqual([
      before.corp.clicks,
      before.corp.credits,
    ]);
    expect(paidAbility(s, ASTRO)).toBeUndefined();
  });

  it("placing the counter is not advancing: Built to Last pays nothing; control: advancing the same Ice Wall pays 2 (CR 1.18.2)", () => {
    const before = installAndScore(
      board("astroscript-pilot-program", "weyland-consortium-built-to-last"),
      ASTRO,
    );
    const placed = pick(
      must(before, paidAbility(before, ASTRO)!),
      "ice-wall-1",
    );
    expect(advanced(placed, "ice-wall-1")).toBe(1);
    expect(placed.corp.credits).toBe(before.corp.credits);
    const control = advance(before, "ice-wall-1");
    expect(advanced(control, "ice-wall-1")).toBe(1);
    expect(control.corp.credits).toBe(before.corp.credits - 1 + 2);
  });
});

describe("Docklands Crackdown", () => {
  it("2 clicks place a power counter; the Runner's first install each turn costs 1 more for each, the second does not (CR 1.16.2a, 1.16.2b)", () => {
    const DOCK = "docklands-crackdown-1";
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: ["docklands-crackdown"],
      grip: ["corroder", "corroder", "corroder"],
    });
    s = rez(corpInstall(s, DOCK, "new"), DOCK);
    s = toCorpAction(s);
    let before = s;
    s = must(s, paidAbility(s, DOCK)!);
    expectStateDelta(before, s, {
      "corp.clicks": -2,
      [`cards.${DOCK}.powerCounters`]: { to: 1 },
    });

    s = toRunnerAction(s);
    s.runner.credits = 20; // Enough for each install.
    before = s;
    s = runnerInstall(s, "corroder-1");
    expectStateDelta(before, s, { "runner.credits": -3 });
    before = s;
    s = runnerInstall(s, "corroder-2");
    expectStateDelta(before, s, { "runner.credits": -2 });

    s = toCorpAction(endTurn(s));
    s = toCorpAction(must(s, paidAbility(s, DOCK)!));
    expect(power(s, DOCK)).toBe(2);
    // One click left does not pay for it (CR 9.5.1).
    expect(s.corp.clicks).toBe(1);
    expect(paidAbility(s, DOCK)).toBeUndefined();
    before = toRunnerAction(s);
    s = runnerInstall(before, "corroder-3");
    expectStateDelta(before, s, { "runner.credits": -4 });
  });
});

describe("Domestic Sleepers", () => {
  it("3 clicks place an agenda counter; it is worth 1 point while it has at least 1, and 0 before and after (CR 1.17.1)", () => {
    const DS = "domestic-sleepers-1";
    const points = (x: GameState) => getPublicView(x, "corp").self.scorePoints;
    /** Mark Yale's "any agenda counter: Gain 2[credit]" spends one. */
    const spendOne = (x: GameState) =>
      pick(
        must(
          x,
          legalActions(x).find(
            (a) =>
              a.type === "use_paid_ability" &&
              a.abilityId === "mark-yale-agenda",
          )!,
        ),
        DS,
      );
    let s = scored("domestic-sleepers", ["mark-yale"]);
    expect(points(s)).toBe(0);
    s = toCorpAction(endTurn(s));
    s = rez(corpInstall(s, "mark-yale-1", "new"), "mark-yale-1");
    for (const counters of [1, 2]) {
      const before = toCorpAction(endTurn(toCorpAction(s)));
      s = must(before, paidAbility(before, DS)!);
      expectStateDelta(before, s, { "corp.clicks": -3 });
      expect(agenda(s, DS)).toBe(counters);
      expect(points(s)).toBe(1);
    }
    s = spendOne(s);
    expect([agenda(s, DS), points(s)]).toEqual([1, 1]);
    s = spendOne(s);
    expect([agenda(s, DS), points(s)]).toEqual([0, 0]);
  });
});

describe("Elective Upgrade", () => {
  it("a click and an agenda counter gain 2 clicks, once per turn (CR 9.3.6g)", () => {
    const EU = "elective-upgrade-1";
    let s = scored("elective-upgrade");
    expect(agenda(s, EU)).toBe(2);
    s = toCorpAction(endTurn(s));
    const before = s;
    s = must(s, paidAbility(s, EU)!);
    expectStateDelta(before, s, {
      "corp.clicks": -1 + 2,
      [`cards.${EU}.agendaCounters`]: -1,
    });
    // A click and a counter are left, but not a second use this turn.
    s = toCorpAction(s);
    expect(s.corp.clicks).toBe(4);
    expect(paidAbility(s, EU)).toBeUndefined();
    s = toCorpAction(endTurn(s));
    expect(paidAbility(s, EU)).toBeDefined();
  });
});

describe("Epiphany Analytica: Nations Undivided", () => {
  // A Runner trash placing the counter is filed with cut C
  // (tests/state/hostingAndTrash/first-time-each-turn-runner-trash-triggers.test.ts).
  it.skip("the first agenda the Runner steals each turn places 1 power counter, the second that turn none (CR 1.17.7) (filed, area 12, CR 1.17.7: a steal places no counter)", () => {
    let s = newGame({
      corpIdentity: "epiphany-analytica-nations-undivided",
      hq: ["hostile-takeover", "hostile-takeover", "hostile-takeover"],
      rd: FILLER,
    });
    const agendas = [1, 2, 3].map((n) => `hostile-takeover-${n}`);
    for (const id of agendas) s = corpInstall(s, id, "new");
    const servers = agendas.map((id) => serverOf(s, id));
    const steal = (n: number) => {
      s = passRun(startRun(s, servers[n]!, "breach", null));
      expect(s.runner.scoreArea).toHaveLength(n + 1);
      return power(s, s.corp.identityId);
    };
    expect(steal(0)).toBe(1);
    expect(steal(1)).toBe(1);
    s = toCorpAction(s);
    expect(steal(2)).toBe(2);
  });
});

describe("Executive Retreat", () => {
  it("when scored, it gets an agenda counter and HQ is shuffled into R&D; a click and the counter draw 5 cards (CR 1.17.6)", () => {
    const ER = "executive-retreat-1";
    let s = scored("executive-retreat", ["pad-campaign"]);
    expect(agenda(s, ER)).toBe(1);
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.deck).toContain("pad-campaign-1");
    expect(s.corp.discardPile).toEqual([]);
    const before = toCorpAction(endTurn(s));
    s = must(before, paidAbility(before, ER)!);
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      [`cards.${ER}.agendaCounters`]: -1,
      "corp.hand.length": 5,
      "corp.deck.length": -5,
    });
    expect(paidAbility(toCorpAction(s), ER)).toBeUndefined();
  });
});

describe("Genetic Resequencing", () => {
  it("when scored, it may place 1 agenda counter on an agenda in the Corp's score area, itself included; not on an installed or a stolen one (CR 1.17.6, 4.5.1)", () => {
    const GR = "genetic-resequencing-1";
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: [
        "genetic-resequencing",
        "hostile-takeover",
        "hostile-takeover",
        "hostile-takeover",
      ],
      rd: FILLER,
    });
    s.corp.credits = 30; // Enough to advance both.
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = corpInstall(s, "hostile-takeover-3", "new");
    const stolen = serverOf(s, "hostile-takeover-3");
    s = passRun(startRun(s, stolen, "breach", null));
    expect(s.runner.scoreArea).toEqual(["hostile-takeover-3"]);
    s = installAndScore(s, "hostile-takeover-1");
    s = installAndScore(s, GR);

    const counters = (x: GameState) =>
      Object.keys(x.cards).filter((id) => agenda(x, id) > 0);
    const declined = declineOffer(s);
    expect(declined.pendingChoice).toBeNull();
    expect(counters(declined)).toEqual([]);
    s = takeOffer(s);
    expect(offered(s)).toEqual([GR, "hostile-takeover-1"]);
    for (const id of offered(s)) {
      const placed = pick(s, id);
      expect(counters(placed)).toEqual([id]);
      expect(agenda(placed, id)).toBe(1);
    }
  });
});

describe("Geothermal Fracking", () => {
  it("2 agenda counters when scored; each, with a click, gains 7 credits and 1 bad publicity (CR 10.6.1)", () => {
    const GF = "geothermal-fracking-1";
    let s = scored("geothermal-fracking");
    expect(agenda(s, GF)).toBe(2);
    s = toCorpAction(endTurn(s));
    for (const left of [1, 0]) {
      const before = s;
      s = must(s, paidAbility(s, GF)!);
      expectStateDelta(before, s, {
        "corp.clicks": -1,
        "corp.credits": 7,
        "corp.badPublicity": { to: 2 - left },
        [`cards.${GF}.agendaCounters`]: { to: left },
      });
      s = toCorpAction(s);
    }
    expect(s.corp.clicks).toBe(1);
    expect(paidAbility(s, GF)).toBeUndefined();
  });
});

describe("High-Risk Investment", () => {
  it("1 agenda counter when scored; with a click, it gains 1 credit for each credit the Runner has (CR 1.17.6)", () => {
    const HRI = "high-risk-investment-1";
    let s = scored("high-risk-investment");
    expect(agenda(s, HRI)).toBe(1);
    const before = toCorpAction(endTurn(s));
    before.runner.credits = 13; // How the Runner got them does not matter.
    s = must(before, paidAbility(before, HRI)!);
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      "corp.credits": 13,
      [`cards.${HRI}.agendaCounters`]: -1,
    });
    expect(s.runner.credits).toBe(13);
    expect(paidAbility(toCorpAction(s), HRI)).toBeUndefined();
  });
});

describe("Hype Machine", () => {
  const HYPE = "hype-machine-1";

  /**
   * Hype Machine rezzed in the root of a remote with Hostile Takeover 1 in
   * it and Ice Wall protecting it; Hostile Takeover 2 in another remote.
   */
  function hype(): GameState {
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: ["hype-machine", "ice-wall", "hostile-takeover", "hostile-takeover"],
    });
    s.corp.credits = 20; // For the rez cost of 6.
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "hostile-takeover-2", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = corpInstall(s, HYPE, { root: server });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "ice-wall-1", { ice: server });
    return rez(s, HYPE);
  }

  it.skip("trashing it places 1 advancement counter on the agenda in the root of its server, and on no card outside that root (CR 9.5.4, 1.15.2b) (filed, area 12, CR 9.5.4: no counter is placed)", () => {
    let s = hype();
    s = must(s, paidAbility(s, HYPE)!);
    expect(offered(s)).not.toContain("hostile-takeover-2");
    expect(offered(s)).not.toContain("ice-wall-1");
    // The one card it can act on, whether or not the engine asks.
    s = settle(s, () => true);
    expect(advanced(s, "hostile-takeover-1")).toBe(1);
    expect(advanced(s, "hostile-takeover-2")).toBe(0);
    expect(advanced(s, "ice-wall-1")).toBe(0);
  });

  it("control: trashing it is offered and paid, and the Corp can advance that agenda (CR 9.5.1, 1.18.3)", () => {
    const before = hype();
    const s = must(before, paidAbility(before, HYPE)!);
    expect(s.corp.discardPile).toEqual([HYPE]);
    expect(
      advanced(advance(before, "hostile-takeover-1"), "hostile-takeover-1"),
    ).toBe(1);
  });
});

describe("IT Department", () => {
  it("each click places 1 power counter, once it is rezzed (CR 1.9.5h)", () => {
    const IT = "it-department-1";
    let s = newGame({ corpIdentity: NO_ABILITY, hq: ["it-department"] });
    s = corpInstall(s, IT, "new");
    expect(paidAbility(toCorpAction(s), IT)).toBeUndefined();
    s = toCorpAction(rez(s, IT));
    for (const counters of [1, 2]) {
      const before = s;
      s = must(s, paidAbility(s, IT)!);
      expectStateDelta(before, s, {
        "corp.clicks": -1,
        [`cards.${IT}.powerCounters`]: { to: counters },
      });
      expect(s.corp.credits).toBe(before.corp.credits);
      s = toCorpAction(s);
    }
  });
});

describe("Labyrinthine Servers", () => {
  const LS = "labyrinthine-servers-1";
  const jackOut: Action = { type: "jack_out" };

  /** It is scored; the Runner has passed the outer of 2 unrezzed ice on R&D and may jack out (CR 6.9.4c). */
  function passedFirstIce(): GameState {
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: ["labyrinthine-servers", "ice-wall", "eli-1-0"],
      rd: FILLER,
    });
    s.corp.credits = 30; // Enough to advance it.
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "eli-1-0-1", { ice: "rd" });
    s = installAndScore(s, LS);
    return startRun(s, "rd", "movement", 0, { step: "run.jackOutWindow" });
  }

  it.skip("a power counter prevents the Runner from jacking out, and they cannot jack out for the rest of the run (CR 9.9.4d, 9.9.5) (filed, area 12, CR 9.9.4d: the interrupt is never offered)", () => {
    let s = takeListed(passedFirstIce(), jackOut).state;
    expect(
      paidAbility(s, LS),
      "the interrupt as the Runner jacks out",
    ).toBeDefined();
    s = must(s, paidAbility(s, LS)!);
    expect(power(s, LS)).toBe(1);
    expect(s.run).not.toBeNull();
    const seen: GameState[] = [];
    walk(s, (x) => !x.run, { record: (x) => seen.push(x) });
    expect(seen.some((x) => x.run?.breaching)).toBe(true);
    expect(
      seen.flatMap((x) => legalActions(x)).filter((a) => a.type === "jack_out"),
    ).toEqual([]);
  });

  it("control: 2 power counters when scored, and with neither spent the Runner jacks out and the run ends (CR 6.1.5)", () => {
    const before = passedFirstIce();
    expect(power(before, LS)).toBe(2);
    const s = act(before, jackOut);
    expect(s.run).toBeNull();
    expect(power(s, LS)).toBe(2);
  });
});

describe("Reduced Service", () => {
  const RS = "reduced-service-1";

  /** The Runner's turn, with it rezzed in the root of `to` and 3 credits paid for 3 power counters. */
  function threeCounters(to: CorpInstallTo) {
    const before = corpInstall(
      newGame({ corpIdentity: NO_ABILITY, hq: ["reduced-service"] }),
      RS,
      to,
    );
    const s = pick(rez(before, RS), ":3");
    expectStateDelta(before, s, {
      "corp.credits": -3,
      [`cards.${RS}.powerCounters`]: { to: 3 },
    });
    const start = toRunnerAction(s);
    start.runner.credits = 20; // Enough for each run.
    return { s: start, own: serverOf(s, RS) };
  }

  /** A whole run, successful as no ice is installed; the credits it cost. */
  function run(s: GameState, server: ServerId) {
    const after = passRun(startRun(s, server, "initiation", null));
    return { s: after, paid: s.runner.credits - after.runner.credits };
  }

  it("each counter costs the Runner 2 credits to run its server and nothing elsewhere; a successful run on a remote removes none (CR 1.16.10, 1.16.10b)", () => {
    const { s, own } = threeCounters("new");
    const poor = { ...s, runner: { ...s.runner, credits: 5 } };
    expect(mayRun(poor, own)).toBe(false);
    expect(mayRun(poor, "archives")).toBe(true);
    const first = run(s, own);
    expect([first.paid, power(first.s, RS)]).toEqual([6, 3]);
    expect(run(first.s, "rd").paid).toBe(0);
  });

  it("control: in the root of HQ, a successful run on HQ removes 1 counter, and the next run there costs 2 less (CR 6.9.5a)", () => {
    const { s, own } = threeCounters({ root: "hq" });
    const first = run(s, own);
    expect([first.paid, power(first.s, RS)]).toEqual([6, 2]);
    expect(run(first.s, own).paid).toBe(4);
  });

  it.skip("in a remote, a successful run on R&D removes 1 counter, and the next run on its server costs 2 less (CR 6.9.5a) (filed, area 12, CR 6.9.5a: only a run on its own server removes one)", () => {
    const { s, own } = threeCounters("new");
    const central = run(s, "rd");
    expect(power(central.s, RS)).toBe(2);
    expect(run(central.s, own).paid).toBe(4);
  });
});

describe("Remastered Edition", () => {
  const RE = "remastered-edition-1";

  /** The state before its counter is spent, and the choice of a card. */
  function spent() {
    const before = installAndScore(board("remastered-edition"), RE);
    return { before, s: must(before, paidAbility(before, RE)!) };
  }

  it("control: 1 agenda counter when scored, spent to place 1 advancement counter on Ice Wall (CR 9.5.1)", () => {
    const { before, s } = spent();
    expect(agenda(before, RE)).toBe(1);
    expectStateDelta(before, pick(s, "ice-wall-1"), {
      [`cards.${RE}.agendaCounters`]: -1,
      "cards.ice-wall-1.advancementCounters": { to: 1 },
    });
  });

  it.skip("it can place the counter on any installed Corp card, one that cannot be advanced included (CR 1.15.2b, 1.18.2) (filed, area 12, CR 1.15.2b: only cards that can be advanced are offered)", () => {
    const { s } = spent();
    expect(offered(s)).toEqual(
      expect.arrayContaining(["eli-1-0-1", "pad-campaign-1"]),
    );
    expect(advanced(pick(s, "pad-campaign-1"), "pad-campaign-1")).toBe(1);
  });

  it.skip("it can place the counter on an installed Runner card (CR 1.15.2b, 1.15.2c) (filed, area 12, CR 1.15.2c: no Runner card is offered)", () => {
    const { s } = spent();
    expect(offered(s)).toContain("corroder-1");
    expect(advanced(pick(s, "corroder-1"), "corroder-1")).toBe(1);
  });
});

describe("Sensor Net Activation", () => {
  it("its agenda counter rezzes a bioroid at no cost, and that bioroid is derezzed when the turn ends (CR 8.1.2d)", () => {
    const SNA = "sensor-net-activation-1";
    const before = installAndScore(board("sensor-net-activation"), SNA);
    expect(agenda(before, SNA)).toBe(1);
    let s = must(before, paidAbility(before, SNA)!);
    expect(offered(s)).toEqual(["eli-1-0-1"]);
    s = pick(s, "eli-1-0-1");
    expectStateDelta(before, s, {
      [`cards.${SNA}.agendaCounters`]: -1,
      "cards.eli-1-0-1.rezzed": { from: false, to: true },
    });
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(toCorpAction(s).cards["eli-1-0-1"]!.rezzed).toBe(true);
    expect(endTurn(s).cards["eli-1-0-1"]!.rezzed).toBe(false);
  });
});

// Rover Algorithm's power counter, and with it the host's strength, is filed
// in tests/rulings/rulings-2-operation-2.test.ts (area 12).

describe("Shipment from Tennin", () => {
  const SFT = "shipment-from-tennin-1";

  it("control: after a Runner turn without a successful run, it places 2 advancement counters on Ice Wall (CR 1.18.2)", () => {
    const before = board("shipment-from-tennin");
    const s = pick(play(before, SFT), "ice-wall-1");
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      "corp.credits": -2,
      "cards.ice-wall-1.advancementCounters": { to: 2 },
    });
    expect(advanced(s, "hostile-takeover-1")).toBe(0);
  });

  it("it cannot be played after a turn in which the Runner made a successful run (CR 1.2.1)", () => {
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: ["shipment-from-tennin", "ice-wall"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    const playable = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "play_operation" && a.cardId === SFT,
      );
    const noRun = toCorpAction(endTurn(s));
    expect(playable(noRun)).toBe(true);
    s = passRun(startRun(s, "archives", "initiation", null));
    expect(playable(toCorpAction(s))).toBe(false);
  });

  it.skip("it can place the counters on any installed Corp card, one that cannot be advanced included (CR 1.15.2b, 1.18.2) (filed, area 12, CR 1.15.2b: only cards that can be advanced are offered)", () => {
    const s = play(board("shipment-from-tennin"), SFT);
    expect(offered(s)).toEqual(
      expect.arrayContaining(["eli-1-0-1", "pad-campaign-1"]),
    );
    expect(advanced(pick(s, "pad-campaign-1"), "pad-campaign-1")).toBe(2);
  });

  it.skip("it can place the counters on an installed Runner card (CR 1.15.2b, 1.15.2c) (filed, area 12, CR 1.15.2c: no Runner card is offered)", () => {
    const s = play(board("shipment-from-tennin"), SFT);
    expect(offered(s)).toContain("corroder-1");
    expect(advanced(pick(s, "corroder-1"), "corroder-1")).toBe(2);
  });
});

describe("Slot Machine, third subroutine", () => {
  const SLOT = "slot-machine-1";

  /**
   * The Runner, with Corroder installed, encounters Slot Machine on HQ
   * and breaks nothing. Its first ability puts the top card of `stack` on
   * the bottom and reveals the next 3. Ice Wall protects R&D and PAD
   * Campaign is in a remote. Returns the state at the encounter, and where
   * the third subroutine asks for a card or the run has ended.
   */
  function encounter(stack: readonly string[]) {
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: ["slot-machine", "ice-wall", "pad-campaign"],
      grip: ["corroder"],
      stack,
    });
    s = corpInstall(s, SLOT, { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = runnerInstall(endTurn(s), "corroder-1");
    s.runner.credits = 10; // Enough to lose 3.
    const before = startRun(s, "hq", "encounter_ice", 0, { rez: [SLOT] });
    return { before, s: passRun(before) };
  }
  const threeEvents = ["corroder", "sure-gamble", "diesel", "sure-gamble"];

  it("control: with 3 events revealed it places 3 advancement counters on Ice Wall (CR 1.15.2, 1.18.2)", () => {
    const { before, s } = encounter(threeEvents);
    expectStateDelta(before, pick(s, "ice-wall-1"), {
      "runner.credits": -3,
      "corp.credits": 3,
      "cards.ice-wall-1.advancementCounters": { to: 3 },
    });
  });

  it("control: with 2 events and a program revealed it places none (CR 2.15.2)", () => {
    const { before, s } = encounter([
      "sure-gamble",
      "corroder",
      "diesel",
      "sure-gamble",
    ]);
    // The second subroutine still sees 2 that share a type.
    expectStateDelta(before, s, { "runner.credits": -3, "corp.credits": 3 });
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(Object.keys(s.cards).filter((id) => advanced(s, id) > 0)).toEqual(
      [],
    );
  });

  it.skip("it can place them on any installed Corp card, Slot Machine and one that cannot be advanced included (CR 1.15.2b, 1.18.2) (filed, area 12, CR 1.15.2b: only cards that can be advanced are offered)", () => {
    const { s } = encounter(threeEvents);
    expect(offered(s)).toEqual(
      expect.arrayContaining(["pad-campaign-1", SLOT]),
    );
    expect(advanced(pick(s, "pad-campaign-1"), "pad-campaign-1")).toBe(3);
  });

  it.skip("it can place them on an installed Runner card (CR 1.15.2b, 1.15.2c) (filed, area 12, CR 1.15.2c: no Runner card is offered)", () => {
    const { s } = encounter(threeEvents);
    expect(offered(s)).toContain("corroder-1");
    expect(advanced(pick(s, "corroder-1"), "corroder-1")).toBe(3);
  });
});

describe("Syailendra", () => {
  const SYA = "syailendra-1";

  /** The Runner encounters it on HQ with `counters` advancement counters on it and 5 cards in the grip. */
  function encounter(counters: number): GameState {
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: ["syailendra", "ice-wall", "pad-campaign"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 20; // To rez and advance it.
    s = corpInstall(s, SYA, { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < counters; i++) s = advance(s, SYA);
    return startRun(s, "hq", "encounter_ice", 0, { rez: [SYA] });
  }

  it("with 3 advancement counters, its encounter ability and its first subroutine each place 1 on a card the Corp can advance (CR 6.9.3a, 1.15.2b)", () => {
    let s = encounter(3);
    for (const counters of [1, 2]) {
      s = takeOffer(s);
      expect(offered(s)).toEqual(["ice-wall-1", SYA]);
      s = pick(s, "ice-wall-1");
      expect(advanced(s, "ice-wall-1")).toBe(counters);
      s = passRun(s);
    }
    expect(s.run).toBeNull();
    expect(advanced(s, SYA)).toBe(3);
  });

  it("each of the two can be declined, and the other subroutines still resolve (CR 9.1.6)", () => {
    const before = encounter(3);
    let s = passRun(declineOffer(before));
    s = passRun(declineOffer(s));
    expect(s.run).toBeNull();
    expect([advanced(s, "ice-wall-1"), advanced(s, SYA)]).toEqual([0, 3]);
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "runner.hand.length": -1,
    });
  });

  it("control: with 2 advancement counters only the subroutine asks (CR 1.18.4)", () => {
    const before = encounter(2);
    expect(before.pendingChoice).toBeNull();
    const s = passRun(declineOffer(passRun(before)));
    expect(s.run).toBeNull();
    expect(advanced(s, "ice-wall-1")).toBe(0);
  });
});

describe("The Red Room", () => {
  const ROOM = "the-red-room-1";
  const use = (legal: readonly Action[]) =>
    legal.find((a) => a.type === "use_paid_ability" && a.cardId === ROOM);

  /**
   * It is rezzed in the root of HQ, and the Corp scores 2 Hostile Takeovers
   * in one turn; a third is in the returned remote. Checks the counters.
   */
  function twoScored() {
    let s = newGame({
      corpIdentity: NO_ABILITY,
      hq: [
        "the-red-room",
        "hostile-takeover",
        "hostile-takeover",
        "hostile-takeover",
      ],
    });
    s.corp.credits = 20; // Enough to advance both.
    for (const n of [1, 2, 3])
      s = corpInstall(s, `hostile-takeover-${n}`, "new");
    const third = serverOf(s, "hostile-takeover-3");
    s = toCorpAction(endTurn(s));
    s = rez(corpInstall(s, ROOM, { root: "hq" }), ROOM);
    s = advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    s = toCorpAction(endTurn(s));
    s = advance(advance(s, "hostile-takeover-2"), "hostile-takeover-2");
    expect(power(s, ROOM)).toBe(0);
    // Hostile Takeover's own ability is pending too; either order will do.
    s = settle(score(s, "hostile-takeover-1"), () => true);
    expect(power(s, ROOM)).toBe(1);
    s = settle(score(s, "hostile-takeover-2"), () => true);
    expect(s.corp.scoreArea).toHaveLength(2);
    return { s, third };
  }

  it("the first agenda scored or stolen each turn places 1 power counter, the second that turn none (CR 1.17.6, 1.17.7)", () => {
    const { s, third } = twoScored();
    expect(power(s, ROOM)).toBe(1);
    const stolen = passRun(startRun(s, third, "breach", null));
    expect(stolen.runner.scoreArea).toEqual(["hostile-takeover-3"]);
    expect(power(stolen, ROOM)).toBe(2);
  });

  it("its counter ends a run on another server; in a run on its own server it cannot be used (CR 6.1.4)", () => {
    const start = toRunnerAction(twoScored().s);
    expect(paidAbility(start, ROOM)).toBeUndefined();
    const other = walkToListed(
      act(start, { type: "basic_run", serverId: "rd" }),
      use,
    );
    expect(other.run?.breaching ?? false).toBe(false);
    const ended = must(other, use(legalActions(other))!);
    expect(ended.run).toBeNull();
    expect(power(ended, ROOM)).toBe(0);

    const offers: Action[] = [];
    const own = walk(
      act(start, { type: "basic_run", serverId: "hq" }),
      (x) => !x.run,
      {
        record: (x) => {
          const action = use(legalActions(x));
          if (action) offers.push(action);
        },
      },
    );
    expect(offers).toEqual([]);
    expect(power(own, ROOM)).toBe(1);
  });
});
