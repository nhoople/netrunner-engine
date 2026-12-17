/**
 * Isaac Liberdade's "moves to the root of a server" ability meets its
 * trigger condition when its own turn-end ability moves it.
 *
 * Isaac Liberdade: "Each advanced piece of ice protecting this server gets
 * +2 strength. Whenever this upgrade moves to the root of a server, you may
 * place 1 advancement counter on a piece of ice protecting that server that
 * has no advancement counters. When your turn ends, you may move this
 * upgrade to the root of another server." (upgrade, rez cost 3)
 * Ice Wall: "You can advance this ice. It gets +1 strength for each hosted
 * advancement counter." (strength 1)
 *
 * - CR 9.3.7c: each of those is a conditional ability with its own trigger
 *   condition; the move made by the turn-end ability is a move to the root
 *   of a server.
 * - CR 9.6.9: both are optional ("you may"); the Corp may decline, and then
 *   the move does not happen and nothing triggers on it.
 *
 * So after the move to HQ the Corp is offered the counter; with it Ice Wall
 * has 1 counter and strength 1 + 1 + 2 = 4. If the Corp declines the move,
 * Isaac stays in its remote, no counter is offered, Ice Wall has none.
 *
 * Reached by legal play: turn 1 the Corp installs Ice Wall on HQ and Isaac
 * in a new remote; the Runner runs HQ and the Corp rezzes Ice Wall on
 * approach; turn 2 the Corp rezzes Isaac and spends its clicks.
 */
import { describe, expect, it } from "vitest";
import { effectiveIceStrength } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

const ISAAC = "isaac-liberdade-1";
const WALL = "ice-wall-1";

const ids = (s: GameState) => (s.pendingChoice?.options ?? []).map((o) => o.id);

/** A server as the Runner sees it. */
function server(s: GameState, id: string) {
  return engineIdView(s, "runner").servers.find((x) => x.id === id);
}

function wallCounters(s: GameState): number {
  const ice = server(s, "hq")?.ice.find((i) => i.id === WALL);
  if (!ice) throw new Error(`${WALL} does not protect HQ`);
  return ice.advancementCounters ?? 0;
}

/** The Corp's turn 2 ends with Isaac rezzed in its remote: up to Isaac's move offer. */
function toTurnEnd(): { s: GameState; remote: string } {
  let s = newGame({ hq: ["ice-wall", "isaac-liberdade"] });
  s = corpInstall(s, WALL, { ice: "hq" });
  s = corpInstall(s, ISAAC, "new");
  const remote = serverOf(s, ISAAC);
  s = endTurn(s);
  s = passRun(startRun(s, "hq", "encounter_ice", 0, { rez: [WALL] }));
  s = toCorpAction(endTurn(s));
  s = act(s, { type: "basic_gain_credit" });
  s = rez(s, ISAAC);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });

  expect(server(s, remote)?.root.map((c) => [c.id, c.rezzed])).toEqual([
    [ISAAC, true],
  ]);
  expect(server(s, "hq")?.ice.map((i) => [i.id, i.rezzed])).toEqual([
    [WALL, true],
  ]);
  expect(wallCounters(s)).toBe(0);

  // The Corp's turn ends: play on to the first choice.
  s = drive(s, () => false);
  expect(s.pendingChoice?.sourceId).toBe(ISAAC);
  expect(s.pendingChoice?.chooser).toBe("corp");
  // "another server": HQ, R&D or Archives (no other remote exists), or not at all.
  expect(ids(s)).toHaveLength(4);
  expect(ids(s)).toContain("decline");
  expect(ids(s).filter((id) => id.includes(remote))).toEqual([]);
  for (const to of ["hq", "rd", "archives"]) {
    expect(
      ids(s).filter((id) => id !== "decline" && id.endsWith(to)),
    ).toHaveLength(1);
  }
  return { s, remote };
}

function moveTo(s: GameState, to: string): GameState {
  const option = ids(s).find((id) => id !== "decline" && id.endsWith(to));
  if (!option) throw new Error(`no move to ${to}: ${ids(s).join(", ")}`);
  return act(s, { type: "choose_option", optionId: option });
}

/** The option that places the counter, offered once Isaac has moved to HQ. */
function placementOffer(s: GameState): string[] {
  return ids(s).filter((id) => id !== "decline");
}

describe("Isaac Liberdade's move-to-root ability fires after its turn-end move (CR 9.3.7c, 9.6.9)", () => {
  it("the Corp moves Isaac to HQ's root and is offered the counter; it places it on Ice Wall, which then has 1 counter and strength 1 + 1 + 2 = 4 (CR 9.3.7c)", () => {
    const start = toTurnEnd();
    let s = moveTo(start.s, "hq");

    expect(server(s, "hq")?.root.map((c) => [c.id, c.rezzed])).toEqual([
      [ISAAC, true],
    ]);
    expect(server(s, start.remote)?.root.map((c) => c.id) ?? []).not.toContain(
      ISAAC,
    );

    // The placement offer: the Corp's, and optional.
    expect(s.pendingChoice?.sourceId).toBe(ISAAC);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    expect(ids(s)).toContain("decline");
    const place = placementOffer(s);
    expect(place).toHaveLength(1);
    s = act(s, { type: "choose_option", optionId: place[0]! });

    expect(wallCounters(s)).toBe(1);
    expect(effectiveIceStrength(s, WALL)).toBe(4);
    expect(server(s, "hq")?.root.map((c) => c.id)).toEqual([ISAAC]);
  });

  it("control: the Corp declines the move: Isaac stays rezzed in its remote, no counter is offered, Ice Wall has 0 counters and strength 1 (CR 9.6.9)", () => {
    // The id of the placement offer, from the same game with the move made.
    const moved = moveTo(toTurnEnd().s, "hq");
    const place = placementOffer(moved);
    expect(place).toHaveLength(1);

    const start = toTurnEnd();
    const s = act(start.s, { type: "choose_option", optionId: "decline" });

    expect(server(s, start.remote)?.root.map((c) => [c.id, c.rezzed])).toEqual([
      [ISAAC, true],
    ]);
    expect(server(s, "hq")?.root).toEqual([]);
    expect(ids(s).filter((id) => place.includes(id))).toEqual([]);
    expect(wallCounters(s)).toBe(0);
    expect(effectiveIceStrength(s, WALL)).toBe(1);
  });
});
