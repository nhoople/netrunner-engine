/**
 * Official rulings on programs, TL-rulings-3c batch program-1 (CR audit tool
 * 1.14): Muse, Nanuq, Nga, Orca, Physarum Entangler, Pichação and Read-Write
 * Share.
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools (how the credits were earned is not
 * what a test is about) and which cards a player starts with in hand and
 * deck. The expected values come from the printed text and the CR (v26.03),
 * not from the engine.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { setRng } from "../../src/state/rng.js";
import { anyOrder } from "../helpers/choices.js";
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
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { accessFromHq, setZone } from "../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
  paidAbility,
  pick,
  settle,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

afterEach(() => setRng(null));

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

const zone = (s: GameState, id: string) => s.cards[id]!.zone;

/**
 * The Runner's first action, after the Corp has made its moves. Both pools
 * are set: how the credits were earned is not what these tests are about.
 */
function runnerFirst(
  deal: Deal,
  corp: (s: GameState) => GameState = (s) => s,
): GameState {
  // The Corp draws one card each turn: the padding keeps R&D from running out.
  let s = newGame({ rd: Array<string>(8).fill("hedge-fund"), ...deal });
  s.corp.credits = 20;
  s = endTurn(corp(s));
  s.runner.credits = 20;
  return s;
}

/** Install the programs and other cards in turn, up to the next action. */
function installAll(s: GameState, ...ids: string[]): GameState {
  for (const id of ids) s = toRunnerAction(runnerInstall(s, id));
  return s;
}

/** Install a trojan from the grip on a piece of ice. */
function installOnIce(s: GameState, cardId: string, iceId: string): GameState {
  return toRunnerAction(
    act(s, {
      type: "basic_install",
      cardId,
      destination: { kind: "host_ice", iceId },
    }),
  );
}

/**
 * Install `cardId`, trashing `trashed` as part of it (CR 8.5.16c). With no
 * memory free, the plain install already asks what to trash.
 */
function installTrashing(
  s: GameState,
  cardId: string,
  trashed: string,
): GameState {
  s = toRunnerAction(s);
  const plain: Action = {
    type: "basic_install",
    cardId,
    destination: { kind: "installed" },
  };
  const offersTrash = legalActions(s).some(
    (a) => a.type === "basic_install" && a.cardId === cardId && a.trashFirst,
  );
  s = act(s, offersTrash ? { ...plain, trashFirst: true } : plain);
  s = pick(s, trashed);
  return optionIds(s).some((id) => id.includes("done")) ? pick(s, "done") : s;
}

/** From the Runner's action to where the Runner's next turn begins: its first choice or action. */
function nextTurnBegins(s: GameState): GameState {
  return corpTakesCredits(endTurn(s));
}

/** The Corp spends its turn on credits; stops at the Runner's first choice or action. */
function corpTakesCredits(s: GameState): GameState {
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atRunnerAction);
}

const breakSubs = (s: GameState, breakerId: string) =>
  legalActions(s).filter(
    (a) => a.type === "break_subroutine" && a.breakerId === breakerId,
  );

/** Break every subroutine the breaker still can. */
function breakAll(s: GameState, breakerId: string): GameState {
  for (let i = 0; i < 5; i++) {
    const next = breakSubs(s, breakerId)[0];
    if (!next || s.pendingChoice) return s;
    s = must(s, next);
  }
  return s;
}

const encountering = (s: GameState) => s.run?.phase === "encounter_ice";

/** The card a player is choosing for now, and which player. */
const asked = (s: GameState) => ({
  chooser: s.pendingChoice?.chooser,
  sourceId: s.pendingChoice?.sourceId,
});

// ---------------------------------------------------------------------------
// Muse
// ---------------------------------------------------------------------------

describe("Muse (CR 9.2.8d, 8.7.2b, 8.5.16c, 8.5.6c, 3.9.3)", () => {
  /** Environmental Testing has 3 counters and Muse was just installed with the Runner's last 2 credits. */
  function museWithEnvironmentalTesting(): GameState {
    let s = runnerFirst({
      grip: [
        "environmental-testing",
        "clone-chip",
        "clone-chip",
        "clone-chip",
        "muse",
      ],
      stack: ["magnum-opus"],
    });
    s = installAll(
      s,
      "environmental-testing-1",
      "clone-chip-1",
      "clone-chip-2",
      "clone-chip-3",
    );
    expect(s.cards["environmental-testing-1"]!.powerCounters).toBe(3);
    s = nextTurnBegins(s);
    s.runner.credits = 2; // the pool: exactly Muse's install cost
    s = runnerInstall(s, "muse-1");
    expect(zone(s, "muse-1")).toBe("runner:installed");
    return s;
  }

  /** Resolve the ability of `cardId` first, when the Runner is asked for an order. */
  const first = (s: GameState, cardId: string) =>
    optionIds(s).some((id) => id.includes(cardId)) ? pick(s, cardId) : s;

  it.skip("Muse: with Environmental Testing's 4th counter resolved first, its 9 credits pay for the Magnum Opus Muse finds (ruling 1; filed, area 11, CR 9.2.8d: no order is offered, and the 9 credits come only after Muse's search)", () => {
    let s = first(museWithEnvironmentalTesting(), "environmental-testing-1");
    expect(zone(s, "environmental-testing-1")).toBe("runner:heap");
    expect(s.runner.credits).toBe(9);
    s = toRunnerAction(pick(pick(s, "zone:stack"), "magnum-opus-1"));
    expect(zone(s, "magnum-opus-1")).toBe("runner:installed");
    expect(s.cards["magnum-opus-1"]!.hostId).toBe("muse-1");
    expect(s.runner.credits).toBe(4);
  });

  it("Muse: control, with its search resolved first at 0 credits, Magnum Opus cannot be paid for and cannot be found (ruling 1)", () => {
    let s = first(museWithEnvironmentalTesting(), "muse-1");
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "muse-1" });
    expect(s.runner.credits).toBe(0);
    if (optionIds(s).includes("zone:stack")) s = pick(s, "zone:stack");
    expect(optionIds(s).some((id) => id.includes("magnum-opus"))).toBe(false);
    s = settle(s);
    expect(zone(s, "magnum-opus-1")).toBe("runner:stack");
    expect(zone(s, "environmental-testing-1")).toBe("runner:heap");
    expect(s.runner.credits).toBe(9);
  });

  /**
   * Muse's search is open with 10 credits left. Botulus is in the stack,
   * Corroder and a second Ika in the grip, and the first Ika in the heap,
   * trashed as Muse was installed.
   */
  function museSearch(ice: string[]): GameState {
    let s = runnerFirst(
      {
        hq: ice,
        grip: ["muse", "corroder", "ika", "ika"],
        stack: ["botulus"],
      },
      (x) => ice.reduce((y, id) => corpInstall(y, `${id}-1`, { ice: "hq" }), x),
    );
    s = installAll(s, "ika-1");
    s.runner.credits = 12; // the pool: 10 after Muse
    s = installTrashing(s, "muse-1", "ika-1");
    expect(zone(s, "ika-1")).toBe("runner:heap");
    expect(s.runner.credits).toBe(10);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: "muse-1" });
    return s;
  }

  /** The cards Muse may find in one zone, or none when the zone is not offered. */
  function finds(s: GameState, from: "stack" | "heap" | "grip"): string[] {
    if (!optionIds(s).includes(`zone:${from}`)) return [];
    return optionIds(pick(s, `zone:${from}`)).flatMap((id) =>
      id.startsWith("muse-pick:") ? [id.slice("muse-pick:".length)] : [],
    );
  }

  it("Muse: with no ice installed, a trojan cannot be found, not even Ika, which could be installed without a host; Corroder can, and is hosted on Muse (ruling 2)", () => {
    const s = museSearch([]);
    expect(finds(s, "stack")).toEqual([]);
    expect(finds(s, "heap")).toEqual([]);
    // Marjanah is the grip's other program.
    expect(anyOrder(finds(s, "grip"))).toEqual(
      anyOrder(["corroder-1", "runner-program-1"]),
    );
    const done = settle(pick(pick(s, "zone:grip"), "corroder-1"));
    expect(done.cards["corroder-1"]!.hostId).toBe("muse-1");
    expect(done.runner.credits).toBe(8);
  });

  it("Muse: control, with an unrezzed Ice Wall installed, Botulus and Ika can both be found and are hosted on that ice (ruling 2)", () => {
    const s = museSearch(["ice-wall"]);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expect(finds(s, "grip")).toContain("ika-2");

    let botulus = pick(s, "zone:stack");
    if (!botulus.cards["botulus-1"]!.hostId) botulus = pick(botulus, "botulus");
    botulus = settleTrashingNone(botulus);
    expect(botulus.cards["botulus-1"]!.hostId).toBe("ice-wall-1");
    expect(zone(botulus, "botulus-1")).toBe("runner:installed");

    // The heap's only program: choosing the heap may already find it.
    let ika = pick(s, "zone:heap");
    if (optionIds(ika).includes("muse-pick:ika-1")) ika = pick(ika, "ika-1");
    ika = settleTrashingNone(ika);
    expect(ika.cards["ika-1"]!.hostId).toBe("ice-wall-1");
    expect(zone(ika, "ika-1")).toBe("runner:installed");
  });

  /** Go on to the next action, trashing nothing for the install Muse makes. */
  function settleTrashingNone(s: GameState): GameState {
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = pick(
        s,
        optionIds(s).includes("install-onto:ice-wall-1")
          ? "install-onto:ice-wall-1"
          : "done",
      );
    }
    return toRunnerAction(s);
  }

  /** Mimic and Muse are installed, Ice Wall protects HQ, and Muse has found `cardId`. */
  function museFound(from: string, cardId: string): GameState {
    let s = runnerFirst(
      {
        hq: ["ice-wall"],
        grip: ["mimic", "muse", "corroder"],
        stack: ["botulus"],
      },
      (x) => corpInstall(x, "ice-wall-1", { ice: "hq" }),
    );
    s = runnerInstall(installAll(s, "mimic-1"), "muse-1");
    s = pick(pick(s, from), cardId);
    // The offer to trash installed programs before the install (CR 8.5.16c).
    expect(s.pendingChoice?.chooser).toBe("runner");
    return s;
  }

  it("Muse: Corroder's host is Muse, so Muse cannot be trashed while Corroder is installed, though Mimic can (ruling 3; CR 8.5.16b, 8.5.16c)", () => {
    let s = museFound("zone:grip", "corroder-1");
    expect(optionIds(s).some((id) => id.includes("mimic-1"))).toBe(true);
    expect(optionIds(s).some((id) => id.includes("muse-1"))).toBe(false);
    s = toRunnerAction(pick(s, "done"));
    expect(zone(s, "muse-1")).toBe("runner:installed");
    expect(zone(s, "corroder-1")).toBe("runner:installed");
    expect(s.cards["corroder-1"]!.hostId).toBe("muse-1");
  });

  it("Muse: Botulus's host is Ice Wall, so Muse can be trashed while Botulus is installed, and Botulus still gets its virus counter (ruling 3; CR 8.5.16b, 8.5.16c)", () => {
    let s = pick(museFound("zone:stack", "botulus-1"), "muse-1");
    if (s.pendingChoice) s = pick(s, "done");
    s = toRunnerAction(s);
    expect(s.runner.discardPile).toEqual(["muse-1"]);
    expect(zone(s, "mimic-1")).toBe("runner:installed");
    expect(s.cards["botulus-1"]!.hostId).toBe("ice-wall-1");
    expect(s.cards["botulus-1"]!.virusCounters).toBe(1);
  });

  it("Muse: a Corroder trashed as Muse is installed is in the heap in time for Muse to find it there, and is installed again for 2 (ruling 4; CR 8.5.16c, 8.5.16f)", () => {
    let s = installAll(
      runnerFirst({ grip: ["corroder", "muse"] }),
      "corroder-1",
    );
    s.runner.credits = 4; // the pool: Muse's 2 and Corroder's 2
    s = installTrashing(s, "muse-1", "corroder-1");
    expect(zone(s, "corroder-1")).toBe("runner:heap");
    expect(s.runner.credits).toBe(2);
    s = pick(s, "zone:heap");
    if (optionIds(s).includes("muse-pick:corroder-1")) s = pick(s, "corroder");
    s = toRunnerAction(s);
    expect(zone(s, "corroder-1")).toBe("runner:installed");
    expect(s.cards["corroder-1"]!.hostId).toBe("muse-1");
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.credits).toBe(0);
  });

  const plainInstall = (cardId: string): Action => ({
    type: "basic_install",
    cardId,
    destination: { kind: "installed" },
  });

  it("Muse: Magnum Opus hosted on it still takes 2 memory, so only 1 of 4 is free: Mimic fits, and a program that takes 2 makes the Runner trash one (ruling 5; CR 3.9.3, 1.20.3)", () => {
    let s = runnerFirst({
      grip: ["muse", "mimic", "read-write-share"],
      stack: ["magnum-opus"],
    });
    s = pick(pick(runnerInstall(s, "muse-1"), "zone:stack"), "magnum-opus-1");
    s = toRunnerAction(s);
    expect(s.cards["magnum-opus-1"]!.hostId).toBe("muse-1");

    const mimic = toRunnerAction(must(s, plainInstall("mimic-1")));
    expect(anyOrder(mimic.runner.installed)).toEqual(
      anyOrder(["muse-1", "magnum-opus-1", "mimic-1"]),
    );

    // 3 used and 2 more is 5 of 4: something must be trashed first, with no
    // option to trash nothing.
    const over = must(s, plainInstall("read-write-share-1"));
    expect(over.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(over).some((id) => id.includes("magnum-opus-1"))).toBe(
      true,
    );
    expect(optionIds(over).some((id) => id.includes("done"))).toBe(false);
    expect(zone(over, "read-write-share-1")).not.toBe("runner:installed");
  });

  it("Muse: control, Djinn's text keeps the memory of a hosted Magnum Opus from counting, so the program that takes 2 fits (ruling 5; CR 3.9.3)", () => {
    let s = installAll(
      runnerFirst({ grip: ["djinn", "magnum-opus", "read-write-share"] }),
      "djinn-1",
    );
    s = toRunnerAction(
      act(s, {
        type: "basic_install",
        cardId: "magnum-opus-1",
        destination: { kind: "host_card", hostId: "djinn-1" },
      }),
    );
    expect(s.cards["magnum-opus-1"]!.hostId).toBe("djinn-1");
    s = must(s, plainInstall("read-write-share-1"));
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["djinn-1", "magnum-opus-1", "read-write-share-1"]),
    );
    expect(s.runner.discardPile).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Nanuq
// ---------------------------------------------------------------------------

describe("Nanuq (CR 9.1.8g, 8.5.1b, 9.2.8d, 8.1.4a, 8.1.4d)", () => {
  /** Beta Build installs the program from the stack, and its run on Archives has ended. */
  function afterBetaBuild(program: string): GameState {
    let s = runnerFirst({
      hq: [],
      grip: ["beta-build"],
      stack: ["sure-gamble", program],
    });
    s = act(s, {
      type: "play_event",
      cardId: "beta-build-1",
      serverId: "archives",
    });
    s = pick(s, `${program}-1`);
    expect(zone(s, `${program}-1`)).toBe("runner:installed");
    expect(s.run?.attackedServerId).toBe("archives");
    return toRunnerAction(passRun(s));
  }

  it("Nanuq: Beta Build putting it on top of the stack uninstalls it, so it is removed from the game and the stack keeps the top card it had (ruling 1; CR 8.5.1b)", () => {
    const s = afterBetaBuild("nanuq");
    expect(zone(s, "nanuq-1")).toBe("removed-from-game");
    expect(s.runner.deck).not.toContain("nanuq-1");
    expect(s.runner.deck).toHaveLength(4);
  });

  it("Nanuq: control, Gordian Blade stays on top of the stack after Beta Build (ruling 1)", () => {
    const s = afterBetaBuild("gordian-blade");
    expect(s.runner.deck[0]).toBe("gordian-blade-1");
    expect(s.runner.deck).toHaveLength(5);
  });

  /** The Runner's second turn: Reaver, Nanuq and Corroder are installed, and nothing was trashed this turn. */
  function reaverAndNanuq(): GameState {
    const s = installAll(
      runnerFirst({
        grip: ["reaver", "nanuq", "corroder", "mimic"],
        stack: ["sure-gamble", "sure-gamble", "sure-gamble"],
      }),
      "reaver-1",
      "nanuq-1",
      "corroder-1",
    );
    return nextTurnBegins(s);
  }

  it.skip("Nanuq: trashed as another program is installed, it is removed from the game and Reaver still draws 1 card (ruling 2; filed, area 10, CR 9.1.8g: Reaver does not see the trash of a card that is then removed from the game)", () => {
    const before = reaverAndNanuq();
    const s = toRunnerAction(installTrashing(before, "mimic-1", "nanuq-1"));
    expect(zone(s, "nanuq-1")).toBe("removed-from-game");
    expect(zone(s, "mimic-1")).toBe("runner:installed");
    // Mimic left the grip and one card was drawn.
    expect(s.runner.hand).toHaveLength(before.runner.hand.length);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length - 1);
  });

  it("Nanuq: control, trashed faceup after another installed card was trashed this turn, it is removed from the game and nothing is drawn (rulings 2, 3, 4)", () => {
    const start = reaverAndNanuq();
    const before = toRunnerAction(
      installTrashing(start, "mimic-1", "corroder-1"),
    );
    // Corroder's trash is the turn's first: Reaver draws for it.
    expect(before.runner.deck).toHaveLength(start.runner.deck.length - 1);
    const s = toRunnerAction(
      installTrashing(before, "runner-program-1", "nanuq-1"),
    );
    expect(zone(s, "nanuq-1")).toBe("removed-from-game");
    expect(s.runner.discardPile).toEqual(["corroder-1"]);
    expect(s.runner.deck).toEqual(before.runner.deck);
  });

  it.skip("Nanuq: installed facedown by Apex and trashed for Endless Hunger, it stays in the heap, faceup (ruling 3; filed, area 10, CR 8.1.4a, 9.6.5b: the facedown Nanuq's ability still removes it from the game)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      hq: ["ice-wall"],
      grip: ["endless-hunger", "nanuq"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpTakesCredits(s);
    s = pick(pick(s, "accept"), "nanuq-1");
    s = installAll(s, "endless-hunger-1");
    expect(zone(s, "nanuq-1")).toBe("runner:installed");
    expect(s.cards["nanuq-1"]!.faceup).toBe(false);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = drive(s, (x) => !!paidAbility(x, "endless-hunger-1"));
    s = pick(must(s, paidAbility(s, "endless-hunger-1")!), "nanuq-1");
    s = drive(s, (x) => !x.run || x.run.phase === "movement");
    // The subroutine was broken: the run goes on.
    expect(s.run?.attackedServerId).toBe("hq");
    expect(zone(s, "nanuq-1")).toBe("runner:heap");
    expect(s.cards["nanuq-1"]!.faceup).toBe(true);
    // Both players see it there.
    expect(engineIdView(s, "corp").opponent.discardPileFaceup).toEqual([
      "nanuq-1",
    ]);
  });

  it("Nanuq: turned facedown by Apocalypse, it stays installed and is not removed from the game (ruling 4; CR 8.1.4d)", () => {
    let s = runnerFirst(
      { hq: ["ice-wall"], grip: ["nanuq", "apocalypse"] },
      (x) => corpInstall(x, "ice-wall-1", "new"),
    );
    s = nextTurnBegins(installAll(s, "nanuq-1"));
    for (const server of ["hq", "rd", "archives"] as const) {
      s = toRunnerAction(act(s, { type: "basic_run", serverId: server }));
    }
    s = toRunnerActionOrEnd(play(s, "apocalypse-1"));
    // Apocalypse resolved: the Corp's installed card is gone.
    expect(zone(s, "ice-wall-1")).toBe("corp:archives");
    expect(zone(s, "nanuq-1")).toBe("runner:installed");
    expect(s.runner.installed).toEqual(["nanuq-1"]);
    expect(s.cards["nanuq-1"]!.faceup).toBe(false);
    expect(s.removedFromGame).not.toContain("nanuq-1");
    expect(s.runner.discardPile).toEqual(["apocalypse-1"]);
  });

  /** The last click is spent: nothing is left but the end of the action. */
  const toRunnerActionOrEnd = (s: GameState) =>
    drive(s, (x) => x.timingKey === "runner.actionPaw" && !x.run);
});

// ---------------------------------------------------------------------------
// Nga
// ---------------------------------------------------------------------------

describe("Nga: sabotage (CR 10.12.1, 10.12.2, 10.12.3)", () => {
  const maySabotage = (s: GameState, hqCardIds: string[]) =>
    applyAction(s, { type: "resolve_sabotage", hqCardIds }).ok;

  /** The Corp picks these HQ cards, and the rest of the sabotage comes from R&D. */
  function sabotage(s: GameState, hqCardIds: string[]): GameState {
    for (const id of hqCardIds) s = pick(s, `sabotage-hq:${id}`);
    return legalActions(s).some((a) => a.type === "resolve_sabotage")
      ? must(s, { type: "resolve_sabotage", hqCardIds })
      : s;
  }

  it("Nga: the Corp, not the Runner, trashes the sabotaged card, from HQ or R&D, so Demolisher pays nothing for it and still pays for the Runner's first trash that turn (ruling 1; CR 10.12.1, 1.14.5a)", () => {
    for (const fromHq of [["pad-campaign-1"], []]) {
      let s = newGame({
        hq: ["pad-campaign", "pad-campaign"],
        rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
        grip: ["nga", "demolisher"],
      });
      setZone(s, "corp:hq", ["pad-campaign-1", "pad-campaign-2"]);
      s = endTurn(s);
      s.runner.credits = 20; // the pool: not what this is about
      s = installAll(s, "nga-1", "demolisher-1");
      expect(s.cards["nga-1"]!.powerCounters).toBe(3);

      s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: "nga-1" });
      s = pick(s, "sabotage");
      const credits = s.runner.credits;
      const trashed = fromHq[0] ?? s.corp.deck[0]!;
      s = toRunnerAction(sabotage(s, fromHq));
      expect(s.cards["nga-1"]!.powerCounters).toBe(2);
      expect(s.corp.discardPile).toEqual([trashed]);
      expect(s.runner.credits).toBe(credits);

      // Control: the Runner pays PAD Campaign's 4, lowered by 1, and gains 1.
      s = startRun(s, "hq", "breach", null);
      s = accessFromHq(s, "pad-campaign-2");
      const trash = legalActions(s).find((a) => a.type === "trash_accessed");
      expect(trash).toBeDefined();
      s = toRunnerAction(must(s, trash!));
      expect(zone(s, "pad-campaign-2")).toBe("corp:archives");
      expect(s.runner.credits).toBe(credits - 3 + 1);
    }
  });

  /**
   * Esâ's sabotage 2 waits for the Corp, after the core damage of an
   * installed Zenit Chip. HQ and R&D hold exactly these cards.
   */
  function esaSabotage(hq: string[], rd: string[]): GameState {
    let s = newGame({
      runnerIdentity: "esa-afontov-eco-insurrectionist",
      grip: ["zenit-chip-jz-2mj", "sure-gamble"],
      hq,
      // The Corp draws the top card before its first action.
      rd: ["hedge-fund", ...rd],
    });
    setZone(
      s,
      "corp:hq",
      hq.map((id) => `${id}-1`),
    );
    setZone(
      s,
      "corp:rd",
      rd.map((id) => `${id}-1`),
    );
    s = runnerInstall(endTurn(s), "zenit-chip-jz-2mj-1");
    expect(s.runner.coreDamage).toBe(1);
    return pick(s, "draw-sabotage");
  }

  const HQ = ["enigma", "vanilla", "quandary"];
  const RD = ["pad-campaign", "palisade", "wraparound"];
  const ids = (defIds: string[]) => defIds.map((id) => `${id}-1`);

  it("Nga: with one card left in HQ and R&D together, sabotage 2 trashes it, and that is all (ruling 2; CR 10.12.3b)", () => {
    for (const [hq, rd] of [
      [["enigma"], []],
      [[], ["enigma"]],
    ] as [string[], string[]][]) {
      let s = esaSabotage(hq, rd);
      if (optionIds(s).includes("sabotage-hq:enigma-1")) {
        s = sabotage(s, ["enigma-1"]);
      } else {
        s = sabotage(s, []);
      }
      s = toRunnerAction(s);
      expect(s.corp.discardPile).toEqual(["enigma-1"]);
      expect(s.corp.hand).toEqual([]);
      expect(s.corp.deck).toEqual([]);
      // The game goes on, with nothing more asked of the Corp.
      expect(s.done).toBe(false);
      expect(atRunnerAction(s)).toBe(true);
      expect(s.runner.clicks).toBe(3);
    }
  });

  it("Nga: with 1 card in R&D, the Corp has to take at least 1 of the 2 cards from HQ (ruling 3; CR 10.12.3a)", () => {
    const start = esaSabotage(HQ, ["pad-campaign"]);
    expect(maySabotage(start, [])).toBe(false);

    const one = toRunnerAction(sabotage(start, ["enigma-1"]));
    expect(anyOrder(one.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "pad-campaign-1"]),
    );
    expect(one.corp.deck).toEqual([]);

    const two = toRunnerAction(sabotage(start, ["enigma-1", "vanilla-1"]));
    expect(anyOrder(two.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "vanilla-1"]),
    );
    expect(two.corp.deck).toEqual(["pad-campaign-1"]);
  });

  it("Nga: control, with 3 cards in R&D the Corp may take none from HQ, and the top 2 of R&D are trashed (ruling 3; CR 10.12.2)", () => {
    const start = esaSabotage(HQ, RD);
    expect(maySabotage(start, [])).toBe(true);
    const s = toRunnerAction(sabotage(start, []));
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["pad-campaign-1", "palisade-1"]),
    );
    expect(s.corp.hand).toEqual(ids(HQ));
    expect(s.corp.deck).toEqual(["wraparound-1"]);
  });

  it("Nga: with 1 card in HQ, the Corp trashes 2 cards all the same: that card and the top of R&D, or the top 2 of R&D (ruling 4; CR 10.12.1, 10.12.2)", () => {
    const start = esaSabotage(["enigma"], RD);
    const one = toRunnerAction(sabotage(start, ["enigma-1"]));
    expect(anyOrder(one.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "pad-campaign-1"]),
    );
    expect(one.corp.hand).toEqual([]);
    expect(one.corp.deck).toEqual(["palisade-1", "wraparound-1"]);

    const none = toRunnerAction(sabotage(start, []));
    expect(anyOrder(none.corp.discardPile)).toEqual(
      anyOrder(["pad-campaign-1", "palisade-1"]),
    );
    expect(none.corp.hand).toEqual(["enigma-1"]);

    // Control: with 3 cards in HQ, both may come from HQ.
    const both = toRunnerAction(
      sabotage(esaSabotage(HQ, RD), ["enigma-1", "vanilla-1"]),
    );
    expect(anyOrder(both.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "vanilla-1"]),
    );
    expect(both.corp.deck).toEqual(ids(RD));
  });

  it("Nga: the Corp picks from HQ without seeing the top of R&D; both cards enter Archives facedown, where the Corp sees them and the Runner does not (ruling 5; CR 10.12.2, 10.12.2b, 4.4.6c)", () => {
    let s = esaSabotage(HQ, RD);
    const knows = (seat: "corp" | "runner", id: string) =>
      JSON.stringify(engineIdView(s, seat)).includes(id);
    // The Corp chooses with its own hand in view, and no card of R&D.
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "sabotage-hq:enigma-1");
    expect(s.corp.discardPile).toEqual([]);
    expect(engineIdView(s, "corp").self.hand).toEqual(ids(HQ));
    for (const id of ids(RD)) expect(knows("corp", id)).toBe(false);

    s = toRunnerAction(
      must(s, { type: "resolve_sabotage", hqCardIds: ["enigma-1"] }),
    );
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["enigma-1", "pad-campaign-1"]),
    );
    for (const id of s.corp.discardPile) {
      expect(s.cards[id]!.faceup).toBe(false);
      expect(knows("runner", id)).toBe(false);
    }
    expect(anyOrder(engineIdView(s, "corp").self.discardPile)).toEqual(
      anyOrder(["enigma-1", "pad-campaign-1"]),
    );
    expect(getPublicView(s, "runner").opponent.discardPileFaceup).toEqual([]);
    expect(getPublicView(s, "runner").opponent.handCount).toBe(2);
    expect(getPublicView(s, "runner").opponent.deckCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Orca
// ---------------------------------------------------------------------------

describe("Orca (CR 10.10.1, 6.5.7b)", () => {
  /** Orca and `other` are installed; Rototurret on Archives is not rezzed yet. */
  const orcaAnd = (other: string) =>
    installAll(
      runnerFirst({ hq: ["rototurret"], grip: ["orca", other] }, (s) =>
        corpInstall(s, "rototurret-1", { ice: "archives" }),
      ),
      "orca-1",
      `${other}-1`,
    );

  /** Orca breaks both of Rototurret's subroutines, for 2 credits in all. */
  function fullyBreaks(s: GameState): GameState {
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["rototurret-1"] });
    s = drive(s, (x) => breakSubs(x, "orca-1").length > 0);
    expect(breakSubs(s, "orca-1")).toHaveLength(2);
    const credits = s.runner.credits;
    s = breakAll(s, "orca-1");
    expect(breakSubs(s, "orca-1")).toEqual([]);
    expect(s.runner.credits).toBe(credits - 2);
    return s;
  }

  it("Orca: its first full break charges Earthrise Hotel, from 3 counters to 4 or from 2 to 3 (ruling 1)", () => {
    const three = orcaAnd("earthrise-hotel");
    // The Runner's next turn removes one counter as it begins.
    const two = nextTurnBegins(three);
    for (const [start, counters] of [
      [three, 3],
      [two, 2],
    ] as const) {
      expect(start.cards["earthrise-hotel-1"]!.powerCounters).toBe(counters);
      let s = fullyBreaks(start);
      expect(asked(s)).toEqual({ chooser: "runner", sourceId: "orca-1" });
      s = pick(s, "charge");
      if (s.pendingChoice) s = pick(s, "earthrise-hotel-1");
      expect(s.cards["earthrise-hotel-1"]!.powerCounters).toBe(counters + 1);
    }
  });

  it("Orca: control, an installed card with no power counter cannot be charged (ruling 1)", () => {
    let s = fullyBreaks(orcaAnd("mimic"));
    expect(optionIds(s).some((id) => id.includes("mimic-1"))).toBe(false);
    // An offer that names no card, if there is one, charges nothing.
    if (optionIds(s).includes("charge")) s = pick(s, "charge");
    expect(optionIds(s).some((id) => id.includes("mimic-1"))).toBe(false);
    s = toRunnerAction(settle(s));
    expect(s.cards["mimic-1"]!.powerCounters ?? 0).toBe(0);
    expect(s.cards["orca-1"]!.powerCounters ?? 0).toBe(0);
    // Both of Rototurret's subroutines were broken.
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["orca-1", "mimic-1"]),
    );
  });
});

// ---------------------------------------------------------------------------
// Physarum Entangler
// ---------------------------------------------------------------------------

describe("Physarum Entangler (CR 6.1.3d, 6.9.3a, 6.5.7a, 6.5.8a, 6.5.8b)", () => {
  const AGINFUSION = "aginfusion-new-miracles-for-a-new-world";

  /**
   * The Runner's second turn: Simulchip and Mimic are installed, Physarum
   * Entangler is in the heap, Ice Wall is unrezzed on HQ and Enigma is on
   * R&D.
   */
  function simulchipReady(corpIdentity?: string): GameState {
    let s = runnerFirst(
      {
        ...(corpIdentity ? { corpIdentity } : {}),
        hq: ["ice-wall", "enigma"],
        grip: ["physarum-entangler", "simulchip", "mimic"],
      },
      (x) =>
        corpInstall(corpInstall(x, "ice-wall-1", { ice: "hq" }), "enigma-1", {
          ice: "rd",
        }),
    );
    s = installOnIce(
      installAll(s, "simulchip-1"),
      "physarum-entangler-1",
      "ice-wall-1",
    );
    s = installTrashing(s, "mimic-1", "physarum-entangler-1");
    s = nextTurnBegins(toRunnerAction(s));
    expect(s.runner.discardPile).toEqual(["physarum-entangler-1"]);
    return s;
  }

  /** Simulchip, trashing Mimic for its cost, installs Physarum Entangler on Enigma for 0. */
  function simulchip(s: GameState): GameState {
    const credits = s.runner.credits;
    s = must(s, paidAbility(s, "simulchip-1")!);
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const want = [
        "install-onto:enigma-1",
        "choose-cards-done",
        "physarum-entangler-1",
        "mimic-1",
      ].find((part) => optionIds(s).some((id) => id.includes(part)));
      if (!want) break;
      s = pick(s, want);
    }
    expect(s.cards["physarum-entangler-1"]!.hostId).toBe("enigma-1");
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["simulchip-1", "mimic-1"]),
    );
    expect(s.runner.credits).toBe(credits);
    return s;
  }

  /**
   * Enigma was rezzed in the turn's first run. In the second, the Runner
   * approaches Ice Wall on HQ with 2 credits, AgInfusion trashes it and moves
   * the Runner to R&D, and the Corp passes.
   */
  function redirected(): GameState {
    let s = simulchipReady(AGINFUSION);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = toRunnerAction(passRun(s));
    s.runner.credits = 2; // the pool: the price of bypassing Enigma
    s = startRun(s, "hq", "approach_ice", 0);
    s = drive(s, (x) => !!paidAbility(x, `${AGINFUSION}-1`));
    s = pick(must(s, paidAbility(s, `${AGINFUSION}-1`)!), "server:rd");
    expect(zone(s, "ice-wall-1")).toBe("corp:archives");
    s = drive(s, (x) => !!paidAbility(x, "simulchip-1") || encountering(x));
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.position).toBe(0);
    return s;
  }

  it("Physarum Entangler: after AgInfusion moves the Runner to R&D, the open window is finished before the encounter, so Simulchip can install it on Enigma (ruling 1; outdated: CR 6.1.3d)", () => {
    const s = redirected();
    expect(encountering(s)).toBe(false);
    expect(zone(simulchip(s), "physarum-entangler-1")).toBe("runner:installed");
  });

  it.skip("Physarum Entangler: installed on Enigma in that window, it is there as the encounter begins, and 2 credits bypass Enigma (ruling 1; outdated: CR 6.1.3d; filed, area 11, CR 6.1.3d: the Runner passes the new server's ice without an encounter)", () => {
    let s = simulchip(redirected());
    const clicks = s.runner.clicks;
    s = drive(s, (x) => encountering(x) || x.run?.phase !== "approach_ice");
    expect(encountering(s)).toBe(true);
    expect(s.run?.position).toBe(0);
    s = drive(s, (x) => !!paidAbility(x, "physarum-entangler-1"));
    s = must(s, paidAbility(s, "physarum-entangler-1")!);
    expect(s.runner.credits).toBe(0);
    s = drive(s, (x) => !encountering(x));
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.attackedServerId).toBe("rd");
    // Enigma's first subroutine would have taken a click.
    expect(s.runner.clicks).toBe(clicks);
  });

  it.skip("Physarum Entangler: control, installed on Enigma only once the encounter has begun, it comes too late to bypass it (ruling 1; filed, area 11, CR 6.9.3a, 9.6.5b: the bypass is a paid ability usable at any time in the encounter)", () => {
    let s = simulchipReady();
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["enigma-1"] });
    s = drive(s, (x) => !!paidAbility(x, "simulchip-1"));
    expect(encountering(s)).toBe(true);
    s = simulchip(s);
    const { credits, clicks } = s.runner;
    s = drive(
      s,
      (x) => !encountering(x) || !!paidAbility(x, "physarum-entangler-1"),
    );
    expect(s.pendingChoice).toBeNull();
    expect(paidAbility(s, "physarum-entangler-1")).toBeUndefined();
    // Both of Enigma's subroutines resolved.
    expect(s.run).toBeNull();
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(s.runner.credits).toBe(credits);
  });

  /** The encounter with Anansi on Archives, rezzed on approach, with 4 cards in the grip. */
  function meetsAnansi(extra: string[], credits: number): GameState {
    let s = runnerFirst(
      {
        hq: ["anansi"],
        grip: [
          "physarum-entangler",
          ...extra,
          ...Array<string>(3).fill("sure-gamble"),
        ],
      },
      (x) => corpInstall(x, "anansi-1", { ice: "archives" }),
    );
    s = installOnIce(s, "physarum-entangler-1", "anansi-1");
    s = installAll(s, ...extra.map((id) => `${id}-1`));
    s.runner.credits = credits; // the pool: just what the test needs
    expect(s.runner.hand).toHaveLength(4);
    return startRun(s, "archives", "encounter_ice", 0, { rez: ["anansi-1"] });
  }

  it("Physarum Entangler: bypassing Anansi for 3 credits stops its subroutines, but Anansi was not fully broken, so it does 3 net damage as the encounter ends (ruling 2; CR 6.5.7a, 6.5.8a)", () => {
    let s = meetsAnansi([], 3);
    s = drive(s, (x) => !!paidAbility(x, "physarum-entangler-1"));
    const { hand } = s.corp;
    s = must(s, paidAbility(s, "physarum-entangler-1")!);
    expect(s.runner.credits).toBe(0);
    s = drive(s, (x) => !encountering(x));
    // No subroutine asked the Corp anything or did its 1 net damage.
    expect(s.pendingChoice).toBeNull();
    expect(s.corp.hand).toEqual(hand);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.run?.phase).toBe("movement");
    expect(s.run?.attackedServerId).toBe("archives");
  });

  it("Physarum Entangler: control, with Anansi's 3 subroutines broken by Orca instead, the encounter ends with no damage (ruling 2; CR 6.5.7a)", () => {
    // Orca: 2 for +3 strength, 2 to break the three.
    let s = meetsAnansi(["orca"], 4);
    s = drive(s, (x) => !!paidAbility(x, "orca-1"));
    s = breakAll(must(s, paidAbility(s, "orca-1")!), "orca-1");
    expect(s.runner.credits).toBe(0);
    if (optionIds(s).includes("decline")) s = pick(s, "decline");
    s = drive(s, (x) => !encountering(x));
    expect(s.run?.phase).toBe("movement");
    expect(s.runner.discardPile).toEqual([]);
    expect(s.runner.hand).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// Pichação
// ---------------------------------------------------------------------------

describe("Pichação (CR 9.2.8d, 9.6.5d)", () => {
  /** Two copies are on Vanilla, which Corroder broke: the Runner passes it and the first copy asks. */
  function passesVanilla(): GameState {
    let s = runnerFirst(
      { hq: ["vanilla"], grip: ["pichacao", "pichacao", "corroder"] },
      (x) => corpInstall(x, "vanilla-1", { ice: "archives" }),
    );
    s = installAll(s, "corroder-1");
    s = installOnIce(s, "pichacao-1", "vanilla-1");
    s = installOnIce(s, "pichacao-2", "vanilla-1");
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["vanilla-1"] });
    s = drive(s, (x) => breakSubs(x, "corroder-1").length > 0);
    s = drive(breakAll(s, "corroder-1"), (x) => !x.run);
    expect(s.run?.phase).toBe("movement");
    expect(s.runner.clicks).toBe(0);
    expect(s.pendingChoice?.chooser).toBe("runner");
    return s;
  }

  it("Pichação: passing ice that hosts two copies gives 2 clicks; the copy resolved first stays on the ice and the second goes to the grip (ruling 1)", () => {
    let s = passesVanilla();
    const firstCopy = s.pendingChoice!.sourceId;
    s = pick(s, "gain-click");
    expect(s.runner.clicks).toBe(1);
    const secondCopy = s.pendingChoice!.sourceId;
    expect(anyOrder([String(firstCopy), String(secondCopy)])).toEqual([
      "pichacao-1",
      "pichacao-2",
    ]);
    s = pick(s, "gain-click");
    expect(s.runner.clicks).toBe(2);
    expect(zone(s, String(firstCopy))).toBe("runner:installed");
    expect(s.cards[String(firstCopy)]!.hostId).toBe("vanilla-1");
    expect(zone(s, String(secondCopy))).toBe("runner:grip");
    expect(s.runner.hand).toContain(secondCopy);
  });

  it("Pichação: control, with either copy's click declined the Runner gains 1 click and both copies stay on the ice (ruling 1)", () => {
    for (const answers of [
      ["gain-click", "decline"],
      ["decline", "gain-click"],
    ]) {
      const s = answers.reduce(pick, passesVanilla());
      expect(s.runner.clicks).toBe(1);
      for (const id of ["pichacao-1", "pichacao-2"]) {
        expect(zone(s, id)).toBe("runner:installed");
        expect(s.cards[id]!.hostId).toBe("vanilla-1");
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Read-Write Share
// ---------------------------------------------------------------------------

describe("Read-Write Share (CR 10.3.1g, 1.13.13, 1.8.4b, 1.16.11a, 1.2.4, 9.5.5)", () => {
  const RWS = "read-write-share-1";
  const hosted = (s: GameState) => s.cards[RWS]!.hostedCardIds ?? [];

  /** Install Read-Write Share and host `cardId` from the grip. */
  const installHosting = (s: GameState, cardId: string) =>
    toRunnerAction(pick(runnerInstall(s, RWS), cardId));

  /** The Runner's looks at cards so far, as the Runner sees them. */
  const looks = (s: GameState) => getPublicView(s, "runner").looks;

  const hiram = (...grip: string[]) =>
    runnerFirst({
      runnerIdentity: "hiram-0mission-svensson-shadow-of-the-past",
      grip,
    });

  it("Read-Write Share: Dyson Mem Chip hosted on it is trashed with it, by the game and not by the Runner, so Hiram gives no look at R&D (ruling 1; CR 10.3.1g, 1.13.13, 1.14.5a)", () => {
    let s = installHosting(
      hiram("read-write-share", "dyson-mem-chip", "mimic"),
      "dyson-mem-chip-1",
    );
    expect(hosted(s)).toEqual(["dyson-mem-chip-1"]);
    s = toRunnerAction(installTrashing(s, "mimic-1", RWS));
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["dyson-mem-chip-1", RWS]),
    );
    expect(looks(s)).toEqual([]);
  });

  it("Read-Write Share: control, the Runner trashing Clone Chip to use it does give Hiram's look at the top card of R&D (ruling 1; CR 1.14.5a)", () => {
    let s = installAll(hiram("clone-chip", "corroder", "mimic"), "corroder-1");
    s = installAll(s, "clone-chip-1");
    s = installTrashing(s, "mimic-1", "corroder-1");
    s = drive(s, (x) => !!paidAbility(x, "clone-chip-1"));
    const before = looks(s).length; // the look for installing Clone Chip
    s = must(s, paidAbility(s, "clone-chip-1")!);
    expect(zone(s, "clone-chip-1")).toBe("runner:heap");
    expect(looks(s)).toHaveLength(before + 1);
    expect(
      looks(s)
        .at(-1)!
        .cards.map((c) => c.title),
    ).toEqual([s.cards[s.corp.deck[0]!]!.title]);
  });

  /** Aniccam is installed, and Read-Write Share hosts Sure Gamble. */
  const aniccam = () =>
    installHosting(
      installAll(
        runnerFirst({
          grip: [
            "aniccam",
            "read-write-share",
            "sure-gamble",
            "easy-mark",
            "mimic",
          ],
          stack: Array<string>(6).fill("diesel"),
        }),
        "aniccam-1",
      ),
      "sure-gamble-1",
    );

  it.skip("Read-Write Share: Sure Gamble hosted on it is trashed with it, and Aniccam draws 1 card for that event (ruling 2; filed, area 10, CR 10.3.1g: a hosted event trashed with its host never counts for Aniccam)", () => {
    const before = aniccam();
    const s = toRunnerAction(installTrashing(before, "mimic-1", RWS));
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["sure-gamble-1", RWS]),
    );
    expect(s.runner.deck).toHaveLength(before.runner.deck.length - 1);
    // Mimic left the grip and one card was drawn.
    expect(s.runner.hand).toHaveLength(before.runner.hand.length);
  });

  it("Read-Write Share: control, with Easy Mark already trashed this turn, Aniccam draws nothing for the hosted Sure Gamble (ruling 2; CR 1.8.4b)", () => {
    const start = aniccam();
    const before = toRunnerAction(play(start, "easy-mark-1"));
    // Easy Mark is the turn's first event trashed: Aniccam draws for it.
    expect(before.runner.deck).toHaveLength(start.runner.deck.length - 1);
    const s = installTrashing(before, "mimic-1", RWS);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["easy-mark-1", "sure-gamble-1", RWS]),
    );
    expect(s.runner.deck).toEqual(before.runner.deck);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
  });

  /** The Runner's turn begins with one card hosted, Easy Mark in the grip and `stack` cards to draw. */
  function turnBegins(stack: number): GameState {
    let s = newGame({
      rd: Array<string>(8).fill("hedge-fund"),
      grip: ["read-write-share", "sure-gamble", "easy-mark"],
      stack: ["diesel", "diesel"],
    });
    setZone(s, "runner:grip", [RWS, "sure-gamble-1", "easy-mark-1"]);
    // One card more than the turn begins with: hosting Sure Gamble draws it.
    setZone(
      s,
      "runner:stack",
      stack ? ["diesel-1", "diesel-2"].slice(0, stack + 1) : [],
    );
    s = nextTurnBegins(installHosting(endTurn(s), "sure-gamble-1"));
    expect(s.runner.deck).toHaveLength(stack);
    expect(hosted(s)).toEqual(["sure-gamble-1"]);
    expect(asked(s)).toEqual({ chooser: "runner", sourceId: RWS });
    return s;
  }

  it("Read-Write Share: with an empty stack, the Runner may still host a card as the turn begins; nothing is drawn and the game goes on (ruling 3; CR 1.16.11a, 1.2.4)", () => {
    const before = turnBegins(0);
    const s = toRunnerAction(pick(before, "easy-mark-1"));
    expect(hosted(s)).toEqual(["sure-gamble-1", "easy-mark-1"]);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 1);
    expect(s.runner.deck).toEqual([]);
    expect(s.done).toBe(false);
    expect(s.runner.clicks).toBe(4);
  });

  it("Read-Write Share: control, with a card in the stack the Runner also draws it (ruling 3)", () => {
    const before = turnBegins(1);
    const s = toRunnerAction(pick(before, "easy-mark-1"));
    expect(hosted(s)).toEqual(["sure-gamble-1", "easy-mark-1"]);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length);
    expect(s.runner.hand).toContain("diesel-2");
    expect(s.runner.deck).toEqual([]);
  });

  const HOSTED = ["sure-gamble", "easy-mark", "corroder", "diesel"];

  /** Aniccam is installed and Read-Write Share hosts the first `count` of HOSTED; the Runner's turn begins. */
  function hosting(count: number): GameState {
    let s = runnerFirst({
      grip: ["aniccam", "read-write-share", ...HOSTED],
      stack: Array<string>(8).fill("mimic"),
    });
    s = installAll(s, "aniccam-1");
    s = installHosting(s, `${HOSTED[0]}-1`);
    for (const id of HOSTED.slice(1, count)) {
      s = toRunnerAction(pick(nextTurnBegins(s), `${id}-1`));
    }
    s = nextTurnBegins(s);
    expect(hosted(s)).toEqual(HOSTED.slice(0, count).map((id) => `${id}-1`));
    return s;
  }

  it("Read-Write Share: with 4 cards hosted, the Runner cannot host a fifth, so nothing is drawn as the turn begins (ruling 4; CR 1.16.1c, 1.16.11a)", () => {
    const before = hosting(3);
    // Control: with 3 hosted, a fourth may be hosted, for 1 card.
    expect(asked(before)).toEqual({ chooser: "runner", sourceId: RWS });
    const fourth = toRunnerAction(pick(before, "diesel-1"));
    expect(hosted(fourth)).toHaveLength(4);
    expect(fourth.runner.deck).toHaveLength(before.runner.deck.length - 1);
    expect(fourth.runner.hand).toHaveLength(before.runner.hand.length);

    const s = nextTurnBegins(fourth);
    expect(s.pendingChoice).toBeNull();
    expect(atRunnerAction(s)).toBe(true);
    expect(s.turnNumber).toBeGreaterThan(fourth.turnNumber);
    expect(s.runner.clicks).toBe(4);
    expect(hosted(s)).toEqual(hosted(fourth));
    expect(s.runner.hand.length).toBeGreaterThan(0);
    expect(s.runner.hand).toEqual(fourth.runner.hand);
    expect(s.runner.deck).toEqual(fourth.runner.deck);
  });

  /** Three cards are hosted and the turn's offer to host a fourth was declined. */
  const threeHosted = () => toRunnerAction(pick(hosting(3), "decline"));
  const THREE = ["corroder-1", "easy-mark-1", "sure-gamble-1"];

  it("Read-Write Share: its own ability shuffles the 3 hosted cards into the stack untrashed, so Aniccam draws nothing, and the Corp learns only how many there were (ruling 5; CR 9.5.5, 4.8.5)", () => {
    const before = threeHosted();
    let s = act(before, { type: "basic_gain_credit" });
    s = drive(s, (x) => !!paidAbility(x, RWS));
    s = must(s, paidAbility(s, RWS)!);
    expect(s.runner.discardPile).toEqual([RWS]);
    for (const id of THREE) expect(zone(s, id)).toBe("runner:stack");
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder([...before.runner.deck, ...THREE]),
    );
    expect(s.runner.hand).toEqual(before.runner.hand);

    const corp = engineIdView(s, "corp");
    expect(corp.opponent.deckCount).toBe(before.runner.deck.length + 3);
    expect(corp.opponent.discardPileFaceup).toEqual([RWS]);
    expect(corp.reveals).toEqual([]);
    expect(corp.setAside).toEqual([]);
    for (const state of [before, s]) {
      const seen = JSON.stringify([
        engineIdView(state, "corp"),
        getPublicView(state, "corp"),
      ]);
      for (const id of THREE) {
        expect(seen).not.toContain(id);
        expect(seen).not.toContain(state.cards[id]!.title);
      }
    }
  });

  it("Read-Write Share: control, trashed as Mimic is installed, its 3 hosted cards go to the heap faceup, where the Corp sees them (ruling 5; CR 10.3.1g)", () => {
    const before = threeHosted();
    const s = installTrashing(before, "mimic-1", RWS);
    expect(anyOrder(s.runner.discardPile)).toEqual(anyOrder([RWS, ...THREE]));
    expect(
      anyOrder(engineIdView(s, "corp").opponent.discardPileFaceup),
    ).toEqual(anyOrder([RWS, ...THREE]));
  });
});
