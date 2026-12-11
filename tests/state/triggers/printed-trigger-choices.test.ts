/**
 * TL-backfill-6: conditional abilities whose printed text sets who chooses,
 * what may be declined, and what one instruction does. Written from the CR
 * and the printed text only.
 *
 * - Hermes: "+1[mu]. Whenever an agenda is scored or stolen, add 1 unrezzed
 *   card to HQ."
 * - Apocalypse: "Play only if you made a successful run on HQ, R&D and
 *   Archives this turn. Trash all installed Corp cards. Turn all installed
 *   Runner cards facedown."
 * - CR 1.8.4: "Cards that are inactive are unable to affect the game or have
 *   most of their abilities used." CR 9.6.5b: "A conditional ability can only
 *   recognize its trigger condition occurring if the ability is active ..."
 * - Maglectric Rapid (748 Mod): "Whenever you make a successful run on HQ,
 *   you may trash this hardware to derez 1 installed Corp card."
 * - CR 8.1.3: "To derez a rezzed card is to turn it facedown."
 * - CR 9.6.9c: optional parts of an effect may be declined; the derez that
 *   follows the paid trash is not written as optional.
 * - Anthill Excavation Contract: "When you rez this asset, load 8[credit] onto
 *   it. When it is empty, trash it. When your turn begins, take 4[credit] from
 *   this asset and draw 1 card."
 * - Time Bomb: "Install only if you made a successful run on a central server
 *   this turn. When you install this hardware, place 1 power counter on it.
 *   When your turn begins, if there are 3 or more hosted power counters,
 *   trash this hardware and sabotage 3. Otherwise, place 1 power counter on
 *   this hardware."
 * - CR 9.11.3: "Usually, each sentence in the text of an ability forms a
 *   single instruction. After each instruction, an ability pauses its
 *   resolution to allow priority windows to open and other abilities to
 *   resolve. First, a checkpoint occurs ..."
 * - CR 10.12.1: "An instruction to 'sabotage N' directs the Corp to trash N
 *   cards collectively from HQ and the top of R&D." CR 10.12.2: "the Corp
 *   chooses which cards to trash from HQ and determines the remaining number
 *   of cards to be trashed from the top of R&D."
 * - CR 5.6.1d, 5.6.1e: the Corp's turn begins, then the Corp performs their
 *   mandatory draw.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";

/** Each state reached by answering the open choice one way. */
function eachAnswer(s: GameState): GameState[] {
  return (s.pendingChoice?.options ?? []).map((o) => {
    const r = applyAction(s, { type: "choose_option", optionId: o.id });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  });
}

const installedCorp = (s: GameState) => {
  const view = engineIdView(s, "corp");
  return view.servers.flatMap((x) => [...x.ice, ...x.root]);
};

/** Run on `server` and walk on passively to the first choice or the run's end. */
function runOn(s: GameState, server: string): GameState {
  s = act(s, { type: "basic_run", serverId: server as never });
  return passRun(s);
}

describe("Hermes: the Runner chooses an installed unrezzed card to add to HQ, and a facedown Hermes does nothing (CR 1.8.4, 9.6.5b)", () => {
  it("(control) when the Runner steals an agenda, the Runner chooses among the unrezzed installed cards, not the rezzed one, and the chosen card goes to HQ", () => {
    let s = newGame({
      hq: ["pad-campaign", "enigma", "ice-wall", "hostile-takeover"],
      grip: ["hermes"],
    });
    // Credits to install and rez: not under test.
    s.corp.credits = 20;
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = runnerInstall(s, "hermes-1");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "hostile-takeover-1", "new");
    const remote = serverOf(s, "hostile-takeover-1");
    s = runOn(toRunnerAction(s), remote);

    expect(engineIdView(s, "runner").self.scoreArea).toContain(
      "hostile-takeover-1",
    );
    expect(s.pendingChoice?.chooser).toBe("runner");
    const moved = eachAnswer(s).map((x) =>
      ["enigma-1", "ice-wall-1", "pad-campaign-1"].filter((id) =>
        x.corp.hand.includes(id),
      ),
    );
    expect(moved.map((m) => m.join()).sort()).toEqual([
      "enigma-1",
      "ice-wall-1",
    ]);
  });

  it("after Apocalypse turns Hermes facedown, stealing an agenda adds no card to HQ", () => {
    let s = newGame({
      hq: ["enigma"],
      rd: ["pad-campaign", "pad-campaign", "pad-campaign", "hostile-takeover"],
      grip: ["hermes", "apocalypse"],
    });
    s = toRunnerAction(s);
    // Credits to install and play: not under test.
    s.runner.credits = 20;
    s = runnerInstall(s, "hermes-1");
    s = toRunnerAction(endTurn(s));
    for (const server of ["hq", "rd", "archives"]) {
      s = runOn(s, server);
      expect(s.pendingChoice).toBeNull();
    }
    s = play(s, "apocalypse-1");
    // Setup check: Apocalypse turned Hermes facedown.
    expect(s.cards["hermes-1"]!.faceup).toBe(false);

    s = toCorpAction(endTurn(s));
    s = act(s, { type: "basic_draw" });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    const remote = serverOf(s, "hostile-takeover-1");
    s = toRunnerAction(s);
    const hq = engineIdView(s, "corp").self.handCount;
    s = runOn(s, remote);

    expect(engineIdView(s, "runner").self.scoreArea).toContain(
      "hostile-takeover-1",
    );
    expect(s.pendingChoice).toBeNull();
    expect(installedCorp(s).map((c) => c.id)).toContain("enigma-1");
    expect(engineIdView(s, "corp").self.handCount).toBe(hq);
  });
});

/** Two rezzed PAD Campaigns in remotes and Maglectric Rapid installed, at its trigger on a successful run on HQ. */
function maglectricAtTrigger(): GameState {
  let s = newGame({
    hq: ["pad-campaign", "pad-campaign"],
    grip: ["maglectric-rapid-748-mod"],
  });
  // Credits to install and rez: not under test.
  s.corp.credits = 20;
  s = corpInstall(s, "pad-campaign-1", "new");
  s = rez(s, "pad-campaign-1");
  s = corpInstall(s, "pad-campaign-2", "new");
  s = rez(s, "pad-campaign-2");
  s = toRunnerAction(s);
  s.runner.credits = 20;
  s = runnerInstall(s, "maglectric-rapid-748-mod-1");
  s = runOn(s, "hq");
  if (s.pendingChoice?.sourceId !== "maglectric-rapid-748-mod-1") {
    throw new Error("Maglectric Rapid did not trigger");
  }
  return s;
}

const rezzedPads = (s: GameState) =>
  installedCorp(s).filter((c) => c.id.startsWith("pad-campaign") && c.rezzed)
    .length;

describe("Maglectric Rapid: once the Runner trashes it, a card is derezzed with no decline (CR 8.1.3, 9.6.9c)", () => {
  it("(control) the Runner may decline: Maglectric Rapid stays installed and both PAD Campaigns stay rezzed", () => {
    const answers = eachAnswer(maglectricAtTrigger());
    const declined = answers.filter((x) =>
      x.runner.installed.includes("maglectric-rapid-748-mod-1"),
    );
    expect(declined.length).toBe(1);
    expect(declined[0]!.pendingChoice).toBeNull();
    expect(rezzedPads(declined[0]!)).toBe(2);
  });

  it("after the Runner trashes Maglectric Rapid, every answer derezzes exactly one PAD Campaign", () => {
    const trashed = eachAnswer(maglectricAtTrigger()).filter(
      (x) => !x.runner.installed.includes("maglectric-rapid-748-mod-1"),
    );
    expect(trashed.length).toBe(1);
    const s = trashed[0]!;
    expect(engineIdView(s, "runner").self.discardPile).toContain(
      "maglectric-rapid-748-mod-1",
    );
    const outcomes = s.pendingChoice ? eachAnswer(s) : [s];
    expect(outcomes.length).toBeGreaterThan(0);
    for (const x of outcomes) {
      expect(rezzedPads(x)).toBe(1);
    }
  });
});

/** Anthill Excavation Contract rezzed in a remote on the Corp's first turn, at the Runner's first action. */
function anthillBoard(): GameState {
  let s = newGame({
    hq: ["anthill-excavation-contract"],
    rd: ["pad-campaign", "pad-campaign", "pad-campaign", "pad-campaign"],
  });
  // Credits to rez: not under test.
  s.corp.credits = 5;
  s = corpInstall(s, "anthill-excavation-contract-1", "new");
  s = rez(s, "anthill-excavation-contract-1");
  return toRunnerAction(s);
}

const anthillRoot = (s: GameState) =>
  installedCorp(s).find((c) => c.id === "anthill-excavation-contract-1");

describe("Anthill Excavation Contract takes its last credits and draws as one instruction, then is trashed (CR 9.11.3)", () => {
  it("(control) on the Corp's next turn the Corp takes 4 credits and draws 1 card, and 4 credits stay on the asset", () => {
    const s = anthillBoard();
    const credits = s.corp.credits;
    const hq = s.corp.hand.length;
    const t = toCorpAction(endTurn(s));
    const view = engineIdView(t, "corp");
    expect(view.self.credits).toBe(credits + 4);
    // Anthill's draw and the mandatory draw (CR 5.6.1e).
    expect(view.self.handCount).toBe(hq + 2);
    expect(anthillRoot(t)?.hostedCredits).toBe(4);
  });

  it("on the turn after, the Corp takes the last 4 credits and still draws 1 card; only then is the empty asset trashed", () => {
    let s = toRunnerAction(toCorpAction(endTurn(anthillBoard())));
    const credits = s.corp.credits;
    const hq = s.corp.hand.length;
    s = toCorpAction(endTurn(s));
    const view = engineIdView(s, "corp");
    expect(view.self.credits).toBe(credits + 4);
    expect(view.self.handCount).toBe(hq + 2);
    expect(anthillRoot(s)).toBeUndefined();
    expect(view.self.discardPile).toContain("anthill-excavation-contract-1");
  });
});

/**
 * Play on passively from the Corp's action (each click takes a credit, the
 * Corp discards to hand size, each window is passed) until a choice opens
 * outside the discard step: the Runner's turn-begin choice, which `endTurn`
 * stops on with a throw.
 */
function untilChoice(s: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    if (s.pendingChoice && !s.timingKey.endsWith(".discard")) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "choose_option") ??
      legal.find((a) => a.type === "basic_gain_credit") ??
      legal.find((a) => a.type === "discard_to_hand_size") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`untilChoice: stuck at ${s.timingKey}`);
    const r = applyAction(s, next);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  return s;
}

/** Time Bomb installed after a successful run on Archives, R&D stocked. */
function timeBombBoard(): GameState {
  let s = newGame({
    rd: Array<string>(10).fill("pad-campaign"),
    grip: ["time-bomb"],
  });
  s = toRunnerAction(s);
  // Credits to install: not under test.
  s.runner.credits = 20;
  s = runOn(s, "archives");
  return runnerInstall(s, "time-bomb-1");
}

describe("Time Bomb is installed only after a central run, and trashes itself and sabotages 3 as one instruction (CR 9.11.3, 10.12)", () => {
  it("Time Bomb cannot be installed before a successful run on a central server this turn; it may be after one", () => {
    let s = toRunnerAction(newGame({ grip: ["time-bomb"] }));
    s.runner.credits = 20;
    const listed = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "basic_install" && a.cardId === "time-bomb-1",
      );
    expect(listed(s)).toBe(false);
    s = toRunnerAction(runOn(s, "archives"));
    expect(listed(s), "(control) after a successful run on Archives").toBe(
      true,
    );
  });

  it("(control) with fewer than 3 power counters, the Runner's turn begins with a counter placed and no sabotage", () => {
    let s = timeBombBoard();
    expect(s.cards["time-bomb-1"]!.powerCounters).toBe(1);
    const archives = s.corp.discardPile.length;
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(s.cards["time-bomb-1"]!.powerCounters).toBe(2);
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(s.cards["time-bomb-1"]!.powerCounters).toBe(3);
    expect(engineIdView(s, "runner").self.installed).toContain("time-bomb-1");
    expect(s.corp.discardPile.length).toBe(archives);
  });

  it("with 3 power counters, the Runner's turn begins with Time Bomb trashed and the Corp sabotaging 3: trashing 0 from HQ trashes the top 3 of R&D", () => {
    let s = timeBombBoard();
    s = toRunnerAction(endTurn(endTurn(s)));
    s = toRunnerAction(endTurn(endTurn(s)));
    s = untilChoice(toCorpAction(endTurn(s)));

    expect(engineIdView(s, "runner").self.discardPile).toContain("time-bomb-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const rd = s.corp.deck.slice(0, 3);
    const deckCount = s.corp.deck.length;
    s = act(s, { type: "resolve_sabotage", hqCardIds: [] });
    const view = engineIdView(s, "corp");
    expect(view.self.deckCount).toBe(deckCount - 3);
    expect(view.self.discardPile).toEqual(expect.arrayContaining(rd));
  });
});
