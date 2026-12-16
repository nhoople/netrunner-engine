/**
 * Walk play forward one listed action at a time, and compare what each seat
 * sees across two games (TL-coverage).
 *
 * The game builder (`tests/helpers/game.ts`) plays whole turns and stops
 * before a run's windows; these helpers take one action `legalActions`
 * lists per step, so a test can stop at any point of a run, rez ice as it
 * is approached, answer each choice, and record every seat's view on the
 * way. Test files used to carry their own copy of each (`walkUntil`,
 * `walkRun`, `passUntil`, `expectSameViews` and others).
 *
 * - `step` applies one action and throws when the engine refuses it.
 * - `walk` takes the passive step at each point (the Corp's listed rezzes
 *   first, then access, steal, finish, continue, pass) until `stop` holds,
 *   answering each choice with `answer` (the one-option "Breach" question
 *   itself, as the game builder does) or throwing on it.
 * - `chooseByLabel` answers the open choice by the text of an option.
 * - `walkRecording` is `walk` that records each viewer's `getPublicView` at
 *   every point; `expectSameViewSequences` compares two such records, and
 *   `expectSameViews` compares two states' views now (CR 10.2.2a: what a
 *   seat sees may not depend on a hidden fact).
 *
 * None changes the state it is given.
 */
import { expect } from "vitest";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
import { applyAction, getPublicView, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { PublicView, Viewer } from "../../src/state/types/publicView.js";

/** Apply one action; throw when the engine refuses it. */
export function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/** Picks the option id that answers the open choice; `n` counts the answers given so far. */
export type Answer = (s: GameState, n: number) => string | undefined;

export interface WalkOptions {
  /**
   * Corp cards rezzed the first time the engine lists their rez: ice as the
   * Runner approaches it (CR 6.9.2), an asset or upgrade in a paid ability
   * window (CR 8.1.1).
   */
  rez?: readonly string[];
  /** Answers each open choice. Without it, a choice that opens throws. */
  answer?: Answer;
  /** Sees each state the walk reaches, the first included. */
  record?: (s: GameState) => void;
  /** Most steps before the walk throws (default 200). */
  limit?: number;
}

/**
 * The passive step at `s`: a rez `rez` names, else access what the breach
 * offers and steal an accessed agenda (CR 7.2.3), finish the access and the
 * breach, continue the run without jacking out, discard to hand size, or
 * pass the window (CR 9.2).
 */
function passiveStep(
  s: GameState,
  legal: readonly Action[],
  rez: readonly string[],
): Action | undefined {
  const of = (type: Action["type"]) => legal.find((a) => a.type === type);
  return (
    legal.find(
      (a) =>
        (a.type === "rez_ice" || a.type === "rez_asset") &&
        rez.includes(a.cardId) &&
        !s.cards[a.cardId]?.rezzed,
    ) ??
    of("access_card") ??
    of("steal_agenda") ??
    of("finish_access") ??
    of("finish_breach") ??
    of("continue_run") ??
    of("discard_to_hand_size") ??
    of("pass_window")
  );
}

/**
 * Take the passive step (see `WalkOptions`) at each point until `stop`
 * holds, and return there. Throws when a choice opens and `answer` has no
 * answer to it, when no passive step is listed, or after `limit` steps.
 */
export function walk(
  s: GameState,
  stop: (s: GameState) => boolean,
  options: WalkOptions = {},
): GameState {
  const { rez = [], answer, record, limit = 200 } = options;
  let answers = 0;
  record?.(s);
  for (let i = 0; i < limit; i++) {
    if (stop(s)) return s;
    const legal = legalActions(s);
    let next: Action | undefined;
    if (s.pendingChoice) {
      const id = answer?.(s, answers++);
      if (id === undefined) {
        // The one-option "Breach" question, as the game builder answers it.
        const breached = answerBreachOnly(s);
        if (breached !== s) {
          s = breached;
          record?.(s);
          continue;
        }
        throw new Error(
          `a choice opened at ${s.timingKey} (${optionIds(s).join(", ")}): answer it`,
        );
      }
      next = legal.find((a) => a.type === "choose_option" && a.optionId === id);
      if (!next) {
        throw new Error(
          `${id} is not an option at ${s.timingKey} (${optionIds(s).join(", ")})`,
        );
      }
    } else {
      next = passiveStep(s, legal, rez);
    }
    if (!next) {
      throw new Error(
        `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
    record?.(s);
  }
  throw new Error(`the stop was not reached (at ${s.timingKey})`);
}

/** Picks a listed action at `at`, or none. */
export type Find = (
  legal: readonly Action[],
  at: GameState,
) => Action | undefined;

/**
 * Walk the run in progress passively until `find` picks a listed action,
 * and return there without taking it, or where the run ends or a choice
 * opens first.
 */
export function walkToListed(
  s: GameState,
  find: Find,
  options: Omit<WalkOptions, "answer"> = {},
): GameState {
  return walk(
    s,
    (x) => !x.run || !!x.pendingChoice || !!find(legalActions(x), x),
    options,
  );
}

/**
 * `walkToListed`, then take the action `find` picks. When the run ends or a
 * choice opens first, return there without it: a test that checks an
 * action is never offered reads the state it ends on.
 */
export function walkAndTake(
  s: GameState,
  find: Find,
  options: Omit<WalkOptions, "answer"> = {},
): GameState {
  s = walkToListed(s, find, options);
  const wanted = s.pendingChoice ? undefined : find(legalActions(s), s);
  return wanted ? step(s, wanted) : s;
}

/** The ids of the open choice's options. */
export function optionIds(s: GameState): string[] {
  return s.pendingChoice?.options.map((o) => o.id) ?? [];
}

/** Stops: no run in progress and no choice open. */
export const runOver = (s: GameState): boolean => !s.run && !s.pendingChoice;

/** Stops: a player's next action, with no run and no choice open. */
export const atAction = (s: GameState): boolean =>
  s.timingKey.endsWith(".takeAction") && !s.run && !s.pendingChoice;

/** Stops: a choice is open. */
export const choiceOpen = (s: GameState): boolean => !!s.pendingChoice;

/**
 * The id of the open choice's one option whose label holds `text`. Throws
 * when no choice is open or not exactly one option matches.
 */
export function optionByLabel(s: GameState, text: string): string {
  const options = s.pendingChoice?.options ?? [];
  const matches = options.filter((o) => o.label.includes(text));
  if (matches.length !== 1) {
    throw new Error(
      `${matches.length} options hold "${text}" at ${s.timingKey}: ${options.map((o) => o.label).join(" | ")}`,
    );
  }
  return matches[0]!.id;
}

/** Answer the open choice with its one option whose label holds `text`. */
export function chooseByLabel(s: GameState, text: string): GameState {
  return step(s, { type: "choose_option", optionId: optionByLabel(s, text) });
}

/** Every seat's view at every point of a walk, by viewer. */
export type ViewRecord = Map<Viewer, PublicView[]>;

/** The three viewers of a game. */
export const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

/** The viewers who may not see the Corp's hidden cards (CR 10.2.2a). */
export const NOT_CORP: readonly Viewer[] = ["runner", "spectator"];

/**
 * `walk`, recording each viewer's view at each point it reaches (the first
 * included).
 */
export function walkRecording(
  s: GameState,
  stop: (s: GameState) => boolean,
  viewers: readonly Viewer[],
  options: Omit<WalkOptions, "record"> = {},
): { views: ViewRecord; end: GameState } {
  const views: ViewRecord = new Map(viewers.map((v) => [v, []]));
  const end = walk(s, stop, {
    ...options,
    record: (x) => {
      for (const v of viewers) views.get(v)!.push(getPublicView(x, v));
    },
  });
  return { views, end };
}

/** At each point: the step, who the game waits on, and how many options. */
export const stops = (views: readonly PublicView[]): string[] =>
  views.map(
    (v) =>
      `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"} (${v.pendingChoice?.options.length ?? 0} options)`,
  );

export interface SameViewOptions {
  /** Whose views to compare (default: the Runner and a spectator). */
  viewers?: readonly Viewer[];
  /** What to compare of each view (default: all of it). */
  shape?: (v: PublicView) => unknown;
  /** Names the comparison in a failure. */
  label?: string;
}

/**
 * Each viewer sees the same in `b` as in `a` (CR 10.2.2a): the games differ
 * only in a fact the viewer may not see.
 */
export function expectSameViews(
  a: GameState,
  b: GameState,
  options: SameViewOptions = {},
): void {
  const { viewers = NOT_CORP, shape = (v) => v, label = "" } = options;
  for (const viewer of viewers) {
    expect(
      shape(getPublicView(b, viewer)),
      `${viewer}'s view ${label} (${a.timingKey})`,
    ).toEqual(shape(getPublicView(a, viewer)));
  }
}

/**
 * Each viewer saw the same points, then the same views at each, in `b` as
 * in `a` (CR 10.2.2a). The points are compared first, so a failure names
 * where the games part.
 */
export function expectSameViewSequences(
  a: ViewRecord,
  b: ViewRecord,
  options: SameViewOptions = {},
): void {
  const { viewers = NOT_CORP, shape = (v) => v, label = "" } = options;
  for (const viewer of viewers) {
    const x = a.get(viewer)!;
    const y = b.get(viewer)!;
    expect(stops(y), `${viewer} ${label}: the stops`).toEqual(stops(x));
    expect(y.map(shape), `${viewer} ${label}: the views`).toEqual(x.map(shape));
  }
}
