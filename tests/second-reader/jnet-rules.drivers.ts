/**
 * Second reader, the jinteki rules scenarios: one driver per case in
 * `jnet-rules.json`. A driver builds the position, plays the listed steps
 * and reports. It does not say what should happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { cloneState, seedRng } from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { clearRd } from "../rulings/rulings-helpers.js";
import { hostCard, putCard } from "../helpers/setup.js";
import { accepts, Board, offered, Report } from "./harness.js";
import {
  ability,
  accessing,
  atEncounter,
  breakSubs,
  corpTurnBegins,
  corpWindow,
  debug,
  encounterOrOver,
  go,
  idle,
  legalAction as legal,
  letSubsFire,
  raw,
  rezOnApproach,
  run,
  runnerTurnBegins,
  runnerWindow,
  spendClicks,
  toAccessOf,
  what,
} from "./driving.js";
import type { Driver, Hook } from "./driving.js";

/** Every choice is shown when debugging. */
const spy: Hook = (s) => {
  if (s.pendingChoice) debug("choice:", what(s));
  return undefined;
};

/** The Runner's install actions for one card, with where each puts it. */
const installs = (s: GameState, cardId: string) =>
  offered(s, "basic_install", cardId) as Extract<
    Action,
    { type: "basic_install" }
  >[];

/** Whether an install puts the card on the host `hostId`. */
const onto = (a: Action, hostId: string) =>
  JSON.stringify((a as { destination?: unknown }).destination).includes(
    `"${hostId}"`,
  );

/**
 * The Runner installs a card from the grip: on `hostId`, or with no host
 * when none is given. Throws when the engine does not offer that install.
 */
function install(s: GameState, cardId: string, hostId?: string): GameState {
  const all = installs(s, cardId);
  debug("installs:", JSON.stringify(all.map((a) => a.destination)));
  const action = hostId
    ? all.find((a) => onto(a, hostId))
    : all.find((a) => a.destination.kind === "installed");
  if (!action) {
    throw new Error(
      `no install of ${cardId} ${hostId ? `on ${hostId}` : "in the rig"}: ${what(s)}`,
    );
  }
  return go(raw(s, action), idle, [], spy);
}

/** Why a position with a Corp card on a Corp host is not played. */
const NO_CORP_HOST = (card: string, host: string) =>
  `the engine offers the Corp no install of ${card} on ${host}, and the setup helper installs only Runner cards onto a host`;

/** The Corp spends every click but the last gaining credits. */
function corpGainsCredits(s: GameState): GameState {
  while (s.corp.clicks > 1) s = go(raw(s, { type: "basic_gain_credit" }), idle);
  return s;
}

/** Off-Campus Apartment installed, two copies of Kati Jones in the grip. */
function apartment(r: Report) {
  const b = new Board(r, "runner", 10);
  const oca = b.rig("off-campus-apartment");
  const [first] = b.grip("kati-jones");
  // The second copy is not named: an observation of Kati Jones is of the first.
  const second = putCard(b.s, "kati-jones", "runner:grip").id;
  return { b, oca, first: first!, second };
}

/** Ansel 1.0 fires unbroken; its first subroutine trashes `target`. */
function anselTrashes(
  r: Report,
  rig: string[],
  target: string,
  runnerTrashes: string[],
): void {
  const b = new Board(r, "runner", 5);
  const ids = Object.fromEntries(rig.map((d) => [d, b.rig(d)]));
  const ansel = b.ice("ansel-1-0", "hq");
  b.hq("hedge-fund");
  let chooser: string | undefined;
  // Ansel's own choice takes `target`. The choice that follows, of what to
  // trash for memory, is answered with the cards the case names.
  const want = runnerTrashes.map((d) => ids[d]!);
  const choices: Hook = (x) => {
    spy(x);
    const pending = x.pendingTrashProgram;
    if (pending?.sourceId === ansel) {
      return raw(x, { type: "choose_trash_program", cardId: ids[target]! });
    }
    const option = x.pendingChoice?.options.find((o) =>
      want.every((id) => o.id.includes(id)),
    );
    if (!option || !x.pendingChoice) return undefined;
    chooser ??= x.pendingChoice.chooser;
    return raw(x, { type: "choose_option", optionId: option.id });
  };
  let s = go(run(b.s, "hq"), encounterOrOver, [], spy);
  if (!atEncounter(s))
    throw new Error(`no encounter with Ansel 1.0: ${what(s)}`);
  s = go(
    raw(s, { type: "pass_window" }),
    idle,
    ["decline", "skip", "none", "done"],
    choices,
  );
  r.fact("chooser(trash)", chooser ?? "nobody: no choice was opened");
  r.snap("trash", s);
}

export const drivers: Record<string, Driver> = {
  "installing-second-unique-on-off-campus-apartment-trashes-first-test#a": (
    r,
  ) => {
    const { b, oca, first, second } = apartment(r);
    let s = install(b.s, first);
    r.snap("rig", s);
    s = install(s, second, oca);
    r.snap("hosted", s);
  },

  "installing-second-unique-on-off-campus-apartment-trashes-first-test#b": (
    r,
  ) => {
    const { b, oca, first, second } = apartment(r);
    // The copy installed in the rig is the named one here.
    let s = install(b.s, second, oca);
    r.snap("hosted", s);
    s = install(s, first);
    r.snap("rig", s);
  },

  "installing-second-unique-on-off-campus-apartment-trashes-first-test#c": (
    r,
  ) => {
    const { b, oca, first, second } = apartment(r);
    let s = install(b.s, first, oca);
    const load = ability(s, first);
    if (!load) throw new Error(`Kati Jones cannot be used: ${what(s)}`);
    s = go(raw(s, load), idle, [], spy);
    r.snap("load", s);
    s = install(s, second, oca);
    // The observation names one copy. It stands for both only while they
    // hold the same number of credits.
    const credits = (id: string) => s.cards[id]?.hostedCredits ?? 0;
    if (credits(first) !== credits(second)) {
      throw new Error(
        `the copies of Kati Jones hold ${credits(first)} and ${credits(second)} credits`,
      );
    }
    r.snap("second", s);
  },

  "installing-second-hivemind-trashes-hosted-hivemind-test": (r) => {
    const b = new Board(r, "runner", 10);
    const host = b.rig("scheherazade");
    const [first] = b.grip("hivemind");
    const second = putCard(b.s, "hivemind", "runner:grip").id;
    // Where the engine offers no install on Scheherazade the first copy
    // stays in the grip, and the snapshot shows that.
    const hosted = installs(b.s, first!).some((a) => onto(a, host));
    let s = hosted ? install(b.s, first!, host) : b.s;
    r.snap("hosted", s);
    s = install(s, second);
    r.snap("rig", s);
  },

  "deactivate-program": (r) => {
    const b = new Board(r, "runner", 5);
    const blade = b.rig("gordian-blade");
    const [corroder] = b.grip("corroder");
    // An install that names Gordian Blade as trashed, if the engine has one;
    // otherwise the install, and any choice it opens is answered with it.
    const all = installs(b.s, corroder!);
    const withTrash = all.find((a) => JSON.stringify(a).includes(blade));
    if (!withTrash && !all[0])
      throw new Error(`Corroder cannot be installed: ${what(b.s)}`);
    r.snap(
      "replace",
      go(raw(b.s, withTrash ?? all[0]!), idle, [blade, "done", "confirm"], spy),
    );
  },

  "agenda-forfeit-runner": (r) => {
    const b = new Board(r, "runner", 5);
    const [upgrades] = b.hq("mandatory-upgrades");
    const [dealer] = b.grip("data-dealer");
    let s = install(b.s, dealer!);
    s = go(run(s, "hq"), idle, [], spy);
    r.snap("steal", s);
    const sell = ability(s, dealer!);
    if (!sell) throw new Error(`Data Dealer cannot be used: ${what(s)}`);
    s = go(raw(s, sell), idle, [upgrades!], spy);
    r.snap("forfeit", s);
  },

  "agenda-forfeit-corp": (r) => {
    // Mandatory Upgrades is scored by the engine a turn earlier, so that
    // whatever the engine does when it is scored has been done.
    const b = new Board(r, "corp", 5);
    const [upgrades] = b.remote("mandatory-upgrades");
    const [town] = b.remote("corporate-town");
    b.card(upgrades).advancementCounters = 6;
    const w0 = corpWindow(b.s);
    const score = offered(w0, "score_agenda", upgrades)[0];
    if (!score)
      throw new Error(`Mandatory Upgrades cannot be scored: ${what(w0)}`);
    let s = go(raw(w0, score), idle, [], spy);
    s = runnerTurnBegins(corpGainsCredits(s), [], spy);
    s = corpTurnBegins(spendClicks(s), [], spy, true);
    s.corp.credits = 5;
    r.snap("first", s);
    const w = corpWindow(s);
    const rez = offered(w, "rez_asset", town)[0];
    if (!rez) throw new Error(`Corporate Town cannot be rezzed: ${what(w)}`);
    s = go(
      raw(w, { ...rez, costCardIds: [upgrades] } as Action),
      idle,
      [upgrades],
      spy,
    );
    r.snap("rez", s);
    s = runnerTurnBegins(corpGainsCredits(s), [], spy);
    // Corporate Town asks at the start of the turn; the Runner has no resource.
    s = corpTurnBegins(spendClicks(s), ["decline"], spy, true);
    r.snap("next", s);
  },

  "refresh-recurring-credits-hosted": (r) => {
    const b = new Board(r, "runner", 5);
    const wall = b.ice("ice-wall", "hq", false);
    b.hq("hedge-fund");
    const [oca, employee] = b.grip(
      "off-campus-apartment",
      "compromised-employee",
    );
    let s = install(b.s, oca!);
    s = install(s, employee!, oca);
    r.snap("install", s);
    s = rezOnApproach(run(s, "hq"), wall);
    s = go(s, encounterOrOver, [], spy);
    s = go(letSubsFire(s), idle, [], spy);
    r.snap("rez", s);
    s = runnerTurnBegins(
      corpTurnBegins(spendClicks(s), [], spy, true),
      [],
      spy,
    );
    r.snap("next", s);
  },

  "invalid-score-attempt": (r) => {
    const b = new Board(r, "corp", 5);
    const [imager] = b.remote("ancestral-imager");
    const score: Action = { type: "score_agenda", cardId: imager };
    const canScore = (s: GameState) =>
      accepts(s, score) || accepts(corpWindow(cloneState(s)), score);
    // The check can say yes: with the 3 counters the agenda asks for, it does.
    const ready = cloneState(b.s);
    ready.cards[imager]!.advancementCounters = 3;
    if (!canScore(ready)) {
      throw new Error("Ancestral Imager cannot be scored with 3 counters");
    }
    r.fact("legal(none)", canScore(b.s), "none");
    r.snap("none", b.s);
    const s = go(raw(b.s, { type: "advance", cardId: imager }), idle, [], spy);
    r.fact("legal(one)", canScore(s), "one");
    r.snap("one", s);
  },

  "trash-corp-hosted": (r) => {
    // The Corp builds the stack of hosts through the engine's own installs.
    const b = new Board(r, "corp", 30);
    const [studio, server] = b.remote("full-immersion-recstudio", true);
    const [plaza, haas] = b.hq("worlds-plaza", "director-haas");
    b.s.corp.clicks = 3;
    const corpInstall = (s: GameState, cardId: string, hostId: string) => {
      const all = offered(s, "basic_install", cardId);
      debug("corp installs:", JSON.stringify(all));
      return all.find((a) => onto(a, hostId));
    };
    const rez = (s: GameState, cardId: string) => {
      const w = corpWindow(s);
      const action = offered(w, "rez_asset", cardId)[0];
      if (!action) throw new Error(`cannot rez ${cardId}: ${what(w)}`);
      return go(raw(w, action), idle, [], spy);
    };
    const onStudio = corpInstall(b.s, plaza!, studio);
    if (!onStudio) {
      for (const observe of [
        "accessed",
        "zone(Director Haas)",
        "runner.score",
        "runner.credits",
        "corp.clicks",
      ]) {
        r.cannotObserve(
          observe,
          NO_CORP_HOST("Worlds Plaza", "Full Immersion RecStudio"),
        );
      }
      return;
    }
    let s = rez(go(raw(b.s, onStudio), idle, [], spy), plaza!);
    const onPlaza = corpInstall(s, haas!, plaza!);
    if (!onPlaza) {
      for (const observe of [
        "accessed",
        "zone(Director Haas)",
        "runner.score",
        "runner.credits",
        "corp.clicks",
      ]) {
        r.cannotObserve(observe, NO_CORP_HOST("Director Haas", "Worlds Plaza"));
      }
      return;
    }
    s = rez(go(raw(s, onPlaza), idle, [], spy), haas!);
    s = runnerTurnBegins(corpGainsCredits(s), [], spy);
    s.runner.credits = 10;
    const order = [haas!, plaza!, studio];
    const done = accessing(run(s, server), {
      choose: (_x, ids) => order.find((id) => ids.includes(id)),
      onAccess: (x, cardId) => {
        debug("access:", cardId, what(x));
        const trash = offered(x, "trash_accessed", cardId)[0];
        return cardId === haas && trash ? raw(x, trash) : undefined;
      },
    });
    s = go(done.s, idle, [], spy);
    r.fact("accessed", done.accessed, "run");
    r.snap("run", s);
    s = corpTurnBegins(spendClicks(s), [], spy, true);
    r.snap("next", s);
  },

  "reinstall-seen-asset": (r) => {
    const b = new Board(r, "runner", 5);
    const [pad, server] = b.remote("pad-campaign");
    const [interns] = b.hq("interns");
    let s = toAccessOf(run(b.s, server), pad);
    const trash = offered(s, "trash_accessed", pad)[0];
    if (!trash) throw new Error(`PAD Campaign cannot be trashed: ${what(s)}`);
    s = go(raw(s, trash), idle, [], spy);
    r.snap("trash", s);
    s = corpTurnBegins(spendClicks(s), [], spy, true);
    s = go(
      raw(s, { type: "play_operation", cardId: interns! }),
      idle,
      [pad, "install-dest:__new_remote__"],
      spy,
    );
    r.snap("interns", s);
  },

  "run-bad-publicity-credits": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "valencia-estevez-the-angel-of-cayambe");
    (b.s.corp as { badPublicity?: number }).badPublicity = 1;
    // Three copies: none is named in an observation.
    const [inRemote, server] = b.remote("cyberdex-virus-suite");
    const inHq = b.root("cyberdex-virus-suite", "hq");
    const inRd = b.root("cyberdex-virus-suite", "rd");
    b.hq("hedge-fund");
    let s = b.s;
    for (const [label, target, suite] of [
      ["remote", server, inRemote],
      ["hq", "hq", inHq],
      ["rd", "rd", inRd],
    ] as const) {
      // The Corp declines Cyberdex Virus Suite's purge each time it is asked.
      s = toAccessOf(run(s, target), suite, ["decline"]);
      s = go(
        s,
        (x) => offered(x, "trash_accessed", suite).length > 0 || idle(x),
        ["decline"],
        spy,
      );
      const trash = offered(s, "trash_accessed", suite)[0];
      if (!trash) throw new Error(`the suite cannot be trashed: ${what(s)}`);
      debug("bad publicity credits before the trash:", s.badPublicityFund);
      s = r.snap(label, go(raw(s, trash), idle, ["decline"], spy));
    }
  },

  "purge-nested": (r) => {
    const b = new Board(r, "runner", 15);
    const [leprechaun, djinn, imp] = b.grip("leprechaun", "djinn", "imp");
    const [trial] = b.hq("cyberdex-trial");
    const on = (s: GameState, cardId: string, hostId: string) =>
      installs(s, cardId).some((a) => onto(a, hostId))
        ? install(s, cardId, hostId)
        : install(s, cardId);
    let s = install(b.s, leprechaun!);
    s = on(s, djinn!, leprechaun!);
    s = on(s, imp!, djinn!);
    r.snap("install", s);
    const nested =
      (s.cards[djinn!] as { hostId?: string }).hostId === leprechaun &&
      (s.cards[imp!] as { hostId?: string }).hostId === djinn;
    if (!nested) {
      // The engine did not host one on the other. The purge is still played
      // on the position the case describes, built with the setup helper
      // under the same card ids.
      const again = new Board(new Report(), "runner", 15);
      const host = again.rig("leprechaun");
      hostCard(again.s, "djinn", host, { installed: true, id: djinn });
      const virus = hostCard(again.s, "imp", djinn!, {
        installed: true,
        id: imp,
      });
      virus.virusCounters = 2;
      const [again_trial] = again.hq("cyberdex-trial");
      s = corpTurnBegins(spendClicks(again.s), [], spy, true);
      s = go(
        raw(s, { type: "play_operation", cardId: again_trial! }),
        idle,
        [],
        spy,
      );
      r.snap("purge", s);
      return;
    }
    s = corpTurnBegins(spendClicks(s), [], spy, true);
    s = go(raw(s, { type: "play_operation", cardId: trial! }), idle, [], spy);
    r.snap("purge", s);
  },

  "purge-corp": (r) => {
    const b = new Board(r, "corp", 5);
    const wall = b.ice("ice-wall", "hq");
    const [trial] = b.hq("cyberdex-trial");
    b.card(wall).virusCounters = 2;
    r.snap(
      "purge",
      go(raw(b.s, { type: "play_operation", cardId: trial! }), idle, [], spy),
    );
  },

  "end-the-run-test": (r) => {
    const b = new Board(r, "runner", 5);
    const wall = b.ice("ice-wall", "hq", false);
    b.hq("hedge-fund");
    let s = rezOnApproach(run(b.s, "hq"), wall);
    s = go(s, encounterOrOver, [], spy);
    if (!atEncounter(s)) debug("no encounter:", what(s));
    r.snap("run", go(letSubsFire(s), idle, [], spy));
  },

  "simultaneous-trash-effects": (r) => {
    const b = new Board(r, "runner", 5);
    const [hostile] = b.remote("hostile-infrastructure", true);
    const [marilyn] = b.remote("marilyn-campaign", true);
    const [calvin] = b.remote("calvin-b4l3y", true);
    b.hq("hedge-fund");
    clearRd(b.s);
    for (let i = 0; i < 12; i++) putCard(b.s, "hedge-fund", "corp:rd");
    const [apocalypse] = b.grip("apocalypse");
    for (let i = 0; i < 4; i++) putCard(b.s, "sure-gamble", "runner:grip");
    let s = b.s;
    for (const server of ["archives", "rd", "hq"]) {
      s = go(run(s, server), idle, [], spy);
    }
    r.snap("runs", s);
    const play = offered(s, "play_event", apocalypse!)[0];
    r.fact("legal(apocalypse)", Boolean(play), "apocalypse");
    if (!play) {
      r.fact(
        "chooser(apocalypse)",
        "nobody: Apocalypse cannot be played",
        "apocalypse",
      );
      r.snap("apocalypse", s);
      return;
    }
    const played = (from: GameState, seed: number) => {
      const x = cloneState(from);
      seedRng(x, seed);
      let chooser: string | undefined;
      const watch: Hook = (y) => {
        spy(y);
        const ids = (y.pendingChoice?.options ?? []).map((o) => o.id);
        if (ids.some((id) => id.startsWith("trigger"))) {
          chooser ??= y.pendingChoice!.chooser;
        }
        const interrupt = legal(y, "trigger_pending_trash_interrupt", marilyn);
        return interrupt ? raw(y, interrupt) : undefined;
      };
      const end = go(
        raw(x, play),
        idle,
        ["Calvin", "draw", "Hostile", "Hostile", "Hostile"],
        watch,
      );
      return { end, chooser };
    };
    // The case takes for granted that Marilyn Campaign, shuffled into R&D,
    // is not one of the two cards Calvin B4L3Y then draws. The shuffle is
    // seeded with the first seed that leaves it in R&D, if one does.
    let kept = played(s, 1);
    for (let seed = 2; seed <= 8; seed++) {
      if (kept.end.cards[marilyn]?.zone === "corp:rd") break;
      const next = played(s, seed);
      if (next.end.cards[marilyn]?.zone === "corp:rd") kept = next;
    }
    debug(
      "zones:",
      [hostile, marilyn, calvin].map((id) => kept.end.cards[id]?.zone),
    );
    r.fact(
      "chooser(apocalypse)",
      kept.chooser ?? "nobody: no order was asked for",
      "apocalypse",
    );
    r.snap("apocalypse", kept.end);
  },

  "events-after-derez": (r) => {
    const b = new Board(r, "runner", 10);
    b.ice("kakugo", "hq");
    b.hq("hedge-fund");
    const saker = b.rig("saker");
    let s = go(run(b.s, "hq"), encounterOrOver, [], spy);
    s = breakSubs(s, saker, 1);
    // Where the engine does not offer the derez the snapshot shows Kakugo rezzed.
    const derez = ability(s, saker, "derez");
    debug("derez:", JSON.stringify(derez));
    if (derez) s = raw(s, derez);
    r.snap("run", go(s, idle, [], spy));
  },

  "trash-existing-programs-test": (r) =>
    anselTrashes(
      r,
      ["akamatsu-mem-chip", "endless-hunger", "corroder"],
      "akamatsu-mem-chip",
      ["corroder"],
    ),

  "trash-existing-programs-not-enough-test": (r) =>
    anselTrashes(
      r,
      ["box-e", "endless-hunger", "corroder", "dagger"],
      "box-e",
      ["corroder", "dagger"],
    ),

  "trash-previous-consoles-test": (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("mirror");
    const assimilator = b.rig("assimilator");
    const grounds = b.rig("hunting-grounds");
    // Three copies of Box-E on top of the stack; none is named in an observation.
    const boxes = [0, 1, 2].map(
      (i) => putCard(b.s, "box-e", "runner:stack", { index: i }).id,
    );
    let s = runnerWindow(b.s);
    const facedown = ability(s, grounds, "install");
    if (!facedown)
      throw new Error(`Hunting Grounds cannot be trashed: ${what(s)}`);
    s = go(raw(s, facedown), idle, [], spy);
    debug(
      "boxes:",
      boxes.map((id) => `${s.cards[id]?.zone} ${s.cards[id]?.faceup}`),
    );
    r.snap("facedown", s);
    const flip =
      ability(s, assimilator) ?? ability(runnerWindow(s), assimilator);
    if (!flip) throw new Error(`Assimilator cannot be used: ${what(s)}`);
    s = go(raw(s, flip), idle, [boxes[0]!], spy);
    r.snap("faceup", s);
  },

  "expend-costs-reveal-the-discarded-card": (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", "hyoubu-institute-absolute-clarity");
    const wall = b.ice("ice-wall", "hq", false);
    const [slash] = b.hq("slash-and-burn-agriculture");
    const expend = ability(b.s, slash!, "expend");
    if (!expend)
      throw new Error(
        `Slash and Burn Agriculture cannot be expended: ${what(b.s)}`,
      );
    r.snap("expend", go(raw(b.s, expend), idle, [wall], spy));
  },
};
