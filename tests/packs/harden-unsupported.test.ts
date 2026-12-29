import { setLink } from "../helpers/setup.js";
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyIntent,
  assertPinnedTag,
  createGame,
  createInitialState,
  crDataPresent,
  effectiveBreakerStrength,
  evalEffect,
  fx,
  getCardDef,
  instantiateCard,
  loadCardCatalog,
  queryLegality,
  setupEmptyRemoteWithIce,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { passIdle } from "../../src/demo/passIdle.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
  loadCardCatalog(true);
});

function must(state: GameState, action: Action): GameState {
  const r = applyIntent(state, action);
  if (!r.ok) throw new Error(`${r.error} ${JSON.stringify(r.cites)}`);
  return passIdle(r.state);
}

describe("harden unsupported cards", () => {
  it("run-scoped pump persists when encounter boosts clear (Gordian)", () => {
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
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    const gordian = instantiateCard("gordian-blade", "g1", "runner:installed");
    s.cards["g1"] = gordian;
    s.runner.installed = ["g1"];

    expect(evalEffect({ state: s, sourceId: "g1" }, fx.pump(1, "run")).ok).toBe(
      true,
    );
    expect(evalEffect({ state: s, sourceId: "g1" }, fx.pump(1)).ok).toBe(true);
    // Registry-authoritative (M2): run + until-checkpoint lingerings.
    const runAmt = s.lingeringEffects
      .filter(
        (e) =>
          !e.expired &&
          e.kind === "breaker_strength_run" &&
          (e.payload as { breakerId?: string })?.breakerId === "g1",
      )
      .reduce(
        (n, e) => n + ((e.payload as { amount?: number }).amount ?? 0),
        0,
      );
    const checkpointAmt = s.lingeringEffects
      .filter(
        (e) =>
          !e.expired &&
          e.kind === "breaker_strength_checkpoint" &&
          (e.payload as { breakerId?: string })?.breakerId === "g1",
      )
      .reduce(
        (n, e) => n + ((e.payload as { amount?: number }).amount ?? 0),
        0,
      );
    expect(runAmt).toBe(1);
    // No encounter is open, so the implicit duration lasts until the next
    // checkpoint (CR 3.9.5d), not through a later encounter.
    expect(checkpointAmt).toBe(1);
    expect(effectiveBreakerStrength(s, "g1")).toBe(4); // 2 printed + 1 run + 1 checkpoint

    for (const e of s.lingeringEffects) {
      if (e.kind === "breaker_strength_checkpoint") e.expired = true;
    }
    expect(effectiveBreakerStrength(s, "g1")).toBe(3); // run boost remains
  });

  it("bioroid click-break works on Eli 1.0 without icebreaker", () => {
    let s = setupEmptyRemoteWithIce();
    const remote = Object.values(s.servers).find((x) => x.kind === "remote")!;
    const iceId = remote.ice[0]!;
    const eli = instantiateCard("eli-1-0", iceId, `server:${remote.id}:ice`);
    s = structuredClone(s);
    s.cards[iceId] = eli;
    s.runner.installed = [];
    s.runner.credits = 5;
    s.runner.clicks = 4;
    s.corp.credits = 20;

    s = must(s, { type: "basic_run", serverId: remote.id as ServerId });
    s = must(s, { type: "rez_ice", cardId: iceId });
    s = must(s, { type: "pass_window" });
    expect(s.timingKey).toBe("run.encounterPaw");

    expect(
      queryLegality(s).legal.some(
        (e) => e.action.type === "break_bioroid_subroutine",
      ),
    ).toBe(true);

    const before = s.runner.clicks;
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(s.runner.clicks).toBe(before - 1);
    expect(s.run!.encounter!.broken[0]).toBe(true);
  });

  it("Liberated Account hosts 16¢, takes 4 per click, trashes when empty", () => {
    let s = setupEmptyRemoteWithIce();
    const arm = instantiateCard("liberated-account", "lib-1", "runner:grip");
    s = structuredClone(s);
    s.cards["lib-1"] = arm;
    s.runner.hand.push("lib-1");
    s.runner.credits = 10;
    s.runner.clicks = 4;

    s = must(s, {
      type: "basic_install",
      cardId: "lib-1",
      destination: { kind: "installed" },
    });
    expect(s.cards["lib-1"].hostedCredits).toBe(16);
    expect(s.timingKey).toBe("runner.actionPaw");
    s.timingKey = "runner.takeAction";

    const before = s.runner.credits;
    s = must(s, {
      type: "use_paid_ability",
      cardId: "lib-1",
      abilityId: "lib-account",
    });
    expect(s.runner.credits).toBe(before + 4);
    expect(s.cards["lib-1"].hostedCredits).toBe(12);

    s.cards["lib-1"].hostedCredits = 4;
    s.runner.clicks = 2;
    s.timingKey = "runner.takeAction";
    s = must(s, {
      type: "use_paid_ability",
      cardId: "lib-1",
      abilityId: "lib-account",
    });
    expect(s.runner.installed).not.toContain("lib-1");
    expect(s.runner.discardPile).toContain("lib-1");
    expect(s.cards["lib-1"].zone).toBe("runner:heap");
  });

  it("Rototurret pauses for Corp choose when multiple programs installed", () => {
    let s = setupEmptyRemoteWithIce();
    const remote = Object.values(s.servers).find((x) => x.kind === "remote")!;
    const iceId = remote.ice[0]!;
    const roto = instantiateCard(
      "rototurret",
      iceId,
      `server:${remote.id}:ice`,
    );
    const p1 = instantiateCard("gordian-blade", "prog-1", "runner:grip");
    const p2 = instantiateCard("carmen", "prog-2", "runner:grip");
    s = structuredClone(s);
    s.cards[iceId] = roto;
    s.cards["prog-1"] = p1;
    s.cards["prog-2"] = p2;
    s.runner.hand.push("prog-1", "prog-2");
    s.runner.credits = 20;
    s.runner.clicks = 4;

    s = must(s, {
      type: "basic_install",
      cardId: "prog-1",
      destination: { kind: "installed" },
    });
    s = must(s, { type: "pass_window" });
    s = must(s, {
      type: "basic_install",
      cardId: "prog-2",
      destination: { kind: "installed" },
    });
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "basic_run", serverId: remote.id as ServerId });
    s = must(s, { type: "rez_ice", cardId: iceId });
    s = must(s, { type: "pass_window" });
    s = must(s, { type: "pass_window" });
    expect(s.pendingTrashProgram?.candidates.sort()).toEqual(
      ["prog-1", "prog-2"].sort(),
    );

    s = must(s, { type: "choose_trash_program", cardId: "prog-2" });
    expect(s.pendingTrashProgram).toBeNull();
    expect(s.runner.discardPile).toContain("prog-2");
    expect(s.runner.installed).toContain("prog-1");
    expect(s.run).toBeNull();
  });

  it("Ping onRez tags the Runner", () => {
    let s = setupEmptyRemoteWithIce();
    const remote = Object.values(s.servers).find((x) => x.kind === "remote")!;
    const iceId = remote.ice[0]!;
    const ping = instantiateCard("ping", iceId, `server:${remote.id}:ice`);
    s = structuredClone(s);
    s.cards[iceId] = ping;
    setLink(s, 0);
    s.runner.tags = 0;
    s.corp.credits = 5;

    s = must(s, { type: "basic_run", serverId: remote.id as ServerId });
    s = must(s, { type: "rez_ice", cardId: iceId });
    expect(s.runner.tags).toBe(1);
    expect(getCardDef("ping").onRez).toBeDefined();
  });

  it("PAD Campaign onTurnBegin gains 1¢ when rezzed", () => {
    let s = createGame({ stopAfterFirstCycle: false });
    const pad = instantiateCard(
      "pad-campaign",
      "pad-1",
      "server:remote-1:root",
    );
    pad.rezzed = true;
    pad.faceup = true;
    s = structuredClone(s);
    s.cards["pad-1"] = pad;
    s.servers["remote-1"] = {
      id: "remote-1",
      kind: "remote",
      ice: [],
      root: ["pad-1"],
    };
    const before = s.corp.credits;
    const er = evalEffect({ state: s, sourceId: "pad-1" }, pad.onTurnBegin!);
    expect(er.ok).toBe(true);
    expect(s.corp.credits).toBe(before + 1);
  });
});
