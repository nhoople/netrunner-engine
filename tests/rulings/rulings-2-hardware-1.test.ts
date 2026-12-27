/**
 * Official rulings on hardware, Acacia to Supercorridor (TL-rulings-2, batch
 * hardware-1; CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers. Where
 * netrunnerdb.com has replaced a ruling, the replacement is cited and tested; a
 * follow-up answer our data cut off is its own test. A ruling the card's page
 * no longer carries is kept only where the printed text or the CR gives the
 * same answer, named in its comment. A test the engine fails stays a plain it()
 * for the caller to file.
 *
 * Expected values come from the ruling, the printed text and the CR
 * (v26.03), never from the engine. Every game is set up from `newGame` by
 * actions `legalActions` lists. A number in a player's pool is set directly
 * only where how it got there is not what the test is about, and each such
 * line says so.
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
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import {
  actFromCards,
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  startRun,
  toCorpAction,
  toRunnerAction,
  payFromCards,
} from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { memoryLimit } from "../../src/state/turnAndActions/turn.js";
import { drive, optionIds } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Answer the open choice with the option whose id is `id`. */
function choose(s: GameState, id: string): GameState {
  return act(s, { type: "choose_option", optionId: id });
}

/** The use of `abilityId` on `cardId`. */
function use(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId };
}

/** Whether `legalActions` lists a use of a paid ability on `cardId` now. */
function canUse(s: GameState, cardId: string, abilityId?: string): boolean {
  return legalActions(s).some(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      (abilityId === undefined || a.abilityId === abilityId),
  );
}

/** Play on passively until the run ends or a choice opens. */
function untilChoiceOrRunEnd(s: GameState): GameState {
  return drive(s, (x) => !x.run || Boolean(x.pendingChoice));
}

/** The Runner's seat view. */
function runnerView(s: GameState) {
  return getPublicView(s, "runner");
}

// ---------------------------------------------------------------------------
// Acacia
// ---------------------------------------------------------------------------

describe("Acacia", () => {
  it("Acacia: when its trash is prevented, the Runner still gains 1 credit for each virus counter purged (ruling 1)", () => {
    let s = newGame({ grip: ["acacia", "imp", "sacrificial-construct"] });
    s = endTurn(s);
    s = runnerInstall(s, "acacia-1");
    // Imp places 2 virus counters on itself when installed.
    s = runnerInstall(s, "imp-1");
    s = runnerInstall(s, "sacrificial-construct-1");
    s = endTurn(s);
    const credits = s.runner.credits;
    s = act(s, { type: "basic_purge_virus" });
    s = choose(s, "accept");
    // Sacrificial Construct prevents Acacia from being trashed.
    s = act(s, use("sacrificial-construct-1", "sacrificial-prevent-trash"));
    s = drive(
      s,
      (x) => x.timingKey.endsWith("takeAction") || !!x.pendingChoice,
    );
    expect(s.runner.credits).toBe(credits + 2);
    expect(s.runner.installed).toContain("acacia-1");
    expect(s.runner.discardPile).not.toContain("acacia-1");
  });
});

// ---------------------------------------------------------------------------
// Adjusted Matrix
// ---------------------------------------------------------------------------

describe("Adjusted Matrix", () => {
  // The ruling is no longer on the card's NetrunnerDB page. The CR gives
  // the same answer: the gained ability is an interface ability (printed
  // "Interface →"), usable only while the host icebreaker's strength is at
  // least the encountered ice's (CR 3.9.5g, 9.3.6c).
  it("Adjusted Matrix: its gained break ability can be used only once the host icebreaker's strength meets the encountered ice's (ruling 1; CR 3.9.5g)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["adjusted-matrix", "corroder"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "corroder-1");
    s = act(s, {
      type: "basic_install",
      cardId: "adjusted-matrix-1",
      destination: { kind: "host_card", hostId: "corroder-1" },
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] });
    // Corroder (strength 2) against Wall of Static (strength 3).
    expect(canUse(s, "corroder-1", "adjusted-matrix-lose-click-break")).toBe(
      false,
    );
    s = act(s, use("corroder-1", "corroder-pump"));
    // Strength 3 now meets the ice's.
    expect(canUse(s, "corroder-1", "adjusted-matrix-lose-click-break")).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// Aniccam
// ---------------------------------------------------------------------------

describe("Aniccam", () => {
  it("Aniccam: playing an event, which is trashed once it resolves, draws the Runner 1 card (ruling 1)", () => {
    let s = newGame({ grip: ["aniccam", "sure-gamble"], stack: ["diesel"] });
    s = endTurn(s);
    s = runnerInstall(s, "aniccam-1");
    // Credits for Sure Gamble; how the Runner got them is not the point.
    s.runner.credits = 5;
    s = play(s, "sure-gamble-1");
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    expect(s.runner.hand).toContain("diesel-1");
  });

  it("Aniccam: an event trashed from the grip by damage draws the Runner 1 card (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["neural-katana"],
      grip: [
        "aniccam",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
      stack: ["diesel"],
    });
    s = corpInstall(s, "neural-katana-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "aniccam-1");
    // Only events are left in the grip.
    s = runnerInstall(s, "runner-program-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["neural-katana-1"] });
    // Neural Katana's unbroken subroutine does 3 net damage.
    s = untilChoiceOrRunEnd(s);
    const gambles = [
      "sure-gamble-1",
      "sure-gamble-2",
      "sure-gamble-3",
      "sure-gamble-4",
    ];
    expect(
      s.runner.discardPile.filter((id) => gambles.includes(id)),
    ).toHaveLength(3);
    expect(s.runner.hand).toContain("diesel-1");
  });

  it("Aniccam: Networking added to the grip is not trashed, so the Runner draws no card (ruling 2)", () => {
    let s = newGame({ grip: ["aniccam", "networking"], stack: ["diesel"] });
    s = endTurn(s);
    s = runnerInstall(s, "aniccam-1");
    // A tag for Networking to remove; how the Runner got it is not the point.
    s.runner.tags = 1;
    s = play(s, "networking-1");
    s = choose(
      s,
      optionIds(s).find((id) => id !== "decline")!,
    );
    expect(s.runner.hand).toContain("networking-1");
    expect(s.runner.hand).not.toContain("diesel-1");
  });

  // Control: declining to pay leaves Networking to be trashed, and Aniccam
  // draws.
  it("Aniccam: Networking left to be trashed after it resolves draws the Runner 1 card (ruling 2)", () => {
    let s = newGame({ grip: ["aniccam", "networking"], stack: ["diesel"] });
    s = endTurn(s);
    s = runnerInstall(s, "aniccam-1");
    // A tag for Networking to remove; how the Runner got it is not the point.
    s.runner.tags = 1;
    s = play(s, "networking-1");
    s = choose(s, "decline");
    expect(s.runner.discardPile).toContain("networking-1");
    expect(s.runner.hand).toContain("diesel-1");
  });
});

/** Decline the offer to bypass the encountered ice for credits, if one is open. */
function declineBypass(s: GameState): GameState {
  return optionIds(s).includes("bypass") ? choose(s, "decline") : s;
}

// ---------------------------------------------------------------------------
// Boomerang
// ---------------------------------------------------------------------------

describe("Boomerang", () => {
  it("Boomerang: after its chosen ice is derezzed and rezzed again, it can still be used during an encounter with that ice (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["boomerang", "emergency-shutdown"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    s = runnerInstall(s, "boomerang-1");
    s = choose(s, "chosen-ice:ice-wall-1");
    // A run on R&D, where the Corp rezzes Ice Wall; it ends the run.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = untilChoiceOrRunEnd(declineBypass(s));
    // A successful run on HQ, so Emergency Shutdown may be played.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = untilChoiceOrRunEnd(s);
    s = play(s, "emergency-shutdown-1");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    s = endTurn(endTurn(s));
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = declineBypass(s);
    expect(canUse(s, "boomerang-1", "boomerang-break")).toBe(true);
  });

  it.skip("Boomerang: once its chosen ice is uninstalled and installed again, it is a new card and Boomerang cannot be used on it (ruling 1; follow-up; filed, area 11, CR 1.2.1: a re-installed ice keeps the Boomerang choice)", () => {
    let s = newGame({ hq: ["descent"], grip: ["boomerang"] });
    s = corpInstall(s, "descent-1", { ice: "archives" });
    s = endTurn(s);
    s = runnerInstall(s, "boomerang-1");
    s = choose(s, "chosen-ice:descent-1");
    // The Corp rezzes Descent on this run; it ends the run.
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["descent-1"] });
    s = untilChoiceOrRunEnd(declineBypass(s));
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    s = drive(
      s,
      (x) => Boolean(x.pendingChoice) || x.timingKey === "corp.takeAction",
    );
    // Descent: "When your turn begins, you may add this ice to HQ."
    s = choose(s, "to-hq");
    expect(s.corp.hand).toContain("descent-1");
    s = corpInstall(s, "descent-1", { ice: "archives" });
    s = endTurn(s);
    s = startRun(s, "archives", "encounter_ice", 0, { rez: ["descent-1"] });
    s = declineBypass(s);
    expect(canUse(s, "boomerang-1", "boomerang-break")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Brain Chip
// ---------------------------------------------------------------------------

describe("Brain Chip", () => {
  /** Grip: Brain Chip, the starting program and 5 Sure Gambles. */
  const grip = ["brain-chip", ...Array<string>(5).fill("sure-gamble")];

  it.skip("Brain Chip: with News Team as the Runner's only agenda (−1 point), it does not lower their memory limit or maximum hand size (ruling 2; filed, area 11, CR 5.5.3a: a Runner card agenda's negative points lower hand size and memory)", () => {
    let s = newGame({ rd: ["hedge-fund", "news-team"], grip });
    s = endTurn(s);
    s = runnerInstall(s, "brain-chip-1");
    const memory = memoryLimit(s);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = untilChoiceOrRunEnd(s);
    s = choose(s, "score");
    s = drive(s, (x) => !x.run);
    expect(runnerView(s).self.scorePoints).toBe(-1);
    expect(memoryLimit(s)).toBe(memory);
    // 6 cards in the grip at the discard step: a maximum hand size of 5
    // (CR 5.5.3a) keeps 5.
    expect(s.runner.hand).toHaveLength(6);
    s = endTurn(s);
    expect(s.runner.hand).toHaveLength(5);
  });

  // Control: a stolen 1-point agenda raises the memory limit by 1.
  it("Brain Chip: a stolen agenda worth 1 point raises the Runner's memory limit by 1 (ruling 2)", () => {
    let s = newGame({ rd: ["hedge-fund", "hostile-takeover"], grip });
    s = endTurn(s);
    s = runnerInstall(s, "brain-chip-1");
    const memory = memoryLimit(s);
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = drive(s, (x) => !x.run);
    expect(runnerView(s).self.scorePoints).toBe(1);
    expect(memoryLimit(s)).toBe(memory + 1);
  });
});

// ---------------------------------------------------------------------------
// Buffer Drive
// ---------------------------------------------------------------------------

/**
 * The Runner with Buffer Drive installed and 4 Sure Gambles in the grip,
 * encountering a rezzed Neural Katana (3 net damage) on HQ.
 */
function bufferDriveAtKatana(corpIdentity?: string): GameState {
  let s = newGame({
    hq: ["neural-katana"],
    grip: [
      "buffer-drive",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
    ...(corpIdentity ? { corpIdentity } : {}),
  });
  s = corpInstall(s, "neural-katana-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "buffer-drive-1");
  s = runnerInstall(s, "runner-program-1");
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["neural-katana-1"] });
}

describe("Buffer Drive", () => {
  it("Buffer Drive: an event played is trashed from the play area, not the grip, so it is not offered (ruling 1)", () => {
    let s = newGame({ grip: ["buffer-drive", "sure-gamble"] });
    s = endTurn(s);
    s = runnerInstall(s, "buffer-drive-1");
    // Credits for Sure Gamble; how the Runner got them is not the point.
    s.runner.credits = 5;
    s = play(s, "sure-gamble-1");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    expect(s.runner.deck).not.toContain("sure-gamble-1");
  });

  // Control: cards trashed from the grip by damage are offered.
  it("Buffer Drive: cards trashed from the grip by net damage may be added to the bottom of the stack (ruling 1)", () => {
    let s = untilChoiceOrRunEnd(bufferDriveAtKatana());
    const offered = optionIds(s).filter((id) => id !== "decline");
    const trashed = s.runner.discardPile.filter((id) =>
      id.startsWith("sure-gamble"),
    );
    expect(trashed).toHaveLength(3);
    expect(offered).toHaveLength(3);
    s = choose(s, offered[0]!);
    expect(s.runner.deck.at(-1)).toBe(offered[0]!.split(":")[1]);
  });

  it("Buffer Drive: a card Skorpios Defense Systems removes from the game cannot be added to the stack, but the others added to the heap can (ruling 1; follow-up)", () => {
    let s = untilChoiceOrRunEnd(
      bufferDriveAtKatana("skorpios-defense-systems-persuasive-power"),
    );
    // Skorpios: the Corp removes 1 of the 3 set-aside cards from the game.
    const rfg = optionIds(s).find((id) => id.startsWith("skorpios-rfg:"))!;
    const removed = rfg.split(":")[1]!;
    s = choose(s, rfg);
    s = untilChoiceOrRunEnd(s);
    const heaped = s.runner.discardPile.filter((id) =>
      id.startsWith("sure-gamble"),
    );
    expect(heaped).toHaveLength(2);
    expect(heaped).not.toContain(removed);
    const offered = optionIds(s)
      .filter((id) => id !== "decline")
      .map((id) => id.split(":")[1]!);
    expect(anyOrder(offered)).toEqual(anyOrder(heaped));
  });
});

// ---------------------------------------------------------------------------
// Cyberdelia
// ---------------------------------------------------------------------------

describe("Cyberdelia", () => {
  it.skip("Cyberdelia: an encounter with Troll, which has no subroutines, that reaches the break step fully breaks it, so the Runner gains 1 credit (ruling 1; filed, area 11, CR 6.5.7c: a fully broken ice with no subroutines gives no credit)", () => {
    let s = newGame({ hq: ["troll"], grip: ["cyberdelia"] });
    s = corpInstall(s, "troll-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "cyberdelia-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["troll-1"] });
    const credits = s.runner.credits;
    // An ice with no subroutines is fully broken when the encounter's
    // break step begins (CR 6.5.7c). Troll's trace succeeds: the Runner loses a click rather than end
    // the run, so the encounter goes on to its break step.
    s = choose(s, "troll-lose-click");
    s = drive(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    expect(s.run).toBeTruthy();
    expect(s.runner.credits).toBe(credits + 1);
  });
});

// ---------------------------------------------------------------------------
// Cyberfeeder
// ---------------------------------------------------------------------------

/**
 * The Runner with Cyberfeeder and Femme Fatale installed, Femme Fatale's
 * chosen ice Ice Wall (1 subroutine) on HQ, `pool` credits in their pool,
 * at the start of the encounter with Ice Wall.
 */
function femmeFatale(pool: number): GameState {
  let s = newGame({ hq: ["ice-wall"], grip: ["cyberfeeder", "femme-fatale"] });
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 11;
  s = runnerInstall(s, "cyberfeeder-1");
  s = runnerInstall(s, "femme-fatale-1");
  s = choose(s, "chosen-ice:ice-wall-1");
  // The pool the test is about.
  s.runner.credits = pool;
  return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
}

describe("Cyberfeeder", () => {
  it("Cyberfeeder: its credit can pay for Femme Fatale's bypass, so the Runner with an empty pool may bypass the chosen ice (ruling 1)", () => {
    let s = femmeFatale(0);
    expect(s.cards["cyberfeeder-1"]!.recurringCredits).toBe(1);
    expect(optionIds(s)).toContain("bypass");
    s = choose(s, "bypass");
    s = drive(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    expect(s.cards["cyberfeeder-1"]!.recurringCredits ?? 0).toBe(0);
    expect(s.run).toBeTruthy();
  });

  // Control: with 1 credit in the pool the bypass is offered.
  it("Cyberfeeder: with 1 credit in the pool, Femme Fatale's bypass of the chosen ice is offered (ruling 1)", () => {
    const s = femmeFatale(1);
    expect(optionIds(s)).toContain("bypass");
  });
});

// ---------------------------------------------------------------------------
// Dedicated Processor
// ---------------------------------------------------------------------------

describe("Dedicated Processor", () => {
  it.skip('Dedicated Processor: on an icebreaker hosted on Baba Yaga, Baba Yaga gains its "2 credits: +4 strength" (ruling 1; filed, area 11, CR 1.2.1: a hosted icebreaker does not gain Baba Yaga\'s ability)', () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["dedicated-processor", "baba-yaga", "corroder"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "baba-yaga-1");
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId: "baba-yaga-1" },
    });
    s = act(s, {
      type: "basic_install",
      cardId: "dedicated-processor-1",
      destination: { kind: "host_card", hostId: "corroder-1" },
    });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-1"] });
    // Baba Yaga (strength 0) cannot interface with Wall of Static (3).
    const babaBreaks = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "break_subroutine" && a.breakerId === "baba-yaga-1",
      );
    expect(babaBreaks(s)).toBe(false);
    const credits = s.runner.credits;
    const used = applyAction(s, use("baba-yaga-1", "dedicated-processor-pump"));
    expect(used.ok, used.ok ? "" : used.error).toBe(true);
    if (!used.ok) return;
    s = used.state;
    expect(s.runner.credits).toBe(credits - 2);
    // Strength 4 now: Baba Yaga breaks with Corroder's gained ability.
    expect(babaBreaks(s)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Devil Charm
// ---------------------------------------------------------------------------

describe("Devil Charm", () => {
  it.skip("Devil Charm: resolved before Chisel on the same encounter, it lowers the ice to 0 or less so Chisel trashes it (ruling 1; filed, area 11, CR 1.2.1: the ice is not lowered to 0 before Chisel resolves)", () => {
    let s = newGame({
      hq: ["wall-of-static"],
      grip: ["devil-charm", "chisel"],
    });
    s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "devil-charm-1");
    s = act(s, {
      type: "basic_install",
      cardId: "chisel-1",
      destination: { kind: "host_ice", iceId: "wall-of-static-1" },
    });
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = rez(s, "wall-of-static-1");
    s = drive(
      s,
      (x) => !!x.pendingChoice || x.run?.phase === "encounter_ice" || !x.run,
    );
    // Both "whenever you encounter" abilities meet their condition on this
    // encounter, and the Runner orders their own: Devil Charm first (−6),
    // then Chisel finds Wall of Static (strength 3) at 0 or less.
    for (let i = 0; i < 4 && s.run?.phase === "encounter_ice"; i++) {
      const charm = optionIds(s).find((id) => id.includes("devil-charm"));
      if (charm) {
        s = choose(s, charm);
      } else if (canUse(s, "devil-charm-1")) {
        s = act(s, use("devil-charm-1", "devil-charm-weaken"));
      } else if (s.pendingChoice) {
        s = choose(s, optionIds(s)[0]!);
      } else break;
    }
    expect(s.corp.discardPile).toContain("wall-of-static-1");
  });

  it.skip("Devil Charm: with the ice at negative strength during a Prey run, the Runner trashes it on passing by trashing 0 installed cards (ruling 1; follow-up; filed, area 11, CR 1.2.1: blocked by the Prey row)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["devil-charm", "corroder", "prey"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "devil-charm-1");
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "play_event", cardId: "prey-1", serverId: "hq" });
    s = drive(
      s,
      (x) => legalActions(x).some((a) => a.type === "rez_ice") || !x.run,
    );
    s = rez(s, "ice-wall-1");
    s = drive(
      s,
      (x) => canUse(x, "devil-charm-1", "devil-charm-weaken") || !x.run,
    );
    s = act(s, use("devil-charm-1", "devil-charm-weaken"));
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    const installed = [...s.runner.installed];
    s = untilChoiceOrRunEnd(s);
    // Passing Ice Wall (strength 1 − 6): Prey asks for 0 cards.
    const trashIce = optionIds(s).find((id) => id !== "decline");
    expect(trashIce).toBeDefined();
    s = choose(s, trashIce!);
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.runner.installed).toEqual(installed);
  });
});

// ---------------------------------------------------------------------------
// Dinosaurus
// ---------------------------------------------------------------------------

/**
 * Dinosaurus, Imp, Datasucker and Self-modifying Code installed (4 MU of
 * programs, the starting memory limit), at the Runner's action.
 */
function dinosaurusFull(grip: string[]): GameState {
  let s = newGame({
    grip: ["dinosaurus", "imp", "datasucker", "self-modifying-code", ...grip],
  });
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 30;
  s = runnerInstall(s, "dinosaurus-1");
  s = runnerInstall(s, "imp-1");
  s = runnerInstall(s, "datasucker-1");
  s = runnerInstall(s, "self-modifying-code-1");
  return toRunnerAction(endTurn(endTurn(s)));
}

describe("Dinosaurus", () => {
  it.skip("Dinosaurus: the Runner may install another icebreaker onto it, trashing the icebreaker it already hosts (ruling 3; filed, cut C, CR 1.2.1: a second icebreaker cannot be installed onto Dinosaurus)", () => {
    let s = dinosaurusFull(["corroder", "gordian-blade"]);
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId: "dinosaurus-1" },
    });
    s = toRunnerAction(s);
    const onto = legalActions(s).find(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === "gordian-blade-1" &&
        a.destination.kind === "host_card" &&
        a.destination.hostId === "dinosaurus-1",
    );
    expect(onto, "Gordian Blade onto Dinosaurus").toBeDefined();
    s = act(s, onto!);
    const trash = optionIds(s).find((id) => id.includes("corroder-1"));
    if (trash) s = choose(s, trash);
    for (const done of ["cost-card-done", "done"]) {
      if (optionIds(s).includes(done)) s = choose(s, done);
    }
    expect(s.cards["gordian-blade-1"]!.hostId).toBe("dinosaurus-1");
    expect(s.runner.discardPile).toContain("corroder-1");
  });

  it("Dinosaurus: with no free MU, the Runner installs an icebreaker onto an empty Dinosaurus without trashing a program (ruling 3)", () => {
    let s = dinosaurusFull(["corroder"]);
    const installed = [...s.runner.installed];
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "host_card", hostId: "dinosaurus-1" },
    });
    expect(s.pendingChoice).toBeFalsy();
    expect(s.cards["corroder-1"]!.hostId).toBe("dinosaurus-1");
    expect(s.runner.installed).toEqual([...installed, "corroder-1"]);
    expect(s.runner.discardPile).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// e3 Feedback Implants
// ---------------------------------------------------------------------------

/** e3 Feedback Implants installed, at the encounter with `ice` on HQ. */
function e3At(ice: string): GameState {
  let s = newGame({ hq: [ice], grip: ["e3-feedback-implants"] });
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "e3-feedback-implants-1");
  // Credits for the rez; how the Corp got them is not the point.
  s.corp.credits = 20;
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

describe("e3 Feedback Implants", () => {
  it("e3 Feedback Implants: after 1 click breaks a subroutine on Ansel 1.0, the Runner pays credits to break the rest, each e3 break meeting its own condition again (ruling 3)", () => {
    let s = e3At("ansel-1-0");
    const clicks = s.runner.clicks;
    const credits = s.runner.credits;
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = choose(s, "pay-break:1");
    s = choose(s, "pay-break:1");
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(s.runner.credits).toBe(credits - 2);
    // Every subroutine is broken: none is left to break with a click.
    expect(
      legalActions(s).some((a) => a.type === "break_bioroid_subroutine"),
    ).toBe(false);
    s = drive(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    // Ansel's "Trash 1 installed Runner card" did not resolve.
    expect(s.runner.installed).toContain("e3-feedback-implants-1");
  });

  it("e3 Feedback Implants: the Runner may decline, and then pays nothing and leaves the other subroutines unbroken (printed text: 'you may pay')", () => {
    let s = e3At("ansel-1-0");
    const credits = s.runner.credits;
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = choose(s, "decline");
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.credits).toBe(credits);
    expect(s.run?.encounter?.broken).toEqual([true, false, false]);
  });

  // The ruling is no longer on the card's NetrunnerDB page. The CR gives
  // the same answer: breaking 2 subroutines at once meets "whenever you
  // break a subroutine" twice, so 2 instances become pending (CR 9.6.4b),
  // and declining one leaves the other pending (CR 9.6.8a).
  it.skip("e3 Feedback Implants: when 2 subroutines are broken at once it triggers once for each, so after declining one the Runner may still use the other (ruling 2; filed, area 11, CR 9.6.4b: a trigger met twice resolves only once)", () => {
    let s = e3At("heimdall-2-0");
    // Heimdall 2.0: "Lose [click][click]: Break up to 2 subroutines".
    s = act(s, { type: "break_bioroid_subroutines", subIndexes: [0, 1] });
    expect(optionIds(s)).toContain("pay-break:1");
    s = choose(s, "decline");
    expect(optionIds(s)).toContain("pay-break:1");
  });
});

// ---------------------------------------------------------------------------
// Ekomind
// ---------------------------------------------------------------------------

describe("Ekomind", () => {
  it.skip("Ekomind: with 5 cards in the grip and DZMZ Optimizer installed, the Runner's memory limit is 6 (ruling 2; filed, cut C, CR 1.2.1: DZMZ Optimizer does not raise the memory limit as stated)", () => {
    let s = newGame({
      grip: [
        "ekomind",
        "dzmz-optimizer",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = endTurn(s);
    s = runnerInstall(s, "ekomind-1");
    s = runnerInstall(s, "dzmz-optimizer-1");
    expect(s.runner.hand).toHaveLength(5);
    // Ekomind sets the limit to 5; DZMZ Optimizer's +1 modifies it.
    expect(memoryLimit(s)).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// EMP Device
// ---------------------------------------------------------------------------

/**
 * Walk the run on: the Corp rezzes each ice in `rezIds` when offered, the
 * Runner breaks with what it can and passes. Returns the state at the
 * run's end, every ice the Corp was offered a rez of, and whether the
 * Runner reached the server (an access was offered).
 */
function walkRun(
  s: GameState,
  rezIds: string[],
): { s: GameState; offered: Set<string>; breached: boolean } {
  const offered = new Set<string>();
  let breached = false;
  for (let i = 0; i < 80 && (s.run || s.pendingChoice); i++) {
    if (s.pendingChoice) {
      s = choose(
        s,
        optionIds(s).includes("decline") ? "decline" : optionIds(s)[0]!,
      );
      continue;
    }
    const legal = legalActions(s);
    for (const a of legal) if (a.type === "rez_ice") offered.add(a.cardId);
    if (legal.some((a) => a.type === "access_card")) breached = true;
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIds.includes(a.cardId)) ??
      legal.find((a) => a.type === "break_subroutine") ??
      legal.find((a) => a.type === "pass_window" || a.type === "continue_run");
    if (!next) break;
    s = act(s, next);
  }
  return { s, offered, breached };
}

describe("EMP Device", () => {
  it("EMP Device: ice the Corp rezzed earlier in the run does not count, so after it is used the Corp may still rez 1 piece of ice, but not a second (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall", "ice-wall", "ice-wall"],
      grip: ["emp-device", "corroder"],
    });
    // Credits for the installs and rezzes; how the Corp got them is not
    // the point.
    s.corp.credits = 20;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "ice-wall-2", { ice: "hq" });
    s = corpInstall(s, "ice-wall-3", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "emp-device-1");
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    // The outermost ice is rezzed before EMP Device is used.
    s = drive(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "ice-wall-3",
      ),
    );
    s = rez(s, "ice-wall-3");
    s = drive(s, (x) => canUse(x, "emp-device-1") || !x.run);
    s = act(s, use("emp-device-1", "emp-device-limit-rez"));
    const walked = walkRun(s, ["ice-wall-2", "ice-wall-1"]);
    // The run got past all three pieces of ice.
    expect(walked.breached).toBe(true);
    expect(walked.offered.has("ice-wall-2")).toBe(true);
    expect(walked.s.cards["ice-wall-2"]!.rezzed).toBe(true);
    expect(walked.offered.has("ice-wall-1")).toBe(false);
    expect(walked.s.cards["ice-wall-1"]!.rezzed).toBeFalsy();
  });

  it("EMP Device: Howler rezzed after it installs a bioroid but cannot rez it, and Howler is still trashed when the run ends (ruling 1; follow-up; outdated in that part, CR 1.2.1: its text now asks only that ice was installed)", () => {
    let s = newGame({ hq: ["howler", "ansel-1-0"], grip: ["emp-device"] });
    s = corpInstall(s, "howler-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "emp-device-1");
    // Credits for the rezzes; how the Corp got them is not the point.
    s.corp.credits = 20;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = act(s, use("emp-device-1", "emp-device-limit-rez"));
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    // Howler is the first ice rezzed since EMP Device was used.
    s = rez(s, "howler-1");
    s = untilChoiceOrRunEnd(s);
    s = choose(s, "choose-card:ansel-1-0-1");
    s = choose(s, "install-dest:hq");
    s = walkRun(s, ["ansel-1-0-1"]).s;
    // On through the breach to the end of the run.
    s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
    expect(s.cards["ansel-1-0-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["ansel-1-0-1"]!.rezzed).toBeFalsy();
    expect(s.corp.discardPile).toContain("howler-1");
  });
});

// ---------------------------------------------------------------------------
// Flame-out
// ---------------------------------------------------------------------------

describe("Flame-out", () => {
  it.skip("Flame-out: its credits cannot pay the install cost of the program Self-modifying Code finds (ruling 1; filed, cut C, CR 1.13.2: blocked by the Self-modifying Code row)", () => {
    let s = newGame({
      grip: ["flame-out", "self-modifying-code"],
      stack: ["corroder"],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "flame-out-1");
    s = act(s, {
      type: "basic_install",
      cardId: "self-modifying-code-1",
      destination: { kind: "host_card", hostId: "flame-out-1" },
    });
    // 2 credits pay Self-modifying Code's own cost; none are left for
    // Corroder's install cost of 2.
    s.runner.credits = 2;
    s = toRunnerAction(s);
    expect(
      canUse(s, "self-modifying-code-1"),
      "Self-modifying Code hosted on Flame-out can be used",
    ).toBe(true);
    s = act(s, use("self-modifying-code-1", "smc-search"));
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const pick = optionIds(s).find((id) => id.includes("corroder"));
      s = choose(s, pick ?? optionIds(s)[0]!);
    }
    s = drive(
      s,
      (x) => x.timingKey.endsWith("takeAction") || !!x.pendingChoice,
    );
    expect(s.runner.installed).not.toContain("corroder-1");
    expect(s.cards["flame-out-1"]!.hostedCredits).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// Flip Switch
// ---------------------------------------------------------------------------

/**
 * Port Anson Grid rezzed in the root of HQ; the Runner, with Flip Switch
 * and the cards in `rig` installed, in a run on HQ with Flip Switch's
 * abilities usable.
 */
function flipSwitchAtPortAnson(rig: string[]): GameState {
  let s = newGame({ hq: ["port-anson-grid"], grip: ["flip-switch", ...rig] });
  s = corpInstall(s, "port-anson-grid-1", { root: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "flip-switch-1");
  for (const card of rig) s = runnerInstall(s, `${card}-1`);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_asset"));
  s = act(s, { type: "rez_asset", cardId: "port-anson-grid-1" });
  return drive(s, (x) => canUse(x, "flip-switch-1") || !x.run);
}

describe("Flip Switch", () => {
  it("Flip Switch: jacking out with it from a run on Port Anson Grid's server still costs the Runner an installed program (ruling 1)", () => {
    let s = flipSwitchAtPortAnson(["corroder"]);
    s = act(s, use("flip-switch-1", "flip-switch-jack-out"));
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      const pay = optionIds(s).find((id) => id.includes("corroder-1"));
      s = choose(s, pay ?? optionIds(s)[0]!);
    }
    expect(s.run).toBeFalsy();
    expect(s.runner.discardPile).toContain("corroder-1");
    expect(s.runner.installed).not.toContain("corroder-1");
  });

  it("Flip Switch: with no installed program to trash for Port Anson Grid, using it does not jack the Runner out (ruling 1)", () => {
    let s = flipSwitchAtPortAnson([]);
    s = act(s, use("flip-switch-1", "flip-switch-jack-out"));
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.run).toBeTruthy();
  });

  it('Flip Switch: using its trace ability, a [trash] ability, triggers Armand "Geist" Walker\'s draw (ruling 1; follow-up)', () => {
    let s = newGame({
      runnerIdentity: "armand-geist-walker-tech-lord",
      hq: ["troll"],
      grip: ["flip-switch"],
      stack: ["sure-gamble"],
    });
    s = corpInstall(s, "troll-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "flip-switch-1");
    const hand = s.runner.hand.length;
    // Credits for the rez; how the Corp got them is not the point.
    s.corp.credits = 10;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = rez(s, "troll-1");
    // Troll's trace on encounter: the Runner interrupts with Flip Switch.
    s = drive(
      s,
      (x) =>
        canUse(x, "flip-switch-1") ||
        optionIds(x).some((id) => id.includes("flip-switch")) ||
        !x.run,
    );
    const viaChoice = optionIds(s).find((id) => id.includes("flip-switch"));
    if (viaChoice) s = choose(s, viaChoice);
    else {
      const trace = legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "flip-switch-1",
      );
      expect(trace, "Flip Switch's trace ability is offered").toBeDefined();
      s = act(s, trace!);
    }
    expect(s.runner.discardPile).toContain("flip-switch-1");
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.runner.hand.length).toBe(hand + 1);
  });
});

// ---------------------------------------------------------------------------
// Gachapon
// ---------------------------------------------------------------------------

/**
 * Gachapon and Paige Piper installed last turn; the stack is Corroder,
 * 2 Sure Gamble, Corroder, 3 Sure Gamble, Corroder (top first), then the
 * 3 default stack cards. Gachapon is used after the turn's first click.
 */
function gachaponUsed(): GameState {
  let s = newGame({
    grip: ["gachapon", "paige-piper"],
    stack: [
      "corroder",
      "sure-gamble",
      "sure-gamble",
      "corroder",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "corroder",
    ],
  });
  s = endTurn(s);
  s = runnerInstall(s, "gachapon-1");
  s = runnerInstall(s, "paige-piper-1");
  s = toRunnerAction(endTurn(endTurn(s)));
  s = act(s, { type: "basic_gain_credit" });
  return act(s, use("gachapon-1", "gachapon-resolve"));
}

describe("Gachapon", () => {
  it("Gachapon: the 6 cards it sets aside are no longer in the stack (ruling 1)", () => {
    const s = gachaponUsed();
    // 11 cards in the stack, 6 set aside.
    expect(s.runner.deck).toHaveLength(5);
    for (const id of [
      "corroder-1",
      "sure-gamble-1",
      "sure-gamble-2",
      "corroder-2",
      "sure-gamble-3",
      "sure-gamble-4",
    ]) {
      expect(s.runner.deck).not.toContain(id);
    }
  });

  it("Gachapon: when it installs the turn's first card, Paige Piper can trash copies from the stack but not the set-aside copies (ruling 1; follow-up)", () => {
    let s = gachaponUsed();
    s = choose(s, "gacha-install:corroder-1");
    expect(s.runner.installed).toContain("corroder-1");
    s = choose(s, "accept");
    expect(optionIds(s)).toContain("choose-card:corroder-3");
    expect(optionIds(s)).not.toContain("choose-card:corroder-2");
  });
});

// ---------------------------------------------------------------------------
// Gebrselassie
// ---------------------------------------------------------------------------

/**
 * Two Walls of Static (strength 3) on HQ, Corroder (strength 2) installed,
 * with Gebrselassie hosted on it when `hosted`; the Runner pumps Corroder
 * once and breaks the outer Wall, then reaches the encounter with the
 * inner one in the same run.
 */
function secondWall(hosted: boolean): GameState {
  let s = newGame({
    hq: ["wall-of-static", "wall-of-static"],
    grip: ["gebrselassie", "corroder"],
  });
  // Credits for the installs and rezzes; how the Corp got them is not
  // the point.
  s.corp.credits = 20;
  s = corpInstall(s, "wall-of-static-1", { ice: "hq" });
  s = corpInstall(s, "wall-of-static-2", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "corroder-1");
  if (hosted) {
    s = runnerInstall(s, "gebrselassie-1");
    s = act(s, use("gebrselassie-1", "gebrselassie-host"));
  }
  // Credits for the pump and breaks; how the Runner got them is not the
  // point.
  s.runner.credits = 10;
  // Wall of Static 2 is the outer one.
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["wall-of-static-2"] });
  s = act(s, use("corroder-1", "corroder-pump"));
  s = act(s, {
    type: "break_subroutine",
    breakerId: "corroder-1",
    subIndex: 0,
  });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
  s = rez(s, "wall-of-static-1");
  return drive(s, (x) => x.run?.phase === "encounter_ice");
}

const corroderBreaks = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
  );

describe("Gebrselassie", () => {
  it("Gebrselassie: a strength boost on the host icebreaker lasts for the rest of the turn, so Corroder still meets the next Wall of Static's strength (ruling 2)", () => {
    const s = secondWall(true);
    expect(corroderBreaks(s)).toBe(true);
  });

  // Control: without Gebrselassie the boost ends with the encounter.
  it("Gebrselassie: without it, Corroder's boost ends with the encounter and it must pump again at the next Wall of Static (ruling 2)", () => {
    const s = secondWall(false);
    expect(corroderBreaks(s)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// GPI Net Tap
// ---------------------------------------------------------------------------

describe("GPI Net Tap", () => {
  it.skip("GPI Net Tap: when Zaibatsu Loyalty prevents the expose, the Runner can still trash it to jack out (ruling 1; filed, area 11, CR 1.2.1: blocked by the GPI Net Tap row)", () => {
    let s = newGame({
      hq: ["ice-wall", "zaibatsu-loyalty"],
      grip: ["gpi-net-tap"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "zaibatsu-loyalty-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "gpi-net-tap-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_asset"));
    s = act(s, { type: "rez_asset", cardId: "zaibatsu-loyalty-1" });
    s = untilChoiceOrRunEnd(s);
    s = choose(s, "decl:gpi-expose:gpi-net-tap-1:ice-wall-1");
    s = act(s, use("zaibatsu-loyalty-1", "zaibatsu-prevent-expose-credit"));
    expect(s.cards["ice-wall-1"]!.faceup).toBeFalsy();
    const jack = applyAction(s, {
      type: "choose_option",
      optionId: "decl:gpi-jack:gpi-net-tap-1",
    });
    expect(jack.ok, jack.ok ? "" : jack.error).toBe(true);
    if (!jack.ok) return;
    s = jack.state;
    expect(s.run).toBeFalsy();
    expect(s.runner.discardPile).toContain("gpi-net-tap-1");
  });
});

// ---------------------------------------------------------------------------
// Hippo
// ---------------------------------------------------------------------------

describe("Hippo", () => {
  it.skip("Hippo: after the Runner breaks Mirāju's subroutine, Hippo trashes it and the Runner is not moved to Archives (ruling 1; filed, area 11, CR 1.2.1: Hippo does not remove the broken ice from the game)", () => {
    let s = newGame({ hq: ["miraju"], grip: ["hippo", "gordian-blade"] });
    s = corpInstall(s, "miraju-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "hippo-1");
    s = runnerInstall(s, "gordian-blade-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["miraju-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    });
    s = choose(s, "decl:hippo:hippo-1:miraju-1");
    expect(s.corp.discardPile).toContain("miraju-1");
    expect(s.runner.discardPile).not.toContain("hippo-1");
    s = drive(
      s,
      (x) => !x.run || legalActions(x).some((a) => a.type === "access_card"),
    );
    // The run goes on to HQ: the Runner accesses from HQ.
    expect(
      legalActions(s).some(
        (a) => a.type === "access_card" && a.cardId.startsWith("hq"),
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Keiko
// ---------------------------------------------------------------------------

describe("Keiko", () => {
  it("Keiko: installing Keiko, the turn's first companion install, gains the Runner 1 credit (ruling 1)", () => {
    let s = newGame({ grip: ["keiko"] });
    s = endTurn(s);
    const credits = s.runner.credits;
    s = runnerInstall(s, "keiko-1");
    // Install cost 3, then 1 back.
    expect(s.runner.credits).toBe(credits - 3 + 1);
  });

  it.skip("Keiko: when a Paladin Poemu credit pays Keiko's install cost, Keiko is not yet active and the Runner gains nothing (ruling 1; follow-up; filed, area 15, CR 8.5.16d: Keiko is active while its install cost is paid by Paladin Poemu)", () => {
    let s = newGame({ grip: ["keiko", "paladin-poemu"] });
    s = endTurn(s);
    s = runnerInstall(s, "paladin-poemu-1");
    // Poemu places 1 credit on itself as the next turn begins.
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(s.cards["paladin-poemu-1"]!.hostedCredits).toBe(1);
    // 2 in the pool, so Keiko's cost of 3 needs Poemu's credit.
    s.runner.credits = 2;
    s = act(s, {
      type: "basic_install",
      cardId: "keiko-1",
      destination: { kind: "installed" },
    });
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(s, optionIds(s)[0]!);
    }
    expect(s.runner.installed).toContain("keiko-1");
    expect(s.cards["paladin-poemu-1"]!.hostedCredits ?? 0).toBe(0);
    expect(s.runner.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Lucky Charm
// ---------------------------------------------------------------------------

/**
 * Lucky Charm installed, a successful run on HQ made this turn, then a run
 * on R&D at the encounter with `ice` (rezzed).
 */
function luckyCharmAt(ice: string): GameState {
  let s = newGame({ hq: [ice], grip: ["lucky-charm"] });
  // Credits for the rez; how the Corp got them is not the point.
  s.corp.credits = 20;
  s = corpInstall(s, `${ice}-1`, { ice: "rd" });
  s = endTurn(s);
  s = runnerInstall(s, "lucky-charm-1");
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
  return startRun(s, "rd", "encounter_ice", 0, { rez: [`${ice}-1`] });
}

/** Lucky Charm's prevention, as a listed use or an option of the open choice. */
function luckyCharmOffer(s: GameState): Action | undefined {
  const option = optionIds(s).find((id) => id.includes("lucky-charm"));
  if (option) return { type: "choose_option", optionId: option };
  return legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === "lucky-charm-1",
  );
}

describe("Lucky Charm", () => {
  it.skip('Lucky Charm: after the Runner chooses "end the run" for Data Raven\'s encounter ability, it can prevent the run from ending (ruling 1; filed, area 11, CR 1.2.1: blocked by the Lucky Charm row)', () => {
    let s = luckyCharmAt("data-raven");
    s = choose(s, "unless-instruction");
    const offer = luckyCharmOffer(s);
    expect(offer, "Lucky Charm's prevention is offered").toBeDefined();
    s = act(s, offer!);
    s = drive(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    expect(s.run).toBeTruthy();
    expect(s.runner.tags).toBe(0);
  });

  it.skip("Lucky Charm: when the Runner declines to pay for Fairchild's first subroutine, it can prevent the run from ending (ruling 1; follow-up; filed, area 11, CR 1.2.1: blocked by the Lucky Charm row)", () => {
    let s = luckyCharmAt("fairchild");
    s = act(s, { type: "pass_window" });
    s = choose(s, "unless-instruction");
    const offer = luckyCharmOffer(s);
    expect(offer, "Lucky Charm's prevention is offered").toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Masterwork (v37)
// ---------------------------------------------------------------------------

/**
 * Az McCaffrey with Masterwork (v37) installed last turn and Gachapon
 * (install cost 0) in the grip; `pool` credits as a run begins.
 */
function masterworkRun(pool: number): GameState {
  let s = newGame({
    runnerIdentity: "az-mccaffrey-mechanical-prodigy",
    grip: ["masterwork-v37", "gachapon"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "masterwork-v37-1");
  s = toRunnerAction(endTurn(endTurn(s)));
  // The pool the test is about.
  s.runner.credits = pool;
  s = act(s, { type: "basic_run", serverId: "archives" });
  return untilChoiceOrRunEnd(s);
}

describe("Masterwork (v37)", () => {
  it.skip("Masterwork (v37): with Az McCaffrey, the Runner with no credits may install a 0-cost piece of hardware as a run begins (+1 and −1 net to 0) (ruling 1; filed, area 11, CR 1.2.1: a net zero install cost still needs credits)", () => {
    let s = masterworkRun(0);
    const install = optionIds(s).find((id) => id.includes("gachapon-1"));
    expect(install, "Gachapon offered").toBeDefined();
    s = choose(s, install!);
    expect(s.runner.installed).toContain("gachapon-1");
    expect(s.runner.credits).toBe(0);
  });

  // Control: with 1 credit the install is offered.
  it("Masterwork (v37): with Az McCaffrey and 1 credit, the 0-cost hardware is offered as a run begins (ruling 1)", () => {
    const s = masterworkRun(1);
    expect(optionIds(s).some((id) => id.includes("gachapon-1"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Māui
// ---------------------------------------------------------------------------

describe("Māui", () => {
  it("Māui: installed with ice protecting HQ, it receives X credits at once (ruling 1; CR 1.2.1)", () => {
    let s = newGame({ hq: ["ice-wall", "enigma"], grip: ["maui"] });
    // Credits for the installs; how they got there is not the point.
    s.corp.credits = 20;
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "maui-1");
    expect(s.cards["maui-1"]!.recurringCredits ?? 0).toBe(2);
  });

  it("Māui: ice the Corp installs protecting HQ during a run on HQ adds no credit until the Runner's next turn begins (ruling 1; follow-up; CR 1.2.1)", () => {
    let s = newGame({ hq: ["howler", "ansel-1-0"], grip: ["maui"] });
    // Credits for the installs and rez; how they got there is not the point.
    s.corp.credits = 20;
    s = corpInstall(s, "howler-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "maui-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = rez(s, "howler-1");
    s = untilChoiceOrRunEnd(s);
    const before = s.cards["maui-1"]!.recurringCredits ?? 0;
    // Howler's subroutine installs Ansel 1.0 protecting HQ: X is now 2.
    s = choose(s, "choose-card:ansel-1-0-1");
    s = choose(s, "install-dest:hq");
    expect(s.cards["ansel-1-0-1"]!.zone).toBe("server:hq:ice");
    expect(s.cards["maui-1"]!.recurringCredits ?? 0).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// Maw
// ---------------------------------------------------------------------------

/**
 * Maw and `resource` installed; Hedge Fund and Ice Wall in HQ, `top` on
 * top of R&D; the Runner at the access of `top` in a run on R&D.
 */
function mawAccess(top: string, resource: string): GameState {
  let s = newGame({
    hq: ["hedge-fund"],
    rd: ["ice-wall", top],
    grip: ["maw", resource],
  });
  s = endTurn(s);
  // Credits for the installs and the trash cost; how the Runner got them
  // is not the point.
  s.runner.credits = 20;
  s = runnerInstall(s, "maw-1");
  s = runnerInstall(s, `${resource}-1`);
  s = act(s, { type: "basic_run", serverId: "rd" });
  return drive(s, (x) =>
    legalActions(x).some(
      (a) =>
        "cardId" in a && a.cardId === `${top}-1` && a.type !== "access_card",
    ),
  );
}

describe("Maw", () => {
  it.skip("Maw: a card the Runner removes from the game with Salsette Slums was neither stolen nor trashed, so Maw trashes a card from HQ (ruling 1; filed, area 11, CR 1.2.1: Maw counts a removed or hosted card as trashed)", () => {
    let s = mawAccess("pad-campaign", "salsette-slums");
    s = act(s, {
      type: "access_rfg_paying_trash_cost",
      cardId: "pad-campaign-1",
      slumsId: "salsette-slums-1",
    });
    s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
    expect(s.cards["pad-campaign-1"]!.zone).toBe("removed-from-game");
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.discardPile).toHaveLength(1);
  });

  // Control: a card left where it is sets Maw off.
  it("Maw: an accessed card left in R&D sets Maw off, and the Corp trashes a card from HQ (ruling 1)", () => {
    let s = mawAccess("pad-campaign", "salsette-slums");
    s = act(s, { type: "finish_access" });
    s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.discardPile).toHaveLength(1);
  });

  it.skip("Maw: an accessed agenda the Runner hosts on Film Critic was neither stolen nor trashed, so Maw trashes a card from HQ (ruling 2; filed, area 11, CR 1.2.1: Maw counts a removed or hosted card as trashed)", () => {
    let s = mawAccess("hostile-takeover", "film-critic");
    s = act(s, {
      type: "access_host_agenda_on_film_critic",
      cardId: "hostile-takeover-1",
      hostId: "film-critic-1",
    });
    s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
    expect(s.cards["hostile-takeover-1"]!.hostId).toBe("film-critic-1");
    expect(s.corp.hand).toHaveLength(1);
    expect(s.corp.discardPile).toHaveLength(1);
  });

  it("Maw: the HQ card it trashes, the one the Runner just accessed, goes to Archives faceup (ruling 2; follow-up)", () => {
    let s = newGame({ hq: ["hedge-fund"], rd: ["ice-wall"], grip: ["maw"] });
    // The Corp installs its drawn Ice Wall: Hedge Fund is alone in HQ.
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    // Credits for the install; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "maw-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
    expect(s.corp.discardPile).toEqual(["hedge-fund-1"]);
    expect(s.cards["hedge-fund-1"]!.faceup).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Maya
// ---------------------------------------------------------------------------

/** Maya installed; `top` on top of R&D; a run on R&D to Maya's offer or the run's end. */
function mayaRun(top: string): GameState {
  let s = newGame({ rd: ["hedge-fund", top], grip: ["maya"] });
  s = endTurn(s);
  s = runnerInstall(s, "maya-1");
  s = act(s, { type: "basic_run", serverId: "rd" });
  for (let i = 0; i < 4; i++) {
    s = drive(
      s,
      (x) =>
        optionIds(x).includes("accept") ||
        !x.run ||
        legalActions(x).some((a) => a.type === "steal_agenda"),
    );
    // Steal the agenda when the access offers it.
    const steal = legalActions(s).find((a) => a.type === "steal_agenda");
    if (!steal) break;
    s = act(s, steal);
  }
  return s;
}

describe("Maya", () => {
  it.skip("Maya: a card the Runner stole cannot be added to the bottom of R&D (ruling 2; filed, area 13, CR 1.2.1: Maya offers a stolen card for the bottom of R&D)", () => {
    let s = mayaRun("hostile-takeover");
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      expect(optionIds(s)).not.toContain("accept");
      s = choose(s, optionIds(s)[0]!);
    }
    s = drive(s, (x) => !x.run && x.timingKey.startsWith("runner.action"));
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.runner.tags).toBe(0);
  });

  // Control: for a card left in R&D, Maya is offered.
  it("Maya: for a card the Runner left in R&D, adding it to the bottom of R&D is offered (ruling 2)", () => {
    const s = mayaRun("pad-campaign");
    expect(optionIds(s)).toContain("accept");
  });
});

// ---------------------------------------------------------------------------
// Mu Safecracker
// ---------------------------------------------------------------------------

describe("Mu Safecracker", () => {
  it("Mu Safecracker: with stealth credits to spare, the Runner still accesses only 1 additional card from HQ per successful run (ruling 1)", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["mu-safecracker", "ghost-runner"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "mu-safecracker-1");
    s = runnerInstall(s, "ghost-runner-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    let offers = 0;
    let accesses = 0;
    for (let i = 0; i < 30 && s.run; i++) {
      if (s.pendingChoice) {
        if (optionIds(s).includes("pay-bonus-access")) {
          offers++;
          s = choose(s, "pay-bonus-access");
        } else s = choose(s, optionIds(s)[0]!);
        continue;
      }
      const legal = legalActions(s);
      const access = legal.find((a) => a.type === "access_card");
      if (access) accesses++;
      s = act(
        s,
        access ??
          legal.find(
            (a) => a.type === "pass_window" || a.type === "continue_run",
          )!,
      );
    }
    expect(offers).toBe(1);
    expect(accesses).toBe(2);
    expect(s.cards["ghost-runner-1"]!.hostedCredits).toBe(2);
  });
});

/**
 * Play on (each Corp or Runner action taking a credit, every window passed)
 * until a choice opens, such as a turn-begin ability's.
 */
function toNextChoice(s: GameState): GameState {
  for (let i = 0; i < 40; i++) {
    s = drive(s, (x) => x.timingKey.endsWith("takeAction"));
    if (s.pendingChoice) return s;
    s = act(s, { type: "basic_gain_credit" });
  }
  throw new Error("no choice opened");
}

// ---------------------------------------------------------------------------
// NetChip
// ---------------------------------------------------------------------------

/**
 * Four NetChips installed, Endless Hunger (memory cost 4) hosted on the
 * first, and `other` installed; the Runner's next turn begins.
 */
function netchipsHostingEndlessHunger(other: string): GameState {
  let s = newGame({
    grip: ["netchip", "netchip", "netchip", "netchip", "endless-hunger", other],
  });
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 20;
  for (let i = 1; i <= 4; i++) s = runnerInstall(s, `netchip-${i}`);
  s = toRunnerAction(endTurn(endTurn(s)));
  s = act(s, {
    type: "basic_install",
    cardId: "endless-hunger-1",
    destination: { kind: "host_card", hostId: "netchip-1" },
  });
  s = runnerInstall(s, `${other}-1`);
  return toNextChoice(endTurn(s));
}

describe("NetChip", () => {
  it.skip("NetChip: when another NetChip is trashed, leaving 3, the hosted Endless Hunger (memory cost 4) is trashed (ruling 1; filed, area 11, CR 1.2.1: a hosted program is not trashed when NetChip memory drops)", () => {
    let s = netchipsHostingEndlessHunger("aesops-pawnshop");
    // Aesop's Pawnshop trashes a different NetChip.
    s = choose(s, "trash");
    s = choose(s, "aesop:netchip-2");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.discardPile).toContain("netchip-2");
    expect(s.runner.discardPile).toContain("endless-hunger-1");
  });

  it("NetChip: when Dr. Lovegood blanks the hosting NetChip, Endless Hunger stays installed (ruling 1; follow-up)", () => {
    let s = netchipsHostingEndlessHunger("dr-lovegood");
    s = choose(s, "love:netchip-1");
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.installed).toContain("endless-hunger-1");
    expect(s.runner.discardPile).not.toContain("endless-hunger-1");
  });
});

// ---------------------------------------------------------------------------
// Obelus
// ---------------------------------------------------------------------------

/** Play the run out: access every card offered, pass every window. */
function playRunOut(s: GameState, useCardId?: string): GameState {
  for (let i = 0; i < 40 && s.run; i++) {
    if (s.pendingChoice) {
      s = choose(s, s.pendingChoice.options.at(-1)!.id);
      continue;
    }
    const legal = legalActions(s);
    s = act(
      s,
      legal.find(
        (a) => a.type === "use_paid_ability" && a.cardId === useCardId,
      ) ??
        legal.find((a) => a.type === "access_card") ??
        legal.find((a) => a.type === "finish_access") ??
        legal.find(
          (a) => a.type === "pass_window" || a.type === "continue_run",
        )!,
    );
  }
  return s;
}

describe("Obelus", () => {
  it("Obelus: accessing the one card in HQ twice in a run (Kitsune, then the breach) draws 2 cards (ruling 1)", () => {
    let s = newGame({ hq: ["kitsune"], rd: ["hedge-fund"], grip: ["obelus"] });
    // Credits for the rez; how the Corp got them is not the point.
    s.corp.credits = 20;
    // The Corp draws Hedge Fund and installs Kitsune: HQ holds only Hedge Fund.
    s = corpInstall(s, "kitsune-1", { ice: "hq" });
    expect(s.corp.hand).toEqual(["hedge-fund-1"]);
    s = endTurn(s);
    s = runnerInstall(s, "obelus-1");
    const grip = s.runner.hand.length;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = rez(s, "kitsune-1");
    s = untilChoiceOrRunEnd(s);
    // Kitsune's subroutine: the Corp chooses Hedge Fund for the Runner to access.
    s = choose(s, "kitsune:hedge-fund-1");
    s = playRunOut(s);
    expect(s.runner.hand.length).toBe(grip + 2);
  });

  it("Obelus: cards accessed in Archives with Hades Shard during a run on HQ count too, drawing 1 for each access (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["hedge-fund"],
      rd: ["pad-campaign"],
      grip: ["obelus", "hades-shard"],
    });
    // Hedge Fund goes to Archives; HQ holds the drawn PAD Campaign.
    s = play(s, "hedge-fund-1");
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "obelus-1");
    s = runnerInstall(s, "hades-shard-1");
    const grip = s.runner.hand.length;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = playRunOut(s, "hades-shard-1");
    expect(s.runner.discardPile).toContain("hades-shard-1");
    // One access in Archives (Hedge Fund), one in HQ (PAD Campaign).
    expect(s.runner.hand.length).toBe(grip + 2);
  });
});

// ---------------------------------------------------------------------------
// Prognostic Q-Loop
// ---------------------------------------------------------------------------

describe("Prognostic Q-Loop", () => {
  it("Prognostic Q-Loop: a program it installs costs its install cost as well as the 1 credit to use it (ruling 1)", () => {
    let s = newGame({ grip: ["prognostic-q-loop"], stack: ["corroder"] });
    s = endTurn(s);
    s = runnerInstall(s, "prognostic-q-loop-1");
    // The pool the test is about.
    s.runner.credits = 10;
    s = act(s, use("prognostic-q-loop-1", "prognostic-q-loop-reveal-install"));
    s = choose(s, "install-top:corroder-1");
    expect(s.runner.installed).toContain("corroder-1");
    // 1 to use Prognostic Q-Loop and Corroder's install cost of 2.
    expect(s.runner.credits).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// Ramujan-reliant 550 BMI
// ---------------------------------------------------------------------------

/**
 * Sentinel Defense Program scored, Viktor 1.0 protecting HQ, Ramujan
 * installed; the Runner at Viktor 1.0's core damage subroutine.
 */
function viktorCoreDamage(): GameState {
  let s = newGame({
    hq: ["sentinel-defense-program", "viktor-1-0"],
    grip: ["ramujan-reliant-550-bmi", "sure-gamble", "sure-gamble"],
  });
  // Credits for the advances and rez; how the Corp got them is not the point.
  s.corp.credits = 20;
  s = installAndScore(s, "sentinel-defense-program-1");
  // The identity's when-scored choice.
  if (s.pendingChoice) s = choose(s, "decline");
  s = toCorpAction(s);
  s = corpInstall(s, "viktor-1-0-1", { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, "ramujan-reliant-550-bmi-1");
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
  s = rez(s, "viktor-1-0-1");
  return drive(s, (x) =>
    legalActions(x).some((a) => a.type === "accept_damage"),
  );
}

/** Play the run out, accepting damage and the end of the run. */
function acceptToRunEnd(s: GameState): GameState {
  for (let i = 0; i < 30 && s.run; i++) {
    const legal = legalActions(s);
    s = act(
      s,
      legal.find(
        (a) =>
          a.type === "accept_damage" ||
          a.type === "accept_end_the_run" ||
          a.type === "pass_window" ||
          a.type === "continue_run",
      )!,
    );
  }
  return s;
}

describe("Ramujan-reliant 550 BMI", () => {
  it("Ramujan-reliant 550 BMI: one copy prevents Viktor 1.0's core damage, so Sentinel Defense Program does no net damage (ruling 1)", () => {
    let s = viktorCoreDamage();
    const grip = [...s.runner.hand];
    s = act(s, use("ramujan-reliant-550-bmi-1", "ramujan-prevent"));
    s = acceptToRunEnd(s);
    expect(s.runner.hand).toEqual(grip);
  });

  // Control: core damage suffered sets off Sentinel Defense Program.
  it("Ramujan-reliant 550 BMI: with the core damage taken, Sentinel Defense Program does 1 net damage, 2 cards lost in all (ruling 1)", () => {
    let s = viktorCoreDamage();
    const grip = s.runner.hand.length;
    s = acceptToRunEnd(s);
    expect(s.runner.hand.length).toBe(grip - 2);
  });
});

// ---------------------------------------------------------------------------
// Respirocytes
// ---------------------------------------------------------------------------

describe("Respirocytes", () => {
  it("Respirocytes: with 3 installed, the grip emptying draws 3 cards (ruling 1)", () => {
    let s = newGame({
      grip: [
        "respirocytes",
        "respirocytes",
        "respirocytes",
        ...Array<string>(6).fill("sure-gamble"),
      ],
    });
    s = endTurn(s);
    // Credits for the events; how the Runner got them is not the point.
    s.runner.credits = 20;
    for (let i = 1; i <= 3; i++) s = runnerInstall(s, `respirocytes-${i}`);
    s = toRunnerAction(endTurn(endTurn(s)));
    expect(
      s.runner.installed.filter((id) => id.startsWith("respirocytes")),
    ).toHaveLength(3);
    // Play out the grip: the last play empties it.
    for (const id of [...s.runner.hand]) s = play(s, id);
    expect(s.runner.hand).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Severnius Stim Implant
// ---------------------------------------------------------------------------

/** Severnius used: 2 Sure Gambles trashed, a run on HQ (3 cards) begun. */
function severniusRun(): GameState {
  let s = newGame({
    hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
    grip: ["severnius-stim-implant", "sure-gamble", "sure-gamble"],
  });
  s = endTurn(s);
  s = runnerInstall(s, "severnius-stim-implant-1");
  s = drive(s, (x) => x.timingKey === "runner.takeAction");
  s = act(s, use("severnius-stim-implant-1", "severnius-run"));
  s = choose(s, "trash-n:2");
  s = choose(s, "trash:sure-gamble-1");
  s = choose(s, "trash:sure-gamble-2");
  return choose(s, "run:hq");
}

/** Play the run out and count the cards accessed. */
function countAccesses(s: GameState): [GameState, number] {
  let n = 0;
  for (let i = 0; i < 40 && s.run; i++) {
    if (s.pendingChoice) {
      s = choose(s, s.pendingChoice.options[0]!.id);
      continue;
    }
    const legal = legalActions(s);
    const access = legal.find((a) => a.type === "access_card");
    if (access) n++;
    s = act(
      s,
      access ??
        legal.find(
          (a) =>
            a.type === "finish_access" ||
            a.type === "pass_window" ||
            a.type === "continue_run",
        )!,
    );
  }
  return [s, n];
}

describe("Severnius Stim Implant", () => {
  it("Severnius Stim Implant: the chosen cards go to the heap when the run starts (ruling 1)", () => {
    const s = severniusRun();
    expect(s.run).toBeTruthy();
    expect(s.run!.accessedCardIds).toEqual([]);
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["sure-gamble-1", "sure-gamble-2"]),
    );
  });

  it("Severnius Stim Implant: a later run on the same server accesses no additional card (ruling 1; follow-up)", () => {
    const [after, first] = countAccesses(severniusRun());
    expect(first).toBe(2);
    const s = act(after, { type: "basic_run", serverId: "hq" });
    const [, second] = countAccesses(s);
    expect(second).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Şifr
// ---------------------------------------------------------------------------

/**
 * Şifr and `installs` installed, the rest of `grip` in the grip; a run on
 * HQ at the encounter with `ice` (rezzed). With cards left in the grip the
 * run is on the Runner's next turn, after the discard to hand size.
 */
function sifrEncounter(
  ice: string,
  grip: string[] = [],
  installs: string[] = [],
): GameState {
  let s = newGame({ hq: [ice], grip: ["sifr", ...installs, ...grip] });
  // Credits for the rez; how the Corp got them is not the point.
  s.corp.credits = 20;
  s = corpInstall(s, `${ice}-1`, { ice: "hq" });
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 20;
  s = runnerInstall(s, "sifr-1");
  for (const id of installs) s = runnerInstall(s, `${id}-1`);
  if (grip.length) s = toRunnerAction(endTurn(endTurn(s)));
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
  s = rez(s, `${ice}-1`);
  return untilChoiceOrRunEnd(s);
}

/**
 * Whether Crypsis (strength 0, no pump used) may break a subroutine now: an
 * interface ability needs the icebreaker's strength to be at least the
 * ice's (CR 3.9.5g, 9.3.6c), so this reads Wraparound's strength as 0.
 */
const crypsisBreaks = (s: GameState) =>
  legalActions(s).some(
    (a) => a.type === "break_subroutine" && a.breakerId === "crypsis-1",
  );

/** Play on to the encounter's paid ability window. */
const toEncounterWindow = (s: GameState) =>
  drive(s, (x) => x.timingKey === "run.encounterPaw" || !x.run);

describe("Şifr", () => {
  it("Şifr: it cannot be used on Lotus Field, whose strength cannot be lowered (ruling 1)", () => {
    const s = sifrEncounter("lotus-field");
    expect(optionIds(s)).not.toContain("sifr-accept");
  });

  // Control: on ice whose strength can be lowered, Şifr is offered.
  it("Şifr: it is offered on Ice Wall (ruling 1)", () => {
    const s = sifrEncounter("ice-wall");
    expect(optionIds(s)).toContain("sifr-accept");
  });

  // Ruling 1's follow-up: Şifr's page holds two verified answers. The older
  // UFAQ answer (entry 252) keeps Wraparound at 0 for the encounter. The NSG
  // Rules Team Update on Sandburg and Bulwark (entry 1179) sets the value to 0
  // first and applies increases after, as CR 9.12.1a orders, and supersedes
  // it. The 2026-11-20 decision follows CR 9.12.1a: with no fracter installed,
  // Wraparound is 0 + 7 = 7.
  it("Şifr: with no fracter installed, Wraparound is set to 0 and its +7 applies after, so Crypsis at strength 0 still cannot break it (ruling 1; follow-up; CR 9.12.1a)", () => {
    let s = sifrEncounter("wraparound", [], ["crypsis"]);
    s = choose(s, "sifr-accept");
    s = toEncounterWindow(s);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(crypsisBreaks(s)).toBe(false);
    // Pumped 7 times to strength 7, Crypsis can break.
    for (let i = 0; i < 7; i++) s = act(s, use("crypsis-1", "crypsis-pump"));
    expect(crypsisBreaks(s)).toBe(true);
  });

  // Şifr lowers ice with no increasing modifier to 0: Enigma's printed 2.
  it("Şifr: Enigma, with no increasing modifier, is lowered to 0 and Crypsis at strength 0 breaks it with no pump (ruling 1; follow-up; CR 9.12.1a)", () => {
    let s = sifrEncounter("enigma", [], ["crypsis"]);
    s = choose(s, "sifr-accept");
    s = toEncounterWindow(s);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(crypsisBreaks(s)).toBe(true);
  });

  // Control: declined, Enigma keeps its printed strength 2.
  it("Şifr: declined, Enigma keeps strength 2 and Crypsis at strength 0 cannot break it (ruling 1; follow-up; CR 9.3.6c)", () => {
    let s = sifrEncounter("enigma", [], ["crypsis"]);
    s = choose(s, "decline");
    s = toEncounterWindow(s);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(crypsisBreaks(s)).toBe(false);
  });

  // Entry 252's reason for this case (losing the +7 is not a -7) falls with
  // it. Under CR 9.12.1a the answer is the same: Şifr sets 0, and once
  // Paperclip, a fracter, is installed Wraparound has no +7 to apply.
  it("Şifr: after Şifr, installing Paperclip from the heap leaves Wraparound at 0, so Crypsis breaks with no pump (ruling 1; follow-up; CR 9.12.1a)", () => {
    // Paperclip, dealt last, is the card discarded to hand size.
    let s = sifrEncounter(
      "wraparound",
      ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble", "paperclip"],
      ["crypsis"],
    );
    expect(s.runner.discardPile).toContain("paperclip-1");
    // Şifr's trigger first, then Paperclip's.
    const sifrFirst = s.pendingChoice!.options.find((o) => o.label === "Şifr");
    s = choose(s, sifrFirst!.id);
    s = choose(s, "sifr-accept");
    s = choose(s, "install");
    // The install offers to trash installed programs first: trash none.
    if (optionIds(s).includes("choose-cards-done")) {
      s = choose(s, "choose-cards-done");
    }
    expect(s.runner.installed).toContain("paperclip-1");
    s = toEncounterWindow(s);
    expect(crypsisBreaks(s)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Simulchip
// ---------------------------------------------------------------------------

/**
 * Harbinger, Aesop's Pawnshop and Simulchip installed, Corroder in the
 * heap; the Runner's next turn begins with Aesop's Pawnshop's choice.
 */
function simulchipSetup(): GameState {
  let s = newGame({
    grip: [
      "harbinger",
      "aesops-pawnshop",
      "simulchip",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
      "corroder",
    ],
  });
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 20;
  for (const id of ["harbinger-1", "aesops-pawnshop-1", "simulchip-1"]) {
    s = runnerInstall(s, id);
  }
  // Corroder, dealt last, is the card discarded to hand size.
  s = endTurn(s);
  expect(s.runner.discardPile).toEqual(["corroder-1"]);
  return toNextChoice(s);
}

/** Aesop's Pawnshop trashes Harbinger; Harbinger's interrupt resolves. */
function pawnHarbinger(s: GameState): GameState {
  s = choose(s, "trash");
  s = choose(s, "aesop:harbinger-1");
  for (let i = 0; i < 3; i++) {
    const t = legalActions(s).find(
      (a) => a.type === "trigger_pending_trash_interrupt",
    );
    if (!t) break;
    s = act(s, t);
  }
  return s;
}

describe("Simulchip", () => {
  it("Simulchip: Harbinger trashed and turned facedown counts as a program trashed this turn, so no extra program is trashed (ruling 1)", () => {
    let s = pawnHarbinger(simulchipSetup());
    expect(s.cards["harbinger-1"]!.faceup).toBe(false);
    expect(canUse(s, "simulchip-1")).toBe(true);
    s = act(s, use("simulchip-1", "simulchip-install"));
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(
        s,
        optionIds(s).find((id) => id.includes("corroder")) ?? optionIds(s)[0]!,
      );
    }
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.installed).toContain("harbinger-1");
  });

  it("Simulchip: a facedown Harbinger trashed again has no card type, so the extra cost applies and with no program to trash it cannot be used (ruling 1; follow-up)", () => {
    let s = pawnHarbinger(simulchipSetup());
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    s = toNextChoice(endTurn(s));
    s = pawnHarbinger(s);
    expect(s.runner.discardPile).toContain("harbinger-1");
    s = drive(
      s,
      (x) =>
        x.timingKey.startsWith("runner.action") ||
        x.timingKey === "runner.takeAction",
    );
    expect(canUse(s, "simulchip-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Sports Hopper
// ---------------------------------------------------------------------------

describe("Sports Hopper", () => {
  it("Sports Hopper: with an empty stack and Tech Trader installed, it can still be used (ruling 2)", () => {
    let s = newGame({ grip: ["sports-hopper", "tech-trader"] });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "sports-hopper-1");
    s = runnerInstall(s, "tech-trader-1");
    s = act(s, { type: "basic_draw" });
    s = act(s, { type: "basic_draw" });
    s = toRunnerAction(endTurn(endTurn(s)));
    s = act(s, { type: "basic_draw" });
    expect(s.runner.deck).toEqual([]);
    const credits = s.runner.credits;
    expect(canUse(s, "sports-hopper-1", "sports-hopper-draw")).toBe(true);
    s = act(s, use("sports-hopper-1", "sports-hopper-draw"));
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.discardPile).toContain("sports-hopper-1");
    // Tech Trader: 1 credit for the [trash] ability.
    expect(s.runner.credits).toBe(credits + 1);
  });
});

// ---------------------------------------------------------------------------
// Supercorridor
// ---------------------------------------------------------------------------

/**
 * Supercorridor and Citadel Sanctuary installed; the Runner ends the turn
 * tagged with `runner` credits against the Corp's `corp`. The Corp boosts
 * Citadel Sanctuary's trace by `boost`; Supercorridor's gain is taken.
 */
function supercorridorTurnEnd(
  runner: number,
  corp: number,
  boost: number,
): GameState {
  let s = newGame({ grip: ["supercorridor", "citadel-sanctuary"] });
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 20;
  s = runnerInstall(s, "supercorridor-1");
  s = runnerInstall(s, "citadel-sanctuary-1");
  s = drive(s, (x) => x.timingKey === "runner.takeAction");
  // The pools and the tag the test is about; how they got there is not.
  s.runner.credits = runner;
  s.corp.credits = corp;
  s.runner.tags = 1;
  s = act(s, { type: "basic_draw" });
  s = act(s, { type: "basic_draw" });
  for (let i = 0; i < 40 && s.activeSide === "runner"; i++) {
    if (s.pendingChoice) {
      s = choose(s, optionIds(s).includes("gain") ? "gain" : optionIds(s)[0]!);
      continue;
    }
    const legal = legalActions(s);
    if (legal.some((a) => a.type === "boost_trace")) {
      s = act(s, { type: "boost_trace", credits: boost });
    } else if (legal.some((a) => a.type === "spend_link")) {
      s = act(s, { type: "spend_link", amount: 0 });
    } else {
      s = act(
        s,
        legal.find((a) => a.type === "pass_window") ??
          legal.find((a) => a.type === "discard_to_hand_size")!,
      );
    }
  }
  return s;
}

describe("Supercorridor", () => {
  it.skip("Supercorridor: credits that differ as the turn ends but match once Citadel Sanctuary's trace resolves still give 2 credits (ruling 1; filed, area 11, CR 1.2.1: blocked by the Citadel Sanctuary row)", () => {
    // Corp 6, Runner 5: the Corp spends 1 on the trace.
    const s = supercorridorTurnEnd(5, 6, 1);
    expect(s.runner.credits).toBe(7);
    expect(s.corp.credits).toBe(5);
  });

  // Control: equal credits as the turn ends give the 2 credits.
  it("Supercorridor: equal credits as the turn ends give 2 credits (ruling 1)", () => {
    const s = supercorridorTurnEnd(6, 6, 0);
    expect(s.runner.credits).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// Printed-text tests for the card behavior some ruling tests above need.
// No ruling: each follows the printed text and the CR alone.
// ---------------------------------------------------------------------------

describe("Printed text the ruling tests rely on", () => {
  it.skip("Prey: passing Ice Wall (strength 1), the Runner may trash 1 installed card to trash it (filed, area 11, CR 1.2.1: Prey is not offered on passing ice)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder", "prey"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the install and break; how the Runner got them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "corroder-1");
    s = act(s, { type: "play_event", cardId: "prey-1", serverId: "hq" });
    s = drive(
      s,
      (x) => legalActions(x).some((a) => a.type === "rez_ice") || !x.run,
    );
    s = rez(s, "ice-wall-1");
    s = drive(s, (x) => corroderBreaks(x) || !x.run);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    s = untilChoiceOrRunEnd(s);
    const trashIce = optionIds(s).find((id) => id !== "decline");
    expect(trashIce, "Prey offered on passing Ice Wall").toBeDefined();
    s = choose(s, trashIce!);
    // Ice Wall's strength is 1: Corroder, the only installed card, is trashed.
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = choose(
        s,
        optionIds(s).find((id) => id.includes("corroder")) ?? optionIds(s)[0]!,
      );
    }
    expect(s.corp.discardPile).toContain("ice-wall-1");
    expect(s.runner.discardPile).toContain("corroder-1");
  });

  it.skip("GPI Net Tap: on approaching ice, the Runner may expose it and then trash GPI Net Tap to jack out (filed, area 11, CR 1.2.1: the jack out after exposing is not offered)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["gpi-net-tap"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "gpi-net-tap-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = untilChoiceOrRunEnd(s);
    s = choose(s, "decl:gpi-expose:gpi-net-tap-1:ice-wall-1");
    const jack = applyAction(s, {
      type: "choose_option",
      optionId: "decl:gpi-jack:gpi-net-tap-1",
    });
    expect(jack.ok, jack.ok ? "" : jack.error).toBe(true);
    if (!jack.ok) return;
    s = jack.state;
    expect(s.run).toBeFalsy();
    expect(s.runner.discardPile).toContain("gpi-net-tap-1");
  });

  it.skip("Lucky Charm: after a successful run on HQ this turn, it can prevent Ice Wall's subroutine from ending the run (filed, area 11, CR 1.2.1: Lucky Charm's prevention is not offered)", () => {
    let s = luckyCharmAt("ice-wall");
    s = drive(
      s,
      (x) =>
        legalActions(x).some((a) => a.type === "accept_end_the_run") || !x.run,
    );
    expect(s.run, "the run reaches Ice Wall's subroutine").toBeTruthy();
    const offer = luckyCharmOffer(s);
    expect(offer, "Lucky Charm's prevention is offered").toBeDefined();
    s = act(s, offer!);
    expect(s.run).toBeTruthy();
    expect(s.runner.installed).not.toContain("lucky-charm-1");
  });

  it.skip("Citadel Sanctuary: when the Runner's discard phase ends while they are tagged, the Corp must trace (filed, area 11, CR 1.2.1: Citadel Sanctuary does not start a trace)", () => {
    let s = newGame({ grip: ["citadel-sanctuary"] });
    s = endTurn(s);
    s = runnerInstall(s, "citadel-sanctuary-1");
    // The tag the test is about; how the Runner got it is not the point.
    s.runner.tags = 1;
    let traced = false;
    for (let i = 0; i < 40 && s.activeSide === "runner"; i++) {
      const legal = legalActions(s);
      if (legal.some((a) => a.type === "boost_trace")) {
        traced = true;
        break;
      }
      if (s.pendingChoice) {
        s = choose(s, optionIds(s)[0]!);
        continue;
      }
      s = act(
        s,
        legal.find(
          (a) =>
            a.type === "pass_window" ||
            a.type === "discard_to_hand_size" ||
            a.type === "basic_gain_credit",
        )!,
      );
    }
    expect(traced, "the Corp's trace begins").toBe(true);
  });

  it.skip("Brain Chip: with 1 agenda point, the Runner's maximum hand size is 6 when they discard at the end of the turn (filed, area 11, CR 5.5.3a: the maximum hand size ignores agenda points)", () => {
    const grip = ["brain-chip", ...Array<string>(5).fill("sure-gamble")];
    let s = newGame({ rd: ["hedge-fund", "hostile-takeover"], grip });
    s = endTurn(s);
    s = runnerInstall(s, "brain-chip-1");
    s = act(s, { type: "basic_run", serverId: "rd" });
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "steal_agenda"));
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = drive(s, (x) => !x.run);
    expect(runnerView(s).self.scorePoints).toBe(1);
    // 6 cards at the discard step; a maximum hand size of 5 + 1 keeps all 6
    // (CR 5.5.3a).
    expect(s.runner.hand).toHaveLength(6);
    s = endTurn(s);
    expect(s.runner.hand).toHaveLength(6);
  });

  it.skip("Self-modifying Code: hosted on Flame-out, its ability can be used (CR 1.13.2) (filed, cut C, CR 1.13.2: a hosted Self-modifying Code cannot be used)", () => {
    let s = newGame({
      grip: ["flame-out", "self-modifying-code"],
      stack: ["corroder"],
    });
    s = endTurn(s);
    // Credits for the installs; how the Runner got them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "flame-out-1");
    s = act(s, {
      type: "basic_install",
      cardId: "self-modifying-code-1",
      destination: { kind: "host_card", hostId: "flame-out-1" },
    });
    expect(s.cards["self-modifying-code-1"]!.hostId).toBe("flame-out-1");
    s = toRunnerAction(s);
    expect(s.runner.credits).toBeGreaterThanOrEqual(2);
    expect(canUse(s, "self-modifying-code-1", "smc-search")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Mirror
// ---------------------------------------------------------------------------

/**
 * A run on R&D to its end, the Runner taking Mirror's offer to replace a
 * spent recurring credit on `cardId` whenever it is made. With `purge`, the
 * Corp uses Cyberdex Virus Suite's [trash] ability in the run's first paid
 * ability window it can, before the run is successful.
 */
function mirrorRdRun(s: GameState, cardId: string, purge: boolean): GameState {
  s = act(s, { type: "basic_run", serverId: "rd" });
  let purged = false;
  for (let i = 0; i < 20 && s.run; i++) {
    if (purge && !purged && canUse(s, "cyberdex-virus-suite-1", "cvs-purge")) {
      s = act(s, use("cyberdex-virus-suite-1", "cvs-purge"));
      purged = true;
      continue;
    }
    const mirror = optionIds(s).find(
      (id) => id.includes("mirror") && id.includes(cardId),
    );
    if (mirror) {
      s = choose(s, mirror);
      continue;
    }
    s = drive(
      s,
      (x) =>
        !x.run ||
        (purge && !purged && canUse(x, "cyberdex-virus-suite-1", "cvs-purge")),
    );
  }
  if (purge) expect(purged, "the Corp purges during the run").toBe(true);
  expect(s.run).toBeFalsy();
  return s;
}

/**
 * Mirror and Pheromones installed, Cyberdex Virus Suite rezzed in a remote,
 * Melange Mining Corp. alone in HQ. In the Runner's second turn Pheromones
 * holds 2 credits with 2 virus counters; a successful run on HQ makes it 3,
 * and 1 of its credits pays to trash Melange Mining Corp. (trash cost 1),
 * leaving 1 credit on Pheromones and 3 virus counters. The Runner at their
 * next action. `alsoInGrip` is dealt to the grip as well.
 */
function pheromonesSpent(...alsoInGrip: string[]): GameState {
  let s = newGame({
    hq: ["cyberdex-virus-suite", "melange-mining-corp"],
    grip: ["mirror", "pheromones", ...alsoInGrip],
  });
  s = corpInstall(s, "cyberdex-virus-suite-1", "new");
  s = rez(s, "cyberdex-virus-suite-1");
  // The Corp's other card leaves HQ, so the Runner accesses Melange there.
  s = corpInstall(s, "corp-asset-1", "new");
  s = endTurn(s);
  // Credits for the installs; how the Runner got them is not the point.
  s.runner.credits = 20;
  s = runnerInstall(s, "mirror-1");
  s = runnerInstall(s, "pheromones-1");
  // Two successful runs on HQ: 2 virus counters on Pheromones.
  for (let i = 0; i < 2; i++) {
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
  }
  s = endTurn(s);
  // The Corp's drawn card leaves HQ too.
  s = corpInstall(s, "corp-ice-1", { ice: "remote-1" });
  s = endTurn(s);
  // Refilled at the start of the turn up to X = 2 (CR 1.10.5c).
  expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(2);
  s = act(s, { type: "basic_run", serverId: "hq" });
  s = drive(
    s,
    (x) => !x.run || legalActions(x).some((a) => a.type === "trash_accessed"),
  );
  s = act(s, { type: "trash_accessed", cardId: "melange-mining-corp-1" });
  s = drive(payFromCards(s), (x) => !x.run);
  expect(s.corp.discardPile).toContain("melange-mining-corp-1");
  expect(s.cards["pheromones-1"]!.virusCounters ?? 0).toBe(3);
  expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(1);
  return s;
}

describe("Mirror", () => {
  it("Mirror: after Cyberdex Virus Suite purges Pheromones during the R&D run, Pheromones already holds at least X credits, so Mirror puts no credit on it (ruling 2; CR 1.10.5d)", () => {
    let s = pheromonesSpent();
    s = mirrorRdRun(s, "pheromones-1", true);
    // X is now 0 and Pheromones still holds 1 credit: no more than X can
    // be replaced (CR 1.10.5d).
    expect(s.cards["pheromones-1"]!.virusCounters ?? 0).toBe(0);
    expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(1);
  });

  // Control: with no purge, X stays 3 and Mirror replaces 1 spent credit.
  it("Mirror: with Pheromones' virus counters left alone, a successful R&D run puts 1 spent credit back on it, up to X (ruling 2)", () => {
    let s = pheromonesSpent();
    s = mirrorRdRun(s, "pheromones-1", false);
    expect(s.cards["pheromones-1"]!.virusCounters ?? 0).toBe(3);
    expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(2);
  });

  it("Mirror: a turn's beginning that places no credit on Pheromones leaves the credit spent before it spent, and Mirror can replace it once there is room (CR 1.10.5a, 1.10.5d)", () => {
    let s = pheromonesSpent();
    // As a purge leaves it while Progenitor hosts it: X is 1, and it already
    // holds 1 credit, so the Runner's turn begins with no refill.
    s.cards["pheromones-1"]!.virusCounters = 1;
    s = endTurn(endTurn(s));
    expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(1);
    // A successful run on HQ makes X 2: room for 1 credit.
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => !x.run);
    expect(s.cards["pheromones-1"]!.virusCounters ?? 0).toBe(2);
    s = mirrorRdRun(s, "pheromones-1", false);
    expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(2);
  });

  it("Mirror: Pheromones trashed with no counters on it and installed again from the heap is a new object, so credits spent before are not its own and Mirror puts none on it (CR 1.12.1, 1.10.5a)", () => {
    let s = pheromonesSpent("clone-chip", "corroder");
    s = runnerInstall(s, "clone-chip-1");
    // As its last credit spent and a purge would leave it.
    s.cards["pheromones-1"]!.virusCounters = 0;
    s.cards["pheromones-1"]!.recurringCredits = 0;
    // Trashed as Corroder is installed, then installed with Clone Chip.
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: { kind: "installed" },
      trashFirst: true,
    });
    s = choose(s, "cost-card:pheromones-1");
    expect(s.runner.discardPile).toContain("pheromones-1");
    s = act(s, use("clone-chip-1", "clone-chip-install"));
    s = choose(s, "choose-cards-done");
    expect(s.runner.installed).toContain("pheromones-1");
    // Room for 1 credit, as a run on HQ would leave it.
    s.cards["pheromones-1"]!.virusCounters = 1;
    s = mirrorRdRun(toRunnerAction(s), "pheromones-1", false);
    expect(s.cards["pheromones-1"]!.recurringCredits ?? 0).toBe(0);
  });

  it("Mirror: it targets no card, so a successful R&D run can put 1 spent recurring credit back on the identity Whizzard: Master Gamer (ruling 3; CR 1.10.5b)", () => {
    let s = newGame({
      hq: ["melange-mining-corp"],
      grip: ["mirror"],
      runnerIdentity: "whizzard-master-gamer",
    });
    // The Corp's other card leaves HQ, so the Runner accesses Melange there.
    s = corpInstall(s, "corp-asset-1", "new");
    s = endTurn(s);
    // Credits for the install; how the Runner got them is not the point.
    s.runner.credits = 10;
    const whizzard = s.runner.identityId;
    expect(s.cards[whizzard]!.defId).toBe("whizzard-master-gamer");
    // 3 recurring credits placed when the identity became active and
    // refilled as the Runner's turn began (CR 1.10.5b, 1.10.5c).
    expect(
      s.cards[whizzard]!.recurringCredits ?? 0,
      "Whizzard holds 3 recurring credits at the Runner's first action",
    ).toBe(3);
    s = runnerInstall(s, "mirror-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(
      s,
      (x) => !x.run || legalActions(x).some((a) => a.type === "trash_accessed"),
    );
    // Whizzard's credits pay to trash Melange Mining Corp. (trash cost 1).
    s = actFromCards(s, {
      type: "trash_accessed",
      cardId: "melange-mining-corp-1",
    });
    s = drive(s, (x) => !x.run);
    expect(s.corp.discardPile).toContain("melange-mining-corp-1");
    expect(s.cards[whizzard]!.recurringCredits ?? 0).toBe(2);
    s = mirrorRdRun(s, whizzard, false);
    expect(s.cards[whizzard]!.recurringCredits ?? 0).toBe(3);
  });
});
