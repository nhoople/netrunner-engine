/**
 * Hangeki on a piece of ice in a remote server: the Runner accesses it
 * outside a run, it is not a card in R&D, and afterwards the Corp goes on
 * with their turn (written from the rules and the printed text alone).
 *
 * Hangeki: "Play only if the Runner trashed a Corp card during their last
 * turn and you have at least 1 installed card. Choose 1 of your installed
 * cards. The Runner may access that card. If they do, remove this operation
 * from the game; otherwise, add this operation to the Runner's score area as
 * an agenda worth -1 agenda point."
 * Maya: "Once per turn → When you finish accessing a card in R&D, you may
 * add that card to the bottom of R&D. If you do, take 1 tag."
 *
 * CR 7.1.1: "Accessing is the process of the Corp showing one of their cards
 * to the Runner for potential interaction." Ice Wall protecting Server 1 is
 * installed, not in R&D, so finishing its access does not meet Maya's
 * trigger condition (a conditional ability, CR 9.3.7c), and the ice stays
 * where it is. Hangeki is played in the Corp's action phase; its access is
 * not a run, so when it is done the Corp has their remaining clicks.
 *
 * The game is set up by legal actions (tests/helpers/game.ts).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const ICE_WALL = "ice-wall-1";
const PAD = "pad-campaign-1";
const HANGEKI = "hangeki-1";
const MAYA = "maya-1";

/**
 * The Corp installs Ice Wall protecting a new remote (Server 1) and PAD
 * Campaign in another; the Runner installs Maya, takes 2 credits and runs
 * PAD Campaign's server, paying its trash cost of 4 to trash it. Returns the
 * Corp's next action, with 3 clicks and Hangeki in HQ.
 */
function hangekiReady(): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["ice-wall", "pad-campaign", "hangeki"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign"],
    grip: ["maya"],
  });
  // Only the real cards dealt: PAD Campaign 2 was the Corp's first draw.
  setZone(s, "corp:hq", [ICE_WALL, PAD, HANGEKI]);
  setZone(s, "corp:rd", ["pad-campaign-3", "pad-campaign-4"]);
  setZone(s, "runner:grip", [MAYA]);
  s = corpInstall(s, ICE_WALL, "new");
  const server1 = serverOf(s, ICE_WALL);
  s = corpInstall(s, PAD, "new");
  const padServer = serverOf(s, PAD);
  s = endTurn(s);
  s = runnerInstall(s, MAYA);
  s = act(s, { type: "basic_gain_credit" });
  s = act(s, { type: "basic_gain_credit" });
  s = startRun(s, padServer, "breach", null);
  s = act(s, { type: "access_card", cardId: PAD });
  s = act(s, { type: "trash_accessed", cardId: PAD });
  if (s.run) s = passRun(s);
  expect(s.corp.discardPile).toContain(PAD);
  s = toCorpAction(s);
  expect(s.corp.clicks).toBe(3);
  expect(s.runner.tags).toBe(0);
  expect(s.cards[MAYA]?.zone).toBe("runner:installed");
  return { s, server1 };
}

describe("Hangeki on ice in a remote is not a card in R&D, and the Corp then acts (CR 7.1.1, 9.3.7c)", () => {
  it("the Runner accesses Ice Wall: Maya is not offered, no tag, Ice Wall stays, Hangeki leaves the game, and the Corp has 2 clicks and the next action", () => {
    const ready = hangekiReady();
    let s = play(ready.s, HANGEKI);
    // The Corp chooses one of their installed cards: Ice Wall is the only one.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect((s.pendingChoice?.options ?? []).map((o) => o.id)).toEqual([
      `hangeki-pick:${ICE_WALL}`,
    ]);
    s = act(s, { type: "choose_option", optionId: `hangeki-pick:${ICE_WALL}` });
    // The Runner may access it, and does.
    expect(s.pendingChoice?.chooser).toBe("runner");
    const before = snapshot(s);
    const accessed = applyAction(s, {
      type: "choose_option",
      optionId: "hangeki-access",
    });
    if (!accessed.ok) throw new Error(accessed.error);
    expect(
      accessed.events.filter((e) => e.kind === "access_card"),
    ).toMatchObject([{ card: ICE_WALL }]);
    s = accessed.state;
    s = act(s, { type: "finish_access" });
    // Maya's "you may add that card to the bottom of R&D" is not offered.
    expect(s.pendingChoice).toBeNull();
    s = toCorpAction(s);
    expect(s.runner.tags).toBe(0);
    expect(s.cards[ICE_WALL]?.zone).toBe(`server:${ready.server1}:ice`);
    expect(s.servers[ready.server1]?.ice).toEqual([ICE_WALL]);
    expect(s.corp.deck).not.toContain(ICE_WALL);
    expectStateDelta(before, s, {
      [`cards.${HANGEKI}.zone`]: { to: "removed-from-game" },
    });
    expect(s.runner.scoreArea).toEqual([]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(0);
    // The Corp's action phase goes on, with 2 clicks; the Runner may not act.
    expect(s.activeSide).toBe("corp");
    expect(s.timingKey).toBe("corp.takeAction");
    expect(s.corp.clicks).toBe(2);
    expect(getPublicView(s, "corp").run).toBeNull();
    expect(legalActions(s)).toContainEqual({ type: "basic_gain_credit" });
    expect(legalActions(s).some((a) => a.type === "basic_run")).toBe(false);
    expect(applyAction(s, { type: "basic_run", serverId: "hq" }).ok).toBe(
      false,
    );
  });
});
