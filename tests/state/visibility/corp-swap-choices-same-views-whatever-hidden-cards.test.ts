/**
 * A Corp card that swaps cards shows the Runner and a spectator the same
 * game whatever the hidden cards it could swap: HQ, facedown cards in
 * Archives, the types of facedown installed cards.
 *
 * CR 10.2.2a: hidden information includes "facedown cards in play or in
 * Archives, cards in HQ or R&D". CR 10.2.2b: "A player cannot learn hidden
 * information without the aid of a game effect, rule, or another player
 * verbally communicating the information." CR 8.8.2: "A card can only ever
 * be swapped into a location it is normally allowed to occupy ... If a swap
 * effect would resolve while there are no legal exchanges possible, then
 * that effect does nothing." So how many swaps are legal depends on hidden
 * cards, and the Corp's question, its options and the stops after it must
 * look the same to the Runner and a spectator whatever that number is, as
 * long as what the Corp then does is the same.
 *
 * - Raman Rai (asset): "Once per turn → When you draw a card, you may lose
 *   [click]. If you do, reveal that card and 1 card in Archives of the same
 *   type. Swap those cards." The Corp may decline whatever the drawn card
 *   and Archives hold, so whether it is asked may not depend on them.
 * - Midori (upgrade): "Whenever the Runner approaches a piece of ice
 *   protecting this server, you may swap that ice with 1 piece of ice from
 *   HQ. (The new ice is installed unrezzed.) If you do, the Runner may jack
 *   out. Use this ability only once per run."
 * - Daruma (upgrade): "When the Runner approaches this server, you may trash
 *   this upgrade. If you do, choose 1 card in the root of another server or
 *   1 agenda, asset, or upgrade in HQ. Swap that card with 1 card in the
 *   root of this server. If you swap cards this way, the Runner may jack
 *   out."
 * - Metamorph (ice): "[subroutine] Swap 2 other installed pieces of ice or
 *   2 of your installed non-ice cards."
 *
 * Each game is set up by legal moves (tests/helpers/game.ts): facedown
 * Archives cards are discarded from HQ at the end of the Corp's turn
 * (CR 5.6.4), installed cards are installed by the Corp's install action.
 * The games of a comparison differ only in the definitions of hidden
 * cards, given the same ids in each. Every step is taken with `applyAction`
 * on a listed action.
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
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OTHERS: readonly Viewer[] = ["runner", "spectator"];

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/** How a walk answers a choice: the option id to take, from the ids offered. */
type Answer = (ids: readonly string[], chooser: string) => string;

/** The first offered id containing one of `parts`, tried in order. */
function prefer(...parts: string[]): Answer {
  return (ids, chooser) => {
    for (const part of parts) {
      const id = ids.find((x) => x.includes(part));
      if (id) return id;
    }
    throw new Error(`no option for ${chooser} among ${ids.join(", ")}`);
  };
}

/**
 * Play on from `s`, answering each choice with `answer`, rezzing the ice
 * in `rezIce`, letting unbroken subroutines fire, otherwise taking credits
 * and passing, and record the Runner's and the spectator's view at each
 * stop until `stop` holds (that stop recorded too).
 */
function walk(
  s: GameState,
  answer: Answer,
  stop: (s: GameState) => boolean,
  rezIce: readonly string[] = [],
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(OTHERS.map((v) => [v, []]));
  for (let i = 0; i < 200; i++) {
    for (const v of OTHERS) views.get(v)!.push(getPublicView(s, v));
    if (stop(s)) return { views, end: s };
    const choice = s.pendingChoice;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      s = step(s, {
        type: "choose_option",
        optionId: answer(ids, choice.chooser),
      });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error(`the stop was not reached (at ${s.timingKey})`);
}

/** The views of every walk equal the first walk's, for each viewer. */
function expectSameViews(
  walks: ReadonlyArray<{ name: string; views: Map<Viewer, PublicView[]> }>,
) {
  const [first, ...rest] = walks;
  for (const viewer of OTHERS) {
    const stops = (views: readonly PublicView[]) =>
      views.map(
        (v) => `${v.timingKey} waits on ${v.pendingChoice?.chooser ?? "-"}`,
      );
    for (const w of rest) {
      expect(
        stops(w.views.get(viewer)!),
        `${viewer}: the stops, ${w.name} vs ${first!.name}`,
      ).toEqual(stops(first!.views.get(viewer)!));
      expect(
        w.views.get(viewer),
        `${viewer}: the views, ${w.name} vs ${first!.name}`,
      ).toEqual(first!.views.get(viewer));
    }
  }
}

/**
 * The walk's end before any access: the Runner's Success Phase question
 * (breach), or the breach itself where no question is asked.
 */
const atBreachQuestion = (s: GameState) =>
  s.timingKey.startsWith("breach.") ||
  (s.run?.phase === "success" &&
    s.pendingChoice?.chooser === "runner" &&
    s.pendingChoice.options.some((o) => o.id === "breach"));

describe("Raman Rai: the Corp's question on a draw looks the same to the Runner and a spectator whatever Archives holds facedown (CR 10.2.2a, 10.2.2b)", () => {
  const ARCHIVES_IDS = [
    "archives-card-1",
    "archives-card-2",
    "archives-card-3",
  ];
  /**
   * Facedown Archives cards; the drawn card is Hedge Fund, an operation.
   * The others are agendas, a type the Corp draws none of this turn.
   */
  const SETUPS = [
    {
      name: "no operation in Archives",
      defs: ["hostile-takeover", "hostile-takeover", "hostile-takeover"],
    },
    {
      name: "one operation in Archives",
      defs: ["beanstalk-royalties", "hostile-takeover", "hostile-takeover"],
    },
    {
      name: "three operations in Archives",
      defs: ["beanstalk-royalties", "restructure", "green-level-clearance"],
    },
  ] as const;

  /**
   * The Runner's first action. The Corp installed and rezzed Raman Rai and
   * discarded the three Archives cards facedown at the end of its turn
   * (CR 5.6.4); Hedge Fund is on top of R&D for its next draw.
   */
  function build(defs: readonly string[]): GameState {
    let s = newGame({ hq: ["raman-rai"], rd: ["ice-wall", "hedge-fund"] });
    for (let i = 1; i <= 4; i++) {
      putCard(s, "pad-campaign", "corp:hq", { id: `hq-card-${i}` });
    }
    // Added last, so discarded to hand size.
    defs.forEach((defId, i) =>
      putCard(s, defId, "corp:hq", { id: ARCHIVES_IDS[i] }),
    );
    s = corpInstall(s, "raman-rai-1", "new");
    s = rez(s, "raman-rai-1");
    s = endTurn(s);
    for (const id of ARCHIVES_IDS) {
      if (s.cards[id]?.zone !== "corp:archives" || s.cards[id]?.faceup) {
        throw new Error(`${id} is not facedown in Archives`);
      }
    }
    return s;
  }

  const atCorpAction = (s: GameState) =>
    s.timingKey === "corp.takeAction" && !s.pendingChoice;

  it("control: when the Corp takes the offer, the drawn Hedge Fund and the chosen Archives card swap and the Corp loses a click", () => {
    const start = build(SETUPS[1].defs);
    const before = snapshot(start);
    const { end } = walk(
      start,
      prefer("archives-card-1", "continue"),
      atCorpAction,
    );
    expectStateDelta(before, end, {
      "cards.archives-card-1.zone": { from: "corp:archives", to: "corp:hq" },
      "cards.hedge-fund-1.zone": { from: "corp:rd", to: "corp:archives" },
    });
    expect(end.corp.clicks, "the Corp's clicks after losing one").toBe(2);
  });

  /**
   * The first stop at which the Corp has drawn, or is asked about, the
   * card of its mandatory draw.
   */
  const atDraw = (s: GameState) =>
    s.corp.hand.includes("hedge-fund-1") ||
    (s.timingKey === "corp.mandatoryDraw" &&
      s.pendingChoice?.chooser === "corp");

  it("the Runner and a spectator see the same stops and views from the Runner's turn to the Corp's mandatory draw, with none, one or three facedown Archives cards of the drawn card's type", () => {
    // The Corp may lose [click] whatever the drawn card and Archives hold;
    // whether it is offered must not tell the other seats what Archives holds.
    expectSameViews(
      SETUPS.map((x) => ({
        name: x.name,
        ...walk(build(x.defs), prefer("decline", "continue"), atDraw),
      })),
    );
  });

  it("when the Corp declines, its mandatory draw is still one card (CR 5.3.2)", () => {
    const start = build(SETUPS[1].defs);
    const before = start.corp.hand.length;
    const { end } = walk(start, prefer("decline", "continue"), atCorpAction);
    expect(end.corp.hand, "Hedge Fund drawn").toContain("hedge-fund-1");
    expect(end.corp.hand.length, "cards in HQ after one draw").toBe(before + 1);
  });

  it("control: with no Archives card of the drawn card's type, the Corp's mandatory draw is one card (CR 5.3.2)", () => {
    const start = build(SETUPS[0].defs);
    const before = start.corp.hand.length;
    const { end } = walk(start, prefer("decline", "continue"), atCorpAction);
    expect(end.corp.hand, "Hedge Fund drawn").toContain("hedge-fund-1");
    expect(end.corp.hand.length, "cards in HQ after one draw").toBe(before + 1);
  });

  it("when the Corp swaps the drawn card with the same Archives card, the Runner and a spectator see the same stops and views whether one or three Archives cards share its type", () => {
    expectSameViews(
      SETUPS.slice(1).map((x) => ({
        name: x.name,
        ...walk(
          build(x.defs),
          prefer("archives-card-1", "continue"),
          atCorpAction,
        ),
      })),
    );
  });
});

describe("Midori: the Corp's question on approach looks the same to the Runner and a spectator whatever ice HQ holds (CR 10.2.2a, 10.2.2b)", () => {
  const HQ_IDS = ["hq-card-1", "hq-card-2", "hq-card-3"];
  const SETUPS = [
    { name: "no ice in HQ", defs: ["hedge-fund", "hedge-fund", "hedge-fund"] },
    { name: "one ice in HQ", defs: ["enigma", "hedge-fund", "hedge-fund"] },
    { name: "three ice in HQ", defs: ["enigma", "enigma", "enigma"] },
  ] as const;

  /**
   * The Runner's first action: Midori installed in the root of HQ and
   * rezzed, Ice Wall protecting HQ unrezzed, and `defs` in HQ.
   */
  function build(defs: readonly string[]): GameState {
    let s = newGame({ hq: ["midori", "ice-wall"] });
    defs.forEach((defId, i) => putCard(s, defId, "corp:hq", { id: HQ_IDS[i] }));
    s = corpInstall(s, "midori-1", { root: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rez(s, "midori-1");
    s = toRunnerAction(s);
    return step(s, { type: "basic_run", serverId: "hq" });
  }

  it("control: when the Corp takes the offer, Ice Wall goes to HQ and the chosen ice protects HQ", () => {
    const start = build(SETUPS[1].defs);
    const before = snapshot(start);
    const { end } = walk(start, prefer("hq-card-1", "continue"), (s) =>
      atBreachQuestion(s),
    );
    expectStateDelta(before, end, {
      "cards.ice-wall-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "cards.hq-card-1.zone": { from: "corp:hq", to: "server:hq:ice" },
    });
  });

  it("when the Corp declines, the Runner and a spectator see the same stops and views to the Success Phase, with no ice, one or three ice in HQ", () => {
    expectSameViews(
      SETUPS.map((x) => ({
        name: x.name,
        ...walk(build(x.defs), prefer("decline"), atBreachQuestion),
      })),
    );
  });

  it("when the Corp swaps in the same ice, the Runner and a spectator see the same stops and views to the Success Phase whether HQ holds one ice or three", () => {
    expectSameViews(
      SETUPS.slice(1).map((x) => ({
        name: x.name,
        ...walk(
          build(x.defs),
          prefer("hq-card-1", "continue"),
          atBreachQuestion,
        ),
      })),
    );
  });
});

describe("Daruma: the Corp's question on approach looks the same to the Runner and a spectator whatever the facedown root card and HQ hold (CR 10.2.2a, 10.2.2b, 8.8.2)", () => {
  const HQ_IDS = ["hq-card-1", "hq-card-2", "hq-card-3"];
  /**
   * The facedown card beside Daruma (`root-card`) and HQ. Ben Musashi, an
   * upgrade, is facedown in the root of HQ in every game: it may swap with
   * an upgrade beside Daruma, never with an asset, which cannot be in the
   * root of HQ (CR 8.8.2).
   */
  const SETUPS = [
    {
      name: "no legal swap (asset beside Daruma, no agenda, asset or upgrade in HQ)",
      root: "pad-campaign",
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
    },
    {
      name: "one legal swap (upgrade beside Daruma)",
      root: "ben-musashi",
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
    },
    {
      name: "one legal swap (one asset in HQ)",
      root: "pad-campaign",
      hq: ["pad-campaign", "hedge-fund", "hedge-fund"],
    },
    {
      name: "three legal swaps (three assets in HQ)",
      root: "pad-campaign",
      hq: ["pad-campaign", "pad-campaign", "pad-campaign"],
    },
  ] as const;

  /**
   * A run on Daruma's server, just started: Daruma rezzed with `root`
   * facedown beside it, Ben Musashi facedown in the root of HQ, and HQ
   * holding exactly `hq` (the Corp's default card is set aside from the
   * game, CR 4.9, so HQ holds only these).
   */
  function build(root: string, hq: readonly string[]): GameState {
    let s = newGame({ hq: ["daruma", "ben-musashi"] });
    putCard(s, root, "corp:hq", { id: "root-card" });
    hq.forEach((defId, i) => putCard(s, defId, "corp:hq", { id: HQ_IDS[i] }));
    s = corpInstall(s, "daruma-1", "new");
    const server = serverOf(s, "daruma-1");
    s = corpInstall(s, "root-card", { root: server });
    s = corpInstall(s, "ben-musashi-1", { root: "hq" });
    s = rez(s, "daruma-1");
    s = toRunnerAction(s);
    setZone(s, "corp:hq", [...HQ_IDS]);
    return step(s, { type: "basic_run", serverId: server });
  }

  it("control: when the Corp trashes Daruma and picks a card in HQ, it swaps with the card in Daruma's root", () => {
    const start = build(SETUPS[2].root, SETUPS[2].hq);
    const server = serverOf(start, "root-card");
    const before = snapshot(start);
    const { end } = walk(
      start,
      prefer("trash-swap", "hq-card-1", "continue"),
      atBreachQuestion,
    );
    expectStateDelta(before, end, {
      "cards.daruma-1.zone": {
        from: `server:${server}:root`,
        to: "corp:archives",
      },
      "cards.hq-card-1.zone": {
        from: "corp:hq",
        to: `server:${server}:root`,
      },
      "cards.root-card.zone": {
        from: `server:${server}:root`,
        to: "corp:hq",
      },
    });
  });

  it("when the Corp declines, the Runner and a spectator see the same stops and views to the Success Phase, with no, one or three legal swaps", () => {
    expectSameViews(
      SETUPS.map((x) => ({
        name: x.name,
        ...walk(build(x.root, x.hq), prefer("decline"), atBreachQuestion),
      })),
    );
  });

  it("when the Corp trashes Daruma, the Runner and a spectator see the same stops and views up to and including the Corp's pick of a card, with one or three legal swaps", () => {
    // With no legal swap the effect does nothing (CR 8.8.2), which the
    // Runner sees once it resolves; so that game is compared only on
    // declining, above.
    let corpChoices = 0;
    const atPick = (s: GameState) => {
      if (s.pendingChoice?.chooser !== "corp") return false;
      corpChoices++;
      return corpChoices === 2;
    };
    expectSameViews(
      SETUPS.slice(1).map((x) => {
        corpChoices = 0;
        return {
          name: x.name,
          ...walk(build(x.root, x.hq), prefer("trash-swap"), atPick),
        };
      }),
    );
  });
});

describe("Daruma: with no card in HQ to offer, how many roots the facedown card beside Daruma may swap with is hidden from the Runner and a spectator (CR 10.2.2a, 10.2.2b, 8.8.2)", () => {
  /**
   * A run on Daruma's server, just started: Daruma rezzed with `root`
   * facedown beside it, PAD Campaign facedown in another remote, Ben Musashi
   * facedown in the root of HQ, and HQ holding only operations. A facedown
   * upgrade beside Daruma may swap with either card; an asset only with PAD
   * Campaign, as an asset cannot be in the root of HQ (CR 8.8.2). So the
   * Corp has two swaps or one, and none offers a card in HQ.
   */
  function build(root: string): GameState {
    let s = newGame({ hq: ["daruma", "ben-musashi"] });
    putCard(s, root, "corp:hq", { id: "root-card" });
    putCard(s, "pad-campaign", "corp:hq", { id: "other-root" });
    s = corpInstall(s, "daruma-1", "new");
    const server = serverOf(s, "daruma-1");
    s = corpInstall(s, "root-card", { root: server });
    s = corpInstall(s, "other-root", "new");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "ben-musashi-1", { root: "hq" });
    // Credits for Daruma's rez cost; how the Corp came by them is not what
    // the test is about.
    s.corp.credits = 10;
    s = rez(s, "daruma-1");
    s = toRunnerAction(s);
    putCard(s, "hedge-fund", "corp:hq", { id: "hq-op" });
    setZone(s, "corp:hq", ["hq-op"]);
    return step(s, { type: "basic_run", serverId: server });
  }

  it("when the Corp trashes Daruma, the Runner and a spectator see the same stops and views up to and including the Corp's pick, with two legal swaps or one", () => {
    let corpChoices = 0;
    const atPick = (s: GameState) => {
      if (s.pendingChoice?.chooser !== "corp") return false;
      corpChoices++;
      return corpChoices === 2;
    };
    const games = [
      { name: "two legal swaps (upgrade beside Daruma)", root: "ben-musashi" },
      { name: "one legal swap (asset beside Daruma)", root: "pad-campaign" },
    ].map((x) => {
      corpChoices = 0;
      return {
        name: x.name,
        ...walk(build(x.root), prefer("trash-swap"), atPick),
      };
    });
    expect(
      games.map((g) => g.end.pendingChoice?.options.length),
      "the Corp's swaps in each game",
    ).toEqual([2, 1]);
    expectSameViews(games);
  });
});

describe("Metamorph: the Corp's choice of swap looks the same to the Runner and a spectator whatever the types of its facedown installed cards (CR 10.2.2a, 10.2.2b, 8.8.2)", () => {
  /**
   * A run on HQ, just started: Metamorph protecting HQ unrezzed, Ice Wall
   * protecting R&D and Archives, `x` (and `y`, if given) facedown in a new
   * remote each, and Ben Musashi, an upgrade, facedown in the root of HQ.
   * An asset may not be swapped into the root of HQ (CR 8.8.2), so how many
   * pairs of non-ice cards may swap depends on the facedown types.
   */
  function build(x: string, y?: string): GameState {
    let s = newGame({ hq: ["metamorph", "ice-wall", "ice-wall"] });
    putCard(s, x, "corp:hq", { id: "root-x" });
    if (y) putCard(s, y, "corp:hq", { id: "root-y" });
    putCard(s, "ben-musashi", "corp:hq", { id: "root-z" });
    s = corpInstall(s, "metamorph-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-2", { ice: "archives" });
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "root-x", "new");
    if (y) s = corpInstall(s, "root-y", "new");
    s = corpInstall(s, "root-z", { root: "hq" });
    s = toRunnerAction(s);
    // Credits for Metamorph's rez cost (3); how the Corp came by them is
    // not what the test is about.
    s.corp.credits = 10;
    return step(s, { type: "basic_run", serverId: "hq" });
  }

  it("control: when the Corp swaps the two remote cards, each takes the other's place", () => {
    const start = build("ben-musashi", "pad-campaign");
    const before = snapshot(start);
    const rx = serverOf(start, "root-x");
    const ry = serverOf(start, "root-y");
    const { end } = walk(
      start,
      prefer("meta-nonice", "root-x:root-y"),
      atBreachQuestion,
      ["metamorph-1"],
    );
    expectStateDelta(before, end, {
      "cards.root-x.zone": {
        from: `server:${rx}:root`,
        to: `server:${ry}:root`,
      },
      "cards.root-y.zone": {
        from: `server:${ry}:root`,
        to: `server:${rx}:root`,
      },
    });
  });

  it("when the Corp swaps 2 ice, the Runner and a spectator see the same stops and views to the Success Phase whether the remote card may swap with the root of HQ or not (one pair or none)", () => {
    expectSameViews(
      [
        { name: "asset in the remote (no pair)", x: "pad-campaign" },
        { name: "upgrade in the remote (one pair)", x: "ben-musashi" },
      ].map((g) => ({
        name: g.name,
        ...walk(
          build(g.x),
          prefer("meta-ice", "ice-wall-1", "ice-wall-2"),
          atBreachQuestion,
          ["metamorph-1"],
        ),
      })),
    );
  });

  it("when the Corp swaps the two remote cards, the Runner and a spectator see the same stops and views to the Success Phase with one, two or three legal pairs of non-ice cards", () => {
    expectSameViews(
      [
        { name: "two assets (one pair)", x: "pad-campaign", y: "pad-campaign" },
        {
          name: "an upgrade and an asset (two pairs)",
          x: "ben-musashi",
          y: "pad-campaign",
        },
        {
          name: "two upgrades (three pairs)",
          x: "ben-musashi",
          y: "ben-musashi",
        },
      ].map((g) => ({
        name: g.name,
        ...walk(
          build(g.x, g.y),
          prefer("meta-nonice", "root-x:root-y"),
          atBreachQuestion,
          ["metamorph-1"],
        ),
      })),
    );
  });
});
