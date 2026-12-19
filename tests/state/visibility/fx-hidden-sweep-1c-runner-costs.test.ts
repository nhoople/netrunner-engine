/**
 * A facedown installed Runner card has no characteristics: it is not
 * hardware, a program or a resource, and it has no name, so no card is a
 * copy of it. A cost or an instruction that asks for one of these can never
 * use it, and the Corp's and a spectator's view may not depend on what the
 * facedown card really is.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that
 *   instruction or can otherwise be acted upon by that instruction."
 * - CR 1.16.10: "A player must pay all additional costs along with any
 *   regular costs in order to initiate an effect." CR 1.16.10b: "If they
 *   cannot pay for all of the costs at once, then they do not pay any of
 *   the costs and the corresponding effects cannot occur."
 * - CR 8.7.2e: a search with criteria "may choose to fail to find
 *   anything".
 * - CR 10.2.2a: hidden information includes "facedown cards in play".
 * - Trade-In: "As an additional cost to play this event, trash an installed
 *   piece of hardware. Gain credits equal to half the install cost of the
 *   trashed hardware (rounded down) and search your stack for a piece of
 *   hardware, reveal it, and add it to your grip. Shuffle your stack."
 * - Rejig: "As an additional cost to play this event, add 1 installed
 *   program or piece of hardware to your grip. Install 1 program or piece
 *   of hardware from your grip, paying X[credit] less. X is equal to the
 *   printed install cost of the card you added to your grip."
 * - Rosetta 2.0: "[click], remove an installed program from the game:
 *   Search your stack for a non-virus program, shuffle your stack, then
 *   install that program, lowering the install cost by the cost of the
 *   program removed from the game."
 * - Sacrificial Clone: "[interrupt] → [trash]: Prevent all damage. Trash
 *   all installed hardware, all installed non-virtual resources, and all
 *   cards from your grip. Lose all credits in your credit pool. Remove all
 *   tags."
 * - Paige Piper: "The first time you install a card each turn (including
 *   Paige Piper), you may search your stack for any number of copies of
 *   that card and add them to your heap. Shuffle your stack."
 * - Shock!: "When the Runner accesses this asset, do 1 net damage."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]:
 *   Install the top 3 cards of your stack facedown."
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds is
 * installed and trashed to install the top 3 cards of the stack facedown:
 * the card under test (X, on top) and two Sure Gamble. The faceup cards
 * are then installed from the grip. Each two-worlds test builds the same
 * game twice, with X the card under test or Sure Gamble (an event, which
 * nothing here may use), and compares the Corp's and a spectator's views.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  evalEffect,
  fx,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  endTurn,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectSameViews, step, walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HG = "hunting-grounds-1";
const X = "rig-x";
const NOT_RUNNER = ["corp", "spectator"] as const;

interface Built {
  s: GameState;
  /** The card Hunting Grounds installed facedown from the top of the stack. */
  x: string;
  /** The cards installed faceup from the grip, in the order asked. */
  faceup: string[];
  /** The other cards dealt into the grip, in the order asked. */
  grip: string[];
}

interface Deal {
  /** X: on top of the stack, installed facedown by Hunting Grounds. */
  x: string;
  /** Installed faceup from the grip after Hunting Grounds, in this order. */
  faceup?: readonly string[];
  /** Kept in the grip. */
  grip?: readonly string[];
  /** Into R&D, on top in this order. */
  rd?: readonly string[];
}

/**
 * At the Runner's first turn, after Hunting Grounds installed X and two
 * Sure Gamble facedown and the `faceup` cards were installed from the grip
 * (in the paid ability window after the last install).
 */
function build(deal: Deal): Built {
  const faceupDefs = deal.faceup ?? [];
  const gripDefs = deal.grip ?? [];
  let s = newGame({
    rd: deal.rd,
    grip: ["hunting-grounds", ...faceupDefs, ...gripDefs],
    stack: ["sure-gamble", "sure-gamble"],
  });
  // The same id in both worlds of a two-worlds test, so only what X really
  // is differs.
  const x = putCard(s, deal.x, "runner:stack", { id: X, index: 0 }).id;
  const dealt = s.runner.hand.slice(-(1 + faceupDefs.length + gripDefs.length));
  const faceup = dealt.slice(1, 1 + faceupDefs.length);
  const grip = dealt.slice(1 + faceupDefs.length);
  // Only the dealt cards in the grip (the placeholder card leaves the game).
  setZone(s, "runner:grip", dealt);
  s = toRunnerAction(endTurn(s));
  // Enough credits for every install and play here; how the Runner got
  // them is not what this file is about.
  s.runner.credits = 30;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  for (const id of faceup) s = runnerInstall(s, id);
  if (s.cards[x]?.zone !== "runner:installed" || s.cards[x]?.faceup) {
    throw new Error(`${x} is not installed facedown`);
  }
  for (const id of faceup) {
    if (s.cards[id]?.zone !== "runner:installed" || !s.cards[id]?.faceup) {
      throw new Error(`${id} is not installed faceup`);
    }
  }
  return { s, x, faceup, grip };
}

/** `build`, then on to the Runner's second turn. */
function buildTurn2(deal: Deal): Built {
  const b = build(deal);
  return { ...b, s: toRunnerAction(endTurn(b.s)) };
}

/**
 * Answer each open choice with an option naming `prefer` (the facedown
 * card), else the first, until `paid` holds: the cost has been paid. What
 * the card does after its cost is not what this file is about. Returns the
 * ids of every option the Runner was offered on the way.
 */
function pay(
  s: GameState,
  prefer: string,
  paid: (s: GameState) => boolean,
): { s: GameState; offered: string[] } {
  const offered: string[] = [];
  for (let i = 0; i < 10 && s.pendingChoice && !paid(s); i++) {
    const options =
      engineIdView(s, s.pendingChoice.chooser).pendingChoice?.options ?? [];
    offered.push(...options.map((o) => o.id));
    const option = options.find((o) => o.id.includes(prefer)) ?? options[0];
    if (!option) break;
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return { s, offered };
}

/** Some card in `ids` has left the Runner's installed cards. */
const anyLeft =
  (ids: readonly string[]) =>
  (s: GameState): boolean =>
    ids.some((id) => s.cards[id]?.zone !== "runner:installed");

function eventListed(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "play_event" && a.cardId === cardId,
  );
}

/**
 * Play the event when the engine accepts it and pay its cost preferring
 * the facedown card `x`; else leave the game as it is.
 */
function tryPlay(
  s: GameState,
  cardId: string,
  x: string,
  watched: readonly string[],
): { s: GameState; offered: string[] } {
  const action = { type: "play_event", cardId } as const;
  if (!applyAction(s, action).ok) return { s, offered: [] };
  return pay(act(s, action), x, anyLeft(watched));
}

function expectStillFacedown(s: GameState, x: string): void {
  expect(s.cards[x]?.zone, `${x}'s zone`).toBe("runner:installed");
  expect(s.cards[x]?.faceup, `${x} faceup`).toBe(false);
}

// ---------------------------------------------------------------- Trade-In

describe("Trade-In: a facedown card is not a piece of hardware to trash for its additional cost (CR 8.1.4a, 1.15.2b, 1.16.10b)", () => {
  const EVENT = "trade-in";
  const play = (b: Built) => tryPlay(b.s, b.grip[0]!, b.x, [b.x, ...b.faceup]);

  it("control: with Akamatsu Mem Chip installed faceup, Trade-In may be played, and playing it trashes Akamatsu Mem Chip (CR 1.16.10)", () => {
    const b = buildTurn2({
      x: "sure-gamble",
      faceup: ["akamatsu-mem-chip"],
      grip: [EVENT],
    });
    const card = b.grip[0]!;
    expect(eventListed(b.s, card), "Trade-In listed").toBe(true);
    const before = snapshot(b.s);
    const after = play(b).s;
    expectStateDelta(before, after, {
      [`cards.${b.faceup[0]}.zone`]: {
        from: "runner:installed",
        to: "runner:heap",
      },
    });
  });

  // Whether legalActions lists Trade-In with no hardware to trash is not
  // read here: the list does not check a play's additional cost at all, so
  // it lists Trade-In with an empty rig too, while apply refuses it. That
  // list-and-apply mismatch is FX-hidden-sweep-1d's, with Scavenge's and
  // The Price of Freedom's.

  it("with only facedown cards installed (Dyson Mem Chip underneath one), applyAction refuses to play Trade-In (CR 8.1.4a, 1.16.10b)", () => {
    const b = buildTurn2({ x: "dyson-mem-chip", grip: [EVENT] });
    expect(
      applyAction(b.s, { type: "play_event", cardId: b.grip[0]! }).ok,
      "Trade-In played",
    ).toBe(false);
  });

  it("with only facedown cards installed, trying to play Trade-In leaves the facedown Dyson Mem Chip installed facedown (CR 8.1.4a, 1.16.10b)", () => {
    const b = buildTurn2({ x: "dyson-mem-chip", grip: [EVENT] });
    expectStillFacedown(play(b).s, b.x);
  });

  it("with Akamatsu Mem Chip faceup and Dyson Mem Chip facedown, Trade-In never offers the facedown card, and only Akamatsu Mem Chip is trashed (CR 8.1.4a, 1.15.2b)", () => {
    const b = buildTurn2({
      x: "dyson-mem-chip",
      faceup: ["akamatsu-mem-chip"],
      grip: [EVENT],
    });
    const { s, offered } = play(b);
    expect(
      offered.filter((id) => id.includes(b.x)),
      "options naming the facedown card",
    ).toEqual([]);
    expectStillFacedown(s, b.x);
    expect(s.cards[b.faceup[0]!]?.zone).toBe("runner:heap");
  });

  it("control: before Trade-In is tried, the Corp and a spectator see the same game whether the facedown card is Dyson Mem Chip or Sure Gamble (CR 10.2.2a)", () => {
    const real = buildTurn2({ x: "dyson-mem-chip", grip: [EVENT] });
    const other = buildTurn2({ x: "sure-gamble", grip: [EVENT] });
    expectSameViews(real.s, other.s, { viewers: NOT_RUNNER });
  });

  it("with only facedown cards installed, after the Runner tries to play Trade-In the Corp and a spectator see the same game whether the facedown card is Dyson Mem Chip or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const real = play(buildTurn2({ x: "dyson-mem-chip", grip: [EVENT] })).s;
    const other = play(buildTurn2({ x: "sure-gamble", grip: [EVENT] })).s;
    expectSameViews(real, other, { viewers: NOT_RUNNER, label: "after" });
  });

  it("with Akamatsu Mem Chip faceup, after Trade-In's cost is paid the Corp and a spectator see the same game whether the facedown card is Dyson Mem Chip or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const deal = (x: string): Deal => ({
      x,
      faceup: ["akamatsu-mem-chip"],
      grip: [EVENT],
    });
    const real = play(buildTurn2(deal("dyson-mem-chip"))).s;
    const other = play(buildTurn2(deal("sure-gamble"))).s;
    expectSameViews(real, other, { viewers: NOT_RUNNER, label: "after" });
  });
});

// ------------------------------------------------------------------- Rejig

describe.each([
  { x: "corroder", what: "Corroder (a program)" },
  { x: "dyson-mem-chip", what: "Dyson Mem Chip (hardware)" },
])(
  "Rejig: a facedown card ($what underneath) is not a program or hardware to add to the grip for its additional cost (CR 8.1.4a, 1.16.10b)",
  ({ x, what }) => {
    const EVENT = "rejig";

    it(`with only facedown cards installed (${what} underneath one), legalActions does not list Rejig (CR 8.1.4a, 1.16.10b)`, () => {
      const b = buildTurn2({ x, grip: [EVENT] });
      expect(eventListed(b.s, b.grip[0]!), "Rejig listed").toBe(false);
    });

    it(`with only facedown cards installed (${what} underneath one), applyAction refuses to play Rejig (CR 8.1.4a, 1.16.10b)`, () => {
      const b = buildTurn2({ x, grip: [EVENT] });
      expect(
        applyAction(b.s, { type: "play_event", cardId: b.grip[0]! }).ok,
        "Rejig played",
      ).toBe(false);
    });

    it(`with only facedown cards installed, after the Runner tries to play Rejig the Corp and a spectator see the same game whether the facedown card is ${what} or Sure Gamble (CR 8.1.4a, 10.2.2a)`, () => {
      const run = (def: string) => {
        const b = buildTurn2({ x: def, grip: [EVENT] });
        return tryPlay(b.s, b.grip[0]!, b.x, [b.x]).s;
      };
      expectSameViews(run(x), run("sure-gamble"), {
        viewers: NOT_RUNNER,
        label: "after",
      });
    });
  },
);

describe("Rejig: with a faceup program and a facedown program, only the faceup one is added to the grip (CR 8.1.4a, 1.15.2b)", () => {
  const EVENT = "rejig";
  const play = (b: Built) => tryPlay(b.s, b.grip[0]!, b.x, [b.x, ...b.faceup]);

  it("control: with Gordian Blade installed faceup, Rejig may be played, and playing it adds Gordian Blade to the grip (CR 1.16.10)", () => {
    const b = buildTurn2({
      x: "sure-gamble",
      faceup: ["gordian-blade"],
      grip: [EVENT],
    });
    expect(eventListed(b.s, b.grip[0]!), "Rejig listed").toBe(true);
    const before = snapshot(b.s);
    const after = play(b).s;
    expectStateDelta(before, after, {
      [`cards.${b.faceup[0]}.zone`]: {
        from: "runner:installed",
        to: "runner:grip",
      },
    });
  });

  it("with Gordian Blade faceup and Corroder facedown, Rejig never offers the facedown card, and only Gordian Blade is added to the grip (CR 8.1.4a, 1.15.2b)", () => {
    const b = buildTurn2({
      x: "corroder",
      faceup: ["gordian-blade"],
      grip: [EVENT],
    });
    const { s, offered } = play(b);
    expect(
      offered.filter((id) => id.includes(b.x)),
      "options naming the facedown card",
    ).toEqual([]);
    expectStillFacedown(s, b.x);
    expect(s.cards[b.faceup[0]!]?.zone).toBe("runner:grip");
  });

  it("with Gordian Blade faceup, after Rejig's cost is paid the Corp and a spectator see the same game whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const deal = (x: string): Deal => ({
      x,
      faceup: ["gordian-blade"],
      grip: [EVENT],
    });
    const real = play(buildTurn2(deal("corroder"))).s;
    const other = play(buildTurn2(deal("sure-gamble"))).s;
    expectSameViews(real, other, { viewers: NOT_RUNNER, label: "after" });
  });
});

// ------------------------------------------------------------- Rosetta 2.0

describe("Rosetta 2.0: a facedown card is not an installed program to remove from the game for its cost (CR 8.1.4a, 1.15.2b)", () => {
  const ROSETTA = { abilityId: "rosetta-2-0-search" } as const;

  /** Use Rosetta 2.0 when the engine accepts it, paying preferring the facedown card. */
  const use = (b: Built, watched: readonly string[]) => {
    const action = {
      type: "use_paid_ability",
      cardId: b.faceup[0]!,
      ...ROSETTA,
    } as const;
    if (!applyAction(b.s, action).ok) return { s: b.s, offered: [] };
    return pay(act(b.s, action), b.x, anyLeft(watched));
  };

  it("control: with Gordian Blade installed faceup, using Rosetta 2.0 removes Gordian Blade from the game (CR 1.16.1)", () => {
    const b = buildTurn2({
      x: "sure-gamble",
      faceup: ["rosetta-2-0", "gordian-blade"],
    });
    const before = snapshot(b.s);
    const after = use(b, [b.faceup[1]!]).s;
    expectStateDelta(before, after, {
      [`cards.${b.faceup[1]}.zone`]: {
        from: "runner:installed",
        to: "removed-from-game",
      },
    });
  });

  it("with Gordian Blade faceup and Corroder facedown, Rosetta 2.0 never offers the facedown card, and only Gordian Blade is removed from the game (CR 8.1.4a, 1.15.2b)", () => {
    const b = buildTurn2({
      x: "corroder",
      faceup: ["rosetta-2-0", "gordian-blade"],
    });
    const { s, offered } = use(b, [b.x, b.faceup[1]!]);
    expect(
      offered.filter((id) => id.includes(b.x)),
      "options naming the facedown card",
    ).toEqual([]);
    expectStillFacedown(s, b.x);
    expect(s.cards[b.faceup[1]!]?.zone).toBe("removed-from-game");
  });

  it("with no faceup program (Corroder facedown), trying to use Rosetta 2.0 leaves the facedown Corroder installed facedown (CR 8.1.4a, 1.16.1)", () => {
    const b = buildTurn2({ x: "corroder", faceup: ["rosetta-2-0"] });
    expectStillFacedown(use(b, [b.x]).s, b.x);
  });

  it("with no faceup program, after the Runner tries to use Rosetta 2.0 the Corp and a spectator see the same game whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const run = (x: string) => {
      const b = buildTurn2({ x, faceup: ["rosetta-2-0"] });
      return use(b, [b.x]).s;
    };
    expectSameViews(run("corroder"), run("sure-gamble"), {
      viewers: NOT_RUNNER,
      label: "after",
    });
  });

  it("with Gordian Blade faceup, after Rosetta 2.0's cost is paid the Corp and a spectator see the same game whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const run = (x: string) => {
      const b = buildTurn2({ x, faceup: ["rosetta-2-0", "gordian-blade"] });
      return use(b, [b.x, b.faceup[1]!]).s;
    };
    expectSameViews(run("corroder"), run("sure-gamble"), {
      viewers: NOT_RUNNER,
      label: "after",
    });
  });
});

// ------------------------------------------------------- Sacrificial Clone

describe("Sacrificial Clone: a facedown card is not installed hardware or a non-virtual resource, so it is not trashed (CR 8.1.4a)", () => {
  const CLONE_ABILITY = "sac-clone-prevent";

  /**
   * Runner's first turn: Sacrificial Clone and Akamatsu Mem Chip installed
   * faceup, X facedown, a Sure Gamble in the grip. The Runner runs R&D,
   * accesses Shock! on top, and uses Sacrificial Clone against its net
   * damage.
   */
  function cloneUsed(x: string): Built {
    const b = build({
      x,
      faceup: ["sacrificial-clone", "akamatsu-mem-chip"],
      grip: ["sure-gamble"],
      // The Corp draws Hedge Fund on its first turn; Shock! is then on top.
      rd: ["hedge-fund", "shock"],
    });
    const clone = b.faceup[0]!;
    let s = act(b.s, { type: "basic_run", serverId: "rd" });
    s = walk(
      s,
      (at) =>
        !at.run ||
        legalActions(at).some(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === clone &&
            a.abilityId === CLONE_ABILITY,
        ),
    );
    if (!s.run) throw new Error("Sacrificial Clone was never usable");
    s = step(s, {
      type: "use_paid_ability",
      cardId: clone,
      abilityId: CLONE_ABILITY,
    });
    return { ...b, s };
  }

  it("control: Sacrificial Clone trashes the faceup Akamatsu Mem Chip (CR 1.2.1)", () => {
    const b = cloneUsed("sure-gamble");
    expect(b.s.cards[b.faceup[1]!]?.zone).toBe("runner:heap");
  });

  it.each([
    { x: "dyson-mem-chip", what: "Dyson Mem Chip (hardware)" },
    { x: "kati-jones", what: "Kati Jones (a non-virtual resource)" },
  ])(
    "a facedown $what is not trashed by Sacrificial Clone and stays installed facedown (CR 8.1.4a)",
    ({ x }) => {
      const b = cloneUsed(x);
      expectStillFacedown(b.s, b.x);
      expect(b.s.cards[b.faceup[1]!]?.zone).toBe("runner:heap");
    },
  );

  it.each([
    { x: "dyson-mem-chip", what: "Dyson Mem Chip" },
    { x: "kati-jones", what: "Kati Jones" },
  ])(
    "after Sacrificial Clone, the Corp and a spectator see the same game whether the facedown card is $what or Sure Gamble (CR 8.1.4a, 10.2.2a)",
    ({ x }) => {
      expectSameViews(cloneUsed(x).s, cloneUsed("sure-gamble").s, {
        viewers: NOT_RUNNER,
        label: "after",
      });
    },
  );
});

// ------------------------------------------------------------- Paige Piper

describe("Paige Piper: nothing in the stack is a copy of a card installed facedown (CR 8.1.4a, 8.7.2e)", () => {
  const PAIGE = "paige-piper";

  /**
   * Runner's first turn: Hunting Grounds, then Paige Piper (not the first
   * install of that turn). Runner's second turn: a click for a credit,
   * then Hunting Grounds installs the top 3 cards of the stack facedown,
   * the first install of that turn. The stack holds five of `def`, so two
   * copies stay in the stack. With `faceup`, the second turn instead
   * installs `def` from the grip faceup as its first install.
   */
  function installed(
    def: string,
    faceup: boolean,
  ): { s: GameState; paige: string; copies: string[] } {
    let s = newGame({
      grip: ["hunting-grounds", PAIGE, ...(faceup ? [def] : [])],
    });
    // The same ids in both worlds of a two-worlds test.
    for (let i = 5; i >= 1; i--) {
      putCard(s, def, "runner:stack", { id: `stack-${i}`, index: 0 });
    }
    const dealt = s.runner.hand.slice(faceup ? -3 : -2);
    const paige = dealt[1]!;
    // Only the dealt cards in the grip (the placeholder card leaves the game).
    setZone(s, "runner:grip", dealt);
    s = toRunnerAction(endTurn(s));
    // Enough credits for every install here; not what this file is about.
    s.runner.credits = 30;
    s = runnerInstall(s, HG);
    s = runnerInstall(s, paige);
    s = toRunnerAction(endTurn(s));
    if (faceup) {
      s = runnerInstall(s, dealt[2]!);
    } else {
      s = act(s, { type: "basic_gain_credit" });
      s = act(s, {
        type: "use_paid_ability",
        cardId: HG,
        abilityId: "hunting-grounds-install",
      });
    }
    const copies = s.runner.deck.filter((id) => s.cards[id]?.defId === def);
    return { s, paige, copies };
  }

  /**
   * When Paige Piper's ability is offered, accept it and answer each choice
   * it opens with a copy of the card when one is offered, else the first
   * option. Returns the options offered.
   */
  function acceptPaige(
    s: GameState,
    paige: string,
  ): { s: GameState; offered: string[] } {
    const offered: string[] = [];
    for (
      let i = 0;
      i < 8 && s.pendingChoice?.sourceId === paige && s.pendingChoice;
      i++
    ) {
      const options =
        engineIdView(s, s.pendingChoice.chooser).pendingChoice?.options ?? [];
      offered.push(...options.map((o) => o.id));
      const option =
        options.find((o) => o.id === "accept") ??
        options.find((o) => o.id.startsWith("choose-card:")) ??
        options[0];
      if (!option) break;
      s = act(s, { type: "choose_option", optionId: option.id });
    }
    return { s, offered };
  }

  it("control: with Corroder installed faceup as the first install of the turn, if Paige Piper's ability is offered, the copies of Corroder in the stack can be chosen and go to the heap (CR 1.2.1)", () => {
    const { s, paige, copies } = installed("corroder", true);
    const { s: after, offered } = acceptPaige(s, paige);
    if (offered.length === 0) return;
    expect(offered.some((id) => copies.some((c) => id.includes(c)))).toBe(true);
    expect(copies.some((c) => after.cards[c]?.zone === "runner:heap")).toBe(
      true,
    );
  });

  it("with Corroder installed facedown by Hunting Grounds as the first install of the turn, Paige Piper never offers a copy of it and none goes to the heap (CR 8.1.4a)", () => {
    const { s, paige, copies } = installed("corroder", false);
    const { s: after, offered } = acceptPaige(s, paige);
    expect(
      offered.filter((id) => copies.some((c) => id.includes(c))),
      "options naming a copy in the stack",
    ).toEqual([]);
    for (const c of copies) {
      expect(after.cards[c]?.zone, `${c}'s zone`).toBe("runner:stack");
    }
  });

  it("with Corroder installed facedown, nothing the Corp or a spectator sees names Corroder, whether or not Paige Piper's ability is used (CR 8.1.4a, 10.2.2a)", () => {
    const { s, paige } = installed("corroder", false);
    const after = acceptPaige(s, paige).s;
    for (const viewer of NOT_RUNNER) {
      expect(
        JSON.stringify(getPublicView(after, viewer)),
        `${viewer}'s view`,
      ).not.toContain("Corroder");
    }
  });

  it("after Paige Piper's ability is answered, the Corp and a spectator see the same game whether the facedown cards are Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const run = (def: string) => {
      const { s, paige } = installed(def, false);
      return acceptPaige(s, paige).s;
    };
    expectSameViews(run("corroder"), run("sure-gamble"), {
      viewers: NOT_RUNNER,
      label: "after",
    });
  });
});

// ------------------------------------------------------ generic choose_card

describe("choose_card with a type or subtype filter over the Runner's installed cards never offers a facedown card, though the Runner knows what it is (CR 8.1.4a, 1.15.2b)", () => {
  /**
   * Runner's first turn: X facedown and Gordian Blade faceup; then the
   * engine's generic choose_card, the Runner choosing an installed card
   * matching `filter`.
   */
  function choosing(
    x: string,
    filter: { cardType: string } | { includeSubtypes: string[] },
  ): Built {
    const b = build({ x, faceup: ["gordian-blade"] });
    const s = b.s;
    // No printed card reaches this branch; the instruction is resolved
    // directly, as tests/effects/triggers/choose-card.test.ts does.
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      fx.do({
        kind: "choose_card",
        chooser: "runner",
        zone: "installed",
        ...filter,
        then: fx.gainCredits("runner", 0),
      }),
    );
    if (!r.ok) throw new Error(r.error);
    return b;
  }

  const offered = (s: GameState) =>
    engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id) ?? [];

  const FILTERS = [
    { filter: { cardType: "program" }, what: 'cardType "program"' },
    {
      filter: { includeSubtypes: ["icebreaker"] },
      what: 'subtype "icebreaker"',
    },
  ];

  it.each(FILTERS)(
    "control: with $what, the faceup Gordian Blade is offered (CR 1.15.2b)",
    ({ filter }) => {
      const b = choosing("sure-gamble", filter);
      expect(offered(b.s)).toContain(`choose-card:${b.faceup[0]}`);
    },
  );

  it.each(FILTERS)(
    "with $what, the facedown Corroder is never offered (CR 8.1.4a, 1.15.2b)",
    ({ filter }) => {
      const b = choosing("corroder", filter);
      expect(
        offered(b.s).filter((id) => id.includes(b.x)),
        "options naming the facedown card",
      ).toEqual([]);
    },
  );

  it.each(FILTERS)(
    "with $what, the Corp and a spectator see the same choice whether the facedown card is Corroder or Sure Gamble (CR 8.1.4a, 10.2.2a)",
    ({ filter }) => {
      expectSameViews(
        choosing("corroder", filter).s,
        choosing("sure-gamble", filter).s,
        { viewers: NOT_RUNNER, label: "choosing" },
      );
    },
  );
});
