/**
 * TL-rulings batch g7: the Movement Phase and approaching the server
 * (CR 6.6), from the gap-finder report run-G7-cr-6.6-6.7.md, situations
 * G7-1 and G7-7 to G7-11.
 *
 * Written from the rules and the printed text only.
 *
 * - CR 6.1.5a: "The Runner has the opportunity to jack out after passing a
 *   piece of ice." CR 6.6.3: "During each Movement Phase, the Runner has the
 *   opportunity to jack out." CR 6.9.4c: "The Runner may choose to jack out"
 *   (after 6.9.4a passes the ice and 6.9.4b's window). Nothing else in the
 *   steps of a run (CR 6.9) offers it.
 * - CR 6.6.2: "If the Movement Phase was reached from the Approach Ice Phase
 *   or the Encounter Ice Phase, the Runner passes the ice in their position."
 * - CR 6.5.8a: "When an effect allows the Runner to bypass a piece of ice,
 *   the Encounter Ice Phase is aborted and the Runner immediately proceeds to
 *   pass that ice."
 * - CR 6.2.7c: "If a piece of ice is uninstalled or derezzed while it is
 *   being encountered, the Encounter Phase ends and the run continues to the
 *   Movement Phase." CR 4.6.4b: Corp cards "are active while rezzed."
 * - CR 8.8.4b: when an installed card is swapped with one that is not, "Any
 *   cards or counters hosted on it are trashed. The other card becomes
 *   installed in the exact position the first card occupied". CR 8.8.4a: "a
 *   Corp card swapped into the play area enters unrezzed".
 * - CR 9.2.8b: "Reaction windows give both players priority, starting with
 *   the active player."
 * - CR 6.6.6: "If the Runner does not jack out or return to the Approach Ice
 *   Phase, they approach the server." CR 6.2.8b: moved to "the outermost
 *   position" of a server with ice, "the current timing step becomes step
 *   6.9.2, the Approach Ice Phase."
 * - CR 6.8.4a: a run that reached the Success Phase "is not declared
 *   unsuccessful"; CR 6.9.6c: one that did not "becomes unsuccessful".
 *
 * Every game is set up with `newGame` and played forward with actions
 * `legalActions` lists.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  rez,
  runnerInstall,
  serverOf,
} from "../../helpers/game.js";
import { drive, must, walkThrough } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const legal = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

/** Jack out is not listed, and the engine refuses it. */
function expectNoJackOut(s: GameState, where: string): void {
  expect(legal(s, "jack_out"), `${where}: jack_out listed`).toBe(false);
  expect(
    applyAction(s, { type: "jack_out" }).ok,
    `${where}: jack_out accepted`,
  ).toBe(false);
}

const rezLegal = (id: string) => (s: GameState) =>
  legalActions(s).some((a) => a.type === "rez_ice" && a.cardId === id);

const encountering = (position: number) => (s: GameState) =>
  s.run?.phase === "encounter_ice" && s.run.position === position;

/** The option of the open choice whose label matches `label`. */
function optionByLabel(s: GameState, label: RegExp): string {
  const id = s.pendingChoice?.options.find((o) => label.test(o.label))?.id;
  if (!id) {
    throw new Error(
      `no option labelled ${label}: ${(s.pendingChoice?.options ?? []).map((o) => o.label).join(", ")}`,
    );
  }
  return id;
}

describe("G7-1: the Runner may jack out only after passing ice, at step 6.9.4c (CR 6.1.5a, 6.6.3, 6.9.4c)", () => {
  it("Ice Wall (outer) and Enigma protect HQ: jack out is refused while approaching and encountering Ice Wall, offered after passing it, and refused again after continuing (6.9.4e) and approaching Enigma", () => {
    let s = newGame({ hq: ["enigma", "ice-wall"], grip: ["corroder"] });
    // Credits are not what this test is about: enough to rez both ice.
    s.corp.credits = 10;
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    expect(s.servers.hq!.ice, "setup: Ice Wall outermost").toEqual([
      "ice-wall-1",
      "enigma-1",
    ]);
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });

    s = drive(s, rezLegal("ice-wall-1"));
    expectNoJackOut(s, "approaching Ice Wall (6.9.2b)");
    s = must(s, { type: "rez_ice", cardId: "ice-wall-1" });
    if (s.run?.phase === "approach_ice") {
      expectNoJackOut(s, "approaching Ice Wall, rezzed (6.9.2b)");
    }
    s = drive(s, encountering(0));
    expectNoJackOut(s, "encountering Ice Wall (6.9.3b)");
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    expectNoJackOut(s, "encountering Ice Wall, its subroutine broken");

    s = drive(s, (x) => legal(x, "continue_run") || !x.run);
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.position).toBe(0);
    expect(legal(s, "jack_out"), "after passing Ice Wall (6.9.4c)").toBe(true);

    // Continue: the 6.9.4e window, at Enigma's position.
    const moved = applyAction(s, { type: "continue_run" });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    s = moved.state;
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.position).toBe(1);
    expectNoJackOut(s, "after moving inward (6.9.4e)");

    s = drive(s, rezLegal("enigma-1"));
    expect(s.run?.phase).toBe("approach_ice");
    expectNoJackOut(s, "approaching Enigma (6.9.2b)");
  });
});

describe("G7-7: bypassing Tatu-Bola passes it: Kyuban and Tatu-Bola's pass abilities resolve (CR 6.5.8a, 6.6.2, 9.2.8b, 8.8.4b, 1.13.13)", () => {
  function tatuBola(grip: string): GameState {
    let s = newGame({ hq: ["tatu-bola", "enigma"], grip: ["kyuban", grip] });
    // Credits are not what this test is about: enough to rez Tatu-Bola.
    s.corp.credits = 10;
    s = corpInstall(s, "tatu-bola-1", { ice: "hq" });
    s = endTurn(s);
    return act(s, {
      type: "basic_install",
      cardId: "kyuban-1",
      destination: { kind: "host_ice", iceId: "tatu-bola-1" },
    });
  }

  /**
   * From Tatu-Bola's encounter (or its bypass), play to its swap question,
   * take the swap with Enigma, and play on to the end of the run. Checks the
   * Runner had gained 2 before the Corp's question, and what the Runner may
   * see on the way.
   */
  function passAndSwap(
    s: GameState,
    runnerCredits: number,
    corpCredits: number,
  ) {
    s = drive(s, (x) => x.pendingChoice?.sourceId === "tatu-bola-1" || !x.run);
    expect(s.pendingChoice?.sourceId, "Tatu-Bola: the Corp may swap").toBe(
      "tatu-bola-1",
    );
    // Kyuban, the active player's ability, resolved first (CR 9.2.8b).
    expect(s.runner.credits, "Kyuban: gain 2").toBe(runnerCredits + 2);
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /swap/i),
    });
    if (s.pendingChoice?.sourceId === "tatu-bola-1") {
      expect(
        JSON.stringify(getPublicView(s, "runner").pendingChoice),
        "the Runner does not see which ice the Corp may choose",
      ).not.toMatch(/enigma/i);
      s = must(s, {
        type: "choose_option",
        optionId: optionByLabel(s, /Enigma/),
      });
    }
    expect(s.corp.credits, "Tatu-Bola: gain 4").toBe(corpCredits + 4);
    expect(s.servers.hq!.ice).toEqual(["enigma-1"]);
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
    expect(s.cards["kyuban-1"]!.zone).toBe("runner:heap");
    expect(s.corp.hand).toContain("tatu-bola-1");
    const view = getPublicView(s, "runner");
    const hq = view.servers.find((x) => x.id === "hq")!;
    expect(hq.ice).toHaveLength(1);
    expect(hq.ice[0]!.rezzed).toBe(false);
    expect(hq.ice[0]!.title, "the swapped-in ice is facedown").toBeNull();
    expect(JSON.stringify(view)).not.toMatch(/enigma/i);
    return walkThrough(s).state;
  }

  it("control: the Runner breaks Tatu-Bola with Corroder and passes it: the Runner gains 2, then the Corp swaps in Enigma unrezzed and gains 4, and Kyuban is trashed", () => {
    let s = tatuBola("corroder");
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, rezLegal("tatu-bola-1"));
    s = must(s, { type: "rez_ice", cardId: "tatu-bola-1" });
    s = drive(s, encountering(0));
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    passAndSwap(s, s.runner.credits, s.corp.credits);
  });

  it.skip("Inside Job bypasses Tatu-Bola: the Runner passes it, gains 2 from Kyuban, then the Corp swaps in Enigma unrezzed and gains 4, and Kyuban is trashed (filed, area 11)", () => {
    // TL-rulings finding: after Inside Job bypasses Tatu-Bola, neither
    // Kyuban ("Whenever you pass host ice") nor Tatu-Bola ("When the Runner
    // passes this ice") resolves; bypassing ice passes it, CR 6.5.8a.
    // Owner: area 11 (encounter and bypass, CR 6.5).
    let s = tatuBola("inside-job");
    s = act(s, { type: "play_event", cardId: "inside-job-1", serverId: "hq" });
    s = drive(s, rezLegal("tatu-bola-1"));
    s = must(s, { type: "rez_ice", cardId: "tatu-bola-1" });
    passAndSwap(s, s.runner.credits, s.corp.credits);
  });
});

describe("G7-8: Peregrine derezzes Congratulations! during the encounter; the Runner passes it inactive, so the Corp gains nothing (CR 6.2.7c, 6.6.2, 4.6.4b)", () => {
  function encounterCongratulations(): GameState {
    let s = newGame({ hq: ["congratulations"], grip: ["peregrine"] });
    // Credits are not what this test is about: enough to rez the ice.
    s.corp.credits = 10;
    s = corpInstall(s, "congratulations-1", { ice: "hq" });
    s = endTurn(s);
    // Credits are not what this test is about: Peregrine costs 5, +3
    // strength 3, a break 1 and its derez 2.
    s.runner.credits = 20;
    s = runnerInstall(s, "peregrine-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, rezLegal("congratulations-1"));
    s = must(s, { type: "rez_ice", cardId: "congratulations-1" });
    s = drive(s, encountering(0));
    s = must(s, {
      type: "use_paid_ability",
      cardId: "peregrine-1",
      abilityId: "peregrine-pump",
    });
    return must(s, {
      type: "break_subroutine",
      breakerId: "peregrine-1",
      subIndex: 0,
    });
  }

  const afterPass = (s: GameState) =>
    drive(s, (x) => legal(x, "continue_run") || !x.run);

  it("control: without the derez, passing Congratulations! gains the Corp 1", () => {
    let s = encounterCongratulations();
    const before = snapshot(s);
    s = afterPass(s);
    expect(s.run?.phase).toBe("movement");
    expectStateDelta(before, s, { "corp.credits": 1 });
  });

  it("with the derez: the Corp gains no credit from the pass, Peregrine is in the grip, and the ice is unrezzed", () => {
    let s = encounterCongratulations();
    const corpCredits = s.corp.credits;
    s = must(s, {
      type: "use_paid_ability",
      cardId: "peregrine-1",
      abilityId: "peregrine-derez",
    });
    s = afterPass(s);
    expect(s.run?.phase).toBe("movement");
    expect(s.corp.credits).toBe(corpCredits);
    expect(s.runner.hand).toContain("peregrine-1");
    expect(s.cards["congratulations-1"]!.rezzed).toBe(false);
    const hq = getPublicView(s, "runner").servers.find((x) => x.id === "hq")!;
    expect(hq.ice[0]!.rezzed).toBe(false);
  });
});

describe("G7-9: Inazuma's second subroutine stops jack out until the Runner's next encounter begins (CR 6.6.3, 6.1.5a)", () => {
  /** Inazuma outermost on HQ (`withIceWall`: Ice Wall inside it), rezzed and encountered; Peregrine breaks its first subroutine; the second resolves. */
  function inazuma(withIceWall: boolean): GameState {
    let s = newGame({
      hq: withIceWall ? ["ice-wall", "inazuma"] : ["inazuma"],
      grip: ["peregrine", "corroder"],
    });
    // Credits are not what this test is about: enough to rez both ice.
    s.corp.credits = 10;
    if (withIceWall) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "inazuma-1", { ice: "hq" });
    s = endTurn(s);
    // Credits are not what this test is about: Peregrine 5, Corroder 2,
    // +3 strength 3, and the breaks.
    s.runner.credits = 20;
    s = runnerInstall(s, "peregrine-1");
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, rezLegal("inazuma-1"));
    s = must(s, { type: "rez_ice", cardId: "inazuma-1" });
    s = drive(s, encountering(0));
    s = must(s, {
      type: "use_paid_ability",
      cardId: "peregrine-1",
      abilityId: "peregrine-pump",
    });
    s = must(s, {
      type: "break_subroutine",
      breakerId: "peregrine-1",
      subIndex: 0,
    });
    // The second subroutine resolves; the Runner passes Inazuma.
    s = drive(s, (x) => legal(x, "continue_run") || !x.run);
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.position).toBe(0);
    return s;
  }

  it("Ice Wall left unrezzed: no jack out after passing Inazuma, nor after passing Ice Wall", () => {
    let s = inazuma(true);
    expectNoJackOut(s, "after passing Inazuma");
    s = must(s, { type: "continue_run" });
    // The Corp declines to rez Ice Wall: drive passes its approach.
    s = drive(s, (x) => legal(x, "continue_run") || !x.run);
    expect(s.run?.position).toBe(1);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expectNoJackOut(s, "after passing unrezzed Ice Wall");
  });

  it("control: the Corp rezzes Ice Wall and the Runner encounters it: jack out is offered after passing it", () => {
    let s = inazuma(true);
    s = must(s, { type: "continue_run" });
    s = drive(s, rezLegal("ice-wall-1"));
    s = must(s, { type: "rez_ice", cardId: "ice-wall-1" });
    s = drive(s, encountering(1));
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(s, (x) => legal(x, "continue_run") || !x.run);
    expect(s.run?.position).toBe(1);
    expect(legal(s, "jack_out")).toBe(true);
  });

  it("Inazuma innermost: no jack out for the rest of the run", () => {
    let s = inazuma(false);
    let offered = false;
    for (let i = 0; i < 40 && s.run; i++) {
      if (legal(s, "jack_out")) offered = true;
      if (s.pendingChoice) {
        s = must(s, {
          type: "choose_option",
          optionId: s.pendingChoice.options[0]!.id,
        });
        continue;
      }
      const next = legalActions(s).find(
        (a) =>
          a.type === "continue_run" ||
          a.type === "access_card" ||
          a.type === "finish_access" ||
          a.type === "finish_breach" ||
          a.type === "pass_window",
      );
      if (!next) break;
      const r = applyAction(s, next);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    expect(s.run, "the run ended").toBeNull();
    expect(offered, "jack out offered after Inazuma").toBe(false);
  });
});

describe("G7-10: Daruma swaps a card into its root as the Runner approaches the server; the Runner may then jack out (CR 6.6.6, 6.8.4a, 6.9.6c)", () => {
  /**
   * Daruma (rezzed) and Hostile Takeover in a new remote; PAD Campaign in
   * HQ; John Masanori installed. The Runner runs the remote and play goes
   * on to Daruma's question.
   */
  function darumaRun(): { s: GameState; server: ServerId } {
    let s = newGame({
      hq: ["daruma", "hostile-takeover", "pad-campaign"],
      grip: ["john-masanori"],
    });
    // Credits are not what this test is about: enough to rez Daruma.
    s.corp.credits = 10;
    s = corpInstall(s, "daruma-1", "new");
    const server = serverOf(s, "daruma-1");
    s = corpInstall(s, "hostile-takeover-1", { root: server });
    s = rez(s, "daruma-1");
    s = endTurn(s);
    s = runnerInstall(s, "john-masanori-1");
    s = act(s, { type: "basic_run", serverId: server });
    s = drive(s, (x) => x.pendingChoice?.sourceId === "daruma-1" || !x.run);
    expect(s.pendingChoice?.chooser, "Daruma asks the Corp").toBe("corp");
    return { s, server };
  }

  /** The Corp trashes Daruma and swaps PAD Campaign from HQ into the root. */
  function trashAndSwap(s: GameState): GameState {
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /^Trash/i),
    });
    expect(
      JSON.stringify(getPublicView(s, "runner")),
      "the Runner does not see the Corp's choice of HQ card",
    ).not.toMatch(/pad campaign|pad-campaign/i);
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /PAD Campaign/),
    });
    expect(s.pendingChoice?.chooser, "the Runner may jack out").toBe("runner");
    return s;
  }

  it("the Corp swaps PAD Campaign in and the Runner jacks out: the run is unsuccessful (John Masanori: 1 tag, no draw), nothing is accessed, and the Runner does not see PAD Campaign", () => {
    const run = darumaRun();
    const server = run.server;
    let s = trashAndSwap(run.s);
    const before = snapshot(s);
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /jack out/i),
    });
    s = drive(s, (x) => !x.run || legal(x, "access_card"));
    expect(legal(s, "access_card")).toBe(false);
    expect(s.run).toBeNull();
    expectStateDelta(before, s, { "runner.tags": 1 });
    expect(s.runner.deck.length).toBe(before.runner.deck.length);
    expect(s.cards["daruma-1"]!.zone).toBe("corp:archives");
    expect(s.servers[server]!.root).toEqual(["pad-campaign-1"]);
    expect(s.corp.hand).toContain("hostile-takeover-1");
    expect(JSON.stringify(getPublicView(s, "runner"))).not.toMatch(
      /pad campaign|pad-campaign/i,
    );
  });

  it("the Corp swaps PAD Campaign in and the Runner continues: the run is successful (John Masanori: draw 1, no tag) and the breach accesses PAD Campaign", () => {
    let { s } = darumaRun();
    s = trashAndSwap(s);
    const before = snapshot(s);
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /continue/i),
    });
    s = drive(s, (x) => !x.run || legal(x, "access_card"));
    expect(
      legalActions(s)
        .filter((a) => a.type === "access_card")
        .map((a) => (a as { cardId: string }).cardId),
    ).toEqual(["pad-campaign-1"]);
    expectStateDelta(before, s, { "runner.deck.length": -1 });
    expect(s.runner.tags).toBe(0);
  });

  it("the Corp declines Daruma: the Runner is not offered a jack out at the approach and breaches the server", () => {
    let { s } = darumaRun();
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /^Decline/i),
    });
    let offered = false;
    for (let i = 0; i < 20 && s.run && !legal(s, "access_card"); i++) {
      if (legal(s, "jack_out")) offered = true;
      if (s.pendingChoice) {
        if (s.pendingChoice.options.some((o) => /jack out/i.test(o.label))) {
          offered = true;
        }
        s = must(s, {
          type: "choose_option",
          optionId: s.pendingChoice.options[0]!.id,
        });
        continue;
      }
      s = drive(
        s,
        (x) => !x.run || legal(x, "access_card") || !!x.pendingChoice,
      );
    }
    expect(offered).toBe(false);
    expect(legal(s, "access_card"), "control: the breach begins").toBe(true);
  });
});

describe("G7-11: Letheia Nisei moves the Runner to the outermost position of HQ; the run goes on from the Approach Ice Phase (CR 6.2.8b, 6.6.5, 6.6.6)", () => {
  it("bids differ and the Corp trashes Letheia: it is in Archives and the Runner may jack out; declining, the Runner encounters Ice Wall again, may jack out after passing it, approaches HQ with no second Psi Game, and breaches HQ", () => {
    let s = newGame({ hq: ["ice-wall", "letheia-nisei"], grip: ["corroder"] });
    // Credits are not what this test is about: enough to rez both cards.
    s.corp.credits = 10;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "letheia-nisei-1", { root: "hq" });
    s = rez(s, "letheia-nisei-1");
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, rezLegal("ice-wall-1"));
    s = must(s, { type: "rez_ice", cardId: "ice-wall-1" });
    s = drive(s, encountering(0));
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(s, (x) => legal(x, "psi_runner_bid") || !x.run);
    s = must(s, { type: "psi_runner_bid", amount: 1 });
    s = must(s, { type: "psi_corp_bid", amount: 0 });
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /^Trash/i),
    });
    expect(s.cards["letheia-nisei-1"]!.zone).toBe("corp:archives");
    expect(s.pendingChoice?.chooser).toBe("runner");
    optionByLabel(s, /jack out/i);
    s = must(s, {
      type: "choose_option",
      optionId: optionByLabel(s, /continue/i),
    });

    s = drive(s, encountering(0));
    expect(s.run?.phase, "Ice Wall is encountered again").toBe("encounter_ice");
    s = must(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = drive(s, (x) => legal(x, "continue_run") || !x.run);
    expect(legal(s, "jack_out"), "after passing Ice Wall (6.9.4c)").toBe(true);
    s = must(s, { type: "continue_run" });
    s = drive(
      s,
      (x) => !x.run || legal(x, "psi_runner_bid") || legal(x, "access_card"),
    );
    expect(legal(s, "psi_runner_bid"), "no second Psi Game").toBe(false);
    const rest = walkThrough(s);
    expect(rest.accessed, "the run succeeds and HQ is breached").toHaveLength(
      1,
    );
  });
});
