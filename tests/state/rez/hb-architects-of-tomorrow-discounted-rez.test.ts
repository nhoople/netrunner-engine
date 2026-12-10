/**
 * A2 (TL-backfill-1, area 7): Haas-Bioroid: Architects of Tomorrow, "The
 * first time each turn the Runner passes a rezzed piece of bioroid ice, you
 * may rez 1 bioroid card, paying 4[credit] less."
 *
 * - The rez is a real rez (CR 8.1.2d, 8.1.2e): the Corp pays the rez cost
 *   lowered by 4, and a lowered cost below 0 is 0 (CR 1.16.2a).
 * - Other rez cost effects still apply: Hernando Cortez's additional cost
 *   is paid with it (CR 1.16.10, 1.16.10b).
 * - "Bioroid card" is not only ice: a bioroid asset can be rezzed.
 * - Only the first pass each turn offers it ("The first time each turn").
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
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HB = "haas-bioroid-architects-of-tomorrow";

function step(s: GameState, action: Action): GameState {
  expect(
    legalActions(s).some((a) => JSON.stringify(a) === JSON.stringify(action)),
    `${JSON.stringify(action)} listed at ${s.timingKey}`,
  ).toBe(true);
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/** A choice opened by the Corp identity, if one is open. */
function identityChoice(s: GameState) {
  const choice = s.pendingChoice;
  if (!choice) return undefined;
  const source = s.cards[choice.sourceId ?? ""];
  return source?.defId === HB ? choice : undefined;
}

/**
 * From the Runner's action, run on HQ and walk the run: the Corp rezzes
 * each ice in `rezOnApproach` when it may, the Runner breaks nothing and
 * lets subroutines resolve. Returns at the first choice the identity opens,
 * or when the run reaches its Success Phase or ends. `answer` answers each
 * identity choice it meets (return undefined to stop there instead).
 */
function runHq(
  s: GameState,
  rezOnApproach: readonly string[],
  answer: (s: GameState, optionIds: string[]) => string | undefined,
): { s: GameState; offers: number } {
  let offers = 0;
  s = step(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 200; i++) {
    // Stop once every ice is passed: at the Success Phase or after it.
    if (!s.run || s.run.phase === "success" || s.run.breaching) {
      return { s, offers };
    }
    const choice = identityChoice(s);
    if (choice) {
      offers += 1;
      const optionId = answer(
        s,
        choice.options.map((o) => o.id),
      );
      if (optionId === undefined) return { s, offers };
      s = step(s, { type: "choose_option", optionId });
      continue;
    }
    // Fairchild 1.0's subroutine: the Runner pays 1 credit rather than
    // trash an installed card (Hernando Cortez).
    const pay = s.pendingChoice?.options.find((o) => o.id === "pay");
    if (s.pendingChoice?.chooser === "runner" && pay) {
      s = step(s, { type: "choose_option", optionId: pay.id });
      continue;
    }
    if (s.pendingChoice) {
      throw new Error(
        `an unexpected choice from ${s.pendingChoice.sourceId} at ${s.timingKey} ${JSON.stringify(s.pendingChoice.options.map((o) => [o.id, o.label]))}`,
      );
    }
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "rez_ice" && rezOnApproach.includes(a.cardId),
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = step(s, next);
  }
  throw new Error("the run did not finish");
}

/** The option that rezzes `cardId`, among the identity's options. */
function rezOption(ids: string[], cardId: string): string | undefined {
  return ids.find((id) => id.includes(cardId));
}

/** The option that declines the rez: the one that names no card. */
function declineOption(s: GameState, ids: string[]): string {
  const cardIds = Object.keys(s.cards);
  const rest = ids.filter((id) => !cardIds.some((c) => id.includes(c)));
  expect(rest, `one decline option among ${ids.join(", ")}`).toHaveLength(1);
  return rest[0]!;
}

/**
 * Fairchild 1.0 (bioroid ice, rez 1) unrezzed on HQ; Ichi 1.0 (bioroid ice,
 * rez 5) and Bioroid Work Crew (bioroid asset, rez 2) unrezzed in remotes.
 * Plays to the Runner's first action.
 */
function board(grip: readonly string[] = []): GameState {
  let s = newGame({
    hq: ["fairchild-1-0", "ichi-1-0", "bioroid-work-crew"],
    grip,
    corpIdentity: HB,
  });
  s = corpInstall(s, "fairchild-1-0-1", { ice: "hq" });
  s = corpInstall(s, "ichi-1-0-1", "new");
  s = corpInstall(s, "bioroid-work-crew-1", "new");
  return toRunnerAction(endTurn(s));
}

describe("Haas-Bioroid: Architects of Tomorrow rezzes a bioroid card paying 4 less (CR 8.1.2e, 1.16.2a)", () => {
  it("passing rezzed bioroid ice offers the rez of the installed bioroid ice and asset", () => {
    const { s, offers } = runHq(board(), ["fairchild-1-0-1"], () => undefined);
    expect(offers).toBe(1);
    const ids = identityChoice(s)!.options.map((o) => o.id);
    expect(rezOption(ids, "ichi-1-0-1")).toBeDefined();
    expect(rezOption(ids, "bioroid-work-crew-1")).toBeDefined();
  });

  it("rezzing Ichi 1.0 (rez cost 5) this way costs the Corp 1 credit", () => {
    const at = runHq(board(), ["fairchild-1-0-1"], () => undefined).s;
    const before = snapshot(at);
    const ids = identityChoice(at)!.options.map((o) => o.id);
    const after = step(at, {
      type: "choose_option",
      optionId: rezOption(ids, "ichi-1-0-1")!,
    });
    expectStateDelta(before, after, {
      "corp.credits": -1,
      "cards.ichi-1-0-1.rezzed": { to: true },
    });
  });

  it("rezzing the bioroid asset Bioroid Work Crew (rez cost 2) costs 0: the cost does not go below 0", () => {
    const at = runHq(board(), ["fairchild-1-0-1"], () => undefined).s;
    const before = snapshot(at);
    const ids = identityChoice(at)!.options.map((o) => o.id);
    const after = step(at, {
      type: "choose_option",
      optionId: rezOption(ids, "bioroid-work-crew-1")!,
    });
    expectStateDelta(before, after, {
      "cards.bioroid-work-crew-1.rezzed": { to: true },
    });
    expect(after.corp.credits).toBe(before.corp.credits);
  });
});

describe("Haas-Bioroid: Architects of Tomorrow's rez pays other rez costs too (CR 1.16.10, 1.16.10b)", () => {
  it("with Hernando Cortez installed and the Corp on 10 or more credits, Ichi 1.0 costs 1 plus 3 (its subroutines)", () => {
    let s = board(["hernando-cortez"]);
    s = runnerInstall(s, "hernando-cortez-1");
    // Set during setup: Cortez's condition needs the Corp on at least 10
    // credits; how the Corp got them is not what the test is about.
    s.corp.credits = 20;
    const at = runHq(s, ["fairchild-1-0-1"], () => undefined).s;
    expect(at.corp.credits).toBeGreaterThanOrEqual(10);
    const before = snapshot(at);
    const ids = identityChoice(at)!.options.map((o) => o.id);
    const after = step(at, {
      type: "choose_option",
      optionId: rezOption(ids, "ichi-1-0-1")!,
    });
    // Rez cost 5 − 4 = 1, plus Cortez's 3 credits for Ichi's 3 subroutines.
    expectStateDelta(before, after, {
      "corp.credits": -4,
      "cards.ichi-1-0-1.rezzed": { to: true },
    });
  });
});

/**
 * Two Fairchild 1.0 on HQ and Ichi 1.0 in a remote, all unrezzed; plays to
 * the Runner's first action.
 */
function twoIceBoard(): GameState {
  let s = newGame({
    hq: ["fairchild-1-0", "fairchild-1-0", "ichi-1-0"],
    corpIdentity: HB,
  });
  s = corpInstall(s, "fairchild-1-0-1", { ice: "hq" });
  s = corpInstall(s, "fairchild-1-0-2", { ice: "hq" });
  s = corpInstall(s, "ichi-1-0-1", "new");
  return toRunnerAction(endTurn(s));
}

describe("Haas-Bioroid: Architects of Tomorrow triggers only on the first pass each turn (CR 9.3.2b)", () => {
  it("declining at the first pass, the second bioroid ice passed in the turn offers nothing", () => {
    const { s, offers } = runHq(
      twoIceBoard(),
      ["fairchild-1-0-1", "fairchild-1-0-2"],
      (at, ids) => declineOption(at, ids),
    );
    // Both ice were passed and the run reached its Success Phase.
    expect(s.run?.phase).toBe("success");
    expect(s.cards["fairchild-1-0-1"]!.rezzed).toBe(true);
    expect(s.cards["fairchild-1-0-2"]!.rezzed).toBe(true);
    // Control: the first pass offered the rez. The bug: a second offer.
    expect(offers).toBe(1);
  });

  it("rezzing at the first pass, the second bioroid ice passed in the turn offers nothing", () => {
    const { s, offers } = runHq(
      twoIceBoard(),
      ["fairchild-1-0-1", "fairchild-1-0-2"],
      (at, ids) => rezOption(ids, "ichi-1-0-1") ?? declineOption(at, ids),
    );
    expect(s.run?.phase).toBe("success");
    expect(s.cards["ichi-1-0-1"]!.rezzed).toBe(true);
    expect(offers).toBe(1);
  });
});
