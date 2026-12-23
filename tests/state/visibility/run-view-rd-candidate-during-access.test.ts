/**
 * What the run shown to a seat says of the candidate in R&D while the Runner
 * is accessing a card from the deck with accesses left, and that it does not
 * tell which facedown card in Archives is shuffled into R&D then.
 *
 * - CR 7.4.7: "During a breach of R&D, the Runner is presented with 1
 *   candidate from the Corp's deck at a time in turn, working down from the
 *   top of the deck. Cards are made candidates 1 at a time until the access
 *   limit is reached."
 * - CR 7.4.7a: "After the Runner chooses a candidate from the Corp's deck and
 *   whenever any cards enter, leave, or are reordered within the Corp's deck,
 *   all cards in the Corp's deck cease to be candidates. Then, if the random
 *   access limit has not been reached, the topmost eligible card in the deck
 *   becomes a candidate." So the next one is a candidate as soon as the Runner
 *   has chosen a card, not only once that access is over.
 * - CR 7.4.4: once the limit is reached, "no cards in that zone can become
 *   candidates for the remainder of that breach."
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate. Note that the moved card could be a new object, which could be
 *   eligible to become a new candidate if appropriate."
 * - CR 10.2.2a: hidden information "includes facedown cards in play or in
 *   Archives, cards in HQ or R&D". CR 10.2.2b: "A player cannot learn hidden
 *   information without the aid of a game effect, rule, or another player
 *   verbally communicating the information."
 *
 * The Maker's Eye ("Run R&D. If successful, access 2 additional cards when you
 * breach R&D.") makes the random access limit 3 in every game here.
 *
 * Position 1. The breach and each access are legal actions. During the access
 * of the top card, two moves are built with the engine's own `moveCard`,
 * since no printed card found does either in the middle of the access of a
 * card that stays where it is: the facedown upgrade X, a candidate in the
 * root when the breach began, goes to Archives facedown, and then X or Y goes
 * from Archives to a set place in R&D. Y was discarded facedown by a legal
 * action before the run.
 *
 * Position 2. All by legal actions and real cards. The Runner steals the
 * agenda on top of R&D and Leela Patel ("Whenever an agenda is scored or
 * stolen, add 1 unrezzed card to HQ.") returns X from the root. They access
 * Ganked! in the root, and in the encounter it makes, the Corp trashes X from
 * HQ facedown with Moon Pool ("Remove this asset from the game: Trash up to 2
 * cards from HQ. Reveal up to 2 facedown cards in Archives and shuffle them
 * into R&D. ..."), revealing none. Then the Runner accesses Archangel from the
 * deck ("When the Runner accesses this ice anywhere except in Archives, you
 * may pay 3[credit]. If you do, they encounter it."), and in that encounter,
 * during the access, the Corp shuffles X or Y into R&D with Spin Doctor
 * ("Remove this asset from the game: Shuffle up to 2 cards from Archives into
 * R&D.").
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicRunState } from "../../../src/state/types/publicView.js";
import { moveCard } from "../../../src/state/zones.js";
import { anyOrder } from "../../helpers/choices.js";
import { act, corpInstall, endTurn, newGame, rez } from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  atCorpAction,
  must,
  optionIds,
  paidAbility,
  pick,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const MAKERS_EYE = "the-makers-eye-1";
/** In R&D's root when the breach begins, facedown. */
const X = "experiential-data-1";
/** Facedown in Archives when the breach begins. */
const Y = "breaker-bay-grid-1";
/** In R&D's root throughout, facedown. */
const STAYS = "simone-diego-1";
const RD = "corp:rd";
const RD_ROOT = "server:rd:root";
const ARCHIVES = "corp:archives";
const SEATS = ["corp", "runner", "spectator"] as const;
/** The seats that may not see which facedown card moved. */
const NOT_CORP = ["runner", "spectator"] as const;
type Shuffled = typeof X | typeof Y;

const offered = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && offered(s).length > 0;

const access = (s: GameState, cardId: string) =>
  must(s, { type: "access_card", cardId });

/** The access goes on to its end, and play to the next choice of a card. */
const nextChoice = (s: GameState) =>
  walk(must(s, { type: "finish_access" }), choosingAccess);

/** The zones of the candidates each seat is shown, by both lists. */
function expectCandidatesShown(
  s: GameState,
  zones: readonly string[],
  at: string,
): void {
  for (const seat of SEATS) {
    const run = getPublicView(s, seat).run!;
    expect(
      anyOrder((run.accessCandidateZones ?? []).map((e) => e.zone)),
      `the zones of the candidates the ${seat} is shown ${at}`,
    ).toEqual(anyOrder(zones));
    expect(
      run.accessCandidates,
      `the candidates the ${seat} is shown ${at}`,
    ).toHaveLength(zones.length);
  }
}

/** A point in a game where the run shown is compared. */
interface Moment {
  at: string;
  s: GameState;
}

/**
 * The run `seat` is shown at each moment, with the refs that stand for cards
 * renamed in the order the seat first sees them, those of the cards on the
 * table first. So it keeps which places name the same card, at one moment and
 * from one to the next, and drops only the refs' spelling.
 */
function runsShown(
  moments: readonly Moment[],
  seat: (typeof NOT_CORP)[number],
): PublicRunState[] {
  const names = new Map<string, string>();
  const rename = (part: unknown) =>
    JSON.stringify(part).replace(/obj[0-9a-f]{16}/g, (ref) => {
      if (!names.has(ref)) names.set(ref, `<card ${names.size + 1}>`);
      return names.get(ref)!;
    });
  return moments.map(({ s }) => {
    const view = getPublicView(s, seat);
    rename(view.servers);
    return JSON.parse(rename(view.run)) as PublicRunState;
  });
}

/** The Runner and a spectator are shown the same run at every moment. */
function expectSameRuns(play: (shuffled: Shuffled) => Moment[]): void {
  const x = play(X);
  const y = play(Y);
  expect(y.map((m) => m.at)).toEqual(x.map((m) => m.at));
  for (const seat of NOT_CORP) {
    const inX = runsShown(x, seat);
    const inY = runsShown(y, seat);
    x.forEach(({ at }, i) => {
      expect(inX[i], `the run the ${seat} is shown ${at}`).toEqual(inY[i]);
    });
  }
}

// ---------------------------------------------------------------------------
// Position 1
// ---------------------------------------------------------------------------

/** The five cards of R&D when the breach begins, top first. */
const DECK = [1, 2, 3, 4, 5].map((n) => `pad-campaign-${n}`);

/** The Runner breaches R&D by The Maker's Eye, at the first choice of a card. */
function makersEyeBreach(): GameState {
  const fund = "hedge-fund";
  // The mandatory draw is Y, which the Corp discards at the end of its turn,
  // over its hand size.
  let s = newGame({
    hq: ["experiential-data", "simone-diego", ...Array(6).fill(fund)],
    rd: ["breaker-bay-grid", ...Array(5).fill("pad-campaign")],
    grip: ["the-makers-eye"],
  });
  // Before the first action, R&D is those five cards alone.
  setZone(s, RD, DECK);
  // Enough to pay the trash cost of each card accessed, so that each access
  // waits for the Runner's answer; where the credits came from is not tested.
  s.runner.credits = 20;
  s = corpInstall(s, X, { root: "rd" });
  s = corpInstall(s, STAYS, { root: "rd" });
  s = endTurn(s);
  expect(s.cards[Y]).toMatchObject({ zone: ARCHIVES, faceup: false });
  s = act(s, { type: "play_event", cardId: MAKERS_EYE, serverId: "rd" });
  s = walk(s, choosingAccess);
  expect(s.corp.deck).toEqual(DECK);
  return s;
}

/** The Runner is accessing the `n`th card they access from the deck. */
function accessingFromDeck(n: 1 | 2 | 3): GameState {
  let s = access(makersEyeBreach(), DECK[0]!);
  for (let i = 1; i < n; i++) s = access(nextChoice(s), DECK[i]!);
  expect(engineIdView(s, "runner").run!.accessingCardId).toBe(DECK[n - 1]);
  return s;
}

/** X, still facedown, goes from R&D's root to Archives, by the engine's move. */
function xToArchives(before: GameState): GameState {
  const s = structuredClone(before);
  expect(moveCard(s, X, ARCHIVES)).toBe(true);
  expect(s.cards[X]).toMatchObject({ zone: ARCHIVES, faceup: false });
  expect(s.servers["rd"]!.root).toEqual([STAYS]);
  return s;
}

/** `card` goes from Archives to `index` in the deck, by the engine's move. */
function intoDeck(before: GameState, card: Shuffled, index: number): GameState {
  const s = structuredClone(before);
  expect(moveCard(s, card, RD, { index })).toBe(true);
  expect(s.corp.deck.indexOf(card)).toBe(index);
  return s;
}

/** During the `n`th access from the deck, `card` goes into R&D at `index`. */
function movedDuringAccess(
  n: 1 | 2 | 3,
  card: Shuffled,
  index: number,
): Moment[] {
  const accessing = accessingFromDeck(n);
  const left = xToArchives(accessing);
  const entered = intoDeck(left, card, index);
  return [
    { at: "during the access", s: accessing },
    { at: "once the upgrade has left the root", s: left },
    { at: "once a card has entered R&D", s: entered },
    { at: "at the next choice of a card", s: nextChoice(entered) },
  ];
}

const PLACES = [
  ["on top of", 0],
  ["in the middle of", 3],
  ["at the bottom of", 5],
] as const;

const CARDS = [
  ["the card that was a candidate in the root", X],
  ["a card that was in Archives all along", Y],
] as const;

describe("the Runner is accessing a card from R&D in a breach with a random access limit of 3 (CR 7.4.7, 7.4.7a, 7.4.4)", () => {
  for (const [n, nth] of [
    [1, "first"],
    [2, "second"],
  ] as const) {
    it(`during the ${nth} access from the deck, each seat is shown one candidate in R&D and those in the root (CR 7.4.7, 7.4.7a)`, () => {
      expectCandidatesShown(
        accessingFromDeck(n),
        [RD, RD_ROOT, RD_ROOT],
        "during the access",
      );
    });
  }

  it("during the third and last access from the deck, each seat is shown only the candidates in the root (CR 7.4.4, 7.4.7a)", () => {
    expectCandidatesShown(
      accessingFromDeck(3),
      [RD_ROOT, RD_ROOT],
      "during the access",
    );
  });

  it("during the access of an upgrade in the root, each seat is shown one candidate in R&D and the one left in the root (CR 7.4.3, 7.4.7)", () => {
    expectCandidatesShown(
      access(makersEyeBreach(), STAYS),
      [RD, RD_ROOT],
      "during the access",
    );
  });

  it("control: at each choice of a card, the next card of the deck is offered and one candidate in R&D is shown, until the limit is reached (CR 7.4.4, 7.4.7)", () => {
    let s = makersEyeBreach();
    for (const top of DECK.slice(0, 3)) {
      expect(anyOrder(offered(s))).toEqual(anyOrder([top, X, STAYS]));
      expectCandidatesShown(s, [RD, RD_ROOT, RD_ROOT], `before ${top}`);
      s = nextChoice(access(s, top));
    }
    expect(anyOrder(offered(s))).toEqual(anyOrder([X, STAYS]));
    expectCandidatesShown(s, [RD_ROOT, RD_ROOT], "after the third access");
  });
});

describe("a facedown card goes from Archives into R&D while the Runner is accessing a card from the deck (CR 7.4.5, 7.4.7a, 10.2.2a, 10.2.2b)", () => {
  for (const [where, index] of PLACES) {
    it(`put ${where} the deck, the Runner and a spectator are shown the same run whichever card it was (CR 10.2.2a, 10.2.2b)`, () => {
      expectSameRuns((card) => movedDuringAccess(1, card, index));
    });

    for (const [which, card] of CARDS) {
      it(`${which} is put ${where} the deck: one candidate in R&D and the one in the root are shown at once and at the next choice (CR 7.4.5, 7.4.7a)`, () => {
        const [, , entered, choice] = movedDuringAccess(1, card, index);
        for (const { at, s } of [entered!, choice!]) {
          expectCandidatesShown(s, [RD, RD_ROOT], at);
        }
      });

      it(`${which} is put ${where} the deck: the Runner is next offered the topmost card they have not accessed (CR 7.4.7a)`, () => {
        const choice = movedDuringAccess(1, card, index)[3]!.s;
        const topmost = index === 0 ? card : DECK[1]!;
        expect(anyOrder(offered(choice))).toEqual(anyOrder([topmost, STAYS]));
      });

      it(`${which} is put ${where} the deck during the last access from it: no candidate in R&D is shown (CR 7.4.4, 7.4.7a)`, () => {
        const [, , entered, choice] = movedDuringAccess(3, card, index);
        for (const { at, s } of [entered!, choice!]) {
          expectCandidatesShown(s, [RD_ROOT], at);
        }
      });
    }
  }

  it("once the upgrade has gone from the root to Archives, one candidate in R&D and the one in the root are shown (CR 7.4.5)", () => {
    expectCandidatesShown(
      xToArchives(accessingFromDeck(1)),
      [RD, RD_ROOT],
      "once the upgrade has left the root",
    );
  });
});

// ---------------------------------------------------------------------------
// Position 2
// ---------------------------------------------------------------------------

const AGENDA = "hostile-takeover-1";
const ERRAND_BOY = "errand-boy-1";
const GANKED = "ganked-1";
const MOON_POOL = "moon-pool-1";
const SPIN_DOCTOR = "spin-doctor-1";
const ACCESSING = "during the access of Archangel";
const SHUFFLED = "once Spin Doctor has shuffled the card into R&D";
const NEXT = "at the next choice of a card";
const ARCHANGELS = ["archangel-1", "archangel-2", "archangel-3"];

/** Errand Boy: the Corp takes the credit. */
const takeCredit = (s: GameState) =>
  optionIds(s).find((id) => id.startsWith("errand-gain"));

/** In the encounter the access made, the Corp uses `cardId`'s paid ability. */
function corpUses(s: GameState, cardId: string): GameState {
  s = walk(
    s,
    (x) => !!engineIdView(x, "corp").run!.encounter && !!paidAbility(x, cardId),
  );
  return must(s, paidAbility(s, cardId)!);
}

/**
 * The Runner takes a credit with each click, and play goes on to the Corp's
 * first action. After a turn that ended with a discard, the engine opens a
 * choice with the one option "continue" as the Corp's turn begins, which the
 * game builder does not answer.
 */
function toNextCorpTurn(s: GameState): GameState {
  while (s.runner.clicks > 0) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return walk(s, atCorpAction, { answer: () => "continue" });
}

/** The line in the header, with X or Y shuffled into R&D by Spin Doctor. */
function spinDoctorGame(shuffled: Shuffled): Moment[] {
  const fund = "hedge-fund";
  const moments: Moment[] = [];
  const add = (at: string, state: GameState) => moments.push({ at, s: state });
  let s = newGame({
    runnerIdentity: "leela-patel-trained-pragmatist",
    hq: [
      "errand-boy",
      "ganked",
      "experiential-data",
      "moon-pool",
      "spin-doctor",
      "simone-diego",
      fund,
      fund,
    ],
    // The mandatory draw is Y, discarded at the end of the Corp's first turn,
    // over its hand size.
    rd: ["breaker-bay-grid", fund, fund, fund, "hostile-takeover"],
    grip: ["the-makers-eye"],
  });
  for (let i = 0; i < 3; i++) putCard(s, "archangel", RD);
  // Before the first action, R&D is the next turn's draw, the two cards Spin
  // Doctor draws, the agenda and the three Archangels.
  setZone(s, RD, [
    "hedge-fund-3",
    "hedge-fund-4",
    "hedge-fund-5",
    AGENDA,
    ...ARCHANGELS,
  ]);
  // Enough for every rez and for Archangel; where the credits came from is
  // not tested.
  s.corp.credits = 30;
  s = corpInstall(s, ERRAND_BOY, { ice: "rd" });
  s = corpInstall(s, GANKED, { root: "rd" });
  s = corpInstall(s, X, { root: "rd" });
  s = toNextCorpTurn(endTurn(s));
  expect(s.cards[Y]).toMatchObject({ zone: ARCHIVES, faceup: false });
  s = corpInstall(s, STAYS, { root: "rd" });
  s = rez(corpInstall(s, MOON_POOL, "new"), MOON_POOL);
  s = rez(corpInstall(s, SPIN_DOCTOR, "new"), SPIN_DOCTOR);
  s = endTurn(s);

  s = act(s, { type: "play_event", cardId: MAKERS_EYE, serverId: "rd" });
  s = walk(s, choosingAccess, { rez: [ERRAND_BOY], answer: takeCredit });
  expect(s.corp.deck).toEqual([AGENDA, ...ARCHANGELS]);
  add("as the breach begins", s);
  s = access(s, AGENDA);
  s = must(s, { type: "steal_agenda", cardId: AGENDA });
  s = walk(s, choosingAccess, {
    answer: (x) => optionIds(x).find((id) => id.includes(X)),
  });
  expect(s.corp.hand).toContain(X);
  add("once the upgrade is in HQ", s);

  s = pick(access(s, GANKED), "trash-encounter");
  s = corpUses(s, MOON_POOL);
  // Trash X from HQ and no other card, then reveal none.
  s = pick(s, X);
  s = pick(s, "choose-cards-done");
  s = pick(s, "choose-cards-done");
  s = walk(s, choosingAccess, { answer: takeCredit });
  for (const id of [X, Y]) {
    expect(s.cards[id]).toMatchObject({ zone: ARCHIVES, faceup: false });
  }
  add("once the upgrade is in Archives", s);

  const archangel = s.corp.deck[0]!;
  expect(ARCHANGELS).toContain(archangel);
  s = access(s, archangel);
  add(ACCESSING, s);
  s = corpUses(pick(s, "accept"), SPIN_DOCTOR);
  add("during the encounter with Archangel", s);
  s = pick(s, `choose-card:${shuffled}`);
  s = pick(s, "choose-cards-done");
  expect(s.corp.deck).toHaveLength(4);
  expect(s.corp.deck).toContain(shuffled);
  add(SHUFFLED, s);
  add(NEXT, walk(s, choosingAccess));
  return moments;
}

describe("Spin Doctor shuffles a facedown card from Archives into R&D while the Runner is accessing Archangel from the deck, by real cards (CR 7.4.5, 7.4.7a, 10.2.2a, 10.2.2b)", () => {
  it("the Runner and a spectator are shown the same run whichever card it was (CR 10.2.2a, 10.2.2b)", () => {
    expectSameRuns(spinDoctorGame);
  });

  for (const [which, card] of CARDS) {
    it(`${which} is shuffled into R&D: one candidate in R&D and the one in the root are shown at once and at the next choice (CR 7.4.5, 7.4.7a)`, () => {
      const moments = spinDoctorGame(card);
      for (const { at, s } of moments.slice(-2)) {
        expectCandidatesShown(s, [RD, RD_ROOT], at);
      }
      const choice = moments.at(-1)!.s;
      expect(anyOrder(offered(choice))).toEqual(
        anyOrder([choice.corp.deck[0]!, STAYS]),
      );
    });
  }

  it("during the access of Archangel, before the shuffle, one candidate in R&D and the one in the root are shown (CR 7.4.7a)", () => {
    const { at, s } = spinDoctorGame(X).find((m) => m.at === ACCESSING)!;
    expectCandidatesShown(s, [RD, RD_ROOT], at);
  });

  it("control: at each choice of a card before the shuffle, one candidate in R&D and each one left in the root are shown (CR 7.4.5, 7.4.7)", () => {
    const moments = spinDoctorGame(X);
    const zones = [
      [RD, RD_ROOT, RD_ROOT, RD_ROOT],
      // X has gone to HQ.
      [RD, RD_ROOT, RD_ROOT],
      // Ganked! has been accessed and trashed.
      [RD, RD_ROOT],
    ];
    zones.forEach((shown, i) => {
      const { at, s } = moments[i]!;
      expectCandidatesShown(s, shown, at);
    });
  });
});
