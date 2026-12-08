/**
 * Paired cut B cleanup, run flow (CR audit program, slice Cut B3): the run
 * rows area 14 left. Each describe block is one findings row; each test
 * plays the run through `applyAction` and checks the state or the events
 * the steps record (CR ch. 6).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  autoWalk,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  enterStep,
  legalActions,
} from "../../../src/index.js";
import { newRemote, putCard } from "../../helpers/setup.js";
import { initiateRun } from "../../../src/state/run/run.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import { onAccessFinishedWithoutStealOrTrash } from "../../../src/state/cardFlags/cardDeclarations.js";
import { checkpointAfterInstruction } from "../../../src/legality/checkpoints.js";
import type { Action, GameState } from "../../../src/index.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { installCorpCard } from "../../../src/state/install/installCorp.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { timingWalk } from "../../playout/timing-walk.js";
import {
  board,
  card,
  choose,
  corpInstall,
  must,
  optionLabels,
  playEvent,
  rezNow,
  runnerInstall,
  settle,
  toAction,
} from "../../jnet-scenarios/jnet-boards.js";
import { anyOrder } from "../../helpers/choices.js";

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
 * Pass windows, continue, access and finish until `done` holds, answering
 * a choice only through `answer`. Throws when the run gets stuck.
 */
function playUntil(
  s: GameState,
  done: (s: GameState) => boolean,
  events: GameEvent[],
  answer: (s: GameState) => string | undefined = () => undefined,
): GameState {
  for (let guard = 0; guard < 150; guard++) {
    if (done(s)) return s;
    if (s.pendingChoice) {
      const id = answer(s);
      if (!id) {
        throw new Error(
          `a choice opened at ${s.timingKey}: ${optionLabels(s).join(" | ")}`,
        );
      }
      s = step(s, { type: "choose_option", optionId: id }, events);
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access");
    if (!next) {
      throw new Error(
        `stuck at ${s.timingKey}: ${legal.map((a) => a.type).join(", ")}`,
      );
    }
    s = step(s, next, events);
  }
  throw new Error(`not reached (at ${s.timingKey})`);
}

const kinds = (events: GameEvent[], kind: GameEvent["kind"]) =>
  events.filter((e) => e.kind === kind);

const encountering = (iceId: string) => (s: GameState) =>
  s.timingKey === "run.encounterPaw" && s.run?.encounter?.iceId === iceId;

describe("Rigged Results' run leaves the Initiation Phase (CR 6.9.1)", () => {
  it("a run Rigged Results starts after its play has finished goes on to approach the ice, and ends", () => {
    let s = board({
      corpHand: ["Ice Wall", "Enigma", "PAD Campaign"],
      corpCredits: 10,
      runnerHand: ["Rigged Results"],
      runnerCredits: 5,
    });
    s = corpInstall(s, "PAD Campaign", "new");
    const remote = s.cards[card(s, "PAD Campaign").id]!.zone.split(
      ":",
    )[1] as ServerId;
    s = corpInstall(s, "Ice Wall", remote);
    s = corpInstall(s, "Enigma", remote);
    s = toAction(s, "runner");
    s = playEvent(s, "Rigged Results");
    s = must(s, { type: "psi_runner_bid", amount: 1 });
    s = must(s, { type: "psi_corp_bid", amount: 0 });
    s = choose(s, "position 1");
    const events: GameEvent[] = [];
    expect(s.timingKey).toBe("run.initiatePaw");
    playUntil(s, (x) => x.run === null, events);
    // The Runner approached both pieces of ice and reached the server.
    expect(kinds(events, "approach_ice")).toHaveLength(2);
    expect(kinds(events, "approach_server")).toHaveLength(1);
  });
});

describe("Always Have a Backup Plan bypasses only the ice it names (CR 6.5.8a, 1.2.1)", () => {
  /**
   * HQ behind Guard (outermost, "cannot be bypassed", end the run) and Ice
   * Wall. The first run ends at Guard, so Guard is the last ice
   * encountered; the Runner takes the second run.
   */
  function secondRun() {
    let s = board({
      corpHand: ["Ice Wall", "Guard"],
      corpCredits: 20,
      runnerHand: ["Always Have a Backup Plan", "Mimic"],
      runnerCredits: 20,
    });
    s = corpInstall(s, "Ice Wall", "hq");
    s = corpInstall(s, "Guard", "hq");
    const guard = card(s, "Guard").id;
    const wall = card(s, "Ice Wall").id;
    rezNow(s, guard);
    rezNow(s, wall);
    s = toAction(s, "runner");
    s = runnerInstall(s, "Mimic");
    s = playEvent(s, "Always Have a Backup Plan", "hq");
    const events: GameEvent[] = [];
    // First run: Guard's subroutine ends the run.
    s = playUntil(
      s,
      (x) =>
        x.pendingChoice?.sourceId === card(x, "Always Have a Backup Plan").id,
      events,
    );
    s = step(s, { type: "choose_option", optionId: "backup-rerun" }, events);
    return { s, guard, wall, mimic: card(s, "Mimic").id };
  }

  it("Guard cannot be bypassed, so the Runner encounters it, and the bypass does not pass to Ice Wall", () => {
    const { s: second, guard, wall, mimic } = secondRun();
    const events: GameEvent[] = [];
    let s = playUntil(second, encountering(guard), events);
    expect(kinds(events, "bypass_ice")).toEqual([]);
    s = step(
      s,
      { type: "break_subroutine", breakerId: mimic, subIndex: 0 },
      events,
    );
    s = playUntil(s, encountering(wall), events);
    // Ice Wall is encountered with its subroutine, not bypassed.
    expect(kinds(events, "bypass_ice")).toEqual([]);
    expect(s.run?.encounter?.broken).toEqual([false]);
  });
});

describe("ice hosted on a card and trashed while it is encountered ends the encounter (CR 6.2.7c)", () => {
  it("Awakening Center's Eli 1.0, trashed during its encounter: no subroutine resolves and the run goes on to the Movement Phase", () => {
    let s = board({
      corpHand: ["Awakening Center", "Eli 1.0", "Ice Wall"],
      corpCredits: 20,
      runnerCredits: 5,
    });
    s = corpInstall(s, "Awakening Center", "new");
    const ac = card(s, "Awakening Center").id;
    const eli = card(s, "Eli 1.0").id;
    const remote = s.cards[ac]!.zone.split(":")[1] as ServerId;
    rezNow(s, ac);
    s = corpInstall(s, "Ice Wall", remote);
    s = settle(s);
    const hosted = installCorpCard(
      s,
      eli,
      { kind: "host_upgrade", hostId: ac },
      { byAbility: true, costMode: "ignore" },
    );
    if (!hosted.ok) throw new Error(hosted.error);
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: remote }, events);
    // Awakening Center: rez Eli 1.0 paying 7 less; the Runner encounters it.
    s = playUntil(s, encountering(eli), events, (x) =>
      x.pendingChoice?.sourceId === ac
        ? x.pendingChoice.options.find((o) => o.id.includes(eli))?.id
        : undefined,
    );
    trashCard(s, eli, { by: "corp", cause: "ability" });
    s = playUntil(s, (x) => x.run?.phase === "movement", events);
    expect(s.run?.encounter).toBeNull();
    expect(s.cards[eli]!.zone).toBe("corp:archives");
    // The encounter ended early: Eli 1.0 is not passed (CR 6.2.7c).
    expect(
      kinds(events, "pass_ice").filter((e) => "ice" in e && e.ice === eli),
    ).toEqual([]);
  });
});

describe("ice trashed in the window after the Runner moves to it is not approached (CR 6.2.4, 6.2.7a, 6.9.4f)", () => {
  it("Enigma, trashed in the 6.9.4e window, leaves an empty position: the Runner approaches no ice there and moves on to Ice Wall once", () => {
    let s = board({
      corpHand: ["Ice Wall", "Enigma", "Vanilla"],
      corpCredits: 10,
    });
    s = corpInstall(s, "Ice Wall", "hq");
    s = corpInstall(s, "Enigma", "hq");
    s = corpInstall(s, "Vanilla", "hq");
    const enigma = card(s, "Enigma").id;
    const wall = card(s, "Ice Wall").id;
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(
      s,
      (x) => x.timingKey === "run.afterMovePaw" && x.run?.position === 1,
      events,
    );
    events.length = 0;
    trashCard(s, enigma, { by: "corp", cause: "ability" });
    playUntil(s, (x) => x.run?.phase === "success", events);
    expect(
      events
        .filter((e) => e.kind === "approach_ice" || e.kind === "move_runner")
        .map((e) => e.kind),
    ).toEqual(["move_runner", "approach_ice", "move_runner"]);
    expect(kinds(events, "approach_ice")).toEqual([
      { kind: "approach_ice", ice: wall },
    ]);
  });
});

describe("encounter-end abilities are met however the encounter ends (CR 6.1.4, 6.9.3e)", () => {
  /** HQ behind one Ice Wall the Corp has advanced once, rezzed. */
  function advancedWall(corpId?: string, extra: string[] = []) {
    let s = board({
      ...(corpId ? { corpId } : {}),
      corpHand: ["Ice Wall", ...extra],
      corpCredits: 20,
      runnerHand: ["Sure Gamble", "Sure Gamble", "Sure Gamble"],
    });
    s = corpInstall(s, "Ice Wall", "hq");
    const wall = card(s, "Ice Wall").id;
    for (const title of extra) {
      s = corpInstall(s, title, "new");
      rezNow(s, card(s, title).id);
    }
    s = must(settle(s), { type: "advance", cardId: wall });
    return { s, wall };
  }

  it("Builder of Nations does 1 meat damage when Ice Wall's subroutine ends the run during the encounter", () => {
    const { s: s0, wall } = advancedWall(
      "Weyland Consortium: Builder of Nations",
    );
    rezNow(s0, wall);
    let s = toAction(s0, "runner");
    const events: GameEvent[] = [];
    const grip = s.runner.hand.length;
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(s, (x) => x.run === null, events);
    expect(s.runner.hand.length).toBe(grip - 1);
  });

  it("Chief Slee gets a power counter for Ice Wall's unbroken subroutine when it ends the run", () => {
    const { s: s0, wall } = advancedWall(undefined, ["Chief Slee"]);
    rezNow(s0, wall);
    let s = toAction(s0, "runner");
    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(s, (x) => x.run === null, events);
    expect(card(s, "Chief Slee").powerCounters ?? 0).toBe(1);
  });

  it("passing an unrezzed advanced Ice Wall is no encounter: Builder of Nations does no damage (CR 6.9.2c)", () => {
    const { s: s0 } = advancedWall("Weyland Consortium: Builder of Nations");
    let s = toAction(s0, "runner");
    s.corp.credits = 0;
    const events: GameEvent[] = [];
    const grip = s.runner.hand.length;
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(
      s,
      (x) => x.run === null,
      events,
      (x) => x.pendingChoice?.options[0]?.id,
    );
    expect(kinds(events, "pass_ice")).toHaveLength(1);
    expect(s.runner.hand.length).toBe(grip);
  });
});

describe("a breaker's encounter-end ability is met when the run ends during the encounter (CR 6.1.4)", () => {
  it("Crypsis, with no virus counter, breaks Enigma's first subroutine; the second ends the run, and Crypsis is trashed", () => {
    let s = board({
      corpHand: ["Enigma"],
      corpCredits: 20,
      runnerHand: ["Crypsis"],
      runnerCredits: 20,
    });
    s = corpInstall(s, "Enigma", "hq");
    const enigma = card(s, "Enigma").id;
    rezNow(s, enigma);
    s = toAction(s, "runner");
    s = runnerInstall(s, "Crypsis");
    const crypsis = card(s, "Crypsis").id;
    const events: GameEvent[] = [];
    s = step(settle(s), { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(s, encountering(enigma), events);
    for (let i = 0; i < 2; i++) {
      s = step(
        s,
        {
          type: "use_paid_ability",
          cardId: crypsis,
          abilityId: "crypsis-pump",
        },
        events,
      );
    }
    s = step(
      s,
      { type: "break_subroutine", breakerId: crypsis, subIndex: 0 },
      events,
    );
    s = playUntil(s, (x) => x.run === null, events);
    expect(kinds(events, "trash_card")).toContainEqual(
      expect.objectContaining({ card: crypsis }),
    );
    expect(s.cards[crypsis]!.zone).toBe("runner:heap");
  });
});

describe("Snitch and Midori both become pending when the Runner approaches unrezzed ice (CR 9.6.4, 10.3.1a)", () => {
  it("each ability is offered, whichever resolves first", () => {
    let s = board({
      corpHand: ["Ice Wall", "Midori", "Enigma"],
      corpCredits: 20,
      runnerHand: ["Snitch"],
      runnerCredits: 10,
    });
    s = corpInstall(s, "Ice Wall", "hq");
    s = must(settle(s), {
      type: "basic_install",
      cardId: card(s, "Midori").id,
      destination: { kind: "remote_root", serverId: "hq" },
    });
    rezNow(s, card(s, "Midori").id);
    s = toAction(s, "runner");
    s = runnerInstall(s, "Snitch");
    const snitch = card(s, "Snitch").id;
    const midori = card(s, "Midori").id;
    const offered = new Set<string>();
    const events: GameEvent[] = [];
    s = step(settle(s), { type: "basic_run", serverId: "hq" }, events);
    playUntil(
      s,
      (x) => x.run?.phase === "movement" || x.run === null,
      events,
      (x) => {
        const choice = x.pendingChoice!;
        if (choice.sourceId) offered.add(choice.sourceId);
        return (
          choice.options.find((o) => /decline|no|pass/i.test(o.id))?.id ??
          choice.options.at(-1)?.id
        );
      },
    );
    expect([...offered].sort()).toEqual([midori, snitch].sort());
  });
});

describe("Doppelgänger's once per turn is used only by a run that starts (CR 9.6.9d, 1.16.1)", () => {
  it("a run Hired Help refuses uses nothing; the Runner may still run another server, and that run uses it", () => {
    let s = board({
      corpHand: ["Hired Help"],
      corpCredits: 10,
      runnerHand: ["Doppelgänger"],
      runnerCredits: 10,
    });
    s = corpInstall(s, "Hired Help", "new");
    const helpServer = s.cards[card(s, "Hired Help").id]!.zone.split(":")[1]!;
    rezNow(s, card(s, "Hired Help").id);
    s = toAction(s, "runner");
    s = runnerInstall(s, "Doppelgänger");
    const dop = card(s, "Doppelgänger").id;
    const events: GameEvent[] = [];
    s = step(settle(s), { type: "basic_run", serverId: "archives" }, events);
    s = playUntil(s, (x) => x.pendingChoice?.sourceId === dop, events);
    const refused = applyAction(s, {
      type: "choose_option",
      optionId: `run:${helpServer}`,
    });
    expect(refused.ok).toBe(false);
    expect(s.turn.onSuccessfulRunEndFiredIds).toEqual([]);
    s = step(s, { type: "choose_option", optionId: "run:hq" }, events);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.turn.onSuccessfulRunEndFiredIds).toEqual([dop]);
  });
});

describe("a choice answered in the Run Ends Phase does not start it again (CR 6.9.6a, 6.9.6d)", () => {
  it("Window of Opportunity's run-end rez choice (Standard seed 2): the run's steps follow the chapter 11 chart to its end", () => {
    // The walk fails on any step entered off the chart, such as 11.4_6_a
    // entered again from 11.4_6_d after the run is complete.
    const { failures } = timingWalk([{ format: "standard", seed: 2 }]);
    expect(
      [...failures.keys()].filter((key) => key.startsWith("11.4_6")),
    ).toEqual([]);
    // A replayed game of up to 200 steps, like the playout suites.
  }, 60_000);
});

describe("Slipstream moves the Runner to a central server's ice and they approach it (CR 6.2.8a)", () => {
  it("after passing R&D's rezzed Ice Wall, the Runner moves to HQ's Enigma, approaches it, and does not encounter it unrezzed", () => {
    let s = board({
      corpHand: ["Ice Wall", "Enigma"],
      corpCredits: 20,
      runnerHand: ["Slipstream", "Corroder"],
      runnerCredits: 20,
    });
    s = corpInstall(s, "Ice Wall", "rd");
    s = corpInstall(s, "Enigma", "hq");
    const wall = card(s, "Ice Wall").id;
    const enigma = card(s, "Enigma").id;
    rezNow(s, wall);
    s = toAction(s, "runner");
    s = runnerInstall(s, "Slipstream");
    s = runnerInstall(s, "Corroder");
    const corroder = card(s, "Corroder").id;
    const events: GameEvent[] = [];
    s = step(settle(s), { type: "basic_run", serverId: "rd" }, events);
    s = playUntil(s, encountering(wall), events);
    s = step(
      s,
      { type: "break_subroutine", breakerId: corroder, subIndex: 0 },
      events,
    );
    events.length = 0;
    let offeredJackOut = false;
    s = playUntil(
      s,
      (x) =>
        x.run?.attackedServerId === "hq" &&
        x.run.phase !== "movement" &&
        !x.pendingChoice,
      events,
      (x) => {
        const ids = x.pendingChoice!.options.map((o) => o.id);
        // "You may jack out." (CR 1.2.1): the Runner continues.
        if (ids.includes("jack_out")) offeredJackOut = true;
        return ids.find(
          (id) =>
            id === "accept" || id === `slip:${enigma}` || id === "continue",
        );
      },
    );
    expect(offeredJackOut).toBe(true);
    expect(s.run?.phase).toBe("approach_ice");
    expect(s.run?.encounter ?? null).toBeNull();
    expect(kinds(events, "approach_ice")).toEqual([
      { kind: "approach_ice", ice: enigma },
    ]);
    expect(kinds(events, "encounter_ice")).toEqual([]);
  });
});

describe("a forced encounter does not change the Runner's position (CR 6.5.9a)", () => {
  it("Konjin makes the Runner encounter Ice Wall inward of it on HQ: the Runner stays in Konjin's position", () => {
    let s = board({
      corpHand: ["Ice Wall", "Konjin"],
      corpCredits: 20,
      runnerCredits: 10,
    });
    s = corpInstall(s, "Ice Wall", "hq");
    s = corpInstall(s, "Konjin", "hq");
    const konjin = card(s, "Konjin").id;
    const wall = card(s, "Ice Wall").id;
    rezNow(s, konjin);
    rezNow(s, wall);
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = step(s, { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(
      s,
      (x) => legalActions(x).some((a) => a.type === "psi_runner_bid"),
      events,
    );
    expect(s.run?.position).toBe(0);
    events.length = 0;
    s = step(s, { type: "psi_runner_bid", amount: 0 }, events);
    s = step(s, { type: "psi_corp_bid", amount: 1 }, events);
    s = playUntil(
      s,
      encountering(wall),
      events,
      (x) => x.pendingChoice?.options.find((o) => o.id.includes(wall))?.id,
    );
    expect(s.run?.attackedServerId).toBe("hq");
    expect(s.run?.position).toBe(0);
    expect(kinds(events, "move_runner")).toEqual([]);
  });
});

describe("Obelus's and MaW's abilities become pending and resolve at a checkpoint (CR 9.3.2, 10.3.1a)", () => {
  it("Obelus and Boomerang's heap shuffle are pending together when a successful HQ run ends, and the Runner orders them; Obelus draws 1 for its 1 access", () => {
    let s = board({
      corpHand: ["Hedge Fund"],
      runnerHand: ["Obelus"],
      runnerDiscard: ["Boomerang"],
      runnerDeck: ["Sure Gamble", "Sure Gamble", "Sure Gamble"],
      runnerCredits: 10,
    });
    s = toAction(s, "runner");
    s = runnerInstall(s, "Obelus");
    const events: GameEvent[] = [];
    s = step(settle(s), { type: "basic_run", serverId: "hq" }, events);
    // Boomerang's lingering "when the run ends, if successful, you may
    // shuffle Boomerang into your stack", as its paid ability registers it.
    const r = evalEffect(
      { state: s, sourceId: card(s, "Boomerang").id },
      fx.do({
        kind: "may_shuffle_register_title_from_heap_on_successful_run_end",
        title: "Boomerang",
      }),
    );
    expect(r.ok).toBe(true);
    const grip = s.runner.hand.length;
    s = playUntil(
      s,
      (x) =>
        optionLabels(x).includes("Obelus") &&
        optionLabels(x).includes("Boomerang"),
      events,
    );
    expect(kinds(events, "access_card")).toHaveLength(1);
    // Nothing has resolved yet: both wait on the Runner's order (CR 9.2.8d).
    expect(s.runner.hand.length).toBe(grip);
    const obelus = s.pendingChoice!.options.find((o) => o.label === "Obelus")!;
    s = step(s, { type: "choose_option", optionId: obelus.id }, events);
    expect(s.runner.hand.length).toBe(grip + 1);
  });

  it("MaW's trash is pending when the access completes, and resolves at the checkpoint", () => {
    const s = createInitialState();
    putCard(s, "maw", "runner:installed", { id: "maw-1" });
    putCard(s, "pad-campaign", `server:${newRemote(s)}:root`, { id: "seen" });
    putCard(s, "hedge-fund", "corp:hq", { id: "in-hq" });
    const hq = s.corp.hand.length;
    onAccessFinishedWithoutStealOrTrash(s, "seen");
    // Pending, not yet carried out (CR 9.6.2).
    expect(
      (s.turn.inlineConditionalPending ?? []).map((m) => m.cardId),
    ).toEqual(["maw-1"]);
    expect(s.corp.hand).toHaveLength(hq);
    checkpointAfterInstruction(s, "access.complete");
    expect(s.corp.hand).toHaveLength(hq - 1);
    expect(s.cards[s.corp.discardPile.at(-1)!]!.faceup).toBe(false);
  });
});

describe("Code Replicator's redirect makes the Runner approach the ice again, and they may jack out (CR 6.1.3b, 6.1.3d)", () => {
  /** HQ behind rezzed Tithe, Code Replicator rezzed in HQ's root. */
  function redirected() {
    let s = board({
      corpHand: ["Tithe", "Code Replicator"],
      corpCredits: 20,
      runnerHand: ["Sure Gamble", "Sure Gamble", "Sure Gamble"],
      runnerCredits: 10,
    });
    s = corpInstall(s, "Tithe", "hq");
    s = must(settle(s), {
      type: "basic_install",
      cardId: card(s, "Code Replicator").id,
      destination: { kind: "remote_root", serverId: "hq" },
    });
    const tithe = card(s, "Tithe").id;
    const replicator = card(s, "Code Replicator").id;
    rezNow(s, tithe);
    rezNow(s, replicator);
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    s = step(settle(s), { type: "basic_run", serverId: "hq" }, events);
    s = playUntil(s, (x) => x.pendingChoice?.sourceId === replicator, events);
    const trash = s.pendingChoice!.options.find((o) => !/decline/i.test(o.id))!;
    s = step(s, { type: "choose_option", optionId: trash.id }, events);
    return { s, tithe, replicator, events };
  }

  it("after Code Replicator is trashed, the Runner may jack out, then approaches Tithe again with no Movement Phase window in between", () => {
    const { s: after, tithe, replicator, events } = redirected();
    // "They may jack out": the card's own choice (CR 1.2.1).
    expect(after.cards[replicator]?.zone).toBe("corp:archives");
    expect(anyOrder(after.pendingChoice?.options.map((o) => o.id))).toEqual(
      anyOrder(["jack_out", "continue"]),
    );
    let s = step(
      after,
      { type: "choose_option", optionId: "continue" },
      events,
    );
    const keys: string[] = [s.timingKey];
    s = playUntil(
      s,
      (x) => {
        keys.push(x.timingKey);
        return kinds(events, "approach_ice").length === 2;
      },
      events,
    );
    // The step became the Approach Ice Phase: the Movement Phase's windows
    // and its move are not carried out (CR 6.1.3b, 6.1.3d).
    for (const key of [
      "run.passIcePaw",
      "run.jackOutWindow",
      "run.afterMovePaw",
    ]) {
      expect(keys).not.toContain(key);
    }
    expect(kinds(events, "approach_ice").at(-1)).toMatchObject({ ice: tithe });
    expect(s.run?.position).toBe(0);
  });

  it("the Runner jacks out instead: Tithe is not approached again", () => {
    const { s: after, events } = redirected();
    const s = step(
      after,
      { type: "choose_option", optionId: "jack_out" },
      events,
    );
    playUntil(s, (x) => x.run === null, events);
    expect(kinds(events, "approach_ice")).toHaveLength(1);
    expect(kinds(events, "jack_out")).toHaveLength(1);
  });
});

describe('an optional "instead of breaching" is decided when the breach would begin (CR 6.7.4c, 6.9.5b, 9.9.11a)', () => {
  /**
   * The Runner plays `event` on `server` and passes until the run's Success
   * Phase opens a choice. `corp` cards are installed in HQ's root and
   * rezzed; `heap` starts in the Runner's heap.
   */
  function successOf(
    event: string,
    server: ServerId,
    options: {
      corpRoot?: string[];
      heap?: string[];
      securityTesting?: boolean;
    } = {},
  ): { s: GameState; events: GameEvent[] } {
    let s = board({
      corpHand: [...(options.corpRoot ?? []), "Hedge Fund"],
      corpCredits: 20,
      runnerHand: [
        event,
        ...(options.securityTesting ? ["Security Testing"] : []),
        "Sure Gamble",
      ],
      runnerDiscard: options.heap ?? [],
      runnerCredits: 10,
    });
    for (const title of options.corpRoot ?? []) {
      s = must(settle(s), {
        type: "basic_install",
        cardId: card(s, title).id,
        destination: { kind: "remote_root", serverId: "hq" },
      });
      rezNow(s, card(s, title).id);
    }
    s = toAction(s, "runner");
    const events: GameEvent[] = [];
    if (options.securityTesting) {
      s = runnerInstall(s, "Security Testing");
      s.cards[card(s, "Security Testing").id]!.namedServerId = server;
    }
    s = playEvent(s, event, server);
    s = playUntil(s, (x) => x.pendingChoice !== null, events);
    return { s, events };
  }

  const choose = (s: GameState, optionId: string): GameState => {
    const r = applyAction(s, { type: "choose_option", optionId });
    if (!r.ok) throw new Error(`${optionId}: ${r.error}`);
    return r.state;
  };

  it("Diversion of Funds, resolved first, waits until Ash 2X3ZB9CY's trace has finished", () => {
    let { s } = successOf("Diversion of Funds", "hq", {
      corpRoot: ["Ash 2X3ZB9CY"],
    });
    // The Runner orders the pending successful-run abilities: Diversion of
    // Funds first (CR 9.2.8d).
    const order = s.pendingChoice?.options.find(
      (o) => o.label === "Diversion of Funds",
    );
    expect(order).toBeDefined();
    s = choose(s, order!.id);
    // It offers nothing yet; the next ability (a card in the grip that may
    // be installed instead of breaching) asks now.
    expect(
      s.pendingChoice?.options.some((o) => o.id.startsWith("divert:")),
    ).toBe(false);
    s = choose(s, "breach");
    // Ash's trace has finished when Diversion of Funds asks.
    expect(s.trace ?? null).toBeNull();
    expect(s.run?.accessOnlyCardIds).toEqual([card(s, "Ash 2X3ZB9CY").id]);
    expect(
      s.pendingChoice?.options.some((o) => o.id.startsWith("divert:")),
    ).toBe(true);
  });

  it("Security Testing on Archives and Retrieval Run: the Runner chooses which applies, and Retrieval Run installs without the 2 credits", () => {
    let { s } = successOf("Retrieval Run", "archives", {
      heap: ["Corroder"],
      securityTesting: true,
    });
    const corroder = card(s, "Corroder").id;
    const credits = s.runner.credits;
    // A card in the grip that may be installed instead of breaching asks
    // first; the Runner keeps the breach.
    s = choose(s, "breach");
    expect(optionLabels(s)).toEqual(
      expect.arrayContaining(["Apply Security Testing", "Apply Retrieval Run"]),
    );
    s = choose(s, "replacement:run-event");
    s = choose(s, `install:${corroder}`);
    expect(s.runner.installed).toContain(corroder);
    // Security Testing had nothing left to replace (CR 9.9.11a).
    expect(s.runner.credits).toBe(credits);
  });

  it("Security Testing on HQ and Wanton Destruction: the Runner chooses which applies (CR 9.9.11a)", () => {
    let { s } = successOf("Wanton Destruction", "hq", {
      securityTesting: true,
    });
    // A card in the grip that may be installed instead of breaching asks
    // first; the Runner keeps the breach.
    if (s.pendingChoice?.options.some((o) => o.id === "breach")) {
      s = choose(s, "breach");
    }
    expect(optionLabels(s)).toEqual(
      expect.arrayContaining([
        "Apply Security Testing",
        "Apply Wanton Destruction",
      ]),
    );
  });
});

describe("a named bypass ends the encounter, and that encounter counts for the run's other bypass effects (CR 6.5.8a, 6.9.3a, 9.2.8f)", () => {
  it("Always Have a Backup Plan bypasses Ice Wall; a bypass for the run's next encounter is spent on that encounter, so the Runner encounters Enigma", () => {
    let s = board({
      corpHand: ["Ice Wall", "Enigma"],
      corpCredits: 20,
      runnerCredits: 10,
    });
    s = corpInstall(s, "Enigma", "hq");
    s = corpInstall(s, "Ice Wall", "hq");
    const wall = card(s, "Ice Wall").id;
    const enigma = card(s, "Enigma").id;
    rezNow(s, wall);
    rezNow(s, enigma);
    s = settle(toAction(s, "runner"));
    const events: GameEvent[] = [];
    // A run that bypasses Ice Wall by name, as Backup Plan's second run
    // does, and bypasses the next ice it encounters, as Feint's with one
    // bypass left does: the engine starts it with both (CR 6.9.1).
    const started = initiateRun(s, "hq", {
      runSourceId: s.runner.identityId,
      backupPlanBypassIceId: wall,
      bypassEncountersRemaining: 1,
    });
    expect(started.ok).toBe(true);
    enterStep(s, "run.announce");
    autoWalk(s);
    playUntil(s, (x) => x.run === null || x.run.phase === "success", events);
    expect(
      kinds(events, "bypass_ice").map((e) => (e as { ice: string }).ice),
    ).toEqual([wall]);
    expect(
      kinds(events, "encounter_ice").map((e) => (e as { ice: string }).ice),
    ).toContain(enigma);
  });
});
