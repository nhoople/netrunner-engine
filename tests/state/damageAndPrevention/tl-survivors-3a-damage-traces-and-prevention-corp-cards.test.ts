/**
 * TL-survivors-3a: Corp cards that do damage or attack the grip and the rig.
 *
 * Each test plays the card and checks what moved, what did not, and who
 * chose. The expected values come from the printed text (CR 1.2.1), the
 * controller making each choice (CR 1.14.5), and what each kind of damage
 * does (CR 10.4.2a: 1 grip card trashed per point; 10.4.2b: a core damage
 * also lowers the maximum hand size by 1).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState, ServerId } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
  optionIds,
} from "../../rulings/rulings-helpers.js";

const GRIP = [
  "sure-gamble-1",
  "sure-gamble-2",
  "sure-gamble-3",
  "diesel-1",
  "diesel-2",
];

/** The Corp's first action: `hq` in HQ, `grip` in the grip, 10 credits, stack 10. */
function start(
  hq: readonly string[],
  grip: readonly string[] = GRIP,
): GameState {
  const defs = (ids: readonly string[]) => ids.map((id) => id.slice(0, -2));
  const s = newGame({
    // An identity with no ability, so nothing else happens on a score.
    corpIdentity: "the-syndicate-profit-over-principle",
    hq: defs(hq),
    rd: Array<string>(8).fill("hedge-fund"),
    grip: defs(grip),
    stack: Array<string>(10).fill("easy-mark"),
  });
  setZone(s, "corp:hq", [...hq]);
  setZone(s, "runner:grip", [...grip]);
  setZone(
    s,
    "runner:stack",
    s.runner.deck.filter((id) => id.startsWith("easy-mark-")),
  );
  expect(s.runner.deck).toHaveLength(10);
  // Set directly: credits for the installs and rezzes.
  s.corp.credits = 10;
  return s;
}

const choose = (s: GameState, optionId: string) =>
  must(s, { type: "choose_option", optionId });

/** The Corp installs `id` in a new server and places `tokens` on it, over turns. */
function advanced(s: GameState, id: string, tokens: number): GameState {
  s = corpInstall(s, id, "new");
  for (let i = 0; i < tokens; i++) {
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = advance(s, id);
  }
  expect(s.cards[id]!.advancementCounters ?? 0).toBe(tokens);
  return s;
}

/** Run `serverId` to the end; the Corp rezzes the ice in `rezzed`. */
function runInto(
  s: GameState,
  serverId: ServerId,
  rezzed: readonly string[],
  stop: (s: GameState) => boolean = (x) => !x.run,
): GameState {
  s = act(toRunnerAction(s), { type: "basic_run", serverId });
  for (let i = 0; i < 5; i++) {
    const rez = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "rez_ice" && rezzed.includes(a.cardId),
      );
    s = drive(s, (x) => stop(x) || !!rez(x));
    const next = rez(s);
    if (!next || stop(s)) return s;
    s = must(s, next);
  }
  return s;
}

const canSteal = (s: GameState) =>
  legalActions(s).some((a) => a.type === "steal_agenda");

const pointsOf = (s: GameState, side: "corp" | "runner") =>
  engineIdView(s, side).self.scorePoints;

describe("Complete Image names a card, does 1 net damage, and repeats only on a hit (CR 1.2.1, 1.14.5, 10.4.2a)", () => {
  /** The Runner stole Priority Requisition last turn; the Corp has 5 credits. */
  function played(grip: readonly string[]): GameState {
    let s = start(["priority-requisition-1", "complete-image-1"], grip);
    s = endTurn(corpInstall(s, "priority-requisition-1", "new"));
    const server = serverOf(s, "priority-requisition-1");
    s = act(s, { type: "basic_run", serverId: server });
    s = drive(s, canSteal);
    s = must(s, { type: "steal_agenda", cardId: "priority-requisition-1" });
    s = toCorpAction(s);
    expect(pointsOf(s, "runner")).toBe(3);
    expect(s.runner.hand).toEqual(grip);
    expect(s.corp.clicks).toBe(3);
    // Set directly: the credits the situation names.
    s.corp.credits = 5;
    s = play(s, "complete-image-1");
    return naming(s);
  }

  /** The Corp is asked to name a card. */
  function naming(s: GameState): GameState {
    s = drive(s, (x) => atCorpAction(x) || atRunnerAction(x));
    expect(s.pendingChoice?.sourceId).toBe("complete-image-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["ci-name:Sure Gamble", "ci-name:Diesel"]),
    );
    return s;
  }

  const THREE = ["sure-gamble-1", "sure-gamble-2", "sure-gamble-3"];

  it("naming a card that is not trashed: 1 net damage, no second naming, and the Corp takes no more actions this turn (CR 1.2.1, 10.4.2a)", () => {
    let s = choose(played(THREE), "ci-name:Diesel");
    const corpCanAct = (x: GameState) =>
      legalActions(x).some((a) => a.type === "basic_gain_credit") &&
      x.activeSide === "corp";
    s = drive(s, (x) => corpCanAct(x) || atRunnerAction(x));
    expect(optionIds(s), "no second naming").toEqual([]);
    expect(corpCanAct(s), "the Corp's action phase is over").toBe(false);
    expect(s.activeSide).toBe("runner");
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.corp.credits).toBe(1);
    expect(s.corp.discardPile).toEqual(["complete-image-1"]);
  });

  it("each hit lets the Corp name again; the third damage meets an empty grip and the Runner is flatlined (CR 1.14.5, 10.4.2a)", () => {
    let s = played(THREE.slice(0, 2));
    s = naming(choose(s, "ci-name:Sure Gamble"));
    expect(s.runner.hand).toHaveLength(1);
    expect(s.done).toBe(false);
    s = naming(choose(s, "ci-name:Sure Gamble"));
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.done).toBe(false);
    s = choose(s, "ci-name:Diesel");
    s = drive(s, (x) => atCorpAction(x) || atRunnerAction(x));
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });
});

describe("Brain Rewiring: the Corp may spend any number of credits when it scores (CR 1.2.1, 1.2.4, 1.14.5)", () => {
  const AGENDA = "brain-rewiring-1";

  /** Scored with exactly 5 credits; the Corp is offered the spending. */
  function scored(grip: readonly string[]): GameState {
    let s = advanced(start([AGENDA], grip), AGENDA, 3);
    // Set directly: the credits the situation names.
    s.corp.credits = 5;
    s = score(s, AGENDA);
    s = drive(s, atCorpAction);
    expect(s.pendingChoice?.sourceId).toBe(AGENDA);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.corp.scoreArea).toEqual([AGENDA]);
    expect(pointsOf(s, "corp")).toBe(1);
    expect(s.runner.hand).toEqual(grip);
    expect(s.runner.deck).toHaveLength(10);
    return s;
  }

  it("spending 2: 2 grip cards go to the bottom of the stack, then the Runner draws the old top card (CR 1.2.1)", () => {
    let s = scored(GRIP);
    const stack = [...s.runner.deck];
    s = choose(choose(s, "accept"), "br:2");
    s = drive(s, atCorpAction);
    expect(s.corp.credits).toBe(3);
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.hand).toContain(stack[0]);
    expect(s.runner.deck).toHaveLength(11);
    expect(s.runner.deck.slice(0, 9)).toEqual(stack.slice(1));
    const moved = GRIP.filter((id) => !s.runner.hand.includes(id));
    expect(moved).toHaveLength(2);
    expect(anyOrder(s.runner.deck.slice(9))).toEqual(anyOrder(moved));
    expect(s.runner.discardPile).toEqual([]);
    expect(s.corp.scoreArea).toEqual([AGENDA]);
  });

  it.skip("the Corp may spend 3 although the grip holds 1: that card goes to the bottom and the Runner draws 1 (filed, area 15, CR 1.2.1, 1.2.4)", () => {
    let s = scored(["sure-gamble-1"]);
    const stack = [...s.runner.deck];
    s = choose(s, "accept");
    expect(optionIds(s), "any number of credits: 3 of the Corp's 5").toContain(
      "br:3",
    );
    s = choose(s, "br:3");
    s = drive(s, atCorpAction);
    expect(s.corp.credits).toBe(2);
    expect(s.runner.hand).toEqual([stack[0]]);
    expect(s.runner.deck).toEqual([...stack.slice(1), "sure-gamble-1"]);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.corp.scoreArea).toEqual([AGENDA]);
  });

  it("declining: no credit is spent, no card moves and none is drawn; the agenda is still scored (CR 1.2.1)", () => {
    let s = scored(GRIP);
    const stack = [...s.runner.deck];
    s = drive(choose(s, "decline"), atCorpAction);
    expect(optionIds(s)).toEqual([]);
    expect(s.corp.credits).toBe(5);
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.runner.deck).toEqual(stack);
    expect(s.corp.scoreArea).toEqual([AGENDA]);
  });
});

describe("NEXT Wave 2 may do 1 core damage only if a piece of NEXT ice is rezzed (CR 1.2.1, 9.6.9)", () => {
  const AGENDA = "next-wave-2-1";

  /** Scored, with NEXT Bronze on HQ and Ice Wall on R&D, one of them rezzed. */
  function scored(rezzed: "next-bronze-1" | "ice-wall-1"): GameState {
    let s = start([AGENDA, "next-bronze-1", "ice-wall-1"]);
    s = corpInstall(s, "next-bronze-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    s = runInto(s, rezzed === "ice-wall-1" ? "rd" : "hq", [rezzed]);
    s = toCorpAction(s);
    s = advanced(s, AGENDA, 4);
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.cards["next-bronze-1"]!.rezzed).toBe(rezzed === "next-bronze-1");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(rezzed === "ice-wall-1");
    s = score(s, AGENDA);
    s = drive(s, atCorpAction);
    expect(s.corp.scoreArea).toEqual([AGENDA]);
    expect(pointsOf(s, "corp")).toBe(2);
    return s;
  }

  function expectNoDamage(s: GameState): void {
    const { coreDamage, maxHandSize } = engineIdView(s, "runner").self;
    expect({ coreDamage, maxHandSize }).toEqual({
      coreDamage: 0,
      maxHandSize: 5,
    });
    expect(s.runner.hand).toEqual(GRIP);
    expect(s.runner.discardPile).toEqual([]);
  }

  it("only an Ice Wall is rezzed: the Corp is offered nothing and does no damage (CR 1.2.1, 9.6.9)", () => {
    const s = scored("ice-wall-1");
    expect(optionIds(s)).toEqual([]);
    expect(atCorpAction(s), "play goes on").toBe(true);
    expectNoDamage(s);
  });

  it("NEXT Bronze is rezzed and the Corp declines: no damage (CR 9.6.9)", () => {
    let s = scored("next-bronze-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(["accept", "decline"]);
    s = drive(choose(s, "decline"), atCorpAction);
    expect(atCorpAction(s)).toBe(true);
    expectNoDamage(s);
  });

  it("control: NEXT Bronze is rezzed and the Corp accepts: 1 core damage, so a card is lost and the maximum hand size is 4 (CR 10.4.2b)", () => {
    const s = drive(choose(scored("next-bronze-1"), "accept"), atCorpAction);
    const { coreDamage, maxHandSize } = engineIdView(s, "runner").self;
    expect({ coreDamage, maxHandSize }).toEqual({
      coreDamage: 1,
      maxHandSize: 4,
    });
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.discardPile).toHaveLength(1);
  });
});

describe("NEXT Gold counts the rezzed NEXT ice on every server (CR 1.2.1)", () => {
  it("Gold and Bronze rezzed, Silver unrezzed, Ice Wall rezzed: 2 net damage and the Corp picks the 2 programs trashed (CR 1.14.5, 10.4.2a)", () => {
    const rig = ["corroder-1", "cordyceps-1", "surfer-1"];
    let s = start(
      ["next-gold-1", "next-bronze-1", "next-silver-1", "ice-wall-1"],
      [...rig, ...GRIP],
    );
    s = corpInstall(s, "next-gold-1", { ice: "rd" });
    s = corpInstall(s, "next-bronze-1", { ice: "hq" });
    s = corpInstall(s, "next-silver-1", { ice: "archives" });
    s = endTurn(s);
    // Set directly: credits for the installs and rezzes.
    s.runner.credits = 20;
    s.corp.credits = 30;
    for (const id of rig) s = runnerInstall(s, id);
    s = toCorpAction(s);
    s = endTurn(corpInstall(s, "ice-wall-1", "new"));
    const remote = serverOf(s, "ice-wall-1");
    s = runInto(s, "hq", ["next-bronze-1"]);
    s = runInto(s, remote, ["ice-wall-1"]);
    for (const id of ["next-bronze-1", "ice-wall-1"]) {
      expect(s.cards[id]!.rezzed).toBe(true);
    }
    expect(s.cards["next-silver-1"]!.rezzed).toBe(false);
    expect(s.runner.hand).toEqual(GRIP);

    s = runInto(s, "rd", ["next-gold-1"]);
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.discardPile).toHaveLength(2);
    expect(s.pendingChoice?.sourceId).toBe("next-gold-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(rig.map((id) => `next-gold-trash:${id}`)),
    );
    s = choose(s, "next-gold-trash:corroder-1");
    s = drive(s, (x) => !x.run);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["next-gold-trash:cordyceps-1", "next-gold-trash:surfer-1"]),
    );
    s = choose(s, "next-gold-trash:surfer-1");
    s = drive(s, (x) => !x.run);
    expect(
      optionIds(s).filter((id) => id.startsWith("next-gold-trash")),
      "no third program is picked",
    ).toEqual([]);
    expect(s.runner.installed).toEqual(["cordyceps-1"]);
    expect(s.runner.discardPile).toHaveLength(4);
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["corroder-1", "surfer-1"]),
    );
    expect(s.runner.hand).toHaveLength(3);
  });
});

describe("City Works Project does meat damage when accessed while installed (CR 1.2.1, 10.4.2a)", () => {
  const AGENDA = "city-works-project-1";

  it.each([
    { tokens: 0, damage: 2 },
    { tokens: 2, damage: 4 },
  ])(
    "installed faceup with $tokens advancement tokens: $damage meat damage, then the Runner steals it (CR 1.2.1, 10.4.2a)",
    ({ tokens, damage }) => {
      let s = advanced(start([AGENDA]), AGENDA, tokens);
      s = endTurn(s);
      const server = serverOf(s, AGENDA);
      const seen = engineIdView(s, "runner").servers.find(
        (x) => x.id === server,
      )!;
      expect(seen.root.map((c) => c.title)).toEqual(["City Works Project"]);
      expect(seen.root[0]!.advancementCounters ?? 0).toBe(tokens);
      s = act(s, { type: "basic_run", serverId: server });
      s = drive(s, canSteal);
      expect(s.runner.hand).toHaveLength(5 - damage);
      expect(s.runner.discardPile).toHaveLength(damage);
      expect(s.done).toBe(false);
      s = must(s, { type: "steal_agenda", cardId: AGENDA });
      s = toRunnerAction(s);
      expect(s.runner.scoreArea).toEqual([AGENDA]);
      expect(pointsOf(s, "runner")).toBe(3);
      expect(s.runner.hand).toHaveLength(5 - damage);
    },
  );

  it("accessed in HQ it does no damage, and the Runner with 1 card in the grip steals it (CR 1.2.1)", () => {
    let s = endTurn(start([AGENDA], ["sure-gamble-1"]));
    expect(s.corp.hand).toEqual([AGENDA]);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, canSteal);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    s = must(s, { type: "steal_agenda", cardId: AGENDA });
    s = toRunnerAction(s);
    expect(s.runner.scoreArea).toEqual([AGENDA]);
    expect(pointsOf(s, "runner")).toBe(3);
    expect(s.runner.hand).toEqual(["sure-gamble-1"]);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.done).toBe(false);
  });
});

describe("Snatch and Grab trashes 1 connection unless the Runner takes 1 tag (CR 1.2.1, 1.14.5, 10.5.2)", () => {
  const RIG = ["kati-jones-1", "mr-li-1", "daily-casts-1"];

  /** The trace succeeded, the Corp picked Mr. Li, and the Runner is asked. */
  function mrLiPicked(): GameState {
    let s = endTurn(start(["snatch-and-grab-1"], RIG));
    // Set directly: credits for the installs.
    s.runner.credits = 8;
    for (const id of RIG) s = runnerInstall(s, id);
    s = toCorpAction(s);
    // Set directly: the Runner's credits, which the situation puts at 0.
    s.runner.credits = 0;
    s = play(s, "snatch-and-grab-1");
    // Neither side raises the trace, if asked (CR 10.8.2, 10.8.3).
    for (let i = 0; i < 5 && !s.pendingChoice; i++) {
      const bid = (x: GameState) =>
        legalActions(x).find(
          (a) =>
            (a.type === "boost_trace" && a.credits === 0) ||
            (a.type === "spend_link" && a.amount === 0),
        );
      s = drive(s, (x) => !!bid(x) || atCorpAction(x));
      const next = bid(s);
      if (!next) break;
      s = must(s, next);
    }
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(
      anyOrder(optionIds(s)),
      "the connections, and not Daily Casts",
    ).toEqual(["snatch-pick:kati-jones-1", "snatch-pick:mr-li-1"]);
    s = drive(choose(s, "snatch-pick:mr-li-1"), atCorpAction);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(["snatch-allow", "snatch-take-tag"]);
    expect(s.runner.installed).toEqual(RIG);
    return s;
  }

  it("the Runner does not take the tag: only Mr. Li is trashed (CR 1.2.1)", () => {
    const s = drive(choose(mrLiPicked(), "snatch-allow"), atCorpAction);
    expect(atCorpAction(s)).toBe(true);
    expect(s.runner.installed).toEqual(["kati-jones-1", "daily-casts-1"]);
    expect(s.runner.discardPile).toEqual(["mr-li-1"]);
    expect(s.runner.tags).toBe(0);
  });

  it("the Runner takes the tag: nothing is trashed and they have 1 tag (CR 10.5.2)", () => {
    const s = drive(choose(mrLiPicked(), "snatch-take-tag"), atCorpAction);
    expect(atCorpAction(s)).toBe(true);
    expect(s.runner.installed).toEqual(RIG);
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.tags).toBe(1);
  });
});
