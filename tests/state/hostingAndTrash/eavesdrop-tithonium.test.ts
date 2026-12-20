/**
 * Eavesdrop, a condition counter, may be hosted on Tithonium, which
 * "cannot host cards" (CR 1.9.5j, 1.13.6d, 3.5.1a, 10.3.1e, 10.2.2a).
 *
 * Eavesdrop: "Install Eavesdrop on a piece of ice as a hosted condition
 * counter with the text 'Whenever the Runner encounters host ice,
 * Trace[3]. If successful, give the Runner 1 tag.'" Tithonium: "Tithonium
 * cannot host cards."
 *
 * CR 1.9.5j: "Condition counters are counters that have rules text. Their
 * abilities are active as long as they are hosted on a card." CR 1.13.6d:
 * "Some operations and events convert themselves into condition counters
 * and install themselves hosted onto other cards." CR 3.5.1a: condition
 * operations "convert themselves into condition counters and install
 * themselves." A counter is not a card, so Tithonium's restriction on
 * hosting cards does not stop it, rezzed or not.
 *
 * CR 10.3.1e: "If any objects ... are installed or hosted in an illegal
 * location, an appropriate set of those objects are trashed." Its example:
 * a Chisel hosted on an unrezzed ice that is rezzed and revealed as
 * Tithonium is trashed. That is the contrast: a card hosted on Tithonium is
 * trashed once Tithonium is rezzed; Eavesdrop, a counter, stays.
 *
 * CR 10.2.2a: cards facedown in play are hidden information. While
 * Tithonium is unrezzed, nothing the Runner sees of Eavesdrop's resolution
 * may tell it apart from another unrezzed ice.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";

/** Answer the Corp's open choice of host with the option naming `iceId`. */
function chooseHost(s: GameState, iceId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(iceId));
  if (!option) {
    throw new Error(
      `no host option naming ${iceId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/**
 * Turn 1: the Corp installs `ice` (dealt as `hq-ice`) protecting HQ and
 * plays Eavesdrop, choosing it. Returns the state with the host choice
 * still open and after it is made.
 */
function eavesdropOnUnrezzed(ice: string): {
  choosing: GameState;
  hosted: GameState;
} {
  let s = newGame({ hq: ["eavesdrop"] });
  putCard(s, ice, "corp:hq", { id: "hq-ice" });
  // Enough to rez Tithonium (9) later; how the Corp got it is not under test.
  s.corp.credits = 20;
  s = corpInstall(s, "hq-ice", { ice: "hq" });
  const choosing = play(s, "eavesdrop-1");
  return { choosing, hosted: chooseHost(choosing, "hq-ice") };
}

describe("Eavesdrop is hosted on Tithonium as a condition counter (CR 1.9.5j, 1.13.6d, 3.5.1a)", () => {
  it("the Corp plays Eavesdrop on an unrezzed Tithonium and it is hosted there (CR 1.9.5j, 3.5.1a)", () => {
    const { hosted } = eavesdropOnUnrezzed("tithonium");
    expect(hosted.cards["eavesdrop-1"]!.zone).toBe("hosted:hq-ice");
    expect(hosted.corp.discardPile).not.toContain("eavesdrop-1");
  });

  it("control: the Corp plays Eavesdrop on an unrezzed Wall of Static and it is hosted there (CR 1.13.6d)", () => {
    const { hosted } = eavesdropOnUnrezzed("wall-of-static");
    expect(hosted.cards["eavesdrop-1"]!.zone).toBe("hosted:hq-ice");
    expect(hosted.corp.discardPile).not.toContain("eavesdrop-1");
  });

  it("the Corp plays Eavesdrop on a rezzed Tithonium and it is hosted there (CR 1.9.5j, 3.5.1a)", () => {
    let s = newGame({ hq: ["tithonium", "eavesdrop"] });
    // Enough to rez Tithonium (9); how the Corp got it is not under test.
    s.corp.credits = 20;
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s = endTurn(s);
    // The Runner runs HQ and the Corp rezzes Tithonium on approach.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tithonium-1"] });
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    s = toCorpAction(passRun(s));
    s = chooseHost(play(s, "eavesdrop-1"), "tithonium-1");
    expect(s.cards["eavesdrop-1"]!.zone).toBe("hosted:tithonium-1");
    expect(s.corp.discardPile).not.toContain("eavesdrop-1");
  });
});

describe("rezzing Tithonium: the checkpoint trashes a hosted card, not a hosted condition counter (CR 10.3.1e)", () => {
  it("Eavesdrop hosted on an unrezzed Tithonium stays hosted after Tithonium is rezzed and a checkpoint passes (CR 10.3.1e, 1.9.5j)", () => {
    let s = eavesdropOnUnrezzed("tithonium").hosted;
    s = endTurn(s);
    // The Runner runs HQ, the Corp rezzes Tithonium on approach, and the
    // run goes on to the encounter: checkpoints pass on the way.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hq-ice"] });
    expect(s.cards["hq-ice"]!.rezzed).toBe(true);
    expect(s.cards["eavesdrop-1"]!.zone).toBe("hosted:hq-ice");
    expect(s.corp.discardPile).not.toContain("eavesdrop-1");
  });

  it("control: Chisel hosted on an unrezzed Tithonium is trashed once Tithonium is rezzed (CR 10.3.1e)", () => {
    let s = newGame({ hq: ["tithonium"], grip: ["chisel"] });
    // Enough to rez Tithonium (9); how the Corp got it is not under test.
    s.corp.credits = 20;
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s = endTurn(s);
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "tithonium-1" },
    });
    expect(s.cards["chisel-1"]!.hostId).toBe("tithonium-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tithonium-1"] });
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    expect(s.runner.discardPile).toContain("chisel-1");
  });
});

describe("Eavesdrop on an unrezzed ice: the Runner cannot tell Tithonium from another ice (CR 10.2.2a)", () => {
  it("the Runner's view while the Corp chooses the host and after Eavesdrop resolves is the same whether the unrezzed ice is Tithonium or Wall of Static (CR 10.2.2a)", () => {
    const tithonium = eavesdropOnUnrezzed("tithonium");
    const wall = eavesdropOnUnrezzed("wall-of-static");
    expect(getPublicView(tithonium.choosing, "runner")).toEqual(
      getPublicView(wall.choosing, "runner"),
    );
    expect(getPublicView(tithonium.hosted, "runner")).toEqual(
      getPublicView(wall.hosted, "runner"),
    );
    expect(
      JSON.stringify(getPublicView(tithonium.hosted, "runner")),
    ).not.toMatch(/tithonium/i);
  });

  it("a spectator's view is the same whether the unrezzed ice is Tithonium or Wall of Static (CR 10.2.2a)", () => {
    const tithonium = eavesdropOnUnrezzed("tithonium");
    const wall = eavesdropOnUnrezzed("wall-of-static");
    for (const at of ["choosing", "hosted"] as const) {
      expect(getPublicView(tithonium[at], "spectator")).toEqual(
        getPublicView(wall[at], "spectator"),
      );
    }
  });
});

describe("Oversight AI on Tithonium (CR 1.9.5j, 10.3.1e)", () => {
  // Oversight AI: "Rez a piece of ice, ignoring all costs, and install
  // Oversight AI on that ice as a hosted condition counter ..." It is a
  // counter, not a card, so a checkpoint after Tithonium is rezzed does
  // not trash it as hosted in an illegal location.
  it("the Corp plays Oversight AI on an unrezzed Tithonium: Tithonium is rezzed and Oversight AI stays hosted on it", () => {
    let s = newGame({ hq: ["tithonium", "oversight-ai"] });
    s = corpInstall(s, "tithonium-1", { ice: "hq" });
    s = play(s, "oversight-ai-1");
    s = chooseHost(s, "tithonium-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["tithonium-1"]!.rezzed).toBe(true);
    expect(s.cards["oversight-ai-1"]!.hostId).toBe("tithonium-1");
    expect(s.corp.discardPile).not.toContain("oversight-ai-1");
  });
});
