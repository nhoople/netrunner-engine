/**
 * Quest Completed accesses Ganked!, Ganked! makes the Runner encounter
 * Kitsune, and Kitsune's subroutine makes them breach HQ: the breach comes
 * after the access, its first card is the one the Corp chose, and Kitsune
 * is trashed when it ends (written from the rules and the printed text
 * alone).
 *
 * Quest Completed: "Play only if you made a successful run on R&D, HQ, and
 * Archives this turn. Access 1 installed card (non-ice)."
 * Ganked!: "When the Runner accesses this upgrade, you may trash it to
 * choose a rezzed piece of ice protecting this server. The Runner encounters
 * that ice."
 * Kitsune: "[subroutine] You may choose 1 card in HQ. If you do, the Runner
 * breaches HQ. During this breach, the Runner cannot access cards in the
 * root of HQ, and the first card they access must be the chosen card. When
 * the breach ends, trash this ice."
 * Hostile Takeover: an agenda worth 1 agenda point.
 *
 * CR 7.1.1: "Accessing is the process of the Corp showing one of their cards
 * to the Runner for potential interaction." CR 7.3.8: "If a server would be
 * breached while a breach is already in progress, instead the new breach
 * takes place when the current breach ends." Quest Completed makes no run
 * and no breach, so nothing delays Kitsune's breach of HQ past the access of
 * Ganked!; the Runner steals Hostile Takeover, the first card accessed
 * (CR 7.1.6), and when the breach ends Kitsune is trashed. No run is in
 * progress, so the Runner is then back in their action phase.
 *
 * The game is set up by legal actions (tests/helpers/game.ts). Kitsune is
 * rezzed as the Runner approaches it in an earlier run (CR 8.1.2a), before
 * Ganked! is installed, and the Corp declines its subroutine there.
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
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq, setZone } from "../../helpers/setup.js";

const KITSUNE = "kitsune-1";
const GANKED = "ganked-1";
const HT = "hostile-takeover-1";
const QUEST = "quest-completed-1";
/** The Corp's draw at the start of their second turn. */
const PAD = "pad-campaign-2";

/** Take `action`, which must be legal now, and add its events to `seen`. */
function take(s: GameState, action: Action, seen: GameEvent[]): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  seen.push(...result.events);
  return result.state;
}

/** Pass each open window, keeping the events, until a choice or a step other than a pass is listed. */
function passWindows(s: GameState, seen: GameEvent[]): GameState {
  for (let i = 0; i < 40 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    if (legal.some((a) => a.type !== "pass_window")) return s;
    const pass = legal.find((a) => a.type === "pass_window");
    if (!pass) return s;
    s = take(s, pass, seen);
  }
  return s;
}

/**
 * Kitsune rezzed protecting Server 1 and Ganked! in its root; HQ holding
 * Hostile Takeover and PAD Campaign; the Runner, after successful runs on
 * R&D, HQ (accessing PAD Campaign) and Archives, with 1 click left and
 * Quest Completed in the grip.
 */
function questCompletedReady(): { s: GameState; server1: ServerId } {
  let s = newGame({
    hq: ["kitsune", "ganked", "hostile-takeover"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign", "pad-campaign"],
    grip: ["quest-completed"],
  });
  // Only the real cards dealt: PAD Campaign 1 was the Corp's first draw.
  setZone(s, "corp:hq", [KITSUNE, GANKED, HT]);
  setZone(s, "corp:rd", [PAD, "pad-campaign-3", "pad-campaign-4"]);
  setZone(s, "runner:grip", [QUEST]);
  s = corpInstall(s, KITSUNE, "new");
  const server1 = serverOf(s, KITSUNE);
  s = endTurn(s);
  s = startRun(s, server1, "encounter_ice", 0, { rez: [KITSUNE] });
  s = passRun(s);
  s = act(s, { type: "choose_option", optionId: "decline" });
  if (s.run) s = passRun(s);
  expect(s.cards[KITSUNE]?.rezzed).toBe(true);
  s = endTurn(s);
  s = corpInstall(s, GANKED, { root: server1 });
  s = endTurn(s);
  expect(s.corp.hand).toEqual([HT, PAD]);
  for (const server of ["rd", "archives"] as const) {
    s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
    s = passRun(s);
  }
  // The HQ run's random card is PAD Campaign: this test is about the
  // breach Kitsune gives later, not this draw (CR 7.3.4a).
  s = startRun(s, "hq", "breach", null);
  s = accessFromHq(s, PAD);
  s = passRun(s);
  s = toRunnerAction(s);
  expect(s.runner.clicks).toBe(1);
  expect(s.runner.scoreArea).toEqual([]);
  expect(s.corp.hand).toEqual([HT, PAD]);
  expect(s.cards[GANKED]?.zone).toBe(`server:${server1}:root`);
  return { s, server1 };
}

describe("Quest Completed, Ganked!, Kitsune: the HQ breach comes after the access (CR 7.3.8, 7.1.1)", () => {
  it("the Runner breaches HQ, steals Hostile Takeover as the first card accessed, Kitsune goes to Archives when the breach ends, and the Runner is back in their action phase", () => {
    const ready = questCompletedReady();
    let s = ready.s;
    const seen: GameEvent[] = [];
    s = take(s, { type: "play_event", cardId: QUEST }, seen);
    s = take(
      s,
      { type: "choose_option", optionId: `access-installed:${GANKED}` },
      seen,
    );
    // The Corp trashes Ganked! and chooses Kitsune, the only rezzed ice.
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = take(s, { type: "choose_option", optionId: "trash-encounter" }, seen);
    if (s.pendingChoice?.chooser === "corp") {
      const kitsune = s.pendingChoice.options.find((o) =>
        o.id.includes(KITSUNE),
      );
      expect(kitsune, "Kitsune is offered").toBeDefined();
      s = take(s, { type: "choose_option", optionId: kitsune!.id }, seen);
    }
    // The Runner, with no icebreaker, lets Kitsune's subroutine resolve.
    s = passWindows(s, seen);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect((s.pendingChoice?.options ?? []).map((o) => o.id)).toContainEqual(
      `kitsune:${HT}`,
    );
    s = take(s, { type: "choose_option", optionId: `kitsune:${HT}` }, seen);
    s = passWindows(s, seen);
    // The first card accessed in the breach is Hostile Takeover.
    const access = legalActions(s).find((a) => a.type === "access_card");
    expect(access, "the breach offers an access").toBeDefined();
    const accessed = applyAction(s, access!);
    if (!accessed.ok) throw new Error(accessed.error);
    expect(accessed.accessedCardId).toBe(HT);
    seen.push(...accessed.events);
    s = accessed.state;
    expect(legalActions(s)).toContainEqual({
      type: "steal_agenda",
      cardId: HT,
    });
    s = take(s, { type: "steal_agenda", cardId: HT }, seen);
    // Any further step of the breach (none is expected: 1 random access).
    for (let i = 0; i < 10 && s.run; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "finish_access") ??
        legal.find((a) => a.type === "finish_breach") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next, seen);
    }

    expect(s.runner.scoreArea).toEqual([HT]);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(1);
    expect(s.cards[GANKED]?.zone).toBe("corp:archives");
    expect(s.cards[KITSUNE]?.zone).toBe("corp:archives");
    expect(s.servers[ready.server1]?.ice ?? []).toEqual([]);
    expect(s.corp.hand).toEqual([PAD]);

    // In order: Ganked! accessed and trashed, Kitsune encountered, HQ
    // breached, Hostile Takeover accessed and stolen, then Kitsune trashed.
    const order = (match: (e: GameEvent) => boolean) => seen.findIndex(match);
    const gankedAccessed = order(
      (e) => e.kind === "access_card" && e.card === GANKED,
    );
    const gankedTrashed = order(
      (e) => e.kind === "trash_card" && e.card === GANKED,
    );
    const encountered = order(
      (e) => e.kind === "encounter_ice" && e.ice === KITSUNE,
    );
    const breached = order(
      (e) => e.kind === "breach_server" && e.server === "hq",
    );
    const htAccessed = order((e) => e.kind === "access_card" && e.card === HT);
    const stolen = order((e) => e.kind === "steal_agenda" && e.card === HT);
    const kitsuneTrashed = order(
      (e) => e.kind === "trash_card" && e.card === KITSUNE,
    );
    expect(
      [
        gankedAccessed,
        gankedTrashed,
        encountered,
        breached,
        htAccessed,
        stolen,
        kitsuneTrashed,
      ].every((at) => at >= 0),
      "every step happened",
    ).toBe(true);
    expect(gankedAccessed).toBeLessThan(gankedTrashed);
    expect(gankedTrashed).toBeLessThan(encountered);
    expect(encountered).toBeLessThan(breached);
    expect(breached).toBeLessThan(htAccessed);
    expect(htAccessed).toBeLessThan(stolen);
    expect(stolen).toBeLessThan(kitsuneTrashed);
    // One breach of HQ, and the first card accessed after it is Hostile Takeover.
    expect(seen.filter((e) => e.kind === "breach_server")).toMatchObject([
      { server: "hq" },
    ]);
    expect(
      seen.slice(breached).find((e) => e.kind === "access_card"),
    ).toMatchObject({ card: HT });

    // No run in progress: the Runner's action phase, in its paid ability
    // window (CR 5.7.1e); with no click left the phase then ends (5.7.1f).
    expect(s.pendingChoice).toBeNull();
    expect(s.run).toBeNull();
    expect(getPublicView(s, "runner").run).toBeNull();
    expect(s.activeSide).toBe("runner");
    expect(s.timingKey).toBe("runner.actionPaw");
    expect(s.runner.clicks).toBe(0);
  });
});
