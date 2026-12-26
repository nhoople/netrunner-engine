/**
 * Cold Read: when its run ends, the Runner trashes 1 installed program they
 * used during that run, and that trash cannot be prevented. Written from the
 * CR and the printed text alone.
 *
 * Cold Read: "Place 4[credit] on this event, then run any server. You can
 * spend hosted credits during that run. When that run ends, trash 1
 * installed program you used during that run. Trashing a program this way
 * cannot be prevented."
 *
 * - CR 1.15.2, 1.15.2b: the player resolving the instruction (the Runner,
 *   whose event it is) chooses, and only valid targets: installed programs
 *   used during that run.
 * - CR 1.15.2e: with fewer valid targets than asked for, as many as possible.
 * - CR 9.3.3g: "Stipulations that an effect or part of an effect cannot be
 *   prevented are restrictions." Sacrificial Construct ("Prevent a player
 *   from trashing 1 installed program or piece of hardware") is not offered.
 * - CR 1.19.1: a trashed card goes to its owner's heap.
 *
 * The ice is in a remote server, so Datasucker ("Whenever you make a
 * successful run on a central server ...") does nothing on these runs.
 */
import { describe, expect, it } from "vitest";
import { legalActions, queryLegality } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
  actFromCards,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";

const PROGRAMS = ["corroder-1", "gordian-blade-1", "datasucker-1"];

/** The cards among `ids` that `side` may choose now. */
function offered(s: GameState, side: Side, ids: readonly string[]): string[] {
  const legal = queryLegality(s).legal.filter((e) => e.actor === side);
  return ids.filter((id) =>
    legal.some(
      ({ action: a }) =>
        (a.type === "choose_option" && a.optionId.includes(id)) ||
        (a.type === "choose_trash_program" && a.cardId === id),
    ),
  );
}

/** `side` chooses `id` among the offered cards. */
function choose(s: GameState, side: Side, id: string): GameState {
  const entry = queryLegality(s).legal.find(
    ({ actor, action: a }) =>
      actor === side &&
      ((a.type === "choose_option" && a.optionId.includes(id)) ||
        (a.type === "choose_trash_program" && a.cardId === id)),
  );
  if (!entry) throw new Error(`${side} is not offered ${id}`);
  return act(s, entry.action);
}

/** A legal action that names Sacrificial Construct or accepts a pending trash. */
function preventionOffered(s: GameState): Action[] {
  return legalActions(s).filter(
    (a) =>
      a.type === "accept_installed_trash" ||
      ("cardId" in a && a.cardId === "sacrificial-construct-1"),
  );
}

/**
 * Corp turn 1 installs `ice` (outermost last) in one new remote; the
 * Runner installs `rig` on turn 1. Returns at the Runner's next action with
 * the remote's id. The Runner's credits are set: what they paid with is
 * not what these tests are about.
 */
function board(
  ice: readonly string[],
  rig: readonly string[],
): { s: GameState; remote: ServerId | undefined } {
  let s = newGame({
    hq: ice.map((id) => id.replace(/-1$/, "")),
    grip: [...rig.map((id) => id.replace(/-1$/, "")), "cold-read"],
  });
  let remote: ServerId | undefined;
  for (const id of ice) {
    s = corpInstall(s, id, remote ? { ice: remote } : "new");
    remote = serverOf(s, id);
  }
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 15;
  for (const id of rig) s = runnerInstall(s, id);
  return { s, remote };
}

/**
 * Play Cold Read on `server`; the Corp rezzes each ice as it is approached
 * and the Runner breaks every subroutine of each with the breaker named for
 * it. Stops when the run ends or a choice opens.
 */
function coldRead(
  s: GameState,
  server: ServerId,
  breaks: readonly { ice: string; breaker: string; subs: number }[],
): GameState {
  s = act(s, { type: "play_event", cardId: "cold-read-1", serverId: server });
  for (const { ice, breaker, subs } of breaks) {
    s = drive(s, (x) =>
      legalActions(x).some((a) => a.type === "rez_ice" && a.cardId === ice),
    );
    s = rez(s, ice);
    s = drive(s, (x) => x.run?.phase === "encounter_ice");
    for (let i = 0; i < subs; i++) {
      s = actFromCards(s, {
        type: "break_subroutine",
        breakerId: breaker,
        subIndex: i,
      });
    }
  }
  return drive(s, (x) => !x.run);
}

describe("Cold Read trashes 1 program used during its run, and the trash cannot be prevented (CR 1.15.2b, 9.3.3g)", () => {
  it("with Corroder and Gordian Blade used and Datasucker not, the Runner is offered only those two, picks Gordian Blade and it is trashed (CR 1.15.2b, 1.19.1)", () => {
    const { s: ready, remote } = board(["ice-wall-1", "enigma-1"], PROGRAMS);
    let s = coldRead(ready, remote!, [
      { ice: "enigma-1", breaker: "gordian-blade-1", subs: 2 },
      { ice: "ice-wall-1", breaker: "corroder-1", subs: 1 },
    ]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(offered(s, "runner", PROGRAMS))).toEqual(
      anyOrder(["corroder-1", "gordian-blade-1"]),
    );
    expect(s.pendingChoice?.options).toHaveLength(2);
    expect(offered(s, "corp", PROGRAMS)).toEqual([]);
    s = choose(s, "runner", "gordian-blade-1");
    s = drive(s, (x) => !x.run);

    expect(s.pendingChoice).toBeNull();
    expect(s.cards["gordian-blade-1"]!.zone).toBe("runner:heap");
    expect(s.runner.discardPile).toContain("gordian-blade-1");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "datasucker-1"]),
    );
  });

  it("with only Corroder used, Corroder is trashed with no choice offered (CR 1.15.2e)", () => {
    const { s: ready, remote } = board(["ice-wall-1"], PROGRAMS);
    const s = coldRead(ready, remote!, [
      { ice: "ice-wall-1", breaker: "corroder-1", subs: 1 },
    ]);

    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["gordian-blade-1", "datasucker-1"]),
    );
  });

  it("with Sacrificial Construct installed, no prevention is offered: Corroder is trashed and Sacrificial Construct stays (CR 9.3.3g)", () => {
    const { s: ready, remote } = board(
      ["ice-wall-1"],
      ["corroder-1", "gordian-blade-1", "sacrificial-construct-1"],
    );
    const s = coldRead(ready, remote!, [
      { ice: "ice-wall-1", breaker: "corroder-1", subs: 1 },
    ]);
    // drive stops at any open choice; a prevention offer would stop it too.
    expect(preventionOffered(s)).toEqual([]);
    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["gordian-blade-1", "sacrificial-construct-1"]),
    );
  });

  it("control: a trash that can be prevented (Retribution) offers Sacrificial Construct for the same rig (CR 9.3.3g)", () => {
    let s = newGame({
      hq: ["retribution"],
      grip: ["corroder", "sacrificial-construct"],
    });
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "sacrificial-construct-1");
    s = toCorpAction(endTurn(s));
    // Tagged directly: how the Runner got the tag is not what this is about.
    s.runner.tags = 1;
    s = play(s, "retribution-1");

    expect(
      preventionOffered(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.cardId === "sacrificial-construct-1",
      ),
    ).toBe(true);
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
  });

  it("with no program used during the run, nothing is trashed (CR 1.15.2e)", () => {
    const { s: ready } = board([], ["corroder-1", "gordian-blade-1"]);
    const s = coldRead(ready, "archives", []);

    expect(s.run).toBeNull();
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["corroder-1", "gordian-blade-1"]),
    );
    expect(s.runner.discardPile).toEqual(["cold-read-1"]);
  });
});
