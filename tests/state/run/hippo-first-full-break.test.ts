/**
 * Which full break Hippo's "the first time each turn" is, written from the
 * CR, the printed text and the verified ruling alone.
 *
 * - Hippo (hardware): "The first time each turn you fully break the
 *   outermost piece of ice protecting the attacked server during a run, you
 *   may remove this hardware from the game to trash that ice."
 * - Hippo ruling (2024-07-19, verified): ice fully broken during a forced
 *   encounter, such as Konjin's, can be trashed "only if that ice is the
 *   outermost piece of ice protecting the attacked server and Hippo's
 *   trigger condition has not been met in a previous encounter this turn".
 * - Konjin (ice, no subroutines): "When the Runner encounters this ice, play
 *   a Psi Game. If the bids differ, you may choose another rezzed piece of
 *   ice. The Runner encounters that ice."
 * - CR 9.3.2b: "the first time" is part of the trigger condition. It counts
 *   what happened this turn, installed or not: a full break made before
 *   Hippo was installed was the turn's first.
 * - CR 6.5.7a: the Runner fully breaks ice the first time in an encounter
 *   that all its subroutines are broken.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  passRun,
  runnerInstall,
  startRun,
  takeListed,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";

const HIPPO = "hippo-1";
const KONJIN = "konjin-1";
const ICE_WALL = "ice-wall-1";
const POP_UP = "pop-up-window-1";
const CORRODER = "corroder-1";
const GORDIAN = "gordian-blade-1";

/** Break the encountered ice's one subroutine, which fully breaks it. */
const fullyBreak = (s: GameState, breakerId: string): GameState =>
  takeListed(s, { type: "break_subroutine", breakerId, subIndex: 0 }).state;

/** Is Hippo asking the Runner whether to trash the ice? */
const hippoAsks = (s: GameState): boolean =>
  s.pendingChoice?.sourceId === HIPPO;

/** Hippo asks the Runner, and the answers say what each does to `ice`. */
function expectHippoOffer(s: GameState, ice: string): void {
  const choice = engineIdView(s, "runner").pendingChoice;
  expect(choice?.sourceId).toBe(HIPPO);
  expect(choice?.chooser).toBe("runner");
  expect(anyOrder(choice?.options.map((o) => o.label))).toEqual(
    anyOrder([`Remove Hippo from the game to trash ${ice}`, "Decline"]),
  );
}

/** Hippo asks nothing, and it and `ice`, the ice on `server`, stay in play. */
function expectNoOffer(s: GameState, server: "hq" | "rd", ice: string[]) {
  expect(hippoAsks(s), "Hippo asks the Runner").toBe(false);
  expect(s.pendingChoice).toBeNull();
  expect(s.runner.installed).toContain(HIPPO);
  expect(s.servers[server].ice).toEqual(ice);
}

/** At the encounter with Konjin, the bids differ and the Corp chooses `ice`, which is encountered. */
function forcedEncounter(s: GameState, ice: string, title: string): GameState {
  s = walk(s, (x) => !!x.psi);
  s = act(s, { type: "psi_runner_bid", amount: 0 });
  s = act(s, { type: "psi_corp_bid", amount: 1 });
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(s.pendingChoice?.sourceId).toBe(KONJIN);
  s = act(s, optionFor(s, `Runner encounters ${title}`));
  s = walk(s, (x) => x.run?.encounter?.iceId === ice && !x.pendingChoice);
  expect(s.run?.attackedServerId).toBe("hq");
  return s;
}

describe("Hippo and an encounter Konjin forces (card text and ruling; CR 9.3.2b, 6.5.7a)", () => {
  /**
   * Konjin alone protects HQ and Ice Wall alone protects R&D. The Runner has
   * Hippo and Corroder and is at the first action of their second turn; Ice
   * Wall was rezzed, and not broken, in a run on R&D the turn before.
   */
  function board(): GameState {
    let s = newGame({
      hq: ["konjin", "ice-wall"],
      grip: ["hippo", "corroder"],
    });
    // Credits for the rezzes, bids and breaks: not what is under test.
    s.corp.credits = 30;
    s = corpInstall(s, KONJIN, { ice: "hq" });
    s = corpInstall(s, ICE_WALL, { ice: "rd" });
    s = endTurn(s);
    s.runner.credits = 30;
    s = runnerInstall(s, HIPPO);
    s = runnerInstall(s, CORRODER);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: [ICE_WALL] });
    s = toRunnerAction(toCorpAction(s));
    expect(s.cards[ICE_WALL]!.rezzed).toBe(true);
    expect(s.runner.clicks).toBe(4);
    return s;
  }

  /** A run on HQ, where Konjin forces an encounter with R&D's Ice Wall and the Runner fully breaks it. */
  function brokenOffServer(): GameState {
    let s = startRun(board(), "hq", "encounter_ice", 0, { rez: [KONJIN] });
    s = forcedEncounter(s, ICE_WALL, "Ice Wall");
    return fullyBreak(s, CORRODER);
  }

  it("fully breaking R&D's outermost ice during a run on HQ offers nothing: it does not protect the attacked server (ruling 2024-07-19)", () => {
    expectNoOffer(brokenOffServer(), "rd", [ICE_WALL]);
  });

  it("that break is not the turn's first time either: back in Konjin's encounter, HQ's outermost ice has no subroutines, so the Runner fully breaks it and Hippo is offered for it (CR 9.3.2b, 6.5.7c, 6.5.9a)", () => {
    let s = walk(brokenOffServer(), hippoAsks);
    expect(s.run?.encounter?.iceId).toBe(KONJIN);
    expectHippoOffer(s, "Konjin");
    s = act(s, optionFor(s, "Remove Hippo from the game to trash Konjin"));
    expect(s.corp.discardPile).toContain(KONJIN);
    expect(s.servers.rd.ice).toEqual([ICE_WALL]);
    expect(s.cards[HIPPO]!.zone).toBe("removed-from-game");
  });

  it("declined for Konjin, Hippo asks nothing more that turn: Ice Wall fully broken in a run on R&D is the second time (CR 9.3.2b)", () => {
    let s = walk(brokenOffServer(), hippoAsks);
    s = toRunnerAction(act(s, optionFor(s, "Decline")));
    s = startRun(s, "rd", "encounter_ice", 0);
    expectNoOffer(fullyBreak(s, CORRODER), "rd", [ICE_WALL]);
  });

  it("control: the same Ice Wall fully broken in a run on R&D, without the run on HQ before it, is offered", () => {
    const s = startRun(board(), "rd", "encounter_ice", 0);
    expectHippoOffer(fullyBreak(s, CORRODER), "Ice Wall");
  });

  it("control: when Konjin forces a second encounter with HQ's own outermost ice, not broken before, fully breaking it is offered (ruling 2024-07-19)", () => {
    let s = newGame({
      hq: ["konjin", "pop-up-window"],
      grip: ["hippo", "gordian-blade"],
    });
    s.corp.credits = 30;
    s = corpInstall(s, KONJIN, { ice: "hq" });
    s = corpInstall(s, POP_UP, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30;
    s = runnerInstall(s, HIPPO);
    s = runnerInstall(s, GORDIAN);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [POP_UP] });
    // The Runner breaks nothing and pays 1 credit for Pop-up Window's
    // subroutine, so the run goes on to Konjin.
    s = passRun(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options.find((o) => /pay/i.test(o.label))!.id,
    });
    s = walk(s, (x) => !!x.psi, { rez: [KONJIN] });
    s = forcedEncounter(s, POP_UP, "Pop-up Window");
    expectHippoOffer(fullyBreak(s, GORDIAN), "Pop-up Window");
  });
});

describe("Hippo installed after the turn's first full break of an outermost ice (card text; CR 9.3.2b)", () => {
  /** Ice Wall protects HQ; the Runner has Corroder installed, Hippo in the grip, and 3 clicks. */
  function board(): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["hippo", "corroder"] });
    s.corp.credits = 30;
    s = corpInstall(s, ICE_WALL, { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 30;
    s = runnerInstall(s, CORRODER);
    expect(s.runner.clicks).toBe(3);
    return s;
  }
  const runHq = (s: GameState): GameState =>
    startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });

  /** Fully broken with no Hippo installed, then Hippo installed, then fully broken again that turn. */
  function brokenBeforeAndAfter(): GameState {
    let s = toRunnerAction(fullyBreak(runHq(board()), CORRODER));
    s = runnerInstall(s, HIPPO);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(1);
    return fullyBreak(runHq(s), CORRODER);
  }

  it("the second full break of the turn offers nothing: the first was made before Hippo was installed, and was still the first", () => {
    expectNoOffer(brokenBeforeAndAfter(), "hq", [ICE_WALL]);
  });

  it("the next turn's first full break is offered", () => {
    let s = brokenBeforeAndAfter();
    // Asking here is the bug the test above states; say no and go on.
    if (hippoAsks(s)) s = act(s, optionFor(s, "Decline"));
    s = toRunnerAction(toCorpAction(s));
    expectHippoOffer(fullyBreak(runHq(s), CORRODER), "Ice Wall");
  });

  it("control: a first run that met Ice Wall without breaking it does not count, so the full break after Hippo's install is offered", () => {
    let s = toRunnerAction(runHq(board()));
    s = toRunnerAction(runnerInstall(s, HIPPO));
    expect(s.runner.clicks).toBe(1);
    expectHippoOffer(fullyBreak(runHq(s), CORRODER), "Ice Wall");
  });
});

describe("Hippo and a full break by a card that is not an icebreaker (CR 6.5.7a)", () => {
  it("Quetzal's own ability breaking Ice Wall's one subroutine fully breaks it, so Hippo is offered", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["hippo"],
      runnerIdentity: "quetzal-free-spirit",
    });
    s.corp.credits = 30;
    s = endTurn(corpInstall(s, ICE_WALL, { ice: "hq" }));
    s.runner.credits = 30;
    s = runnerInstall(s, HIPPO);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [ICE_WALL] });
    s = takeListed(s, {
      type: "use_paid_ability",
      cardId: s.runner.identityId!,
      abilityId: "quetzal-break",
    }).state;
    expectHippoOffer(s, "Ice Wall");
  });
});
