/**
 * Who trashed a card, and abilities that count trashes (TL-backfill-6).
 * Written from the Comprehensive Rules and the printed cards only.
 *
 * - CR 1.14.5: "Unless otherwise noted, the controller of an ability
 *   carries out its effects ... If a player is specified to perform all or
 *   part of an effect, the specified player carries out that part". Its
 *   example: Rototurret's "Trash 1 installed program" is carried out by the
 *   Corp; Bulwark's "The Runner trashes 1 installed program" by the Runner.
 * - CR 1.14.5a: "Some trigger conditions care about effects performed by a
 *   particular player. These conditions are only met when that player is
 *   the one to carry out the relevant effect."
 * - CR 9.6.4b: "If the trigger condition of an ability is met more than
 *   once between consecutive checkpoints, multiple instances of that
 *   ability become pending". CR 10.3.1a: each active conditional ability
 *   looks at the changes since the last checkpoint.
 * - Ronald Five: "Whenever the Runner trashes a Corp card (including this
 *   asset), they lose [click]." Singularity: "Run a remote server. If
 *   successful, instead of breaching that server, trash all cards
 *   installed in the root of that server."
 * - Skorpios Defense Systems: Persuasive Power: "Whenever 1 or more Runner
 *   cards would be trashed (from any location), set those cards aside ...
 *   You may remove 1 of them from the game. Then, add all of those cards
 *   that are still set aside to the heap. Ignore this ability if you have
 *   already removed a card from the game with it this turn." The Price:
 *   "Trash the top 4 cards of your stack." Moshing: "As an additional cost
 *   to play this event, trash 3 cards from your grip." Guinea Pig: "Trash
 *   your grip."
 * - Boi-tatá: "If you trashed any of your installed cards this turn, paid
 *   abilities on this program cost 1[credit] less to use." / "3[credit]:
 *   +3 strength." Grim: "[subroutine] Trash 1 installed program."
 * - Storgotic Resonator: "The first time each turn you trash a card that
 *   matches the faction of the Runner's identity (from any location),
 *   place 1 power counter on this asset."
 * - Reaver: "The first time you trash an installed card each turn, draw 1
 *   card." It's a Trap!: "[subroutine] The Runner trashes 1 of their
 *   installed cards. Trash this ice." Markus 1.0: "[subroutine] The Runner
 *   trashes 1 of their installed cards." Cloud Eater: "[subroutine] Trash
 *   1 installed Runner card." (no player named: the Corp trashes).
 * - Harbinger: "When this program would be trashed, turn it facedown
 *   instead of adding it to your heap. (It is still considered trashed.)"
 * - Fall Guy: "[trash]: Gain 2[credit]." Gabriel Santiago: Consummate
 *   Professional and Fall Guy are both criminal.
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
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The same fields with the same values, in any key order. */
const key = (a: Action) =>
  JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));

/** Take `action`, which must be one `legalActions` lists now. */
function step(s: GameState, action: Action): GameState {
  const listed = legalActions(s).some((a) => key(a) === key(action));
  expect(listed, `${JSON.stringify(action)} is listed at ${s.timingKey}`).toBe(
    true,
  );
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

function find(s: GameState, type: Action["type"]): Action | undefined {
  return legalActions(s).find((a) => a.type === type);
}

/**
 * Walk on until the run ends, answering each choice with `answer` (or the
 * first option), taking a pending trash interrupt when it is the only way
 * on, and otherwise passing. Local: no shared helper walks a run through
 * the choices its subroutines open.
 */
function runToEnd(
  s: GameState,
  answer: (s: GameState) => string | undefined = () => undefined,
): GameState {
  for (let i = 0; i < 60 && s.run; i++) {
    if (s.pendingChoice) {
      const id = answer(s) ?? s.pendingChoice.options[0]!.id;
      s = step(s, { type: "choose_option", optionId: id });
      continue;
    }
    const next =
      find(s, "trigger_pending_trash_interrupt") ??
      find(s, "accept_damage") ??
      find(s, "accept_tags") ??
      find(s, "pass_window") ??
      find(s, "continue_run");
    if (!next) break;
    s = step(s, next);
  }
  return s;
}

/** Answer each choice with its first option until none is open. */
function answerFirst(s: GameState): GameState {
  for (let i = 0; i < 6 && s.pendingChoice; i++) {
    s = step(s, {
      type: "choose_option",
      optionId: s.pendingChoice.options[0]!.id,
    });
  }
  return s;
}

describe("Ronald Five: the Runner loses [click] for each Corp card they trash, all pending at the checkpoint (CR 9.6.4b, 10.3.1a)", () => {
  /**
   * The Runner's turn, with Ronald Five rezzed in one remote and `pair` the
   * cards installed in the root of the remote Singularity runs.
   */
  function singularityOn(withRonald: boolean): GameState {
    let s = newGame({
      hq: ["ronald-five", "pad-campaign", "sansan-city-grid"],
      grip: ["singularity"],
    });
    // Set directly: enough credits to rez Ronald Five; how the Corp came by
    // them is not what these tests are about.
    s.corp.credits = 10;
    s = corpInstall(s, "ronald-five-1", "new");
    s = rez(s, "ronald-five-1");
    const target = withRonald ? "ronald-five-1" : "pad-campaign-1";
    if (!withRonald) s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "sansan-city-grid-1", { root: serverOf(s, target) });
    s = toRunnerAction(endTurn(s));
    // Set directly: Singularity costs 4 credits; and 6 clicks so that a
    // loss of more or fewer than 2 clicks shows. How the Runner came by
    // them is not what these tests are about.
    s.runner.credits = 10;
    s.runner.clicks = 6;
    s = act(s, {
      type: "play_event",
      cardId: "singularity-1",
      serverId: serverOf(s, target),
    });
    // Singularity: its play action and its additional [click].
    expect(s.runner.clicks).toBe(4);
    return s;
  }

  it("Singularity trashes PAD Campaign and SanSan City Grid in another remote: the Runner loses 2 clicks", () => {
    let s = runToEnd(singularityOn(false));
    s = answerFirst(s);
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["sansan-city-grid-1"]!.zone).toBe("corp:archives");
    expect(s.runner.clicks).toBe(2);
  });

  it("Singularity trashes Ronald Five itself and SanSan City Grid: the Runner loses 2 clicks", () => {
    let s = runToEnd(singularityOn(true));
    s = answerFirst(s);
    expect(s.cards["ronald-five-1"]!.zone).toBe("corp:archives");
    expect(s.cards["sansan-city-grid-1"]!.zone).toBe("corp:archives");
    expect(s.runner.clicks).toBe(2);
  });
});

/** Option ids of the open choice that name `cardId`. */
function optionsNaming(s: GameState, cardId: string): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => id.includes(cardId));
}

/**
 * The Skorpios choice names exactly `trashed` (one option each) and no
 * other card, with one more option to remove none.
 */
function expectSkorpiosOffers(
  s: GameState,
  trashed: readonly string[],
  others: readonly string[],
) {
  expect(s.pendingChoice, "the Corp is asked").toBeTruthy();
  for (const id of trashed) expect(optionsNaming(s, id), id).toHaveLength(1);
  for (const id of others) expect(optionsNaming(s, id), id).toHaveLength(0);
  expect(s.pendingChoice!.options).toHaveLength(trashed.length + 1);
}

describe("Skorpios Defense Systems may remove at most 1 of the cards trashed together, chosen from them (CR 10.4.3; card text)", () => {
  const stack = [
    "easy-mark",
    "easy-mark",
    "easy-mark",
    "easy-mark",
    "easy-mark",
  ];

  it("The Price trashes the top 4 of the stack: the Corp chooses from exactly those 4, and the chosen one leaves the game while the other 3 go to the heap", () => {
    let s = newGame({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      grip: ["the-price", "sure-gamble"],
      stack,
    });
    s = toRunnerAction(endTurn(s));
    const top4 = s.runner.deck.slice(0, 4);
    const rest = [...s.runner.deck.slice(4), ...s.runner.hand];
    s = act(s, { type: "play_event", cardId: "the-price-1" });
    expectSkorpiosOffers(s, top4, rest);

    const chosen = top4[1]!;
    s = step(s, {
      type: "choose_option",
      optionId: optionsNaming(s, chosen)[0]!,
    });
    expect(s.cards[chosen]!.zone).toBe("removed-from-game");
    for (const id of top4.filter((x) => x !== chosen)) {
      expect(s.cards[id]!.zone, id).toBe("runner:heap");
    }
  });

  it("Moshing's additional cost trashes 3 grip cards: the Corp chooses from exactly those 3", () => {
    let s = newGame({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      grip: [
        "moshing",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "easy-mark",
      ],
      stack,
    });
    s = toRunnerAction(endTurn(s));
    const paid = ["sure-gamble-1", "sure-gamble-2", "sure-gamble-3"];
    s = act(s, { type: "play_event", cardId: "moshing-1" });
    // The Runner picks the 3 grip cards to trash as the cost, one at a time.
    for (const id of paid) {
      s = step(s, { type: "choose_option", optionId: `cost-card:${id}` });
    }
    const others = s.runner.hand.filter(
      (id) => !paid.includes(id) && id !== "moshing-1",
    );
    expectSkorpiosOffers(s, paid, [...others, ...s.runner.deck]);
  });

  it("Guinea Pig trashes the grip: the Corp chooses from exactly the grip's cards", () => {
    let s = newGame({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      grip: ["guinea-pig", "sure-gamble", "easy-mark"],
      stack,
    });
    s = toRunnerAction(endTurn(s));
    // Set directly: Guinea Pig costs 4 credits; how the Runner came by
    // them is not what this test is about.
    s.runner.credits = 10;
    const grip = s.runner.hand.filter((id) => id !== "guinea-pig-1");
    s = act(s, { type: "play_event", cardId: "guinea-pig-1" });
    expectSkorpiosOffers(s, grip, s.runner.deck);
    expect(
      anyOrder(
        s.pendingChoice!.options.flatMap((o) =>
          grip.filter((id) => o.id.includes(id)),
        ),
      ),
    ).toEqual(anyOrder(grip));
  });

  it("after removing a card from The Price's trash, Skorpios is ignored for Guinea Pig the same turn: the whole grip goes to the heap", () => {
    let s = newGame({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      grip: ["the-price", "guinea-pig", "sure-gamble", "easy-mark"],
      stack,
    });
    s = toRunnerAction(endTurn(s));
    // Set directly, as above: The Price (1) and Guinea Pig (4).
    s.runner.credits = 10;
    const top4 = s.runner.deck.slice(0, 4);
    s = act(s, { type: "play_event", cardId: "the-price-1" });
    s = step(s, {
      type: "choose_option",
      optionId: optionsNaming(s, top4[0]!)[0]!,
    });
    s = toRunnerAction(s);
    const grip = s.runner.hand.filter((id) => id !== "guinea-pig-1");
    s = act(s, { type: "play_event", cardId: "guinea-pig-1" });
    expect(s.pendingChoice, "no Skorpios choice").toBeFalsy();
    for (const id of grip) expect(s.cards[id]!.zone, id).toBe("runner:heap");
  });
});

describe("Boi-tatá counts only installed cards the Runner trashed (CR 1.14.5, 1.14.5a)", () => {
  /**
   * The Runner's turn, encountering Tithe behind Grim on HQ after Grim's
   * subroutine trashed Marjanah (the Corp chose it), with Boi-tatá
   * installed; with `fallGuy`, the Runner also trashed their own Fall Guy
   * for 2 credits before the run.
   */
  function atTitheAfterGrim(fallGuy: boolean): GameState {
    let s = newGame({
      hq: ["tithe", "grim"],
      grip: ["boi-tata", "fall-guy", "sure-gamble", "sure-gamble"],
    });
    // Set directly: enough credits to rez Grim and Tithe; how the Corp
    // came by them is not what these tests are about.
    s.corp.credits = 20;
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    s = corpInstall(s, "grim-1", { ice: "hq" });
    s = endTurn(s);
    // Set directly: enough credits for the installs and Boi-tatá's
    // ability, as above.
    s.runner.credits = 20;
    s = runnerInstall(s, "boi-tata-1");
    // The Runner's starting program, Marjanah.
    s = runnerInstall(s, "runner-program-1");
    if (fallGuy) {
      s = runnerInstall(s, "fall-guy-1");
      s = act(s, {
        type: "use_paid_ability",
        cardId: "fall-guy-1",
        abilityId: "fall-guy-credits",
      });
    }
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["grim-1"] });
    for (let i = 0; i < 40; i++) {
      if (s.run?.position === 1 && s.timingKey === "run.encounterPaw") break;
      const trash = legalActions(s).find(
        (a) =>
          a.type === "choose_trash_program" && a.cardId === "runner-program-1",
      );
      const rezTithe = legalActions(s).find(
        (a) => a.type === "rez_ice" && a.cardId === "tithe-1",
      );
      s = step(
        s,
        trash ??
          rezTithe ??
          find(s, "pass_window") ??
          find(s, "continue_run") ??
          ({ type: "pass_window" } as Action),
      );
    }
    expect(s.cards["runner-program-1"]!.zone).toBe("runner:heap");
    expect(s.timingKey).toBe("run.encounterPaw");
    return s;
  }

  const PUMP: Action = {
    type: "use_paid_ability",
    cardId: "boi-tata-1",
    abilityId: "boi-tata-pump",
  };

  it("Grim's subroutine (the Corp trashes) does not make Boi-tatá's +3 strength cheaper: it costs 3", () => {
    let s = atTitheAfterGrim(false);
    const before = snapshot(s);
    s = step(s, PUMP);
    expectStateDelta(before, s, { "runner.credits": -3 });
  });

  it("control: after the Runner trashed their own Fall Guy this turn, Boi-tatá's +3 strength costs 2", () => {
    let s = atTitheAfterGrim(true);
    const before = snapshot(s);
    s = step(s, PUMP);
    expectStateDelta(before, s, { "runner.credits": -2 });
  });
});

describe("Storgotic Resonator counts only cards the Corp trashed (CR 1.14.5a)", () => {
  /** The Corp's second turn, Storgotic Resonator rezzed, Fall Guy installed, the Runner tagged. */
  function corpTurn(): GameState {
    let s = newGame({
      hq: ["storgotic-resonator"],
      grip: ["fall-guy", "sure-gamble"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    // Set directly: enough credits to rez; how they came is not the point.
    s.corp.credits = 10;
    s = corpInstall(s, "storgotic-resonator-1", "new");
    s = rez(s, "storgotic-resonator-1");
    s = endTurn(s);
    s = runnerInstall(s, "fall-guy-1");
    s = toCorpAction(endTurn(s));
    // Set directly: the Corp may trash a resource only while the Runner is
    // tagged (CR 5.6.1); how the tag came is not what these tests are about.
    s.runner.tags = 1;
    return s;
  }

  it("control: the Corp trashes the criminal Fall Guy: 1 power counter on Storgotic Resonator", () => {
    let s = corpTurn();
    const before = snapshot(s);
    s = step(s, { type: "basic_trash_resource", cardId: "fall-guy-1" });
    s = toCorpAction(s);
    expect(s.cards["fall-guy-1"]!.zone).toBe("runner:heap");
    expect(s.cards["storgotic-resonator-1"]!.powerCounters ?? 0).toBe(
      (before.cards["storgotic-resonator-1"]!.powerCounters ?? 0) + 1,
    );
  });

  it("the Runner trashes their own criminal Fall Guy: no power counter", () => {
    let s = corpTurn();
    const before = snapshot(s);
    s = step(s, { type: "basic_gain_credit" });
    s = act(s, {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-credits",
    });
    s = toCorpAction(s);
    expect(s.cards["fall-guy-1"]!.zone).toBe("runner:heap");
    expect(s.cards["storgotic-resonator-1"]!.powerCounters ?? 0).toBe(
      before.cards["storgotic-resonator-1"]!.powerCounters ?? 0,
    );
  });
});

/**
 * The Runner's turn, with Reaver and `target` installed, the run on HQ at
 * the encounter with `ice` (rezzed on approach).
 */
function reaverAt(ice: string, target: string): GameState {
  let s = newGame({
    hq: [ice],
    grip: ["reaver", target, "sure-gamble", "sure-gamble", "sure-gamble"],
    stack: ["easy-mark", "easy-mark"],
  });
  // Set directly: enough credits to rez the ice; how the Corp came by them
  // is not what these tests are about.
  s.corp.credits = 20;
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "reaver-1");
  s = runnerInstall(s, `${target}-1`);
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

/** The trash choice's option naming `cardId`. */
const optionFor = (cardId: string) => (s: GameState) =>
  s.pendingChoice?.options.find((o) => o.id.includes(cardId))?.id;

describe("Reaver draws when the Runner trashes an installed card, including when a Corp card makes the Runner trash it (CR 1.14.5, 1.14.5a)", () => {
  it("It's a Trap!: the Runner trashes Armitage Codebusting and Reaver draws 1 card", () => {
    let s = reaverAt("its-a-trap", "armitage-codebusting");
    const before = snapshot(s);
    s = runToEnd(s, optionFor("armitage-codebusting-1"));
    expect(s.cards["armitage-codebusting-1"]!.zone).toBe("runner:heap");
    expectStateDelta(before, s, { "runner.deck.length": -1 });
  });

  it("Markus 1.0: the Runner trashes Armitage Codebusting and Reaver draws 1 card", () => {
    let s = reaverAt("markus-1-0", "armitage-codebusting");
    const before = snapshot(s);
    s = runToEnd(s, optionFor("armitage-codebusting-1"));
    expect(s.cards["armitage-codebusting-1"]!.zone).toBe("runner:heap");
    expectStateDelta(before, s, { "runner.deck.length": -1 });
  });

  it("Cloud Eater's subroutine: the Corp trashes Armitage Codebusting and Reaver draws nothing", () => {
    let s = reaverAt("cloud-eater", "armitage-codebusting");
    const before = snapshot(s);
    for (let i = 0; i < 20 && s.run?.phase === "encounter_ice"; i++) {
      const corpTrash = legalActions(s).find(
        (a) =>
          a.type === "choose_trash_program" &&
          a.cardId === "armitage-codebusting-1",
      );
      s = step(
        s,
        corpTrash ??
          find(s, "accept_damage") ??
          find(s, "accept_tags") ??
          ({ type: "pass_window" } as Action),
      );
    }
    expect(s.cards["armitage-codebusting-1"]!.zone).toBe("runner:heap");
    expect(s.runner.deck.length).toBe(before.runner.deck.length);
  });
});

describe("Harbinger turned facedown instead of going to the heap is still trashed (CR 1.14.5, 10.3.1g)", () => {
  it("It's a Trap!: the Runner trashes Harbinger, it stays installed facedown, and Reaver draws 1 card", () => {
    let s = reaverAt("its-a-trap", "harbinger");
    const before = snapshot(s);
    s = runToEnd(s, optionFor("harbinger-1"));
    expect(s.cards["harbinger-1"]!.zone).toBe("runner:installed");
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    expect(s.runner.discardPile).not.toContain("harbinger-1");
    expectStateDelta(before, s, { "runner.deck.length": -1 });
  });
});
