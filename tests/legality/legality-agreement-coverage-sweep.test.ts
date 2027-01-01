/**
 * The legality agreement check (`src/debug/legalityAgreement.ts`) tries
 * every move a position could take against the legal-action list and
 * against `applyAction`. Its promise: the moves it tries are a superset of
 * what the list offers. So in a position reached by legal play:
 *
 * - with the real list, it reports nothing (the list and apply agree);
 * - with an empty list, every move the real list offers comes back as
 *   "accepted but not listed", with the same fields, the position's timing
 *   step and the card the move names;
 * - the position itself is not changed by either run.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  explainAction,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { legalityDisagreements } from "../../src/debug/legalityAgreement.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { accessFromHq } from "../helpers/setup.js";
import { drive, must } from "../rulings/rulings-helpers.js";
import { snapshot } from "../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
});

/** Every field the reported move sets has the same value on the listed move. */
function sameFields(reported: Action, listed: Action): boolean {
  if (reported.type !== listed.type) return false;
  const l = listed as unknown as Record<string, unknown>;
  return Object.entries(reported).every(
    ([key, value]) =>
      value === undefined || JSON.stringify(l[key]) === JSON.stringify(value),
  );
}

/**
 * An identity's ability may be named either as the identity's ability or
 * as a paid ability of the identity card: the two forms are one move.
 */
function identityAlias(
  s: GameState,
  reported: Action,
  listed: Action,
): boolean {
  const ids = [s.corp.identityId, s.runner.identityId];
  const pair = (a: Action, b: Action) =>
    a.type === "use_identity_ability" &&
    b.type === "use_paid_ability" &&
    ids.includes(b.cardId) &&
    a.abilityId === b.abilityId;
  return pair(reported, listed) || pair(listed, reported);
}

/** The card definition a move names, or undefined when it names none. */
function namedDef(s: GameState, a: Action): string | undefined {
  const id =
    a.type === "break_subroutine"
      ? a.breakerId
      : "cardId" in a && typeof a.cardId === "string"
        ? a.cardId
        : undefined;
  return id ? s.cards[id]?.defId : undefined;
}

/**
 * Run the check on `s` with the real list and with an empty one, and check
 * the superset promise. `expected` are the moves the case names, which the
 * real list must offer, so the sweep covers them.
 */
function sweep(s: GameState, expected: readonly Action[]): void {
  const before = snapshot(s);
  const listed = legalActions(s);
  // (i) With the real list: nothing is reported.
  expect(legalityDisagreements(s)).toEqual([]);
  for (const move of expected) expect(listed).toContainEqual(move);
  // (ii) With an empty list: each listed move is reported, accepted but
  // not listed, at this timing step, naming the same card.
  const found = legalityDisagreements(s, []);
  for (const d of found) {
    expect(d.code, JSON.stringify(d.action)).toBe("ACCEPTED_UNLISTED");
    expect(d.timingKey, JSON.stringify(d.action)).toBe(s.timingKey);
  }
  for (const move of listed) {
    const direct = found.find((d) => sameFields(d.action, move));
    const alias = found.find((d) => identityAlias(s, d.action, move));
    expect(
      direct ?? alias,
      `${JSON.stringify(move)} is reported with the empty list`,
    ).toBeDefined();
    const def = namedDef(s, move);
    if (direct && def) expect(direct.defId, JSON.stringify(move)).toBe(def);
  }
  // The check does not change the position.
  expect(s).toEqual(before);
}

const credit: Action = { type: "basic_gain_credit" };
const pass: Action = { type: "pass_window" };

describe("the agreement check finds every legal move: the start of the game (CR 1.6.6a)", () => {
  it("a. the Corp's mulligan decision: keep or mulligan (CR 1.6.6a)", () => {
    sweep(createInitialState(), [
      { type: "keep_starting_hand" },
      { type: "mulligan" },
    ]);
  });

  it("a. the Runner's mulligan decision, once the Corp keeps (CR 1.6.6a)", () => {
    const s = must(createInitialState(), { type: "keep_starting_hand" });
    sweep(s, [{ type: "keep_starting_hand" }, { type: "mulligan" }]);
  });
});

/**
 * Turn 1: the Corp installs Hostile Takeover in a new remote and advances it
 * twice. Turn 2 (after the Runner's passive turn): the Corp's first action,
 * with Hedge Fund, Ice Wall, PAD Campaign and Research Station in HQ.
 */
function corpActionWithAgenda(grip: string[] = []): GameState {
  let s = newGame({
    hq: [
      "hedge-fund",
      "ice-wall",
      "pad-campaign",
      "research-station",
      "hostile-takeover",
    ],
    grip,
  });
  s = corpInstall(s, "hostile-takeover-1", "new");
  s = advance(s, "hostile-takeover-1");
  s = advance(s, "hostile-takeover-1");
  s = toRunnerAction(endTurn(s));
  if (grip.includes("fall-guy")) s = runnerInstall(s, "fall-guy-1");
  s = toCorpAction(s);
  // Set directly: the Corp's pool is not what the test is about; Hedge
  // Fund costs 5.
  s.corp.credits = 8;
  return s;
}

describe("the agreement check finds every legal move: the Corp's turn (CR 5.6.2)", () => {
  it("b. the Corp's action: credit, draw, purge, operation, each install, advance (CR 5.6.2b, 5.2.6)", () => {
    const s = corpActionWithAgenda();
    expect(s.timingKey).toBe("corp.takeAction");
    const remote = serverOf(s, "hostile-takeover-1");
    const install = (cardId: string, destination: object): Action =>
      ({ type: "basic_install", cardId, destination }) as Action;
    sweep(s, [
      credit,
      { type: "basic_draw" },
      { type: "basic_purge_virus" },
      { type: "play_operation", cardId: "hedge-fund-1" },
      install("ice-wall-1", { kind: "new_remote" }),
      ...["hq", "rd", "archives", remote].map((serverId) =>
        install("ice-wall-1", { kind: "protect", serverId }),
      ),
      install("pad-campaign-1", { kind: "new_remote" }),
      // Research Station: "Install only in the root of HQ."
      install("research-station-1", { kind: "remote_root", serverId: "hq" }),
      { type: "advance", cardId: "hostile-takeover-1" },
    ]);
  });

  it("c. the paid ability window after the Corp's action: pass, rez PAD Campaign, score Hostile Takeover (CR 5.6.2a, 9.2.7a)", () => {
    const s = corpInstall(
      corpActionWithAgenda(["fall-guy"]),
      "pad-campaign-1",
      "new",
    );
    expect(s.timingKey).toBe("corp.actionPaw");
    sweep(s, [
      pass,
      { type: "rez_asset", cardId: "pad-campaign-1" },
      // CR 5.6.2a: the Corp may score agendas in this window.
      { type: "score_agenda", cardId: "hostile-takeover-1" },
    ]);
  });

  it("c. the Runner's move there, refused only because the Corp holds priority, is not reported with either list (CR 9.2.7a)", () => {
    const s = corpInstall(
      corpActionWithAgenda(["fall-guy"]),
      "pad-campaign-1",
      "new",
    );
    // Fall Guy: "[trash]: Gain 2[credit]."
    const fallGuy: Action = {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-credits",
    };
    // Control: the move is left out for priority alone (CR 9.2.7a: the
    // active player has priority first) and apply, which knows no actor,
    // takes it.
    expect(explainAction(s, fallGuy)).toMatchObject({
      legal: false,
      reason: "The other player has priority.",
    });
    expect(applyAction(s, fallGuy).ok).toBe(true);
    const names = (d: { action: Action }) =>
      "cardId" in d.action && d.action.cardId === "fall-guy-1";
    expect(legalityDisagreements(s).filter(names)).toEqual([]);
    expect(legalityDisagreements(s, []).filter(names)).toEqual([]);
  });

  it("e. tagged Runner: the Corp may trash a resource and play Retribution, then picks the program, then Sacrificial Construct's interrupt (CR 5.2.6, 9.9.4d)", () => {
    let s = newGame({
      hq: ["retribution"],
      grip: ["sacrificial-construct", "corroder", "imp"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "sacrificial-construct-1");
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "imp-1");
    s = toCorpAction(s);
    // Set directly: how the Runner was tagged is not what the test is about.
    s.runner.tags = 1;
    sweep(s, [
      { type: "basic_trash_resource", cardId: "sacrificial-construct-1" },
      // Retribution: "Play only if the Runner is tagged."
      { type: "play_operation", cardId: "retribution-1" },
    ]);
    // "Trash 1 installed program or piece of hardware."
    s = play(s, "retribution-1");
    sweep(s, [
      { type: "choose_trash_program", cardId: "corroder-1" },
      { type: "choose_trash_program", cardId: "imp-1" },
    ]);
    // Sacrificial Construct: "[interrupt] → [trash]: Prevent a player from
    // trashing 1 installed program or piece of hardware."
    s = act(s, { type: "choose_trash_program", cardId: "corroder-1" });
    sweep(s, [
      { type: "accept_installed_trash" },
      {
        type: "use_paid_ability",
        cardId: "sacrificial-construct-1",
        abilityId: "sacrificial-prevent-trash",
      },
    ]);
  });
});

describe("the agreement check finds every legal move: the Runner's turn (CR 5.7.1)", () => {
  it("d. Omar Keung, 1 tag: credit, draw, remove tag, each run, events with and without a server, install, the identity's ability (CR 5.7.1c, 5.2.7)", () => {
    let s = newGame({
      runnerIdentity: "omar-keung-conspiracy-theorist",
      hq: ["pad-campaign"],
      grip: ["sure-gamble", "easy-mark", "dirty-laundry", "corroder"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = toRunnerAction(s);
    // Set directly: how the Runner was tagged is not what the test is about.
    s.runner.tags = 1;
    const servers = ["hq", "rd", "archives", remote] as const;
    sweep(s, [
      credit,
      { type: "basic_draw" },
      { type: "basic_remove_tag" },
      ...servers.map((serverId): Action => ({ type: "basic_run", serverId })),
      { type: "play_event", cardId: "sure-gamble-1" },
      { type: "play_event", cardId: "easy-mark-1" },
      // Dirty Laundry: "Run any server."
      ...servers.map((serverId): Action => ({
        type: "play_event",
        cardId: "dirty-laundry-1",
        serverId,
      })),
      {
        type: "basic_install",
        cardId: "corroder-1",
        destination: { kind: "installed" },
      },
      // Omar Keung: "Once per turn → [click]: Run Archives. ..."
      { type: "use_identity_ability", abilityId: "omar-archives" },
    ]);
  });

  it("o. the Runner's discard step with 6 cards in the grip (CR 5.5.4c)", () => {
    let s = newGame({
      grip: [
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = toRunnerAction(s);
    for (let click = 0; click < 4; click++) s = act(s, credit);
    s = drive(s, (x) => x.timingKey === "runner.discard");
    expect(s.runner.hand).toHaveLength(6);
    sweep(s, [{ type: "discard_to_hand_size" }]);
  });
});

describe("the agreement check finds every legal move: runs (CR 6.9)", () => {
  /** Ice Wall protecting HQ; Corroder installed. */
  function iceWallOnHq(): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    return runnerInstall(s, "corroder-1");
  }

  it("f. approaching unrezzed Ice Wall, the Corp may rez it (CR 6.9.2b)", () => {
    let s = startRun(iceWallOnHq(), "hq", "approach_ice", 0);
    // The Runner, active, passes priority first (CR 9.2.7a).
    sweep(s, [pass]);
    s = must(s, pass);
    expect(s.timingKey).toBe("run.approachPaw");
    sweep(s, [pass, { type: "rez_ice", cardId: "ice-wall-1" }]);
  });

  it("f. past Ice Wall, the Runner may continue or jack out (CR 6.9.4c)", () => {
    const s = startRun(iceWallOnHq(), "hq", "movement", 0, {
      step: "run.jackOutWindow",
    });
    sweep(s, [pass, { type: "continue_run" }, { type: "jack_out" }]);
  });

  it("g. encountering rezzed Ice Wall, Corroder breaks its subroutine and the report names Corroder (CR 6.9.3b)", () => {
    const s = startRun(iceWallOnHq(), "hq", "encounter_ice", 0, {
      rez: ["ice-wall-1"],
    });
    const breakIt: Action = {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    };
    sweep(s, [pass, breakIt]);
    const reported = legalityDisagreements(s, []).find(
      (d) => d.action.type === "break_subroutine",
    );
    expect(reported).toMatchObject({ action: breakIt, defId: "corroder" });
  });

  it("h. encountering rezzed Eli 1.0, the Runner may lose a click to break subroutine 1 or 2 (CR 6.9.3b)", () => {
    let s = newGame({ hq: ["eli-1-0"] });
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    expect(s.runner.clicks).toBeGreaterThan(0);
    // Eli 1.0: "Lose [click]: Break 1 subroutine on this ice."
    sweep(s, [
      pass,
      { type: "break_bioroid_subroutine", subIndex: 0 },
      { type: "break_bioroid_subroutine", subIndex: 1 },
    ]);
  });

  it("i. Bullfrog's psi game: each player may bid 0, 1 or 2 (CR 10.14.6b)", () => {
    let s = newGame({ hq: ["bullfrog"] });
    s = corpInstall(s, "bullfrog-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bullfrog-1"] });
    expect(s.runner.credits).toBeGreaterThanOrEqual(2);
    expect(s.corp.credits).toBeGreaterThanOrEqual(2);
    // The Runner breaks nothing: the subroutine resolves (CR 6.9.3c).
    s = must(s, pass);
    const bids = (type: "psi_runner_bid" | "psi_corp_bid") =>
      [0, 1, 2].map((amount) => ({ type, amount }) as Action);
    const first = legalActions(s).some((a) => a.type === "psi_runner_bid")
      ? "psi_runner_bid"
      : "psi_corp_bid";
    const second =
      first === "psi_runner_bid" ? "psi_corp_bid" : "psi_runner_bid";
    sweep(s, bids(first));
    s = must(s, { type: first, amount: 0 } as Action);
    sweep(s, bids(second));
  });

  /** Security Nexus's trace on encountering rezzed Ice Wall, at the Corp's spend. */
  function nexusTrace(): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["security-nexus"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Set directly: Security Nexus costs 8; how the Runner got the credits
    // is not what the test is about.
    s.runner.credits = 11;
    s = runnerInstall(s, "security-nexus-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    // Security Nexus: "When you encounter a piece of ice, you may have the
    // Corp trace[5]."
    return act(s, { type: "choose_option", optionId: "nexus-trace" });
  }
  const upTo = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);

  it.skip("j. a trace: the Corp may spend 0 up to all its credits (CR 10.8.2; filed, area 11)", () => {
    const s = nexusTrace();
    expect(s.trace).not.toBeNull();
    expect(s.corp.credits).toBeLessThanOrEqual(10);
    sweep(
      s,
      upTo(s.corp.credits).map((credits): Action => ({
        type: "boost_trace",
        credits,
      })),
    );
  });

  it("j. a trace: after the Corp spends, the Runner may spend 0 up to all its credits, then the trace resolves (CR 10.8.3)", () => {
    // The Corp spends 1, so what it may still spend is not what this test
    // is about (the Corp's spend is the test above).
    let s = act(nexusTrace(), { type: "boost_trace", credits: 1 });
    sweep(
      s,
      upTo(s.runner.credits).map((amount): Action => ({
        type: "spend_link",
        amount,
      })),
    );
    s = act(s, { type: "spend_link", amount: 0 });
    sweep(s, [{ type: "resolve_trace" }]);
  });
});

describe("the agreement check finds every legal move: access and what follows it (CR 7)", () => {
  it("k. Demolition Run accessing PAD Campaign with Imp, Carnivore and Cupellation: every way to trash or host it, or finish (CR 7.1.5)", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: [
        "imp",
        "carnivore",
        "cupellation",
        "demolition-run",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = toRunnerAction(s);
    // Set directly: the installs cost 7 and the event 2; how the Runner
    // got the credits is not what the test is about.
    s.runner.credits = 15;
    s = runnerInstall(s, "imp-1");
    s = runnerInstall(s, "carnivore-1");
    s = runnerInstall(s, "cupellation-1");
    // Demolition Run: "Run HQ or R&D."
    s = act(s, {
      type: "play_event",
      cardId: "demolition-run-1",
      serverId: "hq",
    });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = accessFromHq(s, "pad-campaign-1");
    // Imp: "place 2 virus counters on it".
    expect(s.cards["imp-1"]!.virusCounters).toBe(2);
    expect(s.runner.hand.length).toBeGreaterThanOrEqual(2);
    expect(s.runner.credits).toBeGreaterThanOrEqual(5);
    const pad = "pad-campaign-1";
    sweep(s, [
      // The basic trash ability: pay PAD Campaign's trash cost of 4.
      { type: "trash_accessed", cardId: pad },
      // Imp: "Hosted virus counter: Trash the card you are accessing."
      { type: "access_trash_with_virus", cardId: pad },
      // Demolition Run: "0[credit]: Trash the card you are accessing."
      { type: "access_trash_free", cardId: pad },
      // Cupellation: "1[credit]: Host the non-agenda card ... faceup".
      { type: "access_host_non_agenda_faceup", cardId: pad },
      // Carnivore: "Trash 2 cards from your grip: Trash the card ...".
      { type: "access_trash_from_grip" },
      { type: "finish_access" },
    ]);
  });

  it("l. accessing Hostile Takeover, the Runner steals it (CR 7.2.3)", () => {
    let s = newGame({ hq: ["hostile-takeover"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(s);
    s = must(s, { type: "basic_run", serverId: remote });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    sweep(s, [{ type: "steal_agenda", cardId: "hostile-takeover-1" }]);
  });

  it("m. accessing Edge of World behind 2 ice: the Corp's pay choice, then 2 core damage pending (CR 10.4.2, 9.9.4)", () => {
    let s = newGame({
      hq: ["edge-of-world", "ice-wall", "ice-wall"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "feedback-filter"],
    });
    s = corpInstall(s, "edge-of-world-1", "new");
    const remote = serverOf(s, "edge-of-world-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    s = corpInstall(s, "ice-wall-2", { ice: remote });
    s = toRunnerAction(s);
    // Feedback Filter can prevent core damage, so the damage waits.
    s = toRunnerAction(runnerInstall(s, "feedback-filter-1"));
    expect(s.corp.credits).toBeGreaterThanOrEqual(3);
    expect(s.runner.hand.length).toBeGreaterThanOrEqual(3);
    s = must(s, { type: "basic_run", serverId: remote });
    s = drive(s, (x) => !x.run);
    // Edge of World: "you may pay 3[credit]. If you do, do 1 core damage
    // for each piece of ice protecting this server."
    sweep(s, [
      { type: "choose_option", optionId: "pay" },
      { type: "choose_option", optionId: "decline" },
    ]);
    s = act(s, { type: "choose_option", optionId: "pay" });
    expect(s.pendingDamage).toMatchObject({ type: "core", remaining: 2 });
    sweep(s, [
      {
        type: "use_paid_ability",
        cardId: "feedback-filter-1",
        abilityId: "ff-core",
      },
      { type: "accept_damage" },
    ]);
  });

  it("n. Public Trail's tag pending: accept it, or Decoy (CR 9.9.4d)", () => {
    let s = newGame({ hq: ["public-trail"], grip: ["decoy"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "decoy-1");
    s = toRunnerAction(s);
    s = must(s, { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    s = toCorpAction(s);
    // Public Trail: "Give the Runner 1 tag unless they pay 8[credit]." The
    // Runner cannot pay 8.
    expect(s.runner.credits).toBeLessThan(8);
    s = play(s, "public-trail-1");
    expect(s.pendingTags?.remaining).toBe(1);
    sweep(s, [
      { type: "accept_tags" },
      {
        type: "use_paid_ability",
        cardId: "decoy-1",
        abilityId: "decoy-prevent-tag",
      },
    ]);
  });
});
