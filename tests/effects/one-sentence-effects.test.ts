/**
 * Each printed sentence is one instruction, with no checkpoint inside it
 * (CR 9.11.1, 9.11.3). Card data can say so (`oneInstruction`); where it does
 * not, the engine reads credits or tags followed by a plain effect as one
 * sentence (`readAsOneSentence` in src/effects/eval.ts). This test lists every
 * card that reading joins, so a new card is compared with its printed text
 * before it is added here, or to the engine's list of cards that print two
 * sentences.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { assertCardsPinnedTag, cardsDataPresent } from "../../src/index.js";
import { readAsOneSentence } from "../../src/effects/eval.js";
import type { Effect } from "../../src/effects/ir/effect.js";

beforeAll(() => {
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertCardsPinnedTag("v1.148.10");
});

const RULES = join(process.cwd(), "vendor", "cards-data", "rules");

/** The joined pairs, each with the cards whose printed text joins them. */
const ONE_SENTENCE: Record<string, string[]> = {
  "gain_credits, draw": [
    "blue-level-clearance",
    "charlotte-cacador",
    "cohort-guidance-program",
    "corporate-hospitality",
    "humanoid-resources",
    "illegal-arms-factory",
    "luana-campos",
    "mindscaping",
    "moshing",
    "rashida-jaheem",
    "sell-out",
    "spec-work",
    "ultraviolet-clearance",
    "violet-level-clearance",
    "word-on-the-street",
  ],
  "gain_credits, end_the_run": ["lycian-multi-munition"],
  "gain_credits, gain_credits": ["chetana", "nonequivalent-exchange"],
  "gain_credits, give_bad_publicity": [
    "grndl-power-unleashed",
    "too-big-to-fail",
  ],
  "gain_credits, give_tags": ["friend-of-a-friend", "hot-pursuit"],
  "gain_credits, look_top_n_stack_may_bottom_one": ["paragon"],
  "gain_credits, lose_credits": ["blockchain", "idiosyncresis"],
  "gain_credits, place_advancements": ["stoke-the-embers"],
  "gain_credits, remove_tags": ["friend-of-a-friend"],
  "gain_credits, remove_virus_counters": ["consume"],
  "give_tags, end_the_run": ["draco", "mausolus"],
  "give_tags, give_bad_publicity": ["nihilo-agent", "posted-bounty"],
  "give_tags, lose_credits": ["transfer-of-wealth"],
  "give_tags, meat_damage": ["prisec"],
  "give_tags, net_damage": ["byte", "snare"],
};

const isSeq = (node: object): node is Extract<Effect, { op: "seq" }> =>
  "op" in node && node.op === "seq";

/** Adds `card` under each pair in `node` that the engine reads as one sentence. */
function collect(
  node: unknown,
  card: string,
  into: Map<string, Set<string>>,
): void {
  if (typeof node !== "object" || node === null) return;
  if (isSeq(node) && node.oneInstruction === undefined) {
    node.effects.forEach((done, i) => {
      const next = node.effects[i + 1];
      if (!readAsOneSentence(card, done, next)) return;
      if (done.op !== "do" || next?.op !== "do") return;
      const pair = `${done.action.kind}, ${next.action.kind}`;
      into.set(pair, (into.get(pair) ?? new Set()).add(card));
    });
  }
  for (const value of Object.values(node)) collect(value, card, into);
}

describe("effects the engine reads as one printed sentence (CR 9.11.3)", () => {
  it("are exactly the ones compared with the cards' printed text", () => {
    const found = new Map<string, Set<string>>();
    for (const file of readdirSync(RULES, {
      recursive: true,
      encoding: "utf8",
    }))
      if (/^(corp|runner).*\.json$/.test(file))
        collect(
          JSON.parse(readFileSync(join(RULES, file), "utf8")),
          basename(file, ".json"),
          found,
        );
    const listed = Object.fromEntries(
      [...found].map(([pair, cards]) => [pair, [...cards].sort()]),
    );
    expect(listed).toEqual(ONE_SENTENCE);
  });
});
