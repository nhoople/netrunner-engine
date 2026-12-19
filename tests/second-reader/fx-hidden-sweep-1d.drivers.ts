/**
 * Second reader, FX-hidden-sweep-1d: one driver per case in
 * `fx-hidden-sweep-1d.json`. A facedown installed Runner card (installed by
 * Hunting Grounds) meets abilities that count installed cards by name,
 * type, subtype or cost, abilities of its own that would trigger, and
 * additional costs that name an installed card; each with faceup controls
 * and a few plain rules controls. A driver builds the position by legal
 * moves (tests/helpers/game.ts), plays the listed steps and reports what
 * the engine did. It does not say what should happen.
 *
 * Hunting Grounds ("[trash]: Install the top 3 cards of your stack
 * facedown") is the route to a facedown card: the cards under question are
 * dealt on top of the stack, with Sure Gambles under them to make three.
 *
 * The placeholder names the cases use are real cards here:
 * - R1 (Biased Reporting, Financial Collapse) and C (Snatch and Grab):
 *   Kati Jones; the facedown resources are Daily Casts.
 * - Paule's Café's unique connections: Kati Jones faceup, Mr. Li facedown;
 *   its program with install cost 3: Mimic.
 * - World Tree's F: Akamatsu Mem Chip; H: Spy Camera; P: Corroder.
 * - Knickknack's F (printed install cost 3): Dyson Mem Chip.
 * - Shattered Remains' A and B: two Akamatsu Mem Chips.
 * - Kamali 1.0's R and Corporate Town's R: Daily Casts.
 * - Councilman's asset: PAD Campaign.
 * - Paige Piper's Q: Corroder.
 * - GAMEDRAGON Pro's K: Corroder.
 * - Scavenge's G and Rosetta 2.0's G: Corroder; N: Kati Jones; Rosetta
 *   2.0's P (install cost 2): Corroder.
 * - Bulwark and IP Block's AI program: Crypsis.
 * - Ramujan-reliant's 3 net damage in one instance: Snare! in a remote.
 *
 * The batch's own keys (each explained in its `why`):
 * - `legal(<step>)`: whether the engine accepts the move the step tries:
 *   the action (`applyAction` on a copy), or at an open choice the option
 *   naming the card the step tries to choose (absent, or refused on a
 *   copy, is false). For an event or paid ability whose cost names an
 *   installed card, the move is legal when the engine accepts it and, at
 *   the choice it opens, the option naming that card (when no choice opens,
 *   accepting the move is enough). For a conditional ability of a card
 *   ("councilman", "e3", "search", "host", "place"): a choice open from
 *   that card (its source, or an option naming it) whose option to go
 *   ahead (any option not declining) the engine accepts, or a listed paid
 *   ability of the card it accepts. Probe steps are tried on a copy.
 * - `chooser(<step>)`: who is asked at that choice ("none" when none
 *   opens).
 * - `lookedAt(stack)`: how many cards the Runner's own seat view
 *   (`engineIdView`) shows in its latest look at the stack.
 * - `setAside(R&D)`: how many cards the Runner's seat view shows set aside.
 * - `runner.stack`: the number of cards in the stack.
 * - `runner.coreDamage`: the core damage the Runner has taken this game.
 *
 * Numbers set directly, not reached by moves, say so in a comment.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import { evalEffect } from "../../src/effects/eval.js";
import { fx } from "../../src/effects/ir/fx.js";
import type { Action, GameState } from "../../src/index.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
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

/** Name a card by the case's placeholder (or the case's spelling of its title). */
function as(r: Report, s: GameState, placeholder: string, id: string): void {
  if (!s.cards[id]) throw new Error(`no card ${id}`);
  r.ids.set(placeholder, id);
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

/**
 * Whether the chooser can pick card `id` here: an option naming it, or a
 * listed `choose_*` action naming it, that the engine accepts; or, through
 * up to `depth` options that go ahead (not declining), one further on, or
 * an option that itself moves the card (the only one it could take).
 * Tried on copies.
 */
function canPick(s: GameState, id: string, depth = 2): boolean {
  if (tryChoose(s, id)[0]) return true;
  const named = legalActions(s).some(
    (a) =>
      a.type.startsWith("choose_") &&
      "cardId" in a &&
      a.cardId === id &&
      accepts(s, a),
  );
  if (named) return true;
  if (depth === 0 || !s.pendingChoice) return false;
  for (const x of optionIds(s)) {
    if (DECLINE.test(x)) continue;
    const action: Action = { type: "choose_option", optionId: x };
    if (!accepts(s, action)) continue;
    const t = must(s, action);
    debug(
      `canPick ${id} via ${x}: ${t.cards[id]?.zone}, options [${optionIds(t).join(", ")}], actions [${legalActions(
        t,
      )
        .map((a) => a.type)
        .join(", ")}]`,
    );
    if (t.cards[id]?.zone !== s.cards[id]?.zone) return true;
    if (canPick(t, id, depth - 1)) return true;
  }
  return false;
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

/** An option that declines, passes or ends a choice without acting. */
const DECLINE = /decline|skip|cancel|pass|none|no-|done|allow/i;

/** A choice is open that comes from card `id` (its source, or an option naming it). */
function choiceFrom(s: GameState, id: string): boolean {
  if (!s.pendingChoice) return false;
  return (
    s.pendingChoice.sourceId === id || optionIds(s).some((x) => mentions(x, id))
  );
}

/**
 * Whether card `id`'s conditional ability offers the Runner to go ahead
 * here: a choice open from it whose go-ahead option (`target`, when given,
 * else any option not declining) the engine accepts, or a listed paid
 * ability of it the engine accepts.
 */
function offers(s: GameState, id: string, target?: string): boolean {
  if (choiceFrom(s, id)) {
    const ids = optionIds(s).filter((x) =>
      target ? mentions(x, target) : !DECLINE.test(x),
    );
    if (ids.some((x) => accepts(s, { type: "choose_option", optionId: x }))) {
      return true;
    }
  }
  if (target) return false;
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === id && accepts(s, a),
  );
}

/**
 * Pass the paid ability window after an action on to the Runner's next
 * action of the same turn (unchanged when no click is left).
 */
function toAction(s: GameState): GameState {
  if (s.runner.clicks === 0) return s;
  for (let i = 0; i < 20 && !atRunnerAction(s); i++) {
    if (s.pendingChoice) s = settle(s);
    else s = must(s, { type: "pass_window" });
  }
  if (!atRunnerAction(s)) throw new Error(`no Runner action at ${s.timingKey}`);
  return s;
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
  /** Option id parts to take, first match in this order; else the default. */
  answers?: readonly string[];
  /** Card ids the default answer avoids naming, when another option is open. */
  avoid?: readonly string[];
  /** Credits the Corp spends on each trace; the Runner spends nothing. */
  corpBoost?: number;
  /** Where the walk ends; by default the next action, out of any run and choice. */
  stop?: (s: GameState) => boolean;
}

/**
 * Walk the game from `s` to `stop`, answering each choice as `o.answers`
 * says (else the first option not naming an `o.avoid` card, else the first
 * option), spending each click left on a credit, and taking the passive
 * step (access, continue, pass) otherwise. A choice of trigger order takes
 * the first; an identity's own offer is declined. Traces: the Corp spends
 * `o.corpBoost` (else nothing) and the Runner nothing.
 */
function go(s: GameState, o: GoOptions = {}): GameState {
  const stop = o.stop ?? atAction;
  const answers = o.answers ?? [];
  const avoid = o.avoid ?? [];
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
      const answer = answers
        .map((a) => ids.find((x) => x.includes(a)))
        .find(Boolean);
      const clear = ids.find((x) => !avoid.some((c) => mentions(x, c)));
      const id = answer ?? clear ?? ids[0]!;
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

/** Answer each open choice (`answers`, else not naming `avoid`) until none is open. */
const settle = (
  s: GameState,
  answers: readonly string[] = [],
  avoid: readonly string[] = [],
): GameState => go(s, { stop: noChoice, answers, avoid });

/** On to the other player's next action, each click left taking a credit. */
function nextTurn(s: GameState, answers: readonly string[] = []): GameState {
  const side = s.activeSide;
  return go(s, {
    stop: (x) => atAction(x) && x.activeSide !== side,
    answers,
  });
}

/**
 * Take `action` (an event play or a paid ability) whose cost or target
 * names installed card `target`: legal when the engine accepts it and, at
 * the choice it opens offering installed cards, the option naming `target`
 * (no such choice: accepting the action is enough). Returns whether it was
 * legal and the state after it, its choices answered; the state is
 * unchanged when it was not legal.
 */
function costPaidWith(
  s: GameState,
  action: Action,
  target?: string,
): [boolean, GameState] {
  if (!accepts(s, action)) return [false, s];
  let t = must(s, action);
  t = go(t, { stop: (x) => atPick(x) || noChoice(x) });
  if (target && atPick(t)) {
    const [legal, after] = tryChoose(t, target);
    debug(
      `cost at ${t.timingKey}: options [${optionIds(t).join(", ")}], ${target} taken ${legal}`,
    );
    if (!legal) return [false, s];
    return [true, settle(after, [], [])];
  }
  return [true, settle(t)];
}

// ---------------------------------------------------------------------------
// The position.

interface Deal {
  /**
   * The top of the stack, installed facedown by Hunting Grounds (Sure
   * Gambles make up three). Absent: no Hunting Grounds.
   */
  down?: readonly string[];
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
  /** After the installs, on to the Runner's next turn (its first action). */
  fresh?: boolean;
}

interface Rigged {
  s: GameState;
  /** The cards Hunting Grounds installed facedown, top of the stack first. */
  down: string[];
  /** The cards installed faceup, in the order dealt. */
  faceup: string[];
  /** The cards kept in the grip, in the order dealt. */
  grip: string[];
}

/**
 * Turn 1: the Corp takes `corp` (else credits). The Runner's turn 1: with
 * `down`, install Hunting Grounds and trash it, installing the top 3 cards
 * of the stack facedown; then install the `faceup` cards. Returns at the
 * Runner's next action of turn 1 (in the window after the last action
 * when no click is left), or with `fresh` at the Runner's first action of
 * their next turn.
 */
function rig(d: Deal): Rigged {
  const faceupDefs = d.faceup ?? [];
  const gripDefs = d.grip ?? [];
  const downDefs = d.down ? [...d.down] : [];
  while (d.down && downDefs.length < 3) downDefs.push("sure-gamble");
  const hg = d.down ? ["hunting-grounds"] : [];
  let s = newGame({
    hq: d.hq,
    rd: d.rd,
    grip: [...hg, ...faceupDefs, ...gripDefs],
    stack: [...downDefs, ...(d.stack ?? [])],
  });
  const down = s.runner.deck.slice(0, downDefs.length);
  // Set directly: only the dealt cards in the stack (the game builder's
  // default stack under them leaves the game), so its count is the case's.
  setZone(
    s,
    "runner:stack",
    s.runner.deck.slice(0, downDefs.length + (d.stack?.length ?? 0)),
  );
  if (d.rd) {
    // Set directly: only the dealt cards in R&D, likewise.
    setZone(s, "corp:rd", s.corp.deck.slice(0, d.rd.length));
  }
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
  if (d.down) {
    s = runnerInstall(s, HG);
    s = act(s, {
      type: "use_paid_ability",
      cardId: HG,
      abilityId: "hunting-grounds-install",
    });
    for (const id of down) {
      if (s.cards[id]?.zone !== "runner:installed" || s.cards[id]?.faceup) {
        throw new Error(`${id} was not installed facedown`);
      }
    }
  }
  for (const id of faceup) {
    s = settle(runnerInstall(s, id), ["decline"]);
    if (s.cards[id]?.zone !== "runner:installed" || !s.cards[id]?.faceup) {
      throw new Error(`${id} was not installed faceup`);
    }
  }
  s = d.fresh ? nextTurn(nextTurn(s)) : toAction(s);
  return { s, down, faceup, grip };
}

/** Walk the run on from an approach to the encounter at the same position. */
function toEncounter(s: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    s = answerBreachOnly(s);
    if (!s.run) throw new Error("the run ended before the encounter");
    if (s.run.phase === "encounter_ice" && !s.pendingChoice) return s;
    if (s.pendingChoice) s = settle(s);
    else {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`no step at ${s.timingKey}`);
      s = must(s, next);
    }
  }
  throw new Error("the encounter was not reached");
}

// ---------------------------------------------------------------------------
// Runner amounts.

/**
 * Spy Camera. The Runner's turn 1: Hunting Grounds (a Spy Camera on top of
 * the stack, five Sure Gambles under the three), two Spy Cameras faceup,
 * then one's click ability ([look]).
 */
const spyCamera: Driver = (r) => {
  const rigged = rig({
    down: ["spy-camera"],
    faceup: ["spy-camera", "spy-camera"],
    stack: Array<string>(5).fill("sure-gamble"),
  });
  let s = rigged.s;
  debug(`stack ${s.runner.deck.length}`);
  // The click ability is a legal move here. Its look is run on a copy rather
  // than through applyAction: while the arrange choice is open the engine
  // holds the looked-at cards outside the stack's list, a broken state the
  // after-action check reports (NO_ZONE, owned by area 13).
  const ability = paidAbility(s, rigged.faceup[0]!, "spy-camera-arrange");
  if (!ability) throw new Error("Spy Camera's click ability is not offered");
  s = structuredClone(s);
  const looked = evalEffect(
    { state: s, sourceId: rigged.faceup[0]! },
    fx.do({ kind: "look_top_x_stack_arrange" }),
  );
  if (!looked.ok) throw new Error(looked.error);
  debug(
    `deck [${s.runner.deck.join(", ")}] options [${optionIds(s).join(", ")}]`,
  );
  r.snap("look", s);
  const looks = engineIdView(s, "runner").looks;
  r.fact("lookedAt(stack)", looks.at(-1)?.cards.length ?? 0, "look");
};

/**
 * Khusyuk. The Runner's turn 1: Hunting Grounds (two Akamatsu Mem Chips on
 * top of the stack), one Akamatsu Mem Chip faceup, then Khusyuk on R&D
 * (no ice), the run walked to Khusyuk's choice ([run]); install cost 1
 * chosen ([choose-cost]).
 */
const khusyuk: Driver = (r) => {
  const rigged = rig({
    down: ["akamatsu-mem-chip", "akamatsu-mem-chip"],
    faceup: ["akamatsu-mem-chip"],
    grip: ["khusyuk"],
    rd: Array<string>(7).fill("hedge-fund"),
  });
  let s = rigged.s;
  debug(`R&D ${s.corp.deck.length}`);
  s = act(s, {
    type: "play_event",
    cardId: rigged.grip[0]!,
    serverId: "rd",
  } as Action);
  s = passRun(s);
  r.snap("run", s);
  const ids = optionIds(s);
  debug(`Khusyuk options [${ids.join(", ")}]`);
  const one =
    ids.find((x) => /(^|\D)1$/.test(x)) ?? ids.find((x) => /1/.test(x));
  if (one) s = must(s, { type: "choose_option", optionId: one });
  r.snap("choose-cost", s);
  r.fact(
    "setAside(R&D)",
    engineIdView(s, "runner").setAside.length,
    "choose-cost",
  );
};

/** An action that takes the damage left once prevention is done. */
const damageOpen = (s: GameState): boolean =>
  !s.pendingChoice && legalActions(s).some((a) => a.type === "accept_damage");

/**
 * Ramujan-reliant 550 BMI. Corp turn 1 installs Snare! in a remote. The
 * Runner's turn 1: Hunting Grounds (a Ramujan on top of the stack, five
 * Sure Gambles under the three), the other Ramujan faceup (five Sure
 * Gambles kept in the grip), then a run on the remote; the Corp pays for
 * Snare!'s 3 net damage; the Runner uses the faceup Ramujan and takes the
 * rest ([prevent]).
 */
const ramujan: Driver = (r) => {
  const snare = "snare-1";
  const rigged = rig({
    down: ["ramujan-reliant-550-bmi"],
    faceup: ["ramujan-reliant-550-bmi"],
    grip: Array<string>(5).fill("sure-gamble"),
    stack: Array<string>(5).fill("sure-gamble"),
    hq: ["snare"],
    corp: (s) => corpInstall(s, snare, "new"),
  });
  let s = rigged.s;
  s = startRun(s, serverOf(s, snare), "breach", null);
  s = go(s, { stop: (x) => damageOpen(x) || atAction(x), answers: ["pay"] });
  debug(
    `damage open ${damageOpen(s)}: grip ${s.runner.hand.length}, stack ${s.runner.deck.length}`,
  );
  const ability = paidAbility(s, rigged.faceup[0]!, "ramujan-prevent");
  if (ability && accepts(s, ability)) {
    s = must(s, ability);
    s = settle(s);
  }
  if (damageOpen(s)) s = must(s, { type: "accept_damage" });
  s = settle(s);
  r.snap("prevent", s);
  r.fact("runner.stack", s.runner.deck.length, "prevent");
};

/**
 * Paule's Café. The Runner's turn 1: Hunting Grounds (Mr. Li on top of the
 * stack), Paule's Café and Kati Jones faceup, Mimic hosted on Paule's Café
 * (its click ability); then, at 5 credits (set directly), its 1-credit
 * ability installs Mimic ([install]).
 */
const paulesCafe: Driver = (r) => {
  const rigged = rig({
    down: ["mr-li"],
    faceup: ["paules-cafe", "kati-jones"],
    grip: ["mimic"],
  });
  let s = rigged.s;
  const cafe = rigged.faceup[0]!;
  const mimic = rigged.grip[0]!;
  as(r, s, "Paule's Café", cafe);
  const host = paidAbility(s, cafe, "paules-cafe-host");
  if (host) s = settle(must(s, host), [mimic]);
  debug(`Mimic ${s.cards[mimic]?.zone} host ${s.cards[mimic]?.hostId}`);
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  const install = paidAbility(s, cafe, "paules-cafe-install");
  if (install) s = settle(must(s, install), [mimic]);
  r.snap("install", s);
};

/**
 * Calling in Favors. The Runner's turn 1: Hunting Grounds (two Professional
 * Contacts on top of the stack), Kati Jones faceup; at 0 credits (set
 * directly) Calling in Favors is played ([play]).
 */
const callingInFavors: Driver = (r) => {
  const rigged = rig({
    down: ["professional-contacts", "professional-contacts"],
    faceup: ["kati-jones"],
    grip: ["calling-in-favors"],
  });
  const s = rigged.s;
  // Set directly: the Runner's 0 credits the position gives.
  s.runner.credits = 0;
  const [, played] = tryAct(s, {
    type: "play_event",
    cardId: rigged.grip[0]!,
  });
  r.snap("play", settle(played));
};

/**
 * Mars for Martians. The Runner's turn 1: Hunting Grounds (Clan Vengeance
 * and Counter Surveillance on top of the stack, five Sure Gambles under
 * the three), Counter Surveillance faceup. The Runner's turn 2, at 0
 * credits (set directly) and 0 tags: Mars for Martians as the first click
 * ([play]).
 */
const marsForMartians: Driver = (r) => {
  const rigged = rig({
    down: ["clan-vengeance", "counter-surveillance"],
    faceup: ["counter-surveillance"],
    grip: ["mars-for-martians"],
    stack: Array<string>(5).fill("sure-gamble"),
    fresh: true,
  });
  const s = rigged.s;
  debug(
    `clicks ${s.runner.clicks}, tags ${s.runner.tags}, grip ${s.runner.hand.length}, stack ${s.runner.deck.length}`,
  );
  // Set directly: the Runner's 0 credits the position gives.
  s.runner.credits = 0;
  const [, played] = tryAct(s, {
    type: "play_event",
    cardId: rigged.grip[0]!,
  });
  r.snap("play", settle(played));
};

/**
 * Unity. Corp turn 1 installs Lotus Field protecting HQ. The Runner's turn
 * 1: Hunting Grounds (Gordian Blade on top of the stack), Unity and
 * Corroder faceup, a run on HQ to the Lotus Field encounter (the Corp
 * rezzing it), then Unity's pump once ([pump]).
 */
const unity: Driver = (r) => {
  const ice = "lotus-field-1";
  const rigged = rig({
    down: ["gordian-blade"],
    faceup: ["unity", "corroder"],
    hq: ["lotus-field"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  const unityId = rigged.faceup[0]!;
  as(r, s, "Unity", unityId);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  const pump = paidAbility(s, unityId, "unity-pump");
  s = pump ? settle(must(s, pump)) : s;
  r.snap("pump", s);
};

/**
 * Capstone. The Runner's turn 1: Hunting Grounds (Corroder on top of the
 * stack, two Sure Gambles under the three), Capstone faceup, a Corroder
 * kept in the grip; Capstone's ability trashes the grip Corroder ([use]).
 */
const capstone: Driver = (r) => {
  const rigged = rig({
    down: ["corroder"],
    faceup: ["capstone"],
    grip: ["corroder"],
    stack: ["sure-gamble", "sure-gamble"],
  });
  let s = rigged.s;
  const gripCorroder = rigged.grip[0]!;
  const ability = paidAbility(s, rigged.faceup[0]!, "capstone-trash-grip");
  if (ability) s = settle(must(s, ability), [gripCorroder, "done"]);
  debug(`grip Corroder ${s.cards[gripCorroder]?.zone}`);
  r.snap("use", s);
};

/**
 * Populist Rally. The Runner's turn 1: Hunting Grounds (Paule's Café on top
 * of the stack); at 5 credits (set directly) the Runner tries Populist
 * Rally ([play]).
 */
const populistRally: Driver = (r) => {
  const rigged = rig({ down: ["paules-cafe"], grip: ["populist-rally"] });
  const s = rigged.s;
  // Set directly: the Runner's 5 credits the position gives.
  s.runner.credits = 5;
  const [legal, played] = tryAct(s, {
    type: "play_event",
    cardId: rigged.grip[0]!,
  });
  r.fact("legal(play)", legal, "play");
  r.snap("play", settle(played));
};

/**
 * World Tree. The Runner's turn 1: Hunting Grounds (Akamatsu Mem Chip, F,
 * on top of the stack; Spy Camera, H, and Corroder, P, the only cards under
 * the three), World Tree faceup, then a run on Archives ([run]); World Tree
 * trashes F ([use]); the search is probed for H and P ([find-hardware],
 * [find-program]) and ended taking neither ([finish]).
 */
const worldTree: Driver = (r) => {
  const rigged = rig({
    down: ["akamatsu-mem-chip"],
    faceup: ["world-tree"],
    stack: ["spy-camera", "corroder"],
  });
  let s = rigged.s;
  const f = rigged.down[0]!;
  const h = s.runner.deck.find((x) => s.cards[x]?.defId === "spy-camera")!;
  const p = s.runner.deck.find((x) => s.cards[x]?.defId === "corroder")!;
  debug(`stack [${s.runner.deck.join(", ")}]`);
  as(r, s, "F", f);
  as(r, s, "H", h);
  as(r, s, "P", p);
  s = act(s, { type: "basic_run", serverId: "archives" });
  s = go(s, {
    stop: (x) => installedOffered(x).includes(f) || atRunnerAction(x),
  });
  r.snap("run", s);
  [, s] = tryChoose(s, f);
  s = go(s, {
    stop: (x) =>
      offeredIn(x, "runner:stack").length > 0 ||
      atRunnerAction(x) ||
      !x.pendingChoice,
  });
  r.snap("use", s);
  debug(`search options [${optionIds(s).join(", ")}]`);
  const [hardware] = tryChoose(s, h);
  r.fact("legal(find-hardware)", hardware, "find-hardware");
  const [program] = tryChoose(s, p);
  r.fact("legal(find-program)", program, "find-program");
  s = settle(s, [], [h, p]);
  r.snap("finish", s);
};

/**
 * Independent Thinking. The Runner's turn 1: Hunting Grounds (Safety First
 * and Sure Gamble on top of the stack, a third Sure Gamble with them, five
 * Sure Gambles under the three); Independent Thinking trashes Safety First
 * and the first Sure Gamble ([play]).
 */
const independentThinking: Driver = (r) => {
  const rigged = rig({
    down: ["safety-first", "sure-gamble"],
    grip: ["independent-thinking"],
    stack: Array<string>(5).fill("sure-gamble"),
  });
  let s = rigged.s;
  const targets = [rigged.down[0]!, rigged.down[1]!];
  const [, played] = tryAct(s, {
    type: "play_event",
    cardId: rigged.grip[0]!,
  });
  s = played;
  for (let i = 0; i < 10 && s.pendingChoice; i++) {
    const ids = optionIds(s);
    const left = targets.filter((t) => s.cards[t]?.zone === "runner:installed");
    const id =
      ids.find((x) => left.some((t) => mentions(x, t))) ??
      ids.find((x) => /done/.test(x)) ??
      ids.find((x) => !rigged.down.some((t) => mentions(x, t))) ??
      ids[0]!;
    debug(`Independent Thinking [${ids.join(", ")}] -> ${id}`);
    s = must(s, { type: "choose_option", optionId: id });
  }
  r.snap("play", s);
};

/**
 * "Knickknack" O'Brian. The Runner's turn 1: Hunting Grounds (Dyson Mem
 * Chip, F, on top of the stack, two Sure Gambles under the three),
 * Knickknack faceup; at 0 credits (set directly) a run on Archives ([run]);
 * Knickknack trashes F ([use]).
 */
const knickknack: Driver = (r) => {
  const rigged = rig({
    down: ["dyson-mem-chip"],
    faceup: ["knickknack-obrian"],
    stack: ["sure-gamble", "sure-gamble"],
  });
  let s = rigged.s;
  const f = rigged.down[0]!;
  as(r, s, "F", f);
  // Set directly: the Runner's 0 credits the position gives.
  s.runner.credits = 0;
  s = act(s, { type: "basic_run", serverId: "archives" });
  r.snap("run", s);
  s = go(s, {
    stop: (x) => installedOffered(x).includes(f) || noChoice(x),
  });
  [, s] = tryChoose(s, f);
  s = settle(s);
  r.snap("use", s);
};

// ---------------------------------------------------------------------------
// Corp amounts and picks.

/**
 * Biased Reporting or Financial Collapse. The Runner's turn 1: Hunting
 * Grounds (two Daily Casts on top of the stack), Kati Jones (R1) faceup.
 * Corp turn 2 plays the operation ([play]); the Runner's choice is probed
 * for R1 and the Daily Casts ([<faceup>], [<facedown>]) and the Runner
 * trashes nothing ([decline]).
 */
function resourceCount(
  op: "biased-reporting" | "financial-collapse",
  labels: { faceup: string; facedown: string },
  position: (s: GameState) => void,
): Driver {
  return (r) => {
    const rigged = rig({
      down: ["daily-casts", "daily-casts"],
      faceup: ["kati-jones"],
      hq: [op],
    });
    let s = rigged.s;
    const kati = rigged.faceup[0]!;
    const casts = [rigged.down[0]!, rigged.down[1]!];
    as(r, s, "R1", kati);
    s = toCorpAction(endTurn(s));
    position(s);
    const [legal, played] = tryAct(s, {
      type: "play_operation",
      cardId: `${op}-1`,
    });
    r.fact("legal(play)", legal, "play");
    s = r.snap("play", played);
    s = go(s, {
      stop: (x) => atPick(x) || atAction(x),
      answers: ["br:resource"],
    });
    debug(
      `${op} at ${s.timingKey}: chooser ${s.pendingChoice?.chooser}, options [${optionIds(s).join(", ")}]`,
    );
    const [faceup] = tryChoose(s, kati);
    r.fact(`legal(${labels.faceup})`, faceup, labels.faceup);
    const facedown = casts.some((c) => tryChoose(s, c)[0]);
    r.fact(`legal(${labels.facedown})`, facedown, labels.facedown);
    s = go(s, { stop: atCorpAction, avoid: [kati, ...casts] });
    r.snap("decline", s);
  };
}

const biasedReporting = resourceCount(
  "biased-reporting",
  { faceup: "trash-faceup", facedown: "trash-facedown" },
  (s) => {
    // Set directly: the Corp's 5 credits the position gives.
    s.corp.credits = 5;
  },
);

const financialCollapse = resourceCount(
  "financial-collapse",
  { faceup: "prevent-faceup", facedown: "prevent-facedown" },
  (s) => {
    // Set directly: the Runner's 8 credits the position gives.
    s.runner.credits = 8;
  },
);

/**
 * Bulwark. Corp turn 1 installs Bulwark protecting HQ. The Runner's turn
 * 1: Hunting Grounds (Crypsis on top of the stack), a run on HQ; as the
 * Runner approaches, the Corp rezzes Bulwark; at 5 Corp credits (set
 * directly, once it is rezzed) the run goes on to the encounter
 * ([encounter]).
 */
const bulwark: Driver = (r) => {
  const ice = "bulwark-1";
  const rigged = rig({
    down: ["crypsis"],
    hq: ["bulwark"],
    corp: (s) => {
      // Set directly: the Corp has enough to rez Bulwark (10).
      s.corp.credits = 15;
      return corpInstall(s, ice, { ice: "hq" });
    },
  });
  let s = rigged.s;
  s = startRun(s, "hq", "approach_ice", 0);
  const rezIt = (x: GameState) =>
    legalActions(x).find((a) => a.type === "rez_ice" && a.cardId === ice);
  for (let i = 0; i < 6 && !rezIt(s) && s.run; i++) {
    s = must(s, { type: "pass_window" });
  }
  const rezAction = rezIt(s);
  if (!rezAction) throw new Error(`Bulwark not rezzable at ${s.timingKey}`);
  s = settle(must(s, rezAction));
  // Set directly: the Corp's 5 credits the position gives as the run
  // reaches Bulwark.
  s.corp.credits = 5;
  s = toEncounter(s);
  r.snap("encounter", s);
};

/**
 * IP Block. Corp turn 1 installs IP Block protecting HQ. The Runner's turn
 * 1: Hunting Grounds (Crypsis on top of the stack), at 0 tags, a run on HQ
 * to the encounter, the Corp rezzing IP Block ([encounter]).
 */
const ipBlock: Driver = (r) => {
  const ice = "ip-block-1";
  const rigged = rig({
    down: ["crypsis"],
    hq: ["ip-block"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  r.snap("encounter", s);
};

/**
 * Shattered Remains. Corp turn 1 installs it in a remote and advances it
 * once. The Runner's turn 1: two Akamatsu Mem Chips faceup (A, then B), no
 * Hunting Grounds; a run on the remote, the Corp paying for Shattered
 * Remains ([access]); the pick is probed for A and B ([choose-a],
 * [choose-b]).
 */
const shatteredRemains: Driver = (r) => {
  const sr = "shattered-remains-1";
  const rigged = rig({
    faceup: ["akamatsu-mem-chip", "akamatsu-mem-chip"],
    hq: ["shattered-remains"],
    corp: (s) => advance(corpInstall(s, sr, "new"), sr),
  });
  let s = rigged.s;
  const [a, b] = rigged.faceup as [string, string];
  s = startRun(s, serverOf(s, sr), "breach", null);
  s = go(s, { stop: (x) => atPick(x) || atAction(x), answers: ["pay"] });
  r.snap("access", s);
  const offered = installedOffered(s);
  debug(`Shattered Remains options [${optionIds(s).join(", ")}]`);
  r.fact(
    "chooser(choose-a)",
    offered.length > 0 ? s.pendingChoice!.chooser : "none",
    "access",
  );
  r.fact("legal(choose-a)", tryChoose(s, a)[0], "choose-a");
  r.fact("legal(choose-b)", tryChoose(s, b)[0], "choose-b");
};

/**
 * Kamali 1.0. Corp turn 1 installs it protecting HQ. The Runner's turn 1:
 * Hunting Grounds (Daily Casts, R, on top of the stack), three Sure Gambles
 * kept in the grip, a run on HQ to the encounter, the Corp rezzing Kamali
 * 1.0; the Runner breaks the second and third subroutines with Kamali's
 * own "Lose [click]" ability, leaving the first ([sub]); its choice, if
 * any, is probed for R ([trash-facedown]) and it finishes resolving
 * ([resolve]).
 */
const kamali: Driver = (r) => {
  const ice = "kamali-1-0-1";
  const rigged = rig({
    down: ["daily-casts"],
    grip: Array<string>(3).fill("sure-gamble"),
    hq: ["kamali-1-0"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  const res = rigged.down[0]!;
  as(r, s, "R", res);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  debug(
    `Kamali encounter: ${legalActions(s)
      .map((a) => JSON.stringify(a))
      .join(", ")}`,
  );
  // Kamali 1.0's own "Lose [click]: Break 1 subroutine" on the second and
  // third subroutines (0-based 1 and 2), leaving the first.
  for (const subIndex of [1, 2]) {
    const brk = legalActions(s).find(
      (a) =>
        a.type === "break_bioroid_subroutine" &&
        "subIndex" in a &&
        a.subIndex === subIndex,
    );
    if (!brk) throw new Error(`no Kamali break on ${subIndex}`);
    s = settle(must(s, brk));
  }
  debug(`Kamali after breaks: ${JSON.stringify(s.run)?.slice(0, 400)}`);
  const damage = s.runner.coreDamage;
  const hand = s.runner.hand.length;
  const resolved = (x: GameState) =>
    x.runner.coreDamage !== damage ||
    x.runner.hand.length !== hand ||
    x.cards[res]?.zone !== "runner:installed" ||
    !x.run ||
    x.run.phase !== "encounter_ice";
  s = go(s, { stop: (x) => atPick(x) || choiceFrom(x, ice) || resolved(x) });
  r.snap("sub", s);
  debug(`Kamali sub: options [${optionIds(s).join(", ")}]`);
  r.fact("legal(trash-facedown)", canPick(s, res), "trash-facedown");
  s = go(s, {
    stop: (x) => !x.pendingChoice && resolved(x),
    answers: ["decline", "damage"],
    avoid: [res],
  });
  r.snap("resolve", s);
  r.fact("runner.coreDamage", s.runner.coreDamage, "resolve");
};

/**
 * Corporate Town. Corp turn 1 scores Hostile Takeover (declining its
 * offers). The Runner's turn 1: Hunting Grounds (three Daily Casts on top
 * of the stack; R is the first), nothing faceup. Corp turn 2 installs and
 * rezzes Corporate Town (forfeiting Hostile Takeover). The Runner's turn 2
 * takes credits; Corp turn 3 begins ([turn-begins]); Corporate Town's
 * choice, if any, is probed for R ([trash-facedown]) and nothing is
 * trashed ([done]).
 */
const corporateTown: Driver = (r) => {
  const town = "corporate-town-1";
  const rigged = rig({
    down: ["daily-casts", "daily-casts", "daily-casts"],
    hq: ["hostile-takeover", "corporate-town"],
    corp: (s) => settle(installAndScore(s, "hostile-takeover-1"), ["decline"]),
  });
  let s = rigged.s;
  const res = rigged.down[0]!;
  as(r, s, "R", res);
  s = toCorpAction(endTurn(s));
  s = rez(corpInstall(s, town, "new"), town);
  s = settle(s, [], rigged.down);
  debug(`Corporate Town rezzed ${s.cards[town]?.rezzed}`);
  s = nextTurn(s);
  s = go(s, {
    stop: (x) =>
      x.activeSide === "corp" && (choiceFrom(x, town) || atCorpAction(x)),
  });
  r.snap("turn-begins", s);
  debug(`Corp turn 3 options [${optionIds(s).join(", ")}]`);
  r.fact("legal(trash-facedown)", canPick(s, res), "trash-facedown");
  s = settle(s, ["decline"], rigged.down);
  r.snap("done", s);
};

// ---------------------------------------------------------------------------
// Abilities of the facedown card.

/**
 * Dadiana Chacon. The Runner's turn 1: Hunting Grounds (Dadiana Chacon on
 * top of the stack), Paule's Café faceup, Spy Camera hosted on it, three
 * Sure Gambles kept in the grip; at 1 credit (set directly) the Runner pays
 * Paule's Café's 1 credit to install Spy Camera (install cost 0), which
 * moves no card into or out of the grip ([spend]).
 */
const dadiana: Driver = (r) => {
  const rigged = rig({
    down: ["dadiana-chacon"],
    faceup: ["paules-cafe"],
    grip: ["spy-camera", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  let s = rigged.s;
  const cafe = rigged.faceup[0]!;
  const camera = rigged.grip[0]!;
  as(r, s, "Dadiana Chacon", rigged.down[0]!);
  const host = paidAbility(s, cafe, "paules-cafe-host");
  if (host) s = settle(must(s, host), [camera]);
  // Set directly: the Runner's 1 credit the position gives.
  s.runner.credits = 1;
  const install = paidAbility(s, cafe, "paules-cafe-install");
  if (install) s = settle(must(s, install), [camera]);
  debug(`Spy Camera ${s.cards[camera]?.zone}, credits ${s.runner.credits}`);
  r.snap("spend", s);
};

/**
 * Snatch and Grab. The Runner's turn 1: Hunting Grounds (Rachel Beckman
 * and Zona Sul Shipping on top of the stack), Kati Jones (C) faceup. Corp
 * turn 2 (10 credits; the Runner 0, both set directly) plays it, the Corp
 * spending 3 on the trace ([play]); the pick is probed for C, Rachel
 * Beckman and Zona Sul Shipping, the Corp choosing C; the Runner takes the
 * tag ([prevent]).
 */
const snatchAndGrab: Driver = (r) => {
  const rigged = rig({
    down: ["rachel-beckman", "zona-sul-shipping"],
    faceup: ["kati-jones"],
    hq: ["snatch-and-grab"],
  });
  let s = rigged.s;
  const kati = rigged.faceup[0]!;
  const [rachel, zona] = rigged.down as [string, string];
  as(r, s, "C", kati);
  as(r, s, "Rachel Beckman", rachel);
  as(r, s, "Zona Sul Shipping", zona);
  s = toCorpAction(endTurn(s));
  // Set directly: the Corp outspends the Runner on the trace (the position
  // says only that it succeeds).
  s.corp.credits = 10;
  s.runner.credits = 0;
  const [, played] = tryAct(s, {
    type: "play_operation",
    cardId: "snatch-and-grab-1",
  });
  s = r.snap("play", played);
  s = go(s, { stop: (x) => atPick(x) || atAction(x), corpBoost: 3 });
  debug(`Snatch and Grab options [${optionIds(s).join(", ")}]`);
  r.fact("legal(target-faceup)", tryChoose(s, kati)[0], "target-faceup");
  r.fact("legal(target-rachel)", tryChoose(s, rachel)[0], "target-rachel");
  r.fact("legal(target-zona)", tryChoose(s, zona)[0], "target-zona");
  [, s] = tryChoose(s, kati);
  s = go(s, { stop: atCorpAction, answers: ["tag"] });
  r.snap("prevent", s);
};

/**
 * Councilman. Corp turn 1 installs PAD Campaign in a remote. The Runner's
 * turn 1: Hunting Grounds (Councilman on top of the stack). Corp turn 2
 * rezzes PAD Campaign ([rez]); Councilman's offer, if any, is probed
 * ([councilman]) and declined ([after]).
 */
const councilman: Driver = (r) => {
  const pad = "pad-campaign-1";
  const rigged = rig({
    down: ["councilman"],
    hq: ["pad-campaign"],
    corp: (s) => corpInstall(s, pad, "new"),
  });
  let s = rigged.s;
  const council = rigged.down[0]!;
  as(r, s, "asset", pad);
  as(r, s, "Councilman", council);
  s = toCorpAction(endTurn(s));
  // A click first: the Corp rezzes in the window after it.
  s = act(s, { type: "basic_gain_credit" });
  s = rez(s, pad);
  r.snap("rez", s);
  s = go(s, { stop: (x) => choiceFrom(x, council) || atCorpAction(x) });
  r.fact("legal(councilman)", offers(s, council), "councilman");
  s = go(s, { stop: atCorpAction, answers: ["decline"] });
  r.snap("after", s);
};

/**
 * e3 Feedback Implants. Corp turn 1 installs Enigma protecting HQ. The
 * Runner's turn 1: Hunting Grounds (e3 on top of the stack), Gordian Blade
 * faceup, a run on HQ to the Enigma encounter (the Corp rezzing it); Gordian
 * Blade breaks the first subroutine ([break]); e3's offer is probed
 * ([e3]).
 */
const e3: Driver = (r) => {
  const ice = "enigma-1";
  const rigged = rig({
    down: ["e3-feedback-implants"],
    faceup: ["gordian-blade"],
    hq: ["enigma"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  const e3Id = rigged.down[0]!;
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  s = act(s, {
    type: "break_subroutine",
    breakerId: rigged.faceup[0]!,
    subIndex: 0,
  });
  r.snap("break", s);
  debug(`after the break: options [${optionIds(s).join(", ")}]`);
  r.fact("legal(e3)", offers(s, e3Id), "e3");
};

/**
 * Ixodidae. The Runner's turn 1: Hunting Grounds (Ixodidae on top of the
 * stack), Lamprey faceup; at 2 credits (set directly) a run on HQ, walked
 * past Lamprey's loss to the first choice or the run's end ([lose]).
 */
const ixodidae: Driver = (r) => {
  const rigged = rig({ down: ["ixodidae"], faceup: ["lamprey"] });
  let s = rigged.s;
  // Set directly: the Runner's 2 credits the position gives.
  s.runner.credits = 2;
  const corpBefore = s.corp.credits;
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = passRun(s);
  debug(`Corp credits ${corpBefore} -> ${s.corp.credits}`);
  r.snap("lose", s);
};

/**
 * Paige Piper. The Runner's turn 1: Hunting Grounds (Paige Piper on top of
 * the stack, two Corroders under the three), a Corroder kept in the grip.
 * The Runner's turn 2: the grip Corroder installed first ([install]);
 * Paige Piper's offer is probed ([search]).
 */
const paigePiper: Driver = (r) => {
  const rigged = rig({
    down: ["paige-piper"],
    grip: ["corroder"],
    stack: ["corroder", "corroder"],
    fresh: true,
  });
  let s = rigged.s;
  const paige = rigged.down[0]!;
  s = runnerInstall(s, rigged.grip[0]!);
  r.snap("install", s);
  debug(`after the install: options [${optionIds(s).join(", ")}]`);
  r.fact("legal(search)", offers(s, paige), "search");
};

/**
 * GAMEDRAGON Pro, a. The Runner's turn 1: Hunting Grounds (GAMEDRAGON Pro
 * and Corroder, K, on top of the stack). On to the Runner's turn 2, as its
 * turn-begin abilities have their chance ([turn-begins]); the host on K is
 * probed ([host]).
 */
const gamedragonA: Driver = (r) => {
  const rigged = rig({ down: ["gamedragon-pro", "corroder"] });
  let s = rigged.s;
  const [gd, k] = rigged.down as [string, string];
  as(r, s, "K", k);
  s = nextTurn(s);
  s = go(s, {
    stop: (x) =>
      x.activeSide === "runner" && (choiceFrom(x, gd) || atRunnerAction(x)),
  });
  r.snap("turn-begins", s);
  debug(`turn begins: options [${optionIds(s).join(", ")}]`);
  r.fact("legal(host)", offers(s, gd, k), "host");
  r.snap("host", s);
};

/**
 * GAMEDRAGON Pro, b. The Runner's turn 1: Hunting Grounds (Corroder, K, on
 * top of the stack), GAMEDRAGON Pro installed from the grip ([install]);
 * the host on K is probed ([host]); its offer is declined ([after]).
 */
const gamedragonB: Driver = (r) => {
  const rigged = rig({ down: ["corroder"], grip: ["gamedragon-pro"] });
  let s = rigged.s;
  const k = rigged.down[0]!;
  const gd = rigged.grip[0]!;
  as(r, s, "K", k);
  as(r, s, "GAMEDRAGON Pro", gd);
  s = runnerInstall(s, gd);
  r.snap("install", s);
  debug(`after the install: options [${optionIds(s).join(", ")}]`);
  r.fact("legal(host)", offers(s, gd, k), "host");
  s = go(s, { stop: atRunnerAction, answers: ["decline"], avoid: [k] });
  r.snap("after", s);
};

/**
 * Takobi. Corp turn 1 installs Enigma protecting HQ. The Runner's turn 1:
 * Gordian Blade and Takobi faceup, no Hunting Grounds, a run on HQ to the
 * Enigma encounter (the Corp rezzing it); Gordian Blade breaks both
 * subroutines, walked to Takobi's offer ([break]); the counter is placed
 * ([place]).
 */
const takobi: Driver = (r) => {
  const ice = "enigma-1";
  const rigged = rig({
    faceup: ["gordian-blade", "takobi"],
    hq: ["enigma"],
    corp: (s) => corpInstall(s, ice, { ice: "hq" }),
  });
  let s = rigged.s;
  const [gordian, tak] = rigged.faceup as [string, string];
  as(r, s, "Takobi", tak);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [ice] });
  for (const subIndex of [0, 1]) {
    s = act(s, { type: "break_subroutine", breakerId: gordian, subIndex });
  }
  s = go(s, {
    stop: (x) => choiceFrom(x, tak) || !x.run || Boolean(x.run.breaching),
  });
  r.snap("break", s);
  debug(`after the breaks: options [${optionIds(s).join(", ")}]`);
  r.fact("legal(place)", offers(s, tak), "break");
  r.fact(
    "chooser(place)",
    choiceFrom(s, tak) ? s.pendingChoice!.chooser : "none",
    "break",
  );
  if (choiceFrom(s, tak)) {
    const ids = optionIds(s);
    const place =
      ids.find((x) => /power|counter|place/i.test(x)) ??
      ids.find((x) => !DECLINE.test(x));
    if (place) s = must(s, { type: "choose_option", optionId: place });
  }
  s = settle(s);
  r.snap("place", s);
};

// ---------------------------------------------------------------------------
// Additional costs.

/**
 * An event with an additional cost naming an installed card. The Runner's
 * turn 1: with `down`, Hunting Grounds (`down` on top of the stack, G or N),
 * `grip` kept; then the Runner tries the event, offering the facedown card
 * where there is one ([play]).
 */
function costEvent(o: {
  event: string;
  down?: string;
  grip?: readonly string[];
  stack?: readonly string[];
  placeholder?: string;
  credits?: number;
}): Driver {
  return (r) => {
    const rigged = rig({
      down: o.down ? [o.down] : undefined,
      grip: [o.event, ...(o.grip ?? [])],
      stack: o.stack,
    });
    const s = rigged.s;
    const target = o.down ? rigged.down[0]! : undefined;
    if (o.placeholder && target) as(r, s, o.placeholder, target);
    if (o.credits !== undefined) {
      // Set directly: the Runner's credits the position gives.
      s.runner.credits = o.credits;
    }
    const [legal, after] = costPaidWith(
      s,
      { type: "play_event", cardId: rigged.grip[0]! },
      target,
    );
    r.fact("legal(play)", legal, "play");
    r.snap("play", after);
  };
}

/**
 * Rosetta 2.0, a. The Runner's turn 1: Hunting Grounds (Corroder, G, on top
 * of the stack), Rosetta 2.0 faceup. The Runner's turn 2, 4 clicks: Rosetta
 * 2.0's ability is tried, offering G ([use]).
 */
const rosettaA: Driver = (r) => {
  const rigged = rig({
    down: ["corroder"],
    faceup: ["rosetta-2-0"],
    fresh: true,
  });
  const s = rigged.s;
  const g = rigged.down[0]!;
  as(r, s, "G", g);
  const use: Action = {
    type: "use_paid_ability",
    cardId: rigged.faceup[0]!,
    abilityId: "rosetta-2-0-search",
  };
  const [legal, after] = costPaidWith(s, use, g);
  r.fact("legal(use)", legal, "use");
  r.snap("use", after);
};

/**
 * Rosetta 2.0, b. The Runner's turn 1: Rosetta 2.0 and Corroder (P)
 * faceup, no Hunting Grounds; the stack Imp and Sure Gamble. The Runner's
 * turn 2, 4 clicks: Rosetta 2.0's ability, removing P ([use]).
 */
const rosettaB: Driver = (r) => {
  const rigged = rig({
    faceup: ["rosetta-2-0", "corroder"],
    stack: ["imp", "sure-gamble"],
    fresh: true,
  });
  const s = rigged.s;
  const p = rigged.faceup[1]!;
  as(r, s, "P", p);
  const use: Action = {
    type: "use_paid_ability",
    cardId: rigged.faceup[0]!,
    abilityId: "rosetta-2-0-search",
  };
  const [legal, after] = costPaidWith(s, use, p);
  r.fact("legal(use)", legal, "use");
  r.snap("use", after);
};

/**
 * Surge. The Runner's turn 1: Datasucker faceup, no Hunting Grounds,
 * Apocalypse and Surge kept. The Runner's turn 2 (5 clicks, set directly):
 * successful runs on HQ ([hq-run]), R&D and Archives ([other-runs]),
 * Apocalypse ([apocalypse]), then Surge is tried ([surge]).
 */
const surge: Driver = (r) => {
  const rigged = rig({
    faceup: ["datasucker"],
    grip: ["apocalypse", "surge"],
    hq: Array<string>(4).fill("hedge-fund"),
    rd: Array<string>(10).fill("hedge-fund"),
    fresh: true,
  });
  let s = rigged.s;
  const sucker = rigged.faceup[0]!;
  const [apocalypse, surgeId] = rigged.grip as [string, string];
  as(r, s, "Datasucker", sucker);
  // Set directly: a fifth click, so that three runs, Apocalypse and Surge
  // fit in one turn as the position says.
  s.runner.clicks = 5;
  const run = (x: GameState, serverId: string) =>
    go(act(x, { type: "basic_run", serverId } as Action), {
      stop: atRunnerAction,
      answers: ["decline"],
    });
  s = r.snap("hq-run", run(s, "hq"));
  s = run(s, "rd");
  s = r.snap("other-runs", run(s, "archives"));
  debug(`Datasucker counters ${s.cards[sucker]?.virusCounters}`);
  const [, played] = tryAct(s, { type: "play_event", cardId: apocalypse });
  s = r.snap("apocalypse", toAction(settle(played)));
  debug(
    `before Surge: ${s.timingKey}, clicks ${s.runner.clicks}, credits ${s.runner.credits}, Surge ${s.cards[surgeId]?.zone}`,
  );
  const [legal, surged] = tryAct(s, { type: "play_event", cardId: surgeId });
  r.fact("legal(surge)", legal, "surge");
  r.snap("surge", settle(surged, [sucker]));
};

export const drivers: Record<string, Driver> = {
  "8.1.4a-spy-camera": spyCamera,
  "8.1.4a-khusyuk": khusyuk,
  "8.1.4a-ramujan-reliant": ramujan,
  "8.1.4a-paules-cafe": paulesCafe,
  "8.1.4a-calling-in-favors": callingInFavors,
  "8.1.4a-mars-for-martians": marsForMartians,
  "8.1.4a-unity": unity,
  "8.1.4a-capstone": capstone,
  "8.1.4a-populist-rally": populistRally,
  "8.1.4a-world-tree": worldTree,
  "8.1.4a-independent-thinking": independentThinking,
  "8.1.4a-knickknack-obrian": knickknack,
  "8.1.4a-biased-reporting": biasedReporting,
  "8.1.4a-bulwark": bulwark,
  "8.1.4a-ip-block": ipBlock,
  "8.1.4a-financial-collapse": financialCollapse,
  "1.14.5-shattered-remains": shatteredRemains,
  "8.1.4a-kamali-1-0": kamali,
  "8.1.4a-corporate-town": corporateTown,
  "8.1.4a-dadiana-chacon": dadiana,
  "8.1.4a-snatch-and-grab": snatchAndGrab,
  "8.1.4a-councilman": councilman,
  "8.1.4a-e3-feedback-implants": e3,
  "8.1.4a-ixodidae": ixodidae,
  "8.1.4a-paige-piper": paigePiper,
  "8.1.4a-gamedragon-pro#a": gamedragonA,
  "8.1.4a-gamedragon-pro#b": gamedragonB,
  "9.3.7c-takobi": takobi,
  "1.16.10b-scavenge#a": costEvent({
    event: "scavenge",
    grip: ["corroder"],
  }),
  "1.16.10b-scavenge#b": costEvent({
    event: "scavenge",
    down: "corroder",
    grip: ["corroder"],
    placeholder: "G",
  }),
  "1.16.10b-the-price-of-freedom": costEvent({
    event: "the-price-of-freedom",
    down: "kati-jones",
    placeholder: "N",
  }),
  "1.16.10b-trade-in": costEvent({
    event: "trade-in",
    stack: ["akamatsu-mem-chip"],
    credits: 5,
  }),
  "1.16.1-rosetta-2-0#a": rosettaA,
  "1.16.1-rosetta-2-0#b": rosettaB,
  "1.15.2b-surge": surge,
};
