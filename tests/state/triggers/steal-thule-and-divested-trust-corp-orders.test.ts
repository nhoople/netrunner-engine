/**
 * On a steal, Thule Subsea's identity ability and a scored Divested Trust
 * are both pending for the Corp, who orders them; Divested Trust returns
 * the stolen agenda to HQ.
 *
 * Thule Subsea: Safety Below: "Whenever the Runner steals an agenda, do 1
 * core damage unless they spend [click] and 2[credit]."
 * Divested Trust: "Whenever the Runner steals another agenda, you may
 * forfeit this agenda to gain 5[credit] and add the stolen agenda to HQ."
 * (1 agenda point)
 * Hostile Takeover: 1 agenda point.
 *
 * - CR 9.2.8b: "Reaction windows give both players priority, starting with
 *   the active player. When the active player passes, the inactive player
 *   receives priority." The Runner has no ability pending.
 * - CR 9.2.8d: "The player with priority during a reaction window may
 *   trigger their pending abilities in any order". Both abilities are the
 *   Corp's, so the Corp picks which resolves first.
 * - CR 8.2.5: a forfeited agenda moves to the removed-from-game zone and its
 *   points no longer count.
 *
 * Divested Trust first: the Corp gains 5 (0 -> 5), Divested Trust is
 * removed from the game, Hostile Takeover goes to HQ, so the Runner has 0
 * points. Then Thule: the Runner spends 1 click and 2 credits (3 clicks
 * after the run -> 2; 5 credits -> 3) and takes no core damage.
 *
 * Reached by legal play: Divested Trust is installed, advanced and scored
 * over the Corp's first two turns; Hostile Takeover is installed in a new
 * remote with no ice; the Runner runs it with the basic run action.
 */
import { describe, expect, it } from "vitest";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  serverOf,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

const THULE = "thule-subsea-safety-below-1";
const TRUST = "divested-trust-1";
const TAKEOVER = "hostile-takeover-1";

const ids = (s: GameState) => (s.pendingChoice?.options ?? []).map((o) => o.id);
const labels = (s: GameState) =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

/**
 * The Runner's turn with Hostile Takeover alone in a remote and the Corp
 * at 0 credits, the Runner at 4 clicks and 5 credits; Divested Trust scored
 * (`scored`) or installed in its own remote.
 */
function runnerTurn(scored: boolean): { s: GameState; server: ServerId } {
  let s = newGame({
    hq: ["divested-trust", "hostile-takeover"],
    corpIdentity: "thule-subsea-safety-below",
  });
  if (scored) {
    s = installAndScore(s, TRUST);
    expect(s.corp.scoreArea).toEqual([TRUST]);
  } else {
    s = corpInstall(s, TRUST, "new");
  }
  s = corpInstall(s, TAKEOVER, "new");
  const server = serverOf(s, TAKEOVER);
  s = endTurn(s);
  expect(s.activeSide).toBe("runner");
  expect(s.runner.clicks).toBe(4);
  // Set directly: how each pool came to hold these credits is not what this
  // test is about.
  s.corp.credits = 0;
  s.runner.credits = 5;
  return { s, server };
}

/** Run Hostile Takeover's server and steal it, up to the first choice. */
function steal(s: GameState, server: ServerId): GameState {
  s = act(s, { type: "basic_run", serverId: server });
  s = passRun(s);
  expect(s.cards[TAKEOVER]?.zone).toBe("runner:score");
  return s;
}

describe("On a steal, Thule Subsea and a scored Divested Trust are both the Corp's to order (CR 9.2.8b, 9.2.8d, 8.2.5)", () => {
  it("the Corp picks which of its two abilities resolves first; Divested Trust first returns Hostile Takeover to HQ and gains 5, then the Runner pays 1 click and 2 credits to Thule and takes no core damage (CR 9.2.8d, 8.2.5)", () => {
    const start = runnerTurn(true);
    let s = steal(start.s, start.server);

    // The order: the Corp's choice, between exactly these two abilities.
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(labels(s))).toEqual(
      anyOrder([s.cards[THULE]!.title, s.cards[TRUST]!.title]),
    );
    const trustFirst = s.pendingChoice!.options.find(
      (o) => o.label === s.cards[TRUST]!.title,
    )!;
    s = act(s, { type: "choose_option", optionId: trustFirst.id });

    // Divested Trust: the Corp's, and optional.
    expect(s.pendingChoice?.sourceId).toBe(TRUST);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(ids(s)).toContain("decline");
    const forfeit = ids(s).filter((id) => id !== "decline");
    expect(forfeit).toHaveLength(1);
    s = act(s, { type: "choose_option", optionId: forfeit[0]! });

    expect(s.corp.credits).toBe(5);
    expect(s.cards[TRUST]?.zone).toBe("removed-from-game");
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.cards[TAKEOVER]?.zone).toBe("corp:hq");
    expect(s.corp.hand).toContain(TAKEOVER);
    expect(s.runner.scoreArea).toEqual([]);
    expect(engineIdView(s, "runner").self.scorePoints).toBe(0);
    expect(engineIdView(s, "corp").self.scorePoints).toBe(0);

    // Thule: the Runner's choice, to pay or take the core damage.
    expect(s.pendingChoice?.sourceId).toBe(THULE);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(ids(s)).toHaveLength(2);
    expect(s.runner.clicks).toBe(3);
    s = act(s, { type: "choose_option", optionId: "unless-pay" });

    expect(s.pendingChoice).toBeNull();
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.credits).toBe(3);
    expect(s.runner.coreDamage).toBe(0);
    expect(s.corp.credits).toBe(5);
  });

  it("control: Divested Trust installed, not scored: no forfeit is offered; only Thule's choice opens, the Runner's, and Hostile Takeover stays stolen (CR 9.2.8d)", () => {
    const start = runnerTurn(false);
    let s = steal(start.s, start.server);

    expect(s.pendingChoice?.sourceId).toBe(THULE);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(ids(s)).toHaveLength(2);
    s = act(s, { type: "choose_option", optionId: "unless-pay" });

    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(0);
    expect(s.cards[TRUST]?.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.runner.scoreArea).toEqual([TAKEOVER]);
    expect(engineIdView(s, "runner").self.scorePoints).toBe(1);
    expect(s.runner.clicks).toBe(2);
    expect(s.runner.credits).toBe(3);
    expect(s.runner.coreDamage).toBe(0);
  });
});
