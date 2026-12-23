/**
 * TL-rulings batch g: the swaps Surfer and ezaM must refuse.
 *
 * Written from the rules and the printed text only:
 *
 * - Surfer: "2[credit]: Swap a piece of barrier ice currently being
 *   encountered with a piece of ice directly before or after it. The run
 *   continues from this new position. You are still encountering that ice."
 * - ezaM: "[click]: Swap this ice with another installed piece of ice."
 * - CR 9.5.6c: "A paid ability that refers to ice the Runner is encountering
 *   can only be used during an encounter with a piece of ice that meets all
 *   stipulations used in referring to it." Surfer's stipulation is barrier.
 * - CR 9.5.2a: "If the trigger cost of a paid ability begins with a [click]
 *   symbol, the ability is an action. A player can use one action paid
 *   ability during each action window on their turn."
 * - CR 1.16.1: "If a player cannot pay the full cost of an action or ability
 *   all at once ... they cannot use the effect associated with that cost."
 * - CR 3.4.3, 9.1.7: ice is inactive until rezzed, and so are its abilities.
 * - CR 8.8.3: swapped installed cards stay installed, each keeping its rez
 *   state; CR 6.2.7d: the Runner stays with the encountered ice and goes on
 *   from its new position.
 * - CR 10.2.2a: an unrezzed card's title is hidden from the Runner and a
 *   spectator.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  applyAction,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whether `cardId`'s paid ability is a legal action now. */
function canUse(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
}

/** The listed use of `cardId`'s paid ability; throws when none is listed. */
function useOf(s: GameState, cardId: string) {
  const action = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (!action) throw new Error(`${cardId}'s ability is not listed`);
  return action;
}

/** Choose the open choice's option whose id names `cardId`, if a choice is open. */
function chooseNamingIfAsked(s: GameState, cardId: string): GameState {
  if (!s.pendingChoice) return s;
  const option = s.pendingChoice.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

describe("Surfer swaps only a barrier being encountered (CR 9.5.6c, 1.16.1)", () => {
  /**
   * HQ is protected by `outer` (position 0) and `inner` (position 1), both
   * unrezzed; the Runner installs Surfer. Returns the Runner's action.
   */
  function board(outer: string, inner: string): GameState {
    let s = newGame({ hq: [outer, inner], grip: ["surfer"] });
    // Credits are not what these tests are about: enough to rez.
    s.corp.credits = 10;
    s = corpInstall(s, `${inner}-1`, { ice: "hq" });
    s = corpInstall(s, `${outer}-1`, { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "surfer-1");
    if (
      JSON.stringify(s.servers.hq.ice) !==
      JSON.stringify([`${outer}-1`, `${inner}-1`])
    ) {
      throw new Error(`HQ's ice is ${s.servers.hq.ice.join(", ")}`);
    }
    return s;
  }

  it("control: encountering the rezzed Ice Wall (a barrier) with Enigma behind it, Surfer may be used: for 2 credits Ice Wall and Enigma trade places and the Runner is still encountering Ice Wall, now at position 1 (CR 6.2.7d)", () => {
    let s = startRun(board("ice-wall", "enigma"), "hq", "encounter_ice", 0, {
      rez: ["ice-wall-1"],
    });
    expect(canUse(s, "surfer-1")).toBe(true);
    const before = snapshot(s);
    s = act(s, useOf(s, "surfer-1"));
    // The Runner's choice of adjacent ice does not name the unrezzed Enigma.
    for (const viewer of ["runner", "spectator"] as const) {
      expect(
        JSON.stringify(getPublicView(s, viewer).pendingChoice ?? null),
        `${viewer}: Enigma's title`,
      ).not.toMatch(/enigma/i);
    }
    s = chooseNamingIfAsked(s, "enigma-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": {
        from: ["ice-wall-1", "enigma-1"],
        to: ["enigma-1", "ice-wall-1"],
      },
      "runner.credits": -2,
    });
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.position).toBe(1);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    const hq = engineIdView(s, "runner").servers.find((x) => x.id === "hq");
    expect(hq?.ice[0]).toMatchObject({ title: null, rezzed: false });
  });

  it("outside a run, at the Runner's action, Surfer may not be used", () => {
    const s = board("ice-wall", "enigma");
    expect(canUse(s, "surfer-1")).toBe(false);
  });

  it("while the Runner approaches Ice Wall, before the encounter, Surfer may not be used", () => {
    const s = startRun(board("ice-wall", "enigma"), "hq", "approach_ice", 0);
    expect(s.run?.phase, "control: approaching").toBe("approach_ice");
    expect(canUse(s, "surfer-1")).toBe(false);
  });

  it("encountering the rezzed Enigma (a code gate) with Ice Wall behind it, Surfer may not be used and an attempt is refused", () => {
    const s = startRun(board("enigma", "ice-wall"), "hq", "encounter_ice", 0, {
      rez: ["enigma-1"],
    });
    expect(s.run?.phase, "control: encountering Enigma").toBe("encounter_ice");
    expect(canUse(s, "surfer-1")).toBe(false);
    const result = applyAction(s, {
      type: "use_paid_ability",
      cardId: "surfer-1",
      abilityId: "surfer-swap",
    });
    expect(result.ok).toBe(false);
  });

  it("encountering Ice Wall with only 1 credit, Surfer may not be used (CR 1.16.1)", () => {
    let s = board("ice-wall", "enigma");
    // The Runner's credits are what this test is about only as a number:
    // 1, less than Surfer's 2.
    s.runner.credits = 1;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(s.run?.phase, "control: encountering Ice Wall").toBe(
      "encounter_ice",
    );
    expect(canUse(s, "surfer-1")).toBe(false);
  });
});

describe("ezaM swaps only as the Corp's action while rezzed (CR 9.5.2a, 9.1.7, 1.16.1)", () => {
  /**
   * ezaM protects HQ and Enigma protects R&D, both installed on turn 1.
   * With `rezEzam`, the Runner runs HQ on turn 1, the Corp rezzes ezaM on
   * approach and its subroutines resolve (the Corp leaves R&D's top card).
   * Returns the Corp's first action of turn 2.
   */
  function board(rezEzam: boolean): GameState {
    let s = newGame({ hq: ["ezam", "enigma"] });
    // Credits are not what these tests are about: enough to rez.
    s.corp.credits = 10;
    s = corpInstall(s, "ezam-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = toRunnerAction(s);
    if (rezEzam) {
      s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ezam-1"] });
      for (let i = 0; i < 10 && s.run; i++) {
        s = passRun(s);
        if (s.pendingChoice?.sourceId === "ezam-1") {
          s = act(s, { type: "choose_option", optionId: "leave-top" });
        }
      }
    }
    return toCorpAction(endTurn(s));
  }

  it("control: at the Corp's action with ezaM rezzed, its ability is listed; it costs a click and ezaM and Enigma trade places, each keeping its rez state (CR 8.8.3)", () => {
    let s = board(true);
    expect(canUse(s, "ezam-1")).toBe(true);
    const before = snapshot(s);
    s = act(s, useOf(s, "ezam-1"));
    for (const viewer of ["runner", "spectator"] as const) {
      expect(
        JSON.stringify(getPublicView(s, viewer).pendingChoice ?? null),
        `${viewer}: Enigma's title`,
      ).not.toMatch(/enigma/i);
    }
    s = chooseNamingIfAsked(s, "enigma-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": { from: ["ezam-1"], to: ["enigma-1"] },
      "servers.rd.ice": { from: ["enigma-1"], to: ["ezam-1"] },
      "corp.clicks": -1,
    });
    expect(s.cards["ezam-1"]?.rezzed).toBe(true);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    const hq = engineIdView(s, "runner").servers.find((x) => x.id === "hq");
    expect(hq?.ice[0]).toMatchObject({ title: null, rezzed: false });
  });

  it("with ezaM unrezzed, its ability is not listed at the Corp's action and an attempt is refused", () => {
    const s = board(false);
    expect(s.cards["ezam-1"]?.rezzed, "control: unrezzed").toBe(false);
    expect(canUse(s, "ezam-1")).toBe(false);
    const result = applyAction(s, {
      type: "use_paid_ability",
      cardId: "ezam-1",
      abilityId: "ezam-swap",
    });
    expect(result.ok).toBe(false);
  });

  it("on the Runner's turn, with ezaM rezzed, the Corp may not use it: not at the Runner's action and not during a run on R&D", () => {
    let s = toRunnerAction(endTurn(board(true)));
    expect(s.cards["ezam-1"]?.rezzed, "control: rezzed").toBe(true);
    expect(canUse(s, "ezam-1")).toBe(false);
    s = startRun(s, "rd", "approach_ice", 0);
    expect(canUse(s, "ezam-1")).toBe(false);
  });

  it("after the Corp spends its last click, in the window that follows, ezaM may not be used (CR 1.16.1)", () => {
    let s = board(true);
    while (s.corp.clicks > 1) s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    expect(s.corp.clicks, "control: no click left").toBe(0);
    expect(s.activeSide).toBe("corp");
    expect(canUse(s, "ezam-1")).toBe(false);
  });
});
