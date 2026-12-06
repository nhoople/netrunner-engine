/**
 * Area 7, slice 7c: an installed Runner card that is facedown has no
 * characteristics: no card type and no subtypes (CR 8.1.4a). The strength
 * readers that count installed programs, icebreakers or fracters skip it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  breakerStrength,
  iceStrength,
} from "../../../src/effects/continuous/iceStrength.js";
import { putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** The default board with its Runner cards unrezzed, Corroder installed. */
function withCorroder(faceup: boolean): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  const corroder = putCard(s, "corroder", "runner:installed", { id: "co-1" });
  corroder.faceup = faceup;
  return s;
}

describe("A facedown Runner card has no subtypes (CR 8.1.4a)", () => {
  it("Wraparound: a facedown Corroder is no fracter, so Wraparound has +7", () => {
    const up = withCorroder(true);
    const down = withCorroder(false);
    for (const s of [up, down]) {
      const w = putCard(s, "wraparound", "server:hq:ice", { id: "wr-1" });
      w.rezzed = true;
      w.faceup = true;
    }
    expect(iceStrength(up, "wr-1")).toBe(0);
    expect(iceStrength(down, "wr-1")).toBe(7);
  });

  it("Echelon: a facedown Corroder is no icebreaker, so it adds no strength", () => {
    const up = withCorroder(true);
    const down = withCorroder(false);
    for (const s of [up, down]) {
      putCard(s, "echelon", "runner:installed", { id: "ech-1" });
    }
    // +1 for each installed icebreaker, Echelon included.
    expect(breakerStrength(up, "ech-1")).toBe(2);
    expect(breakerStrength(down, "ech-1")).toBe(1);
  });
});
