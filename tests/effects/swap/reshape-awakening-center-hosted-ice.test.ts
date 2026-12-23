/**
 * Reshape (printed): "Swap 2 pieces of unrezzed ice."
 * Awakening Center (printed): "You can install bioroid ice onto this upgrade
 * at no install cost. ..."
 *
 * Written from the rules and the printed text only:
 * - CR 8.8.2: "A card can only ever be swapped into a location it is
 *   normally allowed to occupy. When a player resolves a swap effect, they
 *   must observe any applicable game rules or card abilities that would
 *   affect that card in its final destination. If a swap effect would
 *   resolve while there are no legal exchanges possible, then that effect
 *   does nothing."
 * - Tāo Salonga ruling (2021-10-11): Awakening Center is only a legal
 *   location for bioroid ice; with the ice unrezzed the Runner cannot show
 *   the swap is legal. What counts is whether the Runner may see the
 *   bioroid subtype when the swap resolves, not what they know.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/**
 * The Corp's first turn: install Awakening Center in a new remote and rez
 * it, then install two Eli 1.0 (bioroid ice), unrezzed. With `hostOne`,
 * the first Eli goes onto Awakening Center and the second protects HQ;
 * otherwise the first protects R&D and the second HQ. Returns the Runner's
 * first action, with Reshape in the grip.
 */
function board(hostOne: boolean): GameState {
  let s = newGame({
    hq: ["awakening-center", "eli-1-0", "eli-1-0"],
    grip: ["reshape"],
  });
  s = corpInstall(s, "awakening-center-1", "new");
  s = rez(s, "awakening-center-1");
  s = hostOne
    ? act(s, {
        type: "basic_install",
        cardId: "eli-1-0-1",
        destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
      })
    : corpInstall(s, "eli-1-0-1", { ice: "rd" });
  s = corpInstall(s, "eli-1-0-2", { ice: "hq" });
  return toRunnerAction(endTurn(s));
}

/**
 * Play Reshape, then, while its choice is open, pick each of `ice` the
 * choice offers, in turn, as the Runner trying to swap them would.
 */
function playReshapeChoosing(s: GameState, ice: readonly string[]): GameState {
  s = play(s, "reshape-1");
  const left = [...ice];
  while (s.pendingChoice?.sourceId === "reshape-1") {
    const options = s.pendingChoice.options;
    const i = left.findIndex((id) => options.some((o) => o.id.includes(id)));
    if (i < 0) break;
    const option = options.find((o) => o.id.includes(left[i]!))!;
    left.splice(i, 1);
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return s;
}

describe("Reshape cannot swap ice onto or off Awakening Center while the Runner cannot see it is a bioroid (CR 8.8.2)", () => {
  it("with only an unrezzed bioroid hosted on Awakening Center and one unrezzed bioroid protecting HQ, Reshape does nothing: both stay where they were, unrezzed", () => {
    const start = board(true);
    // The setup reaches the case: the two Eli are the only unrezzed ice.
    expect(start.cards["eli-1-0-1"]?.zone).toBe("hosted:awakening-center-1");
    expect(start.servers.hq.ice).toEqual(["eli-1-0-2"]);
    const before = snapshot(start);

    const s = playReshapeChoosing(start, ["eli-1-0-1", "eli-1-0-2"]);

    // Reshape was played (its cost paid, the event in the heap) and left
    // nothing to answer.
    expectStateDelta(before, s, {
      "runner.credits": -3,
      "runner.discardPile": {
        from: before.runner.discardPile,
        to: [...before.runner.discardPile, "reshape-1"],
      },
    });
    expect(s.pendingChoice ?? null).toBeNull();
    // No legal exchange: neither ice moved (CR 8.8.2).
    expect(s.cards["eli-1-0-1"]?.zone).toBe("hosted:awakening-center-1");
    expect(s.cards["awakening-center-1"]?.hostedCardIds).toEqual(["eli-1-0-1"]);
    expect(s.servers.hq.ice).toEqual(["eli-1-0-2"]);
    expect(s.cards["eli-1-0-2"]?.zone).toBe(before.cards["eli-1-0-2"]?.zone);
    expect(s.cards["eli-1-0-1"]?.rezzed).toBe(false);
    expect(s.cards["eli-1-0-2"]?.rezzed).toBe(false);
  });

  it("control: with both unrezzed bioroids protecting servers (R&D and HQ), Reshape swaps them and they stay unrezzed", () => {
    const start = board(false);
    const before = snapshot(start);

    const s = playReshapeChoosing(start, ["eli-1-0-1", "eli-1-0-2"]);

    expectStateDelta(before, s, {
      "runner.credits": -3,
      "servers.rd.ice": { from: ["eli-1-0-1"], to: ["eli-1-0-2"] },
      "servers.hq.ice": { from: ["eli-1-0-2"], to: ["eli-1-0-1"] },
    });
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.cards["eli-1-0-1"]?.rezzed).toBe(false);
    expect(s.cards["eli-1-0-2"]?.rezzed).toBe(false);
  });
});
