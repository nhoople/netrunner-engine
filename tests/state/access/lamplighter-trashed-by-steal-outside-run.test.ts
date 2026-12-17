/**
 * Lamplighter is trashed when an agenda is stolen from its server or that
 * server's root, even when the steal comes from an access outside a run
 * (written from the rules and the printed text alone).
 *
 * Lamplighter: "When an agenda is scored or stolen from this server or its
 * root, trash this ice."
 * Quest Completed: "Play only if you made a successful run on R&D, HQ, and
 * Archives this turn. Access 1 installed card (non-ice)."
 * Detente: "[click], add 2 hosted cards to HQ: The Runner may access 1 card
 * in HQ at random. Any player can use this ability."
 * Hostile Takeover: an agenda worth 1 agenda point.
 *
 * CR 7.1.1: "Accessing is the process of the Corp showing one of their cards
 * to the Runner for potential interaction." CR 7.1.6: "If, after resolving
 * mid-access abilities, the Runner is still accessing an agenda, they must
 * steal it." Neither card makes a run, so the steal is from wherever the
 * card was: the root of Lamplighter's server, or HQ. Lamplighter's trigger
 * condition (a conditional ability, CR 9.3.7c) names the server, not a run.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). Lamplighter
 * is rezzed the only way ice is rezzed without a card ability: as the Runner
 * approaches it in a run (CR 8.1.2a).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameEvent, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const LAMP = "lamplighter-1";
const QUEST = "quest-completed-1";
const DETENTE = "detente-1";
const HT = (n: number) => `hostile-takeover-${n}`;
const PAD = (n: number) => `pad-campaign-${n}`;

/** Take `action`, which must be legal now, and add its events to `seen`. */
function take(s: GameState, action: Action, seen: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  seen.push(...result.events);
  return result.state;
}

/** Pass each open window, keeping the events, until `stop` holds. */
function passUntil(
  s: GameState,
  stop: (s: GameState) => boolean,
  seen: GameEvent[],
): GameState {
  for (let i = 0; i < 40; i++) {
    if (stop(s)) return s;
    const pass = legalActions(s).find((a) => a.type === "pass_window");
    if (!pass || s.pendingChoice) {
      throw new Error(
        `passUntil: no pass at ${s.timingKey} (${legalActions(s)
          .map((a) => a.type)
          .join(", ")})`,
      );
    }
    s = take(s, pass, seen);
  }
  throw new Error("passUntil: the stop was not reached");
}

/**
 * The Runner runs the server Lamplighter protects, the Corp rezzes it as
 * the Runner approaches (CR 8.1.2a), and the Runner, with no icebreaker,
 * lets its subroutines resolve. `pay` says whether they pay 3 credits not to
 * take the tag; without the tag the second subroutine does not end the run.
 */
function runRezzingLamplighter(
  s: GameState,
  server: ServerId,
  pay: boolean,
): GameState {
  s = startRun(s, server, "encounter_ice", 0, { rez: [LAMP] });
  s = passRun(s);
  s = act(s, {
    type: "choose_option",
    optionId: pay ? "unless-pay" : "unless-instruction",
  });
  if (s.run) s = passRun(s);
  expect(s.cards[LAMP]?.rezzed, "Lamplighter is rezzed").toBe(true);
  return s;
}

/**
 * Lamplighter rezzed protecting Server 1, Hostile Takeover in its root, and
 * the Runner on their turn after successful runs on R&D, HQ and Archives,
 * with 1 click left and Quest Completed in the grip.
 */
function questCompletedReady(): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: ["lamplighter", "hostile-takeover"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign", "pad-campaign"],
    grip: ["quest-completed"],
  });
  // Only the real cards dealt: PAD Campaign 1 was the Corp's first draw.
  setZone(s, "corp:hq", [LAMP, HT(1)]);
  setZone(s, "corp:rd", [PAD(2), PAD(3), PAD(4)]);
  setZone(s, "runner:grip", [QUEST]);
  s = corpInstall(s, LAMP, "new");
  const remote = serverOf(s, LAMP);
  s = endTurn(s);
  // Server 1 has no card in its root yet: the Runner pays 3 for the first
  // subroutine, the run goes on and there is nothing to access.
  s = runRezzingLamplighter(s, remote, true);
  s = endTurn(s);
  s = corpInstall(s, HT(1), { root: remote });
  s = endTurn(s);
  for (const server of ["rd", "hq", "archives"] as const) {
    s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
    s = passRun(s);
  }
  s = toRunnerAction(s);
  expect(s.runner.clicks).toBe(1);
  expect(s.runner.tags).toBe(0);
  expect(s.runner.scoreArea).toEqual([]);
  expect(s.cards[HT(1)]?.zone).toBe(`server:${remote}:root`);
  expect(s.cards[LAMP]?.zone).toBe(`server:${remote}:ice`);
  return { s, remote };
}

describe("Quest Completed steals an agenda from a remote root: Lamplighter there is trashed (CR 7.1.1, 7.1.6, 9.3.7c)", () => {
  it("the Runner steals Hostile Takeover from Server 1's root, Lamplighter goes to Archives, and no run is made", () => {
    const ready = questCompletedReady();
    let s = ready.s;
    const seen: GameEvent[] = [];
    s = take(s, { type: "play_event", cardId: QUEST }, seen);
    // "Access 1 installed card (non-ice)": Hostile Takeover, not Lamplighter.
    expect((s.pendingChoice?.options ?? []).map((o) => o.id)).toEqual([
      `access-installed:${HT(1)}`,
    ]);
    s = take(
      s,
      { type: "choose_option", optionId: `access-installed:${HT(1)}` },
      seen,
    );
    expect(legalActions(s)).toContainEqual({
      type: "steal_agenda",
      cardId: HT(1),
    });
    const before = snapshot(s);
    s = take(s, { type: "steal_agenda", cardId: HT(1) }, seen);
    // Quest Completed took the Runner's last click: pass on to the Runner's
    // next action point or, as here, the discard step of their turn's end
    // (CR 5.5.4), whichever comes first.
    s = passUntil(
      s,
      (x) =>
        !x.pendingChoice &&
        (x.timingKey === "runner.takeAction" ||
          x.timingKey === "runner.discard"),
      seen,
    );
    expect(s.runner.scoreArea).toEqual([HT(1)]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(1);
    expectStateDelta(before, s, {
      [`cards.${LAMP}.zone`]: {
        from: `server:${ready.remote}:ice`,
        to: "corp:archives",
      },
    });
    expect(s.corp.discardPile).toContain(LAMP);
    expect(s.servers[ready.remote]?.ice ?? []).toEqual([]);
    // No run: none started, none breached, none ended.
    expect(getPublicView(s, "runner").run).toBeNull();
    const runEvents = seen.filter((e) =>
      [
        "run_server",
        "breach_server",
        "declare_run_successful",
        "declare_run_unsuccessful",
        "end_run",
      ].includes(e.kind),
    );
    expect(runEvents).toEqual([]);
  });
});

/**
 * Detente installed hosting 2 Hostile Takeovers, HQ holding 1 more and
 * nothing else, Lamplighter rezzed protecting `lampServer`, at the Runner's
 * first action of their third turn, with 4 clicks.
 *
 * The hosting: on each of the Runner's first two turns, a run on HQ makes
 * Detente host 1 random card from HQ, and the breach steals 1 more; HQ and
 * R&D hold only Hostile Takeovers, so each card hosted, stolen and drawn is
 * one. Lamplighter is installed unrezzed (its ability inactive) during those
 * runs, and rezzed in a later run on its server, in which the Runner takes
 * the tag and its second subroutine ends the run before any access.
 */
function detenteReady(lampServer: "hq" | "rd"): GameState {
  let s = newGame({
    hq: [
      "hostile-takeover",
      "hostile-takeover",
      "hostile-takeover",
      "lamplighter",
    ],
    rd: [
      "hostile-takeover",
      "hostile-takeover",
      "hostile-takeover",
      "hostile-takeover",
    ],
    grip: ["detente"],
  });
  // Hostile Takeover 4 was the Corp's first draw; only these cards stay.
  setZone(s, "corp:hq", [HT(1), HT(2), HT(3), LAMP]);
  setZone(s, "corp:rd", [HT(5), HT(6), HT(7)]);
  setZone(s, "runner:grip", [DETENTE]);
  s = corpInstall(s, LAMP, { ice: lampServer });
  s = endTurn(s);
  s = runnerInstall(s, DETENTE);
  for (let turn = 1; turn <= 2; turn++) {
    s = act(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    s = act(s, { type: "choose_option", optionId: "host" });
    s = passRun(s);
    if (turn === 2) s = runRezzingLamplighter(s, lampServer, false);
    s = endTurn(endTurn(s));
  }
  s = toRunnerAction(s);
  expect(s.cards[DETENTE]?.hostedCardIds ?? []).toHaveLength(2);
  expect(s.corp.hand).toHaveLength(1);
  expect(s.runner.scoreArea).toHaveLength(2);
  expect(s.cards[LAMP]?.zone).toBe(`server:${lampServer}:ice`);
  return s;
}

/** Use Detente's ability and take its access; returns at the steal. */
function detenteAccess(s: GameState): { s: GameState; stolen: string } {
  s = act(s, {
    type: "use_paid_ability",
    cardId: DETENTE,
    abilityId: "detente-return-access",
  });
  s = act(s, { type: "choose_option", optionId: "access" });
  const steal = legalActions(s).find((a) => a.type === "steal_agenda");
  expect(steal, "the Runner steals the accessed agenda").toBeDefined();
  return { s, stolen: (steal as { cardId: string }).cardId };
}

describe("Detente's random access from HQ: Lamplighter protecting HQ is trashed (CR 7.1.1, 9.3.7c)", () => {
  it("the Runner steals a Hostile Takeover from HQ, Lamplighter on HQ goes to Archives, and the Runner then has 2 clicks and may act", () => {
    let s = detenteReady("hq");
    expect(s.runner.clicks).toBe(4);
    s = act(s, { type: "basic_gain_credit" });
    expect(s.runner.clicks).toBe(3);
    const access = detenteAccess(s);
    s = access.s;
    expect(s.cards[access.stolen]?.zone).toBe("corp:hq");
    const before = snapshot(s);
    s = act(s, { type: "steal_agenda", cardId: access.stolen });
    s = toRunnerAction(s);
    expect(s.runner.scoreArea).toHaveLength(3);
    expect(s.runner.scoreArea).toContain(access.stolen);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(3);
    expectStateDelta(before, s, {
      [`cards.${LAMP}.zone`]: { from: "server:hq:ice", to: "corp:archives" },
    });
    expect(s.servers.hq.ice).toEqual([]);
    expect(s.runner.clicks).toBe(2);
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.takeAction");
    expect(getPublicView(s, "runner").run).toBeNull();
    expect(legalActions(s)).toContainEqual({ type: "basic_gain_credit" });
    expect(legalActions(s)).toContainEqual({
      type: "basic_run",
      serverId: "hq",
    });
  });

  it("control: Lamplighter protecting R&D stays installed when the agenda is stolen from HQ", () => {
    let s = detenteReady("rd");
    s = act(s, { type: "basic_gain_credit" });
    const access = detenteAccess(s);
    s = access.s;
    s = act(s, { type: "steal_agenda", cardId: access.stolen });
    s = toRunnerAction(s);
    expect(s.runner.scoreArea).toContain(access.stolen);
    expect(s.cards[LAMP]?.zone).toBe("server:rd:ice");
    expect(s.cards[LAMP]?.rezzed).toBe(true);
    expect(s.corp.discardPile).not.toContain(LAMP);
    expect(s.runner.clicks).toBe(2);
  });
});
