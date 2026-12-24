/**
 * Cards that host other cards: what may be hosted, facedown or faceup, and
 * where the hosted cards go. Written from the CR and the printed text alone.
 *
 * - Glenn Station (agenda 4/2): "Glenn Station can host a single card.
 *   [click]: Host a card from HQ facedown on Glenn Station. [click]: Add a
 *   card on Glenn Station to HQ."
 * - Bookmark (hardware, 0): "[click]: Host up to 3 cards from your grip
 *   facedown on this hardware (you may look at these cards at any time).
 *   [click]: Add all hosted cards to your grip. [trash]: Add all hosted cards
 *   to your grip."
 * - Street Peddler (resource, 0): "When you install Street Peddler, host the
 *   top 3 cards of your stack facedown on Street Peddler (you may look at
 *   these cards at any time). [trash]: Install 1 card hosted on Street
 *   Peddler, lowering its install cost by 1."
 * - The Supplier (resource, 3): "[click]: Host a resource or piece of hardware
 *   from your grip on The Supplier. When your turn begins, you may install a
 *   hosted card, lowering the install cost by 2."
 * - London Library (resource, 3): "Trash all programs hosted on London Library
 *   when your turn ends. [click]: Install a non-virus program from your grip
 *   on London Library, ignoring the install cost. [click]: Add a program on
 *   London Library to your grip."
 * - Customized Secretary (program, 2): "When you install Customized Secretary
 *   reveal the top 5 cards of the stack. You may host any number of revealed
 *   programs from your stack on it. Shuffle your stack. [click]: Install a
 *   hosted program, paying all install costs."
 * - CR 9.5.5: cards hosted on a card trashed as a cost are set aside while the
 *   ability resolves; CR 1.2.4: do as much of an instruction as possible.
 */
import { describe, expect, it } from "vitest";
import { legalActions, type GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  endTurn,
  installAndScore,
  newGame,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { drive, pick } from "../../rulings/rulings-helpers.js";

const optionIds = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** The cards the open choice offers, without its "done" or "decline". */
const offered = (s: GameState) =>
  anyOrder(
    (optionIds(s) ?? [])
      .filter((id) => id.includes(":"))
      .map((id) => id.split(":")[1]!),
  );

/** The cards hosted on `hostId`. */
const on = (s: GameState, hostId: string) =>
  anyOrder(
    Object.values(s.cards)
      .filter((c) => c.hostId === hostId)
      .map((c) => c.id),
  );

const use = (s: GameState, cardId: string, abilityId: string) =>
  act(s, { type: "use_paid_ability", cardId, abilityId });

const usable = (s: GameState, cardId: string, abilityId: string) =>
  legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId === abilityId,
  );

/** The Runner's action with `cardId` installed and `credits` left. */
function installed(
  cards: { grip: readonly string[]; stack?: readonly string[] },
  cardId: string,
  credits: number,
): GameState {
  let s = toRunnerAction(newGame(cards));
  s.runner.credits = 20; // the install is not under test
  s = runnerInstall(s, cardId);
  s.runner.credits = credits;
  return s;
}

describe("Glenn Station", () => {
  const GLENN = "glenn-station-1";

  /** Glenn Station scored; the Corp's action with Hedge Fund and Snare! in HQ. */
  function scored(): GameState {
    let s = newGame({
      hq: ["glenn-station", "hedge-fund", "snare"],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    s = installAndScore(s, GLENN);
    return toCorpAction(endTurn(s));
  }

  it("hosts one card from HQ facedown for a click, and the Runner is not told which (CR 1.13.6b, 1.21.1, 10.2.2a)", () => {
    let s = scored();
    const before = snapshot(s);
    s = use(s, GLENN, "glenn-host");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(offered(s)).toEqual(anyOrder(s.corp.hand));
    s = pick(s, "snare-1");
    expectStateDelta(before, s, { "corp.clicks": -1 });
    expect(on(s, GLENN)).toEqual(["snare-1"]);
    expect(s.cards["snare-1"]!.faceup).toBe(false);
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder(before.corp.hand.filter((id) => id !== "snare-1")),
    );
    expect(JSON.stringify(engineIdView(s, "runner"))).not.toContain("Snare!");
  });

  it("cannot take a second card, and takes one again after the first returns to HQ (CR 1.13.6b)", () => {
    let s = pick(use(scored(), GLENN, "glenn-host"), "snare-1");
    s = toCorpAction(s);
    s.corp.clicks = 6; // several uses in one turn
    if (usable(s, GLENN, "glenn-host")) {
      s = toCorpAction(use(s, GLENN, "glenn-host"));
    }
    expect(on(s, GLENN)).toEqual(["snare-1"]);
    const before = snapshot(s);
    s = use(s, GLENN, "glenn-retrieve");
    if (s.pendingChoice) s = pick(s, "snare-1");
    expectStateDelta(before, s, { "corp.clicks": -1 });
    expect(anyOrder(s.corp.hand)).toEqual(
      anyOrder([...before.corp.hand, "snare-1"]),
    );
    expect(on(s, GLENN)).toEqual([]);
    s = pick(use(toCorpAction(s), GLENN, "glenn-host"), "hedge-fund-1");
    expect(on(s, GLENN)).toEqual(["hedge-fund-1"]);
  });
});

describe("Bookmark", () => {
  const B = "bookmark-1";
  const FOUR = ["sure-gamble", "corroder", "diesel", "mimic"];
  const board = () =>
    toRunnerAction(installed({ grip: ["bookmark", ...FOUR] }, B, 5));

  it("hosts up to 3 cards of any type facedown for one click, then asks no more, and the Corp is told no name (CR 1.21.1, 10.2.3a)", () => {
    let s = board();
    const before = snapshot(s);
    s = use(s, B, "bookmark-host");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(anyOrder(s.runner.hand));
    for (const id of ["sure-gamble-1", "corroder-1", "diesel-1"]) {
      s = pick(s, id);
    }
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(on(s, B)).toEqual(
      anyOrder(["corroder-1", "diesel-1", "sure-gamble-1"]),
    );
    for (const id of on(s, B)) expect(s.cards[id]!.faceup).toBe(false);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["mimic-1", "runner-program-1"]),
    );
    expect(JSON.stringify(engineIdView(s, "corp"))).not.toMatch(
      /Sure Gamble|Corroder|Diesel/,
    );
  });

  it("may host fewer than 3, or none (CR 1.15.3)", () => {
    let s = pick(use(board(), B, "bookmark-host"), "diesel-1");
    s = pick(s, "bookmark-done");
    expect(s.pendingChoice).toBeNull();
    expect(on(s, B)).toEqual(["diesel-1"]);

    let none = board();
    const hand = anyOrder(none.runner.hand);
    none = pick(use(none, B, "bookmark-host"), "bookmark-done");
    expect(none.pendingChoice).toBeNull();
    expect(on(none, B)).toEqual([]);
    expect(anyOrder(none.runner.hand)).toEqual(hand);
  });

  it("with an empty grip hosts nothing and play goes on (CR 1.2.4)", () => {
    let s = newGame({ grip: ["bookmark"] });
    setZone(s, "runner:grip", [B]);
    s = toRunnerAction(runnerInstall(toRunnerAction(s), B));
    // The first turn has no draw: the grip is empty.
    expect(s.runner.hand).toEqual([]);
    const clicks = s.runner.clicks;
    if (usable(s, B, "bookmark-host")) {
      s = use(s, B, "bookmark-host");
      if (s.pendingChoice) s = pick(s, "done");
      expect(toRunnerAction(s).runner.clicks).toBe(clicks - 1);
    }
    expect(s.pendingChoice).toBeNull();
    expect(on(s, B)).toEqual([]);
  });

  /** Sure Gamble and Corroder on Bookmark. */
  function two(): GameState {
    let s = use(board(), B, "bookmark-host");
    s = pick(pick(s, "sure-gamble-1"), "corroder-1");
    return pick(s, "bookmark-done");
  }

  it("its click ability adds every hosted card to the grip and leaves Bookmark installed (CR 1.2.1)", () => {
    let s = toRunnerAction(two());
    const before = snapshot(s);
    s = use(s, B, "bookmark-to-grip-click");
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder([...before.runner.hand, "sure-gamble-1", "corroder-1"]),
    );
    expect(on(s, B)).toEqual([]);
    expect(s.runner.installed).toContain(B);
  });

  it("its trash ability adds every hosted card to the grip for no click, and only Bookmark is in the heap (CR 9.5.5)", () => {
    let s = two();
    const before = snapshot(s);
    s = use(s, B, "bookmark-to-grip-trash");
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder([...before.runner.hand, "sure-gamble-1", "corroder-1"]),
    );
    expect(s.runner.discardPile).toEqual([B]);
  });
});

describe("Street Peddler", () => {
  const P = "street-peddler-1";

  /** Street Peddler installed with exactly `stack` in the stack. */
  function withStack(stack: readonly string[]): GameState {
    const s = newGame({ grip: ["street-peddler"], stack });
    // The rest of the default stack is left out of the game.
    setZone(
      s,
      "runner:stack",
      stack.map((id) => `${id}-1`),
    );
    return runnerInstall(toRunnerAction(s), P);
  }

  it("with 5 cards in the stack hosts the top 3 facedown and leaves the other 2 in order (CR 1.21.1)", () => {
    const s = withStack([
      "corroder",
      "sure-gamble",
      "mimic",
      "diesel",
      "daily-casts",
    ]);
    expect(on(s, P)).toEqual(
      anyOrder(["corroder-1", "mimic-1", "sure-gamble-1"]),
    );
    for (const id of on(s, P)) expect(s.cards[id]!.faceup).toBe(false);
    expect(s.runner.deck).toEqual(["diesel-1", "daily-casts-1"]);
    expect(JSON.stringify(engineIdView(s, "corp"))).not.toMatch(
      /Corroder|Mimic|Sure Gamble/,
    );
  });

  it("with 2 cards in the stack hosts both, and with none hosts nothing and play goes on (CR 1.2.4)", () => {
    const two = withStack(["corroder", "mimic"]);
    expect(on(two, P)).toEqual(anyOrder(["corroder-1", "mimic-1"]));
    expect(two.runner.deck).toEqual([]);
    const none = withStack([]);
    expect(on(none, P)).toEqual([]);
    expect(none.pendingChoice).toBeNull();
    expect(none.runner.installed).toEqual([P]);
    expect(toRunnerAction(none).runner.clicks).toBe(3);
  });

  it("trashed, installs one hosted card for 1 less and the others go to the heap faceup (CR 9.5.5, 8.1.4c)", () => {
    let s = withStack(["corroder", "sure-gamble", "mimic", "diesel"]);
    const before = snapshot(s);
    s = use(s, P, "street-peddler-install");
    // An event cannot be installed.
    expect(offered(s)).toEqual(anyOrder(["corroder-1", "mimic-1"]));
    s = pick(s, "corroder-1");
    // Corroder costs 2.
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(s.runner.clicks).toBe(before.runner.clicks);
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(s.cards["corroder-1"]!.faceup).toBe(true);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["mimic-1", P, "sure-gamble-1"]),
    );
    expect(s.cards["mimic-1"]!.faceup).toBe(true);
    expect(s.runner.deck).toEqual(["diesel-1"]);
  });
});

describe("The Supplier", () => {
  const S = "the-supplier-1";
  const GRIP = ["the-supplier", "daily-casts", "akamatsu-mem-chip", "corroder"];

  /** Daily Casts hosted; played on to the choice when the Runner's next turn begins, with `credits`. */
  function nextTurn(credits: number): GameState {
    let s = toRunnerAction(installed({ grip: GRIP }, S, credits));
    s = pick(use(s, S, "supplier-host"), "daily-casts-1");
    s = toCorpAction(s);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s.runner.credits = credits;
    return drive(s, (x) => x.timingKey === "runner.takeAction");
  }

  it("offers resources and hardware from the grip, not programs or events, and hosts the card faceup, not installed (CR 1.13.2a, 1.15.2b)", () => {
    let s = toRunnerAction(installed({ grip: [...GRIP, "sure-gamble"] }, S, 5));
    const before = snapshot(s);
    s = use(s, S, "supplier-host");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offered(s)).toEqual(
      anyOrder(["akamatsu-mem-chip-1", "daily-casts-1"]),
    );
    s = pick(s, "daily-casts-1");
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(s.runner.credits).toBe(5);
    expect(on(s, S)).toEqual(["daily-casts-1"]);
    expect(s.cards["daily-casts-1"]!.faceup).toBe(true);
    expect(s.runner.installed).toEqual([S]);
  });

  it("when the turn begins the Runner may install the hosted card for 2 less (CR 1.16.5, 9.3.7c)", () => {
    let s = nextTurn(1);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["install:daily-casts-1", "decline"]),
    );
    s = pick(s, "daily-casts-1");
    // Daily Casts costs 3.
    expect(s.runner.credits).toBe(0);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([S, "daily-casts-1"]),
    );
    expect(on(s, S)).toEqual([]);
    expect(toRunnerAction(s).runner.clicks).toBe(4);
  });

  it("declined, the card stays hosted and no credits are spent (CR 9.3.7c)", () => {
    const s = pick(nextTurn(1), "decline");
    expect(s.runner.credits).toBe(1);
    expect(on(s, S)).toEqual(["daily-casts-1"]);
    expect(s.runner.installed).toEqual([S]);
  });
});

describe("London Library", () => {
  const L = "london-library-1";
  const GRIP = ["london-library", "corroder", "mimic", "datasucker"];
  const board = () => toRunnerAction(installed({ grip: GRIP }, L, 0));

  const hostProgram = (s: GameState, id: string) => {
    s = pick(use(s, L, "london-library-host"), id);
    // Trashing an installed program first is offered (CR 8.5.6c): trash none.
    if (s.pendingChoice) s = pick(s, "done");
    return toRunnerAction(s);
  };

  it("installs a non-virus program on itself for a click and no credits, and never offers a virus (CR 1.15.2b, 1.16.5)", () => {
    let s = board();
    const before = snapshot(s);
    s = use(s, L, "london-library-host");
    expect(offered(s)).toEqual(
      anyOrder(["corroder-1", "mimic-1", "runner-program-1"]),
    );
    s = pick(s, "corroder-1");
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(s.runner.credits).toBe(0);
    expect(on(s, L)).toEqual(["corroder-1"]);
    expect(s.runner.installed).toContain("corroder-1");
  });

  it("returns one hosted program of the Runner's choice to the grip for a click (CR 1.15.2b)", () => {
    let s = hostProgram(hostProgram(board(), "corroder-1"), "mimic-1");
    const before = snapshot(s);
    s = use(s, L, "london-library-to-grip");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = pick(s, "corroder-1");
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(s.runner.hand).toContain("corroder-1");
    expect(on(s, L)).toEqual(["mimic-1"]);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("trashes every hosted program, and no other, when the Runner's turn ends (CR 9.3.7c)", () => {
    let s = toRunnerAction(newGame({ grip: [...GRIP, "gordian-blade"] }));
    s.runner.credits = 20; // installs, not under test
    s.runner.clicks = 6;
    s = runnerInstall(runnerInstall(s, L), "gordian-blade-1");
    s = hostProgram(hostProgram(toRunnerAction(s), "corroder-1"), "mimic-1");
    expect(on(s, L)).toEqual(anyOrder(["corroder-1", "mimic-1"]));
    s = toCorpAction(s);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", "mimic-1"]),
    );
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder([L, "gordian-blade-1"]),
    );
  });

  it("with only a virus in the grip installs nothing and play goes on (CR 1.2.4)", () => {
    let s = newGame({ grip: ["london-library", "datasucker"] });
    setZone(s, "runner:grip", [L, "datasucker-1"]);
    s = toRunnerAction(s);
    s = toRunnerAction(runnerInstall(s, L));
    s = use(s, L, "london-library-host");
    // The grip is hidden, so the question may be asked; no card is offered.
    if (s.pendingChoice) {
      expect(JSON.stringify(optionIds(s))).not.toContain("datasucker-1");
      s = pick(s, optionIds(s)![0]!);
    }
    expect(on(s, L)).toEqual([]);
    expect(s.runner.hand).toEqual(["datasucker-1"]);
    expect(toRunnerAction(s).runner.clicks).toBe(2);
  });
});

describe("Customized Secretary", () => {
  const C = "customized-secretary-1";
  const STACK = [
    "corroder",
    "sure-gamble",
    "mimic",
    "daily-casts",
    "crypsis",
    "gordian-blade",
  ];
  const board = () =>
    installed({ grip: ["customized-secretary"], stack: STACK }, C, 2);

  it.skip("reveals the top 5 and offers only the programs among them, in any number (filed, area 13, CR 1.15.2b)", () => {
    let s = board();
    expect(s.pendingChoice?.chooser).toBe("runner");
    // Not the sixth card, Gordian Blade, and not the event or resource.
    expect(offered(s)).toEqual(
      anyOrder(["corroder-1", "crypsis-1", "mimic-1"]),
    );
    s = pick(pick(s, "corroder-1"), "crypsis-1");
    s = pick(s, "done");
    expect(on(s, C)).toEqual(anyOrder(["corroder-1", "crypsis-1"]));
    expect(s.runner.installed).toEqual([C]);
    // Everything else is in the stack, whatever its order.
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder([
        "daily-casts-1",
        "gordian-blade-1",
        "mimic-1",
        "runner-fill-1",
        "runner-fill-2",
        "runner-fill-3",
        "sure-gamble-1",
      ]),
    );
    expect(s.runner.discardPile).toEqual([]);
  });

  it.skip("may host none: every revealed card stays in the stack (filed, area 13, CR 1.15.3)", () => {
    const s = pick(board(), "done");
    expect(on(s, C)).toEqual([]);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.deck).toHaveLength(STACK.length + 3);
    for (const id of STACK) expect(s.runner.deck).toContain(`${id}-1`);
  });

  it("asks for no program when none is among the top 5 (CR 1.2.4)", () => {
    let s = installed(
      {
        grip: ["customized-secretary"],
        stack: [
          "sure-gamble",
          "diesel",
          "daily-casts",
          "kati-jones",
          "easy-mark",
          "corroder",
        ],
      },
      C,
      2,
    );
    if (s.pendingChoice) {
      expect(offered(s)).toEqual([]);
      s = pick(s, "done");
    }
    expect(on(s, C)).toEqual([]);
    expect(s.runner.deck).toHaveLength(9);
  });

  it.skip("installs a hosted program for a click and its full cost (filed, area 13, CR 1.16.1)", () => {
    let s = pick(pick(board(), "corroder-1"), "done");
    s = toRunnerAction(s);
    const ability = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === C,
    )!;
    const before = snapshot(s);
    s = act(s, ability);
    if (s.pendingChoice) s = pick(s, "corroder-1");
    if (s.pendingChoice) s = pick(s, "done");
    expectStateDelta(before, s, { "runner.clicks": -1, "runner.credits": -2 });
    expect(anyOrder(s.runner.installed)).toEqual(anyOrder([C, "corroder-1"]));
    expect(on(s, C)).toEqual([]);
  });
});
