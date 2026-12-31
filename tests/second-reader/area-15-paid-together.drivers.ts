/**
 * Drivers for the cases of `area-15.json` in which a cost has parts that are
 * paid together, and paying it triggers something (CR 1.16.10b, 10.3.4):
 * Obokata Protocol with Ben Musashi, Valentão, Archer with Greenmail or
 * rezzed from Archives, and Jemison Astronautics. A driver builds the position, plays the listed steps
 * and reports. It does not say what should happen.
 *
 * The batch's own keys used here:
 * - `legal(<step>)`: whether the engine lists and accepts that step's move.
 * - `game.over`: whether the game has ended.
 * - `chooser(b)`: which side the engine asks for step b's choice.
 * - `run.encountering`: the title of the ice being encountered, or null.
 * - `count(<title>,<zone>)`: how many copies of a card are in a zone.
 * - `choice.source`: the title of the card whose effect asks the open choice.
 * - `targets`: the titles of the cards the open choice offers, in order.
 *
 * Not a test file: vitest only runs `*.test.ts`.
 */
import type { Action, GameState, ServerId } from "../../src/index.js";
import { putCard } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import {
  attempt,
  names,
  option,
  playStep,
  steal,
} from "./area-15-credits.drivers.js";
import {
  ability,
  atApproach,
  debug,
  encounterOrOver,
  handOver,
  idle,
  raw,
  run,
  stackOf,
  through,
  toAccessOf,
  what,
} from "./driving.js";
import type { Driver } from "./driving.js";
import { Board } from "./harness.js";
import type { Report } from "./harness.js";

const JEMISON = "jemison-astronautics-sacrifice-audacity-success";

/**
 * Name one of several copies for the comparison: one from the zone fewest of
 * them are in, so copies that parted ways do not read as if they had not.
 */
function nameOddCopy(r: Report, s: GameState, copies: string[]): void {
  const together = (id: string): number =>
    copies.filter((other) => s.cards[other]!.zone === s.cards[id]!.zone).length;
  debug(copies.map((id) => `${id} ${s.cards[id]!.zone}`).join(", "));
  names(r, s, [...copies].sort((a, b) => together(a) - together(b))[0]!);
}

const obokataMusashi: Driver = (r) => {
  const b = new Board(r, "runner", 0);
  const [agenda, server] = b.remote("obokata-protocol");
  const musashi = b.root("ben-musashi", server, true);
  b.grip("ive-had-worse");
  const gambles = Array.from(
    { length: 5 },
    () => putCard(b.s, "sure-gamble", "runner:grip").id,
  );
  stackOf(b, 7);
  const corroders = [0, 1, 2].map(
    (index) => putCard(b.s, "corroder", "runner:stack", { index }).id,
  );
  let s = toAccessOf(toAccessOf(run(b.s, server), musashi), agenda);
  if (s.run?.accessingCardId !== agenda) {
    throw new Error(`Obokata Protocol is not being accessed: ${what(s)}`);
  }
  s = playStep(r, "steal", s, steal(agenda));
  // A refused steal leaves the access open, and the state is read there.
  if (s.run?.accessingCardId !== agenda) {
    s = r.snap(
      "steal",
      through(s, (x) => idle(x) || !!x.done, ["pay"]),
    );
  }
  nameOddCopy(r, s, gambles);
  nameOddCopy(r, s, corroders);
  r.fact("game.over", !!s.done, "steal");
};

/** R&D's only ice is approached, and the Runner has passed priority. */
const approached = (b: Board): GameState =>
  handOver(walk(run(b.s, "rd"), atApproach));

const valentaoFlint: Driver = (r) => {
  const b = new Board(r, "runner", 5);
  b.s.corp.credits = 7;
  const ice = b.ice("valentao", "rd", false);
  b.rig("raymond-flint");
  const [inHq] = b.hq("hedge-fund", "ipo");
  let s = approached(b);
  s = playStep(r, "rez", s, { type: "rez_ice", cardId: ice });
  const badPublicity = option(s, /bad pub/i);
  if (badPublicity) s = r.snap("rez", raw(s, badPublicity));
  debug("rez:", what(s));
  s = toAccessOf(s, inHq!);
  debug("access:", what(s), s.run?.accessingCardId);
  r.snap("access", s);
};

const archerGreenmail =
  (credits: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.s.corp.credits = credits;
    const ice = b.ice("archer", "rd", false);
    b.scored("corp", "greenmail");
    const rezzing: Action = { type: "rez_ice", cardId: ice };
    const s = playStep(r, "rez", approached(b), rezzing);
    const forfeit = option(s, /greenmail/i);
    if (forfeit) r.snap("rez", raw(s, forfeit));
  };

/** Jemison's Corp, with an unrezzed Ice Wall as its only installed card. */
function jemison(r: Report, side: "corp" | "runner"): Board {
  const b = new Board(r, side, 5);
  b.identity("corp", JEMISON);
  b.ice("ice-wall", "hq", false);
  return b;
}

const jemisonNewsCycle: Driver = (r) => {
  const b = jemison(r, "corp");
  const [news] = b.hq("24-7-news-cycle");
  b.scored("corp", "hostile-takeover");
  b.scored("corp", "hostile-takeover");
  let s = attempt(b.s, { type: "play_operation", cardId: news! });
  // Each answer is applied alone, so the state between the cost and Jemison's
  // ability is the one in which the engine asks for the ability's card.
  s = playStep(r, "play", s, option(s, /^forfeit/i));
  s = playStep(r, "pending", s, option(s, /ice wall/i));
  s = playStep(r, "resolve", s, option(s, /hostile takeover/i));
  r.snap("resolve", through(s, idle));
};

const jemisonFalseLead: Driver = (r) => {
  const b = jemison(r, "runner");
  const falseLead = b.scored("corp", "false-lead");
  // The Runner's first click opens the window after it; the Runner passes.
  let s = handOver(raw(b.s, { type: "basic_gain_credit" }));
  s = playStep(r, "use", s, ability(s, falseLead));
  const target = option(s, /ice wall/i);
  if (target) r.snap("use", raw(s, target));
};

/** How many of the Corp's Hostile Takeovers are scored, and how many forfeited. */
function countTakeovers(
  r: Report,
  label: string,
  s: GameState,
  takeovers: string[],
): void {
  for (const [zone, ids] of [
    ["removed", s.removedFromGame],
    ["corp-score", s.corp.scoreArea],
  ] as const) {
    r.fact(
      `count(Hostile Takeover,${zone})`,
      takeovers.filter((id) => ids.includes(id)).length,
      label,
    );
  }
}

/** Who is asked for the step's move, and whether they may make it. */
function askedFor(
  r: Report,
  step: string,
  at: string,
  s: GameState,
  match: RegExp,
): Action | undefined {
  const found = option(s, match);
  r.fact(`legal(${step})`, found !== undefined, at);
  r.fact(`chooser(${step})`, s.pendingChoice?.chooser ?? "none", at);
  return found;
}

/** Take the open choice's option that matches. */
function pick(s: GameState, match: RegExp): GameState {
  const found = option(s, match);
  if (!found) throw new Error(`No option ${match}: ${what(s)}`);
  return raw(s, found);
}

/**
 * Awakening Center rezzes the Enforcer 1.0 it hosts for one of `agendas`
 * copies of Hostile Takeover, with Jemison Astronautics as the identity. The
 * agenda area's zone is read only where there is one copy to name.
 */
const awakeningEnforcer =
  (agendas: number): Driver =>
  (r) => {
    const b = new Board(r, "runner", 5);
    b.identity("corp", JEMISON);
    b.s.corp.credits = 10;
    const takeovers = Array.from({ length: agendas }, () =>
      b.scored("corp", "hostile-takeover"),
    );
    const [center, server] = b.remote("awakening-center", true);
    b.ice("ice-wall", server, false);
    const enforcer = b.hostedOn("enforcer-1-0", center);
    Object.assign(b.card(enforcer), { installedOnHost: true, faceup: false });
    const read = (label: string, at: GameState): void => {
      const s = r.snap(label, at);
      const encountered = s.run?.encounter?.iceId;
      r.fact(
        "run.encountering",
        encountered ? s.cards[encountered]!.title : null,
        label,
      );
      countTakeovers(r, label, s, takeovers);
    };
    const enforcerOption = (at: GameState) => option(at, /enforcer/i);
    let s = walk(
      raw(b.s, { type: "basic_run", serverId: server as ServerId }),
      (at) => enforcerOption(at) !== undefined,
    );
    s = raw(s, enforcerOption(s)!);
    const forfeit = option(s, /hostile takeover/i);
    if (forfeit) s = raw(s, forfeit);
    const counter = option(s, /awakening center/i);
    r.fact("legal(b)", counter !== undefined, "a");
    r.fact("chooser(b)", s.pendingChoice?.chooser ?? "none", "a");
    read("a", s);
    // The engine opens an approach window before a forced encounter (filed,
    // area 11, CR 6.5.9a): walk past it with nobody using anything.
    if (counter) read("b", through(raw(s, counter), encounterOrOver));
  };

/** Restore picks one of two Archers in Archives, and the Corp has two agendas. */
const restoreArcher: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  b.identity("corp", "the-syndicate-profit-over-principle");
  b.s.corp.credits = 20;
  const [restore] = b.hq("restore");
  const archers = [b.archives("archer"), b.archives("archer")];
  const takeovers = [1, 2].map(() => b.scored("corp", "hostile-takeover"));
  let s = raw(b.s, { type: "play_operation", cardId: restore! });
  // The engine picks one of two faceup copies in Archives by itself.
  s = pick(s, /install-dest:hq/);
  const picked = archers.find((id) => s.servers.hq!.ice.includes(id))!;
  r.ids.set("Archer A", picked);
  r.ids.set(
    "Archer B",
    archers.find((id) => id !== picked)!,
  );
  const forfeit = askedFor(r, "forfeit", "offer", s, /hostile takeover/i);
  countTakeovers(r, "offer", r.snap("offer", s), takeovers);
  if (!forfeit) return;
  s = r.snap("forfeit", raw(s, forfeit));
  countTakeovers(r, "forfeit", s, takeovers);
};

/**
 * Reanimation Protocol installs Archer on the server of Amazon Industrial
 * Zone, whose own rez the Corp declines.
 */
const reanimationAmazon: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  b.identity("corp", "the-syndicate-profit-over-principle");
  b.s.corp.credits = 30;
  const [protocol] = b.hq("reanimation-protocol");
  b.archives("archer");
  const zone = b.root("amazon-industrial-zone", "hq", true);
  const takeovers = [b.scored("corp", "hostile-takeover")];
  let s = raw(b.s, { type: "play_operation", cardId: protocol! });
  s = pick(s, /install-dest:hq/);
  // All 10 credits less go to the rez cost, none to the install cost.
  s = pick(s, /^split-install:0$/);
  if (s.pendingChoice?.sourceId !== zone) {
    throw new Error(`Amazon Industrial Zone does not ask: ${what(s)}`);
  }
  s = r.snap("decline-amazon", pick(s, /^decline$/));
  const pay = askedFor(r, "pay", "decline-amazon", s, /hostile takeover/i);
  const source = s.pendingChoice?.sourceId;
  r.fact(
    "choice.source",
    source ? s.cards[source]!.title : "none",
    "decline-amazon",
  );
  countTakeovers(r, "decline-amazon", s, takeovers);
  s = r.snap("pay", pay ? raw(s, pay) : s);
  countTakeovers(r, "pay", s, takeovers);
};

/** Jemison's counters, with an Enforcer 1.0 installed onto Awakening Center. */
const jemisonHostedIce: Driver = (r) => {
  const b = new Board(r, "corp", 5);
  b.identity("corp", JEMISON);
  // One credit short: the Corp takes it as the action before the rez window.
  b.s.corp.credits = 9;
  const takeovers = [b.scored("corp", "hostile-takeover")];
  const [center] = b.remote("awakening-center", true);
  const enforcer = b.hostedOn("enforcer-1-0", center);
  Object.assign(b.card(enforcer), { installedOnHost: true, faceup: false });
  const [town] = b.remote("corporate-town");
  let s = raw(b.s, { type: "basic_gain_credit" });
  s = raw(s, { type: "rez_asset", cardId: town });
  if (option(s, /hostile takeover/i)) s = pick(s, /hostile takeover/i);
  s = r.snap("rez", s);
  const choose = askedFor(r, "choose", "rez", s, /enforcer/i);
  r.fact(
    "targets",
    (s.pendingChoice?.options ?? [])
      .map((o) => s.cards[o.id.replace("adv:", "")]?.title ?? o.id)
      .sort(),
    "rez",
  );
  countTakeovers(r, "rez", s, takeovers);
  r.snap("choose", choose ? raw(s, choose) : s);
};

export const drivers: Record<string, Driver> = {
  "1.16.10b-obokata-ben-musashi-ive-had-worse": obokataMusashi,
  "8.1.2e-valentao-raymond-flint": valentaoFlint,
  "1.16.10b-greenmail-archer#a": archerGreenmail(3),
  "1.16.10b-greenmail-archer#b": archerGreenmail(4),
  "8.1.2e-awakening-center-enforcer-jemison": awakeningEnforcer(1),
  "8.1.2e-awakening-center-enforcer-jemison-two-agendas": awakeningEnforcer(2),
  "9.1.2a-restore-archer-two-copies": restoreArcher,
  "1.16.4c-reanimation-amazon-archer": reanimationAmazon,
  "1.13.12-jemison-hosted-installed-ice": jemisonHostedIce,
  "9.6.14d-jemison-news-cycle": jemisonNewsCycle,
  "9.5.7b-jemison-false-lead": jemisonFalseLead,
};
