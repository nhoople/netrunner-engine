/**
 * Reshape (printed): "Swap 2 pieces of unrezzed ice."
 *
 * Written from the rules (CR 8.8.2, 8.8.3, 10.2.2a) and the printed text
 * only. Every game is set up by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
} from "../../../src/index.js";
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
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Whether an option of the open choice names `cardId`. */
function offers(s: GameState, cardId: string): boolean {
  return (s.pendingChoice?.options ?? []).some((o) => o.id.includes(cardId));
}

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
 * Unrezzed: Ice Wall protecting HQ, Enigma protecting R&D, a second Ice
 * Wall protecting Archives (outermost). Rezzed: Tatu-Bola protecting
 * Archives, rezzed by the Corp on the Runner's Archives run. Returns the
 * Runner's action after that run, with Reshape in the grip.
 */
function board(): GameState {
  let s = newGame({
    hq: ["ice-wall", "enigma", "tatu-bola", "ice-wall"],
    grip: ["reshape"],
  });
  // Credits are not what these tests are about: enough to rez Tatu-Bola.
  s.corp.credits = 10;
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = corpInstall(s, "enigma-1", { ice: "rd" });
  s = corpInstall(s, "tatu-bola-1", { ice: "archives" });
  s = toCorpAction(endTurn(s));
  s = corpInstall(s, "ice-wall-2", { ice: "archives" });
  // Tatu-Bola's subroutine ends the run.
  s = passRun(
    startRun(s, "archives", "encounter_ice", 1, { rez: ["tatu-bola-1"] }),
  );
  s.runner.credits = 10;
  return s;
}

describe("Reshape swaps 2 pieces of unrezzed ice (CR 8.8.2, 8.8.3)", () => {
  it("rezzed Tatu-Bola is never offered; each unrezzed ice is", () => {
    let s = play(board(), "reshape-1");
    expect(offers(s, "tatu-bola-1")).toBe(false);
    expect(offers(s, "ice-wall-1")).toBe(true);
    expect(offers(s, "enigma-1")).toBe(true);
    expect(offers(s, "ice-wall-2")).toBe(true);
    s = chooseNaming(s, "ice-wall-1");
    expect(offers(s, "tatu-bola-1")).toBe(false);
    expect(offers(s, "ice-wall-1")).toBe(false);
  });

  it("the two chosen ice trade places and stay unrezzed; the rest stays put", () => {
    const start = board();
    const before = snapshot(start);
    let s = play(start, "reshape-1");
    s = chooseNaming(s, "ice-wall-1");
    s = chooseNaming(s, "enigma-1");
    expectStateDelta(before, s, {
      "servers.hq.ice": { from: ["ice-wall-1"], to: ["enigma-1"] },
      "servers.rd.ice": { from: ["enigma-1"], to: ["ice-wall-1"] },
    });
    expect(s.servers.archives.ice).toEqual(["ice-wall-2", "tatu-bola-1"]);
    expect(s.cards["ice-wall-1"]?.rezzed).toBe(false);
    expect(s.cards["enigma-1"]?.rezzed).toBe(false);
    expect(s.cards["tatu-bola-1"]?.rezzed).toBe(true);
    // The Runner still sees neither face (CR 10.2.2a).
    const view = engineIdView(s, "runner");
    expect(view.servers.find((x) => x.id === "hq")?.ice[0]?.title).toBeNull();
    expect(view.servers.find((x) => x.id === "rd")?.ice[0]?.title).toBeNull();
  });

  it("the Runner's options name the unrezzed ice by place, not by title (CR 10.2.2a)", () => {
    const s = play(board(), "reshape-1");
    // Control: Reshape's choice is open with an option for each unrezzed ice.
    expect(s.pendingChoice?.sourceId).toBe("reshape-1");
    expect(offers(s, "ice-wall-1")).toBe(true);
    expect(offers(s, "enigma-1")).toBe(true);
    expect(offers(s, "ice-wall-2")).toBe(true);
    // The Runner's own seat view (seat refs, not engine ids) has the same
    // choice open, with an option naming the ice the Runner sees at each
    // place.
    const runnerView = getPublicView(s, "runner");
    const choice = runnerView.pendingChoice;
    expect(choice?.options.length).toBe(s.pendingChoice?.options.length);
    for (const [server, index] of [
      ["hq", 0],
      ["rd", 0],
      ["archives", 0],
    ] as const) {
      const ref = runnerView.servers.find((x) => x.id === server)?.ice[index]
        ?.id;
      expect(ref).toBeTruthy();
      expect(choice?.options.some((o) => o.id.includes(String(ref)))).toBe(
        true,
      );
    }
    // Neither the title nor the engine id of an unrezzed ice reaches it.
    expect(JSON.stringify(choice)).not.toMatch(/enigma|ice[- ]wall/i);
  });
});
