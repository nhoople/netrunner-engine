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
  corpInstall,
  endTurn,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

/**
 * Cards one effect trashes from the grip, the stack or the rig: whether they
 * are trashed together (CR 9.12.2a), who trashed them, and what a facedown
 * installed card counts as (CR 8.1.4a). Observers:
 *
 * Skorpios Defense Systems: "Whenever 1 or more Runner cards would be
 * trashed (from any location), set those cards aside instead of adding them
 * to the heap. ... You may remove 1 of them from the game. ... Ignore this
 * ability if you have already removed a card from the game with it this
 * turn."
 * Reaver: "The first time you trash an installed card each turn, draw 1
 * card."
 */

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FILL = ["runner-fill-1", "runner-fill-2", "runner-fill-3"];

interface Board {
  /** Ice installed from HQ on turn 1, outermost last. */
  ice?: ReadonlyArray<readonly [string, ServerId]>;
  /** Runner cards installed from the grip on turn 1. */
  rig?: readonly string[];
}

/** The Runner's first action with `ice` and `rig` installed by their actions. */
function board(deal: Deal, { ice = [], rig = [] }: Board = {}): GameState {
  let s = newGame(deal);
  // Pools only: how the credits and clicks were gained is not under test.
  s.corp.credits = 50;
  s.corp.clicks = 5;
  for (const [id, server] of ice) {
    s = corpInstall(toCorpAction(s), id, { ice: server });
  }
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 30;
  s.runner.clicks = 8;
  for (const id of rig) s = toRunnerAction(runnerInstall(s, id));
  s.runner.credits = 30;
  return s;
}

const ids = (s: GameState) =>
  anyOrder((s.pendingChoice?.options ?? []).map((o) => o.id));
const asks = (s: GameState) => ids(s).some((id) => id !== "breach");
const atAction = (s: GameState) =>
  !s.run && !s.pendingChoice && s.timingKey.endsWith(".takeAction");

/** Play on passively to the next card's choice or the next action. */
const onward = (s: GameState, rez: readonly string[] = []) =>
  walk(s, (x) => asks(x) || atAction(x), { rez });

const run = (s: GameState, serverId: ServerId, rez: readonly string[] = []) =>
  onward(step(s, { type: "basic_run", serverId }), rez);

const choose = (s: GameState, optionId: string, rez: readonly string[] = []) =>
  onward(step(s, { type: "choose_option", optionId }), rez);

/** Who is asked, by which card. */
const asked = (s: GameState) => [
  s.pendingChoice?.chooser,
  s.pendingChoice?.sourceId,
];

/** Every Runner card's place: the stack in its order, the others as sets. */
const places = (s: GameState) => ({
  grip: anyOrder(s.runner.hand),
  stack: [...s.runner.deck],
  heap: anyOrder(s.runner.discardPile),
  rig: anyOrder(s.runner.installed),
  removed: anyOrder(
    Object.values(s.cards)
      .filter(
        (c) =>
          c.side === "runner" &&
          c.type !== "identity" &&
          c.zone === "removed-from-game",
      )
      .map((c) => c.id),
  ),
});

const SKORPIOS = "skorpios-defense-systems-persuasive-power";

const ability = (s: GameState, cardId: string): Action => {
  const found = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (!found) throw new Error(`no ability of ${cardId} is legal`);
  return found;
};
const use = (s: GameState, cardId: string) =>
  onward(step(s, ability(s, cardId)));

/** Answer the Runner's choices in turn, stopping when the Corp is asked. */
const picks = (s: GameState, ...options: string[]) => {
  for (const id of options) {
    if (s.pendingChoice?.chooser !== "runner") break;
    s = choose(s, id);
  }
  return s;
};

/** Skorpios asks the Corp about exactly these cards, all at once. */
function expectOffer(s: GameState, ...cards: string[]) {
  expect(asked(s)).toEqual(["corp", `${SKORPIOS}-1`]);
  expect(ids(s)).toEqual(
    anyOrder(["skorpios-heap", ...cards.map((id) => `skorpios-rfg:${id}`)]),
  );
}

/** Offered together; one removed, the rest in the heap, not asked again. */
function expectOneRemoved(s: GameState, ...cards: string[]) {
  expectOffer(s, ...cards);
  const [gone, ...rest] = cards;
  s = choose(s, `skorpios-rfg:${gone}`);
  expect(s.pendingChoice?.chooser).not.toBe("corp");
  expect(places(s).removed).toEqual([gone]);
  for (const id of rest) expect(s.runner.discardPile).toContain(id);
  return s;
}

describe("Skorpios Defense Systems: cards one effect trashes together are one event, and the Corp may remove any one of them", () => {
  const GRIP = ["corroder-1", "clot-1", "runner-program-1"];

  it.skip("Capstone: the 2 cards trashed from the grip (filed, area 11, CR 9.12.2a, 1.15.2)", () => {
    const start = board(
      { corpIdentity: SKORPIOS, grip: ["capstone", "corroder", "clot"] },
      { rig: ["capstone-1"] },
    );
    const s = picks(
      use(start, "capstone-1"),
      "choose-card:corroder-1",
      "choose-card:clot-1",
      "choose-cards-done",
    );
    expectOneRemoved(s, "corroder-1", "clot-1");
  });

  it.skip("Freelance Coding Contract: the 3 programs trashed, before any credit is gained (filed, area 11, CR 9.12.2a, 9.12.2c)", () => {
    const start = board({
      corpIdentity: SKORPIOS,
      grip: ["freelance-coding-contract", "corroder", "clot"],
    });
    let s = picks(
      onward(play(start, "freelance-coding-contract-1")),
      ...GRIP.map((id) => `trash-grip:${id}`),
      "done",
    );
    s = expectOneRemoved(s, ...GRIP);
    expect(s.runner.credits).toBe(start.runner.credits + 6);
  });

  it.skip("Severnius Stim Implant: the 2 cards trashed from the grip (filed, area 11, CR 9.12.2a, 1.15.2)", () => {
    const start = board(
      {
        corpIdentity: SKORPIOS,
        grip: ["severnius-stim-implant", "corroder", "clot"],
      },
      { rig: ["severnius-stim-implant-1"] },
    );
    const s = picks(
      use(start, "severnius-stim-implant-1"),
      "trash-n:2",
      "trash:corroder-1",
      "trash:clot-1",
    );
    expectOneRemoved(s, "corroder-1", "clot-1");
  });

  it("The Noble Path: the whole grip (CR 9.12.2a)", () => {
    const start = board({
      corpIdentity: SKORPIOS,
      grip: ["the-noble-path", "corroder", "clot"],
    });
    const toArchives = legalActions(start).find(
      (a) =>
        a.type === "play_event" &&
        a.cardId === "the-noble-path-1" &&
        a.serverId === "archives",
    );
    expectOneRemoved(onward(step(start, toArchives!)), ...GRIP);
  });

  it.skip("Frantic Coding: all of the looked-at cards not installed (filed, area 13, CR 9.12.2a)", () => {
    const start = board({
      corpIdentity: SKORPIOS,
      grip: ["frantic-coding"],
      stack: ["corroder", "clot", "diesel"],
    });
    const s = picks(
      onward(play(start, "frantic-coding-1")),
      "frantic-install:corroder-1",
    );
    expectOneRemoved(s, "clot-1", "diesel-1", ...FILL);
  });

  it.skip("Aimor: the top 3 cards of the stack (filed, area 13, CR 9.12.2c)", () => {
    const start = board(
      { corpIdentity: SKORPIOS, hq: ["aimor"], stack: ["corroder", "clot"] },
      { ice: [["aimor-1", "hq"]] },
    );
    expectOneRemoved(
      run(start, "hq", ["aimor-1"]),
      "corroder-1",
      "clot-1",
      "runner-fill-1",
    );
  });

  it.skip("Bloodletter: the top 2 cards of the stack (filed, area 13, CR 9.12.2c)", () => {
    const start = board(
      {
        corpIdentity: SKORPIOS,
        hq: ["bloodletter"],
        stack: ["corroder", "clot"],
      },
      { ice: [["bloodletter-1", "hq"]] },
    );
    expectOneRemoved(
      choose(run(start, "hq", ["bloodletter-1"]), "mill2"),
      "corroder-1",
      "clot-1",
    );
  });

  it.skip("Mlinzi: the top 2 cards of the stack the Runner trashes to avoid the damage (filed, area 13, CR 9.12.2c)", () => {
    const start = board(
      { corpIdentity: SKORPIOS, hq: ["mlinzi"], stack: ["corroder", "clot"] },
      { ice: [["mlinzi-1", "hq"]] },
    );
    const s = choose(run(start, "hq", ["mlinzi-1"]), "trash-top-2");
    expectOffer(s, "corroder-1", "clot-1");
  });

  it("a card trashed alone is asked about alone; keeping it, the Corp is asked at the next trash; removing one, not again until the next turn (CR 9.6.6, 4.9.2)", () => {
    let s = board({
      corpIdentity: SKORPIOS,
      grip: ["easy-mark", "easy-mark", "easy-mark", "easy-mark"],
    });
    s = onward(play(s, "easy-mark-1"));
    expectOffer(s, "easy-mark-1");
    s = choose(s, "skorpios-heap");
    expect(atAction(s)).toBe(true);
    expect(places(s)).toMatchObject({ heap: ["easy-mark-1"], removed: [] });
    s = onward(play(s, "easy-mark-2"));
    expectOffer(s, "easy-mark-2");
    s = choose(s, "skorpios-rfg:easy-mark-2");
    s = onward(play(s, "easy-mark-3"));
    expect(atAction(s)).toBe(true);
    expect(places(s)).toMatchObject({
      heap: ["easy-mark-1", "easy-mark-3"],
      removed: ["easy-mark-2"],
    });
    s = toRunnerAction(endTurn(endTurn(s)));
    s = onward(play(s, "easy-mark-4"));
    expectOffer(s, "easy-mark-4");
  });
});

describe("Reaver: The first time you trash an installed card each turn, draw 1 card", () => {
  const RIG = ["reaver-1", "corroder-1", "clot-1"];
  const reaver = (extra: Deal = {}, ice: Board["ice"] = []) =>
    board(
      {
        ...extra,
        grip: ["reaver", "corroder", "clot", ...(extra.grip ?? [])],
        stack: Array<string>(8).fill("diesel"),
      },
      { rig: RIG, ice },
    );
  /** Cards drawn from the stack. */
  const drawn = (from: GameState, to: GameState) =>
    from.runner.deck.length - to.runner.deck.length;

  it("the Runner trashes the cards of Independent Thinking: 2 trashed together draw 1 for Reaver, and a later trash that turn none (CR 9.12.2a, 9.6.9)", () => {
    const start = reaver({
      grip: ["independent-thinking", "independent-thinking", "desperado"],
    });
    let s = toRunnerAction(runnerInstall(start, "desperado-1"));
    s = picks(
      onward(play(s, "independent-thinking-1")),
      "choose-card:corroder-1",
      "choose-card:clot-1",
      "choose-cards-done",
    );
    expect(atAction(s)).toBe(true);
    expect(drawn(start, s)).toBe(3);
    const second = picks(
      onward(play(s, "independent-thinking-2")),
      "choose-card:desperado-1",
      "choose-cards-done",
    );
    expect(atAction(second)).toBe(true);
    expect(drawn(s, second)).toBe(1);
  });

  it("the Runner trashes the program Bloodletter makes them trash: draws 1 (CR 1.14.5a)", () => {
    const start = reaver({ hq: ["bloodletter"] }, [["bloodletter-1", "hq"]]);
    const s = step(run(start, "hq", ["bloodletter-1"]), {
      type: "choose_option",
      optionId: "prog:clot-1",
    });
    const after = walk(s, (x) => !x.run || !!x.run.breaching);
    expect(after.runner.discardPile).toEqual(["clot-1"]);
    expect(drawn(start, after)).toBe(1);
  });

  it("the Corp trashes the card of Ansel 2.0: draws nothing (CR 1.14.5a)", () => {
    const start = reaver({ hq: ["ansel-2-0"] }, [["ansel-2-0-1", "hq"]]);
    const trash = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "choose_trash_program" && a.cardId === "clot-1",
      );
    let s = walk(
      step(start, { type: "basic_run", serverId: "hq" }),
      (x) => !!trash(x),
      { rez: ["ansel-2-0-1"] },
    );
    s = onward(step(s, trash(s)!));
    expect(s.runner.installed).not.toContain("clot-1");
    expect(drawn(start, s)).toBe(0);
  });

  it("programs trashed from the grip are not installed: draws nothing (CR 8.1)", () => {
    const start = reaver({
      grip: ["freelance-coding-contract", "self-modifying-code"],
    });
    const s = picks(
      onward(play(start, "freelance-coding-contract-1")),
      "trash-grip:self-modifying-code-1",
      "done",
    );
    expect(s.runner.discardPile).toContain("self-modifying-code-1");
    expect(drawn(start, s)).toBe(0);
  });
});

describe("Independent Thinking: Trash up to 5 of your installed cards. Draw 1 card for each card trashed (or 2 if at least 1 was a directive)", () => {
  const SIX = [
    "corroder",
    "clot",
    "desperado",
    "plascrete-carapace",
    "armitage-codebusting",
    "always-be-running",
  ];
  const think = (rig: readonly string[] = SIX) =>
    board(
      {
        grip: ["independent-thinking", ...SIX],
        stack: Array<string>(12).fill("diesel"),
      },
      { rig: rig.map((d) => `${d}-1`) },
    );
  const trash = (start: GameState, ...cards: string[]) => {
    const s = picks(
      onward(play(start, "independent-thinking-1")),
      ...cards.map((id) => `choose-card:${id}`),
      "choose-cards-done",
    );
    expect(atAction(s)).toBe(true);
    return s;
  };
  const drawn = (from: GameState, to: GameState) =>
    from.runner.deck.length - to.runner.deck.length;

  it("every installed card may be chosen, by the Runner, and 5 at most (CR 1.15.2)", () => {
    const start = think();
    let s = onward(play(start, "independent-thinking-1"));
    expect(asked(s)).toEqual(["runner", "independent-thinking-1"]);
    expect(ids(s)).toEqual(
      anyOrder(["choose-cards-done", ...SIX.map((d) => `choose-card:${d}-1`)]),
    );
    for (const d of SIX.slice(0, 5)) s = choose(s, `choose-card:${d}-1`);
    if (asks(s)) {
      expect(ids(s)).toEqual(["choose-cards-done"]);
      s = choose(s, "choose-cards-done");
    }
    expect(places(s).rig).toEqual(["always-be-running-1"]);
    expect(places(s).heap).toEqual(
      anyOrder([
        "independent-thinking-1",
        ...SIX.slice(0, 5).map((d) => `${d}-1`),
      ]),
    );
    expect(drawn(start, s)).toBe(5);
  });

  it("2 cards that are not directives draw 2; 2 with a directive draw 4; none draw none (CR 9.12.2c)", () => {
    const start = think();
    for (const [cards, draws] of [
      [["corroder-1", "clot-1"], 2],
      [["corroder-1", "always-be-running-1"], 4],
      [[], 0],
    ] as const) {
      const s = trash(start, ...cards);
      expect(drawn(start, s)).toBe(draws);
      expect(places(s).heap).toEqual(
        anyOrder(["independent-thinking-1", ...cards]),
      );
    }
  });
});

describe("World Tree: The first time each turn you make a successful run, you may trash 1 of your other installed cards to search your stack for 1 card of the same type and install it, paying 3 less", () => {
  const tree = (stack: string[] = ["desperado", "clot", "sure-gamble"]) => {
    const start = board(
      { grip: ["world-tree", "corroder", "akamatsu-mem-chip"], stack },
      { rig: ["world-tree-1", "corroder-1", "akamatsu-mem-chip-1"] },
    );
    return start;
  };

  it("offers the other installed cards only, finds only a card of the trashed card's type, and installs it for 3 less (CR 1.16.11a, 8.7.1)", () => {
    const start = tree();
    let s = run(start, "archives");
    expect(asked(s)).toEqual(["runner", "world-tree-1"]);
    expect(ids(s)).toEqual([
      "decline",
      "trash:akamatsu-mem-chip-1",
      "trash:corroder-1",
    ]);
    s = choose(s, "trash:akamatsu-mem-chip-1");
    expect(asked(s)).toEqual(["runner", "world-tree-1"]);
    expect(ids(s)).toContain("stack-install:desperado-1");
    expect(ids(s)).not.toContain("stack-install:clot-1");
    expect(ids(s)).not.toContain("stack-install:sure-gamble-1");
    s = choose(s, "stack-install:desperado-1");
    if (asks(s)) s = choose(s, "choose-cards-done");
    expect(places(s)).toMatchObject({
      heap: ["akamatsu-mem-chip-1"],
      rig: ["corroder-1", "desperado-1", "world-tree-1"],
    });
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(["clot-1", "sure-gamble-1", ...FILL]),
    );
    // Desperado costs 3: 3 less is 0.
    expect(s.runner.credits).toBe(start.runner.credits);
  });

  it("declining changes nothing, and the second successful run that turn is not the first: no offer (CR 9.6.9d)", () => {
    const start = tree();
    let s = choose(run(start, "archives"), "decline");
    expect(places(s)).toEqual(places(start));
    s = run(s, "archives");
    expect(atAction(s)).toBe(true);
    expect(places(s)).toEqual(places(start));
  });
});

describe("A facedown installed card has no name, type or subtype (CR 8.1.4a)", () => {
  /** Apex's first turn, with `down` installed facedown by its ability. */
  const apex = (deal: Deal, down: string, ice?: string) => {
    let s = newGame({ runnerIdentity: "apex-invasive-predator", ...deal });
    // Pools only: how the credits and clicks were gained is not under test.
    s.corp.credits = 50;
    if (ice) s = corpInstall(s, ice, { ice: "hq" });
    for (let i = 0; i < 60 && !s.pendingChoice; i++) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "pass_window") ??
        legal.find((a) => a.type === "basic_gain_credit") ??
        legal.find((a) => a.type === "discard_to_hand_size");
      if (!next) throw new Error(`no passive action at ${s.timingKey}`);
      s = step(s, next);
    }
    s = step(s, { type: "choose_option", optionId: "accept" });
    s = step(s, { type: "choose_option", optionId: `apex-fd:${down}` });
    s = toRunnerAction(s);
    expect(s.runner.installed).toContain(down);
    s.runner.credits = 30;
    s.runner.clicks = 8;
    return s;
  };
  const drawn = (from: GameState, to: GameState) =>
    from.runner.deck.length - to.runner.deck.length;

  it("Bloodletter cannot make the Runner trash it as a program; faceup, it can", () => {
    const deal = { hq: ["bloodletter"], grip: ["corroder", "clot"] };
    const start = apex(deal, "corroder-1", "bloodletter-1");
    expect(ids(run(start, "hq", ["bloodletter-1"]))).toEqual(["mill2"]);
    const control = toRunnerAction(runnerInstall(start, "clot-1"));
    expect(ids(run(control, "hq", ["bloodletter-1"]))).toEqual([
      "mill2",
      "prog:clot-1",
    ]);
  });

  it("World Tree may trash it, but then finds no card of its type; faceup, it finds one", () => {
    const deal = {
      grip: ["corroder", "world-tree", "clot"],
      stack: ["corroder", "sure-gamble"],
    };
    const start = toRunnerAction(
      runnerInstall(apex(deal, "corroder-1"), "world-tree-1"),
    );
    const found = (s: GameState) =>
      ids(s).filter((id) => id.startsWith("stack-install:"));
    const down = choose(run(start, "archives"), "trash:corroder-1");
    expect(down.runner.discardPile).toContain("corroder-1");
    expect(found(down)).toEqual([]);
    const control = toRunnerAction(runnerInstall(start, "clot-1"));
    expect(found(choose(run(control, "archives"), "trash:clot-1"))).toContain(
      "stack-install:corroder-2",
    );
  });

  it("Capstone does not count it as another copy installed; faceup, it does", () => {
    const deal = { grip: ["corroder", "corroder", "capstone", "diesel"] };
    const draws = (down: string, faceup: string[]) => {
      let s = apex(deal, down);
      for (const id of ["capstone-1", ...faceup]) {
        s = toRunnerAction(runnerInstall(s, id));
      }
      const after = picks(
        use(s, "capstone-1"),
        "choose-card:corroder-2",
        "choose-cards-done",
      );
      expect(after.runner.discardPile).toEqual(["corroder-2"]);
      return drawn(s, after);
    };
    expect(draws("corroder-1", [])).toBe(0);
    expect(draws("diesel-1", ["corroder-1"])).toBe(1);
  });

  it("Independent Thinking does not count it as a directive: 1 card drawn, not 2", () => {
    const start = apex(
      { grip: ["always-be-running", "independent-thinking"] },
      "always-be-running-1",
    );
    const s = picks(
      onward(play(start, "independent-thinking-1")),
      "choose-card:always-be-running-1",
      "choose-cards-done",
    );
    expect(s.runner.discardPile).toContain("always-be-running-1");
    expect(drawn(start, s)).toBe(1);
  });
});
