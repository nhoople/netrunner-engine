/**
 * Labels that name a hidden installed card by where it is (FX-hidden-sweep-2's
 * label rows). Which installed card a choice offers is open information: a
 * facedown Runner card is named by its place in the rig (CR 8.1.4b) and an
 * unrezzed ice by the server it protects and its position (CR 4.6.9a); only
 * the face is hidden (CR 10.2.2a, 10.2.3a).
 *
 * - A spectator reads the option by its place, not "Hidden".
 * - A rig number is read when the view is built, not kept from when the
 *   choice opened, so it names the card's place now.
 * - Slipstream names an unrezzed ice once, by its place.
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
import type { Effect } from "../../../src/effects/ir/effect.js";
import { openPendingChoose } from "../../../src/state/triggers/pendingChoice.js";
import { openCardName } from "../../../src/state/visibility/seatVisibility.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { drive, optionIds } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.9");
});

/** The option labels `viewer` reads for the open choice. */
function labels(s: GameState, viewer: Viewer): string[] {
  return getPublicView(s, viewer).pendingChoice!.options.map((o) => o.label);
}

/**
 * A Corp choice whose one option trashes `cardId`, labelled for the Corp
 * by `openCardName` as the choice opens.
 */
function corpTrashChoice(s: GameState, cardId: string) {
  const source = putCard(s, "hunter-seeker", "corp:play-area", { id: "src" });
  openPendingChoose(s, {
    sourceId: source.id,
    chooser: "corp",
    options: [
      {
        id: `trash:${cardId}`,
        label: `Trash ${openCardName(s, cardId, "corp")}`,
        effect: {
          op: "do",
          action: { kind: "trash_installed", cardId },
        } as Effect,
      },
    ],
  });
}

describe("an option naming a facedown installed card is named by its place for every seat (CR 8.1.4b, 10.2.3a)", () => {
  it("a spectator reads where the facedown card is, not 'Hidden'", () => {
    const s = newGame({});
    putCard(s, "gordian-blade", "runner:installed", {
      id: "rig-down",
    }).faceup = false;
    corpTrashChoice(s, "rig-down");
    expect(labels(s, "corp")).toEqual(["Trash the facedown card in the rig"]);
    const spectator = labels(s, "spectator");
    expect(spectator).not.toContain("Hidden");
    expect(spectator).toEqual(["Choose the facedown card in the rig"]);
    // The face stays hidden from both (CR 10.2.2a).
    for (const viewer of ["corp", "spectator"] as const) {
      expect(labels(s, viewer).join(" ")).not.toContain("Gordian Blade");
    }
  });

  it("the rig number is read when the view is built: after the first facedown card leaves, the second is named by its place now", () => {
    const s = newGame({});
    for (const [def, id] of [
      ["corroder", "rig-a"],
      ["gordian-blade", "rig-b"],
    ] as const) {
      putCard(s, def, "runner:installed", { id }).faceup = false;
    }
    corpTrashChoice(s, "rig-b");
    expect(labels(s, "corp")).toEqual(["Trash facedown card 2 in the rig"]);

    // rig-a leaves the rig while the choice is open.
    setZone(s, "runner:heap", [...s.runner.discardPile, "rig-a"]);
    expect(s.runner.installed).not.toContain("rig-a");
    for (const viewer of ["corp", "spectator"] as const) {
      expect(labels(s, viewer)).toEqual([
        "Choose the facedown card in the rig",
      ]);
    }
  });
});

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
