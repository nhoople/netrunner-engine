/**
 * The Runner breaks a subroutine with Eater in the encounter Ganked! makes in
 * the middle of a breach: from then on no card may be accessed, so the breach
 * has no candidate left and is complete.
 *
 * - Ganked!: "When the Runner accesses this upgrade, you may trash it to
 *   choose a rezzed piece of ice protecting this server. The Runner
 *   encounters that ice."
 * - Eater: "Interface -> 1[credit]: Break 1 subroutine. You cannot access
 *   cards for the remainder of this run."
 * - CR 1.2.2: "If a rule or ability directs something to happen, but another
 *   effect states that it cannot happen, the 'cannot' ability takes
 *   precedence."
 * - CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 *   object, that object ceases to be a candidate. It cannot become a candidate
 *   as long as accessing it remains prohibited." Its example: "there will be
 *   no candidates remaining, so the breach will end."
 * - CR 7.3.4: "They choose 1 of those cards and access it. This process
 *   repeats until there are no longer any candidates."
 * - CR 7.5.4: "The Runner chooses a candidate. If they cannot, skip to step
 *   7.5.7." CR 7.5.7: "The breach is complete."
 *
 * Every step is a legal action by real cards. The Corp installs Errand Boy
 * (three times "[subroutine] The Corp gains 1[credit] or draws 1 card.")
 * protecting HQ or Archives, and Ganked! and Experiential Data in the root.
 * The Runner installs Eater, runs the server past the rezzed Errand Boy
 * without using Eater, and accesses Ganked! first. The Corp trashes it, and in
 * the encounter with Errand Boy the Runner uses Eater or does not.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";
import { must, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const ERRAND_BOY = "errand-boy-1";
const GANKED = "ganked-1";
const OTHER = "experiential-data-1";
const EATER = "eater-1";
const DISCARDED = "hostile-takeover-1";
const SEATS = ["corp", "runner", "spectator"] as const;

const SERVERS = [
  ["HQ", "hq"],
  ["Archives", "archives"],
] as const;
type Server = (typeof SERVERS)[number][1];

const offered = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && offered(s).length > 0;

/** Errand Boy: the Corp takes the credit. */
const takeCredit = (s: GameState) =>
  optionIds(s).find((id) => id.startsWith("errand-gain"));

const eaterBreak = (s: GameState) =>
  legalActions(s).find(
    (a) => a.type === "break_subroutine" && a.breakerId === EATER,
  );

/** The first choice of a card in the breach of `server`. */
function breach(server: Server): GameState {
  // The mandatory draw is Hostile Takeover, which the Corp discards at the
  // end of its turn, so there is a card in Archives; HQ keeps five.
  let s = newGame({
    hq: [
      "errand-boy",
      "ganked",
      "experiential-data",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
    ],
    rd: ["hostile-takeover"],
    grip: ["eater"],
  });
  // Enough to rez Errand Boy; where the credits came from is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, ERRAND_BOY, { ice: server });
  s = corpInstall(s, GANKED, { root: server });
  s = corpInstall(s, OTHER, { root: server });
  s = endTurn(s);
  expect(s.corp.discardPile).toEqual([DISCARDED]);
  // Enough to install and use Eater; where they came from is not tested.
  s.runner.credits = 20;
  s = runnerInstall(s, EATER);
  s = act(s, { type: "basic_run", serverId: server });
  s = walk(s, choosingAccess, { rez: [ERRAND_BOY], answer: takeCredit });
  expect(anyOrder(offered(s))).toEqual(
    anyOrder([
      GANKED,
      OTHER,
      server === "hq" ? HQ_RANDOM_CANDIDATE : DISCARDED,
    ]),
  );
  return s;
}

/** Ganked! is accessed and trashed; the Runner may use Eater on Errand Boy. */
function forcedEncounter(server: Server): GameState {
  let s = must(breach(server), { type: "access_card", cardId: GANKED });
  s = pick(s, "trash-encounter");
  expect(s.cards[GANKED]!.zone).toBe("corp:archives");
  s = walk(s, (x) => !!eaterBreak(x), { answer: takeCredit });
  expect(engineIdView(s, "runner").run?.encounter?.iceId).toBe(ERRAND_BOY);
  return s;
}

/** The Runner breaks one subroutine with Eater in that encounter. */
const eaterUsed = (server: Server): GameState => {
  const s = forcedEncounter(server);
  return must(s, eaterBreak(s)!);
};

/**
 * Each state from `s` to the end of the run, or to the first point where a
 * card is offered for access, by passive legal actions.
 */
function toAccessOrEnd(s: GameState): GameState[] {
  const states: GameState[] = [];
  walk(s, (x) => !x.run || choosingAccess(x), {
    answer: takeCredit,
    record: (x) => states.push(x),
  });
  return states;
}

for (const [name, server] of SERVERS) {
  describe(`the Runner uses Eater in the encounter Ganked! makes during a breach of ${name} (CR 7.4.2, 7.3.4, 7.5.4)`, () => {
    it.skip("no card is offered for access for the rest of the run (filed, area 11, CR 7.4.2)", () => {
      expect(offered(toAccessOrEnd(eaterUsed(server)).at(-1)!)).toEqual([]);
    });

    it("choosing a card that was a candidate is refused at every point for the rest of the run (CR 7.4.2)", () => {
      const ids = [OTHER, GANKED, DISCARDED, HQ_RANDOM_CANDIDATE];
      for (const s of toAccessOrEnd(eaterUsed(server))) {
        const accepted = ids.filter(
          (cardId) => applyAction(s, { type: "access_card", cardId }).ok,
        );
        expect(accepted, `accepted at ${s.timingKey}`).toEqual([]);
      }
    });

    it.skip("no seat is shown a candidate from the moment Eater is used (filed, area 11, CR 7.4.2)", () => {
      for (const s of toAccessOrEnd(eaterUsed(server))) {
        for (const seat of SEATS) {
          const run = getPublicView(s, seat).run;
          expect(
            {
              candidates: run?.accessCandidates ?? [],
              zones: run?.accessCandidateZones ?? [],
            },
            `the candidates the ${seat} is shown at ${s.timingKey}`,
          ).toEqual({ candidates: [], zones: [] });
        }
      }
    });

    it.skip("the breach and the run are finished by legal actions, with Ganked! the only card accessed, and the Runner takes their next action (filed, area 11, CR 7.4.2, 7.5.4, 7.5.7)", () => {
      const states = toAccessOrEnd(eaterUsed(server));
      const s = states.at(-1)!;
      expect(s.run && `the run goes on at ${s.timingKey}`).toBeNull();
      const inRun = states.filter((x) => x.run).at(-1)!;
      expect(engineIdView(inRun, "corp").run!.accessedCardIds).toEqual([
        GANKED,
      ]);
      expect(s.servers[server]!.root).toEqual([OTHER]);
      const next = act(s, { type: "basic_gain_credit" });
      expect(next.runner.credits).toBe(s.runner.credits + 1);
    });

    it("control: without using Eater, the other upgrade is offered after the encounter and can be accessed (CR 7.3.4)", () => {
      const s = walk(forcedEncounter(server), choosingAccess, {
        answer: takeCredit,
      });
      expect(anyOrder(offered(s))).toEqual(
        anyOrder(
          server === "hq"
            ? [OTHER, HQ_RANDOM_CANDIDATE]
            : // Ganked! is a new object in Archives (CR 7.4.5, 7.4.6d).
              [OTHER, DISCARDED, GANKED],
        ),
      );
      const accessing = must(s, { type: "access_card", cardId: OTHER });
      expect(engineIdView(accessing, "runner").run!.accessingCardId).toBe(
        OTHER,
      );
    });

    it("control: without using Eater, the run is finished by legal actions with the other cards accessed too (CR 7.3.4)", () => {
      let last = forcedEncounter(server);
      const end = walk(last, (x) => !x.run, {
        // In Archives, Ganked! may ask again: a question for another test.
        answer: (x) =>
          takeCredit(x) ?? optionIds(x).find((id) => id === "decline"),
        record: (x) => {
          if (x.run) last = x;
        },
      });
      expect(end.run).toBeNull();
      const accessed = engineIdView(last, "corp").run!.accessedCardIds;
      expect(accessed).toContain(OTHER);
      expect(accessed.length).toBeGreaterThanOrEqual(3);
    });
  });
}
