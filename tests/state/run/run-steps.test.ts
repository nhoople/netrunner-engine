/**
 * The run procedure's steps where the area 14 playouts broke (CR audit area
 * 14, known failures): a step paused before it resolved, a move during an
 * encounter, the attacked server ceasing to exist, a breach inside an
 * encounter, and the run action's costs. Each test plays the run through
 * `applyAction` and checks the state or the events the steps record.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  cardsDataPresent,
  checkInvariants,
  createInitialState,
  crDataPresent,
  evalEffect,
  legalActions,
} from "../../../src/index.js";
import {
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { engineIdView } from "../../helpers/seatView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  board,
  card,
  corpInstall,
  rezNow,
  runnerInstall,
  settle,
  toAction,
} from "../../jnet-scenarios/jnet-boards.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
});

/** Apply `action`, keeping the events the step returned. */
function step(s: GameState, action: Action, events: GameEvent[]): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  events.push(...r.events);
  return r.state;
}

/**
 * Pass, decline, continue or access until `done`, rezzing the ice in `rez`
 * when the Corp may. Throws when the run gets stuck or never gets there.
 */
function passUntil(
  s: GameState,
  done: (s: GameState) => boolean,
  events: GameEvent[],
  rez: readonly string[] = [],
): GameState {
  for (let guard = 0; guard < 150; guard++) {
    if (done(s)) return s;
    const legal = legalActions(s);
    const decline = s.pendingChoice?.options.find((o) =>
      /^(decline|no|continue)/i.test(o.id),
    );
    const next: Action | undefined =
      legal.find((a) => a.type === "rez_ice" && rez.includes(a.cardId)) ??
      (decline ? { type: "choose_option", optionId: decline.id } : undefined) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "steal_agenda") ??
      legal.find((a) => a.type === "finish_access");
    if (!next)
      throw new Error(
        `stuck at ${s.timingKey}: ${JSON.stringify(s.pendingChoice?.options.map((o) => o.id))} ${JSON.stringify(legal)}`,
      );
    s = step(s, next, events);
  }
  throw new Error(`not reached (at ${s.timingKey})`);
}

function run(s: GameState, serverId: ServerId, events: GameEvent[]) {
  return step(settle(s), { type: "basic_run", serverId }, events);
}

const encountering = (iceId: string) => (s: GameState) =>
  s.run?.phase === "encounter_ice" && s.run.encounter?.iceId === iceId;

const serverOf = (s: GameState, cardId: string): ServerId =>
  s.cards[cardId]!.zone.split(":")[1]! as ServerId;

const kinds = (events: GameEvent[], kind: GameEvent["kind"]) =>
  events.filter((e) => e.kind === kind);

describe("a step paused as it begins resolves when the game goes on (CR 10.3.6, 6.9.4a)", () => {
  it("a reaction that opens as Doomscroll's encounter ends does not stop the Runner passing it: NBN: Reality Plus's choice, then the Movement Phase", () => {
    let s = board({
      corpId: "NBN: Reality Plus",
      corpHand: ["Doomscroll"],
      corpCredits: 10,
      runnerHand: ["Sure Gamble", "Sure Gamble", "Sure Gamble"],
    });
    s = corpInstall(s, "Doomscroll", "hq");
    const doom = card(s, "Doomscroll").id;
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = run(s, "hq", events);
    s = passUntil(s, (x) => x.pendingChoice?.sourceId === "corp-id", events, [
      doom,
    ]);
    // The checkpoint after the Encounter Ice phase opened the reaction
    // before the Movement Phase resolved its first step.
    s = step(s, { type: "choose_option", optionId: "gain2" }, events);
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.encounter).toBeNull();
    expect(kinds(events, "pass_ice")).toEqual([
      { kind: "pass_ice", ice: doom },
    ]);
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe("Mind Game moves the Runner during its encounter (CR 6.2.8b)", () => {
  /** HQ behind Mind Game, plus a remote with PAD Campaign; `iced` puts Ice Wall on it. */
  function mindGame(iced: boolean, extra: string[] = []) {
    let s = board({
      corpHand: [
        "Mind Game",
        "PAD Campaign",
        ...(iced ? ["Ice Wall"] : []),
        ...extra,
      ],
      corpCredits: 10,
      runnerCredits: 10,
    });
    s = corpInstall(s, "Mind Game", "hq");
    s = corpInstall(s, "PAD Campaign", "new");
    const remote = serverOf(s, card(s, "PAD Campaign").id);
    if (iced) s = corpInstall(s, "Ice Wall", remote);
    for (const title of extra) {
      s = corpInstall(s, title, "new");
      s = rezNow(s, card(s, title).id);
    }
    const mind = card(s, "Mind Game").id;
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = run(s, "hq", events);
    s = passUntil(
      s,
      (x) => legalActions(x).some((a) => a.type === "psi_runner_bid"),
      events,
      [mind],
    );
    s = step(s, { type: "psi_runner_bid", amount: 0 }, events);
    s = step(s, { type: "psi_corp_bid", amount: 1 }, events);
    s = step(s, { type: "choose_option", optionId: `mind:${remote}` }, events);
    return { s, events, remote, mind };
  }

  it("to a server with no ice: the encounter ends, Mind Game is not passed, and the run goes on in the Movement Phase", () => {
    const { s: moved, events, remote, mind } = mindGame(false);
    // The subroutine is still resolving: the Runner may jack out.
    expect(moved.run?.attackedServerId).toBe(remote);
    expect(moved.run?.position).toBeNull();
    expect(checkInvariants(moved)).toEqual([]);
    const s = passUntil(moved, (x) => x.run?.phase === "movement", events);
    expect(s.run?.encounter).toBeNull();
    expect(kinds(events, "pass_ice")).toEqual([]);
    expect(kinds(events, "move_runner")).toContainEqual({
      kind: "move_runner",
      server: remote,
      position: null,
      ice: null,
    });
    // Approached and encountered, never passed.
    expect(
      events.filter(
        (e) =>
          (e.kind === "approach_ice" ||
            e.kind === "encounter_ice" ||
            e.kind === "pass_ice") &&
          e.ice === mind,
      ),
    ).toEqual([
      { kind: "approach_ice", ice: mind },
      { kind: "encounter_ice", ice: mind },
    ]);
  });

  it("the encounter still ends: Chief Slee gets a power counter for Mind Game's unbroken subroutine (CR 6.1.3d)", () => {
    const { s: moved, events } = mindGame(false, ["Chief Slee"]);
    const s = passUntil(moved, (x) => x.run?.phase === "movement", events);
    expect(card(s, "Chief Slee").powerCounters ?? 0).toBe(1);
    expect(kinds(events, "pass_ice")).toEqual([]);
  });

  it("to a server with ice: the Runner approaches its outermost ice next", () => {
    const { s: moved, events, remote } = mindGame(true);
    const wall = card(moved, "Ice Wall").id;
    const s = passUntil(moved, (x) => x.run?.phase === "approach_ice", events);
    expect(s.run?.attackedServerId).toBe(remote);
    expect(s.run?.position).toBe(0);
    expect(kinds(events, "approach_ice").at(-1)).toEqual({
      kind: "approach_ice",
      ice: wall,
    });
    expect(kinds(events, "pass_ice")).toEqual([]);
  });

  it("a move to the outermost position later in the Movement Phase also leads to that ice's approach, not a move inward (Letheia Nisei's or Cell Portal's kind)", () => {
    let s = createInitialState();
    for (const c of Object.values(s.cards))
      if (c.side === "runner") c.rezzed = false;
    putCard(s, "ice-wall", "server:hq:ice", { id: "inner" });
    putCard(s, "ice-wall", "server:hq:ice", { id: "outer", index: 0 });
    s = startRunAt(playToRunnerAction(s), "hq", "movement", 0);
    expect(s.timingKey).toBe("run.passIcePaw");
    const r = evalEffect(
      { state: s, sourceId: s.corp.identityId },
      { op: "do", action: { kind: "move_runner_to_outermost_attacked" } },
    );
    if (!r.ok) throw new Error(r.error);
    const events: GameEvent[] = [];
    s = passUntil(s, (x) => x.run?.phase === "approach_ice", events);
    expect(s.run?.position).toBe(0);
    expect(kinds(events, "approach_ice")).toEqual([
      { kind: "approach_ice", ice: "outer" },
    ]);
  });
});

describe("the attacked remote ceases to exist outside a paid ability window (CR 4.6.8e)", () => {
  it("Vicsek trashes itself, the only card in its remote: the run ends there, neither successful nor unsuccessful", () => {
    let s = board({
      corpHand: ["Vicsek"],
      corpCredits: 10,
      runnerHand: ["Sure Gamble", "Sure Gamble", "Sure Gamble"],
    });
    s = corpInstall(s, "Vicsek", "new");
    const vicsek = card(s, "Vicsek").id;
    const remote = serverOf(s, vicsek);
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = run(s, remote, events);
    s = passUntil(s, (x) => x.run === null, events, [vicsek]);
    expect(s.servers[remote]).toBeUndefined();
    expect(s.cards[vicsek]!.zone).toBe("corp:archives");
    expect(kinds(events, "end_run")).toEqual([
      { kind: "end_run", server: remote, outcome: "neither" },
    ]);
    expect(kinds(events, "pass_ice")).toEqual([]);
  });
});

describe("Bribery's run (CR 6.9.1, 1.16.2)", () => {
  it("the server chosen for the run is kept while the Runner chooses X", () => {
    let s = board({ runnerHand: ["Bribery"], runnerCredits: 5 });
    s = toAction(s, "runner");
    const bribery = card(s, "Bribery").id;
    const events: GameEvent[] = [];
    s = step(
      settle(s),
      { type: "play_event", cardId: bribery, serverId: "rd" },
      events,
    );
    expect(s.pendingChoice?.sourceId).toBe(bribery);
    s = step(s, { type: "choose_option", optionId: "bribery-x:1" }, events);
    expect(kinds(events, "run_server")).toEqual([
      { kind: "run_server", server: "rd", source: bribery },
    ]);
    expect(s.run?.attackedServerId).toBe("rd");
  });
});

describe("Kitsune's breach of HQ happens inside the encounter (CR 7.3.1, 6.9.3)", () => {
  it("the run stays on R&D: after the HQ breach Kitsune is trashed, the Runner passes its position, and the run goes on to R&D", () => {
    let s = board({
      corpHand: ["Kitsune", "Hostile Takeover"],
      corpCredits: 10,
      runnerCredits: 5,
    });
    s = corpInstall(s, "Kitsune", "rd");
    const kitsune = card(s, "Kitsune").id;
    const takeover = card(s, "Hostile Takeover").id;
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = run(s, "rd", events);
    s = passUntil(s, (x) => x.pendingChoice?.sourceId === kitsune, events, [
      kitsune,
    ]);
    s = step(
      s,
      { type: "choose_option", optionId: `kitsune:${takeover}` },
      events,
    );
    expect(checkInvariants(s)).toEqual([]);
    // The Corp's choice stays hidden in HQ until the Runner accesses it
    // (CR 10.2.2a): until then the Runner's view does not name it.
    let waiting = 0;
    const named: string[] = [];
    s = passUntil(
      s,
      (x) => {
        if (x.run?.accessingCardId === takeover) return true;
        if (x.run?.firstHqAccessCardId === takeover) {
          waiting++;
          if (JSON.stringify(engineIdView(x, "runner")).includes(takeover))
            named.push(x.timingKey);
        }
        return false;
      },
      events,
    );
    expect(waiting).toBeGreaterThan(0);
    expect(named).toEqual([]);
    s = passUntil(s, (x) => x.run === null, events);
    expect(s.runner.scoreArea).toContain(takeover);
    expect(s.cards[kitsune]!.zone).toBe("corp:archives");
    expect(kinds(events, "breach_server")).toEqual([
      { kind: "breach_server", server: "hq" },
      { kind: "breach_server", server: "rd" },
    ]);
    expect(kinds(events, "end_run")).toEqual([
      { kind: "end_run", server: "rd", outcome: "successful" },
    ]);
  });
});

describe("AirbladeX prevents a when-encountered ability in the encounter's window (CR 9.2.8f)", () => {
  it("the action the legal actions offer is the one the engine takes, and the ability does not resolve", () => {
    let s = board({
      corpHand: ["Tollbooth"],
      corpCredits: 20,
      runnerHand: ["AirbladeX (JSRF Ed.)"],
      runnerCredits: 10,
    });
    s = corpInstall(s, "Tollbooth", "hq");
    const toll = card(s, "Tollbooth").id;
    s = toAction(s, "runner");
    s = runnerInstall(s, "AirbladeX (JSRF Ed.)");
    const airblade = card(s, "AirbladeX (JSRF Ed.)").id;
    const events: GameEvent[] = [];
    s = run(s, "hq", events);
    s = passUntil(s, encountering(toll), events, [toll]);
    const use = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === airblade &&
        a.abilityId === "airblade-prevent-encounter",
    );
    expect(use).toBeDefined();
    const credits = s.runner.credits;
    s = step(s, use!, events);
    expect(s.run?.encounter?.onEncounterPrevented).toBe(true);
    s = passUntil(s, (x) => x.run?.phase !== "encounter_ice", events);
    // Tollbooth's "pay 3 credits" did not resolve.
    expect(s.runner.credits).toBe(credits);
  });
});

describe("the run action's additional costs (CR 1.16.10, 6.3.2b)", () => {
  it("with Service Outage active, the Runner with no credits is not offered the basic run action", () => {
    let s = board({
      corpHand: ["Service Outage"],
      corpCredits: 10,
      runnerCredits: 0,
    });
    const outage = card(s, "Service Outage").id;
    s = step(settle(s), { type: "play_operation", cardId: outage }, []);
    s = toAction(s, "runner");
    s = settle(s);
    expect(s.runner.credits).toBe(0);
    const legal = legalActions(s);
    expect(legal.some((a) => a.type === "basic_run")).toBe(false);
    for (const serverId of ["hq", "rd", "archives"] as const) {
      expect(applyAction(s, { type: "basic_run", serverId }).ok).toBe(false);
    }
  });
});
