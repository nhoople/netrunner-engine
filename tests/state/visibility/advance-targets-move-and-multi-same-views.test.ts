/**
 * Cards that put advancement counters on, or move them to, "a card that can
 * be advanced" / "a card you can advance": with a facedown card installed,
 * the Runner and a spectator do not learn whether it can be advanced from
 * the choice the Corp gets.
 *
 * CR 10.2.2a: hidden information includes "facedown cards in play". CR
 * 10.2.2b: "A player cannot learn hidden information without the aid of a
 * game effect, rule, or another player verbally communicating the
 * information." CR 1.18.3: "Agendas can always be advanced. If a card other
 * than an agenda says that it 'can be advanced' or that 'you can advance'
 * that card, the card can be advanced even while it is unrezzed." CR 1.18.2:
 * placing or moving an advancement counter is not advancing. CR 1.15.2: the
 * player resolving an instruction chooses its targets. CR 1.2.4: "as much of
 * that instruction as possible is carried out. Any parts of the instruction
 * that are not possible to carry out are ignored."
 *
 * Hostile Takeover is an agenda, so it can be advanced; PAD Campaign is an
 * asset that does not say it can be advanced; Ice Wall says "You can advance
 * this ice"; Enigma does not.
 *
 * Form: two games that differ only in the facedown card (`hidden-card` in
 * both), set up by legal moves from `newGame` and stepped with `applyAction`
 * on actions `legalActions` lists. Each seat's whole `getPublicView` is
 * recorded at every stop from the card's event to the Corp's choice of
 * where the counters go, and compared across the two games. The view holds
 * no text log: a host writes each seat's log from that seat's view
 * (`getPublicView`), so equal views give equal seat logs.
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
  passRun,
  play,
  rez,
  score,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { atCorpAction, drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const ATLAS = "project-atlas-1";
const VIEWERS = ["runner", "spectator"] as const;

type Option = { id: string; label: string };
/** Picks the Corp's answer to an open choice; undefined when none fits. */
type Answer = (options: readonly Option[]) => string | undefined;

/** The option with this id. */
const byId =
  (id: string): Answer =>
  (options) =>
    options.find((o) => o.id === id)?.id;

/** An option that puts exactly 1 counter on Project Atlas, so a second pick follows. */
const oneOnAtlas: Answer = (options) =>
  options.find(
    (o) =>
      o.id.includes(ATLAS) &&
      /\b1 advancement/.test(o.label) &&
      !o.label.includes("2 advancement"),
  )?.id;

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

/** Either player's next action, with no choice open and no run. */
const atAction = (s: GameState) =>
  s.timingKey.endsWith(".takeAction") && !s.pendingChoice && !s.run;

/** A step no one decides anything in: pass, go on, steal what is accessed. */
function passive(s: GameState): Action {
  const legal = legalActions(s);
  const next = (
    [
      "discard_to_hand_size",
      "steal_agenda",
      "finish_access",
      "finish_breach",
      "continue_run",
      "pass_window",
    ] as const
  )
    .map((t) => legal.find((a) => a.type === t))
    .find(Boolean);
  if (!next) {
    throw new Error(
      `no passive step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
    );
  }
  return next;
}

/**
 * From `start`, answer the open choices with `answers` in order and pass
 * every other step, recording each viewer's view at every stop (the first
 * at `start`). Stops when a choice opens after the last answer, when an
 * answer fits no option, or at either player's next action.
 */
function walk(
  start: GameState,
  answers: readonly Answer[],
): { views: Map<Viewer, PublicView[]>; end: GameState } {
  const views = new Map<Viewer, PublicView[]>(VIEWERS.map((v) => [v, []]));
  const record = (s: GameState) => {
    for (const v of VIEWERS) views.get(v)!.push(getPublicView(s, v));
  };
  let s = start;
  let n = 0;
  record(s);
  for (let i = 0; i < 200; i++) {
    if (atAction(s) || s.done) return { views, end: s };
    if (s.pendingChoice) {
      const answer = answers[n++];
      const id = answer?.(s.pendingChoice.options);
      if (id === undefined) return { views, end: s };
      s = step(s, { type: "choose_option", optionId: id });
    } else {
      s = step(s, passive(s));
    }
    record(s);
  }
  throw new Error(`the next action was not reached (at ${s.timingKey})`);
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
): void {
  for (const viewer of VIEWERS) {
    const x = a.get(viewer)!;
    const y = b.get(viewer)!;
    expect(stops(x), `${viewer}: the stops`).toEqual(stops(y));
    expect(
      x.map((v) => v.pendingChoice),
      `${viewer}: the pending choices`,
    ).toEqual(y.map((v) => v.pendingChoice));
    expect(x, `${viewer}: the views`).toEqual(y);
  }
}

/**
 * Every way play can go from `s` to the next action: each option of each
 * choice that opens is taken in turn; other steps are passed.
 */
function outcomes(s: GameState, depth = 0): GameState[] {
  for (let i = 0; i < 200; i++) {
    if (atAction(s) || s.done) return [s];
    if (s.pendingChoice) break;
    s = step(s, passive(s));
  }
  if (!s.pendingChoice) throw new Error(`no action reached (${s.timingKey})`);
  if (depth > 6) throw new Error(`too many choices (${s.timingKey})`);
  const from = s;
  return from.pendingChoice!.options.flatMap((o) =>
    outcomes(step(from, { type: "choose_option", optionId: o.id }), depth + 1),
  );
}

const counters = (s: GameState, id: string) =>
  s.cards[id]?.advancementCounters ?? 0;

/** One card under test: how its event is reached, and what it prints. */
interface Case {
  /** The card's title. */
  title: string;
  /** A facedown card that can be advanced, and one that cannot. */
  can: string;
  cannot: string;
  /**
   * The state right after the card's event (the operation played, the
   * ability used, the trigger opened), with `hidden` installed facedown as
   * `hidden-card`.
   */
  build: (hidden: string) => GameState;
  /** The Corp's answers before it is asked where the counters go. */
  before: readonly Answer[];
  /** The most counters the printed text lets the Corp put on `hidden-card`. */
  printed: number;
  /** The printed sentence `printed` comes from. */
  text: string;
}

/** The Corp's first turn, `hidden` dealt into HQ as `hidden-card`. */
function start(cards: Parameters<typeof newGame>[0], hidden: string) {
  const s = newGame(cards);
  putCard(s, hidden, "corp:hq", { id: HIDDEN });
  return s;
}

const reconstructionContract: Case = {
  title: "Reconstruction Contract",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start(
      {
        hq: ["reconstruction-contract", "scorched-earth"],
        // Enough cards in the grip that 4 meat damage does not flatline.
        grip: Array<string>(5).fill("sure-gamble"),
      },
      hidden,
    );
    // Scorched Earth is played only if the Runner is tagged; how the
    // Runner got the tag is not what this test is about.
    s.runner.tags = 1;
    s = corpInstall(s, "reconstruction-contract-1", "new");
    s = rez(s, "reconstruction-contract-1");
    s = corpInstall(s, HIDDEN, "new");
    s = play(s, "scorched-earth-1");
    // "you may place 1 advancement token on Reconstruction Contract"
    s = act(s, { type: "choose_option", optionId: "accept" });
    const trash = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === "reconstruction-contract-1",
    );
    if (!trash) throw new Error("Reconstruction Contract's [trash] ability");
    return act(s, trash);
  },
  before: [],
  printed: 1,
  text: "Move any number of advancement tokens from Reconstruction Contract to a card that can be advanced.",
};

const redPlanetCouriers: Case = {
  title: "Red Planet Couriers",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["project-atlas", "red-planet-couriers"] }, hidden);
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, HIDDEN, "new");
    s = advance(s, ATLAS);
    // Turn 3: three clicks and the 5 credits it costs.
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    return play(s, "red-planet-couriers-1");
  },
  before: [],
  printed: 1,
  text: "Move all advancement tokens from all installed cards to 1 card that can be advanced.",
};

const constellationProtocol: Case = {
  title: "Constellation Protocol",
  can: "ice-wall",
  cannot: "enigma",
  build(hidden) {
    let s = start({ hq: ["constellation-protocol", "ice-wall"] }, hidden);
    s = corpInstall(s, "constellation-protocol-1", "new");
    s = rez(s, "constellation-protocol-1");
    s = corpInstall(s, "ice-wall-1", "new");
    s = corpInstall(s, HIDDEN, "new");
    s = endTurn(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    // Turn 2 begins: no ice has a token yet, so the Corp declines.
    s = drive(s, atCorpAction);
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = toCorpAction(s);
    s = advance(s, "ice-wall-1");
    // Ice Wall is rezzed as the Runner approaches it, so it is faceup.
    s = toRunnerAction(endTurn(s));
    s = startRun(s, serverOf(s, "ice-wall-1"), "encounter_ice", 0, {
      rez: ["ice-wall-1"],
    });
    s = passRun(s);
    while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    // Turn 3 begins: the "you may" is open.
    return drive(s, atCorpAction);
  },
  before: [byId("accept")],
  printed: 1,
  text: "When your turn begins, you may move an advancement token from a piece of ice to an installed piece of ice that can be advanced.",
};

const awardBait: Case = {
  title: "Award Bait",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["award-bait"] }, hidden);
    s = corpInstall(s, HIDDEN, "new");
    s = startRun(endTurn(s), "hq", "breach", null);
    return accessFromHq(s, "award-bait-1");
  },
  before: [byId("accept")],
  printed: 2,
  text: "When the Runner accesses this agenda, you may place up to 2 advancement counters on 1 installed card you can advance.",
};

const shipmentFromKaguya: Case = {
  title: "Shipment from Kaguya",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["shipment-from-kaguya"] }, hidden);
    s = corpInstall(s, HIDDEN, "new");
    return play(s, "shipment-from-kaguya-1");
  },
  before: [],
  printed: 1,
  text: "Place 1 advancement token on each of up to 2 different installed cards that can be advanced.",
};

const businessAsUsual: Case = {
  title: "Business As Usual",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["business-as-usual"] }, hidden);
    s = corpInstall(s, HIDDEN, "new");
    return play(s, "business-as-usual-1");
  },
  // The first mode.
  before: [byId("adv")],
  printed: 1,
  text: "Place 1 advancement counter on each of up to 2 installed cards you can advance.",
};

const floodTheMarket: Case = {
  title: "Flood the Market",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["flood-the-market", "enigma"] }, hidden);
    s = corpInstall(s, HIDDEN, "new");
    // One remote server with a card in its root, protected by ice.
    s = corpInstall(s, "enigma-1", { ice: serverOf(s, HIDDEN) });
    s = toCorpAction(endTurn(s));
    return play(s, "flood-the-market-1");
  },
  before: [],
  printed: 1,
  text: "Choose 1 installed card you can advance. Place 1 advancement counter on that card for each remote server that has a card in its root and is protected by ice.",
};

const audacity: Case = {
  title: "Audacity",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    // At least 2 other cards in HQ when it is played.
    let s = start({ hq: ["audacity", "hedge-fund", "hedge-fund"] }, hidden);
    s = corpInstall(s, HIDDEN, "new");
    return play(s, "audacity-1");
  },
  before: [],
  printed: 2,
  text: "Place a total of 2 advancement counters on installed cards you can advance.",
};

const success: Case = {
  title: "Success",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["hostile-takeover", "success"] }, hidden);
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, HIDDEN, "new");
    s = advance(s, "hostile-takeover-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "hostile-takeover-1");
    s = score(s, "hostile-takeover-1");
    // A when-scored choice open to both seats; the Corp declines it.
    s = act(s, { type: "choose_option", optionId: "decline" });
    // Turn 3: three clicks for Success; Hostile Takeover is forfeited.
    s = toCorpAction(endTurn(s));
    return play(s, "success-1");
  },
  before: [],
  // Hostile Takeover's advancement requirement is 2.
  printed: 2,
  text: "Advance a card X times. X equals the advancement requirement of the agenda just forfeited.",
};

const hollywoodRenovation: Case = {
  title: "Hollywood Renovation",
  can: "hostile-takeover",
  cannot: "pad-campaign",
  build(hidden) {
    let s = start({ hq: ["hollywood-renovation"] }, hidden);
    s = corpInstall(s, "hollywood-renovation-1", "new");
    s = corpInstall(s, HIDDEN, "new");
    return advance(s, "hollywood-renovation-1");
  },
  before: [],
  printed: 1,
  text: "Whenever you advance Hollywood Renovation, you may place 1 advancement token on another card that can be advanced",
};

const CASES: readonly Case[] = [
  reconstructionContract,
  redPlanetCouriers,
  constellationProtocol,
  awardBait,
  shipmentFromKaguya,
  businessAsUsual,
  floodTheMarket,
  audacity,
  success,
  hollywoodRenovation,
];

/**
 * Red Planet Couriers always has Project Atlas, with the counter, to move
 * it to, so no game of it has no card that can take the counters.
 */
const NO_TARGET_CASES = CASES.filter((c) => c !== redPlanetCouriers);

describe.each(CASES)(
  "$title with a facedown card installed: the Runner and a spectator see the same choice whatever the facedown card is (CR 10.2.2a, 10.2.2b, 1.18.3)",
  (c) => {
    it(`control: with ${c.can} facedown, the Corp can put ${c.printed} counter(s) on it ("${c.text}")`, () => {
      const most = Math.max(
        ...outcomes(c.build(c.can)).map((end) => counters(end, HIDDEN)),
      );
      expect(most, `the most counters the Corp can put on ${c.can}`).toBe(
        c.printed,
      );
    });

    it(`the Runner sees the same ${c.title} choice whatever the facedown card is, ${c.can} or ${c.cannot} (CR 10.2.2a)`, () => {
      const can = walk(c.build(c.can), c.before);
      const cannot = walk(c.build(c.cannot), c.before);
      expectSameViews(can.views, cannot.views);
    });
  },
);

describe.each(NO_TARGET_CASES)(
  "$title when no installed card can take the counters: the Corp is still asked, and play goes on (CR 10.2.2b, 1.2.4)",
  (c) => {
    it(`with ${c.cannot} facedown, the Corp is still asked where the counters go, and whatever it answers no counter lands on it and play reaches the next action (CR 10.2.2b, 1.2.4)`, () => {
      const { end } = walk(c.build(c.cannot), c.before);
      expect(
        end.pendingChoice?.chooser,
        `after the event${c.before.length ? " and the Corp's first answer" : ""}, a choice for the Corp is open`,
      ).toBe("corp");
      // No installed card can be advanced, so no answer may place any.
      for (const after of outcomes(end)) {
        expect(after.done, "the game goes on").toBe(false);
        expect(counters(after, HIDDEN), `counters on ${c.cannot}`).toBe(0);
      }
    });
  },
);

/**
 * The later pick of a card that places on more than one card: Project
 * Atlas and the facedown card are installed, and the Corp puts the first
 * counter on Project Atlas, so it is asked again.
 */
describe.each([
  {
    title: "Shipment from Kaguya",
    build(hidden: string) {
      let s = start({ hq: ["project-atlas", "shipment-from-kaguya"] }, hidden);
      s = corpInstall(s, ATLAS, "new");
      s = corpInstall(s, HIDDEN, "new");
      return play(s, "shipment-from-kaguya-1");
    },
  },
  {
    title: "Audacity",
    build(hidden: string) {
      let s = start(
        { hq: ["project-atlas", "audacity", "hedge-fund", "hedge-fund"] },
        hidden,
      );
      s = corpInstall(s, ATLAS, "new");
      s = corpInstall(s, HIDDEN, "new");
      return play(s, "audacity-1");
    },
  },
])(
  "$title's second pick, with Project Atlas and a facedown card installed (CR 10.2.2a, 1.15.2)",
  (c) => {
    it(`control: after 1 counter on Project Atlas, the Corp is asked again with Hostile Takeover facedown`, () => {
      const { end } = walk(c.build("hostile-takeover"), [oneOnAtlas]);
      expect(end.pendingChoice?.chooser, "a second choice for the Corp").toBe(
        "corp",
      );
    });

    it(`the Runner sees the same ${c.title} choices, the first pick and the second, whatever the facedown card is, Hostile Takeover or PAD Campaign (CR 10.2.2a)`, () => {
      const can = walk(c.build("hostile-takeover"), [oneOnAtlas]);
      const cannot = walk(c.build("pad-campaign"), [oneOnAtlas]);
      expectSameViews(can.views, cannot.views);
    });
  },
);
