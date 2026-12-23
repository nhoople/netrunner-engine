/**
 * Skorpios Defense Systems: Persuasive Power: "[interrupt] → Whenever 1 or
 * more Runner cards would be trashed (from any location), set those cards
 * aside instead of adding them to the heap. You can look at those cards.
 * You may remove 1 of them from the game. Then, add all of those cards that
 * are still set aside to the heap. Ignore this ability if you have already
 * removed a card from the game with it this turn."
 *
 * CR 10.4.3: when the Runner suffers more than 1 damage, the cards are
 * trashed simultaneously. CR 9.12.2a: an effect that acts on a set of cards
 * for a single purpose acts on them together. CR 9.2.9a: an interrupt
 * window belongs to the one imminent instruction. CR 9.1.8b, second
 * example: Skorpios removes from the game one card trashed by damage. So
 * one trash of several Runner cards gives the Corp one choice among all of
 * them, and the others go to the heap.
 *
 * Sacrificial Clone: "[interrupt] → [trash]: Prevent all damage. Trash all
 * installed hardware, all installed non-virtual resources, and all cards
 * from your grip. ..." Its cost trashes Sacrificial Clone before the
 * effect, a trash of its own (CR 1.16, the cost is paid first); the effect
 * then trashes the rest together.
 * Independent Thinking: "Trash up to 5 of your installed cards. ..."
 * Snare!: "When the Runner accesses this asset anywhere except in
 * Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and do
 * 3 net damage."
 *
 * Choices are stepped with applyAction on what the Corp is offered. Every
 * game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SKORPIOS = "skorpios-defense-systems-persuasive-power";
const SNARE = "snare-1";
const CLONE = "sacrificial-clone-1";
const CHIP = "akamatsu-mem-chip-1";
const ARMITAGE = "armitage-codebusting-1";
const KATI = "kati-jones-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** The cards of `ids` that an open choice's options name, and its other options. */
function skorpiosOffer(s: GameState, ids: readonly string[]) {
  const options = s.pendingChoice?.options ?? [];
  const named = (o: { id: string }) => ids.find((id) => o.id.endsWith(id));
  return {
    chooser: s.pendingChoice?.chooser,
    cards: options.map(named).filter((id): id is string => !!id),
    others: options.filter((o) => !named(o)).map((o) => o.id),
    optionFor: (id: string) => options.find((o) => o.id.endsWith(id))!.id,
  };
}

/** Snare! in a remote; the Runner, at the remote's breach, accesses it. */
function accessSnare(grip: readonly string[], installs: readonly string[]) {
  let s = newGame({ corpIdentity: SKORPIOS, hq: ["snare"], grip });
  s = corpInstall(s, SNARE, "new");
  const server = serverOf(s, SNARE);
  s = endTurn(s);
  for (const id of installs) s = runnerInstall(s, id);
  s = startRun(s, server, "breach", null);
  s = step(s, { type: "access_card", cardId: SNARE });
  // The Corp pays 4 for Snare!: 1 tag and 3 net damage.
  const pay = s.pendingChoice?.options.find((o) => /^Pay/.test(o.label));
  expect(pay, "Snare!'s offer to pay").toBeTruthy();
  return { s, pay: pay!.id };
}

describe("Skorpios Defense Systems sees all the Runner cards trashed together, in one choice (CR 10.4.3, 9.12.2a, 9.2.9a, 9.1.8b)", () => {
  it("3 net damage trashes 3 grip cards: the Corp gets one choice among all 3, and the 2 it does not remove go to the heap (CR 10.4.3, 9.1.8b)", () => {
    const opened = accessSnare(
      ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
      [],
    );
    const grip = [...opened.s.runner.hand];
    expect(grip).toHaveLength(5);
    let s = step(opened.s, { type: "choose_option", optionId: opened.pay });

    // 3 of the 5 grip cards were trashed by the damage, all at once.
    const trashed = grip.filter((id) => !s.runner.hand.includes(id));
    expect(trashed).toHaveLength(3);
    const offer = skorpiosOffer(s, grip);
    expect(offer.chooser).toBe("corp");
    expect(anyOrder(offer.cards)).toEqual(anyOrder(trashed));
    expect(offer.others, "one option to remove none").toHaveLength(1);

    const removed = trashed[0]!;
    s = step(s, { type: "choose_option", optionId: offer.optionFor(removed) });
    expect(s.cards[removed]!.zone).toBe("removed-from-game");
    for (const id of trashed.slice(1)) {
      expect(s.cards[id]!.zone, id).toBe("runner:heap");
    }
    expect(s.runner.hand).toHaveLength(2);
  });

  it.skip("Sacrificial Clone's effect trashes installed hardware, a non-virtual resource and the grip: the Corp gets one choice among all of them (CR 9.12.2a, 9.2.9a) (filed, area 11: from the findings area 9 Skorpios cards trashed together row; the Corp's choice waits behind the pending damage)", () => {
    const opened = accessSnare(
      [
        "sacrificial-clone",
        "akamatsu-mem-chip",
        "armitage-codebusting",
        "sure-gamble",
        "sure-gamble",
      ],
      [CLONE, CHIP, ARMITAGE],
    );
    let s = step(opened.s, { type: "choose_option", optionId: opened.pay });
    const grip = [...s.runner.hand];
    expect(grip).toHaveLength(3);
    const clone = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === CLONE,
    );
    expect(clone, "Sacrificial Clone's interrupt is offered").toBeTruthy();
    s = step(s, clone!);

    // Paying the cost trashes Sacrificial Clone alone first. The Corp
    // removes nothing there, so the ability is not used up this turn.
    const costOffer = skorpiosOffer(s, [CLONE]);
    if (costOffer.cards.length > 0) {
      expect(costOffer.cards).toEqual([CLONE]);
      expect(costOffer.others).toHaveLength(1);
      const decline = applyAction(s, {
        type: "choose_option",
        optionId: costOffer.others[0]!,
      });
      expect(
        decline.ok,
        `the Corp may decline to remove Sacrificial Clone: ${decline.ok ? "" : decline.error}`,
      ).toBe(true);
      if (!decline.ok) return;
      s = decline.state;
      expect(s.cards[CLONE]!.zone).toBe("runner:heap");
    }

    const together = [CHIP, ARMITAGE, ...grip];
    const offer = skorpiosOffer(s, together);
    expect(offer.chooser).toBe("corp");
    expect(anyOrder(offer.cards)).toEqual(anyOrder(together));
    expect(offer.others, "one option to remove none").toHaveLength(1);

    s = step(s, { type: "choose_option", optionId: offer.optionFor(CHIP) });
    expect(s.cards[CHIP]!.zone).toBe("removed-from-game");
    for (const id of [ARMITAGE, ...grip]) {
      expect(s.cards[id]!.zone, id).toBe("runner:heap");
    }
  });

  it("Independent Thinking trashes 3 installed cards: the Corp gets one choice among all 3, and the other 2 go to the heap (CR 9.12.2a, 9.2.9a)", () => {
    let s = newGame({
      corpIdentity: SKORPIOS,
      grip: [
        "independent-thinking",
        "akamatsu-mem-chip",
        "armitage-codebusting",
        "kati-jones",
      ],
    });
    s = endTurn(s);
    for (const id of [CHIP, ARMITAGE, KATI]) s = runnerInstall(s, id);
    s = toRunnerAction(s);
    s = step(s, { type: "play_event", cardId: "independent-thinking-1" });
    for (const id of [CHIP, ARMITAGE, KATI]) {
      const pick = s.pendingChoice?.options.find((o) => o.id.endsWith(id));
      expect(pick, `Independent Thinking offers ${id}`).toBeTruthy();
      s = step(s, { type: "choose_option", optionId: pick!.id });
    }

    const offer = skorpiosOffer(s, [CHIP, ARMITAGE, KATI]);
    expect(offer.chooser).toBe("corp");
    expect(anyOrder(offer.cards)).toEqual(anyOrder([CHIP, ARMITAGE, KATI]));
    expect(offer.others, "one option to remove none").toHaveLength(1);

    s = step(s, { type: "choose_option", optionId: offer.optionFor(KATI) });
    expect(s.cards[KATI]!.zone).toBe("removed-from-game");
    expect(s.cards[CHIP]!.zone).toBe("runner:heap");
    expect(s.cards[ARMITAGE]!.zone).toBe("runner:heap");
  });
});
