/**
 * Conditions printed on assets, agendas, operations, resources, hardware and
 * identities that look at a turn, a score or a run: just below, at and above
 * the number or state each names, and the exact result.
 *
 * CR 9.1.2: the instructions of an ability are carried out in order, so a
 * condition is read when its instruction resolves. CR 9.1.6: a player may
 * decline an optional effect. CR 9.3.6f, 1.17: "threat 3" works while any
 * player has 3 or more agenda points. CR 1.2.4: a player does as much of an
 * instruction as they can.
 *
 * Each `describe` quotes the card it reads.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
} from "../helpers/game.js";
import { step, walk } from "../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A choice that opened: who chose, and between which options. */
interface Asked {
  chooser: string;
  options: string[];
}

/** The one passive action `walk` leaves to its caller, if any is due now. */
function idleAction(s: GameState): Action | undefined {
  if (s.pendingChoice) return undefined;
  const legal = legalActions(s);
  return legal.find(
    (a) =>
      a.type === "accept_damage" ||
      (a.type === "basic_gain_credit" && s.timingKey.endsWith(".takeAction")),
  );
}

/**
 * Play on passively until `stop`, spending spare clicks for credits and
 * preventing no damage, and answer the choices that open with `picks` in
 * order, each by its label. Fails on a choice past the last pick: the rules
 * give no player that choice there.
 */
function playOut(
  s: GameState,
  stop: (s: GameState) => boolean,
  picks: readonly RegExp[] = [],
  rez: readonly string[] = [],
): { s: GameState; asked: Asked[] } {
  const asked: Asked[] = [];
  const answer = (x: GameState) => {
    const { chooser, options } = x.pendingChoice!;
    const labels = options.map((o) => o.label);
    const pick = picks[asked.length];
    if (!pick) {
      expect.fail(
        `choice ${asked.length + 1} is one too many: the ${chooser} is asked at ${x.timingKey} to choose between ${labels.join(" / ")}`,
      );
    }
    asked.push({ chooser, options: labels });
    return options.find((o) => pick.test(o.label))?.id;
  };
  for (;;) {
    s = walk(s, (x) => x.done || stop(x) || !!idleAction(x), { answer, rez });
    if (s.done || stop(s)) return { s, asked };
    s = step(s, idleAction(s)!);
  }
}

const runOver = (s: GameState) => !s.run;
const runnerActs = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run;
const corpActs = (s: GameState) => s.timingKey === "corp.takeAction";
const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** The Corp identity that prints no ability of use here. */
const NO_TEXT = "the-syndicate-profit-over-principle";

/** A game with a textless Corp identity and credits to spare. */
function game(setup: Parameters<typeof newGame>[0]): GameState {
  const s = newGame({ corpIdentity: NO_TEXT, ...setup });
  // How the players got their credits is not what these tests are about.
  s.corp.credits = 30;
  s.runner.credits = 30;
  return s;
}

/** Take the run action on `server` and play the run out, rezzing `ice`. */
function runOn(s: GameState, server: string, ice: string[] = []): GameState {
  s = playOut(s, runnerActs).s;
  s = step(s, { type: "basic_run", serverId: server } as Action);
  return playOut(s, runOver, [], ice).s;
}

/** The agenda points each player has, as a table shows them. */
const points = (s: GameState) => ({
  corp: getPublicView(s, "corp").self.scorePoints,
  runner: getPublicView(s, "runner").self.scorePoints,
});

// "Draw 2 cards. You may play 1 non-terminal operation from HQ. / Threat 3 ->
// If this operation is the first mandate you played this turn, you may pay
// 3[credit] to gain [click]."
describe("Sudden Commandment (CR 9.1.2, 9.3.6f)", () => {
  const done = (s: GameState) => !s.pendingChoice;
  const pay = /3 ?\[credit\]|[Pp]ay|\[click\]/;

  /** The Corp's first action of the turn after they scored `agenda`, if any. */
  function ready(agenda: string | null): GameState {
    let s = game({
      hq: [
        "sudden-commandment",
        "sudden-commandment",
        ...(agenda ? [agenda] : []),
      ],
      rd: Array<string>(12).fill("ice-wall"),
    });
    if (agenda) s = toCorpAction(endTurn(installAndScore(s, `${agenda}-1`)));
    s.corp.credits = 20;
    return s;
  }
  const first = "sudden-commandment-1";
  const second = "sudden-commandment-2";

  for (const { agenda, threat } of [
    { agenda: null, threat: 0 },
    { agenda: "above-the-law", threat: 2 },
  ]) {
    it(`at threat ${threat} the Corp draws 2 and is asked only for an operation to play (CR 9.3.6f)`, () => {
      const s = ready(agenda);
      expect(points(s).corp).toBe(threat);
      const hq = s.corp.hand.length;
      const clicks = s.corp.clicks;
      const { s: after, asked } = playOut(play(s, first), done, [/Decline/]);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.chooser).toBe("corp");
      expect(after.corp.hand).toHaveLength(hq + 1); // one played, two drawn
      expect(after.corp.credits).toBe(19);
      expect(after.corp.clicks).toBe(clicks - 1);
    });
  }

  it("at threat 3 the first mandate of the turn offers a [click] for 3 credits (CR 9.3.6f)", () => {
    const s = ready("global-food-initiative");
    expect(points(s).corp).toBe(3);
    const clicks = s.corp.clicks;
    const { s: after, asked } = playOut(play(s, first), done, [/Decline/, pay]);
    expect(asked.map((a) => a.chooser)).toEqual(["corp", "corp"]);
    expect(asked[1]!.options).toHaveLength(2);
    expect(after.corp.credits).toBe(16);
    expect(after.corp.clicks).toBe(clicks);
  });

  it("at threat 3 the Corp may decline: no credits paid, no [click] gained (CR 9.1.6)", () => {
    const s = ready("global-food-initiative");
    const clicks = s.corp.clicks;
    const { s: after } = playOut(play(s, first), done, [/Decline/, /Decline/]);
    expect(after.corp.credits).toBe(19);
    expect(after.corp.clicks).toBe(clicks - 1);
  });

  it("at threat 3 with 2 credits left the Corp cannot pay 3 and gains nothing (CR 9.1.2)", () => {
    const s = ready("global-food-initiative");
    s.corp.credits = 3;
    const clicks = s.corp.clicks;
    let after = playOut(
      play(s, first),
      (x) => x.corp.discardPile.includes(first) && !x.pendingChoice,
      [/Decline/, /Decline/],
    ).s;
    after = playOut(after, corpActs).s;
    expect(after.corp.credits).toBe(2);
    expect(after.corp.clicks).toBe(clicks - 1);
  });

  it.skip("a second mandate played as a later action the same turn is not the first: no offer (filed, area 11, CR 9.1.2)", () => {
    let s = ready("global-food-initiative");
    s = playOut(play(s, first), done, [/Decline/, /Decline/]).s;
    const { credits, clicks } = s.corp;
    const { s: after, asked } = playOut(play(s, second), done, [/Decline/]);
    expect(asked).toHaveLength(1);
    expect(after.corp.credits).toBe(credits - 1);
    expect(after.corp.clicks).toBe(clicks - 1);
  });

  it.skip("a second mandate played by the first resolves whole without the offer, then the first makes its own (filed, area 11, CR 9.1.2)", () => {
    const s = ready("global-food-initiative");
    const hq = s.corp.hand.length;
    const clicks = s.corp.clicks;
    const { s: after, asked } = playOut(play(s, first), done, [
      /Sudden Commandment/,
      /Decline/,
      pay,
    ]);
    expect(asked.map((a) => a.chooser)).toEqual(["corp", "corp", "corp"]);
    // Both played, 4 drawn; 1 + 1 to play and 3 once for the [click].
    expect(after.corp.hand).toHaveLength(hq + 2);
    expect(after.corp.credits).toBe(15);
    expect(after.corp.clicks).toBe(clicks);
    expect(after.corp.discardPile).toEqual(
      expect.arrayContaining([first, second]),
    );
  });
});

// "When your turn ends, if you and the Corp have the same number of credits,
// you may gain 2[credit]."
describe("Supercorridor (CR 9.1.2, 9.1.6)", () => {
  /** End the Runner's turn with `difference` more credits than the Corp. */
  function turnEnd(difference: number, picks: RegExp[]) {
    let s = playOut(game({ grip: ["supercorridor"] }), runnerActs).s;
    s = runnerInstall(s, "supercorridor-1");
    s = playOut(s, runnerActs).s;
    // The Runner's three clicks left each gain 1 credit.
    s.runner.credits = s.corp.credits - 3 + difference;
    return playOut(s, corpActs, picks);
  }
  for (const difference of [-1, 1]) {
    it(`${Math.abs(difference)} credit ${difference > 0 ? "more" : "fewer"} than the Corp: no offer (CR 9.1.2)`, () => {
      const { s, asked } = turnEnd(difference, []);
      expect(asked).toEqual([]);
      expect(s.runner.credits).toBe(s.corp.credits + difference);
    });
  }
  it("the same number of credits: the Runner may gain 2 (CR 9.1.6)", () => {
    const { s, asked } = turnEnd(0, [/[Gg]ain/]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.chooser).toBe("runner");
    expect(s.runner.credits).toBe(s.corp.credits + 2);
  });
  it.skip("the same number of credits: the Runner may decline (filed, area 11, CR 9.1.6)", () => {
    const { s, asked } = turnEnd(0, [/Decline/]);
    expect(asked).toHaveLength(1);
    expect(s.runner.credits).toBe(s.corp.credits);
  });
});

const HOPPERS = ["sports-hopper-1", "sports-hopper-2"]; // +1[link] each

/** At the Runner's action with `resource` and `link` installed Sports Hoppers. */
function withLink(resource: string, link: number): GameState {
  let s = game({ grip: [resource, "sports-hopper", "sports-hopper"] });
  s = playOut(s, runnerActs).s;
  s.runner.clicks = 7; // enough to install all and run three times
  s = runnerInstall(s, `${resource}-1`);
  for (const id of HOPPERS.slice(0, link)) s = runnerInstall(s, id);
  return s;
}

// "The first time each turn you make a successful run, draw 1 card. If your
// identity is digital or you have at least 2[link], also gain 1[credit]."
describe("DreamNet (CR 9.1.2)", () => {
  for (const { link, gain } of [
    { link: 0, gain: 0 },
    { link: 1, gain: 0 },
    { link: 2, gain: 1 },
  ]) {
    it(`${link} link: the first successful run each turn draws 1 card and gains ${gain}, the second nothing (CR 9.1.2)`, () => {
      const s = withLink("dreamnet", link);
      const { credits, hand, deck } = s.runner;
      const once = runOn(s, "archives");
      expect(once.runner.hand).toEqual([...hand, deck[0]]);
      expect(once.runner.credits).toBe(credits + gain);
      const twice = runOn(once, "archives");
      expect(twice.runner.hand).toHaveLength(hand.length + 1);
      expect(twice.runner.credits).toBe(credits + gain);
    });
  }

  it("a digital identity with 0 link gains the credit too (CR 9.1.2)", () => {
    let s = game({
      grip: ["dreamnet"],
      runnerIdentity: "apex-invasive-predator",
    });
    s = playOut(s, runnerActs, [/Decline/]).s;
    s = runnerInstall(s, "dreamnet-1");
    const { credits, hand } = s.runner;
    s = runOn(s, "archives");
    expect(s.runner.hand).toHaveLength(hand.length + 1);
    expect(s.runner.credits).toBe(credits + 1);
  });

  it("an unsuccessful run is not the first: the next, successful one draws (CR 9.1.2)", () => {
    let s = corpInstall(
      game({ hq: ["vanilla"], grip: ["dreamnet"] }),
      "vanilla-1",
      { ice: "hq" },
    );
    s = playOut(s, runnerActs).s;
    s = runnerInstall(s, "dreamnet-1");
    const { hand } = s.runner;
    s = runOn(s, "hq", ["vanilla-1"]);
    expect(s.runner.hand).toEqual(hand);
    s = runOn(s, "archives");
    expect(s.runner.hand).toHaveLength(hand.length + 1);
  });

  it("with an empty stack and 2 link the Runner draws nothing and still gains 1 (CR 1.2.4)", () => {
    let s = withLink("dreamnet", 2);
    while (s.runner.deck.length > 0) {
      s = act(s, { type: "basic_draw" });
    }
    const { credits, hand } = s.runner;
    s = runOn(s, "archives");
    expect(s.runner.hand).toEqual(hand);
    expect(s.runner.credits).toBe(credits + 1);
    expect(s.done).toBe(false);
  });
});

// "When your turn begins, gain 1[credit] if you have at least 2[link]."
describe("Underworld Contact (CR 9.1.2)", () => {
  for (const { link, gain } of [
    { link: 0, gain: 0 },
    { link: 1, gain: 0 },
    { link: 2, gain: 1 },
  ]) {
    it(`${link} link: ${gain} gained as the Runner's turn begins (CR 9.1.2)`, () => {
      const s = playOut(withLink("underworld-contact", link), corpActs).s;
      const { credits } = s.runner;
      const { s: after, asked } = playOut(s, runnerActs);
      expect(asked).toEqual([]);
      expect(after.runner.credits).toBe(credits + gain);
    });
  }
});

// "When your turn begins, gain [click] if there are no cards in your grip."
describe("Emptied Mind (CR 9.1.2)", () => {
  for (const { grip, clicks } of [
    { grip: 0, clicks: 5 },
    { grip: 1, clicks: 4 },
  ]) {
    it(`${grip} cards in the grip: the Runner's turn has ${clicks} clicks (CR 9.1.2)`, () => {
      let s = game({ grip: ["emptied-mind"] });
      s = playOut(s, runnerActs).s;
      s = runnerInstall(s, "emptied-mind-1");
      if (grip === 0) s = runnerInstall(s, "runner-program-1");
      s = playOut(playOut(s, corpActs).s, runnerActs).s;
      expect(s.runner.hand).toHaveLength(grip);
      expect(s.runner.clicks).toBe(clicks);
    });
  }
});

// "When your turn begins, gain 1[credit] if you have 2 or fewer cards in your
// grip."
describe('Nathaniel "Gnat" Hall (CR 9.1.2)', () => {
  for (const { grip, gain } of [
    { grip: 1, gain: 1 },
    { grip: 2, gain: 1 },
    { grip: 3, gain: 0 },
  ]) {
    it(`${grip} cards in the grip: ${gain} gained as the turn begins (CR 9.1.2)`, () => {
      const s = game({
        grip: Array<string>(grip - 1).fill("sure-gamble"),
        runnerIdentity: "nathaniel-gnat-hall-one-of-a-kind",
      });
      const after = playOut(s, runnerActs).s;
      expect(after.runner.hand).toHaveLength(grip);
      expect(after.runner.credits).toBe(30 + gain);
    });
  }
});

// "When your discard phase ends, if you have the same number of cards in your
// grip as the Corp has in HQ, you may draw 1 card."
describe("Lat: Ethical Freelancer (CR 9.1.2, 9.1.6)", () => {
  /** The Runner's turn ends with `grip` cards in the grip and 3 in HQ. */
  function discardPhaseEnds(grip: number, picks: RegExp[]) {
    let s = game({
      hq: ["hedge-fund", "hedge-fund"],
      grip: Array<string>(grip - 1).fill("sure-gamble"),
      runnerIdentity: "lat-ethical-freelancer",
    });
    s = playOut(s, runnerActs).s;
    expect(s.corp.hand).toHaveLength(3);
    expect(s.runner.hand).toHaveLength(grip);
    return playOut(s, corpActs, picks);
  }
  for (const grip of [2, 4]) {
    it(`${grip} in the grip and 3 in HQ: no offer (CR 9.1.2)`, () => {
      const { s, asked } = discardPhaseEnds(grip, []);
      expect(asked).toEqual([]);
      expect(s.runner.hand).toHaveLength(grip);
    });
  }
  for (const { pick, hand } of [
    { pick: /[Dd]raw/, hand: 4 },
    { pick: /Decline/, hand: 3 },
  ]) {
    it(`3 in the grip and 3 in HQ: the Runner may draw 1 and ends with ${hand} (CR 9.1.6)`, () => {
      const { s, asked } = discardPhaseEnds(3, [pick]);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.chooser).toBe("runner");
      expect(asked[0]!.options).toHaveLength(2);
      expect(s.runner.hand).toHaveLength(hand);
    });
  }
});

// "Rez only during your action phase. / Whenever the Runner makes a successful
// run on this server, they gain 2[credit]. / When your turn begins, if the
// Runner did not make a successful run on this server during their last turn,
// gain 3[credit]."
describe("Daily Quest (CR 9.1.2)", () => {
  /** At the Runner's action with Daily Quest rezzed behind an unrezzed Vanilla. */
  function ready(): GameState {
    let s = game({ hq: ["daily-quest", "vanilla"] });
    s = corpInstall(s, "daily-quest-1", "new");
    s = corpInstall(s, "vanilla-1", { ice: serverOf(s, "daily-quest-1") });
    s = rez(s, "daily-quest-1");
    return playOut(s, runnerActs).s;
  }
  for (const { name, run, vanilla, runner, corp } of [
    {
      name: "a successful run on it",
      run: "own",
      vanilla: false,
      runner: 2,
      corp: 0,
    },
    {
      name: "an unsuccessful run on it",
      run: "own",
      vanilla: true,
      runner: 0,
      corp: 3,
    },
    {
      name: "a successful run on another server",
      run: "archives",
      vanilla: false,
      runner: 0,
      corp: 3,
    },
    { name: "no run at all", run: null, vanilla: false, runner: 0, corp: 3 },
  ] as const) {
    it(`${name}: the Runner gains ${runner}, then the Corp ${corp} as their turn begins (CR 9.1.2)`, () => {
      let s = ready();
      const before = { runner: s.runner.credits, corp: s.corp.credits };
      if (run) {
        s = runOn(
          s,
          run === "own" ? serverOf(s, "daily-quest-1") : run,
          vanilla ? ["vanilla-1"] : [],
        );
      }
      expect(s.runner.credits).toBe(before.runner + runner);
      s = playOut(s, corpActs).s;
      expect(s.corp.credits).toBe(before.corp + corp);
    });
  }

  it("a successful run two turns ago does not stop the credits (CR 9.1.2)", () => {
    let s = ready();
    s = runOn(s, serverOf(s, "daily-quest-1"));
    s = playOut(playOut(s, corpActs).s, runnerActs).s;
    const { credits } = s.corp;
    s = playOut(s, corpActs).s;
    expect(s.corp.credits).toBe(credits + 3);
  });

  it("may be rezzed in the Corp's action phase and at no other time (CR 8.1.1)", () => {
    let s = game({ hq: ["daily-quest"] });
    s = corpInstall(s, "daily-quest-1", "new");
    const rezListed = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "rez_asset" && a.cardId === "daily-quest-1",
      );
    const seen = new Map<boolean, Set<string>>([
      [true, new Set()],
      [false, new Set()],
    ]);
    const look = (x: GameState) => {
      seen.get(rezListed(x))!.add(`${x.activeSide} ${x.timingKey}`);
      return false;
    };
    s = playOut(s, (x) => look(x) || runnerActs(x)).s;
    s = playOut(s, (x) => look(x) || corpActs(x)).s;
    playOut(s, (x) => look(x) || (corpActs(x) && x.corp.clicks < 3));
    const windows = [...seen.get(true)!];
    expect(windows.length).toBeGreaterThan(0);
    expect(windows.filter((w) => !w.startsWith("corp corp.action"))).toEqual(
      [],
    );
  });
});

// "When your turn ends, gain 1[credit] if you made a successful run this turn;
// otherwise, trash Grifter."
describe("Grifter (CR 9.1.2)", () => {
  for (const { name, server, ice, stays } of [
    { name: "a successful run", server: "archives", ice: [], stays: true },
    {
      name: "only an unsuccessful run",
      server: "hq",
      ice: ["vanilla-1"],
      stays: false,
    },
    { name: "no run", server: null, ice: [], stays: false },
  ]) {
    it(`${name} this turn: ${stays ? "1 credit, and it stays" : "it is trashed for nothing"} (CR 9.1.2)`, () => {
      let s = game({ hq: ["vanilla"], grip: ["grifter"] });
      s = corpInstall(s, "vanilla-1", { ice: "hq" });
      s = playOut(s, runnerActs).s;
      s = runnerInstall(s, "grifter-1");
      if (server) s = runOn(s, server, ice);
      s = playOut(s, runnerActs).s;
      const clicks = s.runner.clicks;
      const { credits } = s.runner;
      s = playOut(s, corpActs).s;
      expect(s.runner.credits).toBe(credits + clicks + (stays ? 1 : 0));
      expect(zone(s, "grifter-1")).toBe(
        stays ? "runner:installed" : "runner:heap",
      );
    });
  }

  it("a successful run last turn does not count: it is trashed as this turn ends (CR 9.1.2)", () => {
    let s = playOut(game({ grip: ["grifter"] }), runnerActs).s;
    s = runnerInstall(s, "grifter-1");
    s = playOut(runOn(s, "archives"), corpActs).s;
    expect(zone(s, "grifter-1")).toBe("runner:installed");
    s = playOut(playOut(s, runnerActs).s, corpActs).s;
    expect(zone(s, "grifter-1")).toBe("runner:heap");
  });
});

// "When you score this agenda, if there is another copy of Megaprix Qualifier
// in either player's score area, place 1 agenda counter on this agenda. / While
// this agenda has a hosted agenda counter, it is worth 1 more agenda point."
describe("Megaprix Qualifier (CR 9.1.2)", () => {
  const counters = (s: GameState, id: string) =>
    s.cards[id]!.agendaCounters ?? 0;

  it("the only copy scored gets no counter; the next one gets 1 and is worth 2 (CR 9.1.2)", () => {
    let s = game({ hq: ["megaprix-qualifier", "megaprix-qualifier"] });
    s = installAndScore(s, "megaprix-qualifier-1");
    expect(counters(s, "megaprix-qualifier-1")).toBe(0);
    expect(points(s).corp).toBe(1);
    s = installAndScore(s, "megaprix-qualifier-2");
    expect(counters(s, "megaprix-qualifier-2")).toBe(1);
    expect(counters(s, "megaprix-qualifier-1")).toBe(0);
    expect(points(s).corp).toBe(3);
  });

  it("another agenda in the score area is no copy: no counter (CR 9.1.2)", () => {
    let s = game({ hq: ["breaking-news", "megaprix-qualifier"] });
    s = installAndScore(s, "breaking-news-1");
    s = installAndScore(s, "megaprix-qualifier-1");
    expect(counters(s, "megaprix-qualifier-1")).toBe(0);
    expect(points(s).corp).toBe(2);
  });

  it("a copy the Runner stole counts, and is worth 1 to them (CR 9.1.2)", () => {
    let s = game({ hq: ["megaprix-qualifier", "megaprix-qualifier"] });
    s = corpInstall(s, "megaprix-qualifier-1", "new");
    s = runOn(s, serverOf(s, "megaprix-qualifier-1"));
    expect(points(s)).toEqual({ corp: 0, runner: 1 });
    s = installAndScore(playOut(s, corpActs).s, "megaprix-qualifier-2");
    expect(counters(s, "megaprix-qualifier-2")).toBe(1);
    expect(points(s)).toEqual({ corp: 2, runner: 1 });
  });
});

// "This operation is not trashed until your next turn begins. / Whenever the
// Runner makes a successful run on a server protected by ice, do 2 meat
// damage."
describe("Argus Crackdown (CR 9.1.2)", () => {
  function ready(): GameState {
    let s = game({
      hq: ["argus-crackdown", "vanilla"],
      grip: Array<string>(4).fill("sure-gamble"),
    });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = play(s, "argus-crackdown-1");
    return playOut(s, runnerActs).s;
  }

  it("a successful run on a server with ice, rezzed or not, does 2 meat damage each time; one on a bare server none (CR 9.1.2)", () => {
    let s = runOn(ready(), "archives");
    expect(s.runner.hand).toHaveLength(5);
    s = runOn(s, "hq");
    expect(s.cards["vanilla-1"]!.rezzed).toBe(false);
    expect(s.runner.hand).toHaveLength(3);
    s = runOn(s, "hq");
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.discardPile).toHaveLength(4);
  });

  it("an unsuccessful run on the iced server does none (CR 9.1.2)", () => {
    const s = runOn(ready(), "hq", ["vanilla-1"]);
    expect(s.runner.hand).toHaveLength(5);
  });

  it("stays out of Archives until the Corp's next turn begins, and is over then (CR 9.1.2)", () => {
    let s = ready();
    expect(s.corp.discardPile).not.toContain("argus-crackdown-1");
    s = playOut(s, corpActs).s;
    expect(s.corp.discardPile).toEqual(["argus-crackdown-1"]);
    s = runOn(s, "hq");
    expect(s.runner.hand).toHaveLength(5);
  });
});

// "When your turn begins, do 1 net damage if there is no ice protecting this
// server."
describe("Bio-Ethics Association (CR 9.1.2)", () => {
  for (const { name, own, net } of [
    { name: "no ice anywhere", own: null, net: 1 },
    { name: "ice on another server only", own: false, net: 1 },
    { name: "one unrezzed piece of ice on its own server", own: true, net: 0 },
  ]) {
    it(`${name}: ${net} net damage as the Corp's turn begins (CR 9.1.2)`, () => {
      let s = game({
        hq: ["bio-ethics-association", "vanilla"],
        grip: Array<string>(2).fill("sure-gamble"),
      });
      s = corpInstall(s, "bio-ethics-association-1", "new");
      if (own !== null) {
        s = corpInstall(s, "vanilla-1", {
          ice: own ? serverOf(s, "bio-ethics-association-1") : "hq",
        });
      }
      s = rez(s, "bio-ethics-association-1");
      s = playOut(s, runnerActs).s;
      expect(s.runner.hand).toHaveLength(3);
      s = playOut(s, corpActs).s;
      expect(s.runner.hand).toHaveLength(3 - net);
      expect(s.runner.discardPile).toHaveLength(net);
    });
  }
});

// "When your action phase ends, if a piece of ice was rezzed this turn, draw 2
// cards or remove 1 tag. If no ice was rezzed this turn, trash this resource."
describe("Underdome Irregulars (CR 9.1.2)", () => {
  function ready(): GameState {
    let s = game({ hq: ["vanilla"], grip: ["underdome-irregulars"] });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = playOut(s, runnerActs).s;
    return runnerInstall(s, "underdome-irregulars-1");
  }

  for (const { pick, drawn, tags } of [
    { pick: /[Dd]raw/, drawn: 2, tags: 1 },
    { pick: /tag/, drawn: 0, tags: 0 },
  ]) {
    it(`ice was rezzed: the Runner chooses, drawing ${drawn} and keeping ${tags} of 1 tag, and it stays (CR 1.14.5)`, () => {
      let s = ready();
      s.runner.tags = 1; // how they got it is not what the test is about
      s = runOn(s, "hq", ["vanilla-1"]);
      const hand = s.runner.hand.length;
      const { s: after, asked } = playOut(s, corpActs, [pick]);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.chooser).toBe("runner");
      expect(asked[0]!.options).toHaveLength(2);
      expect(after.runner.hand).toHaveLength(hand + drawn);
      expect(after.runner.tags).toBe(tags);
      expect(zone(after, "underdome-irregulars-1")).toBe("runner:installed");
    });
  }

  it("a run past ice left unrezzed: it is trashed and gives nothing (CR 9.1.2)", () => {
    let s = ready();
    s.runner.tags = 1;
    s = runOn(s, "hq");
    const hand = s.runner.hand.length;
    const { s: after, asked } = playOut(s, corpActs);
    expect(asked).toEqual([]);
    expect(after.runner.hand).toHaveLength(hand);
    expect(after.runner.tags).toBe(1);
    expect(zone(after, "underdome-irregulars-1")).toBe("runner:heap");
  });

  it("ice rezzed last turn does not count (CR 9.1.2)", () => {
    let s = runOn(ready(), "hq", ["vanilla-1"]);
    s.runner.tags = 1;
    s = playOut(s, corpActs, [/tag/]).s;
    s = playOut(s, runnerActs).s;
    s = playOut(s, corpActs).s;
    expect(zone(s, "underdome-irregulars-1")).toBe("runner:heap");
  });
});

// "As an additional cost to score an agenda the Corp installed this turn, they
// must add this resource to their score area as an agenda worth -1 agenda
// points [...]. / When the Corp scores an agenda they did not install this
// turn, trash this resource, gain 4[credit], and draw 1 card."
describe("Word on the Street (CR 9.1.2, 1.16.10)", () => {
  function ready(): GameState {
    let s = game({
      hq: ["megaprix-qualifier", "breaking-news"],
      grip: ["word-on-the-street"],
    });
    s = playOut(s, runnerActs).s;
    s = runnerInstall(s, "word-on-the-street-1");
    return playOut(s, corpActs).s;
  }

  it.skip("scoring an agenda installed this turn costs the Corp a -1 point agenda and gives the Runner nothing (filed, area 10, CR 1.16.10)", () => {
    let s = ready();
    s = corpInstall(s, "breaking-news-1", "new");
    for (let i = 0; i < 2; i++) {
      s = act(s, { type: "advance", cardId: "breaking-news-1" });
    }
    const { credits, hand } = s.runner;
    s = act(s, { type: "score_agenda", cardId: "breaking-news-1" });
    expect(s.pendingChoice).toBeNull();
    expect([...s.corp.scoreArea].sort()).toEqual([
      "breaking-news-1",
      "word-on-the-street-1",
    ]);
    expect(points(s).corp).toBe(0);
    expect(s.runner.credits).toBe(credits);
    expect(s.runner.hand).toEqual(hand);
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.discardPile).toEqual([]);
  });

  it("scoring an agenda installed in an earlier turn trashes it: the Runner gains 4 and draws 1 (CR 9.1.2)", () => {
    let s = ready();
    s = corpInstall(s, "megaprix-qualifier-1", "new");
    s = playOut(playOut(s, runnerActs).s, corpActs).s;
    for (let i = 0; i < 3; i++) {
      s = act(s, { type: "advance", cardId: "megaprix-qualifier-1" });
    }
    const { credits, hand } = s.runner;
    s = act(s, { type: "score_agenda", cardId: "megaprix-qualifier-1" });
    expect(s.corp.scoreArea).toEqual(["megaprix-qualifier-1"]);
    expect(points(s).corp).toBe(1);
    expect(s.runner.credits).toBe(credits + 4);
    expect(s.runner.hand).toHaveLength(hand.length + 1);
    expect(s.runner.discardPile).toEqual(["word-on-the-street-1"]);
  });
});

// "When you score this agenda, give the Runner 2 tags. / When a discard phase
// ends, if you scored this agenda this turn, the Runner removes 2 tags."
describe("Breaking News (CR 9.1.2)", () => {
  for (const prior of [0, 1]) {
    it(`${prior} tags before: ${prior + 2} after the score, ${prior} once the Corp's discard phase ends (CR 9.1.2)`, () => {
      let s = game({ hq: ["breaking-news"] });
      s.runner.tags = prior; // how they got it is not what the test is about
      s = installAndScore(s, "breaking-news-1");
      expect(s.runner.tags).toBe(prior + 2);
      s = playOut(s, (x) => x.timingKey.startsWith("corp.discard")).s;
      expect(s.runner.tags).toBe(prior + 2);
      s = playOut(s, runnerActs).s;
      expect(s.runner.tags).toBe(prior);
      // Later discard phases are not in the turn it was scored: tags stay.
      s.runner.tags = 3;
      s = playOut(s, corpActs).s;
      expect(s.runner.tags).toBe(3);
      s = playOut(s, runnerActs).s;
      expect(s.runner.tags).toBe(3);
    });
  }
});
