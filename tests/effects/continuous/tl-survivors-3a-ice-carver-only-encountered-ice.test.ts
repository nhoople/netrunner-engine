/**
 * Ice Carver lowers the strength of the ice being encountered and of no
 * other ice.
 *
 * - Ice Carver (resource): "While you are encountering a piece of ice, it
 *   gets −1 strength." The printed text says when and which ice (CR 1.2.1);
 *   an encounter is the Encounter Ice Phase (CR 6.9.3).
 * - Parasite (program): "Install only on a rezzed piece of ice. When your
 *   turn begins, place 1 virus counter on this program. Host ice gets -1
 *   strength for each hosted virus counter. When the strength of host ice is
 *   0 or less, trash it." The trash becomes pending in a checkpoint
 *   (CR 10.3.1a).
 * - CR 9.12.1a: a value is found by applying "each effect that lowers the
 *   value" last, so Parasite's counter and Ice Carver add up.
 *
 * The ice: Pachinko (strength 4: "End the run if the Runner is tagged",
 * twice, so an untagged Runner passes it), Palisade (strength 2 on a central
 * server) and Wall of Static (strength 3).
 *
 * Every game is set up by legal moves (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  effectiveIceStrength,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PACHINKO = "pachinko-1";
const PALISADE = "palisade-1";
const WALL = "wall-of-static-1";

/**
 * The Runner's second turn. Pachinko (outer) and Palisade (inner) protect HQ
 * and Wall of Static protects R&D, all rezzed on the Runner's first-turn
 * runs. Parasite is on Palisade with 1 virus counter, so Palisade has 1
 * strength left. Ice Carver is installed when `carver` is true.
 */
function board(carver: boolean): GameState {
  let s = newGame({
    hq: ["palisade", "pachinko", "wall-of-static"],
    grip: ["parasite", "ice-carver"],
  });
  // Credits to install and rez: how they came is not under test.
  s.corp.credits = 20;
  s.runner.credits = 20;
  s = corpInstall(s, PALISADE, { ice: "hq" });
  s = corpInstall(s, PACHINKO, { ice: "hq" });
  s = corpInstall(s, WALL, { ice: "rd" });
  s = toRunnerAction(s);
  s = passRun(
    startRun(s, "hq", "encounter_ice", 1, { rez: [PACHINKO, PALISADE] }),
  );
  s = passRun(startRun(s, "rd", "encounter_ice", 0, { rez: [WALL] }));
  s = act(s, {
    type: "basic_install",
    cardId: "parasite-1",
    destination: { kind: "host_ice", iceId: PALISADE },
  });
  if (carver) s = runnerInstall(s, "ice-carver-1");
  // Through the Corp's turn to the Runner's next one.
  s = endTurn(toCorpAction(s.activeSide === "runner" ? endTurn(s) : s));
  expect(s.cards["parasite-1"]?.virusCounters).toBe(1);
  return s;
}

/** Each installed piece of ice's strength, checked to be the one all seats see. */
function strengths(s: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const server of engineIdView(s, "spectator").servers) {
    for (const ice of server.ice) {
      out[ice.id] = effectiveIceStrength(s, ice.id);
      expect(ice.strength, `${ice.id}: the strength shown`).toBe(out[ice.id]);
    }
  }
  return out;
}

/** The ice the Runner is encountering, or null. */
const encountered = (s: GameState) =>
  s.run?.phase === "encounter_ice" && s.run.position !== null
    ? s.servers[s.run.attackedServerId]?.ice[s.run.position]
    : null;

/** On from an approach of Palisade until it is encountered or trashed. */
const toPalisade = (s: GameState) =>
  drive(
    startRunAtPalisade(s),
    (x) =>
      !x.run ||
      encountered(x) === PALISADE ||
      x.cards[PALISADE]?.zone !== "server:hq:ice",
  );
const startRunAtPalisade = (s: GameState) =>
  startRun(s, "hq", "approach_ice", 1);

describe("Ice Carver: only the ice being encountered gets -1 strength (printed text, CR 1.2.1, 6.9.3)", () => {
  it("outside an encounter no ice is weaker: on the Runner's turn, and approaching Pachinko", () => {
    const s = board(true);
    const full = { [PACHINKO]: 4, [PALISADE]: 1, [WALL]: 3 };
    expect(strengths(s)).toEqual(full);
    expect(strengths(startRun(s, "hq", "approach_ice", 0))).toEqual(full);
  });

  it("encountering Pachinko: it has 3 strength, Palisade behind it keeps its last 1 and is not trashed, and Wall of Static on R&D keeps 3", () => {
    const s = startRun(board(true), "hq", "encounter_ice", 0);
    expect(encountered(s)).toBe(PACHINKO);
    expect(strengths(s)).toEqual({ [PACHINKO]: 3, [PALISADE]: 1, [WALL]: 3 });
    // Palisade is still there, with Parasite, once the encounter is over,
    // and Pachinko has its strength back.
    const next = startRunAtPalisade(board(true));
    expect(strengths(next)).toEqual({
      [PACHINKO]: 4,
      [PALISADE]: 1,
      [WALL]: 3,
    });
    expect(next.cards["parasite-1"]?.hostId).toBe(PALISADE);
  });

  it("encountering Wall of Static on R&D: it has 2 strength, and both ice on HQ keep theirs", () => {
    const s = startRun(board(true), "rd", "encounter_ice", 0);
    expect(encountered(s)).toBe(WALL);
    expect(strengths(s)).toEqual({ [PACHINKO]: 4, [PALISADE]: 1, [WALL]: 2 });
  });

  it("encountering Palisade: its last strength goes, so Parasite trashes it before its subroutine ends the run (CR 9.12.1a, 10.3.1a)", () => {
    const s = toPalisade(board(true));
    const corp = engineIdView(s, "corp");
    expect(
      corp.servers.find((x) => x.id === "hq")?.ice.map((i) => i.id),
    ).toEqual([PACHINKO]);
    expect(corp.self.discardPile, "Archives").toContain(PALISADE);
    expect(corp.opponent.discardPileFaceup, "the heap").toContain("parasite-1");
    expect(s.run, "the run goes on").not.toBeNull();
    expect(strengths(s)).toEqual({ [PACHINKO]: 4, [WALL]: 3 });
  });

  it("control: without Ice Carver, Palisade is encountered with 1 strength and is not trashed", () => {
    const s = toPalisade(board(false));
    expect(encountered(s)).toBe(PALISADE);
    expect(strengths(s)).toEqual({ [PACHINKO]: 4, [PALISADE]: 1, [WALL]: 3 });
  });
});
