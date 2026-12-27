/**
 * An ability that trashes Daniela Jorge Inácio does not pay for her: the
 * Runner pays the ability's own cost first, then pays her additional cost, or
 * declines it, as the trash instruction is carried out
 * (CR 1.16.10, 1.16.10a, 1.16.10c).
 *
 * Daniela Jorge Inácio: "As an additional cost to trash this upgrade, the
 * Runner must add 2 cards from the grip at random to the bottom of the stack."
 * Ruling (2025-07-02): "The additional cost to trash Daniela Jorge Inácio
 * applies to any instruction that tells the Runner to trash the card, not just
 * the basic trash ability."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";

const DANIELA = "daniela-jorge-inacio-1";
const PAD = "pad-campaign-1";
const ICE_WALL = "ice-wall-1";
const KHUMALO = "freedom-khumalo-crypto-anarchist";

const PROMPT = "Pay the additional cost to trash Daniela Jorge Inácio?";
const PAY = "Pay the additional cost and trash Daniela Jorge Inácio";
const DECLINE = "Do not trash Daniela Jorge Inácio";

const BASIC_TRASH: Action = { type: "trash_accessed", cardId: DANIELA };
const TRASH_WITH_IMP: Action = {
  type: "access_trash_with_virus",
  cardId: DANIELA,
};
const TRASH_WITH_KHUMALO: Action = {
  ...TRASH_WITH_IMP,
  sourceId: `${KHUMALO}-1`,
};
const TRASH_WITH_GOURMAND: Action = {
  type: "access_trash_self_non_agenda_draw",
  cardId: DANIELA,
  gourmandId: "gourmand-1",
};
const TRASH_WITH_DEMOLITION_RUN: Action = {
  type: "access_trash_free",
  cardId: DANIELA,
};
const TRASH_WITH_CARNIVORE: Action = { type: "access_trash_from_grip" };

interface Board {
  /** The Runner's card under test, in the grip. */
  card: string;
  /** How many other cards the grip holds. */
  grip: number;
  /** Where Daniela is installed: a new remote unless given. */
  hqRoot?: boolean;
  /** Installs the Corp's other cards, dealt into HQ: PAD Campaign and Ice Wall. */
  others?: (s: GameState) => GameState;
  unrezzed?: boolean;
  runnerIdentity?: string;
}

/** The Runner's first action, with Daniela installed (and rezzed) by the Corp. */
function board(b: Board): GameState {
  let s = newGame({
    hq: ["daniela-jorge-inacio", "pad-campaign", "ice-wall"],
    grip: [b.card, ...Array<string>(b.grip).fill("easy-mark")],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
    runnerIdentity: b.runnerIdentity,
  });
  setZone(s, "runner:grip", [
    `${b.card}-1`,
    ...Array.from({ length: b.grip }, (_, i) => `easy-mark-${i + 1}`),
  ]);
  s = corpInstall(s, DANIELA, b.hqRoot ? { root: "hq" } : "new");
  if (b.others) s = b.others(s);
  if (!b.unrezzed) s = rez(s, DANIELA);
  return toRunnerAction(s);
}

/** PAD Campaign in its own remote, protected by Ice Wall. */
function padBehindIceWall(s: GameState): GameState {
  s = corpInstall(s, PAD, "new");
  return corpInstall(s, ICE_WALL, { ice: serverOf(s, PAD) });
}

/** Installs the Runner's card, runs Daniela's remote and stops while accessing her. */
function accessingWith(b: Board): GameState {
  let s = runnerInstall(board(b), `${b.card}-1`);
  s = runToAccess(s, serverOf(s, DANIELA), DANIELA);
  expect(s.runner.hand).toHaveLength(b.grip);
  return s;
}

/** The Runner, and only the Runner, is asked whether to pay for Daniela. */
function expectAsked(s: GameState): void {
  expect(s.pendingChoice?.chooser).toBe("runner");
  expect(s.pendingChoice?.prompt).toBe(PROMPT);
  expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([PAY, DECLINE]);
  // Nothing of her cost is paid and she is not trashed until they answer.
  expect(s.cards[DANIELA]!.zone).toMatch(/^server:.+:root$/);
}

/** Uses `trash`, which asks about Daniela. Returns the state at the question. */
function useAndBeAsked(s: GameState, trash: Action): GameState {
  expect(legalActions(s)).toContainEqual(trash);
  const { hand, deck } = snapshot(s).runner;
  s = act(s, trash);
  expectAsked(s);
  if (trash.type !== "access_trash_from_grip") {
    expect(s.runner.hand).toEqual(hand);
  }
  expect(s.runner.deck).toEqual(deck);
  return s;
}

const answer = (s: GameState, label: string): GameState =>
  act(s, optionFor(s, label));

/**
 * Daniela was trashed for 2 grip cards, now on the bottom of the stack.
 * `drawn` cards were drawn from the top since `asked`.
 */
function expectPaid(asked: GameState, s: GameState, drawn = 0): void {
  expect(s.cards[DANIELA]!.zone).toBe("corp:archives");
  expect(s.runner.deck.slice(0, -2)).toEqual(asked.runner.deck.slice(drawn));
  const bottom = s.runner.deck.slice(-2);
  for (const id of bottom) {
    expect(asked.runner.hand).toContain(id);
    expect(s.runner.hand).not.toContain(id);
  }
}

/** Daniela is still installed and rezzed, and the stack is as it was. */
function expectStays(before: GameState, s: GameState): void {
  expect(s.cards[DANIELA]!.zone).toBe(before.cards[DANIELA]!.zone);
  expect(s.cards[DANIELA]!.rezzed).toBe(true);
  expect(s.runner.deck).toEqual(before.runner.deck);
}

/**
 * The Runner declined during an access: nothing more is paid, their one
 * mid-access ability is used (CR 7.1.4), and the access and the run end
 * with Daniela installed. Returns the state at the Runner's next action.
 */
function expectDeclinedAccess(asked: GameState, s: GameState): GameState {
  expect(legalActions(s)).not.toContainEqual(BASIC_TRASH);
  s = toRunnerAction(s);
  expect(s.run).toBeNull();
  expectStays(asked, s);
  expect(s.runner.hand).toEqual(asked.runner.hand);
  expect(s.runner.credits).toBe(asked.runner.credits);
  return s;
}

describe("Trashing Daniela Jorge Inácio with Imp (CR 1.16.10a, 1.16.10c)", () => {
  it("spends Imp's virus counter, then the Runner pays 2 random grip cards and she is trashed (CR 1.16.10c)", () => {
    coversKind("mark_additional_trash_cost_paid");
    const start = accessingWith({ card: "imp", grip: 3 });
    const asked = useAndBeAsked(start, TRASH_WITH_IMP);
    expectStateDelta(start, asked, { "cards.imp-1.virusCounters": -1 });
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
  });

  it("the Runner may decline to pay: Imp's counter is spent, no card leaves the grip and she stays (CR 1.16.10a)", () => {
    const start = accessingWith({ card: "imp", grip: 3 });
    const asked = useAndBeAsked(start, TRASH_WITH_IMP);
    const s = expectDeclinedAccess(asked, answer(asked, DECLINE));
    expectStateDelta(start, s, { "cards.imp-1.virusCounters": -1 });
  });

  it("with 1 card in the grip Imp can still be used, but her cost cannot be paid, so no card leaves the grip and she stays (CR 1.16.10b)", () => {
    const start = accessingWith({ card: "imp", grip: 1 });
    expect(legalActions(start)).toContainEqual(TRASH_WITH_IMP);
    const used = act(start, TRASH_WITH_IMP);
    expect(used.pendingChoice).toBeNull();
    const s = expectDeclinedAccess(start, used);
    expectStateDelta(start, s, { "cards.imp-1.virusCounters": -1 });
  });

  it("control: while she is unrezzed, Imp trashes her with no question and no card leaves the grip (CR 1.8.4a)", () => {
    const start = accessingWith({ card: "imp", grip: 3, unrezzed: true });
    const used = act(start, TRASH_WITH_IMP);
    expect(used.pendingChoice).toBeNull();
    const s = toRunnerAction(used);
    expect(s.cards[DANIELA]!.zone).toBe("corp:archives");
    expect(s.runner.hand).toEqual(start.runner.hand);
    expect(s.runner.deck).toEqual(start.runner.deck);
    expectStateDelta(start, s, { "cards.imp-1.virusCounters": -1 });
  });
});

describe("Trashing Daniela Jorge Inácio with Freedom Khumalo, X being her rez cost of 2 (CR 1.16.10a, 1.16.10c)", () => {
  // Cache is installed with 3 virus counters.
  const accessing = () =>
    accessingWith({ card: "cache", grip: 3, runnerIdentity: KHUMALO });

  it.skip("spends 2 virus counters, then the Runner pays 2 random grip cards and she is trashed (CR 1.16.10c) (filed, cut C)", () => {
    const start = accessing();
    const asked = useAndBeAsked(start, TRASH_WITH_KHUMALO);
    expectStateDelta(start, asked, { "cards.cache-1.virusCounters": -2 });
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
  });

  it.skip("the Runner may decline to pay: the 2 virus counters are spent, no card leaves the grip and she stays (CR 1.16.10a) (filed, cut C)", () => {
    const start = accessing();
    const asked = useAndBeAsked(start, TRASH_WITH_KHUMALO);
    const s = expectDeclinedAccess(asked, answer(asked, DECLINE));
    expectStateDelta(start, s, { "cards.cache-1.virusCounters": -2 });
  });
});

describe("Trashing Daniela Jorge Inácio with Gourmand: 'If you do, draw 1 card' (CR 1.16.10a, 1.16.10c)", () => {
  it("Gourmand is trashed, the Runner pays 2 random grip cards, she is trashed and the Runner draws 1 card (CR 1.16.10c)", () => {
    const start = accessingWith({ card: "gourmand", grip: 3 });
    const asked = useAndBeAsked(start, TRASH_WITH_GOURMAND);
    expect(asked.cards["gourmand-1"]!.zone).toBe("runner:heap");
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s, 1);
    // 3 cards, less the 2 paid, plus the top card of the stack.
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.hand).toContain(asked.runner.deck[0]);
  });

  it("the Runner may decline to pay: Gourmand is still trashed, she stays and no card is drawn (CR 1.16.10a)", () => {
    const start = accessingWith({ card: "gourmand", grip: 3 });
    const asked = useAndBeAsked(start, TRASH_WITH_GOURMAND);
    const s = expectDeclinedAccess(asked, answer(asked, DECLINE));
    expect(s.cards["gourmand-1"]!.zone).toBe("runner:heap");
  });
});

describe("Trashing Daniela Jorge Inácio in the root of HQ with Demolition Run (CR 1.16.10a, 1.16.10c)", () => {
  function accessing(): GameState {
    const s = act(board({ card: "demolition-run", grip: 3, hqRoot: true }), {
      type: "play_event",
      cardId: "demolition-run-1",
      serverId: "hq",
    });
    return walk(s, (x) => !x.run || x.run.accessingCardId === DANIELA);
  }

  it("the ability costs 0 credits, then the Runner pays 2 random grip cards and she is trashed (CR 1.16.10c)", () => {
    const start = accessing();
    const asked = useAndBeAsked(start, TRASH_WITH_DEMOLITION_RUN);
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.credits).toBe(start.runner.credits);
  });

  it("the Runner may decline to pay: no card leaves the grip and she stays in the root of HQ (CR 1.16.10a)", () => {
    const asked = useAndBeAsked(accessing(), TRASH_WITH_DEMOLITION_RUN);
    const s = expectDeclinedAccess(asked, answer(asked, DECLINE));
    expect(s.cards[DANIELA]!.zone).toBe("server:hq:root");
  });
});

describe("Trashing Daniela Jorge Inácio with Carnivore, whose own cost is 2 grip cards (CR 1.16.10b, 1.16.10c)", () => {
  it("with 4 cards in the grip, 2 are trashed for Carnivore and then 2 go under the stack for her, and she is trashed (CR 1.16.10c)", () => {
    const start = accessingWith({ card: "carnivore", grip: 4 });
    const asked = useAndBeAsked(start, TRASH_WITH_CARNIVORE);
    expectStateDelta(start, asked, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual(asked.runner.discardPile);
  });

  it("with 3 cards in the grip Carnivore can still be used: its 2 cards are trashed, the last card stays in the grip and she stays (CR 1.16.10b)", () => {
    const start = accessingWith({ card: "carnivore", grip: 3 });
    expect(legalActions(start)).toContainEqual(TRASH_WITH_CARNIVORE);
    const used = act(start, TRASH_WITH_CARNIVORE);
    expect(used.pendingChoice).toBeNull();
    const s = toRunnerAction(used);
    expectStays(start, s);
    expectStateDelta(start, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
  });
});

describe("Accessing Daniela Jorge Inácio while By Any Means is active: 'trash it and suffer 1 meat damage' (CR 1.2.4, 1.16.10a)", () => {
  /** The run on her remote, at the first choice or, with none, after the run. */
  function run(grip: number): { start: GameState; s: GameState } {
    const start = toRunnerAction(
      play(board({ card: "by-any-means", grip }), "by-any-means-1"),
    );
    const s = act(start, {
      type: "basic_run",
      serverId: serverOf(start, DANIELA),
    });
    return { start, s: passRun(s) };
  }
  function asking(grip: number): GameState {
    const { start, s } = run(grip);
    expectAsked(s);
    expect(s.runner.hand).toEqual(start.runner.hand);
    return s;
  }

  it("the Runner pays 2 random grip cards, she is trashed and the Runner suffers 1 meat damage (CR 1.16.10c)", () => {
    const asked = asking(4);
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s);
    expectStateDelta(asked, s, {
      "runner.hand.length": -3,
      "runner.discardPile.length": 1,
    });
  });

  it("the Runner may decline to pay: she stays, and the Runner still suffers the 1 meat damage (CR 1.2.4, 1.16.10a)", () => {
    const asked = asking(4);
    const s = answer(asked, DECLINE);
    expectStays(asked, s);
    expectStateDelta(asked, s, {
      "runner.hand.length": -1,
      "runner.discardPile.length": 1,
    });
  });

  it("after declining, the Runner may still trash her with the basic trash ability for 2 credits and 2 random grip cards (CR 7.1.5, 1.16.10b)", () => {
    const declined = answer(asking(4), DECLINE);
    expect(legalActions(declined)).toContainEqual(BASIC_TRASH);
    const s = toRunnerAction(act(declined, BASIC_TRASH));
    expectPaid(declined, s);
    expectStateDelta(declined, s, {
      "runner.credits": -2,
      "runner.hand.length": -2,
    });
  });

  it("after declining, with 1 card left in the grip, the basic trash ability cannot be used (CR 1.16.10b)", () => {
    const declined = answer(asking(2), DECLINE);
    expect(declined.runner.hand).toHaveLength(1);
    expect(legalActions(declined)).not.toContainEqual(BASIC_TRASH);
    expect(applyAction(declined, BASIC_TRASH).ok).toBe(false);
    expectStays(declined, toRunnerAction(declined));
  });
});

describe("Trashing Daniela Jorge Inácio with Political Operative, X being her trash cost of 2 (CR 1.16.10a, 1.16.10c)", () => {
  /** Political Operative is installed after a successful run on HQ, then used on her. */
  function used(): { start: GameState; asked: GameState } {
    let s = board({ card: "political-operative", grip: 3 });
    s = toRunnerAction(act(s, { type: "basic_run", serverId: "hq" }));
    const start = runnerInstall(s, "political-operative-1");
    s = act(start, {
      type: "use_paid_ability",
      cardId: "political-operative-1",
      abilityId: "political-operative-trash",
    });
    const her = s.pendingChoice?.options.find((o) =>
      o.label.includes("Daniela Jorge Inácio"),
    );
    s = act(s, { type: "choose_option", optionId: her!.id });
    expectAsked(s);
    // Its own cost is already paid: Political Operative and X credits.
    expectStateDelta(start, s, {
      "runner.credits": -2,
      "cards.political-operative-1.zone": { to: "runner:heap" },
    });
    expect(s.runner.hand).toEqual(start.runner.hand);
    return { start, asked: s };
  }

  it("Political Operative and 2 credits are paid, then the Runner pays 2 random grip cards and she is trashed (CR 1.16.10c)", () => {
    const { asked } = used();
    const s = answer(asked, PAY);
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.credits).toBe(asked.runner.credits);
  });

  it("the Runner may decline to pay: Political Operative and 2 credits are gone, no card leaves the grip and she stays (CR 1.16.10a)", () => {
    const { start, asked } = used();
    const s = answer(asked, DECLINE);
    expectStays(start, s);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(start.runner.hand);
    expectStateDelta(start, s, {
      "runner.credits": -2,
      "cards.political-operative-1.zone": { to: "runner:heap" },
    });
  });
});

/** The Runner has made a successful run on HQ, R&D and Archives this turn. */
function afterThreeRuns(card: string): GameState {
  let s = board({ card, grip: 3, others: padBehindIceWall });
  for (const serverId of ["hq", "rd", "archives"] as const) {
    s = toRunnerAction(act(s, { type: "basic_run", serverId }));
  }
  expect(s.runner.hand).toHaveLength(4);
  return s;
}

describe("Apocalypse trashes all installed Corp cards, Daniela Jorge Inácio among them (CR 1.2.4, 1.16.10a)", () => {
  function asking(): GameState {
    const s = play(afterThreeRuns("apocalypse"), "apocalypse-1");
    expectAsked(s);
    expect(s.runner.hand).toHaveLength(3);
    return s;
  }

  it("the Runner pays 2 random grip cards and every installed Corp card is trashed (CR 1.16.10c)", () => {
    const asked = asking();
    const s = answer(asked, PAY);
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[ICE_WALL]!.zone).toBe("corp:archives");
  });

  it("the Runner may decline to pay: she alone stays, and the other installed Corp cards are trashed (CR 1.2.4, 1.16.10a)", () => {
    const asked = asking();
    const s = answer(asked, DECLINE);
    expectStays(asked, s);
    expect(s.runner.hand).toEqual(asked.runner.hand);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[ICE_WALL]!.zone).toBe("corp:archives");
  });
});

describe("Chain Reaction: 'Trash 2 installed Corp cards', Daniela Jorge Inácio and one other (CR 1.2.4, 1.16.10a)", () => {
  /**
   * Plays Chain Reaction, choosing her and then PAD Campaign, with Ice Wall
   * left out. `label` answers the question about her cost. Returns the state
   * at that question, the end, and the ids offered at each choice of a card.
   */
  function chainReaction(label: string) {
    let s = play(afterThreeRuns("chain-reaction"), "chain-reaction-1");
    const targets = ["Trash Daniela Jorge Inácio", "Trash PAD Campaign"];
    const offered: string[][] = [];
    let asked: GameState | undefined;
    while (s.pendingChoice) {
      if (s.pendingChoice.prompt === PROMPT) {
        expect(asked, "she is paid for once").toBeUndefined();
        expectAsked(s);
        asked = s;
        s = answer(s, label);
      } else {
        offered.push(s.pendingChoice.options.map((o) => o.label));
        s = answer(s, targets.shift()!);
      }
    }
    expect(asked, "the Runner was asked about her cost").toBeDefined();
    return { asked: asked!, s, offered };
  }

  it("the Runner pays 2 random grip cards and both chosen cards are trashed (CR 1.16.10c)", () => {
    const { asked, s } = chainReaction(PAY);
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[ICE_WALL]!.zone).toMatch(/:ice$/);
  });

  it("the Runner may decline to pay: she stays and the other chosen card is trashed (CR 1.2.4, 1.16.10a)", () => {
    const { asked, s } = chainReaction(DECLINE);
    expectStays(asked, s);
    expect(s.runner.hand).toEqual(asked.runner.hand);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[ICE_WALL]!.zone).toMatch(/:ice$/);
  });

  it("after the Runner declines to pay for her, she cannot be chosen again as the second card (CR 1.15.2e)", () => {
    const { offered } = chainReaction(DECLINE);
    expect(offered[0]).toContain("Trash Daniela Jorge Inácio");
    for (const labels of offered.slice(1)) {
      expect(labels).not.toContain("Trash Daniela Jorge Inácio");
    }
  });
});

describe("Singularity trashes all cards in the root of Daniela Jorge Inácio's server (CR 1.2.4, 1.16.10a)", () => {
  /** PAD Campaign is in the same root; the run is successful and she is asked about. */
  function asking(): GameState {
    let s = board({
      card: "singularity",
      grip: 3,
      others: (x) => corpInstall(x, PAD, { root: serverOf(x, DANIELA) }),
    });
    expect(serverOf(s, PAD)).toBe(serverOf(s, DANIELA));
    s = act(s, {
      type: "play_event",
      cardId: "singularity-1",
      serverId: serverOf(s, DANIELA),
    });
    s = passRun(s);
    expectAsked(s);
    expect(s.runner.hand).toHaveLength(3);
    return s;
  }

  it("the Runner pays 2 random grip cards and both cards in the root are trashed (CR 1.16.10c)", () => {
    const asked = asking();
    const s = toRunnerAction(answer(asked, PAY));
    expectPaid(asked, s);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
  });

  it("the Runner may decline to pay: she stays and the other card in the root is trashed (CR 1.2.4, 1.16.10a)", () => {
    const asked = asking();
    const s = toRunnerAction(answer(asked, DECLINE));
    expectStays(asked, s);
    expect(s.runner.hand).toEqual(asked.runner.hand);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
  });
});
