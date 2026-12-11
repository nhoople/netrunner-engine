/**
 * An access an ability grants is not a breach, so abilities that meet their
 * condition on breaching a server do not fire (written from the rules and
 * the printed text alone, TL-backfill-2).
 *
 * CR 7.3.1: "Breaching a server is the process of the Runner accessing a
 * particular set of cards associated with that server. Most accesses occur
 * during a breach. Step 6.9.5b of a run calls for the Runner to breach the
 * attacked server, but card abilities can also directly instruct the Runner
 * to breach a server." CR 6.7.4b: "If successful" abilities "replace
 * breaching the attacked server with another effect entirely".
 *
 * Pinhole Threading: "Run any server. If successful, instead of breaching
 * the attacked server, access 1 card in the root of another server."
 * Its ruling (2022-09-10): "Pinhole Threading replaces breaching the
 * attacked server, and the access it grants is not a breach, so it does not
 * meet Kasi String's trigger condition regardless of whether the accessed
 * card is stolen."
 * Kasi String: "The first time each turn a successful run on a remote
 * server ends, if you breached the server but stole no agendas, you may
 * place 1 power counter on this resource."
 *
 * Quest Completed: "Access 1 installed card (non-ice)." It names no breach.
 * Mwanza City Grid (root of HQ): "Whenever the Runner breaches this server,
 * they access 3 additional cards. When the breach ends, gain 2[credit] for
 * each time the Runner accessed a card during that breach."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";

const KASI = "kasi-string-1";
const PINHOLE = "pinhole-threading-1";
const PAD = "pad-campaign-1";
const PAD2 = "pad-campaign-2";
const MWANZA = "mwanza-city-grid-1";
const QUEST = "quest-completed-1";

/**
 * Walk the run in progress with every window passed, accessing what is
 * offered, taking a "may" choice the Runner is offered (`yes`), until the
 * run ends. Returns the actions listed at each access, so a test can see
 * which card was accessed.
 */
function walkRun(s: GameState): { state: GameState; trashOffers: string[] } {
  const trashOffers: string[] = [];
  for (let i = 0; i < 60 && (s.run || s.pendingChoice); i++) {
    const legal = legalActions(s);
    for (const a of legal) {
      if (a.type === "trash_accessed") trashOffers.push(a.cardId);
    }
    const next: Action | undefined =
      legal.find((a) => a.type === "choose_option") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
  }
  return { state: s, trashOffers };
}

/**
 * PAD Campaign 1 in remote-1 and PAD Campaign 2 in remote-2, Kasi String
 * installed, at the Runner's action.
 */
function kasiBoard(): GameState {
  let s = newGame({
    hq: ["pad-campaign", "pad-campaign"],
    grip: ["kasi-string", "pinhole-threading"],
  });
  setZone(s, "corp:hq", [PAD, PAD2]);
  setZone(s, "runner:grip", [KASI, PINHOLE]);
  s = corpInstall(s, PAD, "new");
  s = corpInstall(s, PAD2, "new");
  s = endTurn(s);
  s = runnerInstall(s, KASI);
  // Credits to pay PAD Campaign's trash cost, so the trash offer shows
  // which card was accessed (not what this test is about).
  s.runner.credits = 10;
  return toRunnerAction(s);
}

describe("Pinhole Threading's access is not a breach (CR 6.7.4b, 7.3.1; Pinhole Threading ruling 2022-09-10)", () => {
  it("a successful Pinhole Threading run on a remote that accesses a card in another server's root places no power counter on Kasi String", () => {
    let s = kasiBoard();
    expect(s.cards[PAD]?.zone).toBe("server:remote-1:root");
    s = act(s, { type: "play_event", cardId: PINHOLE, serverId: "remote-1" });
    const { state, trashOffers } = walkRun(s);
    // The access happened, on the card in the other server's root.
    expect(trashOffers).toContain(PAD2);
    expect(trashOffers).not.toContain(PAD);
    expect(state.cards[KASI]?.powerCounters ?? 0).toBe(0);
  });

  it("control: a successful run on the same remote that breaches it places 1 power counter on Kasi String", () => {
    let s = kasiBoard();
    s = act(s, { type: "basic_run", serverId: "remote-1" });
    const { state, trashOffers } = walkRun(s);
    expect(trashOffers).toContain(PAD);
    expect(state.cards[KASI]?.powerCounters ?? 0).toBe(1);
  });
});

describe("Quest Completed's access is not a breach (CR 7.3.1)", () => {
  /** Mwanza City Grid rezzed in the root of HQ, at the Runner's first action. */
  function mwanzaBoard(): GameState {
    let s = newGame({ hq: ["mwanza-city-grid"], grip: ["quest-completed"] });
    setZone(s, "runner:grip", [QUEST]);
    s = corpInstall(s, MWANZA, { root: "hq" });
    s = rez(s, MWANZA);
    return endTurn(s);
  }

  it("Quest Completed accessing Mwanza City Grid in the root of HQ gives the Corp no credits: HQ was not breached", () => {
    let s = mwanzaBoard();
    for (const server of ["rd", "hq", "archives"] as const) {
      s = act(toRunnerAction(s), { type: "basic_run", serverId: server });
      s = passRun(s);
    }
    s = play(toRunnerAction(s), QUEST);
    const option = s.pendingChoice?.options.find((o) => o.id.includes(MWANZA));
    expect(option, "Mwanza City Grid offered").toBeDefined();
    const credits = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: option!.id });
    // The access happened: the Runner is offered the basic trash ability.
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: MWANZA,
    });
    s = act(s, { type: "finish_access" });
    expect(s.corp.credits).toBe(credits);
  });

  it("control: a run on HQ that breaches it gives the Corp 2 credits for each card accessed (Mwanza City Grid and the card in HQ)", () => {
    let s = toRunnerAction(mwanzaBoard());
    const credits = s.corp.credits;
    const handBefore = s.corp.hand.length;
    expect(handBefore).toBeGreaterThan(0);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    // Mwanza City Grid and every card in HQ (1 + 3 additional allows all).
    const accessed = 1 + Math.min(handBefore, 4);
    expect(s.corp.credits - credits).toBe(2 * accessed);
  });
});
