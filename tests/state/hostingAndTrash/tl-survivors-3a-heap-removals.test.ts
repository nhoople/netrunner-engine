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
import { anyOrder } from "../../helpers/choices.js";
import {
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

/**
 * Cards that remove cards in the heap from the game (CR 4.9): Hailstorm,
 * Ansel 2.0, Macrophage, Ark Lockdown, Bloo Moose, Chronos Project. Only
 * cards in the heap may be taken, by the player the text names, and a
 * removed card never comes back (CR 4.9.5).
 *
 * Cards reach the heap by Guinea Pig, which trashes the grip.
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

/** Guinea Pig trashes the grip: `runner-program-1` and the cards dealt with it. */
const stockHeap = (s: GameState) => onward(play(s, "guinea-pig-1"));
const HEAP = [
  "diesel-1",
  "guinea-pig-1",
  "runner-program-1",
  "sure-gamble-1",
] as const;
const without = (list: readonly string[], id: string) =>
  list.filter((x) => x !== id);

describe("Hailstorm: Remove a card in the heap from the game", () => {
  const storm = () =>
    stockHeap(
      board(
        {
          hq: ["hailstorm"],
          grip: ["corroder", "guinea-pig", "sure-gamble", "diesel"],
        },
        { ice: [["hailstorm-1", "hq"]], rig: ["corroder-1"] },
      ),
    );

  it("the Corp picks one card, from exactly the cards in the heap, and only that card leaves the game (CR 4.9.2, 1.15.2)", () => {
    let s = run(storm(), "hq", ["hailstorm-1"]);
    expect(asked(s)).toEqual(["corp", "hailstorm-1"]);
    expect(ids(s)).toEqual(HEAP.map((id) => `rfg-heap:${id}`));
    s = choose(s, "rfg-heap:diesel-1");
    expect(places(s)).toEqual({
      grip: [],
      stack: FILL,
      heap: without(HEAP, "diesel-1"),
      rig: ["corroder-1"],
      removed: ["diesel-1"],
    });
    expect(atAction(s)).toBe(true);
  });

  it("the removed card is not offered to Déjà Vu, and the cards left in the heap are (CR 4.9.5)", () => {
    let s = stockHeap(
      board(
        {
          hq: ["hailstorm"],
          grip: ["guinea-pig", "diesel"],
          stack: ["deja-vu"],
        },
        { ice: [["hailstorm-1", "hq"]] },
      ),
    );
    s = choose(run(s, "hq", ["hailstorm-1"]), "rfg-heap:diesel-1");
    s = onward(step(s, { type: "basic_draw" }));
    s = onward(play(s, "deja-vu-1"));
    const offered = ids(s).join(" ");
    expect(offered).toContain("guinea-pig-1");
    expect(offered).toContain("runner-program-1");
    expect(offered).not.toContain("diesel-1");
  });

  it("with an empty heap nobody is asked, nothing is removed, and the run still ends (CR 1.2.4)", () => {
    const start = board(
      { hq: ["hailstorm"] },
      { ice: [["hailstorm-1", "hq"]] },
    );
    const phases = new Set<string>();
    const s = walk(
      step(start, { type: "basic_run", serverId: "hq" }),
      atAction,
      {
        rez: ["hailstorm-1"],
        record: (x) => {
          if (x.run) phases.add(x.run.phase);
        },
      },
    );
    expect(phases).toContain("encounter_ice");
    expect(phases).not.toContain("success");
    expect(places(s)).toEqual(places(start));
  });
});

describe("Ansel 2.0: Remove 1 card in the heap from the game", () => {
  it("the Corp trashes 1 of 2 installed cards, which is then among the heap cards it may remove; the other installed card is not (CR 4.9.2)", () => {
    let s = stockHeap(
      board(
        {
          hq: ["ansel-2-0"],
          grip: [
            "corroder",
            "desperado",
            "guinea-pig",
            "sure-gamble",
            "diesel",
          ],
        },
        { ice: [["ansel-2-0-1", "hq"]], rig: ["corroder-1", "desperado-1"] },
      ),
    );
    const trashes = (x: GameState) =>
      legalActions(x).filter((a) => a.type === "choose_trash_program");
    s = walk(
      step(s, { type: "basic_run", serverId: "hq" }),
      (x) => trashes(x).length > 0,
      { rez: ["ansel-2-0-1"] },
    );
    expect(anyOrder(trashes(s).map((a) => a.cardId))).toEqual([
      "corroder-1",
      "desperado-1",
    ]);
    s = onward(
      step(
        s,
        trashes(s).find((a) => a.cardId === "corroder-1")!,
      ),
    );
    expect(asked(s)).toEqual(["corp", "ansel-2-0-1"]);
    expect(ids(s)).toEqual(
      anyOrder([...HEAP, "corroder-1"].map((id) => `rfg-heap:${id}`)),
    );
    s = choose(s, "rfg-heap:corroder-1");
    expect(places(s)).toEqual({
      grip: [],
      stack: FILL,
      heap: [...HEAP],
      rig: ["desperado-1"],
      removed: ["corroder-1"],
    });
  });

  it("with nothing installed and an empty heap, its first two subroutines do nothing and the third still offers the install (CR 1.2.4)", () => {
    const start = board(
      { hq: ["ansel-2-0"] },
      { ice: [["ansel-2-0-1", "hq"]] },
    );
    const s = run(start, "hq", ["ansel-2-0-1"]);
    expect(asked(s)).toEqual(["corp", "ansel-2-0-1"]);
    expect(ids(s)).toContain("choose-cards-done");
    expect(ids(s).some((id) => id.startsWith("rfg-heap"))).toBe(false);
    expect(places(s)).toEqual(places(start));
  });
});

describe("Macrophage: Remove a virus in the heap from the game", () => {
  /** The Runner is at 0 credits and 0 link, so all four traces succeed (CR 10.8). */
  const phage = (grip: string[]) => {
    const s = stockHeap(
      board(
        { hq: ["macrophage"], grip: ["guinea-pig", ...grip] },
        { ice: [["macrophage-1", "hq"]] },
      ),
    );
    s.runner.credits = 0; // pool only, so no trace is boosted
    return run(s, "hq", ["macrophage-1"]);
  };

  it("the Corp picks from exactly the virus cards in the heap, and only that one is removed (CR 4.9.2)", () => {
    let s = phage(["clot", "datasucker", "sure-gamble"]);
    expect(asked(s)).toEqual(["corp", "macrophage-1"]);
    expect(ids(s).map((id) => id.split(":")[1])).toEqual([
      "clot-1",
      "datasucker-1",
    ]);
    s = choose(s, ids(s)[1]!);
    expect(places(s)).toEqual({
      grip: [],
      stack: FILL,
      heap: ["clot-1", "guinea-pig-1", "runner-program-1", "sure-gamble-1"],
      rig: [],
      removed: ["datasucker-1"],
    });
  });

  it("with no virus in the heap it removes nothing, and the run goes on to its end (CR 1.2.4)", () => {
    const s = phage(["sure-gamble", "diesel"]);
    expect(atAction(s)).toBe(true);
    expect(places(s)).toMatchObject({ heap: [...HEAP], removed: [] });
  });
});

describe("Ark Lockdown: Name a card. Remove all copies of that card in the heap from the game", () => {
  it("the Corp names the card; every copy in the heap is removed, and the copies in the grip and stack stay (CR 4.9.2, 9.12.2a)", () => {
    let s = stockHeap(
      board({
        hq: ["ark-lockdown"],
        grip: ["guinea-pig", "sure-gamble", "sure-gamble", "diesel"],
        stack: ["sure-gamble", "sure-gamble"],
      }),
    );
    s = onward(step(s, { type: "basic_draw" }));
    expect(s.runner.hand).toEqual(["sure-gamble-3"]);
    s = endTurn(s);
    const before = { credits: s.corp.credits, clicks: s.corp.clicks };
    s = onward(play(s, "ark-lockdown-1"));
    expect(asked(s)).toEqual(["corp", "ark-lockdown-1"]);
    expect(ids(s)).toEqual(expect.arrayContaining(["ark:sure-gamble"]));
    s = choose(s, "ark:sure-gamble");
    expect(places(s)).toEqual({
      grip: ["sure-gamble-3"],
      stack: ["sure-gamble-4", ...FILL],
      heap: ["diesel-1", "guinea-pig-1", "runner-program-1"],
      rig: [],
      removed: ["sure-gamble-1", "sure-gamble-2"],
    });
    expect(s.corp.credits).toBe(before.credits - 1);
    expect(s.corp.clicks).toBe(before.clicks - 1);
    expect(s.corp.discardPile).toContain("ark-lockdown-1");
  });
});

describe("Bloo Moose: When your turn begins, you may remove 1 card in the heap from the game. If you do, gain 2 credits", () => {
  /** The start of the Runner's second turn, with Bloo Moose installed. */
  const moose = (stocked: boolean) => {
    let s = board(
      { grip: ["bloo-moose", "guinea-pig", "sure-gamble", "diesel"] },
      { rig: ["bloo-moose-1"] },
    );
    if (stocked) s = stockHeap(s);
    s = endTurn(s);
    s.corp.clicks = 1; // pool only: nothing the Corp does matters here
    s = step(s, { type: "basic_gain_credit" });
    return walk(
      s,
      (x) => asks(x) || (atAction(x) && x.activeSide === "runner"),
    );
  };

  it("the Runner may remove any one card of the heap, and gains exactly 2 credits (CR 1.16.11a)", () => {
    let s = moose(true);
    const credits = s.runner.credits;
    expect(asked(s)).toEqual(["runner", "bloo-moose-1"]);
    expect(ids(s)).toEqual(["accept", "decline"]);
    s = choose(s, "accept");
    expect(asked(s)).toEqual(["runner", "bloo-moose-1"]);
    expect(ids(s)).toEqual(HEAP.map((id) => `bloo:${id}`));
    s = choose(s, "bloo:sure-gamble-1");
    expect(places(s)).toEqual({
      grip: [],
      stack: FILL,
      heap: without(HEAP, "sure-gamble-1"),
      rig: ["bloo-moose-1"],
      removed: ["sure-gamble-1"],
    });
    expect(s.runner.credits).toBe(credits + 2);
    expect(atAction(s)).toBe(true);
  });

  it("declining removes nothing and gains nothing (CR 1.16.11a)", () => {
    const open = moose(true);
    const s = choose(open, "decline");
    expect(places(s)).toEqual(places(open));
    expect(s.runner.credits).toBe(open.runner.credits);
    expect(atAction(s)).toBe(true);
  });

  it("with an empty heap the cost cannot be paid, so removing a card is not offered (CR 1.16.1)", () => {
    expect(ids(moose(false))).not.toContain("accept");
  });

  it("with Blacklist no card can leave the heap, so removing one is not offered (CR 1.16.1b)", () => {
    const setUp = () => {
      let s = board(
        {
          hq: ["blacklist"],
          grip: ["bloo-moose", "guinea-pig", "sure-gamble", "diesel"],
        },
        { rig: ["bloo-moose-1"] },
      );
      s = endTurn(stockHeap(s));
      s.corp.clicks = 2; // pool only
      return corpInstall(toCorpAction(s), "blacklist-1", "new");
    };
    const turnBegins = (rez: readonly string[]) =>
      walk(
        step(toCorpAction(setUp()), { type: "basic_gain_credit" }),
        (x) => asks(x) || (atAction(x) && x.activeSide === "runner"),
        { rez },
      );
    expect(ids(turnBegins([]))).toEqual(["accept", "decline"]);
    const locked = turnBegins(["blacklist-1"]);
    expect(locked.cards["blacklist-1"]!.rezzed).toBe(true);
    expect(ids(locked)).not.toContain("accept");
    expect(places(locked).heap).toEqual(anyOrder(HEAP));
  });

  it("with an empty heap the Runner gains nothing, whatever they answer, and the turn goes on (CR 1.16.11a)", () => {
    const open = moose(false);
    for (const answer of asks(open) ? ids(open) : [undefined]) {
      const s = answer === undefined ? open : choose(open, answer);
      expect(s.runner.credits).toBe(open.runner.credits);
      expect(places(s)).toEqual(places(open));
      expect(atAction(s)).toBe(true);
    }
  });
});

describe("Chronos Project: When you score this agenda, the Runner removes all cards in the heap from the game", () => {
  const score = (stocked: boolean) => {
    let s = board({
      hq: ["chronos-project"],
      grip: ["corroder", "diesel", "guinea-pig", "sure-gamble"],
      stack: ["easy-mark"],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    if (stocked) {
      s = stockHeap(s);
      s = onward(step(s, { type: "basic_draw" }));
    }
    s = endTurn(s);
    s.corp.clicks = 6; // pool only, so the agenda is scored this turn
    const before = places(s);
    s = installAndScore(s, "chronos-project-1");
    expect(s.corp.scoreArea).toContain("chronos-project-1");
    return { before, s: onward(s) };
  };

  it("every card in the heap is removed with no choice, and the grip and stack are untouched (CR 9.12.2a, 4.9.2)", () => {
    const { before, s } = score(true);
    expect(before.heap).toEqual(anyOrder([...HEAP, "corroder-1"]));
    expect(places(s)).toEqual({ ...before, heap: [], removed: before.heap });
    expect(before.grip).toEqual(["easy-mark-1"]);
    expect(s.runner.deck).toEqual(FILL);
    expect(atAction(s)).toBe(true);
  });

  it("with an empty heap it removes nothing and the Corp's turn goes on (CR 1.2.4)", () => {
    const { before, s } = score(false);
    expect(before.heap).toEqual([]);
    expect(places(s)).toEqual(before);
    expect(atAction(s)).toBe(true);
  });
});
