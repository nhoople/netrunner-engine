/**
 * Detente hosts a card from HQ at random, faceup, on a successful HQ run.
 * Written from the printed text and the Comprehensive Rules alone.
 *
 * - Detente (hardware, console, install 3): "The first time each turn you
 *   make a successful run on HQ, you may host 1 card from HQ at random
 *   faceup on this hardware. (It is not installed or rezzed.)"
 * - CR 1.13.2a: "If an ability instructs a player to host a card that is not
 *   installed without reference to installing it, the hosted card does not
 *   become installed."
 * - CR 1.21.1: "Faceup cards are freely visible to all players."
 * - CR 10.2.2a: cards in HQ are hidden information; a card that leaves HQ
 *   faceup is not.
 * - CR 1.2.4: "as much of that instruction as possible is carried out."
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { seedRng } from "../../../src/state/rng.js";

const DETENTE = "detente-1";
const HEDGE_FUND = "hedge-fund-1";
const ICE_WALL = "ice-wall-1";

/**
 * HQ holding exactly `hq` (the Corp's default card leaves the game), the
 * random stream seeded with `seed` as a host seeds a match, Detente
 * installed, and the Runner's successful HQ run at Detente's offer.
 */
function atOffer(hq: readonly string[], seed = 1): GameState {
  let s = newGame({ grip: ["detente"], hq: ["hedge-fund", "ice-wall"] });
  // HQ is a zone the Corp starts the game with; it holds only the cards
  // named, after the Corp's mandatory draw.
  setZone(s, "corp:hq", hq);
  seedRng(s, seed);
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, DETENTE);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = passRun(s);
  expect(s.run).not.toBeNull();
  return s;
}

/** Detente's offer: the option that hosts a card, by its label. */
function hostOption(s: GameState): string {
  const choice = s.pendingChoice;
  expect(choice?.chooser).toBe("runner");
  const host = choice!.options.filter((o) => /host/i.test(o.label));
  expect(host).toHaveLength(1);
  return host[0]!.id;
}

/** The ids of the cards hosted on Detente. */
function hosted(s: GameState): string[] {
  return Object.values(s.cards)
    .filter((c) => c.hostId === DETENTE)
    .map((c) => c.id);
}

describe("Detente hosts a random HQ card faceup (card text; CR 1.13.2a, 1.21.1, 10.2.2a)", () => {
  it("choosing to host moves 1 of the 2 HQ cards onto Detente faceup, not installed and not rezzed, and leaves 1 card in HQ", () => {
    let s = atOffer([HEDGE_FUND, ICE_WALL]);
    s = act(s, { type: "choose_option", optionId: hostOption(s) });
    const onDetente = hosted(s);
    expect(onDetente).toHaveLength(1);
    const card = s.cards[onDetente[0]!]!;
    expect([HEDGE_FUND, ICE_WALL]).toContain(card.id);
    expect(card.faceup).toBe(true);
    expect(card.rezzed).toBe(false);
    expect(s.runner.installed).not.toContain(card.id);
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.hand).not.toContain(card.id);
  });

  it.skip("the hosted card is faceup, so both the Runner's and the Corp's views show it (CR 1.21.1; filed, area 13)", () => {
    let s = atOffer([HEDGE_FUND, ICE_WALL]);
    s = act(s, { type: "choose_option", optionId: hostOption(s) });
    const id = hosted(s)[0]!;
    const runner = engineIdView(s, "runner");
    const corp = engineIdView(s, "corp");
    // HQ is hidden from the Runner; the Corp's own hand lists HQ. Outside
    // HQ, the card shows only where Detente hosts it.
    const corpOutsideHq = { ...corp, self: { ...corp.self, hand: [] } };
    expect(JSON.stringify(runner), "the Runner's view").toContain(`"${id}"`);
    expect(JSON.stringify(corpOutsideHq), "the Corp's view").toContain(
      `"${id}"`,
    );
  });

  it("over 20 seeds, each of Hedge Fund and Ice Wall is the hosted card at least once", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      let s = atOffer([HEDGE_FUND, ICE_WALL], seed);
      s = act(s, { type: "choose_option", optionId: hostOption(s) });
      const onDetente = hosted(s);
      expect(onDetente).toHaveLength(1);
      seen.add(onDetente[0]!);
    }
    expect([...seen].sort()).toEqual([HEDGE_FUND, ICE_WALL].sort());
  });

  it("with HQ empty, choosing to host hosts nothing and the run ends normally (CR 1.2.4)", () => {
    let s = atOffer([]);
    expect(s.corp.hand).toEqual([]);
    s = act(s, { type: "choose_option", optionId: hostOption(s) });
    expect(hosted(s)).toEqual([]);
    if (s.run) s = passRun(s);
    expect(s.run).toBeNull();
    s = toRunnerAction(s);
    expect(s.timingKey).toBe("runner.takeAction");
    expect(hosted(s)).toEqual([]);
  });
});
