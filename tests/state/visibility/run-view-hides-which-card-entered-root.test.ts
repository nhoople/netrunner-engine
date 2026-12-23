/**
 * What the run shown to a seat may tell about a card the Corp installs
 * facedown in the breached root in the middle of the breach.
 *
 * Each test plays the same steps twice. The two games differ only in which
 * card is installed, a hidden fact, so the run each seat is shown
 * (`getPublicView(...).run`) must be the same in both, at every step.
 *
 * - CR 10.2.2a: hidden information "includes facedown cards in play or in
 *   Archives, cards in HQ or R&D". CR 10.2.2b: "A player cannot learn hidden
 *   information without the aid of a game effect, rule, or another player
 *   verbally communicating the information."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object."
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate."
 * - CR 7.4.7a: "whenever any cards enter, leave, or are reordered within the
 *   Corp's deck, all cards in the Corp's deck cease to be candidates. Then,
 *   if the random access limit has not been reached, the topmost eligible
 *   card in the deck becomes a candidate."
 * - CR 7.3.1a: "After the Runner accesses a card during a breach, that object
 *   remains visible to the Runner for the remainder of the breach." It says
 *   nothing of a spectator.
 * - CR 8.5.16a to 8.5.16c: a card being installed is put in the play area
 *   facedown, then the Corp chooses its destination, then what to trash.
 *
 * Cards: Leela Patel ("Whenever an agenda is scored or stolen, add 1
 * unrezzed card to HQ."), Poétrï Luxury Brands ("Whenever an agenda is
 * stolen, you may install 1 non-agenda card from HQ."), Legwork ("access 2
 * additional cards when you breach HQ"), SYNC BRE ("[subroutine] Trace[2]. If
 * successful, whenever the Runner breaches a server for the remainder of
 * this run, they access 1 fewer card."), Ganked! ("When the Runner accesses
 * this upgrade, you may trash it to choose a rezzed piece of ice protecting
 * this server. The Runner encounters that ice.").
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  HQ_RANDOM_CANDIDATE,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  fx,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicRunState } from "../../../src/state/types/publicView.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { accessFromHq } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  drive,
  must,
  openAsChoice,
  optionIds,
  pick,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SYNC_BRE = "sync-bre-1";
/** A, the agenda that is stolen. */
const AGENDA = "hostile-takeover-1";
/** X, in the breached root as the breach begins; Leela returns it to HQ. */
const X = "experiential-data-1";
/** Y, in HQ as the breach begins. */
const Y = "heinlein-grid-1";
/** Z, in HQ as the breach begins, or rezzed in the root throughout. */
const Z = "simone-diego-1";

type Seat = "runner" | "spectator";
type Breached = "HQ" | "a remote server";

/** A point in a game where views are compared. */
interface Moment {
  at: string;
  s: GameState;
}

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

const choosingAccess = (s: GameState) =>
  !s.pendingChoice && accessOffers(s).length > 0;

const asksDeclaration = (s: GameState) =>
  optionIds(s).some((id) => id.startsWith("root-access:"));

/**
 * The run `seat` is shown at each moment, with the refs that stand for cards
 * renamed in the order the seat first sees them, over the whole game. The
 * refs of the cards on the table are named first at each moment. So the
 * result keeps which places name the same card, at one moment and from one
 * to the next, and drops only the refs' spelling.
 */
function runsShown(
  moments: readonly Moment[],
  seat: Seat,
): (PublicRunState | null)[] {
  const names = new Map<string, string>();
  const rename = (part: unknown) =>
    JSON.stringify(part).replace(/obj[0-9a-f]{16}/g, (ref) => {
      if (!names.has(ref)) names.set(ref, `<card ${names.size + 1}>`);
      return names.get(ref)!;
    });
  return moments.map(({ s }) => {
    const view = getPublicView(s, seat);
    rename(view.servers);
    return JSON.parse(rename(view.run)) as PublicRunState | null;
  });
}

/** `seat` is shown the same run in both games, at every moment. */
function expectSameRuns(
  a: readonly Moment[],
  b: readonly Moment[],
  seats: readonly Seat[] = ["runner", "spectator"],
): void {
  expect(b.map((m) => m.at)).toEqual(a.map((m) => m.at));
  for (const seat of seats) {
    const inA = runsShown(a, seat);
    const inB = runsShown(b, seat);
    a.forEach(({ at }, i) => {
      expect(inB[i], `the run the ${seat} is shown ${at}`).toEqual(inA[i]);
    });
  }
}

/** The moments before the agenda is stolen, where the games are the same. */
const BEFORE = [
  "as the breach begins",
  "during the first access",
  "after the first access",
];

/**
 * The moments before the two games part, which name the cards each seat has
 * seen, then only the moment `at`: so a test says something of that moment
 * whatever the views show in between.
 */
const only = (moments: readonly Moment[], at: string): Moment[] => {
  const moment = moments.find((m) => m.at === at);
  if (!moment) throw new Error(`no moment "${at}"`);
  return [...moments.filter((m) => BEFORE.includes(m.at)), moment];
};

const DESTINATION = "while the Corp chooses the server to install in";
const TRASH_FIRST = "while the Corp chooses what to trash first";
const DECLARATION = "while the Runner declares";

interface StealGame {
  breached: Breached;
  /** The card Poétrï installs in the breached root. */
  installed: string;
  /** SYNC BRE protects the server, and its second trace succeeds. */
  syncBre: boolean;
  /** Z is rezzed in the breached root, so the Corp may trash it first. */
  rezzedInRoot?: boolean;
  /** A card accessed, and not trashed, before the agenda is stolen. */
  accessedFirst?: string;
}

/**
 * By legal actions: the Runner breaches the server and steals the agenda,
 * Leela returns X from its root to HQ, and Poétrï installs `installed` from
 * HQ in that root. Returns the moments up to the Runner's declaration.
 */
function stealGame(game: StealGame): Moment[] {
  const { breached, installed, syncBre, rezzedInRoot, accessedFirst } = game;
  const moments: Moment[] = [];
  const identities = {
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    runnerIdentity: "leela-patel-trained-pragmatist",
    grip: ["legwork"],
  };
  // The mandatory draw is the card on top of R&D.
  let s =
    breached === "HQ"
      ? newGame({
          ...identities,
          hq: [
            ...(syncBre ? ["sync-bre"] : []),
            "experiential-data",
            "heinlein-grid",
            "simone-diego",
          ],
          rd: ["hostile-takeover"],
        })
      : newGame({
          ...identities,
          hq: [
            syncBre ? "sync-bre" : "simone-diego",
            "experiential-data",
            "heinlein-grid",
            "hostile-takeover",
          ],
          rd: ["hedge-fund"],
        });
  // Enough to rez SYNC BRE and Z; where the credits came from is not tested.
  s.corp.credits = 20;
  if (breached !== "HQ") s = corpInstall(s, AGENDA, "new");
  const server = breached === "HQ" ? "hq" : serverOf(s, AGENDA);
  s = corpInstall(s, X, { root: server });
  if (rezzedInRoot) s = rez(corpInstall(s, Z, { root: server }), Z);
  if (syncBre) s = corpInstall(s, SYNC_BRE, { ice: server });
  s = endTurn(s);
  s =
    breached === "HQ"
      ? act(s, { type: "play_event", cardId: "legwork-1", serverId: "hq" })
      : act(s, { type: "basic_run", serverId: server });
  s = walk(s, choosingAccess, { rez: [SYNC_BRE] });
  expect(s.runner.tags).toBe(syncBre ? 1 : 0);
  moments.push({ at: "as the breach begins", s });

  const access = (cardId: string) =>
    s.corp.hand.includes(cardId)
      ? accessFromHq(s, cardId)
      : must(s, { type: "access_card", cardId });
  if (accessedFirst) {
    s = access(accessedFirst);
    moments.push({ at: "during the first access", s });
    s = walk(must(s, { type: "finish_access" }), choosingAccess);
    moments.push({ at: "after the first access", s });
  }
  s = access(AGENDA);
  const steal = legalActions(s).find((a) => a.type === "steal_agenda");
  s = must(s, steal!);
  expect(s.runner.scoreArea).toEqual([AGENDA]);
  // X is the only unrezzed card but ice, so Leela may not have to choose.
  if (s.pendingChoice?.chooser === "runner") s = pick(s, X);
  s = drive(s, () => false);
  expect(s.corp.hand).toContain(X);
  moments.push({ at: "while the Corp chooses the card to install", s });

  s = pick(s, `choose-card:${installed}`);
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(s.cards[installed]!.zone).not.toMatch(/^server:/);
  moments.push({ at: DESTINATION, s });
  if (rezzedInRoot) {
    s = pick(s, `install-dest-trash:${server}`);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.cards[installed]!.zone).not.toMatch(/^server:/);
    moments.push({ at: TRASH_FIRST, s });
    s = pick(s, "choose-cards-done");
  } else {
    s = pick(s, `install-dest:${server}`);
  }
  expect(s.servers[server]!.root).toContain(installed);
  expect(s.cards[installed]!.rezzed).toBe(false);
  expect(asksDeclaration(s)).toBe(true);
  moments.push({ at: DECLARATION, s });
  return moments;
}

/**
 * From the declaration, the Runner answers and accesses what is offered to
 * the end of the breach, trashing nothing: the card in the root first, and
 * from HQ, Z first when it can be drawn. Adds a moment at each choice of a
 * card and each access.
 */
function playOn(moments: readonly Moment[], answer: "yes" | "no"): Moment[] {
  const out = [...moments];
  let s = pick(out.at(-1)!.s, `root-access:${answer}:`);
  // Cards in HQ already accessed there. X was accessed in the root, if at all,
  // so in HQ it is a new object the Runner can draw (CR 1.12.1).
  const drawnBefore = new Set(
    out.flatMap((m) => m.s.run?.accessedCardIds ?? []).filter((id) => id !== X),
  );
  for (let n = 1; n < 10; n++) {
    s = drive(s, (x) => choosingAccess(x) || !x.run);
    if (s.pendingChoice) throw new Error(`open: ${optionIds(s).join(", ")}`);
    if (!s.run) return out;
    out.push({ at: `at choice ${n} of a card after the answer`, s });
    const inRoot = accessOffers(s).find((id) => id !== HQ_RANDOM_CANDIDATE);
    if (inRoot) {
      s = must(s, { type: "access_card", cardId: inRoot });
    } else {
      const drawn = [Z, X, Y].find(
        (id) => s.corp.hand.includes(id) && !drawnBefore.has(id),
      )!;
      s = accessFromHq(s, drawn);
      drawnBefore.add(drawn);
    }
    out.push({ at: `during access ${n} after the answer`, s });
    s = must(s, { type: "finish_access" });
  }
  throw new Error("the breach did not end");
}

describe("while the Corp is still installing a card from HQ during a breach, the shown run does not tell whether it is the upgrade that just left the root (CR 8.5.16a, 1.12.1, 7.4.5, 10.2.2a, 10.2.2b)", () => {
  const hq = { breached: "HQ", syncBre: true, rezzedInRoot: true } as const;
  const remote = { breached: "a remote server", syncBre: true } as const;

  it("in a breach of HQ, while the Corp chooses the server to install in (CR 8.5.16b)", () => {
    expectSameRuns(
      only(stealGame({ ...hq, installed: X }), DESTINATION),
      only(stealGame({ ...hq, installed: Y }), DESTINATION),
    );
  });

  it("in a breach of HQ, while the Corp chooses what to trash first (CR 8.5.16c)", () => {
    expectSameRuns(
      only(stealGame({ ...hq, installed: X }), TRASH_FIRST),
      only(stealGame({ ...hq, installed: Y }), TRASH_FIRST),
    );
  });

  it("in a breach of a remote server, while the Corp chooses the server to install in (CR 8.5.16b)", () => {
    expectSameRuns(
      only(stealGame({ ...remote, installed: X }), DESTINATION),
      only(stealGame({ ...remote, installed: Y }), DESTINATION),
    );
  });

  it("control: the two games do differ, as the Corp sees the card it is installing in its play area (CR 8.5.16a, 1.21.2a)", () => {
    for (const installed of [X, Y]) {
      const moment = only(stealGame({ ...hq, installed }), DESTINATION).at(-1)!;
      const corp = engineIdView(moment.s, "corp");
      expect(corp.self.playArea.map((c) => c.id)).toEqual([installed]);
    }
  });
});

/** The top card of R&D as the breach begins, and the card under it. */
const TOP = "experiential-data-1";
const LOWER = "heinlein-grid-1";

/** The Corp declines a subroutine of Drafter's. */
const declineOption = (s: GameState) =>
  optionIds(s).find((id) => id === "decline" || id === "choose-cards-done");

/**
 * The Runner breaches R&D and accesses Ganked! in its root, and the Corp
 * makes them encounter the rezzed Drafter protecting it: all by legal
 * actions. During that encounter the Corp installs `installed` from R&D in
 * R&D's root. That install is built (see the describe below): a choice with
 * one option, named the same in both games, has the engine install the card
 * by its install procedure. The Corp declines Drafter's own subroutines.
 */
function rdGame(installed: typeof TOP | typeof LOWER): Moment[] {
  const moments: Moment[] = [];
  let s = newGame({
    hq: ["drafter", "ganked", "simone-diego"],
    rd: [
      "hedge-fund",
      "experiential-data",
      "heinlein-grid",
      "hedge-fund",
      "hedge-fund",
    ],
  });
  s = corpInstall(s, "drafter-1", { ice: "rd" });
  s = corpInstall(s, "ganked-1", { root: "rd" });
  s = corpInstall(s, Z, { root: "rd" });
  s = endTurn(s);
  expect(s.corp.deck.slice(0, 2)).toEqual([TOP, LOWER]);
  s = act(s, { type: "basic_run", serverId: "rd" });
  s = walk(s, choosingAccess, { rez: ["drafter-1"], answer: declineOption });
  moments.push({ at: "as the breach begins", s });
  s = must(s, { type: "access_card", cardId: "ganked-1" });
  s = pick(s, "trash-encounter");
  s = walk(s, (x) => x.timingKey === "run.encounterPaw", {
    answer: (x) => optionIds(x).find((id) => id.includes("drafter-1")),
  });
  moments.push({ at: "as the encounter begins", s });

  s = structuredClone(s);
  openAsChoice(
    s,
    "drafter-1",
    "install",
    fx.do({ kind: "install_corp_card", cardId: installed }),
  );
  s = pick(s, "install");
  expect(s.pendingChoice?.chooser).toBe("corp");
  moments.push({ at: DESTINATION, s });
  s = pick(s, "install-dest-trash:rd");
  expect(s.pendingChoice?.chooser).toBe("corp");
  moments.push({ at: TRASH_FIRST, s });
  s = pick(s, "choose-cards-done");
  expect(s.servers["rd"]!.root).toEqual([Z, installed]);
  moments.push({ at: "once the card is installed", s });
  s = walk(s, asksDeclaration, { answer: declineOption });
  moments.push({ at: DECLARATION, s });
  return moments;
}

/** The Runner answers the declaration; the next choice of a card is added. */
function rdAnswer(moments: readonly Moment[], answer: "yes" | "no"): Moment[] {
  const s = walk(
    pick(moments.at(-1)!.s, `root-access:${answer}:`),
    choosingAccess,
    { answer: declineOption },
  );
  return [...moments, { at: `at the next choice, after a ${answer}`, s }];
}

// Architect prints this install ("Look at the top 5 cards of R&D. You may
// install 1 of those cards"), but while the Corp looks the engine breaks a
// state invariant that is filed already (NO_ZONE, CR 4.1.2b), which fails any
// test that plays it. So the install is opened by hand (`openAsChoice`).
describe("when the Corp installs a card from R&D in R&D's root during a breach of R&D, the shown run does not tell whether it was the top card or a lower one (CR 7.4.7a, 10.2.2a, 10.2.2b)", () => {
  for (const [at, title] of [
    [DESTINATION, "while the Corp chooses the server to install in"],
    [TRASH_FIRST, "while the Corp chooses what to trash first"],
    ["once the card is installed", "once the card is installed"],
    [DECLARATION, "while the Runner declares whether it becomes a candidate"],
  ] as const) {
    it(`${title} (CR 7.4.7a, 10.2.2b)`, () => {
      expectSameRuns(only(rdGame(TOP), at), only(rdGame(LOWER), at));
    });
  }

  for (const answer of ["yes", "no"] as const) {
    it(`at the next choice of a card, after the Runner answers ${answer} (CR 7.4.6a, 7.4.7a, 10.2.2b)`, () => {
      const at = `at the next choice, after a ${answer}`;
      expectSameRuns(
        only(rdAnswer(rdGame(TOP), answer), at),
        only(rdAnswer(rdGame(LOWER), answer), at),
      );
    });

    it(`control: after a ${answer}, the Runner may access the card now on top of R&D, whichever was installed (CR 7.4.6a, 7.4.7a)`, () => {
      for (const [installed, onTop] of [
        [TOP, LOWER],
        [LOWER, TOP],
      ] as const) {
        const { s } = rdAnswer(rdGame(installed), answer).at(-1)!;
        expect(accessOffers(s).sort()).toEqual(
          [Z, onTop, ...(answer === "yes" ? [installed] : [])].sort(),
        );
      }
    });
  }
});

/** The refs of the cards in the breached root, as `seat` is shown them. */
function rootRefs(s: GameState, seat: Seat): string[] {
  const id = s.run!.attackedServerId;
  return getPublicView(s, seat)
    .servers.find((x) => x.id === id)!
    .root.map((c) => c.id);
}

/** The moments before the games part, then all those after the answer. */
const restOf = (moments: readonly Moment[]): Moment[] =>
  moments.filter(
    (m) => BEFORE.includes(m.at) || m.at.endsWith("after the answer"),
  );

// For the Runner these tests assert nothing. The example of CR 7.3.1a has
// them know an accessed card the Corp then installs from HQ; whether that
// holds for a card that went from the root to HQ first is not settled there.
describe("an upgrade the Runner accessed in the root goes back to HQ and a card is installed facedown: the run a spectator is shown does not tell whether it is that upgrade (CR 1.12.1, 10.2.2a, 10.2.2b)", () => {
  for (const breached of ["HQ", "a remote server"] as const) {
    // The rezzed upgrade keeps the emptied remote server in being (CR 8.5.8).
    const game = {
      breached,
      syncBre: false,
      rezzedInRoot: breached !== "HQ",
      accessedFirst: X,
    } as const;

    for (const [at, title] of [
      [DESTINATION, "while the Corp chooses the server to install in"],
      [DECLARATION, "while the Runner declares whether it becomes a candidate"],
    ] as const) {
      it(`in a breach of ${breached}, ${title} (CR 1.12.1, 10.2.2b)`, () => {
        expectSameRuns(
          only(stealGame({ ...game, installed: X }), at),
          only(stealGame({ ...game, installed: Y }), at),
          ["spectator"],
        );
      });
    }

    for (const answer of ["yes", "no"] as const) {
      it(`in a breach of ${breached}, in the rest of the breach after the Runner answers ${answer} (CR 1.12.1, 7.4.6a, 10.2.2b)`, () => {
        const x = restOf(playOn(stealGame({ ...game, installed: X }), answer));
        const y = restOf(playOn(stealGame({ ...game, installed: Y }), answer));
        expect(x.length).toBeGreaterThan(BEFORE.length);
        expectSameRuns(x, y, ["spectator"]);
      });
    }

    it(`in a breach of ${breached}, the accessed cards a spectator is shown do not include the new facedown card (CR 1.12.1)`, () => {
      for (const installed of [X, Y]) {
        const { s } = stealGame({ ...game, installed }).at(-1)!;
        const entered = rootRefs(s, "spectator").at(-1);
        const run = getPublicView(s, "spectator").run!;
        const zones = run.accessedCardZones ?? [];
        expect(run.accessedCardIds).not.toContain(entered);
        expect(zones.map((x) => x.cardId)).not.toContain(entered);
      }
    });

    it(`control: in a breach of ${breached}, the accessed cards a spectator is shown include the upgrade while the Runner accesses it in the root (CR 10.2.3a)`, () => {
      const { s } = only(
        stealGame({ ...game, installed: X }),
        "during the first access",
      ).at(-1)!;
      const run = getPublicView(s, "spectator").run!;
      expect(rootRefs(s, "spectator")).toContain(run.accessingCardId);
      expect(run.accessedCardIds).toContain(run.accessingCardId);
    });
  }
});

// The Runner accessed Y in HQ, so they may know whether the Corp installs it
// (the example of CR 7.3.1a): for them only the number left is compared.
describe("under SYNC BRE in a breach of HQ with a random access limit of 3, the shown run does not tell whether the card installed is one the Runner accessed in HQ (CR 7.3.5b, 10.2.2a, 10.2.2b)", () => {
  const game = { breached: "HQ", syncBre: true, accessedFirst: Y } as const;
  const NEXT = "at choice 1 of a card after the answer";
  const to = (installed: string, answer?: "yes" | "no") => {
    const moments = stealGame({ ...game, installed });
    return answer ? playOn(moments, answer) : moments;
  };

  for (const [at, answer, title] of [
    [DESTINATION, undefined, "while the Corp chooses the server to install in"],
    [DECLARATION, undefined, "while the Runner declares"],
    [NEXT, "yes", "at the next choice of a card after a yes"],
    [NEXT, "no", "at the next choice of a card after a no"],
  ] as const) {
    it(`${title}, a spectator is shown the same run (CR 1.12.1, 10.2.2b)`, () => {
      expectSameRuns(only(to(Y, answer), at), only(to(Z, answer), at), [
        "spectator",
      ]);
    });

    it(`${title}, the Runner and a spectator are shown the same number of accesses left (CR 10.2.2b)`, () => {
      const left = (installed: string) => {
        const { s } = only(to(installed, answer), at).at(-1)!;
        return {
          runner: getPublicView(s, "runner").run!.accessTotalLeft,
          spectator: getPublicView(s, "spectator").run!.accessTotalLeft,
        };
      };
      const y = left(Y);
      // SYNC BRE limits the breach, so a number is shown.
      expect(y.runner).toBeTypeOf("number");
      expect(left(Z)).toEqual(y);
    });
  }
});
