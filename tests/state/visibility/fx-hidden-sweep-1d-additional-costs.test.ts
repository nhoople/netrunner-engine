/**
 * A cost that cannot be paid in full is not offered: the play or the
 * ability cannot be used, and nothing of the cost is paid. A facedown
 * installed Runner card has no card type or subtype, so it can never be
 * the program, connection or hardware such a cost asks for.
 *
 * - CR 1.16.1: "If a player cannot pay the full cost of an action or
 *   ability all at once with cards and counters they control, they cannot
 *   use the effect associated with that cost."
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect." CR 1.16.10b: "If they
 *   cannot pay for all of the costs at once, then they do not pay any of
 *   the costs and the corresponding effects cannot occur."
 * - CR 1.16.9: "The trigger cost of each paid ability is the first part of
 *   that ability's text. It is followed by a colon (:) and then the
 *   ability's effect."
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - Scavenge: "As an additional cost to play this event, trash 1 installed
 *   program."
 * - The Price of Freedom: "As an additional cost to play this event, trash
 *   1 installed connection resource."
 * - Trade-In: "As an additional cost to play this event, trash an installed
 *   piece of hardware."
 * - Rosetta 2.0: "[click], remove an installed program from the game:
 *   Search your stack for a non-virus program, shuffle your stack, then
 *   install that program, lowering the install cost by the cost of the
 *   program removed from the game."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]:
 *   Install the top 3 cards of your stack facedown."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. When a facedown card is wanted, on the Runner's
 * first turn Hunting Grounds is installed and trashed to install the top 3
 * cards of the stack facedown: the card under test (on top) and two Sure
 * Gamble. The faceup cards are then installed from the grip, and the game
 * goes on to the Runner's second turn.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HG = "hunting-grounds-1";

interface Built {
  s: GameState;
  /** The card Hunting Grounds installed facedown, when one was asked for. */
  x: string | undefined;
  /** The cards installed faceup from the grip, in the order asked. */
  faceup: string[];
  /** The cards kept in the grip, in the order asked. */
  grip: string[];
}

interface Deal {
  /** On top of the stack, installed facedown by Hunting Grounds. */
  facedown?: string;
  /** Installed faceup from the grip, in this order. */
  faceup?: readonly string[];
  /** Kept in the grip. */
  grip?: readonly string[];
  /** The rest of the stack, under the cards Hunting Grounds installs. */
  stack?: readonly string[];
}

/**
 * At the Runner's second turn's first action: on the first turn, when
 * `facedown` is given, Hunting Grounds installed it and two Sure Gamble
 * facedown; then the `faceup` cards were installed from the grip.
 */
function build(deal: Deal): Built {
  const faceupDefs = deal.faceup ?? [];
  const gripDefs = deal.grip ?? [];
  const hg = deal.facedown ? ["hunting-grounds"] : [];
  let s = newGame({
    grip: [...hg, ...faceupDefs, ...gripDefs],
    stack: [
      ...(deal.facedown ? [deal.facedown, "sure-gamble", "sure-gamble"] : []),
      ...(deal.stack ?? []),
    ],
  });
  const dealt = s.runner.hand.slice(
    -(hg.length + faceupDefs.length + gripDefs.length),
  );
  const x = deal.facedown ? s.runner.deck[0] : undefined;
  const faceup = dealt.slice(hg.length, hg.length + faceupDefs.length);
  const grip = dealt.slice(hg.length + faceupDefs.length);
  // Only the dealt cards in the grip (the placeholder card leaves the game).
  setZone(s, "runner:grip", dealt);
  s = toRunnerAction(endTurn(s));
  // Enough credits for every install and play here; how the Runner got
  // them is not what this file is about.
  s.runner.credits = 30;
  if (x) {
    s = runnerInstall(s, HG);
    s = act(s, {
      type: "use_paid_ability",
      cardId: HG,
      abilityId: "hunting-grounds-install",
    });
    if (s.cards[x]?.zone !== "runner:installed" || s.cards[x]?.faceup) {
      throw new Error(`${x} is not installed facedown`);
    }
  }
  for (const id of faceup) s = runnerInstall(s, id);
  for (const id of faceup) {
    if (s.cards[id]?.zone !== "runner:installed" || !s.cards[id]?.faceup) {
      throw new Error(`${id} is not installed faceup`);
    }
  }
  s = toRunnerAction(endTurn(s));
  return { s, x, faceup, grip };
}

function listed(s: GameState, action: Action): boolean {
  const want = JSON.stringify(action);
  return legalActions(s).some((a) => {
    const fields = Object.fromEntries(
      Object.keys(action).map((k) => [k, (a as Record<string, unknown>)[k]]),
    );
    return JSON.stringify(fields) === want;
  });
}

/**
 * Answer each open choice with an option naming `prefer`, else the first,
 * until `done` holds or no choice is open. Returns the ids of every option
 * the Runner was offered on the way.
 */
function answer(
  s: GameState,
  prefer: string | undefined,
  done: (s: GameState) => boolean = () => false,
): { s: GameState; offered: string[] } {
  const offered: string[] = [];
  for (let i = 0; i < 10 && s.pendingChoice && !done(s); i++) {
    const options =
      engineIdView(s, s.pendingChoice.chooser).pendingChoice?.options ?? [];
    offered.push(...options.map((o) => o.id));
    const option =
      (prefer ? options.find((o) => o.id.includes(prefer)) : undefined) ??
      options[0];
    if (!option) break;
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return { s, offered };
}

/**
 * applyAction refuses `action`, and trying it (answering whatever it opens)
 * spends no click and no credit and leaves `stay` where it was.
 */
function expectRefusedAndNothingPaid(
  s: GameState,
  action: Action,
  stay: readonly string[],
): void {
  const r = applyAction(s, action);
  expect(r.ok, `${JSON.stringify(action)} accepted`).toBe(false);
  const after = r.ok ? answer(r.state, undefined).s : s;
  expect(after.runner.clicks, "Runner's clicks").toBe(s.runner.clicks);
  expect(after.runner.credits, "Runner's credits").toBe(s.runner.credits);
  for (const id of stay) {
    expect(after.cards[id]?.zone, `${id}'s zone`).toBe(s.cards[id]?.zone);
  }
}

const playEvent = (cardId: string): Action => ({ type: "play_event", cardId });

// ---------------------------------------------------- the two events alike

describe.each([
  {
    title: "Scavenge",
    event: "scavenge",
    what: "program",
    real: "corroder",
    realName: "Corroder",
  },
  {
    title: "The Price of Freedom",
    event: "the-price-of-freedom",
    what: "connection resource",
    real: "kati-jones",
    realName: "Kati Jones",
  },
])(
  "$title cannot be played without an installed $what to trash for its additional cost (CR 1.16.10b, 8.1.4a)",
  ({ title, event, real, realName }) => {
    it(`with nothing installed, legalActions does not list ${title} (CR 1.16.10b)`, () => {
      const b = build({ grip: [event] });
      expect(listed(b.s, playEvent(b.grip[0]!)), `${title} listed`).toBe(false);
    });

    it(`with nothing installed, applyAction refuses to play ${title}, and no click or credit is spent (CR 1.16.10b)`, () => {
      const b = build({ grip: [event] });
      expectRefusedAndNothingPaid(b.s, playEvent(b.grip[0]!), b.grip);
    });

    it(`with only facedown cards installed (${realName} underneath one), legalActions does not list ${title} (CR 8.1.4a, 1.16.10b)`, () => {
      const b = build({ facedown: real, grip: [event] });
      expect(listed(b.s, playEvent(b.grip[0]!)), `${title} listed`).toBe(false);
    });

    it(`with only facedown cards installed (${realName} underneath one), applyAction refuses to play ${title}, no click or credit is spent, and ${realName} stays installed facedown (CR 8.1.4a, 1.16.10b)`, () => {
      const b = build({ facedown: real, grip: [event] });
      expectRefusedAndNothingPaid(b.s, playEvent(b.grip[0]!), [
        b.x!,
        ...b.grip,
      ]);
    });

    it(`control: with ${realName} installed faceup, ${title} is listed and may be played, and playing it trashes ${realName} (CR 1.16.10)`, () => {
      const b = build({ faceup: [real], grip: [event] });
      const card = b.grip[0]!;
      expect(listed(b.s, playEvent(card)), `${title} listed`).toBe(true);
      expect(applyAction(b.s, playEvent(card)).ok, `${title} played`).toBe(
        true,
      );
      const before = snapshot(b.s);
      const after = answer(
        act(b.s, playEvent(card)),
        b.faceup[0],
        (s) => s.cards[b.faceup[0]!]?.zone !== "runner:installed",
      ).s;
      expectStateDelta(before, after, {
        [`cards.${b.faceup[0]}.zone`]: {
          from: "runner:installed",
          to: "runner:heap",
        },
      });
    });
  },
);

// ---------------------------------------------------------------- Trade-In

describe("Trade-In is not listed without an installed piece of hardware to trash for its additional cost (CR 1.16.10b, 8.1.4a)", () => {
  const EVENT = "trade-in";

  it("with nothing installed, legalActions does not list Trade-In (CR 1.16.10b)", () => {
    const b = build({ grip: [EVENT] });
    expect(listed(b.s, playEvent(b.grip[0]!)), "Trade-In listed").toBe(false);
  });

  it("with only facedown cards installed (Dyson Mem Chip underneath one), legalActions does not list Trade-In (CR 8.1.4a, 1.16.10b)", () => {
    const b = build({ facedown: "dyson-mem-chip", grip: [EVENT] });
    expect(listed(b.s, playEvent(b.grip[0]!)), "Trade-In listed").toBe(false);
  });

  it("control: with Akamatsu Mem Chip installed faceup, legalActions lists Trade-In (CR 1.16.10)", () => {
    const b = build({ faceup: ["akamatsu-mem-chip"], grip: [EVENT] });
    expect(listed(b.s, playEvent(b.grip[0]!)), "Trade-In listed").toBe(true);
  });
});

// ------------------------------------------------------------- Rosetta 2.0

describe("Rosetta 2.0: removing an installed program from the game is part of its cost (CR 1.16.1, 1.16.9, 8.1.4a)", () => {
  const use = (rosetta: string): Action => ({
    type: "use_paid_ability",
    cardId: rosetta,
    abilityId: "rosetta-2-0-search",
  });

  it("with no program installed, Rosetta 2.0's ability is not listed (CR 1.16.1)", () => {
    const b = build({ faceup: ["rosetta-2-0"] });
    expect(listed(b.s, use(b.faceup[0]!)), "Rosetta 2.0 listed").toBe(false);
  });

  it("with no program installed, applyAction refuses Rosetta 2.0's ability, and no click or credit is spent (CR 1.16.1)", () => {
    const b = build({ faceup: ["rosetta-2-0"] });
    expectRefusedAndNothingPaid(b.s, use(b.faceup[0]!), b.faceup);
  });

  it("with only Corroder installed facedown, Rosetta 2.0's ability is not listed (CR 8.1.4a, 1.16.1)", () => {
    const b = build({ facedown: "corroder", faceup: ["rosetta-2-0"] });
    expect(listed(b.s, use(b.faceup[0]!)), "Rosetta 2.0 listed").toBe(false);
  });

  it("with only Corroder installed facedown, applyAction refuses Rosetta 2.0's ability, no click or credit is spent, and Corroder stays installed facedown (CR 8.1.4a, 1.16.1)", () => {
    const b = build({ facedown: "corroder", faceup: ["rosetta-2-0"] });
    expectRefusedAndNothingPaid(b.s, use(b.faceup[0]!), [b.x!, ...b.faceup]);
    expect(b.s.cards[b.x!]?.faceup, "Corroder faceup").toBe(false);
  });

  it("control: with Gordian Blade installed faceup and Corroder facedown, Rosetta 2.0's ability is listed (CR 1.16.1)", () => {
    const b = build({
      facedown: "corroder",
      faceup: ["rosetta-2-0", "gordian-blade"],
    });
    expect(listed(b.s, use(b.faceup[0]!)), "Rosetta 2.0 listed").toBe(true);
  });

  it("with Gordian Blade faceup and Corroder facedown, Rosetta 2.0 never offers the facedown card as the program to remove, and only Gordian Blade is removed from the game (CR 8.1.4a)", () => {
    const b = build({
      facedown: "corroder",
      faceup: ["rosetta-2-0", "gordian-blade"],
    });
    const x = b.x!;
    const gordian = b.faceup[1]!;
    const { s, offered } = answer(
      act(b.s, use(b.faceup[0]!)),
      x,
      (at) =>
        at.cards[x]?.zone !== "runner:installed" ||
        at.cards[gordian]?.zone !== "runner:installed",
    );
    expect(
      offered.filter((id) => id.includes(x)),
      "options naming the facedown card",
    ).toEqual([]);
    expect(s.cards[x]?.zone, "Corroder's zone").toBe("runner:installed");
    expect(s.cards[x]?.faceup, "Corroder faceup").toBe(false);
    expect(s.cards[gordian]?.zone, "Gordian Blade's zone").toBe(
      "removed-from-game",
    );
  });

  it("with Gordian Blade faceup and only Imp (a virus program) and Sure Gamble in the stack, using Rosetta 2.0 still removes Gordian Blade from the game and spends the click (CR 1.16.1, 1.16.9)", () => {
    const b = build({
      faceup: ["rosetta-2-0", "gordian-blade"],
      stack: ["imp", "sure-gamble"],
    });
    const gordian = b.faceup[1]!;
    const before = snapshot(b.s);
    const after = answer(act(b.s, use(b.faceup[0]!)), gordian).s;
    expectStateDelta(before, after, {
      "runner.clicks": -1,
      [`cards.${gordian}.zone`]: {
        from: "runner:installed",
        to: "removed-from-game",
      },
    });
  });
});
