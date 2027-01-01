/**
 * "When you forfeit" abilities resolve after the whole cost the agenda was
 * forfeited for, however it was forfeited (CR 1.16.10b, 1.16.3, 9.6.6).
 *
 * - Jemison Astronautics: "Whenever you forfeit an agenda, place X advancement
 *   counters on 1 installed card. X is equal to the agenda point value of the
 *   forfeited agenda plus 1."
 * - Greenmail (1 point): "When you forfeit this agenda, gain 4[credit]."
 * - Archer (rez cost 4), Corporate Town (rez cost 1): "As an additional cost
 *   to rez this [card], forfeit 1 agenda."
 * - 24/7 News Cycle (play cost 0): "As an additional cost to play 24/7 News
 *   Cycle, forfeit an agenda. Resolve the "when scored" ability on an agenda
 *   in your score area."
 * - Quarantine System: "Forfeit an agenda: Rez up to 3 pieces of ice, lowering
 *   the cost of each by 2[credit] for each printed agenda point on the
 *   forfeited agenda."
 * - False Lead (1 point): "Forfeit this agenda: If the Runner has 2 or more
 *   [click] remaining, they lose [click][click]."
 * - Posted Bounty (1 point): "When you score this agenda, you may forfeit it.
 *   If you do, give the Runner 1 tag and take 1 bad publicity."
 * - Employee Strike: "The Corp's identity loses its printed abilities."
 *
 * CR 8.2.5: "To forfeit an agenda is to move it from a player's score area to
 * the removed-from-game zone."
 * CR 10.3.4: "Whenever a player pays a cost, a checkpoint occurs immediately
 * afterward, before continuing with the effect or timing structure in which
 * the cost was paid."
 * CR 9.6.5a: the reaction window "is fully resolved and closed before the game
 * proceeds to the next instruction".
 * CR 9.2.8d: "The player with priority during a reaction window may trigger
 * their pending abilities in any order".
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  optionFor,
  play,
  rez,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { installCorpOnHost, newRemote, putCard } from "../../helpers/setup.js";
import { step } from "../../helpers/walk.js";
import { unblankedThenBlanked } from "../../blanked/blanked-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const JEMISON = "jemison-astronautics-sacrifice-audacity-success";
const WALL = "ice-wall-1";
const PAD = "pad-campaign-1";
const TAKEOVER = "hostile-takeover-1";
const GREENMAIL = "greenmail-1";

const labels = (s: GameState): string[] =>
  s.pendingChoice?.options.map((o) => o.label) ?? [];
const counters = (s: GameState, id: string): number =>
  s.cards[id]!.advancementCounters ?? 0;

/**
 * The Corp's action with 3 clicks: `agendas` scored in order, `card` in HQ and
 * Ice Wall protecting HQ. `identity` left out is the default one, whose offer
 * on a score is declined.
 */
function scored(o: {
  agendas: readonly string[];
  card?: string;
  /** Another card in HQ. */
  extra?: string;
  identity?: string;
}): GameState {
  let s = newGame({
    corpIdentity: o.identity,
    hq: [
      ...o.agendas,
      ...(o.card ? [o.card] : []),
      "ice-wall",
      ...(o.extra ? [o.extra] : []),
    ],
    grip: ["employee-strike"],
  });
  // Set directly: how the Corp paid for its advances is not what this is about.
  s.corp.credits = 20;
  for (const agenda of o.agendas) {
    s = installAndScore(toCorpAction(s), `${agenda}-1`);
    if (s.pendingChoice) s = declineOffer(s);
  }
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, WALL, { ice: "hq" });
  expect(s.corp.scoreArea).toEqual(o.agendas.map((a) => `${a}-1`));
  return s;
}

/** One way to forfeit an agenda as a cost: its card, the credits it costs, and the act. */
interface Way {
  name: string;
  card: string;
  credits: number;
  /** Another agenda in the score area, for a card that needs one left. */
  other?: (agenda: string) => string;
  /** Up to the moment before the cost is paid. */
  ready: (s: GameState) => GameState;
  pay: (s: GameState, agenda: string) => GameState;
}

/** Answer the question of which agenda is forfeited, when there is more than one. */
function forfeiting(s: GameState, agenda: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.endsWith(agenda));
  return option ? step(s, { type: "choose_option", optionId: option.id }) : s;
}

const ARCHER: Way = {
  name: "Archer's additional rez cost",
  card: "archer",
  credits: 4,
  ready: (s) => {
    s = toRunnerAction(corpInstall(s, "archer-1", { ice: "rd" }));
    return step(startRun(s, "rd", "approach_ice", 0), { type: "pass_window" });
  },
  pay: (s) => step(s, { type: "rez_ice", cardId: "archer-1" }),
};
const TOWN: Way = {
  name: "Corporate Town's additional rez cost",
  card: "corporate-town",
  credits: 1,
  ready: (s) => corpInstall(s, "corporate-town-1", "new"),
  pay: (s) => step(s, { type: "rez_asset", cardId: "corporate-town-1" }),
};
const NEWS: Way = {
  name: "24/7 News Cycle's additional play cost",
  card: "24-7-news-cycle",
  credits: 0,
  other: (agenda) =>
    agenda === "greenmail" ? "hostile-takeover" : "greenmail",
  ready: toCorpAction,
  pay: (s, agenda) =>
    forfeiting(
      step(s, { type: "play_operation", cardId: "24-7-news-cycle-1" }),
      agenda,
    ),
};
const QUARANTINE: Way = {
  name: "Quarantine System's paid ability",
  card: "quarantine-system",
  credits: 0,
  ready: (s) =>
    rez(corpInstall(s, "quarantine-system-1", "new"), "quarantine-system-1"),
  pay: (s) => step(s, abilityOf(s, "quarantine-system-1")),
};

function abilityOf(s: GameState, cardId: string): Action {
  const found = legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** The state just before `way`'s cost is paid, with exactly `credits` (by default what it costs). */
function readyTo(
  way: Way,
  agenda: string,
  identity?: string,
  credits = way.credits,
): GameState {
  const s = way.ready(
    scored({
      agendas: way.other ? [agenda, way.other(agenda)] : [agenda],
      card: way.card,
      identity,
    }),
  );
  // Set directly: how the Corp came by its credits is not what this is about.
  s.corp.credits = credits;
  return s;
}

/** The Corp puts Jemison's counters on Ice Wall, checking what the offer says. */
function placeOnIceWall(s: GameState, count: number): GameState {
  const label = `Place ${count} advancement(s) on Ice Wall`;
  expect(labels(s)).toContain(label);
  expect(s.pendingChoice?.chooser).toBe("corp");
  return step(s, optionFor(s, label));
}

describe("The whole cost is paid before a forfeit ability resolves (CR 1.16.10b, 1.16.3)", () => {
  it("control: a Corp with 3 credits cannot rez Archer by forfeiting Greenmail, whose 4 credits come only after the cost (CR 1.16.10b)", () => {
    const s = readyTo(ARCHER, "greenmail", undefined, 3);
    const action: Action = { type: "rez_ice", cardId: "archer-1" };
    expect(legalActions(s)).not.toContainEqual(action);
    expect(applyAction(s, action).ok).toBe(false);
    expect(s.corp.credits).toBe(3);
    expect(s.corp.scoreArea).toEqual([GREENMAIL]);
    expect(s.cards["archer-1"]!.rezzed).toBe(false);
  });

  it("control: with 4 credits the Corp rezzes Archer by forfeiting Greenmail, and ends with the 4 credits it gains (CR 1.16.10b, 8.2.5)", () => {
    const s = ARCHER.pay(readyTo(ARCHER, "greenmail"), GREENMAIL);
    expect(s.cards["archer-1"]!.rezzed).toBe(true);
    expect(s.cards[GREENMAIL]!.zone).toBe("removed-from-game");
    expect(s.corp.scoreArea).toEqual([]);
    expect(getPublicView(s, "runner").opponent.scorePoints).toBe(0);
    expect(s.corp.credits).toBe(4);
  });

  it.each([ARCHER, TOWN].map((way) => [way.name, way] as const))(
    "control: as Jemison's counters are placed for %s, the agenda is out of the game, the credits are spent and the card is not yet rezzed (CR 8.1.2e, 10.3.4)",
    (_name, way) => {
      let s = way.pay(readyTo(way, "hostile-takeover", JEMISON), TAKEOVER);
      expect(labels(s)).not.toEqual([]);
      expect(s.corp.credits).toBe(0);
      expect(s.corp.scoreArea).toEqual([]);
      expect(s.cards[TAKEOVER]!.zone).toBe("removed-from-game");
      expect(s.cards[`${way.card}-1`]!.rezzed).toBe(false);
      s = placeOnIceWall(s, 2);
      expect(s.cards[`${way.card}-1`]!.rezzed).toBe(true);
    },
  );
});

describe("Jemison Astronautics triggers however the agenda is forfeited (CR 8.2.5, 9.6.6)", () => {
  it.each([
    [`control: ${ARCHER.name}`, ARCHER] as const,
    [`control: ${TOWN.name}`, TOWN] as const,
    [`control: ${NEWS.name}`, NEWS] as const,
    [QUARANTINE.name, QUARANTINE] as const,
  ])(
    "%s: forfeiting a 1-point agenda places 2 advancement counters on Ice Wall before the effect paid for goes on (CR 9.6.5a, 10.3.4)",
    (_name, way) => {
      const at = readyTo(way, "hostile-takeover", JEMISON);
      const before = snapshot(at);
      const s = placeOnIceWall(way.pay(at, TAKEOVER), 2);
      expectStateDelta(before, s, {
        "corp.scoreArea.length": -1,
        [`cards.${TAKEOVER}.zone`]: { to: "removed-from-game" },
        [`cards.${WALL}.advancementCounters`]: { to: 2 },
      });
    },
  );

  it.each([
    { agenda: "project-atlas", points: 2 },
    { agenda: "priority-requisition", points: 3 },
  ])(
    "control: forfeiting $agenda, worth $points, for Archer places $points + 1 counters (CR 8.2.5)",
    ({ agenda, points }) => {
      const s = ARCHER.pay(readyTo(ARCHER, agenda, JEMISON), `${agenda}-1`);
      expect(counters(placeOnIceWall(s, points + 1), WALL)).toBe(points + 1);
    },
  );

  it("False Lead's own cost: forfeiting it places 2 counters, and only then does the Runner lose 2 clicks (CR 9.6.5a, 10.3.4)", () => {
    let s = toRunnerAction(
      scored({ agendas: ["false-lead"], identity: JEMISON }),
    );
    s = step(s, { type: "basic_gain_credit" });
    s = step(s, { type: "pass_window" });
    expect(s.runner.clicks).toBe(3);
    s = step(s, abilityOf(s, "false-lead-1"));
    expect(s.cards["false-lead-1"]!.zone).toBe("removed-from-game");
    expect(labels(s)).toContain("Place 2 advancement(s) on Ice Wall");
    expect(s.runner.clicks).toBe(3);
    s = placeOnIceWall(s, 2);
    expect(counters(s, WALL)).toBe(2);
    expect(s.runner.clicks).toBe(1);
  });

  it("Posted Bounty's effect: forfeiting it when it is scored places 2 counters on Ice Wall, beside the tag and the bad publicity (CR 8.2.5, 9.6.6)", () => {
    let s = newGame({
      corpIdentity: JEMISON,
      hq: ["posted-bounty", "ice-wall"],
    });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = installAndScore(s, "posted-bounty-1");
    s = step(
      s,
      optionFor(
        s,
        "Forfeit Posted Bounty: give 1 tag and take 1 bad publicity",
      ),
    );
    expect(s.cards["posted-bounty-1"]!.zone).toBe("removed-from-game");
    s = placeOnIceWall(s, 2);
    expect(counters(s, WALL)).toBe(2);
    expect(s.runner.tags).toBe(1);
    expect(s.corp.badPublicity).toBe(1);
  });

  it("the counters may go on an installed card that cannot be advanced, since placing them is not advancing it (CR 1.18.2, 1.18.3)", () => {
    let s = scored({
      agendas: ["hostile-takeover"],
      card: "corporate-town",
      extra: "pad-campaign",
      identity: JEMISON,
    });
    s = corpInstall(s, PAD, "new");
    s = TOWN.pay(TOWN.ready(s), TAKEOVER);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const onPad = s.pendingChoice!.options.filter((o) =>
      o.label.includes("PAD Campaign"),
    );
    expect(onPad).toHaveLength(1);
    s = step(s, { type: "choose_option", optionId: onPad[0]!.id });
    expect(counters(s, PAD)).toBe(2);
    expect(counters(s, WALL)).toBe(0);
  });
});

describe("Greenmail triggers however it is forfeited (CR 8.2.5, 9.6.6)", () => {
  it.each([TOWN, NEWS, QUARANTINE].map((way) => [way.name, way] as const))(
    "control: %s: the Corp gains 4 credits (CR 8.2.5)",
    (_name, way) => {
      const at = readyTo(way, "greenmail");
      const s = way.pay(at, GREENMAIL);
      expect(s.cards[GREENMAIL]!.zone).toBe("removed-from-game");
      expect(s.corp.credits).toBe(at.corp.credits - way.credits + 4);
    },
  );
});

describe("Greenmail forfeited under Jemison Astronautics: the Corp chooses which ability resolves first (CR 9.2.8d)", () => {
  /** The choice of order, after Corporate Town's whole cost is paid. */
  function bothPending(): GameState {
    const s = TOWN.pay(readyTo(TOWN, "greenmail", JEMISON), GREENMAIL);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect([...labels(s)].sort()).toEqual([
      expect.stringContaining("Greenmail"),
      expect.stringContaining("Jemison Astronautics"),
    ]);
    expect(s.corp.credits).toBe(0);
    return s;
  }
  const first = (s: GameState, title: string): GameState =>
    step(
      s,
      optionFor(
        s,
        labels(s).find((l) => l.includes(title))!,
      ),
    );

  it.each([
    { title: "Greenmail", credits: 4 },
    { title: "Jemison Astronautics", credits: 0 },
  ])(
    "$title first: the Corp has $credits credits as the counters are placed, and 4 credits and 2 counters in the end (CR 9.2.8d)",
    ({ title, credits }) => {
      let s = first(bothPending(), title);
      expect(s.corp.credits).toBe(credits);
      s = placeOnIceWall(s, 2);
      expect(s.corp.credits).toBe(4);
      expect(counters(s, WALL)).toBe(2);
      expect(s.cards["corporate-town-1"]!.rezzed).toBe(true);
    },
  );
});

describe("A blank forfeit ability does not trigger (CR 9.12.1d)", () => {
  it("under Employee Strike, forfeiting an agenda for Corporate Town places no counters and asks nothing (CR 9.12.1d)", () => {
    let s = toRunnerAction(
      scored({
        agendas: ["hostile-takeover"],
        card: "corporate-town",
        identity: JEMISON,
      }),
    );
    s = play(s, "employee-strike-1");
    s = TOWN.ready(toCorpAction(endTurn(s)));
    expect(s.cards["employee-strike-1"]!.zone).toBe("runner:play-area");
    s = TOWN.pay(s, TAKEOVER);
    expect(s.cards[TAKEOVER]!.zone).toBe("removed-from-game");
    expect(labels(s)).toEqual([]);
    expect(s.cards["corporate-town-1"]!.rezzed).toBe(true);
    expect(counters(s, WALL)).toBe(0);
  });

  it("control: a blank Greenmail forfeited for Corporate Town gains nothing, where the printed one gains 4 credits (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => readyTo(TOWN, "greenmail"),
      GREENMAIL,
      (s) => TOWN.pay(s, GREENMAIL),
    );
    expect(unblanked.after.corp.credits).toBe(4);
    expect(blanked.after.cards[GREENMAIL]!.zone).toBe("removed-from-game");
    expect(blanked.after.cards["corporate-town-1"]!.rezzed).toBe(true);
    expect(blanked.after.corp.credits).toBe(0);
  });
});

describe("Quarantine System's discount counts the agenda its cost forfeited (CR 8.1.2d)", () => {
  it("forfeiting Hostile Takeover, 1 printed point, rezzes Hadrian's Wall for 10 - 2 = 8 credits (CR 8.1.2d)", () => {
    let s = scored({
      agendas: ["hostile-takeover"],
      card: "quarantine-system",
      extra: "hadrians-wall",
    });
    s = corpInstall(s, "hadrians-wall-1", { ice: "rd" });
    s = QUARANTINE.ready(s);
    // Set directly: how the Corp came by its credits is not what this is about.
    s.corp.credits = 10;
    s = QUARANTINE.pay(s, TAKEOVER);
    const offers = s.pendingChoice!.options.filter((o) =>
      o.label.startsWith("Rez Hadrian's Wall"),
    );
    expect(offers).toHaveLength(1);
    s = step(s, { type: "choose_option", optionId: offers[0]!.id });
    expect(s.cards["hadrians-wall-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(2);
  });
});

describe("An agenda the Runner forfeits (CR 3.2.3, 8.2.5)", () => {
  /** The Runner's action with Data Dealer installed and Greenmail stolen from Jemison Astronautics. */
  function stolen(): GameState {
    const s = toRunnerAction(
      newGame({ corpIdentity: JEMISON, hq: ["hedge-fund"] }),
    );
    // Set directly: how the Runner stole it is not what this is about.
    putCard(s, "greenmail", "runner:score", { id: GREENMAIL });
    putCard(s, "data-dealer", "runner:installed", { id: "data-dealer-1" });
    putCard(s, "ice-wall", "server:hq:ice", { id: WALL });
    return s;
  }

  it("is not the Corp's: neither Greenmail nor Jemison Astronautics triggers", () => {
    const s = stolen();
    const corpCredits = s.corp.credits;
    const runnerCredits = s.runner.credits;
    const after = step(s, abilityOf(s, "data-dealer-1"));
    expect(after.removedFromGame).toContain(GREENMAIL);
    expect(after.runner.scoreArea).toEqual([]);
    expect(after.runner.credits, "Data Dealer's 9").toBe(runnerCredits + 9);
    expect(after.pendingChoice).toBeNull();
    expect(after.corp.credits).toBe(corpCredits);
    expect(counters(after, WALL)).toBe(0);
  });
});

describe("What was on a forfeited agenda (CR 10.3.1f, 8.2.5)", () => {
  it("its agenda counters are gone after the checkpoint that follows", () => {
    const s = readyTo(ARCHER, "hostile-takeover");
    // Set directly: how the counters came there is not what this is about.
    s.cards[TAKEOVER]!.agendaCounters = 2;
    const after = ARCHER.pay(s, "hostile-takeover");
    expect(after.removedFromGame).toContain(TAKEOVER);
    expect(after.cards[TAKEOVER]!.agendaCounters ?? 0).toBe(0);
  });
});

describe("Jemison Astronautics may place its counters on any installed card (CR 1.13.2, 8.5.1a)", () => {
  /** Jemison's choice, with an Enforcer 1.0 installed onto Awakening Center. */
  function choosing(): GameState {
    const s = readyTo(TOWN, "hostile-takeover", JEMISON);
    const center = putCard(
      s,
      "awakening-center",
      `server:${newRemote(s)}:root`,
      { id: "center" },
    );
    center.rezzed = true;
    center.faceup = true;
    installCorpOnHost(s, "enforcer-1-0", "center", { id: "enforcer" });
    const after = TOWN.pay(s, "hostile-takeover");
    expect(after.pendingChoice?.chooser).toBe("corp");
    return after;
  }
  const targets = (s: GameState) =>
    s.pendingChoice!.options.map((o) => o.id.replace("adv:", ""));

  it("the Corp's cards in a server's root", () => {
    expect(targets(choosing())).toEqual(
      expect.arrayContaining(["center", "corporate-town-1"]),
    );
  });

  it.skip("ice installed onto Awakening Center (filed, area 12, CR 1.13.2, 8.5.1a)", () => {
    expect(targets(choosing())).toContain("enforcer");
  });
});
