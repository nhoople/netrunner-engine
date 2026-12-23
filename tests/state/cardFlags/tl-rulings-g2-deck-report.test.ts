/**
 * TL-rulings batch G2: deck construction through the engine's exported deck
 * report (CR 1.4, 2.11, 2.12, 2.14). Every expected value comes from the CR
 * and the printed cards, quoted beside each test.
 *
 * The report takes one entry per card in the deck (DeckEntry). Each entry
 * for a card under test is written from its printed text. In-faction cards
 * are given influence 0, since only out-of-faction cards count against the
 * limit (CR 1.4.5). Cards that begin the game outside the deck (Adam's
 * starting directives, extra identities) are not entries (CR 1.4.3a). The
 * filler cards are real cards from the pinned catalog, one copy each, all
 * in-faction or neutral at 0 influence, so they add no influence and no copy
 * limit question.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  cardsDataPresent,
  deckbuildingReport,
  loadCardCatalog,
} from "../../../src/index.js";
import type {
  DeckEntry,
  DeckIdentity,
  DeckbuildingReport,
} from "../../../src/index.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertCardsPinnedTag("v1.148.10");
});

const NEUTRAL = new Set(["neutral-corp", "neutral-runner"]);

/**
 * `n` different real cards of `faction` and one of `types`, one copy each,
 * at influence 0: in the identity's faction, or neutral with a printed
 * influence of 0. Alliance cards and cards with a printed copy limit other
 * than 3 are left out, as are the ids in `except`.
 */
function filler(
  faction: string,
  types: readonly string[],
  n: number,
  except: readonly string[] = [],
): DeckEntry[] {
  const skip = new Set(except);
  const out: DeckEntry[] = [];
  const defs = [...loadCardCatalog().values()].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  for (const def of defs) {
    if (out.length === n) break;
    if (def.faction !== faction || !types.includes(def.type)) continue;
    if (skip.has(def.id)) continue;
    if ((def.subtypes ?? []).includes("alliance")) continue;
    if ((def.deckLimit ?? 3) !== 3) continue;
    if (NEUTRAL.has(faction) && (def.influence ?? 0) !== 0) continue;
    out.push({ defId: def.id, faction, type: def.type, influence: 0 });
  }
  if (out.length < n) {
    throw new Error(`only ${out.length} ${faction} filler cards, need ${n}`);
  }
  return out;
}

function copies(n: number, entry: DeckEntry): DeckEntry[] {
  return Array.from({ length: n }, () => ({ ...entry }));
}

/** An in-faction (or no-influence-value) agenda, as printed. */
function agenda(
  defId: string,
  faction: string,
  agendaPoints: number,
  n = 1,
): DeckEntry[] {
  return copies(n, { defId, faction, type: "agenda", agendaPoints });
}

/** The report finds nothing wrong with the deck (CR 1.4.2). */
function accepted(report: DeckbuildingReport): boolean {
  return (
    report.overLimit.length === 0 &&
    !report.underMinimum &&
    !report.overInfluence &&
    !report.agendaOutOfRange
  );
}

// Identities, from their printed boxes (CR 2.11.1, 2.12.1).
const NBN_MAKING_NEWS: DeckIdentity = {
  side: "corp",
  faction: "nbn",
  minimumDeckSize: 45,
  influenceLimit: 15,
};
const HB_ETF: DeckIdentity = {
  side: "corp",
  faction: "haas-bioroid",
  minimumDeckSize: 45,
  influenceLimit: 15,
};
// Ampère prints a minimum deck size of 45 and no influence limit.
const AMPERE: DeckIdentity = {
  side: "corp",
  faction: "neutral-corp",
  minimumDeckSize: 45,
};
const KATE: DeckIdentity = {
  side: "runner",
  faction: "shaper",
  minimumDeckSize: 45,
  influenceLimit: 15,
};
const ADAM: DeckIdentity = {
  side: "runner",
  faction: "adam",
  minimumDeckSize: 45,
  influenceLimit: 25,
};

// Printed: "This card costs 0 influence if you have 6 or more non-alliance
// [haas-bioroid] cards in your deck." Jeeves prints influence 3, Product
// Recall 2; Eli 1.0 and Bumi 1.0 print influence 1.
const JEEVES: DeckEntry = {
  defId: "jeeves-model-bioroids",
  faction: "haas-bioroid",
  type: "asset",
  influence: 3,
  zeroInfluenceIfNonAllianceFactionCardsGte: 6,
};
const PRODUCT_RECALL: DeckEntry = {
  defId: "product-recall",
  faction: "haas-bioroid",
  type: "operation",
  influence: 2,
  zeroInfluenceIfNonAllianceFactionCardsGte: 6,
};
const ELI: DeckEntry = {
  defId: "eli-1-0",
  faction: "haas-bioroid",
  type: "ice",
  influence: 1,
};
const BUMI: DeckEntry = {
  defId: "bumi-1-0",
  faction: "haas-bioroid",
  type: "ice",
  influence: 1,
};

/** NBN agendas worth 20 points, 10 cards (CR 1.4.6b for 45 to 49 cards). */
const NBN_AGENDAS: DeckEntry[] = [
  ...agenda("astroscript-pilot-program", "nbn", 2, 3),
  ...agenda("better-citizen-program", "nbn", 2, 3),
  ...agenda("embedded-reporting", "nbn", 2, 3),
  ...agenda("artificial-cryptocrash", "nbn", 2, 1),
];

function makingNewsDeck(bumis: number): DeckEntry[] {
  const hb = [
    JEEVES,
    PRODUCT_RECALL,
    ...copies(3, ELI),
    ...copies(bumis, BUMI),
  ];
  return [
    ...hb,
    ...NBN_AGENDAS,
    ...filler(
      "nbn",
      ["asset", "ice", "operation", "upgrade"],
      45 - 10 - hb.length,
    ),
  ];
}

describe("G2-1: alliance cards do not count toward their own threshold (CR 2.14.3, 1.2.1)", () => {
  // TL-rulings finding: the deck report gives 5, not 10: it zeroes Jeeves
  // and Product Recall with only 5 non-alliance HB cards in the deck. The
  // entry cannot say which cards are alliance or which faction to count, so
  // this is the alliance cards counted toward their own threshold or the
  // faction left unread (findings row 618), CR 2.14.3.
  it.skip("Jeeves Model Bioroids and Product Recall keep their influence in an NBN deck with only 5 non-alliance HB cards: 3 + 2 + 3 Eli + 2 Bumi = 10 (CR 2.14.3; filed, cut C)", () => {
    const report = deckbuildingReport(makingNewsDeck(2), NBN_MAKING_NEWS);
    expect(report.deckSize).toBe(45);
    // Five non-alliance HB cards (3 Eli 1.0, 2 Bumi 1.0): under 6, so
    // Jeeves (3) and Product Recall (2) cost their printed influence.
    // Counting the two alliance cards themselves would make 7 and give 5.
    expect(report.influence).toBe(10);
  });

  it("control: with 6 non-alliance HB cards (3 Eli, 3 Bumi) both cost 0, so the influence is 6 (CR 2.14.3)", () => {
    const report = deckbuildingReport(makingNewsDeck(3), NBN_MAKING_NEWS);
    expect(report.deckSize).toBe(45);
    expect(report.influence).toBe(6);
  });
});

/** HB agendas worth 20 points, 10 cards. */
const HB_AGENDAS: DeckEntry[] = [
  ...agenda("accelerated-beta-test", "haas-bioroid", 2, 3),
  ...agenda("efficiency-committee", "haas-bioroid", 2, 3),
  ...agenda("project-wotan", "haas-bioroid", 3, 2),
  ...agenda("research-grant", "haas-bioroid", 1, 2),
];
const HB_REST = filler(
  "haas-bioroid",
  ["asset", "ice", "operation", "upgrade"],
  35,
);

/** HB_AGENDAS with the first copy of `out` replaced by `incoming`. */
function swapAgenda(out: string, incoming: DeckEntry): DeckEntry[] {
  const at = HB_AGENDAS.findIndex((e) => e.defId === out);
  const agendas = [...HB_AGENDAS];
  agendas.splice(at, 1, incoming);
  return [...agendas, ...HB_REST];
}

describe("G2-2: an out-of-faction card with no influence value is never legal (CR 2.14.2, 1.4.4)", () => {
  it("control: the HB: Engineering the Future deck (45 cards, 20 points, all in faction) is accepted with influence 0 (CR 1.4)", () => {
    const report = deckbuildingReport([...HB_AGENDAS, ...HB_REST], HB_ETF);
    expect(report.deckSize).toBe(45);
    expect(report.agendaPoints).toBe(20);
    expect(report.influence).toBe(0);
    expect(accepted(report)).toBe(true);
  });

  // TL-rulings finding: the deck report accepts an HB deck holding Nisei MK
  // II, a Jinteki agenda with no influence value; it has no check for an
  // out-of-faction card that lacks an influence cost, CR 1.4.4, 2.14.2.
  it.skip("(a) the same deck with one Accelerated Beta Test swapped for Nisei MK II (Jinteki, no influence value) is not legal, whatever its influence total (CR 2.14.2, 1.4.4; filed, cut C)", () => {
    const nisei: DeckEntry = {
      defId: "nisei-mk-ii",
      faction: "jinteki",
      type: "agenda",
      agendaPoints: 2,
    };
    const report = deckbuildingReport(
      swapAgenda("accelerated-beta-test", nisei),
      HB_ETF,
    );
    expect(report.deckSize).toBe(45);
    expect(report.agendaPoints).toBe(20);
    expect(accepted(report)).toBe(false);
  });

  it("(b) the same deck with one Project Wotan swapped for Vanity Project (neutral, influence 1) is legal and adds 1 influence (CR 2.14.1, 1.4.5)", () => {
    const vanity: DeckEntry = {
      defId: "vanity-project",
      faction: "neutral-corp",
      type: "agenda",
      agendaPoints: 4,
      influence: 1,
    };
    const report = deckbuildingReport(
      swapAgenda("project-wotan", vanity),
      HB_ETF,
    );
    expect(report.deckSize).toBe(45);
    expect(report.agendaPoints).toBe(21);
    expect(report.influence).toBe(1);
    expect(accepted(report)).toBe(true);
  });
});

describe("G2-3: neutral alliance cards and the deck they are in (CR 2.14.3, 1.4.3a)", () => {
  // Each prints influence 2; 3 copies cost 6 unless the condition holds.
  const MUMBA: DeckEntry = {
    defId: "mumba-temple",
    faction: "neutral-corp",
    type: "asset",
    influence: 2,
    // "This card costs 0 influence if you have 15 or fewer ice in your deck."
    zeroInfluenceIfIceInDeckLte: 15,
  };
  const MUSEUM: DeckEntry = {
    defId: "museum-of-history",
    faction: "neutral-corp",
    type: "asset",
    influence: 2,
    // "This asset costs 0 influence if you have 50 or more cards in your deck."
    zeroInfluenceIfCardsInDeckGte: 50,
  };
  const TOUR: DeckEntry = {
    defId: "mumbad-virtual-tour",
    faction: "neutral-corp",
    type: "upgrade",
    influence: 2,
    // "This upgrade costs 0 influence if you have 7 or more assets in your deck."
    zeroInfluenceIfAssetsInDeckGte: 7,
  };

  function mumbaDeck(ice: number): DeckEntry[] {
    return [
      ...copies(3, MUMBA),
      ...HB_AGENDAS,
      ...filler("haas-bioroid", ["ice"], ice),
      ...filler("haas-bioroid", ["operation", "upgrade"], 45 - 13 - ice),
    ];
  }

  function museumDeck(size: number): DeckEntry[] {
    return [
      ...copies(3, MUSEUM),
      ...HB_AGENDAS,
      ...filler(
        "haas-bioroid",
        ["asset", "ice", "operation", "upgrade"],
        size - 13,
      ),
    ];
  }

  function tourDeck(assets: number): DeckEntry[] {
    return [
      ...copies(3, TOUR),
      ...HB_AGENDAS,
      ...filler("haas-bioroid", ["asset"], assets),
      ...filler("haas-bioroid", ["ice", "operation"], 45 - 13 - assets),
    ];
  }

  it("Mumba Temple, Museum of History and Mumbad Virtual Tour each cost 0 at their threshold and 6 for 3 copies one short of it (CR 2.14.3; the identity and the Tours are not counted, CR 1.4.3a)", () => {
    // Mumba Temple: 15 ice is "15 or fewer"; 16 is not.
    expect(deckbuildingReport(mumbaDeck(15), HB_ETF).influence).toBe(0);
    expect(deckbuildingReport(mumbaDeck(16), HB_ETF).influence).toBe(6);

    // Museum of History: 50 deck cards, the identity not among them
    // (CR 1.4.3a), is "50 or more"; 49 is not.
    const fifty = deckbuildingReport(museumDeck(50), HB_ETF);
    expect(fifty.deckSize).toBe(50);
    expect(fifty.influence).toBe(0);
    const fortyNine = deckbuildingReport(museumDeck(49), HB_ETF);
    expect(fortyNine.deckSize).toBe(49);
    expect(fortyNine.influence).toBe(6);

    // Mumbad Virtual Tour: 7 assets is "7 or more"; 6 is not. The Tours are
    // upgrades, so they are not among the assets.
    expect(deckbuildingReport(tourDeck(7), HB_ETF).influence).toBe(0);
    expect(deckbuildingReport(tourDeck(6), HB_ETF).influence).toBe(6);
  });
});

describe("G2-4: the influence limit is a ceiling the total may reach (CR 1.4.5, 2.12.1)", () => {
  // Printed influence: Desperado (criminal) 3, Corroder (anarch) 2,
  // Datasucker (anarch) 1. Kate is a shaper with influence limit 15.
  const DESPERADO: DeckEntry = {
    defId: "desperado",
    faction: "criminal",
    type: "hardware",
    influence: 3,
  };
  const CORRODER: DeckEntry = {
    defId: "corroder",
    faction: "anarch",
    type: "program",
    influence: 2,
  };
  const DATASUCKER: DeckEntry = {
    defId: "datasucker",
    faction: "anarch",
    type: "program",
    influence: 1,
  };
  const SHAPER = ["event", "hardware", "program", "resource"];

  it('a Kate "Mac" McCaffrey deck with exactly 15 out-of-faction influence is legal; 16 is not (CR 1.4.5)', () => {
    const fifteen = deckbuildingReport(
      [
        ...copies(3, DESPERADO),
        ...copies(3, CORRODER),
        ...filler("shaper", SHAPER, 39),
      ],
      KATE,
    );
    expect(fifteen.deckSize).toBe(45);
    expect(fifteen.influence).toBe(15);
    expect(fifteen.overInfluence).toBe(false);
    expect(accepted(fifteen)).toBe(true);

    const sixteen = deckbuildingReport(
      [
        ...copies(3, DESPERADO),
        ...copies(3, CORRODER),
        DATASUCKER,
        ...filler("shaper", SHAPER, 38),
      ],
      KATE,
    );
    expect(sixteen.deckSize).toBe(45);
    expect(sixteen.influence).toBe(16);
    expect(sixteen.overInfluence).toBe(true);
    expect(accepted(sixteen)).toBe(false);
  });
});

describe("G2-5: Ampère's printed deckbuilding text overrides the rules (CR 1.2.1, 1.4.7, 2.14.2)", () => {
  // "Your deck cannot include more than 1 copy of any card. Your deck may
  // include up to 2 different agenda cards from each Corp faction."
  // Two different 2-point agendas from each of the four factions (16 points,
  // Nisei MK II among them), then neutral agendas to 20 (CR 1.4.6b).
  const FACTION_AGENDAS: DeckEntry[] = [
    ...agenda("nisei-mk-ii", "jinteki", 2),
    ...agenda("braintrust", "jinteki", 2),
    ...agenda("accelerated-beta-test", "haas-bioroid", 2),
    ...agenda("efficiency-committee", "haas-bioroid", 2),
    ...agenda("astroscript-pilot-program", "nbn", 2),
    ...agenda("better-citizen-program", "nbn", 2),
    ...agenda("armed-intimidation", "weyland-consortium", 2),
    ...agenda("armored-servers", "weyland-consortium", 2),
  ];
  const NEUTRAL_AGENDAS: DeckEntry[] = [
    ...agenda("private-security-force", "neutral-corp", 2),
    ...agenda("false-lead", "neutral-corp", 1),
    ...agenda("chronos-project", "neutral-corp", 1),
  ];
  const HEDGE_FUND: DeckEntry = {
    defId: "hedge-fund",
    faction: "neutral-corp",
    type: "operation",
    influence: 0,
  };
  const REST = [
    HEDGE_FUND,
    ...filler("neutral-corp", ["asset", "ice", "operation", "upgrade"], 33, [
      "hedge-fund",
    ]),
  ];

  it("control: 45 different cards, two agendas from each Corp faction (Nisei MK II among them) and 20 points, is legal", () => {
    const report = deckbuildingReport(
      [...FACTION_AGENDAS, ...NEUTRAL_AGENDAS, ...REST],
      AMPERE,
    );
    expect(report.deckSize).toBe(45);
    expect(report.agendaPoints).toBe(20);
    expect(accepted(report)).toBe(true);
  });

  // TL-rulings finding: the deck report has no way to know Ampère's printed
  // limits (DeckIdentity carries no copy limit or per-faction agenda limit),
  // so it accepts a third Jinteki agenda and a second copy of Hedge Fund,
  // CR 1.2.1, 1.4.7.
  it.skip("Ampère: a third different Jinteki agenda, or a second copy of any card (Hedge Fund), makes the deck illegal (CR 1.2.1, 1.4.7; filed, cut C)", () => {
    // Private Security Force (2) out, a third Jinteki 2-point agenda in.
    const thirdJinteki = deckbuildingReport(
      [
        ...FACTION_AGENDAS,
        ...agenda("blood-in-the-water", "jinteki", 2),
        ...NEUTRAL_AGENDAS.filter((e) => e.defId !== "private-security-force"),
        ...REST,
      ],
      AMPERE,
    );
    expect(thirdJinteki.deckSize).toBe(45);
    expect(thirdJinteki.agendaPoints).toBe(20);
    expect(accepted(thirdJinteki)).toBe(false);

    // One filler card out, a second Hedge Fund in.
    const twoHedgeFunds = deckbuildingReport(
      [
        ...FACTION_AGENDAS,
        ...NEUTRAL_AGENDAS,
        HEDGE_FUND,
        ...REST.slice(0, -1),
      ],
      AMPERE,
    );
    expect(twoHedgeFunds.deckSize).toBe(45);
    expect(twoHedgeFunds.overLimit).toContain("hedge-fund");
  });
});

describe("G2-6: Adam's starting directives are not part of the deck (CR 2.11.2, 1.4.3, 1.4.3a, 1.5.3c)", () => {
  // Always Be Running is an Adam card (in faction, influence 0 for Adam).
  const ABR: DeckEntry = {
    defId: "always-be-running",
    faction: "adam",
    type: "resource",
    influence: 0,
  };
  const RUNNER = ["event", "hardware", "program", "resource"];

  it("42 deck cards are under Adam's minimum of 45 even with 3 starting directives, and 45 deck cards with 3 Always Be Running are legal though a 4th starts installed (CR 1.4.3a, 1.5.3c)", () => {
    // (a) The 3 directives Adam starts with are outside the deck
    // (CR 1.4.3a, 1.5.3), so they are not entries: 42 < 45.
    const short = deckbuildingReport(
      filler("neutral-runner", RUNNER, 42),
      ADAM,
    );
    expect(short.deckSize).toBe(42);
    expect(short.underMinimum).toBe(true);
    expect(accepted(short)).toBe(false);

    // (b) 3 Always Be Running in the deck; a 4th among the starting
    // directives does not count toward the copy limit (CR 1.5.3c).
    const full = deckbuildingReport(
      [...copies(3, ABR), ...filler("neutral-runner", RUNNER, 42)],
      ADAM,
    );
    expect(full.deckSize).toBe(45);
    expect(full.overLimit).not.toContain("always-be-running");
    expect(accepted(full)).toBe(true);
  });
});
