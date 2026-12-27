/**
 * What the credits on a card may pay for (CR 1.10.4b), and when recurring
 * credits are placed on it (CR 1.10.5), card by card: Mumba Temple,
 * Omni-drive, Ele "Smoke" Scovak, Dedicated Technician Team, The Root and
 * Sahasrara. Also when Shackleton Grid's damage comes (CR 1.16.3, 9.1.6b).
 *
 * Every position is played with the game builder (tests/helpers/game.ts). Set
 * directly: a credit pool, since how it got there is not what these tests are
 * about.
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
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  payWith,
  play,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  coversKind,
  expectStateDelta,
  snapshot,
} from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The credits on a card, recurring or not. */
const creditsOn = (s: GameState, cardId: string) =>
  (s.cards[cardId]!.recurringCredits ?? 0) +
  (s.cards[cardId]!.hostedCredits ?? 0);

/** The action is not offered, and the engine refuses it. */
function expectIllegal(s: GameState, action: Action): void {
  expect(legalActions(s)).not.toContainEqual(action);
  expect(applyAction(s, action).ok, "the engine accepts the action").toBe(
    false,
  );
}

const breakIceWall: Action = {
  type: "break_subroutine",
  breakerId: "corroder-1",
  subIndex: 0,
};

/** From the Runner's turn, run R&D and encounter Ice Wall, rezzed on approach. */
const encounterIceWall = (s: GameState) =>
  startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });

describe("Mumba Temple, derezzed by Divert Power and rezzed again (CR 1.10.5a, 1.10.5b, 1.10.5d)", () => {
  const MUMBA = "mumba-temple-1";

  const mumbaRezzed = () =>
    rez(
      corpInstall(
        newGame({ hq: ["mumba-temple", "divert-power"] }),
        MUMBA,
        "new",
      ),
      MUMBA,
    );

  /** Divert Power derezzes Mumba Temple and rezzes nothing; the Corp then rezzes it for 1. */
  function rezzedAgain(): GameState {
    let s = play(mumbaRezzed(), "divert-power-1");
    for (const optionId of [
      `derez-any:${MUMBA}`,
      "done-derez-any",
      "decline-rez-discount",
    ]) {
      s = act(s, { type: "choose_option", optionId });
    }
    expect(s.cards[MUMBA]!.rezzed).toBe(false);
    expect(creditsOn(s, MUMBA), "the credits stay on it").toBe(2);
    s = rez(s, MUMBA);
    expect(s.cards[MUMBA]!.rezzed).toBe(true);
    return s;
  }

  it("rezzing it again places 2 more credits beside the 2 left on it, so it holds 4 (CR 1.10.5a, 1.10.5b)", () => {
    expect(creditsOn(rezzedAgain(), MUMBA)).toBe(4);
  });

  it("it still holds 4 as the Corp's next turn begins, since the refill only fills it up to 2 (CR 1.10.5d)", () => {
    expect(creditsOn(toCorpAction(endTurn(rezzedAgain())), MUMBA)).toBe(4);
  });

  it("control: rezzed once, it holds 2, and still 2 as the Corp's next turn begins (CR 1.10.5b, 1.10.5d)", () => {
    const s = mumbaRezzed();
    expect(creditsOn(s, MUMBA)).toBe(2);
    expect(creditsOn(toCorpAction(endTurn(s)), MUMBA)).toBe(2);
  });
});

describe("Omni-drive's credit pays only for using the program it hosts (CR 1.10.4b)", () => {
  const OMNI = "omni-drive-1";

  /** The Runner encounters Ice Wall with an empty pool, 1 on Omni-drive, and Corroder on it or not. */
  function withCorroder(hosted: boolean): GameState {
    let s = newGame({ hq: ["ice-wall"], grip: ["omni-drive", "corroder"] });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = runnerInstall(s, OMNI);
    s = act(s, {
      type: "basic_install",
      cardId: "corroder-1",
      destination: hosted
        ? { kind: "host_card", hostId: OMNI }
        : { kind: "installed" },
    });
    s = encounterIceWall(s);
    // Their 5 starting credits paid for the two installs.
    expect(s.runner.credits).toBe(0);
    expect(creditsOn(s, OMNI)).toBe(1);
    return s;
  }

  it("with an empty pool, Corroder installed elsewhere cannot break a subroutine with Omni-drive's credit (CR 1.10.4b, 1.16.1)", () => {
    expectIllegal(withCorroder(false), breakIceWall);
  });

  it("with an empty pool, breaking a subroutine with Corroder hosted on Omni-drive is offered to the Runner (CR 1.10.4b)", () => {
    expect(legalActions(withCorroder(true))).toContainEqual(breakIceWall);
  });

  it("control: with an empty pool, Corroder hosted on Omni-drive breaks a subroutine with its credit (CR 1.10.4b)", () => {
    const r = applyAction(withCorroder(true), breakIceWall);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.pendingChoice).toBeNull();
    expect(creditsOn(r.state, OMNI)).toBe(0);
    expect(r.state.runner.credits).toBe(0);
  });
});

const SMC: Action = {
  type: "use_paid_ability",
  cardId: "self-modifying-code-1",
  abilityId: "smc-search",
};

describe('Ele "Smoke" Scovak: a recurring credit for using icebreakers (CR 1.10.5a, 1.10.4b)', () => {
  const SMOKE_DEF = "ele-smoke-scovak-cynosure-of-the-net";

  /** The Runner's first turn as Smoke, against an unrezzed Ice Wall protecting R&D. */
  function firstTurn(): { s: GameState; smoke: string } {
    let s = newGame({
      runnerIdentity: SMOKE_DEF,
      hq: ["ice-wall"],
      grip: ["corroder", "self-modifying-code"],
      stack: ["magnum-opus"],
    });
    const smoke = s.runner.identityId;
    expect(s.cards[smoke]!.defId).toBe(SMOKE_DEF);
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    return { s, smoke };
  }

  /** Encountering Ice Wall that turn with Corroder and Self-modifying Code, and `pool` credits. */
  function encounter(pool: number): { s: GameState; smoke: string } {
    const { s: start, smoke } = firstTurn();
    let s = runnerInstall(start, "corroder-1");
    s = toRunnerAction(runnerInstall(s, "self-modifying-code-1"));
    s.runner.credits = pool;
    s = encounterIceWall(s);
    return { s, smoke };
  }

  it("the identity holds its credit from the Runner's first turn (CR 1.10.5a, 1.10.5b)", () => {
    const { s, smoke } = firstTurn();
    expect(creditsOn(s, smoke)).toBe(1);
  });

  it("with an empty pool, its credit pays for Corroder to break a subroutine, and is back at the start of the Runner's next turn (CR 1.10.4b, 1.10.5c)", () => {
    const { s, smoke } = encounter(0);
    expect(legalActions(s)).toContainEqual(breakIceWall);
    const broken = takeListed(s, breakIceWall).state;
    expect(broken.pendingChoice).toBeNull();
    expect(broken.runner.credits).toBe(0);
    expect(creditsOn(broken, smoke)).toBe(0);
    const corpTurn = endTurn(broken);
    expect(creditsOn(corpTurn, smoke), "not on the Corp's turn").toBe(0);
    expect(creditsOn(endTurn(corpTurn), smoke)).toBe(1);
  });

  it("with 1 in the pool and 1 on the identity, the Runner cannot use Self-modifying Code, which costs 2 and is not an icebreaker (CR 1.10.4b, 1.16.1)", () => {
    const { s, smoke } = encounter(1);
    expect(creditsOn(s, smoke)).toBe(1);
    expectIllegal(s, SMC);
  });

  it("control: with 2 in the pool, the Runner may use Self-modifying Code (CR 1.16.1)", () => {
    expect(legalActions(encounter(2).s)).toContainEqual(SMC);
  });
});

describe('DJ Fenris hosting Ele "Smoke" Scovak gains their recurring credit, which pays to use icebreakers (DJ Fenris ruling 1; CR 1.10.4b, 1.10.5a)', () => {
  const FENRIS = "dj-fenris-1";

  /** Hoshiko Shiro installed DJ Fenris on their first turn, hosting Smoke. */
  function installed(): GameState {
    const s = toRunnerAction(
      newGame({
        hq: ["ice-wall"],
        runnerIdentity: "hoshiko-shiro-untold-protagonist",
        grip: ["dj-fenris", "corroder", "self-modifying-code"],
      }),
    );
    const smoke = putCard(
      s,
      "ele-smoke-scovak-cynosure-of-the-net",
      "runner:outside-game-identities",
    );
    let hosted = runnerInstall(s, FENRIS);
    if (hosted.pendingChoice) hosted = takeOffer(hosted, "Scovak");
    expect(hosted.cards[smoke.id]!.hostId).toBe(FENRIS);
    return hosted;
  }

  /** The Runner's next turn: an encounter with Ice Wall, with `pool`. */
  function encounter(pool: number): GameState {
    let s = corpInstall(endTurn(toRunnerAction(installed())), "ice-wall-1", {
      ice: "rd",
    });
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "corroder-1");
    s = toRunnerAction(runnerInstall(s, "self-modifying-code-1"));
    s.runner.credits = pool;
    return encounterIceWall(s);
  }

  it("he was active before he gained the text, so his first credit comes as the Runner's next turn begins (CR 1.10.5b, 1.10.5c)", () => {
    const s = installed();
    expect(creditsOn(s, FENRIS)).toBe(0);
    const corpTurn = endTurn(toRunnerAction(s));
    expect(creditsOn(corpTurn, FENRIS), "not on the Corp's turn").toBe(0);
    expect(creditsOn(endTurn(corpTurn), FENRIS)).toBe(1);
  });

  it("with an empty pool, his credit pays for Corroder to break a subroutine (CR 1.10.4b)", () => {
    const broken = takeListed(encounter(0), breakIceWall).state;
    expect(broken.runner.credits).toBe(0);
    expect(creditsOn(broken, FENRIS)).toBe(0);
  });

  it("with 1 in the pool and 1 on him, the Runner cannot use Self-modifying Code, which costs 2 and is not an icebreaker (CR 1.10.4b, 1.16.1)", () => {
    const s = encounter(1);
    expect(creditsOn(s, FENRIS)).toBe(1);
    expectIllegal(s, SMC);
  });
});

describe("Dedicated Technician Team's credits pay to install ice protecting its server (CR 1.10.4b)", () => {
  const TEAM = "dedicated-technician-team-1";
  const protect = (serverId: ServerId): Action => ({
    type: "basic_install",
    cardId: "ice-wall-3",
    destination: { kind: "protect", serverId },
  });

  /**
   * The Corp's second turn, with `pool` credits, 2 on the rezzed Team in a
   * remote, and one Ice Wall protecting each of that remote and R&D, so a
   * second ice costs 1 to install on either.
   */
  function secondTurn(pool: number): { s: GameState; own: ServerId } {
    let s = newGame({
      hq: ["dedicated-technician-team", "ice-wall", "ice-wall", "ice-wall"],
    });
    s = rez(corpInstall(s, TEAM, "new"), TEAM);
    const own = serverOf(s, TEAM);
    s = corpInstall(s, "ice-wall-1", { ice: own });
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = toCorpAction(endTurn(s));
    s.corp.credits = pool;
    expect(creditsOn(s, TEAM)).toBe(2);
    return { s, own };
  }

  it("with an empty pool, its credit pays the 1 to install a second ice protecting its own server (CR 1.10.4b)", () => {
    const { s, own } = secondTurn(0);
    expect(legalActions(s)).toContainEqual(protect(own));
    const after = takeListed(s, protect(own)).state;
    expect(after.pendingChoice).toBeNull();
    expect(after.servers[own]!.ice).toEqual(["ice-wall-3", "ice-wall-1"]);
    expect(creditsOn(after, TEAM)).toBe(1);
    expect(after.corp.credits).toBe(0);
  });

  it("control: with an empty pool, its credits do not pay to install a second ice protecting R&D (CR 1.10.4b, 1.16.1)", () => {
    expectIllegal(secondTurn(0).s, protect("rd"));
  });

  it("control: with 1 in the pool, the pool pays to install a second ice protecting R&D and no question opens (CR 1.10.3c)", () => {
    const after = takeListed(secondTurn(1).s, protect("rd")).state;
    expect(after.pendingChoice).toBeNull();
    expect(after.servers.rd!.ice).toEqual(["ice-wall-3", "ice-wall-2"]);
    expect(after.corp.credits).toBe(0);
    expect(creditsOn(after, TEAM)).toBe(2);
  });
});

describe("The Root's credits pay to advance, install and rez cards (CR 1.10.4b)", () => {
  const ROOT = "the-root-1";
  const PAD = "pad-campaign-1";
  const advanceAtlas: Action = { type: "advance", cardId: "project-atlas-1" };
  const secondIce: Action = {
    type: "basic_install",
    cardId: "ice-wall-2",
    destination: { kind: "protect", serverId: "rd" },
  };
  const rezPad: Action = { type: "rez_asset", cardId: PAD };
  const playGreenLevel: Action = {
    type: "play_operation",
    cardId: "green-level-clearance-1",
  };

  /**
   * The Corp's second turn with an empty pool. The Root is in one remote with
   * 3 credits (or `unrezzed`), Project Atlas in another and PAD Campaign in a
   * third, and one Ice Wall protects R&D.
   */
  function emptyPool(root: "rezzed" | "unrezzed" = "rezzed"): GameState {
    let s = newGame({
      hq: [
        "the-root",
        "project-atlas",
        "pad-campaign",
        "ice-wall",
        "ice-wall",
        "green-level-clearance",
      ],
    });
    s.corp.credits = 10; // to rez The Root for 6
    s = corpInstall(s, ROOT, "new");
    if (root === "rezzed") s = rez(s, ROOT);
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = corpInstall(s, "project-atlas-1", "new");
    s = toCorpAction(endTurn(s));
    s = toCorpAction(corpInstall(s, PAD, "new"));
    s.corp.credits = 0;
    expect(creditsOn(s, ROOT)).toBe(root === "rezzed" ? 3 : 0);
    return s;
  }

  /** The paid ability window after the Corp's next action, where they may rez (CR 5.6.2a). */
  const afterDrawing = (s: GameState) =>
    takeListed(s, { type: "basic_draw" }).state;

  it("with an empty pool, they pay to advance a card in another remote (CR 1.10.4b)", () => {
    const s = emptyPool();
    expect(legalActions(s)).toContainEqual(advanceAtlas);
    const after = takeListed(s, advanceAtlas).state;
    expect(after.pendingChoice).toBeNull();
    expect(after.cards["project-atlas-1"]!.advancementCounters).toBe(1);
    expect(creditsOn(after, ROOT)).toBe(2);
    expect(after.corp.credits).toBe(0);
  });

  it("with an empty pool, they pay the 1 to install a second ice protecting R&D (CR 1.10.4b)", () => {
    const s = emptyPool();
    expect(legalActions(s)).toContainEqual(secondIce);
    const after = takeListed(s, secondIce).state;
    expect(after.pendingChoice).toBeNull();
    expect(after.servers.rd!.ice).toEqual(["ice-wall-2", "ice-wall-1"]);
    expect(creditsOn(after, ROOT)).toBe(2);
    expect(after.corp.credits).toBe(0);
  });

  it("with an empty pool, they pay to rez PAD Campaign for 2 (CR 1.10.4b)", () => {
    const s = afterDrawing(emptyPool());
    expect(legalActions(s)).toContainEqual(rezPad);
    const after = takeListed(s, rezPad).state;
    expect(after.pendingChoice).toBeNull();
    expect(after.cards[PAD]!.rezzed).toBe(true);
    expect(creditsOn(after, ROOT)).toBe(1);
    expect(after.corp.credits).toBe(0);
  });

  it("control: with an empty pool, they do not pay to play Green Level Clearance for 1 (CR 1.10.4b, 1.16.1)", () => {
    expectIllegal(emptyPool(), playGreenLevel);
  });

  it("control: with an empty pool and The Root unrezzed, the Corp cannot advance, install the second ice or rez (CR 1.16.1)", () => {
    const s = emptyPool("unrezzed");
    expectIllegal(s, advanceAtlas);
    expectIllegal(s, secondIce);
    expectIllegal(afterDrawing(s), rezPad);
  });
});

describe("Sahasrara's credits pay for the program Code Siphon installs (CR 1.10.4b)", () => {
  const OPUS = "magnum-opus-1";
  const SAHASRARA = "sahasrara-1";

  /**
   * The Runner plays Code Siphon with `pool` credits, runs R&D through one
   * unrezzed Ice Wall, searches the stack, and is choosing the program. Magnum
   * Opus costs 5, less 3 for the ice.
   */
  function choosingProgram(pool: number, sahasrara: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["code-siphon", "sahasrara"],
      stack: ["magnum-opus"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    if (sahasrara) {
      s = toRunnerAction(runnerInstall(s, SAHASRARA));
      expect(creditsOn(s, SAHASRARA)).toBe(2);
    }
    s.runner.credits = pool;
    const siphon = legalActions(s).find(
      (a) => a.type === "play_event" && a.cardId === "code-siphon-1",
    );
    if (!siphon) throw new Error("Code Siphon is not playable");
    s = walk(act(s, siphon), (x) => !!x.pendingChoice);
    // The Runner orders their triggers for the successful run: Code Siphon first.
    s = act(s, optionFor(s, "Code Siphon"));
    return act(s, { type: "choose_option", optionId: "code-siphon-search" });
  }

  const pickOpus: Action = {
    type: "choose_option",
    optionId: `choose-card:${OPUS}`,
  };

  /** Install Magnum Opus, trashing no program first (CR 8.5.6c). */
  function installOpus(s: GameState): GameState {
    s = takeListed(s, pickOpus).state;
    const trashFirst = s.pendingChoice?.options.some(
      (o) => o.id === `choose-card:${SAHASRARA}`,
    );
    return trashFirst
      ? act(s, { type: "choose_option", optionId: "choose-cards-done" })
      : s;
  }

  it("with an empty pool, Sahasrara's 2 credits pay for Magnum Opus, at 5 less 3 for the ice protecting R&D (CR 1.10.4b)", () => {
    const s = choosingProgram(0, true);
    expect(legalActions(s)).toContainEqual(pickOpus);
    const after = installOpus(s);
    expect(after.cards[OPUS]!.zone).toBe("runner:installed");
    expect(after.cards[SAHASRARA]!.zone).toBe("runner:installed");
    expect(creditsOn(after, SAHASRARA)).toBe(0);
    expect(after.runner.credits).toBe(0);
    expect(after.runner.tags).toBe(1);
  });

  it("control: without Sahasrara, 2 credits in the pool pay for it (CR 1.10.3c)", () => {
    const after = installOpus(choosingProgram(2, false));
    expect(after.cards[OPUS]!.zone).toBe("runner:installed");
    expect(after.runner.credits).toBe(0);
    expect(after.runner.tags).toBe(1);
  });

  it("control: without Sahasrara and with an empty pool, Magnum Opus is not installed (CR 1.16.1)", () => {
    expectIllegal(choosingProgram(0, false), pickOpus);
  });
});

describe("Shackleton Grid (CR 9.1.6b, 9.3.6g)", () => {
  const GRID = "shackleton-grid-1";
  const PAD = "pad-campaign-1";
  const RED = "red-herrings-1";

  /** Scrubber pays 1 toward trashing PAD Campaign, and the Corp is asked about its 4 damage. */
  function firstPayment() {
    let s = newGame({
      hq: ["shackleton-grid", "pad-campaign", "red-herrings"],
      grip: ["scrubber", ...Array<string>(5).fill("diesel")],
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    const root = serverOf(s, GRID);
    s = corpInstall(corpInstall(s, PAD, { root }), RED, { root });
    s = runnerInstall(toRunnerAction(endTurn(s)), "scrubber-1");
    s.runner.credits = 20; // pool: how it came about does not matter
    s = trashWithScrubber(runToAccess(s, root, PAD), PAD);
    expect(s.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: GRID,
    });
    return s;
  }
  const trashWithScrubber = (s: GameState, cardId: string) =>
    payWith(act(s, { type: "trash_accessed", cardId }), 1);
  /** The next card is accessed and trashed, Scrubber paying its other credit. */
  function secondPayment(s: GameState): GameState {
    s = walk(s, (x) => x.run?.accessingCardId === RED);
    return trashWithScrubber(s, RED);
  }

  it("the Corp declines its damage at the first payment, and is asked again at the next one that turn", () => {
    const declined = declineOffer(firstPayment());
    expect(declined.runner.hand).toHaveLength(6);
    expect(secondPayment(declined).pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: GRID,
    });
  });

  it("once the Corp has done its damage, it is not asked at the next payment that turn", () => {
    const asked = firstPayment();
    coversKind("mark_ability_used");
    const before = snapshot(asked);
    const used = takeOffer(asked);
    expectStateDelta(before, used, {
      "turn.usedAbilities": {
        to: [
          ...before.turn.usedAbilities,
          `${GRID}:on-spend-credits-outside-pool-during-run-once-per-turn`,
        ],
      },
    });
    const after = secondPayment(used);
    expect(after.pendingChoice?.sourceId).not.toBe(GRID);
  });

  it("Lampades' stealth credits are spent and the Corp does its damage before the accessed card is trashed (ruling 2, CR 1.16.3, 10.3.4)", () => {
    let s = newGame({
      hq: ["shackleton-grid", "red-herrings"],
      grip: ["lampades", "ghost-runner", ...Array<string>(4).fill("diesel")],
    });
    s = rez(corpInstall(s, GRID, "new"), GRID);
    const root = serverOf(s, GRID);
    s = toRunnerAction(endTurn(corpInstall(s, RED, { root })));
    s = runnerInstall(runnerInstall(s, "lampades-1"), "ghost-runner-1");
    const grip = s.runner.hand.length;
    s = act(runToAccess(s, root, RED), {
      type: "access_trash_paying_printed_cost_from_stealth",
      cardId: RED,
      lampadesId: "lampades-1",
    });
    expect(creditsOn(s, "ghost-runner-1")).toBe(2);
    expect(s.pendingChoice).toMatchObject({ chooser: "corp", sourceId: GRID });
    expect(s.corp.discardPile).not.toContain(RED);
    s = takeOffer(s);
    expect(s.runner.hand).toHaveLength(grip - 4);
    expect(s.corp.discardPile).toContain(RED);
    expect(s.run?.accessingCardId).not.toBe(RED);
  });
});

describe("Shackleton Grid, when the Runner breaks a subroutine with a card's credit (CR 9.1.6b, 9.3.6g)", () => {
  const GRID = "shackleton-grid-1";

  /**
   * R&D holds Shackleton Grid behind Ice Wall. The Runner meets the ice with
   * at least 4 cards in hand, 1 credit on Cyberfeeder, and credits in the pool.
   */
  function atIceWall(): GameState {
    let s = newGame({
      hq: ["shackleton-grid", "ice-wall"],
      grip: ["cyberfeeder", "corroder", ...Array<string>(5).fill("diesel")],
    });
    s = rez(corpInstall(s, GRID, { root: "rd" }), GRID);
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s.runner.credits = 9; // pool: how it came about does not matter
    for (const id of ["cyberfeeder-1", "corroder-1"]) {
      s = runnerInstall(s, id);
    }
    return encounterIceWall(s);
  }

  it("the Corp may do 4 meat damage when the credit comes from Cyberfeeder", () => {
    const s = atIceWall();
    const asked = payWith(act(s, breakIceWall), 1);
    expect(asked.pendingChoice).toMatchObject({
      chooser: "corp",
      sourceId: GRID,
    });
    const done = takeOffer(asked);
    expect(done.runner.hand).toHaveLength(s.runner.hand.length - 4);
    expect(done.runner.credits).toBe(s.runner.credits);
  });

  it("control: it does nothing when the credit comes from the pool", () => {
    const s = atIceWall();
    const after = payWith(act(s, breakIceWall), 0);
    expect(after.pendingChoice).toBeNull();
    expect(after.runner.credits).toBe(s.runner.credits - 1);
    expect(after.runner.hand).toEqual(s.runner.hand);
  });
});
