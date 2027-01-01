/**
 * A credit tally is one gain_credits (CR 9.12.2b, 9.12.2c).
 * A type search of R&D is one kind.
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  createInitialState,
  crDataPresent,
  evalEffect,
  fx,
  instantiateCard,
  validateEffectTree,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { abilityCreditTally } from "../../../src/effects/keywordsAndCredits/creditTally.js";
import { newRemote, putCard, setZone } from "../../helpers/setup.js";

/** Answer the open choice: a search is the Corp's pick (CR 8.7.2, 8.7.2e). */
function pick(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
});

describe("credit tallies", () => {
  it("gains 2¢ per tag as one gain_credits", () => {
    const effect = {
      op: "do" as const,
      action: {
        kind: "gain_credits" as const,
        side: "corp" as const,
        amount: 0,
        tally: { count: "runner_tags" as const, per: 2, side: "corp" as const },
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const s = structuredClone(createInitialState());
    s.runner.tags = 3;
    const before = s.corp.credits;
    const r = evalEffect({ state: s, sourceId: s.corp.identityId }, effect);
    expect(r.ok).toBe(true);
    expect(s.corp.credits).toBe(before + 6);
  });

  it("loses 4¢ per advancement counter as one lose_credits", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard(
      "reversed-accounts",
      "ra-1",
      "server:remote-1:root",
    );
    asset.advancementCounters = 2;
    s.cards["ra-1"] = asset;
    s.runner.credits = 20;
    const effect = {
      op: "do" as const,
      action: {
        kind: "lose_credits" as const,
        side: "runner" as const,
        amount: 0,
        tally: {
          count: "source_advancement_counters" as const,
          per: 4,
          side: "runner" as const,
        },
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const r = evalEffect({ state: s, sourceId: "ra-1" }, effect);
    expect(r.ok).toBe(true);
    expect(s.runner.credits).toBe(12);
  });

  it("does not lose when the tally is 0", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard(
      "reversed-accounts",
      "ra-1",
      "server:remote-1:root",
    );
    asset.advancementCounters = 0;
    s.cards["ra-1"] = asset;
    const before = s.runner.credits;
    evalEffect(
      { state: s, sourceId: "ra-1" },
      {
        op: "do",
        action: {
          kind: "lose_credits",
          side: "runner",
          amount: 0,
          tally: {
            count: "source_advancement_counters",
            per: 4,
            side: "runner",
          },
        },
      },
    );
    expect(s.runner.credits).toBe(before);
  });

  it("does not gain when the tally is 0", () => {
    const s = structuredClone(createInitialState());
    s.runner.tags = 0;
    const before = s.corp.credits;
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: {
          kind: "gain_credits",
          side: "corp",
          amount: 0,
          tally: { count: "runner_tags", per: 2, side: "corp" },
        },
      },
    );
    expect(s.corp.credits).toBe(before);
  });
});

describe("damage, tag, and draw tallies", () => {
  it("deals 2 net damage plus 1 per advancement as one net_damage", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard(
      "urtica-cipher",
      "u-1",
      "server:remote-1:root",
    );
    asset.advancementCounters = 3;
    s.cards["u-1"] = asset;
    s.runner.hand = [];
    for (const id of ["g1", "g2", "g3", "g4", "g5"]) {
      s.cards[id] = instantiateCard("sure-gamble", id, "runner:grip");
      s.runner.hand.push(id);
    }
    const effect = {
      op: "do" as const,
      action: {
        kind: "net_damage" as const,
        amount: 0,
        tally: {
          count: "source_advancement_counters" as const,
          per: 1,
          side: "source" as const,
          base: 2,
        },
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const r = evalEffect({ state: s, sourceId: "u-1" }, effect);
    expect(r.ok).toBe(true);
    expect(s.runner.hand.length).toBe(0);
  });

  it("does not deal damage when the tally is 0", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard(
      "gene-splicer",
      "g-1",
      "server:remote-1:root",
    );
    asset.advancementCounters = 0;
    s.cards["g-1"] = asset;
    s.runner.hand = ["grip-1"];
    s.cards["grip-1"] = instantiateCard("sure-gamble", "grip-1", "runner:grip");
    evalEffect(
      { state: s, sourceId: "g-1" },
      {
        op: "do",
        action: {
          kind: "net_damage",
          amount: 0,
          tally: {
            count: "source_advancement_counters",
            per: 1,
            side: "source",
          },
        },
      },
    );
    expect(s.runner.hand).toEqual(["grip-1"]);
  });

  it("gives 1 tag plus 1 per advancement", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard(
      "chekist-scion",
      "c-1",
      "server:remote-1:root",
    );
    asset.advancementCounters = 2;
    s.cards["c-1"] = asset;
    const r = evalEffect(
      { state: s, sourceId: "c-1" },
      {
        op: "do",
        action: {
          kind: "give_tags",
          amount: 0,
          tally: {
            count: "source_advancement_counters",
            per: 1,
            side: "source",
            base: 1,
          },
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(s.runner.tags).toBe(3);
  });

  it("draws 1 card per click remaining as one draw", () => {
    const s = structuredClone(createInitialState());
    s.runner.clicks = 3;
    s.runner.deck = [];
    s.runner.hand = [];
    for (const id of ["d1", "d2", "d3"]) {
      s.cards[id] = instantiateCard("sure-gamble", id, "runner:stack");
      s.runner.deck.push(id);
    }
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      {
        op: "do",
        action: {
          kind: "draw",
          side: "runner",
          amount: 0,
          tally: { count: "clicks_remaining", per: 1, side: "runner" },
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(s.runner.hand).toEqual(["d1", "d2", "d3"]);
  });
});

describe("unless costs", () => {
  it("validates end the run unless the runner takes a tag", () => {
    expect(
      validateEffectTree({
        op: "do",
        action: {
          kind: "unless",
          payer: "runner",
          cost: { op: "do", action: { kind: "give_tags", amount: 1 } },
          instruction: { op: "do", action: { kind: "end_the_run" } },
        },
      }),
    ).toBeNull();
  });
});

describe("search R&D by card type", () => {
  it("reveals the ice the Corp finds, adds it to HQ, and shuffles R&D (CR 8.7.3)", () => {
    const s = structuredClone(createInitialState());
    const ice = instantiateCard("ice-wall", "ice-1", "corp:rd");
    const op = instantiateCard("hedge-fund", "op-1", "corp:rd");
    const agenda = instantiateCard("hostile-takeover", "ag-1", "corp:rd");
    s.cards["ice-1"] = ice;
    s.cards["op-1"] = op;
    s.cards["ag-1"] = agenda;
    setZone(s, "corp:rd", ["ice-1", "op-1", "ag-1"]);
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: { kind: "search_rd_type_to_hq", cardType: "ice" },
      },
    );
    expect(r.ok).toBe(true);
    const t = pick(s, "choose-card:ice-1");
    expect(t.corp.hand).toContain("ice-1");
    // Revealed, then hidden again in HQ (CR 1.21.3, CR 1.21.1a).
    expect(t.reveals?.at(-1)?.cards.map((card) => card.title)).toEqual([
      "Ice Wall",
    ]);
    expect(t.cards["ice-1"]!.faceup).toBe(false);
    expect([...t.corp.deck].sort()).toEqual(["ag-1", "op-1"]);
  });

  it("leaves R&D in place when ice is missing", () => {
    const s = structuredClone(createInitialState());
    const op = instantiateCard("hedge-fund", "op-1", "corp:rd");
    const agenda = instantiateCard("hostile-takeover", "ag-1", "corp:rd");
    s.cards["op-1"] = op;
    s.cards["ag-1"] = agenda;
    setZone(s, "corp:rd", ["op-1", "ag-1"]);
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: { kind: "search_rd_type_to_hq", cardType: "ice" },
      },
    );
    expect(s.corp.deck).toEqual(["op-1", "ag-1"]);
  });

  it("shuffles R&D when an asset search misses (CR 8.7.3)", () => {
    const effect = {
      op: "do" as const,
      action: {
        kind: "search_rd_type_to_hq" as const,
        cardType: "asset" as const,
        shuffleIfNone: true,
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const s = structuredClone(createInitialState());
    const op = instantiateCard("hedge-fund", "op-1", "corp:rd");
    const agenda = instantiateCard("hostile-takeover", "ag-1", "corp:rd");
    s.cards["op-1"] = op;
    s.cards["ag-1"] = agenda;
    setZone(s, "corp:rd", ["op-1", "ag-1"]);
    evalEffect({ state: s, sourceId: s.corp.identityId }, effect);
    // R&D holds cards, so the Corp is asked even with no asset in it: the
    // Runner does not learn whether one was there (CR 10.2.2b).
    expect(s.pendingChoice?.options.map((o) => o.id)).toEqual([
      "choose-cards-done",
    ]);
    const shuffles = s.rdShuffles ?? 0;
    const t = pick(s, "choose-cards-done");
    expect(t.corp.hand).toEqual([]);
    expect([...t.corp.deck].sort()).toEqual(["ag-1", "op-1"]);
    expect(t.rdShuffles).toBe(shuffles + 1);
  });

  it("reveals the agenda the Corp finds (CR 1.21.3)", () => {
    const s = structuredClone(createInitialState());
    const agenda = instantiateCard("hostile-takeover", "ag-1", "corp:rd");
    s.cards["ag-1"] = agenda;
    setZone(s, "corp:rd", ["ag-1"]);
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: { kind: "search_rd_type_to_hq", cardType: "agenda" },
      },
    );
    const t = pick(s, "choose-card:ag-1");
    expect(t.reveals?.at(-1)?.cards.map((card) => card.title)).toEqual([
      "Hostile Takeover",
    ]);
  });
});

describe("click, bad publicity, passed ice, and heap tallies", () => {
  it("gains 1 click per scored agenda as one gain_clicks", () => {
    const effect = {
      op: "do" as const,
      action: {
        kind: "gain_clicks" as const,
        side: "corp" as const,
        amount: 0,
        tally: {
          count: "runner_score" as const,
          per: 1,
          side: "corp" as const,
        },
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const s = structuredClone(createInitialState());
    for (const id of ["a1", "a2"]) {
      s.cards[id] = instantiateCard("hostile-takeover", id, "runner:score");
      s.runner.scoreArea.push(id);
    }
    const before = s.corp.clicks;
    const r = evalEffect({ state: s, sourceId: s.corp.identityId }, effect);
    expect(r.ok).toBe(true);
    expect(s.corp.clicks).toBe(before + 2);
  });

  it("does not gain clicks when the Runner has scored nothing", () => {
    const s = structuredClone(createInitialState());
    const before = s.corp.clicks;
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "do",
        action: {
          kind: "gain_clicks",
          side: "corp",
          amount: 0,
          tally: { count: "runner_score", per: 1, side: "corp" },
        },
      },
    );
    expect(s.corp.clicks).toBe(before);
  });

  it("removes bad publicity equal to advancements, capped at what the Corp has", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard("expose", "ex-1", "server:remote-1:root");
    asset.advancementCounters = 3;
    s.cards["ex-1"] = asset;
    s.corp.badPublicity = 1;
    const r = evalEffect(
      { state: s, sourceId: "ex-1" },
      {
        op: "do",
        action: {
          kind: "remove_bad_publicity",
          amount: 0,
          tally: {
            count: "source_advancement_counters",
            per: 1,
            side: "source",
          },
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(s.corp.badPublicity).toBe(0);
  });

  it("does not remove bad publicity when the source has no advancements", () => {
    const s = structuredClone(createInitialState());
    const asset = instantiateCard("expose", "ex-1", "server:remote-1:root");
    s.cards["ex-1"] = asset;
    s.corp.badPublicity = 2;
    evalEffect(
      { state: s, sourceId: "ex-1" },
      {
        op: "do",
        action: {
          kind: "remove_bad_publicity",
          amount: 0,
          tally: {
            count: "source_advancement_counters",
            per: 1,
            side: "source",
          },
        },
      },
    );
    expect(s.corp.badPublicity).toBe(2);
  });

  it("gains 6¢ plus 1¢ per passed ice as one gain_credits", () => {
    const s = structuredClone(createInitialState());
    s.run = {
      attackedServerId: "hq",
      phase: "movement",
      position: null,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
      agendasStolenThisRun: 0,
      iceEncounteredCount: 0,
      bypassedIceIds: [],
      passedIceIds: ["ice-1", "ice-2"],
    };
    const before = s.runner.credits;
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      {
        op: "do",
        action: {
          kind: "gain_credits",
          side: "runner",
          amount: 0,
          tally: { count: "passed_ice", per: 1, side: "runner", base: 6 },
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(s.runner.credits).toBe(before + 8);
  });

  it("gains 1¢ per double in the heap, and nothing when there are none", () => {
    const effect = {
      op: "do" as const,
      action: {
        kind: "gain_credits" as const,
        side: "runner" as const,
        amount: 0,
        tally: {
          count: "runner_heap_subtype" as const,
          per: 1,
          side: "runner" as const,
          subtype: "double",
        },
      },
    };
    expect(validateEffectTree(effect)).toBeNull();
    const s = structuredClone(createInitialState());
    for (const id of ["d1", "d2"]) {
      const card = instantiateCard("eureka", id, "runner:heap");
      s.cards[id] = card;
      s.runner.discardPile.push(id);
    }
    const before = s.runner.credits;
    evalEffect({ state: s, sourceId: s.runner.identityId }, effect);
    expect(s.runner.credits).toBe(before + 2);

    const empty = structuredClone(createInitialState());
    const emptyBefore = empty.runner.credits;
    evalEffect({ state: empty, sourceId: empty.runner.identityId }, effect);
    expect(empty.runner.credits).toBe(emptyBefore);
  });
});

describe("Vicsek net damage and tags", () => {
  function grip(s: ReturnType<typeof createInitialState>, ids: string[]) {
    s.runner.hand = [];
    for (const id of ids) {
      s.cards[id] = instantiateCard("sure-gamble", id, "runner:grip");
      s.runner.hand.push(id);
    }
  }

  it("deals net damage then gives tags, each equal to the Runner's tags", () => {
    const effect = fx.netDamageAndTagsEqualRunnerTags();
    expect(validateEffectTree(effect)).toBeNull();
    const s = structuredClone(createInitialState());
    s.runner.tags = 2;
    // Tags given first would make it 4 net damage, more than the grip holds.
    grip(s, ["g1", "g2", "g3"]);
    const r = evalEffect({ state: s, sourceId: s.corp.identityId }, effect);
    expect(r.ok).toBe(true);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.tags).toBe(4);
  });

  it("does nothing when the Runner has no tags", () => {
    const s = structuredClone(createInitialState());
    s.runner.tags = 0;
    grip(s, ["g1"]);
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      fx.netDamageAndTagsEqualRunnerTags(),
    );
    expect(s.runner.hand).toEqual(["g1"]);
    expect(s.runner.tags).toBe(0);
  });
});

describe("remove every tag", () => {
  it("removes the Runner's tags as one remove_tags", () => {
    const effect = fx.removeAllTags();
    expect(validateEffectTree(effect)).toBeNull();
    const s = structuredClone(createInitialState());
    s.runner.tags = 4;
    const r = evalEffect({ state: s, sourceId: s.runner.identityId }, effect);
    expect(r.ok).toBe(true);
    expect(s.runner.tags).toBe(0);
  });

  it("does not remove tags when the Runner has none", () => {
    const s = structuredClone(createInitialState());
    s.runner.tags = 0;
    evalEffect({ state: s, sourceId: s.runner.identityId }, fx.removeAllTags());
    expect(s.runner.tags).toBe(0);
  });

  it("removes every tag and then gives 3", () => {
    const s = structuredClone(createInitialState());
    s.runner.tags = 2;
    evalEffect(
      { state: s, sourceId: s.corp.identityId },
      {
        op: "seq",
        effects: [
          fx.removeAllTags(),
          { op: "do", action: { kind: "give_tags", amount: 3 } },
        ],
      },
    );
    expect(s.runner.tags).toBe(3);
  });
});

describe("a tally with nothing to count is 0", () => {
  const COUNTS = [
    "source_advancement_counters",
    "source_power_counters",
    "source_virus_counters",
    "bad_publicity_taken_this_way",
  ] as const;
  for (const count of COUNTS) {
    it(`${count}, when the source is gone and nothing was taken`, () => {
      expect(
        abilityCreditTally(createInitialState(), "no-such-card", { count })
          .amount,
      ).toBe(0);
    });
  }
});

describe("what each tally counts, and what it leaves out", () => {
  type Tally = Parameters<typeof abilityCreditTally>[2];
  const count = (s: GameState, source: string, tally: Tally): number =>
    abilityCreditTally(s, source, tally).amount;

  /** Put a card on the board; only the rezzed ones are named here. */
  function rezzed(
    s: GameState,
    defId: string,
    zone: Parameters<typeof putCard>[2],
  ): string {
    const card = putCard(s, defId, zone);
    card.rezzed = true;
    card.faceup = true;
    return card.id;
  }

  /**
   * HQ: Wave and Ice Wall rezzed, Pulse not. R&D: Eli 1.0 rezzed. A remote
   * with Ash rezzed and PAD Campaign not, one with only a rezzed Adonis
   * Campaign, and an empty one.
   */
  function corpBoard(): GameState {
    const s = structuredClone(createInitialState());
    rezzed(s, "wave", "server:hq:ice");
    putCard(s, "pulse", "server:hq:ice");
    rezzed(s, "ice-wall", "server:hq:ice");
    rezzed(s, "eli-1-0", "server:rd:ice");
    const first = newRemote(s);
    rezzed(s, "ash-2x3zb9cy", `server:${first}:root`);
    putCard(s, "pad-campaign", `server:${first}:root`);
    rezzed(s, "adonis-campaign", `server:${newRemote(s)}:root`);
    newRemote(s);
    return s;
  }

  it("Peak Efficiency: each rezzed piece of ice, on every server", () => {
    expect(count(corpBoard(), "none", { count: "rezzed_ice" })).toBe(3);
  });

  it("Wave: each rezzed piece of ice with the subtype", () => {
    const s = corpBoard();
    const harmonic = { count: "rezzed_ice_subtype", subtype: "harmonic" };
    expect(count(s, "wave-1", harmonic as Tally)).toBe(1);
    s.cards["pulse-1"]!.rezzed = true;
    expect(count(s, "wave-1", harmonic as Tally)).toBe(2);
    expect(count(s, "wave-1", { count: "rezzed_ice_subtype" })).toBe(0);
  });

  it("CFC Excavation Contract: each rezzed bioroid, ice and upgrades alike (CR 1.2.1)", () => {
    const s = corpBoard();
    const bioroids = { count: "rezzed_subtype", subtype: "Bioroid" } as Tally;
    expect(count(s, "none", bioroids)).toBe(2);
    s.cards["ash-2x3zb9cy-1"]!.rezzed = false;
    expect(count(s, "none", bioroids)).toBe(1);
    expect(count(s, "none", { count: "rezzed_subtype" })).toBe(0);
  });

  it("Diversified Portfolio: each remote server with a card in its root, never a central server", () => {
    const s = corpBoard();
    for (const central of ["hq", "rd", "archives"] as const) {
      putCard(s, "ash-2x3zb9cy", `server:${central}:root`);
    }
    expect(count(s, "none", { count: "remotes_with_root" })).toBe(2);
  });

  it("Mass Commercialization: each installed card with an advancement counter, not each counter", () => {
    const s = corpBoard();
    const advanced: Tally = { count: "installed_corp_advanced" };
    expect(count(s, "none", advanced)).toBe(0);
    s.cards["ice-wall-1"]!.advancementCounters = 3;
    s.cards["pad-campaign-1"]!.advancementCounters = 1;
    expect(count(s, "none", advanced)).toBe(2);
  });

  it("Calling in Favors: each installed connection resource, whatever other subtypes it has (CR 8.1.4a)", () => {
    const s = structuredClone(createInitialState());
    const connections: Tally = { count: "installed_resource_subtype" };
    for (const id of [
      "kati-jones", // connection
      "aesops-pawnshop", // connection, location
      "armitage-codebusting", // job
      "daily-casts", // no subtype
      "corroder", // a program
    ]) {
      putCard(s, id, "runner:installed");
    }
    expect(count(s, "none", connections)).toBe(2);
    expect(count(s, "none", { ...connections, subtype: "Job" })).toBe(1);
    expect(count(s, "none", { ...connections, subtype: "icebreaker" })).toBe(0);
  });

  it("Exclusive Party: each copy of it in the heap, and no other card", () => {
    const s = structuredClone(createInitialState());
    const copies: Tally = { count: "copies_in_runner_heap" };
    const played = putCard(s, "exclusive-party", "runner:play-area").id;
    for (const id of ["exclusive-party", "exclusive-party", "sure-gamble"]) {
      putCard(s, id, "runner:heap");
    }
    expect(count(s, played, copies)).toBe(2);
    expect(count(s, "no-such-card", copies)).toBe(0);
  });

  it("Power Nap: each double event in the heap", () => {
    const s = structuredClone(createInitialState());
    const doubles = { count: "runner_heap_subtype", subtype: "Double" };
    for (const id of ["power-nap", "sure-gamble", "direct-access"]) {
      putCard(s, id, "runner:heap");
    }
    expect(count(s, "none", doubles as Tally)).toBe(1);
    expect(count(s, "none", { count: "runner_heap_subtype" })).toBe(0);
  });

  it("Border Control: each piece of ice protecting its server, or Archives for one already there (CR 4.6.6i)", () => {
    const s = corpBoard();
    const ice: Tally = { count: "ice_protecting_source_server" };
    expect(count(s, "wave-1", ice)).toBe(3);
    expect(count(s, "eli-1-0-1", ice)).toBe(1);
    const trashed = putCard(s, "border-control", "corp:archives");
    expect(count(s, trashed.id, ice)).toBe(0);
    putCard(s, "enigma", "server:archives:ice");
    expect(count(s, trashed.id, ice)).toBe(1);
    // In a root, and with no run, it names no server's ice.
    expect(count(s, "pad-campaign-1", ice)).toBe(0);
  });

  it("clicks remaining: the named player's own", () => {
    const s = structuredClone(createInitialState());
    s.corp.clicks = 2;
    s.runner.clicks = 4;
    const clicks = { count: "clicks_remaining" } as const;
    expect(count(s, "none", { ...clicks, side: "corp" })).toBe(2);
    expect(count(s, "none", { ...clicks, side: "runner" })).toBe(4);
  });

  it("gives no tags when the tally is 0, and the ability still resolves (CR 9.12.2b)", () => {
    const s = structuredClone(createInitialState());
    const give = () =>
      evalEffect(
        { state: s, sourceId: s.corp.identityId },
        {
          op: "do",
          action: {
            kind: "give_tags",
            amount: 0,
            tally: { count: "bad_publicity" },
          },
        },
      );
    expect(give()).toEqual({ ok: true });
    expect(s.runner.tags).toBe(0);
    expect(s.turn.tagsOrNetDamageWouldThisTurn ?? 0).toBe(0);
    s.corp.badPublicity = 2;
    expect(give()).toEqual({ ok: true });
    expect(s.runner.tags).toBe(2);
  });

  it("takes off no bad publicity when the tally is 0 (CR 9.12.2b)", () => {
    const s = structuredClone(createInitialState());
    s.corp.badPublicity = 2;
    const removal = (tags: number) => {
      s.runner.tags = tags;
      const r = evalEffect(
        { state: s, sourceId: s.corp.identityId },
        {
          op: "do",
          action: {
            kind: "remove_bad_publicity",
            amount: 0,
            tally: { count: "runner_tags" },
          },
        },
      );
      expect(r).toEqual({ ok: true });
      return s.corp.badPublicity;
    };
    expect(removal(0)).toBe(2);
    expect(removal(1)).toBe(1);
  });
});
