import { setZone } from "../helpers/setup.js";
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyIntent,
  createInitialState,
  fx,
  getCardDef,
  instantiateCard,
  loadCardCatalog,
  loadCardPool,
  assertPinnedTag,
  crDataPresent,
  effectiveBreakerStrength,
  playEffectFromCard,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import { engineIdView } from "../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
  loadCardCatalog(true);
});

function must(state: GameState, action: Action): GameState {
  const r = applyIntent(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return r.state;
}

describe("Gateway partial closures", () => {
  it("closes a large wave of Gateway unsupported notes", () => {
    const pool = loadCardPool(true).waves["system-gateway"].cards;
    let full = 0;
    let partial = 0;
    for (const id of pool) {
      const notes = getCardDef(id).unsupported ?? [];
      if (notes.length === 0) full += 1;
      else partial += 1;
    }
    expect(full + partial).toBe(77);
    expect(full).toBeGreaterThanOrEqual(70);
    expect(partial).toBeLessThanOrEqual(7);
  });

  it("Hansei Review trashes from HQ after gaining 10", () => {
    let s = createInitialState();
    const op = instantiateCard("hansei-review", "hr-1", "corp:hq");
    const filler = instantiateCard("hedge-fund", "hq-1", "corp:hq");
    s = structuredClone(s);
    s.cards["hr-1"] = op;
    s.cards["hq-1"] = filler;
    setZone(s, "corp:hq", ["hr-1", "hq-1"]);
    s.corp.credits = 10;
    s.corp.clicks = 3;
    s.activeSide = "corp";
    s.timingKey = "corp.takeAction";
    const before = s.corp.credits;
    s = must(s, { type: "play_operation", cardId: "hr-1" });
    expect(s.corp.credits).toBe(before - 5 + 10);
    expect(s.corp.discardPile).toContain("hq-1");
    expect(s.corp.hand).not.toContain("hq-1");
  });

  it("Sprint draws 3 then shuffles 2 HQ into R&D", () => {
    let s = createInitialState();
    const op = instantiateCard("sprint", "sp-1", "corp:hq");
    s = structuredClone(s);
    s.cards["sp-1"] = op;
    for (let i = 0; i < 5; i++) {
      const id = `fill-${i}`;
      s.cards[id] = instantiateCard("hedge-fund", id, "corp:rd");
      s.corp.deck.push(id);
    }
    setZone(s, "corp:hq", ["sp-1"]);
    s.corp.credits = 5;
    s.corp.clicks = 3;
    s.activeSide = "corp";
    s.timingKey = "corp.takeAction";
    s.corp.deck = s.corp.deck.filter((id) => id.startsWith("fill-"));
    s = must(s, { type: "play_operation", cardId: "sp-1" });
    // Drew 3 copies of one card. The Corp still picks the 2 that go back:
    // not asking would tell the Runner what HQ holds (CR 10.2.2b).
    expect(s.pendingChoice?.chooser).toBe("corp");
    while (s.pendingChoice) {
      const first = s.pendingChoice.options.find((o) =>
        o.id.startsWith("choose-card:"),
      );
      if (!first) break;
      s = must(s, { type: "choose_option", optionId: first.id });
    }
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.corp.hand.length).toBe(1);
  });

  it("Sprint: the Corp picks which 2 HQ cards go back (CR 1.15.2)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.cards["sp-1"] = instantiateCard("sprint", "sp-1", "corp:hq");
    const defs = ["hedge-fund", "ice-wall", "pad-campaign", "hostile-takeover"];
    setZone(s, "corp:rd", []);
    defs.forEach((defId, i) => {
      const id = `fill-${i}`;
      s.cards[id] = instantiateCard(defId, id, "corp:rd");
      s.corp.deck.push(id);
    });
    setZone(s, "corp:hq", ["sp-1"]);
    s.corp.credits = 5;
    s.corp.clicks = 3;
    s.activeSide = "corp";
    s.timingKey = "corp.takeAction";
    s = must(s, { type: "play_operation", cardId: "sp-1" });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.corp.hand).toEqual(["fill-0", "fill-1", "fill-2"]);
    // The Runner is not shown which cards are in HQ, nor how many are
    // offered (CR 10.2.2b; the size of HQ is open, CR 10.2.3a).
    expect(
      engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id),
    ).toEqual(["hidden:0"]);
    s = must(s, { type: "choose_option", optionId: "choose-card:fill-0" });
    s = must(s, { type: "choose_option", optionId: "choose-card:fill-2" });
    expect(s.corp.hand).toEqual(["fill-1"]);
    expect(s.corp.deck).toHaveLength(3);
    expect(s.pendingChoice ?? null).toBeNull();
  });

  it("Retribution requires tagged Runner and may trash hardware", () => {
    const def = getCardDef("retribution");
    expect(def.playRequiresTagged).toBe(true);
    expect(playEffectFromCard(def)).toEqual(
      fx.trashProgramOrHardware("choose"),
    );
  });

  it("Echelon gains strength per icebreaker", () => {
    let s = createInitialState();
    const ech = instantiateCard("echelon", "ech-1", "runner:installed");
    const other = instantiateCard("cleaver", "cl-1", "runner:installed");
    s = structuredClone(s);
    s.cards["ech-1"] = ech;
    s.cards["cl-1"] = other;
    setZone(s, "runner:installed", ["ech-1", "cl-1"]);
    expect(effectiveBreakerStrength(s, "ech-1")).toBe(2);
  });

  it("MU bonus tracked; Diviner ends the run when the net damage trashed an odd-cost card", () => {
    expect(getCardDef("t400-memory-diamond").muBonus).toBe(1);
    expect(getCardDef("diviner").unsupported ?? []).toEqual([]);
    const sub = getCardDef("diviner").subroutines![0]!;
    expect(sub.effect).toEqual(
      fx.seq(
        fx.netDamage(1),
        fx.if({ op: "damage_trashed_card_cost_odd" }, fx.etr()),
      ),
    );
  });

  it("Luminal forbids further scoring this turn", () => {
    expect(getCardDef("luminal-transubstantiation").onScore).toEqual(
      fx.seq(fx.gainClicks("corp", 3), fx.forbidScoringAgendasThisTurn()),
    );
  });

  it("Mayfly and Zahya / René fields load", () => {
    expect(getCardDef("mayfly").trashAfterBreakingThisRun).toBe(true);
    expect(
      getCardDef("zahya-sadeghi-versatile-smuggler")
        .creditsPerAccessOnCentralRunEnd,
    ).toBe(true);
    expect(
      getCardDef("rene-loup-arcemont-party-animal").onAccessTrashGain,
    ).toEqual({
      credits: 1,
      draw: 1,
      oncePerTurn: true,
    });
  });

  it("Leech places virus on successful central run", () => {
    expect(getCardDef("leech").onSuccessfulRun).toEqual(
      fx.if({ op: "attacking_central" }, fx.addVirusCounter(1)),
    );
  });
});
