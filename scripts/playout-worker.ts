/** Worker thread for scripts/playout-pool.ts: plays each task it is sent. */
import { parentPort } from "node:worker_threads";
import { setApplyHook } from "../src/debug/applyHook.js";
import { recordGame } from "../tests/playout/card-coverage.js";
import { playout } from "../tests/playout/harness.js";
import type { PlayoutTask } from "./playout-pool.js";

setApplyHook(null);
parentPort!.on("message", (t: PlayoutTask) => {
  if (!t.coverage) {
    parentPort!.postMessage(playout(t.format, t.seed, t.steps));
    return;
  }
  const record = recordGame();
  const result = playout(t.format, t.seed, t.steps, undefined, record.applied, {
    end: record.end,
  });
  parentPort!.postMessage({ ...result, coverage: record.done() });
});
