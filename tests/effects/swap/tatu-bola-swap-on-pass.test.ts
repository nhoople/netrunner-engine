/**
 * Tatu-Bola (printed): "When the Runner passes this ice, you may swap it
 * with a piece of ice from HQ. If you do, gain 4[credit]. (The new ice is
 * installed unrezzed. You do not pay an install cost.)"
 *
 * Written from the rules (CR 8.8.2, 8.8.4a, 8.8.4b, 6.2.7e, 10.2.2a) and
 * the printed text only. Every game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Choose the open choice's option whose id names `cardId`. */
function chooseNaming(s: GameState, cardId: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option names ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/**
 * HQ is protected by Tatu-Bola (outermost) and Ice Wall (innermost), both
 * installed by the Corp's install action. The Runner installs Corroder and a
 * Tranquilizer hosted on Tatu-Bola, runs HQ, the Corp rezzes Tatu-Bola on
 * approach, and Corroder breaks its subroutine. Returns the state when
 * Tatu-Bola's pass ability opens its choice. `hq` is what else the Corp
 * holds in HQ.
 */
function board(hq: readonly string[] = ["enigma"]): GameState {
  let s = newGame({
    hq: ["ice-wall", "tatu-bola", ...hq],
    grip: ["corroder", "tranquilizer"],
  });
  // Credits are not what these tests are about: enough to rez and break.
  s.corp.credits = 10;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "tatu-bola-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 10;
  s = runnerInstall(s, "corroder-1");
  s = act(s, {
    type: "basic_install",
    cardId: "tranquilizer-1",
    destination: { kind: "host_ice", iceId: "tatu-bola-1" },
  });
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["tatu-bola-1"] });
  s = act(s, {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  });
  s = passRun(s);
  if (s.pendingChoice?.sourceId !== "tatu-bola-1") {
    throw new Error(`Tatu-Bola's choice did not open at ${s.timingKey}`);
  }
  return s;
}

/** Take passive steps until the Runner approaches the next ice or the run ends. */
function toNextApproach(s: GameState): GameState {
  for (let i = 0; i < 50 && s.run && s.run.phase !== "approach_ice"; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

describe("Tatu-Bola swapped with ice from HQ (CR 8.8.4a, 8.8.4b)", () => {
  it("Tatu-Bola goes to HQ unrezzed and its hosted Tranquilizer is trashed; Enigma takes its position unrezzed; the Corp gains exactly 4, paying no install cost", () => {
    let s = board();
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "swap" });
    s = chooseNaming(s, "enigma-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": {
        from: ["tatu-bola-1", "ice-wall-1"],
        to: ["enigma-1", "ice-wall-1"],
      },
      "cards.tatu-bola-1.zone": { from: "server:hq:ice", to: "corp:hq" },
      "cards.tatu-bola-1.rezzed": { from: true, to: false },
      "cards.enigma-1.zone": { from: "corp:hq", to: "server:hq:ice" },
      "cards.tranquilizer-1.zone": {
        from: "runner:installed",
        to: "runner:heap",
      },
      // 4 gained; an install cost (1 for Ice Wall already there) is not paid.
      "corp.credits": 4,
    });
    expect(s.corp.hand).toContain("tatu-bola-1");
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    // The Runner sees an unrezzed ice with nothing hosted (CR 8.8.4a, 10.2.2a).
    const hq = engineIdView(s, "runner").servers.find((x) => x.id === "hq");
    expect(hq?.ice[0]).toMatchObject({
      id: "enigma-1",
      title: null,
      rezzed: false,
      hostedCards: [],
    });
  });

  it("the run goes on from Tatu-Bola's position: the Runner next approaches Ice Wall, not Enigma (CR 6.2.7e)", () => {
    let s = board();
    s = act(s, { type: "choose_option", optionId: "swap" });
    s = chooseNaming(s, "enigma-1");
    s = toNextApproach(s);
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.position).toBe(1);
    expect(s.servers.hq.ice[1]).toBe("ice-wall-1");
  });

  it("the Corp may decline: nothing moves, Tranquilizer stays hosted and the Corp gains nothing", () => {
    let s = board();
    const credits = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: "decline" });
    expect(s.servers.hq.ice).toEqual(["tatu-bola-1", "ice-wall-1"]);
    expect(s.cards["tatu-bola-1"]?.rezzed).toBe(true);
    expect(s.cards["enigma-1"]?.zone).toBe("corp:hq");
    expect(s.cards["tranquilizer-1"]?.hostId).toBe("tatu-bola-1");
    expect(s.corp.credits).toBe(credits);
  });

  it("with no ice in HQ the swap does nothing and the Corp gains nothing ('If you do'; CR 8.8.2)", () => {
    let s = board([]);
    expect(s.corp.hand.some((id) => s.cards[id]?.type === "ice")).toBe(false);
    const credits = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: "swap" });
    expect(s.servers.hq.ice).toEqual(["tatu-bola-1", "ice-wall-1"]);
    expect(s.cards["tatu-bola-1"]?.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });

  it("the Runner does not see which ice HQ holds while the Corp chooses; the Corp does (CR 10.2.2a)", () => {
    let s = board();
    s = act(s, { type: "choose_option", optionId: "swap" });
    expect(JSON.stringify(engineIdView(s, "runner").pendingChoice)).not.toMatch(
      /enigma/i,
    );
    // Control: the Corp's own view names it.
    expect(JSON.stringify(engineIdView(s, "corp").pendingChoice)).toMatch(
      /enigma-1/,
    );
  });
});
