/**
 * An ability that pauses for a choice, or for another ability, carries on
 * afterwards: the rest of its instructions once each and in printed order,
 * and every other ability still waiting in the window it came from.
 *
 * - CR 9.1.2a: when another ability meets its condition in the middle, "the
 *   current instruction finishes resolving, then more recent abilities fully
 *   resolve before the next instruction of the original ability."
 * - CR 10.3.2: "a new reaction window immediately opens to handle those
 *   abilities, even if this takes place during another reaction window."
 * - CR 9.2.8d: a player "may trigger their pending abilities in any order".
 * - CR 9.6.4b, 9.2.8a: each ability that met its condition is pending.
 * - CR 9.11.3: usually each sentence is one instruction. CR 9.11.4f: paying a
 *   nested cost ends an instruction, and what it pays for is the next one.
 * - CR 9.11.4b, example 1: Shipment from MirrorMorph's "Install up to 3
 *   cards" is one instruction for each install.
 * - CR 8.6.7f, g: an event or operation is trashed after it has resolved.
 *
 * Sudden Commandment played by Sudden Commandment is in
 * `tests/printed/tl-survivors-3a-card-conditions.test.ts`.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  runnerInstall,
} from "../../helpers/game.js";
import { step, walk } from "../../helpers/walk.js";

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
  s.timingKey === "runner.takeAction" && !s.run && !s.pendingChoice;
const corpActs = (s: GameState) =>
  s.timingKey === "corp.takeAction" && !s.pendingChoice;
const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/** The Corp identity that prints no ability of use here. */
const NO_TEXT = "the-syndicate-profit-over-principle";

/** At the Runner's action, with credits to spare. */
function runnerTurn(setup: Parameters<typeof newGame>[0]): GameState {
  const s = playOut(newGame({ corpIdentity: NO_TEXT, ...setup }), runnerActs).s;
  s.corp.credits = 20; // how they got them is not what these tests are about
  s.runner.credits = 20;
  return s;
}

const chooserOfEach = (asked: Asked[]) => asked.map((a) => a.chooser);

// Aesop's Pawnshop: "When your turn begins, you may trash 1 of your other
// installed cards. If you do, gain 3[credit]." Tri-maf Contact: "When this
// resource is trashed, suffer 3 meat damage." Steelskin Scarring: "When this
// event is trashed from your grip or stack, you may draw 2 cards." Fermenter
// and Daily Casts: "When your turn begins, place 1 virus counter on this
// program" and "take 2[credit] from this resource".
describe("Aesop's Pawnshop trashes Tri-maf Contact, whose damage trashes Steelskin Scarring (CR 9.1.2a, 10.3.2)", () => {
  const FERMENTER = "fermenter-1";

  /** The Corp's action; the Runner has a grip of exactly 3. */
  function ready(): GameState {
    let s = runnerTurn({
      grip: [
        "aesops-pawnshop",
        "tri-maf-contact",
        "fermenter",
        "daily-casts",
        "steelskin-scarring",
        "sure-gamble",
      ],
    });
    for (const id of ["aesops-pawnshop-1", "tri-maf-contact-1", FERMENTER]) {
      s = playOut(runnerInstall(s, id), runnerActs).s;
    }
    s = playOut(runnerInstall(s, "daily-casts-1"), corpActs).s;
    expect(s.runner.hand).toHaveLength(3);
    return s;
  }
  /** Aesop's first, trashing Tri-maf Contact, up to Steelskin's offer. */
  const toSteelskin = (s: GameState) =>
    playOut(s, (x) => zone(x, "steelskin-scarring-1") === "runner:heap", [
      /Aesop/,
      /^Trash/,
      /Tri-maf/,
    ]).s;

  it.skip("the damage and Steelskin's draw come before Aesop's 3 credits, which are the next instruction (filed, area 11, CR 9.1.2a, 9.11.4f)", () => {
    const start = ready();
    const { credits } = start.runner;
    const s = toSteelskin(start);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
      expect.stringMatching(/[Dd]raw/),
      "Decline",
    ]);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBe(credits);
  });

  for (const { first, rest } of [
    { first: /Daily Casts/, rest: "Fermenter" },
    { first: /Fermenter/, rest: "Daily Casts" },
  ]) {
    it(`then the abilities still waiting are offered and each resolves once, ${rest} last (CR 9.2.8d)`, () => {
      const start = ready();
      const { credits } = start.runner;
      const { s, asked } = playOut(start, runnerActs, [
        /Aesop/,
        /^Trash/,
        /Tri-maf/,
        /[Dd]raw/,
        first,
      ]);
      expect(asked).toHaveLength(5);
      expect(new Set(chooserOfEach(asked))).toEqual(new Set(["runner"]));
      expect(anyOrder(asked[0]!.options)).toEqual(
        anyOrder(["Aesop’s Pawnshop", "Fermenter", "Daily Casts"]),
      );
      expect(anyOrder(asked[4]!.options)).toEqual(
        anyOrder(["Fermenter", "Daily Casts"]),
      );
      expect(s.runner.credits).toBe(credits + 3 + 2);
      expect(s.cards[FERMENTER]!.virusCounters).toBe(2); // 1 from its install
      expect(s.runner.hand).toHaveLength(2);
      expect(anyOrder(s.runner.discardPile)).toEqual(
        anyOrder([
          "tri-maf-contact-1",
          "steelskin-scarring-1",
          "sure-gamble-1",
          "runner-program-1",
        ]),
      );
      expect(s.runner.clicks).toBe(4);
    });
  }

  it("declining Steelskin's draw changes nothing else (CR 9.1.6)", () => {
    const start = ready();
    const { credits } = start.runner;
    const { s } = playOut(start, runnerActs, [
      /Aesop/,
      /^Trash/,
      /Tri-maf/,
      /Decline/,
      /Fermenter/,
    ]);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBe(credits + 5);
    expect(s.cards[FERMENTER]!.virusCounters).toBe(2);
  });
});

// Bio-Ethics Association: "When your turn begins, do 1 net damage if there is
// no ice protecting this server." PAD Campaign: "When your turn begins, gain
// 1[credit]." Strike Fund: "When this event is trashed from your grip or
// stack, you may gain 2[credit]."
describe("the Runner's Strike Fund interrupts the Corp's turn-begin abilities (CR 9.1.2a, 10.3.2, 9.2.8d)", () => {
  it("after each Strike Fund the Corp goes on choosing among what is left, and all of it resolves (CR 9.2.8d)", () => {
    let s = newGame({
      corpIdentity: NO_TEXT,
      hq: ["bio-ethics-association", "bio-ethics-association", "pad-campaign"],
      grip: ["strike-fund", "strike-fund", "strike-fund"],
    });
    s.corp.credits = 20; // how they got them is not what the test is about
    for (const id of [
      "bio-ethics-association-1",
      "bio-ethics-association-2",
      "pad-campaign-1",
    ]) {
      s = rez(corpInstall(s, id, "new"), id);
    }
    s = playOut(s, runnerActs).s;
    // Only Strike Funds are left for the damage to trash.
    s = playOut(runnerInstall(s, "runner-program-1"), runnerActs).s;
    s = playOut(
      s,
      (x) => x.timingKey === "corp.turnBegins" && !!x.pendingChoice,
    ).s;
    const { corp, runner } = s;
    const { s: after, asked } = playOut(s, corpActs, [
      /Bio-Ethics/,
      /[Gg]ain/,
      /Bio-Ethics/,
      /[Gg]ain/,
    ]);
    expect(chooserOfEach(asked)).toEqual(["corp", "runner", "corp", "runner"]);
    expect(anyOrder(asked[0]!.options)).toEqual(
      anyOrder([
        "Bio-Ethics Association",
        "Bio-Ethics Association",
        "PAD Campaign",
      ]),
    );
    expect(anyOrder(asked[2]!.options)).toEqual(
      anyOrder(["Bio-Ethics Association", "PAD Campaign"]),
    );
    expect(after.runner.hand).toHaveLength(1);
    expect(after.runner.discardPile).toHaveLength(2);
    expect(after.runner.credits).toBe(runner.credits + 4);
    expect(after.corp.credits).toBe(corp.credits + 1);
    expect(after.corp.clicks).toBe(3);
    // The mandatory draw came once, after them all.
    expect(after.corp.hand).toHaveLength(corp.hand.length + 1);
  });
});

// "Install up to 3 cards from HQ (one at a time and paying all install
// costs)." Turtlebacks: "Gain 1[credit] whenever you create a server."
describe("Shipment from MirrorMorph with Turtlebacks (CR 9.11.4b.ex1, 9.1.2a)", () => {
  const SHIPMENT = "shipment-from-mirrormorph-1";
  function played(): GameState {
    let s = newGame({
      corpIdentity: NO_TEXT,
      hq: [
        "turtlebacks",
        "shipment-from-mirrormorph",
        "pad-campaign",
        "vanilla",
        "snare",
      ],
    });
    s.corp.credits = 20; // how they got them is not what the tests are about
    s = rez(corpInstall(s, "turtlebacks-1", "new"), "turtlebacks-1");
    return play(playOut(s, corpActs).s, SHIPMENT);
  }

  it("each install is finished, and Turtlebacks paid, before the next is chosen (CR 9.11.4b)", () => {
    let s = played();
    const { credits, clicks } = s.corp;
    const seen: { credits: number; hq: number }[] = [];
    for (const [name, where] of [
      ["PAD Campaign", /new remote/],
      ["Snare!", /new remote/],
      ["Vanilla", /HQ/],
    ] as const) {
      expect(s.pendingChoice?.chooser).toBe("corp");
      seen.push({
        credits: s.corp.credits - credits,
        hq: s.corp.hand.length,
      });
      for (const pick of [new RegExp(name), where]) {
        const option = s.pendingChoice!.options.find((o) => pick.test(o.label));
        s = step(s, { type: "choose_option", optionId: option!.id });
      }
    }
    expect(seen).toEqual([
      { credits: 0, hq: 4 },
      { credits: 1, hq: 3 },
      { credits: 2, hq: 2 },
    ]);
    s = playOut(s, corpActs).s;
    expect(zone(s, "pad-campaign-1")).toMatch(/^server:remote-\d+:root$/);
    expect(zone(s, "snare-1")).toMatch(/^server:remote-\d+:root$/);
    expect(zone(s, "vanilla-1")).toBe("server:hq:ice");
    expect(s.corp.hand).toEqual(["corp-asset-1"]);
    expect(s.corp.credits).toBe(credits + 2);
    expect(s.corp.clicks).toBe(clicks);
    expect(s.corp.discardPile).toEqual([SHIPMENT]);
  });

  it.skip("the operation is not in Archives until it has resolved (filed, area 11, CR 8.6.7a, 8.6.7g)", () => {
    let s = played();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.corp.discardPile).toEqual([]);
    s = playOut(s, corpActs, [/None/]).s;
    expect(s.corp.discardPile).toEqual([SHIPMENT]);
  });

  it("the Corp may stop after 1 install: no further card is asked for (CR 9.1.6)", () => {
    let s = played();
    const { credits } = s.corp;
    const played1 = playOut(s, corpActs, [
      /PAD Campaign/,
      /new remote/,
      /None/,
    ]);
    s = played1.s;
    expect(played1.asked).toHaveLength(3);
    expect(s.corp.hand).toHaveLength(3);
    expect(s.corp.credits).toBe(credits + 1);
    expect(s.corp.discardPile).toEqual([SHIPMENT]);
  });
});

// "Look at the top 10 cards of your stack. If any of those cards are programs,
// you may install one of them, lowering the install cost by 5. Trash the rest
// of those cards."
describe("Frantic Coding trashes Strike Fund from the stack (CR 9.1.2, 9.11.3)", () => {
  const gambles = (n: number) => Array<string>(n).fill("sure-gamble");

  function playFrantic(stack: string[], picks: RegExp[]) {
    let s = runnerTurn({ grip: ["frantic-coding"], stack });
    const { deck } = s.runner;
    s = play(s, "frantic-coding-1");
    const { credits } = s.runner;
    return { ...playOut(s, runnerActs, picks), deck, credits };
  }

  it("the program is installed, the other 9 are trashed, Strike Fund pays, and the event is trashed last (CR 8.6.7g)", () => {
    const { s, asked, deck, credits } = playFrantic(
      ["strike-fund", "fermenter", ...gambles(12)],
      [/Fermenter/, /[Gg]ain/],
    );
    expect(asked).toHaveLength(2);
    expect(s.runner.installed).toEqual(["fermenter-1"]);
    expect(s.runner.credits).toBe(credits + 2);
    expect(s.runner.deck).toEqual(deck.slice(10));
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder([
        ...deck.slice(0, 10).filter((id) => id !== "fermenter-1"),
        "frantic-coding-1",
      ]),
    );
    expect(s.runner.discardPile.at(-1)).toBe("frantic-coding-1");
  });

  it.skip("Strike Fund and Steelskin Scarring trashed together both make their offer, in the order the Runner picks (filed, area 11, CR 9.6.4b, 9.2.8d)", () => {
    const { s, asked, credits } = playFrantic(
      ["strike-fund", "fermenter", "steelskin-scarring", ...gambles(12)],
      [/Fermenter/, /Steelskin|[Gg]ain/, /[Dd]raw|[Gg]ain/, /[Dd]raw|[Gg]ain/],
    );
    expect(anyOrder(asked[1]!.options)).toEqual(
      anyOrder(["Strike Fund", "Steelskin Scarring"]),
    );
    expect(asked).toHaveLength(4);
    expect(s.runner.credits).toBe(credits + 2);
    expect(s.runner.hand).toHaveLength(3); // Marjanah and the two drawn
  });
});

// Legwork: "Run HQ. If successful, access 2 additional cards when you breach
// HQ." Snare!: "When the Runner accesses this asset anywhere except in
// Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and do 3
// net damage." Net Shield: "The first time each turn you would suffer net
// damage, you may pay 1[credit] to prevent 1 net damage."
describe("Snare! in the middle of Legwork's three accesses (CR 9.1.2, 9.1.2a)", () => {
  /** Play Legwork into an HQ of Snare!, Hedge Fund and one more card. */
  function legwork(filler: string[], prevent: boolean, picks: RegExp[]) {
    let s = runnerTurn({
      hq: ["snare", "hedge-fund"],
      grip: ["legwork", "net-shield", ...filler],
    });
    for (const id of ["net-shield-1", "runner-program-1"]) {
      s = playOut(runnerInstall(s, id), runnerActs).s;
    }
    const before = s;
    s = act(s, {
      type: "play_event",
      cardId: "legwork-1",
      serverId: "hq",
    } as Action);
    const asked: Asked[] = [];
    let accesses = 0;
    const shield = (x: GameState) =>
      legalActions(x).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "net-shield-1",
      );
    const access = (x: GameState) =>
      legalActions(x).find((a) => a.type === "access_card");
    for (;;) {
      const next = playOut(
        s,
        (x) => runnerActs(x) || (prevent && !!shield(x)) || !!access(x),
        picks.slice(asked.length),
      );
      asked.push(...next.asked);
      s = next.s;
      const action = (prevent && shield(s)) || access(s);
      if (!action) return { before, s, asked, accesses };
      if (action.type === "access_card") accesses++;
      s = step(s, action);
    }
  }
  const gambles = (n: number) => Array<string>(n).fill("sure-gamble");

  for (const { prevent, damage, paid } of [
    { prevent: true, damage: 2, paid: 1 },
    { prevent: false, damage: 3, paid: 0 },
  ]) {
    it(`the Corp pays 4, the Runner takes 1 tag and ${damage} net damage, ${prevent ? "preventing 1, " : ""}and all three cards are accessed (CR 9.1.2)`, () => {
      const { before, s, asked, accesses } = legwork(gambles(5), prevent, [
        /Pay/,
      ]);
      expect(chooserOfEach(asked)).toEqual(["corp"]);
      expect(accesses).toBe(3);
      expect(s.corp.credits).toBe(before.corp.credits - 4);
      expect(s.corp.hand).toEqual(before.corp.hand);
      expect(s.runner.tags).toBe(1);
      expect(s.runner.credits).toBe(before.runner.credits - 2 - paid);
      expect(s.runner.hand).toHaveLength(5 - damage);
      expect(s.runner.discardPile).toHaveLength(damage + 1);
      expect(s.runner.discardPile).toContain("legwork-1");
    });
  }

  it("the Corp declines: no tag, no damage, and the accesses go on (CR 9.1.6)", () => {
    const { before, s, accesses } = legwork(gambles(5), true, [/Decline/]);
    expect(accesses).toBe(3);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toHaveLength(5);
  });

  it("a Strike Fund its damage trashes makes its offer, and the accesses go on (CR 9.1.2a)", () => {
    const { before, s, asked, accesses } = legwork(
      ["strike-fund", ...gambles(2)],
      false,
      [/Pay/, /[Gg]ain/],
    );
    expect(chooserOfEach(asked)).toEqual(["corp", "runner"]);
    expect(accesses).toBe(3);
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.runner.hand).toEqual([]);
  });

  it.skip("two Strike Funds its damage trashes together each make their offer (filed, area 11, CR 9.6.4b)", () => {
    const { before, s, accesses } = legwork(
      ["strike-fund", "strike-fund", "sure-gamble"],
      false,
      // Which of the two goes first, then each one's own offer.
      [/Pay/, ...Array<RegExp>(3).fill(/Strike Fund|[Gg]ain/)],
    );
    expect(accesses).toBe(3);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.credits).toBe(before.runner.credits - 2 + 4);
  });
});
