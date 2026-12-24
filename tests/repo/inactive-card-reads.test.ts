/**
 * An installed Corp card's ability is read through the shared "is it active"
 * check (FX-facedown-upgrades; CR 1.8.3a, 1.8.4a, 9.1.7).
 *
 * A facedown Red Herrings once raised the price of a steal, so the Runner
 * learned what the facedown card was (CR 10.2.2a). This fails when new code
 * reads such an ability without `installedAbilitiesActive`: see tests/repo/inactive-card-reads.ts.
 *
 * tests/baselines/inactive-card-reads.json lists the reads that were there
 * before the guard, all read through for this slice. It only shrinks:
 *   - `ownTest`: the function tests `rezzed` itself. Move it to the shared
 *     check when you change it;
 *   - `noTest`: it tests nothing, because the card is known to be active, its
 *     caller asks, or CR 9.1.8 keeps the ability active on an inactive card.
 * When a read goes away, regenerate it:
 *   UPDATE_INACTIVE_CARD_READS=1 npx vitest run tests/repo/inactive-card-reads.test.ts
 * That refuses to add an entry. If a new read is right without the check (a
 * CR 9.1.8 exception, or a card that must be rezzed there), add it to the
 * list by hand and give the reason in the pull request.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  corpAbilityFields,
  scanInactiveCardReads,
} from "./inactive-card-reads.js";
import type { InactiveCardRead } from "./inactive-card-reads.js";

const SAMPLE = "tests/fixtures/inactive-card-reads-sample.ts";
const BASELINE = join(
  process.cwd(),
  "tests/baselines/inactive-card-reads.json",
);
const UPDATE = process.env.UPDATE_INACTIVE_CARD_READS === "1";

type Baseline = Record<InactiveCardRead["kind"], Record<string, string[]>>;

const KINDS = ["ownTest", "noTest"] as const;

/** `<file>#<function>` to the fields it reads, both sorted. */
function bySite(
  reads: readonly InactiveCardRead[],
  kind: InactiveCardRead["kind"],
): Record<string, string[]> {
  const sites = new Map<string, Set<string>>();
  for (const r of reads.filter((x) => x.kind === kind)) {
    const site = `${r.file}#${r.fn}`;
    sites.set(site, (sites.get(site) ?? new Set()).add(r.field));
  }
  return Object.fromEntries(
    [...sites]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([site, fields]) => [site, [...fields].sort()]),
  );
}

/** Every `<kind> <site> <field>` in `a` that is not in `b`. */
function missingFrom(a: Baseline, b: Baseline): string[] {
  return KINDS.flatMap((kind) =>
    Object.entries(a[kind]).flatMap(([site, fields]) =>
      fields
        .filter((f) => !(b[kind][site] ?? []).includes(f))
        .map((f) => `${kind} ${site} ${f}`),
    ),
  );
}

describe("an installed Corp card's ability is read through installedAbilitiesActive (CR 1.8.4a, 9.1.7)", () => {
  const fields = corpAbilityFields();

  it("sees a test of the read's own, no test at all, a destructured field, and a second read that the check does not cover", () => {
    const reads = scanInactiveCardReads(fields, SAMPLE);
    expect(reads.map((r) => [r.kind, r.fn, r.field, r.line])).toEqual([
      ["ownTest", "ownTest", "rootTrashCostIncreaseThisServer", 11],
      ["noTest", "noTestAtAll", "trashAdditionalCost", 15],
      ["noTest", "destructured", "onAgendaScoredOrStolen", 19],
      ["noTest", "checksOnlyOneOfTwo", "trashAdditionalCost", 45],
    ]);
  });

  const reads = scanInactiveCardReads(fields);

  it("no new code reads an ability of an installed Corp card without the check", () => {
    const now: Baseline = {
      ownTest: bySite(reads, "ownTest"),
      noTest: bySite(reads, "noTest"),
    };
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline;
    const lines = new Map(
      reads.map((r) => [`${r.kind} ${r.file}#${r.fn} ${r.field}`, r.line]),
    );
    expect(
      missingFrom(now, baseline).map((x) => `${x} (line ${lines.get(x)})`),
      "Call installedAbilitiesActive(state, cardId) before this read. A facedown card's ability does nothing (CR 1.8.4a, 9.1.7).",
    ).toEqual([]);
    if (UPDATE) writeFileSync(BASELINE, `${JSON.stringify(now, null, 2)}\n`);
    else {
      expect(
        missingFrom(baseline, now),
        "These reads are gone: regenerate the baseline (see the top of this file).",
      ).toEqual([]);
    }
  });
});
