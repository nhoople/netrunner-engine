/**
 * Card-ability credit gains go through gain_credits.
 * Aggregated "for each" gains are one instance (CR 9.12.2b, 9.12.2c).
 * realloc() also derezzes, so each ice is its own instance (CR 9.12.2b ex3).
 * NASX's whenever includes its own ability (printed text; CR 1.2.1).
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  evalEffect,
  getCardDef,
  instantiateCard,
  loadCardCatalog,
  loadCardPool,
} from "../../../src/index.js";
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import type { GameState } from "../../../src/index.js";
import { putCard } from "../../helpers/setup.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
  loadCardPool();
  loadCardCatalog();
});

function corpWithNasx() {
  const s = createInitialState();
  const nasx = instantiateCard("nasx", "nasx-1", "server:hq:root");
  nasx.rezzed = true;
  s.cards["nasx-1"] = nasx;
  s.servers.hq!.root.push("nasx-1");
  return s;
}

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.state;
}

describe("ability credit gains", () => {
  it("offers NASX on an aggregated per-advancement gain", () => {
    const s = corpWithNasx();
    const agenda = instantiateCard(
      "hostile-takeover",
      "agenda-1",
      "server:hq:root",
    );
    agenda.rezzed = true;
    agenda.advancementCounters = 3;
    s.cards["agenda-1"] = agenda;
    s.servers.hq!.root.push("agenda-1");
    const before = s.corp.credits;
    const r = evalEffect(
      { state: s, sourceId: "agenda-1" },
      {
        op: "do",
        action: {
          kind: "gain_credits",
          side: "corp",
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
    checkpointAfterInstruction(s, "test");
    expect(s.corp.credits).toBe(before + 3);
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["decline", "nasx-power:1", "nasx-power:2"]),
    );
  });

  it("does not gain or offer NASX when the tally is 0", () => {
    const s = corpWithNasx();
    const agenda = instantiateCard(
      "hostile-takeover",
      "agenda-1",
      "server:hq:root",
    );
    agenda.advancementCounters = 0;
    s.cards["agenda-1"] = agenda;
    s.servers.hq!.root.push("agenda-1");
    const before = s.corp.credits;
    evalEffect(
      { state: s, sourceId: "agenda-1" },
      {
        op: "do",
        action: {
          kind: "gain_credits",
          side: "corp",
          amount: 0,
          tally: {
            count: "source_advancement_counters",
            per: 1,
            side: "source",
          },
        },
      },
    );
    checkpointAfterInstruction(s, "test");
    expect(s.corp.credits).toBe(before);
    expect(s.pendingChoice).toBeNull();
  });

  it("does not offer NASX when NASX's own turn-begin ability gains a credit (printed: 'other than from NASX', CR 1.2.1)", () => {
    const s = corpWithNasx();
    const before = s.corp.credits;
    evalEffect(
      { state: s, sourceId: "nasx-1" },
      getCardDef("nasx").onTurnBegin!,
    );
    checkpointAfterInstruction(s, "test");
    expect(s.corp.credits).toBe(before + 1);
    expect(s.pendingChoice).toBeNull();
  });

  it("realloc() derezzes both ice, then triggers NASX once per ice (CR 9.11.1, 9.12.2b)", () => {
    const s = corpWithNasx();
    const iceA = instantiateCard("ice-wall", "ice-a", "server:hq:ice");
    const iceB = instantiateCard("wall-of-static", "ice-b", "server:hq:ice");
    iceA.rezzed = true;
    iceB.rezzed = true;
    s.cards["ice-a"] = iceA;
    s.cards["ice-b"] = iceB;
    s.servers.hq!.ice.push("ice-a", "ice-b");
    putCard(s, "realloc", "corp:play-area", { id: "realloc-1" });
    const before = s.corp.credits;

    const first = evalEffect(
      { state: s, sourceId: "realloc-1" },
      {
        op: "do",
        action: { kind: "resolve_realloc", iceIds: ["ice-a", "ice-b"] },
      },
    );
    expect(first.ok).toBe(true);
    expect(s.corp.credits).toBe(before + 1 + 3);
    expect(s.cards["ice-a"]!.rezzed).toBe(false);
    expect(s.cards["ice-b"]!.rezzed).toBe(false);
    expect(s.pendingChoice).toBeNull();

    checkpointAfterInstruction(s, "test");
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "NASX",
      "NASX",
    ]);
    const once = choose(s, s.pendingChoice!.options[0]!.id);
    expect(anyOrder(once.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["decline", "nasx-power:1", "nasx-power:2"]),
    );
    const twice = choose(once, "decline");
    expect(anyOrder(twice.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["decline", "nasx-power:1", "nasx-power:2"]),
    );
    expect(choose(twice, "decline").pendingChoice).toBeNull();
  });
});
