/**
 * A breach outside a run with a forced encounter (CR 7.3.1, 3.4.4a,
 * 9.6.13d, 6.1.4b).
 *
 * - CR 7.3.1: "card abilities can also directly instruct the Runner to
 *   breach a server." Gang Sign: "Whenever the Corp scores an agenda,
 *   breach HQ. You cannot access cards in the root of HQ during this
 *   breach." That breach happens on the Corp's turn with no run.
 * - CR 3.4.4a's example: "The Runner accesses and encounters an Archangel
 *   in HQ with Gang Sign. ... since no run is in progress, [the strength
 *   reduction] instead lasts for the remainder of the encounter." CR
 *   9.6.13d's example: "The Runner encounters a piece of ice outside of a
 *   run". So an encounter outside a run is a real encounter that ends, after
 *   which the game carries on.
 * - CR 6.1.4b: a breach in progress when the encounter began is not ended
 *   by it.
 * - Archangel: "When the Runner accesses this ice anywhere except in
 *   Archives, you may pay 3[credit]. If you do, they encounter it.
 *   [subroutine] Trace[6]. If successful, add 1 installed Runner card to
 *   the grip."
 * - Docklands Pass: "The first time each turn you breach HQ, access 1
 *   additional card." It makes the breach's random access limit 2
 *   (CR 7.3.5b), so the breach has a card left to access after Archangel.
 *
 * The Runner installs Gang Sign and Docklands Pass; the Corp scores Hostile
 * Takeover with clicks to spare, and the Gang Sign breach accesses
 * Archangel first (`accessFromHq`). Every game is set up by legal actions
 * (tests/helpers/game.ts).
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
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  toCorpAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ARCHANGEL = "archangel-1";
const GANG_SIGN = "gang-sign-1";

function take(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Test-local: pass priority windows until a choice is open or the legal
 * actions hold something other than a pass. Fails the test when a step
 * leaves no legal action for either seat.
 */
function toDecision(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    if (s.pendingChoice) return s;
    const legal = legalActions(s);
    expect(legal.length, `no legal action at ${s.timingKey}`).toBeGreaterThan(
      0,
    );
    if (legal.some((a) => a.type !== "pass_window")) return s;
    s = take(s, legal[0]!);
  }
  throw new Error("toDecision: no decision reached");
}

/**
 * Turn 1: the Corp installs Hostile Takeover and advances it once; the
 * Runner installs Gang Sign and Docklands Pass. Turn 2: the Corp advances
 * with its first click and scores it (not an action), declines its identity's offer,
 * and the Gang Sign breach's first access is Archangel. Returns the state
 * at the Corp's choice to pay 3.
 */
function gangSignAccessesArchangel(): GameState {
  let s = newGame({
    hq: ["hostile-takeover", "archangel", "hostile-takeover"],
    grip: ["gang-sign", "docklands-pass"],
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = advance(s, "hostile-takeover-1");
  s = endTurn(s);
  s = runnerInstall(s, GANG_SIGN);
  s = runnerInstall(s, "docklands-pass-1");
  s = toCorpAction(endTurn(s));
  s = advance(s, "hostile-takeover-1");
  s = score(s, "hostile-takeover-1");
  // The default Corp identity offers to add a card from Archives to HQ
  // when an agenda is scored; the Corp declines.
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = act(s, { type: "choose_option", optionId: "decline" });
  }
  s = toDecision(s);
  s = accessFromHq(s, ARCHANGEL);
  s = toDecision(s);
  expect(s.pendingChoice?.sourceId).toBe(ARCHANGEL);
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s;
}

/** After the encounter: steal the breach's second card, hostile-takeover-2, and play on to the Corp's next action. */
function finishBreach(s: GameState): GameState {
  // The Runner ends their access of Archangel (CR 7.1.4: nothing to use).
  if (legalActions(s).some((a) => a.type === "finish_access")) {
    s = toDecision(take(s, { type: "finish_access" }));
  }
  expect(
    legalActions(s).some(
      (a) => a.type === "access_card" && a.cardId === "hq:random-card",
    ),
  ).toBe(true);
  s = accessFromHq(s, "hostile-takeover-2");
  s = toDecision(s);
  s = take(s, { type: "steal_agenda", cardId: "hostile-takeover-2" });
  return toDecision(s);
}

describe("Gang Sign's breach outside a run, with an encounter forced by Archangel, carries on (CR 7.3.1, 3.4.4a, 6.1.4b)", () => {
  it("the Runner encounters Archangel, its trace returns Gang Sign to the grip, then the breach goes on to its second access and the Corp's turn goes on (CR 3.4.4a, 6.1.4b)", () => {
    let s = gangSignAccessesArchangel();
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "accept" });
    s = toDecision(s);
    // A trace step the Runner may answer: they spend nothing.
    if (!s.pendingChoice) {
      const resolve = legalActions(s).find(
        (a) => a.type === "resolve_trace" || a.type === "spend_link",
      );
      if (resolve) s = toDecision(take(s, resolve));
    }
    // Trace[6] against no link succeeds: the Corp picks Gang Sign.
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = take(s, { type: "choose_option", optionId: `grip:${GANG_SIGN}` });
    s = toDecision(s);
    expectStateDelta(before, s, {
      "corp.credits": -3,
      [`cards.${GANG_SIGN}.zone`]: { to: "runner:grip" },
    });
    s = finishBreach(s);
    expect(s.runner.scoreArea).toContain("hostile-takeover-2");
    // Back at the Corp's action with 2 clicks: advancing took 1, scoring
    // took none (it is done in a paid ability window, CR 1.17.3).
    expect(getPublicView(s, "corp").run).toBeNull();
    expect(s.activeSide).toBe("corp");
    expect(s.corp.clicks).toBe(2);
    expect(legalActions(s).some((a) => a.type === "basic_gain_credit")).toBe(
      true,
    );
    // And the game goes on to the Runner's turn.
    s = endTurn(s);
    expect(legalActions(s).some((a) => a.type === "basic_run")).toBe(true);
  });

  it("control: the Corp does not pay 3, so the Runner does not encounter Archangel; Gang Sign stays installed and the breach goes on (Archangel's printed text)", () => {
    let s = gangSignAccessesArchangel();
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = toDecision(s);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.cards[GANG_SIGN]!.zone).toBe("runner:installed");
    s = finishBreach(s);
    expect(s.runner.scoreArea).toContain("hostile-takeover-2");
    expect(s.activeSide).toBe("corp");
    expect(legalActions(s).some((a) => a.type === "basic_gain_credit")).toBe(
      true,
    );
  });
});
