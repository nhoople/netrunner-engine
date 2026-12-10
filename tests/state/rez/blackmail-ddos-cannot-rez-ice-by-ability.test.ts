/**
 * Blackmail and DDoS stop a card ability's rez of ice too, not only the
 * rez action (area 7, rez; TL-backfill-1 B2, written from the rules and
 * printed text alone).
 *
 * Blackmail: "Play only if the Corp has at least 1 bad publicity. Run any
 * server. The Corp cannot rez ice during that run."
 * DDoS: "[trash]: The Corp cannot rez the outermost piece of ice during a
 * run on any server this turn."
 *
 * CR 1.2.2: "If a rule or ability directs something to happen, but another
 * effect states that it cannot happen, the "cannot" ability takes
 * precedence." CR 8.1.2b: "Card abilities can direct or allow the Corp to
 * rez cards at other times." A rez by a card ability is a rez (CR 8.1.2),
 * so these "cannot" effects stop it.
 *
 * Formicary: "Whenever the Runner approaches a server, you may rez this
 * ice. If you do, move this ice to the innermost position protecting the
 * approached server. The Runner moves to this ice and encounters it."
 * Surat City Grid: "Whenever you rez another card in the root of or
 * protecting this server, you may rez 1 card, paying 2[credit] less."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";

const BLACKMAIL = "blackmail-1";
const DDOS = "ddos-1";
const FORMICARY = "formicary-1";
const PAD = "pad-campaign-1";
const SURAT = "surat-city-grid-1";
const ASH = "ash-2x3zb9cy-1";
const ICE_WALL = "ice-wall-1";

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * Start a run on `server` with Blackmail, or with the basic run action, at
 * the Runner's action.
 */
function startRun(
  s: GameState,
  server: ServerId,
  withBlackmail: boolean,
): GameState {
  return step(
    s,
    withBlackmail
      ? { type: "play_event", cardId: BLACKMAIL, serverId: server }
      : { type: "basic_run", serverId: server },
  );
}

/**
 * Walk the run in progress, passing every window and continuing, until
 * `find` picks a listed action, and take it. Returns the state walked to
 * when the run ends or a choice opens first.
 */
function walkAndTake(
  s: GameState,
  find: (legal: readonly Action[], at: GameState) => Action | undefined,
): GameState {
  for (let i = 0; i < 40 && s.run && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const wanted = find(legal, s);
    if (wanted) return step(s, wanted);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = step(s, next);
  }
  return s;
}

const useFormicary = (legal: readonly Action[]) =>
  legal.find((a) => a.type === "use_paid_ability" && a.cardId === FORMICARY);

/**
 * Formicary protecting Remote 1 (PAD Campaign in its root) at the Runner's
 * first action, the Runner holding Blackmail and DDoS.
 */
function formicaryBoard(): GameState {
  let s = newGame({
    hq: ["formicary", "pad-campaign"],
    grip: ["blackmail", "ddos"],
  });
  s = corpInstall(s, FORMICARY, "new");
  s = corpInstall(s, PAD, { root: serverOf(s, FORMICARY) });
  s = toRunnerAction(s);
  // The Corp's pools: credits enough for any rez, and the 1 bad publicity
  // Blackmail asks for; how they got there is not what this test is about.
  s.corp.credits = 10;
  s.corp.badPublicity = 1;
  return s;
}

/**
 * Surat City Grid rezzed and Ash 2X3ZB9CY unrezzed in Remote 1's root,
 * Ice Wall unrezzed protecting it. The Runner runs Remote 1; as the Runner
 * approaches Ice Wall, the Corp rezzes Ash 2X3ZB9CY (an upgrade, not ice),
 * so Surat City Grid lets it rez 1 card, and it picks Ice Wall if offered.
 */
function suratRun(how: "blackmail" | "ddos" | "plain"): GameState {
  let s = newGame({
    hq: ["surat-city-grid", "ice-wall", "ash-2x3zb9cy"],
    grip: ["blackmail", "ddos"],
  });
  s = corpInstall(s, SURAT, "new");
  const remote = serverOf(s, SURAT);
  s = rez(s, SURAT);
  s = corpInstall(s, ICE_WALL, { ice: remote });
  s = corpInstall(s, ASH, { root: remote });
  s = toRunnerAction(s);
  // As in formicaryBoard: pools set, not what this test is about.
  s.corp.credits = 10;
  s.corp.badPublicity = 1;
  if (how === "ddos") {
    s = runnerInstall(s, DDOS);
    s = act(s, {
      type: "use_paid_ability",
      cardId: DDOS,
      abilityId: "ddos-trash",
    });
    s = toRunnerAction(s);
  }
  s = startRun(s, remote, how === "blackmail");
  s = walkAndTake(s, (legal, at) =>
    at.run?.phase === "approach_ice"
      ? legal.find((a) => a.type === "rez_asset" && a.cardId === ASH)
      : undefined,
  );
  expect(s.cards[ASH]?.rezzed, "Ash 2X3ZB9CY rezzed").toBe(true);
  const iceWall = s.pendingChoice?.options.find((o) => o.id.includes(ICE_WALL));
  return iceWall ? step(s, { type: "choose_option", optionId: iceWall.id }) : s;
}

describe("Blackmail: the Corp cannot rez ice during that run, by a card ability either (CR 1.2.2, 8.1.2b)", () => {
  it("during a Blackmail run on HQ, Formicary is not rezzed by its ability when the Runner approaches HQ", () => {
    let s = startRun(formicaryBoard(), "hq", true);
    const credits = s.corp.credits;
    s = walkAndTake(s, useFormicary);
    expect(s.cards[FORMICARY]?.rezzed).toBe(false);
    expect(s.cards[FORMICARY]?.zone).toBe("server:remote-1:ice");
    expect(s.corp.credits).toBe(credits);
  });

  it("control: during a basic run on HQ, the Corp rezzes Formicary with its ability, paying 2, and it moves to HQ", () => {
    let s = startRun(formicaryBoard(), "hq", false);
    const credits = s.corp.credits;
    s = walkAndTake(s, useFormicary);
    expect(s.cards[FORMICARY]?.rezzed).toBe(true);
    expect(s.cards[FORMICARY]?.zone).toBe("server:hq:ice");
    expect(s.corp.credits).toBe(credits - 2);
  });

  it("during a Blackmail run, Surat City Grid's ability does not rez Ice Wall", () => {
    const s = suratRun("blackmail");
    expect(s.cards[ICE_WALL]?.rezzed).toBe(false);
  });

  it("control: during a basic run, Surat City Grid's ability rezzes Ice Wall", () => {
    const s = suratRun("plain");
    expect(s.cards[ICE_WALL]?.rezzed).toBe(true);
  });
});

describe("DDoS: the Corp cannot rez the outermost ice during a run this turn, by a card ability either (CR 1.2.2, 8.1.2b)", () => {
  /** Formicary is the only ice protecting Remote 1, so its outermost. */
  function runRemoteTryFormicary(withDdos: boolean): {
    s: GameState;
    credits: number;
  } {
    let s = formicaryBoard();
    if (withDdos) {
      s = runnerInstall(s, DDOS);
      s = act(s, {
        type: "use_paid_ability",
        cardId: DDOS,
        abilityId: "ddos-trash",
      });
      s = toRunnerAction(s);
    }
    s = startRun(s, serverOf(s, FORMICARY), false);
    const credits = s.corp.credits;
    // Past Formicary unrezzed; at the approach of the server, its ability.
    s = walkAndTake(s, (legal, at) =>
      at.run?.position === null ? useFormicary(legal) : undefined,
    );
    return { s, credits };
  }

  it("after DDoS, Formicary (the outermost ice of Remote 1) is not rezzed by its ability when the Runner approaches Remote 1", () => {
    const { s, credits } = runRemoteTryFormicary(true);
    expect(s.cards[FORMICARY]?.rezzed).toBe(false);
    expect(s.corp.credits).toBe(credits);
  });

  it("control: without DDoS, the Corp rezzes Formicary with its ability, paying 2", () => {
    const { s, credits } = runRemoteTryFormicary(false);
    expect(s.cards[FORMICARY]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits - 2);
  });

  it("after DDoS, Surat City Grid's ability does not rez Ice Wall, the outermost ice of the server run", () => {
    const s = suratRun("ddos");
    expect(s.cards[ICE_WALL]?.rezzed).toBe(false);
  });
});
