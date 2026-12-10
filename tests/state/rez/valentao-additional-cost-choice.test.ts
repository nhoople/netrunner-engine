/**
 * A4 (TL-backfill-1, area 7): Valentão, "As an additional cost to rez this
 * ice, take 1 bad publicity or remove 1 tag."
 *
 * - The Corp chooses which of the two it pays, and each is visible: the
 *   Corp's bad publicity goes up by 1, or the Runner's tags go down by 1.
 * - The rez cost and the additional cost are paid together
 *   (CR 1.16.10b, 8.1.2e), so the rez cost is the one determined before
 *   any of them is paid. Watchdog, "The rez cost of the first piece of ice
 *   you rez each turn is lowered by 1 for each tag the Runner has", lowers
 *   Valentão's 5 by the 2 tags the Runner has when the Corp rezzes it: the
 *   Corp pays 3 whether it removes a tag or takes bad publicity.
 *
 * Written from the CR and the printed text only (tests/README.md).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  rez,
  startRun,
} from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  expect(
    legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action)),
    `${JSON.stringify(action)} listed at ${s.timingKey}`,
  ).toBe(true);
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/**
 * Valentão unrezzed on HQ (and Watchdog rezzed in a remote when `watchdog`),
 * the Runner on 2 tags approaching Valentão, the Corp about to rez it with
 * no other ice rezzed this turn. Then the Corp rezzes it, which opens the
 * choice of how to pay its additional cost.
 */
function rezValentao(watchdog: boolean): GameState {
  let s = newGame({
    hq: ["valentao", "watchdog"],
    corpIdentity: "weyland-consortium-building-a-better-world",
  });
  if (watchdog) {
    s = corpInstall(s, "watchdog-1", "new");
    s = rez(s, "watchdog-1");
  }
  s = corpInstall(s, "valentao-1", { ice: "hq" });
  s = endTurn(s);
  // Set during setup: the Runner's tags; how the Runner got them is not
  // what the test is about.
  s.runner.tags = 2;
  s = startRun(s, "hq", "approach_ice", 0);
  for (let i = 0; i < 4; i++) {
    if (
      legalActions(s).some(
        (a) => a.type === "rez_ice" && a.cardId === "valentao-1",
      )
    ) {
      return s;
    }
    s = step(s, { type: "pass_window" });
  }
  throw new Error(`Valentão is never offered for rez (at ${s.timingKey})`);
}

const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;

/** The open choice's option whose label matches `label`. */
function optionLabelled(s: GameState, label: RegExp): string {
  const options = s.pendingChoice?.options ?? [];
  const found = options.filter((o) => label.test(o.label ?? ""));
  expect(
    found,
    `one option labelled ${String(label)} among ${options.map((o) => o.label).join(" | ")}`,
  ).toHaveLength(1);
  return found[0]!.id;
}

const TAKE_BAD_PUBLICITY = /bad publicity/i;
const REMOVE_TAG = /remove.*tag/i;

describe("Valentão: the Corp chooses to take 1 bad publicity or remove 1 tag (CR 1.16.10)", () => {
  it("rezzing Valentão offers the Corp both ways to pay its additional cost", () => {
    let s = rezValentao(false);
    s = step(s, { type: "rez_ice", cardId: "valentao-1" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(2);
    optionLabelled(s, TAKE_BAD_PUBLICITY);
    optionLabelled(s, REMOVE_TAG);
  });

  it("taking the bad publicity: +1 bad publicity, the Runner keeps both tags, the rez cost is 5", () => {
    let s = rezValentao(false);
    const before = snapshot(s);
    s = step(s, { type: "rez_ice", cardId: "valentao-1" });
    s = step(s, {
      type: "choose_option",
      optionId: optionLabelled(s, TAKE_BAD_PUBLICITY),
    });
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(badPublicity(s)).toBe(badPublicity(before) + 1);
    expect(s.runner.tags).toBe(2);
    expect(s.corp.credits).toBe(before.corp.credits - 5);
  });

  it("removing a tag: the Runner goes to 1 tag, no bad publicity, the rez cost is 5", () => {
    let s = rezValentao(false);
    const before = snapshot(s);
    s = step(s, { type: "rez_ice", cardId: "valentao-1" });
    s = step(s, {
      type: "choose_option",
      optionId: optionLabelled(s, REMOVE_TAG),
    });
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(s.runner.tags).toBe(1);
    expect(badPublicity(s)).toBe(badPublicity(before));
    expect(s.corp.credits).toBe(before.corp.credits - 5);
  });
});

describe("Valentão under Watchdog: the rez cost is the one determined before the costs are paid (CR 1.16.10b, 8.1.2e)", () => {
  it("control: taking the bad publicity, Valentão costs 5 − 2 tags = 3", () => {
    let s = rezValentao(true);
    const before = snapshot(s);
    s = step(s, { type: "rez_ice", cardId: "valentao-1" });
    s = step(s, {
      type: "choose_option",
      optionId: optionLabelled(s, TAKE_BAD_PUBLICITY),
    });
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(s.runner.tags).toBe(2);
    expect(s.corp.credits).toBe(before.corp.credits - 3);
  });

  it("removing a tag still costs 3: the tag removed with the cost does not raise the rez cost to 4", () => {
    let s = rezValentao(true);
    const before = snapshot(s);
    s = step(s, { type: "rez_ice", cardId: "valentao-1" });
    s = step(s, {
      type: "choose_option",
      optionId: optionLabelled(s, REMOVE_TAG),
    });
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(before.corp.credits - 3);
  });
});
