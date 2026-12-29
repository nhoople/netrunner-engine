/**
 * Runner installs made by card abilities from the grip and the heap
 * (slice 6b of the CR audit's area 6). Every one goes through the Runner
 * install procedure, `installRunnerCard` (CR 8.5.16), through the
 * `install_runner_card` kind (src/effects/install/runnerEffectInstall.ts):
 * the card waits in the play area (CR 8.5.16a), the Runner declares where it
 * goes (CR 8.5.16b), trashes programs to make room (CR 8.5.16c, 8.5.6c),
 * then pays (CR 8.5.16d). An offer to install asks the same procedure, so a
 * card is offered exactly when its install would go ahead (CR 8.5.14,
 * 1.16.4b).
 *
 * Option ids: `choose-card:<id>` picks a program to trash first,
 * `choose-cards-done` stops picking, `install-onto:<rig|iceId|hostId>`
 * declares the destination.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  applyAction,
  evalEffect,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { engineIdView } from "../../helpers/seatView.js";
import { putCard } from "../../helpers/setup.js";
import { moveCard } from "../../../src/state/zones.js";
import { onProgramOrHardwareInstalled } from "../../../src/state/cardFlags/cardDeclarations.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";
import {
  drive,
  fresh,
  installIce,
  installRunner,
  must,
  optionIds,
  pick,
  runnerTurn,
  setIdentity,
  stackRd,
  toHand,
  walkThrough,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** A card in the heap. */
function toHeap(s: GameState, defId: string, id: string): void {
  putCard(s, defId, "runner:heap", { id });
}

/** A card on top of the stack. */
function toStack(s: GameState, defId: string, id: string): void {
  putCard(s, defId, "runner:stack", { id, index: 0 });
}

/**
 * Choose the card to install when the ability asks which. A grip install
 * asks even with one card; a heap install with one card does not.
 */
function chooseCard(s: GameState, optionId: string): GameState {
  return optionIds(s).includes(optionId) ? pick(s, optionId) : s;
}

/** The Runner's paid ability window, where Clone Chip is used. */
function paidWindow(s: GameState): GameState {
  s.timingKey = "runner.actionPaw";
  return s;
}

/** Trash `ids` first, from the open pick (CR 8.5.16c). */
function trashFirst(s: GameState, ids: string[]): GameState {
  for (const id of ids) s = pick(s, `choose-card:${id}`);
  if (optionIds(s).includes("choose-cards-done"))
    s = pick(s, "choose-cards-done");
  return s;
}

/** The Runner's turn, memory for one program, Corroder using it. */
function memoryFull(credits: number): GameState {
  const s = runnerTurn(fresh(), credits);
  s.runner.memoryLimit = 1;
  installRunner(s, "corroder", "cor-1");
  return s;
}

describe("an install from the grip by an ability (CR 8.5.16)", () => {
  it("Rigging Up: a program that needs room waits in the play area while the Runner trashes an installed program, then is installed paying 3 less (CR 8.5.16a, 8.5.16c, 8.5.6c, 8.5.11)", () => {
    let s = memoryFull(5);
    toHand(s, "runner", "gordian-blade", "gb-1");
    toHand(s, "runner", "rigging-up", "ru-1");
    s = must(s, { type: "play_event", cardId: "ru-1" });
    const credits = s.runner.credits;
    coversKind("install_runner_card");
    s = chooseCard(s, "install-gb-1");
    // Step c: the program waits in the play area, and the Runner is asked
    // which programs to trash before anything is paid.
    expect(s.cards["gb-1"]!.zone).toBe("runner:play-area");
    expect(optionIds(s)).toContain("choose-card:cor-1");
    expect(s.runner.credits).toBe(credits);
    const before = snapshot(s);
    s = trashFirst(s, ["cor-1"]);
    expectStateDelta(before, s, {
      "cards.gb-1.zone": { to: "runner:installed" },
      "cards.cor-1.zone": { to: "runner:heap" },
      // Gordian Blade costs 4, 3 less.
      "runner.credits": -1,
    });
  });

  it("Rigging Up: a pick that frees too little memory is asked again (CR 3.9.3b)", () => {
    let s = runnerTurn(fresh(), 5);
    s.runner.memoryLimit = 3;
    installRunner(s, "corroder", "cor-1");
    // Battering Ram and Magnum Opus each use 2 memory.
    installRunner(s, "battering-ram", "big-1");
    toHand(s, "runner", "magnum-opus", "gb-1");
    toHand(s, "runner", "rigging-up", "ru-1");
    s = chooseCard(
      must(s, { type: "play_event", cardId: "ru-1" }),
      "install-gb-1",
    );
    // Corroder alone frees 1 of the 2 needed.
    s = trashFirst(s, ["cor-1"]);
    expect(s.cards["gb-1"]!.zone).toBe("runner:play-area");
    expect(optionIds(s)).toContain("choose-card:big-1");
    s = trashFirst(s, ["big-1"]);
    expect(s.cards["gb-1"]!.zone).toBe("runner:installed");
  });

  it("Rigging Up: a facedown card is not a program, so it uses no memory and is not offered to trash (CR 8.1.4a)", () => {
    // Memory for one program, Corroder in it, and a facedown card.
    let s = memoryFull(5);
    installRunner(s, "corroder", "fd-1").faceup = false;
    toHand(s, "runner", "gordian-blade", "gb-1");
    toHand(s, "runner", "rigging-up", "ru-1");
    s = chooseCard(
      must(s, { type: "play_event", cardId: "ru-1" }),
      "install-gb-1",
    );
    expect(optionIds(s)).toContain("choose-card:cor-1");
    expect(optionIds(s)).not.toContain("choose-card:fd-1");
    s = trashFirst(s, ["cor-1"]);
    expect(s.cards["gb-1"]!.zone).toBe("runner:installed");
    expect(s.cards["fd-1"]!.zone).toBe("runner:installed");
  });

  it("Rigging Up does not offer a program that can never fit, even after trashing every installed program (CR 8.5.14, 8.5.6c)", () => {
    let s = runnerTurn(fresh(), 5);
    s.runner.memoryLimit = 0;
    toHand(s, "runner", "gordian-blade", "gb-1");
    toHand(s, "runner", "rigging-up", "ru-1");
    s = must(s, { type: "play_event", cardId: "ru-1" });
    expect(optionIds(s)).not.toContain("install-gb-1");
    expect(s.runner.hand).toContain("gb-1");
  });

  it("The Artist installs a trojan from the grip on a piece of ice the Runner declares, never in the rig (CR 1.13.6c, 8.5.16b)", () => {
    let s = runnerTurn(fresh(), 5);
    installIce(s, "ice-wall", "iw-hq", "hq");
    installIce(s, "ice-wall", "iw-rd", "rd");
    installRunner(s, "the-artist", "ta-1");
    toHand(s, "runner", "botulus", "bo-1");
    // A click ability is an action (CR 5.2.1).
    s = must(s, {
      type: "use_paid_ability",
      cardId: "ta-1",
      abilityId: "the-artist-install",
    });
    s = chooseCard(s, "install-bo-1");
    const destinations = optionIds(s);
    expect(destinations).toEqual(
      expect.arrayContaining(["install-onto:iw-hq", "install-onto:iw-rd"]),
    );
    expect(destinations).not.toContain("install-onto:rig");
    expect(s.cards["bo-1"]!.zone).toBe("runner:play-area");
    const before = snapshot(s);
    s = pick(s, "install-onto:iw-rd");
    expectStateDelta(before, s, {
      "cards.bo-1.hostId": { to: "iw-rd" },
      // Botulus costs 2, 1 less.
      "runner.credits": -1,
    });
  });
});

describe("the destination an ability's install declares (CR 8.5.16b)", () => {
  it("Mass Install: the Runner chooses the rig or Dhegdheer for the next program, each named with what it costs there (CR 8.5.16b, 8.5.5)", () => {
    let s = runnerTurn(fresh(), 5);
    installRunner(s, "dhegdheer", "dh-1");
    toHand(s, "runner", "corroder", "co-1");
    // Mass Install is resolving in the play area (CR 8.6.7a).
    putCard(s, "mass-install", "runner:play-area", { id: "mi-1" });
    const started = evalEffect(
      { state: s, sourceId: "mi-1" },
      {
        op: "do",
        action: {
          kind: "install_up_to_n_programs_from_grip_discount",
          remaining: 1,
          discount: 0,
        },
      },
    );
    if (!started.ok) throw new Error(started.error);
    s = pick(s, "monolith:co-1");
    const labels = Object.fromEntries(
      (s.pendingChoice?.options ?? []).map((o) => [o.id, o.label]),
    );
    // Corroder costs 2; Dhegdheer lowers it by 1.
    expect(labels["install-onto:rig"]).toBe("In the rig (2¢)");
    expect(labels["install-onto:dh-1"]).toBe("On Dhegdheer (1¢)");
    s = pick(s, "install-onto:dh-1");
    expect(s.cards["co-1"]!.hostId).toBe("dh-1");
    expect(s.runner.credits).toBe(4);
  });
});

describe("credits that pay for an install (CR 1.16.4b, 8.5.16d)", () => {
  /** Topan with Cyberfeeder's recurring credit, no credits in the pool. */
  function topan(defId: string, id: string): GameState {
    const s = runnerTurn(fresh(), 0);
    setIdentity(s, "runner", "topan-ormas-leader");
    installRunner(s, "cyberfeeder", "cf-1").recurringCredits = 1;
    toHand(s, "runner", defId, id);
    toHand(s, "runner", "sure-gamble", "sg-1");
    return must(s, {
      type: "use_paid_ability",
      cardId: s.runner.identityId,
      abilityId: "topan-install",
    });
  }

  it("Topan installs a virus program that Cyberfeeder's credit pays for: Medium costs 3, 2 less (CR 1.16.4b)", () => {
    const s = drive(
      chooseCard(topan("medium", "md-1"), "install-md-1"),
      (x) => !x.pendingChoice,
    );
    expect(s.runner.installed).toContain("md-1");
    expect(s.cards["cf-1"]!.recurringCredits ?? 0).toBe(0);
  });

  it("Topan with Bug Out Bag: X may go as high as the credits plus the 2 less (CR 8.5.11b)", () => {
    const s = chooseCard(topan("bug-out-bag", "bob-1"), "install-bob-1");
    expect(optionIds(s)).toContain("install-cost-x:2");
    expect(optionIds(s)).not.toContain("install-cost-x:3");
  });

  it("Topan with Bug Out Bag and Patchwork: X may be 2 higher again (CR 8.5.11b)", () => {
    const board = topan("bug-out-bag", "bob-1");
    installRunner(board, "patchwork", "pw-1");
    const s = chooseCard(board, "install-bob-1");
    expect(optionIds(s)).toContain("install-cost-x:4");
    expect(optionIds(s)).not.toContain("install-cost-x:5");
  });

  // Credits set directly on Paladin Poemu: how they got there is not under
  // test.
  it("Topan with Bug Out Bag: X counts the credits on Paladin Poemu too (CR 1.10.4b, 8.5.11b)", () => {
    const board = topan("bug-out-bag", "bob-1");
    installRunner(board, "paladin-poemu", "pp-1");
    board.cards["pp-1"]!.hostedCredits = 1;
    const s = chooseCard(board, "install-bob-1");
    expect(optionIds(s)).toContain("install-cost-x:3");
    expect(optionIds(s)).not.toContain("install-cost-x:4");
  });

  // "When you install that card, suffer 1 meat damage" refers to the
  // install: with nothing installed there is no damage. The pool dropping
  // while the Runner picks the program to trash stands in for a trashed
  // program's credits leaving with it (Cezve, ruling 2).
  it("Topan: when the install does not happen after the trash pick, the Runner suffers no meat damage (CR 8.5.14, 1.2.1)", () => {
    const board = (poolAfterPick: number): GameState => {
      let s = runnerTurn(fresh(), 1);
      s.runner.memoryLimit = 1;
      installRunner(s, "corroder", "cor-1");
      setIdentity(s, "runner", "topan-ormas-leader");
      toHand(s, "runner", "medium", "md-1");
      toHand(s, "runner", "sure-gamble", "sg-1");
      s = chooseCard(
        must(s, {
          type: "use_paid_ability",
          cardId: s.runner.identityId,
          abilityId: "topan-install",
        }),
        "install-md-1",
      );
      expect(optionIds(s)).toContain("choose-card:cor-1");
      s.runner.credits = poolAfterPick;
      return drive(trashFirst(s, ["cor-1"]), (x) => !x.pendingChoice);
    };
    // Control: Medium costs 3, 2 less; the 1 credit pays, and the damage
    // trashes Sure Gamble.
    const control = board(1);
    expect(control.runner.installed).toContain("md-1");
    expect(control.runner.discardPile).toContain("sg-1");
    const s = board(0);
    expect(s.runner.installed).not.toContain("md-1");
    expect(s.runner.hand).toContain("md-1");
    expect(s.runner.hand).toContain("sg-1");
  });

  it("Topan does not offer a program Cyberfeeder's credit cannot pay for: Gordian Blade is not a virus (CR 1.16.4b, 8.5.14)", () => {
    const s = topan("gordian-blade", "gb-1");
    expect(optionIds(s)).not.toContain("install-gb-1");
    expect(s.runner.installed).not.toContain("gb-1");
  });
});

describe("an install from the heap by an ability (CR 8.5.16)", () => {
  it("Clone Chip installs a program from the heap that needs room, trashing an installed program first, and Exile draws for it (CR 8.5.6c, 8.5.16c, 9.6.2)", () => {
    let s = memoryFull(5);
    setIdentity(s, "runner", "exile-streethawk");
    toStack(s, "sure-gamble", "sg-1");
    toHeap(s, "gordian-blade", "gb-1");
    installRunner(s, "clone-chip", "cc-1");
    s = must(paidWindow(s), {
      type: "use_paid_ability",
      cardId: "cc-1",
      abilityId: "clone-chip-install",
    });
    s = chooseCard(s, "install:gb-1");
    expect(s.cards["gb-1"]!.zone).toBe("runner:play-area");
    const before = snapshot(s);
    s = trashFirst(s, ["cor-1"]);
    s = drive(s, (x) => !x.pendingChoice && x.runner.hand.includes("sg-1"));
    expectStateDelta(before, s, {
      "cards.gb-1.zone": { to: "runner:installed" },
      "cards.cor-1.zone": { to: "runner:heap" },
      "runner.credits": -4,
    });
    // Exile: "Whenever you install a program from your heap, draw 1 card."
    expect(s.runner.hand).toContain("sg-1");
  });

  it("Clone Chip offers only the heap programs the Runner can pay for (CR 1.16.4b, 8.5.14)", () => {
    let s = runnerTurn(fresh(), 2);
    toHeap(s, "gordian-blade", "gb-1");
    toHeap(s, "corroder", "cor-2");
    installRunner(s, "clone-chip", "cc-1");
    s = must(paidWindow(s), {
      type: "use_paid_ability",
      cardId: "cc-1",
      abilityId: "clone-chip-install",
    });
    // Gordian Blade costs 4: only Corroder is offered, and with one card
    // to choose it is installed.
    expect(optionIds(s)).not.toContain("install:gb-1");
    s = chooseCard(s, "install:cor-2");
    expect(s.runner.installed).toContain("cor-2");
    expect(s.runner.discardPile).toContain("gb-1");
  });
});

describe("a facedown install by an ability (CR 8.1.4)", () => {
  it("Hunting Grounds installs the top 3 cards of the stack facedown, paying nothing, one at a time (CR 8.1.4, 8.5.5)", () => {
    let s = runnerTurn(fresh(), 0);
    toStack(s, "gordian-blade", "st-3");
    toStack(s, "sure-gamble", "st-2");
    toStack(s, "corroder", "st-1");
    installRunner(s, "hunting-grounds", "hg-1");
    s = must(paidWindow(s), {
      type: "use_paid_ability",
      cardId: "hg-1",
      abilityId: "hunting-grounds-install",
    });
    for (const id of ["st-1", "st-2", "st-3"]) {
      const card = s.cards[id]!;
      expect(card.zone).toBe("runner:installed");
      expect(card.faceup).toBe(false);
      expect(card.rezzed).toBe(false);
    }
    // An event installs facedown too: a facedown card has no type
    // (CR 8.1.4a), and the card's text says to install the card (CR 1.2.1
    // over 8.5.1, 3.7.1; decided 2026-12-05, no ruling at the cards pin).
    expect(s.runner.installed).toEqual(
      expect.arrayContaining(["st-1", "st-2", "st-3"]),
    );
    expect(s.runner.credits).toBe(0);
  });
});

describe("Apex installs an event facedown (CR 8.1.4a, 1.2.1)", () => {
  it("Apex's turn-begin install offers an event in the grip and installs it facedown: a facedown card has no type, and the card's text says to install it (CR 8.1.4a, 8.5.13a, 1.2.1 over 8.5.1, 3.7.1; decided 2026-12-05)", () => {
    let s = runnerTurn(fresh(), 0);
    setIdentity(s, "runner", "apex-invasive-predator");
    toHand(s, "runner", "sure-gamble", "sg-1");
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      { op: "do", action: { kind: "install_from_grip_facedown" } },
    );
    expect(r.ok).toBe(true);
    expect(optionIds(s)).toContain("apex-fd:sg-1");
    s = chooseCard(s, "apex-fd:sg-1");
    expect(s.cards["sg-1"]!.zone).toBe("runner:installed");
    expect(s.cards["sg-1"]!.faceup).toBe(false);
    expect(s.runner.installed).toContain("sg-1");
  });
});

describe("a facedown install meets no restriction that reads the card (CR 8.1.4a)", () => {
  it("Hunting Grounds under Apex installs a non-virtual resource facedown: Apex's restriction reads a card that has no characteristics (CR 8.1.4a)", () => {
    let s = runnerTurn(fresh(), 0);
    setIdentity(s, "runner", "apex-invasive-predator");
    toStack(s, "liberated-account", "la-1");
    installRunner(s, "hunting-grounds", "hg-1");
    s = must(paidWindow(s), {
      type: "use_paid_ability",
      cardId: "hg-1",
      abilityId: "hunting-grounds-install",
    });
    expect(s.cards["la-1"]!.zone).toBe("runner:installed");
    expect(s.cards["la-1"]!.faceup).toBe(false);
  });
});

describe("install instead of breaching (CR 9.9.11a)", () => {
  /** A successful run on R&D with Eden Shard in the grip. */
  function edenRun(): GameState {
    let s = runnerTurn(fresh(), 0);
    stackRd(s, [["hedge-fund", "hf-top"]]);
    toHand(s, "runner", "eden-shard", "es-1");
    s = must(s, { type: "basic_run", serverId: "rd" });
    return drive(s, (x) => Boolean(x.pendingChoice));
  }

  it("Eden Shard: the Runner may install it from the grip, ignoring all costs, instead of breaching R&D (CR 9.9.11a, 1.16.5c)", () => {
    let s = edenRun();
    expect(optionIds(s)).toEqual(expect.arrayContaining(["breach", "install"]));
    // The Corp and a spectator are not shown the choice: it would tell them
    // the card is in the grip (CR 10.2.2a).
    expect(engineIdView(s, "runner").pendingChoice).not.toBeNull();
    expect(engineIdView(s, "corp").pendingChoice).toBeNull();
    expect(engineIdView(s, "spectator").pendingChoice).toBeNull();
    coversKind("may_install_instead_of_breach");
    const before = snapshot(s);
    s = pick(s, "install");
    expectStateDelta(before, s, {
      "cards.es-1.zone": { to: "runner:installed" },
    });
    expect(s.runner.credits).toBe(0);
  });

  it("Eden Shard in a grip the Corp can see (revealed while the Runner is tagged): its question is open to the Corp (CR 10.2.3b)", () => {
    let s = runnerTurn(fresh(), 0);
    s.cards[s.corp.identityId]!.revealGripWhileRunnerTagged = true;
    s.runner.tags = 1;
    stackRd(s, [["hedge-fund", "hf-top"]]);
    toHand(s, "runner", "eden-shard", "es-1");
    s = must(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => Boolean(x.pendingChoice));
    expect(optionIds(s)).toEqual(expect.arrayContaining(["breach", "install"]));
    expect(engineIdView(s, "corp").pendingChoice).not.toBeNull();
    expect(engineIdView(s, "spectator").pendingChoice).not.toBeNull();
  });

  it("Eden Shard: declining leaves it in the grip and R&D is breached (CR 9.9.11a)", () => {
    const declined = walkThrough(pick(edenRun(), "breach"));
    expect(declined.state.runner.hand).toContain("es-1");
    expect(declined.accessed).toContain("hf-top");
    // Installed instead, R&D is not breached and nothing is accessed.
    const installed = walkThrough(pick(edenRun(), "install"));
    expect(installed.accessed).toEqual([]);
  });
});

describe("a Shard in the grip leaves no trace the Corp can see (CR 10.2.2a, 10.2.2b)", () => {
  /** A successful run on `serverId` with `defId` as the grip's one card, `g-1`. */
  function runWith(
    defId: string,
    serverId: "rd" | "hq" | "archives",
  ): GameState {
    const s = runnerTurn(fresh(), 0);
    stackRd(s, [["hedge-fund", "hf-top"]]);
    emptyGrip(s);
    toHand(s, "runner", defId, "g-1");
    return toSuccessChoice(runFrom(s, serverId));
  }

  /** Start a run with applyAction alone (see toSuccessChoice). */
  function runFrom(
    s: GameState,
    serverId: "rd" | "hq" | "archives",
  ): GameState {
    const result = applyAction(s, { type: "basic_run", serverId });
    if (!result.ok) throw new Error(result.error);
    return result.state;
  }

  /** Move the dealt grip to the heap, through moveCard. */
  function emptyGrip(s: GameState): void {
    for (const id of [...s.runner.hand]) moveCard(s, id, "runner:heap");
  }

  /**
   * Pass on through the run until a choice opens or the breach begins, with
   * applyAction alone: `must`, `drive` and `passIdle` answer the one-option
   * "Breach" question these tests read.
   */
  function toSuccessChoice(s: GameState): GameState {
    for (let i = 0; i < 50; i++) {
      if (s.pendingChoice || !s.run || s.run.breaching) return s;
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) return s;
      const result = applyAction(s, next);
      if (!result.ok) throw new Error(result.error);
      s = result.state;
    }
    return s;
  }

  for (const [shard, serverId] of [
    ["eden-shard", "rd"],
    ["utopia-shard", "hq"],
    ["hades-shard", "archives"],
  ] as const) {
    it(`${shard}: the Corp and a spectator see the same successful run on ${serverId} whether the grip holds the Shard or another card; with none the Runner can only breach`, () => {
      const withShard = runWith(shard, serverId);
      const without = runWith("sure-gamble", serverId);
      expect(optionIds(withShard)).toEqual(["breach", "install"]);
      expect(optionIds(without)).toEqual(["breach"]);
      expect(without.timingKey).toBe(withShard.timingKey);
      for (const viewer of ["corp", "spectator"] as const) {
        expect(engineIdView(without, viewer), viewer).toEqual(
          engineIdView(withShard, viewer),
        );
      }
      const breached = walkThrough(pick(without, "breach"));
      expect(breached.state.runner.hand).toContain("g-1");
    });
  }

  it("two Eden Shards in a hand-built grip stop the run once, as one card does: the second would find the breach already replaced (CR 9.9.11a, 10.2.2b)", () => {
    const one = runWith("sure-gamble", "rd");
    const s = runnerTurn(fresh(), 0);
    stackRd(s, [["hedge-fund", "hf-top"]]);
    emptyGrip(s);
    toHand(s, "runner", "eden-shard", "g-1");
    toHand(s, "runner", "eden-shard", "g-2");
    const two = toSuccessChoice(runFrom(s, "rd"));
    expect(two.pendingAbilities).toHaveLength(0);
    for (const viewer of ["corp", "spectator"] as const) {
      const shown = engineIdView(two, viewer);
      expect(shown.pendingChoice, viewer).toEqual(
        engineIdView(one, viewer).pendingChoice,
      );
      expect(shown.timingKey, viewer).toBe(one.timingKey);
    }
  });

  it("Jailbreak's draw reaches the grip before the Runner is asked, and an Eden Shard it draws was not in the grip when the run was declared successful (CR 8.4.5c, 9.6.2)", () => {
    let s = runnerTurn(fresh(), 5);
    stackRd(s, [["hedge-fund", "hf-top"]]);
    emptyGrip(s);
    toHand(s, "runner", "sure-gamble", "g-1");
    toHand(s, "runner", "jailbreak", "jb");
    toStack(s, "eden-shard", "drawn");
    const played = applyAction(s, {
      type: "play_event",
      cardId: "jb",
      serverId: "rd",
    });
    if (!played.ok) throw new Error(played.error);
    s = toSuccessChoice(played.state);
    // Jailbreak's "if successful" ability and the grip's stand-in are
    // pending together; the Runner orders them (CR 6.7.4, 9.2.8d). The
    // stand-in is not named by the grip card it stands on (CR 10.2.2b).
    const labels = (s.pendingChoice?.options ?? []).map((o) => o.label);
    expect(labels).toEqual([
      "Jailbreak",
      "No card in the grip to install instead of breaching",
    ]);
    const ordered = applyAction(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    if (!ordered.ok) throw new Error(ordered.error);
    s = ordered.state;
    expect(s.cards["drawn"]!.zone).toBe("runner:grip");
    expect(s.runner.hand).toContain("drawn");
    expect(optionIds(s)).toEqual(["breach"]);
  });

  it("Utopia Shard installed instead of breaching HQ leaves Security Testing nothing to replace, so its first time this turn is spent (CR 9.9.11a, 9.3.2b)", () => {
    let s = runnerTurn(fresh(), 5);
    emptyGrip(s);
    installRunner(s, "security-testing", "st");
    s.cards["st"]!.namedServerId = "hq";
    toHand(s, "runner", "utopia-shard", "g-1");
    toHand(s, "runner", "account-siphon", "siphon");
    const played = applyAction(s, {
      type: "play_event",
      cardId: "siphon",
      serverId: "hq",
    });
    if (!played.ok) throw new Error(played.error);
    s = toSuccessChoice(played.state);
    expect(optionIds(s)).toEqual(["breach", "install"]);
    const credits = s.runner.credits;
    s = walkThrough(pick(s, "install")).state;
    expect(s.runner.installed).toContain("g-1");
    expect(s.runner.credits).toBe(credits);
    expect(s.cards["st"]!.namedServerId).toBeUndefined();
  });

  /** Choose the option labelled `label`, with applyAction alone. */
  function chooseLabel(s: GameState, label: string): GameState {
    const option = s.pendingChoice?.options.find((o) => o.label === label);
    if (!option) throw new Error(`no option labelled ${label}`);
    const result = applyAction(s, {
      type: "choose_option",
      optionId: option.id,
    });
    if (!result.ok) throw new Error(result.error);
    return result.state;
  }

  it("Security Testing and Utopia Shard are pending together on a successful HQ run, and the Runner orders them: Security Testing first leaves the Shard nothing to replace (CR 9.2.8d, 9.9.11, 9.9.11a)", () => {
    let s = runnerTurn(fresh(), 0);
    emptyGrip(s);
    installRunner(s, "security-testing", "st");
    s.cards["st"]!.namedServerId = "hq";
    toHand(s, "runner", "utopia-shard", "g-1");
    s = toSuccessChoice(runFrom(s, "hq"));
    expect(s.pendingChoice?.options.map((o) => o.label)).toEqual([
      "Security Testing",
      "Utopia Shard: install it instead of breaching",
    ]);
    s = chooseLabel(s, "Security Testing");
    expect(s.runner.credits).toBe(2);
    expect(s.cards["st"]!.namedServerId).toBeUndefined();
    // The Shard finds the breach already replaced: no question.
    expect(s.pendingChoice ?? null).toBeNull();
    expect(s.cards["g-1"]!.zone).toBe("runner:grip");
  });

  it("Patron and Utopia Shard: the Shard first installs it instead of breaching, and Patron then has nothing to replace and draws nothing, its first time this turn spent (CR 9.2.8d, 9.9.11a)", () => {
    let s = runnerTurn(fresh(), 0);
    emptyGrip(s);
    installRunner(s, "patron", "pa");
    s.cards["pa"]!.namedServerId = "hq";
    toHand(s, "runner", "utopia-shard", "g-1");
    const stack = s.runner.deck.length;
    s = toSuccessChoice(runFrom(s, "hq"));
    s = chooseLabel(s, "Utopia Shard: install it instead of breaching");
    expect(optionIds(s)).toEqual(["breach", "install"]);
    s = chooseLabel(
      s,
      s.pendingChoice!.options.find((o) => o.id === "install")!.label,
    );
    expect(s.cards["g-1"]!.zone).toBe("runner:installed");
    expect(s.runner.deck.length).toBe(stack);
    expect(s.cards["pa"]!.namedServerId).toBeUndefined();
  });

  it("with an empty grip there can be no Shard, so the run is not paused for one (CR 10.2.3a)", () => {
    let s = runnerTurn(fresh(), 0);
    stackRd(s, [["hedge-fund", "hf-top"]]);
    emptyGrip(s);
    s = toSuccessChoice(runFrom(s, "rd"));
    expect(s.pendingChoice?.options.map((o) => o.id) ?? []).not.toContain(
      "breach",
    );
  });
});

describe("abilities that care where the card came from (CR 1.2.1)", () => {
  it("Bazaar offers another copy only for hardware installed from the grip, not from the heap", () => {
    const s = runnerTurn(fresh(), 10);
    installRunner(s, "bazaar", "baz-1");
    installRunner(s, "desperado", "d-1");
    toHand(s, "runner", "desperado", "d-2");
    onProgramOrHardwareInstalled(s, "d-1", "runner:heap");
    expect(s.pendingChoice).toBeNull();
    onProgramOrHardwareInstalled(s, "d-1", "runner:grip");
    expect(s.pendingChoice?.sourceId).toBe("baz-1");
  });
});

describe("what the other seat sees of an install among hidden cards (CR 10.2.2a, 8.7.2e)", () => {
  /** The options the Corp and a spectator are shown of the open choice. */
  function shownToOthers(s: GameState): Array<string[] | undefined> {
    return (["corp", "spectator"] as const).map((viewer) =>
      engineIdView(s, viewer).pendingChoice?.options.map((o) => o.label),
    );
  }

  it("Rigging Up: the Corp and a spectator see that the Runner chooses, not how many grip cards can be installed (CR 10.2.2a)", () => {
    let s = runnerTurn(fresh(), 5);
    toHand(s, "runner", "gordian-blade", "gb-1");
    toHand(s, "runner", "corroder", "cr-1");
    toHand(s, "runner", "rigging-up", "ru-1");
    s = must(s, { type: "play_event", cardId: "ru-1" });
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["install-gb-1", "install-cr-1"]),
    );
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
    // The flag a host reads to word its log is set, so the log does not
    // tell which option was picked either.
    expect(s.pendingChoice?.optionCountHidden).toBe(true);
  });

  it("Rigging Up: with one grip card it can install, the Runner is still asked, so the Corp cannot tell one from several (CR 10.2.2a)", () => {
    let s = runnerTurn(fresh(), 5);
    toHand(s, "runner", "corroder", "cr-1");
    toHand(s, "runner", "rigging-up", "ru-1");
    s = must(s, { type: "play_event", cardId: "ru-1" });
    expect(s.runner.installed).not.toContain("cr-1");
    expect(optionIds(s)).toContain("install-cr-1");
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
    s = pick(s, "install-cr-1");
    expect(s.runner.installed).toContain("cr-1");
  });

  it("Rosetta 2.0 and Compile: a search of the stack does not show the Corp how many programs it found (CR 8.7.2e, 10.2.2a)", () => {
    const s = runnerTurn(fresh(), 5);
    installRunner(s, "rosetta-2-0", "ro-1");
    installRunner(s, "wyrm", "wy-1");
    toStack(s, "gordian-blade", "gb-1");
    toStack(s, "corroder", "cr-1");
    const r = evalEffect(
      { state: s, sourceId: "ro-1" },
      {
        op: "do",
        action: { kind: "search_rosetta_rfg_program_install_non_virus" },
      },
    );
    expect(r.ok).toBe(true);
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["stack-install:gb-1", "stack-install:cr-1"]),
    );
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);

    const t = runnerTurn(fresh(), 5);
    toStack(t, "gordian-blade", "gb-2");
    toStack(t, "corroder", "cr-2");
    evalEffect(
      { state: t, sourceId: t.runner.identityId },
      { op: "do", action: { kind: "search_compile", zone: "stack" } },
    );
    expect(optionIds(t)).toEqual(
      expect.arrayContaining(["compile:gb-2", "compile:cr-2"]),
    );
    expect(shownToOthers(t)).toEqual([["Hidden"], ["Hidden"]]);
  });

  it("Muse: a search of the stack does not show the Corp how many programs qualify (CR 8.7.2e, 10.2.2a)", () => {
    const s = runnerTurn(fresh(), 5);
    installRunner(s, "muse", "mu-1");
    toStack(s, "gordian-blade", "gb-1");
    toStack(s, "corroder", "cr-1");
    evalEffect(
      { state: s, sourceId: "mu-1" },
      { op: "do", action: { kind: "search_zone", zone: "stack" } },
    );
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["muse-pick:gb-1", "muse-pick:cr-1"]),
    );
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
  });
  /** Resolve `kind` from `sourceId`, as the ability's effect does. */
  function resolve(s: GameState, sourceId: string, action: object): void {
    const r = evalEffect({ state: s, sourceId }, {
      op: "do",
      action,
    } as Parameters<typeof evalEffect>[1]);
    expect(r.ok).toBe(true);
  }

  it("Arissana Rocha Nahu: the Corp does not see how many grip programs can be installed, and the Runner is asked even with one (CR 10.2.2a)", () => {
    for (const ids of [["cr-1"], ["cr-1", "gb-1"]]) {
      const s = runnerTurn(fresh(), 5);
      toHand(s, "runner", "corroder", "cr-1");
      if (ids.includes("gb-1")) toHand(s, "runner", "gordian-blade", "gb-1");
      resolve(s, s.runner.identityId, {
        kind: "install_program_from_grip_paying_cost",
      });
      expect(optionIds(s)).toHaveLength(ids.length);
      expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
    }
  });

  it("Scavenge: whether a grip program qualifies is hidden while the grip holds a card; with an empty grip every option is open (CR 10.2.2a, 10.2.3a)", () => {
    for (const grip of [false, true]) {
      const s = runnerTurn(fresh(), 5);
      s.turn.lastTrashedOwnProgramInstallCost = 2;
      toHeap(s, "corroder", "cr-1");
      if (grip) toHand(s, "runner", "gordian-blade", "gb-1");
      expect(s.runner.hand.length > 0).toBe(grip);
      resolve(s, s.runner.identityId, { kind: "install_scavenge_program" });
      expect(optionIds(s)).toContain("scavenge-heap:cr-1");
      // The heap is open, and an empty grip hides nothing (CR 10.2.3a).
      const open = ["Install Corroder for 0¢ (from heap)"];
      expect(shownToOthers(s)).toEqual(
        grip ? [["Hidden"], ["Hidden"]] : [open, open],
      );
    }
  });

  it("Muse: the stack and the grip are always offered, and a grip search with one program asks, with the count hidden (CR 8.7.2e, 10.2.2a)", () => {
    const s = runnerTurn(fresh(), 5);
    installRunner(s, "muse", "mu-1");
    resolve(s, "mu-1", { kind: "search_install_non_daemon" });
    expect(optionIds(s)).toEqual(["zone:stack", "zone:grip"]);
    // Which zones are offered now depends only on the heap, which is open,
    // so the zone step is shown (CR 10.2.3a).
    expect(shownToOthers(s)).toEqual([
      ["Search stack", "Search grip"],
      ["Search stack", "Search grip"],
    ]);

    const t = runnerTurn(fresh(), 5);
    installRunner(t, "muse", "mu-2");
    toHand(t, "runner", "corroder", "cr-1");
    resolve(t, "mu-2", { kind: "search_zone", zone: "grip" });
    // The grip is not a deck: with a program Muse can install, the Runner
    // must find it (CR 8.7.2e); the count stays hidden (CR 10.2.2a).
    expect(optionIds(t)).toEqual(["muse-pick:cr-1"]);
    expect(shownToOthers(t)).toEqual([["Hidden"], ["Hidden"]]);
    const found = pick(t, "muse-pick:cr-1");
    expect(found.cards["cr-1"]?.hostId).toBe("mu-2");
    expect(found.pendingChoice).toBeNull();
  });

  it("Compile: the Runner may find nothing in the stack, and Muse's search of a grip with no program still asks (CR 8.7.2e, 10.2.2a)", () => {
    const s = runnerTurn(fresh(), 5);
    toStack(s, "corroder", "cr-1");
    resolve(s, s.runner.identityId, { kind: "search_compile", zone: "stack" });
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["compile:cr-1", "compile-none"]),
    );
    const deck = s.runner.deck.length;
    const after = pick(s, "compile-none");
    expect(after.runner.deck).toHaveLength(deck);
    expect(after.runner.installed).not.toContain("cr-1");
    expect(after.pendingChoice).toBeNull();

    const t = runnerTurn(fresh(), 5);
    installRunner(t, "muse", "mu-1");
    resolve(t, "mu-1", { kind: "search_zone", zone: "grip" });
    expect(optionIds(t)).toEqual(["muse-none"]);
    expect(shownToOthers(t)).toEqual([["Hidden"], ["Hidden"]]);
  });

  it("Bahia Bands' optional install from the grip asks even with nothing to install, so the Corp cannot tell that from a decline (CR 10.2.2a)", () => {
    const s = runnerTurn(fresh(), 5);
    resolve(s, s.runner.identityId, {
      kind: "may_install_from_grip",
      types: ["program"],
    });
    expect(optionIds(s)).toEqual(["decline"]);
    expect(shownToOthers(s)).toEqual([["Hidden"], ["Hidden"]]);
  });
  /** Two programs in the grip, Corroder and Gordian Blade. */
  const optionIds = (s: GameState) =>
    (s.pendingChoice?.options ?? []).map((o) => o.id);

  function twoInGrip(): GameState {
    const s = runnerTurn(fresh(), 10);
    toHand(s, "runner", "corroder", "cr-1");
    toHand(s, "runner", "gordian-blade", "gb-1");
    return s;
  }

  it("Savoir-faire, DaVinci, Chatterjee University, Diana's Hunt, Hayley Kaplan and Monolith: the Corp does not see how many grip cards qualify (CR 10.2.2a)", () => {
    const cases: Array<[string, (s: GameState) => void]> = [
      [
        "Savoir-faire",
        (s) =>
          resolve(s, s.runner.identityId, {
            kind: "install_program_from_grip",
          }),
      ],
      [
        "DaVinci",
        (s) => {
          installRunner(s, "davinci", "dv-1").powerCounters = 5;
          resolve(s, "dv-1", { kind: "install_from_grip_ignore_cost" });
        },
      ],
      [
        "Chatterjee University",
        (s) => {
          installRunner(s, "chatterjee-university", "cu-1").powerCounters = 2;
          resolve(s, "cu-1", { kind: "install_chatterjee_program_discount" });
        },
      ],
      [
        "Diana's Hunt",
        (s) =>
          resolve(s, s.runner.identityId, {
            kind: "may_install_diana_program_from_grip_ignoring_costs",
          }),
      ],
      [
        "Hayley Kaplan",
        (s) => {
          installRunner(s, "mimic", "mi-1");
          s.turn.installedThisTurn.push("mi-1");
          resolve(s, s.runner.identityId, {
            kind: "install_hayley_same_type_from_grip",
          });
        },
      ],
      [
        "Monolith",
        (s) =>
          resolve(s, s.runner.identityId, {
            kind: "install_up_to_n_programs_from_grip_discount",
            remaining: 2,
            discount: 4,
          }),
      ],
    ];
    for (const [title, use] of cases) {
      const s = twoInGrip();
      use(s);
      expect(optionIds(s).join(" "), title).toContain("cr-1");
      expect(shownToOthers(s), title).toEqual([["Hidden"], ["Hidden"]]);
      expect(s.pendingChoice?.optionCountHidden, title).toBe(true);
    }
  });

  it("Diana's Hunt, Hayley Kaplan and Monolith ask even with nothing in the grip to install, so the Corp cannot tell that from a decline (CR 10.2.2a)", () => {
    const diana = runnerTurn(fresh(), 5);
    resolve(diana, diana.runner.identityId, {
      kind: "may_install_diana_program_from_grip_ignoring_costs",
    });
    expect(shownToOthers(diana)).toEqual([["Hidden"], ["Hidden"]]);

    const hayley = runnerTurn(fresh(), 5);
    installRunner(hayley, "mimic", "mi-1");
    hayley.turn.installedThisTurn.push("mi-1");
    resolve(hayley, hayley.runner.identityId, {
      kind: "install_hayley_same_type_from_grip",
    });
    expect(shownToOthers(hayley)).toEqual([["Hidden"], ["Hidden"]]);

    const monolith = runnerTurn(fresh(), 5);
    resolve(monolith, monolith.runner.identityId, {
      kind: "install_up_to_n_programs_from_grip_discount",
      remaining: 2,
      discount: 4,
    });
    expect(optionIds(monolith)).toEqual(["done"]);
    expect(shownToOthers(monolith)).toEqual([["Hidden"], ["Hidden"]]);
  });

  it("Rigging Up with the grip revealed by Harishchandra Ent.: the choice is open information and is shown (CR 10.2.3b)", () => {
    let s = twoInGrip();
    setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
    s.runner.tags = 1;
    toHand(s, "runner", "rigging-up", "ru-1");
    s = must(s, { type: "play_event", cardId: "ru-1" });
    expect(s.pendingChoice?.optionCountHidden).toBeFalsy();
    const shown = engineIdView(s, "corp").pendingChoice?.options.map(
      (o) => o.id,
    );
    expect(shown).toEqual(
      expect.arrayContaining(["install-cr-1", "install-gb-1"]),
    );
  });
  it.each([
    ["with the grip revealed by Harishchandra Ent., the Corp sees", 1, true],
    ["with the grip hidden, the Corp does not see", 0, false],
  ])(
    "Patchwork used by Rigging Up's install: %s which grip cards it may trash (CR 10.2.2a, 10.2.3b)",
    (_when, tags, open) => {
      let s = twoInGrip();
      setIdentity(s, "corp", "harishchandra-ent-where-youre-the-star");
      s.runner.tags = tags;
      installRunner(s, "patchwork", "pw-1");
      toHand(s, "runner", "rigging-up", "ru-1");
      s = must(s, { type: "play_event", cardId: "ru-1" });
      if (optionIds(s).includes("patchwork-decline")) {
        s = must(s, { type: "choose_option", optionId: "patchwork-decline" });
      }
      s = must(s, { type: "choose_option", optionId: "install-cr-1" });
      expect(optionIds(s)).toContain("patchwork-grip:gb-1");
      expect(optionIds(s)).not.toContain("patchwork-grip:cr-1");
      const shown = engineIdView(s, "corp").pendingChoice?.options.map(
        (o) => o.id,
      );
      expect(!!shown?.includes("patchwork-grip:gb-1")).toBe(open);
    },
  );
  it("Eureka!: the revealed top card's install-or-trash choice stays shown to the Corp and a spectator (CR 1.21.3, 10.2.3b)", () => {
    const s = runnerTurn(fresh(), 5);
    installRunner(s, "corroder", "anchor-1");
    toStack(s, "gordian-blade", "gb-1");
    resolve(s, "anchor-1", { kind: "reveal_install_or_trash", discount: 10 });
    expect(s.pendingChoice?.optionCountHidden).toBeFalsy();
    for (const labels of shownToOthers(s)) {
      expect(labels?.join(" ")).toContain("Gordian Blade");
    }
  });
});
