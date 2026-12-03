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
 *   clears it (`areaTagger`, from the 200-step lists' hand-made tags).
 *
 * A seed's first 200 steps are the same game the 200-step runs play, so a
 * failure before step 200 is theirs and is left out here.
 */
import { OPEN_AREAS } from "../known-failures/areas.js";
import { areaTagger, failureShape } from "../known-failures/known-failures.js";
import {
  FORMATS,
  PLAYOUT_STEPS,
  failureKey,
  type PlayoutResult,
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
 * conditions per format, and the rule breaks after step 200 by area.
 */
export function fullGameReport(
  results: readonly PlayoutResult[],
  steps: number,
  tag?: (code: string, detail: string) => string | null,
): string {
  const lines: string[] = [];
  const formats = FORMATS.filter((f) => results.some((r) => r.format === f));
  const finished = results.filter((r) => r.finished);
  lines.push(
    `${results.length} playouts played to the end, with a safety cap of ${steps} steps: ${finished.length} finished (${percent(finished.length, results.length)}).`,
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

  const breaks = breaksAfter200(results, tag);
  lines.push("", `### Rule breaks after step ${PLAYOUT_STEPS}, by area`, "");
  if (breaks.length === 0) {
    lines.push(`None: no failure at step ${PLAYOUT_STEPS} or later.`);
  } else {
    lines.push(
      `${breaks.length} break(s) in ${new Set(breaks.map((b) => `${b.format}#${b.seed}`)).size} game(s). The area comes from the 200-step known-failure lists' tag for a failure of the same shape (tests/known-failures/known-failures.ts, \`areaTagger\`); "no area yet" needs a person to tag it. An invariant code is reported once per game, at its first step, so a code a game already broke before step ${PLAYOUT_STEPS} is not repeated here.`,
      "",
      "| Area | Failure (code and shape) | Games | Examples (format seed: code@step) |",
      "|---|---|---|---|",
    );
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
  }
  return `${lines.join("\n")}\n`;
}
