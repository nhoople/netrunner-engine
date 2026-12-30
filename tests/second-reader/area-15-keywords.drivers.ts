/**
 * Second reader, CR audit area 15 (keywords and credits): one driver per case
 * of `area-15.json` about tags, bad publicity, link, currents and abilities
 * that meet a condition together. The credits and marks cases are in the two
 * `area-15-*.drivers.ts` files beside this one.
 * A driver puts the case's position on a `Board`, or reaches it by playing a
 * turn where the position needs one (a current, a facedown card, a turn that
 * begins), plays the listed steps and reports what the engine does. It does
 * not say what should happen.
 *
 * The batch's own keys, reported as facts:
 * - `legal(<step>)`: whether the engine both lists the move the step names
 *   and accepts it. Where the move is an answer to a choice, whether an open
 *   choice holds that answer. For `legal(trace)`: whether a trace is open.
 * - `chooser(<step>)`: the player the open choice waits on, or "none".
 * - `accessed`: the titles of the cards accessed since the step before.
 * - `runner.badPublicityFund`: the credits in the run's bad publicity fund.
 * - `runner.link`: the link the Runner's own view shows.
 * - `known(corp,facedown card is a resource)`: whether the Corp's view or the
 *   moves it is offered differ from what they are when the facedown card is
 *   an event.
 * - `known(<seat>,runner grip)`: whether the seat's own view (`corp` or
 *   `spectator`) shows every card in the grip.
 * - `serverCards(remote)`: the titles of the cards the engine lists in the
 *   root of the remote server or protecting it.
 * - `server.exists(remote)`: whether the engine still has that server.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import { getPublicView, legalActions } from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import { engineIdView } from "../helpers/seatView.js";
import type { Driver } from "./driving.js";
import {
  accessedAfter,
  accessMark,
  atAction,
  atApproach,
  atEncounter,
  corpTurnBegins,
  corpWindow,
  debug,
  go,
  raw,
  run,
  runnerTurnBegins,
  runnerWindow,
  toAccessOf,
} from "./driving.js";
import { accepts, Board, offered, Report, take } from "./harness.js";

type Stop = (s: GameState) => boolean;

/**
 * Play the obvious steps on to `stop`, to the first choice that opens, to the
 * next action, or to where the engine lists no move at all. Neither player
 * spends on a trace.
 */
const on = (s: GameState, stop: Stop = atAction): GameState =>
  go(
    s,
    (x) =>
      Boolean(x.pendingChoice) ||
      stop(x) ||
      (atAction(x) && !x.run) ||
      legalActions(x).length === 0,
    [],
    (x) => {
      const end = offered(x, "resolve_trace")[0];
      return end && raw(x, end);
    },
  );

/** The open choice's answer whose id or label holds `part`, refusals aside. */
const option = (s: GameState, part: string) =>
  s.pendingChoice?.options.find(
    (o) =>
      !o.id.includes("decline") &&
      (o.id.includes(part) || (o.label ?? "").includes(part)),
  );

/** Give the answer that holds `part`; with no such answer, stay as it is. */
function choose(s: GameState, part: string): GameState {
  const found = option(s, part);
  debug(
    `choice[${chooser(s)}] ${s.pendingChoice?.prompt ?? ""}: ${(
      s.pendingChoice?.options ?? []
    )
      .map((o) => `${o.id} "${o.label}"`)
      .join(" | ")} -> ${found?.id ?? "(none)"}`,
  );
  return found ? raw(s, { type: "choose_option", optionId: found.id }) : s;
}

const chooser = (s: GameState): string => s.pendingChoice?.chooser ?? "none";

/** The first listed move of a type for a card that the engine also accepts. */
const playable = (
  s: GameState,
  type: Action["type"],
  cardId?: string,
): Action | undefined => offered(s, type, cardId).find((a) => accepts(s, a));

/** Make the move if it can be made; otherwise stay as it is. */
function make(s: GameState, type: Action["type"], cardId?: string): GameState {
  const action = playable(s, type, cardId);
  return action ? raw(s, action) : s;
}

const tagsImminent: Stop = (s) => Boolean(s.pendingTags);
const traceOpen: Stop = (s) => Boolean(s.trace);

/** Snapshot a step together with the link the Runner sees. */
function snapLink(r: Report, label: string, s: GameState): void {
  r.snap(label, s);
  r.fact("runner.link", getPublicView(s, "runner").self.link, label);
}

const fund = (r: Report, label: string, s: GameState): void =>
  r.fact("runner.badPublicityFund", s.badPublicityFund ?? 0, label);

const KATE = "kate-mac-mccaffrey-digital-tinker";
/** An identity with 0 link whose ability needs a successful run on HQ. */
const NO_LINK = "gabriel-santiago-consummate-professional";
const OUTFIT = "the-outfit-family-owned-and-operated";
const ACME = "acme-consulting-the-truth-you-need";

/** Fill HQ and R&D up to these numbers of cards with plain operations. */
function fill(b: Board, hq: number, rd: number): void {
  const need = (n: number) => Array<string>(Math.max(0, n)).fill("hedge-fund");
  b.hq(...need(hq - b.s.corp.hand.length));
  b.rd(...need(rd - b.s.corp.deck.length));
}

/**
 * The Runner's turn with Cerebral Static active: the Corp plays it on its own
 * turn, and the Runner's turn begins. The caller sets the credits after.
 */
function underCerebralStatic(b: Board): GameState {
  const [current] = b.hq("cerebral-static");
  return runnerTurnBegins(take(b.s, "play_operation", current));
}

const removeTagValentina: Driver = (r) => {
  const b = new Board(r, "runner", 3);
  b.rig("valentina-ferreira-carvalho");
  b.s.runner.tags = 1;
  r.snap("remove", on(take(b.s, "basic_remove_tag")));
};

/** Thunder Art Gallery, a grip of Daily Casts and a tag to remove. */
function gallery(r: Report): Board {
  const b = new Board(r, "runner", 4);
  b.rig("thunder-art-gallery");
  b.grip("daily-casts");
  b.s.runner.tags = 1;
  return b;
}

/** Thunder Art Gallery asks whether to install, then which card. */
function galleryInstall(s: GameState): GameState {
  return option(s, "Install a card") ? choose(s, "Install a card") : s;
}

const removeTagThunderArt: Driver = (r) => {
  let s = take(gallery(r).s, "basic_remove_tag");
  r.snap("remove", s);
  s = galleryInstall(s);
  r.fact("legal(install)", Boolean(option(s, "Daily Casts")), "install");
  s = on(choose(s, "Daily Casts"));
  r.snap("install", s);
};

const removeTagOrder: Driver = (r) => {
  const b = gallery(r);
  b.remote("net-analytics", true);
  fill(b, 3, 3);
  let s = take(b.s, "basic_remove_tag");
  r.snap("remove", s);
  r.fact("chooser(remove)", chooser(s), "remove");
  if (!option(s, "Daily Casts")) s = on(choose(s, "Thunder Art Gallery"));
  s = on(choose(galleryInstall(s), "Daily Casts"));
  r.snap("runner-answers", s);
  const draw = chooser(s) === "corp" && Boolean(option(s, "Draw"));
  r.fact("legal(corp-answers)", draw, "corp-answers");
  r.snap("corp-answers", on(choose(s, "Draw")));
};

const trashActionJarogniew: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  const mercs = b.rig("jarogniew-mercs");
  b.loaded(mercs, "powerCounters", 4);
  b.rig("daily-casts");
  b.s.runner.tags = 1;
  const legal = playable(b.s, "basic_trash_resource", mercs);
  r.fact("legal(name-mercs)", Boolean(legal), "name-mercs");
  r.snap("name-mercs", make(b.s, "basic_trash_resource", mercs));
};

const sebastiaoMrStone: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.identity("runner", "sebastiao-souza-pessoa-activist-organizer");
  b.grip("kati-jones", "sure-gamble");
  b.remote("mr-stone", true);
  b.ice("funhouse", "hq");
  let s = on(run(b.s, "hq"));
  s = on(choose(s, "tag"), (x) => !tagsImminent(x) && x.runner.tags > 0);
  r.snap("tag", s);
  r.fact("chooser(tag)", chooser(s), "tag");
  if (!option(s, "Kati Jones")) s = on(choose(s, "Sebasti"));
  r.fact("legal(install)", Boolean(option(s, "Kati Jones")), "install");
  s = choose(s, "Kati Jones");
  r.snap("install", s);
  // Nobody has a decision between the install and the damage.
  r.cannotObserve("runner.grip", "the damage follows in the same step");
  r.snap(
    "damage",
    on(s, (x) => atAction(x) || atEncounter(x)),
  );
};

/**
 * The Corp's turn against a tagged Apex with Wasteland faceup and `defId`
 * installed facedown as an earlier turn of theirs began.
 */
function facedownPosition(r: Report, defId: string) {
  const b = new Board(r, "corp", 5);
  b.identity("runner", "apex-invasive-predator");
  const [facedown] = b.grip(defId);
  b.s = runnerTurnBegins(b.s, ["accept", facedown!]);
  if (b.card(facedown!).faceup) throw new Error("not facedown");
  const wasteland = b.rig("wasteland");
  const s = corpTurnBegins(b.s);
  s.corp.credits = 5;
  s.runner.tags = 1;
  return { s, facedown: facedown!, wasteland };
}

/** All the Corp has to go on: its view and the moves it is offered. */
const corpHolds = (p: { s: GameState; facedown: string }): string =>
  JSON.stringify([engineIdView(p.s, "corp"), legalActions(p.s)]).replaceAll(
    p.facedown,
    "<facedown>",
  );

const facedownResource: Driver = (r) => {
  const position = facedownPosition(r, "daily-casts");
  const { s, facedown, wasteland } = position;
  const legal = (id: string) =>
    Boolean(playable(s, "basic_trash_resource", id));
  r.snap("probe-facedown", s);
  r.fact("legal(probe-facedown)", legal(facedown));
  const event = facedownPosition(new Report(), "sure-gamble");
  r.fact(
    "known(corp,facedown card is a resource)",
    corpHolds(position) !== corpHolds(event),
  );
  r.fact("legal(trash-wasteland)", legal(wasteland));
  r.snap("trash-wasteland", on(make(s, "basic_trash_resource", wasteland)));
};

/** The grip Harishchandra Ent. keeps revealed, as `viewer` sees it. */
const paparazziHarishchandra =
  (viewer: "corp" | "spectator"): Driver =>
  (r) => {
    const b = new Board(r, "runner");
    b.identity("corp", "harishchandra-ent-where-youre-the-star");
    b.rig("paparazzi");
    const grip = b.grip("sure-gamble", "daily-casts");
    r.snap("look", b.s);
    const seen = engineIdView(b.s, viewer).opponent.revealedHand ?? [];
    r.fact(
      `known(${viewer},runner grip)`,
      grip.every((id) => seen.includes(id)),
    );
  };

const acmeZonaSul: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("corp", ACME);
  b.ice("enigma", "hq");
  b.card(b.rig("zona-sul-shipping")).hostedCredits = 2;
  let s = on(run(b.s, "hq"), (x) => atApproach(x) || atEncounter(x));
  if (!atApproach(s)) throw new Error("not at the approach");
  r.snap("approach-ice", s);
  s = on(s, atEncounter);
  r.snap("encounter", s);
};

/** Install one resource from the grip with the basic action. */
const installTagged =
  (defId: string, credits: number, tags: number, rig: string[] = []): Driver =>
  (r) => {
    const b = new Board(r, "runner", credits);
    for (const id of rig) b.rig(id);
    const [card] = b.grip(defId);
    b.s.runner.tags = tags;
    const legal = Boolean(playable(b.s, "basic_install", card));
    r.fact("legal(install)", legal, "install");
    let s = on(make(b.s, "basic_install", card));
    // Two cards' abilities may wait at once: the Runner orders them (CR 9.2.8d).
    if (s.pendingChoice?.options[0])
      s = on(
        raw(s, {
          type: "choose_option",
          optionId: s.pendingChoice.options[0].id,
        }),
      );
    r.snap("install", s);
  };

const exposeIreress: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.s.runner.clicks = 3;
  b.s.corp.badPublicity = 3;
  const [expose] = b.remote("expose", true);
  b.card(expose).advancementCounters = 2;
  b.ice("ireress", "archives");
  let s = on(run(b.s, "archives"), atEncounter);
  r.snap("run", s);
  fund(r, "run", s);
  s = on(s, (x) => offered(x, "use_paid_ability", expose).length > 0);
  if (!atEncounter(s)) throw new Error("Exposé was not offered there");
  s = make(s, "use_paid_ability", expose);
  r.snap("expose", s);
  fund(r, "expose", s);
  s = on(s, (x) => x.run?.phase !== "encounter_ice");
  r.snap("subs", s);
  fund(r, "subs", s);
  s = run(on(s), "archives");
  r.snap("second-run", s);
  fund(r, "second-run", s);
};

const corporateScandal: Driver = (r) => {
  const b = new Board(r, "runner", 20);
  const [current] = b.grip("corporate-scandal");
  const [blackmail, journalism] = b.grip(
    "blackmail",
    "investigative-journalism",
  );
  const s = on(take(b.s, "play_event", current));
  s.runner.credits = 10;
  if (s.runner.clicks !== 3) throw new Error("not 3 clicks");
  r.snap("probe-journalism", s);
  r.snap("probe-blackmail", s);
  const legal = (type: Action["type"], id?: string) =>
    Boolean(playable(s, type, id));
  r.fact("legal(probe-journalism)", legal("basic_install", journalism));
  r.fact("legal(probe-blackmail)", legal("play_event", blackmail));
};

const editorialFlint: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("corp", "editorial-division-ad-nihilum");
  b.rd("public-trail");
  b.rig("raymond-flint");
  const [accident] = b.grip("mining-accident");
  let s = on(run(b.s, "archives"));
  s = on(take(s, "play_event", accident));
  // The Corp may pay 5 credits; it does not.
  if (chooser(s) === "corp" && !s.corp.badPublicity) {
    s = on(choose(s, "unless-instruction"));
  }
  r.snap("accident", s);
  r.cannotObserve(
    "chooser(accident)",
    "Raymond Flint's ability is the only one the Runner has and an empty HQ asks nothing, so the engine goes on to the Corp's question in the same step",
  );
  const mark = accessMark(s);
  if (chooser(s) === "runner") s = on(choose(s, "Raymond Flint"));
  r.snap("flint", s);
  r.fact("accessed", accessedAfter(s, mark), "flint");
  const flint = accessMark(s);
  if (!option(s, "Public Trail")) s = on(choose(s, "earch"));
  s = on(choose(s, "Public Trail"));
  r.snap("editorial", s);
  r.fact("accessed", accessedAfter(s, flint), "editorial");
};

/** Profiteering for 3 bad publicity while Broadcast Square is rezzed. */
const profiteering =
  (spend: number): Driver =>
  (r) => {
    const b = new Board(r, "corp", 5);
    b.identity("corp", OUTFIT);
    b.identity("runner", NO_LINK);
    b.remote("broadcast-square", true);
    const [agenda] = b.remote("profiteering");
    b.card(agenda).advancementCounters = 3;
    let s = on(take(corpWindow(b.s), "score_agenda", agenda), traceOpen);
    s = on(choose(s, "profiteering-3"), traceOpen);
    r.snap("score", s);
    if (s.trace) {
      s = raw(s, { type: "boost_trace", credits: 0 });
      s = raw(s, { type: "spend_link", amount: spend });
    }
    r.snap("trace", s);
    r.snap(
      "resolve",
      on(s, (x) => !x.trace && atAction(x)),
    );
  };

const cacophonyCounters =
  (power: number): Driver =>
  (r) => {
    const b = new Board(r, "runner");
    const card = b.rig("cacophony");
    b.card(card).powerCounters = power;
    fill(b, 5, 20);
    b.s.config.stopAfterFirstCycle = false;
    b.s.runner.clicks = 1;
    const s = on(
      raw(b.s, { type: "basic_gain_credit" }),
      (x) => x.timingKey === "runner.discard" || x.activeSide === "corp",
    );
    r.snap("end-actions", s);
    r.fact("legal(end-actions)", Boolean(option(s, "abotage")), "end-actions");
  };

const realityPlusJesminder: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("corp", "nbn-reality-plus");
  b.identity("runner", "jesminder-sareen-girl-behind-the-curtain");
  const inner = b.ice("bandwidth", "rd");
  const outer = b.ice("bandwidth", "rd");
  const at =
    (id: string): Stop =>
    (x) =>
      x.run?.encounter?.iceId === id;
  let s = on(run(b.s, "rd"), at(outer));
  if (!at(outer)(s)) throw new Error("not the outer Bandwidth");
  s = on(s, (x) => !at(outer)(x));
  r.snap("first-tag", s);
  s = on(s, at(inner));
  s = on(s, (x) => !at(inner)(x));
  r.snap("second-tag", s);
  r.fact("legal(identity)", Boolean(option(s, "ain 2")), "identity");
  r.snap("identity", choose(s, "ain 2"));
};

const realityPlusArruaceiras: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("corp", "nbn-reality-plus");
  const crew = b.rig("arruaceiras-crew");
  b.ice("enigma", "hq");
  let s = on(run(b.s, "hq"), atEncounter);
  s = make(s, "use_paid_ability", crew);
  r.snap("crew", s);
  r.fact("legal(identity)", Boolean(option(s, "ain 2")), "identity");
  r.snap("identity", choose(s, "ain 2"));
};

/** Trash Decoy while a tag is imminent, and report the step `decoy`. */
function useDecoy(r: Report, s: GameState, decoy: string): GameState {
  const legal = tagsImminent(s) && playable(s, "use_paid_ability", decoy);
  r.fact("legal(decoy)", Boolean(legal), "decoy");
  return legal ? raw(s, legal) : s;
}

const decoyBetterCitizen: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.scored("corp", "better-citizen-program");
  const decoy = b.rig("decoy");
  const [corroder] = b.grip("corroder");
  let s = on(take(b.s, "basic_install", corroder), tagsImminent);
  s = on(choose(s, "1 tag"), tagsImminent);
  r.snap("install", s);
  r.snap("decoy", on(useDecoy(r, s, decoy)));
};

const decoyPublicAccess: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.scored("corp", "kimberlite-field");
  const decoy = b.rig("decoy");
  const [plaza, server] = b.remote("public-access-plaza", true);
  let s = toAccessOf(run(b.s, server), plaza);
  s = on(take(s, "trash_accessed", plaza), (x) => tagsImminent(x) || !x.run);
  r.snap("trash", s);
  r.snap("decoy", on(useDecoy(r, s, decoy)));
};

const decoyOverseer: Driver = (r) => {
  const b = new Board(r, "runner", 10);
  b.s.corp.credits = 5;
  const decoy = b.rig("decoy");
  const [pad, server] = b.remote("pad-campaign");
  b.root("overseer-matrix", server, true);
  const mark = accessMark(b.s);
  let s = toAccessOf(run(b.s, server), pad);
  s = on(take(s, "trash_accessed", pad), (x) => tagsImminent(x) || !x.run);
  s = on(choose(s, "Pay 1"), (x) => tagsImminent(x) || !x.run);
  r.snap("trash", s);
  s = useDecoy(r, s, decoy);
  r.snap("decoy", s);
  if (legalActions(s).length > 0) s = on(s);
  r.snap("continue", s);
  r.fact("accessed", accessedAfter(s, mark), "continue");
};

const ngaAfterFirstRun: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  const [nga] = b.grip("nga");
  fill(b, 5, 20);
  let s = on(run(b.s, "archives"));
  r.snap("run-1", s);
  s = on(take(s, "basic_install", nga));
  r.snap("install", s);
  s = on(run(s, "archives"));
  r.snap("run-2", s);
  r.fact("legal(run-2)", Boolean(option(s, "abotage")), "run-2");
};

const cacophonyAfterFirstTrash: Driver = (r) => {
  const b = new Board(r, "runner", 15);
  const [cacophony] = b.grip("cacophony");
  const [pad1, first] = b.remote("pad-campaign");
  const [pad2, second] = b.remote("pad-campaign");
  let s = toAccessOf(run(b.s, first), pad1);
  s = on(take(s, "trash_accessed", pad1));
  r.snap("trash-1", s);
  s = on(take(s, "basic_install", cacophony));
  r.snap("install", s);
  s = toAccessOf(run(s, second), pad2);
  r.snap("trash-2", on(take(s, "trash_accessed", pad2)));
};

const kateCerebralStatic: Driver = (r) => {
  const b = new Board(r, "corp");
  b.identity("runner", KATE);
  const [cyberfeeder] = b.grip("cyberfeeder");
  const s = underCerebralStatic(b);
  s.runner.credits = 5;
  snapLink(r, "static", s);
  snapLink(r, "install", on(take(s, "basic_install", cyberfeeder)));
};

const maliaMaxwellJames: Driver = (r) => {
  const b = new Board(r, "runner", 10);
  b.s.corp.credits = 10;
  b.identity("runner", NO_LINK);
  const james = b.rig("maxwell-james");
  const [malia, server] = b.remote("malia-z0l0k4");
  let s = on(
    runnerWindow(b.s),
    (x) => offered(x, "rez_asset", malia).length > 0 || atAction(x),
  );
  s = on(take(s, "rez_asset", malia));
  if (s.pendingChoice) s = on(choose(s, james));
  snapLink(r, "rez", s);
  s = toAccessOf(run(s, server), malia);
  snapLink(r, "trash", on(take(s, "trash_accessed", malia)));
};

const paparazziMarketResearch: Driver = (r) => {
  const b = new Board(r, "corp");
  b.rig("paparazzi");
  const [agenda] = b.remote("market-research");
  b.card(agenda).advancementCounters = 4;
  r.snap("score", on(take(corpWindow(b.s), "score_agenda", agenda)));
};

const paparazziPredictiveModel: Driver = (r) => {
  const b = new Board(r, "runner");
  b.rig("paparazzi");
  const [, server] = b.remote("quantum-predictive-model");
  r.snap("access", on(run(b.s, server)));
};

const taggedPredictiveModel: Driver = (r) => {
  const b = new Board(r, "runner");
  b.s.runner.tags = 1;
  const [, server] = b.remote("quantum-predictive-model");
  const id = server as ServerId;
  const mark = accessMark(b.s);
  const snapServer = (label: string, s: GameState) => {
    r.snap(label, s);
    const at = s.servers[id];
    r.fact(
      "serverCards(remote)",
      [...(at?.root ?? []), ...(at?.ice ?? [])].map(
        (card) => s.cards[card]!.title,
      ),
      label,
    );
  };
  let s = on(run(b.s, server), (x) => accessedAfter(x, mark).length > 0);
  snapServer("access", s);
  r.fact("accessed", accessedAfter(s, mark), "access");
  s = on(s);
  snapServer("end", s);
  r.fact("server.exists(remote)", Boolean(s.servers[id]), "end");
};

const paparazziThreedee: Driver = (r) => {
  const b = new Board(r, "runner");
  b.rig("paparazzi");
  b.remote("reality-threedee", true);
  b.s.corp.credits = 5;
  r.snap("turn-begins", corpTurnBegins(b.s));
};

const paparazziDroneScreen: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("runner", NO_LINK);
  b.rig("paparazzi");
  b.grip("sure-gamble", "sure-gamble", "sure-gamble");
  const [, server] = b.remote("pad-campaign");
  b.root("drone-screen", server, true);
  let s = on(run(b.s, server), (x) => traceOpen(x) || !x.run);
  r.snap("trace", s);
  r.fact("legal(trace)", traceOpen(s), "trace");
  s = on(s, (x) => (!x.trace && !x.pendingDamage) || !x.run);
  r.snap("damage", s);
};

const paparazziIpEnforcement: Driver = (r) => {
  const b = new Board(r, "corp");
  b.rig("paparazzi");
  b.scored("runner", "hostile-takeover");
  const [enforcement] = b.hq("ip-enforcement");
  b.s.runner.tags = 1;
  let s = on(take(b.s, "play_operation", enforcement));
  s = on(choose(s, "play-cost-x:1"));
  if (s.pendingChoice) s = on(choose(s, "hostile-takeover"));
  if (s.pendingChoice) s = on(choose(s, "new"));
  r.snap("play", s);
};

/**
 * The Outfit's Luana Campos with 2 bad publicity hosted, one on each of two
 * turns, and the Runner's action to take.
 */
function luana(
  r: Report,
  square: boolean,
): { s: GameState; id: string; server: string } {
  const b = new Board(r, "runner", 10);
  b.identity("corp", OUTFIT);
  b.identity("runner", NO_LINK);
  b.s.corp.badPublicity = 2;
  const [id, server] = b.remote("luana-campos", true);
  if (square) b.remote("broadcast-square", true);
  fill(b, 0, 10);
  let s = b.s;
  for (let turn = 0; turn < 2; turn++) {
    s = corpTurnBegins(s, ["trigger", "accept", "yes", "ost 1"]);
    s = runnerTurnBegins(s);
  }
  s.corp.credits = 5;
  s.runner.credits = 10;
  if (s.corp.badPublicity) throw new Error("bad publicity left");
  return { s, id, server };
}

const luanaTrashed: Driver = (r) => {
  const { s, id, server } = luana(r, false);
  const at = toAccessOf(run(s, server), id);
  r.snap("trash", on(take(at, "trash_accessed", id)));
};

const luanaBroadcastSquare: Driver = (r) => {
  const { s: start, id, server } = luana(r, true);
  let s = toAccessOf(run(start, server), id);
  s = on(take(s, "trash_accessed", id), (x) => traceOpen(x) || !x.run);
  r.snap("trash", s);
  r.snap("trace", s);
  r.fact("legal(trace)", traceOpen(s), "trace");
  r.snap(
    "resolve",
    on(s, (x) => !x.trace && atAction(x)),
  );
};

const tallieDecoy: Driver = (r) => {
  const b = new Board(r, "runner", 10);
  b.identity("corp", OUTFIT);
  const tallie = b.rig("tallie-perrault");
  const decoy = b.rig("decoy");
  const [warfare] = b.hq("economic-warfare");
  let s = corpTurnBegins(on(run(b.s, "archives")));
  s.corp.credits = 5;
  s.runner.credits = 10;
  s = on(take(s, "play_operation", warfare));
  r.snap("play", s);
  const legal = chooser(s) === "runner" && s.pendingChoice?.sourceId === tallie;
  r.fact("legal(tallie)", legal, "tallie");
  if (legal) {
    const yes = s.pendingChoice!.options.find(
      (o) => !o.id.includes("decline"),
    )!;
    s = on(
      raw(s, { type: "choose_option", optionId: yes.id }),
      (x) => tagsImminent(x) || atAction(x),
    );
  }
  r.snap("tallie", s);
  r.snap("decoy", on(useDecoy(r, s, decoy)));
};

const acmeResistor: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("corp", ACME);
  b.ice("resistor", "hq");
  let s = on(run(b.s, "hq"), (x) => atApproach(x) || atEncounter(x));
  if (!atApproach(s)) throw new Error("not at the approach");
  r.snap("approach-ice", s);
  s = on(s, atEncounter);
  r.snap("encounter", s);
};

/** The Corp draws with Net Analytics each time it is offered. */
function drawWithNetAnalytics(r: Report, s: GameState): void {
  r.fact("legal(draw)", Boolean(option(s, "Draw")), "draw");
  for (let i = 0; i < 5 && option(s, "Draw"); i++) s = on(choose(s, "Draw"));
  r.snap("draw", s);
}

const netAnalyticsMisdirection: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  const misdirection = b.rig("misdirection");
  b.remote("net-analytics", true);
  fill(b, 3, 10);
  b.s.runner.tags = 2;
  let s = take(b.s, "use_paid_ability", misdirection);
  if (option(s, "misdirection-x:2")) s = on(choose(s, "misdirection-x:2"));
  r.snap("remove", s);
  drawWithNetAnalytics(r, s);
};

const netAnalyticsClone: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  const clone = b.rig("sacrificial-clone");
  b.remote("net-analytics", true);
  fill(b, 3, 10);
  const [marrow] = b.grip("marrow", "sure-gamble", "sure-gamble");
  b.s.runner.tags = 2;
  let s = on(take(b.s, "basic_install", marrow), (x) =>
    Boolean(x.pendingDamage),
  );
  if (!s.pendingDamage) throw new Error("no damage is imminent");
  s = on(take(s, "use_paid_ability", clone));
  r.snap("clone", s);
  drawWithNetAnalytics(r, s);
};

const forgerMemory: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("runner", KATE);
  const forger = b.rig("forger");
  const corroder = b.rig("corroder");
  b.rig("corroder");
  b.rig("corroder");
  b.rig("mimic");
  b.rig("zu-13-key-master");
  b.s.runner.tags = 1;
  let s = runnerWindow(b.s);
  s = raw(
    s,
    offered(s, "use_paid_ability", forger).find((a) =>
      JSON.stringify(a).includes("remove-tag"),
    )!,
  );
  snapLink(r, "pay", s);
  r.fact("chooser(pay)", chooser(s), "pay");
  s = on(choose(s, corroder));
  r.snap("resolve", s);
};

const cerebralStaticHunter: Driver = (r) => {
  const b = new Board(r, "corp");
  b.identity("runner", KATE);
  const [first, second] = b.grip("access-to-globalsec", "access-to-globalsec");
  b.ice("hunter", "hq");
  let s = underCerebralStatic(b);
  s.runner.credits = 10;
  s = on(take(s, "basic_install", first));
  snapLink(r, "first", s);
  s = on(take(s, "basic_install", second));
  snapLink(r, "second", s);
  s = on(run(s, "hq"), atEncounter);
  s = on(s, (x) => x.run?.phase !== "encounter_ice");
  r.snap("hunter", s);
};

/**
 * Access to Globalsec is installed with the turn's first click, which leaves
 * the case's 3. The case does not say whether it was installed before or
 * after Cerebral Static was played, and the engine's answer depends on that:
 * it keeps the link of 2 it counted before the current, and would accept.
 */
const cerebralStaticClearance: Driver = (r) => {
  const b = new Board(r, "corp");
  b.identity("runner", KATE);
  const [access, clearance] = b.grip(
    "access-to-globalsec",
    "globalsec-security-clearance",
  );
  const s = on(take(underCerebralStatic(b), "basic_install", access));
  s.runner.credits = 10;
  if (s.runner.clicks !== 3) throw new Error("not 3 clicks");
  const legal = Boolean(playable(s, "basic_install", clearance));
  r.fact("legal(install)", legal, "install");
  r.snap("install", on(make(s, "basic_install", clearance)));
};

/**
 * The Runner's turn begins with Dr. Lovegood and other abilities pending, and
 * Dr. Lovegood is resolved first and names `target`.
 */
function lovegood(b: Board, target: string): GameState {
  b.s.config.stopAfterFirstCycle = false;
  b.s.corp.clicks = 1;
  let s = on(
    raw(b.s, { type: "basic_gain_credit" }),
    (x) => x.timingKey === "runner.takeAction",
  );
  if (!option(s, `love:${target}`)) s = on(choose(s, "Dr. Lovegood"));
  if (!option(s, `love:${target}`)) throw new Error("Dr. Lovegood not asked");
  return choose(s, `love:${target}`);
}

/** Kate with Access to Globalsec, Underworld Contact and Dr. Lovegood. */
function contactPosition(r: Report) {
  const b = new Board(r, "corp");
  b.identity("runner", KATE);
  const access = b.rig("access-to-globalsec");
  const contact = b.rig("underworld-contact");
  b.rig("dr-lovegood");
  b.s.runner.credits = 1;
  return { b, access, contact };
}

const lovegoodGlobalsec: Driver = (r) => {
  const { b, access } = contactPosition(r);
  const s = lovegood(b, access);
  snapLink(r, "lovegood", s);
  r.snap("contact", on(s));
};

const lovegoodUnderworld: Driver = (r) => {
  const { b, contact } = contactPosition(r);
  const s = lovegood(b, contact);
  snapLink(r, "lovegood", s);
  r.snap("done", on(s));
};

const lovegoodDailyCasts: Driver = (r) => {
  const b = new Board(r, "corp");
  b.rig("dr-lovegood");
  const casts = b.rig("daily-casts");
  b.loaded(casts, "hostedCredits", 2);
  b.s.runner.credits = 20;
  const s = lovegood(b, casts);
  r.snap("lovegood", s);
  r.snap("done", on(s));
};

/** The basic action to remove a tag, for a Runner tagged with no tag. */
const removeNoTag: Driver = (r) => {
  const b = new Board(r, "runner", 4);
  b.rig("paparazzi");
  b.s.runner.credits = 5;
  const legal = playable(b.s, "basic_remove_tag");
  r.fact("legal(remove-tag)", Boolean(legal), "remove-tag");
  r.snap("remove-tag", make(b.s, "basic_remove_tag"));
};

/** Daily Casts was installed first, then Jarogniew Mercs; the Runner has 1 tag. */
function besideMercs(r: Report, operation: string) {
  const b = new Board(r, "corp");
  const casts = b.rig("daily-casts");
  const mercs = b.rig("jarogniew-mercs");
  b.s.runner.tags = 1;
  const [card] = b.hq(operation);
  return { casts, mercs, s: take(b.s, "play_operation", card) };
}

const allSeeingMercs: Driver = (r) => {
  const { s } = besideMercs(r, "the-all-seeing-i");
  r.snap("play", on(choose(s, "Trash all")));
};

const freelancerMercs: Driver = (r) => {
  const { casts, mercs, s: played } = besideMercs(r, "freelancer");
  r.snap("play", played);
  let s = choose(played, casts);
  r.snap("choose-first", s);
  r.fact("legal(choose-second)", Boolean(option(s, mercs)), "choose-second");
  s = choose(s, mercs);
  r.snap("choose-second", s);
  r.snap("resolve", on(s));
};

/** Zealous Judge gives the Runner 1 tag on the Corp's turn. */
function judged(b: Board): GameState {
  const [judge] = b.remote("zealous-judge", true);
  return on(take(b.s, "use_paid_ability", judge), tagsImminent);
}

const noOneHomeThunder: Driver = (r) => {
  const b = new Board(r, "corp");
  const home = b.rig("no-one-home");
  b.rig("thunder-art-gallery");
  b.grip("sure-gamble", "daily-casts");
  b.s.runner.credits = 10;
  let s = judged(b);
  r.snap("tag", s);
  s = choose(take(s, "use_paid_ability", home), "Trace");
  // The engine still resolves this trace[0] by itself, with nobody spending.
  if (s.trace) {
    s = raw(s, { type: "boost_trace", credits: 0 });
    s = raw(s, { type: "spend_link", amount: 1 });
    s = take(s, "resolve_trace");
  }
  r.snap("no-one-home", s);
  s = galleryInstall(s);
  r.fact("legal(thunder)", Boolean(option(s, "Daily Casts")), "thunder");
  r.snap("thunder", on(choose(s, "Daily Casts")));
};

const jesminderThunderDecoy: Driver = (r) => {
  const b = new Board(r, "runner");
  b.identity("runner", "jesminder-sareen-girl-behind-the-curtain");
  b.rig("thunder-art-gallery");
  const [decoy] = b.grip("decoy");
  b.s.runner.credits = 10;
  const [ghost, server] = b.remote("ghost-branch");
  b.card(ghost).advancementCounters = 2;
  let s = on(run(b.s, server));
  s = on(choose(s, "tag"), tagsImminent);
  r.snap("tags", s);
  s = galleryInstall(s);
  r.fact("legal(thunder)", Boolean(option(s, "Decoy")), "thunder");
  s = choose(s, "Decoy");
  r.snap("thunder", s);
  s = useDecoy(r, s, decoy!);
  r.snap("decoy", s);
  r.snap("resolve", on(s));
};

const twoDecoys: Driver = (r) => {
  const b = new Board(r, "corp");
  const first = b.rig("decoy");
  const second = b.rig("decoy");
  let s = judged(b);
  r.snap("tag", s);
  s = take(s, "use_paid_ability", first);
  r.snap("first-decoy", s);
  const legal = playable(s, "use_paid_ability", second);
  r.fact("legal(second-decoy)", Boolean(legal), "second-decoy");
  if (legal) s = raw(s, legal);
  r.snap("second-decoy", s);
  r.snap("resolve", on(s));
};

const qianjuPrevention: Driver = (r) => {
  const b = new Board(r, "corp", 1);
  b.rig("qianju-pt");
  fill(b, 0, 3);
  const [judge] = b.remote("zealous-judge", true);
  const [brother] = b.hq("big-brother");
  let s = runnerTurnBegins(b.s, ["accept"]);
  r.snap("lose-click", s);
  s = corpTurnBegins(s);
  // Big Brother can only be played against a tagged Runner, so the Runner is
  // given a tag for that moment only.
  s.runner.tags = 1;
  s = take(s, "play_operation", brother);
  s.runner.tags -= 1;
  s = on(s);
  r.snap("two-tags", s);
  s.corp.credits = 5;
  r.snap("one-tag", on(take(s, "use_paid_ability", judge)));
};

export const drivers: Record<string, Driver> = {
  "10.5.4-remove-tag-valentina": removeTagValentina,
  "10.5.4-remove-tag-thunder-art": removeTagThunderArt,
  "9.2.8b-remove-tag-order": removeTagOrder,
  "1.15.2b-trash-action-jarogniew": trashActionJarogniew,
  "9.2.8b-sebastiao-mr-stone": sebastiaoMrStone,
  "8.1.4a-facedown-resource": facedownResource,
  "10.5.2-paparazzi-harishchandra": paparazziHarishchandra("corp"),
  "10.5.2-paparazzi-harishchandra-spectator":
    paparazziHarishchandra("spectator"),
  "9.6.7-acme-zona-sul": acmeZonaSul,
  "9.6.7-tagged-resource-installed#a": installTagged("rachel-beckman", 10, 1),
  "9.6.7-tagged-resource-installed#b": installTagged("zona-sul-shipping", 5, 1),
  "9.6.7-tagged-resource-installed#c": installTagged("paparazzi", 5, 0, [
    "rachel-beckman",
    "zona-sul-shipping",
  ]),
  "10.6.3c-expose-ireress": exposeIreress,
  "1.9.4-corporate-scandal": corporateScandal,
  "9.2.8b-editorial-flint": editorialFlint,
  "9.9.5b-broadcast-square-profiteering#a": profiteering(3),
  "9.9.5b-broadcast-square-profiteering#b": profiteering(0),
  "1.16.1-cacophony-counters#a": cacophonyCounters(0),
  "1.16.1-cacophony-counters#b": cacophonyCounters(1),
  "9.9.5b-reality-plus-jesminder": realityPlusJesminder,
  "1.16.1-reality-plus-arruaceiras": realityPlusArruaceiras,
  "9.9.4-decoy-other-tags#a": decoyBetterCitizen,
  "9.9.4-decoy-other-tags#b": decoyPublicAccess,
  "9.9.4-decoy-other-tags#c": decoyOverseer,
  "9.3.2b-first-time-before-installed#a": ngaAfterFirstRun,
  "9.3.2b-first-time-before-installed#b": cacophonyAfterFirstTrash,
  "10.7.1-kate-cerebral-static": kateCerebralStatic,
  "9.1.9a-malia-maxwell-james": maliaMaxwellJames,
  "10.5.2-paparazzi-counts#a": paparazziMarketResearch,
  "10.5.2-paparazzi-counts#b": paparazziPredictiveModel,
  "4.1.2b-quantum-predictive-model-tagged": taggedPredictiveModel,
  "10.5.2-paparazzi-counts#c": paparazziThreedee,
  "10.5.2-paparazzi-counts#d": paparazziDroneScreen,
  "10.5.2-paparazzi-counts#e": paparazziIpEnforcement,
  "9.12.2c-luana-trashed#a": luanaTrashed,
  "9.12.2c-luana-trashed#b": luanaBroadcastSquare,
  "9.9.4-tallie-perrault": tallieDecoy,
  "1.9.4-acme-resistor": acmeResistor,
  "9.12.2c-net-analytics-cards#a": netAnalyticsMisdirection,
  "9.12.2c-net-analytics-cards#b": netAnalyticsClone,
  "3.9.3c-forger-memory": forgerMemory,
  "10.7.1-cerebral-static-globalsec#a": cerebralStaticHunter,
  "10.7.1-cerebral-static-globalsec#b": cerebralStaticClearance,
  "9.6.5d-lovegood-globalsec": lovegoodGlobalsec,
  "9.6.10-lovegood-underworld": lovegoodUnderworld,
  "9.6.10-lovegood-daily-casts": lovegoodDailyCasts,
  "10.5.4-paparazzi-no-tags": removeNoTag,
  "1.2.2-jarogniew-all-seeing": allSeeingMercs,
  "1.15.2-jarogniew-freelancer": freelancerMercs,
  "9.9.5-no-one-home-thunder": noOneHomeThunder,
  "9.9.4d-jesminder-thunder-decoy": jesminderThunderDecoy,
  "9.9.7a-two-decoys": twoDecoys,
  "9.9.5-qianju": qianjuPrevention,
};
