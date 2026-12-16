/**
 * The engine's check of a cards release (TL-rulings).
 *
 * Each cards release tag starts the cards repo's "Engine check" workflow
 * (netrunner-cards-data .github/workflows/engine-check.yml). It checks out
 * this repo's master, points it at the new tag with `pin`, and runs the
 * ruling tests and the full-game playouts against it. Engine CI then runs
 * `verify` on every pull request: when the pull request moves
 * data/cards-pin.json to another tag, it passes only if that tag's engine
 * check passed. So a release the check failed on cannot be pinned.
 *
 *   npx tsx scripts/cards-release.ts pin <tag>
 *   npx tsx scripts/cards-release.ts verify [<base ref>]   # default origin/master
 *
 * `verify` reads the cards repo's runs from the GitHub API (GH_TOKEN, when
 * set, authenticates; the repo is public).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const PIN = "data/cards-pin.json";
const CARDS_REPO = "nhoople/netrunner-cards-data";
const WORKFLOW = "engine-check.yml";

/** The workflow's run name for a tag (its `run-name`). */
export function runName(tag: string): string {
  return `engine check ${tag}`;
}

interface CardsPin {
  tag: string;
  rawBase: string;
  archiveUrl: string;
  [key: string]: unknown;
}

/** The pin moved to `tag`: its tag and both URLs that carry it. */
export function repin(pin: CardsPin, tag: string): CardsPin {
  if (!/^v\d+\.\d+\.\d+$/.test(tag))
    throw new Error(`not a release tag: ${tag}`);
  const swap = (url: string) => {
    if (!url.endsWith(`/${pin.tag}`))
      throw new Error(`${url} does not end with the pinned tag ${pin.tag}`);
    return `${url.slice(0, -pin.tag.length)}${tag}`;
  };
  return {
    ...pin,
    tag,
    rawBase: swap(pin.rawBase),
    archiveUrl: swap(pin.archiveUrl),
  };
}

/** A workflow run as the GitHub API lists it. */
export interface Run {
  id: number;
  display_title: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
}

/**
 * Whether the pin may move to `tag`: the newest finished engine check of
 * that tag passed. A check still running, or none at all, blocks.
 */
export function verdict(
  runs: readonly Run[],
  tag: string,
): { ok: boolean; message: string } {
  const mine = runs
    .filter((r) => r.display_title === runName(tag))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const done = mine.find((r) => r.status === "completed");
  if (done?.conclusion === "success")
    return {
      ok: true,
      message: `cards ${tag}: engine check passed (${done.html_url})`,
    };
  if (done)
    return {
      ok: false,
      message: `cards ${tag}: the engine check ${done.conclusion} (${done.html_url}). Fix the cards or the engine, cut a new cards release, and pin that one.`,
    };
  if (mine.length > 0)
    return {
      ok: false,
      message: `cards ${tag}: the engine check is still running (${mine[0]!.html_url}). Re-run this check when it ends.`,
    };
  return {
    ok: false,
    message: `cards ${tag}: no engine check has run. Run it from the cards repo's Actions tab (Engine check, tag ${tag}).`,
  };
}

function readPin(): CardsPin {
  return JSON.parse(readFileSync(join(ROOT, PIN), "utf8")) as CardsPin;
}

async function listRuns(): Promise<Run[]> {
  const url = `https://api.github.com/repos/${CARDS_REPO}/actions/workflows/${WORKFLOW}/runs?per_page=100`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "netrunner-engine-cards-release",
  };
  if (process.env.GH_TOKEN)
    headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  const res = await fetch(url, { headers });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return ((await res.json()) as { workflow_runs: Run[] }).workflow_runs;
}

async function main(argv: string[]): Promise<number> {
  const [mode, arg] = argv;
  if (mode === "pin" && arg) {
    const pin = repin(readPin(), arg);
    writeFileSync(join(ROOT, PIN), `${JSON.stringify(pin, null, 2)}\n`);
    console.log(`${PIN}: cards ${arg}`);
    return 0;
  }
  if (mode === "verify") {
    const base = arg ?? "origin/master";
    const before = (
      JSON.parse(
        execFileSync("git", ["show", `${base}:${PIN}`], {
          cwd: ROOT,
          encoding: "utf8",
        }),
      ) as CardsPin
    ).tag;
    const now = readPin().tag;
    if (before === now) {
      console.log(`cards pin unchanged (${now}): nothing to check`);
      return 0;
    }
    const { ok, message } = verdict(await listRuns(), now);
    console.log(message);
    return ok ? 0 : 1;
  }
  console.error("usage: cards-release.ts pin <tag> | verify [<base ref>]");
  return 2;
}

if (resolve(process.argv[1] ?? "") === resolve(import.meta.filename))
  process.exit(await main(process.argv.slice(2)));
