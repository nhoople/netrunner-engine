/**
 * Old effect kinds that card JSON still names, each mapped to the general
 * kind an area merged it into (per-area recipe, step 5: "Old kinds stay as
 * engine-side aliases until the paired cards release rewrites the JSON").
 * `applyPrimitive` resolves an alias as its mapped effect, so an old kind
 * and its general kind cannot drift apart. Paired cut B rewrites these
 * cards and deletes the aliases.
 */
import { fx } from "./ir/fx.js";
import type { Effect } from "./ir/effect.js";
import type { Primitive } from "./ir/primitive.js";

type AliasKind =
  | "may_start_run"
  | "counter_surveillance_run"
  | "offer_jack_out"
  | "bypass_current_ice"
  | "bypass_current_encounter";

/** The `Primitive` member(s) of kind `K`, a shared member included. */
type AliasOf<K extends AliasKind> = Primitive & { kind: K };

const KIND_ALIASES: { [K in AliasKind]: (action: AliasOf<K>) => Effect } = {
  // Area 14, run flow: one run-start kind (CR 6.9.1).
  may_start_run: ({ kind: _kind, ...fields }) =>
    fx.do({ kind: "may_run_server", ...fields }),
  // Counter Surveillance: "Make a run. If successful, instead of breaching
  // the server, ..." (the run's success effect replaces the breach).
  counter_surveillance_run: () =>
    fx.do({
      kind: "run_server",
      servers: "any",
      skipBreach: true,
      onSuccessfulRunEffect: fx.do({ kind: "counter_surveillance_on_success" }),
    }),
  // Area 14: "the Runner may jack out" runs the jack-out procedure (CR 6.1.5).
  offer_jack_out: () => fx.do({ kind: "may_jack_out" }),
  // Area 14: one bypass kind (CR 6.5.8).
  bypass_current_ice: ({ requireSubtype }) =>
    fx.do({
      kind: "bypass_ice",
      ...(requireSubtype !== undefined ? { requireSubtype } : {}),
    }),
  // Logic Bomb: "Bypass a piece of ice you are currently encountering."
  bypass_current_encounter: () => fx.do({ kind: "bypass_ice" }),
};

/** The effect an old kind stands for, or null when `action` is no alias. */
export function aliasedEffect(action: Primitive): Effect | null {
  if (!Object.hasOwn(KIND_ALIASES, action.kind)) return null;
  const toEffect = KIND_ALIASES[action.kind as AliasKind] as (
    action: Primitive,
  ) => Effect;
  return toEffect(action);
}
