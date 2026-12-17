/**
 * Chimera: the Corp chooses its subtype on rez, and that subtype decides
 * which icebreaker may break it, written from the CR and the printed text
 * alone.
 *
 * - Chimera (rez 2, strength 0): "When you rez Chimera, choose sentry,
 *   code gate, or barrier. Chimera gains that subtype until derezzed.
 *   [subroutine] End the run."
 * - CR 1.14.5: the controller of an ability makes any choices required:
 *   Chimera is the Corp's, so the Corp chooses.
 * - CR 3.9.5h: "If an interface ability specifies that it affects a
 *   particular subtype of ice, then that ability can only be used on a
 *   piece of ice that has the specified subtype."
 * - Mimic: "Break 1 sentry subroutine." Gordian Blade: "Break 1 code gate
 *   subroutine." Corroder: "Break 1 barrier subroutine." Each has strength
 *   2 or more, at least Chimera's 0 (CR 3.9.5g).
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

/** The seats `queryLegality` lets answer the open choice. */
function choosers(s: GameState): string[] {
  return [
    ...new Set(
      queryLegality(s)
        .legal.filter((e) => e.action.type === "choose_option")
        .map((e) => e.actor),
    ),
  ];
}

const SUBTYPES = ["sentry", "code gate", "barrier"] as const;

/** Each offered option, as the subtype it names. */
function subtypeOptions(s: GameState): Array<{ id: string; name: string }> {
  const labels = new Map(
    (engineIdView(s, "corp").pendingChoice?.options ?? []).map((o) => [
      o.id,
      o.label,
    ]),
  );
  return legalActions(s).flatMap((a) => {
    if (a.type !== "choose_option") return [];
    const text = `${a.optionId} ${labels.get(a.optionId) ?? ""}`;
    const name = SUBTYPES.find((t) => text.toLowerCase().includes(t));
    return [{ id: a.optionId, name: name ?? `unknown: ${text}` }];
  });
}

const BREAKERS = ["mimic-1", "gordian-blade-1", "corroder-1"];

/** The breakers that may break a subroutine now. */
function breakers(s: GameState): string[] {
  return [
    ...new Set(
      legalActions(s).flatMap((a) =>
        a.type === "break_subroutine" ? [a.breakerId] : [],
      ),
    ),
  ];
}

/** Chimera on HQ; Mimic, Gordian Blade and Corroder installed; the Corp rezzes Chimera on approach. */
function rezzed(): GameState {
  let s = newGame({
    hq: ["chimera"],
    grip: ["mimic", "gordian-blade", "corroder"],
  });
  // Credits for the rez, installs and breaks: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "chimera-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 20;
  for (const id of BREAKERS) s = runnerInstall(s, id);
  s = startRun(s, "hq", "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  const credits = s.corp.credits;
  s = must(s, { type: "rez_ice", cardId: "chimera-1" });
  expect(credits - s.corp.credits).toBe(2);
  return s;
}

describe("Chimera: the Corp chooses its subtype on rez (CR 1.14.5, 3.9.5h)", () => {
  it("the Corp, not the Runner, chooses among exactly sentry, code gate and barrier", () => {
    const s = rezzed();
    expect(choosers(s)).toEqual(["corp"]);
    expect(anyOrder(subtypeOptions(s).map((o) => o.name))).toEqual(
      anyOrder([...SUBTYPES]),
    );
  });

  const cases = [
    { subtype: "sentry", breaker: "mimic-1" },
    { subtype: "code gate", breaker: "gordian-blade-1" },
    { subtype: "barrier", breaker: "corroder-1" },
  ];
  for (const { subtype, breaker } of cases) {
    it(`the Corp choosing ${subtype}: only ${breaker} may break "End the run", and breaking it lets the run go on`, () => {
      let s = rezzed();
      const option = subtypeOptions(s).find((o) => o.name === subtype);
      expect(option).toBeDefined();
      s = must(s, { type: "choose_option", optionId: option!.id });
      expect(engineIdView(s, "runner").run?.phase).toBe("encounter_ice");
      expect(breakers(s)).toEqual([breaker]);
      s = must(s, {
        type: "break_subroutine",
        breakerId: breaker,
        subIndex: 0,
      });
      s = drive(
        s,
        (x) => engineIdView(x, "runner").run?.phase !== "encounter_ice",
      );
      expect(engineIdView(s, "runner").run?.phase).toBe("movement");
    });
  }
});
