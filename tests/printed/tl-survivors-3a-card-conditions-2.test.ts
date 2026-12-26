/**
 * More conditions printed on operations, agendas, resources, hardware,
 * programs and identities: just below, at and above the number or state each
 * names, and the exact result.
 *
 * CR 9.1.2: the instructions of an ability are carried out in order, and CR
 * 9.6.5d: a condition in an instruction is read when that instruction
 * resolves. CR 9.1.6: a player may decline an optional effect. CR 9.3.6f:
 * "threat 3" works while any player has 3 or more agenda points. CR 1.2.4: a
 * player does as much of an instruction as they can. CR 1.2.1: card text wins.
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
  advance,
  corpInstall,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  payFromCards,
} from "../helpers/game.js";
import { step, walk, walkToListed } from "../helpers/walk.js";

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
  return legalActions(s).find(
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

const settled = (s: GameState) =>
  !s.pendingChoice && !legalActions(s).some((a) => a.type === "accept_damage");
const runnerActs = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;
const corpActs = (s: GameState) =>
  s.timingKey === "corp.takeAction" && !s.pendingChoice;
const zone = (s: GameState, id: string) => s.cards[id]!.zone;

const toRunner = (s: GameState) => playOut(s, runnerActs).s;
const toCorp = (s: GameState) => playOut(s, corpActs).s;

/** A game with a Corp identity of no use here, and credits to spare. */
function game(setup: Parameters<typeof newGame>[0]): GameState {
  const s = newGame({
    corpIdentity: "the-syndicate-profit-over-principle",
    ...setup,
  });
  // How the players got their credits is not what these tests are about.
  s.corp.credits = 30;
  s.runner.credits = 30;
  return s;
}

/** At the Runner's first action, with clicks enough to install and run. */
function runnerGame(setup: Parameters<typeof newGame>[0]): GameState {
  const s = toRunner(game(setup));
  s.runner.clicks = 8; // the number of clicks is not what these tests read
  return s;
}

/** Take the run action on `server` and play on to the Runner's next step. */
function runOn(
  s: GameState,
  server: string,
  picks: RegExp[] = [],
  ice: string[] = [],
) {
  s = step(toRunner(s), { type: "basic_run", serverId: server } as Action);
  return playOut(s, (x) => !x.run && !x.pendingChoice, picks, ice);
}

/** Install `id` in a new remote and advance it to `n` counters, over as many turns as it takes. */
function advanced(s: GameState, id: string, n: number): GameState {
  s = corpInstall(s, id, "new");
  for (let i = 0; i < n; i++) {
    if (s.corp.clicks === 0) s = toCorp(toRunner(s));
    s = advance(s, id);
  }
  return s;
}

/** Counters on a card in a server, as the table shows them. */
const advancements = (s: GameState, id: string) =>
  s.cards[id]!.advancementCounters ?? 0;
const mayScore = (s: GameState, id: string) =>
  legalActions(s).some((a) => a.type === "score_agenda" && a.cardId === id);
const mayPlay = (s: GameState, id: string) =>
  legalActions(s).some((a) => a.type === "play_operation" && a.cardId === id);

/**
 * The timing steps from `s` on to `stop` at which the Corp may score `id`,
 * and all the steps passed.
 */
function scoreSteps(
  s: GameState,
  id: string,
  stop: (s: GameState) => boolean,
  picks: RegExp[] = [],
) {
  const steps = { may: [] as string[], all: [] as string[] };
  const { s: after } = playOut(
    s,
    (x) => {
      steps.all.push(x.timingKey);
      if (mayScore(x, id)) steps.may.push(x.timingKey);
      return stop(x);
    },
    picks,
  );
  return { s: after, ...steps };
}

// "Play only if the Runner made a successful run during their last turn. / If
// the Runner has at least 4[credit], they lose 4[credit]."
describe("Economic Warfare (CR 9.1.2, 1.2.1)", () => {
  const id = "economic-warfare-1";
  const ready = () =>
    game({ hq: ["economic-warfare", "vanilla"], rd: ["hedge-fund"] });

  for (const { has, left } of [
    { has: 3, left: 3 },
    { has: 4, left: 0 },
    { has: 5, left: 1 },
  ]) {
    it(`the Runner has ${has} credits after a successful run last turn: ${left} left (CR 9.1.2)`, () => {
      let s = toCorp(runOn(ready(), "archives").s);
      s.runner.credits = has;
      s = playOut(play(s, id), settled).s;
      expect(s.runner.credits).toBe(left);
      expect(s.corp.discardPile).toContain(id);
    });
  }

  it("cannot be played when the Runner made no run last turn (CR 1.2.1)", () => {
    expect(mayPlay(toCorp(toRunner(ready())), id)).toBe(false);
  });

  it("cannot be played when the Runner's only run last turn was unsuccessful (CR 6.8.4)", () => {
    let s = corpInstall(ready(), "vanilla-1", { ice: "hq" });
    s = toCorp(runOn(s, "hq", [], ["vanilla-1"]).s);
    expect(mayPlay(s, id)).toBe(false);
  });

  it("may be played the turn after a successful run, and not the turn after that (CR 1.2.1)", () => {
    let s = toCorp(runOn(ready(), "archives").s);
    expect(mayPlay(s, id)).toBe(true);
    s = toCorp(toRunner(s));
    expect(mayPlay(s, id)).toBe(false);
  });
});

// "If you have at least 7[credit] when you score Corporate War, gain 7[credit];
// otherwise, lose all credits in your credit pool."
describe("Corporate War (CR 9.1.2)", () => {
  for (const { has, left } of [
    { has: 0, left: 0 },
    { has: 6, left: 0 },
    { has: 7, left: 14 },
    { has: 8, left: 15 },
  ]) {
    it(`scored with ${has} credits: the Corp has ${left} after (CR 9.1.2)`, () => {
      let s = advanced(game({ hq: ["corporate-war"] }), "corporate-war-1", 4);
      s.corp.credits = has;
      s = playOut(score(s, "corporate-war-1"), settled).s;
      expect(s.corp.scoreArea).toEqual(["corporate-war-1"]);
      expect(s.corp.credits).toBe(left);
    });
  }
});

// "When a discard phase ends, if you installed this resource this turn, draw 4
// cards. / [interrupt] The first time each turn you would draw any number of
// cards, look at the top X cards of your stack. Add 1 of those cards to the
// bottom of your stack. X is equal to the number of cards you would draw plus
// 1."
describe("The Class Act (CR 5.7.2, 9.1.2)", () => {
  const stack = [
    "sure-gamble",
    "diesel",
    "corroder",
    "cleaver",
    "ghost-runner",
    "magnum-opus",
    "inside-job",
    "botulus",
    "dreamnet",
  ];
  const top = stack.map((d) => `${d}-1`);
  const ready = (extra: string[] = []) =>
    toRunner(game({ grip: ["the-class-act", ...extra], stack }));
  const install = (s: GameState) => runnerInstall(s, "the-class-act-1");
  const sorted = (ids: readonly string[]) => [...ids].sort();

  it.skip("the turn it is installed: looks at 5, puts 1 on the bottom and draws the other 4 (filed, area 13, CR 4.1.2b, 5.7.2d: the cards looked at are in no zone)", () => {
    let s = install(ready());
    const { hand } = s.runner;
    const played = playOut(s, corpActs, [/Corroder/]);
    const { asked } = played;
    s = played.s;
    expect(asked).toHaveLength(1);
    expect(asked[0]!.chooser).toBe("runner");
    expect(asked[0]!.options).toHaveLength(5);
    expect(sorted(s.runner.hand)).toEqual(
      sorted([...hand, top[0]!, top[1]!, top[3]!, top[4]!]),
    );
    expect(s.runner.deck[0]).toBe(top[5]);
    expect(s.runner.deck.at(-1)).toBe("corroder-1");
  });

  it.skip("as the Corp's next discard phase and the Runner's own next one end, it draws nothing (filed, area 13, CR 4.1.2b, 5.7.2d: the cards looked at are in no zone)", () => {
    let s = playOut(install(ready()), corpActs, [/Corroder/]).s;
    const { hand } = s.runner;
    s = toRunner(s);
    expect(s.runner.hand).toEqual(hand);
    s = toCorp(s);
    expect(s.runner.hand).toEqual(hand);
  });

  it.skip("the Runner discards to hand size first, then draws 4 past it (filed, area 13, CR 4.1.2b, 5.7.2d: the cards looked at are in no zone)", () => {
    let s = install(ready(Array<string>(5).fill("dreamnet")));
    expect(s.runner.hand).toHaveLength(6);
    s = playOut(s, corpActs, [/DreamNet/, /Corroder/]).s;
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.hand).toHaveLength(9);
  });

  it.skip("after a draw earlier that turn it draws the top 4 with no look (filed, area 11, CR 9.9.3d, 9.9.5a: the basic draw skips The Class Act's interrupt)", () => {
    let s = act(ready(), { type: "basic_draw" });
    s = install(s);
    const { hand } = s.runner;
    s = toCorp(s);
    expect(sorted(s.runner.hand)).toEqual(
      sorted([...hand, ...top.slice(1, 5)]),
    );
  });

  /** The Runner's turn after the one it was installed in, with a Diesel in the grip. */
  const later = () =>
    toRunner(playOut(install(ready()), corpActs, [/Corroder/]).s);

  it.skip("a later turn, first draw by the basic action: looks at 2 and keeps 1; the second draws the top card (filed, area 11, CR 9.9.3d, 9.9.5a: the basic draw skips The Class Act's interrupt)", () => {
    let s = later();
    const { hand } = s.runner;
    s = step(s, { type: "basic_draw" });
    const played = playOut(s, runnerActs, [/Magnum Opus/]);
    const { asked } = played;
    s = played.s;
    expect(asked.map((a) => a.options.length)).toEqual([2]);
    expect(sorted(s.runner.hand)).toEqual(sorted([...hand, "inside-job-1"]));
    expect(s.runner.deck.at(-1)).toBe("magnum-opus-1");
    s = toRunner(step(s, { type: "basic_draw" }));
    expect(sorted(s.runner.hand)).toEqual(
      sorted([...hand, "inside-job-1", "botulus-1"]),
    );
  });

  it.skip("a later turn, first draw by Diesel: looks at 4 and keeps 3; the second draws the top card (filed, area 13, CR 4.1.2b, 9.9.5a: the cards looked at are in no zone)", () => {
    let s = later();
    const hand = s.runner.hand.filter((c) => c !== "diesel-1");
    s = play(s, "diesel-1");
    const played = playOut(s, runnerActs, [/Magnum Opus/]);
    const { asked } = played;
    s = played.s;
    expect(asked.map((a) => a.options.length)).toEqual([4]);
    const kept = ["inside-job-1", "botulus-1", "dreamnet-1"];
    expect(sorted(s.runner.hand)).toEqual(sorted([...hand, ...kept]));
    expect(s.runner.deck.at(-1)).toBe("magnum-opus-1");
    const next = s.runner.deck[0]!;
    s = toRunner(step(s, { type: "basic_draw" }));
    expect(sorted(s.runner.hand)).toEqual(sorted([...hand, ...kept, next]));
  });
});

// "When your turn ends, if you made a successful run on HQ, R&D, and Archives
// this turn, you may add this hardware to your score area as an assassination
// agenda worth 0 agenda points. Then, if you have 3 assassination agendas in
// your score area, you win the game. / Threat 3 -> Whenever you bypass a piece
// of ice, you may spend [click] to install this hardware from your heap."
describe("Jeitinho (CR 9.1.2, 9.1.6, 9.3.6f)", () => {
  const id = "jeitinho-1";
  const centrals = ["hq", "rd", "archives"];
  const add = /^(?!.*[Dd]ecline).*(score area|[Aa]dd)/;

  /** Jeitinho installed, then a successful run on each of `servers`. */
  function runs(servers: string[]): GameState {
    let s = runnerGame({ hq: ["vanilla"], grip: ["jeitinho"] });
    s = runnerInstall(s, id);
    for (const server of servers) s = runOn(s, server).s;
    return s;
  }

  it.skip("all three centrals this turn: the Runner may add it to their score area for 0 points (filed, area 10, CR 8.1.4f, 9.1.6: a scored Jeitinho is a Runner card marked rezzed)", () => {
    const { s, asked } = playOut(runs(centrals), corpActs, [add]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.chooser).toBe("runner");
    expect(s.runner.scoreArea).toEqual([id]);
    expect(s.runner.installed).not.toContain(id);
    expect(getPublicView(s, "runner").self.scorePoints).toBe(0);
    expect(s.done).toBe(false);
  });

  it.skip("all three centrals this turn: the Runner may decline, and it stays installed (filed, area 11, CR 9.1.6, 9.2.8e, 9.6.6: the offer comes back until the Runner accepts)", () => {
    const { s, asked } = playOut(runs(centrals), corpActs, [/[Dd]ecline/]);
    expect(asked).toHaveLength(1);
    expect(s.runner.scoreArea).toEqual([]);
    expect(zone(s, id)).toBe("runner:installed");
  });

  for (const missing of centrals) {
    it(`three successful runs, none on ${missing}: no offer (CR 9.1.2)`, () => {
      const two = centrals.filter((c) => c !== missing);
      const { s, asked } = playOut(runs([...two, two[0]!]), corpActs);
      expect(asked).toEqual([]);
      expect(zone(s, id)).toBe("runner:installed");
    });
  }

  it("an unsuccessful run on HQ and successful ones on the other two: no offer (CR 6.8.4)", () => {
    let s = game({ hq: ["vanilla"], grip: ["jeitinho"] });
    s = toRunner(corpInstall(s, "vanilla-1", { ice: "hq" }));
    s = runnerInstall(s, id);
    s = runOn(s, "hq", [], ["vanilla-1"]).s;
    s = runOn(runOn(s, "rd").s, "archives").s;
    s = toCorp(s);
    expect(zone(s, id)).toBe("runner:installed");
  });

  it("the three runs spread over two turns: no offer at either turn's end (CR 9.1.2)", () => {
    let s = toCorp(runs(["hq", "rd"]));
    s = toCorp(runOn(s, "archives").s);
    expect(zone(s, id)).toBe("runner:installed");
  });

  // The card is unique, so each copy is added on its own turn; as an agenda it
  // has lost its name and its unique symbol (CR 10.1.3).
  for (const { copies, wins } of [
    { copies: 2, wins: false },
    { copies: 3, wins: true },
  ]) {
    it.skip(`${copies} copies added over ${copies} turns: all are in the score area, and the Runner ${wins ? "wins" : "has not won"} (filed, area 10, CR 10.1.3: a new copy removes the scored one)`, () => {
      const ids = ["jeitinho-1", "jeitinho-2", "jeitinho-3"].slice(0, copies);
      let s = game({ hq: ["vanilla"], grip: ids.map(() => "jeitinho") });
      for (const copy of ids) {
        s = runnerInstall(toRunner(s), copy);
        for (const server of centrals) s = runOn(s, server).s;
        s = playOut(s, corpActs, [add]).s;
      }
      expect(s.runner.scoreArea).toEqual(ids);
      expect(s.done).toBe(wins);
      expect(getPublicView(s, "runner").winner).toBe(wins ? "runner" : null);
    });
  }

  describe("Threat 3", () => {
    /** At the Runner's action with Jeitinho in the heap and `agenda` scored. */
    function ready(agenda: string): GameState {
      let s = game({
        hq: [agenda, "vanilla"],
        grip: [
          "inside-job",
          "sure-gamble",
          "sure-gamble",
          "diesel",
          "jeitinho",
        ],
      });
      s = corpInstall(s, "vanilla-1", { ice: "archives" });
      s = toRunner(s);
      // One card too many: the Runner discards Jeitinho to hand size.
      s = playOut(s, corpActs, [/Jeitinho/]).s;
      expect(zone(s, id)).toBe("runner:heap");
      s = toRunner(installAndScore(s, `${agenda}-1`));
      s.runner.credits = 30;
      return s;
    }
    /** Bypass Vanilla with Inside Job on Archives. */
    function bypass(s: GameState, picks: RegExp[]) {
      s = act(s, {
        type: "play_event",
        cardId: "inside-job-1",
        serverId: "archives",
      });
      return playOut(s, runnerActs, picks, ["vanilla-1"]);
    }
    const install = /^(?!.*[Dd]ecline).*([Ii]nstall|\[click\])/;

    it("at threat 2 a bypass offers nothing (CR 9.3.6f)", () => {
      const s = ready("above-the-law");
      const { s: after, asked } = bypass(s, []);
      expect(asked).toEqual([]);
      expect(zone(after, id)).toBe("runner:heap");
      expect(after.runner.clicks).toBe(s.runner.clicks - 1);
    });

    it("at threat 3 a bypass lets the Runner spend [click] and 1 credit to install it (CR 9.3.6f)", () => {
      const s = ready("global-food-initiative");
      const { s: after, asked } = bypass(s, [install]);
      expect(asked).toHaveLength(1);
      expect(asked[0]!.chooser).toBe("runner");
      expect(zone(after, id)).toBe("runner:installed");
      expect(after.runner.clicks).toBe(s.runner.clicks - 2);
      expect(after.runner.credits).toBe(30 - 2 - 1);
    });

    it("at threat 3 the Runner may decline, spending nothing (CR 9.1.6)", () => {
      const s = ready("global-food-initiative");
      const { s: after } = bypass(s, [/[Dd]ecline/]);
      expect(zone(after, id)).toBe("runner:heap");
      expect(after.runner.clicks).toBe(s.runner.clicks - 1);
      expect(after.runner.credits).toBe(30 - 2);
    });

    it("at threat 3 with no [click] left there is nothing to spend, and it stays in the heap (CR 1.16.1)", () => {
      const s = ready("global-food-initiative");
      s.runner.clicks = 1; // the last one plays Inside Job
      const { s: after } = playOut(
        act(s, {
          type: "play_event",
          cardId: "inside-job-1",
          serverId: "archives",
        }),
        corpActs,
        [install],
        ["vanilla-1"],
      );
      expect(zone(after, id)).toBe("runner:heap");
    });
  });
});

/**
 * The title on the faceup side of the Runner's identity. The view of a seat
 * does not name it, so this reads which way up the card lies.
 */
const face = (s: GameState) => {
  const card = s.cards[s.runner.identityId]!;
  return card.identityFaces![card.identityFlipped ? 1 : 0]!.title;
};

// Untold Protagonist: "When your turn ends, if you accessed a card this turn,
// gain 2[credit] and flip this identity." / Mahou Shoujo (1[link]): "When your
// turn begins, draw 1 card and lose 1[credit]. / When your turn ends, if you
// did not access any cards this turn, flip this identity."
describe("Hoshiko Shiro (CR 3.1.1a, 9.1.2)", () => {
  const FRONT = "Hoshiko Shiro: Untold Protagonist";
  const BACK = "Hoshiko Shiro: Mahou Shoujo";
  const front = () =>
    toRunner(
      game({
        runnerIdentity: "hoshiko-shiro-untold-protagonist",
        stack: ["sure-gamble", "diesel", "corroder", "cleaver"],
      }),
    );
  /** End the Runner's turn: what its end gave beyond the clicks' credits. */
  function endOf(s: GameState) {
    const { credits, clicks, hand } = s.runner;
    const { s: after } = playOut(s, corpActs);
    return {
      s: after,
      gained: after.runner.credits - credits - clicks,
      drawn: after.runner.hand.length - hand.length,
    };
  }
  /** Mahou Shoujo faceup at the Corp's action, after a turn with an access. */
  const back = () => endOf(runOn(front(), "hq").s).s;

  it("front, a card accessed: gains 2 and flips to the 1-link side (CR 9.1.2)", () => {
    const s = front();
    expect(face(s)).toBe(FRONT);
    expect(getPublicView(s, "runner").self.link).toBe(0);
    const end = endOf(runOn(s, "hq").s);
    expect(end.gained).toBe(2);
    expect(end.drawn).toBe(0);
    expect(face(end.s)).toBe(BACK);
    expect(getPublicView(end.s, "runner").self.link).toBe(1);
  });

  for (const { name, run } of [
    { name: "no run", run: false },
    { name: "a successful run on an empty Archives", run: true },
  ]) {
    it(`front, no card accessed (${name}): no credits and no flip (CR 9.1.2)`, () => {
      let s = front();
      if (run) s = runOn(s, "archives").s;
      const end = endOf(s);
      expect(end.gained).toBe(0);
      expect(face(end.s)).toBe(FRONT);
      const hand = end.s.runner.hand.length;
      const { credits } = end.s.runner;
      s = toRunner(end.s);
      expect(s.runner.hand).toHaveLength(hand);
      expect(s.runner.credits).toBe(credits);
    });
  }

  it("back: the turn begins with 1 card drawn and 1 credit lost (CR 9.1.2)", () => {
    const s = back();
    const after = toRunner(s);
    expect(after.runner.hand).toHaveLength(s.runner.hand.length + 1);
    expect(after.runner.credits).toBe(s.runner.credits - 1);
  });

  it("back with 0 credits: the card is drawn all the same (CR 1.2.4)", () => {
    const s = back();
    s.runner.credits = 0;
    const after = toRunner(s);
    expect(after.runner.hand).toHaveLength(s.runner.hand.length + 1);
    expect(after.runner.credits).toBe(0);
  });

  it("back, no card accessed: flips to the front for no credits, and the next turn begins with nothing (CR 9.1.2)", () => {
    const end = endOf(toRunner(back()));
    expect(end.gained).toBe(0);
    expect(face(end.s)).toBe(FRONT);
    expect(getPublicView(end.s, "runner").self.link).toBe(0);
    const s = toRunner(end.s);
    expect(s.runner.hand).toEqual(end.s.runner.hand);
    expect(s.runner.credits).toBe(end.s.runner.credits);
  });

  it("back, a card accessed: stays on the back for no credits, and the next turn begins with 1 card and -1 credit (CR 9.1.2)", () => {
    const end = endOf(runOn(back(), "hq").s);
    expect(end.gained).toBe(0);
    expect(face(end.s)).toBe(BACK);
    const s = toRunner(end.s);
    expect(s.runner.hand).toHaveLength(end.s.runner.hand.length + 1);
    expect(s.runner.credits).toBe(end.s.runner.credits - 1);
  });
});

// Pedagogical Dhalang: "Whenever you make a successful run, if your [mu] is
// full, you may flip this identity and gain 1[credit]." / Shadow Guide:
// "Whenever you make a successful run, if you have at least 1 unused [mu], you
// may flip this identity and draw 1 card."
describe("Dewi Subrotoputri (CR 1.20.2, 9.1.2, 9.1.6)", () => {
  const FRONT = "Dewi Subrotoputri: Pedagogical Dhalang";
  const BACK = "Dewi Subrotoputri: Shadow Guide";
  const gain = /[Ff]lip.*gain 1/; // the front's payoff
  const draw = /[Ff]lip.*draw 1/; // the back's payoff
  const decline = /[Dd]ecline/;
  const chips = ["akamatsu-mem-chip-1", "akamatsu-mem-chip-2"]; // +1[mu] each

  /** The front faceup, with `programs` (Magnum Opus 2[mu], Corroder 1) installed. */
  function front(programs: string[]): GameState {
    let s = runnerGame({
      runnerIdentity: "dewi-subrotoputri-pedagogical-dhalang",
      hq: ["vanilla"],
      grip: [
        "magnum-opus",
        "magnum-opus",
        "corroder",
        "akamatsu-mem-chip",
        "akamatsu-mem-chip",
      ],
    });
    for (const id of programs) s = runnerInstall(s, id);
    s.runner.clicks = 4;
    return s;
  }
  const full = ["magnum-opus-1", "magnum-opus-2"]; // 4 of 4[mu]
  /** The back faceup after a run with full [mu], then `n` Mem Chips installed. */
  function back(n: number): GameState {
    let s = runOn(front(full), "archives", [gain]).s;
    for (const id of chips.slice(0, n)) s = runnerInstall(s, id);
    return s;
  }
  /** What a successful run on an empty Archives did. */
  function run(s: GameState, picks: RegExp[]) {
    const { credits, hand } = s.runner;
    const { s: after, asked } = runOn(s, "archives", picks);
    return {
      asked: asked.map((a) => a.chooser),
      face: face(after),
      credits: after.runner.credits - credits,
      drawn: after.runner.hand.length - hand.length,
    };
  }

  it("front, [mu] full: may flip and gain 1 (CR 9.1.6)", () => {
    expect(run(front(full), [gain])).toEqual({
      asked: ["runner"],
      face: BACK,
      credits: 1,
      drawn: 0,
    });
  });
  it("front, [mu] full: may decline, and neither happens (CR 9.1.6)", () => {
    expect(run(front(full), [decline])).toEqual({
      asked: ["runner"],
      face: FRONT,
      credits: 0,
      drawn: 0,
    });
  });
  for (const { unused, installs } of [
    { unused: 1, installs: ["magnum-opus-1", "corroder-1"] },
    { unused: 2, installs: ["magnum-opus-1"] },
    { unused: 4, installs: [] },
    { unused: 1, installs: [...full, chips[0]!] },
  ]) {
    it(`front, ${unused} unused [mu] (${installs.length} cards installed): no flip, credit or card, whatever the Runner picks (CR 9.6.5d, 3.1.1a)`, () => {
      const nothing = { face: FRONT, credits: 0, drawn: 0 };
      for (const pick of [gain, draw]) {
        expect(run(front(installs), [pick])).toMatchObject(nothing);
      }
    });
  }
  it.skip("front, [mu] full: the offer is to flip and gain 1, not the back's to draw (filed, area 11, CR 3.1.1a: both faces' abilities are listed)", () => {
    const { asked } = runOn(front(full), "archives", [decline]);
    expect(asked[0]!.options.some((o) => gain.test(o))).toBe(true);
    expect(asked[0]!.options.some((o) => draw.test(o))).toBe(false);
  });
  it("front, 5 of 5 [mu] used with a Mem Chip: full, so may flip and gain 1 (CR 1.20.2)", () => {
    const s = front([...full, chips[0]!, "corroder-1"]);
    expect(run(s, [gain])).toMatchObject({ face: BACK, credits: 1 });
  });
  it("front, [mu] full, an unsuccessful run: no offer (CR 6.8.4)", () => {
    let s = game({
      runnerIdentity: "dewi-subrotoputri-pedagogical-dhalang",
      hq: ["vanilla"],
      grip: ["magnum-opus", "magnum-opus"],
    });
    s = toRunner(corpInstall(s, "vanilla-1", { ice: "hq" }));
    for (const id of full) s = runnerInstall(s, id);
    const { s: after, asked } = runOn(s, "hq", [], ["vanilla-1"]);
    expect(asked).toEqual([]);
    expect(face(after)).toBe(FRONT);
  });

  it("back, [mu] full: no flip, credit or card, whatever the Runner picks (CR 9.6.5d, 3.1.1a)", () => {
    const nothing = { face: BACK, credits: 0, drawn: 0 };
    for (const pick of [gain, draw]) {
      expect(run(back(0), [pick])).toMatchObject(nothing);
    }
  });
  for (const unused of [1, 2]) {
    it(`back, ${unused} unused [mu]: may flip and draw 1 (CR 9.1.6)`, () => {
      expect(run(back(unused), [draw])).toEqual({
        asked: ["runner"],
        face: FRONT,
        credits: 0,
        drawn: 1,
      });
    });
  }
  it("back, 1 unused [mu]: may decline, and neither happens (CR 9.1.6)", () => {
    expect(run(back(1), [decline])).toEqual({
      asked: ["runner"],
      face: BACK,
      credits: 0,
      drawn: 0,
    });
  });
});

// "Place 3 advancement tokens on a faceup card. You cannot score that card
// until your next turn begins."
describe("Dedication Ceremony (CR 1.15.2, 1.17.3a, 1.18.2)", () => {
  const DC = "dedication-ceremony-1";
  const oaktown = "oaktown-renovation-1"; // faceup, advancement requirement 4
  const hostile = "hostile-takeover-1"; // facedown, advancement requirement 2
  const beginsAt = (all: string[]) =>
    all.findIndex((k) => k === "corp.takeAction");

  /** Turn 2: Hostile Takeover ready to score, Oaktown Renovation with 1 counter. */
  function ready(): GameState {
    let s = game({
      hq: ["hostile-takeover", "oaktown-renovation", "dedication-ceremony"],
    });
    s = toCorp(toRunner(advanced(s, hostile, 2)));
    return advanced(s, oaktown, 1);
  }

  it("places 3 on the faceup agenda, which is not advancing it, and only there (CR 1.18.2)", () => {
    const s = ready();
    const { credits } = s.corp;
    const { s: after } = playOut(play(s, DC), settled, [/Oaktown/]);
    expect(advancements(after, oaktown)).toBe(4);
    expect(advancements(after, hostile)).toBe(2);
    expect(after.corp.credits).toBe(credits - 1); // the play cost, no gain
  });

  it("control: Oaktown Renovation advanced to 4 can be scored that turn (CR 1.17.3a)", () => {
    let s = toCorp(toRunner(ready()));
    for (let i = 0; i < 3; i++) s = advance(s, oaktown);
    s = score(s, oaktown);
    expect(s.corp.scoreArea).toEqual([oaktown]);
  });

  it("with 4 of 4 counters it cannot be scored this turn, while another agenda can (CR 1.2.1)", () => {
    let s = playOut(play(ready(), DC), settled, [/Oaktown/]).s;
    expect(mayScore(s, oaktown)).toBe(false);
    expect(mayScore(s, hostile)).toBe(true);
    s = score(s, hostile);
    expect(s.corp.scoreArea).toEqual([hostile]);
    expect(scoreSteps(s, oaktown, runnerActs).may).toEqual([]);
  });

  it.skip("it cannot be scored before the Corp's next turn formally begins (filed, area 11, CR 5.1.4, 5.6.1b, 5.6.1d: it can be scored in the window before the turn begins)", () => {
    const s = playOut(play(ready(), DC), settled, [/Oaktown/]).s;
    const seen = scoreSteps(toRunner(s), oaktown, corpActs);
    const other = scoreSteps(toRunner(s), hostile, corpActs);
    expect(beginsAt(seen.all)).toBeGreaterThan(0);
    // The window before the turn begins is one the Corp may score in.
    expect(other.may).toContain("corp.drawPaw");
    expect(seen.may).not.toContain("corp.drawPaw");
  });

  it("it can be scored once the Corp's next turn has begun (CR 5.6.1d)", () => {
    let s = playOut(play(ready(), DC), settled, [/Oaktown/]).s;
    s = playOut(toRunner(s), (x) => x.timingKey === "corp.actionPaw").s;
    expect(score(s, oaktown).corp.scoreArea).toEqual([oaktown]);
  });

  /** Dedication Ceremony played with these faceup, and Vanilla facedown. */
  function withFaceup(pick: RegExp) {
    let s = game({
      hq: [
        "dedication-ceremony",
        "oaktown-renovation",
        "pad-campaign",
        "vanilla",
      ],
      grip: ["ghost-runner"],
    });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = corpInstall(s, oaktown, "new");
    s = toCorp(runnerInstall(toRunner(s), "ghost-runner-1"));
    return playOut(play(s, DC), settled, [pick]);
  }

  for (const { title, id } of [
    { title: "PAD Campaign", id: "pad-campaign-1" },
    { title: "Ghost Runner", id: "ghost-runner-1" },
  ]) {
    it.skip(`with a faceup agenda, a rezzed asset and an installed Runner card, the Corp may choose ${title} (filed, area 12, CR 1.15.2b, 1.15.2c: only cards that can be advanced are offered)`, () => {
      const { s, asked } = withFaceup(new RegExp(title));
      expect(advancements(s, id)).toBe(3);
      expect(advancements(s, oaktown)).toBe(0);
      expect(asked[0]!.options.join(" / ")).not.toMatch(/Vanilla/);
    });
  }

  it.skip("places 3 on a rezzed asset that cannot be advanced (filed, area 12, CR 1.15.2b, 1.18.2: only cards that can be advanced are offered)", () => {
    let s = game({ hq: ["dedication-ceremony", "pad-campaign"] });
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = playOut(play(s, DC), settled, [/PAD Campaign/]).s;
    expect(advancements(s, "pad-campaign-1")).toBe(3);
  });
});

// "Dividends 1 / When your discard phase ends, you may remove 1 hosted agenda
// counter to place 2 advancement counters on 1 installed card. (You cannot
// score that card this turn.)"
describe("Sericulture Expansion (CR 5.6.3d, 9.1.6, 10.13)", () => {
  const id = "sericulture-expansion-1"; // advancement requirement 3
  const target = "hostile-takeover-1"; // advancement requirement 2
  const other = "project-beale-1"; // advancement requirement 3
  const counters = (s: GameState) => s.cards[id]!.agendaCounters ?? 0;
  const use = /^(?!.*[Dd]ecline)/;

  /** Scored with `n` advancement counters, then two agendas installed. */
  function scored(n: number): GameState {
    let s = game({
      hq: ["sericulture-expansion", "hostile-takeover", "project-beale"],
    });
    s = playOut(score(advanced(s, id, n), id), settled).s;
    if (s.corp.clicks < 2) s = toCorp(toRunnerDeclining(s));
    s = corpInstall(s, target, "new");
    return corpInstall(s, other, "new");
  }
  const toRunnerDeclining = (s: GameState) =>
    playOut(s, runnerActs, counters(s) > 0 ? [/[Dd]ecline/] : []).s;

  for (const { n, excess } of [
    { n: 3, excess: 0 },
    { n: 4, excess: 1 },
    { n: 5, excess: 2 },
  ]) {
    it(`scored with ${n} advancement counters: ${excess} agenda counters (CR 10.13.1)`, () => {
      let s = game({ hq: ["sericulture-expansion"] });
      s = playOut(score(advanced(s, id, n), id), settled).s;
      expect(counters(s)).toBe(excess);
    });
  }

  it("with no agenda counter nothing is offered (CR 9.1.2)", () => {
    const { s, asked } = playOut(scored(3), runnerActs);
    expect(asked).toEqual([]);
    expect(advancements(s, target)).toBe(0);
  });

  it("removes 1 counter to place 2 on the chosen card alone, once each of the Corp's turns (CR 5.6.3d)", () => {
    let { s, asked } = playOut(scored(5), runnerActs, [use, /Hostile/]);
    expect(new Set(asked.map((a) => a.chooser))).toEqual(new Set(["corp"]));
    expect(counters(s)).toBe(1);
    expect(advancements(s, target)).toBe(2);
    expect(advancements(s, other)).toBe(0);
    ({ s, asked } = playOut(s, corpActs)); // not as the Runner's phase ends
    expect(asked).toEqual([]);
    expect(counters(s)).toBe(1);
  });

  it("the Corp may decline: the counter stays (CR 9.1.6)", () => {
    const { s, asked } = playOut(scored(4), runnerActs, [/[Dd]ecline/]);
    expect(asked).toHaveLength(1);
    expect(counters(s)).toBe(1);
    expect(advancements(s, target)).toBe(0);
  });

  it("the card cannot be scored for the rest of that turn, and can be from the start of the next (CR 5.6.1b, 5.6.3d)", () => {
    const now = scoreSteps(scored(4), target, runnerActs, [use, /Hostile/]);
    expect(advancements(now.s, target)).toBe(2);
    expect(now.may).toEqual([]);
    const next = scoreSteps(now.s, target, corpActs);
    expect(next.may).toContain("corp.drawPaw");
    const s = score(
      playOut(now.s, (x) => x.timingKey === "corp.actionPaw").s,
      target,
    );
    expect(s.corp.scoreArea).toEqual([id, target]);
  });
});

// "Install only on a piece of ice. / The first time you break a subroutine
// during each encounter with host ice, you may charge 1 of your installed
// cards. (Add 1 power counter to a card that already has one.)"
describe("Flux Capacitor (CR 9.1.6, 10.10)", () => {
  const hotel = "earthrise-hotel-1"; // loads 3 power counters
  const power = (s: GameState, id = hotel) => s.cards[id]!.powerCounters ?? 0;
  /** Choose to charge, and to charge this card when the choice names cards. */
  const charging = (title: string) => new RegExp(`${title}|Charge 1 of`);
  const charge = charging("Earthrise");
  const decline = /[Dd]ecline/;

  /**
   * Eli 1.0 (strength 4, two "End the run") on Archives with Flux Capacitor
   * on it, a second Eli 1.0 on HQ, and `rig` installed.
   */
  function ready(rig: string[]): GameState {
    let s = game({
      hq: ["eli-1-0", "eli-1-0"],
      grip: ["flux-capacitor", ...rig],
    });
    s = corpInstall(s, "eli-1-0-1", { ice: "archives" });
    s = corpInstall(s, "eli-1-0-2", { ice: "hq" });
    s = toRunner(s);
    s.runner.clicks = 8; // clicks are not what these tests read
    s = act(s, {
      type: "basic_install",
      cardId: "flux-capacitor-1",
      destination: { kind: "host_ice", iceId: "eli-1-0-1" },
    });
    const seen = new Map<string, number>();
    for (const def of rig) {
      seen.set(def, (seen.get(def) ?? 0) + 1);
      s = runnerInstall(s, `${def}-${seen.get(def)}`);
    }
    return s;
  }

  const breaksWith = (breaker: string, sub: number) => (a: Action) =>
    a.type === "break_subroutine" &&
    a.breakerId === breaker &&
    a.subIndex === sub;

  /** Encounter Eli 1.0 on `server` with `breaker` pumped to its strength. */
  function encounter(s: GameState, server: string, breaker = "corroder-1") {
    s = step(toRunner(s), { type: "basic_run", serverId: server } as Action);
    const find = (legal: readonly Action[]) =>
      legal.find((a) => breaksWith(breaker, 0)(a)) ??
      legal.find((a) => a.type === "use_paid_ability" && a.cardId === breaker);
    for (;;) {
      s = walkToListed(s, find, { rez: ["eli-1-0-1", "eli-1-0-2"] });
      const next = find(legalActions(s));
      if (!next) throw new Error(`no ${breaker} at ${s.timingKey}`);
      if (next.type === "break_subroutine") return s;
      s = payFromCards(step(s, next));
    }
  }
  /** Break subroutine `sub`, answering what opens with `picks`. */
  function breakSub(s: GameState, sub: number, picks: RegExp[]) {
    s = walkToListed(s, (l) => l.find(breaksWith("corroder-1", sub)));
    s = step(s, legalActions(s).find(breaksWith("corroder-1", sub))!);
    return playOut(payFromCards(s), settled, picks);
  }
  const finish = (s: GameState) => playOut(s, runnerActs).s;

  it("the first subroutine broken offers a charge, the second in the same encounter none (CR 9.1.6, 10.10.1)", () => {
    let s = encounter(ready(["earthrise-hotel", "corroder"]), "archives");
    expect(power(s)).toBe(3);
    let asked: Asked[];
    ({ s, asked } = breakSub(s, 0, [charge]));
    expect(asked).toHaveLength(1);
    expect(asked[0]!.chooser).toBe("runner");
    expect(power(s)).toBe(4);
    ({ s, asked } = breakSub(s, 1, []));
    expect(asked).toEqual([]);
    expect(power(finish(s))).toBe(4);
  });

  it("the Runner may decline, and the second break is still not the first (CR 9.1.6)", () => {
    let s = encounter(ready(["earthrise-hotel", "corroder"]), "archives");
    let asked: Asked[];
    ({ s, asked } = breakSub(s, 0, [decline]));
    expect(asked).toHaveLength(1);
    expect(power(s)).toBe(3);
    ({ s, asked } = breakSub(s, 1, []));
    expect(asked).toEqual([]);
    expect(power(finish(s))).toBe(3);
  });

  it("two subroutines broken at once offer one charge (CR 9.1.6)", () => {
    let s = encounter(
      ready(["earthrise-hotel", "cleaver"]),
      "archives",
      "cleaver-1",
    );
    const both = (a: Action) =>
      a.type === "break_subroutine" && a.breakerId === "cleaver-1";
    s = step(s, legalActions(s).find(both)!);
    const { s: after, asked } = playOut(s, runnerActs, [charge]);
    expect(asked).toHaveLength(1);
    expect(power(after)).toBe(4);
  });

  it("breaking subroutines on other ice offers nothing (CR 9.1.2)", () => {
    let s = encounter(ready(["earthrise-hotel", "corroder"]), "hq");
    s = breakSub(s, 0, []).s;
    s = breakSub(s, 1, []).s;
    expect(power(finish(s))).toBe(3);
  });

  it("a later encounter with the host offers it again, after other ice too (CR 9.1.6)", () => {
    let s = encounter(ready(["earthrise-hotel", "corroder"]), "archives");
    s = finish(breakSub(breakSub(s, 0, [charge]).s, 1, []).s);
    s = encounter(s, "hq");
    s = finish(breakSub(breakSub(s, 0, []).s, 1, []).s);
    s = encounter(s, "archives");
    const second = breakSub(s, 1, [charge]);
    expect(second.asked).toHaveLength(1);
    expect(power(second.s)).toBe(5);
    expect(power(finish(breakSub(second.s, 0, []).s))).toBe(5);
  });

  for (const { title, hotels, cerberus } of [
    { title: "Earthrise", hotels: 4, cerberus: 4 },
    { title: "Cerberus", hotels: 3, cerberus: 5 },
  ]) {
    it(`with two cards that have power counters the Runner chooses ${title} (CR 10.10.2)`, () => {
      let s = encounter(
        ready([
          "earthrise-hotel",
          "cerberus-lady-h1",
          "ghost-runner",
          "corroder",
        ]),
        "archives",
      );
      const pick = charging(title);
      const played = breakSub(s, 0, [pick, pick]);
      const { asked } = played;
      s = played.s;
      expect(power(s)).toBe(hotels);
      expect(power(s, "cerberus-lady-h1-1")).toBe(cerberus);
      const offered = asked.flatMap((a) => a.options).join(" / ");
      expect(offered).not.toMatch(/Ghost Runner|Corroder|Flux/);
    });
  }

  for (const answer of [/[Cc]harge/, /[Dd]ecline/]) {
    it(`with no card that has a power counter, no counter is placed after answering ${answer} (CR 10.10.1, 10.10.2)`, () => {
      let s = encounter(ready(["ghost-runner", "corroder"]), "archives");
      s = breakSub(s, 0, [answer]).s;
      s = finish(breakSub(s, 1, []).s);
      for (const id of ["ghost-runner-1", "corroder-1", "flux-capacitor-1"]) {
        expect(power(s, id)).toBe(0);
      }
    });
  }
});

// "When your turn begins, gain 1[credit] if you have fewer than 6[credit]. /
// Whenever you have 0[credit], trash Dadiana Chacon and take 3 meat damage."
describe("Dadiana Chacon (CR 9.1.2, 10.4)", () => {
  const id = "dadiana-chacon-1";
  /** Dadiana Chacon installed, with `credits` and `cards` besides Sure Gamble in the grip. */
  function ready(credits: number, cards = 4): GameState {
    let s = runnerGame({
      hq: ["economic-warfare"],
      grip: [
        "dadiana-chacon",
        "sure-gamble",
        "corroder",
        ...Array<string>(cards - 2).fill("diesel"),
      ],
    });
    s = runnerInstall(s, id);
    // How the Runner came to have this many is not what the test is about.
    s.runner.credits = credits;
    return s;
  }

  /** Pays 5 of `has` credits for Sure Gamble. */
  function payForGamble(has: number, trashed: boolean) {
    const s = playOut(play(ready(has), "sure-gamble-1"), runnerActs).s;
    expect(zone(s, id)).toBe(trashed ? "runner:heap" : "runner:installed");
    expect(s.runner.hand).toHaveLength(trashed ? 1 : 4);
    expect(s.runner.credits).toBe(has - 5 + 9);
  }
  it.skip("paying 5 of 5 credits for Sure Gamble: she is trashed for 3 meat damage, and it still gains 9 (filed, area 15, CR 8.6.7b, 9.6.7: she does not trigger at 0 credits after a cost)", () => {
    payForGamble(5, true);
  });
  it("paying 5 of 6 credits for Sure Gamble leaves 1: nothing happens, and it gains 9 (CR 8.6.7b, 9.6.7)", () => {
    payForGamble(6, false);
  });

  /** Pays 2 of `has` credits to install Corroder. */
  function payForCorroder(has: number, trashed: boolean) {
    const s = playOut(runnerInstall(ready(has), "corroder-1"), runnerActs).s;
    expect(s.runner.credits).toBe(has - 2);
    expect(zone(s, id)).toBe(trashed ? "runner:heap" : "runner:installed");
    expect(s.runner.hand).toHaveLength(trashed ? 1 : 4);
  }
  it.skip("paying 2 of 2 credits to install Corroder: she is trashed for 3 meat damage (filed, area 15, CR 8.5.16d, 9.6.7: she does not trigger at 0 credits after a cost)", () => {
    payForCorroder(2, true);
  });
  it("paying 2 of 3 credits to install Corroder leaves 1: nothing happens (CR 8.5.16d, 9.6.7)", () => {
    payForCorroder(3, false);
  });

  it.skip("at 0 with 2 cards in the grip besides Sure Gamble the Runner is flatlined before it gains (filed, area 15, CR 8.6.7b, 9.6.7: she does not trigger at 0 credits after a cost)", () => {
    const s = playOut(play(ready(5, 2), "sure-gamble-1"), runnerActs).s;
    expect(s.done).toBe(true);
    expect(getPublicView(s, "corp").winner).toBe("corp");
  });

  for (const { has, trashed } of [
    { has: 4, trashed: true },
    { has: 5, trashed: false },
  ]) {
    it(`the Corp makes the Runner lose 4 of ${has} credits: she is ${trashed ? "trashed for 3 meat damage" : "not trashed"} (CR 9.1.2)`, () => {
      let s = toCorp(runOn(ready(30), "archives").s);
      s.runner.credits = has;
      const hand = s.runner.hand.length;
      s = playOut(play(s, "economic-warfare-1"), settled).s;
      s = playOut(s, corpActs).s;
      expect(s.runner.credits).toBe(has - 4);
      expect(zone(s, id)).toBe(trashed ? "runner:heap" : "runner:installed");
      expect(s.runner.hand).toHaveLength(hand - (trashed ? 3 : 0));
    });
  }

  it("at 1 credit a [click] for 1 more brings 2, and she stays (CR 9.1.2)", () => {
    const s = toRunner(act(ready(1), { type: "basic_gain_credit" }));
    expect(s.runner.credits).toBe(2);
    expect(zone(s, id)).toBe("runner:installed");
    expect(s.runner.hand).toHaveLength(5);
  });

  for (const { has, after } of [
    { has: 1, after: 2 },
    { has: 5, after: 6 },
    { has: 6, after: 6 },
    { has: 7, after: 7 },
  ]) {
    it(`the Runner's turn begins with ${has} credits: ${after} after, and she stays (CR 9.1.2)`, () => {
      let s = toCorp(ready(30));
      s.runner.credits = has;
      s = toRunner(s);
      expect(s.runner.credits).toBe(after);
      expect(zone(s, id)).toBe("runner:installed");
    });
  }
});
