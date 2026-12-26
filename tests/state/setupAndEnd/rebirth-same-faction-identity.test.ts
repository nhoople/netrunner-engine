/**
 * Rebirth switches the Runner's identity with another identity of the same
 * faction from the pile outside the game, and the new identity's base link
 * is the Runner's link. Expected values come from the printed text and the
 * Comprehensive Rules (v26.03) alone.
 *
 * - Rebirth: "Switch your identity with another identity from the same
 *   faction. Remove Rebirth from the game instead of trashing it."
 * - CR 1.5.4a: "A player may bring any number of additional Runner identity
 *   cards along with their deck. These cards are kept in a pile outside the
 *   game." CR 1.5.4b: "If an identity card leaves the play area, it must be
 *   returned to the pile outside the game."
 * - CR 2.9.1: "Base link is a number appearing near the top-left of Runner
 *   identity cards". Printed: Reina Roja: Freedom Fighter (anarch) link 1;
 *   Hoshiko Shiro: Untold Protagonist (anarch) link 0; Valencia Estevez:
 *   The Angel of Cayambe (anarch) link 0; Gabriel Santiago: Consummate
 *   Professional (criminal) link 0.
 *
 * The game is set up with `setupGame` rather than `newGame`: `newGame`
 * swaps the identity in after the game is made, and the Runner's link then
 * stays at the default identity's 0, not Reina Roja's 1.
 */
import { describe, expect, it } from "vitest";
import { legalActions, setupGame } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { act, play, toRunnerAction } from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";
import { atCorpAction, drive, must } from "../../rulings/rulings-helpers.js";

const HOSHIKO = "hoshiko-shiro-untold-protagonist";
const VALENCIA = "valencia-estevez-the-angel-of-cayambe";
const GABRIEL = "gabriel-santiago-consummate-professional";
const WHIZZARD = "whizzard-master-gamer";
const OUTSIDE = "runner:outside-game-identities";

function deck(prefix: string, defId: string, n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, defId }));
}

/**
 * A game set up from two decks (CR 1.6) with Reina Roja as the Runner's
 * identity and `extra` identities in the pile outside the game (CR 1.5.4a),
 * Rebirth in the grip, at the Runner's first action. Returns the state and
 * the ids of the extra identities, in the order given.
 */
function reinaWith(extra: readonly string[]): {
  s: GameState;
  reina: string;
  ids: string[];
} {
  let s = setupGame({
    corp: {
      identityId: "haas-bioroid-precision-design",
      cards: deck("c", "hedge-fund", 45),
    },
    runner: {
      identityId: "reina-roja-freedom-fighter",
      cards: deck("r", "sure-gamble", 45),
    },
    random: () => 0.5,
  });
  const ids = extra.map((defId) => putCard(s, defId, OUTSIDE).id);
  putCard(s, "rebirth", "runner:grip", { id: "rebirth-1" });
  for (let i = 0; i < 4; i++) {
    const keep = legalActions(s).find((a) => a.type === "keep_starting_hand");
    if (!keep) break;
    s = must(s, keep);
  }
  s = drive(s, atCorpAction);
  s = toRunnerAction(s);
  const reina = s.runner.identityId;
  expect(s.cards[reina]!.defId).toBe("reina-roja-freedom-fighter");
  expect(engineIdView(s, "runner").self.link, "Reina Roja's link").toBe(1);
  return { s, reina, ids };
}

/** The Runner's identity and link, as each seat sees them. */
function identityAndLink(s: GameState) {
  const runner = engineIdView(s, "runner").self;
  const corp = engineIdView(s, "corp").opponent;
  return {
    runner: { identity: runner.identityId, link: runner.link },
    corp: { identity: corp.identityId, link: corp.link },
  };
}

const seen = (identity: string, link: number) => ({
  runner: { identity, link },
  corp: { identity, link },
});

describe("Rebirth switches to a same-faction identity and sets the new link (Rebirth card text, CR 1.5.4, 1.5.4a, 2.9.1)", () => {
  it("with one same-faction identity outside the game, Hoshiko Shiro becomes the identity with no choice offered, and the Runner's link is 0 (was 1)", () => {
    const { s: start, reina, ids } = reinaWith([HOSHIKO]);
    const s = play(start, "rebirth-1");
    expect(s.pendingChoice, "no choice offered").toBeNull();
    expect(identityAndLink(s)).toEqual(seen(ids[0]!, 0));
    expect(
      s.cards[reina]!.zone,
      "Reina Roja goes to the pile (CR 1.5.4b)",
    ).toBe(OUTSIDE);
  });

  it("with several identities outside the game, the Runner is offered exactly the two anarch ones, not Gabriel Santiago; the one offered second becomes the identity, Reina Roja goes to the pile, and the link is 0", () => {
    const { s: start, reina, ids } = reinaWith([HOSHIKO, VALENCIA, GABRIEL]);
    const [hoshiko, valencia, gabriel] = ids as [string, string, string];
    let s = play(start, "rebirth-1");
    const choice = s.pendingChoice;
    expect(choice?.chooser).toBe("runner");
    expect(choice?.options).toHaveLength(2);
    const labels = choice!.options.map((o) => o.label).join(" | ");
    expect(labels).toContain("Hoshiko Shiro");
    expect(labels).toContain("Valencia Estevez");
    expect(labels).not.toContain("Gabriel Santiago");

    // Which identity card the option offered second names.
    const second = choice!.options[1]!;
    const named = [hoshiko, valencia].filter((id) => second.id.includes(id));
    expect(named, "the second option names one identity").toHaveLength(1);
    const picked = named[0]!;
    const other = picked === hoshiko ? valencia : hoshiko;

    s = act(s, { type: "choose_option", optionId: second.id });
    expect(s.pendingChoice).toBeNull();
    expect(identityAndLink(s)).toEqual(seen(picked, 0));
    expect(
      s.cards[reina]!.zone,
      "Reina Roja goes to the pile (CR 1.5.4b)",
    ).toBe(OUTSIDE);
    expect(s.cards[other]!.zone).toBe(OUTSIDE);
    expect(s.cards[gabriel]!.zone).toBe(OUTSIDE);
  });

  it("control: with no same-faction identity outside the game (only Gabriel Santiago, criminal), Rebirth changes nothing and leaves nothing open: Reina Roja, link 1, and the Runner takes a credit with the next click", () => {
    const { s: start, reina, ids } = reinaWith([GABRIEL]);
    let s = play(start, "rebirth-1");
    expect(s.pendingChoice, "no choice open").toBeNull();
    expect(identityAndLink(s)).toEqual(seen(reina, 1));
    expect(s.cards[ids[0]!]!.zone).toBe(OUTSIDE);

    const before = snapshot(s);
    s = act(s, { type: "basic_gain_credit" });
    expectStateDelta(before, s, { "runner.credits": 1, "runner.clicks": -1 });
  });
});

describe("Rebirth and an identity's recurring credits", () => {
  it("Whizzard's credits arrive as Whizzard becomes the identity, and go back to the bank as Whizzard leaves play (CR 1.10.5b, 1.12.1)", () => {
    const { s, reina, ids } = reinaWith([WHIZZARD]);
    const whizzard = ids[0]!;
    // A second Rebirth, to switch back.
    putCard(s, "rebirth", "runner:grip", { id: "rebirth-2" });
    const after = play(s, "rebirth-1");
    expect(after.runner.identityId).toBe(whizzard);
    expect(after.cards[whizzard]!.recurringCredits).toBe(3);

    const back = play(after, "rebirth-2");
    expect(back.runner.identityId).toBe(reina);
    expect(back.cards[whizzard]!.zone).toBe(OUTSIDE);
    expect(back.cards[whizzard]!.recurringCredits ?? 0).toBe(0);
  });
});
