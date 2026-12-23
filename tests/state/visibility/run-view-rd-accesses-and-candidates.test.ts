/**
 * What the run shown to a seat says of the cards accessed in R&D, and of the
 * candidates in R&D when an upgrade goes from its root into the deck.
 *
 * The accessed card (every step a legal action by real cards): the Runner
 * accesses the top card of R&D and leaves it there, then accesses Ganked! in
 * its root, and the Corp has them encounter Errand Boy. In that encounter the
 * Corp removes Spin Doctor from the game, choosing no card in Archives, which
 * still shuffles R&D (its ruling of 2021-10-11), and draws both cards left in
 * R&D with Errand Boy's subroutines.
 *
 * - CR 7.1.2: "While the Runner is accessing a card, the Corp is allowed to
 *   look at it as well, except when the card is being accessed from R&D."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object." CR 1.12.3: "A card that moves from its location to
 *   a hidden or secret location becomes a new object, even if the new
 *   location is in the same zone."
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid of
 *   a game effect, rule, or another player verbally communicating the
 *   information."
 *
 * The candidates: CR 7.4.5: "If a candidate leaves the breached server, it
 * ceases to be a candidate. Note that the moved card could be a new object,
 * which could be eligible to become a new candidate if appropriate."
 * CR 7.4.7a: "whenever any cards enter, leave, or are reordered within the
 * Corp's deck, all cards in the Corp's deck cease to be candidates. Then, if
 * the random access limit has not been reached, the topmost eligible card in
 * the deck becomes a candidate."
 *
 * No printed card found moves an upgrade straight from R&D's root into R&D
 * during a breach of it (Because I Can and Analog Dreamers do so instead of
 * a breach). So that one move is built, in a breach reached by legal actions:
 * with the engine's own `moveCard`, to a set place in the deck, and with its
 * own shuffle of an installed card into R&D, opened as a choice
 * (`openAsChoice`). One line is real throughout: Cyberdex Virus Suite is
 * trashed by its own ability, and Spin Doctor shuffles it into R&D.
 *
 * Cards: Ganked! ("When the Runner accesses this upgrade, you may trash it to
 * choose a rezzed piece of ice protecting this server. The Runner encounters
 * that ice."), Errand Boy (three times "[subroutine] The Corp gains 1[credit]
 * or draws 1 card."), Spin Doctor ("When you rez this asset, draw 2 cards.
 * Remove this asset from the game: Shuffle up to 2 cards from Archives into
 * R&D."), Cyberdex Virus Suite ("[trash]: Purge virus counters."), Legwork
 * ("access 2 additional cards when you breach HQ"), Leela Patel ("Whenever an
 * agenda is scored or stolen, add 1 unrezzed card to HQ."), Poétrï Luxury
 * Brands ("Whenever an agenda is stolen, you may install 1 non-agenda card
 * from HQ.").
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  fx,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { moveCard } from "../../../src/state/zones.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  drive,
  must,
  openAsChoice,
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

const ERRAND_BOY = "errand-boy-1";
const GANKED = "ganked-1";
const SPIN_DOCTOR = "spin-doctor-1";
const X = "experiential-data-1";
const Y = "heinlein-grid-1";
const Z = "simone-diego-1";
const RD = "corp:rd";
const RD_ROOT = "server:rd:root";

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && legalActions(s).some((a) => a.type === "access_card");

const offered = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

/** Errand Boy: the Corp takes the credit. */
const takeCredit = (s: GameState) =>
  optionIds(s).find((id) => id.startsWith("errand-gain"));

/** The Runner runs R&D, protected by Errand Boy, to the choice of a card. */
const breachRd = (s: GameState) =>
  walk(act(s, { type: "basic_run", serverId: "rd" }), choosingAccess, {
    rez: [ERRAND_BOY],
    answer: takeCredit,
  });

/** The Runner accesses Ganked!, and the Corp has them encounter Errand Boy. */
function encounterByGanked(s: GameState): GameState {
  s = pick(must(s, { type: "access_card", cardId: GANKED }), "trash-encounter");
  s = walk(s, (x) => x.timingKey === "run.encounterPaw", {
    answer: (x) => optionIds(x).find((id) => id.includes(ERRAND_BOY)),
  });
  expect(s.cards[GANKED]!.zone).toBe("corp:archives");
  return s;
}

/** In the encounter's window, the Corp uses `cardId`'s paid ability. */
function corpUses(s: GameState, cardId: string): GameState {
  s = walk(s, (x) => !!paidAbility(x, cardId));
  expect(s.timingKey).toBe("run.encounterPaw");
  return must(s, paidAbility(s, cardId)!);
}

/** A point in a game where views are compared. */
interface Moment {
  at: string;
  s: GameState;
}

const SHUFFLED = "after R&D is shuffled";
const ONE_DRAWN = "after the Corp draws one card";
const BOTH_DRAWN = "after the Corp draws both cards";

/** The line in the header, with `accessed` on top of R&D over `other`. */
function rdAccessGame(accessed: "x" | "y"): Moment[] {
  const [top, under] = accessed === "x" ? [X, Y] : [Y, X];
  const moments: Moment[] = [];
  let s = newGame({
    hq: ["errand-boy", "ganked", "spin-doctor"],
    // The mandatory draw, the two cards Spin Doctor draws, then X and Y.
    rd: [
      "hedge-fund",
      "hedge-fund",
      "hedge-fund",
      "experiential-data",
      "heinlein-grid",
    ],
  });
  // Before the first action, R&D is those four cards alone.
  setZone(s, RD, ["hedge-fund-2", "hedge-fund-3", top, under]);
  // Enough to rez Errand Boy; where the credits came from is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, ERRAND_BOY, { ice: "rd" });
  s = corpInstall(s, GANKED, { root: "rd" });
  s = rez(corpInstall(s, SPIN_DOCTOR, "new"), SPIN_DOCTOR);
  s = breachRd(endTurn(s));
  expect(s.corp.deck).toEqual([top, under]);
  moments.push({ at: "as the breach begins", s });

  s = must(s, { type: "access_card", cardId: top });
  moments.push({ at: "during the access in R&D", s });
  s = walk(must(s, { type: "finish_access" }), choosingAccess);
  moments.push({ at: "after the access in R&D", s });
  s = encounterByGanked(s);
  moments.push({ at: "as the encounter begins", s });

  s = pick(corpUses(s, SPIN_DOCTOR), "choose-cards-done");
  expect([...s.corp.deck].sort()).toEqual([X, Y]);
  moments.push({ at: SHUFFLED, s });
  s = walk(s, (x) => optionIds(x).includes("errand-draw-1"));
  s = pick(s, "errand-draw-1");
  moments.push({ at: ONE_DRAWN, s });
  s = pick(s, "errand-draw-2");
  expect(s.corp.deck).toEqual([]);
  expect(s.corp.hand).toEqual(expect.arrayContaining([X, Y]));
  moments.push({ at: BOTH_DRAWN, s });
  return moments;
}

const momentOf = (moments: readonly Moment[], at: string): GameState => {
  const moment = moments.find((m) => m.at === at);
  if (!moment) throw new Error(`no moment "${at}"`);
  return moment.s;
};

/**
 * The run the Corp is shown, with each ref that stands for a card in its
 * view read as that card, and any other ref only as an unknown object.
 */
const corpRun = (s: GameState): unknown =>
  JSON.parse(
    JSON.stringify(engineIdView(s, "corp").run).replace(
      /obj[0-9a-f]{16}/g,
      "<unknown object>",
    ),
  );

describe("a card the Runner accessed in R&D and left there is shuffled into R&D and drawn: the run the Corp is shown does not tell which card in HQ it is (CR 7.1.2, 1.12.1, 1.12.3, 10.2.2b)", () => {
  it("with both cards of R&D in HQ, the Corp is shown the same run whichever of the two was accessed (CR 7.1.2, 10.2.2b)", () => {
    const x = momentOf(rdAccessGame("x"), BOTH_DRAWN);
    const y = momentOf(rdAccessGame("y"), BOTH_DRAWN);
    expect(corpRun(y)).toEqual(corpRun(x));
  });

  it("no ref the Corp is shown for the card accessed in R&D, at any point of the run, is the ref of a card in its hand (CR 7.1.2, 1.12.1, 10.2.2b)", () => {
    for (const accessed of ["x", "y"] as const) {
      const moments = rdAccessGame(accessed);
      const hand: unknown[] = getPublicView(
        momentOf(moments, BOTH_DRAWN),
        "corp",
      ).self.hand;
      expect(hand.length).toBeGreaterThanOrEqual(2);
      for (const { at, s } of moments.slice(1)) {
        const run = getPublicView(s, "corp").run!;
        const refs = [
          run.accessedCardIds[0],
          ...(run.accessedCardZones ?? [])
            .filter((e) => e.zone === RD)
            .map((e) => e.cardId),
        ].filter((ref) => ref !== null);
        for (const ref of refs) {
          expect(hand, `the ref shown ${at}`).not.toContain(ref);
        }
      }
    }
  });

  it("control: at every point after the access in R&D, the Corp is still shown that there was one, with its zone (CR 7.1.2)", () => {
    for (const accessed of ["x", "y"] as const) {
      for (const { at, s } of rdAccessGame(accessed).slice(1)) {
        const run = getPublicView(s, "corp").run!;
        const zones = run.accessedCardZones!.map((e) => e.zone);
        expect(
          zones.filter((zone) => zone === RD),
          at,
        ).toHaveLength(1);
        expect(run.accessedCardIds, at).toHaveLength(zones.length);
      }
    }
  });

  it("control: up to the shuffle, the Corp is shown the same run whichever card was accessed (CR 7.1.2, 10.2.2b)", () => {
    const x = rdAccessGame("x");
    const y = rdAccessGame("y");
    for (const { at, s } of x.slice(
      0,
      x.findIndex((m) => m.at === SHUFFLED) + 1,
    )) {
      expect(corpRun(momentOf(y, at)), at).toEqual(corpRun(s));
    }
  });

  it("control: Ganked!, accessed in the root of R&D, is still named to the Corp once it is in Archives (CR 7.1.2)", () => {
    const s = momentOf(rdAccessGame("x"), "as the encounter begins");
    const run = engineIdView(s, "corp").run!;
    expect(run.accessedCardIds).toContain(GANKED);
    expect(run.accessedCardZones).toContainEqual({
      cardId: GANKED,
      zone: RD_ROOT,
    });
  });

  it("control: a card accessed in HQ and one accessed in its root are still named to the Corp after the first is installed and the second is back in HQ (CR 7.1.2)", () => {
    let s = newGame({
      corpIdentity: "poetri-luxury-brands-all-the-rage",
      runnerIdentity: "leela-patel-trained-pragmatist",
      hq: ["experiential-data", "heinlein-grid", "hostile-takeover"],
      grip: ["legwork"],
    });
    s = endTurn(corpInstall(s, X, { root: "hq" }));
    s = act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" });
    s = walk(s, choosingAccess);
    s = must(s, { type: "access_card", cardId: X });
    s = walk(must(s, { type: "finish_access" }), choosingAccess);
    s = accessFromHq(s, Y);
    s = walk(must(s, { type: "finish_access" }), choosingAccess);
    s = accessFromHq(s, "hostile-takeover-1");
    s = must(
      s,
      legalActions(s).find((a) => a.type === "steal_agenda")!,
    );
    // X is the only unrezzed card, so Leela may not have to choose.
    if (s.pendingChoice?.chooser === "runner") s = pick(s, X);
    s = pick(
      drive(s, () => false),
      `choose-card:${Y}`,
    );
    s = pick(s, "install-dest:hq");
    expect(s.corp.hand).toContain(X);
    expect(s.servers["hq"]!.root).toEqual([Y]);
    const run = engineIdView(s, "corp").run!;
    expect(run.accessedCardIds).toEqual(expect.arrayContaining([X, Y]));
    expect(run.accessedCardZones).toEqual(
      expect.arrayContaining([
        { cardId: X, zone: "server:hq:root" },
        { cardId: Y, zone: "corp:hq" },
      ]),
    );
  });
});

const SEATS = ["corp", "runner", "spectator"] as const;

/** The zones of the candidates each seat is shown, by both lists. */
function expectCandidatesShown(s: GameState, zones: readonly string[]): void {
  for (const seat of SEATS) {
    const run = getPublicView(s, seat).run!;
    expect(
      run.accessCandidateZones?.map((e) => e.zone as string).sort(),
      `the zones of the candidates the ${seat} is shown`,
    ).toEqual([...zones].sort());
    expect(
      run.accessCandidates,
      `the candidates the ${seat} is shown`,
    ).toHaveLength(zones.length);
  }
}

/**
 * The Runner breaches R&D with X and Z in its root and four cards in the
 * deck, by legal actions. Stops at the first choice of a card.
 */
function rdBreach(): GameState {
  const fund = "hedge-fund";
  // The first is the mandatory draw.
  let s = newGame({
    hq: ["experiential-data", "simone-diego"],
    rd: [fund, fund, fund, fund, fund],
  });
  // Before the first action, R&D is the other four alone.
  setZone(s, RD, s.corp.deck.slice(0, 4));
  s = corpInstall(s, X, { root: "rd" });
  s = corpInstall(s, Z, { root: "rd" });
  s = act(endTurn(s), { type: "basic_run", serverId: "rd" });
  s = walk(s, choosingAccess);
  expect(s.corp.deck).toHaveLength(4);
  return s;
}

const PLACES = [
  ["on top of", 0],
  ["in the middle of", 2],
  ["at the bottom of", 4],
] as const;

/** X goes from R&D's root to `index` in the deck, by the engine's move. */
function moveIntoDeck(before: GameState, index: number): GameState {
  const s = structuredClone(before);
  expect(moveCard(s, X, RD, { index })).toBe(true);
  expect(s.corp.deck.indexOf(X)).toBe(index);
  expect(s.servers["rd"]!.root).toEqual([Z]);
  return s;
}

/** X is shuffled from R&D's root into R&D by the engine's own effect. */
function shuffledByEffect(): GameState {
  let s = structuredClone(rdBreach());
  openAsChoice(s, X, "shuffle", fx.do({ kind: "shuffle_into_rd", cardId: X }));
  s = pick(s, "shuffle");
  expect(s.corp.deck).toContain(X);
  expect(s.servers["rd"]!.root).toEqual([Z]);
  return s;
}

/**
 * By real cards and legal actions: in the encounter Ganked! makes, the Corp
 * trashes the rezzed Cyberdex Virus Suite, a candidate in R&D's root, by its
 * own ability, and shuffles it into R&D with Spin Doctor. Z stays in the root.
 */
function virusSuiteGame() {
  const CVS = "cyberdex-virus-suite-1";
  let s = newGame({
    hq: ["errand-boy", "ganked", "spin-doctor", "cyberdex-virus-suite"],
    rd: ["simone-diego"],
  });
  // Enough to rez Errand Boy and Cyberdex Virus Suite; where the credits
  // came from is not tested.
  s.corp.credits = 20;
  s = corpInstall(s, ERRAND_BOY, { ice: "rd" });
  s = corpInstall(s, GANKED, { root: "rd" });
  s = corpInstall(s, Z, { root: "rd" });
  s = toCorpAction(endTurn(s));
  s = rez(corpInstall(s, CVS, { root: "rd" }), CVS);
  s = rez(corpInstall(s, SPIN_DOCTOR, "new"), SPIN_DOCTOR);
  const encounter = encounterByGanked(breachRd(endTurn(s)));
  const trashed = corpUses(encounter, CVS);
  expect(trashed.cards[CVS]!.zone).toBe("corp:archives");
  s = pick(corpUses(trashed, SPIN_DOCTOR), `choose-card:${CVS}`);
  const shuffled = pick(s, "choose-cards-done");
  expect(shuffled.corp.deck).toContain(CVS);
  expect(shuffled.servers["rd"]!.root).toEqual([Z]);
  return { encounter, trashed, shuffled };
}

describe("an upgrade that is a candidate in R&D's root goes into the deck during the breach: the shown run lists one card of the deck and the cards still in the root (CR 7.4.5, 7.4.7a, 1.12.1)", () => {
  for (const [where, index] of PLACES) {
    it(`at once when it is put ${where} the deck (CR 7.4.5, 7.4.7a)`, () => {
      expectCandidatesShown(moveIntoDeck(rdBreach(), index), [RD, RD_ROOT]);
    });

    it(`at once when it is put ${where} the deck, the Runner is offered the top card and the card still in the root (CR 7.4.5, 7.4.7a)`, () => {
      const s = moveIntoDeck(rdBreach(), index);
      expect(offered(s).sort()).toEqual([s.corp.deck[0]!, Z].sort());
    });

    it(`at once when it is put ${where} the deck after the one access from the deck, no card of the deck is listed (CR 7.4.5, 7.4.7a)`, () => {
      let s = rdBreach();
      s = must(s, { type: "access_card", cardId: s.corp.deck[0]! });
      s = walk(s, choosingAccess);
      expect(s.run!.accessedCardIds).toEqual([s.corp.deck[0]]);
      expectCandidatesShown(s, [RD_ROOT, RD_ROOT]);
      expectCandidatesShown(moveIntoDeck(s, index), [RD_ROOT]);
    });
  }

  it("when an effect shuffles it into R&D (CR 7.4.5, 7.4.7a)", () => {
    expectCandidatesShown(shuffledByEffect(), [RD, RD_ROOT]);
  });

  it("when an effect shuffles it into R&D, the Runner is offered the top card and the card still in the root (CR 7.4.5, 7.4.7a)", () => {
    const s = shuffledByEffect();
    expect(offered(s).sort()).toEqual([s.corp.deck[0]!, Z].sort());
  });

  it("when Cyberdex Virus Suite is trashed by its own ability and Spin Doctor shuffles it into R&D, by real cards (CR 7.4.5, 7.4.7a)", () => {
    expectCandidatesShown(virusSuiteGame().shuffled, [RD, RD_ROOT]);
  });

  it("control: Cyberdex Virus Suite is listed until it is trashed, and not once it is in Archives (CR 7.4.5)", () => {
    const { encounter, trashed } = virusSuiteGame();
    expectCandidatesShown(encounter, [RD, RD_ROOT, RD_ROOT]);
    expectCandidatesShown(trashed, [RD, RD_ROOT]);
  });

  it("control: at the next choice of a card, after Cyberdex Virus Suite was shuffled into R&D, one card of the deck and the card still in the root are listed (CR 7.4.7a)", () => {
    const s = walk(virusSuiteGame().shuffled, choosingAccess, {
      answer: takeCredit,
    });
    expectCandidatesShown(s, [RD, RD_ROOT]);
    expect(offered(s).sort()).toEqual([s.corp.deck[0]!, Z].sort());
  });

  it("control: while the upgrades stay in the root, both are listed beside one card of the deck (CR 7.4.7a)", () => {
    const s = rdBreach();
    expectCandidatesShown(s, [RD, RD_ROOT, RD_ROOT]);
    expect(offered(s).sort()).toEqual([s.corp.deck[0]!, X, Z].sort());
  });
});
