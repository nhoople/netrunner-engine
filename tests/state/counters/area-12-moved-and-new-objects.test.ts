/**
 * Counters (CR 1.9) that are moved, and counters on a card that becomes a
 * new object: stolen, swapped out of the play area, or hosted on a Runner
 * card. Written from the Comprehensive Rules and the printed cards alone:
 *
 * - CR 1.9.2b: "A condition or restriction that looks for counters being
 *   placed on a card can be met by either counters from the bank or counters
 *   moved from another location."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object." CR 1.12.2: cards "have no memory of the objects
 *   they were in the past".
 * - CR 1.13.2b: "If an installed Corp card becomes hosted on a Runner card,
 *   the Corp card becomes uninstalled."
 * - CR 1.13.13: when a host changes zones, except from one score area to the
 *   other, "all objects hosted on that card [...] are trashed".
 * - CR 1.17.5: "Any advancement counters on the scored or stolen agenda are
 *   returned to the bank."
 * - CR 8.8.3a: installed cards that are swapped keep their hosted counters.
 *   CR 8.8.4b: a card swapped out of the play area loses them. CR 8.8.4c:
 *   agendas swapped between the score areas keep them.
 *
 * Every board is reached by legal moves from `newGame`. Set directly, as how
 * they got there is not the point: both players' credits, once, at the first
 * action, and the Runner's tags for Exchange of Information and IP
 * Enforcement.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  actFromCards,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  payFromCards,
  play,
  rez,
  runnerInstall,
  runToAccess,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { walkAndTake } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ATLAS = "project-atlas-1";
const CUPELLATION = "cupellation-1";
const GRID = "neotokyo-grid-1";
const LUANA = "luana-campos-1";
const MINUTES = "15-minutes-1";
const TAKEOVER = "hostile-takeover-1";
const WALL = "ice-wall-1";
const WALL_2 = "ice-wall-2";
const YAGI = "project-yagi-uda-1";
const ZONE = "sacrifice-zone-expansion-1";

const adv = (s: GameState, id: string) => s.cards[id]!.advancementCounters ?? 0;
const hostedBad = (s: GameState, id: string) =>
  s.cards[id]!.badPublicityCounters ?? 0;
const bad = (s: GameState) => s.corp.badPublicity ?? 0;
const canScore = (s: GameState, id: string) =>
  legalActions(s).some((a) => a.type === "score_agenda" && a.cardId === id);

/** A new game with 40 credits for the Corp and 20 for the Runner. */
function game(cards: Deal): GameState {
  const s = newGame({
    // An identity that makes no offer when an agenda is scored.
    corpIdentity: "nbn-making-news",
    rd: Array<string>(8).fill("hedge-fund"),
    stack: Array<string>(8).fill("sure-gamble"),
    ...cards,
  });
  s.corp.credits = 40;
  s.runner.credits = 20;
  return s;
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The Corp's first action of their next turn. */
const nextCorpTurn = (s: GameState) => toCorpAction(endTurn(s));

/** The Runner runs the server `agenda` is installed in and steals it. */
function steal(s: GameState, agenda: string): GameState {
  s = runToAccess(s, serverOf(s, agenda), agenda);
  s = act(s, { type: "steal_agenda", cardId: agenda });
  return s;
}

describe("Red Planet Couriers moves advancement counters into NeoTokyo Grid's server (CR 1.9.2b)", () => {
  /**
   * Project Atlas and a rezzed NeoTokyo Grid in the root of one remote,
   * Hostile Takeover alone in another, and Ice Walls with 2 and 1
   * advancement counters. Red Planet Couriers moves all 3 onto `target`.
   */
  function couriers(target: string) {
    let s = game({
      hq: [
        "project-atlas",
        "neotokyo-grid",
        "ice-wall",
        "ice-wall",
        "hostile-takeover",
        "red-planet-couriers",
      ],
    });
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, GRID, { root: serverOf(s, ATLAS) });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = nextCorpTurn(rez(s, GRID));
    s = corpInstall(s, TAKEOVER, "new");
    s = corpInstall(s, WALL_2, { ice: "rd" });
    s = nextCorpTurn(advance(s, WALL));
    s = nextCorpTurn(advance(advance(s, WALL), WALL_2));
    expect([adv(s, WALL), adv(s, WALL_2), adv(s, target)], "setup").toEqual([
      2, 1, 0,
    ]);
    const before = snapshot(s);
    s = choose(play(s, "red-planet-couriers-1"), `move:${target}`);
    expect([adv(s, WALL), adv(s, WALL_2), adv(s, target)], "moved").toEqual([
      0, 0, 3,
    ]);
    return { before, s };
  }

  it("3 counters moved at once from 2 cards onto Project Atlas in the root: the Corp gains 1 credit, once (CR 1.9.2b)", () => {
    const { before, s } = couriers(ATLAS);
    // 5 to play Red Planet Couriers, 1 gained.
    expectStateDelta(before, s, { "corp.credits": -4, "corp.clicks": -3 });
  });

  it("control: the same counters moved onto Hostile Takeover in another server gain nothing", () => {
    const { before, s } = couriers(TAKEOVER);
    expectStateDelta(before, s, { "corp.credits": -5, "corp.clicks": -3 });
  });
});

describe("Sacrifice Zone Expansion stolen with 2 advancement counters, then swapped into the Corp's score area (CR 1.17.5, 1.12.1, 1.12.2)", () => {
  /**
   * The Corp has scored Project Atlas with 4 advancement counters (1 agenda
   * counter), and Sacrifice Zone Expansion is installed with 2.
   */
  function board(grip: string[]): GameState {
    let s = game({
      hq: [
        "project-atlas",
        "sacrifice-zone-expansion",
        "exchange-of-information",
      ],
      grip,
    });
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, ZONE, "new");
    s = nextCorpTurn(advance(s, ZONE));
    s = nextCorpTurn(advance(advance(advance(s, ATLAS), ATLAS), ATLAS));
    s = score(advance(s, ATLAS), ATLAS);
    s = advance(s, ZONE);
    expect(s.cards[ATLAS]!.agendaCounters, "setup: Project Atlas").toBe(1);
    expect(adv(s, ZONE), "setup: Sacrifice Zone Expansion").toBe(2);
    return s;
  }

  /** The swap is done: each agenda's score area and counters, then a run. */
  function expectSwappedAndBare(s: GameState): void {
    expect(s.cards[ZONE]!.zone).toBe("corp:score");
    expect(s.cards[ATLAS]!.zone).toBe("runner:score");
    expect(adv(s, ZONE)).toBe(0);
    // CR 8.8.4c: an agenda counter stays on its agenda.
    expect(s.cards[ATLAS]!.agendaCounters).toBe(1);
    // With no counter to remove, Sacrifice Zone Expansion does no damage.
    s = toRunnerAction(s);
    const grip = [...s.runner.hand];
    s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(grip);
  }

  it("control: installed with 2, a successful run on Archives lets the Corp remove 1 to do 1 meat damage", () => {
    let s = startRun(board([]), "archives", "success", null);
    const grip = s.runner.hand.length;
    s = takeOffer(s);
    expect(adv(s, ZONE)).toBe(1);
    expect(s.runner.hand).toHaveLength(grip - 1);
  });

  it("Exchange of Information swaps it for Project Atlas: it has 0 advancement counters in each score area, and Project Atlas keeps its agenda counter", () => {
    let s = steal(board([]), ZONE);
    expect(s.cards[ZONE]!.zone).toBe("runner:score");
    expect(adv(s, ZONE), "stolen").toBe(0);
    s = toCorpAction(s);
    s.runner.tags = 1;
    s = play(s, "exchange-of-information-1");
    // One agenda in each score area: nothing to choose.
    expect(s.pendingChoice).toBeNull();
    expectSwappedAndBare(s);
  });

  it("Turntable swaps it for Project Atlas as it is stolen: it has 0 advancement counters in the Corp's score area", () => {
    let s = runnerInstall(toRunnerAction(board(["turntable"])), "turntable-1");
    s = steal(s, ZONE);
    s = choose(takeOffer(s), `tt-swap:${ATLAS}`);
    expectSwappedAndBare(s);
  });
});

describe("An agenda stolen with advancement counters and installed again has none (CR 1.17.5, 1.12.1)", () => {
  it("15 Minutes, stolen with 2, shuffled into R&D by its own ability, drawn and installed: 0 counters, and it takes 2 more to score", () => {
    // R&D is small, so that 15 Minutes is drawn within 2 turns.
    let s = game({ hq: ["15-minutes"], rd: [] });
    s = corpInstall(s, MINUTES, "new");
    s = advance(advance(s, MINUTES), MINUTES);
    expect(adv(s, MINUTES), "setup").toBe(2);
    s = toCorpAction(steal(s, MINUTES));
    expect(s.cards[MINUTES]!.zone).toBe("runner:score");
    expect(adv(s, MINUTES), "stolen").toBe(0);

    s = act(s, {
      type: "use_paid_ability",
      cardId: MINUTES,
      abilityId: "15-minutes-shuffle",
    });
    expect(s.corp.deck).toContain(MINUTES);
    expect(adv(s, MINUTES), "in R&D").toBe(0);
    while (!s.corp.hand.includes(MINUTES)) {
      s = s.corp.clicks > 0 ? act(s, { type: "basic_draw" }) : nextCorpTurn(s);
    }
    if (s.corp.clicks < 3) s = nextCorpTurn(s);
    s = corpInstall(s, MINUTES, "new");
    expect(adv(s, MINUTES), "installed again").toBe(0);
    s = advance(s, MINUTES);
    expect(adv(s, MINUTES)).toBe(1);
    expect(canScore(s, MINUTES), "after 1 more").toBe(false);
    s = advance(s, MINUTES);
    expect(score(s, MINUTES).cards[MINUTES]!.zone).toBe("corp:score");
  });

  it.each([
    { tags: 2, counters: 0, why: "the Runner is no longer tagged" },
    { tags: 3, counters: 1, why: "the Runner is still tagged" },
  ])(
    "Sacrifice Zone Expansion, stolen with 3 and installed from the Runner's score area by IP Enforcement for 2 of $tags tags: $counters, as $why",
    ({ tags, counters }) => {
      let s = game({ hq: ["sacrifice-zone-expansion", "ip-enforcement"] });
      s = corpInstall(s, ZONE, "new");
      s = nextCorpTurn(advance(advance(s, ZONE), ZONE));
      s = advance(s, ZONE);
      expect(adv(s, ZONE), "setup").toBe(3);
      s = toCorpAction(steal(s, ZONE));
      expect(adv(s, ZONE), "stolen").toBe(0);
      s.runner.tags = tags;
      s = choose(play(s, "ip-enforcement-1"), "play-cost-x:2");
      // Where to install it, if asked, does not matter here.
      while (s.pendingChoice) s = choose(s, s.pendingChoice.options[0]!.id);
      expect(serverOf(s, ZONE)).toBeDefined();
      expect(s.runner.tags).toBe(tags - 2);
      expect(adv(s, ZONE)).toBe(counters);
    },
  );
});

describe("Swapping cards that host advancement counters (CR 8.8.3a, 8.8.4b, 1.12.1)", () => {
  it("Project Yagi-Uda swaps an Ice Wall with 2 for one in HQ: the one in HQ has 0, the new one 0, and the first has 0 when installed again", () => {
    let s = game({ hq: ["project-yagi-uda", "ice-wall", "ice-wall"] });
    s = corpInstall(s, YAGI, "new");
    s = corpInstall(s, WALL, { ice: "hq" });
    s = nextCorpTurn(advance(s, YAGI));
    s = nextCorpTurn(advance(advance(advance(s, YAGI), WALL), WALL));
    s = score(advance(advance(s, YAGI), YAGI), YAGI);
    expect(s.cards[YAGI]!.agendaCounters, "setup: Yagi-Uda").toBe(1);
    expect(adv(s, WALL), "setup: Ice Wall").toBe(2);
    s = walkAndTake(startRun(s, "hq", "approach_ice", 0), (legal) =>
      legal.find((a) => a.type === "use_paid_ability" && a.cardId === YAGI),
    );
    s = choose(s, `yagi:${WALL_2}:${WALL}`);
    expect(s.corp.hand).toContain(WALL);
    expect(s.servers.hq!.ice).toEqual([WALL_2]);
    expect([adv(s, WALL), adv(s, WALL_2)]).toEqual([0, 0]);
    s = corpInstall(toCorpAction(choose(s, "jack_out")), WALL, {
      ice: "rd",
    });
    expect(adv(s, WALL), "installed again").toBe(0);
  });

  it("Tenma Line swaps two installed Ice Walls: each keeps its own, 2 and 1 (CR 8.8.3a)", () => {
    let s = game({ hq: ["tenma-line", "ice-wall", "ice-wall"] });
    s = corpInstall(s, "tenma-line-1", "new");
    s = corpInstall(s, WALL, { ice: "hq" });
    s = nextCorpTurn(
      rez(corpInstall(s, WALL_2, { ice: "rd" }), "tenma-line-1"),
    );
    s = advance(advance(advance(s, WALL), WALL), WALL_2);
    s = nextCorpTurn(s);
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "tenma-line-1",
    );
    s = act(s, use!);
    s = choose(choose(s, `tenma:${WALL}`), `tenma:${WALL_2}`);
    expect(s.servers.hq!.ice).toEqual([WALL_2]);
    expect(s.servers.rd!.ice).toEqual([WALL]);
    expect([adv(s, WALL), adv(s, WALL_2)]).toEqual([2, 1]);
  });
});

describe("Luana Campos is accessed and hosted on Cupellation (CR 1.13.2b, 1.13.13, 1.12.1)", () => {
  /** Vulture Fund twice, then Luana Campos in a remote: 2 bad publicity. */
  function luana(): GameState {
    const s = game({
      hq: ["vulture-fund", "vulture-fund", "luana-campos", "divert-power"],
      grip: ["cupellation"],
    });
    const played = play(play(s, "vulture-fund-1"), "vulture-fund-2");
    expect(bad(played), "setup").toBe(2);
    return corpInstall(played, LUANA, "new");
  }

  /** At the Corp's next turns, Luana Campos hosts 1 bad publicity, twice. */
  function hostBoth(s: GameState): GameState {
    for (let i = 0; i < 2; i++) {
      s = toCorpAction(takeOffer(toTurnBeginChoice(s, "corp")));
    }
    expect([bad(s), hostedBad(s, LUANA)], "setup: hosted").toEqual([0, 2]);
    return s;
  }

  /** The Runner installs Cupellation, accesses Luana Campos and hosts her on it. */
  function cupellate(s: GameState): GameState {
    s = runnerInstall(toRunnerAction(s), CUPELLATION);
    s = runToAccess(s, serverOf(s, LUANA), LUANA);
    s = actFromCards(s, {
      type: "access_host_non_agenda_faceup",
      cardId: LUANA,
    });
    if (s.run) s = passRun(s);
    expect(s.cards[LUANA]!.hostId, "hosted").toBe(CUPELLATION);
    return s;
  }

  /** Credits in the bad publicity fund of the Runner's next run (CR 10.6.3a). */
  const nextFund = (s: GameState) =>
    getPublicView(act(s, { type: "basic_run", serverId: "archives" }), "runner")
      .badPublicityFund;

  it("rezzed with 2 bad publicity hosted: the Corp takes both, once, and none stays on her", () => {
    let s = cupellate(hostBoth(rez(luana(), LUANA)));
    expect([bad(s), hostedBad(s, LUANA)]).toEqual([2, 0]);
    expect(nextFund(s)).toBe(2);
    // Trashed with Cupellation later, she gives the Corp nothing more.
    s = startRun(s, "hq", "breach", null);
    s = passRun(payFromCards(takeOffer(s)));
    expect(s.corp.discardPile).toContain(LUANA);
    expect(bad(s)).toBe(2);
  });

  it("derezzed by Divert Power with 2 hosted: her interrupt is not active, so the Corp takes none and both return to the bank", () => {
    let s = hostBoth(rez(luana(), LUANA));
    s = choose(play(s, "divert-power-1"), `derez-any:${LUANA}`);
    s = choose(s, "done-derez-any");
    while (s.pendingChoice) s = declineOffer(s);
    expect(s.cards[LUANA]!.rezzed, "setup: derezzed").toBe(false);
    expect(hostedBad(s, LUANA), "setup: still hosted").toBe(2);
    s = cupellate(s);
    expect([bad(s), hostedBad(s, LUANA)]).toEqual([0, 0]);
    expect(nextFund(s)).toBe(0);
  });

  it("never rezzed: the Corp keeps the 2 bad publicity it had, and she has none", () => {
    const s = cupellate(luana());
    expect([bad(s), hostedBad(s, LUANA)]).toEqual([2, 0]);
  });
});
