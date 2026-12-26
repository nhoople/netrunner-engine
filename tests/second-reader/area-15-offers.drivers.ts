/**
 * Second reader, area 15: the cases of `area-15.json` about an offer or a
 * choice answered while an access or a turn's last action resolves, and what
 * the game does next. One driver per case. A driver builds the position by
 * legal moves (tests/helpers/game.ts, tests/helpers/walk.ts), sets only pools
 * and the cards a zone starts the step with, plays the listed steps and
 * reports. It does not say what should happen. Where the engine never offers
 * a step, or leaves no player a move, it reports the state as it stands.
 *
 * The batch's own keys (each explained in its `why`):
 * - `chooser(<step>)`: the player the game waits on for a decision, or
 *   "nobody" when it waits on none.
 * - `legal(<step>)`: whether the engine lists the step and accepts it. For an
 *   answer, whether the open question has it. For `another-action`, whether
 *   it does so at any point before the turn passes.
 * - `accessed`: the titles accessed since the breach began, in order.
 * - `turn`, `phase`: whose turn it is, and the turn's phase.
 * - `runner.maxHandSize`, `corp.rd`, `corp.archivesFacedown`: the Runner's
 *   maximum hand size, the cards in R&D, the facedown cards in Archives.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState } from "../../src/index.js";
import { legalActions } from "../../src/index.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import type { Deal } from "../helpers/game.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { putCard, setZone } from "../helpers/setup.js";
import { step, walk } from "../helpers/walk.js";
import type { Driver } from "./driving.js";
import { accessedAfter, accessMark } from "./driving.js";
import type { Report } from "./harness.js";
import { accepts, hasOption, offered } from "./harness.js";

type Side = "corp" | "runner";
const CHRONOS = "chronos-protocol-selective-mind-mapping";
const GRIP = ["sure-gamble", "diesel", "easy-mark"];
const GAIN: Action = { type: "basic_gain_credit" };

/** The position the case names is the one built, or the driver stops. */
function position(ok: boolean, what: string): void {
  if (!ok) throw new Error(`the position is off: ${what}`);
}

/** A new game with decks deep enough for the turns played, and an identity that does nothing here. */
const game = (cards: Deal): GameState =>
  newGame({
    corpIdentity: "the-outfit-family-owned-and-operated",
    rd: Array<string>(14).fill("ice-wall"),
    stack: Array<string>(14).fill("sure-gamble"),
    ...cards,
  });

/** `zone` holds exactly the new cards `defIds`, whose ids are returned. */
function holdExactly(
  s: GameState,
  zone: ZoneId,
  defIds: readonly string[],
): string[] {
  const ids = defIds.map((d) => putCard(s, d, zone).id);
  setZone(s, zone, ids);
  return ids;
}

const stuck = (s: GameState): boolean => legalActions(s).length === 0;

const legal = (s: GameState, action: Action): boolean =>
  offered(s, action.type).length > 0 && accepts(s, action);

/** The player the game waits on for a decision, if it waits on one. */
function chooser(s: GameState): string {
  if (s.pendingChoice) return s.pendingChoice.chooser;
  if (offered(s, "resolve_sabotage").length > 0) return "corp";
  const prevents =
    offered(s, "accept_damage").length + offered(s, "accept_tags").length;
  return prevents > 0 ? "runner" : "nobody";
}

/** Report who is asked for the answer `label` of the step `name`, and whether it is open. */
function asks(
  r: Report,
  s: GameState,
  name: string,
  label: string,
  at: string,
): void {
  r.fact(`chooser(${name})`, chooser(s), at);
  r.fact(`legal(${name})`, hasOption(s, label), at);
}

const answer = (s: GameState, label: string): GameState =>
  step(s, optionFor(s, label));

/** `side`'s next action with 1 click left, the others spent for credits. */
function lastClick(s: GameState, side: Side): GameState {
  const toAction = side === "corp" ? toCorpAction : toRunnerAction;
  s = toAction(s);
  while (s[side].clicks > 1) s = toAction(act(s, GAIN));
  position(s[side].clicks === 1, "1 click left");
  return s;
}

/** The steps "next", "leave" and "runner-action": the breach goes on to `second`. */
function breachGoesOn(
  r: Report,
  s: GameState,
  mark: number,
  second: string,
): void {
  s = walk(s, (x) => !x.run || x.run.accessingCardId === second || stuck(x));
  r.fact("legal(next)", s.run?.accessingCardId === second, "next");
  r.fact("accessed", accessedAfter(s, mark), "next");
  r.snap("next", s);
  s = r.snap(
    "leave",
    walk(s, (x) => !x.run || stuck(x)),
  );
  takeCredit(
    r,
    walk(s, (x) => x.timingKey === "runner.takeAction" || stuck(x)),
    "runner-action",
  );
}

/** The step `name`: the basic action to gain 1 credit. */
function takeCredit(r: Report, s: GameState, name: string): void {
  const may = legal(s, GAIN);
  r.fact(`legal(${name})`, may, name);
  r.snap(name, may ? step(s, GAIN) : s);
}

const phase = (s: GameState): string => {
  const at = s.timingKey.split(".")[1]!;
  if (/discard|turnEnds|turnComplete/i.test(at)) return "discard";
  return /action|clicks$/i.test(at) && at !== "gainClicks" ? "action" : "draw";
};

/**
 * The steps "another-action", "pass" and the other player's action: `more`
 * are the moves the player tries with no click left.
 */
function turnPasses(
  r: Report,
  s: GameState,
  side: Side,
  more: readonly Action[] = [GAIN],
): void {
  const other = side === "corp" ? "runner" : "corp";
  r.snap("another-action", s);
  let another = false;
  s = walk(s, (x) => x.timingKey === `${other}.takeAction` || stuck(x), {
    record: (x) => {
      if (x.activeSide === side) another ||= more.some((a) => legal(x, a));
    },
  });
  r.fact("legal(another-action)", another, "another-action");
  r.fact("turn", s.activeSide, "pass");
  r.fact("phase", phase(s), "pass");
  r.snap("pass", s);
  takeCredit(r, s, `${other}-action`);
}

/** `first` and `second` in the root of a new remote server. */
function twoInRoot(s: GameState, first: string, second: string): GameState {
  s = corpInstall(s, first, "new");
  return corpInstall(s, second, { root: serverOf(s, first) });
}

/** The Runner's first click runs `first`'s server and they access `first`. */
function accessFirst(s: GameState, first: string) {
  position(s.runner.clicks === 4, "the Runner's first click");
  s.runner.credits = 10;
  s.corp.credits = 5;
  s = startRun(s, serverOf(s, first), "breach", null);
  position(s.runner.clicks === 3, "3 clicks left");
  const mark = accessMark(s);
  return { s: step(s, { type: "access_card", cardId: first }), mark };
}

const overseer =
  (pays: boolean): Driver =>
  (r) => {
    r.ids.set("PAD Campaign", "pad-campaign-1");
    r.ids.set("Overseer Matrix", "overseer-matrix-1");
    let s = game({ hq: ["overseer-matrix", "pad-campaign"] });
    s = twoInRoot(s, "overseer-matrix-1", "pad-campaign-1");
    s = endTurn(rez(s, "overseer-matrix-1"));
    const first = accessFirst(s, "pad-campaign-1");
    s = step(first.s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    r.snap("trash", s);
    const name = pays ? "pay" : "decline";
    const label = pays ? "Pay 1" : "Decline";
    asks(r, s, name, label, "trash");
    s = r.snap(name, answer(s, optionLabel(s, label)));
    breachGoesOn(r, s, first.mark, "overseer-matrix-1");
  };

/** The whole label of the open choice's option that contains `part`. */
function optionLabel(s: GameState, part: string): string {
  const found = s.pendingChoice?.options.find((o) => o.label.includes(part));
  if (!found) throw new Error(`no option "${part}" at ${s.timingKey}`);
  return found.label;
}

/** The grip as the Chronos Protocol cases give it. */
function chronosGrip(r: Report, s: GameState): void {
  const [gamble, diesel, mark] = holdExactly(s, "runner:grip", GRIP);
  r.ids.set("Sure Gamble", gamble!);
  r.ids.set("Diesel", diesel!);
  r.ids.set("Easy Mark", mark!);
  position(s.runner.discardPile.length === 0, "an empty heap");
}

const chronosSting: Driver = (r) => {
  r.ids.set("Sting!", "sting-1");
  r.ids.set("Akitaro Watanabe", "akitaro-watanabe-1");
  let s = game({ corpIdentity: CHRONOS, hq: ["sting", "akitaro-watanabe"] });
  s = endTurn(twoInRoot(s, "sting-1", "akitaro-watanabe-1"));
  chronosGrip(r, s);
  const first = accessFirst(s, "sting-1");
  s = step(first.s, { type: "steal_agenda", cardId: "sting-1" });
  r.snap("steal", s);
  asks(r, s, "choose", "Trash Sure Gamble", "steal");
  s = r.snap("choose", answer(s, "Trash Sure Gamble"));
  breachGoesOn(r, s, first.mark, "akitaro-watanabe-1");
};

const chronosHostile: Driver = (r) => {
  r.ids.set("PAD Campaign", "pad-campaign-1");
  r.ids.set("Akitaro Watanabe", "akitaro-watanabe-1");
  let s = game({
    corpIdentity: CHRONOS,
    hq: ["pad-campaign", "akitaro-watanabe", "hostile-infrastructure"],
  });
  s = twoInRoot(s, "pad-campaign-1", "akitaro-watanabe-1");
  s = corpInstall(s, "hostile-infrastructure-1", "new");
  s.corp.credits = 10;
  s = endTurn(rez(s, "hostile-infrastructure-1"));
  chronosGrip(r, s);
  const first = accessFirst(s, "pad-campaign-1");
  s = step(first.s, { type: "trash_accessed", cardId: "pad-campaign-1" });
  r.snap("trash", s);
  asks(r, s, "choose", "Trash Sure Gamble", "trash");
  s = r.snap("choose", answer(s, "Trash Sure Gamble"));
  breachGoesOn(r, s, first.mark, "akitaro-watanabe-1");
};

const padTapNanoetching =
  (takes: boolean): Driver =>
  (r) => {
    r.ids.set("Nanoetching Matrix", "nanoetching-matrix-1");
    r.ids.set("Akitaro Watanabe", "akitaro-watanabe-1");
    let s = game({
      hq: ["nanoetching-matrix", "akitaro-watanabe"],
      grip: ["pad-tap"],
    });
    s = twoInRoot(s, "nanoetching-matrix-1", "akitaro-watanabe-1");
    s = rez(s, "nanoetching-matrix-1");
    s = endTurn(endTurn(runnerInstall(endTurn(s), "pad-tap-1")));
    const first = accessFirst(s, "nanoetching-matrix-1");
    s = step(first.s, {
      type: "trash_accessed",
      cardId: "nanoetching-matrix-1",
    });
    r.snap("trash", s);
    r.fact("chooser(gain)", chooser(s), "trash");
    s = r.snap("gain", answer(s, "Gain 2¢"));
    const name = takes ? "tap" : "no-tap";
    const label = takes ? "Gain 1¢" : "Decline";
    asks(r, s, name, label, "gain");
    s = r.snap(name, answer(s, label));
    breachGoesOn(r, s, first.mark, "akitaro-watanabe-1");
  };

/**
 * The Corp's last click with `hq` and one more card in HQ and `credits`: the
 * first card is the operation played. Returns its id.
 */
function corpLastClick(
  s: GameState,
  hq: readonly string[],
  credits = 5,
): { s: GameState; id: string } {
  s = lastClick(s, "corp");
  const [id] = holdExactly(s, "corp:hq", hq);
  s.corp.credits = credits;
  s.runner.credits = 5;
  return { s, id: id! };
}

/** Whether the operation can be played, then the state after it is. */
function playIt(r: Report, s: GameState, id: string): GameState {
  r.fact(
    "legal(play)",
    legal(s, { type: "play_operation", cardId: id }),
    "play",
  );
  return play(s, id);
}

const padTapHedge =
  (takes: boolean): Driver =>
  (r) => {
    const at = corpLastClick(
      runnerInstall(endTurn(game({ grip: ["pad-tap"] })), "pad-tap-1"),
      ["hedge-fund", "ice-wall"],
      10,
    );
    r.ids.set("Hedge Fund", at.id);
    let s = r.snap("play", playIt(r, at.s, at.id));
    const name = takes ? "tap" : "no-tap";
    const label = takes ? "Gain 1¢" : "Decline";
    asks(r, s, name, label, "play");
    s = r.snap(name, answer(s, label));
    turnPasses(r, s, "corp");
  };

const chronosNeuralEmp: Driver = (r) => {
  let s = endTurn(game({ corpIdentity: CHRONOS }));
  s = act(s, { type: "basic_run", serverId: "archives" });
  if (s.run) s = passRun(s);
  const at = corpLastClick(s, ["neural-emp", "ice-wall"]);
  chronosGrip(r, at.s);
  r.ids.set("Neural EMP", at.id);
  s = r.snap("play", playIt(r, at.s, at.id));
  r.fact("chooser(choose)", chooser(s), "play");
  s = r.snap("choose", answer(s, "Trash Diesel"));
  turnPasses(r, s, "corp");
};

/**
 * The ways the open memory question can be settled: each full set of the
 * programs it lets the Runner trash, by id, sorted.
 */
function memorySets(s: GameState, trashed: readonly string[] = []): string[] {
  if (!s.pendingChoice) return [[...trashed].sort().join(" ")];
  return s.pendingChoice.options.flatMap((o) => {
    const next = step(s, { type: "choose_option", optionId: o.id });
    return memorySets(
      next,
      next.runner.discardPile.filter((id) => s.cards[id]),
    );
  });
}

const badTimes: Driver = (r) => {
  const programs = ["corroder", "mimic", "gordian-blade", "yog-0"];
  let s = endTurn(game({ hq: ["bad-times"], grip: programs }));
  s.runner.credits = 40;
  for (const p of programs) s = runnerInstall(s, `${p}-1`);
  const at = corpLastClick(s, ["bad-times", "ice-wall"]);
  s = at.s;
  s.runner.tags = 1;
  r.ids.set("Bad Times", at.id);
  r.ids.set("Corroder", "corroder-1");
  r.ids.set("Mimic", "mimic-1");
  r.ids.set("Gordian Blade", "gordian-blade-1");
  r.ids.set("Yog.0", "yog-0-1");
  s = r.snap("play", playIt(r, s, at.id));
  r.fact("chooser(choose)", chooser(s), "play");
  const sets = memorySets(s);
  const may = (...ids: string[]) =>
    sets.includes(
      ids
        .map((id) => `${id}-1`)
        .sort()
        .join(" "),
    );
  r.fact("legal(try-one)", may("corroder"), "try-one");
  r.fact(
    "legal(try-three)",
    may("corroder", "mimic", "gordian-blade"),
    "try-three",
  );
  r.fact("legal(choose)", may("corroder", "mimic"), "choose");
  for (const title of ["Corroder", "Mimic"]) {
    if (s.pendingChoice) s = answer(s, optionLabel(s, title));
  }
  r.snap("choose", s);
  turnPasses(r, s, "corp");
};

/** Net Analytics rezzed, and the Corp's last click with the operation `defId`. */
function netAnalytics(defId: string) {
  let s = corpInstall(
    game({ hq: ["net-analytics"] }),
    "net-analytics-1",
    "new",
  );
  s = endTurn(rez(s, "net-analytics-1"));
  const at = corpLastClick(s, [defId, "ice-wall"]);
  at.s.runner.tags = 1;
  return at;
}

/** The step "answer": `label` where Net Analytics asks, then the turn passes. */
function answerNetAnalytics(r: Report, s: GameState, label: string): void {
  const open =
    s.pendingChoice?.sourceId === "net-analytics-1" && hasOption(s, label);
  r.fact("legal(answer)", open, "answer");
  s = r.snap("answer", open ? answer(s, label) : s);
  turnPasses(r, s, "corp");
}

const netAnalyticsDraw: Driver = (r) => {
  const at = netAnalytics("backroom-machinations");
  r.ids.set("Backroom Machinations", at.id);
  const s = r.snap("play", playIt(r, at.s, at.id));
  answerNetAnalytics(r, s, "Draw 1 card");
};

const netAnalyticsDecline: Driver = (r) => {
  const at = netAnalytics("bigger-picture");
  at.s.runner.credits = 7;
  r.ids.set("Bigger Picture", at.id);
  let s = playIt(r, at.s, at.id);
  s = answer(s, optionLabel(s, "Remove"));
  // The number of tags, where the engine asks for it.
  if (hasOption(s, "Remove 1")) s = answer(s, optionLabel(s, "Remove 1"));
  r.snap("play", s);
  answerNetAnalytics(r, s, "Decline");
};

/** The Runner's last click with `grip`, the Corp with 5 credits, 2 cards in HQ and 10 in R&D. */
function runnerLastClick(s: GameState, grip: readonly string[]) {
  s = lastClick(s, "runner");
  const ids = holdExactly(s, "runner:grip", grip);
  setZone(s, "runner:heap", []);
  holdExactly(s, "corp:hq", ["ice-wall", "ice-wall"]);
  holdExactly(s, "corp:rd", Array<string>(10).fill("ice-wall"));
  s.runner.credits = 10;
  s.corp.credits = 5;
  return { s, ids };
}

const cometInstalled = (): GameState =>
  runnerInstall(endTurn(game({ grip: ["comet"] })), "comet-1");

const cometDecline: Driver = (r) => {
  const { s: at, ids } = runnerLastClick(cometInstalled(), [
    "sure-gamble",
    "sure-gamble",
  ]);
  let s = r.snap("play", play(at, ids[0]!));
  asks(r, s, "decline", "Decline", "play");
  s = r.snap("decline", answer(s, "Decline"));
  turnPasses(r, s, "runner", [{ type: "play_event", cardId: ids[1]! }]);
};

const cometAccept: Driver = (r) => {
  const { s: at, ids } = runnerLastClick(cometInstalled(), [
    "sure-gamble",
    "sure-gamble",
    "easy-mark",
  ]);
  r.ids.set("Easy Mark", ids[2]!);
  let s = r.snap("play", play(at, ids[0]!));
  r.fact("chooser(accept)", chooser(s), "play");
  const accept = s.pendingChoice?.options.find((o) => o.label !== "Decline");
  s = r.snap("accept", accept ? answer(s, accept.label) : s);
  const second: Action = { type: "play_event", cardId: ids[1]! };
  const may = legal(s, second);
  r.fact("legal(second)", may, "second");
  s = r.snap("second", may ? step(s, second) : s);
  turnPasses(r, s, "runner", [{ type: "play_event", cardId: ids[2]! }]);
};

const betterCitizen =
  (gives: boolean): Driver =>
  (r) => {
    let s = installAndScore(
      game({ hq: ["better-citizen-program"] }),
      "better-citizen-program-1",
    );
    const at = runnerLastClick(endTurn(s), ["carpe-diem"]);
    position(at.s.runner.tags === 0, "0 tags");
    r.ids.set("Carpe Diem", at.ids[0]!);
    s = r.snap("play", play(at.s, at.ids[0]!));
    const name = gives ? "tag" : "no-tag";
    r.fact(`chooser(${name})`, chooser(s), "play");
    s = r.snap(name, answer(s, gives ? "Give the Runner 1 tag" : "Decline"));
    if (hasOption(s, "Make a run on the mark")) s = answer(s, "Decline");
    r.snap("no-run", s);
    turnPasses(r, s, "runner");
  };

const esaHypoxia: Driver = (r) => {
  const at = corpLastClick(
    game({ runnerIdentity: "esa-afontov-eco-insurrectionist" }),
    ["hypoxia", "ice-wall", "ice-wall"],
  );
  let s = at.s;
  s.runner.tags = 1;
  holdExactly(s, "corp:rd", Array<string>(10).fill("ice-wall"));
  holdExactly(s, "runner:stack", Array<string>(10).fill("sure-gamble"));
  holdExactly(s, "runner:grip", GRIP);
  position(s.corp.discardPile.length === 0, "an empty Archives");
  position(s.runner.discardPile.length === 0, "an empty heap");
  r.ids.set("Hypoxia", at.id);
  s = r.snap("play", playIt(r, s, at.id));
  r.fact("chooser(use)", chooser(s), "play");
  r.fact("runner.maxHandSize", s.runner.maxHandSize, "play");
  s = r.snap("use", answer(s, "Draw 1 and sabotage 2"));
  const none: Action = { type: "resolve_sabotage", hqCardIds: [] };
  r.fact("chooser(sabotage)", chooser(s), "use");
  r.fact("legal(sabotage)", legal(s, none), "use");
  s = r.snap("sabotage", step(s, none));
  r.fact("corp.rd", s.corp.deck.length, "sabotage");
  r.fact(
    "corp.archivesFacedown",
    s.corp.discardPile.filter((id) => !s.cards[id]!.faceup).length,
    "sabotage",
  );
  turnPasses(r, s, "corp");
};

const mindscaping: Driver = (r) => {
  let s = endTurn(game({ grip: ["feedback-filter"] }));
  s = runnerInstall(s, "feedback-filter-1");
  const at = corpLastClick(s, ["mindscaping", "ice-wall"]);
  s = at.s;
  s.runner.tags = 1;
  holdExactly(s, "runner:grip", GRIP);
  r.ids.set("Mindscaping", at.id);
  r.ids.set("Feedback Filter", "feedback-filter-1");
  s = playIt(r, s, at.id);
  s = r.snap("play", answer(s, optionLabel(s, "net damage")));
  r.fact("chooser(no-prevent)", chooser(s), "play");
  s = r.snap("no-prevent", step(s, { type: "accept_damage" }));
  turnPasses(r, s, "corp");
};

const biggerPicture: Driver = (r) => {
  const s0 = runnerInstall(endTurn(game({ grip: ["decoy"] })), "decoy-1");
  const at = corpLastClick(s0, ["bigger-picture", "ice-wall"]);
  let s = at.s;
  s.runner.tags = 1;
  r.ids.set("Bigger Picture", at.id);
  r.ids.set("Decoy", "decoy-1");
  s = playIt(r, s, at.id);
  s = r.snap("play", answer(s, "Give the Runner 1 tag"));
  r.fact("chooser(no-prevent)", chooser(s), "play");
  s = r.snap("no-prevent", step(s, { type: "accept_tags" }));
  turnPasses(r, s, "corp");
};

export const drivers: Record<string, Driver> = {
  "7.1.7-overseer-pay": overseer(true),
  "7.1.7-overseer-decline": overseer(false),
  "7.1.7-chronos-sting": chronosSting,
  "7.1.7-chronos-hostile": chronosHostile,
  "7.1.7-padtap-nanoetching-take": padTapNanoetching(true),
  "7.1.7-padtap-nanoetching-decline": padTapNanoetching(false),
  "5.6.2-padtap-hedge-take": padTapHedge(true),
  "5.6.2-padtap-hedge-decline": padTapHedge(false),
  "5.6.2-chronos-neural-emp": chronosNeuralEmp,
  "5.6.2-bad-times-memory": badTimes,
  "5.6.2-net-analytics-draw": netAnalyticsDraw,
  "5.6.2-net-analytics-decline": netAnalyticsDecline,
  "5.7.1-comet-decline": cometDecline,
  "5.7.1-comet-accept": cometAccept,
  "5.7.1-better-citizen-tag": betterCitizen(true),
  "5.7.1-better-citizen-decline": betterCitizen(false),
  "5.6.2-esa-hypoxia": esaHypoxia,
  "5.6.2-mindscaping-accept": mindscaping,
  "5.6.2-bigger-picture-accept": biggerPicture,
};
