/**
 * scripts/cards-release.ts (TL-rulings): pointing the engine at a cards
 * release for its engine check, and refusing a pin move that check did not
 * pass.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  repin,
  retagGuards,
  runName,
  verdict,
  type Run,
} from "../../scripts/cards-release.js";

const pin = JSON.parse(
  readFileSync("data/cards-pin.json", "utf8"),
) as Parameters<typeof repin>[0];

function run(over: Partial<Run>): Run {
  return {
    id: 1,
    display_title: runName("v9.9.9"),
    status: "completed",
    conclusion: "success",
    html_url: "https://example.invalid/run/1",
    created_at: "2026-12-15T00:00:00Z",
    ...over,
  };
}

describe("cards release check", () => {
  it("moves the pin's tag and both URLs that carry it", () => {
    const moved = repin(pin, "v9.9.9");
    expect(moved.tag).toBe("v9.9.9");
    expect(moved.rawBase.endsWith("/v9.9.9")).toBe(true);
    expect(moved.archiveUrl.endsWith("/v9.9.9")).toBe(true);
    // The notes name the release in words; they move too.
    expect(JSON.stringify(moved)).not.toContain(`"${pin.tag}`);
    expect(JSON.stringify(moved)).not.toMatch(
      new RegExp(`${pin.tag.replaceAll(".", "\\.")}(?![0-9])`),
    );
    expect(moved.required).toEqual(pin.required);
  });

  it("moves the tests' pin guards of the old tag only", () => {
    const text =
      'assertCardsPinnedTag("v1.1.1");\nassertCardsPinnedTag("v1.1.10");\nconst T = "v1.1.1";\n';
    expect(retagGuards(text, "v1.1.1", "v9.9.9")).toBe(
      'assertCardsPinnedTag("v9.9.9");\nassertCardsPinnedTag("v1.1.10");\nconst T = "v1.1.1";\n',
    );
  });

  it("refuses a tag that is not a release", () => {
    expect(() => repin(pin, "master")).toThrow(/not a release tag/);
  });

  it("lets the pin move when the tag's newest finished check passed", () => {
    expect(verdict([run({})], "v9.9.9").ok).toBe(true);
    const failedThenPassed = [
      run({ id: 1, conclusion: "failure", created_at: "2026-12-14T00:00:00Z" }),
      run({ id: 2, conclusion: "success", created_at: "2026-12-15T00:00:00Z" }),
    ];
    expect(verdict(failedThenPassed, "v9.9.9").ok).toBe(true);
  });

  it("blocks the pin move on a failed check, one still running, or none", () => {
    expect(verdict([run({ conclusion: "failure" })], "v9.9.9")).toMatchObject({
      ok: false,
      message: expect.stringMatching(/engine check failure/),
    });
    expect(
      verdict([run({ status: "in_progress", conclusion: null })], "v9.9.9"),
    ).toMatchObject({
      ok: false,
      message: expect.stringMatching(/still running/),
    });
    expect(verdict([], "v9.9.9")).toMatchObject({
      ok: false,
      message: expect.stringMatching(/no engine check has run/),
    });
    // Another tag's passed check does not count.
    expect(
      verdict([run({ display_title: runName("v9.9.8") })], "v9.9.9").ok,
    ).toBe(false);
  });

  it("blocks when a newer check failed after an older one passed", () => {
    const passedThenFailed = [
      run({ id: 1, conclusion: "success", created_at: "2026-12-14T00:00:00Z" }),
      run({ id: 2, conclusion: "failure", created_at: "2026-12-15T00:00:00Z" }),
    ];
    expect(verdict(passedThenFailed, "v9.9.9").ok).toBe(false);
  });

  it("blocks while a re-run is in progress after an older pass", () => {
    const passedThenRunning = [
      run({ id: 1, conclusion: "success", created_at: "2026-12-14T00:00:00Z" }),
      run({
        id: 2,
        status: "in_progress",
        conclusion: null,
        created_at: "2026-12-15T00:00:00Z",
      }),
    ];
    expect(verdict(passedThenRunning, "v9.9.9")).toMatchObject({
      ok: false,
      message: expect.stringMatching(/still running/),
    });
  });
});
