/**
 * What an ability counts, and when: situations the area 15 audit noticed and
 * had not tested, written from the rules and the printed text alone.
 *
 * - CR 9.3.2b, 9.6.5b: "the first time each turn" is about the turn, so an
 *   event that happened while the ability was lost still was the first.
 * - CR 9.6.14d, 10.13.2: an ability resolved again counts what it counted when
 *   the agenda was scored.
 * - CR 9.12.2b: a quantity in an effect is worked out as it resolves.
 * - CR 7.3.5b: "access additional cards" is about a breach, so it adds nothing
 *   when the breach is replaced.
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
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  play,
  runnerInstall,
  score,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { walk } from "../../helpers/walk.js";
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import { addBreakerStrengthBoostThisTurn } from "../../../src/state/continuous/lingeringEffects.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { effectiveBreakerStrength } from "../../../src/index.js";
import { placeMark } from "../../../src/state/keywordsAndCredits/keywords.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const hedgeFunds = (n: number) => Array<string>(n).fill("hedge-fund");

describe("Esâ Afontov counts the turn's first core damage, even while the identity's abilities are lost (CR 9.3.2b, 9.6.5b)", () => {
  /** The Corp's second turn, with Cerebral Static in play or not. */
  function corpTurn(cerebralStatic: boolean): GameState {
    let s = newGame({
      runnerIdentity: "esa-afontov-eco-insurrectionist",
      hq: ["cerebral-static", "scarcity-of-resources", "hypoxia", "hypoxia"],
      rd: hedgeFunds(10),
      grip: Array<string>(5).fill("sure-gamble"),
      stack: Array<string>(10).fill("sure-gamble"),
    });
    if (cerebralStatic) s = play(s, "cerebral-static-1");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s.runner.tags = 1; // Hypoxia needs a tagged Runner.
    s.corp.credits = 10;
    return s;
  }

  it("the first core damage is suffered under Cerebral Static, and the second, after another current ends it, offers nothing", () => {
    let s = play(corpTurn(true), "hypoxia-1");
    expect(s.runner.coreDamage).toBe(1);
    expect(s.pendingChoice).toBeFalsy();
    s = play(s, "scarcity-of-resources-1");
    expect(s.cards["cerebral-static-1"]!.zone).toBe("corp:archives");
    s = play(s, "hypoxia-2");
    expect(s.runner.coreDamage).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
  });

  it("control: without Cerebral Static, the first core damage offers the draw and sabotage and the second does not", () => {
    let s = play(corpTurn(false), "hypoxia-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = declineOffer(s);
    s = play(s, "scarcity-of-resources-1");
    s = play(s, "hypoxia-2");
    expect(s.runner.coreDamage).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
  });

  it("control: when Cerebral Static ends before the turn's first core damage, that damage is offered", () => {
    let s = play(corpTurn(true), "scarcity-of-resources-1");
    s = play(s, "hypoxia-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(
      "draw-sabotage",
    );
  });
});

describe("24/7 News Cycle resolves Dividends again with the same excess (CR 9.6.14d, 10.13.2)", () => {
  it.each([
    [3, 0, 0],
    [4, 1, 2],
    [5, 2, 4],
  ])(
    "Off the Books scored with %i advancement counters has %i agenda counters, and %i after 24/7 News Cycle",
    (counters, once, twice) => {
      let s = newGame({
        corpIdentity: "nbn-making-news",
        hq: ["hostile-takeover", "off-the-books", "24-7-news-cycle"],
        rd: hedgeFunds(30),
      });
      s = toCorpAction(installAndScore(s, "hostile-takeover-1"));
      s = corpInstall(s, "off-the-books-1", "new");
      while (
        (s.cards["off-the-books-1"]!.advancementCounters ?? 0) < counters
      ) {
        s.corp.credits = 20;
        s =
          s.corp.clicks > 0
            ? advance(s, "off-the-books-1")
            : toCorpAction(endTurn(s));
      }
      s = score(s, "off-the-books-1");
      const hosted = () => s.cards["off-the-books-1"]!.agendaCounters ?? 0;
      expect(hosted()).toBe(once);
      // A click to play it: which turn it is does not matter here.
      s.corp.clicks = Math.max(1, s.corp.clicks);
      s = play(s, "24-7-news-cycle-1");
      // The Corp forfeits Hostile Takeover, then picks Off the Books.
      for (const wanted of ["hostile-takeover-1", "off-the-books-1"]) {
        const option = s.pendingChoice?.options.find((o) =>
          o.id.includes(wanted),
        );
        if (option) {
          s = act(s, { type: "choose_option", optionId: option.id });
        }
      }
      expect(s.pendingChoice).toBeFalsy();
      expect(s.corp.scoreArea).toEqual(["off-the-books-1"]);
      expect(hosted()).toBe(twice);
    },
  );
});

describe("Virtuoso's additional access is for a breach of HQ (CR 7.3.5b)", () => {
  /** Pinhole Threading on HQ, the mark: how many cards the Runner accesses in the remote. */
  function pinhole(virtuoso: boolean): string[] {
    let s = newGame({
      hq: ["pad-campaign", "manegarm-skunkworks", ...hedgeFunds(4)],
      rd: hedgeFunds(10),
      grip: ["virtuoso", "pinhole-threading"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "manegarm-skunkworks-1", {
      root: serverOf(s, "pad-campaign-1"),
    });
    s = toRunnerAction(endTurn(s));
    if (virtuoso) s = runnerInstall(s, "virtuoso-1");
    placeMark(s, "hq", virtuoso ? "virtuoso-1" : s.runner.identityId);
    s = act(s, {
      type: "play_event",
      cardId: "pinhole-threading-1",
      serverId: "hq",
    });
    const accessed = new Set<string>();
    walk(s, (x) => !x.run && !x.pendingChoice, {
      answer: (x) => {
        const options = x.pendingChoice!.options;
        return (
          options.find((o) => o.id.includes("pad-campaign")) ?? options[0]!
        ).id;
      },
      record: (x) => {
        const id = x.run?.accessingCardId;
        if (id) accessed.add(id);
      },
    });
    return [...accessed];
  }

  it("Pinhole Threading replaces the breach of HQ, so with Virtuoso the Runner still accesses 1 card", () => {
    expect(pinhole(true)).toEqual(["pad-campaign-1"]);
    expect(pinhole(false)).toEqual(["pad-campaign-1"]);
  });
});

describe("Security Chip's icebreaker has +1 strength for each link the Runner has, as it changes during the run (CR 9.10.1, 1.2.1)", () => {
  /** A run on HQ with 2 link and Corroder chosen for Security Chip. */
  function chipped(links = true, ...current: string[]): GameState {
    let s = newGame({
      runnerIdentity: "the-catalyst-convention-breaker",
      hq: hedgeFunds(3),
      grip: [
        "security-chip",
        "corroder",
        "rabbit-hole",
        "dyson-mem-chip",
        ...current,
      ],
      stack: Array<string>(8).fill("sure-gamble"),
    });
    s = endTurn(s);
    s.runner.credits = 20;
    s.runner.clicks = 6;
    s = runnerInstall(s, "corroder-1");
    for (const id of current)
      s = toRunnerAction(act(s, { type: "play_event", cardId: `${id}-1` }));
    if (links) {
      s = runnerInstall(s, "dyson-mem-chip-1");
      s = runnerInstall(s, "rabbit-hole-1");
      s = takeOffer(s, "do-not-search");
    }
    s = runnerInstall(s, "security-chip-1");
    expect(runnerLink(s)).toBe(links ? 2 : 0);
    s = walk(act(s, { type: "basic_run", serverId: "hq" }), (now) =>
      legalActions(now).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "security-chip-1",
      ),
    );
    s = act(
      s,
      legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "security-chip-1",
      )!,
    );
    return takeOffer(s, "sc:corroder-1");
  }

  it("with no link it increases nothing, so System Seizure still waits for the turn's first increase (CR 9.9.5a)", () => {
    const none = chipped(false, "system-seizure");
    expect(effectiveBreakerStrength(none, "corroder-1")).toBe(2);
    expect(none.turn.systemSeizureFiredThisTurn ?? false).toBe(false);
    // With link, Security Chip itself is the turn's first increase.
    const two = chipped(true, "system-seizure");
    expect(two.turn.systemSeizureFiredThisTurn).toBe(true);
  });

  it("losing a link later in the run lowers it, and the run's end ends it", () => {
    const s = chipped();
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(4);
    trashCard(s, "rabbit-hole-1", { by: null });
    expect(runnerLink(s)).toBe(1);
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(3);
    const over = walk(s, (now) => !now.run);
    expect(effectiveBreakerStrength(over, "corroder-1")).toBe(2);
  });
});

describe("Gebrselassie on the icebreaker changes how long the strength lasts, not how it is counted (CR 9.9.9a)", () => {
  /** A run on HQ with Gebrselassie on Corroder, and `source`'s strength given to it. */
  function boosted(
    source: string,
    option: string,
    more: string[],
    beforeIt: (s: GameState) => void = () => {},
  ): GameState {
    let s = newGame({
      runnerIdentity: "the-catalyst-convention-breaker",
      hq: hedgeFunds(3),
      grip: [source, "corroder", "gebrselassie", ...more],
      stack: Array<string>(8).fill("sure-gamble"),
    });
    s = endTurn(s);
    s.runner.credits = 30;
    s.runner.clicks = 8;
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "gebrselassie-1");
    s = act(toRunnerAction(s), {
      type: "use_paid_ability",
      cardId: "gebrselassie-1",
      abilityId: "gebrselassie-host",
    });
    if (s.pendingChoice)
      s = act(s, {
        type: "choose_option",
        optionId: s.pendingChoice.options.find((o) =>
          o.id.includes("corroder-1"),
        )!.id,
      });
    expect(s.cards["gebrselassie-1"]!.hostId).toBe("corroder-1");
    for (const id of more.filter((x) => x !== "sure-gamble")) {
      s = runnerInstall(s, `${id}-1`);
      if (s.pendingChoice) s = takeOffer(s, "do-not-search");
    }
    s = runnerInstall(s, `${source}-1`);
    const use = (now: GameState) =>
      legalActions(now).find(
        (a) => a.type === "use_paid_ability" && a.cardId === `${source}-1`,
      );
    s = walk(
      act(s, { type: "basic_run", serverId: "hq" }),
      (now) => use(now) !== undefined,
    );
    beforeIt(s);
    return takeOffer(act(s, use(s)!), option);
  }

  /** The Runner's next action, after the run. */
  const afterRun = (s: GameState) => walk(s, (now) => !now.run);

  it("Dean Lister: +1 for each card in the grip, for the rest of the turn", () => {
    const s = boosted("dean-lister", "boost:corroder-1", ["sure-gamble"]);
    const grip = s.runner.hand.length;
    expect(grip).toBeGreaterThan(0);
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(2 + grip);
    const over = afterRun(s);
    expect(effectiveBreakerStrength(over, "corroder-1")).toBe(2 + grip);
    const drew = act(over, { type: "basic_draw" });
    expect(effectiveBreakerStrength(drew, "corroder-1")).toBe(3 + grip);
  });

  it("Security Chip: +1 for each link, for the rest of the turn", () => {
    const s = afterRun(
      boosted("security-chip", "sc:corroder-1", [
        "rabbit-hole",
        "dyson-mem-chip",
      ]),
    );
    expect(runnerLink(s)).toBe(2);
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(4);
    trashCard(s, "rabbit-hole-1", { by: null });
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(3);
  });

  it("when Gebrselassie leaves during the run, the strength still counts the grip until the run ends", () => {
    let s = boosted("dean-lister", "boost:corroder-1", ["sure-gamble"]);
    const grip = s.runner.hand.length;
    trashCard(s, "gebrselassie-1", { by: null });
    checkpointAfterInstruction(s, "test");
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(2 + grip);
    trashCard(s, s.runner.hand[0]!, { by: null });
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(1 + grip);
    s = act(afterRun(s), { type: "basic_run", serverId: "hq" });
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(2);
  });

  it("when Gebrselassie leaves during a later run, a boost for the first run ends (CR 9.9.9a, 9.10.1)", () => {
    let s = afterRun(
      boosted("dean-lister", "boost:corroder-1", ["sure-gamble"]),
    );
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(effectiveBreakerStrength(s, "corroder-1")).toBeGreaterThan(2);
    trashCard(s, "gebrselassie-1", { by: null });
    checkpointAfterInstruction(s, "test");
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(2);
  });

  /** Encountering Wall of Static, a boost of +1 made against Ice Wall before it. */
  const WALL = "wall-of-static-1";
  function boostedAgainstIceWall(): GameState {
    let s = newGame({
      hq: ["wall-of-static", "ice-wall"],
      grip: ["corroder", "gebrselassie"],
    });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s.corp.credits = 30;
    s.runner.credits = 30;
    s.runner.clicks = 8;
    s = runnerInstall(runnerInstall(s, "corroder-1"), "gebrselassie-1");
    s = act(toRunnerAction(s), {
      type: "use_paid_ability",
      cardId: "gebrselassie-1",
      abilityId: "gebrselassie-host",
    });
    if (s.pendingChoice) s = takeOffer(s, s.pendingChoice.options[0]!.id);
    expect(s.cards["gebrselassie-1"]!.hostId).toBe("corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    const usable = (now: GameState) =>
      legalActions(now).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "corroder-1",
      );
    const next = (now: GameState) =>
      legalActions(now).find((a) => a.type === "rez_ice") ??
      legalActions(now).find((a) => a.type === "break_subroutine");
    for (let i = 0; i < 60 && s.run!.encounter?.iceId !== WALL; i++) {
      const pump = usable(s);
      const boosted = effectiveBreakerStrength(s, "corroder-1") > 2;
      s = act(
        s,
        (pump && !boosted ? pump : next(s)) ?? { type: "pass_window" },
      );
    }
    expect(s.run!.encounter!.iceId).toBe(WALL);
    return s;
  }

  it("when Gebrselassie leaves during a later encounter, a boost for the first encounter ends at the next checkpoint (CR 9.9.9a)", () => {
    const s = boostedAgainstIceWall();
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(3);
    trashCard(s, "gebrselassie-1", { by: null });
    checkpointAfterInstruction(s, "test");
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(2);
  });

  it("a boost of a set size on the same icebreaker keeps its size when Gebrselassie leaves during the run", () => {
    const more = ["sure-gamble", "sure-gamble", "sure-gamble"];
    let s = boosted("dean-lister", "boost:corroder-1", more, (now) =>
      addBreakerStrengthBoostThisTurn(now, {
        createdBy: "corroder-1",
        breakerId: "corroder-1",
        amount: 1,
      }),
    );
    const grip = s.runner.hand.length;
    trashCard(s, "gebrselassie-1", { by: null });
    // Read at once, with no checkpoint in between.
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(3 + grip);
    s = afterRun(s);
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(3);
  });

  it("when Gebrselassie leaves after the run, the strength ends", () => {
    const s = afterRun(
      boosted("dean-lister", "boost:corroder-1", ["sure-gamble"]),
    );
    expect(effectiveBreakerStrength(s, "corroder-1")).toBeGreaterThan(2);
    trashCard(s, "gebrselassie-1", { by: null });
    checkpointAfterInstruction(s, "test");
    expect(effectiveBreakerStrength(s, "corroder-1")).toBe(2);
  });
});
