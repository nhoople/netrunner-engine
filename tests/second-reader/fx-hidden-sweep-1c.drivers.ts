/**
 * Second reader, FX-hidden-sweep-1c: one driver per case in
 * `fx-hidden-sweep-1c.json`. A facedown installed Runner card (installed by
 * Hunting Grounds) meets abilities that pick an installed card by type or
 * subtype: Corp operations, ice and assets that move or trash one, Runner
 * breaker and virus picks, and Runner costs and play conditions; each with
 * faceup controls. A driver builds the position by legal moves
 * (tests/helpers/game.ts), plays the listed steps and reports what the
 * engine did. It does not say what should happen.
 *
 * Hunting Grounds ("[trash]: Install the top 3 cards of your stack
 * facedown") is the route to a facedown card: the card under question is
 * dealt on top of the stack with two Sure Gambles under it.
 *
 * The batch's own keys (each explained in its `why`):
 * - `legal(<step>)`: whether the engine accepts the move the step tries:
 *   the action (`applyAction` on a copy), or at an open choice the option
 *   naming the card the step tries to choose (absent, or refused on a
 *   copy, is false). Where the engine accepts the real move of the step,
 *   the driver takes it; a "-facedown" step is only tried on a copy, and
 *   the real pick is then taken from the options left. For an event whose
 *   additional cost names the facedown card, the play is legal when the
 *   engine accepts the play and, at the cost choice it opens, the option
 *   naming the facedown card.
 * - `optionCount(<step>)`: how many installed Runner cards the choosing
 *   player's own seat view (`engineIdView`) offers as targets at the
 *   choice the step answers (for Sherlock 1.0's second subroutine, every
 *   choice it opens). A pass, cancel or "no target" entry is not a card and
 *   is not counted. When no choice opens, it is 0.
 * - `chooser(<step>)`: who is asked at that choice ("none" when none
 *   opens).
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
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { must } from "../rulings/rulings-helpers.js";
import { accepts } from "./harness.js";
import type { Report } from "./harness.js";
import { debug } from "./driving.js";
import type { Driver } from "./driving.js";

const HG = "hunting-grounds-1";

/** Name the cards the case observes by their titles. */
function name(r: Report, s: GameState, ...ids: string[]): void {
  for (const id of ids) {
    const title = s.cards[id]?.title;
    if (!title) throw new Error(`no card ${id}`);
    if (r.ids.has(title) && r.ids.get(title) !== id) r.duplicates.add(title);
    else r.ids.set(title, id);
  }
}

/** Installed Runner cards that are facedown. */
function facedownInstalled(s: GameState): number {
  return Object.values(s.cards).filter(
    (c) => c.zone === "runner:installed" && c.faceup === false,
  ).length;
}

/** Report `runner.facedownInstalled` at `label`. */
function reportFacedown(r: Report, s: GameState, label: string): void {
  r.fact("runner.facedownInstalled", facedownInstalled(s), label);
}

/** Whether option id `option` names card `id`. */
function mentions(option: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w-])${escaped}($|[^\\w-])`).test(option);
}

/** The open choice's option ids, as the chooser's own seat view lists them. */
function optionIds(s: GameState): string[] {
  const choice = s.pendingChoice;
  if (!choice) return [];
  return (engineIdView(s, choice.chooser).pendingChoice?.options ?? []).map(
    (o) => o.id,
  );
}

/** A choice that only orders simultaneous triggers. */
const triggerOrder = (ids: readonly string[]): boolean =>
  ids.length > 0 && ids.every((id) => id.startsWith("trigger:"));

/** Cards in `zone` that the open choice's options name. */
function offeredIn(s: GameState, zone: string): string[] {
  const ids = optionIds(s);
  if (!s.pendingChoice || triggerOrder(ids)) return [];
  return Object.keys(s.cards).filter(
    (id) => s.cards[id]?.zone === zone && ids.some((x) => mentions(x, id)),
  );
}

/** Installed Runner cards the open choice offers. */
const installedOffered = (s: GameState): string[] =>
  offeredIn(s, "runner:installed");

/**
 * Choose the option naming `id` when the engine offers and accepts it:
 * whether it did, and the state after (unchanged when it did not).
 */
function tryChoose(s: GameState, id: string): [boolean, GameState] {
  const option = optionIds(s).find((x) => mentions(x, id));
  if (!option) return [false, s];
  const action: Action = { type: "choose_option", optionId: option };
  if (!accepts(s, action)) return [false, s];
  return [true, must(s, action)];
}

/** Whether the engine accepts `action` now, and the state after it when it does. */
function tryAct(s: GameState, action: Action): [boolean, GameState] {
  if (!accepts(s, action)) return [false, s];
  return [true, must(s, action)];
}

/** The listed paid ability of `cardId` (the first, or the one named), or undefined. */
function paidAbility(
  s: GameState,
  cardId: string,
  abilityId?: string,
): Action | undefined {
  return legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      (abilityId === undefined || a.abilityId === abilityId),
  );
}

/** At an action, no run in progress and no choice open. */
const atAction = (s: GameState): boolean =>
  !s.run && !s.pendingChoice && s.timingKey.endsWith(".takeAction");

/** At the Runner's action, no run in progress and no choice open. */
const atRunnerAction = (s: GameState): boolean =>
  atAction(s) && s.timingKey === "runner.takeAction";

/** At the Corp's action, no run in progress and no choice open. */
const atCorpAction = (s: GameState): boolean =>
  atAction(s) && s.timingKey === "corp.takeAction";

/** A choice is open that offers an installed Runner card. */
const atPick = (s: GameState): boolean => installedOffered(s).length > 0;

/** No choice is open. */
const noChoice = (s: GameState): boolean => !s.pendingChoice;

const PASSIVE: readonly Action["type"][] = [
  "basic_gain_credit",
  "discard_to_hand_size",
  "access_card",
  "steal_agenda",
  "finish_access",
  "finish_breach",
  "continue_run",
  "pass_window",
];

interface GoOptions {
  /** Option id parts to take, first match in this order; else the first option. */
  answers?: readonly string[];
  /** Credits the Corp spends on each trace; the Runner spends nothing. */
  corpBoost?: number;
  /** Where the walk ends; by default the next action, out of any run and choice. */
  stop?: (s: GameState) => boolean;
  /** Installed Runner cards offered at any choice on the way are added here. */
  seen?: Set<string>;
}

/**
 * Walk the game from `s` to `stop`, answering each choice as `o.answers`
 * says, spending each click left on a credit, and taking the passive step
 * (access, continue, pass) otherwise. A choice of trigger order takes the
 * first; an identity's own offer is declined. Traces: the Corp spends
 * `o.corpBoost` (else nothing) and the Runner nothing.
 */
function go(s: GameState, o: GoOptions = {}): GameState {
  const stop = o.stop ?? atAction;
  const answers = o.answers ?? [];
  const boosted = new Set<string>();
  for (let i = 0; i < 400; i++) {
    s = answerBreachOnly(s);
    if (s.done || stop(s)) return s;
    const choice = s.pendingChoice;
    if (choice) {
      const ids = optionIds(s);
      if (ids.length === 0) {
        throw new Error(`a choice with no option at ${s.timingKey}`);
      }
      if (triggerOrder(ids)) {
        s = must(s, { type: "choose_option", optionId: ids[0]! });
        continue;
      }
      const identity =
        choice.sourceId === s.corp.identityId ||
        choice.sourceId === s.runner.identityId;
      if (identity && ids.includes("decline")) {
        s = must(s, { type: "choose_option", optionId: "decline" });
        continue;
      }
      for (const t of installedOffered(s)) o.seen?.add(t);
      const answer = answers
        .map((a) => ids.find((x) => x.includes(a)))
        .find(Boolean);
      const id = answer ?? ids[0]!;
      debug(
        `${choice.chooser} at ${s.timingKey}: [${ids.join(", ")}] -> ${id}`,
      );
      s = must(s, { type: "choose_option", optionId: id });
      continue;
    }
    const legal = legalActions(s);
    if (s.trace) {
      const key = JSON.stringify(s.trace).slice(0, 200);
      const boost: Action = { type: "boost_trace", credits: o.corpBoost ?? 0 };
      if (
        o.corpBoost &&
        s.activeSide === "corp" &&
        !boosted.has(key) &&
        accepts(s, boost)
      ) {
        boosted.add(key);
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

/** Answer each open choice (first option, or `answers`) until none is open. */
const settle = (s: GameState, answers: readonly string[] = []): GameState =>
  go(s, { stop: noChoice, answers });

/**
 * Answer the choices open now (trigger order, a "may") until one offers an
 * installed card or none is open: an ability that resolves without asking
 * leaves the state just after it, the run (if any) not walked on.
 */
const toPick = (s: GameState, answers: readonly string[] = []): GameState =>
  go(s, { stop: (x) => atPick(x) || noChoice(x), answers });

interface PickOptions {
  /** The card the real pick chooses. */
  choose: string;
  /** The real pick's step label. */
  label?: string;
  /** The facedown card the "-facedown" step tries to choose, and that step's label. */
  facedown?: { id: string; label: string };
  /** Report `legal(<label>)` for the real pick (the faceup controls). */
  legalPick?: boolean;
}

/**
 * At the choice that offers installed cards (or wherever the walk stopped,
 * when none opened): report who chooses and how many installed cards are
 * offered, try the facedown card on a copy, then take the real pick when
 * the engine offers it. Returns the state after the pick (unchanged when it
 * could not be made).
 */
function pick(r: Report, s: GameState, o: PickOptions): GameState {
  const label = o.label ?? "pick";
  const offered = installedOffered(s);
  r.fact(
    `chooser(${label})`,
    offered.length > 0 ? s.pendingChoice!.chooser : "none",
    label,
  );
  r.fact(`optionCount(${label})`, offered.length, label);
  if (o.facedown) {
    const [legal] = offered.length > 0 ? tryChoose(s, o.facedown.id) : [false];
    r.fact(`legal(${o.facedown.label})`, legal, o.facedown.label);
    r.snap(o.facedown.label, s);
  }
  const [legal, after] =
    offered.length > 0 ? tryChoose(s, o.choose) : [false, s];
  if (o.legalPick) r.fact(`legal(${label})`, legal, label);
  debug(
    `pick ${o.choose} at ${s.timingKey}: options [${optionIds(s).join(", ")}], offered [${offered.join(", ")}], taken ${legal}`,
  );
  return after;
}

// ---------------------------------------------------------------------------
// The position.

interface Deal {
  /** On top of the stack, installed facedown by Hunting Grounds (none: no Hunting Grounds). */
  hidden?: string;
  /** Installed faceup from the grip (after Hunting Grounds), in this order. */
  faceup?: readonly string[];
  /** Kept in the grip. */
  grip?: readonly string[];
  /** Into the stack, under the facedown-to-be cards. */
  stack?: readonly string[];
  hq?: readonly string[];
  rd?: readonly string[];
  /** The Corp's first turn, from its first action (its clicks left take credits). */
  corp?: (s: GameState) => GameState;
  /** Answers to choices an install opens (Net-Ready Eyes' damage, Paige Piper's search). */
  installAnswers?: readonly string[];
}

interface Rigged {
  s: GameState;
  /** The card Hunting Grounds installed facedown from the top of the stack. */
  hidden: string;
  /** The cards installed faceup, in the order dealt. */
  faceup: string[];
  /** The cards kept in the grip, in the order dealt. */
  grip: string[];
}

/**
 * Turn 1: the Corp takes `corp` (else credits). The Runner's turn 1: with
 * `hidden`, install Hunting Grounds and trash it, installing the top 3
 * cards of the stack facedown (`hidden` and two Sure Gambles); then install
 * the `faceup` cards. Returns in the window after the last action.
 */
function rig(d: Deal): Rigged {
  const faceupDefs = d.faceup ?? [];
  const gripDefs = d.grip ?? [];
  const hg = d.hidden ? ["hunting-grounds"] : [];
  let s = newGame({
    hq: d.hq,
    rd: d.rd,
    grip: [...hg, ...faceupDefs, ...gripDefs],
    stack: [
      ...(d.hidden ? [d.hidden, "sure-gamble", "sure-gamble"] : []),
      ...(d.stack ?? []),
    ],
  });
  const hidden = d.hidden ? s.runner.deck[0]! : "";
  const count = hg.length + faceupDefs.length + gripDefs.length;
  const dealt = count > 0 ? s.runner.hand.slice(-count) : [];
  // Set directly: only the dealt cards in the grip (the default card the
  // game builder deals into the grip leaves the game).
  setZone(s, "runner:grip", dealt);
  const faceup = dealt.slice(hg.length, hg.length + faceupDefs.length);
  const grip = dealt.slice(hg.length + faceupDefs.length);
  if (d.corp) s = d.corp(s);
  s = toRunnerAction(endTurn(s));
  // Set directly: credits enough for every install here; how the Runner
  // came by them is not what the case is about. Each case sets the
  // position's own number later, saying so.
  s.runner.credits = 30;
  if (d.hidden) {
    s = runnerInstall(s, HG);
    s = act(s, {
      type: "use_paid_ability",
      cardId: HG,
      abilityId: "hunting-grounds-install",
    });
    if (
      s.cards[hidden]?.zone !== "runner:installed" ||
      s.cards[hidden]?.faceup
    ) {
      throw new Error(`${hidden} was not installed facedown`);
    }
  }
  for (const id of faceup) {
    s = settle(runnerInstall(s, id), d.installAnswers);
    if (s.cards[id]?.zone !== "runner:installed" || !s.cards[id]?.faceup) {
      throw new Error(`${id} was not installed faceup`);
    }
  }
  return { s, hidden, faceup, grip };
}

/** On to the other player's next action, each click left taking a credit. */
function nextTurn(s: GameState, answers: readonly string[] = []): GameState {
  const side = s.activeSide;
  return go(s, {
    stop: (x) => atAction(x) && x.activeSide !== side,
    answers,
  });
}

// ---------------------------------------------------------------------------
// Corp choices (cases 1-10).

/**
 * Working Prototype. Corp turn 1: install and rez Working Prototype and two
 * Shattered Remains (a power counter on Working Prototype for each rez). The
 * Runner's turn 1: `deal`. Corp turn 2: install and rez two more Shattered
 * Remains (5 counters) and use the 5-counter ability ([use]), walked to the
 * choice ([pick]).
 */
function workingPrototype(
  deal: Deal,
  choose: string,
  observe: string[],
  control: boolean,
): Driver {
  return (r) => {
    const wp = "working-prototype-1";
    const sr = (n: number) => `shattered-remains-${n}`;
    const rigged = rig({
      ...deal,
      hq: ["working-prototype", ...Array<string>(4).fill("shattered-remains")],
      corp: (s) => {
        s = rez(corpInstall(s, wp, "new"), wp);
        for (const n of [1, 2]) s = rez(corpInstall(s, sr(n), "new"), sr(n));
        return s;
      },
    });
    let s = rigged.s;
    // Set directly: the Runner's 10 credits the position gives.
    s.runner.credits = 10;
    name(r, s, wp, ...observe.map((t) => idOf(rigged, t)));
    s = toCorpAction(endTurn(s));
    for (const n of [3, 4]) s = rez(corpInstall(s, sr(n), "new"), sr(n));
    // Out of the window after the last rez, to the Corp's action.
    s = go(s, { stop: atCorpAction });
    const ability = paidAbility(s, wp, "wp-gain-6");
    debug(`Working Prototype counters ${s.cards[wp]?.powerCounters}`);
    s = ability ? must(s, ability) : s;
    r.snap("use", s);
    s = go(s, { stop: (x) => atPick(x) || atAction(x) });
    s = pick(r, s, {
      choose: idOf(rigged, choose),
      facedown: control
        ? undefined
        : { id: rigged.hidden, label: "pick-facedown" },
      legalPick: control,
    });
    r.snap("pick", s);
    reportFacedown(r, s, "pick");
  };
}

/** The id of the dealt card whose definition is `defId` (the facedown one first). */
function idOf(rigged: Rigged, defId: string): string {
  const all = [rigged.hidden, ...rigged.faceup, ...rigged.grip];
  const id = all.find((x) => x && rigged.s.cards[x]?.defId === defId);
  if (!id) throw new Error(`no dealt ${defId}`);
  return id;
}

/**
 * Hellion Alpha Test. The Runner's turn 1 installs Kati Jones. Corp turn 2
 * (10 credits, set directly; the Runner's 3, set directly) plays it
 * ([play]); the Corp spends 2 on the trace, the Runner nothing ([pick]).
 */
const hellion: Driver = (r) => {
  const rigged = rig({
    hidden: "daily-casts",
    faceup: ["kati-jones"],
    hq: ["hellion-alpha-test"],
  });
  let s = rigged.s;
  const kati = rigged.faceup[0]!;
  name(r, s, kati, rigged.hidden);
  s = toCorpAction(endTurn(s));
  // Set directly: the Corp's 10 credits and the Runner's 3 the position gives.
  s.corp.credits = 10;
  s.runner.credits = 3;
  const [legal, played] = tryAct(s, {
    type: "play_operation",
    cardId: "hellion-alpha-test-1",
  });
  r.fact("legal(play)", legal, "play");
  s = r.snap("play", played);
  s = go(s, { stop: (x) => atPick(x) || atAction(x), corpBoost: 2 });
  s = pick(r, s, {
    choose: kati,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  reportFacedown(r, s, "pick");
};

/**
 * Owl or Sherlock 1.0. Corp turn 1 installs the ice protecting HQ. The
 * Runner's turn 1: `deal`, then a run on HQ, the Corp rezzing the ice, and
 * nothing broken, walked to the first choice that offers an installed card
 * ([pick]).
 */
function iceRun(
  ice: string,
  deal: Deal,
  choose: string,
  control: boolean,
): Driver {
  return (r) => {
    const iceId = `${ice}-1`;
    const rigged = rig({
      ...deal,
      hq: [ice],
      corp: (s) => corpInstall(s, iceId, { ice: "hq" }),
    });
    let s = rigged.s;
    name(r, s, ...rigged.faceup, ...(rigged.hidden ? [rigged.hidden] : []));
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [iceId] });
    r.snap("run", s);
    s = go(s, { stop: (x) => atPick(x) || atAction(x) });
    s = pick(r, s, {
      choose: idOf(rigged, choose),
      facedown: control
        ? undefined
        : { id: rigged.hidden, label: "pick-facedown" },
      legalPick: control,
    });
    r.snap("pick", s);
    reportFacedown(r, s, "pick");
  };
}

/**
 * Sherlock 1.0: as `iceRun`, each trace with neither player spending
 * ([sub1], [pick]); then the second subroutine is walked to the end of the
 * run, the facedown Corroder taken when the engine offers it
 * ([sub2], [pick-facedown-2]).
 */
const sherlock: Driver = (r) => {
  const ice = "sherlock-1-0-1";
  const rigged = rig({
    hidden: "corroder",
    faceup: ["datasucker"],
    hq: ["sherlock-1-0"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  const datasucker = rigged.faceup[0]!;
  name(r, s, datasucker, rigged.hidden);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  r.snap("run", s);
  s = go(s, { stop: (x) => atPick(x) || atAction(x) });
  r.snap("sub1", s);
  s = pick(r, s, {
    choose: datasucker,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  // The second subroutine: every choice it opens, to the end of the run.
  const seen = new Set<string>();
  s = go(s, { stop: (x) => atPick(x) || atAction(x), seen });
  r.snap("sub2", s);
  const offered = installedOffered(s);
  for (const t of offered) seen.add(t);
  r.fact("optionCount(sub2)", seen.size, "sub2");
  let legal2 = false;
  if (offered.length > 0) {
    [legal2, s] = tryChoose(s, rigged.hidden);
    s = go(s, { seen, answers: [rigged.hidden] });
  }
  r.fact("legal(pick-facedown-2)", legal2, "pick-facedown-2");
  r.snap("pick-facedown-2", s);
  reportFacedown(r, s, "pick-facedown-2");
};

/**
 * Snatch and Grab. The Runner's turn 1 installs Kati Jones. Corp turn 2
 * (10 credits; the Runner 5, both set directly) plays it ([play]); the Corp
 * spends 6 on the trace, the Runner nothing ([pick]); the Runner does not
 * take the tag ([no-tag]).
 */
const snatchAndGrab: Driver = (r) => {
  const rigged = rig({
    hidden: "dean-lister",
    faceup: ["kati-jones"],
    hq: ["snatch-and-grab"],
  });
  let s = rigged.s;
  const kati = rigged.faceup[0]!;
  name(r, s, kati, rigged.hidden);
  s = toCorpAction(endTurn(s));
  // Set directly: the Corp has more credits than the Runner, as the
  // position gives (10 and 5); the Runner has no tags.
  s.corp.credits = 10;
  s.runner.credits = 5;
  s.runner.tags = 0;
  const [, played] = tryAct(s, {
    type: "play_operation",
    cardId: "snatch-and-grab-1",
  });
  s = r.snap("play", played);
  s = go(s, { stop: (x) => atPick(x) || atAction(x), corpBoost: 6 });
  s = pick(r, s, {
    choose: kati,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  s = go(s, { answers: ["snatch-allow"] });
  r.snap("no-tag", s);
  reportFacedown(r, s, "no-tag");
};

/** Whether the Runner may use Kati Jones's click ability at their next action. */
function katiUsable(s: GameState, kati: string): boolean {
  const ability = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === kati,
  );
  return ability !== undefined && accepts(s, ability);
}

/**
 * Malia Z0L0K4. Corp turn 1 installs it in a remote. The Runner's turn 1:
 * Hunting Grounds and Kati Jones; in the window after that action the Corp
 * rezzes Malia ([rez], [pick]); then the Runner's next action ([use-kati]).
 */
const malia: Driver = (r) => {
  const maliaId = "malia-z0l0k4-1";
  const rigged = rig({
    hidden: "daily-casts",
    faceup: ["kati-jones"],
    hq: ["malia-z0l0k4"],
    corp: (s) => corpInstall(s, maliaId, "new"),
  });
  let s = rigged.s;
  const kati = rigged.faceup[0]!;
  name(r, s, kati, rigged.hidden);
  s = rez(s, maliaId);
  r.snap("rez", s);
  s = go(s, { stop: (x) => atPick(x) || atAction(x) });
  s = pick(r, s, {
    choose: kati,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  s = go(s, { stop: atRunnerAction });
  r.fact("legal(use-kati)", katiUsable(s, kati), "use-kati");
  r.snap("use-kati", s);
  reportFacedown(r, s, "use-kati");
};

/**
 * Klevetnik. Corp turn 1 installs it protecting HQ. The Runner's turn 1:
 * Hunting Grounds and Kati Jones (5 credits, set directly), then a run on
 * HQ; as the Runner approaches, the Corp rezzes Klevetnik ([rez]) and has
 * the Runner gain 2 ([gain], read at the next choice), then the pick
 * ([pick]); the run is walked to its end and the Runner's next action
 * ([use-kati]).
 */
const klevetnik: Driver = (r) => {
  const ice = "klevetnik-1";
  const rigged = rig({
    hidden: "daily-casts",
    faceup: ["kati-jones"],
    hq: ["klevetnik"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  const kati = rigged.faceup[0]!;
  name(r, s, kati, rigged.hidden);
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  s = startRun(s, "hq", "approach_ice", 0);
  const rezIt = (x: GameState) =>
    legalActions(x).find((a) => a.type === "rez_ice" && a.cardId === ice);
  for (let i = 0; i < 6 && !rezIt(s) && s.run; i++) {
    s = must(s, { type: "pass_window" });
  }
  const rezAction = rezIt(s);
  if (!rezAction) throw new Error(`Klevetnik not rezzable at ${s.timingKey}`);
  s = r.snap("rez", must(s, rezAction));
  s = toPick(s, ["give-credits"]);
  r.snap("gain", s);
  s = pick(r, s, {
    choose: kati,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  s = go(s, { stop: atRunnerAction });
  r.fact("legal(use-kati)", katiUsable(s, kati), "use-kati");
  r.snap("use-kati", s);
  reportFacedown(r, s, "use-kati");
};

/**
 * Shattered Remains. Corp turn 1 installs it in a remote and advances it
 * once. The Runner's turn 1: Hunting Grounds (the second Akamatsu Mem Chip
 * facedown) and the first Akamatsu Mem Chip faceup, then a run on the
 * remote, the Corp paying for Shattered Remains ([access], [pick]).
 */
const shatteredRemains: Driver = (r) => {
  const sr = "shattered-remains-1";
  const rigged = rig({
    hidden: "akamatsu-mem-chip",
    faceup: ["akamatsu-mem-chip"],
    hq: ["shattered-remains"],
    corp: (s) => advance(corpInstall(s, sr, "new"), sr),
  });
  let s = rigged.s;
  s = startRun(s, serverOf(s, sr), "breach", null);
  r.snap("access", s);
  s = go(s, { stop: (x) => optionIds(x).includes("pay") || atAction(x) });
  s = toPick(s, ["pay"]);
  s = pick(r, s, {
    choose: rigged.faceup[0]!,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  reportFacedown(r, s, "pick");
};

// ---------------------------------------------------------------------------
// Runner breaker picks (cases 11-15, 19).

interface BreakerCase {
  /** The ability's card, installed faceup before the others. */
  source: string;
  /** Faceup icebreakers, installed after it. */
  breakers: readonly string[];
  /** The facedown card (none for a control). */
  hidden?: string;
  /** The breaker the real pick chooses. */
  choose: string;
  /** Titles' cards to name, by definition. */
  observe: readonly string[];
  /** From the position (the Runner's action, `source` installed) to the ability's choice. */
  fire: (s: GameState, r: Report, source: string) => GameState;
  grip?: readonly string[];
  /** The Runner's turn 1 makes a run on HQ before the ability, the Corp rezzing Ice Wall there. */
  iceWall?: "rezzed" | "installed";
  /** The source is installed after the breakers (and after any first run). */
  sourceLast?: boolean;
  answers?: readonly string[];
}

/**
 * The Runner's turn 1: Hunting Grounds (with `hidden`), `source`, the
 * breakers; then `fire` to the choice ([use]/[run]/[play]), and the pick
 * ([pick]). With `iceWall`, Corp turn 1 installs Ice Wall protecting HQ.
 */
function breaker(c: BreakerCase, control: boolean): Driver {
  return (r) => {
    const faceupDefs = c.sourceLast
      ? [...c.breakers, c.source]
      : [c.source, ...c.breakers];
    const rigged = rig({
      hidden: c.hidden,
      faceup: c.sourceLast ? c.breakers : faceupDefs,
      grip: [...(c.sourceLast ? [c.source] : []), ...(c.grip ?? [])],
      hq: c.iceWall ? ["ice-wall"] : [],
      corp: c.iceWall
        ? (s) => corpInstall(s, "ice-wall-1", { ice: "hq" })
        : undefined,
      installAnswers: c.answers,
    });
    let s = rigged.s;
    name(r, s, ...c.observe.map((d) => idOf(rigged, d)));
    const source = idOf(rigged, c.source);
    s = c.fire(s, r, source);
    s = pick(r, s, {
      choose: idOf(rigged, c.choose),
      facedown: control
        ? undefined
        : { id: rigged.hidden, label: "pick-facedown" },
      legalPick: control,
    });
    // Choices the pick leaves open (Injection Attack's server) are answered
    // without walking the run on.
    s = settle(s, ["hq"]);
    r.snap("pick", s);
    reportFacedown(r, s, "pick");
  };
}

/** Use `source`'s paid ability, walked to the choice ([use]). */
const usePaid =
  (abilityId?: string) =>
  (s: GameState, r: Report, source: string): GameState => {
    const ability = paidAbility(s, source, abilityId);
    debug(`${source} ability ${JSON.stringify(ability)}`);
    s = ability && accepts(s, ability) ? must(s, ability) : s;
    r.snap("use", s);
    return ability ? toPick(s) : s;
  };

/** Run HQ to the encounter with Ice Wall, the Corp rezzing it, then use `source`'s paid ability. */
const useInEncounter =
  (abilityId?: string) =>
  (s: GameState, r: Report, source: string): GameState => {
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    return usePaid(abilityId)(s, r, source);
  };

const theHelpfulAI = (hidden: string | undefined, choose: string) =>
  breaker(
    {
      source: "the-helpful-ai",
      breakers: hidden ? ["gordian-blade"] : ["gordian-blade", "corroder"],
      hidden,
      choose,
      observe: ["the-helpful-ai", "gordian-blade", "corroder"],
      fire: usePaid("the-helpful-ai-boost"),
    },
    !hidden,
  );

/**
 * Injection Attack. Corp turn 1 installs Ice Wall protecting HQ. The
 * Runner's turn 1: Hunting Grounds and Gordian Blade, a run on HQ in which
 * the Corp rezzes Ice Wall (its subroutine ends the run), then Injection
 * Attack ([play]) choosing Gordian Blade and HQ ([pick]).
 */
const injectionAttack = breaker(
  {
    source: "injection-attack",
    breakers: ["gordian-blade"],
    hidden: "corroder",
    choose: "gordian-blade",
    observe: ["gordian-blade", "corroder"],
    iceWall: "rezzed",
    sourceLast: true,
    fire: (s, r, source) => {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = go(s, { stop: atRunnerAction });
      debug(`Ice Wall rezzed ${s.cards["ice-wall-1"]?.rezzed}`);
      const [, played] = tryAct(s, { type: "play_event", cardId: source });
      r.snap("play", played);
      return toPick(played, ["hq"]);
    },
  },
  false,
);

/**
 * Dean Lister. Corp turn 1 installs Ice Wall protecting HQ. The Runner's
 * turn 1: Hunting Grounds, Dean Lister and Gordian Blade (two Sure Gambles
 * kept in the grip), then a run on HQ to the Ice Wall encounter, the Corp
 * rezzing it, and Dean Lister used there ([use], [pick]).
 */
const deanLister = breaker(
  {
    source: "dean-lister",
    breakers: ["gordian-blade"],
    hidden: "corroder",
    choose: "gordian-blade",
    observe: ["dean-lister", "gordian-blade", "corroder"],
    grip: ["sure-gamble", "sure-gamble"],
    iceWall: "rezzed",
    fire: useInEncounter("dean-lister-boost"),
  },
  false,
);

/**
 * Takobi. As Dean Lister, with Takobi's 2 power counters set directly
 * before its use.
 */
const takobi = breaker(
  {
    source: "takobi",
    breakers: ["gordian-blade"],
    hidden: "corroder",
    choose: "gordian-blade",
    observe: ["takobi", "gordian-blade", "corroder"],
    iceWall: "rezzed",
    fire: (s, r, source) => {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      // Set directly: Takobi's 2 power counters the position gives. Its own
      // "fully break" trigger never places them (a separate bug), so no
      // legal route reaches them.
      s.cards[source]!.powerCounters = 2;
      return usePaid()(s, r, source);
    },
  },
  false,
);

/**
 * Net-Ready Eyes. Corp turn 1 installs Ice Wall protecting HQ. The Runner's
 * turn 1: Hunting Grounds and Gordian Blade, a run on HQ in which the Corp
 * rezzes Ice Wall (its subroutine ends the run), then Net-Ready Eyes
 * (its damage taken from three Sure Gambles in the grip). Corp turn 2 takes
 * credits. The Runner's turn 2 initiates a run on HQ ([run], [pick]).
 */
const netReadyEyes = breaker(
  {
    source: "net-ready-eyes",
    breakers: ["gordian-blade"],
    hidden: "corroder",
    choose: "gordian-blade",
    observe: ["gordian-blade", "corroder"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    iceWall: "rezzed",
    sourceLast: true,
    fire: (s, r, source) => {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = go(s, { stop: atRunnerAction });
      s = settle(runnerInstall(s, source));
      s = nextTurn(nextTurn(s));
      s = must(s, { type: "basic_run", serverId: "hq" });
      r.snap("run", s);
      return toPick(s);
    },
  },
  false,
);

// ---------------------------------------------------------------------------
// Virus picks (cases 16-18, 20).

/**
 * Knobkierie. The Runner's turn 1: Hunting Grounds (Parasite facedown),
 * Knobkierie and Imp. Corp turn 2 takes credits; the Runner's turn 2
 * begins ([turn-begins]) and runs Archives, using Knobkierie ([run],
 * [pick]).
 */
const knobkierie: Driver = (r) => {
  const rigged = rig({
    hidden: "parasite",
    faceup: ["knobkierie", "imp"],
  });
  let s = rigged.s;
  const imp = rigged.faceup[1]!;
  name(r, s, imp, rigged.hidden);
  s = nextTurn(nextTurn(s));
  r.snap("turn-begins", s);
  s = must(s, { type: "basic_run", serverId: "archives" });
  s = go(s, {
    stop: (x) => atPick(x) || atAction(x),
    answers: ["accept"],
  });
  r.snap("run", s);
  s = pick(r, s, {
    choose: imp,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  reportFacedown(r, s, "pick");
};

/**
 * Friday Chip. Corp turn 1 installs PAD Campaign in a remote. The Runner's
 * turn 1: Hunting Grounds (with `hidden`), Friday Chip and the other virus
 * programs, then a run on PAD Campaign's server, trashing it (a virus
 * counter on Friday Chip). Corp turn 2 takes credits; the Runner's turn 2
 * begins and the Runner uses Friday Chip ([turn-begins], [pick]).
 */
function fridayChip(
  hidden: string | undefined,
  viruses: readonly string[],
  choose: string,
  observe: readonly string[],
): Driver {
  return (r) => {
    const pad = "pad-campaign-1";
    const rigged = rig({
      hidden,
      faceup: ["friday-chip", ...viruses],
      hq: ["pad-campaign"],
      corp: (s) => corpInstall(s, pad, "new"),
    });
    let s = rigged.s;
    name(r, s, ...observe.map((d) => idOf(rigged, d)));
    s = startRun(s, serverOf(s, pad), "breach", null);
    s = go(s, {
      stop: (x) =>
        !x.run ||
        legalActions(x).some(
          (a) => a.type === "trash_accessed" && a.cardId === pad,
        ),
    });
    const [trashed, after] = tryAct(s, {
      type: "trash_accessed",
      cardId: pad,
    });
    debug(`PAD Campaign trashed ${trashed}`);
    // The Runner's turn 1 ends (its four clicks spent); on to the Corp's
    // turn 2 action.
    s = go(after, { stop: (x) => atCorpAction(x) });
    s = go(s, {
      stop: (x) => atPick(x) || atRunnerAction(x),
      answers: ["accept"],
    });
    r.snap("turn-begins", s);
    s = pick(r, s, {
      choose: idOf(rigged, choose),
      facedown: hidden
        ? { id: rigged.hidden, label: "pick-facedown" }
        : undefined,
      legalPick: !hidden,
    });
    r.snap("pick", s);
    reportFacedown(r, s, "pick");
  };
}

/**
 * Incubator. The Runner's turn 1: Hunting Grounds (Parasite facedown),
 * Incubator and Imp. Incubator gets a virus counter as each of the
 * Runner's turns 2 and 3 begins (the clicks of turn 2 take credits). On
 * turn 3 the Runner uses Incubator's ability ([use], [pick]).
 */
const incubator: Driver = (r) => {
  const rigged = rig({
    hidden: "parasite",
    faceup: ["incubator", "imp"],
  });
  let s = rigged.s;
  const [inc, imp] = rigged.faceup as [string, string];
  name(r, s, inc, imp, rigged.hidden);
  s = nextTurn(nextTurn(s));
  s = nextTurn(nextTurn(s));
  debug(`Incubator counters ${s.cards[inc]?.virusCounters}`);
  const ability = paidAbility(s, inc);
  debug(`Incubator ability ${JSON.stringify(ability)}`);
  s = ability && accepts(s, ability) ? must(s, ability) : s;
  r.snap("use", s);
  s = toPick(s);
  s = pick(r, s, {
    choose: imp,
    facedown: { id: rigged.hidden, label: "pick-facedown" },
  });
  r.snap("pick", s);
  reportFacedown(r, s, "pick");
};

// ---------------------------------------------------------------------------
// Runner costs and play conditions (cases 21-30).

/**
 * Play the event `cardId` when the engine accepts it, then at the choices
 * it opens choose (in this order of preference) the cards `prefer` names,
 * walking on to the Runner's next action. Whether it was played.
 */
function playEvent(
  s: GameState,
  cardId: string,
  prefer: readonly string[],
): [boolean, GameState] {
  const [legal, played] = tryAct(s, { type: "play_event", cardId });
  if (!legal) return [false, s];
  return [true, go(played, { stop: atRunnerAction, answers: prefer })];
}

/**
 * An event whose additional cost needs an installed card of a type, with
 * only facedown cards installed (Trade-In with Dyson Mem Chip, Rejig with
 * Corroder). The Runner's turn 1: Hunting Grounds; the event is tried
 * ([play]).
 */
function facedownOnly(event: string, hidden: string, credits?: number): Driver {
  return (r) => {
    const rigged = rig({ hidden, grip: [event] });
    let s = rigged.s;
    const eventId = rigged.grip[0]!;
    name(r, s, eventId, rigged.hidden);
    // Set directly: the Runner's credits the position gives.
    if (credits !== undefined) s.runner.credits = credits;
    s = toRunnerAction(s);
    const [accepted, played] = tryAct(s, {
      type: "play_event",
      cardId: eventId,
    });
    let legal = false;
    if (accepted) {
      const at = go(played, {
        stop: (x) => atPick(x) || atRunnerAction(x),
      });
      if (atPick(at)) {
        const [chosen, after] = tryChoose(at, rigged.hidden);
        legal = chosen;
        s = go(after, { stop: atRunnerAction });
      } else {
        legal = true;
        s = at;
      }
    }
    r.fact("legal(play)", legal, "play");
    r.snap("play", s);
    reportFacedown(r, s, "play");
  };
}

/**
 * Trade-In with Akamatsu Mem Chip faceup and Dyson Mem Chip facedown (10
 * credits, set directly): [play], [cost-facedown] tried on a copy, [cost]
 * Akamatsu Mem Chip, walked to the Runner's next action.
 */
const tradeIn: Driver = (r) => {
  const rigged = rig({
    hidden: "dyson-mem-chip",
    faceup: ["akamatsu-mem-chip"],
    grip: ["trade-in"],
  });
  let s = toRunnerAction(rigged.s);
  const chip = rigged.faceup[0]!;
  const event = rigged.grip[0]!;
  name(r, s, chip, event, rigged.hidden);
  // Set directly: the Runner's 10 credits the position gives.
  s.runner.credits = 10;
  const [legal, played] = tryAct(s, { type: "play_event", cardId: event });
  r.fact("legal(play)", legal, "play");
  s = r.snap("play", played);
  s = go(s, { stop: (x) => atPick(x) || atRunnerAction(x) });
  const [costFacedown] = tryChoose(s, rigged.hidden);
  r.fact("legal(cost-facedown)", costFacedown, "cost-facedown");
  r.snap("cost-facedown", s);
  [, s] = tryChoose(s, chip);
  s = go(s, { stop: atRunnerAction });
  r.snap("cost", s);
  reportFacedown(r, s, "cost");
};

/**
 * Rejig with Gordian Blade faceup and Corroder facedown (5 credits, set
 * directly): [play], [cost-facedown] tried on a copy, [cost] Gordian Blade,
 * and [install] Gordian Blade again, walked to the Runner's next action.
 */
const rejig: Driver = (r) => {
  const rigged = rig({
    hidden: "corroder",
    faceup: ["gordian-blade"],
    grip: ["rejig"],
  });
  let s = toRunnerAction(rigged.s);
  const blade = rigged.faceup[0]!;
  const event = rigged.grip[0]!;
  name(r, s, blade, event, rigged.hidden);
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  const [legal, played] = tryAct(s, { type: "play_event", cardId: event });
  r.fact("legal(play)", legal, "play");
  s = r.snap("play", played);
  s = go(s, { stop: (x) => atPick(x) || atRunnerAction(x) });
  const [costFacedown] = tryChoose(s, rigged.hidden);
  r.fact("legal(cost-facedown)", costFacedown, "cost-facedown");
  r.snap("cost-facedown", s);
  [, s] = tryChoose(s, blade);
  r.snap("cost", s);
  s = go(s, { stop: atRunnerAction, answers: [blade] });
  r.snap("install", s);
  reportFacedown(r, s, "install");
};

/**
 * Rosetta 2.0 with Gordian Blade faceup, Corroder facedown and a second
 * Gordian Blade in the stack (5 credits, set directly): [use],
 * [cost-facedown] tried on a copy, [cost] the installed Gordian Blade, the
 * search taking the second, walked to the Runner's next action.
 */
const rosetta: Driver = (r) => {
  const rigged = rig({
    hidden: "corroder",
    faceup: ["rosetta-2-0", "gordian-blade"],
    stack: ["gordian-blade"],
  });
  let s = toRunnerAction(rigged.s);
  const [rosettaId, blade] = rigged.faceup as [string, string];
  const second = s.runner.deck.find(
    (id) => s.cards[id]?.defId === "gordian-blade",
  );
  name(r, s, rigged.hidden);
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  const ability = paidAbility(s, rosettaId, "rosetta-2-0-search");
  s = ability && accepts(s, ability) ? must(s, ability) : s;
  r.snap("use", s);
  s = go(s, { stop: (x) => atPick(x) || atRunnerAction(x) });
  const [costFacedown] = tryChoose(s, rigged.hidden);
  r.fact("legal(cost-facedown)", costFacedown, "cost-facedown");
  r.snap("cost-facedown", s);
  [, s] = tryChoose(s, blade);
  s = go(s, {
    stop: atRunnerAction,
    answers: second ? [second] : [],
  });
  r.snap("cost", s);
  reportFacedown(r, s, "cost");
};

/**
 * Sacrificial Clone. R&D: Hedge Fund (drawn by the Corp on turn 1), then
 * Shock!. The Runner's turn 1: Hunting Grounds (Dyson Mem Chip facedown),
 * Sacrificial Clone and Akamatsu Mem Chip, two Sure Gambles kept in the
 * grip (5 credits and 0 tags, set directly); a run on R&D to the access of
 * Shock! ([access]), and Sacrificial Clone used there ([clone]).
 */
const sacrificialClone: Driver = (r) => {
  const rigged = rig({
    hidden: "dyson-mem-chip",
    faceup: ["sacrificial-clone", "akamatsu-mem-chip"],
    grip: ["sure-gamble", "sure-gamble"],
    rd: ["hedge-fund", "shock"],
  });
  let s = rigged.s;
  const [clone, chip] = rigged.faceup as [string, string];
  name(r, s, clone, chip, rigged.hidden);
  // Set directly: the Runner's 5 credits and 0 tags the position gives.
  s.runner.credits = 5;
  s.runner.tags = 0;
  s = act(s, { type: "basic_run", serverId: "rd" });
  const usable = (x: GameState) =>
    paidAbility(x, clone, "sac-clone-prevent") !== undefined;
  s = go(s, { stop: (x) => usable(x) || atAction(x) });
  r.snap("access", s);
  const ability = paidAbility(s, clone, "sac-clone-prevent");
  if (ability) s = settle(must(s, ability));
  debug(`Sacrificial Clone used ${Boolean(ability)} at ${s.timingKey}`);
  r.snap("clone", s);
  reportFacedown(r, s, "clone");
};

/**
 * Paige Piper. The stack: Corroder, two Sure Gambles, two more Corroders.
 * The Runner's turn 1: Hunting Grounds, then Paige Piper (not the first
 * install that turn). Corp turn 2 takes credits. The Runner's turn 2: a
 * click for a credit, then Hunting Grounds is trashed ([install]); Paige
 * Piper's offer ([answer]) and the search ([take-copies]), walked to the
 * Runner's next action.
 */
const paigePiper: Driver = (r) => {
  let s = newGame({
    grip: ["hunting-grounds", "paige-piper"],
    stack: ["corroder", "sure-gamble", "sure-gamble", "corroder", "corroder"],
  });
  const dealt = s.runner.hand.slice(-2);
  // Set directly: only the dealt cards in the grip (the default card the
  // game builder deals into the grip leaves the game).
  setZone(s, "runner:grip", dealt);
  const paige = dealt[1]!;
  s = toRunnerAction(endTurn(s));
  // Set directly: credits enough for the installs; not what the case is about.
  s.runner.credits = 30;
  s = runnerInstall(s, HG);
  s = settle(runnerInstall(s, paige));
  s = nextTurn(nextTurn(s));
  s = must(s, { type: "basic_gain_credit" });
  const ability = paidAbility(s, HG, "hunting-grounds-install");
  s = ability ? must(s, ability) : s;
  r.snap("install", s);
  const fromPaige = (x: GameState) => x.pendingChoice?.sourceId === paige;
  s = go(s, { stop: (x) => fromPaige(x) || atRunnerAction(x) });
  const [answered, after] = fromPaige(s) ? tryChoose(s, "accept") : [false, s];
  const accept = optionIds(s).find((id) => id === "accept");
  const [legalAnswer, taken] = accept
    ? tryAct(s, { type: "choose_option", optionId: accept })
    : [answered, after];
  r.fact("legal(answer)", legalAnswer, "answer");
  s = r.snap("answer", taken);
  // The search: try each Corroder left in the stack.
  const copies = () =>
    Object.keys(s.cards).filter(
      (id) =>
        s.cards[id]?.defId === "corroder" &&
        s.cards[id]?.zone === "runner:stack",
    );
  let tookAny = false;
  for (let i = 0; i < 6 && fromPaige(s); i++) {
    const offered = offeredIn(s, "runner:stack").filter((id) =>
      copies().includes(id),
    );
    if (offered.length === 0) break;
    const [took, next] = tryChoose(s, offered[0]!);
    if (!took) break;
    tookAny = true;
    s = next;
  }
  r.fact("legal(take-copies)", tookAny, "take-copies");
  s = go(s, { stop: atRunnerAction, answers: ["done", "finish", "decline"] });
  r.snap("take-copies", s);
  reportFacedown(r, s, "take-copies");
};

/**
 * Trade-In control: the Runner's turn 1 installs Dyson Mem Chip; with 10
 * credits (set directly) Trade-In is played trashing it ([play]).
 */
const tradeInControl: Driver = (r) => {
  const rigged = rig({ faceup: ["dyson-mem-chip"], grip: ["trade-in"] });
  const s = toRunnerAction(rigged.s);
  const chip = rigged.faceup[0]!;
  const event = rigged.grip[0]!;
  name(r, s, chip, event);
  // Set directly: the Runner's 10 credits the position gives.
  s.runner.credits = 10;
  const [legal, played] = playEvent(s, event, [chip]);
  r.fact("legal(play)", legal, "play");
  r.snap("play", played);
};

/**
 * Rejig control: the Runner's turn 1 installs Corroder; with 5 credits (set
 * directly) Rejig is played returning it ([play]) and installing it again
 * ([install]).
 */
const rejigControl: Driver = (r) => {
  const rigged = rig({ faceup: ["corroder"], grip: ["rejig"] });
  let s = toRunnerAction(rigged.s);
  const corroder = rigged.faceup[0]!;
  const event = rigged.grip[0]!;
  name(r, s, corroder, event);
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  const [legal, played] = tryAct(s, { type: "play_event", cardId: event });
  r.fact("legal(play)", legal, "play");
  s = r.snap("play", played);
  s = go(s, { stop: atRunnerAction, answers: [corroder] });
  r.snap("install", s);
};

/**
 * Paige Piper control. The Runner's turn 1 installs Paige Piper (its offer
 * for itself declined). Corp turn 2 takes credits. The Runner's turn 2 (5
 * credits, set directly) installs Corroder from the grip ([install]),
 * accepts Paige Piper and takes both copies of Corroder from the stack
 * ([answer]).
 */
const paigePiperControl: Driver = (r) => {
  let s = newGame({
    grip: ["paige-piper", "corroder"],
    stack: ["corroder", "corroder"],
  });
  const dealt = s.runner.hand.slice(-2);
  // Set directly: only the dealt cards in the grip (the default card the
  // game builder deals into the grip leaves the game).
  setZone(s, "runner:grip", dealt);
  const [paige, corroder] = dealt as [string, string];
  name(r, s, corroder);
  s = toRunnerAction(endTurn(s));
  s = settle(runnerInstall(s, paige), ["decline"]);
  s = nextTurn(nextTurn(s));
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  s = runnerInstall(s, corroder);
  r.snap("install", s);
  const fromPaige = (x: GameState) => x.pendingChoice?.sourceId === paige;
  s = go(s, { stop: (x) => fromPaige(x) || atRunnerAction(x) });
  const accept = optionIds(s).find((id) => id === "accept");
  const [legal, taken] = accept
    ? tryAct(s, { type: "choose_option", optionId: accept })
    : [false, s];
  r.fact("legal(answer)", legal, "answer");
  s = taken;
  for (let i = 0; i < 6 && fromPaige(s); i++) {
    const copy = offeredIn(s, "runner:stack").find(
      (id) => s.cards[id]?.defId === "corroder",
    );
    if (!copy) break;
    const [took, next] = tryChoose(s, copy);
    if (!took) break;
    s = next;
  }
  s = go(s, { stop: atRunnerAction, answers: ["done", "finish", "decline"] });
  r.snap("answer", s);
};

export const drivers: Record<string, Driver> = {
  "8.1.4a-working-prototype": workingPrototype(
    { hidden: "daily-casts", faceup: ["kati-jones"] },
    "kati-jones",
    ["kati-jones", "daily-casts"],
    false,
  ),
  "8.1.4a-hellion-alpha-test": hellion,
  "8.1.4a-owl": iceRun(
    "owl",
    { hidden: "corroder", faceup: ["datasucker"] },
    "datasucker",
    false,
  ),
  "8.1.4a-sherlock-1-0": sherlock,
  "8.1.4a-snatch-and-grab": snatchAndGrab,
  "8.1.4a-malia-z0l0k4": malia,
  "8.1.4a-klevetnik": klevetnik,
  "8.1.4a-shattered-remains": shatteredRemains,
  "8.1.4a-working-prototype-faceup-control": workingPrototype(
    { faceup: ["kati-jones", "daily-casts"] },
    "daily-casts",
    ["kati-jones", "daily-casts"],
    true,
  ),
  "8.1.4a-owl-faceup-control": iceRun(
    "owl",
    { faceup: ["datasucker", "corroder"] },
    "corroder",
    true,
  ),
  "8.1.4a-the-helpful-ai": theHelpfulAI("corroder", "gordian-blade"),
  "8.1.4a-injection-attack": injectionAttack,
  "8.1.4a-dean-lister": deanLister,
  "8.1.4a-takobi": takobi,
  "8.1.4a-net-ready-eyes": netReadyEyes,
  "8.1.4a-knobkierie": knobkierie,
  "8.1.4a-friday-chip": fridayChip("parasite", ["imp"], "imp", [
    "imp",
    "friday-chip",
    "parasite",
  ]),
  "8.1.4a-incubator": incubator,
  "8.1.4a-the-helpful-ai-faceup-control": theHelpfulAI(undefined, "corroder"),
  "8.1.4a-friday-chip-faceup-control": fridayChip(
    undefined,
    ["imp", "datasucker"],
    "datasucker",
    ["imp", "friday-chip", "datasucker"],
  ),
  "1.16.10b-trade-in-facedown-only": facedownOnly(
    "trade-in",
    "dyson-mem-chip",
    10,
  ),
  "1.16.10b-trade-in": tradeIn,
  "1.16.10b-rejig-facedown-only": facedownOnly("rejig", "corroder"),
  "1.16.10b-rejig": rejig,
  "1.16.1-rosetta-2-0": rosetta,
  "8.1.4a-sacrificial-clone": sacrificialClone,
  "8.1.4a-paige-piper": paigePiper,
  "1.16.10b-trade-in-faceup-control": tradeInControl,
  "1.16.10b-rejig-faceup-control": rejigControl,
  "2.1.4-paige-piper-faceup-control": paigePiperControl,
};
