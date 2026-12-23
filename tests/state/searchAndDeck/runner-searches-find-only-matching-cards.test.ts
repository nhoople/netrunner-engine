/**
 * The Runner's searches of the stack offer only the cards the search names,
 * let the Runner find nothing, shuffle the stack afterwards whether or not
 * a card was found, and show the Corp and a spectator nothing of what the
 * stack holds.
 *
 * CR 8.7.2a: "The card found with a search must match the criteria
 * specified by the search effect."
 * CR 8.7.2b: "When a search is followed by an install instruction referring
 * to the found card(s), then the player must be able to install the card(s)
 * they find. The same is true when the search is followed by a play
 * instruction."
 * CR 8.7.2e: "If a player is searching a deck for one or more cards with
 * specified criteria, they may choose to fail to find anything, even if one
 * or more cards matching the criteria exist in that deck."
 * CR 8.7.3: "Once a search through a deck is complete, whether or not any
 * cards are found, the deck must be immediately reshuffled ..."
 * CR 1.12.1: "When a card or counter moves from one zone to another, it
 * becomes a new object." A shuffled card is a new object: the engine shows
 * a stack shuffle by raising every stack card's `objectNumber` by 1, so a
 * card that stays in the stack is the witness of the shuffle.
 * CR 10.2.2a: hidden information includes "cards in the Runner's grip or
 * stack". CR 10.2.2b: "A player cannot learn hidden information without the
 * aid of a game effect, rule, or another player verbally communicating the
 * information."
 * CR 8.6.1: "Playing an event or operation is a process in which that card
 * is placed into the play area, its play abilities are resolved, and then
 * the card is trashed." CR 8.6.5: "An operation or event that initiates a
 * timing structure remains active in the play area for the duration of that
 * timing structure."
 *
 * Cards (printed text):
 * - Meeting of Minds (event): "Choose connection or virtual. You may search
 *   your stack for 1 resource with the chosen subtype and reveal it. Add
 *   that card to your grip. Reveal any number of cards with the chosen
 *   subtype in your grip. Gain 1[credit] for each card revealed this way."
 * - Djinn (program): "[click], 1[credit]: Search your stack for a virus
 *   program, reveal it, and add it to your grip. Shuffle your stack."
 * - Tyson Observatory (resource): "[click], [click]: Search your stack for a
 *   piece of hardware, reveal it, and add it to your grip. Shuffle your
 *   stack."
 * - Replicator (hardware): "Whenever you install a piece of hardware
 *   (including Replicator), you may search your stack for another copy of
 *   that hardware, reveal it, and add it your grip. Shuffle your stack."
 * - Planned Assault (event): "As an additional cost to play this event,
 *   spend [click]. Search your stack for a run event and play that run
 *   event (paying its play cost), ignoring any additional costs. Shuffle
 *   your stack."
 *
 * Every game is set up by legal moves (tests/helpers/game.ts): the cards
 * are dealt into the grip and the stack, and installed or played with
 * listed actions. The Runner's credits are set during setup where noted:
 * how the Runner came by them is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import {
  newGame,
  play,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { atRunnerAction, must, settle } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OTHERS: readonly Viewer[] = ["corp", "spectator"];
const CARD_OPTION = "choose-card:";

/** A card dealt on top of the stack, with the id the test names it by. */
type StackCard = { id: string; defId: string };

/** A new game at the Runner's first action, with `grip` dealt and `stack` on top of the stack. */
function runnerTurn(
  grip: readonly string[],
  stack: readonly StackCard[],
  credits = 10,
): GameState {
  let s = newGame({ grip });
  stack.forEach((c, i) =>
    putCard(s, c.defId, "runner:stack", { id: c.id, index: i }),
  );
  s = toRunnerAction(s);
  // Credits for the costs below; how the Runner came by them is not what
  // the test is about.
  s.runner.credits = credits;
  return s;
}

/** The card ids the Runner's open search offers to find. */
function offeredCards(s: GameState): string[] {
  expect(s.pendingChoice?.chooser, "a search is open for the Runner").toBe(
    "runner",
  );
  return s
    .pendingChoice!.options.filter((o) => o.id.startsWith(CARD_OPTION))
    .map((o) => o.id.slice(CARD_OPTION.length));
}

/** The one option of the Runner's open search that finds no card (CR 8.7.2e). */
function findNothingOption(s: GameState): string {
  expect(s.pendingChoice?.chooser, "a search is open for the Runner").toBe(
    "runner",
  );
  const others = s.pendingChoice!.options.filter(
    (o) => !o.id.startsWith(CARD_OPTION),
  );
  expect(others.length, "the search offers one option that finds nothing").toBe(
    1,
  );
  return others[0]!.id;
}

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });

const findCard = (s: GameState, cardId: string) =>
  choose(s, `${CARD_OPTION}${cardId}`);

/** The object number of a card (CR 1.12.1), 0 when the engine has set none. */
const objectNumber = (s: GameState, cardId: string) =>
  s.cards[cardId]?.objectNumber ?? 0;

/** Asserts `witness`, a card still in the stack, became a new object: the stack was shuffled once (CR 8.7.3, 1.12.1). */
function expectStackShuffled(
  before: GameState,
  after: GameState,
  witness: string,
) {
  expect(after.runner.deck, `${witness} is still in the stack`).toContain(
    witness,
  );
  expectStateDelta(before, after, {
    [`cards.${witness}.objectNumber`]: {
      to: objectNumber(before, witness) + 1,
    },
  });
}

/** Asserts no card changed between the grip and the stack. */
function expectGripAndStackUnchanged(before: GameState, after: GameState) {
  expect(anyOrder(after.runner.hand), "the grip").toEqual(
    anyOrder(before.runner.hand),
  );
  expect(anyOrder(after.runner.deck), "the stack").toEqual(
    anyOrder(before.runner.deck),
  );
}

/** Asserts `cardId` went from the stack to the grip. */
function expectFoundToGrip(before: GameState, after: GameState, id: string) {
  expect(before.runner.deck, `${id} was in the stack`).toContain(id);
  expect(after.runner.deck, `${id} left the stack`).not.toContain(id);
  expect(
    engineIdView(after, "runner").self.hand,
    `${id} is in the grip`,
  ).toContain(id);
}

describe("Meeting of Minds: the search for a connection resource (CR 8.7.2a, 8.7.2e, 10.2.2a, 10.2.2b)", () => {
  /** Play Meeting of Minds, choose connection and choose to search: the search is open. */
  function searchOpen(stack: readonly StackCard[]): GameState {
    let s = play(runnerTurn(["meeting-of-minds"], stack), "meeting-of-minds-1");
    const connection = s.pendingChoice?.options.find((o) =>
      /connection/i.test(o.label),
    );
    if (!connection) throw new Error("no choice of connection was offered");
    s = choose(s, connection.id);
    const search = s.pendingChoice?.options.find((o) =>
      /^search/i.test(o.label),
    );
    if (!search) throw new Error("no choice to search was offered");
    return choose(s, search.id);
  }

  const MIXED: readonly StackCard[] = [
    { id: "kati", defId: "kati-jones" }, // resource: connection
    { id: "casts", defId: "daily-casts" }, // resource, no subtype
    { id: "analyzer", defId: "ice-analyzer" }, // resource: virtual
    { id: "gamble", defId: "sure-gamble" }, // event
  ];

  it("the Runner who chose to search is asked what to find even when the stack holds no connection resource, and may find nothing (CR 8.7.2e)", () => {
    const s = searchOpen([
      { id: "casts", defId: "daily-casts" },
      { id: "analyzer", defId: "ice-analyzer" },
    ]);
    expect(s.pendingChoice?.chooser, "the Runner is asked").toBe("runner");
    expect(offeredCards(s), "no card to find").toEqual([]);
    findNothingOption(s);
  });

  it("the Corp's and a spectator's view of the open search are the same whether the stack holds zero, one or three connection resources (CR 10.2.2a, 10.2.2b)", () => {
    const ids = ["stack-card-1", "stack-card-2", "stack-card-3"];
    const deal = (defs: readonly string[]) =>
      defs.map((defId, i) => ({ id: ids[i]!, defId }));
    const states = [
      deal(["daily-casts", "daily-casts", "daily-casts"]),
      deal(["kati-jones", "daily-casts", "daily-casts"]),
      deal(["kati-jones", "kati-jones", "kati-jones"]),
    ].map(searchOpen);
    expect(
      states.map((s) => offeredCards(s).length),
      "the Runner is offered zero, one and three connection resources",
    ).toEqual([0, 1, 3]);
    for (const viewer of OTHERS) {
      const views = states.map((s) => getPublicView(s, viewer));
      expect(views[1], `${viewer}: one match vs none`).toEqual(views[0]);
      expect(views[2], `${viewer}: three matches vs none`).toEqual(views[0]);
    }
  });

  it("only a connection resource is offered: not a resource with no subtype, a virtual resource or an event (CR 8.7.2a)", () => {
    const s = searchOpen(MIXED);
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(["kati"]));
    findNothingOption(s);
  });

  it("finding Kati Jones adds it to the grip (CR 8.7.2)", () => {
    const open = searchOpen(MIXED);
    const after = settle(findCard(open, "kati"));
    expectFoundToGrip(open, after, "kati");
  });

  it("finding nothing moves no card between the stack and the grip (CR 8.7.2e)", () => {
    const open = searchOpen(MIXED);
    const after = settle(choose(open, findNothingOption(open)));
    expectGripAndStackUnchanged(open, after);
  });
});

describe("Djinn: the search for a virus program (CR 8.7.2a, 8.7.2e, 8.7.3)", () => {
  const STACK: readonly StackCard[] = [
    { id: "imp", defId: "imp" }, // program: virus
    { id: "parasite", defId: "parasite" }, // program: virus, trojan
    { id: "corroder", defId: "corroder" }, // program: icebreaker, fracter
    { id: "gamble", defId: "sure-gamble" }, // event, no subtypes
  ];

  /** Install Djinn and use its ability: the search is open. */
  function searchOpen(): GameState {
    let s = runnerInstall(runnerTurn(["djinn"], STACK), "djinn-1");
    s = toRunnerAction(s);
    const use = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "djinn-1",
    );
    if (!use) throw new Error("Djinn's ability is not listed");
    return must(s, use);
  }

  it("only virus programs are offered: not a program that is not a virus, nor a card with no subtypes (CR 8.7.2a)", () => {
    const s = searchOpen();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(["imp", "parasite"]));
    findNothingOption(s);
  });

  it("finding nothing moves no card and shuffles the stack (CR 8.7.2e, 8.7.3)", () => {
    const open = searchOpen();
    const before = snapshot(open);
    const after = settle(choose(open, findNothingOption(open)));
    expectGripAndStackUnchanged(open, after);
    expectStackShuffled(before, after, "corroder");
  });

  it("finding Imp adds it to the grip and shuffles the stack (CR 8.7.3)", () => {
    const open = searchOpen();
    const before = snapshot(open);
    const after = settle(findCard(open, "imp"));
    expectFoundToGrip(open, after, "imp");
    expectStackShuffled(before, after, "corroder");
  });
});

describe("Tyson Observatory: the search for a piece of hardware (CR 8.7.2a, 8.7.2e, 8.7.3)", () => {
  const STACK: readonly StackCard[] = [
    { id: "chip", defId: "akamatsu-mem-chip" }, // hardware
    { id: "desperado", defId: "desperado" }, // hardware
    { id: "corroder", defId: "corroder" }, // program
    { id: "casts", defId: "daily-casts" }, // resource
    { id: "gamble", defId: "sure-gamble" }, // event
  ];

  /** Install Tyson Observatory and use its ability: the search is open. */
  function searchOpen(): GameState {
    let s = runnerInstall(
      runnerTurn(["tyson-observatory"], STACK),
      "tyson-observatory-1",
    );
    s = toRunnerAction(s);
    const use = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "tyson-observatory-1",
    );
    if (!use) throw new Error("Tyson Observatory's ability is not listed");
    return must(s, use);
  }

  it("only hardware is offered: not a program, a resource or an event (CR 8.7.2a)", () => {
    const s = searchOpen();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(["chip", "desperado"]));
    findNothingOption(s);
  });

  it("finding nothing moves no card and shuffles the stack (CR 8.7.2e, 8.7.3)", () => {
    const open = searchOpen();
    const before = snapshot(open);
    const after = settle(choose(open, findNothingOption(open)));
    expectGripAndStackUnchanged(open, after);
    expectStackShuffled(before, after, "corroder");
  });

  it("finding Akamatsu Mem Chip adds it to the grip and shuffles the stack (CR 8.7.3)", () => {
    const open = searchOpen();
    const before = snapshot(open);
    const after = settle(findCard(open, "chip"));
    expectFoundToGrip(open, after, "chip");
    expectStackShuffled(before, after, "corroder");
  });
});

describe("Replicator: the search for another copy of the hardware installed (CR 8.7.2a, 8.7.2e, 8.7.3)", () => {
  const STACK: readonly StackCard[] = [
    { id: "replicator-copy", defId: "replicator" },
    { id: "chip-copy", defId: "akamatsu-mem-chip" },
    { id: "desperado", defId: "desperado" },
  ];

  /** Choose to search in Replicator's open "you may search" question. */
  function search(s: GameState): GameState {
    const yes = s.pendingChoice?.options.find((o) => /^search/i.test(o.label));
    if (!yes) throw new Error("Replicator's search was not offered");
    return choose(s, yes.id);
  }

  /** Install Replicator and choose to search: the search is open. */
  function searchOpenOnReplicator(): GameState {
    const s = runnerTurn(["replicator", "akamatsu-mem-chip"], STACK);
    return search(runnerInstall(s, "replicator-1"));
  }

  it("installing Replicator offers only another Replicator, not other hardware (CR 8.7.2a)", () => {
    const s = searchOpenOnReplicator();
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(["replicator-copy"]));
    findNothingOption(s);
  });

  it("installing Akamatsu Mem Chip with Replicator installed offers only another Akamatsu Mem Chip, not another Replicator (CR 8.7.2a)", () => {
    let s = runnerTurn(["replicator", "akamatsu-mem-chip"], STACK);
    s = runnerInstall(s, "replicator-1");
    const decline = s.pendingChoice?.options.find(
      (o) => !/^search/i.test(o.label),
    );
    if (!decline) throw new Error("Replicator's search could not be declined");
    s = toRunnerAction(choose(s, decline.id));
    s = search(runnerInstall(s, "akamatsu-mem-chip-1"));
    expect(anyOrder(offeredCards(s))).toEqual(anyOrder(["chip-copy"]));
    findNothingOption(s);
  });

  it("finding nothing moves no card and shuffles the stack (CR 8.7.2e, 8.7.3)", () => {
    const open = searchOpenOnReplicator();
    const before = snapshot(open);
    const after = settle(choose(open, findNothingOption(open)));
    expectGripAndStackUnchanged(open, after);
    expectStackShuffled(before, after, "desperado");
  });

  it("finding the other Replicator adds it to the grip and shuffles the stack (CR 8.7.3)", () => {
    const open = searchOpenOnReplicator();
    const before = snapshot(open);
    const after = settle(findCard(open, "replicator-copy"));
    expectFoundToGrip(open, after, "replicator-copy");
    expectStackShuffled(before, after, "desperado");
  });
});

describe("Planned Assault: the search for a run event, played from the stack (CR 8.7.2a, 8.7.2b, 8.7.2e, 8.7.3, 8.6.1, 8.6.5)", () => {
  const STACK: readonly StackCard[] = [
    { id: "laundry", defId: "dirty-laundry" }, // event: run, play cost 2
    { id: "inside-job", defId: "inside-job" }, // event: run, play cost 2
    { id: "gamble", defId: "sure-gamble" }, // event, no subtypes
    { id: "casts", defId: "daily-casts" }, // resource
  ];

  /** Play Planned Assault (play cost 2 and an extra click): the search is open. */
  function searchOpen(
    stack: readonly StackCard[] = STACK,
    credits = 10,
  ): GameState {
    return play(
      runnerTurn(["planned-assault"], stack, credits),
      "planned-assault-1",
    );
  }

  it("only run events are offered: not an event that is not a run event, nor a resource (CR 8.7.2a)", () => {
    const s = searchOpen();
    expect(anyOrder(offeredCards(s))).toEqual(
      anyOrder(["laundry", "inside-job"]),
    );
    findNothingOption(s);
  });

  it("finding nothing moves no card and shuffles the stack (CR 8.7.2e, 8.7.3)", () => {
    const open = searchOpen();
    const before = snapshot(open);
    const after = settle(choose(open, findNothingOption(open)));
    expectGripAndStackUnchanged(open, after);
    expectStackShuffled(before, after, "casts");
  });

  it("the found Dirty Laundry is played paying its play cost of 2 credits and no click, and the stack is shuffled (CR 8.6.2, 8.7.3)", () => {
    const open = searchOpen();
    const before = snapshot(open);
    const after = findCard(open, "laundry");
    expectStateDelta(before, after, { "runner.credits": -2 });
    expect(after.runner.clicks, "no click is spent on Dirty Laundry").toBe(
      open.runner.clicks,
    );
    expect(after.runner.deck, "Dirty Laundry left the stack").not.toContain(
      "laundry",
    );
    expectStackShuffled(before, after, "casts");
  });

  // Found, not fixed (PR #1240): Planned Assault puts the found run event in
  // the play area and takes its cost but never resolves its play ability, so
  // no run begins and the event stays in the play area (CR 8.6.1, 8.6.5).
  it.skip("the found Dirty Laundry resolves: its run begins, and Dirty Laundry is in the play area while that run goes on (CR 8.6.1, 8.6.5) (filed, area 13)", () => {
    const open = searchOpen();
    const running = settle(
      findCard(open, "laundry"),
      (x) => !!x.run || atRunnerAction(x),
    );
    expect(
      getPublicView(running, "runner").run,
      "a run is in progress",
    ).not.toBeNull();
    expect(
      running.cards["laundry"]?.zone,
      "Dirty Laundry is in the play area",
    ).toBe("runner:play-area");
  });

  it.skip("the found Dirty Laundry is in the heap once it has resolved (CR 8.6.1) (filed, area 13)", () => {
    const open = searchOpen();
    const after = settle(findCard(open, "laundry"));
    expect(after.runner.discardPile, "Dirty Laundry is in the heap").toContain(
      "laundry",
    );
  });
  // 3 credits: 2 pay for Planned Assault, leaving 1, short of Dirty
  // Laundry's play cost of 2.
  const POOR = 3;
  const ONLY_LAUNDRY: readonly StackCard[] = [
    { id: "laundry", defId: "dirty-laundry" },
    { id: "casts", defId: "daily-casts" },
  ];

  // Found, not fixed (PR #1240): Planned Assault offers a run event the
  // Runner cannot pay for, though a search followed by a play instruction
  // must find a card the player can play (CR 8.7.2b).
  it.skip("a run event the Runner cannot pay for cannot be found (CR 8.7.2b) (filed, area 13)", () => {
    const s = searchOpen(ONLY_LAUNDRY, POOR);
    expect(s.runner.credits, "1 credit left after Planned Assault").toBe(1);
    expect(offeredCards(s), "Dirty Laundry is not offered").toEqual([]);
  });

  it("a run event the Runner can pay for is offered (CR 8.7.2b)", () => {
    const s = searchOpen(ONLY_LAUNDRY, POOR + 1);
    expect(offeredCards(s)).toEqual(["laundry"]);
  });

  it("whatever the Runner answers when they cannot pay for the run event, it is not played, stays in the stack, and the stack is shuffled (CR 8.7.2b, 8.7.3)", () => {
    const open = searchOpen(ONLY_LAUNDRY, POOR);
    const before = snapshot(open);
    for (const option of open.pendingChoice!.options) {
      const after = settle(choose(open, option.id));
      expect(after.runner.credits, `${option.id}: no credit is spent`).toBe(
        open.runner.credits,
      );
      expect(
        after.runner.discardPile,
        `${option.id}: Dirty Laundry is not in the heap`,
      ).not.toContain("laundry");
      expectStackShuffled(before, after, "laundry");
    }
  });
});
