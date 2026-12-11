/**
 * No title a seat may not see appears anywhere in its view.
 *
 * Unrezzed ice and an unrezzed asset are facedown installed cards, hidden
 * from the Runner (CR 1.21.1, 10.2.2a); the Runner cannot learn them
 * without a game effect or rule (CR 10.2.2b), and a spectator sees open
 * information only (CR 10.2.3a). The Corp may look at the facedown cards it
 * controls (CR 1.21.2a). An unrezzed ice is passed, not encountered
 * (CR 6.9.2c), so the Runner learns nothing of it as it approaches and
 * passes it.
 *
 * The Corp installs Tollbooth protecting a remote whose root holds PAD
 * Campaign, both left unrezzed, and Ice Wall protecting HQ. The Runner runs
 * HQ, where the Corp rezzes Ice Wall and the Runner encounters it, then
 * runs the remote, approaching and passing Tollbooth, up to the breach
 * before any card is accessed. At every stop from the installs on, the
 * Runner's and a spectator's views, serialized whole, must not hold
 * "Tollbooth", "PAD Campaign", or their definition ids.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { corpInstall, newGame, serverOf } from "../../helpers/game.js";

const HIDDEN = ["Tollbooth", "PAD Campaign", "tollbooth", "pad-campaign"];

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

interface Walk {
  views: Record<Viewer, string[]>;
  steps: string[];
  remote: string;
}

/**
 * From the Corp's first action: the three installs, then play on (credits
 * for spare clicks, every window passed) through two runs as above.
 * Records each viewer's serialized view at every stop.
 */
function playBoard(): Walk {
  const walk: Walk = {
    views: { corp: [], runner: [], spectator: [] },
    steps: [],
    remote: "",
  };
  const record = (x: GameState) => {
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      walk.views[viewer].push(JSON.stringify(getPublicView(x, viewer)));
    }
    walk.steps.push(
      `${x.timingKey}${x.run ? ` ${x.run.attackedServerId} ${x.run.phase}/${x.run.position}` : ""}`,
    );
  };

  let s = newGame({ hq: ["pad-campaign", "tollbooth", "ice-wall"] });
  s = corpInstall(s, "pad-campaign-1", "new");
  record(s);
  const remote = serverOf(s, "pad-campaign-1");
  walk.remote = remote;
  s = corpInstall(s, "tollbooth-1", { ice: remote });
  record(s);
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  record(s);

  const runs: string[] = ["hq", remote];
  for (let i = 0; i < 300; i++) {
    record(s);
    const choice = s.pendingChoice;
    if (choice) {
      if (choice.options.length !== 1) {
        throw new Error(
          `a choice opened at ${s.timingKey}: ${choice.options.map((o) => o.id).join(", ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId: choice.options[0]!.id });
      continue;
    }
    const legal = legalActions(s);
    // Stop at the breach of the remote, before any card is accessed.
    if (
      s.run?.attackedServerId === remote &&
      legal.some((a) => a.type === "access_card")
    ) {
      return walk;
    }
    const run =
      s.activeSide === "runner" && !s.run && s.timingKey === "runner.takeAction"
        ? legal.find((a) => a.type === "basic_run" && a.serverId === runs[0])
        : undefined;
    if (run) runs.shift();
    const next =
      run ??
      legal.find((a) => a.type === "rez_ice" && a.cardId === "ice-wall-1") ??
      legal.find((a) => a.type === "accept_end_the_run") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
  }
  throw new Error("the breach of the remote was not reached");
}

describe("the titles of facedown installed cards are in no view but the Corp's (CR 10.2.2a, 10.2.3a)", () => {
  it("the walk reaches an encounter with Ice Wall, the approach to Tollbooth and the breach of the remote", () => {
    const walk = playBoard();
    expect(walk.steps.some((x) => x.endsWith(" hq encounter_ice/0"))).toBe(
      true,
    );
    expect(
      walk.steps.some((x) => x.endsWith(` ${walk.remote} approach_ice/0`)),
    ).toBe(true);
    expect(
      walk.steps.some((x) => x.endsWith(` ${walk.remote} success/null`)),
    ).toBe(true);
    expect(walk.views.runner.some((v) => v.includes("Ice Wall"))).toBe(true);
  });

  it("the Runner's view holds no title or definition id of the facedown Tollbooth or PAD Campaign at any stop (CR 10.2.2a)", () => {
    const walk = playBoard();
    walk.views.runner.forEach((view, i) => {
      for (const hidden of HIDDEN) {
        expect(view.includes(hidden), `${hidden} at ${walk.steps[i]}`).toBe(
          false,
        );
      }
    });
  });

  it("a spectator's view holds no title or definition id of the facedown Tollbooth or PAD Campaign at any stop (CR 10.2.3a)", () => {
    const walk = playBoard();
    walk.views.spectator.forEach((view, i) => {
      for (const hidden of HIDDEN) {
        expect(view.includes(hidden), `${hidden} at ${walk.steps[i]}`).toBe(
          false,
        );
      }
    });
  });

  it("control: the Corp's view names Tollbooth and PAD Campaign (CR 1.21.2a)", () => {
    const walk = playBoard();
    const last = walk.views.corp[walk.views.corp.length - 1]!;
    expect(last).toContain("Tollbooth");
    expect(last).toContain("PAD Campaign");
  });
});
