/**
 * The choices of a card played by another card's ability: what each says, a
 * declined additional cost, and costs the ability ignores (CR 1.16.4c,
 * 1.16.10a, 1.16.10b).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  CR,
  evalEffect,
  getPublicView,
} from "../../../src/index.js";
import type { Action, Effect, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  play,
  rez,
  runnerInstall,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const labels = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

describe("Consulting Visit found by Mumbad City Hall costs an additional [click] (CR 1.16.4c, 1.16.10a)", () => {
  /** Mumbad City Hall used with 5 credits: the Corp is searching R&D. */
  function searching(): GameState {
    let s = newGame({
      hq: ["mumbad-city-hall"],
      rd: ["ice-wall", "ice-wall", "consulting-visit", "hedge-fund"],
    });
    s = corpInstall(s, "mumbad-city-hall-1", "new");
    s = toCorpAction(endTurn(rez(s, "mumbad-city-hall-1")));
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = 5;
    const use: Action = {
      type: "use_paid_ability",
      cardId: "mumbad-city-hall-1",
      abilityId: "mumbad-city-hall-alliance",
    };
    return act(s, use);
  }

  /** The same, and Consulting Visit found. */
  const found = (): GameState => takeOffer(searching(), "Consulting Visit");

  it("the Corp is asked whether to play it, or to decline its additional cost", () => {
    const s = found();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(labels(s)).toEqual([
      "Play Consulting Visit",
      "Decline to pay its additional cost",
    ]);
  });

  it("the Runner sees the name of the card found, since Mumbad City Hall revealed it (CR 8.7.2c, 10.2.3b)", () => {
    const seen = getPublicView(found(), "runner").pendingChoice!.options;
    expect(seen.map((o) => o.label)).toContain("Play Consulting Visit");
  });

  it("agreeing plays it at once, for 2[credit] and a [click]: the Corp is not asked a second time (CR 1.16.10b)", () => {
    const s = found();
    const after = takeOffer(s, "Play Consulting Visit");
    expect(after.corp.credits).toBe(s.corp.credits - 2);
    expect(after.corp.clicks).toBe(s.corp.clicks - 1);
    // Consulting Visit's own search is what the Corp chooses for now.
    expect(after.pendingChoice?.sourceId).toBe("consulting-visit-1");
    expect(labels(after)).not.toContain("Play Consulting Visit");
  });

  it("R&D is shuffled once, when the card is found, and not again when it is played (CR 8.7.3)", () => {
    const others = (s: GameState) =>
      s.corp.deck.filter((id) => id !== "consulting-visit-1");
    const s = found();
    expect(s.corp.deck).not.toEqual(searching().corp.deck);
    const after = takeOffer(s, "Play Consulting Visit");
    expect(others(after)).toEqual(others(s));
  });

  it("declining pays nothing, plays nothing, and leaves it in R&D (CR 1.16.4c)", () => {
    const s = found();
    const before = structuredClone(s);
    const after = declineOffer(s);
    expect(after.pendingChoice).toBeNull();
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.corp.clicks).toBe(before.corp.clicks);
    expect(after.cards["consulting-visit-1"]!.zone).toBe("corp:rd");
    expect(after.corp.deck).toContain("consulting-visit-1");
  });
});

describe("Same Old Thing: only an additional cost may be declined (CR 1.2.4, 1.16.4c)", () => {
  /** Same Old Thing used, with Fan Site installed and these events in the heap. */
  function used(...heap: string[]): GameState {
    let s = newGame({ grip: ["same-old-thing", "fan-site", ...heap] });
    s = runnerInstall(toRunnerAction(s), "same-old-thing-1");
    s = runnerInstall(s, "fan-site-1");
    s = toRunnerAction(endTurn(s));
    // How the events came to be in the heap does not matter here.
    setZone(
      s,
      "runner:heap",
      heap.map((id) => `${id}-1`),
    );
    s.runner.credits = 5;
    return act(s, {
      type: "use_paid_ability",
      cardId: "same-old-thing-1",
      abilityId: "sot-play",
    });
  }

  it("with Isolation in the heap the Runner may decline, and then pays and plays nothing", () => {
    const s = used("isolation", "easy-mark");
    expect(labels(s)).toEqual([
      "Play Isolation (2¢)",
      "Play Easy Mark (0¢)",
      "Decline to pay an additional cost",
    ]);
    const before = structuredClone(s);
    const after = declineOffer(s);
    expect(after.runner.credits).toBe(before.runner.credits);
    expect(after.runner.clicks).toBe(before.runner.clicks);
    expect(after.cards["isolation-1"]!.zone).toBe("runner:heap");
    expect(after.cards["easy-mark-1"]!.zone).toBe("runner:heap");
    expect(after.cards["fan-site-1"]!.zone).toBe("runner:installed");
  });

  it("the event it plays is trashed by the Runner, faceup, before it resolves (CR 3.5.1, 8.6.7g)", () => {
    const s = used("easy-mark");
    const played = applyAction(s, {
      type: "choose_option",
      optionId: "play-heap:easy-mark-1",
    });
    if (!played.ok) throw new Error(played.error);
    expect(played.events).toContainEqual(
      expect.objectContaining({
        kind: "trash_card",
        card: "easy-mark-1",
        by: "runner",
      }),
    );
    expect(played.state.cards["easy-mark-1"]!.faceup).toBe(true);
    expect(played.state.runner.credits).toBe(s.runner.credits + 3);
  });

  it("control: with only Easy Mark there, it cannot be declined", () => {
    expect(labels(used("easy-mark"))).toEqual(["Play Easy Mark (0¢)"]);
  });
});

describe("Accelerated Diagnostics: the play cost is paid as modified, additional costs are not (CR 1.16.2a, 1.16.5a)", () => {
  const ad = "accelerated-diagnostics-1";

  /**
   * Accelerated Diagnostics resolving beside Donut Taganes, over Restructure
   * (or the named operation),
   * Blue Level Clearance and Ice Wall. Its effect is run directly: a card
   * being looked at is in no zone list, which area 13 fixes.
   */
  function looked(
    credits: number,
    first = "restructure",
    scored: string[] = [],
  ): GameState {
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      grip: ["donut-taganes"],
    });
    s = runnerInstall(toRunnerAction(s), "donut-taganes-1");
    s = toCorpAction(endTurn(s));
    // How the Corp came to have this many credits does not matter here.
    s.corp.credits = credits;
    const top = [first, "blue-level-clearance", "ice-wall"].map(
      (id) => putCard(s, id, "corp:rd", { id: `top-${id}` }).id,
    );
    setZone(s, "corp:rd", [...top, ...s.corp.deck.slice(0, 3)]);
    for (const id of scored) putCard(s, id, "corp:score", { id: `${id}-1` });
    run(s, { op: "do", action: { kind: "accelerated_diagnostics" } });
    return s;
  }

  function run(s: GameState, effect: Effect): void {
    const result = evalEffect({ state: s, sourceId: ad }, effect);
    if (!result.ok) throw new Error(result.error);
  }

  it("with 10 credits Restructure is not offered, since Donut Taganes makes it cost 11", () => {
    expect(labels(looked(10))).toEqual([
      "Play Blue Level Clearance (3¢)",
      "Play no more of them",
    ]);
  });

  it("with 11 credits Restructure is offered at 11", () => {
    expect(labels(looked(11))).toEqual([
      "Play Restructure (11¢)",
      "Play Blue Level Clearance (3¢)",
      "Play no more of them",
    ]);
  });

  it("a double is offered with no [click] left, its additional [click] being ignored", () => {
    const s = looked(10);
    s.corp.clicks = 0;
    s.pendingChoice = null;
    const looking = ["restructure", "blue-level-clearance", "ice-wall"];
    run(s, {
      op: "do",
      action: {
        kind: "accelerated_diagnostics",
        cardIds: looking.map((id) => `top-${id}`),
      },
    });
    expect(labels(s)).toEqual([
      "Play Blue Level Clearance (3¢)",
      "Play no more of them",
    ]);
  });

  it("24/7 News Cycle is played without forfeiting an agenda", () => {
    const s = looked(10, "24-7-news-cycle", ["hostile-takeover"]);
    const { effect } = s.pendingChoice!.options[0]!;
    s.pendingChoice = null;
    run(s, effect);
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
  });

  it("Blue Level Clearance costs 3 credits and no additional [click]", () => {
    const s = looked(10);
    const { clicks } = s.corp;
    const { effect } = s.pendingChoice!.options[0]!;
    s.pendingChoice = null;
    run(s, effect);
    expect(s.corp.credits).toBe(10 - 3 + 5);
    expect(s.corp.clicks).toBe(clicks);
  });
});

describe("Subcontract playing 24/7 News Cycle, whose additional cost is to forfeit an agenda (CR 1.16.10b)", () => {
  /** Subcontract resolving with these agendas in the Corp's score area. */
  function subcontract(...scored: string[]): GameState {
    const s = newGame({
      hq: ["subcontract", "24-7-news-cycle", "beanstalk-royalties"],
      rd: Array<string>(6).fill("ice-wall"),
    });
    // How the agendas were scored and the Runner tagged does not matter here.
    for (const id of scored) putCard(s, id, "corp:score", { id: `${id}-1` });
    s.runner.tags = 1;
    return play(s, "subcontract-1");
  }

  it("with no agenda scored it is not offered", () => {
    const seen = labels(subcontract()).join();
    expect(seen).toContain("Beanstalk Royalties");
    expect(seen).not.toContain("24/7 News Cycle");
  });

  it("with 2 agendas the Corp picks the one to forfeit, and the other's ability resolves", () => {
    let s = subcontract("hostile-takeover", "successful-field-test");
    s = takeOffer(s, "24/7 News Cycle");
    s = takeOffer(s, "Successful Field Test");
    if (s.pendingChoice && labels(s).join().includes("Hostile Takeover")) {
      s = takeOffer(s, "Hostile Takeover");
    }
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(s.cards["successful-field-test-1"]!.zone).toBe("removed-from-game");
    // Hostile Takeover: 7 credits and 1 bad publicity.
    expect(s.corp.credits).toBe(5 + 7);
    expect(s.corp.badPublicity).toBe(1);
  });
});

describe("Playing nothing from HQ (CR 1.2.4)", () => {
  /** The Corp's first action with these cards in HQ and plenty of credits. */
  function withHq(...hq: string[]): GameState {
    const s = newGame({ hq });
    setZone(
      s,
      "corp:hq",
      hq.map((id) => `${id}-1`),
    );
    s.corp.credits = 20;
    return s;
  }

  it("Subcontract's second play may be passed up: the option says the Corp is done, and the Hedge Fund left stays in HQ", () => {
    let s = withHq("subcontract", "beanstalk-royalties", "hedge-fund");
    s.runner.tags = 1;
    s = takeOffer(play(s, "subcontract-1"), "Play Beanstalk Royalties");
    expect(labels(s)).toEqual(["Play Hedge Fund", "Done playing operations"]);
    const before = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: "subcontract-done" });
    expect(s.corp.credits).toBe(before);
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
  });

  it("Humanoid Resources' play from HQ may be declined", () => {
    const s = withHq("hedge-fund");
    const r = evalEffect(
      { state: s, sourceId: "hedge-fund-1" },
      { op: "do", action: { kind: "may_play_operation_from_hq" } },
    );
    expect(r.ok).toBe(true);
    expect(labels(s)).toEqual(["Play Hedge Fund", "Decline"]);
  });
});

describe("Subcontract beside Synchrocyclotron: the first double costs a [click] less, once a turn (CR 1.2.1, 1.16.2a)", () => {
  /** Subcontract resolving beside a rezzed Synchrocyclotron, the Runner tagged. */
  function subcontract(...hq: string[]): GameState {
    let s = newGame({ hq: ["synchrocyclotron", "subcontract", ...hq] });
    s = corpInstall(s, "synchrocyclotron-1", "new");
    s = toCorpAction(rez(s, "synchrocyclotron-1"));
    // How the Runner was tagged, and what the Corp has, does not matter here.
    s.runner.tags = 1;
    s.corp.credits = 20;
    return play(s, "subcontract-1");
  }

  it("the first double operation costs no additional [click], the second costs one", () => {
    let s = subcontract("celebrity-gift", "corporate-shuffle");
    const { clicks } = s.corp;
    s = takeOffer(s, "Corporate Shuffle");
    expect(s.corp.clicks).toBe(clicks);
    s = takeOffer(s, "Celebrity Gift");
    expect(s.corp.clicks).toBe(clicks - 1);
  });

  it("an operation that is not a double does not use up the discount", () => {
    let s = subcontract("beanstalk-royalties", "corporate-shuffle");
    const { clicks } = s.corp;
    s = takeOffer(s, "Beanstalk Royalties");
    s = takeOffer(s, "Corporate Shuffle");
    expect(s.corp.clicks).toBe(clicks);
  });
});

describe("What an ability's play costs, and what it leaves alone (CR 1.16.4a, 1.16.10b)", () => {
  it("Subcontract playing Beanstalk Royalties forfeits no agenda", () => {
    let s = newGame({ hq: ["subcontract", "beanstalk-royalties"] });
    putCard(s, "hostile-takeover", "corp:score", { id: "scored" });
    s.runner.tags = 1;
    s = takeOffer(play(s, "subcontract-1"), "Beanstalk Royalties");
    expect(s.corp.scoreArea).toEqual(["scored"]);
  });
});

describe("Sudden Commandment's play from HQ: which additional costs it pays (CR 1.16.4a, 1.16.10b)", () => {
  /** The Corp's action phase with these cards in HQ, 20 credits, and these agendas scored. */
  function board(hq: string[], scored: string[] = []): GameState {
    let s = newGame({ hq: ["synchrocyclotron", ...hq] });
    for (const id of scored) putCard(s, id, "corp:score", { id: `${id}-s` });
    s = corpInstall(s, "synchrocyclotron-1", "new");
    s = toCorpAction(rez(s, "synchrocyclotron-1"));
    s.corp.credits = 20;
    return s;
  }

  /** "You may play 1 non-terminal operation from HQ", answered with this one. */
  function playing(s: GameState, title: string): GameState {
    const r = evalEffect(
      { state: s, sourceId: "synchrocyclotron-1" },
      { op: "do", action: { kind: "may_play_nonterminal_operation_from_hq" } },
    );
    expect(r.ok).toBe(true);
    return takeListed(s, optionFor(s, `Play ${title}`)).state;
  }

  it("beside Synchrocyclotron the first double costs no additional [click], and the second costs one (CR 1.16.2a)", () => {
    let s = board(["celebrity-gift", "corporate-shuffle"]);
    const { clicks } = s.corp;
    s = playing(s, "Corporate Shuffle");
    expect(s.corp.clicks).toBe(clicks);
    s.pendingChoice = null;
    s = playing(s, "Celebrity Gift");
    expect(s.corp.clicks).toBe(clicks - 1);
  });

  it("an operation that is not a double leaves Synchrocyclotron's discount for the next one", () => {
    let s = board(["beanstalk-royalties", "corporate-shuffle"]);
    const { clicks } = s.corp;
    s = playing(s, "Beanstalk Royalties");
    s = playing(s, "Corporate Shuffle");
    expect(s.corp.clicks).toBe(clicks);
  });

  it("Beanstalk Royalties forfeits no agenda", () => {
    const s = playing(
      board(["beanstalk-royalties"], ["hostile-takeover"]),
      "Beanstalk Royalties",
    );
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-s"]);
  });

  it("24/7 News Cycle forfeits the agenda the Corp picks", () => {
    let s = playing(
      board(["24-7-news-cycle"], ["hostile-takeover", "priority-requisition"]),
      "24/7 News Cycle",
    );
    s = takeListed(s, optionFor(s, "Priority Requisition")).state;
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-s"]);
  });

  it("an operation the Corp cannot pay for by now stays in HQ, and nothing is paid (CR 1.16.4b)", () => {
    const s = board(["celebrity-gift"]);
    s.corp.credits = 2;
    const r = evalEffect(
      { state: s, sourceId: "synchrocyclotron-1" },
      {
        op: "do",
        action: { kind: "play_hq_operation_card", cardId: "celebrity-gift-1" },
      },
    );
    expect(r).toEqual({ ok: true });
    expect(s.corp.hand).toContain("celebrity-gift-1");
    expect(s.corp.credits).toBe(2);
  });
});

describe("An operation whose additional cost cannot be paid is refused (CR 1.16.10b)", () => {
  it("Mutate with no rezzed ice to trash: refused by the rule for playing an operation, and nothing is paid", () => {
    const s = newGame({ hq: ["mutate"] });
    const r = applyAction(s, { type: "play_operation", cardId: "mutate-1" });
    expect(r).toMatchObject({
      ok: false,
      error: "The Corp cannot pay all the costs to play this operation.",
    });
    expect(!r.ok && r.cites.map((c) => c.number)).toEqual([
      CR.playOperation.number,
    ]);
  });
});

describe("an operation played from HQ by an ability: what is offered, asked and spent", () => {
  /** The Corp's turn with these cards in HQ and these agendas scored. */
  function board(hq: string[], scored: string[] = []): GameState {
    const s = newGame({ hq });
    scored.forEach((defId, i) =>
      putCard(s, defId, "corp:score", { id: `scored-${i}` }),
    );
    s.corp.credits = 20;
    return s;
  }
  type Kind =
    | "may_play_operation_from_hq"
    | "may_play_nonterminal_operation_from_hq"
    | "may_play_or_install_from_hq";
  function asked(s: GameState, kind: Kind): GameState {
    const r = evalEffect({ state: s, sourceId: s.corp.hand[0]! }, {
      op: "do",
      action: { kind },
    } as Effect);
    expect(r.ok).toBe(true);
    return s;
  }
  const picks = [
    "Choose a card to forfeit as an additional cost (1 of 1).",
    ["Hostile Takeover", "Priority Requisition"],
  ];

  it("Sudden Commandment does not offer a terminal operation (8.6.6)", () => {
    const s = asked(
      board(["stock-buy-back", "hedge-fund"]),
      "may_play_nonterminal_operation_from_hq",
    );
    expect(labels(s).join()).toContain("Hedge Fund");
    expect(labels(s).join()).not.toContain("Stock Buy-Back");
  });

  it("Ghosttongue lowers the price of events only", () => {
    let s = board(["hedge-fund"]);
    putCard(s, "ghosttongue", "runner:installed", { id: "tongue" });
    s = asked(s, "may_play_nonterminal_operation_from_hq");
    s = takeListed(s, optionFor(s, "Play Hedge Fund")).state;
    expect(s.corp.credits).toBe(20 - 5 + 9);
  });

  for (const kind of [
    "may_play_operation_from_hq",
    "may_play_nonterminal_operation_from_hq",
    "may_play_or_install_from_hq",
  ] as const) {
    it(`${kind}: the Corp picks the agenda before anything is paid (CR 1.16.10b)`, () => {
      let s = asked(
        board(
          ["24-7-news-cycle", "hedge-fund"],
          ["hostile-takeover", "priority-requisition"],
        ),
        kind,
      );
      const play = labels(s).find((l) => l.startsWith("Play 24/7"))!;
      s = takeListed(s, optionFor(s, play)).state;
      expect([s.pendingChoice?.prompt, labels(s)]).toEqual(picks);
      expect(s.corp.hand).toContain("24-7-news-cycle-1");
      expect(s.corp.scoreArea).toHaveLength(2);
      s = takeListed(s, optionFor(s, "Hostile Takeover")).state;
      expect(s.corp.scoreArea).toEqual(["scored-1"]);
    });
  }

  it("the Corp is asked to pick between two copies of one agenda", () => {
    let s = asked(
      board(["24-7-news-cycle"], ["hostile-takeover", "hostile-takeover"]),
      "may_play_operation_from_hq",
    );
    s = takeListed(s, optionFor(s, "Play 24/7 News Cycle")).state;
    expect(labels(s)).toEqual(["Hostile Takeover", "Hostile Takeover"]);
  });

  it("another operation offered beside it is played without a pick", () => {
    let s = asked(
      board(
        ["24-7-news-cycle", "hedge-fund"],
        ["hostile-takeover", "priority-requisition"],
      ),
      "may_play_operation_from_hq",
    );
    s = takeListed(s, optionFor(s, "Play Hedge Fund")).state;
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(24);
    expect(s.corp.scoreArea).toHaveLength(2);
  });

  for (const kind of [
    "may_play_operation_from_hq",
    "may_play_nonterminal_operation_from_hq",
  ] as const) {
    it(`${kind}: the operation played is trashed by the Corp (CR 8.6.7g)`, () => {
      const s = asked(board(["hedge-fund"]), kind);
      const played = applyAction(s, optionFor(s, "Play Hedge Fund"));
      if (!played.ok) throw new Error(played.error);
      const done = played.state;
      expect(played.events).toContainEqual(
        expect.objectContaining({
          kind: "trash_card",
          card: "hedge-fund-1",
          by: "corp",
        }),
      );
      expect(done.corp.playArea ?? []).toEqual([]);
    });
  }
});

it("the operation played by the basic action is trashed by the Corp (CR 8.6.7g)", () => {
  const played = applyAction(newGame({ hq: ["hedge-fund"] }), {
    type: "play_operation",
    cardId: "hedge-fund-1",
  });
  if (!played.ok) throw new Error(played.error);
  expect(played.events).toContainEqual(
    expect.objectContaining({
      kind: "trash_card",
      card: "hedge-fund-1",
      by: "corp",
    }),
  );
});

it("Plutus offers the transactions in Archives, and no other operation there (CR 1.2.1)", () => {
  let s = newGame({
    hq: ["plutus", "hedge-fund", "beanstalk-royalties", "celebrity-gift"],
  });
  s = corpInstall(s, "plutus-1", "new");
  // How Plutus was rezzed and these came to be in Archives does not matter.
  s.cards["plutus-1"]!.rezzed = true;
  s.cards["plutus-1"]!.faceup = true;
  const there = ["hedge-fund-1", "beanstalk-royalties-1", "celebrity-gift-1"];
  setZone(s, "corp:archives", there);
  for (const id of there) s.cards[id]!.faceup = true;
  s.corp.credits = 20;
  const result = evalEffect(
    { state: s, sourceId: "plutus-1" },
    { op: "do", action: { kind: "may_play_transaction_from_archives" } },
  );
  expect(result.ok).toBe(true);
  expect(labels(s)).toEqual([
    "Decline",
    "Play Hedge Fund from Archives",
    "Play Beanstalk Royalties from Archives",
  ]);
});

it("New Angeles Sol plays the current it offers for its play cost, as an operation played this turn (CR 1.16.4a, 8.6.7d)", () => {
  // Its trigger never fires in a game yet (filed, area 11), so the ability is
  // resolved on its own.
  const s = newGame({
    hq: ["scarcity-of-resources"],
    corpIdentity: "new-angeles-sol-your-news",
  });
  setZone(s, "corp:hq", ["scarcity-of-resources-1"]);
  const run = (effect: Effect) => {
    s.pendingChoice = null;
    const done = evalEffect({ state: s, sourceId: s.corp.identityId }, effect);
    if (!done.ok) throw new Error(done.error);
  };
  run({ op: "do", action: { kind: "play_current_from_hq_or_archives" } });
  const offered = s.pendingChoice!.options.find((o) =>
    o.label.includes("Scarcity of Resources"),
  );
  const { credits, clicks } = s.corp;
  run(offered!.effect);
  expect(s.corp.credits).toBe(credits - 1);
  expect(s.corp.clicks).toBe(clicks);
  expect(s.corp.hand).toEqual([]);
  expect(s.cards["scarcity-of-resources-1"]!.zone).toBe("corp:play-area");
  expect(s.turn.corpOperationsPlayedThisTurn).toBe(1);
});
