/**
 * AMAZE Amusements and Doppelgänger both meet their conditions as a run ends.
 * AMAZE's persistent ability waits while the Runner is asked about a second
 * run, and resolves once the Runner declines it,
 * or when the second run ends (CR 9.12.5d).
 *
 * Set directly: cards are put where they are with putCard, since how they got
 * there is not what this test is about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  type GameState,
} from "../../../src/index.js";
import {
  act,
  newGame,
  optionFor,
  passRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Runner stole Hostile Takeover beside AMAZE, and may now run again. */
function bothMeetTheirConditions(): GameState {
  const s = toRunnerAction(newGame({ hq: ["snare"] }));
  const remote = newRemote(s);
  putCard(s, "hostile-takeover", `server:${remote}:root`, { id: "agenda" });
  putCard(s, "amaze-amusements", `server:${remote}:root`, { id: "amaze" });
  s.cards["amaze"]!.rezzed = true;
  putCard(s, "doppelganger", "runner:installed", { id: "doppel" });
  return passRun(act(s, { type: "basic_run", serverId: remote }));
}

describe("AMAZE Amusements and Doppelgänger's second run (CR 9.12.5d)", () => {
  it("declined: AMAZE Amusements gives its 2 tags once, and the Runner's turn goes on", () => {
    let s = bothMeetTheirConditions();
    expect(s.runner.scoreArea).toEqual(["agenda"]);
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("run:hq");
    expect(s.runner.tags).toBe(0);
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.runner.tags).toBe(2);
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    expect(s.runner.tags).toBe(2);
    expect(s.runner.clicks).toBe(3);
    expect(s.pendingAbilities).toEqual([]);
    expect(s.reactionStack).toEqual([]);
  });

  it("made: answering a question during it does not bring the 2 tags forward", () => {
    let s = bothMeetTheirConditions();
    s = act(s, { type: "choose_option", optionId: "run:hq" });
    s = passRun(s);
    expect(s.cards["snare-1"]!.zone).toBe("corp:hq");
    s = act(s, optionFor(s, "Decline"));
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.runner.tags).toBe(0);
    s = toRunnerAction(passRun(s));
    expect(s.runner.tags).toBe(2);
    expect(s.pendingAbilities).toEqual([]);
  });
});
