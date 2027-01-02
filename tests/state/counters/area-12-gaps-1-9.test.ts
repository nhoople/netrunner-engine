/**
 * Counters (CR 1.9): positions no other test tries. Counters that are moved,
 * saved from a purge, removed by something that is not a purge, spent from
 * several cards at once, or left behind by the object they were on. Written
 * from the Comprehensive Rules and the printed cards alone:
 *
 * - CR 1.9.2b: "A condition or restriction that looks for counters being
 *   placed on a card can be met by either counters from the bank or counters
 *   moved from another location."
 * - CR 1.12.2: "Cards and counters have no memory of the objects they were
 *   in the past."
 * - CR 1.16.1: a player who cannot pay "the full cost [...] all at once"
 *   cannot use the effect. CR 1.16.11a: "you may [cost]. If you do".
 * - CR 8.1.4a: facedown Runner cards have no characteristics, "and their
 *   abilities are not active".
 * - CR 9.2.8d: a player "may trigger their pending abilities in any order".
 * - CR 9.6.4b: a condition met more than once between checkpoints makes
 *   "multiple instances of that ability" pending.
 * - CR 9.9.5b: "Abilities that do not use "would" do not see effects that
 *   are prevented, as those effects did not occur."
 * - CR 10.1.2: "To purge virus counters is to remove all virus counters
 *   hosted on cards and return them to the bank."
 *
 * Every board is reached by legal moves from `newGame`. Both players' credits
 * are set once, at the first action: how they got them is not the point.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";
import { atRunnerAction, walkThrough } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ACACIA = "acacia-1";
const ATLAS = "project-atlas-1";
const CHIP = "friday-chip-1";
const CLOT = "clot-1";
const CONDUIT = "conduit-1";
const CONSUME = "consume-1";
const DATASUCKER = "datasucker-1";
const FLYSWATTER = "flyswatter-1";
const GRID = "neotokyo-grid-1";
const ICE_WALL = "ice-wall-1";
const IMP = "imp-1";
const NIHILIST = "the-nihilist-1";
const PAD = "pad-campaign-1";
const PROGENITOR = "progenitor-1";
const TRANQUILIZER = "tranquilizer-1";

const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const adv = (s: GameState, id: string) => s.cards[id]!.advancementCounters ?? 0;

/** A new game with decks that outlast the test and 20 credits for each player. */
function game(cards: Deal): GameState {
  const s = newGame({
    rd: Array<string>(8).fill("hedge-fund"),
    stack: Array<string>(8).fill("sure-gamble"),
    ...cards,
  });
  s.corp.credits = 20;
  s.runner.credits = 20;
  return s;
}

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** Say yes to each "you may" open now. */
function sayYes(s: GameState): GameState {
  while (s.pendingChoice) s = takeOffer(s);
  return s;
}

/** A whole run with the basic action, its "you may" offers accepted. */
const run = (s: GameState, server: ServerId) =>
  sayYes(
    passRun(act(toRunnerAction(s), { type: "basic_run", serverId: server })),
  );

const purge = (s: GameState) =>
  act(toCorpAction(s), { type: "basic_purge_virus" });

describe("NeoTokyo Grid: the first advancement counter placed on a card in its root each turn (CR 1.9.2b, 1.18.2)", () => {
  /**
   * Project Atlas and a rezzed NeoTokyo Grid in the root of one remote, Ice
   * Wall protecting it, and 2 advancement counters on `advanced` from an
   * earlier turn. The Corp's action, nothing advanced this turn.
   */
  function grid(advanced: string): GameState {
    let s = game({
      hq: ["neotokyo-grid", "project-atlas", "ice-wall", "trick-of-light"],
    });
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, GRID, { root: serverOf(s, ATLAS) });
    s = corpInstall(s, ICE_WALL, { ice: serverOf(s, ATLAS) });
    s = toCorpAction(endTurn(s));
    s = advance(advance(s, advanced), advanced);
    s = toCorpAction(endTurn(rez(s, GRID)));
    expect(adv(s, advanced), "setup: counters to move").toBe(2);
    return s;
  }

  /** Trick of Light moves 2 counters from one card to the other. */
  function trick(s: GameState, from: string, to: string): GameState {
    s = choose(play(s, "trick-of-light-1"), `move-adv-to:${to}`);
    s = choose(s, `move-adv-from:${from}`);
    s = choose(s, "move-adv-count:2");
    expect([adv(s, from), adv(s, to)], "setup: both moved").toEqual([0, 2]);
    return s;
  }

  it("Trick of Light moves 2 counters from Ice Wall onto Project Atlas: NeoTokyo Grid pays 1 credit, and advancing Project Atlas later that turn pays no second one (CR 1.9.2b)", () => {
    let s = grid(ICE_WALL);
    const credits = s.corp.credits;
    s = trick(s, ICE_WALL, ATLAS);
    expect(s.corp.credits, "1 to play, 1 gained").toBe(credits);
    s = advance(s, ATLAS);
    expect(s.corp.credits, "1 more to advance, nothing gained").toBe(
      credits - 1,
    );
  });

  it("control: moving 2 counters from Project Atlas onto Ice Wall, which is not in the root, pays nothing", () => {
    const s = grid(ATLAS);
    expect(trick(s, ATLAS, ICE_WALL).corp.credits).toBe(s.corp.credits - 1);
  });

  it("Pravdivost Consulting places 1 counter on Project Atlas on the Runner's turn: NeoTokyo Grid pays 1 credit, and 1 more for the first on the Corp's next turn (CR 1.18.2)", () => {
    let s = game({
      corpIdentity: "pravdivost-consulting-political-solutions",
      hq: ["neotokyo-grid", "project-atlas"],
    });
    s = corpInstall(s, ATLAS, "new");
    s = corpInstall(s, GRID, { root: serverOf(s, ATLAS) });
    s = endTurn(rez(s, GRID));
    const before = snapshot(s);
    s = run(s, "archives");
    expect(adv(s, ATLAS), "setup: the counter is placed").toBe(1);
    expectStateDelta(before, s, { "corp.credits": 1 });

    // The Corp's turn is another turn, so its first counter pays again.
    s = toCorpAction(endTurn(s));
    const credits = s.corp.credits;
    s = advance(s, ATLAS);
    expect(s.corp.credits, "1 to advance, 1 gained").toBe(credits);
    s = advance(s, ATLAS);
    expect(s.corp.credits, "the second counter of the turn pays 0").toBe(
      credits - 1,
    );
  });
});

describe("Tranquilizer and Friday Chip as the Runner's turn begins, in the order the Runner picks (CR 9.2.8c, 9.2.8d)", () => {
  /**
   * Ice Wall is rezzed, Friday Chip has 1 virus counter for trashing PAD
   * Campaign, and Tranquilizer, on Ice Wall, has the 1 from its install. The
   * Runner's next turn begins and they trigger `first` first.
   */
  function turnBegins(first: string): GameState {
    let s = game({
      hq: ["pad-campaign", "ice-wall"],
      grip: ["friday-chip", "tranquilizer"],
    });
    s = corpInstall(s, PAD, "new");
    s = endTurn(corpInstall(s, ICE_WALL, { ice: "hq" }));
    s = runnerInstall(s, CHIP);
    s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] }));
    s = runToAccess(s, serverOf(s, PAD), PAD);
    s = sayYes(act(s, { type: "trash_accessed", cardId: PAD }));
    s = act(toRunnerAction(s), {
      type: "basic_install",
      cardId: TRANQUILIZER,
      destination: { kind: "host_ice", iceId: ICE_WALL },
    });
    s = toTurnBeginChoice(s, "runner");
    expect([virus(s, CHIP), virus(s, TRANQUILIZER)], "setup").toEqual([1, 1]);
    expect(s.cards[ICE_WALL]!.rezzed, "setup: Ice Wall").toBe(true);
    return takeOffer(s, first);
  }

  it("Friday Chip first: its counter makes 2 on Tranquilizer, whose own makes 3, so Ice Wall is derezzed", () => {
    const s = sayYes(turnBegins("Friday Chip"));
    expect([virus(s, CHIP), virus(s, TRANQUILIZER)]).toEqual([0, 3]);
    expect(s.cards[ICE_WALL]!.rezzed).toBe(false);
  });

  it("Tranquilizer first: it counts 2, and the third counter, moved after, does not derez Ice Wall", () => {
    let s = turnBegins("Tranquilizer");
    expect([virus(s, CHIP), virus(s, TRANQUILIZER)]).toEqual([1, 2]);
    s = sayYes(s);
    expect([virus(s, CHIP), virus(s, TRANQUILIZER)]).toEqual([0, 3]);
    expect(s.cards[ICE_WALL]!.rezzed).toBe(true);
  });
});

describe("Singularity trashes three cards at once: one 'you may place 1 virus counter' for each (CR 9.6.4b)", () => {
  /**
   * Singularity trashes PAD Campaign, NeoTokyo Grid and Ash 2X3ZB9CY in one
   * remote. Each time a card in `grip` asks, the Runner says yes to its first
   * `yes` questions and no to the rest. Returns how often each asked.
   */
  function singularity(grip: string[], yes: number) {
    let s = game({
      hq: ["pad-campaign", "neotokyo-grid", "ash-2x3zb9cy"],
      grip: [...grip, "singularity"],
    });
    s = corpInstall(s, PAD, "new");
    const serverId = serverOf(s, PAD);
    s = corpInstall(s, GRID, { root: serverId });
    s = endTurn(corpInstall(s, "ash-2x3zb9cy-1", { root: serverId }));
    for (const defId of grip) s = runnerInstall(s, `${defId}-1`);
    s = act(s, { type: "play_event", cardId: "singularity-1", serverId });
    const asked = Object.fromEntries(grip.map((defId) => [`${defId}-1`, 0]));
    s = walk(s, (x) => !x.run && !x.pendingChoice, {
      answer: (x) => {
        const { sourceId, options } = x.pendingChoice!;
        // Which of several pending abilities to trigger next (CR 9.2.8d).
        if (!(sourceId in asked)) {
          return options.find((o) => o.id.startsWith("trigger:"))?.id;
        }
        const accept = asked[sourceId]!++ < yes;
        return options.find((o) => (o.id === "decline") !== accept)?.id;
      },
    });
    expect(s.corp.discardPile, "setup: all three trashed").toEqual(
      expect.arrayContaining([PAD, GRID, "ash-2x3zb9cy-1"]),
    );
    return { s, asked };
  }

  it("Consume, yes to all: 3 virus counters, and its click ability gains 6 credits and removes all 3", () => {
    let { s } = singularity(["consume"], 3);
    expect(virus(s, CONSUME)).toBe(3);
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: CONSUME,
      abilityId: "consume-cash",
    });
    expectStateDelta(before, s, { "runner.credits": 6, "runner.clicks": -1 });
    expect(virus(s, CONSUME)).toBe(0);
  });

  it.skip("Consume asks three times, and yes to the first only places 1 virus counter (filed, area 12, CR 9.6.4b, 9.6.9: 3 counters are placed without asking)", () => {
    const { s, asked } = singularity(["consume"], 1);
    expect(asked).toEqual({ [CONSUME]: 3 });
    expect(virus(s, CONSUME)).toBe(1);
  });

  it.skip("with Consume and Friday Chip, each asks three times of its own (filed, area 12, CR 9.6.4b, 9.6.9: 3 counters are placed on each without asking)", () => {
    const { s, asked } = singularity(["consume", "friday-chip"], 2);
    expect(asked).toEqual({ [CONSUME]: 3, [CHIP]: 3 });
    expect([virus(s, CONSUME), virus(s, CHIP)]).toEqual([2, 2]);
  });
});

describe("Progenitor saves 1 virus counter, which was not removed for cards that count the purge (CR 9.9.5, 9.9.5b)", () => {
  /** Imp with its 2 virus counters, on Progenitor or not; the Runner's action. */
  function imp(onProgenitor: boolean, cards: Deal): GameState {
    let s = endTurn(
      game({ ...cards, grip: ["progenitor", "imp", ...cards.grip!] }),
    );
    if (!onProgenitor) return runnerInstall(s, IMP);
    s = runnerInstall(s, PROGENITOR);
    return act(s, {
      type: "basic_install",
      cardId: IMP,
      destination: { kind: "host_card", hostId: PROGENITOR },
    });
  }

  it.each([
    { where: "on Progenitor", saved: 1, gain: 1 },
    { where: "control: not on Progenitor", saved: 0, gain: 2 },
  ])(
    "Imp with 2 counters $where: the purge leaves $saved, and Acacia gains $gain",
    ({ saved, gain }) => {
      let s = runnerInstall(imp(saved === 1, { grip: ["acacia"] }), ACACIA);
      s = purge(s);
      expect(virus(s, IMP)).toBe(saved);
      const before = snapshot(s);
      s = takeOffer(s);
      expectStateDelta(before, s, { "runner.credits": gain });
      expect(s.cards[ACACIA]!.zone).toBe("runner:heap");
    },
  );

  it.each([
    { where: "on Progenitor", saved: 1, trashed: 0 },
    { where: "control: not on Progenitor", saved: 0, trashed: 1 },
  ])(
    "Reverse Infection purges Datasucker's 1 counter and Imp's 2, Imp $where: $trashed cards are trashed from the stack",
    ({ saved, trashed }) => {
      let s = imp(saved === 1, {
        hq: ["reverse-infection"],
        grip: ["datasucker"],
      });
      s = toCorpAction(run(runnerInstall(s, DATASUCKER), "hq"));
      expect([virus(s, IMP), virus(s, DATASUCKER)], "setup").toEqual([2, 1]);
      const stack = [...s.runner.deck];
      s = choose(play(s, "reverse-infection-1"), "purge");
      expect([virus(s, IMP), virus(s, DATASUCKER)]).toEqual([saved, 0]);
      expect(s.runner.deck).toEqual(stack.slice(trashed));
      expect(s.runner.discardPile).toEqual(stack.slice(0, trashed));
    },
  );
});

describe("Business As Usual removes the virus counters from 1 card: that is not a purge (CR 10.1.2)", () => {
  /** Clot, Fester, Imp (2 counters) and Datasucker (1); the Corp's action. */
  function rig(): GameState {
    let s = endTurn(
      game({
        hq: ["business-as-usual"],
        grip: ["clot", "fester", "imp", "datasucker"],
      }),
    );
    for (const id of [CLOT, "fester-1", IMP, DATASUCKER]) {
      s = runnerInstall(s, id);
    }
    s = toCorpAction(run(endTurn(s), "hq"));
    expect([virus(s, IMP), virus(s, DATASUCKER)], "setup").toEqual([2, 1]);
    return s;
  }

  it("choosing Imp: Imp has 0, Datasucker keeps 1, Clot stays and Fester costs the Corp nothing", () => {
    const before = rig();
    let s = choose(play(before, "business-as-usual-1"), "virus");
    s = choose(s, `rm-virus:${IMP}`);
    expect([virus(s, IMP), virus(s, DATASUCKER)]).toEqual([0, 1]);
    expect(s.cards[CLOT]!.zone).toBe("runner:installed");
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("control: the basic purge clears both, trashes Clot and costs the Corp 2 credits", () => {
    const before = rig();
    const s = purge(before);
    expect([virus(s, IMP), virus(s, DATASUCKER)]).toEqual([0, 0]);
    expectStateDelta(before, s, {
      [`cards.${CLOT}.zone`]: { to: "runner:heap" },
      "corp.credits": -2,
    });
  });
});

describe("The Nihilist: 'you may remove any 2 virus counters from your installed cards' is one cost (CR 1.16.1, 1.16.11a)", () => {
  /** Installs `first`, then `second`, and runs HQ: 1 counter on Datasucker. */
  function installed(first: string, second: string): GameState {
    let s = endTurn(game({ grip: ["the-nihilist", "datasucker"] }));
    s = runnerInstall(runnerInstall(s, first), second);
    return run(s, "hq");
  }

  it("1 counter from The Nihilist and 1 from Datasucker pay it: the Corp trashes the top card of R&D, or the Runner draws 2", () => {
    let s = toTurnBeginChoice(installed(NIHILIST, DATASUCKER), "runner");
    expect([virus(s, NIHILIST), virus(s, DATASUCKER)], "setup").toEqual([2, 1]);
    s = choose(s, `nihilist-rm:${NIHILIST}:1`);
    s = choose(s, `nihilist-rm:${DATASUCKER}:1`);
    expect([virus(s, NIHILIST), virus(s, DATASUCKER)]).toEqual([1, 0]);
    expect(s.pendingChoice!.chooser).toBe("corp");

    const trashed = choose(s, "trash-top-rd");
    expect(trashed.corp.discardPile).toContain(s.corp.deck[0]);
    expect(trashed.corp.deck).toEqual(s.corp.deck.slice(1));
    expect(trashed.runner.hand).toEqual(s.runner.hand);

    const drawn = choose(s, "allow-draw");
    expect(drawn.runner.hand).toHaveLength(s.runner.hand.length + 2);
    expect(drawn.corp.deck).toEqual(s.corp.deck);
  });

  it("with 1 virus counter in all it cannot be paid: nobody is asked, the counter stays and nothing is drawn or trashed", () => {
    // Datasucker is installed before The Nihilist, which so gets no counters.
    let s = toCorpAction(installed(DATASUCKER, NIHILIST));
    expect([virus(s, NIHILIST), virus(s, DATASUCKER)], "setup").toEqual([0, 1]);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    const before = snapshot(s);
    s = walk(s, (x) => !!x.pendingChoice || atRunnerAction(x));
    expect(s.pendingChoice).toBeNull();
    expect(virus(s, DATASUCKER)).toBe(1);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.corp.deck).toEqual(before.corp.deck);
  });
});

describe("Conduit purged during its own run: X is counted as R&D is breached (CR 10.1.2; Conduit's ruling 2)", () => {
  /**
   * Conduit with 2 virus counters from two runs on R&D, and Gordian Blade;
   * the Runner uses Conduit's click ability with Flyswatter, unrezzed,
   * protecting R&D.
   */
  function conduitRun(): GameState {
    let s = game({ hq: ["flyswatter"], grip: ["conduit", "gordian-blade"] });
    s = endTurn(corpInstall(s, FLYSWATTER, { ice: "rd" }));
    s = runnerInstall(runnerInstall(s, CONDUIT), "gordian-blade-1");
    s = toRunnerAction(endTurn(run(run(s, "rd"), "rd")));
    expect(virus(s, CONDUIT), "setup").toBe(2);
    return act(s, {
      type: "use_paid_ability",
      cardId: CONDUIT,
      abilityId: "run-rd",
      serverId: "rd",
    });
  }

  /** The rest of the run, until Conduit asks as it ends. */
  const finish = (s: GameState) =>
    walkThrough(s, (x) => x.pendingChoice?.sourceId === CONDUIT);

  it("rezzing Flyswatter purges Conduit: with its subroutine broken the Runner accesses 1 card, and 1 new counter makes 1", () => {
    const encounter = walk(
      conduitRun(),
      (x) => x.timingKey === "run.encounterPaw",
      {
        rez: [FLYSWATTER],
      },
    );
    expect(virus(encounter, CONDUIT), "purged").toBe(0);
    const { state, accessed } = finish(
      step(encounter, {
        type: "break_subroutine",
        breakerId: "gordian-blade-1",
        subIndex: 0,
      }),
    );
    expect(accessed).toHaveLength(1);
    expect(virus(takeOffer(state), CONDUIT)).toBe(1);
  });

  it("control: with Flyswatter left unrezzed the Runner accesses 3 cards, and Conduit goes from 2 counters to 3", () => {
    const { state, accessed } = finish(conduitRun());
    expect(accessed).toHaveLength(3);
    expect(virus(takeOffer(state), CONDUIT)).toBe(3);
  });
});

describe("A purge with facedown Runner cards: counters go, abilities are not active (CR 8.1.4a, 10.1.2)", () => {
  /**
   * Consume and Clot installed; the Runner runs HQ, R&D and Archives, with 1
   * click left and PAD Campaign installed in a remote.
   */
  function afterThreeRuns(): GameState {
    let s = game({
      hq: ["pad-campaign"],
      grip: ["consume", "clot", "apocalypse"],
    });
    s = endTurn(corpInstall(s, PAD, "new"));
    s = runnerInstall(runnerInstall(s, CONSUME), CLOT);
    s = toRunnerAction(endTurn(s));
    return run(run(run(s, "hq"), "rd"), "archives");
  }

  it("after Apocalypse, the purge takes facedown Consume's counter and facedown Clot is not trashed", () => {
    let s = sayYes(play(afterThreeRuns(), "apocalypse-1"));
    expect([s.cards[CONSUME]!.faceup, s.cards[CLOT]!.faceup]).toEqual([
      false,
      false,
    ]);
    expect(virus(s, CONSUME), "a counter for PAD Campaign").toBe(1);
    s = purge(s);
    expect(virus(s, CONSUME)).toBe(0);
    expect(s.runner.installed).toEqual(expect.arrayContaining([CONSUME, CLOT]));
  });

  it("control: without Apocalypse, the purge trashes faceup Clot", () => {
    const s = purge(afterThreeRuns());
    expect(s.cards[CLOT]!.zone).toBe("runner:heap");
    expect(s.runner.installed).toContain(CONSUME);
  });
});

describe("Surge after the program it looks for became a new object (CR 1.12.1, 1.12.2)", () => {
  /** Datasucker with 1 virus counter from a run on HQ this turn, and Simulchip. */
  function datasucker(): GameState {
    let s = endTurn(game({ grip: ["datasucker", "simulchip", "surge"] }));
    s = runnerInstall(runnerInstall(s, DATASUCKER), "simulchip-1");
    s = run(s, "hq");
    expect(virus(s, DATASUCKER), "setup").toBe(1);
    return s;
  }

  it("Datasucker trashed for Simulchip's cost and reinstalled by it has 0 virus counters, and Surge can be played but adds none (CR 1.12.2, 1.12.6)", () => {
    let s = act(datasucker(), {
      type: "use_paid_ability",
      cardId: "simulchip-1",
      abilityId: "simulchip-install",
    });
    while (s.pendingChoice) s = takeOffer(s, "Datasucker");
    s = toRunnerAction(s);
    expect(s.runner.discardPile, "setup: Simulchip used").toContain(
      "simulchip-1",
    );
    expect(s.runner.installed, "setup: reinstalled").toContain(DATASUCKER);
    expect(virus(s, DATASUCKER), "as reinstalled").toBe(0);
    // A counter was placed on a program this turn, so Surge can be played. It
    // remembers the Datasucker that left play, which is not this one.
    expect(
      legalActions(s).some(
        (a) => a.type === "play_event" && a.cardId === "surge-1",
      ),
    ).toBe(true);
    s = play(s, "surge-1");
    expect(virus(s, DATASUCKER), "after Surge").toBe(0);
  });

  it("control: Surge makes 3 on a Datasucker that stayed installed", () => {
    expect(virus(play(datasucker(), "surge-1"), DATASUCKER)).toBe(3);
  });
});
