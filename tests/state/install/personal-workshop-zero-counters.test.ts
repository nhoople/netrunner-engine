/**
 * Personal Workshop: "When there are no power counters left on a hosted
 * card, install it, ignoring all costs." This is a conditional ability with
 * a static condition (CR 9.6.7): it is checked at each checkpoint and
 * resolves whenever the condition is true there (9.6.7a, 9.6.7b), again
 * later if it could not do anything before (9.6.7d).
 *
 * Egret: "Install only on a rezzed piece of ice." With no rezzed ice it
 * cannot be installed (CR 1.13.6c), so Egret at 0 power counters stays
 * hosted on Personal Workshop. Once the Corp rezzes Ice Wall, a later
 * checkpoint finds the condition still true and installs Egret on it.
 *
 * Written from the rules and printed text alone (TL-backfill-3).
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

/** The open choice's option ids. */
function optionIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

/** Choose the option of the open choice that names `cardId`, if there is one. */
function chooseIfOffered(s: GameState, cardId: string): GameState {
  const id = optionIds(s).find(
    (o) => o === cardId || o.endsWith(`:${cardId}`) || o.endsWith(`-${cardId}`),
  );
  return id ? act(s, { type: "choose_option", optionId: id }) : s;
}

function usePaid(s: GameState, abilityId: string): GameState {
  return act(s, {
    type: "use_paid_ability",
    cardId: "personal-workshop-1",
    abilityId,
  });
}

/** The cards hosted on the ice protecting HQ, as the Runner's seat sees them. */
function hostedOnHqIce(s: GameState): string[] {
  const hq = engineIdView(s, "runner").servers.find((v) => v.id === "hq");
  return (hq?.ice ?? []).flatMap((ice) => ice.hostedCards.map((c) => c.id));
}

/** Host Egret (install cost 2, so 2 counters) and pay to remove both counters. */
function hostEgretAndRemoveCounters(s: GameState): GameState {
  s = runnerInstall(s, "personal-workshop-1");
  s = usePaid(s, "personal-workshop-host");
  s = chooseIfOffered(s, "egret-1");
  expect(s.cards["egret-1"]?.zone).toBe("hosted:personal-workshop-1");
  expect(s.cards["egret-1"]?.powerCounters).toBe(2);
  s = usePaid(s, "personal-workshop-remove");
  s = usePaid(s, "personal-workshop-remove");
  return chooseIfOffered(s, "ice-wall-1");
}

function newBoard(): GameState {
  const s = newGame({ hq: ["ice-wall"], grip: ["personal-workshop", "egret"] });
  return corpInstall(s, "ice-wall-1", { ice: "hq" });
}

describe("Personal Workshop installs a card at 0 power counters once it can be installed (CR 9.6.7, 1.13.6c)", () => {
  it("Egret at 0 counters with no rezzed ice stays hosted, then is installed on Ice Wall once the Corp rezzes it (CR 9.6.7b, 9.6.7d)", () => {
    let s = toRunnerAction(newBoard());
    s = hostEgretAndRemoveCounters(s);
    // No rezzed ice: Egret cannot be installed (CR 1.13.6c).
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    expect(s.cards["egret-1"]?.powerCounters ?? 0).toBe(0);
    expect(s.cards["egret-1"]?.zone).toBe("hosted:personal-workshop-1");
    expect(s.runner.installed).not.toContain("egret-1");
    const credits = s.runner.credits;
    // The Corp rezzes Ice Wall as the Runner approaches it.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = chooseIfOffered(s, "ice-wall-1");
    s = passRun(s);
    s = chooseIfOffered(s, "ice-wall-1");
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    expect(s.runner.installed).toContain("egret-1");
    expect(hostedOnHqIce(s)).toEqual(["egret-1"]);
    // "ignoring all costs"
    expect(s.runner.credits).toBe(credits);
  });

  it("control: with Ice Wall already rezzed, Egret is installed on it as soon as its last counter is removed (CR 9.6.7b)", () => {
    let s = startRun(newBoard(), "hq", "encounter_ice", 0, {
      rez: ["ice-wall-1"],
    });
    s = passRun(s);
    s = toRunnerAction(s);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(true);
    s = hostEgretAndRemoveCounters(s);
    expect(s.runner.installed).toContain("egret-1");
    expect(hostedOnHqIce(s)).toEqual(["egret-1"]);
  });
});
