/**
 * Snoop: the grip is revealed on encounter; a successful trace places a
 * power counter, and the Corp spends it to reveal the grip again and trash
 * 1 of those cards (written from the rules and the printed text alone).
 *
 * Snoop (rez cost 6): "When the Runner encounters Snoop, reveal all cards
 * in the Runner's grip. Hosted power counter: Reveal all cards in the
 * Runner's grip. Trash 1 of those cards. [subroutine] Trace[3]. If
 * successful, place 1 power counter on Snoop."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: the grip is hidden
 * information until revealed. CR 1.14.5: the controller of an ability
 * makes its choices, so the Corp picks the card to trash.
 *
 * The grip is exactly Sure Gamble and Corroder. The Runner has 0 link and
 * does not boost, so the trace succeeds.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, startRun } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

const GRIP = ["sure-gamble-1", "corroder-1"];

function snoopReveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat)
    .reveals.filter((r) => r.sourceTitle === "Snoop")
    .map((r) => anyOrder(r.cards.map((c) => c.title)));
}

describe("Snoop reveals the grip on encounter and its power counter lets the Corp trash 1 revealed card (Snoop, CR 1.21.3, 10.2.2a)", () => {
  it("the grip is shown to both seats on encounter; the trace places 1 power counter; spending it, the Corp is asked to trash Sure Gamble or Corroder, and Corroder goes to the heap", () => {
    let s = newGame({ hq: ["snoop"], grip: ["sure-gamble", "corroder"] });
    // The grip is exactly the two cards the case needs.
    setZone(s, "runner:grip", GRIP);
    s = corpInstall(s, "snoop-1", { ice: "hq" });
    // Two credits with the Corp's other clicks, for Snoop's rez cost of 6.
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["snoop-1"] });
    expect(s.cards["snoop-1"]?.rezzed).toBe(true);

    const both = anyOrder(["Sure Gamble", "Corroder"]);
    expect(snoopReveals(s, "corp")).toEqual([both]);
    expect(snoopReveals(s, "runner")).toEqual([both]);

    // The subroutine resolves: the trace succeeds against 0 link.
    s = act(s, { type: "pass_window" });
    expect(s.cards["snoop-1"]?.powerCounters).toBe(1);

    // The Runner passes the window after the ice; the Corp, with priority,
    // spends the counter.
    s = act(s, { type: "pass_window" });
    s = act(s, {
      type: "use_paid_ability",
      cardId: "snoop-1",
      abilityId: "snoop-counter-reveal",
    });
    expect(s.cards["snoop-1"]?.powerCounters ?? 0).toBe(0);
    expect(snoopReveals(s, "corp")).toEqual([both, both]);
    expect(snoopReveals(s, "runner")).toEqual([both, both]);

    expect(s.pendingChoice?.chooser).toBe("corp");
    const labels = s.pendingChoice?.options.map((o) => o.label) ?? [];
    expect(anyOrder(labels)).toEqual(
      anyOrder(["Trash Sure Gamble", "Trash Corroder"]),
    );
    const corroder = s.pendingChoice!.options.find(
      (o) => o.label === "Trash Corroder",
    )!;
    s = act(s, { type: "choose_option", optionId: corroder.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
  });
});
