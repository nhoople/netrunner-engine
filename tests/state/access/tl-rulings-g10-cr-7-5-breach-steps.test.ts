/**
 * TL-rulings batch g10: the steps of breaching a server (CR 7.5) and what
 * ends a breach, from the gap-finder run G10 (run-G10-cr-7.4-7.5.md),
 * situations G10-7 to G10-11, G10-13 and G10-14.
 *
 * CR 7.5.1: "Breaching the server formally begins. Conditions related to
 * breaching this server are met." CR 7.5.2: "If the breached server is
 * Archives, turn all cards in the Corp's discard pile faceup." CR 7.5.4:
 * "The Runner chooses a candidate. If they cannot, skip to step 7.5.7."
 * CR 7.5.7: "The breach is complete. Conditions related to the breach
 * ending are met." CR 9.2.8b: "Reaction windows give both players priority,
 * starting with the active player." CR 9.2.8e: the player with priority
 * "may pass with optional conditional abilities still pending, in which case
 * those abilities lose their pending status without being triggered."
 * CR 10.3.1c: "If the agendas in either player's score area total 7 or more
 * agenda points, that player wins the game." CR 1.7.1: "The game ends when a
 * player meets one of their win conditions."
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { drive, must, pick } from "../../rulings/rulings-helpers.js";
import { engineIdView } from "../../helpers/seatView.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

const HQ_RANDOM = "hq:random-card";

/** The cards the breach offers for access now (a random HQ card is `hq:random-card`). */
function offers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

function listed(s: GameState, type: Action["type"]): boolean {
  return legalActions(s).some((a) => a.type === type);
}

/**
 * Walk the run passively (every window passed, no jack out, nothing broken,
 * the breach option taken) until the breach offers a card, a choice other
 * than the breach opens, or the run ends.
 */
function toBreach(s: GameState): GameState {
  for (let i = 0; i < 20; i++) {
    s = drive(s, (x) => !x.run || offers(x).length > 0);
    if (s.pendingChoice?.options.some((o) => o.id === "breach")) {
      s = pick(s, "breach");
      continue;
    }
    return s;
  }
  throw new Error("toBreach: no breach");
}

/** Finish the access in progress, when the engine has not finished it already. */
function finishAccess(s: GameState): GameState {
  return listed(s, "finish_access") ? must(s, { type: "finish_access" }) : s;
}

/** Pass the run's windows until `iceId` may be rezzed, and rez it. */
function rezIce(s: GameState, iceId: string): GameState {
  s = drive(s, (x) =>
    legalActions(x).some((a) => a.type === "rez_ice" && a.cardId === iceId),
  );
  return must(s, { type: "rez_ice", cardId: iceId });
}

/** Pass the run's windows until the Runner encounters `iceId`, and break its first subroutine with `breakerId`. */
function breakFirst(s: GameState, breakerId: string): GameState {
  s = drive(s, (x) => listed(x, "break_subroutine"));
  return must(s, { type: "break_subroutine", breakerId, subIndex: 0 });
}

/**
 * The Corp ends turn 1 holding `hq.length + 1` cards (the dealt cards and
 * its turn-1 draw) less those it installs, and discards down to 5; a card
 * discarded from HQ goes to Archives facedown (CR 5.5.4c, 4.4.6b).
 */
function facedownIn(s: GameState): string[] {
  return s.corp.discardPile.filter((id) => !s.cards[id]!.faceup);
}

describe("Nurse Hạnh sees Archives' facedown cards turned faceup before the first access (CR 7.5.2) [G10-7]", () => {
  function hanhGame(hq: string[]): { s: GameState; facedown: string[] } {
    let s = newGame({ hq, grip: ["nurse-hanh"] });
    s = endTurn(s);
    const facedown = facedownIn(s);
    s = runnerInstall(s, "nurse-hanh-1");
    return { s, facedown };
  }

  it("2 facedown cards: the Runner draws 2 cards before the first access", () => {
    const g = hanhGame([
      "enigma",
      "beanstalk-royalties",
      "pad-campaign",
      "hedge-fund",
      "ice-wall",
      "archer",
    ]);
    expect(g.facedown.length).toBe(2);
    let s = act(g.s, { type: "basic_run", serverId: "archives" });
    const before = snapshot(s);
    s = toBreach(s);
    expect(offers(s).length).toBeGreaterThan(0);
    expect(s.run?.accessedCardIds ?? []).toEqual([]);
    expectStateDelta(before, s, { "runner.hand.length": 2 });
  });

  it("control: exactly 1 facedown card, no draw", () => {
    const g = hanhGame([
      "enigma",
      "beanstalk-royalties",
      "pad-campaign",
      "hedge-fund",
      "ice-wall",
    ]);
    expect(g.facedown.length).toBe(1);
    let s = act(g.s, { type: "basic_run", serverId: "archives" });
    const hand = s.runner.hand.length;
    s = toBreach(s);
    expect(offers(s).length).toBeGreaterThan(0);
    expect(s.runner.hand.length).toBe(hand);
  });
});

describe("Industrial Genomics counts no facedown card once Archives is breached (CR 7.5.2 before 7.5.4, 7.5.5) [G10-8]", () => {
  const hq = [
    "ash-2x3zb9cy",
    "enigma",
    "beanstalk-royalties",
    "pad-campaign",
    "hedge-fund",
    "ice-wall",
    "archer",
  ];

  it("the upgrade in the root of Archives costs its printed 3 to trash, not 3 + 2", () => {
    let s = newGame({
      corpIdentity: "industrial-genomics-growing-solutions",
      hq,
    });
    s = corpInstall(s, "ash-2x3zb9cy-1", { root: "archives" });
    s = endTurn(s);
    expect(facedownIn(s).length).toBe(2);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toBreach(s);
    expect(facedownIn(s)).toEqual([]);
    s = must(s, { type: "access_card", cardId: "ash-2x3zb9cy-1" });
    const before = snapshot(s);
    s = must(s, { type: "trash_accessed", cardId: "ash-2x3zb9cy-1" });
    expectStateDelta(before, s, { "runner.credits": -3 });
  });

  it("control: the same upgrade accessed in a remote, with 2 facedown cards in Archives, costs 3 + 2", () => {
    let s = newGame({
      corpIdentity: "industrial-genomics-growing-solutions",
      hq,
    });
    s = corpInstall(s, "ash-2x3zb9cy-1", "new");
    const remote = serverOf(s, "ash-2x3zb9cy-1");
    s = endTurn(s);
    expect(facedownIn(s).length).toBe(2);
    s = act(s, { type: "basic_run", serverId: remote });
    s = toBreach(s);
    s = must(s, { type: "access_card", cardId: "ash-2x3zb9cy-1" });
    const before = snapshot(s);
    s = must(s, { type: "trash_accessed", cardId: "ash-2x3zb9cy-1" });
    expectStateDelta(before, s, { "runner.credits": -5 });
  });
});

describe("Eater stops accesses, not the breach (CR 7.5.1, 7.5.2) [G10-9]", () => {
  it("Archives behind Ice Wall, broken with Eater: the breach turns the 2 facedown cards faceup in both seats' views, and nothing is offered", () => {
    let s = newGame({
      hq: [
        "ice-wall",
        "enigma",
        "beanstalk-royalties",
        "pad-campaign",
        "hedge-fund",
        "vanilla",
        "archer",
      ],
      grip: ["eater"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = endTurn(s);
    const facedown = facedownIn(s);
    expect(facedown.length).toBe(2);
    s = runnerInstall(s, "eater-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = rezIce(s, "ice-wall-1");
    s = breakFirst(s, "eater-1");
    s = toBreach(s);
    expect(offers(s)).toEqual([]);
    for (const id of facedown) {
      expect(s.cards[id]!.faceup, id).toBe(true);
      expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
        id,
      );
      expect(engineIdView(s, "spectator").self.discardPile).toContain(id);
    }
  });

  function docklandsTurn(firstBreaker: "eater-1" | null): GameState {
    let s = newGame({
      hq: ["ice-wall", "hedge-fund", "pad-campaign", "enigma"],
      grip: ["eater", "corroder", "docklands-pass"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Set directly: the Runner needs 8 for the three installs and 1 for
    // each break; how the credits came is not what this tests.
    s.runner.credits = 10;
    s = runnerInstall(s, "eater-1");
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "docklands-pass-1");
    s = toRunnerAction(endTurn(s));
    if (firstBreaker) {
      s = act(s, { type: "basic_run", serverId: "hq" });
      if (s.cards["ice-wall-1"]!.rezzed === false) s = rezIce(s, "ice-wall-1");
      s = breakFirst(s, firstBreaker);
      s = toBreach(s);
      expect(offers(s), "Eater: nothing is accessed").toEqual([]);
      s = drive(s, (x) => !x.run);
      expect(s.run).toBeNull();
    }
    s = act(s, { type: "basic_run", serverId: "hq" });
    if (s.cards["ice-wall-1"]!.rezzed === false) s = rezIce(s, "ice-wall-1");
    s = breakFirst(s, "corroder-1");
    return toBreach(s);
  }

  function randomAccesses(s: GameState): number {
    let n = 0;
    for (let i = 0; i < 10 && offers(s).includes(HQ_RANDOM); i++) {
      s = finishAccess(must(s, { type: "access_card", cardId: HQ_RANDOM }));
      n++;
    }
    return n;
  }

  it("HQ with Docklands Pass: the Eater run's breach of HQ counts as the first, so a second HQ run that turn accesses 1 card, not 2", () => {
    const s = docklandsTurn("eater-1");
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(2);
    expect(randomAccesses(s)).toBe(1);
  });

  it("control: the first HQ run of the turn, with Corroder, accesses 2 cards with Docklands Pass", () => {
    const s = docklandsTurn(null);
    expect(randomAccesses(s)).toBe(2);
  });
});

describe("Kitsune's HQ breach with no candidates still ends and trashes Kitsune (CR 7.5.4, 7.5.7) [G10-10]", () => {
  it("after Eater breaks the outer ice, Kitsune's subroutine breaches HQ: nothing is offered, the breach ends, and Kitsune is trashed", () => {
    let s = newGame({
      hq: ["kitsune", "ice-wall", "hedge-fund", "pad-campaign"],
      grip: ["eater"],
    });
    // Kitsune first, so Ice Wall is installed outermost (CR 8.5.10).
    s = corpInstall(s, "kitsune-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    expect(s.servers.rd!.ice).toEqual(["ice-wall-1", "kitsune-1"]);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(1);
    s = runnerInstall(s, "eater-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = rezIce(s, "ice-wall-1");
    s = breakFirst(s, "eater-1");
    s = rezIce(s, "kitsune-1");
    // The Runner breaks nothing on Kitsune: its subroutine resolves, and
    // the Corp chooses a card in HQ.
    s = drive(s, (x) => !!x.pendingChoice);
    const chosen = s.corp.hand.find((id) =>
      s.pendingChoice?.options.some((o) => o.id.includes(id)),
    );
    expect(chosen, "Kitsune's choice of an HQ card").toBeDefined();
    const option = s.pendingChoice!.options.find((o) =>
      o.id.includes(chosen!),
    )!;
    s = must(s, { type: "choose_option", optionId: option.id });
    // Eater: "You cannot access cards for the remainder of this run."
    expect(offers(s)).toEqual([]);
    s = drive(s, (x) => x.cards["kitsune-1"]!.zone !== "server:rd:ice");
    expect(s.cards["kitsune-1"]!.zone).toBe("corp:archives");
    expect(s.cards[chosen!]!.zone).toBe("corp:hq");
  });
});

describe('Mwanza City Grid and "Pretty" Mary da Silva: the Runner acts first in the reaction window (CR 9.2.8b, 9.2.8e, 9.6.5d) [G10-11]', () => {
  /**
   * The Runner runs R&D with Mwanza City Grid rezzed in its root and, if
   * `mary` says so, "Pretty" Mary da Silva installed, answers her offer
   * with `mary`, and accesses every R&D card offered (leaving Mwanza).
   * Returns how many R&D cards were accessed.
   */
  function rdAccesses(mary: "pretty-mary-bonus" | "decline" | null): number {
    let s = newGame({
      hq: ["mwanza-city-grid"],
      rd: ["hedge-fund", "pad-campaign", "ice-wall", "enigma", "archer"],
      grip: mary ? ["pretty-mary-da-silva"] : [],
    });
    s = corpInstall(s, "mwanza-city-grid-1", { root: "rd" });
    s = rez(s, "mwanza-city-grid-1");
    s = endTurn(s);
    expect(s.corp.deck.length).toBeGreaterThanOrEqual(6);
    if (mary) s = runnerInstall(s, "pretty-mary-da-silva-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = toBreach(s);
    if (mary) {
      expect(
        s.pendingChoice?.options.map((o) => o.id),
        "Pretty Mary's offer",
      ).toContain(mary);
      s = toBreach(must(s, { type: "choose_option", optionId: mary }));
    }
    expect(s.pendingChoice).toBeNull();
    let fromRd = 0;
    for (let i = 0; i < 12; i++) {
      const next = offers(s).find((id) => id !== "mwanza-city-grid-1");
      if (!next) break;
      s = finishAccess(must(s, { type: "access_card", cardId: next }));
      fromRd++;
    }
    return fromRd;
  }

  // TL-rulings finding: with Pretty Mary installed and used, the R&D breach under Mwanza City Grid offers 8 R&D cards, not 4: Pretty Mary resolves before Mwanza (the Runner is the active player), when only 1 access is allowed, so she adds nothing; owner cut C (area 8, which owns CR 7.3, is done), CR 9.2.8b, 9.6.5d, 7.3.5b
  it.skip("the Runner uses Pretty Mary: the R&D access limit is 4, not 5 (filed, cut C)", () => {
    expect(rdAccesses("pretty-mary-bonus")).toBe(4);
  });

  // TL-rulings finding: with Pretty Mary installed and declined, the R&D breach under Mwanza City Grid offers 7 R&D cards, not 4: Mwanza's 3 additional accesses are counted twice; owner cut C (area 8, which owns CR 7.3, is done), CR 7.3.5b, 9.2.8e
  it.skip("the Runner passes Pretty Mary: the R&D access limit is 4 (filed, cut C)", () => {
    expect(rdAccesses("decline")).toBe(4);
  });

  it("control: without Pretty Mary, Mwanza alone gives an R&D access limit of 4", () => {
    expect(rdAccesses(null)).toBe(4);
  });
});

describe("Mwanza City Grid's payout after it is trashed mid-breach (CR 9.6.5b against 9.6.13, 9.6.13c) [G10-13]", () => {
  // TL-rulings finding: open question, not a reading of the engine; filed with cut C, which takes the finished areas' leftovers (area 8 owns CR 7.5, 9.6 was the fidelity program's), CR 9.6.5b, 9.6.13, 9.6.13c
  // Not settled by the rules: the batch does not pick a reading. Mwanza's
  // "When the breach ends, gain 2[credit] for each time the Runner accessed
  // a card during that breach" may be the card's own conditional ability,
  // which must be active when its trigger condition is processed (CR 9.6.5b)
  // and is not once Mwanza is in Archives; or it may be a delayed
  // conditional ability created when the breach began, which exists until
  // it resolves (CR 9.6.13, 9.6.13c) and pays anyway.
  it.skip("open question: does the Corp gain 2 per access when the breach ends after the Runner trashed Mwanza City Grid during that breach? (CR 9.6.5b vs 9.6.13, 9.6.13c) (filed, cut C)", () => {
    // No reading is asserted until the question has an answer. Unskipping
    // it before then fails, so it cannot pass while checking nothing.
    throw new Error("open question: write the answer's assertions first");
  });
});

describe("Stealing the 7th agenda point ends the game mid-breach (CR 10.3.1c, 1.7.1) [G10-14]", () => {
  it("the Runner at 5 points steals one of two 2-point agendas in Archives: the Runner wins, the second agenda is not offered, and no action is legal", () => {
    const deal: Deal = {
      // The last card dealt to HQ and the Corp's turn-1 draw are the two
      // the Corp discards at the end of turn 1 (2 over its hand size).
      hq: [
        "vanity-project",
        "breaking-news",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "project-atlas",
      ],
      rd: ["project-atlas"],
    };
    let s = newGame(deal);
    s = endTurn(s);
    expect([...s.corp.discardPile].sort()).toEqual(
      ["project-atlas-1", "project-atlas-2"].sort(),
    );
    // Two runs on HQ steal Vanity Project (4) and Breaking News (1).
    for (const agenda of ["vanity-project-1", "breaking-news-1"]) {
      s = act(s, { type: "basic_run", serverId: "hq" });
      s = toBreach(s);
      s = accessFromHq(s, agenda);
      s = must(s, { type: "steal_agenda", cardId: agenda });
      s = drive(s, (x) => !x.run);
      s = toRunnerAction(s);
    }
    expect(engineIdView(s, "runner").self.scorePoints).toBe(5);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toBreach(s);
    expect([...offers(s)].sort()).toEqual(
      ["project-atlas-1", "project-atlas-2"].sort(),
    );
    s = must(s, { type: "access_card", cardId: "project-atlas-1" });
    s = must(s, { type: "steal_agenda", cardId: "project-atlas-1" });
    expect(s.done).toBe(true);
    expect(s.winner).toBe("runner");
    expect(engineIdView(s, "corp").winner).toBe("runner");
    expect(offers(s)).toEqual([]);
    expect(legalActions(s)).toEqual([]);
    expect(
      applyAction(s, { type: "access_card", cardId: "project-atlas-2" }).ok,
    ).toBe(false);
    expect(s.cards["project-atlas-2"]!.zone).toBe("corp:archives");
  });
});
