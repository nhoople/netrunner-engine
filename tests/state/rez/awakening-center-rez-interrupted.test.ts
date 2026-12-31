/**
 * Awakening Center rezzes hosted Enforcer 1.0 while the forfeit in its rez
 * cost gives Jemison Astronautics an ability to resolve.
 *
 * Awakening Center: "Whenever the Runner passes all of the ice protecting
 * this server, you may rez 1 hosted piece of ice, paying 7[credit] less. If
 * you do, the Runner encounters that ice. When this run ends, trash that
 * ice." Enforcer 1.0: "As an additional cost to rez this ice, forfeit 1
 * agenda." Jemison: "Whenever you forfeit an agenda, place X advancement
 * counters on 1 installed card. X is equal to the agenda point value of the
 * forfeited agenda plus 1."
 *
 * The Corp pays the rez cost, a checkpoint occurs, then the ice is turned
 * faceup (CR 8.1.2e). Jemison's ability resolves in the reaction window of
 * that checkpoint (CR 1.16.10b, 10.3.4), and the game then proceeds to
 * whatever was due after it (CR 10.3.2): the ice is rezzed, so the rest of
 * Awakening Center's ability happens. The controls are the same games with
 * The Syndicate, an identity with no ability.
 *
 * Setup by legal moves from `newGame`; only the Corp's credits are set.
 */
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import { expectStateDelta } from "../../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  installAndScore,
  newGame,
  rez,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";
import { optionIds } from "../../rulings/rulings-helpers.js";

const JEMISON = "jemison-astronautics-sacrifice-audacity-success";
const SYNDICATE = "the-syndicate-profit-over-principle";
const CENTER = "awakening-center-1";
const ENFORCER = "enforcer-1-0-1";
const WALL = "ice-wall-1";
/** 1 agenda point, so Jemison places 2 counters. */
const HOSTILE = "hostile-takeover-1";
/** 2 agenda points, so Jemison places 3 counters. */
const OFFWORLD = "offworld-office-1";

/**
 * The Runner approaches unrezzed Ice Wall, the only ice protecting the
 * remote with rezzed Awakening Center, which hosts unrezzed Enforcer 1.0.
 * The Corp has scored `agendas`.
 */
function approachingWall(corpIdentity: string, agendas: string[]): GameState {
  let s = newGame({
    corpIdentity,
    hq: [
      "awakening-center",
      "enforcer-1-0",
      "ice-wall",
      "hostile-takeover",
      "offworld-office",
    ],
    rd: Array<string>(8).fill("hedge-fund"),
    grip: ["sure-gamble", "sure-gamble"],
  });
  // Set directly: how the Corp got the credits to advance is not the test.
  s.corp.credits = 20;
  s = rez(corpInstall(s, CENTER, "new"), CENTER);
  const server = serverOf(s, CENTER);
  s = act(toCorpAction(s), {
    type: "basic_install",
    cardId: ENFORCER,
    destination: { kind: "host_upgrade", hostId: CENTER },
  });
  s = corpInstall(toCorpAction(s), WALL, { ice: server });
  for (const agenda of agendas) s = installAndScore(s, agenda);
  expect(s.corp.scoreArea).toEqual(agendas);
  return startRun(s, server, "approach_ice", 0);
}

/**
 * Walk the run on until `stop`, answering the Corp's choices in order with
 * the option that names each card of `picks`. Returns where it stopped and
 * the ice the Runner's view showed them encountering on the way.
 */
function runOn(
  s: GameState,
  picks: string[],
  stop: (s: GameState, encountered: ReadonlySet<string>) => boolean,
): { end: GameState; encountered: string[] } {
  const encountered = new Set<string>();
  const end = walk(s, (x) => stop(x, encountered), {
    answer: (x, n) =>
      picks[n] && optionIds(x).find((id) => id.includes(picks[n]!)),
    record: (x) => {
      const run = engineIdView(x, "runner").run;
      if (run?.phase === "encounter_ice" && run.encounter) {
        encountered.add(run.encounter.iceId);
      }
    },
  });
  return { end, encountered: [...encountered] };
}

const runOver = (s: GameState) => !s.run;

const CASES = [
  {
    name: "1 agenda in the score area",
    agendas: [HOSTILE],
    // With one agenda there is nothing to choose: it is the one forfeited.
    forfeit: [] as string[],
    left: [] as string[],
    counters: 2,
  },
  {
    name: "2 agendas in the score area, forfeiting Offworld Office",
    agendas: [HOSTILE, OFFWORLD],
    forfeit: [OFFWORLD],
    left: [HOSTILE],
    counters: 3,
  },
];

describe.each(CASES)(
  "Awakening Center rezzes hosted Enforcer 1.0 with $name (CR 8.1.2e)",
  ({ agendas, forfeit, left, counters }) => {
    it("control, no Jemison: the Runner encounters Enforcer 1.0, and it is trashed when the run ends", () => {
      const s = approachingWall(SYNDICATE, agendas);
      const { end, encountered } = runOn(s, [ENFORCER, ...forfeit], runOver);
      expect(encountered).toEqual([ENFORCER]);
      // Enforcer's unbroken "Do 1 core damage" is the only damage.
      expectStateDelta(s, end, {
        "corp.scoreArea": { from: agendas, to: left },
        "runner.hand.length": -1,
        [`cards.${ENFORCER}.zone`]: { to: "corp:archives" },
      });
    });

    it("control: Jemison's choice opens after the forfeit and before Enforcer 1.0 is turned faceup (CR 1.16.10b, 10.3.4)", () => {
      const s = approachingWall(JEMISON, agendas);
      const { end, encountered } = runOn(
        s,
        [ENFORCER, ...forfeit],
        (x) =>
          !x.run ||
          (!!x.pendingChoice && x.corp.scoreArea.length < agendas.length),
      );
      expect(end.corp.scoreArea).toEqual(left);
      expect(end.pendingChoice?.chooser).toBe("corp");
      expect(optionIds(end).some((id) => id.includes(WALL))).toBe(true);
      expect(end.cards[ENFORCER]!.rezzed).toBe(false);
      expect(encountered).toEqual([]);
    });

    it("control: Jemison places the forfeited agenda's points plus 1 on Ice Wall, then Enforcer 1.0 is rezzed for 0 credits (CR 10.3.2)", () => {
      const s = approachingWall(JEMISON, agendas);
      const { end } = runOn(
        s,
        [ENFORCER, ...forfeit, WALL],
        (x) => !x.run || !!x.cards[ENFORCER]!.rezzed,
      );
      expectStateDelta(s, end, {
        "corp.scoreArea": { from: agendas, to: left },
        [`cards.${ENFORCER}.rezzed`]: { from: false, to: true },
      });
      expect(end.cards[WALL]!.advancementCounters).toBe(counters);
      // Rez cost 1, paying 7 less.
      expect(end.corp.credits).toBe(s.corp.credits);
    });

    it("the Runner encounters Enforcer 1.0 after the Corp answers Jemison (CR 10.3.2, 6.9.3)", () => {
      const s = approachingWall(JEMISON, agendas);
      const { end, encountered } = runOn(
        s,
        [ENFORCER, ...forfeit, WALL],
        runOver,
      );
      expect(encountered, "ice the Runner encountered").toEqual([ENFORCER]);
      // Enforcer's unbroken "Do 1 core damage" resolved.
      expectStateDelta(s, end, { "runner.hand.length": -1 });
    });

    it("Enforcer 1.0 is trashed when the run ends, after the Corp answered Jemison (CR 10.3.2)", () => {
      const s = approachingWall(JEMISON, agendas);
      const { end } = runOn(s, [ENFORCER, ...forfeit, WALL], runOver);
      expect(end.cards[ENFORCER]!.zone, "where Enforcer 1.0 is").toBe(
        "corp:archives",
      );
    });
  },
);
