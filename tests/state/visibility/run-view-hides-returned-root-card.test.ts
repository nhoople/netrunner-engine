/**
 * What the run shown to a seat may tell about a card the Corp installs
 * facedown from HQ in the middle of a breach, after a facedown card in the
 * breached root went back to HQ: whether it is that card or another.
 *
 * Each test plays the same steps twice. The two games differ only in which
 * card from HQ is installed, a hidden fact, so the whole run each seat is
 * shown (`getPublicView(...).run`) must be the same in both, at every step
 * from the start of the install to the end of the breach. Nothing in it is
 * left out: only the spelling of the refs that stand for cards is dropped
 * (see `runsShown`).
 *
 * - CR 10.2.2a: hidden information "includes facedown cards in play or in
 *   Archives, cards in HQ or R&D". CR 10.2.2b: "A player cannot learn hidden
 *   information without the aid of a game effect, rule, or another player
 *   verbally communicating the information."
 * - CR 1.12.1: "When a card or counter moves from one zone to another, it
 *   becomes a new object." CR 1.12.2: "Cards and counters have no memory of
 *   the objects they were in the past." CR 1.12.3: a card that moves to a
 *   hidden location becomes a new object.
 * - CR 7.4.2: "If at any time the Runner is prohibited from accessing an
 *   object, that object ceases to be a candidate."
 * - CR 7.4.5: "If a candidate leaves the breached server, it ceases to be a
 *   candidate."
 * - CR 8.5.16a, 8.5.16b: a card being installed is put in the play area
 *   facedown, then the Corp chooses its destination.
 * - CR 10.3.1j: "If a server is being breached and 1 or more cards entered the
 *   root of that server since the previous checkpoint, for each such card, the
 *   Runner declares whether or not it becomes a candidate".
 *
 * Position 1 is reached by legal actions with printed cards. Flagship ("During
 * each run against this server, the Runner cannot access more than 1 card
 * other than this upgrade.") is rezzed in the root of HQ beside the facedown
 * upgrade X. The Runner steals an agenda from HQ, so they may no longer access
 * X. Leela Patel ("Whenever an agenda is scored or stolen, add 1 unrezzed card
 * to HQ.") returns X, then Poétrï Luxury Brands ("Whenever an agenda is
 * stolen, you may install 1 non-agenda card from HQ.") installs X or Y. Both
 * can act on the one steal: Leela is the Runner's identity and Poétrï the
 * Corp's. The Runner is the active player, so Leela resolves first (CR
 * 9.2.8b), and X is in HQ when the Corp chooses. The `stealGame` helper of
 * run-view-hides-which-card-entered-root.test.ts gets there the same way:
 * `newGame` deals both identities, and the steal is the Runner's action.
 * Docklands Pass ("The first time each turn you breach HQ, access 1 additional
 * card.") is there or not: the random access limit is 2 or 1.
 *
 * Position 2 is not known to be reachable with printed cards, so its middle is
 * built with the engine's own procedures, in a breach reached by legal
 * actions. A choice with one option is opened by hand (`openAsChoice`). While
 * it is open, X is moved from HQ to the breached root with `moveCard` and a
 * checkpoint passes (`occurCheckpoint`); the declaration has to wait for the
 * open choice. X then goes back to HQ in one of two ways:
 * - with no checkpoint before the install begins: `moveCard` returns it, and
 *   taking the option installs X or Y from HQ. An instruction is not paused
 *   for a checkpoint (CR 9.11.1), so one that returns a card and installs
 *   one would go this way;
 * - by an instruction of its own: taking the option returns X with the effect
 *   Leela uses, and a second instruction installs X or Y.
 * The install is the engine's install procedure. From there on, only legal
 * actions.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  CR,
  HQ_RANDOM_CANDIDATE,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  fx,
  getPublicView,
  legalActions,
  occurCheckpoint,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { PublicRunState } from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { moveCard } from "../../../src/state/zones.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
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

const FLAGSHIP = "flagship-1";
const AGENDA = "hostile-takeover-1";
/** X, the facedown upgrade that goes from the breached root back to HQ. */
const X = "experiential-data-1";
/** Y, another upgrade, in HQ until the Corp installs it, if it does. */
const Y = "heinlein-grid-1";
/** In the breached root throughout (position 2), so the breach goes on. */
const STAYS = "simone-diego-1";
/** In HQ throughout (position 2): the card the Runner draws there. */
const DRAWN = "hedge-fund-1";

type Seat = "runner" | "spectator";
const SEATS = ["runner", "spectator"] as const;
type Installed = typeof X | typeof Y;
type Answer = "yes" | "no";

/** The part of the game a moment is in. */
type Stage =
  | "before the install"
  | "during the install"
  | "after the install"
  | "after the breach";

/** A point in a game where views are compared. */
interface Moment {
  stage: Stage;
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

/** What the table waits on: the same in both games, whatever is hidden. */
const where = (s: GameState) =>
  `${s.timingKey}, ${asksDeclaration(s) ? "the declaration" : (s.pendingChoice?.chooser ?? "no choice")}`;

/**
 * The run `seat` is shown at each moment, with the refs that stand for cards
 * renamed in the order the seat first sees them. The refs of the cards on the
 * table are named first at each moment. So the result keeps which places name
 * the same card, at one moment and from one to the next, and drops only the
 * refs' spelling. As in run-view-hides-which-card-entered-root.test.ts.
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

/**
 * `seat` is shown the same run in both games at every moment of `stages`. The
 * moments before the install, where the games are the same, are always there:
 * they name the cards the seat has seen.
 */
function expectSameRuns(
  play: (installed: Installed) => readonly Moment[],
  seat: Seat,
  ...stages: Stage[]
): void {
  const of = (installed: Installed) =>
    play(installed).filter(
      (m) => m.stage === "before the install" || stages.includes(m.stage),
    );
  const x = of(X);
  const y = of(Y);
  for (const stage of stages) {
    expect(x.some((m) => m.stage === stage)).toBe(true);
  }
  expect(y.map((m) => m.at)).toEqual(x.map((m) => m.at));
  const inX = runsShown(x, seat);
  const inY = runsShown(y, seat);
  x.forEach(({ at }, i) => {
    expect(inY[i], `the run the ${seat} is shown ${at}`).toEqual(inX[i]);
  });
}

/**
 * From the moment the Corp chooses where to install, play to the end of the
 * run: install in `to`, answer the declaration if it is asked, and access
 * what is offered (the root first), trashing nothing. Every state on the way
 * is a moment.
 */
function installAndPlayOut(
  before: readonly Moment[],
  s: GameState,
  installed: Installed,
  to: ServerId | "new",
  answer: Answer,
): Moment[] {
  const moments = [...before];
  let n = 0;
  const add = (stage: Stage, at: GameState) =>
    moments.push({ stage, at: `${stage} (${++n}: ${where(at)})`, s: at });

  // The install has begun: the card is on its way, not yet in a server.
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(s.cards[installed]!.zone).not.toMatch(/^server:/);
  add("during the install", s);
  const destination = optionIds(s).find((id) =>
    to === "new"
      ? id === "install-dest:__new_remote__"
      : [`install-dest:${to}`, `install-dest-trash:${to}`].includes(id),
  );
  if (!destination) throw new Error(`no ${to}: ${optionIds(s).join(", ")}`);
  s = must(s, { type: "choose_option", optionId: destination });
  // With a card in the root already, the Corp may trash it first (CR 8.5.16c).
  if (optionIds(s).includes("choose-cards-done")) {
    add("during the install", s);
    s = pick(s, "choose-cards-done");
  }
  expect(s.cards[installed]!.zone).toMatch(/^server:.*:root$/);
  expect(s.cards[installed]!.rezzed).toBe(false);

  const record = (at: GameState) =>
    add(at.run ? "after the install" : "after the breach", at);
  for (let i = 0; i < 10; i++) {
    s = walk(s, (x) => !x.run || choosingAccess(x), {
      record,
      answer: (x) =>
        optionIds(x).find((id) => id === `root-access:${answer}:${installed}`),
    });
    if (!s.run) return moments;
    const inRoot = accessOffers(s).find((id) => id !== HQ_RANDOM_CANDIDATE);
    s = inRoot
      ? must(s, { type: "access_card", cardId: inRoot })
      : accessFromHq(s, DRAWN);
    record(s);
    s = must(s, { type: "finish_access" });
  }
  throw new Error("the breach did not end");
}

/** The Corp sees in its play area the card it is installing (CR 1.21.2a). */
function corpPlayArea(moments: readonly Moment[]): string[] {
  const { s } = moments.find((m) => m.stage === "during the install")!;
  return engineIdView(s, "corp").self.playArea.map((c) => c.id);
}

/** The upgrade facedown in a root once the install is complete. */
function installedFacedown(moments: readonly Moment[]): string[] {
  const { s } = moments.find((m) => m.stage === "after the install")!;
  return engineIdView(s, "corp")
    .servers.flatMap((server) => server.root.map((c) => c.id))
    .filter((id) => id === X || id === Y);
}

interface FlagshipGame {
  docklandsPass: boolean;
  to: "hq" | "new";
  answer: Answer;
}

/** Position 1, by legal actions: see the head of this file. */
function flagshipGame(game: FlagshipGame, installed: Installed): Moment[] {
  const moments: Moment[] = [];
  const before = (at: string, state: GameState) =>
    moments.push({ stage: "before the install", at, s: state });
  // The mandatory draw is the agenda, on top of R&D.
  let s = newGame({
    corpIdentity: "poetri-luxury-brands-all-the-rage",
    runnerIdentity: "leela-patel-trained-pragmatist",
    hq: ["flagship", "experiential-data", "heinlein-grid"],
    rd: ["hostile-takeover"],
    grip: ["docklands-pass"],
  });
  // Enough to rez Flagship and install Docklands Pass; where the credits came
  // from is not tested.
  s.corp.credits = 20;
  s.runner.credits = 20;
  s = corpInstall(s, FLAGSHIP, { root: "hq" });
  s = rez(s, FLAGSHIP);
  s = corpInstall(s, X, { root: "hq" });
  s = endTurn(s);
  if (game.docklandsPass) s = runnerInstall(s, "docklands-pass-1");
  s = walk(act(s, { type: "basic_run", serverId: "hq" }), choosingAccess);
  expect(anyOrder(accessOffers(s))).toEqual(
    anyOrder([FLAGSHIP, X, HQ_RANDOM_CANDIDATE]),
  );
  before("as the breach begins", s);

  s = accessFromHq(s, AGENDA);
  before("while the Runner accesses the agenda", s);
  s = must(
    s,
    legalActions(s).find((a) => a.type === "steal_agenda")!,
  );
  expect(s.runner.scoreArea).toEqual([AGENDA]);
  // X is the only unrezzed card, so Leela may not have to choose.
  if (s.pendingChoice?.chooser === "runner") s = pick(s, X);
  s = drive(s, () => false);
  expect(s.corp.hand).toEqual(expect.arrayContaining([X, Y]));
  expect(s.servers["hq"]!.root).toEqual([FLAGSHIP]);
  before("while the Corp chooses the card to install", s);
  s = pick(s, `choose-card:${installed}`);
  return installAndPlayOut(moments, s, installed, game.to, game.answer);
}

const FLAGSHIP_GAMES: [string, FlagshipGame][] = [
  ["in the root of HQ", { docklandsPass: false, to: "hq", answer: "no" }],
  [
    "in the root of HQ with a random access limit of 2",
    { docklandsPass: true, to: "hq", answer: "no" },
  ],
  [
    "in the root of HQ, the Runner answering yes if asked",
    { docklandsPass: false, to: "hq", answer: "yes" },
  ],
  ["in a new remote server", { docklandsPass: false, to: "new", answer: "no" }],
];

describe("Leela returns a facedown upgrade Flagship kept the Runner from accessing to HQ, and Poétrï installs a card from HQ: the shown run does not tell whether it is that upgrade (CR 7.4.2, 1.12.1, 1.12.2, 1.12.3, 10.2.2a, 10.2.2b)", () => {
  for (const [title, game] of FLAGSHIP_GAMES) {
    const play = (installed: Installed) => flagshipGame(game, installed);

    for (const seat of SEATS) {
      it(`${title}: the ${seat} is shown the same run while the Corp is installing (CR 8.5.16a, 10.2.2b)`, () => {
        expectSameRuns(play, seat, "during the install");
      });

      it(`${title}: the ${seat} is shown the same run from the end of the install to the end of the breach (CR 1.12.1, 10.2.2b)`, () => {
        expectSameRuns(play, seat, "after the install", "after the breach");
      });
    }

    it(`control: ${title}, the two games install different cards, as the Corp sees (CR 1.21.2a)`, () => {
      for (const installed of [X, Y] as const) {
        const moments = play(installed);
        expect(corpPlayArea(moments)).toEqual([installed]);
        expect(installedFacedown(moments)).toEqual([installed]);
      }
    });
  }

  // Only when the Runner does not answer yes: after a yes the engine offers
  // them the new card too, against CR 7.4.2. That is another bug, not tested
  // here.
  it("control: once the agenda is stolen, the Runner may access no card but Flagship (CR 7.4.2, 7.4.2b)", () => {
    for (const [, game] of FLAGSHIP_GAMES) {
      if (game.answer === "yes") continue;
      for (const installed of [X, Y] as const) {
        const offered = flagshipGame(game, installed)
          .filter((m) => m.stage === "after the install" && choosingAccess(m.s))
          .map((m) => accessOffers(m.s));
        expect(offered).toEqual([[FLAGSHIP]]);
      }
    }
  });
});

type Breached = "HQ" | "a remote server";

interface UndeclaredGame {
  breached: Breached;
  /** Whether X goes back to HQ by an instruction before the one that installs. */
  returnInstruction: boolean;
  to: "the breached root" | "new";
  answer: Answer;
}

/** Position 2, its middle built: see the head of this file. */
function undeclaredGame(game: UndeclaredGame, installed: Installed): Moment[] {
  const moments: Moment[] = [];
  const before = (at: string, state: GameState) =>
    moments.push({ stage: "before the install", at, s: state });
  let s = newGame({
    hq: ["experiential-data", "heinlein-grid", "simone-diego", "hedge-fund"],
  });
  s = corpInstall(s, STAYS, game.breached === "HQ" ? { root: "hq" } : "new");
  const server = serverOf(s, STAYS);
  s = startRun(s, server, "breach", null);
  expect(accessOffers(s)).toContain(STAYS);
  before("as the breach begins", s);

  const install = fx.do({ kind: "install_corp_card", cardId: installed });
  s = structuredClone(s);
  openAsChoice(
    s,
    s.corp.identityId,
    "other-choice",
    game.returnInstruction
      ? fx.seq(
          fx.do({
            kind: "return_installed_corp_to_hq",
            pick: "first",
            cardId: X,
          }),
          install,
        )
      : install,
  );
  expect(moveCard(s, X, `server:${server}:root`)).toBeTruthy();
  occurCheckpoint(
    s,
    "instruction",
    "A card entered the breached root",
    [CR.checkpointCardEnteringRoot],
    "test",
  );
  // The other choice is still the open one: the declaration waits.
  expect(optionIds(s)).toEqual(["other-choice"]);
  expect(s.servers[server]!.root).toEqual([STAYS, X]);
  before("once the card entered the root", s);

  if (!game.returnInstruction) {
    s = structuredClone(s);
    expect(moveCard(s, X, "corp:hq")).toBeTruthy();
    before("once the card is back in HQ", s);
  }
  s = pick(s, "other-choice");
  expect(s.servers[server]!.root).toEqual([STAYS]);
  expect(asksDeclaration(s)).toBe(false);
  return installAndPlayOut(
    moments,
    s,
    installed,
    game.to === "new" ? "new" : server,
    game.answer,
  );
}

const UNDECLARED_GAMES: [string, UndeclaredGame][] = (
  ["HQ", "a remote server"] as const
).flatMap((breached): [string, UndeclaredGame][] => {
  const base = { breached, returnInstruction: false } as const;
  return [
    [
      `in a breach of ${breached}, in its root, the Runner answering yes`,
      { ...base, to: "the breached root", answer: "yes" },
    ],
    [
      `in a breach of ${breached}, in its root, the Runner answering no`,
      { ...base, to: "the breached root", answer: "no" },
    ],
    [
      `in a breach of ${breached}, in a new remote server`,
      { ...base, to: "new", answer: "no" },
    ],
    [
      `in a breach of ${breached}, in its root, after a separate instruction returned the card`,
      {
        breached,
        returnInstruction: true,
        to: "the breached root",
        answer: "yes",
      },
    ],
  ];
});

describe("a facedown card that entered the breached root goes back to HQ before the Runner declared, and a card from HQ is installed: the shown run does not tell whether it is that card (CR 10.3.1j, 1.12.1, 1.12.2, 1.12.3, 10.2.2a, 10.2.2b)", () => {
  for (const [title, game] of UNDECLARED_GAMES) {
    const play = (installed: Installed) => undeclaredGame(game, installed);

    for (const seat of SEATS) {
      it(`${title}: the ${seat} is shown the same run while the Corp is installing (CR 8.5.16a, 10.2.2b)`, () => {
        expectSameRuns(play, seat, "during the install");
      });

      it(`${title}: the ${seat} is shown the same run from the end of the install to the end of the breach (CR 1.12.1, 10.2.2b)`, () => {
        expectSameRuns(play, seat, "after the install", "after the breach");
      });
    }

    it(`control: ${title}, the two games install different cards, as the Corp sees (CR 1.21.2a)`, () => {
      for (const installed of [X, Y] as const) {
        const moments = play(installed);
        expect(corpPlayArea(moments)).toEqual([installed]);
        expect(installedFacedown(moments)).toEqual([installed]);
      }
    });
  }
});
