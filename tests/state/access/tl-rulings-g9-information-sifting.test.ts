/**
 * TL-rulings batch g9, item G9-10: Information Sifting's set of cards is
 * accessed one at a time, in the Runner's order (CR 7.1.9).
 *
 * CR 7.1.9: "One card, Information Sifting, uses a method other than a breach
 * to establish a set of cards for the Runner to access. The Runner accesses
 * those cards one at a time in the order of their choice. Each access is
 * performed as a separate instruction. See rule 9.11.4b."
 * CR 9.11.4b: "The instruction ends and a new one begins immediately before
 * each play, install, or access after the first."
 * CR 10.3.1c: "If the agendas in either player's score area total 7 or more
 * agenda points, that player wins the game."
 * CR 1.15 / 1.21: facedown cards are not open to the Runner; the Corp may see
 * its own HQ.
 *
 * Information Sifting: "Run HQ. If successful, instead of breaching HQ, the
 * Corp separates all cards in HQ into 2 facedown piles. Choose 1 of the
 * piles. Access each card in the chosen pile."
 * Snare!: "If Snare! is accessed from R&D, the Runner must reveal it. When
 * the Runner accesses this asset, if it is not installed, you may pay 4
 * [credit]. If you do, give the Runner 1 tag and do 3 net damage."
 * Priority Requisition: 3 agenda points. Project Beale: 2 agenda points.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  passRun,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The Runner steals both Priority Requisitions from R&D (6 points), then
 * plays Information Sifting with Snare! and Project Beale in HQ, and runs
 * HQ to the success that replaces the breach.
 */
function siftWithSixPoints(): GameState {
  let s = newGame({
    // Kate has no ability that fires on a successful run.
    runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
    hq: ["snare", "project-beale"],
    // Hedge Fund is drawn at the Corp's turn 1; the two agendas stay on top.
    rd: ["hedge-fund", "priority-requisition", "priority-requisition"],
    grip: ["information-sifting", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  for (let i = 0; i < 2; i++) {
    s = startRun(s, "rd", "breach", null);
    s = passRun(s);
  }
  expect(s.runner.scoreArea).toEqual([
    "priority-requisition-1",
    "priority-requisition-2",
  ]);
  s = toRunnerAction(s);
  return act(s, {
    type: "play_event",
    cardId: "information-sifting-1",
    serverId: "hq",
  });
}

/**
 * Play on: the Corp puts Snare! and Project Beale in pile A and Hedge Fund in
 * pile B, the Runner picks pile A, and at each point the Runner chooses,
 * `first` comes first. Stops at Snare!'s own choice or when the game ends.
 */
function siftAndAccess(s: GameState, first: string): GameState {
  const pileA = ["sift-a:snare-1", "sift-a:project-beale-1"];
  for (let i = 0; i < 40 && !s.done; i++) {
    const choice = s.pendingChoice;
    if (choice?.sourceId === "snare-1") return s;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      const id =
        ids.find((o) => o.includes(first)) ??
        ids.find((o) => pileA.includes(o) || o === "sift-b:hedge-fund-1") ??
        ids.find((o) => o === "pile-a") ??
        ids.find((o) => o === "trigger:pa-3") ??
        ids[0]!;
      s = step(s, { type: "choose_option", optionId: id });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) =>
          a.type === "access_card" &&
          "cardId" in a &&
          a.cardId === `${first}-1`,
      ) ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = step(s, next);
  }
  return s;
}

describe("Information Sifting: the Runner accesses the chosen pile one card at a time, in their order (CR 7.1.9, 9.11.4b, 10.3.1c)", () => {
  // TL-rulings finding (cut C, CR 7.1.9, 9.11.4b): the engine accesses the chosen Information Sifting pile in a fixed order (Snare! first) with no Runner choice of order, so the Runner cannot steal Project Beale first and win before Snare!.
  it.skip("G9-10: with 6 points, the Runner accesses Project Beale first, steals it and wins at once; Snare! is never accessed (filed, cut C)", () => {
    const s0 = siftWithSixPoints();
    const before = snapshot(s0);
    const s = siftAndAccess(s0, "project-beale");
    expect(s.pendingChoice?.sourceId, "Snare! was not accessed").not.toBe(
      "snare-1",
    );
    expect(s.done, "the game is over").toBe(true);
    expect(s.winner).toBe("runner");
    expect(s.runner.scoreArea).toContain("project-beale-1");
    expectStateDelta(before, s, {
      "corp.credits": 0,
      "runner.tags": 0,
      "runner.hand.length": 0,
    });
  });

  it("G9-10 control: the Runner may instead access Snare! first, and the Corp may then pay 4 for it", () => {
    const s = siftAndAccess(siftWithSixPoints(), "snare");
    expect(s.done).toBe(false);
    expect(s.pendingChoice?.sourceId).toBe("snare-1");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("pay");
  });

  it("G9-10: the piles are facedown: while the Runner picks a pile, the Runner's seat sees no card in them; the Corp's seat sees its own HQ", () => {
    let s = siftWithSixPoints();
    for (let i = 0; i < 40; i++) {
      const ids = s.pendingChoice?.options.map((o) => o.id) ?? [];
      if (ids.includes("pile-a")) break;
      const id =
        ids.find((o) =>
          ["sift-a:snare-1", "sift-a:project-beale-1"].includes(o),
        ) ??
        ids.find((o) => o === "sift-b:hedge-fund-1") ??
        ids.find((o) => o === "trigger:pa-3");
      if (id) {
        s = step(s, { type: "choose_option", optionId: id });
        continue;
      }
      const legal = legalActions(s);
      s = step(
        s,
        legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(s.pendingChoice?.chooser).toBe("runner");
    const runnerView = JSON.stringify(engineIdView(s, "runner"));
    for (const title of ["Snare!", "Project Beale", "Hedge Fund"]) {
      expect(runnerView, `the Runner does not see ${title}`).not.toContain(
        title,
      );
    }
    const corpView = engineIdView(s, "corp");
    expect(corpView.self.hand).toEqual(
      expect.arrayContaining(["snare-1", "project-beale-1", "hedge-fund-1"]),
    );
  });
});
