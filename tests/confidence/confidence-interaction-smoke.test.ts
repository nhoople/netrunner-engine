/**
 * Corpus interaction smoke (Gateway→VP): ≥3 diverse matrix rows from
 * docs/interaction-smoke-samples.md — happy path + one failure/prevent path.
 */
import { setZone } from "../helpers/setup.js";
import { describe, expect, it, beforeAll } from "vitest";
import {
  abilitiesSuppressed,
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  autoWalk,
  cardsDataPresent,
  createInitialState,
  CR,
  crDataPresent,
  enterStep,
  evalEffect,
  explainAction,
  fx,
  getCardDef,
  instantiateCard,
  isActionLegal,
  legalActions,
  queryLegality,
  setupEmptyRemoteWithIce,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import { playRunToEnd } from "../helpers/setup.js";
import type { ServerId } from "../../src/state/types/servers.js";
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

describe("confidence smoke — prevent × cost (AirbladeX net prevent)", () => {
  it("during-run net damage opens interrupt; AirbladeX prevents 1", () => {
    expect(getCardDef("airbladex-jsrf-ed").unsupported ?? []).toEqual([]);
    let s = createInitialState();
    s = structuredClone(s);
    const abx = instantiateCard("airbladex-jsrf-ed", "abx", "runner:installed");
    abx.powerCounters = 2;
    s.cards["abx"] = abx;
    setZone(s, "runner:installed", ["abx"]);
    setZone(s, "runner:grip", []);
    s.runner.hand = ["h1", "h2"];
    for (const id of ["h1", "h2"]) {
      s.cards[id] = instantiateCard("sure-gamble", id, "runner:grip");
    }
    // No ice protects HQ: the Runner has no position there.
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
    };

    expect(evalEffect({ state: s, sourceId: "src" }, fx.netDamage(2)).ok).toBe(
      true,
    );
    expect(s.pendingDamage).toMatchObject({
      type: "net",
      remaining: 2,
      interruptPawOnly: true,
    });
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.abilityId === "airblade-prevent-damage",
      ),
    ).toBe(true);

    s = must(s, {
      type: "use_paid_ability",
      cardId: "abx",
      abilityId: "airblade-prevent-damage",
    });
    expect(s.cards["abx"]!.powerCounters).toBe(1);
    expect(s.pendingDamage?.remaining).toBe(1);
  });

  it("outside a run, AirbladeX prevent stays illegal (requireDuringRun)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const abx = instantiateCard("airbladex-jsrf-ed", "abx", "runner:installed");
    abx.powerCounters = 2;
    s.cards["abx"] = abx;
    setZone(s, "runner:installed", ["abx"]);
    setZone(s, "runner:grip", []);
    s.runner.hand = ["h1"];
    s.cards["h1"] = instantiateCard("sure-gamble", "h1", "runner:grip");
    // No active run — AirbladeX requireDuringRun blocks prevent.

    expect(evalEffect({ state: s, sourceId: "src" }, fx.netDamage(1)).ok).toBe(
      true,
    );
    expect(s.pendingDamage).toBeNull();
    expect(s.runner.hand).toHaveLength(0);
    expect(s.cards["abx"]!.powerCounters).toBe(2);
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.abilityId === "airblade-prevent-damage",
      ),
    ).toBe(false);
  });
});

describe("confidence smoke — blank × host (Hush × Anvil, Parhelion)", () => {
  it("Hush blanks host ice abilities; printed subs remain", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const ice = instantiateCard("anvil", "ice-1", "server:hq:ice");
    ice.rezzed = true;
    s.cards["ice-1"] = ice;
    s.servers.hq.ice = ["ice-1"];
    const hush = instantiateCard("hush", "hush-1", "runner:installed");
    hush.hostId = "ice-1";
    s.cards["hush-1"] = hush;
    setZone(s, "runner:installed", ["hush-1"]);

    expect(abilitiesSuppressed(s, "ice-1")).toBe(true);
    expect(abilitiesSuppressed(s, "hush-1")).toBe(false);
    expect((s.cards["ice-1"].subroutines ?? []).length).toBeGreaterThan(0);
  });

  it("re-enable: removing Hush restores host abilities", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const ice = instantiateCard("anvil", "ice-1", "server:hq:ice");
    ice.rezzed = true;
    s.cards["ice-1"] = ice;
    s.servers.hq.ice = ["ice-1"];
    const hush = instantiateCard("hush", "hush-1", "runner:installed");
    hush.hostId = "ice-1";
    s.cards["hush-1"] = hush;
    setZone(s, "runner:installed", ["hush-1"]);
    expect(abilitiesSuppressed(s, "ice-1")).toBe(true);

    setZone(s, "runner:installed", []);
    delete s.cards["hush-1"];
    expect(abilitiesSuppressed(s, "ice-1")).toBe(false);
  });
});

describe("confidence smoke — cannot × basic action (prevent jack_out)", () => {
  it("rez with prevent jack_out drops jack_out from legality (1.2.2)", () => {
    let s = setupEmptyRemoteWithIce();
    const remote = Object.values(s.servers).find((x) => x.kind === "remote")!;
    s.cards[remote.ice[0]].onRez = { op: "prevent", forbid: "jack_out" };
    s.cards[remote.ice[0]].prevention = { jackOutForRun: true };

    s = must(s, {
      type: "basic_install",
      cardId: "runner-program-1",
      destination: { kind: "installed" },
    });
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "basic_run", serverId: remote.id as ServerId });
    s = must(s, { type: "rez_ice", cardId: remote.ice[0] });
    expect(s.run?.cannotJackOut).toBe(true);

    s = must(s, { type: "pass_window" });
    s = must(s, {
      type: "break_subroutine",
      breakerId: "runner-program-1",
      subIndex: 0,
    });
    s = must(s, { type: "pass_window" });
    expect(s.timingKey).toBe("run.jackOutWindow");

    expect(isActionLegal(s, { type: "jack_out" })).toBe(false);
    const expl = explainAction(s, { type: "jack_out" });
    expect(expl.legal).toBe(false);
    if (expl.legal) return;
    expect(expl.cites.map((c) => c.id)).toContain(CR.cannotPrecedence.id);
    expect(
      queryLegality(s).legal.some((e) => e.action.type === "jack_out"),
    ).toBe(false);
  });
});

describe("confidence smoke — success ternary (Crisium / 6.8.4a)", () => {
  it("reaching Success under Crisium is neither successful nor unsuccessful", () => {
    expect(getCardDef("crisium-grid").runsCannotBeSuccessful).toBe(true);
    let s = createInitialState();
    s = structuredClone(s);
    const up = instantiateCard("crisium-grid", "up-1", "server:archives:root");
    up.rezzed = true;
    up.faceup = true;
    s.cards["up-1"] = up;
    s.servers.archives.root = ["up-1"];
    s.servers.archives.ice = [];
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;

    s = must(s, { type: "basic_run", serverId: "archives" });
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
    expect(s.log.some((l) => /Run complete — unsuccessful/.test(l))).toBe(
      false,
    );
  });

  it("failure contrast: ETR still declares unsuccessful", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: { iceId: "corp-ice-1", broken: [false] },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    expect(evalEffect({ state: s, sourceId: "corp-ice-1" }, fx.etr()).ok).toBe(
      true,
    );
    expect(s.run!.successful).toBe(false);
  });
});

describe("confidence smoke — Mayfly delayed trash (host / run-end)", () => {
  it("Mayfly that broke this run trashes at run complete", () => {
    let s = createInitialState();
    s = structuredClone(s);
    const mayfly = instantiateCard("mayfly", "mf-1", "runner:installed");
    mayfly.trashAfterBreakingThisRun = true;
    s.cards["mf-1"] = mayfly;
    setZone(s, "runner:installed", ["mf-1"]);
    s.run = {
      attackedServerId: "archives",
      phase: "run_ends",
      position: null,
      successful: true,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: true,
      cannotJackOut: false,
      accessingCardId: null,
      breakersThatBroke: ["mf-1"],
    };
    enterStep(s, "run.closePriorityWindows");
    autoWalk(s);
    expect(s.runner.installed).not.toContain("mf-1");
    expect(s.runner.discardPile).toContain("mf-1");
  });
});
