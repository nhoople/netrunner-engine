/**
 * TL-rulings batch g3: ice that moves during a run, approaching ice again,
 * and objects (CR 1.12, 4.9, 6.2, 6.5.8). Expected values come from the
 * Comprehensive Rules (v26.03) and the printed text quoted at each test.
 *
 * Each run here is walked with `applyAction` on the listed actions only:
 * every priority window is passed, the Runner does not jack out, the Corp
 * rezzes only the ice a test names, and each choice is answered by the test.
 * The walk records the ice the Runner approaches (the ice in their position,
 * CR 6.9.2), the cards they access, and every choice offered on the way.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  score,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { atRunnerAction, drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

interface Walked {
  s: GameState;
  /** Each approach, by the ice approached, in order (CR 6.9.2). */
  approached: string[];
  /** The cards accessed, in order (CR 7.1). */
  accessed: string[];
  /** Every choice offered: its source and option ids. */
  choices: { source: string; options: string[] }[];
  /** Times each paid ability was offered, by `card/ability`. */
  offered: Map<string, number>;
}

interface WalkOptions {
  /** Ice the Corp rezzes the first time a rez of it is listed (CR 6.9.2b). */
  rez?: readonly string[];
  /** The option to take at an open choice; undefined fails the walk. */
  answer?: (s: GameState) => string | undefined;
  /** An action to take when listed, before the passive steps. */
  prefer?: (legal: readonly Action[], s: GameState) => Action | undefined;
}

function apply(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

/** Walk the run in progress to its end (see the file header). */
function walkRun(s: GameState, options: WalkOptions = {}): Walked {
  const rez = new Set(options.rez ?? []);
  const out: Walked = {
    s,
    approached: [],
    accessed: [],
    choices: [],
    offered: new Map(),
  };
  let lastApproach: string | null = null;
  for (let i = 0; i < 300 && s.run; i++) {
    const run = s.run;
    const approaching =
      run.phase === "approach_ice" && run.position !== null
        ? (s.servers[run.attackedServerId]?.ice[run.position] ?? null)
        : null;
    if (approaching && approaching !== lastApproach) {
      out.approached.push(approaching);
    }
    lastApproach = approaching;
    if (s.pendingChoice) {
      const choice = s.pendingChoice;
      out.choices.push({
        source: choice.sourceId,
        options: choice.options.map((o) => o.id),
      });
      // The default Runner program's breach prompt is answered "breach".
      const optionId =
        options.answer?.(s) ??
        choice.options.find((o) => o.id === "breach")?.id;
      if (!optionId) {
        throw new Error(
          `walkRun: no answer for ${choice.sourceId} (${choice.options.map((o) => o.id).join(", ")})`,
        );
      }
      s = apply(s, { type: "choose_option", optionId });
      continue;
    }
    const legal = legalActions(s);
    for (const a of legal) {
      if (a.type === "use_paid_ability") {
        const key = `${a.cardId}/${a.abilityId}`;
        out.offered.set(key, (out.offered.get(key) ?? 0) + 1);
      }
    }
    const rezNow = legal.find((a) => a.type === "rez_ice" && rez.has(a.cardId));
    if (rezNow && rezNow.type === "rez_ice") rez.delete(rezNow.cardId);
    const of = (type: Action["type"]) => legal.find((a) => a.type === type);
    const next =
      rezNow ??
      options.prefer?.(legal, s) ??
      of("access_card") ??
      // An accessed agenda is stolen (CR 7.2.3).
      of("steal_agenda") ??
      of("finish_access") ??
      of("finish_breach") ??
      of("continue_run") ??
      of("pass_window");
    if (!next) {
      throw new Error(
        `walkRun: no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    if (next.type === "access_card") {
      const result = applyAction(s, next);
      if (!result.ok) throw new Error(`access_card: ${result.error}`);
      out.accessed.push(result.accessedCardId ?? next.cardId);
      s = result.state;
      continue;
    }
    s = apply(s, next);
  }
  if (s.run) throw new Error(`walkRun: the run did not end (${s.timingKey})`);
  out.s = s;
  return out;
}

/** Answer with the first listed option whose id is one of `ids`. */
const answerWith =
  (...ids: string[]) =>
  (s: GameState): string | undefined =>
    ids.find((id) => s.pendingChoice?.options.some((o) => o.id === id));

/** The ice protecting `server` in a seat's view, outermost first. */
function viewIce(s: GameState, server: string): (string | null)[] {
  const view = engineIdView(s, "runner");
  return view.servers.find((x) => x.id === server)?.ice.map((i) => i.id) ?? [];
}

describe("TL-rulings g3: ice that moves during a run (CR 6.2)", () => {
  it("G3-1: Tributary moved at run begin is approached first on HQ, then Ice Wall; R&D loses it; a second run that turn gets no offer (CR 6.9.1c, 6.9.1d, 6.2.2a)", () => {
    // Tributary: "The first time each turn a run begins, you may move this
    // ice to the outermost position protecting the attacked server. (The
    // Runner will approach this ice.)"
    let s = newGame({ hq: ["tributary", "ice-wall"] });
    s = corpInstall(s, "tributary-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    // Turn 1: the Runner runs R&D so the Corp can rez Tributary (CR 6.9.2b);
    // the Corp declines Tributary's optional subroutines.
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = walkRun(s, {
      rez: ["tributary-1"],
      answer: answerWith("skip-draw", "choose-cards-done"),
    }).s;
    expect(s.cards["tributary-1"]!.rezzed).toBe(true);
    s = toRunnerAction(endTurn(s));

    // Turn 2: the first run this turn begins on HQ (CR 6.9.1c).
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.pendingChoice?.sourceId).toBe("tributary-1");
    s = act(s, { type: "choose_option", optionId: "move" });
    // CR 6.2.2a: outward from Ice Wall; R&D has no ice left.
    expect(viewIce(s, "hq")).toEqual(["tributary-1", "ice-wall-1"]);
    expect(viewIce(s, "rd")).toEqual([]);
    // CR 6.9.1d: the Runner's position is the outermost ice, Tributary.
    const view = engineIdView(s, "runner");
    expect(view.run?.attackedServerId).toBe("hq");
    expect(view.run?.position).toBe(0);

    const walked = walkRun(s, {
      answer: answerWith("skip-draw", "choose-cards-done"),
    });
    // CR 6.2.5b: Tributary, then Ice Wall, each once.
    expect(walked.approached).toEqual(["tributary-1", "ice-wall-1"]);
    s = walked.s;

    // A second run this turn: Tributary's "first time each turn" is spent.
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(s.pendingChoice?.sourceId).not.toBe("tributary-1");
  });

  it("G3-4: Sand Storm moves to HQ's outermost position and is trashed; the run goes on on HQ, and the Runner approaches and encounters Ice Wall (CR 6.2.7d, 6.2.7c, 6.2.4, 6.2.5b)", () => {
    // Sand Storm: "If this ice is installed, move it to the outermost
    // position protecting another server. (The run continues from this new
    // position.) Trash this ice."
    let s = newGame({ hq: ["sand-storm", "ice-wall"] });
    s = corpInstall(s, "sand-storm-1", "new");
    const remote = serverOf(s, "sand-storm-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: remote });
    const walked = walkRun(s, {
      rez: ["sand-storm-1", "ice-wall-1"],
      answer: answerWith("bullfrog:hq"),
    });
    s = walked.s;
    // The run went on on HQ from Sand Storm's new position, then inward to
    // Ice Wall (CR 6.2.7d, 6.2.5b); Ice Wall's "End the run." ended it
    // before any breach.
    expect(walked.approached).toEqual(["sand-storm-1", "ice-wall-1"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(walked.accessed).toEqual([]);
    expect(s.corp.discardPile).toContain("sand-storm-1");
    expect(viewIce(s, "hq")).toEqual(["ice-wall-1"]);
  });

  it("G3-4 control: with Ice Wall left unrezzed, the Runner passes it and breaches HQ (CR 6.2.5b)", () => {
    let s = newGame({ hq: ["sand-storm", "ice-wall"] });
    s = corpInstall(s, "sand-storm-1", "new");
    const remote = serverOf(s, "sand-storm-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: remote });
    const walked = walkRun(s, {
      rez: ["sand-storm-1"],
      answer: answerWith("bullfrog:hq"),
    });
    expect(walked.approached).toEqual(["sand-storm-1", "ice-wall-1"]);
    expect(walked.accessed).toHaveLength(1);
    expect(walked.s.corp.discardPile).toContain("sand-storm-1");
  });

  // TL-rulings finding: Formicary's approach ability rezzes it and moves it to HQ's innermost position with the Runner, but the Runner never encounters it; the run goes straight to the breach and its subroutine never resolves (no 2 net damage), CR 6.2.8a, 6.2.2b (filed, cut C)
  it.skip("G3-5: Formicary rezzed at the approach to HQ moves to HQ's innermost position and is encountered; the Runner suffers 2 net damage, breaches HQ without meeting Ice Wall again, and Formicary does not move again (CR 6.2.5c, 6.2.2b, 6.2.8a, 6.2.4; filed, cut C)", () => {
    // Formicary: "Whenever the Runner approaches a server, you may rez this
    // ice. If you do, move this ice to the innermost position protecting the
    // approached server. The Runner moves to this ice and encounters it."
    // "[subroutine] End the run unless the Runner suffers 2 net damage."
    let s = newGame({
      hq: ["formicary", "ice-wall"],
      grip: ["corroder", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "formicary-1", "new");
    const remote = serverOf(s, "formicary-1");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    const before = snapshot(s);
    let formicaryUsed = 0;
    const walked = walkRun(s, {
      rez: ["ice-wall-1"],
      prefer: (legal) => {
        const brk = legal.find(
          (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
        );
        if (brk) return brk;
        const form = legal.find(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === "formicary-1" &&
            a.abilityId === "formicary-approach",
        );
        if (form && formicaryUsed === 0) {
          formicaryUsed++;
          return form;
        }
        return undefined;
      },
      // The Runner suffers the 2 net damage rather than end the run.
      answer: (x) =>
        x.pendingChoice?.options.find((o) => /damage/i.test(o.label))?.id ??
        answerWith("breach")(x),
    });
    s = walked.s;
    expect(formicaryUsed).toBe(1);
    // CR 6.2.2b: Formicary is HQ's innermost ice; the remote has none.
    expect(viewIce(s, "hq")).toEqual(["ice-wall-1", "formicary-1"]);
    expect(viewIce(s, remote)).toEqual([]);
    // CR 6.2.8a: moved to Formicary and encountering it, not approaching it;
    // Ice Wall is approached once only.
    expect(walked.approached).toEqual(["ice-wall-1"]);
    // Formicary's subroutine: 2 net damage, 2 grip cards to the heap.
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "runner.discardPile.length": 2,
    });
    // Past Formicary the Runner approaches HQ again: Formicary is rezzed,
    // so "you may rez this ice. If you do, ..." cannot move it again.
    expect(walked.offered.get("formicary-1/formicary-approach") ?? 0).toBe(1);
    expect(walked.accessed).toHaveLength(1);
  });

  it("G3-8: Rook stays hosted on Builder when Builder moves to R&D; R&D's Ice Wall then costs 3 to rez and HQ's costs 1 (CR 1.12.4, 6.2.2a)", () => {
    // Rook: "While this program is hosted on ice, the rez cost of each piece
    // of ice protecting this server is increased by 2."
    // Builder: "[click]: Move this piece of ice to the outermost position
    // protecting any server."
    let s = newGame({
      hq: ["builder", "ice-wall", "ice-wall"],
      grip: ["rook"],
    });
    // Credits for the rezzes; how the Corp got them is not the point.
    s.corp.credits = 10;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "builder-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    // The Runner runs HQ so the Corp can rez Builder (CR 6.9.2b).
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    const firstAdvance = (x: GameState) =>
      x.pendingChoice?.options.find((o) => o.id.startsWith("badv:"))?.id ??
      answerWith("breach")(x);
    s = walkRun(s, { rez: ["builder-1"], answer: firstAdvance }).s;
    s = runnerInstall(s, "rook-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "rook-1",
      abilityId: "rook-host",
    });
    s = act(s, { type: "choose_option", optionId: "host:builder-1" });
    s = endTurn(s);

    // The Corp moves Builder to R&D: the same object in the same zone
    // (CR 1.12.4), with Rook still hosted on it.
    s = act(s, {
      type: "use_paid_ability",
      cardId: "builder-1",
      abilityId: "builder-move",
    });
    s = act(s, { type: "choose_option", optionId: "builder:rd" });
    expect(viewIce(s, "rd")).toEqual(["builder-1", "ice-wall-2"]);
    expect(viewIce(s, "hq")).toEqual(["ice-wall-1"]);
    const builderView = engineIdView(s, "corp")
      .servers.find((x) => x.id === "rd")
      ?.ice.find((i) => i.id === "builder-1");
    expect(builderView?.hostedCards.map((c) => c.id)).toEqual(["rook-1"]);

    // R&D's Ice Wall: 1 + 2 (Rook on R&D's ice).
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "rd" });
    const beforeRd = snapshot(s);
    s = walkRun(s, { rez: ["ice-wall-2"], answer: firstAdvance }).s;
    expect(s.cards["ice-wall-2"]!.rezzed).toBe(true);
    expectStateDelta(beforeRd, s, { "corp.credits": -3 });
    // HQ's Ice Wall: 1, Rook no longer on HQ's ice.
    s = act(s, { type: "basic_run", serverId: "hq" });
    const beforeHq = snapshot(s);
    s = walkRun(s, { rez: ["ice-wall-1"] }).s;
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expectStateDelta(beforeHq, s, { "corp.credits": -1 });
  });
});

describe("TL-rulings g3: approaching ice again (CR 6.2.8, 6.5.8)", () => {
  it("G3-2: two Code Replicators trashed on one pass of Tithe make the Runner approach Tithe once more, not twice; Tithe's subroutines resolve twice in all (CR 9.2.8a, 6.2.8a, 6.2.8d)", () => {
    // Code Replicator: "Whenever the Runner passes a rezzed piece of ice
    // protecting this server, you may trash this upgrade. If you do, the
    // Runner must approach that ice again. They may jack out."
    // Tithe: "Do 1 net damage." "Gain 1[credit]."
    let s = newGame({
      hq: ["code-replicator", "code-replicator", "tithe"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    // Credits for the rezzes; how the Corp got them is not the point.
    s.corp.credits = 10;
    s = corpInstall(s, "code-replicator-1", { root: "hq" });
    s = act(s, { type: "rez_asset", cardId: "code-replicator-1" });
    s = corpInstall(s, "code-replicator-2", { root: "hq" });
    s = act(s, { type: "rez_asset", cardId: "code-replicator-2" });
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    const before = snapshot(s);
    // The Corp trashes every Code Replicator it is offered; the Runner stays in.
    const walked = walkRun(s, {
      rez: ["tithe-1"],
      answer: answerWith("accept", "continue", "breach"),
    });
    s = walked.s;
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["code-replicator-1", "code-replicator-2"]),
    );
    expect(walked.approached).toEqual(["tithe-1", "tithe-1"]);
    // Tithe resolved twice: 2 net damage, and the Corp gains 2 after paying 1 to rez.
    expectStateDelta(before, s, {
      "runner.hand.length": -2,
      "corp.credits": 1,
    });
  });

  // TL-rulings finding: after Cell Portal moves the Runner back to R&D's outermost ice, the second encounter with Ice Wall is bypassed too; Inside Job bypasses only the first encounter of the run, so Ice Wall should end the run, CR 6.5.8a, 6.2.8b (filed, area 11)
  it.skip("G3-10: Inside Job bypasses only the first encounter; after Cell Portal sends the Runner back, Ice Wall ends the run and nothing is stolen (CR 6.2.8b, 6.5.8a; filed, area 11)", () => {
    // Inside Job: "Run any server. The first time you encounter a piece of
    // ice during that run, bypass it."
    // Cell Portal: "The Runner moves to the outermost position of the
    // attacked server. They may jack out. Derez this ice."
    let s = newGame({
      hq: ["cell-portal", "ice-wall"],
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["inside-job"],
    });
    // Credits for the rezzes; how the Corp got them is not the point.
    s.corp.credits = 10;
    s = corpInstall(s, "cell-portal-1", { ice: "rd" });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    expect(s.corp.deck[0]).toBe("hostile-takeover-1");
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: "rd",
    });
    const walked = walkRun(s, {
      rez: ["ice-wall-1", "cell-portal-1"],
      answer: answerWith("continue", "breach"),
    });
    s = walked.s;
    expect(walked.approached).toEqual([
      "ice-wall-1",
      "cell-portal-1",
      "ice-wall-1",
    ]);
    // Ice Wall's "End the run." resolved: no breach, nothing stolen.
    expect(walked.accessed).toEqual([]);
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-1");
  });
});

describe("TL-rulings g3: objects and removed cards (CR 1.12, 4.9)", () => {
  // TL-rulings finding: Bravado counts Tithe twice when the Runner passes it twice in one run (gains 8, not 7); its "each piece of ice you passed" counts each distinct ice object, CR 1.12.6 example 1 (filed, cut C)
  it.skip("G3-9: Bravado counts Tithe once though it was passed twice in the run, giving 7 credits, not 8 (CR 1.12.6; filed, cut C)", () => {
    // Bravado: "Run a server protected by ice. When that run ends, gain
    // 6[credit] plus 1[credit] for each piece of ice you passed during that
    // run." CR 1.12.6 example: Bravado counts "each distinct ice object".
    let s = newGame({
      hq: ["code-replicator", "tithe"],
      grip: ["bravado", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "code-replicator-1", { root: "hq" });
    s = act(s, { type: "rez_asset", cardId: "code-replicator-1" });
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    s = toRunnerAction(s);
    const before = snapshot(s);
    s = act(s, { type: "play_event", cardId: "bravado-1", serverId: "hq" });
    const walked = walkRun(s, {
      rez: ["tithe-1"],
      answer: answerWith("accept", "continue", "breach"),
    });
    s = walked.s;
    expect(walked.approached).toEqual(["tithe-1", "tithe-1"]);
    expect(s.corp.discardPile).toContain("code-replicator-1");
    // Pay 3 to play, gain 6 + 1 (one distinct ice object passed).
    expectStateDelta(before, s, { "runner.credits": -3 + 7 });
  });

  /**
   * From the Corp's first action: Out of the Ashes and Paperclip reach the
   * heap (Out of the Ashes played; Paperclip discarded to hand size), the
   * Corp installs Chronos Project, advances it to 3 and, when `scoreIt`,
   * scores it, then installs Ice Wall on HQ and ends its turn. Returns the
   * state at the Runner's turn begin, stopping at a choice there.
   */
  function heapThenChronos(scoreIt: boolean): GameState {
    let s = newGame({
      hq: ["chronos-project", "ice-wall"],
      grip: [
        "out-of-the-ashes",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "retrieval-run",
      ],
      stack: ["paperclip"],
    });
    s = corpInstall(s, "chronos-project-1", "new");
    s = advance(s, "chronos-project-1");
    s = advance(s, "chronos-project-1");
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "out-of-the-ashes-1",
      serverId: "archives",
    });
    s = walkRun(s).s;
    s = act(s, { type: "basic_draw" });
    // Six cards at the end of the turn: Paperclip, drawn last, is discarded.
    s = endTurn(s);
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["out-of-the-ashes-1", "paperclip-1"]),
    );
    s = advance(s, "chronos-project-1");
    if (scoreIt) {
      s = score(s, "chronos-project-1");
      // The default Corp identity's own score offer is declined.
      s = act(s, { type: "choose_option", optionId: "decline" });
    }
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    return drive(s, atRunnerAction);
  }

  const declineAll = answerWith("decline", "breach");

  it("G3-3: once Chronos Project removes the heap from the game, Out of the Ashes offers no run, Paperclip no install, and Retrieval Run does not list Paperclip (CR 4.9.4, 4.9.5)", () => {
    // Chronos Project: "When you score this agenda, the Runner removes all
    // cards in the heap from the game."
    let s = heapThenChronos(true);
    expect(s.removedFromGame).toEqual(
      expect.arrayContaining(["out-of-the-ashes-1", "paperclip-1"]),
    );
    // Out of the Ashes: "When your turn begins, if Out of the Ashes is in
    // your heap, you may remove it from the game to make a run."
    expect(s.pendingChoice?.sourceId).not.toBe("out-of-the-ashes-1");
    expect(s.timingKey).toBe("runner.takeAction");
    // Paperclip: "Whenever you encounter a barrier, you may install this
    // program from your heap."
    s = act(s, { type: "basic_run", serverId: "hq" });
    const barrier = walkRun(s, { rez: ["ice-wall-1"], answer: declineAll });
    expect(barrier.choices.map((c) => c.source)).not.toContain("paperclip-1");
    s = barrier.s;
    // Retrieval Run: "you may install 1 program from your heap".
    s = act(s, {
      type: "play_event",
      cardId: "retrieval-run-1",
      serverId: "archives",
    });
    const retrieval = walkRun(s, {
      answer: (x) =>
        x.pendingChoice?.options.find((o) => !o.id.includes("paperclip"))?.id,
    });
    expect(retrieval.choices.flatMap((c) => c.options).join(" ")).not.toContain(
      "paperclip-1",
    );
    expect(retrieval.s.runner.installed).not.toContain("paperclip-1");
  });

  it("G3-3 control: with Chronos Project not scored, Out of the Ashes, Paperclip and Retrieval Run each offer their card from the heap (CR 4.9.4)", () => {
    let s = heapThenChronos(false);
    expect(s.pendingChoice?.sourceId).toBe("out-of-the-ashes-1");
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = drive(s, atRunnerAction);
    s = act(s, { type: "basic_run", serverId: "hq" });
    const barrier = walkRun(s, { rez: ["ice-wall-1"], answer: declineAll });
    expect(barrier.choices.map((c) => c.source)).toContain("paperclip-1");
    s = barrier.s;
    s = act(s, {
      type: "play_event",
      cardId: "retrieval-run-1",
      serverId: "archives",
    });
    const retrieval = walkRun(s, {
      answer: (x) =>
        x.pendingChoice?.options.find((o) => o.id.includes("paperclip"))?.id ??
        x.pendingChoice?.options[0]?.id,
    });
    expect(retrieval.choices.flatMap((c) => c.options).join(" ")).toContain(
      "paperclip-1",
    );
  });

  it("G3-11: Simulchip may reinstall the Datasucker trashed to pay its cost, for 0 credits and with no virus counters; Simulchip goes to the heap (CR 1.12.1, 1.12.2)", () => {
    // Simulchip: "As an additional cost to use this hardware, trash 1
    // installed program. Ignore this cost if an installed program has
    // already been trashed this turn. [trash]: Install 1 program from your
    // heap, paying 3[credit] less."
    // Datasucker: install cost 1; "Whenever you make a successful run on a
    // central server, place 1 virus counter on Datasucker."
    let s = newGame({ grip: ["datasucker", "simulchip"] });
    s = toRunnerAction(s);
    s = runnerInstall(s, "datasucker-1");
    s = runnerInstall(s, "simulchip-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walkRun(s, { answer: answerWith("breach") }).s;
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = walkRun(s, { answer: answerWith("breach") }).s;
    expect(s.cards["datasucker-1"]!.virusCounters).toBe(2);
    s = toRunnerAction(endTurn(s));
    // A click first: Simulchip is used in the window after an action.
    s = act(s, { type: "basic_gain_credit" });
    const before = snapshot(s);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "simulchip-1",
      abilityId: "simulchip-install",
    });
    // Datasucker is the only program, so it pays the cost and is the only
    // program in the heap to pick; answer any choice by picking it.
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const pickDs = s.pendingChoice.options.find((o) =>
        o.id.includes("datasucker-1"),
      );
      if (!pickDs) break;
      s = act(s, { type: "choose_option", optionId: pickDs.id });
    }
    expect(s.runner.installed).toContain("datasucker-1");
    expect(s.runner.discardPile).toContain("simulchip-1");
    expect(s.runner.credits).toBe(before.runner.credits);
    // A new object: the 2 virus counters stayed with the old one (CR 1.12.2).
    expectStateDelta(before, s, {
      "cards.datasucker-1.virusCounters": { from: 2, to: undefined },
    });
  });
});
