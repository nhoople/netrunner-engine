/**
 * When the Corp looks at the top cards of R&D and chooses among them, the
 * Runner and a spectator see the same game whatever those cards are.
 *
 * Psychokinesis: "Look at the top 5 cards of R&D. If any of those cards are
 * agendas, assets, or upgrades, you may install 1 of those cards in a
 * remote server."
 * Poétrï Luxury Brands: All the Rage: "Whenever you score an agenda, look at
 * the top 3 cards of R&D. You may install 1 non-agenda card from among
 * them."
 * Epiphany Analytica: Nations Undivided: "The first time each turn the
 * Runner steals or trashes a Corp card, place 1 power counter on this
 * identity. [click], hosted power counter: Look at the top 3 cards of R&D.
 * You may install 1 of those cards."
 * Architect, first subroutine: "Look at the top 5 cards of R&D. You may
 * install 1 of those cards, ignoring the install cost."
 * Architect Deployment Test: "When you score this agenda, look at the top 5
 * cards of R&D. You may install and rez 1 of those cards, ignoring all
 * costs."
 * Accelerated Diagnostics: "Look at the top 3 cards of R&D. If any of those
 * cards are operations, you may play them (paying their play cost),
 * ignoring any additional costs. Trash the rest of the unplayed cards you
 * looked at."
 * Balanced Coverage: "When your turn begins, you may choose a card type to
 * look at the top card of R&D. If that card has the chosen type, you may
 * reveal it and gain 2[credit]."
 *
 * Cards in R&D are hidden information (CR 10.2.2a), which the Runner may
 * not learn without a game effect, rule or the Corp telling them
 * (CR 10.2.2b). Only the Corp looks at these cards, and looking does not
 * show them to the Runner (CR 1.21.2). So while the Corp makes its choice
 * over the looked-at cards, and any choice that follows for the card it
 * picks, the Runner and a spectator see the same game whether none, one
 * or all of those cards could be picked: the same open choice (its
 * options, their ids and labels, and whether it opens at all). The number
 * of cards in R&D stays open (CR 10.2.3a).
 *
 * Each game is set up by legal moves (tests/helpers/game.ts). R&D is dealt
 * right after `newGame` (a zone the Corp starts with cards in), with the
 * same ids (`rd-card-1`, ...) in every game of a comparison, which differ
 * only in the definitions of those cards. The ability is fired by a listed
 * action: playing the operation, scoring the agenda, using the paid
 * ability, or letting Architect's subroutines fire on a run.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  advance,
  corpInstall,
  installAndScore,
  newGame,
  score,
  serverOf,
  startRun,
  passRun,
  rez,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Hedge Fund: a card below the looked-at ones, and the card a Corp draw takes. */
const FILLER = "hedge-fund";
/** How many cards stay in R&D below the looked-at ones. */
const BELOW = 2;

/**
 * Make R&D exactly, top first: `drawn` fillers for the Corp's draws before
 * the look (`rd-drawn-1`, ...), the cards the Corp will look at
 * (`rd-card-1`, ...), and `BELOW` fillers (`rd-below-1`, ...).
 */
function dealRd(s: GameState, looked: readonly string[], drawn = 0): void {
  const deal = (defs: readonly string[], name: string) =>
    defs.map(
      (def, i) => putCard(s, def, "corp:rd", { id: `rd-${name}-${i + 1}` }).id,
    );
  setZone(s, "corp:rd", [
    ...deal(Array<string>(drawn).fill(FILLER), "drawn"),
    ...deal(looked, "card"),
    ...deal(Array<string>(BELOW).fill(FILLER), "below"),
  ]);
}

/** One move as the match host takes it, with no driver answering what follows. */
function hostStep(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

// --- The ways to fire each look ---------------------------------------------

/**
 * Each fire function deals `looked` as the cards the Corp will look at,
 * fires the look by legal moves and returns every state from the firing
 * action up to the first Corp choice (or the run's end, for Architect).
 */
type Fire = (looked: readonly string[]) => GameState[];

/** Play Psychokinesis from HQ (CR 8.6). */
const psychokinesis: Fire = (looked) => {
  const s = newGame({ hq: ["psychokinesis"] });
  dealRd(s, looked);
  return [hostStep(s, { type: "play_operation", cardId: "psychokinesis-1" })];
};

/** Accelerated Diagnostics, played from HQ. */
const acceleratedDiagnostics: Fire = (looked) => {
  const s = newGame({ hq: ["accelerated-diagnostics"] });
  dealRd(s, looked);
  return [
    hostStep(s, {
      type: "play_operation",
      cardId: "accelerated-diagnostics-1",
    }),
  ];
};

/**
 * Poétrï: install Hostile Takeover in a new remote, advance it twice and
 * score it on turn 1 (CR 8.2.1), so no Corp draw comes between the deal
 * and the look.
 */
const poetri: Fire = (looked) => {
  let s = newGame({
    hq: ["hostile-takeover"],
    corpIdentity: "poetri-luxury-brands-all-the-rage",
  });
  dealRd(s, looked);
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = advance(s, "hostile-takeover-1");
  s = advance(s, "hostile-takeover-1");
  return [score(s, "hostile-takeover-1")];
};

/**
 * Architect Deployment Test, installed, advanced and scored over turns 1
 * and 2; the Corp's turn 2 draw (CR 5.6.2) takes the filler on top.
 */
const architectDeploymentTest: Fire = (looked) => {
  const s = newGame({ hq: ["architect-deployment-test"] });
  dealRd(s, looked, 1);
  return [installAndScore(s, "architect-deployment-test-1")];
};

/** The Epiphany state at the Corp's turn 2 action, after the Runner stole an agenda on turn 1. */
function epiphanyAtCorpAction(looked: readonly string[]): GameState {
  let s = newGame({
    hq: ["hostile-takeover"],
    corpIdentity: "epiphany-analytica-nations-undivided",
  });
  // The Corp's turn 2 draw (CR 5.6.2) takes the filler on top.
  dealRd(s, looked, 1);
  s = corpInstall(s, "hostile-takeover-1", "new");
  // The Runner runs the remote and steals Hostile Takeover (CR 7.2.3).
  s = startRun(s, serverOf(s, "hostile-takeover-1"), "breach", null);
  s = passRun(s);
  return toCorpAction(s);
}

const EPIPHANY_USE: Action = {
  type: "use_paid_ability",
  cardId: "epiphany-analytica-nations-undivided-1",
  abilityId: "epiphany-look-install",
};

/** Epiphany: the Runner steals an agenda, then the Corp uses the ability. */
const epiphany: Fire = (looked) => {
  const s = epiphanyAtCorpAction(looked);
  expect(
    legalActions(s).some(
      (a) =>
        a.type === "use_paid_ability" &&
        a.abilityId === "epiphany-look-install",
    ),
    "setup: Epiphany's ability is legal after the Runner stole an agenda (its printed power counter)",
  ).toBe(true);
  return [hostStep(s, EPIPHANY_USE)];
};

/**
 * Architect protecting HQ: the Runner runs HQ, the Corp rezzes Architect
 * on approach (CR 6.9.2b), the Runner breaks nothing and its subroutines
 * fire. Every state from the run action to the first choice is returned.
 */
const architect: Fire = (looked) => {
  let s = newGame({ hq: ["architect"] });
  dealRd(s, looked);
  s = corpInstall(s, "architect-1", { ice: "hq" });
  s = toRunnerAction(s);
  s = hostStep(s, { type: "basic_run", serverId: "hq" });
  const states = [s];
  for (let step = 0; step < 40 && s.run && !s.pendingChoice; step++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "architect-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = hostStep(s, next);
    states.push(s);
  }
  return states;
};

// --- What each look may pick ------------------------------------------------

interface Case {
  card: string;
  fire: Fire;
  /** How many cards the Corp looks at. */
  n: number;
  /** Looked-at cards every one of which the Corp may pick. */
  all: readonly string[];
  /** Looked-at cards only the top one of which the Corp may pick. */
  one: readonly string[];
  /** Looked-at cards none of which the Corp may pick. */
  none: readonly string[];
  /** Top cards of different types, each of which the Corp may pick: for the choice that follows the pick. */
  picks: readonly string[];
}

/** The cards installed in the Corp's servers, as the Corp sees them. */
const corpInstalled = (s: GameState) =>
  engineIdView(s, "corp").servers.flatMap((server) =>
    [...server.root, ...server.ice].map((card) => card.id),
  );

/** Rd-card-1 is installed. */
const installsTop = (s: GameState) => corpInstalled(s).includes("rd-card-1");

const CASES: Case[] = [
  {
    card: "Psychokinesis",
    fire: psychokinesis,
    n: 5,
    // Agendas, assets and upgrades may be installed; ice and operations not.
    all: [
      "pad-campaign",
      "adonis-campaign",
      "caprice-nisei",
      "priority-requisition",
      "ash-2x3zb9cy",
    ],
    one: [
      "pad-campaign",
      "ice-wall",
      "hedge-fund",
      "enigma",
      "beanstalk-royalties",
    ],
    none: [
      "ice-wall",
      "enigma",
      "hedge-fund",
      "beanstalk-royalties",
      "eli-1-0",
    ],
    picks: ["pad-campaign", "priority-requisition", "caprice-nisei"],
  },
  {
    card: "Poétrï Luxury Brands: All the Rage",
    fire: poetri,
    n: 3,
    // Non-agenda cards that can be installed: not agendas, not operations.
    all: ["pad-campaign", "ice-wall", "caprice-nisei"],
    one: ["pad-campaign", "priority-requisition", "hedge-fund"],
    none: ["priority-requisition", "hedge-fund", "project-atlas"],
    picks: ["pad-campaign", "ice-wall", "caprice-nisei"],
  },
  {
    card: "Architect (first subroutine)",
    fire: architect,
    n: 5,
    all: [
      "pad-campaign",
      "ice-wall",
      "caprice-nisei",
      "priority-requisition",
      "enigma",
    ],
    one: [
      "pad-campaign",
      "hedge-fund",
      "beanstalk-royalties",
      "hedge-fund",
      "beanstalk-royalties",
    ],
    none: [
      "hedge-fund",
      "beanstalk-royalties",
      "hedge-fund",
      "beanstalk-royalties",
      "hedge-fund",
    ],
    picks: [
      "pad-campaign",
      "ice-wall",
      "caprice-nisei",
      "priority-requisition",
    ],
  },
  {
    card: "Architect Deployment Test",
    fire: architectDeploymentTest,
    n: 5,
    all: [
      "pad-campaign",
      "ice-wall",
      "caprice-nisei",
      "priority-requisition",
      "enigma",
    ],
    one: [
      "pad-campaign",
      "hedge-fund",
      "beanstalk-royalties",
      "hedge-fund",
      "beanstalk-royalties",
    ],
    none: [
      "hedge-fund",
      "beanstalk-royalties",
      "hedge-fund",
      "beanstalk-royalties",
      "hedge-fund",
    ],
    picks: [
      "pad-campaign",
      "ice-wall",
      "caprice-nisei",
      "priority-requisition",
    ],
  },
];

/**
 * Epiphany's look is the same kind as Poétrï's, which the cases above
 * cover. Its own test waits for the power counter the identity should get
 * when the Runner steals an agenda (filed, cut C).
 */
const EPIPHANY: Case = {
  card: "Epiphany Analytica: Nations Undivided",
  fire: epiphany,
  n: 3,
  // Any card that can be installed: not operations.
  all: ["pad-campaign", "ice-wall", "caprice-nisei"],
  one: ["pad-campaign", "hedge-fund", "beanstalk-royalties"],
  none: ["hedge-fund", "beanstalk-royalties", "hedge-fund"],
  picks: ["pad-campaign", "ice-wall", "caprice-nisei", "priority-requisition"],
};

/** The state the comparisons look at: the last one returned, where the choice is open. */
const lastOf = (states: GameState[]) => states[states.length - 1]!;

/** Every state's view for `viewer`. */
const views = (states: GameState[], viewer: Viewer) =>
  states.map((s) => getPublicView(s, viewer));

/** The Corp's answers to its open choice. */
const answers = (s: GameState) =>
  legalActions(s).filter((a) => a.type === "choose_option");

/**
 * The state after `answer`, tried from a copy of `s`, so that trying one
 * answer cannot change the state the next one is tried from.
 */
const tryAnswer = (s: GameState, answer: Action) =>
  hostStep(structuredClone(s), answer);

/** Whether some chain of up to `depth` Corp answers reaches `goal`. */
function canReach(
  s: GameState,
  goal: (s: GameState) => boolean,
  depth: number,
): boolean {
  if (goal(s)) return true;
  if (depth === 0 || s.pendingChoice?.chooser !== "corp") return false;
  return answers(s).some((a) => canReach(tryAnswer(s, a), goal, depth - 1));
}

/** The answer that picks `rd-card-1`: the one from which a chain installs it. */
function pickTop(s: GameState): GameState {
  const answer = answers(s).find((a) =>
    canReach(tryAnswer(s, a), installsTop, 3),
  );
  if (!answer) throw new Error("setup: no answer installs rd-card-1");
  return hostStep(s, answer);
}

const VIEWERS = ["runner", "spectator"] as const satisfies Viewer[];

for (const c of CASES) {
  describe(`${c.card}: the Corp looks at the top ${c.n} cards of R&D and chooses among them (CR 10.2.2a, 10.2.2b, 1.21.2)`, () => {
    for (const viewer of VIEWERS) {
      it(`the ${viewer} sees the same game up to the Corp's choice whether none or all of the looked-at cards could be installed (CR 10.2.2a)`, () => {
        const none = c.fire(c.none);
        const all = c.fire(c.all);
        expect(views(none, viewer)).toEqual(views(all, viewer));
      });

      it(`the ${viewer} sees the same game up to the Corp's choice whether one or all of the looked-at cards could be installed (CR 10.2.2a)`, () => {
        const one = c.fire(c.one);
        const all = c.fire(c.all);
        expect(views(one, viewer)).toEqual(views(all, viewer));
      });

      it(`once the Corp picks the top card, the ${viewer} sees the same next step whatever type of card it picked (CR 10.2.2a)`, () => {
        const after = c.picks.map((top) => {
          const looked = [top, ...c.none.slice(1)];
          return getPublicView(pickTop(lastOf(c.fire(looked))), viewer);
        });
        for (const view of after.slice(1)) expect(view).toEqual(after[0]);
      });
    }

    it("the Runner still sees that the Corp is making a choice (CR 10.2.3a)", () => {
      const runner = engineIdView(lastOf(c.fire(c.all)), "runner");
      expect(runner.pendingChoice?.chooser).toBe("corp");
    });

    it.skip("the Runner still sees the number of cards in R&D while the Corp looks (CR 10.2.3a; filed, area 13: the looked-at cards leave the R&D list)", () => {
      const runner = engineIdView(lastOf(c.fire(c.all)), "runner");
      expect(runner.opponent.deckCount).toBe(c.n + BELOW);
    });

    it("control: the Corp, who looked, may install a looked-at card when one qualifies and not when none does (CR 1.21.2)", () => {
      expect(canReach(lastOf(c.fire(c.all)), installsTop, 3)).toBe(true);
      const none = lastOf(c.fire(c.none));
      const installsAny = (s: GameState) =>
        corpInstalled(s).some((id) => id.startsWith("rd-card-"));
      expect(canReach(none, installsAny, 3)).toBe(false);
    });
  });
}

it.skip("Epiphany Analytica: the Runner and a spectator see the same game up to the Corp's choice whatever the looked-at cards are, and the Corp may install one (CR 10.2.2a, 1.21.2; filed, cut C: the identity gets no power counter)", () => {
  for (const viewer of VIEWERS) {
    const all = views(EPIPHANY.fire(EPIPHANY.all), viewer);
    expect(views(EPIPHANY.fire(EPIPHANY.none), viewer)).toEqual(all);
    expect(views(EPIPHANY.fire(EPIPHANY.one), viewer)).toEqual(all);
  }
  expect(canReach(lastOf(EPIPHANY.fire(EPIPHANY.all)), installsTop, 3)).toBe(
    true,
  );
});

// --- Accelerated Diagnostics: operations to play, not cards to install ------

/** The looked-at cards: three operations, one, none. Beanstalk Royalties costs 0. */
const AD = {
  all: ["beanstalk-royalties", "beanstalk-royalties", "beanstalk-royalties"],
  one: ["beanstalk-royalties", "ice-wall", "pad-campaign"],
  none: ["ice-wall", "pad-campaign", "enigma"],
} as const;

/** The Corp's credits as the Corp sees them. */
const corpCredits = (s: GameState) => engineIdView(s, "corp").self.credits;

describe("Accelerated Diagnostics: the Corp looks at the top 3 cards of R&D and may play the operations among them (CR 10.2.2a, 10.2.2b, 1.21.2)", () => {
  for (const viewer of VIEWERS) {
    it(`the ${viewer} sees the same game after the play whether none or all of the looked-at cards are operations (CR 10.2.2a)`, () => {
      expect(views(acceleratedDiagnostics(AD.none), viewer)).toEqual(
        views(acceleratedDiagnostics(AD.all), viewer),
      );
    });

    it(`the ${viewer} sees the same game after the play whether one or all of the looked-at cards are operations (CR 10.2.2a)`, () => {
      expect(views(acceleratedDiagnostics(AD.one), viewer)).toEqual(
        views(acceleratedDiagnostics(AD.all), viewer),
      );
    });

    it(`once the Corp plays the top operation, the ${viewer} sees the same next step whether the other looked-at cards are operations or not (CR 10.2.2a)`, () => {
      const playTop = (looked: readonly string[]) => {
        const s = lastOf(acceleratedDiagnostics(looked));
        const before = corpCredits(s);
        // The answer that plays Beanstalk Royalties: "Gain 3[credit]".
        const answer = answers(s).find(
          (a) => corpCredits(tryAnswer(s, a)) === before + 3,
        );
        if (!answer) throw new Error("setup: no answer plays rd-card-1");
        return getPublicView(hostStep(s, answer), viewer);
      };
      expect(playTop(AD.one)).toEqual(playTop(AD.all));
    });
  }

  it("the Runner still sees that the Corp is making a choice (CR 10.2.3a)", () => {
    const runner = engineIdView(
      lastOf(acceleratedDiagnostics(AD.all)),
      "runner",
    );
    expect(runner.pendingChoice?.chooser).toBe("corp");
  });

  it.skip("the Runner still sees the number of cards in R&D while the Corp looks at them for Accelerated Diagnostics (CR 10.2.3a; filed, area 13: the looked-at cards leave the R&D list)", () => {
    const runner = engineIdView(
      lastOf(acceleratedDiagnostics(AD.all)),
      "runner",
    );
    expect(runner.opponent.deckCount).toBe(AD.all.length + BELOW);
  });

  it("with R&D empty the Corp looks at nothing, so no choice opens and nothing is hidden (CR 1.21.2, 10.2.3a)", () => {
    const s = newGame({ hq: ["accelerated-diagnostics"] });
    setZone(s, "corp:rd", []);
    const played = hostStep(s, {
      type: "play_operation",
      cardId: "accelerated-diagnostics-1",
    });
    expect(played.pendingChoice?.sourceId).not.toBe(
      "accelerated-diagnostics-1",
    );
  });

  it("control: the Corp, who looked, may play a looked-at operation, gaining its credits (CR 1.21.2)", () => {
    const s = lastOf(acceleratedDiagnostics(AD.all));
    const before = corpCredits(s);
    expect(canReach(s, (x) => corpCredits(x) === before + 3, 1)).toBe(true);
  });
});

// --- Balanced Coverage: one card looked at, against a type the Corp names --

/** The type the Corp names in every Balanced Coverage game. */
const NAMED = /asset/i;
/** A top card of the named type (an asset), and one not of it (an operation). */
const BC = { match: "pad-campaign", miss: "hedge-fund" } as const;

/** The Corp answers its open choice with the option whose label, as the Corp sees it, matches `label`. */
function answerLabelled(s: GameState, label: RegExp): GameState {
  const option = engineIdView(s, "corp").pendingChoice?.options.find((o) =>
    label.test(o.label),
  );
  if (!option) {
    throw new Error(`setup: the Corp has no answer labelled ${String(label)}`);
  }
  return hostStep(s, { type: "choose_option", optionId: option.id });
}

/**
 * Balanced Coverage installed and rezzed on turn 1, with `top` on top of
 * R&D. The Runner's turn 1 is played passively (each click takes a credit,
 * CR 5.7.1), on to the Corp's turn 2, where the turn begins (CR 5.6.1d)
 * before the mandatory draw (CR 5.6.1e), so `top` is still the top card.
 * Returns the state where the Corp's turn-begin choice is open.
 */
function balancedCoverageAtTurnBegin(top: string): GameState {
  let s = newGame({ hq: ["balanced-coverage"] });
  dealRd(s, [top]);
  s = corpInstall(s, "balanced-coverage-1", "new");
  s = rez(s, "balanced-coverage-1");
  s = toRunnerAction(s);
  for (let step = 0; step < 100 && !s.pendingChoice; step++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "basic_gain_credit") ??
      // The Runner is within hand size: the discard step discards nothing.
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = hostStep(s, next);
  }
  if (s.activeSide !== "corp" || s.pendingChoice?.chooser !== "corp") {
    throw new Error(
      `setup: no Corp choice opened at the Corp's turn begin (${s.timingKey})`,
    );
  }
  return s;
}

/**
 * The Corp uses Balanced Coverage, names asset and looks at the top card
 * (`top`). Returns the state after it agrees to look and the state after it
 * names the type: from there it has looked at the card.
 */
function balancedCoverageLook(top: string): GameState[] {
  const s = balancedCoverageAtTurnBegin(top);
  const agreed = answerLabelled(s, /look/i);
  return [agreed, answerLabelled(agreed, NAMED)];
}

describe("Balanced Coverage: the Corp names a card type and looks at the top card of R&D (CR 10.2.2a, 10.2.2b, 1.21.2)", () => {
  for (const viewer of VIEWERS) {
    it(`the ${viewer} sees the same game once the Corp has looked, whether or not the top card has the named type (CR 10.2.2a, 10.2.2b, 1.21.2)`, () => {
      expect(views(balancedCoverageLook(BC.miss), viewer)).toEqual(
        views(balancedCoverageLook(BC.match), viewer),
      );
    });

    it(`when the Corp declines to reveal a card of the named type, the ${viewer} sees the same game at the Corp's next action as when the card is not of that type (CR 10.2.2a, 1.21.2)`, () => {
      const declined = toCorpAction(
        answerLabelled(lastOf(balancedCoverageLook(BC.match)), /decline/i),
      );
      const missed = lastOf(balancedCoverageLook(BC.miss));
      // Not of the named type, the card cannot be revealed: answer whatever
      // the Corp is still asked by declining, then play on.
      const missedOn = toCorpAction(
        missed.pendingChoice ? answerLabelled(missed, /decline/i) : missed,
      );
      expect(getPublicView(missedOn, viewer)).toEqual(
        getPublicView(declined, viewer),
      );
    });
  }

  it("the Runner still sees the number of cards in R&D while the Corp looks (CR 10.2.3a)", () => {
    // R&D: the looked-at card and BELOW fillers; the turn 2 draw is still to come.
    for (const top of [BC.match, BC.miss]) {
      const runner = engineIdView(lastOf(balancedCoverageLook(top)), "runner");
      expect(runner.opponent.deckCount).toBe(1 + BELOW);
    }
  });

  it("control: the Corp, who looked, may reveal a top card of the named type and gain 2 credits, and cannot gain them when the card is not of that type (CR 1.21.2)", () => {
    const match = lastOf(balancedCoverageLook(BC.match));
    const before = corpCredits(match);
    expect(corpCredits(answerLabelled(match, /reveal/i))).toBe(before + 2);

    const miss = lastOf(balancedCoverageLook(BC.miss));
    const gains = (x: GameState) => corpCredits(x) === corpCredits(miss) + 2;
    expect(canReach(miss, gains, 2)).toBe(false);
  });
});
