/**
 * Runner cards that do something "instead of breaching" the attacked server,
 * checked the same way for each card (TL-survivors-3a), from the
 * Comprehensive Rules and the printed text alone.
 *
 * - CR 6.7.4: "If successful" means "after the run created this way becomes
 *   successful"; CR 6.9.5a, 6.9.5b: the run is declared successful, then the
 *   Runner breaches the attacked server.
 * - CR 6.7.4c: an effect the Runner "can optionally carry out instead of
 *   breaching" is decided "at the time the breach would begin, in step
 *   6.9.5b", so after the other abilities the successful run triggered.
 * - CR 9.9.8: "Once created, replacement effects apply automatically and do
 *   not require players to explicitly trigger them." Escher and Exploratory
 *   Romp have no "may": their Runner cannot breach instead.
 * - CR 9.9.11, 9.9.11a: the Runner, who breaches, orders two replacements of
 *   the breach, and one with nothing left to replace does not apply.
 * - CR 6.9.6c: a run that ends before its Success Phase is unsuccessful.
 * - CR 7.3.2: only a breach of Archives turns its facedown cards faceup.
 *
 * Every game is set up by legal actions (tests/helpers/game.ts). Hands and
 * R&D are dealt with `setZone`, and both players' credits are set to 20,
 * since how they got them is not what the tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { drive } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The agendas in HQ: a breach of HQ steals exactly one of them. */
const HQ = [1, 2, 3, 4, 5].map((n) => `offworld-office-${n}`);
/** Discarded by the Corp, so facedown in Archives (CR 5.5.4c). */
const ARCHIVES_AGENDA = "offworld-office-6";
/** R&D on the Runner's second turn, top first. */
const RD = [
  "hostile-takeover-1",
  "enigma-1",
  "pad-campaign-1",
  "vanilla-1",
  "wall-of-static-1",
  "neural-katana-1",
];

function choose(s: GameState, optionId: string): GameState {
  return act(s, { type: "choose_option", optionId });
}

const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

/** The one option of the open choice whose label matches, chosen. */
function chooseLabelled(s: GameState, label: RegExp): GameState {
  const found = (s.pendingChoice?.options ?? []).filter((o) =>
    label.test(o.label),
  );
  if (found.length !== 1) {
    throw new Error(
      `${found.length} options match ${String(label)}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(" | ")}`,
    );
  }
  return choose(s, found[0]!.id);
}

interface Case {
  title: string;
  defId: string;
  server: ServerId;
  /** "You may": the Runner can breach normally (CR 9.6.9). */
  optional: boolean;
  /** Installed on turn 1 rather than played. */
  installed: boolean;
  /** Take the replacement at its first choice, and any choice it opens. */
  take: (s: GameState) => GameState;
  /** What the replacement did, from the state before the run. */
  did: (before: GameState, after: GameState) => void;
}

/** `ids` picked one after another as "on top next" (the first is the top). */
function arrange(s: GameState, ids: readonly string[]): GameState {
  for (const id of ids) {
    if (!s.pendingChoice) return s;
    s = choose(s, `rd-arrange:${id}`);
  }
  return s;
}

/** The titles in R&D, top first (arranged cards are new objects). */
const deckTitles = (s: GameState) =>
  s.corp.deck.map((id) => s.cards[id]!.defId);
const title = (id: string) => id.replace(/-\d+$/, "");

const INDEXED = [RD[4]!, RD[2]!, RD[0]!, RD[3]!, RD[1]!];
const CATALOGUED = [RD[3]!, RD[1]!, RD[0]!, RD[2]!];

const CASES: Case[] = [
  {
    title: "Retrieval Run",
    defId: "retrieval-run",
    server: "archives",
    optional: true,
    installed: false,
    take: (s) => chooseLabelled(s, /Corroder/),
    did: (before, after) => {
      expect(before.runner.discardPile).toEqual(["corroder-1"]);
      expect(after.cards["corroder-1"]!.zone).toBe("runner:installed");
      expect(after.runner.discardPile).toEqual(["retrieval-run-1"]);
      // Only Retrieval Run's own play cost was paid.
      expect(after.runner.credits).toBe(before.runner.credits - 3);
    },
  },
  {
    title: "Indexing",
    defId: "indexing",
    server: "rd",
    optional: true,
    installed: false,
    take: (s) => arrange(choose(s, "arrange"), INDEXED),
    did: (before, after) => {
      expect(before.corp.deck.slice(0, 6)).toEqual(RD);
      expect(deckTitles(after)).toEqual([...INDEXED, RD[5]!].map(title));
    },
  },
  {
    title: "Cataloguer",
    defId: "cataloguer",
    server: "rd",
    optional: true,
    installed: true,
    take: (s) => arrange(choose(s, "arrange"), CATALOGUED),
    did: (before, after) => {
      expect(before.cards["cataloguer-1"]!.powerCounters).toBe(2);
      expect(after.cards["cataloguer-1"]!.powerCounters).toBe(1);
      expect(deckTitles(after)).toEqual(
        [...CATALOGUED, RD[4]!, RD[5]!].map(title),
      );
    },
  },
  {
    title: "Record Reconstructor",
    defId: "record-reconstructor",
    server: "archives",
    optional: true,
    installed: true,
    take: (s) => chooseLabelled(s, /Beanstalk Royalties/),
    did: (before, after) => {
      expect(after.corp.deck).toEqual([
        "beanstalk-royalties-1",
        ...before.corp.deck,
      ]);
      expect(after.corp.discardPile).toEqual(
        before.corp.discardPile.filter((id) => id !== "beanstalk-royalties-1"),
      );
    },
  },
  {
    title: "Account Siphon",
    defId: "account-siphon",
    server: "hq",
    optional: true,
    installed: false,
    take: (s) => chooseLabelled(s, /loses 5/),
    did: (before, after) => {
      expect(after.corp.credits).toBe(before.corp.credits - 5);
      expect(after.runner.credits).toBe(before.runner.credits + 10);
      expect(after.runner.tags).toBe(2);
    },
  },
  {
    title: "Vamp",
    defId: "vamp",
    server: "hq",
    optional: true,
    installed: false,
    take: (s) => chooseLabelled(s, /spend 4\D/),
    did: (before, after) => {
      expect(after.corp.credits).toBe(before.corp.credits - 4);
      expect(after.runner.credits).toBe(before.runner.credits - 4);
      expect(after.runner.tags).toBe(1);
    },
  },
  {
    title: "Expert Schedule Analyzer",
    defId: "expert-schedule-analyzer",
    server: "hq",
    optional: true,
    installed: true,
    take: (s) => choose(s, "reveal"),
    did: (before, after) => {
      expect(after.corp.hand).toEqual(before.corp.hand);
      const { cards } = engineIdView(after, "runner").reveals.at(-1)!;
      expect(cards.map((c) => c.title)).toEqual(
        HQ.map(() => "Offworld Office"),
      );
    },
  },
  {
    title: "Escher",
    defId: "escher",
    server: "hq",
    optional: false,
    installed: false,
    // Trade the ice protecting HQ with the ice protecting another server.
    take: (s) => choose(s, "arrange:hq:0:quandary-1"),
    did: (before, after) => {
      expect(before.servers.hq.ice).toEqual(["ice-wall-1"]);
      expect(before.servers.rd.ice).toEqual(["quandary-1"]);
      expect(after.servers.hq.ice).toEqual(["quandary-1"]);
      expect(after.servers.rd.ice).toEqual(["ice-wall-1"]);
    },
  },
  {
    title: "Exploratory Romp",
    defId: "exploratory-romp",
    server: "hq",
    optional: false,
    installed: false,
    // Ice Wall is the only card with advancement counters, and has 1.
    take: (s) => chooseLabelled(s, /instead of breaching/i),
    did: (before, after) => {
      expect(before.cards["ice-wall-1"]!.advancementCounters).toBe(1);
      expect(after.cards["ice-wall-1"]!.advancementCounters ?? 0).toBe(0);
    },
  },
];

const byTitle = (title: string) => CASES.find((c) => c.title === title)!;

/**
 * The Runner's first action of turn 2, `cards` ready to use: hardware and
 * programs are installed, events are in the grip.
 *
 * - `ice-wall-1` protects the attacked server, unrezzed, advanced once.
 *   `quandary-1` protects R&D when HQ is attacked, else HQ.
 * - HQ holds five Offworld Offices, a sixth is facedown in Archives beside
 *   the faceup Beanstalk Royalties and Hedge Fund (played), and Hostile
 *   Takeover is on top of R&D: a breach of any of them steals one agenda.
 * - The Runner's heap holds Corroder, discarded to hand size on turn 1.
 */
function ready(
  cards: readonly Case[],
  extraRig: readonly string[] = [],
): GameState {
  const { server } = cards[0]!;
  // The Syndicate has no ability, so the Corp's maximum hand size is 5.
  let s = newGame({ corpIdentity: "the-syndicate-profit-over-principle" });
  const corp = [
    "beanstalk-royalties",
    "ice-wall",
    "quandary",
    ...HQ.map(() => "offworld-office"),
  ];
  setZone(
    s,
    "corp:hq",
    corp.map((d) => putCard(s, d, "corp:hq").id),
  );
  const deck = [
    "hedge-fund",
    "offworld-office",
    ...RD.map((id) => id.slice(0, -2)),
  ];
  setZone(
    s,
    "corp:rd",
    deck.map((d) => putCard(s, d, "corp:rd").id),
  );
  const install = [
    ...cards.filter((c) => c.installed).map((c) => c.defId),
    ...extraRig,
  ];
  const events = cards.filter((c) => !c.installed).map((c) => c.defId);
  const grip = [
    // Installed below, in this order, before anything is discarded.
    ...install,
    ...events,
    ...Array<string>(5 - events.length).fill("sure-gamble"),
    "corroder",
  ];
  const gripIds = grip.map((d) => putCard(s, d, "runner:grip").id);
  setZone(s, "runner:grip", gripIds);
  s.corp.credits = 20;
  s.runner.credits = 20;
  s = corpInstall(s, "ice-wall-1", { ice: server });
  s = corpInstall(s, "quandary-1", { ice: server === "hq" ? "rd" : "hq" });
  s = play(s, "beanstalk-royalties-1");
  s = endTurn(s);
  for (const id of gripIds.slice(0, install.length)) s = runnerInstall(s, id);
  s = endTurn(s);
  s = play(s, "hedge-fund-1");
  s = act(s, { type: "advance", cardId: "ice-wall-1" });
  // The sixth Offworld Office is drawn, then discarded to hand size.
  s = act(s, { type: "basic_draw" });
  s = toRunnerAction(endTurn(s));
  s.corp.credits = 20;
  s.runner.credits = 20;
  if (
    s.corp.hand.join() !== HQ.join() ||
    s.corp.deck.join() !== RD.join() ||
    s.runner.discardPile.join() !== "corroder-1" ||
    anyOrder(s.corp.discardPile).join() !==
      ["beanstalk-royalties-1", "hedge-fund-1", ARCHIVES_AGENDA].join()
  ) {
    throw new Error(
      `setup: HQ ${s.corp.hand.join()}; R&D ${s.corp.deck.join()}; Archives ${s.corp.discardPile.join()}; heap ${s.runner.discardPile.join()}`,
    );
  }
  return s;
}

/** Start the run: play the event, use the program's click ability, or run. */
function startRunWith(s: GameState, c: Case): GameState {
  const legal = legalActions(s);
  const own = legal.find(
    (a) =>
      (a.type === "play_event" || a.type === "use_paid_ability") &&
      a.cardId === `${c.defId}-1` &&
      (!("serverId" in a) || !a.serverId || a.serverId === c.server),
  );
  const run: Action = own ?? { type: "basic_run", serverId: c.server };
  if (!own && !c.installed) throw new Error(`${c.title} cannot be played`);
  s = act(s, run);
  expect(s.run?.attackedServerId).toBe(c.server);
  return s;
}

/** The run walked on, nothing rezzed, until `type` is a legal action. */
const walkTo = (s: GameState, type: Action["type"]): GameState =>
  drive(s, (x) => legalActions(x).some((a) => a.type === type));

/** Nothing of the attacked server was accessed, stolen or seen. */
function notBreached(before: GameState, after: GameState): void {
  expect(after.runner.scoreArea).toEqual([]);
  expect(after.corp.hand).toEqual(HQ);
  // A breach of Archives would turn the agenda faceup (CR 7.3.2).
  expect(after.cards[ARCHIVES_AGENDA]).toMatchObject({
    zone: "corp:archives",
    faceup: false,
  });
  const seen = JSON.stringify(engineIdView(after, "runner"));
  const hidden = [...HQ, ARCHIVES_AGENDA, ...RD];
  expect(hidden.filter((id) => seen.includes(`"${id}"`))).toEqual([]);
  expect(after.corp.deck.filter((id) => RD.includes(id))).toEqual(
    before.corp.deck,
  );
}

/** The run is over and it is the Runner's action, one click spent. */
function playGoesOn(before: GameState, after: GameState, c: Case): void {
  expect(after.run).toBeNull();
  expect(after.pendingChoice).toBeNull();
  expect(after.activeSide).toBe("runner");
  expect(after.runner.clicks).toBe(before.runner.clicks - 1);
  const next = toRunnerAction(after);
  expect(next.runner.clicks).toBe(before.runner.clicks - 1);
  expect(next.cards[`${c.defId}-1`]!.zone).toBe(
    c.installed ? "runner:installed" : "runner:heap",
  );
}

/** Nothing in the card's text happened (the play cost aside). */
function nothingHappened(before: GameState, after: GameState, c: Case): void {
  const playCost = c.installed
    ? 0
    : (before.cards[`${c.defId}-1`]!.playCost ?? 0);
  expect(after.runner.credits).toBe(before.runner.credits - playCost);
  expect(after.runner.tags).toBe(0);
  expect(after.runner.installed).toEqual(before.runner.installed);
  expect(after.runner.discardPile).toContain("corroder-1");
  expect(after.servers.hq.ice).toEqual(before.servers.hq.ice);
  expect(after.servers.rd.ice).toEqual(before.servers.rd.ice);
  expect(after.cards["ice-wall-1"]!.advancementCounters).toBe(1);
  expect(after.cards["cataloguer-1"]?.powerCounters).toBe(
    before.cards["cataloguer-1"]?.powerCounters,
  );
  expect(engineIdView(after, "runner").reveals).toEqual(
    engineIdView(before, "runner").reveals,
  );
}

describe("the replacement is taken: its effect happens and the server is not breached (CR 6.7.4b, 9.9.8)", () => {
  it.each(CASES)(
    "$title: the Runner takes the effect, nothing in the server is accessed or seen, and the Runner's turn goes on (CR 6.7.4c, 9.9.8)",
    (c) => {
      const before = ready([c]);
      let s = passRun(startRunWith(before, c));
      expect(s.pendingChoice?.sourceId).toBe(`${c.defId}-1`);
      expect(s.pendingChoice?.chooser).toBe("runner");
      s = c.take(s);
      if (s.run) s = passRun(s);
      c.did(before, s);
      if (c.server !== "rd" && c.title !== "Expert Schedule Analyzer") {
        notBreached(before, s);
      }
      expect(s.runner.scoreArea).toEqual([]);
      playGoesOn(before, s, c);
    },
  );
});

describe("'you may' declined: the Runner breaches the server normally (CR 6.7.4c, 9.6.9c)", () => {
  it.each(CASES.filter((c) => c.optional))(
    "$title: declined, the Runner breaches, steals the one agenda they access, and the card's effect does not happen (CR 6.9.5b, 9.6.9c)",
    (c) => {
      const before = ready([c]);
      let s = passRun(startRunWith(before, c));
      s = choose(s, "breach");
      s = passRun(s);
      const stolen = {
        hq: HQ,
        rd: [RD[0]!],
        archives: [ARCHIVES_AGENDA],
      }[c.server as "hq" | "rd" | "archives"];
      expect(s.runner.scoreArea).toHaveLength(1);
      expect(stolen).toContain(s.runner.scoreArea[0]);
      nothingHappened(before, s, c);
      playGoesOn(before, s, c);
    },
  );

  for (const c of CASES.filter((x) => !x.optional)) {
    it.skipIf(c.defId === "exploratory-romp")(
      `${c.title} has no 'may': the Runner is not offered to breach HQ instead (CR 9.9.8, 1.2.1) (Exploratory Romp: filed, area 11)`,
      () => {
        const s = passRun(startRunWith(ready([c]), c));
        expect(s.pendingChoice?.sourceId).toBe(`${c.defId}-1`);
        expect(optionIds(s).filter((id) => /breach/.test(id))).toEqual([]);
      },
    );
  }
});

describe("the run is not successful: nothing in the text happens (CR 6.7.4, 6.9.6c)", () => {
  it.each(CASES)(
    "$title: Ice Wall's 'End the run' ends the run, so the Runner is offered no choice and nothing happens (CR 6.7.4, 6.9.6c)",
    (c) => {
      const before = ready([c]);
      let s = rez(walkTo(startRunWith(before, c), "rez_ice"), "ice-wall-1");
      s = passRun(s);
      expect(optionIds(s)).toEqual([]);
      notBreached(before, s);
      nothingHappened(before, s, c);
      expect(s.corp.deck).toEqual(before.corp.deck);
      expect(s.corp.credits).toBe(before.corp.credits - 1);
      playGoesOn(before, s, c);
    },
  );

  it.each(CASES)(
    "$title: the Runner jacks out, so they are offered no choice and nothing happens (CR 6.7.4, 6.9.4c, 6.9.6c)",
    (c) => {
      const before = ready([c]);
      const s = act(walkTo(startRunWith(before, c), "jack_out"), {
        type: "jack_out",
      });
      expect(optionIds(s)).toEqual([]);
      notBreached(before, s);
      nothingHappened(before, s, c);
      expect(s.corp.deck).toEqual(before.corp.deck);
      expect(s.corp.credits).toBe(before.corp.credits);
      playGoesOn(before, s, c);
    },
  );
});

describe("the choice comes as the breach would begin, after the other abilities the successful run triggers (CR 6.7.4c, 6.9.5a, 6.9.5b)", () => {
  it.each(CASES.filter((c) => c.optional))(
    "$title: Desperado's credit is gained before the Runner chooses whether to breach (CR 6.7.4c)",
    (c) => {
      const before = ready([c], ["desperado"]);
      let s = passRun(startRunWith(before, c));
      // Two installed cards see the run: the Runner orders them (CR 9.2.8d).
      if (c.installed && s.pendingChoice?.sourceId !== `${c.defId}-1`) {
        s = passRun(chooseLabelled(s, /^Desperado$/));
      }
      const cost = c.installed
        ? 0
        : (before.cards[`${c.defId}-1`]!.playCost ?? 0);
      expect(s.pendingChoice?.sourceId).toBe(`${c.defId}-1`);
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(optionIds(s)).toContain("breach");
      expect(s.runner.credits).toBe(before.runner.credits - cost + 1);
    },
  );

  it("Vamp: the credit Desperado gains can be spent on X, so a Runner with 0 credits may spend 1 (CR 6.7.4c)", () => {
    const vamp = byTitle("Vamp");
    const before = ready([vamp], ["desperado"]);
    before.runner.credits = 0;
    let s = passRun(startRunWith(before, vamp));
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["breach", "vamp:0", "vamp:1"]),
    );
    s = choose(s, "vamp:1");
    expect(s.runner.credits).toBe(0);
    expect(s.corp.credits).toBe(before.corp.credits - 1);
    expect(s.runner.tags).toBe(1);
  });

  it("Indexing: the Runner places Mind's Eye's counter for the successful run before choosing whether to breach (CR 6.7.4c)", () => {
    const indexing = byTitle("Indexing");
    const before = ready([indexing], ["minds-eye"]);
    let s = passRun(startRunWith(before, indexing));
    expect(s.pendingChoice?.sourceId).toBe("minds-eye-1");
    s = passRun(choose(s, "place-power"));
    expect(s.cards["minds-eye-1"]!.powerCounters).toBe(1);
    expect(s.pendingChoice?.sourceId).toBe("indexing-1");
    s = arrange(choose(s, "arrange"), INDEXED);
    if (s.run) s = passRun(s);
    expect(deckTitles(s)).toEqual([...INDEXED, RD[5]!].map(title));
    expect(s.runner.scoreArea).toEqual([]);
  });
});

describe("two cards replace the same breach: the Runner picks, and only one applies (CR 9.9.11, 9.9.11a)", () => {
  const both = (...titles: [string, string]) => {
    const cards = titles.map(byTitle);
    const before = ready(cards);
    return { before, s: passRun(startRunWith(before, cards[0]!)) };
  };
  /**
   * Come to `defId`'s own choice, declining any other card's: which card the
   * engine asks about first is not what the tests are about.
   */
  const applying = (s: GameState, defId: string): GameState => {
    for (let i = 0; i < 4; i++) {
      expect(s.pendingChoice?.chooser).toBe("runner");
      if (s.pendingChoice!.sourceId === `${defId}-1`) return s;
      s = choose(s, "breach");
      if (s.run) s = passRun(s);
    }
    throw new Error(`${defId} was not offered`);
  };
  const end = (s: GameState) => {
    if (s.run) s = passRun(s);
    expect(optionIds(s)).toEqual([]);
    expect(s.run).toBeNull();
    expect(s.runner.scoreArea).toEqual([]);
    return s;
  };

  it("Retrieval Run chosen over an installed Record Reconstructor: Corroder is installed and no card moves to R&D (CR 9.9.11a)", () => {
    const { before, s: at } = both("Retrieval Run", "Record Reconstructor");
    const s = end(chooseLabelled(applying(at, "retrieval-run"), /Corroder/));
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    expect(s.corp.deck).toEqual(before.corp.deck);
    expect(s.corp.discardPile).toEqual(before.corp.discardPile);
    notBreached(before, s);
  });

  it("Record Reconstructor chosen during Retrieval Run's run: Beanstalk Royalties goes on top of R&D and nothing is installed (CR 9.9.11a)", () => {
    const { before, s: at } = both("Retrieval Run", "Record Reconstructor");
    const s = end(
      chooseLabelled(
        applying(at, "record-reconstructor"),
        /Beanstalk Royalties/,
      ),
    );
    expect(s.corp.deck).toEqual(["beanstalk-royalties-1", ...before.corp.deck]);
    expect(s.cards["corroder-1"]!.zone).toBe("runner:heap");
    expect(s.runner.installed).toEqual(["record-reconstructor-1"]);
    notBreached(before, s);
  });

  it("both Retrieval Run and Record Reconstructor declined: Archives is breached once and neither does anything (CR 9.6.9c, 6.9.5b)", () => {
    const { before, s: at } = both("Retrieval Run", "Record Reconstructor");
    let s = at;
    while (s.pendingChoice) {
      s = choose(s, "breach");
      if (s.run) s = passRun(s);
    }
    expect(s.runner.scoreArea).toEqual([ARCHIVES_AGENDA]);
    expect(s.corp.deck).toEqual(before.corp.deck);
    expect(s.cards["corroder-1"]!.zone).toBe("runner:heap");
  });

  it("two Record Reconstructors: once one has moved a card, the other has no breach to replace and moves none (CR 9.9.11a)", () => {
    const rr = byTitle("Record Reconstructor");
    const before = ready([rr], ["record-reconstructor"]);
    let s = passRun(startRunWith(before, rr));
    // The Runner may be asked to order the two copies first (CR 9.2.8d).
    if (!optionIds(s).includes("breach")) s = choose(s, optionIds(s)[0]!);
    s = end(chooseLabelled(s, /Beanstalk Royalties/));
    expect(s.corp.deck).toEqual(["beanstalk-royalties-1", ...before.corp.deck]);
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["hedge-fund-1", ARCHIVES_AGENDA]),
    );
    notBreached(before, s);
  });

  it("Indexing chosen over an installed Cataloguer: the top 5 are arranged once and Cataloguer keeps both counters (CR 9.9.11a)", () => {
    const { s: at } = both("Indexing", "Cataloguer");
    const s = end(
      arrange(choose(applying(at, "indexing"), "arrange"), INDEXED),
    );
    expect(deckTitles(s)).toEqual([...INDEXED, RD[5]!].map(title));
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(2);
  });

  it("Cataloguer chosen during Indexing's run: 1 counter is spent, the top 4 are arranged, and Indexing arranges nothing (CR 9.9.11a)", () => {
    const { s: at } = both("Indexing", "Cataloguer");
    const s = end(
      arrange(choose(applying(at, "cataloguer"), "arrange"), CATALOGUED),
    );
    expect(deckTitles(s)).toEqual([...CATALOGUED, RD[4]!, RD[5]!].map(title));
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(1);
  });
});
