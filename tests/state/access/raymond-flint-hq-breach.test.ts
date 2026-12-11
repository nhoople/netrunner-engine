/**
 * Raymond Flint: "Whenever the Corp takes bad publicity, breach HQ. You
 * cannot access cards in the root of HQ during this breach."
 *
 * Its breach is a breach of HQ like any other: the Runner chooses "a
 * random candidate from among the ones in the Corp's hand" (CR 7.3.4a), up
 * to the random access limit, which "access additional cards" abilities
 * raise when the breach begins (CR 7.3.5, 7.3.5b). And when it happens
 * while the Runner is in the middle of another access during a run, the
 * run goes on after it: the interrupted breach continues with its own
 * candidates, and the run ends as usual.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  score,
  serverOf,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) {
    throw new Error(
      `${action.type} refused at ${s.timingKey}: ${result.error}`,
    );
  }
  return result.state;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** Pass windows until the Runner may access a card, a choice opens or `until` holds. */
function passUntil(s: GameState, until: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 50; i++) {
    if (until(s) || s.pendingChoice || accessOffers(s).length > 0) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass) return s;
    s = step(s, pass);
  }
  throw new Error("passUntil: no stop");
}

const HQ_CARDS = ["pad-campaign-1", "hedge-fund-1", "marilyn-campaign-1"];

/**
 * Corp turn 1: Hostile Takeover installed and advanced once, Ganked!
 * installed in the root of HQ. Runner turn 1: Raymond Flint installed, and
 * `rig`. Corp turn 2: Hostile Takeover advanced and scored ("take 1 bad
 * publicity"), the default identity's offer on the score declined.
 * Returns the state at the first choice of Raymond Flint's breach.
 */
function raymondBreachOnScore(rig: readonly string[]): GameState {
  let s = newGame({
    hq: [
      "hostile-takeover",
      "ganked",
      ...HQ_CARDS.map((id) => id.slice(0, -2)),
    ],
    grip: ["raymond-flint", ...rig],
  });
  setZone(s, "corp:hq", ["hostile-takeover-1", "ganked-1", ...HQ_CARDS]);
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = advance(s, "hostile-takeover-1");
  s = corpInstall(s, "ganked-1", { root: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "raymond-flint-1");
  for (const card of rig) s = runnerInstall(s, `${card}-1`);
  s = endTurn(s);
  s = advance(s, "hostile-takeover-1");
  const badPublicity = s.corp.badPublicity ?? 0;
  s = score(s, "hostile-takeover-1");
  if (s.pendingChoice?.options.some((o) => o.id === "decline")) {
    s = step(s, { type: "choose_option", optionId: "decline" });
  }
  expect(s.corp.badPublicity).toBe(badPublicity + 1);
  return passUntil(s, () => false);
}

/**
 * Take every access the breach offers, recording what was offered at each
 * step, until no access is offered. Returns the offers and the cards drawn.
 */
function accessAll(s: GameState): {
  offers: string[][];
  drawn: string[];
  corpSaw: (string | null)[][];
  s: GameState;
} {
  const offers: string[][] = [];
  const drawn: string[] = [];
  const corpSaw: (string | null)[][] = [];
  for (let i = 0; i < 10; i++) {
    s = passUntil(s, () => false);
    const now = accessOffers(s);
    if (now.length === 0) break;
    offers.push(now);
    corpSaw.push(engineIdView(s, "corp").run?.accessCandidates ?? []);
    const result = applyAction(s, {
      type: "access_card",
      cardId: HQ_RANDOM_CANDIDATE,
    });
    if (!result.ok) throw new Error(`random access refused: ${result.error}`);
    drawn.push(result.accessedCardId!);
    s = result.state;
    if (legalActions(s).some((a) => a.type === "finish_access")) {
      s = step(s, { type: "finish_access" });
    }
  }
  return { offers, drawn, corpSaw, s };
}

describe("Raymond Flint's breach of HQ is a normal breach of HQ (CR 7.3.4a, 7.3.5b)", () => {
  it("the Runner accesses random cards from HQ, 2 with Docklands Pass's additional card, and nothing in the root of HQ (CR 7.3.4a, 7.3.5b)", () => {
    const { offers, drawn } = accessAll(
      raymondBreachOnScore(["docklands-pass"]),
    );
    expect(offers).toEqual([[HQ_RANDOM_CANDIDATE], [HQ_RANDOM_CANDIDATE]]);
    expect(drawn).toHaveLength(2);
    expect(new Set(drawn).size).toBe(2);
    expect(drawn.every((id) => id !== "ganked-1")).toBe(true);
  });

  it("control: without Docklands Pass the random access limit is 1 (CR 7.3.5a)", () => {
    const { offers, drawn } = accessAll(raymondBreachOnScore([]));
    expect(offers).toEqual([[HQ_RANDOM_CANDIDATE]]);
    expect(drawn).toHaveLength(1);
  });

  it("the Corp's view does not list the Runner's candidates as the cards of HQ (CR 7.3.4a)", () => {
    const s = raymondBreachOnScore(["docklands-pass"]);
    const hand = new Set(s.corp.hand);
    const { corpSaw } = accessAll(s);
    expect(corpSaw.length).toBeGreaterThan(0);
    for (const seen of corpSaw) {
      expect(seen.filter((id) => id !== null && hand.has(id))).toEqual([]);
      expect(seen).toContain(HQ_RANDOM_CANDIDATE);
    }
  });
});

describe("Raymond Flint's breach in the middle of another access during a run", () => {
  /**
   * Corp turn 1: Illegal Arms Factory ("When the Runner trashes this asset
   * (while it is rezzed), take 1 bad publicity.") installed in a new remote
   * and rezzed, and Ganked! installed in the same root. Runner turn 1:
   * Raymond Flint installed; the clicks left take credits. Runner turn 2:
   * a run on the remote, the Runner accessing Illegal Arms Factory.
   */
  function accessArmsFactory(): { s: GameState; remote: string } {
    let s = newGame({
      hq: ["illegal-arms-factory", "ganked", "pad-campaign", "hedge-fund"],
      grip: ["raymond-flint"],
    });
    setZone(s, "corp:hq", [
      "illegal-arms-factory-1",
      "ganked-1",
      "pad-campaign-1",
      "hedge-fund-1",
    ]);
    s = corpInstall(s, "illegal-arms-factory-1", "new");
    const remote = serverOf(s, "illegal-arms-factory-1");
    s = rez(s, "illegal-arms-factory-1");
    s = corpInstall(s, "ganked-1", { root: remote });
    s = endTurn(s);
    s = runnerInstall(s, "raymond-flint-1");
    s = endTurn(s);
    s = endTurn(s);
    expect(s.runner.credits).toBeGreaterThanOrEqual(6);
    s = act(s, { type: "basic_run", serverId: remote });
    s = drive(s, (x) => accessOffers(x).length > 0);
    s = step(s, { type: "access_card", cardId: "illegal-arms-factory-1" });
    return { s, remote };
  }

  /** Trash the accessed Illegal Arms Factory: the Corp takes 1 bad publicity. */
  function trashArmsFactory(s: GameState): GameState {
    const badPublicity = s.corp.badPublicity ?? 0;
    s = step(s, { type: "trash_accessed", cardId: "illegal-arms-factory-1" });
    expect(s.corp.badPublicity).toBe(badPublicity + 1);
    return s;
  }

  it("after Raymond Flint's breach the run carries on: the run's breach accesses Ganked! and the run ends, back at the Runner's turn", () => {
    let { s } = accessArmsFactory();
    const clicks = s.runner.clicks;
    s = trashArmsFactory(s);

    // Play on, taking each access offered, the Corp declining Ganked!, until
    // the Runner may take an action again.
    const fromHq: string[] = [];
    const named: string[] = [];
    for (let i = 0; i < 60; i++) {
      if (s.done || (s.timingKey === "runner.takeAction" && !s.run)) break;
      if (s.pendingChoice) {
        const ids = s.pendingChoice.options.map((o) => o.id);
        if (!ids.includes("decline")) {
          throw new Error(
            `unexpected choice at ${s.timingKey}: ${ids.join(", ")}`,
          );
        }
        s = step(s, { type: "choose_option", optionId: "decline" });
        continue;
      }
      const legal = legalActions(s);
      const access = legal.find((a) => a.type === "access_card");
      if (access?.type === "access_card") {
        const result = applyAction(s, access);
        if (!result.ok) throw new Error(result.error);
        if (access.cardId === HQ_RANDOM_CANDIDATE) {
          fromHq.push(result.accessedCardId!);
        } else {
          named.push(access.cardId);
        }
        s = result.state;
        continue;
      }
      const next =
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) {
        throw new Error(
          `stuck at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
        );
      }
      s = step(s, next);
    }

    expect(fromHq).toHaveLength(1);
    expect(["pad-campaign-1", "hedge-fund-1"]).toContain(fromHq[0]);
    expect(named).toEqual(["ganked-1"]);
    expect(s.done).toBe(false);
    expect(s.run).toBeNull();
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.takeAction");
    expect(s.runner.clicks).toBe(clicks);
  });

  it.skip("Raymond Flint's breach comes before the Runner chooses the interrupted breach's next candidate (CR 10.3.2, 10.3.5) (filed, cut C)", () => {
    let { s } = accessArmsFactory();
    s = trashArmsFactory(s);
    s = passUntil(s, () => false);
    // The bad publicity was taken during the access: Raymond Flint's
    // ability resolves in the reaction window that opens right after that
    // checkpoint, before the Runner is presented with candidates again.
    expect(accessOffers(s)).toEqual([HQ_RANDOM_CANDIDATE]);
  });
});
