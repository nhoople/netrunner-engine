/**
 * Second reader, the official rulings part 2 (AMAZE Amusements to DJ Fenris):
 * one driver per case in `rulings-sample-2.json`. A driver builds the
 * position, plays the listed steps and reports. It does not say what should
 * happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { cloneState, legalActions } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { currentMark } from "../../src/state/keywordsAndCredits/keywords.js";
import { clearRd, optionIds } from "../rulings/rulings-helpers.js";
import { putCard } from "../helpers/setup.js";
import { accepts, Board, hasOption, offered } from "./harness.js";
import type { Report } from "./harness.js";
import {
  accessedSince,
  accessing,
  atEncounter,
  breakSubs,
  corpTurnBegins,
  corpWindow,
  debug,
  encounterOrOver,
  go,
  handOver,
  idle,
  playRun,
  raw,
  run,
  runnerTurnBegins,
  what,
} from "./driving.js";
import type { Driver } from "./driving.js";

/** An ability of a card, if the engine offers it; `part` narrows it. */
const ability = (s: GameState, cardId: string, part = "") =>
  offered(s, "use_paid_ability", cardId).find((a) =>
    JSON.stringify(a).includes(part),
  );

/** The first legal action of a type whose JSON holds every `parts` entry. */
const legal = (s: GameState, type: Action["type"], ...parts: string[]) =>
  legalActions(s).find(
    (a) => a.type === type && parts.every((p) => JSON.stringify(a).includes(p)),
  );

const atApproach = (s: GameState): boolean => s.timingKey === "run.approachPaw";

/** Run to the access of one card, taking the obvious steps on the way. */
function toAccessOf(s: GameState, cardId: string, answers: string[] = []) {
  s = go(
    s,
    (x) => offered(x, "access_card", cardId).length > 0 || idle(x),
    answers,
  );
  if (offered(s, "access_card", cardId).length > 0) {
    s = raw(s, { type: "access_card", cardId });
  }
  return s;
}

/** AMAZE Amusements and an agenda in a remote; the Runner trashes it on access. */
function amazeAccess(r: Report, rezzed: boolean): void {
  const b = new Board(r, "runner", 5);
  const [amaze, remote] = b.remote("amaze-amusements", rezzed);
  b.root("hostile-takeover", remote);
  let s = toAccessOf(run(b.s, remote), amaze);
  debug("amaze:", what(s));
  const trash = offered(s, "trash_accessed", amaze)[0];
  if (trash) s = raw(s, trash);
  r.snap("run", go(s, idle));
}

/** Ansel 1.0 on R&D: its last subroutine resolves, then PAD Campaign is accessed. */
function anselCarnivore(r: Report, alsoTrashCost: boolean): void {
  const b = new Board(r, "runner", 5);
  const ansel = b.ice("ansel-1-0", "rd");
  const [pad] = b.rd("pad-campaign");
  const carnivore = b.rig("carnivore");
  b.grip("sure-gamble", "sure-gamble", "sure-gamble");
  let s = go(run(b.s, "rd"), encounterOrOver);
  debug("ansel:", JSON.stringify(legalActions(s)).slice(0, 500));
  const click = legalActions(s).find(
    (a) => a.type === "break_bioroid_subroutine",
  );
  if (click) s = raw(s, click);
  s = go(
    raw(s, { type: "pass_window" }),
    (x) => !x.pendingChoice && (!x.run || !atEncounter(x)),
    ["decline"],
  );
  r.snap("encounter", s);
  s = toAccessOf(s, pad!);
  debug("ansel access:", JSON.stringify(legalActions(s)).slice(0, 500));
  const eat = offered(s, "access_trash_from_grip").length > 0;
  const pay = offered(s, "trash_accessed", pad).length > 0;
  r.fact("legal(access)", alsoTrashCost ? eat || pay : eat, "access");
  r.snap("access", go(s, idle));
  void ansel;
  void carnivore;
}

/** Rezzed copies of Bladderwort when the Corp's turn begins. */
function bladderwort(r: Report, credits: number, copies: number): void {
  const b = new Board(r, "runner", 5);
  for (let i = 0; i < copies; i++) b.remote("bladderwort", true);
  b.grip("sure-gamble", "sure-gamble", "sure-gamble");
  b.s.corp.credits = credits;
  // Read before the mandatory draw changes nothing these cases look at.
  r.snap("begin", corpTurnBegins(b.s, ["Bladderwort", "Bladderwort"]));
}

/** RNG Key names a number before Hokusai Grid's damage; Blood in the Water is accessed. */
function bloodRng(r: Report, named: number): void {
  const b = new Board(r, "runner", 5);
  b.root("hokusai-grid", "hq", true);
  const [blood] = b.hq("blood-in-the-water");
  b.rig("rng-key");
  b.grip("sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble");
  let s = go(
    run(b.s, "hq"),
    (x) => offered(x, "access_card").length > 0 || idle(x),
    ["RNG Key", "accept", `${named}`, "Hokusai"],
    (x) => {
      if (x.pendingChoice) debug("rng:", what(x));
      return undefined;
    },
  );
  r.snap("run", s);
  if (offered(s, "access_card", blood).length) {
    s = raw(s, { type: "access_card", cardId: blood! });
  }
  debug("rng access:", what(s), JSON.stringify(legalActions(s)));
  s = go(s, idle, ["credits", "gain", "accept"]);
  debug(
    "rng log:",
    JSON.stringify(
      s.log
        .filter((l) => /RNG|Hokusai|net damage|reveal|Blood/i.test(l))
        .slice(-10),
    ),
  );
  r.snap("access", s);
}

const CENTRALS = ["hq", "rd", "archives"];

/**
 * A hook that resolves a sabotage with the Corp taking the named HQ cards and
 * no others. Where the engine asks card by card and offers no way to stop, the
 * first card it offers is taken.
 */
const sabotage =
  (hqCardIds: string[], fewest = false) =>
  (s: GameState): GameState | undefined => {
    if (legal(s, "resolve_sabotage")) {
      // `fewest`: the smallest number of the named cards the engine accepts.
      const sets = fewest
        ? hqCardIds.map((_, n) => hqCardIds.slice(0, n)).concat([hqCardIds])
        : [hqCardIds];
      const ok = sets.find((ids) =>
        accepts(s, { type: "resolve_sabotage", hqCardIds: ids }),
      );
      return raw(s, { type: "resolve_sabotage", hqCardIds: ok ?? hqCardIds });
    }
    const ids = optionIds(s);
    if (!ids.some((id) => id.startsWith("sabotage-"))) return undefined;
    debug("sabotage:", ids.join(" | "));
    const want = fewest
      ? undefined
      : hqCardIds
          .map((id) => `sabotage-hq:${id}`)
          .find((id) => ids.includes(id));
    const stop = ids.find((id) => !id.startsWith("sabotage-hq:"));
    return raw(s, {
      type: "choose_option",
      optionId: want ?? stop ?? ids[0]!,
    });
  };

/** Carnivore on the top card of R&D, as René "Loup" Arcemont or not. */
function carnivore(r: Report, top: string, grip: number, loup: boolean): void {
  const b = new Board(r, "runner", 5);
  if (loup) b.identity("runner", "rene-loup-arcemont-party-animal");
  b.rig("carnivore");
  b.grip(...Array.from({ length: grip }, () => "sure-gamble"));
  b.stack("easy-mark", "easy-mark");
  const [card] = b.rd(top);
  let s = toAccessOf(run(b.s, "rd"), card!);
  debug("carnivore:", JSON.stringify(legalActions(s)));
  const eat = offered(s, "access_trash_from_grip")[0];
  r.fact("legal(access)", Boolean(eat));
  if (eat) s = raw(s, eat);
  r.snap("access", go(s, idle, ["sure-gamble", "sure-gamble", "accept"]));
}

/** Chastushka with HQ and R&D of given sizes; the Corp favours one of them. */
function chastushka(
  r: Report,
  hq: number,
  rd: number,
  favour: "hq" | "rd",
): void {
  const b = new Board(r, "runner", 5);
  const hand = b.hq(...Array.from({ length: hq }, () => "hedge-fund"));
  clearRd(b.s);
  b.rd(...Array.from({ length: rd }, () => "pad-campaign"));
  const [song] = b.grip("chastushka");
  // Favouring HQ, the Corp names every HQ card; favouring R&D, none.
  const s = go(
    playRun(b.s, song!, "hq"),
    idle,
    [],
    sabotage(hand, favour === "rd"),
  );
  r.fact("corp.rd", s.corp.deck.length);
  r.snap("play", s);
}

function commission(r: Report, clicks: number): void {
  const b = new Board(r, "runner", 5);
  b.s.runner.clicks = clicks;
  const [card] = b.grip("creative-commission");
  const can = offered(b.s, "play_event", card).length > 0;
  r.fact("legal(play)", can);
  r.snap(
    "play",
    can
      ? go(
          raw(b.s, { type: "play_event", cardId: card! }),
          (x) => !x.pendingChoice && x.timingKey !== "runner.actionPaw",
        )
      : b.s,
  );
}

/** HQ with a rezzed Crisium Grid is run and the grid trashed; then Emergency Shutdown. */
export function crisiumShutdown(r: Report): void {
  const b = new Board(r, "runner", 5);
  const grid = b.root("crisium-grid", "hq", true);
  b.hq("hedge-fund");
  const wall = b.ice("ice-wall", "rd");
  const [shutdown] = b.grip("emergency-shutdown");
  const { s: after } = accessing(run(b.s, "hq"), {
    choose: (_x, ids) => ids.find((id) => id !== grid) ?? ids[0],
    onAccess: (x, cardId) => {
      const trash =
        cardId === grid ? offered(x, "trash_accessed", grid)[0] : undefined;
      return trash ? raw(x, trash) : undefined;
    },
  });
  let s = go(after, idle);
  r.snap("run", s);
  const can = offered(s, "play_event", shutdown).length > 0;
  r.fact("legal(shutdown)", can, "shutdown");
  if (can)
    s = go(raw(s, { type: "play_event", cardId: shutdown! }), idle, [wall]);
  r.snap("shutdown", s);
}

/** Sneakdoor Beta with a rezzed Crisium Grid in the root of HQ or of Archives. */
function sneakdoorCrisium(r: Report, gridOn: "hq" | "archives"): void {
  const b = new Board(r, "runner", 5);
  const door = b.rig("sneakdoor-beta");
  const grid = b.root("crisium-grid", gridOn, true);
  b.hq("hedge-fund");
  if (gridOn === "archives") b.archives("pad-campaign");
  const from = b.s.log.length;
  const { s } = accessing(raw(b.s, ability(b.s, door)!), {
    choose: (_x, ids) => ids.find((id) => id !== grid) ?? ids[0],
  });
  const done = go(s, idle);
  r.fact("accessed", accessedSince(done, from));
  r.snap("run", done);
}

/** Divide and Conquer, with upgrades in the roots or with Aumakua installed. */
function divide(r: Report, upgrades: boolean): void {
  const b = new Board(r, "runner", 5);
  if (upgrades) {
    b.root("sansan-city-grid", "hq");
    b.root("malapert-data-vault", "rd");
  } else {
    b.rig("aumakua");
  }
  b.archives("ice-wall");
  b.hq("hedge-fund");
  b.rd("pad-campaign");
  const [event] = b.grip("divide-and-conquer");
  const from = b.s.log.length;
  const s = go(playRun(b.s, event!, "archives"), idle, ["accept", "accept"]);
  r.fact("accessed", accessedSince(s, from));
  r.snap("play", s);
}

/** Diviner on HQ and one card in the grip. */
function diviner(r: Report, gripCard: string, hq: number): void {
  const b = new Board(r, "runner", 5);
  b.ice("diviner", "hq");
  b.hq(...Array.from({ length: hq }, () => "hedge-fund"));
  b.grip(gripCard);
  let s = go(run(b.s, "hq"), encounterOrOver);
  s = go(raw(s, { type: "pass_window" }), idle);
  debug(
    "diviner:",
    JSON.stringify(
      s.log
        .filter((l) =>
          /Diviner|net damage|Sure Gamble|run ends|End the run|odd/i.test(l),
        )
        .slice(-6),
    ),
  );
  r.snap("run", s);
}

export const drivers: Record<string, Driver> = {
  "amaze-amusements#1": (r) => {
    const b = new Board(r, "runner", 5);
    const [amaze, remote] = b.remote("amaze-amusements", true);
    b.root("hostile-takeover", remote);
    const operative = b.rig("political-operative");
    let s = go(
      run(b.s, remote),
      (x) => Boolean(ability(x, operative)) || idle(x),
    );
    debug("operative:", what(s));
    const use = ability(s, operative, amaze) ?? ability(s, operative);
    if (use) s = go(raw(s, use), (x) => !x.pendingChoice, [amaze, "3"]);
    r.snap("operative", s);
    r.snap("steal", go(s, idle));
  },

  "amaze-amusements#2": (r) => amazeAccess(r, false),
  "amaze-amusements#2#b": (r) => amazeAccess(r, true),

  "anemone#1": (r) => {
    const b = new Board(r, "runner", 5);
    const [, remote] = b.remote("send-a-message");
    const anemone = b.ice("anemone", remote, false);
    const [fund] = b.hq("hedge-fund");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    let asked = false;
    let s = go(
      run(b.s, remote),
      (x) => idle(x) || hasOption(x, "trash-hq-net"),
      ["accept", anemone, "accept"],
      (x) => {
        if (x.pendingChoice) debug("anemone:", what(x));
        return undefined;
      },
    );
    r.snap("steal", s);
    if (s.pendingChoice && hasOption(s, "trash-hq-net")) {
      asked = true;
      s = go(s, idle, ["trash-hq-net", fund!]);
    }
    r.fact("legal(ability)", asked, "ability");
    r.snap("ability", s);
  },

  "anoetic-void#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("ice-wall", "hq");
    const voidId = b.root("anoetic-void", "hq");
    b.hq("hedge-fund", "hedge-fund", "hedge-fund");
    const corroder = b.rig("corroder");
    let s = go(run(b.s, "hq"), encounterOrOver);
    s = breakSubs(s, corroder, 1);
    s = go(raw(s, { type: "pass_window" }), (x) =>
      ["run.jackOutWindow", "run.approachServerPaw"].includes(x.timingKey),
    );
    debug("void:", what(s));
    r.snap("pass", s);
    // On to the window after the Runner's position moves inward (6.9.4e).
    s = go(
      s,
      (x) => offered(x, "rez_asset", voidId).length > 0 || idle(x),
      [],
      (x) =>
        x.timingKey === "run.jackOutWindow" && legal(x, "continue_run")
          ? raw(x, { type: "continue_run" })
          : !offered(x, "rez_asset", voidId).length &&
              x.run &&
              legal(x, "pass_window") &&
              x.timingKey !== "run.jackOutWindow"
            ? handOver(x)
            : undefined,
    );
    debug("void window:", what(s));
    const rez = offered(s, "rez_asset", voidId)[0];
    r.fact("legal(rez)", Boolean(rez) && Boolean(s.run), "rez");
    if (rez) s = raw(s, rez);
    r.snap("rez", s);
    const from = s.log.length;
    // The engine offers Anoetic Void as a paid ability at the approach of the server.
    s = go(
      s,
      (x) => Boolean(ability(x, voidId)) || idle(x),
      [],
      (x) =>
        x.run && !ability(x, voidId) && legal(x, "pass_window")
          ? handOver(x)
          : undefined,
    );
    debug("void use:", what(s), JSON.stringify(ability(s, voidId)));
    const use = ability(s, voidId);
    if (use) s = go(raw(s, use), idle, ["hedge-fund", "hedge-fund"]);
    else s = go(s, idle);
    r.fact("accessed", accessedSince(s, from), "approach");
    r.snap("approach", s);
  },

  "anoetic-void#2": (r) => {
    const b = new Board(r, "runner", 5);
    const voidId = b.root("anoetic-void", "hq", true);
    b.hq("hedge-fund");
    let s = go(
      run(b.s, "hq"),
      (x) => Boolean(ability(x, voidId)) || idle(x),
      [],
      (x) =>
        x.timingKey === "run.approachServerPaw" && legal(x, "pass_window")
          ? handOver(x)
          : undefined,
    );
    debug("void#2:", what(s));
    const use = ability(s, voidId);
    r.fact("legal(approach)", Boolean(use) && accepts(s, use!), "approach");
    if (use && accepts(s, use))
      s = go(raw(s, use), idle, ["hedge-fund", voidId]);
    r.snap("approach", s);
    r.snap("breach", go(s, idle));
  },

  "ansel-1-0#1": (r) => {
    const b = new Board(r, "runner", 5);
    const ansel = b.ice("ansel-1-0", "hq");
    const [wall] = b.hq("ice-wall", "hostile-takeover");
    let s = go(run(b.s, "hq"), encounterOrOver);
    s = go(
      raw(s, { type: "pass_window" }),
      (x) => !x.pendingChoice && (!x.run || !atEncounter(x)),
      ["accept", wall!, "install-dest-trash:hq", ansel, "done", "confirm"],
    );
    debug("ansel#1:", what(s));
    r.snap("install", s);
    r.snap("breach", go(s, idle));
  },

  "ansel-1-0#2": (r) => {
    const b = new Board(r, "runner", 5);
    const wall = b.ice("ice-wall", "hq", false);
    const ansel = b.ice("ansel-1-0", "hq");
    const [enigma] = b.hq("enigma", "hedge-fund");
    let s = go(run(b.s, "hq"), encounterOrOver, [], (x) =>
      atApproach(x) && legal(x, "continue_run") ? undefined : undefined,
    );
    s = go(
      raw(s, { type: "pass_window" }),
      (x) => !x.pendingChoice && (!x.run || !atEncounter(x)),
      [
        "accept",
        enigma!,
        "install-dest-trash:hq",
        ansel,
        wall,
        "done",
        "confirm",
      ],
    );
    debug("ansel#2:", what(s));
    r.snap("install", s);
    const from = s.log.length;
    let rezOffered = false;
    s = go(s, idle, [], (x) => {
      if (offered(x, "rez_ice", enigma).length > 0) rezOffered = true;
      return undefined;
    });
    r.fact("legal(rez Enigma)", rezOffered, "breach");
    r.fact("accessed", accessedSince(s, from), "breach");
    r.snap("breach", s);
  },

  "ansel-1-0#3": (r) => anselCarnivore(r, true),
  "carnivore#4": (r) => anselCarnivore(r, false),

  "artificial-cryptocrash#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [crash] = b.remote("artificial-cryptocrash");
    b.card(crash).advancementCounters = 4;
    b.s.runner.credits = 4;
    r.snap(
      "score",
      go(
        raw(corpWindow(b.s), legal(corpWindow(b.s), "score_agenda", crash)!),
        idle,
      ),
    );
  },

  "avgustina-ivanovskaya#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("avgustina-ivanovskaya");
    b.rig("demolisher");
    const [sucker] = b.grip("datasucker");
    const [fund] = b.hq("hedge-fund", "hedge-fund");
    let chooser = "nobody";
    const s = go(
      raw(b.s, legal(b.s, "basic_install", sucker!)!),
      idle,
      ["accept"],
      (x) => {
        const sab = legal(x, "resolve_sabotage");
        if (!sab) return undefined;
        // The engine's pending sabotage is the Corp's to resolve (PendingSabotage).
        chooser = x.pendingSabotage ? "corp" : "nobody";
        return raw(x, { type: "resolve_sabotage", hqCardIds: [fund!] });
      },
    );
    r.fact("chooser(install)", chooser);
    r.snap("install", s);
  },

  "ayla-bios-rahim-simulant-specialist#1": (r) => {
    const why =
      "createInitialState deals both starting hands from its own fixed decks before a driver can name Ayla as the identity or build a 45-card stack, so the setup of this position cannot be played";
    for (const key of ["runner.grip", "runner.stack", "setAside(Ayla)"]) {
      r.cannotObserve(key, why);
    }
    const b = new Board(r, "runner", 5);
    r.snap("setup", b.s);
    r.snap("mulligan", b.s);
  },

  "ayla-bios-rahim-simulant-specialist#2": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "ayla-bios-rahim-simulant-specialist");
    const aside = [1, 2, 3, 4].map(
      () => putCard(b.s, "sure-gamble", "runner:set-aside").id,
    );
    const hunger = b.rig("endless-hunger");
    b.ice("ice-wall", "hq");
    const s = go(run(b.s, "hq"), encounterOrOver);
    debug("hunger:", JSON.stringify(legalActions(s)).slice(0, 600));
    // Every way the engine offers to pay Endless Hunger's cost.
    const ways = [
      ...offered(s, "break_subroutine", hunger),
      ...offered(s, "use_paid_ability", hunger),
    ];
    r.fact(
      "legal(encounter)",
      ways.some((a) => aside.some((id) => JSON.stringify(a).includes(id))) ||
        aside.some((id) =>
          ways.some((a) =>
            accepts(s, { ...a, costCardIds: [id] } as unknown as Action),
          ),
        ),
    );
    r.fact("setAside(Ayla)", (s.runner.setAside ?? []).length);
    r.snap("encounter", s);
  },

  "azef-protocol#1": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", "ob-superheavy-logistics-extract-export-excel");
    const [azef, remote] = b.remote("azef-protocol");
    b.card(azef).advancementCounters = 3;
    const [pad] = b.remote("pad-campaign", true);
    const [vault, fund] = b.rd("malapert-data-vault", "hedge-fund");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    const w = corpWindow(b.s);
    const score = legal(w, "score_agenda", azef);
    debug("azef:", JSON.stringify(offered(w, "score_agenda")));
    const s = go(raw(w, score!), idle, [
      pad,
      "search",
      vault!,
      remote,
      "accept",
      fund!,
      "accept",
    ]);
    debug(
      "azef log:",
      JSON.stringify(
        s.log.filter((l) => /meat|Azef|Malapert|scor/i.test(l)).slice(-12),
      ),
    );
    r.snap("score", s);
  },

  "azef-protocol#2": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", "ob-superheavy-logistics-extract-export-excel");
    const [azef, remote] = b.remote("azef-protocol");
    b.card(azef).advancementCounters = 3;
    const [pad] = b.remote("pad-campaign", true);
    const [wort] = b.rd("bladderwort");
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    const w = corpWindow(b.s);
    // If the engine refuses a step, the state before that step is reported.
    let s = w;
    try {
      s = go(
        raw(w, legal(w, "score_agenda", azef)!),
        idle,
        [pad, "search", wort!, remote, "accept", "confirm"],
        (x) => {
          s = x;
          return undefined;
        },
      );
    } catch (error) {
      debug("azef#2:", (error as Error).message.slice(0, 300), what(s));
    }
    r.snap("score", s);
  },

  "azef-protocol#3": (r) => {
    const b = new Board(r, "corp", 5);
    const [azef, remote] = b.remote("azef-protocol");
    b.card(azef).advancementCounters = 2;
    const sansan = b.root("sansan-city-grid", remote, true);
    const [pad] = b.remote("pad-campaign");
    const w = corpWindow(b.s);
    const score = legal(w, "score_agenda", azef);
    debug("azef#3:", JSON.stringify(offered(w, "score_agenda")));
    // Scoring with a named card as the cost: it counts only if the agenda ends up scored.
    const scoredWith = (cost: string): GameState | undefined => {
      if (!score) return undefined;
      try {
        const t = go(raw(cloneState(w), score), idle, [cost, "accept"]);
        return t.cards[azef]!.zone === "corp:score" ? t : undefined;
      } catch (error) {
        debug("azef#3:", (error as Error).message.slice(0, 300));
        return undefined;
      }
    };
    r.fact("legal(sansan)", Boolean(scoredWith(sansan)), "sansan");
    r.snap("sansan", w);
    const viaPad = scoredWith(pad);
    r.fact("legal(pad)", Boolean(viaPad), "pad");
    r.snap("pad", viaPad ?? w);
  },

  "ballista#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.ice("ballista", "hq");
    const corroder = b.rig("corroder");
    b.hq("hedge-fund");
    let s = go(run(b.s, "hq"), encounterOrOver);
    let chooser = "nobody";
    s = go(raw(s, { type: "pass_window" }), idle, ["trash", corroder], (x) => {
      if (x.pendingChoice && chooser === "nobody") {
        debug("ballista:", what(x));
        chooser = x.pendingChoice.chooser;
      }
      const pickProgram = legal(x, "choose_trash_program", corroder);
      if (pickProgram) {
        if (chooser === "nobody") chooser = "corp";
        return raw(x, pickProgram);
      }
      return undefined;
    });
    r.fact("chooser(sub)", chooser);
    r.snap("sub", s);
  },

  "big-deal#1": (r) => {
    const b = new Board(r, "corp", 20);
    const [office] = b.remote("offworld-office");
    const [deal] = b.hq("big-deal");
    let s = raw(b.s, { type: "play_operation", cardId: deal! });
    s = go(s, (x) => !x.pendingChoice && x.timingKey !== "corp.actionPaw", [
      office,
      "accept",
      "score",
    ]);
    debug("big deal:", what(s), JSON.stringify(s.log.slice(-6)));
    r.snap("play", s);
    r.fact(
      "legal(after)",
      s.timingKey === "corp.takeAction" &&
        Boolean(legal(s, "basic_gain_credit")),
      "after",
    );
    r.snap("after", s);
  },

  "big-deal#1#b": (r) => {
    const b = new Board(r, "corp", 20);
    const [message] = b.remote("send-a-message");
    const [deal] = b.hq("big-deal");
    let s = raw(b.s, { type: "play_operation", cardId: deal! });
    let scoreOffered = false;
    s = go(
      s,
      (x) => !x.pendingChoice,
      [message, "accept", "score"],
      (x) => {
        if (x.pendingChoice && !hasOption(x, message)) {
          debug("big deal b:", what(x));
          scoreOffered = true;
        }
        if (legal(x, "score_agenda", message)) scoreOffered = true;
        return undefined;
      },
    );
    r.fact(
      "legal(play)",
      scoreOffered && s.cards[message]!.zone === "corp:score",
    );
    r.snap("play", s);
  },

  "bladderwort#1": (r) => bladderwort(r, 3, 1),
  "bladderwort#1#b": (r) => bladderwort(r, 4, 1),
  "bladderwort#2": (r) => bladderwort(r, 3, 2),

  "blood-in-the-water#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [blood] = b.remote("blood-in-the-water");
    b.card(blood).advancementCounters = 3;
    b.remote("amani-senai", true);
    b.grip("sure-gamble", "sure-gamble", "sure-gamble");
    const corroder = b.rig("corroder");
    b.s.runner.credits = 5;
    const w = corpWindow(b.s);
    let base: number | null = null;
    const s = go(
      raw(w, legal(w, "score_agenda", blood)!),
      idle,
      ["accept", "Amani", corroder],
      (x) => {
        if (!x.trace) return undefined;
        if (base === null) {
          base =
            (x.trace as { baseStrength?: number; base?: number })
              .baseStrength ??
            (x.trace as { base?: number }).base ??
            null;
          debug("trace:", JSON.stringify(x.trace));
        }
        const boost = legalActions(x).filter((a) => a.type === "boost_trace");
        // The Corp spends nothing; the Runner spends 2.
        const two = boost.find((a) => (a as { credits: number }).credits === 2);
        const zero = boost.find(
          (a) => (a as { credits: number }).credits === 0,
        );
        const runnerToBoost =
          Boolean((x.trace as { corpBoosted?: boolean }).corpBoosted) ||
          JSON.stringify(x.trace).includes('"phase":"runner');
        if (boost.length) return raw(x, runnerToBoost && two ? two : zero!);
        return undefined;
      },
    );
    // The engine resolves this trace at once; its log states the strength it began with.
    const started = s.log
      .map((l) => /^Trace initiated strength (\d+)/.exec(l))
      .filter(Boolean)
      .pop();
    r.fact("trace.base", base ?? (started ? Number(started[1]) : null));
    r.snap("score", s);
  },

  "blood-in-the-water#2": (r) => bloodRng(r, 3),
  "blood-in-the-water#2#b": (r) => bloodRng(r, 4),

  "bran-1-0#1": (r) => {
    const b = new Board(r, "runner", 5);
    const bran = b.ice("bran-1-0", "hq");
    const [wall] = b.hq("ice-wall", "hedge-fund");
    let s = go(run(b.s, "hq"), encounterOrOver);
    s = go(
      raw(s, { type: "pass_window" }),
      (x) => !x.pendingChoice && (!x.run || !atEncounter(x)),
      ["accept", wall!, bran, "done", "confirm"],
    );
    debug("bran#1:", what(s));
    r.snap("install", s);
    s = go(
      s,
      (x) => offered(x, "rez_ice", wall).length > 0 || idle(x),
      [],
      (x) =>
        x.run &&
        atApproach(x) &&
        !offered(x, "rez_ice", wall).length &&
        legal(x, "pass_window")
          ? handOver(x)
          : undefined,
    );
    if (offered(s, "rez_ice", wall).length)
      s = raw(s, offered(s, "rez_ice", wall)[0]!);
    r.snap("approach", go(s, idle));
  },

  "bran-1-0#2": (r) => {
    const b = new Board(r, "runner", 5);
    const bran = b.ice("bran-1-0", "hq");
    const [wall] = b.hq("ice-wall", "hedge-fund");
    let s = go(run(b.s, "hq"), encounterOrOver);
    debug("bran#2:", JSON.stringify(legalActions(s)).slice(0, 500));
    // The Runner loses 2 clicks to break the second and third subroutines.
    for (const index of [1, 2]) {
      const click =
        legalActions(s).find(
          (a) =>
            a.type === "break_bioroid_subroutine" &&
            JSON.stringify(a).includes(`:${index}`),
        ) ??
        legalActions(s).find(
          (a) =>
            a.type === "break_bioroid_subroutine" &&
            (a as { subroutineIndex?: number }).subroutineIndex === index,
        );
      if (click) s = raw(s, click);
    }
    s = go(
      raw(s, { type: "pass_window" }),
      (x) => !x.pendingChoice && (!x.run || !atEncounter(x)),
      ["accept", wall!, "done", "confirm"],
    );
    r.snap("install", s);
    s = go(
      s,
      (x) => offered(x, "rez_ice", wall).length > 0 || idle(x),
      [],
      (x) =>
        x.run &&
        atApproach(x) &&
        !offered(x, "rez_ice", wall).length &&
        legal(x, "pass_window")
          ? handOver(x)
          : undefined,
    );
    if (offered(s, "rez_ice", wall).length)
      s = raw(s, offered(s, "rez_ice", wall)[0]!);
    r.snap("approach", s);
    void bran;
  },

  "captain-padma-isbister-intrepid-explorer#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "captain-padma-isbister-intrepid-explorer");
    const boat = b.rig("endurance");
    b.card(boat).powerCounters = 3;
    b.rd("hedge-fund");
    let asked = false;
    const s = go(
      raw(b.s, { type: "basic_run", serverId: "rd" }),
      (x) => !x.pendingChoice && Boolean(x.run),
      ["charge", boat],
      (x) => {
        if (x.pendingChoice) {
          debug("padma:", what(x));
          asked = true;
        }
        return undefined;
      },
    );
    r.fact("legal(begin)", asked);
    r.snap("begin", s);
  },

  "carnivore#1": (r) => carnivore(r, "hedge-fund", 2, true),
  "carnivore#1#b": (r) => carnivore(r, "hedge-fund", 1, true),
  "carnivore#2": (r) => carnivore(r, "ice-wall", 2, false),
  "carnivore#3": (r) => carnivore(r, "hostile-takeover", 2, false),

  "carpe-diem#1": (r) => {
    const b = new Board(r, "runner", 5);
    for (const server of CENTRALS) b.ice("ice-wall", server);
    const [carpe, stitch] = b.grip("carpe-diem", "backstitching");
    let s = go(raw(b.s, { type: "play_event", cardId: carpe! }), idle, [
      "decline",
    ]);
    const first = currentMark(s);
    debug("carpe mark:", first);
    r.fact("mark.set", first !== null, "carpe");
    r.snap("carpe", s);
    s = go(raw(s, legal(s, "basic_install", stitch!)!), idle);
    r.snap("install", s);
    s = go(run(s, first ?? "hq"), encounterOrOver);
    const bypass = ability(s, stitch!);
    r.fact("legal(run)", Boolean(bypass), "run");
    if (bypass) s = raw(s, bypass);
    r.snap("run", go(s, idle));
  },

  "carpe-diem#2": (r) => {
    const b = new Board(r, "corp", 5);
    b.rig("info-bounty");
    const [carpe] = b.grip("carpe-diem");
    b.s.runner.credits = 5;
    let s = runnerTurnBegins(b.s);
    const first = currentMark(s);
    r.fact("mark.set", first !== null, "begin");
    r.snap("begin", s);
    s.runner.credits = 5;
    s = go(raw(s, { type: "play_event", cardId: carpe! }), idle, ["decline"]);
    r.fact(
      "mark.unchanged",
      first !== null && currentMark(s) === first,
      "carpe",
    );
    r.snap("carpe", s);
  },

  "carpe-diem#3": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("info-bounty");
    const [carpe] = b.grip("carpe-diem");
    b.hq("hedge-fund");
    b.rd("hedge-fund");
    let s = b.s;
    for (const server of CENTRALS) s = go(run(s, server), idle);
    r.snap("runs", s);
    s = raw(s, { type: "play_event", cardId: carpe! });
    debug("carpe#3:", what(s), currentMark(s));
    s = go(s, idle, ["accept", "run"]);
    r.snap("carpe", s);
  },

  "chastushka#1": (r) => {
    const b = new Board(r, "runner", 5);
    const funds = b.hq("hedge-fund", "hedge-fund", "hedge-fund");
    b.rd("pad-campaign", "ice-wall");
    const [song] = b.grip("chastushka");
    const from = b.s.log.length;
    const s = go(
      playRun(b.s, song!, "hq"),
      idle,
      [],
      sabotage(funds.slice(0, 2)),
    );
    r.fact("accessed", accessedSince(s, from));
    r.snap("play", s);
  },

  "chastushka#2": (r) => chastushka(r, 1, 10, "hq"),
  "chastushka#3": (r) => chastushka(r, 5, 1, "rd"),
  "chastushka#4": (r) => chastushka(r, 1, 0, "hq"),

  "chastushka#5": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("demolisher");
    const funds = b.hq(
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
    );
    const [song] = b.grip("chastushka");
    r.snap(
      "play",
      go(playRun(b.s, song!, "hq"), idle, [], sabotage(funds.slice(0, 4))),
    );
  },

  "clearinghouse#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [house] = b.remote("clearinghouse");
    const can = offered(b.s, "advance", house).length > 0;
    r.fact("legal(advance)", can);
    r.snap(
      "advance",
      can ? go(raw(b.s, { type: "advance", cardId: house }), idle) : b.s,
    );
  },

  "clot#1": (r) => {
    const b = new Board(r, "corp", 5);
    const [takeover] = b.hq("hostile-takeover");
    b.rig("simulchip");
    b.rig("corroder");
    b.heap("clot");
    b.s.runner.credits = 5;
    debug(
      "clot install:",
      JSON.stringify(offered(b.s, "basic_install", takeover)).slice(0, 400),
    );
    let s = go(raw(b.s, legal(b.s, "basic_install", takeover!, "new")!), idle);
    s = go(raw(s, { type: "advance", cardId: takeover! }), idle);
    r.snap("install", s);
    // The second advance is applied without walking on, to see who acts first after it.
    s = raw(s, { type: "advance", cardId: takeover! });
    debug(
      "clot:",
      what(s),
      s.timingKey,
      JSON.stringify(legalActions(s)).slice(0, 300),
    );
    const corpFirst =
      Boolean(legal(s, "score_agenda", takeover!)) ||
      !legalActions(s).some((a) => a.type === "use_paid_ability");
    r.fact("priority", corpFirst ? "corp" : "runner", "advance");
    r.snap("advance", s);
    const score =
      legal(s, "score_agenda", takeover!) ??
      legal(corpWindow(s), "score_agenda", takeover!);
    r.fact("legal(score)", Boolean(score), "score");
    r.snap("score", score ? go(raw(s, score), idle) : s);
  },

  "clot#1#b": (r) => {
    const b = new Board(r, "corp", 5);
    const [takeover] = b.hq("hostile-takeover");
    const chip = b.rig("simulchip");
    b.rig("corroder");
    const [clot] = b.heap("clot");
    b.s.runner.credits = 5;
    let s = go(raw(b.s, legal(b.s, "basic_install", takeover!, "new")!), idle);
    s = raw(s, { type: "advance", cardId: takeover! });
    // The Corp passes priority in the window after the advance; the Runner uses Simulchip.
    for (let i = 0; i < 3 && !ability(s, chip); i++) {
      if (!legal(s, "pass_window")) break;
      s = handOver(s);
    }
    debug(
      "clot b:",
      what(s),
      s.activeSide,
      JSON.stringify(legalActions(s)).slice(0, 300),
      JSON.stringify(s.log.slice(-3)),
    );
    const use = ability(s, chip);
    if (use) s = go(raw(s, use), idle, [`install:${clot!}`]);
    else s = go(s, idle);
    debug(
      "clot b log:",
      JSON.stringify(
        s.log.filter((l) => /Simulchip|Clot|Corroder|heap/i.test(l)).slice(-8),
      ),
    );
    r.snap("install", s);
    s = go(raw(s, { type: "advance", cardId: takeover! }), idle);
    const w = corpWindow(s);
    r.fact(
      "legal(advance)",
      Boolean(legal(w, "score_agenda", takeover!)),
      "advance",
    );
    r.snap("advance", s);
  },

  "conduit#1": (r) => {
    const b = new Board(r, "runner", 5);
    const conduit = b.rig("conduit");
    b.card(conduit).virusCounters = 1;
    b.rd("hedge-fund", "pad-campaign", "ice-wall");
    const from = b.s.log.length;
    const s = go(raw(b.s, ability(b.s, conduit)!), idle, [
      "virus",
      "accept",
      "place",
    ]);
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "conduit#2": (r) => {
    const b = new Board(r, "runner", 5);
    const conduit = b.rig("conduit");
    b.card(conduit).virusCounters = 2;
    b.ice("ballista", "rd");
    b.rd("hedge-fund", "pad-campaign", "ice-wall");
    const from = b.s.log.length;
    let s = go(raw(b.s, ability(b.s, conduit)!), encounterOrOver);
    s = go(raw(s, { type: "pass_window" }), idle, ["trash", conduit], (x) => {
      const pickProgram = legal(x, "choose_trash_program", conduit);
      return pickProgram ? raw(x, pickProgram) : undefined;
    });
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "conduit#3": (r) => {
    const b = new Board(r, "runner", 5);
    const conduit = b.rig("conduit");
    b.card(conduit).virusCounters = 2;
    b.rd("hedge-fund", "cyberdex-virus-suite", "pad-campaign");
    const from = b.s.log.length;
    // The engine asks about Conduit's counter when the run is successful.
    // The breach is read from the last state in which the run is still on.
    let inRun: GameState | undefined;
    const s = go(
      raw(b.s, ability(b.s, conduit)!),
      idle,
      ["virus", "accept"],
      (x) => {
        if (x.run) inRun = cloneState(x);
        return undefined;
      },
    );
    r.fact("accessed", accessedSince(s, from), "breach");
    r.snap("breach", inRun ?? s);
    r.snap("end", s);
  },

  "cradle#1": (r) => {
    const b = new Board(r, "runner", 5);
    const cradle = b.rig("cradle");
    const sucker = b.rig("datasucker");
    b.card(sucker).virusCounters = 3;
    b.grip(...Array.from({ length: 6 }, () => "sure-gamble"));
    b.ice("enigma", "hq");
    let s = go(run(b.s, "hq"), encounterOrOver);
    debug("cradle:", JSON.stringify(legalActions(s)).slice(0, 500));
    r.fact(
      "legal(encounter)",
      offered(s, "break_subroutine", cradle).length > 0,
      "encounter",
    );
    r.snap("encounter", s);
    for (let i = 0; i < 3; i++) {
      const use = ability(s, sucker);
      if (use) s = raw(s, use);
    }
    const breakNow = offered(s, "break_subroutine", cradle)[0];
    r.fact("legal(suck)", Boolean(breakNow), "suck");
    if (breakNow)
      s = go(raw(s, breakNow), (x) => !x.pendingChoice, [
        "0",
        "1",
        "done",
        "all",
      ]);
    debug("cradle after:", what(s), s.runner.credits);
    r.snapFor("suck", "strength(Enigma)", s);
    s = go(
      raw(s, { type: "pass_window" }),
      (x) => idle(x) || x.timingKey === "run.jackOutWindow",
    );
    r.snap("suck", s);
  },

  "creative-commission#1": (r) => commission(r, 1),
  "creative-commission#1#b": (r) => commission(r, 2),

  "crisium-grid#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.root("crisium-grid", "hq", true);
    b.hq("hedge-fund", "hedge-fund");
    const [jail] = b.grip("jailbreak");
    const from = b.s.log.length;
    const s = go(playRun(b.s, jail!, "hq"), idle);
    r.fact("accessed", accessedSince(s, from));
    r.snap("play", s);
  },

  "crisium-grid#2": (r) => crisiumShutdown(r),

  "crisium-grid#3": (r) => {
    const b = new Board(r, "runner", 5);
    b.root("crisium-grid", "hq", true);
    b.hq("hostile-takeover");
    const from = b.s.log.length;
    const s = go(run(b.s, "hq"), idle);
    r.fact("accessed", accessedSince(s, from));
    r.snap("run", s);
  },

  "crisium-grid#4": (r) => sneakdoorCrisium(r, "hq"),
  "crisium-grid#5": (r) => sneakdoorCrisium(r, "archives"),

  "deep-dive#1": (r) => {
    const b = new Board(r, "runner", 5);
    b.s.runner.clicks = 6;
    b.hq("hedge-fund");
    b.rd(...Array.from({ length: 10 }, () => "hedge-fund"));
    const [dive] = b.grip("deep-dive");
    let s = b.s;
    for (const server of CENTRALS) s = go(run(s, server), idle);
    r.snap("runs", s);
    s = go(raw(s, { type: "play_event", cardId: dive! }), idle, [
      "accept",
      "decline",
    ]);
    // The engine spends the clicks itself; its log says for how many accesses.
    const spent = s.log
      .map((l) => /Deep Dive — spend (\d+) \[click\]/.exec(l))
      .filter(Boolean)
      .pop();
    debug("dive:", spent?.[0], s.runner.clicks);
    r.fact("legal(third)", Number(spent?.[1] ?? 0) >= 2, "third");
    r.snap("dive", s);
    r.snap("third", s);
  },

  "divert-power#1": (r) => {
    const b = new Board(r, "corp", 5);
    b.remote("pad-campaign", true);
    const [divert] = b.hq("divert-power");
    const can = offered(b.s, "play_operation", divert).length > 0;
    r.fact("legal(play)", can);
    r.snap(
      "play",
      can
        ? go(raw(b.s, { type: "play_operation", cardId: divert! }), idle, [
            "done",
            "decline",
            "done",
            "decline",
          ])
        : b.s,
    );
  },

  "divert-power#1#b": (r) => {
    const b = new Board(r, "corp", 5);
    const [divert] = b.hq("divert-power");
    r.fact("legal(play)", offered(b.s, "play_operation", divert).length > 0);
    r.snap("play", b.s);
  },

  "divide-and-conquer#1": (r) => divide(r, true),
  "divide-and-conquer#2": (r) => divide(r, false),

  "diviner#1": (r) => diviner(r, "easy-mark", 0),
  "diviner#1#b": (r) => diviner(r, "sure-gamble", 0),
  "diviner#2": (r) => diviner(r, "brute-force-hack", 0),
  "diviner#3": (r) => diviner(r, "sure-gamble", 2),

  "dj-fenris#1": (r) => {
    const b = new Board(r, "runner", 10);
    b.identity("runner", "ayla-bios-rahim-simulant-specialist");
    const dj = b.rig("dj-fenris");
    b.hostedOn("rene-loup-arcemont-party-animal", dj);
    const [doom] = b.grip("apocalypse");
    b.stack("sure-gamble", "sure-gamble", "sure-gamble");
    b.hq("pad-campaign", "pad-campaign");
    b.rd("pad-campaign", "pad-campaign", "pad-campaign");
    let s = b.s;
    s.config.stopAfterFirstCycle = false;
    for (const server of CENTRALS) s = go(run(s, server), idle);
    // Apocalypse takes the last click, so the game walks on to the Corp's turn.
    s = go(raw(s, { type: "play_event", cardId: doom! }), idle);
    r.snap("apocalypse", s);
    s = runnerTurnBegins(s);
    debug("dj:", what(s), s.runner.credits, s.runner.hand.length);
    const pad = s.corp.hand.find((id) => s.cards[id]!.title === "PAD Campaign");
    s = toAccessOf(run(s, "hq"), pad ?? "");
    const trash = legalActions(s).find((a) => a.type === "trash_accessed");
    if (trash) s = raw(s, trash);
    r.snap("next", go(s, idle));
  },
};
// END DRIVERS
