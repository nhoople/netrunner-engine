/**
 * Area 8, slice 8a: one procedure for accessing a card (CR 7.1) and one
 * point for trashing the card being accessed (CR 7.1.5). Each test drives a
 * real run and names the rule it follows; each failed on master before 8a.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { ServerId } from "../../../src/index.js";
import { setIdentity } from "../../rulings/rulings-helpers.js";
import { moveCard } from "../../../src/state/zones.js";
import { noteAccessedCardFollowed } from "../../../src/state/access/accessCard.js";
import { runnerSeesAccessedCard } from "../../../src/state/visibility/seatVisibility.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import {
  accessFromHq,
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** The Runner's first action of a turn, with 10 credits each. */
function runnerTurn(identity?: string): GameState {
  const start = structuredClone(createInitialState());
  // The fixture marks its Marjanah rezzed; Runner cards never are (CR 8.1.4f).
  start.cards["runner-program-1"]!.rezzed = false;
  const s = playToRunnerAction(start);
  s.corp.credits = 10;
  s.runner.credits = 10;
  if (identity) setIdentity(s, "runner", identity);
  return s;
}

/** A remote server holding a new card, for a run to access it. */
function inRemote(
  s: GameState,
  defId: string,
): { server: ServerId; id: string } {
  const server = newRemote(s);
  const id = putCard(s, defId, `server:${server}:root`).id;
  return { server, id };
}

/**
 * Walk the run on `server` until the Runner is accessing `cardId`, passing
 * every window and taking the access when offered (from HQ, the random
 * card, which is `cardId` when it is HQ's only card, CR 7.3.4a).
 */
function accessing(s: GameState, cardId: string): GameState {
  for (let i = 0; i < 80; i++) {
    if (s.run?.accessingCardId === cardId) return s;
    if (!s.run) throw new Error(`The run ended before ${cardId} was accessed`);
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card" && a.cardId === cardId) ??
      legal.find(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `Stuck at ${s.timingKey}: ${legal.map((a) => JSON.stringify(a)).join(" ")}`,
      );
    }
    s = must(s, next);
  }
  throw new Error(`Never accessed ${cardId}`);
}

/** Pass every window and finish every access until the run ends. */
function toRunEnd(
  s: GameState,
  answer?: (s: GameState) => GameState | null,
): GameState {
  for (let i = 0; i < 80 && s.run; i++) {
    const answered = answer?.(s);
    if (answered) {
      s = answered;
      continue;
    }
    s = answerBreachOnly(s);
    if (!s.run) break;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`Stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

describe("the additional cost to steal (CR 1.16.10)", () => {
  it("Strongbox's click is part of the cost to steal: a Runner with no click left cannot steal the agenda", () => {
    let s = runnerTurn();
    const { server, id: agenda } = inRemote(s, "hostile-takeover");
    const box = putCard(s, "strongbox", `server:${server}:root`);
    box.rezzed = true;
    box.faceup = true;
    s.runner.clicks = 1;
    s = must(s, { type: "basic_run", serverId: server });
    s = accessing(s, agenda);
    expect(s.runner.clicks).toBe(0);
    expect(legalActions(s)).not.toContainEqual({
      type: "steal_agenda",
      cardId: agenda,
    });
    expect(applyAction(s, { type: "steal_agenda", cardId: agenda }).ok).toBe(
      false,
    );
  });

  it("with a click left, stealing under Strongbox spends it (CR 1.16.10)", () => {
    let s = runnerTurn();
    const { server, id: agenda } = inRemote(s, "hostile-takeover");
    const box = putCard(s, "strongbox", `server:${server}:root`);
    box.rezzed = true;
    box.faceup = true;
    s.runner.clicks = 2;
    s = must(s, { type: "basic_run", serverId: server });
    s = accessing(s, agenda);
    s = must(s, { type: "steal_agenda", cardId: agenda });
    expect(s.cards[agenda]!.zone).toBe("runner:score");
    expect(s.runner.clicks).toBe(0);
  });
});

describe("the access-trash point: Archives (CR 7.1.5b)", () => {
  it("Imp cannot trash a card accessed in Archives: it is already in the discard pile", () => {
    let s = runnerTurn();
    const imp = putCard(s, "imp", "runner:installed");
    imp.virusCounters = 2;
    const pad = putCard(s, "pad-campaign", "corp:archives");
    pad.faceup = false;
    s = must(s, { type: "basic_run", serverId: "archives" });
    let offered = false;
    s = toRunEnd(s, (x) => {
      if (legalActions(x).some((a) => a.type === "access_trash_with_virus")) {
        offered = true;
      }
      return null;
    });
    expect(offered).toBe(false);
    expect(s.cards[pad.id]!.faceup).toBe(true);
    expect(s.cards[imp.id]!.virusCounters).toBe(2);
  });
});

describe('the access-trash point: "while installed" (CR 7.1.5c)', () => {
  it("Mumbad Virtual Tour accessed in HQ is not installed, so the Runner need not trash it", () => {
    let s = runnerTurn();
    const tour = putCard(s, "mumbad-virtual-tour", "corp:hq");
    s = startRunAt(s, "hq", "breach", null);
    s = accessFromHq(s, tour.id);
    expect(legalActions(s)).toContainEqual({ type: "finish_access" });
    s = must(s, { type: "finish_access" });
    expect(s.cards[tour.id]!.zone).toBe("corp:hq");
    expect(s.runner.credits).toBe(10);
  });

  it("Mumbad Virtual Tour installed in a remote must be trashed, if able (CR 7.1.5c)", () => {
    let s = runnerTurn();
    const { server, id: tour } = inRemote(s, "mumbad-virtual-tour");
    s = must(s, { type: "basic_run", serverId: server });
    // Paying its trash cost is the Runner's only way to trash it, so the
    // engine takes it.
    s = toRunEnd(s);
    expect(s.cards[tour]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(10 - 5);
  });
});

describe("Credit Crash: a trash at no cost the Corp can prevent (CR 7.1.5, 1.19.1)", () => {
  function crashInto(defId: string): { s: GameState; card: string } {
    let s = runnerTurn();
    const { server, id } = inRemote(s, defId);
    const crash = putCard(s, "credit-crash", "runner:grip");
    s = must(s, { type: "play_event", cardId: crash.id, serverId: server });
    s = accessing(s, id);
    return { s, card: id };
  }

  it("the Corp declines to pay: the first non-agenda card the Runner accesses is trashed at no cost", () => {
    const { s, card } = crashInto("pad-campaign");
    coversKind("trash_accessed_card");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const decline = s.pendingChoice!.options.find(
      (o) => !/pay|spend/i.test(o.label ?? o.id),
    )!;
    const before = snapshot(s);
    const after = must(s, { type: "choose_option", optionId: decline.id });
    expectStateDelta(before, after, {
      [`cards.${card}.zone`]: { to: "corp:archives" },
    });
    expect(after.runner.credits).toBe(before.runner.credits);
    // The access is over and the run goes on to its end.
    expect(toRunEnd(after).run).toBeNull();
  });

  it("the Corp spends credits equal to the card's rez cost to prevent the trash", () => {
    const { s, card } = crashInto("pad-campaign");
    const pay = s.pendingChoice!.options.find((o) =>
      /pay|spend/i.test(o.label ?? o.id),
    )!;
    const after = must(s, { type: "choose_option", optionId: pay.id });
    expect(after.cards[card]!.zone).not.toBe("corp:archives");
    expect(after.corp.credits).toBe(10 - 2);
    // Still accessing it, the Runner may trash it by paying its trash cost.
    expect(after.run?.accessingCardId).toBe(card);
    expect(legalActions(after)).toContainEqual({
      type: "trash_accessed",
      cardId: card,
    });
  });
});

describe("Edward Kim: the first operation accessed each turn (CR 7.1.5)", () => {
  it("trashes it at no cost even when the Runner has no credits", () => {
    let s = runnerTurn("edward-kim-humanitys-hammer");
    const op = putCard(s, "hedge-fund", "corp:rd", { index: 0 });
    s.runner.credits = 0;
    s = must(s, { type: "basic_run", serverId: "rd" });
    s = toRunEnd(s);
    expect(s.cards[op.id]!.zone).toBe("corp:archives");
    expect(s.runner.credits).toBe(0);
  });

  it("does not trash an operation accessed in Archives (CR 7.1.5b)", () => {
    let s = runnerTurn("edward-kim-humanitys-hammer");
    const op = putCard(s, "hedge-fund", "corp:archives");
    op.faceup = false;
    s = must(s, { type: "basic_run", serverId: "archives" });
    s = toRunEnd(s);
    expect(s.cards[op.id]!.zone).toBe("corp:archives");
    expect(s.turn.firstAccessedOperationTrashedFreeThisTurn ?? false).toBe(
      true,
    );
  });
});

describe('"cannot access cards" (CR 7.4.2)', () => {
  it("after Holmegaard's trace, Pinhole Threading's access instead of the breach is forbidden too", () => {
    let s = runnerTurn();
    const { server, id: pad } = inRemote(s, "pad-campaign");
    const holm = putCard(s, "holmegaard", "server:hq:ice");
    const pinhole = putCard(s, "pinhole-threading", "runner:grip");
    s = must(s, { type: "play_event", cardId: pinhole.id, serverId: "hq" });
    expect(s.run).not.toBeNull();
    // Holmegaard's subroutine resolved with its trace successful.
    const r = evalEffect(
      { state: s, sourceId: holm.id },
      fx.do({ kind: "forbid_access_and_breach_this_run" }),
    );
    expect(r.ok).toBe(true);
    let accessed = false;
    s = toRunEnd(s, (x) => {
      if (x.run?.accessedCardIds.includes(pad)) accessed = true;
      const option = x.pendingChoice?.options.find((o) => o.id.includes(pad));
      return option
        ? must(x, { type: "choose_option", optionId: option.id })
        : null;
    });
    expect(accessed).toBe(false);
    expect(s.cards[pad]!.zone).toBe(`server:${server}:root`);
  });
});

describe("the access procedure's events", () => {
  it("records each access with the zone it was in, and each steal (CR 7.1, 7.1.4)", () => {
    let s = runnerTurn();
    const { server, id: agenda } = inRemote(s, "hostile-takeover");
    s = must(s, { type: "basic_run", serverId: server });
    const events: GameEvent[] = [];
    for (let i = 0; i < 80 && s.run; i++) {
      s = answerBreachOnly(s);
      if (!s.run) break;
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "steal_agenda") ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`Stuck at ${s.timingKey}`);
      const r = applyAction(s, next);
      if (!r.ok) throw new Error(r.error);
      events.push(...r.events);
      s = r.state;
    }
    expect(events).toContainEqual({
      kind: "access_card",
      card: agenda,
      from: `server:${server}:root`,
    });
    expect(events).toContainEqual({ kind: "steal_agenda", card: agenda });
  });
});

describe("a card followed after it is accessed (CR 7.1.7, 7.3.1a, 1.12.1)", () => {
  /** The Runner accessing a PAD Campaign drawn from HQ, still mid-access. */
  function accessingPadInHq(): { s: GameState; pad: string } {
    let s = runnerTurn();
    const pad = putCard(s, "pad-campaign", "corp:hq").id;
    s = startRunAt(s, "hq", "breach", null);
    s = accessFromHq(s, pad);
    expect(s.run?.accessingCardId).toBe(pad);
    return { s, pad };
  }

  it("the card being accessed, installed meanwhile, has moved: its access ends (CR 7.1.7)", () => {
    const { s, pad } = accessingPadInHq();
    const server = newRemote(s);
    moveCard(s, pad, `server:${server}:root`);
    // The install notes it for the Runner to follow (CR 7.3.1a).
    noteAccessedCardFollowed(s, pad);
    expect(runnerSeesAccessedCard(s, pad)).toBe(true);
    expect(legalActions(s)).not.toContainEqual({
      type: "trash_accessed",
      cardId: pad,
    });
  });

  it("a followed card that leaves and is installed again is a new object the Runner no longer sees (CR 1.12.1)", () => {
    let s = runnerTurn();
    const { server, id: pad } = inRemote(s, "pad-campaign");
    putCard(s, "strongbox", `server:${server}:root`);
    s = must(s, { type: "basic_run", serverId: server });
    s = accessing(s, pad);
    s = must(s, { type: "finish_access" });
    // Still in the breach, the other card waiting to be accessed.
    expect(s.run?.breaching).toBe(true);
    expect(s.run?.accessingCardId).toBeNull();
    expect(runnerSeesAccessedCard(s, pad)).toBe(true);
    moveCard(s, pad, "corp:hq");
    moveCard(s, pad, `server:${server}:root`);
    expect(runnerSeesAccessedCard(s, pad)).toBe(false);
    // Nor does an install of it from HQ count as one they can follow.
    moveCard(s, pad, "corp:hq");
    expect(runnerSeesAccessedCard(s, pad, "corp:hq")).toBe(false);
  });
});
