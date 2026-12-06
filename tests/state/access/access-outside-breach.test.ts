/**
 * Area 8, slice 8c: an access an ability grants is not a breach (CR 7.1,
 * 6.7.4b). Quest Completed, Hangeki, Pinhole Threading, Otoroshi, Detente,
 * Khusyuk and Deep Dive each access one card through the access procedure
 * (`accessCard`), with no breach begun. Each test drives real actions,
 * names the rule it follows, and failed on master before 8c unless it says
 * it is a control.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { ServerId } from "../../../src/index.js";
import { answerBreachOnly } from "../../../src/demo/passIdle.js";
import { runInProgress } from "../../../src/state/run/run.js";
import { moveCard } from "../../../src/state/zones.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import { canSeeCard } from "../../../src/state/visibility/seatVisibility.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  hostCard,
  installCorpOnHost,
  newRemote,
  playToRunnerAction,
  putCard,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

/** Every event the actions recorded, in order. */
let events: GameEvent[] = [];

function must(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  events.push(...r.events);
  return r.state;
}

function optionIds(s: GameState): string[] {
  return s.pendingChoice?.options.map((o) => o.id) ?? [];
}

function pick(s: GameState, part: string): GameState {
  const id = optionIds(s).find((o) => o.includes(part));
  if (!id) throw new Error(`no option "${part}": ${optionIds(s).join(", ")}`);
  return must(s, { type: "choose_option", optionId: id });
}

/** The Runner's first action of a turn, with 10 credits each, empty centrals and grip. */
function runnerTurn(): GameState {
  events = [];
  const start = structuredClone(createInitialState());
  start.cards["runner-program-1"]!.rezzed = false;
  const s = playToRunnerAction(start);
  // An empty grip: no card there offers "instead of breaching" abilities.
  for (const id of [...s.runner.hand]) moveCard(s, id, "runner:heap");
  s.corp.credits = 10;
  s.runner.credits = 10;
  return s;
}

/** A remote server holding a new card. */
function inRemote(
  s: GameState,
  defId: string,
): { server: ServerId; id: string } {
  const server = newRemote(s);
  const id = putCard(s, defId, `server:${server}:root`).id;
  return { server, id };
}

/** Pass windows and take the obvious step until `stop` holds. */
function until(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 120; i++) {
    if (stop(s)) return s;
    s = answerBreachOnly(s);
    if (stop(s)) return s;
    const legal = legalActions(s);
    // A facedown card's access stops once for the Runner (CR 10.2.2b).
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "finish_access");
    if (!next) {
      throw new Error(
        `Stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")} ${optionIds(s).join(", ")}`,
      );
    }
    s = must(s, next);
  }
  throw new Error(`Never stopped; at ${s.timingKey}`);
}

const breachEvents = () => events.filter((e) => e.kind === "breach_server");

describe("an access an ability grants is not a breach (CR 7.1, 6.7.4b)", () => {
  it("Quest Completed accesses an asset installed on Full Immersion RecStudio, and no breach begins (CR 6.7.4b, 8.5.1a)", () => {
    let s = runnerTurn();
    const { id: studio } = inRemote(s, "full-immersion-recstudio");
    s.cards[studio]!.rezzed = true;
    s.cards[studio]!.faceup = true;
    const pad = installCorpOnHost(s, "pad-campaign", studio).id;
    s.turn.successfulHqRunThisTurn = true;
    s.turn.successfulRdRunThisTurn = true;
    s.turn.successfulArchivesRunThisTurn = true;
    const qc = putCard(s, "quest-completed", "runner:grip").id;
    s = must(s, { type: "play_event", cardId: qc });
    s = pick(s, `access-installed:${pad}`);
    expect(s.run?.accessingCardId).toBe(pad);
    expect(s.timingKey).toBe("access.midAccess");
    expect(s.run?.breached).toBeFalsy();
    expect(runInProgress(s)).toBe(false);
    expect(breachEvents()).toEqual([]);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "access_card", card: pad }),
    );
    // The basic trash ability applies to this access too (CR 7.1.5).
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: pad,
    });
    s = must(s, { type: "trash_accessed", cardId: pad });
    expect(s.cards[pad]!.zone).toBe("corp:archives");
    expect(s.run).toBeNull();
    expect(s.cards[qc]!.zone).toBe("runner:heap");
    expect(s.timingKey).toMatch(/^runner\./);
  });

  it("Quest Completed: an access with nothing to decide stops once, as for any facedown card, and the play finishes with the event in the heap (CR 8.6.7g, 10.2.2b)", () => {
    let s = runnerTurn();
    const { id: pad } = inRemote(s, "pad-campaign");
    s.turn.successfulHqRunThisTurn = true;
    s.turn.successfulRdRunThisTurn = true;
    s.turn.successfulArchivesRunThisTurn = true;
    // No credits: the Runner cannot pay PAD Campaign's trash cost.
    s.runner.credits = 0;
    const qc = putCard(s, "quest-completed", "runner:grip").id;
    const clicks = s.runner.clicks;
    s = must(s, { type: "play_event", cardId: qc });
    s = pick(s, `access-installed:${pad}`);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "access_card", card: pad }),
    );
    // Facedown, so the Runner passes the mid-access stop (CR 10.2.2b).
    expect(legalActions(s)).toEqual([{ type: "finish_access" }]);
    s = must(s, { type: "finish_access" });
    expect(s.run).toBeNull();
    expect(s.cards[qc]!.zone).toBe("runner:heap");
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(s.timingKey).toMatch(/^runner\./);
  });

  it("Pinhole Threading's access replaces the breach and is none: Kasi String places no power counter when the run ends (CR 6.7.4b)", () => {
    let s = runnerTurn();
    const kasi = putCard(s, "kasi-string", "runner:installed").id;
    const { server: attacked } = inRemote(s, "nasx");
    const { id: pad } = inRemote(s, "pad-campaign");
    const pinhole = putCard(s, "pinhole-threading", "runner:grip").id;
    s = must(s, { type: "play_event", cardId: pinhole, serverId: attacked });
    s = until(s, (x) => x.run?.accessingCardId === pad);
    expect(s.run?.breached).toBeFalsy();
    s = must(s, { type: "finish_access" });
    s = until(s, (x) => !x.run);
    expect(s.cards[kasi]!.powerCounters ?? 0).toBe(0);
    expect(breachEvents()).toEqual([]);
  });

  it("Otoroshi: the Runner accesses the card while the subroutine resolves, so a jack-out afterwards leaves it accessed (CR 7.1.1)", () => {
    let s = runnerTurn();
    const oto = putCard(s, "otoroshi", "server:hq:ice");
    oto.rezzed = true;
    oto.faceup = true;
    const { id: pad } = inRemote(s, "pad-campaign");
    // The Runner cannot pay 3, so they access the card.
    s.runner.credits = 0;
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = until(s, (x) => optionIds(x).some((o) => o.startsWith("otoroshi:")));
    const before = events.length;
    s = pick(s, `otoroshi:${pad}:1`);
    // The access happens in the encounter, before the Runner passes
    // Otoroshi. Nothing to decide (they cannot pay PAD Campaign's trash
    // cost), but the card is facedown, so it stops once (CR 10.2.2b).
    s = must(s, { type: "finish_access" });
    s = until(s, () => events.slice(before).some((e) => e.kind === "pass_ice"));
    const kinds = events.slice(before).map((e) => e.kind);
    expect(events.slice(before)).toContainEqual(
      expect.objectContaining({ kind: "access_card", card: pad }),
    );
    expect(kinds.indexOf("access_card")).toBeLessThan(
      kinds.indexOf("pass_ice"),
    );
    expect(runInProgress(s)).toBe(true);
    expect(s.run?.breached).toBeFalsy();
    expect(s.turn.accessedACardThisTurn).toBe(true);
    s = until(s, (x) => legalActions(x).some((a) => a.type === "jack_out"));
    s = must(s, { type: "jack_out" });
    s = until(s, (x) => !x.run);
    expect(breachEvents()).toEqual([]);
    expect(s.turn.accessedACardThisTurn).toBe(true);
    expect(s.cards[pad]!.advancementCounters ?? 0).toBe(1);
  });
});

describe("what the Runner sees after an access outside a breach (CR 7.3.1a)", () => {
  it("a card Otoroshi let the Runner access is not visible to them during the run's own breach, which is a separate access", () => {
    let s = runnerTurn();
    const oto = putCard(s, "otoroshi", "server:hq:ice");
    oto.rezzed = true;
    oto.faceup = true;
    const { id: pad } = inRemote(s, "pad-campaign");
    for (const id of [...s.corp.hand]) moveCard(s, id, "corp:archives");
    const inHq = putCard(s, "pad-campaign", "corp:hq").id;
    s.runner.credits = 0;
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = until(s, (x) => optionIds(x).some((o) => o.startsWith("otoroshi:")));
    s = pick(s, `otoroshi:${pad}:1`);
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "access_card", card: pad }),
    );
    // Credits to trash the HQ card, so its access waits for the Runner.
    s.runner.credits = 10;
    s = until(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = must(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    // The run's breach of HQ: the Runner is accessing the HQ card.
    expect(s.run?.accessingCardId).toBe(inHq);
    expect(s.timing.structure).toBe("breach");
    expect(canSeeCard(s, inHq, "runner")).toBe(true);
    // The remote's PAD Campaign, facedown, was accessed outside this breach.
    expect(canSeeCard(s, pad, "runner")).toBe(false);
    const shown = engineIdView(s, "runner")
      .servers.flatMap((server) => server.root)
      .find((c) => c.id === pad);
    expect(shown?.title).toBeNull();
  });
});

describe("Hangeki (CR 8.5.1a)", () => {
  it("the Corp may choose a card installed on another card, and the Runner's access of it is not a breach", () => {
    let s = runnerTurn();
    const { id: studio } = inRemote(s, "full-immersion-recstudio");
    s.cards[studio]!.rezzed = true;
    s.cards[studio]!.faceup = true;
    const pad = installCorpOnHost(s, "pad-campaign", studio).id;
    const hangeki = putCard(s, "hangeki", "corp:play-area").id;
    const r = evalEffect(
      { state: s, sourceId: hangeki },
      fx.hangekiChooseInstalledRunnerMayAccess(
        fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
        fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
      ),
    );
    expect(r.ok).toBe(true);
    expect(optionIds(s)).toContain(`hangeki-pick:${pad}`);
    s = pick(s, `hangeki-pick:${pad}`);
    s = pick(s, "hangeki-access");
    expect(s.run?.accessingCardId).toBe(pad);
    expect(runInProgress(s)).toBe(false);
    expect(breachEvents()).toEqual([]);
  });
});

describe("an access outside a breach does not count for the breach (CR 6.7.4b)", () => {
  it("Otoroshi: trashing the card accessed in the encounter does not stop Aumakua's counter for the HQ breach that follows", () => {
    let s = runnerTurn();
    const aumakua = putCard(s, "aumakua", "runner:installed").id;
    const oto = putCard(s, "otoroshi", "server:hq:ice");
    oto.rezzed = true;
    oto.faceup = true;
    const { id: pad } = inRemote(s, "pad-campaign");
    for (const id of [...s.corp.hand]) moveCard(s, id, "corp:archives");
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = until(s, (x) => optionIds(x).some((o) => o.startsWith("otoroshi:")));
    s = pick(s, `otoroshi:${pad}:1`);
    s = until(
      s,
      (x) =>
        x.run?.accessingCardId === pad ||
        optionIds(x).some((o) => o.includes("decline") || o.includes("access")),
    );
    if (s.pendingChoice) {
      const decline = optionIds(s).find((o) => !o.includes("pay"));
      s = must(s, { type: "choose_option", optionId: decline! });
    }
    expect(s.run?.accessingCardId).toBe(pad);
    s = must(s, { type: "trash_accessed", cardId: pad });
    expect(s.cards[pad]!.zone).toBe("corp:archives");
    s = until(s, (x) => !x.run);
    expect(breachEvents()).toHaveLength(1);
    expect(s.cards[aumakua]!.virusCounters ?? 0).toBe(1);
  });
});

describe("Detente (CR 7.1, 1.16.1)", () => {
  function detente(hosted: number): { s: GameState; det: string } {
    const s = runnerTurn();
    // HQ holds only what Detente's cost adds to it.
    for (const id of [...s.corp.hand]) moveCard(s, id, "corp:archives");
    const det = putCard(s, "detente", "runner:installed").id;
    for (let i = 0; i < hosted; i++) {
      hostCard(s, "pad-campaign", det, { from: "corp:hq", faceup: true });
    }
    return { s, det };
  }

  it("with 1 hosted card the Runner cannot pay the cost, so the ability cannot be used (CR 1.16.1)", () => {
    const { s, det } = detente(1);
    expect(legalActions(s)).not.toContainEqual(
      expect.objectContaining({ type: "use_paid_ability", cardId: det }),
    );
  });

  it("with 3 hosted cards the Runner chooses the 2 to add to HQ, then accesses a random HQ card through the access procedure without turning it faceup (CR 1.16.1, 7.1.2)", () => {
    const setup = detente(3);
    const det = setup.det;
    let s = setup.s;
    const hosted = [...s.cards[det]!.hostedCardIds!];
    s = must(s, {
      type: "use_paid_ability",
      cardId: det,
      abilityId: "detente-return-access",
    });
    // The payer picks which 2 hosted cards go to HQ (CR 1.16.1).
    expect(s.pendingCost?.count).toBe(2);
    for (const id of hosted.slice(1)) {
      s = pick(s, `cost-card:${id}`);
    }
    expect(s.cards[det]!.hostedCardIds).toEqual([hosted[0]]);
    expect(s.corp.hand).toEqual(expect.arrayContaining(hosted.slice(1)));
    s = pick(s, "access");
    const accessed = s.run?.accessingCardId;
    expect(accessed).toBeTruthy();
    expect(s.corp.hand).toContain(accessed);
    expect(s.cards[accessed!]!.faceup).toBe(false);
    expect(s.run?.breached).toBeFalsy();
    expect(runInProgress(s)).toBe(false);
    // The access procedure offers the basic trash ability (CR 7.1.5).
    expect(legalActions(s)).toContainEqual({
      type: "trash_accessed",
      cardId: accessed,
    });
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "access_card", card: accessed }),
    );
  });
});

describe("Deep Dive: an access with no run in progress (CR 7.1)", () => {
  /** Deep Dive's set-aside cards with The Future Perfect among them. */
  function deepDiveOnFuturePerfect(): { s: GameState; tfp: string } {
    let s = runnerTurn();
    for (const id of [...s.corp.deck]) moveCard(s, id, "corp:archives");
    const tfp = putCard(s, "the-future-perfect", "corp:rd").id;
    for (let i = 0; i < 3; i++) putCard(s, "hedge-fund", "corp:rd");
    const dd = putCard(s, "deep-dive", "runner:heap").id;
    s.runner.clicks = 0;
    const r = evalEffect({ state: s, sourceId: dd }, fx.deepDiveResolve(4, 1));
    expect(r.ok).toBe(true);
    s = pick(s, `deep-dive-access:${tfp}`);
    return { s, tfp };
  }

  function bid(s: GameState, corp: number, runner: number): GameState {
    expect(s.psi).toBeTruthy();
    s = must(s, { type: "psi_runner_bid", amount: runner });
    return must(s, { type: "psi_corp_bid", amount: corp });
  }

  it("The Future Perfect: when the bids differ, the Runner cannot steal it during this access, though no run is in progress", () => {
    const setup = deepDiveOnFuturePerfect();
    const tfp = setup.tfp;
    let s = setup.s;
    expect(runInProgress(s)).toBe(false);
    s = bid(s, 1, 0);
    expect(s.run?.accessingCardId).toBe(tfp);
    expect(legalActions(s)).not.toContainEqual({
      type: "steal_agenda",
      cardId: tfp,
    });
  });

  it("The Future Perfect (control): when the bids are equal, the Runner steals it", () => {
    const setup = deepDiveOnFuturePerfect();
    const tfp = setup.tfp;
    let s = setup.s;
    s = bid(s, 0, 0);
    expect(legalActions(s)).toContainEqual({
      type: "steal_agenda",
      cardId: tfp,
    });
    s = must(s, { type: "steal_agenda", cardId: tfp });
    expect(s.runner.scoreArea).toContain(tfp);
    expect(s.run).toBeNull();
  });
});

describe("By Any Means (CR 1.2.4)", () => {
  it("when the accessed card cannot be trashed, the Runner still suffers the 1 meat damage: Pinhole Threading's agenda, on a run on Archives, is not in Archives (CR 1.2.4, 1.2.1)", () => {
    let s = runnerTurn();
    s.turn.ssByAnyMeansActive = true;
    const { id: ht } = inRemote(s, "hostile-takeover");
    for (let i = 0; i < 3; i++) putCard(s, "sure-gamble", "runner:grip");
    const pinhole = putCard(s, "pinhole-threading", "runner:grip").id;
    const grip = s.runner.hand.length - 1;
    s = must(s, { type: "play_event", cardId: pinhole, serverId: "archives" });
    s = until(s, (x) => !x.run);
    // Pinhole Threading: the agenda can be neither stolen nor trashed.
    expect(s.cards[ht]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.runner.scoreArea).not.toContain(ht);
    expect(s.turn.accessedACardThisTurn).toBe(true);
    expect(s.runner.hand.length).toBe(grip - 1);
  });
});
