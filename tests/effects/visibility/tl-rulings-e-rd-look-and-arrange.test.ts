/**
 * TL-rulings batch e: Shiro's arrange and Architect's look at R&D.
 * Expected values come from the rules and the printed text only:
 *
 * - Shiro: "[subroutine] Look at the top 3 cards of R&D and arrange them in
 *   any order."
 * - CR 8.3.3: "that player sets aside the appropriate number of cards
 *   facedown, secretly puts them in the order of their choice, and returns
 *   them to the top of that deck... All of the arranged cards become new
 *   objects after they are arranged."
 * - Architect: "[subroutine] Look at the top 5 cards of R&D. You may install
 *   1 of those cards, ignoring the install cost."
 * - CR 1.21.2: looking at a card does not move it; CR 1.12.3's Accelerated
 *   Beta Test example keeps the looked-at cards in R&D. CR 4.1.2b: a card is
 *   never in no zone.
 * - CR 10.2.2a: the cards in R&D, and facedown set-aside cards, are hidden.
 *   CR 10.2.3a: the number of cards in R&D is open.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  startRun,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";

const OTHERS: readonly Viewer[] = ["runner", "spectator"];
const RD = [
  "hedge-fund",
  "ice-wall",
  "pad-campaign",
  "enigma",
  "beanstalk-royalties",
  "hostile-takeover",
];

/**
 * The Corp installs `ice` protecting `server` and ends its turn (drawing the
 * first card of `RD` at turn 1); the Runner runs there and the Corp rezzes
 * the ice on approach. Returns the first choice the ice's subroutine opens.
 */
function runIntoIce(ice: string, server: "hq" | "rd"): GameState {
  let s = newGame({ hq: [ice], rd: RD });
  s = corpInstall(s, `${ice}-1`, { ice: server });
  s = endTurn(s);
  s = startRun(s, server, "approach_ice", 0);
  s = must(s, { type: "pass_window" });
  s = must(s, { type: "rez_ice", cardId: `${ice}-1` } as never);
  return passRun(s);
}

function arrangeOptions(s: GameState): string[] {
  return (s.pendingChoice?.options ?? [])
    .map((o) => o.id)
    .filter((id) => id.startsWith("rd-arrange:"));
}

describe("Shiro: the top 3 cards of R&D are set aside facedown, arranged, and return as new objects (CR 8.3.3)", () => {
  it("control: the Corp is asked to arrange 3 cards, and the Runner's and spectator's views name none of them (CR 8.3.3, 10.2.2a)", () => {
    const s = runIntoIce("shiro", "rd");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(arrangeOptions(s)).toHaveLength(3);
    for (const viewer of OTHERS) {
      const text = JSON.stringify(getPublicView(s, viewer));
      for (const title of ["Ice Wall", "PAD Campaign", "Enigma"])
        expect(text).not.toContain(title);
    }
  });

  it("after the arrange, R&D holds its 10 cards again, the same 3 cards on top, each a new object (CR 8.3.3)", () => {
    let s = runIntoIce("shiro", "rd");
    const looked = arrangeOptions(s).map((id) =>
      id.slice("rd-arrange:".length),
    );
    const lookedDefs = looked.map((id) => s.cards[id]!.defId).sort();
    for (let i = 0; i < 3; i++) {
      const next = arrangeOptions(s)[0];
      if (!next) throw new Error("the arrange ended early");
      s = act(s, { type: "choose_option", optionId: next });
    }
    expect(s.corp.deck).toHaveLength(10);
    const top = s.corp.deck.slice(0, 3);
    expect(top.map((id) => s.cards[id]!.defId).sort()).toEqual(lookedDefs);
    for (const id of top) expect(looked).not.toContain(id);
    expect(getPublicView(s, "runner").opponent.deckCount).toBe(10);
  });
});

describe("Architect's look leaves the 5 cards in R&D (CR 1.21.2, 4.1.2b, 10.2.3a)", () => {
  it("control: before the run, R&D holds 10 cards in every seat's view", () => {
    let s = newGame({ hq: ["architect"], rd: RD });
    s = corpInstall(s, "architect-1", { ice: "hq" });
    s = endTurn(s);
    expect(s.corp.deck).toHaveLength(10);
    expect(getPublicView(s, "runner").opponent.deckCount).toBe(10);
    expect(getPublicView(s, "corp").self.deckCount).toBe(10);
  });

  // TL-rulings finding: while the Corp looks at the top 5 cards of R&D for
  // Architect, those cards leave R&D's list (in no zone list, NO_ZONE), and
  // every seat sees R&D drop from 10 to 5; filed, area 13 (as the same
  // finding for other R&D looks), CR 1.21.2, 4.1.2b, 10.2.3a
  it.skip("while the Corp looks at the top 5 cards, R&D still holds 10 cards in the Corp's, the Runner's and the spectator's views (CR 1.21.2, 10.2.3a; filed, area 13)", () => {
    const s = runIntoIce("architect", "hq");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(getPublicView(s, "corp").self.deckCount).toBe(10);
    expect(getPublicView(s, "runner").opponent.deckCount).toBe(10);
    expect(getPublicView(s, "spectator").self.deckCount).toBe(10);
  });
});
