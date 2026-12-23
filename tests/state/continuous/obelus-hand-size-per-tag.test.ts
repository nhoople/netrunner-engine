/**
 * Obelus gives +1 maximum hand size for each tag the Runner has
 * (CR 5.5.3a, 9.12.1a).
 *
 * - Obelus: "+1[mu] You get +1 maximum hand size for each tag you have."
 * - Account Siphon: "Run HQ. If successful, instead of breaching HQ, you
 *   may force the Corp to lose up to 5[credit], then you gain 2[credit] for
 *   each credit lost and take 2 tags."
 * - Public Sympathy: "Your maximum hand size is increased by 2."
 * - CR 9.12.1a: each effect that increases the value is applied.
 *
 * Set up by legal actions only: on the Runner's first turn the Runner
 * installs Obelus, plays Account Siphon (the Corp has 8 credits after
 * taking a credit with each click of its turn), takes the replacement for
 * all 5 credits, and installs Public Sympathy, whose hand size makes the
 * game work the hand size out again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

describe("Obelus counts the Runner's tags (CR 9.12.1a)", () => {
  it("Obelus, then Account Siphon for 5 credits and 2 tags, then Public Sympathy: maximum hand size 9 (5 + 2 + 2 x 1) (CR 5.5.3a, 9.12.1a)", () => {
    let s = newGame({ grip: ["obelus", "account-siphon", "public-sympathy"] });
    s = endTurn(s);
    expect(s.runner.credits).toBe(5);
    expect(s.corp.credits).toBe(8);

    s = runnerInstall(s, "obelus-1");
    expect(s.runner.credits).toBe(1);
    s = act(s, {
      type: "play_event",
      cardId: "account-siphon-1",
      serverId: "hq",
    });
    s = passRun(s);
    expect(s.pendingChoice?.sourceId).toBe("account-siphon-1");
    s = act(s, { type: "choose_option", optionId: "siphon:5" });
    expect(s.run).toBeNull();
    expect(s.corp.credits).toBe(3);
    expect(s.runner.credits).toBe(11);
    expect(s.runner.tags).toBe(2);

    s = runnerInstall(s, "public-sympathy-1");
    expect(s.runner.credits).toBe(9);
    const runnerSeat = getPublicView(s, "runner").self;
    expect(runnerSeat.tags).toBe(2);
    expect(runnerSeat.maxHandSize).toBe(9);
    expect(getPublicView(s, "corp").opponent.maxHandSize).toBe(9);
  });
});
