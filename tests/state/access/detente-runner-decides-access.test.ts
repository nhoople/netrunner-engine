/**
 * Detente: when the Corp uses its ability, the Runner decides whether to
 * access a card in HQ (written from the rules and the printed text alone).
 *
 * Detente: "The first time each turn you make a successful run on HQ, you
 * may host 1 card from HQ at random faceup on this hardware. [click], add 2
 * hosted cards to HQ: The Runner may access 1 card in HQ at random. Any
 * player can use this ability."
 *
 * The cost (a click and the 2 hosted cards) is paid by the player who uses
 * the ability (CR 1.16.1), here the Corp. The effect names the Runner: "The
 * Runner may access", so the Runner, not the Corp, chooses whether to
 * access (CR 1.14.5, 1.15.2), and may decline.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";

function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  events.push(...result.events);
  return result.state;
}

/** A successful run on HQ, hosting 1 card from HQ at random on Detente. */
function runHqAndHost(s: GameState): GameState {
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = passRun(s);
  expect(s.pendingChoice?.sourceId).toBe("detente-1");
  s = act(s, { type: "choose_option", optionId: "host" });
  return toRunnerAction(s);
}

describe("Detente: the Runner decides whether to access when the Corp adds the hosted cards to HQ (Detente, CR 1.14.5, 1.15.2, 1.16.1)", () => {
  it("the Corp spends a click and adds the 2 hosted cards to HQ; the Runner is asked whether to access, declines, and no card is accessed", () => {
    let s = newGame({
      hq: ["hedge-fund", "beanstalk-royalties", "ice-wall", "enigma"],
      grip: ["detente"],
    });
    // Runner turn 1: install Detente (3 credits) and run HQ.
    s = toRunnerAction(s);
    s = runnerInstall(s, "detente-1");
    expect(s.runner.credits).toBe(2);
    s = runHqAndHost(s);
    expect(s.cards["detente-1"]!.hostedCardIds).toHaveLength(1);
    // Runner turn 2: run HQ again and host a second card.
    s = toRunnerAction(endTurn(s));
    s = runHqAndHost(s);
    const hosted = [...(s.cards["detente-1"]!.hostedCardIds ?? [])];
    expect(hosted).toHaveLength(2);
    for (const id of hosted) {
      expect(s.cards[id]!.zone).toBe("hosted:detente-1");
      expect(s.corp.hand).not.toContain(id);
    }

    // Corp turn 3: the Corp uses Detente's ability.
    s = toCorpAction(endTurn(s));
    expect(s.corp.hand.length).toBeGreaterThan(0);
    const clicks = s.corp.clicks;
    const events: GameEvent[] = [];
    s = step(
      s,
      {
        type: "use_paid_ability",
        cardId: "detente-1",
        abilityId: "detente-return-access",
      },
      events,
    );

    expect(s.corp.clicks).toBe(clicks - 1);
    for (const id of hosted) expect(s.corp.hand).toContain(id);
    expect(s.cards["detente-1"]!.hostedCardIds ?? []).toEqual([]);

    // The Runner, not the Corp, may access 1 card in HQ at random or decline.
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe("detente-1");
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["access", "decline"]),
    );

    s = step(s, { type: "choose_option", optionId: "decline" }, events);

    expect(s.pendingChoice).toBeNull();
    expect(events.some((e) => e.kind === "access_card")).toBe(false);
    for (const id of hosted) {
      expect(s.cards[id]!.zone).toBe("corp:hq");
      expect(s.corp.hand).toContain(id);
    }
    expect(s.corp.clicks).toBe(clicks - 1);
  });
});
