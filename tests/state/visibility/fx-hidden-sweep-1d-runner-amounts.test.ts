/**
 * FX-hidden-sweep-1d: a facedown installed Runner card has no
 * characteristics, so an amount a faceup card counts from installed cards
 * (copies, connections, clan resources, icebreakers, an install cost, a
 * subtype) never counts it. An ability that trashes a facedown card and
 * then reads it (its type, a subtype, its cost, whether it was a program)
 * reads it as it was installed: with no characteristics, even though it is
 * faceup once in the heap.
 *
 * - CR 8.1.4a: "Installed Runner cards that are facedown do not have any
 *   characteristics (name, card type, faction, cost, subtypes, influence,
 *   etc), and their abilities are not active."
 * - CR 8.1.4c: "After a facedown Runner card enters the heap, it is turned
 *   faceup."
 * - CR 8.1.4d: "A Runner card turned facedown is not considered to be
 *   uninstalled and simply remains in the play area."
 * - CR 1.8.4b: "Inactive cards, except facedown installed Runner cards,
 *   retain their printed characteristics".
 * - CR 1.12.6: "When a card or counter becomes a new object, its previous
 *   object ceases to exist, but can still be remembered by rules or
 *   abilities that refer to past game states."
 * - Hunting Grounds (the legal route to a facedown card): "[trash]:
 *   Install the top 3 cards of your stack facedown."
 *
 * The printed text each test follows is quoted in its describe.
 *
 * Form: games set up by legal moves (tests/helpers/game.ts) with the
 * default identities. On the Runner's first turn Hunting Grounds is
 * installed and trashed to install the top 3 cards of the stack facedown
 * (the cards under test, then Sure Gamble), and the faceup cards are
 * installed from the grip. The test acts on the Runner's second turn, with
 * all 4 clicks. Each control is the same game with the facedown card
 * installed faceup from the grip instead.
 */
import { describe, expect, it } from "vitest";
import { applyAction, legalActions } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { anyOrder } from "../../helpers/choices.js";
import { drive } from "../../rulings/rulings-helpers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const HG = "hunting-grounds-1";

interface Deal {
  /** Installed facedown by Hunting Grounds (padded with Sure Gamble to 3). */
  down?: readonly string[];
  /** Installed faceup from the grip after Hunting Grounds, in this order. */
  up?: readonly string[];
  /** Kept in the grip. */
  grip?: readonly string[];
  /** Into the stack under the 3 facedown cards, first is on top. */
  stack?: readonly string[];
  /** Into R&D, on top in this order. */
  rd?: readonly string[];
  /** Into HQ. */
  hq?: readonly string[];
  /** The Corp's first turn, from its first action. */
  corp?: (s: GameState) => GameState;
}

interface Built {
  /** The Runner's first action of their second turn. */
  s: GameState;
  /** The cards Hunting Grounds installed facedown, in `deal.down`'s order. */
  down: string[];
  /** The cards installed faceup, in `deal.up`'s order. */
  up: string[];
  /** The cards kept in the grip, in `deal.grip`'s order. */
  grip: string[];
}

function build(deal: Deal): Built {
  const downDefs = [...(deal.down ?? [])];
  while (downDefs.length < 3) downDefs.push("sure-gamble");
  const upDefs = deal.up ?? [];
  const gripDefs = deal.grip ?? [];
  let s = newGame({
    rd: deal.rd,
    hq: deal.hq,
    grip: ["hunting-grounds", ...upDefs, ...gripDefs],
    stack: [...downDefs, ...(deal.stack ?? [])],
  });
  const dealt = s.runner.hand.slice(-(1 + upDefs.length + gripDefs.length));
  const up = dealt.slice(1, 1 + upDefs.length);
  const grip = dealt.slice(1 + upDefs.length);
  const down = s.runner.deck.slice(0, 3);
  // Only the dealt cards in the grip (the placeholder card leaves the game).
  setZone(s, "runner:grip", dealt);
  if (deal.corp) s = deal.corp(s);
  s = toRunnerAction(endTurn(s));
  // Enough credits for every install, use and play here; how the Runner
  // got them is not what this file is about.
  s.runner.credits = 30;
  s = runnerInstall(s, HG);
  s = act(s, {
    type: "use_paid_ability",
    cardId: HG,
    abilityId: "hunting-grounds-install",
  });
  for (const id of up) s = runnerInstall(s, id);
  for (const id of down) {
    if (s.cards[id]?.zone !== "runner:installed" || s.cards[id]?.faceup) {
      throw new Error(`${id} is not installed facedown`);
    }
  }
  for (const id of up) {
    if (s.cards[id]?.zone !== "runner:installed" || !s.cards[id]?.faceup) {
      throw new Error(`${id} is not installed faceup`);
    }
  }
  s = toRunnerAction(endTurn(s));
  // As above: the credits are not what this file is about.
  s.runner.credits = 30;
  return { s, down, up, grip };
}

/** Answer the open choice with the option whose id contains `part`. */
function choose(s: GameState, part: string): GameState {
  const options =
    engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id) ?? [];
  const id = options.find((o) => o.includes(part));
  if (!id) throw new Error(`no option with "${part}": ${options.join(", ")}`);
  return act(s, { type: "choose_option", optionId: id });
}

function use(s: GameState, cardId: string, abilityId: string): GameState {
  return act(s, { type: "use_paid_ability", cardId, abilityId });
}

const handCount = (s: GameState) => engineIdView(s, "runner").self.handCount;
const deckCount = (s: GameState) => engineIdView(s, "runner").self.deckCount;

// ---------------------------------------------------------------------------
// 1. Spy Camera
// ---------------------------------------------------------------------------

describe('Spy Camera: "X is the number of copies of Spy Camera installed" (CR 8.1.4a)', () => {
  const STACK = ["corroder", "gordian-blade", "akamatsu-mem-chip", "unity"];

  /** The defIds of the cards the Runner looked at with Spy Camera. */
  function looked(s: GameState): string[] {
    const looks = engineIdView(s, "runner").looks;
    return (looks[looks.length - 1]?.cards ?? []).map((c) => c.defId ?? "");
  }

  /**
   * Spy Camera's [click] ability, resolved on the built position. It runs
   * the ability's instruction directly rather than through applyAction: the
   * arrange that follows holds the looked-at cards outside every zone list,
   * an invariant problem area 13 owns (tests/baselines/invariants.json), and
   * how many cards are looked at is fixed before that.
   */
  function useSpyCamera(s: GameState, cardId: string): GameState {
    const next = structuredClone(s);
    const r = evalEffect(
      { state: next, sourceId: cardId },
      fx.do({ kind: "look_top_x_stack_arrange" }),
    );
    if (!r.ok) throw new Error(r.error ?? "Spy Camera failed");
    return next;
  }

  it("with 2 faceup copies and 1 facedown copy, the Runner looks at the top 2 cards of the stack, not 3 (CR 8.1.4a)", () => {
    const b = build({
      down: ["spy-camera"],
      up: ["spy-camera", "spy-camera"],
      stack: STACK,
    });
    const s = useSpyCamera(b.s, b.up[0]!);
    expect(anyOrder(looked(s))).toEqual(
      anyOrder(["corroder", "gordian-blade"]),
    );
  });

  it("control: with all 3 copies faceup, the Runner looks at the top 3 cards (CR 8.1.4a)", () => {
    const b = build({
      up: ["spy-camera", "spy-camera", "spy-camera"],
      stack: STACK,
    });
    const s = useSpyCamera(b.s, b.up[0]!);
    expect(anyOrder(looked(s))).toEqual(
      anyOrder(["corroder", "gordian-blade", "akamatsu-mem-chip"]),
    );
  });
});

// ---------------------------------------------------------------------------
// 2. Khusyuk
// ---------------------------------------------------------------------------

describe('Khusyuk: "X is equal to the number of your installed cards with that printed install cost" (CR 8.1.4a)', () => {
  const RD = Array.from({ length: 8 }, () => "hedge-fund");

  function khusyukSetsAside(b: Built): number {
    let s = act(b.s, {
      type: "play_event",
      cardId: b.grip[0]!,
      serverId: "rd",
    } as Action);
    s = passRun(s);
    // Akamatsu Mem Chip's printed install cost is 1.
    s = choose(s, "1");
    return engineIdView(s, "runner").setAside.length;
  }

  it("with 1 faceup and 2 facedown Akamatsu Mem Chip, choosing install cost 1 sets aside 1 card, not 3 (CR 8.1.4a)", () => {
    const b = build({
      down: ["akamatsu-mem-chip", "akamatsu-mem-chip"],
      up: ["akamatsu-mem-chip"],
      grip: ["khusyuk"],
      rd: RD,
    });
    expect(khusyukSetsAside(b)).toBe(1);
  });

  it("control: with all 3 Akamatsu Mem Chip faceup, it sets aside 3 cards (CR 8.1.4a)", () => {
    const b = build({
      up: ["akamatsu-mem-chip", "akamatsu-mem-chip", "akamatsu-mem-chip"],
      grip: ["khusyuk"],
      rd: RD,
    });
    expect(khusyukSetsAside(b)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 3. Ramujan-reliant 550 BMI
// ---------------------------------------------------------------------------

describe('Ramujan-reliant 550 BMI: "X is equal to the number of other installed copies of Ramujan-reliant 550 BMI plus 1" (CR 8.1.4a)', () => {
  // Fetal AI: "When the Runner accesses this agenda anywhere except in
  // Archives, do 2 net damage." It is on top of R&D on the Runner's second
  // turn (the Corp drew the two Hedge Fund above it).
  const RD = ["hedge-fund", "hedge-fund", "fetal-ai"];
  const GRIP = ["sure-gamble", "sure-gamble", "sure-gamble"];

  const damageOpen = (s: GameState) =>
    legalActions(s).some((a) => a.type === "accept_damage");

  /** Run R&D, use the faceup Ramujan on Fetal AI's 2 net damage, take the rest. */
  function prevent(b: Built) {
    let s = act(b.s, { type: "basic_run", serverId: "rd" });
    s = drive(s, damageOpen);
    const before = snapshot(s);
    s = use(s, b.up[0]!, "ramujan-prevent");
    const stackTrashed = deckCount(before) - deckCount(s);
    s = act(s, { type: "accept_damage" });
    return { stackTrashed, handLost: handCount(before) - handCount(s) };
  }

  it("with 1 faceup and 1 facedown copy, trashing the faceup one prevents 1 of 2 net damage (CR 8.1.4a)", () => {
    const b = build({
      down: ["ramujan-reliant-550-bmi"],
      up: ["ramujan-reliant-550-bmi"],
      grip: GRIP,
      rd: RD,
    });
    // 1 prevented: 1 card trashed from the stack, 1 net damage taken.
    expect(prevent(b)).toEqual({ stackTrashed: 1, handLost: 1 });
  });

  it("control: with both copies faceup, it prevents both (CR 8.1.4a)", () => {
    const b = build({
      up: ["ramujan-reliant-550-bmi", "ramujan-reliant-550-bmi"],
      grip: GRIP,
      rd: RD,
    });
    expect(prevent(b)).toEqual({ stackTrashed: 2, handLost: 0 });
  });
});

// ---------------------------------------------------------------------------
// 4. Paule's Café
// ---------------------------------------------------------------------------

describe('Paule\'s Café: "costs 1[credit] less to install for each unique (♦) connection resource you have installed" (CR 8.1.4a)', () => {
  /** Host Corroder (install cost 2), then pay 1 to install it: the credits spent on the install. */
  function installCost(b: Built): number {
    let s = use(b.s, b.up[0]!, "paules-cafe-host");
    s = choose(s, "corroder");
    const before = snapshot(s);
    s = use(s, b.up[0]!, "paules-cafe-install");
    s = choose(s, "corroder");
    expect(s.cards[b.grip[0]!]?.zone, "Corroder installed").toBe(
      "runner:installed",
    );
    return before.runner.credits - s.runner.credits;
  }

  it("with Kati Jones faceup and Mr. Li facedown, the first install costs 1 for the ability plus 1 for Corroder (CR 8.1.4a)", () => {
    const b = build({
      down: ["mr-li"],
      up: ["paules-cafe", "kati-jones"],
      grip: ["corroder"],
    });
    expect(installCost(b)).toBe(2);
  });

  it("control: with Kati Jones and Mr. Li faceup, Corroder costs 0 and only the ability's 1 is paid (CR 8.1.4a)", () => {
    const b = build({
      up: ["paules-cafe", "kati-jones", "mr-li"],
      grip: ["corroder"],
    });
    expect(installCost(b)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 5. Calling in Favors
// ---------------------------------------------------------------------------

describe('Calling in Favors: "Gain 1[credit] for each installed connection resource." (CR 8.1.4a)', () => {
  it("with 1 connection faceup and 2 facedown, playing it gains 1 credit (CR 8.1.4a)", () => {
    const b = build({
      down: ["professional-contacts", "professional-contacts"],
      up: ["kati-jones"],
      grip: ["calling-in-favors"],
    });
    const after = play(b.s, b.grip[0]!);
    // Calling in Favors costs 0.
    expectStateDelta(b.s, after, { "runner.credits": 1 });
  });

  it("control: with all 3 connections faceup, it gains 3 credits (CR 8.1.4a)", () => {
    const b = build({
      up: ["kati-jones", "professional-contacts", "professional-contacts"],
      grip: ["calling-in-favors"],
    });
    const after = play(b.s, b.grip[0]!);
    expectStateDelta(b.s, after, { "runner.credits": 3 });
  });
});

// ---------------------------------------------------------------------------
// 6. Mars for Martians
// ---------------------------------------------------------------------------

describe('Mars for Martians: "Draw 1 card for each installed clan resource." (CR 8.1.4a)', () => {
  const STACK = ["sure-gamble", "sure-gamble", "sure-gamble"];

  it("with 1 clan resource faceup and 2 facedown, played as the first click it draws 1 card (CR 8.1.4a)", () => {
    const b = build({
      down: ["clan-vengeance", "counter-surveillance"],
      up: ["counter-surveillance"],
      grip: ["mars-for-martians"],
      stack: STACK,
    });
    const after = play(b.s, b.grip[0]!);
    expect(deckCount(b.s) - deckCount(after)).toBe(1);
  });

  it("control: with all 3 clan resources faceup, it draws 3 cards (CR 8.1.4a)", () => {
    const b = build({
      up: ["counter-surveillance", "clan-vengeance", "counter-surveillance"],
      grip: ["mars-for-martians"],
      stack: STACK,
    });
    const after = play(b.s, b.grip[0]!);
    expect(deckCount(b.s) - deckCount(after)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 7. Unity
// ---------------------------------------------------------------------------

describe('Unity: "1[credit]: +X strength. X is equal to the number of installed icebreakers (including this one)." (CR 8.1.4a)', () => {
  // Lotus Field: code gate, strength 4, "[subroutine] End the run."
  // Unity's printed strength is 1: one boost with X = 2 makes 3, which
  // cannot break it; with X = 3 it makes 4, which can (CR 3.9.5).
  const corp = (s: GameState) => corpInstall(s, "lotus-field-1", { ice: "hq" });

  function canBreakAfterOneBoost(b: Built): boolean {
    let s = startRun(b.s, "hq", "encounter_ice", 0, {
      rez: ["lotus-field-1"],
    });
    s = use(s, b.up[0]!, "unity-pump");
    return legalActions(s).some(
      (a) => a.type === "break_subroutine" && a.breakerId === b.up[0],
    );
  }

  it("with Unity and Corroder faceup and Gordian Blade facedown, one boost leaves Unity unable to break Lotus Field (strength 3) (CR 8.1.4a)", () => {
    const b = build({
      down: ["gordian-blade"],
      up: ["unity", "corroder"],
      hq: ["lotus-field"],
      corp,
    });
    expect(canBreakAfterOneBoost(b)).toBe(false);
  });

  it("control: with Gordian Blade faceup too, one boost makes Unity strength 4 and it can break Lotus Field (CR 8.1.4a)", () => {
    const b = build({
      up: ["unity", "corroder", "gordian-blade"],
      hq: ["lotus-field"],
      corp,
    });
    expect(canBreakAfterOneBoost(b)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 8. Capstone
// ---------------------------------------------------------------------------

describe('Capstone: "For each trashed card of which you have another copy installed, draw 1 card." (CR 8.1.4a)', () => {
  function trashGripCorroder(b: Built) {
    let s = use(b.s, b.up[0]!, "capstone-trash-grip");
    s = choose(s, b.grip[0]!);
    if (s.pendingChoice) s = choose(s, "done");
    expect(s.runner.discardPile, "the grip Corroder is trashed").toContain(
      b.grip[0],
    );
    return deckCount(b.s) - deckCount(s);
  }

  it("with Corroder installed only facedown, trashing a Corroder from the grip draws no card (CR 8.1.4a)", () => {
    const b = build({
      down: ["corroder"],
      up: ["capstone"],
      grip: ["corroder"],
    });
    expect(trashGripCorroder(b)).toBe(0);
  });

  it("control: with Corroder installed faceup, it draws 1 card (CR 8.1.4a)", () => {
    const b = build({
      up: ["capstone", "corroder"],
      grip: ["corroder"],
    });
    expect(trashGripCorroder(b)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 9. Populist Rally
// ---------------------------------------------------------------------------

describe('Populist Rally: "Play only if you have a seedy card installed." (CR 8.1.4a)', () => {
  // Paule's Café is a location, seedy resource.
  it("with Paule's Café installed only facedown, Populist Rally cannot be played (CR 8.1.4a)", () => {
    const b = build({ down: ["paules-cafe"], grip: ["populist-rally"] });
    const action = { type: "play_event", cardId: b.grip[0]! } as const;
    expect(
      legalActions(b.s).some(
        (a) => a.type === "play_event" && a.cardId === b.grip[0],
      ),
    ).toBe(false);
    expect(applyAction(b.s, action).ok).toBe(false);
  });

  it("control: with Paule's Café faceup, Populist Rally can be played (CR 8.1.4a)", () => {
    const b = build({ up: ["paules-cafe"], grip: ["populist-rally"] });
    expect(
      legalActions(b.s).some(
        (a) => a.type === "play_event" && a.cardId === b.grip[0],
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 10-13. A facedown card trashed: read as it was installed, with no
// characteristics (CR 8.1.4a, 1.8.4b, 8.1.4d, 8.1.4c, 1.12.6)
//
// Reading (project owner, 2026-12-19): an instruction after the trash ("of
// the same type", "if you trashed at least 1 directive", "its printed
// install cost", "an installed program has already been trashed") reads the
// trashed card as it was when installed (CR 1.12.6: the previous object "can
// still be remembered by rules or abilities that refer to past game
// states"). A facedown installed Runner card has no card type, subtypes or
// cost (CR 8.1.4a, 1.8.4b). It is still an installed card (CR 8.1.4d), so it
// can be the card trashed. That it turns faceup once it is in the heap
// (CR 8.1.4c) does not give it, as trashed, the characteristics it lacked.
//
// Official ruling: NISEI Uprising Release Notes, Simulchip entry: trashing
// an already-facedown Harbinger with Aesop's Pawnshop does not satisfy
// Simulchip's "an installed program has already been trashed this turn", so
// the Runner must pay Simulchip's additional cost; "Runner cards installed
// facedown do not have card types, and trashing one does not turn it faceup
// until after it enters the heap."
// ---------------------------------------------------------------------------

const installed = (s: GameState, id: string) =>
  s.cards[id]?.zone === "runner:installed";

describe('World Tree: "you may trash 1 of your other installed cards to search your stack for 1 card of the same type" (CR 8.1.4a, 8.1.4d, 1.12.6)', () => {
  const STACK = ["spy-camera", "corroder", "kati-jones"];
  const STACK_IDS = ["spy-camera-1", "corroder-1", "kati-jones-1"];

  /** After the first successful run, trash `trashed` with World Tree. */
  function trashWithWorldTree(b: Built, trashed: string) {
    let s = act(b.s, { type: "basic_run", serverId: "archives" });
    s = passRun(s);
    const trashOptions =
      engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id) ?? [];
    expect(
      trashOptions.some((o) => o.includes(trashed)),
      `${trashed} can be trashed: it is an installed card (CR 8.1.4d)`,
    ).toBe(true);
    s = choose(s, trashed);
    expect(s.runner.discardPile, `${trashed} trashed`).toContain(trashed);
    const offered =
      engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id) ?? [];
    return {
      s,
      found: STACK_IDS.filter((id) => offered.some((o) => o.includes(id))),
    };
  }

  it("trashing a facedown Akamatsu Mem Chip finds no card: it had no type, so no stack card is of the same type, and nothing is installed (CR 8.1.4a)", () => {
    const b = build({
      down: ["akamatsu-mem-chip"],
      up: ["world-tree"],
      stack: STACK,
    });
    const { s, found } = trashWithWorldTree(b, b.down[0]!);
    expect(found, "stack cards the search can find").toEqual([]);
    expect(
      STACK_IDS.filter((id) => installed(s, id)),
      "stack cards installed",
    ).toEqual([]);
  });

  it("control: trashing a faceup Akamatsu Mem Chip finds hardware, the stack's Spy Camera, and installs it (CR 8.1.4a)", () => {
    const b = build({
      up: ["world-tree", "akamatsu-mem-chip"],
      stack: STACK,
    });
    const { s, found } = trashWithWorldTree(b, b.up[1]!);
    expect(found).toEqual(["spy-camera-1"]);
    expect(installed(choose(s, "spy-camera-1"), "spy-camera-1")).toBe(true);
  });
});

describe('Independent Thinking: "Draw 1 card for each card trashed (or 2 cards for each card trashed if you trashed at least 1 directive)." (CR 8.1.4a, 1.8.4b, 1.12.6)', () => {
  const STACK = [
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
  ];

  function drawsTrashing(b: Built, trashed: string): number {
    let s = play(b.s, b.grip[0]!);
    s = choose(s, trashed);
    if (s.pendingChoice) s = choose(s, "done");
    expect(s.runner.discardPile, `${trashed} trashed`).toContain(trashed);
    return deckCount(b.s) - deckCount(s);
  }

  it("trashing only a facedown Safety First draws 1 card, not 2: a facedown card has no subtypes, so no directive was trashed (CR 8.1.4a)", () => {
    const b = build({
      down: ["safety-first"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    expect(drawsTrashing(b, b.down[0]!)).toBe(1);
  });

  it("control: trashing only a faceup Safety First (a directive) draws 2 cards (CR 8.1.4a)", () => {
    const b = build({
      up: ["safety-first"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    expect(drawsTrashing(b, b.up[0]!)).toBe(2);
  });
});

describe('"Knickknack" O\'Brian: "you may trash 1 of your other installed cards. If you do, gain credits equal to its printed install cost and draw 1 card." (CR 8.1.4a, 1.8.4b, 1.12.6)', () => {
  function trashAsRunBegins(b: Built, trashed: string) {
    let s = act(b.s, { type: "basic_run", serverId: "archives" });
    s = choose(s, `trash:${trashed}`);
    expect(s.runner.discardPile, `${trashed} trashed`).toContain(trashed);
    return {
      credits: s.runner.credits - b.s.runner.credits,
      drawn: deckCount(b.s) - deckCount(s),
    };
  }

  it("trashing a facedown Gordian Blade gains 0 credits (it had no cost) and still draws 1 card (CR 8.1.4a)", () => {
    const b = build({ down: ["gordian-blade"], up: ["knickknack-obrian"] });
    expect(trashAsRunBegins(b, b.down[0]!)).toEqual({ credits: 0, drawn: 1 });
  });

  it("control: trashing a faceup Gordian Blade (printed install cost 4) gains 4 credits and draws 1 card (CR 8.1.4a)", () => {
    const b = build({ up: ["knickknack-obrian", "gordian-blade"] });
    expect(trashAsRunBegins(b, b.up[1]!)).toEqual({ credits: 4, drawn: 1 });
  });
});

describe('Simulchip: "As an additional cost to use this hardware, trash 1 installed program. Ignore this cost if an installed program has already been trashed this turn." (CR 8.1.4a, 1.12.6; NISEI Uprising Release Notes, Simulchip)', () => {
  // Independent Thinking ("Trash up to 5 of your installed cards.") trashes
  // the Corroder first, this turn, by a means other than Simulchip.
  const STACK = ["sure-gamble", "sure-gamble", "sure-gamble"];

  /** Play Independent Thinking and trash only `trashed` with it. */
  function trashFirst(b: Built, trashed: string): GameState {
    let s = play(b.s, b.grip[0]!);
    s = choose(s, trashed);
    if (s.pendingChoice) s = choose(s, "done");
    expect(s.runner.discardPile, `${trashed} trashed`).toContain(trashed);
    return s;
  }

  const simulchipOffered = (s: GameState, simulchip: string) =>
    legalActions(s).some(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === simulchip &&
        a.abilityId === "simulchip-install",
    );

  /**
   * Use Simulchip and answer its choices as a Runner keeping their programs
   * would: install the trashed Corroder from the heap, trash nothing the
   * Runner may decline to trash, and trash the faceup Gordian Blade only
   * when a program must be trashed.
   */
  function useSimulchip(
    s: GameState,
    simulchip: string,
    corroder: string,
    gordian: string,
  ): GameState {
    s = use(s, simulchip, "simulchip-install");
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const options =
        engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id) ?? [];
      s = choose(
        s,
        options.some((o) => o.includes(corroder))
          ? corroder
          : options.some((o) => o.includes("done"))
            ? "done"
            : gordian,
      );
    }
    return s;
  }

  it("with no faceup program installed, after a facedown Corroder was trashed this turn, Simulchip cannot be used: its cost is not ignored (CR 8.1.4a)", () => {
    const b = build({
      down: ["corroder"],
      up: ["simulchip"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    const s = trashFirst(b, b.down[0]!);
    expect(simulchipOffered(s, b.up[0]!)).toBe(false);
  });

  it("with a faceup Gordian Blade installed, after a facedown Corroder was trashed this turn, using Simulchip trashes the Gordian Blade as its cost (CR 8.1.4a)", () => {
    const b = build({
      down: ["corroder"],
      up: ["simulchip", "gordian-blade"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    let s = trashFirst(b, b.down[0]!);
    s = useSimulchip(s, b.up[0]!, b.down[0]!, b.up[1]!);
    expect(installed(s, b.down[0]!), "Corroder installed from the heap").toBe(
      true,
    );
    expect(s.runner.discardPile, "Gordian Blade trashed as the cost").toContain(
      b.up[1],
    );
  });

  it("control: with no other program installed, after a faceup Corroder was trashed this turn, the cost is ignored and Simulchip installs the Corroder from the heap (CR 8.1.4a)", () => {
    const b = build({
      up: ["simulchip", "corroder"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    let s = trashFirst(b, b.up[1]!);
    expect(simulchipOffered(s, b.up[0]!)).toBe(true);
    s = useSimulchip(s, b.up[0]!, b.up[1]!, "gordian-blade");
    expect(installed(s, b.up[1]!)).toBe(true);
  });

  it("control: with a faceup Gordian Blade installed, after a faceup Corroder was trashed this turn, Simulchip leaves the Gordian Blade installed (CR 8.1.4a)", () => {
    const b = build({
      up: ["simulchip", "gordian-blade", "corroder"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    let s = trashFirst(b, b.up[2]!);
    s = useSimulchip(s, b.up[0]!, b.up[2]!, b.up[1]!);
    expect(installed(s, b.up[2]!), "Corroder installed from the heap").toBe(
      true,
    );
    expect(installed(s, b.up[1]!), "Gordian Blade not trashed").toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 14-16. A facedown card trashed: no card type when trashed (CR 8.1.4a,
// 8.1.4c)
//
// A trigger on a card of some type being trashed does not see a facedown
// installed card trashed: it has no card type when it is trashed, and it
// turns faceup only after it enters the heap (CR 8.1.4c; NISEI Uprising
// Release Notes, Simulchip: "Runner cards installed facedown do not have
// card types, and trashing one does not turn it faceup until after it
// enters the heap.").
// ---------------------------------------------------------------------------

describe('Aniccam: "The first time each turn an event is trashed (from any location), draw 1 card." (CR 8.1.4a, 8.1.4c)', () => {
  const STACK = ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"];

  it("trashing a facedown Sure Gamble (printed as an event) with \"Knickknack\" O'Brian draws only Knickknack's 1 card: Aniccam draws nothing (CR 8.1.4a)", () => {
    // "Knickknack" O'Brian: "The first time each turn a run begins, you
    // may trash 1 of your other installed cards. If you do, gain credits
    // equal to its printed install cost and draw 1 card."
    const b = build({
      down: ["sure-gamble"],
      up: ["aniccam", "knickknack-obrian"],
      stack: STACK,
    });
    let s = act(b.s, { type: "basic_run", serverId: "archives" });
    s = choose(s, `trash:${b.down[0]!}`);
    expect(s.runner.discardPile, "Sure Gamble trashed").toContain(b.down[0]);
    expect(deckCount(b.s) - deckCount(s)).toBe(1);
  });

  it("control: trashing a Sure Gamble from the grip with Capstone (no copy installed, so Capstone draws none) draws Aniccam's 1 card (CR 8.1.4a)", () => {
    // Capstone: "[click]: Trash any number of cards from your grip. For
    // each trashed card of which you have another copy installed, draw 1
    // card."
    const b = build({
      up: ["aniccam", "capstone"],
      grip: ["sure-gamble"],
      stack: STACK,
    });
    let s = use(b.s, b.up[1]!, "capstone-trash-grip");
    s = choose(s, b.grip[0]!);
    if (s.pendingChoice) s = choose(s, "done");
    expect(s.runner.discardPile, "Sure Gamble trashed").toContain(b.grip[0]);
    expect(deckCount(b.s) - deckCount(s)).toBe(1);
  });
});

/**
 * Play Independent Thinking ("Trash up to 5 of your installed cards. Draw 1
 * card for each card trashed ...") and trash only `trashed` with it. Every
 * other choice that opens is answered with the option whose id contains
 * `answer` when there is one; whether one was offered is returned.
 */
function trashWithIndependentThinking(
  b: Built,
  trashed: string,
  answer: string,
): { s: GameState; offered: boolean } {
  let s = play(b.s, b.grip[0]!);
  s = choose(s, trashed);
  if (s.pendingChoice) s = choose(s, "done");
  let offered = false;
  for (let i = 0; i < 4 && s.pendingChoice; i++) {
    const options =
      engineIdView(s, "runner").pendingChoice?.options.map((o) => o.id) ?? [];
    if (!options.some((o) => o.includes(answer))) break;
    offered = true;
    s = choose(s, answer);
  }
  expect(s.runner.discardPile, `${trashed} trashed`).toContain(trashed);
  return { s, offered };
}

describe('District 99: "The first time each turn a program or a piece of hardware is trashed (from any location), you may place 1 power counter on District 99." (CR 8.1.4a, 8.1.4c)', () => {
  const STACK = ["sure-gamble", "sure-gamble", "sure-gamble"];

  it("trashing a facedown Corroder does not offer the power counter: it had no card type when trashed (CR 8.1.4a)", () => {
    const b = build({
      down: ["corroder"],
      up: ["district-99"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    expect(
      trashWithIndependentThinking(b, b.down[0]!, "place-power").offered,
    ).toBe(false);
  });

  it("control: trashing a faceup Corroder offers the power counter (CR 8.1.4a)", () => {
    const b = build({
      up: ["district-99", "corroder"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    expect(
      trashWithIndependentThinking(b, b.up[1]!, "place-power").offered,
    ).toBe(true);
  });
});

describe('Q-Coherence Chip: "When an installed program is trashed, trash this hardware." (CR 8.1.4a, 8.1.4c)', () => {
  const STACK = ["sure-gamble", "sure-gamble", "sure-gamble"];

  it("trashing a facedown Corroder leaves Q-Coherence Chip installed: no installed program was trashed (CR 8.1.4a)", () => {
    const b = build({
      down: ["corroder"],
      up: ["q-coherence-chip"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    const { s } = trashWithIndependentThinking(b, b.down[0]!, "none");
    expect(installed(s, b.up[0]!)).toBe(true);
  });

  it("control: trashing a faceup Corroder trashes Q-Coherence Chip too (CR 8.1.4a)", () => {
    const b = build({
      up: ["q-coherence-chip", "corroder"],
      grip: ["independent-thinking"],
      stack: STACK,
    });
    const { s } = trashWithIndependentThinking(b, b.up[1]!, "none");
    expect(s.runner.discardPile).toContain(b.up[0]);
  });
});
