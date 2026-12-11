/**
 * Facedown cards in Archives and facedown cards hosted without being
 * installed: a seat that may not see them gets the same view whichever
 * cards they are.
 *
 * CR 10.2.2a: hidden information "includes facedown cards in play or in
 * Archives, cards in HQ or R&D, cards in the Runner's grip or stack".
 * CR 1.21.1: "Facedown cards are oriented so that the face containing the
 * card's information is not visible." CR 10.2.3a: open information is what
 * is "available to both players"; a spectator sees that and no more.
 * CR 1.13.7d: "Cards hosted facedown without being installed must be kept
 * in distinct groups according to their host. Cards within such a group
 * are not ordered and can be freely arranged by their controller."
 *
 * Bookmark: "[click]: Host up to 3 cards from your grip facedown on this
 * hardware (you may look at these cards at any time)."
 * Glenn Station: "[click]: Host a card from HQ facedown on Glenn Station."
 * Hostile Takeover: "When you score this agenda, gain 7[credit] and take 1
 * bad publicity." Hedge Fund: "Gain 9[credit]."
 *
 * Form: games that differ only in the definition of hidden cards, each
 * given the same id in every game. The game is set up by legal moves and
 * stepped with `applyAction` on actions `legalActions` lists; each seat's
 * whole `getPublicView` is recorded at every stop and compared across the
 * games.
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
  installAndScore,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.7");
});

/** Picks the next action, or undefined to take the passive step. */
type Pick = (s: GameState, legal: readonly Action[]) => Action | undefined;

const chooseOption = (
  legal: readonly Action[],
  match: (id: string) => boolean,
): Action | undefined =>
  legal.find((a) => a.type === "choose_option" && match(a.optionId));

/**
 * Step the game from `start` until `stop` holds, recording each viewer's
 * view at every stop (the first at `start`). `pick` chooses first; else
 * the passive step: a click takes a credit, the discard to hand size is
 * taken, every window is passed. A choice `pick` does not answer throws.
 */
function walk(
  start: GameState,
  viewers: readonly Viewer[],
  stop: (s: GameState) => boolean,
  pick: Pick = () => undefined,
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(viewers.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of viewers) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  record(s);
  for (let i = 0; i < 200; i++) {
    if (stop(s)) return { views, end: s };
    const legal = legalActions(s);
    const next =
      pick(s, legal) ??
      (s.pendingChoice
        ? undefined
        : (legal.find((a) => a.type === "basic_gain_credit") ??
          legal.find((a) => a.type === "discard_to_hand_size") ??
          legal.find((a) => a.type === "pass_window")));
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => JSON.stringify(a)).join(", ")})`,
      );
    }
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(`${next.type}: ${r.error}`);
    s = r.state;
    record(s);
  }
  throw new Error(`the stop was not reached (at ${s.timingKey})`);
}

/** At each stop: the step, who the game waits on, and how many options. */
const stops = (views: readonly PublicView[]) =>
  views.map(
    (v) =>
      `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"} (${v.pendingChoice?.options.length ?? 0} options)`,
  );

function expectSameViews(
  a: Map<Viewer, PublicView[]>,
  b: Map<Viewer, PublicView[]>,
  viewers: readonly Viewer[],
): void {
  for (const viewer of viewers) {
    const x = a.get(viewer)!;
    const y = b.get(viewer)!;
    expect(stops(x), `${viewer}: the stops`).toEqual(stops(y));
    expect(x, `${viewer}: the views`).toEqual(y);
  }
}

// ---------------------------------------------------------------------------
// Item 1 and 7: facedown cards discarded from HQ to Archives.
// ---------------------------------------------------------------------------

/** Cards the Corp keeps in HQ, the same in every game. */
const FILLERS = [
  "beanstalk-royalties",
  "pad-campaign",
  "adonis-campaign",
  "restructure",
  "enigma",
] as const;

/**
 * The Corp's first action of turn 1, HQ holding the fillers and then one
 * card per entry of `hidden` (ids `hidden-1`, `hidden-2`, ...), last.
 */
function corpHandWithHidden(hidden: readonly string[]): GameState {
  const s = newGame({ hq: FILLERS });
  const ids = hidden.map((defId, i) => {
    const id = `hidden-${i + 1}`;
    putCard(s, defId, "corp:hq", { id });
    return id;
  });
  // HQ holds exactly these cards (newGame's drawn default card is removed),
  // so the end-of-turn discard takes the hidden cards (CR 5.5.2a).
  setZone(s, "corp:hq", [...FILLERS.map((f) => `${f}-1`), ...ids]);
  return s;
}

/** The Corp discards the hidden cards, the one with the highest number first. */
const discardHiddenFirst: Pick = (s, legal) => {
  const choice = s.pendingChoice;
  if (!choice || !s.timingKey.startsWith("corp.discard")) return undefined;
  for (const id of ["hidden-2", "hidden-1", ...[...s.corp.hand].reverse()]) {
    const found = chooseOption(legal, (o) => o === `choose-card:${id}`);
    if (found) return found;
  }
  return undefined;
};

/** The turn-begin step's "continue", or the Corp's discard. */
const corpTurnPicks: Pick = (s, legal) =>
  discardHiddenFirst(s, legal) ??
  (s.pendingChoice ? chooseOption(legal, (o) => o === "continue") : undefined);

describe("Facedown cards in Archives: the Runner and a spectator see the same thing whichever cards they are (CR 10.2.2a, 10.2.3a)", () => {
  const viewers = ["runner", "spectator"] as const;
  /** From the Corp's first action to the Runner's second turn. */
  const atRunnerTurn2 = (s: GameState) =>
    s.turnNumber >= 2 &&
    s.activeSide === "runner" &&
    s.timingKey === "runner.takeAction" &&
    !s.pendingChoice;

  it("control: the Corp's discards put both hidden cards in Archives facedown, and a later discard adds a third card (CR 5.5.2a)", () => {
    const start = corpHandWithHidden(["hostile-takeover", "hedge-fund"]);
    const { end } = walk(start, viewers, atRunnerTurn2, corpTurnPicks);
    expect(end.corp.discardPile).toContain("hidden-1");
    expect(end.corp.discardPile).toContain("hidden-2");
    expect(end.corp.discardPile).toHaveLength(3);
    expect(end.cards["hidden-1"]?.faceup).toBe(false);
    expect(end.cards["hidden-2"]?.faceup).toBe(false);
  });

  it("the Runner and a spectator get the same views at every stop, from the discards into Archives through a later discard, whether Archives holds Hostile Takeover then Hedge Fund or Hedge Fund then Hostile Takeover (CR 10.2.2a)", () => {
    const a = walk(
      corpHandWithHidden(["hostile-takeover", "hedge-fund"]),
      viewers,
      atRunnerTurn2,
      corpTurnPicks,
    );
    const b = walk(
      corpHandWithHidden(["hedge-fund", "hostile-takeover"]),
      viewers,
      atRunnerTurn2,
      corpTurnPicks,
    );
    expectSameViews(a.views, b.views, viewers);
  });
});

describe("A facedown Hostile Takeover in Archives: the Runner and a spectator see the same start of the Corp's turn as with a facedown Hedge Fund there (CR 10.2.2a, 10.2.3a)", () => {
  const viewers = ["runner", "spectator"] as const;
  /** The Runner's first action, with `defId` discarded facedown to Archives. */
  function build(defId: string): GameState {
    const s = toRunnerAction(corpHandWithHidden([defId]));
    if (s.cards["hidden-1"]?.zone !== "corp:archives") {
      throw new Error(`setup: hidden-1 is in ${s.cards["hidden-1"]?.zone}`);
    }
    return s;
  }
  /** Right after the Corp's first click of turn 2. */
  const afterCorpFirstClick = (s: GameState) =>
    s.activeSide === "corp" && s.turnNumber >= 2 && s.corp.clicks === 2;

  it("control: the Corp's end-of-turn discard put Hostile Takeover in Archives facedown, and the Corp takes its first click of the next turn (CR 5.5.2a)", () => {
    const start = build("hostile-takeover");
    expect(start.cards["hidden-1"]?.faceup).toBe(false);
    const before = snapshot(start);
    const { end } = walk(start, viewers, afterCorpFirstClick, corpTurnPicks);
    expectStateDelta(before, end, { "corp.clicks": 2 });
    expect(end.cards["hidden-1"]?.zone).toBe("corp:archives");
  });

  it("the Runner and a spectator get the same views, no pending Corp choice in one game and not the other and the same option counts, at every stop from the Runner's turn through the start of the Corp's turn to its first click (CR 10.2.2a)", () => {
    const takeover = walk(
      build("hostile-takeover"),
      viewers,
      afterCorpFirstClick,
      corpTurnPicks,
    );
    const hedge = walk(
      build("hedge-fund"),
      viewers,
      afterCorpFirstClick,
      corpTurnPicks,
    );
    expectSameViews(takeover.views, hedge.views, viewers);
  });
});

// ---------------------------------------------------------------------------
// Item 2: cards hosted facedown without being installed.
// ---------------------------------------------------------------------------

/** The Runner's first action, with Bookmark and two hidden cards in the grip. */
function bookmarkGame(hidden: readonly [string, string]): GameState {
  const s = newGame({ grip: ["bookmark"] });
  putCard(s, hidden[0], "runner:grip", { id: "hidden-1" });
  putCard(s, hidden[1], "runner:grip", { id: "hidden-2" });
  return runnerInstall(toRunnerAction(s), "bookmark-1");
}

/** The Runner hosts both hidden cards on Bookmark, then is done hosting. */
const hostOnBookmark: Pick = (s, legal) => {
  if (!s.pendingChoice) {
    return s.cards["hidden-1"]?.zone === "runner:grip"
      ? legal.find(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === "bookmark-1" &&
            a.abilityId === "bookmark-host",
        )
      : undefined;
  }
  return (
    chooseOption(legal, (o) => o === "bookmark-host:hidden-1") ??
    chooseOption(legal, (o) => o === "bookmark-host:hidden-2") ??
    chooseOption(legal, (o) => o === "bookmark-done")
  );
};

/** The Corp's next action. */
const atCorpAction = (s: GameState) =>
  s.activeSide === "corp" &&
  s.timingKey === "corp.takeAction" &&
  !s.pendingChoice;

describe("Cards hosted facedown on Bookmark: only the Runner, their controller, may tell which cards they are (CR 1.13.7d, 10.2.2a)", () => {
  const viewers = ["corp", "spectator"] as const;

  it("control: Bookmark hosts both cards from the grip facedown (printed text)", () => {
    const start = bookmarkGame(["sure-gamble", "diesel"]);
    const before = snapshot(start);
    const { end } = walk(start, viewers, atCorpAction, hostOnBookmark);
    expectStateDelta(before, end, {
      "cards.hidden-1.zone": { from: "runner:grip", to: "hosted:bookmark-1" },
      "cards.hidden-2.zone": { from: "runner:grip", to: "hosted:bookmark-1" },
    });
    expect(end.cards["hidden-1"]?.faceup).toBe(false);
    expect(end.cards["hidden-2"]?.faceup).toBe(false);
  });

  it("the Corp and a spectator get the same views at every stop, from the hosting to the Corp's next action, whether Bookmark hosts Sure Gamble and Diesel or Diesel and Easy Mark (CR 10.2.2a, 1.13.7d)", () => {
    const a = walk(
      bookmarkGame(["sure-gamble", "diesel"]),
      viewers,
      atCorpAction,
      hostOnBookmark,
    );
    const b = walk(
      bookmarkGame(["diesel", "easy-mark"]),
      viewers,
      atCorpAction,
      hostOnBookmark,
    );
    expectSameViews(a.views, b.views, viewers);
  });

  it.skip("the Runner's own view holds the cards hosted on Bookmark, since they may look at them at any time (Bookmark's printed text, CR 1.21.2; filed, cut C: no seat's view lists cards hosted on a Runner card; seat-view-checker: no leak)", () => {
    const { end } = walk(
      bookmarkGame(["sure-gamble", "diesel"]),
      ["runner"],
      atCorpAction,
      hostOnBookmark,
    );
    // engineIdView names each card the view holds by its engine id, so a
    // card the Runner's view holds appears as `hidden-1` / `hidden-2`.
    const runnerView = JSON.stringify(engineIdView(end, "runner"));
    expect(runnerView, "the Runner's view holds hidden-1").toContain(
      '"hidden-1"',
    );
    expect(runnerView, "the Runner's view holds hidden-2").toContain(
      '"hidden-2"',
    );
  });
});

describe("A card hosted facedown on Glenn Station: the Runner and a spectator may not tell which card it is (CR 1.13.7d, 10.2.2a, 10.2.3a)", () => {
  const viewers = ["runner", "spectator"] as const;

  /** The Corp's action after scoring Glenn Station, `defId` in HQ. */
  function glennGame(defId: string): GameState {
    const s = newGame({ hq: ["glenn-station"] });
    putCard(s, defId, "corp:hq", { id: "hidden-1" });
    let t = installAndScore(s, "glenn-station-1");
    // The Corp declines its identity's "when scored" offer, if it is open.
    if (t.pendingChoice?.options.some((o) => o.id === "decline")) {
      t = act(t, { type: "choose_option", optionId: "decline" });
    }
    return t;
  }

  /** The Corp hosts the hidden card on Glenn Station, once. */
  const hostOnGlenn: Pick = (s, legal) => {
    if (s.pendingChoice) {
      return chooseOption(legal, (o) => o === "glenn-host:hidden-1");
    }
    return s.cards["hidden-1"]?.zone === "corp:hq"
      ? legal.find(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === "glenn-station-1" &&
            a.abilityId === "glenn-host",
        )
      : undefined;
  };

  const atRunnerAction = (s: GameState) =>
    s.activeSide === "runner" &&
    s.timingKey === "runner.takeAction" &&
    !s.pendingChoice;

  it("control: Glenn Station hosts the card from HQ facedown (printed text)", () => {
    const start = glennGame("hostile-takeover");
    const before = snapshot(start);
    const { end } = walk(start, viewers, atRunnerAction, hostOnGlenn);
    expectStateDelta(before, end, {
      "cards.hidden-1.zone": {
        from: "corp:hq",
        to: "hosted:glenn-station-1",
      },
    });
    expect(end.cards["hidden-1"]?.faceup).toBe(false);
  });

  it("the Runner and a spectator get the same views at every stop, from the hosting to the Runner's next action, whether Glenn Station hosts Hostile Takeover or Hedge Fund (CR 10.2.2a)", () => {
    const a = walk(
      glennGame("hostile-takeover"),
      viewers,
      atRunnerAction,
      hostOnGlenn,
    );
    const b = walk(
      glennGame("hedge-fund"),
      viewers,
      atRunnerAction,
      hostOnGlenn,
    );
    expectSameViews(a.views, b.views, viewers);
  });
});
