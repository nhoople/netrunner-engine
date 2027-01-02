/**
 * Procedure write guard (CR audit Phase 2, guard 1).
 *
 * Moving a card between zones, hosting it, rezzing it, or moving the Runner
 * is a CR procedure (8.2, 8.5, 8.8, 10.3.1g, ch. 6). Each one belongs in a
 * shared helper that runs the whole procedure. This test counts the code in
 * src/** that writes procedure-owned state directly (see tests/state/direct-writes.ts
 * for what counts as a write and which state types own each property).
 *
 * The baseline tests/baselines/direct-writes.json is keyed by file and
 * property, with a count, not by line, so edits elsewhere in a file don't
 * churn it. It may only shrink:
 *   - a count above the baseline fails: route the write through the helper;
 *   - a count below the baseline fails until the baseline is lowered with
 *       UPDATE_DIRECT_WRITES=1 npx vitest run tests/state/procedure-write-guard.test.ts
 *     which refuses to raise any count.
 * Raising a count needs a hand edit of the baseline and a dated reason in
 * its `raised` list.
 *
 * A card's location (`zone` and the zone lists) is written only by `moveCard`
 * in src/state/zones.ts (slice MV, CR 4.1.1c, 4.1.2b): no other helper module
 * may write it, and each area removes its own entries from the baseline.
 *
 * Credits are paid and lost only by src/state/keywordsAndCredits/spendCredits.ts
 * (CR 1.10.3b, 1.10.3c). The credit writes left in the baseline begin a game.
 *
 * Counters on a card, of every type and the credits hosted there too, are
 * placed, moved and removed only by src/state/counters/counters.ts (CR 1.9.2).
 *
 * The allowlist names the helper modules. A Phase 3 area adds its helper
 * module here, from its area folder (`src/state/<area>/<procedure>.ts`), and
 * the area's entries leave the baseline.
 * `src/state/uninstallAndPosition/runPosition.ts` is the run-position helper
 * already (CR 6.2.4, 6.2.6); this guard replaces the regex guard that was in
 * tests/state/run/ice-uninstalled-during-run.test.ts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COUNTER_PROPERTIES,
  countWrites,
  CREDIT_PROPERTIES,
  ROOT,
  scanDirectWrites,
  TRACKED_PROPERTIES,
  type WriteCounts,
} from "./direct-writes.js";

const BASELINE_PATH = join(ROOT, "tests/baselines/direct-writes.json");
const REGENERATE =
  "UPDATE_DIRECT_WRITES=1 npx vitest run tests/state/procedure-write-guard.test.ts";

/**
 * A card's location: its `zone` and the zone lists that hold its id. Only
 * `moveCard` in src/state/zones.ts writes them, so the two always agree
 * (CR 4.1.1c, 4.1.2b). No other helper module is allowed these; every other
 * writer stays in the baseline until its area routes it through `moveCard`.
 */
const LOCATION_PROPERTIES: readonly string[] = [
  "zone",
  "hand",
  "deck",
  "discardPile",
  "scoreArea",
  "installed",
  "ice",
  "root",
  "removedFromGame",
];

/** What only its own procedure writes, a helper module of another one never. */
const OWN_PROCEDURE_ONLY: readonly string[] = [
  ...LOCATION_PROPERTIES,
  ...CREDIT_PROPERTIES,
  ...COUNTER_PROPERTIES,
  "tags",
  "badPublicity",
  "clicks",
];

/** Every other tracked property. */
const ALL_BUT_LOCATION = TRACKED_PROPERTIES.filter(
  (p) => !OWN_PROCEDURE_ONLY.includes(p),
);

/** Helper modules allowed to write the listed properties. */
const ALLOWLIST: Array<{
  path: string;
  properties: readonly string[];
  why: string;
}> = [
  {
    path: "src/state/zones.ts",
    properties: LOCATION_PROPERTIES,
    why: "moveCard, the one writer of a card's location (CR 4.1.1c, 4.1.2b)",
  },
  {
    path: "src/state/keywordsAndCredits/spendCredits.ts",
    properties: CREDIT_PROPERTIES,
    why: "spendCredits and loseCredits, the one way credits are paid or lost (CR 1.10.3b, 1.10.3c)",
  },
  {
    path: "src/state/turnAndActions/clickHooks.ts",
    properties: ["clicks"],
    why: "spendClicks and loseClicks, the one way clicks are spent or lost (CR 1.11.3)",
  },
  {
    path: "src/state/keywordsAndCredits/gainCredits.ts",
    properties: ["credits"],
    why: "gainCredits, the one way a player gains credits (CR 1.10.3a)",
  },
  {
    path: "src/state/keywordsAndCredits/recurringCredits.ts",
    properties: ["recurringCredits"],
    why: "the one way recurring credits are placed and refilled (CR 1.10.5a)",
  },
  {
    path: "src/state/keywordsAndCredits/tags.ts",
    properties: ["tags"],
    why: "giveTags and removeTags, the one way tags are taken or removed (CR 10.5.1, 10.5.4)",
  },
  {
    path: "src/state/keywordsAndCredits/badPublicity.ts",
    properties: ["badPublicity"],
    why: "the one way the Corp takes, removes, hosts or starts with bad publicity (CR 10.6.1)",
  },
  {
    path: "src/state/counters/counters.ts",
    properties: [...COUNTER_PROPERTIES, "recurringCredits"],
    why: "placeCounters, removeCounters and moveCounters, the one way counters of any type come and go (CR 1.9.2); a card's recurring credits return to the bank with them (CR 1.12.1)",
  },
  {
    path: "src/state/turnAndActions/break.ts",
    properties: ALL_BUT_LOCATION,
    why: "the break helper (area 11)",
  },
  {
    path: "src/state/uninstallAndPosition/uninstall.ts",
    properties: ALL_BUT_LOCATION,
    why: "the uninstall helper (area 2)",
  },
  {
    path: "src/state/uninstallAndPosition/rearrange.ts",
    properties: ALL_BUT_LOCATION,
    why: "the rearrange helper (area 2)",
  },
  {
    path: "src/state/hostingAndTrash/host.ts",
    properties: ALL_BUT_LOCATION,
    why: "the hosting helper (area 1)",
  },
  {
    path: "src/state/hostingAndTrash/trash.ts",
    properties: ALL_BUT_LOCATION,
    why: "the trash helper (area 1)",
  },
  {
    path: "src/state/install/installCorp.ts",
    properties: ALL_BUT_LOCATION,
    why: "the Corp install procedure (area 5): a card installs unrezzed (CR 8.5.2), and install and rez (CR 8.5.15)",
  },
  {
    path: "src/state/install/installRunner.ts",
    properties: ALL_BUT_LOCATION,
    why: "the Runner install procedure (area 6): a Runner card installs faceup and is never rezzed (CR 8.5.4)",
  },
  {
    path: "src/state/rez/rez.ts",
    properties: ALL_BUT_LOCATION,
    why: "the rez step (area 7, its first part built in slice 5d): the cost is paid, then the card turns faceup and counts as rezzed (CR 8.1.2e)",
  },
  {
    path: "src/state/rez/active.ts",
    properties: ["rezzed", "faceup"],
    why: "a card active without a rez (area 7, slice 7b): an agenda in a score area, a card turned into a counter (CR 8.1.2c, 10.1.4)",
  },
  {
    path: "src/state/swap/swap.ts",
    properties: ALL_BUT_LOCATION,
    why: "the swap helper (area 3): a swapped card enters unrezzed (CR 8.8.4a)",
  },
  {
    path: "src/state/setupAndEnd/gameEnd.ts",
    properties: ["winner", "winReason"],
    why: "endGame, the one writer of the winner: the first win condition met ends the game (CR 1.7.1)",
  },
  {
    path: "src/state/uninstallAndPosition/runPosition.ts",
    properties: ["position", "attackedServerId"],
    why: "setRunnerPosition / noteIceUninstalled / addOutermostIce / addIceAt (CR 6.2.4, 6.2.6)",
  },
];

function allowed(file: string, property: string): boolean {
  return ALLOWLIST.some(
    (a) =>
      (a.path.endsWith("/") ? file.startsWith(a.path) : file === a.path) &&
      a.properties.includes(property),
  );
}

type Baseline = {
  _comment: string;
  raised: Array<{
    date: string;
    file: string;
    property: string;
    reason: string;
  }>;
  counts: WriteCounts;
};

function readBaseline(): Baseline {
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline;
}

const writes = scanDirectWrites();
const SAMPLE = "tests/fixtures/direct-writes-sample.ts";
const outside = writes.filter((w) => !allowed(w.file, w.property));
const found = countWrites(outside);

function flatten(c: WriteCounts): Map<string, number> {
  const m = new Map<string, number>();
  for (const [file, props] of Object.entries(c)) {
    for (const [p, n] of Object.entries(props)) m.set(`${file} ${p}`, n);
  }
  return m;
}

if (process.env.UPDATE_DIRECT_WRITES) {
  const base = readBaseline();
  const before = flatten(base.counts);
  const raised = [...flatten(found)].filter(
    ([k, n]) => n > (before.get(k) ?? 0),
  );
  if (raised.length > 0) {
    throw new Error(
      `refusing to raise direct-write counts: ${raised.map(([k, n]) => `${k} ${before.get(k) ?? 0}→${n}`).join(", ")}`,
    );
  }
  writeFileSync(
    BASELINE_PATH,
    JSON.stringify({ ...base, counts: found }, null, 2) + "\n",
  );
}

describe("procedure write guard (CR audit Phase 2)", () => {
  // It reads all of src/ (1.4 to 2.6 s on an idle machine, 2026-12-10), so a
  // loaded machine can pass vitest's 5 s default (TL-test-speed).
  it(
    "sees assignments through casts, compound assignment, mutators and reassignment",
    { timeout: 30_000 },
    () => {
      const at = (file: string, property: string, text: RegExp): boolean =>
        writes.some(
          (w) =>
            w.file === file && w.property === property && text.test(w.text),
        );
      // No src/ file writes through a cast since area 2 (Mind Game's −1 was
      // the last), so a fixture checks it.
      const sample = scanDirectWrites(SAMPLE);
      const inSample = (property: string, text: RegExp): boolean =>
        sample.some((w) => w.property === property && text.test(w.text));
      expect(inSample("position", /as \{ position/)).toBe(true);
      expect(inSample("position", /-=/)).toBe(true);
      expect(inSample("attackedServerId", /!\.attackedServerId/)).toBe(true);
      expect(sample.every((w) => w.property !== "label")).toBe(true);
      expect(
        at(
          "src/state/uninstallAndPosition/runPosition.ts",
          "position",
          /\+= 1/,
        ),
      ).toBe(true);
      expect(
        writes.some((w) => w.kind === "mutate" && w.property === "discardPile"),
      ).toBe(true);
      expect(
        writes.some((w) => w.kind === "assign" && /\.filter\(/.test(w.text)),
      ).toBe(true);
    },
  );

  it("a card's zone or zone list written outside zones.ts fails the guard, even in a helper module (CR 4.1.1c, 4.1.2b)", () => {
    const sample = scanDirectWrites(SAMPLE);
    const location = sample.filter((w) =>
      LOCATION_PROPERTIES.includes(w.property),
    );
    expect(location.map((w) => w.property).sort()).toEqual(["hand", "zone"]);
    for (const w of location) {
      expect(allowed("src/state/zones.ts", w.property)).toBe(true);
      expect(allowed("src/effects/sample.ts", w.property)).toBe(false);
      for (const helper of ALLOWLIST) {
        if (helper.path === "src/state/zones.ts") continue;
        expect(allowed(helper.path, w.property), helper.path).toBe(false);
      }
    }
    // A helper module still writes what it owns: host.ts the host links.
    expect(allowed("src/state/hostingAndTrash/host.ts", "hostId")).toBe(true);
    expect(allowed("src/state/hostingAndTrash/host.ts", "hostedCardIds")).toBe(
      true,
    );
    // And no helper module writes a location today.
    const helperLocationWrites = writes
      .filter(
        (w) =>
          w.file !== "src/state/zones.ts" &&
          ALLOWLIST.some((a) => a.path === w.file) &&
          LOCATION_PROPERTIES.includes(w.property),
      )
      .map((w) => `${w.file}:${w.line} ${w.text}`);
    expect(helperLocationWrites).toEqual([]);
  });

  it("credits gained, paid or lost outside gainCredits.ts and spendCredits.ts fail the guard, even in a helper module (CR 1.10.3a, 1.10.3b, 1.10.3c)", () => {
    const credit = scanDirectWrites(SAMPLE).filter((w) =>
      CREDIT_PROPERTIES.includes(w.property),
    );
    // The payments and the gain.
    expect(credit.map((w) => w.property)).toEqual([
      "credits",
      "recurringCredits",
      "badPublicityFund",
      "credits",
    ]);
    for (const w of credit) {
      const helpers = ALLOWLIST.filter((a) => allowed(a.path, w.property));
      expect(helpers.map((a) => a.path)).toEqual([
        "src/state/keywordsAndCredits/spendCredits.ts",
        ...(w.property === "credits"
          ? ["src/state/keywordsAndCredits/gainCredits.ts"]
          : []),
        // Placing and refilling them is not paying (CR 1.10.5a).
        ...(w.property === "recurringCredits"
          ? [
              "src/state/keywordsAndCredits/recurringCredits.ts",
              "src/state/counters/counters.ts",
            ]
          : []),
      ]);
    }
    const pool = outside.filter((w) => w.property === "credits");
    expect(
      pool.filter((w) => !/^src\/(cards\/shortGame|demo\/)/.test(w.file)),
    ).toEqual([]);
  });

  it("tags given or removed outside tags.ts fail the guard, even in a helper module (CR 10.5.1, 10.5.4)", () => {
    const given = scanDirectWrites(SAMPLE).filter((w) => w.property === "tags");
    expect(given.map((w) => w.text)).toEqual([
      "state.runner.tags += 1",
      "state.runner.tags = 0",
    ]);
    expect(
      ALLOWLIST.filter((a) => allowed(a.path, "tags")).map((a) => a.path),
    ).toEqual(["src/state/keywordsAndCredits/tags.ts"]);
    expect(
      outside
        .filter((w) => w.property === "tags")
        .map((w) => `${w.file}:${w.line}`),
    ).toEqual([]);
  });

  it("bad publicity given or removed outside badPublicity.ts fails the guard (CR 10.6.1)", () => {
    const given = scanDirectWrites(SAMPLE).filter(
      (w) => w.property === "badPublicity",
    );
    expect(given.map((w) => w.text)).toEqual([
      "state.corp.badPublicity = (state.corp.badPublicity ?? 0) + 1",
      "state.corp.badPublicity = 0",
    ]);
    expect(
      ALLOWLIST.filter((a) => allowed(a.path, "badPublicity")).map(
        (a) => a.path,
      ),
    ).toEqual(["src/state/keywordsAndCredits/badPublicity.ts"]);
    expect(
      outside
        .filter((w) => w.property === "badPublicity")
        .map((w) => `${w.file}:${w.line}`),
    ).toEqual([]);
  });

  it("a counter of any type placed or removed outside counters.ts fails the guard, even in a helper module or through a computed key (CR 1.9.2, 1.12.1)", () => {
    const placed = scanDirectWrites(SAMPLE).filter((w) =>
      COUNTER_PROPERTIES.includes(w.property),
    );
    const byHand = (property: string): string[] => [
      `card.${property} = (card.${property} ?? 0) + 1`,
      `card.${property} = 0`,
      // `card[key] = 1`, where `key` may be any of the six.
      "card[key] = 1",
    ];
    for (const property of COUNTER_PROPERTIES) {
      expect(
        placed.filter((w) => w.property === property).map((w) => w.text),
      ).toEqual(byHand(property));
      expect(
        ALLOWLIST.filter((a) => allowed(a.path, property)).map((a) => a.path),
      ).toEqual(["src/state/counters/counters.ts"]);
    }
    expect(
      outside
        .filter((w) => COUNTER_PROPERTIES.includes(w.property))
        .map((w) => `${w.file}:${w.line} ${w.text}`),
    ).toEqual([]);
  });

  it("clicks spent or lost outside clickHooks.ts fail the guard (CR 1.11.3, 1.11.3b)", () => {
    const taken = scanDirectWrites(SAMPLE).filter(
      (w) => w.property === "clicks",
    );
    // The gain is not counted.
    expect(taken.map((w) => w.text)).toEqual(["state.runner.clicks -= 1"]);
    expect(
      ALLOWLIST.filter((a) => allowed(a.path, "clicks")).map((a) => a.path),
    ).toEqual(["src/state/turnAndActions/clickHooks.ts"]);
  });

  it("does not count a public-view object's fields", () => {
    // src/state/types/publicView.ts PublicView ice/root entries carry `rezzed`; api/library builds them.
    expect(writes.every((w) => !w.file.startsWith("src/state/types/"))).toBe(
      true,
    );
  });

  it("writes outside the helper modules are at most the recorded counts", () => {
    const base = flatten(readBaseline().counts);
    const over = [...flatten(found)]
      .filter(([k, n]) => n > (base.get(k) ?? 0))
      .map(([k, n]) => {
        const [file, property] = k.split(" ");
        const sites = outside
          .filter((w) => w.file === file && w.property === property)
          .map((w) => `    ${w.file}:${w.line} ${w.text}`);
        return `${k}: ${n} > ${base.get(k) ?? 0}\n${sites.join("\n")}`;
      });
    expect(
      over,
      "new direct write(s) to procedure-owned state: call the shared helper instead " +
        "(or, if no helper exists yet, raise the count by hand with a dated reason in `raised`)",
    ).toEqual([]);
  });

  it("the baseline only shrinks: a lowered count is recorded", () => {
    const now = flatten(found);
    const stale = [...flatten(readBaseline().counts)]
      .filter(([k, n]) => (now.get(k) ?? 0) < n)
      .map(([k, n]) => `${k}: ${now.get(k) ?? 0} < ${n}`);
    expect(
      stale,
      `direct writes removed: lower the baseline with ${REGENERATE}`,
    ).toEqual([]);
  });

  it("every raised count has a date and a reason", () => {
    for (const r of readBaseline().raised) {
      expect(r.date, JSON.stringify(r)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.reason.length, JSON.stringify(r)).toBeGreaterThan(10);
    }
  });

  it("run position writes outside runPosition.ts are the recorded ones (CR 6.2.4, 6.2.6)", () => {
    // Was the regex guard in tests/state/run/ice-uninstalled-during-run.test.ts, which
    // missed `+=`, `-=` and cast writes.
    // Since area 2 every position and attacked-server write goes through
    // runPosition.ts (CR 6.2.6, 6.2.8).
    const outsideRunPosition = outside
      .filter(
        (w) => w.property === "position" || w.property === "attackedServerId",
      )
      .map((w) => `${w.file}:${w.line} ${w.text}`);
    expect(outsideRunPosition).toEqual([]);
  });
});
