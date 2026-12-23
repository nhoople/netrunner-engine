/**
 * Credit Crash: "Make a run. Trash the first non-agenda card you access
 * during this run at no cost. The Corp can spend credits equal to the rez or
 * play cost of the accessed card to prevent this trash."
 *
 * Accessing a card (CR 7.1) under Credit Crash: the PAD Campaign (rez cost 2,
 * trash cost 4) is trashed at no cost to the Runner, unless the Corp spends
 * 2 credits to prevent it. The choice is the Corp's ("The Corp can spend").
 * If it pays, the card stays and the Corp has 2 credits fewer; if it does
 * not, the card is trashed and neither player pays anything. A Corp without
 * 2 credits cannot spend them, so the card is trashed.
 *
 * Set up by legal moves (tests/helpers/game.ts): the Runner plays Credit
 * Crash on the remote holding the PAD Campaign.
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
  passRun,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PAD = "pad-campaign-1";
const CRASH = "credit-crash-1";

/**
 * The Runner plays Credit Crash on the remote holding a PAD Campaign and the
 * run goes on passively until a choice opens or the run ends.
 */
function crashThePad(corpCredits?: number): GameState {
  let s = newGame({ hq: ["pad-campaign"], grip: ["credit-crash"] });
  s = corpInstall(s, PAD, "new");
  const server = serverOf(s, PAD);
  s = toRunnerAction(endTurn(s));
  if (corpCredits !== undefined) {
    // Set directly: whether the Corp can spend 2 credits is what this case
    // varies, not how it came to have them.
    s.corp.credits = corpCredits;
  }
  s = act(s, { type: "play_event", cardId: CRASH, serverId: server });
  return passRun(s);
}

/** The Corp's option to spend credits to prevent the trash, or the other one. */
function corpOption(s: GameState, pay: boolean): string {
  const choice = s.pendingChoice;
  expect(choice?.chooser).toBe("corp");
  const option = choice!.options.find((o) =>
    pay ? /pay/i.test(o.label) : !/pay/i.test(o.label),
  );
  expect(option, `an option to ${pay ? "pay" : "not pay"}`).toBeDefined();
  return option!.id;
}

describe("Credit Crash: the Corp may spend the accessed card's rez cost to prevent its trash (CR 7.1)", () => {
  it("the Corp spends 2 credits: the PAD Campaign stays installed (CR 7.1)", () => {
    let s = crashThePad();
    expect(s.cards[PAD]!.zone).toMatch(/^server:remote-\d+:root$/);
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: corpOption(s, true) });
    expectStateDelta(before, s, { "corp.credits": -2 });
    expect(s.cards[PAD]!.zone).toBe(before.cards[PAD]!.zone);
    expect(s.runner.credits).toBe(before.runner.credits);
    s = toRunnerAction(s);
    expect(s.cards[PAD]!.zone).toBe(before.cards[PAD]!.zone);
  });

  it("control: the Corp does not spend: the PAD Campaign is trashed at no cost to the Runner (CR 7.1, 1.19.1)", () => {
    let s = crashThePad();
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: corpOption(s, false) });
    expectStateDelta(before, s, {
      [`cards.${PAD}.zone`]: { to: "corp:archives" },
    });
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("a Corp with 1 credit cannot spend 2: the PAD Campaign is trashed at no cost (CR 1.16.1)", () => {
    let s = crashThePad(1);
    if (s.pendingChoice) {
      // A choice may be shown, but it cannot offer to pay 2 with 1 credit.
      const options = s.pendingChoice.options;
      expect(options.filter((o) => /pay/i.test(o.label))).toEqual([]);
      s = act(s, { type: "choose_option", optionId: options[0]!.id });
    }
    const after = toRunnerAction(s);
    expect(after.cards[PAD]!.zone).toBe("corp:archives");
    expect(after.corp.credits).toBe(1);
  });
});
