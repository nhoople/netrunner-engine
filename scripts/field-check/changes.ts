/**
 * The changes the field check makes to one opened choice: each returns the
 * same choice with one setting different. A choice is what an effect hands
 * `openPendingChoose` or `openHiddenZoneChoice`, or puts in
 * `state.pendingTrashProgram` or `state.pendingCost`.
 */

type Bag = Record<string, unknown>;
interface Option extends Bag {
  id: string;
  label: string;
  effect: unknown;
}
/** The parts of a game state the changes read. */
interface Table {
  cards?: Record<string, { title: string; defId?: string }>;
}

const DECLINE_ID =
  /(^|[:-])(decline|decl|none|skip|stop|done|no|pass|finish)($|[:-])/i;
const DECLINE_LABEL =
  /^(decline|none|skip|stop|done|finish|pass|do not|don't|no)\b/i;

/** Whether `option` turns the choice down. A card it names does not count: No One Home is no "no". */
function declines(state: Table, option: Option): boolean {
  const matches = (o: { id: string; label: string }) =>
    DECLINE_ID.test(o.id) || DECLINE_LABEL.test(o.label);
  if (!matches(option)) return false;
  let { id, label } = option;
  for (const [key, card] of Object.entries(state.cards ?? {}))
    for (const name of [key, card.defId, card.title]) {
      if (!name) continue;
      id = id.replace(whole(name), "card");
      label = label.replace(whole(name), "card");
    }
  return matches({ id, label });
}

/** Matches `name` whole: "ice-1" is not part of "ice-10", nor "a" of the "take" in "take:a". */
const whole = (name: string) =>
  new RegExp(
    `(?<![A-Za-z0-9])${name.replace(/[^A-Za-z0-9]/g, "\\$&")}(?![A-Za-z0-9])`,
    "g",
  );

const OTHER_SIDE: Record<string, string> = { corp: "runner", runner: "corp" };
/** Another place a card could go, for a field that names one. */
const OTHER_PLACE: Record<string, string> = {
  hq: "archives",
  archives: "hq",
  rd: "hq",
  rd_top: "rd_bottom",
  rd_bottom: "rd_top",
  grip: "heap",
  heap: "grip",
  stack: "grip",
  top: "bottom",
  bottom: "top",
  before: "after",
  after: "before",
};
const FLAGS = [
  "loopCount",
  "hiddenFromOpponent",
  "optionCountHidden",
  "shownToOpponent",
  "look",
  "hidden",
  "runnerInstall",
];
const CHANGED = "(changed)";

const isBag = (v: unknown): v is Bag =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Every string in `value`, however deep. */
function strings(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === "string") out.add(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (isBag(value)) Object.values(value).forEach((v) => strings(v, out));
  return out;
}

/** The list of card ids in the state that holds `id`: its zone. */
function zoneOf(value: unknown, id: string, depth = 0): string[] | undefined {
  if (Array.isArray(value)) return value.includes(id) ? value : undefined;
  if (!isBag(value) || depth > 4) return undefined;
  for (const [key, v] of Object.entries(value)) {
    if (depth === 0 && !["corp", "runner", "servers"].includes(key)) continue;
    const found = zoneOf(v, id, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/** A card in the same zone as one of `named`, which none of them is. */
function anotherCard(
  state: Table,
  named: readonly string[],
): { like: string; id: string } | undefined {
  for (const like of named) {
    const id = zoneOf(state, like)?.find(
      (c) => state.cards?.[c] && !named.includes(c),
    );
    if (id) return { like, id };
  }
  return undefined;
}

/** `option` naming card `id` where it named `like`. */
function forCard(state: Table, option: Option, like: string, id: string) {
  const named = whole(like);
  const swap = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(named, () => id);
    if (Array.isArray(v)) return v.map(swap);
    if (isBag(v))
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, swap(x)]),
      );
    return v;
  };
  const from = state.cards![like]!.title;
  return {
    ...(swap(option) as Option),
    label: option.label.split(from).join(state.cards![id]!.title),
  };
}

/** The other value of one field of an effect, or undefined for one this check leaves alone. */
function otherValue(key: string, value: unknown): unknown {
  if (typeof value === "number") return value + 1;
  if (typeof value === "boolean") return !value;
  if (typeof value !== "string") return undefined;
  if (/^(label|title|prompt|noneLabel)$/.test(key)) return CHANGED;
  return OTHER_SIDE[value] ?? OTHER_PLACE[value];
}

/** The `<kind>.<field>` settings in an option's effect that have another value. */
function effectFields(effect: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(effect)) effect.forEach((e) => effectFields(e, out));
  else if (isBag(effect)) {
    for (const [key, value] of Object.entries(effect)) {
      if (
        typeof effect.kind === "string" &&
        otherValue(key, value) !== undefined
      )
        out.add(`${effect.kind}.${key}`);
      effectFields(value, out);
    }
  }
  return out;
}

/** `effect` with the field `name` changed wherever it appears. */
function withField(effect: unknown, name: string): unknown {
  if (Array.isArray(effect)) return effect.map((e) => withField(e, name));
  if (!isBag(effect)) return effect;
  return Object.fromEntries(
    Object.entries(effect).map(([key, value]) => [
      key,
      `${String(effect.kind)}.${key}` === name
        ? (otherValue(key, value) ?? value)
        : withField(value, name),
    ]),
  );
}

/** The changes that can be made to `choice` as opened on `state`, by name. */
export function changesTo(state: Table, choice: Bag): Map<string, () => Bag> {
  const changes = new Map<string, () => Bag>();
  const set = (name: string, values: () => Bag) =>
    changes.set(name, () => ({ ...choice, ...values() }));
  const drop = (name: string, key: string) =>
    changes.set(name, () => {
      const { [key]: _, ...rest } = choice;
      return rest;
    });

  const who = ["chooser", "payer"].find((k) => typeof choice[k] === "string");
  if (who)
    set("who chooses", () => ({ [who]: OTHER_SIDE[choice[who] as string] }));

  const options = choice.options as Option[] | undefined;
  const isDecline = (o: Option) => declines(state, o);
  if (Array.isArray(options)) {
    const cards = options.filter((o) => !isDecline(o));
    const without = (gone: Option) => ({
      options: options.filter((o) => o !== gone),
    });
    if (cards.length > 0)
      set("offers all but the first option", () => without(cards[0]!));
    if (cards.length > 1)
      set("offers all but the last option", () => without(cards.at(-1)!));
    const named = [...strings(cards)].filter((s) => state.cards?.[s]);
    const more = anotherCard(state, named);
    const model = more && cards.find((o) => strings(o).has(more.like));
    if (more && model)
      set("offers one more card from the zone", () => ({
        options: [...options, forCard(state, model, more.like, more.id)],
      }));

    if (cards.length < options.length) {
      set("may not decline", () => ({ options: cards }));
      set("decline label", () => ({
        options: options.map((o) =>
          isDecline(o) ? { ...o, label: CHANGED } : o,
        ),
      }));
    } else if (cards.length > 0 && !choice.optional)
      set("may decline", () => ({
        options: [
          ...options,
          { id: "field-check:decline", label: "Decline", effect: NOTHING },
        ],
      }));
    if (cards.length > 0)
      set("option labels", () => ({
        options: options.map((o) =>
          isDecline(o) ? o : { ...o, label: CHANGED },
        ),
      }));
    if (options.some((o) => o.openLabel !== undefined))
      set("option labels the other player sees", () => ({
        options: options.map((o) =>
          o.openLabel === undefined ? o : { ...o, openLabel: CHANGED },
        ),
      }));
    for (const name of effectFields(cards.map((o) => o.effect)))
      set(`option effect ${name}`, () => ({
        options: options.map((o) =>
          isDecline(o) ? o : { ...o, effect: withField(o.effect, name) },
        ),
      }));
  }
  if (choice.optional) drop("may not decline", "optional");
  if (choice.noneLabel !== undefined && (choice.optional || !options?.length))
    set("decline label", () => ({ noneLabel: CHANGED }));
  if (Array.isArray(choice.pool) && choice.pool.length > 0)
    set("cards that decide whether the count is hidden", () => ({ pool: [] }));

  const candidates = choice.candidates as string[] | undefined;
  if (Array.isArray(candidates) && candidates.length > 0) {
    set("offers all but the first card", () => ({
      candidates: candidates.slice(1),
    }));
    if (candidates.length > 1)
      set("offers all but the last card", () => ({
        candidates: candidates.slice(0, -1),
      }));
    const more = anotherCard(state, candidates);
    if (more)
      set("offers one more card from the zone", () => ({
        candidates: [...candidates, more.id],
      }));
    if (choice.count !== undefined)
      set("count", () => ({ count: (choice.count as number) + 1 }));
    if (choice.payer !== undefined)
      set(choice.anyNumber ? "may not stop early" : "may stop early", () => ({
        anyNumber: !choice.anyNumber,
      }));
    if (choice.mustPick !== undefined)
      drop("cards that must be picked", "mustPick");
  }
  if (Array.isArray(choice.xValues))
    set("values of X", () => ({
      xValues: (choice.xValues as number[]).slice(0, -1),
    }));

  if (choice.prompt !== undefined) set("prompt", () => ({ prompt: CHANGED }));
  if (choice.what !== undefined) set("prompt", () => ({ what: CHANGED }));
  if (choice.preventable === false) drop("cannot be prevented", "preventable");
  for (const flag of FLAGS)
    if (choice[flag] === true) drop(`flag ${flag}`, flag);
  return changes;
}

const NOTHING = {
  op: "do",
  action: { kind: "gain_credits", side: "corp", amount: 0 },
};
