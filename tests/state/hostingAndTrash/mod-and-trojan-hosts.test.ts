/**
 * TL-backfill-6: Runner cards whose printed text sets their host. Written
 * from the CR and the printed text only.
 *
 * - The Personal Touch: "Install The Personal Touch only on an icebreaker.
 *   Host icebreaker has +1 strength."
 * - Adjusted Matrix: "Install only on an icebreaker. Host icebreaker gains AI
 *   and 'Interface → Lose [click]: Break 1 subroutine.'"
 * - Dedicated Processor: "Install Dedicated Processor on a non-AI icebreaker.
 *   Host icebreaker gains '2[credit]: +4 strength.'"
 * - Hush: "Install only on a piece of ice. Host ice cannot gain abilities and
 *   loses all abilities except its printed subroutines. [click]: Host this
 *   program on another installed piece of ice."
 * - Rejig: "As an additional cost to play this event, add 1 installed program
 *   or piece of hardware to your grip. Install 1 program or piece of hardware
 *   from your grip, paying X[credit] less. X is equal to the printed install
 *   cost of the card you added to your grip."
 * - Corroder (strength 2): "Interface → 1[credit]: Break 1 barrier
 *   subroutine." Wall of Static: barrier, strength 3.
 * - CR 8.5.16b: "Choose and declare the install destination appropriate to
 *   the card that will be installed, including any host relationships, if
 *   applicable."
 * - CR 1.13.6c: "If a card has an ability stipulating that it can only be
 *   installed hosted onto another card, then during the installation process
 *   a player that wishes to install that card must choose a valid destination
 *   matching the description provided. If no such destination exists before
 *   the installation process begins, the card cannot be installed."
 * - CR 1.13.12: "If the hosted object is subsequently moved to another zone
 *   or hosted on a different card, the hosting relationship ends."
 * - CR 1.13.13: "If a host card changes zones ... all objects hosted on that
 *   card ... are trashed during the next checkpoint."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object."
 * - CR 3.9.5g: "The Runner can only use an interface ability on an icebreaker
 *   if the icebreaker has strength greater than or equal to the strength of
 *   the encountered ice."
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

const hostOn = (cardId: string, hostId: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "host_card", hostId },
});

/** The basic install actions listed for `cardId`. */
function installsOf(s: GameState, cardId: string) {
  return legalActions(s).filter(
    (a) => a.type === "basic_install" && a.cardId === cardId,
  );
}

/** The mods in the grip and the breakers named installed, at the Runner's action. */
function modBoard(breakers: readonly string[]): GameState {
  let s = toRunnerAction(
    newGame({
      grip: [
        "the-personal-touch",
        "adjusted-matrix",
        "dedicated-processor",
        "corroder",
        "crypsis",
      ],
    }),
  );
  // Credits to install: not under test.
  s.runner.credits = 30;
  for (const id of breakers) s = runnerInstall(s, id);
  return toRunnerAction(s);
}

describe("A mod that installs only on an icebreaker has its host chosen at install (CR 8.5.16b, 1.13.6c)", () => {
  it("with no icebreaker installed, The Personal Touch, Adjusted Matrix and Dedicated Processor cannot be installed", () => {
    const s = modBoard([]);
    for (const id of [
      "the-personal-touch-1",
      "adjusted-matrix-1",
      "dedicated-processor-1",
    ]) {
      expect(installsOf(s, id), id).toEqual([]);
      expect(
        applyAction(s, {
          type: "basic_install",
          cardId: id,
          destination: { kind: "installed" },
        }).ok,
        id,
      ).toBe(false);
    }
  });

  it("(control) with Corroder and Crypsis installed, The Personal Touch may be installed on either, and not without a host", () => {
    const s = modBoard(["corroder-1", "crypsis-1"]);
    expect(
      applyAction(s, hostOn("the-personal-touch-1", "corroder-1")).ok,
    ).toBe(true);
    expect(applyAction(s, hostOn("the-personal-touch-1", "crypsis-1")).ok).toBe(
      true,
    );
    expect(
      applyAction(s, {
        type: "basic_install",
        cardId: "the-personal-touch-1",
        destination: { kind: "installed" },
      }).ok,
    ).toBe(false);
  });

  it("Dedicated Processor cannot be installed on Crypsis, an AI icebreaker; it may be installed on Corroder", () => {
    const s = modBoard(["corroder-1", "crypsis-1"]);
    expect(
      applyAction(s, hostOn("dedicated-processor-1", "crypsis-1")).ok,
    ).toBe(false);
    expect(
      applyAction(s, hostOn("dedicated-processor-1", "corroder-1")).ok,
    ).toBe(true);
  });

  it("with only Crypsis installed, Dedicated Processor has no valid host and cannot be installed", () => {
    const s = modBoard(["crypsis-1"]);
    expect(installsOf(s, "dedicated-processor-1")).toEqual([]);
  });

  it("once Adjusted Matrix gives Corroder AI, Dedicated Processor cannot be installed on Corroder", () => {
    let s = modBoard(["corroder-1"]);
    expect(
      applyAction(s, hostOn("dedicated-processor-1", "corroder-1")).ok,
      "before Adjusted Matrix",
    ).toBe(true);
    s = toRunnerAction(act(s, hostOn("adjusted-matrix-1", "corroder-1")));
    expect(
      applyAction(s, hostOn("dedicated-processor-1", "corroder-1")).ok,
    ).toBe(false);
  });
});

/** Ice Wall protecting HQ and Enigma protecting R&D, both unrezzed; Hush hosted on Ice Wall. */
function hushBoard(): GameState {
  let s = newGame({
    hq: ["ice-wall", "enigma"],
    grip: ["hush", "rejig", "corroder"],
  });
  // Credits to install: not under test.
  s.corp.credits = 20;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  s = toRunnerAction(s);
  s.runner.credits = 30;
  return act(s, {
    type: "basic_install",
    cardId: "hush-1",
    destination: { kind: "host_ice", iceId: "ice-wall-1" },
  });
}

const hostedOn = (s: GameState, iceId: string) =>
  engineIdView(s, "runner")
    .servers.flatMap((x) => x.ice)
    .find((i) => i.id === iceId)!
    .hostedCards.map((c) => c.id);

describe("Hush added to the grip has no host, and its install rule applies again (CR 1.13.12, 1.13.6c)", () => {
  it("after Rejig adds Hush to the grip, Hush is in the grip and Ice Wall hosts nothing", () => {
    const s = play(hushBoard(), "rejig-1");
    expect(engineIdView(s, "runner").self.hand).toContain("hush-1");
    expect(hostedOn(s, "ice-wall-1")).toEqual([]);
  });

  it("Rejig's install of Hush from the grip offers only a piece of ice as its host, and either ice may be chosen", () => {
    let s = play(hushBoard(), "rejig-1");
    const hushOption = s.pendingChoice?.options.find((o) =>
      o.id.includes("hush-1"),
    );
    expect(hushOption, "Rejig offers Hush").toBeDefined();
    s = act(s, { type: "choose_option", optionId: hushOption!.id });
    // Each destination offered puts Hush on a piece of ice; Enigma is one.
    const outcomes = (s.pendingChoice?.options ?? []).map((o) => {
      const r = applyAction(s, { type: "choose_option", optionId: o.id });
      if (!r.ok) throw new Error(r.error);
      return r.state;
    });
    expect(outcomes.length).toBeGreaterThan(0);
    for (const x of outcomes) {
      const onIce = [
        ...hostedOn(x, "ice-wall-1"),
        ...hostedOn(x, "enigma-1"),
      ].filter((id) => id === "hush-1");
      expect(onIce).toEqual(["hush-1"]);
    }
    expect(
      outcomes.some((x) => hostedOn(x, "enigma-1").includes("hush-1")),
    ).toBe(true);
  });

  it("Hush left in the grip by Rejig cannot then be installed into the rig without a host", () => {
    let s = play(hushBoard(), "rejig-1");
    const other = s.pendingChoice?.options.find((o) =>
      o.id.includes("corroder-1"),
    );
    if (!other) throw new Error("Rejig offers no Corroder");
    s = act(s, { type: "choose_option", optionId: other.id });
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      // Trash no program first (CR 8.5.6c: "may").
      s = act(s, { type: "choose_option", optionId: "choose-cards-done" });
    }
    s = toRunnerAction(s);
    expect(engineIdView(s, "runner").self.hand).toContain("hush-1");
    expect(
      applyAction(s, {
        type: "basic_install",
        cardId: "hush-1",
        destination: { kind: "installed" },
      }).ok,
    ).toBe(false);
    expect(
      applyAction(s, {
        type: "basic_install",
        cardId: "hush-1",
        destination: { kind: "host_ice", iceId: "enigma-1" },
      }).ok,
      "(control) on a piece of ice",
    ).toBe(true);
  });
});

/**
 * Wall of Static protecting HQ, Corroder with The Personal Touch on it, and
 * Rejig and Akamatsu Mem Chip in the grip, at the Runner's action.
 */
function touchBoard(): GameState {
  let s = newGame({
    hq: ["wall-of-static"],
    grip: ["corroder", "the-personal-touch", "rejig", "akamatsu-mem-chip"],
  });
  // Credits to rez and install: not under test.
  s.corp.credits = 20;
  s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 30;
  s = runnerInstall(s, "corroder-1");
  return act(s, hostOn("the-personal-touch-1", "corroder-1"));
}

/** Rejig, adding `toGrip` to the grip and installing `install` from it. */
function rejig(s: GameState, toGrip: string, install: string): GameState {
  s = play(s, "rejig-1");
  for (const part of [toGrip, install]) {
    const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
    if (!option) throw new Error(`Rejig offers no ${part}`);
    s = act(s, { type: "choose_option", optionId: option.id });
  }
  return s;
}

const corroderBreaks = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
  );

describe("When an installed card moves to the grip, what it gave ends and what it hosted is trashed (CR 1.12.1, 1.13.13)", () => {
  it("(control) with The Personal Touch on it, Corroder (2 + 1 strength) may break Wall of Static's subroutine without raising its strength", () => {
    const s = startRun(touchBoard(), "hq", "encounter_ice", 0, {
      rez: ["wall-of-static-1"],
    });
    expect(corroderBreaks(s)).toBe(true);
  });

  it("after Rejig adds The Personal Touch to the grip, Corroder's +1 strength is gone: it cannot break Wall of Static without raising its strength", () => {
    let s = rejig(touchBoard(), "the-personal-touch-1", "akamatsu-mem-chip-1");
    expect(engineIdView(s, "runner").self.hand).toContain(
      "the-personal-touch-1",
    );
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] });
    expect(corroderBreaks(s)).toBe(false);
  });

  it("after Rejig adds Corroder to the grip, The Personal Touch on it is trashed, and Corroder installed again by Rejig is a new card without it", () => {
    const s = rejig(touchBoard(), "corroder-1", "corroder-1");
    const view = engineIdView(s, "runner");
    expect(view.self.discardPile).toContain("the-personal-touch-1");
    expect(view.self.installed).not.toContain("the-personal-touch-1");
    expect(view.self.installed).toContain("corroder-1");
    // X is Corroder's printed install cost, 2: the reinstall costs 0.
    expect(view.self.credits).toBe(30 - 2 - 2);
  });
});
