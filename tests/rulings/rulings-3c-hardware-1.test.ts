/**
 * Official rulings on hardware, TL-rulings-3c batch hardware-1 (CR audit tool
 * 1.14).
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are the players' credit pools and tags (how they got there is not
 * what a test is about) and which cards each player starts with in HQ, R&D,
 * the grip and the stack. The expected values come from the printed text and
 * the CR (v26.03), not from the engine.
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
import type { ServerId } from "../../src/state/types/servers.js";
import { setRng } from "../../src/state/rng.js";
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
  startRun,
  toRunnerAction,
} from "../helpers/game.js";
import type { Deal } from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { engineIdView } from "../helpers/seatView.js";
import { setZone } from "../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  must,
  optionIds,
  paidAbility,
  pick,
  walkThrough,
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

/** Two identities with no ability at all. */
const PLAIN_CORP = "the-syndicate-profit-over-principle";
const PLAIN_RUNNER = "the-catalyst-convention-breaker";

const times = (n: number, defId: string) => Array<string>(n).fill(defId);

/** The ids dealt cards get: `<defId>-<n>`, counted in deal order. */
function dealtIds(defIds: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return defIds.map((id) => {
    count[id] = (count[id] ?? 0) + 1;
    return `${id}-${count[id]}`;
  });
}

/**
 * A game at the Corp's first action, with exactly these cards in HQ and the
 * grip. R&D and the stack hold the named cards on top of 12 Hedge Funds and
 * 12 Sure Gambles, or nothing else when `exact` names the pile. The Corp's 30
 * credits are its pool: how it got them is not what a test is about.
 */
function game(
  cards: Deal,
  exact: { rd?: boolean; stack?: boolean } = {},
): GameState {
  const rd = cards.rd ?? [];
  const stack = cards.stack ?? [];
  const s = newGame({
    corpIdentity: PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    ...cards,
    rd: ["hedge-fund", ...rd, ...times(12, "hedge-fund")],
    stack: [...stack, ...times(12, "sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(cards.hq ?? []));
  setZone(s, "runner:grip", dealtIds(cards.grip ?? []));
  // The mandatory draw took the first card, so these are the top ones.
  if (exact.rd) setZone(s, "corp:rd", s.corp.deck.slice(0, rd.length));
  if (exact.stack)
    setZone(s, "runner:stack", s.runner.deck.slice(0, stack.length));
  s.corp.credits = 30;
  return s;
}

/** The Runner's action, with these cards installed there and `credits` in the pool. */
function withRig(s: GameState, credits: number, ...ids: string[]): GameState {
  s = toRunnerAction(s);
  s.runner.credits = 40;
  for (const id of ids) s = runnerInstall(s, id);
  s = toRunnerAction(s);
  s.runner.credits = credits;
  return s;
}

const listed = (s: GameState, match: (a: Action) => boolean): boolean =>
  legalActions(s).some(match);

const usable = (s: GameState, cardId: string) => !!paidAbility(s, cardId);
function use(s: GameState, cardId: string): GameState {
  const action = paidAbility(s, cardId);
  if (!action) throw new Error(`${cardId} cannot be used at ${s.timingKey}`);
  return must(s, action);
}

const run = (s: GameState, serverId: ServerId): GameState =>
  act(s, { type: "basic_run", serverId });

/** A successful run with nothing to choose, to its end. */
const runOn = (s: GameState, serverId: ServerId): GameState =>
  passRun(run(s, serverId));

/**
 * From the Runner's turn, play passively into their next one: it stops at a
 * choice as that turn begins, or at its first action.
 */
function nextRunnerTurn(s: GameState): GameState {
  s = endTurn(s);
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return drive(s, atRunnerAction);
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const hosted = (s: GameState, id: string) => s.cards[id]!.hostedCredits ?? 0;

/** The strength of the outermost ice on HQ, as the Runner sees it. */
const hqIceStrength = (s: GameState) =>
  getPublicView(s, "runner").servers.find((x) => x.id === "hq")!.ice[0]!
    .strength;

// ---------------------------------------------------------------------------
// Patchwork
// ---------------------------------------------------------------------------

/** Play an event, using Patchwork by trashing `trashed` from the grip. */
const playWithPatchwork = (cardId: string, trashed: string): Action => ({
  type: "play_event",
  cardId,
  trashGripForDiscountCardId: trashed,
});

/** Install a card, using Patchwork by trashing `trashed` from the grip. */
const installWithPatchwork = (cardId: string, trashed: string): Action => ({
  type: "basic_install",
  cardId,
  destination: { kind: "installed" },
  trashGripForDiscountCardId: trashed,
});

const offers = (s: GameState, action: Action): boolean =>
  listed(
    s,
    (a) =>
      a.type === action.type &&
      "cardId" in a &&
      "cardId" in action &&
      a.cardId === action.cardId &&
      "trashGripForDiscountCardId" in a &&
      "trashGripForDiscountCardId" in action &&
      a.trashGripForDiscountCardId === action.trashGripForDiscountCardId,
  );

/** Take the action if the rules engine lets it start, and see what is left. */
function tryAction(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  return result.ok ? result.state : s;
}

/** Trash cards from the grip for a cost, any of those offered. */
function payCards(s: GameState): GameState {
  while (optionIds(s).some((id) => id.startsWith("cost-card:")))
    s = pick(s, "cost-card:");
  return s;
}

describe("Patchwork (CR 9.9.6c, 9.1.2a, 8.6.7b, 1.16.10b)", () => {
  /** Patchwork is installed and the rest of `grip` is in the grip. */
  const setUp = (grip: string[], credits: number, stack: string[] = []) =>
    withRig(
      game({ grip: ["patchwork", ...grip], stack }),
      credits,
      "patchwork-1",
    );

  it.skip("Patchwork: 2 cards drawn from Steelskin Scarring, trashed to it as Moshing is played, can be trashed for Moshing's additional cost (ruling 2; filed, area 11, CR 9.9.6c: the cost is checked before Patchwork is used, so the play is refused)", () => {
    let s = setUp(["moshing", "steelskin-scarring", "sure-gamble"], 5, [
      "diesel",
      "career-fair",
    ]);
    const { clicks } = s.runner;
    const stack = s.runner.deck.length;
    const action = playWithPatchwork("moshing-1", "steelskin-scarring-1");
    expect(offers(s, action)).toBe(true);
    s = must(s, action);
    s = payCards(pick(s, "draw"));
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder([
        "steelskin-scarring-1",
        "sure-gamble-1",
        "diesel-1",
        "career-fair-1",
        "moshing-1",
      ]),
    );
    expect(s.runner.hand).toHaveLength(3);
    expect(s.runner.deck).toHaveLength(stack - 5);
    expect(s.runner.credits).toBe(5 + 3);
    expect(s.runner.clicks).toBe(clicks - 1);
  });

  it("Patchwork: control, trashing Sure Gamble to it leaves too few cards for Moshing's additional cost, and with 3 more cards in the grip Moshing resolves (ruling 2)", () => {
    const short = setUp(["moshing", "steelskin-scarring", "sure-gamble"], 5);
    const action = playWithPatchwork("moshing-1", "sure-gamble-1");
    const after = tryAction(short, action);
    expect(after.runner.credits).toBe(5);
    expect(after.runner.deck).toEqual(short.runner.deck);
    expect(zone(after, "steelskin-scarring-1")).toBe("runner:grip");

    const enough = setUp(["moshing", ...times(4, "sure-gamble")], 5);
    const played = payCards(act(enough, action));
    expect(played.runner.credits).toBe(5 + 3);
    expect(played.runner.hand).toHaveLength(3);
    expect(played.runner.discardPile).toHaveLength(5);
  });

  it("Patchwork: the event was named before it is used, so cards drawn from Steelskin Scarring cannot be played in its place (ruling 3; CR 1.15.2f)", () => {
    let s = setUp(["sure-gamble", "steelskin-scarring"], 5, [
      "diesel",
      "dirty-laundry",
    ]);
    const { clicks } = s.runner;
    s = must(s, playWithPatchwork("sure-gamble-1", "steelskin-scarring-1"));
    // The one question is Steelskin Scarring's own draw.
    expect(anyOrder(optionIds(s))).toEqual(anyOrder(["draw", "decline"]));
    s = pick(s, "draw");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["diesel-1", "dirty-laundry-1"]),
    );
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["steelskin-scarring-1", "sure-gamble-1"]),
    );
    expect(s.runner.credits).toBe(5 - 3 + 9);
    expect(s.runner.clicks).toBe(clicks - 1);

    // Control: Diesel is played with another click, without Patchwork.
    s = toRunnerAction(s);
    expect(offers(s, playWithPatchwork("diesel-1", "dirty-laundry-1"))).toBe(
      false,
    );
    s = play(s, "diesel-1");
    expect(zone(s, "diesel-1")).toBe("runner:heap");
    expect(s.runner.hand).toHaveLength(1 + 3);
    expect(s.runner.clicks).toBe(clicks - 2);
  });

  it.skip("Patchwork: Strike Fund, trashed to it, gives its 2 credits in time to pay for Sure Gamble or Earthrise Hotel (ruling 4; filed, area 11, CR 9.9.6c, 8.5.16d: the cost is checked against the credits held before the trash, so the play and the install are refused)", () => {
    let s = setUp(["sure-gamble", "strike-fund"], 1);
    const playIt = playWithPatchwork("sure-gamble-1", "strike-fund-1");
    expect(offers(s, playIt)).toBe(true);
    s = pick(must(s, playIt), "gain");
    expect(s.runner.credits).toBe(1 + 2 - 3 + 9);
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["strike-fund-1", "sure-gamble-1"]),
    );

    s = setUp(["earthrise-hotel", "strike-fund"], 0);
    const installIt = installWithPatchwork(
      "earthrise-hotel-1",
      "strike-fund-1",
    );
    expect(offers(s, installIt)).toBe(true);
    s = pick(must(s, installIt), "gain");
    expect(s.runner.credits).toBe(0);
    expect(zone(s, "earthrise-hotel-1")).toBe("runner:installed");
    expect(power(s, "earthrise-hotel-1")).toBe(3);
    expect(s.runner.discardPile).toEqual(["strike-fund-1"]);
  });

  it("Patchwork: control, Diesel trashed to it gives no credits, so the 2 credits it takes off must be enough by themselves (ruling 4)", () => {
    const playIt = playWithPatchwork("sure-gamble-1", "diesel-1");
    const poor = tryAction(setUp(["sure-gamble", "diesel"], 1), playIt);
    expect(poor.runner.credits).toBe(1);
    expect(zone(poor, "sure-gamble-1")).not.toBe("runner:heap");
    const rich = act(setUp(["sure-gamble", "diesel"], 3), playIt);
    expect(rich.runner.credits).toBe(3 - 3 + 9);

    const installIt = installWithPatchwork("earthrise-hotel-1", "diesel-1");
    const without = tryAction(
      setUp(["earthrise-hotel", "diesel"], 0),
      installIt,
    );
    expect(without.runner.credits).toBe(0);
    expect(zone(without, "earthrise-hotel-1")).not.toBe("runner:installed");
    const paid = act(setUp(["earthrise-hotel", "diesel"], 2), installIt);
    expect(paid.runner.credits).toBe(0);
    expect(zone(paid, "earthrise-hotel-1")).toBe("runner:installed");
  });
});

// ---------------------------------------------------------------------------
// Poison Vial
// ---------------------------------------------------------------------------

describe("Poison Vial (CR 1.14.4b, 9.8.5)", () => {
  it("Poison Vial: a subroutine broken with Ansel 1.0's own ability counts as one the Runner has broken, so it may be used for the other two (ruling 1)", () => {
    let s = corpInstall(
      game({ hq: ["ansel-1-0", "pad-campaign"], grip: ["poison-vial"] }),
      "ansel-1-0-1",
      { ice: "hq" },
    );
    s = withRig(s, 5, "poison-vial-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ansel-1-0-1"] });
    const { clicks } = s.runner;
    // Control: nothing is broken yet, so it cannot be used.
    expect(usable(s, "poison-vial-1")).toBe(false);

    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(s.runner.clicks).toBe(clicks - 1);
    expect(usable(s, "poison-vial-1")).toBe(true);
    s = use(s, "poison-vial-1");
    while (s.pendingChoice) s = pick(s, optionIds(s)[0]!);
    expect(power(s, "poison-vial-1")).toBe(2);

    // No subroutine resolves: the Runner's card is not trashed, PAD Campaign
    // is not installed from HQ, and the Runner can still trash Corp cards.
    s = drive(s, (x) => listed(x, (a) => a.type === "trash_accessed"));
    expect(s.runner.installed).toEqual(["poison-vial-1"]);
    expect(s.corp.hand).toEqual(["pad-campaign-1"]);
    s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    expect(s.corp.discardPile).toEqual(["pad-campaign-1"]);
    expect(s.runner.clicks).toBe(clicks - 1);
  });
});

// ---------------------------------------------------------------------------
// Rotary
// ---------------------------------------------------------------------------

describe("Rotary (CR 9.6.5c)", () => {
  const MANUEL = "manuel-lattes-de-moura-1";

  /** The Runner, with `tags` tags, runs `server` with these cards installed. */
  function breach(server: ServerId, tags: number, ...rig: string[]) {
    const s = withRig(
      game({
        hq: times(4, "ice-wall"),
        grip: ["rotary", "manuel-lattes-de-moura"],
      }),
      5,
      ...rig,
    );
    s.runner.tags = tags;
    return run(s, server);
  }

  /** Take Rotary's tag once on the breach; count the cards accessed. */
  function withRotary(server: ServerId, tags: number) {
    const s = pick(
      passRun(breach(server, tags, "rotary-1", MANUEL)),
      "rotary-tag-bonus",
    );
    expect(s.runner.tags).toBe(tags + 1);
    expect(s.pendingChoice).toBeNull();
    return walkThrough(s).accessed.length;
  }

  it.skip("Rotary: a tag taken with it on a breach comes too late for Manuel Lattes de Moura, so the Runner accesses 2 cards from HQ or R&D (ruling 1; filed, area 11, CR 9.6.5c: Rotary asks again after each answer, so the breach never goes on)", () => {
    expect(withRotary("hq", 0)).toBe(2);
    expect(withRotary("rd", 0)).toBe(2);
  });

  it.skip("Rotary: a Runner already tagged before the breach also gets Manuel Lattes de Moura's card, so they access 3 (ruling 1; filed, area 11, CR 9.6.5c: Rotary asks again after each answer, so the breach never goes on)", () => {
    expect(withRotary("hq", 1)).toBe(3);
    expect(withRotary("rd", 1)).toBe(3);
  });

  it("Rotary: control, without it Manuel Lattes de Moura adds a card only for a Runner tagged before the breach (ruling 1)", () => {
    for (const server of ["hq", "rd"] as const) {
      expect(walkThrough(breach(server, 0, MANUEL)).accessed).toHaveLength(1);
      expect(walkThrough(breach(server, 1, MANUEL)).accessed).toHaveLength(2);
    }
  });
});

// ---------------------------------------------------------------------------
// Şifr
// ---------------------------------------------------------------------------

describe("Şifr (CR 9.12.1a, 9.4.1)", () => {
  /**
   * The Runner encounters Bulwark on HQ, with Sandburg rezzed and 14 credits
   * left to the Corp after the rez, and is asked about Şifr.
   */
  function encounterBulwark(...programs: string[]): GameState {
    let s = game({
      hq: ["sandburg", "bulwark"],
      grip: ["sifr", ...programs, "diesel", "diesel"],
    });
    s = rez(corpInstall(s, "sandburg-1", "new"), "sandburg-1");
    s = corpInstall(s, "bulwark-1", { ice: "hq" });
    s = withRig(s, 5, "sifr-1", ...dealtIds(programs));
    s.corp.credits = 24;
    s = run(s, "hq");
    s = drive(s, (x) => listed(x, (a) => a.type === "rez_ice"));
    s = act(s, { type: "rez_ice", cardId: "bulwark-1" });
    expect(s.corp.credits).toBe(14);
    s = drive(s, () => false);
    expect(s.pendingChoice?.sourceId).toBe("sifr-1");
    return s;
  }

  const faust = (s: GameState, abilityId: string) =>
    listed(
      s,
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === "faust-1" &&
        a.abilityId === abilityId,
    );
  const maxHand = (s: GameState) => getPublicView(s, "runner").self.maxHandSize;

  it("Şifr: Sandburg's bonus is added on top of the strength of 0, with the 2 credits Bulwark gains counted, so Bulwark is at 3 and Faust must be boosted (ruling 3)", () => {
    const asked = encounterBulwark("faust");
    const max = maxHand(asked);
    let s = pick(asked, "sifr-accept");
    expect(s.timingKey).toBe("run.encounterPaw");
    expect(s.corp.credits).toBe(16);
    expect(hqIceStrength(s)).toBe(3);
    expect(faust(s, "faust-break")).toBe(false);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "faust-1",
      abilityId: "faust-pump",
    });
    if (s.pendingChoice) s = pick(s, "diesel");
    expect(s.runner.discardPile).toHaveLength(1);
    expect(faust(s, "faust-break")).toBe(true);
    expect(maxHand(s)).toBe(max - 1);
  });

  it("Şifr: control, Bulwark is at 2 when no AI is installed, and at 11 when Şifr is not used (ruling 3)", () => {
    const noAi = pick(encounterBulwark(), "sifr-accept");
    expect(noAi.corp.credits).toBe(14);
    expect(hqIceStrength(noAi)).toBe(2);
    const declined = pick(encounterBulwark("faust"), "decline");
    expect(declined.corp.credits).toBe(16);
    expect(hqIceStrength(declined)).toBe(8 + 3);
  });

  it("Şifr: the maximum hand size it takes comes back when the Runner's next turn begins (ruling 3; CR 9.4.1)", () => {
    let s = encounterBulwark();
    const max = maxHand(s);
    s = pick(s, "sifr-accept");
    s = drive(s, atRunnerAction);
    expect(maxHand(s)).toBe(max - 1);
    s = endTurn(s);
    expect(maxHand(s)).toBe(max - 1);
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    expect(maxHand(toRunnerAction(s))).toBe(max);
  });
});

// ---------------------------------------------------------------------------
// Simulchip
// ---------------------------------------------------------------------------

describe("Simulchip (CR 9.5.2f, 1.15.3, 1.16.10, 9.5.7b)", () => {
  /** Two Simulchips and Corroder are installed; no program is in the heap. */
  function setUp(): GameState {
    let s = toRunnerAction(
      game({ grip: ["simulchip", "simulchip", "corroder"] }),
    );
    s = runnerInstall(runnerInstall(s, "simulchip-1"), "simulchip-2");
    // Control: no program is installed and none was trashed this turn.
    expect(usable(s, "simulchip-1")).toBe(false);
    s = runnerInstall(s, "corroder-1");
    expect(s.runner.discardPile).toEqual([]);
    return s;
  }

  /** Use the first Simulchip, trashing Corroder for it, and install Corroder again. */
  function useFirst(s: GameState): GameState {
    s = use(s, "simulchip-1");
    while (s.pendingChoice) s = pick(s, "corroder-1");
    return s;
  }

  it("Simulchip: the program trashed for its additional cost may be the one it installs, for 0 credits (ruling 2)", () => {
    const before = setUp();
    const s = useFirst(before);
    expect(s.runner.discardPile).toEqual(["simulchip-1"]);
    expect(anyOrder(s.runner.installed)).toEqual(
      anyOrder(["simulchip-2", "corroder-1"]),
    );
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Simulchip: a second one may be used with no program in the heap; it is trashed, nothing else is, and nothing is installed (ruling 2)", () => {
    let s = useFirst(setUp());
    const { credits } = s.runner;
    expect(usable(s, "simulchip-2")).toBe(true);
    s = use(s, "simulchip-2");
    expect(s.pendingChoice).toBeNull();
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["simulchip-1", "simulchip-2"]),
    );
    expect(s.runner.installed).toEqual(["corroder-1"]);
    expect(s.runner.credits).toBe(credits);
  });
});

// ---------------------------------------------------------------------------
// Solidarity Badge
// ---------------------------------------------------------------------------

describe("Solidarity Badge (CR 1.16.11a)", () => {
  const BADGE = "solidarity-badge-1";
  const PAD = "pad-campaign-1";

  /** The Runner's second turn begins with 1 tag, PAD Campaign trashed or not on the first. */
  function turnBegins(trashed: boolean): GameState {
    let s = game({ hq: ["pad-campaign"], grip: ["solidarity-badge"] });
    s = rez(corpInstall(s, PAD, "new"), PAD);
    s = withRig(s, 10, BADGE);
    if (trashed) {
      s = run(s, serverOf(s, PAD));
      s = drive(s, (x) => listed(x, (a) => a.type === "trash_accessed"));
      s = act(s, { type: "trash_accessed", cardId: PAD });
    }
    expect(power(s, BADGE)).toBe(trashed ? 1 : 0);
    s.runner.tags = 1;
    return nextRunnerTurn(s);
  }

  it("Solidarity Badge: as the turn begins its counter is removed to take away a tag or to draw a card, not both (ruling 1)", () => {
    const asked = turnBegins(true);
    expect(asked.pendingChoice?.chooser).toBe("runner");
    const grip = asked.runner.hand.length;

    const untagged = pick(asked, "remove-tag");
    expect(power(untagged, BADGE)).toBe(0);
    expect(untagged.runner.tags).toBe(0);
    expect(untagged.runner.hand).toHaveLength(grip);

    const drew = pick(asked, "draw");
    expect(power(drew, BADGE)).toBe(0);
    expect(drew.runner.tags).toBe(1);
    expect(drew.runner.hand).toHaveLength(grip + 1);
  });

  it("Solidarity Badge: control, with no counter on it nothing is offered as the turn begins and the tag stays (ruling 1)", () => {
    const s = turnBegins(false);
    expect(s.pendingChoice).toBeNull();
    expect(atRunnerAction(s)).toBe(true);
    expect(s.runner.tags).toBe(1);
    expect(s.runner.hand).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The Wizard’s Chest
// ---------------------------------------------------------------------------

describe("The Wizard’s Chest (CR 1.16.5c, 9.12.2e, 1.2.4)", () => {
  const CHEST = "the-wizard-s-chest-1";

  /** After successful runs on all three centrals, use it on this stack. */
  function open(stack: string[], type: string): GameState {
    let s = game({ grip: ["the-wizard-s-chest"], stack }, { stack: true });
    s = withRig(s, 5, CHEST);
    for (const server of ["hq", "rd", "archives"] as const)
      s = runOn(toRunnerAction(s), server);
    s = pick(use(s, CHEST), `wizard-type:${type}`);
    expect(s.runner.discardPile).toEqual([CHEST]);
    return s;
  }

  /** The faceup set-aside cards, as the Corp sees them. */
  const setAside = (s: GameState) =>
    getPublicView(s, "corp")
      .setAside.filter((c) => c.faceup)
      .map((c) => c.title ?? "");

  it("The Wizard’s Chest: Bug Out Bag installed with it has X = 0, so it has no counters and no credits are spent (ruling 1)", () => {
    let s = open(["bug-out-bag", "daily-casts"], "resource");
    s = pick(s, "bug-out-bag-1");
    // No value of X is asked for.
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(["bug-out-bag-1"]);
    expect(power(s, "bug-out-bag-1")).toBe(0);
    expect(s.runner.credits).toBe(5);
    expect(s.runner.deck).toEqual(["daily-casts-1"]);
    expect(s.runner.discardPile).toEqual([CHEST]);
  });

  it("The Wizard’s Chest: control, Bug Out Bag installed from the grip with X = 3 costs 3 credits and gets 3 counters (ruling 1)", () => {
    let s = withRig(game({ grip: ["bug-out-bag"] }), 5);
    s = pick(runnerInstall(s, "bug-out-bag-1"), "install-x:3");
    expect(s.runner.credits).toBe(2);
    expect(power(s, "bug-out-bag-1")).toBe(3);
  });

  it("The Wizard’s Chest: with one hardware in the stack every card is set aside, and that one may be installed without paying (ruling 2; CR 1.2.4)", () => {
    let s = open(
      ["sure-gamble", "diesel", "plascrete-carapace", "corroder"],
      "hardware",
    );
    expect(anyOrder(setAside(s))).toEqual(
      anyOrder(["Sure Gamble", "Diesel", "Plascrete Carapace", "Corroder"]),
    );
    expect(s.runner.deck).toEqual([]);
    s = pick(s, "plascrete-carapace-1");
    expect(s.runner.installed).toEqual(["plascrete-carapace-1"]);
    expect(s.runner.credits).toBe(5);
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(["sure-gamble-1", "diesel-1", "corroder-1"]),
    );
    expect(s.runner.discardPile).toEqual([CHEST]);
  });

  it("The Wizard’s Chest: with no hardware in the stack nothing can be installed and the whole stack goes back (ruling 2; CR 1.2.4)", () => {
    const s = open(["sure-gamble", "diesel", "corroder"], "hardware");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual([]);
    expect(setAside(s)).toEqual([]);
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder(["sure-gamble-1", "diesel-1", "corroder-1"]),
    );
    expect(s.runner.discardPile).toEqual([CHEST]);
  });

  it("The Wizard’s Chest: both hardware may be declined, and then every set-aside card goes back to the stack (ruling 3; CR 1.2.4)", () => {
    const asked = open(
      [
        "sure-gamble",
        "plascrete-carapace",
        "diesel",
        "dyson-mem-chip",
        "corroder",
      ],
      "hardware",
    );
    // It stopped at the second hardware (ruling 2's control).
    expect(anyOrder(setAside(asked))).toEqual(
      anyOrder([
        "Sure Gamble",
        "Plascrete Carapace",
        "Diesel",
        "Dyson Mem Chip",
      ]),
    );
    expect(asked.runner.deck).toEqual(["corroder-1"]);

    const declined = pick(asked, "decline");
    expect(declined.runner.installed).toEqual([]);
    expect(declined.runner.hand).toEqual([]);
    expect(declined.runner.discardPile).toEqual([CHEST]);
    expect(anyOrder(declined.runner.deck)).toEqual(
      anyOrder([
        "sure-gamble-1",
        "plascrete-carapace-1",
        "diesel-1",
        "dyson-mem-chip-1",
        "corroder-1",
      ]),
    );

    // Control: one is installed, and the other 3 set-aside cards go back.
    const installed = pick(asked, "plascrete-carapace-1");
    expect(installed.runner.installed).toEqual(["plascrete-carapace-1"]);
    expect(installed.runner.deck).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// Time Bomb and sabotage
// ---------------------------------------------------------------------------

/** The Corp may stop here, with these cards chosen from HQ. */
const mayResolve = (s: GameState, hqCardIds: string[]) =>
  applyAction(s, { type: "resolve_sabotage", hqCardIds }).ok;

/** The Corp trashes exactly these cards from HQ, and the rest from R&D. */
function sabotage(s: GameState, ...hqCardIds: string[]): GameState {
  for (const id of hqCardIds) s = pick(s, `sabotage-hq:${id}`);
  const resolve = legalActions(s).find((a) => a.type === "resolve_sabotage");
  return resolve ? must(s, resolve) : s;
}

/** The cards in Archives, all of them facedown to the Runner. */
function facedownInArchives(s: GameState): string[] {
  expect(getPublicView(s, "runner").opponent.discardPileFaceup).toEqual([]);
  return s.corp.discardPile;
}

describe("Time Bomb (CR 10.12.1, 1.14.5a, 10.12.2, 4.4.6c)", () => {
  const BOMB = "time-bomb-1";

  /**
   * Time Bomb is installed after a run on Archives, then `others`, and turns
   * pass to the start of the one on which it has 3 counters and is trashed.
   */
  function explode(s: GameState, ...others: string[]): GameState {
    s = runOn(withRig(s, 20), "archives");
    for (const id of [BOMB, ...others]) s = runnerInstall(s, id);
    expect(power(s, BOMB)).toBe(1);
    s = nextRunnerTurn(nextRunnerTurn(s));
    expect(power(s, BOMB)).toBe(3);
    s = nextRunnerTurn(s);
    expect(zone(s, BOMB)).toBe("runner:heap");
    expect(s.pendingChoice?.chooser).toBe("corp");
    return s;
  }

  it("Time Bomb: the Corp trashes the sabotaged cards, so Demolisher gives nothing for them and still pays for the first card the Runner trashes (ruling 1)", () => {
    const PAD = "pad-campaign-1";
    let s = game({
      hq: ["pad-campaign"],
      grip: ["time-bomb", "demolisher"],
    });
    s = rez(corpInstall(s, PAD, "new"), PAD);
    s = explode(s, "demolisher-1");
    const { credits } = s.runner;
    s = sabotage(s, s.corp.hand[0]!);
    expect(s.corp.discardPile).toHaveLength(3);
    expect(s.runner.credits).toBe(credits);

    s = run(toRunnerAction(s), serverOf(s, PAD));
    s = drive(s, (x) => listed(x, (a) => a.type === "trash_accessed"));
    s = act(s, { type: "trash_accessed", cardId: PAD });
    expect(zone(s, PAD)).toBe("corp:archives");
    // Demolisher lowers the trash cost of 4 to 3, and then gives 1 credit.
    expect(s.runner.credits).toBe(credits - 3 + 1);
  });

  it("Time Bomb: the Corp does not see the R&D cards while it chooses, and sees them once they are facedown in Archives with the HQ card (ruling 5)", () => {
    let s = game(
      {
        hq: ["ice-wall"],
        rd: [...times(3, "hedge-fund"), ...times(10, "enigma")],
        grip: ["time-bomb"],
      },
      { rd: true },
    );
    s = explode(s);
    expect(s.corp.hand).toHaveLength(4);
    expect(s.corp.deck).toHaveLength(10);
    const top = s.corp.deck.slice(0, 2);
    const seen = (viewer: "corp" | "runner") =>
      JSON.stringify(engineIdView(s, viewer));
    expect(seen("corp")).toContain("Ice Wall");
    expect(seen("corp")).not.toMatch(/enigma/i);

    s = sabotage(s, "ice-wall-1");
    const trashed = ["ice-wall-1", ...top];
    expect(anyOrder(facedownInArchives(s))).toEqual(anyOrder(trashed));
    expect(s.corp.deck).toHaveLength(8);
    expect(anyOrder(engineIdView(s, "corp").self.discardPile)).toEqual(
      anyOrder(trashed),
    );
    expect(seen("runner")).not.toMatch(/enigma|ice.wall/i);
  });

  /** Rigging Up is played after a run on Archives, installing `id`. */
  function rigUp(id: string): GameState {
    const s = runOn(
      withRig(game({ grip: ["rigging-up", "time-bomb", "dyson-mem-chip"] }), 5),
      "archives",
    );
    return pick(play(s, "rigging-up-1"), `install-${id}`);
  }

  it("Time Bomb: installed with Rigging Up it has its first counter in time to be charged, so it goes off a turn sooner (ruling 6; CR 9.1.2a, 10.10.3)", () => {
    let s = rigUp(BOMB);
    expect(s.runner.credits).toBe(5);
    expect(power(s, BOMB)).toBe(1);
    expect(optionIds(s)).toContain("charge");
    s = pick(s, "charge");
    expect(power(s, BOMB)).toBe(2);
    s = nextRunnerTurn(s);
    expect(power(s, BOMB)).toBe(3);
    expect(zone(s, BOMB)).toBe("runner:installed");
    s = nextRunnerTurn(s);
    expect(zone(s, BOMB)).toBe("runner:heap");
    s = sabotage(s);
    expect(facedownInArchives(s)).toHaveLength(3);
  });

  it("Time Bomb: control, it keeps 1 counter when the charge is declined, and Dyson Mem Chip installed the same way is not charged (ruling 6; CR 10.10.3)", () => {
    const declined = pick(rigUp(BOMB), "decline");
    expect(power(declined, BOMB)).toBe(1);
    const chip = rigUp("dyson-mem-chip-1");
    expect(chip.pendingChoice).toBeNull();
    expect(zone(chip, "dyson-mem-chip-1")).toBe("runner:installed");
    expect(power(chip, "dyson-mem-chip-1")).toBe(0);
  });
});

describe("Time Bomb's sabotage, with Esâ Afontov (CR 10.12.1, 10.12.2, 10.12.3)", () => {
  /**
   * With these cards in HQ and R&D, the Runner installs Marrow, suffers its
   * core damage and uses Esâ Afontov to sabotage 2. An HQ of "none" held one
   * PAD Campaign, which the Corp installed.
   */
  function sabotage2(hq: string[] | "none", rd: string[]): GameState {
    let s = game(
      {
        runnerIdentity: "esa-afontov-eco-insurrectionist",
        hq: hq === "none" ? ["pad-campaign"] : hq,
        rd,
        grip: ["marrow", ...times(3, "diesel")],
      },
      { rd: true },
    );
    if (hq === "none") s = corpInstall(s, "pad-campaign-1", "new");
    s = withRig(s, 5);
    s = pick(runnerInstall(s, "marrow-1"), "draw-sabotage");
    expect(s.runner.coreDamage).toBe(1);
    expect(s.corp.hand).toHaveLength(hq === "none" ? 0 : hq.length);
    expect(s.corp.deck).toHaveLength(rd.length);
    return s;
  }

  /** The game is not over, and the Runner has their next action. */
  function goesOn(s: GameState): void {
    expect(s.done).toBe(false);
    const next = toRunnerAction(s);
    expect(next.runner.clicks).toBe(3);
    expect(listed(next, (a) => a.type === "basic_run")).toBe(true);
  }

  it("Time Bomb: a sabotage 2 with only one card left in HQ and R&D together trashes that card, and the game goes on (ruling 2; CR 10.12.3b)", () => {
    const fromHq = sabotage(sabotage2(["ice-wall"], []));
    expect(facedownInArchives(fromHq)).toEqual(["ice-wall-1"]);
    expect(fromHq.corp.hand).toEqual([]);
    goesOn(fromHq);

    const fromRd = sabotage(sabotage2("none", ["enigma"]));
    expect(facedownInArchives(fromRd)).toEqual(["enigma-1"]);
    expect(fromRd.corp.deck).toEqual([]);
    goesOn(fromRd);

    // Control: with one card in each, both are trashed (CR 10.12.3a: the Corp
    // must choose the one in HQ).
    const both = sabotage(sabotage2(["ice-wall"], ["enigma"]), "ice-wall-1");
    expect(anyOrder(facedownInArchives(both))).toEqual(
      anyOrder(["ice-wall-1", "enigma-1"]),
    );
  });

  it("Time Bomb: with 1 card in R&D a sabotage 2 makes the Corp choose at least 1 card from HQ (ruling 3; CR 10.12.3a)", () => {
    const asked = sabotage2(times(3, "ice-wall"), ["enigma"]);
    expect(asked.pendingChoice?.chooser).toBe("corp");
    expect(mayResolve(asked, [])).toBe(false);

    const one = sabotage(asked, "ice-wall-1");
    expect(anyOrder(facedownInArchives(one))).toEqual(
      anyOrder(["ice-wall-1", "enigma-1"]),
    );
    const two = sabotage(asked, "ice-wall-1", "ice-wall-2");
    expect(anyOrder(facedownInArchives(two))).toEqual(
      anyOrder(["ice-wall-1", "ice-wall-2"]),
    );
    expect(two.corp.deck).toEqual(["enigma-1"]);

    // Control: with 5 cards in R&D it may choose none.
    const none = sabotage(sabotage2(times(3, "ice-wall"), times(5, "enigma")));
    expect(anyOrder(facedownInArchives(none))).toEqual(
      anyOrder(["enigma-1", "enigma-2"]),
    );
  });

  it("Time Bomb: trashing the only card in HQ does not end a sabotage 2; the rest comes from the top of R&D (ruling 4; CR 10.12.2)", () => {
    const asked = sabotage2(["ice-wall"], times(5, "enigma"));
    const one = sabotage(asked, "ice-wall-1");
    expect(anyOrder(facedownInArchives(one))).toEqual(
      anyOrder(["ice-wall-1", "enigma-1"]),
    );
    expect(one.corp.deck).toHaveLength(4);

    const none = sabotage(asked);
    expect(anyOrder(facedownInArchives(none))).toEqual(
      anyOrder(["enigma-1", "enigma-2"]),
    );
    expect(none.corp.hand).toEqual(["ice-wall-1"]);

    // Control: with 2 cards in HQ both may come from there.
    const two = sabotage(
      sabotage2(times(2, "ice-wall"), times(5, "enigma")),
      "ice-wall-1",
      "ice-wall-2",
    );
    expect(facedownInArchives(two)).toHaveLength(2);
    expect(two.corp.hand).toEqual([]);
    expect(two.corp.deck).toHaveLength(5);
  });
});

// ---------------------------------------------------------------------------
// Touchstone
// ---------------------------------------------------------------------------

describe("Touchstone (CR 9.6.5b, 8.6.7d, 8.6.7e)", () => {
  const STONE = "touchstone-1";

  it("Touchstone: the Rigging Up that installs it was the turn's first event, so it gets no credit until the first event of the next turn (ruling 1)", () => {
    let s = withRig(
      game({
        grip: ["rigging-up", "touchstone", "sure-gamble", "diesel"],
      }),
      5,
    );
    s = play(s, "rigging-up-1");
    if (s.pendingChoice) s = pick(s, STONE);
    expect(zone(s, STONE)).toBe("runner:installed");
    expect(hosted(s, STONE)).toBe(0);
    s = play(toRunnerAction(s), "sure-gamble-1");
    expect(s.runner.credits).toBe(5 - 5 + 9);
    expect(hosted(s, STONE)).toBe(0);

    s = nextRunnerTurn(s);
    expect(hosted(s, STONE)).toBe(0);
    s = play(s, "diesel-1");
    expect(hosted(s, STONE)).toBe(1);
  });

  it("Touchstone: control, installed before any event was played, it gets a credit for the turn's first (ruling 1)", () => {
    let s = withRig(game({ grip: ["touchstone", "sure-gamble"] }), 5, STONE);
    expect(hosted(s, STONE)).toBe(0);
    s = play(s, "sure-gamble-1");
    expect(hosted(s, STONE)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// WAKE Implant v2A-JRJ
// ---------------------------------------------------------------------------

describe("WAKE Implant v2A-JRJ (CR 9.6.14b, 9.9.5, 9.9.6b)", () => {
  const WAKE = "wake-implant-v2a-jrj-1";
  const MURESH = "muresh-bodysuit-1";

  /** Install it with 2 other cards in the grip, and Muresh Bodysuit installed or not. */
  function install(muresh: boolean): GameState {
    const s = withRig(
      game({
        hq: ["ice-wall"],
        grip: [
          "wake-implant-v2a-jrj",
          "diesel",
          "easy-mark",
          ...(muresh ? ["muresh-bodysuit"] : []),
        ],
      }),
      5,
      ...(muresh ? [MURESH] : []),
    );
    return runnerInstall(s, WAKE);
  }

  /** It is installed and works: a run on HQ gives it a counter. */
  function works(s: GameState): void {
    expect(zone(s, WAKE)).toBe("runner:installed");
    expect(s.runner.credits).toBe(5 - 1);
    expect(power(s, WAKE)).toBe(0);
    s = runOn(toRunnerAction(s), "hq");
    expect(power(s, WAKE)).toBe(1);
  }

  it("WAKE Implant v2A-JRJ: its meat damage can be prevented with Muresh Bodysuit, and it stays installed and works (ruling 1)", () => {
    let s = install(true);
    s = use(s, MURESH);
    if (listed(s, (a) => a.type === "accept_damage"))
      s = must(s, { type: "accept_damage" });
    expect(anyOrder(s.runner.hand)).toEqual(
      anyOrder(["diesel-1", "easy-mark-1"]),
    );
    expect(s.runner.discardPile).toEqual([]);
    works(s);
  });

  it("WAKE Implant v2A-JRJ: control, with nothing to prevent the damage a card is trashed from the grip and it is installed all the same (ruling 1)", () => {
    const s = install(false);
    expect(s.runner.hand).toHaveLength(1);
    expect(s.runner.discardPile).toHaveLength(1);
    works(s);
  });
});
