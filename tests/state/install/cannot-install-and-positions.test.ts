/**
 * Area 5, slice 5d: "cannot install" reaches every install, and the cards
 * that say where an ice goes put it there through the Corp install
 * procedure (CR 8.5.16).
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
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.5");
});

function must(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`${state.timingKey}: ${result.error}`);
  return result.state;
}

const choose = (s: GameState, optionId: string): GameState =>
  must(s, { type: "choose_option", optionId });
const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

function runKind(s: GameState, sourceId: string, kind: string, extra = {}) {
  const r = evalEffect(
    { state: s, sourceId },
    fx.do({ kind, ...extra } as never),
  );
  if (!r.ok) throw new Error(`${kind}: ${r.error}`);
}

/** A card put in a zone, rezzed and faceup when `rezzed`. */
function card(
  s: GameState,
  defId: string,
  id: string,
  zone: ZoneId,
  rezzed = false,
) {
  const server = /^server:([^:]+):/.exec(zone)?.[1] as ServerId | undefined;
  if (server && !s.servers[server]) newRemote(s, server);
  const c = putCard(s, defId, zone, { id });
  c.rezzed = rezzed;
  c.faceup = rezzed;
  return c;
}

/**
 * The engine's default board (HQ starts empty), with its one known defect
 * undone: it marks Marjanah in the grip rezzed, which no Runner card can be
 * (CR 8.1.4f; area 16, RUNNER_CARD_REZZED).
 */
function fresh(): GameState {
  const s = createInitialState();
  for (const c of Object.values(s.cards)) {
    if (c.side === "runner") c.rezzed = false;
  }
  return s;
}

/** The Corp's turn, nothing in HQ. */
function corpTurn(): GameState {
  const s = fresh();
  s.activeSide = "corp";
  s.timingKey = "corp.takeAction";
  s.corp.clicks = 3;
  s.corp.credits = 5;
  s.priorityStack = [];
  return s;
}

describe("a card's 'cannot install' stops every install (CR 1.2.2)", () => {
  it("Signal Jamming: until the run ends a Corp ability installs nothing", () => {
    let s = playToRunnerAction(fresh());
    card(s, "bloom", "bloom-1", "server:hq:ice", true);
    card(s, "ice-wall", "wall-1", "corp:hq");
    s = startRunAt(s, "hq", "encounter_ice", 0);
    card(s, "signal-jamming", "sj-1", "corp:play-area");
    runKind(s, "sj-1", "forbid_installs_until_run_end");

    runKind(
      s,
      "bloom-1",
      "may_install_ice_from_hq_inward_of_source_ignore_costs",
    );
    // Nothing is offered, and the ice stays in HQ.
    expect(
      s.pendingChoice?.options.some((o) => o.id.includes("wall-1")),
    ).toBeFalsy();
    expect(s.cards["wall-1"]?.zone).toBe("corp:hq");
    expect(s.servers.hq.ice).toEqual(["bloom-1"]);
  });

  it("Signal Jamming: until the run ends a Runner ability installs nothing", () => {
    let s = playToRunnerAction(fresh());
    card(s, "patchwork", "pw-1", "runner:installed");
    card(s, "imp", "imp-1", "runner:stack");
    s = startRunAt(s, "hq", "movement", null);
    card(s, "signal-jamming", "sj-1", "corp:play-area");
    runKind(s, "sj-1", "forbid_installs_until_run_end");

    runKind(s, "pw-1", "search_stack_program_install");
    expect(s.cards["imp-1"]?.zone).toBe("runner:stack");
    expect(s.runner.installed).not.toContain("imp-1");
  });

  it("Jua: the Runner's install action is not offered for the rest of the turn", () => {
    let s = playToRunnerAction(fresh());
    card(s, "corroder", "cor-1", "runner:grip");
    s.runner.credits = 10;
    const installs = (st: GameState) =>
      legalActions(st).filter(
        (a) => a.type === "basic_install" && a.cardId === "cor-1",
      );
    expect(installs(s)).not.toHaveLength(0);

    card(s, "jua", "jua-1", "server:hq:ice", true);
    runKind(s, "jua-1", "forbid_install_remainder_of_turn");
    expect(installs(s)).toHaveLength(0);
    const tried = applyAction(s, {
      type: "basic_install",
      cardId: "cor-1",
      destination: { kind: "installed" },
    });
    expect(tried.ok).toBe(false);
    s = structuredClone(s);
    expect(s.cards["cor-1"]?.zone).toBe("runner:grip");
  });
});

describe("cards that say where the ice goes (CR 8.5.2d)", () => {
  it("Timely Public Release: the Corp picks any position, here the middle", () => {
    const s = corpTurn();
    card(s, "ice-wall", "outer", "server:hq:ice", true);
    card(s, "ice-wall", "inner", "server:hq:ice", true);
    card(s, "enigma", "new-1", "corp:hq");
    card(s, "timely-public-release", "tpr-1", "corp:score");

    runKind(s, "tpr-1", "install_ice_hq_or_archives_any_position_ignore_costs");
    // One ice in HQ is still asked for (CR 10.2.2a).
    let t = choose(s, "choose-card:new-1");
    t = choose(t, "install-dest:hq");
    // 2 ice, so 3 positions, from the outermost (CR 8.5.2d).
    expect(optionIds(t)).toEqual([
      "install-pos:0",
      "install-pos:1",
      "install-pos:2",
    ]);
    t = choose(t, "install-pos:1");
    expect(t.servers.hq.ice).toEqual(["outer", "new-1", "inner"]);
    // "Ignoring all costs": 2 ice already protecting would cost 2.
    expect(t.corp.credits).toBe(5);
  });

  it("Bloom: the new ice goes directly inward from Bloom, not outermost", () => {
    let s = playToRunnerAction(fresh());
    // The outer Ice Wall is unrezzed, so the Runner passes it (CR 6.9.2c).
    card(s, "ice-wall", "outer", "server:hq:ice");
    card(s, "bloom", "bloom-1", "server:hq:ice", true);
    card(s, "ice-wall", "inner", "server:hq:ice", true);
    card(s, "enigma", "new-1", "corp:hq");
    s = startRunAt(s, "hq", "encounter_ice", 1);
    const credits = s.corp.credits;

    runKind(
      s,
      "bloom-1",
      "may_install_ice_from_hq_inward_of_source_ignore_costs",
    );
    let t = s;
    if (t.pendingChoice) t = choose(t, "choose-card:new-1");
    if (t.pendingChoice) t = choose(t, "install-dest:hq");
    expect(t.servers.hq.ice).toEqual(["outer", "bloom-1", "new-1", "inner"]);
    expect(t.cards["new-1"]?.rezzed).toBe(false);
    expect(t.corp.credits).toBe(credits);
  });

  it("Mti Mwekundu: the ice goes innermost and the Runner approaches it", () => {
    let s = playToRunnerAction(fresh());
    // Unrezzed, so the Runner passes it on the way in (CR 6.9.2c).
    card(s, "ice-wall", "outer", "server:hq:ice");
    card(s, "enigma", "new-1", "corp:hq");
    s = startRunAt(s, "hq", "movement", null);

    runKind(s, s.corp.identityId, "install_mti_ice_innermost_from_hq");
    let t = s;
    if (optionIds(t).includes("choose-card:new-1")) {
      t = choose(t, "choose-card:new-1");
    }
    if (t.pendingChoice) t = choose(t, "install-dest:hq");
    expect(t.servers.hq.ice).toEqual(["outer", "new-1"]);
    expect(t.run?.position).toBe(1);
    expect(t.cards["new-1"]?.rezzed).toBe(false);
  });

  it("Fast Break: every card goes in one remote, which the first install names", () => {
    const s = corpTurn();
    card(s, "pad-campaign", "pad-1", "server:remote-1:root", true);
    card(s, "pad-campaign", "pad-2", "corp:hq");
    card(s, "ice-wall", "wall-1", "corp:hq");
    card(s, "hostile-takeover", "ht-1", "runner:score");
    card(s, "fast-break", "fb-1", "corp:play-area");
    s.corp.credits = 20;

    runKind(s, "fb-1", "install_corp_card", {
      from: ["hq"],
      count: 2,
      serverKind: "remote",
      oneServer: true,
    });
    let t = choose(s, "choose-card:wall-1");
    t = choose(t, "install-dest:remote-1");
    // The second card can only go to remote-1 (or not be installed).
    // remote-1 is the only place left for it. That is still asked while
    // the card is hidden (CR 10.2.2a), and the asset already there is
    // trashed (CR 8.5.6a).
    t = choose(t, "choose-card:pad-2");
    // For a hidden asset, the root is offered only as "choose what to
    // trash there first", and the asset there is a card it must pick
    // (CR 8.5.6a, 10.2.2a).
    expect(t.pendingChoice?.options.map((o) => o.id)).toEqual([
      "install-dest-trash:remote-1",
    ]);
    t = choose(t, "install-dest-trash:remote-1");
    expect(t.pendingChoice?.options.map((o) => o.id)).toEqual([
      "choose-card:pad-1",
    ]);
    t = choose(t, "choose-card:pad-1");
    expect(t.pendingChoice ?? null).toBeNull();
    expect(t.servers["remote-1"]?.ice).toEqual(["wall-1"]);
    expect(t.servers["remote-1"]?.root).toEqual(["pad-2"]);
    expect(t.cards["pad-1"]?.zone).toBe("corp:archives");
    expect(Object.keys(t.servers)).toEqual([
      "hq",
      "rd",
      "archives",
      "remote-1",
    ]);
  });
});
