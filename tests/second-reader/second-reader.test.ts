/**
 * Second reader (CR audit tool 1.16).
 *
 * A model other than the one that writes engine fixes read the Comprehensive
 * Rules, the printed card text and the rulings, and wrote what should happen
 * in each position (tests/second-reader/<batch>.json), before this test and
 * its drivers existed. This test runs the engine on each position and
 * compares. See tests/second-reader/README.md.
 *
 * - A case the engine agrees with is a passing test.
 * - A difference is recorded in tests/second-reader/differences.json with
 *   cr-checker's verdict. One the engine gets wrong, or the CR leaves open, is
 *   a skipped test naming the rule, and "recorded differences" below fails
 *   when the engine stops differing in the recorded way, so the entry is
 *   removed when the engine is fixed.
 * - A difference that was the reader's mistake is corrected in the batch
 *   file, and its record stays in differences.json.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  compare,
  loadBatch,
  loadDifferences,
  OPEN_VERDICTS,
  Report,
} from "./harness.js";
import type { Case, Comparison } from "./harness.js";
import { drivers as ch1 } from "./cr-examples-ch1.drivers.js";
import { drivers as ch2 } from "./cr-examples-ch2.drivers.js";
import { drivers as ch3 } from "./cr-examples-ch3.drivers.js";
import { drivers as ch4 } from "./cr-examples-ch4.drivers.js";
import { drivers as ch5 } from "./cr-examples-ch5.drivers.js";
import { drivers as ch6 } from "./cr-examples-ch6.drivers.js";
import { drivers as ch7 } from "./cr-examples-ch7.drivers.js";
import { drivers as ch8 } from "./cr-examples-ch8.drivers.js";
import { drivers as ch9 } from "./cr-examples-ch9.drivers.js";
import { drivers as ch10 } from "./cr-examples-ch10.drivers.js";
import { drivers as rulings1 } from "./rulings-sample-1.drivers.js";
import { drivers as jnetMultiCard } from "./jnet-multi-card.drivers.js";
import { drivers as jnetRules } from "./jnet-rules.drivers.js";
import { drivers as jnetRuns } from "./jnet-runs.drivers.js";
import { drivers as rulings2 } from "./rulings-sample-2.drivers.js";
import { drivers as rulings3 } from "./rulings-sample-3.drivers.js";
import { drivers as rulings4 } from "./rulings-sample-4.drivers.js";
import { drivers as rulings5 } from "./rulings-sample-5.drivers.js";
import { drivers as fxHostLeaks } from "./fx-host-leaks.drivers.js";
import { drivers as fxChoiceLeaks } from "./fx-choice-leaks.drivers.js";
import { drivers as fxFacedownUpgrades } from "./fx-facedown-upgrades.drivers.js";
import { drivers as fxRevealLeaks } from "./fx-reveal-leaks.drivers.js";
import { drivers as fxFilterLeaks } from "./fx-filter-leaks.drivers.js";
import { drivers as fxHiddenSweep1a } from "./fx-hidden-sweep-1a.drivers.js";
import { drivers as fxHiddenSweep1b } from "./fx-hidden-sweep-1b.drivers.js";
import { drivers as fxHiddenSweep1c } from "./fx-hidden-sweep-1c.drivers.js";
import { drivers as fxHiddenSweep1d } from "./fx-hidden-sweep-1d.drivers.js";
import { drivers as fxHiddenSweep2 } from "./fx-hidden-sweep-2.drivers.js";
import { drivers as fxSearchLeaks } from "./fx-search-leaks.drivers.js";
import { drivers as rulings3b } from "./rulings-3b.drivers.js";
import { drivers as fxPreventionWindows } from "./fx-prevention-windows.drivers.js";
import { drivers as rulings3c } from "./rulings-3c.drivers.js";
import { drivers as area15Credits } from "./area-15-credits.drivers.js";
import { drivers as area15CreditSources } from "./area-15-credit-sources.drivers.js";
import { drivers as area15DamageCosts } from "./area-15-damage-costs.drivers.js";
import { drivers as area15FirstAndZero } from "./area-15-first-and-zero.drivers.js";
import { drivers as area15OneCard } from "./area-15-one-card.drivers.js";
import { drivers as area15PaidTogether } from "./area-15-paid-together.drivers.js";
import { drivers as area15CostsInEffects } from "./area-15-costs-in-effects.drivers.js";
import { drivers as area15FundOffers } from "./area-15-fund-offers.drivers.js";
import { drivers as area15BadPublicity } from "./area-15-bad-publicity.drivers.js";
import { drivers as area15Keywords } from "./area-15-keywords.drivers.js";
import { drivers as area15GainsAndCounters } from "./area-15-gains-and-counters.drivers.js";
import { drivers as area15Marks } from "./area-15-marks.drivers.js";
import { drivers as area15Offers } from "./area-15-offers.drivers.js";
import { drivers as area15AbilityPlays } from "./area-15-ability-plays.drivers.js";
import { drivers as area15WholeCosts } from "./area-15-whole-costs.drivers.js";
import { drivers as area15Clicks } from "./area-15-clicks.drivers.js";
import { drivers as area15IgnoredCosts } from "./area-15-ignored-costs.drivers.js";
import { drivers as area15PsiBids } from "./area-15-psi-bids.drivers.js";
import { drivers as area12FirstNine } from "./area-12-first-nine.drivers.js";
import { drivers as area12Abilities } from "./area-12-abilities.drivers.js";
import { drivers as area12Runner } from "./area-12-runner.drivers.js";
import { drivers as area12Corp } from "./area-12-corp.drivers.js";
import { drivers as area12Hosting } from "./area-12-hosting.drivers.js";
import { drivers as area12Targets } from "./area-12-targets.drivers.js";
import { drivers as area12Advancing } from "./area-12-advancing.drivers.js";
import { drivers as area12PerAdvancement } from "./area-12-per-advancement.drivers.js";
import type { Driver } from "./driving.js";

/**
 * Each batch and its drivers. A batch of CR examples names its chapter. A
 * batch with no chapter is a sample of the official rulings, whose file
 * lists the sampled cards, or a set of jinteki scenarios, whose file lists
 * their names.
 */
const BATCHES: Array<{
  name: string;
  chapter?: string;
  drivers: Record<string, Driver>;
}> = [
  { name: "cr-examples-ch1", chapter: "1", drivers: ch1 },
  { name: "cr-examples-ch2", chapter: "2", drivers: ch2 },
  { name: "cr-examples-ch3", chapter: "3", drivers: ch3 },
  { name: "cr-examples-ch4", chapter: "4", drivers: ch4 },
  { name: "cr-examples-ch5", chapter: "5", drivers: ch5 },
  { name: "cr-examples-ch6", chapter: "6", drivers: ch6 },
  { name: "cr-examples-ch7", chapter: "7", drivers: ch7 },
  { name: "cr-examples-ch8", chapter: "8", drivers: ch8 },
  { name: "cr-examples-ch9", chapter: "9", drivers: ch9 },
  { name: "cr-examples-ch10", chapter: "10", drivers: ch10 },
  { name: "rulings-sample-1", drivers: rulings1 },
  { name: "jnet-runs", drivers: jnetRuns },
  { name: "jnet-rules", drivers: jnetRules },
  { name: "jnet-multi-card", drivers: jnetMultiCard },
  { name: "rulings-sample-2", drivers: rulings2 },
  { name: "rulings-sample-3", drivers: rulings3 },
  { name: "rulings-sample-4", drivers: rulings4 },
  { name: "rulings-sample-5", drivers: rulings5 },
  { name: "fx-host-leaks", drivers: fxHostLeaks },
  { name: "fx-choice-leaks", drivers: fxChoiceLeaks },
  { name: "fx-reveal-leaks", drivers: fxRevealLeaks },
  { name: "fx-facedown-upgrades", drivers: fxFacedownUpgrades },
  { name: "fx-filter-leaks", drivers: fxFilterLeaks },
  { name: "fx-hidden-sweep-1a", drivers: fxHiddenSweep1a },
  { name: "fx-hidden-sweep-1b", drivers: fxHiddenSweep1b },
  { name: "fx-hidden-sweep-1c", drivers: fxHiddenSweep1c },
  { name: "fx-hidden-sweep-1d", drivers: fxHiddenSweep1d },
  { name: "fx-hidden-sweep-2", drivers: fxHiddenSweep2 },
  { name: "fx-search-leaks", drivers: fxSearchLeaks },
  { name: "rulings-3b", drivers: rulings3b },
  { name: "fx-prevention-windows", drivers: fxPreventionWindows },
  { name: "rulings-3c", drivers: rulings3c },
  {
    name: "area-15",
    drivers: {
      ...area15Credits,
      ...area15CreditSources,
      ...area15FundOffers,
      ...area15BadPublicity,
      ...area15Keywords,
      ...area15GainsAndCounters,
      ...area15Marks,
      ...area15Offers,
      ...area15AbilityPlays,
      ...area15WholeCosts,
      ...area15IgnoredCosts,
      ...area15PsiBids,
      ...area15Clicks,
      ...area15CostsInEffects,
      ...area15DamageCosts,
      ...area15FirstAndZero,
      ...area15OneCard,
      ...area15PaidTogether,
    },
  },
  {
    name: "area-12",
    drivers: {
      ...area12FirstNine,
      ...area12Abilities,
      ...area12Runner,
      ...area12Corp,
      ...area12Hosting,
      ...area12Targets,
      ...area12Advancing,
    },
  },
  { name: "area-12-per-advancement", drivers: area12PerAdvancement },
];

/**
 * A case whose run meets a recorded invariant problem needs its name written
 * out here: tests/debug/invariants-baseline.test.ts looks for a baseline entry's
 * test name in this file's source.
 */
const WRITTEN_TITLES: Record<string, string> = {
  "1.12.3.ex1":
    "CR 1.12.3.ex1: The Foundry's search shuffles away the cards Accelerated Beta Test was looking at, so they are not installed or trashed",
  "6.2.3.ex2":
    "CR 6.2.3.ex2: Slipstream moves the Runner to the innermost ice of a central server, whatever ice is outward of it",
  "7.4.7a.ex1":
    "CR 7.4.7a.ex1: after Bacterial Programming rearranges R&D the breach goes on from the top and Celebrity Gift is accessed again",
  "8.3.3b.ex1":
    "CR 8.3.3b.ex1: Cultivate trashes one of the top five cards of R&D, adds one to HQ and arranges the rest",
  "9.1.4.ex1":
    "CR 9.1.4.ex1: Compile puts Mayfly on the bottom of the stack first, so Mayfly's own end-of-run trash finds nothing",
  "9.1.4.ex1#b":
    "CR 9.1.4.ex1#b: Mayfly's end-of-run trash resolves first, so Compile has no program left to put back",
  "9.6.5b.ex2":
    "CR 9.6.5b.ex2: Tranquility Home Grid installed and rezzed by Architect Deployment Test gives nothing for its own install",
  "9.11.4e.ex1":
    "CR 9.11.4e.ex1: Architect installs PAD Campaign from the cards it looked at without rezzing it, and installs nothing with its second subroutine",
  "9.6.5d.ex1":
    "CR 9.6.5d.ex1: The Supplier installs Dyson Mem Chip first, so Underworld Contact sees 2 link when it resolves",
  "9.6.5d.ex1#b":
    "CR 9.6.5d.ex1#b: Underworld Contact resolves first with 1 link and gives nothing",
  "backstitching#4":
    "Ruling backstitching#4: Backstitching can bypass the ice Konjin makes the Runner encounter, because the run is still on the mark",
  "pinhole-threading#4":
    "Ruling pinhole-threading#4: Henry Phillips in HQ's root pays out when a subroutine is broken on ice Ganked! forced, during a Pinhole Threading run on HQ",
  "forced-encounters-forced-encounters-redirection":
    "Scenario forced-encounters-forced-encounters-redirection: Bullfrog moved during a forced encounter takes the run to its new server",
  "into-the-depths#4":
    "Ruling into-the-depths#4: Into the Depths counts Ice Wall twice when Cell Portal sends the Runner back to the outermost position",
  "networking#1":
    "Ruling networking#1: Networking added back to the grip is not trashed, so Aniccam does not draw",
  "events-after-derez":
    "Scenario events-after-derez: Saker is added to the grip to derez Kakugo during the encounter, and the run goes on",
  "pinhole-threading#4-b":
    "Ruling pinhole-threading#4-b: Henry Phillips beside Ganked! pays nothing, because the run is on HQ",
  "psych-mike#1":
    "Ruling psych-mike#1: Psych Mike pays for each R&D access, the same Hedge Fund through Shiro and then the run's breach",
  "8.1.4a-sadaka-facedown-crypt":
    "Scenario 8.1.4a-sadaka-facedown-crypt: Sadaka's second subroutine finds no resource to trash, because the facedown Crypt has no card type",
  "zahya-sadeghi-versatile-smuggler#1":
    "Ruling zahya-sadeghi-versatile-smuggler#1: Zahya Sadeghi counts each access of the run, Shiro's breach of R&D included",
  "masterwork-overinstall-boomerang-complex-case#a":
    "Scenario masterwork-overinstall-boomerang-complex-case#a: Boomerang's ability resolves first, choosing Tree Line, then Masterwork's draw with The Class Act, and the new Boomerang breaks Tree Line's subroutine",
  "masterwork-overinstall-boomerang-complex-case#b":
    "Scenario masterwork-overinstall-boomerang-complex-case#b: Masterwork's draw with The Class Act resolves first, then Boomerang's ability, choosing Tree Line, and the new Boomerang breaks Tree Line's subroutine",
  "tao-salonga-telepresence-magician#1":
    "Ruling tao-salonga-telepresence-magician#1: Tāo Salonga swaps Shiro to HQ during its breach of R&D, so the run goes on to HQ and breaches it",
};

/**
 * Observations the engine's state cannot show. They are not compared, so
 * they are named here and do not count as agreement.
 */
const UNOBSERVED: Record<string, string[]> = {
  // The engine takes the only installed program without asking the Corp.
  "fx-prevention-windows": [
    "1.14.5-sacrificial-construct-unused chooser(target)",
  ],
  "cr-examples-ch1": [
    "1.10.3c.ex1 legal(spend-two)",
    "1.10.3c.ex1 legal(spend-one)",
    "1.17.1a.ex1 threat",
  ],
  // 4.8.7.ex1 reads engine state, not a seat view, so it cannot say what the Runner learns.
  "cr-examples-ch4": ["4.8.7.ex1 runnerCanTell"],
  "cr-examples-ch8": ["8.3.3b.ex1 runnerCanTell"],
  "cr-examples-ch9": [
    "9.1.6c.ex1 used(Mimic)",
    "9.1.6c.ex1 used(Cyberfeeder)",
    "9.5.3a.ex1 legal(imp)",
    "9.5.3a.ex1 legal(decline)",
    "9.5.3a.ex1#b legal(imp)",
  ],
  // These happen inside one engine step, so nothing can be read between them.
  "area-15": [
    "1.10.4c-napd-overclock counters(Overclock,credit)",
    "10.6.2-fairchild-fund installed(Net Shield)",
    "1.16.2c-political-operative-x#a zone(PAD Campaign)",
    "1.16.2c-political-operative-x#a rezzed(PAD Campaign)",
    "1.16.2c-political-operative-x#a zone(PAD Campaign)",
    "9.2.8b-sebastiao-mr-stone runner.grip",
    "9.2.8b-sebastiao-mr-stone runner.grip",
    // Raymond Flint's breach of an empty HQ asks nothing, so the next question is already the Corp's.
    "9.2.8b-editorial-flint chooser(accident)",
  ],
  "rulings-sample-4": ["overclock#1 counters(Overclock,credit)"],
  // The engine gives no state to read these in, or no way to build the position.
  "rulings-sample-5": [
    "stavka#1 strength(Stavka)",
    "steelskin-scarring#3 zone(Steelskin Scarring)",
    "steelskin-scarring#3 runner.grip",
    "whitespace#2 counters(Overclock,credit)",
  ],
};

const differences = loadDifferences();
const OPEN = OPEN_VERDICTS;

function runCase(c: Case, driver: Driver): Comparison[] {
  const report = new Report();
  driver(report);
  return compare(c, report);
}

function differing(rows: Comparison[]) {
  return rows
    .filter((row) => !row.agrees && !row.unobserved)
    .map(({ key, expected, engine }) => ({ key, expected, engine }));
}

function exampleNumbers(chapter: string): string[] {
  const nodes = JSON.parse(
    readFileSync(join(process.cwd(), "vendor/cr-data/nodes.json"), "utf8"),
  ) as Array<{ kind: string; number: string }>;
  return nodes
    .filter((n) => n.kind === "example" && n.number.startsWith(`${chapter}.`))
    .map((n) => n.number);
}

/** Every ruling on the given cards at the cards pin, as `<card id>#<n>`. */
function rulingNames(cardIds: string[]): string[] {
  return cardIds.flatMap((id) => {
    const file = join(
      process.cwd(),
      "vendor/cards-data/rulings/rulings",
      `${id}.json`,
    );
    const { rulings } = JSON.parse(readFileSync(file, "utf8")) as {
      rulings: unknown[];
    };
    return rulings.map((_, i) => `${id}#${i + 1}`);
  });
}

for (const { name, chapter, drivers } of BATCHES) {
  const batch = loadBatch(name);
  const open = new Map(
    differences
      .filter((d) => d.batch === name && OPEN.has(d.verdict))
      .map((d) => [d.case, d]),
  );

  describe(`the engine agrees with a blind reading of ${batch.title} (read by ${batch.reader.name})`, () => {
    const kind = chapter ? "CR" : batch.scenarios ? "Scenario" : "Ruling";
    const scope = chapter
      ? `every example of CR chapter ${chapter} at the pin`
      : batch.scenarios
        ? "every scenario the batch lists"
        : "every ruling on the sampled cards at the pin that the batch does not list as later";
    it(`${scope} has an entry, and every position has a driver`, () => {
      const have = new Set(batch.cases.map((c) => c.example));
      const wanted = chapter
        ? exampleNumbers(chapter)
        : (batch.scenarios ?? rulingNames(batch.cards ?? []));
      expect(wanted.length).toBeGreaterThan(0);
      // Rulings a later cards pin added have no reading in this batch. The
      // batch names them, and `tests/baselines/rulings.json` tracks them.
      const later = batch.laterRulings ?? [];
      expect(later.filter((n) => !wanted.includes(n) || have.has(n))).toEqual(
        [],
      );
      expect(wanted.filter((n) => !have.has(n) && !later.includes(n))).toEqual(
        [],
      );
      const toRun = batch.cases.filter((c) => c.run !== false);
      expect(toRun.filter((c) => !drivers[c.id]).map((c) => c.id)).toEqual([]);
      for (const c of batch.cases.filter((c) => c.run === false)) {
        expect(c.skip, `${c.id} gives its reason`).toBeTruthy();
      }
    });

    for (const c of batch.cases) {
      if (c.run === false) continue;
      const title =
        WRITTEN_TITLES[c.id] ??
        `${kind} ${c.id}: ${c.steps!.map((s) => s.do).join(" ")}`;
      const known = open.get(c.id);
      if (known) {
        const filed =
          known.verdict === "engine-wrong"
            ? `filed, ${known.area}`
            : known.verdict === "cr-open"
              ? `the CR leaves it open: on the disagreement list; filed, ${known.area}`
              : `not yet read by cr-checker; filed, ${known.area}`;
        it.skip(`${title} (second reader differs; ${filed}, CR ${known.rule}: ${known.note})`, () => {
          expect(differing(runCase(c, drivers[c.id]!))).toEqual([]);
        });
        continue;
      }
      it(title, () => {
        const rows = runCase(c, drivers[c.id]!);
        expect(differing(rows)).toEqual([]);
        expect(
          rows
            .filter((row) => row.unobserved)
            .map((row) => `${c.id} ${row.key.split("::")[1]}`),
        ).toEqual(
          (UNOBSERVED[name] ?? []).filter((u) => u.startsWith(`${c.id} `)),
        );
      });
    }

    it("recorded differences still differ in the recorded way (remove the entry when the engine is fixed)", () => {
      for (const [id, known] of open) {
        const c = batch.cases.find((x) => x.id === id);
        expect(c, `differences.json names ${id}`).toBeTruthy();
        expect(differing(runCase(c!, drivers[id]!)), id).toEqual(
          known.observations,
        );
      }
      // One test plays every open position of its batch: over 100 in one.
    }, 120_000);
  });
}

describe("second reader: differences.json", () => {
  it("names a batch, a case, a rule and a note for every difference, and an area for each engine-wrong one", () => {
    const names = new Set(BATCHES.map((b) => b.name));
    for (const d of differences) {
      expect(names.has(d.batch), `${d.case}: batch`).toBe(true);
      expect(d.rule, `${d.case}: rule`).toMatch(/^\d+\.\d+/);
      expect(d.note.length, `${d.case}: note`).toBeGreaterThan(10);
      if (d.verdict === "engine-wrong") {
        expect(d.area, `${d.case}: area`).toBeTruthy();
      }
    }
  });
});
