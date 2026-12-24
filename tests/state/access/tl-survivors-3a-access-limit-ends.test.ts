/**
 * What the Runner may still access once Flagship's limit ends in the middle
 * of a breach, with a second upgrade in the same root (written from the rules
 * and the printed text alone).
 *
 * Flagship: "Persistent -> During each run against this server, the Runner
 * cannot access more than 1 card other than this upgrade." Cupellation:
 * "Access -> 1[credit]: Host the non-agenda card you are accessing faceup on
 * this program. (If it was installed, it becomes uninstalled.)" The second
 * upgrade is Dedicated Technician Team (trash cost 1), left unrezzed: it says
 * nothing about access. No card gives additional accesses, so the random
 * access limit is 1 (CR 7.3.5a).
 *
 * - CR 7.4.2b: "as long as the Runner has accessed a card during the
 *   indicated run, they are prohibited from accessing other cards during that
 *   run"; it "never affects the random access limit".
 * - CR 7.4.2a: when the prohibition becomes inactive, "for each card in or in
 *   the root of the breached server, if that object had been prohibited from
 *   being accessed by the newly inactive ability, and if no other rule or
 *   effect is applicable that would stop that object from being a candidate,
 *   then that object becomes a candidate."
 * - The other rules that stop one: CR 7.4.3 (a card once chosen "ceases to be
 *   a candidate for the remainder of that breach"), CR 7.4.4 (at the random
 *   access limit "no cards in that zone can become candidates for the
 *   remainder of that breach") and CR 7.4.5 ("If a candidate leaves the
 *   breached server, it ceases to be a candidate").
 * - CR 1.13.2b: hosted on a Runner card, an installed Corp card "becomes
 *   uninstalled". CR 9.12.5a: a persistent ability persists only when the
 *   Runner "trashes a rezzed card they are accessing".
 * - CR 7.3.4a: from HQ the Runner accesses "a random candidate", so HQ is
 *   offered as one random card, not by name.
 */
import { describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE as HQ_RANDOM,
  applyAction,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

const FLAGSHIP = "flagship-1";
const TEAM = "dedicated-technician-team-1";
const CUPELLATION = "cupellation-1";

type Central = "hq" | "rd";

/** The two cards in HQ, and the top two of R&D in order. None can be trashed or stolen. */
const CARDS = {
  hq: ["enigma-1", "hunter-1"],
  rd: ["quandary-1", "tollbooth-1"],
} as const;

/** The offer for the breached server's own first card. */
const FIRST = { hq: HQ_RANDOM, rd: CARDS.rd[0] } as const;

/** The cards the breach offers for access now. */
const offers = (s: GameState): string[] =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

/** A breach in progress, and the cards accessed in it so far, in order. */
interface Breach {
  readonly s: GameState;
  readonly accessed: readonly string[];
}

/**
 * Access `offer`, end the access with `end`, and play on to the next offer
 * or the end of the run.
 */
function access(
  b: Breach,
  offer: string,
  end: Action = { type: "finish_access" },
): Breach {
  const result = applyAction(b.s, { type: "access_card", cardId: offer });
  if (!result.ok) throw new Error(`access ${offer}: ${result.error}`);
  expect(legalActions(result.state)).toContainEqual(end);
  return {
    s: walk(step(result.state, end), (x) => !x.run || offers(x).length > 0),
    accessed: [...b.accessed, result.accessedCardId ?? offer],
  };
}

/** Access Flagship and host it on Cupellation for 1 credit: it is uninstalled, not trashed. */
function hostFlagship(b: Breach): Breach {
  const credits = b.s.runner.credits;
  const after = access(b, FLAGSHIP, {
    type: "access_host_non_agenda_faceup",
    cardId: FLAGSHIP,
  });
  expect(after.s.cards[FLAGSHIP]?.hostId).toBe(CUPELLATION);
  expect(after.s.corp.discardPile).not.toContain(FLAGSHIP);
  expect(after.s.runner.credits).toBe(credits - 1);
  return after;
}

/** The breach is over: nothing is offered, and none of the cards can be accessed. */
function expectBreachOver(b: Breach, server: Central): void {
  expect(offers(b.s)).toEqual([]);
  for (const cardId of [HQ_RANDOM, TEAM, FLAGSHIP, ...CARDS[server]]) {
    expect(
      applyAction(b.s, { type: "access_card", cardId }).ok,
      `access of ${cardId}`,
    ).toBe(false);
  }
}

/**
 * Flagship (rezzed) and Dedicated Technician Team (unrezzed) in the root of
 * `server`, Cupellation installed, and the Runner's run at its breach, with
 * nothing accessed yet.
 */
function breach(server: Central): Breach {
  // The mandatory draw takes Hedge Fund; `setZone` leaves it out of HQ.
  let s = newGame({
    hq: ["flagship", "dedicated-technician-team", "enigma", "hunter"],
    rd: ["hedge-fund", "quandary", "tollbooth", "ice-wall", "ice-wall"],
    grip: ["cupellation"],
  });
  setZone(s, "corp:hq", [FLAGSHIP, TEAM, ...CARDS.hq]);
  // Set directly here and below: how the players got their credits is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, FLAGSHIP, { root: server });
  s = corpInstall(s, TEAM, { root: server });
  s = endTurn(rez(s, FLAGSHIP));
  expect(anyOrder(s.corp.hand)).toEqual(anyOrder([...CARDS.hq]));
  expect(s.corp.deck.slice(0, 2)).toEqual([...CARDS.rd]);
  s = runnerInstall(s, CUPELLATION);
  s.runner.credits = 20;
  s = act(s, { type: "basic_run", serverId: server });
  s = walk(s, (x) => !x.run || offers(x).length > 0);
  expect(anyOrder(offers(s))).toEqual(
    anyOrder([FIRST[server], TEAM, FLAGSHIP]),
  );
  return { s, accessed: [] };
}

/** Access the server's own card first; then only Flagship is offered (CR 7.4.2b). */
function serverCardFirst(server: Central): Breach {
  const b = access(breach(server), FIRST[server]);
  if (server === "hq") expect(CARDS.hq).toContain(b.accessed[0]);
  else expect(b.accessed).toEqual([CARDS.rd[0]]);
  expect(offers(b.s)).toEqual([FLAGSHIP]);
  return b;
}

describe.each([
  { server: "rd", name: "R&D", card: "the top card of R&D" },
  { server: "hq", name: "HQ", card: "a random card in HQ" },
] as const)(
  "Flagship's limit in the root of $name with a second upgrade there (CR 7.4.2a, 7.4.2b)",
  ({ server, name, card }) => {
    it.skip(`${card}, then Flagship hosted on Cupellation: only the second upgrade is offered, then nothing, so 3 cards are accessed and no second card of ${name} (filed, area 11, CR 7.4.2a)`, () => {
      const first = serverCardFirst(server);
      let b = hostFlagship(first);
      expect(offers(b.s)).toEqual([TEAM]);
      b = access(b, TEAM);
      expectBreachOver(b, server);
      expect(b.accessed).toEqual([first.accessed[0], FLAGSHIP, TEAM]);
    });

    // Kept apart from the hosting tests below, so that a failure here does not
    // hide what is offered once Flagship is hosted. The same with the upgrade
    // left in the root is in tl-survivors-3a-access-limits-flagship.test.ts.
    it.skipIf(server === "rd")(
      `the second upgrade accessed and trashed first: it is the 1 card other than Flagship, so only Flagship is offered next, not ${card} (CR 7.4.2, 7.4.2b) (on R&D: filed, area 11)`,
      () => {
        const b = access(breach(server), TEAM, {
          type: "trash_accessed",
          cardId: TEAM,
        });
        expect(offers(b.s)).toEqual([FLAGSHIP]);
      },
    );

    it(`the second upgrade, then Flagship hosted: only ${card} is offered, and the second upgrade is not offered again (CR 7.4.2a, 7.4.3)`, () => {
      let b = access(breach(server), TEAM);
      b = hostFlagship(b);
      expect(offers(b.s)).toEqual([FIRST[server]]);
      b = access(b, FIRST[server]);
      expectBreachOver(b, server);
      expect(b.accessed.slice(0, 2)).toEqual([TEAM, FLAGSHIP]);
      expect(b.accessed).toHaveLength(3);
      expect(CARDS[server]).toContain(b.accessed[2]);
    });

    it(`the second upgrade accessed and trashed, then Flagship hosted: only ${card} is offered, and the upgrade now in Archives is not (CR 7.4.2a, 7.4.5)`, () => {
      let b = access(breach(server), TEAM, {
        type: "trash_accessed",
        cardId: TEAM,
      });
      expect(b.s.corp.discardPile).toEqual([TEAM]);
      b = hostFlagship(b);
      expect(offers(b.s)).toEqual([FIRST[server]]);
      b = access(b, FIRST[server]);
      expectBreachOver(b, server);
      expect(b.accessed.slice(0, 2)).toEqual([TEAM, FLAGSHIP]);
      expect(b.accessed).toHaveLength(3);
      expect(CARDS[server]).toContain(b.accessed[2]);
    });

    it(`control: ${card}, then Flagship accessed and left in the root: nothing more is offered, and the second upgrade is never accessed (CR 7.4.2, 7.4.2b)`, () => {
      const first = serverCardFirst(server);
      const b = access(first, FLAGSHIP);
      expectBreachOver(b, server);
      expect(b.accessed).toEqual([first.accessed[0], FLAGSHIP]);
      expect(b.s.cards[FLAGSHIP]?.zone).toBe(`server:${server}:root`);
    });

    it(`control: ${card}, then Flagship accessed and trashed: its limit persists, so nothing more is offered (CR 9.12.5a, 7.4.2b)`, () => {
      const first = serverCardFirst(server);
      const b = access(first, FLAGSHIP, {
        type: "trash_accessed",
        cardId: FLAGSHIP,
      });
      expect(b.s.corp.discardPile).toEqual([FLAGSHIP]);
      expectBreachOver(b, server);
      expect(b.accessed).toEqual([first.accessed[0], FLAGSHIP]);
      expect(b.s.cards[TEAM]?.zone).toBe(`server:${server}:root`);
    });
  },
);
