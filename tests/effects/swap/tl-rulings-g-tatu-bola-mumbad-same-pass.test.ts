/**
 * TL-rulings batch g: Tatu-Bola's swap and Mumbad City Grid's swap both
 * meet their conditions on one pass of the same ice.
 *
 * Written from the rules and the printed text only:
 *
 * - Tatu-Bola: "When the Runner passes this ice, you may swap it with a
 *   piece of ice from HQ. If you do, gain 4[credit]."
 * - Mumbad City Grid: "Whenever the Runner passes a piece of ice protecting
 *   this server, you may swap that ice with another piece of ice protecting
 *   this server."
 * - CR 9.2.8a: a reaction window is "associated with the fixed set of
 *   conditional abilities that met their conditions just before the window
 *   opened": both instances are pending in the same window.
 * - CR 9.2.8d: "The player with priority during a reaction window may
 *   trigger their pending abilities in any order until they decide to pass
 *   ... Each ability they trigger must be fully resolved before another is
 *   chosen." CR 9.2.8e: optional abilities left pending when the player
 *   passes are not triggered, so resolving one does not end the other.
 * - CR 8.8.3: two installed cards swapped "remain installed throughout the
 *   process of swapping, and do not otherwise affect any other part of the
 *   game state": after Mumbad City Grid moves Tatu-Bola, Tatu-Bola's own
 *   instance is still pending (CR 9.6.10 ends it only if the ability
 *   becomes inactive) and "it" is still Tatu-Bola, now in its new position.
 * - CR 6.2.7e: ice in the Runner's position swapped during the Movement
 *   Phase does not move the Runner.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts).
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  newGame,
  passRun,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { must } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const TATU = "tatu-bola-1";
const MUMBAD = "mumbad-city-grid-1";

/**
 * Mumbad City Grid in a new remote, rezzed when `rezMumbad`, protected by
 * Tatu-Bola (outermost) and Ice Wall (innermost); Enigma stays in HQ. The
 * Runner installs Corroder, runs the remote, the Corp rezzes Tatu-Bola on
 * approach, Corroder breaks its subroutine, and the Runner passes it.
 * Returns the first choice after the pass.
 */
function board(rezMumbad = true): { s: GameState; remote: ServerId } {
  let s = newGame({
    hq: ["mumbad-city-grid", "ice-wall", "tatu-bola", "enigma"],
    grip: ["corroder"],
  });
  // Credits are not what these tests are about: enough to rez and break.
  s.corp.credits = 10;
  s = corpInstall(s, MUMBAD, "new");
  const remote = serverOf(s, MUMBAD);
  if (rezMumbad) s = rez(s, MUMBAD);
  s = corpInstall(s, "ice-wall-1", { ice: remote });
  s = corpInstall(s, TATU, { ice: remote });
  s = toRunnerAction(s);
  s.runner.credits = 10;
  s = runnerInstall(s, "corroder-1");
  s = startRun(s, remote, "encounter_ice", 0, { rez: [TATU] });
  s = act(s, {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  });
  s = passRun(s);
  return { s, remote };
}

/** Choose the open choice's option whose id names `part`. */
function chooseNaming(s: GameState, part: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(part));
  if (!option) {
    throw new Error(
      `no option names ${part}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return act(s, { type: "choose_option", optionId: option.id });
}

/** Answer Mumbad City Grid's open choice: swap with Ice Wall, or decline. */
function answerMumbad(s: GameState, swap: boolean): GameState {
  expect(s.pendingChoice?.sourceId, "Mumbad City Grid's choice").toBe(MUMBAD);
  return swap
    ? chooseNaming(s, "ice-wall-1")
    : act(s, { type: "choose_option", optionId: "decline" });
}

interface Path {
  /** The source of each choice opened, in order. */
  sources: string[];
  end: GameState;
}

/** Every path through the open choices, one per sequence of answers. */
function paths(s: GameState, sources: string[] = []): Path[] {
  if (!s.pendingChoice) return [{ sources, end: s }];
  const here = [...sources, s.pendingChoice.sourceId];
  return legalActions(s)
    .filter((a) => a.type === "choose_option")
    .flatMap((a) => paths(must(s, a), here));
}

describe("Tatu-Bola and Mumbad City Grid on one pass of Tatu-Bola (CR 9.2.8a, 9.2.8d)", () => {
  it("control: with Mumbad City Grid unrezzed, passing Tatu-Bola offers Tatu-Bola's swap", () => {
    const { s } = board(false);
    expect(s.pendingChoice?.sourceId).toBe(TATU);
  });

  it("control: with Mumbad City Grid rezzed, the pass offers Mumbad City Grid's swap with Ice Wall", () => {
    const { s } = board();
    expect(paths(s).some((p) => p.sources.includes(MUMBAD))).toBe(true);
  });

  // TL-rulings finding: after Mumbad City Grid swaps Tatu-Bola deeper,
  // Tatu-Bola's own pending pass ability is never offered (no choice opens,
  // the run goes on); both are pending in the same reaction window and the
  // Corp may resolve each, CR 9.2.8a, 9.2.8d, 8.8.3.
  it.skip("Mumbad City Grid swaps Tatu-Bola with Ice Wall, then Tatu-Bola's swap still resolves: Enigma takes Tatu-Bola's new position, the Corp gains 4, and the Runner next approaches Enigma (CR 8.8.3, 6.2.7e; filed, cut C)", () => {
    const { s: start, remote } = board();
    let s = answerMumbad(start, true);
    expect(s.servers[remote]?.ice).toEqual(["ice-wall-1", TATU]);
    expect(s.pendingChoice?.sourceId, "Tatu-Bola's swap offered").toBe(TATU);
    const before = snapshot(s);
    s = act(s, { type: "choose_option", optionId: "swap" });
    s = chooseNaming(s, "enigma-1");
    expectStateDelta(before, s, {
      [`servers.${remote}.ice`]: {
        from: ["ice-wall-1", TATU],
        to: ["ice-wall-1", "enigma-1"],
      },
      [`cards.${TATU}.zone`]: { from: `server:${remote}:ice`, to: "corp:hq" },
      "corp.credits": 4,
    });
    // The Runner is not moved (CR 6.2.7e): the next ice approached is the
    // one now in position 1, Enigma.
    for (let i = 0; i < 50 && s.run && s.run.phase !== "approach_ice"; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`no passive step at ${s.timingKey}`);
      s = act(s, next);
    }
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.position).toBe(1);
    expect(s.servers[remote]?.ice[1]).toBe("enigma-1");
  });

  // TL-rulings finding: when the Corp declines Mumbad City Grid's swap,
  // Tatu-Bola's pending pass ability is never offered; declining one
  // optional ability does not end the other, CR 9.2.8d, 9.2.8e.
  it.skip("the Corp declines Mumbad City Grid's swap, and Tatu-Bola's swap is still offered: Enigma takes position 0 and the Corp gains 4 (filed, cut C)", () => {
    const { s: start, remote } = board();
    let s = answerMumbad(start, false);
    expect(s.pendingChoice?.sourceId, "Tatu-Bola's swap offered").toBe(TATU);
    const credits = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: "swap" });
    s = chooseNaming(s, "enigma-1");
    expect(s.servers[remote]?.ice).toEqual(["enigma-1", "ice-wall-1"]);
    expect(s.cards[TATU]?.zone).toBe("corp:hq");
    expect(s.corp.credits).toBe(credits + 4);
  });

  // TL-rulings finding: the pass opens Mumbad City Grid's choice first and
  // the Corp cannot start with Tatu-Bola's ability; the player triggers
  // their pending abilities in any order, CR 9.2.8d.
  it.skip("the Corp may resolve Tatu-Bola's ability first: declining Tatu-Bola's swap, then swapping Tatu-Bola with Ice Wall through Mumbad City Grid, is a legal line (filed, cut C)", () => {
    const { s, remote } = board();
    const tatuFirst = paths(s).filter((p) => {
      const tatu = p.sources.indexOf(TATU);
      const mumbad = p.sources.indexOf(MUMBAD);
      return tatu >= 0 && (mumbad < 0 || tatu < mumbad);
    });
    expect(
      tatuFirst.some(
        (p) =>
          JSON.stringify(p.end.servers[remote]?.ice) ===
          JSON.stringify(["ice-wall-1", TATU]),
      ),
      "Tatu-Bola declined, then Mumbad City Grid swaps it with Ice Wall",
    ).toBe(true);
  });
});
