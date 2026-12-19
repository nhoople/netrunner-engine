/**
 * A facedown installed Runner card has no card type or subtype, so a Corp
 * ability that chooses, trashes, blanks or adds to the stack "1 installed
 * resource", "1 installed program", "1 connection", "1 installed
 * non-virtual resource" or "1 piece of hardware" never offers it and never
 * affects it, and the Corp and a spectator see the same game whatever card
 * is facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that instruction
 *   or can otherwise be acted upon by that instruction."
 * - CR 10.2.2a: hidden information "includes facedown cards in play".
 * - Working Prototype: "[click], 5 hosted power counters: Gain 6[credit].
 *   Add 1 installed resource to the top of the stack." and "Whenever you
 *   rez a card (including this asset), place 1 power counter on this
 *   asset."
 * - Hellion Alpha Test: "Play only if the Runner installed a resource
 *   during their last turn. Trace[2]. If successful, add 1 installed
 *   resource to the top of the stack."
 * - Owl: "[subroutine] Add 1 installed program to the top of the stack."
 * - Sherlock 1.0: "[subroutine] Trace[4]. If successful, add 1 installed
 *   program to the top of the Runner's stack." (twice)
 * - Snatch and Grab: "Trace[3]. If successful, trash 1 connection. The
 *   Runner can take 1 tag to prevent this."
 * - Malia Z0L0K4: "When you rez this asset, choose 1 installed
 *   non-virtual resource. The chosen resource loses its printed
 *   abilities."
 * - Klevetnik: "When you rez this ice during a run against this server,
 *   you may have the Runner gain 2[credit]. If you do, choose 1 installed
 *   resource. That resource loses all abilities until your next turn
 *   ends."
 * - Shattered Remains: "Shattered Remains can be advanced. If you pay
 *   1[credit] when the Runner accesses Shattered Remains, trash 1 piece of
 *   hardware for each advancement token on Shattered Remains."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 * - Kati Jones (resource: connection): "[click]: Place 3[credit] on this
 *   resource. [click]: Take all credits from this resource." Daily Casts is
 *   a resource, Dean Lister a connection resource, Corroder and Datasucker
 *   programs, Akamatsu Mem Chip hardware, Sure Gamble an event.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds installs
 * the top 3 cards of the stack facedown: the card under test (`rig-x`) and
 * two Sure Gamble, or (control) three Sure Gamble with `rig-x` installed
 * faceup from the grip. Beside it the Runner installs one faceup card of
 * the matching type (`open`), so where the facedown card is not a target
 * the faceup card is the only one.
 */
import { describe, expect, it } from "vitest";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicView } from "../../../src/state/types/publicView.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step } from "../../helpers/walk.js";

const HG = "hunting-grounds-1";
const RIG = "rig-x";
const KATI = "kati-jones-1";
const DATASUCKER = "datasucker-1";
const CHIP = "akamatsu-mem-chip-1";

/**
 * Deal the game: `rig-x` (`rigDef`) on top of the stack, or with `faceup`
 * in the grip, three Sure Gamble under it, and Hunting Grounds and `open`
 * as the rest of the grip.
 */
function deal(
  rigDef: string,
  faceup: boolean,
  hq: string[],
  open: string[],
): GameState {
  const s = newGame({
    hq,
    grip: ["hunting-grounds", ...open],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  putCard(s, rigDef, faceup ? "runner:grip" : "runner:stack", {
    id: RIG,
    index: 0,
  });
  setZone(s, "runner:grip", [
    HG,
    ...open.map((d) => `${d}-1`),
    ...(faceup ? [RIG] : []),
  ]);
  return s;
}

/**
 * At the Runner's action: install Hunting Grounds and trash it to install
 * the top 3 cards of the stack facedown, install the `open` cards faceup,
 * then with `faceup` install `rig-x` from the grip.
 */
function rig(s: GameState, faceup: boolean, open: string[]): GameState {
  // Set directly: how the Runner came by the credits to install these cards
  // is not what this file is about.
  s.runner.credits = 20;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  for (const id of open) s = runnerInstall(s, id);
  if (faceup) s = runnerInstall(s, RIG);
  if (s.cards[RIG]?.zone !== "runner:installed") {
    throw new Error(`${RIG} was not installed`);
  }
  if (s.cards[RIG]?.faceup !== faceup) {
    throw new Error(`${RIG} is not ${faceup ? "faceup" : "facedown"}`);
  }
  return s;
}

/** What a walk saw: each option offered to the chooser, and the other seats' views at each choice. */
interface Walk {
  s: GameState;
  offered: string[];
  views: PublicView[];
}

/**
 * Play on until no choice is open and no run is in progress. At each open
 * choice record the chooser's options (by engine id) and the Corp's and a
 * spectator's views, then take the option naming `rig-x`, else the first
 * whose id is in `prefer`, else the first.
 */
function walk(s: GameState, prefer: string[] = []): Walk {
  const offered: string[] = [];
  const views: PublicView[] = [];
  for (let i = 0; i < 40; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      views.push(getPublicView(s, "corp"), getPublicView(s, "spectator"));
      const options =
        engineIdView(s, choice.chooser).pendingChoice?.options ?? [];
      offered.push(...options.map((o) => o.id));
      const option =
        options.find((o) => o.id.includes(RIG)) ??
        options.find((o) => prefer.includes(o.id)) ??
        options[0];
      if (!option) throw new Error(`a choice with no option at ${s.timingKey}`);
      s = act(s, { type: "choose_option", optionId: option.id });
      continue;
    }
    if (!s.run) {
      views.push(getPublicView(s, "corp"), getPublicView(s, "spectator"));
      return { s, offered, views };
    }
    s = passRun(s);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

const naming = (w: Walk) => w.offered.filter((id) => id.includes(RIG));

/** `rig-x` is still installed facedown. */
function stillFacedown(s: GameState): void {
  expect(s.cards[RIG]?.zone, `${RIG} zone`).toBe("runner:installed");
  expect(s.cards[RIG]?.faceup, `${RIG} faceup`).toBe(false);
}

/** The Runner's actions at their next action that use Kati Jones. */
function katiActions(s: GameState) {
  return legalActions(toRunnerAction(s)).filter(
    (a) => "cardId" in a && a.cardId === KATI,
  );
}

describe("Working Prototype: a facedown card is not an installed resource, so it is never added to the stack (CR 8.1.4a, 1.15.2b)", () => {
  const WP = "working-prototype-1";
  const SR = (n: number) => `shattered-remains-${n}`;

  /**
   * Corp turn 1: install and rez Working Prototype and two Shattered
   * Remains (3 power counters). Runner turn 1: rig with Kati Jones faceup.
   * Corp turn 2: install and rez two more Shattered Remains (5 counters)
   * and use the 5-counter ability.
   */
  function used(rigDef: string, faceup: boolean): Walk {
    let s = deal(
      rigDef,
      faceup,
      ["working-prototype", ...Array<string>(4).fill("shattered-remains")],
      ["kati-jones"],
    );
    s = rez(corpInstall(s, WP, "new"), WP);
    for (const n of [1, 2]) s = rez(corpInstall(s, SR(n), "new"), SR(n));
    s = rig(toRunnerAction(endTurn(s)), faceup, [KATI]);
    s = toCorpAction(endTurn(s));
    for (const n of [3, 4]) s = rez(corpInstall(s, SR(n), "new"), SR(n));
    return walk(
      act(s, { type: "use_paid_ability", cardId: WP, abilityId: "wp-gain-6" }),
    );
  }

  it("control: with Daily Casts installed faceup, Working Prototype adds it to the top of the stack (Working Prototype)", () => {
    const w = used("daily-casts", true);
    expect(w.s.runner.deck[0]).toBe(RIG);
  });

  it("with Daily Casts facedown and Kati Jones faceup, Working Prototype never offers the facedown card and adds Kati Jones to the top of the stack (CR 8.1.4a, 1.15.2b)", () => {
    const w = used("daily-casts", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.runner.deck[0], "top of the stack").toBe(KATI);
  });

  it("the Corp and a spectator see the same Working Prototype whether the facedown card is Daily Casts or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(used("sure-gamble", false).views).toEqual(
      used("daily-casts", false).views,
    );
  });
});

describe("Hellion Alpha Test: a facedown card is not an installed resource, so it is never added to the stack (CR 8.1.4a, 1.15.2b)", () => {
  /** Runner turn 1 rigs with Kati Jones installed faceup; on Corp turn 2 the Corp plays Hellion Alpha Test. */
  function played(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["hellion-alpha-test"], ["kati-jones"]);
    s = rig(toRunnerAction(endTurn(s)), faceup, [KATI]);
    s = toCorpAction(endTurn(s));
    return walk(play(s, "hellion-alpha-test-1"));
  }

  it("control: with Daily Casts installed faceup, Hellion Alpha Test adds it to the top of the stack (Hellion Alpha Test)", () => {
    const w = played("daily-casts", true);
    expect(w.s.runner.deck[0]).toBe(RIG);
  });

  it("with Daily Casts facedown and Kati Jones faceup, Hellion Alpha Test never offers the facedown card and adds Kati Jones to the top of the stack (CR 8.1.4a, 1.15.2b)", () => {
    const w = played("daily-casts", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.runner.deck[0], "top of the stack").toBe(KATI);
  });

  it("the Corp and a spectator see the same Hellion Alpha Test whether the facedown card is Daily Casts or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(played("sure-gamble", false).views).toEqual(
      played("daily-casts", false).views,
    );
  });
});

describe("Owl: a facedown card is not an installed program, so it is never added to the stack (CR 8.1.4a, 1.15.2b)", () => {
  const OWL = "owl-1";

  /** Corp turn 1 installs Owl on HQ; Runner turn 1 rigs with Datasucker faceup and runs HQ, the Corp rezzing Owl. */
  function ran(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["owl"], ["datasucker"]);
    s = corpInstall(s, OWL, { ice: "hq" });
    s = rig(toRunnerAction(endTurn(s)), faceup, [DATASUCKER]);
    return walk(startRun(s, "hq", "encounter_ice", 0, { rez: [OWL] }));
  }

  it("control: with Corroder installed faceup, Owl's subroutine adds it to the top of the stack (Owl)", () => {
    const w = ran("corroder", true);
    expect(w.s.runner.deck[0]).toBe(RIG);
  });

  it("with Corroder facedown and Datasucker faceup, Owl's subroutine never offers the facedown card and adds Datasucker to the top of the stack (CR 8.1.4a, 1.15.2b)", () => {
    const w = ran("corroder", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.runner.deck[0], "top of the stack").toBe(DATASUCKER);
  });

  it("the Corp and a spectator see the same run whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(ran("sure-gamble", false).views).toEqual(
      ran("corroder", false).views,
    );
  });
});

describe("Sherlock 1.0: a facedown card is not an installed program, so it is never added to the stack (CR 8.1.4a, 1.15.2b)", () => {
  const SHERLOCK = "sherlock-1-0-1";

  /** Corp turn 1 installs Sherlock 1.0 on HQ; Runner turn 1 rigs with Datasucker faceup and runs HQ, the Corp rezzing Sherlock 1.0. */
  function ran(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["sherlock-1-0"], ["datasucker"]);
    s = corpInstall(s, SHERLOCK, { ice: "hq" });
    s = rig(toRunnerAction(endTurn(s)), faceup, [DATASUCKER]);
    return walk(startRun(s, "hq", "encounter_ice", 0, { rez: [SHERLOCK] }));
  }

  it("control: with Corroder installed faceup, Sherlock 1.0's subroutines add it to the stack (Sherlock 1.0)", () => {
    const w = ran("corroder", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:stack");
  });

  it("with Corroder facedown and Datasucker faceup, Sherlock 1.0's subroutines never offer the facedown card, which stays installed, and add Datasucker to the stack (CR 8.1.4a, 1.15.2b)", () => {
    const w = ran("corroder", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.runner.deck[0], "top of the stack").toBe(DATASUCKER);
  });

  it("the Corp and a spectator see the same run whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(ran("sure-gamble", false).views).toEqual(
      ran("corroder", false).views,
    );
  });
});

describe("Snatch and Grab: a facedown card is not a connection, so it is never offered or trashed (CR 8.1.4a, 1.15.2b)", () => {
  /**
   * Runner turn 1 rigs with Kati Jones faceup; on Corp turn 2 the Corp
   * plays Snatch and Grab, and the Runner does not take the tag.
   */
  function played(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["snatch-and-grab"], ["kati-jones"]);
    s = rig(toRunnerAction(endTurn(s)), faceup, [KATI]);
    s = toCorpAction(endTurn(s));
    return walk(play(s, "snatch-and-grab-1"), ["snatch-allow"]);
  }

  it("control: with Dean Lister installed faceup, Snatch and Grab trashes it (Snatch and Grab)", () => {
    const w = played("dean-lister", true);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
  });

  it("with Dean Lister facedown and Kati Jones faceup, Snatch and Grab never offers the facedown card and trashes Kati Jones (CR 8.1.4a, 1.15.2b)", () => {
    const w = played("dean-lister", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.cards[KATI]?.zone, "Kati Jones").toBe("runner:heap");
  });

  it("the Corp and a spectator see the same Snatch and Grab whether the facedown card is Dean Lister or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(played("sure-gamble", false).views).toEqual(
      played("dean-lister", false).views,
    );
  });
});

describe("Malia Z0L0K4: a facedown card is not an installed non-virtual resource, so it is never chosen (CR 8.1.4a, 1.15.2b)", () => {
  const MALIA = "malia-z0l0k4-1";

  /**
   * Corp turn 1 installs Malia Z0L0K4 in a remote. Runner turn 1 rigs with
   * Kati Jones faceup. Corp turn 2: take a credit, then rez Malia.
   */
  function rezzed(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["malia-z0l0k4"], ["kati-jones"]);
    s = corpInstall(s, MALIA, "new");
    s = rig(toRunnerAction(endTurn(s)), faceup, [KATI]);
    s = toCorpAction(endTurn(s));
    return walk(rez(act(s, { type: "basic_gain_credit" }), MALIA));
  }

  it("control: with Daily Casts installed faceup, Malia Z0L0K4 may choose it, and Kati Jones keeps its abilities (Malia Z0L0K4)", () => {
    const w = rezzed("daily-casts", true);
    expect(naming(w).length).toBeGreaterThan(0);
    expect(katiActions(w.s).length).toBeGreaterThan(0);
  });

  it("with Daily Casts facedown and Kati Jones faceup, Malia Z0L0K4 never offers the facedown card and Kati Jones loses its abilities (CR 8.1.4a, 1.15.2b)", () => {
    const w = rezzed("daily-casts", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(katiActions(w.s), "Kati Jones's actions").toEqual([]);
  });

  it("the Corp and a spectator see the same rez whether the facedown card is Daily Casts or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(rezzed("sure-gamble", false).views).toEqual(
      rezzed("daily-casts", false).views,
    );
  });
});

describe("Klevetnik: a facedown card is not an installed resource, so it is never chosen (CR 8.1.4a, 1.15.2b)", () => {
  const KLEVETNIK = "klevetnik-1";

  /**
   * Corp turn 1 installs Klevetnik on HQ. Runner turn 1 rigs with Kati
   * Jones faceup and runs HQ; as the Runner approaches Klevetnik the Corp
   * rezzes it and has the Runner gain 2 credits.
   */
  function rezzed(rigDef: string, faceup: boolean): Walk {
    let s = deal(rigDef, faceup, ["klevetnik"], ["kati-jones"]);
    s = corpInstall(s, KLEVETNIK, { ice: "hq" });
    s = rig(toRunnerAction(endTurn(s)), faceup, [KATI]);
    s = startRun(s, "hq", "approach_ice", 0);
    for (let i = 0; i < 10; i++) {
      const legal = legalActions(s);
      const rezIt = legal.find(
        (a) => a.type === "rez_ice" && a.cardId === KLEVETNIK,
      );
      if (rezIt) return walk(step(s, rezIt), ["give-credits"]);
      const pass = legal.find((a) => a.type === "pass_window");
      if (!pass) break;
      s = step(s, pass);
    }
    throw new Error(`Klevetnik was not rezzed (at ${s.timingKey})`);
  }

  it("control: with Daily Casts installed faceup, Klevetnik may choose it, and Kati Jones keeps its abilities (Klevetnik)", () => {
    const w = rezzed("daily-casts", true);
    expect(naming(w).length).toBeGreaterThan(0);
    expect(katiActions(w.s).length).toBeGreaterThan(0);
  });

  it("with Daily Casts facedown and Kati Jones faceup, Klevetnik never offers the facedown card and Kati Jones loses its abilities (CR 8.1.4a, 1.15.2b)", () => {
    const w = rezzed("daily-casts", false);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(katiActions(w.s), "Kati Jones's actions").toEqual([]);
  });

  it("the Corp and a spectator see the same run whether the facedown card is Daily Casts or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(rezzed("sure-gamble", false).views).toEqual(
      rezzed("daily-casts", false).views,
    );
  });
});

describe("Shattered Remains: a facedown card is not a piece of hardware, so it is never trashed (CR 8.1.4a, 1.15.2b)", () => {
  const SR = "shattered-remains-1";

  /**
   * Corp turn 1 installs Shattered Remains in a remote and advances it
   * once. Runner turn 1 rigs (with `open` faceup) and runs the remote,
   * accessing Shattered Remains; the Corp pays 1 credit.
   */
  function accessed(rigDef: string, faceup: boolean, open: string[]): Walk {
    let s = deal(rigDef, faceup, ["shattered-remains"], open);
    s = corpInstall(s, SR, "new");
    const server = serverOf(s, SR);
    s = advance(s, SR);
    s = rig(
      toRunnerAction(endTurn(s)),
      faceup,
      open.map((d) => `${d}-1`),
    );
    return walk(startRun(s, server, "breach", null), ["pay"]);
  }

  it("control: with Akamatsu Mem Chip installed faceup and no other hardware, Shattered Remains trashes it (Shattered Remains)", () => {
    const w = accessed("akamatsu-mem-chip", true, []);
    expect(w.s.cards[RIG]?.zone).toBe("runner:heap");
  });

  it("with Akamatsu Mem Chip facedown and another Akamatsu Mem Chip faceup, Shattered Remains trashes the faceup one and the facedown card stays installed (CR 8.1.4a, 1.15.2b)", () => {
    const w = accessed("akamatsu-mem-chip", false, ["akamatsu-mem-chip"]);
    expect(naming(w), "options naming the facedown card").toEqual([]);
    stillFacedown(w.s);
    expect(w.s.cards[CHIP]?.zone, "the faceup Akamatsu Mem Chip").toBe(
      "runner:heap",
    );
  });

  it("the Corp and a spectator see the same access whether the facedown card is Akamatsu Mem Chip or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    expect(accessed("sure-gamble", false, ["akamatsu-mem-chip"]).views).toEqual(
      accessed("akamatsu-mem-chip", false, ["akamatsu-mem-chip"]).views,
    );
  });
});
