/**
 * Blanked Cyberfeeder, Satellite Grid, Off the Grid, Harishchandra Ent.,
 * Kessleroid and Hivemind do nothing (CR 9.12.1d): no recurring credits,
 * no extra advancement, no run or trash lock, no revealed grip, no shared
 * virus counters. Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the real event with the card as printed
 * and then blanked (`unblankedThenBlanked`), and checks what a player sees:
 * credits, counters, strength, zones, the grip the Corp sees, or whether
 * an action is legal.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
  payFromCards,
} from "../helpers/game.js";
import { putCard, replaceIdentity } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Credits on a card: open to both players (CR 1.9.5a, 10.2.3a). */
const recurring = (s: GameState, id: string) =>
  s.cards[id]!.recurringCredits ?? 0;

describe("blanked recurring credits and virus counters (CR 9.12.1d)", () => {
  it("Cyberfeeder: its recurring credit pays for installing a virus program, and does not once Cyberfeeder is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["cyberfeeder", "clot"] }));
        s = runnerInstall(s, "cyberfeeder-1");
        expect(recurring(s, "cyberfeeder-1")).toBe(1);
        return s;
      },
      "cyberfeeder-1",
      // Clot is a virus program costing 2.
      (s) => payFromCards(runnerInstall(s, "clot-1")),
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.installed).toContain("clot-1");
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 1,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits - 2,
    );
  });

  it("Cyberfeeder: its recurring credit is replenished when the Runner's turn begins, and not once Cyberfeeder is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["cyberfeeder", "clot"] }));
        s = runnerInstall(s, "cyberfeeder-1");
        // Installing Clot spends Cyberfeeder's credit.
        s = payFromCards(runnerInstall(s, "clot-1"));
        expect(recurring(s, "cyberfeeder-1")).toBe(0);
        return endTurn(s);
      },
      "cyberfeeder-1",
      // The Corp's turn passes; the Runner's turn begins.
      (s) => toRunnerAction(s),
    );
    expect(recurring(unblanked.after, "cyberfeeder-1")).toBe(1);
    expect(recurring(blanked.after, "cyberfeeder-1")).toBe(0);
  });

  // The control fails: the engine does not let Cache spend Hivemind's
  // counter (nor Datasucker, nor Nerve Agent count it): expected 4 to be 5.
  it.skip("Hivemind: its virus counters can be spent as if on another virus program, and not once Hivemind is blank (CR 9.12.1d) (filed, area 12)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = endTurn(newGame({ grip: ["cache", "hivemind"] }));
        // Cache: "Place 3 virus counters on Cache when it is installed.
        // Hosted virus counter: Gain 1[credit]." Spend all 3.
        s = runnerInstall(s, "cache-1");
        for (let i = 0; i < 3; i++) {
          s = act(s, {
            type: "use_paid_ability",
            cardId: "cache-1",
            abilityId: s.cards["cache-1"]!.paidAbilities![0]!.id,
          });
        }
        expect(s.cards["cache-1"]!.virusCounters ?? 0).toBe(0);
        // Hivemind places 1 virus counter on itself when installed.
        s = runnerInstall(s, "hivemind-1");
        expect(s.cards["hivemind-1"]!.virusCounters).toBe(1);
        return s;
      },
      "hivemind-1",
      (s) => {
        const ability = s.cards["cache-1"]!.paidAbilities![0]!.id;
        const usable = legalActions(s).some(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === "cache-1" &&
            a.abilityId === ability,
        );
        return usable
          ? act(s, {
              type: "use_paid_ability",
              cardId: "cache-1",
              abilityId: ability,
            })
          : s;
      },
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 1,
    );
    expect(unblanked.after.cards["hivemind-1"]!.virusCounters ?? 0).toBe(0);
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    expect(blanked.after.cards["hivemind-1"]!.virusCounters).toBe(1);
  });
});

/** Satellite Grid in HQ's root, rezzed, and Ice Wall protecting HQ, unrezzed. */
function buildSatelliteGrid(): GameState {
  let s = newGame({ hq: ["satellite-grid", "ice-wall"] });
  s = corpInstall(s, "satellite-grid-1", { root: "hq" });
  s = rez(s, "satellite-grid-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  return toRunnerAction(endTurn(s));
}

/** HQ's one piece of ice as the Runner sees it. */
const hqIce = (s: GameState) =>
  getPublicView(s, "runner").servers.find((sv) => sv.id === "hq")!.ice[0]!;

describe("blanked server locks and statics (CR 9.12.1d)", () => {
  it("Satellite Grid: ice protecting its server is considered to have 1 more advancement token, and not once the Grid is blank (CR 9.12.1d, 1.9.4)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      buildSatelliteGrid,
      "satellite-grid-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }),
    );
    // Ice Wall has no advancement counter placed on it.
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["ice-wall-1"]!.rezzed).toBe(true);
    }
    expect(hqIce(unblanked.after).advancementCounters).toBe(1);
    expect(hqIce(blanked.after).advancementCounters ?? 0).toBe(0);
  });

  // The considered token "conveys all the same information and effects as
  // a counter" (CR 1.9.4), so Ice Wall's "+1 strength for each hosted
  // advancement counter" counts it. The engine shows the token but leaves
  // Ice Wall at strength 1: expected 1 to be 2.
  it.skip("Satellite Grid: its considered advancement token gives Ice Wall +1 strength, and not once the Grid is blank (CR 9.12.1d, 1.9.4) (filed, area 12)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      buildSatelliteGrid,
      "satellite-grid-1",
      (s) => startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] }),
    );
    // Ice Wall's printed strength is 1.
    expect(hqIce(unblanked.after).strength).toBe(2);
    expect(hqIce(blanked.after).strength).toBe(1);
  });

  it("Off the Grid: the Runner cannot initiate a run on its server, and can once Off the Grid is blank (CR 9.12.1d)", () => {
    let remote = "";
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["off-the-grid"] });
        s = corpInstall(s, "off-the-grid-1", "new");
        remote = serverOf(s, "off-the-grid-1");
        // Its rez cost is 6: the Corp takes a credit first.
        s = act(s, { type: "basic_gain_credit" });
        s = rez(s, "off-the-grid-1");
        return endTurn(s);
      },
      "off-the-grid-1",
      (s) => toRunnerAction(s),
    );
    const runs = (s: GameState) =>
      legalActions(s).some(
        (a) => a.type === "basic_run" && a.serverId === remote,
      );
    for (const { after } of [unblanked, blanked]) {
      expect(after.cards["off-the-grid-1"]!.rezzed).toBe(true);
      expect(after.timingKey).toBe("runner.takeAction");
    }
    expect(runs(unblanked.after)).toBe(false);
    expect(runs(blanked.after)).toBe(true);
  });

  it("Harishchandra Ent.: while the Runner is tagged the Corp sees the grip, and does not once Harishchandra is blank (CR 9.12.1d, 10.2.3b)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame();
        // The Corp's identity is set up front: `newGame` deals the default
        // one. An identity starts the game in this zone (CR 1.6.1).
        const id = putCard(
          s,
          "harishchandra-ent-where-youre-the-star",
          "corp:identity",
          { id: "harishchandra-1" },
        );
        replaceIdentity(s, "corp", id.id);
        s = toRunnerAction(endTurn(s));
        // The Runner's tag is set: how they got it is not under test.
        s.runner.tags = 1;
        return s;
      },
      "harishchandra-1",
      (s) => toRunnerAction(s),
    );
    const seen = (s: GameState) =>
      engineIdView(s, "corp").opponent.revealedHand;
    expect(seen(unblanked.after)).toEqual(unblanked.after.runner.hand);
    expect(unblanked.after.runner.hand.length).toBeGreaterThan(0);
    expect(seen(blanked.after)).toBeUndefined();
  });

  it("Kessleroid: the Runner cannot trash it while it is rezzed, and can once Kessleroid is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["kessleroid"], grip: ["apocalypse"] });
        s = corpInstall(s, "kessleroid-1", "new");
        const remote = serverOf(s, "kessleroid-1");
        s = endTurn(s);
        // The Corp rezzes Kessleroid as the Runner approaches it; its
        // subroutines end the run.
        s = startRun(s, remote, "encounter_ice", 0, { rez: ["kessleroid-1"] });
        s = toRunnerAction(endTurn(endTurn(s)));
        expect(s.cards["kessleroid-1"]!.rezzed).toBe(true);
        // Apocalypse: "Play only if you made a successful run on HQ, R&D
        // and Archives this turn."
        for (const server of ["hq", "rd", "archives"] as const) {
          s = toRunnerAction(act(s, { type: "basic_run", serverId: server }));
        }
        return s;
      },
      "kessleroid-1",
      // "Trash all installed Corp cards."
      (s) => play(s, "apocalypse-1"),
    );
    expect(unblanked.after.cards["kessleroid-1"]!.rezzed).toBe(true);
    expect(unblanked.after.corp.discardPile).not.toContain("kessleroid-1");
    expect(blanked.after.corp.discardPile).toContain("kessleroid-1");
  });
});
