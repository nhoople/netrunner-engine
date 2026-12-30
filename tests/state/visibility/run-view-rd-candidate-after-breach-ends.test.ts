/**
 * What the run shown to a seat says of the candidates for access once the
 * breach is over, or once the last card of a set number has been chosen
 * (written from the rules and the printed text alone).
 *
 * - CR 6.1.4: when an effect ends the run, "The game immediately moves from
 *   the current timing point to step 6.9.6, the Run Ends Phase."
 * - CR 6.1.4a: "If a run is in progress, an instruction to end the run also
 *   ends any breach and/or access taking place."
 * - CR 7.4.7a: "After the Runner chooses a candidate from the Corp's deck
 *   [...] all cards in the Corp's deck cease to be candidates. Then, if the
 *   random access limit has not been reached, the topmost eligible card in
 *   the deck becomes a candidate."
 * - CR 7.1.10: Counter Surveillance's accesses follow "the normal rules for
 *   breaching that server except: there is no random access limit if the
 *   server is HQ or R&D; and the procedure ends once the designated number of
 *   cards have been chosen for access."
 * - CR 10.3.1j: "If a server is being breached and 1 or more cards entered the
 *   root of that server since the previous checkpoint, for each such card, the
 *   Runner declares whether or not it becomes a candidate for access in this
 *   breach."
 *
 * Position 1. The Maker's Eye ("Run R&D. If successful, access 2 additional
 * cards when you breach R&D.") makes the limit 3. The Runner breaks Ice Wall
 * with Boomerang, and accesses Ganked! from the top of the deck ("When the
 * Runner accesses this upgrade, you may trash it to choose a rezzed piece of
 * ice protecting this server. The Runner encounters that ice."). The Corp
 * chooses Ice Wall ("[subroutine] End the run."), now unbroken, or in the
 * control Errand Boy, which does not end the run. Boomerang ("When this run
 * ends, if it was successful, you may shuffle 1 copy of Boomerang from your
 * heap into your stack.") asks the Runner in the Run Ends Phase.
 *
 * Position 2. The same, with Howler as the outermost ice ("You may install
 * and rez 1 piece of bioroid ice [...]. When this run ends, if you installed
 * a piece of ice this way, trash this ice and derez the ice you installed.")
 * and Ob Superheavy Logistics as the Corp ("Once per turn -> When you trash a
 * rezzed card, except during installation, you may search R&D for 1 card with
 * a printed rez cost exactly 1[credit] less than the trashed card's printed
 * rez cost. Install and rez the card you found, ignoring credit costs."). As
 * the run ends, Howler (rez cost 1) finds Breaker Bay Grid (0) for R&D's
 * root. In the control the Corp instead trashes Cyberdex Virus Suite (3,
 * "[trash]: Purge virus counters.") during the encounter in the breach, and
 * finds Experiential Data (2).
 *
 * Position 3. The Runner uses Counter Surveillance ("Run any server. If
 * successful, instead of breaching the attacked server, pay X[credit] if
 * able, where X is equal to the number of tags you have. If you do, choose a
 * number less than or equal to X. Access that many cards in and/or in the
 * root of the attacked server.") on R&D with an upgrade in its root.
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
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";
import {
  atRunnerAction,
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

const ICE_WALL = "ice-wall-1";
const ERRAND_BOY = "errand-boy-1";
const HOWLER = "howler-1";
const FAIRCHILD = "fairchild-1-0-1";
const GANKED = "ganked-1";
const BOOMERANG = "boomerang-1";
const MAKERS_EYE = "the-makers-eye-1";
const SURVEILLANCE = "counter-surveillance-1";
const VIRUS_SUITE = "cyberdex-virus-suite-1";
/** In R&D's root when the breach begins, never accessed in position 1. */
const UPGRADE = "simone-diego-1";
/** The deck's cards under Ganked!, top first; from the top in position 3. */
const [NEXT, THIRD] = ["pad-campaign-1", "pad-campaign-2"] as const;
const RD = "corp:rd";
const RD_ROOT = "server:rd:root";
const SEATS = ["corp", "runner", "spectator"] as const;

const offered = (s: GameState) =>
  legalActions(s).flatMap((a) => (a.type === "access_card" ? [a.cardId] : []));

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && offered(s).length > 0;

const access = (s: GameState, cardId: string) =>
  must(s, { type: "access_card", cardId });

const encountering = (s: GameState, iceId: string) =>
  s.run !== null &&
  engineIdView(s, "corp").run!.encounter?.iceId === iceId &&
  !s.pendingChoice;

/** What each seat's run shows: how many candidates, and the zone of each. */
const candidatesShown = (s: GameState) =>
  Object.fromEntries(
    SEATS.map((seat) => {
      const run = getPublicView(s, seat).run!;
      return [
        seat,
        {
          candidates: run.accessCandidates.length,
          zones: anyOrder((run.accessCandidateZones ?? []).map((e) => e.zone)),
        },
      ];
    }),
  );

/** The same candidates, one in each of `zones`, for all three seats. */
const everySeat = (zones: readonly string[]) =>
  Object.fromEntries(
    SEATS.map((seat) => [
      seat,
      { candidates: zones.length, zones: anyOrder(zones) },
    ]),
  );

/**
 * The answers on the way that no test is about: the Corp takes Errand Boy's
 * credits and installs Fairchild 1.0 with Howler, the Runner pays for
 * Fairchild 1.0's subroutines, and declines an offer to bypass the ice.
 */
function onTheWay(s: GameState): string | undefined {
  const ids = optionIds(s);
  if (ids.includes("bypass")) return "decline";
  return ids.find((id) =>
    /^errand-gain|^choose-card:fairchild|^install-dest:rd$|pay/.test(id),
  );
}

// ---------------------------------------------------------------------------
// Positions 1 and 2: the run is ended in the middle of a breach
// ---------------------------------------------------------------------------

interface Board {
  /** The ice outside Ice Wall. */
  outer: "errand-boy" | "howler";
  /** The upgrade in R&D's root, if any. */
  root?: "simone-diego" | "cyberdex-virus-suite";
  corpIdentity?: string;
}

/** The Runner accesses Ganked!, the first of 3 cards; the Corp may trash it. */
function accessingGanked({ outer, root, corpIdentity }: Board): GameState {
  let s = newGame({
    corpIdentity,
    hq: ["ice-wall", outer, "fairchild-1-0", ...(root ? [root] : [])],
    // The first card is the Corp's mandatory draw.
    rd: [
      "hedge-fund",
      "ganked",
      ...Array(5).fill("pad-campaign"),
      "breaker-bay-grid",
      "experiential-data",
    ],
    grip: ["boomerang", "the-makers-eye"],
  });
  // Enough for every install, rez and subroutine; where the credits came
  // from is not tested.
  s.corp.credits = 20;
  s.runner.credits = 20;
  s = corpInstall(s, ICE_WALL, { ice: "rd" });
  s = corpInstall(s, `${outer}-1`, { ice: "rd" });
  if (root) s = corpInstall(s, `${root}-1`, { root: "rd" });
  if (root === "cyberdex-virus-suite") s = rez(s, VIRUS_SUITE);
  s = runnerInstall(endTurn(s), BOOMERANG);
  s = pick(s, `chosen-ice:${ICE_WALL}`);
  s = act(s, { type: "play_event", cardId: MAKERS_EYE, serverId: "rd" });
  const passive = {
    rez: [ICE_WALL, `${outer}-1`],
    answer: onTheWay,
  };
  s = walk(
    s,
    (x) => encountering(x, ICE_WALL) && !!paidAbility(x, BOOMERANG),
    passive,
  );
  s = must(s, paidAbility(s, BOOMERANG)!);
  s = walk(s, choosingAccess, passive);
  expect(anyOrder(offered(s))).toEqual(
    anyOrder([GANKED, ...(root ? [`${root}-1`] : [])]),
  );
  return access(s, GANKED);
}

/** The Corp trashes Ganked!, and the Runner encounters `iceId`. */
function forcedEncounter(board: Board, iceId: string): GameState {
  let s = pick(accessingGanked(board), "trash-encounter");
  s = walk(s, (x) => encountering(x, iceId), {
    answer: (x) =>
      optionIds(x).find((id) => id === `ganked-encounter:${iceId}`),
  });
  expect(s.cards[GANKED]!.zone).toBe("corp:archives");
  return s;
}

const askedOfBoomerang = (s: GameState) =>
  optionIds(s).includes(`shuffle-heap:${BOOMERANG}`);

/** Ice Wall ends the run, and Boomerang asks the Runner as the run ends. */
function runEnded(board: Board): GameState {
  const s = walk(forcedEncounter(board, ICE_WALL), askedOfBoomerang);
  for (const seat of SEATS) {
    expect(getPublicView(s, seat).run!.phase).toBe("run_ends");
  }
  return s;
}

const NO_ROOT: Board = { outer: "errand-boy" };
const WITH_ROOT: Board = { outer: "errand-boy", root: "simone-diego" };

describe("the run is ended during a breach of R&D with accesses left, by ice Ganked! makes the Runner encounter (CR 6.1.4, 6.1.4a)", () => {
  it("in the Run Ends Phase, no seat is shown a candidate in the deck (CR 6.1.4a, 7.4.7a)", () => {
    expect(
      candidatesShown(runEnded(NO_ROOT)),
      "the candidates shown in the Run Ends Phase",
    ).toEqual(everySeat([]));
  });

  it("in the Run Ends Phase, no seat is shown an upgrade in the root that was a candidate and not accessed, nor a card of the deck (CR 6.1.4a)", () => {
    const s = runEnded(WITH_ROOT);
    expect(s.servers["rd"]!.root).toEqual([UPGRADE]);
    expect(
      candidatesShown(s),
      "the candidates shown in the Run Ends Phase",
    ).toEqual(everySeat([]));
  });

  it("control: while the Runner encounters Ice Wall, before it ends the run, the next card of the deck and the upgrade are shown as candidates (CR 7.4.7a)", () => {
    expect(candidatesShown(forcedEncounter(WITH_ROOT, ICE_WALL))).toEqual(
      everySeat([RD, RD_ROOT]),
    );
  });

  it("control: an encounter that does not end the run leaves the breach in progress, and the next card of the deck is shown and offered (CR 7.3.4, 7.4.7a)", () => {
    for (const [board, zones, cards] of [
      [NO_ROOT, [RD], [NEXT]],
      [WITH_ROOT, [RD, RD_ROOT], [NEXT, UPGRADE]],
    ] as const) {
      const encounter = forcedEncounter(board, ERRAND_BOY);
      expect(candidatesShown(encounter)).toEqual(everySeat(zones));
      const choice = walk(encounter, choosingAccess, { answer: onTheWay });
      expect(candidatesShown(choice)).toEqual(everySeat(zones));
      expect(anyOrder(offered(choice))).toEqual(anyOrder(cards));
    }
  });
});

const OB: Board = {
  outer: "howler",
  root: "cyberdex-virus-suite",
  corpIdentity: "ob-superheavy-logistics-extract-export-excel",
};

/** Ob finds `cardId` and installs it in R&D's root, trashing nothing there. */
function obInstalls(s: GameState, cardId: string): GameState {
  s = pick(s, "search");
  s = pick(s, `choose-card:${cardId}`);
  s = must(s, {
    type: "choose_option",
    optionId: optionIds(s).find((id) => /^install-dest(-trash)?:rd$/.test(id))!,
  });
  // With a card already there, the Corp may first trash it (CR 8.5.6).
  if (optionIds(s).includes("choose-cards-done")) {
    s = pick(s, "choose-cards-done");
  }
  expect(s.cards[cardId]!.zone).toBe(RD_ROOT);
  return s;
}

/** What the Runner is asked from `s` to their next action, option by option. */
function askedOfRunner(s: GameState): string[] {
  const asked: string[] = [];
  walk(s, atRunnerAction, {
    answer: (x) => {
      if (x.pendingChoice!.chooser === "runner") asked.push(...optionIds(x));
      return optionIds(x)[0];
    },
  });
  return asked;
}

describe("a card enters R&D's root after the run was ended during a breach of R&D (CR 6.1.4a, 10.3.1j)", () => {
  /** Boomerang declined, Howler is trashed and Ob may search. */
  const obAsAtRunEnd = () => {
    const s = walk(pick(runEnded(OB), "decline-shuffle"), (x) =>
      optionIds(x).includes("search"),
    );
    expect(s.cards[HOWLER]!.zone).toBe("corp:archives");
    expect(s.cards[FAIRCHILD]!.zone).toBe("server:rd:ice");
    return s;
  };

  it("the Runner is not asked whether it becomes a candidate (CR 6.1.4a, 10.3.1j)", () => {
    const s = obInstalls(obAsAtRunEnd(), "breaker-bay-grid-1");
    expect(
      askedOfRunner(s),
      "what the Runner is asked after the card entered the root",
    ).toEqual([]);
  });

  it("control: when a card enters the root during the encounter, in the breach, the Runner is asked, and their answer decides whether it is shown as a candidate (CR 7.4.6a, 10.3.1j)", () => {
    let s = forcedEncounter(OB, ICE_WALL);
    s = walk(s, (x) => !!paidAbility(x, VIRUS_SUITE));
    s = obInstalls(
      must(s, paidAbility(s, VIRUS_SUITE)!),
      "experiential-data-1",
    );
    expect(s.pendingChoice?.chooser).toBe("runner");
    // Ice Wall would end the run, so what each answer does shows in the view.
    // The checkpoint after the rez cost asks before the card turns faceup
    // (CR 8.1.2e, 10.3.1j).
    const shownAfter = optionIds(s).map((optionId) => {
      const answered = must(s, { type: "choose_option", optionId });
      expect(answered.cards["experiential-data-1"]!.rezzed).toBe(true);
      return candidatesShown(answered);
    });
    expect(shownAfter).toHaveLength(2);
    expect(shownAfter).toContainEqual(everySeat([RD, RD_ROOT]));
    expect(shownAfter).toContainEqual(everySeat([RD]));
  });
});

// ---------------------------------------------------------------------------
// Position 3: Counter Surveillance
// ---------------------------------------------------------------------------

/**
 * The Runner has chosen to access `total` cards with Counter Surveillance on
 * R&D, has accessed the upgrade in its root first, and is accessing the
 * deck's top card, which waits for them to trash it or not.
 */
function secondAccess(total: 2 | 3): GameState {
  let s = newGame({
    hq: ["simone-diego"],
    // The first card is the Corp's mandatory draw.
    rd: ["hedge-fund", ...Array(6).fill("pad-campaign")],
    grip: ["counter-surveillance"],
  });
  s = corpInstall(s, UPGRADE, { root: "rd" });
  s = endTurn(s);
  // X, and enough to pay it and each trash cost; where the tags and the
  // credits came from is not tested.
  s.runner.tags = total;
  s.runner.credits = 20;
  s = runnerInstall(s, SURVEILLANCE);
  s = act(s, {
    type: "use_paid_ability",
    cardId: SURVEILLANCE,
    abilityId: "counter-surveillance-run",
  });
  s = pick(s, "run:rd");
  s = walk(s, choosingAccess, {
    answer: (x) =>
      x.pendingChoice!.options.find(
        (o) => o.id === `access:${total}` || o.label === "Counter Surveillance",
      )?.id,
  });
  expect(anyOrder(offered(s))).toEqual(anyOrder([NEXT, UPGRADE]));
  s = must(access(s, UPGRADE), { type: "finish_access" });
  s = walk(s, choosingAccess);
  expect(offered(s)).toEqual([NEXT]);
  s = access(s, NEXT);
  expect(engineIdView(s, "runner").run!.accessingCardId).toBe(NEXT);
  return s;
}

describe("the Runner accesses the upgrade in R&D's root, then the deck's top card, with Counter Surveillance (CR 7.1.10)", () => {
  it("during the access of the second and last of 2 cards, no seat is shown a candidate in the deck (CR 7.1.10, 7.4.7a)", () => {
    expect(
      candidatesShown(secondAccess(2)),
      "the candidates shown during the last access",
    ).toEqual(everySeat([]));
  });

  it("control: during the access of the second of 3 cards, each seat is shown the next card of the deck as a candidate, and it is offered next (CR 7.1.10, 7.4.7a)", () => {
    const s = secondAccess(3);
    expect(candidatesShown(s)).toEqual(everySeat([RD]));
    const next = walk(must(s, { type: "finish_access" }), choosingAccess);
    expect(offered(next)).toEqual([THIRD]);
  });
});
