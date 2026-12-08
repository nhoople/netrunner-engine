/**
 * CR audit area 9: one damage procedure (`dealDamage` / `resolveDamage`) and
 * one prevent helper (`state/damageAndPrevention/prevent.ts`). Each test
 * names the behavior in plain words and the CR rule it follows, and checks
 * the state or the events a step returns, never the log.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  cardsDataPresent,
  crDataPresent,
  dealDamage,
  legalActions,
} from "../../../src/index.js";
import type { Action } from "../../../src/state/types/actions.js";
import type { GameState } from "../../../src/state/types/game.js";
import { maybeOpenTrashPrevent } from "../../../src/state/hostingAndTrash/trashPrevent.js";
import { eventsOf } from "../../helpers/events.js";
import {
  corpTurn,
  drive,
  fresh,
  installRoot,
  installRunner,
  must,
  runnerTurn,
  serverOf,
  toHand,
} from "../../rulings/rulings-helpers.js";
import { anyOrder } from "../../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

function grip(s: GameState, n: number): void {
  for (let i = 1; i <= n; i++) toHand(s, "runner", "sure-gamble", `g-${i}`);
}

function use(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId };
}

function offered(s: GameState, cardId: string): boolean {
  return legalActions(s).some(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
}

describe("damage interrupts: the first time each turn you would suffer damage (CR 9.9.5a, 9.9.4d)", () => {
  it("Net Shield's prevention is offered while net damage is pending, and prevents 1 for 1 credit", () => {
    let s = corpTurn(fresh());
    installRunner(s, "net-shield", "ns-1");
    s.runner.credits = 3;
    grip(s, 3);
    expect(dealDamage(s, "net", 2, s.corp.identityId)).toBe("pending");
    expect(offered(s, "ns-1")).toBe(true);
    s = must(s, use("ns-1", "net-shield-prevent"));
    expect(s.runner.credits).toBe(2);
    expect(s.pendingDamage?.remaining).toBe(1);
    s = must(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(2);
  });

  it("Net Shield looks only at the first net damage this turn, even when the Runner let it through", () => {
    let s = corpTurn(fresh());
    installRunner(s, "net-shield", "ns-1");
    grip(s, 4);
    expect(dealDamage(s, "net", 1, s.corp.identityId)).toBe("pending");
    s = must(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(3);
    // The second net damage this turn is not the first: Net Shield is not
    // relevant, so no window opens and the damage resolves.
    expect(dealDamage(s, "net", 1, s.corp.identityId)).toBe("applied");
    expect(s.runner.hand).toHaveLength(2);
    expect(s.turn.damageWouldThisTurn?.net).toBe(2);
  });

  it("Muresh Bodysuit looks only at the first meat damage this turn", () => {
    let s = corpTurn(fresh());
    installRunner(s, "plascrete-carapace", "pc-1").powerCounters = 4;
    installRunner(s, "muresh-bodysuit", "mb-1");
    grip(s, 4);
    expect(dealDamage(s, "meat", 1, s.corp.identityId)).toBe("pending");
    s = must(s, use("mb-1", "muresh-bodysuit-prevent"));
    s = must(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(4);
    expect(dealDamage(s, "meat", 1, s.corp.identityId)).toBe("pending");
    // Plascrete Carapace still answers it; Muresh Bodysuit does not.
    expect(offered(s, "pc-1")).toBe(true);
    expect(offered(s, "mb-1")).toBe(false);
  });

  it("damage prevented in full as it became imminent still counts as the first time it would be suffered (CR 9.9.5a)", () => {
    const s = corpTurn(fresh());
    installRunner(s, "net-shield", "ns-1");
    grip(s, 4);
    s.turn.leveragePreventRunnerDamage = true;
    expect(dealDamage(s, "net", 1, s.corp.identityId)).toBe("applied");
    expect(s.runner.hand).toHaveLength(4);
    expect(eventsOf(s)).toContainEqual({
      kind: "prevent_damage",
      damage: "net",
      amount: 1,
      all: true,
      by: null,
    });
    s.turn.leveragePreventRunnerDamage = false;
    // Not the first net damage this turn: Net Shield opens no window.
    expect(dealDamage(s, "net", 1, s.corp.identityId)).toBe("applied");
    expect(s.runner.hand).toHaveLength(3);
  });

  it("Muresh Bodysuit's prevention is mandatory: the Runner cannot accept the first meat damage before it resolves (CR 9.2.9f, 9.6.9b)", () => {
    let s = corpTurn(fresh());
    installRunner(s, "muresh-bodysuit", "mb-1");
    grip(s, 3);
    expect(dealDamage(s, "meat", 2, s.corp.identityId)).toBe("pending");
    expect(legalActions(s)).not.toContainEqual({ type: "accept_damage" });
    expect(applyAction(s, { type: "accept_damage" }).ok).toBe(false);
    s = must(s, use("mb-1", "muresh-bodysuit-prevent"));
    expect(s.pendingDamage?.remaining).toBe(1);
    expect(legalActions(s)).toContainEqual({ type: "accept_damage" });
    s = must(s, { type: "accept_damage" });
    expect(s.runner.hand).toHaveLength(2);
  });

  it("a card installed after the damage window opened has no pending conditional interrupt for it (CR 9.9.4c)", () => {
    const s = corpTurn(fresh());
    installRunner(s, "plascrete-carapace", "pc-1").powerCounters = 4;
    grip(s, 3);
    expect(dealDamage(s, "meat", 1, s.corp.identityId)).toBe("pending");
    installRunner(s, "muresh-bodysuit", "mb-1");
    expect(offered(s, "mb-1")).toBe(false);
  });

  it("No One Home is relevant only to the first tags or net damage this turn", () => {
    let s = corpTurn(fresh());
    installRunner(s, "no-one-home", "noh-1");
    grip(s, 4);
    expect(dealDamage(s, "net", 1, s.corp.identityId)).toBe("pending");
    expect(offered(s, "noh-1")).toBe(true);
    s = must(s, { type: "accept_damage" });
    expect(dealDamage(s, "net", 1, s.corp.identityId)).toBe("applied");
    expect(s.runner.hand).toHaveLength(2);
  });
});

describe("prevention that names the damage's source: Recon Drone (CR 9.9.3a, 1.16.1, 9.1.6a)", () => {
  /** The Runner accessing Shock! in a remote, its net damage pending. */
  function accessingShock(credits: number): GameState {
    let s = runnerTurn(fresh(), credits);
    installRunner(s, "recon-drone", "rd-1");
    installRunner(s, "plascrete-carapace", "pc-1").powerCounters = 4;
    grip(s, 3);
    const shock = installRoot(s, "shock", "sh-1", false);
    s = must(s, { type: "basic_run", serverId: serverOf(s, shock.id) });
    return drive(s, (x) => Boolean(x.pendingDamage));
  }

  it("Recon Drone is offered for damage from the card the Runner is accessing", () => {
    const s = accessingShock(5);
    expect(s.pendingDamage).toMatchObject({ sourceId: "sh-1", type: "net" });
    expect(offered(s, "rd-1")).toBe(true);
  });

  it("Recon Drone's X is chosen before anything is paid, then paid with the trash, and prevents X", () => {
    let s = accessingShock(5);
    s = must(s, use("rd-1", "recon-drone-prevent"));
    // Nothing is paid yet: the cost waits for X (CR 1.16.1).
    expect(s.runner.installed).toContain("rd-1");
    expect(s.runner.credits).toBe(5);
    // X may be more than the damage (CR 9.9.7a); the Runner's credits cap it.
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder([
        "cost-x:0",
        "cost-x:1",
        "cost-x:2",
        "cost-x:3",
        "cost-x:4",
        "cost-x:5",
      ]),
    );
    const r = applyAction(s, { type: "choose_option", optionId: "cost-x:1" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.runner.credits).toBe(4);
    expect(r.state.runner.discardPile).toContain("rd-1");
    expect(r.state.pendingDamage?.remaining).toBe(0);
    expect(r.events).toContainEqual({
      kind: "prevent_damage",
      damage: "net",
      amount: 1,
      all: false,
      by: "rd-1",
    });
  });

  it("Recon Drone is not offered for damage that does not come from a card being accessed", () => {
    const s = corpTurn(fresh());
    installRunner(s, "recon-drone", "rd-1");
    installRunner(s, "plascrete-carapace", "pc-1").powerCounters = 4;
    grip(s, 3);
    expect(dealDamage(s, "meat", 1, s.corp.identityId)).toBe("pending");
    expect(offered(s, "pc-1")).toBe(true);
    expect(offered(s, "rd-1")).toBe(false);
  });
});

describe("Fall Guy prevents another installed resource's trash (CR 1.2.1, 9.9.3a)", () => {
  it("Fall Guy is offered when the Corp would trash another resource", () => {
    const s = corpTurn(fresh());
    installRunner(s, "fall-guy", "fg-1");
    installRunner(s, "liberated-account", "la-1");
    expect(maybeOpenTrashPrevent(s, "la-1", "corp", null)).toBe(true);
    expect(offered(s, "fg-1")).toBe(true);
    const r = applyAction(s, use("fg-1", "fall-guy-prevent"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.runner.installed).toContain("la-1");
    expect(r.events).toContainEqual({
      kind: "prevent_instruction",
      instruction: "trash",
      amount: 1,
      by: "fg-1",
    });
  });

  it("Fall Guy cannot prevent its own trash, nor a program's", () => {
    const s = corpTurn(fresh());
    installRunner(s, "fall-guy", "fg-1");
    installRunner(s, "sacrificial-construct", "sc-1");
    installRunner(s, "corroder", "co-1");
    // Its own trash: no other interrupt applies to a resource here, so the
    // window does not open at all.
    expect(maybeOpenTrashPrevent(s, "fg-1", "corp", null)).toBe(false);
    // A program's trash opens the window for Sacrificial Construct only.
    expect(maybeOpenTrashPrevent(s, "co-1", "corp", null)).toBe(true);
    expect(offered(s, "sc-1")).toBe(true);
    expect(offered(s, "fg-1")).toBe(false);
    expect(applyAction(s, use("fg-1", "fall-guy-prevent")).ok).toBe(false);
  });
});

describe("the damage procedure's events (CR 10.4.1, 10.4.3, 9.9.5)", () => {
  it("suffering damage records the cards it trashed together, and preventing records the prevention", () => {
    let s = corpTurn(fresh());
    installRunner(s, "net-shield", "ns-1");
    grip(s, 3);
    dealDamage(s, "net", 2, s.corp.identityId);
    eventsOf(s);
    const prevented = applyAction(s, use("ns-1", "net-shield-prevent"));
    expect(prevented.ok).toBe(true);
    if (!prevented.ok) return;
    expect(prevented.events).toContainEqual({
      kind: "prevent_damage",
      damage: "net",
      amount: 1,
      all: false,
      by: "ns-1",
    });
    s = prevented.state;
    const accepted = applyAction(s, { type: "accept_damage" });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const suffered = accepted.events.filter((e) => e.kind === "suffer_damage");
    expect(suffered).toHaveLength(1);
    expect(suffered[0]).toMatchObject({
      kind: "suffer_damage",
      damage: "net",
      amount: 1,
      source: s.corp.identityId,
    });
    const trashed = (suffered[0] as { trashed: string[] }).trashed;
    expect(trashed).toHaveLength(1);
    expect(accepted.state.runner.discardPile).toEqual(trashed);
  });
});

describe("flatline from core damage (CR 1.7.2b)", () => {
  it("core damage that lowers maximum hand size below 0 does not flatline the Runner until their discard step", () => {
    let s = corpTurn(fresh());
    grip(s, 6);
    s.runner.coreDamage = 4;
    // Max hand size 5 − 4 = 1; 2 more core damage takes it to −1.
    dealDamage(s, "core", 2, s.corp.identityId, { cannotPrevent: true });
    expect(s.runner.maxHandSize).toBe(-1);
    expect(s.done).toBe(false);
    expect(s.winner).toBeFalsy();
    s = runnerTurn(s);
    s.runner.clicks = 1;
    s = must(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.done);
    expect(s.winner).toBe("corp");
    expect(s.winReason).toBe("flatline");
  });
});

describe("agenda points stolen last turn (CR 10.4.1.ex1)", () => {
  it("on the Corp's turn, 'stolen last turn' is what the Runner stole in the turn that just ended", () => {
    let s = runnerTurn(fresh());
    s.config.stopAfterFirstCycle = false;
    s.turn.agendaPointsStolenThisTurn = 2;
    s.runner.clicks = 1;
    s = must(s, { type: "basic_gain_credit" });
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.activeSide).toBe("corp");
    expect(s.turn.agendaPointsStolenLastTurn).toBe(2);
    expect(s.turn.agendaPointsStolenThisTurn).toBe(0);
    // Punitive Counterstrike does that much meat damage.
    toHand(s, "corp", "punitive-counterstrike", "pc-op");
    grip(s, 4);
    s.corp.credits = 10;
    s = must(s, { type: "play_operation", cardId: "pc-op" });
    s = drive(s, (x) => x.timingKey === "corp.takeAction" || x.done);
    expect(s.runner.hand).toHaveLength(2);
  });
});
