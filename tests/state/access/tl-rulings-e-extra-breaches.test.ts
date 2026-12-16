/**
 * TL-rulings batch e: breaches of a server other than the one attacked.
 * Expected values come from the printed text only (CR 1.2.1):
 *
 * - Divide and Conquer: "Run Archives. If successful, after breaching
 *   Archives, breach HQ, then breach R&D. You cannot access cards in the
 *   root of HQ or R&D during these breaches." (ruling: upgrades in those
 *   roots are not accessed).
 * - Kitsune: "[subroutine] You may choose 1 card in HQ. If you do, the
 *   Runner breaches HQ. During this breach, the Runner cannot access cards
 *   in the root of HQ, and the first card they access must be the chosen
 *   card. When the breach ends, trash this ice."
 * - CR 7.3.4a: breaching HQ accesses 1 random card; CR 7.3.3: breaching R&D
 *   accesses its top card.
 *
 * The Hades Shard part of this item is cut C and not tested here.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { must, walkThrough } from "../../rulings/rulings-helpers.js";

describe("Divide and Conquer breaches Archives, then HQ, then R&D, and accesses nothing in the roots of HQ and R&D (printed text, CR 7.3)", () => {
  it("the Runner accesses the Archives card, then 1 card from HQ, then the top of R&D; neither Red Herrings is accessed", () => {
    let s = newGame({
      hq: ["red-herrings", "red-herrings", "hostile-takeover", "hedge-fund"],
      rd: ["beanstalk-royalties", "project-atlas"],
      grip: ["divide-and-conquer"],
    });
    s = corpInstall(s, "red-herrings-1", { root: "hq" });
    s = corpInstall(s, "red-herrings-2", { root: "rd" });
    s = play(s, "hedge-fund-1");
    s = toRunnerAction(endTurn(s));
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    expect(s.corp.deck[0]).toBe("project-atlas-1");
    const hq = [...s.corp.hand];
    s = act(s, {
      type: "play_event",
      cardId: "divide-and-conquer-1",
      serverId: "archives",
    } as never);
    const { accessed } = walkThrough(s);
    expect(accessed).toHaveLength(3);
    expect(accessed[0]).toBe("hedge-fund-1");
    expect(hq).toContain(accessed[1]);
    expect(accessed[2]).toBe("project-atlas-1");
    expect(accessed).not.toContain("red-herrings-1");
    expect(accessed).not.toContain("red-herrings-2");
  });
});

describe("Kitsune's breach of HQ during a run on R&D: the chosen card first, nothing from the root of HQ, Kitsune trashed after, and the run goes on (printed text, CR 7.3)", () => {
  function kitsuneSub(): GameState {
    let s = newGame({
      hq: ["kitsune", "red-herrings", "hostile-takeover", "hedge-fund"],
      rd: ["beanstalk-royalties", "project-atlas"],
    });
    s = corpInstall(s, "kitsune-1", { ice: "rd" });
    s = corpInstall(s, "red-herrings-1", { root: "hq" });
    s = endTurn(s);
    s = startRun(s, "rd", "approach_ice", 0);
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "rez_ice", cardId: "kitsune-1" } as never);
    return passRun(s);
  }

  it("control: Kitsune's subroutine offers the cards in HQ, among them Hedge Fund", () => {
    const s = kitsuneSub();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain(
      "kitsune:hedge-fund-1",
    );
  });

  it("choosing Hedge Fund: the Runner accesses Hedge Fund from HQ, then the top of R&D; Red Herrings is not accessed and Kitsune ends in Archives", () => {
    let s = kitsuneSub();
    s = act(s, { type: "choose_option", optionId: "kitsune:hedge-fund-1" });
    const walked = walkThrough(s);
    expect(walked.accessed).toEqual(["hedge-fund-1", "project-atlas-1"]);
    expect(walked.state.corp.discardPile).toContain("kitsune-1");
  });
});
