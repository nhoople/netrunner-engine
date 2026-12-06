/**
 * Area 7, slice 7c: every derez goes through `derezCard` in
 * src/state/rez/rez.ts. To derez is to turn a rezzed card facedown
 * (CR 8.1.3), only by a card effect (CR 8.1.3a), at no cost (CR 8.1.3b).
 * Each derez gets the same steps after it: a `derez_card` event naming who
 * derezzed, and for ice "this run", its hosted cards, Keros Mcintyre's
 * "the first time you derez a piece of ice each turn" and Maui's count.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  evalEffect,
  fx,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { derezCard } from "../../../src/state/rez/rez.js";
import { takeEvents } from "../../../src/state/events.js";
import { sweepDerezAtAnyTurnEnd } from "../../../src/timing/graph/stepHelpers.js";
import { putCard, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/**
 * The Runner's turn on the engine's default board, with its one known
 * defect undone: it marks Marjanah in the grip rezzed (CR 8.1.4f; area 16).
 */
function runnerTurn(): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  s.activeSide = "runner";
  s.timingKey = "runner.takeAction";
  s.runner.clicks = 4;
  s.runner.credits = 5;
  s.corp.credits = 5;
  s.priorityStack = [];
  takeEvents(s);
  return s;
}

function rezzedIce(s: GameState, defId: string, id: string, zone: ZoneId) {
  const c = putCard(s, defId, zone, { id });
  c.rezzed = true;
  c.faceup = true;
  return c;
}

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

function choose(s: GameState, optionId: string): GameState {
  const r = applyAction(s, { type: "choose_option", optionId });
  if (!r.ok) throw new Error(`${optionId}: ${r.error}`);
  return r.state;
}

const derezEvents = (s: GameState) =>
  takeEvents(s).filter((e) => e.kind === "derez_card");

/** A run on HQ encountering ice the Corp rezzed this run (`iw-1`). */
function encounterRezzedThisRun(s: GameState): GameState {
  putCard(s, "ice-wall", "server:hq:ice", { id: "iw-1", index: 0 });
  const r = startRunAt(s, "hq", "encounter_ice", 0, { rez: ["iw-1"] });
  takeEvents(r);
  return r;
}

describe("To derez is to turn a rezzed card facedown, by a card effect (CR 8.1.3, 8.1.3a)", () => {
  it("derezCard turns the card facedown and records who derezzed it", () => {
    const s = runnerTurn();
    rezzedIce(s, "ice-wall", "iw-1", "server:hq:ice");
    expect(derezCard(s, "iw-1", { by: "corp" })).toBe(true);
    expect(s.cards["iw-1"]).toMatchObject({ rezzed: false, faceup: false });
    expect(derezEvents(s)).toEqual([
      { kind: "derez_card", card: "iw-1", by: "corp" },
    ]);
  });

  it("a card that is not rezzed is not derezzed, and nothing is recorded", () => {
    const s = runnerTurn();
    putCard(s, "ice-wall", "server:hq:ice", { id: "iw-1" });
    expect(derezCard(s, "iw-1", { by: "runner" })).toBe(false);
    expect(derezEvents(s)).toEqual([]);
  });

  it("Leave No Trace: the ice it derezzes turns facedown, not only unrezzed", () => {
    const s = runnerTurn();
    putCard(s, "leave-no-trace", "runner:play-area", { id: "lnt-1" });
    const r = encounterRezzedThisRun(s);
    runKind(r, "lnt-1", "derez_all_ice_rezzed_this_run");
    expect(r.cards["iw-1"]).toMatchObject({ rezzed: false, faceup: false });
    expect(derezEvents(r)).toEqual([
      { kind: "derez_card", card: "iw-1", by: "runner" },
    ]);
  });

  it("Muertos Gang Member: the Corp derezzes, so the event names the Corp", () => {
    const s = runnerTurn();
    rezzedIce(s, "ice-wall", "iw-1", "server:hq:ice");
    putCard(s, "muertos-gang-member", "runner:installed", { id: "mgm-1" });
    runKind(s, "mgm-1", "corp_derez_a_card");
    expect(s.cards["iw-1"]).toMatchObject({ rezzed: false, faceup: false });
    expect(derezEvents(s)).toEqual([
      { kind: "derez_card", card: "iw-1", by: "corp" },
    ]);
  });

  it("realloc(): each chosen ice turns facedown after its credits are gained", () => {
    const s = runnerTurn();
    rezzedIce(s, "ice-wall", "iw-1", "server:hq:ice");
    putCard(s, "realloc", "corp:play-area", { id: "ra-1" });
    const before = s.corp.credits;
    runKind(s, "ra-1", "resolve_realloc", { iceIds: ["iw-1"] });
    expect(s.corp.credits).toBe(before + (s.cards["iw-1"]!.rezCost ?? 0));
    expect(s.cards["iw-1"]).toMatchObject({ rezzed: false, faceup: false });
  });

  it("ice that derezzes itself at the end of the turn turns facedown (Lycian Multi-Munition)", () => {
    const s = runnerTurn();
    const ice = rezzedIce(s, "ice-wall", "iw-1", "server:hq:ice");
    ice.derezAtAnyTurnEnd = true;
    sweepDerezAtAnyTurnEnd(s);
    expect(s.cards["iw-1"]).toMatchObject({ rezzed: false, faceup: false });
    expect(derezEvents(s)).toEqual([
      { kind: "derez_card", card: "iw-1", by: "corp" },
    ]);
  });
});

describe('Keros Mcintyre: "The first time you derez a piece of ice each turn" sees every derez the Runner makes', () => {
  function withKeros(): GameState {
    const s = runnerTurn();
    putCard(s, "keros-mcintyre", "runner:installed", { id: "keros-1" });
    rezzedIce(s, "ice-wall", "iw-2", "server:hq:ice");
    return s;
  }

  it("a derez by a Runner effect pays once per turn", () => {
    const s = withKeros();
    rezzedIce(s, "ice-wall", "iw-1", "server:hq:ice");
    const credits = s.runner.credits;
    derezCard(s, "iw-1", { by: "runner" });
    derezCard(s, "iw-2", { by: "runner" });
    expect(s.runner.credits).toBe(credits + 2);
  });

  it("Leave No Trace's derez pays it, now that it goes through derezCard", () => {
    const s = withKeros();
    putCard(s, "leave-no-trace", "runner:play-area", { id: "lnt-1" });
    const r = encounterRezzedThisRun(s);
    const credits = r.runner.credits;
    runKind(r, "lnt-1", "derez_all_ice_rezzed_this_run");
    expect(r.runner.credits).toBe(credits + 2);
  });

  it("Kompromat: the Corp derezzes to avoid the bad publicity, so it does not pay it (CR 1.14.5)", () => {
    const s = withKeros();
    putCard(s, "kompromat", "runner:play-area", { id: "kom-1" });
    const r = encounterRezzedThisRun(s);
    runKind(r, "kom-1", "derez_unless_protecting_attacked");
    const credits = r.runner.credits;
    const t = choose(r, "kompromat-derez:iw-2");
    expect(t.cards["iw-2"]).toMatchObject({ rezzed: false, faceup: false });
    expect(t.runner.credits).toBe(credits);
    expect(t.corp.badPublicity ?? 0).toBe(0);
  });

  it("a derez the Corp makes does not pay it (realloc(), Muertos Gang Member)", () => {
    const s = withKeros();
    rezzedIce(s, "ice-wall", "iw-1", "server:hq:ice");
    putCard(s, "realloc", "corp:play-area", { id: "ra-1" });
    putCard(s, "muertos-gang-member", "runner:installed", { id: "mgm-1" });
    const credits = s.runner.credits;
    runKind(s, "ra-1", "resolve_realloc", { iceIds: ["iw-1"] });
    runKind(s, "mgm-1", "corp_derez_a_card");
    expect(s.cards["iw-2"]!.rezzed).toBe(false);
    expect(s.runner.credits).toBe(credits);
  });
});
