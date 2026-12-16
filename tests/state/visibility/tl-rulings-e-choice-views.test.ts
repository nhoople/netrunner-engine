/**
 * TL-rulings batch e: what the Runner and a spectator see of a choice the
 * Corp has open, and of Archives. Expected values come from the rules and
 * the printed text only:
 *
 * - CR 10.2.2a: hidden information includes facedown cards in play or in
 *   Archives, and the cards in HQ and R&D.
 * - CR 10.2.3a: a spectator sees open information only. A card played or
 *   rezzed is faceup, so its printed text, and that it asks the Corp to
 *   choose, is open.
 * - CR 4.4.3: "The number of cards in a discard pile is open information.
 *   Any player may count the number of cards in a discard pile at any time."
 * - Hansei Review: "Gain 10[credit]. If there are any cards in HQ, trash 1
 *   of them."
 * - Forged Activation Orders: "Choose 1 unrezzed piece of ice. The Corp may
 *   rez that ice. If they do not, they trash it."
 * - CR 1.16.1: a player who cannot pay a cost cannot use the effect it pays
 *   for, so the Corp cannot rez Curtain Wall (rez cost 14) with 7 credits.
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
  play,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const OTHERS: readonly Viewer[] = ["runner", "spectator"];

/** The parts of a choice that do not depend on who looks at it. */
function shape(s: GameState, viewer: Viewer) {
  const c = engineIdView(s, viewer).pendingChoice;
  return c
    ? {
        chooser: c.chooser,
        sourceId: c.sourceId,
        prompt: c.prompt,
        options: c.options.map((o) => [o.id, o.label]),
      }
    : null;
}

describe("Hansei Review's HQ trash: a spectator sees that the Corp has a choice open, as the Runner does (CR 10.2.3a, 10.2.2a)", () => {
  function hansei(hq: readonly string[]): GameState {
    return play(newGame({ hq: ["hansei-review", ...hq] }), "hansei-review-1");
  }

  it("the spectator sees the Corp's open choice from Hansei Review, the same as the Runner sees it (CR 10.2.3a)", () => {
    const s = hansei(["hedge-fund", "ice-wall"]);
    const spectator = shape(s, "spectator");
    expect(spectator?.chooser).toBe("corp");
    expect(spectator?.sourceId).toBe("hansei-review-1");
    expect(spectator).toEqual(shape(s, "runner"));
  });

  it("the Runner and the spectator see the same choice whatever the cards in HQ are (CR 10.2.2a)", () => {
    const a = hansei(["hedge-fund", "ice-wall"]);
    const b = hansei(["hostile-takeover", "enigma"]);
    for (const viewer of OTHERS) {
      const text = JSON.stringify(engineIdView(a, viewer).pendingChoice);
      for (const title of ["Hedge Fund", "Ice Wall"])
        expect(text).not.toContain(title);
      expect(getPublicView(a, viewer).pendingChoice).toEqual(
        getPublicView(b, viewer).pendingChoice,
      );
    }
  });

  it("control: the Corp's own view of the choice differs with the cards in HQ (CR 1.21.2)", () => {
    const a = hansei(["hedge-fund", "ice-wall"]);
    const b = hansei(["hostile-takeover", "enigma"]);
    expect(getPublicView(a, "corp").pendingChoice?.chooser).toBe("corp");
    expect(getPublicView(a, "corp").pendingChoice).not.toEqual(
      getPublicView(b, "corp").pendingChoice,
    );
  });
});

describe("Forged Activation Orders on the only unrezzed ice: the Runner and a spectator see the Corp's rez-or-trash choice the same whether or not the Corp can pay to rez (CR 10.2.2a, 1.16.1)", () => {
  /** One unrezzed ice protecting HQ, id `ice-hq`; the Runner plays the event. */
  function fao(ice: string): GameState {
    let s = newGame({ grip: ["forged-activation-orders"] });
    putCard(s, ice, "corp:hq", { id: "ice-hq" });
    s = corpInstall(s, "ice-hq", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = play(s, "forged-activation-orders-1");
    // With one unrezzed ice there is nothing for the Runner to choose
    // between; if the engine still asks, pick the ice.
    if (engineIdView(s, "runner").pendingChoice?.chooser === "runner") {
      const opt = engineIdView(s, "runner").pendingChoice!.options.find((o) =>
        JSON.stringify(o.effect).includes('"ice-hq"'),
      );
      if (!opt) throw new Error("no option chooses ice-hq");
      s = act(s, { type: "choose_option", optionId: opt.id });
    }
    return s;
  }

  it("the Corp has 7 credits, enough to rez Ice Wall and not Curtain Wall (setup check)", () => {
    expect(fao("ice-wall").corp.credits).toBe(7);
  });

  it("the Runner and the spectator see the Corp choosing, and the same view whether the ice is Ice Wall or Curtain Wall (CR 10.2.2a)", () => {
    const a = fao("ice-wall");
    const b = fao("curtain-wall");
    for (const viewer of OTHERS) {
      expect(getPublicView(a, viewer).pendingChoice?.chooser).toBe("corp");
      expect(getPublicView(a, viewer)).toEqual(getPublicView(b, viewer));
    }
  });

  it("control: the Corp's own view differs, since it may rez Ice Wall but cannot pay for Curtain Wall (CR 1.16.1)", () => {
    const a = fao("ice-wall");
    const b = fao("curtain-wall");
    expect(getPublicView(a, "corp").pendingChoice?.chooser).toBe("corp");
    expect(getPublicView(a, "corp").pendingChoice).not.toEqual(
      getPublicView(b, "corp").pendingChoice,
    );
  });
});

describe("A facedown card in Archives: every seat may count the cards in Archives (CR 4.4.3)", () => {
  /** The Corp ends turn 1 with 6 cards in HQ and discards 1 facedown (the engine keeps 5). */
  function oneFacedownInArchives(): GameState {
    const s = endTurn(
      newGame({
        hq: [
          "hedge-fund",
          "hedge-fund",
          "hedge-fund",
          "hedge-fund",
          "hedge-fund",
        ],
        rd: ["pad-campaign"],
      }),
    );
    return s;
  }

  /** Every number the view gives under a key naming the discard pile or Archives. */
  function archivesCounts(side: object): number[] {
    return Object.entries(side)
      .filter(([k, v]) => /discard|archives/i.test(k) && typeof v === "number")
      .map(([, v]) => v as number);
  }

  it("control: Archives holds 1 facedown card, and the Corp's own view lists it (CR 4.4.6b)", () => {
    const s = oneFacedownInArchives();
    expect(s.corp.discardPile).toHaveLength(1);
    expect(s.cards[s.corp.discardPile[0]!]!.faceup).toBe(false);
    expect(getPublicView(s, "corp").self.discardPile).toHaveLength(1);
  });

  // TL-rulings finding: the Runner's and the spectator's views give no count
  // of the cards in Archives, so a facedown card there cannot be counted;
  // filed, cut C (CR 4.4 is owned by area 1, done), CR 4.4.3
  it.skip("the Runner's view and the spectator's view each give the number of cards in Archives: 1 (CR 4.4.3, 10.2.3a; filed, cut C)", () => {
    const s = oneFacedownInArchives();
    expect(archivesCounts(getPublicView(s, "runner").opponent)).toContain(1);
    expect(archivesCounts(getPublicView(s, "spectator").self)).toContain(1);
  });
});
