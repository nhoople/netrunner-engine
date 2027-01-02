/**
 * How long scripts/download.mjs keeps asking: GitHub's 503 answers outlasted
 * the 30 seconds it used to wait three times (engine#1318, engine#1323), so
 * it keeps asking for about 5 minutes. The clock here is a fake one, so no test
 * waits. What counts as worth another try is tested on the real scripts in
 * tests/repo/download-retry.test.ts.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { download } from "../../scripts/download.mjs";

const MINUTE = 60_000;
/** The fake time at which each request was sent, from the first. */
let asked: number[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  asked = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** GitHub answers 503 until `healthyAt`, then sends the file. */
function outageUntil(healthyAt: number): void {
  const start = Date.now();
  vi.stubGlobal("fetch", () => {
    const at = Date.now() - start;
    asked.push(at);
    return Promise.resolve(
      at < healthyAt
        ? new Response("unavailable", { status: 503 })
        : new Response("the file"),
    );
  });
}

/** What the download came to, with the fake clock run until it ended. */
async function outcome(): Promise<string> {
  const ended = download("https://example.invalid/file").then(
    (file) => file.toString(),
    (error: Error) => error.message,
  );
  await vi.runAllTimersAsync();
  return ended;
}

it.each([0.75, 2, 4.5])(
  "gets the file after GitHub answers 503 for %s minutes",
  async (minutes) => {
    outageUntil(minutes * MINUTE);
    expect(await outcome()).toBe("the file");
  },
);

it("gives up after about 5 minutes of 503, and never leaves more than a minute between two tries", async () => {
  outageUntil(Infinity);
  expect(await outcome()).toBe("HTTP 503 for https://example.invalid/file");
  expect(asked.map((ms) => ms / 1000)).toEqual([
    0, 2, 6, 14, 30, 62, 122, 182, 242, 302,
  ]);
});
