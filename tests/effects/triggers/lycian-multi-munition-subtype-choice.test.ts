/**
 * Lycian Multi-Munition: the Corp chooses its subtypes on rez, written from
 * the CR and the printed text alone.
 *
 * - Lycian Multi-Munition (rez 3, strength 1): "When you rez this ice,
 *   choose 1 or more subtypes among barrier, code gate, and sentry. This
 *   ice gains the chosen subtypes while it remains rezzed.
 *   [subroutine] If this ice is a code gate, the Runner loses [click] and
 *   1[credit]. [subroutine] If this ice is a sentry, trash 1 installed
 *   program. [subroutine] If this ice is a barrier, gain 1[credit] and end
 *   the run."
 * - CR 1.14.5: the controller of an ability makes any choices required:
 *   Lycian is the Corp's, so the Corp chooses.
 *
 * "1 or more": the first pick offers no stop; after one subtype is chosen,
 * the Corp may stop or add one of the others.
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
import { expectStateDelta, snapshot } from "../kind-coverage.js";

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

/** Each offered option, as the subtype it names or "stop". */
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
    const name = /code gate/i.test(text)
      ? "code gate"
      : /barrier/i.test(text)
        ? "barrier"
        : /sentry/i.test(text)
          ? "sentry"
          : /done|stop|finish|no more/i.test(text)
            ? "stop"
            : `unknown: ${text}`;
    return [{ id: a.optionId, name }];
  });
}

const names = (s: GameState) => anyOrder(subtypeOptions(s).map((o) => o.name));

function pick(s: GameState, name: string): GameState {
  const option = subtypeOptions(s).find((o) => o.name === name);
  expect(option, `an option for ${name}`).toBeDefined();
  return must(s, { type: "choose_option", optionId: option!.id });
}

/** Lycian on HQ; Datasucker installed; the Corp rezzes Lycian as the Runner approaches it. */
function rezzed(): GameState {
  let s = newGame({ hq: ["lycian-multi-munition"], grip: ["datasucker"] });
  // The Corp's credits for the rez: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "lycian-multi-munition-1", { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "datasucker-1");
  s = startRun(s, "hq", "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  const credits = s.corp.credits;
  s = must(s, { type: "rez_ice", cardId: "lycian-multi-munition-1" });
  expect(credits - s.corp.credits).toBe(3);
  return s;
}

describe("Lycian Multi-Munition: the Corp chooses 1 or more subtypes on rez (CR 1.14.5)", () => {
  it("the Corp, not the Runner, chooses; the first pick is among barrier, code gate and sentry with no stop", () => {
    const s = rezzed();
    expect(choosers(s)).toEqual(["corp"]);
    expect(names(s)).toEqual(anyOrder(["barrier", "code gate", "sentry"]));
  });

  it("after code gate the Corp is offered exactly barrier, sentry and stop; after sentry, barrier and stop", () => {
    let s = pick(rezzed(), "code gate");
    expect(choosers(s)).toEqual(["corp"]);
    expect(names(s)).toEqual(anyOrder(["barrier", "sentry", "stop"]));
    s = pick(s, "sentry");
    expect(choosers(s)).toEqual(["corp"]);
    expect(names(s)).toEqual(anyOrder(["barrier", "stop"]));
  });

  it("code gate and sentry, then stop: the code gate and sentry subroutines resolve, the barrier one does nothing and the run goes on", () => {
    let s = pick(pick(rezzed(), "code gate"), "sentry");
    s = pick(s, "stop");
    expect(engineIdView(s, "runner").run?.phase).toBe("encounter_ice");
    const before = snapshot(s);
    s = drive(
      s,
      (x) => engineIdView(x, "runner").run?.phase !== "encounter_ice",
    );
    // Code gate: the Runner loses [click] and 1 credit.
    expectStateDelta(before, s, { "runner.clicks": -1, "runner.credits": -1 });
    // Sentry: 1 installed program trashed.
    expect(s.runner.installed).not.toContain("datasucker-1");
    expect(s.runner.discardPile).toContain("datasucker-1");
    // Barrier: no credit gained and the run not ended.
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(engineIdView(s, "runner").run?.phase).toBe("movement");
  });
});
