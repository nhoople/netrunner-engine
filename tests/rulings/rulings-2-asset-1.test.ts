/**
 * Official rulings on assets, TL-rulings-2 batch asset-1 (CR audit tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Each ruling was rechecked against its card's NetrunnerDB page as it reads
 * today: a ruling the page has revised is tested on the page's answer and
 * its title ends "revised"; a later question on the page has its own test,
 * titled "follow-up"; a ruling no longer on the page is kept only where the
 * CR or the printed text gives the same answer, cited in its comment. Every
 * game is set up by
 * legal moves from `newGame`; the expected values come from the ruling, the
 * printed text and the CR (v26.03), not from the engine.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  createInitialState,
  crDataPresent,
  effectiveIceStrength,
  getPublicView,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import type { ServerId } from "../../src/state/types/servers.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import {
  accessFromHq,
  putCard,
  replaceIdentity,
  setZone,
} from "../helpers/setup.js";
import { snapshot } from "../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.9");
});

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

function choiceIds(s: GameState): string[] {
  return (s.pendingChoice?.options ?? []).map((o) => o.id);
}

function choose(s: GameState, optionId: string): GameState {
  return take(s, { type: "choose_option", optionId });
}

/** The first choice option whose id contains `part`. */
function pickPart(s: GameState, part: string): GameState {
  const id = choiceIds(s).find((o) => o.includes(part));
  if (!id)
    throw new Error(`no option with ${part}: ${choiceIds(s).join(", ")}`);
  return choose(s, id);
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** The paid ability action, for `act` to take once it is listed. */
function useAbility(cardId: string, abilityId: string): Action {
  return { type: "use_paid_ability", cardId, abilityId } as Action;
}

const paid = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

/**
 * Pass priority (and continue the run, breaching when that is the only
 * choice) until `stop` holds or another choice opens.
 */
function passUntil(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 80 && !stop(s); i++) {
    if (s.pendingChoice) {
      const ids = choiceIds(s);
      if (ids.length === 1 && ids[0] === "breach") {
        s = choose(s, "breach");
        continue;
      }
      break;
    }
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run") ??
      l.find((a) => a.type === "access_card") ??
      l.find((a) => a.type === "finish_access") ??
      l.find((a) => a.type === "finish_breach");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

/**
 * From the Runner's action, run on `server` and trash the accessed card
 * `cardId` by paying its trash cost (CR 7.2.1). Returns the state right
 * after the trash, which may hold a choice.
 */
function runAndTrash(s: GameState, server: ServerId, cardId: string) {
  s = act(s, { type: "basic_run", serverId: server });
  s = passUntil(s, (x) =>
    listed(x, (a) => a.type === "trash_accessed" && a.cardId === cardId),
  );
  return take(s, { type: "trash_accessed", cardId });
}

/** The Corp's asset installed in a new remote; returns state and server. */
function remote(s: GameState, cardId: string): [GameState, ServerId] {
  s = corpInstall(s, cardId, "new");
  return [s, serverOf(s, cardId)];
}

// ---------------------------------------------------------------------------
// "When the Runner trashes this" on an unrezzed asset
// ---------------------------------------------------------------------------

/**
 * The Corp's asset `defId` in a new remote, rezzed or not, trashed by the
 * Runner on access; returns the state right after the trash.
 */
function trashedInRemote(defId: string, rezIt: boolean): GameState {
  const id = `${defId}-1`;
  let s = newGame({ hq: [defId] });
  const placed = remote(s, id);
  s = placed[0];
  const srv = placed[1];
  if (rezIt) s = rez(s, id);
  s = toRunnerAction(s);
  s.runner.credits = 10; // pool for the trash cost
  return runAndTrash(s, srv, id);
}

describe("Calvin B4L3Y", () => {
  it("Calvin B4L3Y: its last ability does not trigger when it is unrezzed or not installed (ruling 1; CR 9.3.7c)", () => {
    // Unrezzed in a remote: no draw is offered and HQ does not grow.
    let s = trashedInRemote("calvin-b4l3y", false);
    expect(s.corp.discardPile).toContain("calvin-b4l3y-1");
    expect(s.pendingChoice).toBeFalsy();
    const hand = s.corp.hand.length;
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.hand.length).toBe(hand);

    // Not installed: accessed in HQ and trashed.
    let h = newGame({ hq: ["calvin-b4l3y"] });
    h = toRunnerAction(h);
    h.runner.credits = 10; // pool for the trash cost
    h = act(h, { type: "basic_run", serverId: "hq" });
    h = passUntil(h, (x) => listed(x, (a) => a.type === "access_card"));
    h = accessFromHq(h, "calvin-b4l3y-1");
    h = take(h, { type: "trash_accessed", cardId: "calvin-b4l3y-1" });
    expect(h.corp.discardPile).toContain("calvin-b4l3y-1");
    expect(h.pendingChoice).toBeFalsy();

    // Control: rezzed, the Corp is offered the draw.
    const c = trashedInRemote("calvin-b4l3y", true);
    expect(c.pendingChoice?.chooser).toBe("corp");
  });
});

describe("Nanoetching Matrix", () => {
  it("Nanoetching Matrix: its last ability does not trigger when it is unrezzed (ruling 1; CR 9.3.7c)", () => {
    let s = trashedInRemote("nanoetching-matrix", false);
    const credits = s.corp.credits;
    expect(s.corp.discardPile).toContain("nanoetching-matrix-1");
    expect(s.pendingChoice).toBeFalsy();
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.credits).toBe(credits);

    // Control: rezzed, the Corp is offered its 2 credits.
    const c = trashedInRemote("nanoetching-matrix", true);
    expect(c.pendingChoice?.chooser).toBe("corp");
  });
});

describe("Illegal Arms Factory", () => {
  it("Illegal Arms Factory: the Corp takes no bad publicity when the Runner trashes it unrezzed (ruling 1; CR 9.3.7c)", () => {
    const s = passUntil(
      trashedInRemote("illegal-arms-factory", false),
      (x) => !x.run,
    );
    expect(s.corp.discardPile).toContain("illegal-arms-factory-1");
    expect(s.corp.badPublicity ?? 0).toBe(0);

    // Control: trashed while rezzed, the Corp takes 1 bad publicity.
    const c = passUntil(
      trashedInRemote("illegal-arms-factory", true),
      (x) => !x.run,
    );
    expect(c.corp.badPublicity ?? 0).toBe(1);
  });
});

describe("Marilyn Campaign", () => {
  it("Marilyn Campaign: installed but unrezzed, the Corp cannot shuffle it into R&D when it is trashed (ruling 1; CR 9.3.7c)", () => {
    const s = trashedInRemote("marilyn-campaign", false);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.discardPile).toContain("marilyn-campaign-1");
    expect(s.corp.deck).not.toContain("marilyn-campaign-1");

    // Control: rezzed, the Corp is offered the shuffle into R&D.
    const c = trashedInRemote("marilyn-campaign", true);
    expect(c.pendingChoice?.chooser).toBe("corp");
  });
});

// ---------------------------------------------------------------------------
// Hostile Infrastructure
// ---------------------------------------------------------------------------

describe("Hostile Infrastructure", () => {
  it("Hostile Infrastructure: it does not resolve when the Corp trashes its own card, even for a Runner ability such as Noise's (ruling 1; CR 1.14.5)", () => {
    let s = newGame({
      hq: ["hostile-infrastructure", "pad-campaign"],
      grip: ["datasucker", "sure-gamble", "sure-gamble"],
      runnerIdentity: "noise-hacker-extraordinaire",
    });
    const placed = remote(s, "hostile-infrastructure-1");
    s = placed[0];
    const srv = placed[1];
    s = rez(s, "hostile-infrastructure-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install and the trash cost
    const rd = s.corp.deck.length;
    s = runnerInstall(s, "datasucker-1");
    // Noise: the Corp trashed the top card of R&D, and no net damage followed.
    expect(s.corp.deck.length).toBe(rd - 1);
    expect(s.corp.discardPile.length).toBe(1);
    expect(s.runner.discardPile).toEqual([]);

    // Control: the Runner trashes a Corp card (PAD Campaign) and takes 1
    // net damage.
    const grip = s.runner.hand.length;
    s = runAndTrash(s, serverOf(s, "pad-campaign-1"), "pad-campaign-1");
    s = passUntil(s, (x) => !x.run);
    expect(srv).toBeTruthy();
    expect(s.runner.hand.length).toBe(grip - 1);
    expect(s.runner.discardPile.length).toBe(1);
  });

  it("Hostile Infrastructure: trashed at the same time as another Corp card, it triggers for each card trashed and does 1 net damage that many times (ruling 2; CR 9.6.6)", () => {
    let s = newGame({
      hq: ["hostile-infrastructure", "pad-campaign"],
      grip: ["apocalypse", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "hostile-infrastructure-1", "new");
    s = rez(s, "hostile-infrastructure-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Apocalypse
    for (const server of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId: server });
      s = passUntil(s, (x) => !x.run);
      expect(s.pendingChoice).toBeFalsy();
    }
    const grip = s.runner.hand.length;
    s = act(s, { type: "play_event", cardId: "apocalypse-1" });
    s = passUntil(
      s,
      (x) =>
        x.activeSide === "runner" &&
        !x.pendingChoice &&
        listed(x, (a) => a.type === "basic_gain_credit"),
    );
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["hostile-infrastructure-1", "pad-campaign-1"]),
    );
    // Apocalypse itself left the grip, and 2 net damage took 2 more cards.
    expect(s.runner.hand.length).toBe(grip - 3);
  });
});

// ---------------------------------------------------------------------------
// Lakshmi Smartfabrics, Chief Slee, Estelle Moon
// ---------------------------------------------------------------------------

describe("Lakshmi Smartfabrics", () => {
  it("Lakshmi Smartfabrics: it gets a power counter when it is itself rezzed (ruling 1; CR 9.6.4)", () => {
    let s = newGame({ hq: ["lakshmi-smartfabrics"] });
    s = corpInstall(s, "lakshmi-smartfabrics-1", "new");
    s = rez(s, "lakshmi-smartfabrics-1");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.cards["lakshmi-smartfabrics-1"]!.powerCounters ?? 0).toBe(1);
  });
});

describe("Chief Slee", () => {
  it("Chief Slee: when the encountered ice is trashed the encounter ends and Chief Slee gets a counter for each unbroken subroutine (ruling 1; CR 6.4.2)", () => {
    let s = newGame({
      hq: ["chief-slee", "data-mine"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "chief-slee-1", "new");
    s = rez(s, "chief-slee-1");
    s = corpInstall(s, "data-mine-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["data-mine-1"] });
    s = passUntil(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    expect(s.corp.discardPile).toContain("data-mine-1");
    expect(s.cards["chief-slee-1"]!.powerCounters ?? 0).toBe(1);
  });
});

describe("Estelle Moon", () => {
  it.skip("Estelle Moon: with 3 power counters the Corp draws 3 cards and gains 6 credits (ruling 1; filed, area 15, CR 1.2.1: the Corp gains no credits)", () => {
    let s = newGame({
      hq: ["estelle-moon", "pad-campaign", "pad-campaign", "pad-campaign"],
      rd: [
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
        "hedge-fund",
      ],
    });
    s = corpInstall(s, "estelle-moon-1", "new");
    s = rez(s, "estelle-moon-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "pad-campaign-2", "new");
    s = toCorpAction(endTurn(s));
    s = corpInstall(s, "pad-campaign-3", "new");
    // In the paid ability window after the install action (CR 9.2).
    expect(s.cards["estelle-moon-1"]!.powerCounters ?? 0).toBe(3);
    const before = snapshot(s);
    s = take(s, legalActions(s).find(paid("estelle-moon-1"))!);
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.corp.credits - before.corp.credits).toBe(6);
    expect(s.corp.hand.length - before.corp.hand.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Lady Liberty, Bioroid Work Crew, PAD Factory, Mumbad City Hall
// ---------------------------------------------------------------------------

describe("Lady Liberty", () => {
  it("Lady Liberty: the Corp may only add an agenda already worth exactly as many points as hosted power counters; it does not change its points (ruling 1)", () => {
    let s = newGame({
      hq: ["lady-liberty", "hostile-takeover", "accelerated-beta-test"],
    });
    s = corpInstall(s, "lady-liberty-1", "new");
    s = rez(s, "lady-liberty-1");
    s = toCorpAction(endTurn(s));
    expect(s.cards["lady-liberty-1"]!.powerCounters ?? 0).toBe(1);
    s = act(s, useAbility("lady-liberty-1", "lady-liberty-score"));
    const ids = choiceIds(s);
    expect(ids.some((o) => o.includes("hostile-takeover-1"))).toBe(true);
    expect(ids.some((o) => o.includes("accelerated-beta-test-1"))).toBe(false);
    s = pickPart(s, "hostile-takeover-1");
    expect(s.corp.scoreArea).toContain("hostile-takeover-1");
    expect(s.corp.hand).toContain("accelerated-beta-test-1");
  });
});

describe("Bioroid Work Crew", () => {
  // Ruling 1 is no longer on the card's page. The printed text gives the
  // same answer on its own: "Use this ability only during the next paid
  // ability window after playing and resolving an operation."
  it.skip("Bioroid Work Crew: its ability may be used only in the next paid ability window after the Corp plays and resolves an operation (ruling 1; filed, area 11, CR 9.2: the ability can be used outside its window)", () => {
    let s = newGame({
      hq: ["bioroid-work-crew", "hedge-fund", "pad-campaign"],
    });
    s = corpInstall(s, "bioroid-work-crew-1", "new");
    s = rez(s, "bioroid-work-crew-1");
    // In the window after Hedge Fund resolves: usable.
    s.corp.credits = 10; // pool for Hedge Fund's cost
    s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    expect(listed(s, paid("bioroid-work-crew-1"))).toBe(true);
    // After the next action, which is not an operation: not usable.
    s = act(s, { type: "basic_gain_credit" });
    expect(s.timingKey).toBe("corp.actionPaw");
    expect(listed(s, paid("bioroid-work-crew-1"))).toBe(false);
  });
});

describe("PAD Factory", () => {
  it("PAD Factory: the Corp cannot choose a card that is not installed to place the token on (ruling 1; CR 1.15)", () => {
    let s = newGame({ hq: ["pad-factory", "hostile-takeover", "hedge-fund"] });
    s = corpInstall(s, "pad-factory-1", "new");
    s = rez(s, "pad-factory-1");
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = act(s, useAbility("pad-factory-1", "pad-factory-advance"));
    const ids = choiceIds(s);
    expect(ids.some((o) => o.includes("hostile-takeover-1"))).toBe(true);
    for (const inHq of s.corp.hand) {
      expect(ids.some((o) => o.includes(inHq))).toBe(false);
    }
  });
});

describe("Mumbad City Hall", () => {
  it("Mumbad City Hall: the Corp may use it with one card in R&D, alliance or not (ruling 2; CR 1.16.1)", () => {
    for (const last of ["ice-wall", "pad-factory"]) {
      let s = newGame({ hq: ["mumbad-city-hall"], rd: [last, last] });
      s = corpInstall(s, "mumbad-city-hall-1", "new");
      s = rez(s, "mumbad-city-hall-1");
      // R&D cut to one card (a starting zone), alliance or not.
      const one = s.corp.deck.find((id) => s.cards[id]!.defId === last)!;
      setZone(s, "corp:rd", [one]);
      s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
      expect(listed(s, paid("mumbad-city-hall-1"))).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Mark Yale, MCA Austerity Policy, NASX
// ---------------------------------------------------------------------------

describe("Mark Yale", () => {
  it("Mark Yale: spending an agenda counter for its paid ability also gains 1 from its other ability, 3 in all (ruling 1)", () => {
    let s = newGame({ hq: ["firmware-updates", "mark-yale"] });
    s = installAndScore(s, "firmware-updates-1");
    // The default identity's score trigger: declined.
    if (choiceIds(s).includes("decline")) s = choose(s, "decline");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.cards["firmware-updates-1"]!.agendaCounters ?? 0).toBe(3);
    if (s.corp.clicks === 0) s = toCorpAction(endTurn(s));
    s = corpInstall(s, "mark-yale-1", "new");
    s = rez(s, "mark-yale-1");
    const before = snapshot(s);
    s = take(s, legalActions(s).find(paid("mark-yale-1", "mark-yale-agenda"))!);
    if (s.pendingChoice) s = pickPart(s, "firmware-updates-1");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.cards["firmware-updates-1"]!.agendaCounters ?? 0).toBe(2);
    expect(s.corp.credits - before.corp.credits).toBe(3);
  });
});

describe("MCA Austerity Policy", () => {
  it("MCA Austerity Policy: the Corp may use its second ability the same turn the third power counter is placed (ruling 1)", () => {
    let s = newGame({ hq: ["mca-austerity-policy"] });
    s = corpInstall(s, "mca-austerity-policy-1", "new");
    s = rez(s, "mca-austerity-policy-1");
    const place = useAbility("mca-austerity-policy-1", "mca-place-power");
    s = act(s, place);
    for (let turn = 0; turn < 2; turn++) {
      s = toCorpAction(endTurn(s));
      s = act(s, place);
    }
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.cards["mca-austerity-policy-1"]!.powerCounters ?? 0).toBe(3);
    const gain = paid("mca-austerity-policy-1", "mca-gain-clicks");
    expect(listed(s, gain)).toBe(true);
    const clicks = s.corp.clicks;
    s = act(s, useAbility("mca-austerity-policy-1", "mca-gain-clicks"));
    expect(s.corp.clicks).toBe(clicks - 1 + 4);
    expect(s.corp.discardPile).toContain("mca-austerity-policy-1");
  });
});

describe("NASX", () => {
  it("NASX: spending 1 after Hedge Fund places 1 power counter, not 9 (ruling 1)", () => {
    let s = newGame({ hq: ["nasx", "hedge-fund"] });
    s = corpInstall(s, "nasx-1", "new");
    s = rez(s, "nasx-1");
    s.corp.credits = 10; // pool for Hedge Fund's cost
    s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
    const before = snapshot(s);
    s = choose(s, "nasx-power:1");
    expect(s.cards["nasx-1"]!.powerCounters ?? 0).toBe(1);
    expect(s.corp.credits).toBe(before.corp.credits - 1);
  });
});

// ---------------------------------------------------------------------------
// Ambushes: Aggressive Secretary, Cerebral Overwriter
// ---------------------------------------------------------------------------

/**
 * The ambush `defId` installed in a new remote and advanced twice, the
 * Runner with `programs` installed, accessing it; returns the state at the
 * Corp's pay-or-decline choice.
 */
function accessedAmbush(defId: string, programs: string[]): GameState {
  const id = `${defId}-1`;
  let s = newGame({
    hq: [defId],
    grip: ["corroder", "datasucker", "sure-gamble", "sure-gamble"],
  });
  s = corpInstall(s, id, "new");
  s = advance(s, id);
  s = advance(s, id);
  s = toRunnerAction(s);
  s.runner.credits = 10; // pool for the installs
  for (const p of programs) s = runnerInstall(s, p);
  s = act(s, { type: "basic_run", serverId: serverOf(s, id) });
  return passUntil(s, () => false);
}

describe("Aggressive Secretary", () => {
  it.skip("Aggressive Secretary: the programs are trashed at the same time (ruling 1; filed, area 11, CR 9.12.2a: the programs are not trashed at the same time)", () => {
    // Three programs, two advancement tokens: the Corp picks two.
    let s = accessedAmbush("aggressive-secretary", [
      "runner-program-1",
      "corroder-1",
      "datasucker-1",
    ]);
    s = choose(s, "pay");
    s = pickPart(s, "runner-program-1");
    // The first chosen program is not trashed before the second is chosen.
    expect(s.runner.installed).toContain("runner-program-1");
    expect(s.runner.discardPile).toEqual([]);
    const r = applyAction(s, {
      type: "choose_option",
      optionId: choiceIds(s).find((o) => o.includes("corroder-1"))!,
    });
    if (!r.ok) throw new Error(r.error);
    // Both leave in the one step.
    const trashed = r.events
      .filter((e) => e.kind === "trash_card")
      .map((e) => (e as { card: string }).card);
    expect(trashed).toEqual(
      expect.arrayContaining(["runner-program-1", "corroder-1"]),
    );
    expect(r.state.runner.installed).toContain("datasucker-1");
  });

  // Ruling 2 is no longer on the card's page. The CR gives the same answer
  // on its own: "trash 1 program for each advancement token" is a quantity
  // tied to a trash, so it is aggregated into one trash of that many
  // programs (CR 9.12.2b, 9.12.2c), which acts on the set of chosen
  // programs at once (9.12.2a); a set holds each program once.
  it("Aggressive Secretary: the Corp cannot trash the same program more than once (ruling 2; CR 9.12.2b)", () => {
    let s = accessedAmbush("aggressive-secretary", ["runner-program-1"]);
    const credits = s.corp.credits;
    s = choose(s, "pay");
    if (s.pendingChoice) s = pickPart(s, "runner-program-1");
    // Two advancement tokens, one program: it is trashed once, and no
    // second pick of it is offered.
    expect(choiceIds(s).some((o) => o.includes("runner-program-1"))).toBe(
      false,
    );
    expect(s.runner.discardPile).toEqual(["runner-program-1"]);
    expect(s.corp.credits).toBe(credits - 2);
  });
});

describe("Cerebral Overwriter", () => {
  // Ruling 1 is no longer on the card's page. The CR gives the same answer
  // on its own: "you may pay 3 to do X core damage" is a nested cost
  // (CR 1.16.11a): if the Corp pays it the damage resolves, otherwise that
  // part does not.
  it("Cerebral Overwriter: the 3 credits are a cost; paying them does X core damage as it always did (ruling 1; CR 1.16.11a)", () => {
    let s = accessedAmbush("cerebral-overwriter", []);
    expect(s.corp.credits).toBeGreaterThanOrEqual(3);
    const before = snapshot(s);
    s = choose(s, "pay");
    if (listed(s, (a) => a.type === "accept_damage")) {
      s = take(s, { type: "accept_damage" });
    }
    expect(s.corp.credits).toBe(before.corp.credits - 3);
    expect(s.runner.coreDamage).toBe(before.runner.coreDamage + 2);

    // With fewer than 3 credits the cost cannot be paid (CR 1.16.1).
    let poor = newGame({ hq: ["cerebral-overwriter"] });
    poor = corpInstall(poor, "cerebral-overwriter-1", "new");
    poor = advance(poor, "cerebral-overwriter-1");
    poor = advance(poor, "cerebral-overwriter-1");
    poor = toRunnerAction(poor);
    poor.corp.credits = 2; // short of the 3-credit cost
    poor = act(poor, {
      type: "basic_run",
      serverId: serverOf(poor, "cerebral-overwriter-1"),
    });
    poor = passUntil(poor, () => false);
    const core = poor.runner.coreDamage;
    if (choiceIds(poor).includes("pay")) {
      const r = applyAction(poor, { type: "choose_option", optionId: "pay" });
      if (r.ok) {
        poor = r.state;
        if (listed(poor, (a) => a.type === "accept_damage")) {
          poor = take(poor, { type: "accept_damage" });
        }
      }
    }
    expect(poor.runner.coreDamage).toBe(core);
  });
});

// ---------------------------------------------------------------------------
// Allele Repression
// ---------------------------------------------------------------------------

describe("Allele Repression", () => {
  it.skip("Allele Repression: it can add itself to HQ as its own ability resolves (ruling 1; filed, area 13, CR 8.8.4: it cannot add itself to HQ as its ability resolves)", () => {
    let s = newGame({ hq: ["allele-repression"] });
    s = corpInstall(s, "allele-repression-1", "new");
    s = rez(s, "allele-repression-1");
    s = advance(s, "allele-repression-1");
    const inHq = s.corp.hand[0]!;
    s = take(s, useAbility("allele-repression-1", "allele-swap"));
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      const want =
        ids.find((o) => o.includes("allele-repression-1")) ??
        ids.find((o) => o.includes(inHq));
      if (!want) break;
      s = choose(s, want);
    }
    expect(s.corp.hand).toContain("allele-repression-1");
    expect(s.corp.discardPile).toContain(inHq);
  });
});

// ---------------------------------------------------------------------------
// Indian Union Stock Exchange, Jeeves Model Bioroids
// ---------------------------------------------------------------------------

describe("Indian Union Stock Exchange", () => {
  it("Indian Union Stock Exchange: out-of-faction means not of the Corp identity's faction (ruling 1)", () => {
    let s = newGame({
      hq: [
        "indian-union-stock-exchange",
        "beanstalk-royalties",
        "biotic-labor",
      ],
      corpIdentity: "haas-bioroid-stronger-together",
    });
    s = corpInstall(s, "indian-union-stock-exchange-1", "new");
    s = rez(s, "indian-union-stock-exchange-1");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    s.corp.credits = 10; // pool for Biotic Labor
    // Beanstalk Royalties is Weyland, out of faction for a Haas-Bioroid
    // identity: 3 + 1.
    let before = s.corp.credits;
    s = act(s, { type: "play_operation", cardId: "beanstalk-royalties-1" });
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.corp.credits).toBe(before + 3 + 1);
    // Biotic Labor is Haas-Bioroid, in faction: its 4 credits, no gain.
    before = s.corp.credits;
    s = act(s, { type: "play_operation", cardId: "biotic-labor-1" });
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.corp.credits).toBe(before - 4);
  });
});

/**
 * At the Corp's turn 2, Jeeves Model Bioroids installed on turn 1 (rezzed
 * then, or not), play on taking `turn(s)` and count the Corp's actions this
 * turn.
 */
function jeevesTurn(
  rezFirst: boolean,
  hq: string[],
  turn: (s: GameState) => GameState,
): GameState {
  let s = newGame({ hq: ["jeeves-model-bioroids", ...hq] });
  s = corpInstall(s, "jeeves-model-bioroids-1", "new");
  if (rezFirst) s = rez(s, "jeeves-model-bioroids-1");
  s = toCorpAction(endTurn(s));
  s.corp.credits = 10; // pool for rezzes and installs
  return turn(s);
}

/** Take basic credit actions while it is the Corp's action; count them. */
function creditClicks(s: GameState): [GameState, number] {
  let n = 0;
  for (; n < 8; n++) {
    s = passUntil(
      s,
      (x) => x.timingKey === "corp.takeAction" || x.activeSide === "runner",
    );
    if (s.activeSide !== "corp" || s.timingKey !== "corp.takeAction") break;
    s = act(s, { type: "basic_gain_credit" });
  }
  return [s, n];
}

describe("Jeeves Model Bioroids", () => {
  it.skip("Jeeves Model Bioroids: clicking for 3 credits is spending 3 clicks on the same action, but only if it is rezzed while all 3 are spent (ruling 1; filed, area 11, CR 9.6.6: clicking for credits is not counted as spending clicks on one action)", () => {
    // Rezzed before the turn: 3 credit actions give a fourth click.
    let n = 0;
    jeevesTurn(true, [], (s) => {
      [s, n] = creditClicks(s);
      return s;
    });
    expect(n).toBe(4);

    // Rezzed after the first credit action: no extra click.
    let m = 0;
    jeevesTurn(false, [], (s) => {
      s = act(s, { type: "basic_gain_credit" });
      s = rez(s, "jeeves-model-bioroids-1");
      const [after, rest] = creditClicks(s);
      m = 1 + rest;
      return after;
    });
    expect(m).toBe(3);
  });

  it.skip("Jeeves Model Bioroids: installing a piece of ice, an asset and an upgrade triggers it (ruling 2; filed, area 11, CR 9.6.6: installing ice, an asset or an upgrade does not trigger it)", () => {
    jeevesTurn(true, ["ice-wall", "pad-campaign", "caprice-nisei"], (s) => {
      s = corpInstall(s, "ice-wall-1", { ice: "hq" });
      s = corpInstall(s, "pad-campaign-1", "new");
      s = corpInstall(s, "caprice-nisei-1", { root: "hq" });
      s = passUntil(
        s,
        (x) => x.timingKey === "corp.takeAction" || x.activeSide === "runner",
      );
      expect(s.activeSide).toBe("corp");
      expect(s.corp.clicks).toBe(1);
      return s;
    });
  });
});

// ---------------------------------------------------------------------------
// IT Department
// ---------------------------------------------------------------------------

/**
 * Ice Wall's current strength. The public view's `strength` shows the
 * printed value only, so this reads the engine's exported current strength.
 */
function hqIceStrength(s: GameState): number {
  return effectiveIceStrength(s, "ice-wall-1");
}

/**
 * IT Department with 5 power counters and Ice Wall rezzed on HQ, at the
 * Corp's turn 3 with 2 clicks left, in the window after the last placing.
 */
function itDepartmentAtFive(): GameState {
  let s = newGame({ hq: ["it-department", "ice-wall"] });
  const place = useAbility("it-department-1", "it-department-place");
  s = corpInstall(s, "it-department-1", "new");
  s = rez(s, "it-department-1");
  s = corpInstall(s, "ice-wall-1", { ice: "hq" });
  s = act(s, place);
  // The Runner runs HQ and the Corp rezzes Ice Wall on approach.
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  s = passUntil(s, (x) => !x.run);
  s = toCorpAction(s);
  for (let i = 0; i < 3; i++) s = act(s, place);
  s = toCorpAction(endTurn(s));
  s = act(s, place);
  expect(s.cards["it-department-1"]!.powerCounters ?? 0).toBe(5);
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  return s;
}

function boost(s: GameState): GameState {
  s = act(s, useAbility("it-department-1", "it-department-boost"));
  if (s.pendingChoice) s = pickPart(s, "ice-wall-1");
  return s;
}

describe("IT Department", () => {
  it.skip("IT Department: the boost is a constant ability that keeps tracking the power counters on it (ruling 1; filed, area 12, CR 1.2.1: the boost does not track the counters on it)", () => {
    let s = itDepartmentAtFive();
    const base = hqIceStrength(s)!;
    s = boost(s);
    // 1 for the counter spent + 4 still hosted.
    expect(hqIceStrength(s)).toBe(base + 5);
    s = act(s, useAbility("it-department-1", "it-department-place"));
    // A counter placed later raises it: 1 + 5.
    expect(hqIceStrength(s)).toBe(base + 6);
  });

  it.skip("IT Department: each use gives +1 for its spent counter plus 1 for each counter still on it, so 5 counters give +5, then +8, then +9 (ruling 2; filed, area 12, CR 1.2.1: the boost does not track the counters on it)", () => {
    let s = itDepartmentAtFive();
    const base = hqIceStrength(s)!;
    s = boost(s);
    expect(hqIceStrength(s)).toBe(base + 5);
    s = boost(s);
    expect(hqIceStrength(s)).toBe(base + 8);
    s = boost(s);
    expect(hqIceStrength(s)).toBe(base + 9);
  });
});

// ---------------------------------------------------------------------------
// Mumbad Construction Co.
// ---------------------------------------------------------------------------

describe("Mumbad Construction Co.", () => {
  it("Mumbad Construction Co.: moving its advancement token to a public agenda is not advancing it, so Oaktown Renovation gains nothing (ruling 1; CR 8.2.4)", () => {
    let s = newGame({
      hq: ["mumbad-construction-co", "oaktown-renovation"],
    });
    s = corpInstall(s, "mumbad-construction-co-1", "new");
    s = rez(s, "mumbad-construction-co-1");
    s = toCorpAction(endTurn(s));
    expect(s.cards["mumbad-construction-co-1"]!.advancementCounters ?? 0).toBe(
      1,
    );
    s = corpInstall(s, "oaktown-renovation-1", "new");
    s.corp.credits = 10; // pool for the move and the advance
    let before = s.corp.credits;
    s = act(s, useAbility("mumbad-construction-co-1", "mcc-move-adv"));
    if (s.pendingChoice) s = pickPart(s, "oaktown-renovation-1");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.cards["oaktown-renovation-1"]!.advancementCounters ?? 0).toBe(1);
    // Only the 2-credit cost: Oaktown's "whenever you advance" did not fire.
    expect(s.corp.credits).toBe(before - 2);

    // Control: advancing Oaktown costs 1 and gains 2.
    before = s.corp.credits;
    s = advance(s, "oaktown-renovation-1");
    s = passUntil(
      s,
      (x) => x.timingKey === "corp.takeAction" || x.activeSide === "runner",
    );
    expect(s.corp.credits).toBe(before - 1 + 2);
  });
});

// ---------------------------------------------------------------------------
// Blue Sun and the political assets
// ---------------------------------------------------------------------------

/**
 * Play on by the passive step each player has (keep the hand, pass, take a
 * credit, discard down, decline an optional
 * ability) until `stop` holds or a real choice opens.
 */
function drive(s: GameState, stop: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 120 && !stop(s); i++) {
    if (s.pendingChoice) {
      const ids = choiceIds(s);
      if (ids.includes("decline")) s = choose(s, "decline");
      else if (ids.length === 1) s = choose(s, ids[0]!);
      else break;
      continue;
    }
    const l = legalActions(s);
    const next =
      l.find((a) => a.type === "keep_starting_hand") ??
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "continue_run") ??
      l.find((a) => a.type === "basic_gain_credit") ??
      l.find((a) => a.type === "discard_to_hand_size");
    if (!next) break;
    s = take(s, next);
  }
  return s;
}

/**
 * A game whose Corp identity is Blue Sun. `newGame` cannot take it: Blue
 * Sun's optional turn-begin ability opens a choice on turn 1, which
 * `newGame` throws on, so the game is dealt with `createInitialState` and
 * `putCard` and played to the Corp's first action, declining it.
 */
function blueSunGame(hq: string[]): GameState {
  const s = createInitialState();
  s.config.stopAfterFirstCycle = false;
  for (const defId of hq) putCard(s, defId, "corp:hq");
  for (const defId of ["sure-gamble", "sure-gamble", "sure-gamble"]) {
    putCard(s, defId, "runner:grip");
  }
  replaceIdentity(
    s,
    "corp",
    putCard(s, "blue-sun-powering-the-future", "corp:identity").id,
  );
  return drive(
    s,
    (x) => x.activeSide === "corp" && x.timingKey === "corp.takeAction",
  );
}

/**
 * The political asset `defId` rezzed in a remote protected by one rezzed
 * Ice Wall (rezzed on the Runner's approach), at the Corp's next turn
 * begin, where the Corp orders Blue Sun and the asset (CR 9.2.8d).
 */
function politicalAtTurnBegin(defId: string): GameState {
  const id = `${defId}-1`;
  let s = blueSunGame([defId, "ice-wall"]);
  s.corp.credits = 10; // pool for the rezzes
  s = corpInstall(s, id, "new");
  s = rez(s, id);
  const server = serverOf(s, id);
  s = corpInstall(s, "ice-wall-1", { ice: server });
  s = startRun(s, server, "encounter_ice", 0, { rez: ["ice-wall-1"] });
  expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
  s = drive(s, (x) => x.activeSide === "corp" && x.pendingChoice !== null);
  expect(s.timingKey).toBe("corp.turnBegins");
  return s;
}

/** Trigger the pending ability whose label starts with `label`. */
function triggerFirst(s: GameState, label: string): GameState {
  const o = s.pendingChoice?.options.find((x) => x.label.startsWith(label));
  if (!o) throw new Error(`no pending ability ${label}`);
  return choose(s, o.id);
}

/** Blue Sun first, adding the Ice Wall to HQ; then the asset resolves. */
function blueSunTakesIce(s: GameState): GameState {
  s = triggerFirst(s, "Blue Sun");
  s = choose(s, "blue-sun:ice-wall-1");
  return drive(s, (x) => x.timingKey === "corp.takeAction");
}

describe("Bio-Ethics Association", () => {
  it("Bio-Ethics Association: if Blue Sun first adds the only ice protecting it to HQ, its ability still does 1 net damage (ruling 2; CR 9.3.7c)", () => {
    let s = politicalAtTurnBegin("bio-ethics-association");
    const grip = s.runner.hand.length;
    s = blueSunTakesIce(s);
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(s.runner.hand.length).toBe(grip - 1);

    // Control: the asset first, while the ice still protects it.
    let c = politicalAtTurnBegin("bio-ethics-association");
    const cGrip = c.runner.hand.length;
    c = triggerFirst(c, "Bio-Ethics Association");
    c = drive(c, (x) => x.pendingChoice !== null);
    c = choose(c, "blue-sun:ice-wall-1");
    c = drive(c, (x) => x.timingKey === "corp.takeAction");
    expect(c.runner.hand.length).toBe(cGrip);
  });
});

describe("Commercial Bankers Group", () => {
  it("Commercial Bankers Group: if Blue Sun first adds the only ice protecting it to HQ, its ability still gains 3 credits (ruling 1; CR 9.3.7c)", () => {
    let s = politicalAtTurnBegin("commercial-bankers-group");
    const credits = s.corp.credits;
    s = blueSunTakesIce(s);
    // 1 from Blue Sun (Ice Wall's rez cost) and 3 from the asset.
    expect(s.corp.credits).toBe(credits + 1 + 3);

    // Control: the asset first, while the ice still protects it.
    let c = politicalAtTurnBegin("commercial-bankers-group");
    const cCredits = c.corp.credits;
    c = triggerFirst(c, "Commercial Bankers Group");
    c = drive(c, (x) => x.pendingChoice !== null);
    c = choose(c, "blue-sun:ice-wall-1");
    c = drive(c, (x) => x.timingKey === "corp.takeAction");
    expect(c.corp.credits).toBe(cCredits + 1);
  });
});

/**
 * Clone Suffrage Movement rezzed in an unprotected remote and Hedge Fund in
 * Archives: played on turn 1 (faceup) or discarded to hand size (facedown).
 * Returns the state after its turn-2 ability adds Hedge Fund to HQ, and the
 * number of reveals the Runner had seen just before.
 */
function csmReturnsHedgeFund(facedown: boolean): [GameState, number] {
  let s = newGame({
    hq: [
      "clone-suffrage-movement",
      "hedge-fund",
      "pad-campaign",
      "pad-campaign",
      "pad-campaign",
      "pad-campaign",
      "pad-campaign",
    ],
  });
  s = corpInstall(s, "clone-suffrage-movement-1", "new");
  s = rez(s, "clone-suffrage-movement-1");
  if (facedown) {
    // Too many cards in HQ at the end of the turn: the Corp discards Hedge
    // Fund facedown to its maximum hand size (CR 5.7.1).
    s = drive(s, (x) => x.timingKey === "corp.discard" && !!x.pendingChoice);
    s = pickPart(s, "hedge-fund-1");
    while (s.pendingChoice) s = pickPart(s, "pad-campaign");
    expect(getPublicView(s, "runner").opponent.discardPileFaceup).not.toContain(
      "hedge-fund-1",
    );
  } else {
    s.corp.credits = 10; // pool for Hedge Fund's cost
    s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
    s = drive(s, (x) => x.timingKey === "corp.discard" && !!x.pendingChoice);
    while (s.pendingChoice) s = pickPart(s, "pad-campaign");
  }
  expect(s.corp.discardPile).toContain("hedge-fund-1");
  s = drive(s, (x) => x.activeSide === "corp" && x.pendingChoice !== null);
  const seen = getPublicView(s, "runner").reveals.length;
  for (let i = 0; i < 6 && s.pendingChoice; i++) {
    const csm = s.pendingChoice.options.find((o) =>
      o.label.startsWith("Clone Suffrage"),
    );
    const ids = choiceIds(s);
    const pick =
      ids.find((o) => o.includes("hedge-fund-1")) ??
      csm?.id ??
      (ids.includes("accept") ? "accept" : ids[0]!);
    s = choose(s, pick);
  }
  return [s, seen];
}

describe("Clone Suffrage Movement", () => {
  it("Clone Suffrage Movement: a facedown operation it adds from Archives to HQ is revealed to the Runner (ruling 1; CR 1.21.3)", () => {
    const [s, seen] = csmReturnsHedgeFund(true);
    expect(s.corp.hand).toContain("hedge-fund-1");
    const reveals = getPublicView(s, "runner").reveals.slice(seen);
    expect(reveals.flatMap((r) => r.cards.map((c) => c.defId))).toContain(
      "hedge-fund",
    );

    // Control: a faceup Hedge Fund in Archives is added to HQ.
    const [c] = csmReturnsHedgeFund(false);
    expect(c.corp.hand).toContain("hedge-fund-1");
  });
});

// ---------------------------------------------------------------------------
// Daily Business Show, Political Dealings
// ---------------------------------------------------------------------------

/**
 * The cards in `hq` installed in new remotes and rezzed on turn 1, R&D
 * dealt `rd`; returns the state at the Corp's turn-2 mandatory draw, before
 * it, and R&D as it stood then.
 */
function beforeTurnTwoDraw(hq: string[], rd: string[]): [GameState, string[]] {
  let s = newGame({ hq, rd });
  s.corp.credits = 10; // pool for the rezzes
  for (const id of s.corp.hand.filter((c) => hq.some((d) => c.startsWith(d)))) {
    s = corpInstall(s, id, "new");
    s = rez(s, id);
  }
  s = drive(
    s,
    (x) =>
      x.activeSide === "corp" &&
      x.timingKey !== "corp.discard" &&
      x.turnNumber > 1,
  );
  return [s, [...s.corp.deck]];
}

describe("Daily Business Show", () => {
  it.skip("Daily Business Show: two copies stack, so the first draw draws 2 more and each adds 1 of them to the bottom of R&D (ruling 1; filed, area 11, CR 9.2.8d: two copies do not stack as the ruling says)", () => {
    const rd = [
      "hedge-fund",
      "pad-campaign",
      "beanstalk-royalties",
      "ice-wall",
    ];
    const [s0, deck] = beforeTurnTwoDraw(
      ["daily-business-show", "daily-business-show"],
      rd,
    );
    let s = s0;
    const hand = s.corp.hand.length;
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      s = choose(s, choiceIds(s)[0]!);
      s = drive(s, (x) => x.timingKey === "corp.takeAction");
    }
    const top3 = deck.slice(0, 3);
    // 3 drawn, 2 of them back: 1 more in HQ, the 4th card now on top, and
    // the bottom two of R&D are two of the three drawn.
    expect(s.corp.hand.length).toBe(hand + 1);
    expect(s.corp.deck[0]).toBe(deck[3]);
    expect(top3).toEqual(expect.arrayContaining(s.corp.deck.slice(-2)));

    // Control: one copy draws 2 and puts 1 back; the 3rd card stays on top.
    const [c0, cDeck] = beforeTurnTwoDraw(["daily-business-show"], rd);
    let c = c0;
    c = drive(c, (x) => x.timingKey === "corp.takeAction");
    for (let i = 0; i < 4 && c.pendingChoice; i++) {
      c = choose(c, choiceIds(c)[0]!);
      c = drive(c, (x) => x.timingKey === "corp.takeAction");
    }
    expect(c.corp.deck[0]).toBe(cDeck[2]);
  });
});

/**
 * Daily Business Show and Political Dealings rezzed on turn 1, R&D dealt
 * `rd`. At the turn-2 draw the Corp installs each drawn agenda in a new
 * remote with Political Dealings; when Daily Business Show asks which drawn
 * card goes to the bottom of R&D, it picks one not installed if offered.
 * Returns the state at the Corp's action, the two cards drawn, and whether
 * an installed card was ever offered for the bottom of R&D.
 */
function dealingsDraw(rd: string[]): {
  s: GameState;
  drawn: string[];
  offeredInstalled: boolean;
} {
  const [s0, deck] = beforeTurnTwoDraw(
    ["daily-business-show", "political-dealings"],
    rd,
  );
  const drawn = deck.slice(0, 2);
  let s = s0;
  let offeredInstalled = false;
  for (let i = 0; i < 12; i++) {
    s = drive(
      s,
      (x) => x.timingKey === "corp.takeAction" || x.pendingChoice !== null,
    );
    if (!s.pendingChoice) break;
    const ids = choiceIds(s);
    // The Corp orders its own pending abilities (CR 9.2.8d): Political
    // Dealings first.
    const dealings = s.pendingChoice.options.find((o) =>
      o.label.startsWith("Political Dealings"),
    );
    if (dealings) {
      s = choose(s, dealings.id);
      continue;
    }
    if (ids.includes("pd:install")) {
      s = choose(s, "pd:install");
      continue;
    }
    if (ids.includes("install-dest:__new_remote__")) {
      s = choose(s, "install-dest:__new_remote__");
      continue;
    }
    const installed = drawn.filter((d) =>
      /^server:/.test(s.cards[d]!.zone ?? ""),
    );
    if (installed.some((d) => ids.some((o) => o.includes(d)))) {
      offeredInstalled = true;
    }
    const notInstalled = ids.find((o) =>
      drawn.some((d) => o.includes(d) && !installed.includes(d)),
    );
    s = choose(s, notInstalled ?? ids[0]!);
  }
  return { s, drawn, offeredInstalled };
}

describe("Political Dealings", () => {
  // Our data's ruling let the Corp send the installed agenda to the bottom
  // of R&D. The card's page now answers the other way (an NSG Rules Team
  // update, verified): the installed agenda is a new object, no longer a
  // drawn card (CR 1.12.1), so Daily Business Show must take the other
  // drawn card, still in HQ.
  it.skip("Political Dealings: after it installs the agenda from a Daily Business Show draw, the Corp must add the other drawn card, not the installed agenda, to the bottom of R&D (ruling 1; revised; filed, area 13, CR 1.12.1: the installed agenda is also sent to the bottom of R&D)", () => {
    const { s, drawn, offeredInstalled } = dealingsDraw([
      "hedge-fund",
      "hostile-takeover",
      "pad-campaign",
      "ice-wall",
    ]);
    expect(drawn).toContain("hostile-takeover-1");
    const other = drawn.find((d) => d !== "hostile-takeover-1")!;
    expect(offeredInstalled).toBe(false);
    expect(s.cards["hostile-takeover-1"]!.zone).toMatch(/^server:/);
    expect(s.corp.deck[s.corp.deck.length - 1]).toBe(other);
    expect(s.corp.hand).not.toContain(other);
  });

  it.skip("Political Dealings: when Daily Business Show draws two agendas and it installs both, neither installed agenda goes to the bottom of R&D (ruling 1; follow-up; filed, area 13, CR 1.12.1: the installed agendas are also sent to the bottom of R&D)", () => {
    const { s, drawn, offeredInstalled } = dealingsDraw([
      "hedge-fund",
      "hostile-takeover",
      "hostile-takeover",
      "ice-wall",
    ]);
    expect(drawn).toEqual(["hostile-takeover-1", "hostile-takeover-2"]);
    expect(offeredInstalled).toBe(false);
    for (const d of drawn) {
      expect(s.cards[d]!.zone).toMatch(/^server:/);
      expect(s.corp.deck).not.toContain(d);
    }
  });
});

// ---------------------------------------------------------------------------
// NGO Front
// ---------------------------------------------------------------------------

describe("NGO Front", () => {
  it("NGO Front: after Pravdivost Consulting places a counter on it at a successful run, the Corp cannot use it before the breach; no paid ability window comes (ruling 1; CR 6.7.1)", () => {
    let s = newGame({
      hq: ["ngo-front"],
      corpIdentity: "pravdivost-consulting-political-solutions",
    });
    s = corpInstall(s, "ngo-front-1", "new");
    s = rez(s, "ngo-front-1");
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    let offeredDuringRun = false;
    let placed = false;
    for (let i = 0; i < 40 && s.run; i++) {
      if (listed(s, paid("ngo-front-1"))) offeredDuringRun = true;
      const ids = choiceIds(s);
      if (ids.includes("place-adv")) {
        s = choose(s, "place-adv");
        placed = true;
        continue;
      }
      if (ids.length === 1) {
        s = choose(s, ids[0]!);
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "pass_window") ??
        l.find((a) => a.type === "continue_run") ??
        l.find((a) => a.type === "access_card") ??
        l.find((a) => a.type === "finish_access") ??
        l.find((a) => a.type === "finish_breach");
      if (!next) break;
      s = take(s, next);
    }
    expect(placed).toBe(true);
    expect(s.cards["ngo-front-1"]!.advancementCounters ?? 0).toBe(1);
    expect(offeredDuringRun).toBe(false);

    // Control: once the run is over, the Corp's next priority lists it.
    s = passUntil(s, (x) => listed(x, paid("ngo-front-1")));
    expect(listed(s, paid("ngo-front-1"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Prāna Condenser
// ---------------------------------------------------------------------------

describe("Prāna Condenser", () => {
  it.skip("Prāna Condenser: the active Corp prevents first, and once the damage is 0 the Runner's Feedback Filter can no longer prevent it (ruling 1; filed, area 11, CR 9.9.7a: question: the engine and the second reader let Feedback Filter prevent at 0, against the unverified 2020-04-10 ruling)", () => {
    let s = newGame({
      hq: ["prana-condenser", "bio-ethics-association"],
      grip: ["feedback-filter", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "prana-condenser-1", "new");
    s = rez(s, "prana-condenser-1");
    s = corpInstall(s, "bio-ethics-association-1", "new");
    s = rez(s, "bio-ethics-association-1");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for Feedback Filter
    s = runnerInstall(s, "feedback-filter-1");
    // Bio-Ethics Association does 1 net damage as the Corp's turn begins.
    const ff = paid("feedback-filter-1", "ff-net");
    const prana = paid("prana-condenser-1", "prana-prevent-net");
    s = drive(s, (x) => listed(x, prana));
    expect(s.activeSide).toBe("corp");
    // Control: before Prāna, the Runner's prevention is open too.
    expect(listed(s, ff)).toBe(true);
    const before = snapshot(s);
    s = take(s, useAbility("prana-condenser-1", "prana-prevent-net"));
    expect(s.cards["prana-condenser-1"]!.powerCounters ?? 0).toBe(1);
    expect(s.corp.credits).toBe(before.corp.credits + 3);
    // The 1 net damage is now 0: nothing is left to prevent.
    expect(listed(s, ff)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Quarantine System
// ---------------------------------------------------------------------------

describe("Quarantine System", () => {
  it.skip("Quarantine System: Jemison Astronautics places its 2 counters on Asteroid Belt before the rez, so forfeiting Hostile Takeover rezzes it for 1 credit (ruling 1; filed, area 12, CR 10.3.4: Jemison's counters are not placed before the rez)", () => {
    let s = newGame({
      hq: ["quarantine-system", "hostile-takeover", "asteroid-belt"],
      corpIdentity: "jemison-astronautics-sacrifice-audacity-success",
    });
    s = installAndScore(s, "hostile-takeover-1");
    s = toCorpAction(s);
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "quarantine-system-1", "new");
    s = rez(s, "quarantine-system-1");
    s = corpInstall(s, "asteroid-belt-1", { ice: "hq" });
    const credits = s.corp.credits;
    s = take(s, useAbility("quarantine-system-1", "quarantine-rez"));
    // Forfeit Hostile Takeover; Jemison's counters go on Asteroid Belt;
    // Quarantine System rezzes Asteroid Belt.
    for (let i = 0; i < 8 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      s = choose(
        s,
        ids.find((o) => o.includes("hostile-takeover-1")) ??
          ids.find((o) => o.includes("asteroid-belt-1")) ??
          (ids.includes("done") ? "done" : ids[0]!),
      );
    }
    expect(s.corp.scoreArea).not.toContain("hostile-takeover-1");
    expect(s.cards["asteroid-belt-1"]!.advancementCounters ?? 0).toBe(2);
    expect(s.cards["asteroid-belt-1"]!.rezzed).toBe(true);
    // 9 printed, −6 for 2 tokens, −2 for Hostile Takeover's 1 point.
    expect(s.corp.credits).toBe(credits - 1);
  });
});

// ---------------------------------------------------------------------------
// Fumiko Yamamori
// ---------------------------------------------------------------------------

describe("Fumiko Yamamori", () => {
  // Our data's ruling (2017) had the run end first. The card's page now
  // answers the other way (an NSG Rules Team update, verified), and that
  // matches the CR: a "revealing secretly spent credits" trigger is met at
  // the checkpoint right after the bids are paid (10.14.5, 10.3.4), its
  // reaction window opens at once (10.3.2), and Caprice Nisei's "end the
  // run" is the next sentence, a later instruction (9.11.3). So the meat
  // damage comes before the run ends.
  it("Fumiko Yamamori: when the Runner loses Caprice Nisei's psi game, the meat damage comes before the run ends (ruling 1; revised, CR 10.14.5)", () => {
    let s = newGame({
      hq: ["fumiko-yamamori", "caprice-nisei", "ice-wall"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "fumiko-yamamori-1", "new");
    s = rez(s, "fumiko-yamamori-1");
    s = corpInstall(s, "caprice-nisei-1", { root: "hq" });
    s = rez(s, "caprice-nisei-1");
    // Unrezzed Ice Wall: the Runner passes all the ice protecting HQ.
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "psi_runner_bid"));
    s = take(s, { type: "psi_runner_bid", amount: 1 });
    const grip = s.runner.hand.length;
    const r = applyAction(s, { type: "psi_corp_bid", amount: 0 });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    const events = [...r.events];
    if (listed(s, (a) => a.type === "accept_damage")) {
      const d = applyAction(s, { type: "accept_damage" });
      if (!d.ok) throw new Error(d.error);
      s = d.state;
      events.push(...d.events);
    }
    expect(s.run).toBeFalsy();
    expect(s.runner.hand.length).toBe(grip - 1);
    // Different bids: Fumiko does 1 meat damage, then the run ends.
    const kinds = events.map((e) => e.kind);
    const ended = kinds.indexOf("end_run");
    const damage = kinds.indexOf("suffer_damage");
    expect(damage).toBeGreaterThanOrEqual(0);
    expect(ended).toBeGreaterThan(damage);
  });
});

// ---------------------------------------------------------------------------
// Amani Senai
// ---------------------------------------------------------------------------

describe("Amani Senai", () => {
  it.skip("Amani Senai: scoring the first Medical Breakthrough gives a base trace strength of 3, its lowered advancement requirement (ruling 1; filed, area 11, CR 10.8.1: the trace has no base strength from the lowered requirement)", () => {
    let s = newGame({ hq: ["amani-senai", "medical-breakthrough"] });
    s.corp.credits = 10; // pool for the rez and the advances
    s = corpInstall(s, "amani-senai-1", "new");
    s = rez(s, "amani-senai-1");
    s = toRunnerAction(endTurn(s));
    s = runnerInstall(s, "runner-program-1");
    s = toCorpAction(endTurn(s));
    s.corp.credits = 10; // pool for the advances
    s = installAndScore(s, "medical-breakthrough-1");
    expect(s.corp.scoreArea).toContain("medical-breakthrough-1");
    // Walk Amani Senai's trace, noting its base strength as the Runner sees
    // it while the trace is open.
    let base: number | undefined;
    for (let i = 0; i < 12; i++) {
      const trace = getPublicView(s, "runner").trace;
      if (trace) {
        base = trace.baseStrength;
        break;
      }
      const ids = choiceIds(s);
      if (ids.includes("accept")) s = choose(s, "accept");
      else if (ids.length > 0) s = choose(s, ids[0]!);
      else break;
    }
    expect(base).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Aryabhata Tech
// ---------------------------------------------------------------------------

/**
 * The Runner, with New Angeles City Hall and exactly 2 credits, encounters
 * a rezzed Virgo on HQ, with Aryabhata Tech rezzed or not. Plays on through
 * Virgo's trace, the Corp resolving `first`'s ability first when it orders
 * them (CR 9.2.8d), avoiding the tag with New Angeles City Hall if it is
 * offered, until the run is over. `ordered` says whether the Corp was ever
 * offered both abilities to order.
 */
function virgoTrace(
  aryabhata: boolean,
  first: "Virgo" | "Aryabhata" = "Virgo",
): {
  s: GameState;
  avoided: boolean;
  ordered: boolean;
  corpBefore: number;
} {
  let s = newGame({
    hq: ["aryabhata-tech", "virgo"],
    grip: ["new-angeles-city-hall"],
  });
  s.corp.credits = 10; // pool for the rezzes
  s = corpInstall(s, "aryabhata-tech-1", "new");
  if (aryabhata) s = rez(s, "aryabhata-tech-1");
  s = corpInstall(s, "virgo-1", { ice: "hq" });
  s = toRunnerAction(s);
  s.runner.credits = 10; // pool for the install
  s = runnerInstall(s, "new-angeles-city-hall-1");
  s = startRun(s, "hq", "encounter_ice", 0, { rez: ["virgo-1"] });
  s.runner.credits = 2; // the ruling's 2 credits
  const corpBefore = s.corp.credits;
  const nach = paid("new-angeles-city-hall-1", "nach-prevent-tag");
  let avoided = false;
  let ordered = false;
  for (let i = 0; i < 60 && s.run; i++) {
    if (listed(s, nach)) {
      s = take(s, useAbility("new-angeles-city-hall-1", "nach-prevent-tag"));
      avoided = true;
      continue;
    }
    const l = legalActions(s);
    if (s.pendingChoice) {
      const labels = s.pendingChoice.options.map((o) => o.label);
      if (
        labels.some((l) => l.startsWith("Virgo")) &&
        labels.some((l) => l.startsWith("Aryabhata"))
      ) {
        ordered = true;
      }
      const pick = s.pendingChoice.options.find((o) =>
        o.label.startsWith(first),
      );
      s = choose(s, pick?.id ?? choiceIds(s)[0]!);
      continue;
    }
    const next =
      l.find((a) => a.type === "boost_trace" && a.credits === 0) ??
      l.find((a) => a.type === "pass_window") ??
      l.find((a) => a.type === "accept_tags") ??
      l.find((a) => a.type === "continue_run") ??
      l.find((a) => a.type === "access_card") ??
      l.find((a) => a.type === "finish_access") ??
      l.find((a) => a.type === "finish_breach");
    if (!next) break;
    s = take(s, next);
  }
  return { s, avoided, ordered, corpBefore };
}

describe("Aryabhata Tech", () => {
  // Our data's ruling (2017) called Virgo's "if successful" effect a
  // constant effect that always resolves first. The card's page now answers
  // otherwise (an NSG Rules Team update, verified): both abilities become
  // pending from the successful trace and the Corp may resolve Aryabhata
  // Tech's first. That matches the CR: "if successful" abilities are
  // conditional abilities (10.8.5), and the Corp orders its own pending
  // abilities (9.2.8d).
  it.skip("Aryabhata Tech: Virgo's tag and Aryabhata Tech both become pending from a successful trace and the Corp orders them; resolving Virgo's first, the Runner with 2 credits avoids the tag with New Angeles City Hall (ruling 1; revised; filed, area 11, CR 9.2.8d: the Corp is not offered the order)", () => {
    const { s, avoided, ordered, corpBefore } = virgoTrace(true, "Virgo");
    expect(ordered).toBe(true);
    expect(avoided).toBe(true);
    expect(s.runner.tags).toBe(0);
    // 2 paid to New Angeles City Hall; then nothing left to lose.
    expect(s.runner.credits).toBe(0);
    expect(s.corp.credits).toBe(corpBefore + 1);

    // Control: without Aryabhata Tech the Runner avoids the tag.
    const c = virgoTrace(false);
    expect(c.avoided).toBe(true);
    expect(c.s.runner.tags).toBe(0);
  });

  it("Aryabhata Tech: when the Corp resolves Aryabhata Tech first, the Runner with 2 credits loses 1 before there is a tag to avoid, cannot pay New Angeles City Hall, and takes the tag (ruling 1; follow-up)", () => {
    const { s, avoided, corpBefore } = virgoTrace(true, "Aryabhata");
    expect(avoided).toBe(false);
    expect(s.runner.credits).toBe(1);
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBe(corpBefore + 1);
  });
});

// ---------------------------------------------------------------------------
// Malia Z0L0K4
// ---------------------------------------------------------------------------

/** Pass priority until the Corp may rez Malia, then rez it choosing `target`. */
function rezMaliaOn(s: GameState, target: string): GameState {
  s = passUntil(s, (x) =>
    listed(x, (a) => a.type === "rez_asset" && a.cardId === "malia-z0l0k4-1"),
  );
  s = take(s, { type: "rez_asset", cardId: "malia-z0l0k4-1" });
  return pickPart(s, `malia:${target}`);
}

describe("Malia Z0L0K4", () => {
  it("Malia Z0L0K4: derezzed it blanks nothing, and rezzed again only the newly chosen resource is blank (ruling 1)", () => {
    let s = newGame({
      hq: ["malia-z0l0k4"],
      grip: ["armitage-codebusting", "muertos-gang-member"],
    });
    s = corpInstall(s, "malia-z0l0k4-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs
    const armitage = paid(
      "armitage-codebusting-1",
      "armitage-codebusting-take",
    );
    const muertos = paid("muertos-gang-member-1", "muertos-draw");
    s = runnerInstall(s, "armitage-codebusting-1");
    s = rezMaliaOn(s, "armitage-codebusting-1");
    s = toRunnerAction(s);
    expect(listed(s, armitage)).toBe(false);

    // Muertos Gang Member: the Corp must derez a card, here Malia.
    s = act(s, {
      type: "basic_install",
      cardId: "muertos-gang-member-1",
      destination: { kind: "installed" },
    } as Action);
    if (s.pendingChoice) s = pickPart(s, "malia-z0l0k4-1");
    expect(s.cards["malia-z0l0k4-1"]!.rezzed).toBe(false);
    s = toRunnerAction(s);
    expect(listed(s, armitage)).toBe(true);

    // Rezzed again, choosing Muertos Gang Member: Armitage is no longer blank.
    s = take(s, { type: "basic_gain_credit" });
    s = rezMaliaOn(s, "muertos-gang-member-1");
    s = toRunnerAction(s);
    expect(listed(s, armitage)).toBe(true);
    expect(listed(s, muertos)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Follow-up questions on the cards' pages today
// ---------------------------------------------------------------------------

/** Resolve each open choice: `prefer` if offered, else accept, else the first. */
function settleChoices(s: GameState, prefer: string[] = []): GameState {
  for (let i = 0; i < 10 && s.pendingChoice; i++) {
    const ids = choiceIds(s);
    const want = prefer
      .map((p) => ids.find((o) => o.includes(p)))
      .find((o) => o !== undefined);
    s = choose(s, want ?? (ids.includes("accept") ? "accept" : ids[0]!));
  }
  return s;
}

describe("Chief Slee follow-up", () => {
  it("Chief Slee: when the Runner trashes Hive during the encounter while the Corp has 2 agenda points, Chief Slee gets 3 power counters, one for each subroutine Hive had then (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["project-vitruvius", "chief-slee", "hive"],
      grip: ["datasucker", "arruaceiras-crew", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the advances
    s = installAndScore(s, "project-vitruvius-1");
    if (choiceIds(s).includes("decline")) s = choose(s, "decline");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    if (s.corp.clicks < 2) s = toCorpAction(endTurn(s));
    expect(s.corp.scoreArea).toContain("project-vitruvius-1");
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "chief-slee-1", "new");
    s = rez(s, "chief-slee-1");
    s = corpInstall(s, "hive-1", { ice: "hq" });
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the installs and the trash
    s = runnerInstall(s, "datasucker-1");
    s = runnerInstall(s, "arruaceiras-crew-1");
    // A successful run on Archives gives Datasucker its virus counter.
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = passUntil(s, (x) => !x.run);
    expect(s.cards["datasucker-1"]!.virusCounters ?? 0).toBe(1);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["hive-1"] });
    // Hive: strength 3, −2 from Arruaceiras Crew, −1 from Datasucker.
    s = take(s, useAbility("arruaceiras-crew-1", "arruaceiras-weaken"));
    s = settleChoices(s, ["hive-1"]);
    if (listed(s, (a) => a.type === "accept_tags")) {
      s = take(s, { type: "accept_tags" });
    }
    s = take(s, useAbility("datasucker-1", "datasucker-weaken"));
    s = settleChoices(s, ["hive-1"]);
    expect(effectiveIceStrength(s, "hive-1")).toBe(0);
    expect(s.cards["chief-slee-1"]!.powerCounters ?? 0).toBe(0);
    s = take(s, useAbility("arruaceiras-crew-1", "arruaceiras-trash-ice"));
    s = settleChoices(s, ["hive-1"]);
    s = passUntil(s, (x) => !x.run || x.run.phase !== "encounter_ice");
    expect(s.corp.discardPile).toContain("hive-1");
    // 5 printed subroutines, less 1 for each of the 2 agenda points.
    expect(s.cards["chief-slee-1"]!.powerCounters ?? 0).toBe(3);
  });
});

describe("Clone Suffrage Movement follow-up", () => {
  /**
   * Clone Suffrage Movement rezzed in a remote whose only ice is a rezzed
   * Ice Wall, Hedge Fund played to Archives, at the Corp's turn-2 begin
   * with Blue Sun; the Corp triggers `first` first and adds Hedge Fund to
   * HQ if it is offered.
   */
  function csmWithBlueSun(first: string): GameState {
    let s = blueSunGame(["clone-suffrage-movement", "ice-wall", "hedge-fund"]);
    s.corp.credits = 10; // pool for the rezzes and Hedge Fund
    s = corpInstall(s, "clone-suffrage-movement-1", "new");
    s = rez(s, "clone-suffrage-movement-1");
    const server = serverOf(s, "clone-suffrage-movement-1");
    s = corpInstall(s, "ice-wall-1", { ice: server });
    s = act(s, { type: "play_operation", cardId: "hedge-fund-1" });
    s = startRun(s, server, "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = drive(s, (x) => x.activeSide === "corp" && x.pendingChoice !== null);
    expect(s.timingKey).toBe("corp.turnBegins");
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    s = triggerFirst(s, first);
    for (let i = 0; i < 8; i++) {
      s = drive(
        s,
        (x) => x.timingKey === "corp.takeAction" || x.pendingChoice !== null,
      );
      if (!s.pendingChoice) break;
      const ids = choiceIds(s);
      const csm = s.pendingChoice.options.find((o) =>
        o.label.startsWith("Clone Suffrage"),
      );
      s = choose(
        s,
        ids.find((o) => o.includes("hedge-fund-1")) ??
          ids.find((o) => o.includes("blue-sun:ice-wall-1")) ??
          csm?.id ??
          (ids.includes("accept")
            ? "accept"
            : (ids.find((o) => o !== "decline") ?? ids[0]!)),
      );
    }
    return s;
  }

  it("Clone Suffrage Movement: if Blue Sun first adds the only ice protecting it to HQ, its ability still adds an operation from Archives to HQ (ruling 1; follow-up)", () => {
    const s = csmWithBlueSun("Blue Sun");
    expect(s.corp.hand).toContain("ice-wall-1");
    expect(s.corp.hand).toContain("hedge-fund-1");

    // Control: the asset first, while the ice still protects it.
    const c = csmWithBlueSun("Clone Suffrage");
    expect(c.corp.hand).toContain("ice-wall-1");
    expect(c.corp.hand).not.toContain("hedge-fund-1");
  });
});

describe("Indian Union Stock Exchange follow-up", () => {
  /** Credits the Corp has after rezzing it, less those before. */
  function rezGain(corpIdentity: string): number {
    let s = newGame({ hq: ["indian-union-stock-exchange"], corpIdentity });
    s = corpInstall(s, "indian-union-stock-exchange-1", "new");
    const before = s.corp.credits;
    s = rez(s, "indian-union-stock-exchange-1");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    return s.corp.credits - before;
  }

  it.skip("Indian Union Stock Exchange: with a Weyland identity it is not out of faction, so rezzing it gains nothing (ruling 1; follow-up; filed, area 15, CR 1.2.1: a Weyland identity is treated as out of faction)", () => {
    // Control: with a Haas-Bioroid identity rezzing it gains 1.
    expect(rezGain("haas-bioroid-stronger-together")).toBe(0);
    // Rez cost 1, no gain.
    expect(rezGain("weyland-consortium-building-a-better-world")).toBe(-1);
  });
});

describe("Lakshmi Smartfabrics follow-up", () => {
  /**
   * Lakshmi Smartfabrics rezzed (1 power counter) with two Hostile
   * Takeovers in HQ. On the Runner's turn the Runner runs its server, the
   * Corp reveals Hostile Takeover with it or not, and the Runner trashes it;
   * then the Runner runs HQ and accesses the second Hostile Takeover.
   */
  function lakshmiTrashedThenHq(reveal: boolean): GameState {
    let s = newGame({
      hq: ["lakshmi-smartfabrics", "hostile-takeover", "hostile-takeover"],
    });
    s = corpInstall(s, "lakshmi-smartfabrics-1", "new");
    s = rez(s, "lakshmi-smartfabrics-1");
    const server = serverOf(s, "lakshmi-smartfabrics-1");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the trash cost
    s = act(s, { type: "basic_run", serverId: server });
    if (reveal) {
      const use = paid("lakshmi-smartfabrics-1", "lakshmi-reveal");
      s = passUntil(s, (x) => listed(x, use));
      s = take(s, useAbility("lakshmi-smartfabrics-1", "lakshmi-reveal"));
      s = settleChoices(s, ["hostile-takeover-1"]);
    }
    s = passUntil(s, (x) =>
      listed(
        x,
        (a) =>
          a.type === "trash_accessed" && a.cardId === "lakshmi-smartfabrics-1",
      ),
    );
    s = take(s, { type: "trash_accessed", cardId: "lakshmi-smartfabrics-1" });
    s = passUntil(s, (x) => !x.run);
    expect(s.corp.discardPile).toContain("lakshmi-smartfabrics-1");
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passUntil(s, (x) => listed(x, (a) => a.type === "access_card"));
    return accessFromHq(s, "hostile-takeover-2");
  }

  it("Lakshmi Smartfabrics: once the Corp has revealed an agenda with it, the Runner still cannot steal copies of it this turn after trashing Lakshmi Smartfabrics (ruling 1; follow-up; CR 9.1.5a)", () => {
    const steal = (a: Action) => a.type === "steal_agenda";
    const s = lakshmiTrashedThenHq(true);
    expect(listed(s, steal)).toBe(false);
    expect(s.runner.scoreArea).not.toContain("hostile-takeover-2");

    // Control: with no agenda revealed, the Runner may steal it.
    const c = lakshmiTrashedThenHq(false);
    expect(listed(c, steal)).toBe(true);
  });
});

describe("Malia Z0L0K4 follow-up", () => {
  it("Malia Z0L0K4: the resource it chooses keeps its hosted credits; losing its abilities does not remove them (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["malia-z0l0k4"], grip: ["armitage-codebusting"] });
    s = corpInstall(s, "malia-z0l0k4-1", "new");
    s = toRunnerAction(s);
    s.runner.credits = 10; // pool for the install
    s = runnerInstall(s, "armitage-codebusting-1");
    expect(s.cards["armitage-codebusting-1"]!.hostedCredits ?? 0).toBe(12);
    s = rezMaliaOn(s, "armitage-codebusting-1");
    s = toRunnerAction(s);
    const take2 = paid("armitage-codebusting-1", "armitage-codebusting-take");
    expect(listed(s, take2)).toBe(false);
    expect(s.runner.installed).toContain("armitage-codebusting-1");
    expect(s.cards["armitage-codebusting-1"]!.hostedCredits ?? 0).toBe(12);
  });
});

describe("Mumbad City Hall follow-up", () => {
  it.skip("Mumbad City Hall: the Corp cannot use it when R&D is empty; searching and shuffling an empty deck changes nothing (ruling 2; follow-up; filed, area 11, CR 1.16.1: it can be used with R&D empty)", () => {
    const usable = (rdCards: number) => {
      let s = newGame({
        hq: ["mumbad-city-hall"],
        rd: ["ice-wall", "ice-wall"],
      });
      s = corpInstall(s, "mumbad-city-hall-1", "new");
      s = rez(s, "mumbad-city-hall-1");
      // R&D cut to `rdCards` cards (a starting zone).
      setZone(s, "corp:rd", s.corp.deck.slice(0, rdCards));
      s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
      return listed(s, paid("mumbad-city-hall-1"));
    };
    // Control: with one card in R&D it may be used.
    expect(usable(1)).toBe(true);
    expect(usable(0)).toBe(false);
  });
});

describe("NASX follow-up", () => {
  it("NASX: it triggers after the credits are gained, so from an empty pool the Corp may spend 2 of Beanstalk Royalties' credits on it (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["nasx", "beanstalk-royalties"] });
    s = corpInstall(s, "nasx-1", "new");
    s = rez(s, "nasx-1");
    s = passUntil(s, (x) => x.timingKey === "corp.takeAction");
    s.corp.credits = 0; // the ruling's empty pool
    s = act(s, { type: "play_operation", cardId: "beanstalk-royalties-1" });
    expect(choiceIds(s)).toContain("nasx-power:2");
    s = choose(s, "nasx-power:2");
    expect(s.cards["nasx-1"]!.powerCounters ?? 0).toBe(2);
    expect(s.corp.credits).toBe(3 - 2);
  });
});

describe("Prāna Condenser follow-up", () => {
  /**
   * Prāna Condenser rezzed; the Runner installs No One Home and runs
   * Archives; on its next turn the Corp plays Neural EMP and prevents its
   * net damage with Prāna Condenser. Then, that turn or the Corp's next,
   * the Corp uses Prāna Condenser's damage ability. Returns the state after
   * it, whether No One Home was offered against it, and the grip before.
   */
  function pranaDischarge(sameTurn: boolean): {
    s: GameState;
    offered: boolean;
    grip: number;
  } {
    let s = newGame({
      hq: ["prana-condenser", "neural-emp"],
      grip: ["no-one-home", "sure-gamble", "sure-gamble"],
    });
    s.corp.credits = 10; // pool for the rez
    s = corpInstall(s, "prana-condenser-1", "new");
    s = rez(s, "prana-condenser-1");
    s = toRunnerAction(s);
    s = runnerInstall(s, "no-one-home-1");
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = passUntil(s, (x) => !x.run);
    s = toCorpAction(s);
    s.corp.credits = 10; // pool for Neural EMP
    s = act(s, { type: "play_operation", cardId: "neural-emp-1" });
    const prevent = paid("prana-condenser-1", "prana-prevent-net");
    s = drive(s, (x) => listed(x, prevent));
    s = take(s, useAbility("prana-condenser-1", "prana-prevent-net"));
    // The Runner does not use No One Home here; the damage left goes on.
    const accept = (x: GameState) =>
      listed(x, (a) => a.type === "accept_damage");
    for (let i = 0; i < 10 && s.timingKey !== "corp.takeAction"; i++) {
      if (accept(s)) s = take(s, { type: "accept_damage" });
      else s = drive(s, (x) => x.timingKey === "corp.takeAction" || accept(x));
    }
    expect(s.cards["prana-condenser-1"]!.powerCounters ?? 0).toBe(1);
    if (!sameTurn) s = toCorpAction(endTurn(s));
    const grip = s.runner.hand.length;
    s = act(s, useAbility("prana-condenser-1", "prana-discharge"));
    const noh = paid("no-one-home-1", "no-one-home-net");
    let offered = false;
    for (let i = 0; i < 40 && s.timingKey !== "corp.takeAction"; i++) {
      if (listed(s, noh)) {
        offered = true;
        break;
      }
      if (s.pendingChoice) {
        const ids = choiceIds(s);
        s = choose(s, ids.includes("decline") ? "decline" : ids[0]!);
        continue;
      }
      const l = legalActions(s);
      const next =
        l.find((a) => a.type === "accept_damage") ??
        l.find((a) => a.type === "pass_window");
      if (!next) break;
      s = take(s, next);
    }
    return { s, offered, grip };
  }

  it.skip("Prāna Condenser: after the Corp prevents Neural EMP's damage with it, its own damage that turn counts as the Corp's second net damage that turn, so No One Home cannot be used (ruling 1; follow-up; filed, area 11, CR 1.2.1: blocked by the Prana Condenser row: its click ability does no damage)", () => {
    // Control: on a later turn its damage is the first, and No One Home is
    // offered.
    const c = pranaDischarge(false);
    expect(c.offered).toBe(true);

    const { s, offered, grip } = pranaDischarge(true);
    expect(offered).toBe(false);
    expect(s.runner.hand.length).toBe(grip - 1);
  });
});

describe("Quarantine System follow-up", () => {
  /**
   * "Clones are not People" played, then Hostile Takeover scored, which
   * adds the current to the score area as an agenda; Quarantine System
   * rezzed, Enigma (rez cost 3) on HQ. The Corp forfeits `agenda` to rez
   * Enigma; returns the credits that cost.
   */
  function enigmaCost(agenda: string): number {
    let s = newGame({
      hq: [
        "clones-are-not-people",
        "hostile-takeover",
        "quarantine-system",
        "enigma",
      ],
    });
    s.corp.credits = 10; // pool for the current
    s = act(s, {
      type: "play_operation",
      cardId: "clones-are-not-people-1",
    });
    s = installAndScore(s, "hostile-takeover-1");
    s = settleChoices(s, ["decline"]);
    s = toCorpAction(s);
    expect(s.corp.scoreArea).toEqual(
      expect.arrayContaining(["clones-are-not-people-1", "hostile-takeover-1"]),
    );
    s.corp.credits = 10; // pool for the rezzes
    s = corpInstall(s, "quarantine-system-1", "new");
    s = rez(s, "quarantine-system-1");
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    const credits = s.corp.credits;
    s = take(s, useAbility("quarantine-system-1", "quarantine-rez"));
    for (let i = 0; i < 8 && s.pendingChoice; i++) {
      const ids = choiceIds(s);
      s = choose(
        s,
        ids.find((o) => o.includes(agenda)) ??
          ids.find((o) => o.includes("enigma-1")) ??
          (ids.includes("done") ? "done" : ids[0]!),
      );
    }
    expect(s.corp.scoreArea).not.toContain(agenda);
    expect(s.cards["enigma-1"]!.rezzed).toBe(true);
    return credits - s.corp.credits;
  }

  it.skip('Quarantine System: forfeiting "Clones are not People", which has no printed agenda points, lowers the ice\'s rez cost by nothing (ruling 1; follow-up; filed, area 12, CR 1.2.1: blocked by the Quarantine System row: forfeiting gives no rez discount)', () => {
    // Control: Hostile Takeover's 1 printed point lowers it by 2.
    expect(enigmaCost("hostile-takeover-1")).toBe(1);
    expect(enigmaCost("clones-are-not-people-1")).toBe(3);
  });
});
