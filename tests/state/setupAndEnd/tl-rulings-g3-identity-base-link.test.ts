/**
 * TL-rulings batch g3 follow-up: the Runner's identity's base link counts
 * toward their link value from the start of the game (CR 2.9.1, 2.9.2,
 * 10.7.1). Expected values come from the Comprehensive Rules (v26.03) and
 * the printed link on each identity.
 *
 * CR 10.7.1: "The Runner's link value is calculated by adding the base link
 * on their identity card to the link ({link}) produced by their installed
 * cards." Kate "Mac" McCaffrey: Digital Tinker prints link 1; Noise: Hacker
 * Extraordinaire prints link 0. No card is installed in these games, so the
 * link value is the identity's base link.
 */
import { runnerLink } from "../../../src/state/keywordsAndCredits/link.js";
import { describe, expect, it } from "vitest";
import { legalActions, setupGame } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

const KATE = "kate-mac-mccaffrey-digital-tinker";
const NOISE = "noise-hacker-extraordinaire";

function deck(prefix: string, defId: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, defId }));
}

/**
 * A game set up from two decks (CR 1.6), both starting hands kept
 * (CR 1.6.6), at the Corp's first action.
 */
function setUpWith(runnerIdentity: string): GameState {
  let s = setupGame({
    corp: {
      identityId: "haas-bioroid-precision-design",
      cards: deck("c", "hedge-fund", 44),
    },
    runner: { identityId: runnerIdentity, cards: deck("r", "sure-gamble", 45) },
    random: () => 0.5,
  });
  for (let i = 0; i < 4; i++) {
    const keep = legalActions(s).find((a) => a.type === "keep_starting_hand");
    if (!keep) break;
    s = must(s, keep);
  }
  s = drive(s, atCorpAction);
  expect(s.timingKey).toBe("corp.takeAction");
  return s;
}

/** The Runner's link in state and in each seat's view. */
function linkEverywhere(s: GameState) {
  return {
    state: runnerLink(s),
    runner: engineIdView(s, "runner").self.link,
    corp: engineIdView(s, "corp").opponent.link,
    spectator: engineIdView(s, "spectator").opponent.link,
  };
}

const all = (n: number) => ({ state: n, runner: n, corp: n, spectator: n });

describe("TL-rulings g3: the Runner's base link from their identity (CR 2.9.2, 10.7.1)", () => {
  it("a game set up with Kate as the Runner's identity starts with link 1 in state and in every seat's view (CR 2.9.2, 10.7.1)", () => {
    expect(linkEverywhere(setUpWith(KATE))).toEqual(all(1));
  });

  it("control: a game set up with Noise (base link 0) starts with link 0 (CR 2.9.2, 10.7.1)", () => {
    expect(linkEverywhere(setUpWith(NOISE))).toEqual(all(0));
  });
});
