/**
 * Cross-pack stress pairs: same matrix classes as interaction smoke, but
 * Role A and Role B from different Gateway→VP packs.
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  CR,
  crDataPresent,
  evalEffect,
  fx,
  getCardDef,
  instantiateCard,
  legalActions,
  queryLegality,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import { playRunToEnd } from "../helpers/setup.js";
import { passIdle } from "../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return passIdle(r.state);
}

describe("cross-pack — success ternary: Flagship (VP) × Phoneutria (TAI)", () => {
  it("blocked success is not run_unsuccessful for on-pass / cond (6.8.4a)", () => {
    expect(getCardDef("flagship").wave).toBe("vantage-point");
    expect(getCardDef("phoneutria").wave).toBe("the-automata-initiative");

    let s = createInitialState();
    s = structuredClone(s);
    const up = instantiateCard("flagship", "up-1", "server:hq:root");
    up.rezzed = true;
    up.faceup = true;
    s.cards["up-1"] = up;
    s.servers.hq.root = ["up-1"];
    s.servers.hq.ice = [];
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;

    const mid = structuredClone(s);
    mid.run = {
      attackedServerId: "hq",
      phase: "success",
      position: null,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    const ph = instantiateCard("phoneutria", "ph-1", "server:hq:ice");
    mid.cards["ph-1"] = ph;
    expect(
      evalEffect(
        { state: mid, sourceId: "ph-1" },
        {
          op: "if",
          cond: { op: "run_unsuccessful" },
          then: fx.do({ kind: "give_tags", amount: 1 }),
        },
      ).ok,
    ).toBe(true);
    expect(mid.runner.tags).toBe(0);

    s = must(s, { type: "basic_run", serverId: "hq" });
    // The Runner does not jack out (CR 6.9.4c).
    s = must(s, { type: "continue_run" });
    // The Runner still breaches (CR 6.9.5b).
    s = playRunToEnd(s);
    expect(s.run).toBeNull();
    expect(s.turn.successfulRunThisTurn).toBe(false);
    expect(
      s.log.some((l) =>
        l.includes(CR.notUnsuccessfulWhenReachedSuccessPhase.number),
      ),
    ).toBe(true);
  });
});

describe("cross-pack — prevent × cost: AirbladeX (TAI) × Funhouse nested (Gateway)", () => {
  it("AirbladeX opens net-damage interrupt during a run", () => {
    expect(getCardDef("airbladex-jsrf-ed").wave).toBe(
      "the-automata-initiative",
    );
    expect(getCardDef("funhouse").wave).toBe("system-gateway");

    let s = createInitialState();
    s = structuredClone(s);
    const abx = instantiateCard("airbladex-jsrf-ed", "abx", "runner:installed");
    abx.powerCounters = 2;
    s.cards["abx"] = abx;
    s.runner.installed = ["abx"];
    s.runner.hand = ["h1", "h2"];
    for (const id of ["h1", "h2"]) {
      s.cards[id] = instantiateCard("sure-gamble", id, "runner:grip");
    }
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };

    expect(evalEffect({ state: s, sourceId: "src" }, fx.netDamage(1)).ok).toBe(
      true,
    );
    expect(s.pendingDamage).toMatchObject({ type: "net", remaining: 1 });
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.cardId === "abx" &&
          a.abilityId === "airblade-prevent-damage",
      ),
    ).toBe(true);
  });

  it("Funhouse nested tag cost unpayable under Jesminder-class prevent → ETR", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.cards[s.runner.identityId]!.preventFirstTagEachRun = true;
    s.turn.tagsGivenThisTurn = 0;
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: {
        iceId: "fh-1",
        broken: [false],
      },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    s.cards["fh-1"] = instantiateCard("funhouse", "fh-1", "server:hq:ice");
    s.cards["fh-1"].rezzed = true;

    expect(
      evalEffect({ state: s, sourceId: "fh-1" }, fx.endTheRunUnlessTakeTags(1))
        .ok,
    ).toBe(true);
    expect(s.pendingChoice).toBeNull();
    expect(s.run?.endedTheRun).toBe(true);
    expect(s.runner.tags).toBe(0);
    expect(s.log.some((l) => l.includes("1.16.1b"))).toBe(true);
  });
});

describe("cross-pack — cannot × score: Clot (SU21) × Offworld Office (Gateway)", () => {
  it("Clot drops score_agenda from legality for agenda installed this turn", () => {
    expect(getCardDef("clot").wave).toBe("system-update-2021");
    expect(getCardDef("offworld-office").wave).toBe("system-gateway");

    let s = createInitialState();
    s = structuredClone(s);
    const ag = instantiateCard(
      "offworld-office",
      "ag-1",
      "server:remote-1:root",
    );
    ag.advancementCounters = 4;
    s.cards["ag-1"] = ag;
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: [],
      root: ["ag-1"],
    };
    s.nextRemoteNumber = 2;
    s.turn.installedThisTurn = ["ag-1"];
    const clot = instantiateCard("clot", "clot-1", "runner:installed");
    s.cards["clot-1"] = clot;
    s.runner.installed = ["clot-1"];
    s.activeSide = "corp";
    s.timingKey = "corp.actionPaw";
    s.corp.clicks = 3;

    expect(
      queryLegality(s).legal.some(
        (e) => e.action.type === "score_agenda" && e.action.cardId === "ag-1",
      ),
    ).toBe(false);
    const blocked = applyAction(s, { type: "score_agenda", cardId: "ag-1" });
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.error).toMatch(/Clot/);
    expect(blocked.cites.map((c) => c.id)).toContain(CR.scoringAgenda.id);
  });
});
