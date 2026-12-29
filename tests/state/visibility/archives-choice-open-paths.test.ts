/**
 * The Corp choices fed by Archives (and HQ), on the paths the same-view
 * tests in tl-rulings-g4-same-views.test.ts do not walk: Archives with
 * nothing hidden, where every candidate is open information and the old
 * shortcuts stay (CR 10.2.3a), the exact "none" option a mandatory effect
 * offers when a card is hidden but none qualifies (CR 1.15.2e, 10.2.2b),
 * and the labels and effects of the real options.
 *
 * Each effect is evaluated on its own, from a state built with `putCard`.
 * A Corp card `putCard` places in Archives is facedown (CR 4.4.6c); a test
 * turns one faceup where a card the Runner trashed or accessed would be.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  createInitialState,
  crDataPresent,
  evalEffect,
  loadCardCatalog,
} from "../../../src/index.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import type { GameState } from "../../../src/state/types/game.js";
import {
  choiceCountHiddenFrom,
  corpCardsHiddenFromOpponent,
} from "../../../src/state/visibility/seatVisibility.js";
import { newRemote, putCard } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
  loadCardCatalog(true);
});

/** The Corp's turn, with `archives` in Archives: `[defId, faceup]`. */
function corpTurn(
  archives: ReadonlyArray<readonly [string, boolean]>,
  hq: readonly string[] = [],
): GameState {
  const s = createInitialState();
  s.activeSide = "corp";
  s.corp.clicks = 3;
  s.corp.credits = 5;
  for (const [defId, faceup] of archives) {
    putCard(s, defId, "corp:archives").faceup = faceup;
  }
  for (const defId of hq) putCard(s, defId, "corp:hq");
  return s;
}

/** Evaluate one primitive from the Corp identity, as the card's ability does. */
function run(s: GameState, action: Primitive): GameState {
  const r = evalEffect(
    { state: s, sourceId: s.corp.identityId },
    { op: "do", action },
  );
  expect(r.ok).toBe(true);
  return s;
}

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function options(s: GameState): Array<{ id: string; label: string }> {
  return (s.pendingChoice?.options ?? []).map(({ id, label }) => ({
    id,
    label,
  }));
}

describe("corpCardsHiddenFromOpponent and choiceCountHiddenFrom over Archives", () => {
  it("a facedown Archives card the Runner looked at is still hidden from a spectator (CR 1.21.2, 4.4.6c)", () => {
    const s = corpTurn([["hedge-fund", false]]);
    s.cards["hedge-fund-1"]!.lookedBy = "runner";
    expect(corpCardsHiddenFromOpponent(s, ["hedge-fund-1"])).toBe(true);
    s.cards["hedge-fund-1"]!.faceup = true;
    s.cards["hedge-fund-1"]!.lookedBy = undefined;
    expect(corpCardsHiddenFromOpponent(s, ["hedge-fund-1"])).toBe(false);
    expect(corpCardsHiddenFromOpponent(s, [])).toBe(false);
  });

  it("a choice that names a facedown Archives card is shown to the other seats with its count hidden, without the flag (CR 4.4.6c, 10.2.2b)", () => {
    const s = corpTurn([
      ["hedge-fund", false],
      ["ice-wall", true],
    ]);
    const choice = {
      sourceId: s.corp.identityId,
      options: [
        {
          id: "pick:hedge-fund-1",
          label: "a",
          effect: { op: "seq", effects: [] },
        },
        { id: "decline", label: "b", effect: { op: "seq", effects: [] } },
      ],
    } as const;
    for (const chooser of ["corp", "runner"] as const) {
      s.pendingChoice = { ...structuredClone(choice), chooser } as never;
      expect(choiceCountHiddenFrom(s, "spectator")).toBe(true);
    }
    s.pendingChoice = { ...structuredClone(choice), chooser: "corp" } as never;
    expect(choiceCountHiddenFrom(s, "runner")).toBe(true);
    // Over the faceup Ice Wall only, the count is open (CR 10.2.3a).
    s.pendingChoice = {
      ...structuredClone(choice),
      chooser: "corp",
      options: [
        {
          id: "pick:ice-wall-1",
          label: "a",
          effect: { op: "seq", effects: [] },
        },
      ],
    } as never;
    expect(choiceCountHiddenFrom(s, "runner")).toBe(false);
  });
});

describe("Nanisivik Grid, Regenesis and Plutus with nothing hidden in Archives (CR 10.2.3a)", () => {
  const cases = [
    {
      name: "Nanisivik Grid",
      action: { kind: "may_flip_archives_ice_resolve_subroutine" } as Primitive,
      candidate: "ice-wall",
    },
    {
      name: "Regenesis",
      action: {
        kind: "score_facedown_agenda_from_archives_if_clean",
      } as Primitive,
      candidate: "hostile-takeover",
    },
    {
      name: "Plutus",
      action: { kind: "may_play_transaction_from_archives" } as Primitive,
      candidate: "hedge-fund",
    },
  ];
  for (const c of cases) {
    it(`${c.name}: Archives all faceup with no candidate, nothing is asked`, () => {
      const s = run(corpTurn([["enigma", true]]), c.action);
      expect(s.pendingChoice).toBeNull();
    });

    it(`${c.name}: a facedown candidate, the Corp is asked with the count hidden`, () => {
      const s = run(corpTurn([[c.candidate, false]]), c.action);
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(s.pendingChoice?.optionCountHidden).toBe(true);
      expect(options(s).some((o) => o.id.includes(`${c.candidate}-1`))).toBe(
        true,
      );
    });
  }

  it("Plutus: a faceup transaction with nothing hidden is offered in the open", () => {
    const s = run(corpTurn([["hedge-fund", true]]), {
      kind: "may_play_transaction_from_archives",
    });
    expect(s.pendingChoice?.optionCountHidden).toBeUndefined();
    expect(options(s)).toEqual([
      { id: "decline", label: "Decline" },
      { id: "hedge-fund-1", label: "Play Hedge Fund from Archives" },
    ]);
  });
});

describe("Bryan Stinson: play a transaction from Archives (CR 1.15.2e, 10.2.2b)", () => {
  const play: Primitive = { kind: "play_archives_transaction" };

  it("Archives all faceup with no transaction: nothing is asked", () => {
    const s = run(corpTurn([["ice-wall", true]]), play);
    expect(s.pendingChoice).toBeNull();
  });

  it('only a facedown Ice Wall: the one option is the exact "none", which changes nothing', () => {
    let s = run(corpTurn([["ice-wall", false]]), play);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    expect(options(s)).toEqual([
      { id: "none", label: "No transaction in Archives" },
    ]);
    const credits = s.corp.credits;
    s = choose(s, "none");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
  });

  it("a faceup Hedge Fund: the option plays it ignoring costs and removes it from the game", () => {
    let s = run(corpTurn([["hedge-fund", true]]), play);
    expect(s.pendingChoice?.optionCountHidden).toBeUndefined();
    expect(options(s)).toEqual([
      {
        id: "bryan-tx:hedge-fund-1",
        label: "Play Hedge Fund ignoring costs (RFG)",
      },
    ]);
    s = choose(s, "bryan-tx:hedge-fund-1");
    expect(s.cards["hedge-fund-1"]!.zone).toBe("removed-from-game");
    expect(s.corp.discardPile).toEqual([]);
    expect(s.removedFromGame).toEqual(["hedge-fund-1"]);
  });
});

describe("Clone Suffrage Movement: add an operation from Archives to HQ (CR 10.2.2b, 10.2.3a)", () => {
  const add: Primitive = { kind: "may_add_operation_from_archives_to_hq" };

  it("Archives all faceup with no operation: nothing is asked", () => {
    const s = run(corpTurn([["ice-wall", true]]), add);
    expect(s.pendingChoice).toBeNull();
  });

  it("one faceup operation and nothing hidden: it is added without a pick", () => {
    const s = run(corpTurn([["hedge-fund", true]]), add);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
  });

  it("two faceup operations: the Corp picks one, by title", () => {
    let s = run(
      corpTurn([
        ["hedge-fund", true],
        ["beanstalk-royalties", true],
      ]),
      add,
    );
    expect(s.pendingChoice?.optionCountHidden).toBeUndefined();
    expect(options(s)).toEqual([
      { id: "csm:hedge-fund-1", label: "Add Hedge Fund to HQ" },
      {
        id: "csm:beanstalk-royalties-1",
        label: "Add Beanstalk Royalties to HQ",
      },
    ]);
    s = choose(s, "csm:beanstalk-royalties-1");
    expect(s.corp.hand).toEqual(["beanstalk-royalties-1"]);
  });

  it('only a facedown Ice Wall: the one option is the exact "none", which changes nothing', () => {
    let s = run(corpTurn([["ice-wall", false]]), add);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    expect(options(s)).toEqual([
      { id: "none", label: "No operation in Archives" },
    ]);
    s = choose(s, "none");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual([]);
    expect(s.corp.discardPile).toEqual(["ice-wall-1"]);
  });
});

describe("Drudge Work: reveal an agenda from HQ or Archives (CR 1.15.2e, 10.2.2b)", () => {
  const reveal: Primitive = {
    kind: "reveal_agenda_hq_or_archives_gain_ap_shuffle",
  };

  it("HQ empty and Archives all faceup with no agenda: nothing is asked", () => {
    const s = run(corpTurn([["ice-wall", true]]), reveal);
    expect(s.pendingChoice).toBeNull();
  });

  it("one faceup agenda and nothing hidden: it is revealed and shuffled into R&D without a pick", () => {
    const s = run(corpTurn([["hostile-takeover", true]]), reveal);
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toContain("hostile-takeover-1");
    expect(s.corp.credits).toBe(5 + 1);
  });

  it("two faceup agendas and nothing hidden: the Corp picks one, in the open", () => {
    const s = run(
      corpTurn([
        ["hostile-takeover", true],
        ["project-atlas", true],
      ]),
      reveal,
    );
    expect(s.pendingChoice?.optionCountHidden).toBeUndefined();
    expect(options(s).map((o) => o.id)).toEqual([
      "drudge-agenda:hostile-takeover-1",
      "drudge-agenda:project-atlas-1",
    ]);
  });

  it('only a facedown card in HQ: the one option is the exact "none", which changes nothing', () => {
    let s = run(corpTurn([], ["ice-wall"]), reveal);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    expect(options(s)).toEqual([
      { id: "none", label: "No agenda in HQ or Archives" },
    ]);
    s = choose(s, "none");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(5);
    expect(s.corp.hand).toEqual(["ice-wall-1"]);
  });

  it("an agenda in HQ: its option reveals it, gains its points and shuffles it into R&D, and nothing more is asked", () => {
    let s = run(corpTurn([], ["hostile-takeover", "ice-wall"]), reveal);
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
    expect(options(s)).toEqual([
      {
        id: "drudge-agenda:hostile-takeover-1",
        label: "Reveal Hostile Takeover (gain 1¢)",
      },
    ]);
    s = choose(s, "drudge-agenda:hostile-takeover-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(5 + 1);
    expect(s.corp.deck).toContain("hostile-takeover-1");
    expect(s.corp.hand).toEqual(["ice-wall-1"]);
  });
});

describe("Attitude Adjustment: reveal up to 2 agendas from HQ or Archives (CR 10.2.2b, 10.2.3a)", () => {
  const reveal = (max: number): Primitive => ({
    kind: "may_reveal_shuffle_agendas_into_rd",
    max,
    creditsEach: 2,
  });

  it("up to 0: nothing is asked, even with an agenda there", () => {
    const s = corpTurn([["hostile-takeover", true]]);
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      { op: "do", action: reveal(0) },
    );
    expect(r).toEqual({ ok: true });
    expect(s.pendingChoice).toBeNull();
  });

  it("HQ empty and Archives all faceup with no agenda: nothing is asked", () => {
    const s = run(corpTurn([["ice-wall", true]]), reveal(2));
    expect(s.pendingChoice).toBeNull();
  });

  it("two faceup agendas: both offered in the open with Done; the first pick offers the other; Done shuffles them", () => {
    let s = run(
      corpTurn([
        ["hostile-takeover", true],
        ["project-atlas", true],
      ]),
      reveal(2),
    );
    expect(s.pendingChoice?.optionCountHidden).toBeUndefined();
    expect(options(s)).toEqual([
      { id: "done-agendas", label: "Done" },
      {
        id: "shuffle-agenda:hostile-takeover-1",
        label: "Reveal Hostile Takeover and shuffle into R&D",
      },
      {
        id: "shuffle-agenda:project-atlas-1",
        label: "Reveal Project Atlas and shuffle into R&D",
      },
    ]);
    s = choose(s, "shuffle-agenda:hostile-takeover-1");
    // The credits come after both reveals (CR 9.11.3).
    expect(s.corp.credits).toBe(5);
    expect(options(s).map((o) => o.id)).toEqual([
      "done-agendas",
      "shuffle-agenda:project-atlas-1",
    ]);
    s = choose(s, "shuffle-agenda:project-atlas-1");
    // Two picks of up to 2: nothing more is asked.
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.credits).toBe(5 + 4);
    expect(s.corp.deck).toEqual(
      expect.arrayContaining(["hostile-takeover-1", "project-atlas-1"]),
    );
  });

  it("one faceup agenda, up to 2: after it is picked nothing is left and nothing is hidden, so nothing more is asked", () => {
    let s = run(corpTurn([["hostile-takeover", true]]), reveal(2));
    const deck = s.corp.deck.length;
    s = choose(s, "shuffle-agenda:hostile-takeover-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toContain("hostile-takeover-1");
    expect(s.corp.deck).toHaveLength(deck + 1);
  });

  it("three faceup agendas, up to 2: after two picks nothing more is asked and the third stays in Archives", () => {
    let s = run(
      corpTurn([
        ["hostile-takeover", true],
        ["project-atlas", true],
        ["hostile-takeover", true],
      ]),
      reveal(2),
    );
    s = choose(s, "shuffle-agenda:hostile-takeover-1");
    s = choose(s, "shuffle-agenda:project-atlas-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.discardPile).toEqual(["hostile-takeover-2"]);
  });

  it("Done straight away shuffles nothing into R&D", () => {
    let s = run(corpTurn([["hostile-takeover", true]]), reveal(2));
    const deck = [...s.corp.deck];
    s = choose(s, "done-agendas");
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.deck).toEqual(deck);
    expect(s.corp.discardPile).toEqual(["hostile-takeover-1"]);
  });
});

describe("Queen's Gambit's labels (CR 1.21.2, 10.2.2a)", () => {
  it("names an unrezzed card the Runner has looked at by its title", () => {
    const s = createInitialState();
    const remote = newRemote(s);
    putCard(s, "pad-campaign", `server:${remote}:root` as never);
    s.cards["pad-campaign-1"]!.lookedBy = "runner";
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      { op: "do", action: { kind: "place_up_to", max: 1, creditsPer: 1 } },
    );
    expect(r.ok).toBe(true);
    expect(options(s).map((o) => o.label)).toContain(
      "Place 1 on PAD Campaign (gain 1¢)",
    );
  });
});
