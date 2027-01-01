/**
 * Comprehensive Rules examples from chapter 6.
 * Each test plays that example's board.
 */
import { setLink } from "../helpers/setup.js";
import { setZone } from "../helpers/setup.js";
import { playRunToEnd, putCard } from "../helpers/setup.js";
import type { ZoneId } from "../../src/state/types/shared.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  autoWalk,
  cardsDataPresent,
  createInitialState,
  createPendingAbilityInstance,
  crDataPresent,
  enterStep,
  evalEffect,
  instantiateCard,
  ensurePriorityWindow,
  fx,
  legalActions,
} from "../../src/index.js";
import type { Action } from "../../src/state/types/actions.js";
import type { GameState } from "../../src/state/types/game.js";
import type { ServerId } from "../../src/state/types/servers.js";
import { STEPS } from "../../src/timing/graph.js";
import { passIdle } from "../../src/demo/passIdle.js";
import { takeEvents } from "../../src/state/events.js";
import type { GameEvent } from "../../src/state/types/events.js";
import { anyOrder } from "../helpers/choices.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The events each test's actions and walks returned, in order. */
let events: GameEvent[] = [];
beforeEach(() => {
  events = [];
});

/** Keep the events a direct walk of the timing machine recorded on `s`. */
function walked(s: GameState): GameState {
  events.push(...takeEvents(s));
  return s;
}

/** The kept events of one kind. */
function seen<K extends GameEvent["kind"]>(
  kind: K,
): Extract<GameEvent, { kind: K }>[] {
  return events.filter(
    (e): e is Extract<GameEvent, { kind: K }> => e.kind === kind,
  );
}

/** Keep the events of a pass `passIdle` made. */
function keep(result: { events: GameEvent[] }): void {
  events.push(...result.events);
}

function must(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok)
    throw new Error(`${result.error} ${JSON.stringify(result.cites)}`);
  events.push(...result.events);
  return passIdle(result.state, keep);
}

function formicaryCard(id: string, zone: ZoneId) {
  return {
    id,
    defId: "formicary-fixture",
    title: "Formicary",
    type: "ice" as const,
    side: "corp" as const,
    zone,
    faceup: false,
    rezzed: false,
    installCost: 2,
    rezCost: 5,
    strength: 2,
    subtypes: ["sentry"],
    subroutines: [
      {
        id: "formicary-etr",
        text: "End the run.",
        effect: fx.do({ kind: "end_the_run" as const }),
      },
    ],
    paidAbilities: [
      {
        id: "formicary-approach",
        label: "Rez (−2), move innermost, encounter",
        clickCost: 0,
        creditCost: 0,
        windows: ["other_priority_window" as const],
        effect: fx.formicaryRezMoveInnermost(2),
      },
    ],
  };
}

/** Runner turn, empty archives, optional rezzed upgrade on a central. */
function runnerReadyWithUpgrade(
  defId: "crisium-grid" | "flagship",
  serverId: ServerId,
): GameState {
  let s = createInitialState();
  s = structuredClone(s);
  const up = instantiateCard(defId, "up-1", `server:${serverId}:root`);
  up.rezzed = true;
  up.faceup = true;
  s.cards["up-1"] = up;
  s.servers[serverId]!.root = ["up-1"];
  s.servers[serverId]!.ice = [];
  s.servers.archives.ice = [];
  s.activeSide = "runner";
  s.timingKey = "runner.takeAction";
  s.runner.clicks = 4;
  return s;
}

function runnerTurn(state: GameState, clicks = 4, credits = 5): GameState {
  state.activeSide = "runner";
  state.timingKey = "runner.takeAction";
  state.runner.clicks = clicks;
  state.runner.credits = credits;
  return state;
}

/** Pass open windows until pred, a choice, or a psi game. */
function passUntil(
  state: GameState,
  pred: (s: GameState) => boolean,
  max = 24,
): GameState {
  let s = state;
  for (let i = 0; i < max && !pred(s); i++) {
    if (s.pendingChoice || s.psi) break;
    const before = s.timingKey;
    const result = applyAction(s, { type: "pass_window" });
    if (!result.ok) break;
    events.push(...result.events);
    s = passIdle(result.state, keep);
    if (s.timingKey === before && !s.pendingChoice && !s.psi) break;
  }
  return s;
}

function remote(
  state: GameState,
  id: string,
  ice: string[] = [],
  root: string[] = [],
) {
  const serverId = id as ServerId;
  state.servers[serverId] = { id: serverId, kind: "remote", ice, root };
  return serverId;
}

/** The Runner is approaching `iceId` in the current run. */
const approached = (s: GameState, iceId: string): boolean =>
  s.run?.phase === "approach_ice" &&
  s.run.position !== null &&
  s.servers[s.run.attackedServerId]?.ice[s.run.position] === iceId;

describe("CR examples, chapter 6", () => {
  it("redirects a successful Archives run to HQ without approaching HQ ice (CR 6.1.2d.ex1)", () => {
    let s = createInitialState();
    const sneak = instantiateCard("sneakdoor-beta", "sd-1", "runner:installed");
    s.cards["sd-1"] = sneak;
    setZone(s, "runner:installed", ["sd-1"]);
    const wall = instantiateCard("ice-wall", "hq-ice", "server:hq:ice");
    wall.rezzed = true;
    wall.faceup = true;
    s.cards["hq-ice"] = wall;
    s.servers.hq.ice = ["hq-ice"];
    runnerTurn(s, 1, 5);

    s = must(s, {
      type: "use_paid_ability",
      cardId: "sd-1",
      abilityId: "sneakdoor-run",
      serverId: "archives",
    });
    s = passUntil(
      s,
      (st) => st.run === null || st.run.attackedServerId === "hq",
    );
    expect(seen("set_attacked_server")).toEqual([
      { kind: "set_attacked_server", server: "hq" },
    ]);
    expect(
      events.filter(
        (e) =>
          (e.kind === "approach_ice" || e.kind === "encounter_ice") &&
          e.ice === "hq-ice",
      ),
    ).toEqual([]);
    expect(s.servers.hq.ice).toEqual(["hq-ice"]);
    expect(s.cards["hq-ice"]?.rezzed).toBe(true);
  });

  it("does not offer Inversificator when Mirāju replaces the pass (CR 6.1.3e.ex1)", () => {
    const s = createInitialState();
    const ice = instantiateCard("miraju", "mir-1", "server:archives:ice");
    ice.rezzed = true;
    ice.faceup = true;
    const breaker = instantiateCard(
      "inversificator",
      "inv-1",
      "runner:installed",
    );
    s.cards["mir-1"] = ice;
    s.cards["inv-1"] = breaker;
    setZone(s, "runner:installed", ["inv-1"]);
    s.servers.archives.ice = ["mir-1"];
    s.run = {
      attackedServerId: "archives",
      phase: "movement",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: {
        iceId: "mir-1",
        broken: [true],
        fullyBrokenByRunner: true,
      },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
      passedIceIds: [],
    };
    enterStep(s, "run.movement");
    autoWalk(s);
    expect(
      anyOrder(s.pendingChoice?.options.map((option) => option.id)),
    ).toEqual(anyOrder(["jack-out", "continue"]));
    expect(s.turn.inversificatorSwapUsedThisTurn).toBeFalsy();
    const continued = must(s, { type: "choose_option", optionId: "continue" });
    expect(continued.run?.passedIceIds ?? []).not.toContain("mir-1");

    continued.run!.encounter = { iceId: "mir-1", broken: [false] };
    continued.run!.position = 0;
    continued.run!.attackedServerId = "archives";
    continued.run!.passReplacedByEncounterEnd = false;
    continued.pendingChoice = null;
    STEPS["run.movement"].onResolve?.(continued);
    expect(continued.run?.passedIceIds ?? []).toContain("mir-1");
    expect(continued.turn.inversificatorSwapUsedThisTurn).toBeFalsy();
  });

  it("ends a Loot Box encounter that is not part of a run before the second subroutine (CR 6.1.4b.ex1)", () => {
    const s = createInitialState();
    const ice = instantiateCard("loot-box", "loot-1", "server:hq:ice");
    ice.rezzed = true;
    ice.faceup = true;
    s.cards["loot-1"] = ice;
    s.servers.hq.ice = ["loot-1"];
    s.runner.credits = 0;
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: {
        iceId: "loot-1",
        broken: [false, false],
      },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
      encounterOutsideRun: true,
    };
    const deckBefore = [...s.corp.deck];
    expect(deckBefore.length).toBeGreaterThan(1);
    enterStep(s, "run.resolveSub");
    autoWalk(s);
    // The first subroutine resolved; the encounter ended before the second
    // revealed or moved any card (CR 6.1.4b).
    expect(s.run?.encounter ?? null).toBeNull();
    expect(s.corp.deck).toEqual(deckBefore);
  });

  it("gains 1 credit from Lycian's last subroutine when no run exists (CR 6.1.4c.ex1)", () => {
    const s = createInitialState();
    const ice = instantiateCard(
      "lycian-multi-munition",
      "ly-1",
      "server:hq:ice",
    );
    ice.rezzed = true;
    ice.faceup = true;
    s.cards["ly-1"] = ice;
    // The Corp chose barrier when it rezzed Lycian: the card's own rez
    // choice gives it the subtype while it stays rezzed.
    const gained = evalEffect(
      { state: s, sourceId: "ly-1" },
      fx.do({ kind: "gain_lycian_subtype", subtype: "barrier", remaining: [] }),
    );
    expect(gained.ok).toBe(true);
    expect(ice.subtypes).toContain("barrier");
    s.corp.credits = 5;
    const sub = ice.subroutines?.find(
      (routine) => routine.id === "lycian-barrier",
    );
    if (!sub?.effect) throw new Error("Lycian barrier subroutine missing");
    const resolved = evalEffect({ state: s, sourceId: "ly-1" }, sub.effect);
    expect(resolved.ok).toBe(true);
    expect(s.corp.credits).toBe(6);
    expect(s.run).toBeNull();
  });

  it("moves Rook only to ice in the same position counted from the innermost (CR 6.2.3.ex1)", () => {
    const s = createInitialState();
    const outer = instantiateCard("ice-wall", "out-1", "server:remote-1:ice");
    const inner = instantiateCard("ice-wall", "in-1", "server:remote-1:ice");
    inner.title = "Inner Wall";
    const alone = instantiateCard("ice-wall", "one-1", "server:hq:ice");
    alone.title = "Only Ice";
    const otherOuter = instantiateCard(
      "ice-wall",
      "out-2",
      "server:remote-2:ice",
    );
    otherOuter.title = "Other Outer";
    const otherInner = instantiateCard(
      "ice-wall",
      "in-2",
      "server:remote-2:ice",
    );
    const rook = instantiateCard("rook", "rook-1", "runner:installed");
    rook.hostId = "out-1";
    outer.hostedCardIds = ["rook-1"];
    s.cards["out-1"] = outer;
    s.cards["in-1"] = inner;
    s.cards["one-1"] = alone;
    s.cards["out-2"] = otherOuter;
    s.cards["in-2"] = otherInner;
    s.cards["rook-1"] = rook;
    setZone(s, "runner:installed", ["rook-1"]);
    remote(s, "remote-1", ["out-1", "in-1"]);
    remote(s, "remote-2", ["out-2", "in-2"]);
    s.servers.hq.ice = ["one-1"];
    runnerTurn(s, 1, 5);
    let moved = must(s, {
      type: "use_paid_ability",
      cardId: "rook-1",
      abilityId: "rook-host",
    });
    // The 2nd ice from the innermost of another server, or ice protecting
    // its own server (Rook's printed text); not HQ's only ice.
    const hosts = (moved.pendingChoice?.options ?? []).map((o) => o.id);
    expect(hosts).toEqual(expect.arrayContaining(["host:out-2", "host:in-1"]));
    expect(hosts).not.toContain("host:one-1");
    expect(hosts).not.toContain("host:in-2");
    moved = must(moved, { type: "choose_option", optionId: "host:out-2" });
    expect(moved.cards["rook-1"]?.hostId).toBe("out-2");
    expect(moved.cards["one-1"]?.hostedCardIds ?? []).not.toContain("rook-1");
  });

  it("lets Slipstream approach the innermost ice of a longer server (CR 6.2.3.ex2)", () => {
    const s = createInitialState();
    const passed = instantiateCard(
      "ice-wall",
      "passed-1",
      "server:archives:ice",
    );
    const outer = instantiateCard("ice-wall", "hq-outer", "server:hq:ice");
    outer.title = "HQ Outer";
    const mid = instantiateCard("ice-wall", "hq-mid", "server:hq:ice");
    const inner = instantiateCard("ice-wall", "hq-inner", "server:hq:ice");
    inner.title = "HQ Inner";
    const slip = instantiateCard("slipstream", "slip-1", "runner:installed");
    s.cards["passed-1"] = passed;
    s.cards["hq-outer"] = outer;
    s.cards["hq-mid"] = mid;
    s.cards["hq-inner"] = inner;
    s.cards["slip-1"] = slip;
    setZone(s, "runner:installed", ["slip-1"]);
    s.servers.archives.ice = ["passed-1"];
    s.servers.hq.ice = ["hq-outer", "hq-mid", "hq-inner"];
    s.run = {
      attackedServerId: "archives",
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
      lastPassedRezzedIceId: "passed-1",
    };
    const resolved = evalEffect(
      { state: s, sourceId: "slip-1" },
      { op: "do", action: { kind: "win_slipstream" } },
    );
    expect(resolved.ok).toBe(true);
    const ids = s.pendingChoice?.options.map((option) => option.id) ?? [];
    expect(ids).toContain("slip:hq-inner");
    expect(ids).not.toContain("slip:hq-outer");
  });

  // The Runner is still offered "they may jack out": Nathaniel follows
  // Karunā's 2021-10-11 ruling over this example's "no meaningful effect"
  // (CR 6.1.5, 6.1.4a). Declining it, only the derez is left.
  it("derezzes Cell Portal met through Ganked! during the breach and does not move the Runner (CR 6.2.5d.ex1)", () => {
    let s = runnerTurn(createInitialState());
    putCard(s, "cell-portal", "server:rd:ice", { id: "cell-1" });
    putCard(s, "ganked", "server:rd:root", { id: "gk-1" });
    s = must(s, { type: "basic_run", serverId: "rd" });
    for (
      let i = 0;
      i < 60 &&
      !legalActions(s).some(
        (a) => a.type === "access_card" && a.cardId === "gk-1",
      );
      i++
    ) {
      s = must(s, { type: "pass_window" });
    }
    // Rezzed after the Runner passed it, so Ganked! can choose it.
    s.cards["cell-1"]!.rezzed = true;
    s.cards["cell-1"]!.faceup = true;
    s = must(s, { type: "access_card", cardId: "gk-1" });
    s = must(s, { type: "choose_option", optionId: "trash-encounter" });
    const position = s.run?.position;
    events = [];
    for (
      let i = 0;
      i < 20 && !s.pendingChoice?.options.some((o) => o.id === "jack_out");
      i++
    ) {
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "choose_option") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) break;
      s = must(s, next);
    }
    expect(anyOrder(s.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["jack_out", "continue"]),
    );
    s = must(s, { type: "choose_option", optionId: "continue" });
    expect(s.run?.position).toBe(position);
    expect(s.cards["cell-1"]?.rezzed).toBe(false);
    expect(s.run?.successful).toBe(true);
    expect(seen("move_runner")).toEqual([]);
  });

  it("installs Drafter's ice outward of the Runner (CR 6.2.6a.ex1)", () => {
    const s = createInitialState();
    const drafter = instantiateCard("drafter", "draft-1", "server:hq:ice");
    drafter.rezzed = true;
    const inner = instantiateCard("ice-wall", "inner-1", "server:hq:ice");
    const fresh = instantiateCard("ice-wall", "fresh-1", "corp:hq");
    s.cards["draft-1"] = drafter;
    s.cards["inner-1"] = inner;
    s.cards["fresh-1"] = fresh;
    setZone(s, "corp:hq", ["fresh-1"]);
    s.servers.hq.ice = ["draft-1", "inner-1"];
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: { iceId: "draft-1", broken: [false, false] },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    const resolved = evalEffect(
      { state: s, sourceId: "draft-1" },
      { op: "do", action: { kind: "install_from_hq_or_archives" } },
    );
    expect(resolved.ok).toBe(true);
    s.corp.credits = 5;
    // The Corp picks the ice and the attacked server (CR 8.5.16b).
    const picked = applyAction(s, {
      type: "choose_option",
      optionId: "choose-card:fresh-1",
    });
    if (!picked.ok) throw new Error(picked.error);
    const placed = applyAction(picked.state, {
      type: "choose_option",
      optionId: "install-dest:hq",
    });
    if (!placed.ok) throw new Error(placed.error);
    const after = placed.state;
    expect(after.servers.hq.ice[0]).toBe("fresh-1");
    expect(after.run?.position).toBe(1);
    expect(after.servers.hq.ice[after.run!.position!]).toBe("draft-1");
  });

  it("installs ice inward of Brân and the run approaches that ice (CR 6.2.6b.ex1)", () => {
    let s = createInitialState();
    const serverId = remote(s, "remote-1", ["bran-1"]);
    const bran = instantiateCard("bran-1-0", "bran-1", "server:remote-1:ice");
    bran.rezzed = true;
    bran.faceup = true;
    s.cards["bran-1"] = bran;
    const inward = instantiateCard("ice-wall", "in-1", "corp:hq");
    s.cards["in-1"] = inward;
    setZone(s, "corp:hq", ["in-1"]);
    runnerTurn(s, 4, 5);

    s = must(s, { type: "basic_run", serverId });
    s = passUntil(s, (st) => st.timingKey === "run.encounterPaw");
    expect(s.run?.encounter?.iceId).toBe("bran-1");
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = passUntil(
      s,
      (st) => st.pendingChoice != null || st.timingKey === "run.encounterPaw",
    );
    if (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: "choose-card:in-1" });
      s = must(s, {
        type: "choose_option",
        optionId: `install-dest:${serverId}`,
      });
    }
    s = must(s, { type: "break_bioroid_subroutine", subIndex: 2 });
    s = passUntil(
      s,
      (st) =>
        st.pendingChoice != null ||
        (st.servers[serverId]!.ice.includes("in-1") && approached(st, "in-1")),
    );
    if (s.pendingChoice) {
      s = must(s, { type: "choose_option", optionId: "choose-card:in-1" });
      s = must(s, {
        type: "choose_option",
        optionId: `install-dest:${serverId}`,
      });
    }
    s = passUntil(
      s,
      (st) =>
        st.servers[serverId]!.ice.includes("in-1") && approached(st, "in-1"),
    );
    const ice = s.servers[serverId]!.ice;
    expect(ice.indexOf("in-1")).toBeGreaterThan(ice.indexOf("bran-1"));
    expect(s.cards["in-1"]?.faceup).toBe(false);
    expect(s.run?.position).toBe(ice.indexOf("in-1"));
    expect(s.run?.attackedServerId).toBe(serverId);
  });

  it("moves innermost Bullfrog to outermost Archives and continues the run there (CR 6.2.7d.ex1)", () => {
    let s = createInitialState();
    const serverId = remote(s, "remote-1", ["bf-1"]);
    const frog = instantiateCard("bullfrog", "bf-1", "server:remote-1:ice");
    frog.rezzed = true;
    frog.faceup = true;
    s.cards["bf-1"] = frog;
    runnerTurn(s, 1, 5);
    s.corp.credits = 5;

    s = must(s, { type: "basic_run", serverId });
    s = passUntil(
      s,
      (st) => st.psi !== null || st.run?.encounter?.iceId === "bf-1",
    );
    s = passUntil(s, (st) => st.psi !== null);
    expect(s.psi).toBeTruthy();
    s = must(s, { type: "psi_runner_bid", amount: 0 });
    s = must(s, { type: "psi_corp_bid", amount: 1 });
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = must(s, { type: "choose_option", optionId: "bullfrog:archives" });
    expect(s.servers.archives.ice[0]).toBe("bf-1");
    expect(s.servers[serverId]?.ice ?? []).not.toContain("bf-1");
    expect(s.cards["bf-1"]?.zone).toBe("server:archives:ice");
    expect(seen("move_ice")).toContainEqual(
      expect.objectContaining({
        kind: "move_ice",
        card: "bf-1",
        server: "archives",
      }),
    );
    expect(s.run === null || s.run.attackedServerId === "archives").toBe(true);
    if (s.run) expect(s.run.position).toBe(0);
  });

  it("approaches the ice Project Yagi-Uda swapped into the outermost position (CR 6.2.7e.ex1)", () => {
    const s = createInitialState();
    const outer = instantiateCard("ice-wall", "old-1", "server:hq:ice");
    outer.title = "Old Outer";
    const incoming = instantiateCard("ice-wall", "new-1", "corp:hq");
    incoming.title = "New Outer";
    s.cards["old-1"] = outer;
    s.cards["new-1"] = incoming;
    setZone(s, "corp:hq", ["new-1"]);
    s.servers.hq.ice = ["old-1"];
    s.run = {
      attackedServerId: "hq",
      phase: "initiation",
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
    const swapped = evalEffect(
      { state: s, sourceId: "yagi" },
      {
        op: "do",
        action: {
          kind: "swap_cards",
          cardId: "new-1",
          otherCardId: "old-1",
        },
      },
    );
    expect(swapped.ok).toBe(true);
    expect(s.servers.hq.ice[0]).toBe("new-1");
    expect(s.run?.position).toBe(0);
    enterStep(s, "run.approachIce");
    autoWalk(s);
    walked(s);
    expect(seen("approach_ice")).toEqual([
      { kind: "approach_ice", ice: "new-1" },
    ]);
  });

  it("moves inward after Project Yagi-Uda swaps the ice the Runner already passed (CR 6.2.7e.ex2)", () => {
    const s = createInitialState();
    const passed = instantiateCard("ice-wall", "passed-1", "server:hq:ice");
    passed.title = "Passed Ice";
    const inner = instantiateCard("ice-wall", "inner-1", "server:hq:ice");
    inner.title = "Inner Ice";
    const incoming = instantiateCard("ice-wall", "swap-1", "corp:hq");
    incoming.title = "Swapped Ice";
    s.cards["passed-1"] = passed;
    s.cards["inner-1"] = inner;
    s.cards["swap-1"] = incoming;
    setZone(s, "corp:hq", ["swap-1"]);
    s.servers.hq.ice = ["passed-1", "inner-1"];
    s.run = {
      attackedServerId: "hq",
      phase: "movement",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
      passedIceIds: ["passed-1"],
    };
    evalEffect(
      { state: s, sourceId: "yagi" },
      {
        op: "do",
        action: {
          kind: "swap_cards",
          cardId: "swap-1",
          otherCardId: "passed-1",
        },
      },
    );
    expect(s.run?.position).toBe(0);
    enterStep(s, "run.moveInward");
    autoWalk(s);
    walked(s);
    expect(s.run?.position).toBe(1);
    expect(s.servers.hq.ice[s.run!.position!]).toBe("inner-1");
    expect(seen("approach_ice").filter((e) => e.ice === "swap-1")).toEqual([]);
  });

  it("blocks announcing Off the Grid's remote, and a moved run may still attack it (CR 6.3.2a.ex1)", () => {
    let s = createInitialState();
    const blocked = remote(s, "remote-1", [], ["otg-1"]);
    const grid = instantiateCard(
      "off-the-grid",
      "otg-1",
      "server:remote-1:root",
    );
    grid.rezzed = true;
    grid.faceup = true;
    s.cards["otg-1"] = grid;
    const from = remote(s, "remote-2", ["bf-1"]);
    const frog = instantiateCard("bullfrog", "bf-1", "server:remote-2:ice");
    frog.rezzed = true;
    frog.faceup = true;
    s.cards["bf-1"] = frog;
    runnerTurn(s, 2, 5);
    s.corp.credits = 5;

    const announced = applyAction(s, { type: "basic_run", serverId: blocked });
    expect(announced.ok).toBe(false);

    s = must(s, { type: "basic_run", serverId: from });
    s = passUntil(s, (st) => st.psi !== null);
    s = must(s, { type: "psi_runner_bid", amount: 0 });
    s = must(s, { type: "psi_corp_bid", amount: 1 });
    s = must(s, { type: "choose_option", optionId: `bullfrog:${blocked}` });
    expect(s.servers[blocked]!.ice[0]).toBe("bf-1");
    expect(s.run === null || s.run.attackedServerId === blocked).toBe(true);
    expect(s.cards["otg-1"]?.zone).toBe(`server:${blocked}:root`);
    expect(seen("move_ice")).toContainEqual(
      expect.objectContaining({
        kind: "move_ice",
        card: "bf-1",
        server: blocked,
      }),
    );
  });

  it("does not drain credits for the click Enhanced Login Protocol spends to start the run (CR 6.3.4.ex1)", () => {
    const s = createInitialState();
    const elp = instantiateCard(
      "enhanced-login-protocol",
      "elp-1",
      "corp:play-area",
    );
    const grid = instantiateCard("heinlein-grid", "grid-1", "server:hq:root");
    grid.rezzed = true;
    grid.faceup = true;
    s.cards["elp-1"] = elp;
    s.cards["grid-1"] = grid;
    s.corp.playArea = ["elp-1"];
    s.servers.hq.root = ["grid-1"];
    s.servers.hq.ice = [];
    runnerTurn(s, 2, 5);
    const ran = must(s, { type: "basic_run", serverId: "hq" });
    expect(ran.runner.credits).toBe(5);
    expect(ran.runner.clicks).toBe(0);
  });

  it("bypasses Troll with Femme before Forked can trash it (CR 6.5.8c.ex1)", () => {
    let s = createInitialState();
    const troll = instantiateCard("troll", "troll-1", "server:hq:ice");
    troll.rezzed = true;
    troll.faceup = true;
    const femme = instantiateCard(
      "femme-fatale",
      "femme-1",
      "runner:installed",
    );
    femme.chosenIceId = "troll-1";
    s.cards["troll-1"] = troll;
    s.cards["femme-1"] = femme;
    setZone(s, "runner:installed", ["femme-1"]);
    s.runner.credits = 0;
    s.servers.hq.ice = ["troll-1"];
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
      trashFirstFullyBrokenSubtype: "sentry",
    };
    enterStep(s, "run.encounter");
    autoWalk(s);
    expect(s.pendingChoice?.options.map((option) => option.id)).toContain(
      "bypass",
    );
    s = must(s, { type: "choose_option", optionId: "bypass" });
    expect(s.cards["troll-1"]?.zone).toBe("server:hq:ice");
    expect(s.corp.discardPile).not.toContain("troll-1");
    expect(walked(s) && seen("trash_card")).toEqual([]);
  });

  it("returns to Shiro's subroutines after the Runner encounters Chrysalis (CR 6.5.9a.ex1)", () => {
    let s = createInitialState();
    const shiro = instantiateCard("shiro", "shiro-1", "server:hq:ice");
    shiro.rezzed = true;
    shiro.faceup = true;
    const chrysalis = instantiateCard("chrysalis", "chrys-1", "corp:rd");
    s.cards["shiro-1"] = shiro;
    s.cards["chrys-1"] = chrysalis;
    s.servers.hq.ice = ["shiro-1"];
    setZone(s, "corp:rd", ["chrys-1", ...s.corp.deck]);
    setZone(s, "runner:grip", [
      "runner-program-1",
      "runner-fill-1",
      "runner-fill-2",
      "runner-fill-3",
    ]);
    s.run = {
      attackedServerId: "hq",
      phase: "encounter_ice",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: { iceId: "shiro-1", broken: [true, true] },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: "chrys-1",
    };
    const forced = evalEffect(
      { state: s, sourceId: "chrys-1" },
      { op: "do", action: { kind: "force_encounter_accessed_ice" } },
    );
    expect(forced.ok).toBe(true);
    expect(s.run?.resumeEncounterIceId).toBe("shiro-1");
    expect(s.run?.suspendedEncounter?.iceId).toBe("shiro-1");
    walked(s);
    // Chrysalis has been encountered and the Shiro encounter is current again.
    const resumedShiro = (st: GameState): boolean =>
      seen("encounter_ice").some((e) => e.ice === "chrys-1") &&
      st.run?.encounter?.iceId === "shiro-1";
    enterStep(s, "run.movement");
    walked(s);
    for (let i = 0; i < 16 && !resumedShiro(s); i++) {
      if (s.pendingChoice) {
        const decline = s.pendingChoice.options.find(
          (option) => option.id === "decline",
        );
        s = must(s, {
          type: "choose_option",
          optionId: decline?.id ?? s.pendingChoice.options[0]!.id,
        });
        continue;
      }
      autoWalk(s);
      walked(s);
      if (s.pendingChoice || s.pendingDamage) continue;
      const passed = applyAction(s, { type: "pass_window" });
      if (!passed.ok) break;
      events.push(...passed.events);
      s = passed.state;
    }
    expect(resumedShiro(s)).toBe(true);
    expect(s.run?.suspendedEncounter ?? null).toBeNull();
  });

  it("aborts the Movement Phase when The Twins' extra encounter ends the run (CR 6.5.9b.ex1)", () => {
    let s = createInitialState();
    const ice = instantiateCard("ice-wall", "wall-1", "server:hq:ice");
    ice.rezzed = true;
    ice.faceup = true;
    const copy = instantiateCard("ice-wall", "wall-2", "corp:hq");
    const inner = instantiateCard("ice-wall", "inner-1", "server:hq:ice");
    inner.title = "Inner Ice";
    const twins = instantiateCard("the-twins", "twins-1", "server:hq:root");
    twins.rezzed = true;
    twins.faceup = true;
    s.cards["wall-1"] = ice;
    s.cards["wall-2"] = copy;
    s.cards["inner-1"] = inner;
    s.cards["twins-1"] = twins;
    setZone(s, "corp:hq", ["wall-2"]);
    s.servers.hq.ice = ["wall-1", "inner-1"];
    s.servers.hq.root = ["twins-1"];
    s.run = {
      attackedServerId: "hq",
      phase: "movement",
      position: 0,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: { iceId: "wall-1", broken: [false] },
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    enterStep(s, "run.movement");
    autoWalk(s);
    expect(s.pendingChoice?.options.map((item) => item.id)).toContain("accept");
    s = must(s, { type: "choose_option", optionId: "accept" });
    const option = s.pendingChoice?.options.find((item) =>
      item.id.startsWith("twins:"),
    );
    expect(option).toBeTruthy();
    s = must(s, { type: "choose_option", optionId: option!.id });
    for (
      let i = 0;
      i < 12 && s.run && !s.run.endedTheRun && !s.pendingChoice;
      i++
    ) {
      const result = applyAction(s, { type: "pass_window" });
      if (!result.ok) break;
      events.push(...result.events);
      s = result.state;
    }
    walked(s);
    // The extra encounter's subroutine ended the run (CR 6.5.9b): no
    // further step of the Movement Phase, and no approach of the inner ice.
    expect(s.run === null || s.run.endedTheRun).toBe(true);
    expect(seen("approach_ice").filter((e) => e.ice === "inner-1")).toEqual([]);
  });

  it("drops Because I Can after the run moves to a central and keeps it on another remote (CR 6.7.4a.ex1)", () => {
    const central = createInitialState();
    const event = instantiateCard("because-i-can", "bic-1", "runner:heap");
    central.cards["bic-1"] = event;
    const pad = instantiateCard("pad-campaign", "pad-1", "server:hq:root");
    central.cards["pad-1"] = pad;
    central.servers.hq.root = ["pad-1"];
    central.servers.hq.ice = [];
    central.run = {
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
      runSourceId: "bic-1",
      successTiedToServers: "remote",
      onSuccessfulRunEffect: event.runEvent?.onSuccessfulRun,
    };
    enterStep(central, "run.success");
    autoWalk(central);
    expect(central.servers.hq.root).toEqual(["pad-1"]);
    expect(
      central.pendingChoice?.options.map((option) => option.id) ?? [],
    ).not.toContain("accept");

    const moved = createInitialState();
    const event2 = instantiateCard("because-i-can", "bic-2", "runner:heap");
    const pad2 = instantiateCard(
      "pad-campaign",
      "pad-2",
      "server:remote-2:root",
    );
    moved.cards["bic-2"] = event2;
    moved.cards["pad-2"] = pad2;
    remote(moved, "remote-2", [], ["pad-2"]);
    moved.run = {
      attackedServerId: "remote-2",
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
      runSourceId: "bic-2",
      successTiedToServers: "remote",
      onSuccessfulRunEffect: event2.runEvent?.onSuccessfulRun,
    };
    enterStep(moved, "run.success");
    autoWalk(moved);
    expect(moved.pendingChoice?.options.map((option) => option.id)).toContain(
      "accept",
    );
  });

  it("lets Account Siphon wait until Ash's trace finishes (CR 6.7.4c.ex1)", () => {
    const s = createInitialState();
    const ash = instantiateCard("ash-2x3zb9cy", "ash-1", "server:hq:root");
    ash.rezzed = true;
    ash.faceup = true;
    putCard(s, "account-siphon", "runner:heap", { id: "sip-1" });
    s.cards["ash-1"] = ash;
    s.servers.hq.root = ["ash-1"];
    s.servers.hq.ice = [];
    setLink(s, 0);
    s.run = {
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
      runSourceId: "sip-1",
      onSuccessfulRunEffect: {
        op: "do",
        action: { kind: "may_breach_instead_account_siphon" },
      },
    };
    enterStep(s, "run.success");
    autoWalk(s);
    // Account Siphon's "if successful" ability is pending with the Runner's
    // other successful-run abilities, here a Shard's stand-in from the
    // grip, and the Runner orders them (CR 6.7.4, 9.2.8d): Siphon first.
    const order = s.pendingChoice?.options.find(
      (option) => option.label === "Account Siphon",
    );
    expect(order).toBeDefined();
    const ordered = applyAction(s, {
      type: "choose_option",
      optionId: order!.id,
    });
    if (!ordered.ok) throw new Error(ordered.error);
    // Ordered first, Siphon's ability leaves the decision for the time the
    // breach would begin; the Shard's stand-in resolves next.
    expect(ordered.state.pendingChoice?.options.map((o) => o.id)).toEqual([
      "breach",
    ]);
    const breach = applyAction(ordered.state, {
      type: "choose_option",
      optionId: "breach",
    });
    if (!breach.ok) throw new Error(breach.error);
    const after = breach.state;
    // Ash's trace succeeded: only Ash can be accessed this run.
    expect(after.run?.accessOnlyCardIds).toEqual(["ash-1"]);
    // Ash's trace has finished when Account Siphon's choice opens.
    expect(after.trace ?? null).toBeNull();
    expect(
      after.pendingChoice?.options.some((option) =>
        option.id.startsWith("siphon:"),
      ),
    ).toBe(true);
  });

  it("Nisei ETR during approach PAW closes the PAW under 6.8.2a.ex1 at 11.4_6_a", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.activeSide = "corp";
    s.timingKey = "run.approachPaw";
    // The Runner approaches HQ's outermost ice (CR 6.9.2).
    s.cards["hq-wall"] = instantiateCard(
      "ice-wall",
      "hq-wall",
      "server:hq:ice",
    );
    s.servers.hq.ice = ["hq-wall"];
    s.run = {
      attackedServerId: "hq",
      phase: "approach_ice",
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
    // Open the approach PAW frame as the live host would.
    ensurePriorityWindow(s);
    expect(s.priorityStack.length).toBe(1);
    expect(s.priorityStack[0]!.stepKey).toBe("run.approachPaw");

    const nisei = instantiateCard("nisei-mk-ii", "nisei-1", "corp:score");
    nisei.agendaCounters = 1;
    s.cards["nisei-1"] = nisei;
    setZone(s, "corp:score", ["nisei-1"]);

    // SMC-class paid ability that would be illegal after PAW close (Runner
    // must not get another PAW act after Nisei ETR — CR 6.8.2a example).
    s.cards["smc"] = {
      id: "smc",
      defId: "self-modifying-code-fixture",
      title: "SMC Fixture",
      type: "program",
      side: "runner",
      zone: "runner:installed",
      faceup: true,
      // A Runner card is never rezzed (CR 8.1.4f).
      rezzed: false,
      installCost: 0,
      paidAbilities: [
        {
          id: "smc-search",
          label: "search",
          clickCost: 0,
          creditCost: 2,
          windows: ["approach_paw", "encounter_paw"],
          effect: fx.do({ kind: "gain_credits", side: "runner", amount: 0 }),
        },
      ],
    };
    setZone(s, "runner:installed", ["smc"]);
    s.runner.credits = 5;
    s.badPublicityFund = 1;

    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.cardId === "nisei-1" &&
          a.abilityId === "nisei-etr",
      ),
    ).toBe(true);

    s = must(s, {
      type: "use_paid_ability",
      cardId: "nisei-1",
      abilityId: "nisei-etr",
    });

    expect(s.run).toBeNull();
    expect(s.cards["nisei-1"]!.agendaCounters).toBe(0);
    // Approach PAW frame must be gone (action PAW after run-return may open).
    expect(
      s.priorityStack.every((pw) => pw.stepKey !== "run.approachPaw"),
    ).toBe(true);

    expect(seen("end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "unsuccessful" },
    ]);
    // Runner SMC is not offered after ETR drainage.
    expect(
      legalActions(s).some(
        (a) => a.type === "use_paid_ability" && a.cardId === "smc",
      ),
    ).toBe(false);
  });

  it("ends the encounter before Tollbooth resolves when Security Nexus' trace succeeds (CR 6.8.2b.ex1)", () => {
    let s = createInitialState();
    const booth = instantiateCard("tollbooth", "toll-1", "server:hq:ice");
    booth.rezzed = true;
    booth.faceup = true;
    const nexus = instantiateCard(
      "security-nexus",
      "nexus-1",
      "runner:installed",
    );
    s.cards["toll-1"] = booth;
    s.cards["nexus-1"] = nexus;
    setZone(s, "runner:installed", ["nexus-1"]);
    setLink(s, 0);
    s.runner.credits = 5;
    s.servers.hq.ice = ["toll-1"];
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
    enterStep(s, "run.encounter");
    autoWalk(s);
    expect(s.pendingChoice?.options.map((option) => option.id)).toContain(
      "nexus-trace",
    );
    s = must(s, { type: "choose_option", optionId: "nexus-trace" });
    // Trace[5] vs link 0, neither player spends (CR 10.8.6c–e).
    s = must(s, { type: "boost_trace", credits: 0 });
    s = must(s, { type: "spend_link", amount: 0 });
    s = must(s, { type: "resolve_trace" });
    expect(s.runner.tags).toBe(1);
    // Tollbooth's "pay 3 credits" never resolved (CR 6.8.2b).
    expect(s.runner.credits).toBe(5);
  });

  it("lets Corp rez+move Formicary during 6.8.2c but blocks encounter (CR 6.8.2c.ex1)", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.corp.credits = 10;
    // Formicary protecting Archives; Runner approached HQ then ETR mid-pending.
    s.cards["form-1"] = formicaryCard("form-1", "server:archives:ice");
    s.servers.archives.ice = ["form-1"];
    // Existing ice on HQ so innermost move is observable.
    s.cards["wall-1"] = {
      id: "wall-1",
      defId: "ice-wall",
      title: "Ice Wall",
      type: "ice",
      side: "corp",
      zone: "server:hq:ice",
      faceup: true,
      rezzed: true,
      installCost: 1,
      rezCost: 1,
      strength: 1,
      subtypes: ["barrier"],
      subroutines: [],
    };
    s.servers.hq.ice = ["wall-1"];

    s.run = {
      attackedServerId: "hq",
      phase: "run_ends",
      position: null,
      successful: false,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: true,
      cannotJackOut: false,
      accessingCardId: null,
    };
    s.priorityStack = [
      {
        id: "pw-formicary",
        stepKey: "run.formicaryPending",
        nestDepth: 0,
        consecutivePasses: 0,
        priorityHolder: "corp",
        checkpointId: "",
      },
    ];

    enterStep(s, "run.closePriorityWindows");
    autoWalk(s);

    expect(s.timingKey).toBe("run.completeOtherPriorityWindows");
    expect(s.run!.forbidNewTimingStructures).toBe(true);
    expect(s.priorityStack).toHaveLength(1);
    expect(s.priorityStack[0]!.stepKey).toBe("run.formicaryPending");

    expect(
      legalActions(s).some(
        (a) =>
          a.type === "use_paid_ability" &&
          a.cardId === "form-1" &&
          a.abilityId === "formicary-approach",
      ),
    ).toBe(true);

    s = must(s, {
      type: "use_paid_ability",
      cardId: "form-1",
      abilityId: "formicary-approach",
    });

    expect(s.cards["form-1"]!.rezzed).toBe(true);
    expect(s.servers.archives.ice).not.toContain("form-1");
    expect(s.servers.hq.ice).toEqual(["wall-1", "form-1"]);
    expect(s.corp.credits).toBe(7); // 5 − 2 discount
    // Encounter / position move blocked (CR 6.8.2c.ex1).
    expect(s.run!.encounter).toBeNull();
    expect(s.run!.position).toBeNull();
    expect(s.run!.reencounterIceId).toBeUndefined();

    s = must(s, { type: "pass_window" });
    expect(
      s.priorityStack.every((pw) => pw.stepKey !== "run.formicaryPending"),
    ).toBe(true);
    expect(s.run).toBeNull();
  });

  it("Crisium: Success Phase reached → successful null, not unsuccessful (CR 6.8.4a.ex1)", () => {
    let s = runnerReadyWithUpgrade("crisium-grid", "archives");
    s = must(s, { type: "basic_run", serverId: "archives" });
    // The Runner does not jack out (CR 6.9.4c), and still breaches
    // Archives (CR 6.9.5b).
    s = playRunToEnd(s, (e) => events.push(...e));
    expect(seen("breach_server").map((e) => e.server)).toEqual(["archives"]);

    // Run finished; no active run shell.
    expect(s.run).toBeNull();
    // Neither successful nor unsuccessful (CR 6.8.4a).
    expect(seen("declare_run_unsuccessful")).toEqual([]);
    expect(seen("end_run")).toEqual([
      { kind: "end_run", server: "archives", outcome: "neither" },
    ]);
    expect(s.turn.successfulRunThisTurn).toBe(false);
    expect(s.turn.successfulArchivesRunThisTurn).toBe(false);
  });

  it("prevents Chum and Georgia Emelyov damage until the run is over (CR 6.8.5.ex1)", () => {
    const s = createInitialState();
    const georgia = instantiateCard(
      "georgia-emelyov",
      "geo-1",
      "server:hq:root",
    );
    georgia.rezzed = true;
    georgia.faceup = true;
    s.cards["geo-1"] = georgia;
    s.servers.hq.root = ["geo-1"];
    s.servers.hq.ice = [];
    setZone(s, "runner:grip", [
      "runner-program-1",
      "runner-fill-1",
      "runner-fill-2",
      "runner-fill-3",
    ]);
    createPendingAbilityInstance(s, {
      abilityKey: "chum:net-on-run-end",
      sourceId: s.corp.identityId,
      controller: "corp",
      mandatory: true,
      payload: { kind: "chum_net_damage", amount: 3 },
    });
    s.run = {
      attackedServerId: "hq",
      phase: "run_ends",
      position: null,
      successful: false,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: true,
      cannotJackOut: false,
      accessingCardId: null,
      preventAllDamageThisRun: true,
    };
    enterStep(s, "run.declareUnsuccessful");
    autoWalk(s);
    expect(s.runner.hand.length).toBe(4);
  });

  it("suffers Dedicated Response Team damage as The Noble Path expires (CR 6.8.5.ex2)", () => {
    const s = createInitialState();
    const drt = instantiateCard(
      "dedicated-response-team",
      "drt-1",
      "server:hq:root",
    );
    drt.rezzed = true;
    drt.faceup = true;
    s.cards["drt-1"] = drt;
    s.servers.hq.root = ["drt-1"];
    s.servers.hq.ice = [];
    s.runner.tags = 1;
    setZone(s, "runner:grip", [
      "runner-program-1",
      "runner-fill-1",
      "runner-fill-2",
      "runner-fill-3",
    ]);
    s.run = {
      attackedServerId: "hq",
      phase: "run_ends",
      position: null,
      successful: true,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
      preventAllDamageThisRun: true,
    };
    enterStep(s, "run.ends");
    autoWalk(s);
    expect(s.runner.hand.length).toBe(2);
  });
});
