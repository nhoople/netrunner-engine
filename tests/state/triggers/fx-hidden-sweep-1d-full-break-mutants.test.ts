/**
 * Which full-break triggers wait after a full break, and when they are
 * offered (CR 6.5.7a, CR 9.6.2, CR 8.1.4a).
 *
 * - CR 6.5.7a: the Runner fully breaks a piece of ice when every
 *   subroutine on it is broken.
 * - CR 9.6.2: abilities whose condition is met at the same moment wait
 *   together and resolve at the next checkpoint.
 * - Lethe: "Whenever the Runner bypasses or fully breaks this ice, give
 *   them 1 tag."
 * - Nfr, Sūnya: "Whenever you fully break a piece of ice, place 1 power
 *   counter on this program." Each counts only its own breaks: another
 *   icebreaker's full break does not trigger it.
 * - Takobi: "Whenever you fully break a piece of ice, you may place 1
 *   power counter on this program."
 * - Bukhgalter: "The first time each turn you fully break a piece of ice
 *   with this program, gain 2[credit]."
 * - e3 Feedback Implants: "Whenever you break a subroutine on a piece of
 *   ice, you may pay 1[credit] to break 1 subroutine on that ice."
 * - Hippo: the first time each turn the Runner fully breaks the outermost
 *   ice protecting the attacked server, they may remove Hippo from the
 *   game to trash that ice.
 * - Cyberdelia: "The first time each turn you fully break a piece of ice,
 *   gain 1[credit]."
 * - Unity: its pump adds 1 strength for each installed icebreaker.
 * - Knight is an icebreaker whose break works only on its host ice; it
 *   still counts for Unity.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. Credits and clicks are set directly where the
 * installs need them; how the players got them is not what this file is
 * about.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { getCardDef } from "../../../src/cards/load.js";
import { noteRunnerFullyBreak } from "../../../src/state/triggers/cardLifecycleHooks.js";

/** Each card dealt here is the first of its title: `<defId>-1`. */
const id = (defId: string) => `${defId}-1`;

interface Board {
  /** Installed on HQ, outermost first, unrezzed. */
  ice?: readonly string[];
  /** Corp cards installed in the root of HQ. */
  hqRoot?: readonly string[];
  /** Installed faceup by the Runner, in this order. */
  runner?: readonly string[];
}

/**
 * At the Runner's first turn, with `ice` on HQ and the `runner` cards
 * installed faceup. The Runner then has 4 clicks and 30 credits.
 */
function board(b: Board): GameState {
  const ice = b.ice ?? [];
  const root = b.hqRoot ?? [];
  let s = newGame({ hq: [...ice, ...root], grip: [...(b.runner ?? [])] });
  s.corp.credits = 40;
  s.corp.clicks = 10;
  for (const defId of [...ice].reverse()) {
    s = corpInstall(s, id(defId), { ice: "hq" });
  }
  for (const defId of root) s = corpInstall(s, id(defId), { root: "hq" });
  s = toRunnerAction(endTurn(s));
  s.runner.credits = 30;
  s.runner.clicks = 10;
  for (const defId of b.runner ?? []) s = runnerInstall(s, id(defId));
  s.runner.clicks = 4;
  return s;
}

/** The waiting full-break marks, without their log line. */
function marks(s: GameState) {
  return s.turn.storedConditionalPending.map((m) => ({
    cardId: m.cardId,
    abilityKey: m.abilityKey,
    effectKey: m.effectKey,
    controller: m.controller,
    mandatory: m.mandatory,
  }));
}

/** The ids of the options the player may choose now. */
function offered(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "choose_option" ? [a.optionId] : [],
  );
}

/** Take `action`; it must be accepted. No priority is passed after it. */
function apply(s: GameState, action: Parameters<typeof applyAction>[1]) {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/** Answer each open choice with a non-decline option until none is open. */
function acceptAll(s: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    s = drive(s, (x) => !x.run || Boolean(x.run.breaching));
    if (!s.pendingChoice) return s;
    const option = offered(s).find((o) => !/decline/i.test(o));
    if (!option) throw new Error(`no accept option: ${offered(s).join(", ")}`);
    s = act(s, { type: "choose_option", optionId: option });
  }
  return s;
}

describe("a full break marks the ice's trigger, the breaker's, and each non-icebreaker's (CR 6.5.7a, CR 9.6.2)", () => {
  it("Nfr fully breaking Lethe marks Lethe's tag for the Corp and Nfr's and Takobi's counters for the Runner, all mandatory marks; Sūnya, another icebreaker, waits for nothing", () => {
    let s = board({ ice: ["lethe"], runner: ["nfr", "sunya", "takobi"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("lethe")] });
    s = structuredClone(s);
    expect(marks(s)).toEqual([]);
    noteRunnerFullyBreak(s, id("nfr"), { iceId: id("lethe") });
    expect(marks(s)).toEqual([
      {
        cardId: id("lethe"),
        abilityKey: "on-fully-break",
        effectKey: "onFullyBreak",
        controller: "corp",
        mandatory: true,
      },
      {
        cardId: id("nfr"),
        abilityKey: "on-fully-break",
        effectKey: "onFullyBreak",
        controller: "runner",
        mandatory: true,
      },
      {
        cardId: id("takobi"),
        abilityKey: "on-fully-break",
        effectKey: "onFullyBreak",
        controller: "runner",
        mandatory: true,
      },
    ]);
  });
});

describe("Bukhgalter's once-per-turn trigger waits only on its first full break of the turn (CR 9.6.2)", () => {
  it("on the first full break, Bukhgalter's mandatory once-per-turn trigger waits for the Runner", () => {
    let s = board({ runner: ["bukhgalter"] });
    s = structuredClone(s);
    noteRunnerFullyBreak(s, id("bukhgalter"), {
      firstFullBreakThisTurn: true,
    });
    expect(marks(s)).toEqual([
      {
        cardId: id("bukhgalter"),
        abilityKey: "on-fully-break-once-per-turn",
        effectKey: "onFullyBreakOncePerTurn",
        controller: "runner",
        mandatory: true,
      },
    ]);
  });

  it("on a later full break that turn, nothing waits for Bukhgalter", () => {
    let s = board({ runner: ["bukhgalter"] });
    s = structuredClone(s);
    noteRunnerFullyBreak(s, id("bukhgalter"), {
      firstFullBreakThisTurn: false,
    });
    expect(marks(s)).toEqual([]);
  });

  it("Bukhgalter fully breaking Rototurret on two runs in one turn gains 2 credits once (CR 6.5.7a)", () => {
    let s = board({ ice: ["rototurret"], runner: ["bukhgalter"] });
    const gains: number[] = [];
    for (let run = 0; run < 2; run++) {
      s = startRun(s, "hq", "encounter_ice", 0, {
        rez: run === 0 ? [id("rototurret")] : [],
      });
      const beforeBreaks = s.runner.credits;
      for (const subIndex of [0, 1]) {
        s = act(s, {
          type: "break_subroutine",
          breakerId: id("bukhgalter"),
          subIndex,
        });
      }
      s = acceptAll(s);
      gains.push(s.runner.credits - beforeBreaks);
      s = drive(s, (x) => !x.run);
    }
    // Bukhgalter pays 1 credit for each of Rototurret's 2 subroutines.
    expect(gains).toEqual([-2 + 2, -2]);
  });
});

describe("Takobi is offered as soon as the full break ends (CR 9.6.2)", () => {
  it("the break that fully breaks Enigma with Gordian Blade leaves Takobi's offer open, with nothing else played", () => {
    let s = board({ ice: ["enigma"], runner: ["gordian-blade", "takobi"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: id("gordian-blade"),
      subIndex: 0,
    });
    s = apply(s, {
      type: "break_subroutine",
      breakerId: id("gordian-blade"),
      subIndex: 1,
    });
    expect(s.pendingChoice?.sourceId, "Takobi's offer").toBe(id("takobi"));
  });

  it("Shiv's break that fully breaks Lethe leaves Takobi's offer open at once; once it is answered, Lethe gives its tag", () => {
    let s = board({ ice: ["lethe"], runner: ["shiv", "takobi"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("lethe")] });
    s = structuredClone(s);
    // Shiv's trash cost is not what this test is about: its break is run
    // directly.
    const effect = getCardDef("shiv").paidAbilities![0]!.effect;
    const r = evalEffect({ state: s, sourceId: id("shiv") }, effect);
    expect(r.ok, "Shiv's break").toBe(true);
    expect(s.pendingChoice?.sourceId, "Takobi's offer").toBe(id("takobi"));
    const tags = s.runner.tags;
    s = acceptAll(s);
    expect(s.cards[id("takobi")]!.powerCounters ?? 0, "Takobi's counter").toBe(
      1,
    );
    expect(s.runner.tags - tags, "Lethe's tag").toBe(1);
  });

  it("when the Runner has Hippo's offer resolve first and declines it, Takobi's trigger still waits, and later places its counter", () => {
    let s = board({
      ice: ["enigma"],
      runner: ["gordian-blade", "takobi", "hippo"],
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    for (const subIndex of [0, 1]) {
      s = apply(s, {
        type: "break_subroutine",
        breakerId: id("gordian-blade"),
        subIndex,
      });
    }
    // Both wait for the same break, so the Runner chooses the order (CR 9.2.8d).
    const waits = (def: string) =>
      s.pendingAbilities.find(
        (p) => p.sourceId === id(def) && p.status === "pending",
      );
    expect(waits("takobi"), "Takobi waits too").toBeTruthy();
    const hippo = waits("hippo")!;
    s = apply(s, { type: "choose_option", optionId: `trigger:${hippo.id}` });
    expect(s.pendingChoice?.sourceId, "Hippo's offer").toBe(id("hippo"));
    s = apply(s, { type: "choose_option", optionId: "decl:decline" });
    expect(s.pendingChoice?.sourceId, "Takobi still waits, and is next").toBe(
      id("takobi"),
    );
    s = acceptAll(s);
    expect(s.cards[id("takobi")]!.powerCounters ?? 0).toBe(1);
    expect(s.cards[id("hippo")]!.zone, "Hippo stays installed").toBe(
      s.cards[id("takobi")]!.zone,
    );
  });
});

describe("Cyberdelia pays on a full break made by an ability's instruction (CR 6.5.7a)", () => {
  it("Shiv's break that fully breaks Lethe gains the Runner 1 credit from Cyberdelia at once", () => {
    let s = board({ ice: ["lethe"], runner: ["shiv", "cyberdelia"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("lethe")] });
    s = structuredClone(s);
    const credits = s.runner.credits;
    const effect = getCardDef("shiv").paidAbilities![0]!.effect;
    const r = evalEffect({ state: s, sourceId: id("shiv") }, effect);
    expect(r.ok, "Shiv's break").toBe(true);
    expect(s.runner.credits - credits, "Cyberdelia's credit").toBe(1);
  });
});

describe("after a subroutine is broken, the encounter's paid ability window needs a pass from each player again (CR 9.2.7a)", () => {
  it("the Runner passes, then breaks Enigma's first subroutine: the Corp's pass does not end the encounter, and the Runner can still break the second", () => {
    let s = board({ ice: ["enigma"], runner: ["gordian-blade"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("enigma")] });
    s = apply(s, { type: "pass_window" });
    s = apply(s, {
      type: "break_subroutine",
      breakerId: id("gordian-blade"),
      subIndex: 0,
    });
    s = apply(s, { type: "pass_window" });
    expect(s.run?.encounter?.iceId, "still encountering Enigma").toBe(
      id("enigma"),
    );
    expect(
      legalActions(s).some(
        (a) => a.type === "break_subroutine" && a.subIndex === 1,
      ),
    ).toBe(true);
  });
});

describe("Unity counts each installed icebreaker, with or without a break ability (CR 8.1.4a)", () => {
  // Lotus Field: code gate, strength 4. Unity's printed strength is 1:
  // one boost with X = 3 makes 4, which can break it (CR 3.9.5).
  it("with Unity, Corroder and Knight installed, one boost lets Unity break Lotus Field", () => {
    let s = board({
      ice: ["lotus-field"],
      runner: ["unity", "corroder", "knight"],
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("lotus-field")] });
    s = act(s, {
      type: "use_paid_ability",
      cardId: id("unity"),
      abilityId: "unity-pump",
    });
    expect(
      legalActions(s).some(
        (a) => a.type === "break_subroutine" && a.breakerId === id("unity"),
      ),
    ).toBe(true);
  });
});

describe("e3 Feedback Implants is offered after a bioroid subroutine is broken by clicks (CR 8.1.4a)", () => {
  it("breaking 1 of Eli 1.0's subroutines with a click offers e3 Feedback Implants", () => {
    let s = board({ ice: ["eli-1-0"], runner: ["e3-feedback-implants"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("eli-1-0")] });
    s = apply(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(s.pendingChoice?.sourceId).toBe(id("e3-feedback-implants"));
  });

  it("breaking 2 of Ichi 2.0's 3 subroutines with clicks offers e3 Feedback Implants", () => {
    let s = board({ ice: ["ichi-2-0"], runner: ["e3-feedback-implants"] });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("ichi-2-0")] });
    s = apply(s, { type: "break_bioroid_subroutines", subIndexes: [0, 1] });
    expect(s.pendingChoice?.sourceId).toBe(id("e3-feedback-implants"));
  });

  it("when the Corp declines to use Tyr's Hand, the break goes through and e3 Feedback Implants is offered", () => {
    let s = board({
      ice: ["eli-1-0"],
      hqRoot: ["tyrs-hand"],
      runner: ["e3-feedback-implants"],
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [id("eli-1-0")] });
    s = apply(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(s.pendingSubroutineBreak, "Tyr's Hand's interrupt").toBeTruthy();
    for (let i = 0; i < 4 && s.pendingSubroutineBreak; i++) {
      s = apply(s, { type: "pass_window" });
    }
    expect(s.pendingSubroutineBreak).toBeFalsy();
    expect(s.pendingChoice?.sourceId).toBe(id("e3-feedback-implants"));
  });
});
