/**
 * The game builder's own tests (tests/helpers/game.ts): it reaches each
 * situation only by legal actions, and refuses what the rules do not allow.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "./game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

describe("game builder (tests/helpers/game.ts)", () => {
  it("deals cards into HQ, R&D, the grip and the stack and plays to the Corp's first action, after the mandatory draw (CR 1.6.6, 5.6.2)", () => {
    const s = newGame({
      hq: ["pad-campaign"],
      rd: ["hedge-fund"],
      grip: ["sure-gamble"],
      stack: ["easy-mark"],
    });
    expect(s.activeSide).toBe("corp");
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.corp.clicks).toBe(3);
    expect(s.corp.hand).toEqual(
      expect.arrayContaining(["pad-campaign-1", "hedge-fund-1"]),
    );
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.runner.deck[0]).toBe("easy-mark-1");
  });

  it("installs, rezzes and plays by legal actions, and ends turns by taking credits (CR 5.6.1, 5.7.1)", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["daily-casts", "sure-gamble"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    expect(s.servers[server]!.root).toEqual(["pad-campaign-1"]);
    s = rez(s, "pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    s = endTurn(s);
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.takeAction");
    const credits = s.runner.credits;
    s = play(s, "sure-gamble-1");
    expect(s.runner.credits).toBe(credits + 4);
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    s = runnerInstall(s, "daily-casts-1");
    expect(s.runner.installed).toContain("daily-casts-1");
    expect(s.runner.credits).toBe(credits + 4 - 3);
    expect(s.runner.clicks).toBe(2);
    s = toCorpAction(s);
    expect(s.activeSide).toBe("corp");
    s = toRunnerAction(s);
    expect(s.activeSide).toBe("runner");
  });

  it("refuses an action legalActions does not list: the Corp cannot play a Runner event", () => {
    const s = newGame({ grip: ["sure-gamble"] });
    expect(() => play(s, "sure-gamble-1")).toThrow(/not a legal action/);
    expect(() =>
      act(s, {
        type: "basic_install",
        cardId: "sure-gamble-1",
        destination: { kind: "installed" },
      }),
    ).toThrow(/not a legal action/);
  });

  it("deals a named identity in place of the default one (CR 1.6.1)", () => {
    const s = newGame({ runnerIdentity: "akiko-nisei-head-case" });
    const id = s.runner.identityId;
    expect(s.cards[id]!.defId).toBe("akiko-nisei-head-case");
    expect(s.cards[id]!.zone).toBe("runner:identity");
  });

  it("installs into a root that already holds a card, trashing none (CR 8.5.6, 8.5.16c)", () => {
    let s = newGame({ hq: ["pad-campaign", "adrian-seis"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "adrian-seis-1", { root: server });
    expect(s.servers[server]!.root).toEqual(
      expect.arrayContaining(["pad-campaign-1", "adrian-seis-1"]),
    );
    expect(s.pendingChoice).toBeFalsy();
  });

  it("walks a run passively and steals the accessed agenda (CR 7.2.3)", () => {
    let s = newGame({ hq: ["15-minutes"] });
    s = corpInstall(s, "15-minutes-1", "new");
    const server = serverOf(s, "15-minutes-1");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: server });
    s = passRun(s);
    expect(s.run).toBeFalsy();
    expect(s.runner.scoreArea).toContain("15-minutes-1");
  });

  it("ends a turn over hand size by discarding the cards last added to the hand (CR 5.5.4c, 5.7.2)", () => {
    let s = newGame({ grip: Array<string>(5).fill("sure-gamble") });
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(6);
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.discardPile).toEqual(["sure-gamble-5"]);
  });
});
