/**
 * Every answer of a choice, for the cards of CR section 15 of the audit whose
 * question the field check (docs/field-check.md) found no test reading: who is
 * asked, the words of each answer, whether "no" is one of them, and exactly
 * what each answer changes. The player who carries out an instruction makes
 * its choices (CR 1.15.2), and "may" lets them say no while "must" and plain
 * instructions do not (CR 9.12.3).
 *
 * A quantity "any number of" may be 0 (CR 1.1.3), which the engine does not
 * always offer: `answers` leaves an answer of 0 credits out, so these tests
 * hold with it or without it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Cards to draw, so neither deck runs out over a few turns. */
const RD = Array<string>(15).fill("ice-wall");
const STACK = Array<string>(15).fill("sure-gamble");

/** The numbers an answer may change. `counters` and `hosted` are on the cards `watch` names. */
function numbers(s: GameState, watch: readonly string[]) {
  const n: Record<string, number> = {
    "corp credits": s.corp.credits,
    "corp clicks": s.corp.clicks,
    HQ: s.corp.hand.length,
    Archives: s.corp.discardPile.length,
    "bad publicity": s.corp.badPublicity ?? 0,
    "runner credits": s.runner.credits,
    "runner clicks": s.runner.clicks,
    tags: s.runner.tags,
    grip: s.runner.hand.length,
    heap: s.runner.discardPile.length,
  };
  for (const id of watch) {
    const card = s.cards[id]!;
    n[`counters on ${id}`] = card.agendaCounters ?? 0;
    n[`credits on ${id}`] = card.hostedCredits ?? 0;
  }
  return n;
}

/**
 * What changed from `before` to `after`: only the numbers that differ. The
 * card asking, when it is a played operation or event, is not counted in its
 * discard pile: when it goes there is not the subject.
 */
function changes(
  before: GameState,
  after: GameState,
  watch: readonly string[] = [],
): Record<string, number> {
  const was = numbers(before, watch);
  const asking = before.pendingChoice?.sourceId;
  if (before.corp.playArea.includes(asking!)) {
    was.Archives += after.corp.discardPile.includes(asking!) ? 1 : 0;
  }
  if (before.runner.playArea.includes(asking!)) {
    was.heap += after.runner.discardPile.includes(asking!) ? 1 : 0;
  }
  return Object.fromEntries(
    Object.entries(numbers(after, watch))
      .map(([key, now]) => [key, now - was[key]!] as const)
      .filter(([, by]) => by !== 0),
  );
}

/** The open question's answers in words, an answer of 0 credits left out. */
const answers = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? [])
    .map((o) => o.label)
    .filter((label) => !/\b0¢/.test(label));

const say = (s: GameState, label: string): GameState =>
  step(s, optionFor(s, label));

/** For each answer to the open question, given from this same position, what it changes. */
function eachAnswer(s: GameState, watch: readonly string[] = []) {
  return Object.fromEntries(
    answers(s).map((label) => [label, changes(s, say(s, label), watch)]),
  );
}

/** `n` answers, 1 to `n`, each with what it changes. */
const upTo = (
  n: number,
  label: (n: number) => string,
  by: (n: number) => Record<string, number>,
) =>
  Object.fromEntries(
    Array.from({ length: n }, (_, i) => [label(i + 1), by(i + 1)]),
  );

const useAbility = (s: GameState, cardId: string, abilityId: string) =>
  act(s, { type: "use_paid_ability", cardId, abilityId });

/** From the Corp's action, the Runner's turn passed, to the Corp's next action. */
const nextCorpTurn = (s: GameState) => toCorpAction(endTurn(endTurn(s)));

describe("credits on a card (CR 1.10.4)", () => {
  /** Long-Term Investment, rezzed, with the 8 credits four turns place on it. */
  function longTermInvestment(): GameState {
    let s = newGame({ hq: ["long-term-investment"], rd: RD });
    s = corpInstall(s, "long-term-investment-1", "new");
    s = rez(s, "long-term-investment-1");
    for (let turn = 0; turn < 4; turn++) s = nextCorpTurn(s);
    expect(s.cards["long-term-investment-1"]!.hostedCredits).toBe(8);
    return s;
  }

  it("Long-Term Investment: the Corp takes any number of the hosted credits, up to all of them, and keeps the rest there (CR 1.15.2)", () => {
    const lti = "long-term-investment-1";
    const s = useAbility(longTermInvestment(), lti, "lti-take");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s, [lti])).toEqual(
      upTo(
        8,
        (n) => `Take ${n}¢`,
        (n) => ({ "corp credits": n, [`credits on ${lti}`]: -n }),
      ),
    );
  });

  /** Sealed Vault, rezzed, and the Corp with 4 credits. */
  function sealedVault(): GameState {
    let s = newGame({ hq: ["sealed-vault"] });
    s = corpInstall(s, "sealed-vault-1", "new");
    s = rez(s, "sealed-vault-1");
    // Set directly: how the Corp got its credits is not the subject.
    s.corp.credits = 4;
    return s;
  }

  it("Sealed Vault: for 1¢ the Corp moves any number of the credits left in the pool to it (CR 1.15.2)", () => {
    const s = useAbility(sealedVault(), "sealed-vault-1", "sealed-vault-store");
    expect(s.corp.credits).toBe(3);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s, ["sealed-vault-1"])).toEqual(
      upTo(
        3,
        (n) => `Store ${n}¢ on Sealed Vault`,
        (n) => ({ "corp credits": -n, "credits on sealed-vault-1": n }),
      ),
    );
  });

  it("Sealed Vault: for [click] the Corp takes any number of the credits on it (CR 1.15.2)", () => {
    let s = useAbility(sealedVault(), "sealed-vault-1", "sealed-vault-store");
    s = say(s, "Store 3¢ on Sealed Vault");
    s = useAbility(s, "sealed-vault-1", "sealed-vault-take-click");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s, ["sealed-vault-1"])).toEqual(
      upTo(
        3,
        (n) => `Take ${n}¢ from Sealed Vault`,
        (n) => ({ "corp credits": n, "credits on sealed-vault-1": -n }),
      ),
    );
  });

  it("Jackpot!: when the Runner steals an agenda, they take any number of the credits on it and trash it (CR 1.15.2)", () => {
    let s = newGame({ hq: ["hostile-takeover"], rd: RD, grip: ["jackpot"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = runnerInstall(toRunnerAction(endTurn(s)), "jackpot-1");
    for (let turn = 0; turn < 3; turn++) {
      s = takeOffer(toTurnBeginChoice(s, "runner"), "Place 1¢ on Jackpot!");
    }
    s = act(s, { type: "basic_run", serverId: remote });
    s = passRun(s);
    s = takeOffer(s, "Take any number of credits from Jackpot! and trash it");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const labels = [1, 2, 3].map(
      (n) => `Take ${n}¢ from Jackpot! and trash it`,
    );
    expect(answers(s)).toEqual(labels);
    labels.forEach((label, i) => {
      const after = say(s, label);
      expect(changes(s, after)).toEqual({ "runner credits": i + 1, heap: 1 });
      expect(after.cards["jackpot-1"]!.zone).toBe("runner:heap");
    });
  });

  it.each([
    { side: "corp" as const, id: "c-i-fund", title: "C.I. Fund" },
    { side: "runner" as const, id: "algo-trading", title: "Algo Trading" },
  ])(
    "$title: as its player's turn begins, that player may move up to 3 of the credits they have to it; at 6 or more on it, 2 more are placed (CR 1.16.11a)",
    ({ side, id, title }) => {
      const card = `${id}-1`;
      let s = newGame({
        rd: RD,
        stack: STACK,
        ...(side === "corp" ? { hq: [id] } : { grip: [id] }),
      });
      s =
        side === "corp"
          ? rez(corpInstall(s, card, "new"), card)
          : runnerInstall(toRunnerAction(endTurn(s)), card);
      const move = (n: number, more = 0) =>
        upTo(
          n,
          (x) => `Move ${x}¢ onto ${title}`,
          (x) => ({
            [`${side} credits`]: -x,
            [`credits on ${card}`]: x + (x === 3 ? more : 0),
          }),
        );
      s = toTurnBeginChoice(s, side);
      expect(s.pendingChoice?.chooser).toBe(side);
      expect(eachAnswer(s, [card])).toEqual({ Decline: {}, ...move(3) });

      // Three moved now and three next turn make 6.
      const later = toTurnBeginChoice(say(s, `Move 3¢ onto ${title}`), side);
      expect(eachAnswer(later, [card])).toEqual({
        Decline: {},
        ...move(3, 2),
      });
    },
  );

  it("Bank Job: after a successful run on a remote server the Runner breaches it, or takes any number of the hosted credits instead (CR 1.15.2, 6.9.5)", () => {
    let s = newGame({ hq: ["pad-campaign"], rd: RD, grip: ["bank-job"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = runnerInstall(toRunnerAction(endTurn(s)), "bank-job-1");
    s = passRun(act(s, { type: "basic_run", serverId: remote }));
    expect(s.pendingChoice?.chooser).toBe("runner");
    const { "Breach normally": breach, ...takes } = eachAnswer(s, [
      "bank-job-1",
    ]);
    expect(breach).toEqual({});
    expect(takes).toEqual(
      upTo(
        8,
        (n) => `Take ${n}¢ from Bank Job (skip breach)`,
        (n) => ({
          "runner credits": n,
          "credits on bank-job-1": -n,
          // An empty Bank Job is trashed.
          ...(n === 8 ? { heap: 1 } : {}),
        }),
      ),
    );
    // Only by breaching does the Runner reach the card in the root.
    expect(say(s, "Breach normally").run?.accessCandidates).toEqual([
      "pad-campaign-1",
    ]);
    expect(say(s, "Take 3¢ from Bank Job (skip breach)").run).toBeNull();
  });
});

describe("tags, bad publicity and damage (CR 10.4, 10.5, 10.6)", () => {
  it("Broad Daylight: when scored, the Corp may take 1 bad publicity, and either way places an agenda counter for each bad publicity they then have (CR 1.16.11a, 10.6.1)", () => {
    let s = newGame({ hq: ["broad-daylight"], rd: RD });
    // Set directly: how the Corp got its credits and bad publicity is not the subject.
    s.corp.credits = 10;
    s.corp.badPublicity = 1;
    s = installAndScore(s, "broad-daylight-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s, ["broad-daylight-1"])).toEqual({
      "Take 1 bad publicity": {
        "bad publicity": 1,
        "counters on broad-daylight-1": 2,
      },
      Decline: { "counters on broad-daylight-1": 1 },
    });
  });

  it.each([
    {
      tags: 3,
      labels: ["Remove 0 tags", "Remove 1 tag(s)", "Remove 2 tag(s)"],
    },
    { tags: 1, labels: ["Remove 0 tags", "Remove 1 tag(s)"] },
  ])(
    "Lawyer Up with $tags tags: the Runner removes up to 2 of them, then draws 3 cards (CR 1.15.2)",
    ({ tags, labels }) => {
      let s = newGame({ grip: ["lawyer-up"], stack: STACK });
      s = toRunnerAction(endTurn(s));
      // Set directly: how the Runner got the tags is not the subject.
      s.runner.tags = tags;
      s = play(s, "lawyer-up-1");
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(eachAnswer(s)).toEqual(
        Object.fromEntries(
          labels.map((label, n) => [
            label,
            { grip: 3, ...(n > 0 ? { tags: -n } : {}) },
          ]),
        ),
      );
    },
  );

  /** Meteor Mining just scored, the Runner with `tags` tags and 7 cards in the grip. */
  function meteorMining(tags: number): GameState {
    let s = newGame({
      hq: ["meteor-mining"],
      rd: RD,
      grip: ["public-sympathy", ...STACK.slice(0, 8)],
    });
    s.corp.credits = 10;
    // Public Sympathy lets the Runner keep 7 cards.
    s = runnerInstall(toRunnerAction(endTurn(s)), "public-sympathy-1");
    s = toCorpAction(endTurn(s));
    expect(s.runner.hand).toHaveLength(7);
    s.runner.tags = tags;
    return installAndScore(s, "meteor-mining-1");
  }

  it("Meteor Mining with the Runner tagged twice: the Corp may gain 7¢, or do 7 meat damage instead, or neither (CR 1.15.2, 10.4.2a)", () => {
    const s = meteorMining(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s)).toEqual({
      "Do 7 meat damage (instead of gaining 7¢)": { grip: -7, heap: 7 },
      "Gain 7¢": { "corp credits": 7 },
      Decline: {},
    });
    // 7 cards were enough for 7 damage: 1 more would flatline (CR 10.4.4).
    expect(say(s, "Do 7 meat damage (instead of gaining 7¢)").done).toBe(false);
  });

  it("Meteor Mining with the Runner tagged once: the Corp may gain 7¢ and is not offered the damage (CR 1.15.2)", () => {
    expect(eachAnswer(meteorMining(1))).toEqual({
      "Gain 7¢": { "corp credits": 7 },
      Decline: {},
    });
  });

  it("K. P. Lynn: having passed all the ice, the Runner must take 1 tag or end the run (CR 9.12.3c)", () => {
    let s = newGame({ hq: ["k-p-lynn", "ice-wall"], rd: RD });
    s = rez(corpInstall(s, "k-p-lynn-1", { root: "hq" }), "k-p-lynn-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = passRun(act(s, { type: "basic_run", serverId: "hq" }));
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(eachAnswer(s)).toEqual({
      "Take 1 tag": { tags: 1 },
      "End the run": {},
    });
    expect(say(s, "Take 1 tag").run?.attackedServerId).toBe("hq");
    expect(say(s, "End the run").run).toBeNull();
  });

  it("Joshua B.: the Runner may gain [click] as their turn begins, and takes 1 tag as that turn ends only if they do (CR 1.16.11a)", () => {
    let s = newGame({ rd: RD, stack: STACK, grip: ["joshua-b"] });
    s = runnerInstall(toRunnerAction(endTurn(s)), "joshua-b-1");
    s = toTurnBeginChoice(s, "runner");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(eachAnswer(s)).toEqual({
      "Gain [click] (take 1 tag at turn end)": { "runner clicks": 1 },
      Decline: {},
    });
    const tagsNextTurn = (label: string) =>
      toCorpAction(say(s, label)).runner.tags;
    expect(tagsNextTurn("Gain [click] (take 1 tag at turn end)")).toBe(1);
    expect(tagsNextTurn("Decline")).toBe(0);
  });
});

describe("operations and events (CR 1.15.2)", () => {
  it("Fully Operational: the Corp gains 2¢ or draws 2 cards, once and once more for each remote server with a card in its root and ice protecting it", () => {
    let s = newGame({
      hq: ["fully-operational", "pad-campaign", "pad-campaign", "ice-wall"],
      rd: RD,
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "pad-campaign-1") });
    // A remote server without ice does not count.
    s = corpInstall(s, "pad-campaign-2", "new");
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = play(s, "fully-operational-1");
    const two = {
      "Gain 2¢": { "corp credits": 2 },
      "Draw 2 cards": { HQ: 2 },
    };
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s)).toEqual(two);
    for (const label of Object.keys(two)) {
      const again = say(s, label);
      expect(again.pendingChoice?.chooser).toBe("corp");
      expect(eachAnswer(again)).toEqual(two);
      expect(say(again, "Gain 2¢").pendingChoice).toBeNull();
    }
  });

  it("O₂ Shortage: the Runner may trash 1 card from the grip at random; if they do not, the Corp gains [click][click] (CR 1.16.11b)", () => {
    let s = newGame({ hq: ["o2-shortage"], grip: ["sure-gamble", "diesel"] });
    s = play(s, "o2-shortage-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(eachAnswer(s)).toEqual({
      "Trash 1 card from grip at random": { grip: -1, heap: 1 },
      "Decline (Corp gains [click][click])": { "corp clicks": 2 },
    });
  });

  it("Biased Reporting: the Corp chooses 1 of 3 card types; the Runner trashes any of their installed cards of it for 1¢ each, and the Corp gains 2¢ for each one left", () => {
    let s = newGame({
      hq: ["biased-reporting"],
      grip: ["kati-jones", "public-sympathy", "akamatsu-mem-chip", "corroder"],
    });
    s = toRunnerAction(endTurn(s));
    // Set directly: how the Runner got credits to install is not the subject.
    s.runner.credits = 20;
    for (const id of [
      "kati-jones-1",
      "public-sympathy-1",
      "akamatsu-mem-chip-1",
      "corroder-1",
    ]) {
      s = runnerInstall(s, id);
    }
    s = play(toCorpAction(s), "biased-reporting-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(answers(s)).toEqual([
      "Choose resource",
      "Choose hardware",
      "Choose program",
    ]);

    const open = (label: string) => {
      const asked = say(s, label);
      expect(asked.pendingChoice?.chooser).toBe("runner");
      return asked;
    };
    expect(answers(open("Choose hardware"))).toEqual([
      "Trash none",
      "Trash Akamatsu Mem Chip (and continue)",
    ]);
    expect(answers(open("Choose program"))).toEqual([
      "Trash none",
      "Trash Corroder (and continue)",
    ]);

    const asked = open("Choose resource");
    expect(answers(asked)).toEqual([
      "Trash none",
      "Trash Kati Jones (and continue)",
      "Trash Public Sympathy (and continue)",
    ]);
    // Two resources stay: 2¢ each.
    expect(changes(asked, say(asked, "Trash none"))).toEqual({
      "corp credits": 4,
    });
    const one = say(asked, "Trash Kati Jones (and continue)");
    expect(one.pendingChoice?.chooser).toBe("runner");
    expect(answers(one)).toEqual(["Done trashing", "Trash Public Sympathy"]);
    const stopped = say(one, "Done trashing");
    expect(changes(asked, stopped)).toEqual({
      "runner credits": 1,
      heap: 1,
      "corp credits": 2,
    });
    expect(stopped.cards["kati-jones-1"]!.zone).toBe("runner:heap");
    expect(changes(asked, say(one, "Trash Public Sympathy"))).toEqual({
      "runner credits": 2,
      heap: 2,
    });
  });

  it("Standard Procedure: the Corp must choose a card type, and gains 2¢ for each card of it in the revealed grip (CR 1.21.3)", () => {
    let s = newGame({
      hq: ["standard-procedure"],
      rd: RD,
      grip: ["sure-gamble", "diesel", "akamatsu-mem-chip"],
    });
    s = toRunnerAction(endTurn(s));
    // The Runner's turn has a successful run, and they end it with 5 cards.
    setZone(s, "runner:grip", [
      "sure-gamble-1",
      "diesel-1",
      "akamatsu-mem-chip-1",
      "runner-program-1",
    ]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = play(toCorpAction(s), "standard-procedure-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    // Which types are listed is not the subject (a Corp type may be named too).
    expect(answers(s).filter((label) => !/^Name [a-z]+$/.test(label))).toEqual(
      [],
    );
    expect(eachAnswer(s)).toMatchObject({
      "Name event": { "corp credits": 4 },
      "Name hardware": { "corp credits": 2 },
      "Name program": { "corp credits": 2 },
      "Name resource": {},
      "Name identity": {},
    });
  });

  it("Financial Collapse: the Runner loses 2¢ for each installed resource, or trashes 1 of them to prevent it (CR 9.12.2b)", () => {
    let s = newGame({
      hq: ["financial-collapse"],
      grip: ["kati-jones", "public-sympathy", "akamatsu-mem-chip"],
    });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 20;
    s = runnerInstall(s, "kati-jones-1");
    s = runnerInstall(s, "public-sympathy-1");
    // Not a resource: it costs the Runner nothing and is not offered.
    s = runnerInstall(s, "akamatsu-mem-chip-1");
    s = play(toCorpAction(s), "financial-collapse-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(eachAnswer(s)).toEqual({
      "Lose 4¢ (2 resources × 2)": { "runner credits": -4 },
      "Trash Kati Jones to prevent": { heap: 1 },
      "Trash Public Sympathy to prevent": { heap: 1 },
    });
  });

  it("Deuces Wild: the Runner resolves any two of the four, in either order, and may not resolve fewer (CR 9.12.6b)", () => {
    const MODES = {
      "Gain 3¢": { "runner credits": 3 },
      "Draw 2 cards": { grip: 2 },
      "Remove 1 tag": { tags: -1 },
      "Expose 1 ice, then make a run": {},
    } as const;
    type Mode = keyof typeof MODES;
    const modes = Object.keys(MODES) as Mode[];
    let s = newGame({
      hq: ["ice-wall"],
      rd: RD,
      grip: ["deuces-wild"],
      stack: STACK,
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s.runner.tags = 2;
    s = play(s, "deuces-wild-1");
    expect(s.pendingChoice?.chooser).toBe("runner");

    // The rules have the second one chosen once the first has resolved
    // (CR 9.12.6b; filed), and the engine asks for both at once. Either way
    // each answer names only modes, by these words, and no answer is "no".
    const named = answers(s).map((label) => label.split("; then "));
    expect(named.flat().filter((mode) => !(mode in MODES))).toEqual([]);

    /** Both resolved, first to last, and the server run on, if any. */
    const resolve = (first: Mode, second: Mode) => {
      const both = `${first}; then ${second}`;
      let t = say(s, answers(s).includes(both) ? both : first);
      let ran: string | undefined;
      for (;;) {
        if (t.run) {
          ran = t.run.attackedServerId;
          t = passRun(t);
        } else if (answers(t).includes(second)) t = say(t, second);
        else if (answers(t).includes("Run archives"))
          t = say(t, "Run archives");
        else if (t.pendingChoice) {
          t = say(
            t,
            "Expose the unrezzed ice protecting HQ, position 1 from the outermost",
          );
        } else return { after: t, ran };
      }
    };
    for (const first of modes) {
      for (const second of modes.filter((mode) => mode !== first)) {
        const { after, ran } = resolve(first, second);
        const pair = `${first}, ${second}`;
        expect(changes(s, after), pair).toEqual({
          ...MODES[first],
          ...MODES[second],
        });
        expect(ran, pair).toBe(
          pair.includes("make a run") ? "archives" : undefined,
        );
      }
    }
  });

  it("Focus Group: the Corp may pay X¢ for X advancement counters, or say no and pay nothing (CR 1.16.11a)", () => {
    let s = newGame({
      hq: ["focus-group", "ice-wall"],
      grip: ["corroder", "gordian-blade"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = play(toCorpAction(s), "focus-group-1");
    s = say(say(s, "Choose program"), "X=2");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(answers(s)).toEqual(["Pay 2¢ to place 2 advancement(s)", "Decline"]);
    const no = say(s, "Decline");
    expect(changes(s, no)).toEqual({});
    expect(no.cards["ice-wall-1"]!.advancementCounters ?? 0).toBe(0);
  });
});

describe("agendas, identities and ice (CR 1.15.2)", () => {
  it("Mark Yale: the Corp spends 1 agenda counter from any card and gains 2¢, and 1¢ more for having spent it", () => {
    let s = newGame({
      hq: ["house-of-knives", "nisei-mk-ii", "mark-yale"],
      rd: RD,
    });
    s.corp.credits = 20;
    // The default identity, Precision Design, makes an offer at each score.
    s = declineOffer(installAndScore(s, "house-of-knives-1"));
    s = declineOffer(installAndScore(s, "nisei-mk-ii-1"));
    s = toCorpAction(s);
    s = rez(corpInstall(s, "mark-yale-1", "new"), "mark-yale-1");
    s = useAbility(s, "mark-yale-1", "mark-yale-agenda");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s, ["house-of-knives-1", "nisei-mk-ii-1"])).toEqual({
      "Spend agenda counter on House of Knives": {
        "corp credits": 3,
        "counters on house-of-knives-1": -1,
      },
      "Spend agenda counter on Nisei MK II": {
        "corp credits": 3,
        "counters on nisei-mk-ii-1": -1,
      },
    });
  });

  it("Voting Machine Initiative: as the Runner's turn begins, the Corp may spend 1 of its counters to make the Runner lose [click] (CR 1.16.11a)", () => {
    let s = newGame({ hq: ["voting-machine-initiative"], rd: RD });
    s.corp.credits = 20;
    // The default identity, Precision Design, makes an offer at each score.
    s = declineOffer(installAndScore(s, "voting-machine-initiative-1"));
    s = toTurnBeginChoice(s, "runner");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(eachAnswer(s, ["voting-machine-initiative-1"])).toEqual({
      "Spend 1 agenda counter: Runner loses [click], if able": {
        "runner clicks": -1,
        "counters on voting-machine-initiative-1": -1,
      },
      Decline: {},
    });
  });

  it("Azmari EdTech: as their turn ends the Corp may name a card type, and the one they name is the type it has", () => {
    const azmari = "azmari-edtech-shaping-the-future-1";
    let s = newGame({
      corpIdentity: "azmari-edtech-shaping-the-future",
      rd: RD,
    });
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    s = walk(s, (x) => !!x.pendingChoice);
    s = say(s, "Name a card type");
    expect(s.pendingChoice?.chooser).toBe("corp");
    // Which types are listed is not the subject (a Corp type may be named too).
    expect(answers(s).filter((label) => !/^Name [a-z]+$/.test(label))).toEqual(
      [],
    );
    // What it pays for each type is in azmari-named-type-install.test.ts. The
    // turn cannot be played on from here (filed for area 11, the Azmari loop row).
    for (const type of ["event", "hardware", "program", "resource"]) {
      expect(say(s, `Name ${type}`).cards[azmari]!.azmariNamedType).toBe(type);
    }
  });

  it("Lycian Multi-Munition: when the Corp rezzes it they choose 1 or more of its three subtypes, each once, and it gains those", () => {
    const ice = "lycian-multi-munition-1";
    let s = newGame({ hq: ["lycian-multi-munition"], rd: RD });
    s = corpInstall(s, ice, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !!x.pendingChoice, { rez: [ice] });
    const all = ["barrier", "code gate", "sentry"];
    const subtypes = (x: GameState) =>
      all.filter((subtype) => x.cards[ice]!.subtypes?.includes(subtype));
    expect(s.pendingChoice?.chooser).toBe("corp");
    // At least one: there is no "done" yet.
    expect(answers(s)).toEqual(all.map((subtype) => `Gain ${subtype}`));
    for (const first of all) {
      const one = say(s, `Gain ${first}`);
      const left = all.filter((subtype) => subtype !== first);
      expect(one.pendingChoice?.chooser).toBe("corp");
      expect(answers(one)).toEqual([
        "Done",
        ...left.map((subtype) => `Gain ${subtype}`),
      ]);
      expect(subtypes(say(one, "Done"))).toEqual([first]);
      const two = say(one, `Gain ${left[0]!}`);
      expect(answers(two)).toEqual(["Done", `Gain ${left[1]!}`]);
      expect(subtypes(say(two, `Gain ${left[1]!}`))).toEqual(all);
    }
  });
});
