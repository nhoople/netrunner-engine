/**
 * Abilities that meet their condition as an encounter begins, each on its own
 * card, when an ability resolved before them ends the run: they do not resolve
 * (CR 6.8.2b, 9.2.8f). From the cards' printed text:
 *
 * - Tollbooth: "When the Runner encounters this ice, they must pay 3[credit],
 *   if able. If they do not, end the run."
 * - “Baklan” Bochkin: "The first time you encounter a piece of ice
 *   during each run, place 1 power counter on this resource."
 * - Chisel: "Whenever you encounter host ice, if its strength is 0 or less,
 *   trash it. Otherwise, place 1 virus counter on this program."
 * - Nasir Meidan: "Whenever you encounter a piece of ice after an approach
 *   during which that ice was rezzed, lose all credits in your credit pool.
 *   Gain credits equal to the rez cost of that ice."
 * - Nero Severn: "Once per turn → When you encounter a sentry, you may jack
 *   out."
 * - Compile: "The first time you encounter a piece of ice during this run, you
 *   may search your stack or heap for a program and install it."
 * - MKUltra: "Whenever you encounter a sentry, you may install this program
 *   from your heap."
 * - Data Raven: "When the Runner encounters this ice, they must take 1 tag or
 *   end the run."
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
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { hostCard, putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import { optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("on the Corp's turn Tollbooth's ability resolves first, and may end the run (CR 9.2.8b)", () => {
  /** An Offer You Can't Refuse has the Runner run HQ, protected by Tollbooth. */
  function runOffered(
    credits: number,
    options: { runnerIdentity?: string; rezzed: boolean },
    setUp: (s: GameState) => void = () => undefined,
  ): GameState {
    let s = newGame({
      ...(options.runnerIdentity
        ? { runnerIdentity: options.runnerIdentity }
        : {}),
      hq: ["tollbooth", "an-offer-you-cant-refuse", "hedge-fund"],
      grip: ["sure-gamble"],
    });
    s = corpInstall(s, "tollbooth-1", { ice: "hq" });
    s.cards["tollbooth-1"]!.rezzed = options.rezzed;
    s.corp.credits = 20;
    s.runner.credits = credits;
    setUp(s);
    s = play(s, "an-offer-you-cant-refuse-1");
    s = takeOffer(s, "offer-central:hq");
    return walk(takeOffer(s, "offer-run"), (now) => !now.run, {
      rez: ["tollbooth-1"],
    });
  }

  it.each([
    { credits: 2, counters: 0, then: "ended the run, so none is placed" },
    { credits: 5, counters: 1, then: "was paid, so it is placed" },
  ])(
    "Baklan's power counter, with $credits credits: Tollbooth $then",
    ({ credits, counters }) => {
      const s = runOffered(credits, { rezzed: true }, (now) => {
        putCard(now, "baklan-bochkin", "runner:installed");
      });
      expect(s.cards["baklan-bochkin-1"]!.powerCounters ?? 0).toBe(counters);
    },
  );

  it.each([
    { credits: 2, counters: 0, then: "ended the run, so none is placed" },
    { credits: 5, counters: 1, then: "was paid, so it is placed" },
  ])(
    "Chisel's virus counter, with $credits credits: Tollbooth $then",
    ({ credits, counters }) => {
      const s = runOffered(credits, { rezzed: true }, (now) => {
        hostCard(now, "chisel", "tollbooth-1");
      });
      expect(s.cards["chisel-1"]!.virusCounters ?? 0).toBe(counters);
    },
  );

  it.each([
    { credits: 2, left: 2, then: "ended the run, so they keep the 2" },
    { credits: 5, left: 8, then: "was paid, so they have its rez cost, 8" },
  ])(
    "Nasir Meidan, with $credits credits, when the Corp rezzed it on approach: Tollbooth $then",
    ({ credits, left }) => {
      const s = runOffered(credits, {
        runnerIdentity: "nasir-meidan-cyber-explorer",
        rezzed: false,
      });
      expect(s.cards["tollbooth-1"]!.rezzed).toBe(true);
      expect(s.runner.credits).toBe(left);
    },
  );
});

describe("Nero Severn's Runner may jack out before the other abilities of the encounter (CR 9.2.8d)", () => {
  /** Nero's question, in a run on R&D protected by `sentry`, rezzed on approach. */
  function atNerosQuestion(sentry: string, event?: string): GameState {
    let s = newGame({
      runnerIdentity: "nero-severn-information-broker",
      hq: [sentry],
      grip: event ? [event] : [],
      stack: ["corroder", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(endTurn(corpInstall(s, `${sentry}-1`, { ice: "rd" })));
    s.runner.credits = 20;
    putCard(s, "mkultra", "runner:heap");
    s = event
      ? act(s, { type: "play_event", cardId: `${event}-1`, serverId: "rd" })
      : act(s, { type: "basic_run", serverId: "rd" });
    s = walk(s, (now) => legalActions(now).some((a) => a.type === "rez_ice"));
    s = act(s, { type: "rez_ice", cardId: `${sentry}-1` });
    s = walk(s, (now) => now.pendingChoice !== null);
    if (optionIds(s).includes("jack_out")) return s;
    const nero = s.pendingChoice!.options.find((o) =>
      o.label.includes("Nero Severn"),
    );
    return takeOffer(s, nero!.id);
  }

  /** The cards whose abilities ask the Runner anything until the run is over. */
  function askedAfter(s: GameState): string[] {
    const asked: string[] = [];
    while (s.run) {
      if (s.pendingChoice) {
        asked.push(
          s.pendingChoice.sourceId,
          ...s.pendingChoice.options.map((o) => o.label),
        );
        const last = s.pendingChoice.options.at(-1)!;
        s = act(s, { type: "choose_option", optionId: last.id });
      } else s = walk(s, (now) => !now.run || now.pendingChoice !== null);
    }
    return asked;
  }

  it.each([
    { card: "mkultra-1", sentry: "rototurret", event: undefined },
    { card: "compile-1", sentry: "rototurret", event: "compile" },
    { card: "data-raven-1", sentry: "data-raven", event: undefined },
  ])(
    "$card asks nothing once the Runner has jacked out, and asks if they go on",
    ({ card, sentry, event }) => {
      const s = atNerosQuestion(sentry, event);
      expect(askedAfter(pick(s, "continue"))).toContain(card);
      expect(askedAfter(pick(s, "jack_out"))).toEqual([]);
    },
  );
});
