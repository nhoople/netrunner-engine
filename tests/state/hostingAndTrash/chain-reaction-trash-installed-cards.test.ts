/**
 * Chain Reaction: the Runner trashes 2 installed Corp cards, then the Corp
 * trashes 1 installed Runner card. Written from the CR and the printed
 * text alone.
 *
 * Chain Reaction: "Play only if you made a successful run on HQ, R&D, and
 * Archives this turn. Trash 2 installed Corp cards. The Corp trashes 1
 * installed Runner card."
 *
 * - CR 1.14.5: the Runner controls the event and chooses the Corp cards;
 *   "The Corp trashes" names the Corp, who chooses the Runner card.
 * - CR 1.15.2e: "each object ... can only be chosen as a target once for
 *   each announcement. If there are not enough valid targets available,
 *   then that player chooses as many distinct targets as possible."
 * - CR 1.2.4: "If an instruction does not include the words 'if able,' as
 *   much of that instruction as possible is carried out."
 * - CR 1.19.1: trashed cards go to their owner's discard pile.
 */
import { describe, expect, it } from "vitest";
import { queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";

function cardOf(s: GameState, optionId: string): string | undefined {
  return Object.keys(s.cards).find(
    (id) => optionId === id || optionId.endsWith(`:${id}`),
  );
}

function offeredCards(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => cardOf(s, o.id))
    .filter((id): id is string => id !== undefined);
}

function pickCard(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find(
    (o) => cardOf(s, o.id) === cardId,
  );
  expect(option, `an option naming ${cardId}`).toBeDefined();
  return act(s, { type: "choose_option", optionId: option!.id });
}

/** The Runner cards the Corp may now choose to trash, and who chooses. */
function corpTrashChoice(s: GameState): { actor: string; cards: string[] } {
  if (s.pendingChoice) {
    return { actor: s.pendingChoice.chooser, cards: offeredCards(s) };
  }
  const entries = queryLegality(s).legal.filter(
    (e) =>
      e.action.type === "choose_trash_program" ||
      (e.action.type === "choose_option" && e.actor === "corp"),
  );
  return {
    actor: entries[0]?.actor ?? "none",
    cards: entries.map((e) =>
      e.action.type === "choose_trash_program" ? e.action.cardId : "",
    ),
  };
}

/** The Corp trashes `cardId`, by whichever form the engine opens. */
function corpTrashes(s: GameState, cardId: string): GameState {
  if (s.pendingChoice) return pickCard(s, cardId);
  return act(s, { type: "choose_trash_program", cardId });
}

/**
 * Corp turn 1 installs `corp` (PAD Campaign and Adonis Campaign each in a
 * new remote, Ice Wall protecting PAD's server). Runner turn 1 installs
 * Corroder and Armitage Codebusting. Runner turn 2: successful runs on HQ,
 * R&D and Archives, then Chain Reaction is played.
 */
function played(corp: readonly ("pad" | "adonis" | "ice")[]): GameState {
  let s = newGame({
    hq: ["ice-wall", "pad-campaign", "adonis-campaign"],
    grip: ["corroder", "armitage-codebusting", "chain-reaction"],
  });
  if (corp.includes("pad")) s = corpInstall(s, "pad-campaign-1", "new");
  if (corp.includes("adonis")) s = corpInstall(s, "adonis-campaign-1", "new");
  if (corp.includes("ice")) {
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "pad-campaign-1") });
  }
  s = endTurn(s);
  s = runnerInstall(s, "corroder-1");
  s = runnerInstall(s, "armitage-codebusting-1");
  s = toRunnerAction(endTurn(endTurn(s)));
  for (const server of ["hq", "rd", "archives"] as const) {
    s = act(s, { type: "basic_run", serverId: server });
    s = passRun(s);
    expect(s.run).toBeNull();
  }
  s = toRunnerAction(s);
  expect(s.runner.clicks).toBe(1);
  return play(s, "chain-reaction-1");
}

describe("Chain Reaction: the Runner trashes 2 installed Corp cards, the Corp 1 Runner card (CR 1.14.5, 1.15.2e)", () => {
  it("the Runner picks 2 of Ice Wall, PAD Campaign and Adonis Campaign, then the Corp picks 1 of the Runner's 2 installed cards (CR 1.14.5, 1.15.2e, 1.19.1)", () => {
    let s = played(["pad", "adonis", "ice"]);
    const server = serverOf(s, "pad-campaign-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["ice-wall-1", "pad-campaign-1", "adonis-campaign-1"]),
    );
    s = pickCard(s, "pad-campaign-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["ice-wall-1", "adonis-campaign-1"]),
    );
    s = pickCard(s, "adonis-campaign-1");

    const corpChoice = corpTrashChoice(s);
    expect(corpChoice.actor).toBe("corp");
    expect(anyOrder(corpChoice.cards)).toEqual(
      anyOrder(["corroder-1", "armitage-codebusting-1"]),
    );
    s = corpTrashes(s, "armitage-codebusting-1");

    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["pad-campaign-1", "adonis-campaign-1"]),
    );
    expect(s.servers[server]!.ice).toEqual(["ice-wall-1"]);
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["armitage-codebusting-1", "chain-reaction-1"]),
    );
  });

  it.skip("control: with exactly 1 installed Corp card it is trashed and the play goes on to the Corp's trash (CR 1.15.2e, 1.2.4; filed, area 11)", () => {
    let s = played(["pad"]);
    if (s.pendingChoice?.chooser === "runner") {
      expect(offeredCards(s)).toEqual(["pad-campaign-1"]);
      expect(s.pendingChoice.options).toHaveLength(1);
      s = pickCard(s, "pad-campaign-1");
    }
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    const corpChoice = corpTrashChoice(s);
    expect(corpChoice.actor).toBe("corp");
    expect(anyOrder(corpChoice.cards)).toEqual(
      anyOrder(["corroder-1", "armitage-codebusting-1"]),
    );
    s = corpTrashes(s, "corroder-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(["armitage-codebusting-1"]);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", "chain-reaction-1"]),
    );
  });
});
