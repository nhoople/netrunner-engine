/**
 * A strength boost on an icebreaker whose Gamedragon Pro or Gebrselassie
 * leaves during the encounter goes back to its own duration (CR 9.9.9a),
 * played over a run past two pieces of ice.
 */
import { expect, it } from "vitest";
import { breakerStrength } from "../../../src/effects/continuous/iceStrength.js";
import {
  createInitialState,
  evalEffect,
  fx,
  type GameState,
} from "../../../src/index.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import {
  hostCard,
  playToRunnerAction,
  putCard,
  setZone,
  startRunAt,
} from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";

/**
 * Corroder (strength 2) gets +2 strength for `duration` while it encounters
 * the outer ice, and the card hosted on it is trashed in that encounter.
 */
function boostThenHostedCardLeaves(
  hosted: "gamedragon-pro" | "gebrselassie",
  duration: "encounter" | "run",
): GameState {
  let s = playToRunnerAction(createInitialState());
  // Enough cards to survive both pieces of ice.
  for (let i = 0; i < 6; i++) putCard(s, "sure-gamble", "runner:grip");
  putCard(s, "neural-katana", "server:hq:ice", { id: "outer" });
  putCard(s, "neural-katana", "server:hq:ice", { id: "inner" });
  setZone(s, "server:hq:ice", ["outer", "inner"]);
  putCard(s, "corroder", "runner:installed", { id: "corroder-1" });
  hostCard(s, hosted, "corroder-1", { id: "hosted-1", installed: true });
  s = startRunAt(s, "hq", "encounter_ice", 0, { rez: ["outer", "inner"] });
  expect(
    evalEffect(
      { state: s, sourceId: "corroder-1" },
      fx.do({ kind: "pump_strength", amount: 2, duration }),
    ).ok,
  ).toBe(true);
  trashCard(s, "hosted-1", { by: null });
  expect(s.run!.encounter!.iceId).toBe("outer");
  expect(breakerStrength(s, "corroder-1"), "this encounter").toBe(4);
  return s;
}

const toInnerIce = (s: GameState): GameState =>
  walk(s, (x) => x.run?.encounter?.iceId === "inner", { rez: ["inner"] });

it.each(["gamedragon-pro", "gebrselassie"] as const)(
  "a boost for the encounter is gone in the next encounter once %s has left",
  (hosted) => {
    const s = toInnerIce(boostThenHostedCardLeaves(hosted, "encounter"));
    expect(breakerStrength(s, "corroder-1")).toBe(2);
  },
);

it("a boost for the run, once Gebrselassie has left, lasts for the run and no longer", () => {
  let s = toInnerIce(boostThenHostedCardLeaves("gebrselassie", "run"));
  expect(breakerStrength(s, "corroder-1"), "the next encounter").toBe(4);
  s = walk(s, (x) => !x.run);
  expect(breakerStrength(s, "corroder-1"), "after the run").toBe(2);
});
