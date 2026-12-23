/**
 * Labels that name a hidden installed card by where it is (FX-hidden-sweep-2's
 * label rows). Which installed card a choice offers is open information: a
 * facedown Runner card is named by its place in the rig (CR 8.1.4b); only
 * the face is hidden (CR 10.2.2a, 10.2.3a).
 *
 * - A spectator reads the option by its place, not "Hidden".
 * - A rig number is read when the view is built, not kept from when the
 *   choice opened, so it names the card's place now.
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
import { newGame } from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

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

/** Trash each of `cardIds`, so one option names every one of them. */
function trashEach(cardIds: readonly string[]): Effect {
  return {
    op: "seq",
    effects: cardIds.map((cardId) => ({
      op: "do",
      action: { kind: "trash_installed", cardId },
    })),
  } as Effect;
}

/** Two facedown cards in the rig, and how a spectator names each by place. */
function twoFacedownInRig(s: GameState): [string, string] {
  for (const [def, id] of [
    ["corroder", "rig-a"],
    ["gordian-blade", "rig-b"],
  ] as const) {
    putCard(s, def, "runner:installed", { id }).faceup = false;
  }
  return [
    openCardName(s, "rig-a", "spectator"),
    openCardName(s, "rig-b", "spectator"),
  ];
}

describe("an option naming several facedown installed cards is named by every place (CR 8.1.4b, 10.2.3a)", () => {
  it("a spectator reads both places, joined by 'and'", () => {
    const s = newGame({});
    const [a, b] = twoFacedownInRig(s);
    const source = putCard(s, "hunter-seeker", "corp:play-area", { id: "src" });
    openPendingChoose(s, {
      sourceId: source.id,
      chooser: "corp",
      options: [
        {
          id: "both",
          label: "Trash both",
          effect: trashEach(["rig-a", "rig-b"]),
        },
      ],
    });
    expect(labels(s, "spectator")).toEqual([`Choose ${a} and ${b}`]);
  });

  it("an open label that names only one of the places is rebuilt to name both", () => {
    const s = newGame({});
    const [a, b] = twoFacedownInRig(s);
    const source = putCard(s, "hunter-seeker", "corp:play-area", { id: "src" });
    openPendingChoose(s, {
      sourceId: source.id,
      chooser: "corp",
      options: [
        {
          id: "both",
          label: "Trash both",
          openLabel: `Trash ${a}`,
          effect: trashEach(["rig-a", "rig-b"]),
        },
      ],
    });
    expect(labels(s, "spectator")).toEqual([`Choose ${a} and ${b}`]);
  });
});

describe("a choice hidden from the opponent names no place, even for an option that names no card (CR 10.2.2a)", () => {
  it("the Runner reads 'Hidden', not a place and not the open label", () => {
    const s = newGame({});
    putCard(s, "gordian-blade", "runner:installed", {
      id: "rig-down",
    }).faceup = false;
    const source = putCard(s, "hunter-seeker", "corp:play-area", { id: "src" });
    openPendingChoose(s, {
      sourceId: source.id,
      chooser: "corp",
      hiddenFromOpponent: true,
      options: [
        {
          id: "pass",
          label: "Do nothing",
          openLabel: "Do nothing",
          effect: { op: "seq", effects: [] },
        },
      ],
    });
    const view = getPublicView(s, "runner").pendingChoice!;
    expect(view.options.map((o) => o.label)).toEqual(["Hidden"]);
    expect(view.options.map((o) => o.id)).toEqual(["hidden:0"]);
  });
});
