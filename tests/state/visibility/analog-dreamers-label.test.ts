/**
 * Analog Dreamers lets the Runner shuffle 1 unrezzed non-ice card into R&D
 * instead of breaching R&D. Every candidate is facedown to the Runner, so
 * its option names the card by where it is, not by its title (CR 4.6.3,
 * 10.2.2a). Before slice 8c the option read "Shuffle <title> into R&D".
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { passIdle } from "../../../src/demo/passIdle.js";
import { newRemote, playToRunnerAction, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function must(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return passIdle(r.state);
}

/** The Runner uses Analog Dreamers with PAD Campaign facedown in a remote. */
function analogDreamersChoice(): GameState {
  let s = createInitialState();
  // The default board marks Marjanah in the grip rezzed, which no Runner
  // card can be (CR 8.1.4f; area 16): undone here.
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  newRemote(s, "remote-1");
  putCard(s, "pad-campaign", "server:remote-1:root", { id: "pad-1" });
  putCard(s, "analog-dreamers", "runner:installed", { id: "ad-1" });
  s = playToRunnerAction(s);
  s = must(s, {
    type: "use_paid_ability",
    cardId: "ad-1",
    abilityId: "analog-dreamers-run",
  });
  for (let i = 0; i < 40 && s.pendingChoice?.sourceId !== "ad-1"; i++) {
    const pass = applyAction(s, { type: "pass_window" });
    if (!pass.ok) break;
    s = passIdle(pass.state);
  }
  expect(s.pendingChoice?.sourceId).toBe("ad-1");
  return s;
}

describe("Analog Dreamers' choice names no facedown card (CR 4.6.3, 10.2.2a)", () => {
  it("the Runner's option names PAD Campaign by where it is, and no seat but the Corp sees its title", () => {
    const s = analogDreamersChoice();
    expect(s.cards["pad-1"]?.faceup).toBe(false);
    const labels = (side: "runner" | "spectator") =>
      getPublicView(s, side).pendingChoice?.options.map((o) => o.label) ?? [];
    for (const side of ["runner", "spectator"] as const) {
      expect(labels(side).join(" | ")).not.toContain("PAD Campaign");
    }
    expect(labels("runner")).toContainEqual(
      expect.stringMatching(
        /^Shuffle the facedown card in the root of .+ into R&D$/,
      ),
    );
  });
});
