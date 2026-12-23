/**
 * The record of checked rulings (part of CR audit tool 1.14):
 * tests/rulings/ruling-checks.json, whose fields scripts/ruling-checks.mjs
 * describes. A new cards or CR pin that changes a checked ruling, replaces
 * it, or drops a rule it was judged by fails here: check that ruling again
 * and save the result with `node scripts/ruling-checks.mjs add`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  changelogRules,
  fingerprint,
  formatRecord,
  pinnedRuling,
  RECORD_PATH,
  recordProblems,
  rulingsTouched,
} from "../../scripts/ruling-checks.mjs";
import type { RulingCheck } from "../../scripts/ruling-checks.mjs";
import { loadIndexNumbers, loadNodes } from "../cr-citations/cr-citations.js";

const text = readFileSync(RECORD_PATH, "utf8");
const checks = (JSON.parse(text) as { checks: Record<string, RulingCheck> })
  .checks;

describe("the record of checked rulings", () => {
  it("fits the rulings and the CR at the pins", () => {
    const numbers = new Set(Object.keys(loadIndexNumbers()));
    expect(recordProblems(checks, pinnedRuling, numbers)).toEqual([]);
  });

  it("is written as the script writes it", () => {
    expect(text).toBe(formatRecord(checks));
  });
});

describe("what the record refuses", () => {
  const ruling = { question: "Can it?", answer: "Yes." };
  const good: RulingCheck = {
    cr: "26.03",
    checked: "2026-12-23",
    verdict: "holds",
    rules: ["1.2.1"],
    hash: fingerprint(ruling),
  };
  const problems = (entry: object, pinned: object | undefined = ruling) =>
    recordProblems(
      { "card#1": entry as RulingCheck },
      () => pinned,
      new Set(["1.2.1"]),
    );

  it("takes a complete entry", () => {
    expect(problems(good)).toEqual([]);
    expect(problems({ ...good, verdict: "gap", reason: "Why." })).toEqual([]);
    expect(problems({ ...good, verdict: "followed", reason: "Why." })).toEqual(
      [],
    );
  });

  it.each([
    ["a ruling changed since its check", good, { ...ruling, answer: "No." }],
    ["a replaced ruling", good, { ...ruling, supersededBy: 2 }],
    [
      "an unknown verdict",
      { ...good, verdict: "fine", reason: "Why." },
      ruling,
    ],
    [
      "an outdated entry without a reason",
      { ...good, verdict: "outdated" },
      ruling,
    ],
    [
      "a gap with a blank reason",
      { ...good, verdict: "gap", reason: " " },
      ruling,
    ],
    [
      "a followed ruling without a reason",
      { ...good, verdict: "followed" },
      ruling,
    ],
    ["a missing date", { ...good, checked: undefined }, ruling],
    ["a malformed date", { ...good, checked: "12/23/2026" }, ruling],
    ["a day that does not exist", { ...good, checked: "2026-02-30" }, ruling],
    ["a rule the pinned CR lacks", { ...good, rules: ["99.9"] }, ruling],
    ["a field the record does not have", { ...good, text: "Yes." }, ruling],
  ])("refuses %s", (_, entry, pinned) => {
    expect(problems(entry, pinned)).toHaveLength(1);
  });

  it("refuses a ruling the cards pin does not have", () => {
    expect(
      recordProblems(
        { "no-such-card#1": good },
        pinnedRuling,
        new Set(["1.2.1"]),
      ),
    ).toEqual(["no-such-card#1: no such ruling at the cards pin"]);
  });
});

describe("a new CR version's changelog", () => {
  it("names the rules by their pinned numbers, and lists the new ones apart", () => {
    const yaml =
      "- text: Updated {ref:rule_decline_to_steal,sec_golden_rules}. Added {ref:rule_brand_new}.";
    expect(changelogRules(yaml, loadNodes())).toEqual({
      touched: ["1.17.3d", "1.2"],
      unknown: ["rule_brand_new"],
    });
  });

  it("finds the rulings that rest on a changed rule, or on one inside or around it", () => {
    const entry = (rules: string[]) =>
      ({ verdict: "holds", rules }) as RulingCheck;
    const found = rulingsTouched(
      {
        "same#1": entry(["9.2.8"]),
        "inside#1": entry(["1.1", "9.2.8d"]),
        "around#1": entry(["9.2"]),
        "beside#1": entry(["9.2.80", "9.20", "9.2.7"]),
      },
      ["9.2.8"],
    );
    expect(found.map((f) => f.key)).toEqual(["same#1", "inside#1", "around#1"]);
  });
});
