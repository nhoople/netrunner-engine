/**
 * Loaded cards that run out, or nearly do, in positions no other test plays
 * (CR 10.9): the last counter leaves while something else is resolving, or
 * the card leaves, is blanked, or hosts a kind of counter it never loaded.
 *
 * - CR 10.9.1: "A card is empty when it is no longer hosting any counters of
 *   a type that were previously loaded onto it."
 * - CR 10.9.3: other types of counters, placed without being loaded and then
 *   removed, do not make the card empty.
 *
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Written from the rules and the printed text alone.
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
import { expectStateDelta } from "../../effects/kind-coverage.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import {
  expectSameViewSequences,
  walk,
  walkAndTake,
  type ViewRecord,
} from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The legal actions that use `cardId`'s own abilities. */
const abilitiesOf = (s: GameState, cardId: string) =>
  legalActions(s).filter(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );

describe("Crowdfunding and Aesop's Pawnshop as the Runner's turn begins (CR 10.9.1, 9.2.8d, 9.6.10)", () => {
  const CROWDFUNDING = "crowdfunding-1";

  /** Crowdfunding hosts its last credit and both abilities are pending. */
  function lastCredit(): GameState {
    let s = toRunnerAction(
      newGame({
        rd: ["ice-wall", "ice-wall"],
        grip: ["crowdfunding", "aesops-pawnshop", "corroder"],
        stack: ["sure-gamble"],
      }),
    );
    s = runnerInstall(s, CROWDFUNDING);
    for (let turn = 0; turn < 2; turn++) s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "aesops-pawnshop-1");
    s = toTurnBeginChoice(s, "runner");
    expect(s.cards[CROWDFUNDING]!.hostedCredits).toBe(1);
    return s;
  }

  it("Aesop's Pawnshop first, trashing Crowdfunding with 1 credit on it: the Runner gains 3, and draws nothing because Crowdfunding was not emptied while installed (CR 10.9.1, 9.6.10)", () => {
    const s = lastCredit();
    const choosing = takeOffer(takeOffer(s, "Aesop’s Pawnshop"));
    const after = toRunnerAction(takeOffer(choosing, `aesop:${CROWDFUNDING}`));
    expect(after.cards[CROWDFUNDING]!.zone).toBe("runner:heap");
    expect(after.runner.hand).toEqual(s.runner.hand);
    expect(after.runner.credits).toBe(s.runner.credits + 3);
  });

  it("control: Crowdfunding first takes its last credit, is trashed for being empty and draws 1 card (CR 10.9.1)", () => {
    const s = lastCredit();
    const after = takeOffer(s, "Crowdfunding");
    expect(after.cards[CROWDFUNDING]!.zone).toBe("runner:heap");
    expect(after.runner.credits).toBe(s.runner.credits + 1);
    expect(after.runner.hand).toEqual([...s.runner.hand, "sure-gamble-1"]);
  });
});

describe("Plascrete Carapace's last counter, then a second Scorched Earth (CR 10.9.1, 10.3.4, 9.1.4)", () => {
  const PLASCRETE = "plascrete-carapace-1";
  const prevent: Action = {
    type: "use_paid_ability",
    cardId: PLASCRETE,
    abilityId: "plascrete-prevent-meat",
  };

  /**
   * The Runner has Plascrete Carapace, 1 tag and 2 cards in the grip; the
   * first Scorched Earth is about to do 4 meat damage.
   */
  function scorched(): GameState {
    let s = toRunnerAction(
      newGame({
        hq: ["scorched-earth", "scorched-earth"],
        grip: ["plascrete-carapace", "sure-gamble"],
      }),
    );
    s = runnerInstall(s, PLASCRETE);
    s.runner.tags = 1; // How the Runner was tagged is not the subject.
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(2);
    return play(s, "scorched-earth-1");
  }

  /** Use `counters` power counters, then let the damage left be done. */
  function preventing(counters: number): GameState {
    let s = scorched();
    for (let i = 0; i < counters; i++) s = takeListed(s, prevent).state;
    return toCorpAction(act(s, { type: "accept_damage" }));
  }

  it("Plascrete is trashed as its fourth counter is paid, and that counter still prevents 1: no damage from 4, and the grip stays at 2 (CR 10.9.1, 10.3.4, 9.1.4)", () => {
    const s = preventing(4);
    expect(s.cards[PLASCRETE]!.zone).toBe("runner:heap");
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toEqual([PLASCRETE]);
    expect(s.done).toBe(false);
  });

  it("control: with three counters used Plascrete stays installed with 1 and the Runner suffers 1 meat damage (CR 10.9.1)", () => {
    const s = preventing(3);
    expect(s.cards[PLASCRETE]!.zone).toBe("runner:installed");
    expect(s.cards[PLASCRETE]!.powerCounters).toBe(1);
    expect(s.runner.hand).toHaveLength(1);
  });

  it("the emptied Plascrete prevents nothing from the second Scorched Earth, so 4 damage flatlines a Runner with 2 cards (CR 1.7.2b)", () => {
    const s = play(preventing(4), "scorched-earth-2");
    expect(abilitiesOf(s, PLASCRETE)).toEqual([]);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });
});

describe("Superdeep Borehole's last counter with R&D empty (CR 10.9.1, 5.6.1d, 5.6.1e, 1.7.1, 1.7.2c)", () => {
  const BOREHOLE = "superdeep-borehole-1";

  /**
   * The Corp rezzes Superdeep Borehole on their first turn with `inRd` cards
   * left in R&D, then draws one each turn until the game ends.
   */
  function untilTheEnd(inRd: number): GameState {
    let s = newGame({
      hq: ["superdeep-borehole"],
      rd: Array<string>(6).fill("ice-wall"),
    });
    // R&D's size as the game starts decides which turn it runs out on.
    const walls = s.corp.deck.filter((id) => id.startsWith("ice-wall"));
    setZone(s, "corp:rd", walls.slice(0, inRd));
    s = corpInstall(s, BOREHOLE, "new");
    s = act(s, { type: "basic_gain_credit" });
    s = rez(s, BOREHOLE);
    expect(s.cards[BOREHOLE]!.badPublicityCounters).toBe(6);
    for (let turn = 0; turn < inRd; turn++) {
      s = toCorpAction(endTurn(s));
      // Keep HQ within the maximum hand size, so nothing is discarded.
      const wall = s.corp.hand.find((id) => id.startsWith("ice-wall"))!;
      s = corpInstall(s, wall, "new");
    }
    expect(s.corp.deck).toEqual([]);
    // The Runner's last turn, then on into the Corp's until the game ends.
    s = toRunnerAction(s);
    while (s.runner.clicks > 0) {
      s = act(s, { type: "basic_gain_credit" });
      s = walk(s, (x) => x.done || x.timingKey === "runner.takeAction");
    }
    return walk(s, (x) => x.done);
  }

  it("the sixth bad publicity is taken as the turn begins, so the Corp wins before the draw they could not make (CR 10.9.1, 5.6.1d, 1.7.1)", () => {
    const s = untilTheEnd(5);
    expect(s.corp.badPublicity).toBe(6);
    expect(s.winner).toBe("corp");
  });

  it("control: a card less in R&D, and the Corp takes the fifth bad publicity, then loses on the mandatory draw with 1 left on Superdeep Borehole (CR 1.7.2c, 5.6.1e)", () => {
    const s = untilTheEnd(4);
    expect(s.corp.badPublicity).toBe(5);
    expect(s.cards[BOREHOLE]!.badPublicityCounters).toBe(1);
    expect(s.winner).toBe("runner");
  });
});

describe("Marilyn Campaign emptied by its own take, with Ob Superheavy Logistics (CR 10.9.1, 1.14.5, 8.2.2)", () => {
  const MARILYN = "marilyn-campaign-1";
  const REX = "rex-campaign-1";
  const FILLER = Array<string>(5).fill("hedge-fund");

  /** Marilyn has just paid its last 2 credits: where the Corp chooses. */
  function fourthTake(rd: string[] = [...FILLER, "rex-campaign", "ice-wall"]): {
    before: GameState;
    s: GameState;
  } {
    let s = newGame({
      corpIdentity: "ob-superheavy-logistics-extract-export-excel",
      hq: ["marilyn-campaign"],
      rd,
    });
    s = rez(corpInstall(s, MARILYN, "new"), MARILYN);
    for (let turn = 0; turn < 3; turn++) s = toCorpAction(endTurn(s));
    expect(s.cards[MARILYN]!.hostedCredits).toBe(2);
    const before = toRunnerAction(s);
    return { before, s: toTurnBeginChoice(before, "corp") };
  }

  const SHUFFLE = "Shuffle Marilyn Campaign into R&D";
  const TO_ARCHIVES = "Add Marilyn Campaign to Archives";

  for (const [answer, zone] of [
    [SHUFFLE, "corp:rd"],
    [TO_ARCHIVES, "corp:archives"],
  ] as const) {
    it(`the fourth take gains 2 and offers the shuffle; "${answer}" still counts as the Corp trashing it, so Ob may search, and Rex Campaign arrives rezzed for 0 credits (CR 8.2.2, 1.14.5)`, () => {
      const { before, s } = fourthTake();
      expect(s.corp.credits).toBe(before.corp.credits + 2);
      expect(s.pendingChoice?.chooser).toBe("corp");

      const trashed = takeOffer(s, answer);
      expect(trashed.cards[MARILYN]!.zone).toBe(zone);
      let found = takeOffer(takeOffer(trashed, "Search R&D"), "Rex Campaign");
      found = toCorpAction(takeOffer(found)); // Its one place: a new remote.
      expect(found.corp.credits).toBe(s.corp.credits);
      expect(found.cards[REX]!.zone).toMatch(/^server:remote-\d+:root$/);
      expect(found.cards[REX]!.rezzed).toBe(true);
      // Its own "When your turn begins" was not active as this turn began.
      expect(found.cards[REX]!.powerCounters).toBe(3);
      const next = toCorpAction(endTurn(found));
      expect(next.cards[REX]!.powerCounters).toBe(2);
    });
  }

  it("the Runner sees Rex Campaign and no other card of R&D or HQ while the Corp searches and shuffles, and the same views whatever else R&D holds (CR 10.2.2a)", () => {
    const viewsWith = (rd: string[]): ViewRecord => {
      const views: ViewRecord = new Map([
        ["runner", []],
        ["spectator", []],
      ]);
      const answers = [SHUFFLE, "Search R&D", "Rex Campaign", "A new remote"];
      const end = walk(
        fourthTake(rd).s,
        (x) => x.timingKey === "corp.takeAction",
        {
          answer: (x, n) =>
            x.pendingChoice?.options.find((o) =>
              o.label.startsWith(answers[n]!),
            )?.id,
          record: (x) => {
            for (const [viewer, seen] of views) {
              seen.push(getPublicView(x, viewer));
              const named = JSON.stringify(engineIdView(x, viewer));
              for (const id of [...x.corp.deck, ...x.corp.hand]) {
                expect(named, `${viewer} at ${x.timingKey}`).not.toContain(
                  `"${id}"`,
                );
              }
            }
          },
        },
      );
      expect(end.cards[REX]!.rezzed).toBe(true);
      expect(JSON.stringify(engineIdView(end, "runner"))).toContain(REX);
      return views;
    };
    expectSameViewSequences(
      viewsWith([...FILLER, "rex-campaign", "ice-wall"]),
      viewsWith([
        ...Array<string>(5).fill("enigma"),
        "rex-campaign",
        "hedge-fund",
      ]),
    );
  });
});

describe("Malandragem's two counters against two Ice Walls protecting HQ (CR 10.9.1, 9.11.4f, 9.1.4)", () => {
  const MALANDRAGEM = "malandragem-1";
  const INNER = "ice-wall-1";
  const OUTER = "ice-wall-2";
  const bypass: Action = {
    type: "use_paid_ability",
    cardId: MALANDRAGEM,
    abilityId: "malandragem-bypass",
  };

  /** The Runner encounters the outer Ice Wall for the first time. */
  function firstRun(): GameState {
    let s = newGame({ hq: ["ice-wall", "ice-wall"], grip: ["malandragem"] });
    s = corpInstall(s, INNER, { ice: "hq" });
    s = toRunnerAction(corpInstall(s, OUTER, { ice: "hq" }));
    return meetOuter(runnerInstall(s, MALANDRAGEM));
  }

  function meetOuter(state: GameState): GameState {
    const s = startRun(state, "hq", "encounter_ice", 0, { rez: [OUTER] });
    expect(s.run?.encounter?.iceId).toBe(OUTER);
    return s;
  }

  /** Go on to where the inner Ice Wall is encountered, or the run ends. */
  const onward = (s: GameState) =>
    walk(s, (x) => !x.run || x.run.encounter?.iceId === INNER, {
      rez: [INNER],
    });

  it("once the outer Ice Wall is bypassed, no bypass is available at the inner one that turn though 1 counter is left, and it ends the run (CR 9.1.4)", () => {
    const { state, events } = takeListed(firstRun(), bypass);
    expect(ofKind(events, "bypass_ice").map((e) => e.ice)).toEqual([OUTER]);
    const s = onward(state);
    expect(s.run?.encounter?.iceId).toBe(INNER);
    expect(s.cards[MALANDRAGEM]!.powerCounters).toBe(1);
    expect(abilitiesOf(s, MALANDRAGEM)).toEqual([]);
    expect(applyAction(s, bypass).ok).toBe(false);
    const after = walk(s, (x) => !x.run || x.run.phase === "success");
    expect(after.run).toBeFalsy();
  });

  /** A later turn: the outer Ice Wall again, with 1 counter left. */
  function laterTurn(): GameState {
    const used = takeListed(firstRun(), bypass).state;
    return meetOuter(toRunnerAction(endTurn(toRunnerAction(passRun(used)))));
  }

  it("on a later turn the last counter removes Malandragem from the game, not to the heap, and the outer Ice Wall is still bypassed (CR 10.9.1, 10.3.4, 9.1.4)", () => {
    const { before, state } = takeListed(laterTurn(), bypass);
    expect(before.cards[MALANDRAGEM]!.powerCounters).toBe(1);
    expect(state.cards[MALANDRAGEM]!.zone).toBe("removed-from-game");
    expect(state.runner.discardPile).not.toContain(MALANDRAGEM);
    expect(state.runner.installed).not.toContain(MALANDRAGEM);
    expect(onward(state).run?.encounter?.iceId).toBe(INNER);
  });

  it("control: on that later turn, without the bypass, the outer Ice Wall ends the run and Malandragem keeps its counter (CR 10.9.1)", () => {
    const s = onward(laterTurn());
    expect(s.run).toBeFalsy();
    expect(s.cards[MALANDRAGEM]!.zone).toBe("runner:installed");
    expect(s.cards[MALANDRAGEM]!.powerCounters).toBe(1);
  });
});

describe("virus counters on Daily Casts that were never loaded (CR 10.9.3, 10.9.1)", () => {
  const DAILY = "daily-casts-1";

  /** Contaminate has put 3 virus counters on Daily Casts, which hosts 8. */
  function contaminated(): GameState {
    let s = toRunnerAction(
      newGame({
        rd: Array<string>(4).fill("ice-wall"),
        grip: ["daily-casts", "contaminate"],
      }),
    );
    s = play(runnerInstall(s, DAILY), "contaminate-1");
    expect(s.cards[DAILY]!.virusCounters).toBe(3);
    expect(s.cards[DAILY]!.hostedCredits).toBe(8);
    return s;
  }

  it("purging the virus counters does not make Daily Casts empty: it stays installed with its 8 credits and pays 2 next turn (CR 10.9.3)", () => {
    const corp = toCorpAction(contaminated());
    const purged = takeListed(corp, { type: "basic_purge_virus" }).state;
    expect(purged.cards[DAILY]!.virusCounters ?? 0).toBe(0);
    expect(purged.cards[DAILY]!.zone).toBe("runner:installed");
    expect(purged.cards[DAILY]!.hostedCredits).toBe(8);
    const next = toRunnerAction(purged);
    expect(next.runner.credits).toBe(purged.runner.credits + 2);
    expect(next.cards[DAILY]!.hostedCredits).toBe(6);
  });

  it("with no purge, taking the last 2 credits makes Daily Casts empty and trashes it, though 3 virus counters are still on it (CR 10.9.1)", () => {
    let s = contaminated();
    for (let turn = 0; turn < 3; turn++) s = toRunnerAction(endTurn(s));
    // Control: at 2 credits it is still installed.
    expect(s.cards[DAILY]!.zone).toBe("runner:installed");
    expect(s.cards[DAILY]!.hostedCredits).toBe(2);
    expect(s.cards[DAILY]!.virusCounters).toBe(3);
    const corp = toCorpAction(s);
    const last = toRunnerAction(corp);
    expect(last.runner.credits).toBe(corp.runner.credits + 2);
    expect(last.cards[DAILY]!.zone).toBe("runner:heap");
  });
});

describe("Dr. Lovegood and Daily Casts' last 2 credits as the Runner's turn begins (CR 9.6.10, 9.2.8d, 10.9.1)", () => {
  const DAILY = "daily-casts-1";

  /** Daily Casts hosts 2 credits and both abilities are pending. */
  function lastTake(): GameState {
    let s = toRunnerAction(
      newGame({
        rd: Array<string>(4).fill("ice-wall"),
        grip: ["daily-casts", "dr-lovegood"],
      }),
    );
    s = runnerInstall(s, DAILY);
    for (let turn = 0; turn < 3; turn++) s = toRunnerAction(endTurn(s));
    s = toTurnBeginChoice(runnerInstall(s, "dr-lovegood-1"), "runner");
    expect(s.cards[DAILY]!.hostedCredits).toBe(2);
    return s;
  }

  it.skip("Dr. Lovegood first, choosing Daily Casts: its pending take never resolves, so no credits are taken and it stays installed with 2, which it pays the turn after before it is trashed (filed, area 10, CR 9.6.10, 9.1.9a)", () => {
    const s = lastTake();
    const blanked = toRunnerAction(
      takeOffer(takeOffer(s, "Dr. Lovegood"), `love:${DAILY}`),
    );
    expect(blanked.runner.credits).toBe(s.runner.credits);
    expect(blanked.cards[DAILY]!.zone).toBe("runner:installed");
    expect(blanked.cards[DAILY]!.hostedCredits).toBe(2);

    const next = toTurnBeginChoice(blanked, "runner");
    const taken = takeOffer(next, "Daily Casts");
    expect(taken.runner.credits).toBe(next.runner.credits + 2);
    expect(taken.cards[DAILY]!.zone).toBe("runner:heap");
  });

  it("control: Daily Casts first pays 2 and is trashed, so Dr. Lovegood cannot choose it (CR 9.2.8d, 10.9.1)", () => {
    const s = lastTake();
    const taken = takeOffer(s, "Daily Casts");
    expect(taken.runner.credits).toBe(s.runner.credits + 2);
    expect(taken.cards[DAILY]!.zone).toBe("runner:heap");
    // Dr. Lovegood himself is the one installed card left.
    const targets = taken.pendingChoice?.options.map((o) => o.id) ?? [];
    expect(targets).not.toContain(`love:${DAILY}`);
  });
});

describe("Penumbral Toolkit's credits, with The Twinning installed (CR 10.9.1, 10.3.4, 9.1.4, 1.10.4b)", () => {
  const TOOLKIT = "penumbral-toolkit-1";
  const TWINNING = "the-twinning-1";
  const boost: Action = {
    type: "use_paid_ability",
    cardId: "corroder-1",
    abilityId: "corroder-pump",
  };
  const breakSub: Action = {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  };

  /**
   * The turn after the Runner installs Penumbral Toolkit (4 credits), The
   * Twinning and Corroder. An Ice Wall protects HQ, Mimic is in the grip and
   * the Runner's credit pool is empty.
   */
  function toolkitOnly(): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["penumbral-toolkit", "the-twinning", "corroder", "mimic"],
    });
    s = toRunnerAction(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s.runner.credits = 7; // The three install costs, 2 + 3 + 2.
    for (const id of [TOOLKIT, TWINNING, "corroder-1"])
      s = runnerInstall(s, id);
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 0; // An empty pool leaves only the Toolkit to pay.
    expect(s.cards[TOOLKIT]!.hostedCredits).toBe(4);
    return s;
  }

  const meetWall = (s: GameState) =>
    startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });

  /** Where the Ice Wall is passed, or the run has ended. */
  const pastWall = (s: GameState) =>
    walk(s, (x) => x.run?.phase !== "encounter_ice");

  /** Three credits spent in one run, then the Ice Wall again next turn. */
  function lastCreditLeft(): GameState {
    let s = meetWall(toolkitOnly());
    for (const action of [boost, boost, breakSub]) s = act(s, action);
    expect(s.cards[TOOLKIT]!.hostedCredits).toBe(1);
    // Three credits in one turn, one counter: "the first time each turn".
    expect(s.cards[TWINNING]!.powerCounters).toBe(1);
    s = walkAndTake(pastWall(s), (legal) =>
      legal.find((a) => a.type === "jack_out"),
    );
    s = toRunnerAction(endTurn(toRunnerAction(s)));
    s.runner.credits = 0; // As above.
    s = meetWall(s);
    return s;
  }

  it("the last credit pays for a break: Penumbral Toolkit is trashed, the subroutine is still broken, and The Twinning gets its second counter (CR 10.9.1, 10.3.4, 9.1.4)", () => {
    const { state } = takeListed(lastCreditLeft(), breakSub);
    expect(state.cards[TOOLKIT]!.zone).toBe("runner:heap");
    expect(state.cards[TWINNING]!.powerCounters).toBe(2);
    expect(pastWall(state).run?.phase).toBe("movement");
  });

  it("control: with the last credit unspent the Ice Wall ends the run, and Penumbral Toolkit and The Twinning keep 1 each (CR 10.9.1)", () => {
    const s = pastWall(lastCreditLeft());
    expect(s.run?.phase).not.toBe("movement");
    expect(s.cards[TOOLKIT]!.hostedCredits).toBe(1);
    expect(s.cards[TWINNING]!.powerCounters).toBe(1);
  });

  it("outside a run its 4 credits cannot pay Mimic's install cost of 3, which 3 credits in the pool can (CR 1.10.4b)", () => {
    const install: Action = {
      type: "basic_install",
      cardId: "mimic-1",
      destination: { kind: "installed" },
    };
    const s = toolkitOnly();
    expect(legalActions(s)).not.toContainEqual(install);
    expect(applyAction(s, install).ok).toBe(false);
    s.runner.credits = 3; // The control: the same turn with the cost in hand.
    expectStateDelta(s, runnerInstall(s, "mimic-1"), { "runner.credits": -3 });
  });
});
