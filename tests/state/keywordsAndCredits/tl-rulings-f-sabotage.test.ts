/**
 * TL-rulings batch f: Time Bomb's "sabotage 3" with 1 card left in R&D,
 * seen in TL-backfill-6 (engine #1229, #1230) and not tested. Expected
 * values come from the CR (v26.03) and the printed card text only.
 */
import { describe, expect, it } from "vitest";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

const resolveListed = (s: GameState) =>
  legalActions(s).some((a) => a.type === "resolve_sabotage");

/**
 * The Runner runs Archives and installs Time Bomb (1 power counter). Turns
 * pass with each side doing nothing; Time Bomb gains a counter at each of
 * the next two Runner turns, and at the third it has 3 and sabotages 3.
 * By then the Corp's draws have left 4 cards in HQ and 1 (corp-fill-3) in
 * R&D.
 */
function sabotageChoice(): GameState {
  let s = newGame({ grip: ["time-bomb"] });
  s = toRunnerAction(s);
  s = act(s, { type: "basic_run", serverId: "archives" });
  s = passRun(s);
  s = runnerInstall(s, "time-bomb-1");
  for (let k = 0; k < 5; k++) s = endTurn(s);
  // The Corp's last turn up to the Runner's turn begins: endTurn stops on
  // the sabotage choice, so these steps are taken one by one.
  for (let i = 0; i < 30 && !s.pendingChoice; i++) {
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "basic_gain_credit") ??
      l.find((a) => a.type === "discard_to_hand_size");
    if (!next) break;
    s = take(s, next);
  }
  expect(s.corp.hand).toHaveLength(4);
  expect(s.corp.deck).toEqual(["corp-fill-3"]);
  return s;
}

describe("sabotage 3 with 1 card in R&D: the Corp must choose at least 2 cards from HQ (CR 10.12.2, 10.12.3a)", () => {
  it("the Corp chooses only from HQ, and may not finish until it has chosen 2", () => {
    let s = sabotageChoice();
    expect(anyOrder(choiceIds(s))).toEqual(
      anyOrder([
        "sabotage-hq:corp-asset-1",
        "sabotage-hq:corp-ice-1",
        "sabotage-hq:corp-fill-1",
        "sabotage-hq:corp-fill-2",
      ]),
    );
    expect(resolveListed(s)).toBe(false);
    s = take(s, {
      type: "choose_option",
      optionId: "sabotage-hq:corp-asset-1",
    });
    expect(resolveListed(s)).toBe(false);
    expect(
      applyAction(s, { type: "resolve_sabotage", hqCardIds: ["corp-asset-1"] })
        .ok,
    ).toBe(false);
    s = take(s, { type: "choose_option", optionId: "sabotage-hq:corp-ice-1" });
    expect(resolveListed(s)).toBe(true);
  });

  it("2 from HQ and the last card of R&D are trashed into Archives facedown (CR 10.12.2a)", () => {
    let s = sabotageChoice();
    s = take(s, {
      type: "choose_option",
      optionId: "sabotage-hq:corp-asset-1",
    });
    s = take(s, { type: "choose_option", optionId: "sabotage-hq:corp-ice-1" });
    s = take(s, {
      type: "resolve_sabotage",
      hqCardIds: ["corp-asset-1", "corp-ice-1"],
    });
    expect(s.corp.deck).toEqual([]);
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(["corp-fill-1", "corp-fill-2"]),
    );
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["corp-asset-1", "corp-ice-1", "corp-fill-3"]),
    );
    for (const id of ["corp-asset-1", "corp-ice-1", "corp-fill-3"]) {
      expect(s.cards[id]!.faceup, id).toBe(false);
    }
    expect(getPublicView(s, "runner").opponent.discardPileFaceup).toEqual([]);
  });

  it("control: 3 from HQ is also allowed, and leaves R&D's card in place", () => {
    let s = sabotageChoice();
    for (const id of ["corp-asset-1", "corp-ice-1", "corp-fill-1"]) {
      s = take(s, { type: "choose_option", optionId: `sabotage-hq:${id}` });
    }
    if (resolveListed(s)) {
      s = take(s, {
        type: "resolve_sabotage",
        hqCardIds: ["corp-asset-1", "corp-ice-1", "corp-fill-1"],
      });
    }
    expect(s.corp.deck).toEqual(["corp-fill-3"]);
    expect(s.corp.hand).toEqual(["corp-fill-2"]);
  });
});
