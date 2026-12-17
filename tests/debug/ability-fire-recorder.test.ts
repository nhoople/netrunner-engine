/**
 * The ability fire recorder (src/debug/abilityFire.ts, CR audit tool 1.18) on
 * a small stand-in catalog, so each matching rule has a case: a record's
 * tree, the `if` the engine wraps around a record with a condition (no
 * supported card has one today), a `seq` of records, a primitive in one
 * record, a primitive shared by records with different instructions, and
 * records with the same instructions. tests/ability-fire/ checks the
 * recorder against the real catalog and the playouts; Stryker skips that
 * folder, so this file is what the mutation run of a pull request reads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gain = { op: "do", action: { kind: "gain_credits", amount: 2 } };
const draw = { op: "do", action: { kind: "draw_cards", amount: 1 } };
const endRun = { op: "do", action: { kind: "end_the_run" } };
const net = { op: "do", action: { kind: "net_damage", amount: 1 } };
const trash = { op: "do", action: { kind: "trash_program" } };
const click = { op: "do", action: { kind: "gain_clicks", amount: 1 } };
const threat = { op: "threat", level: 3 };

const catalog: Record<string, { abilities?: Record<string, unknown>[] }> = {
  alpha: {
    abilities: [
      { class: "paid", id: "alpha-gain", label: "Gain", instructions: gain },
      { class: "static", id: "alpha-static", instructions: draw },
      { class: "play", id: "alpha-empty" },
      {
        class: "conditional",
        label: "Alpha label",
        text: "Alpha text",
        trigger: "onScore",
        condition: threat,
        instructions: draw,
      },
      {
        class: "subroutine",
        text: "Alpha sub",
        instructions: { op: "seq", effects: [endRun, gain] },
      },
      { class: "play", instructions: click },
    ],
  },
  beta: {
    abilities: [
      { class: "subroutine", instructions: net },
      { class: "subroutine", instructions: net },
      // The same primitive twice in one record marks it once.
      { class: "paid", instructions: { op: "seq", effects: [trash, trash] } },
    ],
  },
  gamma: {},
  // One record, so no primitive in it is shared: a node that is no `do`
  // must add none.
  solo: {
    abilities: [
      {
        class: "paid",
        instructions: {
          op: "seq",
          effects: [{ op: "choose", action: draw.action, then: gain }],
        },
      },
    ],
  },
};

vi.mock("../../src/cards/load.js", () => ({
  getCardDef: (id: string) => catalog[id],
  supportedCardIds: () => ["solo", "gamma", "beta", "alpha"],
}));

type Recorder = typeof import("../../src/debug/abilityFire.js");
let rec: Recorder;

// The setup files have loaded the recorder with the real catalog. Each test
// loads it again, so it reads the stand-in and builds its list and index
// itself: the mutation run then credits each test with the code it runs.
beforeEach(async () => {
  vi.resetModules();
  rec = await import("../../src/debug/abilityFire.js");
});

type Ctx = Parameters<Recorder["noteAbilityTree"]>[0];

const ctxFor = (defId: string | undefined): Ctx =>
  ({
    state: { cards: { src: defId === undefined ? {} : { defId } } },
    sourceId: "src",
  }) as unknown as Ctx;

/** The keys `run` marks while a sink is open. */
function fires(run: () => void): string[] {
  const keys: string[] = [];
  rec.setAbilityFireSink((key) => keys.push(key));
  try {
    run();
  } finally {
    rec.setAbilityFireSink(null);
  }
  return keys;
}

afterEach(() => {
  rec.setAbilityFireSink(null);
});

describe("ability fire records (CR 9.5 to 9.8)", () => {
  it("lists each paid, conditional, play or subroutine record with instructions, in card then index order", () => {
    expect(rec.abilityFireRecords().map((r) => r.key)).toEqual([
      "alpha#0",
      "alpha#3",
      "alpha#4",
      "alpha#5",
      "beta#0",
      "beta#1",
      "beta#2",
      "solo#0",
    ]);
  });

  it("keeps each record's card, index, class, name, trigger, instructions and condition", () => {
    const [first, scored, sub] = rec.abilityFireRecords();
    expect(first).toEqual({
      key: "alpha#0",
      cardId: "alpha",
      index: 0,
      class: "paid",
      name: "alpha-gain",
      trigger: undefined,
      instructions: gain,
      condition: undefined,
    });
    expect(scored).toMatchObject({
      name: "Alpha label",
      trigger: "onScore",
      condition: threat,
      instructions: draw,
    });
    expect(sub?.name).toBe("Alpha sub");
    expect(rec.abilityFireRecords()[3]?.class).toBe("play");
    expect(rec.abilityFireRecords()[4]?.name).toBeUndefined();
  });

  it("hands out copies, so a caller cannot change the card definitions, and builds the list once", () => {
    const list = rec.abilityFireRecords();
    (list[0]!.instructions as { op: string }).op = "changed";
    (list[1]!.condition as { level: number }).level = 9;
    expect(gain.op).toBe("do");
    expect(threat.level).toBe(3);
    expect(rec.abilityFireRecords()).toBe(list);
  });
});

describe("canonicalTree", () => {
  it("gives the same string whatever order an object's keys are in, and keeps arrays in order", () => {
    expect(rec.canonicalTree({ b: 1, a: { d: [2, 1], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,1]},"b":1}',
    );
    expect(rec.canonicalTree({ a: { c: null, d: [2, 1] }, b: 1 })).toBe(
      rec.canonicalTree({ b: 1, a: { d: [2, 1], c: null } }),
    );
    expect(rec.canonicalTree([{ b: 1, a: 2 }])).toBe('[{"a":2,"b":1}]');
    expect(rec.canonicalTree("x")).toBe('"x"');
  });
});

describe("the sink", () => {
  it("returns the sink it replaces", () => {
    const first = () => {};
    expect(rec.setAbilityFireSink(first)).toBeNull();
    expect(rec.setAbilityFireSink(null)).toBe(first);
  });

  it("is closed while a paused function runs, and open again after it, even when it throws", () => {
    const outer = vi.fn();
    rec.setAbilityFireSink(outer);
    const inside = rec.abilityFirePaused(() => {
      rec.noteAbilityTree(ctxFor("alpha"), gain as never);
      return "done";
    });
    expect(inside).toBe("done");
    expect(outer).not.toHaveBeenCalled();
    expect(() =>
      rec.abilityFirePaused(() => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    rec.noteAbilityTree(ctxFor("alpha"), gain as never);
    expect(outer).toHaveBeenCalledWith("alpha#0");
    expect(rec.setAbilityFireSink(null)).toBe(outer);
  });

  it("runs a paused function when no sink is open, and leaves it closed", () => {
    expect(rec.abilityFirePaused(() => 7)).toBe(7);
    expect(rec.setAbilityFireSink(null)).toBeNull();
  });
});

describe("noteAbilityTree", () => {
  const tree = (effect: unknown, defId: string | undefined = "alpha") =>
    fires(() => rec.noteAbilityTree(ctxFor(defId), effect as never));

  it("marks the record whose instructions the tree is, whatever its key order", () => {
    expect(
      tree({ action: { amount: 2, kind: "gain_credits" }, op: "do" }),
    ).toEqual(["alpha#0"]);
  });

  it("marks a record with a condition from its instructions or from the if the engine wraps around them", () => {
    expect(tree(draw)).toEqual(["alpha#3"]);
    expect(tree({ op: "if", cond: threat, then: draw })).toEqual(["alpha#3"]);
    expect(
      tree({ op: "if", cond: { op: "threat", level: 2 }, then: draw }),
    ).toEqual([]);
    // A record with no condition has no if form.
    expect(tree({ op: "if", then: gain })).toEqual([]);
  });

  it("marks each record in a seq of them, and only the seq when it is itself a record", () => {
    expect(tree({ op: "seq", effects: [gain, draw] })).toEqual([
      "alpha#0",
      "alpha#3",
    ]);
    expect(tree({ op: "seq", effects: [endRun, gain] })).toEqual(["alpha#4"]);
    expect(tree({ op: "seq", effects: [endRun, net] })).toEqual([]);
  });

  it("marks every record with the same instructions on the card", () => {
    expect(tree(net, "beta")).toEqual(["beta#0", "beta#1"]);
  });

  it("marks nothing for a tree that is no record of the source card", () => {
    expect(tree(endRun)).toEqual([]);
    expect(tree(net)).toEqual([]);
    expect(tree(gain, "gamma")).toEqual([]);
    expect(tree(gain, "delta")).toEqual([]);
    expect(
      fires(() => rec.noteAbilityTree(ctxFor(undefined), gain as never)),
    ).toEqual([]);
    expect(
      fires(() =>
        rec.noteAbilityTree(
          { state: {}, sourceId: "src" } as unknown as Ctx,
          gain as never,
        ),
      ),
    ).toEqual([]);
    expect(
      fires(() =>
        rec.noteAbilityTree(
          { state: { cards: {} }, sourceId: "src" } as unknown as Ctx,
          gain as never,
        ),
      ),
    ).toEqual([]);
    expect(
      fires(() =>
        rec.noteAbilityTree(
          { sourceId: "src" } as unknown as Ctx,
          gain as never,
        ),
      ),
    ).toEqual([]);
  });

  it("records nothing with no sink open", () => {
    expect(() =>
      rec.noteAbilityTree(ctxFor("alpha"), gain as never),
    ).not.toThrow();
  });
});

describe("noteAbilityPrimitive", () => {
  const leaf = (action: unknown, defId = "alpha") =>
    fires(() => rec.noteAbilityPrimitive(ctxFor(defId), action as never));

  it("marks the one record a primitive appears in, at any depth of its tree", () => {
    expect(leaf(endRun.action)).toEqual(["alpha#4"]);
    expect(leaf(draw.action)).toEqual(["alpha#3"]);
    expect(leaf(trash.action, "beta")).toEqual(["beta#2"]);
    expect(leaf(gain.action, "solo")).toEqual(["solo#0"]);
  });

  it("marks nothing for a primitive shared by records with different instructions", () => {
    expect(leaf(gain.action)).toEqual([]);
  });

  it("marks every record with the same instructions that holds the primitive", () => {
    expect(leaf(net.action, "beta")).toEqual(["beta#0", "beta#1"]);
  });

  it("marks nothing for a primitive the card does not have, a node with no primitive, or another card", () => {
    expect(leaf({ kind: "end_the_run", extra: 1 })).toEqual([]);
    expect(leaf(undefined)).toEqual([]);
    expect(leaf(threat)).toEqual([]);
    expect(leaf(endRun.action, "beta")).toEqual([]);
    expect(leaf(endRun.action, "gamma")).toEqual([]);
    expect(leaf(draw.action, "solo")).toEqual([]);
    expect(leaf(undefined, "solo")).toEqual([]);
  });

  it("records nothing with no sink open", () => {
    expect(() =>
      rec.noteAbilityPrimitive(ctxFor("alpha"), endRun.action as never),
    ).not.toThrow();
  });
});
