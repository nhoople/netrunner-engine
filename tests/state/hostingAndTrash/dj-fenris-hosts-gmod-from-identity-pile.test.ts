/**
 * DJ Fenris hosts a g-mod identity from the pile outside the game whose
 * faction does not match the Runner's identity. Written from the printed
 * text and the Comprehensive Rules alone.
 *
 * - DJ Fenris (resource, install 3): "Host a g-mod identity that does not
 *   match the faction of your identity on DJ Fenris when he is installed."
 * - CR 1.5.4a: "A player may bring any number of additional Runner identity
 *   cards along with their deck. These cards are kept in a pile outside the
 *   game."
 * - CR 1.2.4: "as much of that instruction as possible is carried out. Any
 *   parts of the instruction that are not possible to carry out are
 *   ignored."
 * - Gabriel Santiago: Consummate Professional is criminal. Steve Cambridge:
 *   Master Grifter is a criminal g-mod; Quetzal: Free Spirit and Reina Roja:
 *   Freedom Fighter are anarch g-mods.
 */
import { describe, expect, it } from "vitest";
import { applyAction } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

const PILE = "runner:outside-game-identities";
const FENRIS = "dj-fenris-1";
const QUETZAL = "quetzal-free-spirit-1";
const REINA = "reina-roja-freedom-fighter-1";
const STEVE = "steve-cambridge-master-grifter-1";

/**
 * Gabriel Santiago's game with `pile` in the pile outside the game
 * (CR 1.5.4a), DJ Fenris in the grip, at the Runner's first action.
 */
function board(pile: readonly string[]): GameState {
  const s = newGame({
    grip: ["dj-fenris"],
    runnerIdentity: "gabriel-santiago-consummate-professional",
  });
  // The Runner brings these identities along with the deck (CR 1.5.4a):
  // the pile outside the game is a zone the Runner starts the game with.
  for (const defId of pile) putCard(s, defId, PILE);
  return toRunnerAction(s);
}

/** The ids of the cards hosted on `hostId`. */
function hostedOn(s: GameState, hostId: string): string[] {
  return Object.values(s.cards)
    .filter((c) => c.hostId === hostId)
    .map((c) => c.id);
}

describe("DJ Fenris and the pile of identities (card text; CR 1.5.4a, 1.2.4)", () => {
  it("with only a criminal g-mod in the pile, DJ Fenris is installed for 3 credits, hosts nothing, opens no choice, and Steve Cambridge stays in the pile", () => {
    let s = board(["steve-cambridge-master-grifter"]);
    expect(s.runner.credits).toBe(5);
    s = runnerInstall(s, FENRIS);
    expect(s.runner.credits).toBe(2);
    expect(s.runner.installed).toContain(FENRIS);
    expect(s.pendingChoice).toBeNull();
    expect(hostedOn(s, FENRIS)).toEqual([]);
    expect(s.cards[STEVE]!.zone).toBe(PILE);
    s = toRunnerAction(s);
    expect(s.timingKey).toBe("runner.takeAction");
  });

  it("with two anarch g-mods and a criminal one in the pile, the Runner is offered the two anarch ones only; picking Reina Roja hosts her and leaves the others in the pile", () => {
    let s = board([
      "quetzal-free-spirit",
      "reina-roja-freedom-fighter",
      "steve-cambridge-master-grifter",
    ]);
    s = runnerInstall(s, FENRIS);
    expect(s.runner.credits).toBe(2);
    const choice = s.pendingChoice;
    expect(choice?.chooser).toBe("runner");
    expect(choice!.options).toHaveLength(2);
    const labels = choice!.options.map((o) => o.label);
    expect(labels.filter((l) => l.includes("Quetzal"))).toHaveLength(1);
    expect(labels.filter((l) => l.includes("Reina Roja"))).toHaveLength(1);
    expect(labels.some((l) => l.includes("Steve Cambridge"))).toBe(false);

    // Each option hosts the identity it names, and no other card.
    const outcome = (optionId: string) => {
      const r = applyAction(s, { type: "choose_option", optionId });
      expect(r.ok).toBe(true);
      return r.ok ? hostedOn(r.state, FENRIS) : [];
    };
    const reina = choice!.options.find((o) => o.label.includes("Reina Roja"))!;
    const quetzal = choice!.options.find((o) => o.label.includes("Quetzal"))!;
    expect(outcome(quetzal.id)).toEqual([QUETZAL]);

    s = act(s, { type: "choose_option", optionId: reina.id });
    expect(hostedOn(s, FENRIS)).toEqual([REINA]);
    expect(s.cards[REINA]!.hostId).toBe(FENRIS);
    expect(s.cards[QUETZAL]!.zone).toBe(PILE);
    expect(s.cards[STEVE]!.zone).toBe(PILE);
    expect(s.pendingChoice).toBeNull();
  });
});
