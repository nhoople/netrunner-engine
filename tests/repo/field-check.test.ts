/**
 * The field check (scripts/field-check.ts, docs/field-check.md): which places
 * open a choice, which changes it makes to one, and a whole run on a small
 * project with one label no test checks.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { changesTo } from "../../scripts/field-check/changes.js";
import {
  changedPlaces,
  changedSites,
  sitesIn,
  wrapSites,
} from "../../scripts/field-check/sites.js";

const state = {
  cards: { a: { title: "Ash" }, b: { title: "Biotic" }, c: { title: "Crick" } },
  corp: { hand: ["a", "b", "c"] },
};
const option = (id: string) => ({
  id: `take:${id}`,
  label: `Take ${state.cards[id as "a"].title}`,
  effect: { op: "do", action: { kind: "move", cardId: id, to: "hq", n: 1 } },
});
const change = (choice: Record<string, unknown>, name: string) =>
  changesTo(state, choice).get(name)!();

describe("the changes to a choice", () => {
  const choice = {
    sourceId: "s",
    chooser: "corp",
    options: [option("a"), option("b")],
    optionCountHidden: true,
  };

  it("names every setting of a choice of cards", () => {
    expect([...changesTo(state, choice).keys()]).toEqual([
      "who chooses",
      "offers all but the first option",
      "offers all but the last option",
      "offers one more card from the zone",
      "may decline",
      "option labels",
      "option effect move.to",
      "option effect move.n",
      "flag optionCountHidden",
    ]);
  });

  it("changes one setting and leaves the choice it was given alone", () => {
    const before = structuredClone(choice);
    expect(change(choice, "who chooses")).toEqual({
      ...choice,
      chooser: "runner",
    });
    expect(change(choice, "option effect move.to").options).toEqual(
      choice.options.map((o) => ({
        ...o,
        effect: { op: "do", action: { ...o.effect.action, to: "archives" } },
      })),
    );
    expect(change(choice, "flag optionCountHidden")).not.toHaveProperty(
      "optionCountHidden",
    );
    expect(choice).toEqual(before);
  });

  it("offers a card from the same zone that was not offered", () => {
    const { options } = change(choice, "offers one more card from the zone");
    expect(options).toEqual([...choice.options, option("c")]);
  });

  it("takes the decline option away, and keeps it when it drops a card", () => {
    const decline = { id: "decline", label: "Decline", effect: null };
    const may = { ...choice, options: [decline, option("a"), option("b")] };
    expect(change(may, "may not decline").options).toEqual(choice.options);
    expect(change(may, "offers all but the first option").options).toEqual([
      decline,
      option("b"),
    ]);
  });

  it("does not take a card named like a decline for one", () => {
    const table = {
      cards: {
        n1: { title: "No One Home", defId: "no-one-home" },
        p1: { title: "Docklands Pass", defId: "docklands-pass" },
      },
    };
    const cards = [
      { id: "take:no-one-home", label: "No One Home", effect: null },
      { id: "docklands-pass", label: "Docklands Pass", effect: null },
    ];
    const names = (options: unknown[]) => [
      ...changesTo(table, { options }).keys(),
    ];
    expect(names(cards)).toContain("may decline");
    expect(names(cards)).not.toContain("may not decline");
    expect(
      names([...cards, { id: "no", label: "Do not", effect: null }]),
    ).toContain("may not decline");
  });

  it("changes the count, the cards and the prompt of a payment", () => {
    const cost = {
      payer: "corp",
      candidates: ["a", "b"],
      count: 1,
      what: "trash",
    };
    expect(change(cost, "count")).toEqual({ ...cost, count: 2 });
    expect(change(cost, "who chooses")).toEqual({ ...cost, payer: "runner" });
    expect(change(cost, "offers one more card from the zone")).toEqual({
      ...cost,
      candidates: ["a", "b", "c"],
    });
    expect(change(cost, "may stop early")).toEqual({
      ...cost,
      anyNumber: true,
    });
    expect(change(cost, "prompt").what).not.toBe("trash");
  });
});

const SOURCE = `export function apply(s, kind) {
  switch (kind) {
    case "pick":
      openPendingChoose(s, {
        options: [],
      });
      return;
    case "trash":
      s.pendingTrashProgram = { candidates: [] };
      s.pendingTrashProgram = null;
  }
}
`;

describe("the places that open a choice", () => {
  it("finds each with its case and lines, and not a choice being cleared", () => {
    expect(
      sitesIn("src/a.ts", SOURCE).map(({ id, lines }) => ({ id, lines })),
    ).toEqual([
      { id: 'src/a.ts:4 ("pick")', lines: [3, 7] },
      { id: 'src/a.ts:9 ("trash")', lines: [8, 10] },
    ]);
  });

  it("picks the choices a diff changed, or only removed a line from", () => {
    const picked = (hunk: string) =>
      changedSites(
        "src/a.ts",
        SOURCE,
        changedPlaces(`+++ b/src/a.ts\n${hunk}`).get("src/a.ts")!,
      ).map((s) => s.id);
    expect(picked("@@ -5 +5 @@")).toEqual(['src/a.ts:4 ("pick")']);
    expect(picked("@@ -6 +5,0 @@")).toEqual(['src/a.ts:4 ("pick")']);
    expect(picked("@@ -8,2 +7,0 @@")).toEqual([]);
    expect(picked("@@ -0,0 +1,13 @@")).toHaveLength(2);
  });

  it("wraps each and moves no line", () => {
    const wrapped = wrapSites("src/a.ts", SOURCE);
    expect(wrapped).toContain(
      `s.pendingTrashProgram = globalThis.__fieldCheck(s, "src/a.ts:9 (\\"trash\\")", { candidates: [] });`,
    );
    expect(wrapped).toContain(
      `globalThis.__fieldOpened("src/a.ts:4 (\\"pick\\")", openPendingChoose(s, globalThis.__fieldCheck(`,
    );
    expect(wrapped.split("\n")).toHaveLength(SOURCE.split("\n").length);
  });
});

describe("a whole run", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Runs the check on a project of one choice, with `checks` as its test's last lines and `more` source. */
  function run(checks: string, more = "", moved = false) {
    dir = mkdtempSync(join(tmpdir(), "field-check-test-"));
    mkdirSync(join(dir, "src"));
    mkdirSync(join(dir, "tests"));
    symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules"));
    writeFileSync(join(dir, "package.json"), `{ "type": "module" }`);
    writeFileSync(
      join(dir, "src/pick.ts"),
      `export const openPendingChoose = (s: any, choice: any) => {
  if (s.pendingChoice) return false;
  s.pendingChoice = choice;
  return true;
};
export function pick(s: any) {
  openPendingChoose(s, {
    chooser: "corp",
    options: [{ id: "x", label: "Take it", effect: { kind: "gain", n: 1 } }],
  });
}
${more}`,
    );
    writeFileSync(
      join(dir, "tests/pick.test.ts"),
      `import { expect, it } from "vitest";
import { pick } from "../src/pick";
it("offers it", async () => {
  const s: any = {};
  pick(s);
  ${checks}
});
`,
    );
    if (moved) {
      const git = (...args: string[]) =>
        execFileSync(
          "git",
          ["-c", "user.name=t", "-c", "user.email=t", ...args],
          {
            cwd: dir,
            stdio: "ignore",
          },
        );
      git("init");
      git("add", "src");
      git("commit", "--no-verify", "--no-gpg-sign", "-m", "x");
      git("mv", "src/pick.ts", "src/moved.ts");
    }
    const result = spawnSync(
      join(process.cwd(), "node_modules/.bin/tsx"),
      [
        join(process.cwd(), "scripts/field-check.ts"),
        ...(moved ? ["--base", "HEAD"] : ["--all"]),
      ],
      { cwd: dir, encoding: "utf8" },
    );
    const report = readFileSync(join(dir, "reports/field-check.md"), "utf8");
    return {
      status: result.status,
      listed: report.split("\n").filter((l) => l.startsWith("- ")),
    };
  }
  const EFFECT = `expect(s.pendingChoice.chooser).toBe("corp");
  expect(s.pendingChoice.options.map((o: any) => [o.id, o.effect.n])).toEqual([["x", 1]]);`;

  it("lists a label no test checks, and no other change", () => {
    expect(run(EFFECT)).toEqual({
      status: 1,
      listed: ["- src/pick.ts:7 (pick) — option labels"],
    });
  }, 60_000);

  it("lists nothing once a test checks the label", () => {
    expect(
      run(`${EFFECT}
  expect(s.pendingChoice.options[0].label).toBe("Take it");`),
    ).toEqual({ status: 0, listed: [] });
  }, 60_000);

  it("counts a failed expect.soft as a catch", () => {
    expect(
      run(`${EFFECT}
  expect.soft(s.pendingChoice.options[0].label).toBe("Take it");`),
    ).toEqual({ status: 0, listed: [] });
  }, 60_000);

  it("runs with more choices than an environment variable holds", () => {
    const more = Array.from(
      { length: 4000 },
      (_, n) => `function unopened${n}(s: any) { openPendingChoose(s, {}); }\n`,
    ).join("");
    expect(run(EFFECT, more).listed).toHaveLength(4001);
  }, 60_000);

  it("counts a choice its opener refused as one no test opens", () => {
    const more = `export function again(s: any) {
  openPendingChoose(s, { chooser: "corp", options: [] });
}
`;
    const { again, listed } = {
      again: "src/pick.ts:13 (again)",
      ...run(
        `(await import("../src/pick")).again(s);
  ${EFFECT}
  expect(s.pendingChoice.options[0].label).toBe("Take it");`,
        more,
      ),
    };
    expect(listed).toEqual([`- ${again}`]);
  }, 60_000);

  it("checks each choice of a file that only moved", () => {
    expect(run("", "", true).listed).toContain("- src/moved.ts:7 (pick)");
  }, 60_000);

  it("claims nothing from a test that fails with nothing changed", () => {
    const { status, listed } = run(`${EFFECT}
  expect(1).toBe(2);`);
    expect(status).toBe(1);
    expect(listed.at(-1)).toBe("- tests/pick.test.ts > offers it");
    expect(listed.slice(0, -1)).not.toHaveLength(0);
    for (const line of listed.slice(0, -1))
      expect(line).toMatch(/: tests\/pick\.test\.ts$/);
  }, 60_000);

  it("claims nothing from a file whose worker died", () => {
    const { listed } = run(`${EFFECT}
  if ((globalThis as any).ran) process.kill(process.pid, "SIGKILL");
  (globalThis as any).ran = true;`);
    expect(listed).toContain("- tests/pick.test.ts (did not finish)");
    expect(listed).toContain(
      "- src/pick.ts:7 (pick) — option labels: tests/pick.test.ts",
    );
  }, 60_000);
});
