/**
 * Counter Surveillance: its accesses are a set number, not a breach, and
 * cards in Archives accessed this way are turned faceup (written from the
 * rules and the printed text alone, TL-backfill-2).
 *
 * Counter Surveillance: "[click], [trash]: Run any server. If successful,
 * instead of breaching the attacked server, pay X[credit] if able, where X
 * is equal to the number of tags you have. If you do, choose a number less
 * than or equal to X. Access that many cards in and/or in the root of the
 * attacked server."
 *
 * CR 7.1.10: "One card, Counter Surveillance, instructs the Runner to
 * access a certain number of cards from a server without mentioning a
 * breach. The procedure for these accesses follows the normal rules for
 * breaching that server except: there is no random access limit if the
 * server is HQ or R&D; and the procedure ends once the designated number of
 * cards have been chosen for access."
 * CR 7.3.2: "When the Runner breaches Archives, all the facedown cards in
 * the Corp's discard pile are turned faceup before the Runner accesses any
 * cards." (CR 7.5.2, the step of the breach procedure 7.1.10 follows.)
 *
 * Mwanza City Grid (root of HQ): "Whenever the Runner breaches this server,
 * they access 3 additional cards. When the breach ends, gain 2[credit] for
 * each time the Runner accessed a card during that breach." HQ is not
 * breached, so neither part applies: the Runner accesses the 1 card chosen,
 * and the Corp gains nothing.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

const SURVEILLANCE = "counter-surveillance-1";
const MWANZA = "mwanza-city-grid-1";

/**
 * Mwanza City Grid rezzed in the root of HQ; HQ over the Corp's hand size,
 * so the Corp discards 2 cards facedown at the end of its turn (CR 5.6.4);
 * Counter Surveillance installed and the Runner with 1 tag.
 */
function board(): GameState {
  let s = newGame({
    hq: [
      "mwanza-city-grid",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
    ],
    grip: ["counter-surveillance"],
  });
  setZone(s, "runner:grip", [SURVEILLANCE]);
  s = corpInstall(s, MWANZA, { root: "hq" });
  s = rez(s, MWANZA);
  s = endTurn(s);
  s = runnerInstall(s, SURVEILLANCE);
  // One tag, so X is 1: how the Runner got it is not what this test is about.
  s.runner.tags = 1;
  return toRunnerAction(s);
}

/**
 * Use Counter Surveillance on `server`, choose to pay and access `count`
 * cards, and play the run to its end, accessing what is offered. Returns
 * the number of cards the Runner accessed (access actions taken) and the
 * cards they chose by name.
 */
function surveil(
  s: GameState,
  server: "hq" | "archives",
  count: number,
): { state: GameState; accesses: number; chosen: string[] } {
  s = act(s, {
    type: "use_paid_ability",
    cardId: SURVEILLANCE,
    abilityId: "counter-surveillance-run",
  });
  s = act(s, { type: "choose_option", optionId: `run:${server}` });
  let accesses = 0;
  const chosen: string[] = [];
  for (let i = 0; i < 80 && (s.run || s.pendingChoice); i++) {
    const options = s.pendingChoice?.options ?? [];
    const option =
      options.find((o) => o.label === "Counter Surveillance") ??
      options.find((o) => o.id === `access:${count}`) ??
      options[0];
    const legal = legalActions(s);
    const next: Action | undefined = option
      ? { type: "choose_option", optionId: option.id }
      : (legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window"));
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    if (next.type === "access_card") {
      accesses++;
      chosen.push(next.cardId);
    }
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
  }
  if (s.run) throw new Error("the run did not end");
  return { state: s, accesses, chosen };
}

describe("Counter Surveillance's accesses are not a breach (CR 7.1.10)", () => {
  it("on HQ with 1 tag, the Runner pays 1 credit and accesses exactly 1 card: Mwanza City Grid adds no access", () => {
    const s = board();
    const credits = s.runner.credits;
    const { state, accesses } = surveil(s, "hq", 1);
    expect(accesses).toBe(1);
    expect(state.runner.credits).toBe(credits - 1);
  });

  it('on HQ, Mwanza City Grid\'s "when the breach ends" gain does not fire: the Corp gains no credits', () => {
    const s = board();
    const credits = s.corp.credits;
    const { state } = surveil(s, "hq", 1);
    expect(state.corp.credits).toBe(credits);
  });

  it("control: a run on HQ that breaches it gives the Corp 2 credits for each card accessed", () => {
    let s = board();
    const credits = s.corp.credits;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    expect(s.corp.credits).toBeGreaterThan(credits);
    expect((s.corp.credits - credits) % 2).toBe(0);
  });
});

describe("Cards in Archives accessed with Counter Surveillance are turned faceup (CR 7.1.10, 7.3.2)", () => {
  it("the 2 cards the Corp discarded facedown are hidden from the Runner before, and the card the Runner accesses is faceup after", () => {
    const s = board();
    const discarded = [...s.corp.discardPile];
    expect(discarded).toHaveLength(2);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toEqual([]);
    const { state, accesses, chosen } = surveil(s, "archives", 1);
    expect(accesses).toBe(1);
    expect(discarded).toContain(chosen[0]);
    expect(engineIdView(state, "runner").opponent.discardPileFaceup).toContain(
      chosen[0],
    );
  });

  it("every facedown card in Archives is turned faceup, as in a breach of Archives, though only 1 is accessed", () => {
    const s = board();
    const discarded = [...s.corp.discardPile];
    expect(discarded).toHaveLength(2);
    const { state, accesses } = surveil(s, "archives", 1);
    expect(accesses).toBe(1);
    expect(
      [...engineIdView(state, "runner").opponent.discardPileFaceup].sort(),
    ).toEqual([...discarded].sort());
  });
});
