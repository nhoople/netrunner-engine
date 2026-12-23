/**
 * Placing advancement counters on "a card you can advance" while a facedown
 * card is installed: the Runner and a spectator do not learn what the
 * facedown card is from the choice the Corp gets.
 *
 * CR 10.2.2a: hidden information includes "facedown cards in play".
 * CR 10.2.2b: "A player cannot learn hidden information without the aid of
 * a game effect, rule, or another player verbally communicating the
 * information." CR 1.18.3: "Agendas can always be advanced. If a card other
 * than an agenda says that it 'can be advanced' or that 'you can advance'
 * that card, the card can be advanced even while it is unrezzed." CR 1.15.2:
 * the player resolving an instruction chooses its targets. CR 1.2.4: "as
 * much of that instruction as possible is carried out. Any parts of the
 * instruction that are not possible to carry out are ignored."
 *
 * Whether a facedown card can be advanced depends on what it is (an agenda,
 * Ice Wall: "You can advance this ice", against PAD Campaign or Enigma,
 * which say neither). So the choice the Corp gets, its options and its
 * labels must look the same to the Runner and a spectator whatever the
 * facedown card is, up to the moment a counter is actually placed (the
 * counters on a card are open information).
 *
 * Form: for each card, two games that differ only in the definition of the
 * facedown card (`hidden-card` in both), set up by legal moves and stepped
 * with `applyAction` on actions `legalActions` lists. Each seat's whole
 * `getPublicView` is recorded at every stop from the event to the next
 * action and compared across the games, up to the first stop where a card
 * holds a counter it did not hold before. The public view carries no text
 * log: what a seat sees of the game's record is its `reveals` and `looks`,
 * which are part of the compared view.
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
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const VIEWERS = ["runner", "spectator"] as const;

/** A facedown card in a root: an agenda (CR 1.18.3) or an asset that says nothing about advancing. */
const ROOT_PAIR = {
  advanceable: "hostile-takeover",
  notAdvanceable: "pad-campaign",
} as const;
/** A facedown piece of ice: Ice Wall ("You can advance this ice") or Enigma. */
const ICE_PAIR = { advanceable: "ice-wall", notAdvanceable: "enigma" } as const;

interface Scenario {
  /** The card whose ability places the counters. */
  source: string;
  /**
   * The game just before the event, with `hiddenDef` installed facedown as
   * `hidden-card`.
   */
  build: (hiddenDef: string) => GameState;
  /** The action that fires the event, when one does (a run, a click ability). */
  fire?: (s: GameState) => Action;
  /** Ice the Corp rezzes when the Runner approaches it. */
  rezOnApproach?: string;
  /** Where the walk ends: the next action of this side. */
  endAt: "corp" | "runner";
}

const atEnd = (s: GameState, side: "corp" | "runner") =>
  s.timingKey === `${side}.takeAction` && !s.run && !s.pendingChoice;

/** Advancement counters on every card, by id. */
function counters(s: GameState): Record<string, number> {
  return Object.fromEntries(
    Object.values(s.cards).map((c) => [c.id, c.advancementCounters ?? 0]),
  );
}

/**
 * The answer to an open choice: the option naming the facedown card when
 * the chooser is offered one, otherwise the first option that is not a
 * decline (as the chooser sees it), otherwise the first.
 */
function answer(s: GameState): string {
  const choice = s.pendingChoice!;
  const options = choice.options;
  return (
    options.find((o) => o.id.includes(HIDDEN))?.id ??
    options.find((o) => !/decline/i.test(o.label))?.id ??
    options[0]!.id
  );
}

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

interface Walk {
  views: Map<Viewer, PublicView[]>;
  states: GameState[];
  end: GameState;
}

/**
 * From `start`, fire the event and play on to `sc.endAt`'s next action:
 * choices answered with `answer`, the Runner accessing what the breach
 * offers and taking credits with its clicks, `sc.rezOnApproach` rezzed when
 * offered, every other window passed. Records each viewer's view and the
 * state at every stop. With `stopAt`, returns at the first stop it holds
 * (after the event has fired).
 */
function walk(
  start: GameState,
  sc: Scenario,
  stopAt?: (s: GameState) => boolean,
): Walk {
  const views = new Map<Viewer, PublicView[]>(VIEWERS.map((v) => [v, []]));
  const states: GameState[] = [];
  const record = (s: GameState) => {
    for (const v of VIEWERS) views.get(v)!.push(getPublicView(s, v));
    states.push(s);
  };
  let s = start;
  record(s);
  if (sc.fire) {
    s = step(s, sc.fire(s));
    record(s);
  }
  for (let i = 0; i < 300; i++) {
    if (stopAt?.(s)) return { views, states, end: s };
    if (i > 0 || sc.fire) {
      if (atEnd(s, sc.endAt)) return { views, states, end: s };
    }
    const legal = legalActions(s);
    const of = (type: Action["type"]) => legal.find((a) => a.type === type);
    let next: Action | undefined;
    if (s.pendingChoice) {
      const id = answer(s);
      next = legal.find((a) => a.type === "choose_option" && a.optionId === id);
    } else {
      next =
        legal.find(
          (a) => a.type === "rez_ice" && a.cardId === sc.rezOnApproach,
        ) ??
        of("access_card") ??
        of("finish_access") ??
        of("finish_breach") ??
        of("continue_run") ??
        (s.activeSide === "runner" ? of("basic_gain_credit") : undefined) ??
        of("discard_to_hand_size") ??
        of("pass_window");
    }
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    s = step(s, next);
    record(s);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

/** At each stop: the step, who the game waits on, and the options the viewer sees. */
const stops = (views: readonly PublicView[]) =>
  views.map(
    (v) =>
      `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"} (${(v.pendingChoice?.options ?? []).map((o) => `${o.id}=${o.label}`).join("; ")})`,
  );

/** The first stop at which some card holds a counter it did not hold at the start, or the walk's length. */
function firstPlacement(w: Walk): number {
  const before = counters(w.states[0]!);
  const at = w.states.findIndex((s) =>
    Object.entries(counters(s)).some(([id, n]) => n > (before[id] ?? 0)),
  );
  return at < 0 ? w.states.length : at;
}

/**
 * The two games' views, stop by stop, are the same for each viewer up to
 * the first stop where either game has placed a counter.
 */
function expectSameViewsUntilPlaced(
  sc: Scenario,
  pair: typeof ROOT_PAIR | typeof ICE_PAIR,
) {
  const a = walk(sc.build(pair.advanceable), sc);
  const b = walk(sc.build(pair.notAdvanceable), sc);
  const n = Math.min(firstPlacement(a), firstPlacement(b));
  for (const viewer of VIEWERS) {
    const x = a.views.get(viewer)!.slice(0, n);
    const y = b.views.get(viewer)!.slice(0, n);
    expect(
      stops(y),
      `${viewer}: the stops with ${pair.notAdvanceable} facedown, against ${pair.advanceable}`,
    ).toEqual(stops(x));
    expect(y, `${viewer}: the views`).toEqual(x);
  }
}

/** A Corp card installed facedown: in a new remote, or protecting HQ for ice. */
function installHidden(s: GameState, hiddenDef: string): GameState {
  putCard(s, hiddenDef, "corp:hq", { id: HIDDEN });
  const isIce =
    hiddenDef === ICE_PAIR.advanceable || hiddenDef === ICE_PAIR.notAdvanceable;
  return corpInstall(s, HIDDEN, isIce ? { ice: "hq" } : "new");
}

/**
 * Space Camp: "When the Runner accesses this asset, you may place 1
 * advancement counter on an installed card you can advance." Installed
 * facedown in a remote on the Corp's first turn with the facedown card; the
 * Runner runs Space Camp's server on its first turn and accesses it.
 */
const SPACE_CAMP: Scenario = {
  source: "space-camp-1",
  build(hiddenDef) {
    let s = newGame({ hq: ["space-camp"] });
    s = corpInstall(s, "space-camp-1", "new");
    s = installHidden(s, hiddenDef);
    return toRunnerAction(endTurn(s));
  },
  fire: (s) => ({
    type: "basic_run",
    serverId: serverOf(s, "space-camp-1"),
  }),
  endAt: "runner",
};

/**
 * Puppet Master: "Whenever the Runner makes a successful run, you may place
 * 1 advancement token on a card that can be advanced." Scored by the Corp
 * (installed, advanced to 5 and scored over its turns), then the facedown
 * card is installed; the Runner makes a successful run on Archives.
 */
const PUPPET_MASTER: Scenario = {
  source: "puppet-master-1",
  build(hiddenDef) {
    let s = newGame({ hq: ["puppet-master"] });
    s = installAndScore(s, "puppet-master-1");
    // The default test identity offers to add a card from Archives to HQ
    // when an agenda is scored; the Corp declines.
    if (s.pendingChoice)
      s = act(s, { type: "choose_option", optionId: "decline" });
    s = installHidden(toCorpAction(s), hiddenDef);
    return toRunnerAction(endTurn(s));
  },
  fire: () => ({ type: "basic_run", serverId: "archives" }),
  endAt: "runner",
};

/**
 * Early Premiere: "When your turn begins, you may pay 1[credit]. If you do,
 * place 1 advancement counter on a card you can advance in the root of a
 * server." Installed and rezzed (rez cost 0) on the Corp's first turn with
 * the facedown card in another remote; the walk runs from the Runner's
 * first action to the Corp's next action.
 */
const EARLY_PREMIERE: Scenario = {
  source: "early-premiere-1",
  build(hiddenDef) {
    let s = newGame({ hq: ["early-premiere"] });
    s = corpInstall(s, "early-premiere-1", "new");
    s = rez(s, "early-premiere-1");
    s = installHidden(s, hiddenDef);
    return toRunnerAction(endTurn(s));
  },
  endAt: "corp",
};

/**
 * Herald: "[subroutine] You may pay up to 2[credit] to place that many
 * advancement counters on 1 installed card you can advance." Installed
 * protecting HQ on the Corp's first turn with the facedown card in a
 * remote; the Runner runs HQ, the Corp rezzes Herald on approach, and the
 * Runner breaks nothing.
 */
const HERALD: Scenario = {
  source: "herald-1",
  build(hiddenDef) {
    let s = newGame({ hq: ["herald"] });
    s = corpInstall(s, "herald-1", { ice: "hq" });
    s = installHidden(s, hiddenDef);
    return toRunnerAction(endTurn(s));
  },
  fire: () => ({ type: "basic_run", serverId: "hq" }),
  rezOnApproach: "herald-1",
  endAt: "runner",
};

/**
 * Builder: "[subroutine] Place 1 advancement token on a piece of ice
 * protecting this server that can be advanced." (twice). The facedown ice
 * is installed protecting HQ first, then Builder outermost; the Runner runs
 * HQ, the Corp rezzes Builder on approach, and the Runner breaks nothing.
 */
const BUILDER: Scenario = {
  source: "builder-1",
  build(hiddenDef) {
    let s = newGame({ hq: ["builder"] });
    s = installHidden(s, hiddenDef);
    s = corpInstall(s, "builder-1", { ice: "hq" });
    return toRunnerAction(endTurn(s));
  },
  fire: () => ({ type: "basic_run", serverId: "hq" }),
  rezOnApproach: "builder-1",
  endAt: "runner",
};

/**
 * PAD Factory: "[click]: Place 1 advancement token on a card. You cannot
 * score that card until your next turn begins." Installed and rezzed on the
 * Corp's first turn with the facedown card in another remote; the Corp
 * uses its ability with its first action of turn 2.
 */
const PAD_FACTORY: Scenario = {
  source: "pad-factory-1",
  build(hiddenDef) {
    let s = newGame({ hq: ["pad-factory"] });
    s = corpInstall(s, "pad-factory-1", "new");
    s = rez(s, "pad-factory-1");
    s = installHidden(s, hiddenDef);
    return toCorpAction(endTurn(endTurn(s)));
  },
  fire: (s) => {
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "pad-factory-1",
    );
    if (!use) throw new Error("PAD Factory's ability is not a legal action");
    return use;
  },
  endAt: "corp",
};

/**
 * Jemison Astronautics: "Whenever you forfeit an agenda, place X
 * advancement counters on 1 installed card. X is equal to the agenda point
 * value of the forfeited agenda plus 1." The Corp scores Hostile Takeover,
 * installs the facedown card, and plays Sacrifice ("As an additional cost
 * to play this operation, forfeit 1 agenda.").
 */
const JEMISON: Scenario = {
  source: "jemison-astronautics-sacrifice-audacity-success-1",
  build(hiddenDef) {
    let s = newGame({
      hq: ["hostile-takeover", "sacrifice"],
      corpIdentity: "jemison-astronautics-sacrifice-audacity-success",
    });
    s = installAndScore(s, "hostile-takeover-1");
    return toCorpAction(installHidden(toCorpAction(s), hiddenDef));
  },
  fire: () => ({ type: "play_operation", cardId: "sacrifice-1" }),
  endAt: "corp",
};

describe("placing advancement counters on a card the Corp can advance: the Runner and a spectator see the same choice whatever the facedown card is (CR 10.2.2a, 10.2.2b, 1.18.3)", () => {
  it("the Runner and a spectator see the same Space Camp choice whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(SPACE_CAMP, ROOT_PAIR);
  });

  it("the Runner and a spectator see the same Space Camp choice whether the facedown ice is Ice Wall or Enigma (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(SPACE_CAMP, ICE_PAIR);
  });

  it("the Runner and a spectator see the same Puppet Master choice whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(PUPPET_MASTER, ROOT_PAIR);
  });

  it("the Runner and a spectator see the same Puppet Master choice whether the facedown ice is Ice Wall or Enigma (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(PUPPET_MASTER, ICE_PAIR);
  });

  it("the Runner and a spectator see the same Early Premiere choice whether the facedown card in a root is Hostile Takeover or PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(EARLY_PREMIERE, ROOT_PAIR);
  });

  it("the Runner and a spectator see the same Herald subroutine choice whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(HERALD, ROOT_PAIR);
  });

  it("the Runner and a spectator see the same Builder subroutine choice whether the facedown ice behind it is Ice Wall or Enigma (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(BUILDER, ICE_PAIR);
  });

  it("the Runner and a spectator see the same PAD Factory choice whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(PAD_FACTORY, ROOT_PAIR);
  });

  it("the Runner and a spectator see the same Jemison Astronautics choice whether the facedown card is Hostile Takeover or PAD Campaign (CR 10.2.2a)", () => {
    expectSameViewsUntilPlaced(JEMISON, ROOT_PAIR);
  });
});

/**
 * In the game where no installed card can take the counters, the Corp is
 * still asked, as it is where a facedown card could (CR 10.2.2b), and
 * whatever it picks nothing is placed and the game goes on (CR 1.2.4).
 */
function expectAskedAndNothingPlaced(sc: Scenario, hiddenDef: string) {
  const start = sc.build(hiddenDef);
  const before = counters(start);
  const askedByCard = (s: GameState) => {
    const choice = engineIdView(s, "corp").pendingChoice;
    return choice?.chooser === "corp" && choice.sourceId === sc.source;
  };
  const toChoice = walk(start, sc, askedByCard);
  expect(
    askedByCard(toChoice.end),
    `the Corp is asked to choose for ${sc.source} before the next action (at ${toChoice.end.timingKey})`,
  ).toBe(true);
  const options = toChoice.end.pendingChoice!.options.map((o) => o.id);
  expect(options.length, "the Corp has an option").toBeGreaterThan(0);
  for (const optionId of options) {
    const picked = step(toChoice.end, { type: "choose_option", optionId });
    const { end } = walk(picked, { ...sc, fire: undefined });
    expect(atEnd(end, sc.endAt), `after ${optionId}, the game goes on`).toBe(
      true,
    );
    expect(counters(end), `after ${optionId}, no counter is placed`).toEqual(
      before,
    );
  }
}

describe("when no installed card can take the counters, the Corp is still asked and nothing is placed (CR 10.2.2b, 1.2.4)", () => {
  it("Space Camp: with only PAD Campaign facedown, the Corp is asked, and whatever it picks no counter is placed and the run goes on (CR 10.2.2b, 1.2.4)", () => {
    expectAskedAndNothingPlaced(SPACE_CAMP, ROOT_PAIR.notAdvanceable);
  });

  it("Puppet Master: with only PAD Campaign facedown, the Corp is asked, and whatever it picks no counter is placed and the turn goes on (CR 10.2.2b, 1.2.4)", () => {
    expectAskedAndNothingPlaced(PUPPET_MASTER, ROOT_PAIR.notAdvanceable);
  });

  it("Early Premiere: with only PAD Campaign facedown, the Corp is asked, and whatever it picks no counter is placed and the turn goes on (CR 10.2.2b, 1.2.4)", () => {
    expectAskedAndNothingPlaced(EARLY_PREMIERE, ROOT_PAIR.notAdvanceable);
  });

  it("Herald: with only PAD Campaign facedown, the Corp is asked, and whatever it picks no counter is placed and the run goes on (CR 10.2.2b, 1.2.4)", () => {
    expectAskedAndNothingPlaced(HERALD, ROOT_PAIR.notAdvanceable);
  });

  it("Builder: with only Enigma facedown behind it, the Corp is asked, and whatever it picks no counter is placed and the run goes on (CR 10.2.2b, 1.2.4)", () => {
    expectAskedAndNothingPlaced(BUILDER, ICE_PAIR.notAdvanceable);
  });
});
