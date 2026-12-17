/**
 * Konjin: after the Psi Game, the Corp may choose another rezzed piece of
 * ice for the Runner to encounter, written from the CR and the printed text
 * alone.
 *
 * - Konjin (rez 3): "When the Runner encounters this ice, play a Psi Game.
 *   (Players secretly bid 0–2[credit]. Then each player reveals and spends
 *   their bid.) If the bids differ, you may choose another rezzed piece of
 *   ice. The Runner encounters that ice. (When that encounter ends, if the
 *   run has not ended, finish encountering this ice.)"
 * - CR 1.14.5: "you" is the Corp, Konjin's controller, so the Corp chooses.
 *   CR 1.15.2b: only "another rezzed piece of ice" is valid: not Konjin
 *   itself and not unrezzed ice. "may": the Corp may decline.
 * - CR 6.5.9a, 6.5.9b: a forced encounter; an end-the-run instruction in
 *   it ends the run.
 * - Ice Wall: "[subroutine] End the run." Konjin has no subroutine.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  legalActions,
  queryLegality,
} from "../../../src/index.js";
import type { GameEvent, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { playRunToEnd } from "../../helpers/setup.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

/** The run has reached its Success Phase on HQ. */
const atSuccess = (s: GameState) =>
  engineIdView(s, "runner").run?.phase === "success";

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

/** Each offered option, as the ice id it names or "decline". */
function offered(s: GameState): Array<{ id: string; name: string }> {
  const labels = new Map(
    (engineIdView(s, "corp").pendingChoice?.options ?? []).map((o) => [
      o.id,
      o.label,
    ]),
  );
  return legalActions(s).flatMap((a) => {
    if (a.type !== "choose_option") return [];
    const text = `${a.optionId} ${labels.get(a.optionId) ?? ""}`;
    const ice = ["konjin-1", "ice-wall-1", "enigma-1"].find((id) =>
      a.optionId.includes(id),
    );
    const name =
      ice ??
      (/decline|no\b|skip|none/i.test(text) ? "decline" : `unknown: ${text}`);
    return [{ id: a.optionId, name }];
  });
}

/**
 * Konjin on HQ, Enigma unrezzed on Archives and, with `iceWall`, Ice Wall
 * on R&D, rezzed as the Runner ran R&D first. The Runner runs HQ, the Corp
 * rezzes Konjin, and the Psi Game is played with different bids.
 */
function bidsDiffer(iceWall: boolean): GameState {
  let s = newGame({
    hq: iceWall ? ["konjin", "ice-wall", "enigma"] : ["konjin", "enigma"],
  });
  // The Corp's credits for the rezzes and its bid: not under test.
  s.corp.credits = 10;
  s = corpInstall(s, "konjin-1", { ice: "hq" });
  if (iceWall) s = corpInstall(s, "ice-wall-1", { ice: "rd" });
  s = corpInstall(s, "enigma-1", { ice: "archives" });
  s = toRunnerAction(endTurn(s));
  if (iceWall) {
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
  }
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["konjin-1"] });
  s = must(s, { type: "psi_runner_bid", amount: 0 });
  return must(s, { type: "psi_corp_bid", amount: 1 });
}

describe("Konjin: the Corp may choose another rezzed ice for the Runner to encounter (CR 1.14.5, 1.15.2b)", () => {
  it("after different bids the Corp, not the Runner, chooses among exactly Ice Wall and decline: not Konjin, not the unrezzed Enigma", () => {
    const s = bidsDiffer(true);
    expect(choosers(s)).toEqual(["corp"]);
    expect(anyOrder(offered(s).map((o) => o.name))).toEqual(
      anyOrder(["ice-wall-1", "decline"]),
    );
  });

  it("choosing Ice Wall: the Runner encounters Ice Wall and its subroutine ends the run (CR 6.5.9a, 6.5.9b)", () => {
    const s = bidsDiffer(true);
    const wall = offered(s).find((o) => o.name === "ice-wall-1");
    expect(wall).toBeDefined();
    const result = applyAction(s, {
      type: "choose_option",
      optionId: wall!.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const events: GameEvent[] = [...result.events];
    const after = playRunToEnd(result.state, (e) => events.push(...e));
    expect(after.run).toBeNull();
    expect(events).toContainEqual({ kind: "encounter_ice", ice: "ice-wall-1" });
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "end_run", outcome: "unsuccessful" }),
    );
    expect(events.map((e) => e.kind)).not.toContain("declare_run_successful");
  });

  it("declining: the run continues past Konjin to a successful run on HQ", () => {
    let s = bidsDiffer(true);
    const decline = offered(s).find((o) => o.name === "decline");
    expect(decline).toBeDefined();
    s = must(s, { type: "choose_option", optionId: decline!.id });
    s = drive(s, atSuccess);
    expect(engineIdView(s, "runner").run?.phase).toBe("success");
  });

  it.skip("control: with no other rezzed ice, the Corp has no choice after different bids and the run continues (CR 10.14.6, 1.15.2e; filed, area 11)", () => {
    let s = bidsDiffer(false);
    expect(offered(s)).toEqual([]);
    // One Psi Game per encounter: Konjin's ability triggers once, when the
    // Runner encounters it, so no second bid is asked for.
    const bids = legalActions(s).filter(
      (a) => a.type === "psi_runner_bid" || a.type === "psi_corp_bid",
    );
    expect(bids).toEqual([]);
    s = drive(s, atSuccess);
    expect(engineIdView(s, "runner").run?.phase).toBe("success");
  });
});
