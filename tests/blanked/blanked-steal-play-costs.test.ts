/**
 * Blanked Red Herrings, The Source and Predictive Algorithm add no cost to
 * steal an agenda, and blanked Ghosttongue and Rolling Brownout no longer
 * change what an event costs to play (CR 9.12.1d). Each test sets the game
 * up by legal actions (tests/helpers/game.ts), steals the agenda or plays
 * the event with the card as printed and then blanked
 * (`unblankedThenBlanked`), and checks the credits each player has.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import type { GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../helpers/game.js";
import { unblankedThenBlanked } from "./blanked-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * From the Runner's action: run the server Hostile Takeover is installed
 * in, breach it, and access Hostile Takeover. The Runner may now steal it.
 */
function accessHostileTakeover(s: GameState): GameState {
  s = startRun(s, serverOf(s, "hostile-takeover-1"), "breach", null);
  return act(s, { type: "access_card", cardId: "hostile-takeover-1" });
}

const steal = (s: GameState) =>
  act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });

describe("blanked additional costs to steal (CR 9.12.1d, 1.17.3d)", () => {
  it("Red Herrings: stealing an agenda from its server costs 5 credits more, and nothing more once Red Herrings is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({ hq: ["red-herrings", "hostile-takeover"] });
        s = corpInstall(s, "red-herrings-1", "new");
        // Hostile Takeover goes in the same root, trashing nothing there.
        s = corpInstall(s, "hostile-takeover-1", {
          root: serverOf(s, "red-herrings-1"),
        });
        s = rez(s, "red-herrings-1");
        return accessHostileTakeover(endTurn(s));
      },
      "red-herrings-1",
      steal,
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.scoreArea).toContain("hostile-takeover-1");
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 5,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });

  describe("The Source", () => {
    const build = () => {
      let s = newGame({
        hq: ["hostile-takeover"],
        grip: ["the-source"],
      });
      s = corpInstall(s, "hostile-takeover-1", "new");
      s = runnerInstall(endTurn(s), "the-source-1");
      return accessHostileTakeover(s);
    };

    it("The Source: stealing an agenda costs 3 credits more, and nothing more once The Source is blank (CR 9.12.1d)", () => {
      const { unblanked, blanked } = unblankedThenBlanked(
        build,
        "the-source-1",
        steal,
      );
      for (const { after } of [unblanked, blanked]) {
        expect(after.runner.scoreArea).toContain("hostile-takeover-1");
      }
      expect(unblanked.after.runner.credits).toBe(
        unblanked.before.runner.credits - 3,
      );
      expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
    });

    it("The Source: it is trashed when an agenda is stolen, and stays once The Source is blank (CR 9.12.1d)", () => {
      const { unblanked, blanked } = unblankedThenBlanked(
        build,
        "the-source-1",
        steal,
      );
      expect(unblanked.after.runner.discardPile).toContain("the-source-1");
      expect(blanked.after.runner.installed).toContain("the-source-1");
    });
  });

  it("Predictive Algorithm: stealing an agenda costs 2 credits more, and nothing more once Predictive Algorithm is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        let s = newGame({
          hq: ["hostile-takeover", "predictive-algorithm"],
        });
        s = corpInstall(s, "hostile-takeover-1", "new");
        s = play(s, "predictive-algorithm-1");
        return accessHostileTakeover(endTurn(s));
      },
      "predictive-algorithm-1",
      steal,
    );
    for (const { after } of [unblanked, blanked]) {
      expect(after.runner.scoreArea).toContain("hostile-takeover-1");
    }
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits - 2,
    );
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});

describe("blanked play-cost modifiers (CR 9.12.1d)", () => {
  // Sure Gamble: play cost 5, "Gain 9[credit]."
  it("Ghosttongue: the play cost of each event is lowered by 1 credit, and not once Ghosttongue is blank (CR 9.12.1d)", () => {
    const { unblanked, blanked } = unblankedThenBlanked(
      () => {
        // Installing Ghosttongue does 1 core damage, which trashes the one
        // other card in the grip; Sure Gamble is drawn after it.
        let s = endTurn(
          newGame({ grip: ["ghosttongue"], stack: ["sure-gamble"] }),
        );
        s = runnerInstall(s, "ghosttongue-1");
        s = act(s, { type: "basic_draw" });
        // Set directly: the Runner's credits are not what the test is about.
        s.runner.credits = 10;
        return s;
      },
      "ghosttongue-1",
      (s) => play(s, "sure-gamble-1"),
    );
    expect(unblanked.after.runner.credits).toBe(
      unblanked.before.runner.credits + 5,
    );
    expect(blanked.after.runner.credits).toBe(
      blanked.before.runner.credits + 4,
    );
  });

  describe("Rolling Brownout", () => {
    const build = () => {
      let s = newGame({ hq: ["rolling-brownout"], grip: ["sure-gamble"] });
      s = play(s, "rolling-brownout-1");
      s = endTurn(s);
      // Set directly: the Runner's credits are not what the test is about.
      s.runner.credits = 10;
      return s;
    };
    const fire = (s: GameState) => play(s, "sure-gamble-1");

    it("Rolling Brownout: the play cost of each event is increased by 1 credit, and not once Rolling Brownout is blank (CR 9.12.1d)", () => {
      const { unblanked, blanked } = unblankedThenBlanked(
        build,
        "rolling-brownout-1",
        fire,
      );
      expect(unblanked.after.runner.credits).toBe(
        unblanked.before.runner.credits + 3,
      );
      expect(blanked.after.runner.credits).toBe(
        blanked.before.runner.credits + 4,
      );
    });

    it("Rolling Brownout: the first time the Runner plays an event each turn the Corp gains 1 credit, and nothing once Rolling Brownout is blank (CR 9.12.1d)", () => {
      const { unblanked, blanked } = unblankedThenBlanked(
        build,
        "rolling-brownout-1",
        fire,
      );
      expect(unblanked.after.corp.credits).toBe(
        unblanked.before.corp.credits + 1,
      );
      expect(blanked.after.corp.credits).toBe(blanked.before.corp.credits);
    });
  });
});
