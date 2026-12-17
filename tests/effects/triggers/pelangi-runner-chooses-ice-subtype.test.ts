/**
 * Pelangi: the Runner chooses the subtype the encountered ice gains, and
 * the matching icebreaker may then break it, written from the CR and the
 * printed text alone.
 *
 * - Pelangi: "When you install this program, place 2 virus counters on it.
 *   Once per turn -> Hosted virus counter: Choose an ice subtype. The ice
 *   you are encountering gains that subtype for the remainder of this
 *   encounter."
 * - CR 1.14.5: the controller of an ability makes any choices required:
 *   Pelangi is the Runner's, so the Runner chooses.
 * - CR 3.9.5h: an interface ability that names a subtype "can only be used
 *   on a piece of ice that has the specified subtype." CR 3.9.5g: the
 *   breaker's strength must be at least the ice's.
 * - Corroder (2) breaks barrier subroutines, Gordian Blade (2) code gate,
 *   Mimic (3) sentry. Enigma: code gate, strength 2, "The Runner loses
 *   [click]. End the run." Ice Wall: barrier, strength 1, "End the run."
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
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

/** The offered option that names `subtype`, by its id or the Runner's label. */
function optionFor(s: GameState, subtype: string): string | undefined {
  const labels = new Map(
    (engineIdView(s, "runner").pendingChoice?.options ?? []).map((o) => [
      o.id,
      o.label,
    ]),
  );
  return legalActions(s)
    .flatMap((a) => (a.type === "choose_option" ? [a.optionId] : []))
    .find((id) =>
      new RegExp(`\\b${subtype}\\b`, "i").test(`${id} ${labels.get(id) ?? ""}`),
    );
}

/** The subroutine indexes `breakerId` may break now. */
function breakable(s: GameState, breakerId: string): number[] {
  return legalActions(s)
    .flatMap((a) =>
      a.type === "break_subroutine" && a.breakerId === breakerId
        ? [a.subIndex]
        : [],
    )
    .sort();
}

const cases = [
  { ice: "enigma", subtype: "barrier", breaker: "corroder", subs: [0, 1] },
  {
    ice: "ice-wall",
    subtype: "code gate",
    breaker: "gordian-blade",
    subs: [0],
  },
  { ice: "enigma", subtype: "sentry", breaker: "mimic", subs: [0, 1] },
];

/** `ice` rezzed on HQ, Pelangi and `breaker` installed, the Runner encountering it. */
function encountering(ice: string, breaker: string): GameState {
  let s = newGame({ hq: [ice], grip: ["pelangi", breaker] });
  // Credits for the rez, installs and breaks: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 10;
  s = runnerInstall(s, "pelangi-1");
  s = runnerInstall(s, `${breaker}-1`);
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

describe("Pelangi: the Runner chooses the subtype the encountered ice gains (CR 1.14.5, 3.9.5h)", () => {
  for (const { ice, subtype, breaker, subs } of cases) {
    it(`${ice} made a ${subtype} by the Runner's choice: ${breaker}, which could not break it before, breaks its subroutines and the run goes on`, () => {
      let s = encountering(ice, breaker);
      expect(breakable(s, `${breaker}-1`)).toEqual([]);
      s = must(s, {
        type: "use_paid_ability",
        cardId: "pelangi-1",
        abilityId: "pelangi-grant-subtype",
      });
      expect(choosers(s)).toEqual(["runner"]);
      const option = optionFor(s, subtype);
      expect(option, `an option for ${subtype}`).toBeDefined();
      s = must(s, { type: "choose_option", optionId: option! });
      expect(breakable(s, `${breaker}-1`)).toEqual(subs);
      for (const subIndex of subs) {
        s = must(s, {
          type: "break_subroutine",
          breakerId: `${breaker}-1`,
          subIndex,
        });
      }
      const clicks = s.runner.clicks;
      s = drive(
        s,
        (x) => engineIdView(x, "runner").run?.phase !== "encounter_ice",
      );
      expect(engineIdView(s, "runner").run?.phase).toBe("movement");
      expect(s.runner.clicks).toBe(clicks);
    });
  }
});
