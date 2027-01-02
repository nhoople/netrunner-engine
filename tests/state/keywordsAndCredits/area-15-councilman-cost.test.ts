/**
 * Councilman's cost is paid in full and all at once, and only then is the
 * card derezzed.
 *
 * Councilman: "Whenever the Corp rezzes an asset or upgrade, you may pay
 * credits equal to its rez cost and trash Councilman. If you do, derez that
 * asset or upgrade. The Corp cannot rez it for the remainder of this turn."
 *
 * - CR 1.16.11a: a "may [cost] to" or "If you do" cost is a nested cost.
 * - CR 1.16.3: a checkpoint after the cost, before the rest resolves.
 * - CR 1.19.4a: "a [trash] ability" is a paid ability with [trash] in its
 *   trigger cost, which Councilman's conditional ability is not.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";
import { drive, must, optionIds, pick } from "../../rulings/rulings-helpers.js";

const PAD = "pad-campaign-1";
const COUNCILMAN = "councilman-1";

const padRezListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "rez_asset" && a.cardId === PAD);

/** Councilman (and `also`) installed, PAD Campaign just rezzed, the Runner on `credits`. */
function padRezzed(
  credits: number,
  { also, corpIdentity }: { also?: string; corpIdentity?: string } = {},
): GameState {
  let s = newGame({
    hq: ["pad-campaign"],
    grip: ["councilman", ...(also ? [also] : [])],
    corpIdentity: corpIdentity ?? "weyland-consortium-building-a-better-world",
  });
  s = corpInstall(s, PAD, "new");
  s = endTurn(s);
  s.runner.credits = 10;
  s = runnerInstall(s, COUNCILMAN);
  if (also) s = runnerInstall(s, `${also}-1`);
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  s = drive(s, (x) => x.activeSide === "corp" && padRezListed(x));
  s.corp.credits = 10;
  s.runner.credits = credits;
  s = must(s, { type: "rez_asset", cardId: PAD });
  expect(s.cards[PAD]!.rezzed).toBe(true);
  return s;
}

describe("Councilman's credits and its trash are one cost (CR 1.16.1, 1.16.3, 1.16.11a)", () => {
  it("control: with 2 credits the Runner pays 2, Councilman is trashed and PAD Campaign is derezzed", () => {
    const s = pick(padRezzed(2), "accept");
    expect(s.runner.credits).toBe(0);
    expect(s.cards[COUNCILMAN]!.zone).toBe("runner:heap");
    expect(s.cards[PAD]!.rezzed).toBe(false);
  });

  it("the Runner trashes Councilman, as a cost (CR 1.16.11a, 1.19.1)", () => {
    const s = padRezzed(2);
    const accept = s.pendingChoice!.options.find((o) => o.id === "cm:accept")!;
    const paid = applyAction(s, { type: "choose_option", optionId: accept.id });
    if (!paid.ok) throw new Error(paid.error);
    expect(paid.events).toContainEqual(
      expect.objectContaining({
        kind: "trash_card",
        card: COUNCILMAN,
        by: "runner",
        cause: "cost",
      }),
    );
  });

  it("the choice names the price and the card, and may be declined", () => {
    const s = padRezzed(2);
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      "Pay 2¢ and trash Councilman: derez PAD Campaign",
      "Decline",
    ]);
    const declined = pick(s, "decline");
    expect(declined.runner.credits).toBe(2);
    expect(declined.cards[COUNCILMAN]!.zone).toBe("runner:installed");
    expect(declined.cards[PAD]!.rezzed).toBe(true);
  });

  it("with 1 credit it is not offered, and nothing is paid (CR 1.16.1)", () => {
    const s = padRezzed(1);
    expect(optionIds(s).some((id) => id.includes("accept"))).toBe(false);
    expect(s.runner.credits).toBe(1);
    expect(s.cards[COUNCILMAN]!.zone).toBe("runner:installed");
  });

  // Tech Trader: "Whenever you use a [trash] ability, gain 1[credit]."
  it("Tech Trader gains nothing: Councilman's is not a [trash] ability (CR 1.19.4a)", () => {
    const s = pick(padRezzed(2, { also: "tech-trader" }), "accept");
    expect(s.cards[COUNCILMAN]!.zone).toBe("runner:heap");
    expect(s.runner.credits).toBe(0);
  });

  // Skorpios: "Whenever 1 or more Runner cards would be trashed, you may set
  // them aside; remove 1 from the game. Use this ability only once per turn."
  it.each(["skorpios-rfg:councilman-1", "skorpios-heap"])(
    "Skorpios chooses about the trashed Councilman before PAD Campaign is derezzed (%s; CR 1.16.3, 10.3.4)",
    (answer) => {
      const asked = pick(
        padRezzed(2, {
          corpIdentity: "skorpios-defense-systems-persuasive-power",
        }),
        "accept",
      );
      expect(asked.pendingChoice?.chooser).toBe("corp");
      expect(asked.cards[PAD]!.rezzed).toBe(true);
      expect(asked.runner.credits).toBe(0);
      const s = act(asked, { type: "choose_option", optionId: answer });
      expect(s.cards[COUNCILMAN]!.zone).toBe(
        answer === "skorpios-heap" ? "runner:heap" : "removed-from-game",
      );
      expect(s.cards[PAD]!.rezzed).toBe(false);
      expect(padRezListed(s)).toBe(false);
      expect(s.runner.credits).toBe(0);
    },
  );
});
