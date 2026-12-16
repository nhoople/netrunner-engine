/**
 * TL-rulings batch f: turn structure, paid abilities, X costs and traces,
 * items seen in TL-backfill-6 (engine #1229, #1230) and not tested.
 * Expected values come from the CR (v26.03) and the printed card text only.
 */
import { describe, expect, it } from "vitest";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
  act,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

describe("the Corp's discard phase paid ability window comes before 'when your discard phase ends' (CR 5.6.3b, 5.6.3d)", () => {
  /**
   * PAD Campaign installed unrezzed; the Corp spends its clicks and the turn
   * moves into the discard phase. Returns whether a window offered to rez
   * PAD Campaign came before the first choice, and that choice's ids.
   */
  function discardPhase(corpIdentity?: string) {
    let s = newGame({
      hq: ["pad-campaign"],
      ...(corpIdentity ? { corpIdentity } : {}),
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    let rezOffered = false;
    for (let i = 0; i < 40 && !s.pendingChoice; i++) {
      if (s.timingKey.startsWith("runner.")) break;
      if (
        s.timingKey.startsWith("corp.discard") &&
        listed(
          s,
          (a) => a.type === "rez_asset" && a.cardId === "pad-campaign-1",
        )
      ) {
        rezOffered = true;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "discard_to_hand_size");
      if (!next) break;
      s = take(s, next);
    }
    return { rezOffered, choice: choiceIds(s) };
  }

  it("control: with a Corp identity that has no discard-phase ability, the Corp may rez PAD Campaign in the discard phase window (CR 5.6.3b)", () => {
    expect(discardPhase().rezOffered).toBe(true);
  });

  // TL-rulings finding: Méliès U's "when your discard phase ends" choice opens before the discard phase's paid ability window (5.6.3b), so the Corp is never offered to rez PAD Campaign there; the condition is met only at 5.6.3d, CR 5.6.3b, 5.6.3d (filed, area 11)
  it.skip("Méliès U: the Corp may rez PAD Campaign in the discard phase window before the identity's discard-phase-ends choice opens (CR 5.6.3b, 5.6.3d; filed, area 11)", () => {
    const { rezOffered, choice } = discardPhase("melies-u-only-the-brightest");
    expect(
      choice.some((id) => id.startsWith("melies")),
      "Méliès U's choice opened",
    ).toBe(true);
    expect(rezOffered, "rez PAD Campaign offered in 5.6.3b").toBe(true);
  });
});

/**
 * Pass every window and take the first option of each choice until the
 * run leaves the encounter; whether `match` was ever listed on the way.
 */
function encounterOffers(
  s: GameState,
  match: (a: Action) => boolean,
): { offered: boolean; s: GameState } {
  let offered = false;
  for (let i = 0; i < 40 && s.run?.phase === "encounter_ice"; i++) {
    if (listed(s, match)) offered = true;
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "accept_damage") ??
      l.find((a) => a.type === "accept_tags") ??
      l.find((a) => a.type === "resolve_trace") ??
      (choiceIds(s).includes("decline")
        ? ({ type: "choose_option", optionId: "decline" } as Action)
        : undefined) ??
      l[0];
    if (!next) break;
    s = take(s, next);
  }
  return { offered, s };
}

describe("Archangel's subroutine trace: the Corp may spend credits to increase the trace strength (CR 10.8.6c)", () => {
  function encounterArchangel(): GameState {
    let s = newGame({ hq: ["archangel"], grip: ["corroder"] });
    s.corp.credits = 20; // pool for the rez and the boost
    s = corpInstall(s, "archangel-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["archangel-1"] });
  }

  it("control: the subroutine's trace resolves and, being successful, adds Corroder to the grip", () => {
    const { s } = encounterOffers(encounterArchangel(), () => false);
    expect(s.runner.hand).toContain("corroder-1");
  });

  // TL-rulings finding: Archangel's subroutine trace resolves at once; the Corp is never offered to spend credits to increase the trace strength, CR 10.8.6c (filed, area 11)
  it.skip("Archangel: the Corp is offered to boost the trace strength before it is decided (CR 10.8.6c; filed, area 11)", () => {
    const { offered } = encounterOffers(
      encounterArchangel(),
      (a) => a.type === "boost_trace",
    );
    expect(offered, "boost_trace offered").toBe(true);
  });
});

describe("Ichi 2.0's Trace[3]: the Runner may spend credits on link and beat it (CR 10.8.4, 10.8.6d)", () => {
  function encounterIchi(runnerCredits: number): GameState {
    let s = newGame({ hq: ["ichi-2-0"] });
    s.corp.credits = 8; // exactly the rez cost: the Corp has nothing left to boost
    s = corpInstall(s, "ichi-2-0-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ichi-2-0-1"] });
    s.runner.credits = runnerCredits; // pool for link; how it got there is not under test
    return s;
  }

  it("control: with no credits to spend on link, the trace succeeds: 1 core damage and 1 tag", () => {
    const { s } = encounterOffers(encounterIchi(0), () => false);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.coreDamage).toBe(1);
  });

  // TL-rulings finding: Ichi 2.0's trace resolves at once as successful; with 5 credits and the Corp at 0, the Runner is never offered to spend credits on link and takes the tag and core damage, CR 10.8.6d (filed, area 11)
  it.skip("Ichi 2.0: with 5 credits the Runner may spend 3 on link to tie the trace and take no tag and no core damage (CR 10.8.4, 10.8.6d; filed, area 11)", () => {
    let s = encounterIchi(5);
    let spent = false;
    for (let i = 0; i < 40 && s.run?.phase === "encounter_ice"; i++) {
      if (!spent && listed(s, (a) => a.type === "spend_link")) {
        s = take(s, { type: "spend_link", amount: 3 });
        spent = true;
        continue;
      }
      s = encounterOffers(s, (a) => a.type === "spend_link").s;
    }
    expect(spent, "spend_link offered").toBe(true);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.coreDamage).toBe(0);
  });
});

describe("Psychographics: X is at most the Runner's tags, and may be 0 (CR 1.16.2c)", () => {
  function withTags(tags: number): GameState {
    let s = newGame({ hq: ["psychographics", "hostile-takeover"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = toCorpAction(s);
    s.runner.tags = tags; // how the Runner got the tags is not under test
    return s;
  }

  it("at 0 tags Psychographics can be played for X = 0: it costs a click and no credits and places no counter", () => {
    const s = withTags(0);
    expect(
      listed(
        s,
        (a) => a.type === "play_operation" && a.cardId === "psychographics-1",
      ),
    ).toBe(true);
    const before = snapshot(s);
    const after = take(s, {
      type: "play_operation",
      cardId: "psychographics-1",
    });
    expectStateDelta(before, after, { "corp.clicks": -1 });
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.cards["hostile-takeover-1"]!.advancementCounters ?? 0).toBe(0);
  });

  it("at 2 tags the Corp chooses X from 0, 1 and 2 (CR 1.16.2c example)", () => {
    const s = take(withTags(2), {
      type: "play_operation",
      cardId: "psychographics-1",
    });
    expect(anyOrder(choiceIds(s))).toEqual(
      anyOrder(["play-cost-x:0", "play-cost-x:1", "play-cost-x:2"]),
    );
  });
});

describe("No Free Lunch: '[trash]: Remove 1 tag' may be used at 0 tags (CR 9.2.7f, 9.5.2f)", () => {
  it("at 0 tags the ability is offered and using it trashes No Free Lunch and leaves 0 tags", () => {
    let s = newGame({ grip: ["no-free-lunch"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "no-free-lunch-1");
    s = act(s, { type: "basic_gain_credit" });
    const removeTag = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === "no-free-lunch-1" &&
        a.abilityId === "nfl-tag",
    );
    expect(removeTag).toBeDefined();
    s = take(s, removeTag!);
    expect(s.runner.discardPile).toContain("no-free-lunch-1");
    expect(s.runner.tags).toBe(0);
  });
});

describe("Autoscripter: only the first program installed from the grip each turn gains a click (card text)", () => {
  it("the first install gains [click], the second does not, and the next turn's first install gains it again", () => {
    let s = newGame({
      grip: ["autoscripter", "corroder", "gordian-blade", "femme-fatale"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 30; // pool for the installs
    s = runnerInstall(s, "autoscripter-1");
    let clicks = s.runner.clicks;
    s = runnerInstall(s, "corroder-1");
    expect(s.runner.clicks).toBe(clicks); // 1 spent, 1 gained
    const before = snapshot(s);
    s = runnerInstall(s, "gordian-blade-1");
    expectStateDelta(before, s, { "runner.clicks": -1 });
    s = endTurn(s);
    s = endTurn(s);
    s = toRunnerAction(s);
    clicks = s.runner.clicks;
    s = runnerInstall(s, "femme-fatale-1");
    if (s.pendingChoice) {
      // Femme Fatale's install choice (an ice to choose) is not under test.
      s = take(s, { type: "choose_option", optionId: choiceIds(s)[0]! });
    }
    expect(s.runner.clicks).toBe(clicks); // 1 spent, 1 gained
  });
});
