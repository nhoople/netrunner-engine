/**
 * Second reader, FX-hidden-sweep-1b: one driver per case in
 * `fx-hidden-sweep-1b.json`. Facedown installed Runner cards (installed by
 * Apex: Invasive Predator or by Hunting Grounds, or hosted facedown on ice)
 * meet Corp operations, ice, agendas and assets that trash or move a card
 * of some type, Runner events and costs that need a card of some type, and
 * cards that host or move onto a card. A driver builds the position by
 * legal moves (tests/helpers/game.ts), plays the listed steps and reports
 * what the engine did. It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `legal(<step>)`: whether the engine accepts the move the step tries
 *   (the action listed by `legalActions`, or `applyAction` on a copy).
 *   When it accepts, the driver takes the move; when not, the state is
 *   read as it is.
 * - `optionCount(<step>)`: how many installed cards the choosing player's
 *   own seat view (`engineIdView`) offers as targets in the choices the
 *   step opens (in the Caïssa cases, pieces of ice). A pass, cancel or "no
 *   target" entry is not a card and is not counted. When no choice opens,
 *   it is 0.
 * - `chooser(<step>)`: who is asked at the first choice the step opens
 *   ("none" when none opens).
 * - `runner.facedownInstalled`: how many cards are installed on the Runner
 *   side facedown.
 *
 * Numbers set directly, not reached by moves, say so in a comment.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { hostCard, setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { atRunnerAction, drive, must } from "../rulings/rulings-helpers.js";
import { accepts } from "./harness.js";
import type { Report } from "./harness.js";
import { debug } from "./driving.js";
import type { Driver } from "./driving.js";

const APEX = "apex-invasive-predator";
const SURE_GAMBLES = Array<string>(5).fill("sure-gamble");

/** Name the cards the case observes by their titles. */
function name(r: Report, s: GameState, ...ids: string[]): void {
  for (const id of ids) {
    const title = s.cards[id]?.title;
    if (!title) throw new Error(`no card ${id}`);
    if (r.ids.has(title) && r.ids.get(title) !== id) r.duplicates.add(title);
    else r.ids.set(title, id);
  }
}

/** Take a credit with each click the active player has left. */
function spendAll(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/** From the Corp's action, play on to Apex's question as the Runner's turn begins. */
function toApex(s: GameState): GameState {
  s = drive(spendAll(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  return s;
}

/** Answer Apex: install `id` from the grip facedown. */
function apexInstall(s: GameState, id: string): GameState {
  s = act(s, { type: "choose_option", optionId: "accept" });
  s = act(s, { type: "choose_option", optionId: `apex-fd:${id}` });
  if (s.cards[id]?.zone !== "runner:installed" || s.cards[id]?.faceup) {
    throw new Error(`${id} was not installed facedown`);
  }
  return toRunnerAction(s);
}

/** Answer Apex: install nothing. */
function apexDecline(s: GameState): GameState {
  return toRunnerAction(act(s, { type: "choose_option", optionId: "decline" }));
}

/**
 * Hunting Grounds: "[trash]: Install the top 3 cards of your stack
 * facedown." The engine lists it in the window after an action.
 */
function huntingGrounds(s: GameState, id = "hunting-grounds-1"): GameState {
  s = act(s, {
    type: "use_paid_ability",
    cardId: id,
    abilityId: "hunting-grounds-install",
  });
  return toRunnerAction(s);
}

/** Installed Runner cards that are facedown. */
function facedownInstalled(s: GameState): number {
  return Object.values(s.cards).filter(
    (c) => c.zone === "runner:installed" && c.faceup === false,
  ).length;
}

/** The listed action of `type` for `cardId`, or undefined. */
function listed(s: GameState, type: Action["type"], cardId: string) {
  return legalActions(s).find(
    (a) => a.type === type && "cardId" in a && a.cardId === cardId,
  );
}

/**
 * Whether the engine accepts playing `cardId` (an operation or an event),
 * and the state after it plays it when it does.
 */
function tryPlay(s: GameState, cardId: string): [boolean, GameState] {
  const type =
    s.cards[cardId]?.zone === "corp:hq" ? "play_operation" : "play_event";
  const action =
    listed(s, type, cardId) ?? ({ type, cardId } as unknown as Action);
  if (!accepts(s, action)) return [false, s];
  return [true, play(s, cardId)];
}

/** Whether option id `option` names card `id`. */
function mentions(option: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w-])${escaped}($|[^\\w-])`).test(option);
}

/** What a walk saw. */
interface Watch {
  /** Who was asked at the first choice that was not a trigger order. */
  chooser?: string;
  /** Installed cards offered as targets at any choice. */
  targets: Set<string>;
  /** Answers taken. */
  chosen: Set<string>;
}

interface WalkOptions {
  /** Option id parts to take, first match in this order; else the first option. */
  answers?: readonly string[];
  /**
   * Option id parts taken once each, in order, before `answers`: the first
   * is taken at the first choice that offers it, then the next.
   */
  queue?: readonly string[];
  /** Credits the Corp spends on the first trace; the Runner spends nothing. */
  corpBoost?: number;
  /** Where the walk ends; by default the active player's next action. */
  stop?: (s: GameState) => boolean;
  /** Which cards count as targets; by default installed Runner cards. */
  target?: (s: GameState, id: string) => boolean;
  /** Called once, at the first choice that offers a target, before it is answered. */
  pause?: (s: GameState, targets: string[]) => void;
}

const PASSIVE: readonly Action["type"][] = [
  "continue_run",
  "access_card",
  "steal_agenda",
  "finish_access",
  "finish_breach",
  "pass_window",
  "discard_to_hand_size",
];

/**
 * Walk the game from `s` to `stop` (by default the next action of either
 * player, out of any run and choice), answering each choice as `o.answers`
 * says and recording in `w` who chose and which installed cards were
 * offered. Traces: the Corp spends `o.corpBoost` (else nothing) and the
 * Runner nothing. A choice of trigger order only takes the first.
 */
function walk(s: GameState, w: Watch, o: WalkOptions = {}): GameState {
  const stop =
    o.stop ??
    ((x: GameState) =>
      !x.run && !x.pendingChoice && x.timingKey.endsWith(".takeAction"));
  const isTarget =
    o.target ??
    ((x: GameState, id: string) => x.cards[id]?.zone === "runner:installed");
  const answers = o.answers ?? [];
  const queue = [...(o.queue ?? [])];
  let boosted = false;
  let paused = false;
  for (let i = 0; i < 300; i++) {
    s = answerBreachOnly(s);
    if (s.done || stop(s)) return s;
    const choice = s.pendingChoice;
    if (choice) {
      const ids = (
        engineIdView(s, choice.chooser).pendingChoice?.options ?? []
      ).map((x) => x.id);
      if (ids.length === 0) {
        throw new Error(`a choice with no option at ${s.timingKey}`);
      }
      if (ids.every((id) => id.startsWith("trigger:"))) {
        s = must(s, { type: "choose_option", optionId: ids[0]! });
        continue;
      }
      // An identity's own offer that is not part of the case is declined.
      const identity =
        choice.sourceId === s.corp.identityId ||
        choice.sourceId === s.runner.identityId;
      if (identity && ids.includes("decline")) {
        s = must(s, { type: "choose_option", optionId: "decline" });
        continue;
      }
      w.chooser ??= choice.chooser;
      const targets = Object.keys(s.cards).filter(
        (id) => isTarget(s, id) && ids.some((x) => mentions(x, id)),
      );
      for (const t of targets) w.targets.add(t);
      if (targets.length > 0 && o.pause && !paused) {
        paused = true;
        o.pause(s, targets);
      }
      const head = queue[0];
      const queued =
        head !== undefined && ids.some((id) => id.includes(head))
          ? queue.shift()
          : undefined;
      const answer =
        queued ?? answers.find((a) => ids.some((id) => id.includes(a)));
      const id = answer ? ids.find((x) => x.includes(answer))! : ids[0]!;
      debug(
        `${choice.chooser} at ${s.timingKey}: [${ids.join(", ")}] -> ${id}`,
      );
      if (answer) w.chosen.add(answer);
      s = must(s, { type: "choose_option", optionId: id });
      continue;
    }
    const legal = legalActions(s);
    if (s.trace) {
      const boost: Action = { type: "boost_trace", credits: o.corpBoost ?? 0 };
      if (o.corpBoost && !boosted && accepts(s, boost)) {
        boosted = true;
        s = must(s, boost);
        continue;
      }
      const settle =
        legal.find((a) => a.type === "resolve_trace") ??
        legal.find((a) => a.type === "boost_trace" && a.credits === 0);
      if (settle) {
        s = must(s, settle);
        continue;
      }
    }
    const picks = legal.filter((a) => a.type === "choose_trash_program");
    if (picks.length > 0) {
      w.chooser ??= "runner";
      const ids = picks.map((a) => ("cardId" in a ? a.cardId : ""));
      for (const id of ids) if (isTarget(s, id)) w.targets.add(id);
      const at = ids.findIndex((id) => answers.some((a) => id.includes(a)));
      s = must(s, picks[Math.max(at, 0)]!);
      continue;
    }
    const next = PASSIVE.map((t) => legal.find((a) => a.type === t)).find(
      Boolean,
    );
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    s = must(s, next);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

const watch = (): Watch => ({ targets: new Set(), chosen: new Set() });

/** Report a walk's optionCount (and chooser) at `label`. */
function reportWalk(r: Report, w: Watch, label: string, chooser = false) {
  r.fact(`optionCount(${label})`, w.targets.size, label);
  if (chooser) r.fact(`chooser(${label})`, w.chooser ?? "none", label);
}

/** End the active player's turn, each click left taking a credit. */
const toCorp = (s: GameState): GameState => toCorpAction(endTurn(s));

/**
 * Hunting Grounds turn: from the Corp's first action, play on to the
 * Runner's turn and install Hunting Grounds faceup (a click and its cost),
 * stopping in the window after that action, where its ability is listed.
 */
function hgInstalled(s: GameState): GameState {
  s = toRunnerAction(endTurn(s));
  return runnerInstall(s, "hunting-grounds-1");
}

// ---------------------------------------------------------------------------
// Corp operations against a card Apex installed facedown (cases 1-9, 22).

interface OperationCase {
  op: string;
  hidden: string;
  /** Tags set directly at the start (the position gives them). */
  tags?: number;
  /** The Runner's turn after Apex (by default nothing: the clicks take credits). */
  runnerTurn?: (s: GameState, w: Watch) => GameState;
  corpTurn?: (s: GameState) => GameState;
  hq?: string[];
  rd?: string[];
  answers?: string[];
  corpBoost?: number;
  /** Runner credits set directly when the Runner's turn begins. */
  runnerCredits?: number;
  extra?: string[];
}

/**
 * Turn 1: the Corp takes `corpTurn` (else credits). The Runner's turn:
 * Apex installs `hidden` facedown ([apex]), then `runnerTurn` ([run],
 * [steal], [trash]) and credits with the clicks left ([end]). Turn 2: the
 * Corp (10 credits, set directly) plays the operation ([play]), walked to
 * its next action.
 */
function operation(c: OperationCase): Driver {
  return (r) => {
    let s = newGame({
      hq: [c.op, ...(c.hq ?? [])],
      rd: c.rd ?? [],
      grip: [c.hidden],
      runnerIdentity: APEX,
    });
    const op = `${c.op}-1`;
    const hidden = `${c.hidden}-1`;
    name(r, s, op, hidden, ...(c.extra ?? []));
    // Set directly: the tags the position gives the Runner.
    if (c.tags) s.runner.tags = c.tags;
    if (c.corpTurn) s = c.corpTurn(s);
    s = toApex(s);
    // Set directly: the Runner's credits the position gives.
    if (c.runnerCredits !== undefined) s.runner.credits = c.runnerCredits;
    s = r.snap("apex", apexInstall(s, hidden));
    if (c.runnerTurn) {
      for (const label of ["run", "steal", "trash"]) {
        r.snap(label, s);
      }
      s = c.runnerTurn(s, watch());
      for (const label of ["run", "steal", "trash"]) r.snap(label, s);
    }
    s = r.snap("end", toCorp(s));
    // Set directly: the Corp's 10 credits the position gives.
    s.corp.credits = 10;
    const [legal, played] = tryPlay(s, op);
    r.fact("legal(play)", legal, "play");
    const w = watch();
    s = legal
      ? walk(played, w, { answers: c.answers, corpBoost: c.corpBoost })
      : s;
    r.snap("play", s);
    reportWalk(r, w, "play");
  };
}

/** The Runner runs `server`, walked to the end, the clicks left taking credits later. */
const runOn =
  (server: "hq" | "rd" | "archives") =>
  (s: GameState, w: Watch): GameState =>
    walk(act(s, { type: "basic_run", serverId: server }), w);

/**
 * The Runner's turn for a "trashed a card while accessing it" condition:
 * run the PAD Campaign remote, access it and pay its trash cost (4).
 */
function trashPadOnAccess(s: GameState): GameState {
  while (s.runner.credits < 4 && s.runner.clicks > 1) {
    s = act(s, { type: "basic_gain_credit" });
  }
  s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
  s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
  s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
  if (s.run) s = walk(s, watch());
  return toRunnerAction(s);
}

// ---------------------------------------------------------------------------
// Ice subroutines against a card Apex installed facedown (cases 10-16).

/**
 * Turn 1: the Corp installs `ice` protecting HQ. The Runner's turn: Apex
 * installs `hidden` facedown ([apex]); the Runner runs HQ, the Corp (10
 * credits, set directly) rezzes the ice, and the run is walked to its end
 * with no subroutine broken ([subs]).
 */
function iceEncounter(
  ice: string,
  hidden: string,
  queue: string[] = [],
): Driver {
  return (r) => {
    let s = newGame({
      hq: [ice, "hedge-fund", "hedge-fund"],
      grip: [hidden],
      runnerIdentity: APEX,
    });
    const iceId = `${ice}-1`;
    const id = `${hidden}-1`;
    name(r, s, iceId, id);
    s = corpInstall(s, iceId, { ice: "hq" });
    s = r.snap("apex", apexInstall(toApex(s), id));
    // Set directly: HQ holds the 2 Hedge Funds the position gives, no more.
    setZone(s, "corp:hq", ["hedge-fund-1", "hedge-fund-2"]);
    // Set directly: the Corp's 10 credits the position gives.
    s.corp.credits = 10;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [iceId] });
    const w = watch();
    r.snap("subs", walk(s, w, { queue }));
    reportWalk(r, w, "subs");
  };
}

/**
 * Turn 1: the Corp installs Enforcer 1.0 protecting HQ and Hostile Takeover
 * in a new remote, and advances it. The Runner declines Apex. Turn 2: the
 * Corp advances and scores Hostile Takeover. The Runner's turn: Apex
 * installs `hidden` ([apex]). The Runner runs HQ, the Corp (10 credits,
 * set directly) rezzes Enforcer 1.0 on approach, forfeiting Hostile
 * Takeover. In the encounter the Runner breaks every subroutine but the one
 * whose text names `unbroken` ("Lose [click]: Break 1 subroutine"), and the
 * run is walked to its end ([subs]).
 */
function enforcer(hidden: string, unbroken: string): Driver {
  return (r) => {
    let s = newGame({
      hq: ["enforcer-1-0", "hostile-takeover"],
      grip: [hidden],
      runnerIdentity: APEX,
    });
    const ice = "enforcer-1-0-1";
    const agenda = "hostile-takeover-1";
    const id = `${hidden}-1`;
    name(r, s, ice, id);
    s = corpInstall(s, ice, { ice: "hq" });
    s = corpInstall(s, agenda, "new");
    s = advance(s, agenda);
    s = apexDecline(toApex(s));
    s = toCorp(s);
    s = score(advance(s, agenda), agenda);
    if (s.pendingChoice?.sourceId === s.corp.identityId) {
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    s = r.snap("apex", apexInstall(toApex(s), id));
    // Set directly: the Corp's 10 credits the position gives.
    s.corp.credits = 10;
    s = startRun(s, "hq", "approach_ice", 0);
    const rezIt = (x: GameState) =>
      legalActions(x).find((a) => a.type === "rez_ice" && a.cardId === ice);
    for (let i = 0; i < 4 && !rezIt(s); i++) {
      s = must(s, { type: "pass_window" });
    }
    const rezAction = rezIt(s);
    if (!rezAction)
      throw new Error(`Enforcer 1.0 not rezzable at ${s.timingKey}`);
    s = must(s, rezAction);
    const breakable = (x: GameState) =>
      legalActions(x).some((a) => a.type === "break_bioroid_subroutine");
    for (let i = 0; i < 6 && !breakable(s) && s.run; i++) {
      s = must(s, { type: "pass_window" });
    }
    const subs = s.cards[ice]?.subroutines ?? [];
    const keep = subs.findIndex((sub) =>
      JSON.stringify(sub).toLowerCase().includes(unbroken),
    );
    if (keep < 0) throw new Error(`no Enforcer subroutine names ${unbroken}`);
    for (let subIndex = 0; subIndex < subs.length; subIndex++) {
      if (subIndex === keep) continue;
      s = must(s, { type: "break_bioroid_subroutine", subIndex });
    }
    const w = watch();
    r.snap("subs", walk(s, w));
    reportWalk(r, w, "subs");
  };
}

// ---------------------------------------------------------------------------
// Agendas and assets (cases 17-21).

/**
 * Turn 1: the Corp installs `agenda` in a new remote and advances it twice.
 * The Runner's turn: Apex installs `hidden` ([apex]), or the Runner
 * installs Hunting Grounds and uses it ([facedown]); the clicks left take
 * credits ([end]). Turn 2: the Corp (10 credits, set directly) advances it
 * twice more (`more`) and scores it ([score]), walked to its next action.
 */
function scoreAgenda(
  agenda: string,
  route: "apex" | string[],
  answers: string[],
  more = 2,
  observe: string[] = [],
): Driver {
  return (r) => {
    const apex = route === "apex";
    let s = newGame({
      hq: [agenda],
      grip: apex ? observe.slice(0, 1) : ["hunting-grounds"],
      stack: apex ? [] : [...route, ...SURE_GAMBLES],
      runnerIdentity: apex ? APEX : undefined,
    });
    const id = `${agenda}-1`;
    name(r, s, id, ...observe.map((d) => `${d}-1`));
    s = corpInstall(s, id, "new");
    s = advance(advance(s, id), id);
    if (apex) {
      s = r.snap("apex", apexInstall(toApex(s), `${observe[0]}-1`));
    } else {
      s = r.snap("facedown", huntingGrounds(hgInstalled(s)));
    }
    s = r.snap("end", toCorp(s));
    // Set directly: the Corp's 10 credits the position gives.
    s.corp.credits = 10;
    for (let i = 0; i < more; i++) s = advance(s, id);
    const w = watch();
    r.snap("score", walk(score(s, id), w, { answers }));
    reportWalk(r, w, "score");
  };
}

// ---------------------------------------------------------------------------
// Runner events whose cost or play needs a card of a type (cases 23-27).

/**
 * Turn 1: the Runner installs Hunting Grounds and uses it ([facedown]).
 * Turn 2: with 10 credits (set directly) and 4 clicks, the Runner tries to
 * play `event` ([play]).
 */
function costEvent(event: string, top: string[], grip: string[] = []): Driver {
  return (r) => {
    let s = newGame({
      grip: ["hunting-grounds", event, ...grip],
      stack: [...top, ...SURE_GAMBLES],
    });
    const id = `${event}-1`;
    name(r, s, id, `${top[0]}-1`);
    // Set directly: the grip holds the position's cards, not the default deal.
    setZone(s, "runner:grip", [
      "hunting-grounds-1",
      id,
      ...grip.map((d) => `${d}-1`),
    ]);
    s = r.snap("facedown", huntingGrounds(hgInstalled(s)));
    s = toRunnerAction(endTurn(toCorp(s)));
    // Set directly: the Runner's 10 credits the position gives.
    s.runner.credits = 10;
    const [legal, played] = tryPlay(s, id);
    r.fact("legal(play)", legal, "play");
    s = legal ? walk(played, watch()) : s;
    r.snap("play", s);
  };
}

// ---------------------------------------------------------------------------
// Hunting Grounds positions with a Corp card on turn 2 (cases 20, 34-36, 42).

interface HgCorpCase {
  /** The top three cards of the stack. */
  top: string[];
  hq: string[];
  rd?: string[];
  grip?: string[];
  tags?: number;
  /** The Corp's turn 1. */
  corpTurn1?: (s: GameState) => GameState;
  /** The Runner's turn after Hunting Grounds ([run]). */
  runnerTurn?: (s: GameState) => GameState;
  /** The Corp's step on turn 2, with the label it is read at. */
  label: "play" | "use";
  step: (s: GameState) => [boolean, GameState];
  answers?: string[];
  observe: string[];
}

/**
 * Turn 1: `corpTurn1`; the Runner installs Hunting Grounds and uses it
 * ([facedown]), takes `runnerTurn` ([run]) and credits with the clicks
 * left ([end]). Turn 2: the Corp (10 credits, set directly) takes `step`
 * ([play] or [use]), walked to its next action.
 */
function hgCorp(c: HgCorpCase): Driver {
  return (r) => {
    let s = newGame({
      hq: c.hq,
      rd: c.rd ?? [],
      grip: ["hunting-grounds", ...(c.grip ?? [])],
      stack: [...c.top, ...SURE_GAMBLES],
    });
    name(r, s, ...c.observe);
    // Set directly: the grip holds the position's cards, not the default deal.
    setZone(s, "runner:grip", [
      "hunting-grounds-1",
      ...(c.grip ?? []).map((d, i) => `${d}-${i + 1}`),
    ]);
    // Set directly: the tags the position gives the Runner.
    if (c.tags) s.runner.tags = c.tags;
    if (c.corpTurn1) s = c.corpTurn1(s);
    s = r.snap("facedown", huntingGrounds(hgInstalled(s)));
    if (c.runnerTurn) s = r.snap("run", c.runnerTurn(s));
    s = r.snap("end", toCorp(s));
    // Set directly: the Corp's 10 credits the position gives.
    s.corp.credits = 10;
    const [legal, after] = c.step(s);
    r.fact(`legal(${c.label})`, legal, c.label);
    const w = watch();
    s = legal ? walk(after, w, { answers: c.answers }) : s;
    r.snap(c.label, s);
    reportWalk(r, w, c.label);
    r.fact("runner.facedownInstalled", facedownInstalled(s), c.label);
  };
}

/** Use `cardId`'s paid ability `abilityId` if the engine accepts it. */
const useAbility =
  (cardId: string, abilityId: string) =>
  (s: GameState): [boolean, GameState] => {
    const action: Action = { type: "use_paid_ability", cardId, abilityId };
    return accepts(s, action) ? [true, act(s, action)] : [false, s];
  };

// ---------------------------------------------------------------------------
// Runner programs and resources (cases 28-33).

/**
 * Turn 1: the Corp installs SDS Drone Deployment in a new remote. The
 * Runner installs Hunting Grounds and uses it ([facedown]), runs the remote
 * and, at the access, tries to steal it ([steal]).
 */
const sdsSteal: Driver = (r) => {
  let s = newGame({
    hq: ["sds-drone-deployment"],
    grip: ["hunting-grounds"],
    stack: ["corroder", "kati-jones", "akamatsu-mem-chip", ...SURE_GAMBLES],
  });
  const sds = "sds-drone-deployment-1";
  name(r, s, sds, "corroder-1");
  s = corpInstall(s, sds, "new");
  s = r.snap("facedown", huntingGrounds(hgInstalled(s)));
  s = act(s, { type: "basic_run", serverId: serverOf(s, sds) });
  // Walk the run to the access of SDS Drone Deployment.
  const atAccess = (x: GameState) =>
    !!x.pendingChoice ||
    legalActions(x).some(
      (a) =>
        (a.type === "steal_agenda" || a.type === "finish_access") &&
        (!("cardId" in a) || a.cardId === sds),
    );
  s = walk(s, watch(), { stop: (x) => !x.run || atAccess(x) });
  const steal: Action = { type: "steal_agenda", cardId: sds };
  const legal = !!s.run && !s.pendingChoice && accepts(s, steal);
  r.fact("legal(steal)", legal, "steal");
  if (legal) s = must(s, steal);
  if (s.run || s.pendingChoice) {
    s = walk(s, watch(), { answers: ["decline", "no-steal"] });
  }
  r.snap("steal", s);
};

/**
 * Turn 1: the Corp installs SDS Drone Deployment in a new remote and
 * advances it twice. The Runner installs Hunting Grounds and uses it
 * ([facedown]); the clicks take credits ([end]). Turn 2: the Corp (10
 * credits, set directly) advances it three times and scores it ([score]).
 */
const sdsScore = scoreAgenda(
  "sds-drone-deployment",
  ["corroder", "kati-jones", "akamatsu-mem-chip"],
  [],
  3,
  ["corroder"],
);

/**
 * Turn 1: the Corp installs Bloodletter protecting HQ. The Runner installs
 * Hunting Grounds and uses it ([facedown]), runs HQ; the Corp (10 credits,
 * set directly) rezzes Bloodletter, and the run is walked to its end with
 * its subroutine unbroken ([sub]).
 */
const bloodletter: Driver = (r) => {
  let s = newGame({
    hq: ["bloodletter"],
    grip: ["hunting-grounds"],
    stack: ["corroder", "kati-jones", "akamatsu-mem-chip", ...SURE_GAMBLES],
  });
  name(r, s, "corroder-1");
  s = corpInstall(s, "bloodletter-1", { ice: "hq" });
  s = r.snap("facedown", huntingGrounds(hgInstalled(s)));
  // Set directly: the Corp's credits to rez Bloodletter.
  s.corp.credits = 10;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bloodletter-1"] });
  const w = watch();
  r.snap("sub", walk(s, w));
  reportWalk(r, w, "sub", true);
};

/**
 * The Runner installs Hunting Grounds and uses it ([facedown]); with
 * Uninstall the only card in the grip (set directly), plays it ([play]).
 */
function uninstall(top: string[]): Driver {
  return (r) => {
    let s = newGame({
      grip: ["hunting-grounds", "uninstall"],
      stack: [...top, ...SURE_GAMBLES],
    });
    name(r, s, `${top[0]}-1`);
    s = hgInstalled(s);
    // Set directly: Uninstall is the only card in the grip.
    setZone(s, "runner:grip", ["uninstall-1"]);
    s = r.snap("facedown", huntingGrounds(s));
    const [legal, played] = tryPlay(s, "uninstall-1");
    r.fact("legal(play)", legal, "play");
    const w = watch();
    s = legal ? walk(played, w) : s;
    r.snap("play", s);
    reportWalk(r, w, "play");
  };
}

/**
 * Turn 1: the Runner installs Urban Art Vernissage and Hunting Grounds and
 * uses Hunting Grounds; the grip is emptied (set directly). The Corp's turn
 * 2 takes credits; the Runner's turn 2 begins and is walked to its first
 * action ([turn-begins]).
 */
const urbanArt: Driver = (r) => {
  let s = newGame({
    grip: ["urban-art-vernissage", "hunting-grounds"],
    stack: ["slap-vandal", "kati-jones", "akamatsu-mem-chip", ...SURE_GAMBLES],
  });
  name(r, s, "slap-vandal-1", "urban-art-vernissage-1");
  s = toRunnerAction(endTurn(s));
  s = toRunnerAction(runnerInstall(s, "urban-art-vernissage-1"));
  s = huntingGrounds(runnerInstall(s, "hunting-grounds-1"));
  // Set directly: the grip is empty.
  setZone(s, "runner:grip", []);
  s = spendAll(toCorp(s));
  const w = watch();
  s = walk(s, w, { stop: atRunnerAction });
  r.snap("turn-begins", s);
  reportWalk(r, w, "turn-begins");
};

// ---------------------------------------------------------------------------
// Hosting (cases 37-47).

/**
 * Turn 1: the Runner declines Apex and installs Gebrselassie. Turn 2: Apex
 * installs Corroder facedown ([apex]); the Runner uses Gebrselassie's host
 * ability ([use]).
 */
const gebrselassie: Driver = (r) => {
  let s = newGame({
    grip: ["gebrselassie", "corroder"],
    runnerIdentity: APEX,
  });
  const geb = "gebrselassie-1";
  name(r, s, geb, "corroder-1");
  s = toRunnerAction(runnerInstall(apexDecline(toApex(s)), geb));
  s = toCorp(s);
  s = r.snap("apex", apexInstall(toApex(s), "corroder-1"));
  const abilities = (s.cards[geb]?.paidAbilities ?? []).map(
    (a) => (a as { id: string }).id,
  );
  const abilityId = abilities.find((a) => a.includes("host")) ?? abilities[0];
  if (!abilityId) throw new Error("Gebrselassie has no paid ability");
  const [legal, used] = useAbility(geb, abilityId)(s);
  r.fact("legal(use)", legal, "use");
  const w = watch();
  s = legal ? walk(used, w, { answers: ["corroder-1"] }) : s;
  r.snap("use", s);
  reportWalk(r, w, "use");
};

/**
 * Apex installs Corroder facedown ([apex]); the Runner installs GAMEDRAGON
 * Pro from the grip, walked to its next action ([install]).
 */
const gamedragon: Driver = (r) => {
  let s = newGame({
    grip: ["corroder", "gamedragon-pro"],
    runnerIdentity: APEX,
  });
  name(r, s, "gamedragon-pro-1", "corroder-1");
  s = r.snap("apex", apexInstall(toApex(s), "corroder-1"));
  const w = watch();
  s = walk(runnerInstall(s, "gamedragon-pro-1"), w, {
    answers: ["corroder-1"],
  });
  r.snap("install", s);
  reportWalk(r, w, "install");
};

/**
 * Apex installs Corroder facedown ([apex]); with 10 credits (set directly)
 * the Runner tries to install `mod` with the install action ([install]):
 * onto Corroder if the engine lists that, else anywhere it lists.
 */
function mod(defId: string): Driver {
  return (r) => {
    let s = newGame({ grip: ["corroder", defId], runnerIdentity: APEX });
    const id = `${defId}-1`;
    name(r, s, id, "corroder-1");
    s = r.snap("apex", apexInstall(toApex(s), "corroder-1"));
    // Set directly: the Runner's 10 credits the position gives.
    s.runner.credits = 10;
    const installs = legalActions(s).filter(
      (a): a is Extract<Action, { type: "basic_install" }> =>
        a.type === "basic_install" && a.cardId === id,
    );
    const onCorroder = installs.find(
      (a) =>
        a.destination.kind === "host_card" &&
        a.destination.hostId === "corroder-1",
    );
    const install = onCorroder ?? installs[0];
    r.fact("legal(install)", !!install, "install");
    if (install) s = walk(must(s, install), watch());
    r.snap("install", s);
  };
}

/**
 * Turn 1: Hunting Grounds route ([facedown], [end]). Turn 2: the Corp (10
 * credits, set directly) plays MCA Informant ([play]).
 */
const mcaInformant = hgCorp({
  top: ["kati-jones", "corroder", "akamatsu-mem-chip"],
  hq: ["mca-informant"],
  label: "play",
  step: (s) => tryPlay(s, "mca-informant-1"),
  observe: ["kati-jones-1", "mca-informant-1"],
});

/**
 * Apex installs Mystic Maemi facedown ([apex]); the Runner plays On the Lam
 * ([play]).
 */
const onTheLam: Driver = (r) => {
  let s = newGame({
    grip: ["mystic-maemi", "on-the-lam"],
    runnerIdentity: APEX,
  });
  name(r, s, "mystic-maemi-1", "on-the-lam-1");
  s = r.snap("apex", apexInstall(toApex(s), "mystic-maemi-1"));
  const [legal, played] = tryPlay(s, "on-the-lam-1");
  r.fact("legal(play)", legal, "play");
  const w = watch();
  s = legal ? walk(played, w, { answers: ["mystic-maemi-1"] }) : s;
  r.snap("play", s);
  reportWalk(r, w, "play");
};

/**
 * Turn 1: the Corp installs Ice Wall protecting HQ and `rdIce` protecting
 * R&D. The Runner runs each server whose ice is named in `rezzed`, and the
 * Corp rezzes that ice on approach; the runs end on it. At the Runner's
 * second turn, `hosted` is put on Ice Wall installed and facedown (set
 * directly: no legal route hosts a facedown card on ice here).
 */
function iceBoard(
  r: Report,
  grip: string[],
  rdIce: string,
  rezzed: string[],
  hosted: string,
): GameState {
  let s = newGame({ hq: ["ice-wall", rdIce], grip });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, `${rdIce}-1`, { ice: "rd" });
  s = toRunnerAction(endTurn(s));
  for (const id of rezzed) {
    const server = id === "ice-wall-1" ? "hq" : "rd";
    s = walk(startRun(s, server, "encounter_ice", 0, { rez: [id] }), watch());
    if (!s.cards[id]?.rezzed) throw new Error(`${id} was not rezzed`);
  }
  s = toRunnerAction(endTurn(toCorp(s)));
  hostCard(s, hosted, "ice-wall-1", {
    id: `${hosted}-1`,
    installed: true,
    faceup: false,
  });
  name(r, s, "ice-wall-1", `${hosted}-1`, `${rdIce}-1`);
  return s;
}

/**
 * Ice Wall and Enigma rezzed, `hosted` facedown on Ice Wall. The Runner
 * installs `mover` in the rig, starts its host ability ([options]) and
 * chooses Ice Wall ([move]).
 */
function caissa(mover: string, hosted: string): Driver {
  return (r) => {
    let s = iceBoard(r, [mover], "enigma", ["ice-wall-1", "enigma-1"], hosted);
    const id = `${mover}-1`;
    name(r, s, id);
    s = toRunnerAction(runnerInstall(s, id));
    const ability = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === id,
    );
    if (!ability) throw new Error(`${id}'s host ability is not listed`);
    s = act(s, ability);
    const isIce = (x: GameState, cardId: string) =>
      /^server:.+:ice$/.test(x.cards[cardId]?.zone ?? "");
    const offered = s.pendingChoice
      ? (
          engineIdView(s, s.pendingChoice.chooser).pendingChoice?.options ?? []
        ).map((o) => o.id)
      : [];
    const ice = Object.keys(s.cards).filter(
      (cardId) => isIce(s, cardId) && offered.some((o) => mentions(o, cardId)),
    );
    r.snap("options", s);
    r.fact("optionCount(options)", ice.length, "options");
    const pickIceWall = offered.find((o) => mentions(o, "ice-wall-1"));
    const choose: Action | undefined = pickIceWall
      ? { type: "choose_option", optionId: pickIceWall }
      : undefined;
    const legal = !!choose && accepts(s, choose);
    r.fact("legal(move)", legal, "move");
    if (legal) s = walk(must(s, choose), watch(), { answers: ["ice-wall-1"] });
    r.snap("move", s);
  };
}

/**
 * Ice Wall rezzed protecting HQ with Rook facedown on it; Magnet unrezzed
 * protecting R&D; the Corp has 5 credits (set directly). The Runner runs
 * R&D and the Corp rezzes Magnet on approach, walked to the end of the
 * run ([rez]).
 */
const magnet: Driver = (r) => {
  let s = iceBoard(r, [], "magnet", ["ice-wall-1"], "rook");
  // Set directly: the Corp's 5 credits the position gives.
  s.corp.credits = 5;
  s = startRun(s, "rd", "approach_ice", 0);
  const rezIt = (x: GameState) =>
    legalActions(x).find(
      (a) => a.type === "rez_ice" && a.cardId === "magnet-1",
    );
  for (let i = 0; i < 4 && !rezIt(s); i++) {
    s = must(s, { type: "pass_window" });
  }
  const rezAction = rezIt(s);
  if (!rezAction) throw new Error(`Magnet not rezzable at ${s.timingKey}`);
  const w = watch();
  s = walk(must(s, rezAction), w, { answers: ["rook-1"] });
  r.snap("rez", s);
  reportWalk(r, w, "rez");
};

// ---------------------------------------------------------------------------
// Operations that take a card by what it is not (cases 48-50).

/**
 * From the Corp's action with 10 credits (set directly): play `op`
 * ([play]), walked to its first choice that offers an installed Runner
 * card, read there; then the Corp chooses `answers` ([choose]), walked to
 * its next action.
 */
function nonTypePlay(
  r: Report,
  s: GameState,
  op: string,
  answers: string[],
): void {
  // Set directly: the Corp's 10 credits the position gives.
  s.corp.credits = 10;
  const [legal, played] = tryPlay(s, op);
  r.fact("legal(play)", legal, "play");
  const w = watch();
  let read = false;
  if (legal) {
    s = walk(played, w, {
      answers,
      pause: (x, targets) => {
        read = true;
        r.snap("play", x);
        r.fact("chooser(play)", x.pendingChoice?.chooser ?? "none", "play");
        r.fact("optionCount(play)", targets.length, "play");
      },
    });
  }
  if (!read) {
    r.snap("play", s);
    r.fact("chooser(play)", w.chooser ?? "none", "play");
    r.fact("optionCount(play)", 0, "play");
  }
  r.fact(
    "legal(choose)",
    read && answers.every((a) => w.chosen.has(a)),
    "choose",
  );
  r.snap("choose", s);
  r.fact("runner.facedownInstalled", facedownInstalled(s), "choose");
}

/**
 * Turn 1: the Corp installs PAD Campaign in a new remote; Apex installs
 * Corroder facedown. Turn 2: Apex installs Datasucker facedown ([apex]);
 * the Runner trashes PAD Campaign on access and takes credits ([trash]).
 * Turn 3: the Corp plays Hellion Beta Test ([play], [choose]).
 */
const hellion: Driver = (r) => {
  let s = newGame({
    hq: ["hellion-beta-test", "pad-campaign"],
    grip: ["corroder", "datasucker"],
    runnerIdentity: APEX,
  });
  name(r, s, "corroder-1", "datasucker-1");
  s = corpInstall(s, "pad-campaign-1", "new");
  s = apexInstall(toApex(s), "corroder-1");
  s = toCorp(s);
  s = r.snap("apex", apexInstall(toApex(s), "datasucker-1"));
  s = r.snap("trash", toCorp(trashPadOnAccess(s)));
  nonTypePlay(r, s, "hellion-beta-test-1", ["corroder-1", "datasucker-1"]);
};

/**
 * The Runner (empty grip, set directly) installs Hunting Grounds and uses
 * it ([facedown]); the clicks take credits ([end]). The Corp plays Hatchet
 * Job ([play]) and chooses Crypt ([choose]).
 */
const hatchetJob: Driver = (r) => {
  let s = newGame({
    hq: ["hatchet-job"],
    grip: ["hunting-grounds"],
    stack: ["crypt", "corroder", "datasucker", ...SURE_GAMBLES],
  });
  name(r, s, "crypt-1");
  s = hgInstalled(s);
  // Set directly: the grip is empty.
  setZone(s, "runner:grip", []);
  s = r.snap("facedown", huntingGrounds(s));
  s = r.snap("end", toCorp(s));
  nonTypePlay(r, s, "hatchet-job-1", ["crypt-1"]);
};

/**
 * Apex installs Endless Hunger facedown ([apex]); the clicks take credits
 * ([end]). The Corp plays Enforcing Loyalty ([play]) and chooses it
 * ([choose]).
 */
const enforcingLoyalty: Driver = (r) => {
  let s = newGame({
    hq: ["enforcing-loyalty"],
    grip: ["endless-hunger"],
    runnerIdentity: APEX,
  });
  name(r, s, "endless-hunger-1");
  s = r.snap("apex", apexInstall(toApex(s), "endless-hunger-1"));
  s = r.snap("end", toCorp(s));
  nonTypePlay(r, s, "enforcing-loyalty-1", ["endless-hunger-1"]);
};

export const drivers: Record<string, Driver> = {
  "8.1.4a-retribution-facedown-corroder": operation({
    op: "retribution",
    hidden: "corroder",
    tags: 1,
  }),
  "8.5.11a-best-defense-facedown-corroder": operation({
    op: "best-defense",
    hidden: "corroder",
    tags: 2,
  }),
  "8.1.4a-power-grid-overload-facedown-akamatsu": operation({
    op: "power-grid-overload",
    hidden: "akamatsu-mem-chip",
    runnerTurn: runOn("archives"),
    corpBoost: 3,
  }),
  "8.1.4a-trojan-horse-facedown-corroder": operation({
    op: "trojan-horse",
    hidden: "corroder",
    rd: ["hedge-fund", "hedge-fund"],
    runnerTurn: runOn("rd"),
  }),
  "8.1.4a-power-shutdown-facedown-akamatsu": operation({
    op: "power-shutdown",
    hidden: "akamatsu-mem-chip",
    rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
    runnerTurn: runOn("archives"),
    answers: ["2"],
  }),
  "8.1.4a-scapenet-facedown-akamatsu": operation({
    op: "scapenet",
    hidden: "akamatsu-mem-chip",
    runnerTurn: runOn("archives"),
  }),
  "8.1.4a-foxfire-facedown-crypt": operation({
    op: "foxfire",
    hidden: "crypt",
  }),
  "8.1.4a-the-all-seeing-i-facedown-crypt": operation({
    op: "the-all-seeing-i",
    hidden: "crypt",
    tags: 1,
    answers: ["decline"],
  }),
  "8.1.4a-game-over-facedown-akamatsu": operation({
    op: "game-over",
    hidden: "akamatsu-mem-chip",
    hq: ["hostile-takeover"],
    corpTurn: (s) => corpInstall(s, "hostile-takeover-1", "new"),
    runnerCredits: 2,
    runnerTurn: (s, w) =>
      walk(
        act(s, {
          type: "basic_run",
          serverId: serverOf(s, "hostile-takeover-1"),
        }),
        w,
      ),
    answers: ["hardware", "trash:"],
  }),
  "8.1.4a-hammer-hardware-sub-facedown-akamatsu": iceEncounter(
    "hammer",
    "akamatsu-mem-chip",
  ),
  "8.1.4a-hammer-program-sub-facedown-datasucker": iceEncounter(
    "hammer",
    "datasucker",
  ),
  "8.1.4a-holmegaard-facedown-corroder": iceEncounter("holmegaard", "corroder"),
  "8.1.4a-macrophage-facedown-datasucker": iceEncounter(
    "macrophage",
    "datasucker",
  ),
  // Sadaka: the first subroutine's draw is declined, the second's trash
  // from HQ accepted, and a Hedge Fund chosen.
  "8.1.4a-sadaka-facedown-crypt": iceEncounter("sadaka", "crypt", [
    "decline",
    "accept",
    "hedge-fund",
  ]),
  "8.1.4a-enforcer-console-sub-facedown-desperado": enforcer(
    "desperado",
    "console",
  ),
  "8.1.4a-enforcer-virtual-sub-facedown-crypt": enforcer("crypt", "virtual"),
  "8.1.4a-paper-trail-facedown-kati-jones": scoreAgenda(
    "paper-trail",
    ["kati-jones", "corroder", "akamatsu-mem-chip"],
    [],
    2,
    ["kati-jones"],
  ),
  "8.1.4a-character-assassination-facedown-crypt": scoreAgenda(
    "character-assassination",
    "apex",
    [],
    2,
    ["crypt"],
  ),
  "8.5.11a-kimberlite-field-facedown-corroder": (r) => {
    let s = newGame({
      hq: ["kimberlite-field", "pad-campaign"],
      grip: ["corroder"],
      runnerIdentity: APEX,
    });
    const kf = "kimberlite-field-1";
    name(r, s, "pad-campaign-1", "corroder-1");
    s = corpInstall(s, kf, "new");
    s = advance(advance(s, kf), kf);
    s = r.snap("apex", apexInstall(toApex(s), "corroder-1"));
    s = r.snap("end", toCorp(s));
    // Set directly: the Corp's 10 credits the position gives.
    s.corp.credits = 10;
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = advance(advance(s, kf), kf);
    const w = watch();
    s = walk(score(s, kf), w, { answers: ["pad-campaign", "accept"] });
    r.snap("score", s);
    reportWalk(r, w, "score");
  },
  "8.1.4a-contract-killer-facedown-kati-jones": hgCorp({
    top: ["kati-jones", "corroder", "akamatsu-mem-chip"],
    hq: ["contract-killer"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    corpTurn1: (s) => {
      s = corpInstall(s, "contract-killer-1", "new");
      s = advance(advance(s, "contract-killer-1"), "contract-killer-1");
      return rez(s, "contract-killer-1");
    },
    label: "use",
    step: useAbility("contract-killer-1", "contract-killer-fire"),
    answers: ["connection"],
    observe: ["kati-jones-1", "contract-killer-1"],
  }),
  "8.1.4a-aggressive-secretary-facedown-corroder": (r) => {
    let s = newGame({
      hq: ["aggressive-secretary"],
      grip: ["corroder"],
      runnerIdentity: APEX,
    });
    const as = "aggressive-secretary-1";
    name(r, s, "corroder-1");
    s = advance(corpInstall(s, as, "new"), as);
    s = r.snap("apex", apexInstall(toApex(s), "corroder-1"));
    s = startRun(s, serverOf(s, as), "initiation", null);
    const w = watch();
    s = walk(s, w, { answers: ["accept", "pay"] });
    r.snap("access", s);
    reportWalk(r, w, "access");
  },
  "8.1.4a-wake-up-call-facedown-akamatsu": operation({
    op: "wake-up-call",
    hidden: "akamatsu-mem-chip",
    hq: ["pad-campaign"],
    corpTurn: (s) => corpInstall(s, "pad-campaign-1", "new"),
    runnerTurn: (s) => trashPadOnAccess(s),
    extra: [],
  }),
  "1.16.10b-isolation-facedown-kati-jones": costEvent("isolation", [
    "kati-jones",
    "corroder",
    "akamatsu-mem-chip",
  ]),
  "1.16.10b-sell-out-facedown-kati-jones": costEvent("sell-out", [
    "kati-jones",
    "corroder",
    "akamatsu-mem-chip",
  ]),
  "1.16.10b-scavenge-facedown-corroder": costEvent(
    "scavenge",
    ["corroder", "kati-jones", "akamatsu-mem-chip"],
    ["datasucker"],
  ),
  "1.16.10b-spec-work-facedown-corroder": costEvent("spec-work", [
    "corroder",
    "kati-jones",
    "akamatsu-mem-chip",
  ]),
  "1.16.10b-the-price-of-freedom-facedown-kati-jones": costEvent(
    "the-price-of-freedom",
    ["kati-jones", "corroder", "akamatsu-mem-chip"],
  ),
  "7.1.6a-sds-drone-deployment-steal-facedown-corroder": sdsSteal,
  "8.1.4a-sds-drone-deployment-score-facedown-corroder": sdsScore,
  "9.12.3c-bloodletter-facedown-corroder": bloodletter,
  "8.1.4a-uninstall-facedown-corroder": uninstall([
    "corroder",
    "kati-jones",
    "crypt",
  ]),
  "8.1.4a-uninstall-facedown-akamatsu": uninstall([
    "akamatsu-mem-chip",
    "kati-jones",
    "crypt",
  ]),
  "8.1.4a-urban-art-vernissage-facedown-slap-vandal": urbanArt,
  "8.1.4a-freelancer-facedown-kati-jones": hgCorp({
    top: ["kati-jones", "corroder", "akamatsu-mem-chip"],
    hq: ["freelancer"],
    tags: 1,
    label: "play",
    step: (s) => tryPlay(s, "freelancer-1"),
    observe: ["kati-jones-1"],
  }),
  "8.1.4a-elizabeth-mills-facedown-location": hgCorp({
    top: ["hunting-grounds", "corroder", "akamatsu-mem-chip"],
    hq: ["elizabeth-mills"],
    corpTurn1: (s) =>
      rez(corpInstall(s, "elizabeth-mills-1", "new"), "elizabeth-mills-1"),
    label: "use",
    step: useAbility("elizabeth-mills-1", "elizabeth-mills-trash-location"),
    observe: ["elizabeth-mills-1"],
  }),
  "8.1.4a-under-the-bus-facedown-kati-jones": hgCorp({
    top: ["kati-jones", "corroder", "akamatsu-mem-chip"],
    hq: ["under-the-bus"],
    rd: ["hedge-fund", "hedge-fund"],
    runnerTurn: (s) =>
      walk(act(s, { type: "basic_run", serverId: "rd" }), watch()),
    label: "play",
    step: (s) => tryPlay(s, "under-the-bus-1"),
    observe: ["kati-jones-1"],
  }),
  "8.1.4a-gebrselassie-facedown-corroder": gebrselassie,
  "8.1.4a-gamedragon-pro-facedown-corroder": gamedragon,
  "1.13.6c-adjusted-matrix-facedown-corroder": mod("adjusted-matrix"),
  "1.13.6c-dedicated-processor-facedown-corroder": mod("dedicated-processor"),
  "1.13.6c-the-personal-touch-facedown-corroder": mod("the-personal-touch"),
  "8.1.4a-mca-informant-facedown-kati-jones": mcaInformant,
  "8.1.4a-on-the-lam-facedown-mystic-maemi": onTheLam,
  "8.1.4a-knight-host-ice-with-facedown-rook": caissa("knight", "rook"),
  "8.1.4a-rook-host-ice-with-facedown-knight": caissa("rook", "knight"),
  "8.1.4a-bishop-host-ice-with-facedown-rook": caissa("bishop", "rook"),
  "8.1.4a-magnet-facedown-rook-on-ice": magnet,
  "8.1.4a-hellion-beta-test-facedown-programs": hellion,
  "2.16.3-hatchet-job-facedown-crypt": hatchetJob,
  "8.1.4a-enforcing-loyalty-facedown-apex-card": enforcingLoyalty,
};
