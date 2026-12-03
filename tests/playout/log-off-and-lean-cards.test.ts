/**
 * Turning the text log off, and leaving empty fields off each card, change
 * no result (TL-log-off).
 *
 * The playouts play with the log off (`config.log === false`) and with lean
 * cards (`instantiateCard` leaves a field the card's data leaves empty off the
 * card). Each format's seed 1 plays its 200 steps three ways: as the playouts
 * do, with the log on, and with every empty card field present as before.
 * Every action applied (the driver's passes for idle seats included), the
 * playout's result and the final state must match, the final state compared
 * with the log left out. A field left off reads the same as one set to
 * `undefined`, which is how `toEqual` compares them.
 * tests/state/log-guard.test.ts checks that no engine code reads the log.
 */
import { describe, expect, it } from "vitest";
import type { Action } from "../../src/state/types/actions.js";
import { paused } from "../ability-fire/recorder.js";
import type { GameState } from "../../src/state/types/game.js";
import {
  FORMATS,
  PLAYOUT_STEPS,
  playout,
  type Format,
  type PlayoutOptions,
  type PlayoutResult,
} from "./harness.js";

interface Played {
  result: PlayoutResult;
  actions: Action[];
  final: GameState;
}

/**
 * Plays with ability fire recording paused (tests/ability-fire/recorder.ts):
 * these games replay what the seeded playouts already record, so counting
 * them again would move the coverage table when no behavior moved.
 */
function play(format: Format, options: PlayoutOptions): Played {
  const actions: Action[] = [];
  let final: GameState | undefined;
  const result = paused(() =>
    playout(
      format,
      1,
      PLAYOUT_STEPS,
      undefined,
      (_state, action) => actions.push(structuredClone(action)),
      { ...options, end: (state) => (final = state) },
    ),
  );
  return { result, actions, final: final! };
}

/** The state with its text log, and the switch that turns it off, left out. */
function withoutLog(state: GameState): unknown {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { log, config, ...rest } = state;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { log: switchedOff, ...settings } = config;
  return { ...rest, config: settings };
}

const asPlayed = new Map<Format, Played>();
const playoutAsPlayed = (format: Format): Played => {
  let played = asPlayed.get(format);
  if (!played) {
    played = play(format, {});
    asPlayed.set(format, played);
  }
  return played;
};

function expectSameGame(a: Played, b: Played): void {
  expect(b.actions).toHaveLength(a.actions.length);
  expect(b.actions).toEqual(a.actions);
  expect(b.result).toEqual(a.result);
  expect(withoutLog(b.final)).toEqual(withoutLog(a.final));
}

describe("turning the log off changes no action or final state in any format", () => {
  it.each(FORMATS)(
    "%s seed 1, 200 steps",
    (format) => {
      const off = playoutAsPlayed(format);
      const on = play(format, { log: true });
      // The switch works: the playouts write no log, and the log on has lines.
      expect(off.final.log).toEqual([]);
      expect(on.final.log.length).toBeGreaterThan(off.actions.length / 4);
      expect(off.actions.length).toBeGreaterThan(0);
      expectSameGame(off, on);
    },
    120_000,
  );
});

describe("dropping empty card fields changes no action or final state in any format", () => {
  it.each(FORMATS)(
    "%s seed 1, 200 steps",
    (format) => {
      const lean = playoutAsPlayed(format);
      const full = play(format, { emptyCardFields: true });
      // The cards differ as intended: the full ones carry their empty fields.
      const id = Object.keys(full.final.cards)[0]!;
      expect(Object.keys(full.final.cards[id]!).length).toBeGreaterThan(
        Object.keys(lean.final.cards[id]!).length,
      );
      expectSameGame(lean, full);
    },
    120_000,
  );
});
