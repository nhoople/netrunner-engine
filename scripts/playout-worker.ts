/** Worker thread for scripts/playout-pool.ts: plays each task it is sent. */
import { parentPort } from "node:worker_threads";
import { setApplyHook } from "../src/debug/applyHook.js";
import { playTask, type PlayoutTask } from "./playout-pool.js";

setApplyHook(null);
parentPort!.on("message", (t: PlayoutTask) => {
  parentPort!.postMessage(playTask(t));
});
