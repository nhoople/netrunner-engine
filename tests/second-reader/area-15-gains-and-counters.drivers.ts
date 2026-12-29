/**
 * Second reader, area 15: one driver per case for the 8 cases of
 * `area-15.json` on credits gained through card abilities, cards that are
 * trashed when they are empty, and a charge that reaches a card's threshold
 * (slice 15d). A driver builds the position on the harness's `Board`, loads
 * a card's counters as the card does and takes away the ones the case says
 * are gone, plays the listed steps and reports. It does not say what should
 * happen.
 *
 * The batch's own keys: `priority` is the side that acts next, and
 * `legal(<step>)` whether the engine offers the step.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { GameState } from "../../src/index.js";
import { getPublicView } from "../../src/index.js";
import {
  type LoadedCounter,
  loadCounters,
} from "../../src/state/keywordsAndCredits/loadAndEmpty.js";
import { act, startRun } from "../helpers/game.js";
import { putCard, setZone } from "../helpers/setup.js";
import {
  accessInRemote,
  breakWith,
  option,
  use,
} from "./area-15-credits.drivers.js";
import type { Driver } from "./driving.js";
import {
  atAction,
  corpTurnBegins,
  go,
  idle,
  psi,
  raw,
  runnerTurnBegins,
} from "./driving.js";
import { accepts, Board } from "./harness.js";

/** The card loaded `loaded` counters, and `left` of them are still on it. */
function loadedWith(
  b: Board,
  id: string,
  counter: LoadedCounter,
  loaded: number,
  left: number,
): void {
  const card = b.card(id);
  loadCounters(b.s, card, counter, loaded);
  card[counter] = left;
}

/** Use every ability that waits, for the most it allows. */
function useAll(s: GameState, stop: (s: GameState) => boolean): GameState {
  return go(s, stop, [], (x) => {
    if (!x.pendingChoice) return undefined;
    const taken = x.pendingChoice.options.filter(
      (o) => !/decline|:0$/.test(o.id),
    );
    const most = taken[taken.length - 1] ?? x.pendingChoice.options[0]!;
    return raw(x, { type: "choose_option", optionId: most.id });
  });
}

/** Fall Guy's "Prevent a player from trashing another installed resource". */
const prevents = (id: string) => use(id, "fall-guy-prevent");

export const drivers: Record<string, Driver> = {
  "1.10.3a-market-forces-readers": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", "the-zwicky-group-invisible-hands");
    b.rig("pad-tap");
    const [played] = b.hq("market-forces");
    setZone(b.s, "corp:rd", b.s.corp.deck.slice(0, 1));
    b.s.runner.tags = 2;
    b.s.runner.credits = 4;
    const s = r.snap(
      "play",
      raw(b.s, { type: "play_operation", cardId: played! }),
    );
    r.snap("answers", useAll(s, atAction));
  },

  "1.10.3a-hyoubu-nasx": (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = 5;
    b.remote("hyoubu-research-facility", true);
    b.remote("nasx", true);
    b.ice("snowflake", "rd");
    let s = startRun(b.s, "rd", "encounter_ice", 0);
    s = go(s, (x) => Boolean(x.psi));
    s = r.snap("psi", psi(s, 1, 1));
    r.snap(
      "answers",
      useAll(s, (x) => !x.pendingChoice),
    );
  },

  "1.10.3a-basic-gain-pad-tap": (r) => {
    const b = new Board(r, "corp", 5);
    b.rig("pad-tap");
    b.s.corp.clicks = 3;
    const s = r.snap("gain", raw(b.s, { type: "basic_gain_credit" }));
    const asked = s.pendingChoice?.chooser;
    r.fact("priority", asked ?? getPublicView(s, "corp").activeSide, "gain");
  },

  "10.9.1-penumbral-toolkit-emptied": (r) => {
    const b = new Board(r, "runner", 3);
    const corroder = b.rig("corroder");
    loadedWith(b, b.rig("penumbral-toolkit"), "hostedCredits", 4, 1);
    b.ice("ice-wall", "hq");
    let s = startRun(b.s, "hq", "encounter_ice", 0);
    s = act(s, use(corroder, "corroder-pump"));
    if (s.pendingChoice) s = act(s, option(s, /1/)!);
    r.snap("boost", s);
    s = act(s, breakWith(corroder));
    r.snap("break", s);
  },

  "10.9.1-daily-casts-fall-guy": (r) => {
    const b = new Board(r, "corp", 5);
    const guy = b.rig("fall-guy");
    loadedWith(b, b.rig("daily-casts"), "hostedCredits", 8, 2);
    setZone(b.s, "runner:stack", b.s.runner.deck.slice(0, 10));
    let s = runnerTurnBeginsUntil(b.s, (x) => accepts(x, prevents(guy)));
    r.snap("take", s);
    r.fact("legal(prevent)", accepts(s, prevents(guy)), "take");
    s = r.snap("prevent", go(raw(s, prevents(guy)), idle));
    const before = s.runner.credits;
    s = corpTurnBegins(s);
    // How the clicks were spent is not the subject: they only drew cards.
    s.runner.credits = before;
    r.snap("next", runnerTurnBegins(s));
  },

  "10.9.1-anthill-emptied": (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = 5;
    const [anthill] = b.remote("anthill-excavation-contract", true);
    loadedWith(b, anthill, "hostedCredits", 8, 4);
    setZone(b.s, "corp:rd", b.s.corp.deck.slice(0, 2));
    let begun: GameState | undefined;
    const watch = (x: GameState) => {
      // The last state before the mandatory draw takes the second card.
      if (x.activeSide === "corp" && x.corp.deck.length === 1) begun = x;
      return undefined;
    };
    corpTurnBegins(b.s, [], watch);
    r.snap("begin", begun!);
  },

  "10.9.1-toolkit-fall-guy-reload": (r) => {
    const b = new Board(r, "runner", 5);
    const guy = b.rig("fall-guy");
    loadedWith(b, b.rig("miss-bones"), "hostedCredits", 12, 4);
    const [pad] = b.remote("pad-campaign", true);
    let s = accessInRemote(b.s, pad);
    s = raw(s, { type: "trash_accessed", cardId: pad });
    if (s.pendingChoice) s = raw(s, option(s, /4/)!);
    r.snap("trash", s);
    r.fact("legal(prevent)", accepts(s, prevents(guy)), "trash");
    r.snap("prevent", go(raw(s, prevents(guy)), idle));
  },

  "10.10.1-charge-threshold": (r) => {
    const b = new Board(r, "runner", 5);
    const corroder = b.rig("corroder");
    const respirocytes = b.rig("respirocytes");
    b.card(respirocytes).powerCounters = 2;
    const [flux] = b.grip("flux-capacitor");
    const iceId = b.ice("ice-wall", "hq");
    let s = act(b.s, {
      type: "basic_install",
      cardId: flux!,
      destination: { kind: "host_ice", iceId },
    });
    // Installing it came before the position; its cost is not the subject.
    s.runner.credits = 5;
    setZone(s, "runner:grip", []);
    for (const id of ["grip-1", "grip-2", "grip-3"]) {
      putCard(s, "sure-gamble", "runner:grip", { id });
    }
    s = startRun(s, "hq", "encounter_ice", 0);
    s = act(s, breakWith(corroder));
    const charge = option(s, /Respirocytes/) ?? option(s, /charge/i);
    r.fact("legal(charge)", Boolean(charge), "charge");
    if (charge) s = act(s, charge);
    const target = option(s, /Respirocytes/);
    if (target) s = act(s, target);
    r.snap("charge", s);
  },
};

/** On from the Corp's last click into the Runner's turn, up to `stop`. */
function runnerTurnBeginsUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
): GameState {
  let found: GameState | undefined;
  runnerTurnBegins(s, [], (x) => {
    if (!found && stop(x)) found = x;
    return undefined;
  });
  if (!found) throw new Error("the Runner was never asked");
  return found;
}
