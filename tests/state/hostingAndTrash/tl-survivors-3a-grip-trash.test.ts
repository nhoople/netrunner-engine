import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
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
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

/**
 * Cards that trash cards from the grip, as a cost or an effect: how many,
 * who picks them and from what, what the trash buys, and what happens when
 * the grip holds too few (CR 1.16.1, 1.16.11, 1.2.4) or the Runner declines
 * (CR 9.6.9d).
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

/** The icebreaker dealt in every starting grip. */
const MARJANAH = "runner-program-1";

const ability = (s: GameState, cardId: string): Action => {
  const found = legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
  if (!found) throw new Error(`no ability of ${cardId} is legal`);
  return found;
};

const canPlay = (s: GameState, cardId: string) =>
  legalActions(s).some((a) => a.type === "play_event" && a.cardId === cardId);

/** Leave exactly `keep` in the grip before the Runner acts. */
const gripOf = (s: GameState, ...keep: string[]) => {
  setZone(s, "runner:grip", keep);
  return s;
};

describe("Null: Once per turn, on an encounter you may trash 1 card from your grip. If you do, that ice gets -2 strength for the run", () => {
  const WALLS = ["wall-of-static-1", "wall-of-static-2"];
  /** Two Walls of Static (strength 3) on HQ; the second is the outer one. */
  const nullBoard = () =>
    board(
      {
        runnerIdentity: "null-whistleblower",
        hq: ["wall-of-static", "wall-of-static"],
        grip: ["corroder", "sure-gamble", "diesel"],
      },
      {
        ice: [
          ["wall-of-static-1", "hq"],
          ["wall-of-static-2", "hq"],
        ],
        rig: ["corroder-1"],
      },
    );
  const strengths = (s: GameState) =>
    Object.fromEntries(
      engineIdView(s, "runner")
        .servers.find((x) => x.id === "hq")!
        .ice.map((i) => [i.id, i.strength]),
    );
  const breaks = (s: GameState) =>
    legalActions(s).find((a) => a.type === "break_subroutine");
  /** Pump Corroder to 3, break the one subroutine, go on. */
  const breakWall = (s: GameState) => {
    s = walk(s, (x) =>
      legalActions(x).some((a) => a.type === "use_paid_ability"),
    );
    for (let i = 0; i < 3 && !breaks(s); i++)
      s = step(s, ability(s, "corroder-1"));
    return onward(step(s, breaks(s)!), WALLS);
  };

  it("the Runner picks any 1 card of the grip; the ice encountered goes from 3 to 1 until the run ends, and the other ice stays at 3 (CR 1.16.11a, 9.6.9d)", () => {
    const start = nullBoard();
    let s = run(start, "hq", WALLS);
    expect(asked(s)).toEqual(["runner", "null-whistleblower-1"]);
    expect(ids(s)).toEqual(["accept", "decline"]);
    s = choose(s, "accept", WALLS);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(ids(s)).toEqual(
      ["diesel-1", MARJANAH, "sure-gamble-1"].map((id) => `null-trash:${id}`),
    );
    const trashed = applyAction(s, {
      type: "choose_option",
      optionId: "null-trash:diesel-1",
    });
    if (!trashed.ok) throw new Error(trashed.error);
    // The Runner's own trash, as the cost of "If you do" (CR 1.16.11a).
    expect(trashed.events).toContainEqual(
      expect.objectContaining({
        kind: "trash_card",
        card: "diesel-1",
        by: "runner",
        cause: "cost",
      }),
    );
    s = walk(trashed.state, (x) => !!breaks(x) || !x.run);
    expect(places(s)).toEqual({
      ...places(start),
      grip: [MARJANAH, "sure-gamble-1"],
      heap: ["diesel-1"],
    });
    expect(s.runner.credits).toBe(start.runner.credits);
    // Corroder's 2 strength is now enough, with no pump.
    expect(strengths(s)["wall-of-static-2"]).toBe(1);
    s = walk(
      step(s, breaks(s)!),
      (x) => !!breaks(x) || asks(x) || !x.run || x.run.position === 1,
      { rez: WALLS },
    );
    // Passed, and past the second ice's rez, the first keeps its reduction.
    s = walk(s, (x) => !x.run || x.run.phase === "encounter_ice", {
      rez: WALLS,
    });
    expect(strengths(s)).toEqual({
      "wall-of-static-1": 3,
      "wall-of-static-2": 1,
    });
    // Used once this turn: the second encounter asks nothing.
    s = onward(s);
    expect(atAction(s)).toBe(true);
    expect(strengths(s)).toEqual({
      "wall-of-static-1": 3,
      "wall-of-static-2": 3,
    });
    expect(s.runner.hand).toHaveLength(2);
    // Nor does a second run in the same turn.
    expect(atAction(run(s, "hq"))).toBe(true);
  });

  it("it is offered again on the next turn (CR 9.6.9d)", () => {
    let s = run(nullBoard(), "hq", WALLS);
    s = choose(choose(s, "accept", WALLS), "null-trash:diesel-1", WALLS);
    s = endTurn(endTurn(s));
    s = run(s, "hq");
    expect(ids(s)).toEqual(["accept", "decline"]);
  });

  it("declining trashes nothing, leaves the strength at 3, and does not use it up: the next ice offers it (CR 9.6.9d)", () => {
    let s = run(nullBoard(), "hq", WALLS);
    const before = places(s);
    s = walk(step(s, { type: "choose_option", optionId: "decline" }), (x) =>
      legalActions(x).some((a) => a.type === "use_paid_ability"),
    );
    expect(places(s)).toEqual(before);
    expect(strengths(s)["wall-of-static-2"]).toBe(3);
    expect(breaks(s)).toBeUndefined();
    s = breakWall(s);
    expect(ids(s)).toEqual(["accept", "decline"]);
    s = choose(s, "accept");
    expect(
      s.pendingChoice!.options.find((o) => o.id === "null-trash:sure-gamble-1")
        ?.label,
    ).toBe("Trash Sure Gamble");
    s = choose(s, "null-trash:sure-gamble-1");
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
  });

  it("with an empty grip the cost cannot be paid, so using it is not offered (CR 1.16.1, 1.16.11a)", () => {
    const s = run(gripOf(nullBoard()), "hq", WALLS);
    expect(ids(s)).not.toContain("accept");
  });

  it("with an empty grip the ice keeps its strength, and a card drawn later that turn can still be trashed to it (CR 9.6.9d, 1.16.11a)", () => {
    let s = run(gripOf(nullBoard()), "hq", WALLS);
    if (asks(s)) {
      s = step(s, { type: "choose_option", optionId: ids(s)[0]! });
      expect(strengths(s)["wall-of-static-2"]).toBe(3);
      s = onward(s, WALLS);
    }
    expect(atAction(s)).toBe(true);
    s = onward(step(s, { type: "basic_draw" }));
    s = run(s, "hq", WALLS);
    expect(ids(s)).toEqual(["accept", "decline"]);
    s = choose(s, "accept", WALLS);
    if (asks(s)) s = choose(s, "null-trash:runner-fill-1", WALLS);
    expect(s.runner.discardPile).toEqual(["runner-fill-1"]);
  });
});

describe("Severnius Stim Implant: Trash 2 or more cards from your grip. Run HQ or R&D, with 1 more access for every 2 cards trashed", () => {
  const GRIP = [
    "corroder-1",
    "diesel-1",
    "easy-mark-1",
    MARJANAH,
    "sure-gamble-1",
  ];
  const stim = () =>
    board(
      {
        hq: ["pad-campaign", "hedge-fund", "ice-wall", "enigma"],
        rd: Array<string>(8).fill("pad-campaign"),
        grip: [
          "severnius-stim-implant",
          "sure-gamble",
          "diesel",
          "easy-mark",
          "corroder",
        ],
      },
      { rig: ["severnius-stim-implant-1"] },
    );
  const use = (s: GameState) =>
    onward(step(s, ability(s, "severnius-stim-implant-1")));
  /** Walk to the end of the run, counting the cards accessed. */
  const finish = (s: GameState) => {
    let accessed = 0;
    for (let i = 0; i < 100 && !atAction(s); i++) {
      const access = legalActions(s).find((a) => a.type === "access_card");
      if (access) {
        accessed++;
        s = step(s, access);
      } else {
        s = walk(
          s,
          (x) =>
            atAction(x) ||
            legalActions(x).some((a) => a.type === "access_card"),
        );
      }
    }
    return { s, accessed };
  };

  for (const [count, bonus] of [
    [2, 1],
    [3, 1],
    [4, 2],
    [5, 2],
  ] as const) {
    for (const server of ["hq", "rd"] as const) {
      it(`trashing ${count} cards gives ${bonus} more access on ${server === "hq" ? "HQ" : "R&D"} (CR 9.12.2b, 7.3.3)`, () => {
        const start = stim();
        let s = use(start);
        expect(asked(s)).toEqual(["runner", "severnius-stim-implant-1"]);
        // 2 or more: no option for 0 or 1.
        expect(ids(s)).toEqual([2, 3, 4, 5].map((n) => `trash-n:${n}`));
        s = choose(s, `trash-n:${count}`);
        const gone: string[] = [];
        while (!ids(s).includes("run:hq")) {
          expect(asked(s)).toEqual(["runner", "severnius-stim-implant-1"]);
          expect(ids(s)).toEqual(
            GRIP.filter((id) => !gone.includes(id)).map((id) => `trash:${id}`),
          );
          gone.push(ids(s).at(-1)!.replace("trash:", ""));
          s = choose(s, ids(s).at(-1)!);
        }
        expect(gone).toHaveLength(count);
        expect(ids(s)).toEqual(["run:hq", "run:rd"]);
        expect(places(s)).toEqual({
          ...places(start),
          grip: GRIP.filter((id) => !gone.includes(id)),
          heap: anyOrder(gone),
        });
        const end = finish(
          step(s, { type: "choose_option", optionId: `run:${server}` }),
        );
        expect(end.accessed).toBe(1 + bonus);
        expect(end.s.runner.clicks).toBe(start.runner.clicks - 1);
        // A later run that turn has no bonus.
        const again = finish(
          step(end.s, { type: "basic_run", serverId: server }),
        );
        expect(again.accessed).toBe(1);
      });
    }
  }

  for (const grip of [["diesel-1"], []]) {
    it.skip(`with ${grip.length} cards in the grip it trashes as many as there are and still runs, with no more accesses (filed, area 11, CR 1.15.2e, 1.2.4)`, () => {
      let s = use(gripOf(stim(), ...grip));
      for (let i = 0; i < 3 && asks(s) && !ids(s).includes("run:hq"); i++) {
        s = choose(s, ids(s).at(-1)!);
      }
      expect(places(s)).toMatchObject({ grip: [], heap: [...grip] });
      expect(ids(s)).toEqual(["run:hq", "run:rd"]);
      const end = finish(
        step(s, { type: "choose_option", optionId: "run:rd" }),
      );
      expect(end.accessed).toBe(1);
    });
  }
});

describe("Abaasy: The first time each turn this program fully breaks a piece of ice, you may trash 1 card from your grip to draw 1 card", () => {
  /** Two Quandaries (code gate, strength 0) on HQ. */
  const abaasy = () =>
    board(
      {
        hq: ["quandary", "quandary"],
        grip: ["abaasy", "sure-gamble", "diesel"],
        stack: ["easy-mark"],
      },
      {
        ice: [
          ["quandary-1", "hq"],
          ["quandary-2", "hq"],
        ],
        rig: ["abaasy-1"],
      },
    );
  const ICE = ["quandary-1", "quandary-2"];
  const canBreak = (s: GameState) =>
    legalActions(s).find((a) => a.type === "break_subroutine");
  const breakNext = (s: GameState) => {
    s = walk(s, (x) => !!canBreak(x) || atAction(x), { rez: ICE });
    return walk(
      step(s, canBreak(s)!),
      (x) => asks(x) || !!canBreak(x) || !x.run,
      {
        rez: ICE,
      },
    );
  };
  const start = (s: GameState) =>
    breakNext(step(s, { type: "basic_run", serverId: "hq" }));

  it("the Runner picks any card of the grip, trashes it and draws the top card; the second ice fully broken that turn offers nothing (CR 1.16.11a, 6.5.7a)", () => {
    const before = abaasy();
    let s = start(before);
    expect(asked(s)).toEqual(["runner", "abaasy-1"]);
    expect(ids(s)).toEqual(
      anyOrder([
        "decline",
        ...["diesel-1", MARJANAH, "sure-gamble-1"].map(
          (id) => `trash-draw:${id}`,
        ),
      ]),
    );
    s = step(s, {
      type: "choose_option",
      optionId: "trash-draw:sure-gamble-1",
    });
    expect(places(s)).toEqual({
      ...places(before),
      grip: ["diesel-1", "easy-mark-1", MARJANAH],
      stack: FILL,
      heap: ["sure-gamble-1"],
    });
    // Only the 1 credit of the break was paid.
    expect(s.runner.credits).toBe(before.runner.credits - 1);
    s = breakNext(s);
    expect(asks(s)).toBe(false);
    expect(s.runner.hand).toHaveLength(3);
  });

  it("declining trashes and draws nothing, and the second ice is not the first time that turn (CR 9.6.9d)", () => {
    const before = abaasy();
    let s = start(before);
    s = step(s, { type: "choose_option", optionId: "decline" });
    expect(places(s)).toEqual(places(before));
    s = breakNext(s);
    expect(asks(s)).toBe(false);
    expect(places(s)).toEqual(places(before));
  });

  it("with an empty grip no card can be trashed, so none is drawn (CR 1.16.1)", () => {
    const before = gripOf(abaasy());
    let s = start(before);
    expect(ids(s).filter((id) => id.startsWith("trash"))).toEqual([]);
    s = onward(s, ICE);
    expect(places(s)).toEqual(places(before));
  });
});

describe("Methuselah: Whenever a run begins, you may trash 1 piece of hardware from your grip to place 2 credits on this hardware", () => {
  const methuselah = (...grip: string[]) =>
    board({ grip: ["methuselah", ...grip] }, { rig: ["methuselah-1"] });
  const hosted = (s: GameState) => s.cards["methuselah-1"]!.hostedCredits ?? 0;

  it("only the hardware in the grip is offered, and it places exactly 2 credits; the next run of the turn offers it again (CR 1.16.11a, 9.6.6)", () => {
    const start = methuselah("desperado", "capstone", "corroder", "diesel");
    let s = run(start, "archives");
    expect(asked(s)).toEqual(["runner", "methuselah-1"]);
    expect(ids(s)).toEqual([
      "decline",
      "trash-hw-grip:capstone-1",
      "trash-hw-grip:desperado-1",
    ]);
    s = choose(s, "trash-hw-grip:capstone-1");
    expect(hosted(s)).toBe(2);
    expect(s.runner.credits).toBe(start.runner.credits);
    expect(places(s)).toEqual({
      ...places(start),
      grip: ["corroder-1", "desperado-1", "diesel-1", MARJANAH],
      heap: ["capstone-1"],
    });
    s = run(s, "archives");
    expect(ids(s)).toEqual(["decline", "trash-hw-grip:desperado-1"]);
    s = choose(s, "trash-hw-grip:desperado-1");
    expect(hosted(s)).toBe(4);
  });

  it("declining trashes nothing and places nothing (CR 1.16.11a)", () => {
    const start = methuselah("desperado");
    const s = choose(run(start, "archives"), "decline");
    expect(places(s)).toEqual(places(start));
    expect(hosted(s)).toBe(0);
  });

  it("with no hardware in the grip the Runner is still asked, so the Corp does not learn there is none (CR 10.2.2a, 10.2.2b)", () => {
    const start = methuselah("diesel");
    const s = run(start, "archives");
    expect(asked(s)).toEqual(["runner", "methuselah-1"]);
    expect(ids(s)).toEqual(["decline"]);
    const corpSees = (x: GameState) =>
      JSON.stringify(engineIdView(x, "corp").pendingChoice);
    // Same to the Corp as a grip that holds a hardware.
    const withHardware = run(methuselah("desperado"), "archives");
    expect(corpSees(s)).toBe(corpSees(withHardware));
    expect(places(choose(s, "decline"))).toEqual(places(start));
  });

  it("with an empty grip nothing is placed and nobody is asked (CR 1.16.1, 10.2.3a)", () => {
    const s = run(gripOf(methuselah("diesel")), "archives");
    expect(atAction(s)).toBe(true);
    expect(hosted(s)).toBe(0);
  });
});

describe("O₂ Shortage: The Runner may trash 1 card from the grip at random. If they do not, gain 2 clicks", () => {
  const shortage = (...grip: string[]) => {
    const s = newGame({ hq: ["o2-shortage"], grip });
    s.corp.credits = 10; // pool only
    return s;
  };

  it("the Runner is asked, picks no card, and exactly 1 card goes to the heap faceup; the Corp gains no clicks (CR 1.16.11b, 4.4.7b)", () => {
    const start = shortage("sure-gamble", "diesel", "corroder");
    let s = onward(play(start, "o2-shortage-1"));
    expect(asked(s)).toEqual(["runner", "o2-shortage-1"]);
    expect(ids(s)).toEqual(["o2-decline", "o2-trash"]);
    s = choose(s, "o2-trash");
    // Nobody picks the card: play goes straight on to the Corp's next action.
    expect(atAction(s)).toBe(true);
    expect(s.corp.clicks).toBe(start.corp.clicks - 1);
    expect(s.corp.credits).toBe(start.corp.credits - 3);
    expect(s.runner.discardPile).toHaveLength(1);
    const [gone] = s.runner.discardPile;
    expect(places(s)).toEqual({
      ...places(start),
      grip: places(start).grip.filter((id) => id !== gone),
      heap: [gone],
    });
    expect(s.cards[gone!]!.faceup).toBe(true);
  });

  it("declining keeps the grip and gives the Corp 2 clicks (CR 1.16.11b)", () => {
    const start = shortage("sure-gamble");
    const s = choose(onward(play(start, "o2-shortage-1")), "o2-decline");
    expect(places(s)).toEqual(places(start));
    expect(s.corp.clicks).toBe(start.corp.clicks + 1);
  });

  it("with an empty grip the Runner cannot trash a card, and the Corp gains 2 clicks (CR 1.16.1)", () => {
    const start = gripOf(shortage());
    let s = onward(play(start, "o2-shortage-1"));
    expect(ids(s)).not.toContain("o2-trash");
    if (asks(s)) s = choose(s, ids(s)[0]!);
    expect(s.corp.clicks).toBe(start.corp.clicks + 1);
    expect(s.runner.discardPile).toEqual([]);
  });
});

describe("Weir: The Runner loses 1 click. The Runner trashes 1 card from their grip", () => {
  const weir = (...grip: string[]) =>
    board({ hq: ["weir"], grip }, { ice: [["weir-1", "hq"]] });

  it("the Runner loses 1 click and picks which 1 card of the grip to trash, and the run goes on (CR 1.14.5a, 1.15.2)", () => {
    const start = weir("sure-gamble", "diesel");
    let s = run(start, "hq", ["weir-1"]);
    expect(asked(s)).toEqual(["runner", "weir-1"]);
    expect(ids(s)).toEqual(
      ["diesel-1", MARJANAH, "sure-gamble-1"].map((id) => `trash:${id}`),
    );
    s = step(s, { type: "choose_option", optionId: "trash:diesel-1" });
    expect(s.runner.clicks).toBe(start.runner.clicks - 2);
    expect(places(s)).toEqual({
      ...places(start),
      grip: [MARJANAH, "sure-gamble-1"],
      heap: ["diesel-1"],
    });
    expect(s.run).not.toBeNull();
    const reached = walk(s, (x) => !x.run || !!x.run.breaching);
    expect(reached.run?.breaching).toBeTruthy();
  });

  it("with an empty grip nothing is trashed, the click is still lost, and the run goes on (CR 1.2.4)", () => {
    const start = gripOf(weir());
    const s = walk(
      step(start, { type: "basic_run", serverId: "hq" }),
      (x) => asks(x) || !x.run || !!x.run.breaching,
      { rez: ["weir-1"] },
    );
    expect(s.run?.breaching).toBeTruthy();
    expect(s.runner.clicks).toBe(start.runner.clicks - 2);
    expect(places(s)).toEqual(places(start));
  });
});

describe("Moshing: As an additional cost to play this event, trash 3 cards from your grip. Gain 3 credits and draw 3 cards", () => {
  const moshing = (...grip: string[]) =>
    board({
      grip: ["moshing", ...grip],
      stack: ["easy-mark", "clot"],
    });

  it("the Runner picks 3 of the 4 other cards, never Moshing itself, gains 3 credits and draws the top 3 cards (CR 1.16.10b, 1.16.1)", () => {
    const start = moshing("sure-gamble", "diesel", "corroder");
    let s = onward(play(start, "moshing-1"));
    const left = ["corroder-1", "diesel-1", MARJANAH, "sure-gamble-1"];
    for (const id of ["corroder-1", "diesel-1", "sure-gamble-1"]) {
      expect(s.pendingChoice?.chooser).toBe("runner");
      expect(ids(s)).toEqual(left.map((x) => `cost-card:${x}`));
      s = choose(s, `cost-card:${id}`);
      left.splice(left.indexOf(id), 1);
    }
    expect(places(s)).toEqual({
      grip: ["clot-1", "easy-mark-1", "runner-fill-1", MARJANAH],
      stack: FILL.slice(1),
      heap: ["corroder-1", "diesel-1", "moshing-1", "sure-gamble-1"],
      rig: [],
      removed: [],
    });
    expect(s.runner.credits).toBe(start.runner.credits + 3);
    expect(s.runner.clicks).toBe(start.runner.clicks - 1);
  });

  it("with exactly 3 other cards in the grip it can be played and trashes all 3 (CR 1.16.1)", () => {
    const start = moshing("sure-gamble", "diesel");
    let s = onward(play(start, "moshing-1"));
    for (let i = 0; i < 3 && asks(s); i++) s = choose(s, ids(s)[0]!);
    expect(places(s).heap).toEqual([
      "diesel-1",
      "moshing-1",
      MARJANAH,
      "sure-gamble-1",
    ]);
    expect(places(s).grip).toEqual(["clot-1", "easy-mark-1", "runner-fill-1"]);
  });

  it("with 2 other cards in the grip it cannot be played (CR 1.16.1, 1.16.10b)", () => {
    expect(canPlay(moshing("sure-gamble"), "moshing-1")).toBe(false);
  });
});

describe("Freelance Coding Contract: Trash up to 5 programs from your grip. Gain 2 credits for each program trashed", () => {
  const contract = (...grip: string[]) =>
    board({ grip: ["freelance-coding-contract", ...grip] });
  /** Trash each of `picks`, then stop when asked for more. */
  const trash = (s: GameState, picks: readonly string[]) => {
    s = onward(play(s, "freelance-coding-contract-1"));
    for (const id of picks) s = choose(s, `trash-grip:${id}`);
    return asks(s) ? choose(s, "done") : s;
  };

  it("only programs are offered; 2 trashed give 4 credits and the rest of the grip stays (CR 9.12.2b)", () => {
    const start = contract("corroder", "clot", "sure-gamble", "desperado");
    const open = onward(play(start, "freelance-coding-contract-1"));
    expect(asked(open)).toEqual(["runner", "freelance-coding-contract-1"]);
    expect(ids(open)).toEqual(
      anyOrder([
        "done",
        "trash-grip:clot-1",
        "trash-grip:corroder-1",
        `trash-grip:${MARJANAH}`,
      ]),
    );
    const s = trash(start, ["clot-1", "corroder-1"]);
    expect(places(s)).toEqual({
      ...places(start),
      grip: ["desperado-1", MARJANAH, "sure-gamble-1"],
      heap: ["clot-1", "corroder-1", "freelance-coding-contract-1"],
    });
    expect(s.runner.credits).toBe(start.runner.credits + 4);
  });

  it("it stops at 5 of 6 programs, for 10 credits (CR 9.12.2b)", () => {
    const start = contract(
      ..."corroder clot datasucker abaasy reaver".split(" "),
    );
    const picks = [
      "corroder-1",
      "clot-1",
      "datasucker-1",
      "abaasy-1",
      "reaver-1",
    ];
    const s = trash(start, picks);
    expect(atAction(s)).toBe(true);
    expect(s.runner.hand).toEqual([MARJANAH]);
    expect(s.runner.credits).toBe(start.runner.credits + 10);
  });

  it("choosing none trashes nothing and gains nothing (CR 9.12.2b)", () => {
    const start = contract("corroder");
    const s = trash(start, []);
    expect(s.runner.hand).toHaveLength(2);
    expect(s.runner.discardPile).toEqual(["freelance-coding-contract-1"]);
    expect(s.runner.credits).toBe(start.runner.credits);
  });
});

describe("Guinea Pig and The Noble Path trash the whole grip", () => {
  it("Guinea Pig: every other card of the grip is trashed with no choice, and the Runner gains 10 credits (CR 9.12.2a)", () => {
    const start = board({ grip: ["guinea-pig", "sure-gamble", "corroder"] });
    const s = onward(play(start, "guinea-pig-1"));
    expect(atAction(s)).toBe(true);
    expect(places(s)).toEqual({
      ...places(start),
      grip: [],
      heap: ["corroder-1", "guinea-pig-1", MARJANAH, "sure-gamble-1"],
    });
    expect(s.runner.credits).toBe(start.runner.credits - 4 + 10);
  });

  it("Guinea Pig: as the only card in the grip it can be played and still gains 10 credits (CR 1.2.4)", () => {
    const start = gripOf(board({ grip: ["guinea-pig"] }), "guinea-pig-1");
    const s = onward(play(start, "guinea-pig-1"));
    expect(s.runner.discardPile).toEqual(["guinea-pig-1"]);
    expect(s.runner.credits).toBe(start.runner.credits + 6);
  });

  for (const others of [["diesel-1", "sure-gamble-1"], []]) {
    it(`The Noble Path: with ${others.length} other cards in the grip it trashes them before the run, and Neural Katana's 3 net damage is prevented (CR 9.12.2a, 10.4.3)`, () => {
      const start = gripOf(
        board(
          {
            hq: ["neural-katana"],
            grip: ["the-noble-path", "sure-gamble", "diesel"],
          },
          { ice: [["neural-katana-1", "hq"]] },
        ),
        "the-noble-path-1",
        ...others,
      );
      const action = legalActions(start).find(
        (a) =>
          a.type === "play_event" &&
          a.cardId === "the-noble-path-1" &&
          a.serverId === "hq",
      );
      let s = walk(step(start, action!), (x) => !!x.run);
      expect(anyOrder(s.runner.discardPile)).toEqual(others);
      expect(s.runner.hand).toEqual([]);
      const phases = new Set<string>();
      s = walk(s, (x) => asks(x) || atAction(x), {
        rez: ["neural-katana-1"],
        record: (x) => {
          if (x.run) phases.add(x.run.phase);
        },
      });
      expect(phases).toContain("encounter_ice");
      expect(phases).toContain("success");
      expect(atAction(s)).toBe(true);
      expect(places(s)).toEqual({
        ...places(start),
        grip: [],
        heap: anyOrder([...others, "the-noble-path-1"]),
      });
    });
  }
});

describe("Capstone: Trash any number of cards from your grip. For each trashed card of which you have another copy installed, draw 1 card", () => {
  const capstone = () =>
    board(
      {
        grip: ["capstone", "corroder", "corroder", "corroder", "diesel"],
        stack: ["easy-mark"],
      },
      { rig: ["capstone-1", "corroder-1"] },
    );
  const use = (s: GameState, ...picks: string[]) => {
    s = onward(step(s, ability(s, "capstone-1")));
    for (const id of picks) s = choose(s, `choose-card:${id}`);
    return asks(s) ? choose(s, "choose-cards-done") : s;
  };

  it("the whole grip is offered to the Runner; 2 copies of an installed card and 1 other card trashed draw exactly 2 (CR 9.12.2b)", () => {
    const start = capstone();
    const open = onward(step(start, ability(start, "capstone-1")));
    expect(asked(open)).toEqual(["runner", "capstone-1"]);
    expect(ids(open)).toEqual(
      anyOrder([
        "choose-card:corroder-2",
        "choose-card:corroder-3",
        "choose-card:diesel-1",
        `choose-card:${MARJANAH}`,
        "choose-cards-done",
      ]),
    );
    const s = use(start, "corroder-2", "corroder-3", "diesel-1");
    expect(places(s)).toEqual({
      grip: ["easy-mark-1", "runner-fill-1", MARJANAH],
      stack: FILL.slice(1),
      heap: ["corroder-2", "corroder-3", "diesel-1"],
      rig: ["capstone-1", "corroder-1"],
      removed: [],
    });
    expect(s.runner.clicks).toBe(start.runner.clicks - 1);
    expect(s.runner.credits).toBe(start.runner.credits);
  });

  it("trashing no card, or only cards with no installed copy, draws nothing (CR 9.12.2b)", () => {
    const start = capstone();
    expect(places(use(start))).toEqual(places(start));
    expect(places(use(start, "diesel-1"))).toEqual({
      ...places(start),
      grip: ["corroder-2", "corroder-3", MARJANAH],
      heap: ["diesel-1"],
    });
  });
});

describe("Vera Ivanovna Shuyskaya: Whenever an agenda is scored or stolen, you may reveal the grip. Trash 1 card revealed this way", () => {
  const vera = (grip: readonly string[]) => {
    let s = newGame({
      hq: ["vera-ivanovna-shuyskaya", "hostile-takeover"],
      grip: ["sure-gamble", "diesel"],
      corpIdentity: "weyland-consortium-building-a-better-world",
    });
    s.corp.credits = 30; // pool only
    s = corpInstall(s, "vera-ivanovna-shuyskaya-1", "new");
    s = gripOf(rez(s, "vera-ivanovna-shuyskaya-1"), ...grip);
    return onward(installAndScore(s, "hostile-takeover-1"));
  };
  const GRIP = ["diesel-1", MARJANAH, "sure-gamble-1"];

  it("the Corp may reveal the grip, then picks 1 of the cards it was shown to trash (CR 1.21.3, 1.14.5a)", () => {
    const start = vera(GRIP);
    expect(asked(start)).toEqual(["corp", "vera-ivanovna-shuyskaya-1"]);
    expect(ids(start)).toEqual(["decline", "reveal-grip"]);
    let s = choose(start, "reveal-grip");
    expect(asked(s)).toEqual(["corp", "vera-ivanovna-shuyskaya-1"]);
    expect(ids(s)).toEqual(GRIP.map((id) => `trash-grip:${id}`));
    s = choose(s, "trash-grip:diesel-1");
    expect(places(s)).toEqual({
      ...places(start),
      grip: [MARJANAH, "sure-gamble-1"],
      heap: ["diesel-1"],
    });
    expect(atAction(s)).toBe(true);
  });

  it("declining reveals and trashes nothing (CR 9.6.9c)", () => {
    const start = vera(GRIP);
    const s = choose(start, "decline");
    expect(places(s)).toEqual(places(start));
    expect(engineIdView(s, "corp").reveals ?? []).toEqual([]);
    expect(atAction(s)).toBe(true);
  });

  it("with an empty grip nothing is trashed and the turn goes on (CR 1.2.4)", () => {
    let s = vera([]);
    if (asks(s)) s = choose(s, "reveal-grip");
    expect(atAction(s)).toBe(true);
    expect(s.runner.discardPile).toEqual([]);
  });
});

describe("Mystic Maemi: When your turn ends, if there are 3 or more hosted credits, you must trash 1 card from your grip at random or trash this resource", () => {
  /** The end of the Runner's third turn begun with Mystic Maemi installed. */
  const maemi = (begins: number, emptyGrip = false) => {
    let s = board(
      { grip: ["mystic-maemi", "sure-gamble", "diesel", "corroder"] },
      { rig: ["mystic-maemi-1"] },
    );
    for (let i = 0; i < begins; i++) s = endTurn(toCorpAction(s));
    expect(s.cards["mystic-maemi-1"]!.hostedCredits).toBe(begins);
    if (emptyGrip) gripOf(s);
    s.runner.clicks = 1; // pool only: the last click ends the turn
    s = step(s, { type: "basic_gain_credit" });
    return walk(s, (x) => asks(x) || (atAction(x) && x.activeSide === "corp"));
  };

  it("with 2 hosted credits nobody is asked and nothing is trashed (control, CR 9.6.6)", () => {
    const s = maemi(2);
    expect(atAction(s)).toBe(true);
    expect(places(s)).toMatchObject({ rig: ["mystic-maemi-1"], heap: [] });
  });

  it("with 3 the Runner picks which; trashing the resource leaves the grip alone and the turn ends (CR 9.12.3c)", () => {
    const start = maemi(3);
    expect(asked(start)).toEqual(["runner", "mystic-maemi-1"]);
    expect(ids(start)).toEqual(["trash-grip", "trash-self"]);
    const s = choose(start, "trash-self");
    expect(places(s)).toEqual({
      ...places(start),
      rig: [],
      heap: ["mystic-maemi-1"],
    });
    expect(s.activeSide).toBe("corp");
    expect(atAction(s)).toBe(true);
  });

  it.skip("with 3, trashing from the grip trashes exactly 1 card, asks nothing more that turn, and the turn ends (filed, area 11, CR 9.6.6, 9.6.8a)", () => {
    const start = maemi(3);
    const s = choose(start, "trash-grip");
    expect(s.runner.discardPile).toHaveLength(1);
    expect(s.runner.hand).toHaveLength(start.runner.hand.length - 1);
    expect(ids(s)).toEqual([]);
    expect(s.activeSide).toBe("corp");
    expect(s.cards["mystic-maemi-1"]!.hostedCredits).toBe(3);
  });

  it.skip("with 3 and an empty grip, only trashing the resource can be fully resolved, so it is the only choice (filed, area 11, CR 9.12.3c)", () => {
    const s = maemi(3, true);
    expect(ids(s)).not.toContain("trash-grip");
  });
});
