/**
 * What each "instead of breaching" card does, amount by amount
 * (TL-survivors-3a), from the Comprehensive Rules and the printed text alone.
 * The behaviour the cards share is in tl-survivors-3a-breach-instead.test.ts.
 *
 * - Retrieval Run: "you may install 1 program from your heap, ignoring all
 *   costs." Indexing: "you may look at the top 5 cards of R&D and arrange
 *   them in any order." Record Reconstructor: "Whenever you make a successful
 *   run on Archives, instead of breaching Archives, you may add 1 faceup card
 *   from Archives to the top of R&D."
 * - Account Siphon: "you may force the Corp to lose up to 5[credit], then you
 *   gain 2[credit] for each credit lost and take 2 tags." Vamp: "you may
 *   spend X[credit]. If you do, the Corp loses X[credit]. If you spent
 *   credits, take 1 tag."
 * - Escher: "rearrange any number of ice protecting all servers. (Do not rez
 *   or derez any ice or change the number of ice protecting any server.)"
 *   Exploratory Romp: "remove up to 3 advancement counters from 1 card in the
 *   root of or protecting the attacked server."
 * - Expert Schedule Analyzer: "you may reveal all cards in HQ."
 * - CR 1.2.4: as much of an instruction as possible is carried out. CR 8.3.1a:
 *   arranging 1 or fewer cards does nothing. CR 8.3.3, 8.3.3a: arranging a
 *   deck is secret from its owner. CR 1.21.2, 1.21.3: a look is private, a
 *   reveal shows the cards to all players.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). Credits are
 * set to 20, or to the amount a test names, since how the players got them is
 * not what the tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { anyOrder } from "../../helpers/choices.js";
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
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

interface Hands {
  hq?: readonly string[];
  /** Top first. */
  rd?: readonly string[];
  grip?: readonly string[];
}

/**
 * The Corp's first action of turn 1 with exactly these cards in HQ, R&D and
 * the grip, ids `<card>-<n>`, 20 credits each. The Syndicate has no ability.
 */
function start({ hq = [], rd = [], grip = [] }: Hands): GameState {
  const s = newGame({ corpIdentity: "the-syndicate-profit-over-principle" });
  const deal = (
    zone: "corp:hq" | "corp:rd" | "runner:grip",
    ids: readonly string[],
  ) =>
    setZone(
      s,
      zone,
      ids.map((d) => putCard(s, d, zone).id),
    );
  deal("corp:hq", hq);
  deal("corp:rd", rd);
  deal("runner:grip", grip);
  s.corp.credits = 20;
  s.runner.credits = 20;
  return s;
}

const choose = (s: GameState, optionId: string): GameState =>
  act(s, { type: "choose_option", optionId });

const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** Play a run event and walk to its choice, or to the end of the run. */
const runWith = (s: GameState, cardId: string, serverId: ServerId): GameState =>
  passRun(act(s, { type: "play_event", cardId, serverId }));

const run = (s: GameState, serverId: ServerId): GameState =>
  passRun(act(s, { type: "basic_run", serverId }));

/** The run is over, nothing is left to choose, and the Runner may act. */
function over(s: GameState): GameState {
  if (s.run) s = passRun(s);
  expect(s.run).toBeNull();
  expect(optionIds(s)).toEqual([]);
  s = toRunnerAction(s);
  expect(s.runner.clicks).toBeGreaterThan(0);
  return s;
}

/** Every state the Runner can bring about by answering the open choices. */
function outcomes(s: GameState): GameState[] {
  if (!s.pendingChoice) return [s];
  return optionIds(s).flatMap((id) => outcomes(choose(s, id)));
}

const defIds = (s: GameState, ids: readonly string[]) =>
  ids.map((id) => s.cards[id]!.defId);

describe("Retrieval Run (CR 6.7.4c, 1.2.4)", () => {
  /** The Runner's turn 2, `discarded` put in the heap at hand size. */
  const heapOf = (discarded: readonly string[]): GameState => {
    let s = start({
      hq: ["enigma"],
      rd: ["hedge-fund", "vanilla", "vanilla"],
      grip: ["retrieval-run", ...Array<string>(4).fill("diesel"), ...discarded],
    });
    s = toRunnerAction(endTurn(endTurn(endTurn(s))));
    expect(defIds(s, s.runner.discardPile).sort()).toEqual(
      [...discarded].sort(),
    );
    return s;
  };

  it("the heap holds two programs, a hardware, a resource and an event: only the two programs may be installed (CR 1.2.1)", () => {
    const s = runWith(
      heapOf([
        "corroder",
        "desperado",
        "gang-sign",
        "sure-gamble",
        "morning-star",
      ]),
      "retrieval-run-1",
      "archives",
    );
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["breach", "install:corroder-1", "install:morning-star-1"]),
    );
  });

  it("the heap holds no program: no card is offered to install, and the Runner can breach Archives (CR 1.2.1, 6.9.5b)", () => {
    const before = heapOf(["desperado", "gang-sign", "sure-gamble"]);
    let s = runWith(before, "retrieval-run-1", "archives");
    expect(optionIds(s).filter((id) => id.startsWith("install"))).toEqual([]);
    if (s.pendingChoice) s = choose(s, "breach");
    s = over(s);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual([
      ...before.runner.discardPile,
      "retrieval-run-1",
    ]);
  });

  it("the heap is empty: Retrieval Run itself is not offered, and the Runner can breach Archives (CR 1.2.1, 6.9.5b)", () => {
    let s = runWith(heapOf([]), "retrieval-run-1", "archives");
    expect(optionIds(s).filter((id) => id.startsWith("install"))).toEqual([]);
    if (s.pendingChoice) s = choose(s, "breach");
    s = over(s);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual(["retrieval-run-1"]);
  });

  it("all costs are ignored: a Runner with 0 credits installs Morning Star, which costs 8 (CR 1.2.1)", () => {
    const before = heapOf(["morning-star"]);
    // Exactly Retrieval Run's play cost.
    before.runner.credits = 3;
    let s = runWith(before, "retrieval-run-1", "archives");
    expect(s.runner.credits).toBe(0);
    s = over(choose(s, "install:morning-star-1"));
    expect(s.runner.installed).toEqual(["morning-star-1"]);
    expect(s.runner.credits).toBe(0);
    expect(s.runner.clicks).toBe(before.runner.clicks - 1);
  });
});

describe("Indexing (CR 1.21.2, 8.3.1a, 8.3.3)", () => {
  const RD = ["enigma", "vanilla", "pad-campaign", "hostile-takeover"];
  const TITLES = ["Enigma", "Vanilla", "PAD Campaign", "Hostile Takeover"];
  /** The Runner's turn 1, `rd` in R&D, Indexing's choice open. */
  const at = (rd: readonly string[]): GameState =>
    runWith(
      endTurn(start({ hq: ["hedge-fund"], rd, grip: ["indexing"] })),
      "indexing-1",
      "rd",
    );

  it("R&D holds 4 cards: the Runner sees and arranges all 4, first placed on top, and R&D still holds 4 (CR 1.2.4, 8.3.3)", () => {
    let s = choose(at(RD), "arrange");
    const order = [2, 0, 3, 1];
    for (const i of order) {
      if (s.pendingChoice) s = choose(s, `rd-arrange:${RD[i]!}-1`);
    }
    s = over(s);
    expect(defIds(s, s.corp.deck)).toEqual(order.map((i) => RD[i]!));
    expect(s.runner.scoreArea).toEqual([]);
    const look = engineIdView(s, "runner").looks.at(-1)!;
    expect(look.sourceTitle).toBe("Indexing");
    expect(anyOrder(look.cards.map((c) => c.title))).toEqual(anyOrder(TITLES));
  });

  it.each(["corp", "spectator"] as Viewer[])(
    "the %s seat sees no face and no order while the Runner looks and arranges, nor after (CR 1.21.2, 8.3.3a, 10.2.2a)",
    (viewer) => {
      const hidden = (s: GameState) => {
        const view = engineIdView(s, viewer);
        expect(view.looks).toEqual([]);
        const json = JSON.stringify(view);
        const known = [...RD.map((d) => `${d}-1`), ...s.corp.deck, ...TITLES];
        expect(known.filter((x) => json.includes(`"${x}"`))).toEqual([]);
        expect(TITLES.filter((x) => json.includes(x))).toEqual([]);
      };
      let s = choose(at(RD), "arrange");
      hidden(s);
      for (const i of [2, 0, 3, 1]) {
        if (s.pendingChoice) s = choose(s, `rd-arrange:${RD[i]!}-1`);
        hidden(s);
      }
      hidden(over(s));
    },
  );

  it("R&D holds 1 card: the Runner may look at it instead of breaching; it is not accessed and stays (CR 1.2.4, 8.3.1a)", () => {
    let s = at(["hostile-takeover"]);
    s = over(outcomes(choose(s, "arrange"))[0]!);
    expect(defIds(s, s.corp.deck)).toEqual(["hostile-takeover"]);
    expect(s.runner.scoreArea).toEqual([]);
    expect(
      engineIdView(s, "runner")
        .looks.at(-1)
        ?.cards.map((c) => c.title),
    ).toEqual(["Hostile Takeover"]);
    expect(engineIdView(s, "corp").looks).toEqual([]);
  });

  it("R&D is empty: whatever the Runner chooses, nothing is accessed, the Corp has not lost, and play goes on (CR 1.2.4, 8.3.1a)", () => {
    const ends = outcomes(at([]));
    expect(ends.length).toBeGreaterThan(0);
    for (const end of ends) {
      const s = over(end);
      expect(s.corp.deck).toEqual([]);
      expect(s.runner.scoreArea).toEqual([]);
      expect(s.done).toBeFalsy();
      expect(engineIdView(s, "runner").looks).toEqual([]);
    }
  });
});

describe("Record Reconstructor (CR 1.2.1, 6.7.4)", () => {
  /** The Runner's turn 1, Record Reconstructor installed. */
  const ready = (played: readonly string[]): GameState => {
    let s = start({
      // The sixth card is discarded facedown at the end of the turn.
      hq: [...played, ...Array<string>(5).fill("enigma"), "offworld-office"],
      rd: ["hostile-takeover", "vanilla"],
      grip: ["record-reconstructor"],
    });
    for (const id of played) s = play(s, `${id}-1`);
    s = runnerInstall(endTurn(s), "record-reconstructor-1");
    expect(s.cards["offworld-office-1"]).toMatchObject({
      zone: "corp:archives",
      faceup: false,
    });
    return s;
  };

  it("only a facedown card in Archives: no card is offered, and the Runner breaches Archives (CR 1.2.1, 6.9.5b)", () => {
    const before = ready([]);
    let s = run(before, "archives");
    expect(optionIds(s).filter((id) => id !== "breach")).toEqual([]);
    if (s.pendingChoice) s = choose(s, "breach");
    s = over(s);
    expect(s.runner.scoreArea).toEqual(["offworld-office-1"]);
    expect(s.corp.deck).toEqual(before.corp.deck);
  });

  it("control: with Beanstalk Royalties faceup beside it, that card and not the facedown one is offered (CR 1.2.1)", () => {
    const s = run(ready(["beanstalk-royalties"]), "archives");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["breach", "rd-top:beanstalk-royalties-1"]),
    );
  });

  it.each([
    ["rd", "hostile-takeover-1"],
    ["hq", null],
  ] as const)(
    "a successful run on %s: no choice, a normal breach, and Archives is unchanged (CR 6.9.5a, 6.9.5b)",
    (server, stolen) => {
      const before = ready(["beanstalk-royalties"]);
      const s = over(run(before, server));
      expect(s.runner.scoreArea).toEqual(stolen ? [stolen] : []);
      expect(s.corp.discardPile).toEqual(before.corp.discardPile);
      expect(s.corp.deck).toEqual(
        before.corp.deck.filter((id) => id !== stolen),
      );
    },
  );
});

describe("Account Siphon (CR 1.2.4, 6.7.4c)", () => {
  /** Account Siphon's choice, the Corp with `credits`, the Runner with 4. */
  const at = (credits: number): GameState => {
    const s = endTurn(
      start({
        hq: ["offworld-office"],
        rd: ["enigma"],
        grip: ["account-siphon"],
      }),
    );
    s.corp.credits = credits;
    s.runner.credits = 4;
    return runWith(s, "account-siphon-1", "hq");
  };

  it.each([
    [0, 0],
    [3, 3],
    [5, 5],
    [9, 5],
  ])(
    "the Corp has %i credits: the Runner may make them lose any amount up to %i, gains 2 for each credit lost, and takes exactly 2 tags (CR 1.2.4)",
    (credits, most) => {
      const s = at(credits);
      const amounts = Array.from({ length: most + 1 }, (_, n) => n);
      expect(anyOrder(optionIds(s))).toEqual(
        anyOrder(["breach", ...amounts.map((n) => `siphon:${n}`)]),
      );
      for (const n of amounts) {
        const end = over(choose(s, `siphon:${n}`));
        expect([n, end.corp.credits]).toEqual([n, credits - n]);
        expect([n, end.runner.credits]).toEqual([n, 4 + 2 * n]);
        expect([n, end.runner.tags]).toEqual([n, 2]);
        expect(end.runner.scoreArea).toEqual([]);
      }
    },
  );
});

describe("Vamp (CR 1.2.4, 6.7.4c)", () => {
  const at = (corp: number, runner: number): GameState => {
    const s = endTurn(
      start({ hq: ["offworld-office"], rd: ["enigma"], grip: ["vamp"] }),
    );
    s.corp.credits = corp;
    s.runner.credits = runner;
    return runWith(s, "vamp-1", "hq");
  };

  it.each([
    [0, "no credits spent, so no tag", 4, 0],
    [2, "less than the Corp has", 2, 1],
    [4, "all the Corp has", 0, 1],
    [6, "more than the Corp has, which loses only 4", 0, 1],
  ])("X = %i, %s (CR 1.2.1, 1.2.4)", (x, _what, corpLeft, tags) => {
    const s = over(choose(at(4, 6), `vamp:${x}`));
    expect(s.corp.credits).toBe(corpLeft);
    expect(s.runner.credits).toBe(6 - x);
    expect(s.runner.tags).toBe(tags);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).toEqual(["offworld-office-1"]);
  });

  it.each([0, 3])(
    "a Runner with %i credits may choose no higher X, though the Corp has 9 (CR 1.2.1)",
    (credits) => {
      expect(anyOrder(optionIds(at(9, credits)))).toEqual(
        anyOrder([
          "breach",
          ...Array.from({ length: credits + 1 }, (_, n) => `vamp:${n}`),
        ]),
      );
    },
  );
});

describe("Escher (CR 8.3.2, 8.8.3a)", () => {
  /**
   * The Runner's turn 2. Outermost first: Vanilla and Quandary protect HQ,
   * Ice Wall (rezzed, advanced twice) R&D, Enigma Archives, Wall of Static a
   * remote server. Escher's run is at its choice.
   */
  const at = (): { before: GameState; s: GameState } => {
    let s = start({
      hq: [
        "ice-wall",
        "quandary",
        "enigma",
        "vanilla",
        "wall-of-static",
        "offworld-office",
      ],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["escher"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "quandary-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = toRunnerAction(endTurn(s));
    // Ice Wall is rezzed as the Runner approaches it, and ends the run.
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = passRun(rez(s, "ice-wall-1"));
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = corpInstall(s, "wall-of-static-1", "new");
    s = advance(s, "ice-wall-1");
    s = toRunnerAction(endTurn(s));
    s = toCorpAction(endTurn(s));
    s = advance(s, "ice-wall-1");
    const before = toRunnerAction(endTurn(s));
    expect(before.servers.hq.ice).toEqual(["vanilla-1", "quandary-1"]);
    return { before, s: runWith(before, "escher-1", "hq") };
  };
  const ice = (s: GameState) =>
    Object.fromEntries(
      Object.entries(s.servers).map(([id, server]) => [id, server!.ice]),
    );
  const unchanged = (before: GameState, s: GameState) => {
    expect(s.cards["ice-wall-1"]).toMatchObject({
      rezzed: true,
      advancementCounters: 2,
    });
    for (const id of [
      "vanilla-1",
      "quandary-1",
      "enigma-1",
      "wall-of-static-1",
    ]) {
      expect([id, s.cards[id]!.rezzed]).toEqual([id, false]);
    }
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(s.corp.credits).toBe(before.corp.credits);
  };

  it("the Runner moves every piece of ice between HQ, R&D, Archives and a remote: each server keeps its number of ice, and rezzed state and counters go with the ice (CR 8.3.2)", () => {
    const { before, s: opened } = at();
    const remote = Object.keys(before.servers).find((id) =>
      id.startsWith("remote"),
    )!;
    const target: Record<string, string[]> = {
      hq: ["ice-wall-1", "enigma-1"],
      rd: ["wall-of-static-1"],
      archives: ["quandary-1"],
      [remote]: ["vanilla-1"],
    };
    let s = opened;
    for (let i = 0; s.pendingChoice && i < 10; i++) {
      expect(s.pendingChoice.chooser).toBe("runner");
      const wanted = optionIds(s).find((id) => {
        const [, server, index, card] = id.split(":");
        return target[server!]?.[Number(index)] === card;
      });
      s = choose(s, wanted ?? "arrange:keep-rest");
    }
    s = over(s);
    expect(ice(s)).toEqual(target);
    unchanged(before, s);
  });

  it("the Runner rearranges nothing: all ice stays, and HQ is still not breached (CR 9.9.8)", () => {
    const { before, s: opened } = at();
    const s = over(choose(opened, "arrange:keep-rest"));
    expect(ice(s)).toEqual(ice(before));
    unchanged(before, s);
  });

  it("the choice does not tell the Runner what the unrezzed ice is (CR 10.2.2a)", () => {
    const { s } = at();
    const labels = s.pendingChoice!.options.map((o) => o.label).join(" | ");
    expect(labels).toMatch(/Ice Wall/);
    expect(labels).not.toMatch(/Vanilla|Quandary|Enigma|Wall of Static/);
  });
});

describe("Exploratory Romp (CR 1.2.1, 1.2.4, 9.9.8)", () => {
  /**
   * The Runner's action, advanced over the Corp's turns: in Remote A an
   * Offworld Office with 5 counters behind an Ice Wall with 2, and in Remote B
   * an Offworld Office with 1. HQ holds a third.
   */
  const board = (advanced = true): { s: GameState; a: ServerId } => {
    let s = start({
      hq: ["offworld-office", "offworld-office", "ice-wall", "offworld-office"],
      rd: Array<string>(5).fill("hedge-fund"),
      grip: ["exploratory-romp"],
    });
    s = corpInstall(s, "offworld-office-1", "new");
    const a = serverOf(s, "offworld-office-1") as ServerId;
    s = corpInstall(s, "ice-wall-1", { ice: a });
    s = corpInstall(s, "offworld-office-2", "new");
    const turns = advanced
      ? [
          ["offworld-office-1", "offworld-office-1", "offworld-office-1"],
          ["offworld-office-1", "offworld-office-1", "ice-wall-1"],
          ["ice-wall-1", "offworld-office-2"],
        ]
      : [["offworld-office-2"]];
    for (const turn of turns) {
      s = toCorpAction(endTurn(s));
      for (const id of turn) s = advance(s, id);
    }
    return { s: toRunnerAction(endTurn(s)), a };
  };
  const counters = (s: GameState) =>
    ["offworld-office-1", "ice-wall-1", "offworld-office-2"].map(
      (id) => s.cards[id]!.advancementCounters ?? 0,
    );
  /** Every result other than a breach (that one is its own test's matter). */
  const results = (s: GameState): number[][] => {
    const effect = optionIds(s).filter((id) => id !== "breach");
    const ends = effect.flatMap((id) => outcomes(choose(s, id)));
    for (const end of ends) expect(over(end).runner.scoreArea).toEqual([]);
    return ends.map(counters);
  };

  it("control: all 3 counters can be taken from the card with 5 in the root, or both from the ice with 2 (CR 1.2.4)", () => {
    const { s, a } = board();
    expect(counters(s)).toEqual([5, 2, 1]);
    const seen = results(runWith(s, "exploratory-romp-1", a));
    expect(seen).toContainEqual([2, 2, 1]);
    expect(seen).toContainEqual([5, 0, 1]);
  });

  it("no result removes more than 3 counters, counters from two cards, or a counter from a card of another server (CR 1.2.1)", () => {
    const { s, a } = board();
    const seen = results(runWith(s, "exploratory-romp-1", a));
    expect(seen.length).toBeGreaterThan(0);
    for (const [office, wall, other] of seen) {
      expect(other).toBe(1);
      expect(office).toBeGreaterThanOrEqual(2);
      expect(office === 5 || wall === 2).toBe(true);
    }
  });

  it.skip("'up to 3': the Runner may remove only 1 or 2 counters from the card with 5, or 1 from the ice with 2 (filed, area 11, CR 1.2.1)", () => {
    const { s, a } = board();
    const seen = results(runWith(s, "exploratory-romp-1", a));
    expect(seen).toContainEqual([4, 2, 1]);
    expect(seen).toContainEqual([3, 2, 1]);
    expect(seen).toContainEqual([5, 1, 1]);
  });

  it.skip("no card of the attacked server is advanced: nothing is removed, and the server is still not breached (filed, area 11, CR 1.2.4, 9.9.8)", () => {
    const { s, a } = board(false);
    expect(counters(s)).toEqual([0, 0, 1]);
    const ends = outcomes(runWith(s, "exploratory-romp-1", a));
    for (const end of ends) {
      const after = over(end);
      expect(after.runner.scoreArea).toEqual([]);
      expect(counters(after)).toEqual([0, 0, 1]);
      expect(after.cards["exploratory-romp-1"]!.zone).toBe("runner:heap");
    }
  });
});

describe("Expert Schedule Analyzer (CR 1.21.3, 6.7.4c)", () => {
  const HQ = ["offworld-office", "hedge-fund", "pad-campaign", "hedge-fund"];
  const TITLES = [
    "Offworld Office",
    "Hedge Fund",
    "PAD Campaign",
    "Hedge Fund",
  ];
  const ready = (hq: readonly string[]): GameState =>
    runnerInstall(
      endTurn(
        start({ hq, rd: ["enigma"], grip: ["expert-schedule-analyzer"] }),
      ),
      "expert-schedule-analyzer-1",
    );
  const analyze = (s: GameState): GameState => {
    const run = legalActions(toRunnerAction(s)).find(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === "expert-schedule-analyzer-1",
    )!;
    return passRun(act(s, run));
  };

  it("every card in HQ is revealed to all seats, none is accessed or stolen, and HQ is unchanged (CR 1.21.3)", () => {
    const before = ready(HQ);
    const s = over(choose(analyze(before), "reveal"));
    for (const viewer of ["runner", "corp", "spectator"] as Viewer[]) {
      const { reveals } = engineIdView(s, viewer);
      expect(reveals).toHaveLength(1);
      expect(reveals[0]).toMatchObject({ by: "corp", revealedBy: "runner" });
      expect(anyOrder(reveals[0]!.cards.map((c) => c.title))).toEqual(
        anyOrder(TITLES),
      );
    }
    expect(s.corp.hand).toEqual(before.corp.hand);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.clicks).toBe(toRunnerAction(before).runner.clicks - 1);
  });

  it("HQ is empty: whatever the Runner chooses, no card is revealed and play goes on (CR 1.2.4)", () => {
    const ends = outcomes(analyze(ready([])));
    expect(ends.length).toBeGreaterThan(0);
    for (const end of ends) {
      const s = over(end);
      const { reveals } = engineIdView(s, "runner");
      expect(reveals.flatMap((r) => r.cards)).toEqual([]);
      expect(s.runner.scoreArea).toEqual([]);
    }
  });

  it("control: a basic run on HQ offers no reveal and breaches HQ (CR 6.7.4, 6.9.5b)", () => {
    const s = over(run(ready(["offworld-office"]), "hq"));
    expect(s.runner.scoreArea).toEqual(["offworld-office-1"]);
    expect(engineIdView(s, "runner").reveals).toEqual([]);
  });
});
