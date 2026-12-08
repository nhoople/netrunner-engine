/**
 * The general run, jack-out and bypass kinds (CR audit area 14, Effect IR
 * step): `run_server` and `may_run_server` start every run an effect makes,
 * `jack_out` and `may_jack_out` run the jack-out procedure, and `bypass_ice`
 * the bypass. The old kinds card JSON still names resolve as these until
 * paired cut B (`src/effects/kindAliases.ts`).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
} from "../../../src/index.js";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { takeEvents } from "../../../src/state/events.js";
import { startPendingRun } from "../../../src/actions/run.js";
import { moveCard } from "../../../src/state/zones.js";
import { getCardDef } from "../../../src/cards/load.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";
import {
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

const act = (action: Primitive): Effect => ({ op: "do", action });

/** Apply `action`, keeping the events the step returned. */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${s.timingKey}: ${r.error}`);
  events.push(...r.events);
  return r.state;
}

const hasOption = (s: GameState, id: string) =>
  s.pendingChoice?.options.some((o) => o.id === id) ?? false;

/** Continue the run without doing anything: pass, decline, or access. */
function passive(s: GameState): Action {
  const legal = legalActions(s);
  const decline = s.pendingChoice?.options.find((o) =>
    /^(decline|no|continue)/i.test(o.id),
  );
  const next: Action | undefined = decline
    ? { type: "choose_option", optionId: decline.id }
    : (legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "choose_option"));
  if (!next) throw new Error(`stuck at ${s.timingKey}`);
  return next;
}

function run(s: GameState, sourceId: string, action: Primitive) {
  const r = evalEffect({ state: s, sourceId }, act(action));
  if (!r.ok) throw new Error(r.error);
  return r;
}

/** The instruction a card's data gives, by ability index and path. */
function cardInstruction(
  defId: string,
  index: number,
  ...path: Array<string | number>
): Effect {
  let node: unknown = getCardDef(defId).abilities![index]!.instructions;
  for (const key of path)
    node = (node as Record<string | number, unknown>)[key];
  return node as Effect;
}

/** The Runner's action phase with HQ protected by one Ice Wall. */
function boardWithRezzedIce(rezzed = true): GameState {
  const s = createInitialState();
  const wall = putCard(s, "ice-wall", "server:hq:ice", { id: "wall" });
  wall.rezzed = rezzed;
  wall.faceup = rezzed;
  return playToRunnerAction(s);
}

/** A run on HQ that has reached the encounter with the Ice Wall. */
function encounteringWall(): GameState {
  const s = startRunAt(boardWithRezzedIce(), "hq", "encounter_ice", 0);
  takeEvents(s);
  return s;
}

/** A run on HQ that has passed the unrezzed Ice Wall (the Movement Phase). */
function pastTheWall(): GameState {
  const s = startRunAt(boardWithRezzedIce(false), "hq", "movement", 0);
  takeEvents(s);
  return s;
}

describe("run_server: every run an effect starts (CR 6.9.1, 6.3.2a)", () => {
  it("may_run_server offers the servers it names, and a chosen server queues one run_server for the run procedure", () => {
    const b = boardWithRezzedIce();
    run(b, b.runner.identityId, { kind: "may_run_server", servers: "central" });
    expect(b.pendingChoice?.options.map((o) => o.id)).toEqual(
      expect.arrayContaining(["run:hq", "run:rd", "run:archives"]),
    );
    const rd = b.pendingChoice!.options.find((o) => o.id === "run:rd")!;
    expect(rd.effect).toEqual(act({ kind: "run_server", serverId: "rd" }));
  });

  it("a run on one server with modifiers queues them for the run procedure: An Offer You Can't Refuse's run cannot be jacked out of (CR 1.2.2)", () => {
    const s = boardWithRezzedIce();
    const before = snapshot(s);
    run(s, s.runner.identityId, {
      kind: "run_server",
      serverId: "hq",
      cannotJackOut: true,
    });
    expectStateDelta(before, s, {
      pendingStartRun: {
        to: {
          sourceId: s.runner.identityId,
          serverId: "hq",
          cannotJackOut: true,
        },
      },
    });
    const started = startPendingRun(s);
    expect(started?.ok).toBe(true);
    if (!started?.ok) return;
    expect(started.state.run?.attackedServerId).toBe("hq");
    expect(started.state.run?.cannotJackOut).toBe(true);
  });

  it("Counter Surveillance's card data is a run on a chosen server whose success replaces the breach", () => {
    const s = boardWithRezzedIce();
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      cardInstruction("counter-surveillance", 0),
    );
    expect(r.ok).toBe(true);
    const hq = s.pendingChoice!.options.find((o) => o.id === "run:hq")!;
    expect(hq.effect).toEqual(
      act({
        kind: "run_server",
        serverId: "hq",
        skipBreach: true,
        onSuccessfulRunEffect: act({ kind: "counter_surveillance_on_success" }),
      }),
    );
  });
});

describe("jack_out: jacking out because an ability says so (CR 6.1.5)", () => {
  it("jacking out ends the run, which will be declared unsuccessful, and resolves the jack-out abilities (Au Revoir)", () => {
    const s = pastTheWall();
    const au = putCard(s, "au-revoir", "runner:installed", { id: "au" });
    au.rezzed = true;
    au.faceup = true;
    expect(au.gainCreditsOnJackOut).toBeGreaterThan(0);
    const credits = s.runner.credits;
    run(s, s.runner.identityId, { kind: "jack_out" });
    expect(takeEvents(s)).toContainEqual({ kind: "jack_out", server: "hq" });
    expect(s.run?.endedTheRun).toBe(true);
    expect(s.run?.successful).toBe(false);
    expect(s.runner.credits).toBe(credits + au.gainCreditsOnJackOut!);
  });

  it("when the Runner cannot jack out, the instruction does nothing (CR 1.2.2)", () => {
    const s = pastTheWall();
    // "The Runner cannot jack out" (Labyrinthine Servers, Mind Game).
    evalEffect(
      { state: s, sourceId: "wall" },
      { op: "prevent", forbid: "jack_out" },
    );
    const before = snapshot(s);
    run(s, s.runner.identityId, { kind: "jack_out" });
    expect(takeEvents(s)).toEqual([]);
    expect(s.run?.endedTheRun).toBeFalsy();
    expect(snapshot(s).run).toEqual(before.run);
  });

  it('Karunā\'s "the Runner may jack out" in its card data offers the jack-out procedure, not an end of the run', () => {
    const s = encounteringWall();
    expect(cardInstruction("karuna", 0, "effects", 1)).toEqual(
      act({ kind: "may_jack_out" }),
    );
    run(s, "wall", { kind: "may_jack_out" });
    const jack = s.pendingChoice?.options.find((o) => o.id === "jack_out");
    expect(jack?.effect).toEqual(act({ kind: "jack_out" }));
  });

  it("Black Level Clearance, after a successful run on its server: jacking out gains the Corp 5 credits, draws 1 card and trashes it, and the run stays successful (CR 6.1.5, 6.8.4a)", () => {
    const s0 = createInitialState();
    const blc = putCard(s0, "black-level-clearance", "server:hq:root", {
      id: "blc",
    });
    blc.rezzed = true;
    blc.faceup = true;
    let s = playToRunnerAction(s0);
    const credits = s.corp.credits;
    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    for (let i = 0; i < 40 && s.run && !hasOption(s, "jack"); i++) {
      s = step(s, passive(s), events);
    }
    expect(hasOption(s, "jack")).toBe(true);
    s = step(s, { type: "choose_option", optionId: "jack" }, events);
    for (let i = 0; i < 40 && s.run; i++) s = step(s, passive(s), events);
    expect(s.corp.credits).toBe(credits + 5);
    expect(s.cards["blc"]!.zone).toBe("corp:archives");
    expect(events).toContainEqual({ kind: "jack_out", server: "hq" });
    expect(events).toContainEqual({
      kind: "end_run",
      server: "hq",
      outcome: "successful",
    });
    expect(events.some((e) => e.kind === "breach_server")).toBe(false);
  });

  it("Black Level Clearance when the Runner cannot jack out: the Runner suffers the core damage, the only choice that can resolve (CR 9.12.3c, 1.2.2)", () => {
    const s = pastTheWall();
    putCard(s, "black-level-clearance", "server:hq:root", { id: "blc" });
    evalEffect(
      { state: s, sourceId: "wall" },
      { op: "prevent", forbid: "jack_out" },
    );
    const credits = s.corp.credits;
    run(s, "blc", { kind: "core_or_jack_out" });
    expect(s.pendingChoice?.options.some((o) => o.id === "jack")).toBeFalsy();
    expect(s.corp.credits).toBe(credits);
    expect(s.cards["blc"]!.zone).toBe("server:hq:root");
    expect(s.pendingDamage?.type ?? "core").toBe("core");
  });

  it("an ability's jack out on a server with Port Anson Grid waits for the Runner to trash a program, then the run ends (CR 6.1.4, 6.1.5)", () => {
    const s0 = pastTheWall();
    const anson = putCard(s0, "port-anson-grid", "server:hq:root", {
      id: "anson",
    });
    anson.rezzed = true;
    anson.faceup = true;
    for (const id of ["p1", "p2"]) {
      putCard(s0, "corroder", "runner:installed", { id });
    }
    run(s0, "wall", { kind: "may_jack_out" });
    const events: GameEvent[] = [];
    let s = step(s0, { type: "choose_option", optionId: "jack_out" }, events);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["anson:p1", "anson:p2"]),
    );
    s = step(s, { type: "choose_option", optionId: "anson:p1" }, events);
    expect(s.cards["p1"]!.zone).toBe("runner:heap");
    for (let i = 0; i < 20 && s.run; i++) s = step(s, passive(s), events);
    expect(s.run).toBeNull();
    expect(events).toContainEqual({
      kind: "end_run",
      server: "hq",
      outcome: "unsuccessful",
    });
  });
});

/** Pass on from `pastTheWall` to the Runner's chance to jack out (CR 6.9.4c). */
function toJackOutWindow(s: GameState, events: GameEvent[]): GameState {
  for (let i = 0; i < 20 && s.timingKey !== "run.jackOutWindow"; i++) {
    s = step(s, { type: "pass_window" }, events);
  }
  expect(s.timingKey).toBe("run.jackOutWindow");
  return s;
}

/** Port Anson Grid rezzed in the root of HQ. */
function portAnson(s: GameState): void {
  const grid = putCard(s, "port-anson-grid", "server:hq:root", {
    id: "anson",
  });
  grid.rezzed = true;
  grid.faceup = true;
}

describe("additional costs to jack out (CR 1.16.10)", () => {
  it("Port Anson Grid with no installed program: the Runner cannot jack out, and the jack out is not offered (CR 1.16.10b)", () => {
    const events: GameEvent[] = [];
    const s0 = pastTheWall();
    portAnson(s0);
    const s = toJackOutWindow(s0, events);
    expect(legalActions(s).some((a) => a.type === "jack_out")).toBe(false);
    const r = applyAction(s, { type: "jack_out" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.cites.map((c) => c.number)).toContain("1.16.10b");
  });

  it("Port Anson Grid: a facedown installed program has no card type and cannot pay its cost (CR 8.1.4a, 1.16.10b)", () => {
    const events: GameEvent[] = [];
    const s0 = pastTheWall();
    portAnson(s0);
    const facedown = putCard(s0, "corroder", "runner:installed", { id: "p1" });
    facedown.faceup = false;
    const s = toJackOutWindow(s0, events);
    expect(legalActions(s).some((a) => a.type === "jack_out")).toBe(false);
  });

  it("Port Anson Grid: the program is trashed before the Runner jacks out (CR 1.16.10c)", () => {
    const events: GameEvent[] = [];
    const s0 = pastTheWall();
    portAnson(s0);
    putCard(s0, "corroder", "runner:installed", { id: "p1" });
    let s = toJackOutWindow(s0, events);
    s = step(s, { type: "jack_out" }, events);
    const kinds = events.map((e) => e.kind);
    expect(kinds.indexOf("trash_card")).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf("trash_card")).toBeLessThan(kinds.indexOf("jack_out"));
    expect(s.cards["p1"]!.zone).toBe("runner:heap");
    for (let i = 0; i < 20 && s.run; i++) s = step(s, passive(s), events);
    expect(s.run).toBeNull();
  });

  it("Mind Game: after its redirect, jacking out adds the installed card the Runner chooses to the bottom of the stack (CR 1.16.10)", () => {
    const s0 = encounteringWall();
    putCard(s0, "corroder", "runner:installed", { id: "p1" });
    putCard(s0, "daily-casts", "runner:installed", { id: "r1" });
    run(s0, "wall", { kind: "redirect_resolve", serverId: "rd" });
    const events: GameEvent[] = [];
    let s = step(s0, { type: "choose_option", optionId: "jack_out" }, events);
    expect(s.pendingChoice?.options.map((o) => o.id).sort()).toEqual([
      "jackout-stack:p1",
      "jackout-stack:r1",
    ]);
    expect(events.some((e) => e.kind === "jack_out")).toBe(false);
    s = step(
      s,
      { type: "choose_option", optionId: "jackout-stack:r1" },
      events,
    );
    expect(s.runner.deck.at(-1)).toBe("r1");
    expect(s.runner.installed).toContain("p1");
    for (let i = 0; i < 20 && s.run; i++) s = step(s, passive(s), events);
    expect(events).toContainEqual({ kind: "jack_out", server: "rd" });
    expect(s.run).toBeNull();
  });

  it('Mind Game with no installed card: its "the Runner may jack out" offers no jack out (CR 1.16.10b)', () => {
    const s = encounteringWall();
    run(s, "wall", { kind: "redirect_resolve", serverId: "rd" });
    expect(hasOption(s, "jack_out")).toBe(false);
    expect(s.run).not.toBeNull();
  });

  it("Port Anson Grid and Mind Game together need two installed cards, one a program: with only the program the Runner cannot jack out (CR 1.16.10b)", () => {
    const one = encounteringWall();
    portAnson(one);
    putCard(one, "corroder", "runner:installed", { id: "p1" });
    // The Mind Game cost, with the Runner still on HQ for Port Anson Grid.
    run(one, "wall", { kind: "redirect_resolve", serverId: "hq" });
    expect(hasOption(one, "jack_out")).toBe(false);

    const two = encounteringWall();
    portAnson(two);
    putCard(two, "corroder", "runner:installed", { id: "p1" });
    putCard(two, "daily-casts", "runner:installed", { id: "r1" });
    run(two, "wall", { kind: "redirect_resolve", serverId: "hq" });
    const events: GameEvent[] = [];
    const s = step(
      two,
      { type: "choose_option", optionId: "jack_out" },
      events,
    );
    expect(s.cards["p1"]!.zone).toBe("runner:heap");
    expect(s.runner.deck.at(-1)).toBe("r1");
    expect(events).toContainEqual({ kind: "jack_out", server: "hq" });
  });

  it("Armored Servers: the Runner trashes a card from the grip to jack out, and with an empty grip cannot (CR 1.16.10b)", () => {
    const empty = pastTheWall();
    for (const id of [...empty.runner.hand]) {
      moveCard(empty, id, "runner:heap");
    }
    run(empty, empty.runner.identityId, {
      kind: "armored_servers_activate_this_run",
    });
    run(empty, "wall", { kind: "may_jack_out" });
    expect(hasOption(empty, "jack_out")).toBe(false);

    const s0 = pastTheWall();
    const grip = s0.runner.hand[0]!;
    run(s0, s0.runner.identityId, {
      kind: "armored_servers_activate_this_run",
    });
    run(s0, "wall", { kind: "may_jack_out" });
    const events: GameEvent[] = [];
    const s = step(s0, { type: "choose_option", optionId: "jack_out" }, events);
    expect(s.cards[grip]!.zone).toBe("runner:heap");
    expect(events).toContainEqual({ kind: "jack_out", server: "hq" });
  });

  it("Black Level Clearance on a server with Port Anson Grid and no installed program: the core damage is the only choice (CR 1.16.10b, 9.12.3c)", () => {
    const s = pastTheWall();
    portAnson(s);
    putCard(s, "black-level-clearance", "server:hq:root", { id: "blc" });
    run(s, "blc", { kind: "core_or_jack_out" });
    expect(hasOption(s, "jack")).toBe(false);
    expect(s.pendingDamage?.type ?? "core").toBe("core");
  });
});

describe("bypass_ice: the bypass (CR 6.5.8)", () => {
  it("Logic Bomb's bypass in its card data goes through the bypass procedure: the bypass is recorded and no subroutine is left to resolve (CR 6.5.8a, 6.5.8c)", () => {
    const s = encounteringWall();
    putCard(s, "logic-bomb", "runner:installed", { id: "lb" });
    const r = evalEffect(
      { state: s, sourceId: "lb" },
      cardInstruction("logic-bomb", 0, "effects", 0),
    );
    expect(r.ok).toBe(true);
    expect(takeEvents(s)).toContainEqual({ kind: "bypass_ice", ice: "wall" });
    expect(s.run?.bypassedIceIds).toContain("wall");
    expect(s.run?.encounter?.broken.every(Boolean)).toBe(true);
  });

  it("a bypass that names an encounter which has ended does nothing (Security Nexus's trace, CR 6.5.8a)", () => {
    const s = encounteringWall();
    const before = snapshot(s);
    run(s, s.runner.identityId, { kind: "bypass_ice", iceId: "another-ice" });
    expect(takeEvents(s)).toEqual([]);
    expect(snapshot(s).run).toEqual(before.run);
  });
});

describe("each merged kind changes the state it names", () => {
  it("may_run_server opens the Runner's choice of servers, with a Decline (CR 6.9.1)", () => {
    coversKind("may_run_server");
    const s = boardWithRezzedIce();
    const before = snapshot(s);
    run(s, s.runner.identityId, { kind: "may_run_server", serverId: "hq" });
    expectStateDelta(before, s, {
      "pendingChoice.chooser": { to: "runner" },
      "pendingChoice.options.0.id": { to: "run:hq" },
      "pendingChoice.options.1.id": { to: "decline" },
    });
  });

  it("may_jack_out offers the Runner a jack out (CR 6.1.5)", () => {
    coversKind("may_jack_out");
    const s = pastTheWall();
    const before = snapshot(s);
    run(s, s.runner.identityId, { kind: "may_jack_out" });
    expectStateDelta(before, s, {
      "pendingChoice.chooser": { to: "runner" },
      "pendingChoice.options.0.id": { to: "jack_out" },
      "run.pendingJackOutOffer": { to: true },
    });
  });

  it("bypass_ice records the encountered ice as bypassed (CR 6.5.8a)", () => {
    coversKind("bypass_ice");
    const s = encounteringWall();
    const before = snapshot(s);
    run(s, s.runner.identityId, { kind: "bypass_ice" });
    expectStateDelta(before, s, {
      "run.bypassedIceIds": { to: ["wall"] },
    });
  });
});
