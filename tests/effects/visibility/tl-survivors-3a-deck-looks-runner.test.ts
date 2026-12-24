/**
 * TL-survivors-3a, topic deck-looks, Runner cards: The Class Act, MuslihaT,
 * Blueberry!™ Diesel, Paragon, Prognostic Q-Loop, Motivation and Deep
 * Thought. How many cards each looks at with a longer, shorter or empty
 * deck, where the looked-at cards end up, that the rest keep their order,
 * and that only the Runner sees them. Expected values come from the printed
 * texts and CR 1.2.4, 1.21.2, 1.21.3, 4.2.3, 9.9.3d and 10.2.2.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import type { Side } from "../../../src/state/types/shared.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
  type Deal,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });
const offered = (s: GameState) =>
  anyOrder(s.pendingChoice?.options.map((o) => o.id));
const defs = (s: GameState, ids: string[]) =>
  ids.map((id) => s.cards[id]!.defId ?? id);
const stack = (s: GameState) => defs(s, s.runner.deck);
const grip = (s: GameState) => anyOrder(defs(s, s.runner.hand));
/** What `seat` was shown by its last look, or nothing. */
const looked = (s: GameState, seat: Side) =>
  engineIdView(s, seat)
    .looks?.at(-1)
    ?.cards.map((c) => c.defId) ?? [];
const revealed = (s: GameState, seat: Side) =>
  engineIdView(s, seat).reveals?.flatMap((r) => r.cards.map((c) => c.defId));

/** The Corp's first action with exactly `cards` in the stack, top card first, and `held` in the grip. */
function withStack(
  cards: string[],
  held: string[],
  opts: Deal = {},
): GameState {
  const s = newGame({ ...opts, grip: held, stack: cards });
  setZone(
    s,
    "runner:grip",
    held.map((id) => `${id}-1`),
  );
  setZone(
    s,
    "runner:stack",
    cards.map((id) => `${id}-1`),
  );
  return s;
}

/** Spend the turn player's last click (how the others were spent is not tested) and walk to the next choice, or to the other side's action. */
function toNextTurn(s: GameState): GameState {
  const side = s.activeSide === "corp" ? "corp" : "runner";
  s[side].clicks = 1;
  return drive(
    act(s, { type: "basic_gain_credit" }),
    (x) =>
      x.activeSide !== side &&
      (x.timingKey === "corp.takeAction" ||
        x.timingKey === "runner.takeAction"),
  );
}

/** The Corp sees the same with either stack: what the Runner saw does not show (CR 10.2.2a, 10.2.2b). */
function sameForCorp(a: GameState, b: GameState): void {
  expect(looked(a, "runner")).not.toEqual(looked(b, "runner"));
  const seen = (s: GameState) => {
    expect(looked(s, "corp")).toEqual([]);
    const v = engineIdView(s, "corp");
    return {
      choice: v.pendingChoice,
      runner: v.opponent,
      looks: v.looks,
      reveals: v.reveals,
      setAside: v.setAside,
    };
  };
  expect(seen(a)).toEqual(seen(b));
}

const SEVEN = [
  "corroder",
  "sure-gamble",
  "diesel",
  "clone-chip",
  "data-folding",
  "rook",
  "cleaver",
];
const REVERSED = [...SEVEN].reverse();

// ---------------------------------------------------------------------------

describe("The Class Act: the first draw of a turn looks at 1 card more than it draws (CR 9.9.3d, 1.2.4, 4.2.3)", () => {
  /** The Class Act is installed and, the same turn, Quality Time would draw 5. */
  function drawing(cards: string[]): GameState {
    let s = withStack(cards, ["the-class-act", "quality-time"]);
    s = runnerInstall(toRunnerAction(s), "the-class-act-1");
    // Quality Time costs 3: how the Runner got it is not tested.
    s.runner.credits = 3;
    return play(s, "quality-time-1");
  }
  const bottom = (ids: string[]) =>
    anyOrder(ids.map((id) => `class-act-bottom:${id}-1`));

  it("an event that draws 5 looks at 6 of 7 cards; the one chosen goes to the bottom and the other 5 are drawn (CR 9.9.3d, 4.2.3)", () => {
    let s = drawing(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(looked(s, "runner")).toEqual(SEVEN.slice(0, 6));
    expect(looked(s, "corp")).toEqual([]);
    expect(offered(s)).toEqual(bottom(SEVEN.slice(0, 6)));
    s = choose(s, "class-act-bottom:diesel-1");
    expect(stack(s)).toEqual(["cleaver", "diesel"]);
    expect(grip(s)).toEqual(
      anyOrder([
        "corroder",
        "sure-gamble",
        "clone-chip",
        "data-folding",
        "rook",
      ]),
    );
  });

  it("with 3 cards in the stack all 3 are looked at, one goes to the bottom, and all 3 are then drawn (CR 1.2.4)", () => {
    let s = drawing(SEVEN.slice(0, 3));
    expect(looked(s, "runner")).toEqual(SEVEN.slice(0, 3));
    expect(offered(s)).toEqual(bottom(SEVEN.slice(0, 3)));
    s = choose(s, "class-act-bottom:corroder-1");
    expect(s.pendingChoice).toBeNull();
    expect(stack(s)).toEqual([]);
    expect(grip(s)).toEqual(anyOrder(SEVEN.slice(0, 3)));
  });

  it("with the stack empty nothing is looked at or drawn and the turn goes on (CR 1.2.4)", () => {
    const s = drawing([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "runner")).toEqual([]);
    expect(s.runner.hand).toEqual([]);
    expect(() => act(s, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Corp sees the same choice whatever the cards are (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(drawing(SEVEN), drawing(REVERSED));
  });
});

// ---------------------------------------------------------------------------

describe("MuslihaT: looks at the top of the stack when the Runner's turn begins (CR 1.21.2, 1.21.3, 4.2.3, 10.2.2a)", () => {
  /** The Runner's turn begins with `top` above the rest of the stack. */
  const began = (cards: string[]) =>
    toNextTurn(
      withStack(cards, ["easy-mark"], {
        runnerIdentity: "muslihat-multifarious-marketeer",
      }),
    );
  const REST = ["diesel", "clone-chip", "data-folding"];

  for (const [top, what] of [
    ["corroder", "an icebreaker"],
    ["dirty-laundry", "a run event"],
  ] as const)
    it(`${what} on top may be revealed to both players and added to the grip (CR 1.21.3)`, () => {
      let s = began([top, ...REST]);
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(looked(s, "runner")).toEqual([top]);
      expect(looked(s, "corp")).toEqual([]);
      expect(revealed(s, "corp")).toEqual([]);
      expect(offered(s)).toEqual(anyOrder(["decline", `reveal-top:${top}-1`]));
      s = choose(s, `reveal-top:${top}-1`);
      expect(s.pendingChoice).toBeNull();
      expect(revealed(s, "corp")).toEqual([top]);
      expect(revealed(s, "runner")).toEqual([top]);
      expect(grip(s)).toEqual(anyOrder(["easy-mark", top]));
      expect(stack(s)).toEqual(REST);
    });

  it("an icebreaker left on top is not revealed and the stack is unchanged (CR 4.2.3)", () => {
    const s = choose(began(["corroder", ...REST]), "decline");
    expect(s.pendingChoice).toBeNull();
    expect(revealed(s, "corp")).toEqual([]);
    expect(stack(s)).toEqual(["corroder", ...REST]);
    expect(grip(s)).toEqual(["easy-mark"]);
  });

  for (const [top, what] of [
    ["sure-gamble", "an event that is not a run event"],
    ["rook", "a program that is not an icebreaker"],
  ] as const)
    it(`${what} on top is seen by the Runner but may not be taken (CR 1.21.2)`, () => {
      const s = began([top, ...REST]);
      expect(looked(s, "runner")).toEqual([top]);
      expect(offered(s) ?? []).not.toContain(`reveal-top:${top}-1`);
      const after = s.pendingChoice ? choose(s, "decline") : s;
      expect(stack(after)).toEqual([top, ...REST]);
      expect(revealed(after, "corp")).toEqual([]);
    });

  it("with the stack empty nothing is looked at and the turn begins as usual (CR 1.2.4)", () => {
    const s = began([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "runner")).toEqual([]);
    expect(s.timingKey).toBe("runner.takeAction");
    expect(s.runner.clicks).toBe(4);
  });

  it("the Corp sees the same whether the top card may be taken or not (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(began(["corroder", ...REST]), began(["rook", ...REST]));
  });
});

// ---------------------------------------------------------------------------

describe("Blueberry!™ Diesel: look at the top 2, maybe put 1 on the bottom, draw 2 (CR 1.2.4, 1.21.2, 4.2.3)", () => {
  const played = (cards: string[]) =>
    play(
      toRunnerAction(withStack(cards, ["blueberry-diesel"])),
      "blueberry-diesel-1",
    );

  it("of 7 cards only the Runner sees 2; the second is put on the bottom, and the first and third are drawn (CR 1.21.2, 4.2.3)", () => {
    let s = played(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(looked(s, "runner")).toEqual(SEVEN.slice(0, 2));
    expect(looked(s, "corp")).toEqual([]);
    expect(offered(s)).toEqual(
      anyOrder(["leave-top", "bottom:corroder-1", "bottom:sure-gamble-1"]),
    );
    s = choose(s, "bottom:sure-gamble-1");
    expect(s.pendingChoice).toBeNull();
    expect(grip(s)).toEqual(anyOrder(["corroder", "diesel"]));
    expect(stack(s)).toEqual([...SEVEN.slice(3), "sure-gamble"]);
  });

  it("with neither put on the bottom, both are drawn and the rest keep their order (CR 4.2.3)", () => {
    const s = choose(played(SEVEN), "leave-top");
    expect(grip(s)).toEqual(anyOrder(SEVEN.slice(0, 2)));
    expect(stack(s)).toEqual(SEVEN.slice(2));
  });

  it("with 1 card in the stack, it is looked at and drawn wherever it is put (CR 1.2.4)", () => {
    for (const answer of ["leave-top", "bottom:corroder-1"]) {
      let s = played(["corroder"]);
      expect(looked(s, "runner")).toEqual(["corroder"]);
      s = choose(s, answer);
      expect(s.pendingChoice).toBeNull();
      expect(grip(s)).toEqual(["corroder"]);
      expect(stack(s)).toEqual([]);
    }
  });

  it("with the stack empty nothing is looked at or drawn and the turn goes on (CR 1.2.4)", () => {
    const s = played([]);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "runner")).toEqual([]);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual(["blueberry-diesel-1"]);
    expect(() => act(s, { type: "basic_gain_credit" })).not.toThrow();
  });

  it("the Corp sees the same choice whatever the 2 cards are (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(played(SEVEN), played(REVERSED));
  });
});

// ---------------------------------------------------------------------------

describe("Paragon: the first successful run each turn may gain 1 credit and look at the top of the stack (CR 1.2.4, 1.21.2, 4.2.3)", () => {
  /** Paragon is installed and a run on Archives is successful. */
  function ran(cards: string[]): GameState {
    let s = withStack(cards, ["paragon"]);
    s = runnerInstall(toRunnerAction(s), "paragon-1");
    return passRun(act(s, { type: "basic_run", serverId: "archives" }));
  }

  it("accepted, the Runner gains 1 and sees the top card; put on the bottom, the others move up in order (CR 1.21.2, 4.2.3)", () => {
    let s = ran(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(looked(s, "runner")).toEqual([]);
    const { credits } = s.runner;
    s = choose(s, "paragon-yes");
    expect(s.runner.credits).toBe(credits + 1);
    expect(looked(s, "runner")).toEqual(["corroder"]);
    expect(looked(s, "corp")).toEqual([]);
    expect(offered(s)).toEqual(anyOrder(["leave-top", "bottom:corroder-1"]));
    s = choose(s, "bottom:corroder-1");
    expect(stack(s)).toEqual([...SEVEN.slice(1), "corroder"]);
    expect(s.runner.hand).toEqual([]);
  });

  it("accepted and left on top, the stack is in the same order (CR 4.2.3)", () => {
    const s = choose(choose(ran(SEVEN), "paragon-yes"), "leave-top");
    expect(stack(s)).toEqual(SEVEN);
  });

  it("declined, no credit is gained and no card is seen, and the second run of the turn does not ask (CR 9.3.2b)", () => {
    let s = ran(SEVEN);
    const { credits } = s.runner;
    s = choose(s, "paragon-decline");
    expect(s.runner.credits).toBe(credits);
    expect(looked(s, "runner")).toEqual([]);
    expect(stack(s)).toEqual(SEVEN);
    s = toRunnerAction(s);
    s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(credits);
  });

  it("the Corp sees the same choice whatever the top card is (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(
      choose(ran(SEVEN), "paragon-yes"),
      choose(ran(REVERSED), "paragon-yes"),
    );
  });
});

// ---------------------------------------------------------------------------

describe("Prognostic Q-Loop: the first run each turn may look at the top 2 of the stack (CR 1.2.4, 1.21.2, 4.2.3)", () => {
  /** Prognostic Q-Loop is installed and the Runner's first run of the turn begins. */
  function ran(cards: string[]): GameState {
    let s = withStack(cards, ["prognostic-q-loop"]);
    s = runnerInstall(toRunnerAction(s), "prognostic-q-loop-1");
    return act(s, { type: "basic_run", serverId: "archives" });
  }

  it("of 7 cards only the Runner sees 2, both stay in place, and the run goes on (CR 1.21.2, 4.2.3)", () => {
    let s = ran(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(anyOrder(["look", "decline"]));
    s = choose(s, "look");
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "runner")).toEqual(SEVEN.slice(0, 2));
    expect(looked(s, "corp")).toEqual([]);
    expect(stack(s)).toEqual(SEVEN);
    expect(s.run?.attackedServerId).toBe("archives");
  });

  it("declined, no card is seen, and the second run of the turn does not ask (CR 9.3.2b)", () => {
    let s = choose(ran(SEVEN), "decline");
    expect(looked(s, "runner")).toEqual([]);
    s = toRunnerAction(passRun(s));
    s = act(s, { type: "basic_run", serverId: "archives" });
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "runner")).toEqual([]);
    expect(stack(s)).toEqual(SEVEN);
  });

  it("with 1 card in the stack the Runner sees that one; with none, nothing, and the run goes on (CR 1.2.4)", () => {
    const one = choose(ran(["corroder"]), "look");
    expect(looked(one, "runner")).toEqual(["corroder"]);
    expect(stack(one)).toEqual(["corroder"]);
    let none = ran([]);
    if (none.pendingChoice) none = choose(none, "look");
    expect(none.pendingChoice).toBeNull();
    expect(looked(none, "runner")).toEqual([]);
    expect(none.run?.attackedServerId).toBe("archives");
  });

  it("the Corp sees the same whatever the 2 cards are (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(choose(ran(SEVEN), "look"), choose(ran(REVERSED), "look"));
  });
});

// ---------------------------------------------------------------------------

describe("Motivation: when the Runner's turn begins, may look at the top of the stack (CR 1.2.4, 1.21.2, 4.2.3)", () => {
  /** Motivation is installed; the Runner's next turn begins. */
  function began(cards: string[]): GameState {
    let s = withStack(cards, ["motivation"]);
    s = runnerInstall(toRunnerAction(s), "motivation-1");
    return toNextTurn(toCorpAction(endTurn(s)));
  }

  it("only the Runner sees the top card, which stays there, and the turn goes on (CR 1.21.2, 4.2.3)", () => {
    let s = began(SEVEN);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(anyOrder(["look", "decline"]));
    s = toRunnerAction(choose(s, "look"));
    expect(looked(s, "runner")).toEqual(["corroder"]);
    expect(looked(s, "corp")).toEqual([]);
    expect(stack(s)).toEqual(SEVEN);
    expect(s.runner.clicks).toBe(4);
  });

  it("declined, no card is seen (CR 1.21.2)", () => {
    const s = choose(began(SEVEN), "decline");
    expect(looked(s, "runner")).toEqual([]);
    expect(stack(s)).toEqual(SEVEN);
  });

  it("with the stack empty nothing is seen and the turn goes on (CR 1.2.4)", () => {
    let s = began([]);
    if (s.pendingChoice) s = choose(s, "look");
    s = toRunnerAction(s);
    expect(looked(s, "runner")).toEqual([]);
    expect(s.runner.clicks).toBe(4);
  });

  it("the Corp sees the same whatever the top card is (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(choose(began(SEVEN), "look"), choose(began(REVERSED), "look"));
  });
});

// ---------------------------------------------------------------------------

describe("Deep Thought: with 3 virus counters, may look at the top of R&D when the Runner's turn begins (CR 1.2.4, 1.21.2, 4.2.3)", () => {
  const RD = ["enigma", "hedge-fund", "ice-wall", "vanilla"];

  /** Deep Thought gets a counter from each of `runs` successful runs on R&D; at the Runner's next turn R&D holds `rd` below the card the Corp draws. */
  function began(runs: number, rd: string[] = RD): GameState {
    let s = newGame({
      grip: ["deep-thought"],
      rd: ["anonymous-tip", "beanstalk-royalties", ...rd],
    });
    setZone(s, "corp:rd", [
      "beanstalk-royalties-1",
      ...rd.map((id) => `${id}-1`),
    ]);
    s = runnerInstall(toRunnerAction(s), "deep-thought-1");
    for (let i = 0; i < runs; i++)
      s = passRun(
        act(toRunnerAction(s), { type: "basic_run", serverId: "rd" }),
      );
    return toNextTurn(toCorpAction(s));
  }

  it("only the Runner sees the top card of R&D, which stays there (CR 1.21.2, 4.2.3)", () => {
    let s = began(3);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(anyOrder(["look", "decline"]));
    s = toRunnerAction(choose(s, "look"));
    expect(looked(s, "runner")).toEqual(["enigma"]);
    expect(looked(s, "corp")).toEqual([]);
    expect(defs(s, s.corp.deck)).toEqual(RD);
  });

  it("declined, no card is seen (CR 1.21.2)", () => {
    const s = choose(began(3), "decline");
    expect(looked(s, "runner")).toEqual([]);
    expect(defs(s, s.corp.deck)).toEqual(RD);
  });

  it("control: with 2 virus counters the Runner is not asked (CR 9.3.2b)", () => {
    const s = began(2);
    expect(s.pendingChoice).toBeNull();
    expect(looked(s, "runner")).toEqual([]);
    expect(s.timingKey).toBe("runner.takeAction");
  });

  it("with R&D empty nothing is seen and the turn goes on (CR 1.2.4)", () => {
    let s = began(3, []);
    if (s.pendingChoice) s = choose(s, "look");
    s = toRunnerAction(s);
    expect(looked(s, "runner")).toEqual([]);
    expect(s.runner.clicks).toBe(4);
  });

  it("the Corp is not told which card was seen: its view is the same for any top card (CR 10.2.2a, 10.2.2b)", () => {
    sameForCorp(
      choose(began(3), "look"),
      choose(began(3, [...RD].reverse()), "look"),
    );
  });
});
