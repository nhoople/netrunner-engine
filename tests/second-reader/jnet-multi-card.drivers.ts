/**
 * Second reader, the jinteki multi-card scenarios: one driver per case in
 * `jnet-multi-card.json`. A driver builds the position, plays the listed
 * steps and reports. It does not say what should happen.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { cloneState, legalActions } from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import { moveCard } from "../../src/state/zones.js";
import { clearRd } from "../rulings/rulings-helpers.js";
import { hostCard, putCard } from "../helpers/setup.js";
import { Board, offered, Report } from "./harness.js";
import {
  ability,
  accessedSince,
  atEncounter,
  corpTurnBegins,
  debug,
  encounterOrOver,
  go,
  idle,
  legalAction as legal,
  letSubsFire,
  playRun,
  psi,
  raw,
  rezOnApproach,
  run,
  runnerTurnBegins,
  sabotage,
  settled,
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

/** The Runner installs a card from the grip in the rig. */
function install(s: GameState, cardId: string, answers: string[] = []) {
  const action = legal(s, "basic_install", cardId, '"installed"');
  if (!action) throw new Error(`no install of ${cardId}: ${what(s)}`);
  return go(raw(s, action), idle, answers, spy);
}

/** The stack holds exactly these cards, first on top; filler leaves the game. */
function stackOf(b: Board, defIds: string[]): string[] {
  for (const id of [...b.s.runner.deck]) moveCard(b.s, id, "removed-from-game");
  return defIds.map((d) => putCard(b.s, d, "runner:stack").id);
}

/** Vovô Ozetti rezzed in the root of HQ, an unrezzed Tithe protecting it. */
function vovo(r: Report, corpCredits: number, build: (b: Board) => void) {
  const b = new Board(r, "runner", 5);
  const tithe = b.ice("tithe", "hq", false);
  b.root("vovo-ozetti", "hq", true);
  b.hq("hedge-fund");
  build(b);
  b.s.corp.credits = corpCredits;
  return { b, tithe };
}

/**
 * Masterwork (v37), The Class Act and one Boomerang (on Surveyor) installed
 * on an earlier turn; the Runner's turn begins and the second Boomerang is
 * installed with Masterwork during a run on R&D. `order` names the pending
 * abilities in the order the Runner resolves them.
 */
function masterwork(r: Report, order: string[]): void {
  const b = new Board(r, "runner", 10);
  b.identity("runner", "zahya-sadeghi-versatile-smuggler");
  const tree = b.ice("tree-line", "rd");
  b.ice("winchester", "hq");
  const surveyor = b.ice("surveyor", "hq", false);
  b.rig("masterwork-v37");
  b.rig("the-class-act");
  stackOf(b, Array<string>(10).fill("easy-mark"));
  // The first Boomerang is installed by the engine, so its ice is chosen.
  const old = putCard(b.s, "boomerang", "runner:grip").id;
  let s = install(b.s, old, [surveyor]);
  s = runnerTurnBegins(corpTurnBegins(spendClicks(s), [], spy, true), [], spy);
  // The second Boomerang is the named one. The numbers of the position hold.
  b.s = s;
  const [boomerang] = b.grip("boomerang");
  s.runner.credits = 10;
  const atIce = (x: GameState) =>
    !x.pendingChoice && (atEncounter(x) || idle(x));
  const usable = (x: GameState) =>
    legalActions(x).find(
      (a) =>
        (a.type === "break_subroutine" || a.type === "use_paid_ability") &&
        JSON.stringify(a).includes(boomerang!),
    );
  // The check can say yes: installed with a click instead, with Tree Line
  // chosen, the same Boomerang can be used on Tree Line.
  const clicked = install(cloneState(s), boomerang!, [
    tree,
    "class-act-bottom",
  ]);
  if (!usable(go(run(clicked, "rd"), atIce, ["decline"], spy))) {
    throw new Error("a Boomerang installed on Tree Line cannot be used on it");
  }
  // Masterwork's install is a choice the engine opens as the run begins.
  s = go(
    run(s, "rd"),
    atIce,
    [boomerang!, ...order, `chosen-ice:${tree}`, "class-act-bottom"],
    spy,
  );
  r.fact("runner.stack", s.runner.deck.length, "install");
  r.snap("install", s);
  const use = usable(s);
  r.fact("legal(use)", Boolean(use), "use");
  if (use) s = go(raw(s, use), (x) => !x.pendingChoice, ["done"], spy);
  r.snap("use", s);
}

/** Legwork into an HQ of Hostile Takeover and Ice Wall, accessed in `order`. */
function poetri(r: Report, order: string[]): void {
  const b = new Board(r, "runner", 5);
  b.identity("corp", "poetri-luxury-brands-all-the-rage");
  const [takeover, wall] = b.hq("hostile-takeover", "ice-wall");
  const [legwork] = b.grip("legwork");
  const ids = order.map((t) => (t === "Ice Wall" ? wall! : takeover!));
  const from = b.s.log.length;
  let s = playRun(b.s, legwork!, "hq");
  s = go(
    s,
    (x) => legalActions(x).some((a) => a.type === "access_card") || idle(x),
    [],
    spy,
  );
  const hook: Hook = (x) => {
    spy(x);
    const next = ids.find((id) => offered(x, "access_card", id).length);
    return next ? raw(x, { type: "access_card", cardId: next }) : undefined;
  };
  s = go(s, idle, [`hq-install:${wall}`, "install-dest:__new_remote__"], hook);
  r.fact("accessed", accessedSince(s, from));
  r.snap("run", s);
}

export const drivers: Record<string, Driver> = {
  "mantle-cupellation-interaction-zero-credits": (r) => {
    const b = new Board(r, "runner", 2);
    const [mantle, cup] = b.grip("mantle", "cupellation");
    const [fund] = b.hq("hedge-fund");
    let s = install(install(b.s, mantle!), cup!);
    r.snap("install", s);
    // The ability is offered with a credit in the pool: the check can say yes.
    const host = (x: GameState) => legal(x, "access_host_non_agenda_faceup");
    const funded = cloneState(s);
    funded.runner.credits = 1;
    if (!host(toAccessOf(run(funded, "hq"), fund!))) {
      throw new Error("Cupellation's ability is not offered with 1 credit");
    }
    s = toAccessOf(run(s, "hq"), fund!);
    const use = host(s);
    r.fact("legal(host)", Boolean(use), "host");
    if (use) s = go(raw(s, use), (x) => !x.pendingChoice, [mantle!], spy);
    r.snap("host", go(s, idle, [], spy));
  },

  "tread-lightly-vovo-combine-well": (r) => {
    const { b, tithe } = vovo(r, 5, () => undefined);
    const [tread] = b.grip("tread-lightly");
    r.snap("rez", rezOnApproach(playRun(b.s, tread!, "hq"), tithe));
  },

  "hernando-cortez-vovo-combine-not-well": (r) => {
    const { b, tithe } = vovo(r, 20, (x) => x.rig("hernando-cortez"));
    r.snap("rez", rezOnApproach(run(b.s, "hq"), tithe));
  },

  "masterwork-overinstall-boomerang-complex-case#a": (r) =>
    masterwork(r, ["Boomerang", "Masterwork"]),
  "masterwork-overinstall-boomerang-complex-case#b": (r) =>
    masterwork(r, ["Masterwork", "Boomerang"]),

  "degree-mill-cvs#a": (r) => {
    const b = new Board(r, "runner", 5);
    const aumakua = b.rig("aumakua");
    b.card(aumakua).virusCounters = 2;
    const suite = b.archives("cyberdex-virus-suite", false);
    let s = toAccessOf(run(b.s, "archives"), suite, ["accept"]);
    s = go(s, idle, ["accept"], spy);
    r.snap("run", s);
  },

  "maxx-annicam-buffer-drive-one-card-in-stack": (r) => {
    const b = new Board(r, "runner", 10);
    b.identity("runner", "maxx-maximum-punk-rock");
    const [labor, buffer, aniccam] = b.grip(
      "labor-rights",
      "buffer-drive",
      "aniccam",
    );
    stackOf(b, []);
    const [meeting, gamble] = b.heap("hacktivist-meeting", "sure-gamble");
    let s = install(install(b.s, buffer!), aniccam!);
    s = go(
      raw(s, { type: "play_event", cardId: labor! }),
      idle,
      [meeting!, gamble!, "done"],
      spy,
    );
    r.fact("runner.stack", s.runner.deck.length, "first");
    r.snap("first", s);
    if (s.runner.deck.length !== 1 || s.runner.discardPile.length !== 0) {
      // The engine did not leave one card in the stack and an empty heap.
      // The second step is still played on the position the case describes
      // after the first, built with the setup helpers: Sure Gamble is the
      // card in the stack and Hacktivist Meeting the one drawn.
      const again = new Board(new Report(), "runner", 10);
      again.identity("runner", "maxx-maximum-punk-rock");
      again.rig("buffer-drive");
      again.rig("aniccam");
      stackOf(again, ["sure-gamble"]);
      again.grip("hacktivist-meeting");
      s = again.s;
    }
    s = corpTurnBegins(s, [], spy, true);
    s = runnerTurnBegins(s, ["Buffer Drive", "batch-bottom", "Aniccam"], spy);
    r.fact("runner.stack", s.runner.deck.length, "second");
    r.snap("second", s);
  },

  "degree-mill-cvs#b": (r) => {
    const b = new Board(r, "runner", 5);
    const aumakua = b.rig("aumakua");
    b.card(aumakua).virusCounters = 2;
    const chip = b.rig("clone-chip");
    const other = putCard(b.s, "clone-chip", "runner:installed").id;
    const mill = b.archives("degree-mill", false);
    const suite = b.archives("cyberdex-virus-suite", false);
    let s = toAccessOf(run(b.s, "archives"), mill, ["accept"]);
    debug("at mill:", what(s));
    const steal = legal(s, "steal_agenda");
    if (steal)
      s = go(
        raw(s, steal),
        (x) => !x.pendingChoice,
        [chip, other, "done"],
        spy,
      );
    s = toAccessOf(s, suite, ["accept"]);
    s = go(s, idle, ["accept"], spy);
    if (s.cards[chip]?.zone !== s.cards[other]?.zone) {
      throw new Error("the two copies of Clone Chip are in different zones");
    }
    r.snap("run", s);
  },

  "minigame-prevent-netdmg-resourcetrash": (r) => {
    const b = new Board(r, "runner", 3);
    const oca = b.rig("off-campus-apartment");
    b.rig("wireless-net-pavilion");
    const shield = b.rig("net-shield");
    const guy = hostCard(b.s, "fall-guy", oca, { installed: true });
    r.ids.set(guy.title, guy.id);
    for (let i = 0; i < 2; i++) putCard(b.s, "sure-gamble", "runner:grip");
    const [emp, sea] = b.hq("neural-emp", "sea-source");
    b.s.corp.credits = 14;
    let s = go(run(b.s, "archives"), idle, [], spy);
    s = corpTurnBegins(spendClicks(s), [], spy, true);
    r.snap("runner", s);
    const useShield: Hook = (x) => {
      spy(x);
      const a = ability(x, shield) ?? legal(x, "prevent_damage");
      return x.pendingDamage && a ? raw(x, a) : undefined;
    };
    s = go(
      raw(s, { type: "play_operation", cardId: emp! }),
      settled,
      [],
      useShield,
    );
    r.snap("emp", s);
    let boosted = false;
    const boost: Hook = (x) => {
      const a = legal(x, "boost_trace", '"credits":3');
      if (boosted || !a || !x.trace) return undefined;
      boosted = true;
      return raw(x, a);
    };
    // The Corp spends 3 on the trace if the engine gives it the chance.
    s = go(
      raw(s, { type: "play_operation", cardId: sea! }),
      settled,
      [],
      boost,
    );
    r.snap("sea", s);
    const trash = legal(s, "basic_trash_resource", oca);
    if (!trash)
      throw new Error(`Off-Campus Apartment cannot be trashed: ${what(s)}`);
    s = raw(s, trash);
    const save = ability(s, guy.id);
    if (save) s = raw(s, save);
    r.snap("trash", go(s, idle, [], spy));
  },

  "hb-glacier": (r) => {
    const b = new Board(r, "runner", 3);
    b.identity("corp", "haas-bioroid-engineering-the-future");
    const [, server] = b.remote("adonis-campaign", true);
    b.root("breaker-bay-grid", server, true);
    const caprice = b.root("caprice-nisei", server);
    const turing = b.ice("turing", server, false);
    const ash = b.root("ash-2x3zb9cy", "hq", true);
    b.hq("global-food-initiative");
    b.rig("desperado");
    b.rig("lamprey");
    b.rig("data-folding");
    const [laundry, shutdown] = b.grip("dirty-laundry", "emergency-shutdown");
    b.s.corp.credits = 12;
    b.s.runner.clicks = 6;
    r.cannotObserve(
      "run.outcome",
      "the harness reads a run's outcome from the turn's flags, and this turn has already had a successful run on HQ",
    );
    const from = b.s.log.length;
    // Desperado first, then Lamprey, each time a run on HQ is successful.
    const onSuccess = ["Desperado", "Lamprey"];
    let s = toAccessOf(run(b.s, "hq"), ash, onSuccess);
    const trash = offered(s, "trash_accessed", ash)[0];
    if (trash) s = raw(s, trash);
    s = go(s, idle, [], spy);
    r.fact("accessed", accessedSince(s, from), "ash");
    r.snap("ash", s);
    s = go(raw(s, { type: "basic_gain_credit" }), idle);
    s = go(playRun(s, laundry!, "hq"), idle, onSuccess, spy);
    r.snap("laundry", s);
    s = go(rezOnApproach(run(s, server), turing), encounterOrOver, [], spy);
    r.snapFor("turing", "strength(Turing)", s);
    s = letSubsFire(s, [], idle);
    debug("unsuccessful run this turn:", s.turn.unsuccessfulRunThisTurn);
    r.snap("turing", s);
    const play = legal(s, "play_event", shutdown!);
    r.fact("legal(shutdown)", Boolean(play), "shutdown");
    if (play) s = go(raw(s, play), idle, [turing], spy);
    r.snap("shutdown", s);
    let rezzed = false;
    const rezCaprice: Hook = (x) => {
      const w = offered(x, "rez_asset", caprice)[0];
      if (rezzed || !w) return undefined;
      rezzed = true;
      return raw(x, w);
    };
    s = go(run(s, server), (x) => Boolean(x.psi) || idle(x), [], rezCaprice);
    // One Psi Game is played, as the case says. If the engine then opens
    // another instead of ending the run, the snapshot shows the run going on.
    const game = s.psi?.id;
    s = psi(s, 1, 2);
    if (s.psi) {
      debug("psi open after the bids:", game, s.psi.id, what(s));
      r.snap("caprice", s);
      return;
    }
    s = go(s, (x) => !x.run && !x.pendingChoice, [], spy);
    r.snap("caprice", s);
  },

  "poetri-hidden-info-game#a": (r) =>
    poetri(r, ["Hostile Takeover", "Ice Wall"]),
  "poetri-hidden-info-game#b": (r) =>
    poetri(r, ["Ice Wall", "Hostile Takeover"]),

  "esa-v-thule-hidden-info-known": (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("runner", "esa-afontov-eco-insurrectionist");
    b.identity("corp", "thule-subsea-safety-below");
    clearRd(b.s);
    const [vanilla, atlas] = b.rd("vanilla", "project-atlas", "ice-wall");
    b.hq("hedge-fund");
    const [jail] = b.grip("jailbreak");
    putCard(b.s, "sure-gamble", "runner:grip");
    const order = [vanilla!, atlas!];
    const hook: Hook = (x) => {
      spy(x);
      const next = order.find((id) => offered(x, "access_card", id).length);
      if (next) return raw(x, { type: "access_card", cardId: next });
      return sabotage([])(x);
    };
    const s = go(
      playRun(b.s, jail!, "rd"),
      settled,
      ["unless-instruction", "draw-sabotage"],
      hook,
    );
    r.snap("run", s);
  },

  companions: (r) => {
    const b = new Board(r, "runner", 5);
    b.rig("fencer-fueno");
    b.rig("trickster-taka");
    b.rig("mystic-maemi");
    b.hq("hostile-takeover");
    const order = ["Fencer Fueno", "Trickster Taka", "Mystic Maemi"];
    let s = go(run(b.s, "hq"), settled, order, spy);
    r.snap("steal", s);
    s = go(run(s, "archives"), settled, order, spy);
    r.snap("archives", s);
  },
};
