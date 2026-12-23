/**
 * The shrinker (TL-test-speed): cuts a full game that breaks a rule down to
 * the fewest actions that still break it the same way, and saves those as a
 * fixture tagged with the CR audit area that owns the break
 * (tests/fixtures/shrunk-games/, `npm run shrink-game`).
 *
 * A game is replayed from its seed's deal, applying a saved list of actions
 * in place of the seed's random picks. Each action must be legal where it
 * is applied, so a shrunk game is a game the rules allow. It still breaks
 * when the replay reports a failure with the same code (`NO_ZONE`,
 * `REFUSED` and the rest of `Failure`): the shrunk game may break on
 * another card than the full game did, and its fixture says which.
 *
 * The cut is delta debugging (Zeller and Hildebrandt's ddmin): drop a
 * block of actions, keep the drop if the rest still breaks, and halve the
 * blocks until no single action can go. A drop changes the game after it,
 * so a later saved action may no longer be legal where it comes (a choice
 * names options the new game does not offer). The cut replays leniently
 * (`replayLenient`): it skips such an action, or takes the legal move most
 * like it, and keeps the moves it really played. Then it swaps choices: at
 * each step it tries the other legal moves in place of the saved one, and
 * keeps a swap that breaks the game sooner. Cuts and swaps take turns until
 * neither shortens the game.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  FULL_GAME_SEEDS_PATH,
  playout,
  type Failure,
  type Format,
  type LegalMoves,
  type PlayoutResult,
  seedPicks,
} from "./harness.js";
import type { GameState } from "../../src/state/types/game.js";

type Action = LegalMoves[number]["action"];

/** One fixture in tests/fixtures/shrunk-games/. */
export interface ShrunkGame {
  format: Format;
  seed: number;
  /** The failure code the actions still break with. */
  code: string;
  /** The CR audit area that owns the break (tests/known-failures/areas.ts). */
  area: string;
  /** First time this fixture was written (YYYY-MM-DD). */
  recorded: string;
  /** The step the full game broke at, before the cut. */
  fullGameStep: number;
  /** The failure the shrunk game ends on. */
  detail: string;
  /** The actions, in order, from the seed's deal. */
  actions: Action[];
}

const SHRUNK_GAMES_DIR = join(FULL_GAME_SEEDS_PATH, "../shrunk-games");

/** Every fixture in tests/fixtures/shrunk-games/, by file name. */
export function readShrunkGames(): Map<string, ShrunkGame> {
  const out = new Map<string, ShrunkGame>();
  for (const file of readdirSync(SHRUNK_GAMES_DIR).sort())
    if (file.endsWith(".json"))
      out.set(
        file,
        JSON.parse(
          readFileSync(join(SHRUNK_GAMES_DIR, file), "utf8"),
        ) as ShrunkGame,
      );
  return out;
}

/** `startup-seed162-NEGATIVE_CREDITS.json` */
export function shrunkGameFile(game: {
  format: string;
  seed: number;
  code: string;
}): string {
  return `${game.format}-seed${game.seed}-${game.code}.json`;
}

export function writeShrunkGame(game: ShrunkGame): string {
  const path = join(SHRUNK_GAMES_DIR, shrunkGameFile(game));
  writeFileSync(path, `${JSON.stringify(game, null, 2)}\n`);
  return path;
}

/** JSON with sorted keys, so two copies of one action compare equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : v,
  );
}

/** A playout of the seed's own random game, with the actions it picked. */
export function recordActions(
  format: Format,
  seed: number,
  steps: number,
): { result: PlayoutResult; actions: Action[] } {
  const actions: Action[] = [];
  const picks = seedPicks(seed, format);
  const result = playout(format, seed, steps, undefined, undefined, {
    choose: (legal, step) => {
      const action = picks(legal, step);
      if (action) actions.push(action);
      return action;
    },
  });
  return { result, actions };
}

/** What a replay of `actions` did. */
export interface Replay {
  /** Its steps and failures count from the seed's deal. */
  result: PlayoutResult;
  /** Index of the first action that was not legal where it came, if any. */
  illegalAt: number | null;
  /** `positions[i]`: the game just before action `i`, for each `i` it reached. */
  positions: GameState[];
}

/**
 * Replays `actions` through the playout's own checks, from the seed's deal
 * or from `from`: the game just before action `from.step`, which an earlier
 * replay of the same first actions reached. It stops at the first action
 * that is not legal where it comes, at the first failure, after `steps`
 * actions, or when the actions run out.
 */
export function replayGame(
  format: Format,
  seed: number,
  actions: readonly Action[],
  {
    from,
    steps = actions.length,
  }: { from?: { step: number; state: GameState }; steps?: number } = {},
): Replay {
  const offset = from?.step ?? 0;
  const positions: GameState[] = [];
  let illegalAt: number | null = null;
  const result = playout(
    format,
    seed,
    Math.min(steps, actions.length) - offset,
    (state, step) => {
      positions[offset + step] = state;
    },
    undefined,
    {
      start: from?.state,
      choose: (legal, step) => {
        const want = canonical(actions[offset + step]);
        const move = legal.find((m) => canonical(m.action) === want);
        if (move) return move.action;
        illegalAt = offset + step;
        return null;
      },
    },
  );
  return {
    result: {
      ...result,
      steps: result.steps + offset,
      failures: result.failures.map((f) => ({ ...f, step: f.step + offset })),
    },
    illegalAt,
    positions,
  };
}

/** What a lenient replay did: the moves it played, in place of the list. */
export interface LenientReplay {
  result: PlayoutResult;
  /** The moves played, each legal where it came. */
  played: Action[];
  /** `positions[i]`: the game just before `played[i]`. */
  positions: GameState[];
  /** `legal[i]`: the moves legal before `played[i]`. */
  legal: Action[][];
}

/** How far ahead a lenient replay looks for a saved action that is legal. */
const LOOKAHEAD = 3;

/**
 * The legal move most like `want`, an action that is not legal here: one of
 * the same type that shares the most fields with it, else a pass, else the
 * first legal move.
 */
function nearest(want: Action, legal: LegalMoves): Action {
  const fields = Object.entries(want as Record<string, unknown>).map(
    ([k, v]) => `${k}=${canonical(v)}`,
  );
  let best: Action | undefined;
  let score = -1;
  for (const move of legal) {
    if (move.action.type !== want.type) continue;
    const has = new Set(
      Object.entries(move.action as Record<string, unknown>).map(
        ([k, v]) => `${k}=${canonical(v)}`,
      ),
    );
    const shared = fields.filter((f) => has.has(f)).length;
    if (shared > score) {
      best = move.action;
      score = shared;
    }
  }
  return (
    best ??
    legal.find((m) => m.action.type === "pass_window")?.action ??
    legal[0]!.action
  );
}

/**
 * Replays `actions` from the seed's deal, or from `from`: the game just
 * before `played[from.step]` of an earlier lenient replay whose first
 * `from.step` moves were `actions`' first `from.step`. Where the next saved
 * action is not legal it skips up to `LOOKAHEAD` saved actions to one that
 * is, else plays the legal move `nearest` it. It stops at the first
 * failure, after `steps` moves, or when the actions run out.
 */
export function replayLenient(
  format: Format,
  seed: number,
  actions: readonly Action[],
  {
    from,
    steps = Infinity,
  }: { from?: { step: number; state: GameState }; steps?: number } = {},
): LenientReplay {
  const offset = from?.step ?? 0;
  const played: Action[] = actions.slice(0, offset);
  const positions: GameState[] = [];
  const legalAt: Action[][] = [];
  let cursor = offset;
  const result = playout(
    format,
    seed,
    Math.min(steps, Number.MAX_SAFE_INTEGER) - offset,
    (state, step) => {
      positions[offset + step] = state;
    },
    undefined,
    {
      start: from?.state,
      choose: (legal, step) => {
        if (cursor >= actions.length) return null;
        legalAt[offset + step] = legal.map((m) => m.action);
        const keys = new Map(legal.map((m) => [canonical(m.action), m]));
        let move: Action | undefined;
        for (let ahead = 0; ahead <= LOOKAHEAD; ahead++) {
          const saved = actions[cursor + ahead];
          if (saved === undefined) break;
          const found = keys.get(canonical(saved));
          if (found) {
            move = found.action;
            cursor += ahead + 1;
            break;
          }
        }
        if (!move) move = nearest(actions[cursor++]!, legal);
        played.push(move);
        return move;
      },
    },
  );
  return {
    result: {
      ...result,
      steps: result.steps + offset,
      failures: result.failures.map((f) => ({ ...f, step: f.step + offset })),
    },
    played,
    positions,
    legal: legalAt,
  };
}

export interface ShrinkResult {
  actions: Action[];
  failure: Failure;
  /** Replays tried. */
  tries: number;
  /** False when a limit stopped the cut before no action could go. */
  minimal: boolean;
  /**
   * The moves after the first round of cuts, before any swap: what
   * `shrink(..., { swaps: false })` returns with the same limits, since the
   * shrink is the same until then.
   */
  cutOnly: Action[];
}

/**
 * Cuts `actions` to the fewest that still break with `code`, within
 * `limitMs` and `maxTries` replays: ddmin cuts, then choice swaps, in turn,
 * until neither shortens the game (see the top of this file). Throws if the
 * actions as given do not break that way.
 *
 * Each try changes the shortest game so far from one step on, and replays
 * from the position just before that step: the moves before it are the
 * same, and so is the game there. The result replays strictly
 * (`replayGame`): every move in it was legal where it came.
 *
 * The first `keep` moves stay as they are, and only the moves after them are
 * cut or swapped. A cut takes about two tries per move it may drop before the
 * first swap, so this is how a test reaches the swaps in a few short tries.
 */
export function shrink(
  format: Format,
  seed: number,
  actions: readonly Action[],
  code: string,
  {
    limitMs = 10 * 60_000,
    maxTries = Infinity,
    swaps = true,
    keep = 0,
  }: {
    limitMs?: number;
    maxTries?: number;
    swaps?: boolean;
    keep?: number;
  } = {},
): ShrinkResult {
  const deadline = Date.now() + limitMs;
  const outOfTime = () => Date.now() > deadline || tries >= maxTries;
  let tries = 0;
  interface Best {
    /** The moves up to and including the one the break happened at. */
    list: Action[];
    failure: Failure;
    positions: GameState[];
    legal: Action[][];
  }
  // `list` from move `from` on, or null when it does not break with `code`
  // sooner than `before` does.
  const attempt = (
    list: readonly Action[],
    from: number,
    before?: Best,
  ): Best | null => {
    tries++;
    const replay = replayLenient(format, seed, list, {
      from:
        before && from > 0
          ? { step: from, state: before.positions[from]! }
          : undefined,
      // A replay that is no shorter than the best so far is no use.
      steps: before ? before.list.length - 1 : list.length,
    });
    const failure = replay.result.failures.find((f) => f.code === code);
    if (!failure) return null;
    const positions = replay.positions;
    const legal = replay.legal;
    for (let i = 0; i < from; i++) {
      positions[i] = before!.positions[i]!;
      legal[i] = before!.legal[i]!;
    }
    const end = Math.max(failure.step + 1, 0);
    return {
      list: replay.played.slice(0, end),
      failure,
      positions: positions.slice(0, end),
      legal: legal.slice(0, end),
    };
  };
  const first = attempt(actions, 0);
  if (!first)
    throw new Error(
      `${format} seed ${seed}: these ${actions.length} actions do not break with ${code}`,
    );
  let best = first;
  // ddmin: true when no single move can go.
  const cut = (): boolean => {
    let blocks = 2;
    for (;;) {
      const free = best.list.length - keep;
      if (free <= 0) return true;
      if (outOfTime()) return false;
      const size = Math.ceil(free / blocks);
      let dropped = false;
      for (let at = keep; at < best.list.length && !dropped; at += size) {
        if (outOfTime()) return false;
        const next = attempt(
          [...best.list.slice(0, at), ...best.list.slice(at + size)],
          at,
          best,
        );
        if (next) {
          best = next;
          blocks = Math.max(blocks - 1, 2);
          dropped = true;
        }
      }
      if (dropped) continue;
      if (size === 1) return true;
      blocks = Math.min(blocks * 2, free);
    }
  };
  // One pass of choice swaps, last step first; true when one shortened it.
  const swap = (): boolean => {
    let shortened = false;
    for (let at = best.list.length - 1; at >= keep; at--) {
      if (at >= best.list.length) continue;
      const here = canonical(best.list[at]);
      for (const other of best.legal[at] ?? []) {
        if (outOfTime()) return shortened;
        if (canonical(other) === here) continue;
        const next = attempt(
          [...best.list.slice(0, at), other, ...best.list.slice(at + 1)],
          at,
          best,
        );
        if (next) {
          best = next;
          shortened = true;
          break;
        }
      }
    }
    return shortened;
  };
  let minimal = cut();
  const cutOnly = best.list;
  while (swaps && minimal && !outOfTime()) {
    if (!swap()) break;
    minimal = cut();
  }
  if (swaps && outOfTime()) minimal = false;
  return {
    actions: best.list,
    failure: best.failure,
    tries,
    minimal,
    cutOnly,
  };
}
