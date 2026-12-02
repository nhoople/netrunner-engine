/**
 * Ability fire coverage (CR audit tool 1.18): a Vite transform that hooks
 * three engine functions where they are defined, for the test runs only.
 * The files in `src/` do not change; vitest.config.ts loads this plugin.
 *
 * Each hooked module keeps its function under the same name for its own
 * calls, and exports a wrapper under that name instead:
 * - `evalEffect` (src/effects/eval.ts): the wrapper sees each tree another
 *   module asks the engine to resolve, the root of a card's ability. The
 *   nested trees `evalEffect` resolves itself do not reach it.
 * - `applyChooseCard` (src/effects/triggers/chooseCard.ts), the first step
 *   of every `do`: the wrapper sees each primitive, including those
 *   `eval.ts` resolves itself.
 * - `collectCandidateActions` (src/legality/candidates.ts): the wrapper
 *   pauses recording while the legal actions are worked out.
 *
 * Each wrapper calls `globalThis.__abilityFire`, which
 * tests/setup/ability-fire.ts fills, and only passes the call on when it is
 * unset.
 *
 * Why not `vi.mock`: while a mock factory runs `importOriginal()`, every
 * module that the original loads and that imports the mocked module gets
 * the original, not the mock. Which modules those are depends on the import
 * order, so a new import of `eval.js` in a state module made the recorder
 * miss about 34 abilities (findings, Tooling, PF-S3c). A wrapper exported by
 * the module itself is the only `evalEffect` any other module can import.
 */
import type { Plugin } from "vite";

/** Repo-relative file → the exported function it hooks and how. */
const HOOKS: Record<string, { name: string; wrap: string }> = {
  "src/effects/eval.ts": {
    name: "evalEffect",
    wrap: "(ctx, effect) => { globalThis.__abilityFire?.tree(ctx, effect); return evalEffect(ctx, effect); }",
  },
  "src/effects/triggers/chooseCard.ts": {
    name: "applyChooseCard",
    wrap: "(ctx, action) => { globalThis.__abilityFire?.primitive(ctx, action); return applyChooseCard(ctx, action); }",
  },
  "src/legality/candidates.ts": {
    name: "collectCandidateActions",
    wrap: "(state) => globalThis.__abilityFire ? globalThis.__abilityFire.paused(() => collectCandidateActions(state)) : collectCandidateActions(state)",
  },
};

/** The source of `file` with `name`'s export replaced by its wrapper. */
export function hookSource(file: string, code: string): string | null {
  const hook = HOOKS[file];
  if (!hook) return null;
  const declaration = new RegExp(
    String.raw`^export function ${hook.name}\b`,
    "gm",
  );
  const found = code.match(declaration)?.length ?? 0;
  if (found !== 1)
    throw new Error(
      `ability fire hooks: ${file} must declare \`export function ${hook.name}\` once (found ${found}); ` +
        "update tests/setup/ability-fire-hooks.ts to match",
    );
  return (
    code.replace(declaration, `function ${hook.name}`) +
    `\nconst __abilityFire_${hook.name} = ${hook.wrap};\n` +
    `export { __abilityFire_${hook.name} as ${hook.name} };\n`
  );
}

/** The Vite plugin: applies hookSource to the hooked files. */
export function abilityFireHooks(root: string): Plugin {
  const prefix = `${root.split("\\").join("/").replace(/\/$/, "")}/`;
  return {
    name: "ability-fire-hooks",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0]!.split("\\").join("/");
      if (!path.startsWith(prefix)) return null;
      const out = hookSource(path.slice(prefix.length), code);
      return out === null ? null : { code: out, map: null };
    },
  };
}

/** The files and functions hooked, for the test that checks each one. */
export const HOOKED = Object.entries(HOOKS).map(([file, { name }]) => ({
  file,
  name,
}));
