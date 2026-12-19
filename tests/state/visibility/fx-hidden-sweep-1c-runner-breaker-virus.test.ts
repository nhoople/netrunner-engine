/**
 * A facedown installed Runner card is not an icebreaker and not a virus
 * program, so an ability that chooses "an icebreaker" or "a virus program"
 * never offers it, never boosts it and never places or moves counters onto
 * it; and the Corp and a spectator see the same game whatever card is
 * facedown.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." A facedown card has no card
 *   type and no subtype: it is not a program, an icebreaker, an AI or a
 *   virus.
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that instruction
 *   or can otherwise be acted upon by that instruction."
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - CR 8.1.4b: the origin of a facedown installed Runner card ("what
 *   faceup installed card was turned facedown") is open information.
 * - CR 8.1.4d: "A Runner card turned facedown is not considered to be
 *   uninstalled and simply remains in the play area."
 * - The Helpful AI: "[trash]: Choose an icebreaker. That icebreaker has +2
 *   strength until the end of the turn."
 * - Injection Attack: "Choose 1 installed icebreaker and run any server.
 *   During that run, the chosen icebreaker gets +2 strength."
 * - Dean Lister: "[trash]: Choose an icebreaker. Until the end of the run,
 *   that icebreaker has +1 strength for each card in your grip."
 * - Net-Ready Eyes: "When you install Net-Ready Eyes, suffer 2 meat damage.
 *   Whenever you initiate a run, choose an icebreaker. That icebreaker has
 *   +1 strength for the remainder of the run."
 * - Takobi: "2 hosted power counters: Choose 1 installed non-AI
 *   icebreaker. That icebreaker gets +3 strength for the remainder of the
 *   current encounter."
 * - Knobkierie: "The first time you make a successful run each turn, you
 *   may place 1 virus counter on an installed virus program."
 * - Incubator: "When your turn begins, place 1 virus counter on Incubator.
 *   [click], [trash]: Move all virus counters from Incubator to another
 *   installed virus program."
 * - Friday Chip: "Whenever you trash a Corp card, you may place 1 virus
 *   counter on Friday Chip. When your turn begins, you may move 1 hosted
 *   virus counter to a virus program."
 * - Surge: "Play only if you placed at least 1 virus counter on a program
 *   this turn. Place 2 virus counters on that program."
 * - Apocalypse: "Play only if you made a successful run on HQ, R&D and
 *   Archives this turn. Trash all installed Corp cards. Turn all installed
 *   Runner cards facedown."
 * - Joshua B. (the fifth click Surge's game needs): "When your turn begins,
 *   you may gain [click]. If you do, take 1 tag when this turn ends."
 * - Hunting Grounds (the route to the facedown cards): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 * - Corroder (icebreaker, fracter), Gordian Blade (icebreaker, decoder):
 *   icebreakers, neither one an AI. Imp (virus), Parasite (virus, trojan): virus programs.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds installs
 * the top 3 cards of the stack facedown (`rig-x`, `rig-y`, `rig-z`); with
 * a faceup match, `faceup-match` is then installed faceup from the grip.
 * The Runner's credits are set directly on that turn: how they got them is
 * not what this file is about. Each ability is then fired by the action
 * or run that fires it, and play goes on with each choice answered by the
 * option naming a facedown card if one is offered, else the faceup match,
 * else "accept", else the first option.
 *
 * Takobi and Incubator: the ability's own instructions (from the card's
 * IR) are resolved with `evalEffect`, its cost skipped, in a position
 * reached by legal moves. Takobi's trigger never places the power counters
 * its cost needs, and Incubator's move finds no counters once the [trash]
 * cost has trashed it: both are separate bugs, not tested here.
 *
 * Surge has no two-worlds test: the only legal route found to a facedown
 * program with a counter placed on it this turn is Apocalypse turning a
 * known faceup Incubator facedown, and which card was turned facedown is
 * open information (CR 8.1.4b).
 *
 * What is checked is only which card the ability acts on: a breaker's
 * strength rising at some point after the ability, or a program's virus
 * counters rising.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  effectiveBreakerStrength,
  evalEffect,
  fx,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectSameViewSequences, step, walk } from "../../helpers/walk.js";
import type { ViewRecord } from "../../helpers/walk.js";

const HG = "hunting-grounds-1";
/** The facedown card under question. */
const RIG = "rig-x";
/** A second facedown card, a match too in the facedown-only position. */
const RIG2 = "rig-y";
/** The third facedown card, always Sure Gamble. */
const FILL = "rig-z";
/** The faceup match, installed from the grip. */
const FACEUP = "faceup-match";
const FACEDOWN = [RIG, RIG2] as const;
const VIEWERS: readonly Viewer[] = ["corp", "spectator"];

/** What the ability acts on: a breaker's strength, or a program's virus counters. */
type Measure = "strength" | "virus";

/** Which cards the position holds: the two facedown cards' definitions, and whether the faceup match is installed. */
interface World {
  rig: string;
  rig2: string;
  faceup: boolean;
}

interface Case {
  title: string;
  measure: Measure;
  /** Two cards of the matching kind, for `rig-x` and `rig-y`. */
  matching: readonly [string, string];
  /** The faceup match. */
  faceupDef: string;
  /** The rest of the Runner's grip. */
  grip: readonly string[];
  /** The Corp's HQ. */
  hq?: readonly string[];
  /** The Corp's first turn, from its first action. */
  corp?: (s: GameState) => GameState;
  /**
   * From the Runner's action after the rig: play on to the ability and fire
   * it. Returns the state after, with any choice still open.
   */
  fire: (s: GameState) => GameState;
}

/** The value `measure` reads on `id` (0 when it has none). */
function valueOf(s: GameState, measure: Measure, id: string): number {
  if (measure === "virus") return s.cards[id]?.virusCounters ?? 0;
  // A copy: the engine's strength read may sync its own bookkeeping.
  return effectiveBreakerStrength(structuredClone(s), id) ?? 0;
}

/** Each option id the chooser was offered. */
function offeredNow(s: GameState): string[] {
  const choice = s.pendingChoice;
  if (!choice) return [];
  return (engineIdView(s, choice.chooser).pendingChoice?.options ?? []).map(
    (o) => o.id,
  );
}

/** The answer to the open choice: an option naming a facedown card, else the faceup match, else "accept", else the first. */
function answer(s: GameState): string | undefined {
  const ids = offeredNow(s);
  return (
    ids.find((id) => FACEDOWN.some((f) => id.includes(f))) ??
    ids.find((id) => id.includes(FACEUP)) ??
    ids.find((id) => id === "accept") ??
    ids[0]
  );
}

/** Answer each open choice (see `answer`) until none is open. */
function settle(s: GameState): GameState {
  for (let i = 0; i < 20 && s.pendingChoice; i++) {
    const id = answer(s);
    if (id === undefined) {
      throw new Error(`a choice with no option at ${s.timingKey}`);
    }
    s = act(s, { type: "choose_option", optionId: id });
  }
  return s;
}

/** Take `action` when the engine allows it now; else nothing. */
function tryAct(s: GameState, action: Action): GameState {
  return applyAction(s, action).ok ? act(s, action) : s;
}

/** Back at an action with no run in progress and no choice open. */
const atAction = (s: GameState) =>
  !s.run && !s.pendingChoice && s.timingKey.endsWith(".takeAction");

/** The Corp's clicks each take a credit, then play on (answering choices) to the Runner's action. */
function corpTurnThenRunner(s: GameState): GameState {
  s = toCorpAction(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return walk(
    s,
    (x) => x.timingKey === "runner.takeAction" && !x.run && !x.pendingChoice,
    { answer },
  );
}

/** Deal the game: the three facedown-to-be cards on top of the stack, the faceup match in the grip when `faceup`. */
function deal(c: Case, w: World): GameState {
  const s = newGame({
    hq: c.hq ?? [],
    grip: ["hunting-grounds", ...c.grip],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
  });
  putCard(s, "sure-gamble", "runner:stack", { id: FILL, index: 0 });
  putCard(s, w.rig2, "runner:stack", { id: RIG2, index: 0 });
  putCard(s, w.rig, "runner:stack", { id: RIG, index: 0 });
  if (w.faceup) putCard(s, c.faceupDef, "runner:grip", { id: FACEUP });
  return s;
}

/**
 * The Corp's first turn, then on the Runner's first turn: install Hunting
 * Grounds and trash it to install `rig-x`, `rig-y` and `rig-z` facedown,
 * then with `faceup` install the faceup match.
 */
function rig(c: Case, w: World): GameState {
  let s = deal(c, w);
  if (c.corp) s = c.corp(s);
  s = toRunnerAction(endTurn(s));
  // Set directly: the Runner's credits are not what this file is about.
  s.runner.credits = 30;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  for (const id of [RIG, RIG2, FILL]) {
    if (s.cards[id]?.zone !== "runner:installed" || s.cards[id]?.faceup) {
      throw new Error(`${id} was not installed facedown`);
    }
  }
  if (w.faceup) s = runnerInstall(toRunnerAction(s), FACEUP);
  return toRunnerAction(s);
}

/** What a played position showed: the options offered, how far each card's value rose, and the Corp's and a spectator's views. */
interface Played {
  s: GameState;
  offered: string[];
  rise: Record<string, number>;
  views: ViewRecord;
}

/** Rig the position, fire the ability, and play on to the next action with no run in progress. */
function playPosition(c: Case, w: World): Played {
  let s = rig(c, w);
  const tracked = [RIG, RIG2, ...(w.faceup ? [FACEUP] : [])];
  const base = Object.fromEntries(
    tracked.map((id) => [id, valueOf(s, c.measure, id)]),
  );
  const rise: Record<string, number> = Object.fromEntries(
    tracked.map((id) => [id, 0]),
  );
  const offered: string[] = [];
  const views: ViewRecord = new Map(VIEWERS.map((v) => [v, []]));
  const record = (x: GameState) => {
    for (const id of tracked) {
      rise[id] = Math.max(rise[id]!, valueOf(x, c.measure, id) - base[id]!);
    }
    offered.push(...offeredNow(x));
    for (const v of VIEWERS) views.get(v)!.push(getPublicView(x, v));
  };
  s = c.fire(s);
  s = walk(s, atAction, { answer, record });
  return { s, offered, rise, views };
}

/** The options offered that name a facedown card. */
const namingFacedown = (p: Played) =>
  p.offered.filter((id) => FACEDOWN.some((f) => id.includes(f)));

/**
 * Resolve `cardId`'s ability instructions (`kind`, from the card's IR)
 * directly, its cost skipped; see the file comment for why.
 */
function resolveDirectly(
  s: GameState,
  cardId: string,
  action: Parameters<typeof fx.do>[0],
): GameState {
  const r = evalEffect({ state: s, sourceId: cardId }, fx.do(action));
  if (!r.ok) throw new Error(`${action.kind}: ${r.error}`);
  return s;
}

/** The listed paid ability `abilityId` of `cardId`. */
function paid(s: GameState, cardId: string, abilityId: string) {
  return legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId === abilityId,
  );
}

const BREAKERS = ["corroder", "gordian-blade"] as const;
const VIRUSES = ["imp", "parasite"] as const;

const CASES: readonly Case[] = [
  {
    title: "The Helpful AI",
    measure: "strength",
    matching: BREAKERS,
    faceupDef: "gordian-blade",
    grip: ["the-helpful-ai"],
    fire: (s) => {
      s = runnerInstall(s, "the-helpful-ai-1");
      return tryAct(s, {
        type: "use_paid_ability",
        cardId: "the-helpful-ai-1",
        abilityId: "the-helpful-ai-boost",
      });
    },
  },
  {
    title: "Injection Attack",
    measure: "strength",
    matching: BREAKERS,
    faceupDef: "gordian-blade",
    grip: ["injection-attack"],
    fire: (s) =>
      tryAct(s, { type: "play_event", cardId: "injection-attack-1" }),
  },
  {
    title: "Dean Lister",
    measure: "strength",
    matching: BREAKERS,
    faceupDef: "gordian-blade",
    grip: ["dean-lister", "sure-gamble", "sure-gamble"],
    fire: (s) => {
      s = runnerInstall(s, "dean-lister-1");
      s = startRun(s, "hq", "movement", null);
      const ability = paid(s, "dean-lister-1", "dean-lister-boost");
      return ability ? act(s, ability) : s;
    },
  },
  {
    title: "Net-Ready Eyes",
    measure: "strength",
    matching: BREAKERS,
    faceupDef: "gordian-blade",
    grip: ["net-ready-eyes", "sure-gamble", "sure-gamble", "sure-gamble"],
    fire: (s) => {
      s = settle(runnerInstall(s, "net-ready-eyes-1"));
      s = walk(s, atAction, { answer });
      return act(s, { type: "basic_run", serverId: "hq" });
    },
  },
  {
    title: "Takobi",
    measure: "strength",
    matching: BREAKERS,
    faceupDef: "gordian-blade",
    grip: ["takobi"],
    hq: ["ice-wall"],
    corp: (s) => corpInstall(s, "ice-wall-1", { ice: "hq" }),
    fire: (s) => {
      // Runner turn 1: install Takobi and run HQ to the Ice Wall encounter
      // by legal moves. Takobi's own trigger never places the power
      // counters its cost needs (a separate bug, not tested here), so its
      // paid ability's instructions are resolved directly, the cost of 2
      // hosted power counters skipped.
      s = runnerInstall(s, "takobi-1");
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
      return resolveDirectly(s, "takobi-1", {
        kind: "pump_takobi_breaker",
        amount: 3,
      });
    },
  },
  {
    title: "Knobkierie",
    measure: "virus",
    matching: VIRUSES,
    faceupDef: "imp",
    grip: ["knobkierie"],
    fire: (s) => {
      s = runnerInstall(s, "knobkierie-1");
      return act(s, { type: "basic_run", serverId: "archives" });
    },
  },
  {
    title: "Incubator",
    measure: "virus",
    matching: VIRUSES,
    faceupDef: "imp",
    grip: ["incubator"],
    fire: (s) => {
      // Runner turn 1: install Incubator. Its counter is placed when the
      // Runner's turn 2 begins. Then its ability's instructions are
      // resolved directly while Incubator is still installed and holds its
      // counter: once the [click], [trash] cost is paid the move finds no
      // counters (a separate bug, not tested here), so the cost is skipped.
      s = runnerInstall(s, "incubator-1");
      s = corpTurnThenRunner(endTurn(s));
      if ((s.cards["incubator-1"]?.virusCounters ?? 0) < 1) {
        throw new Error("Incubator has no virus counter");
      }
      return resolveDirectly(s, "incubator-1", {
        kind: "move_virus_counters",
      });
    },
  },
  {
    title: "Friday Chip",
    measure: "virus",
    matching: VIRUSES,
    faceupDef: "imp",
    grip: ["friday-chip"],
    hq: ["pad-campaign"],
    corp: (s) => corpInstall(s, "pad-campaign-1", "new"),
    fire: (s) => {
      // Runner turn 1: install Friday Chip, run PAD Campaign's server and
      // trash it (a counter on Friday Chip). Its turn-begin ability opens
      // when the Runner's turn 2 begins.
      s = runnerInstall(s, "friday-chip-1");
      s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
      const trash = (legal: readonly Action[]) =>
        legal.find(
          (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
        );
      s = walk(s, (x) => !x.run || !!trash(legalActions(x)), { answer });
      const t = trash(legalActions(s));
      if (!t)
        throw new Error(`PAD Campaign cannot be trashed (${s.timingKey})`);
      s = walk(step(s, t), atAction, { answer });
      if ((s.cards["friday-chip-1"]?.virusCounters ?? 0) < 1) {
        throw new Error("Friday Chip has no virus counter");
      }
      s = toCorpAction(s);
      while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
      return walk(s, (x) => !!x.pendingChoice || atAction(x), {});
    },
  },
];

describe.each(CASES)(
  "$title: a facedown card is not an icebreaker or a virus program, so the ability never acts on it (CR 8.1.4a, 1.15.2b, 10.2.2a)",
  (c) => {
    const [m1, m2] = c.matching;

    it(`control: with ${c.faceupDef} installed faceup and only Sure Gamble facedown, ${c.title} acts on ${c.faceupDef}`, () => {
      const p = playPosition(c, {
        rig: "sure-gamble",
        rig2: "sure-gamble",
        faceup: true,
      });
      expect(
        p.rise[FACEUP],
        `${c.faceupDef} (faceup) ${c.measure}`,
      ).toBeGreaterThan(0);
    });

    it(`with ${m1} facedown and ${c.faceupDef} faceup, ${c.title} never offers the facedown card and acts on ${c.faceupDef} (CR 8.1.4a, 1.15.2b)`, () => {
      const p = playPosition(c, { rig: m1, rig2: "sure-gamble", faceup: true });
      expect(namingFacedown(p), "options naming a facedown card").toEqual([]);
      expect(p.rise[RIG], `${m1} (facedown) ${c.measure} rise`).toBe(0);
      expect(
        p.rise[FACEUP],
        `${c.faceupDef} (faceup) ${c.measure}`,
      ).toBeGreaterThan(0);
    });

    it(`with only facedown cards installed (${m1} and ${m2} among them), ${c.title} offers and acts on none of them (CR 8.1.4a, 1.15.2b)`, () => {
      const p = playPosition(c, { rig: m1, rig2: m2, faceup: false });
      expect(namingFacedown(p), "options naming a facedown card").toEqual([]);
      expect(p.rise[RIG], `${m1} (facedown) ${c.measure} rise`).toBe(0);
      expect(p.rise[RIG2], `${m2} (facedown) ${c.measure} rise`).toBe(0);
    });

    it(`with ${c.faceupDef} faceup, the Corp and a spectator see the same game whether the facedown card is ${m1} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const world = (rigDef: string) =>
        playPosition(c, { rig: rigDef, rig2: "sure-gamble", faceup: true });
      expectSameViewSequences(world(m1).views, world("sure-gamble").views, {
        viewers: VIEWERS,
        label: `facedown ${m1} vs facedown Sure Gamble`,
      });
    });

    it(`with only facedown cards installed, the Corp and a spectator see the same game whether one is ${m1} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const world = (rigDef: string) =>
        playPosition(c, { rig: rigDef, rig2: "sure-gamble", faceup: false });
      expectSameViewSequences(world(m1).views, world("sure-gamble").views, {
        viewers: VIEWERS,
        label: `facedown ${m1} vs facedown Sure Gamble`,
      });
    });
  },
);

describe("Surge: a program turned facedown is no longer a program, so Surge places no virus counters on it (CR 8.1.4a, 8.1.4d)", () => {
  const INCUBATOR = "incubator-1";

  /**
   * Runner turn 1: install Incubator and Joshua B. Runner turn 2 begins:
   * Incubator places a virus counter on itself (a counter placed on a
   * program this turn) and Joshua B. gives a fifth click.
   */
  function turnTwo(): GameState {
    let s = newGame({ grip: ["incubator", "joshua-b", "apocalypse", "surge"] });
    s = toRunnerAction(endTurn(s));
    // Set directly: the Runner's credits are not what this test is about.
    s.runner.credits = 30;
    s = runnerInstall(s, INCUBATOR);
    s = runnerInstall(s, "joshua-b-1");
    s = corpTurnThenRunner(s);
    if ((s.cards[INCUBATOR]?.virusCounters ?? 0) < 1) {
      throw new Error("Incubator has no virus counter");
    }
    if (s.runner.clicks !== 5) {
      throw new Error(`the Runner has ${s.runner.clicks} clicks, not 5`);
    }
    return s;
  }

  /** Play Surge if the engine allows it, then play on; return Incubator's virus counters before and after. */
  function surge(s: GameState): {
    before: number;
    after: number;
    s: GameState;
  } {
    const before = s.cards[INCUBATOR]?.virusCounters ?? 0;
    s = tryAct(s, { type: "play_event", cardId: "surge-1" });
    s = walk(s, atAction, { answer });
    return { before, after: s.cards[INCUBATOR]?.virusCounters ?? 0, s };
  }

  it("control: with Incubator still faceup, Surge places virus counters on Incubator (Surge)", () => {
    const r = surge(turnTwo());
    expect(
      r.after - r.before,
      "Incubator's new virus counters",
    ).toBeGreaterThan(0);
  });

  it("after Apocalypse turns Incubator facedown, Surge places no virus counter on it (CR 8.1.4a, 8.1.4d)", () => {
    let s = turnTwo();
    for (const server of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId: server });
      s = walk(s, atAction, { answer });
    }
    s = act(s, { type: "play_event", cardId: "apocalypse-1" });
    s = walk(s, atAction, { answer });
    if (
      s.cards[INCUBATOR]?.zone !== "runner:installed" ||
      s.cards[INCUBATOR]?.faceup
    ) {
      throw new Error("Incubator was not turned facedown");
    }
    const r = surge(s);
    expect(r.after, "virus counters on facedown Incubator").toBe(r.before);
  });
});
