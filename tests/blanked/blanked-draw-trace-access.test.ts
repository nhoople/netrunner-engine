/**
 * Blanked Laguna Velasco District, Rutherford Grid and Flagship no longer
 * change the Runner's draw, trace strength, or a run's success and access
 * (CR 9.12.1d). Each test sets the game up by legal actions
 * (tests/helpers/game.ts), fires the real event with the card as printed and
 * then blanked (`unblankedThenBlanked`), and checks what a player sees: the
 * cards drawn, whether the run goes on, credits, the cards the Runner may
 * still access.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Pass every window with `act` until `stop` holds or a choice opens. */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let step = 0; step < 100; step++) {
    if (stop(s) || s.pendingChoice) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) throw new Error(`passUntil: stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  throw new Error("passUntil: the stop was not reached");
}

const HQ_RANDOM = "hq:random-card";

/** Whether the Runner may access a (random) card from HQ now. */
const mayAccessFromHq = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "access_card" && a.cardId === HQ_RANDOM,
  );

describe("blanked draw source (CR 9.12.1d)", () => {
  it("Laguna Velasco District: the basic action to draw draws 1 more card, and not once Laguna Velasco District is blank (CR 5.2.7c)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () =>
        runnerInstall(
          endTurn(newGame({ grip: ["laguna-velasco-district"] })),
          "laguna-velasco-district-1",
        ),
      "laguna-velasco-district-1",
      (s) => act(s, { type: "basic_draw" }),
    );
    expect(unblanked.after.runner.hand).toHaveLength(
      unblanked.before.runner.hand.length + 2,
    );
    expect(blanked.after.runner.hand).toHaveLength(
      blanked.before.runner.hand.length + 1,
    );
  });
});

describe("blanked trace source (CR 9.12.1d)", () => {
  it("Rutherford Grid: the base trace strength of a trace during a run on its server is increased by 2, and not once Rutherford Grid is blank (CR 10.8.1)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["rutherford-grid", "caduceus"],
          grip: ["access-to-globalsec", "access-to-globalsec"],
        });
        s = corpInstall(s, "rutherford-grid-1", { root: "hq" });
        s = rez(s, "rutherford-grid-1");
        s = corpInstall(s, "caduceus-1", { ice: "hq" });
        s = endTurn(s);
        // Access to Globalsec: "+1[link]". The Runner has 2[link].
        s = runnerInstall(s, "access-to-globalsec-1");
        s = runnerInstall(s, "access-to-globalsec-2");
        return startRun(s, "hq", "encounter_ice", 0, {
          rez: ["caduceus-1"],
        });
      },
      "rutherford-grid-1",
      // Caduceus: "Trace[2]. If successful, end the run." Nobody spends
      // credits on the trace: strength 2 + 2 beats 2[link]; 2 does not
      // (CR 10.8.4).
      (s) =>
        passUntil(s, (t) => t.run === null || t.run.phase !== "encounter_ice"),
    );
    expect(unblanked.after.run).toBeNull();
    expect(blanked.after.run).not.toBeNull();
    expect(blanked.after.run!.attackedServerId).toBe("hq");
  });
});

describe("blanked Flagship (CR 9.12.1d)", () => {
  /**
   * Flagship in the root of HQ, rezzed; the Runner installs Desperado and
   * HQ Interface. HQ holds 3 cards.
   */
  function flagshipOnHq(): GameState {
    let s = newGame({
      hq: ["flagship", "hedge-fund", "hedge-fund"],
      grip: ["desperado", "hq-interface"],
    });
    s = corpInstall(s, "flagship-1", { root: "hq" });
    s = rez(s, "flagship-1");
    s = endTurn(s);
    // The Runner's credits are set: how they got them is not what this
    // test is about. Desperado costs 3, HQ Interface 4.
    s.runner.credits = 10;
    s = runnerInstall(s, "desperado-1");
    return runnerInstall(s, "hq-interface-1");
  }

  it("Flagship: a run on its server cannot be declared successful, and can once Flagship is blank (CR 6.9.5a)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      flagshipOnHq,
      "flagship-1",
      // Desperado: "Gain 1[credit] whenever you make a successful run."
      (s) => toRunnerAction(startRun(s, "hq", "breach", null)),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits + 1,
    );
  });

  it("Flagship: during a run on its server the Runner cannot access more than 1 card other than Flagship, and can once Flagship is blank (CR 7.4.2)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => startRun(flagshipOnHq(), "hq", "breach", null),
      "flagship-1",
      // HQ Interface: "Whenever you breach HQ, access 1 additional card."
      // The Runner accesses one random card from HQ, a Hedge Fund or the
      // Corp's own card, and finishes accessing it.
      (s) => {
        expect(mayAccessFromHq(s)).toBe(true);
        s = act(s, { type: "access_card", cardId: HQ_RANDOM });
        return passUntil(
          s,
          (t) =>
            !legalActions(t).some((a) => a.type === "finish_access") &&
            t.timingKey === "breach.awaitAccess",
        );
      },
    );
    expect(mayAccessFromHq(unblanked.after)).toBe(false);
    expect(mayAccessFromHq(blanked.after)).toBe(true);
  });
});
