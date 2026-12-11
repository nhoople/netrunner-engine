/**
 * "When the Runner accesses this ... while it is installed" abilities:
 * they fire for a card installed onto Worlds Plaza, and do nothing for a
 * card accessed from HQ or R&D (written from the rules and the printed text
 * alone, TL-backfill-2).
 *
 * Urtica Cipher: "When the Runner accesses this asset while it is installed,
 * do 2 net damage plus 1 net damage for each hosted advancement counter."
 * Chekist Scion: "When the Runner accesses this asset while it is installed,
 * give them 1 tag plus 1 tag for each hosted advancement counter."
 * Cerebral Overwriter: "You can advance this asset. When the Runner accesses
 * this asset while it is installed, you may pay 3[credit] to do X core
 * damage. X is equal to the number of hosted advancement counters."
 * Mr. Hendrik: "When the Runner accesses this upgrade while it is installed,
 * you may pay 2[credit] to do 1 core damage. If the Runner has any [click]
 * remaining, they may lose all their [click] to prevent this damage."
 * Worlds Plaza: "Worlds Plaza can host up to 3 assets. [click]: Install an
 * asset from HQ on Worlds Plaza and rez it, lowering its rez cost by 2, if
 * able."
 *
 * CR 7.2.1: "The card is accessed. Conditions related to accessing this card
 * are met." CR 9.1.8a: "Conditional abilities that meet their conditions
 * when their source card is accessed are active even while that card is
 * inactive." CR 1.13.2: "The state of being hosted is distinct, but not
 * exclusive from, the state of being installed." CR 8.5.1a: a card
 * installed onto another card is hosted on it. So a card Worlds Plaza
 * installed is installed, and its ability fires when it is accessed there.
 * A card in HQ or R&D is not installed, so the printed condition "while it
 * is installed" is not met there (CR 1.2.1: the card text governs).
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  rez,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { accessFromHq, setZone } from "../../helpers/setup.js";

const PLAZA = "worlds-plaza-1";
const GRIP = ["sure-gamble-1", "sure-gamble-2", "sure-gamble-3"];

/** What the ability could change: the Runner's grip, heap, core damage and tags, and the Corp's credits. */
function outcome(s: GameState) {
  return {
    grip: s.runner.hand.length,
    heap: s.runner.discardPile.length,
    coreDamage: s.runner.coreDamage,
    tags: s.runner.tags,
    corpCredits: s.corp.credits,
  };
}

/**
 * Finish the access in progress and the run: every window passed, the Corp
 * pays for an optional ability whenever offered (so an ability that should
 * not fire shows up), the Runner takes any damage, and each card offered is
 * accessed without trashing it. Returns the cards the Runner was offered to
 * trash on the way, which shows which cards were accessed.
 */
function finishRun(s: GameState): { state: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 80 && (s.run || s.pendingChoice); i++) {
    const legal = legalActions(s);
    for (const a of legal) {
      if (a.type === "trash_accessed") accessed.push(a.cardId);
    }
    const choose = legal.filter((a) => a.type === "choose_option");
    const next: Action | undefined =
      choose.find((a) => a.optionId === "pay") ??
      choose[0] ??
      legal.find((a) => a.type === "accept_damage") ??
      legal.find((a) => a.type === "accept_tags") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    const result = applyAction(s, next);
    if (!result.ok) throw new Error(`${next.type}: ${result.error}`);
    s = result.state;
  }
  if (s.run) throw new Error("the run did not end");
  return { state: s, accessed: [...new Set(accessed)] };
}

describe('An asset installed on Worlds Plaza is installed: its "while installed" access ability fires (CR 9.1.8a, 1.13.2, 8.5.1a)', () => {
  /** Worlds Plaza rezzed in a remote with `asset` installed and rezzed on it, the Runner breaching that server. */
  function plazaWith(asset: string, advanced = false): GameState {
    const id = `${asset}-1`;
    let s = newGame({
      hq: ["worlds-plaza", asset],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    setZone(s, "corp:hq", [PLAZA, id]);
    setZone(s, "runner:grip", GRIP);
    s = corpInstall(s, PLAZA, "new");
    s = rez(s, PLAZA);
    s = act(s, {
      type: "use_paid_ability",
      cardId: PLAZA,
      abilityId: "worlds-plaza-install",
    });
    const pick = s.pendingChoice?.options.find((o) => o.id.includes(id));
    if (pick) s = act(s, { type: "choose_option", optionId: pick.id });
    expect(s.cards[id]?.hostId).toBe(PLAZA);
    if (advanced) s = advance(s, id);
    s = endTurn(s);
    // The Corp's credits: enough to pay for an optional ability (not what
    // this test is about).
    s.corp.credits = 10;
    return startRun(s, serverOf(s, PLAZA), "breach", null);
  }

  it("Urtica Cipher on Worlds Plaza, accessed, does 2 net damage", () => {
    const s = plazaWith("urtica-cipher");
    const before = outcome(s);
    const { state, accessed } = finishRun(s);
    expect(accessed).toContain("urtica-cipher-1");
    expect(outcome(state)).toEqual({
      ...before,
      grip: before.grip - 2,
      heap: before.heap + 2,
    });
  });

  it("Chekist Scion on Worlds Plaza, accessed, gives the Runner 1 tag", () => {
    const s = plazaWith("chekist-scion");
    const before = outcome(s);
    const { state, accessed } = finishRun(s);
    expect(accessed).toContain("chekist-scion-1");
    expect(outcome(state)).toEqual({ ...before, tags: before.tags + 1 });
  });

  it.skip("Cerebral Overwriter on Worlds Plaza with 1 advancement counter, accessed: the Corp may pay 3 credits to do 1 core damage (CR 9.1.8a, 8.5.1a) (filed, cut C)", () => {
    const s = plazaWith("cerebral-overwriter", true);
    expect(s.cards["cerebral-overwriter-1"]?.advancementCounters).toBe(1);
    const before = outcome(s);
    const { state, accessed } = finishRun(s);
    expect(accessed).toContain("cerebral-overwriter-1");
    expect(outcome(state)).toEqual({
      ...before,
      grip: before.grip - 1,
      heap: before.heap + 1,
      coreDamage: before.coreDamage + 1,
      corpCredits: before.corpCredits - 3,
    });
  });
});

/** The change each card's ability makes when it fires, from its printed text. */
const FIRES: Record<
  string,
  { kind: "asset" | "upgrade"; change: Partial<ReturnType<typeof outcome>> }
> = {
  // 2 net damage: 2 cards from the grip to the heap.
  "urtica-cipher": { kind: "asset", change: { grip: -2, heap: 2 } },
  // Pay 2: 1 core damage (the Runner does not prevent it).
  "mr-hendrik": {
    kind: "upgrade",
    change: { grip: -1, heap: 1, coreDamage: 1, corpCredits: -2 },
  },
  // Pay 3: X core damage, X the 1 advancement counter the control places.
  "cerebral-overwriter": {
    kind: "asset",
    change: { grip: -1, heap: 1, coreDamage: 1, corpCredits: -3 },
  },
  // 1 tag.
  "chekist-scion": { kind: "asset", change: { tags: 1 } },
};

function applied(
  before: ReturnType<typeof outcome>,
  change: Partial<ReturnType<typeof outcome>>,
) {
  const after = { ...before };
  for (const [key, delta] of Object.entries(change)) {
    after[key as keyof typeof after] += delta;
  }
  return after;
}

describe('"While installed" access abilities do nothing when the card is accessed from HQ or R&D (CR 1.2.1, 7.2.1)', () => {
  for (const card of Object.keys(FIRES)) {
    const id = `${card}-1`;

    it(`${card} accessed from HQ does nothing`, () => {
      let s = newGame({
        hq: [card],
        grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      });
      setZone(s, "corp:hq", [id]);
      setZone(s, "runner:grip", GRIP);
      s = endTurn(s);
      // The Corp's credits: enough to pay for an optional ability.
      s.corp.credits = 10;
      s = startRun(s, "hq", "breach", null);
      const before = outcome(s);
      s = accessFromHq(s, id);
      const { state, accessed } = finishRun(s);
      expect(accessed).toContain(id);
      expect(outcome(state)).toEqual(before);
    });

    it(`${card} accessed from R&D does nothing`, () => {
      // The Corp draws the top card before its first action (CR 5.6.2), so
      // Hedge Fund goes to HQ and this card is on top of R&D.
      let s = newGame({
        rd: ["hedge-fund", card],
        grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      });
      setZone(s, "runner:grip", GRIP);
      expect(s.corp.deck[0]).toBe(id);
      s = endTurn(s);
      s.corp.credits = 10;
      s = startRun(s, "rd", "breach", null);
      const before = outcome(s);
      const { state, accessed } = finishRun(s);
      expect(accessed).toContain(id);
      expect(outcome(state)).toEqual(before);
    });

    it(`control: ${card} installed in a remote and accessed fires`, () => {
      let s = newGame({
        hq: [card],
        grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      });
      setZone(s, "corp:hq", [id]);
      setZone(s, "runner:grip", GRIP);
      s = corpInstall(s, id, "new");
      if (card === "cerebral-overwriter") s = advance(s, id);
      s = endTurn(s);
      s.corp.credits = 10;
      s = startRun(s, serverOf(s, id), "breach", null);
      const before = outcome(s);
      const { state, accessed } = finishRun(s);
      expect(accessed).toContain(id);
      expect(outcome(state)).toEqual(applied(before, FIRES[card]!.change));
    });
  }
});
