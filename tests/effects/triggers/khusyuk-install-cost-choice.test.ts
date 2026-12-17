/**
 * Khusyuk: the Runner chooses an install cost greater than 0, written from
 * the CR and the printed text alone.
 *
 * Khusyuk: "Run R&D. If successful, instead of breaching R&D, choose an
 * install cost greater than 0[credit]. The Corp sets aside the top X cards
 * of R&D faceup, where X is equal to the number of your installed cards
 * with that printed install cost, up to 6. Access 1 of the set-aside
 * cards. The Corp shuffles the set-aside cards into R&D."
 *
 * - CR 1.14.5: Khusyuk is the Runner's event and "choose" names no player,
 *   so the Runner chooses the cost and the card to access.
 * - CR 1.15.2b: only a valid choice may be made: "greater than 0" rules out
 *   0.
 *
 * Installed: Corroder (install cost 2), Net Shield (2), Datasucker (1),
 * Cortez Chip (0).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

/** The install cost an option names. */
function costOf(label: string): number | undefined {
  const match = /(\d+)\s*$/.exec(label);
  return match ? Number(match[1]) : undefined;
}

/**
 * Runner turn 1 installs the four cards; Runner turn 2 plays Khusyuk and
 * the run on R&D (no ice) is successful. R&D holds operations only, so an
 * accessed card is neither stolen nor trashed. Returns the state at the
 * cost choice and the R&D order just before it.
 */
function khusyukSuccessful(): { s: GameState; rdBefore: string[] } {
  let s = newGame({
    rd: [
      "hedge-fund",
      "beanstalk-royalties",
      "ipo",
      "restructure",
      "green-level-clearance",
      "sea-source",
      "hedge-fund",
      "hedge-fund",
    ],
    grip: ["corroder", "net-shield", "datasucker", "cortez-chip", "khusyuk"],
  });
  s = endTurn(s);
  for (const id of [
    "corroder-1",
    "net-shield-1",
    "datasucker-1",
    "cortez-chip-1",
  ])
    s = runnerInstall(s, id);
  s = toRunnerAction(endTurn(toCorpAction(endTurn(s))));
  // Credits for Khusyuk: how they got there is not under test.
  s.runner.credits = 10;
  // Khusyuk is a run event: the engine lists its play with the server.
  s = act(s, { type: "play_event", cardId: "khusyuk-1", serverId: "rd" });
  for (let step = 0; step < 30 && s.run && !s.pendingChoice; step++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    expect(next, `a passive step at ${s.timingKey}`).toBeDefined();
    s = act(s, next!);
  }
  return { s, rdBefore: [...s.corp.deck] };
}

describe("Khusyuk: the Runner chooses an install cost greater than 0 (CR 1.14.5, 1.15.2b)", () => {
  it("the Runner chooses; 1 and 2 are offered and 0 is not (CR 1.15.2b)", () => {
    const { s } = khusyukSuccessful();
    expect(s.pendingChoice?.chooser).toBe("runner");
    const costs = (s.pendingChoice?.options ?? []).map((o) => costOf(o.label));
    expect(costs).toContain(1);
    expect(costs).toContain(2);
    expect(costs).not.toContain(0);
  });

  for (const [cost, x] of [
    [2, 2],
    [1, 1],
  ] as const) {
    it(`choosing ${cost} sets aside the top ${x} R&D card(s) faceup, the Runner accesses 1 of them, and they go back into R&D (CR 1.14.5)`, () => {
      const ready = khusyukSuccessful();
      let s = ready.s;
      const top = ready.rdBefore.slice(0, x);
      const option = s.pendingChoice?.options.find(
        (o) => costOf(o.label) === cost,
      );
      expect(option).toBeDefined();
      s = act(s, { type: "choose_option", optionId: option!.id });

      const setAside = engineIdView(s, "runner").setAside;
      expect(anyOrder(setAside.map((c) => c.id))).toEqual(anyOrder(top));
      expect(setAside.every((c) => c.faceup)).toBe(true);
      expect(s.pendingChoice?.chooser).toBe("runner");
      const access = s.pendingChoice?.options ?? [];
      expect(access).toHaveLength(x);
      const named = access.map((o) => top.find((id) => o.id.includes(id)));
      expect(anyOrder(named as string[])).toEqual(anyOrder(top));

      // The Runner accesses the card listed last.
      s = act(s, { type: "choose_option", optionId: access[x - 1]!.id });
      while (s.run && !s.pendingChoice) {
        const legal = legalActions(s);
        const next =
          legal.find((a) => a.type === "finish_access") ??
          legal.find((a) => a.type === "finish_breach") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window");
        expect(next, `a passive step at ${s.timingKey}`).toBeDefined();
        s = act(s, next!);
      }
      expect(s.pendingChoice).toBeNull();
      expect(engineIdView(s, "runner").setAside).toEqual([]);
      expect(s.corp.deck).toHaveLength(ready.rdBefore.length);
      expect(anyOrder(s.corp.deck)).toEqual(anyOrder(ready.rdBefore));
    });
  }
});
