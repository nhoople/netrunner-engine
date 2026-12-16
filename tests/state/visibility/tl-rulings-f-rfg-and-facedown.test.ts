/**
 * TL-rulings batch f: what each seat sees of removed-from-game cards and of
 * Runner cards Apocalypse turned facedown, items seen in TL-backfill-6
 * (engine #1229, #1230) and not tested. Expected values come from the CR
 * (v26.03) and the printed card text only.
 */
import { describe, expect, it } from "vitest";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { getPublicView, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";

/** A seat's view without its reveal and look logs, as JSON text. */
function viewText(s: GameState, seat: "corp" | "runner"): string {
  const { reveals: _r, looks: _l, ...rest } = getPublicView(s, seat);
  return JSON.stringify(rest);
}

describe("removed-from-game cards are open information (CR 4.9.6)", () => {
  function jacksonInstalledAndRezzed(): GameState {
    let s = newGame({ hq: ["jackson-howard"] });
    s = corpInstall(s, "jackson-howard-1", "new");
    return rez(s, "jackson-howard-1");
  }

  it("control: rezzed and installed, Jackson Howard is in both seats' views", () => {
    const s = jacksonInstalledAndRezzed();
    expect(viewText(s, "corp")).toContain("Jackson Howard");
    expect(viewText(s, "runner")).toContain("Jackson Howard");
  });

  // TL-rulings finding: after Jackson Howard is removed from the game, neither seat's view shows it anywhere (the view has no removed-from-game zone); any player may look at removed-from-game cards at any time, CR 4.9.6 (filed, cut C)
  it.skip("after Jackson Howard removes itself from the game, both seats still see it (CR 4.9.6; filed, cut C)", () => {
    let s = jacksonInstalledAndRezzed();
    s = act(s, {
      type: "use_paid_ability",
      cardId: "jackson-howard-1",
      abilityId: "jackson-rfg",
    });
    expect(s.cards["jackson-howard-1"]!.zone).toBe("removed-from-game");
    expect(viewText(s, "corp"), "Corp view").toContain("Jackson Howard");
    expect(viewText(s, "runner"), "Runner view").toContain("Jackson Howard");
  });
});

describe("Apocalypse: the Runner's facedown cards have no abilities (CR 8.1.4a)", () => {
  /**
   * Corroder installed; on the Runner's next turn they run HQ, R&D and
   * Archives and play Apocalypse (when `apocalypse`), or spend the clicks
   * gaining credits. The Corp then installs Ice Wall on HQ and the Runner
   * encounters it.
   */
  function encounterIceWallAfter(apocalypse: boolean): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder", "apocalypse"] });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs and the event
    s = runnerInstall(s, "corroder-1");
    s = endTurn(s);
    s = endTurn(s);
    s = toRunnerAction(s);
    if (apocalypse) {
      for (const server of ["hq", "rd", "archives"] as const) {
        s = act(s, { type: "basic_run", serverId: server });
        s = passRun(s);
      }
      s = play(s, "apocalypse-1");
      expect(s.cards["corroder-1"]!.faceup).toBe(false);
    }
    s = endTurn(s);
    s = toCorpAction(s);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  }

  const corroderBreaks = (s: GameState) =>
    legalActions(s).some((a) => JSON.stringify(a).includes("corroder-1"));

  it("control: faceup, Corroder may break Ice Wall's subroutine", () => {
    expect(corroderBreaks(encounterIceWallAfter(false))).toBe(true);
  });

  it("turned facedown by Apocalypse, Corroder offers no break or pump, and the Corp's view does not name it", () => {
    const s = encounterIceWallAfter(true);
    expect(s.cards["corroder-1"]!.faceup).toBe(false);
    expect(corroderBreaks(s)).toBe(false);
    expect(viewText(s, "corp")).not.toContain("Corroder");
  });
});
