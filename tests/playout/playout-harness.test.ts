/**
 * The playout harness itself (CR audit tool 1.3): the decks it builds are
 * legal (CR 1.4), a seed replays the same match, and the fixture comparison
 * is shrink-only.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  cardsDataPresent,
  crDataPresent,
  loadCardCatalog,
} from "../../src/index.js";
import {
  FORMATS,
  coverageFocus,
  coveragePool,
  isDecklistFormat,
  compareWithSeeds,
  deckProblems,
  decksFor,
  formatPool,
  learnToPlayDecks,
  playout,
  playoutSeedList,
  readSeeds,
  readWeeklySeeds,
  knownListChange,
  RISE_FLOOR,
  RISE_SHARE,
  weeklyCheck,
  type Format,
} from "./harness.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

const RANDOM_FORMATS = FORMATS.filter(
  (f) => !f.startsWith("learn_to_play") && !isDecklistFormat(f),
);

describe("playout decks", () => {
  it("deals the Learn to play lists netrunner-game deals", () => {
    const starter = learnToPlayDecks("starter");
    const expanded = learnToPlayDecks("expanded");
    expect(starter.corp.cards).toHaveLength(34);
    expect(starter.runner.cards).toHaveLength(30);
    expect(expanded.corp.cards).toHaveLength(44);
    expect(expanded.runner.cards).toHaveLength(40);
    const catalog = loadCardCatalog();
    for (const deck of [
      starter.corp,
      starter.runner,
      expanded.corp,
      expanded.runner,
    ]) {
      for (const id of [deck.identityId, ...deck.cards])
        expect(catalog.has(id), id).toBe(true);
    }
  });

  it.each(RANDOM_FORMATS)("builds legal %s decks (CR 1.4, 1.4.8)", (format) => {
    const pool = formatPool(format);
    for (let seed = 1; seed <= 25; seed++) {
      const decks = decksFor(format as Format, seed);
      expect(deckProblems(pool, decks.corp), `corp seed ${seed}`).toEqual([]);
      expect(deckProblems(pool, decks.runner), `runner seed ${seed}`).toEqual(
        [],
      );
    }
  });

  // About a second on GitHub; past vitest's 5 s limit on a busy computer.
  it("builds legal coverage decks that hold every supported card in 200 seeds (CR 1.4)", () => {
    const pool = coveragePool();
    const catalog = loadCardCatalog();
    const dealt = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const decks = decksFor("coverage", seed);
      for (const side of ["corp", "runner"] as const) {
        expect(deckProblems(pool, decks[side]), `${side} seed ${seed}`).toEqual(
          [],
        );
        const focus = coverageFocus(side, seed);
        const identity = catalog.get(decks[side].identityId)!;
        if (focus.faction) expect(identity.faction).toBe(focus.faction);
        for (const id of focus.cards)
          if (decks[side].cards.includes(id)) dealt.add(id);
      }
    }
    const never = [...catalog.values()]
      .filter((def) => def.type !== "identity" && !dealt.has(def.id))
      .map((def) => def.id);
    // Agendas a 45-card deck's band (CR 1.4.6) has no room for in either
    // pass are the only cards a focus can leave out.
    for (const id of never) expect(catalog.get(id)!.type, id).toBe("agenda");
    expect(never.length).toBeLessThan(5);
  }, 20_000);

  it("keeps banned cards and the Gateway starter identities out (CR 1.4.1a, 1.4.8)", () => {
    const startup = formatPool("startup");
    expect(startup.restriction?.banned).toContain("offworld-office");
    expect(startup.cards).not.toContain("offworld-office");
    const deck = {
      identityId: "the-syndicate-profit-over-principle",
      cards: learnToPlayDecks("starter").corp.cards,
    };
    expect(
      deckProblems(startup, deck).some((p) => p.includes("CR 1.4.1a")),
    ).toBe(true);
  });

  it("flags a deck under the minimum, over influence or over a copy limit (CR 1.4.3, 1.4.5, 1.4.7)", () => {
    const pool = formatPool("startup");
    const { corp } = decksFor("startup", 1);
    expect(
      deckProblems(pool, { ...corp, cards: corp.cards.slice(1) }).join(),
    ).toContain("CR 1.4.3");
    const fourth = corp.cards.find(
      (id) => corp.cards.filter((c) => c === id).length === 3,
    );
    if (fourth)
      expect(
        deckProblems(pool, { ...corp, cards: [...corp.cards, fourth] }).join(),
      ).toContain("CR 1.4.7");
  });

  it("counts neutral influence and not in-faction influence (CR 1.4.5)", () => {
    const pool = formatPool("startup");
    const { runner } = decksFor("startup", 1);
    // Neutral cards are out-of-faction: 3 each of Lucky Find, Baba Yaga and
    // Ashen Epilogue (2 influence each) is 18, over any 15-influence runner.
    const neutral = ["lucky-find", "baba-yaga", "ashen-epilogue"].flatMap(
      (id) => [id, id, id],
    );
    const deck = {
      ...runner,
      cards: [...neutral, ...runner.cards.slice(neutral.length)],
    };
    const before = deckProblems(pool, runner).length;
    expect(before).toBe(0);
    expect(deckProblems(pool, deck).join()).toMatch(
      /influence \d+ is over the limit \(CR 1\.4\.5\)/,
    );
  });

  it("varies the decks with the seed", () => {
    const ids = new Set<string>();
    for (let seed = 1; seed <= 10; seed++)
      ids.add(decksFor("startup", seed).corp.cards.join());
    expect(ids.size).toBeGreaterThan(5);
  });
});

describe("playout replay", () => {
  it("replays the same match from the same seed", () => {
    expect(playout("startup", 7, 30)).toEqual(playout("startup", 7, 30));
  });

  it("fails on a new failure and on an entry that no longer happens", () => {
    const result = {
      format: "startup" as const,
      seed: 99,
      steps: 10,
      finished: false,
      winReason: null,
      failures: [{ code: "REFUSED", step: 4, detail: "x" }],
    };
    expect(compareWithSeeds(result, [])).toHaveLength(1);
    const entry = {
      format: "startup" as const,
      deckSeed: 99,
      code: "REFUSED",
      step: 4,
      recorded: "2026-11-13",
      detail: "x",
    };
    expect(compareWithSeeds(result, [entry])).toEqual([]);
    expect(compareWithSeeds({ ...result, failures: [] }, [entry])).toHaveLength(
      1,
    );
  });

  describe("the weekly check (TL-playout-list)", () => {
    const result = (
      seed: number,
      codes: string[] = [],
      format: Format = "startup",
    ) => ({
      format,
      seed,
      steps: 200,
      finished: false,
      winReason: null,
      failures: codes.map((code, i) => ({ code, step: 9 + i, detail: "d" })),
    });
    const entry = (
      deckSeed: number,
      code: string,
      format: Format = "startup",
    ) => ({
      format,
      deckSeed,
      code,
      step: 40,
      recorded: "2026-11-28",
      detail: "d",
    });
    const passes = (check: ReturnType<typeof weeklyCheck>) =>
      check.newKinds.length === 0 && check.rising.length === 0;

    it("passes a game that moved from one known kind to another, and lists it for the refresh", () => {
      // Seed 60 was listed for REFUSED; this week it fails with NO_ZONE, a kind seed 61 is listed for.
      const check = weeklyCheck(
        [result(60, ["NO_ZONE"]), result(61, ["NO_ZONE"])],
        [],
        [entry(60, "REFUSED"), entry(61, "NO_ZONE")],
        200,
      );
      expect(passes(check)).toBe(true);
      expect(check.unlisted).toEqual(["startup seed 60: NO_ZONE@9 d"]);
      expect(check.gone).toEqual(["startup seed 60: REFUSED"]);
    });

    it("passes a listed game that no longer fails, and lists it for the refresh", () => {
      const check = weeklyCheck(
        [result(60), result(61, ["REFUSED"])],
        [],
        [entry(60, "REFUSED"), entry(61, "REFUSED")],
        200,
      );
      expect(passes(check)).toBe(true);
      expect(check.gone).toEqual(["startup seed 60: REFUSED"]);
      expect(check.unlisted).toEqual([]);
    });

    it("fails on a failure kind no list holds", () => {
      const check = weeklyCheck(
        [result(60, ["REFUSED", "BRAND_NEW"])],
        [],
        [entry(60, "REFUSED")],
        200,
      );
      expect(check.newKinds).toEqual(["startup seed 60: BRAND_NEW@10 d"]);
      expect(passes(check)).toBe(false);
      // The CI fixture's and the full-game list's kinds are known too.
      for (const [ci, other] of [
        [[entry(5, "BRAND_NEW")], []],
        [[], [entry(5, "BRAND_NEW")]],
      ] as const)
        expect(
          weeklyCheck([result(60, ["BRAND_NEW"])], ci, [], 200, other).newKinds,
        ).toEqual([]);
    });

    it("fails on a known kind clearly rising, and passes ordinary churn", () => {
      // 20 games listed for REFUSED: the check allows 20 + max(5, 25% of 20) = 25.
      const listed = Array.from({ length: 20 }, (_, i) =>
        entry(i + 1, "REFUSED"),
      );
      const run = (games: number) =>
        weeklyCheck(
          Array.from({ length: 40 }, (_, i) =>
            result(i + 1, i < games ? ["REFUSED"] : []),
          ),
          [],
          listed,
          200,
        );
      expect(passes(run(25))).toBe(true);
      expect(run(26).rising).toEqual([
        "REFUSED: 26 games, 20 listed (the check allows up to 25)",
      ]);
      expect(20 + Math.max(RISE_FLOOR, Math.ceil(RISE_SHARE * 20))).toBe(25);
      // A big list rises by its share: 121 listed allow 121 + 31 = 152.
      const big = Array.from({ length: 121 }, (_, i) =>
        entry(i + 1, "REFUSED"),
      );
      const bigRun = (games: number) =>
        weeklyCheck(
          Array.from({ length: 200 }, (_, i) =>
            result(i + 1, i < games ? ["REFUSED"] : []),
          ),
          [],
          big,
          200,
        ).rising;
      expect(bigRun(152)).toEqual([]);
      expect(bigRun(153)).toHaveLength(1);
      // Only the seeds played count as listed: a run of seeds 1–10 holds 10 listed.
      expect(
        weeklyCheck(
          Array.from({ length: 10 }, (_, i) => result(i + 1, ["REFUSED"])),
          [],
          big,
          200,
        ).rising,
      ).toEqual([]);
    });

    it("matches on format, seed and code, at any step, from either list", () => {
      const ci = [entry(60, "REFUSED")];
      expect(
        weeklyCheck([result(60, ["REFUSED"])], ci, [], 200).unlisted,
      ).toEqual([]);
      expect(
        weeklyCheck([result(60, ["REFUSED"], "core")], ci, [], 200).unlisted,
      ).toEqual(["core seed 60: REFUSED@9 d"]);
      expect(
        weeklyCheck([result(61, ["REFUSED"])], ci, [], 200).unlisted,
      ).toEqual(["startup seed 61: REFUSED@9 d"]);
    });

    it("judges gone and rising only on a 200-step run of the seed", () => {
      const listed = [entry(60, "REFUSED")];
      expect(weeklyCheck([result(61)], [], listed, 200).gone).toEqual([]);
      expect(weeklyCheck([result(60)], [], listed, 100).gone).toEqual([]);
      const many = Array.from({ length: 30 }, (_, i) =>
        result(i + 1, ["REFUSED"]),
      );
      expect(weeklyCheck(many, [], listed, 100).rising).toEqual([]);
      expect(weeklyCheck(many, [], listed, 200).rising).toHaveLength(1);
    });
  });

  it("describes what a refresh changed in a known list, by kind, and names each new entry with no area", () => {
    const entry = (deckSeed: number, code: string, area?: string) => ({
      format: "startup" as const,
      deckSeed,
      code,
      step: 4,
      recorded: "2026-12-14",
      detail: "why",
      ...(area === undefined ? {} : { area }),
    });
    const before = [
      entry(1, "REFUSED", "area 11"),
      entry(2, "NO_ZONE", "area 13"),
    ];
    const after = [
      entry(1, "REFUSED", "area 11"),
      entry(3, "REFUSED", "area 11"),
      entry(4, "BRAND_NEW"),
    ];
    expect(knownListChange(before, after)).toBe(
      [
        "2 entries before, 3 after: 2 added, 1 removed.",
        "",
        "| Kind | Added | Removed |",
        "|---|---|---|",
        "| BRAND_NEW | 1 | 0 |",
        "| NO_ZONE | 0 | 1 |",
        "| REFUSED | 1 | 0 |",
        "",
        "**1 new entry has no area**, because no listed entry has its kind: a person files each and tags it (tests/known-failures/areas.ts).",
        "",
        "- startup seed 4: BRAND_NEW@4 why",
        "",
      ].join("\n"),
    );
    expect(knownListChange(before, before)).toBe(
      "2 entries before, 2 after: 0 added, 0 removed.\n",
    );
  });

  it("the weekly list holds only seeds CI does not play, once per format, seed and code", () => {
    const weekly = readWeeklySeeds();
    const ci = readSeeds();
    expect(weekly.steps).toBe(ci.steps);
    const keys = new Set<string>();
    for (const e of weekly.entries) {
      expect(FORMATS).toContain(e.format);
      expect(playoutSeedList(e.format, ci)).not.toContain(e.deckSeed);
      expect(e.recorded).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const key = `${e.format}#${e.deckSeed}#${e.code}`;
      expect(keys.has(key), key).toBe(false);
      keys.add(key);
    }
  });

  it("records every fixture entry with a known format, a date and a step in budget", () => {
    const seeds = readSeeds();
    for (const entry of seeds.entries) {
      expect(FORMATS).toContain(entry.format);
      expect(entry.recorded).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.step).toBeLessThan(seeds.steps);
    }
  });
});
