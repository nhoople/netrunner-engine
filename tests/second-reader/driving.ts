/**
 * Second reader (CR audit tool 1.16): how a driver plays a position on.
 *
 * Shared by every batch's drivers file. These helpers take the obvious step
 * and answer the choices a driver names; they never say what should happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { currentPriorityWindow } from "../../src/legality/priority.js";
import { applyAction, cloneState, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { approachedIceId } from "../../src/actions/rez.js";
import { must, optionIds, pick } from "../rulings/rulings-helpers.js";
import {
  HQ_RANDOM_CANDIDATE,
  eligibleForRandomAccess,
} from "../../src/state/access/candidateZones.js";
import { accepts, offered, accessCard } from "./harness.js";
import type { Board, Report } from "./harness.js";
import { putCard } from "../helpers/setup.js";
import { moveCard } from "../../src/state/zones.js";
import { dealDecks, type Deck } from "../playout/harness.js";
import { engineIdView } from "../helpers/seatView.js";
import { setApplyHook } from "../../src/debug/applyHook.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";

export type Driver = (r: Report) => void;

const WALK: Action["type"][] = [
  "continue_run",
  "access_card",
  "finish_access",
  "finish_breach",
  "accept_installed_trash",
  // Offered without the accept only for a mandatory interrupt that must
  // resolve first (Harbinger, CR 9.2.9f).
  "trigger_pending_trash_interrupt",
  "pass_window",
  "discard_to_hand_size",
];

/** The player whose turn it is to spend on a trace spends nothing (CR 10.8.6c-d). */
const spendsNothingOnTrace = (a: Action): boolean =>
  (a.type === "boost_trace" && a.credits === 0) ||
  (a.type === "spend_link" && a.amount === 0);

/**
 * Take the obvious step (continue, access, finish, pass) until `stop` holds
 * or a choice opens. With nothing obvious left it throws, so a driver cannot
 * report a state it did not mean to stop in.
 */
export function drive(
  s: GameState,
  stop: (s: GameState) => boolean,
): GameState {
  for (let i = 0; i < 200; i++) {
    if (stop(s) || s.pendingChoice || s.done) return s;
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next = WALK.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    note(s);
    if (process.env.SR_DEBUG === "2") debug(`${s.timingKey}: ${next.type}`);
    s = must(s, next);
  }
  throw new Error(`no stop at ${s.timingKey}`);
}

export const run = (s: GameState, server: string): GameState =>
  must(s, { type: "basic_run", serverId: server as ServerId });

export const runOver = (s: GameState): boolean => !s.run;
/** The window after an encounter, where the Runner may jack out (CR 6.9.4c). */
export const passedIce = (s: GameState): boolean =>
  !s.run || s.timingKey === "run.jackOutWindow";
export const atAction = (s: GameState): boolean =>
  s.timingKey === "runner.takeAction" || s.timingKey === "corp.takeAction";
export const toAction = (s: GameState): GameState => drive(s, atAction);

export const debug = (...parts: unknown[]): void => {
  if (process.env.SR_DEBUG) console.log("   ·", ...parts);
};

/**
 * Play on to `stop`, answering each choice on the way with the first entry
 * of `answers` (a part of an option's id) that one of its options matches.
 * Each answer is used once. A choice no answer fits stops the walk, and the
 * driver reports the state as it is.
 */
export function through(
  s: GameState,
  stop: (s: GameState) => boolean,
  answers: string[] = [],
): GameState {
  const left = [...answers];
  for (let i = 0; i < 30; i++) {
    s = drive(s, stop);
    if (!s.pendingChoice) return s;
    const ids = optionIds(s);
    // The Corp's private stop at turn begin while Archives holds a facedown
    // card (area 4, decided 2026-11-21) has one thing to do: go on.
    const privateStop = s.pendingAbilities.find(
      (p) =>
        p.abilityKey === "archives-facedown-stop" &&
        ids.includes(`trigger:${p.id}`),
    );
    if (privateStop) {
      s = pick(s, `trigger:${privateStop.id}`);
      continue;
    }
    if (ids.length === 1 && ids[0] === "continue") {
      s = pick(s, "continue");
      continue;
    }
    const at = left.findIndex((a) => ids.some((id) => id.includes(a)));
    debug(
      `choice[${s.pendingChoice.chooser}] ${s.pendingChoice.prompt ?? ""}: ${s.pendingChoice.options
        .map((o) => `${o.id} "${o.label}"`)
        .join(" | ")} -> ${at < 0 ? "(stop)" : left[at]}`,
    );
    if (at < 0) return s;
    s = pick(s, left.splice(at, 1)[0]!);
  }
  return s;
}

/** The Runner's paid ability window in the action phase. */
export function runnerWindow(s: GameState): GameState {
  s.timingKey = "runner.actionPaw";
  return s;
}

/** The Corp's paid ability window in its action phase, where it may score and rez. */
export function corpWindow(s: GameState): GameState {
  s.timingKey = "corp.actionPaw";
  return s;
}

/** Apply an action and stay where it lands: no idle window is passed. */
export function raw(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** The paid ability window of an encounter, in or outside a run. */
export const atEncounter = (s: GameState): boolean =>
  s.timingKey === "run.encounterPaw";

/** Whether a card of that title was revealed to the Runner (CR 1.21.3). */
export function revealed(s: GameState, title: string): boolean {
  return (s.reveals ?? []).some((e) => e.cards.some((c) => c.title === title));
}

/** Resolve an open trace with neither player spending. */
export function settleTrace(s: GameState): GameState {
  for (let i = 0; i < 6 && s.trace; i++) {
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find(spendsNothingOnTrace);
    if (!next) break;
    s = must(s, next);
  }
  return s;
}

/**
 * Where the game has stopped while a driver played it on: one entry per
 * stop, as `<timing key>:<title of the ice approached or encountered>`.
 */
let trail: string[] = [];

function note(s: GameState): void {
  const iceId = s.run?.encounter?.iceId ?? approachedIceId(s);
  trail.push(`${s.timingKey}:${iceId ? (s.cards[iceId]?.title ?? "") : ""}`);
}

/** Forget the stops seen so far. A driver calls it before the steps it watches. */
export function resetTrail(): void {
  trail = [];
}

/** How many stops were approach windows for the ice of that title. */
export function approaches(title: string): number {
  return trail.filter((t) => t === `run.approachPaw:${title}`).length;
}

/** How many times an encounter with the ice of that title was entered. */
export function encounters(title: string): number {
  let count = 0;
  let last = "";
  for (const t of trail) {
    const now = t === `run.encounterPaw:${title}`;
    if (now && last !== t) count += 1;
    last = t;
  }
  return count;
}

/**
 * The titles the engine's log says were accessed, from log line `from` on.
 * Only the line the access itself writes counts. "<source> — Runner accesses
 * <card>." is written when an ability names a card to access (Otoroshi), which
 * only makes it a candidate: if the access then never happens, nothing was
 * accessed.
 */
export function accessedSince(s: GameState, from: number): string[] {
  return s.log
    .slice(from)
    .map((line) => /^Accessed (.+?) (\(CR 7\.2\.1|in HQ at random)/.exec(line))
    .filter(Boolean)
    .map((m) => m![1]!);
}

/**
 * Carry out a breach, or what is left of the game up to `until`: choose the
 * card `choose` names (the first candidate when it names none), then do what
 * `onAccess` says or else steal an agenda and leave anything else. Returns
 * the titles the engine's log says were accessed on the way, in order: a
 * chosen card whose access was replaced or refused is not one of them.
 */
export function accessing(
  s: GameState,
  opts: {
    until?: (s: GameState) => boolean;
    choose?: (s: GameState, ids: string[]) => string | undefined;
    onAccess?: (s: GameState, cardId: string) => GameState | undefined;
    answers?: string[];
    into?: string[];
  } = {},
): { s: GameState; accessed: string[] } {
  const accessed = opts.into ?? [];
  const from = s.log.length;
  const until = opts.until ?? ((x: GameState) => !x.run && atAction(x));
  const answers = [...(opts.answers ?? [])];
  // The random card from HQ comes first, then the cards it can draw, so a
  // reading can name the card the draw gave (CR 7.3.4a, `accessCard`).
  const candidates = (x: GameState) => {
    const ids = legalActions(x)
      .filter((a) => a.type === "access_card")
      .map((a) => (a as { cardId: string }).cardId);
    return ids.includes(HQ_RANDOM_CANDIDATE)
      ? [...ids, ...eligibleForRandomAccess(x, x.corp.hand)]
      : ids;
  };
  for (let i = 0; i < 40; i++) {
    s = drive(s, (x) => until(x) || candidates(x).length > 0);
    if (s.pendingChoice) {
      const ids = optionIds(s);
      const at = answers.findIndex((a) => ids.some((id) => id.includes(a)));
      debug(
        `choice[${s.pendingChoice.chooser}] ${ids.join(" | ")} -> ${at < 0 ? "(stop)" : answers[at]}`,
      );
      if (at < 0) break;
      s = pick(s, answers.splice(at, 1)[0]!);
      continue;
    }
    const ids = candidates(s);
    if (until(s) || ids.length === 0) break;
    const cardId = opts.choose?.(s, ids) ?? ids[0]!;
    s = accessCard(s, cardId);
    const done = opts.onAccess?.(s, cardId);
    if (done) {
      s = done;
      continue;
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const steal = legal.find((a) => a.type === "steal_agenda");
    const finish = legal.find((a) => a.type === "finish_access");
    if (steal) s = must(s, steal);
    else if (finish) s = must(s, finish);
  }
  accessed.push(...accessedSince(s, from));
  return { s, accessed };
}

/** Both players bid in an open Psi Game, each bid made if the engine accepts it. */
export function psi(s: GameState, corp: number, runner: number): GameState {
  for (let i = 0; i < 2 && s.psi; i++) {
    const next: Action =
      s.psi.runnerBid == null
        ? { type: "psi_runner_bid", amount: runner }
        : { type: "psi_corp_bid", amount: corp };
    if (!applyAction(cloneState(s), next).ok) break;
    s = must(s, next);
  }
  return s;
}

/**
 * Whether the Runner's own view of the game names the card: the view shows
 * a title for it wherever it is. Read from `getPublicView`, the view a host
 * hands a seat.
 */
export function runnerSees(s: GameState, cardId: string): boolean {
  let named = false;
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    const o = node as Record<string, unknown>;
    if (o.id === cardId && typeof o.title === "string") named = true;
    Object.values(o).forEach(walk);
  };
  walk(engineIdView(s, "runner"));
  return named;
}

export const encounterOrOver = (s: GameState): boolean =>
  atEncounter(s) || !s.run;

export const idle = (s: GameState): boolean =>
  !s.run && atAction(s) && !s.pendingChoice;

/** The Runner passes priority without the window being walked on. */
export const handOver = (s: GameState): GameState =>
  raw(s, { type: "pass_window" });

export const playRun = (
  s: GameState,
  cardId: string,
  server: string,
): GameState =>
  must(s, { type: "play_event", cardId, serverId: server as ServerId });

/** The steps taken when nothing else is asked for, in this order. */
const OBVIOUS: Action["type"][] = [
  "continue_run",
  "access_card",
  "steal_agenda",
  "finish_access",
  "finish_breach",
  "accept_installed_trash",
  "accept_damage",
  "accept_tags",
  "accept_expose",
  "resolve_trace",
  "pass_window",
  "discard_to_hand_size",
];

export type Hook = (s: GameState) => GameState | undefined;

/**
 * Play on to `stop`. At each stop `hook` goes first: it returns the state
 * after the move the case names, or nothing. An open choice is answered with
 * the first of `answers` (a part of an option's id or label) that fits, each used
 * once; a choice no answer fits is an error, so a driver cannot report a
 * state it did not mean to stop in. Otherwise the obvious step is taken. A trace is resolved with neither player spending.
 */
export function go(
  s: GameState,
  stop: (s: GameState) => boolean,
  answers: string[] = [],
  hook?: Hook,
): GameState {
  const left = [...answers];
  for (let i = 0; i < 120; i++) {
    if (stop(s) || s.done) return s;
    const hooked = hook?.(s);
    if (hooked) {
      s = hooked;
      continue;
    }
    if (s.pendingChoice) {
      const ids = optionIds(s);
      const fits = (a: string) =>
        s.pendingChoice!.options.find(
          (o) => o.id.includes(a) || (o.label ?? "").includes(a),
        );
      const at = left.findIndex((a) => Boolean(fits(a)));
      debug(
        `choice[${s.pendingChoice.chooser}] ${s.pendingChoice.prompt ?? ""}: ${s.pendingChoice.options
          .map((o) => `${o.id} "${o.label}"`)
          .join(" | ")} -> ${at < 0 ? "(stop)" : left[at]}`,
      );
      if (at < 0) {
        throw new Error(
          `no answer for the choice at ${s.timingKey}: ${ids.join(" | ")}`,
        );
      }
      s = must(s, {
        type: "choose_option",
        optionId: fits(left.splice(at, 1)[0]!)!.id,
      });
      continue;
    }
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find(spendsNothingOnTrace) ??
      OBVIOUS.map((t) => legal.find((a) => a.type === t)).find(Boolean);
    if (process.env.SR_DEBUG === "2") {
      debug(
        `${s.timingKey}: ${next?.type} of ${[...new Set(legal.map((a) => a.type))].join(",")}`,
      );
    }
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = must(s, next);
  }
  throw new Error(`no stop at ${s.timingKey}`);
}

/** A hook that uses a card's paid ability the first `times` times it is offered. */
export function using(cardId: string, times = 1): Hook {
  let left = times;
  return (s) => {
    const next = offered(s, "use_paid_ability", cardId)[0];
    if (!next || left <= 0) return undefined;
    left -= 1;
    debug("use:", JSON.stringify(next));
    return must(s, next);
  };
}

/** Break up to `count` subroutines of the encountered ice with one breaker. */
export function breakSubs(
  s: GameState,
  breakerId: string,
  count = 6,
): GameState {
  for (let i = 0; i < count; i++) {
    const next = offered(s, "break_subroutine", breakerId)[0];
    if (!next) return s;
    s = must(s, next);
  }
  return s;
}

export const what = (s: GameState): string =>
  `${s.timingKey} choice=${JSON.stringify(optionIds(s))} legal=${[
    ...new Set(legalActions(s).map((a) => a.type)),
  ].join(",")}`;

/**
 * The Runner spends the last click of the turn and the game is played on to
 * the Corp's first action. The credit the click gives is taken back, so the
 * numbers of the position hold.
 */
export function corpTurnBegins(
  s: GameState,
  answers: string[] = [],
  hook?: Hook,
  keepCredit = false,
): GameState {
  s.config.stopAfterFirstCycle = false;
  s.activeSide = "runner";
  s.timingKey = "runner.takeAction";
  s.runner.clicks = 1;
  s = raw(s, { type: "basic_gain_credit" });
  if (!keepCredit) s.runner.credits -= 1;
  return go(
    s,
    (x) => x.timingKey === "corp.takeAction" && !x.pendingChoice,
    answers,
    hook,
  );
}

/** The same from the Corp's side, on to the Runner's first action. */
export function runnerTurnBegins(
  s: GameState,
  answers: string[] = [],
  hook?: Hook,
): GameState {
  s.config.stopAfterFirstCycle = false;
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 1;
  s = raw(s, { type: "basic_gain_credit" });
  s.corp.credits -= 1;
  return go(
    s,
    (x) => x.timingKey === "runner.takeAction" && !x.pendingChoice,
    answers,
    hook,
  );
}

/** The Runner gains a credit with every click but the last. */
export function spendClicks(s: GameState): GameState {
  while (s.runner.clicks > 1)
    s = go(must(s, { type: "basic_gain_credit" }), idle);
  return s;
}

/** Use a card's paid ability up to `times` times, while the engine offers it. */
export function pump(s: GameState, cardId: string, times: number): GameState {
  for (let i = 0; i < times; i++) {
    const next = offered(s, "use_paid_ability", cardId)[0];
    if (!next) return s;
    s = must(s, next);
  }
  return s;
}

/** The three central servers, as the engine names them. */
export const CENTRALS = ["hq", "rd", "archives"];

/** A paid ability of a card, if the engine offers it; `part` narrows it. */
export const ability = (s: GameState, cardId: string, part = "") =>
  offered(s, "use_paid_ability", cardId).find((a) =>
    JSON.stringify(a).includes(part),
  );

/** The first legal action of a type whose JSON holds every `parts` entry. */
export const legalAction = (
  s: GameState,
  type: Action["type"],
  ...parts: string[]
) =>
  legalActions(s).find(
    (a) => a.type === type && parts.every((p) => JSON.stringify(a).includes(p)),
  );

/** The window in which the Corp may rez the ice being approached (CR 6.9.2). */
export const atApproach = (s: GameState): boolean =>
  s.timingKey === "run.approachPaw";

/** Run on to the access of one card, taking the obvious steps on the way. */
export function toAccessOf(
  s: GameState,
  cardId: string,
  answers: string[] = [],
): GameState {
  s = go(
    s,
    (x) => offered(x, "access_card", cardId).length > 0 || idle(x),
    answers,
  );
  if (offered(s, "access_card", cardId).length > 0) {
    s = accessCard(s, cardId);
  }
  return s;
}

/** Idle, with no tags or damage still waiting to be taken or prevented. */
export const settled = (s: GameState): boolean =>
  idle(s) && !s.pendingTags && !s.pendingDamage;

/**
 * Play on to the approach of a piece of ice and rez it there, if the engine
 * offers the rez. The Runner hands priority over where the Corp needs it.
 */
export function rezOnApproach(s: GameState, iceId: string): GameState {
  s = go(
    s,
    (x) => offered(x, "rez_ice", iceId).length > 0 || idle(x),
    [],
    (x) =>
      x.run &&
      atApproach(x) &&
      !offered(x, "rez_ice", iceId).length &&
      legalAction(x, "pass_window")
        ? handOver(x)
        : undefined,
  );
  const rez = offered(s, "rez_ice", iceId)[0];
  return rez ? raw(s, rez) : s;
}

/**
 * The Runner breaks nothing: the encountered ice's subroutines resolve, with
 * `answers` for the choices they open. Stops once the encounter is over.
 */
export function letSubsFire(
  s: GameState,
  answers: string[] = [],
  stop: (s: GameState) => boolean = (x) =>
    !x.pendingChoice && (!x.run || !atEncounter(x)),
): GameState {
  return s.run && atEncounter(s)
    ? go(raw(s, { type: "pass_window" }), stop, answers)
    : s;
}

/**
 * A hook that resolves a sabotage (CR 10.12.2) with the Corp taking the named
 * HQ cards and no others; with `fewest`, as few of them as the engine
 * accepts. Where the engine asks card by card and offers no way to stop, the
 * first card it offers is taken.
 */
export const sabotage =
  (hqCardIds: string[], fewest = false): Hook =>
  (s) => {
    if (legalAction(s, "resolve_sabotage")) {
      const sets = fewest
        ? hqCardIds.map((_, n) => hqCardIds.slice(0, n)).concat([hqCardIds])
        : [hqCardIds];
      const ok = sets.find((ids) =>
        accepts(s, { type: "resolve_sabotage", hqCardIds: ids }),
      );
      return raw(s, { type: "resolve_sabotage", hqCardIds: ok ?? hqCardIds });
    }
    const ids = optionIds(s);
    if (!ids.some((id) => id.startsWith("sabotage-"))) return undefined;
    debug("sabotage:", ids.join(" | "));
    const want = fewest
      ? undefined
      : hqCardIds
          .map((id) => `sabotage-hq:${id}`)
          .find((id) => ids.includes(id));
    const stop = ids.find((id) => !id.startsWith("sabotage-hq:"));
    return raw(s, {
      type: "choose_option",
      optionId: want ?? stop ?? ids[0]!,
    });
  };

/**
 * The stack holds exactly `size` cards, `top` first and named for the
 * comparison; filler (Easy Mark) makes up the rest, and filler beyond `size`
 * leaves the game. Every card goes in with `putCard` or out with `moveCard`.
 */
export function stackOf(b: Board, size: number, top: string[] = []): string[] {
  if (top.length > size) {
    throw new Error(
      `stackOf: ${top.length} named cards do not fit a stack of ${size}`,
    );
  }
  const ids = top.map((defId, i) =>
    b.remember(putCard(b.s, defId, "runner:stack", { index: i }).id),
  );
  while (b.s.runner.deck.length > size) {
    moveCard(b.s, b.s.runner.deck.at(-1)!, "removed-from-game");
  }
  while (b.s.runner.deck.length < size) {
    putCard(b.s, "easy-mark", "runner:stack");
  }
  return ids;
}

/**
 * A new game with these decks, set up by the engine as a playout deals one:
 * decks shuffled, starting hands drawn, and the game at the Corp's mulligan
 * (CR 1.6.5 to 1.6.6a). Each card of a deck is named by its definition id
 * and its place in the list, as `dealDecks` names it. For a position that
 * starts with the game's own set-up (Ayla "Bios" Rahim, CR 1.6.1a).
 */
export function dealGame(
  r: Report,
  decks: { corp: Deck; runner: Deck },
  seed = 1,
): GameState {
  const s = dealDecks(decks, seed, { log: true });
  for (const card of Object.values(s.cards)) {
    if (!r.ids.has(card.title)) r.ids.set(card.title, card.id);
    else r.duplicates.add(card.title);
  }
  return s;
}

/**
 * The engine's own word on the last run that ended (CR 6.8.4): declared
 * successful, declared unsuccessful, or neither (CR 6.8.4a, 6.8.4b). The
 * turn's flags say only whether some run this turn was each kind, so the
 * outcome is read from the `end_run` event each step returns, kept beside
 * the state that step returned and carried to the states after it. A run
 * declared both successful and unsuccessful is reported as such.
 */
interface RunRecord {
  /** The last run's outcome, once a run has ended. */
  outcome: string;
  /** Declarations made in the run in progress. */
  declared: ReadonlySet<string>;
}

const runRecords = new WeakMap<GameState, RunRecord>();

/**
 * The cards accessed so far, in order, from the `access_card` events the
 * steps that led to each state returned (CR 7.2.1). Kept beside the state as
 * the run record is.
 */
const accessRecords = new WeakMap<GameState, readonly string[]>();

{
  const previous = setApplyHook(null);
  setApplyHook((state, action, events, before) => {
    previous?.(state, action, events, before);
    const accessed = events.flatMap((e) =>
      e.kind === "access_card" ? [e.card] : [],
    );
    accessRecords.set(state, [
      ...(accessRecords.get(before) ?? []),
      ...accessed,
    ]);
    let record = runRecords.get(before) ?? {
      outcome: "neither",
      declared: new Set<string>(),
    };
    for (const event of events) {
      if (
        event.kind === "declare_run_successful" ||
        event.kind === "declare_run_unsuccessful"
      ) {
        record = {
          ...record,
          declared: new Set([...record.declared, event.kind]),
        };
      } else if (event.kind === "end_run") {
        const both =
          record.declared.has("declare_run_successful") &&
          record.declared.has("declare_run_unsuccessful");
        record = {
          outcome: both
            ? "declared both successful and unsuccessful"
            : event.outcome,
          declared: new Set(),
        };
      }
    }
    runRecords.set(state, record);
  });
}

/** A copy of `s` that keeps its record of the last run and its accesses. */
export function snapshot(s: GameState): GameState {
  const copy = cloneState(s);
  const record = runRecords.get(s);
  if (record) runRecords.set(copy, record);
  const accessed = accessRecords.get(s);
  if (accessed) accessRecords.set(copy, accessed);
  return copy;
}

/** A mark of how many cards had been accessed by `s`, for `accessedAfter`. */
export function accessMark(s: GameState): number {
  return accessRecords.get(s)?.length ?? 0;
}

/**
 * The titles of the cards accessed after `mark` up to `s`, in order, by the
 * `access_card` events (CR 7.2.1). A chosen card whose access was replaced or
 * refused is not one of them. Throws when `s` was copied outside
 * `applyAction` (use `snapshot`), which would lose the record.
 */
export function accessedAfter(s: GameState, mark: number): string[] {
  const accessed = accessRecords.get(s);
  if (!accessed) {
    throw new Error("accessedAfter: this state has no record of its accesses");
  }
  return accessed.slice(mark).map((id) => s.cards[id]?.title ?? id);
}

export function lastRunOutcome(s: GameState): string {
  return runRecords.get(s)?.outcome ?? "neither";
}

/**
 * In an encounter outside a run on the Corp's turn the Corp, the active
 * player, has priority first (CR 9.2.7a): it passes, and the Runner acts.
 */
export function toRunnerPriority(s: GameState): GameState {
  for (let i = 0; i < 2; i++) {
    if (s.timingKey !== "run.encounterPaw") return s;
    if (currentPriorityWindow(s)?.priorityHolder !== "corp") return s;
    s = must(s, { type: "pass_window" });
  }
  return s;
}
