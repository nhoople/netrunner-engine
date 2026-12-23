/**
 * FX-card-id: a card seen once cannot be followed into a hidden zone
 * (CR audit program, fix-now from area 4, 2026-12-01).
 *
 * A card that moves from one zone to another is a new object (CR 1.12.1),
 * and no seat may learn hidden information it has no right to (CR 10.2.2a,
 * 10.2.2b). The engine kept one id per card for the whole game and every
 * view named cards by it, so a seat could tie a facedown card to a card it
 * once saw. Views now name each object by a ref (`seatRefs.ts`). Each test
 * named for what a seat may not learn failed on the engine before this
 * change.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import {
  fromSeatRefs,
  keySeatRefs,
  seatRefs,
  toSeatRefs,
  trackableBy,
} from "../../../src/state/visibility/seatRefs.js";
import { moveCard, settleObjects } from "../../../src/state/zones.js";
import { seedRng } from "../../../src/state/rng.js";
import { hostCard } from "../../../src/state/hostingAndTrash/host.js";
import { accessFromHq, newRemote, putCard } from "../../helpers/setup.js";
import {
  corpTurn,
  fresh,
  must,
  runnerTurn,
  atCorpAction,
  drive,
  setIdentity,
  toCorpTurn,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Every string in `viewer`'s view: every name it may hold for a card. */
function namesIn(s: GameState, viewer: Viewer): Set<string> {
  const out = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value === "string") out.add(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) {
        out.add(key);
        walk(inner);
      }
    }
  };
  walk(getPublicView(s, viewer));
  return out;
}

/** How `viewer`'s view names `cardId` now. */
function refOf(s: GameState, cardId: string, viewer: Viewer): string {
  return seatRefs(s, viewer).byId.get(cardId)!;
}

/** Pass and continue until the Runner may access a card. */
function toAccess(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    if (!s.run || s.pendingChoice) return s;
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "access_card")) return s;
    const next = (["continue_run", "finish_breach", "pass_window"] as const)
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  throw new Error("no access");
}

/** Finish the access and the run, back to the Runner's next action. */
function endRun(s: GameState): GameState {
  for (
    let i = 0;
    i < 40 && (s.run || s.timingKey !== "runner.takeAction");
    i++
  ) {
    const legal = legalActions(s);
    const next = (
      ["finish_access", "finish_breach", "continue_run", "pass_window"] as const
    )
      .map((t) => legal.find((a) => a.type === t))
      .find(Boolean);
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = must(s, next);
  }
  return s;
}

/**
 * The Runner breaches HQ, which holds two PAD Campaigns, accesses `hq-a`
 * and ends the run. Returns the state and every name the Runner's views
 * held during the access.
 */
function runnerAccessedHq(): { s: GameState; seen: Set<string> } {
  let s = runnerTurn(fresh());
  seedRng(s, 7);
  putCard(s, "pad-campaign", "corp:hq", { id: "hq-a" });
  putCard(s, "pad-campaign", "corp:hq", { id: "hq-b" });
  s = toAccess(must(s, { type: "basic_run", serverId: "hq" }));
  s = accessFromHq(s, "hq-a");
  expect(s.run?.accessingCardId).toBe("hq-a");
  const seen = namesIn(s, "runner");
  // The Runner sees the card it accesses (CR 7.1.2).
  expect(seen).toContain(refOf(s, "hq-a", "runner"));
  return { s: endRun(s), seen };
}

describe("a card seen once cannot be followed into a hidden zone (CR 1.12.1, 10.2.2a)", () => {
  it("the Runner cannot tell which facedown installed card is the HQ card it accessed (CR 1.12.1, 10.2.2a)", () => {
    const accessed = runnerAccessedHq();
    let s = toCorpTurn(accessed.s);
    s = must(s, {
      type: "basic_install",
      cardId: "hq-a",
      destination: { kind: "new_remote" },
    });
    s = drive(s, atCorpAction);
    s = must(s, {
      type: "basic_install",
      cardId: "hq-b",
      destination: { kind: "new_remote" },
    });
    expect(s.cards["hq-a"]!.zone).toMatch(/^server:remote-.*:root$/);
    expect(s.cards["hq-a"]!.rezzed).toBe(false);
    // Both are facedown to the Runner, and nothing it saw names either.
    const now = namesIn(s, "runner");
    for (const id of ["hq-a", "hq-b"]) {
      const ref = refOf(s, id, "runner");
      expect(now).toContain(ref);
      expect(accessed.seen).not.toContain(ref);
    }
    expect(now).not.toContain("hq-a");
  });

  it("the Corp cannot tell which installed card came from the grip it saw revealed, of two copies (CR 1.12.1, 10.2.2a)", () => {
    const s = runnerTurn(fresh());
    seedRng(s, 11);
    // "While the Runner is tagged, they play with the grip revealed."
    setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
    s.runner.tags = 1;
    putCard(s, "sure-gamble", "runner:grip", { id: "grip-a" });
    putCard(s, "sure-gamble", "runner:grip", { id: "grip-b" });
    const corp = getPublicView(s, "corp");
    expect(corp.opponent.revealedHand).toHaveLength(2);
    const seen = namesIn(s, "corp");
    expect(seen).toContain(refOf(s, "grip-b", "corp"));
    // Apex installs one of them facedown (its "install 1 card from your
    // grip facedown").
    evalEffect(
      { state: s, sourceId: s.runner.identityId },
      fx.do({ kind: "install_facedown", cardId: "grip-b" }),
    );
    expect(s.cards["grip-b"]!.zone).toBe("runner:installed");
    expect(s.cards["grip-b"]!.faceup).toBe(false);
    const ref = refOf(s, "grip-b", "corp");
    expect(namesIn(s, "corp")).toContain(ref);
    expect(seen).not.toContain(ref);
    expect(namesIn(s, "corp")).not.toContain("grip-b");
  });

  it("the Corp cannot tell which grip card is which from one action to the next, though it sees the revealed grip (CR 10.2.2a, 10.2.2b)", () => {
    let s = runnerTurn(fresh());
    seedRng(s, 23);
    setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
    s.runner.tags = 1;
    putCard(s, "sure-gamble", "runner:grip", { id: "grip-a" });
    const before = refOf(s, "grip-a", "corp");
    s = must(s, { type: "basic_gain_credit" });
    expect(getPublicView(s, "corp").opponent.revealedHand).toHaveLength(1);
    expect(refOf(s, "grip-a", "corp")).not.toBe(before);
  });

  it("the spectator cannot tell that a facedown ice is the rezzed ice it saw go back to HQ (CR 1.12.1, 10.2.2a, 10.2.3a)", () => {
    let s = corpTurn(fresh());
    seedRng(s, 13);
    putCard(s, "ice-wall", "server:hq:ice", { id: "bounced" }).rezzed = true;
    const seen = namesIn(s, "spectator");
    expect(seen).toContain(refOf(s, "bounced", "spectator"));
    // An effect adds the installed ice to HQ (CR 4.1.2).
    s.cards["bounced"]!.rezzed = false;
    moveCard(s, "bounced", "corp:hq");
    s = must(s, {
      type: "basic_install",
      cardId: "bounced",
      destination: { kind: "protect", serverId: "rd" },
    });
    expect(s.cards["bounced"]!.zone).toBe("server:rd:ice");
    const ref = refOf(s, "bounced", "spectator");
    expect(namesIn(s, "spectator")).toContain(ref);
    expect(seen).not.toContain(ref);
    expect(namesIn(s, "spectator")).not.toContain("bounced");
  });

  it("the Runner cannot tell that a card it accesses in HQ is the one it accessed in an earlier run (CR 10.2.2a, 10.2.2b)", () => {
    const first = runnerAccessedHq();
    let s = runnerTurn(first.s);
    s = toAccess(must(s, { type: "basic_run", serverId: "hq" }));
    s = accessFromHq(s, "hq-a");
    const ref = refOf(s, "hq-a", "runner");
    expect(namesIn(s, "runner")).toContain(ref);
    expect(first.seen).not.toContain(ref);
  });

  it("no view names a card by its engine id (CR 1.12.1)", () => {
    const { s } = runnerAccessedHq();
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const names = namesIn(s, viewer);
      for (const id of Object.keys(s.cards)) expect(names).not.toContain(id);
    }
  });
});

describe("what a seat may still keep track of (CR 1.12.1, 4.6.1, 10.2.3b)", () => {
  it("a facedown installed card keeps its ref while it stays installed, so the Runner may still know the card it accessed there (CR 1.12.4, 4.6.2)", () => {
    const s = corpTurn(fresh());
    seedRng(s, 17);
    putCard(s, "ice-wall", "server:hq:ice", { id: "outer" });
    const before = refOf(s, "outer", "runner");
    settleObjects(s);
    expect(refOf(s, "outer", "runner")).toBe(before);
    // The play area is one zone: moving to another server is a new
    // location, not a new object (CR 4.1.7, 4.6.1).
    moveCard(s, "outer", "server:rd:ice");
    settleObjects(s);
    expect(refOf(s, "outer", "runner")).toBe(before);
    // Each seat that may track it names it the same way.
    expect(refOf(s, "outer", "corp")).toBe(before);
    expect(refOf(s, "outer", "spectator")).toBe(before);
  });

  it("a card that leaves a zone and comes back is a new object each time (CR 1.12.1)", () => {
    const s = corpTurn(fresh());
    seedRng(s, 19);
    putCard(s, "ice-wall", "server:hq:ice", { id: "bounced" });
    settleObjects(s);
    const installed = refOf(s, "bounced", "runner");
    moveCard(s, "bounced", "corp:hq");
    moveCard(s, "bounced", "server:hq:ice");
    expect(s.cards["bounced"]!.objectNumber).toBe(2);
    expect(refOf(s, "bounced", "runner")).not.toBe(installed);
  });

  it("cards hosted facedown without being installed keep a stable ref only for their controller (CR 1.13.7d)", () => {
    let s = corpTurn(fresh());
    seedRng(s, 23);
    putCard(s, "glenn-station", `server:${newRemote(s)}:root`, { id: "glenn" });
    putCard(s, "hedge-fund", "corp:hq", { id: "kept" });
    expect(hostCard(s, "kept", "glenn", { faceup: false })).toBe(true);
    const kept = s.cards["kept"]!;
    expect(kept.zone).toBe("hosted:glenn");
    expect(trackableBy(kept, "corp")).toBe(true);
    expect(trackableBy(kept, "runner")).toBe(false);
    expect(trackableBy(kept, "spectator")).toBe(false);
    settleObjects(s);
    const corpRef = refOf(s, "kept", "corp");
    const runnerRef = refOf(s, "kept", "runner");
    s = must(s, { type: "basic_gain_credit" });
    expect(refOf(s, "kept", "corp")).toBe(corpRef);
    expect(refOf(s, "kept", "runner")).not.toBe(runnerRef);
    // Faceup, a hosted card is tracked by every seat (CR 1.13.7b).
    s.cards["kept"]!.faceup = true;
    expect(trackableBy(s.cards["kept"]!, "runner")).toBe(true);
  });

  it("the Corp keeps track of the cards in its own HQ, and nobody tracks a card in R&D (CR 4.1.5, 4.1.6)", () => {
    let s = corpTurn(fresh());
    putCard(s, "hedge-fund", "corp:hq", { id: "own" });
    putCard(s, "hedge-fund", "corp:rd", { id: "deep", index: 0 });
    const card = (id: string) => s.cards[id]!;
    expect(trackableBy(card("own"), "corp")).toBe(true);
    expect(trackableBy(card("own"), "runner")).toBe(false);
    expect(trackableBy(card("own"), "spectator")).toBe(false);
    expect(trackableBy(card("deep"), "corp")).toBe(false);
    // Identities are faceup in the play area (CR 1.6.1, 4.6.4a).
    const corpId = s.cards[s.corp.identityId]!;
    expect(corpId.zone).toBe("corp:identity");
    expect(trackableBy(corpId, "runner")).toBe(true);
    expect(trackableBy(corpId, "spectator")).toBe(true);
    const own = refOf(s, "own", "corp");
    const deep = refOf(s, "deep", "corp");
    const runnerSees = refOf(s, "own", "runner");
    // One action later: the Corp's own HQ card keeps its ref; the R&D card,
    // and the HQ card for the Runner, get new ones (CR 10.2.2b).
    s = must(s, { type: "basic_gain_credit" });
    expect(s.cards["deep"]!.zone).toBe("corp:rd");
    expect(refOf(s, "own", "corp")).toBe(own);
    expect(refOf(s, "deep", "corp")).not.toBe(deep);
    expect(refOf(s, "own", "runner")).not.toBe(runnerSees);
  });

  it("the Runner keeps track of the cards in its own grip, and nobody tracks a card in the stack (CR 4.1.5, 4.1.6)", () => {
    let s = runnerTurn(fresh());
    putCard(s, "sure-gamble", "runner:grip", { id: "own-grip" });
    putCard(s, "sure-gamble", "runner:stack", { id: "in-stack", index: 0 });
    const grip = refOf(s, "own-grip", "runner");
    const stack = refOf(s, "in-stack", "runner");
    s = must(s, { type: "basic_gain_credit" });
    expect(s.cards["in-stack"]!.zone).toBe("runner:stack");
    expect(refOf(s, "own-grip", "runner")).toBe(grip);
    expect(refOf(s, "in-stack", "runner")).not.toBe(stack);
  });

  it("a Runner who accessed a facedown card in Archives cannot tell it apart later, the Corp can (CR 4.4.2, 4.4.6c)", () => {
    let s = corpTurn(fresh());
    putCard(s, "hedge-fund", "corp:archives", { id: "down" });
    s.cards["down"]!.faceup = false;
    expect(trackableBy(s.cards["down"]!, "runner")).toBe(false);
    expect(trackableBy(s.cards["down"]!, "spectator")).toBe(false);
    expect(trackableBy(s.cards["down"]!, "corp")).toBe(true);
    const runner = refOf(s, "down", "runner");
    const corp = refOf(s, "down", "corp");
    s = must(s, { type: "basic_gain_credit" });
    expect(refOf(s, "down", "runner")).not.toBe(runner);
    expect(refOf(s, "down", "corp")).toBe(corp);
  });

  it("a card hosted on a scored agenda is in the score area, so hosting it there is a new object (CR 1.13.12, 1.12.1)", () => {
    const s = corpTurn(fresh());
    putCard(s, "hostile-takeover", "corp:score", { id: "scored" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "guest" });
    settleObjects(s);
    expect(s.cards["guest"]!.objectZone).toBe("play-area");
    hostCard(s, "guest", "scored");
    settleObjects(s);
    expect(s.cards["guest"]!.zone).toBe("hosted:scored");
    expect(s.cards["guest"]!.objectZone).toBe("corp:score");
    expect(s.cards["guest"]!.objectNumber).toBe(1);
  });

  it("refs are keyed by the host's secret, not the seed: the same seed under another key names every card differently (CR 10.2.2a)", () => {
    const a = corpTurn(fresh());
    const b = structuredClone(a);
    keySeatRefs(a, "a".repeat(64));
    keySeatRefs(b, "b".repeat(64));
    const refsA = seatRefs(a, "runner");
    const refsB = seatRefs(b, "runner");
    for (const id of Object.keys(a.cards)) {
      expect(refsA.byId.get(id)).not.toBe(refsB.byId.get(id));
      expect(refsA.byId.get(id)).toMatch(/^obj[0-9a-f]{16}$/);
    }
    // The key never reaches a view.
    expect(JSON.stringify(getPublicView(a, "runner"))).not.toContain(
      "a".repeat(64),
    );
  });

  it("an intent built just before the other seat acted still names its card, though no view shows the old ref again", () => {
    let s = corpTurn(fresh());
    putCard(s, "hedge-fund", "corp:hq", { id: "own" });
    const before = refOf(s, "own", "runner");
    s = must(s, { type: "basic_gain_credit" });
    expect(refOf(s, "own", "runner")).not.toBe(before);
    expect(seatRefs(s, "runner").byRef.get(before)).toBeUndefined();
    // The host passes the epoch of the last snapshot it sent the seat.
    const reading = seatRefs(s, "runner", { pastEpochs: [0] });
    expect(reading.byRef.get(before)).toBe("own");
    expect(reading.byId.get("own")).toBe(refOf(s, "own", "runner"));
    // Only cards the viewer cannot track get older refs, one per action back.
    const untracked = Object.values(s.cards).filter(
      (card) => !trackableBy(card, "runner"),
    ).length;
    // One action has been applied, so there is one epoch to go back to.
    expect(s.viewEpoch).toBe(1);
    expect(reading.byRef.size).toBe(reading.byId.size + untracked);
    for (const id of reading.byRef.values()) expect(s.cards[id]).toBeDefined();
  });

  it("only the epochs the host names resolve, so a seat holding a newer ref for a card cannot have an older one confirmed (CR 10.2.2b)", () => {
    let s = corpTurn(fresh());
    putCard(s, "hedge-fund", "corp:hq", { id: "own" });
    const first = refOf(s, "own", "runner");
    s = must(s, { type: "basic_gain_credit" });
    const second = refOf(s, "own", "runner");
    const sent = s.viewEpoch!;
    s = must(s, legalActions(s)[0]!);
    const now = s.viewEpoch!;
    expect(now).toBeGreaterThan(sent);
    // The seat was last sent the snapshot with `second`: its first ref is
    // older than one it holds, so it no longer resolves.
    const reading = seatRefs(s, "runner", { pastEpochs: [sent] });
    expect(reading.byRef.get(second)).toBe("own");
    expect(reading.byRef.get(first)).toBeUndefined();
    // An epoch from the future or the present adds nothing.
    expect(
      seatRefs(s, "runner", { pastEpochs: [now, now + 5] }).byRef.size,
    ).toBe(seatRefs(s, "runner").byRef.size);
  });

  it("a record keyed by card ids says nothing by its order: entries come in ref order, other keys first (CR 1.12.1, 10.2.2b)", () => {
    const s = corpTurn(fresh());
    const ids = ["k8", "k7", "k6", "k5", "k4", "k3", "k2", "k1"];
    for (const id of ids) putCard(s, "hedge-fund", "corp:hq", { id });
    const refs = seatRefs(s, "corp");
    const record: Record<string, unknown> = { label: "x" };
    for (const id of ids) record[id] = id;
    record.other = "y";
    const sent = toSeatRefs(record, refs);
    const named = ids.map((id) => refs.byId.get(id)!).sort();
    expect(Object.keys(sent)).toEqual(["label", "other", ...named]);
    // Read back, each entry still names its card.
    const back = fromSeatRefs(sent, refs);
    for (const id of ids) expect(back[id]).toBe(id);
  });

  it("an intent a seat sends by ref resolves to the engine card it names", () => {
    const { s } = runnerAccessedHq();
    const corp = seatRefs(corpTurn(s), "corp");
    const sent = {
      type: "basic_install",
      cardId: corp.byId.get("hq-a"),
      option: `install-${corp.byId.get("hq-b")}`,
      other: "hq",
    };
    expect(fromSeatRefs(sent, corp)).toEqual({
      type: "basic_install",
      cardId: "hq-a",
      option: "install-hq-b",
      other: "hq",
    });
  });
});
