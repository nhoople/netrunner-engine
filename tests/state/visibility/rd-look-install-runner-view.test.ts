/**
 * What the Runner sees when the Corp looks at the top of R&D and installs a
 * card from it (Architect, Psychokinesis). Expected values come from the
 * rules and the printed text only:
 *
 * - Architect: "[subroutine] Look at the top 5 cards of R&D. You may install
 *   1 of those cards, ignoring the install cost." Psychokinesis: "Look at the
 *   top 5 cards of R&D. If any of those cards are agendas, assets, or
 *   upgrades, you may install 1 of those cards in a remote server."
 * - CR 1.21.2: "A player should look at that card without showing it to the
 *   other player if it is not normally visible to that player."
 * - CR 10.2.2a: hidden information includes "facedown cards in play" and
 *   "cards in HQ or R&D". CR 8.5.2: "Corp cards are installed facedown".
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { corpInstall, endTurn, newGame, play } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { must, pick } from "../../rulings/rulings-helpers.js";

const LOOKED_AT = [
  ["enigma-1", "Enigma"],
  ["melange-mining-corp-1", "Melange Mining Corp."],
  ["hedge-fund-2", "Hedge Fund"],
  ["project-atlas-1", "Project Atlas"],
  ["ash-2x3zb9cy-1", "Ash 2X3ZB9CY"],
] as const;

/**
 * Turn 1: Architect protecting HQ, PAD Campaign in a new remote; R&D's top
 * 5 after the draw are the `LOOKED_AT` cards. On the Runner's turn the
 * Runner runs HQ with no breaker and the Corp rezzes Architect (a
 * test-local run walk). Returns Architect's first subroutine's choice.
 */
function architectLook(): GameState {
  let s = newGame({
    hq: ["architect", "pad-campaign"],
    rd: [
      "hedge-fund",
      "enigma",
      "melange-mining-corp",
      "hedge-fund",
      "project-atlas",
      "ash-2x3zb9cy",
    ],
  });
  s = corpInstall(s, "architect-1", { ice: "hq" });
  s = corpInstall(s, "pad-campaign-1", "new");
  s = must(endTurn(s), { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 100 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && a.cardId === "architect-1") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`architectLook: stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  expect(s.pendingChoice?.sourceId).toBe("architect-1");
  return s;
}

describe("The Runner does not see the cards the Corp looks at in R&D, or the card it installs from them (CR 1.21.2, 10.2.2a)", () => {
  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("during Architect's look, the Runner's view names none of the 5 cards; the Corp's view lists its look (CR 1.21.2; filed, area 13)", () => {
    const s = architectLook();
    const runner = engineIdView(s, "runner");
    const shown = JSON.stringify([runner.pendingChoice, runner.looks]);
    for (const [id, title] of LOOKED_AT) {
      expect(shown).not.toContain(id);
      expect(shown).not.toContain(title);
    }
    const corp = engineIdView(s, "corp");
    expect(corp.looks.map((l) => l.sourceTitle)).toContain("Architect");
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("ice Architect installs from R&D is facedown to the Runner: its title is hidden in the Runner's view and shown in the Corp's (CR 8.5.2, 10.2.2a; filed, area 13)", () => {
    const s = pick(pick(architectLook(), "enigma-1"), "install-dest:hq");
    const iceIn = (viewer: "corp" | "runner") =>
      engineIdView(s, viewer)
        .servers.find((x) => x.id === "hq")!
        .ice.find((i) => i.id === "enigma-1");
    expect(iceIn("runner")?.title).toBeNull();
    expect(iceIn("runner")?.rezzed).toBe(false);
    expect(iceIn("corp")?.title).toBe("Enigma");
  });

  // Skipped as a finding: the state invariant fails after this test:
  // "NO_ZONE (CR 4.1.2b): ... is in corp:rd and in no zone list". While the
  // Corp looks at the top of R&D, the looked-at cards leave R&D's card list
  // though their zone stays R&D; looked-at cards stay where they are
  // (CR 1.21.2, 1.21.6).
  it.skip("an upgrade Psychokinesis installs from R&D is facedown to the Runner: its title and type are hidden in the Runner's view (CR 8.5.2, 10.2.2a; filed, area 13)", () => {
    let s = newGame({
      hq: ["psychokinesis", "pad-campaign"],
      rd: [
        "hedge-fund",
        "project-atlas",
        "melange-mining-corp",
        "ash-2x3zb9cy",
        "enigma",
        "hedge-fund",
      ],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = pick(play(s, "psychokinesis-1"), "ash-2x3zb9cy-1");
    s = pick(s, "install-dest:__new_remote__");
    const zone = s.cards["ash-2x3zb9cy-1"]!.zone;
    const server = /^server:(.+):root$/.exec(zone)![1];
    const rootIn = (viewer: "corp" | "runner") =>
      engineIdView(s, viewer)
        .servers.find((x) => x.id === server)!
        .root.find((c) => c.id === "ash-2x3zb9cy-1");
    expect(rootIn("runner")?.title).toBeNull();
    expect(rootIn("runner")?.type).toBeNull();
    expect(rootIn("runner")?.rezzed).toBe(false);
    expect(rootIn("corp")?.title).toBe("Ash 2X3ZB9CY");
  });
});
