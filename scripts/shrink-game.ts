/**
 * The shrinker (TL-test-speed; tests/playout/shrink.ts): cuts a breaking
 * full game to the fewest actions that still break it, and with `--write`
 * saves them as a fixture in tests/fixtures/shrunk-games/.
 *
 *   npm run shrink-game -- --format startup --seed 162 [--code NEGATIVE_CREDITS] [--steps 2000] [--minutes 10] [--write]
 *
 * It plays the seed's full game (up to `--steps`, default `FULL_GAME_STEPS`)
 * and cuts it down to its break with `--code`. Without `--code` it takes the
 * break the full-game known list (tests/fixtures/playout-seeds-full-games.json)
 * has for that seed. The fixture takes the known entry's area, so a break
 * goes on the known list (`npm run playouts:full -- --write-known`, tagged)
 * before it is shrunk. `--minutes` caps the cut (default 10); a cut that
 * runs out of time still writes the shortest game it found, and says so.
 */
import {
  FULL_GAME_FORMATS,
  readFullGameSeeds,
  type Format,
} from "../tests/playout/harness.js";
import { FULL_GAME_STEPS } from "../tests/playout/full-games.js";
import {
  recordActions,
  shrink,
  writeShrunkGame,
} from "../tests/playout/shrink.js";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const format = arg("format") as Format | undefined;
const seed = Number(arg("seed"));
if (!format || !FULL_GAME_FORMATS.includes(format) || !Number.isInteger(seed))
  fail(
    "usage: npm run shrink-game -- --format <format> --seed <n> [--code CODE] [--steps N] [--minutes M] [--write]",
  );
const steps = Number(arg("steps") ?? FULL_GAME_STEPS);
const minutes = Number(arg("minutes") ?? 10);
const known = readFullGameSeeds().entries.filter(
  (e) => e.format === format && e.deckSeed === seed,
);
const code = arg("code") ?? known[0]?.code;
if (!code)
  fail(
    `${format} seed ${seed} has no entry on the full-game known list: name the break with --code`,
  );
const entry = known.find((e) => e.code === code);

const started = Date.now();
const { result, actions } = recordActions(format, seed, steps);
const broke = result.failures.find((f) => f.code === code);
if (!broke)
  fail(
    `${format} seed ${seed} does not break with ${code} in ${result.steps} steps ` +
      `(it found: ${result.failures.map((f) => `${f.code}@${f.step}`).join(", ") || "nothing"})`,
  );
const cut = shrink(format, seed, actions, code, { limitMs: minutes * 60_000 });
const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  `${format} seed ${seed}: ${code} at step ${broke.step} of the full game; ` +
    `${cut.actions.length} action(s) still break it (${cut.tries} replays, ${seconds} s` +
    `${cut.minimal ? "" : `, stopped at the ${minutes}-minute limit before no action could go`}).`,
);
console.log(`It ends on: ${cut.failure.detail}`);

if (process.argv.includes("--write")) {
  if (!entry?.area)
    fail(
      `Not written: ${format} seed ${seed} ${code} has no tagged entry on the full-game known list, so the fixture has no area.`,
    );
  const path = writeShrunkGame({
    format,
    seed,
    code,
    area: entry.area,
    recorded: new Date().toISOString().slice(0, 10),
    fullGameStep: broke.step,
    detail: cut.failure.detail,
    actions: cut.actions,
  });
  console.log(`Wrote ${path}`);
}
