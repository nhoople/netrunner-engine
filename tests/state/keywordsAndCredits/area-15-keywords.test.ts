/**
 * Tags, bad publicity, link and sabotage (CR 9.6, 9.9, 10.5, 10.6, 10.7,
 * 10.12), written from the Comprehensive Rules and the printed cards.
 *
 * Every position is played with the game builder (tests/helpers/game.ts).
 * Only pool numbers are set by hand (credits, tags, bad publicity), each time
 * where how the player got them is not what the test is about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import type { Deal } from "../../helpers/game.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runToAccess,
  runnerInstall,
  serverOf,
  startRun,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
  payFromCards,
} from "../../helpers/game.js";
import { newRemote, putCard, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
  paidAbility,
} from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const OUTFIT = "the-outfit-family-owned-and-operated";
const REALITY_PLUS = "nbn-reality-plus";
const JESMINDER = "jesminder-sareen-girl-behind-the-curtain";
const KATE = "kate-mac-mccaffrey-digital-tinker";
const HARISHCHANDRA = "harishchandra-ent-where-youre-the-star";
const ACME = "acme-consulting-the-truth-you-need";

const DECOY = "decoy-1";
const PAPARAZZI = "paparazzi-1";
const CACOPHONY = "cacophony-1";

/**
 * A game with an R&D deep enough for the turns played. The Outfit is the
 * Corp's identity unless a test names another: it does nothing here until the
 * Corp takes bad publicity.
 */
const game = (cards: Deal): GameState =>
  newGame({
    corpIdentity: OUTFIT,
    rd: Array<string>(12).fill("hedge-fund"),
    ...cards,
  });

const atAnyAction = (s: GameState) => atCorpAction(s) || atRunnerAction(s);

/**
 * Play on to `stop`, or to the next choice: tags and damage are accepted, and
 * neither player spends credits on a trace (CR 10.8.2, 10.8.3).
 */
function playOn(s: GameState, stop: (s: GameState) => boolean): GameState {
  const accepts = (x: GameState): Action | undefined => {
    const legal = legalActions(x);
    return (
      legal.find((a) => a.type === "accept_tags") ??
      legal.find((a) => a.type === "accept_damage") ??
      legal.find((a) => a.type === "resolve_trace") ??
      legal.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      legal.find((a) => a.type === "spend_link" && a.amount === 0)
    );
  };
  for (let i = 0; i < 30; i++) {
    s = drive(s, (x) => stop(x) || !!accepts(x));
    const next = accepts(s);
    if (stop(s) || s.pendingChoice || !next) return s;
    s = must(s, next);
  }
  throw new Error(`playOn: no stop at ${s.timingKey}`);
}

/** The labels of the open choice's options; none when nothing is asked. */
const asked = (s: GameState): string[] =>
  s.pendingChoice?.options.map((o) => o.label) ?? [];

/** Run a server with nothing in the way, and play the run to its end. */
function runOut(s: GameState, serverId: ServerId): GameState {
  s = act(toRunnerAction(s), { type: "basic_run", serverId });
  return s.run ? passRun(s) : s;
}

/** Run to an accessed Corp card and trash it, paying its trash cost. */
function accessAndTrash(s: GameState, cardId: string): GameState {
  s = runToAccess(toRunnerAction(s), serverOf(s, cardId), cardId);
  return takeListed(s, { type: "trash_accessed", cardId }).state;
}

/** Play on to where Decoy may be used, or to where that chance has passed. */
const toDecoy = (s: GameState): GameState =>
  drive(
    s,
    (x) => !!paidAbility(x, DECOY) || x.runner.tags > 0 || atAnyAction(x),
  );

/**
 * The Runner is asked before the tag lands, uses Decoy ("[trash]: Prevent 1
 * tag.") and ends up with no tag (CR 9.9.5, 10.5.1).
 */
function expectDecoyPreventsTheTag(s: GameState): void {
  const at = toDecoy(s);
  const decoy = paidAbility(at, DECOY);
  expect(decoy, "Decoy may be used before the tag lands").toBeDefined();
  const after = playOn(must(at, decoy!), (x) => !x.pendingTags);
  expect(after.runner.discardPile).toContain(DECOY);
  expect(after.runner.tags).toBe(0);
}

describe("Cacophony: 'you may remove 2 hosted power counters to sabotage 3' (CR 1.16.1, 1.16.11a, 10.12.1)", () => {
  /** Spend the Runner's clicks and play on to a choice, or the Corp's turn. */
  function endPhase(s: GameState): GameState {
    s = toRunnerAction(s);
    while (s.runner.clicks > 0) {
      s = act(s, { type: "basic_gain_credit" });
      if (s.runner.clicks > 0) s = toRunnerAction(s);
    }
    return drive(s, atCorpAction);
  }

  /** Cacophony with one counter for each Hostile Takeover stolen, one a turn. */
  function withCounters(count: number): GameState {
    let s = game({
      hq: ["hostile-takeover", "hostile-takeover"],
      grip: ["cacophony"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = runnerInstall(endTurn(s), CACOPHONY);
    for (let n = 1; n <= count; n++) {
      if (n > 1) {
        // With 1 counter nothing may be offered; an offer is turned down.
        s = endPhase(s);
        if (s.pendingChoice) s = declineOffer(s);
        s = endTurn(toCorpAction(s));
      }
      s = runOut(s, serverOf(s, `hostile-takeover-${n}`));
    }
    return toRunnerAction(s);
  }

  /** End the action phase and sabotage if it is offered at all. */
  function sabotageIfOffered(s: GameState): GameState {
    s = endPhase(s);
    if (!s.pendingChoice) return s;
    // With too few counters the question can only be declined.
    if (!s.pendingChoice.options.some((o) => o.id === "sabotage"))
      return declineOffer(s);
    s = takeOffer(s, "sabotage");
    // The Corp trashes none from HQ, so all come from the top of R&D.
    return must(s, { type: "resolve_sabotage", hqCardIds: [] });
  }

  it.each([0, 1])(
    "cannot sabotage as the action phase ends with %i hosted power counters, because the 2 cannot all be removed (CR 1.16.1, 1.16.11a)",
    (count) => {
      const before = withCounters(count);
      expect(before.cards[CACOPHONY]!.powerCounters ?? 0).toBe(count);
      const after = sabotageIfOffered(before);
      expect(after.corp.discardPile, "no Corp card is trashed").toEqual([]);
      expect(after.cards[CACOPHONY]!.powerCounters ?? 0).toBe(count);
    },
  );

  it("control: with 2 hosted power counters both are removed and the Corp trashes 3 cards (CR 10.12.1)", () => {
    const before = withCounters(2);
    expect(before.cards[CACOPHONY]!.powerCounters).toBe(2);
    const after = sabotageIfOffered(before);
    expect(after.corp.discardPile).toHaveLength(3);
    expectStateDelta(before, after, {
      [`cards.${CACOPHONY}.powerCounters`]: -2,
    });
  });
});

describe("NBN: Reality Plus: 'the first time each turn the Runner takes a tag' (CR 9.6.5b, 9.9.5b)", () => {
  /** The Runner encounters the first of `count` rezzed Bandwidths on HQ. */
  function atBandwidth(count: 1 | 2, runnerIdentity?: string): GameState {
    let s = game({
      corpIdentity: REALITY_PLUS,
      ...(runnerIdentity ? { runnerIdentity } : {}),
      hq: ["bandwidth", "bandwidth"],
    });
    const ice = ["bandwidth-1", "bandwidth-2"].slice(0, count);
    for (const id of ice) s = corpInstall(s, id, { ice: "hq" });
    return startRun(endTurn(s), "hq", "encounter_ice", 0, { rez: ice });
  }

  /**
   * Take the subroutines' tags until the Corp is asked something or the
   * Runner is past the ice; a second Bandwidth is rezzed on the way.
   */
  function throughTheIce(s: GameState): GameState {
    for (let i = 0; i < 10; i++) {
      const rezIce = (x: GameState) =>
        legalActions(x).find((a) => a.type === "rez_ice");
      s = playOn(
        s,
        (x) => !!rezIce(x) || !x.run || x.timingKey === "run.success",
      );
      const next = s.pendingChoice ? undefined : rezIce(s);
      if (!next) return s;
      s = must(s, next);
    }
    throw new Error(`throughTheIce: no stop at ${s.timingKey}`);
  }

  it("a second tag in the turn is the first one taken when Jesminder Sareen prevented the one before it: the Corp may gain 2 credits (CR 9.9.5b, 9.6.5b)", () => {
    const at = throughTheIce(atBandwidth(2, JESMINDER));
    expect(
      asked(at),
      "the Corp chooses between 2 credits and 2 cards",
    ).toContainEqual(expect.stringMatching(/gain 2/i));
    expect(at.runner.tags).toBe(1);
    expectStateDelta(at, takeOffer(at, "ain 2"), { "corp.credits": 2 });
  });

  it("control: with no prevention, the first tag of the turn lets the Corp gain 2 credits", () => {
    const at = throughTheIce(atBandwidth(1));
    expect(at.runner.tags).toBe(1);
    expect(asked(at)).toContainEqual(expect.stringMatching(/gain 2/i));
    expectStateDelta(at, takeOffer(at, "ain 2"), { "corp.credits": 2 });
  });

  it("control: a tag Jesminder Sareen prevents was not taken, so the Corp gets nothing (CR 9.9.5b)", () => {
    const start = atBandwidth(1, JESMINDER);
    const at = throughTheIce(start);
    expect(asked(at)).toEqual([]);
    expect(at.runner.tags).toBe(0);
    expect(at.corp.credits).toBe(start.corp.credits);
  });

  /** Arruaceiras Crew's "Take 1 tag:" is used against a Bandwidth. */
  function crewUsed(): GameState {
    let s = game({
      corpIdentity: REALITY_PLUS,
      hq: ["bandwidth"],
      grip: ["arruaceiras-crew"],
    });
    s = corpInstall(s, "bandwidth-1", { ice: "hq" });
    s = runnerInstall(endTurn(s), "arruaceiras-crew-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bandwidth-1"] });
    const crew = paidAbility(s, "arruaceiras-crew-1");
    if (!crew) throw new Error("Arruaceiras Crew is not usable");
    return takeListed(s, crew).state;
  }

  it("a tag taken to pay for Arruaceiras Crew is the first tag taken this turn: the Corp may gain 2 credits (CR 10.5.1, 9.6.5b)", () => {
    const s = crewUsed();
    expect(s.runner.tags, "the cost was paid").toBe(1);
    const at = playOn(s, (x) => !!x.pendingChoice || x.runner.tags > 1);
    expect(asked(at)).toContainEqual(expect.stringMatching(/gain 2/i));
    expect(at.runner.tags, "asked before Bandwidth gives its tag").toBe(1);
    expectStateDelta(at, takeOffer(at, "ain 2"), { "corp.credits": 2 });
  });
});

describe("'If you are tagged, trash this resource' is checked at every checkpoint (CR 9.6.7, 10.5.2)", () => {
  const resources = [
    ["Rachel Beckman", "rachel-beckman"],
    ["Zona Sul Shipping", "zona-sul-shipping"],
  ] as const;

  /** The Runner's first turn, with credits to install any of these. */
  function runnerTurn(card: string): GameState {
    const s = endTurn(
      game({ hq: ["bandwidth"], grip: [card, "decoy", "paparazzi"] }),
    );
    // Rachel Beckman costs 8.
    s.runner.credits = 20;
    return s;
  }

  it.each(resources)(
    "%s installed while the Runner has a tag is trashed at once (CR 9.6.7)",
    (_title, card) => {
      const s = runnerTurn(card);
      s.runner.tags = 1; // How the Runner got it is not the subject.
      const after = runnerInstall(s, `${card}-1`);
      expect(after.runner.discardPile).toContain(`${card}-1`);
      expect(after.runner.installed).not.toContain(`${card}-1`);
    },
  );

  it.each(resources)(
    "control: %s installed by a Runner with no tag stays installed",
    (_title, card) => {
      const after = toRunnerAction(
        runnerInstall(runnerTurn(card), `${card}-1`),
      );
      expect(after.runner.installed).toContain(`${card}-1`);
    },
  );

  /** `card` and Decoy are installed, and Bandwidth is about to give a tag. */
  function tagComing(card: string): GameState {
    let s = game({ hq: ["bandwidth"], grip: [card, "decoy"] });
    s = endTurn(corpInstall(s, "bandwidth-1", { ice: "hq" }));
    s.runner.credits = 20; // Rachel Beckman costs 8.
    s = runnerInstall(s, DECOY);
    s = runnerInstall(s, `${card}-1`);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bandwidth-1"] });
    s = toDecoy(s);
    expect(paidAbility(s, DECOY), "Decoy may be used").toBeDefined();
    return s;
  }

  it.each(resources)(
    "%s is trashed when a tag lands that the Runner chose not to prevent with Decoy (CR 9.6.7, 9.9.5)",
    (_title, card) => {
      const after = must(tagComing(card), { type: "accept_tags" });
      expect(after.runner.tags).toBe(1);
      expect(after.runner.discardPile).toContain(`${card}-1`);
    },
  );

  it.each(resources)(
    "control: %s stays installed when Decoy prevents that tag",
    (_title, card) => {
      const s = tagComing(card);
      const after = must(s, paidAbility(s, DECOY)!);
      expect(after.runner.tags).toBe(0);
      expect(after.runner.discardPile).toContain(DECOY);
      expect(after.runner.installed).toContain(`${card}-1`);
    },
  );

  it.each(resources)(
    "%s is trashed when Paparazzi arrives, which makes the Runner tagged with 0 tags (CR 9.6.7, 10.5.2, 1.2.1)",
    (_title, card) => {
      let s = runnerInstall(runnerTurn(card), `${card}-1`);
      s = runnerInstall(s, PAPARAZZI);
      expect(s.runner.tags).toBe(0);
      expect(s.runner.discardPile).toContain(`${card}-1`);
    },
  );
});

describe("a tag given by any card may be prevented with Decoy (CR 10.5.1, 9.9.5)", () => {
  it("Better Citizen Program: the tag for the first icebreaker installed this turn", () => {
    let s = game({
      hq: ["better-citizen-program"],
      grip: ["decoy", "corroder"],
    });
    s.corp.credits = 20; // To advance the agenda four times.
    s = endTurn(installAndScore(s, "better-citizen-program-1"));
    s = runnerInstall(runnerInstall(s, DECOY), "corroder-1");
    expectDecoyPreventsTheTag(takeOffer(s, "Give the Runner 1 tag"));
  });

  /** Public Access Plaza, rezzed, is trashed by the Runner. */
  function plazaTrashed(threat2: boolean): GameState {
    let s = game({
      hq: ["project-vitruvius", "public-access-plaza"],
      grip: ["decoy"],
    });
    s.corp.credits = 20; // To advance the agenda three times.
    if (threat2) {
      s = toCorpAction(endTurn(installAndScore(s, "project-vitruvius-1")));
    }
    s = corpInstall(s, "public-access-plaza-1", "new");
    s = endTurn(rez(s, "public-access-plaza-1"));
    return accessAndTrash(runnerInstall(s, DECOY), "public-access-plaza-1");
  }

  it("Public Access Plaza: the tag for trashing it at threat 2", () => {
    expectDecoyPreventsTheTag(plazaTrashed(true));
  });

  it("control: Public Access Plaza gives no tag below threat 2", () => {
    const at = toDecoy(plazaTrashed(false));
    expect(atRunnerAction(at)).toBe(true);
    expect(at.runner.tags).toBe(0);
    expect(at.runner.installed).toContain(DECOY);
  });

  it("Overseer Matrix: the tag the Corp pays 1 credit for when a card is trashed from its server", () => {
    let s = game({ hq: ["overseer-matrix", "pad-campaign"], grip: ["decoy"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "overseer-matrix-1", {
      root: serverOf(s, "pad-campaign-1"),
    });
    s = endTurn(rez(s, "overseer-matrix-1"));
    s = accessAndTrash(runnerInstall(s, DECOY), "pad-campaign-1");
    const before = snapshot(s);
    s = takeOffer(s, "Pay 1");
    expectStateDelta(before, s, { "corp.credits": -1 });
    expectDecoyPreventsTheTag(s);
  });
});

describe("after Overseer Matrix's offer, the breach goes on (CR 7.1.7, 7.3.4)", () => {
  it.each([
    ["Pay 1", 1],
    ["Decline", 0],
  ] as const)(
    "the Corp answers '%s' when PAD Campaign is trashed from its server: the Runner next accesses Overseer Matrix and has %i tags (CR 7.1.7, 7.3.4)",
    (answer, tags) => {
      let s = game({ hq: ["overseer-matrix", "pad-campaign"] });
      s = corpInstall(s, "pad-campaign-1", "new");
      s = corpInstall(s, "overseer-matrix-1", {
        root: serverOf(s, "pad-campaign-1"),
      });
      s = endTurn(rez(s, "overseer-matrix-1"));
      s.runner.credits = 10; // To trash both, so each access stops for them.
      s = takeOffer(accessAndTrash(s, "pad-campaign-1"), answer);
      expect(legalActions(s)).not.toEqual([]);
      s = playOn(s, (x) => x.run?.accessingCardId === "overseer-matrix-1");
      expect(s.run?.accessingCardId).toBe("overseer-matrix-1");
      expect(s.runner.tags).toBe(tags);
    },
  );
});

describe("'the first time each turn' counts what happened before the card arrived (CR 9.3.2b, 9.6.5b, 9.6.5c)", () => {
  it("Nga installed after a successful run: the next successful run this turn is not the first, so no sabotage is offered (CR 9.6.5c)", () => {
    let s = runOut(endTurn(game({ grip: ["nga"] })), "archives");
    s = runOut(runnerInstall(s, "nga-1"), "archives");
    expect(asked(s)).toEqual([]);
    expect(s.cards["nga-1"]!.powerCounters).toBe(3);
  });

  it("control: Nga installed before the turn's first successful run may remove a counter to sabotage 1", () => {
    let s = runnerInstall(endTurn(game({ grip: ["nga"] })), "nga-1");
    s = runOut(s, "archives");
    expect(asked(s)).toContainEqual(expect.stringMatching(/sabotage 1/i));
  });

  /** Two Public Access Plazas are trashed in one turn. */
  function twoTrashed(cacophonyFirst: boolean): GameState {
    const [one, two] = ["public-access-plaza-1", "public-access-plaza-2"];
    let s = game({
      hq: ["public-access-plaza", "public-access-plaza"],
      grip: ["cacophony"],
    });
    s = corpInstall(corpInstall(s, one!, "new"), two!, "new");
    s = endTurn(s);
    s.runner.credits = 10; // Cacophony costs 3 and each trash 2.
    if (cacophonyFirst) s = runnerInstall(s, CACOPHONY);
    s = toRunnerAction(accessAndTrash(s, one!));
    if (!cacophonyFirst) s = runnerInstall(s, CACOPHONY);
    s = toRunnerAction(accessAndTrash(s, two!));
    expect(s.corp.discardPile).toHaveLength(2);
    return s;
  }

  it("Cacophony installed after a trashed Corp card: the second one trashed this turn places no counter (CR 9.6.5c)", () => {
    expect(twoTrashed(false).cards[CACOPHONY]!.powerCounters ?? 0).toBe(0);
  });

  it("control: Cacophony installed before both gets 1 counter, for the first", () => {
    expect(twoTrashed(true).cards[CACOPHONY]!.powerCounters).toBe(1);
  });
});

describe("the Runner's link is their base link plus the link of their installed cards (CR 2.9.1, 2.9.2, 10.7.1)", () => {
  const link = (s: GameState) => getPublicView(s, "runner").self.link;

  /** Kate's first turn, Cerebral Static active or not, and Ice Wall on HQ. */
  function kate(cerebralStatic: boolean): GameState {
    let s = game({
      hq: ["cerebral-static", "ice-wall"],
      grip: ["corroder", "security-nexus"],
      runnerIdentity: KATE,
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    if (cerebralStatic) s = play(s, "cerebral-static-1");
    s = endTurn(s);
    s.runner.credits = 20; // Security Nexus costs 8.
    return s;
  }

  it("Cerebral Static takes Kate's printed abilities, not her base link: her link is 1 before and after a card with no link is installed (CR 2.9.2, 9.1.9a)", () => {
    const s = kate(true);
    const before = link(s);
    const after = runnerInstall(s, "corroder-1");
    expectStateDelta(s, after, { "runner.credits": -2 }); // No discount.
    expect([before, link(after)]).toEqual([1, 1]);
  });

  /**
   * Corroder and Security Nexus (+1 link) are installed, and at Ice Wall the
   * Runner has the Corp trace[5]. The Corp spends nothing and the Runner 3.
   */
  function nexusTrace(cerebralStatic: boolean): GameState {
    let s = runnerInstall(kate(cerebralStatic), "corroder-1");
    s = runnerInstall(s, "security-nexus-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = takeOffer(s, "nexus-trace");
    s = act(s, { type: "boost_trace", credits: 0 });
    s = act(s, { type: "spend_link", amount: 3 });
    return playOn(s, (x) => !x.trace);
  }

  const noTag = (cerebralStatic: boolean): void => {
    const after = nexusTrace(cerebralStatic);
    expect(after.runner.tags).toBe(0);
    expect(getPublicView(after, "runner").run).not.toBeNull();
  };

  it("under Cerebral Static, Kate's base link 1, Security Nexus's 1 and 3 credits match trace strength 5: no tag, and the run goes on (CR 10.8.3, 10.8.4)", () => {
    noTag(true);
  });

  it.each([["control: without Cerebral Static", false]])(
    "%s, Kate's base link 1, Security Nexus's 1 and 3 credits match trace strength 5: no tag, and the run goes on (CR 10.8.3, 10.8.4)",
    (_when, cerebralStatic) => noTag(cerebralStatic),
  );

  /** Maxwell James (+1 link) is installed; Malia is rezzed on `chosen`. */
  function maliaOn(chosen: string): GameState {
    let s = game({
      hq: ["malia-z0l0k4"],
      grip: ["maxwell-james", "daily-casts"],
    });
    s = endTurn(corpInstall(s, "malia-z0l0k4-1", "new"));
    s.runner.credits = 10; // For both resources and Malia's trash cost.
    s = runnerInstall(s, "maxwell-james-1");
    s = runnerInstall(s, "daily-casts-1");
    expect(link(s)).toBe(1);
    return takeOffer(rez(s, "malia-z0l0k4-1"), `malia:${chosen}`);
  }

  it("Malia Z0L0K4 choosing Maxwell James takes away his +1 link at once (CR 10.7.1, 9.1.9a)", () => {
    expect(link(maliaOn("maxwell-james-1"))).toBe(0);
  });

  it("Maxwell James's +1 link is back once Malia Z0L0K4 is trashed (CR 10.7.1, 9.1.9a)", () => {
    const blanked = maliaOn("maxwell-james-1");
    const after = accessAndTrash(blanked, "malia-z0l0k4-1");
    expect(after.corp.discardPile).toContain("malia-z0l0k4-1");
    expect([link(blanked), link(after)]).toEqual([0, 1]);
  });

  it("control: Malia Z0L0K4 choosing Daily Casts leaves Maxwell James's +1 link", () => {
    expect(link(maliaOn("daily-casts-1"))).toBe(1);
  });
});

describe("a Runner with 0 tags and Paparazzi ('You are tagged.') is tagged (CR 10.5.2, 1.2.1)", () => {
  type How = "Paparazzi" | "a tag" | "neither";

  /** On the Runner's turn, make them tagged by Paparazzi, a tag, or not at all. */
  function tagged(s: GameState, how: How): GameState {
    if (how === "Paparazzi") return runnerInstall(s, PAPARAZZI);
    if (how === "a tag") s.runner.tags = 1; // Its source is not the subject.
    return s;
  }

  const harishchandra = (how: How, open: boolean): void => {
    const s = tagged(
      endTurn(game({ corpIdentity: HARISHCHANDRA, grip: ["paparazzi"] })),
      how,
    );
    const seen = getPublicView(s, "corp").opponent;
    expect(seen.handCount).toBeGreaterThan(0);
    expect(seen.revealedHand?.length ?? 0).toBe(open ? seen.handCount : 0);
  };

  it("Harishchandra Ent. reveals the grip to the Corp with Paparazzi (CR 10.5.2)", () => {
    harishchandra("Paparazzi", true);
  });

  it.each<[string, How, boolean]>([
    ["control: reveals", "a tag", true],
    ["control: does not reveal", "neither", false],
  ])("Harishchandra Ent. %s the grip to the Corp with %s", (_what, how, open) =>
    harishchandra(how, open),
  );

  const marketResearch = (how: How, points: number): void => {
    let s = game({ hq: ["market-research"], grip: ["paparazzi"] });
    s.corp.credits = 20; // To advance it four times.
    s = tagged(endTurn(s), how);
    s = installAndScore(s, "market-research-1");
    expect(getPublicView(s, "corp").self.scorePoints).toBe(points);
  };

  it("Market Research scored against a Runner with Paparazzi is worth 3 points (CR 10.5.2)", () => {
    marketResearch("Paparazzi", 3);
  });

  it.each<[string, How, number]>([
    ["control: ", "a tag", 3],
    ["control: ", "neither", 2],
  ])(
    "%sMarket Research scored against a Runner with %s is worth %i points",
    (_what, how, points) => marketResearch(how, points),
  );

  /** The Runner accesses Quantum Predictive Model, alone in a remote. */
  function modelAccessed(how: How) {
    const agenda = "quantum-predictive-model-1";
    let s = game({ hq: ["quantum-predictive-model"], grip: ["paparazzi"] });
    s = tagged(endTurn(corpInstall(s, agenda, "new")), how);
    s = runOut(s, serverOf(s, agenda));
    const areas = { corp: s.corp.scoreArea, runner: s.runner.scoreArea };
    return { s, agenda, areas };
  }

  it.skip("Quantum Predictive Model accessed by a Runner with Paparazzi is added to the Corp's score area (filed, area 11, CR 4.1.1c, 4.1.2b)", () => {
    const { agenda, areas } = modelAccessed("Paparazzi");
    expect(areas).toEqual({ corp: [agenda], runner: [] });
  });

  it.skip("Quantum Predictive Model accessed by a Runner with a tag moves to the Corp's score area and is no longer in its server (filed, area 11, CR 4.1.1c, 4.1.2b)", () => {
    const { s, agenda, areas } = modelAccessed("a tag");
    expect(areas).toEqual({ corp: [agenda], runner: [] });
    expect(
      Object.values(s.servers).flatMap((server) => server.root),
      "it has left the remote",
    ).not.toContain(agenda);
  });

  it("Quantum Predictive Model accessed in HQ by a Runner with a tag moves from HQ to the Corp's score area", () => {
    const agenda = "quantum-predictive-model-1";
    let s = game({ hq: ["quantum-predictive-model"], grip: ["paparazzi"] });
    s = tagged(endTurn(s), "a tag");
    setZone(s, "corp:hq", [agenda]);
    s = runOut(s, "hq");
    expect(s.corp.scoreArea).toEqual([agenda]);
    expect(s.runner.scoreArea).toEqual([]);
    expect(s.corp.hand).not.toContain(agenda);
  });

  it("control: Quantum Predictive Model accessed by a Runner who is not tagged is stolen", () => {
    const { agenda, areas } = modelAccessed("neither");
    expect(areas).toEqual({ corp: [], runner: [agenda] });
  });

  const threedee = (how: How, gain: number): void => {
    let s = game({ hq: ["reality-threedee"], grip: ["paparazzi"] });
    s = rez(corpInstall(s, "reality-threedee-1", "new"), "reality-threedee-1");
    s = tagged(endTurn(s), how);
    expectStateDelta(s, toCorpAction(s), { "corp.credits": gain });
  };

  it("Reality Threedee, as the Corp's turn begins against a Runner with Paparazzi, gains 2 credits (CR 10.5.2)", () => {
    threedee("Paparazzi", 2);
  });

  it.each<[string, How, number]>([
    ["control: ", "a tag", 2],
    ["control: ", "neither", 1],
  ])(
    "%sReality Threedee, as the Corp's turn begins against a Runner with %s, gains %i credits",
    (_what, how, gain) => threedee(how, gain),
  );

  const ipEnforcement = (how: How, counters: number): void => {
    const agenda = "hostile-takeover-1";
    let s = game({
      hq: ["hostile-takeover", "ip-enforcement"],
      grip: ["paparazzi"],
    });
    s = tagged(endTurn(corpInstall(s, agenda, "new")), how);
    s = runOut(s, serverOf(s, agenda));
    expect(s.runner.scoreArea).toEqual([agenda]);
    s = toCorpAction(s);
    s.runner.tags = 1; // The tag to pay with; its source is not the subject.
    s = play(s, "ip-enforcement-1");
    s = act(s, { type: "choose_option", optionId: "play-cost-x:1" });
    expect(s.runner.tags, "the cost was paid").toBe(0);
    expect(s.cards[agenda]!.zone).toMatch(/^server:remote-\d+:root$/);
    expect(s.cards[agenda]!.advancementCounters ?? 0).toBe(counters);
  };

  it("IP Enforcement removing the Runner's only tag, with Paparazzi left making them tagged, places 1 advancement counter on the agenda (CR 10.5.2)", () => {
    ipEnforcement("Paparazzi", 1);
  });

  it.each<[string, How, number]>([["control: ", "neither", 0]])(
    "%sIP Enforcement removing the Runner's only tag, with %s left making them tagged, places %i advancement counters on the agenda",
    (_what, how, counters) => ipEnforcement(how, counters),
  );

  const droneScreen = (how: How, damage: number): void => {
    let s = game({
      hq: ["drone-screen"],
      grip: ["paparazzi", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "drone-screen-1", { root: "hq" });
    s = tagged(endTurn(rez(s, "drone-screen-1")), how);
    s = toRunnerAction(s);
    const grip = s.runner.hand.length;
    // Trace[3] against link 0, with neither player spending.
    s = must(s, { type: "basic_run", serverId: "hq" });
    s = playOn(s, (x) => !x.run || x.run.phase !== "initiation");
    expect(grip - s.runner.hand.length).toBe(damage);
  };

  it("Drone Screen's trace as a run on its server begins, against a Runner with Paparazzi, does 1 meat damage that cannot be prevented (CR 10.5.2)", () => {
    droneScreen("Paparazzi", 1);
  });

  it.each<[string, How, number]>([
    ["control: ", "a tag", 1],
    ["control: ", "neither", 0],
  ])(
    "%sDrone Screen's trace as a run on its server begins, against a Runner with %s, does %i meat damage that cannot be prevented",
    (_what, how, damage) => droneScreen(how, damage),
  );
});

describe("bad publicity the Corp takes, however it is given (CR 10.6.1, 9.9.5)", () => {
  /**
   * Luana Campos holds 2 of the Corp's bad publicity, hosted over two turns,
   * and the Runner trashes her. The states before and after.
   */
  function luanaTrashed(broadcastSquare: boolean) {
    const luana = "luana-campos-1";
    let s = game({ hq: ["luana-campos", "broadcast-square"] });
    // Where the 2 bad publicity came from is not the subject; the credits pay
    // for the rezzes.
    s.corp.badPublicity = 2;
    s.corp.credits = 20;
    s = rez(corpInstall(s, luana, "new"), luana);
    if (broadcastSquare) {
      s = corpInstall(s, "broadcast-square-1", "new");
      s = rez(s, "broadcast-square-1");
    }
    for (let i = 0; i < 2; i++) s = takeOffer(toTurnBeginChoice(s, "corp"));
    s = runToAccess(endTurn(s), serverOf(s, luana), luana);
    expect(s.corp.badPublicity ?? 0, "both are hosted").toBe(0);
    const before = snapshot(s);
    s = takeListed(s, { type: "trash_accessed", cardId: luana }).state;
    const after = playOn(s, atRunnerAction);
    expect(after.corp.discardPile).toContain(luana);
    return { before, after };
  }

  it("trashing Luana Campos makes the Corp take the 2 bad publicity hosted on her, so The Outfit gains 3 credits (CR 10.6.1)", () => {
    const { before, after } = luanaTrashed(false);
    expectStateDelta(before, after, {
      "corp.badPublicity": 2,
      "corp.credits": 3,
    });
  });

  it("Broadcast Square traces when the Corp would take Luana Campos's bad publicity, and a successful trace prevents all of it (CR 9.9.5, 9.9.5b, 10.8.4)", () => {
    // Trace[3] against link 0, with neither player spending.
    const { before, after } = luanaTrashed(true);
    expect(after.corp.badPublicity ?? 0).toBe(0);
    expect(after.corp.credits).toBe(before.corp.credits);
  });

  it("control: The Outfit gains 3 credits when Reality Threedee gives the Corp 1 bad publicity", () => {
    const s = corpInstall(
      game({ hq: ["reality-threedee"] }),
      "reality-threedee-1",
      "new",
    );
    expectStateDelta(s, toCorpAction(rez(s, "reality-threedee-1")), {
      "corp.credits": 3,
    });
  });

  const operations = [
    ["Neural EMP (gray ops)", "neural-emp"],
    ["Punitive Counterstrike (black ops)", "punitive-counterstrike"],
  ] as const;

  /** Tallie Perrault's offer is open after `operation` resolved and was trashed. */
  function tallieOffered(operation: string): GameState {
    let s = game({
      hq: [operation],
      grip: [
        "tallie-perrault",
        "decoy",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = endTurn(s);
    s = runnerInstall(runnerInstall(s, "tallie-perrault-1"), DECOY);
    // Neural EMP needs a run in the Runner's last turn.
    s = endTurn(runOut(s, "archives"));
    s = playOn(play(s, `${operation}-1`), atCorpAction);
    expect(asked(s)).not.toEqual([]);
    expect(s.corp.discardPile).toContain(`${operation}-1`);
    return s;
  }

  it.each(operations)(
    "Tallie Perrault giving the Corp 1 bad publicity after %s makes The Outfit gain 3 credits (CR 10.6.1)",
    (_title, operation) => {
      const s = tallieOffered(operation);
      const after = playOn(
        takeOffer(s),
        (x) => atCorpAction(x) && !x.pendingTags,
      );
      expect(after.corp.badPublicity).toBe(1);
      expect(after.runner.tags).toBe(1);
      expect(after.corp.credits - s.corp.credits).toBe(3);
    },
  );

  it("Tallie Perrault's bad publicity and tag are one instruction: the tag comes, and may be prevented with Decoy, before Raymond Flint's breach (CR 9.11.1, 10.3.5)", () => {
    const s = tallieOffered("neural-emp");
    putCard(s, "raymond-flint", "runner:installed");
    const after = takeOffer(s);
    expect(after.corp.badPublicity).toBe(1);
    expect(after.pendingTags).toBeTruthy();
    expect(after.pendingStandaloneBreach).toBeFalsy();
  });

  it.each(operations)(
    "the tag Tallie Perrault takes after %s may be prevented with Decoy (CR 10.5.1, 9.9.5)",
    (_title, operation) => {
      expectDecoyPreventsTheTag(takeOffer(tallieOffered(operation)));
    },
  );
});

describe("Acme Consulting's additional tag counts for a card that counts tags (CR 10.5.2, 1.2.1)", () => {
  /** Resistor's strength as the Corp sees it while the Runner encounters it. */
  function resistorStrength(corpIdentity: string, behind: boolean) {
    let s = game({ corpIdentity, hq: ["resistor", "ice-wall"] });
    s = corpInstall(s, "resistor-1", { ice: "hq" });
    if (behind) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = startRun(endTurn(s), "hq", "encounter_ice", behind ? 1 : 0, {
      rez: ["resistor-1"],
    });
    expect(s.runner.tags).toBe(0);
    const hq = getPublicView(s, "corp").servers.find((x) => x.id === "hq")!;
    return hq.ice[behind ? 1 : 0]!.strength;
  }

  it("Resistor ('+1 strength for each tag the Runner has') has strength 1 while encountered as the outermost ice by a Runner with 0 tags", () => {
    expect(resistorStrength(ACME, false)).toBe(1);
  });

  it.each([
    ["behind another piece of ice", ACME, true],
    ["outermost, with another Corp identity", OUTFIT, false],
  ])("control: Resistor %s has strength 0", (_where, identity, behind) => {
    expect(resistorStrength(identity, behind)).toBe(0);
  });

  it("Resistor protecting a remote server, encountered as its outermost ice, has strength 1 (CR 6.2)", () => {
    let s = game({ corpIdentity: ACME, hq: ["ice-wall"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    const remote = newRemote(s);
    putCard(s, "resistor", `server:${remote}:ice`);
    s = startRun(endTurn(s), remote, "encounter_ice", 0, {
      rez: ["resistor-1"],
    });
    const view = getPublicView(s, "corp").servers.find((x) => x.id === remote)!;
    expect(view.ice[0]!.strength).toBe(1);
  });

  it("control: Resistor has strength 0 while Direct Access makes Acme Consulting lose its abilities", () => {
    let s = game({
      corpIdentity: ACME,
      hq: ["resistor"],
      grip: ["direct-access"],
    });
    s = toRunnerAction(endTurn(corpInstall(s, "resistor-1", { ice: "hq" })));
    s = act(s, {
      type: "play_event",
      cardId: "direct-access-1",
      serverId: "hq",
    });
    s = walk(s, (x) => x.run?.phase === "encounter_ice", {
      rez: ["resistor-1"],
    });
    const hq = getPublicView(s, "corp").servers.find((x) => x.id === "hq")!;
    expect(hq.ice[0]!.strength).toBe(0);
  });
});

describe("Net Analytics: 'whenever the Runner avoids or removes 1 or more tags, you may draw 1 card' (CR 9.6.1, 1.14.5a)", () => {
  /** Net Analytics is rezzed, on the Runner's first turn. */
  function analytics(cards: Deal): GameState {
    let s = game({ ...cards, hq: ["net-analytics", ...(cards.hq ?? [])] });
    s = corpInstall(s, "net-analytics-1", "new");
    return endTurn(rez(s, "net-analytics-1"));
  }

  /** The Corp is asked, takes the offer, and draws 1 card. */
  function expectDraw(s: GameState): void {
    const at = playOn(s, atAnyAction);
    expect(at.runner.tags, "the tags were removed").toBeLessThan(2);
    expect(asked(at)).toContainEqual(expect.stringMatching(/draw 1/i));
    const after = takeOffer(at, "Draw 1");
    expect(after.corp.hand).toHaveLength(at.corp.hand.length + 1);
  }

  it("triggers when the Runner removes 2 tags with Misdirection", () => {
    let s = analytics({ grip: ["misdirection"] });
    s = toRunnerAction(runnerInstall(s, "misdirection-1"));
    s.runner.tags = 2; // Their source is not the subject.
    s = must(s, paidAbility(s, "misdirection-1")!);
    s = takeOffer(s, "misdirection-x:2");
    expect(s.runner.tags).toBe(0);
    expectDraw(s);
  });

  it("triggers when the Runner removes 2 tags with Sacrificial Clone", () => {
    let s = analytics({ hq: ["neural-emp"], grip: ["sacrificial-clone"] });
    s = runnerInstall(s, "sacrificial-clone-1");
    s = endTurn(runOut(s, "archives")); // Neural EMP needs a run.
    s.runner.tags = 2; // Their source is not the subject.
    s = play(s, "neural-emp-1");
    s = must(s, paidAbility(s, "sacrificial-clone-1")!);
    expect(s.runner.tags).toBe(0);
    expectDraw(s);
  });

  it("control: triggers when the Runner removes 1 tag with their basic action", () => {
    const s = analytics({});
    s.runner.tags = 2; // Their source is not the subject.
    expectDraw(act(s, { type: "basic_remove_tag" }));
  });
});

describe("Cataloguer's click ability breaches R&D outside a run (CR 7.3.1, 7.3.5b)", () => {
  /**
   * The Twinning holds 2 counters, from credits spent from Prepaid VoicePAD on
   * two turns. The Runner makes a successful run on R&D, breaching it with no
   * extra access, then uses Cataloguer's "[click], hosted power counter:
   * Breach R&D." The Twinning's question for that breach is open.
   */
  function cataloguerBreach(): GameState {
    let s = game({
      grip: [
        "the-twinning",
        "prepaid-voicepad",
        "cataloguer",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = endTurn(s);
    s.runner.credits = 20; // For three installs and Sure Gamble.
    for (const id of ["the-twinning-1", "prepaid-voicepad-1", "cataloguer-1"]) {
      s = runnerInstall(s, id);
    }
    s = payFromCards(play(s, "sure-gamble-1"));
    s = payFromCards(play(endTurn(endTurn(s)), "sure-gamble-2"));
    expect(s.cards["the-twinning-1"]!.powerCounters).toBe(2);
    s = takeOffer(runOut(s, "rd"), "breach");
    s = act(s, { type: "choose_option", optionId: "decline" });
    s = toRunnerAction(s);
    return must(s, paidAbility(s, "cataloguer-1")!);
  }

  /** How many cards the Runner accesses before their next action. */
  function accesses(s: GameState): number {
    let count = 0;
    for (;;) {
      s = drive(
        s,
        (x) =>
          atRunnerAction(x) ||
          legalActions(x).some((a) => a.type === "access_card"),
      );
      const access = legalActions(s).find((a) => a.type === "access_card");
      if (!access) return count;
      count++;
      s = must(s, access);
    }
  }

  it("The Twinning may remove 2 counters to access 2 additional cards in that breach", () => {
    const s = cataloguerBreach();
    const after = takeOffer(s, "twinning-access:2");
    expectStateDelta(s, after, { "cards.the-twinning-1.powerCounters": -2 });
    expect(accesses(after)).toBe(3);
  });

  it("control: with The Twinning's offer declined, that breach accesses 1 card", () => {
    const s = cataloguerBreach();
    expect(
      accesses(act(s, { type: "choose_option", optionId: "decline" })),
    ).toBe(1);
  });
});
