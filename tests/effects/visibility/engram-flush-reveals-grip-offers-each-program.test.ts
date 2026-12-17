/**
 * Engram Flush with two programs in the grip: each subroutine reveals the
 * whole grip to both players, and the Corp may trash 1 revealed card of
 * the type it chose, any one of them, or decline (written from the rules
 * and the printed text alone).
 *
 * Engram Flush: "When the Runner encounters this ice, choose a card type.
 * For the remainder of the encounter, whenever you reveal the grip with a
 * subroutine on this ice, you may trash 1 revealed card of the chosen
 * type." "[subroutine] Reveal the grip." "[subroutine] Reveal the grip."
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 10.2.2a: cards in the grip are
 * hidden information until revealed.
 *
 * The grip is exactly Corroder and Gordian Blade (programs) and Sure Gamble
 * (an event); no icebreaker is installed, so no subroutine is broken.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, corpInstall, newGame, startRun } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

const GRIP = ["corroder-1", "gordian-blade-1", "sure-gamble-1"];
const TITLES = ["Corroder", "Gordian Blade", "Sure Gamble"];

/**
 * The Corp installs Engram Flush protecting HQ on turn 1; the Runner runs
 * HQ and the Corp rezzes it on approach (rez cost 2), to the encounter,
 * where the Corp chooses `type`.
 */
function chooseType(type: string): GameState {
  let s = newGame({
    hq: ["engram-flush"],
    grip: ["corroder", "gordian-blade", "sure-gamble"],
  });
  // The grip is exactly the three cards the case needs: the new game's
  // default grip card leaves the game.
  setZone(s, "runner:grip", GRIP);
  s = corpInstall(s, "engram-flush-1", { ice: "hq" });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["engram-flush-1"] });
  expect(s.cards["engram-flush-1"]?.rezzed).toBe(true);
  expect(s.pendingChoice?.chooser).toBe("corp");
  const option = s.pendingChoice?.options.find((o) =>
    o.label.toLowerCase().includes(type),
  );
  if (!option) throw new Error(`no ${type} option on encounter`);
  s = act(s, { type: "choose_option", optionId: option.id });
  // No icebreaker: pass the encounter's window and the subroutines resolve.
  return act(s, { type: "pass_window" });
}

function engramReveals(s: GameState, seat: "corp" | "runner") {
  return getPublicView(s, seat).reveals.filter(
    (r) => r.sourceTitle === "Engram Flush",
  );
}

/** The titles the "Trash <card>" options name, and how many other (decline) options there are. */
function offer(s: GameState) {
  const options = s.pendingChoice?.options ?? [];
  const trashes = options.filter((o) => /^trash /i.test(o.label));
  return {
    trash: anyOrder(
      trashes.map((o) => TITLES.find((t) => o.label.includes(t)) ?? o.label),
    ),
    declines: options.length - trashes.length,
  };
}

function optionTrashing(s: GameState, title: string): string {
  const option = s.pendingChoice?.options.find(
    (o) => /^trash /i.test(o.label) && o.label.includes(title),
  );
  if (!option) throw new Error(`no option trashes ${title}`);
  return option.id;
}

function declineOption(s: GameState): string {
  const option = s.pendingChoice?.options.find(
    (o) => !/^trash /i.test(o.label),
  );
  if (!option) throw new Error("no decline option");
  return option.id;
}

describe("Engram Flush reveals the grip and the Corp may trash any 1 revealed card of the chosen type (Engram Flush, CR 1.21.3, 10.2.2a)", () => {
  it("program: the first subroutine shows the whole grip to both seats and offers Corroder, Gordian Blade or declining; trashing Gordian Blade puts it in the heap; the second offers Corroder or declining, and declining trashes nothing", () => {
    let s = chooseType("program");

    for (const seat of ["corp", "runner"] as const) {
      const reveals = engramReveals(s, seat);
      expect(reveals).toHaveLength(1);
      expect(anyOrder(reveals[0]?.cards.map((c) => c.title) ?? [])).toEqual(
        anyOrder(TITLES),
      );
    }

    // The Corp, not the Runner, is asked; Sure Gamble (an event) is never offered.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offer(s)).toEqual({
      trash: anyOrder(["Corroder", "Gordian Blade"]),
      declines: 1,
    });
    expect(
      s.pendingChoice?.options.some((o) => o.label.includes("Sure Gamble")),
    ).toBe(false);

    s = act(s, {
      type: "choose_option",
      optionId: optionTrashing(s, "Gordian Blade"),
    });
    expect(s.runner.discardPile).toEqual(["gordian-blade-1"]);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["corroder-1", "sure-gamble-1"]),
    );

    // The second subroutine reveals the 2 cards left and offers Corroder.
    for (const seat of ["corp", "runner"] as const) {
      const reveals = engramReveals(s, seat);
      expect(reveals).toHaveLength(2);
      expect(anyOrder(reveals[1]?.cards.map((c) => c.title) ?? [])).toEqual(
        anyOrder(["Corroder", "Sure Gamble"]),
      );
    }
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offer(s)).toEqual({ trash: ["Corroder"], declines: 1 });

    s = act(s, { type: "choose_option", optionId: declineOption(s) });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toEqual(["gordian-blade-1"]);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["corroder-1", "sure-gamble-1"]),
    );
  });

  it("control: hardware: the grip is shown to both seats, no choice opens and the run goes on with the grip unchanged", () => {
    const s = chooseType("hardware");
    expect(s.pendingChoice).toBeNull();
    for (const seat of ["corp", "runner"] as const) {
      const reveals = engramReveals(s, seat);
      expect(reveals).toHaveLength(2);
      for (const reveal of reveals) {
        expect(anyOrder(reveal.cards.map((c) => c.title))).toEqual(
          anyOrder(TITLES),
        );
      }
    }
    expect(s.run).not.toBeNull();
    expect(s.run?.phase).not.toBe("encounter_ice");
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.runner.discardPile).toEqual([]);
  });
});
