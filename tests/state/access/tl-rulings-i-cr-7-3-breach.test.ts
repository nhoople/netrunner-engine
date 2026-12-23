/**
 * TL-rulings batch i: breaching servers (CR 7.3), from the gap-finder report
 * cr-7.3.md, situations 1 to 8.
 *
 * CR 7.3.4: "During a breach, the Runner is presented with the current
 * candidates. They choose 1 of those cards and access it. This process
 * repeats until there are no longer any candidates." CR 7.3.5: "Before the
 * Runner begins accessing cards during a breach of HQ or R&D, the random
 * access limit for that breach is determined, after which it will not change
 * for the remainder of that breach." CR 7.3.5a: "By default, the random
 * access limit is 1." CR 7.3.5b: an "access additional cards" ability
 * increases the random access limit and "can only be applied at the
 * beginning of the breach, before the value of the random access limit is
 * set." CR 7.3.8: "If a server would be breached while a breach is already in
 * progress, instead the new breach takes place when the current breach
 * ends." CR 6.8.2c: once the run has ended, "new timing structures
 * (including a breach that was delayed according to rule 7.3.8) cannot be
 * initiated."
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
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
  act,
  corpInstall,
  endTurn,
  passRun,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import type { Viewer } from "../../../src/state/types/publicView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HQ_RANDOM = "hq:random-card";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok)
    throw new Error(`${action.type} refused at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, action: Action): boolean {
  return legalActions(s).some(
    (a) => JSON.stringify(a) === JSON.stringify(action),
  );
}

/**
 * Finish the access in progress, when the engine has not finished it
 * already. Matched by type, so a new field on the action still matches.
 */
function finishAccess(s: GameState): GameState {
  const finish = legalActions(s).find((a) => a.type === "finish_access");
  return finish ? step(s, finish) : s;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s)
    .filter((a) => a.type === "access_card")
    .map((a) => (a as { cardId: string }).cardId);
}

/**
 * Walk the run in progress passively (no jack out, every window passed, the
 * "breach" option taken) until `stop` holds or a choice other than the
 * breach opens. Accesses are not taken: the walk stops at the breach's
 * first access offer.
 */
function walkToBreach(s: GameState): GameState {
  for (let i = 0; i < 80; i++) {
    if (!s.run) throw new Error("walkToBreach: the run ended");
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "access_card")) return s;
    const breach = s.pendingChoice?.options.find((o) => o.id === "breach");
    if (breach) {
      s = step(s, { type: "choose_option", optionId: breach.id });
      continue;
    }
    if (s.pendingChoice) {
      throw new Error(
        `walkToBreach: a choice opened at ${s.timingKey}: ${s.pendingChoice.options.map((o) => o.id).join(", ")}`,
      );
    }
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`walkToBreach: stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  throw new Error("walkToBreach: no access offer");
}

/**
 * Access what the breach offers, in the order offered, finishing each
 * access without trashing or stealing anything but an agenda the Runner
 * must steal, until no access is offered. Returns the state and the access
 * offers taken (a random HQ card is `hq:random-card`).
 */
function accessAll(s: GameState): { s: GameState; taken: string[] } {
  const taken: string[] = [];
  for (let i = 0; i < 60; i++) {
    const legal = legalActions(s);
    const access = legal.find((a) => a.type === "access_card");
    if (access) {
      taken.push((access as { cardId: string }).cardId);
      s = step(s, access);
      continue;
    }
    const next =
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access");
    if (!next) return { s, taken };
    s = step(s, next);
  }
  throw new Error("accessAll: did not finish");
}

describe("The Runner cannot end a breach while candidates remain (CR 7.3.4, 7.3.5a) [7.3 situation 1]", () => {
  it("(a) Legwork on 5 cards in HQ: after the first random card, ending the breach is not legal and is refused", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "pad-campaign", "ice-wall"],
      grip: ["legwork"],
    });
    s = endTurn(s);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(5);
    s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
    s = walkToBreach(s);
    s = step(s, { type: "access_card", cardId: HQ_RANDOM });
    s = step(s, { type: "finish_access" });
    expect(listed(s, { type: "finish_breach" })).toBe(false);
    expect(applyAction(s, { type: "finish_breach" }).ok).toBe(false);
    expect(accessOffers(s)).toEqual([HQ_RANDOM]);
  });

  it("(a) control: Legwork's breach takes 3 random cards from HQ, and then the run is over", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "pad-campaign", "ice-wall"],
      grip: ["legwork"],
    });
    s = endTurn(s);
    s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
    s = walkToBreach(s);
    const { s: after, taken } = accessAll(s);
    expect(taken).toEqual([HQ_RANDOM, HQ_RANDOM, HQ_RANDOM]);
    expect(accessOffers(after)).toEqual([]);
  });

  it("(b) Hokusai Grid unrezzed in the root of HQ: after the random card, the Grid is still offered, no second random card is, and ending the breach is refused", () => {
    let s = newGame({ hq: ["hokusai-grid", "hedge-fund", "pad-campaign"] });
    s = corpInstall(s, "hokusai-grid-1", { root: "hq" });
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "hq" });
    s = walkToBreach(s);
    expect(accessOffers(s).sort()).toEqual(
      [HQ_RANDOM, "hokusai-grid-1"].sort(),
    );
    s = step(s, { type: "access_card", cardId: HQ_RANDOM });
    s = step(s, { type: "finish_access" });
    expect(accessOffers(s)).toEqual(["hokusai-grid-1"]);
    expect(listed(s, { type: "finish_breach" })).toBe(false);
    expect(applyAction(s, { type: "finish_breach" }).ok).toBe(false);
  });

  it("(c) Archives holding 3 cards: after 1 access, ending the breach is not legal and is refused", () => {
    let s = newGame({ hq: ["hedge-fund", "hedge-fund", "hedge-fund"] });
    // Each Hedge Fund costs 5 and gains 9: the Corp can play all three.
    s = play(s, "hedge-fund-1");
    s = play(s, "hedge-fund-2");
    s = play(s, "hedge-fund-3");
    s = toRunnerAction(s);
    expect(s.corp.discardPile.length).toBe(3);
    s = step(s, { type: "basic_run", serverId: "archives" });
    s = walkToBreach(s);
    const first = accessOffers(s)[0]!;
    s = step(s, { type: "access_card", cardId: first });
    s = finishAccess(s);
    expect(accessOffers(s).length).toBe(2);
    expect(listed(s, { type: "finish_breach" })).toBe(false);
    expect(applyAction(s, { type: "finish_breach" }).ok).toBe(false);
  });
});

/** Use The Turning Wheel's paid ability at the first window it is offered in, and choose `server`. */
function useWheel(
  s: GameState,
  wheelId: string,
  server: "hq" | "rd",
): GameState {
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    const use = legal.find(
      (a) => a.type === "use_paid_ability" && a.cardId === wheelId,
    );
    if (use) {
      s = step(s, use);
      return step(s, { type: "choose_option", optionId: server });
    }
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next || s.pendingChoice) {
      throw new Error(`useWheel: not offered by ${s.timingKey}`);
    }
    s = step(s, next);
  }
  throw new Error("useWheel: not offered");
}

/**
 * The Runner installs The Turning Wheel and runs HQ twice, stealing
 * nothing, so it hosts 2 power counters ("Whenever a run on HQ or R&D
 * ends, place 1 power counter on this resource if you stole no agendas
 * during that run"). `corpTurn` plays the Corp's first turn before that.
 * Returns the state at the Runner's next action, with one click left.
 */
function wheelWithTwoCounters(
  deal: Parameters<typeof newGame>[0],
  corpTurn: (s: GameState) => GameState = (s) => s,
): GameState {
  let s = newGame({
    ...deal,
    grip: [...(deal?.grip ?? []), "the-turning-wheel"],
  });
  s = endTurn(corpTurn(s));
  s = runnerInstall(s, "the-turning-wheel-1");
  for (let k = 0; k < 2; k++) {
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    expect(s.run, "the run on HQ ended").toBeNull();
  }
  expect(s.cards["the-turning-wheel-1"]!.powerCounters).toBe(2);
  return toRunnerAction(s);
}

describe("The Turning Wheel's bonus applies only to the server chosen (CR 7.3.5b, 1.2.1) [7.3 situation 2]", () => {
  function hqAccessesAfterChoosing(server: "hq" | "rd"): number {
    let s = wheelWithTwoCounters({
      hq: ["hedge-fund", "hedge-fund", "pad-campaign", "ice-wall"],
    });
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(4);
    s = step(s, { type: "basic_run", serverId: "hq" });
    s = useWheel(s, "the-turning-wheel-1", server);
    s = walkToBreach(s);
    return accessAll(s).taken.filter((id) => id === HQ_RANDOM).length;
  }

  // TL-rulings finding: The Turning Wheel's bonus is applied to the HQ breach when the Runner chose R&D (2 random HQ cards, not 1); area 8 is done (filed, cut C), CR 7.3.5b
  it.skip("choosing R&D during a run on HQ: the HQ breach accesses exactly 1 card (filed, cut C)", () => {
    expect(hqAccessesAfterChoosing("rd")).toBe(1);
  });

  it("control: choosing HQ during a run on HQ: the HQ breach accesses 2 cards", () => {
    expect(hqAccessesAfterChoosing("hq")).toBe(2);
  });
});

describe("Mwanza City Grid trashed during the breach it raised: the limit stays (CR 7.3.5) [7.3 situation 8]", () => {
  it("the Runner accesses Mwanza first, trashes it, and still accesses 4 random cards from HQ", () => {
    let s = newGame({
      hq: [
        "mwanza-city-grid",
        "hedge-fund",
        "hedge-fund",
        "pad-campaign",
        "ice-wall",
        "ice-wall",
      ],
    });
    s = corpInstall(s, "mwanza-city-grid-1", { root: "hq" });
    s = rez(s, "mwanza-city-grid-1");
    s = toRunnerAction(s);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(4);
    // Set directly: the Runner needs 5 to pay Mwanza's trash cost; how the
    // credits came is not what this tests.
    s.runner.credits = 5;
    s = step(s, { type: "basic_run", serverId: "hq" });
    s = walkToBreach(s);
    expect(accessOffers(s)).toContain("mwanza-city-grid-1");
    s = step(s, { type: "access_card", cardId: "mwanza-city-grid-1" });
    s = step(s, { type: "trash_accessed", cardId: "mwanza-city-grid-1" });
    expect(s.cards["mwanza-city-grid-1"]!.zone).toBe("corp:archives");
    s = finishAccess(s);
    const { taken } = accessAll(s);
    expect(taken.filter((id) => id === HQ_RANDOM).length).toBe(4);
  });
});

/** The paid ability on `cardId` that `legalActions` lists now. */
function paidAbility(s: GameState, cardId: string): Action {
  const use = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (!use) throw new Error(`no paid ability of ${cardId} at ${s.timingKey}`);
  return use;
}

/** Whether anything in `viewer`'s view carries `text` (a title or an engine id). */
function names(s: GameState, viewer: Viewer, text: string): boolean {
  return JSON.stringify(engineIdView(s, viewer)).includes(text);
}

/**
 * The Corp ends turn 1 holding 7 cards and discards 2 to its hand size
 * (CR 5.5.4c); a discard from HQ goes to Archives facedown (CR 4.4.6b).
 * Returns the state at the Runner's first action and the facedown cards.
 */
function facedownArchives(grip: string[]): {
  s: GameState;
  facedown: string[];
} {
  const s0 = newGame({
    hq: [
      "enigma",
      "beanstalk-royalties",
      "pad-campaign",
      "hedge-fund",
      "ice-wall",
      "archer",
    ],
    grip,
  });
  const s = endTurn(s0);
  const facedown = s.corp.discardPile.filter((id) => !s.cards[id]!.faceup);
  expect(facedown.length).toBe(2);
  return { s, facedown };
}

describe("Facedown Archives cards stay facedown when Archives is not breached (CR 7.3.1, 7.3.2, 4.4.6c) [7.3 situation 3]", () => {
  function expectHidden(s: GameState, facedown: string[]) {
    for (const id of facedown) {
      expect(s.cards[id]!.faceup, `${id} faceup`).toBe(false);
      expect(
        engineIdView(s, "runner").opponent.discardPileFaceup,
      ).not.toContain(id);
      expect(names(s, "runner", id), `the Runner's view names ${id}`).toBe(
        false,
      );
      expect(
        names(s, "spectator", id),
        `the spectator's view names ${id}`,
      ).toBe(false);
    }
    expect(names(s, "runner", "Archer")).toBe(false);
    expect(engineIdView(s, "corp").self.discardPile).toEqual(
      expect.arrayContaining(facedown),
    );
  }

  it("Sneakdoor Beta: the run on Archives breaches HQ, and the facedown cards stay facedown and unnamed to the Runner", () => {
    const start = facedownArchives(["sneakdoor-beta"]);
    const facedown = start.facedown;
    let s = start.s;
    s = toRunnerAction(runnerInstall(s, "sneakdoor-beta-1"));
    s = step(s, paidAbility(s, "sneakdoor-beta-1"));
    s = walkToBreach(s);
    expect(accessOffers(s)).toEqual([HQ_RANDOM]);
    expectHidden(s, facedown);
    s = accessAll(s).s;
    s = toRunnerAction(s);
    expectHidden(s, facedown);
  });

  it("Eru Ayase-Pessoa: the run on Archives breaches R&D instead, and the facedown cards stay facedown and unnamed to the Runner", () => {
    const start = facedownArchives(["eru-ayase-pessoa"]);
    const facedown = start.facedown;
    let s = start.s;
    s = toRunnerAction(runnerInstall(s, "eru-ayase-pessoa-1"));
    s = step(s, paidAbility(s, "eru-ayase-pessoa-1"));
    s = walkToBreach(s);
    // The top card of R&D is the R&D candidate offered.
    expect(accessOffers(s)).toEqual([s.corp.deck[0]]);
    expectHidden(s, facedown);
    s = accessAll(s).s;
    s = toRunnerAction(s);
    expectHidden(s, facedown);
  });

  it("control: a run on Archives breaches it, and the facedown cards are turned faceup before any access (CR 7.3.2)", () => {
    const start = facedownArchives([]);
    const facedown = start.facedown;
    let s = start.s;
    s = step(s, { type: "basic_run", serverId: "archives" });
    s = walkToBreach(s);
    for (const id of facedown) {
      expect(s.cards[id]!.faceup, id).toBe(true);
      expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
        id,
      );
    }
  });
});

type Pick = (s: GameState, legal: Action[]) => Action | undefined;

/**
 * Play the run in progress to its end. At each step take what `pick`
 * returns; otherwise take the "breach" option, an offered access, the
 * finish of an access, continue, or pass. Returns the state once the run
 * is over and nothing is left to access, and the access offers taken.
 */
function runWith(s: GameState, pick: Pick): { s: GameState; taken: string[] } {
  const taken: string[] = [];
  for (let i = 0; i < 200; i++) {
    const legal = legalActions(s);
    if (
      !s.run &&
      !s.pendingChoice &&
      !legal.some((a) => a.type === "access_card")
    ) {
      return { s, taken };
    }
    const breach = s.pendingChoice?.options.find((o) => o.id === "breach");
    const next =
      pick(s, legal) ??
      (breach
        ? ({ type: "choose_option", optionId: breach.id } as Action)
        : undefined) ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `runWith: stuck at ${s.timingKey}: ${s.pendingChoice?.options.map((o) => o.id).join(", ") ?? ""}`,
      );
    }
    if (next.type === "access_card") taken.push(next.cardId);
    s = step(s, next);
  }
  throw new Error("runWith: the run did not end");
}

function find(
  legal: Action[],
  match: Partial<Record<string, unknown>>,
): Action | undefined {
  return legal.find((a) =>
    Object.entries(match).every(
      ([k, v]) => (a as unknown as Record<string, unknown>)[k] === v,
    ),
  );
}

function option(s: GameState, id: string): Action | undefined {
  return s.pendingChoice?.options.some((o) => o.id === id)
    ? { type: "choose_option", optionId: id }
    : undefined;
}

describe("Cards trashed facedown into Archives during its breach become candidates and stay facedown (CR 7.3.2a, 7.4.6d) [7.3 situation 4]", () => {
  // TL-rulings finding: Bacterial Programming's look at the top 7 of R&D leaves those cards in no zone, so the game fails its zone check before the trashed cards can be accessed (findings rows 610 and 753) (filed, area 13), CR 7.4.6d, 7.3.2a
  it.skip("Bacterial Programming stolen from Archives: the 2 cards the Corp trashes are accessed in this breach, facedown, and the Runner's view never shows them faceup (filed, area 13)", () => {
    let s = newGame({
      hq: [
        "enigma",
        "beanstalk-royalties",
        "pad-campaign",
        "hedge-fund",
        "ice-wall",
        "bacterial-programming",
      ],
      rd: [
        "archer",
        "rototurret",
        "wraparound",
        "quandary",
        "vanilla",
        "spiderweb",
        "tollbooth",
        "chum",
      ],
    });
    // The Corp ends its turn over its hand size and discards Bacterial
    // Programming facedown (CR 5.5.4c, 4.4.6b).
    s = endTurn(s);
    expect(s.corp.discardPile).toContain("bacterial-programming-1");
    s = step(s, { type: "basic_run", serverId: "archives" });
    s = walkToBreach(s);
    s = step(s, { type: "access_card", cardId: "bacterial-programming-1" });
    s = step(s, { type: "steal_agenda", cardId: "bacterial-programming-1" });
    const trashed = ["quandary-1", "vanilla-1"];
    expect(s.corp.deck.slice(0, 7)).toEqual(expect.arrayContaining(trashed));
    // The Corp looks at the top 7 cards of R&D, trashes Quandary and
    // Vanilla, and leaves the rest on top of R&D.
    for (let i = 0; i < 20 && s.pendingChoice; i++) {
      const pending = s.pendingChoice.options.map((o) => o.id);
      const answer =
        option(s, "accept") ??
        option(s, "begin") ??
        trashed.map((id) => option(s, `trash:${id}`)).find(Boolean) ??
        option(s, "keep-order") ??
        option(s, pending[0]!);
      s = step(s, answer!);
    }
    for (const id of trashed) {
      expect(s.cards[id]!.zone).toBe("corp:archives");
      expect(s.cards[id]!.faceup, `${id} faceup`).toBe(false);
      expect(accessOffers(s)).toContain(id);
      expect(
        engineIdView(s, "runner").opponent.discardPileFaceup,
      ).not.toContain(id);
      expect(engineIdView(s, "corp").self.discardPile).toContain(id);
    }
    for (const id of trashed) {
      s = step(s, { type: "access_card", cardId: id });
      expect(s.cards[id]!.faceup, `${id} faceup while accessed`).toBe(false);
      s = finishAccess(s);
      expect(s.cards[id]!.faceup, `${id} faceup after access`).toBe(false);
      expect(
        engineIdView(s, "runner").opponent.discardPileFaceup,
      ).not.toContain(id);
      expect(engineIdView(s, "corp").self.discardPile).toContain(id);
    }
  });
});

describe("A breach waiting behind the current one is dropped when the run ends (CR 7.3.8, 6.1.4a, 6.8.2c) [7.3 situation 5]", () => {
  function raymondRun(ganked: "trash-encounter" | "decline") {
    let s = newGame({
      hq: [
        "clone-retirement",
        "ganked",
        "ice-wall",
        "hedge-fund",
        "pad-campaign",
      ],
      grip: ["raymond-flint", "corroder"],
    });
    s = corpInstall(s, "clone-retirement-1", "new");
    const remote = serverOf(s, "clone-retirement-1");
    s = corpInstall(s, "ganked-1", { root: remote });
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = endTurn(s);
    s = runnerInstall(s, "raymond-flint-1");
    s = runnerInstall(s, "corroder-1");
    s = toRunnerAction(s);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(1);
    s = step(s, { type: "basic_run", serverId: remote });
    let gankedAnswered = false;
    const pick: Pick = (st, legal) => {
      const answer = option(st, ganked);
      if (answer) {
        gankedAnswered = true;
        return answer;
      }
      return (
        find(legal, { type: "rez_ice", cardId: "ice-wall-1" }) ??
        (gankedAnswered
          ? undefined
          : find(legal, {
              type: "break_subroutine",
              breakerId: "corroder-1",
            })) ??
        find(legal, { type: "access_card", cardId: "clone-retirement-1" }) ??
        find(legal, { type: "steal_agenda", cardId: "clone-retirement-1" })
      );
    };
    const out = runWith(s, pick);
    expect(gankedAnswered, "the Corp was asked about Ganked!").toBe(true);
    expect(out.s.corp.scoreArea).not.toContain("clone-retirement-1");
    expect(out.s.runner.scoreArea).toContain("clone-retirement-1");
    return out;
  }

  it("the Corp trashes Ganked!, Ice Wall ends the run, and Raymond Flint's HQ breach never happens", () => {
    const { s, taken } = raymondRun("trash-encounter");
    expect(s.run).toBeNull();
    expect(taken.filter((id) => id === HQ_RANDOM)).toEqual([]);
  });

  it("control: the Corp declines Ganked!, and Raymond Flint's HQ breach follows with 1 random card", () => {
    const { taken } = raymondRun("decline");
    expect(taken.filter((id) => id === HQ_RANDOM)).toEqual([HQ_RANDOM]);
  });
});

describe("The Turning Wheel's bonus applies to every breach of the chosen server for the rest of the run (CR 7.3.5, 7.3.8) [7.3 situation 6]", () => {
  function raymondHqAccesses(server: "hq" | "rd"): number {
    let s = newGame({
      hq: [
        "illegal-arms-factory",
        "hedge-fund",
        "hedge-fund",
        "pad-campaign",
        "ice-wall",
      ],
      grip: ["the-turning-wheel", "raymond-flint"],
    });
    s = corpInstall(s, "illegal-arms-factory-1", "new");
    const remote = serverOf(s, "illegal-arms-factory-1");
    s = rez(s, "illegal-arms-factory-1");
    s = endTurn(s);
    s = runnerInstall(s, "the-turning-wheel-1");
    s = runnerInstall(s, "raymond-flint-1");
    for (let k = 0; k < 2; k++) {
      s = act(s, { type: "basic_run", serverId: "hq" });
      s = passRun(s);
    }
    expect(s.cards["the-turning-wheel-1"]!.powerCounters).toBe(2);
    s = toRunnerAction(s);
    expect(s.corp.hand.length).toBeGreaterThanOrEqual(2);
    // Set directly: the Runner needs 6 to pay the Factory's trash cost; how
    // the credits came is not what this tests.
    s.runner.credits = 6;
    const badPublicity = s.corp.badPublicity ?? 0;
    s = step(s, { type: "basic_run", serverId: remote });
    s = useWheel(s, "the-turning-wheel-1", server);
    const { s: after, taken } = runWith(s, (_st, legal) =>
      find(legal, { type: "trash_accessed", cardId: "illegal-arms-factory-1" }),
    );
    expect(after.cards["illegal-arms-factory-1"]!.zone).toBe("corp:archives");
    expect(after.corp.badPublicity ?? 0).toBe(badPublicity + 1);
    return taken.filter((id) => id === HQ_RANDOM).length;
  }

  // TL-rulings finding: The Turning Wheel used on a remote run, choosing HQ, does not add its card to Raymond Flint's HQ breach in that run (1 random HQ card, not 2); area 8 is done (filed, cut C), CR 7.3.5
  it.skip("choosing HQ during a run on a remote: Raymond Flint's HQ breach in that run accesses 2 random cards (filed, cut C)", () => {
    expect(raymondHqAccesses("hq")).toBe(2);
  });

  it("control: choosing R&D: Raymond Flint's HQ breach accesses 1 random card", () => {
    expect(raymondHqAccesses("rd")).toBe(1);
  });
});

describe("The Turning Wheel used after the breach began does not raise its limit (CR 7.3.5, 7.3.5b) [7.3 situation 7]", () => {
  function rdAccesses(
    when: "during-ganked-encounter" | "before-breach",
  ): string[] {
    let s = wheelWithTwoCounters(
      {
        hq: ["ganked", "tithe", "hedge-fund"],
        grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      },
      (c) =>
        corpInstall(corpInstall(c, "ganked-1", { root: "rd" }), "tithe-1", {
          ice: "rd",
        }),
    );
    s = step(s, { type: "basic_run", serverId: "rd" });
    if (when === "before-breach") s = useWheel(s, "the-turning-wheel-1", "rd");
    let gankedTrashed = false;
    let wheelUsed = when === "before-breach";
    const pick: Pick = (st, legal) => {
      const ganked = option(st, "trash-encounter");
      if (ganked) {
        gankedTrashed = true;
        return ganked;
      }
      if (wheelUsed && option(st, "rd") && !option(st, "breach"))
        return option(st, "rd");
      if (gankedTrashed && !wheelUsed && st.run?.encounter) {
        const use = legal.find(
          (a) =>
            a.type === "use_paid_ability" && a.cardId === "the-turning-wheel-1",
        );
        if (use) {
          wheelUsed = true;
          return use;
        }
      }
      return (
        option(st, "tithe-1") ??
        find(legal, { type: "rez_ice", cardId: "tithe-1" }) ??
        find(legal, { type: "access_card", cardId: "ganked-1" })
      );
    };
    const { taken } = runWith(s, pick);
    expect(gankedTrashed, "the Corp trashed Ganked!").toBe(true);
    expect(wheelUsed, "the Runner used The Turning Wheel").toBe(true);
    return taken.filter((id) => id !== "ganked-1");
  }

  it("used in the encounter Ganked! forces during the R&D breach, choosing R&D: the breach still accesses 1 card from R&D", () => {
    expect(rdAccesses("during-ganked-encounter").length).toBe(1);
  });

  it("control: used before the breach, choosing R&D: the breach accesses 2 cards from R&D", () => {
    expect(rdAccesses("before-breach").length).toBe(2);
  });
});
