/**
 * Who trashes a Runner card, which cards a "trash N" instruction offers, and
 * which trash conditions a trashed card meets (FX-hidden-sweep-1d).
 *
 * - CR 1.15.2: "Immediately before an instruction becomes imminent, the
 *   player resolving that instruction must first choose the targets
 *   required by that instruction." CR 1.15.2b: only valid targets.
 * - CR 1.14.5: the controller of an ability carries out its effects, unless
 *   a player is specified. CR 1.14.5a: a condition about a player carrying
 *   out an effect is met only when that player carries it out.
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active." Read for a trashed facedown
 *   card as well (NISEI Uprising Release Notes, Simulchip).
 * - CR 10.3.1d: a checkpoint trashes the older of two active unique cards
 *   with the same name; no player carries out that trash (CR 10.3.1).
 * - CR 9.9.5: prevent and avoid are synonyms; "cannot be avoided" wins over
 *   an ability that would avoid (CR 1.2.2).
 * - Shattered Remains: "If you pay 1[credit] when the Runner accesses
 *   Shattered Remains, trash 1 piece of hardware for each advancement token
 *   on Shattered Remains." (the Corp trashes hardware, one at a time)
 * - Reaver: "The first time you trash an installed card each turn, draw 1
 *   card."
 * - Rachel Beckman: "If you are tagged, trash this resource."
 * - Decoy: "[interrupt] -> [trash]: Prevent 1 tag."
 * - Harbinger: "When this program would be trashed, turn it facedown
 *   instead of adding it to your heap. (It is still considered trashed.)"
 * - District 99: "The first time each turn a program or a piece of hardware
 *   is trashed (from any location), you may place 1 power counter on
 *   District 99."
 * - Skorpios Defense Systems: Persuasive Power: "Whenever 1 or more Runner
 *   cards would be trashed (from any location), set those cards aside ...
 *   You may remove 1 of them from the game. Then, add all of those cards
 *   that are still set aside to the heap."
 * - Q-Coherence Chip: "When an installed program is trashed, trash this
 *   hardware." Kati Jones is a unique resource.
 * - Hunting Grounds (the legal route to a facedown card): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities unless a test names one. An instruction under test is
 * resolved with `evalEffect` from the card or identity whose ability it is.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  evalEffect,
  fx,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
} from "../../helpers/game.js";
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import { putCard, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SKORPIOS = "skorpios-defense-systems-persuasive-power";
const HG = "hunting-grounds-x";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * The Runner's first turn with `grip` installed faceup, in that order.
 * Credits set directly: how the Runner came by them is not what this file
 * is about.
 */
function rigged(
  grip: readonly string[],
  opts: { corpIdentity?: string } = {},
): GameState {
  let s = newGame({ grip: [...grip], ...opts });
  s = endTurn(s);
  s.runner.credits = 30;
  const seen = new Map<string, number>();
  for (const defId of grip) {
    const n = (seen.get(defId) ?? 0) + 1;
    seen.set(defId, n);
    s = runnerInstall(s, `${defId}-${n}`);
  }
  return s;
}

/** The open choice as the chooser sees it: who chooses, and each option's id and label. */
function offer(s: GameState) {
  const choice = s.pendingChoice;
  return {
    chooser: choice?.chooser,
    options: (choice?.options ?? []).map((o) => ({ id: o.id, label: o.label })),
  };
}

/** The Corp's "trash N programs (or pieces of hardware)" instruction, from its identity. */
function corpTrashesN(
  s: GameState,
  remaining: number,
  cardType?: "hardware",
): void {
  const result = evalEffect(
    { state: s, sourceId: s.corp.identityId },
    fx.do({
      kind: "trash_n_programs_remaining",
      remaining,
      ...(cardType ? { cardType } : {}),
    }),
  );
  expect(result.ok).toBe(true);
}

/** `cardId` is installed, faceup or facedown. */
const installed = (s: GameState, cardId: string) =>
  s.runner.installed.includes(cardId);

describe("The Corp trashes N pieces of hardware or programs: the Corp chooses among the valid targets, one at a time (CR 1.15.2, 1.15.2b, 1.14.5)", () => {
  it("hardware (Shattered Remains): the Corp is offered each installed piece of hardware by name, and not the program", () => {
    const s = rigged(["akamatsu-mem-chip", "akamatsu-mem-chip", "corroder"]);
    corpTrashesN(s, 1, "hardware");
    expect(offer(s)).toEqual({
      chooser: "corp",
      options: [
        {
          id: "trash-hw:akamatsu-mem-chip-1",
          label: "Trash Akamatsu Mem Chip",
        },
        {
          id: "trash-hw:akamatsu-mem-chip-2",
          label: "Trash Akamatsu Mem Chip",
        },
      ],
    });
    const after = step(s, {
      type: "choose_option",
      optionId: "trash-hw:akamatsu-mem-chip-2",
    });
    expect(after.runner.discardPile).toEqual(["akamatsu-mem-chip-2"]);
    expect(installed(after, "akamatsu-mem-chip-1")).toBe(true);
    expect(installed(after, "corroder-1")).toBe(true);
  });

  it("programs: the Corp is offered each installed program by name, and not the hardware; the second of 2 is trashed without a choice once only 1 is left", () => {
    const s = rigged(["corroder", "gordian-blade", "akamatsu-mem-chip"]);
    corpTrashesN(s, 2);
    expect(offer(s)).toEqual({
      chooser: "corp",
      options: [
        { id: "trash-prog:corroder-1", label: "Trash Corroder" },
        { id: "trash-prog:gordian-blade-1", label: "Trash Gordian Blade" },
      ],
    });
    const after = step(s, {
      type: "choose_option",
      optionId: "trash-prog:corroder-1",
    });
    expect(after.pendingChoice ?? null).toBeNull();
    expect([...after.runner.discardPile].sort()).toEqual([
      "corroder-1",
      "gordian-blade-1",
    ]);
    expect(installed(after, "akamatsu-mem-chip-1")).toBe(true);
  });

  it("no installed program: nothing is trashed and no choice opens", () => {
    const s = rigged(["akamatsu-mem-chip"]);
    corpTrashesN(s, 1);
    expect(s.pendingChoice ?? null).toBeNull();
    expect(installed(s, "akamatsu-mem-chip-1")).toBe(true);
    expect(s.runner.discardPile).toEqual([]);
  });
});

/**
 * A new game with the top 3 cards of the stack `facedown` (padded with Sure
 * Gamble), and the grip holding Hunting Grounds; on the Runner's first turn
 * Hunting Grounds installs those 3 facedown. Then the Runner's next turn,
 * so no trash this turn has happened yet.
 */
function facedownNextTurn(facedown: readonly string[]): GameState {
  let s = newGame({});
  const top = [...facedown];
  while (top.length < 3) top.push("sure-gamble");
  top.forEach((defId, index) =>
    putCard(s, defId, "runner:stack", { id: `down-${index}`, index }),
  );
  putCard(s, "hunting-grounds", "runner:grip", { id: HG });
  setZone(s, "runner:grip", [HG]);
  s = endTurn(s);
  // Set directly: credits for the install (not what this file is about).
  s.runner.credits = 10;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  s = endTurn(endTurn(s));
  for (let i = 0; i < facedown.length; i++) {
    const card = s.cards[`down-${i}`]!;
    if (card.zone !== "runner:installed" || card.faceup) {
      throw new Error(`down-${i} is not installed facedown`);
    }
  }
  expect(s.turn.runnerTrashedInstalledCardThisTurn ?? false).toBe(false);
  return s;
}

/** `sourceId`'s instruction trashes the installed `cardId`. */
function trashFrom(s: GameState, sourceId: string, cardId: string): void {
  const result = evalEffect(
    { state: s, sourceId },
    fx.do({ kind: "trash_runner_rig_card", cardId }),
  );
  expect(result.ok).toBe(true);
}

describe("Reaver: a facedown card the Runner trashes is still an installed card the Runner trashed; one the Corp trashes is not (CR 1.14.5a, 8.1.4a, 8.1.4c)", () => {
  it("the Runner trashes their facedown card: it goes to the heap faceup and the Runner has trashed an installed card this turn", () => {
    const s = facedownNextTurn(["corroder"]);
    trashFrom(s, s.runner.identityId, "down-0");
    expect(s.cards["down-0"]!.zone).toBe("runner:heap");
    expect(s.cards["down-0"]!.faceup).toBe(true);
    expect(s.turn.runnerTrashedInstalledCardThisTurn).toBe(true);
  });

  it("the Corp trashes the Runner's facedown card: the Runner has not trashed an installed card this turn", () => {
    const s = facedownNextTurn(["corroder"]);
    trashFrom(s, s.corp.identityId, "down-0");
    expect(s.cards["down-0"]!.zone).toBe("runner:heap");
    expect(s.turn.runnerTrashedInstalledCardThisTurn ?? false).toBe(false);
  });
});

describe("Rachel Beckman trashes itself when the Runner is tagged: the Runner carries out that trash (CR 1.14.5, 1.14.5a)", () => {
  it("the Corp gives the Runner 1 tag: Rachel Beckman goes to the heap, as an installed card the Runner trashed", () => {
    let s = rigged(["rachel-beckman"]);
    s = toCorpAction(endTurn(s));
    expect(s.turn.runnerTrashedInstalledCardThisTurn ?? false).toBe(false);
    const result = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({ kind: "give_tags", amount: 1 }),
    );
    expect(result.ok).toBe(true);
    expect(s.runner.tags).toBe(1);
    // Her ability meets its condition at the checkpoint after the instruction
    // (CR 10.3.1a, 10.3.5), which an effect resolved by itself does not run.
    checkpointAfterInstruction(s, "test");
    expect(s.cards["rachel-beckman-1"]!.zone).toBe("runner:heap");
    expect(s.turn.runnerTrashedInstalledCardThisTurn).toBe(true);
  });
});

describe("Tags equal to a trace's excess can be avoided: Decoy may still prevent them (CR 9.9.5, 1.2.2)", () => {
  it("2 tags from the last trace's excess with Decoy installed: the Runner may answer with Decoy before any tag lands", () => {
    let s = rigged(["decoy"]);
    s = toCorpAction(endTurn(s));
    // Set directly: the trace that set this excess is not what this test is about.
    s.turn.lastTraceExcess = 2;
    const result = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.do({ kind: "give_tags_equal_to_last_trace_excess" }),
    );
    expect(result.ok).toBe(true);
    expect(s.runner.tags).toBe(0);
    expect(s.pendingTags).toBeTruthy();
    expect(installed(s, "decoy-1")).toBe(true);
  });
});

/** District 99's condition is met this turn: a program or hardware was trashed. */
const district99Met = (s: GameState) =>
  Boolean(
    s.turn.firstProgramOrHardwareTrashMetPending ||
    s.turn.firstProgramOrHardwareTrashUsedThisTurn,
  );

describe("District 99: Harbinger turned facedown instead of going to the heap was still a program trashed (Harbinger's printed text; CR 1.2.1, 8.1.4a)", () => {
  it("the Corp trashes Harbinger and the Runner turns it facedown: District 99's condition is met", () => {
    let s = rigged(["harbinger", "district-99"]);
    s = toCorpAction(endTurn(s));
    corpTrashesN(s, 1);
    expect(installed(s, "harbinger-1")).toBe(true);
    expect(district99Met(s)).toBe(false);
    const trigger = legalActions(s).find(
      (a) => a.type === "trigger_pending_trash_interrupt",
    );
    expect(trigger, "Harbinger's interrupt is offered").toBeTruthy();
    s = step(s, trigger!);
    expect(installed(s, "harbinger-1")).toBe(true);
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    expect(district99Met(s)).toBe(true);
  });
});

describe("Skorpios Defense Systems: a program set aside and then added to the heap is still a program trashed (its printed text; CR 4.8.6, 1.2.1)", () => {
  it("the Corp trashes Corroder and removes none: Corroder reaches the heap and District 99's condition is met", () => {
    let s = rigged(["corroder", "district-99"], { corpIdentity: SKORPIOS });
    s = toCorpAction(endTurn(s));
    trashFrom(s, s.corp.identityId, "corroder-1");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:set-aside");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const none = s.pendingChoice!.options.find(
      (o) => !o.id.startsWith("skorpios-rfg:"),
    );
    expect(none, "the option to remove none").toBeTruthy();
    expect(district99Met(s)).toBe(false);
    s = step(s, { type: "choose_option", optionId: none!.id });
    expect(s.cards["corroder-1"]!.zone).toBe("runner:heap");
    expect(district99Met(s)).toBe(true);
  });
});

describe("Skorpios Defense Systems: a facedown card set aside and then added to the heap is still a card trashed with no characteristics (CR 4.8.3, 8.1.4a, 8.1.4c; NISEI Uprising Release Notes, Simulchip)", () => {
  /**
   * The Corp's turn under Skorpios, with District 99 installed faceup and
   * Corroder installed facedown by Hunting Grounds.
   */
  function facedownCorroderUnderSkorpios(): GameState {
    let s = newGame({ corpIdentity: SKORPIOS });
    ["corroder", "sure-gamble", "sure-gamble"].forEach((defId, index) =>
      putCard(s, defId, "runner:stack", { id: `down-${index}`, index }),
    );
    putCard(s, "hunting-grounds", "runner:grip", { id: HG });
    putCard(s, "district-99", "runner:grip", { id: "d99" });
    setZone(s, "runner:grip", [HG, "d99"]);
    s = endTurn(s);
    // Set directly: credits for the installs (not what this file is about).
    s.runner.credits = 10;
    s = runnerInstall(s, "d99");
    s = runnerInstall(s, HG);
    s = act(s, {
      type: "use_paid_ability",
      cardId: HG,
      abilityId: "hunting-grounds-install",
    });
    // Skorpios sets the trashed Hunting Grounds aside: the Corp removes none.
    const keep = s.pendingChoice?.options.find(
      (o) => !o.id.startsWith("skorpios-rfg:"),
    );
    if (keep) s = step(s, { type: "choose_option", optionId: keep.id });
    const corroder = s.cards["down-0"]!;
    if (corroder.zone !== "runner:installed" || corroder.faceup) {
      throw new Error("Corroder is not installed facedown");
    }
    return toCorpAction(endTurn(s));
  }

  it("the Corp trashes the facedown Corroder and removes none: it reaches the heap faceup and District 99's condition is not met", () => {
    let s = facedownCorroderUnderSkorpios();
    expect(district99Met(s)).toBe(false);
    trashFrom(s, s.corp.identityId, "down-0");
    expect(s.cards["down-0"]!.zone).toBe("runner:set-aside");
    const none = s.pendingChoice!.options.find(
      (o) => !o.id.startsWith("skorpios-rfg:"),
    );
    expect(none, "the option to remove none").toBeTruthy();
    s = step(s, { type: "choose_option", optionId: none!.id });
    expect(s.cards["down-0"]!.zone).toBe("runner:heap");
    expect(s.cards["down-0"]!.faceup).toBe(true);
    expect(district99Met(s)).toBe(false);
  });
});

describe("Q-Coherence Chip: a checkpoint trashing a unique resource did not trash an installed program (CR 10.3.1d, 8.1.4a)", () => {
  it("a second Kati Jones becomes active: the older one is trashed for uniqueness and Q-Coherence Chip stays installed", () => {
    const s = rigged(["q-coherence-chip", "kati-jones", "kati-jones"]);
    expect(s.cards["kati-jones-1"]!.zone).toBe("runner:heap");
    expect(installed(s, "kati-jones-2")).toBe(true);
    expect(installed(s, "q-coherence-chip-1")).toBe(true);
  });

  it("control: the Runner trashes their installed Corroder: Q-Coherence Chip is trashed too", () => {
    let s = rigged(["q-coherence-chip", "corroder"]);
    trashFrom(s, s.runner.identityId, "corroder-1");
    s = act(s, { type: "basic_gain_credit" });
    expect(s.cards["q-coherence-chip-1"]!.zone).toBe("runner:heap");
  });
});
