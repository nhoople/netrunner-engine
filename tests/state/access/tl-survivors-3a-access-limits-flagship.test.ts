/**
 * Flagship limits the cards the Runner accesses in runs on its server
 * (written from the rules and the printed text alone).
 *
 * Flagship: "HQ or R&D only. Runs against this server cannot be declared
 * successful. Persistent -> During each run against this server, the Runner
 * cannot access more than 1 card other than this upgrade." Its rez cost is 3
 * and its trash cost 4.
 *
 * - CR 7.4.2b: "as long as the Runner has accessed a card during the
 *   indicated run, they are prohibited from accessing other cards during that
 *   run"; it "never affects the random access limit".
 * - CR 7.4.2a: when the prohibition becomes inactive during a breach, the
 *   cards it stopped become candidates; its example leaves out "the card the
 *   Runner previously accessed".
 * - CR 9.12.5a: "When the Runner trashes a rezzed card they are accessing, its
 *   persistent abilities persist".
 * - CR 9.12.5c: "An ability only persists until just after the end of the run
 *   during which it began to persist."
 * - CR 9.1.7: "a card's abilities are active if and only if that card is
 *   active", so an unrezzed Flagship limits nothing.
 * - CR 7.1.2: the Runner may look at the card they are accessing; the Corp
 *   may too, "except when the card is being accessed from R&D".
 *
 * HQ Interface and R&D Interface ("Whenever you breach ..., access 1
 * additional card") give 2 cards without the limit: they do not need a
 * successful run, which Flagship stops.
 *
 * Every game is played forward with actions `legalActions` lists. Pools of
 * credits and clicks are set directly: how the players got them is not
 * tested.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE as HQ_RANDOM,
  applyAction,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq, setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";
import type { WalkOptions } from "../../helpers/walk.js";

const FLAGSHIP = "flagship-1";
const ASH = "ash-2x3zb9cy-1";
const POLOP = "political-operative-1";

type Central = "hq" | "rd";
const CENTRALS = ["hq", "rd"] as const;
const NAME = { hq: "HQ", rd: "R&D" } as const;
const INTERFACE = { hq: "hq-interface-1", rd: "r-d-interface-1" } as const;

/** The three cards in HQ, and the top three cards of R&D, in order. None has a trash cost. */
const CARDS = {
  hq: ["enigma-1", "hunter-1", "rototurret-1"],
  rd: ["quandary-1", "tollbooth-1", "neural-katana-1"],
} as const;
const defs = (ids: readonly string[]) => ids.map((id) => id.slice(0, -2));

/** The cards the breach offers for access now. */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** The offer that takes the next card from the server itself. */
const nextOf = (server: Central, position: number): string =>
  server === "hq" ? HQ_RANDOM : CARDS.rd[position]!;

const listed = (s: GameState, type: Action["type"]): boolean =>
  legalActions(s).some((a) => a.type === type);

const refused = (s: GameState, cardId: string): boolean =>
  !applyAction(s, { type: "access_card", cardId }).ok;

/** Every card id `viewer`'s view holds is in this string. */
const held = (s: GameState, viewer: Viewer): string =>
  JSON.stringify(engineIdView(s, viewer));

/** Play on to the next card offered for access, or to the end of the run. */
const toOffer = (s: GameState, options: WalkOptions = {}): GameState =>
  walk(s, (x) => !x.run || offers(x).length > 0, options);

const run = (
  s: GameState,
  server: Central,
  options: WalkOptions = {},
): GameState =>
  toOffer(act(s, { type: "basic_run", serverId: server }), options);

/** Access `offer` and leave the card there. */
function access(s: GameState, offer: string): { s: GameState; card: string } {
  const result = applyAction(s, { type: "access_card", cardId: offer });
  if (!result.ok) throw new Error(`access ${offer}: ${result.error}`);
  s = result.state;
  if (listed(s, "finish_access")) s = step(s, { type: "finish_access" });
  return { s: toOffer(s), card: result.accessedCardId ?? offer };
}

/** Access Flagship and pay 4 to trash it. */
function trashFlagship(s: GameState): GameState {
  s = step(s, { type: "access_card", cardId: FLAGSHIP });
  const credits = s.runner.credits;
  s = step(s, { type: "trash_accessed", cardId: FLAGSHIP });
  expect(s.runner.credits).toBe(credits - 4);
  expect(s.corp.discardPile).toEqual([FLAGSHIP]);
  return toOffer(s);
}

/**
 * Access until nothing is offered: Flagship last when `flagshipLast`, else
 * first. Returns the cards accessed, in order.
 */
function accessAll(
  s: GameState,
  flagshipLast = true,
): { s: GameState; cards: string[] } {
  const cards: string[] = [];
  while (offers(s).length > 0) {
    const all = offers(s);
    const other = all.find((id) => id !== FLAGSHIP);
    const flagship = all.find((id) => id === FLAGSHIP);
    const next = access(
      s,
      (flagshipLast ? (other ?? flagship) : (flagship ?? other))!,
    );
    cards.push(next.card);
    s = next.s;
  }
  return { s, cards };
}

/** The cards accessed that are not Flagship. */
const others = (cards: readonly string[]) =>
  cards.filter((id) => id !== FLAGSHIP);

/** The run gave `count` different cards of the server, in R&D from the top. */
function expectCardsOf(
  server: Central,
  cards: readonly string[],
  count: number,
): void {
  const from = others(cards);
  expect(from).toHaveLength(count);
  expect(new Set(from).size).toBe(count);
  if (server === "rd") expect(from).toEqual(CARDS.rd.slice(0, count));
  else for (const id of from) expect(CARDS.hq).toContain(id);
}

interface Setup {
  /** Where Flagship is installed; the Corp rezzes it unless `rezzed` is false. */
  readonly at: Central;
  readonly rezzed?: boolean;
  /** Cards that replace `CARDS.hq` in HQ or `CARDS.rd` on top of R&D. */
  readonly hq?: readonly string[];
  readonly rd?: readonly string[];
  /** Another upgrade, installed in Flagship's server and left unrezzed. */
  readonly withAsh?: boolean;
  /** Cards the Runner is dealt, and those they install before the run. */
  readonly grip: readonly string[];
  readonly install?: readonly string[];
  readonly clicks?: number;
}

/** The Runner's action phase, with Flagship in the root of `at`. */
function setup(options: Setup): GameState {
  const hq = options.hq ?? CARDS.hq;
  const rd = options.rd ?? CARDS.rd;
  const upgrades = ["flagship", ...(options.withAsh ? ["ash-2x3zb9cy"] : [])];
  // The mandatory draw takes Hedge Fund; it is not kept.
  let s = newGame({
    hq: [...upgrades, ...defs(hq)],
    rd: ["hedge-fund", ...defs(rd), ...Array(6).fill("ice-wall")],
    grip: [...options.grip],
  });
  setZone(s, "corp:hq", [...upgrades.map((id) => `${id}-1`), ...hq]);
  setZone(
    s,
    "runner:grip",
    options.grip.map((id) => `${id}-1`),
  );
  s.corp.credits = 20;
  s = corpInstall(s, FLAGSHIP, { root: options.at });
  if (options.withAsh) s = corpInstall(s, ASH, { root: options.at });
  if (options.rezzed ?? true) s = rez(s, FLAGSHIP);
  s = endTurn(s);
  expect(s.corp.deck.slice(0, 3)).toEqual([...rd]);
  s.runner.credits = 20;
  if (options.clicks) s.runner.clicks = options.clicks;
  for (const id of options.install ?? options.grip.map((x) => `${x}-1`)) {
    s = runnerInstall(s, id);
  }
  s.runner.credits = 20;
  return s;
}

/** Both servers' rig: the one Interface the run needs. */
const rigFor = (server: Central) => [INTERFACE[server].slice(0, -2)];

describe.each(CENTRALS)(
  "Flagship rezzed in the root of %s, with an Interface that gives 2 cards (CR 7.4.2b)",
  (server) => {
    const name = NAME[server];

    it.skipIf(server === "rd")(
      `${name}: after 1 card of the server, only Flagship is still offered, and after it nothing (CR 7.4.2b, 7.3.4) (on R&D: filed, area 11)`,
      () => {
        let s = run(setup({ at: server, grip: rigFor(server) }), server);
        expect(anyOrder(offers(s))).toEqual(
          anyOrder([nextOf(server, 0), FLAGSHIP]),
        );
        const first = access(s, nextOf(server, 0));
        expectCardsOf(server, [first.card], 1);
        s = first.s;
        expect(offers(s)).toEqual([FLAGSHIP]);
        expect(refused(s, nextOf(server, 1))).toBe(true);
        const last = access(s, FLAGSHIP);
        expect(last.card).toBe(FLAGSHIP);
        expect(last.s.run).toBeNull();
        // Nothing moved, and the Runner takes their next action.
        expect(last.s.corp.hand).toEqual([...CARDS.hq]);
        expect(last.s.corp.deck.slice(0, 3)).toEqual([...CARDS.rd]);
        const next = act(last.s, { type: "basic_gain_credit" });
        expect(next.runner.credits).toBe(last.s.runner.credits + 1);
      },
    );

    it.skipIf(server === "rd")(
      `${name}: Flagship accessed first does not count, so the Runner then accesses 1 card of the server and no more (CR 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const first = access(
          run(setup({ at: server, grip: rigFor(server) }), server),
          FLAGSHIP,
        );
        expect(offers(first.s)).toEqual([nextOf(server, 0)]);
        const second = access(first.s, nextOf(server, 0));
        expectCardsOf(server, [second.card], 1);
        expect(offers(second.s)).toEqual([]);
        expect(second.s.run).toBeNull();
      },
    );

    it.skipIf(server === "rd")(
      `${name}: another upgrade in the root is the 1 card, so no card of the server is accessed after it, only Flagship (CR 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const start = setup({
          at: server,
          grip: rigFor(server),
          withAsh: true,
        });
        const s = run(start, server);
        expect(anyOrder(offers(s))).toEqual(
          anyOrder([nextOf(server, 0), FLAGSHIP, ASH]),
        );
        const first = access(s, ASH);
        expect(first.card).toBe(ASH);
        expect(offers(first.s)).toEqual([FLAGSHIP]);
        expect(accessAll(first.s).cards).toEqual([FLAGSHIP]);
      },
    );

    it.skipIf(server === "rd")(
      `${name}: 1 card of the server is the 1 card, so another upgrade in the root is not offered after it (CR 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const start = setup({
          at: server,
          grip: rigFor(server),
          withAsh: true,
        });
        const first = access(run(start, server), nextOf(server, 0));
        expect(offers(first.s)).toEqual([FLAGSHIP]);
        expect(refused(first.s, ASH)).toBe(true);
      },
    );

    it(`control, ${name}: with Flagship unrezzed the Runner accesses 2 cards of the server and Flagship (CR 9.1.7, 7.4.2b)`, () => {
      const start = setup({ at: server, rezzed: false, grip: rigFor(server) });
      const { s, cards } = accessAll(run(start, server));
      expectCardsOf(server, cards, 2);
      expect(cards).toContain(FLAGSHIP);
      expect(cards).toHaveLength(3);
      expect(s.run).toBeNull();
    });

    it(`${name}: Flagship on the other central server does not limit a run on ${name}: 2 cards, and Flagship is not offered (CR 7.4.2b)`, () => {
      const at = server === "hq" ? "rd" : "hq";
      const start = setup({
        at,
        grip: [...rigFor(server), "desperado"],
      });
      const s = run(start, server);
      // Desperado: "Gain 1[credit] whenever you make a successful run."
      expect(s.runner.credits).toBe(start.runner.credits + 1);
      expect(offers(s)).toEqual([nextOf(server, 0)]);
      expectCardsOf(server, accessAll(s).cards, 2);
    });

    it.skipIf(server === "rd")(
      `${name}: the Runner is shown the 1 card they access and never the others; the Corp and a spectator are not shown a card accessed from R&D (CR 7.4.2b, 7.1.2, 10.2.2a) (on R&D: filed, area 11)`,
      () => {
        const start = run(setup({ at: server, grip: rigFor(server) }), server);
        const result = applyAction(start, {
          type: "access_card",
          cardId: nextOf(server, 0),
        });
        if (!result.ok) throw new Error(result.error);
        const card = result.accessedCardId ?? nextOf(server, 0);
        const accessing = (viewer: Viewer) =>
          engineIdView(result.state, viewer).run?.accessingCardId;
        expect(accessing("runner")).toBe(card);
        expect(accessing("corp")).toBe(server === "rd" ? null : card);
        expect(accessing("spectator")).toBe(null);
        const done = accessAll(
          toOffer(step(result.state, { type: "finish_access" })),
        );
        expect(done.cards).toEqual([FLAGSHIP]);
        for (const at of [result.state, done.s]) {
          for (const id of [...CARDS.hq, ...CARDS.rd]) {
            if (id !== card) expect(held(at, "runner"), id).not.toContain(id);
            expect(held(at, "spectator"), id).not.toContain(id);
          }
        }
      },
    );
  },
);

describe.each(CENTRALS)(
  "Flagship trashed while the Runner accesses it on %s (CR 9.12.5a, 9.12.5c)",
  (server) => {
    const name = NAME[server];
    const rig = [...rigFor(server), "desperado"];

    /** The next run this turn: not limited, and declared successful. */
    function expectNextRunNormal(s: GameState): void {
      expect(s.run).toBeNull();
      const credits = s.runner.credits;
      const next = accessAll(run(s, server));
      expectCardsOf(server, next.cards, 2);
      expect(next.cards).toHaveLength(2);
      expect(next.s.runner.credits).toBe(credits + 1);
    }

    it.skipIf(server === "rd")(
      `${name}: trashed first, its limit persists for 1 card in all of the server; the next run gives 2 and is successful (CR 9.12.5a, 9.12.5c, 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const start = setup({ at: server, grip: rig });
        let s = run(start, server);
        expect(s.runner.credits).toBe(start.runner.credits);
        s = trashFlagship(s);
        expect(offers(s)).toEqual([nextOf(server, 0)]);
        const { s: done, cards } = accessAll(s);
        expectCardsOf(server, cards, 1);
        expectNextRunNormal(done);
      },
    );

    it.skipIf(server === "rd")(
      `${name}: trashed second, after 1 card of the server, nothing more is offered; the next run gives 2 and is successful (CR 9.12.5a, 9.12.5c, 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const first = access(
          run(setup({ at: server, grip: rig }), server),
          nextOf(server, 0),
        );
        const s = trashFlagship(first.s);
        expect(offers(s)).toEqual([]);
        expectNextRunNormal(s);
      },
    );

    it(`${name}: left unrezzed and trashed first, it does not persist, so the Runner accesses 2 cards of the server (CR 9.12.5a)`, () => {
      const s = trashFlagship(
        run(setup({ at: server, rezzed: false, grip: rig }), server),
      );
      expectCardsOf(server, accessAll(s).cards, 2);
    });

    it.skipIf(server === "rd")(
      `${name}: trashed first with Imp, its limit persists just the same (CR 9.12.5a, 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const start = setup({ at: server, grip: [...rigFor(server), "imp"] });
        let s = step(run(start, server), {
          type: "access_card",
          cardId: FLAGSHIP,
        });
        s = step(s, { type: "access_trash_with_virus", cardId: FLAGSHIP });
        expect(s.corp.discardPile).toEqual([FLAGSHIP]);
        expect(s.runner.credits).toBe(start.runner.credits);
        const { cards } = accessAll(toOffer(s));
        expectCardsOf(server, cards, 1);
      },
    );
  },
);

/** Use Political Operative for X=4 to trash Flagship. */
function operativeTrashesFlagship(s: GameState): GameState {
  const credits = s.runner.credits;
  s = step(s, {
    type: "use_paid_ability",
    cardId: POLOP,
    abilityId: "political-operative-trash",
  });
  s = step(s, { type: "choose_option", optionId: `po:${FLAGSHIP}` });
  expect(s.cards[FLAGSHIP]!.zone).toBe("corp:archives");
  expect(s.cards[POLOP]!.zone).toBe("runner:heap");
  expect(s.runner.credits).toBe(credits - 4);
  return s;
}

const operativeListed = (s: GameState): boolean =>
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === POLOP,
  );

/**
 * The Runner makes a successful run on HQ (Flagship is unrezzed or on R&D),
 * so that Political Operative may be installed ("Install only if you made a
 * successful run on HQ this turn"), then installs `ids`.
 */
function afterHqRun(s: GameState, ids: readonly string[]): GameState {
  s = accessAll(run(s, "hq")).s;
  for (const id of ids) s = runnerInstall(s, id);
  return s;
}

describe("Flagship trashed by Political Operative, not while it is accessed, does not persist (CR 9.12.5a, 7.4.2a)", () => {
  /** Legwork's run on HQ, where the Corp rezzes Flagship; `use` Political Operative or not. */
  function legworkRun(use: boolean): { s: GameState; cards: string[] } {
    let s = setup({
      at: "hq",
      rezzed: false,
      grip: ["political-operative", "legwork"],
      install: [],
    });
    s = afterHqRun(s, [POLOP]);
    s = act(s, {
      type: "play_event",
      cardId: "legwork-1",
      serverId: "hq",
    });
    s = walk(s, (x) => !!x.cards[FLAGSHIP]!.rezzed && operativeListed(x), {
      rez: [FLAGSHIP],
    });
    if (use) s = operativeTrashesFlagship(s);
    return accessAll(toOffer(s));
  }

  it("before the server is approached: the run is declared successful, and Legwork's 3 cards are accessed (CR 9.1.7, 7.4.2b)", () => {
    const { s, cards } = legworkRun(true);
    expect(anyOrder(cards)).toEqual(anyOrder([...CARDS.hq]));
    expect(s.run).toBeNull();
  });

  it("control: with Political Operative unused, 1 card of HQ and Flagship are accessed (CR 7.4.2b)", () => {
    const { cards } = legworkRun(false);
    expectCardsOf("hq", cards, 1);
    expect(cards).toHaveLength(2);
  });

  /**
   * The Runner, with the server's Interface, accesses Archangel first. "When
   * the Runner accesses this ice anywhere except in Archives, you may pay
   * 3[credit]. If you do, they encounter it." In that encounter the Runner
   * may use Political Operative. The Corp's trace adds Access to Globalsec
   * to the grip. Returns the state at the next offer.
   */
  function archangelFirst(
    server: Central,
    use: boolean,
    withAsh = false,
    rezzed = true,
  ): GameState {
    const cards = ["archangel-1", ...CARDS[server].slice(1)];
    let s = setup({
      at: server,
      // The first run on HQ must be successful.
      rezzed: false,
      [server]: cards,
      withAsh,
      grip: [
        "political-operative",
        INTERFACE[server].slice(0, -2),
        "access-to-globalsec",
      ],
      install: [],
      // 2 runs and 3 installs: one click more than a turn gives.
      clicks: 5,
    });
    // The first run accesses nothing it could meet Archangel with twice: it
    // declines, and the Corp declines Archangel.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run, { answer: () => "decline" });
    for (const id of [POLOP, INTERFACE[server], "access-to-globalsec-1"]) {
      s = runnerInstall(s, id);
    }
    s = run(s, server, { rez: rezzed ? [FLAGSHIP] : [] });
    expect(s.cards[FLAGSHIP]!.rezzed).toBe(rezzed);
    if (withAsh) expect(offers(s)).toContain(ASH);
    s =
      server === "hq"
        ? accessFromHq(s, "archangel-1")
        : step(s, { type: "access_card", cardId: "archangel-1" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    const corp = s.corp.credits;
    s = step(s, { type: "choose_option", optionId: "accept" });
    expect(s.corp.credits).toBe(corp - 3);
    s = walk(s, operativeListed);
    if (use) s = operativeTrashesFlagship(s);
    s = toOffer(s, {
      answer: (x) =>
        x.pendingChoice!.options.find((o) =>
          o.id.includes("access-to-globalsec-1"),
        )?.id,
    });
    expect(s.runner.hand).toEqual(["access-to-globalsec-1"]);
    return s;
  }

  it("HQ, in the middle of the breach, after 1 card: the rest of HQ can be accessed again, up to HQ Interface's 2 cards, and the first card not twice (CR 7.4.2a)", () => {
    const s = archangelFirst("hq", true);
    expect(offers(s)).toEqual([HQ_RANDOM]);
    const second = access(s, HQ_RANDOM);
    expect(CARDS.hq.slice(1)).toContain(second.card);
    expect(offers(second.s)).toEqual([]);
    expect(second.s.run).toBeNull();
  });

  it("R&D, in the middle of the breach, after the top card: the second card of R&D is next, and the top card is not accessed twice (CR 7.4.2a, 7.3.4)", () => {
    const s = archangelFirst("rd", true);
    expect(offers(s)).toEqual([CARDS.rd[1]]);
    expect(refused(s, "archangel-1")).toBe(true);
    const second = access(s, CARDS.rd[1]);
    expect(offers(second.s)).toEqual([]);
    expect(second.s.corp.deck.slice(0, 3)).toEqual([
      "archangel-1",
      ...CARDS.rd.slice(1),
    ]);
  });

  it.skip.each(CENTRALS)(
    "%s, in the middle of the breach, after 1 card: another upgrade in the root becomes a candidate too (filed, area 11, CR 7.4.2a)",
    (server) => {
      const s = archangelFirst(server, true, true);
      expect(anyOrder(offers(s))).toEqual(anyOrder([nextOf(server, 1), ASH]));
      const { cards } = accessAll(s);
      expect(cards).toHaveLength(2);
      expect(cards).toContain(ASH);
    },
  );

  it.each(CENTRALS)(
    "control, %s: with Flagship never rezzed, the next card of the server and both upgrades are offered after Archangel (CR 9.1.7, 7.3.4)",
    (server) => {
      const s = archangelFirst(server, false, true, false);
      expect(anyOrder(offers(s))).toEqual(
        anyOrder([nextOf(server, 1), ASH, FLAGSHIP]),
      );
    },
  );

  for (const server of CENTRALS) {
    it.skipIf(server === "rd")(
      `control, ${server}: with Political Operative unused, only Flagship is offered after Archangel (CR 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const s = archangelFirst(server, false, true);
        expect(offers(s)).toEqual([FLAGSHIP]);
        expect(accessAll(s).cards).toEqual([FLAGSHIP]);
      },
    );
  }
});

describe("Flagship derezzed is inactive, so it limits nothing (CR 9.1.7, 7.4.2b)", () => {
  /** The Corp rezzes Flagship during the run; the Runner may use Councilman. */
  function councilmanRun(server: Central, use: boolean): GameState {
    const start = setup({
      at: server,
      rezzed: false,
      grip: [...rigFor(server), "councilman", "desperado"],
    });
    const s = run(start, server, {
      rez: [FLAGSHIP],
      answer: () => (use ? "cm:accept" : "cm:decline"),
    });
    // Councilman: "pay credits equal to its rez cost". Desperado: 1[credit]
    // for a successful run.
    expect(s.runner.credits).toBe(start.runner.credits + (use ? -3 + 1 : 0));
    expect(s.cards[FLAGSHIP]!.rezzed).toBe(!use);
    expect(s.cards["councilman-1"]!.zone).toBe(
      use ? "runner:heap" : "runner:installed",
    );
    return s;
  }

  it.each(CENTRALS)(
    "%s: derezzed with Councilman during the run, the run is successful and 2 cards of the server and Flagship are accessed (CR 9.1.7, 7.4.2b)",
    (server) => {
      const { cards } = accessAll(councilmanRun(server, true));
      expectCardsOf(server, cards, 2);
      expect(cards).toHaveLength(3);
    },
  );

  for (const server of CENTRALS) {
    it.skipIf(server === "rd")(
      `control, ${server}: with Councilman declined, 1 card of the server and Flagship are accessed (CR 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const { cards } = accessAll(councilmanRun(server, false));
        expectCardsOf(server, cards, 1);
        expect(cards).toHaveLength(2);
      },
    );
  }

  /** A successful run on HQ, where Maglectric Rapid may derez Flagship on R&D; then a run on R&D. */
  function rapidThenRd(use: boolean, rezAgain: boolean): string[] {
    let s = setup({
      at: "rd",
      grip: ["maglectric-rapid-748-mod", "r-d-interface"],
    });
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run, {
      answer: (x) => {
        expect(x.pendingChoice!.chooser).toBe("runner");
        const options = x.pendingChoice!.options.map((o) => o.id);
        return use
          ? (options.find((id) => id.includes(FLAGSHIP)) ??
              options.find((id) => id === "trash-derez"))
          : options.find((id) => id === "decline");
      },
    });
    expect(s.cards[FLAGSHIP]!.rezzed).toBe(!use);
    return accessAll(run(s, "rd", { rez: rezAgain ? [FLAGSHIP] : [] })).cards;
  }

  it("derezzed with Maglectric Rapid from a run on HQ, Flagship does not limit the next run on R&D: 2 cards and Flagship (CR 9.1.7, 7.4.2b)", () => {
    const cards = rapidThenRd(true, false);
    expectCardsOf("rd", cards, 2);
    expect(cards).toHaveLength(3);
  });

  it.skip("derezzed with Maglectric Rapid and rezzed again during the run on R&D, Flagship limits that run: 1 card and Flagship (filed, area 11, CR 9.1.7, 7.4.2b)", () => {
    const cards = rapidThenRd(true, true);
    expectCardsOf("rd", cards, 1);
    expect(cards).toHaveLength(2);
  });

  it.skip("control: with Maglectric Rapid declined, the run on R&D gives 1 card and Flagship (filed, area 11, CR 7.4.2b)", () => {
    const cards = rapidThenRd(false, false);
    expectCardsOf("rd", cards, 1);
    expect(cards).toHaveLength(2);
  });
});
