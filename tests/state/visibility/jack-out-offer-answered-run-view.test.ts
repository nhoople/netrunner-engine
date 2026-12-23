/**
 * Karunā's jack-out offer in the run every seat sees (CR 6.1.5, 10.2.3a).
 *
 * Karunā prints "[subroutine] Do 2 net damage. The Runner may jack out.
 * [subroutine] Do 2 net damage." Its first subroutine leaves the Runner a
 * choice: jack out, which ends the run (CR 6.1.5, 6.1.4a), or go on with
 * it. The run is open information (CR 10.2.3a), and its
 * `pendingJackOutOffer` field is sent to every seat: it marks the offer
 * while it waits for the Runner's answer. Once the Runner answers that the
 * run goes on, nothing is waiting, so neither the run nor any seat's view
 * of it may still mark the offer.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { getPublicView } from "../../../src/api/library.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SEATS = ["corp", "runner", "spectator"] as const;

/** The offer as the run and each seat's view of the run carry it. */
function offerSeen(s: GameState): Record<string, unknown> {
  const seen: Record<string, unknown> = {
    state: s.run?.pendingJackOutOffer,
  };
  for (const seat of SEATS) {
    seen[seat] = getPublicView(s, seat).run?.pendingJackOutOffer;
  }
  return seen;
}

/**
 * Karunā protects HQ, the Runner runs HQ, the Corp rezzes Karunā on
 * approach, and the Runner, with no icebreaker, lets its subroutines
 * resolve, up to the jack-out offer of the first one. The Runner holds
 * five Sure Gambles besides the default card, so 4 net damage does not
 * flatline them (CR 10.4.3c).
 */
function atKarunaOffer(): { before: GameState; s: GameState } {
  let s = newGame({
    hq: ["karuna"],
    grip: [
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  s = corpInstall(s, "karuna-1", { ice: "hq" });
  s = endTurn(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["karuna-1"] });
  const before = snapshot(s);
  s = passRun(s);
  return { before, s };
}

describe("Karunā's jack-out offer is no longer pending once the Runner answers it (CR 6.1.5, 6.1.4a, 10.2.3a)", () => {
  it("control: when Karunā's first subroutine offers the jack-out, the run and every seat's view of it mark the offer as pending", () => {
    const { before, s } = atKarunaOffer();
    // The first subroutine did its 2 net damage, and the run waits.
    expectStateDelta(before, s, { "runner.hand.length": -2 });
    expect(s.run).not.toBeNull();
    expect(
      s.pendingChoice?.options.some((o) => o.id === "jack_out"),
      "the Runner is offered the jack out",
    ).toBe(true);
    expect(offerSeen(s)).toEqual({
      state: true,
      corp: true,
      runner: true,
      spectator: true,
    });
  });

  it("after the Runner answers that the run goes on, the run continues and neither the run nor any seat's view (corp, runner, spectator) marks the offer as pending", () => {
    const { s: offered } = atKarunaOffer();
    expect(offerSeen(offered).state, "pending just before the answer").toBe(
      true,
    );
    const continueId = offered.pendingChoice?.options.find(
      (o) => o.id !== "jack_out",
    )?.id;
    expect(continueId, "the Runner may go on with the run").toBeDefined();
    const before = snapshot(offered);
    const s = act(offered, { type: "choose_option", optionId: continueId! });
    // Not jacking out: the run is still in progress (CR 6.1.5).
    expect(s.run).not.toBeNull();
    const seen = offerSeen(s);
    for (const [who, value] of Object.entries(seen)) {
      expect(value, `${who} still marks the jack-out offer`).toBeFalsy();
    }
    // The answer is all that changed the field: it was set before.
    expect(before.run?.pendingJackOutOffer).toBe(true);
  });

  it("after Karunā's second subroutine resolves, the run goes on through the movement phase with no pending jack-out offer in the run or any seat's view", () => {
    const { before, s: offered } = atKarunaOffer();
    const continueId = offered.pendingChoice?.options.find(
      (o) => o.id !== "jack_out",
    )?.id;
    let s = act(offered, { type: "choose_option", optionId: continueId! });
    // Both subroutines resolved: 4 net damage in all.
    expectStateDelta(before, s, { "runner.hand.length": -4 });
    // Each stop of the run past Karunā, until it reaches the server
    // (CR 6.9.4, 6.9.5): the run is in progress and nothing is offered.
    let stops = 0;
    while (s.run && s.run.phase === "movement" && !s.pendingChoice) {
      stops++;
      for (const [who, value] of Object.entries(offerSeen(s))) {
        expect(
          value,
          `${who} marks the jack-out offer at ${s.timingKey}`,
        ).toBeFalsy();
      }
      s = act(s, { type: "pass_window" });
    }
    expect(stops, "the run reached the movement phase").toBeGreaterThan(0);
  });
});
