/**
 * Hardware hosted on icebreakers: which icebreakers are offered, what the
 * host gains, and that it ends when the hardware moves or the host leaves.
 * Written from the CR and the printed text alone.
 *
 * - GAMEDRAGON Pro (hardware, 2): "When you install this hardware and when
 *   your turn begins, you may host this hardware on an installed non-AI
 *   icebreaker. Host icebreaker gets +1 strength. ..."
 * - Gebrselassie (hardware, 1): "[click]: Host this hardware on an installed
 *   non-AI icebreaker. ..."
 * - Adjusted Matrix (hardware, 5): "Install only on an icebreaker. Host
 *   icebreaker gains AI and "Interface -> Lose [click]: Break 1 subroutine.""
 * - Dedicated Processor (hardware, 2): "Install only on a non-AI icebreaker.
 *   Host icebreaker gains "2[credit]: +4 strength.""
 * - The Personal Touch (hardware, 2): "Install only on an icebreaker. Host
 *   icebreaker has +1 strength."
 * - Crypsis is an AI icebreaker; Corroder and Mimic are not AI.
 * - CR 1.15.2b: only valid targets may be chosen; CR 1.13.12, 1.13.13: a new
 *   host ends the old relation, and hosted cards are trashed with their host.
 */
import { describe, expect, it } from "vitest";
import { legalActions, type GameState } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive, must, pick } from "../../rulings/rulings-helpers.js";

const optionIds = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);
const hostOf = (s: GameState, id: string) => s.cards[id]!.hostId ?? null;

/** `install` cards of the grip installed; the Runner's next action. */
function rig(
  grip: readonly string[],
  install: readonly string[],
  hq: readonly string[] = [],
): GameState {
  let s = newGame({ grip, hq });
  for (const id of hq) s = corpInstall(s, `${id}-1`, { ice: "hq" });
  s = toRunnerAction(s);
  s.corp.credits = 20; // rezzes, not under test
  s.runner.credits = 50; // installs and breaks, not under test
  s.runner.clicks = 9;
  for (const id of install) s = runnerInstall(s, `${id}-1`);
  return s;
}

const onHost = (s: GameState, cardId: string, hostId: string) =>
  act(s, {
    type: "basic_install",
    cardId,
    destination: { kind: "host_card", hostId },
  });

const breakable = (s: GameState, breakerId: string) =>
  legalActions(s).flatMap((a) =>
    a.type === "break_subroutine" && a.breakerId === breakerId
      ? [a.subIndex]
      : [],
  );

describe("GAMEDRAGON Pro", () => {
  const DRAGON = "gamedragon-pro-1";
  const GRIP = ["gamedragon-pro", "corroder", "mimic", "crypsis"];

  it("when installed offers each installed non-AI icebreaker and a way to decline, not Crypsis (CR 1.15.2b)", () => {
    let s = rig(GRIP, ["corroder", "mimic", "crypsis"]);
    s = runnerInstall(s, DRAGON);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["corroder-1", "mimic-1", "decline"]),
    );
    const before = snapshot(s);
    s = pick(s, "mimic-1");
    expectStateDelta(before, s, {
      [`cards.${DRAGON}.hostId`]: { to: "mimic-1" },
    });
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("declined, stays in the rig on no host, and is offered again when the Runner's turn begins (CR 9.3.7c)", () => {
    let s = rig(GRIP, ["corroder"]);
    s = pick(runnerInstall(s, DRAGON), "decline");
    expect(hostOf(s, DRAGON)).toBeNull();
    expect(s.runner.installed).toContain(DRAGON);
    s = endTurn(s);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = drive(s, () => false);
    expect(s.activeSide).toBe("runner");
    expect(s.pendingChoice?.sourceId).toBe(DRAGON);
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["corroder-1", "decline"]));
    expect(hostOf(pick(s, "corroder-1"), DRAGON)).toBe("corroder-1");
  });

  it("with only an AI icebreaker installed is installed on no host, and play goes on (CR 1.2.4)", () => {
    let s = rig(GRIP, ["crypsis"]);
    const clicks = s.runner.clicks;
    s = runnerInstall(s, DRAGON);
    expect(s.pendingChoice).toBeNull();
    expect(hostOf(s, DRAGON)).toBeNull();
    expect(toRunnerAction(s).runner.clicks).toBe(clicks - 1);
  });

  it("does not offer Corroder once Adjusted Matrix has made it AI (CR 1.15.2b)", () => {
    let s = rig([...GRIP, "adjusted-matrix"], ["corroder", "mimic"]);
    s = onHost(s, "adjusted-matrix-1", "corroder-1");
    s = runnerInstall(s, DRAGON);
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["mimic-1", "decline"]));
  });

  it("gives its host +1 strength: Corroder breaks a strength 3 barrier only with it (CR 1.13.2)", () => {
    // Corroder has strength 2, Wall of Static strength 3.
    const encounter = (option: string) =>
      startRun(
        pick(
          runnerInstall(rig(GRIP, ["corroder"], ["wall-of-static"]), DRAGON),
          option,
        ),
        "hq",
        "encounter_ice",
        0,
        { rez: ["wall-of-static-1"] },
      );
    expect(breakable(encounter("corroder-1"), "corroder-1")).toEqual([0]);
    expect(breakable(encounter("decline"), "corroder-1")).toEqual([]);
  });
});

describe("Gebrselassie", () => {
  const G = "gebrselassie-1";
  const GRIP = ["gebrselassie", "corroder", "mimic", "crypsis"];
  const host = (s: GameState) =>
    act(toRunnerAction(s), {
      type: "use_paid_ability",
      cardId: G,
      abilityId: "gebrselassie-host",
    });

  it("is hosted for a click on a non-AI icebreaker of the Runner's choice (CR 1.15.2b)", () => {
    let s = toRunnerAction(
      rig(GRIP, ["gebrselassie", "corroder", "mimic", "crypsis"]),
    );
    expect(hostOf(s, G)).toBeNull();
    const before = snapshot(s);
    s = host(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    const offered = optionIds(s)!.join();
    expect(offered).toContain("corroder-1");
    expect(offered).toContain("mimic-1");
    expect(offered).not.toContain("crypsis-1");
    s = pick(s, "mimic-1");
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      [`cards.${G}.hostId`]: { to: "mimic-1" },
    });
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("with only an AI icebreaker installed is hosted on nothing (CR 1.2.4)", () => {
    const s = host(rig(GRIP, ["gebrselassie", "crypsis"]));
    expect(s.pendingChoice).toBeNull();
    expect(hostOf(s, G)).toBeNull();
    expect(s.runner.installed).toContain(G);
  });
});

describe("Adjusted Matrix", () => {
  /** Enigma encountered with Corroder and Mimic installed, Adjusted Matrix on Corroder or in the grip. */
  function encounter(installed: boolean): GameState {
    let s = rig(
      ["adjusted-matrix", "corroder", "mimic"],
      ["corroder", "mimic"],
      ["enigma"],
    );
    if (installed) s = onHost(s, "adjusted-matrix-1", "corroder-1");
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["enigma-1"] });
  }

  it("lets its host break a code gate subroutine for a click and no credits, and gives other icebreakers nothing (CR 1.13.2)", () => {
    // Enigma has strength 2, like Corroder and Mimic + 0.
    expect(breakable(encounter(false), "corroder-1")).toEqual([]);
    let s = encounter(true);
    expect(breakable(s, "mimic-1")).toEqual([]);
    const listed = legalActions(s).filter((a) =>
      JSON.stringify(a).includes("corroder-1"),
    );
    const breaks = listed.filter(
      (a) =>
        a.type === "break_subroutine" ||
        (a.type === "use_paid_ability" && !a.abilityId.includes("pump")),
    );
    expect(breaks.length).toBeGreaterThan(0);
    const before = snapshot(s);
    s = must(s, breaks[0]!);
    if (s.pendingChoice) s = pick(s, optionIds(s)![0]!);
    expectStateDelta(before, s, { "runner.clicks": -1 });
    expect(s.runner.credits).toBe(before.runner.credits);
  });
});

describe("hardware on a trashed icebreaker", () => {
  it.each([
    ["adjusted-matrix"],
    ["dedicated-processor"],
    ["the-personal-touch"],
  ])("%s goes to the heap with its host (CR 1.13.13)", (id) => {
    let s = rig([id, "corroder", "mimic"], ["corroder"]);
    s = onHost(s, `${id}-1`, "corroder-1");
    expect(hostOf(s, `${id}-1`)).toBe("corroder-1");
    // Corroder is trashed before Mimic's install (CR 8.5.6c).
    s = act(s, {
      type: "basic_install",
      cardId: "mimic-1",
      destination: { kind: "installed" },
      trashFirst: true,
    });
    s = pick(s, "corroder-1");
    if (s.pendingChoice) s = pick(s, "cost-card-done");
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["corroder-1", `${id}-1`]),
    );
    expect(s.runner.installed).toEqual(["mimic-1"]);
  });
});
