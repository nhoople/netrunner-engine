/**
 * Cut B cleanup, run and move leftovers (CR audit program, slice Cut B5):
 * the run rows cut B3 and cut B4's reviews left. Each describe block is one
 * findings row; each test plays the run through `applyAction` and checks
 * the state or the events the steps record.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  evalEffect,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { derezCard } from "../../../src/state/rez/rez.js";
import { moveCard } from "../../../src/state/zones.js";
import { hostCard } from "../../helpers/setup.js";
import {
  board,
  card,
  choose,
  corpInstall,
  optionLabels,
  playEvent,
  rezNow,
  runnerInstall,
  settle,
  toAction,
} from "../../jnet-scenarios/jnet-boards.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  events.push(...r.events);
  return r.state;
}

/**
 * Pass windows, break every subroutine the Runner can, continue and access
 * until `done` holds or the run is over. A choice is answered by `answer`.
 */
function playUntil(
  s: GameState,
  done: (s: GameState) => boolean,
  events: GameEvent[],
  answer: (s: GameState) => string | undefined = () => undefined,
): GameState {
  for (let guard = 0; guard < 200; guard++) {
    if (done(s)) return s;
    if (s.pendingChoice) {
      const id = answer(s);
      if (!id) {
        throw new Error(
          `a choice opened at ${s.timingKey}: ${optionLabels(s).join(" | ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId: id }, events);
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "break_subroutine") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access");
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = step(s, next, events);
  }
  throw new Error(`not reached (at ${s.timingKey})`);
}

const iceOf = (events: GameEvent[], kind: GameEvent["kind"]) =>
  events.filter((e) => e.kind === kind).map((e) => (e as { ice: string }).ice);

const runOver = (s: GameState) => s.run === null;

/** A remote with `ice` installed outermost last, each rezzed, and the Runner to act. */
function remoteWithIce(
  ice: string[],
  runnerHand: string[],
  runnerInstalled: string[] = [],
): { s: GameState; remote: ServerId } {
  let s = board({
    corpHand: ["PAD Campaign", ...ice],
    corpCredits: 30,
    runnerHand: [...runnerInstalled, ...runnerHand],
    runnerCredits: 30,
  });
  s = corpInstall(s, "PAD Campaign", "new");
  const remote = card(s, "PAD Campaign").zone.split(":")[1] as ServerId;
  for (const title of ice) s = corpInstall(s, title, remote);
  for (const title of ice) rezNow(s, card(s, title).id);
  s = settle(toAction(s, "runner"));
  for (const title of runnerInstalled) s = runnerInstall(s, title);
  return { s: settle(s), remote };
}

describe("a bypass a card blocks still spends the run's first-encounter bypass (CR 6.9.3a)", () => {
  it("Inside Job: Guard cannot be bypassed, so its encounter is the first; Ice Wall after it is encountered, not bypassed", () => {
    // Ice Wall is installed first, so Guard is outermost (CR 8.5.13).
    const { s: start, remote } = remoteWithIce(
      ["Ice Wall", "Guard"],
      ["Inside Job"],
      ["Mimic"],
    );
    const events: GameEvent[] = [];
    let s = playEvent(start, "Inside Job", remote);
    s = playUntil(s, runOver, events, () => undefined);
    const guard = card(s, "Guard").id;
    const wall = card(s, "Ice Wall").id;
    expect(iceOf(events, "encounter_ice")).toEqual([guard, wall]);
    expect(iceOf(events, "bypass_ice")).toEqual([]);
  });

  it("Feint: Guard spends the first of its 2 bypasses, Ice Wall the second, and Enigma inside them is encountered", () => {
    let s = board({
      corpHand: ["Enigma", "Ice Wall", "Guard"],
      corpCredits: 30,
      runnerHand: ["Mimic", "Feint"],
      runnerCredits: 30,
    });
    for (const title of ["Enigma", "Ice Wall", "Guard"]) {
      s = corpInstall(s, title, "hq");
    }
    for (const title of ["Enigma", "Ice Wall", "Guard"]) {
      rezNow(s, card(s, title).id);
    }
    s = settle(toAction(s, "runner"));
    s = runnerInstall(s, "Mimic");
    const events: GameEvent[] = [];
    s = playEvent(s, "Feint", "hq");
    // Enigma's subroutines are not broken: its first makes the Runner lose
    // a click, its second ends the run, so the run ends there.
    s = playUntil(s, runOver, events, (x) => x.pendingChoice?.options[0]?.id);
    const ids = (t: string) => card(s, t).id;
    expect(iceOf(events, "encounter_ice")).toEqual([
      ids("Guard"),
      ids("Ice Wall"),
      ids("Enigma"),
    ]);
    expect(iceOf(events, "bypass_ice")).toEqual([ids("Ice Wall")]);
  });
});

describe("Charlatan's bypass is for the encounter after the approach it was paid on (CR 6.9.3a)", () => {
  it("paid on an ice that is derezzed before its encounter, the bypass lapses when the Runner moves on", () => {
    const { s: start, remote } = remoteWithIce(["Ice Wall"], [], ["Charlatan"]);
    const wall = card(start, "Ice Wall").id;
    const charlatan = card(start, "Charlatan").id;
    const events: GameEvent[] = [];
    const use = legalActions(start).find(
      (a) => "cardId" in a && a.cardId === charlatan,
    );
    if (!use) throw new Error("Charlatan's ability is not offered");
    let s = step(start, use, events);
    s = playUntil(
      s,
      (x) =>
        x.pendingChoice?.options.some((o) =>
          o.id.startsWith("decl:charlatan:"),
        ) ?? false,
      events,
      (x) => x.pendingChoice?.options.find((o) => o.id.includes(remote))?.id,
    );
    // While the offer is open, the Corp derezzes the ice (an effect such as
    // Emergency Shutdown), so it is not encountered after this approach.
    derezCard(s, wall, { by: "corp" });
    s = choose(s, "Pay");
    expect(s.run?.bypassNextEncounterIceId).toBe(wall);
    expect(s.runner.credits).toBe(30 - 5 - 1);
    s = playUntil(s, (x) => x.run?.phase === "movement" || runOver(x), events);
    expect(iceOf(events, "encounter_ice")).toEqual([]);
    expect(s.run?.bypassNextEncounterIceId).toBeUndefined();
  });

  it("a Runner who cannot pay the ice's strength is not asked, and encounters it (CR 1.16.1)", () => {
    const { s: start, remote } = remoteWithIce(["Ice Wall"], [], ["Charlatan"]);
    const charlatan = card(start, "Charlatan").id;
    const events: GameEvent[] = [];
    const use = legalActions(start).find(
      (a) => "cardId" in a && a.cardId === charlatan,
    );
    let s = step(start, use!, events);
    s = playUntil(
      s,
      (x) => x.run?.phase !== undefined,
      events,
      (x) => x.pendingChoice?.options.find((o) => o.id.includes(remote))?.id,
    );
    s.runner.credits = 0;
    const asked: string[] = [];
    s = playUntil(
      s,
      (x) => x.run?.phase === "movement" || runOver(x),
      events,
      (x) => {
        asked.push(...x.pendingChoice!.options.map((o) => o.id));
        return x.pendingChoice!.options.find((o) => o.id.includes(remote))?.id;
      },
    );
    expect(asked.filter((id) => id.startsWith("decl:charlatan"))).toEqual([]);
    expect(iceOf(events, "encounter_ice")).toHaveLength(1);
  });
});

describe("Direct Access shuffles itself into the stack from the play area (CR 8.6.5, 8.6.6a)", () => {
  it("when its run ends, the event is still in the play area: the Runner may shuffle it into the stack, and it is not trashed", () => {
    let s = board({
      corpHand: ["Hedge Fund"],
      runnerHand: ["Direct Access"],
      runnerCredits: 5,
    });
    s = settle(toAction(s, "runner"));
    const events: GameEvent[] = [];
    s = playEvent(s, "Direct Access", "archives");
    s = playUntil(
      s,
      (x) =>
        x.pendingChoice?.options.some((o) =>
          o.id.startsWith("shuffle-heap:"),
        ) ?? runOver(x),
      events,
      (x) => x.pendingChoice?.options[0]?.id,
    );
    const da = card(s, "Direct Access").id;
    expect(optionLabels(s)).toContain("Shuffle Direct Access into stack");
    s = choose(s, "Shuffle Direct Access");
    s = playUntil(s, (x) => runOver(x) && !x.pendingChoice, events);
    expect(s.cards[da]!.zone).toBe("runner:stack");
    expect(s.runner.deck).toContain(da);
    expect(s.runner.discardPile).not.toContain(da);
    // Not trashed, but the play effect still completes and the action ends
    // (CR 8.6.6a, 8.6.7i).
    expect(s.playedRunEventId).toBeNull();
    expect(s.timingKey).toBe("runner.actionPaw");
  });

  it("declined, the event is trashed when its run ends (CR 8.6.7g)", () => {
    let s = board({
      corpHand: ["Hedge Fund"],
      runnerHand: ["Direct Access"],
      runnerCredits: 5,
    });
    s = settle(toAction(s, "runner"));
    const events: GameEvent[] = [];
    s = playEvent(s, "Direct Access", "archives");
    const da = card(s, "Direct Access").id;
    s = playUntil(
      s,
      (x) => runOver(x) && !x.pendingChoice,
      events,
      (x) =>
        x.pendingChoice?.options.some((o) => o.id === "decline-shuffle")
          ? "decline-shuffle"
          : x.pendingChoice?.options[0]?.id,
    );
    expect(s.cards[da]!.zone).toBe("runner:heap");
    expect(s.runner.deck).not.toContain(da);
    expect(s.playedRunEventId).toBeNull();
    expect(s.timingKey).toBe("runner.actionPaw");
  });

  it("only this event: a copy already in the heap is not offered once the event has left the play area (CR 1.2.1, 1.12.1)", () => {
    const s = board({ runnerHand: ["Direct Access", "Direct Access"] });
    const [a, b] = s.runner.hand;
    moveCard(s, a!, "runner:heap");
    moveCard(s, b!, "runner:heap");
    const r = evalEffect(
      { state: s, sourceId: a! },
      {
        op: "do",
        action: {
          kind: "may_shuffle_title_from_heap_into_stack",
          title: "Direct Access",
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.discardPile).toEqual(expect.arrayContaining([a, b]));
  });
});

describe("a run event's resolution finishes only on the Runner's turn (CR 8.6.7g)", () => {
  it("a Corp choice with a run event's id left over does not trash the event or end the Corp's action", () => {
    let s = board({
      corpHand: ["Hedge Fund"],
      runnerHand: ["Direct Access"],
    });
    s = settle(toAction(s, "corp"));
    const da = card(s, "Direct Access").id;
    moveCard(s, da, "runner:play-area");
    s.playedRunEventId = da;
    const clicks = s.corp.clicks;
    const r = evalEffect(
      { state: s, sourceId: card(s, "Hedge Fund").id },
      {
        op: "choose",
        chooser: "corp",
        options: [
          {
            id: "a",
            label: "A",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
          {
            id: "b",
            label: "B",
            effect: {
              op: "do",
              action: { kind: "gain_credits", side: "corp", amount: 0 },
            },
          },
        ],
      },
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeTruthy();
    const events: GameEvent[] = [];
    s = step(s, { type: "choose_option", optionId: "a" }, events);
    expect(s.cards[da]!.zone).toBe("runner:play-area");
    expect(s.corp.clicks).toBe(clicks);
    expect(s.activeSide).toBe("corp");
  });
});

describe("only a host's [trash] cost keeps a card hosted while it is set aside (CR 1.13.12, 9.5.5)", () => {
  it("a hosted card moved to the set-aside zone stops being hosted", () => {
    let s = board({ runnerHand: ["Bookmark"] });
    s = settle(toAction(s, "runner"));
    s = runnerInstall(s, "Bookmark");
    const bookmark = card(s, "Bookmark").id;
    const hosted = hostCard(s, "sure-gamble", bookmark, { faceup: false });
    expect(s.cards[bookmark]!.hostedCardIds).toContain(hosted.id);
    moveCard(s, hosted.id, "runner:set-aside");
    expect(s.cards[hosted.id]!.hostId).toBeUndefined();
    expect(s.cards[bookmark]!.hostedCardIds ?? []).not.toContain(hosted.id);
  });
});
