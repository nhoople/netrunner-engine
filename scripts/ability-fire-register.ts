/**
 * Loaded with `--import` by the playout workers that record card coverage
 * (scripts/playout-pool.ts, `npm run playouts:full -- --coverage`): hooks
 * the engine for the ability fire recorder, as vitest does for the tests.
 *
 * It applies tests/setup/ability-fire-hooks.ts's `hookSource`, the same
 * transform the vitest plugin applies, to the engine files it hooks, before
 * any of them loads, and points the wrappers at
 * tests/ability-fire/recorder.ts. Node strips the types of the hooked
 * files (`module-typescript`); tsx loads every other file.
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { hookSource } from "../tests/setup/ability-fire-hooks.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url))
  .split("\\")
  .join("/");

registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith("file:")) {
      const path = fileURLToPath(url).split("\\").join("/");
      if (path.startsWith(ROOT)) {
        const out = hookSource(
          path.slice(ROOT.length),
          readFileSync(path, "utf8"),
        );
        if (out !== null)
          return {
            format: "module-typescript",
            source: out,
            shortCircuit: true,
          };
      }
    }
    return nextLoad(url, context);
  },
});

const { notePrimitive, noteTree, paused } =
  await import("../tests/ability-fire/recorder.js");
globalThis.__abilityFire = { tree: noteTree, primitive: notePrimitive, paused };
