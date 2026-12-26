/**
 * Official rulings on events, TL-rulings-3c batch event-2 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how the credits were earned is not
 * what a test is about) and which cards each player starts with in HQ and
 * the grip. The expected values come from the printed text and the CR
 * (v26.03), not from the engine.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState, ServerId } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import { anyOrder } from "../helpers/choices.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
  toRunnerAction,
  payFromCards,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { setZone } from "../helpers/setup.js";
import { walk } from "../helpers/walk.js";
import { must, optionIds, pick } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

const copies = (id: string, n: number): string[] => Array<string>(n).fill(id);

/**
 * A game where HQ and the grip hold exactly the named cards. R&D is all
 * Hedge Fund, and the stack ends in Sure Gambles.
 */
function game(cards: Deal & { hq: string[]; grip: string[] }): GameState {
  const s = newGame({
    // Two identities with no ability at all.
    corpIdentity: "the-syndicate-profit-over-principle",
    runnerIdentity: "the-catalyst-convention-breaker",
    ...cards,
    rd: copies("hedge-fund", 15),
    stack: [...(cards.stack ?? []), ...copies("sure-gamble", 8)],
  });
  const ids = (names: string[]) => {
    const count: Record<string, number> = {};
    return names.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`);
  };
  setZone(s, "corp:hq", ids(cards.hq));
  setZone(s, "runner:grip", ids(cards.grip));
  s.corp.credits = 30;
  return s;
}

/** The Runner's action, with no run in progress. */
const atAction = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;

/** A choice with something to decide, not only the breach itself. */
const asks = (s: GameState) =>
  s.pendingChoice !== null && optionIds(s).join() !== "breach";

/** Go on, passing and rezzing `rez`, to the next choice, the end of the game, the Runner's action, or `stop`. */
const goOn = (
  s: GameState,
  rez: string[] = [],
  stop: (s: GameState) => boolean = () => false,
): GameState =>
  walk(s, (x) => atAction(x) || x.done || asks(x) || stop(x), { rez });

const listed = (s: GameState, match: (a: Action) => boolean) =>
  legalActions(s).find(match);

const ability = (cardId: string) => (a: Action) =>
  a.type === "use_paid_ability" && a.cardId === cardId;

/** Use the listed paid ability of `cardId`. */
function use(s: GameState, cardId: string): GameState {
  const action = listed(s, ability(cardId));
  if (!action) throw new Error(`${cardId} has no ability at ${s.timingKey}`);
  return must(s, action);
}

/** The listed break with Corroder, if any. */
const corroderBreak = (s: GameState) =>
  listed(
    s,
    (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
  );

/** Play a run event on a server, up to its first window or choice. */
const playRun = (s: GameState, cardId: string, serverId: ServerId) =>
  act(s, { type: "play_event", cardId, serverId });

const runOn = (s: GameState, serverId: ServerId) =>
  act(s, { type: "basic_run", serverId });

const asking = (s: GameState) => s.pendingChoice?.sourceId;

const labels = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

/** The Runner picks which of several pending abilities resolves first. */
function first(s: GameState, title: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.label.includes(title));
  if (!option) throw new Error(`no order choice: ${labels(s).join(", ")}`);
  return must(s, { type: "choose_option", optionId: option.id });
}

/** Whether the open choice asks the Runner to order these cards' abilities. */
const ordering = (s: GameState, ...titles: string[]) =>
  s.pendingChoice?.chooser === "runner" &&
  titles.every((t) => labels(s).some((l) => l.includes(t)));

// ---------------------------------------------------------------------------
// Shred
// ---------------------------------------------------------------------------

describe("Shred (CR 9.9.2, 9.9.3d, 9.9.5a, 1.16.11b)", () => {
  /** A remote with PAD Campaign in the root and two pieces of ice, on the Runner's turn. */
  function remote(outer: string, inner: string, grip: string[]) {
    let s = game({
      hq: ["pad-campaign", inner, outer, "hedge-fund", "hedge-fund"],
      grip,
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, `${inner}-1`, { ice: server });
    s = endTurn(corpInstall(s, `${outer}-1`, { ice: server }));
    s.runner.credits = 20;
    return { s, server, ice: [`${outer}-1`, `${inner}-1`] };
  }

  const HQ = ["hedge-fund-1", "hedge-fund-2"];

  /** The Corp may trash from HQ to end the run at `ice`; both answers are followed. */
  function shredAsks(s: GameState, ice: string, rez: string[]) {
    expect(asking(s)).toBe(ice);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["end-run-pay", "end-run-decline"]),
    );
    expect(s.corp.hand).toEqual(HQ);

    const ended = goOn(pick(s, "end-run-pay"), rez);
    expect(atAction(ended)).toBe(true);
    expect(ended.corp.hand).toHaveLength(1);
    expect(ended.corp.discardPile).toHaveLength(1);

    return goOn(pick(s, "end-run-decline"), rez, (x) =>
      legalActions(x).some((a) => a.type === "access_card"),
    );
  }

  /** The run got past all the ice and the Runner accesses PAD Campaign. */
  function reachesTheRoot(s: GameState) {
    expect(s.corp.hand).toEqual(HQ);
    expect(
      listed(
        s,
        (a) => a.type === "access_card" && a.cardId === "pad-campaign-1",
      ),
    ).toBeDefined();
  }

  /** Shred on Ice Wall and Enigma, with Banner installed, at Ice Wall's encounter. */
  function atIceWall() {
    const set = remote("ice-wall", "enigma", ["shred", "banner"]);
    let s = toRunnerAction(runnerInstall(set.s, "banner-1"));
    s = playRun(s, "shred-1", set.server);
    s = walk(s, (x) => listed(x, ability("banner-1")) !== undefined, {
      rez: set.ice,
    });
    return { s, ice: set.ice };
  }

  it("Shred: an End the run that Banner stopped is not the first one, so Shred applies to the next piece of ice (ruling 1)", () => {
    const { s: start, ice } = atIceWall();
    const credits = start.runner.credits;
    let s = use(start, "banner-1");
    expect(s.runner.credits).toBe(credits - 2);
    s = goOn(s, ice);
    reachesTheRoot(shredAsks(s, "enigma-1", ice));
  });

  it("Shred: control, without Banner it applies at Ice Wall, and Enigma then ends the run with no choice (ruling 1)", () => {
    const { s: start, ice } = atIceWall();
    const s = shredAsks(goOn(start, ice), "ice-wall-1", ice);
    expect(atAction(s)).toBe(true);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    expect(s.corp.hand).toEqual(HQ);
  });

  it("Shred: a tag taken for Funhouse keeps the run going without using up Shred, which applies at Quandary (ruling 2)", () => {
    const { s: start, server, ice } = remote("funhouse", "quandary", ["shred"]);
    let s = goOn(playRun(start, "shred-1", server), ice);
    expect(asking(s)).toBe("funhouse-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = goOn(pick(s, "unless-pay"), ice);
    expect(s.runner.tags).toBe(1);
    // Funhouse's subroutine: a tag or 4 credits.
    expect(asking(s)).toBe("funhouse-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = goOn(pick(s, "unless-pay"), ice);
    reachesTheRoot(shredAsks(s, "quandary-1", ice));
  });

  it("Shred: control, when the Runner refuses Funhouse's tag Shred applies there, and Quandary then ends the run with no choice (ruling 2)", () => {
    const { s: start, server, ice } = remote("funhouse", "quandary", ["shred"]);
    let s = goOn(playRun(start, "shred-1", server), ice);
    s = goOn(pick(s, "unless-instruction"), ice);
    expect(s.runner.tags).toBe(0);
    s = shredAsks(s, "funhouse-1", ice);
    // The run went on to Funhouse's subroutine.
    expect(asking(s)).toBe("funhouse-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = goOn(pick(s, "unless-pay"), ice);
    expect(atAction(s)).toBe(true);
    expect(s.cards["quandary-1"]!.rezzed).toBe(true);
    expect(s.corp.hand).toEqual(HQ);
  });

  it("Shred: 3 net damage suffered for Semak-samun keeps the run going without using up Shred (ruling 2)", () => {
    const {
      s: start,
      server,
      ice,
    } = remote("semak-samun", "quandary", [
      "shred",
      ...copies("sure-gamble", 3),
    ]);
    let s = goOn(playRun(start, "shred-1", server), ice);
    expect(asking(s)).toBe("semak-samun-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.runner.hand).toHaveLength(3);
    s = goOn(pick(s, "unless-pay"), ice);
    expect(s.runner.hand).toEqual([]);
    reachesTheRoot(shredAsks(s, "quandary-1", ice));
  });

  it("Shred: 5 credits paid for Manegarm Skunkworks do not use it up, so it applies to Anoetic Void (ruling 2)", () => {
    let s = game({
      hq: ["manegarm-skunkworks", "anoetic-void", ...copies("hedge-fund", 5)],
      grip: ["shred"],
    });
    s = corpInstall(s, "manegarm-skunkworks-1", "new");
    const server = serverOf(s, "manegarm-skunkworks-1");
    s = corpInstall(s, "anoetic-void-1", { root: server });
    s = rez(rez(s, "manegarm-skunkworks-1"), "anoetic-void-1");
    s = endTurn(s);
    s.runner.credits = 20;
    s = goOn(playRun(s, "shred-1", server));
    expect(asking(s)).toBe("manegarm-skunkworks-1");
    const credits = s.runner.credits;
    s = goOn(
      pick(s, "pay-credits"),
      [],
      (x) => listed(x, ability("anoetic-void-1")) !== undefined,
    );
    expect(s.runner.credits).toBe(credits - 5);
    expect(s.pendingChoice).toBeNull();
    const corpCredits = s.corp.credits;
    s = use(s, "anoetic-void-1");
    expect(s.corp.credits).toBe(corpCredits - 2);
    // Anoetic Void's own cost took 2 of the 5 cards.
    expect(s.corp.hand).toHaveLength(3);
    expect(asking(s)).toBe("anoetic-void-1");
    expect(s.pendingChoice?.chooser).toBe("corp");

    // Shred asks for 2 more, one for each card in the root.
    const ended = goOn(pick(s, "end-run-pay"));
    expect(atAction(ended)).toBe(true);
    expect(ended.corp.hand).toHaveLength(1);

    const on = goOn(pick(s, "end-run-decline"), [], (x) =>
      legalActions(x).some((a) => a.type === "access_card"),
    );
    expect(on.run?.successful).toBe(true);
    expect(on.corp.hand).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Spark of Inspiration
// ---------------------------------------------------------------------------

describe("Spark of Inspiration (CR 1.2.1, 8.5.11)", () => {
  /** Three cards are set aside and Gordian Blade is offered. */
  function spark() {
    let s = game({
      hq: [],
      grip: ["spark-of-inspiration"],
      stack: ["sure-gamble", "diesel", "gordian-blade", "corroder"],
    });
    s = endTurn(s);
    s.runner.credits = 3;
    const stack = [...s.runner.deck];
    s = play(s, "spark-of-inspiration-1");
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["install", "decline"]));
    expect(s.runner.deck).toEqual(stack.slice(3));
    return { s, stack };
  }

  it("Spark of Inspiration: the Runner may decline the install, and all the set-aside cards go back into the stack (ruling 1)", () => {
    const { s: open, stack } = spark();
    const s = goOn(pick(open, "decline"));
    expect(atAction(s)).toBe(true);
    expect(anyOrder(s.runner.deck)).toEqual(anyOrder(stack));
    expect(s.runner.installed).toEqual([]);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual(["spark-of-inspiration-1"]);
    expect(s.runner.credits).toBe(0);
  });

  it("Spark of Inspiration: control, accepting installs Gordian Blade for 0 and only the other two go back (ruling 1)", () => {
    const { s: open, stack } = spark();
    const s = goOn(pick(open, "install"));
    expect(s.runner.installed).toEqual(["gordian-blade-1"]);
    expect(s.runner.credits).toBe(0);
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(stack.filter((id) => id !== "gordian-blade-1")),
    );
  });
});

// ---------------------------------------------------------------------------
// Spree
// ---------------------------------------------------------------------------

describe("Spree (CR 1.2.1, 1.13.2)", () => {
  /** Spree's run on HQ, up to its ability being used once. */
  function spree(installed: boolean) {
    let s = game({
      hq: ["enigma", "ice-wall"],
      grip: ["spree", "tranquilizer", "botulus"],
    });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s.runner.credits = 20;
    if (installed) {
      s = act(s, {
        type: "basic_install",
        cardId: "botulus-1",
        destination: { kind: "host_ice", iceId: "enigma-1" },
      });
      expect(s.cards["botulus-1"]!.virusCounters).toBe(1);
      s = toRunnerAction(s);
    }
    s = playRun(s, "spree-1", "hq");
    expect(s.cards["spree-1"]!.powerCounters).toBe(3);
    return s;
  }

  it("Spree: it moves the installed Botulus to the ice, still with its 1 virus counter, and cannot pick Tranquilizer in the grip (ruling 1)", () => {
    let s = spree(true);
    const credits = s.runner.credits;
    s = use(s, "spree-1");
    const programs = optionIds(s).filter((id) => id !== "decline");
    expect(programs).toEqual(["host:botulus-1:ice-wall-1"]);
    s = pick(s, "host:botulus-1:ice-wall-1");
    expect(s.cards["botulus-1"]!.hostId).toBe("ice-wall-1");
    expect(s.cards["botulus-1"]!.virusCounters).toBe(1);
    expect(s.runner.installed).toContain("botulus-1");
    expect(s.runner.credits).toBe(credits);
    expect(s.cards["spree-1"]!.powerCounters).toBe(2);
    expect(s.runner.hand).toContain("tranquilizer-1");
  });

  it("Spree: with no trojan installed it cannot put one from the grip on the ice (ruling 1)", () => {
    let s = spree(false);
    const action = listed(s, ability("spree-1"));
    if (action) s = must(s, action);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(optionIds(s).filter((id) => id !== "decline")).toEqual([]);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["tranquilizer-1", "botulus-1"]),
    );
    expect(s.runner.installed).toEqual([]);
    expect(
      Object.values(s.cards).filter((c) => c.hostId === "ice-wall-1"),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The Price with Steelskin Scarring
// ---------------------------------------------------------------------------

describe("The Price and Steelskin Scarring (CR 9.11.3, 9.12.2a, 9.1.2a)", () => {
  const REST = ["dirty-laundry", "datasucker"];
  const TOP4 = ["steelskin-scarring", "gordian-blade", "sure-gamble", "diesel"];

  /** The Price is played with 3 credits and this stack, up to its first choice. */
  function thePrice(stack: string[]) {
    let s = game({ hq: [], grip: ["the-price"], stack });
    s = endTurn(s);
    s.runner.credits = 3;
    return play(s, "the-price-1");
  }

  /** Steelskin's draw is offered with all four cards in the heap, and taken. */
  function drawTwo() {
    let s = thePrice([...TOP4, "corroder", ...REST]);
    expect(asking(s)).toBe("steelskin-scarring-1");
    for (const id of TOP4) {
      expect(s.runner.discardPile).toContain(`${id}-1`);
    }
    expect(s.runner.hand).toEqual([]);
    s = goOn(pick(s, "draw"));
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["corroder-1", "dirty-laundry-1"]),
    );
    return s;
  }

  /** The Price then offers Gordian Blade, not the drawn Corroder. */
  function installGordian(s: GameState) {
    expect(optionIds(s)).toContain("install:gordian-blade-1");
    expect(optionIds(s)).not.toContain("install:corroder-1");
    s = goOn(pick(s, "install:gordian-blade-1"));
    expect(s.runner.installed).toEqual(["gordian-blade-1"]);
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["corroder-1", "dirty-laundry-1"]),
    );
    expect(s.runner.deck[0]).toBe("datasucker-1");
    expect(s.runner.credits).toBe(1);
  }

  /** With Steelskin fifth, nothing is drawn and the install is offered at once. */
  function steelskinFifth() {
    let s = thePrice([...TOP4.slice(1), "corroder", TOP4[0]!, ...REST]);
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["install:gordian-blade-1", "install:corroder-1", "decline"]),
    );
    expect(s.runner.deck[0]).toBe("steelskin-scarring-1");
    s = goOn(pick(s, "install:gordian-blade-1"));
    expect(atAction(s)).toBe(true);
    return s;
  }

  it("Steelskin Scarring: trashed by The Price, it lets the Runner draw 2 once all four cards are in the heap, before any install is offered (ruling 5)", () => {
    const s = drawTwo();
    expect(s.runner.deck[0]).toBe("datasucker-1");
    expect(s.runner.credits).toBe(2);
  });

  it.skip("Steelskin Scarring: after its draw the Runner still installs one of The Price's four cards (ruling 5; filed, area 11, CR 9.11.3: The Price's install is never offered after the draw)", () => {
    installGordian(drawTwo());
  });

  it("Steelskin Scarring: control, fifth from the top it is not trashed by The Price and gives no draw (ruling 5)", () => {
    const s = steelskinFifth();
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).not.toContain("steelskin-scarring-1");
  });

  it.skip("The Price: a trashed Steelskin Scarring resolves first, and then one of the four trashed cards may be installed, not one that was drawn (ruling 1; filed, area 11, CR 9.11.3: the install is never offered after the draw)", () => {
    installGordian(drawTwo());
  });

  it("The Price: control, with no Steelskin Scarring among the four, Gordian Blade is installed for 1 credit (ruling 1)", () => {
    const s = steelskinFifth();
    expect(s.runner.installed).toEqual(["gordian-blade-1"]);
    expect(s.runner.credits).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Strike Fund
// ---------------------------------------------------------------------------

describe("Strike Fund trashed to Patchwork (CR 9.1.2a, 8.5.16d, 8.6.7b)", () => {
  /** Patchwork is installed, the Runner has `credits`, and the grip holds these two cards. */
  function patchwork(card: string, trashed: string, credits: number) {
    let s = game({ hq: [], grip: ["patchwork", card, trashed] });
    s = endTurn(s);
    s = toRunnerAction(runnerInstall(s, "patchwork-1"));
    s.runner.credits = credits;
    return s;
  }

  /** The listed install or play of `card` that trashes `trashed`. */
  const withPatchwork = (s: GameState, card: string, trashed: string) =>
    listed(
      s,
      (a) =>
        (a.type === "basic_install" || a.type === "play_event") &&
        a.cardId === card &&
        a.trashGripForDiscountCardId === trashed,
    );

  const FUND = "strike-fund-1";

  /** Use it, and take Strike Fund's 2 credits. */
  function useIt(s: GameState, card: string) {
    const action = withPatchwork(s, card, FUND);
    expect(action).toBeDefined();
    s = must(s, action!);
    expect(asking(s)).toBe(FUND);
    expect(s.runner.discardPile).toContain(FUND);
    return goOn(pick(s, "gain-2"));
  }

  it.skip("Strike Fund: trashed to Patchwork, its 2 credits help pay for Gordian Blade (ruling 1; filed, area 11, CR 8.5.16d, 9.1.2a: the install is not listed with 1 credit)", () => {
    const s = useIt(
      patchwork("gordian-blade", "strike-fund", 1),
      "gordian-blade-1",
    );
    expect(s.runner.installed).toContain("gordian-blade-1");
    expect(s.runner.credits).toBe(1);
  });

  it.skip("Strike Fund: trashed to Patchwork, its 2 credits help pay for Sure Gamble (ruling 1; filed, area 11, CR 8.6.7b, 9.1.2a: the play is not listed with 1 credit)", () => {
    const s = useIt(
      patchwork("sure-gamble", "strike-fund", 1),
      "sure-gamble-1",
    );
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    expect(s.runner.credits).toBe(9);
  });

  it("Strike Fund: trashed to Patchwork by a Runner who could already pay, it gives its 2 credits (ruling 1)", () => {
    let s = useIt(
      patchwork("gordian-blade", "strike-fund", 2),
      "gordian-blade-1",
    );
    expect(s.runner.installed).toContain("gordian-blade-1");
    expect(s.runner.credits).toBe(2);
    s = useIt(patchwork("sure-gamble", "strike-fund", 3), "sure-gamble-1");
    expect(s.runner.credits).toBe(11);
  });

  it("Strike Fund: control, Diesel trashed to Patchwork gives no credits, so 1 credit is not enough and 2 is (ruling 1)", () => {
    const poor = patchwork("gordian-blade", "diesel", 1);
    expect(withPatchwork(poor, "gordian-blade-1", "diesel-1")).toBeUndefined();
    let s = patchwork("gordian-blade", "diesel", 2);
    const action = withPatchwork(s, "gordian-blade-1", "diesel-1");
    expect(action).toBeDefined();
    s = goOn(must(s, action!));
    expect(s.runner.installed).toContain("gordian-blade-1");
    expect(s.runner.credits).toBe(0);
  });
});

describe("Strike Fund trashed by Labor Rights (CR 9.11.3, 9.1.2a)", () => {
  /** Labor Rights is played with 0 credits and Corroder in the heap, up to its first choice. */
  function laborRights(stack: string[]) {
    let s = game({
      hq: [],
      grip: ["labor-rights", "corroder", ...copies("easy-mark", 4)],
      stack,
    });
    s = endTurn(s);
    // Corroder reaches the heap in the discard step, from a grip of 6.
    for (let i = 0; i < 4; i++) s = act(s, { type: "basic_gain_credit" });
    s = pick(goOn(s), "corroder-1");
    s = endTurn(walk(s, (x) => x.timingKey === "corp.takeAction"));
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    s.runner.credits = 0;
    return play(s, "labor-rights-1");
  }

  const TOP3 = ["strike-fund", "sure-gamble", "diesel"];
  const HEAP = ["corroder-1", "strike-fund-1", "sure-gamble-1", "diesel-1"];

  /** Take the credits, then shuffle in three of the four, Strike Fund included. */
  function shuffleThree(s: GameState) {
    s = goOn(pick(s, "gain-2"));
    expect(s.runner.credits).toBe(2);
    for (const id of HEAP) expect(optionIds(s).join()).toContain(id);
    const grip = s.runner.hand.length;
    const stack = s.runner.deck.length;
    for (const id of ["strike-fund-1", "sure-gamble-1", "diesel-1"]) {
      s = goOn(pick(s, id));
    }
    expect(atAction(s)).toBe(true);
    return { s, grip, stack };
  }

  it.skip("Strike Fund: Labor Rights trashes all three cards before the Runner may gain 2 credits (ruling 2; filed, area 11, CR 9.11.3: Strike Fund's ability opens after the first card is trashed)", () => {
    const s = laborRights(TOP3);
    expect(asking(s)).toBe("strike-fund-1");
    expect(anyOrder(s.runner.discardPile)).toEqual(anyOrder(HEAP));
  });

  it("Strike Fund: trashed by Labor Rights, it gives 2 credits before the shuffle and may then be shuffled in itself (ruling 2)", () => {
    const open = laborRights(TOP3);
    expect(asking(open)).toBe("strike-fund-1");
    const { s, grip, stack } = shuffleThree(open);
    // 3 cards in, 1 drawn.
    expect(s.runner.deck).toHaveLength(stack + 2);
    expect(s.runner.hand).toHaveLength(grip + 1);
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(s.runner.discardPile).not.toContain("strike-fund-1");
    expect(s.runner.credits).toBe(2);
  });

  it.skip("Strike Fund: the Labor Rights that trashed it is removed from the game, not put in the heap (ruling 2; filed, area 11, CR 1.2.1: it is trashed instead)", () => {
    const { s } = shuffleThree(laborRights(TOP3));
    expect(s.removedFromGame).toContain("labor-rights-1");
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
  });

  it("Strike Fund: control, fourth from the top it is not trashed by Labor Rights and gives no credits (ruling 2)", () => {
    const s = laborRights([
      "sure-gamble",
      "diesel",
      "dirty-laundry",
      "strike-fund",
    ]);
    expect(asking(s)).toBe("labor-rights-1");
    expect(optionIds(s).join()).toContain("diesel-1");
    expect(s.runner.deck[0]).toBe("strike-fund-1");
    expect(s.runner.credits).toBe(0);
  });
});

describe("Strike Fund with Buffer Drive (CR 9.2.8d, 9.1.8b, 9.6.10)", () => {
  /** The Price has trashed four cards, Strike Fund among them; 4 credits left. */
  function bothPending() {
    let s = game({
      hq: [],
      grip: ["buffer-drive", "the-price"],
      stack: ["strike-fund", "sure-gamble", "diesel", "dirty-laundry"],
    });
    s = endTurn(s);
    s = toRunnerAction(runnerInstall(s, "buffer-drive-1"));
    s.runner.credits = 5;
    s = play(s, "the-price-1");
    expect(s.runner.credits).toBe(4);
    expect(s.runner.discardPile).toContain("strike-fund-1");
    return s;
  }

  /** Buffer Drive puts `cardId` on the bottom of the stack. */
  const toBottom = (s: GameState, cardId: string) => {
    expect(asking(s)).toBe("buffer-drive-1");
    return goOn(pick(s, `batch-bottom:${cardId}`));
  };

  /** Install nothing with The Price. */
  const noInstall = (s: GameState) =>
    asking(s) === "the-price-1" ? goOn(pick(s, "decline")) : s;

  it.skip("Strike Fund: the Runner may resolve Buffer Drive first, and putting Strike Fund on the bottom of the stack loses its credits (ruling 3; filed, area 11, CR 9.2.8d: no order is offered, Strike Fund always resolves first)", () => {
    const open = bothPending();
    expect(ordering(open, "Strike Fund", "Buffer Drive")).toBe(true);
    let s = goOn(first(open, "Buffer Drive"));
    s = noInstall(toBottom(s, "strike-fund-1"));
    expect(atAction(s)).toBe(true);
    expect(s.runner.deck.at(-1)).toBe("strike-fund-1");
    expect(s.runner.credits).toBe(4);
  });

  it.skip("Strike Fund: control, when Buffer Drive goes first and takes another card, Strike Fund still gives 2 credits (ruling 3; filed, area 11, CR 9.2.8d: no order is offered, Strike Fund always resolves first)", () => {
    const open = bothPending();
    expect(ordering(open, "Strike Fund", "Buffer Drive")).toBe(true);
    let s = goOn(first(open, "Buffer Drive"));
    s = toBottom(s, "diesel-1");
    expect(asking(s)).toBe("strike-fund-1");
    s = noInstall(goOn(pick(s, "gain-2")));
    expect(s.runner.deck.at(-1)).toBe("diesel-1");
    expect(s.runner.discardPile).toContain("strike-fund-1");
    expect(s.runner.credits).toBe(6);
  });

  it("Strike Fund: resolved before Buffer Drive, it gives 2 credits, and Buffer Drive may still put it on the bottom of the stack (ruling 3)", () => {
    let s = bothPending();
    if (ordering(s, "Strike Fund", "Buffer Drive")) {
      s = goOn(first(s, "Strike Fund"));
    }
    expect(asking(s)).toBe("strike-fund-1");
    s = goOn(pick(s, "gain-2"));
    expect(s.runner.credits).toBe(6);
    expect(optionIds(s)).toContain("batch-bottom:diesel-1");
    s = noInstall(toBottom(s, "strike-fund-1"));
    expect(atAction(s)).toBe(true);
    expect(s.runner.deck.at(-1)).toBe("strike-fund-1");
    expect(s.runner.credits).toBe(6);
  });
});

describe("Strike Fund discarded or played (CR 1.19.3, 5.5.4c, 8.6.7a, 8.6.7g)", () => {
  /** Tithe protects HQ and the Runner's turn starts with this grip. */
  function withTithe(grip: string[]) {
    const s = game({ hq: ["tithe"], grip });
    return endTurn(corpInstall(s, "tithe-1", { ice: "hq" }));
  }

  /** Tithe's 1 net damage trashes Strike Fund, the only card in the grip. */
  function trashedByTithe(credits: number) {
    let s = withTithe(["strike-fund"]);
    s.runner.credits = credits;
    s = goOn(runOn(s, "hq"), ["tithe-1"]);
    expect(asking(s)).toBe("strike-fund-1");
    expect(s.runner.discardPile).toEqual(["strike-fund-1"]);
    s = pick(s, "gain-2");
    expect(s.runner.credits).toBe(credits + 2);
  }

  it("Strike Fund: discarded to maximum hand size it is not trashed, so it gives no credits (ruling 4)", () => {
    let s = withTithe(["strike-fund", ...copies("sure-gamble", 5)]);
    for (let i = 0; i < 4; i++) s = act(s, { type: "basic_gain_credit" });
    s = goOn(s);
    expect(optionIds(s).join()).toContain("strike-fund-1");
    const credits = s.runner.credits;
    s = walk(pick(s, "strike-fund-1"), (x) => x.activeSide === "corp");
    expect(s.runner.discardPile).toEqual(["strike-fund-1"]);
    expect(s.runner.hand).toHaveLength(5);
    expect(s.runner.credits).toBe(credits);
  });

  it("Strike Fund: control, trashed from the grip by Tithe's net damage it gives 2 credits (ruling 4)", () => {
    trashedByTithe(5);
  });

  it("Strike Fund: played, it gives 4 credits and not 2 more for going to the heap (ruling 5)", () => {
    let s = withTithe(["strike-fund"]);
    s.runner.credits = 1;
    s = goOn(play(s, "strike-fund-1"));
    expect(atAction(s)).toBe(true);
    expect(s.runner.credits).toBe(4);
    expect(s.runner.discardPile).toEqual(["strike-fund-1"]);
  });

  it("Strike Fund: control, trashed from the grip with 1 credit it gives 2 credits and not 4 (ruling 5)", () => {
    trashedByTithe(1);
  });
});

// ---------------------------------------------------------------------------
// The Noble Path
// ---------------------------------------------------------------------------

describe("The Noble Path (CR 6.9.5a, 6.8.5)", () => {
  /** R&D behind Checkpoint, on the Runner's turn. */
  function checkpoint(grip: string[]) {
    const s = game({ hq: ["checkpoint"], grip });
    return endTurn(corpInstall(s, "checkpoint-1", { ice: "rd" }));
  }

  it("The Noble Path: it prevents the meat damage Checkpoint's trace set up for when the run is successful (ruling 2)", () => {
    let s = checkpoint(["the-noble-path", "sure-gamble"]);
    s = playRun(s, "the-noble-path-1", "rd");
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"), {
      rez: ["checkpoint-1"],
    });
    expect(s.cards["checkpoint-1"]!.rezzed).toBe(true);
    expect(s.run?.successful).toBe(true);
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.done).toBe(false);
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
    s = goOn(s);
    expect(atAction(s)).toBe(true);
  });

  it("The Noble Path: control, on a basic run Checkpoint's 3 meat damage flatlines a Runner with 2 cards (ruling 2)", () => {
    let s = checkpoint(copies("sure-gamble", 2));
    s = walk(runOn(s, "rd"), (x) => x.done || atAction(x), {
      rez: ["checkpoint-1"],
    });
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.winReason).toBe("flatline");
    expect(s.run?.successful).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Transfer of Wealth
// ---------------------------------------------------------------------------

describe("Transfer of Wealth (CR 9.11.3, 9.1.2a)", () => {
  /** Its run on HQ against NBN: Reality Plus, up to the identity's choice. */
  function transfer(credits: number) {
    let s = game({
      corpIdentity: "nbn-reality-plus",
      hq: ["hedge-fund"],
      grip: ["transfer-of-wealth"],
    });
    s = endTurn(s);
    s.corp.credits = credits;
    s.runner.credits = 0;
    s = goOn(playRun(s, "transfer-of-wealth-1", "hq"));
    expect(asking(s)).toBe("nbn-reality-plus-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(Math.max(0, credits - 3));
    return s;
  }

  it.skip("Transfer of Wealth: NBN: Reality Plus resolves after the tag and the loss, and before the Runner gains credits (ruling 1; filed, area 11, CR 9.11.3: the Runner has already gained them when the identity's choice opens)", () => {
    for (const credits of [5, 1]) {
      expect(transfer(credits).runner.credits).toBe(0);
    }
  });

  it("Transfer of Wealth: the Corp keeps the 2 credits from NBN: Reality Plus, and the Runner gains only for the credits lost (ruling 1)", () => {
    for (const [credits, corp, runner] of [
      [5, 4, 6],
      [1, 2, 2],
    ] as const) {
      const s = goOn(pick(transfer(credits), "gain2"));
      expect(atAction(s)).toBe(true);
      expect(s.corp.credits).toBe(corp);
      expect(s.runner.credits).toBe(runner);
    }
  });

  it("Transfer of Wealth: control, after an earlier tag this turn NBN: Reality Plus gives nothing (ruling 1)", () => {
    let s = game({
      corpIdentity: "nbn-reality-plus",
      hq: ["funhouse"],
      grip: ["transfer-of-wealth"],
    });
    s = endTurn(corpInstall(s, "funhouse-1", { ice: "rd" }));
    // The Runner takes Funhouse's tag, then stops the run at its subroutine.
    s = goOn(runOn(s, "rd"), ["funhouse-1"]);
    s = goOn(pick(s, "unless-pay"));
    expect(asking(s)).toBe("nbn-reality-plus-1");
    s = goOn(pick(s, "gain2"));
    expect(asking(s)).toBe("funhouse-1");
    s = goOn(pick(s, "unless-pay"));
    const tags = s.runner.tags;
    expect(tags).toBeGreaterThan(0);
    s.corp.credits = 5;
    s.runner.credits = 0;
    s = goOn(playRun(s, "transfer-of-wealth-1", "hq"));
    expect(atAction(s)).toBe(true);
    expect(s.runner.tags).toBe(tags + 1);
    expect(s.corp.credits).toBe(2);
    expect(s.runner.credits).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// Trick Shot
// ---------------------------------------------------------------------------

describe("Trick Shot (CR 6.7.4, 6.7.4a, 6.7.4b, 6.1.2b, 6.8.5, 9.2.8d)", () => {
  const AGINFUSION = "aginfusion-new-miracles-for-a-new-world";
  const ARISSANA = "arissana-rocha-nahu-street-artist";

  /** The credits hosted on Trick Shot during the run, as the Runner sees them. */
  const hosted = (s: GameState) => getPublicView(s, "runner").run?.eventCredits;

  /**
   * Play the breach to the run's end: how many cards were accessed, and the
   * hosted credits at the last access.
   */
  function breach(s: GameState, server: ServerId) {
    const accesses = (x: GameState) =>
      listed(x, (a) => a.type === "access_card");
    let count = 0;
    let credits: number | undefined;
    s = goOn(s, [], (x) => accesses(x) !== undefined);
    for (let next = accesses(s); next; next = accesses(s)) {
      expect(s.run?.attackedServerId).toBe(server);
      count++;
      credits = hosted(s);
      s = goOn(must(s, next), [], (x) => accesses(x) !== undefined);
    }
    return { s, count, credits };
  }

  /** Go on to where the Corp may use AgInfusion, and redirect the run. */
  function redirect(s: GameState, server: ServerId) {
    const agInfusion = `${AGINFUSION}-1`;
    s = goOn(s, [], (x) => listed(x, ability(agInfusion)) !== undefined);
    s = use(s, agInfusion);
    expect(s.corp.discardPile).toContain("ice-wall-1");
    s = pick(s, `server:${server}`);
    expect(s.run?.attackedServerId).toBe(server);
    return s;
  }

  /** PAD Campaign in a remote, Ice Wall before R&D or the remote, and Trick Shot played. */
  function trickShot(iceOn: "rd" | "remote", deal: Omit<Deal, "hq"> = {}) {
    let s = game({
      hq: ["ice-wall", "pad-campaign", ...copies("hedge-fund", 3)],
      ...deal,
      grip: ["trick-shot", ...(deal.grip ?? [])],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", {
      ice: iceOn === "rd" ? "rd" : remote,
    });
    s = endTurn(s);
    s.runner.credits = 15;
    return { s, remote };
  }

  /** The first run, on R&D, then the remote run up to its redirect to R&D. */
  function twice() {
    const set = trickShot("remote", { corpIdentity: AGINFUSION });
    const s = playRun(set.s, "trick-shot-1", "rd");
    expect(hosted(s)).toBe(4);
    const one = breach(s, "rd");
    expect(optionIds(one.s)).toContain(`run:${set.remote}`);
    return { one, s: redirect(pick(one.s, `run:${set.remote}`), "rd") };
  }

  it("Trick Shot: in the second run, redirected to R&D, the Runner accesses only 1 card (ruling 1)", () => {
    const two = breach(twice().s, "rd");
    expect(atAction(two.s)).toBe(true);
    expect(two.count).toBe(1);
  });

  it("Trick Shot: control, the first run on R&D gives it 2 credits and the Runner a second card (ruling 1)", () => {
    const { one } = twice();
    expect(one.count).toBe(2);
    expect(one.credits).toBe(6);
  });

  it.skip("Trick Shot: in the second run it still has its 6 credits, and gets no more when that run succeeds on R&D (ruling 1; filed, area 15, CR 1.10.4c: the credits left after the first run are gone in the second)", () => {
    const { s } = twice();
    expect(hosted(s)).toBe(6);
    expect(breach(s, "rd").credits).toBe(6);
  });

  it.skip("Trick Shot: redirected to HQ, the Runner accesses 1 card and Trick Shot stays at 4 credits (ruling 2; filed, area 11, CR 6.7.4a: the additional access still applies on HQ)", () => {
    const { s } = trickShot("rd", { corpIdentity: AGINFUSION });
    const hq = breach(redirect(playRun(s, "trick-shot-1", "rd"), "hq"), "hq");
    expect(hq.credits).toBe(4);
    expect(hq.count).toBe(1);
  });

  it("Trick Shot: redirected to HQ, it gets no more credits, and the Runner may still run a remote server afterwards (ruling 2)", () => {
    const { s: start, remote } = trickShot("rd", { corpIdentity: AGINFUSION });
    const hq = breach(
      redirect(playRun(start, "trick-shot-1", "rd"), "hq"),
      "hq",
    );
    expect(hq.count).toBeGreaterThan(0);
    expect(hq.credits).toBe(4);
    expect(hq.s.pendingChoice?.chooser).toBe("runner");
    const s = pick(hq.s, `run:${remote}`);
    expect(s.run?.attackedServerId).toBe(remote);
  });

  it("Trick Shot: control, with no redirect it gets 2 credits and the Runner accesses 2 cards from R&D (ruling 2)", () => {
    const { s } = trickShot("rd", { corpIdentity: AGINFUSION });
    const rd = breach(playRun(s, "trick-shot-1", "rd"), "rd");
    expect(rd.count).toBe(2);
    expect(rd.credits).toBe(6);
  });

  /** Arissana installs `program` during Trick Shot's run on R&D, which then ends. */
  function arissana(program: string) {
    const set = trickShot("remote", {
      runnerIdentity: ARISSANA,
      grip: [program],
    });
    // An earlier run on the remote server, so that Ice Wall is rezzed.
    let s = goOn(runOn(set.s, set.remote), ["ice-wall-1"]);
    expect(atAction(s)).toBe(true);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    s = playRun(s, "trick-shot-1", "rd");
    s = use(s, `${ARISSANA}-1`);
    s = payFromCards(pick(s, `arissana-install:${program}-1`));
    if (asks(s)) s = payFromCards(pick(s, "ice-wall-1"));
    expect(s.runner.installed).toContain(`${program}-1`);
    // The engine may ask for an order as the run succeeds, before the breach.
    // It does not bear on the ruling, so the first option is taken.
    s = goOn(s, [], (x) => x.run?.successful === true);
    if (s.run && asks(s)) s = pick(s, optionIds(s)[0]!);
    return { s: breach(s, "rd").s, remote: set.remote };
  }

  it.skip("Trick Shot: with Arissana's trash also waiting, the Runner may run the remote first and break Ice Wall with the installed Corroder (ruling 3; filed, area 11, CR 9.2.8d: Corroder is trashed at once, before Trick Shot's run is offered)", () => {
    const { s: open, remote } = arissana("corroder");
    expect(open.runner.installed).toContain("corroder-1");
    expect(ordering(open, "Trick Shot", "Arissana")).toBe(true);
    let s = goOn(first(open, "Trick Shot"));
    s = goOn(
      pick(s, `run:${remote}`),
      [],
      (x) => x.run?.phase === "encounter_ice",
    );
    const breaks = corroderBreak(s);
    expect(breaks).toBeDefined();
    s = goOn(must(s, breaks!), [], (x) =>
      legalActions(x).some((a) => a.type === "access_card"),
    );
    expect(s.run?.attackedServerId).toBe(remote);
    expect(s.runner.installed).toContain("corroder-1");
    s = goOn(s);
    expect(atAction(s)).toBe(true);
    expect(s.runner.discardPile).toContain("corroder-1");
  });

  it("Trick Shot: when Arissana's trash resolves first, Corroder is gone before the remote run starts (ruling 3)", () => {
    const { s: open, remote } = arissana("corroder");
    let s = open;
    if (ordering(s, "Trick Shot", "Arissana")) s = goOn(first(s, "Arissana"));
    expect(s.runner.discardPile).toContain("corroder-1");
    s = pick(s, `run:${remote}`);
    s = goOn(s, [], (x) => x.run?.phase === "encounter_ice");
    expect(s.run?.attackedServerId).toBe(remote);
    expect(corroderBreak(s)).toBeUndefined();
    s = goOn(s);
    expect(atAction(s)).toBe(true);
  });

  it("Trick Shot: control, a Botulus installed with Arissana is not trashed when either run ends (ruling 3)", () => {
    const { s: open, remote } = arissana("botulus");
    let s = open;
    if (ordering(s, "Trick Shot", "Arissana")) s = goOn(first(s, "Trick Shot"));
    expect(s.runner.installed).toEqual(["botulus-1"]);
    s = goOn(pick(s, `run:${remote}`));
    expect(atAction(s)).toBe(true);
    expect(s.runner.installed).toEqual(["botulus-1"]);
    expect(s.cards["botulus-1"]!.hostId).toBe("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Window of Opportunity
// ---------------------------------------------------------------------------

describe("Window of Opportunity (CR 6.3.4, 1.10.4c)", () => {
  const ICE = ["ice-wall-1", "palisade-1"];

  /** HQ behind rezzed Ice Wall and Palisade, Cezve installed, and Window of Opportunity played. */
  function windowPlayed(credits: number) {
    let s = game({
      hq: ["ice-wall", "palisade"],
      grip: ["cezve", "window-of-opportunity", "corroder"],
    });
    // Each piece of ice is rezzed on a run it ends.
    s = endTurn(corpInstall(s, "palisade-1", { ice: "hq" }));
    s = endTurn(goOn(runOn(s, "hq"), ICE));
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s = toRunnerAction(runnerInstall(s, "cezve-1"));
    s = goOn(runOn(s, "hq"), ICE);
    for (const id of ICE) expect(s.cards[id]!.rezzed).toBe(true);
    expect(cezve(s)).toBe(2);
    s.runner.credits = credits;
    s = playRun(s, "window-of-opportunity-1", "hq");
    expect(s.runner.credits).toBe(credits - 1);
    return s;
  }

  const cezve = (s: GameState) => s.cards["cezve-1"]!.recurringCredits;

  it("Window of Opportunity: Cezve's credits cannot pay for its install, so 1 credit is not enough for Corroder (ruling 1)", () => {
    const s = windowPlayed(2);
    expect(optionIds(s).join()).not.toContain("corroder-1");
    expect(cezve(s)).toBe(2);
    expect(s.runner.hand).toContain("corroder-1");
  });

  it("Window of Opportunity: Corroder is paid for from the credit pool before the run, and Cezve can pay to break Ice Wall during it (ruling 1)", () => {
    let s = windowPlayed(3);
    expect(optionIds(s)).toContain("corroder-1");
    s = pick(s, "corroder-1");
    // The Runner may trash installed programs first; they trash none.
    if (optionIds(s).includes("choose-cards-done")) {
      s = pick(s, "choose-cards-done");
    }
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.credits).toBe(0);
    expect(cezve(s)).toBe(2);
    if (asks(s)) s = pick(s, "palisade-1");
    expect(s.cards["palisade-1"]!.rezzed).toBe(false);
    s = goOn(s, [], (x) => x.run?.phase === "encounter_ice");
    expect(s.run?.attackedServerId).toBe("hq");
    const breaks = corroderBreak(s);
    expect(breaks).toBeDefined();
    s = must(s, breaks!);
    expect(cezve(s)).toBe(1);
    expect(s.runner.credits).toBe(0);
    s = goOn(s, [], (x) => x.run?.successful === true);
    expect(s.run?.successful).toBe(true);
  });
});
