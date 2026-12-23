/**
 * The encountered ice leaves the Runner's position during the encounter:
 * it is trashed (CR 6.2.7c, 8.5.10), swapped with a card from HQ by Project
 * Yagi-Uda (CR 8.5.10, 6.2.7e; decided 2026-11-29), or swapped onto
 * Awakening Center by Tāo Salonga (CR 6.2.7c; Nathaniel's decision
 * 2026-12-07). In each the encounter ends, the run goes on, and the ice
 * now in the Runner's position is not passed or encountered. Written from
 * the rules and the printed text alone (TL-backfill-6); each game is set up
 * by legal actions (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  score,
  serverOf,
  startRun,
  toCorpAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/**
 * During a run, pass each window (and continue the run) until `find` picks
 * a legal action, and take it. `act` stops at a run; this walks one.
 */
function takeInRun(
  s: GameState,
  find: (a: Action, s: GameState) => boolean,
): GameState {
  for (let i = 0; i < 40; i++) {
    const legal = legalActions(s);
    const wanted = legal.find((a) => find(a, s));
    if (wanted) return apply(s, wanted);
    if (s.pendingChoice || !s.run) break;
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) break;
    s = apply(s, next);
  }
  throw new Error(`no such action in the run (at ${s.timingKey})`);
}

/**
 * Pass on through the run (each window passed, the run continued) until
 * `stop` holds, a choice opens, a breach begins or the run ends.
 */
function walk(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 40 && s.run; i++) {
    if (stop(s) || s.pendingChoice || s.run.breaching) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`walk: no passive step at ${s.timingKey}`);
    s = apply(s, next);
  }
  return s;
}

const approaching = (s: GameState) => s.run?.phase === "approach_ice";

const choose = (s: GameState, optionId: string) =>
  act(s, { type: "choose_option", optionId });

describe("the encountered ice is trashed: the encounter ends, the Runner does not pass it, and the run goes on (CR 6.2.7c, 8.5.10, 6.9.4a)", () => {
  // Knifed: "Run any server. The first time you fully break a barrier
  // during that run, trash that barrier."
  // K. P. Lynn: "Whenever the Runner passes all of the ice protecting this
  // server, they must take 1 tag or end the run."

  /** K. P. Lynn, rezzed, in a remote protected only by Ice Wall; the Runner has Corroder. */
  function lynnRemote(): { s: GameState; server: ReturnType<typeof serverOf> } {
    let s = newGame({
      hq: ["k-p-lynn", "ice-wall"],
      grip: ["corroder", "knifed"],
    });
    s = corpInstall(s, "k-p-lynn-1", "new");
    const server = serverOf(s, "k-p-lynn-1");
    s = corpInstall(s, "ice-wall-1", { ice: server });
    s = rez(s, "k-p-lynn-1");
    s = endTurn(s);
    // Credits are not what these tests are about.
    s.runner.credits = 10;
    s = runnerInstall(s, "corroder-1");
    return { s, server };
  }

  it("Knifed trashes Ice Wall once Corroder breaks it: K. P. Lynn does not fire, and the Runner breaches the server (CR 6.2.7c, 6.9.4a)", () => {
    const setup = lynnRemote();
    const server = setup.server;
    let s = setup.s;
    s = act(s, { type: "play_event", cardId: "knifed-1", serverId: server });
    s = takeInRun(s, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1");
    s = takeInRun(
      s,
      (a, x) =>
        x.run?.phase === "encounter_ice" &&
        a.type === "break_subroutine" &&
        a.breakerId === "corroder-1",
    );
    s = walk(s);
    expect(engineIdView(s, "runner").opponent.discardPileFaceup).toContain(
      "ice-wall-1",
    );
    // No ice was passed, so K. P. Lynn offers no "take 1 tag or end the run".
    expect(s.pendingChoice?.sourceId).not.toBe("k-p-lynn-1");
    // The run goes on to the server.
    expect(engineIdView(s, "runner").run?.breaching).toBeTruthy();
    expect(s.runner.tags).toBe(0);
  });

  it("control: Corroder breaks Ice Wall on a plain run and the Runner passes it: K. P. Lynn fires (CR 6.9.4a)", () => {
    const setup = lynnRemote();
    const server = setup.server;
    let s = setup.s;
    s = startRun(s, server, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = walk(s);
    expect(s.pendingChoice?.sourceId).toBe("k-p-lynn-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
  });
});

describe("Project Yagi-Uda swaps the encountered ice with a card from HQ: the encounter ends, the ice swapped in is not passed, and the Runner moves on (CR 8.5.10, 6.2.7e)", () => {
  // Project Yagi-Uda: "When you score this agenda, place 1 agenda counter
  // on it for each hosted advancement counter past 3. Hosted agenda
  // counter: Swap 1 card from HQ with 1 card in the root of or protecting
  // the attacked server. The Runner may jack out. Use this ability only
  // during a run."
  // Bravado: "Run a server protected by ice. When that run ends, gain
  // 6[credit] plus 1[credit] for each piece of ice you passed during that
  // run."

  /**
   * Archives is protected by Ice Wall (outermost) and Enigma; the Corp has
   * scored Project Yagi-Uda with 4 advancement counters (1 agenda counter)
   * and holds Wall of Static. The Runner has Corroder installed, plays
   * Bravado on Archives and encounters Ice Wall.
   */
  function encounterOnArchives(): GameState {
    let s = newGame({
      hq: ["enigma", "ice-wall", "project-yagi-uda", "wall-of-static"],
      grip: ["corroder", "bravado"],
    });
    // Credits are not what these tests are about.
    s.corp.credits = 10;
    s = corpInstall(s, "enigma-1", { ice: "archives" });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = corpInstall(s, "project-yagi-uda-1", "new");
    s = toCorpAction(endTurn(s));
    for (let i = 0; i < 3; i++) s = advance(s, "project-yagi-uda-1");
    s = toCorpAction(endTurn(s));
    s = advance(s, "project-yagi-uda-1");
    s = score(s, "project-yagi-uda-1");
    // The Corp's identity offers to add a card from Archives to HQ: declined.
    s = choose(s, "decline");
    s = endTurn(s);
    s.runner.credits = 10;
    s.corp.credits = 10;
    s = runnerInstall(s, "corroder-1");
    s = act(s, {
      type: "play_event",
      cardId: "bravado-1",
      serverId: "archives",
    });
    s = takeInRun(s, (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1");
    return walk(s, (x) => x.run?.phase === "encounter_ice");
  }

  it("the Corp swaps Wall of Static in for the encountered Ice Wall: the Runner next approaches Enigma, and Bravado pays for 1 piece of ice passed (CR 8.5.10, 6.2.7e)", () => {
    let s = encounterOnArchives();
    s = takeInRun(
      s,
      (a, x) =>
        x.run?.phase === "encounter_ice" &&
        a.type === "use_paid_ability" &&
        a.cardId === "project-yagi-uda-1",
    );
    const swap = s.pendingChoice?.options.find(
      (o) => o.id.includes("wall-of-static-1") && o.id.includes("ice-wall-1"),
    );
    expect(
      swap,
      "the swap of Wall of Static with Ice Wall is offered",
    ).toBeDefined();
    s = apply(s, { type: "choose_option", optionId: swap!.id });
    // "The Runner may jack out.": they continue.
    s = apply(s, { type: "choose_option", optionId: "continue" });
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:hq");
    const credits = s.runner.credits;
    s = walk(s, approaching);
    const view = engineIdView(s, "runner");
    const archivesIce = view.servers.find((x) => x.id === "archives")!.ice;
    expect(archivesIce.map((i) => i.id)).toEqual([
      "wall-of-static-1",
      "enigma-1",
    ]);
    expect(view.run?.phase).toBe("approach_ice");
    expect(view.run?.position).toBe(1);
    s = passRun(s);
    // Only Enigma was passed: 6 + 1.
    expect(s.runner.credits - credits).toBe(7);
  });

  it("control: the Runner breaks Ice Wall with Corroder and passes both pieces of ice: Bravado pays 6 + 2 (CR 6.9.4a)", () => {
    let s = encounterOnArchives();
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    const credits = s.runner.credits;
    s = passRun(s);
    expect(s.run).toBeNull();
    expect(s.runner.credits - credits).toBe(8);
  });
});

describe("Tāo Salonga swaps the encountered ice onto Awakening Center: the encounter ends and the run continues from the same position, where the other ice now is (CR 6.2.7c; decided 2026-12-07)", () => {
  // Tāo Salonga: Telepresence Magician: "Whenever an agenda is scored or
  // stolen, you may swap 2 installed pieces of ice."
  // Awakening Center: "You can install bioroid ice onto this upgrade at no
  // install cost." Ruling (2021-10-11): the swap onto Awakening Center is
  // legal only for a rezzed bioroid.
  // Hades Shard: "[trash]: Breach Archives. You cannot access cards in the
  // root of Archives during this breach."

  it("the Runner steals Hostile Takeover from Archives during the encounter with Eli 1.0 and swaps Eli 1.0 with the Eli 1.0 hosted on Awakening Center: the Runner next approaches Enigma (CR 6.2.7c)", () => {
    // The Corp discards to hand size at the end of its turn, the cards last
    // added to HQ (the card it drew, then Hostile Takeover) going to
    // Archives (CR 5.6.4).
    let s = newGame({
      hq: [
        "eli-1-0",
        "enigma",
        "awakening-center",
        "eli-1-0",
        "ice-wall",
        "ice-wall",
        "ice-wall",
        "ice-wall",
        "hostile-takeover",
      ],
      grip: ["hades-shard"],
      runnerIdentity: "tao-salonga-telepresence-magician",
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "awakening-center-1", "new");
    s = rez(s, "awakening-center-1");
    s = act(s, {
      type: "basic_install",
      cardId: "eli-1-0-2",
      destination: { kind: "host_upgrade", hostId: "awakening-center-1" },
    });
    s = endTurn(s);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("corp:archives");
    // Credits are not what this test is about.
    s.runner.credits = 10;
    s = runnerInstall(s, "hades-shard-1");
    s = endTurnThroughTurnBegins(s);
    s.corp.credits = 10;
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    s = takeInRun(
      s,
      (a) => a.type === "use_paid_ability" && a.cardId === "hades-shard-1",
    );
    s = takeInRun(
      s,
      (a) => a.type === "access_card" && a.cardId === "hostile-takeover-1",
    );
    s = apply(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = apply(s, {
      type: "choose_option",
      optionId: optionWith(s, "eli-1-0-1"),
    });
    s = apply(s, {
      type: "choose_option",
      optionId: optionWith(s, "eli-1-0-2"),
    });
    const swapped = engineIdView(s, "runner");
    expect(
      swapped.servers.find((x) => x.id === "hq")!.ice.map((i) => i.id),
    ).toEqual(["eli-1-0-2", "enigma-1"]);
    expect(s.cards["eli-1-0-1"]!.zone).toBe("hosted:awakening-center-1");
    // The run goes on (Eli 1.0's "End the run." does not resolve), and the
    // Runner next approaches the ice inward of their position.
    // The Runner finishes the Hades Shard breach of Archives.
    s = finishBreach(s);
    s = walk(s, approaching);
    const view = engineIdView(s, "runner");
    expect(view.run?.phase).toBe("approach_ice");
    expect(view.run?.position).toBe(1);
    expect(view.servers.find((x) => x.id === "hq")!.ice[1]!.id).toBe(
      "enigma-1",
    );
  });
});

/** Access each card the breach in progress offers, then finish it, taking nothing. */
function finishBreach(s: GameState): GameState {
  for (let i = 0; i < 20 && s.run?.breaching; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`finishBreach: no step at ${s.timingKey}`);
    s = apply(s, next);
  }
  return s;
}

/** The id of the open choice's option naming `cardId`. */
function optionWith(s: GameState, cardId: string): string {
  const option = s.pendingChoice?.options.find((o) => o.id.includes(cardId));
  if (!option) {
    throw new Error(
      `no option naming ${cardId}: ${(s.pendingChoice?.options ?? []).map((o) => o.id).join(", ")}`,
    );
  }
  return option.id;
}

/**
 * End the Runner's turn and play to the Corp's first action, answering the
 * one-option "Continue" choice the Corp's default card opens as the Corp's
 * turn begins (not what this test is about).
 */
function endTurnThroughTurnBegins(s: GameState): GameState {
  try {
    return toCorpAction(endTurn(s));
  } catch {
    // endTurn throws at the open choice; play there by hand.
  }
  for (let i = 0; i < 60 && !s.pendingChoice; i++) {
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "pass_window") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size");
    if (!next) throw new Error(`no passive step at ${s.timingKey}`);
    s = apply(s, next);
  }
  return toCorpAction(choose(s, "continue"));
}
