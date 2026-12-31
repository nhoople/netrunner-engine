/**
 * An installed Corp card's abilities apply only while the card is active,
 * that is, rezzed, and has not lost them.
 *
 * - CR 1.8.3a: "Corp cards that are installed and rezzed" are active;
 *   CR 1.8.4a: "Facedown cards in the play area are also inactive."
 * - CR 9.1.7: "By default, a card's abilities are active if and only if that
 *   card is active." CR 9.1.8a-i list the exceptions. None covers the
 *   abilities below: 9.1.8e lets a card add a cost to steal ITSELF while it
 *   is inactive, not a cost to steal another card, nor a cost to trash it.
 * - CR 9.1.9a: "If an object loses an ability, that ability is completely
 *   ignored."
 *
 * Printed text:
 * - Tucana: "Persistent -> Whenever an agenda is scored or stolen from the
 *   root of this server, you may search R&D for 1 piece of ice. [...]
 *   Install and rez that ice, paying a total of 3[credit] less."
 * - Daniela Jorge Inácio: "As an additional cost to trash this upgrade, the
 *   Runner must add 2 cards from the grip at random to the bottom of the
 *   stack. Persistent -> As an additional cost to steal an agenda from this
 *   server or its root, the Runner must add 2 cards from the grip at random
 *   to the bottom of the stack."
 * - Neutralize All Threats: "The first time each turn you access a card with
 *   a trash cost, reveal it. You must trash that card by paying its trash
 *   cost, if able."
 * - Old Hollywood Grid: "Persistent -> The Runner cannot steal agendas from
 *   this server or its root. Ignore this ability for any agenda the Runner
 *   has a copy of in their score area."
 * - Henry Phillips: "Whenever the Runner breaks a subroutine during a run on
 *   this server, gain 2[credit] if they are tagged."
 * - Light the Fire!: "Run a remote server. During that run, cards in the
 *   root of the attacked server lose all abilities. When that run is
 *   successful, trash all cards in the root of the attacked server."
 * - Echo: "Whenever you rez a piece of harmonic ice, place 1 power counter
 *   on this ice."
 * - Shoot the Moon: "Rez 1 piece of ice for each tag the Runner has,
 *   ignoring all costs."
 * - News Hound: "If a current is active, this ice gains '[subroutine] End the
 *   run.' after its other subroutines."
 * - Wendigo: "While Wendigo has an odd number of advancement tokens on it, it
 *   gains barrier and loses code gate."
 * - Cat's Cradle: "The rez cost of each piece of code gate ice is increased
 *   by 1[credit]."
 * - Transport Monopoly: "Hosted agenda counter: This run cannot be declared
 *   successful." The Runner still breaches the server (CR 6.9.5b).
 *
 * Every game is played by legal actions. The Corp is The Syndicate, whose
 * identity has no abilities, and the agenda stolen is Merger, which has no
 * ability that acts on a steal or a score.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  effectiveIceSubtypes,
  fx,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState, ServerId } from "../../../src/index.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import { accessFromHq, startRunAt } from "../../helpers/setup.js";
import {
  atRunnerAction,
  drive,
  must,
  paidAbility,
  pick,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const TUCANA = "tucana-1";
const DANIELA = "daniela-jorge-inacio-1";
const GRID = "old-hollywood-grid-1";
const HENRY = "henry-phillips-1";
const MERGER = "merger-1";
const ICE_WALL = "ice-wall-1";
const MONOPOLY = "transport-monopoly-1";
const LTF = "light-the-fire-1";
const NAT = "neutralize-all-threats-1";
const CORRODER = "corroder-1";
const VANILLA = "vanilla-1";
const ECHO = "echo-1";
const PULSE = "pulse-1";
const HOUND = "news-hound-1";
const PAYWALL = "paywall-implementation-1";
const WENDIGO = "wendigo-1";
const CRADLE = "cats-cradle-1";
const MEETING = "hacktivist-meeting-1";
const PHAT = "phat-gioan-baotixita";
const POWERS = "the-powers-that-be-1";

const game = (cards: Deal) =>
  newGame({ corpIdentity: "the-syndicate-profit-over-principle", ...cards });

/** Take one action, passing nothing after it, so an access stops where the Runner decides. */
function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
  return result.state;
}

const access = (s: GameState, cardId: string) =>
  step(s, { type: "access_card", cardId });

const mayTake = (s: GameState, type: Action["type"]) =>
  legalActions(s).some((a) => a.type === type);

/**
 * The Corp's first turn: `upgrade` in the root of a new remote, rezzed or
 * not, with Merger in the same root. Then the Runner's first turn: a run on
 * that remote, stopped where the Runner chooses what to access.
 */
function breachWithMerger(
  upgrade: "tucana" | "daniela-jorge-inacio",
  rezzed: boolean,
  grip: string[] = [],
): { s: GameState; server: ServerId } {
  let s = game({
    hq: [upgrade, "merger"],
    rd: ["hedge-fund", "hedge-fund", "ice-wall"],
    grip,
  });
  s = corpInstall(s, `${upgrade}-1`, "new");
  const server = serverOf(s, `${upgrade}-1`);
  s = corpInstall(s, MERGER, { root: server });
  if (rezzed) s = rez(s, `${upgrade}-1`);
  s = startRunAt(endTurn(s), server, "breach", null);
  expect(s.cards[`${upgrade}-1`]!.rezzed).toBe(rezzed);
  return { s, server };
}

/** No choice is open for either player, and R&D is as it was, unseen. */
function expectNothingOffered(before: GameState, after: GameState) {
  expect(
    legalActions(after).filter((a) => a.type === "choose_option"),
    "options offered after the agenda left the root",
  ).toEqual([]);
  for (const seat of ["corp", "runner"] as const) {
    const view = getPublicView(after, seat);
    expect(view.pendingChoice ?? null, `${seat}'s open choice`).toBeNull();
    expect(view.looks, `${seat}'s looks`).toEqual(
      getPublicView(before, seat).looks,
    );
  }
  expect(after.corp.deck).toEqual(before.corp.deck);
}

/** The Corp may search, and installs and rezzes Ice Wall protecting `server`. */
function expectTucanaInstallsIceWall(s: GameState, server: ServerId) {
  expect(getPublicView(s, "corp").pendingChoice?.chooser).toBe("corp");
  expect(s.corp.deck).toContain(ICE_WALL);
  const before = snapshot(s);
  s = pick(pick(s, "search"), ICE_WALL);
  s = pick(s, `install-dest:${server}`);
  // All 3 credits off: Ice Wall costs 0 to install here and 1 to rez.
  if (s.pendingChoice) s = pick(s, "split-install:0");
  expect(s.pendingChoice).toBeNull();
  expectStateDelta(before, s, {
    [`servers.${server}.ice`]: { from: [], to: [ICE_WALL] },
    [`cards.${ICE_WALL}.rezzed`]: { from: false, to: true },
    "corp.deck.length": -1,
  });
}

describe("Tucana offers ice from R&D only while it is rezzed (CR 1.8.3a, 1.8.4a, 9.1.7)", () => {
  it("unrezzed: the Runner steals an agenda from its root and the Corp is offered nothing (CR 9.1.7)", () => {
    const { s: before } = breachWithMerger("tucana", false);
    const s = step(access(before, MERGER), {
      type: "steal_agenda",
      cardId: MERGER,
    });
    expect(s.runner.scoreArea).toEqual([MERGER]);
    expectNothingOffered(before, s);
    // The Runner has not accessed the facedown card (CR 10.2.2a).
    expect(JSON.stringify(getPublicView(s, "runner"))).not.toContain("Tucana");
  });

  it("control, rezzed: the steal lets the Corp install and rez ice from R&D (CR 9.1.7)", () => {
    const { s: before, server } = breachWithMerger("tucana", true);
    const s = step(access(before, MERGER), {
      type: "steal_agenda",
      cardId: MERGER,
    });
    expect(s.runner.scoreArea).toEqual([MERGER]);
    expectTucanaInstallsIceWall(s, server);
  });

  function scoreMerger(rezzed: boolean) {
    let s = game({
      hq: ["tucana", "merger"],
      rd: ["hedge-fund", "hedge-fund", "ice-wall"],
    });
    s = corpInstall(s, TUCANA, "new");
    const server = serverOf(s, TUCANA);
    s = corpInstall(s, MERGER, { root: server });
    if (rezzed) s = rez(s, TUCANA);
    s = advance(s, MERGER);
    s = toCorpAction(endTurn(s));
    s = advance(advance(s, MERGER), MERGER);
    expect(s.cards[TUCANA]!.rezzed).toBe(rezzed);
    const before = snapshot(s);
    s = score(s, MERGER);
    expect(s.corp.scoreArea).toEqual([MERGER]);
    return { before, s, server };
  }

  it("unrezzed: the Corp scores an agenda from its root and is offered nothing (CR 9.1.7)", () => {
    const { before, s } = scoreMerger(false);
    expectNothingOffered(before, s);
    expect(JSON.stringify(getPublicView(s, "runner"))).not.toContain("Tucana");
  });

  it("control, rezzed: the score lets the Corp install and rez ice from R&D (CR 9.1.7)", () => {
    const { s, server } = scoreMerger(true);
    expectTucanaInstallsIceWall(s, server);
  });
});

/** The Runner paid 2 random grip cards to the bottom of the stack for `cardId`. */
function expectTwoGripCardsToStack(before: GameState, after: GameState) {
  expectStateDelta(before, after, {
    "runner.hand.length": -2,
    "runner.deck.length": 2,
  });
  const moved = before.runner.hand.filter(
    (id) => !after.runner.hand.includes(id),
  );
  expect([...after.runner.deck.slice(-2)].sort()).toEqual(moved.sort());
}

function expectGripAndStackUnchanged(before: GameState, after: GameState) {
  expect(after.runner.hand).toEqual(before.runner.hand);
  expect(after.runner.deck).toEqual(before.runner.deck);
}

// The grip is the default card plus the cards dealt here.
const GRIP_OF_3 = ["sure-gamble", "sure-gamble"];

describe("Daniela Jorge Inácio adds a cost to steal only while she is rezzed (CR 1.8.3a, 1.8.4a, 9.1.7)", () => {
  it("unrezzed: an agenda in her root is stolen with no card leaving the grip, and the Runner may not decline (CR 9.1.7, 1.17.3d)", () => {
    const { s } = breachWithMerger("daniela-jorge-inacio", false, GRIP_OF_3);
    expect(s.runner.hand).toHaveLength(3);
    const accessing = access(s, MERGER);
    const after = step(accessing, { type: "steal_agenda", cardId: MERGER });
    expect(after.runner.scoreArea).toEqual([MERGER]);
    expectGripAndStackUnchanged(s, after);
    expect(mayTake(accessing, "finish_access"), "may decline").toBe(false);
  });

  it("control, rezzed: the steal costs 2 random grip cards, and the Runner may decline (CR 9.1.7, 1.16.10a)", () => {
    const { s } = breachWithMerger("daniela-jorge-inacio", true, GRIP_OF_3);
    const accessing = access(s, MERGER);
    expect(mayTake(accessing, "finish_access")).toBe(true);
    const after = step(accessing, { type: "steal_agenda", cardId: MERGER });
    expect(after.runner.scoreArea).toEqual([MERGER]);
    expectTwoGripCardsToStack(s, after);
  });

  it("unrezzed: a Runner with 1 card in the grip can still steal from her root (CR 9.1.7)", () => {
    const { s } = breachWithMerger("daniela-jorge-inacio", false);
    expect(s.runner.hand).toHaveLength(1);
    const accessing = access(s, MERGER);
    const after = step(accessing, { type: "steal_agenda", cardId: MERGER });
    expect(after.runner.scoreArea).toEqual([MERGER]);
    expectGripAndStackUnchanged(s, after);
  });

  /** Daniela in the root of HQ, and the Runner accessing Merger from HQ. */
  function accessMergerInHq(rezzed: boolean) {
    let s = game({ hq: ["daniela-jorge-inacio", "merger"], grip: GRIP_OF_3 });
    s = corpInstall(s, DANIELA, { root: "hq" });
    if (rezzed) s = rez(s, DANIELA);
    s = startRunAt(endTurn(s), "hq", "breach", null);
    expect(s.cards[DANIELA]!.rezzed).toBe(rezzed);
    return accessFromHq(s, MERGER);
  }

  it("unrezzed in the root of HQ: an agenda in HQ is stolen with no card leaving the grip (CR 9.1.7)", () => {
    const s = accessMergerInHq(false);
    const after = step(s, { type: "steal_agenda", cardId: MERGER });
    expect(after.runner.scoreArea).toEqual([MERGER]);
    expectGripAndStackUnchanged(s, after);
  });

  it("control, rezzed in the root of HQ: stealing an agenda in HQ costs 2 random grip cards (CR 9.1.7)", () => {
    const s = accessMergerInHq(true);
    const after = step(s, { type: "steal_agenda", cardId: MERGER });
    expect(after.runner.scoreArea).toEqual([MERGER]);
    expectTwoGripCardsToStack(s, after);
  });

  it("rezzed, with a cost the game cannot carry out: the steal is refused and nothing changes (CR 1.16.10b)", () => {
    const { s } = breachWithMerger("daniela-jorge-inacio", true, GRIP_OF_3);
    const accessing = access(s, MERGER);
    // No printed cost fails once the steal is offered, so one is put here:
    // she is no icebreaker, and her strength cannot be raised.
    accessing.cards[DANIELA]!.stealAdditionalCostFromProtectingServer = fx.do({
      kind: "pump_strength",
      amount: 1,
    });
    const before = snapshot(accessing);
    const r = applyAction(accessing, { type: "steal_agenda", cardId: MERGER });
    expect(r.ok).toBe(false);
    expect(accessing).toEqual(before);
  });

  /**
   * The Runner, with Corroder and Gordian Blade installed, accesses Degree
   * Mill in the root of a remote that Daniela is in, and steals it.
   */
  function stealDegreeMill(rezzed: boolean) {
    const before = accessDegreeMill("daniela-jorge-inacio", rezzed);
    let s = step(before, { type: "steal_agenda", cardId: "degree-mill-1" });
    expect(s.pendingChoice).not.toBeNull();
    // Her cost is paid with Degree Mill's, not after the steal.
    expect(s.runner.hand).toHaveLength(
      before.runner.hand.length - (rezzed ? 2 : 0),
    );
    while (s.pendingChoice) {
      expect(s.runner.scoreArea, "not stolen before its cost is paid").toEqual(
        [],
      );
      const card = s.pendingChoice.options.find((o) =>
        /corroder|gordian/i.test(o.id),
      );
      s = step(s, { type: "choose_option", optionId: card!.id });
    }
    expect(s.runner.scoreArea).toEqual(["degree-mill-1"]);
    expect(s.runner.installed).toEqual([]);
    return { before, s };
  }

  /** The access that `stealDegreeMill` steals in, with `upgrade` for her. */
  function accessDegreeMill(upgrade: string, rezzed: boolean) {
    const id = `${upgrade}-1`;
    let s = game({
      hq: [upgrade, "degree-mill"],
      grip: ["corroder", "gordian-blade", ...GRIP_OF_3],
    });
    s = corpInstall(s, id, "new");
    const server = serverOf(s, id);
    s = corpInstall(s, "degree-mill-1", { root: server });
    if (rezzed) s = rez(s, id);
    s = endTurn(s);
    // Credits to install both programs: how the Runner got them is not
    // under test.
    s.runner.credits = 20;
    s = toRunnerAction(
      runnerInstall(runnerInstall(s, CORRODER), "gordian-blade-1"),
    );
    s = startRunAt(s, server, "breach", null);
    return access(s, "degree-mill-1");
  }

  it("unrezzed: Degree Mill in her root is stolen for its own additional cost alone (CR 9.1.7)", () => {
    const { before, s } = stealDegreeMill(false);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length + 2);
  });

  it("control, rezzed: stealing Degree Mill from her root costs both its own additional cost and hers (CR 1.16.10, 1.16.10b)", () => {
    const { before, s } = stealDegreeMill(true);
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 2);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length + 4);
  });

  it.each([
    [0, false],
    [1, true],
  ])(
    "Degree Mill beside a rezzed Strongbox, with %i clicks left: the steal is offered: %s (CR 1.16.10b)",
    (clicks, offered) => {
      const s = accessDegreeMill("strongbox", true);
      // How the Runner spent the others is not under test.
      s.runner.clicks = clicks;
      expect(legalActions(s).some((a) => a.type === "steal_agenda")).toBe(
        offered,
      );
    },
  );
});

describe("Chronos Protocol selects a card for Obokata Protocol's cost to steal, and another cost takes cards too (CR 1.16.10b, 10.4.3)", () => {
  it.each([
    ["ben-musashi", 6, 0],
    ["daniela-jorge-inacio", 4, 2],
  ])(
    "beside a rezzed %s: all 4 net damage is still suffered before the steal",
    (upgrade, toHeap, toStack) => {
      const id = `${upgrade}-1`;
      let s = newGame({
        corpIdentity: "chronos-protocol-selective-mind-mapping",
        hq: [upgrade, "obokata-protocol"],
        grip: Array<string>(8).fill("sure-gamble"),
      });
      s = corpInstall(s, id, "new");
      const server = serverOf(s, id);
      s = corpInstall(s, "obokata-protocol-1", { root: server });
      s = startRunAt(endTurn(rez(s, id)), server, "breach", null);
      const before = access(s, "obokata-protocol-1");
      s = step(before, { type: "steal_agenda", cardId: "obokata-protocol-1" });
      expect(s.pendingChoice?.chooser).toBe("corp");
      expect(s.runner.scoreArea).toEqual([]);
      // Beside Ben Musashi, his 2 net damage and the agenda's 4 are suffered
      // together, so the Corp selects before any card is trashed. Beside
      // Daniela, her 2 cards have already left the grip.
      const gone =
        before.runner.hand.find((c) => !s.runner.hand.includes(c)) ??
        before.runner.hand[0];
      s = step(s, { type: "choose_option", optionId: `chronos:${gone}` });
      // The engine asks for the steal again here, its cost already paid.
      if (mayTake(s, "steal_agenda")) {
        s = step(s, { type: "steal_agenda", cardId: "obokata-protocol-1" });
      }
      expect(s.runner.scoreArea).toEqual(["obokata-protocol-1"]);
      expect(s.runner.hand).toHaveLength(before.runner.hand.length - 6);
      expect(s.runner.discardPile).toHaveLength(
        before.runner.discardPile.length + toHeap,
      );
      expect(s.runner.deck).toHaveLength(before.runner.deck.length + toStack);
    },
  );
});

/** The Runner accesses Daniela, alone in a remote's root. */
function accessDaniela(rezzed: boolean, grip: string[], withNat = false) {
  let s = game({
    hq: ["daniela-jorge-inacio"],
    grip: withNat ? ["neutralize-all-threats", ...grip] : grip,
  });
  s = corpInstall(s, DANIELA, "new");
  const server = serverOf(s, DANIELA);
  if (rezzed) s = rez(s, DANIELA);
  s = endTurn(s);
  if (withNat) s = toRunnerAction(runnerInstall(s, NAT));
  s = access(startRunAt(s, server, "breach", null), DANIELA);
  expect(s.cards[DANIELA]!.rezzed).toBe(rezzed);
  expect(s.runner.hand).toHaveLength(1 + grip.length);
  return s;
}

const trash: Action = { type: "trash_accessed", cardId: DANIELA };

describe("Daniela Jorge Inácio adds a cost to trash her only while she is rezzed (CR 9.1.7, 9.1.8e)", () => {
  it("unrezzed: trashing her costs 2 credits and no card leaves the grip (CR 9.1.7, 9.1.8e)", () => {
    const s = accessDaniela(false, GRIP_OF_3);
    const after = step(s, trash);
    expectStateDelta(s, after, {
      "runner.credits": -2,
      [`cards.${DANIELA}.zone`]: { to: "corp:archives" },
    });
    expectGripAndStackUnchanged(s, after);
  });

  it("control, rezzed: trashing her costs 2 credits and 2 random grip cards (CR 9.1.7)", () => {
    const s = accessDaniela(true, GRIP_OF_3);
    const after = step(s, trash);
    expectStateDelta(s, after, {
      "runner.credits": -2,
      [`cards.${DANIELA}.zone`]: { to: "corp:archives" },
    });
    expectTwoGripCardsToStack(s, after);
  });

  it("unrezzed: a Runner with 1 card in the grip may trash her for 2 credits (CR 9.1.7, 9.1.8e)", () => {
    const s = accessDaniela(false, []);
    expect(mayTake(s, "trash_accessed"), "the trash is legal").toBe(true);
    const after = step(s, trash);
    expectStateDelta(s, after, {
      "runner.credits": -2,
      [`cards.${DANIELA}.zone`]: { to: "corp:archives" },
    });
    expectGripAndStackUnchanged(s, after);
  });

  it("unrezzed, with Neutralize All Threats: a Runner with 3 grip cards must trash her (CR 9.1.7)", () => {
    // With no choice left, the engine makes the forced trash itself
    // (CR 7.1.5d), and accessDaniela has checked that no grip card left.
    const s = accessDaniela(false, GRIP_OF_3, true);
    expect(mayTake(s, "finish_access"), "the Runner may decline").toBe(false);
    expect(s.cards[DANIELA]!.zone).toBe("corp:archives");
  });

  it("control, rezzed, with Neutralize All Threats: the Runner may decline her additional cost to trash (CR 1.16.10a)", () => {
    const s = accessDaniela(true, GRIP_OF_3, true);
    expect(mayTake(s, "trash_accessed")).toBe(true);
    expect(mayTake(s, "finish_access")).toBe(true);
  });

  it("unrezzed, with Neutralize All Threats: a Runner with 1 grip card must trash her too (CR 9.1.7)", () => {
    // With no choice left, the engine makes the forced trash itself
    // (CR 7.1.5d), and accessDaniela has checked that no grip card left.
    const s = accessDaniela(false, [], true);
    expect(mayTake(s, "finish_access"), "the Runner may decline").toBe(false);
    expect(s.cards[DANIELA]!.zone).toBe("corp:archives");
  });

  it("control, rezzed, with Neutralize All Threats: a Runner with 1 grip card need not trash her (CR 1.16.10b)", () => {
    // With no way to trash her, the engine ends the access itself.
    const s = accessDaniela(true, [], true);
    expect(mayTake(s, "trash_accessed"), "the trash is legal").toBe(false);
    expect(s.cards[DANIELA]!.zone).toMatch(/:root$/);
    expect(s.runner.hand).toHaveLength(1);
  });
});

describe("Daniela Jorge Inácio's additional costs, while she is rezzed, are paid in full or not at all (CR 1.16.10b)", () => {
  it("rezzed: a Runner with 1 card in the grip cannot steal from her root", () => {
    const { s } = breachWithMerger("daniela-jorge-inacio", true);
    expect(s.runner.hand).toHaveLength(1);
    const accessing = access(s, MERGER);
    expect(mayTake(accessing, "finish_access")).toBe(true);
    expect(mayTake(accessing, "steal_agenda"), "the steal is legal").toBe(
      false,
    );
  });

  it("rezzed: a Runner with 1 card in the grip cannot trash her", () => {
    // With no way to trash her, the engine ends the access itself.
    const s = accessDaniela(true, []);
    expect(mayTake(s, "trash_accessed"), "the trash is legal").toBe(false);
    expect(s.cards[DANIELA]!.zone).toMatch(/:root$/);
    expect(s.runner.hand).toHaveLength(1);
  });
});

/** Run `server` with Light the Fire!, or with the basic action. */
function run(s: GameState, server: ServerId, how: "light the fire" | "basic") {
  return act(
    s,
    how === "basic"
      ? { type: "basic_run", serverId: server }
      : {
          type: "use_paid_ability",
          cardId: LTF,
          abilityId: "ltf-run",
          serverId: server,
        },
  );
}

describe("Old Hollywood Grid stops a steal only while it has its abilities (CR 9.1.9a)", () => {
  /**
   * The Runner accesses Merger in the root the rezzed Grid is in. The Corp
   * uses Transport Monopoly so the run is not declared successful: Light the
   * Fire! then trashes nothing, and the Runner still breaches (CR 6.9.5b).
   */
  function accessMergerBesideGrid(how: "light the fire" | "basic") {
    let s = game({
      hq: ["transport-monopoly", "old-hollywood-grid", "merger"],
      grip: ["light-the-fire", "sure-gamble"],
    });
    s = installAndScore(s, MONOPOLY);
    s = toCorpAction(endTurn(s));
    // Credits to rez the Grid: how the Corp got them is not under test.
    s.corp.credits = 10;
    s = corpInstall(s, GRID, "new");
    const server = serverOf(s, GRID);
    s = corpInstall(s, MERGER, { root: server });
    s = rez(s, GRID);
    s = runnerInstall(endTurn(s), LTF);
    s = run(s, server, how);
    s = drive(s, (x) => !!paidAbility(x, MONOPOLY));
    s = must(s, paidAbility(s, MONOPOLY)!);
    s = drive(s, (x) => mayTake(x, "access_card"));
    expect(s.run?.attackedServerId).toBe(server);
    expect(s.servers[server]!.root).toEqual([GRID, MERGER]);
    expect(s.cards[GRID]!.rezzed).toBe(true);
    expect(s.runner.scoreArea).toEqual([]);
    return access(s, MERGER);
  }

  it("during a Light the Fire! run, an agenda in its root may be stolen with no copy in the Runner's score area (CR 9.1.9a)", () => {
    const s = accessMergerBesideGrid("light the fire");
    expect(mayTake(s, "steal_agenda"), "the steal is legal").toBe(true);
    const after = step(s, { type: "steal_agenda", cardId: MERGER });
    expect(after.runner.scoreArea).toEqual([MERGER]);
  });

  it("control, during an ordinary run: the agenda cannot be stolen (CR 1.2.2)", () => {
    const s = accessMergerBesideGrid("basic");
    expect(mayTake(s, "steal_agenda")).toBe(false);
  });
});

describe("Henry Phillips pays only while he is rezzed and has his ability (CR 9.1.7, 9.1.9a)", () => {
  /**
   * The Corp's credits gained from the encounter to the end of a run on
   * Henry's server, in which the tagged Runner breaks Vanilla's subroutine.
   */
  function corpGainFromBreak(rezzed: boolean, how: "light the fire" | "basic") {
    let s = game({
      hq: ["henry-phillips", "vanilla", "red-herrings"],
      grip: ["corroder", "light-the-fire", "sure-gamble"],
    });
    s = corpInstall(s, HENRY, "new");
    const server = serverOf(s, HENRY);
    // Another active card beside him, with no such ability.
    s = rez(
      corpInstall(s, "red-herrings-1", { root: server }),
      "red-herrings-1",
    );
    s = corpInstall(s, VANILLA, { ice: server });
    if (rezzed) s = rez(s, HENRY);
    s = runnerInstall(runnerInstall(endTurn(s), CORRODER), LTF);
    // How the Runner was tagged is not under test.
    s.runner.tags = 1;
    s = run(s, server, how);
    s = drive(s, (x) => mayTake(x, "rez_ice"));
    s = must(s, { type: "rez_ice", cardId: VANILLA });
    s = drive(s, (x) => mayTake(x, "break_subroutine"));
    expect(s.cards[HENRY]!.rezzed).toBe(rezzed);
    const before = s.corp.credits;
    s = must(s, {
      type: "break_subroutine",
      breakerId: CORRODER,
      subIndex: 0,
    });
    if (how === "basic") {
      // Past Vanilla ("End the run."), so its subroutine was broken.
      s = drive(s, (x) => !x.run || mayTake(x, "access_card"));
      expect(mayTake(s, "access_card"), "the Runner breaches").toBe(true);
    }
    s = drive(s, atRunnerAction);
    expect(s.runner.tags).toBe(1);
    return { gain: s.corp.credits - before, s };
  }

  it("rezzed, during a Light the Fire! run: the Corp gains nothing when the tagged Runner breaks a subroutine (CR 9.1.9a)", () => {
    const { gain, s } = corpGainFromBreak(true, "light the fire");
    // Light the Fire! trashed him, so the run got past the ice.
    expect(s.cards[HENRY]!.zone).toBe("corp:archives");
    expect(gain).toBe(0);
  });

  it("control, rezzed, during an ordinary run: the same break gains the Corp 2 credits (CR 9.1.7)", () => {
    expect(corpGainFromBreak(true, "basic").gain).toBe(2);
  });

  it("unrezzed, during an ordinary run: the same break gains the Corp nothing (CR 9.1.7)", () => {
    expect(corpGainFromBreak(false, "basic").gain).toBe(0);
  });
});

describe("Echo gains a power counter only while it is rezzed (CR 9.1.7, 9.6.5b)", () => {
  /**
   * Echo protects R&D, rezzed or not, and the Corp rezzes Pulse, a harmonic
   * ice, on HQ.
   */
  function pulseRezzedBeside(rezzed: boolean) {
    let s = game({ hq: ["echo", "pulse"], grip: ["sure-gamble"] });
    s = corpInstall(s, ECHO, { ice: "rd" });
    s = corpInstall(s, PULSE, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    if (rezzed) {
      s = run(s, "rd", "basic");
      s = drive(s, (x) => mayTake(x, "rez_ice"));
      s = must(s, { type: "rez_ice", cardId: ECHO });
      // Echo's own rez gives it 1 counter, so its subroutine ends the run.
      s = drive(s, atRunnerAction);
    }
    s = run(s, "hq", "basic");
    s = drive(s, (x) => mayTake(x, "rez_ice"));
    s = must(s, { type: "rez_ice", cardId: PULSE });
    expect(s.cards[PULSE]!.rezzed).toBe(true);
    expect(s.cards[ECHO]!.rezzed).toBe(rezzed);
    return s;
  }

  it("unrezzed: rezzing another harmonic ice puts no counter on it (CR 9.1.7)", () => {
    const s = pulseRezzedBeside(false);
    expect(s.cards[ECHO]!.powerCounters ?? 0).toBe(0);
  });

  it("control, rezzed: it gains a counter for the other rez, 2 in all (CR 9.6.5b)", () => {
    const s = pulseRezzedBeside(true);
    expect(s.cards[ECHO]!.powerCounters).toBe(2);
  });

  /** Shoot the Moon, with a tag for each of these, rezzes them in this order. */
  const shootTheMoon = (...order: string[]) => moonShot(order, false);
  /** The same, with Hush hosted on the first Echo. */
  const shootTheMoonWithHush = (...order: string[]) => moonShot(order, true);

  function moonShot(order: string[], hush: boolean) {
    let s = game({
      hq: ["shoot-the-moon", "echo", "echo", "pulse", "vanilla"],
      grip: ["hush"],
    });
    s = corpInstall(s, ECHO, { ice: "rd" });
    s = corpInstall(s, "echo-2", { ice: "archives" });
    s = corpInstall(s, PULSE, { ice: "hq" });
    s = toRunnerAction(endTurn(s));
    if (hush) {
      s = act(s, {
        type: "basic_install",
        cardId: "hush-1",
        destination: { kind: "host_ice", iceId: ECHO },
      });
      expect(s.cards["hush-1"]!.hostId).toBe(ECHO);
      s = toRunnerAction(s);
    }
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, VANILLA, { ice: "rd" });
    // How the Runner was tagged is not under test.
    s.runner.tags = order.length;
    s = act(s, { type: "play_operation", cardId: "shoot-the-moon-1" });
    for (const id of order) s = pick(s, `stm-rez:${id}`);
    expect(s.pendingChoice).toBeNull();
    for (const id of order) expect(s.cards[id]!.rezzed).toBe(true);
    return s;
  }

  it("rezzed together with other harmonic ice by Shoot the Moon, each Echo counts every one, whatever the order (CR 9.12.2a, 9.11.3, 9.6.5b)", () => {
    for (const order of [
      [ECHO, "echo-2", PULSE],
      [PULSE, "echo-2", ECHO],
    ]) {
      const s = shootTheMoon(...order);
      expect(s.cards[ECHO]!.powerCounters, `${order[0]} first`).toBe(3);
      expect(s.cards["echo-2"]!.powerCounters, `${order[0]} first`).toBe(3);
      expect(s.cards[ECHO]!.subroutines).toHaveLength(3);
      expect(s.cards["echo-2"]!.subroutines).toHaveLength(3);
    }
  });

  it("an ice picked earlier that is unrezzed again by the next pick: each option still names only its own ice to the Runner (CR 10.2.3a)", () => {
    let s = game({ hq: ["shoot-the-moon", "echo", "echo", "pulse"] });
    s = corpInstall(s, ECHO, { ice: "rd" });
    s = corpInstall(s, "echo-2", { ice: "archives" });
    s = toCorpAction(endTurn(toRunnerAction(endTurn(s))));
    s = corpInstall(s, PULSE, { ice: "hq" });
    // How the Runner was tagged is not under test.
    s.runner.tags = 3;
    s = act(s, { type: "play_operation", cardId: "shoot-the-moon-1" });
    s = pick(s, `stm-rez:${PULSE}`);
    const labels = () =>
      getPublicView(s, "runner").pendingChoice!.options.map((o) => o.label);
    const before = labels();
    // The two Echoes, and to stop here.
    expect(before).toHaveLength(3);
    // Nor is what unrezzed the ice again.
    Object.assign(s.cards[PULSE]!, { rezzed: false, faceup: false });
    const after = labels();
    expect(after.filter((l) => /Archives/.test(l))).toHaveLength(1);
    expect(after.filter((l) => /R&D/.test(l))).toHaveLength(1);
    expect(after.join()).not.toMatch(/HQ| and /);
    expect(after).toEqual(before);
  });

  it("control, rezzed together with Vanilla, which is not harmonic: Echo counts only its own rez (CR 9.6.5b)", () => {
    expect(shootTheMoon(VANILLA, ECHO).cards[ECHO]!.powerCounters).toBe(1);
  });

  it("control, Vanilla rezzed after Echo: Vanilla, which has no such ability, gets no counter", () => {
    const s = shootTheMoon(ECHO, VANILLA);
    expect(s.cards[VANILLA]!.powerCounters ?? 0).toBe(0);
    expect(s.cards[ECHO]!.powerCounters).toBe(1);
  });

  it("an Echo that Hush has taken the abilities of counts no ice rezzed with it (CR 9.1.9a)", () => {
    const s = shootTheMoonWithHush(PULSE, ECHO);
    expect(s.cards[ECHO]!.powerCounters ?? 0).toBe(0);
  });
});

describe("News Hound gains its subroutine only while it is rezzed (CR 9.1.7)", () => {
  const texts = (s: GameState) =>
    (s.cards[HOUND]!.subroutines ?? []).map((sub) => sub.text);
  const TRACE = "Trace[3]. If successful, give the Runner 1 tag.";

  /** The Runner approaches News Hound on R&D, with a current active or not. */
  function approachHound(current: "corp" | "runner" | null) {
    let s = game({
      hq: ["news-hound", "paywall-implementation"],
      grip: ["hacktivist-meeting"],
    });
    s = corpInstall(s, HOUND, { ice: "rd" });
    if (current === "corp") s = play(s, PAYWALL);
    s = toRunnerAction(endTurn(s));
    if (current === "runner") s = toRunnerAction(play(s, MEETING));
    s = run(s, "rd", "basic");
    s = drive(s, (x) => mayTake(x, "rez_ice"));
    expect(s.cards[HOUND]!.rezzed).toBe(false);
    return s;
  }

  const encounter = (s: GameState) =>
    drive(
      must(s, { type: "rez_ice", cardId: HOUND }),
      (x) => x.run?.encounter?.iceId === HOUND,
    );

  it("unrezzed, approached while a current is active: it has only its printed subroutine (CR 9.1.7)", () => {
    expect(texts(approachHound("corp"))).toEqual([TRACE]);
  });

  it("control, rezzed during that approach: it has End the run after its printed subroutine when encountered (CR 9.1.7, 9.8.3d)", () => {
    const s = encounter(approachHound("corp"));
    expect(texts(s)).toEqual([TRACE, "End the run."]);
    expect(s.run!.encounter!.broken).toEqual([false, false]);
  });

  it("control, rezzed while the Runner's current is active: it has End the run too (CR 9.1.7)", () => {
    const s = encounter(approachHound("runner"));
    expect(texts(s)).toEqual([TRACE, "End the run."]);
  });

  it("control, rezzed with no current active: it is encountered with only its printed subroutine (CR 9.4.2)", () => {
    const s = encounter(approachHound(null));
    expect(texts(s)).toEqual([TRACE]);
    expect(s.run!.encounter!.broken).toEqual([false]);
  });

  it("already rezzed when a current is played: it has End the run from its next approach on, before it is encountered (CR 9.1.7, 9.4.1)", () => {
    let s = encounter(approachHound(null));
    // How the first encounter ends is not under test.
    s = drive(s, (x) => !x.run);
    while (s.pendingChoice) {
      s = drive(pick(s, ""), (x) => !x.run);
    }
    expect(texts(s)).toEqual([TRACE]);
    s = toRunnerAction(play(s, MEETING));
    s = startRunAt(s, "rd", "approach_ice", 0);
    expect(s.run!.encounter ?? null).toBeNull();
    expect(texts(s)).toEqual([TRACE, "End the run."]);
  });
});

describe("Wendigo swaps its subtype only while it is rezzed (CR 9.1.7, 8.1.2e)", () => {
  /**
   * The Runner, with Cat's Cradle installed, approaches an unrezzed Wendigo
   * that has `counters` advancement counters, and the Corp rezzes it.
   */
  function rezWendigo(counters: 0 | 1) {
    let s = game({ hq: ["wendigo"], grip: ["cats-cradle"] });
    s = corpInstall(s, WENDIGO, { ice: "rd" });
    if (counters) s = advance(s, WENDIGO);
    s = runnerInstall(toRunnerAction(endTurn(s)), CRADLE);
    s = run(s, "rd", "basic");
    s = drive(s, (x) => mayTake(x, "rez_ice"));
    const before = s.corp.credits;
    s = must(s, { type: "rez_ice", cardId: WENDIGO });
    const cost = before - s.corp.credits;
    s = drive(s, (x) => x.run?.encounter?.iceId === WENDIGO);
    return { cost, s };
  }

  it("unrezzed with 1 advancement counter: it is still a code gate, so Cat's Cradle makes it cost 3 to rez (CR 9.1.7)", () => {
    expect(rezWendigo(1).cost).toBe(3);
  });

  it("control, unrezzed with no counter: it costs 3 to rez beside Cat's Cradle (CR 1.16.2a)", () => {
    expect(rezWendigo(0).cost).toBe(3);
  });

  it("control, rezzed: with 1 counter it is a barrier and not a code gate, and with none a code gate (CR 9.1.7)", () => {
    const subtypes = (counters: 0 | 1) =>
      [...effectiveIceSubtypes(rezWendigo(counters).s, WENDIGO)].sort();
    expect(subtypes(1)).toEqual(["barrier", "morph"]);
    expect(subtypes(0)).toEqual(["code gate", "morph"]);
  });
});

describe("an asset that acts when an agenda is scored does so only while it is rezzed (CR 1.8.3a, 9.1.7)", () => {
  /** Merger, installed with 3 advancement counters and ready to score, and `assets`. */
  function readyToScore(assets: { id: string; rezzed: boolean }[]) {
    let s = game({
      hq: ["merger", ...assets.map(({ id }) => id.replace(/-\d$/, ""))],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, MERGER, "new");
    // Counters, clicks and credits to build the board in one turn: how the
    // Corp came by them is not under test.
    s.corp.clicks = 10;
    s.corp.credits = 20;
    for (const { id, rezzed } of assets) {
      s = corpInstall(s, id, "new");
      if (rezzed) s = rez(s, id);
      expect(s.cards[id]!.rezzed).toBe(rezzed);
    }
    s = toCorpAction(endTurn(s));
    s.corp.credits = 20;
    return advance(advance(advance(s, MERGER), MERGER), MERGER);
  }

  it("The Powers That Be, unrezzed: nothing is offered (CR 9.1.7)", () => {
    const s = score(readyToScore([{ id: POWERS, rezzed: false }]), MERGER);
    expect(s.corp.scoreArea).toEqual([MERGER]);
    expect(s.pendingChoice ?? null).toBeNull();
  });

  it("control, The Powers That Be, rezzed: the Corp may install a card (CR 9.1.7)", () => {
    const s = score(readyToScore([{ id: POWERS, rezzed: true }]), MERGER);
    expect(s.corp.scoreArea).toEqual([MERGER]);
    expect(s.pendingChoice?.sourceId).toBe(POWERS);
  });

  it("Phật Gioan Baotixita, one rezzed and one not: only the rezzed one does net damage (CR 9.1.7, 10.4.2a)", () => {
    let s = readyToScore([
      { id: `${PHAT}-1`, rezzed: true },
      { id: `${PHAT}-2`, rezzed: false },
    ]);
    const grip = s.runner.hand.length;
    s = score(s, MERGER);
    while (s.pendingChoice) {
      expect(s.pendingChoice.sourceId).toBe(`${PHAT}-1`);
      s = pick(s, "remove-0");
    }
    expect(s.corp.scoreArea).toEqual([MERGER]);
    expect(s.runner.hand).toHaveLength(grip - 1);
  });
});
