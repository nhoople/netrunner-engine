/**
 * Programs that host themselves on ice: which ice is offered, what the move
 * costs, and what follows. Written from the CR and the printed text alone.
 *
 * - Knight: "[click]: Host this program on a piece of ice that is not hosting
 *   a Caïssa program. If this program is hosted on ice, its [click] ability
 *   cannot be used to host it on the next inward or outward piece of ice."
 * - Rook: "... If this program is hosted on ice, its [click] ability can only
 *   be used to host it on ice protecting the same server or in the same
 *   position as its current host ice. (Count positions from the innermost
 *   ice.)"
 * - Bishop: "Host ice gets -2 strength. ... If this program is hosted on ice
 *   protecting a central server, ... only ... ice protecting a remote server.
 *   If ... a remote server, ... only ... a central server."
 * - Pawn: "[click]: Host this program on the outermost piece of ice protecting
 *   a central server. Whenever you make a successful run while this program is
 *   hosted on a piece of ice, host it on the next inward piece of ice. If you
 *   cannot, trash this program and install 1 other Caïssa program from your
 *   grip or heap, ignoring all costs."
 * - Hush: "[click]: Host this program on another installed piece of ice."
 * - Ika: "2[credit]: Host this program on a piece of ice."
 * - CR 1.13.12: moving to a new host ends the old relation; CR 1.15.2b: only
 *   valid targets may be chosen; CR 1.21.1, 10.2.2a: unrezzed ice is hidden
 *   from the Runner.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { pick } from "../../rulings/rulings-helpers.js";

const optionIds = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** The ice the open choice offers. */
const offeredIce = (s: GameState) =>
  anyOrder((optionIds(s) ?? []).map((id) => id.split(":")[1]!));

const hostOf = (s: GameState, id: string) => s.cards[id]!.hostId ?? null;

const use = (s: GameState, cardId: string, abilityId: string) =>
  act(toRunnerAction(s), { type: "use_paid_ability", cardId, abilityId });

const successfulRun = (s: GameState, serverId: "hq" | "rd" | "archives") =>
  passRun(act(toRunnerAction(s), { type: "basic_run", serverId }));

/**
 * Unrezzed ice, innermost first: Ice Wall, Enigma and Vanilla protect HQ,
 * Wall of Static and Quandary R&D, Neural Katana and Tithonium a remote.
 */
const ICE = {
  hq: ["ice-wall", "enigma", "vanilla"],
  rd: ["wall-of-static", "quandary"],
  remote: ["neural-katana", "tithonium"],
};

function board(grip: readonly string[], install: readonly string[]): GameState {
  let s = newGame({ hq: [...ICE.hq, ...ICE.rd, ...ICE.remote], grip });
  s.corp.credits = 50; // installs, not under test
  s.corp.clicks = 12;
  for (const id of ICE.hq) s = corpInstall(s, `${id}-1`, { ice: "hq" });
  for (const id of ICE.rd) s = corpInstall(s, `${id}-1`, { ice: "rd" });
  s = corpInstall(s, "corp-asset-1", "new");
  const remote = serverOf(s, "corp-asset-1");
  for (const id of ICE.remote) s = corpInstall(s, `${id}-1`, { ice: remote });
  s = toRunnerAction(s);
  s.runner.credits = 50; // installs and moves, not under test
  s.runner.clicks = 12;
  for (const id of install) s = runnerInstall(s, `${id}-1`);
  return toRunnerAction(s);
}

const ALL = [...ICE.hq, ...ICE.rd, ...ICE.remote].map((id) => `${id}-1`);
const without = (...ids: string[]) =>
  anyOrder(ALL.filter((id) => !ids.includes(id)));

describe("Knight", () => {
  it("from the rig may go to any ice that hosts no Caïssa program, and the Runner is told no unrezzed ice's name (CR 1.15.2b, 1.21.1, 10.2.2a)", () => {
    let s = board(["knight", "bishop"], ["knight", "bishop"]);
    s = pick(use(s, "bishop-1", "bishop-host"), "enigma-1");
    s = use(s, "knight-1", "knight-host");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offeredIce(s)).toEqual(without("enigma-1"));
    const labels = s.pendingChoice!.options.map((o) => o.label).join(" | ");
    expect(labels).not.toMatch(
      /Ice Wall|Enigma|Vanilla|Wall of Static|Quandary|Neural Katana|Tithonium/,
    );
  });

  it("on the middle ice of HQ is offered neither neighbor, and all ice of other servers (CR 1.15.2b)", () => {
    let s = board(["knight"], ["knight"]);
    s = pick(use(s, "knight-1", "knight-host"), "enigma-1");
    s = use(s, "knight-1", "knight-host");
    expect(offeredIce(s)).toEqual(
      without("enigma-1", "ice-wall-1", "vanilla-1"),
    );
  });

  it("on the outermost ice of HQ is offered the innermost, two steps away, but not the next inward (CR 1.15.2b)", () => {
    let s = board(["knight"], ["knight"]);
    s = pick(use(s, "knight-1", "knight-host"), "vanilla-1");
    s = use(s, "knight-1", "knight-host");
    expect(offeredIce(s)).toEqual(without("vanilla-1", "enigma-1"));
    const before = snapshot(s);
    s = pick(s, "ice-wall-1");
    expectStateDelta(before, s, {
      "cards.knight-1.hostId": { from: "vanilla-1", to: "ice-wall-1" },
    });
  });

  it("moving costs a click and no credits, and it leaves its old host (CR 1.13.12)", () => {
    let s = board(["knight"], ["knight"]);
    s = toRunnerAction(pick(use(s, "knight-1", "knight-host"), "ice-wall-1"));
    const before = snapshot(s);
    s = pick(use(s, "knight-1", "knight-host"), "quandary-1");
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "cards.knight-1.hostId": { from: "ice-wall-1", to: "quandary-1" },
    });
    expect(s.runner.credits).toBe(before.runner.credits);
    const hosting = engineIdView(s, "corp").servers.flatMap((x) =>
      x.ice.filter((i) => i.hostedCards.length > 0).map((i) => i.id),
    );
    expect(hosting).toEqual(["quandary-1"]);
  });
});

describe("Rook", () => {
  it("hosted on ice may go to any ice of the same server or to the same position on another, counted from the innermost (CR 1.2.1, 1.15.2b)", () => {
    let s = board(["rook"], ["rook"]);
    s = use(s, "rook-1", "rook-host");
    expect(offeredIce(s)).toEqual(without());
    s = pick(s, "enigma-1");
    // Enigma is second from the innermost of three; Quandary and Tithonium
    // are second from the innermost, and also the outermost, of two.
    s = use(s, "rook-1", "rook-host");
    expect(offeredIce(s)).toEqual(
      anyOrder(["ice-wall-1", "vanilla-1", "quandary-1", "tithonium-1"]),
    );
  });

  it("on the third ice of HQ, a position no other server has, stays on HQ (CR 1.15.2b)", () => {
    let s = board(["rook"], ["rook"]);
    s = pick(use(s, "rook-1", "rook-host"), "vanilla-1");
    s = use(s, "rook-1", "rook-host");
    expect(offeredIce(s)).toEqual(anyOrder(["ice-wall-1", "enigma-1"]));
  });

  it("is not offered ice on its server that hosts another Caïssa program (CR 1.15.2b)", () => {
    let s = board(["rook", "knight"], ["rook", "knight"]);
    s = pick(use(s, "knight-1", "knight-host"), "ice-wall-1");
    s = pick(use(s, "rook-1", "rook-host"), "vanilla-1");
    s = use(s, "rook-1", "rook-host");
    if (s.pendingChoice) {
      expect(offeredIce(s)).toEqual(["enigma-1"]);
      s = pick(s, "enigma-1");
    }
    expect(hostOf(s, "rook-1")).toBe("enigma-1");
    expect(hostOf(s, "knight-1")).toBe("ice-wall-1");
  });
});

describe("Bishop", () => {
  it("moves from a central server only to a remote one, and from there only to a central one (CR 1.15.2b)", () => {
    let s = board(["bishop"], ["bishop"]);
    s = pick(use(s, "bishop-1", "bishop-host"), "ice-wall-1");
    s = use(s, "bishop-1", "bishop-host");
    expect(offeredIce(s)).toEqual(anyOrder(["neural-katana-1", "tithonium-1"]));
    s = pick(s, "tithonium-1");
    s = use(s, "bishop-1", "bishop-host");
    expect(offeredIce(s)).toEqual(without("neural-katana-1", "tithonium-1"));
  });

  it("on a central server with no iced remote has nowhere to go and stays where it is (CR 1.2.4)", () => {
    let s = newGame({ hq: ["ice-wall", "enigma"], grip: ["bishop"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = runnerInstall(toRunnerAction(s), "bishop-1");
    s = pick(use(s, "bishop-1", "bishop-host"), "ice-wall-1");
    s = toRunnerAction(s);
    s = use(s, "bishop-1", "bishop-host");
    expect(s.pendingChoice).toBeNull();
    expect(hostOf(s, "bishop-1")).toBe("ice-wall-1");
  });

  it("gives its host -2 strength, and the old host gets it back when Bishop moves (CR 1.13.12)", () => {
    const strength = (s: GameState) =>
      engineIdView(s, "runner")
        .servers.find((x) => x.id === "hq")!
        .ice.map((x) => x.strength);
    let s = newGame({ hq: ["wall-of-static", "ice-wall"], grip: ["bishop"] });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = corpInstall(s, "corp-asset-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "corp-asset-1") });
    s = runnerInstall(toRunnerAction(s), "bishop-1");
    s = passRun(
      startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] }),
    );
    expect(strength(s)).toEqual([3]);
    s = pick(use(s, "bishop-1", "bishop-host"), "wall-of-static-1");
    expect(strength(s)).toEqual([1]);
    s = use(s, "bishop-1", "bishop-host");
    if (s.pendingChoice) s = pick(s, "ice-wall-1");
    expect(hostOf(s, "bishop-1")).toBe("ice-wall-1");
    expect(strength(s)).toEqual([3]);
  });
});

describe("Pawn", () => {
  it("is offered the outermost ice of each iced central server only (CR 1.15.2b)", () => {
    let s = board(["pawn"], ["pawn"]);
    s = use(s, "pawn-1", "pawn-host");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offeredIce(s)).toEqual(anyOrder(["vanilla-1", "quandary-1"]));
  });

  it("with no ice protecting a central server stays in the rig (CR 1.2.4)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["pawn"] });
    s = corpInstall(s, "corp-asset-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "corp-asset-1") });
    s = runnerInstall(toRunnerAction(s), "pawn-1");
    s = use(s, "pawn-1", "pawn-host");
    expect(s.pendingChoice).toBeNull();
    expect(hostOf(s, "pawn-1")).toBeNull();
    expect(s.runner.installed).toContain("pawn-1");
  });

  it("moves one ice inward for each successful run on any server, onto ice that hosts another Caïssa program (CR 1.13.12)", () => {
    let s = board(["pawn", "knight"], ["pawn", "knight"]);
    s = pick(use(s, "knight-1", "knight-host"), "enigma-1");
    s = pick(use(s, "pawn-1", "pawn-host"), "vanilla-1");
    s = successfulRun(s, "archives");
    expect(hostOf(s, "pawn-1")).toBe("enigma-1");
    expect(hostOf(s, "knight-1")).toBe("enigma-1");
    s = successfulRun(s, "hq");
    expect(hostOf(s, "pawn-1")).toBe("ice-wall-1");
    expect(hostOf(s, "knight-1")).toBe("enigma-1");
  });

  it("another Caïssa program is not offered the ice that hosts Pawn (CR 1.15.2b)", () => {
    let s = board(["pawn", "knight"], ["pawn", "knight"]);
    s = pick(use(s, "pawn-1", "pawn-host"), "vanilla-1");
    s = use(s, "knight-1", "knight-host");
    expect(offeredIce(s)).toEqual(without("vanilla-1"));
  });

  /** Pawn on Ice Wall, the only ice protecting HQ. */
  function lastIce(grip: readonly string[], credits: number): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["pawn", ...grip] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = runnerInstall(toRunnerAction(s), "pawn-1");
    s = use(s, "pawn-1", "pawn-host");
    if (s.pendingChoice) s = pick(s, "ice-wall-1");
    expect(hostOf(s, "pawn-1")).toBe("ice-wall-1");
    s = toRunnerAction(s);
    s.runner.credits = credits; // too few to pay an install, by design
    return s;
  }

  it("past the innermost ice is trashed, and the Runner must install another Caïssa program free from the grip (CR 1.16.5c)", () => {
    let s = lastIce(["rook", "knight", "corroder"], 0);
    s = successfulRun(s, "archives");
    expect(s.runner.discardPile).toEqual(["pawn-1"]);
    expect(s.pendingChoice?.chooser).toBe("runner");
    // Not Corroder, not the Pawn just trashed, and no way to decline.
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["install:rook-1", "install:knight-1"]),
    );
    s = pick(s, "rook-1");
    expect(s.runner.credits).toBe(0);
    expect(s.cards["rook-1"]).toMatchObject({
      zone: "runner:installed",
      faceup: true,
    });
    expect(hostOf(s, "rook-1")).toBeNull();
    expect(s.runner.hand).toContain("knight-1");
    expect(s.runner.discardPile).toEqual(["pawn-1"]);
  });

  it("may bring the other Caïssa program from the heap (CR 1.15.2b, 1.16.5c)", () => {
    let s = lastIce(["knight", "corroder", "bishop"], 9);
    s = toRunnerAction(runnerInstall(s, "knight-1"));
    // Knight is trashed before Corroder's install (CR 8.5.6c).
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "installed" },
      trashFirst: true,
    });
    s = pick(s, "knight-1");
    if (s.pendingChoice) s = pick(s, "cost-card-done");
    expect(s.runner.discardPile).toEqual(["knight-1"]);
    const credits = s.runner.credits;
    s = successfulRun(s, "archives");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["install:bishop-1", "install:knight-1"]),
    );
    s = pick(s, "knight-1");
    // Trashing Corroder first may be offered (CR 8.5.6c): trash none.
    if (s.pendingChoice) s = pick(s, "done");
    expect(s.runner.installed).toContain("knight-1");
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.discardPile).toEqual(["pawn-1"]);
    expect(s.runner.hand).toContain("bishop-1");
  });

  it("with no other Caïssa program in the grip or heap is just trashed, and play goes on (CR 1.2.4)", () => {
    let s = lastIce(["corroder"], 0);
    const clicks = s.runner.clicks;
    s = successfulRun(s, "archives");
    // The question may be asked, since the grip is hidden, but names no card.
    if (s.pendingChoice) {
      expect(optionIds(s)).toEqual(["hidden-zone:none"]);
      s = pick(s, "none");
    }
    expect(s.runner.discardPile).toEqual(["pawn-1"]);
    expect(s.runner.hand).toContain("corroder-1");
    expect(s.runner.installed).toEqual([]);
    s = toRunnerAction(s);
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("stays put on an unsuccessful run (CR 6.7.4)", () => {
    let s = lastIce(["knight"], 0);
    // Ice Wall, unbroken, ends the run.
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    expect(s.pendingChoice).toBeNull();
    expect(hostOf(s, "pawn-1")).toBe("ice-wall-1");
  });
});

describe("Hush", () => {
  function hushOn(iceId: string): GameState {
    return toRunnerAction(
      act(board(["hush"], []), {
        type: "basic_install",
        cardId: "hush-1",
        destination: { kind: "host_ice", iceId },
      }),
    );
  }

  it("moves for a click and no credits to any other ice, never the one it is on (CR 1.13.12, 1.15.2b)", () => {
    let s = hushOn("enigma-1");
    expect(hostOf(s, "hush-1")).toBe("enigma-1");
    const before = snapshot(s);
    s = use(s, "hush-1", "hush-rehost");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(offeredIce(s)).toEqual(without("enigma-1"));
    s = pick(s, "tithonium-1");
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "cards.hush-1.hostId": { from: "enigma-1", to: "tithonium-1" },
    });
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("with no other ice installed stays on its host (CR 1.2.4)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["hush"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = act(toRunnerAction(s), {
      type: "basic_install",
      cardId: "hush-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = use(s, "hush-1", "hush-rehost");
    expect(s.pendingChoice).toBeNull();
    expect(hostOf(s, "hush-1")).toBe("ice-wall-1");
  });
});

describe("Ika", () => {
  /** Ika's ability has no click cost: it is used in the window after an action. */
  const move = (s: GameState) =>
    act(act(toRunnerAction(s), { type: "basic_gain_credit" }), {
      type: "use_paid_ability",
      cardId: "ika-1",
      abilityId: "ika-host",
    });

  it("moves for 2 credits and no click, from the rig to any ice and then to any other (CR 1.13.6c, 1.13.12)", () => {
    let s = board(["ika"], ["ika"]);
    const start = snapshot(s);
    s = move(s);
    expect(offeredIce(s)).toEqual(without());
    s = pick(s, "quandary-1");
    expectStateDelta(start, s, {
      // The basic action's credit and click, and Ika's 2 credits.
      "runner.credits": -1,
      "runner.clicks": -1,
      "cards.ika-1.hostId": { to: "quandary-1" },
    });
    s = move(s);
    expect(offeredIce(s)).toEqual(without("quandary-1"));
    s = pick(s, "neural-katana-1");
    expect(hostOf(s, "ika-1")).toBe("neural-katana-1");
  });
});
