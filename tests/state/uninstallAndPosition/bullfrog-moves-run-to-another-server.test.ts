/**
 * Bullfrog moves itself to another server and the run continues there.
 *
 * Bullfrog: "[subroutine] You and the Runner secretly spend 0[credit],
 * 1[credit] or 2[credit]. Reveal spent credits. If you and the Runner spent
 * a different number of credits and this ice is installed, move this ice to
 * the outermost position protecting another server. (The run continues from
 * this new position.)"
 *
 * - CR 6.2.7d: "If a piece of ice currently being encountered moves to
 *   another position ..., the Runner remains with the encountered ice and
 *   continues the run from that ice's new position." Its example: Bullfrog
 *   moved to Archives, "The Runner is now running on Archives".
 * - CR 6.2.8a: "the server that ice protects becomes the attacked server."
 *
 * The board is reached by legal moves: Priority Requisition in a remote with
 * Bullfrog protecting it, Ice Wall protecting Archives; the Runner installs
 * Corroder and runs Archives, and the Corp rezzes Ice Wall on approach (the
 * run ends there). Next turn the Corp plays Hedge Fund, so Archives holds a
 * card to access. The Runner then runs the remote and the Corp rezzes
 * Bullfrog on approach.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { drive, must } from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";

const PRIO = "priority-requisition-1";
const FROG = "bullfrog-1";
const WALL = "ice-wall-1";
const CORRODER = "corroder-1";
const HEDGE = "hedge-fund-1";

const iceOf = (s: GameState, server: string) =>
  engineIdView(s, "runner")
    .servers.find((x) => x.id === server)
    ?.ice.map((i) => i.id) ?? [];

describe("Bullfrog offers only other servers, and the run continues there (CR 6.2.7d, 6.2.8a)", () => {
  it("bids 0 and 1: the Corp is offered HQ, R&D and Archives (not the remote), picks Archives; Bullfrog is outermost on Archives, the remote has no ice, the Runner next approaches Ice Wall on Archives and the successful run breaches Archives, not the remote", () => {
    let s = newGame({
      hq: ["priority-requisition", "bullfrog", "ice-wall", "hedge-fund"],
      grip: ["corroder"],
    });
    s = corpInstall(s, PRIO, "new");
    const remote = serverOf(s, PRIO);
    s = corpInstall(s, FROG, { ice: remote });
    s = corpInstall(s, WALL, { ice: "archives" });
    s = endTurn(s);
    s = runnerInstall(s, CORRODER);
    s = passRun(startRun(s, "archives", "encounter_ice", 0, { rez: [WALL] }));
    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_gain_credit" });
    s = play(s, HEDGE);
    s = endTurn(s);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toEqual([
      HEDGE,
    ]);

    s = startRun(s, remote, "encounter_ice", 0, { rez: [FROG] });
    s = drive(s, (x) => x.psi !== null);
    s = must(s, { type: "psi_runner_bid", amount: 0 });
    s = must(s, { type: "psi_corp_bid", amount: 1 });

    // Where Bullfrog goes: the Corp's choice, among the other servers.
    expect(s.pendingChoice?.sourceId).toBe(FROG);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    const ids = (s.pendingChoice?.options ?? []).map((o) => o.id);
    expect(ids).toHaveLength(3);
    expect(ids.filter((id) => id.includes(remote))).toEqual([]);
    const to = (server: string) => ids.find((id) => id.endsWith(server));
    expect(anyOrder([to("hq"), to("rd"), to("archives")].map(String))).toEqual(
      anyOrder(ids),
    );
    s = must(s, { type: "choose_option", optionId: to("archives")! });

    expect(iceOf(s, "archives")).toEqual([FROG, WALL]);
    expect(iceOf(s, remote)).toEqual([]);
    expect(engineIdView(s, "runner").run?.attackedServerId).toBe("archives");

    // After the encounter, the next ice the Runner approaches is Ice Wall.
    s = drive(s, (x) => x.run?.phase === "approach_ice");
    const approach = engineIdView(s, "runner").run;
    expect(approach?.attackedServerId).toBe("archives");
    expect(approach?.position).toBe(1);
    expect(iceOf(s, "archives")[1]).toBe(WALL);

    // The Runner breaks Ice Wall's subroutine with Corroder, and the run
    // goes on to the breach.
    s = drive(s, (x) =>
      legalActions(x).some((a) => a.type === "break_subroutine"),
    );
    s = must(s, {
      type: "break_subroutine",
      breakerId: CORRODER,
      subIndex: 0,
    });
    s = drive(s, (x) => Boolean(x.run?.breaching));
    const breach = engineIdView(s, "runner").run;
    expect(breach?.attackedServerId).toBe("archives");
    expect(breach?.successful).toBe(true);
    const access = legalActions(s).find((a) => a.type === "access_card");
    expect(access).toEqual({ type: "access_card", cardId: HEDGE });
    // The card accessed is the one in Archives.
    const accessed = applyAction(s, access!);
    if (!accessed.ok) throw new Error(accessed.error);
    expect(accessed.events.filter((e) => e.kind === "access_card")).toEqual([
      { kind: "access_card", card: HEDGE, from: "corp:archives" },
    ]);
    s = accessed.state;

    s = drive(s, (x) => !x.run);
    expect(engineIdView(s, "runner").self.scoreArea).toEqual([]);
    expect(
      engineIdView(s, "runner")
        .servers.find((x) => x.id === remote)
        ?.root.map((c) => c.id),
    ).toEqual([PRIO]);
  });
});
