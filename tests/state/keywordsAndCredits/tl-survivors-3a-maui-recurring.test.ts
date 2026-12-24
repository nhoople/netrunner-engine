/**
 * Māui: "X[recurring-credit] Use these credits during runs on HQ. X is the
 * number of pieces of ice protecting HQ." The credits on it are filled up to
 * X as each Runner turn begins (CR 1.10.5a, 1.10.5c).
 *
 * The players' credits are set directly: how they got them is not what
 * these tests are about. Māui installed while ice already protects HQ, and
 * ice installed during a run, are in `rulings-2-hardware-1.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";

const onMaui = (s: GameState) => s.cards["maui-1"]!.recurringCredits ?? 0;

/** Māui installed on the Runner's first turn with no ice protecting HQ. */
function mauiFirst(hq: readonly string[], grip: readonly string[]): GameState {
  let s = newGame({ hq, grip: ["maui", ...grip] });
  s.corp.credits = 40;
  s = endTurn(s);
  s.runner.credits = 30;
  s = runnerInstall(s, "maui-1");
  expect(s.cards["maui-1"]!.zone).toBe("runner:installed");
  return s;
}

/** The Corp's next turn installs `ice` (card id to server); then the Runner's turn begins. */
function corpTurnInstalling(
  s: GameState,
  ice: readonly (readonly [string, ServerId])[],
): GameState {
  s = toCorpAction(s);
  for (const [id, server] of ice) s = corpInstall(s, id, { ice: server });
  return endTurn(s);
}

const pumpListed = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.abilityId === "gordian-pump",
  );

const pump = (s: GameState) =>
  act(s, {
    type: "use_paid_ability",
    cardId: "gordian-blade-1",
    abilityId: "gordian-pump",
  });

describe("Māui: X follows the ice protecting HQ from turn to turn", () => {
  it("no ice protecting HQ: no credit when it is installed and none when a turn begins, whatever protects other servers (CR 1.10.5a, 1.10.5c)", () => {
    let s = mauiFirst(["enigma", "ice-wall"], []);
    expect(onMaui(s)).toBe(0);
    s = corpTurnInstalling(s, [
      ["enigma-1", "rd"],
      ["ice-wall-1", "archives"],
    ]);
    expect(onMaui(s)).toBe(0);
  });

  it("each Runner turn fills it up to the ice protecting HQ then, rezzed or not: 1, then 2, never adding to what is there (CR 1.10.5a, 1.10.5c, 1.10.5d)", () => {
    let s = mauiFirst(["enigma", "ice-wall"], []);
    s = toCorpAction(s);
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    expect(onMaui(s), "not before the Runner's turn").toBe(0);
    s = toRunnerAction(s);
    expect(onMaui(s)).toBe(1);
    s = toCorpAction(s);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    expect(onMaui(s), "not before the Runner's turn").toBe(1);
    s = toRunnerAction(s);
    expect(onMaui(s)).toBe(2);
    s = endTurn(endTurn(s));
    expect(onMaui(s)).toBe(2);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
  });

  it.skip("when ice protecting HQ is trashed, the credits already on it stay, that turn and the next (filed, area 15, CR 1.10.5a, 1.10.5d)", () => {
    let s = mauiFirst(["enigma", "ice-wall"], ["run-amok"]);
    s = corpTurnInstalling(s, [
      ["ice-wall-1", "hq"],
      ["enigma-1", "hq"],
    ]);
    expect(onMaui(s)).toBe(2);
    s = act(s, { type: "play_event", cardId: "run-amok-1", serverId: "hq" });
    for (let i = 0; i < 12 && s.run && !s.pendingChoice; i++) {
      const legal = legalActions(s);
      s = act(
        s,
        legal.find((a) => a.type === "rez_ice") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    if (s.pendingChoice) {
      const enigma = s.pendingChoice.options.find((o) =>
        o.id.includes("enigma-1"),
      );
      s = act(s, { type: "choose_option", optionId: enigma!.id });
    }
    expect(s.cards["enigma-1"]!.zone).toBe("corp:archives");
    expect(s.cards["ice-wall-1"]!.zone).toBe("server:hq:ice");
    expect(onMaui(s)).toBe(2);
    s = endTurn(endTurn(s));
    expect(onMaui(s)).toBe(2);
  });
});

describe("Māui: its credits are for runs on HQ", () => {
  /** Gordian Blade installed, Enigma on HQ and on R&D, 1 credit on Māui. */
  function withBlade(): GameState {
    let s = mauiFirst(["enigma", "enigma"], ["gordian-blade"]);
    s = runnerInstall(s, "gordian-blade-1");
    s = corpTurnInstalling(s, [
      ["enigma-1", "hq"],
      ["enigma-2", "rd"],
    ]);
    expect(onMaui(s)).toBe(1);
    s.runner.credits = 0;
    return s;
  }

  it("in a run on HQ it pays for Gordian Blade with no credit in the pool; once spent, it is filled again only as the next Runner turn begins (CR 1.10.4c, 1.10.5c)", () => {
    let s = startRun(withBlade(), "hq", "encounter_ice", 0, {
      rez: ["enigma-1"],
    });
    expect(pumpListed(s)).toBe(true);
    s = pump(s);
    expect(onMaui(s)).toBe(0);
    expect(s.runner.credits).toBe(0);
    expect(pumpListed(s)).toBe(false);
    s = toCorpAction(s);
    expect(onMaui(s)).toBe(0);
    s = endTurn(s);
    expect(onMaui(s)).toBe(1);
  });

  it("in a run on R&D it pays for nothing: with an empty pool Gordian Blade cannot be used (CR 1.10.4c)", () => {
    const s = startRun(withBlade(), "rd", "encounter_ice", 0, {
      rez: ["enigma-2"],
    });
    expect(pumpListed(s)).toBe(false);
    expect(legalActions(s).some((a) => a.type === "break_subroutine")).toBe(
      false,
    );
    expect(onMaui(s)).toBe(1);
  });
});
