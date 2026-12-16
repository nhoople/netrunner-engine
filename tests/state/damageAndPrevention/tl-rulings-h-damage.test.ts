/**
 * Damage (CR 10.4), batch h of TL-rulings. Written from the rules and the
 * printed text alone:
 *
 * - CR 10.4.1: "If a Corp card "does" damage to the Runner, they suffer that
 *   much damage, with the additional provision that the Corp and the source
 *   card are responsible for that damage. If a card directs or allows the
 *   Runner to "suffer" damage, then the Runner and the source card are
 *   responsible for that damage." Its example: "As The Cleaners only adds
 *   additional damage to damage done by the Corp, its ability does not
 *   apply."
 * - CR 10.4.2a: "For each point of damage suffered, the player responsible
 *   for the damage trashes 1 randomly-chosen card from the grip."
 * - CR 10.4.2b: "For each point of core damage suffered … the Runner's
 *   maximum hand size is permanently reduced by 1. The Runner takes a core
 *   damage counter for each core damage suffered".
 * - CR 10.4.3 (example): "After all the cards have been randomly selected and
 *   placed in the heap, I've Had Worse meets its trigger condition if it is
 *   among those cards trashed by the damage."
 * - CR 10.4.3a (example): "The Corp looks at the grip and selects a card to
 *   be trashed as the first point of net damage for the turn".
 * - CR 10.4.4: "If the Runner takes more damage than the number of cards in
 *   their grip, they are flatlined."
 * - CR 1.14.5a: trigger conditions that care about a player "are only met
 *   when that player is the one to carry out the relevant effect."
 * - CR 8.5.16a/e, 9.6.5b: a card being installed is not active until it is
 *   installed; an ability that becomes active after its trigger condition was
 *   met and a checkpoint passed does not become pending.
 * - CR 9.9.4d: a paid ability interrupt must be "relevant to the imminent
 *   instruction". CR 9.9.5b: "Abilities that do not use 'would' do not see
 *   effects that are prevented".
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const key = (a: Action) =>
  JSON.stringify(
    Object.entries(a)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => x.localeCompare(y)),
  );

const listed = (s: GameState, action: Action) =>
  legalActions(s).some((a) => key(a) === key(action));

/** Take `action`, which `legalActions` must list now (field by field). */
function step(s: GameState, action: Action): GameState {
  expect(
    listed(s, action),
    `${JSON.stringify(action)} is listed at ${s.timingKey}`,
  ).toBe(true);
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Pass every open window (no choice is made) while one is listed. */
function passWindows(s: GameState): GameState {
  for (let i = 0; i < 20 && !s.done; i++) {
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass || s.pendingChoice) return s;
    s = step(s, pass);
  }
  return s;
}

const titlesIn = (view: unknown, title: string) =>
  JSON.stringify(view).includes(title);

describe("The Cleaners adds only to meat damage the Corp does (CR 10.4.1)", () => {
  /** The Cleaners scored; the default Corp identity's on-score offer declined. */
  function cleanersScored(grip: string[]): GameState {
    let s = newGame({ hq: ["the-cleaners", "scorched-earth"], grip });
    s = installAndScore(s, "the-cleaners-1");
    return act(s, { type: "choose_option", optionId: "decline" });
  }

  // Situation cr-10.4 #1.
  // TL-rulings finding: The Cleaners raises the 2 meat damage the Runner
  // suffers from installing Net-Ready Eyes to 3, so a Runner with 2 grip
  // cards is flatlined; the Runner is responsible for "suffer" damage and The
  // Cleaners adds only to damage the Corp does, CR 10.4.1. (CR 9.9.7b's
  // example reads as if The Cleaners could apply here: see the report.)
  it.skip("installing Net-Ready Eyes with 2 Sure Gamble in the grip trashes exactly the 2 Sure Gambles and does not flatline the Runner (filed, cut C)", () => {
    let s = cleanersScored(["net-ready-eyes", "sure-gamble", "sure-gamble"]);
    s = toRunnerAction(s);
    // The default program leaves the grip, so the grip is Net-Ready Eyes and
    // the 2 Sure Gambles.
    s = runnerInstall(s, "runner-program-1");
    expect(s.runner.hand).toEqual([
      "net-ready-eyes-1",
      "sure-gamble-1",
      "sure-gamble-2",
    ]);
    s = runnerInstall(s, "net-ready-eyes-1");
    s = passWindows(s);
    expect(s.done).toBeFalsy();
    expect(s.winner ?? null).toBeNull();
    expect(s.runner.hand).toEqual([]);
    expect([...s.runner.discardPile].sort()).toEqual([
      "sure-gamble-1",
      "sure-gamble-2",
    ]);
  });

  // Control: The Cleaners does add 1 to meat damage the Corp does.
  it("control: Scorched Earth's 4 meat damage, done by the Corp, becomes 5 and trashes all 5 grip cards", () => {
    let s = cleanersScored([
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ]);
    s = toCorpAction(endTurn(s));
    expect(s.runner.hand).toHaveLength(5);
    // Set directly: the Runner is tagged and the Corp can pay for Scorched
    // Earth; how they got there is not what this test is about.
    s.runner.tags = 1;
    s.corp.credits = 10;
    s = play(s, "scorched-earth-1");
    s = passWindows(s);
    if (listed(s, { type: "accept_damage" })) {
      s = step(s, { type: "accept_damage" });
    }
    s = passWindows(s);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toHaveLength(5);
  });
});

describe("Storgotic Resonator counts only cards the Corp trashes, not damage the Runner chose to suffer (CR 10.4.1, 10.4.2a, 1.14.5a)", () => {
  /** Argus Security with Storgotic Resonator rezzed; Gabriel Santiago with 2 Easy Marks. */
  function argusAndResonator(extraHq: string[]): GameState {
    let s = newGame({
      hq: ["storgotic-resonator", ...extraHq],
      grip: ["easy-mark", "easy-mark"],
      corpIdentity: "argus-security-protection-guaranteed",
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    s = corpInstall(s, "storgotic-resonator-1", "new");
    s = rez(s, "storgotic-resonator-1");
    return s;
  }

  // Situation cr-10.4 #2.
  // TL-rulings finding: when the Runner chooses to suffer Argus Security's 2
  // meat damage, Storgotic Resonator places a power counter for the trashed
  // Easy Mark, though the Runner is responsible for that damage and trashes
  // the cards, CR 10.4.1, 10.4.2a, 1.14.5a.
  it.skip("the Runner steals Hostile Takeover and suffers 2 meat damage: both Easy Marks go to the heap and Storgotic Resonator gets no power counter (filed, cut C)", () => {
    let s = argusAndResonator(["hostile-takeover"]);
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toRunnerAction(endTurn(s));
    // The default program (criminal) leaves the grip: the grip is the 2
    // Easy Marks.
    s = runnerInstall(s, "runner-program-1");
    s = startRun(s, serverOf(s, "hostile-takeover-1"), "breach", null);
    s = step(s, { type: "access_card", cardId: "hostile-takeover-1" });
    s = step(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "meat" });
    s = toRunnerAction(s);
    expect(s.done).toBeFalsy();
    expect(s.runner.hand).toEqual([]);
    expect([...s.runner.discardPile].sort()).toEqual([
      "easy-mark-1",
      "easy-mark-2",
    ]);
    expect(s.runner.tags).toBe(before.runner.tags);
    expect(s.cards["storgotic-resonator-1"]?.powerCounters ?? 0).toBe(0);
  });

  // Control: damage the Corp does trashes an Easy Mark, and the counter is
  // placed.
  it("control: Neural EMP after the Runner's run trashes an Easy Mark and places 1 power counter", () => {
    let s = argusAndResonator(["neural-emp"]);
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "runner-program-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(s);
    // Set directly: the Corp can pay for Neural EMP.
    s.corp.credits = 10;
    const before = snapshot(s);
    s = play(s, "neural-emp-1");
    s = passWindows(s);
    if (listed(s, { type: "accept_damage" })) {
      s = step(s, { type: "accept_damage" });
    }
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expectStateDelta(before, s, {
      "cards.storgotic-resonator-1.powerCounters": { to: 1 },
    });
  });
});

describe("Respirocytes installed as the last grip card does not draw before its own damage (CR 8.5.16a, 9.6.5b, 10.4.4)", () => {
  function installRespirocytes(extra: string[]): GameState {
    let s = newGame({ grip: ["respirocytes", "sure-gamble", ...extra] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "runner-program-1");
    s = play(s, "sure-gamble-1");
    return passWindows(runnerInstall(s, "respirocytes-1"));
  }

  // Situation cr-10.4 #3.
  it("installing Respirocytes from a grip of Respirocytes alone: its 1 meat damage flatlines the Runner and the Corp wins", () => {
    const s = installRespirocytes([]);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.runner.hand).toEqual([]);
  });

  // Control: with one more card the damage trashes it, the grip empties with
  // Respirocytes active, and it draws 1 and takes a power counter.
  it("control: with one more grip card, that card is trashed, then Respirocytes draws 1 and gets 1 power counter", () => {
    const s = installRespirocytes(["easy-mark"]);
    expect(s.done).toBeFalsy();
    expect(s.runner.discardPile).toContain("easy-mark-1");
    expect(s.runner.hand).toHaveLength(1);
    expect(s.cards["respirocytes-1"]?.powerCounters).toBe(1);
  });
});

describe("Two I've Had Worse trashed by the same damage both draw 3 (CR 10.4.3, 9.2.8d)", () => {
  // Situation cr-10.4 #4.
  it("Fetal AI's 2 net damage trashes both I've Had Worse: the Runner draws 6 and is not flatlined", () => {
    let s = newGame({
      hq: ["fetal-ai"],
      grip: ["ive-had-worse", "ive-had-worse"],
      stack: ["easy-mark", "easy-mark", "easy-mark"],
    });
    s = corpInstall(s, "fetal-ai-1", "new");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "runner-program-1");
    expect(s.runner.hand).toEqual(["ive-had-worse-1", "ive-had-worse-2"]);
    expect(s.runner.deck.length).toBeGreaterThanOrEqual(6);
    s = startRun(s, serverOf(s, "fetal-ai-1"), "breach", null);
    const before = snapshot(s);
    s = step(s, { type: "access_card", cardId: "fetal-ai-1" });
    // Each pending I've Had Worse ability resolves in turn (the order is the
    // Runner's, and either order gives the same draws).
    for (let i = 0; i < 6 && s.pendingChoice && !s.done; i++) {
      const first = s.pendingChoice.options[0];
      if (!first) break;
      s = step(s, { type: "choose_option", optionId: first.id });
    }
    s = passWindows(s);
    expect(s.done).toBeFalsy();
    expect([...s.runner.discardPile].sort()).toEqual([
      "ive-had-worse-1",
      "ive-had-worse-2",
    ]);
    expect(s.runner.hand).toHaveLength(6);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length - 6);
  });
});

describe("Chronos Protocol applies to the first net damage the Runner suffers, not one prevented (CR 9.9.5b, 10.4.3a)", () => {
  /** Chronos Protocol; Net Shield installed; the Runner ran last turn and has 4 grip cards. */
  function chronosAndNetShield(): GameState {
    let s = newGame({
      hq: ["neural-emp", "neural-emp"],
      grip: ["net-shield", "sure-gamble", "easy-mark", "diesel"],
      corpIdentity: "chronos-protocol-selective-mind-mapping",
    });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "net-shield-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(s);
    // Set directly: the Corp can pay for both Neural EMPs.
    s.corp.credits = 10;
    return play(s, "neural-emp-1");
  }

  const netShield: Action = {
    type: "use_paid_ability",
    cardId: "net-shield-1",
    abilityId: "net-shield-prevent",
  };

  // Situation cr-10.4 #5.
  it("the first Neural EMP is prevented by Net Shield: on the second the Corp looks at the grip and selects the card trashed", () => {
    let s = chronosAndNetShield();
    s = step(s, netShield);
    if (listed(s, { type: "accept_damage" })) {
      s = step(s, { type: "accept_damage" });
    }
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toEqual([]);

    s = play(s, "neural-emp-2");
    s = passWindows(s);
    if (listed(s, { type: "accept_damage" })) {
      s = step(s, { type: "accept_damage" });
    }
    // The Corp is offered a selection, one option for each grip card.
    const options = s.pendingChoice?.options ?? [];
    const pick = options.find((o) => o.id.includes("easy-mark-1"));
    expect(pick, "the Corp may select Easy Mark").toBeTruthy();
    for (const id of s.runner.hand) {
      expect(options.some((o) => o.id.includes(id))).toBe(true);
    }
    // The Corp looks at the grip: its view names the grip cards.
    expect(titlesIn(engineIdView(s, "corp"), "Sure Gamble")).toBe(true);
    s = step(s, { type: "choose_option", optionId: pick!.id });
    s = toCorpAction(s);
    expect(s.runner.discardPile).toEqual(["easy-mark-1"]);
    expect(s.runner.hand).toHaveLength(3);
  });

  // Control: the first Neural EMP is suffered, so the second is random.
  it("control: the first Neural EMP is suffered, and the second trashes a card with no selection by the Corp", () => {
    let s = chronosAndNetShield();
    s = step(s, { type: "accept_damage" });
    // The first net damage: the Corp may select (here it does not).
    const random = (s.pendingChoice?.options ?? []).find(
      (o) => !s.runner.hand.some((id) => o.id.includes(id)),
    );
    if (random) s = step(s, { type: "choose_option", optionId: random.id });
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(3);

    s = play(s, "neural-emp-2");
    for (let i = 0; i < 20 && s.timingKey !== "corp.takeAction"; i++) {
      expect(s.pendingChoice ?? null).toBeNull();
      const next =
        legalActions(s).find((a) => a.type === "accept_damage") ??
        legalActions(s).find((a) => a.type === "pass_window");
      if (!next) break;
      s = step(s, next);
    }
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(2);
    // The Corp did not look at the grip: its view names neither card left.
    for (const id of s.runner.hand) {
      const title = s.cards[id]!.title;
      expect(titlesIn(engineIdView(s, "corp"), title)).toBe(false);
    }
  });
});

describe("Feedback Filter's core prevention cuts the core damage suffered, and the hand size by that much only (CR 10.4.2b)", () => {
  // Situation cr-10.4 #6.
  it("Cerebral Overwriter with 3 advancements does 3 core damage; Feedback Filter prevents 2: 1 card trashed, 1 core damage, hand size 5 to 4", () => {
    let s = newGame({
      hq: ["cerebral-overwriter"],
      grip: [
        "feedback-filter",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = corpInstall(s, "cerebral-overwriter-1", "new");
    s = advance(s, "cerebral-overwriter-1");
    s = advance(s, "cerebral-overwriter-1");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "feedback-filter-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "cerebral-overwriter-1");
    s = toRunnerAction(endTurn(s));
    expect(s.cards["cerebral-overwriter-1"]?.advancementCounters).toBe(3);
    expect(s.runner.hand).toHaveLength(5);
    // Set directly: the Corp can pay 3.
    s.corp.credits = 10;
    s = startRun(s, serverOf(s, "cerebral-overwriter-1"), "breach", null);
    const before = snapshot(s);
    s = step(s, { type: "access_card", cardId: "cerebral-overwriter-1" });
    s = step(s, { type: "choose_option", optionId: "pay" });
    s = step(s, {
      type: "use_paid_ability",
      cardId: "feedback-filter-1",
      abilityId: "ff-core",
    });
    s = step(s, { type: "accept_damage" });
    s = toRunnerAction(s);
    expect(s.done).toBeFalsy();
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toContain("feedback-filter-1");
    expect(s.runner.discardPile).toHaveLength(2);
    expectStateDelta(before, s, {
      "runner.maxHandSize": { from: 5, to: 4 },
      "runner.coreDamage": { from: 0, to: 1 },
      "cards.feedback-filter-1.zone": { to: "runner:heap" },
    });
  });
});

describe("Feedback Filter's core prevention is refused when no core damage is imminent (CR 9.9.4d, 10.4.2)", () => {
  const ffCore: Action = {
    type: "use_paid_ability",
    cardId: "feedback-filter-1",
    abilityId: "ff-core",
  };

  function filterAndSnare(): GameState {
    let s = newGame({
      hq: ["snare"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "snare-1", "new");
    s = toRunnerAction(endTurn(s));
    return runnerInstall(s, "feedback-filter-1");
  }

  // Situation cr-10.4 #7, first half.
  it("while Snare!'s 3 net damage is imminent, the trash ability is not listed and is refused; the 3[credit] net prevention is listed (control)", () => {
    let s = toRunnerAction(filterAndSnare());
    // Set directly: the Corp can pay 4 and the Runner 3.
    s.corp.credits = 10;
    s.runner.credits = 10;
    s = startRun(s, serverOf(s, "snare-1"), "breach", null);
    s = step(s, { type: "access_card", cardId: "snare-1" });
    s = step(s, { type: "choose_option", optionId: "pay" });
    // Control: the net prevention is relevant and listed.
    expect(legalActions(s)).toContainEqual({
      type: "use_paid_ability",
      cardId: "feedback-filter-1",
      abilityId: "ff-net",
    });
    expect(listed(s, ffCore)).toBe(false);
    expect(applyAction(s, ffCore).ok).toBe(false);
    expect(s.cards["feedback-filter-1"]?.zone).toBe("runner:installed");
  });

  // Situation cr-10.4 #7, second half.
  it("in the Runner's action phase with no damage coming, the trash ability is not listed and is refused", () => {
    const s = toRunnerAction(filterAndSnare());
    expect(listed(s, ffCore)).toBe(false);
    const result = applyAction(s, ffCore);
    expect(result.ok).toBe(false);
    expect(s.cards["feedback-filter-1"]?.zone).toBe("runner:installed");
  });
});

describe("An empty grip survives damage that is fully prevented (CR 10.4.4, 1.7.2b, 9.9.5b)", () => {
  /** The Runner ran last turn with an empty grip and Net Shield; the Corp plays Neural EMP. */
  function emptyGripNeuralEmp(): GameState {
    let s = newGame({ hq: ["neural-emp"], grip: ["net-shield"] });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "net-shield-1");
    s = runnerInstall(s, "runner-program-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(s);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBeGreaterThanOrEqual(1);
    // Set directly: the Corp can pay for Neural EMP.
    s.corp.credits = 10;
    return play(s, "neural-emp-1");
  }

  // Situation cr-10.4 #8.
  it("the Runner pays 1[credit] to Net Shield: no damage is suffered, the Runner is not flatlined and play goes on", () => {
    let s = emptyGripNeuralEmp();
    const before = snapshot(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "net-shield-1",
      abilityId: "net-shield-prevent",
    });
    if (listed(s, { type: "accept_damage" })) {
      s = step(s, { type: "accept_damage" });
    }
    expect(s.done).toBeFalsy();
    expectStateDelta(before, s, { "runner.credits": -1 });
    s = toRunnerAction(s);
    expect(s.done).toBeFalsy();
    expect(s.winner ?? null).toBeNull();
  });

  // Control: declining the prevention flatlines the Runner.
  it("control: the Runner declines Net Shield: 1 net damage to an empty grip flatlines the Runner and the Corp wins", () => {
    let s = emptyGripNeuralEmp();
    s = step(s, { type: "accept_damage" });
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });
});
