/**
 * Four ambushes with a price: Mr. Hendrik, Cerebral Overwriter, Project
 * Junebug and Edge of World (area 9, damage; written from the rules and the
 * printed text alone).
 *
 * Mr. Hendrik: "When the Runner accesses this upgrade while it is installed,
 * you may pay 2[credit] to do 1 core damage. If the Runner has any [click]
 * remaining, they may lose all their [click] to prevent this damage."
 * Cerebral Overwriter: "When the Runner accesses this asset while it is
 * installed, you may pay 3[credit] to do X core damage. X is equal to the
 * number of hosted advancement counters."
 * Project Junebug: "If you pay 1[credit] when the Runner accesses Project
 * Junebug, do 2 net damage for each advancement token on Project Junebug."
 * Edge of World: "When the Runner accesses this asset while it is installed,
 * you may pay 3[credit]. If you do, do 1 core damage for each piece of ice
 * protecting this server."
 *
 * CR 1.16.1: "If a player cannot pay the full cost of an action or ability
 * all at once with cards and counters they control, they cannot use the
 * effect associated with that cost." CR 1.16.11a: "If the indicated player
 * pays the indicated cost, the indicated instructions are resolved.
 * Otherwise, that part of the ability is not resolved." CR 9.12.2b: "If a
 * value aggregated in this way is less than or equal to 0, instead the part
 * of the effect associated with that value does not take place at all."
 * CR 10.4.2a, 10.4.2b: each point of net or core damage trashes 1 card from
 * the grip; core damage also reduces the maximum hand size by 1, from 5
 * (CR 5.5.3a).
 *
 * Each game: the Corp installs the ambush in a new remote and advances it or
 * installs ice there; the Runner runs past the unrezzed ice and accesses it,
 * with 5 cards in the grip, so no damage here flatlines them.
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  newGame,
  passRun,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";

interface Ambush {
  title: string;
  defId: string;
  /** What each of `amount` adds: an advancement counter or a piece of ice. */
  per: "none" | "counters" | "ice";
  price: number;
  type: "core" | "net";
  /** The damage with 2 counters or 2 ice (Mr. Hendrik: always 1). */
  damage: number;
}

const HENDRIK: Ambush = {
  title: "Mr. Hendrik",
  defId: "mr-hendrik",
  per: "none",
  price: 2,
  type: "core",
  damage: 1,
};
const OVERWRITER: Ambush = {
  title: "Cerebral Overwriter, 2 advancements",
  defId: "cerebral-overwriter",
  per: "counters",
  price: 3,
  type: "core",
  damage: 2,
};
const JUNEBUG: Ambush = {
  title: "Project Junebug, 2 advancements",
  defId: "project-junebug",
  per: "counters",
  price: 1,
  type: "net",
  damage: 4,
};
const EDGE: Ambush = {
  title: "Edge of World behind 2 ice",
  defId: "edge-of-world",
  per: "ice",
  price: 3,
  type: "core",
  damage: 2,
};
const ALL = [HENDRIK, OVERWRITER, JUNEBUG, EDGE];

const idOf = (card: Ambush) => `${card.defId}-1`;

/**
 * The game where the Runner has accessed the installed ambush and the Corp,
 * with `credits` credits, is asked about its price. `amount` is the number
 * of advancement counters on it, or of ice protecting its server. The Runner
 * first spends `clicksFirst` clicks to gain credits.
 */
function accessed(
  card: Ambush,
  credits: number,
  amount: number,
  clicksFirst = 0,
): GameState {
  const id = idOf(card);
  let s = newGame({
    hq: [card.defId, "ice-wall", "ice-wall"],
    grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, id, "new");
  const remote = serverOf(s, id);
  for (let i = 1; i <= amount; i++) {
    if (card.per === "counters") s = advance(s, id);
    if (card.per === "ice") {
      s = corpInstall(s, `ice-wall-${i}`, { ice: remote });
    }
  }
  s = toRunnerAction(s);
  for (let i = 0; i < clicksFirst; i++) {
    s = act(s, { type: "basic_gain_credit" });
  }
  // The Corp's credit pool: how it got there is not what this test is about.
  s.corp.credits = credits;
  s = passRun(act(s, { type: "basic_run", serverId: remote }));
  expect(s.pendingChoice?.sourceId).toBe(id);
  expect(s.pendingChoice?.chooser).toBe("corp");
  expect(s.corp.credits).toBe(credits);
  return s;
}

const mayPay = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "choose_option" && a.optionId === "pay",
  );
const mayLoseClicks = (s: GameState) =>
  legalActions(s).some((a) => a.type === "prevent_damage_lose_all_clicks");

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

/** The Runner lets the damage happen, where they are asked. */
const suffer = (s: GameState) =>
  legalActions(s).some((a) => a.type === "accept_damage")
    ? act(s, { type: "accept_damage" })
    : s;

/** What the Runner sees of their own pools and zones. */
function runnerSees(s: GameState) {
  const self = getPublicView(s, "runner").self;
  return {
    clicks: self.clicks,
    credits: self.credits,
    tags: self.tags,
    coreDamage: self.coreDamage,
    maxHandSize: self.maxHandSize,
    handCount: self.handCount,
    heapCount: self.discardPile.length,
  };
}

function afterDamage(
  was: ReturnType<typeof runnerSees>,
  type: "core" | "net",
  n: number,
) {
  return {
    ...was,
    coreDamage: was.coreDamage + (type === "core" ? n : 0),
    maxHandSize: 5 - (type === "core" ? n : 0),
    handCount: was.handCount - n,
    heapCount: was.heapCount + n,
  };
}

describe("an ambush with a price does its damage only when the Corp pays in full (CR 1.16.1, 1.16.11a, 10.4.2)", () => {
  it.each(ALL)(
    "$title: a Corp with exactly the price ($price) pays it all, and the Runner suffers $damage $type damage (CR 1.16.11a, 10.4.2)",
    (card) => {
      const s = accessed(card, card.price, 2);
      const was = runnerSees(s);
      expect(was).toMatchObject({ handCount: 5, maxHandSize: 5 });
      const after = suffer(choose(s, "pay"));
      expect(after.corp.credits).toBe(0);
      expect(runnerSees(after)).toEqual(
        afterDamage(was, card.type, card.damage),
      );
      expect(after.done).toBe(false);
    },
  );

  it.each(ALL)(
    "$title: a Corp 1 credit short of the price ($price) cannot pay, and the Runner suffers no damage (CR 1.16.1)",
    (card) => {
      const s = accessed(card, card.price - 1, 2);
      const was = runnerSees(s);
      expect(mayPay(s)).toBe(false);
      expect(
        applyAction(s, { type: "choose_option", optionId: "pay" }).ok,
      ).toBe(false);
      const after = passRun(choose(s, "decline"));
      expect(after.run).toBeNull();
      expect(after.corp.credits).toBe(card.price - 1);
      expect(runnerSees(after)).toEqual(was);
    },
  );

  it.each(ALL)(
    "$title: a Corp that could pay the price ($price) and declines keeps its credits, and the Runner suffers no damage (CR 1.16.11a)",
    (card) => {
      const s = accessed(card, card.price, 2);
      const was = runnerSees(s);
      expect(mayPay(s)).toBe(true);
      expect(s.pendingChoice!.options.map((o) => o.label)).toEqual([
        `Pay ${card.price}¢: do ${card.damage} ${card.type} damage`,
        "Decline",
      ]);
      const after = passRun(choose(s, "decline"));
      expect(after.run).toBeNull();
      expect(after.corp.credits).toBe(card.price);
      expect(runnerSees(after)).toEqual(was);
    },
  );
});

const COUNTED = [
  { ...OVERWRITER, title: "Cerebral Overwriter, 0 advancements" },
  { ...JUNEBUG, title: "Project Junebug, 0 advancements" },
  { ...EDGE, title: "Edge of World behind no ice" },
];

describe("an ambush whose damage comes to 0 does none (CR 9.12.2b)", () => {
  it.each(COUNTED)(
    "$title: whatever the Corp chooses, the Runner suffers no damage (CR 9.12.2b)",
    (card) => {
      const s = accessed(card, card.price, 0);
      const was = runnerSees(s);
      const options = s.pendingChoice!.options.map((o) => o.id);
      expect(options).toContain("decline");
      for (const optionId of options) {
        const after = passRun(suffer(choose(s, optionId)));
        expect(after.run, optionId).toBeNull();
        expect(runnerSees(after), optionId).toEqual(was);
      }
    },
  );

  // No rule makes a cost unpayable because what it buys comes to 0: a player
  // who can pay the full cost may pay it (CR 1.16.1, 1.16.11a).
  it.each(COUNTED)(
    "$title: a Corp with the price ($price) may still pay it, for no damage (CR 1.16.1, 1.16.11a, 9.12.2b)",
    (card) => {
      const s = accessed(card, card.price, 0);
      const was = runnerSees(s);
      expect(mayPay(s), "the Corp may pay the price").toBe(true);
      const after = suffer(choose(s, "pay"));
      expect(after.corp.credits).toBe(0);
      expect(runnerSees(after)).toEqual(was);
    },
  );
});

describe("only Mr. Hendrik lets the Runner lose all their clicks to prevent the damage (CR 1.2.1)", () => {
  it("Mr. Hendrik: a Runner with 3 clicks remaining may lose all 3 to prevent the core damage; the Corp's 2 credits stay spent (CR 9.9.5)", () => {
    const s = choose(accessed(HENDRIK, 2, 0), "pay");
    const was = runnerSees(s);
    expect(was.clicks).toBe(3);
    expect(mayLoseClicks(s)).toBe(true);
    const after = passRun(act(s, { type: "prevent_damage_lose_all_clicks" }));
    expect(after.run).toBeNull();
    expect(runnerSees(after)).toEqual({ ...was, clicks: 0 });
    expect(after.corp.credits).toBe(0);
  });

  it("Mr. Hendrik: a Runner who ran with their last click has none to lose, and suffers the 1 core damage", () => {
    const paid = choose(accessed(HENDRIK, 2, 0, 3), "pay");
    expect(mayLoseClicks(paid)).toBe(false);
    expect(
      applyAction(paid, { type: "prevent_damage_lose_all_clicks" }).ok,
    ).toBe(false);
    expect(runnerSees(suffer(paid))).toMatchObject({
      clicks: 0,
      coreDamage: 1,
      maxHandSize: 4,
      handCount: 4,
      heapCount: 1,
    });
  });

  it.each([OVERWRITER, EDGE])(
    "$title: a Runner with 3 clicks remaining cannot lose them to prevent the damage (CR 1.2.1, 9.9.3)",
    (card) => {
      const asked = accessed(card, card.price, 2);
      const was = runnerSees(asked);
      expect(was.clicks).toBe(3);
      const s = choose(asked, "pay");
      expect(mayLoseClicks(s)).toBe(false);
      expect(
        applyAction(s, { type: "prevent_damage_lose_all_clicks" }).ok,
      ).toBe(false);
      expect(runnerSees(suffer(s))).toEqual(
        afterDamage(was, card.type, card.damage),
      );
    },
  );
});
