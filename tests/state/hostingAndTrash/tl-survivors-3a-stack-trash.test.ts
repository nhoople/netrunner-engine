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
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

/**
 * Cards that trash cards from the top of the stack: how many, which cards,
 * who chooses, the order of the cards left (CR 4.1.2b), and what happens
 * when the stack is short (CR 1.2.4, 1.16.1, 9.12.3c).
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

const ability = (s: GameState, cardId: string): Action => {
  const found = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (!found) throw new Error(`no ability of ${cardId} is legal`);
  return found;
};
/** Leave exactly these cards in the stack or grip before the Runner acts. */
const only = (
  s: GameState,
  zone: "runner:stack" | "runner:grip",
  ...keep: string[]
) => {
  setZone(s, zone, keep);
  return s;
};

describe("Persephone: Whenever you pass a sentry, you may trash the top card of your stack. If you do, trash 1 card from R&D for each subroutine that resolved", () => {
  /** Shadow: a strength 1 sentry with two subroutines, neither ends the run. */
  const SHADOW = "shadow-1";
  const persephone = (ice = "shadow") =>
    only(
      board(
        {
          hq: [ice],
          rd: Array<string>(6).fill("pad-campaign"),
          grip: ["persephone"],
          stack: ["easy-mark", "diesel"],
        },
        { ice: [[`${ice}-1`, "hq"]], rig: ["persephone-1"] },
      ),
      "runner:grip",
    );
  /** Pass Shadow with `broken` of its two subroutines broken. */
  const pass = (start: GameState, broken: number) => {
    let s = step(start, { type: "basic_run", serverId: "hq" });
    for (let i = 0; i < broken; i++) {
      const next = (x: GameState) =>
        legalActions(x).find(
          (a) => a.type === "break_subroutine" && a.subIndex === i,
        );
      s = walk(s, (x) => !!next(x), { rez: [SHADOW] });
      s = step(s, next(s)!);
    }
    return walk(s, (x) => asks(x) || !x.run || !!x.run.breaching, {
      rez: [SHADOW],
    });
  };

  for (const resolved of [0, 1, 2]) {
    it(`with ${resolved} subroutines resolved, trashing the top card of the stack trashes exactly the top ${resolved} of R&D (CR 1.16.11a, 6.9.4a)`, () => {
      const start = persephone();
      const rd = [...start.corp.deck];
      const archives = [...start.corp.discardPile];
      let s = pass(start, 2 - resolved);
      expect(asked(s)).toEqual(["runner", "persephone-1"]);
      expect(ids(s)).toEqual(["accept", "decline"]);
      s = step(s, { type: "choose_option", optionId: "accept" });
      expect(places(s)).toEqual({
        ...places(start),
        stack: ["diesel-1", ...FILL],
        heap: ["easy-mark-1"],
      });
      expect(s.corp.deck).toEqual(rd.slice(resolved));
      expect(anyOrder(s.corp.discardPile)).toEqual(
        anyOrder([...archives, ...rd.slice(0, resolved)]),
      );
      // Not visible to the Runner when trashed (CR 4.4.6b).
      for (const id of rd.slice(0, resolved)) {
        expect(s.cards[id]!.faceup).toBe(false);
      }
      expect(s.run).not.toBeNull();
    });
  }

  it("declining trashes nothing from either deck (CR 1.16.11a)", () => {
    const start = persephone();
    const s = step(pass(start, 0), {
      type: "choose_option",
      optionId: "decline",
    });
    expect(places(s)).toEqual(places(start));
    expect(s.corp.deck).toEqual(start.corp.deck);
  });

  it("passing a code gate asks nothing and trashes nothing (CR 6.9.4a)", () => {
    const start = persephone("weir");
    const s = walk(
      step(start, { type: "basic_run", serverId: "hq" }),
      (x) => asks(x) || !x.run || !!x.run.breaching,
      { rez: ["weir-1"] },
    );
    expect(s.run?.breaching).toBeTruthy();
    expect(places(s)).toEqual(places(start));
    expect(s.corp.deck).toEqual(start.corp.deck);
  });

  it("with an empty stack the cost cannot be paid: it is not offered, and R&D loses nothing (CR 1.16.1)", () => {
    const start = only(persephone(), "runner:stack");
    const s = pass(start, 0);
    expect(ids(s)).not.toContain("accept");
    expect(s.corp.deck).toEqual(start.corp.deck);
  });
});

describe("Frantic Coding: Look at the top 10 cards of your stack. You may install 1 program from them for 5 less. Trash the rest", () => {
  const TOP = [
    "corroder",
    "sure-gamble",
    "world-tree",
    "diesel",
    "desperado",
    "easy-mark",
    "easy-mark",
    "easy-mark",
    "easy-mark",
    "easy-mark",
  ];
  const TOP_IDS = [
    "corroder-1",
    "sure-gamble-1",
    "world-tree-1",
    "diesel-1",
    "desperado-1",
    ...[1, 2, 3, 4, 5].map((n) => `easy-mark-${n}`),
  ];
  const frantic = () =>
    board({ grip: ["frantic-coding"], stack: [...TOP, "clot", "diesel"] });
  const LEFT = ["clot-1", "diesel-2", ...FILL];

  it("only the programs among the 10 are offered; one is installed for 5 less and the other 9 are trashed, the 11th card down untouched (CR 8.7, 9.12.2a)", () => {
    const start = frantic();
    let s = onward(play(start, "frantic-coding-1"));
    expect(asked(s)).toEqual(["runner", "frantic-coding-1"]);
    expect(ids(s)).toEqual([
      "frantic-decline",
      "frantic-install:corroder-1",
      "frantic-install:world-tree-1",
    ]);
    s = choose(s, "frantic-install:world-tree-1");
    expect(places(s)).toEqual({
      grip: ["runner-program-1"],
      stack: LEFT,
      heap: anyOrder([
        "frantic-coding-1",
        ...TOP_IDS.filter((id) => id !== "world-tree-1"),
      ]),
      rig: ["world-tree-1"],
      removed: [],
    });
    // 3 to play, 6 less 5 to install.
    expect(s.runner.credits).toBe(start.runner.credits - 4);
  });

  it("declining installs nothing and trashes all 10 (CR 9.12.2a)", () => {
    const start = frantic();
    const s = choose(
      onward(play(start, "frantic-coding-1")),
      "frantic-decline",
    );
    expect(places(s)).toEqual({
      grip: ["runner-program-1"],
      stack: LEFT,
      heap: anyOrder(["frantic-coding-1", ...TOP_IDS]),
      rig: [],
      removed: [],
    });
    expect(s.runner.credits).toBe(start.runner.credits - 3);
  });

  it("with 4 cards in the stack and no program, all 4 are trashed (CR 1.2.4)", () => {
    const start = board({ grip: ["frantic-coding"], stack: ["diesel"] });
    let s = onward(play(start, "frantic-coding-1"));
    expect(ids(s).filter((id) => id.startsWith("frantic-install"))).toEqual([]);
    if (asks(s)) s = choose(s, "frantic-decline");
    expect(places(s)).toMatchObject({
      stack: [],
      heap: anyOrder(["diesel-1", "frantic-coding-1", ...FILL]),
    });
  });
});

describe("Bloodletter: The Runner must trash either 1 installed program or the top 2 cards of the stack", () => {
  const letter = (rig: readonly string[] = []) =>
    board(
      {
        hq: ["bloodletter"],
        grip: ["corroder", "clot", "desperado"],
        stack: ["easy-mark", "diesel"],
      },
      { ice: [["bloodletter-1", "hq"]], rig },
    );
  const encounter = (s: GameState) =>
    walk(
      step(s, { type: "basic_run", serverId: "hq" }),
      (x) => asks(x) || !x.run || !!x.run.breaching,
      { rez: ["bloodletter-1"] },
    );
  const RIG = ["corroder-1", "clot-1", "desperado-1"];

  it("the Runner chooses among each installed program and the 2 cards; a program trashed leaves the stack alone (CR 1.14.5a, 9.12.3c)", () => {
    const start = letter(RIG);
    let s = encounter(start);
    expect(asked(s)).toEqual(["runner", "bloodletter-1"]);
    expect(ids(s)).toEqual(["mill2", "prog:clot-1", "prog:corroder-1"]);
    s = step(s, { type: "choose_option", optionId: "prog:clot-1" });
    expect(places(s)).toEqual({
      ...places(start),
      rig: ["corroder-1", "desperado-1"],
      heap: ["clot-1"],
    });
    expect(s.run).not.toBeNull();
  });

  it("choosing the stack trashes exactly its top 2 cards and no program (CR 9.12.2c)", () => {
    const start = letter(RIG);
    const s = step(encounter(start), {
      type: "choose_option",
      optionId: "mill2",
    });
    expect(places(s)).toEqual({
      ...places(start),
      stack: FILL,
      heap: ["diesel-1", "easy-mark-1"],
    });
  });

  it.skip("with 1 card in the stack and a program installed, only trashing the program can be fully resolved (filed, area 11, CR 9.12.3c)", () => {
    const s = encounter(
      only(letter(["corroder-1"]), "runner:stack", "diesel-1"),
    );
    expect(ids(s)).not.toContain("mill2");
  });

  it.skip("with 1 card in the stack and no program installed, neither can be fully resolved, so nothing is trashed (filed, area 11, CR 9.12.3c)", () => {
    const start = only(letter(["desperado-1"]), "runner:stack", "diesel-1");
    let s = encounter(start);
    if (asks(s)) s = step(s, { type: "choose_option", optionId: ids(s)[0]! });
    expect(places(s)).toEqual(places(start));
  });
});

describe("Kala Ghoda Real TV: you may look at the top card of the stack; [trash]: The Runner trashes the top card of the stack", () => {
  const kala = () => {
    let s = newGame({
      hq: ["kala-ghoda-real-tv"],
      stack: ["easy-mark", "diesel"],
    });
    s = corpInstall(s, "kala-ghoda-real-tv-1", "new");
    return rez(s, "kala-ghoda-real-tv-1");
  };

  it("using it trashes Kala Ghoda and exactly the top card of the stack (CR 9.12.2c)", () => {
    const start = kala();
    const s = step(start, ability(start, "kala-ghoda-real-tv-1"));
    expect(places(s)).toEqual({
      ...places(start),
      stack: ["diesel-1", ...FILL],
      heap: ["easy-mark-1"],
    });
    expect(s.corp.discardPile).toEqual(["kala-ghoda-real-tv-1"]);
    expect(s.corp.credits).toBe(start.corp.credits);
  });

  it("with an empty stack it trashes only itself (CR 1.2.4)", () => {
    const start = only(kala(), "runner:stack");
    const s = step(start, ability(start, "kala-ghoda-real-tv-1"));
    expect(places(s)).toEqual(places(start));
    expect(s.corp.discardPile).toEqual(["kala-ghoda-real-tv-1"]);
  });

  it("when the turn begins the Corp may look at the top card only; the stack does not change and the Runner is not shown it (CR 1.21.2, 10.2.2a)", () => {
    let s = toRunnerAction(endTurn(toCorpAction(kala())));
    s.runner.clicks = 1; // pool only: the last click ends the turn
    s = step(s, { type: "basic_draw" });
    s = walk(s, (x) => asks(x) || (atAction(x) && x.activeSide === "corp"));
    expect(asked(s)).toEqual(["corp", "kala-ghoda-real-tv-1"]);
    expect(ids(s)).toEqual(["accept", "decline"]);
    expect(s.runner.deck[0]).toBe("diesel-1");
    const before = places(s);
    const looked = choose(s, "accept");
    expect(places(looked)).toEqual(before);
    // The look is shown by title: the stack's cards have no id in this view.
    const looks = (x: GameState, seat: "corp" | "runner") =>
      JSON.stringify(engineIdView(x, seat).looks);
    expect(looks(looked, "corp")).toContain("Diesel");
    expect(JSON.stringify(engineIdView(looked, "runner"))).not.toContain(
      "Diesel",
    );
    expect(
      JSON.stringify(engineIdView(choose(s, "decline"), "corp")),
    ).not.toContain("Diesel");
  });
});

describe("Aimor: Trash the top 3 cards of the stack. Trash Aimor", () => {
  const aimor = () =>
    board(
      { hq: ["aimor"], stack: ["easy-mark", "diesel"] },
      { ice: [["aimor-1", "hq"]] },
    );
  for (const size of [5, 3, 2, 0]) {
    it(`with ${size} cards in the stack it trashes the top ${Math.min(3, size)}, then itself, and the run goes on (CR 1.2.4)`, () => {
      const stack = ["easy-mark-1", "diesel-1", ...FILL].slice(0, size);
      const start = only(aimor(), "runner:stack", ...stack);
      const s = walk(
        step(start, { type: "basic_run", serverId: "hq" }),
        (x) => asks(x) || !x.run || !!x.run.breaching,
        { rez: ["aimor-1"] },
      );
      expect(places(s)).toEqual({
        ...places(start),
        stack: stack.slice(3),
        heap: anyOrder(stack.slice(0, 3)),
      });
      expect(s.corp.discardPile).toContain("aimor-1");
      expect(s.servers.hq!.ice).toEqual([]);
      expect(s.run?.breaching).toBeTruthy();
    });
  }
});

describe("Mlinzi: Do 1, 2, 3 net damage unless the Runner trashes the top 2, 3, 4 cards of the stack", () => {
  it("each subroutine asks the Runner in turn; trashing pays its exact number, and declining does its exact damage (CR 1.16.11b, 10.4.3)", () => {
    const STACK = ["diesel-1", "diesel-2", "diesel-3", "diesel-4", ...FILL];
    const start = board(
      {
        hq: ["mlinzi"],
        grip: ["sure-gamble", "corroder", "easy-mark"],
        stack: Array<string>(4).fill("diesel"),
      },
      { ice: [["mlinzi-1", "hq"]] },
    );
    let s = run(start, "hq", ["mlinzi-1"]);
    expect(asked(s)).toEqual(["runner", "mlinzi-1"]);
    expect(ids(s)).toEqual(["net-1", "trash-top-2"]);
    s = choose(s, "trash-top-2");
    expect(places(s)).toEqual({
      ...places(start),
      stack: STACK.slice(2),
      heap: STACK.slice(0, 2),
    });
    expect(asked(s)).toEqual(["runner", "mlinzi-1"]);
    expect(ids(s)).toEqual(["net-2", "trash-top-3"]);
    s = choose(s, "net-2");
    expect(s.runner.deck).toEqual(STACK.slice(2));
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(4);
    expect(ids(s)).toEqual(["net-3", "trash-top-4"]);
    s = choose(s, "trash-top-4");
    expect(s.runner.deck).toEqual(STACK.slice(6));
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(8);
  });
});

describe("Breached Dome: When the Runner accesses this asset, do 1 meat damage and trash the top card of the stack", () => {
  const dome = (where: "remote" | "rd") => {
    let s = newGame({
      hq: where === "remote" ? ["breached-dome"] : [],
      // The first card is the Corp's mandatory draw.
      rd: where === "rd" ? ["pad-campaign", "breached-dome"] : [],
      grip: ["sure-gamble", "corroder"],
      stack: ["easy-mark", "diesel"],
    });
    if (where === "remote") s = corpInstall(s, "breached-dome-1", "new");
    s = toRunnerAction(endTurn(s));
    return {
      s,
      server: where === "remote" ? serverOf(s, "breached-dome-1") : "rd",
    } as const;
  };

  for (const where of ["remote", "rd"] as const) {
    it(`accessed in ${where === "rd" ? "R&D" : "a remote server"}: 1 random card of the grip and the top card of the stack are trashed, and the Runner chooses neither (CR 10.4.2a, 9.12.2c)`, () => {
      const { s: start, server } = dome(where);
      const s = run(start, server);
      expect(atAction(s)).toBe(true);
      expect(s.runner.hand).toHaveLength(2);
      expect(s.runner.deck).toEqual(["diesel-1", ...FILL]);
      expect(s.runner.discardPile).toHaveLength(2);
      expect(s.runner.discardPile).toContain("easy-mark-1");
      const lost = places(start).grip.filter(
        (id) => !s.runner.hand.includes(id),
      );
      expect(places(s).heap).toEqual(anyOrder(["easy-mark-1", ...lost]));
    });
  }

  it("with an empty stack it still does the 1 meat damage (CR 1.2.4)", () => {
    const { s: start, server } = dome("remote");
    const s = run(only(start, "runner:stack"), server);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toHaveLength(1);
  });
});

describe("Labor Rights: Trash the top 3 cards of your stack. Shuffle 3 cards from your heap into your stack. Draw 1 card", () => {
  it("the Runner picks 3 from the whole heap, the 3 cards just trashed included; then draws 1 (CR 1.15.2, 9.12.2c)", () => {
    const start = onward(
      play(
        board({
          grip: ["labor-rights", "easy-mark"],
          stack: ["corroder", "clot", "desperado"],
        }),
        "easy-mark-1",
      ),
    );
    let s = onward(play(start, "labor-rights-1"));
    const heap = ["clot-1", "corroder-1", "desperado-1", "easy-mark-1"];
    expect(places(s).heap).toEqual(heap);
    expect(s.runner.deck).toEqual(FILL);
    for (const id of ["clot-1", "desperado-1", "easy-mark-1"]) {
      expect(asked(s)).toEqual(["runner", "labor-rights-1"]);
      expect(ids(s)).toEqual(heap.map((x) => `mo-shuffle:${x}`));
      s = choose(s, `mo-shuffle:${id}`);
      heap.splice(heap.indexOf(id), 1);
    }
    expect(atAction(s)).toBe(true);
    expect(s.runner.discardPile).toContain("corroder-1");
    // 3 cards left + 3 shuffled in - 1 drawn.
    expect(s.runner.deck).toHaveLength(5);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.hand).toContain("runner-program-1");
    expect(anyOrder([...s.runner.deck, ...s.runner.hand])).toEqual(
      anyOrder([
        "clot-1",
        "desperado-1",
        "easy-mark-1",
        "runner-program-1",
        ...FILL,
      ]),
    );
    expect(s.runner.credits).toBe(start.runner.credits);
  });

  it("with 1 card in the stack and an empty heap, that card is trashed, shuffled back and drawn (CR 1.2.4)", () => {
    const start = only(
      board({ grip: ["labor-rights"], stack: ["diesel"] }),
      "runner:stack",
      "diesel-1",
    );
    let s = onward(play(start, "labor-rights-1"));
    if (asks(s)) s = choose(s, ids(s)[0]!);
    expect(atAction(s)).toBe(true);
    expect(places(s)).toMatchObject({
      grip: ["diesel-1", "runner-program-1"],
      stack: [],
    });
  });
});

describe("Ashen Epilogue: Shuffle your grip and heap into your stack, then remove the top 5 cards of your stack from the game. Draw 5 cards", () => {
  for (const [extra, drawn] of [
    [6, 5],
    [1, 1],
  ] as const) {
    it(`${5 + drawn + (extra === 6 ? 1 : 0)} cards after the shuffle: 5 leave the game, ${drawn} are drawn, and Ashen Epilogue leaves the game too (CR 4.9.2, 1.2.4)`, () => {
      const start = onward(
        play(
          board({
            grip: ["ashen-epilogue", "easy-mark"],
            stack: Array<string>(extra).fill("diesel"),
          }),
          "easy-mark-1",
        ),
      );
      expect(start.runner.discardPile).toEqual(["easy-mark-1"]);
      const all = anyOrder([
        "easy-mark-1",
        "runner-program-1",
        ...start.runner.deck,
      ]);
      expect(all).toHaveLength(5 + extra);
      const s = onward(play(start, "ashen-epilogue-1"));
      expect(atAction(s)).toBe(true);
      expect(s.runner.discardPile).toEqual([]);
      expect(s.runner.hand).toHaveLength(drawn);
      expect(s.runner.deck).toHaveLength(extra - drawn);
      const removed = places(s).removed;
      expect(removed).toHaveLength(6);
      expect(removed).toContain("ashen-epilogue-1");
      expect(
        anyOrder([
          ...removed.filter((id) => id !== "ashen-epilogue-1"),
          ...s.runner.hand,
          ...s.runner.deck,
        ]),
      ).toEqual(all);
    });
  }
});
