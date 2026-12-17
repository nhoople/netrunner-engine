/**
 * Playouts played to the end (TL-full-games).
 *
 * The playouts CI, each area's check and the weekly known-failure list use
 * stop after `PLAYOUT_STEPS` (200) actions, about 15–30 turns, so the
 * endgame is barely reached. A separate weekly run
 * (.github/workflows/full-games.yml, scripts/full-games.ts) plays the same
 * seeds with a safety cap of `FULL_GAME_STEPS` and reports, without failing:
 * - how many games finish, per format;
 * - how each finished game was won (CR 1.7), as the engine records it in
 *   `winReason`;
 * - each rule break found after step 200, tagged with the CR audit area that
 *   clears it (`areaTagger`), and split against the full-game known list
 *   (tests/fixtures/playout-seeds-full-games.json, TL-full-games-known):
 *   new this week, already known, and known but no longer happening.
 *
 * A seed's first 200 steps are the same game the 200-step runs play, so a
 * failure before step 200 is theirs and is left out here.
 */
import { OPEN_AREAS } from "../known-failures/areas.js";
import { areaTagger, failureShape } from "../known-failures/known-failures.js";
import {
  FULL_GAME_FORMATS,
  PLAYOUT_STEPS,
  failureKey,
  readFullGameSeeds,
  weeklyKey,
  type PlayoutResult,
  type SeedEntry,
  type SeedsFile,
} from "./harness.js";

/** The safety cap of a full-game playout. */
export const FULL_GAME_STEPS = 2000;

/** How a game was won, grouped as CR 1.7 groups the win conditions. */
const WIN_CONDITIONS = [
  "agenda points",
  "flatline",
  "empty R&D",
  "other",
] as const;
export type WinCondition = (typeof WIN_CONDITIONS)[number];

/**
 * The CR 1.7 win condition of an engine `winReason`: agenda points
 * (1.7.2a), flatline (1.7.2b), the Corp unable to draw from an empty R&D
 * (1.7.2c), or other: a card's own win condition (CR 1.2.1) or a draw
 * (1.7.1a). The engine has no concession, so none is ever recorded. Null
 * when the game did not end.
 */
export function winCondition(
  reason: PlayoutResult["winReason"],
): WinCondition | null {
  switch (reason) {
    case null:
      return null;
    case "corp_agenda":
    case "runner_agenda":
      return "agenda points";
    case "flatline":
      return "flatline";
    case "empty_rd":
      return "empty R&D";
    case "corp_alternate":
    case "runner_alternate":
    case "draw":
      return "other";
  }
}

export interface RuleBreak {
  format: PlayoutResult["format"];
  seed: number;
  code: string;
  step: number;
  detail: string;
  /** The area that clears it, or null when a person must tag it. */
  area: string | null;
}

/**
 * The failures at step 200 or later: what only a game played past the
 * 200-step budget can find. Each is tagged with its area by `tag`.
 */
export function breaksAfter200(
  results: readonly PlayoutResult[],
  tag?: (code: string, detail: string) => string | null,
): RuleBreak[] {
  const areaOf = tag ?? areaTagger();
  return results.flatMap((r) =>
    r.failures
      .filter((f) => f.step >= PLAYOUT_STEPS)
      .map((f) => ({
        format: r.format,
        seed: r.seed,
        code: f.code,
        step: f.step,
        detail: f.detail,
        area: areaOf(f.code, f.detail),
      })),
  );
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function percent(part: number, whole: number): string {
  return whole === 0 ? "–" : `${Math.round((100 * part) / whole)}%`;
}

/** Ends a game early: the three failures `playout` stops on. */
const STOPPING = new Set(["CRASH", "REFUSED", "NO_LEGAL_ACTION"]);

/**
 * The weekly report, in Markdown: finish rate and steps per format, win
 * conditions per format, and the rule breaks after step 200 by area, split
 * against the full-game known list (`fullGameCheck`). Its first line is a
 * hidden marker (`newBreaksMarker`) that the meta repo's `/sync` status
 * reads from the weekly issue.
 */
export function fullGameReport(
  results: readonly PlayoutResult[],
  steps: number,
  tag?: (code: string, detail: string) => string | null,
  known: SeedsFile = readFullGameSeeds(),
): string {
  const check = fullGameCheck(results, known, steps, tag);
  const lines: string[] = [newBreaksMarker(check.fresh), ""];
  const formats = FULL_GAME_FORMATS.filter((f) =>
    results.some((r) => r.format === f),
  );
  const finished = results.filter((r) => r.finished);
  lines.push(
    `${results.length} playouts played to the end, with a safety cap of ${steps} steps: ${finished.length} finished (${percent(finished.length, results.length)}).`,
    "",
    newBreaksLine(check, known),
    "",
    "### Finish rate",
    "",
    "| Format | Played | Finished | Finish rate | Median steps (finished) | Longest (finished) | Stopped by a break | Reached the cap |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const format of formats) {
    const played = results.filter((r) => r.format === format);
    const done = played.filter((r) => r.finished);
    const stopped = played.filter(
      (r) => !r.finished && r.failures.some((f) => STOPPING.has(f.code)),
    );
    const capped = played.filter(
      (r) => !r.finished && !r.failures.some((f) => STOPPING.has(f.code)),
    );
    const doneSteps = done.map((r) => r.steps);
    lines.push(
      `| ${format} | ${played.length} | ${done.length} | ${percent(done.length, played.length)} | ${median(doneSteps) ?? "–"} | ${doneSteps.length ? Math.max(...doneSteps) : "–"} | ${stopped.length} | ${capped.length} |`,
    );
  }

  lines.push(
    "",
    "### How the finished games were won (CR 1.7)",
    "",
    `| Format | ${WIN_CONDITIONS.join(" | ")} |`,
    `|---|${WIN_CONDITIONS.map(() => "---").join("|")}|`,
  );
  for (const format of formats) {
    const counts = WIN_CONDITIONS.map(
      (c) =>
        finished.filter(
          (r) => r.format === format && winCondition(r.winReason) === c,
        ).length,
    );
    lines.push(`| ${format} | ${counts.join(" | ")} |`);
  }
  const unrecorded = finished.filter((r) => winCondition(r.winReason) === null);
  if (unrecorded.length > 0)
    lines.push(
      "",
      `${unrecorded.length} finished game(s) have no win reason recorded, so no column counts them: ${unrecorded.map((r) => `${r.format} ${r.seed}`).join(", ")}.`,
    );
  lines.push(
    "",
    "Agenda points is CR 1.7.2a, flatline 1.7.2b, empty R&D 1.7.2c; other is a card's own win condition (CR 1.2.1) or a draw (1.7.1a). The engine has no concession, so none is counted.",
  );

  lines.push(...breaksSection(results, steps, known, check));
  return `${lines.join("\n")}\n`;
}

/** The full-game known list's file, for people. */
const KNOWN_FILE = "tests/fixtures/playout-seeds-full-games.json";

/** A break's key on the known list: format, seed and code (`weeklyKey`). */
function keyOf(b: {
  format: PlayoutResult["format"];
  seed: number;
  code: string;
}) {
  return weeklyKey(b.format, b.seed, b.code);
}

export interface FullGameCheck {
  /** Breaks after step 200 that the known list does not hold. */
  fresh: RuleBreak[];
  /** Breaks after step 200 that the known list holds. */
  known: RuleBreak[];
  /**
   * Known entries whose seed this run played, at the list's cap, without the
   * entry's code after step 200: a known entry that no longer happens must
   * leave the list. `--write-known` drops them, and adds a new break only
   * when the CR audit runs it after filing.
   * Empty when the run's cap is not the list's, since a shorter game may not
   * reach the break.
   */
  gone: SeedEntry[];
}

/**
 * Splits a full-game run's breaks after step 200 against the known list, on
 * format, seed and code, as the weekly 200-step run matches its list
 * (`weeklyCheck`): a step can move from one engine version to the next.
 */
export function fullGameCheck(
  results: readonly PlayoutResult[],
  list: SeedsFile,
  steps: number,
  tag?: (code: string, detail: string) => string | null,
): FullGameCheck {
  const listed = new Set(
    list.entries.map((e) => weeklyKey(e.format, e.deckSeed, e.code)),
  );
  const breaks = breaksAfter200(results, tag);
  const found = new Set(breaks.map(keyOf));
  const played = new Set(results.map((r) => `${r.format}#${r.seed}`));
  return {
    fresh: breaks.filter((b) => !listed.has(keyOf(b))),
    known: breaks.filter((b) => listed.has(keyOf(b))),
    gone:
      steps === list.steps
        ? list.entries.filter(
            (e) =>
              played.has(`${e.format}#${e.deckSeed}`) &&
              !found.has(weeklyKey(e.format, e.deckSeed, e.code)),
          )
        : [],
  };
}

/**
 * The report's first line, hidden in Markdown: the new breaks' keys
 * (`format#seed#code`, comma-separated, empty when none). The meta repo's
 * `.claude/skills/sync/status.sh` reads it from the latest report on the
 * weekly issue and warns while one of them is not on the known list.
 */
export function newBreaksMarker(fresh: readonly RuleBreak[]): string {
  return `<!-- full-games-known: new=${[...new Set(fresh.map(keyOf))].join(",")} -->`;
}

/** The report's one line on what is new. */
function newBreaksLine(check: FullGameCheck, list: SeedsFile): string {
  const known = check.known.length;
  return check.fresh.length === 0
    ? `**Nothing new this week.** ${known} break(s) after step ${PLAYOUT_STEPS}, all on the full-game known list (${list.entries.length} entries).`
    : `**New this week: ${check.fresh.length} break(s) after step ${PLAYOUT_STEPS} not on the full-game known list**, and ${known} already known (the list has ${list.entries.length} entries).`;
}

/** Breaks by area, then shape, most games first: one table row each. */
function areaTable(breaks: readonly RuleBreak[]): string[] {
  const lines = [
    "| Area | Failure (code and shape) | Games | Examples (format seed: code@step) |",
    "|---|---|---|---|",
  ];
  const order = [...OPEN_AREAS.map((a) => a.tag as string), "no area yet"];
  const byArea = (b: RuleBreak) => b.area ?? "no area yet";
  const areas = [...new Set(breaks.map(byArea))].sort(
    (a, b) =>
      (order.indexOf(a) + 1 || order.length + 1) -
      (order.indexOf(b) + 1 || order.length + 1),
  );
  for (const area of areas) {
    const shapes = new Map<string, RuleBreak[]>();
    for (const b of breaks.filter((x) => byArea(x) === area)) {
      const shape = failureShape(b.code, b.detail);
      shapes.set(shape, [...(shapes.get(shape) ?? []), b]);
    }
    for (const [shape, list] of [...shapes].sort(
      (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
    )) {
      const examples = list
        .slice(0, 3)
        .map((b) => `${b.format} ${b.seed}: ${failureKey(b)}`)
        .join("; ");
      lines.push(
        `| ${area} | \`${shape.replace(/\|/g, "\\|")}\` | ${list.length} | ${examples} |`,
      );
    }
  }
  return lines;
}

/** The three sections on the breaks after step 200. */
function breaksSection(
  results: readonly PlayoutResult[],
  steps: number,
  list: SeedsFile,
  { fresh, known, gone }: FullGameCheck,
): string[] {
  const lines: string[] = [
    "",
    `### Rule breaks after step ${PLAYOUT_STEPS}`,
    "",
    `Rule breaks after step ${PLAYOUT_STEPS}, split against the full-game known list (\`${KNOWN_FILE}\`) on format, seed and code. The area comes from the known-failure lists' tag for a failure of the same shape, or the tagger's rules for a shape no list has yet (tests/known-failures/known-failures.ts, \`areaTagger\`); "no area yet" needs a person to tag it. An invariant code is reported once per game, at its first step, so a code a game already broke before step ${PLAYOUT_STEPS} is not repeated here.`,
    "",
    `#### New this week (${fresh.length})`,
    "",
  ];
  if (fresh.length === 0) {
    lines.push("None: every break after step 200 is on the known list.");
  } else {
    lines.push(
      `${fresh.length} break(s) in ${new Set(fresh.map((b) => `${b.format}#${b.seed}`)).size} game(s). File each under its area in the CR audit's findings table, then add it to the known list: download this run's artifacts and run \`npm run playouts:full -- --merge <the full-games-*.json files> --write-known\`. Replay one with \`npm run playouts:full -- --formats <format> --from <seed> --seeds 1\`.`,
      "",
      ...areaTable(fresh),
    );
  }
  lines.push("", `#### Already known (${known.length})`, "");
  if (known.length === 0) lines.push("None.");
  else
    lines.push(
      `${known.length} break(s) on the known list happened again, in ${new Set(known.map((b) => `${b.format}#${b.seed}`)).size} game(s).`,
      "",
      ...areaTable(known),
    );
  lines.push("", `#### Known but no longer happening (${gone.length})`, "");
  if (steps !== list.steps)
    lines.push(
      `Not judged: this run's cap is ${steps} steps and the known list was recorded at ${list.steps}.`,
    );
  else if (gone.length === 0)
    lines.push(
      "None: every known entry whose game this run played happened again.",
    );
  else {
    const byGame = new Map(results.map((r) => [`${r.format}#${r.seed}`, r]));
    lines.push(
      `${gone.length} known entr${gone.length === 1 ? "y" : "ies"} did not happen: the list only shrinks, so drop them with \`npm run playouts:full -- --merge <the full-games-*.json files> --write-known\`. A game that now ends sooner, or stops on another break, also drops its entry.`,
      "",
      "| Area | Entry (format seed: code) | Recorded | This run's game |",
      "|---|---|---|---|",
    );
    for (const e of gone) {
      const r = byGame.get(`${e.format}#${e.deckSeed}`)!;
      const stop = r.failures.find((f) => STOPPING.has(f.code));
      const game = r.finished
        ? `finished at step ${r.steps}`
        : stop
          ? `stopped at ${failureKey(stop)}`
          : `reached the cap (${r.steps})`;
      lines.push(
        `| ${e.area ?? "no area yet"} | ${e.format} ${e.deckSeed}: ${e.code} | ${e.recorded} | ${game} |`,
      );
    }
  }
  return lines;
}

/**
 * The known list after a run (`npm run playouts:full -- --write-known`): for
 * each (format, seed) the run played, that seed's entries become its breaks
 * after step 200, one per code, each keeping the date and area it was first
 * recorded with; a new one is tagged by `tag` (none when the tagger has no
 * area: tests/known-failures/ then fails until a person tags it). Entries
 * for seeds it did not play stay. Refuses a run at another cap than the
 * list's, which could drop an entry its game never reached.
 */
export function writeKnownList(
  results: readonly PlayoutResult[],
  list: SeedsFile,
  steps: number,
  today: string,
  tag?: (code: string, detail: string) => string | null,
): SeedsFile {
  if (steps !== list.steps)
    throw new Error(
      `--write-known records ${list.steps}-step full games only (the list's cap); this run played ${steps}`,
    );
  const played = new Set(results.map((r) => `${r.format}#${r.seed}`));
  const earlier = new Map(
    list.entries.map((e) => [weeklyKey(e.format, e.deckSeed, e.code), e]),
  );
  const kept = list.entries.filter(
    (e) => !played.has(`${e.format}#${e.deckSeed}`),
  );
  const seen = new Set<string>();
  const fresh: SeedEntry[] = [];
  for (const b of breaksAfter200(results, tag)) {
    const key = keyOf(b);
    if (seen.has(key)) continue;
    seen.add(key);
    const before = earlier.get(key);
    const area = before?.area ?? b.area ?? undefined;
    fresh.push({
      format: b.format,
      deckSeed: b.seed,
      step: b.step,
      code: b.code,
      recorded: before?.recorded ?? today,
      detail: b.detail,
      ...(area === undefined ? {} : { area }),
    });
  }
  const order = (e: SeedEntry) => FULL_GAME_FORMATS.indexOf(e.format);
  return {
    steps: list.steps,
    entries: [...kept, ...fresh].sort(
      (a, b) =>
        order(a) - order(b) ||
        a.deckSeed - b.deckSeed ||
        a.code.localeCompare(b.code),
    ),
  };
}
