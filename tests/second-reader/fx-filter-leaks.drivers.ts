/**
 * Second reader, FX-filter-leaks: one driver per case in
 * `fx-filter-leaks.json`. Fear the Masses, Paige Piper, Tech Startup and
 * Emergent Creativity with a grip, stack or R&D that holds a card their
 * filter finds, or none; Brahman, Sherlock 2.0, Lycan, Lancelot, Wendigo,
 * NEXT Gold and Intake choosing an installed program while Apex: Invasive
 * Predator has a card installed facedown. A driver builds the position by
 * legal moves (tests/helpers/game.ts, as the `tests/state/visibility/`
 * files of these cards do), plays the listed steps and reports. It does not
 * say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `corp.rd`, `runner.stack`: the number of cards in R&D and the stack.
 * - `stackTop`, `stackBottom`: the title of the top and bottom card of the
 *   stack.
 * - `accessed`: the titles of the cards accessed since the play step (the
 *   `access_card` events, not the text log).
 * - `legal(<step>)`: at a choice, whether the chooser is offered the card
 *   the step names and the engine takes that answer; at Paige Piper's
 *   question, whether it offers to search; for Wendigo's `use`, whether the
 *   Runner may use a paid ability of Corroder.
 * - `chooser(<step>)`: who is asked at the choice the step answers.
 * - `view.names(<seat>,<card>)`: the seat's view (`getPublicView`, seat refs
 *   read back as engine ids) names the card's title after any step up to
 *   this one, or at a choice opened on the way.
 * - `sameView(<seat>)`: in the two variants the case compares, after each
 *   step up to this one, the seat's whole view is the same text, an open
 *   choice's options taken in no particular order. The cards that differ
 *   are dealt with the same ids.
 *
 * In a case where Corroder is also installed, a step that "tries to choose
 * the facedown card" asks the engine on a copy, and play goes on from the
 * open choice; where the facedown card is the only one, the answer is
 * given when the engine takes it, and the effect finishes. Where no choice
 * opens at all, `legal(pick-facedown)` is true when the effect moved the
 * facedown card out of the rig by itself (the engine chose it).
 *
 * Sherlock 2.0's and Intake's traces resolve with no boost window in the
 * pinned engine (both players spend 0, as the steps say), so Sherlock's
 * second subroutine resolves inside the action that answers the first.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { Viewer } from "../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { putCard, setZone } from "../helpers/setup.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
} from "../rulings/rulings-helpers.js";
import { Report, accepts, offered } from "./harness.js";
import {
  accessMark,
  accessedAfter,
  go,
  passedIce,
  settleTrace,
} from "./driving.js";
import type { Driver } from "./driving.js";

const SEATS: Viewer[] = ["corp", "runner", "spectator"];

/** What one position gives: the states after each step, in order. */
type Played = {
  r: Report;
  /** Each state the steps stop in; the last one of a step is its state. */
  trail: Array<[string, GameState]>;
};

function played(): Played {
  return { r: new Report(), trail: [] };
}

/** Name a card for the comparison by its title. */
function remember(p: Played, s: GameState, id: string): string {
  const title = s.cards[id]!.title;
  if (!p.r.ids.has(title)) p.r.ids.set(title, id);
  return id;
}

/** Answer the open choice with its first option `fits` takes. */
function choose(
  s: GameState,
  fits: (id: string, label: string) => boolean,
  what: string,
): GameState {
  const option = s.pendingChoice?.options.find((o) =>
    fits(o.id, o.label ?? ""),
  );
  if (!option) {
    throw new Error(
      `no option for ${what} at ${s.timingKey}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(" | ")}`,
    );
  }
  return must(s, { type: "choose_option", optionId: option.id });
}

/** The open choice's option naming `cardId`, as its chooser sees it. */
function optionFor(s: GameState, cardId: string): string | undefined {
  const choice = s.pendingChoice;
  if (!choice) return undefined;
  return engineIdView(s, choice.chooser).pendingChoice?.options.find((o) =>
    o.id.includes(cardId),
  )?.id;
}

/** Whether the open choice offers `cardId` and the engine takes it. */
function legalPick(s: GameState, cardId: string): boolean {
  const id = optionFor(s, cardId);
  return (
    id !== undefined && accepts(s, { type: "choose_option", optionId: id })
  );
}

/** Take a credit with each click the active player has left. */
function spendAllClicks(s: GameState): GameState {
  const side = s.activeSide;
  while (s[side].clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

// --- Fear the Masses ------------------------------------------------------

const FTM = "fear-the-masses-1";

// The Runner's action, 4 clicks, 5 credits; R&D of 5 Hedge Fund; HQ with no
// ice. `other` is the grip's second card (`grip-2`), null for none; with
// `reveal` the Runner reveals it.
function fear(other: string | null, reveal: boolean): Played {
  const p = played();
  let s = newGame({ grip: ["fear-the-masses"] });
  const grip = [FTM];
  if (other) grip.push(putCard(s, other, "runner:grip", { id: "grip-2" }).id);
  setZone(s, "runner:grip", grip);
  const rd = [1, 2, 3, 4, 5].map(
    (n) => putCard(s, "hedge-fund", "corp:rd", { id: `rd-${n}` }).id,
  );
  setZone(s, "corp:rd", rd);
  s = toRunnerAction(s);
  remember(p, s, FTM);
  if (other) remember(p, s, "grip-2");
  s.runner.credits = 5;
  s = act(s, { type: "play_event", cardId: FTM, serverId: "hq" });
  const mark = accessMark(s);
  p.trail.push(["play", s]);
  s = passRun(s);
  p.trail.push(["open", s]);
  for (let i = 0; i < 10 && (s.pendingChoice || s.run); i++) {
    if (!s.pendingChoice) {
      s = passRun(s);
      continue;
    }
    p.trail.push(["resolve", s]);
    const revealIt = reveal && optionFor(s, "grip-2");
    s = revealIt
      ? choose(s, (id) => id.includes("grip-2"), "reveal grip-2")
      : choose(
          s,
          (id) => !id.includes("grip-2") && !id.includes(FTM),
          "reveal nothing",
        );
  }
  s = toRunnerAction(s);
  p.trail.push(["resolve", s]);
  p.trail.push(["after", s]);
  p.r.fact("accessed", accessedAfter(s, mark), "resolve");
  return p;
}

// --- Paige Piper ----------------------------------------------------------

const PAIGE = "paige-piper-1";
const CORRODER = "corroder-1";

// Paige Piper installed on turn 1; turn 2, the Runner's action, nothing
// installed this turn. Grip: Corroder. Stack of 6: Corroder at 2 and 4 when
// `corroders`, else Sure Gamble. With `find` the Runner finds every
// Corroder offered.
function paige(corroders: boolean, find: boolean): Played {
  const p = played();
  let s = newGame({ grip: ["paige-piper", "corroder"] });
  const stack = [1, 2, 3, 4, 5, 6].map(
    (n) =>
      putCard(
        s,
        corroders && (n === 2 || n === 4) ? "corroder" : "sure-gamble",
        "runner:stack",
        { id: `stack-${n}` },
      ).id,
  );
  setZone(s, "runner:grip", [PAIGE, CORRODER]);
  setZone(s, "runner:stack", stack);
  s = toRunnerAction(s);
  s = runnerInstall(s, PAIGE);
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = toRunnerAction(endTurn(endTurn(s)));
  remember(p, s, PAIGE);
  remember(p, s, CORRODER);
  s.runner.credits = Math.max(s.runner.credits, 2);
  s = runnerInstall(s, CORRODER);
  p.trail.push(["install", s]);
  const search = s.pendingChoice?.options.find((o) => o.id === "accept");
  p.r.fact(
    "legal(search)",
    s.pendingChoice?.sourceId === PAIGE &&
      Boolean(search) &&
      accepts(s, { type: "choose_option", optionId: "accept" }),
    "install",
  );
  s = choose(s, (id) => id === "accept", "search");
  p.trail.push(["open", s]);
  for (let i = 0; i < 10 && s.pendingChoice?.sourceId === PAIGE; i++) {
    const wanted = find
      ? ["stack-2", "stack-4"].find((id) => optionFor(s, id))
      : undefined;
    s = wanted
      ? choose(s, (id) => id.includes(wanted), `find ${wanted}`)
      : choose(s, (id) => !/stack-\d/.test(id), "find nothing");
  }
  s = toRunnerAction(s);
  p.trail.push(["search", s]);
  p.trail.push(["after", s]);
  return p;
}

// --- Tech Startup ---------------------------------------------------------

const STARTUP = "tech-startup-1";
const PAD = "rd-3";

// Tech Startup rezzed in a remote; R&D of 5, `rd-3` PAD Campaign when
// `asset`, else Hedge Fund; the Corp's turn 2 begins with Tech Startup's
// question open. With `find` the Corp finds PAD Campaign when offered.
function startup(asset: boolean, find: boolean): Played {
  const p = played();
  let s = newGame({ hq: ["tech-startup"] });
  const rd = [1, 2, 3, 4, 5].map(
    (n) =>
      putCard(s, asset && n === 3 ? "pad-campaign" : "hedge-fund", "corp:rd", {
        id: `rd-${n}`,
      }).id,
  );
  setZone(s, "corp:rd", rd);
  s = corpInstall(s, STARTUP, "new");
  s = rez(s, STARTUP);
  s = endTurn(s);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, atCorpAction);
  if (s.pendingChoice?.sourceId !== STARTUP) {
    throw new Error(`Tech Startup asked nothing at ${s.timingKey}`);
  }
  remember(p, s, STARTUP);
  if (asset) remember(p, s, PAD);
  p.trail.push(["begin", s]);
  s = choose(s, (id) => id === "accept", "trash Tech Startup");
  p.trail.push(["trash", s]);
  p.trail.push(["open", s]);
  for (let i = 0; i < 10 && s.pendingChoice?.sourceId === STARTUP; i++) {
    s =
      find && optionFor(s, PAD)
        ? choose(s, (id) => id.includes(PAD), "find PAD Campaign")
        : choose(s, (id) => !/rd-\d/.test(id), "find nothing");
  }
  // Read before the mandatory draw: no further step is taken.
  p.trail.push(["search", s]);
  p.trail.push(["after", s]);
  return p;
}

// --- Emergent Creativity --------------------------------------------------

const EC = "emergent-creativity-1";
const GORDIAN = "gordian-blade-1";

// The Runner's action, 4 clicks, 10 credits. Grip: Emergent Creativity and
// `other` (`grip-2`). Stack: Sure Gamble, Gordian Blade, Sure Gamble. With
// `trash` the Runner trashes `grip-2`.
function emergent(other: string, trash: boolean): Played {
  const p = played();
  let s = newGame({ grip: ["emergent-creativity"] });
  putCard(s, other, "runner:grip", { id: "grip-2" });
  const stack = [
    putCard(s, "sure-gamble", "runner:stack", { id: "stack-1" }).id,
    putCard(s, "gordian-blade", "runner:stack", { id: GORDIAN }).id,
    putCard(s, "sure-gamble", "runner:stack", { id: "stack-3" }).id,
  ];
  setZone(s, "runner:grip", [EC, "grip-2"]);
  setZone(s, "runner:stack", stack);
  s = toRunnerAction(s);
  remember(p, s, EC);
  remember(p, s, "grip-2");
  remember(p, s, GORDIAN);
  s.runner.credits = 10;
  s = play(s, EC);
  const only = s.pendingChoice?.options ?? [];
  if (only.length === 1 && only[0]!.id === "begin") {
    s = choose(s, (id) => id === "begin", "begin");
  }
  p.trail.push(["play", s]);
  p.trail.push(["open", s]);
  if (trash) s = choose(s, (id) => id.includes("grip-2"), "trash grip-2");
  if (s.pendingChoice && !optionFor(s, GORDIAN)) {
    s = choose(
      s,
      (id) => !id.includes("grip-2") && !/stack-\d/.test(id),
      "trash no more",
    );
  }
  p.trail.push(["trash", s]);
  p.trail.push(["after", s]);
  s = choose(s, (id) => id.includes(GORDIAN), "find Gordian Blade");
  s = toRunnerAction(s);
  p.trail.push(["install", s]);
  return p;
}

// --- Apex: a card installed facedown -------------------------------------

const APEX = "apex-invasive-predator";

/** From the Corp's action, play on to the Runner's turn-begin question from Apex. */
function toApex(s: GameState): GameState {
  s = drive(spendAllClicks(s), atRunnerAction);
  if (s.pendingChoice?.sourceId !== s.runner.identityId) {
    throw new Error(`Apex asked nothing at ${s.timingKey}`);
  }
  return s;
}

/** Answer Apex: install `cardId` from the grip facedown. */
function apexInstalls(s: GameState, cardId: string): GameState {
  s = act(s, { type: "choose_option", optionId: "accept" });
  const option = optionFor(s, cardId);
  if (!option) throw new Error(`Apex does not offer ${cardId}`);
  s = act(s, { type: "choose_option", optionId: option });
  if (s.cards[cardId]?.zone !== "runner:installed" || s.cards[cardId]?.faceup) {
    throw new Error(`${cardId} was not installed facedown`);
  }
  return s;
}

// Brahman installed faceup on turn 1; on turn 2 Apex installs Corroder
// facedown. Enigma protects HQ; the Runner runs HQ, the Corp rezzes Enigma,
// and Brahman breaks both subroutines.
function brahman(): Played {
  const p = played();
  const BRAHMAN = "brahman-1";
  let s = newGame({
    hq: ["enigma"],
    grip: ["brahman", "corroder"],
    runnerIdentity: APEX,
  });
  setZone(s, "runner:grip", [BRAHMAN, CORRODER]);
  s = corpInstall(s, "enigma-1", { ice: "hq" });
  s = toApex(s);
  s = act(s, { type: "choose_option", optionId: "decline" });
  s = runnerInstall(s, BRAHMAN);
  s = drive(spendAllClicks(s), atCorpAction);
  s = toRunnerAction(apexInstalls(toApex(s), CORRODER));
  for (const id of [BRAHMAN, s.runner.identityId, CORRODER, "enigma-1"]) {
    remember(p, s, id);
  }
  s.runner.credits = Math.max(s.runner.credits, 1);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
  p.trail.push(["run", s]);
  for (const subIndex of [0, 1]) {
    const action: Action = {
      type: "break_subroutine",
      breakerId: BRAHMAN,
      subIndex,
    };
    const listed = legalActions(s).some(
      (a) =>
        a.type === "break_subroutine" &&
        a.breakerId === BRAHMAN &&
        a.subIndex === subIndex,
    );
    if (listed) s = act(s, action);
  }
  p.trail.push(["break", s]);
  s = passRun(s);
  p.trail.push(["pick-facedown", s]);
  p.r.fact("legal(pick-facedown)", legalPick(s, CORRODER), "pick-facedown");
  p.r.fact(
    "chooser(pick-brahman)",
    s.pendingChoice?.chooser ?? "none",
    "pick-brahman",
  );
  p.r.fact("legal(pick-brahman)", legalPick(s, BRAHMAN), "pick-brahman");
  const option = optionFor(s, BRAHMAN);
  if (option) s = must(s, { type: "choose_option", optionId: option });
  p.trail.push(["pick-brahman", s]);
  return p;
}

/**
 * Turn 1: the Corp installs `defId` protecting HQ (Intake: in a new remote,
 * rezzed). Apex installs Gordian Blade facedown; with `corroder` the Runner
 * installs Corroder faceup, else Corroder leaves the game. Grip: 2 Sure
 * Gamble (Intake: empty). The Runner has 5 credits, the Corp 10, the stack
 * 5 Sure Gamble. The Runner runs HQ and the Corp rezzes the ice on approach
 * (Intake: the Runner runs Intake's server), to the encounter (Intake: the
 * breach).
 */
function setUpChooser(p: Played, defId: string, corroder: boolean): GameState {
  const intake = defId === "intake";
  let s = newGame({
    hq: [defId],
    grip: ["corroder", "gordian-blade", "sure-gamble", "sure-gamble"],
    runnerIdentity: APEX,
  });
  setZone(s, "runner:grip", [
    CORRODER,
    GORDIAN,
    "sure-gamble-1",
    "sure-gamble-2",
  ]);
  const stack = [1, 2, 3, 4, 5].map(
    (n) => putCard(s, "sure-gamble", "runner:stack", { id: `stack-${n}` }).id,
  );
  setZone(s, "runner:stack", stack);
  const card = `${defId}-1`;
  s = corpInstall(s, card, intake ? "new" : { ice: "hq" });
  if (intake) s = rez(s, card);
  s = apexInstalls(toApex(s), GORDIAN);
  if (corroder) s = runnerInstall(s, CORRODER);
  else setZone(s, "runner:grip", ["sure-gamble-1", "sure-gamble-2"]);
  if (intake) setZone(s, "runner:grip", []);
  s = toRunnerAction(s);
  for (const id of [card, s.runner.identityId, GORDIAN]) remember(p, s, id);
  if (corroder) remember(p, s, CORRODER);
  if (defId === "next-gold") remember(p, s, "sure-gamble-1");
  s.runner.credits = 5;
  s.runner.tags = 0;
  s.corp.credits = 10;
  s = intake
    ? startRun(s, serverOf(s, card), "breach", null)
    : startRun(s, "hq", "encounter_ice", 0, { rez: [card] });
  return s;
}

/** Play on with no break and no answer until a choice opens, a trace opens, or the run ends. */
function toChoice(s: GameState): GameState {
  return go(s, settled);
}

/** Answer the open choice for the facedown card when the engine takes it, else with its first option. */
function tryFacedown(s: GameState): GameState {
  const option = optionFor(s, GORDIAN);
  if (option && legalPick(s, GORDIAN)) {
    return must(s, { type: "choose_option", optionId: option });
  }
  const first = s.pendingChoice?.options[0];
  return first ? must(s, { type: "choose_option", optionId: first.id }) : s;
}

/**
 * Where an effect has finished: the next choice or trace, the window after
 * the encounter, or the end of the run.
 */
function settled(s: GameState): boolean {
  return Boolean(s.pendingChoice || s.trace) || passedIce(s) || !s.run;
}

// Sherlock 2.0, Lycan, Lancelot, Wendigo, NEXT Gold or Intake chooses an
// installed program; Gordian Blade is installed facedown, and with
// `corroder` Corroder faceup.
function chooser(defId: string, corroder: boolean): Played {
  const p = played();
  let s = setUpChooser(p, defId, corroder);
  const traced = defId === "sherlock-2-0" || defId === "intake";
  if (defId === "intake") s = toChoice(s);
  p.trail.push(["run", s]);
  if (defId === "lancelot" && s.pendingChoice) {
    // Lancelot's encounter ability: HQ holds no grail ice to reveal.
    s = choose(s, (id) => !/-\d+$/.test(id), "reveal nothing");
  }
  s = toChoice(s);
  if (defId === "next-gold") p.trail.push(["net", s]);
  if (traced) {
    s = toChoice(settleTrace(s));
    p.trail.push([defId === "intake" ? "trace" : "trace1", s]);
  }
  p.trail.push(["pick-facedown", s]);
  // With no choice open the effect has finished: the engine took the
  // facedown card itself when it is no longer installed.
  p.r.fact(
    "legal(pick-facedown)",
    s.pendingChoice
      ? legalPick(s, GORDIAN)
      : s.cards[GORDIAN]?.zone !== "runner:installed",
    "pick-facedown",
  );
  if (!corroder) {
    s = tryFacedown(s);
    p.trail.push(["pick-facedown", s]);
    return p;
  }
  p.r.fact(
    "chooser(pick-corroder)",
    s.pendingChoice?.chooser ?? "none",
    "pick-corroder",
  );
  p.r.fact("legal(pick-corroder)", legalPick(s, CORRODER), "pick-corroder");
  const option = optionFor(s, CORRODER);
  if (option) s = must(s, { type: "choose_option", optionId: option });
  p.trail.push(["pick-corroder", s]);
  if (defId === "sherlock-2-0") {
    // The second subroutine's trace, then the third subroutine.
    s = toChoice(s);
    for (let i = 0; i < 6 && s.run && (s.trace || s.pendingChoice); i++) {
      s = s.trace ? settleTrace(s) : tryFacedown(s);
      p.trail.push(["rest", s]);
      if (passedIce(s)) break;
      if (!s.pendingChoice && !s.trace) s = go(s, settled);
    }
    p.trail.push(["rest", s]);
  }
  if (defId === "wendigo") {
    for (let i = 0; i < 40 && !passedIce(s); i++) {
      s = s.pendingChoice ? tryFacedown(s) : go(s, settled);
    }
    p.trail.push(["use", s]);
    const strength = offered(s, "use_paid_ability", CORRODER);
    p.r.fact(
      "legal(use)",
      strength.some((a) => accepts(s, a)),
      "use",
    );
  }
  return p;
}

// --- The cases ------------------------------------------------------------

const CASES: Record<string, () => Played> = {
  "10.2.2-fear-the-masses#a": () => fear("fear-the-masses", true),
  "10.2.2-fear-the-masses#b": () => fear("sure-gamble", false),
  "10.2.2-fear-the-masses#c": () => fear(null, false),
  "10.2.2-fear-the-masses#view-corp": () => fear("fear-the-masses", true),
  "10.2.2-fear-the-masses#view-spectator": () => fear("fear-the-masses", true),
  "8.7.2e-paige-piper#a": () => paige(true, true),
  "8.7.2e-paige-piper#b": () => paige(false, true),
  "8.7.2e-paige-piper#c": () => paige(true, false),
  "8.7.2e-paige-piper#view-corp": () => paige(true, true),
  "8.7.2e-paige-piper#view-corp-declined": () => paige(false, true),
  "8.7.2e-paige-piper#view-spectator": () => paige(true, true),
  "8.7.2e-tech-startup#a": () => startup(true, true),
  "8.7.2e-tech-startup#b": () => startup(false, true),
  "8.7.2e-tech-startup#c": () => startup(true, false),
  "8.7.2e-tech-startup#view-runner": () => startup(true, true),
  "8.7.2e-tech-startup#view-runner-declined": () => startup(false, true),
  "8.7.2e-tech-startup#view-spectator": () => startup(true, true),
  "10.2.2-emergent-creativity#a": () => emergent("corroder", true),
  "10.2.2-emergent-creativity#b": () => emergent("sure-gamble", false),
  "10.2.2-emergent-creativity#view-corp": () => emergent("corroder", true),
  "10.2.2-emergent-creativity#view-spectator": () => emergent("corroder", true),
  "8.1.4a-brahman": () => brahman(),
  "8.1.4a-sherlock-2-0#a": () => chooser("sherlock-2-0", true),
  "8.1.4a-sherlock-2-0#b": () => chooser("sherlock-2-0", false),
  "8.1.4a-lycan#a": () => chooser("lycan", true),
  "8.1.4a-lycan#b": () => chooser("lycan", false),
  "8.1.4a-lancelot#a": () => chooser("lancelot", true),
  "8.1.4a-lancelot#b": () => chooser("lancelot", false),
  "8.1.4a-wendigo#a": () => chooser("wendigo", true),
  "8.1.4a-wendigo#b": () => chooser("wendigo", false),
  "8.1.4a-next-gold#a": () => chooser("next-gold", true),
  "8.1.4a-next-gold#b": () => chooser("next-gold", false),
  "8.1.4a-intake#a": () => chooser("intake", true),
  "8.1.4a-intake#b": () => chooser("intake", false),
};

/**
 * The view cases: the seat compared and the other variant, played with its
 * own steps. The case's own position (in `CASES`) is the first variant.
 */
const TWINS: Record<string, { seat: Viewer; twin: () => Played }> = {
  "10.2.2-fear-the-masses#view-corp": {
    seat: "corp",
    twin: () => fear("sure-gamble", false),
  },
  "10.2.2-fear-the-masses#view-spectator": {
    seat: "spectator",
    twin: () => fear("sure-gamble", false),
  },
  "8.7.2e-paige-piper#view-corp": {
    seat: "corp",
    twin: () => paige(false, true),
  },
  "8.7.2e-paige-piper#view-corp-declined": {
    seat: "corp",
    twin: () => paige(true, false),
  },
  "8.7.2e-paige-piper#view-spectator": {
    seat: "spectator",
    twin: () => paige(false, true),
  },
  "8.7.2e-tech-startup#view-runner": {
    seat: "runner",
    twin: () => startup(false, true),
  },
  "8.7.2e-tech-startup#view-runner-declined": {
    seat: "runner",
    twin: () => startup(true, false),
  },
  "8.7.2e-tech-startup#view-spectator": {
    seat: "spectator",
    twin: () => startup(false, true),
  },
  "10.2.2-emergent-creativity#view-corp": {
    seat: "corp",
    twin: () => emergent("sure-gamble", false),
  },
  "10.2.2-emergent-creativity#view-spectator": {
    seat: "spectator",
    twin: () => emergent("sure-gamble", false),
  },
};

/** A seat's whole view as text, an open choice's options in no particular order. */
function viewText(s: GameState, seat: Viewer): string {
  const view = engineIdView(s, seat);
  const choice = view.pendingChoice;
  return JSON.stringify({
    ...view,
    pendingChoice: choice
      ? {
          ...choice,
          options: choice.options.map((o) => JSON.stringify(o)).sort(),
        }
      : null,
  });
}

/** The last state of each step, in the order the steps were first reached. */
function lastOfEach(trail: Array<[string, GameState]>): Map<string, GameState> {
  const last = new Map<string, GameState>();
  for (const [step, s] of trail) last.set(step, s);
  return last;
}

function report(caseId: string, p: Played): void {
  const { r } = p;
  const last = lastOfEach(p.trail);
  for (const [step, s] of last) {
    r.snap(step, s);
    r.fact("corp.rd", s.corp.deck.length, step);
    r.fact("runner.stack", s.runner.deck.length, step);
    const top = s.runner.deck[0];
    const bottom = s.runner.deck.at(-1);
    r.fact("stackTop", top ? s.cards[top]?.title : null, step);
    r.fact("stackBottom", bottom ? s.cards[bottom]?.title : null, step);
    // Every state up to this step's last one.
    const end =
      p.trail.length - [...p.trail].reverse().findIndex(([at]) => at === step);
    const upTo = p.trail.slice(0, end);
    for (const seat of SEATS) {
      const texts = upTo.map(([, x]) => JSON.stringify(engineIdView(x, seat)));
      for (const title of r.ids.keys()) {
        r.fact(
          `view.names(${seat},${title})`,
          texts.some((t) => t.includes(title)),
          step,
        );
      }
    }
  }
  const twin = TWINS[caseId];
  if (!twin) return;
  const other = lastOfEach(twin.twin().trail);
  let same = true;
  for (const [step, s] of last) {
    const o = other.get(step);
    same =
      same && Boolean(o) && viewText(s, twin.seat) === viewText(o!, twin.seat);
    r.fact(`sameView(${twin.seat})`, same, step);
  }
}

function driver(caseId: string): Driver {
  return (r) => {
    const p = CASES[caseId]!();
    // The position's own Report holds the ids by title; hand them on.
    for (const [title, id] of p.r.ids) r.ids.set(title, id);
    for (const title of p.r.duplicates) r.duplicates.add(title);
    for (const [key, value] of p.r.facts) r.facts.set(key, value);
    report(caseId, { ...p, r });
  };
}

/** For debugging: each case's trail. */

export const drivers: Record<string, Driver> = Object.fromEntries(
  Object.keys(CASES).map((id) => [id, driver(id)]),
);
