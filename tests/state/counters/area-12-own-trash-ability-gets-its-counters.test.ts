/**
 * Every card whose own [trash] ability uses the counters on the card itself
 * gets them, though paying the cost trashes it (CR 9.5.5: counters hosted on
 * the source are set aside as the trigger cost is paid, and are "still
 * considered 'hosted' for purposes of this ability").
 *
 * The first test reads the printed text of the whole card pool, so that a new
 * card of this kind fails here until a test plays its ability. The rest are
 * the cards no other file plays. Each position is reached by legal play; the
 * Corp's credits are set once, since how it got them is not the point.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
} from "../../helpers/game.js";

const ROOT = join(import.meta.dirname, "../../..");
const PRINTED = join(ROOT, "vendor/cards-data/print/printed");
const HERE = "state/counters/area-12-own-trash-ability-gets-its-counters";
const PER_ADVANCEMENT = "state/counters/area-12-trash-cost-per-advancement";
const VIRUS = "state/counters/area-12-trash-cost-virus-counters";
const POWER = "state/keywordsAndCredits/area-15-power-counters";
const CREDITS = "state/keywordsAndCredits/trash-cost-keeps-hosted-credits";

/**
 * Card, what the test file that plays it names (the [trash] ability, or the
 * card where the file finds the ability on it), and that file.
 */
const PLAYED_IN: Record<string, [named: string, file: string]> = {
  "algo-trading": ["algo-take", CREDITS],
  "alix-t4lb07": ["alix-cash", POWER],
  "allele-repression": ["allele-repression", PER_ADVANCEMENT],
  bankroll: ["bankroll-take", CREDITS],
  "c-i-fund": ["ci-fund-take", CREDITS],
  "clan-vengeance": ["clan-vengeance-trash-hq", POWER],
  "cybersand-harvester": ["cybersand-take-all", CREDITS],
  davinci: ["davinci-install", "state/counters/area-12-never-fired-runner"],
  "defense-construct": ["defense-construct", PER_ADVANCEMENT],
  "estelle-moon": ["estelle-moon-cash", HERE],
  expose: [
    "expose-remove-bp",
    "state/keywordsAndCredits/area-15-bad-publicity-cases",
  ],
  fermenter: ["fermenter-cash", "packs/system-gateway"],
  "gorman-drip-v1": ["gorman-cash", VIRUS],
  "grndl-refinery": ["grndl-refinery-cash", HERE],
  incubator: ["incubator-move", VIRUS],
  nasx: ["nasx-cash-out", POWER],
  "prana-condenser": ["prana-discharge", POWER],
  "reconstruction-contract": [
    "reconstruction-move",
    "cr-examples/cr-examples-ch9",
  ],
  "reversed-accounts": ["reversed", HERE],
  "sealed-vault": ["sealed-vault-take-trash", CREDITS],
  "technical-writer": ["technical-writer-take", CREDITS],
  "test-ground": ["test-ground", PER_ADVANCEMENT],
  "thomas-haas": ["thomas-cash", HERE],
};

/** The cards in the pool whose [trash] ability uses counters on the card. */
function ownCounterTrashCards(): string[] {
  const found: string[] = [];
  for (const file of readdirSync(PRINTED)) {
    const card = JSON.parse(readFileSync(join(PRINTED, file), "utf8")) as {
      cardId: string;
      text?: string;
      strippedTitle: string;
    };
    const title = card.strippedTitle.toLowerCase();
    const uses = (card.text ?? "")
      .replace(/<[^>]+>/g, "")
      .toLowerCase()
      .split("\n")
      // What the ability does, without "Use this ability only if ...".
      .map((line) => /\[trash\][^:]*:(.*)/.exec(line)?.[1] ?? "")
      .map((effect) => effect.replace(/use this ability only.*/, ""))
      .some(
        (effect) =>
          /hosted (advancement|power|virus|agenda)? ?counter/.test(effect) ||
          (/counter|token|credits? from/.test(effect) &&
            (effect.includes(`on ${title}`) ||
              effect.includes(`from ${title}`) ||
              /(on|from) this (asset|upgrade|agenda|program|hardware|resource|card)/.test(
                effect,
              ))),
      );
    if (uses) found.push(card.cardId);
  }
  return found.sort();
}

const ARCHIVES = "corp:archives";

/** The Corp's first turn, with `defId` the only card in HQ. */
function corpBoard(defId: string, hq: string[] = []): GameState {
  const s = newGame({
    hq: [defId, ...hq],
    rd: Array<string>(12).fill("hedge-fund"),
    stack: Array<string>(12).fill("sure-gamble"),
  });
  s.corp.credits = 20;
  return s;
}

/** Install `defId` in a new remote, rez it, and advance it `n` times. */
function advanced(defId: string, n: number): GameState {
  const id = `${defId}-1`;
  let s = corpInstall(corpBoard(defId), id, "new");
  s = rez(s, id);
  for (let i = 0; i < n; i += 1) s = advance(s, id);
  expect(s.cards[id]!.advancementCounters ?? 0).toBe(n);
  return s;
}

const use = (s: GameState, defId: string, abilityId: string): GameState =>
  act(s, { type: "use_paid_ability", cardId: `${defId}-1`, abilityId });

describe("CR 9.5.5: a card's own [trash] ability gets the counters on the card", () => {
  it("every card in the pool with such an ability has a test that uses it", () => {
    expect(ownCounterTrashCards()).toEqual(Object.keys(PLAYED_IN).sort());
    for (const [cardId, [named, file]] of Object.entries(PLAYED_IN)) {
      const source = readFileSync(
        join(ROOT, "tests", `${file}.test.ts`),
        "utf8",
      );
      expect(source, `${cardId} in ${file}`).toContain(`"${named}"`);
    }
  });

  it.each([0, 1, 2])(
    "GRNDL Refinery with %i counters: the Corp gains 4 credits for each",
    (n) => {
      // The next turn, so that the ability's [click] can be paid.
      const before = endTurn(endTurn(advanced("grndl-refinery", n)));
      const s = use(before, "grndl-refinery", "grndl-refinery-cash");
      expect(s.corp.credits).toBe(before.corp.credits + 4 * n);
      expect(s.cards["grndl-refinery-1"]!.zone).toBe(ARCHIVES);
      expect(s.cards["grndl-refinery-1"]!.advancementCounters ?? 0).toBe(0);
    },
  );

  it.each([0, 1, 2])(
    "Thomas Haas with %i counters: the Corp gains 2 credits for each",
    (n) => {
      const before = advanced("thomas-haas", n);
      const s = use(before, "thomas-haas", "thomas-cash");
      expect(s.corp.credits).toBe(before.corp.credits + 2 * n);
      expect(s.cards["thomas-haas-1"]!.zone).toBe(ARCHIVES);
      expect(s.cards["thomas-haas-1"]!.advancementCounters ?? 0).toBe(0);
    },
  );

  it.each([0, 1, 2])(
    "Reversed Accounts with %i counters: the Runner loses 4 credits for each",
    (n) => {
      const before = endTurn(endTurn(advanced("reversed-accounts", n)));
      before.runner.credits = 11;
      const s = use(before, "reversed-accounts", "reversed");
      expect(s.runner.credits).toBe(11 - 4 * n);
      expect(s.corp.credits).toBe(before.corp.credits);
      expect(s.cards["reversed-accounts-1"]!.zone).toBe(ARCHIVES);
      expect(s.cards["reversed-accounts-1"]!.advancementCounters ?? 0).toBe(0);
    },
  );

  it.each([0, 1, 2])(
    "Estelle Moon with %i counters: the Corp gains 2 credits and draws 1 card for each",
    (n) => {
      const ID = "estelle-moon-1";
      const extra = ["pad-campaign", "marilyn-campaign"];
      let s = corpInstall(corpBoard("estelle-moon", extra), ID, "new");
      s = rez(s, ID);
      // "Whenever you install a card in the root of a remote server, place 1
      // power counter on this asset."
      for (const defId of extra.slice(0, n)) {
        s = corpInstall(s, `${defId}-1`, "new");
      }
      expect(s.cards[ID]!.powerCounters ?? 0).toBe(n);
      const credits = s.corp.credits;
      const hand = s.corp.hand.length;
      s = use(s, "estelle-moon", "estelle-moon-cash");
      expect(s.corp.credits).toBe(credits + 2 * n);
      expect(s.corp.hand).toHaveLength(hand + n);
      expect(s.cards[ID]!.zone).toBe(ARCHIVES);
      expect(s.cards[ID]!.powerCounters ?? 0).toBe(0);
    },
  );
});
