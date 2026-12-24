/**
 * The notes a run keeps on names of earlier objects (`runCardNames.ts`), one
 * helper at a time, on a run given the names it holds: which places name a card, who lost
 * track of it, and how the notes follow the fields. A card that changes zone
 * is a new object (CR 1.12.1), and a viewer who cannot follow it through a
 * hidden zone may not be told which card it is (CR 10.2.2a).
 *
 * run-names-no-moved-card.test.ts plays the same rule through whole games.
 */
import { describe, expect, it } from "vitest";
import type { GameState, ZoneId } from "../../../src/index.js";
import type {
  EarlierObjectName,
  RunState,
} from "../../../src/state/types/run.js";
import {
  carryEarlierNames,
  listCardInRun,
  nameCardInRun,
  namedAgainInRun,
  noteEarlierObject,
  objectNamedInRun,
  pairCardsInRun,
  settleEarlierObjects,
  withCardNamed,
  withoutLostCards,
} from "../../../src/state/visibility/runCardNames.js";
import { moveCard } from "../../../src/state/zones.js";
import { newGame, startRun } from "../../helpers/game.js";

const ICE = "ice-wall-1";
const OTHER = "enigma-1";
const EATER = "eater-1";
const CLOUD = "cloud-eater-1";

type Held = Partial<Record<keyof RunState, unknown>> & Record<string, unknown>;

/**
 * A run on HQ, which names no card yet, that is then given `held`, and
 * `notes` when there are any; Ice Wall is first put in `zone`.
 */
function game(
  held: Held,
  notes?: EarlierObjectName[],
  zone?: ZoneId,
): GameState {
  const s = startRun(
    newGame({
      hq: ["ice-wall", "enigma", "cloud-eater"],
      grip: ["eater"],
    }),
    "hq",
    "initiation",
    null,
  );
  if (zone) moveCard(s, ICE, zone);
  Object.assign(s.run!, held, notes ? { earlierObjectNames: notes } : {});
  return s;
}

/** The fields of a run that are not as it started with them. */
function given(run: RunState | null): Partial<RunState> {
  const start = game({}).run!;
  return Object.fromEntries(
    Object.entries(run!).filter(
      ([field, value]) =>
        JSON.stringify(value) !==
        JSON.stringify(start[field as keyof RunState]),
    ),
  );
}

const note = (
  place: string,
  cardId: string,
  count: number,
  lost: EarlierObjectName["lost"] = {},
): EarlierObjectName => ({ place, cardId, count, lost });

/** The notes once `card` has moved out of `zone`. */
function moved(s: GameState, card: string, zone: ZoneId): GameState {
  noteEarlierObject(s, { ...s.cards[card]!, zone });
  return s;
}

const notesOf = (s: GameState) => s.run!.earlierObjectNames;

describe("a card that moves: every name the run holds is of the earlier object", () => {
  it("counts the card's names at each place, and no other card's", () => {
    const s = game({
      lastPassedRezzedIceId: ICE,
      passedIceIds: [ICE, OTHER, ICE],
      encounter: { iceId: ICE, broken: [true] },
      queuedBreachesAfterCurrent: [
        { trashIceAtBreachEnd: ICE },
        { trashIceAtBreachEnd: ICE },
      ],
      pairs: { [ICE]: OTHER, [OTHER]: ICE },
      position: 1,
      phase: "movement",
      server: null,
    });
    const notes = notesOf(moved(s, ICE, "corp:hq"))!;
    expect(notes).toHaveLength(6);
    expect(notes).toEqual(
      expect.arrayContaining(
        (
          [
            ["lastPassedRezzedIceId", 1],
            ["passedIceIds[]", 2],
            ["encounter.iceId", 1],
            ["queuedBreachesAfterCurrent[].trashIceAtBreachEnd", 2],
            ["pairs{}", 1],
            ["pairs.*", 1],
          ] as const
        ).map(([place, n]) => note(place, ICE, n, { runner: n, spectator: n })),
      ),
    );
  });

  it.each([
    ["corp:hq", ICE, ["runner", "spectator"]],
    ["runner:grip", EATER, ["corp", "spectator"]],
    ["corp:rd", ICE, ["corp", "runner", "spectator"]],
    ["server:hq:ice", ICE, []],
  ] as const)("out of %s, %s is lost by %j", (zone, card, viewers) => {
    const s = moved(game({ passedIceIds: [card] }), card, zone);
    expect(notesOf(s)).toEqual([
      note(
        "passedIceIds[]",
        card,
        1,
        Object.fromEntries(viewers.map((viewer) => [viewer, 1])),
      ),
    ]);
  });

  it("the Runner accessing the card in HQ has not lost it (CR 7.1.2)", () => {
    const s = moved(game({ accessingCardId: ICE }), ICE, "corp:hq");
    expect(notesOf(s)).toEqual([
      note("accessingCardId", ICE, 1, { spectator: 1 }),
    ]);
  });

  it("does nothing with no run, and notes nothing for a card not named", () => {
    const none = { ...game({}), run: null };
    noteEarlierObject(none, none.cards[ICE]!);
    expect(none.run).toBeNull();
    const s = moved(game({ passedIceIds: [OTHER] }), ICE, "corp:hq");
    expect(s.run).not.toHaveProperty("earlierObjectNames");
  });

  it("finds an id inside a longer text, but not one that only ends or begins like it", () => {
    const texts: Array<[string, boolean]> = [
      [EATER, true],
      [`use-${EATER}`, true],
      [`${CLOUD}:${EATER}`, true],
      [CLOUD, false],
      [`use-${CLOUD}`, false],
      [`use-${EATER}0`, false],
      ["another text", false],
    ];
    for (const [text, named] of texts) {
      const s = moved(game({ text }), EATER, "runner:grip");
      expect(notesOf(s)?.length ?? 0, text).toBe(named ? 1 : 0);
    }
  });

  it("moved again: a viewer who lost it stays lost there, and other notes stay", () => {
    const others = [
      note("passedIceIds[]", OTHER, 1, { corp: 1 }),
      note("lastPassedRezzedIceId", OTHER, 1, { corp: 1 }),
    ];
    const s = game({ lastPassedRezzedIceId: ICE, passedIceIds: [ICE, ICE] }, [
      ...others,
      note("lastPassedRezzedIceId", ICE, 1),
      note("passedIceIds[]", ICE, 1, { runner: 1 }),
    ]);
    const notes = notesOf(moved(s, ICE, "server:hq:ice"))!;
    expect(notes).toHaveLength(4);
    expect(notes).toEqual(
      expect.arrayContaining([
        ...others,
        note("lastPassedRezzedIceId", ICE, 1),
        note("passedIceIds[]", ICE, 2, { runner: 1 }),
      ]),
    );
  });

  it("moved when no field names it any more: only its own notes go", () => {
    const other = note("passedIceIds[]", OTHER, 1, { corp: 1 });
    const s = game({ passedIceIds: [OTHER] }, [
      note("passedIceIds[]", ICE, 1, { runner: 1 }),
      other,
    ]);
    expect(notesOf(moved(s, ICE, "corp:hq"))).toEqual([other]);
  });
});

describe("once cards have settled", () => {
  /** `ICE` installed, where every viewer can follow it. */
  function settled(held: Held, notes: EarlierObjectName[], zone: ZoneId) {
    const s = game(held, notes, zone);
    settleEarlierObjects(s);
    return s;
  }

  it("a viewer who cannot follow the card where it is has lost it", () => {
    const held = { passedIceIds: [ICE, ICE] };
    const notes = [note("passedIceIds[]", ICE, 2, { spectator: 1 })];
    expect(notesOf(settled(held, notes, "server:hq:ice"))).toEqual(notes);
    expect(notesOf(settled(held, notes, "corp:hq"))).toEqual([
      note("passedIceIds[]", ICE, 2, { runner: 2, spectator: 2 }),
    ]);
  });

  it("a note counts no more names than the field still holds, and at most its own", () => {
    const s = settled(
      { passedIceIds: [ICE], accessedCardIds: [ICE, ICE, ICE] },
      [
        note("passedIceIds[]", ICE, 3, { runner: 3, spectator: 1 }),
        note("accessedCardIds[]", ICE, 2, { runner: 1 }),
      ],
      "server:hq:ice",
    );
    expect(notesOf(s)).toEqual([
      note("passedIceIds[]", ICE, 1, { runner: 1, spectator: 1 }),
      note("accessedCardIds[]", ICE, 2, { runner: 1 }),
    ]);
  });

  it("a name the field no longer holds, or of a card that is gone, is forgotten", () => {
    const kept = note("passedIceIds[]", ICE, 1, { runner: 1 });
    const gone = [
      note("lastPassedRezzedIceId", ICE, 1, { runner: 1 }),
      note("passedIceIds[]", "obj_gone", 1, { runner: 1 }),
    ];
    const held = { passedIceIds: [ICE, "obj_gone"] };
    const zone = "server:hq:ice";
    expect(notesOf(settled(held, [...gone, kept], zone))).toEqual([kept]);
    expect(settled(held, gone, zone).run).not.toHaveProperty(
      "earlierObjectNames",
    );
  });

  it("does nothing with no run or no notes", () => {
    const none = { ...game({}), run: null };
    settleEarlierObjects(none);
    expect(none.run).toBeNull();
    const s = game({ passedIceIds: [ICE] });
    settleEarlierObjects(s);
    expect(given(s.run)).toEqual({ passedIceIds: [ICE] });
  });
});

describe("a field that names the card as it is now", () => {
  it("nameCardInRun forgets the notes in the field, and only those", () => {
    const others = [
      note("lastPassedUnrezzedIceId", ICE, 1),
      note("passedIceIds[]", ICE, 1),
      note("x.lastPassedRezzedIceId", ICE, 1),
      note("lastPassedRezzedIceIdToo", ICE, 1),
    ];
    const { run } = game({}, [
      ...others,
      note("lastPassedRezzedIceId", OTHER, 1),
      note("lastPassedRezzedIceId.iceId", ICE, 1),
      note("lastPassedRezzedIceId[]", ICE, 1),
      note("lastPassedRezzedIceId{}", ICE, 1),
    ]);
    nameCardInRun(run!, "lastPassedRezzedIceId", ICE);
    expect(given(run)).toEqual({
      lastPassedRezzedIceId: ICE,
      earlierObjectNames: others,
    });
    const bare = game({}).run!;
    nameCardInRun(bare, "lastPassedRezzedIceId", ICE);
    expect(given(bare)).toEqual({ lastPassedRezzedIceId: ICE });
  });

  it("a list that holds each card once names it again after an earlier name", () => {
    const { run } = game({}, [
      note("elsewhere[]", ICE, 1),
      note("passedIceIds[]", OTHER, 1),
    ]);
    const named = (list?: string[]) =>
      withCardNamed(run!, "passedIceIds[]", list, ICE);
    expect(named()).toEqual([ICE]);
    // The notes are of another place and another card.
    expect(named([ICE, OTHER])).toEqual([ICE, OTHER]);
    const bare = game({}).run!;
    expect(withCardNamed(bare, "passedIceIds[]", [ICE], ICE)).toEqual([ICE]);
    run!.earlierObjectNames!.push(note("passedIceIds[]", ICE, 1));
    expect(named([ICE, OTHER])).toEqual([ICE, OTHER, ICE]);
    expect(named([ICE, OTHER, ICE])).toEqual([ICE, OTHER, ICE]);
  });

  it("listCardInRun does so for the run's own list", () => {
    const { run } = game({ breakersThatBroke: [EATER] }, [
      note("breakersThatBroke[]", EATER, 1),
    ]);
    listCardInRun(run!, "breakersThatBroke", EATER);
    listCardInRun(run!, "breakersThatBroke", EATER);
    expect(run!.breakersThatBroke).toEqual([EATER, EATER]);
  });

  it("namedAgainInRun forgets one card's note at one place", () => {
    const others = [note("x{}", OTHER, 1), note("y{}", ICE, 1)];
    const { run } = game({}, [...others, note("x{}", ICE, 1)]);
    expect(namedAgainInRun(run!, "x{}", ICE)).toBe(true);
    expect(run!.earlierObjectNames).toEqual(others);
    expect(namedAgainInRun(run!, "x{}", ICE)).toBe(false);
    expect(run!.earlierObjectNames).toEqual(others);
    const bare = game({}).run!;
    expect(namedAgainInRun(bare, "x{}", ICE)).toBe(false);
    expect(given(bare)).toEqual({});
  });

  it("objectNamedInRun gives the card only while it is the object named", () => {
    const { run } = game({ lastPassedRezzedIceId: ICE }, [
      note("lastPassedRezzedIceId", OTHER, 1),
      note("lastPassedUnrezzedIceId", ICE, 1),
    ]);
    expect(objectNamedInRun(run!, "lastPassedRezzedIceId")).toBe(ICE);
    run!.earlierObjectNames!.push(note("lastPassedRezzedIceId", ICE, 1));
    expect(objectNamedInRun(run!, "lastPassedRezzedIceId")).toBeUndefined();
    const bare = game({ lastPassedRezzedIceId: ICE }).run!;
    expect(objectNamedInRun(bare, "lastPassedRezzedIceId")).toBe(ICE);
    expect(objectNamedInRun(bare, "lastPassedUnrezzedIceId")).toBeUndefined();
  });
});

describe("pairCardsInRun", () => {
  const FIELD = "kgBreakerUsedOnIceIds";
  const [A, B, C] = ["a-1", "b-1", "c-1"];
  const others = [
    note(`${FIELD}.*`, OTHER, 2, { runner: 2 }),
    note("elsewhere.*", ICE, 2, { runner: 2 }),
  ];
  const pairs = { [A]: ICE, [B]: OTHER, [C]: ICE };

  it("pairs a card for the first time, with or without notes", () => {
    const { run } = game({});
    pairCardsInRun(run!, FIELD, A, ICE);
    pairCardsInRun(run!, FIELD, B, OTHER);
    expect(given(run)).toEqual({ [FIELD]: { [A]: ICE, [B]: OTHER } });
    pairCardsInRun(run!, FIELD, A, OTHER);
    expect(Object.entries(run![FIELD]!)).toEqual([
      [B, OTHER],
      [A, OTHER],
    ]);
  });

  it.each([
    ["the first name, of the earlier object", A, 0, { runner: 0 }],
    ["the last name, of the new object", C, 1, { runner: 1 }],
  ] as const)("replaces %s", (_, key, count, lost) => {
    const { run } = game({ [FIELD]: pairs }, [
      ...others,
      note(`${FIELD}.*`, ICE, 1, { runner: 1 }),
      note(`${FIELD}{}`, key, 1),
    ]);
    pairCardsInRun(run!, FIELD, key, OTHER);
    expect(run!.earlierObjectNames).toEqual([
      ...others,
      note(`${FIELD}.*`, ICE, count, lost),
    ]);
    expect(Object.keys(run![FIELD]!).at(-1)).toBe(key);
  });

  it("counts one name fewer for each viewer who lost that one", () => {
    const { run } = game({ [FIELD]: pairs }, [
      note(`${FIELD}.*`, ICE, 2, { runner: 1, spectator: 2 }),
    ]);
    pairCardsInRun(run!, FIELD, C, OTHER);
    expect(run!.earlierObjectNames).toEqual([
      note(`${FIELD}.*`, ICE, 1, { runner: 1, spectator: 1 }),
    ]);
  });
});

describe("carryEarlierNames", () => {
  it("copies the notes within `from`, in place of those within `to`", () => {
    const kept = [
      note("encounter", OTHER, 1),
      note("encounter.iceId", ICE, 1, { runner: 1 }),
      note("encounterToo", ICE, 1),
      note("suspendedEncounterToo", ICE, 1),
      note("passedIceIds[]", ICE, 2),
    ];
    const { run } = game({}, [
      ...kept,
      note("suspendedEncounter.iceId", OTHER, 1),
    ]);
    carryEarlierNames(run!, "encounter", "suspendedEncounter");
    expect(run!.earlierObjectNames).toEqual([
      ...kept,
      note("suspendedEncounter", OTHER, 1),
      note("suspendedEncounter.iceId", ICE, 1, { runner: 1 }),
    ]);
    const bare = game({}).run!;
    carryEarlierNames(bare, "encounter", "suspendedEncounter");
    expect(given(bare)).toEqual({});
  });
});

describe("withoutLostCards", () => {
  const shown = {
    list: [ICE, OTHER, ICE, ICE],
    one: ICE,
    text: `use-${ICE}`,
    nested: { list: [ICE, OTHER] },
    keys: { [ICE]: 1, [OTHER]: 2 },
    values: { [EATER]: ICE, [CLOUD]: ICE },
    count: 3,
    none: null,
  };
  const see = (notes: EarlierObjectName[] | undefined) =>
    withoutLostCards(game({}, notes), shown, "runner");

  it("takes the first names out at each place, and keeps the later ones", () => {
    expect(
      see([
        note("list[]", ICE, 2, { runner: 2 }),
        note("list[]", OTHER, 1, { runner: 1 }),
        note("text", ICE, 1, { runner: 1 }),
        note("nested.list[]", ICE, 1, { runner: 1 }),
        note("keys{}", ICE, 1, { runner: 1 }),
        note("values.*", ICE, 1, { runner: 1 }),
      ]),
    ).toEqual({
      ...shown,
      list: [null, null, null, ICE],
      text: "use-[hidden]",
      nested: { list: [null, OTHER] },
      keys: { [OTHER]: 2 },
      values: { [EATER]: null, [CLOUD]: ICE },
    });
  });

  it("counts the names under a key that is itself hidden", () => {
    expect(
      see([
        note("values{}", EATER, 1, { runner: 1 }),
        note("values.*", ICE, 1, { runner: 1 }),
      ]),
    ).toEqual({ ...shown, values: { [CLOUD]: ICE } });
  });

  it("gives back the same run when this viewer lost nothing", () => {
    expect(see(undefined)).toBe(shown);
    expect(
      see([
        note("one", ICE, 1, { spectator: 1 }),
        note("one", ICE, 1, { runner: 0 }),
      ]),
    ).toBe(shown);
    const none = { ...game({}), run: null };
    expect(withoutLostCards(none, shown, "runner")).toBe(shown);
  });
});
