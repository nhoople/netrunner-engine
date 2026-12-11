/**
 * Detente: adding 2 hosted cards to HQ is a cost, then the Runner may
 * access 1 card in HQ at random through the normal access (written from the
 * rules and the printed text alone, TL-backfill-2).
 *
 * Detente: "The first time each turn you make a successful run on HQ, you
 * may host 1 card from HQ at random faceup on this hardware. (It is not
 * installed or rezzed.) [click], add 2 hosted cards to HQ: The Runner may
 * access 1 card in HQ at random. Any player can use this ability."
 *
 * CR 1.16.1: "If a player cannot pay the full cost of an action or ability
 * all at once with cards and counters they control, they cannot use the
 * effect associated with that cost." So with 1 hosted card the ability
 * cannot be used. The player using the ability pays its cost, so the Runner
 * using it chooses which 2 hosted cards to add to HQ when there are more.
 * The access follows CR 7.2: CR 7.1.5, "The Runner always has the ability
 * "Access → Pay the trash cost of the accessed card: Trash it."", and
 * CR 7.2.3, "If the accessed card is an agenda, the Runner must steal it."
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
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const DETENTE = "detente-1";
const USE: Action = {
  type: "use_paid_ability",
  cardId: DETENTE,
  abilityId: "detente-return-access",
};

function listed(s: GameState): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === DETENTE &&
      a.abilityId === "detente-return-access",
  );
}

function hostedOnDetente(s: GameState): string[] {
  return [...(s.cards[DETENTE]?.hostedCardIds ?? [])];
}

/**
 * A run on HQ: Detente's trigger is taken and the Runner hosts the random
 * card, then the breach is played as offered (an agenda accessed is stolen).
 */
function runHqHosting(s: GameState): GameState {
  s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 60 && s.run; i++) {
    const options = s.pendingChoice?.options ?? [];
    const choice =
      options.find((o) => o.label === "Detente") ??
      options.find((o) => o.id === "host") ??
      options[0];
    const legal = legalActions(s);
    const next: Action | undefined = choice
      ? { type: "choose_option", optionId: choice.id }
      : (legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "steal_agenda") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window"));
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
  }
  if (s.run) throw new Error("the run did not end");
  return toRunnerAction(s);
}

/**
 * HQ and R&D hold only copies of `defId`, so whichever card is drawn at
 * random is one. Detente installed; after `runs` turns with a run on HQ
 * each, at the Runner's action of the last of them.
 */
function detenteAfter(defId: string, runs: number): GameState {
  const hq = [1, 2, 3].map((n) => `${defId}-${n}`);
  const rd = [4, 5, 6, 7, 8, 9].map((n) => `${defId}-${n}`);
  let s = newGame({
    hq: hq.map(() => defId),
    rd: rd.map(() => defId),
    grip: ["detente"],
  });
  // Only these real cards in HQ, R&D and the grip.
  setZone(s, "corp:hq", hq);
  setZone(s, "corp:rd", rd.slice(1));
  setZone(s, "runner:grip", [DETENTE]);
  s = endTurn(s);
  s = runnerInstall(s, DETENTE);
  for (let turn = 1; turn <= runs; turn++) {
    s = runHqHosting(s);
    if (turn < runs) s = toRunnerAction(endTurn(s));
  }
  // Credits to pay a trash cost of 4 (not what this test is about).
  s.runner.credits = 10;
  return s;
}

/** Take the Runner's "may access" option. */
function chooseAccess(s: GameState): GameState {
  const access = s.pendingChoice?.options.find((o) =>
    /access/i.test(`${o.id} ${o.label}`),
  );
  expect(access, "the Runner is offered the access").toBeDefined();
  return act(s, { type: "choose_option", optionId: access!.id });
}

describe("Detente: adding 2 hosted cards to HQ is a cost (CR 1.16.1)", () => {
  it("with 1 hosted card, Detente's ability cannot be used", () => {
    const s = detenteAfter("pad-campaign", 1);
    expect(hostedOnDetente(s)).toHaveLength(1);
    expect(s.runner.clicks).toBeGreaterThan(0);
    expect(listed(s)).toBe(false);
    expect(applyAction(s, USE).ok).toBe(false);
  });

  it("control: with 2 hosted cards, Detente's ability can be used", () => {
    const s = detenteAfter("pad-campaign", 2);
    expect(hostedOnDetente(s)).toHaveLength(2);
    expect(listed(s)).toBe(true);
  });

  it("with 3 hosted cards, the Runner chooses which 2 go to HQ, and the third stays hosted", () => {
    let s = detenteAfter("pad-campaign", 3);
    const hosted = hostedOnDetente(s);
    expect(hosted).toHaveLength(3);
    s = act(s, USE);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(
      anyOrder(
        (s.pendingChoice?.options ?? []).map((o) => o.id.replace(/^.*:/, "")),
      ),
    ).toEqual(anyOrder(hosted));
    const [keep, first, second] = [hosted[0]!, hosted[1]!, hosted[2]!];
    for (const card of [first, second]) {
      const option = s.pendingChoice?.options.find((o) => o.id.endsWith(card));
      expect(option, `${card} offered`).toBeDefined();
      s = act(s, { type: "choose_option", optionId: option!.id });
    }
    expect(hostedOnDetente(s)).toEqual([keep]);
    expect(s.corp.hand).toEqual(expect.arrayContaining([first, second]));
  });
});

describe("Detente: the random card from HQ is accessed through the normal access (CR 7.1.5, 7.2.3)", () => {
  it("an asset accessed this way: the Runner may pay its trash cost of 4 to trash it", () => {
    let s = detenteAfter("pad-campaign", 2);
    s = act(s, USE);
    s = chooseAccess(s);
    const offer = legalActions(s).find((a) => a.type === "trash_accessed");
    expect(offer, "the basic trash ability is offered").toBeDefined();
    const card = (offer as { cardId: string }).cardId;
    expect(s.cards[card]?.zone).toBe("corp:hq");
    const before = snapshot(s);
    const after = act(s, { type: "trash_accessed", cardId: card });
    expect(after.corp.discardPile).toContain(card);
    expectStateDelta(before, after, { "runner.credits": -4 });
  });

  it("an agenda accessed this way: the Runner steals it", () => {
    let s = detenteAfter("domestic-sleepers", 2);
    s = act(s, USE);
    s = chooseAccess(s);
    const steal = legalActions(s).find((a) => a.type === "steal_agenda");
    expect(steal, "the Runner steals the agenda").toBeDefined();
    const card = (steal as { cardId: string }).cardId;
    const scored = s.runner.scoreArea.length;
    s = act(s, { type: "steal_agenda", cardId: card });
    expect(s.runner.scoreArea).toContain(card);
    expect(s.runner.scoreArea).toHaveLength(scored + 1);
  });
});
