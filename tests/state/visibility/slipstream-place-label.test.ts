/**
 * Slipstream names an unrezzed ice by where it is (FX-hidden-sweep-2's label
 * rows). Which installed ice a choice offers is open information: an unrezzed
 * ice is named by the server it protects and its position (CR 4.6.9a); only
 * its face is hidden (CR 10.2.2a).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
import type { GameState, Viewer } from "../../../src/index.js";
import { openCardName } from "../../../src/state/visibility/seatVisibility.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { drive, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The option labels `viewer` reads for the open choice. */
function labels(s: GameState, viewer: Viewer): string[] {
  return getPublicView(s, viewer).pendingChoice!.options.map((o) => o.label);
}

describe("Slipstream names an unrezzed ice once, by its place (CR 4.6.9a, 10.2.2a)", () => {
  it("the option to move to R&D's unrezzed innermost ice reads its place, with no raw server id", () => {
    let s = newGame({
      hq: ["ice-wall", "enigma", "quandary"],
      grip: ["slipstream", "corroder", "sure-gamble"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = corpInstall(s, "quandary-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "slipstream-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(
      s,
      (x) => !!x.pendingChoice || !x.run || x.run.phase !== "encounter_ice",
    );
    s = act(s, { type: "choose_option", optionId: "accept" });
    expect(optionIds(s)).toEqual(["slip:enigma-1"]);
    const place = openCardName(s, "enigma-1", "runner");
    expect(place).not.toBe("Enigma");
    expect(labels(s, "runner")).toEqual([`Move to ${place}`]);
    expect(labels(s, "runner")[0]).not.toMatch(/protecting (rd|hq)\b/);
  });
});
