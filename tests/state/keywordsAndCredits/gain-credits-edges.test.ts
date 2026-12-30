/**
 * Edges of gaining credits and of what happens beside a gain, each from the
 * cards' printed text:
 *
 * - Bailiff: "Whenever the Runner breaks a subroutine on Bailiff, gain
 *   1[credit]."
 * - Pālanā Foods: Sustainable Growth: "The first time each turn the Runner
 *   draws a card, gain 1[credit]."
 * - Nihilo Agent: "When your discard phase ends, give the Runner 1 tag, take
 *   1 bad publicity, and remove 1 hosted power counter."
 * - Raymond Flint: "Whenever the Corp takes bad publicity, breach HQ."
 * - Bug Out Bag: "When you install this resource, place X power counters on
 *   it."
 * - Weyland Consortium: Building a Better World: "Gain 1[credit] whenever you
 *   play a transaction operation."
 * - API-S Keeper Isobel: "When your turn begins, you may remove an advancement
 *   token from an installed card to gain 3[credit]."
 * - Liquidation: "Trash any number of your rezzed cards and gain 3[credit] for
 *   each card trashed."
 * - Nero Severn: "Once per turn → When you encounter a sentry, you may jack
 *   out."
 * - Şifr: "Once per turn → When you encounter a piece of ice, you may lower
 *   your maximum hand size by 1 until your next turn begins to set that ice's
 *   strength to 0."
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
import { suppressAbilities } from "../../../src/state/continuous/lingeringEffects.js";
import {
  act,
  actWithEvents,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { ofKind } from "../../helpers/events.js";
import { walk } from "../../helpers/walk.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("gains from what the Runner does", () => {
  it("Bailiff: the Corp gains 1 credit when the Runner breaks its subroutine", () => {
    let s = newGame({ hq: ["bailiff"], grip: ["corroder"] });
    s = endTurn(corpInstall(s, "bailiff-1", { ice: "rd" }));
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["bailiff-1"] });
    const before = s.corp.credits;
    s = act(
      s,
      legalActions(s).find((a) => a.type === "break_subroutine")!,
    );
    expect(s.corp.credits).toBe(before + 1);
  });

  /** The Runner's turn against Pālanā Foods, with cards in the stack to draw. */
  function againstPalana(): GameState {
    return endTurn(
      newGame({
        hq: ["hedge-fund"],
        corpIdentity: "palana-foods-sustainable-growth",
        stack: Array<string>(6).fill("sure-gamble"),
      }),
    );
  }
  /** Draw a card with a click and play on to the Runner's next click. */
  const draw = (s: GameState) => {
    const drew = act(s, { type: "basic_draw" });
    expect(drew.pendingChoice, "the gain is not a choice").toBeNull();
    return drew;
  };

  it("Pālanā Foods: 1 credit for the Runner's first draw of the turn, and none for the second", () => {
    const s = againstPalana();
    const once = draw(s);
    expect(once.corp.credits).toBe(s.corp.credits + 1);
    const twice = draw(walk(once, (now) => now.timingKey === s.timingKey));
    expect(twice.runner.hand.length).toBe(s.runner.hand.length + 2);
    expect(twice.corp.credits).toBe(s.corp.credits + 1);
  });

  it("Pālanā Foods while blank gains nothing (CR 9.1.8a)", () => {
    const s = againstPalana();
    suppressAbilities(s, s.corp.identityId);
    expect(draw(s).corp.credits).toBe(s.corp.credits);
  });
});

describe("Nihilo Agent's sentence is one instruction (CR 9.11.3, 9.2.8d)", () => {
  it("its counter is already removed when Raymond Flint's breach of HQ begins", () => {
    let s = newGame({
      hq: ["nihilo-agent", "hedge-fund"],
      grip: ["raymond-flint"],
    });
    s = runnerInstall(endTurn(s), "raymond-flint-1");
    s = toCorpAction(endTurn(s));
    s = rez(corpInstall(s, "nihilo-agent-1", "new"), "nihilo-agent-1");
    expect(s.cards["nihilo-agent-1"]!.powerCounters).toBe(3);
    s.corp.clicks = 1; // the rest of the turn is not under test
    s = walk(act(s, { type: "basic_gain_credit" }), (now) => now.run !== null);
    expect(s.run!.attackedServerId).toBe("hq");
    expect(s.corp.badPublicity).toBe(1);
    expect(s.cards["nihilo-agent-1"]!.powerCounters).toBe(2);
  });
});

describe("the install action goes on the same once X is chosen (CR 8.5.11b, 5.7.2a)", () => {
  it("after Bug Out Bag, as after Rabbit Hole, players may act before the Runner's next click", () => {
    const start = endTurn(
      newGame({
        hq: ["hedge-fund"],
        grip: ["bug-out-bag", "crypsis"],
      }),
    );
    start.runner.credits = 9;
    const install = (cardId: string) =>
      act(
        start,
        legalActions(start).find(
          (a) => a.type === "basic_install" && a.cardId === cardId,
        )!,
      );
    const plain = install("crypsis-1");
    const bag = takeOffer(install("bug-out-bag-1"), "install-x:2");
    expect(bag.cards["bug-out-bag-1"]!.powerCounters).toBe(2);
    expect(bag.timingKey).toBe(plain.timingKey);
    expect(legalActions(bag)).toEqual(legalActions(plain));
    expect(legalActions(bag)).toContainEqual({ type: "pass_window" });
  });
});

describe("gains from what the Corp does", () => {
  it("Building a Better World: 1 credit for a transaction played, none for another operation", () => {
    const gained = (operation: string) => {
      const s = newGame({
        hq: [operation, "pad-campaign"],
        corpIdentity: "weyland-consortium-building-a-better-world",
      });
      return play(s, `${operation}-1`).corp.credits - s.corp.credits;
    };
    expect(gained("hedge-fund")).toBe(4 + 1); // costs 5, gains 9
    expect(gained("celebrity-gift")).toBe(-3);
  });

  it("API-S Keeper Isobel: the Corp removes 1 advancement counter and gains 3 credits as its turn begins", () => {
    let s = newGame({ hq: ["api-s-keeper-isobel", "ice-wall"] });
    s = corpInstall(s, "api-s-keeper-isobel-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = rez(s, "api-s-keeper-isobel-1");
    s = act(toCorpAction(s), { type: "advance", cardId: "ice-wall-1" });
    s = toTurnBeginChoice(endTurn(s), "corp");
    const before = s.corp.credits;
    const removed = pick(s, "ice-wall-1");
    expect(removed.cards["ice-wall-1"]!.advancementCounters).toBe(0);
    expect(removed.corp.credits).toBe(before + 3);
  });

  it("Liquidation: it is the Corp that trashes the cards (CR 1.16.3, 8.6.5)", () => {
    let s = newGame({ hq: ["liquidation", "pad-campaign", "adonis-campaign"] });
    s.corp.credits = 20;
    for (const id of ["pad-campaign-1", "adonis-campaign-1"])
      s = rez(corpInstall(s, id, "new"), id);
    s.corp.clicks = 2;
    s = pick(play(s, "liquidation-1"), "pad-campaign-1");
    const before = s.corp.credits;
    const { state, events } = actWithEvents(s, {
      type: "choose_option",
      optionId: "done",
    });
    expect(
      ofKind(events, "trash_card").map((e) => [e.card, e.by]),
    ).toContainEqual(["pad-campaign-1", "corp"]);
    expect(state.cards["adonis-campaign-1"]!.zone).toMatch(/^server:/);
    expect(state.corp.credits).toBe(before + 3);
  });

  it("Liquidation: trashing none gains nothing", () => {
    let s = newGame({ hq: ["liquidation", "pad-campaign"] });
    s.corp.credits = 20;
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = play(s, "liquidation-1");
    const before = s.corp.credits;
    expect(pick(s, "done").corp.credits).toBe(before);
  });

  it("Subcontract: once the Corp is done, players may act as after any operation (CR 5.6.2a)", () => {
    const s = newGame({
      hq: ["subcontract", "hedge-fund", "beanstalk-royalties"],
    });
    s.runner.tags = 1;
    const plain = play(s, "hedge-fund-1");
    const done = pick(
      pick(play(s, "subcontract-1"), "hedge-fund-1"),
      "subcontract-done",
    );
    expect(done.timingKey).toBe(plain.timingKey);
    expect(done.corp.credits).toBe(plain.corp.credits);
    expect(legalActions(done)).toEqual(legalActions(plain));
    expect(done.deferAfterBasicAction ?? false).toBe(false);
  });
});

describe("an ability met as an encounter begins is one the run's end cancels (CR 6.8.2b, 9.2.8f)", () => {
  /** Nero Severn's jack out is asked as the Runner encounters Rototurret. */
  function atNerosQuestion(): GameState {
    let s = newGame({
      runnerIdentity: "nero-severn-information-broker",
      hq: ["rototurret"],
      grip: ["sifr"],
    });
    s.runner.credits = 20;
    s = toRunnerAction(
      endTurn(corpInstall(s, "rototurret-1", { ice: "rd" })),
    );
    s = act(runnerInstall(s, "sifr-1"), { type: "basic_run", serverId: "rd" });
    s = walk(s, (now) =>
      legalActions(now).some((a) => a.type === "rez_ice"),
    );
    s = act(s, { type: "rez_ice", cardId: "rototurret-1" });
    s = walk(s, (now) => now.pendingChoice !== null);
    return pickNero(s);
  }
  /** With more than one ability waiting, resolve Nero Severn's first. */
  function pickNero(s: GameState): GameState {
    if (optionIds(s).includes("jack_out")) return s;
    const nero = s.pendingChoice!.options.find((o) =>
      o.label.includes("Nero Severn"),
    );
    return takeOffer(s, nero!.id);
  }

  /** Every option the Runner is asked about until the run is over. */
  function askedAfter(s: GameState): string[] {
    const asked: string[] = [];
    while (s.run) {
      if (s.pendingChoice) {
        asked.push(...optionIds(s));
        s = takeOffer(s);
      } else s = walk(s, (now) => !now.run || now.pendingChoice !== null);
    }
    return asked;
  }

  it("Şifr is not offered once Nero Severn's Runner has jacked out", () => {
    const s = atNerosQuestion();
    expect(askedAfter(pick(s, "continue"))).toContain("sifr-accept");
    expect(askedAfter(pick(s, "jack_out"))).toEqual([]);
  });
});
