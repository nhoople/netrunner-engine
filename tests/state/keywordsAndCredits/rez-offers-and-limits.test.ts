/**
 * What the Corp is offered to rez, and at what price, when a card's effect
 * rezzes: with a discount only the ice the Corp can pay for (CR 1.16.1), and
 * "ignoring all costs" whatever the Corp has, the additional costs included
 * (CR 1.16.5c).
 *
 * Set directly: credits, and the cards already on the table, since how they
 * got there is not what these tests are about.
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
import type { Action, GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { beginExpose } from "../../../src/state/visibility/expose.js";
import { nameCardInRun } from "../../../src/state/visibility/runCardNames.js";
import { newRemote, putCard, startRunAt } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Corp's action, with `credits` and one remote server. */
function corpTurn(credits: number): GameState {
  const s = createInitialState();
  newRemote(s, "remote-1");
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = credits;
  s.priorityStack = [];
  return s;
}

function card(
  s: GameState,
  defId: string,
  id: string,
  zone: ZoneId,
  rezzed = false,
) {
  const c = putCard(s, defId, zone, { id });
  c.rezzed = rezzed;
  c.faceup = rezzed;
  return c;
}

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

const choose = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });

const ids = (s: GameState) => (s.pendingChoice?.options ?? []).map((o) => o.id);

describe("Quarantine System lowers each rez cost by 2 for each agenda point (CR 1.16.2b)", () => {
  it("offers the ice the discount makes affordable and not the ice still too dear (CR 1.16.1)", () => {
    const s = corpTurn(1);
    card(s, "quarantine-system", "qs-1", "server:remote-1:root", true);
    card(s, "enigma", "enigma", "server:hq:ice"); // rez 3, now 1
    card(s, "archer", "archer", "server:rd:ice"); // rez 4, now 2, and a forfeit
    card(s, "tollbooth", "tollbooth", "server:archives:ice"); // rez 8, now 6
    s.lastForfeitedPrintedAgendaPoints = 1;
    runKind(s, "qs-1", "rez_up_to_3_ice_discount");
    expect(ids(s)).toEqual(["rez:enigma", "done"]);
    const after = choose(s, "rez:enigma");
    expect(after.cards["enigma"]!.rezzed).toBe(true);
    expect(after.corp.credits).toBe(0);
  });
});

describe("rezzed ignoring all costs, the additional cost included (CR 1.16.5c)", () => {
  /** An ice with a forfeit as an additional cost, an agenda to forfeit, and no credits. */
  function withAgenda(ice: string, zone: ZoneId): GameState {
    const s = corpTurn(0);
    card(s, ice, "ice", zone);
    card(s, "hostile-takeover", "agenda", "corp:score", true);
    return s;
  }

  function expectFree(s: GameState): void {
    expect(s.cards["ice"]!.rezzed).toBe(true);
    expect(s.corp.scoreArea).toEqual(["agenda"]);
    expect(s.corp.credits).toBe(0);
  }

  it("Unleash rezzes Archer: nothing is spent or forfeited", () => {
    const s = withAgenda("archer", "server:hq:ice");
    card(s, "unleash", "unleash", "corp:play-area", true);
    runKind(s, "unleash", "rez_may_resolve_sub");
    expectFree(choose(s, "unleash-rez:ice"));
  });

  it("Bioroid Efficiency Research rezzes Enforcer 1.0: nothing is spent or forfeited", () => {
    const s = withAgenda("enforcer-1-0", "server:hq:ice");
    card(s, "bioroid-efficiency-research", "ber", "corp:play-area", true);
    runKind(s, "ber", "rez_bioroid_and_host");
    expectFree(choose(s, "ber:ice"));
  });

  it("Sensor Net Activation rezzes Enforcer 1.0: nothing is spent or forfeited", () => {
    const s = withAgenda("enforcer-1-0", "server:hq:ice");
    card(s, "sensor-net-activation", "sna", "corp:play-area", true);
    runKind(s, "sna", "rez_sensor_net_bioroid_ignoring_costs_derez_turn_end");
    expectFree(choose(s, "sensor-net:ice"));
  });
});

describe("rezzing the ice that protects the attacked server, ignoring all costs", () => {
  const KIND = "rez_up_to_ice_protecting_attacked_ignore_costs";

  function attacked(...ice: [string, string, ZoneId][]): GameState {
    const s = corpTurn(0);
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    card(s, "ice-wall", "source", "server:archives:ice", true);
    for (const [defId, id, zone] of ice) card(s, defId, id, zone);
    const run = startRunAt(s, "hq", "approach_ice", 0);
    run.corp.credits = 0;
    return run;
  }

  it("offers each unrezzed ice there, at 0 credits, and none on another server (CR 1.16.5c)", () => {
    const s = attacked(
      ["enigma", "enigma", "server:hq:ice"],
      ["archer", "archer", "server:hq:ice"],
      ["wall-of-static", "other", "server:rd:ice"],
    );
    runKind(s, "source", KIND, { maxIce: 2 });
    expect(ids(s)).toEqual([
      "done-rez-protecting",
      ...s.servers["hq"]!.ice.map((id) => `rez-protecting:${id}`),
    ]);
    expect(s.servers["hq"]!.ice.length).toBe(2);
  });

  it("asks nothing when every ice there is rezzed", () => {
    const s = attacked(["enigma", "enigma", "server:hq:ice"]);
    s.cards["enigma"]!.rezzed = true;
    s.cards["enigma"]!.faceup = true;
    runKind(s, "source", KIND, { maxIce: 2 });
    expect(s.pendingChoice ?? null).toBeNull();
  });
});

describe("the ice protecting the attacked server, when that server is gone (CR 4.6.8e)", () => {
  it("offers nothing", () => {
    // The last card in the remote is trashed in a paid ability window, so the
    // remote ceases to exist before the run against it ends.
    const s = corpTurn(0);
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    card(s, "ice-wall", "source", "server:archives:ice", true);
    card(s, "pad-campaign", "pad", "server:remote-1:root");
    const run = startRunAt(s, "remote-1", "movement", null);
    delete run.servers["remote-1"];
    runKind(run, "source", "rez_up_to_ice_protecting_attacked_ignore_costs", {
      maxIce: 2,
    });
    expect(run.pendingChoice ?? null).toBeNull();
  });
});

describe("the question about an additional rez cost names the card that rezzes (CR 1.16.4b)", () => {
  function twoWays(): GameState {
    const s = corpTurn(10);
    card(s, "archer", "archer", "server:hq:ice");
    card(s, "hostile-takeover", "a1", "corp:score", true);
    card(s, "hostile-takeover", "a2", "corp:score", true);
    return s;
  }

  it("Forged Activation Orders is named when its order to rez asks which agenda to forfeit", () => {
    const s = twoWays();
    card(s, "forged-activation-orders", "fao", "runner:play-area", false);
    s.cards["fao"]!.faceup = true;
    runKind(s, "fao", "offer_forged_activation_orders_rez", {
      cardId: "archer",
    });
    const asked = choose(s, "fao-rez");
    expect(asked.pendingChoice?.sourceId).toBe("fao");
    expect(
      ids(asked).filter((id) => id.startsWith("rez-additional:")),
    ).toHaveLength(2);
  });
});

describe("a card that would be exposed, rezzed first (CR 8.1.2b)", () => {
  it("the question about which agenda to forfeit names the exposing card (CR 1.16.4b)", () => {
    const s = corpTurn(10);
    card(s, "archer", "archer", "server:hq:ice");
    card(s, "hostile-takeover", "a1", "corp:score", true);
    card(s, "hostile-takeover", "a2", "corp:score", true);
    card(s, "gpi-net-tap", "tap", "runner:installed");
    runKind(s, "tap", "rez_for_expose_interrupt", { cardId: "archer" });
    expect(s.pendingChoice?.sourceId).toBe("tap");
    expect(
      ids(s).filter((id) => id.startsWith("rez-additional:")),
    ).toHaveLength(2);
  });
});

describe("Cyber Threat names itself when its rez asks which agenda to forfeit (CR 1.16.4b)", () => {
  it("rezzing Archer with two scored agendas", () => {
    const s = corpTurn(10);
    card(s, "archer", "archer", "server:hq:ice");
    card(s, "hostile-takeover", "a1", "corp:score", true);
    card(s, "hostile-takeover", "a2", "corp:score", true);
    card(s, "cyber-threat", "threat", "runner:play-area");
    s.cards["threat"]!.faceup = true;
    runKind(s, "threat", "cyber_threat");
    const asked = choose(choose(s, "cyber:hq"), "rez:archer");
    expect(asked.pendingChoice?.sourceId).toBe("threat");
    expect(
      ids(asked).filter((id) => id.startsWith("rez-additional:")),
    ).toHaveLength(2);
  });
});

describe("Window of Opportunity: the ice it derezzed may be rezzed ignoring all costs when the run ends (CR 1.16.5c)", () => {
  function runEnding(defId: string): GameState {
    const s = corpTurn(0);
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    card(s, defId, "ice", "server:hq:ice");
    card(s, "window-of-opportunity", "window", "runner:play-area");
    s.cards["window"]!.faceup = true;
    const run = startRunAt(s, "hq", "approach_ice", 0);
    run.corp.credits = 0;
    nameCardInRun(run.run!, "eventDerezzedIceId", "ice");
    return run;
  }
  const KIND = "may_rez_event_derezzed_ice_ignore_costs";

  it("is offered with no credits, and takes none", () => {
    const s = runEnding("archer");
    runKind(s, "window", KIND);
    expect(ids(s)).toEqual(["decline-window-rez", "window-rez:ice"]);
    const rezzed = choose(s, "window-rez:ice");
    expect(rezzed.cards["ice"]!.rezzed).toBe(true);
    expect(rezzed.corp.credits).toBe(0);
  });

  it("is not offered once that ice is rezzed", () => {
    const s = runEnding("enigma");
    s.cards["ice"]!.rezzed = true;
    s.cards["ice"]!.faceup = true;
    runKind(s, "window", KIND);
    expect(s.pendingChoice ?? null).toBeNull();
  });
});

describe("Zaibatsu Loyalty may be rezzed when a card would be exposed (CR 9.9.1)", () => {
  function exposing(change: (s: GameState) => void = () => {}): GameState {
    const s = corpTurn(0);
    card(s, "zaibatsu-loyalty", "zaibatsu", "server:remote-1:root");
    card(s, "pad-campaign", "pad", "server:remote-1:root");
    s.corp.credits = 5;
    change(s);
    beginExpose(s, "pad");
    return s;
  }

  it("the Corp is offered it, and not the other facedown card", () => {
    expect(exposing().pendingExpose?.offeredRezIds).toEqual(["zaibatsu"]);
  });

  it("not when it is rezzed already", () => {
    const s = exposing((x) => {
      x.cards["zaibatsu"]!.rezzed = true;
      x.cards["zaibatsu"]!.faceup = true;
    });
    expect(s.pendingExpose?.offeredRezIds ?? []).toEqual([]);
  });
});

describe("Amazon Industrial Zone's rez is offered at its lowered cost (CR 1.16.1)", () => {
  /** Install Tollbooth in front of the zone with `credits` left after the install. */
  function installed(credits: number): GameState {
    const s = corpTurn(credits);
    card(s, "amazon-industrial-zone", "zone", "server:remote-1:root", true);
    card(s, "tollbooth", "ice", "corp:hq");
    return step(s, {
      type: "basic_install",
      cardId: "ice",
      destination: { kind: "protect", serverId: "remote-1" },
    });
  }

  it("Tollbooth (rez cost 8) can be rezzed with 5 credits", () => {
    const s = installed(5);
    expect(ids(s)).toEqual(["aiz-rez:ice", "decline"]);
    const rezzed = choose(s, "aiz-rez:ice");
    expect(rezzed.cards["ice"]!.rezzed).toBe(true);
    expect(rezzed.corp.credits).toBe(0);
  });

  it("and not with 4", () => {
    expect(ids(installed(4))).toEqual(["decline"]);
  });
});
