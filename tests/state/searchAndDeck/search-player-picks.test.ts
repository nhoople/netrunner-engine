/**
 * A search of a deck for cards of some kind: the searching player picks
 * which matching cards they find, and may find none (CR 8.7.2, 8.7.2e).
 *
 * CR 8.7.2: "While a player is searching, they may find an appropriate
 * number of cards matching any criteria of the search by taking them from
 * the zone being searched". CR 8.7.2e: "If a player is searching a deck for
 * one or more cards with specified criteria, they may choose to fail to find
 * anything, even if one or more cards matching the criteria exist in that
 * deck." So when more cards match than the search finds, which ones are
 * found is the searching player's choice, not the engine's.
 *
 * Executive Boot Camp: "1[credit],[trash]: Search R&D for an asset, reveal
 * it, and add it to HQ. Shuffle R&D."
 * Tocsin: "[click], 1[credit], reveal and trash this ice from HQ: Search
 * R&D for up to 1 barrier and up to 1 sentry and reveal them. ... Add those
 * cards to HQ."
 * Asmund Pudlat: "When you install this resource, search your stack for up
 * to 2 virus or weapon cards with different names. Host those cards faceup
 * on this resource."
 */
import { describe, expect, it } from "vitest";
import { evalEffect } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { Side } from "../../../src/state/types/shared.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

/** The open choice's option that names `cardId`, if `side` is choosing. */
function optionNaming(s: GameState, side: Side, cardId: string) {
  const choice = s.pendingChoice;
  if (!choice || choice.chooser !== side) return undefined;
  return choice.options.find((o) => o.id.includes(cardId));
}

/**
 * While `side` has a choice open that names one of `wanted` not yet taken,
 * take it. Returns the state and every card id any of those choices named
 * among `named`.
 */
function findEach(
  s: GameState,
  side: Side,
  wanted: readonly string[],
  named: readonly string[],
): { s: GameState; offered: Set<string> } {
  const offered = new Set<string>();
  const left = [...wanted];
  for (let i = 0; i < 10 && s.pendingChoice?.chooser === side; i++) {
    for (const id of named) {
      if (optionNaming(s, side, id)) offered.add(id);
    }
    const next = left.find((id) => optionNaming(s, side, id));
    if (!next) break;
    left.splice(left.indexOf(next), 1);
    s = act(s, {
      type: "choose_option",
      optionId: optionNaming(s, side, next)!.id,
    });
  }
  return { s, offered };
}

/**
 * Executive Boot Camp rezzed in a remote, at the Corp's first turn, with
 * R&D holding exactly `rd`. The top R&D card dealt is drawn in the Corp's
 * mandatory draw (CR 5.6.2), so R&D is set after it.
 */
function bootCampReady(rd: readonly string[]): GameState {
  let s = newGame({
    hq: ["executive-boot-camp"],
    rd: ["hedge-fund", "pad-campaign", "hedge-fund", "adonis-campaign"],
  });
  setZone(s, "corp:rd", rd);
  s = corpInstall(s, "executive-boot-camp-1", "new");
  return rez(s, "executive-boot-camp-1");
}

function useBootCamp(s: GameState): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: "executive-boot-camp-1",
    abilityId: "ebc-search",
  });
}

describe("Executive Boot Camp: the Corp picks the asset it finds (CR 8.7.2, 8.7.2e)", () => {
  it("with two assets in R&D, the Corp gets the one it picks, the second (CR 8.7.2)", () => {
    let s = bootCampReady([
      "pad-campaign-1",
      "hedge-fund-2",
      "adonis-campaign-1",
    ]);
    s = useBootCamp(s);
    const found = findEach(
      s,
      "corp",
      ["adonis-campaign-1"],
      ["pad-campaign-1", "adonis-campaign-1"],
    );
    s = found.s;
    expect(s.corp.hand).toContain("adonis-campaign-1");
    expect(s.corp.hand).not.toContain("pad-campaign-1");
    expect(s.corp.deck).toContain("pad-campaign-1");
    expect([...found.offered].sort()).toEqual([
      "adonis-campaign-1",
      "pad-campaign-1",
    ]);
  });

  it("the Corp may fail to find an asset though R&D holds two (CR 8.7.2e)", () => {
    let s = bootCampReady([
      "pad-campaign-1",
      "hedge-fund-2",
      "adonis-campaign-1",
    ]);
    const handBefore = [...s.corp.hand];
    s = useBootCamp(s);
    const findNothing =
      s.pendingChoice?.chooser === "corp"
        ? s.pendingChoice.options.find(
            (o) => !s.corp.deck.some((id) => o.id.includes(id)),
          )
        : undefined;
    expect(
      findNothing,
      "the Corp is offered to find nothing (CR 8.7.2e)",
    ).toBeDefined();
    s = act(s, { type: "choose_option", optionId: findNothing!.id });
    expect(s.corp.hand).toEqual(handBefore);
    expect(s.corp.deck).toEqual(
      expect.arrayContaining(["pad-campaign-1", "adonis-campaign-1"]),
    );
  });

  it("control: with one asset in R&D, the Corp who finds it adds it to HQ", () => {
    let s = bootCampReady(["hedge-fund-2", "adonis-campaign-1"]);
    s = useBootCamp(s);
    s = findEach(s, "corp", ["adonis-campaign-1"], []).s;
    expect(s.corp.hand).toContain("adonis-campaign-1");
    expect(s.corp.deck).not.toContain("adonis-campaign-1");
  });
});

describe("Tocsin: the Corp picks which barrier it finds (CR 8.7.2)", () => {
  function tocsinReady(
    rd: readonly string[],
    dealt: string[] = [
      "hedge-fund",
      "ice-wall",
      "enigma",
      "wraparound",
      "rototurret",
    ],
  ): GameState {
    const s = newGame({ hq: ["tocsin"], rd: dealt });
    setZone(s, "corp:rd", rd);
    return act(s, {
      type: "use_paid_ability",
      cardId: "tocsin-1",
      abilityId: "tocsin-search",
    });
  }

  it("with two barriers and a sentry in R&D, the Corp gets the barrier it picks, the second (CR 8.7.2)", () => {
    const start = tocsinReady([
      "ice-wall-1",
      "enigma-1",
      "wraparound-1",
      "rototurret-1",
    ]);
    const found = findEach(
      start,
      "corp",
      ["wraparound-1", "rototurret-1"],
      ["ice-wall-1", "wraparound-1"],
    );
    const s = found.s;
    expect(s.corp.hand).toContain("wraparound-1");
    expect(s.corp.hand).toContain("rototurret-1");
    expect(s.corp.hand).not.toContain("ice-wall-1");
    expect(s.corp.deck).toContain("ice-wall-1");
    expect([...found.offered].sort()).toEqual(["ice-wall-1", "wraparound-1"]);
    expect(start.pendingChoice!.prompt).toMatch(
      /^Choose a card to reveal a barrier and add to HQ /,
    );
  });

  it("control: with one barrier and one sentry in R&D, the Corp who finds them adds both to HQ", () => {
    const start = tocsinReady(["enigma-1", "wraparound-1", "rototurret-1"]);
    const s = findEach(start, "corp", ["wraparound-1", "rototurret-1"], []).s;
    expect(s.corp.hand).toEqual(
      expect.arrayContaining(["wraparound-1", "rototurret-1"]),
    );
    expect(s.corp.deck).toEqual(["enigma-1"]);
  });

  it("the Corp may find no barrier though R&D holds two, and is never offered the code gate or the sentry while it searches for a barrier (CR 8.7.2, 8.7.2e)", () => {
    const start = tocsinReady([
      "ice-wall-1",
      "enigma-1",
      "wraparound-1",
      "rototurret-1",
    ]);
    expect(optionNaming(start, "corp", "ice-wall-1")).toBeDefined();
    expect(optionNaming(start, "corp", "enigma-1")).toBeUndefined();
    expect(optionNaming(start, "corp", "rototurret-1")).toBeUndefined();
    expect(start.pendingChoice!.options.map((o) => o.id)).toContain(
      "choose-cards-done",
    );
    const s = act(start, {
      type: "choose_option",
      optionId: "choose-cards-done",
    });
    expect(s.corp.hand).not.toContain("ice-wall-1");
    expect(s.corp.hand).not.toContain("wraparound-1");
    expect(optionNaming(s, "corp", "rototurret-1")).toBeDefined();
  });

  it("Rainbow, a barrier and a sentry, found as the barrier is not offered again as the sentry (CR 8.7.2)", () => {
    const start = tocsinReady(
      ["rainbow-1", "rototurret-1"],
      ["hedge-fund", "rainbow", "rototurret"],
    );
    const s = act(start, {
      type: "choose_option",
      optionId: optionNaming(start, "corp", "rainbow-1")!.id,
    });
    expect(optionNaming(s, "corp", "rainbow-1")).toBeUndefined();
    expect(optionNaming(s, "corp", "rototurret-1")).toBeDefined();
  });

  it("a pick finds only a barrier when Tocsin searches for one: a sentry or an id that is no card is not found (CR 8.7.2)", () => {
    const s = newGame({ rd: ["wraparound", "rototurret"] });
    setZone(s, "corp:rd", ["wraparound-1", "rototurret-1"]);
    const source = putCard(s, "tocsin", "corp:play-area", { id: "src" });
    const pick = (cardIds: string[]) =>
      evalEffect({ state: s, sourceId: source.id }, {
        op: "do",
        action: {
          kind: "search_rd_up_to_one_each_subtype_to_hq",
          subtypes: ["barrier"],
          step: 0,
          found: [],
          cardIds,
        },
      } as Effect);
    expect(pick(["rototurret-1", "no-such-card"]).ok).toBe(true);
    expect(s.corp.hand).not.toContain("rototurret-1");
    expect(s.corp.deck).toEqual(
      expect.arrayContaining(["wraparound-1", "rototurret-1"]),
    );
    expect(pick(["rototurret-1", "wraparound-1"]).ok).toBe(true);
    expect(s.corp.hand).toContain("wraparound-1");
    expect(s.corp.hand).not.toContain("rototurret-1");
  });
});

describe("Asmund Pudlat: the Runner picks which virus cards it finds (CR 8.7.2)", () => {
  /** The ids of the cards hosted on Asmund Pudlat. */
  const hostedOnAsmund = (s: GameState) =>
    Object.values(s.cards)
      .filter((c) => c.hostId === "asmund-pudlat-1")
      .map((c) => c.id)
      .sort();

  function installAsmund(stack: readonly string[]) {
    let s = newGame({
      grip: ["asmund-pudlat"],
      stack: ["imp", "datasucker", "medium", "sure-gamble"],
    });
    setZone(s, "runner:stack", stack);
    s = toRunnerAction(s);
    return runnerInstall(s, "asmund-pudlat-1");
  }

  it("with three virus cards and Sure Gamble in the stack, the Runner hosts the two it picks, not the first, and is never offered Sure Gamble (CR 8.7.2)", () => {
    const start = installAsmund([
      "imp-1",
      "datasucker-1",
      "medium-1",
      "sure-gamble-1",
    ]);
    expect(start.pendingChoice!.prompt).toMatch(
      /^Choose a card to host faceup on Asmund Pudlat /,
    );
    const found = findEach(
      start,
      "runner",
      ["datasucker-1", "medium-1"],
      ["imp-1", "datasucker-1", "medium-1", "sure-gamble-1"],
    );
    const s = found.s;
    expect(hostedOnAsmund(s)).toEqual(["datasucker-1", "medium-1"]);
    expect(s.runner.deck).toContain("imp-1");
    expect([...found.offered].sort()).toEqual([
      "datasucker-1",
      "imp-1",
      "medium-1",
    ]);
  });

  it("control: with two virus cards in the stack, the Runner who finds both hosts both", () => {
    const s = findEach(
      installAsmund(["imp-1", "sure-gamble-1", "medium-1"]),
      "runner",
      ["imp-1", "medium-1"],
      [],
    ).s;
    expect(hostedOnAsmund(s)).toEqual(["imp-1", "medium-1"]);
    expect(s.runner.deck).toEqual(["sure-gamble-1"]);
  });

  it("once the Runner picks an Imp, a second Imp is no longer offered: the 2 cards have different names (CR 8.7.2)", () => {
    let start = newGame({
      grip: ["asmund-pudlat"],
      stack: ["imp", "imp", "medium"],
    });
    setZone(start, "runner:stack", ["imp-1", "imp-2", "medium-1"]);
    start = runnerInstall(toRunnerAction(start), "asmund-pudlat-1");
    expect(optionNaming(start, "runner", "imp-2")).toBeDefined();
    const s = act(start, {
      type: "choose_option",
      optionId: optionNaming(start, "runner", "imp-1")!.id,
    });
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionNaming(s, "runner", "imp-2")).toBeUndefined();
    expect(optionNaming(s, "runner", "medium-1")).toBeDefined();
  });

  it("the picks host at most 2 virus or weapon cards with different names: a card of another kind or a second copy of a name is not found (CR 8.7.2)", () => {
    const s = newGame({
      stack: ["sure-gamble", "imp", "imp", "medium", "datasucker"],
    });
    setZone(s, "runner:stack", [
      "sure-gamble-1",
      "imp-1",
      "imp-2",
      "medium-1",
      "datasucker-1",
    ]);
    const source = putCard(s, "asmund-pudlat", "runner:installed", {
      id: "asmund-pudlat-1",
    });
    const result = evalEffect({ state: s, sourceId: source.id }, {
      op: "do",
      action: {
        kind: "search_stack_host_virus_or_weapon",
        max: 2,
        cardIds: [
          "sure-gamble-1",
          "imp-1",
          "imp-2",
          "medium-1",
          "datasucker-1",
        ],
      },
    } as Effect);
    expect(result.ok).toBe(true);
    expect(hostedOnAsmund(s)).toEqual(["imp-1", "medium-1"]);
    expect(s.runner.deck).toEqual(
      expect.arrayContaining(["sure-gamble-1", "imp-2", "datasucker-1"]),
    );
  });
});

/**
 * The five other cards whose search is `search_rd_type_to_hq`, as printed:
 * Gaslight "search R&D for an operation", Levy University and Wave "search
 * R&D for a piece of ice", Digital Rights Management and Fast Track "search
 * R&D for an agenda", each then adding it to HQ and shuffling R&D. With two
 * matches the Corp picks one (CR 8.7.2), and may find none (CR 8.7.2e); R&D
 * is shuffled after the search either way (CR 8.7.3).
 */
describe("the R&D searches the Corp resolves as printed (CR 8.7.2, 8.7.2e, 8.7.3)", () => {
  const CASES = [
    {
      name: "Gaslight: the Corp picks which operation it finds, or finds none, and R&D is shuffled either way (CR 8.7.2, 8.7.2e, 8.7.3)",
      source: "gaslight",
      cardType: "operation",
      matches: ["hedge-fund", "beanstalk-royalties"],
    },
    {
      name: "Levy University: the Corp picks which ice it finds, or finds none, and R&D is shuffled either way (CR 8.7.2, 8.7.2e, 8.7.3)",
      source: "levy-university",
      cardType: "ice",
      matches: ["ice-wall", "enigma"],
    },
    {
      name: "Wave: the Corp picks which ice it finds, or finds none, and R&D is shuffled either way (CR 8.7.2, 8.7.2e, 8.7.3)",
      source: "wave",
      cardType: "ice",
      matches: ["ice-wall", "enigma"],
    },
    {
      name: "Digital Rights Management: the Corp picks which agenda it finds, or finds none, and R&D is shuffled either way (CR 8.7.2, 8.7.2e, 8.7.3)",
      source: "digital-rights-management",
      cardType: "agenda",
      matches: ["hostile-takeover", "priority-requisition"],
    },
    {
      name: "Fast Track: the Corp picks which agenda it finds, or finds none, and R&D is shuffled either way (CR 8.7.2, 8.7.2e, 8.7.3)",
      source: "fast-track",
      cardType: "agenda",
      matches: ["hostile-takeover", "priority-requisition"],
    },
  ] as const;

  /** R&D holds the two matches and a Melange, and the search resolves. */
  function search(c: (typeof CASES)[number]): GameState {
    const s = newGame({});
    const ids = [
      putCard(s, c.matches[0], "corp:rd", { id: "first" }).id,
      putCard(s, "melange-mining-corp", "corp:rd", { id: "other" }).id,
      putCard(s, c.matches[1], "corp:rd", { id: "second" }).id,
    ];
    setZone(s, "corp:rd", ids);
    const source = putCard(s, c.source, "corp:play-area", { id: "src" });
    const result = evalEffect({ state: s, sourceId: source.id }, {
      op: "do",
      action: { kind: "search_rd_type_to_hq", cardType: c.cardType },
    } as Effect);
    expect(result.ok).toBe(true);
    return s;
  }

  for (const c of CASES) {
    it(c.name, () => {
      const s = search(c);
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(s.pendingChoice!.options.map((o) => o.id).sort()).toEqual(
        ["choose-card:first", "choose-card:second", "choose-cards-done"].sort(),
      );
      expect(s.pendingChoice!.prompt).toMatch(
        /^Choose a card to reveal and add to HQ /,
      );
      const shufflesBefore = s.rdShuffles ?? 0;
      const found = act(s, {
        type: "choose_option",
        optionId: "choose-card:second",
      });
      expect(found.corp.hand).toContain("second");
      expect(found.corp.deck).toEqual(
        expect.arrayContaining(["first", "other"]),
      );
      expect(found.rdShuffles).toBe(shufflesBefore + 1);

      const unfound = search(c);
      const none = act(unfound, {
        type: "choose_option",
        optionId: "choose-cards-done",
      });
      expect(none.corp.deck).toHaveLength(3);
      expect(none.rdShuffles).toBe(shufflesBefore + 1);
    });
  }

  it("Fast Track: a search finds only agendas, so a pick that names another card or no card adds only the agenda (CR 8.7.2)", () => {
    const s = newGame({});
    const ids = [
      putCard(s, "hostile-takeover", "corp:rd", { id: "agenda" }).id,
      putCard(s, "melange-mining-corp", "corp:rd", { id: "other" }).id,
    ];
    setZone(s, "corp:rd", ids);
    const source = putCard(s, "fast-track", "corp:play-area", { id: "src" });
    const result = evalEffect({ state: s, sourceId: source.id }, {
      op: "do",
      action: {
        kind: "search_rd_type_to_hq",
        cardType: "agenda",
        cardIds: ["other", "no-such-card", "agenda"],
      },
    } as Effect);
    expect(result.ok).toBe(true);
    expect(s.corp.hand).toContain("agenda");
    expect(s.corp.hand).not.toContain("other");
    expect(s.corp.deck).toContain("other");
  });
});
