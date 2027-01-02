/**
 * The scripts that download pinned data (scripts/fetch-cr-data.mjs,
 * scripts/fetch-cards-data.mjs, scripts/cards-release.ts, through
 * scripts/download.mjs): an answer that is wrong only for a moment (HTTP 5xx,
 * 429, a dropped connection) is asked for again, and any other error stops the
 * script at once. Each test runs the real script in a copied folder against a
 * server on this machine, so nothing reaches the internet.
 */
import { execFile, execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { runName } from "../../scripts/cards-release.js";

const SCRIPTS = resolve(import.meta.dirname, "../../scripts");
const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
/** The tries scripts/download.mjs makes before it gives up. */
const TRIES = 10;

const work = mkdtempSync(join(tmpdir(), "download-retry-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const RULES = Buffer.from(JSON.stringify({ rules: "x".repeat(2000) }));

/** A cards archive shaped like GitHub's: one top folder holding data/. */
const ARCHIVE = (() => {
  const pool = join(work, "cards-1/data/rules/pool.json");
  mkdirSync(dirname(pool), { recursive: true });
  writeFileSync(pool, "{}");
  execFileSync("tar", ["-czf", join(work, "cards.tgz"), "-C", work, "cards-1"]);
  return readFileSync(join(work, "cards.tgz"));
})();

/** GitHub's list of the cards repo's engine checks: v2 passed. */
const RUNS = Buffer.from(
  JSON.stringify({
    workflow_runs: [
      {
        id: 1,
        display_title: runName("v2"),
        status: "completed",
        conclusion: "success",
        html_url: "https://example.invalid/run/1",
        created_at: "2026-12-15T00:00:00Z",
      },
    ],
  }),
);

type Answer = (res: ServerResponse, body: Buffer) => void;

const status =
  (code: number): Answer =>
  (res) =>
    res.writeHead(code).end("not the file");
/** The connection drops before any answer. */
const dropped: Answer = (res) => res.destroy();
/** The connection drops after half of the file. */
const cutShort: Answer = (res, body) => {
  res.writeHead(200, { "content-length": body.length });
  res.write(body.subarray(0, body.length / 2), () => res.destroy());
};

interface Script {
  /** The command after `node`, run in the copied folder. */
  args: (origin: string) => string[];
  body: Buffer;
  /** Checks that the script did its work with the whole file. */
  done: (root: string, stdout: string) => void;
}

/** Sends cards-release.ts's calls to the GitHub API to `origin` instead. */
function githubAt(origin: string): string {
  return `data:text/javascript,${encodeURIComponent(`
    const real = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const asked = new Request(input, init);
      const { pathname, host } = new URL(asked.url);
      if (host !== "api.github.com") throw new Error("not GitHub: " + host);
      return real(new Request("${origin}" + pathname, asked));
    };
  `)}`;
}

const SCRIPT = {
  "fetch-cr-data.mjs": {
    args: () => ["scripts/fetch-cr-data.mjs"],
    body: RULES,
    done: (root) =>
      expect(readFileSync(join(root, "vendor/cr-data/index.json"))).toEqual(
        RULES,
      ),
  },
  "fetch-cards-data.mjs": {
    args: () => ["scripts/fetch-cards-data.mjs"],
    body: ARCHIVE,
    done: (root) => {
      const vendor = join(root, "vendor/cards-data");
      expect(readFileSync(join(vendor, "rules/pool.json"), "utf8")).toBe("{}");
      expect(
        JSON.parse(readFileSync(join(vendor, "PIN.json"), "utf8")).source,
      ).toBe("archive");
    },
  },
  "cards-release.ts": {
    args: (origin) => [
      "--import",
      TSX,
      "--import",
      githubAt(origin),
      "scripts/cards-release.ts",
      "verify",
      "HEAD",
    ],
    body: RUNS,
    done: (_root, stdout) =>
      expect(stdout).toContain("cards v2: engine check passed"),
  },
} satisfies Record<string, Script>;

type Name = keyof typeof SCRIPT;
const NAMES = Object.keys(SCRIPT) as Name[];

/** A folder with the scripts, whose pins name `origin`: cards v1 at HEAD, v2 now. */
function copyOfRepo(origin: string): string {
  const root = join(mkdtempSync(join(work, "run-")), "engine");
  cpSync(SCRIPTS, join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "data"));
  const write = (name: string, value: object) =>
    writeFileSync(join(root, name), JSON.stringify(value));
  write("package.json", { type: "module" });
  write("data/cr-pin.json", {
    tag: "v1",
    rawBase: origin,
    files: ["data/index.json"],
  });
  const cards = { archiveUrl: `${origin}/cards.tgz` };
  write("data/cards-pin.json", { ...cards, tag: "v1" });
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t", ...args], {
      cwd: root,
    });
  git("init", "-q");
  git("add", "data");
  git("-c", "commit.gpgsign=false", "commit", "-qm", "pin");
  write("data/cards-pin.json", { ...cards, tag: "v2" });
  return root;
}

interface Result {
  code: number;
  stdout: string;
  stderr: string;
  /** The headers of each request, in order. */
  asked: IncomingHttpHeaders[];
  /** The address the script names in its messages. */
  url: string;
  root: string;
}

/**
 * Runs the script against a server that gives the listed answers in turn, then
 * the file. With `always`, it gives the last answer forever.
 */
async function run(
  name: Name,
  answers: Answer[],
  always = false,
): Promise<Result> {
  const script: Script = SCRIPT[name];
  const asked: IncomingHttpHeaders[] = [];
  let path = "";
  const server = createServer((req, res) => {
    path = req.url ?? "";
    const answer =
      answers[asked.length] ?? (always ? answers.at(-1) : undefined);
    asked.push(req.headers);
    if (answer) answer(res, script.body);
    else res.end(script.body);
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const root = copyOfRepo(origin);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DOWNLOAD_RETRY_WAIT_MS: "1",
      GH_TOKEN: "test-token",
    };
    delete env.CARDS_DATA_ROOT;
    const ran = await new Promise<{
      code: number;
      stdout: string;
      stderr: string;
    }>((ended) => {
      execFile(
        process.execPath,
        script.args(origin),
        { cwd: root, env },
        (error, stdout, stderr) =>
          ended({ code: error ? Number(error.code) : 0, stdout, stderr }),
      );
    });
    const url =
      name === "cards-release.ts"
        ? `https://api.github.com${path}?per_page=100`
        : `${origin}${path}`;
    return { ...ran, asked, url, root };
  } finally {
    server.close();
  }
}

describe.each(NAMES)("%s", (name) => {
  it.each([
    ["answers 503", status(503)],
    ["answers 429 (too many requests)", status(429)],
    ["drops the connection", dropped],
    ["drops the connection halfway through the file", cutShort],
  ])(
    "succeeds when the server %s twice and then sends the file",
    async (_what, answer) => {
      const result = await run(name, [answer, answer]);
      expect(result.code, result.stderr).toBe(0);
      expect(result.asked).toHaveLength(3);
      SCRIPT[name].done(result.root, result.stdout);
      // Every try sends the same headers.
      const [first, ...later] = result.asked;
      for (const headers of later) expect(headers).toEqual(first);
    },
  );

  it(`fails after ${TRIES} tries, each after a wait no shorter than the last, when the server always answers 503`, async () => {
    const result = await run(name, [status(503)], true);
    expect(result.code).toBe(1);
    expect(result.asked).toHaveLength(TRIES);
    expect(result.stderr).toContain(`Error: HTTP 503 for ${result.url}\n`);
    // The test's first wait is 1 ms. How long the waits come to in all is
    // tested in tests/repo/download-wait.test.ts.
    expect(
      [...result.stderr.matchAll(/again in ([\d.]+) s/g)].map((m) =>
        Number(m[1]),
      ),
    ).toEqual([0.001, 0.002, 0.004, 0.008, 0.016, 0.03, 0.03, 0.03, 0.03]);
  });

  it(`fails after ${TRIES} tries when the server always drops the connection`, async () => {
    const result = await run(name, [dropped], true);
    expect(result.code).toBe(1);
    expect(result.asked).toHaveLength(TRIES);
    expect(result.stderr).toContain("fetch failed");
  });
});

it.each(["fetch-cr-data.mjs", "fetch-cards-data.mjs"] as const)(
  "%s asks once for a wrong pin (404) and fails, naming the status and the address",
  async (name) => {
    const result = await run(name, [status(404)], true);
    expect(result.code).toBe(1);
    expect(result.asked).toHaveLength(1);
    expect(result.stderr).toContain(`Error: HTTP 404 for ${result.url}\n`);
  },
);

it("cards-release.ts asks once on a 404 and reads it as no engine check", async () => {
  const result = await run("cards-release.ts", [status(404)], true);
  expect(result.asked).toHaveLength(1);
  expect(result.stdout).toContain("cards v2: no engine check has run");
  expect(result.code).toBe(1);
});

it("cards-release.ts asks once on a 403 and fails, naming the status and the address", async () => {
  const result = await run("cards-release.ts", [status(403)], true);
  expect(result.asked).toHaveLength(1);
  expect(result.stderr).toContain(`Error: HTTP 403 for ${result.url}\n`);
  expect(result.code).toBe(1);
});

it("cards-release.ts sends its token and names itself", async () => {
  const { asked } = await run("cards-release.ts", []);
  expect(asked[0]).toMatchObject({
    accept: "application/vnd.github+json",
    authorization: "Bearer test-token",
    "user-agent": "netrunner-engine-cards-release",
  });
});
