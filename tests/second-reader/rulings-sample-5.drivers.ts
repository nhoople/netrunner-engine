/**
 * Second reader, the official rulings part 5 (Sneakdoor Beta to Zahya
 * Sadeghi): one driver per case in `rulings-sample-5.json`. A driver builds
 * the position, plays the listed steps and reports. It does not say what
 * should happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { hostOutsideGameIdentity } from "../../src/state/setupAndEnd/additionalIdentities.js";
import { legalActions, seedRng } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { currentMark } from "../../src/state/keywordsAndCredits/keywords.js";
import { optionIds, pick } from "../rulings/rulings-helpers.js";
import { hostCard, installCorpOnHost, putCard } from "../helpers/setup.js";
import { Board, hasOption, offered, Report } from "./harness.js";
import {
  ability,
  accessedSince,
  accessing,
  atEncounter,
  corpTurnBegins,
  corpWindow,
  debug,
  encounterOrOver,
  go,
  idle,
  legalAction as legal,
  letSubsFire,
  playRun,
  raw,
  rezOnApproach,
  run,
  runnerTurnBegins,
  runnerWindow,
  settled,
  spendClicks,
  stackOf,
  what,
} from "./driving.js";
import type { Driver, Hook } from "./driving.js";
import { drivers as part1 } from "./rulings-sample-1.drivers.js";
import { drivers as part2 } from "./rulings-sample-2.drivers.js";
import { stolenMessage } from "./rulings-sample-3.drivers.js";
import {
  overclockWhitespace,
  redTeam,
  shiroTwice,
} from "./rulings-sample-4.drivers.js";

/** Every choice is shown when debugging. */
const spy: Hook = (s) => {
  if (s.pendingChoice) debug("choice:", what(s));
  return undefined;
};

/** A program installed on a host, named for the comparison. */
function hosted(r: Report, b: Board, defId: string, hostId: string): string {
  const card = hostCard(b.s, defId, hostId, { installed: true });
  r.ids.set(card.title, card.id);
  return card.id;
}

/**
 * A board on which the Runner's turn has just begun with the mark on
 * `wanted`. The mark is random (CR 10.11.2), so the game's random stream is
 * seeded until the engine's own turn-begin step lands on that server.
 * `build` sets the board up before the turn begins; `answers` are for the
 * choices of the turn-begin step.
 */
function withMark(
  r: Report,
  wanted: "hq" | "rd" | "archives" | "not-hq",
  build: (b: Board) => void,
  answers: string[] = [],
): { b: Board; s: GameState } {
  const begin = (report: Report, seed: number) => {
    const b = new Board(report, "corp", 5);
    build(b);
    seedRng(b.s, seed);
    b.s.runner.credits = 5;
    const s = runnerTurnBegins(b.s, answers);
    s.runner.credits = 5;
    return { b, s };
  };
  const fits = (s: GameState) => {
    const mark = currentMark(s);
    return wanted === "not-hq"
      ? mark !== null && mark !== "hq"
      : mark === wanted;
  };
  for (let seed = 1; seed <= 60; seed++) {
    if (fits(begin(new Report(), seed).s)) return begin(r, seed);
  }
  throw new Error(`no seed in 60 puts the mark on ${wanted}`);
}

/** A run on R&D with Virtuoso installed and R&D the mark, on to the end of all breaches. */
function virtuosoRun(
  r: Report,
  build: (b: Board) => void,
  opts: {
    answers?: string[];
    start?: (s: GameState, b: Board) => GameState;
    begin?: string[];
  } = {},
): GameState {
  const { b, s: begun } = withMark(
    r,
    "rd",
    (x) => {
      x.rig("virtuoso");
      build(x);
    },
    opts.begin,
  );
  const from = begun.log.length;
  const s = go(
    opts.start ? opts.start(begun, b) : run(begun, "rd"),
    settled,
    opts.answers ?? [],
    spy,
  );
  r.fact("accessed", accessedSince(s, from));
  r.snap("run", s);
  return s;
}

/** Trieste Model Bioroids rezzed on the Corp's turn with Brân 1.0 chosen. */
function trieste(
  r: Report,
  build: (b: Board) => { bran: string; other?: string },
): { b: Board; s: GameState; bran: string; other?: string; card: string } {
  const b = new Board(r, "corp", 10);
  const built = build(b);
  const [card] = b.remote("trieste-model-bioroids");
  const w = corpWindow(b.s);
  const rez = offered(w, "rez_asset", card)[0];
  if (!rez) throw new Error("Trieste Model Bioroids cannot be rezzed");
  const s = go(raw(w, rez), idle, [built.bran], spy);
  s.corp.credits = 10;
  return { b, s, card, ...built };
}

/** Corroder is raised to the ice's strength and a break is tried. Returns the break's fate. */
function corroderBreak(s: GameState, corroder: string, target: number) {
  for (let i = 0; i < 8; i++) {
    const pumpIt = ability(s, corroder, "pump") ?? ability(s, corroder);
    const strength = (s.cards[corroder] as { strength?: number }).strength;
    debug("corroder:", strength, JSON.stringify(pumpIt ?? null));
    if (!pumpIt || i >= target) break;
    s = raw(s, pumpIt);
  }
  const breakIt = offered(s, "break_subroutine", corroder)[0];
  return { s: breakIt ? raw(s, breakIt) : s, broke: Boolean(breakIt) };
}

/**
 * Steelskin Scarring is trashed from the grip by Anemone with Buffer Drive
 * installed. `bufferFirst` is the order the case wants; the engine is asked
 * for it only if it offers the Runner an order.
 */
function steelskinBuffer(r: Report, bufferFirst: boolean): void {
  const b = new Board(r, "runner", 5);
  b.rig("buffer-drive");
  const [steel] = b.grip("steelskin-scarring");
  stackOf(b, 10);
  b.ice("anemone", "hq");
  let s = go(run(b.s, "hq"), encounterOrOver);
  let orderAsked = false;
  let first = "";
  s = go(
    raw(s, { type: "pass_window" }),
    settled,
    // Option ids, with the card titles only for an order question.
    bufferFirst
      ? ["Buffer Drive", "batch-bottom", "draw"]
      : ["Steelskin Scarring", "draw", "batch-bottom"],
    (x) => {
      if (!x.pendingChoice) return undefined;
      debug("choice:", what(x));
      if (optionIds(x).every((id) => id.startsWith("trigger:")))
        orderAsked = true;
      if (!first) first = x.cards[x.pendingChoice.sourceId]?.title ?? "";
      return undefined;
    },
  );
  debug("steelskin:", orderAsked, first, steel);
  // With no order offered, the engine resolves Steelskin Scarring's ability
  // first; the case that needs Buffer Drive first cannot then be played.
  if (bufferFirst && !orderAsked && first !== "Buffer Drive") {
    const why =
      "the engine resolves Steelskin Scarring's ability before Buffer Drive's and offers the Runner no order, so the step 'Buffer Drive first' cannot be played";
    r.cannotObserve("zone(Steelskin Scarring)", why);
    r.cannotObserve("runner.grip", why);
  }
  r.snap("damage", s);
}

/**
 * The Twinning with some source of credits on an installed card or an
 * identity, spent on Corroder's strength ability: outside a run, or in an
 * encounter with Ice Wall.
 */
function twinningBoost(
  r: Report,
  build: (b: Board) => { purse: string; corroder: string },
  inEncounter: boolean,
): void {
  const b = new Board(r, "runner", 5);
  b.rig("the-twinning");
  const { purse, corroder } = build(b);
  let w: GameState;
  if (inEncounter) {
    b.ice("ice-wall", "hq");
    w = go(run(b.s, "hq"), encounterOrOver);
    if (!atEncounter(w))
      throw new Error("the encounter with Ice Wall was not reached");
  } else {
    w = runnerWindow(b.s);
  }
  debug("twinning boost:", JSON.stringify(offered(w, "use_paid_ability")));
  const pumpIt = ability(w, corroder, "pump") ?? ability(w, corroder);
  r.fact("legal(boost)", Boolean(pumpIt));
  r.snap(
    "boost",
    pumpIt ? go(raw(w, pumpIt), (x) => !x.pendingChoice, [purse, "1"], spy) : w,
  );
}

/** Whitespace on HQ and a credit pool. */
function whitespace(r: Report, credits: number, hq: boolean): void {
  const b = new Board(r, "runner", credits);
  b.ice("whitespace", "hq");
  if (hq) b.hq("hedge-fund");
  const s = go(run(b.s, "hq"), encounterOrOver);
  r.snap("run", go(raw(s, { type: "pass_window" }), idle));
}

/** Asteroid Belt with advancement counters is rezzed during a Tread Lightly run. */
function treadLightly(r: Report, counters: number, credits: number): void {
  const b = new Board(r, "runner", 5);
  const belt = b.ice("asteroid-belt", "hq", false);
  b.card(belt).advancementCounters = counters;
  b.s.corp.credits = credits;
  const [tread] = b.grip("tread-lightly");
  // The run is stepped without walking on, so a rez the Corp cannot pay for shows as not offered.
  let s = raw(b.s, { type: "play_event", cardId: tread!, serverId: "hq" });
  let approached = false;
  for (let i = 0; i < 8 && s.run; i++) {
    if (s.timingKey === "run.approachPaw") approached = true;
    if (offered(s, "rez_ice", belt).length) break;
    if (approached && i > 0 && s.timingKey !== "run.approachPaw") break;
    if (!legal(s, "pass_window")) break;
    s = raw(s, { type: "pass_window" });
  }
  if (!approached)
    throw new Error("the approach of Asteroid Belt was never reached");
  const rez = offered(s, "rez_ice", belt)[0];
  r.fact("legal(rez)", Boolean(rez));
  r.snap("rez", rez ? raw(s, rez) : s);
}

/** Tranquilizer hosted on Ice Wall with some virus counters. */
function tranquilizer(
  r: Report,
  side: "corp" | "runner",
  counters: number,
  rezzed = true,
) {
  const b = new Board(r, side, 5);
  const wall = b.ice("ice-wall", "hq", rezzed);
  const tranq = hosted(r, b, "tranquilizer", wall);
  b.card(tranq).virusCounters = counters;
  return { b, wall, tranq };
}

export const drivers: Record<string, Driver> = {
  "sneakdoor-beta#1": (r) => part2["crisium-grid#4"]!(r),
  "sneakdoor-beta#2": (r) => part2["crisium-grid#5"]!(r),

  "sneakdoor-beta#3": (r) => {
    const b = new Board(r, "runner", 5);
    const door = b.rig("sneakdoor-beta");
    b.ice("ballista", "archives");
    b.archives("pad-campaign");
    b.hq("hedge-fund");
    const from = b.s.log.length;
    let s = go(raw(b.s, ability(b.s, door)!), encounterOrOver);
    s = go(raw(s, { type: "pass_window" }), idle, ["trash", door], (x) => {
      const pickProgram = legal(x, "choose_trash_program", door);
      return pickProgram ? raw(x, pickProgram) : spy(x);
    });
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "sneakdoor-beta#4": (r) => redTeam(r),

  "sportsmetal-go-big-or-go-home#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", "sportsmetal-go-big-or-go-home");
    b.rd(
      "hostile-takeover",
      "hedge-fund",
      "pad-campaign",
      "ice-wall",
      "enigma",
    );
    const [jail] = b.grip("jailbreak");
    stackOf(b, 5);
    const from = b.s.log.length;
    const s = go(playRun(b.s, jail!, "rd"), idle, ["draw2", "draw"], spy);
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "sportsmetal-go-big-or-go-home#1#b": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", "sportsmetal-go-big-or-go-home");
    const twin = b.rig("the-twinning");
    b.card(twin).powerCounters = 2;
    b.rd(
      "hedge-fund",
      "pad-campaign",
      "hostile-takeover",
      "ice-wall",
      "enigma",
    );
    const [jail] = b.grip("jailbreak");
    stackOf(b, 5);
    const from = b.s.log.length;
    const s = go(
      playRun(b.s, jail!, "rd"),
      idle,
      ["2", "accept", "draw2", "draw"],
      spy,
    );
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "stavka#1": (r) => {
    const { s: stolen } = stolenMessage(r, "stavka", (b) => {
      b.remote("pad-campaign");
    });
    const pad = r.ids.get("PAD Campaign")!;
    r.snap("steal", stolen);
    debug("stavka:", what(stolen));
    const trash = optionIds(stolen).find((id) => id === `trash:${pad}`);
    r.fact("legal(ability)", Boolean(trash), "ability");
    // The choice is applied without walking on, so the strength is read while the run is still on.
    const s = trash
      ? raw(stolen, { type: "choose_option", optionId: trash })
      : stolen;
    if (trash && !s.run) {
      r.cannotObserve(
        "strength(Stavka)",
        "the steal was the last access, so the engine ends the run inside the step that resolves Stavka's ability; its strength 'for the remainder of the run' cannot be read",
      );
    }
    r.snap("ability", s);
  },

  "steelskin-scarring#1": (r) => {
    const b = new Board(r, "runner", 5);
    const [steel] = b.grip("steelskin-scarring");
    stackOf(b, 10);
    r.snap(
      "play",
      go(raw(b.s, { type: "play_event", cardId: steel! }), idle, [], spy),
    );
  },

  "steelskin-scarring#2": (r) => {
    const b = new Board(r, "runner", 5);
    const [steel] = b.grip(
      "steelskin-scarring",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    );
    stackOf(b, 10);
    let discarded = false;
    const s = corpTurnBegins(
      spendClicks(b.s),
      [],
      (x) => {
        if (!legal(x, "discard_to_hand_size") || discarded) return spy(x);
        discarded = true;
        return raw(x, { type: "discard_to_hand_size", cardIds: [steel!] });
      },
      true,
    );
    if (!discarded) throw new Error("the discard step never asked for a card");
    r.snap("end", s);
  },

  "steelskin-scarring#3": (r) => steelskinBuffer(r, true),
  "steelskin-scarring#3#b": (r) => steelskinBuffer(r, false),

  "steelskin-scarring#4": (r) => {
    const b = new Board(r, "runner", 5);
    const [labor] = b.grip("labor-rights");
    stackOf(b, 10, ["steelskin-scarring"]);
    const gambles = b.heap("sure-gamble", "sure-gamble", "sure-gamble");
    const s = go(
      raw(b.s, { type: "play_event", cardId: labor! }),
      idle,
      ["accept", "draw", ...gambles, "choose-cards-done"],
      spy,
    );
    r.fact("runner.stack", s.runner.deck.length);
    r.snap("play", s);
  },

  "stoneship-chart-room#1": (r) => {
    const b = new Board(r, "runner", 5);
    const ship = b.rig("stoneship-chart-room");
    const hotel = b.rig("earthrise-hotel");
    b.loaded(hotel, "powerCounters", 3);
    const w = runnerWindow(b.s);
    debug("stoneship:", JSON.stringify(offered(w, "use_paid_ability", ship)));
    const charge = ability(w, ship, "charge");
    if (!charge)
      throw new Error("Stoneship Chart Room's charge ability is not offered");
    r.snap("charge", go(raw(w, charge), idle, [hotel], spy));
  },

  "stoneship-chart-room#2": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "lat-ethical-freelancer");
    const ship = b.rig("stoneship-chart-room");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    stackOf(b, 10);
    b.hq(...Array.from({ length: 5 }, () => "hedge-fund"));
    let used = false;
    const s = corpTurnBegins(
      spendClicks(b.s),
      ["accept", "draw"],
      (x) => {
        // The window after the discard step (CR 5.7.2b).
        if (x.timingKey !== "runner.discardPaw" || used) return spy(x);
        const draw = ability(x, ship, "draw");
        if (!draw) return undefined;
        used = true;
        return raw(x, draw);
      },
      true,
    );
    r.fact("legal(end)", used);
    r.snap("end", s);
  },

  "tao-salonga-telepresence-magician#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "tao-salonga-telepresence-magician");
    const shiro = b.ice("shiro", "rd");
    b.rd("hostile-takeover");
    const wall = b.ice("ice-wall", "hq", false);
    b.hq("hedge-fund");
    const from = b.s.log.length;
    let s = go(run(b.s, "rd"), encounterOrOver);
    const order = s.corp.deck.slice(0, 3);
    let asked = false;
    s = letSubsFire(
      s,
      [
        ...order.map((id) => `rd-arrange:${id}`),
        "breach",
        // The option's id, not the word "swap": the decline's label holds
        // that word too. Tāo's ice are picked one at a time (area 3).
        `tenma:${shiro}`,
        `tenma:${wall}`,
      ],
      (x) => {
        const ids = optionIds(x);
        if (ids.includes(`tenma:${shiro}`) && ids.includes(`tenma:${wall}`)) {
          asked = true;
        }
        if (x.pendingChoice) debug("choice:", what(x));
        return (
          !x.pendingChoice && (!x.run || x.timingKey === "run.jackOutWindow")
        );
      },
    );
    r.fact("legal(swap)", asked, "swap");
    r.snap("swap", s);
    s = go(s, idle, [], spy);
    r.fact("accessed", accessedSince(s, from), "on");
    r.snap("on", s);
  },

  "tao-salonga-telepresence-magician#2": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "tao-salonga-telepresence-magician");
    const [center] = b.remote("awakening-center", true);
    const ravana = b.remember(installCorpOnHost(b.s, "ravana-1-0", center).id);
    const [, steal] = b.remote("hostile-takeover");
    const bran = b.ice("bran-1-0", "hq", true);
    const ansel = b.ice("ansel-1-0", "rd", false);
    const wall = b.ice("ice-wall", "archives", true);
    // Steal Hostile Takeover and stop at Tāo Salonga's first pick.
    const stolen = go(
      run(b.s, steal),
      (x) => idle(x) || hasOption(x, "tenma:"),
      ["accept", "steal"],
      (x) => {
        if (x.pendingChoice) debug("tao:", what(x));
        return undefined;
      },
    );
    r.snap("steal", stolen);
    // Tāo's ice are picked one at a time (area 3): a swap is offered when
    // picking either piece first offers the other.
    const offers = (one: string, other: string): boolean =>
      [
        [one, other],
        [other, one],
      ].some(
        ([first, second]) =>
          hasOption(stolen, `tenma:${first}`) &&
          hasOption(pick(stolen, `tenma:${first}`), `tenma:${second}`),
      );
    r.fact("legal(unrezzed)", offers(ansel, ravana), "unrezzed");
    r.snap("unrezzed", stolen);
    r.fact("legal(wall)", offers(wall, ravana), "wall");
    r.snap("wall", stolen);
    const canSwap = offers(bran, ravana);
    r.fact("legal(bran)", canSwap, "bran");
    const first = hasOption(stolen, `tenma:${bran}`) ? bran : ravana;
    const s = canSwap
      ? go(
          pick(
            pick(stolen, `tenma:${first}`),
            `tenma:${first === bran ? ravana : bran}`,
          ),
          idle,
        )
      : stolen;
    r.snap("bran", s);
  },

  "test-run#1": (r) => testRun(r, true),
  "test-run#1#b": (r) => testRun(r, false),

  "the-twinning#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("the-twinning");
    const pad = b.rig("prepaid-voicepad");
    b.card(pad).recurringCredits = 1;
    const [gamble] = b.grip("sure-gamble");
    debug(
      "voicepad:",
      JSON.stringify(offered(b.s, "play_event")).slice(0, 300),
    );
    r.snap(
      "play",
      go(
        raw(b.s, { type: "play_event", cardId: gamble! }),
        idle,
        [pad, "1"],
        spy,
      ),
    );
  },

  "the-twinning#3": (r) =>
    twinningBoost(
      r,
      (b) => {
        const smoke = b.identity(
          "runner",
          "ele-smoke-scovak-cynosure-of-the-net",
        );
        b.card(smoke).recurringCredits = 1;
        return { purse: smoke, corroder: b.rig("corroder") };
      },
      true,
    ),

  "the-twinning#4": (r) =>
    twinningBoost(
      r,
      (b) => {
        b.identity("runner", "quetzal-free-spirit");
        const dj = b.rig("dj-fenris");
        const smoke = b.hostedOn("ele-smoke-scovak-cynosure-of-the-net", dj);
        // DJ Fenris gains the hosted identity's text, as he does when the
        // Runner installs him.
        hostOutsideGameIdentity(b.s, dj, smoke);
        b.card(dj).recurringCredits = 1;
        return { purse: dj, corroder: b.rig("corroder") };
      },
      true,
    ),

  "the-twinning#5": (r) => twinningVirtuoso(r),

  "the-twinning#6": (r) =>
    twinningBoost(
      r,
      (b) => {
        const flame = b.rig("flame-out");
        b.card(flame).hostedCredits = 9;
        return { purse: flame, corroder: hosted(r, b, "corroder", flame) };
      },
      false,
    ),

  "the-twinning#7": (r) => {
    const b = new Board(r, "runner", 0);
    const poemu = b.rig("paladin-poemu");
    b.card(poemu).hostedCredits = 3;
    const [twin] = b.grip("the-twinning");
    const install = legal(b.s, "basic_install", twin!);
    debug(
      "poemu:",
      JSON.stringify(offered(b.s, "basic_install")).slice(0, 300),
    );
    r.snap(
      "install",
      install ? go(raw(b.s, install), idle, [poemu, "3"], spy) : b.s,
    );
  },

  "thunder-art-gallery#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("citadel-sanctuary");
    b.rig("thunder-art-gallery");
    b.rig("autoscripter");
    const [sucker] = b.grip("datasucker");
    b.s.runner.tags = 1;
    let boosts = 0;
    const s = corpTurnBegins(
      spendClicks(b.s),
      ["accept", sucker!],
      (x) => {
        const boost = legalActions(x).filter((a) => a.type === "boost_trace");
        if (!boost.length) return spy(x);
        // The Corp boosts first and spends nothing; the Runner then spends 1.
        boosts += 1;
        const want = boosts === 1 ? 0 : 1;
        const pickBoost = boost.find(
          (a) => (a as { credits: number }).credits === want,
        );
        return pickBoost ? raw(x, pickBoost) : undefined;
      },
      true,
    );
    debug("gallery:", boosts, s.runner.tags, s.runner.clicks);
    r.snap("end", s);
  },

  "tranquilizer#1": (r) => {
    const { b } = tranquilizer(r, "corp", 2);
    r.snap("begin", runnerTurnBegins(b.s, [], spy));
  },

  "tranquilizer#2": (r) => {
    const { b } = tranquilizer(r, "runner", 2);
    const [hive] = b.grip("hivemind");
    r.snap(
      "install",
      go(raw(b.s, legal(b.s, "basic_install", hive!)!), idle, [], spy),
    );
  },

  "tranquilizer#3": (r) => part1["cookbook#1"]!(r),
  "tranquilizer#3#b": (r) => part1["cookbook#1-b"]!(r),

  "tranquilizer#4": (r) => {
    const { b, wall } = tranquilizer(r, "runner", 3, false);
    b.s.config.stopAfterFirstCycle = false;
    let s = go(rezOnApproach(run(b.s, "hq"), wall), idle);
    r.snap("rez", s);
    s = runnerTurnBegins(
      corpTurnBegins(spendClicks(s), [], undefined, true),
      [],
      spy,
    );
    r.snap("next", s);
  },

  "tread-lightly#1": (r) => treadLightly(r, 4, 0),
  "tread-lightly#1#b": (r) => treadLightly(r, 3, 5),

  "trieste-model-bioroids#1": (r) => {
    const built = trieste(r, (b) => ({ bran: b.ice("bran-1-0", "rd") }));
    // The board goes on from the state in which Trieste Model Bioroids is rezzed.
    built.b.s = built.s;
    const corroder = built.b.rig("corroder");
    const [shutdown] = built.b.grip("emergency-shutdown");
    let s = runnerTurnBegins(built.b.s);
    s.runner.credits = 10;
    s.corp.credits = 10;
    s = go(run(s, "hq"), idle);
    s = go(
      raw(s, { type: "play_event", cardId: shutdown! }),
      idle,
      [built.bran],
      spy,
    );
    r.snap("shutdown", s);
    s = go(rezOnApproach(run(s, "rd"), built.bran), encounterOrOver);
    if (!atEncounter(s)) {
      throw new Error("the encounter with Brân 1.0 was not reached");
    }
    const { s: after, broke } = corroderBreak(s, corroder, 4);
    r.fact("legal(run)", broke, "run");
    r.snap("run", after);
  },

  "trieste-model-bioroids#2": (r) => {
    const built = trieste(r, (b) => {
      const bran = b.ice("bran-1-0", "rd");
      const other = b.ice("ansel-1-0", "hq");
      return { bran, other };
    });
    const b = built.b;
    b.s = built.s;
    b.s.corp.credits = 5;
    const corroder = b.rig("corroder");
    const [divert] = b.hq("divert-power");
    let ansel = false;
    let derezOffered = false;
    let s = go(
      raw(b.s, { type: "play_operation", cardId: divert! }),
      idle,
      [
        `derez-any:${built.card}`,
        "done-derez-any",
        built.card,
        built.other!,
        "decline",
      ],
      (x) => {
        if (hasOption(x, `derez-any:${built.card}`)) derezOffered = true;
        // Trieste Model Bioroids' own choice of ice, made again when it is rezzed again.
        if (
          x.pendingChoice?.sourceId === built.card &&
          hasOption(x, built.other!)
        ) {
          ansel = true;
        }
        return spy(x);
      },
    );
    debug("divert:", derezOffered, ansel, s.cards[built.card]!.rezzed);
    r.fact("legal(divert)", ansel, "divert");
    r.snap("divert", s);
    s = runnerTurnBegins(s);
    s.runner.credits = 10;
    s = go(run(s, "rd"), encounterOrOver);
    if (!atEncounter(s)) {
      throw new Error("the encounter with Brân 1.0 was not reached");
    }
    const { s: after, broke } = corroderBreak(s, corroder, 4);
    r.fact("legal(run)", broke, "run");
    r.snap("run", after);
  },

  "trieste-model-bioroids#3": (r) => {
    // Any break the engine offers that is not the ice's own click ability.
    const quetzalBreak = (x: GameState): boolean =>
      legalActions(x).some(
        (a) =>
          a.type === "use_identity_ability" ||
          a.type === "break_subroutine" ||
          (a.type === "use_paid_ability" && a.cardId === x.runner.identityId),
      );
    // Control: without Trieste Model Bioroids, Quetzal's break must be on offer.
    const plain = new Board(new Report(), "runner", 5);
    plain.identity("runner", "quetzal-free-spirit");
    plain.ice("bran-1-0", "hq");
    if (!quetzalBreak(go(run(plain.s, "hq"), encounterOrOver))) {
      throw new Error("Quetzal's break is not offered against Brân 1.0 at all");
    }
    const built = trieste(r, (b) => {
      b.identity("runner", "quetzal-free-spirit");
      return { bran: b.ice("bran-1-0", "hq") };
    });
    let s = runnerTurnBegins(built.s);
    s = go(run(s, "hq"), encounterOrOver);
    if (!atEncounter(s)) {
      throw new Error("the encounter with Brân 1.0 was not reached");
    }
    r.fact("legal(break)", quetzalBreak(s));
    r.snap("break", s);
  },

  "trieste-model-bioroids#3#b": (r) => {
    const built = trieste(r, (b) => ({ bran: b.ice("bran-1-0", "hq") }));
    let s = runnerTurnBegins(built.s);
    s = go(run(s, "hq"), encounterOrOver);
    if (!atEncounter(s))
      throw new Error("the encounter with Brân 1.0 was not reached");
    const click = legal(s, "break_bioroid_subroutine");
    r.fact("legal(break)", Boolean(click));
    r.snap("break", click ? raw(s, click) : s);
  },

  "unity#1": (r) => {
    const b = new Board(r, "runner", 5);
    const unity = b.rig("unity");
    b.rig("corroder");
    // The engine offers a strength ability only in an encounter (the case names none).
    b.ice("enigma", "hq");
    const w = go(run(b.s, "hq"), encounterOrOver);
    const pumpIt = ability(w, unity, "pump") ?? ability(w, unity);
    if (!pumpIt) throw new Error("Unity's strength ability is not offered");
    r.snap("boost", raw(w, pumpIt));
  },

  "verbal-plasticity#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("verbal-plasticity");
    b.rig("the-class-act");
    stackOf(b, 10);
    const s = go(raw(b.s, { type: "basic_draw" }), idle, [], (x) => {
      if (!x.pendingChoice) return undefined;
      debug("choice:", what(x));
      // The Class Act: the first card it shows goes to the bottom.
      return raw(x, { type: "choose_option", optionId: optionIds(x)[0]! });
    });
    r.fact("runner.stack", s.runner.deck.length);
    r.snap("draw", s);
  },

  "virtuoso#1": (r) => {
    const b = new Board(r, "corp", 5);
    b.rig("virtuoso");
    const [carnivore] = b.grip("carnivore");
    b.s.runner.credits = 5;
    let s = runnerTurnBegins(b.s);
    s.runner.credits = 5;
    const first = currentMark(s);
    r.fact("mark.set", first !== null, "begin");
    r.snap("begin", s);
    s = go(raw(s, legal(s, "basic_install", carnivore!)!), idle, [], spy);
    r.fact(
      "mark.unchanged",
      first !== null && currentMark(s) === first,
      "replace",
    );
    r.snap("replace", s);
  },

  "virtuoso#2": (r) => {
    const b = new Board(r, "runner", 5);
    const [virtuoso] = b.grip("virtuoso");
    b.hq("hedge-fund", "hedge-fund");
    b.rd("pad-campaign");
    let s = go(raw(b.s, legal(b.s, "basic_install", virtuoso!)!), idle);
    r.fact("mark.set", currentMark(s) !== null, "install");
    r.snap("install", s);
    const from = s.log.length;
    for (const server of ["rd", "hq", "archives"])
      s = go(run(s, server), settled);
    r.fact("accessed", accessedSince(s, from), "runs");
    r.snap("runs", s);
  },

  "virtuoso#3": (r) => {
    // A seed whose mark is not HQ: with 1 card in HQ, Virtuoso's additional card there would not show.
    const { s: begun } = withMark(
      r,
      "not-hq",
      (b) => {
        b.rig("virtuoso");
        b.rig("info-bounty");
        b.hq("hedge-fund");
        b.rd("pad-campaign");
        b.archives("ice-wall");
      },
      ["Virtuoso", "Info Bounty"],
    );
    r.fact("mark.set", currentMark(begun) !== null, "begin");
    r.snap("begin", begun);
    const from = begun.log.length;
    const s = go(
      run(begun, currentMark(begun)!),
      settled,
      ["Virtuoso", "Info Bounty"],
      spy,
    );
    // Off HQ, Virtuoso's ability shows as a breach of HQ: its one card is accessed.
    r.fact(
      "virtuoso.applied",
      accessedSince(s, from).includes("Hedge Fund"),
      "run",
    );
    r.snap("run", s);
  },

  "virtuoso#4": (r) => {
    virtuosoRun(
      r,
      (b) => {
        b.rd("hedge-fund", "hedge-fund", "hedge-fund");
        b.hq("pad-campaign", "pad-campaign");
        b.grip("jailbreak");
        stackOf(b, 5);
      },
      {
        start: (s) => playRun(s, r.ids.get("Jailbreak")!, "rd"),
        // Jailbreak's "if successful" ability first, of the two pending
        // (CR 9.2.8d); then the breach.
        answers: ["Jailbreak", "breach"],
      },
    );
  },

  "virtuoso#5": (r) => {
    virtuosoRun(
      r,
      (b) => {
        b.identity("runner", "zahya-sadeghi-versatile-smuggler");
        b.rd("hedge-fund");
        b.hq("pad-campaign");
      },
      { answers: ["Virtuoso", "Zahya", "accept", "gain"] },
    );
  },

  "virtuoso#6": (r) => {
    virtuosoRun(r, (b) => {
      b.ice("ice-wall", "rd");
      b.hq("hedge-fund");
    });
  },

  "virtuoso#7": (r) => {
    const { s: begun } = withMark(r, "rd", (b) => {
      b.rig("virtuoso");
      putCard(b.s, "virtuoso", "runner:grip", { id: "virtuoso-second" });
      b.rd("pad-campaign");
      b.hq("hedge-fund");
    });
    const from = begun.log.length;
    let s = go(run(begun, "rd"), settled, [], spy);
    r.fact("accessed", accessedSince(s, from), "first");
    r.snap("first", s);
    s = go(
      raw(s, legal(s, "basic_install", "virtuoso-second")!),
      idle,
      [],
      spy,
    );
    s = go(run(s, "rd"), settled, [], spy);
    r.fact("accessed", accessedSince(s, from), "again");
    r.snap("again", s);
  },

  "virtuoso#8": (r) => {
    virtuosoRun(
      r,
      (b) => {
        b.rig("security-testing");
        b.rd("pad-campaign");
        b.hq("hedge-fund");
      },
      {
        begin: ["server:rd", "Virtuoso", "Security Testing"],
        answers: ["Security Testing", "security-testing", "Virtuoso"],
      },
    );
  },

  "virtuoso#9": (r) => {
    const { s: begun } = withMark(r, "rd", (b) => {
      b.rig("virtuoso");
      b.rd("pad-campaign");
      b.ice("ice-wall", "hq");
      b.hq("ganked");
      b.root("sansan-city-grid", "hq");
    });
    const ganked = r.ids.get("Ganked!")!;
    const wall = r.ids.get("Ice Wall")!;
    const from = begun.log.length;
    // Ganked! is accessed before the upgrade in the root; the Corp uses it on Ice Wall.
    const { s: breached } = accessing(run(begun, "rd"), {
      until: (x) => idle(x),
      choose: (_x, ids) => ids.find((id) => id === ganked) ?? ids[0],
      answers: ["trash-encounter", wall],
    });
    const s = go(breached, settled, ["trash-encounter", wall], spy);
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "virtuoso#10": (r) => twinningVirtuoso(r),

  "virtuoso#11": (r) => {
    virtuosoRun(r, (b) => {
      b.rig("docklands-pass");
      b.rd("pad-campaign");
      b.hq("hedge-fund", "hedge-fund");
    });
  },

  "virtuoso#11#b": (r) => {
    const { s: begun } = withMark(r, "hq", (b) => {
      b.rig("virtuoso");
      b.hq("hedge-fund", "hedge-fund");
    });
    const from = begun.log.length;
    const s = go(run(begun, "hq"), settled, [], spy);
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "vrcation#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.s.runner.clicks = 1;
    const [trip] = b.grip("vrcation");
    stackOf(b, 10);
    const can = offered(b.s, "play_event", trip).length > 0;
    r.fact("legal(play)", can);
    r.snap(
      "play",
      can
        ? go(
            raw(b.s, { type: "play_event", cardId: trip! }),
            (x) => !x.pendingChoice && x.timingKey !== "runner.actionPaw",
          )
        : b.s,
    );
  },

  "wave#1": (r) => {
    const { s: stolen } = stolenMessage(r, "wave", (b) => {
      b.rd("ice-wall");
    });
    const wall = r.ids.get("Ice Wall")!;
    r.snap("steal", stolen);
    debug("wave:", what(stolen));
    // A yes/no alone is not enough: Wave's ability counts as offered when a
    // choice lists the ice or the search, or the ice ends up in HQ.
    let listed = hasOption(stolen, wall) || hasOption(stolen, "search");
    const s = go(stolen, idle, ["search", "accept", wall], (x) => {
      if (hasOption(x, wall) || hasOption(x, "search")) listed = true;
      return spy(x);
    });
    r.fact(
      "legal(ability)",
      listed || s.cards[wall]?.zone === "corp:hq",
      "ability",
    );
    r.snap("ability", s);
  },

  "whitespace#1": (r) => whitespace(r, 9, false),
  "whitespace#1#b": (r) => whitespace(r, 10, true),
  "whitespace#2": (r) => overclockWhitespace(r, 3, true),
  "whitespace#3": (r) => overclockWhitespace(r, 8, false),

  "wildcat-strike#1": (r) => {
    const b = new Board(r, "runner", 5);
    const [strike] = b.grip("wildcat-strike");
    stackOf(b, 2);
    let chooser = "nobody";
    let drawOffered = false;
    const s = go(
      raw(b.s, { type: "play_event", cardId: strike! }),
      idle,
      ["draw"],
      (x) => {
        if (x.pendingChoice) {
          debug("choice:", what(x));
          chooser = x.pendingChoice.chooser;
          if (hasOption(x, "draw")) drawOffered = true;
        }
        return undefined;
      },
    );
    r.fact("chooser(play)", chooser);
    r.fact("legal(play)", drawOffered);
    r.snap("play", s);
  },

  "zahya-sadeghi-versatile-smuggler#1": (r) =>
    shiroTwice(
      r,
      (b) => void b.identity("runner", "zahya-sadeghi-versatile-smuggler"),
    ),

  "zahya-sadeghi-versatile-smuggler#2": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "zahya-sadeghi-versatile-smuggler");
    b.ice("ice-wall", "hq");
    b.ice("otoroshi", "hq");
    const [pad] = b.remote("pad-campaign");
    const from = b.s.log.length;
    let s = go(run(b.s, "hq"), encounterOrOver);
    s = go(
      raw(s, { type: "pass_window" }),
      settled,
      [`otoroshi:${pad}:3`, "access-card", "gain"],
      spy,
    );
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },
};

/** Test Run installs Corroder; with Rejig it is picked up and installed again. */
function testRun(r: Report, rejig: boolean): void {
  const b = new Board(r, "runner", 5);
  const [test, again] = b.grip("test-run", ...(rejig ? ["rejig"] : []));
  const [corroder] = stackOf(b, 6, ["corroder"]);
  b.s.config.stopAfterFirstCycle = false;
  let s = go(
    raw(b.s, { type: "play_event", cardId: test! }),
    idle,
    ["stack", corroder!, "accept"],
    spy,
  );
  r.snap("test", s);
  if (rejig) {
    debug(
      "rejig:",
      JSON.stringify(offered(s, "play_event", again)).slice(0, 300),
    );
    s = go(
      raw(s, { type: "play_event", cardId: again! }),
      idle,
      [corroder!, corroder!],
      spy,
    );
    r.snap("rejig", s);
  }
  r.snap("end", corpTurnBegins(spendClicks(s), [], spy, true));
}

/** Virtuoso and The Twinning with 4 counters: a run on R&D, the mark. */
function twinningVirtuoso(r: Report): void {
  virtuosoRun(
    r,
    (b) => {
      const twin = b.rig("the-twinning");
      b.card(twin).powerCounters = 4;
      b.rd("hedge-fund", "hedge-fund", "hedge-fund");
      b.hq("pad-campaign", "pad-campaign", "pad-campaign");
    },
    { answers: ["2", "accept", "Virtuoso", "2", "accept"] },
  );
}
