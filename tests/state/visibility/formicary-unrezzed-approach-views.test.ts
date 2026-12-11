/**
 * Formicary: "Whenever the Runner approaches a server, you may rez this ice.
 * If you do, move this ice to the innermost position protecting the
 * approached server. The Runner moves to this ice and encounters it."
 *
 * The ability works while Formicary is unrezzed, so it is facedown and
 * hidden from the Runner (CR 1.21.1, 10.2.2a) when it comes into play. The
 * Runner may not learn that a facedown ice is a Formicary without a game
 * effect or rule (CR 10.2.2b), and a spectator sees open information only
 * (CR 10.2.3a). So while the Corp passes up the rez, the run's steps and
 * every view but the Corp's are the same as when that facedown ice is
 * another unrezzed ice (Ice Wall here).
 *
 * The second describe covers a pending ability from a facedown installed
 * Corp card: Formicary's "Whenever the Runner approaches a server" is a
 * conditional ability (CR 9.6.1, 9.6.2) whose source the Runner may not
 * see, so nothing of it may reach the Runner's view: no entry and no marker
 * (CR 10.2.2a).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

/**
 * `ice-x` (Formicary or Ice Wall) protects HQ, installed unrezzed by the
 * Corp's install action; play goes on to the Runner's first action.
 */
function boardWith(iceDefId: "formicary" | "ice-wall"): GameState {
  let s = newGame();
  putCard(s, iceDefId, "corp:hq", { id: "ice-x" });
  s = corpInstall(s, "ice-x", { ice: "hq" });
  return toRunnerAction(endTurn(s));
}

/**
 * The next passive step of a run nobody acts in: the Runner breaches when
 * the only option is to breach, accesses what the breach offers, does not
 * jack out, and both players pass every window (the Corp does not use
 * Formicary).
 */
function passiveRunStep(s: GameState): Action {
  const choice = s.pendingChoice;
  if (choice) {
    if (choice.options.length === 1) {
      return { type: "choose_option", optionId: choice.options[0]!.id };
    }
    throw new Error(
      `a choice opened at ${s.timingKey}: ${choice.options.map((o) => o.id).join(", ")}`,
    );
  }
  const legal = legalActions(s);
  const next =
    legal.find((a) => a.type === "access_card") ??
    legal.find((a) => a.type === "finish_access") ??
    legal.find((a) => a.type === "finish_breach") ??
    legal.find((a) => a.type === "continue_run") ??
    legal.find((a) => a.type === "pass_window");
  if (!next) throw new Error(`no passive step at ${s.timingKey}`);
  return next;
}

interface Walk {
  /** The viewer's view at each stop, from the Runner's action before the run to the run's end. */
  views: Record<Viewer, unknown[]>;
  /** The timing step at each stop. */
  steps: string[];
  /** The state at the first stop in the approach to the server (CR 6.9.4). */
  atServerApproach: GameState | null;
}

/** Run on R&D (no ice) from the Runner's action and record every seat's view at each stop. */
function walkRunOnRd(s: GameState): Walk {
  const walk: Walk = {
    views: { corp: [], runner: [], spectator: [] },
    steps: [],
    atServerApproach: null,
  };
  const record = (x: GameState) => {
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      walk.views[viewer].push(getPublicView(x, viewer));
    }
    walk.steps.push(x.timingKey);
    if (!walk.atServerApproach && x.timingKey === "run.approachServerPaw") {
      walk.atServerApproach = x;
    }
  };
  record(s);
  s = step(s, { type: "basic_run", serverId: "rd" });
  for (let i = 0; i < 100 && s.run; i++) {
    record(s);
    s = step(s, passiveRunStep(s));
  }
  if (s.run) throw new Error("the run did not end");
  record(s);
  return walk;
}

describe("Formicary while unrezzed: the Runner and a spectator cannot tell it from another facedown ice (CR 10.2.2a, 10.2.2b)", () => {
  it("the run's steps are the same whether the facedown ice is Formicary or Ice Wall, and pass the approach to the server", () => {
    const formicary = walkRunOnRd(boardWith("formicary"));
    const iceWall = walkRunOnRd(boardWith("ice-wall"));
    expect(formicary.atServerApproach).not.toBeNull();
    expect(formicary.steps).toEqual(iceWall.steps);
  });

  it("the Runner's view is the same at every stop of the run whether the facedown ice is Formicary or Ice Wall (CR 10.2.2a)", () => {
    const formicary = walkRunOnRd(boardWith("formicary"));
    const iceWall = walkRunOnRd(boardWith("ice-wall"));
    expect(formicary.views.runner.length).toBeGreaterThan(2);
    expect(formicary.views.runner).toEqual(iceWall.views.runner);
  });

  it("a spectator's view is the same at every stop of the run whether the facedown ice is Formicary or Ice Wall (CR 10.2.3a)", () => {
    const formicary = walkRunOnRd(boardWith("formicary"));
    const iceWall = walkRunOnRd(boardWith("ice-wall"));
    expect(formicary.views.spectator.length).toBeGreaterThan(2);
    expect(formicary.views.spectator).toEqual(iceWall.views.spectator);
  });

  it("control: the Corp's view differs, since the Corp sees its own facedown ice (CR 1.21.2a)", () => {
    const formicary = walkRunOnRd(boardWith("formicary"));
    const iceWall = walkRunOnRd(boardWith("ice-wall"));
    expect(formicary.views.corp).not.toEqual(iceWall.views.corp);
  });
});

describe("a pending ability from a facedown installed Corp card is not in the Runner's view (CR 9.6.2, 10.2.2a)", () => {
  it("at the approach to a server, the Runner's and a spectator's views carry nothing from the facedown Formicary but its installed slot", () => {
    const formicary = walkRunOnRd(boardWith("formicary"));
    const iceWall = walkRunOnRd(boardWith("ice-wall"));
    const a = formicary.atServerApproach!;
    const b = iceWall.atServerApproach!;
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    for (const viewer of ["runner", "spectator"] as const) {
      const viewA = engineIdView(a, viewer);
      const viewB = engineIdView(b, viewer);
      expect(viewA.pendingAbilities).toEqual(viewB.pendingAbilities);
      expect(viewA.pendingChoice).toEqual(viewB.pendingChoice);
      expect(viewA.reactionStack).toEqual(viewB.reactionStack);
      expect(viewA.priorityStack).toEqual(viewB.priorityStack);
      // Nothing but the server's ice list names the facedown card.
      const { servers: _servers, ...rest } = viewA;
      expect(JSON.stringify(rest)).not.toContain("ice-x");
    }
  });

  it("control: at that point the Corp may use Formicary's ability", () => {
    const a = walkRunOnRd(boardWith("formicary")).atServerApproach!;
    expect(a).not.toBeNull();
    expect(
      legalActions(a).some(
        (x) => x.type === "use_paid_ability" && x.cardId === "ice-x",
      ),
    ).toBe(true);
  });
});
