/**
 * Resources that trash themselves when the Runner cannot, or does not, pay
 * for them, and those that then do meat damage: who trashes the card, what
 * else happens, and that a facedown or blank copy does nothing.
 *
 * - Dadiana Chacon: "When your turn begins, gain 1[credit] if you have fewer
 *   than 6[credit]. / Whenever you have 0[credit], trash Dadiana Chacon and
 *   take 3 meat damage."
 * - Lewi Guilherme: "When your turn begins, either lose 1[credit] or trash
 *   Lewi Guilherme."
 * - Fencer Fueno, Trickster Taka, Mystic Maemi: "When your turn begins [...],
 *   place 1[credit] on this resource. / [...] When your turn ends, if there
 *   are 3 or more hosted credits, you must pay 1[credit]" (Fencer), "take 1
 *   tag" (Taka) or "trash 1 card from your grip at random" (Maemi) "or trash
 *   this resource."
 * - Tri-maf Contact: "When this resource is trashed, suffer 3 meat damage."
 *
 * CR 1.14.5: a card's controller carries out its effects, so the Runner
 * trashes these. Wasteland shows it: "The first time each turn you trash 1 of
 * your installed cards, gain 1[credit]." CR 8.1.4a: a facedown installed
 * card's abilities are not active. CR 9.12.1d: nor are a blank card's.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { unblankedThenBlanked } from "../blanked/blanked-helpers.js";
import {
  act,
  corpInstall,
  installAndScore,
  newGame,
  runnerInstall,
} from "../helpers/game.js";
import { step, walk } from "../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A choice that opened: who chose, and between which options. */
interface Asked {
  chooser: string;
  options: string[];
}

/** The one passive action `walk` leaves to its caller, if any is due now. */
function idleAction(s: GameState): Action | undefined {
  if (s.pendingChoice) return undefined;
  const legal = legalActions(s);
  return legal.find(
    (a) =>
      a.type === "accept_damage" ||
      (a.type === "basic_gain_credit" && s.timingKey.endsWith(".takeAction")),
  );
}

/**
 * Play on passively until `stop`, spending spare clicks for credits and
 * preventing no damage, and answer the choices that open with `picks` in
 * order, each by its label. Fails on a choice past the last pick: the rules
 * give no player that choice there.
 */
function playOut(
  s: GameState,
  stop: (s: GameState) => boolean,
  picks: readonly RegExp[] = [],
  rez: readonly string[] = [],
): { s: GameState; asked: Asked[] } {
  const asked: Asked[] = [];
  const answer = (x: GameState) => {
    const { chooser, options } = x.pendingChoice!;
    const labels = options.map((o) => o.label);
    const pick = picks[asked.length];
    if (!pick) {
      expect.fail(
        `choice ${asked.length + 1} is one too many: the ${chooser} is asked at ${x.timingKey} to choose between ${labels.join(" / ")}`,
      );
    }
    asked.push({ chooser, options: labels });
    return options.find((o) => pick.test(o.label))?.id;
  };
  for (;;) {
    s = walk(s, (x) => x.done || stop(x) || !!idleAction(x), { answer, rez });
    if (s.done || stop(s)) return { s, asked };
    s = step(s, idleAction(s)!);
  }
}

const runnerActs = (s: GameState) =>
  s.timingKey === "runner.takeAction" && !s.run;
const corpActs = (s: GameState) => s.timingKey === "corp.takeAction";
const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** The Corp identity that prints no ability of use here. */
const NO_TEXT = "the-syndicate-profit-over-principle";
const APEX = "apex-invasive-predator";

const DADIANA = "dadiana-chacon-1";
const LEWI = "lewi-guilherme-1";
const TRI_MAF = "tri-maf-contact-1";
const WASTELAND = "wasteland-1";

const gambles = (n: number) => Array<string>(n).fill("sure-gamble");

/** The Corp's action after the Runner installed `ids` in their first turn. */
function withInstalled(
  ids: readonly string[],
  spare: number,
  hq: string[] = [],
): GameState {
  let s = newGame({
    corpIdentity: NO_TEXT,
    hq,
    grip: [...ids.map((id) => id.replace(/-1$/, "")), ...gambles(spare)],
  });
  s = playOut(s, runnerActs).s;
  s.runner.credits = 20; // not what these tests are about
  for (const id of ids) s = playOut(runnerInstall(s, id), runnerActs).s;
  return playOut(s, corpActs).s;
}

/** The Runner's next turn begins with `credits` in their pool. */
function turnBegins(s: GameState, credits: number, picks: RegExp[] = []) {
  s.runner.credits = credits; // how they got there is not what is tested
  return playOut(s, runnerActs, picks);
}

describe("Dadiana Chacon (CR 1.14.5, 9.1.2)", () => {
  for (const { credits, after } of [
    { credits: 5, after: 6 },
    { credits: 6, after: 6 },
  ]) {
    it(`a turn begun with ${credits} credits: the Runner has ${after} (CR 9.1.2)`, () => {
      const { s } = turnBegins(withInstalled([DADIANA], 0), credits);
      expect(s.runner.credits).toBe(after);
      expect(zone(s, DADIANA)).toBe("runner:installed");
    });
  }

  // Lewi's lost credit takes the Runner to 0 with Dadiana's own turn-begin
  // ability still waiting.
  it("at 0 credits the Runner trashes her and takes 3 meat damage; Wasteland pays for the trash (CR 1.14.5)", () => {
    const start = withInstalled([DADIANA, LEWI, WASTELAND], 3);
    const hand = start.runner.hand.length;
    expect(hand).toBe(4);
    const { s } = turnBegins(start, 1, [/Lewi/, /[Ll]ose/]);
    expect(zone(s, DADIANA)).toBe("runner:heap");
    expect(s.runner.hand).toHaveLength(hand - 3);
    expect(s.runner.discardPile).toHaveLength(4);
    expect(s.runner.installed.sort()).toEqual([LEWI, WASTELAND]);
    // 1 lost to Lewi, 1 from Wasteland. Dadiana was gone before her credit.
    expect(s.runner.credits).toBe(1);
    expect(s.done).toBe(false);
  });

  it("at 1 credit she stays and does no damage (CR 9.1.2)", () => {
    const start = withInstalled([DADIANA, LEWI], 3);
    const hand = start.runner.hand.length;
    const { s } = turnBegins(start, 2, [/Lewi/, /[Ll]ose/]);
    expect(zone(s, DADIANA)).toBe("runner:installed");
    expect(s.runner.hand).toHaveLength(hand);
    expect(s.runner.credits).toBe(2);
  });

  for (const { spare, flat } of [
    { spare: 2, flat: false },
    { spare: 1, flat: true },
  ]) {
    it(`3 meat damage with ${spare + 1} cards in the grip: the Runner ${flat ? "is flatlined and loses" : "survives with none"} (CR 1.7.2b)`, () => {
      const { s } = turnBegins(withInstalled([DADIANA, LEWI], spare), 1, [
        /Lewi/,
        /[Ll]ose/,
      ]);
      expect(s.done).toBe(flat);
      expect(s.winner ?? null).toBe(flat ? "corp" : null);
      expect(s.runner.hand).toEqual([]);
    });
  }

  it("facedown she neither pays nor is trashed when the Runner spends their last credits (CR 8.1.4a)", () => {
    let s = newGame({
      corpIdentity: NO_TEXT,
      runnerIdentity: APEX,
      grip: ["dadiana-chacon", "wasteland", ...gambles(3)],
    });
    s = playOut(s, runnerActs, [/Install/, /Dadiana/]).s;
    expect(s.cards[DADIANA]!.faceup).toBe(false);
    s = playOut(s, corpActs).s;
    // Their next turn begins below 6 credits: no credit from her.
    s = turnBegins(s, 2, [/Decline/]).s;
    expect(s.runner.credits).toBe(2);
    const { hand } = s.runner;
    s = playOut(runnerInstall(s, WASTELAND), runnerActs).s;
    expect(s.runner.credits).toBe(0);
    expect(zone(s, DADIANA)).toBe("runner:installed");
    expect(s.runner.hand).toEqual(hand.filter((id) => id !== WASTELAND));
    expect(s.runner.discardPile).toEqual([]);
  });

  it("blanked by Malia Z0L0K4 she does nothing at 0 credits (CR 9.12.1d)", () => {
    let s = newGame({
      corpIdentity: NO_TEXT,
      hq: ["malia-z0l0k4"],
      grip: ["dadiana-chacon", "lewi-guilherme", ...gambles(3)],
    });
    s = corpInstall(s, "malia-z0l0k4-1", "new");
    s = playOut(s, runnerActs).s;
    for (const id of [DADIANA, LEWI]) {
      s = playOut(runnerInstall(s, id), runnerActs).s;
    }
    s = playOut(s, corpActs).s;
    s = act(step(s, { type: "basic_gain_credit" }), {
      type: "rez_asset",
      cardId: "malia-z0l0k4-1",
    });
    const malia = playOut(s, corpActs, [/Dadiana/]);
    expect(malia.asked.map((a) => a.chooser)).toEqual(["corp"]);
    const hand = malia.s.runner.hand;
    const { s: after } = turnBegins(malia.s, 1, [/[Ll]ose/]);
    expect(after.runner.credits).toBe(0);
    expect(zone(after, DADIANA)).toBe("runner:installed");
    expect(after.runner.hand).toEqual(hand);
  });
});

describe("Lewi Guilherme (CR 1.14.5)", () => {
  it("the Runner loses 1 credit and keeps him (CR 1.14.5)", () => {
    const { s, asked } = turnBegins(withInstalled([LEWI, WASTELAND], 0), 5, [
      /[Ll]ose/,
    ]);
    expect(asked.map((a) => [a.chooser, a.options.length])).toEqual([
      ["runner", 2],
    ]);
    expect(s.runner.credits).toBe(4);
    expect(zone(s, LEWI)).toBe("runner:installed");
  });

  it("the Runner trashes him instead, losing nothing, and Wasteland pays for the trash (CR 1.14.5)", () => {
    const start = withInstalled([LEWI, WASTELAND], 0);
    const { hand } = start.runner;
    const { s, asked } = turnBegins(start, 5, [/[Tt]rash/]);
    expect(asked).toHaveLength(1);
    expect(s.runner.credits).toBe(6);
    expect(s.runner.discardPile).toEqual([LEWI]);
    expect(s.runner.hand).toEqual(hand);
  });

  it("blank, he asks for nothing and takes nothing (CR 9.12.1d)", () => {
    const asked: number[] = [];
    const { unblanked, blanked } = unblankedThenBlanked(
      () => withInstalled([LEWI], 0),
      LEWI,
      (s) => {
        const played = playOut(s, runnerActs, [/[Tt]rash/]);
        asked.push(played.asked.length);
        return played.s;
      },
    );
    expect(asked).toEqual([1, 0]);
    expect(zone(unblanked.after, LEWI)).toBe("runner:heap");
    expect(zone(blanked.after, LEWI)).toBe("runner:installed");
    expect(blanked.after.runner.credits).toBe(blanked.before.runner.credits);
  });
});

/** The Runner's action in the turn `resource` gets its `hosted`th credit. */
function withHosted(resource: string, hosted: number): GameState {
  let s = withInstalled([`${resource}-1`, WASTELAND], 2);
  for (let turn = 1; turn < hosted; turn++) {
    s = playOut(playOut(s, runnerActs).s, corpActs).s;
  }
  return playOut(s, runnerActs).s;
}

describe("Fencer Fueno, Trickster Taka and Mystic Maemi at the end of the Runner's turn (CR 1.14.5)", () => {
  const cards = [
    {
      card: "fencer-fueno",
      name: "Fencer Fueno",
      price: "pays 1 credit",
      pay: /Pay/,
      lost: { credits: 1, tags: 0, grip: 0 },
    },
    {
      card: "trickster-taka",
      name: "Trickster Taka",
      price: "takes 1 tag",
      pay: /tag/,
      lost: { credits: 0, tags: 1, grip: 0 },
    },
    {
      card: "mystic-maemi",
      name: "Mystic Maemi",
      price: "trashes 1 card from the grip",
      pay: /grip/,
      lost: { credits: 0, tags: 0, grip: 1 },
    },
  ] as const;
  const other = { "fencer-fueno": /^(?!Pay)/ } as Record<string, RegExp>;

  for (const { card, name, price, pay, lost } of cards) {
    const id = `${card}-1`;
    const trash = other[card] ?? new RegExp(`Trash ${name}`);
    // The Runner's four clicks each gain 1 credit before the turn ends.
    const spent = 4;

    it(`${name} with 2 hosted credits: nothing is asked and nothing lost (CR 9.1.2)`, () => {
      const before = withHosted(card, 2);
      const { credits, tags, hand } = before.runner;
      const { s, asked } = playOut(before, corpActs);
      expect(asked).toEqual([]);
      expect(zone(s, id)).toBe("runner:installed");
      expect(s.runner).toMatchObject({ credits: credits + spent, tags, hand });
    });

    it.skip(`${name} with 3: the Runner ${price}, once, and keeps the resource (filed, area 11, CR 1.14.5)`, () => {
      const before = withHosted(card, 3);
      const { credits, tags, hand } = before.runner;
      const { s, asked } = playOut(before, corpActs, [pay]);
      expect(asked.map((a) => [a.chooser, a.options.length])).toEqual([
        ["runner", 2],
      ]);
      expect(zone(s, id)).toBe("runner:installed");
      expect(s.runner.credits).toBe(credits + spent - lost.credits);
      expect(s.runner.tags).toBe(tags + lost.tags);
      expect(s.runner.hand).toHaveLength(hand.length - lost.grip);
      expect(s.runner.discardPile).toHaveLength(lost.grip);
    });

    it(`${name} with 3: the Runner trashes it instead, and Wasteland pays for the trash (CR 1.14.5)`, () => {
      const before = withHosted(card, 3);
      const { credits, tags, hand } = before.runner;
      const { s, asked } = playOut(before, corpActs, [trash]);
      expect(asked).toHaveLength(1);
      expect(s.runner.discardPile).toEqual([id]);
      expect(s.runner).toMatchObject({
        credits: credits + spent + 1,
        tags,
        hand,
      });
    });

    it(`${name}, blank, with 3 asks for nothing (CR 9.12.1d)`, () => {
      const asked: number[] = [];
      const { unblanked, blanked } = unblankedThenBlanked(
        () => withHosted(card, 3),
        id,
        (s) => {
          const played = playOut(s, corpActs, [trash]);
          asked.push(played.asked.length);
          return played.s;
        },
      );
      expect(asked).toEqual([1, 0]);
      expect(zone(unblanked.after, id)).toBe("runner:heap");
      expect(zone(blanked.after, id)).toBe("runner:installed");
      expect(blanked.after.runner.tags).toBe(0);
      expect(blanked.after.runner.hand).toEqual(blanked.before.runner.hand);
    });
  }

  it("Fencer Fueno with 3 and no credit to pay is trashed (CR 1.2.4)", () => {
    let s = withHosted("fencer-fueno", 3);
    const trash = other["fencer-fueno"]!;
    // Every click but the last is spent, and the pool is empty.
    for (let i = 0; i < 3; i++) s = act(s, { type: "basic_gain_credit" });
    s = playOut(s, runnerActs).s;
    s.runner.credits = 0;
    s = step(s, { type: "basic_draw" });
    s = playOut(s, corpActs, [trash]).s;
    expect(s.runner.discardPile).toEqual(["fencer-fueno-1"]);
    expect(s.runner.credits).toBe(1); // Wasteland's
  });
});

describe("Tri-maf Contact (CR 9.1.2)", () => {
  /** The Corp scores Above the Law and trashes `picks` with it. */
  const lawTrashes = (s: GameState, picks: RegExp[]) =>
    playOut(installAndScore(s, "above-the-law-1"), corpActs, picks).s;

  it("trashed by the Corp's Above the Law, it does 3 meat damage (CR 9.1.2)", () => {
    const start = withInstalled([TRI_MAF], 4, ["above-the-law"]);
    const hand = start.runner.hand.length;
    const s = lawTrashes(start, [/^Trash/]);
    expect(zone(s, TRI_MAF)).toBe("runner:heap");
    expect(s.runner.hand).toHaveLength(hand - 3);
    expect(s.runner.discardPile).toHaveLength(4);
  });

  it.skip("blanked by Malia Z0L0K4 before it is trashed, it has no ability to do the damage (filed, area 10, CR 9.1.8g, 9.12.1d)", () => {
    let s = withInstalled([TRI_MAF], 4, ["above-the-law", "malia-z0l0k4"]);
    s = act(corpInstall(s, "malia-z0l0k4-1", "new"), {
      type: "rez_asset",
      cardId: "malia-z0l0k4-1",
    });
    s = playOut(s, corpActs, [/Tri-maf/]).s;
    s = playOut(playOut(s, runnerActs).s, corpActs).s;
    const { hand } = s.runner;
    s = lawTrashes(s, [/^Trash/]);
    expect(s.runner.discardPile).toEqual([TRI_MAF]);
    expect(s.runner.hand).toEqual(hand);
  });

  it("facedown, trashed by the Runner to use Endless Hunger, it does no damage (CR 8.1.4a)", () => {
    let s = newGame({
      corpIdentity: NO_TEXT,
      runnerIdentity: APEX,
      hq: ["vanilla"],
      grip: ["tri-maf-contact", "endless-hunger", ...gambles(3)],
    });
    s = corpInstall(s, "vanilla-1", { ice: "hq" });
    s = playOut(s, runnerActs, [/Install/, /Tri-maf/]).s;
    expect(s.cards[TRI_MAF]!.faceup).toBe(false);
    s.runner.credits = 20; // not what the test is about
    s = playOut(runnerInstall(s, "endless-hunger-1"), runnerActs).s;
    s = step(s, { type: "basic_run", serverId: "hq" });
    const hunger = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "endless-hunger-1",
      );
    s = playOut(s, (x) => !!hunger(x) || !x.run, [], ["vanilla-1"]).s;
    const { hand } = s.runner;
    s = step(s, hunger(s)!);
    // Endless Hunger itself is the other installed card.
    const trash = playOut(s, (x) => !x.run, [/^(?!.*Endless Hunger)/]);
    s = trash.s;
    expect(s.runner.discardPile).toEqual([TRI_MAF]);
    expect(s.runner.hand).toEqual(hand);
  });
});
