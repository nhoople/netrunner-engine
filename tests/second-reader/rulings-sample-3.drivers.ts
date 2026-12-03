/**
 * Second reader, the official rulings part 3 (DZMZ Optimizer to Oaktown
 * Renovation): one driver per case in `rulings-sample-3.json`. A driver
 * builds the position, plays the listed steps and reports. It does not say
 * what should happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { cloneState, legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { currentMark } from "../../src/state/keywordsAndCredits/keywords.js";
import { clearRd, optionIds } from "../rulings/rulings-helpers.js";
import { hostCard, installCorpOnHost } from "../helpers/setup.js";
import { Board, hasOption, offered } from "./harness.js";
import type { Report } from "./harness.js";
import {
  ability,
  accessedSince,
  accessing,
  atEncounter,
  CENTRALS,
  corpTurnBegins,
  corpWindow,
  debug,
  encounterOrOver,
  go,
  handOver,
  idle,
  legalAction as legal,
  letSubsFire,
  playRun,
  raw,
  rezOnApproach,
  run,
  runnerTurnBegins,
  runnerWindow,
  sabotage,
  settled,
  spendClicks,
  toAccessOf,
  what,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { crisiumShutdown } from "./rulings-sample-2.drivers.js";

/** Esâ Afontov suffers core damage from Hákarl 1.0 and sabotages 2. */
function esa(
  r: Report,
  opts: {
    hq: number;
    rd?: number;
    take: number;
    fewest?: boolean;
    top?: string[];
    demolisher?: boolean;
  },
): void {
  const b = new Board(r, "runner", 5);
  b.identity("runner", "esa-afontov-eco-insurrectionist");
  if (opts.demolisher) b.rig("demolisher");
  // The position's server has an empty root; the helper needs a card there. The run ends at the ice.
  const [, remote] = b.remote("sansan-city-grid");
  b.ice("hakarl-1-0", remote);
  b.grip("sure-gamble", "sure-gamble", "sure-gamble");
  b.stack("easy-mark", "easy-mark");
  const hand = b.hq(...Array.from({ length: opts.hq }, () => "hedge-fund"));
  if (opts.rd !== undefined) {
    clearRd(b.s);
    b.rd(...Array.from({ length: opts.rd }, () => "ice-wall"));
  }
  if (opts.top) b.rd(...opts.top);
  let s = go(run(b.s, remote), encounterOrOver);
  s = go(
    raw(s, { type: "pass_window" }),
    idle,
    ["accept", "draw", "Esâ"],
    sabotage(hand.slice(0, opts.take), opts.fewest),
  );
  r.fact("corp.rd", s.corp.deck.length);
  r.snap("run", s);
}

/** A remote with Send a Message behind one unrezzed ice: stolen, and the ice rezzed. */
export function stolenMessage(
  r: Report,
  iceDef: string,
  build?: (b: Board) => void,
) {
  const b = new Board(r, "runner", 5);
  const [, remote] = b.remote("send-a-message");
  const ice = b.ice(iceDef, remote, false);
  build?.(b);
  const s = go(
    run(b.s, remote),
    (x) => idle(x) || (Boolean(x.pendingChoice) && !hasOption(x, ice)),
    ["accept", ice],
    (x) => {
      if (x.pendingChoice) debug("message:", what(x));
      return undefined;
    },
  );
  return { b, s, ice, remote };
}

/** Light the Fire! used on a remote server. */
function lightTheFire(
  r: Report,
  build: (b: Board) => { server: string; answers?: string[] },
  label = "run",
): { s: GameState; from: number } {
  const b = new Board(r, "runner", 5);
  const fire = b.rig("light-the-fire");
  b.grip("sure-gamble", "sure-gamble");
  const { server, answers } = build(b);
  const from = b.s.log.length;
  const use = ability(b.s, fire, server) ?? ability(b.s, fire);
  debug("ltf:", JSON.stringify(offered(b.s, "use_paid_ability", fire)));
  let s = raw(b.s, { ...use!, serverId: server } as never);
  s = go(s, idle, [server, ...(answers ?? [])]);
  r.fact("accessed", accessedSince(s, from), label);
  r.snap(label, s);
  return { s, from };
}

/** Archangel accessed from HQ and paid for; the Runner tries a strength-lowering program. */
function archangel(r: Report, program: string): void {
  const b = new Board(r, "runner", 5);
  const tool = b.rig(program);
  b.card(tool).virusCounters = 1;
  const [angel] = b.hq("archangel");
  let s = toAccessOf(run(b.s, "hq"), angel!);
  s = go(s, (x) => idle(x) || atEncounter(x), ["pay", "accept"]);
  debug("archangel:", what(s), JSON.stringify(legalActions(s)).slice(0, 300));
  const use = ability(s, tool);
  r.fact("legal(encounter)", Boolean(use));
  if (use) s = raw(s, use);
  r.snap("encounter", s);
}

/** Omar Keung runs Archives; Manegarm Skunkworks is rezzed in one root. */
function omarSkunk(r: Report, skunkOn: "rd" | "archives"): void {
  const b = new Board(r, "runner", 5);
  b.identity("runner", "omar-keung-conspiracy-theorist");
  const skunk = b.root("manegarm-skunkworks", skunkOn, true);
  b.rd("hedge-fund");
  const from = b.s.log.length;
  // The legal list offers `use_identity_ability`, which spends the click and
  // starts no run (already filed under area 14, tests/rulings/rulings-upgrade.test.ts).
  // The ability is applied as a paid ability on the identity, which does run.
  let s = raw(b.s, {
    type: "use_paid_ability",
    cardId: b.s.runner.identityId,
    abilityId: "omar-archives",
    serverId: "archives",
  } as never);
  // The Runner neither spends clicks nor pays for Manegarm Skunkworks: "etr".
  const { s: after } = accessingRoot(s, skunk, ["rd", "etr"]);
  s = go(after, idle, ["etr"]);
  r.fact("accessed", accessedSince(s, from));
  r.snap("run", s);
}

/** Breach with the root card `last` accessed after the others. */
function accessingRoot(s: GameState, last: string, answers: string[]) {
  return accessing(s, {
    choose: (_x, ids) => ids.find((id) => id !== last) ?? ids[0],
    answers,
  });
}

function mestnichestvo(r: Report, removeCounter: boolean): void {
  const b = new Board(r, "runner", 5);
  b.identity("corp", "weyland-consortium-builder-of-nations");
  const ice = b.ice("mestnichestvo", "hq");
  b.card(ice).advancementCounters = 1;
  b.grip("sure-gamble", "sure-gamble", "sure-gamble");
  let s = go(run(b.s, "hq"), encounterOrOver, [
    removeCounter ? "accept" : "decline",
    removeCounter ? "remove" : "decline",
  ]);
  s = go(raw(s, { type: "pass_window" }), idle, ["accept"]);
  r.snap("encounter", s);
}

/** The Runner runs Archives and ends the turn; the Corp plays Public Trail as NBN: Reality Plus. */
export function publicTrail(
  r: Report,
  opts: { decoy: boolean; trails: number; credits: number },
): void {
  const b = new Board(r, "runner", 5);
  b.identity("corp", "nbn-reality-plus");
  const decoy = opts.decoy ? b.rig("decoy") : undefined;
  const trails = b.hq(
    ...Array.from({ length: opts.trails }, () => "public-trail"),
  );
  b.s.corp.credits = opts.credits;
  let s = go(run(b.s, "archives"), idle);
  s = corpTurnBegins(spendClicks(s), [], undefined, true);
  s.corp.credits = opts.credits;
  r.snap("runner", s);
  const labels = opts.trails === 1 ? ["trail"] : ["first", "second"];
  let useDecoy = opts.decoy;
  trails.forEach((trail, i) => {
    let asked = false;
    const can = offered(s, "play_operation", trail).length > 0;
    debug("trail can:", can, what(s), s.corp.clicks, s.corp.credits);
    if (can) {
      s = go(
        raw(s, { type: "play_operation", cardId: trail }),
        settled,
        ["unless-instruction", "take", "tag", "credits", "gain"],
        (x) => {
          if (x.pendingChoice) {
            debug("trail:", what(x));
            if (
              optionIds(x).some((id) => /credits|gain|draw/.test(id)) &&
              !hasOption(x, "unless")
            )
              asked = true;
          }
          const use =
            useDecoy && decoy && x.pendingTags ? ability(x, decoy) : undefined;
          if (use) {
            useDecoy = false;
            return raw(x, use);
          }
          return undefined;
        },
      );
    }
    if (opts.trails === 1) {
      r.fact(
        opts.decoy ? "legal(reality plus)" : "legal(trail)",
        opts.decoy ? asked : can && asked,
        labels[i],
      );
    }
    r.snap(labels[i]!, s);
  });
}

function networking(r: Report, pay: boolean): void {
  const b = new Board(r, "runner", 5);
  b.rig("aniccam");
  const [net] = b.grip("networking");
  b.stack("easy-mark", "easy-mark");
  b.s.runner.tags = 1;
  r.snap(
    "play",
    go(raw(b.s, { type: "play_event", cardId: net! }), idle, [
      pay ? "return" : "decline",
    ]),
  );
}

export const drivers: Record<string, Driver> = {
  "dzmz-optimizer#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("dzmz-optimizer");
    b.rig("dzmz-optimizer");
    const [corroder, sucker] = b.grip("corroder", "datasucker");
    let s = go(raw(b.s, legal(b.s, "basic_install", corroder!)!), idle);
    r.snap("first", s);
    s = go(raw(s, legal(s, "basic_install", sucker!)!), idle);
    r.snap("second", s);
  },

  "echo#1": (r) => {
    const b = new Board(r, "runner", 5);
    const echo = b.ice("echo", "hq", false);
    r.snap("rez", go(rezOnApproach(run(b.s, "hq"), echo), idle));
  },

  "egret#1": (r) => {
    const b = new Board(r, "runner", 5);
    const wall = b.ice("ice-wall", "rd");
    r.ids.set("Egret", hostCard(b.s, "egret", wall, { installed: true }).id);
    const [shutdown] = b.grip("emergency-shutdown");
    let s = go(run(b.s, "hq"), idle);
    s = go(raw(s, { type: "play_event", cardId: shutdown! }), idle, [wall]);
    r.snap("derez", s);
  },

  "emergency-shutdown#1": (r) => crisiumShutdown(r),

  "envelopment#1": (r) => envelopmentOb(r),

  "esa-afontov-eco-insurrectionist#1": (r) =>
    esa(r, { hq: 3, take: 1, top: ["pad-campaign"] }),
  "esa-afontov-eco-insurrectionist#2": (r) =>
    esa(r, { hq: 1, rd: 10, take: 1 }),
  "esa-afontov-eco-insurrectionist#3": (r) =>
    esa(r, { hq: 5, rd: 1, take: 5, fewest: true }),
  "esa-afontov-eco-insurrectionist#4": (r) => esa(r, { hq: 1, rd: 0, take: 1 }),
  "esa-afontov-eco-insurrectionist#5": (r) =>
    esa(r, { hq: 5, take: 2, demolisher: true }),

  "fast-break#1": (r) => {
    const b = new Board(r, "corp", 5);
    b.scored("runner", "hostile-takeover");
    b.scored("runner", "hostile-takeover");
    const [fast] = b.hq("fast-break");
    let s = raw(b.s, { type: "play_operation", cardId: fast! });
    // The engine's questions are answered as the case says: draw 1, install none.
    let drawAsks = 0;
    let afterFirstDraw = false;
    s = go(
      s,
      idle,
      ["draw:1", "1", "decline", "done", "choose-cards-done", "0"],
      (x) => {
        if (!x.pendingChoice) return undefined;
        debug("fast break:", what(x), x.corp.hand.length);
        if (optionIds(x).some((id) => /draw/.test(id))) {
          drawAsks += 1;
          if (x.corp.hand.length > 0) afterFirstDraw = true;
        }
        return undefined;
      },
    );
    debug("fast break asks:", drawAsks, afterFirstDraw);
    r.snap("play", s);
    // A second question about drawing, asked once a card has been drawn, is the move the case tries.
    r.fact("legal(more)", afterFirstDraw, "more");
    r.snap("more", s);
  },

  "fermenter#1": (r) => {
    const b = new Board(r, "runner", 5);
    const fermenter = b.rig("fermenter");
    b.card(fermenter).virusCounters = 2;
    const [suite] = b.remote("cyberdex-virus-suite", true);
    // The ability is applied without walking on. While the credits are not
    // yet gained, priority is handed round to see whether the Corp may purge.
    let s = raw(b.s, ability(b.s, fermenter)!);
    let corpMay = false;
    for (let i = 0; i < 4 && s.runner.credits === 5; i++) {
      debug("fermenter:", what(s));
      if (ability(s, suite)) corpMay = true;
      if (!legal(s, "pass_window")) break;
      s = handOver(s);
    }
    r.fact("legal(corp purge)", corpMay);
    r.snap("use", go(s, idle));
  },

  "giordano-memorial-field#1": (r) => {
    const b = new Board(r, "runner", 1);
    b.root("giordano-memorial-field", "hq", true);
    b.hq("hedge-fund");
    b.scored("runner", "hostile-takeover");
    const wall = b.ice("ice-wall", "rd");
    const [shutdown] = b.grip("emergency-shutdown");
    const from = b.s.log.length;
    let s = go(run(b.s, "hq"), idle, ["unless-instruction"], (x) => {
      if (x.pendingChoice) debug("giordano:", what(x));
      return undefined;
    });
    r.fact("accessed", accessedSince(s, from), "run");
    r.snap("run", s);
    const can = offered(s, "play_event", shutdown).length > 0;
    r.fact("legal(shutdown)", can, "shutdown");
    if (can)
      s = go(raw(s, { type: "play_event", cardId: shutdown! }), idle, [wall]);
    r.snap("shutdown", s);
  },

  "guinea-pig#1": (r) => {
    const b = new Board(r, "runner", 5);
    const [pig] = b.grip("guinea-pig");
    const can = offered(b.s, "play_event", pig).length > 0;
    r.fact("legal(play)", can);
    r.snap(
      "play",
      can ? go(raw(b.s, { type: "play_event", cardId: pig! }), idle) : b.s,
    );
  },

  "hakarl-1-0#1": (r) => {
    const {
      b,
      s: stolen,
      ice,
      remote,
    } = stolenMessage(r, "hakarl-1-0", (x) => {
      x.remote("pad-campaign", true);
      x.grip("sure-gamble", "sure-gamble", "sure-gamble");
    });
    const pad = r.ids.get("PAD Campaign")!;
    let s = stolen;
    r.snap("steal", s);
    debug("hakarl:", what(s));
    const asked =
      Boolean(s.pendingChoice) &&
      (hasOption(s, pad) || hasOption(s, "derez") || hasOption(s, "accept"));
    r.fact("legal(ability)", asked, "ability");
    if (s.pendingChoice) s = go(s, idle, ["derez", "accept", pad]);
    r.snap("ability", s);
    s = go(run(s, remote), encounterOrOver);
    debug(
      "hakarl again:",
      JSON.stringify(legalActions(s)).slice(0, 300),
      s.run?.encounter?.iceId === ice,
    );
    if (s.run?.encounter?.iceId !== ice) {
      throw new Error(
        "the second run did not reach the encounter with Hákarl 1.0",
      );
    }
    r.fact(
      "legal(again)",
      legalActions(s).some((a) => /^break_bioroid/.test(a.type)),
      "again",
    );
    r.snap("again", s);
    void b;
  },

  "hansei-review#1": (r) => hansei(r, false),
  "hansei-review#1#b": (r) => hansei(r, true),

  "hyperloop-extension#1": (r) => {
    const b = new Board(r, "corp", 5);
    const loop = b.scored("corp", "hyperloop-extension");
    const [bifrost] = b.remote("bifrost-array");
    b.card(bifrost).advancementCounters = 3;
    const w = corpWindow(b.s);
    let asked = false;
    const s = go(
      raw(w, legal(w, "score_agenda", bifrost)!),
      idle,
      ["accept", loop],
      (x) => {
        if (x.pendingChoice) {
          debug("bifrost:", what(x));
          // Only a choice that lists Hyperloop Extension counts.
          if (hasOption(x, loop)) asked = true;
        }
        return undefined;
      },
    );
    r.fact("legal(score)", asked);
    r.snap("score", s);
  },

  "hyperloop-extension#1#b": (r) => {
    const b = new Board(r, "corp", 5);
    const loop = b.scored("corp", "hyperloop-extension");
    const takeover = b.scored("corp", "hostile-takeover");
    const [news] = b.hq("24-7-news-cycle");
    const can = offered(b.s, "play_operation", news).length > 0;
    let s = b.s;
    let resolved = false;
    if (can) {
      s = go(
        raw(s, { type: "play_operation", cardId: news! }),
        idle,
        [takeover, loop],
        (x) => {
          if (x.pendingChoice) {
            debug("news:", what(x));
            // 24/7 News Cycle's own choice of the agenda to resolve, not the forfeit.
            if (
              optionIds(x).some(
                (id) => id.startsWith("247:") && id.includes(loop),
              )
            ) {
              resolved = true;
            }
          }
          return undefined;
        },
      );
    }
    r.fact("legal(play)", can && resolved);
    r.snap("play", s);
  },

  "ice-carver#1": (r) => {
    const b = new Board(r, "runner", 5);
    const wall = b.ice("ice-wall", "hq");
    r.ids.set("Chisel", hostCard(b.s, "chisel", wall, { installed: true }).id);
    b.rig("ice-carver");
    b.hq("hedge-fund");
    r.snap("run", go(run(b.s, "hq"), idle));
  },

  "ika#1": (r) => {
    const b = new Board(r, "runner", 5);
    const flame = b.rig("flame-out");
    b.card(flame).hostedCredits = 9;
    const ika = hostCard(b.s, "ika", flame, { installed: true }).id;
    r.ids.set("Ika", ika);
    const wall = b.ice("ice-wall", "hq");
    // Ika's ability is a paid ability: the Runner's window in the action phase.
    const w = runnerWindow(b.s);
    debug("ika:", JSON.stringify(legalActions(w)).slice(0, 500));
    const move = ability(w, ika, "host");
    let s = move
      ? go(raw(w, move), (x) => !x.pendingChoice && idle(x), [
          wall,
          flame,
          "2",
          "accept",
        ])
      : go(w, idle);
    r.snap("move", s);
    s.config.stopAfterFirstCycle = false;
    s = corpTurnBegins(spendClicks(s), [], undefined, true);
    r.snap("end", s);
  },

  "into-the-depths#1": (r) => {
    const b = new Board(r, "runner", 5);
    const hotel = b.rig("earthrise-hotel");
    b.card(hotel).powerCounters = 3;
    b.ice("ice-wall", "hq", false);
    const [depths] = b.grip("into-the-depths");
    r.snap("play", go(playRun(b.s, depths!, "hq"), idle, ["charge", hotel]));
  },

  "into-the-depths#2": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("ice-wall", "hq", false);
    const [depths] = b.grip("into-the-depths");
    r.snap("play", go(playRun(b.s, depths!, "hq"), idle, ["credits", "gain"]));
  },

  "into-the-depths#3": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("ansel-1-0", "hq");
    const wall = b.ice("ice-wall", "hq", false);
    const [enigma] = b.hq("enigma", "hedge-fund");
    const [corroder] = b.stack("corroder");
    const [depths] = b.grip("into-the-depths");
    let s = go(playRun(b.s, depths!, "hq"), encounterOrOver);
    s = letSubsFire(
      s,
      ["accept", enigma!, "install-dest-trash:hq", wall, "done", "confirm"],
      (x) =>
        !x.pendingChoice && (!x.run || x.timingKey === "run.jackOutWindow"),
    );
    debug("depths#3:", what(s));
    r.snap("run", s);
    r.snap(
      "success",
      go(s, idle, [
        "credits",
        "gain",
        "search",
        "program",
        corroder!,
        "accept",
      ]),
    );
  },

  "into-the-depths#3#b": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("envelopment", "hq");
    const [depths] = b.grip("into-the-depths");
    r.snap("play", go(playRun(b.s, depths!, "hq"), idle, ["credits", "gain"]));
  },

  "into-the-depths#4": (r) => {
    const b = new Board(r, "runner", 5);
    const hotel = b.rig("earthrise-hotel");
    b.card(hotel).powerCounters = 3;
    b.ice("cell-portal", "hq");
    b.ice("ice-wall", "hq", false);
    const [corroder] = b.stack("corroder");
    const [depths] = b.grip("into-the-depths");
    const s = go(playRun(b.s, depths!, "hq"), idle, [
      "continue",
      "credits",
      "search",
      corroder!,
      "charge",
      hotel,
      "accept",
    ]);
    r.snap("run", s);
    r.snap("success", s);
  },

  "ivik#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = 10;
    const ivik = b.ice("ivik", "hq", false);
    const [tinker] = b.grip("tinkering");
    let s = go(raw(b.s, { type: "play_event", cardId: tinker! }), idle, [ivik]);
    r.snap("tinker", s);
    s = rezOnApproach(run(s, "hq"), ivik);
    r.snap("rez", s);
  },

  "jailbreak#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.hq("hedge-fund", "hedge-fund");
    b.stack("easy-mark", "easy-mark");
    const [jail] = b.grip("jailbreak");
    const from = b.s.log.length;
    let s = go(
      playRun(b.s, jail!, "hq"),
      (x) => offered(x, "access_card").length > 0 || idle(x),
    );
    r.fact("accessed", accessedSince(s, from), "success");
    r.snap("success", s);
    s = go(s, idle);
    r.fact("accessed", accessedSince(s, from), "breach");
    r.snap("breach", s);
  },

  "jailbreak#2": (r) => {
    const b = new Board(r, "runner", 5);
    b.root("crisium-grid", "hq", true);
    b.hq("hedge-fund", "hedge-fund");
    b.stack("easy-mark", "easy-mark");
    const [jail] = b.grip("jailbreak");
    const from = b.s.log.length;
    const s = go(playRun(b.s, jail!, "hq"), idle);
    r.fact("accessed", accessedSince(s, from));
    r.snap("play", s);
  },

  "jailbreak#3": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "steve-cambridge-master-grifter");
    b.heap("sure-gamble");
    b.hq("hedge-fund", "hedge-fund");
    b.stack("easy-mark", "easy-mark");
    const [jail] = b.grip("jailbreak");
    let offeredJail = false;
    let asked = false;
    let s = go(
      playRun(b.s, jail!, "hq"),
      (x) => offered(x, "access_card").length > 0 || idle(x),
      ["decline"],
      (x) => {
        if (!x.pendingChoice) return undefined;
        debug("steve:", what(x));
        asked = true;
        if (hasOption(x, jail!)) offeredJail = true;
        return undefined;
      },
    );
    debug("steve asked:", asked, offeredJail);
    r.fact("legal(success)", offeredJail, "success");
    r.snap("success", s);
    s = go(s, idle);
    r.snap("end", s);
  },

  "jinteki-personal-evolution#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", "jinteki-personal-evolution");
    b.scored("runner", "send-a-message");
    b.scored("runner", "send-a-message");
    b.hq("hostile-takeover");
    const s = go(run(b.s, "hq"), idle);
    debug("pe:", s.done, s.winner);
    r.fact("winner", s.winner ?? "none");
    r.snap("steal", s);
  },

  "karuna#1": (r) => {
    const b = new Board(r, "runner", 5);
    const karuna = b.ice("karuna", "hq");
    const ganked = b.root("ganked", "hq");
    b.hq("hedge-fund");
    b.grip(...Array.from({ length: 7 }, () => "sure-gamble"));
    const from = b.s.log.length;
    let s = go(run(b.s, "hq"), encounterOrOver);
    s = letSubsFire(
      s,
      ["continue"],
      (x) =>
        !x.pendingChoice && (!x.run || x.timingKey === "run.jackOutWindow"),
    );
    r.snap("pass", s);
    debug("karuna passed:", what(s), s.runner.hand.length);
    s = toAccessOf(s, ganked);
    debug("ganked:", what(s));
    s = go(s, (x) => !x.run || atEncounter(x), [
      "trash-encounter",
      "accept",
      karuna,
    ]);
    let offeredJackOut = false;
    s = letSubsFire(s, ["jack_out"], (x) => {
      if (x.pendingChoice && hasOption(x, "jack_out")) offeredJackOut = true;
      return !x.pendingChoice && (!x.run || !atEncounter(x));
    });
    s = go(s, idle, ["jack_out"], (x) => {
      if (x.pendingChoice && hasOption(x, "jack_out")) offeredJackOut = true;
      return undefined;
    });
    r.fact("legal(ganked)", offeredJackOut, "ganked");
    r.fact("accessed", accessedSince(s, from), "ganked");
    r.snap("ganked", s);
  },

  "leech#1": (r) => archangel(r, "leech"),
  "leech#1#b": (r) => archangel(r, "datasucker"),

  "light-the-fire#1": (r) => {
    lightTheFire(r, (b) => {
      const [, server] = b.remote("hostile-takeover");
      b.root("sansan-city-grid", server);
      b.ice("ice-wall", server, false);
      return { server };
    });
  },

  "light-the-fire#2": (r) => {
    lightTheFire(r, (b) => {
      b.rig("aumakua");
      const [, server] = b.remote("hostile-takeover");
      b.ice("ice-wall", server, false);
      return { server };
    });
  },

  "light-the-fire#2#b": (r) => {
    lightTheFire(r, (b) => {
      b.rig("aumakua");
      const [, server] = b.remote("hostile-takeover");
      return { server };
    });
  },

  "light-the-fire#3": (r) => {
    const b = new Board(r, "runner", 5);
    const [studio] = b.remote("full-immersion-recstudio", true);
    let refused = "";
    try {
      installCorpOnHost(b.s, "pad-campaign", studio);
    } catch (error) {
      refused = (error as Error).message;
    }
    if (!refused) {
      throw new Error(
        "the engine now installs onto Full Immersion RecStudio: build the rest of this position",
      );
    }
    for (const key of [
      "zone(Full Immersion RecStudio)",
      "zone(PAD Campaign)",
      "zone(Hostile Takeover)",
      "accessed",
      "runner.score",
    ]) {
      r.cannotObserve(
        key,
        `${refused} (filed under area 5), so this position cannot be built`,
      );
    }
    r.snap("run", b.s);
  },

  "light-the-fire#4": (r) => {
    lightTheFire(r, (b) => {
      const [, server] = b.remote("hostile-takeover");
      b.ice("susanoo-no-mikoto", server);
      b.root("sansan-city-grid", "archives");
      b.archives("pad-campaign");
      return { server };
    });
  },

  "light-the-fire#5": (r) => {
    const b = new Board(r, "runner", 5);
    const fire = b.rig("light-the-fire");
    b.grip("sure-gamble", "sure-gamble");
    const [ngo, server] = b.remote("ngo-front");
    b.card(ngo).advancementCounters = 1;
    b.ice("ice-wall", server, false);
    const use = ability(b.s, fire, server) ?? ability(b.s, fire);
    let s = raw(b.s, { ...use!, serverId: server } as never);
    // During the run the Corp rezzes NGO Front where it can and looks for its ability.
    let usable = false;
    let rezzedInRun = false;
    let inRun: GameState | undefined;
    s = go(s, idle, [server], (x) => {
      if (!x.run) return undefined;
      const rez = offered(x, "rez_asset", ngo)[0];
      if (rez) {
        rezzedInRun = true;
        return raw(x, rez);
      }
      if (ability(x, ngo)) usable = true;
      inRun = cloneState(x);
      return undefined;
    });
    if (!rezzedInRun) {
      throw new Error("NGO Front was never rezzed during the run");
    }
    r.fact("legal(use)", usable, "use");
    r.snap("use", inRun ?? s);
    r.snap("success", s);
  },

  "light-the-fire#5#b": (r) => {
    const b = new Board(r, "runner", 5);
    const [fire] = b.grip("light-the-fire");
    const [ngo] = b.remote("ngo-front");
    b.card(ngo).advancementCounters = 1;
    // The install is applied without walking on, so the window after it is seen.
    let s = raw(b.s, legal(b.s, "basic_install", fire!)!);
    for (
      let i = 0;
      i < 3 && !offered(s, "rez_asset", ngo).length && !ability(s, ngo);
      i++
    ) {
      if (!legal(s, "pass_window")) break;
      s = handOver(s);
    }
    debug("ngo:", what(s), JSON.stringify(legalActions(s)).slice(0, 300));
    const rez = offered(s, "rez_asset", ngo)[0];
    if (rez) s = raw(s, rez);
    const use = ability(s, ngo);
    r.fact("legal(install)", Boolean(use));
    if (use) s = go(raw(s, use), idle);
    r.snap("install", s);
  },

  "light-the-fire#6": (r) => {
    const b = new Board(r, "corp", 5);
    const fire = b.rig("light-the-fire");
    b.rig("security-testing");
    b.grip("sure-gamble", "sure-gamble");
    const [, server] = b.remote("hostile-takeover");
    b.ice("ice-wall", server, false);
    b.s.runner.credits = 5;
    let s = runnerTurnBegins(b.s, [`server:${server}`, server]);
    s.runner.credits = 5;
    r.snap("begin", s);
    const from = s.log.length;
    const use = ability(s, fire, server) ?? ability(s, fire);
    s = go(raw(s, { ...use!, serverId: server } as never), idle, [
      server,
      "Security Testing",
      "security-testing",
      "Light the Fire",
    ]);
    r.fact("accessed", accessedSince(s, from), "run");
    r.snap("run", s);
  },

  "liza-talking-thunder-prominent-legislator#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "liza-talking-thunder-prominent-legislator");
    const decoy = b.rig("decoy");
    b.stack("easy-mark", "easy-mark", "easy-mark");
    b.hq("hedge-fund");
    const s = go(run(b.s, "hq"), settled, [], (x) => {
      const use = x.pendingTags ? ability(x, decoy) : undefined;
      return use ? raw(x, use) : undefined;
    });
    r.snap("run", s);
  },

  "mache#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("mache");
    const operative = b.rig("political-operative");
    const [pad, server] = b.remote("pad-campaign", true);
    let s = go(run(b.s, server), idle);
    r.snap("access", s);
    const w = runnerWindow(s);
    const use = ability(w, operative);
    if (use) s = go(raw(w, use), idle, [pad, "4", "decline"]);
    r.snap("operative", s);
  },

  "mache#1#b": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("mache");
    const [pad, server] = b.remote("pad-campaign", true);
    let s = toAccessOf(run(b.s, server), pad);
    const trash = offered(s, "trash_accessed", pad)[0];
    if (trash) s = raw(s, trash);
    r.snap("access", go(s, idle, ["accept", "place"]));
  },

  "malapert-data-vault#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [takeover, server] = b.remote("hostile-takeover");
    b.card(takeover).advancementCounters = 2;
    b.root("malapert-data-vault", server, true);
    const [office] = b.remote("offworld-office");
    b.card(office).advancementCounters = 4;
    const [fund] = b.rd("hedge-fund");
    let asked = false;
    const spy = (x: GameState): undefined => {
      if (x.pendingChoice && (hasOption(x, "search") || hasOption(x, fund!))) {
        debug("malapert:", what(x));
        asked = true;
      }
      return undefined;
    };
    let w = corpWindow(b.s);
    let s = go(
      raw(w, legal(w, "score_agenda", office)!),
      idle,
      ["decline"],
      spy,
    );
    r.fact("legal(other)", asked, "other");
    r.snap("other", s);
    asked = false;
    w = corpWindow(s);
    s = go(
      raw(w, legal(w, "score_agenda", takeover)!),
      idle,
      ["search", "accept", fund!],
      spy,
    );
    r.fact("legal(same)", asked, "same");
    r.snap("same", s);
  },

  "manegarm-skunkworks#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("ice-wall", "hq");
    const skunk = b.root("manegarm-skunkworks", "hq");
    b.hq("hedge-fund");
    const corroder = b.rig("corroder");
    let s = go(run(b.s, "hq"), encounterOrOver);
    const breakIt = offered(s, "break_subroutine", corroder)[0];
    if (breakIt) s = raw(s, breakIt);
    s = go(
      raw(s, { type: "pass_window" }),
      (x) => x.timingKey === "run.jackOutWindow" || idle(x),
    );
    r.snap("pass", s);
    s = go(
      s,
      (x) => offered(x, "rez_asset", skunk).length > 0 || idle(x),
      [],
      (x) =>
        x.timingKey === "run.jackOutWindow" && legal(x, "continue_run")
          ? raw(x, { type: "continue_run" })
          : x.run &&
              legal(x, "pass_window") &&
              x.timingKey === "run.afterMovePaw"
            ? handOver(x)
            : undefined,
    );
    debug("skunk:", what(s));
    const rez = offered(s, "rez_asset", skunk)[0];
    r.fact(
      "legal(rez)",
      Boolean(rez) && s.timingKey === "run.afterMovePaw",
      "rez",
    );
    if (rez) s = raw(s, rez);
    r.snap("rez", s);
    r.snap("approaches", go(s, idle, ["clicks", "spend", "click"]));
  },

  "manegarm-skunkworks#2": (r) => omarSkunk(r, "rd"),
  "manegarm-skunkworks#2#b": (r) => omarSkunk(r, "archives"),

  "mayfly#1": (r) => {
    const b = new Board(r, "runner", 5);
    const mayfly = b.rig("mayfly");
    b.ice("enigma", "hq");
    b.hq("hedge-fund");
    let s = go(run(b.s, "hq"), encounterOrOver);
    const pumpIt = ability(s, mayfly);
    if (pumpIt) s = raw(s, pumpIt);
    let broke = 0;
    for (let i = 0; i < 2; i++) {
      const next = offered(s, "break_subroutine", mayfly)[0];
      if (!next) break;
      s = raw(s, next);
      broke += 1;
    }
    r.fact("legal(break)", broke === 2, "break");
    r.snap("break", s);
    r.snap("end", go(s, idle));
  },

  "mestnichestvo#1": (r) => mestnichestvo(r, true),
  "mestnichestvo#1#b": (r) => mestnichestvo(r, false),

  "midnight-3-arcology#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [arcology] = b.remote("midnight-3-arcology");
    b.card(arcology).advancementCounters = 4;
    b.hq(...Array.from({ length: 5 }, () => "hedge-fund"));
    b.rd(...Array.from({ length: 10 }, () => "pad-campaign"));
    b.s.config.stopAfterFirstCycle = false;
    const w = corpWindow(b.s);
    let s = go(raw(w, legal(w, "score_agenda", arcology)!), idle, [
      "skip-discard",
    ]);
    r.snap("score", s);
    for (let i = 0; i < 3 && s.timingKey === "corp.takeAction"; i++) {
      s = go(raw(s, { type: "basic_gain_credit" }), idle);
    }
    debug("midnight:", what(s), s.corp.hand.length);
    r.snap("end", s);
  },

  "minds-eye#1": (r) => {
    const b = new Board(r, "runner", 5);
    const eye = b.rig("minds-eye");
    b.card(eye).powerCounters = 3;
    b.rig("exer");
    b.root("sansan-city-grid", "rd");
    b.rd("hedge-fund", "pad-campaign", "ice-wall");
    const from = b.s.log.length;
    const s = go(raw(b.s, ability(b.s, eye)!), idle);
    r.fact("accessed", accessedSince(s, from));
    r.snap("breach", s);
  },

  "mitosis#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [mitosis] = b.hq("mitosis", "pad-campaign");
    const can = offered(b.s, "play_operation", mitosis).length > 0;
    r.fact("legal(play)", can);
    r.snap(
      "play",
      can
        ? go(
            raw(b.s, { type: "play_operation", cardId: mitosis! }),
            idle,
            ["choose-cards-done", "done", "decline"],
            (x) => {
              if (x.pendingChoice) debug("mitosis#1:", what(x));
              return undefined;
            },
          )
        : b.s,
    );
  },

  "mitosis#1#b": (r) => {
    const b = new Board(r, "corp", 5);
    const [mitosis] = b.hq("mitosis");
    r.fact("legal(play)", offered(b.s, "play_operation", mitosis).length > 0);
    r.snap("play", b.s);
  },

  "mitosis#3": (r) => {
    const b = new Board(r, "corp", 5);
    const [mitosis, pad, takeover] = b.hq(
      "mitosis",
      "pad-campaign",
      "hostile-takeover",
    );
    // An existing remote: the helper needs a card in its root; the case's has only ice.
    const [, existing] = b.remote("sansan-city-grid");
    b.ice("ice-wall", existing, false);
    let s = raw(b.s, { type: "play_operation", cardId: mitosis! });
    let existingOffered = false;
    s = go(
      s,
      idle,
      [
        pad!,
        "__new_remote__",
        takeover!,
        "__new_remote__",
        "choose-cards-done",
      ],
      (x) => {
        if (!x.pendingChoice) return undefined;
        debug("mitosis:", what(x));
        if (hasOption(x, existing)) existingOffered = true;
        return undefined;
      },
    );
    // The engine asks for no destination here, so this is false unless a
    // choice ever lists the existing server; `sameServer` below reads where
    // the cards went.
    r.fact("legal(existing)", existingOffered, "existing");
    r.snap("existing", s);
    r.fact(
      "sameServer(PAD Campaign,Hostile Takeover)",
      s.cards[pad!]!.zone === s.cards[takeover!]!.zone,
      "new",
    );
    r.snap("new", s);
    const w = corpWindow(s);
    const score = legal(w, "score_agenda", takeover!);
    const rez = offered(w, "rez_asset", pad)[0];
    r.fact("legal(score)", Boolean(score) || Boolean(rez), "score");
    r.snap("score", s);
  },

  "nbn-reality-plus#1": (r) =>
    publicTrail(r, { decoy: false, trails: 1, credits: 5 }),
  "nbn-reality-plus#2": (r) =>
    publicTrail(r, { decoy: true, trails: 1, credits: 5 }),
  "nbn-reality-plus#3": (r) =>
    publicTrail(r, { decoy: true, trails: 2, credits: 10 }),

  "nbn-reality-plus#4": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", "nbn-reality-plus");
    const [snare] = b.rd("snare", "hedge-fund");
    b.hq("pad-campaign");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble");
    let s = toAccessOf(run(b.s, "rd"), snare!);
    let couldTrash = false;
    s = go(s, idle, ["pay", "accept", "draw"], (x) => {
      if (x.pendingChoice) debug("snare:", what(x));
      if (
        x.cards[snare!]!.zone === "corp:hq" &&
        offered(x, "trash_accessed", snare).length > 0
      ) {
        couldTrash = true;
      }
      return undefined;
    });
    r.fact("legal(access)", couldTrash);
    r.snap("access", s);
  },

  "networking#1": (r) => networking(r, true),
  "networking#1#b": (r) => networking(r, false),

  "neurospike#1": (r) => {
    const b = new Board(r, "corp", 5);
    const takeover = b.scored("corp", "hostile-takeover");
    const [office] = b.remote("offworld-office");
    b.card(office).advancementCounters = 4;
    const [news, spike] = b.hq("24-7-news-cycle", "neurospike");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble");
    const w = corpWindow(b.s);
    let s = go(raw(w, legal(w, "score_agenda", office)!), idle);
    r.snap("score", s);
    s = go(raw(s, { type: "play_operation", cardId: news! }), idle, [
      office,
      takeover,
    ]);
    r.snap("forfeit", s);
    s = go(raw(s, { type: "play_operation", cardId: spike! }), idle);
    r.snap("spike", s);
  },

  "nico-campaign#1": (r) => {
    const b = new Board(r, "runner", 5);
    const [nico, server] = b.remote("nico-campaign", true);
    b.card(nico).hostedCredits = 9;
    b.hq("hedge-fund", "hedge-fund");
    let s = toAccessOf(run(b.s, server), nico);
    const trash = offered(s, "trash_accessed", nico)[0];
    if (trash) s = raw(s, trash);
    r.snap("trash", go(s, idle));
  },

  "nico-campaign#1#b": (r) => {
    const b = new Board(r, "runner", 5);
    const [nico] = b.remote("nico-campaign", true);
    b.card(nico).hostedCredits = 3;
    b.hq("hedge-fund", "hedge-fund");
    b.s.corp.credits = 5;
    r.snap("begin", corpTurnBegins(b.s));
  },

  "nyusha-sable-sintashta-symphonic-prodigy#1": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("runner", "nyusha-sable-sintashta-symphonic-prodigy");
    let s = runnerTurnBegins(b.s);
    const first = currentMark(s);
    r.fact("mark.set", first !== null, "begin");
    r.snap("begin", s);
    for (let i = 0; i < 2; i++)
      s = go(raw(s, { type: "basic_gain_credit" }), idle);
    s = go(run(s, first ?? "hq"), idle);
    r.snap("late", s);
  },

  "nyusha-sable-sintashta-symphonic-prodigy#2": (r) => {
    const b = new Board(r, "runner", 5);
    const [bounty] = b.grip("info-bounty");
    b.hq("hedge-fund");
    b.rd("hedge-fund");
    let s = go(raw(b.s, legal(b.s, "basic_install", bounty!)!), idle);
    r.fact("mark.set", currentMark(s) !== null, "install");
    r.snap("install", s);
    for (const server of CENTRALS) s = go(run(s, server), idle);
    r.snap("runs", s);
  },

  "nyusha-sable-sintashta-symphonic-prodigy#3": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("runner", "nyusha-sable-sintashta-symphonic-prodigy");
    b.rig("info-bounty");
    b.hq("hedge-fund");
    b.rd("hedge-fund");
    b.s.runner.credits = 5;
    const s = runnerTurnBegins(b.s, ["Nyusha", "Info Bounty"]);
    s.runner.credits = 5;
    const first = currentMark(s);
    r.fact("mark.set", first !== null, "begin");
    r.snap("begin", s);
    r.snap("run", go(run(s, first ?? "hq"), idle, ["Nyusha", "Info Bounty"]));
  },

  "nyusha-sable-sintashta-symphonic-prodigy#4": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("runner", "nyusha-sable-sintashta-symphonic-prodigy");
    let s = runnerTurnBegins(b.s);
    r.fact("mark.set", currentMark(s) !== null, "begin");
    r.snap("begin", s);
    s = corpTurnBegins(spendClicks(s), [], undefined, true);
    r.fact("mark.set", currentMark(s) !== null, "corp");
    r.snap("corp", s);
  },

  "oaktown-renovation#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [oaktown] = b.remote("oaktown-renovation");
    b.card(oaktown).faceup = true;
    const [launch] = b.hq("seamless-launch");
    const s = go(raw(b.s, { type: "play_operation", cardId: launch! }), idle, [
      oaktown,
    ]);
    r.snap("launch", s);
  },

  "oaktown-renovation#1#b": (r) => {
    const b = new Board(r, "corp", 5);
    const [oaktown] = b.remote("oaktown-renovation");
    b.card(oaktown).faceup = true;
    r.snap("advance", go(raw(b.s, { type: "advance", cardId: oaktown }), idle));
  },
};

/** Envelopment with no counters trashes itself; Ob Superheavy Logistics installs Architect. */
export function envelopmentOb(r: Report): void {
  const b = new Board(r, "runner", 5);
  b.identity("corp", "ob-superheavy-logistics-extract-export-excel");
  b.ice("envelopment", "hq");
  b.hq("hedge-fund");
  const [architect] = b.rd("architect");
  let s = go(run(b.s, "hq"), encounterOrOver);
  s = letSubsFire(
    s,
    ["search", "accept", architect!, "install-dest:hq"],
    (x) => !x.pendingChoice && (!x.run || x.timingKey === "run.jackOutWindow"),
  );
  debug("envelopment:", what(s));
  r.snap("trash", s);
  const from = s.log.length;
  s = go(s, idle);
  r.fact("accessed", accessedSince(s, from), "on");
  r.snap("on", s);
}

function hansei(r: Report, other: boolean): void {
  const b = new Board(r, "corp", 5);
  const [review] = b.hq("hansei-review");
  const funds = other ? b.hq("hedge-fund") : [];
  r.snap(
    "play",
    go(raw(b.s, { type: "play_operation", cardId: review! }), idle, [
      ...funds,
      "accept",
    ]),
  );
}
