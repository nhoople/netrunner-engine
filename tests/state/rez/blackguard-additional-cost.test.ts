/**
 * Area 7, slice 7c: Blackguard's "the Corp must rez it by paying its rez
 * cost, if able" cannot force an additional cost. A singular "must"
 * ability cannot force a player to pay an additional cost they wish to
 * decline (CR 9.12.3e; Nathaniel, 2026-12-06), so the Corp may decline
 * Archer's forfeit and Archer stays unrezzed.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  getPublicView,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { declineExposeRezOffer, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${state.timingKey}: ${r.error}`);
  return r.state;
}

/**
 * The Runner, with Blackguard, exposes a facedown Archer protecting HQ
 * with Satellite Uplink. The Corp has an agenda to forfeit and the credits
 * for Archer's rez cost.
 */
function exposeArcher(): GameState {
  let s = createInitialState();
  putCard(s, "blackguard", "runner:installed", { id: "bg-1" });
  putCard(s, "satellite-uplink", "runner:grip", { id: "su-1" });
  putCard(s, "archer", "server:hq:ice", { id: "archer-1" });
  putCard(s, "hostile-takeover", "corp:score", { id: "ht-1" }).faceup = true;
  s.runner.credits = 5;
  s.runner.clicks = 1;
  s.corp.credits = 10;
  s.activeSide = "runner";
  s.timingKey = "runner.takeAction";
  s = must(s, { type: "play_event", cardId: "su-1" });
  s = declineExposeRezOffer(
    must(s, { type: "choose_option", optionId: "expose-up:archer-1" }),
  );
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = declineExposeRezOffer(
      must(s, { type: "choose_option", optionId: "decline" }),
    );
  }
  return s;
}

describe("Blackguard cannot force an additional cost (CR 9.12.3e)", () => {
  it("the Corp is asked whether to pay Archer's forfeit, and may decline", () => {
    const s = exposeArcher();
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(ids).toContain("rez-decline");
    expect(ids.some((id) => id.startsWith("rez-additional:"))).toBe(true);
    expect(
      s.pendingChoice!.options.find((o) => o.id === "rez-decline")!.label,
    ).toBe("Do not pay the additional cost; the card is not rezzed");
    const t = must(s, { type: "choose_option", optionId: "rez-decline" });
    expect(t.cards["archer-1"]!.rezzed).toBe(false);
    expect(t.corp.scoreArea).toContain("ht-1");
    expect(t.corp.credits).toBe(10);
  });

  it("the Runner and a spectator see the same open choice: Archer is being revealed and the agenda is in the score area", () => {
    const s = exposeArcher();
    // Exposing reveals Archer (CR 1.21.4) and a score area is open
    // (CR 1.21.1), so the options hide nothing from either seat.
    expect(s.cards["archer-1"]!.revealing).toBe(true);
    const labels = (viewer: "runner" | "spectator") =>
      (getPublicView(s, viewer).pendingChoice?.options ?? []).map(
        (o) => o.label,
      );
    expect(labels("runner")).toEqual(
      s.pendingChoice!.options.map((o) => o.label),
    );
    expect(labels("spectator")).toEqual(labels("runner"));
    expect(labels("runner").join(" ")).toContain("forfeit Hostile Takeover");
  });

  it("if the Corp pays the forfeit, Archer is rezzed for its rez cost", () => {
    const s = exposeArcher();
    const pay = s.pendingChoice!.options.find((o) =>
      o.id.startsWith("rez-additional:"),
    )!;
    const t = must(s, { type: "choose_option", optionId: pay.id });
    expect(t.cards["archer-1"]!.rezzed).toBe(true);
    expect(t.corp.scoreArea).not.toContain("ht-1");
    expect(t.corp.credits).toBe(10 - (t.cards["archer-1"]!.rezCost ?? 0));
  });
});
