/**
 * Offers a player may turn down, on cards that place or move counters
 * (area 12), and The Red Room's paid ability. Each expected outcome comes
 * from the printed text and these rules:
 *
 * - CR 9.6.9: "If a conditional ability gives its controller a choice of
 *   whether to apply its effects, such that the ability could potentially
 *   have no effects at all, it is considered an optional conditional
 *   ability. These abilities can usually be recognized by the presence of
 *   permissive words such as "may"". CR 9.6.9a: "Players are not required to
 *   trigger optional conditional abilities." CR 9.6.9c: a controller "may
 *   still decline any optional constituent effects".
 * - CR 1.15.1, its example: Trick of Light's targets are "the advancement
 *   counters to be moved and the destination card", so the Corp chooses the
 *   counters; the printed "up to 2" leaves choosing none open.
 * - CR 1.18.3: a card that says "you can advance" it can be advanced.
 *   CR 4.6.6e: "All servers have a root where cards can be installed. A
 *   central server's root can contain any number of upgrades".
 * - CR 4.6.6j: "another server" on a card in the root of a server "means any
 *   server except "this server"". CR 9.5.3: paid abilities are optional.
 *
 * Every board is reached by legal moves from `newGame`. The one number set
 * by hand is the Runner's credits before they trash PAD Campaign.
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
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { walk, walkAndTake } from "../../helpers/walk.js";
import type { Find } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  atRunnerAction,
  optionIds,
  pick,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const adv = (s: GameState, id: string) => s.cards[id]!.advancementCounters ?? 0;
const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;

/** The card whose question is open now, or null. */
const asking = (s: GameState) => s.pendingChoice?.sourceId ?? null;

/** Play on to the Runner's next action, saying yes to every "you may". */
const sayingYes = (s: GameState) =>
  walk(s, atRunnerAction, {
    answer: (x) => optionIds(x).find((id) => !id.startsWith("decline")),
  });

/** Play on to the next question, or the Runner's next action if none comes. */
const toQuestion = (s: GameState) =>
  walk(s, (x) => !!x.pendingChoice || atRunnerAction(x));

const PAD = "pad-campaign-1";

describe("Friday Chip: each 'you may' can be declined (CR 9.6.9, 9.6.9a)", () => {
  const CHIP = "friday-chip-1";
  const IMP = "imp-1";

  /** Friday Chip and Imp (2 virus counters) installed; PAD Campaign accessed. */
  function accessingPad(): GameState {
    let s = newGame({ hq: ["pad-campaign"], grip: ["friday-chip", "imp"] });
    s = corpInstall(s, PAD, "new");
    s = endTurn(s);
    s = runnerInstall(s, CHIP);
    s = runnerInstall(s, IMP);
    // Credits for the trash cost of 4; how the Runner got them does not matter.
    s.runner.credits = 10;
    s = runToAccess(s, serverOf(s, PAD), PAD);
    expect(virus(s, CHIP), "setup: virus counters on Friday Chip").toBe(0);
    return s;
  }

  /** The Runner pays PAD Campaign's trash cost (CR 7.1.5). */
  function trashPad(): GameState {
    const s = takeListed(accessingPad(), {
      type: "trash_accessed",
      cardId: PAD,
    }).state;
    expect(s.cards[PAD]!.zone, "setup: PAD Campaign is trashed").toBe(
      "corp:archives",
    );
    return s;
  }

  it.skip("when the Runner trashes an accessed PAD Campaign they are asked, and saying no places no virus counter (CR 9.6.9a) (filed, area 12, CR 9.6.9: the engine places the counter without asking)", () => {
    let s = toQuestion(trashPad());
    expect(asking(s), "Friday Chip asks the Runner").toBe(CHIP);
    expect(s.pendingChoice!.chooser).toBe("runner");
    s = toQuestion(declineOffer(s));
    expect(virus(s, CHIP), "virus counters on Friday Chip").toBe(0);
    expect(virus(s, IMP), "virus counters on Imp").toBe(2);
  });

  it("control: a Runner who says yes has 1 virus counter on Friday Chip, and Imp keeps its 2 (CR 9.6.9)", () => {
    const s = sayingYes(trashPad());
    expect(virus(s, CHIP), "virus counters on Friday Chip").toBe(1);
    expect(virus(s, IMP), "virus counters on Imp").toBe(2);
  });

  it("control: a Runner who does not trash PAD Campaign is not asked and places nothing (CR 9.6.9)", () => {
    const s = toQuestion(
      takeListed(accessingPad(), { type: "finish_access" }).state,
    );
    expect(asking(s), "no question").toBeNull();
    expect(virus(s, CHIP), "virus counters on Friday Chip").toBe(0);
  });

  it("when the Runner's turn begins, saying no to the move leaves 1 virus counter on Friday Chip and 2 on Imp (CR 9.6.9, 9.6.9a)", () => {
    let s = toTurnBeginChoice(sayingYes(trashPad()), "runner");
    expect(asking(s), "Friday Chip asks the Runner").toBe(CHIP);
    s = toRunnerAction(declineOffer(s));
    expect(virus(s, CHIP), "virus counters on Friday Chip").toBe(1);
    expect(virus(s, IMP), "virus counters on Imp").toBe(2);
  });

  it("control: saying yes to the move takes the virus counter from Friday Chip and puts it on Imp (CR 9.6.9)", () => {
    const before = toTurnBeginChoice(sayingYes(trashPad()), "runner");
    const s = sayingYes(takeOffer(before));
    expect(virus(s, CHIP), "virus counters on Friday Chip").toBe(0);
    expect(virus(s, IMP), "virus counters on Imp").toBe(3);
  });
});

describe("Kasi String: 'you may place 1 power counter' can be declined (CR 9.6.9, 9.6.9a)", () => {
  const KASI = "kasi-string-1";

  /** Kasi String installed; the Runner breaching a remote that holds only PAD Campaign. */
  function breachingRemote(): GameState {
    let s = newGame({ hq: ["pad-campaign"], grip: ["kasi-string"] });
    s = corpInstall(s, PAD, "new");
    s = endTurn(s);
    s = runnerInstall(s, KASI);
    expect(power(s, KASI), "setup: power counters on Kasi String").toBe(0);
    return startRun(s, serverOf(s, PAD), "breach", null);
  }

  it.skip("when the run on a breached remote ends with nothing stolen the Runner is asked, and saying no places no power counter (CR 9.6.9a) (filed, area 12, CR 9.6.9: the engine places the counter without asking)", () => {
    let s = toQuestion(breachingRemote());
    expect(asking(s), "Kasi String asks the Runner").toBe(KASI);
    expect(s.pendingChoice!.chooser).toBe("runner");
    s = toQuestion(declineOffer(s));
    expect(power(s, KASI), "power counters on Kasi String").toBe(0);
  });

  it("control: a Runner who says yes has 1 power counter on Kasi String (CR 9.6.9)", () => {
    const s = sayingYes(breachingRemote());
    expect(power(s, KASI), "power counters on Kasi String").toBe(1);
  });
});

describe("Early Premiere: 'you may pay 1[credit]', for a card in the root of any server (CR 9.6.9, 4.6.6e, 1.18.3)", () => {
  const EARLY = "early-premiere-1";
  const AGENDA = "hostile-takeover-1";
  const GRID = "vladisibirsk-city-grid-1";

  /**
   * The Corp's turn 2 begins with Early Premiere rezzed, Hostile Takeover in
   * the root of a remote and Vladisibirsk City Grid ("You can advance this
   * upgrade") in the root of HQ.
   */
  function turnBegins(): GameState {
    let s = newGame({
      hq: ["early-premiere", "hostile-takeover", "vladisibirsk-city-grid"],
    });
    s = corpInstall(s, EARLY, "new");
    s = corpInstall(s, AGENDA, "new");
    s = corpInstall(s, GRID, { root: "hq" });
    s = rez(s, EARLY);
    s = toTurnBeginChoice(s, "corp");
    expect(asking(s), "Early Premiere asks the Corp").toBe(EARLY);
    return s;
  }

  it("saying no costs no credit and places no advancement counter (CR 9.6.9, 9.6.9a)", () => {
    const before = turnBegins();
    const s = toCorpAction(declineOffer(before));
    expect(s.corp.credits, "the Corp's credits").toBe(before.corp.credits);
    expect(adv(s, AGENDA), "counters on Hostile Takeover").toBe(0);
    expect(adv(s, GRID), "counters on Vladisibirsk City Grid").toBe(0);
  });

  it("control: saying yes and choosing Hostile Takeover in a remote costs 1 credit and places 1 advancement counter on it (CR 9.6.9, 1.18.3)", () => {
    const before = snapshot(turnBegins());
    const s = toCorpAction(pick(takeOffer(before), AGENDA));
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(adv(s, AGENDA), "counters on Hostile Takeover").toBe(1);
    expect(adv(s, GRID), "counters on Vladisibirsk City Grid").toBe(0);
  });

  it.skip("an upgrade the Corp can advance in the root of HQ may be chosen, and gets the advancement counter (CR 1.18.3) (filed, area 12, CR 4.6.6e: the engine offers only cards in remote roots)", () => {
    const before = snapshot(turnBegins());
    let s = takeOffer(before);
    expect(
      optionIds(s).filter((id) => id.includes(GRID)),
      "choices naming Vladisibirsk City Grid in the root of HQ",
    ).toHaveLength(1);
    s = toCorpAction(pick(s, GRID));
    expectStateDelta(before, s, { "corp.credits": -1 });
    expect(adv(s, GRID), "counters on Vladisibirsk City Grid").toBe(1);
    expect(adv(s, AGENDA), "counters on Hostile Takeover").toBe(0);
  });
});

describe("Constellation Protocol: 'you may move an advancement token' can be declined (CR 9.6.9, 9.6.9a)", () => {
  const CP = "constellation-protocol-1";
  const ON_HQ = "ice-wall-1";
  const ON_RD = "ice-wall-2";

  /** The Corp's turn 3 begins: Ice Wall on HQ has 1 counter, Ice Wall on R&D none. */
  function turnBegins(): GameState {
    let s = newGame({ hq: ["constellation-protocol", "ice-wall", "ice-wall"] });
    s = corpInstall(s, CP, "new");
    s = corpInstall(s, ON_HQ, { ice: "hq" });
    s = corpInstall(s, ON_RD, { ice: "rd" });
    s = toCorpAction(endTurn(s));
    s = advance(s, ON_HQ);
    s = rez(s, CP);
    s = toTurnBeginChoice(s, "corp");
    expect(asking(s), "Constellation Protocol asks the Corp").toBe(CP);
    return s;
  }

  it("saying no leaves 1 advancement counter on the first Ice Wall and none on the second (CR 9.6.9, 9.6.9a)", () => {
    const s = toCorpAction(declineOffer(turnBegins()));
    expect(adv(s, ON_HQ), "counters on Ice Wall protecting HQ").toBe(1);
    expect(adv(s, ON_RD), "counters on Ice Wall protecting R&D").toBe(0);
  });

  it("control: saying yes moves the advancement counter to the second Ice Wall (CR 9.6.9, 1.18.3)", () => {
    const s = toCorpAction(pick(takeOffer(turnBegins()), ON_RD));
    expect(adv(s, ON_HQ), "counters on Ice Wall protecting HQ").toBe(0);
    expect(adv(s, ON_RD), "counters on Ice Wall protecting R&D").toBe(1);
  });
});

describe("Trick of Light: 'up to 2 advancement counters' may be none (CR 1.15.1)", () => {
  const TRICK = "trick-of-light-1";
  const AGENDA = "priority-requisition-1";
  const WALL = "ice-wall-1";

  /** Trick of Light played and Ice Wall (no counter) chosen; the agenda has 2. */
  function chooseSource(): GameState {
    let s = newGame({
      hq: ["trick-of-light", "priority-requisition", "ice-wall"],
    });
    s = corpInstall(s, WALL, { ice: "hq" });
    s = corpInstall(s, AGENDA, "new");
    s = advance(s, AGENDA);
    s = toCorpAction(endTurn(s));
    s = advance(s, AGENDA);
    expect(adv(s, AGENDA), "setup: counters on the agenda").toBe(2);
    return pick(play(s, TRICK), WALL);
  }

  it.skip("the Corp can choose to move no counter: the play is complete, both cards keep their counters and the Corp takes its next action (filed, area 12, CR 1.15.1: the engine offers only 1 or 2)", () => {
    // "None" may be offered with the card to move from or with the number.
    const source = chooseSource();
    const count = pick(source, AGENDA);
    const nothingMoved = [source, count]
      .flatMap((at) =>
        optionIds(at).map(
          (optionId) =>
            takeListed(at, { type: "choose_option", optionId }).state,
        ),
      )
      .filter(
        (s) => !s.pendingChoice && adv(s, AGENDA) === 2 && adv(s, WALL) === 0,
      );
    expect(
      nothingMoved.length,
      "choices that end the play with nothing moved",
    ).toBeGreaterThan(0);
    for (const s of nothingMoved) {
      const next = act(s, { type: "basic_gain_credit" });
      expect(next.cards[TRICK]!.zone, "Trick of Light").toBe("corp:archives");
      expect(adv(next, AGENDA), "counters on the agenda").toBe(2);
      expect(adv(next, WALL), "counters on Ice Wall").toBe(0);
    }
  });

  it.each([1, 2])(
    "control: choosing %i moves that many counters to Ice Wall (CR 1.15.1)",
    (n) => {
      const s = pick(pick(chooseSource(), AGENDA), String(n));
      expect(s.pendingChoice ?? null, "the play is complete").toBeNull();
      expect(adv(s, AGENDA), "counters on the agenda").toBe(2 - n);
      expect(adv(s, WALL), "counters on Ice Wall").toBe(n);
      expect(s.cards[TRICK]!.zone, "Trick of Light").toBe("corp:archives");
    },
  );
});

describe("Hearts and Minds: each 'you may' can be declined on its own (CR 9.6.9, 9.6.9c)", () => {
  const HEARTS = "hearts-and-minds-1";
  const AGENDA = "priority-requisition-1";
  const WALL = "ice-wall-1";

  /**
   * The Corp's turn 3 begins: Hearts and Minds rezzed in a remote with no
   * ice, 1 counter on the agenda, none on Ice Wall.
   */
  function turnBegins(): GameState {
    let s = newGame({
      hq: ["hearts-and-minds", "priority-requisition", "ice-wall"],
    });
    s = corpInstall(s, HEARTS, "new");
    s = corpInstall(s, WALL, { ice: "hq" });
    s = corpInstall(s, AGENDA, "new");
    s = toCorpAction(endTurn(s));
    s = advance(s, AGENDA);
    s = rez(s, HEARTS);
    s = toTurnBeginChoice(s, "corp");
    expect(asking(s), "Hearts and Minds asks the Corp").toBe(HEARTS);
    return s;
  }

  const MOVE = "move-adv";
  const PLACE = "place-adv";
  const moveToWall = (s: GameState) =>
    pick(pick(takeOffer(s, MOVE), WALL), AGENDA);
  const placeOnWall = (s: GameState) => pick(takeOffer(s, PLACE), WALL);

  it.each([
    { what: "no to both", move: false, place: false, agenda: 1, wall: 0 },
    {
      what: "no to the move, yes to the placing",
      move: false,
      place: true,
      agenda: 1,
      wall: 1,
    },
    {
      what: "yes to the move, no to the placing",
      move: true,
      place: false,
      agenda: 0,
      wall: 1,
    },
    {
      what: "control: yes to both",
      move: true,
      place: true,
      agenda: 0,
      wall: 2,
    },
  ])(
    "$what: the agenda has $agenda and Ice Wall $wall (CR 9.6.9c)",
    ({ move, place, agenda, wall }) => {
      let s = turnBegins();
      s = move ? moveToWall(s) : declineOffer(s);
      s = place ? placeOnWall(s) : declineOffer(s);
      s = toCorpAction(s);
      expect(adv(s, AGENDA), "counters on the agenda").toBe(agenda);
      expect(adv(s, WALL), "counters on Ice Wall").toBe(wall);
    },
  );
});

describe("The Red Room: 'Hosted power counter: End the run', only during a run against another server (CR 4.6.6j, 9.5.3)", () => {
  const RED = "the-red-room-1";
  const AGENDA = "hostile-takeover-1";

  const redRoom: Find = (legal) =>
    legal.find((a) => a.type === "use_paid_ability" && a.cardId === RED);

  /**
   * The Runner's action: The Red Room rezzed in the root of HQ with the
   * power counter it got when Merger was scored, and Hostile Takeover
   * facedown in an unprotected remote.
   */
  function oneCounter(): GameState {
    // An identity that does not react to a score, so only The Red Room does.
    let s = newGame({
      hq: ["the-red-room", "merger", "hostile-takeover"],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    s = corpInstall(s, RED, { root: "hq" });
    s = rez(s, RED);
    s = installAndScore(s, "merger-1");
    s = corpInstall(s, AGENDA, "new");
    s = toRunnerAction(s);
    expect(power(s, RED), "setup: power counters on The Red Room").toBe(1);
    return s;
  }

  const run = (s: GameState, server: ServerId) =>
    startRun(s, server, "initiation", null);

  it("during a run on a remote the Corp spends the power counter and the run ends before the Runner breaches, so Hostile Takeover is not stolen (CR 4.6.6j)", () => {
    const start = oneCounter();
    const remote = serverOf(start, AGENDA);
    const s = walk(
      walkAndTake(run(start, remote), redRoom),
      (x) => !x.run && atRunnerAction(x),
    );
    expect(power(s, RED), "power counters on The Red Room").toBe(0);
    expect(s.cards[AGENDA]!.zone, "Hostile Takeover").toBe(
      `server:${remote}:root`,
    );
    expect(s.runner.clicks, "the run's click is spent").toBe(
      start.runner.clicks - 1,
    );
  });

  it("control: when the Corp does not use it, the same run steals Hostile Takeover (CR 9.5.3)", () => {
    const start = oneCounter();
    const s = walk(run(start, serverOf(start, AGENDA)), atRunnerAction);
    expect(s.cards[AGENDA]!.zone, "Hostile Takeover").toBe("runner:score");
  });

  it("during a run on R&D, another central server, the Corp can use it too, and the run ends (CR 4.6.6j)", () => {
    const s = walkAndTake(run(oneCounter(), "rd"), redRoom);
    expect(power(s, RED), "power counters on The Red Room").toBe(0);
    expect(walk(s, atRunnerAction).run ?? null, "the run").toBeNull();
  });

  it("control: during a run on HQ, the server The Red Room is in, it is never a legal action (CR 4.6.6j)", () => {
    let listed = 0;
    walk(run(oneCounter(), "hq"), atRunnerAction, {
      record: (x) => {
        if (x.run && redRoom(legalActions(x), x)) listed++;
      },
    });
    expect(listed, "points of the run where The Red Room is listed").toBe(0);
  });
});
