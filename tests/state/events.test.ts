/**
 * Each applied step returns its events beside the new state, never inside it
 * (TL-events; src/state/events.ts). A legality trial keeps none, a refused
 * action returns none (CR 1.16.1), and the events of a step say what its
 * helpers did.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  cardsDataPresent,
  cloneState,
  createInitialState,
  crDataPresent,
  HQ_RANDOM_CANDIDATE,
  legalActions,
  queryLegality,
} from "../../src/index.js";
import { applyActionCore } from "../../src/actions/apply.js";
import { hostCard } from "../../src/state/hostingAndTrash/host.js";
import { moveCard } from "../../src/state/zones.js";
import { setApplyHook } from "../../src/debug/applyHook.js";
import { applyTakes } from "../../src/legality/trial.js";
import { recordEvent } from "../../src/state/events.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameEvent } from "../../src/state/types/events.js";
import type { GameState } from "../../src/state/types/game.js";
import { paused } from "../ability-fire/recorder.js";
import { eventsOf } from "../helpers/events.js";
import { putCard } from "../helpers/setup.js";
import {
  dealMatch,
  FORMATS,
  playout,
  type Format,
} from "../playout/harness.js";
import { answerBreachOnly } from "../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/**
 * The Runner is accessing a PAD Campaign (trash cost 4) in HQ, with 10
 * credits to pay it.
 */
function accessingPad(): GameState {
  let s = structuredClone(createInitialState());
  // The fixture's Marjanah in the grip is marked rezzed; Runner cards never
  // are (CR 8.1.4f).
  s.cards["runner-program-1"]!.rezzed = false;
  s.corp.credits = 10;
  s.runner.credits = 10;
  s.runner.clicks = 4;
  s.activeSide = "runner";
  s.timingKey = "runner.takeAction";
  // HQ holds only the PAD Campaign, so the random access draws it.
  for (const id of [...s.corp.hand]) moveCard(s, id, "corp:rd");
  putCard(s, "pad-campaign", "corp:hq", { id: "pad" });
  s = must(s, { type: "basic_run", serverId: "hq" });
  for (let i = 0; i < 60; i++) {
    if (s.run?.accessingCardId === "pad") return s;
    s = answerBreachOnly(s);
    const legal = legalActions(s);
    const next =
      legal.find(
        (a) => a.type === "access_card" && a.cardId === HQ_RANDOM_CANDIDATE,
      ) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`Stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  throw new Error("Never accessed the PAD Campaign");
}

const trashPad: Action = { type: "trash_accessed", cardId: "pad" };

/** The run on HQ moves to its Run Ends Phase and ends successful (CR 6.9.6). */
const runEndsSuccessful: GameEvent[] = [
  { kind: "set_run_phase", phase: "run_ends" },
  { kind: "end_run", server: "hq", outcome: "successful" },
];

const padTrashed: GameEvent = {
  kind: "trash_card",
  card: "pad",
  by: "runner",
  cause: "access",
};

describe("a step returns its events beside the new state (TL-events)", () => {
  it("trashing a card returns a trash_card event naming who trashed it and why", () => {
    const s = accessingPad();
    const r = applyAction(s, trashPad);
    expect(r.ok).toBe(true);
    // The Runner trashed it while accessing it (CR 1.14.5, 7.1.5), and it
    // went to Archives faceup (CR 4.4.6b). It was the last card to access,
    // so the breach and the run end, successful (CR 6.9.6d).
    expect(r.events).toEqual([
      padTrashed,
      { kind: "move_card", card: "pad", from: "corp:hq", to: "corp:archives" },
      ...runEndsSuccessful,
    ]);
    if (r.ok) expect(r.state.cards["pad"]?.zone).toBe("corp:archives");
  });

  it("the events are not in the game state, and a copy of a state carries none", () => {
    const r = applyAction(accessingPad(), trashPad);
    if (!r.ok) throw new Error(r.error);
    expect(JSON.stringify(r.state)).not.toContain('"trash_card"');
    expect(eventsOf(r.state)).toEqual([]);
    const s = createInitialState();
    recordEvent(s, padTrashed);
    expect(eventsOf(cloneState(s))).toEqual([]);
    expect(eventsOf(s)).toEqual([padTrashed]);
  });

  it("a legality trial returns no events and leaves none behind", () => {
    const s = accessingPad();
    // The trial takes the action on a copy (CR 1.16.10b).
    expect(applyTakes(s, trashPad)).toBe(true);
    expect(eventsOf(s)).toEqual([]);
    // The legal-move list tries moves the same way.
    expect(queryLegality(s).legal.map((l) => l.action)).toContainEqual(
      trashPad,
    );
    expect(eventsOf(s)).toEqual([]);
    expect(s.cards["pad"]?.zone).toBe("corp:hq");
    // The step then returns its own events, once.
    const r = applyAction(s, trashPad);
    expect(r.events.filter((e) => e.kind === "trash_card")).toEqual([
      padTrashed,
    ]);
  });

  it("a refused action returns no events", () => {
    const s = accessingPad();
    s.runner.credits = 3;
    // The Runner cannot pay the trash cost, so the action has no effect
    // (CR 1.16.1).
    // An event left on the state before the step is not the refusal's.
    recordEvent(s, { kind: "discard_card", card: "runner-program-1" });
    const r = applyAction(s, trashPad);
    expect(r.ok).toBe(false);
    expect(r.events).toEqual([]);
    expect(eventsOf(s)).toEqual([]);
    const unknown = applyAction(s, { type: "trash_accessed", cardId: "nope" });
    expect(unknown.ok).toBe(false);
    expect(unknown.events).toEqual([]);
  });

  it("events recorded before a step are not that step's", () => {
    const s = accessingPad();
    recordEvent(s, { kind: "discard_card", card: "runner-program-1" });
    const r = applyAction(s, trashPad);
    expect(r.events).not.toContainEqual({
      kind: "discard_card",
      card: "runner-program-1",
    });
  });

  it("a helper that changes nothing records nothing: hosting a card again on its host, a move back to the same place", () => {
    const s = createInitialState();
    putCard(s, "dinosaurus", "runner:installed", { id: "host" });
    putCard(s, "corroder", "runner:grip", { id: "guest" });
    eventsOf(s);
    hostCard(s, "guest", "host");
    expect(eventsOf(s).filter((e) => e.kind === "host_card")).toEqual([
      { kind: "host_card", card: "guest", host: "host", installed: false },
    ]);
    hostCard(s, "guest", "host");
    expect(eventsOf(s).filter((e) => e.kind === "host_card")).toEqual([]);
    // The rig keeps its order: the card is put back where it was.
    moveCard(s, "host", "runner:installed", {
      index: s.runner.installed.indexOf("host"),
    });
    expect(eventsOf(s)).toEqual([]);
  });

  it("an action resolved inside a step keeps the step's earlier events, and a dropped copy takes none from it", () => {
    const s = accessingPad();
    const earlier: GameEvent = { kind: "discard_card", card: "x" };
    recordEvent(s, earlier);
    const r = applyActionCore(s, trashPad);
    if (!r.ok) throw new Error(r.error);
    expect(eventsOf(r.state)).toEqual([
      earlier,
      padTrashed,
      { kind: "move_card", card: "pad", from: "corp:hq", to: "corp:archives" },
      ...runEndsSuccessful,
    ]);
    // The state it started from keeps only its own.
    expect(eventsOf(s)).toEqual([earlier]);
  });
});

/** A zone of the play area where an installed card sits. */
const installedZone = (zone: string): boolean =>
  zone === "runner:installed" || /^server:[^:]+:(ice|root)$/.test(zone);

/**
 * Where each step's events disagree with the state it left: a card whose
 * last move does not name its zone, a card hosted elsewhere than its last
 * hosting says, a trashed or uninstalled card still installed, a run whose
 * Runner is not where they last moved.
 */
function mismatches(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
): string[] {
  const out: string[] = [];
  const lastMove = new Map<string, string>();
  const lastHost = new Map<string, string | undefined>();
  let lastRunner: { server: string; position: number | null } | null = null;
  for (const e of events) {
    if (e.kind === "move_card") lastMove.set(e.card, e.to);
    if (e.kind === "host_card") lastHost.set(e.card, e.host);
    if (e.kind === "unhost_card") lastHost.set(e.card, undefined);
    if (e.kind === "move_runner") lastRunner = e;
  }
  for (const [card, zone] of lastMove) {
    if (after.cards[card]?.zone !== zone)
      out.push(
        `move_card ${card} to ${zone}, but it is in ${after.cards[card]?.zone}`,
      );
  }
  for (const [card, host] of lastHost) {
    if (after.cards[card]?.hostId !== host)
      out.push(
        `${card} last hosted on ${host}, but its host is ${after.cards[card]?.hostId}`,
      );
  }
  for (const e of events) {
    if (e.kind !== "trash_card" && e.kind !== "uninstall_card") continue;
    const zone = after.cards[e.card]?.zone ?? "";
    if (installedZone(zone) && !lastMove.has(e.card))
      out.push(`${e.kind} ${e.card}, but it is still installed in ${zone}`);
    if (
      !installedZone(before.cards[e.card]?.zone ?? "") &&
      e.kind === "uninstall_card"
    )
      out.push(`uninstall_card ${e.card}, which was not installed`);
  }
  if (
    lastRunner &&
    after.run &&
    after.run.attackedServerId !== lastRunner.server
  )
    out.push(
      `move_runner to ${lastRunner.server}, but the run attacks ${after.run.attackedServerId}`,
    );
  return out;
}

describe("the events of a step match what its helpers did", () => {
  it.each(FORMATS.map((f) => [f]))(
    "%s seed 1: every step's moves, hostings, trashes and uninstalls agree with the state it left",
    (format: Format) => {
      // Record the actions a 200-step playout applies, the driver's passes
      // included, then apply them again one by one. Played as the playouts
      // are: with ability fire recording paused (tests/ability-fire/
      // recorder.ts), so the coverage table moves only when behavior does,
      // and with the per-test invariant check off, as `playout` turns it off
      // (the playouts' own known-failure lists hold what it finds).
      const problems: string[] = [];
      const kinds = new Set<string>();
      paused(() => {
        const actions: Action[] = [];
        playout(format, 1, 200, undefined, (_s, a) => actions.push(a));
        let state = dealMatch(format, 1);
        const previousHook = setApplyHook(null);
        try {
          actions.forEach((action, i) => {
            const r = applyAction(state, action);
            if (!r.ok) throw new Error(`step ${i}: ${r.error}`);
            for (const e of r.events) kinds.add(e.kind);
            for (const p of mismatches(state, r.state, r.events))
              problems.push(`action ${i} (${action.type}): ${p}`);
            state = r.state;
          });
        } finally {
          setApplyHook(previousHook);
        }
      });
      expect(problems).toEqual([]);
      // Every game moves cards.
      expect(kinds).toContain("move_card");
    },
    60_000,
  );
});
