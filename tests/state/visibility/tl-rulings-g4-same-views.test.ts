/**
 * TL-rulings, batch G4 (CR 1.21, 4.3, 10.2): games that differ only in
 * hidden cards give a seat that may not see those cards the same views.
 *
 * CR 10.2.2a: "hidden information is any information about the game, game
 * state, or cards unavailable to one or more players. This includes
 * facedown cards in play or in Archives, cards in HQ or R&D, cards in the
 * Runner's grip or stack, etc."
 * CR 10.2.2b: "A player cannot learn hidden information without the aid of
 * a game effect, rule, or another player verbally communicating the
 * information."
 * CR 4.4.6c: "The facedown cards in Archives are visible only to the Corp.
 * The Corp may look through the facedown cards in Archives at any time, but
 * the Runner cannot look at them."
 * CR 10.2.3a: open information is what is "available to both players"; a
 * spectator sees that and no more.
 *
 * Form: each item builds two or three games by legal moves that differ only
 * in the definition of hidden cards, each hidden card given the same id
 * (`hidden-1`, `hidden-2`, ...) in every game. The games are stepped with
 * `applyAction` on actions `legalActions` lists, every seat's
 * `getPublicView` is recorded at each stop, and the views are compared:
 * whether a choice opens, how many options a seat sees, every field.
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
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

// ---------------------------------------------------------------------------
// Stepping and comparing. No shared helper records a seat's views along a
// walk (each visibility test writes its own), so this file does too.
// ---------------------------------------------------------------------------

/** Picks the next action, or undefined to take the passive step. */
type Pick = (s: GameState, legal: readonly Action[]) => Action | undefined;

const option = (
  legal: readonly Action[],
  match: (id: string) => boolean,
): Action | undefined =>
  legal.find((a) => a.type === "choose_option" && match(a.optionId));

/** The turn-begin step's lone "continue", which opens in every game. */
const continueOnly: Pick = (s, legal) =>
  s.pendingChoice?.options.length === 1 &&
  s.pendingChoice.options[0]!.id === "continue"
    ? option(legal, (id) => id === "continue")
    : undefined;

/** An open choice of which of several pending abilities resolves first (CR 9.6.2). */
const orderChoice = (s: GameState) =>
  !!s.pendingChoice &&
  s.pendingChoice.options.every((o) => o.id.startsWith("trigger:"));

/** In an order choice, the Corp resolves the ability of the card titled `title` first. */
const resolveFirst =
  (title: string): Pick =>
  (s, legal) =>
    orderChoice(s)
      ? option(
          legal,
          (id) =>
            s.pendingChoice!.options.find((o) => o.id === id)?.label === title,
        )
      : undefined;

/**
 * At the start of the Corp's turn 2, the Corp is asked a question other
 * than which pending ability goes first, or takes its first action.
 */
const corpTurn2Answer = (s: GameState) =>
  s.turnNumber >= 2 &&
  s.activeSide === "corp" &&
  ((s.pendingChoice?.chooser === "corp" && !orderChoice(s)) ||
    (!s.pendingChoice && s.timingKey === "corp.takeAction"));

/**
 * Step from `start` until `stop` holds, recording each viewer's view at
 * every stop (the first at `start`). `pick` chooses first; else the passive
 * step: a click takes a credit, a run goes on, every window is passed. A
 * choice `pick` does not answer throws.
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
      continueOnly(s, legal) ??
      (s.pendingChoice
        ? undefined
        : (legal.find((a) => a.type === "basic_gain_credit") ??
          legal.find((a) => a.type === "continue_run") ??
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

/**
 * A seat's views along one walk with each card ref (`obj` and 16 hex
 * digits, `src/state/visibility/seatRefs.ts`) renamed `ref-1`, `ref-2`, ...
 * in the order the walk first shows it. A ref is keyed by the host's secret
 * (tests/state/visibility/fx-card-id.test.ts), so two games that put the
 * same card id in different hidden places name it by different refs that
 * no seat can tell apart; what a seat can tell is when a ref it saw before
 * comes back. Renaming keeps that and drops the ref's spelling.
 */
function renameRefs(views: readonly PublicView[]): unknown {
  const names = new Map<string, string>();
  return JSON.parse(
    JSON.stringify(views).replace(/obj[0-9a-f]{16}/g, (ref) => {
      if (!names.has(ref)) names.set(ref, `ref-${names.size + 1}`);
      return names.get(ref)!;
    }),
  );
}

function expectSameViews(
  a: Map<Viewer, PublicView[]>,
  b: Map<Viewer, PublicView[]>,
  viewers: readonly Viewer[],
  what: string,
): void {
  for (const viewer of viewers) {
    const x = a.get(viewer)!;
    const y = b.get(viewer)!;
    expect(stops(y), `${viewer}, ${what}: the stops`).toEqual(stops(x));
    expect(renameRefs(y), `${viewer}, ${what}: the views`).toEqual(
      renameRefs(x),
    );
  }
}

/** The Corp's identity in every game: no ability on scoring or turn begin. */
const CORP_ID = "nbn-making-news";

/** Cards the Corp keeps in HQ, the same in every game (no ice, no agenda). */
const FILLERS = [
  "hedge-fund",
  "beanstalk-royalties",
  "restructure",
  "pad-campaign",
  "adonis-campaign",
] as const;
const fillerIds = FILLERS.map((f) => `${f}-1`);

/**
 * The Corp's first action of turn 1. HQ holds exactly `before` (dealt
 * cards' ids), then one card per entry of `hidden` (ids `hidden-1`, ...),
 * last, so the end-of-turn discard to hand size takes the hidden cards
 * first (CR 5.5.2a, the player's choice).
 */
function corpGame(
  deal: Parameters<typeof newGame>[0],
  before: readonly string[],
  hidden: readonly string[],
): GameState {
  const s = newGame({ corpIdentity: CORP_ID, ...deal });
  const ids = hidden.map((defId, i) => {
    const id = `hidden-${i + 1}`;
    putCard(s, defId, "corp:hq", { id });
    return id;
  });
  setZone(s, "corp:hq", [...before, ...ids]);
  return s;
}

/** Throws unless every hidden card is facedown in Archives. */
function expectHiddenInArchives(s: GameState, count: number): GameState {
  for (let i = 1; i <= count; i++) {
    const card = s.cards[`hidden-${i}`];
    if (card?.zone !== "corp:archives" || card.faceup) {
      throw new Error(
        `setup: hidden-${i} is in ${card?.zone}, faceup ${card?.faceup}`,
      );
    }
  }
  return s;
}

const RUNNER_AND_SPECTATOR = ["runner", "spectator"] as const;

// ---------------------------------------------------------------------------
// G4-1: Nanisivik Grid with a facedown card in Archives.
// ---------------------------------------------------------------------------

/**
 * Nanisivik Grid: "Whenever the Runner approaches this server, you may turn
 * 1 facedown piece of ice in Archives faceup. If you do, resolve 1
 * subroutine on that ice."
 */
describe("G4-1: Nanisivik Grid in the root of HQ, with Ice Wall, Hedge Fund or Enigma facedown in Archives (CR 10.2.2a, 10.2.2b)", () => {
  /** The Runner's first action: Nanisivik Grid rezzed in HQ, `defId` discarded facedown. */
  function build(defId: string): GameState {
    let s = corpGame(
      { hq: [...FILLERS, "nanisivik-grid"] },
      [...fillerIds, "nanisivik-grid-1"],
      [defId],
    );
    s = corpInstall(s, "nanisivik-grid-1", { root: "hq" });
    s = rez(s, "nanisivik-grid-1");
    return expectHiddenInArchives(toRunnerAction(endTurn(s)), 1);
  }
  const runHq: Pick = (s, legal) =>
    !s.run && s.timingKey === "runner.takeAction"
      ? legal.find((a) => a.type === "basic_run" && a.serverId === "hq")
      : undefined;
  /** The Corp is asked a question, or the run reached its success phase. */
  const untilCorpAnswers = (s: GameState) =>
    s.pendingChoice?.chooser === "corp" || s.run?.phase === "success";

  it("control: with Ice Wall facedown in Archives, the Corp is asked on the approach to HQ whether to turn it faceup (Nanisivik Grid's printed text)", () => {
    const { end } = walk(
      build("ice-wall"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      runHq,
    );
    expect(end.pendingChoice?.chooser).toBe("corp");
    expect(legalActions(end).length).toBeGreaterThan(1);
  });

  // TL-rulings finding: the Corp's choice shows the Runner one option per
  // subroutine of the facedown ice (2 for Ice Wall, 3 for Enigma), so the
  // Runner learns how many subroutines it has; owner cut C (area 4 is done),
  // CR 10.2.2a, 10.2.2b.
  it("Ice Wall or Enigma facedown in Archives: the Runner and a spectator get the same views, the number of options in the Corp's choice included, from the run on HQ until the Corp answers (CR 10.2.2a, 10.2.2b)", () => {
    const iceWall = walk(
      build("ice-wall"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      runHq,
    );
    const enigma = walk(
      build("enigma"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      runHq,
    );
    expectSameViews(
      iceWall.views,
      enigma.views,
      RUNNER_AND_SPECTATOR,
      "Enigma",
    );
  });

  // TL-rulings finding: with no facedown ice in Archives the Corp is asked
  // nothing on the approach, so the Runner learns the facedown card is not
  // ice; owner cut C (area 4 is done), CR 10.2.2a, 10.2.2b.
  // The Enigma half also needs the option-count fix filed just above, so
  // the two skips are unskipped together.
  it("Ice Wall, Hedge Fund or Enigma facedown in Archives: the Runner and a spectator get the same views, whether a Corp choice opens included, from the run on HQ until the Corp answers (CR 10.2.2a, 10.2.2b)", () => {
    const iceWall = walk(
      build("ice-wall"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      runHq,
    );
    for (const defId of ["hedge-fund", "enigma"]) {
      const other = walk(
        build(defId),
        RUNNER_AND_SPECTATOR,
        untilCorpAnswers,
        runHq,
      );
      expectSameViews(iceWall.views, other.views, RUNNER_AND_SPECTATOR, defId);
    }
  });
});

// ---------------------------------------------------------------------------
// G4-2: Regenesis with or without a facedown agenda in Archives.
// ---------------------------------------------------------------------------

/**
 * Regenesis: "When you score this agenda, if no Corp cards have been added
 * to Archives this turn, you may reveal 1 facedown agenda in Archives and
 * add it to your score area."
 */
describe("G4-2: Regenesis scored with 2 facedown cards in Archives: one agenda, none, or two (CR 10.2.2a, 10.2.2b, 4.4.6c)", () => {
  /**
   * The Corp's action of turn 2, Regenesis one advancement short of its
   * requirement, the two hidden cards discarded facedown at the end of
   * turn 1. Nothing goes to Archives on turn 2 before the score.
   */
  function build(hidden: readonly [string, string]): GameState {
    let s = corpGame(
      { hq: [...FILLERS, "regenesis"] },
      [...fillerIds, "regenesis-1"],
      hidden,
    );
    s = corpInstall(s, "regenesis-1", "new");
    s = advance(s, "regenesis-1");
    s = advance(s, "regenesis-1");
    s = endTurn(s);
    s = walk(
      s,
      [],
      (x) => x.activeSide === "corp" && x.timingKey === "corp.takeAction",
    ).end;
    s = advance(s, "regenesis-1");
    return expectHiddenInArchives(s, 2);
  }
  const scoreRegenesis: Pick = (s, legal) =>
    s.cards["regenesis-1"]?.zone !== "corp:score" && !s.pendingChoice
      ? legal.find(
          (a) => a.type === "score_agenda" && a.cardId === "regenesis-1",
        )
      : undefined;
  /** After the score: the Corp is asked, or the Corp is back at its action. */
  const untilCorpAnswers = (s: GameState) =>
    s.cards["regenesis-1"]?.zone === "corp:score" &&
    (s.pendingChoice?.chooser === "corp" ||
      (!s.pendingChoice && s.timingKey === "corp.takeAction"));

  it("control: with Hostile Takeover facedown in Archives, the Corp may add it to its score area when Regenesis is scored (Regenesis's printed text)", () => {
    const { end } = walk(
      build(["hostile-takeover", "hedge-fund"]),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      scoreRegenesis,
    );
    expect(end.pendingChoice?.chooser).toBe("corp");
    expect(end.pendingChoice?.sourceId).toBe("regenesis-1");
  });

  // TL-rulings finding: with no agenda facedown in Archives no Regenesis
  // choice opens, so the Runner learns what the facedown cards are not;
  // owner cut C (area 4 is done), CR 10.2.2b, 4.4.6c.
  it("one, no or two facedown agendas among the 2 facedown cards in Archives: the Runner and a spectator get the same views from the score of Regenesis until the Corp answers (CR 10.2.2a, 10.2.2b, 4.4.6c)", () => {
    const one = walk(
      build(["hostile-takeover", "hedge-fund"]),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      scoreRegenesis,
    );
    const games: Array<[string, readonly [string, string]]> = [
      ["no agenda", ["hedge-fund", "beanstalk-royalties"]],
      ["two agendas", ["hostile-takeover", "project-atlas"]],
    ];
    for (const [what, hidden] of games) {
      const other = walk(
        build(hidden),
        RUNNER_AND_SPECTATOR,
        untilCorpAnswers,
        scoreRegenesis,
      );
      expectSameViews(one.views, other.views, RUNNER_AND_SPECTATOR, what);
    }
  });
});

// ---------------------------------------------------------------------------
// G4-7: Kakurenbo installs one of two cards it turned facedown.
// ---------------------------------------------------------------------------

/**
 * Kakurenbo: "Trash any number of cards from HQ. Turn all cards in Archives
 * facedown. You may install 1 card from Archives in the root of a remote
 * server and place 2 advancement counters on it."
 * CR 1.21.1: "Facedown cards are oriented so that the face containing the
 * card's information is not visible."
 */
describe("G4-7: Kakurenbo turns the PAD Campaign the Runner trashed facedown with Hostile Takeover, and installs one of them (CR 4.4.6c, 1.21.1)", () => {
  /**
   * The Corp's action of turn 2: PAD Campaign (`card-a`) was installed,
   * accessed and trashed by the Runner (faceup in Archives); Hostile
   * Takeover (`card-b`) and Kakurenbo are in HQ.
   */
  function build(): GameState {
    let s = newGame({ hq: ["kakurenbo"], corpIdentity: CORP_ID });
    putCard(s, "pad-campaign", "corp:hq", { id: "card-a" });
    putCard(s, "hostile-takeover", "corp:hq", { id: "card-b" });
    s = corpInstall(s, "card-a", "new");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    s = walk(
      s,
      [],
      (x) => !x.run,
      (_x, legal) =>
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "trash_accessed") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach"),
    ).end;
    if (s.cards["card-a"]?.zone !== "corp:archives") {
      throw new Error(`setup: PAD Campaign is in ${s.cards["card-a"]?.zone}`);
    }
    return toCorpAction(endTurn(s));
  }
  /** Play Kakurenbo, trash Hostile Takeover, install `installed` in a new remote. */
  const kakurenbo =
    (installed: "card-a" | "card-b"): Pick =>
    (s, legal) => {
      if (!s.pendingChoice) {
        return s.cards["kakurenbo-1"]?.zone === "corp:hq"
          ? legal.find(
              (a) => a.type === "play_operation" && a.cardId === "kakurenbo-1",
            )
          : undefined;
      }
      return (
        option(legal, (id) => id === "trash-hq:card-b") ??
        option(
          legal,
          (id) => id === "done" && s.cards["card-b"]?.zone !== "corp:hq",
        ) ??
        option(legal, (id) => id === `choose-card:${installed}`) ??
        option(legal, (id) => id.startsWith("install-dest:"))
      );
    };
  const installedOne = (s: GameState) =>
    !s.pendingChoice &&
    ["card-a", "card-b"].some((id) => s.cards[id]?.zone.startsWith("server:"));

  it("control: Kakurenbo installs the card the Corp picks facedown in a new remote with 2 advancement counters, and leaves the other facedown in Archives (Kakurenbo's printed text)", () => {
    for (const [installed, other] of [
      ["card-a", "card-b"],
      ["card-b", "card-a"],
    ] as const) {
      const start = build();
      const before = snapshot(start);
      const { end } = walk(
        start,
        RUNNER_AND_SPECTATOR,
        installedOne,
        kakurenbo(installed),
      );
      expect(end.cards[installed]?.zone).toMatch(/^server:remote-\d+:root$/);
      expect(end.cards[installed]?.faceup).toBe(false);
      expect(end.cards[other]?.zone).toBe("corp:archives");
      expect(end.cards[other]?.faceup).toBe(false);
      expectStateDelta(before, end, {
        [`cards.${installed}.advancementCounters`]: { to: 2 },
      });
    }
  });

  it("after Kakurenbo, the Runner's and spectator's views list no faceup card in Archives, show the installed card with no title or type, and name neither card (CR 4.4.6c, 1.21.1)", () => {
    for (const installed of ["card-a", "card-b"] as const) {
      const { end } = walk(
        build(),
        RUNNER_AND_SPECTATOR,
        installedOne,
        kakurenbo(installed),
      );
      for (const viewer of RUNNER_AND_SPECTATOR) {
        const view = engineIdView(end, viewer);
        const archives =
          viewer === "runner"
            ? view.opponent.discardPileFaceup
            : view.self.discardPile;
        expect(archives, `${viewer}: faceup Archives`).toEqual([]);
        const root = view.servers.flatMap((server) => server.root);
        expect(root, `${viewer}: the installed card`).toEqual([
          expect.objectContaining({ id: installed, title: null, type: null }),
        ]);
        const text = JSON.stringify(view);
        expect(text, `${viewer}: PAD Campaign`).not.toContain("PAD Campaign");
        expect(text, `${viewer}: Hostile Takeover`).not.toContain(
          "Hostile Takeover",
        );
      }
    }
  });

  it("the Runner and a spectator get the same views at every stop from Kakurenbo's play to the install, whether the Corp installs PAD Campaign or Hostile Takeover (CR 4.4.6c, 1.21.1, 10.2.2b)", () => {
    const pad = walk(
      build(),
      RUNNER_AND_SPECTATOR,
      installedOne,
      kakurenbo("card-a"),
    );
    const takeover = walk(
      build(),
      RUNNER_AND_SPECTATOR,
      installedOne,
      kakurenbo("card-b"),
    );
    expectSameViews(
      pad.views,
      takeover.views,
      RUNNER_AND_SPECTATOR,
      "Hostile Takeover installed",
    );
  });
});

// ---------------------------------------------------------------------------
// G4-8: Plutus with a facedown transaction in Archives, or a facedown ice.
// ---------------------------------------------------------------------------

/**
 * Plutus: "As an additional cost to rez this asset, forfeit 1 agenda or
 * reveal and trash 3 cards from HQ. When your turn begins, you may play 1
 * transaction operation from Archives. After it resolves, remove it from
 * the game."
 */
describe("G4-8: Plutus rezzed, with Hedge Fund or Ice Wall facedown in Archives, as the Corp's turn begins (CR 10.2.2b)", () => {
  /** Plutus's rez cost: three cards revealed and trashed from HQ, no transaction. */
  const PLUTUS_COST = ["ice-wall", "enigma", "tollbooth"] as const;
  /**
   * The Runner's first action: Plutus rezzed by trashing three cards from
   * HQ (faceup in Archives, none a transaction), `defId` discarded facedown
   * at the end of the Corp's turn.
   */
  function build(defId: string): GameState {
    let s = corpGame(
      { hq: [...PLUTUS_COST, ...FILLERS, "plutus"] },
      [...PLUTUS_COST.map((c) => `${c}-1`), ...fillerIds, "plutus-1"],
      [defId],
    );
    s = corpInstall(s, "plutus-1", "new");
    s = rez(s, "plutus-1");
    s = act(s, { type: "choose_option", optionId: "trash-hq-3" });
    for (const card of PLUTUS_COST) {
      s = act(s, { type: "choose_option", optionId: `choose-card:${card}-1` });
    }
    if (!s.cards["plutus-1"]?.rezzed) throw new Error("setup: Plutus unrezzed");
    return expectHiddenInArchives(toRunnerAction(endTurn(s)), 1);
  }
  const untilCorpAnswers = corpTurn2Answer;
  const plutusFirst = resolveFirst("Plutus");

  it("control: with Hedge Fund facedown in Archives, the Corp is asked as its turn begins whether to play it with Plutus (Plutus's printed text)", () => {
    const { end } = walk(
      build("hedge-fund"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      plutusFirst,
    );
    expect(end.pendingChoice?.chooser).toBe("corp");
    expect(
      end.pendingChoice?.options.some((o) => o.id.includes("hidden-1")),
    ).toBe(true);
  });

  // TL-rulings finding: Plutus's "you may play" question opens only when a
  // transaction is facedown in Archives, so the Runner learns whether one is;
  // owner cut C (area 4 is done), CR 10.2.2b.
  it("Hedge Fund or Ice Wall facedown in Archives: the Runner and a spectator get the same views, whether a Corp choice opens included, from the Runner's turn until the Corp answers (CR 10.2.2b)", () => {
    const hedge = walk(
      build("hedge-fund"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      plutusFirst,
    );
    const ice = walk(
      build("ice-wall"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      plutusFirst,
    );
    expectSameViews(hedge.views, ice.views, RUNNER_AND_SPECTATOR, "Ice Wall");
  });
});

// ---------------------------------------------------------------------------
// G4-9: Bryan Stinson with one or two facedown transactions in Archives.
// ---------------------------------------------------------------------------

/**
 * Bryan Stinson: "While the Runner has fewer than 6[credit], Bryan Stinson
 * gains "[click]: Play a transaction operation from Archives, ignoring all
 * costs. Remove that transaction from the game instead of trashing it.""
 */
describe("G4-9: Bryan Stinson's click ability with one or two facedown transactions among 2 facedown cards in Archives (CR 10.2.2b)", () => {
  /**
   * The Corp's action of turn 2: Bryan Stinson rezzed in the root of HQ,
   * the two hidden cards discarded facedown at the end of turn 1, the
   * Runner under 6 credits.
   */
  function build(hidden: readonly [string, string]): GameState {
    let s = corpGame(
      { hq: [...FILLERS, "bryan-stinson"] },
      [...fillerIds, "bryan-stinson-1"],
      hidden,
    );
    s = corpInstall(s, "bryan-stinson-1", { root: "hq" });
    s = rez(s, "bryan-stinson-1");
    s = endTurn(s);
    s = walk(
      s,
      [],
      (x) => x.activeSide === "corp" && x.timingKey === "corp.takeAction",
    ).end;
    // Set directly: how the Runner came to have fewer than 6 credits is not
    // what the test is about (Bryan Stinson's condition).
    s.runner.credits = 3;
    return expectHiddenInArchives(s, 2);
  }
  const useStinson: Pick = (s, legal) =>
    s.pendingChoice
      ? undefined
      : legal.find(
          (a) =>
            a.type === "use_paid_ability" && a.cardId === "bryan-stinson-1",
        );
  const untilCorpAnswers = (s: GameState) =>
    s.pendingChoice?.chooser === "corp" ||
    (s.corp.clicks < 3 && !s.pendingChoice);

  it("control: with Hedge Fund and Ice Wall facedown in Archives, the Corp may click Bryan Stinson and is asked which transaction to play (Bryan Stinson's printed text)", () => {
    const start = build(["hedge-fund", "ice-wall"]);
    expect(useStinson(start, legalActions(start))).toBeDefined();
    const { end } = walk(
      start,
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      useStinson,
    );
    expect(end.pendingChoice?.chooser).toBe("corp");
  });

  // TL-rulings finding: the Corp's choice of transaction shows the Runner one
  // option per facedown transaction in Archives (1 or 2), so the Runner learns
  // how many there are; owner cut C (area 4 is done), CR 10.2.2b.
  it("none, one or two transactions among the facedown cards: the Runner and a spectator see the same open choice, its number of options included (CR 10.2.2b)", () => {
    const none = walk(
      build(["ice-wall", "enigma"]),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      useStinson,
    );
    const one = walk(
      build(["hedge-fund", "ice-wall"]),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      useStinson,
    );
    const two = walk(
      build(["hedge-fund", "beanstalk-royalties"]),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      useStinson,
    );
    expectSameViews(one.views, two.views, RUNNER_AND_SPECTATOR, "two");
    expectSameViews(one.views, none.views, RUNNER_AND_SPECTATOR, "none");
  });
});

// ---------------------------------------------------------------------------
// G4-10: Clone Suffrage Movement with 0, 1 or 2 facedown operations.
// ---------------------------------------------------------------------------

/**
 * Clone Suffrage Movement: "When your turn begins, you may add 1 operation
 * from Archives to HQ if there is no ice protecting this server."
 */
describe("G4-10: Clone Suffrage Movement with no, one or two operations among 2 facedown cards in Archives, as the Corp's turn begins (CR 10.2.2b)", () => {
  /**
   * The Runner's first action: Clone Suffrage Movement rezzed alone in a
   * remote, the two hidden cards discarded facedown.
   */
  function build(hidden: readonly [string, string]): GameState {
    let s = corpGame(
      { hq: [...FILLERS, "clone-suffrage-movement"] },
      [...fillerIds, "clone-suffrage-movement-1"],
      hidden,
    );
    s = corpInstall(s, "clone-suffrage-movement-1", "new");
    s = rez(s, "clone-suffrage-movement-1");
    return expectHiddenInArchives(toRunnerAction(endTurn(s)), 2);
  }
  const untilCorpAnswers = corpTurn2Answer;
  const csmFirst = resolveFirst("Clone Suffrage Movement");
  const NONE = ["ice-wall", "enigma"] as const;
  const ONE = ["hedge-fund", "ice-wall"] as const;
  const TWO = ["hedge-fund", "beanstalk-royalties"] as const;

  it('control: with exactly one operation facedown in Archives, the Corp is asked as its turn begins, may decline, and Hedge Fund then stays in Archives (Clone Suffrage Movement\'s printed text, "you may")', () => {
    const { end } = walk(
      build(ONE),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      csmFirst,
    );
    expect(end.pendingChoice?.chooser).toBe("corp");
    const decline = legalActions(end).find(
      (a) =>
        a.type === "choose_option" &&
        !a.optionId.includes("hidden-") &&
        /decline|done|skip|none/.test(a.optionId),
    );
    expect(decline, "a decline option").toBeDefined();
    const after = walk(
      end,
      [],
      (s) => !s.pendingChoice && s.timingKey === "corp.takeAction",
      (s, legal) =>
        legal.find(
          (a) =>
            a.type === "choose_option" &&
            decline?.type === "choose_option" &&
            a.optionId === decline.optionId &&
            s.pendingChoice?.chooser === "corp",
        ),
    ).end;
    expect(after.cards["hidden-1"]?.zone).toBe("corp:archives");
  });

  it("no, one or two operations facedown in Archives: the Runner and a spectator get the same views, whether a Corp choice opens and its number of options included, from the Runner's turn until the Corp answers (CR 10.2.2b)", () => {
    const one = walk(
      build(ONE),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      csmFirst,
    );
    for (const [what, hidden] of [
      ["no operation", NONE],
      ["two operations", TWO],
    ] as const) {
      const other = walk(
        build(hidden),
        RUNNER_AND_SPECTATOR,
        untilCorpAnswers,
        csmFirst,
      );
      expectSameViews(one.views, other.views, RUNNER_AND_SPECTATOR, what);
    }
  });

  /** The Corp says yes to Clone Suffrage Movement's "you may". */
  const accept: Pick = (s, legal) =>
    s.pendingChoice?.chooser === "corp" &&
    s.pendingChoice.options.some((o) => o.id === "accept")
      ? option(legal, (id) => id === "accept")
      : undefined;
  /**
   * After the yes: the Corp is asked which operation to add, or Clone
   * Suffrage Movement is done and the Corp takes its first action.
   */
  const untilOperationAsked = (s: GameState) =>
    corpTurn2Answer(s) &&
    !s.pendingChoice?.options.some((o) => o.id === "accept");

  // TL-rulings finding: after the Corp says yes, Clone Suffrage Movement
  // ends at once with no operation in Archives, adds the only one without a
  // choice, and opens a choice with one option per operation for two, so
  // the Runner learns how many operations are facedown in Archives
  // (src/effects/searchAndDeck/archivesAndHeapRetrievalKinds.ts:254-280);
  // fix-now, owner cut C (area 4 is done), CR 10.2.2b, 4.4.6c, 10.2.2a.
  it("the Corp says yes: with no, one or two operations facedown in Archives, the Runner and a spectator get the same views until the Corp is asked which operation, or Clone Suffrage Movement is done (CR 10.2.2a, 10.2.2b, 4.4.6c)", () => {
    const pick: Pick = (s, legal) => csmFirst(s, legal) ?? accept(s, legal);
    const one = walk(
      build(ONE),
      RUNNER_AND_SPECTATOR,
      untilOperationAsked,
      pick,
    );
    for (const [what, hidden] of [
      ["no operation", NONE],
      ["two operations", TWO],
    ] as const) {
      const other = walk(
        build(hidden),
        RUNNER_AND_SPECTATOR,
        untilOperationAsked,
        pick,
      );
      expectSameViews(one.views, other.views, RUNNER_AND_SPECTATOR, what);
    }
  });
});

// ---------------------------------------------------------------------------
// G4-11: Attitude Adjustment with a facedown agenda in Archives or none.
// ---------------------------------------------------------------------------

/**
 * Attitude Adjustment: "Draw 2 cards. Reveal up to 2 agendas in HQ and/or
 * Archives. Gain 2[credit] for each agenda revealed, then shuffle those
 * agendas into R&D."
 */
describe("G4-11: Attitude Adjustment with no agenda in HQ and Hostile Takeover or Hedge Fund facedown in Archives (CR 10.2.2b)", () => {
  /** R&D's top cards, none an agenda, the same in both games. */
  const RD = ["ice-wall", "enigma", "tollbooth", "beanstalk-royalties"];
  /**
   * The Corp's action of turn 2: `defId` discarded facedown at the end of
   * turn 1, Attitude Adjustment and no agenda in HQ.
   */
  function build(defId: string): GameState {
    const fillers = [
      "hedge-fund",
      "restructure",
      "pad-campaign",
      "adonis-campaign",
    ];
    let s = corpGame(
      { hq: ["attitude-adjustment", ...fillers], rd: RD },
      ["attitude-adjustment-1", ...fillers.map((f) => `${f}-1`)],
      [defId],
    );
    s = endTurn(s);
    s = walk(
      s,
      [],
      (x) => x.activeSide === "corp" && x.timingKey === "corp.takeAction",
    ).end;
    return expectHiddenInArchives(s, 1);
  }
  const playIt: Pick = (s, legal) =>
    s.cards["attitude-adjustment-1"]?.zone === "corp:hq"
      ? legal.find(
          (a) =>
            a.type === "play_operation" && a.cardId === "attitude-adjustment-1",
        )
      : undefined;
  /** After the play: the Corp is asked, or Attitude Adjustment is done. */
  const untilCorpAnswers = (s: GameState) =>
    s.cards["attitude-adjustment-1"]?.zone !== "corp:hq" &&
    (s.pendingChoice?.chooser === "corp" ||
      (!s.pendingChoice &&
        s.cards["attitude-adjustment-1"]?.zone === "corp:archives"));

  it("control: with Hostile Takeover facedown in Archives, Attitude Adjustment asks the Corp whether to reveal it (Attitude Adjustment's printed text)", () => {
    const { end } = walk(
      build("hostile-takeover"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      playIt,
    );
    expect(end.pendingChoice?.chooser).toBe("corp");
    expect(end.pendingChoice?.sourceId).toBe("attitude-adjustment-1");
  });

  // TL-rulings finding: Attitude Adjustment's "reveal up to 2 agendas"
  // question opens only when an agenda is facedown in Archives (none in HQ),
  // so the Runner learns whether one is; owner cut C (area 4 is done),
  // CR 10.2.2b.
  it("an agenda facedown in Archives or none: the Runner and a spectator get the same views from the play of Attitude Adjustment until the Corp picks (CR 10.2.2b)", () => {
    const agenda = walk(
      build("hostile-takeover"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      playIt,
    );
    const none = walk(
      build("hedge-fund"),
      RUNNER_AND_SPECTATOR,
      untilCorpAnswers,
      playIt,
    );
    expectSameViews(agenda.views, none.views, RUNNER_AND_SPECTATOR, "none");
  });
});

/**
 * Attitude Adjustment's second pick: Project Atlas in HQ, and Hostile
 * Takeover or Hedge Fund facedown in Archives.
 */
describe("G4-11b: Attitude Adjustment's second pick, after the Corp reveals Project Atlas from HQ, with Hostile Takeover or Hedge Fund facedown in Archives (CR 10.2.2b)", () => {
  const RD = ["ice-wall", "enigma", "tollbooth", "beanstalk-royalties"];
  /** As G4-11, with Project Atlas in HQ as well. */
  function build(defId: string): GameState {
    const fillers = ["hedge-fund", "restructure", "pad-campaign"];
    let s = corpGame(
      { hq: ["attitude-adjustment", "project-atlas", ...fillers], rd: RD },
      [
        "attitude-adjustment-1",
        "project-atlas-1",
        ...fillers.map((f) => `${f}-1`),
      ],
      [defId],
    );
    s = endTurn(s);
    s = walk(
      s,
      [],
      (x) => x.activeSide === "corp" && x.timingKey === "corp.takeAction",
    ).end;
    expect(s.cards["project-atlas-1"]?.zone).toBe("corp:hq");
    return expectHiddenInArchives(s, 1);
  }
  const playIt: Pick = (s, legal) =>
    s.cards["attitude-adjustment-1"]?.zone === "corp:hq"
      ? legal.find(
          (a) =>
            a.type === "play_operation" && a.cardId === "attitude-adjustment-1",
        )
      : undefined;
  const ATLAS = "shuffle-agenda:project-atlas-1";
  /** Walks Attitude Adjustment until the Corp has revealed Project Atlas. */
  function run(defId: string) {
    let picked = false;
    const pick: Pick = (s, legal) => {
      const play = playIt(s, legal);
      if (play) return play;
      const atlas = option(legal, (id) => id === ATLAS);
      if (atlas) picked = true;
      return atlas;
    };
    return walk(
      build(defId),
      RUNNER_AND_SPECTATOR,
      (s) =>
        picked &&
        (s.pendingChoice?.chooser === "corp" ||
          (!s.pendingChoice &&
            s.cards["attitude-adjustment-1"]?.zone === "corp:archives")),
      pick,
    );
  }

  it('control: with Hostile Takeover facedown in Archives, the Corp is asked a second time after revealing Project Atlas (Attitude Adjustment\'s printed text, "up to 2")', () => {
    const { end } = run("hostile-takeover");
    expect(end.pendingChoice?.chooser).toBe("corp");
    expect(end.pendingChoice?.sourceId).toBe("attitude-adjustment-1");
  });

  // TL-rulings finding: Attitude Adjustment's second pick opens only when
  // another agenda is in HQ or Archives, and lists one option per facedown
  // agenda in Archives, so the Runner learns whether one is there
  // (src/effects/visibility/revealKinds.ts:684-696, 903-944); fix-now,
  // owner cut C (area 4 is done), CR 10.2.2b, 4.4.6c, 10.2.2a.
  it("after Project Atlas is revealed, an agenda facedown in Archives or none: the Runner and a spectator get the same views until the Corp is asked again or Attitude Adjustment is done (CR 10.2.2a, 10.2.2b, 4.4.6c)", () => {
    const agenda = run("hostile-takeover");
    const none = run("hedge-fund");
    expectSameViews(agenda.views, none.views, RUNNER_AND_SPECTATOR, "none");
  });
});

/**
 * Drudge Work: "[click], hosted power counter: Reveal an agenda in HQ or
 * Archives. Gain credits equal to its agenda points, then shuffle it into
 * R&D."
 */
describe("G4-11c: Drudge Work with Project Atlas in HQ and Hostile Takeover or Hedge Fund facedown in Archives (CR 10.2.2b)", () => {
  /**
   * The Corp's action of turn 2: Drudge Work rezzed in a remote, Project
   * Atlas in HQ, `defId` discarded facedown at the end of turn 1.
   */
  function build(defId: string): GameState {
    const fillers = [
      "hedge-fund",
      "restructure",
      "pad-campaign",
      "adonis-campaign",
    ];
    let s = corpGame(
      { hq: ["drudge-work", "project-atlas", ...fillers], rd: [...FILLERS] },
      ["drudge-work-1", "project-atlas-1", ...fillers.map((f) => `${f}-1`)],
      [defId],
    );
    s = corpInstall(s, "drudge-work-1", "new");
    s = rez(s, "drudge-work-1");
    s = endTurn(s);
    s = walk(
      s,
      [],
      (x) => x.activeSide === "corp" && x.timingKey === "corp.takeAction",
    ).end;
    expect(s.cards["project-atlas-1"]?.zone).toBe("corp:hq");
    return expectHiddenInArchives(s, 1);
  }
  /** Walks Drudge Work's ability until the Corp is asked or it is done. */
  function run(defId: string) {
    let used = false;
    const pick: Pick = (_s, legal) => {
      if (used) return undefined;
      const use = legal.find(
        (a) => a.type === "use_paid_ability" && a.cardId === "drudge-work-1",
      );
      if (use) used = true;
      return use;
    };
    return walk(
      build(defId),
      RUNNER_AND_SPECTATOR,
      (s) =>
        used &&
        (s.pendingChoice?.chooser === "corp" ||
          (!s.pendingChoice && s.timingKey === "corp.takeAction")),
      pick,
    );
  }

  it("control: with Hostile Takeover facedown in Archives, the Corp is asked which agenda to reveal (Drudge Work's printed text)", () => {
    const { end } = run("hostile-takeover");
    expect(end.pendingChoice?.chooser).toBe("corp");
    expect(end.pendingChoice?.sourceId).toBe("drudge-work-1");
  });

  // TL-rulings finding: Drudge Work reveals the only agenda in HQ or
  // Archives without a choice and opens one for two or more, so the Runner
  // learns whether an agenda is facedown in Archives
  // (src/effects/visibility/revealKinds.ts:709-762); fix-now, owner cut C
  // (area 4 is done), CR 10.2.2b, 4.4.6c, 10.2.2a.
  it("an agenda facedown in Archives or none: the Runner and a spectator get the same views from Drudge Work's use until the Corp is asked or it is done (CR 10.2.2a, 10.2.2b, 4.4.6c)", () => {
    const agenda = run("hostile-takeover");
    const none = run("hedge-fund");
    expectSameViews(agenda.views, none.views, RUNNER_AND_SPECTATOR, "none");
  });
});

// ---------------------------------------------------------------------------
// G4-12: Information Sifting's facedown piles.
// ---------------------------------------------------------------------------

/**
 * Information Sifting: "Run HQ. If successful, instead of breaching HQ, the
 * Corp separates all cards in HQ into 2 facedown piles. Choose 1 of the
 * piles. Access each card in the chosen pile."
 */
describe("G4-12: Information Sifting on an HQ of 3 cards (CR 10.2.2a)", () => {
  /** The Runner's first action, HQ holding exactly the three hidden cards. */
  function build(hidden: readonly [string, string, string]): GameState {
    const s = corpGame({ grip: ["information-sifting"] }, [], hidden);
    return toRunnerAction(s);
  }
  /**
   * Play Information Sifting; the Corp puts `hidden-1` in one pile and the
   * other two cards in the other.
   */
  const sift: Pick = (s, legal) => {
    if (!s.run && s.timingKey === "runner.takeAction") {
      return legal.find(
        (a) => a.type === "play_event" && a.cardId === "information-sifting-1",
      );
    }
    if (orderChoice(s)) return resolveFirst("Information Sifting")(s, legal);
    if (s.pendingChoice?.chooser !== "corp") return undefined;
    return (
      option(legal, (id) => id === "sift-a:hidden-1") ??
      option(legal, (id) => /^sift-b:hidden-[23]$/.test(id)) ??
      option(legal, (id) => /done|confirm|finish/.test(id)) ??
      undefined
    );
  };
  /** The Runner is asked to choose a pile. */
  const atPileChoice = (s: GameState) =>
    s.pendingChoice?.chooser === "runner" &&
    !orderChoice(s) &&
    s.cards["information-sifting-1"]?.zone !== "runner:grip" &&
    s.run?.phase === "success" &&
    s.pendingChoice.options.length === 2;
  const A = ["hedge-fund", "ice-wall", "enigma"] as const;
  const B = [
    "hostile-takeover",
    "pad-campaign",
    "beanstalk-royalties",
  ] as const;

  it("control: after the successful run the Corp splits HQ and the Runner is asked to choose one of 2 piles, and sees their sizes, 1 and 2 cards (Information Sifting's printed text)", () => {
    const { end } = walk(build(A), RUNNER_AND_SPECTATOR, atPileChoice, sift);
    expect(end.pendingChoice?.chooser).toBe("runner");
    expect(end.pendingChoice?.options).toHaveLength(2);
    const labels = getPublicView(end, "runner")
      .pendingChoice!.options.map((o) => o.label)
      .join(" | ");
    expect(labels).toMatch(/\b1 card/);
    expect(labels).toMatch(/\b2 card/);
  });

  it("HQ holding Hedge Fund, Ice Wall and Enigma or Hostile Takeover, PAD Campaign and Beanstalk Royalties: the Runner and a spectator get the same views up to the Runner's choice of pile, and neither view holds a card in a pile (CR 10.2.2a)", () => {
    const a = walk(build(A), RUNNER_AND_SPECTATOR, atPileChoice, sift);
    const b = walk(build(B), RUNNER_AND_SPECTATOR, atPileChoice, sift);
    expectSameViews(a.views, b.views, RUNNER_AND_SPECTATOR, "other cards");
    for (const [game, hand] of [
      [a, A],
      [b, B],
    ] as const) {
      for (const viewer of RUNNER_AND_SPECTATOR) {
        const text = JSON.stringify(engineIdView(game.end, viewer));
        for (const id of ["hidden-1", "hidden-2", "hidden-3"]) {
          expect(text, `${viewer}: ${id}`).not.toContain(`"${id}"`);
        }
        // At every stop on the way, while the piles are made and offered,
        // no view names a card in them.
        for (const view of game.views.get(viewer)!) {
          const stop = JSON.stringify(view);
          for (const defId of hand) {
            expect(stop, `${viewer}: ${defId}`).not.toContain(`"${defId}"`);
          }
        }
      }
    }
  });
});
