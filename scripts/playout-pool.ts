/**
 * Plays (format, seed) playouts across worker threads for scripts/playouts.ts.
 *
 * Each worker (scripts/playout-worker.ts) plays one playout at a time and
 * posts back its `PlayoutResult`; the pool hands it the next one. Results come
 * back in format order, then seed order, so the output does not depend on the
 * job count. `jobs` 1 plays in this process, as the script always did.
 */
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { setApplyHook } from "../src/debug/applyHook.js";
import {
  FORMATS,
  playout,
  type Format,
  type PlayoutResult,
} from "../tests/playout/harness.js";

export interface PlayoutTask {
  format: Format;
  seed: number;
  steps: number;
  /**
   * Record the game's card coverage (tests/playout/card-coverage.ts). The
   * pool then plays every task on a worker that hooks the engine for the
   * ability fire recorder (scripts/ability-fire-register.ts), one job too.
   */
  coverage?: boolean;
}

/** One less than the machine's cores, at least 1, at most `tasks`. */
export function defaultJobs(tasks: number): number {
  return Math.max(1, Math.min(tasks, availableParallelism() - 1));
}

function order(a: PlayoutResult, b: PlayoutResult): number {
  return (
    FORMATS.indexOf(a.format) - FORMATS.indexOf(b.format) || a.seed - b.seed
  );
}

export async function playAll(
  tasks: PlayoutTask[],
  jobs: number,
  onResult?: (result: PlayoutResult) => void,
): Promise<PlayoutResult[]> {
  const results: PlayoutResult[] = [];
  const workers = Math.max(1, Math.min(jobs, tasks.length));
  const coverage = tasks.some((t) => t.coverage);
  if (workers === 1 && !coverage) {
    setApplyHook(null);
    for (const t of tasks) {
      const result = playout(t.format, t.seed, t.steps);
      results.push(result);
      onResult?.(result);
    }
    return results.sort(order);
  }
  let next = 0;
  const run = () =>
    new Promise<void>((resolve, reject) => {
      // The workers load TypeScript through tsx, as `tsx scripts/playouts.ts` does.
      const worker = new Worker(
        new URL("./playout-worker.ts", import.meta.url),
        {
          execArgv: [
            ...process.execArgv,
            "--import",
            "tsx",
            ...(coverage
              ? [
                  "--import",
                  fileURLToPath(
                    new URL("./ability-fire-register.ts", import.meta.url),
                  ),
                ]
              : []),
          ],
        },
      );
      const send = () => {
        if (next < tasks.length) worker.postMessage(tasks[next++]);
        else void worker.terminate().then(() => resolve());
      };
      worker.on("message", (result: PlayoutResult) => {
        results.push(result);
        onResult?.(result);
        send();
      });
      worker.on("error", reject);
      worker.on("online", send);
    });
  await Promise.all(Array.from({ length: workers }, run));
  return results.sort(order);
}
