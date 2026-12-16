/**
 * TL-rulings batch a, items 6 and 7: what each seat sees when Credit Crash
 * trashes an accessed card from R&D or HQ, and when Aeneas Informant
 * reveals one.
 *
 * CR 7.1.2: "While the Runner is accessing a card, the Runner is allowed to
 * look at that card ... While the Runner is accessing a card, the Corp is
 * allowed to look at it as well, except when the card is being accessed
 * from R&D."
 * CR 4.4.6b: "If a Corp card is visible to the Runner when it is trashed or
 * discarded, it is put in Archives faceup." CR 4.4.6c: "The faceup cards in
 * Archives are open information."
 * CR 10.2.2a: hidden information includes "cards in HQ or R&D"; a spectator
 * sees open information only (CR 10.2.3a; `Viewer` in
 * src/state/types/publicView.ts).
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 1.21.6: a revealed card
 * "remains visible to the relevant player(s) until the entire ability is
 * finished resolving or the card moves to a different location."
 *
 * Credit Crash: "Make a run. Trash the first non-agenda card you access
 * during this run at no cost. The Corp can spend credits equal to the rez
 * or play cost of the accessed card to prevent this trash."
 * Aeneas Informant: "Whenever you access a card with a trash cost not in
 * Archives and do not trash it, you may reveal it and gain 1[credit]."
 * Hedge Fund: operation, play cost 5. PAD Campaign: asset, trash cost 4.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  newGame,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { accessFromHq } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { snapshot, expectStateDelta } from "../../effects/kind-coverage.js";

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** Whether `viewer`'s view names `defId`'s card by id or by `title`. */
function viewNames(
  s: GameState,
  viewer: "corp" | "runner" | "spectator",
  defId: string,
  title: string,
): boolean {
  const text = JSON.stringify(engineIdView(s, viewer));
  return text.includes(defId) || text.includes(title);
}

/**
 * Pass every window and answer the one-option breach question until the
 * Runner is at the breach's access step. Throws when another choice opens.
 */
function walkToAccess(s: GameState): GameState {
  for (let i = 0; i < 40 && s.timingKey !== "breach.awaitAccess"; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      if (choice.options.length !== 1 || choice.options[0]!.id !== "breach") {
        throw new Error(
          `a choice opened: ${choice.options.map((o) => o.id).join(", ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId: "breach" });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

/**
 * On the Runner's first turn, play Credit Crash on `server` and access its
 * first card: the top of R&D (dealt second, the first is the Corp's draw),
 * or Hedge Fund from HQ.
 */
function creditCrashOn(server: ServerId): GameState {
  let s = newGame(
    server === "rd"
      ? { rd: ["beanstalk-royalties", "hedge-fund"], grip: ["credit-crash"] }
      : { hq: ["hedge-fund"], grip: ["credit-crash"] },
  );
  s = toRunnerAction(s);
  s = act(s, {
    type: "play_event",
    cardId: "credit-crash-1",
    serverId: server,
  });
  s = walkToAccess(s);
  s =
    server === "rd"
      ? step(s, { type: "access_card", cardId: "hedge-fund-1" })
      : accessFromHq(s, "hedge-fund-1");
  expect(s.pendingChoice?.sourceId).toBe("credit-crash-1");
  expect(s.pendingChoice?.chooser).toBe("corp");
  return s;
}

/** Finish the access and the run, passing every window. */
function finishRun(s: GameState): GameState {
  for (let i = 0; i < 20 && s.run; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = step(s, next);
  }
  return s;
}

describe("Credit Crash from R&D and HQ: what each seat sees (CR 7.1.2, 4.4.6b, 10.2.2a)", () => {
  it("from R&D: the Runner's view names the accessed Hedge Fund; the Corp's and the spectator's do not (CR 7.1.2, 10.2.2a)", () => {
    const s = creditCrashOn("rd");
    expect(engineIdView(s, "runner").run?.accessingCardId).toBe("hedge-fund-1");
    expect(viewNames(s, "corp", "hedge-fund", "Hedge Fund")).toBe(false);
    expect(viewNames(s, "spectator", "hedge-fund", "Hedge Fund")).toBe(false);
  });

  it("from R&D, the Corp declines to pay 5: Hedge Fund is trashed faceup, in Archives for every seat (CR 4.4.6b, 4.4.6c)", () => {
    let s = creditCrashOn("rd");
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "unless-instruction" });
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(engineIdView(s, "spectator").self.discardPile).toContain(
      "hedge-fund-1",
    );
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
      "hedge-fund-1",
    );
  });

  it("from R&D, the Corp pays 5: Hedge Fund stays on top of R&D, and after the run neither the Corp's nor the spectator's view names it (CR 7.1.2, 10.2.2a)", () => {
    let s = creditCrashOn("rd");
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "unless-pay" });
    expectStateDelta(before, s, { "corp.credits": -5 });
    s = finishRun(s);
    expect(s.corp.deck[0]).toBe("hedge-fund-1");
    expect(viewNames(s, "corp", "hedge-fund", "Hedge Fund")).toBe(false);
    expect(viewNames(s, "spectator", "hedge-fund", "Hedge Fund")).toBe(false);
  });

  it("from HQ: the Runner's view names the accessed Hedge Fund (CR 7.1.2)", () => {
    const s = creditCrashOn("hq");
    expect(engineIdView(s, "runner").run?.accessingCardId).toBe("hedge-fund-1");
  });

  it("from HQ, the Corp declines to pay 5: Hedge Fund is trashed faceup, in Archives for every seat (CR 4.4.6b, 4.4.6c)", () => {
    let s = creditCrashOn("hq");
    s = step(s, { type: "choose_option", optionId: "unless-instruction" });
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    expect(engineIdView(s, "spectator").self.discardPile).toContain(
      "hedge-fund-1",
    );
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
      "hedge-fund-1",
    );
  });

  it("from HQ, the Corp pays 5: Hedge Fund stays in HQ, and after the run the spectator's view does not name it (CR 10.2.2a)", () => {
    let s = creditCrashOn("hq");
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "unless-pay" });
    expectStateDelta(before, s, { "corp.credits": -5 });
    s = finishRun(s);
    expect(s.corp.hand).toContain("hedge-fund-1");
    expect(viewNames(s, "spectator", "hedge-fund", "Hedge Fund")).toBe(false);
  });
});

/**
 * Aeneas Informant installed (two with `two`); the Runner runs HQ, accesses
 * PAD Campaign, does not trash it, and finishes the access: Aeneas
 * Informant's "you may reveal it" choice is open.
 */
function aeneasChoice(two: boolean): GameState {
  let s = newGame({
    hq: ["pad-campaign"],
    grip: ["aeneas-informant", "aeneas-informant"],
  });
  s = toRunnerAction(s);
  s = runnerInstall(s, "aeneas-informant-1");
  if (two) s = runnerInstall(s, "aeneas-informant-2");
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = walkToAccess(s);
  s = accessFromHq(s, "pad-campaign-1");
  s = step(s, { type: "finish_access" });
  expect(s.pendingChoice?.chooser).toBe("runner");
  return s;
}

const padReveals = (s: GameState, viewer: "corp" | "spectator") =>
  engineIdView(s, viewer).reveals.filter((r) =>
    r.cards.some((c) => c.defId === "pad-campaign"),
  ).length;

describe("Aeneas Informant's reveal: what the Corp and the spectator see (CR 1.21.3, 1.21.6)", () => {
  it("before the Runner chooses, no reveal of PAD Campaign is listed; after they reveal it, the Corp's and the spectator's views list one, and the Runner gains 1 credit (CR 1.21.3)", () => {
    let s = aeneasChoice(false);
    expect(padReveals(s, "corp")).toBe(0);
    expect(padReveals(s, "spectator")).toBe(0);
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "accept" });
    expectStateDelta(before, s, { "runner.credits": 1 });
    expect(padReveals(s, "corp")).toBe(1);
    expect(padReveals(s, "spectator")).toBe(1);
  });

  it("two Aeneas Informants: after the first reveals PAD Campaign, the second's choice shows the Corp and the spectator one reveal, not two; declining it adds none (CR 1.21.3, 1.21.6)", () => {
    let s = aeneasChoice(true);
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "accept" });
    // The second Aeneas Informant's choice is open now.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice?.options.map((o) => o.id)).toContain("decline");
    expect(padReveals(s, "corp")).toBe(1);
    expect(padReveals(s, "spectator")).toBe(1);
    s = step(s, { type: "choose_option", optionId: "decline" });
    expectStateDelta(before, s, { "runner.credits": 1 });
    expect(padReveals(s, "corp")).toBe(1);
    expect(padReveals(s, "spectator")).toBe(1);
  });

  it("two Aeneas Informants: revealing with both lists two reveals and gains 2 credits (CR 1.21.3)", () => {
    let s = aeneasChoice(true);
    const before = snapshot(s);
    s = step(s, { type: "choose_option", optionId: "accept" });
    s = step(s, { type: "choose_option", optionId: "accept" });
    expectStateDelta(before, s, { "runner.credits": 2 });
    expect(padReveals(s, "corp")).toBe(2);
    expect(padReveals(s, "spectator")).toBe(2);
  });
});
