/**
 * A facedown installed Runner card has no card type or subtype, so it is
 * never counted as, or offered as, "an installed resource", "a piece of
 * hardware", "an installed program", "an AI program" or "an icebreaker":
 * not when a Corp card sets an amount by such cards, and not when a Corp
 * card or the Runner picks one. And when a Corp instruction says to trash
 * hardware, the Corp, the player resolving it, chooses which.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 8.1.4d: "A Runner card turned facedown is not considered to be
 *   uninstalled and simply remains in the play area."
 * - CR 1.15.2: "Immediately before an instruction becomes imminent, the
 *   player resolving that instruction must first choose the targets
 *   required by that instruction."
 * - CR 1.15.2b: "The player resolving the instruction can only choose
 *   targets that are valid for that instruction. A target is valid for an
 *   instruction if it meets any specified requirements of that instruction
 *   or can otherwise be acted upon by that instruction."
 * - Biased Reporting: "Choose resource, hardware, or program. The Runner
 *   may trash any of their installed cards of the chosen type and gain
 *   1[credit] for each card trashed this way. Gain 2[credit] for each card
 *   of the chosen type that is still installed."
 * - Bulwark: "When the Runner encounters this ice, if there is an installed
 *   AI program, gain 2[credit]." (rez cost 10; "When you rez this ice, take
 *   1 bad publicity.")
 * - IP Block: "When the Runner encounters this ice, give them 1 tag if
 *   there is an installed AI program." (rez cost 2)
 * - Financial Collapse: "Play only if the Runner has at least 6[credit].
 *   The Runner loses 2[credit] for each installed resource. The Runner can
 *   trash a resource to prevent this."
 * - Shattered Remains: "If you pay 1[credit] when the Runner accesses
 *   Shattered Remains, trash 1 piece of hardware for each advancement token
 *   on Shattered Remains."
 * - Kamali 1.0: "[subroutine] Do 1 core damage unless the Runner trashes 1
 *   installed resource. [subroutine] Do 1 core damage unless the Runner
 *   trashes 1 installed piece of hardware. [subroutine] Do 1 core damage
 *   unless the Runner trashes 1 installed program."
 * - Corporate Town: "When your turn begins, you may trash 1 installed
 *   resource."
 * - Will-o'-the-Wisp: "Whenever the Runner makes a successful run on this
 *   server, you may trash this upgrade. If you do, choose 1 installed
 *   icebreaker that was used to break at least 1 subroutine during this
 *   run. The Runner adds that icebreaker to the bottom of the stack."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]: Install
 *   the top 3 cards of your stack facedown."
 *   Ice Wall: "[subroutine] End the run." (strength 1); Corroder:
 *   "Interface -> 1[credit]: Break 1 barrier subroutine." (strength 2).
 * - Hostile Takeover (scored to forfeit for Corporate Town's "As an
 *   additional cost to rez this asset, forfeit 1 agenda.").
 * - Daily Casts is a resource, Kati Jones a resource, Akamatsu Mem Chip
 *   hardware, Crypsis a program (icebreaker, AI), Corroder a program
 *   (icebreaker), Sure Gamble an event.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds installs
 * the top 3 cards of the stack facedown; the Runner installs the other
 * cards faceup from the grip. A control installs the card under test
 * faceup instead, which shows it would count if it were faceup.
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HG = "hunting-grounds-x";

/** A card the test names: its id and its card definition. */
type Named = readonly [id: string, defId: string];

/**
 * A new game with `hq` dealt into HQ, the `facedown` cards on top of the
 * stack (padded to 3 with Sure Gamble, so Hunting Grounds installs exactly
 * these), and the grip holding only Hunting Grounds and `grip`.
 */
function deal(
  hq: readonly string[],
  facedown: readonly Named[],
  grip: readonly Named[],
): GameState {
  const s = newGame({ hq: [...hq] });
  const top = [...facedown];
  for (let n = 1; top.length < 3; n++) top.push([`pad-${n}`, "sure-gamble"]);
  top.forEach(([id, defId], index) =>
    putCard(s, defId, "runner:stack", { id, index }),
  );
  putCard(s, "hunting-grounds", "runner:grip", { id: HG });
  for (const [id, defId] of grip) putCard(s, defId, "runner:grip", { id });
  setZone(s, "runner:grip", [HG, ...grip.map(([id]) => id)]);
  return s;
}

/**
 * At the Runner's action: install Hunting Grounds and trash it to install
 * the top 3 cards of the stack facedown, then install `faceup` (ids in the
 * grip) faceup in that order.
 */
function rig(
  s: GameState,
  facedown: readonly Named[],
  faceup: readonly string[],
): GameState {
  // Set directly: how the Runner came by the credits to install these cards
  // is not what this file is about.
  s.runner.credits = 20;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  for (const id of faceup) s = runnerInstall(s, id);
  for (const [id] of facedown) {
    if (s.cards[id]?.zone !== "runner:installed" || s.cards[id]?.faceup) {
      throw new Error(`${id} is not installed facedown`);
    }
  }
  for (const id of faceup) {
    if (s.cards[id]?.zone !== "runner:installed" || !s.cards[id]?.faceup) {
      throw new Error(`${id} is not installed faceup`);
    }
  }
  return s;
}

/** One open choice on the way: who chose, and its option ids as the chooser sees them. */
interface Seen {
  chooser: "corp" | "runner";
  ids: string[];
}

interface Walk {
  s: GameState;
  seen: Seen[];
}

/**
 * Play on until no choice is open and no run is in progress, recording each
 * open choice and answering it with `answer` (an option id), or its first
 * option when `answer` gives none.
 */
function walk(
  s: GameState,
  answer: (ids: readonly string[]) => string | undefined = () => undefined,
): Walk {
  const seen: Seen[] = [];
  for (let i = 0; i < 60; i++) {
    const choice = s.pendingChoice;
    if (choice) {
      const ids = (
        engineIdView(s, choice.chooser).pendingChoice?.options ?? []
      ).map((o) => o.id);
      seen.push({ chooser: choice.chooser, ids });
      const id = answer(ids) ?? ids[0];
      if (!id) throw new Error(`a choice with no option at ${s.timingKey}`);
      s = act(s, { type: "choose_option", optionId: id });
      continue;
    }
    if (!s.run) return { s, seen };
    s = passRun(s);
  }
  throw new Error(`the walk did not end (at ${s.timingKey})`);
}

/** Of `cards`, those some option on the walk names. */
function offered(w: Walk, cards: readonly string[]): string[] {
  return cards.filter((c) =>
    w.seen.some((x) => x.ids.some((id) => id.includes(c))),
  );
}

/** `id` is still installed facedown (CR 8.1.4d). */
function stillFacedown(s: GameState, id: string): void {
  expect(s.cards[id]?.zone, `${id} zone`).toBe("runner:installed");
  expect(s.cards[id]?.faceup, `${id} faceup`).toBe(false);
}

const KATI = "kati-x";
const CASTS_1 = "daily-casts-x1";
const CASTS_2 = "daily-casts-x2";
const CASTS: readonly Named[] = [
  [CASTS_1, "daily-casts"],
  [CASTS_2, "daily-casts"],
];

describe("Biased Reporting counts and offers only faceup resources: a facedown card has no type (CR 8.1.4a, 1.15.2b)", () => {
  const BR = "biased-reporting-1";

  /**
   * Runner turn 1: Kati Jones faceup and two Daily Casts, facedown or
   * (`faceup`) faceup. Corp turn 2: play Biased Reporting and choose
   * resource; the Runner trashes none (each option naming a card is
   * declined). Returns the walk and the Corp's credits before the play.
   */
  function played(faceup: boolean): Walk & { before: GameState } {
    let s = deal(["biased-reporting"], faceup ? [] : CASTS, [
      [KATI, "kati-jones"],
      ...(faceup ? CASTS : []),
    ]);
    s = rig(toRunnerAction(endTurn(s)), faceup ? [] : CASTS, [
      KATI,
      ...(faceup ? [CASTS_1, CASTS_2] : []),
    ]);
    s = toCorpAction(endTurn(s));
    const before = snapshot(s);
    const w = walk(play(s, BR), (ids) =>
      ids.includes("br:resource")
        ? "br:resource"
        : ids.find(
            (id) => ![KATI, CASTS_1, CASTS_2].some((c) => id.includes(c)),
          ),
    );
    return { ...w, before };
  }

  it("control: with Kati Jones and two Daily Casts all faceup, the Runner may trash any of the three, and the Corp pays 2 and gains 6 when none is trashed (Biased Reporting)", () => {
    const w = played(true);
    expect(anyOrder(offered(w, [KATI, CASTS_1, CASTS_2]))).toEqual(
      anyOrder([KATI, CASTS_1, CASTS_2]),
    );
    expectStateDelta(w.before, w.s, { "corp.credits": -2 + 6 });
  });

  it("with two Daily Casts facedown and Kati Jones faceup, the Runner may trash only Kati Jones (CR 8.1.4a, 1.15.2b)", () => {
    const w = played(false);
    expect(
      offered(w, [KATI, CASTS_1, CASTS_2]),
      "cards offered to trash",
    ).toEqual([KATI]);
    stillFacedown(w.s, CASTS_1);
    stillFacedown(w.s, CASTS_2);
  });

  it("with two Daily Casts facedown and Kati Jones faceup, the Corp pays 2 and gains 2 for the one faceup resource still installed (CR 8.1.4a)", () => {
    const w = played(false);
    expect(w.s.corp.credits, "the Corp's credits").toBe(
      w.before.corp.credits - 2 + 2,
    );
  });
});

describe("Financial Collapse counts and offers only faceup resources: a facedown card has no type (CR 8.1.4a, 1.15.2b)", () => {
  const FC = "financial-collapse-1";

  /**
   * Runner turn 1: Kati Jones faceup and two Daily Casts, facedown or
   * (`faceup`) faceup; the Runner keeps at least 6 credits. Corp turn 2:
   * play Financial Collapse; the Runner trashes no resource to prevent it.
   */
  function played(faceup: boolean): Walk & { before: GameState } {
    let s = deal(["financial-collapse"], faceup ? [] : CASTS, [
      [KATI, "kati-jones"],
      ...(faceup ? CASTS : []),
    ]);
    s = rig(toRunnerAction(endTurn(s)), faceup ? [] : CASTS, [
      KATI,
      ...(faceup ? [CASTS_1, CASTS_2] : []),
    ]);
    s = toCorpAction(endTurn(s));
    if (s.runner.credits < 6) throw new Error("the Runner has under 6 credits");
    const before = snapshot(s);
    const w = walk(play(s, FC), (ids) =>
      ids.find((id) => ![KATI, CASTS_1, CASTS_2].some((c) => id.includes(c))),
    );
    return { ...w, before };
  }

  it("control: with Kati Jones and two Daily Casts all faceup, the Runner may trash any of them to prevent it, and loses 6 credits when none is trashed (Financial Collapse)", () => {
    const w = played(true);
    expect(anyOrder(offered(w, [KATI, CASTS_1, CASTS_2]))).toEqual(
      anyOrder([KATI, CASTS_1, CASTS_2]),
    );
    expectStateDelta(w.before, w.s, { "runner.credits": -6 });
  });

  it("with two Daily Casts facedown and Kati Jones faceup, the Runner may trash only Kati Jones to prevent it (CR 8.1.4a, 1.15.2b)", () => {
    const w = played(false);
    expect(
      offered(w, [KATI, CASTS_1, CASTS_2]),
      "cards offered to trash",
    ).toEqual([KATI]);
    stillFacedown(w.s, CASTS_1);
    stillFacedown(w.s, CASTS_2);
  });

  it("with two Daily Casts facedown and Kati Jones faceup, the Runner loses 2 credits, for the one faceup resource (CR 8.1.4a)", () => {
    const w = played(false);
    expectStateDelta(w.before, w.s, { "runner.credits": -2 });
  });
});

const AI = "crypsis-x";

/**
 * Corp turn 1 installs `ice` on HQ. Runner turn 1: Crypsis (an AI program)
 * facedown, or (`faceup`) faceup, then runs HQ, the Corp rezzing the ice as
 * the Runner approaches; returns at the encounter, before any subroutine,
 * and the state at the Runner's action before the run.
 */
function encountered(
  ice: string,
  faceup: boolean,
): { before: GameState; s: GameState } {
  const facedown: Named[] = faceup ? [] : [[AI, "crypsis"]];
  let s = deal([ice], facedown, faceup ? [[AI, "crypsis"]] : []);
  // Set directly: how the Corp came by the credits to rez the ice is not
  // what this file is about.
  s.corp.credits = 15;
  const iceId = `${ice}-1`;
  s = corpInstall(s, iceId, { ice: "hq" });
  s = rig(toRunnerAction(endTurn(s)), facedown, faceup ? [AI] : []);
  const before = snapshot(s);
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [iceId] });
  return { before, s };
}

describe("Bulwark: a facedown card is not an installed AI program, so the Corp gains nothing on encounter (CR 8.1.4a)", () => {
  it("control: with Crypsis installed faceup, the Corp pays 10 to rez Bulwark and gains 2 when the Runner encounters it (Bulwark)", () => {
    const { before, s } = encountered("bulwark", true);
    expectStateDelta(before, s, { "corp.credits": -10 + 2 });
  });

  it("with Crypsis installed facedown, the Corp pays 10 to rez Bulwark and gains nothing when the Runner encounters it (CR 8.1.4a)", () => {
    const { before, s } = encountered("bulwark", false);
    expectStateDelta(before, s, { "corp.credits": -10 });
  });
});

describe("IP Block: a facedown card is not an installed AI program, so no tag is given on encounter (CR 8.1.4a)", () => {
  it("control: with Crypsis installed faceup, the Runner takes 1 tag when they encounter IP Block (IP Block)", () => {
    const { before, s } = encountered("ip-block", true);
    expectStateDelta(before, s, { "runner.tags": 1 });
  });

  it("with Crypsis installed facedown, the Runner takes no tag when they encounter IP Block (CR 8.1.4a)", () => {
    const { before, s } = encountered("ip-block", false);
    expect(s.runner.tags, "the Runner's tags").toBe(before.runner.tags);
  });
});

describe("Shattered Remains: the Corp chooses which piece of hardware is trashed, never a facedown card (CR 1.15.2, 1.15.2b, 8.1.4a)", () => {
  const SR = "shattered-remains-1";
  const CHIP_1 = "chip-x1";
  const CHIP_2 = "chip-x2";
  const HIDDEN = "chip-x3";

  /**
   * Corp turn 1 installs Shattered Remains in a remote and advances it
   * once. Runner turn 1: Akamatsu Mem Chip `HIDDEN` facedown, then `open`
   * faceup in that order, and a run on the remote; the Corp pays 1 credit
   * and picks the option naming `trash`.
   */
  function accessed(open: readonly string[], trash: string): Walk {
    const facedown: Named[] = [[HIDDEN, "akamatsu-mem-chip"]];
    let s = deal(
      ["shattered-remains"],
      facedown,
      open.map((id) => [id, "akamatsu-mem-chip"] as const),
    );
    s = corpInstall(s, SR, "new");
    const server = serverOf(s, SR);
    s = advance(s, SR);
    s = rig(toRunnerAction(endTurn(s)), facedown, open);
    return walk(startRun(s, server, "breach", null), (ids) =>
      ids.includes("pay") ? "pay" : ids.find((id) => id.includes(trash)),
    );
  }

  it("control: with one faceup Akamatsu Mem Chip and one facedown, Shattered Remains trashes the faceup one (Shattered Remains)", () => {
    const w = accessed([CHIP_1], CHIP_1);
    expect(w.s.cards[CHIP_1]?.zone).toBe("runner:heap");
    stillFacedown(w.s, HIDDEN);
  });

  it("with two faceup Akamatsu Mem Chips, the Corp is offered both and never the facedown card (CR 1.15.2, 1.15.2b, 8.1.4a)", () => {
    const w = accessed([CHIP_1, CHIP_2], CHIP_2);
    const choices = w.seen.filter((x) =>
      x.ids.some((id) => [CHIP_1, CHIP_2, HIDDEN].some((c) => id.includes(c))),
    );
    expect(
      choices.map((x) => x.chooser),
      "who chooses the hardware",
    ).toEqual(["corp"]);
    expect(anyOrder(offered(w, [CHIP_1, CHIP_2, HIDDEN]))).toEqual(
      anyOrder([CHIP_1, CHIP_2]),
    );
  });

  it("with two faceup Akamatsu Mem Chips, the Corp picking the one installed second trashes that one (CR 1.15.2)", () => {
    const w = accessed([CHIP_1, CHIP_2], CHIP_2);
    expect(w.s.cards[CHIP_2]?.zone, "the chip the Corp picked").toBe(
      "runner:heap",
    );
    expect(w.s.cards[CHIP_1]?.zone, "the other chip").toBe("runner:installed");
    stillFacedown(w.s, HIDDEN);
  });
});

describe("Kamali 1.0: a facedown card is not a resource, hardware or program, so with only facedown cards each subroutine does core damage (CR 8.1.4a, 1.15.2b)", () => {
  const KAMALI = "kamali-1-0-1";
  const KAMALI_CARDS: readonly Named[] = [
    ["casts-k", "daily-casts"],
    ["chip-k", "akamatsu-mem-chip"],
    ["crypsis-k", "crypsis"],
  ];
  const IDS = KAMALI_CARDS.map(([id]) => id);
  const SPARE: readonly Named[] = [1, 2, 3, 4].map(
    (n) => [`spare-${n}`, "sure-gamble"] as const,
  );

  /**
   * Corp turn 1 installs Kamali 1.0 on HQ. Runner turn 1: Daily Casts,
   * Akamatsu Mem Chip and Crypsis facedown, or (`faceup`) faceup, four Sure
   * Gamble kept in the grip, and a run on HQ, the Corp rezzing Kamali 1.0.
   * The Runner breaks nothing and trashes each card a subroutine offers.
   */
  function ran(faceup: boolean): Walk & { before: GameState } {
    const facedown = faceup ? [] : KAMALI_CARDS;
    let s = deal(["kamali-1-0"], facedown, [
      ...(faceup ? KAMALI_CARDS : []),
      ...SPARE,
    ]);
    // Set directly: how the Corp came by the credits to rez Kamali 1.0 is
    // not what this file is about.
    s.corp.credits = 15;
    s = corpInstall(s, KAMALI, { ice: "hq" });
    s = rig(toRunnerAction(endTurn(s)), facedown, faceup ? IDS : []);
    const before = snapshot(s);
    const w = walk(
      startRun(s, "hq", "encounter_ice", 0, { rez: [KAMALI] }),
      (ids) =>
        ids.find((id) => IDS.some((c) => id.includes(c))) ??
        ids.find((id) => id.startsWith("trash")),
    );
    return { ...w, before };
  }

  it("control: with Daily Casts, Akamatsu Mem Chip and Crypsis faceup, the Runner trashes each to its subroutine and takes no damage (Kamali 1.0)", () => {
    const w = ran(true);
    for (const id of IDS) {
      expect(w.s.cards[id]?.zone, `${id} zone`).toBe("runner:heap");
    }
    expect(w.s.runner.hand.length).toBe(w.before.runner.hand.length);
    expect(w.s.runner.coreDamage).toBe(w.before.runner.coreDamage);
  });

  it("with only facedown cards, no subroutine offers one, they stay installed, and the Runner takes 3 core damage (CR 8.1.4a, 1.15.2b)", () => {
    const w = ran(false);
    expect(offered(w, IDS), "facedown cards offered").toEqual([]);
    for (const id of IDS) stillFacedown(w.s, id);
    expectStateDelta(w.before, w.s, {
      "runner.hand.length": -3,
      "runner.coreDamage": 3,
    });
  });
});

describe("Corporate Town: a facedown card is not an installed resource, so it is never offered to trash (CR 8.1.4a, 1.15.2b)", () => {
  const TOWN = "corporate-town-1";
  const HIDDEN = "casts-t";

  /**
   * Corp turn 1 scores Hostile Takeover (declining every "when scored"
   * offer). Runner turn 1: Kati Jones faceup and Daily Casts facedown, or
   * (`faceup`) Daily Casts faceup as the only resource. Corp turn 2 installs Corporate Town and rezzes it,
   * forfeiting Hostile Takeover. The Runner's turn 2 takes 4 credits, and
   * when Corp turn 3 begins the Corp uses Corporate Town and picks Kati
   * Jones when it is offered.
   */
  function begun(faceup: boolean): Walk {
    const facedown: Named[] = faceup ? [] : [[HIDDEN, "daily-casts"]];
    const open: Named[] = faceup
      ? [[HIDDEN, "daily-casts"]]
      : [[KATI, "kati-jones"]];
    let s = deal(["hostile-takeover", "corporate-town"], facedown, open);
    s = installAndScore(s, "hostile-takeover-1");
    s = walk(s, (ids) => ids.find((id) => id === "decline")).s;
    s = rig(
      toRunnerAction(endTurn(s)),
      facedown,
      open.map(([id]) => id),
    );
    s = toCorpAction(endTurn(s));
    s = rez(corpInstall(s, TOWN, "new"), TOWN);
    if (!s.cards[TOWN]?.rezzed) throw new Error("Corporate Town is not rezzed");
    s = toRunnerAction(s);
    // The Runner's turn 2, passively: endTurn would stop at the Corp's
    // turn-begin choice by throwing, so the steps are taken here.
    for (
      let i = 0;
      i < 40 && !s.pendingChoice && s.timingKey !== "corp.takeAction";
      i++
    ) {
      const legal = legalActions(s);
      const next = (
        ["basic_gain_credit", "discard_to_hand_size", "pass_window"] as const
      )
        .map((type) => legal.find((a) => a.type === type))
        .find(Boolean);
      if (!next) throw new Error(`no passive step at ${s.timingKey}`);
      s = act(s, next);
    }
    if (s.activeSide !== "corp" || !s.pendingChoice) {
      throw new Error(`Corp turn 3 did not open a choice (at ${s.timingKey})`);
    }
    return walk(s, (ids) =>
      ids.includes("trash") ? "trash" : ids.find((id) => id.includes(KATI)),
    );
  }

  it("control: with Daily Casts faceup as the only resource, Corporate Town trashes it (Corporate Town)", () => {
    const w = begun(true);
    expect(w.s.cards[HIDDEN]?.zone).toBe("runner:heap");
  });

  it("with Daily Casts facedown and Kati Jones faceup, Corporate Town never offers the facedown card and trashes Kati Jones (CR 8.1.4a, 1.15.2b)", () => {
    const w = begun(false);
    expect(offered(w, [HIDDEN]), "options naming the facedown card").toEqual(
      [],
    );
    stillFacedown(w.s, HIDDEN);
    expect(w.s.cards[KATI]?.zone, "Kati Jones").toBe("runner:heap");
  });
});

describe("Will-o'-the-Wisp: only an icebreaker used to break this run is chosen, never a facedown card (CR 8.1.4a, 1.15.2b)", () => {
  const WISP = "will-o-the-wisp-1";
  const WALL = "ice-wall-1";
  const USED = "corroder-x1";
  const HIDDEN = "corroder-x2";

  /**
   * Corp turn 1 installs Will-o'-the-Wisp in a remote, Ice Wall protecting
   * it, and rezzes Will-o'-the-Wisp. Runner turn 1: a Corroder facedown and
   * a Corroder faceup, then a run on the remote: the Corp rezzes Ice Wall,
   * the faceup Corroder breaks its subroutine, and the run succeeds; the
   * Corp trashes Will-o'-the-Wisp.
   */
  function ran(): Walk {
    const facedown: Named[] = [[HIDDEN, "corroder"]];
    let s = deal(["will-o-the-wisp", "ice-wall"], facedown, [
      [USED, "corroder"],
    ]);
    // Set directly: how the Corp came by the credits to rez is not what
    // this file is about.
    s.corp.credits = 15;
    s = corpInstall(s, WISP, "new");
    const server = serverOf(s, WISP);
    s = corpInstall(s, WALL, { ice: server });
    s = rez(s, WISP);
    s = rig(toRunnerAction(endTurn(s)), facedown, [USED]);
    s = startRun(s, server, "encounter_ice", 0, { rez: [WALL] });
    s = act(s, { type: "break_subroutine", breakerId: USED, subIndex: 0 });
    return walk(s, (ids) =>
      ids.includes("trash") ? "trash" : ids.find((id) => id.includes(USED)),
    );
  }

  it("Will-o'-the-Wisp never offers the facedown Corroder, which stays installed, and the faceup Corroder that broke Ice Wall goes to the bottom of the stack (CR 8.1.4a, 1.15.2b)", () => {
    const w = ran();
    expect(offered(w, [HIDDEN]), "options naming the facedown card").toEqual(
      [],
    );
    stillFacedown(w.s, HIDDEN);
    expect(w.s.runner.deck.at(-1), "bottom of the stack").toBe(USED);
  });
});
