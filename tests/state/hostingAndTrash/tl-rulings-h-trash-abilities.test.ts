/**
 * Trashing and "[trash] abilities" (CR 1.19), batch h of TL-rulings. Written
 * from the rules and the printed text alone:
 *
 * - CR 1.19.1: "Trashing is the act of moving an object to its owner's
 *   discard pile."
 * - CR 1.19.3: "A trashed card is not considered to have been discarded, and
 *   vice versa."
 * - CR 1.19.4a: "'A {trash} ability' refers to a paid ability that includes
 *   {trash} in its trigger cost."
 * - CR 1.19.4b: "A player triggering such an ability only 'used a {trash}
 *   ability' if the actual cost that was paid includes {trash}."
 * - CR 7.1.5: "The Runner always has the ability 'Access → Pay the trash cost
 *   of the accessed card: Trash it.' This is the basic trash ability."
 * - CR 9.2.8d: "The player with priority during a reaction window may trigger
 *   their pending abilities in any order".
 * - CR 4.4.6b: "If a Corp card is visible to the Runner when it is trashed or
 *   discarded, it is put in Archives faceup."
 * - CR 1.13.13: when a host changes zones, its hosted objects are trashed at
 *   the next checkpoint.
 *
 * Cards: Armand "Geist" Walker: Tech Lord and Tech Trader ("Whenever you use
 * a [trash] ability, draw 1 card." / "gain 1[credit]."); Fall Guy
 * ("[interrupt] → [trash]: Prevent a player from trashing another installed
 * resource." and "[trash]: Gain 2[credit]."); Faust ("Interface → Trash a
 * card from your grip: Break 1 subroutine."); District 99 ("The first time
 * each turn a program or a piece of hardware is trashed (from any location),
 * you may place 1 power counter on District 99."); Buffer Drive ("The first
 * time each turn 1 or more cards are trashed from your grip or stack, you may
 * add 1 of those cards to the bottom of your stack."); LLDS Energy Regulator
 * ("[interrupt] → 3[credit] or [trash]: Prevent a player from trashing 1
 * installed piece of hardware."); Film Critic ("Whenever you access an
 * agenda, you may host that agenda on Film Critic").
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const GEIST = "armand-geist-walker-tech-lord";
const STACK = ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"];

const key = (a: Action) =>
  JSON.stringify(
    Object.entries(a)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => x.localeCompare(y)),
  );

/** Take `action`, which `legalActions` must list now (field by field). */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some((a) => key(a) === key(action));
  expect(listed, `${JSON.stringify(action)} is listed at ${s.timingKey}`).toBe(
    true,
  );
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Apply `action` through the public API; throws when it is refused. */
function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Let an installed card's trash go ahead when the Runner is asked. */
function acceptTrash(s: GameState): GameState {
  return legalActions(s).some((a) => a.type === "accept_installed_trash")
    ? step(s, { type: "accept_installed_trash" })
    : s;
}

/** The options of the open choice, or none. */
const options = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("Paying a trash cost is not a [trash] ability (CR 1.19.4a, 7.1.5)", () => {
  // Situation cr-1.19 #1.
  it("trashing an accessed PAD Campaign by paying its trash cost gives Tech Trader no credit and Geist no draw", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["tech-trader"],
      stack: STACK,
      runnerIdentity: GEIST,
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "tech-trader-1");
    s = startRun(s, server, "breach", null);
    // Set directly: enough credits for PAD Campaign's trash cost of 4; how
    // the Runner came by them is not what this test is about.
    s.runner.credits = 10;
    s = step(s, { type: "access_card", cardId: "pad-campaign-1" });
    const before = snapshot(s);
    s = step(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = toRunnerAction(s);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    expectStateDelta(before, s, { "runner.credits": -4 });
    expect(s.runner.hand.length, "Geist draws nothing").toBe(
      before.runner.hand.length,
    );
    expect(s.runner.deck.length).toBe(before.runner.deck.length);
  });
});

describe("Tech Trader answers the Runner's [trash] abilities", () => {
  it("the Corp's Reversed Accounts gives the Runner no credit", () => {
    let s = newGame({
      hq: ["reversed-accounts"],
      grip: ["tech-trader"],
      stack: STACK,
    });
    s = corpInstall(s, "reversed-accounts-1", "new");
    s = toRunnerAction(rez(s, "reversed-accounts-1"));
    s = toCorpAction(runnerInstall(s, "tech-trader-1"));
    const before = s.runner.credits;
    const ability = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "reversed-accounts-1",
    );
    s = step(s, ability!);
    expect(s.corp.discardPile).toContain("reversed-accounts-1");
    // It has no advancement counters, so the Runner loses nothing either.
    expect(s.runner.credits).toBe(before);
  });
});

describe("Discarding is not trashing (CR 1.19.3, 5.7.2a)", () => {
  // Situation cr-1.19 #2.
  it("discarding Corroder to hand size gives District 99 no power counter and Buffer Drive no offer", () => {
    let s = newGame({
      grip: [
        "district-99",
        "buffer-drive",
        "corroder",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = toRunnerAction(s);
    // Set directly: credits for the two installs (not what this test is about).
    s.runner.credits = 10;
    s = runnerInstall(s, "district-99-1");
    s = runnerInstall(s, "buffer-drive-1");
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    // Six cards in the grip, maximum hand size 5: one is discarded.
    expect(s.runner.hand).toHaveLength(6);
    s = act(s, { type: "discard_to_hand_size" });
    s = act(s, { type: "choose_option", optionId: "choose-card:corroder-1" });
    // Play on to the Corp's turn, noting every choice that opens.
    const offered: string[] = [];
    for (let i = 0; i < 50 && s.timingKey !== "corp.takeAction"; i++) {
      if (s.pendingChoice) {
        offered.push(...options(s));
        s = apply(s, {
          type: "choose_option",
          optionId: s.pendingChoice.options.at(-1)!.id,
        });
        continue;
      }
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "keep_starting_hand") ??
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = apply(s, next);
    }
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(offered, "no District 99 or Buffer Drive offer").toEqual([]);
    expect(s.cards["district-99-1"]?.powerCounters ?? 0).toBe(0);
    expect(s.runner.deck).not.toContain("corroder-1");
  });
});

describe("A Corp card hosted on a trashed Runner card goes to Archives (CR 1.19.1, 1.13.13, 4.4.6b)", () => {
  // Situation cr-1.19 #3.
  it("the Corp trashes Film Critic: the hosted Hostile Takeover goes to Archives faceup, and no agenda points change", () => {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["film-critic"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "film-critic-1");
    s = startRun(s, server, "breach", null);
    s = step(s, { type: "access_card", cardId: "hostile-takeover-1" });
    s = step(s, {
      type: "access_host_agenda_on_film_critic",
      cardId: "hostile-takeover-1",
      hostId: "film-critic-1",
    });
    s = toCorpAction(s);
    // Set directly: the Runner is tagged, so the Corp may trash a resource
    // (CR 10.5.3); how the tag got there is not what this test is about.
    s.runner.tags = 1;
    const before = snapshot(s);
    const pointsBefore = {
      corp: engineIdView(s, "corp").self.scorePoints,
      runner: engineIdView(s, "runner").self.scorePoints,
    };
    s = step(s, { type: "basic_trash_resource", cardId: "film-critic-1" });
    s = toCorpAction(acceptTrash(s));
    expectStateDelta(before, s, { "corp.clicks": -1, "corp.credits": -2 });
    expect(s.runner.discardPile).toContain("film-critic-1");
    expect(s.corp.discardPile).toContain("hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]?.faceup).toBe(true);
    expect(s.runner.discardPile).not.toContain("hostile-takeover-1");
    expect(s.corp.scoreArea).not.toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
    // What each seat sees: the agenda faceup in Archives, no points moved.
    const corpView = engineIdView(s, "corp");
    const runnerView = engineIdView(s, "runner");
    const spectator = engineIdView(s, "spectator");
    expect(corpView.self.discardPile).toContain("hostile-takeover-1");
    expect(runnerView.opponent.discardPileFaceup).toContain(
      "hostile-takeover-1",
    );
    expect(spectator.self.discardPile).toContain("hostile-takeover-1");
    expect(corpView.self.scorePoints).toBe(pointsBefore.corp);
    expect(runnerView.self.scorePoints).toBe(pointsBefore.runner);
  });
});

describe("Faust's grip trash is a trash, not a [trash] ability (CR 1.19.4, 1.19.4a)", () => {
  // Situation cr-1.19 #4.
  it("breaking Ice Wall with Faust by trashing Corroder from the grip gives no Tech Trader credit or Geist draw, and District 99 offers its counter", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["faust", "tech-trader", "district-99", "corroder"],
      stack: STACK,
      runnerIdentity: GEIST,
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    // Set directly: credits for three installs and the rez (not what this
    // test is about).
    s.runner.credits = 20;
    for (const id of ["faust-1", "tech-trader-1", "district-99-1"]) {
      s = runnerInstall(s, id);
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(legalActions(s)).toContainEqual({
      type: "use_paid_ability",
      cardId: "faust-1",
      abilityId: "faust-break",
    });
    const before = snapshot(s);
    s = apply(s, {
      type: "use_paid_ability",
      cardId: "faust-1",
      abilityId: "faust-break",
      costCardIds: ["corroder-1"],
    });
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(s.runner.credits, "no Tech Trader credit").toBe(
      before.runner.credits,
    );
    expect(s.runner.deck.length, "no Geist draw").toBe(
      before.runner.deck.length,
    );
    expect(s.runner.hand).toEqual(
      before.runner.hand.filter((id) => id !== "corroder-1"),
    );
    // District 99 sees a program trashed: the Runner may place a counter.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(options(s)).toHaveLength(2);
    const place = options(s).find((id) => id !== "decline");
    s = apply(s, { type: "choose_option", optionId: place! });
    expect(s.cards["district-99-1"]?.powerCounters).toBe(1);
  });
});

describe("One [trash] ability meets Geist's and Tech Trader's conditions together (CR 9.1.6a, 9.2.8d)", () => {
  /** Geist, with Tech Trader and Fall Guy installed, at the Runner's action. */
  function rig(): GameState {
    let s = newGame({
      grip: ["tech-trader", "fall-guy"],
      stack: STACK,
      runnerIdentity: GEIST,
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "tech-trader-1");
    return runnerInstall(s, "fall-guy-1");
  }

  const useFallGuy: Action = {
    type: "use_paid_ability",
    cardId: "fall-guy-1",
    abilityId: "fall-guy-credits",
  };

  // Situation cr-1.19 #5, the outcome.
  it("Fall Guy's [trash]: Gain 2[credit] gives 2 + 1 credits and draws 1 card", () => {
    let s = rig();
    const before = snapshot(s);
    s = step(s, useFallGuy);
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = apply(s, { type: "choose_option", optionId: options(s)[0]! });
    }
    s = toRunnerAction(s);
    expect(s.runner.discardPile).toContain("fall-guy-1");
    expectStateDelta(before, s, {
      "runner.credits": 3,
      "runner.deck.length": -1,
    });
    expect(s.runner.hand).toHaveLength(before.runner.hand.length + 1);
  });

  // Situation cr-1.19 #5, the order.
  // TL-rulings finding: Geist's and Tech Trader's abilities both resolve at
  // once when Fall Guy's [trash] ability is used, with no order offered to
  // the Runner (no choice opens), CR 9.2.8d.
  it.skip("the Runner is offered the order of Geist's and Tech Trader's pending abilities (CR 9.2.8d; filed, cut C)", () => {
    let s = rig();
    const before = snapshot(s);
    s = step(s, useFallGuy);
    expect(s.pendingChoice, "an order choice is open").toBeTruthy();
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(anyOrder(s.pendingChoice!.options.map((o) => o.label))).toEqual(
      anyOrder([s.cards[s.runner.identityId]!.title, "Tech Trader"]),
    );
    // Nothing has resolved while the Runner decides, beyond Fall Guy's 2.
    expect(s.runner.credits).toBe(before.runner.credits + 2);
  });
});

describe("LLDS Energy Regulator's 'or' cost: only the [trash] payment is a [trash] ability (CR 1.19.4b, 9.5.2b)", () => {
  /** Retribution on Akamatsu Mem Chip, with LLDS and `extra` installed. */
  function retribution(extra: string[], identity?: string): GameState {
    const rig = ["llds-energy-regulator", "akamatsu-mem-chip", ...extra];
    let s = newGame({
      grip: rig,
      hq: ["retribution"],
      stack: STACK,
      runnerIdentity: identity,
    });
    s = endTurn(s);
    // Set directly: credits for the installs and LLDS's 3[credit] cost (not
    // what this test is about).
    s.runner.credits = 10;
    for (const defId of rig) s = runnerInstall(s, `${defId}-1`);
    s = endTurn(s);
    // Set directly: the Runner is tagged, so the Corp may play Retribution.
    s.runner.tags = 1;
    s.runner.credits = 10;
    s = step(s, { type: "play_operation", cardId: "retribution-1" });
    return step(s, {
      type: "choose_trash_program",
      cardId: "akamatsu-mem-chip-1",
    });
  }

  const lldsUse = (s: GameState, payWithTrash: boolean) =>
    legalActions(s).find((a) => {
      if (a.type !== "use_paid_ability") return false;
      if (a.cardId !== "llds-energy-regulator-1") return false;
      const r = applyAction(s, a);
      return (
        r.ok &&
        r.state.runner.discardPile.includes("llds-energy-regulator-1") ===
          payWithTrash
      );
    });

  /** Use LLDS paying with `payWithTrash`, let the trash resolve, settle. */
  function prevent(s: GameState, payWithTrash: boolean): GameState {
    const use = lldsUse(s, payWithTrash);
    expect(
      use,
      payWithTrash ? "LLDS by [trash]" : "LLDS by 3[credit]",
    ).toBeDefined();
    s = acceptTrash(step(s, use!));
    return toCorpAction(s);
  }

  // Situation cr-1.19 #6, version A with Geist.
  it("Geist: preventing by paying 3[credit] draws nothing, and LLDS stays installed", () => {
    let s = retribution([], GEIST);
    const before = snapshot(s);
    s = prevent(s, false);
    expect(s.runner.installed).toContain("akamatsu-mem-chip-1");
    expect(s.runner.installed).toContain("llds-energy-regulator-1");
    expectStateDelta(before, s, { "runner.credits": -3 });
    expect(s.runner.hand).toHaveLength(before.runner.hand.length);
  });

  // Situation cr-1.19 #6, version B with Geist.
  it("Geist: preventing by trashing LLDS draws 1 card during the Corp's turn", () => {
    let s = retribution([], GEIST);
    const before = snapshot(s);
    s = prevent(s, true);
    expect(s.activeSide).toBe("corp");
    expect(s.runner.installed).toContain("akamatsu-mem-chip-1");
    expect(s.runner.discardPile).toContain("llds-energy-regulator-1");
    expectStateDelta(before, s, { "runner.deck.length": -1 });
    expect(s.runner.hand).toHaveLength(before.runner.hand.length + 1);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  // Situation cr-1.19 #6, version A with Tech Trader.
  it("Tech Trader: preventing by paying 3[credit] gains nothing back", () => {
    let s = retribution(["tech-trader"]);
    const before = snapshot(s);
    s = prevent(s, false);
    expect(s.runner.installed).toContain("akamatsu-mem-chip-1");
    expectStateDelta(before, s, { "runner.credits": -3 });
  });

  // Situation cr-1.19 #6, version B with Tech Trader.
  it("Tech Trader: preventing by trashing LLDS gains 1[credit]", () => {
    let s = retribution(["tech-trader"]);
    const before = snapshot(s);
    s = prevent(s, true);
    expect(s.runner.installed).toContain("akamatsu-mem-chip-1");
    expect(s.runner.discardPile).toContain("llds-energy-regulator-1");
    expectStateDelta(before, s, { "runner.credits": 1 });
  });
});

describe("Fall Guy saves Tech Trader: Tech Trader still sees the [trash] ability (CR 9.1.6a, 1.19.4a)", () => {
  // Situation cr-1.19 #7.
  it("the Corp trashes Tech Trader, the Runner uses Fall Guy's interrupt: Tech Trader stays and the Runner gains 1[credit]", () => {
    let s = newGame({ grip: ["tech-trader", "fall-guy"] });
    s = endTurn(s);
    s = runnerInstall(s, "tech-trader-1");
    s = runnerInstall(s, "fall-guy-1");
    s = endTurn(s);
    // Set directly: the Runner is tagged, so the Corp may trash a resource
    // (CR 10.5.3); how the tag got there is not what this test is about.
    s.runner.tags = 1;
    const before = snapshot(s);
    s = step(s, { type: "basic_trash_resource", cardId: "tech-trader-1" });
    s = step(s, {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-prevent",
    });
    s = toCorpAction(acceptTrash(s));
    expect(s.runner.installed).toContain("tech-trader-1");
    expect(s.runner.discardPile).toContain("fall-guy-1");
    expectStateDelta(before, s, {
      "corp.clicks": -1,
      "corp.credits": -2,
      "runner.credits": 1,
    });
  });
});
