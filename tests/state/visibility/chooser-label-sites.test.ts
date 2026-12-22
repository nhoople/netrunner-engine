/**
 * The other choices whose chooser was shown the name of an installed card
 * hidden from them, which the two-worlds test does not reach (it fires each
 * effect kind once from where its card plays, with no counters and no run):
 * Moon Pool, Helium-3 Deposit, Business As Usual and Amani Senai offer the
 * Corp the Runner's installed cards; Window of Opportunity offers the
 * Runner the unrezzed ice protecting the attacked server.
 *
 * A facedown installed Runner card has no name (CR 8.1.4a), and an
 * unrezzed Corp card's face is hidden from the Runner (CR 10.2.2a); the
 * chooser does not learn either from the choice (CR 10.2.2b). Where the
 * card is stays open (CR 4.6.3, 8.1.4b, 10.2.3a), so every option is kept.
 */
import { describe, expect, it } from "vitest";
import { evalEffect, getPublicView } from "../../../src/index.js";
import type { GameState, Viewer } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { openPendingChoose } from "../../../src/state/triggers/pendingChoice.js";
import { newGame } from "../../helpers/game.js";
import {
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

/** The option labels `viewer`'s own seat view shows for the open choice. */
function ownLabels(s: GameState, viewer: Viewer): string[] {
  const choice = getPublicView(s, viewer).pendingChoice;
  expect(choice?.chooser, "the choice is the viewer's").toBe(viewer);
  expect(choice!.options.length).toBe(s.pendingChoice!.options.length);
  return choice!.options.map((o) => o.label);
}

/** Daily Casts faceup and Gordian Blade facedown in the rig. */
function rig(s: GameState) {
  const faceup = putCard(s, "daily-casts", "runner:installed", {
    id: "rig-up",
  });
  const facedown = putCard(s, "gordian-blade", "runner:installed", {
    id: "rig-down",
  });
  facedown.faceup = false;
  return { faceup, facedown };
}

function fire(
  s: GameState,
  defId: string,
  zone: "corp:play-area" | "corp:score",
  action: object,
) {
  const source = putCard(s, defId, zone, { id: "src" });
  const result = evalEffect({ state: s, sourceId: source.id }, {
    op: "do",
    action,
  } as Effect);
  expect(result.ok).toBe(true);
}

const CORP_CHOOSERS: Array<{
  name: string;
  defId: string;
  zone: "corp:play-area" | "corp:score";
  action: object;
  counter?: "powerCounters" | "virusCounters";
}> = [
  {
    name: "Moon Pool: place 1 advancement counter on an installed card",
    defId: "moon-pool",
    zone: "corp:score",
    action: {
      kind: "resolve_moon_pool",
      trashHqMax: 0,
      revealArchivesMax: 0,
      step: "advance",
      agendasLeft: 1,
    },
  },
  {
    name: "Helium-3 Deposit: place power counters on a card with a power counter",
    defId: "helium-3-deposit",
    zone: "corp:score",
    action: { kind: "helium3_place_up_to_2_power" },
    counter: "powerCounters",
  },
  {
    name: "Business As Usual: remove all virus counters from 1 installed card",
    defId: "business-as-usual",
    zone: "corp:play-area",
    action: { kind: "remove_all_virus_from_one_installed" },
    counter: "virusCounters",
  },
  {
    name: "Amani Senai: add an installed Runner card to the grip",
    defId: "amani-senai",
    zone: "corp:play-area",
    action: { kind: "tdatd_amani_bounce" },
  },
];

describe("a Corp chooser's own options do not name a facedown Runner card (CR 8.1.4a, 10.2.2b)", () => {
  for (const c of CORP_CHOOSERS) {
    it(`${c.name}: the Corp reads Daily Casts and not Gordian Blade, with every option kept`, () => {
      const s = newGame({});
      const { faceup, facedown } = rig(s);
      if (c.counter) {
        faceup[c.counter] = 1;
        facedown[c.counter] = 1;
      }
      fire(s, c.defId, c.zone, c.action);
      const labels = ownLabels(s, "corp").join("\n");
      expect(labels).toContain("Daily Casts");
      expect(labels).not.toContain("Gordian Blade");
      expect(labels).toContain("the facedown card in the rig");
    });
  }
});

describe("a Runner chooser's own options do not name an unrezzed Corp card (CR 10.2.2a, 10.2.2b)", () => {
  it("Window of Opportunity: the Runner reads where each unrezzed ice is, not its title", () => {
    let s = newGame({});
    putCard(s, "enigma", "server:rd:ice", { id: "ice-outer" });
    putCard(s, "ice-wall", "server:rd:ice", { id: "ice-inner" });
    s = playToRunnerAction(s);
    s = startRunAt(s, "rd", "approach_ice", 0);
    const source = putCard(s, "window-of-opportunity", "runner:play-area", {
      id: "src",
    });
    expect(
      evalEffect({ state: s, sourceId: source.id }, {
        op: "do",
        action: { kind: "may_derez_protecting_attacked_ice" },
      } as Effect).ok,
    ).toBe(true);
    const labels = ownLabels(s, "runner").join("\n");
    expect(labels).not.toMatch(/Enigma|Ice Wall/);
    expect(labels).toContain("the unrezzed ice protecting R&D");
  });
});

describe("a label naming a hidden card is rebuilt the same way whatever its title (CR 4.6.3, 10.2.2b)", () => {
  // Whether a title was swapped in place or the label rebuilt used to turn
  // on the hidden title (FX-hidden-sweep-2's `chooserOption` row): now every
  // label that names a hidden card by title is rebuilt from where it is.
  /** Opens a Corp choice with one option, `label`, naming `ids`. */
  function corpChoice(s: GameState, label: string, ids: string[]) {
    const source = putCard(s, "hunter-seeker", "corp:play-area", {
      id: "src",
    });
    openPendingChoose(s, {
      sourceId: source.id,
      chooser: "corp",
      options: [
        {
          id: "only",
          label,
          effect: {
            op: "seq",
            effects: ids.map((cardId) => ({
              op: "do" as const,
              action: { kind: "trash_installed", cardId },
            })),
          } as Effect,
        },
      ],
    });
    return ownLabels(s, "corp")[0]!;
  }

  it("a faceup and a facedown copy named in one label: neither is shown by title, so the faceup name does not mark the facedown one", () => {
    const s = newGame({});
    putCard(s, "corroder", "runner:installed", { id: "rig-up" });
    const down = putCard(s, "corroder", "runner:installed", {
      id: "rig-down",
    });
    down.faceup = false;
    const label = corpChoice(s, "Swap Corroder with Corroder", [
      "rig-up",
      "rig-down",
    ]);
    expect(label).toBe("Choose the facedown card in the rig");
  });

  it("the hidden title inside longer text is not replaced there", () => {
    const s = newGame({});
    const down = putCard(s, "mimic", "runner:installed", { id: "rig-down" });
    down.faceup = false;
    const label = corpChoice(s, "Trash the Mimics", ["rig-down"]);
    expect(label).toBe("Choose the facedown card in the rig");
  });

  it("two facedown cards in the rig are numbered by install order, counting facedown cards only (CR 8.1.4b)", () => {
    const label = (pick: string, title: string) => {
      const s = newGame({});
      putCard(s, "daily-casts", "runner:installed", { id: "rig-up" });
      putCard(s, "gordian-blade", "runner:installed", { id: "rig-a" }).faceup =
        false;
      putCard(s, "corroder", "runner:installed", { id: "rig-b" }).faceup =
        false;
      return corpChoice(s, `Trash ${title}`, [pick]);
    };
    expect(label("rig-a", "Gordian Blade")).toBe(
      "Choose facedown card 1 in the rig",
    );
    expect(label("rig-b", "Corroder")).toBe(
      "Choose facedown card 2 in the rig",
    );
  });

  it("two facedown copies of one title: the label is rebuilt naming each by its place", () => {
    const s = newGame({});
    putCard(s, "corroder", "runner:installed", { id: "rig-a" }).faceup = false;
    putCard(s, "corroder", "runner:installed", { id: "rig-b" }).faceup = false;
    expect(
      corpChoice(s, "Trash Corroder and Corroder", ["rig-a", "rig-b"]),
    ).toBe("Choose facedown card 1 in the rig and facedown card 2 in the rig");
  });

  it("a hidden title at the start of the label: rebuilt the same way", () => {
    const s = newGame({});
    putCard(s, "mimic", "runner:installed", { id: "rig-down" }).faceup = false;
    expect(corpChoice(s, "Mimic: trash it", ["rig-down"])).toBe(
      "Choose the facedown card in the rig",
    );
  });

  it("the one whole mention: rebuilt the same way, not swapped in place", () => {
    const s = newGame({});
    const down = putCard(s, "mimic", "runner:installed", { id: "rig-down" });
    down.faceup = false;
    expect(corpChoice(s, "Trash Mimic now", ["rig-down"])).toBe(
      "Choose the facedown card in the rig",
    );
  });
});
