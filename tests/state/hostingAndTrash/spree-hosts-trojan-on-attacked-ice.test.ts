/**
 * Spree's hosted power counter moves an installed trojan onto a piece of
 * ice protecting the attacked server. Written from the printed text and
 * the Comprehensive Rules alone.
 *
 * - Spree (event, run, play 0): "Place 3 power counters on this event, then
 *   run any server. Hosted power counter: Host 1 installed trojan program on
 *   a piece of ice protecting the attacked server."
 * - Hush (program, trojan): "Install only on a piece of ice." Corroder is an
 *   icebreaker, not a trojan.
 * - CR 4.6.9a: "The location of a piece of ice is defined by the server it
 *   is protecting and the number of other pieces of ice between it and the
 *   server."
 * - CR 10.2.2a: hidden information "includes facedown cards in play": the
 *   Runner may not learn the title of unrezzed ice from a choice's labels.
 * - CR 1.16.1: an ability may be used when its cost can be paid; CR 1.2.4:
 *   the parts of its instruction that cannot be carried out are ignored.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must } from "../../rulings/rulings-helpers.js";

const SPREE = "spree-1";
const HQ_ICE_WALL = "ice-wall-1";
const RD_ICE_WALL = "ice-wall-2";
const ENIGMA = "enigma-1";

const useCounter: Action = {
  type: "use_paid_ability",
  cardId: SPREE,
  abilityId: "spree-host",
};

/**
 * HQ protected by Ice Wall (innermost, rezzed on an earlier run) and
 * Enigma (outermost, unrezzed); Ice Wall protecting R&D; Corroder
 * installed and, with `hush`, Hush on R&D's Ice Wall. Spree is played on
 * `server`, with the run just begun.
 */
function spreeRun(server: "hq" | "archives", hush = true): GameState {
  let s = newGame({
    hq: ["ice-wall", "ice-wall", "enigma"],
    grip: ["corroder", "hush", "spree"],
  });
  s = corpInstall(s, HQ_ICE_WALL, { ice: "hq" });
  s = corpInstall(s, RD_ICE_WALL, { ice: "rd" });
  s = corpInstall(s, ENIGMA, { ice: "hq" });
  s = toRunnerAction(endTurn(s));
  s = runnerInstall(s, "corroder-1");
  if (hush) {
    s = act(s, {
      type: "basic_install",
      cardId: "hush-1",
      destination: { kind: "host_ice", iceId: RD_ICE_WALL },
    });
  }
  // An earlier run on HQ: the Corp rezzes Ice Wall as the Runner approaches
  // it, and its subroutine ends the run.
  s = startRun(s, "hq", "encounter_ice", 1, { rez: [HQ_ICE_WALL] });
  s = passRun(s);
  s = toRunnerAction(s);
  expect(s.servers.hq!.ice).toEqual([ENIGMA, HQ_ICE_WALL]);
  expect(s.cards[HQ_ICE_WALL]!.rezzed).toBe(true);
  expect(s.cards[ENIGMA]!.rezzed).toBe(false);
  s = act(s, { type: "play_event", cardId: SPREE, serverId: server });
  expect(s.run?.attackedServerId).toBe(server);
  expect(s.cards[SPREE]!.powerCounters).toBe(3);
  return s;
}

/** Spree on HQ, at the approach to Enigma, the counter used. */
function atSpreeChoice(): GameState {
  let s = spreeRun("hq");
  s = drive(s, (x) => x.run?.phase === "approach_ice" && x.run.position === 0);
  expect(legalActions(s)).toContainEqual(useCounter);
  return must(s, useCounter);
}

/** Where Hush and Corroder are after choosing `optionId`. */
function after(s: GameState, optionId: string) {
  const r = applyAction(s, { type: "choose_option", optionId });
  expect(r.ok).toBe(true);
  if (!r.ok) return null;
  return {
    hush: r.state.cards["hush-1"]!.hostId,
    corroder: r.state.cards["corroder-1"]!.hostId ?? null,
  };
}

describe("Spree's hosted power counter (card text; CR 4.6.9a, 10.2.2a)", () => {
  it("at the approach to Enigma, the Runner may host Hush on HQ's Ice Wall or on the outermost HQ ice, never Corroder; hosting it on Ice Wall leaves 2 power counters", () => {
    let s = atSpreeChoice();
    expect(s.cards[SPREE]!.powerCounters).toBe(2);
    const choice = s.pendingChoice;
    expect(choice?.chooser).toBe("runner");

    // What each option does. A hosting option moves Hush onto one HQ ice;
    // none moves Corroder or puts Hush anywhere else.
    const outcomes = choice!.options.map((o) => after(s, o.id)!);
    for (const o of outcomes) {
      expect(o.corroder).toBeNull();
      expect([HQ_ICE_WALL, ENIGMA, RD_ICE_WALL]).toContain(o.hush);
    }
    const moves = outcomes
      .map((o) => o.hush)
      .filter((h) => h !== RD_ICE_WALL)
      .sort();
    expect(moves).toEqual([ENIGMA, HQ_ICE_WALL].sort());

    const toIceWall = choice!.options.find(
      (o) => after(s, o.id)!.hush === HQ_ICE_WALL,
    )!;
    s = must(s, { type: "choose_option", optionId: toIceWall.id });
    expect(s.cards["hush-1"]!.hostId).toBe(HQ_ICE_WALL);
    expect(s.runner.installed).toContain("hush-1");
    expect(s.cards[SPREE]!.powerCounters).toBe(2);
  });

  it("the Runner's options do not name the unrezzed outermost ice as Enigma, and the two hosting options can be told apart (CR 10.2.2a)", () => {
    const s = atSpreeChoice();
    const seen = getPublicView(s, "runner").pendingChoice;
    expect(seen).not.toBeNull();
    const labels = seen!.options.map((o) => o.label);
    for (const label of labels) expect(label).not.toContain("Enigma");
    const hosting = s
      .pendingChoice!.options.filter(
        (o) => after(s, o.id)!.hush !== RD_ICE_WALL,
      )
      .map((o) => o.label);
    expect(hosting).toHaveLength(2);
    expect(new Set(hosting).size).toBe(2);
  });

  it("an unrezzed ice the Runner is looking at is named to the Runner by its title (CR 1.21.2, 10.2.2a)", () => {
    let s = spreeRun("hq");
    s = drive(
      s,
      (x) => x.run?.phase === "approach_ice" && x.run.position === 0,
    );
    // The Runner looks at the facedown Enigma, as a look effect would leave
    // it: that player may see it (CR 1.21.2), the Corp side is unchanged.
    s = structuredClone(s);
    s.cards[ENIGMA]!.lookedBy = "runner";
    s = must(s, useCounter);
    const labels = getPublicView(s, "runner").pendingChoice!.options.map(
      (o) => o.label,
    );
    expect(labels).toContain("Host Hush on Enigma");
  });

  it("with no trojan installed, using the counter on HQ costs 1 power counter, opens no choice and moves nothing (CR 1.2.4)", () => {
    let s = spreeRun("hq", false);
    expect(legalActions(s)).toContainEqual(useCounter);
    s = must(s, useCounter);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[SPREE]!.powerCounters).toBe(2);
    expect(s.cards["corroder-1"]!.hostId).toBeUndefined();
    expect(s.runner.hand).toContain("hush-1");
  });

  it("with Spree run on Archives, which has no ice, using the counter costs 1 power counter, opens no choice and Hush stays on R&D's Ice Wall (CR 1.2.4)", () => {
    let s = spreeRun("archives");
    expect(s.servers.archives!.ice).toEqual([]);
    expect(legalActions(s)).toContainEqual(useCounter);
    s = must(s, useCounter);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[SPREE]!.powerCounters).toBe(2);
    expect(s.cards["hush-1"]!.hostId).toBe(RD_ICE_WALL);
  });
});
