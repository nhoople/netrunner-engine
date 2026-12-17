/**
 * Lotus Haze moves a rezzed upgrade to the root of another server.
 *
 * Lotus Haze: "When you score this agenda, place 3 agenda counters on it.
 * Hosted agenda counter: Move 1 rezzed upgrade to the root of another
 * server."
 *
 * - CR 1.15.2: the player resolving an instruction chooses its targets; the
 *   Corp uses the ability, so the Corp chooses the upgrade and the server.
 *   CR 1.15.2b: only valid targets: a rezzed upgrade (not an unrezzed one,
 *   not an asset), and a server other than the one it is in.
 * - CR 5.6.2a: in the Corp's action phase "A paid ability window occurs, in
 *   which players may use paid abilities".
 *
 * The board is reached by legal moves: Lotus Haze is installed, advanced 4
 * times over two turns and scored; PAD Campaign is installed in a remote
 * and rezzed; next turn Adrian Seis is installed in a new remote and rezzed
 * (rez cost 0), and Vovô Ozetti is installed unrezzed in the root of R&D.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  serverOf,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const LOTUS = "lotus-haze-1";
const PAD = "pad-campaign-1";
const ADRIAN = "adrian-seis-1";
const VOVO = "vovo-ozetti-1";

const USE_LOTUS = {
  type: "use_paid_ability",
  cardId: LOTUS,
  abilityId: "lotus-haze-move",
} as const;

/** Each server's root as the Runner sees it: [card, rezzed]. */
function roots(s: GameState): Record<string, Array<[string, boolean]>> {
  return Object.fromEntries(
    engineIdView(s, "runner").servers.map((x) => [
      x.id,
      x.root.map((c): [string, boolean] => [c.id, c.rezzed]),
    ]),
  );
}

const ids = (s: GameState) => (s.pendingChoice?.options ?? []).map((o) => o.id);

/**
 * Lotus Haze scored, PAD Campaign rezzed in remote B; on the next turn
 * Adrian Seis (when `adrian`) installed and rezzed in remote A, then Vovô
 * Ozetti installed in R&D's root. Returns the paid ability window after
 * that install, and remote B's id.
 */
function board(adrian: boolean): { s: GameState; remoteB: string } {
  let s = newGame({
    hq: ["lotus-haze", "pad-campaign", "adrian-seis", "vovo-ozetti"],
  });
  s = installAndScore(s, LOTUS);
  // The Corp's identity offers to add a card from Archives when it scores;
  // the Corp declines, which is not what this test is about.
  if (s.pendingChoice)
    s = act(s, { type: "choose_option", optionId: "decline" });
  expect(s.corp.scoreArea).toContain(LOTUS);
  expect(s.cards[LOTUS]!.agendaCounters).toBe(3);
  s = corpInstall(s, PAD, "new");
  const remoteB = serverOf(s, PAD);
  // Credits for the rez costs: how the Corp got them is not what this test
  // is about.
  s.corp.credits = 10;
  s = rez(s, PAD);
  s = toCorpAction(endTurn(s));
  if (adrian) {
    s = corpInstall(s, ADRIAN, "new");
    s = rez(s, ADRIAN);
  }
  s = corpInstall(s, VOVO, { root: "rd" });
  return { s, remoteB };
}

describe("Lotus Haze moves a rezzed upgrade (CR 1.15.2, 5.6.2a)", () => {
  it("the Corp is asked which upgrade (only rezzed Adrian Seis, not unrezzed Vovô Ozetti nor PAD Campaign), then where (HQ, R&D, Archives, remote B, not remote A); to HQ: Adrian Seis is in HQ's root, rezzed, and Lotus Haze has 2 agenda counters", () => {
    const start = board(true);
    let s = start.s;
    const remoteA = serverOf(s, ADRIAN);
    expect(roots(s)[remoteA]).toEqual([[ADRIAN, true]]);
    expect(roots(s).rd).toEqual([[VOVO, false]]);
    expect(roots(s)[start.remoteB]).toEqual([[PAD, true]]);
    const before = snapshot(s);

    s = act(s, USE_LOTUS);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    expect(ids(s)).toHaveLength(1);
    expect(ids(s)[0]).toContain(ADRIAN);
    s = act(s, { type: "choose_option", optionId: ids(s)[0]! });

    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(engineIdView(s, "runner").pendingChoice?.chooser).toBe("corp");
    const servers = ["hq", "rd", "archives", start.remoteB];
    expect(ids(s)).toHaveLength(servers.length);
    expect(ids(s).filter((id) => id.endsWith(remoteA))).toEqual([]);
    for (const to of servers) {
      expect(
        ids(s).filter((id) => id.endsWith(`:${to}`)),
        `a move to ${to}`,
      ).toHaveLength(1);
    }
    const toHq = ids(s).find((id) => id.endsWith(":hq"));
    s = act(s, { type: "choose_option", optionId: toHq! });

    expect(s.pendingChoice).toBeNull();
    expect(roots(s).hq).toEqual([[ADRIAN, true]]);
    expect(roots(s)[remoteA] ?? []).toEqual([]);
    expect(roots(s).rd).toEqual([[VOVO, false]]);
    expect(roots(s)[start.remoteB]).toEqual([[PAD, true]]);
    expectStateDelta(before, s, { [`cards.${LOTUS}.agendaCounters`]: -1 });
  });

  it("control: with no rezzed upgrade installed (Vovô Ozetti unrezzed, PAD Campaign rezzed), the ability spends the counter, moves nothing and asks neither player anything", () => {
    const start = board(false);
    let s = start.s;
    const rootsBefore = roots(s);
    const before = snapshot(s);
    expect(
      legalActions(s).some(
        (a) => a.type === "use_paid_ability" && a.cardId === LOTUS,
      ),
    ).toBe(true);

    s = act(s, USE_LOTUS);
    expect(s.pendingChoice).toBeNull();
    expect(engineIdView(s, "corp").pendingChoice).toBeNull();
    expect(engineIdView(s, "runner").pendingChoice).toBeNull();
    expect(roots(s)).toEqual(rootsBefore);
    expectStateDelta(before, s, { [`cards.${LOTUS}.agendaCounters`]: -1 });
  });
});
