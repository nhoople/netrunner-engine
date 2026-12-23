/**
 * Marilyn Campaign: "[interrupt] → When this asset would be trashed, you
 * may shuffle it into R&D instead of adding it to Archives. (It is still
 * considered trashed.)"
 * Hostile Infrastructure: "Whenever the Runner trashes a Corp card
 * (including Hostile Infrastructure), do 1 net damage."
 *
 * CR 9.6.9c: the Corp may take or decline an optional part of an ability.
 * CR 9.2.9f: the Corp, with priority in the interrupt window, may trigger
 * the interrupt before the trash happens. CR 1.14.5a: the Runner who
 * trashes an accessed card carries out the trash, so Hostile
 * Infrastructure's condition is met. The card text says Marilyn Campaign
 * is still trashed when it goes to R&D, so it still meets that condition.
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const MARILYN = "marilyn-campaign-1";
const HI = "hostile-infrastructure-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Marilyn Campaign and Hostile Infrastructure installed and rezzed, each in
 * its own remote; the Runner is accessing Marilyn Campaign and trashes it.
 * Returns the state with the Corp's Marilyn Campaign choice open.
 */
function runnerTrashesMarilyn(): { s: GameState; before: GameState } {
  let s = newGame({
    hq: ["marilyn-campaign", "hostile-infrastructure"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  // Enough to rez both (2 + 5); how the Corp got them is not under test.
  s.corp.credits = 10;
  s = corpInstall(s, MARILYN, "new");
  s = rez(s, MARILYN);
  s = corpInstall(s, HI, "new");
  s = rez(s, HI);
  const server = serverOf(s, MARILYN);
  s = endTurn(s);
  s = startRun(s, server, "breach", null);
  s = act(s, { type: "access_card", cardId: MARILYN });
  const before = snapshot(s);
  expect(legalActions(s)).toContainEqual({
    type: "trash_accessed",
    cardId: MARILYN,
  });
  s = step(s, { type: "trash_accessed", cardId: MARILYN });
  return { s, before };
}

/** Pass every window until the run is over and the Runner may act again. */
function settle(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    if (s.pendingChoice) {
      throw new Error(
        `a choice opened: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
      );
    }
    if (!s.run && s.timingKey === "runner.takeAction") return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

describe("Marilyn Campaign trashed by the Runner on access may go to R&D, and is still trashed (CR 9.6.9c, 9.2.9f, 1.14.5a)", () => {
  it("the Corp is asked, and on yes Marilyn Campaign is shuffled into R&D, not Archives, and Hostile Infrastructure still does 1 net damage (CR 9.6.9c, 9.2.9f)", () => {
    const { s: asked, before } = runnerTrashesMarilyn();
    const choice = asked.pendingChoice;
    expect(choice?.chooser).toBe("corp");
    expect(choice?.options).toHaveLength(2);
    const toRd = choice!.options.find((o) => /R&D/.test(o.label));
    expect(toRd, "an option to shuffle Marilyn Campaign into R&D").toBeTruthy();

    let s = step(asked, { type: "choose_option", optionId: toRd!.id });
    s = settle(s);

    expect(s.cards[MARILYN]!.zone).toBe("corp:rd");
    expect(s.corp.deck).toContain(MARILYN);
    expect(s.corp.discardPile).not.toContain(MARILYN);
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
      "corp.deck.length": 1,
    });
  });

  it("on no, Marilyn Campaign goes to Archives and Hostile Infrastructure does 1 net damage (CR 9.6.9c, 1.14.5a)", () => {
    const { s: asked, before } = runnerTrashesMarilyn();
    const toArchives = asked.pendingChoice?.options.find(
      (o) => !/R&D/.test(o.label),
    );
    expect(toArchives, "an option to add it to Archives").toBeTruthy();

    let s = step(asked, { type: "choose_option", optionId: toArchives!.id });
    s = settle(s);

    expect(s.cards[MARILYN]!.zone).toBe("corp:archives");
    expect(s.corp.deck).not.toContain(MARILYN);
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
      "corp.discardPile.length": 1,
    });
  });
});
