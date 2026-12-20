/**
 * Second reader, FX-hidden-sweep-2: one driver per case in
 * `fx-hidden-sweep-2.json`. Choices over hidden cards (Lady Liberty over
 * HQ, Restoring Face over unrezzed cards, Executive Boot Camp's search of
 * R&D), choices over open cards (Corporate Town, Will-o'-the-Wisp), Tri-maf
 * Contact trashed facedown or faceup, and Wraparound's strength as each
 * seat sees it. A driver builds the position by legal moves where it can
 * (tests/helpers/game.ts), plays the listed steps and reports what the
 * engine did. It does not say what should happen.
 *
 * The batch's own keys (each explained in its `why`):
 * - `legal(<step>)`: whether the engine accepts the move the step tries:
 *   the action (`applyAction` on a copy), or at an open choice the option
 *   naming the card the step tries to choose (absent, or refused on a copy,
 *   is false). Probe steps are tried on a copy and not played.
 * - `chooser(<step>)`: who is asked at the choice the step answers ("none"
 *   when none is open).
 * - `runnerSees.options(<step>)`: how many options of the choice open in
 *   the Runner's own seat view (`engineIdView`) name a card (0 when no
 *   choice is open, or when the view shows only one "Hidden" option).
 * - `runnerSees.identity(<Card>)`: whether the Runner's seat view names the
 *   card's title anywhere.
 * - `revealedToRunner`: the titles of the cards the Runner's seat view
 *   lists as revealed since the case's first step, in order.
 * - `stackBottom`: the title of the bottom card of the stack.
 * - `seatSees.strength(<Card>,<seat>)`: the strength that seat's view shows
 *   for the installed ice.
 *
 * Numbers set directly, not reached by moves, say so in a comment.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState } from "../../src/index.js";
import type { Side } from "../../src/state/types/shared.js";
import type { Viewer } from "../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { walk } from "../helpers/walk.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
} from "../rulings/rulings-helpers.js";
import { accepts } from "./harness.js";
import type { Report } from "./harness.js";
import type { Driver } from "./driving.js";

/** Name each card for the comparison by its title. */
function name(r: Report, s: GameState, ...ids: string[]): void {
  for (const id of ids) {
    const title = s.cards[id]?.title;
    if (!title) throw new Error(`no card ${id}`);
    r.ids.set(title, id);
  }
}

/** Whether option id `option` names card `id`. */
function mentions(option: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w-])${escaped}($|[^\\w-])`).test(option);
}

/** Whether the open choice offers card `id` and the engine accepts it. */
function canChoose(s: GameState, id: string): boolean {
  const option = s.pendingChoice?.options.find((o) => mentions(o.id, id));
  return (
    option !== undefined &&
    accepts(s, { type: "choose_option", optionId: option.id })
  );
}

/** Choose the option naming card `id`. */
function choose(s: GameState, id: string): GameState {
  const option = s.pendingChoice?.options.find((o) => mentions(o.id, id));
  if (!option) throw new Error(`no option names ${id}`);
  return must(s, { type: "choose_option", optionId: option.id });
}

/** The open choice's option naming no card of the game: finding nothing. */
function optionNamingNoCard(s: GameState): string | undefined {
  return s.pendingChoice?.options.find(
    (o) => !Object.keys(s.cards).some((id) => mentions(o.id, id)),
  )?.id;
}

const chooser = (s: GameState): Side | "none" =>
  s.pendingChoice?.chooser ?? s.pendingTrashProgram?.chooser ?? "none";

/** Options of the choice in the Runner's own view that name a card. */
function runnerOptions(s: GameState): number {
  const options = engineIdView(s, "runner").pendingChoice?.options ?? [];
  const titles = new Set(Object.values(s.cards).map((c) => c.title));
  return options.filter(
    (o) =>
      Object.keys(s.cards).some((id) => mentions(o.id, id)) ||
      [...titles].some((t) => (o.label ?? "").includes(t)),
  ).length;
}

const runnerSeesTitle = (s: GameState, title: string): boolean =>
  JSON.stringify(engineIdView(s, "runner")).includes(title);

const revealCount = (s: GameState): number =>
  engineIdView(s, "runner").reveals.length;

function revealedSince(s: GameState, from: number): string[] {
  return engineIdView(s, "runner")
    .reveals.slice(from)
    .flatMap((e) => e.cards.map((c) => c.title ?? "?"));
}

function seatStrength(s: GameState, iceId: string, seat: Viewer) {
  for (const server of engineIdView(s, seat).servers) {
    const ice = server.ice.find((i) => i.id === iceId);
    if (ice) return ice.strength;
  }
  return undefined;
}

/** Take a click's credit until none are left. */
function spendClicks(s: GameState, side: Side): GameState {
  while ((side === "corp" ? s.corp.clicks : s.runner.clicks) > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return s;
}

const LADY = "lady-liberty-1";
const ATLAS = "project-atlas-1";

/**
 * Lady Liberty installed and rezzed on turn 1. Its 3 power counters are
 * set directly at the start of turn 2 (the turn-begin counter is replaced),
 * and HQ is set to Project Atlas and Hedge Fund after the mandatory draw.
 */
const ladyLiberty: Driver = (r) => {
  let s = newGame({ hq: ["lady-liberty", "project-atlas", "hedge-fund"] });
  s.corp.credits = 10; // for the rez cost of 5
  s = corpInstall(s, LADY, "new");
  s = rez(s, LADY);
  s = toCorpAction(endTurn(s));
  setZone(s, "corp:hq", [ATLAS, "hedge-fund-1"]);
  s.cards[LADY]!.powerCounters = 3; // set directly
  name(r, s, LADY, ATLAS, "hedge-fund-1");
  const reveals = revealCount(s);
  const use: Action = {
    type: "use_paid_ability",
    cardId: LADY,
    abilityId: "lady-liberty-score",
  };
  r.fact("legal(use)", accepts(s, use), "use");
  if (!accepts(s, use)) return;
  s = r.snap("use", must(s, use));
  r.fact("runnerSees.options(use)", runnerOptions(s), "use");
  r.fact("legal(pick-atlas)", canChoose(s, ATLAS), "pick-atlas");
  for (let i = 0; i < 5 && s.pendingChoice; i++) {
    const none = optionNamingNoCard(s);
    if (!none) break;
    s = must(s, { type: "choose_option", optionId: none });
  }
  r.snap("done", s);
  r.fact(
    "runnerSees.identity(Project Atlas)",
    runnerSeesTitle(s, "Project Atlas"),
    "done",
  );
  r.fact("revealedToRunner", revealedSince(s, reveals), "done");
};

const RESTORING = "restoring-face-1";
const BATTY = "marcus-batty-1";
const PAD = "pad-campaign-1";

/**
 * Turn 1: the Corp installs Marcus Batty and PAD Campaign each in a new
 * remote, unrezzed. Turn 2: HQ is set to Restoring Face alone after the
 * mandatory draw, and the 3 bad publicity is set directly.
 */
function restoringFace(full: boolean): Driver {
  return (r) => {
    let s = newGame({ hq: ["restoring-face", "marcus-batty", "pad-campaign"] });
    s = corpInstall(s, BATTY, "new");
    s = corpInstall(s, PAD, "new");
    s = toCorpAction(endTurn(s));
    setZone(s, "corp:hq", [RESTORING]);
    s.corp.badPublicity = 3; // set directly
    name(r, s, RESTORING, BATTY, PAD);
    const reveals = revealCount(s);
    s = r.snap("play", play(s, RESTORING));
    r.fact("runnerSees.options(pick-batty)", runnerOptions(s), "play");
    if (full) r.fact("legal(pick-pad)", canChoose(s, PAD), "pick-pad");
    r.fact("chooser(pick-batty)", chooser(s), "pick-batty");
    r.fact("legal(pick-batty)", canChoose(s, BATTY), "pick-batty");
    if (!canChoose(s, BATTY)) return;
    s = r.snap("pick-batty", choose(s, BATTY));
    if (!full) return;
    r.fact("revealedToRunner", revealedSince(s, reveals), "pick-batty");
    r.fact("chooser(remove-bp)", chooser(s), "remove-bp");
    const two = s.pendingChoice?.options.find((o) => /2/.test(o.id))?.id;
    if (two) s = must(s, { type: "choose_option", optionId: two });
    r.snap("remove-bp", s);
    r.fact(
      "runnerSees.identity(PAD Campaign)",
      runnerSeesTitle(s, "PAD Campaign"),
      "remove-bp",
    );
  };
}

const EBC = "executive-boot-camp-1";

/**
 * Executive Boot Camp installed and rezzed on turn 1, after the mandatory
 * draw. R&D, HQ, Archives and the Corp's 5 credits are then set directly.
 */
const executiveBootCamp: Driver = (r) => {
  let s = newGame({
    hq: ["executive-boot-camp", "hedge-fund"],
    rd: [
      "hedge-fund",
      "pad-campaign",
      "melange-mining-corp",
      "ice-wall",
      "project-atlas",
    ],
  });
  s = corpInstall(s, EBC, "new");
  s = rez(s, EBC);
  const rd = [PAD, "melange-mining-corp-1", "ice-wall-1", "project-atlas-1"];
  setZone(s, "corp:rd", rd);
  setZone(s, "corp:hq", ["hedge-fund-1"]);
  setZone(s, "corp:archives", []);
  s.corp.credits = 5; // set directly
  name(r, s, EBC, "hedge-fund-1", ...rd);
  const reveals = revealCount(s);
  s = r.snap(
    "use",
    act(s, { type: "use_paid_ability", cardId: EBC, abilityId: "ebc-search" }),
  );
  r.fact("runnerSees.options(find-pad)", runnerOptions(s), "use");
  r.fact(
    "legal(find-melange)",
    canChoose(s, "melange-mining-corp-1"),
    "find-melange",
  );
  r.fact("legal(find-ice-wall)", canChoose(s, "ice-wall-1"), "find-ice-wall");
  const none = optionNamingNoCard(s);
  r.fact(
    "legal(fail-to-find)",
    none !== undefined && accepts(s, { type: "choose_option", optionId: none }),
    "fail-to-find",
  );
  r.fact("chooser(find-pad)", chooser(s), "find-pad");
  r.fact("legal(find-pad)", canChoose(s, PAD), "find-pad");
  if (!canChoose(s, PAD)) return;
  s = choose(s, PAD);
  r.snap("find-pad", s);
  r.fact("revealedToRunner", revealedSince(s, reveals), "find-pad");
  r.fact(
    "runnerSees.identity(Melange Mining Corp.)",
    runnerSeesTitle(s, "Melange Mining Corp."),
    "find-pad",
  );
};

const TOWN = "corporate-town-1";
const CASTS = "daily-casts-1";
const LIBERATED = "liberated-account-1";

/**
 * Turn 1: the Corp scores Hostile Takeover. The Runner installs Daily Casts
 * and Liberated Account (credits for them set directly). Turn 2: the Corp
 * installs Corporate Town and rezzes it, forfeiting Hostile Takeover; the
 * Runner takes credits; turn 3 begins.
 */
const corporateTown: Driver = (r) => {
  let s = newGame({
    hq: ["hostile-takeover", "corporate-town"],
    grip: ["daily-casts", "liberated-account"],
  });
  s = installAndScore(s, "hostile-takeover-1");
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  s = toRunnerAction(s);
  s.runner.credits = 20; // for the two installs
  s = runnerInstall(s, CASTS);
  s = runnerInstall(s, LIBERATED);
  s = toCorpAction(s);
  s = corpInstall(s, TOWN, "new");
  s = act(s, { type: "rez_asset", cardId: TOWN });
  s = endTurn(s);
  s = spendClicks(s, "runner");
  s = drive(s, atCorpAction);
  name(r, s, TOWN, CASTS, LIBERATED);
  r.snap("turn-begins", s);
  const decline = s.pendingChoice?.options.find((o) => o.id !== "trash")?.id;
  r.fact(
    "legal(decline)",
    s.pendingChoice?.sourceId === TOWN &&
      decline !== undefined &&
      accepts(s, { type: "choose_option", optionId: decline }),
    "decline",
  );
  if (s.pendingChoice?.sourceId !== TOWN) return;
  s = must(s, { type: "choose_option", optionId: "trash" });
  r.fact("chooser(trash-casts)", chooser(s), "trash-casts");
  r.fact(
    "legal(pick-liberated)",
    accepts(s, { type: "choose_trash_program", cardId: LIBERATED }),
    "pick-liberated",
  );
  const casts: Action = { type: "choose_trash_program", cardId: CASTS };
  r.fact("legal(trash-casts)", accepts(s, casts), "trash-casts");
  if (!accepts(s, casts)) return;
  r.snap("trash-casts", must(s, casts));
};

const WISP = "will-o-the-wisp-1";
const CORRODER = "corroder-1";
const GORDIAN = "gordian-blade-1";

/**
 * Will-o'-the-Wisp installed in a new remote and rezzed (with Ice Wall
 * protecting it when `withIce`); the Runner installs Corroder and Gordian
 * Blade and, its credits then set to 5 directly, runs the remote. With
 * Ice Wall, Corroder breaks its subroutine.
 */
function wisp(withIce: boolean): Driver {
  return (r) => {
    let s = newGame({
      hq: ["will-o-the-wisp", "ice-wall"],
      grip: ["corroder", "gordian-blade"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 20; // for the installs and rezzes
    s = corpInstall(s, WISP, "new");
    const server = serverOf(s, WISP);
    s = rez(s, WISP);
    if (withIce) s = corpInstall(s, "ice-wall-1", { ice: server });
    s = toRunnerAction(s);
    s.runner.credits = 20; // for the installs
    s = runnerInstall(s, CORRODER);
    s = runnerInstall(s, GORDIAN);
    s.runner.credits = 5; // set directly
    setZone(s, "runner:stack", [
      "sure-gamble-1",
      "sure-gamble-2",
      "sure-gamble-3",
    ]);
    name(r, s, WISP, CORRODER, GORDIAN);
    if (withIce) {
      name(r, s, "ice-wall-1");
      s = startRun(s, server, "encounter_ice", 0, { rez: ["ice-wall-1"] });
      s = must(s, {
        type: "break_subroutine",
        breakerId: CORRODER,
        subIndex: 0,
      });
    } else {
      s = act(s, { type: "basic_run", serverId: server });
    }
    s = walk(s, (x) => x.pendingChoice?.sourceId === WISP || !x.run);
    r.snap("run", s);
    r.fact("chooser(trash-wisp)", chooser(s), "trash-wisp");
    const trash: Action = { type: "choose_option", optionId: "trash" };
    r.fact(
      "legal(trash-wisp)",
      s.pendingChoice?.sourceId === WISP && accepts(s, trash),
      "trash-wisp",
    );
    if (s.pendingChoice?.sourceId !== WISP) return;
    s = r.snap("trash-wisp", must(s, trash));
    r.fact("legal(pick-gordian)", canChoose(s, GORDIAN), "pick-gordian");
    if (!withIce) {
      r.fact("legal(pick-corroder)", canChoose(s, CORRODER), "pick-corroder");
      r.snap(
        "done",
        walk(s, (x) => !x.run && !x.pendingChoice),
      );
      return;
    }
    r.fact("chooser(pick-corroder)", chooser(s), "pick-corroder");
    if (canChoose(s, CORRODER)) s = choose(s, CORRODER);
    r.snap(
      "pick-corroder",
      walk(s, (x) => !x.run && !x.pendingChoice),
    );
    const bottom = s.runner.deck.at(-1);
    r.fact(
      "stackBottom",
      bottom ? (s.cards[bottom]?.title ?? null) : null,
      "pick-corroder",
    );
  };
}

const TRIMAF = "tri-maf-contact-1";
const OAD = "observe-and-destroy-1";
const FILL = [
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
  "sure-gamble",
];

/**
 * Turn 1: the Corp takes credits. The Runner (Apex when `facedown`)
 * installs Tri-maf Contact, facedown by Apex's ability or faceup by an
 * install action, leaving 5 cards in the grip, then takes credits. Turn 2:
 * the Runner's 3 credits and 1 tag are set directly, and the Corp plays
 * Observe and Destroy on Tri-maf Contact.
 */
function triMaf(facedown: boolean): Driver {
  return (r) => {
    let s = newGame({
      hq: ["observe-and-destroy"],
      grip: ["tri-maf-contact", ...FILL],
      ...(facedown ? { runnerIdentity: "apex-invasive-predator" } : {}),
    });
    s = spendClicks(s, "corp");
    s = drive(s, atRunnerAction);
    if (facedown) {
      s = must(s, { type: "choose_option", optionId: "accept" });
      s = choose(s, TRIMAF);
    } else {
      s = runnerInstall(s, TRIMAF);
    }
    // The grip is the 5 other cards the case names (set directly).
    setZone(
      s,
      "runner:grip",
      [1, 2, 3, 4, 5].map((n) => `sure-gamble-${n}`),
    );
    s = spendClicks(s, "runner");
    s = drive(s, atCorpAction);
    setZone(s, "corp:hq", [OAD]);
    s.runner.credits = 3; // set directly
    s.runner.tags = 1; // set directly
    name(r, s, TRIMAF, OAD);
    s = play(s, OAD);
    if (canChoose(s, TRIMAF)) s = choose(s, TRIMAF);
    s = walk(s, (x) => atCorpAction(x));
    r.snap("trash", s);
  };
}

const WRAP = "wraparound-1";

/**
 * Wraparound installed protecting HQ and rezzed by the Corp on turn 1; the
 * Runner installs Corroder, then runs HQ.
 */
const wraparound: Driver = (r) => {
  let s = newGame({ hq: ["wraparound"], grip: ["corroder"] });
  s.corp.credits = 20; // for the rez cost
  s = corpInstall(s, WRAP, { ice: "hq" });
  // Ice is rezzed only when a rule allows it; rezzed here directly, its
  // cost paid (CR 4.6.9, 1.17.1).
  s.cards[WRAP]!.rezzed = true;
  s.corp.credits -= s.cards[WRAP]!.rezCost ?? 0;
  s = toRunnerAction(s);
  s = runnerInstall(s, CORRODER);
  name(r, s, WRAP, CORRODER);
  r.snap("look", s);
  for (const seat of ["corp", "runner"] as const) {
    r.fact(
      `seatSees.strength(Wraparound,${seat})`,
      seatStrength(s, WRAP, seat),
      "look",
    );
  }
  s = startRun(s, "hq", "encounter_ice", 0);
  r.snap("encounter", s);
  for (const seat of ["corp", "runner"] as const) {
    r.fact(
      `seatSees.strength(Wraparound,${seat})`,
      seatStrength(s, WRAP, seat),
      "encounter",
    );
  }
};

export const drivers: Record<string, Driver> = {
  "10.2.2a-lady-liberty-no-matching-agenda": ladyLiberty,
  "10.2.2a-restoring-face-unrezzed-sysop": restoringFace(true),
  "1.21.6-restoring-face-archives-facing": restoringFace(false),
  "8.7.2e-executive-boot-camp-search": executiveBootCamp,
  "1.14.5-corporate-town-trash-resource": corporateTown,
  "1.15.2e-will-o-the-wisp-no-breaker-used": wisp(false),
  "1.14.5-will-o-the-wisp-breaker-used": wisp(true),
  "8.1.4a-tri-maf-contact-facedown": triMaf(true),
  "9.1.8g-tri-maf-contact-faceup": triMaf(false),
  "10.2.3a-wraparound-fracter-installed": wraparound,
};
