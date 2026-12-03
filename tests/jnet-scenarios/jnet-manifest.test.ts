/**
 * Shape of tests/jnet/manifest.json (CR audit tool 1.8). The jnet ports
 * themselves run quarantined (`npm run test:jnet`); this native test keeps
 * the classification of deferred scenarios well formed, each entry pointing
 * at a test file that exists and holds its tests, and the generated status in
 * docs/jnet-test-ports.md in step with it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Entry {
  status: string;
  reason?: string;
  classification?: string;
  classificationBasis?: string;
  classificationNote?: string;
  crCite?: string;
  engineBugArea?: string;
  disagreementNote?: string;
  localFile?: string | null;
  nativeTestFile?: string | null;
  title?: string;
  titles?: string[];
}

const manifest = JSON.parse(
  readFileSync(new URL("../jnet/manifest.json", import.meta.url), "utf8"),
) as Record<string, Entry>;

const STATUSES = new Set([
  "ported",
  "adapted",
  "promoted",
  "deferred",
  "disagreement",
]);
const CLASSES = new Set(["no-board", "agrees", "engine-bug"]);
const CITE = /^\d+\.\d+/;

const TAG = /\/\/\s*jnet:\s*(\S+)/g;
const TEST = /\b(?:it|test)(?:\.\w+)*\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/gs;

/** The title of the first test after each `// jnet: <key>` comment, by key. */
export function taggedTitles(source: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const tag of source.matchAll(TAG)) {
    TEST.lastIndex = tag.index! + tag[0].length;
    const test = TEST.exec(source);
    if (!test) continue;
    const title = test[2]!.replace(/\\(.)/g, "$1");
    found.set(tag[1]!, [...(found.get(tag[1]!) ?? []), title]);
  }
  return found;
}

/**
 * What is wrong with each entry's test file: a localFile or nativeTestFile
 * that does not exist, a file with no `// jnet:` comment for the entry, and a
 * localFile whose tests under that comment are not exactly the entry's
 * title (or titles).
 */
export function fileProblems(
  entries: Record<string, Entry>,
  read: (path: string) => string | null,
): string[] {
  const problems: string[] = [];
  for (const [key, e] of Object.entries(entries)) {
    for (const field of ["localFile", "nativeTestFile"] as const) {
      const path = e[field];
      if (path === undefined || path === null) continue;
      const source = read(path);
      if (source === null) {
        problems.push(`${key}: ${field} ${path} does not exist`);
        continue;
      }
      const titles = taggedTitles(source).get(key);
      if (!titles) {
        problems.push(`${key}: ${path} has no test under "// jnet: ${key}"`);
        continue;
      }
      if (field !== "localFile") continue;
      const want = [...(e.titles ?? (e.title === undefined ? [] : [e.title]))];
      if (JSON.stringify(want.sort()) !== JSON.stringify([...titles].sort())) {
        problems.push(
          `${key}: title ${JSON.stringify(want)} but ${path} tests ${JSON.stringify(titles)}`,
        );
      }
    }
  }
  return problems;
}

const readRepoFile = (path: string): string | null => {
  const url = new URL(`../../${path}`, import.meta.url);
  return existsSync(url) ? readFileSync(url, "utf8") : null;
};

describe("jnet manifest classification", () => {
  it("uses only the known statuses", () => {
    const bad = Object.entries(manifest).filter(
      ([, e]) => !STATUSES.has(e.status),
    );
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it("gives every disagreement a CR cite and a note on the two readings", () => {
    const bad = Object.entries(manifest)
      .filter(([, e]) => e.status === "disagreement")
      .filter(
        ([, e]) =>
          !CITE.test(e.crCite ?? "") || !(e.disagreementNote ?? "").trim(),
      );
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it("classifies deferred scenarios only with the known classes", () => {
    const bad = Object.entries(manifest).filter(
      ([, e]) =>
        e.classification !== undefined &&
        (e.status !== "deferred" || !CLASSES.has(e.classification)),
    );
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it("backs every agrees and engine-bug entry with a CR cite, a basis, and a note", () => {
    const bad = Object.entries(manifest)
      .filter(
        ([, e]) =>
          e.classification === "agrees" || e.classification === "engine-bug",
      )
      .filter(
        ([, e]) =>
          !CITE.test(e.crCite ?? "") ||
          !["probe", "code"].includes(e.classificationBasis ?? "") ||
          !(e.classificationNote ?? "").trim() ||
          (e.classification === "engine-bug" &&
            !(e.engineBugArea ?? "").trim()),
      );
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it("points every entry at a test file that exists and holds its tests under its title", () => {
    expect(fileProblems(manifest, readRepoFile)).toEqual([]);
  });

  it("names an entry whose test file is missing or whose title is not its test's", () => {
    const source = [
      "// jnet: a/kept",
      'it("keeps the hand", () => {});',
      "// jnet: a/retitled",
      "it(",
      '  "the Corp gains 1 credit",',
      "  () => {},",
      ");",
    ].join("\n");
    const read = (path: string) => (path === "t.test.ts" ? source : null);
    expect(
      fileProblems(
        {
          "a/kept": {
            status: "ported",
            localFile: "t.test.ts",
            title: "keeps the hand",
          },
          "a/retitled": {
            status: "ported",
            localFile: "t.test.ts",
            title: "Hyoubu gains 1 credit",
          },
          "a/gone": { status: "ported", localFile: "gone.test.ts", title: "x" },
          "a/untagged": { status: "deferred", nativeTestFile: "t.test.ts" },
        },
        read,
      ),
    ).toEqual([
      'a/retitled: title ["Hyoubu gains 1 credit"] but t.test.ts tests ["the Corp gains 1 credit"]',
      "a/gone: localFile gone.test.ts does not exist",
      'a/untagged: t.test.ts has no test under "// jnet: a/untagged"',
    ]);
  });

  it("keeps the generated status in docs/jnet-test-ports.md current", () => {
    const generated = execFileSync(
      process.execPath,
      ["scripts/jnet-status.mjs"],
      {
        encoding: "utf8",
      },
    ).trimEnd();
    const doc = readFileSync("docs/jnet-test-ports.md", "utf8");
    expect(doc).toContain(generated);
  });
});
