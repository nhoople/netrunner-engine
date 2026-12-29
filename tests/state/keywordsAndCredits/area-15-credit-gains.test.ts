/**
 * Which credit gains the cards that watch them answer (CR 1.10.3a, 9.6.2,
 * 9.6.5a): whichever card's ability makes the Corp gain credits, PAD Tap,
 * NASX and The Zwicky Group see it. Written from the Comprehensive Rules and
 * the printed cards alone.
 *
 * Every scene starts from the game builder, with the watching card in place
 * by the end of the first turn. Set directly: the credit pools, for the
 * setup and just before the gain, and the Runner's tags or the Corp's bad publicity where a card
 * counts them, since how those numbers got there is not the subject.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runToAccess,
  runnerInstall,
  score,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { startRunAt } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type Move = (s: GameState) => GameState;

/** One card that makes the Corp gain credits, and the way to that gain. */
interface Scene {
  card: string;
  /** The credits the card's printed text gives here. */
  gain: number;
  /** The credits the Corp pays on the way from `setup` to the gain. */
  cost?: number;
  deal: Deal;
  /** The Runner's tags, or the Corp's bad publicity, just before the gain. */
  tags?: number;
  badPublicity?: number;
  /** The Runner's credits just before the gain (default: `RUNNER_CREDITS`). */
  runnerCredits?: number;
  /** From the Runner's first turn to just before the gain (default: the Corp's second turn). */
  setup?: Move;
  /** Makes the gain, and stops there. */
  gains: Move;
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

const CORP_CREDITS = 9;
const RUNNER_CREDITS = 9;

const nextCorp: Move = (s) => toCorpAction(endTurn(s));
const nextRunner: Move = (s) => toRunnerAction(endTurn(s));

/** The Corp's second turn, with each asset or upgrade installed in a new remote and rezzed. */
const withRezzed =
  (...ids: string[]): Move =>
  (s) =>
    ids.reduce((x, id) => rez(corpInstall(x, id, "new"), id), nextCorp(s));
/** The Runner's second turn, with those cards rezzed. */
const thenRunner =
  (setup: Move): Move =>
  (s) =>
    nextRunner(setup(s));

/** From the Runner's turn, take a credit with each click left; stop when a choice opens or the Corp may act. */
const corpTurnBegins: Move = (s) => {
  while (s.timingKey === "runner.takeAction" && !s.pendingChoice) {
    s = step(s, { type: "basic_gain_credit" });
    s = walk(s, (x) => !!x.pendingChoice || x.timingKey.endsWith("takeAction"));
  }
  return s;
};

/** From the Runner's first turn, install the agenda and advance it to 3 counters over two Corp turns. */
const advancedTo3 =
  (id: string): Move =>
  (s) => {
    s = corpInstall(nextCorp(s), id, "new");
    s = nextCorp(advance(advance(s, id), id));
    return advance(s, id);
  };

const runArchives: Move = (s) =>
  passRun(act(s, { type: "basic_run", serverId: "archives" }));

/** From the Runner's turn, run HQ and let the Corp rez its one piece of ice; the ice ends the run. */
const runHqRezzing =
  (ice: string): Move =>
  (s) =>
    passRun(startRunAt(s, "hq", "encounter_ice", 0, { rez: [ice] }));

const click =
  (cardId: string, abilityId: string): Move =>
  (s) =>
    act(s, { type: "use_paid_ability", cardId, abilityId });

/** Cerebral Cast: the Runner spends 0 credits and the Corp spends `corp`. */
const cerebralCast =
  (corp: number): Move =>
  (s) => {
    s = play(s, "cerebral-cast-1");
    s = step(s, { type: "psi_runner_bid", amount: 0 });
    return step(s, { type: "psi_corp_bid", amount: corp });
  };

/** The Corp's "you may gain": say yes if the credits did not come without asking. */
const mayGain = (s: GameState, before: GameState) =>
  s.corp.credits === before.corp.credits ? takeOffer(s) : s;

/** An identity that does nothing when the Corp scores an agenda (the game builder's default one does). */
const GAGARIN = "gagarin-deep-space-expanding-the-horizon";

const CARDS: Scene[] = [
  {
    card: "Market Forces, with the Runner tagged once",
    gain: 3,
    deal: { hq: ["market-forces"] },
    tags: 1,
    gains: (s) => play(s, "market-forces-1"),
  },
  {
    card: "Peer Review",
    gain: 7,
    cost: 4,
    deal: { hq: ["peer-review"] },
    // It asks which card stays hidden, and then the Corp gains.
    gains: (s) => takeOffer(play(s, "peer-review-1"), "corp-asset-1"),
  },
  {
    card: "Standard Procedure, naming event with 2 in the grip",
    gain: 4,
    deal: {
      hq: ["standard-procedure"],
      grip: ["sure-gamble", "sure-gamble"],
    },
    setup: (s) => nextCorp(runArchives(s)),
    gains: (s) => takeOffer(play(s, "standard-procedure-1"), "sp:event"),
  },
  {
    card: "Sacrifice, forfeiting a 2-point agenda with 2 bad publicity",
    gain: 2,
    deal: { corpIdentity: GAGARIN, hq: ["project-atlas", "sacrifice"] },
    badPublicity: 2,
    setup: (s) => score(advancedTo3("project-atlas-1")(s), "project-atlas-1"),
    gains: (s) => play(s, "sacrifice-1"),
  },
  {
    card: "Product Recall, trashing Hokusai Grid",
    gain: 4,
    deal: { hq: ["product-recall", "hokusai-grid"] },
    setup: withRezzed("hokusai-grid-1"),
    gains: (s) => play(s, "product-recall-1"),
  },
  {
    card: "Reuse, trashing 1 card",
    gain: 2,
    deal: { hq: ["reuse", "ice-wall"] },
    gains: (s) =>
      choose(
        choose(play(s, "reuse-1"), "reuse-trash:ice-wall-1"),
        "reuse-done",
      ),
  },
  {
    card: "Back Channels, on a card with 1 advancement counter",
    gain: 3,
    deal: { hq: ["back-channels", "project-atlas"] },
    setup: (s) =>
      advance(
        corpInstall(nextCorp(s), "project-atlas-1", "new"),
        "project-atlas-1",
      ),
    gains: (s) => takeOffer(play(s, "back-channels-1"), "Project Atlas"),
  },
  {
    card: "Targeted Marketing, when the Runner plays the named event",
    gain: 10,
    deal: { hq: ["targeted-marketing"], grip: ["sure-gamble"] },
    setup: thenRunner((s) =>
      act(play(nextCorp(s), "targeted-marketing-1"), {
        type: "choose_option",
        optionId: "tm:sure-gamble",
      }),
    ),
    gains: (s) => play(s, "sure-gamble-1"),
  },
  {
    card: "Targeted Marketing, when the Runner installs the named resource",
    gain: 10,
    deal: { hq: ["targeted-marketing"], grip: ["daily-casts"] },
    setup: thenRunner((s) =>
      act(play(nextCorp(s), "targeted-marketing-1"), {
        type: "choose_option",
        optionId: "tm:daily-casts",
      }),
    ),
    gains: (s) => runnerInstall(s, "daily-casts-1"),
  },
  {
    card: "Too Big to Fail",
    gain: 7,
    deal: { hq: ["too-big-to-fail"] },
    gains: (s) => play(s, "too-big-to-fail-1"),
  },
  {
    card: "Encrypted Portals, scored with 1 rezzed code gate",
    gain: 1,
    deal: { corpIdentity: GAGARIN, hq: ["enigma", "encrypted-portals"] },
    setup: (s) => {
      s = corpInstall(nextCorp(s), "enigma-1", { ice: "hq" });
      s = runHqRezzing("enigma-1")(nextRunner(s));
      return advancedTo3("encrypted-portals-1")(s);
    },
    gains: (s) => score(s, "encrypted-portals-1"),
  },
  {
    card: "Death and Taxes, when the Runner installs a card",
    gain: 1,
    deal: { hq: ["death-and-taxes"], grip: ["daily-casts"] },
    setup: thenRunner((s) => play(nextCorp(s), "death-and-taxes-1")),
    gains: (s) => mayGain(runnerInstall(s, "daily-casts-1"), s),
  },
  {
    card: "Hyoubu Research Facility, when 1 secretly spent credit is revealed",
    gain: 1,
    cost: 2, // 1 to play Cerebral Cast, 1 spent secretly
    deal: { hq: ["hyoubu-research-facility", "cerebral-cast"] },
    setup: (s) => withRezzed("hyoubu-research-facility-1")(runArchives(s)),
    gains: cerebralCast(1),
  },
  {
    card: "Personalized Portal, with 4 cards in the grip",
    gain: 2,
    deal: {
      hq: ["personalized-portal"],
      grip: ["sure-gamble", "sure-gamble"],
    },
    setup: thenRunner(withRezzed("personalized-portal-1")),
    gains: (s) => takeOffer(corpTurnBegins(s)),
  },
  {
    card: "Reality Threedee, with the Runner not tagged",
    gain: 1,
    deal: { hq: ["reality-threedee"] },
    setup: thenRunner(withRezzed("reality-threedee-1")),
    gains: corpTurnBegins,
  },
  {
    card: "Reality Threedee, with the Runner tagged",
    gain: 2,
    deal: { hq: ["reality-threedee"] },
    tags: 1,
    setup: thenRunner(withRezzed("reality-threedee-1")),
    gains: corpTurnBegins,
  },
  {
    card: "Sundew, on the Runner's first click",
    gain: 2,
    deal: { hq: ["sundew"] },
    setup: thenRunner(withRezzed("sundew-1")),
    gains: (s) => step(s, { type: "basic_gain_credit" }),
  },
  {
    card: "Mark Yale, trashed for its ability",
    gain: 2,
    deal: { hq: ["mark-yale"] },
    setup: withRezzed("mark-yale-1"),
    gains: click("mark-yale-1", "mark-yale-trash"),
  },
  {
    card: "Mitra Aman, trashed as the Runner approaches ice",
    gain: 3,
    deal: { hq: ["mitra-aman", "ice-wall"] },
    setup: thenRunner((s) => {
      s = corpInstall(nextCorp(s), "ice-wall-1", { ice: "hq" });
      s = corpInstall(s, "mitra-aman-1", { root: "hq" });
      return rez(s, "mitra-aman-1");
    }),
    gains: (s) => {
      s = step(s, { type: "basic_run", serverId: "hq" });
      s = takeOffer(walk(s, (x) => !!x.pendingChoice));
      // The swap is part of the same instruction: the Corp makes none.
      return s.pendingChoice?.chooser === "corp" ? declineOffer(s) : s;
    },
  },
  {
    card: "Yakov Erikovich Avdakov, when the Runner trashes it",
    gain: 2,
    deal: { hq: ["yakov-erikovich-avdakov"] },
    setup: (s) => {
      const id = "yakov-erikovich-avdakov-1";
      s = nextRunner(withRezzed(id)(s));
      return runToAccess(s, serverOf(s, id), id);
    },
    gains: (s) =>
      step(s, {
        type: "trash_accessed",
        cardId: "yakov-erikovich-avdakov-1",
      }),
  },
  {
    card: "Haas-Bioroid: Engineering the Future, on the first install",
    gain: 1,
    deal: {
      corpIdentity: "haas-bioroid-engineering-the-future",
      hq: ["ice-wall"],
    },
    gains: (s) => corpInstall(s, "ice-wall-1", { ice: "hq" }),
  },
  {
    card: "Nuvem SA, trashing the top card of R&D after an operation",
    gain: 2,
    deal: {
      corpIdentity: "nuvem-sa-law-of-the-land",
      hq: ["anonymous-tip"],
      rd: Array<string>(6).fill("ice-wall"),
    },
    gains: (s) => choose(play(s, "anonymous-tip-1"), "trash-top"),
  },
];

/** More Corp cards that print a gain, one for each way the condition reads. */
const MORE_CARDS: Scene[] = [
  {
    card: "Commercialization, on ice with 1 advancement counter",
    gain: 1,
    deal: { hq: ["commercialization", "ice-wall"] },
    setup: (s) =>
      advance(
        corpInstall(nextCorp(s), "ice-wall-1", { ice: "hq" }),
        "ice-wall-1",
      ),
    gains: (s) => {
      s = play(s, "commercialization-1");
      return s.pendingChoice?.chooser === "corp" ? takeOffer(s) : s;
    },
  },
  {
    card: "Mass Commercialization, with 1 advanced card",
    gain: 2,
    deal: { hq: ["mass-commercialization", "ice-wall"] },
    setup: (s) =>
      advance(
        corpInstall(nextCorp(s), "ice-wall-1", { ice: "hq" }),
        "ice-wall-1",
      ),
    gains: (s) => play(s, "mass-commercialization-1"),
  },
  {
    card: "Sweeps Week, with 3 cards in the grip",
    gain: 3,
    cost: 1,
    deal: { hq: ["sweeps-week"], grip: ["sure-gamble", "sure-gamble"] },
    gains: (s) => play(s, "sweeps-week-1"),
  },
  {
    card: "Your Digital Life, with 2 cards left in HQ",
    gain: 2,
    cost: 2,
    deal: { hq: ["your-digital-life"] },
    gains: (s) => play(s, "your-digital-life-1"),
  },
  {
    card: "Celebrity Gift, revealing 1 card",
    gain: 2,
    cost: 3,
    deal: { hq: ["celebrity-gift", "ice-wall"] },
    gains: (s) =>
      choose(
        takeOffer(play(s, "celebrity-gift-1"), "choose-card:ice-wall-1"),
        "choose-cards-done",
      ),
  },
  {
    card: "Liquidation, trashing 1 rezzed card",
    gain: 3,
    cost: 1,
    deal: { hq: ["liquidation", "hokusai-grid"] },
    setup: (s) => nextCorp(nextRunner(withRezzed("hokusai-grid-1")(s))),
    gains: (s) => takeOffer(play(s, "liquidation-1"), "liq:hokusai-grid-1"),
  },
  {
    card: "Attitude Adjustment, revealing 1 agenda",
    gain: 2,
    cost: 2,
    deal: { hq: ["attitude-adjustment", "project-atlas"] },
    gains: (s) =>
      choose(
        takeOffer(play(s, "attitude-adjustment-1"), "Reveal Project Atlas"),
        "done-agendas",
      ),
  },
  {
    card: "Superior Cyberwalls, scored with 1 rezzed barrier",
    gain: 1,
    deal: { corpIdentity: GAGARIN, hq: ["ice-wall", "superior-cyberwalls"] },
    setup: (s) => {
      s = corpInstall(nextCorp(s), "ice-wall-1", { ice: "hq" });
      s = runHqRezzing("ice-wall-1")(nextRunner(s));
      return advancedTo3("superior-cyberwalls-1")(s);
    },
    gains: (s) => score(s, "superior-cyberwalls-1"),
  },
  {
    card: "Oaktown Renovation, advanced for the first time",
    gain: 2,
    cost: 1,
    deal: { hq: ["oaktown-renovation"] },
    setup: (s) => corpInstall(nextCorp(s), "oaktown-renovation-1", "new"),
    gains: (s) => advance(s, "oaktown-renovation-1"),
  },
  {
    card: "Paywall Implementation, on a successful run",
    gain: 1,
    deal: { hq: ["paywall-implementation"] },
    setup: thenRunner((s) => play(nextCorp(s), "paywall-implementation-1")),
    gains: runArchives,
  },
  {
    card: "Rolling Brownout, when the Runner plays an event",
    gain: 1,
    deal: { hq: ["rolling-brownout"], grip: ["sure-gamble"] },
    setup: thenRunner((s) => play(nextCorp(s), "rolling-brownout-1")),
    gains: (s) => play(s, "sure-gamble-1"),
  },
  {
    card: "Turtlebacks, when the Corp creates a server",
    gain: 1,
    deal: { hq: ["turtlebacks", "hokusai-grid"] },
    setup: withRezzed("turtlebacks-1"),
    gains: (s) => corpInstall(s, "hokusai-grid-1", "new"),
  },
  {
    card: "CPC Generator, when the Runner clicks for a credit",
    gain: 1,
    deal: { hq: ["cpc-generator"] },
    setup: thenRunner(withRezzed("cpc-generator-1")),
    gains: (s) => step(s, { type: "basic_gain_credit" }),
  },
  {
    card: "TechnoCo, when the Runner installs a program",
    gain: 1,
    deal: { hq: ["technoco"], grip: ["corroder"] },
    setup: thenRunner(withRezzed("technoco-1")),
    gains: (s) => mayGain(runnerInstall(s, "corroder-1"), s),
  },
  {
    card: "Tiered Subscription, when a run begins",
    gain: 1,
    deal: { hq: ["tiered-subscription"] },
    setup: thenRunner(withRezzed("tiered-subscription-1")),
    gains: (s) => step(s, { type: "basic_run", serverId: "archives" }),
  },
  {
    card: "Neotokyo Grid, when a card in its server is advanced",
    gain: 1,
    cost: 1,
    deal: { hq: ["neotokyo-grid", "project-atlas"] },
    setup: (s) => {
      s = withRezzed("neotokyo-grid-1")(s);
      return corpInstall(s, "project-atlas-1", {
        root: serverOf(s, "neotokyo-grid-1"),
      });
    },
    gains: (s) => advance(s, "project-atlas-1"),
  },
  {
    card: "Mark Yale, when the Corp spends the agenda counter on Project Atlas",
    gain: 1,
    deal: { corpIdentity: GAGARIN, hq: ["mark-yale", "project-atlas"] },
    setup: (s) => {
      s = nextRunner(withRezzed("mark-yale-1")(s));
      s = advancedTo3("project-atlas-1")(s);
      // The fourth advancement counter gives Project Atlas its agenda counter.
      return score(advance(nextCorp(s), "project-atlas-1"), "project-atlas-1");
    },
    gains: click("project-atlas-1", "atlas-search"),
  },
  {
    card: "The Outfit, when the Corp rezzes Reality Threedee",
    gain: 3,
    deal: {
      corpIdentity: "the-outfit-family-owned-and-operated",
      hq: ["reality-threedee"],
    },
    setup: (s) => corpInstall(nextCorp(s), "reality-threedee-1", "new"),
    gains: (s) => rez(s, "reality-threedee-1"),
  },
  {
    card: "Nisei Division, when secretly spent credits are revealed",
    gain: 1,
    cost: 1,
    deal: {
      corpIdentity: "nisei-division-the-next-generation",
      hq: ["cerebral-cast"],
    },
    setup: (s) => nextCorp(runArchives(s)),
    gains: cerebralCast(0),
  },
];

/** The scene, played to just before its gain, with `reader` watching. */
type Reader = "pad-tap" | "nasx" | "zwicky" | "none";
function ready(scene: Scene, reader: Reader): GameState {
  const { deal } = scene;
  let s = newGame({
    ...deal,
    hq: [...(deal.hq ?? []), ...(reader === "nasx" ? ["nasx"] : [])],
    grip: [...(deal.grip ?? []), ...(reader === "pad-tap" ? ["pad-tap"] : [])],
    ...(reader === "zwicky"
      ? { corpIdentity: "the-zwicky-group-invisible-hands" }
      : {}),
  });
  if (reader === "nasx") s = rez(corpInstall(s, "nasx-1", "new"), "nasx-1");
  s = endTurn(s);
  if (reader === "pad-tap") s = runnerInstall(s, "pad-tap-1");
  s.corp.credits = 20; // enough to install, rez and advance in the setup
  s = (scene.setup ?? nextCorp)(s);
  s.corp.credits = CORP_CREDITS;
  s.runner.credits = scene.runnerCredits ?? RUNNER_CREDITS;
  s.runner.tags = scene.tags ?? 0;
  s.corp.badPublicity = scene.badPublicity ?? 0;
  return s;
}

/** Who is asked now, and whether `optionId` is among their options. */
const offer = (s: GameState, optionId: string) => ({
  asked: s.pendingChoice?.chooser,
  offered: !!s.pendingChoice?.options.some((o) => o.id === optionId),
});

/** The scene's gain, checked: the Corp has the printed credits. */
function gained(scene: Scene, reader: Reader): GameState {
  const s = scene.gains(ready(scene, reader));
  expect(s.corp.credits, "the Corp's credits after the gain").toBe(
    CORP_CREDITS - (scene.cost ?? 0) + scene.gain,
  );
  return s;
}

const PAD = "pad-tap:gain";
const NASX = "nasx-power:2";
const ZWICKY = "draw";

/** The scenes whose name starts with one of `cards`, as table rows. */
const rows = (...cards: string[]) =>
  ALL.filter((c) => cards.some((name) => c.card.startsWith(name))).map(
    (c) => [c.card, c.gain, c] as const,
  );

const HEDGE_FUND: Scene = {
  card: "Hedge Fund",
  gain: 9,
  cost: 5,
  deal: { hq: ["hedge-fund"] },
  gains: (s) => play(s, "hedge-fund-1"),
};

const ALL = [HEDGE_FUND, ...CARDS, ...MORE_CARDS];

/** Moments that give the Corp no credits through a card's ability. */
const NO_GAINS: Scene[] = [
  {
    card: "Market Forces, against a Runner with 0 credits",
    gain: 0,
    deal: { hq: ["market-forces"] },
    tags: 1,
    runnerCredits: 0,
    gains: (s) => play(s, "market-forces-1"),
  },
  {
    card: "Standard Procedure, naming a type the grip does not hold",
    gain: 0,
    deal: {
      hq: ["standard-procedure"],
      grip: ["sure-gamble", "sure-gamble"],
    },
    setup: (s) => nextCorp(runArchives(s)),
    gains: (s) => takeOffer(play(s, "standard-procedure-1"), "sp:hardware"),
  },
  {
    card: "Encrypted Portals, scored with no rezzed code gate",
    gain: 0,
    deal: { corpIdentity: GAGARIN, hq: ["encrypted-portals"] },
    setup: advancedTo3("encrypted-portals-1"),
    gains: (s) => score(s, "encrypted-portals-1"),
  },
  {
    card: "Hyoubu Research Facility, when 0 secretly spent credits are revealed",
    gain: 0,
    cost: 1, // to play Cerebral Cast
    deal: { hq: ["hyoubu-research-facility", "cerebral-cast"] },
    setup: (s) => withRezzed("hyoubu-research-facility-1")(runArchives(s)),
    gains: cerebralCast(0),
  },
  {
    card: "The basic action for 1 credit",
    gain: 1,
    deal: {},
    gains: (s) => act(s, { type: "basic_gain_credit" }),
  },
];

describe("PAD Tap answers the Corp's first gain through any card's ability (CR 1.10.3a, 9.6.2)", () => {
  it.each(ALL.map((c) => [c.card, c.gain, c] as const))(
    "%s: the Corp gains %i, and the Runner may gain 1 (CR 9.6.5a)",
    (_card, _gain, scene) => {
      const s = gained(scene, "pad-tap");
      expect(offer(s, PAD)).toEqual({ asked: "runner", offered: true });
      // The rest of the event may move credits too, so compare with a no.
      const yes = choose(s, PAD);
      const no = choose(s, "decline");
      expect(yes.runner.credits - no.runner.credits).toBe(1);
      expect(yes.corp.credits).toBe(no.corp.credits);
    },
    20_000,
  );

  it.each(NO_GAINS.map((c) => [c.card, c] as const))(
    "%s offers the Runner nothing (CR 1.10.3a, 9.12.2b)",
    (_card, scene) => {
      expect(offer(gained(scene, "pad-tap"), PAD).offered).toBe(false);
    },
  );
});

describe("NASX answers the Corp's gain through any other card's ability (CR 1.10.3a, 9.6.2)", () => {
  it.each(
    rows(
      "Hedge Fund",
      "Market Forces",
      "Back Channels",
      "Too Big to Fail",
      "Hyoubu",
      "Sundew",
      "Haas-Bioroid",
    ),
  )(
    "%s: the Corp gains %i, and may spend 2 for 2 power counters (CR 9.6.5a)",
    (_card, _gain, scene) => {
      const s = gained(scene, "nasx");
      expect(offer(s, NASX)).toEqual({ asked: "corp", offered: true });
      const paid = choose(s, NASX);
      expect(paid.corp.credits).toBe(s.corp.credits - 2);
      expect(paid.cards["nasx-1"]!.powerCounters).toBe(2);
    },
  );

  it.each(NO_GAINS.map((c) => [c.card, c] as const))(
    "%s offers the Corp nothing (CR 1.10.3a, 9.12.2b)",
    (_card, scene) => {
      expect(offer(gained(scene, "nasx"), NASX).offered).toBe(false);
    },
  );
});

describe("The Zwicky Group answers the first gain through an agenda's or operation's ability (CR 1.10.3a, 9.6.2)", () => {
  it.each(
    rows(
      "Hedge Fund",
      "Market Forces",
      "Peer Review",
      "Standard Procedure",
      "Sacrifice",
      "Product Recall",
      "Reuse",
      "Back Channels",
      "Targeted Marketing",
      "Too Big to Fail",
      "Encrypted Portals",
      "Death and Taxes",
      "Commercialization",
      "Mass Commercialization",
      "Sweeps Week",
      "Your Digital Life",
      "Celebrity Gift",
      "Liquidation",
      "Attitude Adjustment",
      "Superior Cyberwalls",
      "Oaktown Renovation",
      "Paywall Implementation",
      "Rolling Brownout",
    ),
  )(
    "%s: the Corp gains %i, and may draw 1 card (CR 9.6.5a)",
    (_card, _gain, scene) => {
      const s = gained(scene, "zwicky");
      expect(offer(s, ZWICKY)).toEqual({ asked: "corp", offered: true });
      const yes = choose(s, ZWICKY);
      const no = choose(s, "decline");
      expect(yes.corp.hand.length - no.corp.hand.length).toBe(1);
      expect(yes.corp.deck.length - no.corp.deck.length).toBe(-1);
    },
  );

  it.each(
    rows(
      "Sundew",
      "Mark Yale, trashed",
      "CPC Generator",
      "Tiered Subscription",
    ),
  )(
    "%s: the Corp gains %i through an asset's ability, and is offered no card (CR 9.6.2)",
    (_card, _gain, scene) => {
      expect(offer(gained(scene, "zwicky"), ZWICKY).offered).toBe(false);
    },
  );

  it.each(NO_GAINS.map((c) => [c.card, c] as const))(
    "%s offers the Corp no card (CR 1.10.3a, 9.12.2b)",
    (_card, scene) => {
      expect(offer(gained(scene, "zwicky"), ZWICKY).offered).toBe(false);
    },
  );

  it("drawn for Paywall Implementation on the Runner's turn, the card is offered again for Hedge Fund on the Corp's (CR 9.3.2b)", () => {
    let s = newGame({
      hq: ["paywall-implementation", "hedge-fund"],
      corpIdentity: "the-zwicky-group-invisible-hands",
    });
    s = runArchives(nextRunner(play(s, "paywall-implementation-1")));
    expect(offer(s, ZWICKY)).toEqual({ asked: "corp", offered: true });
    s = play(nextCorp(toRunnerAction(choose(s, ZWICKY))), "hedge-fund-1");
    expect(offer(s, ZWICKY)).toEqual({ asked: "corp", offered: true });
  });
});

describe("PAD Tap counts the first gain through a card ability each turn (CR 9.3.2b)", () => {
  /** The Corp's second turn with PAD Tap installed and these operations in HQ. */
  const corpTurnWith = (...hq: string[]) =>
    ready(
      {
        card: "",
        gain: 0,
        deal: { hq, grip: ["sure-gamble", "sure-gamble"] },
        tags: 1,
        gains: (s) => s,
      },
      "pad-tap",
    );
  /** The Runner may gain 1 credit now, and does. */
  const usesPadTap: Move = (s) => {
    expect(offer(s, PAD)).toEqual({ asked: "runner", offered: true });
    return choose(s, PAD);
  };

  it.each([
    ["Hedge Fund", "Sweeps Week", "hedge-fund", "sweeps-week"],
    ["Hedge Fund", "Market Forces", "hedge-fund", "market-forces"],
    ["Market Forces", "Hedge Fund", "market-forces", "hedge-fund"],
  ])(
    "used on %s, it is not offered on %s the same turn (CR 9.3.2b)",
    (_first, _second, first, second) => {
      let s = usesPadTap(play(corpTurnWith(first, second), `${first}-1`));
      const before = s.corp.credits;
      s = play(toCorpAction(s), `${second}-1`);
      expect(s.corp.credits, "the second gain").toBeGreaterThan(before);
      expect(offer(s, PAD).offered).toBe(false);
    },
  );

  it("used on one turn, it is offered again on the next turn's first gain (CR 9.3.2b)", () => {
    let s = corpTurnWith("hedge-fund", "sweeps-week");
    s = usesPadTap(play(s, "hedge-fund-1"));
    s = nextCorp(nextRunner(toCorpAction(s)));
    usesPadTap(play(s, "sweeps-week-1"));
  });

  it("the basic action for 1 credit does not use up the first gain: Hedge Fund after it is answered (CR 9.3.2b)", () => {
    const s = act(corpTurnWith("hedge-fund"), { type: "basic_gain_credit" });
    usesPadTap(play(toCorpAction(s), "hedge-fund-1"));
  });

  it("a gain of 0 does not use up the first gain: Hedge Fund after an empty Market Forces is answered (CR 9.12.2b)", () => {
    let s = corpTurnWith("market-forces", "hedge-fund");
    s.runner.credits = 0; // so that Market Forces takes nothing
    s = play(s, "market-forces-1");
    usesPadTap(play(toCorpAction(s), "hedge-fund-1"));
  });

  /**
   * The Runner's first turn, with the cards rezzed or played on the Corp's:
   * the Runner may first take a credit (Sundew's first click) or run
   * Archives (Paywall Implementation), then installs PAD Tap.
   */
  function padTapInstalled(corp: "sundew" | "paywall", gainBefore: boolean) {
    let s = newGame({
      hq: ["sundew", "paywall-implementation", "hedge-fund"],
      grip: ["pad-tap"],
    });
    s.corp.credits = CORP_CREDITS; // enough to rez Sundew
    s = play(s, "paywall-implementation-1");
    if (corp === "sundew")
      s = rez(corpInstall(s, "sundew-1", "new"), "sundew-1");
    s = endTurn(s);
    const before = s.corp.credits;
    if (gainBefore) {
      s =
        corp === "sundew"
          ? toRunnerAction(step(s, { type: "basic_gain_credit" }))
          : toRunnerAction(runArchives(s));
      expect(s.corp.credits, "the gain before PAD Tap").toBe(
        before + (corp === "sundew" ? 2 : 1),
      );
    }
    s = runnerInstall(s, "pad-tap-1");
    return s;
  }

  it.each([
    ["Paywall Implementation", "paywall"],
    ["Sundew", "sundew"],
  ] as const)(
    "installed after %s's gain, it is not offered on the second gain that turn (CR 9.3.2b, 9.6.5b)",
    (_card, corp) => {
      const s = padTapInstalled(corp, true);
      const after = runArchives(s);
      expect(after.corp.credits, "the second gain").toBe(s.corp.credits + 1);
      expect(offer(after, PAD).offered).toBe(false);
    },
  );

  it("used on the Runner's turn, it is offered again on the Corp's own first gain (CR 9.3.2b)", () => {
    let s = usesPadTap(runArchives(padTapInstalled("paywall", false)));
    s = nextCorp(toRunnerAction(s));
    usesPadTap(play(s, "hedge-fund-1"));
  });

  it("control: installed before any gain that turn, it is offered on the first one (CR 9.3.2b)", () => {
    const s = padTapInstalled("paywall", false);
    const after = runArchives(s);
    expect(after.corp.credits, "the first gain").toBe(s.corp.credits + 1);
    usesPadTap(after);
  });
});

describe("a gain counted per card is one gain of the whole amount (CR 9.12.2b, 9.12.2c)", () => {
  /** NASX's offers, each answered by spending nothing, and the pool at each. */
  function nasxOffers(start: GameState): number[] {
    const pools: number[] = [];
    let s = start;
    while (offer(s, NASX).offered) {
      pools.push(s.corp.credits);
      s = choose(s, "decline");
    }
    expect(s.pendingChoice).toBeFalsy();
    return pools;
  }

  it("Liquidation trashing 2 cards: NASX is offered once, after all 6 credits", () => {
    const twoRezzed: Scene = {
      card: "Liquidation, trashing 2 rezzed cards",
      gain: 6,
      cost: 1,
      deal: { hq: ["liquidation", "hokusai-grid", "hokusai-grid"] },
      setup: (s) =>
        nextCorp(
          nextRunner(
            withRezzed("hokusai-grid-2")(withRezzed("hokusai-grid-1")(s)),
          ),
        ),
      gains: (s) =>
        choose(
          takeOffer(
            takeOffer(play(s, "liquidation-1"), "liq:hokusai-grid-1"),
            "liq:hokusai-grid-2",
          ),
          "done",
        ),
    };
    const s = gained(twoRezzed, "nasx");
    expect(nasxOffers(s)).toEqual([CORP_CREDITS - 1 + 6]);
  });

  it("Attitude Adjustment revealing 2 agendas: NASX is offered once, after all 4 credits", () => {
    const twoAgendas: Scene = {
      card: "Attitude Adjustment, revealing 2 agendas",
      gain: 4,
      cost: 2,
      deal: {
        hq: ["attitude-adjustment", "project-atlas", "hostile-takeover"],
      },
      gains: (s) =>
        takeOffer(
          takeOffer(play(s, "attitude-adjustment-1"), "Reveal Project Atlas"),
          "Reveal Hostile Takeover",
        ),
    };
    const s = gained(twoAgendas, "nasx");
    expect(nasxOffers(s)).toEqual([CORP_CREDITS - 2 + 4]);
  });
});

describe("a gain and the sentence after it are two instructions (CR 9.11.3, 10.3.5)", () => {
  it("Anvil: PAD Tap's credit comes before the Runner loses 1 (CR 9.6.5a, 9.11.3)", () => {
    const scene: Scene = {
      card: "Anvil",
      gain: 1,
      deal: { hq: ["anvil"] },
      setup: (s) =>
        nextRunner(corpInstall(nextCorp(s), "anvil-1", { ice: "hq" })),
      gains: runHqRezzing("anvil-1"),
      runnerCredits: 0,
    };
    let s = scene.gains(ready(scene, "pad-tap"));
    expect(offer(s, PAD)).toEqual({ asked: "runner", offered: true });
    // The second sentence has not resolved: there is nothing to lose yet.
    s = choose(s, PAD);
    expect(s.runner.credits).toBe(0);
  });

  it("Predictive Planogram, both options: The Zwicky Group draws before the 3 cards (CR 9.11.4g, 9.6.5a)", () => {
    const scene: Scene = {
      card: "Predictive Planogram",
      gain: 3,
      deal: {
        hq: ["predictive-planogram"],
        rd: Array.from({ length: 10 }, () => "hedge-fund"),
      },
      tags: 1,
      gains: (s) => choose(play(s, "predictive-planogram-1"), "both"),
    };
    const s = gained(scene, "zwicky");
    expect(offer(s, ZWICKY)).toEqual({ asked: "corp", offered: true });
    // The second option has not resolved: no card has left R&D for it.
    expect(s.corp.deck.length).toBe(ready(scene, "zwicky").corp.deck.length);
    const before = s.corp.hand.length;
    expect(choose(s, "decline").corp.hand.length - before).toBe(3);
    expect(choose(s, ZWICKY).corp.hand.length - before).toBe(4);
  });
});

describe("one printed sentence is one instruction, with no checkpoint inside it (CR 9.11.1, 9.11.3)", () => {
  it("Stoke the Embers: the counter is placed before PAD Tap is offered its credit", () => {
    const scene: Scene = {
      card: "Stoke the Embers",
      gain: 3,
      deal: {
        hq: ["stoke-the-embers", "ice-wall"],
        corpIdentity: "the-outfit-family-owned-and-operated",
      },
      setup: (s) => {
        s = corpInstall(nextCorp(s), "ice-wall-1", { ice: "hq" });
        s = corpInstall(s, "stoke-the-embers-1", "new");
        s = nextCorp(advance(s, "stoke-the-embers-1"));
        s = advance(advance(s, "stoke-the-embers-1"), "stoke-the-embers-1");
        return advance(s, "stoke-the-embers-1");
      },
      gains: (s) => score(s, "stoke-the-embers-1"),
    };
    let s = gained(scene, "pad-tap");
    // The Corp first picks the card for the counter.
    expect(offer(s, PAD)).toEqual({ asked: "corp", offered: false });
    s = takeOffer(s, "Ice Wall");
    expect(offer(s, PAD)).toEqual({ asked: "runner", offered: true });
    expect(s.cards["ice-wall-1"]?.advancementCounters ?? 0).toBe(1);
  });

  it("Akhet prints two sentences: PAD Tap is offered its credit before the counter is placed (CR 9.6.5a)", () => {
    const scene: Scene = {
      card: "Akhet",
      gain: 1,
      deal: { hq: ["akhet"] },
      setup: (s) =>
        nextRunner(corpInstall(nextCorp(s), "akhet-1", { ice: "hq" })),
      gains: runHqRezzing("akhet-1"),
      cost: 3,
    };
    let s = gained(scene, "pad-tap");
    expect(offer(s, PAD)).toEqual({ asked: "runner", offered: true });
    expect(s.cards["akhet-1"]?.advancementCounters ?? 0).toBe(0);
    s = choose(s, "decline");
    expect(s.cards["akhet-1"]?.advancementCounters ?? 0).toBe(1);
  });

  it("Snare!: the 3 net damage is done before NBN: Reality Plus gains or draws", () => {
    let s = newGame({
      hq: ["snare"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
      corpIdentity: "nbn-reality-plus",
    });
    s = endTurn(corpInstall(s, "snare-1", "new"));
    const grip = s.runner.hand.length;
    s = walk(
      runToAccess(s, serverOf(s, "snare-1"), "snare-1"),
      (x) => !!x.pendingChoice,
    );
    s = choose(s, "pay");
    if (s.pendingDamage) s = act(s, { type: "accept_damage" });
    expect(offer(s, "gain2")).toEqual({ asked: "corp", offered: true });
    expect(s.runner.tags).toBe(1);
    expect(s.runner.hand.length).toBe(grip - 3);
  });
});

describe("what a subroutine triggers resolves before the next subroutine (CR 9.11.2, 10.3.5)", () => {
  it("Negotiator: PAD Tap is offered its credit before a program is trashed", () => {
    const scene: Scene = {
      card: "Negotiator",
      gain: 2,
      deal: { hq: ["negotiator"], grip: ["corroder"] },
      setup: (s) =>
        runnerInstall(
          nextRunner(corpInstall(nextCorp(s), "negotiator-1", { ice: "hq" })),
          "corroder-1",
        ),
      gains: (s) => runHqRezzing("negotiator-1")(toRunnerAction(s)),
    };
    const s = scene.gains(ready(scene, "pad-tap"));
    expect(offer(s, PAD)).toEqual({ asked: "runner", offered: true });
    expect(s.runner.installed).toContain("corroder-1");
    // Then the second subroutine resolves.
    expect(choose(s, PAD).runner.installed).not.toContain("corroder-1");
  });
});

describe("a card drawn while another draw waits is in hand before the next ability (CR 8.4.5c, 9.2.8d)", () => {
  it("The Zwicky Group's drawn agenda is in HQ when NASX is asked, after Political Dealings was", () => {
    const scene: Scene = {
      card: "Green Level Clearance",
      gain: 3,
      deal: {
        hq: ["green-level-clearance", "political-dealings", "nasx"],
        // Two turn draws, then the operation's card, then The Zwicky Group's.
        rd: Array.from({ length: 8 }, (_, i) =>
          i === 3 ? "priority-requisition" : "hedge-fund",
        ),
      },
      setup: (s) =>
        ["political-dealings-1", "nasx-1"].reduce(
          (at, id) => rez(corpInstall(at, id, "new"), id),
          nextCorp(s),
        ),
      gains: (s) => play(s, "green-level-clearance-1"),
    };
    let s = scene.gains(ready(scene, "zwicky"));
    const agenda = "priority-requisition-1";
    // The Corp orders its own two abilities (CR 9.2.8d).
    const order = s.pendingChoice!.options;
    s = choose(s, order.find((o) => o.label.startsWith("The Zwicky"))!.id);
    s = choose(s, ZWICKY);
    expect(offer(s, "pd:install")).toEqual({ asked: "corp", offered: true });
    expect(s.corp.hand).not.toContain(agenda);
    s = choose(s, "pd:decline");
    expect(offer(s, NASX)).toEqual({ asked: "corp", offered: true });
    expect(s.corp.hand).toContain(agenda);
    // The operation's own card waits until the window has closed (CR 8.4.5c).
    expect(s.corp.setAside).toEqual(["hedge-fund-3"]);
    s = choose(s, "decline");
    expect(s.corp.setAside ?? []).toEqual([]);
    expect(s.corp.hand).toContain("hedge-fund-3");
  });
});
