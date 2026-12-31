/**
 * Printed ability numbers.
 *
 * Card text wins over the model (CR 1.2.1), so a number in a card's ability
 * data should be a number the card prints. This test reads every number in the
 * `abilities` of every card in the pinned catalog and looks for it in
 * `vendor/cards-data/print/printed/<id>.json` (`strippedText`, every face).
 * `printed-board.test.ts` plays the one-sentence subroutines; this one only
 * reads, and reads every ability.
 *
 * How a number is looked for, strictest first:
 *   - wording: a number whose field has a common printed wording must be
 *     printed in that wording. `gain_credits` 6 needs "gain 6 credits";
 *     "do 6 net damage" on the same card does not count (`WORDINGS`);
 *   - cost: a paid ability's clicks, credits and counters must all be the cost
 *     printed before one colon. For a breaker the cost and what it buys are
 *     read together: "1 credit: +1 strength" (`clauses`);
 *   - anywhere: any other number must be printed somewhere, as a digit or a
 *     word. A 1 needs nothing, since cards print it as "a card" or "that ice".
 *
 * And the other way round: when a card's data uses a wording, every number the
 * card prints in that wording must be in the data, and so must every printed
 * cost. So on a card that prints "gain 1 credit" and "gain 2 credits", turning
 * the only 1 into a 2 still fails. A wrong number passes when the card prints
 * it in the same wording and another ability still holds the right one.
 *
 * An ability whose own label or text is printed word for word is looked up in
 * that sentence, not in the whole card.
 *
 * Not checked, and counted in the baseline so the gap stays visible:
 *   - `decline`: the `gain_credits` 0 that a choice option uses for "do
 *     nothing";
 *   - `tallied`: the `amount` 0 beside a `tally`, which the engine does not
 *     read. It must stay 0, and the tally's own numbers are checked;
 *   - `noLimit`: 99 and 999, which stand for "any number" or "all";
 *   - `ones`: a 1 in a field with no wording rule.
 * The first and third are listed by card (`unread`), so a number turned into
 * one of them is a new line. A number below 0 fails unless its field may be
 * negative (`MAY_BE_NEGATIVE`); a sign lost from one of those is not seen.
 *
 * The baseline also records how much this guards: every ability number raised
 * by 1, one at a time, and how many of those wrong numbers are reported
 * (`raisedByOne`).
 *
 * Baseline: tests/baselines/printed-numbers.json, keyed by card id. An entry
 * is a number this reader could not find, most of them because the wording is
 * rare or the card prints X, not because the card is wrong. An entry names
 * the number, so changing a listed number fails too. It only shrinks, like
 * the kind and phrase check beside it:
 *   - a new entry fails: fix the card data, or the wording rule if it is wrong;
 *   - an entry that is gone fails until the baseline is regenerated:
 *       UPDATE_PRINTED_NUMBERS=1 npx vitest run tests/printed/printed-numbers.test.ts
 *   - regeneration refuses growth unless ALLOW_PRINTED_NUMBER_GROWTH=1 is set.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  cardsDataPresent,
  CARD_STORAGE_DIRS,
} from "../../src/cards/load.js";

const CARDS_PIN = "v1.148.10";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const CARDS_DIR = join(ROOT, "vendor/cards-data");
const PRINTED_DIR = join(CARDS_DIR, "print/printed");
const BASELINE_PATH = join(ROOT, "tests/baselines/printed-numbers.json");
const UPDATE = process.env.UPDATE_PRINTED_NUMBERS === "1";
const ALLOW_GROWTH = process.env.ALLOW_PRINTED_NUMBER_GROWTH === "1";

// ---------------------------------------------------------------------------
// Reading printed text

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  another: 1,
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  twice: 2,
  double: 2,
  three: 3,
  third: 3,
};

/** Printed or label text in one spelling: "[credit]", "¢" and "credits" are all "credit". */
export function normalize(text: string): string {
  return text
    .replace(/<[^>]+>/g, " ")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[−–]/g, "-")
    .replace(/¢|\{c\}/g, " credit ")
    .replace(/→/g, "->")
    .replace(/[[\]{}]/g, " ")
    .replace(/(?<=click)(?=click)/g, " ")
    .replace(/\bbrain damage\b/g, "core damage")
    .replace(
      /\b(credit|card|tag|counter|token|click|subroutine|point)s\b/g,
      "$1",
    )
    .replace(/\s+([,.:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const sentences = (text: string): string[] => text.split(/[.:;"]\s*/);

const toNumber = (word: string): number =>
  WORD_NUMBERS[word] ?? Math.abs(Number(word));

/** Verbs that start another instruction, so a number after one is its own. */
const OTHER_VERB =
  /\b(?:gain|take|lose|pay|spend|draw|do|suffer|deal|give|remove|place|load|trash|install|add)s?\b/g;

/** What each of `verbs` acts on: from the verb to the next different one. */
function objects(text: string, verbs: RegExp): string[] {
  return sentences(text).flatMap((sentence) => {
    const out: string[] = [];
    for (const m of sentence.matchAll(new RegExp(verbs, "g"))) {
      const rest = sentence.slice(m.index);
      const next = [...rest.matchAll(OTHER_VERB)].find(
        (v) => v.index > 0 && !new RegExp(verbs).test(v[0]),
      );
      out.push(rest.slice(0, next?.index));
    }
    return out;
  });
}

/** Every number `noun` is counted by after one of `verbs`. "1 or 2 cards" is both. */
function counted(text: string, verbs: RegExp, noun: string): number[] {
  const number = Object.keys(WORD_NUMBERS).join("|");
  const re = new RegExp(
    `(?<![\\w])([+-]?\\d+|${number}) (?:or (\\d+) )?(?:additional |more |hosted |other )?(?:${noun})\\b`,
    "g",
  );
  return objects(text, verbs).flatMap((part) =>
    [...part.matchAll(re)].flatMap((m) =>
      [m[1], m[2]].filter((n) => n !== undefined).map(toNumber),
    ),
  );
}

/** "gain click click" is 2, and so is "gain 2 clicks". */
function clickRuns(text: string, verb: RegExp): number[] {
  const out = counted(text, verb, "click");
  for (const part of objects(text, verb)) {
    for (const m of part.matchAll(/click(?:,? click)*/g)) {
      out.push(m[0].match(/click/g)!.length);
    }
  }
  return out;
}

const matches = (text: string, re: RegExp): number[] =>
  [...text.matchAll(re)].map((m) => toNumber(m[1]!));

interface Wording {
  /** What a report calls it; N is the number. */
  label: string;
  read: (text: string) => number[];
}

const verbs = (words: string): RegExp => new RegExp(`\\b(?:${words})`);
const wording = (label: string, words: string, noun: string): Wording => ({
  label,
  read: (text) => counted(text, verbs(words), noun),
});

const GAIN = "gain|take";
const PLACE = "place|load|put|add|with|move";
const WORDING = {
  gainCredits: wording("gain N credits", GAIN, "credit"),
  loseCredits: wording("lose or pay N credits", "los|pay|spend", "credit"),
  draw: wording("draw N cards", "draw", "card"),
  net: wording("N net damage", "do|suffer|take|deal", "net damage"),
  meat: wording("N meat damage", "do|suffer|take|deal", "meat damage"),
  core: wording("N core damage", "do|suffer|take|deal", "core damage"),
  giveTags: wording("give or take N tags", "give|take|get|gain", "tag"),
  removeTags: wording("remove N tags", "remove", "tag"),
  giveBadPub: wording(
    "N bad publicity",
    "give|take|gain|start",
    "bad publicity",
  ),
  removeBadPub: wording("remove N bad publicity", "remove", "bad publicity"),
  power: wording("place N power counters", PLACE, "power counter"),
  virus: wording("place N virus counters", PLACE, "virus counter"),
  agenda: wording("place N agenda counters", PLACE, "agenda counter"),
  advance: wording(
    "place N advancement counters",
    PLACE,
    "advancement (?:counter|token)",
  ),
  placeCredits: wording("place N credits", PLACE, "credit"),
  gainClicks: {
    label: "gain N clicks",
    read: (text) => clickRuns(text, /\bgain/),
  },
  anyClicks: {
    label: "N clicks",
    read: (text) =>
      [...text.matchAll(/click(?:,? click)*/g)]
        .map((m) => m[0].match(/click/g)!.length)
        .concat(matches(text, /(\d+) click/g)),
  },
  loseClicks: {
    label: "lose N clicks",
    read: (text) => clickRuns(text, /\b(?:los|spend)/),
  },
  trace: {
    label: "trace[N]",
    read: (text) => matches(text, /\btrace ?(\d+)/g),
  },
  threat: {
    label: "threat N",
    read: (text) => matches(text, /threat (?:level is )?(\d+)/g),
  },
  sabotage: {
    label: "sabotage N",
    read: (text) => matches(text, /sabotage (\d+)/g),
  },
  link: { label: "+N link", read: (text) => matches(text, /\+(\d+) link/g) },
  mu: { label: "+N MU", read: (text) => matches(text, /\+(\d+) mu\b/g) },
  recurring: {
    label: "N recurring credits",
    read: (text) => matches(text, /(\d+) recurring[ -]credit/g),
  },
  handSize: {
    label: "N maximum hand size",
    read: (text) => [
      ...matches(text, /([+-]?\d+) maximum hand size/g),
      ...matches(text, /hand size is (?:increased by |reduced by )?(\+?\d+)/g),
    ],
  },
  worth: {
    label: "worth N agenda points",
    read: (text) => matches(text, /worth (-?\d+) agenda point/g),
  },
  strength: {
    label: "N strength",
    read: (text) => matches(text, /([+-]?\d+) strength/g),
  },
} satisfies Record<string, Wording>;
type WordingName = keyof typeof WORDING;

/** The wording a number needs, by the kind (or field) that holds it and its key. */
const WORDINGS: Record<string, WordingName> = {
  "gain_credits.amount": "gainCredits",
  "gain_credits.per": "gainCredits",
  "gain_credits.base": "gainCredits",
  "take_hosted_credits.amount": "gainCredits",
  "lose_credits.amount": "loseCredits",
  "lose_credits.per": "loseCredits",
  "draw.amount": "draw",
  "draw.per": "draw",
  "draw.base": "draw",
  "net_damage.amount": "net",
  "net_damage.per": "net",
  "net_damage.base": "net",
  "meat_damage.amount": "meat",
  "meat_damage.per": "meat",
  "meat_damage.base": "meat",
  "core_damage.amount": "core",
  "give_tags.amount": "giveTags",
  "give_tags.per": "giveTags",
  "give_tags.base": "giveTags",
  "remove_tags.amount": "removeTags",
  "give_bad_publicity.amount": "giveBadPub",
  "badPublicityOnRez.value": "giveBadPub",
  "remove_bad_publicity.amount": "removeBadPub",
  "add_power_counter.amount": "power",
  "powerCountersOnInstall.value": "power",
  "powerCountersOnRez.value": "power",
  "add_virus_counter.amount": "virus",
  "add_agenda_counter.amount": "agenda",
  "place_advancements.amount": "advance",
  "place_hosted_credits.amount": "placeCredits",
  "hostedCreditsOnInstall.value": "placeCredits",
  "gain_clicks.amount": "gainClicks",
  "lose_clicks.amount": "loseClicks",
  "playAdditionalClicks.value": "loseClicks",
  "may_run_server.bypassFirstEncounterForClicks": "loseClicks",
  "approachServerTax.clicks": "anyClicks",
  "trace.strength": "trace",
  "threat.level": "threat",
  "sabotage.amount": "sabotage",
  "link.value": "link",
  "muBonus.value": "mu",
  "recurringCreditsMax.value": "recurring",
  "handSizeBonus.value": "handSize",
  "runnerHandSizeBonus.value": "handSize",
  "add_to_runner_score_as_agenda.agendaPoints": "worth",
  "add_to_corp_score_as_agenda.agendaPoints": "worth",
  "score_self_as_agenda.agendaPoints": "worth",
  "pump_strength.amount": "strength",
  "weaken_ice.amount": "strength",
  "strengthPerAdvancement.value": "strength",
  "strengthPerVirusCounter.value": "strength",
};

/** What stands before a colon, and the sentence after it. */
interface Clause {
  cost: Record<string, number>;
  /** The first sentence after the colon. */
  body: string;
  /** Everything up to the next colon. */
  rest: string;
}

const COST_COUNTERS: Record<string, string> = {
  powerCounters: "power counter",
  virusCounters: "virus counter",
  agendaCounters: "agenda counter",
  advancementCounters: "advancement (?:counter|token)",
};
const COST_KEYS = [
  "clicks",
  "loseClicks",
  "credits",
  ...Object.keys(COST_COUNTERS),
];

/** The clicks, credits and counters one printed cost asks for. */
function readCost(text: string): Record<string, number> {
  const cost: Record<string, number> = {};
  const clicks = /(\d+) click/.exec(text);
  const n = clicks
    ? Number(clicks[1])
    : (text.match(/\bclick\b/g) ?? []).length;
  const loses = /\blose\b/.test(text);
  cost.clicks = loses ? 0 : n;
  cost.loseClicks = loses ? n : 0;
  cost.credits = Number(/(\d+) credit/.exec(text)?.[1] ?? 0);
  for (const [key, noun] of Object.entries(COST_COUNTERS)) {
    const m = new RegExp(`(?:(\\d+|x) )?(?:hosted )?${noun}`).exec(text);
    cost[key] = m ? (m[1] === "x" ? 0 : Number(m[1] ?? 1)) : 0;
  }
  return cost;
}

/** Every "cost: effect" in the text. "1 credit or trash:" is two costs. */
export function clauses(text: string): Clause[] {
  const out: Clause[] = [];
  const parts = text.split(":");
  for (let i = 0; i + 1 < parts.length; i += 1) {
    const before = parts[i]!.split(/\.\s|"|->/).at(-1)!;
    const body = parts[i + 1]!.split(/\.\s/)[0]!.trim();
    for (const cost of before.split(" or ")) {
      out.push({ cost: readCost(cost), body, rest: parts[i + 1]! });
    }
  }
  return out;
}

/**
 * A cost printed inside a sentence, not before a colon: "you may pay 2
 * credits to bypass it", "you may spend 3 hosted power counters".
 */
function costInSentence(text: string, cost: Record<string, number>): boolean {
  const asked = Object.entries(cost).filter(([, n]) => n > 0);
  return (
    asked.length > 0 &&
    asked.every(([key, n]) => {
      if (key === "clicks") return clickRuns(text, /\bspend/).includes(n);
      const noun = key === "credits" ? "credit" : COST_COUNTERS[key];
      return (
        noun !== undefined &&
        counted(text, /\b(?:pay|spend|remove)/, noun).includes(n)
      );
    })
  );
}

/** The sentences of `whole` that hold `part`. */
function sentencesHolding(whole: string, part: string): string {
  const at = whole.indexOf(part);
  const start = whole.lastIndexOf(". ", at);
  const end = whole.indexOf(". ", at + part.length - 1);
  return whole.slice(start < 0 ? 0 : start + 2, end < 0 ? undefined : end + 1);
}

/** The number a "+N strength" or "break up to N ..." sentence buys; 99 for "any number" or X. */
function bought(body: string, what: "pump" | "break"): number | null {
  if (what === "pump") {
    const m = /\+(\d+|x) strength/.exec(body);
    return m ? (m[1] === "x" ? 99 : Number(m[1])) : null;
  }
  const m = /\bbreak (?:up to )?(\d+|x|any number|all|a)\b/.exec(body);
  if (!m) return null;
  return m[1] === "a" ? 1 : /^\d+$/.test(m[1]!) ? Number(m[1]) : 99;
}

// ---------------------------------------------------------------------------
// Reading ability data

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  v !== null && typeof v === "object" && !Array.isArray(v);

interface Leaf {
  /** `<kind, op, field or class>.<key>`, for example `gain_credits.amount`. */
  name: string;
  value: number;
  /** A number the engine does not play, and which kind it is. It must be 0. */
  idle?: "decline" | "tallied";
}

function leaves(node: unknown, context: string, key: string): Leaf[] {
  if (Array.isArray(node)) return node.flatMap((v) => leaves(v, context, key));
  if (typeof node === "number") {
    return [{ name: `${context}.${key}`, value: node }];
  }
  if (!isObject(node)) return [];
  const own = [node.kind, node.op, node.field, node.class].find(
    (v) => typeof v === "string",
  ) as string | undefined;
  const decline =
    node.kind === "gain_credits" &&
    node.amount === 0 &&
    Object.keys(node).every((k) => ["kind", "amount", "side"].includes(k));
  return Object.entries(node).flatMap(([k, v]) => {
    const found = leaves(v, own ?? context, k);
    if (k !== "amount") return found;
    const idle =
      node.tally !== undefined ? "tallied" : decline ? "decline" : undefined;
    return found.map((leaf) => (idle ? { ...leaf, idle } : leaf));
  });
}

export interface Card {
  id: string;
  strength?: number;
  link?: number;
  abilities?: Json[];
}

export interface Tally {
  /** Numbers held to a printed wording or a printed cost. */
  worded: number;
  /** Numbers that only have to be printed somewhere. */
  anywhere: number;
  decline: number;
  tallied: number;
  noLimit: number;
  ones: number;
}

const NO_LIMIT = new Set([99, 999]);
/** Numbers that may be below 0: a printed "-2 strength" or "reduced by 1". */
const MAY_BE_NEGATIVE = new Set([
  "add_to_corp_score_as_agenda.agendaPoints",
  "add_to_runner_score_as_agenda.agendaPoints",
  "agendaPointsModifierInRunnerScoreArea.value",
  "agendaPointsToWinModifierBoth.value",
  "allotted_clicks_next_turn.delta",
  "corpHandSizeBonusPerBadPublicity.value",
  "corpHandSizeBonusWhileInstalled.value",
  "handSizeBonus.value",
  "hostAgendaPointsModifier.value",
  "hostStrengthModifier.value",
  "hostStrengthPerVirusCounter.value",
  "may_install_from_grip.discount",
  "otherIceProtectingServerStrengthModifier.value",
  "runnerAllottedClicksBonus.value",
  "runnerEncounterIceStrengthModifier.value",
  "runnerHandSizeBonus.value",
  "runnerScoredAgendaPointsModifier.value",
  "runner_mu_modifier_until_turn_end.delta",
  "search_rd_install_rez_by_printed_rez_cost.delta",
  "strengthBonusPerIcebreaker.value",
  "strengthPerVirusCounter.value",
  "threatStrengthBonus.amount",
]);
const emptyTally = (): Tally => ({
  worded: 0,
  anywhere: 0,
  decline: 0,
  tallied: 0,
  noLimit: 0,
  ones: 0,
});

/** Every number on the card that its printed text does not hold, as report lines. */
export function checkNumbers(
  card: Card,
  printed: string,
  tally: Tally = emptyTally(),
  unread: string[] = [],
): string[] {
  const hits: string[] = [];
  /** The costs the abilities ask for, to compare with every printed one. */
  const asked: Array<Record<string, number>> = [];
  const whole = normalize(printed);
  /** Wording -> the numbers the data holds for it. */
  const held = new Map<WordingName, Set<number>>();

  (card.abilities ?? []).forEach((ability, index) => {
    const at = `#${index}`;
    const own = normalize(String(ability.label ?? ability.text ?? ""));
    const scope =
      own !== "" && whole.includes(own) ? sentencesHolding(whole, own) : whole;
    const { cost, declaration, ...rest } = ability;
    const field = isObject(declaration) ? declaration.field : undefined;
    const value = isObject(declaration) ? declaration.value : undefined;

    // Costs, read together with what a breaker buys.
    const asks: Array<{
      cost: Record<string, number>;
      what?: "pump" | "break";
      n?: number;
    }> = [];
    const left: Leaf[] = [];
    if (ability.class === "paid") {
      const paid: Record<string, number> = {};
      for (const [k, v] of Object.entries(isObject(cost) ? cost : {})) {
        if (COST_KEYS.includes(k) && typeof v === "number") paid[k] = v;
        else left.push(...leaves(v, "cost", k));
      }
      const action = isObject(ability.instructions)
        ? ability.instructions.action
        : undefined;
      const kind = isObject(action) ? action.kind : undefined;
      const n = isObject(action) ? (action.amount ?? action.maxSubs) : 0;
      if (kind === "pump_strength" && typeof n === "number") {
        asks.push({ cost: paid, what: "pump", n });
      } else if (
        kind === "break_encounter_subroutine" &&
        typeof n === "number"
      ) {
        asks.push({ cost: paid, what: "break", n });
      } else {
        asks.push({ cost: paid });
      }
    } else {
      left.push(...leaves(cost, "cost", "cost"));
    }
    if (field === "breaker" && isObject(value)) {
      const {
        breakCredits,
        breakMaxSubs,
        pumpCredits,
        pumpStrength,
        strength,
        ...others
      } = value;
      if (typeof breakCredits === "number") {
        asks.push({
          cost: { credits: breakCredits },
          what: "break",
          n: typeof breakMaxSubs === "number" ? breakMaxSubs : 1,
        });
      }
      if (typeof pumpCredits === "number" && typeof pumpStrength === "number") {
        asks.push({
          cost: { credits: pumpCredits },
          what: "pump",
          n: pumpStrength,
        });
      }
      if (typeof strength === "number") {
        tally.worded += 1;
        if (strength !== card.strength) {
          hits.push(
            `${at} breaker.strength ${strength}: the card's strength is ${card.strength}`,
          );
        }
      }
      left.push(...leaves(others, "breaker", "value"));
    } else {
      left.push(...leaves(declaration, "declaration", "value"));
    }
    left.push(...leaves(rest, "ability", "value"));

    const printedClauses = clauses(scope);
    /** The ability's own numbers that have a wording, to tell two costs apart. */
    const effects = leaves(ability.instructions, "ability", "value").filter(
      (leaf) => !leaf.idle && !NO_LIMIT.has(leaf.value) && WORDINGS[leaf.name],
    );
    const fits = (body: string): boolean =>
      effects.length === 0 ||
      effects.some((leaf) =>
        WORDING[WORDINGS[leaf.name]!].read(body).includes(leaf.value),
      );
    for (const ask of asks) {
      asked.push(ask.cost);
      tally.worded +=
        Object.keys(ask.cost).length + (ask.what === undefined ? 0 : 1);
      const found = printedClauses.some(
        (clause) =>
          COST_KEYS.every((k) => (ask.cost[k] ?? 0) === clause.cost[k]) &&
          (ask.what === undefined
            ? fits(clause.rest)
            : bought(clause.body, ask.what) === ask.n),
      );
      if (found) continue;
      if (ask.what === undefined && costInSentence(scope, ask.cost)) continue;
      const price = Object.entries(ask.cost).map(([k, v]) => `${v} ${k}`);
      const buys = ask.what === undefined ? "" : `: ${ask.what} ${ask.n}`;
      hits.push(`${at} cost ${price.join(", ") || "none"}${buys}: not printed`);
    }

    for (const leaf of left) {
      const size = Math.abs(leaf.value);
      if (leaf.idle) {
        tally[leaf.idle] += 1;
        if (size !== 0) {
          hits.push(`${at} ${leaf.name} ${leaf.value}: must be 0 by a tally`);
        }
        if (leaf.idle === "decline") {
          unread.push(`${at} ${leaf.name} ${leaf.value}`);
        }
        continue;
      }
      if (leaf.value < 0 && !MAY_BE_NEGATIVE.has(leaf.name)) {
        hits.push(`${at} ${leaf.name} ${leaf.value}: a number below 0`);
      }
      if (NO_LIMIT.has(size)) {
        tally.noLimit += 1;
        unread.push(`${at} ${leaf.name} ${leaf.value}`);
        continue;
      }
      const name = leaf.name.endsWith(".threat")
        ? "threat"
        : WORDINGS[leaf.name];
      if (name) {
        tally.worded += 1;
        if (!held.has(name)) held.set(name, new Set());
        held.get(name)!.add(size);
        // A link of an identity is its printed stat, not a sentence.
        if (name === "link" && leaf.value === card.link) continue;
        // A threat level is printed once, before the abilities it turns on.
        const where = name === "threat" ? whole : scope;
        if (!WORDING[name].read(where).includes(size)) {
          hits.push(
            `${at} ${leaf.name} ${leaf.value}: no "${WORDING[name].label}"`,
          );
        }
        continue;
      }
      if (size === 1) {
        tally.ones += 1;
        continue;
      }
      tally.anywhere += 1;
      const all = (scope.match(/\d+|[a-z]+/g) ?? []).map(toNumber);
      if (!all.includes(size)) {
        hits.push(`${at} ${leaf.name} ${leaf.value}: not printed`);
      }
    }
  });

  for (const { cost } of clauses(whole)) {
    const price = COST_KEYS.filter((k) => cost[k]! > 0);
    if (price.length === 0) continue;
    if (asked.some((a) => COST_KEYS.every((k) => (a[k] ?? 0) === cost[k])))
      continue;
    hits.push(
      `prints cost ${price.map((k) => `${cost[k]} ${k}`).join(", ")}: not in the abilities`,
    );
  }
  for (const [name, values] of held) {
    for (const n of new Set(WORDING[name].read(whole))) {
      if (!values.has(n)) {
        hits.push(
          `prints "${WORDING[name].label}" with ${n}: not in the abilities`,
        );
      }
    }
  }
  return hits.sort();
}

// ---------------------------------------------------------------------------
// Report

interface Report {
  cardsPin: string;
  counts: Tally & {
    cards: number;
    cardsWithHits: number;
    hits: number;
    /** Entries whose number is 0, a stand-in the card does not print. */
    zeroHits: number;
  };
  /**
   * How much this check guards: every ability number in the catalog raised by
   * 1, one at a time, and how many of those wrong numbers it reports.
   */
  raisedByOne: { numbers: number; caught: number };
  entries: Record<string, string[]>;
  /** The `noLimit` and `decline` numbers, which are not looked for. */
  unread: Record<string, string[]>;
}

/**
 * Real errors in the pinned card data, kept apart from the baseline so they
 * are not lost in it. Each goes away with the cards release that fixes it.
 */
const KNOWN_WRONG: Record<string, string> = {
  // Prints "the Runner must spend [click]"; the data asks for 10 credits.
  // Nothing goes wrong in play: the engine knows the card by its title,
  // charges the click and skips this number (enhancedLoginProtocolClick).
  "enhanced-login-protocol":
    "#2 runnerFirstRunEachTurnAdditionalCost.value 10: not printed",
  // A second strength in the breaker record that is not the printed one. The
  // engine reads it only for a card with no strength of its own.
  alpha: "#0 breaker.strength 0: the card's strength is 1",
  "cyber-cypher": "#2 breaker.strength 0: the card's strength is 4",
  garrote: "#0 breaker.strength 0: the card's strength is 2",
  gingerbread: "#0 breaker.strength 1: the card's strength is 2",
  leviathan: "#0 breaker.strength 0: the card's strength is 3",
  omega: "#0 breaker.strength 0: the card's strength is 1",
  passport: "#0 breaker.strength 1: the card's strength is 2",
  sharpshooter: "#0 breaker.strength 0: the card's strength is 3",
  torch: "#0 breaker.strength 0: the card's strength is 4",
};

function printedText(id: string): string {
  const doc = JSON.parse(
    readFileSync(join(PRINTED_DIR, `${id}.json`), "utf8"),
  ) as { strippedText?: string; faces?: Array<{ strippedText?: string }> };
  const faces = (doc.faces ?? []).map((face) => face.strippedText ?? "");
  return [doc.strippedText ?? "", ...faces].join(". ");
}

/** The lines in `now` that `before` lacks, counting repeats. */
function newLines(now: string[], before: string[]): string[] {
  const had = [...before];
  return now.filter((line) => {
    const i = had.indexOf(line);
    if (i >= 0) had.splice(i, 1);
    return i < 0;
  });
}

/** Raise each number under `node` by 1 in place, call `check`, and put it back. */
function raiseEach(node: unknown, check: () => void): void {
  if (node === null || typeof node !== "object") return;
  const holder = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(holder)) {
    if (typeof value !== "number") {
      raiseEach(value, check);
      continue;
    }
    holder[key] = value + 1;
    check();
    holder[key] = value;
  }
}

function buildReport(): Report {
  const tally = emptyTally();
  const raisedByOne = { numbers: 0, caught: 0 };
  const entries: Record<string, string[]> = {};
  const unread: Record<string, string[]> = {};
  const files = CARD_STORAGE_DIRS.flatMap((dir) =>
    readdirSync(join(CARDS_DIR, dir))
      .filter((f) => f.endsWith(".json"))
      .map((f) => join(CARDS_DIR, dir, f)),
  );
  for (const file of files) {
    const card = JSON.parse(readFileSync(file, "utf8")) as Card;
    const printed = printedText(card.id);
    const skipped: string[] = [];
    const all = checkNumbers(card, printed, tally, skipped);
    const hits = all.filter((hit) => hit !== KNOWN_WRONG[card.id]);
    if (hits.length > 0) entries[card.id] = hits;
    if (skipped.length > 0) unread[card.id] = skipped.sort();
    raiseEach(card.abilities, () => {
      raisedByOne.numbers += 1;
      if (newLines(checkNumbers(card, printed), all).length > 0) {
        raisedByOne.caught += 1;
      }
    });
  }
  return {
    cardsPin: CARDS_PIN,
    counts: {
      cards: files.length,
      cardsWithHits: Object.keys(entries).length,
      hits: Object.values(entries).flat().length,
      zeroHits: Object.values(entries)
        .flat()
        .filter((hit) => /^#\d+ (?!cost)\S+ 0:/.test(hit)).length,
      ...tally,
    },
    raisedByOne,
    entries: byId(entries),
    unread: byId(unread),
  };
}

const byId = (lists: Record<string, string[]>): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(lists).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

const serialize = (r: Report): string => `${JSON.stringify(r, null, 2)}\n`;

function readBaseline(): Report | undefined {
  if (!existsSync(BASELINE_PATH)) return undefined;
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Report;
}

/** `card: entry` strings in `now` that `before` lacks. */
const added = (now: Report, before: Report): string[] =>
  (["entries", "unread"] as const).flatMap((list) =>
    Object.entries(now[list]).flatMap(([id, lines]) =>
      newLines(lines, before[list][id] ?? []).map((line) => `${id}: ${line}`),
    ),
  );

// ---------------------------------------------------------------------------

describe("printed ability numbers", () => {
  let report: Report;
  let baseline: Report | undefined;

  beforeAll(() => {
    if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
    assertCardsPinnedTag(CARDS_PIN);
    report = buildReport();
    baseline = readBaseline();
  }, 300_000);

  const gain = (amount: number, more: Json = {}): Json => ({
    class: "conditional",
    instructions: {
      op: "do",
      action: { kind: "gain_credits", amount, ...more },
    },
  });

  it("a breaker's cost and strength are read together", () => {
    const text =
      "Interface -> 1 credit: Break 1 barrier subroutine. 1 credit: +1 strength.";
    const corroder = (pumpCredits: number, paid: number): Card => ({
      id: "corroder",
      strength: 2,
      abilities: [
        {
          class: "static",
          declaration: {
            field: "breaker",
            value: {
              strength: 2,
              breakCredits: 1,
              pumpCredits,
              pumpStrength: 1,
            },
          },
        },
        {
          class: "paid",
          label: "Pump Corroder +1 strength",
          cost: { credits: paid },
          instructions: {
            op: "do",
            action: { kind: "pump_strength", amount: 1 },
          },
        },
      ],
    });
    expect(checkNumbers(corroder(1, 1), text)).toEqual([]);
    expect(checkNumbers(corroder(2, 1), text)).toEqual([
      "#0 cost 2 credits: pump 1: not printed",
    ]);
    expect(checkNumbers(corroder(1, 2), text)).toEqual([
      "#1 cost 2 credits: pump 1: not printed",
    ]);
  });

  it("a number must be printed in its own wording", () => {
    const text = "Gain 5 credits. Do 6 net damage.";
    const card = (amount: number): Card => ({
      id: "x",
      abilities: [gain(amount)],
    });
    expect(checkNumbers(card(5), text)).toEqual([]);
    expect(checkNumbers(card(6), text)).toEqual([
      '#0 gain_credits.amount 6: no "gain N credits"',
      'prints "gain N credits" with 5: not in the abilities',
    ]);
  });

  it("a printed number the data turned into another printed number is still reported", () => {
    const text = "Gain 1 credit. When your turn ends, gain 2 credits.";
    const card = (first: number): Card => ({
      id: "x",
      abilities: [gain(first), gain(2)],
    });
    expect(checkNumbers(card(1), text)).toEqual([]);
    expect(checkNumbers(card(2), text)).toEqual([
      'prints "gain N credits" with 1: not in the abilities',
    ]);
  });

  it("an ability whose label is printed is read in its own sentence", () => {
    const text = "Subroutine Trace[3]. Subroutine Trace[5].";
    const trace = (text: string, strength: number): Json => ({
      class: "subroutine",
      text,
      instructions: { op: "do", action: { kind: "trace", strength } },
    });
    const card = (a: number, b: number): Card => ({
      id: "x",
      abilities: [trace("Trace[3].", a), trace("Trace[5].", b)],
    });
    expect(checkNumbers(card(3, 5), text)).toEqual([]);
    expect(checkNumbers(card(5, 3), text)).toEqual([
      '#0 trace.strength 5: no "trace[N]"',
      '#1 trace.strength 3: no "trace[N]"',
    ]);
  });

  it("a 0 that declines or stands beside a tally is counted, not listed", () => {
    const tally = emptyTally();
    const card: Card = {
      id: "x",
      abilities: [
        gain(0),
        gain(0, { tally: { count: "tags", per: 2 } }),
        gain(0, { tally: { count: "tags", per: 3 } }),
      ],
    };
    expect(checkNumbers(card, "Gain 2 credits for each tag.", tally)).toEqual([
      '#2 gain_credits.per 3: no "gain N credits"',
    ]);
    expect(tally).toMatchObject({ decline: 1, tallied: 2, worded: 2 });
    const wrong = gain(1, { tally: { count: "tags", per: 2 } });
    expect(
      checkNumbers(
        { id: "x", abilities: [wrong] },
        "Gain 2 credits for each tag.",
      ),
    ).toEqual(["#0 gain_credits.amount 1: must be 0 by a tally"]);
  });

  it("two abilities cannot trade costs, and no printed cost goes unasked", () => {
    const text =
      "1 hosted power counter: Gain 5 credits. 2 hosted power counters: Gain 8 credits.";
    const ability = (powerCounters: number, amount: number): Json => ({
      ...gain(amount),
      class: "paid",
      cost: { powerCounters },
    });
    const card = (...abilities: Json[]): Card => ({ id: "x", abilities });
    expect(checkNumbers(card(ability(1, 5), ability(2, 8)), text)).toEqual([]);
    expect(checkNumbers(card(ability(2, 5), ability(1, 8)), text)).toEqual([
      "#0 cost 2 powerCounters: not printed",
      "#1 cost 1 powerCounters: not printed",
    ]);
    expect(checkNumbers(card(ability(1, 5), ability(1, 8)), text)).toEqual([
      "#1 cost 1 powerCounters: not printed",
      "prints cost 2 powerCounters: not in the abilities",
    ]);
  });

  it("a number turned negative, into 99 or into a decline is not silent", () => {
    const text = "Gain 5 credits.";
    const read = (amount: number): [string[], string[]] => {
      const unread: string[] = [];
      const card = { id: "x", abilities: [gain(amount)] };
      return [checkNumbers(card, text, emptyTally(), unread), unread];
    };
    expect(read(5)).toEqual([[], []]);
    expect(read(-5)[0]).toEqual([
      "#0 gain_credits.amount -5: a number below 0",
    ]);
    expect(read(99)[1]).toEqual(["#0 gain_credits.amount 99"]);
    expect(read(0)[1]).toEqual(["#0 gain_credits.amount 0"]);
  });

  it("reads the costs printed before a colon", () => {
    const costs = clauses(
      normalize(
        "[click][click], 1 hosted power counter: Draw 2 cards. 3[credit] or [trash]: Gain 1 credit.",
      ),
    );
    expect(costs.map((c) => [c.cost.clicks, c.cost.credits])).toEqual([
      [2, 0],
      [0, 3],
      [0, 0],
    ]);
    expect(costs[0]!.cost.powerCounters).toBe(1);
  });

  it("the known wrong numbers are still in the pinned cards", () => {
    for (const [id, entry] of Object.entries(KNOWN_WRONG)) {
      const file = CARD_STORAGE_DIRS.map((dir) =>
        join(CARDS_DIR, dir, `${id}.json`),
      ).find((path) => existsSync(path))!;
      const card = JSON.parse(readFileSync(file, "utf8")) as Card;
      expect(
        checkNumbers(card, printedText(id)),
        `${id} is fixed: remove it from KNOWN_WRONG`,
      ).toContain(entry);
    }
  });

  const expectNoGrowth = (): void => {
    if (ALLOW_GROWTH) return;
    if (!baseline) {
      throw new Error(
        "No baseline; run with UPDATE_PRINTED_NUMBERS=1 ALLOW_PRINTED_NUMBER_GROWTH=1",
      );
    }
    expect(
      added(report, baseline),
      "ability numbers the card does not print. Fix the card data (CR 1.2.1: " +
        "card text wins) or the wording rule; or rerun with " +
        "UPDATE_PRINTED_NUMBERS=1 ALLOW_PRINTED_NUMBER_GROWTH=1 and explain " +
        "why in the PR",
    ).toEqual([]);
  };

  it("only shrinks: no new number the card does not print", () => {
    expectNoGrowth();
  });

  it("matches tests/baselines/printed-numbers.json", () => {
    if (UPDATE) {
      expectNoGrowth();
      writeFileSync(BASELINE_PATH, serialize(report));
      return;
    }
    expect(
      serialize(report),
      "report drifted from the baseline; regenerate with UPDATE_PRINTED_NUMBERS=1 npx vitest run tests/printed/printed-numbers.test.ts",
    ).toBe(serialize(baseline!));
  });
});
