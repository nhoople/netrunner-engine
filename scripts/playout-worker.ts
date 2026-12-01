/** Worker thread for scripts/playout-pool.ts: plays each task it is sent. */
import { parentPort } from "node:worker_threads";
import { setApplyHook } from "../src/debug/applyHook.js";
import { playout } from "../tests/playout/harness.js";
import type { PlayoutTask } from "./playout-pool.js";

setApplyHook(null);
parentPort!.on("message", (t: PlayoutTask) => {
  parentPort!.postMessage(playout(t.format, t.seed, t.steps));
});
