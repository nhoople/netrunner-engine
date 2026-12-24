/**
 * Official rulings on assets, TL-rulings-3b batch asset-1 (CR audit tool
 * 1.14), second half. The first half is rulings-3b-asset-1.test.ts.
 *
 * Each it() names a card, states what happens in plain words, and ends with
 * the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves from `newGame`; the only things set
 * directly are credit pools and the Corp's first bad publicity (how they
 * came about is not what a test is about) and which cards each player starts
 * with in HQ and the grip. The expected values come from the printed text
 * and the CR (v26.03), not from the engine.
 *
 * No test: Executive Search Firm (ruling 3) and Ibrahim Salem (ruling 3) are
 * about influence in deck building (CR 2.14.3), and Jeeves Model Bioroids
 * (ruling 3) about what players may ask each other (CR 10.2.2b).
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
import { expectStateDelta, snapshot } from "../effects/kind-coverage.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  serverOf,
} from "../helpers/game.js";
import { engineIdView } from "../helpers/seatView.js";
import { setZone } from "../helpers/setup.js";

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
const EDITORIAL = "editorial-division-ad-nihilum";

/** Take one listed action exactly, with no passing around it. */
function take(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

function listed(s: GameState, match: (a: Action) => boolean): boolean {
  return legalActions(s).some(match);
}

/** Take the listed action that matches, or throw naming what is listed. */
function takeA(s: GameState, match: (a: Action) => boolean): GameState {
  const found = legalActions(s).find(match);
  if (!found) {
    throw new Error(
      `not listed at ${s.timingKey}: ${JSON.stringify(legalActions(s))}`,
    );
  }
  return take(s, found);
}

const uses = (cardId: string, abilityId?: string) => (a: Action) =>
  a.type === "use_paid_ability" &&
  a.cardId === cardId &&
  (abilityId === undefined || a.abilityId === abilityId);

const rezzes = (cardId: string) => (a: Action) =>
  (a.type === "rez_ice" || a.type === "rez_asset") && a.cardId === cardId;

const accesses = (a: Action) => a.type === "access_card";
const trashes = (cardId: string) => (a: Action) =>
  a.type === "trash_accessed" && a.cardId === cardId;

const optionText = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => `${o.id} (${o.label})`);

/** Whether an open choice has an option whose id or label matches. */
const offered = (s: GameState, want: RegExp): boolean =>
  optionText(s).some((o) => want.test(o));

/** Answer the open choice with the first option whose id or label matches. */
function pick(s: GameState, want: RegExp): GameState {
  const option = (s.pendingChoice?.options ?? []).find(
    (o) => want.test(o.id) || want.test(o.label),
  );
  if (!option) {
    throw new Error(
      `no option ${want} at ${s.timingKey}: ${optionText(s).join(", ")}`,
    );
  }
  return take(s, { type: "choose_option", optionId: option.id });
}

/** The choice is only the breach itself, with nothing to decide. */
const onlyBreach = (s: GameState) =>
  s.pendingChoice?.options.length === 1 &&
  s.pendingChoice.options[0]!.id === "breach";

/**
 * Pass windows and go on with the run until `stop` holds, a choice opens, or
 * a player has to do something else (such as access a card).
 */
function pass(
  s: GameState,
  stop: (s: GameState) => boolean = () => false,
): GameState {
  for (let i = 0; i < 60; i++) {
    if (onlyBreach(s)) {
      s = pick(s, /^breach$/);
      continue;
    }
    if (stop(s) || s.pendingChoice || s.done) return s;
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) return s;
    s = take(s, next);
  }
  throw new Error(`pass: no stop at ${s.timingKey}`);
}

/** Start a basic run and pass until something has to be decided. */
function run(
  s: GameState,
  serverId: ServerId,
  stop?: (s: GameState) => boolean,
): GameState {
  return pass(act(s, { type: "basic_run", serverId }), stop);
}

const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const rezzed = (s: GameState, id: string) => s.cards[id]!.rezzed === true;
const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;

/** The ids `putCard` gives to these cards, dealt in this order. */
function dealtIds(defIds: readonly string[]): string[] {
  const count: Record<string, number> = {};
  return defIds.map((id) => `${id}-${(count[id] = (count[id] ?? 0) + 1)}`);
}

/**
 * A new game with exactly `hq` in HQ and `grip` in the grip at the Corp's
 * first action, and credits enough for the Corp's costs. The Corp draws `rd`
 * from its second turn on, in that order.
 */
function game(
  hq: readonly string[],
  o: { grip?: string[]; rd?: string[]; stack?: string[]; corp?: string } = {},
): GameState {
  const grip = o.grip ?? [];
  const s = newGame({
    corpIdentity: o.corp ?? PLAIN_CORP,
    runnerIdentity: PLAIN_RUNNER,
    hq,
    grip,
    rd: ["pad-campaign", ...(o.rd ?? []), ...Array(8).fill("ice-wall")],
    stack: [...(o.stack ?? []), ...Array(8).fill("sure-gamble")],
  });
  setZone(s, "corp:hq", dealtIds(hq));
  setZone(s, "runner:grip", dealtIds(grip));
  s.corp.credits = 20;
  return s;
}

/** End the Corp's turn; the Runner has `credits`, then installs. */
function runnerTurn(
  s: GameState,
  credits: number,
  ...installs: string[]
): GameState {
  s = endTurn(s);
  s.runner.credits = credits;
  for (const id of installs) s = runnerInstall(s, id);
  return s;
}

/**
 * Play on to the Corp's next turn, each click taking a credit, and stop at
 * the first choice as it begins, or at the Corp's first action.
 */
function toCorpTurn(s: GameState): GameState {
  if (s.activeSide === "corp") s = endTurn(s);
  for (let i = 0; i < 40; i++) {
    s = pass(
      s,
      (x) =>
        x.activeSide === "corp" &&
        (x.pendingChoice !== null || x.timingKey === "corp.takeAction"),
    );
    if (s.activeSide === "corp") return s;
    s = takeA(
      s,
      (a) =>
        a.type === "basic_gain_credit" || a.type === "discard_to_hand_size",
    );
  }
  throw new Error(`toCorpTurn: no stop at ${s.timingKey}`);
}

const isEnd = (a: Action) => a.type === "finish_access";
const optionIds = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.id);

// ---------------------------------------------------------------------------
// Front Company
// ---------------------------------------------------------------------------

describe("Front Company (CR 6.3.2a, 6.2.8b)", () => {
  it("Front Company: AgInfusion may still move the Runner's first run of the turn to a remote server, where it goes on and can succeed (ruling 1)", () => {
    const AG = "aginfusion-new-miracles-for-a-new-world";
    let s = game(["front-company", "pad-campaign", "palisade"], { corp: AG });
    s = rez(corpInstall(s, "front-company-1", "new"), "front-company-1");
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "palisade-1", { ice: "hq" });
    const remotes = [
      serverOf(s, "front-company-1"),
      serverOf(s, "pad-campaign-1"),
    ];
    s = runnerTurn(s, 10);
    // Control: no remote server can be named for the first run.
    const runs = (x: GameState) => (serverId: ServerId) =>
      listed(x, (a) => a.type === "basic_run" && a.serverId === serverId);
    expect(remotes.map(runs(s))).toEqual([false, false]);
    expect(runs(s)("hq")).toBe(true);
    for (const serverId of remotes) {
      expect(applyAction(s, { type: "basic_run", serverId }).ok).toBe(false);
    }

    s = run(s, "hq", (x) => listed(x, uses(`${AG}-1`)));
    s = takeA(s, uses(`${AG}-1`));
    expect(offered(s, new RegExp(`^server:${remotes[1]} `))).toBe(true);
    s = pick(s, new RegExp(`^server:${remotes[1]}$`));
    expect(zone(s, "palisade-1")).toBe("corp:archives");
    expect(s.run?.attackedServerId).toBe(remotes[1]);
    s = pass(s);
    expect(s.run?.attackedServerId).toBe(remotes[1]);
    expect(s.run?.successful).toBe(true);
    s = takeA(s, accesses);
    expect(s.run?.accessedCardIds).toEqual(["pad-campaign-1"]);
    s = pass(takeA(s, isEnd));

    // The first run is over, so remote servers can be named now.
    s = pass(s, (x) => x.timingKey === "runner.takeAction");
    expect(remotes.map(runs(s))).toEqual([true, true]);
  });
});

// ---------------------------------------------------------------------------
// Hearts and Minds
// ---------------------------------------------------------------------------

describe("Hearts and Minds (CR 1.18.3)", () => {
  it("Hearts and Minds: a card that only collects advancement counters is no card the Corp can advance, so neither counter can go on it (ruling 1)", () => {
    let s = game([
      "hearts-and-minds",
      "reconstruction-contract",
      "charlotte-cacador",
      "ice-wall",
      "ice-wall",
    ]);
    s = corpInstall(s, "reconstruction-contract-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = act(s, { type: "advance", cardId: "ice-wall-1" });
    s = toCorpTurn(s);
    s = rez(corpInstall(s, "hearts-and-minds-1", "new"), "hearts-and-minds-1");
    // Control: the text of Charlotte Caçador says the Corp can advance her.
    s = corpInstall(s, "charlotte-cacador-1", "new");
    s = corpInstall(s, "ice-wall-2", { ice: "rd" });
    s = toCorpTurn(s);
    expect(s.pendingChoice?.sourceId).toBe("hearts-and-minds-1");

    s = pick(s, /^move-adv$/);
    const moveTo = optionIds(s).join(" ");
    expect(moveTo).toContain("charlotte-cacador-1");
    expect(moveTo).toContain("ice-wall-2");
    expect(moveTo).not.toContain("reconstruction-contract-1");
    s = pick(pick(s, /ice-wall-2/), /^move-adv-from:ice-wall-1$/);
    expect(s.cards["ice-wall-1"]!.advancementCounters ?? 0).toBe(0);
    expect(s.cards["ice-wall-2"]!.advancementCounters).toBe(1);

    s = pick(s, /^place-adv$/);
    const placeOn = optionIds(s).join(" ");
    expect(placeOn).toContain("charlotte-cacador-1");
    expect(placeOn).toContain("ice-wall-1");
    expect(placeOn).not.toContain("reconstruction-contract-1");
    s = pick(s, /charlotte-cacador-1/);
    expect(s.cards["charlotte-cacador-1"]!.advancementCounters).toBe(1);
    expect(s.pendingChoice).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Humanoid Resources
// ---------------------------------------------------------------------------

const HUMANOID = "humanoid-resources-1";

/** The Corp's second turn, with Humanoid Resources rezzed. */
function humanoid(hq: string[], rd: string[], ...alsoRez: string[]): GameState {
  let s = game(["humanoid-resources", ...hq], { rd });
  for (const id of [HUMANOID, ...alsoRez]) {
    s = rez(corpInstall(s, id, "new"), id);
  }
  return toCorpTurn(s);
}

describe("Humanoid Resources (CR 5.2.2a, 9.11.4b, 8.5.5, 9.1.2a)", () => {
  it("Humanoid Resources: used as the first action of the turn, it may play Petty Cash, since that action is not finished yet (ruling 1)", () => {
    let s = humanoid(["petty-cash"], []);
    s.corp.credits = 0;
    expect(s.corp.clicks).toBe(3);
    const hand = s.corp.hand.length;
    s = takeA(s, uses(HUMANOID));
    expect(s.corp.credits).toBe(4);
    expect(s.corp.hand).toHaveLength(hand + 3);
    expect(zone(s, HUMANOID)).toBe("corp:archives");
    while (offered(s, /^choose-cards-done /))
      s = pick(s, /^choose-cards-done$/);
    s = pick(s, /petty-cash-1/);
    // 4 gained, 3 paid, 5 gained; from HQ it gives no click.
    expect(s.corp.credits).toBe(6);
    expect(s.corp.clicks).toBe(0);
    expect(zone(s, "petty-cash-1")).toBe("corp:archives");
  });

  it.skip("Humanoid Resources: used after another action, it cannot play Petty Cash (ruling 1; follow-up; filed, area 11, CR 5.2.2a: Petty Cash is offered and played, its play restriction is not checked)", () => {
    let s = humanoid(["petty-cash", "biotic-labor"], []);
    s = play(s, "biotic-labor-1");
    s = pass(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.corp.clicks).toBe(4);
    expect(
      listed(
        s,
        (a) => a.type === "play_operation" && a.cardId === "petty-cash-1",
      ),
    ).toBe(false);
    s = takeA(s, uses(HUMANOID));
    while (offered(s, /^choose-cards-done /))
      s = pick(s, /^choose-cards-done$/);
    expect(offered(s, /petty-cash-1/)).toBe(false);
  });

  it("Humanoid Resources: what the first install triggers resolves before the second install, so a card drawn that way can be installed too (ruling 2)", () => {
    const rd = [
      "hedge-fund",
      "enigma",
      "hedge-fund",
      "hedge-fund",
      "rashida-jaheem",
    ];
    let s = humanoid(
      ["tranquility-home-grid", "pad-campaign"],
      rd,
      "tranquility-home-grid-1",
    );
    const grid = serverOf(s, "tranquility-home-grid-1");
    s = pick(takeA(s, uses(HUMANOID)), /^choose-card:pad-campaign-1$/);

    // Control: in a new server there is no draw between the two installs.
    const c = pick(s, /^install-dest:__new_remote__$/);
    expect(c.pendingChoice?.sourceId).toBe(HUMANOID);
    expect(c.corp.hand).not.toContain("rashida-jaheem-1");
    expect(offered(c, /rashida-jaheem-1/)).toBe(false);
    expect(offered(c, /^choose-card:enigma-1 /)).toBe(true);

    s = pick(s, new RegExp(`:${grid}$`));
    // Nothing in the root has to be trashed first.
    if (s.pendingChoice?.sourceId !== "tranquility-home-grid-1") {
      s = pick(s, /^choose-cards-done$/);
    }
    expect(zone(s, "pad-campaign-1")).toBe(`server:${grid}:root`);
    expect(s.pendingChoice?.sourceId).toBe("tranquility-home-grid-1");
    expect(s.corp.hand).not.toContain("rashida-jaheem-1");
    s = pick(s, /^draw$/);
    expect(s.corp.hand).toContain("rashida-jaheem-1");
    expect(s.pendingChoice?.sourceId).toBe(HUMANOID);
    expect(optionIds(s)).toContain("choose-cards-done");
    s = pick(s, /^choose-card:rashida-jaheem-1$/);
    s = pick(s, /^install-dest:__new_remote__$/);
    expect(zone(s, "rashida-jaheem-1")).toMatch(/^server:remote-\d+:root$/);
  });
});

// ---------------------------------------------------------------------------
// Janaína "JK" Dumont Kindelán
// ---------------------------------------------------------------------------

const JK = "janaina-jk-dumont-kindelan-1";

/** The Corp has just used her action, with 3 credits on her. */
function janainaUsed(): { before: GameState; s: GameState } {
  let s = game(["janaina-jk-dumont-kindelan", "pad-campaign"]);
  s = toCorpTurn(rez(corpInstall(s, JK, "new"), JK));
  expect(s.cards[JK]!.hostedCredits).toBe(3);
  const before = snapshot(s);
  return { before, s: takeA(s, uses(JK)) };
}

describe("Janaína “JK” Dumont Kindelán (CR 9.5.7b, 9.5.5)", () => {
  it("Janaína “JK” Dumont Kindelán: she is in HQ by the time the Corp installs, so the same copy can be installed again, unrezzed and empty (ruling 1)", () => {
    const { before, s } = janainaUsed();
    expect(s.corp.clicks).toBe(before.corp.clicks - 1);
    expect(zone(s, JK)).toBe("corp:hq");
    let r = pick(s, new RegExp(`^choose-card:${JK}$`));
    r = pick(r, /^install-dest:__new_remote__$/);
    expect(zone(r, JK)).toMatch(/^server:remote-\d+:root$/);
    expect(rezzed(r, JK)).toBe(false);
    expect(r.cards[JK]!.hostedCredits ?? 0).toBe(0);
    expect(listed(r, rezzes(JK))).toBe(true);

    // Control: she stays in HQ when the Corp installs nothing, or a different
    // card.
    const none = pick(s, /^choose-cards-done$/);
    expect(zone(none, JK)).toBe("corp:hq");
    let other = pick(s, /^choose-card:pad-campaign-1$/);
    other = pick(other, /^install-dest:__new_remote__$/);
    expect(zone(other, "pad-campaign-1")).toMatch(/^server:remote-/);
    expect(zone(other, JK)).toBe("corp:hq");
  });

  it.skip("Janaína “JK” Dumont Kindelán: the Corp still takes the 3 credits that were on her when she went to HQ (ruling 1; follow-up; filed, area 11, CR 9.5.5: the credits are lost as the cost is paid, so the Corp gains 0)", () => {
    const { before, s } = janainaUsed();
    expectStateDelta(before, s, { "corp.credits": 3 });
  });
});

// ---------------------------------------------------------------------------
// Luana Campos
// ---------------------------------------------------------------------------

const LUANA = "luana-campos-1";
const hosted = (s: GameState, id: string) =>
  s.cards[id]!.badPublicityCounters ?? 0;

/**
 * The Corp's second turn: Luana Campos is rezzed in her own remote server
 * and has taken 1 of the Corp's `bp` bad publicity counters.
 */
function luana(
  o: {
    hq?: string[];
    bp?: number;
    grip?: string[];
    corp?: string;
    rd?: string[];
  } = {},
): GameState {
  const bp = o.bp ?? 1;
  let s = game(["luana-campos", ...(o.hq ?? [])], o);
  s.corp.badPublicity = bp;
  s = toCorpTurn(rez(corpInstall(s, LUANA, "new"), LUANA));
  s = pass(pick(s, /^host-bp$/), (x) => x.timingKey === "corp.takeAction");
  expect(hosted(s, LUANA)).toBe(1);
  expect(badPublicity(s)).toBe(bp - 1);
  return s;
}

/** Divert Power derezzes Luana Campos, and `rezId` is rezzed with it. */
function divertPower(s: GameState, rezId?: string): GameState {
  s = pick(play(s, "divert-power-1"), new RegExp(`^derez-any:${LUANA}$`));
  s = pick(s, /^done-derez-any$/);
  s = pick(
    s,
    rezId ? new RegExp(`^rez-discount:${rezId}$`) : /^decline-rez-discount$/,
  );
  expect(rezzed(s, LUANA)).toBe(false);
  expect(hosted(s, LUANA)).toBe(1);
  return s;
}

/** On the Runner's turn: access her with a run and trash her for 3. */
function accessAndTrashLuana(s: GameState): GameState {
  s = takeA(run(runnerTurn(s, 10), serverOf(s, LUANA)), accesses);
  s = pass(takeA(s, trashes(LUANA)));
  expect(s.runner.credits).toBe(7);
  expect(zone(s, LUANA)).toBe("corp:archives");
  return s;
}

describe("Luana Campos (CR 10.1.1, 10.3.1d, 1.13.3, 9.1.9a, 1.8.4a, 1.13.13)", () => {
  it("Luana Campos: rezzing a second copy trashes the first, and the Corp takes the bad publicity that was on it (ruling 1)", () => {
    let s = luana({ hq: ["luana-campos", "divert-power"] });
    s = corpInstall(s, "luana-campos-2", "new");
    const r = rez(s, "luana-campos-2");
    expect(zone(r, LUANA)).toBe("corp:archives");
    expect(badPublicity(r)).toBe(1);
    expect(rezzed(r, "luana-campos-2")).toBe(true);
    expect(hosted(r, "luana-campos-2")).toBe(0);

    // Control: with the first copy derezzed, both stay installed.
    const c = divertPower(s, "luana-campos-2");
    expect(rezzed(c, "luana-campos-2")).toBe(true);
    expect(zone(c, LUANA)).toBe(zone(s, LUANA));
    expect(badPublicity(c)).toBe(0);
  });

  it("Luana Campos: derezzed she keeps the counter, which still is not the Corp's, so the Runner gets no credit for it on a run (ruling 2)", () => {
    const fund = (s: GameState) =>
      getPublicView(s, "runner").badPublicityFund ?? 0;
    const archives: Action = { type: "basic_run", serverId: "archives" };
    let s = runnerTurn(divertPower(luana({ hq: ["divert-power"] })), 10);
    s = act(s, archives);
    expect(s.run?.attackedServerId).toBe("archives");
    expect(hosted(s, LUANA)).toBe(1);
    expect(badPublicity(s)).toBe(0);
    expect(fund(s)).toBe(0);

    // Control: a counter of the Corp's own gives 1 credit, not 2.
    const own = luana({ hq: ["divert-power"], bp: 2 });
    const c = act(runnerTurn(divertPower(own), 10), archives);
    expect(badPublicity(c)).toBe(1);
    expect(fund(c)).toBe(1);
  });

  it("Luana Campos: trashed by Light the Fire! while she has no abilities, she gives the Corp no bad publicity (ruling 3; CR 9.1.9a)", () => {
    let s = luana({ grip: ["light-the-fire", "sure-gamble", "sure-gamble"] });
    s = runnerTurn(s, 10, "light-the-fire-1");
    s = act(s, {
      type: "use_paid_ability",
      cardId: "light-the-fire-1",
      abilityId: "ltf-run",
      serverId: serverOf(s, LUANA),
    });
    s = pass(s, (x) => x.run === null);
    expect(s.run).toBeNull();
    expect(zone(s, LUANA)).toBe("corp:archives");
    expect(hosted(s, LUANA)).toBe(0);
    expect(badPublicity(s)).toBe(0);
  });

  it("Luana Campos: rezzed and with her abilities, trashed on access she gives the Corp the hosted bad publicity (rulings 3, 4; follow-up)", () => {
    const s = accessAndTrashLuana(luana());
    expect(badPublicity(s)).toBe(1);
    expect(hosted(s, LUANA)).toBe(0);
  });

  it("Luana Campos: derezzed and then trashed on access, she gives the Corp no bad publicity (ruling 4; CR 9.1.7)", () => {
    const s = accessAndTrashLuana(divertPower(luana({ hq: ["divert-power"] })));
    expect(hosted(s, LUANA)).toBe(0);
    expect(badPublicity(s)).toBe(0);
  });

  it("control, Superdeep Borehole, which has no such ability: trashed while rezzed, its 6 hosted bad publicity go to the bank and not to the Corp (CR 1.13.13)", () => {
    const HOLE = "superdeep-borehole-1";
    let s = game(["superdeep-borehole"]);
    s.corp.credits = 10;
    s = rez(corpInstall(s, HOLE, "new"), HOLE);
    expect(hosted(s, HOLE)).toBe(6);
    s = takeA(run(runnerTurn(s, 10), serverOf(s, HOLE)), accesses);
    s = pass(takeA(s, trashes(HOLE)));
    expect(zone(s, HOLE)).toBe("corp:archives");
    expect(hosted(s, HOLE)).toBe(0);
    expect(badPublicity(s)).toBe(0);
  });

  it.skip("Luana Campos: the bad publicity taken when Extract trashes her lets Editorial Division search R&D for Too Big to Fail (ruling 5; filed, area 15, CR 10.6.1: the Corp takes the counter, but no search is offered)", () => {
    let s = luana({
      corp: EDITORIAL,
      hq: ["extract"],
      rd: ["pad-campaign", "hedge-fund", "enigma", "too-big-to-fail"],
    });
    s = pick(play(s, "extract-1"), new RegExp(`^trash:${LUANA}$`));
    expect(zone(s, LUANA)).toBe("corp:archives");
    expect(badPublicity(s)).toBe(1);
    expect(s.pendingChoice?.chooser).toBe("corp");
    if (!offered(s, /too-big-to-fail-1/)) s = pick(s, /^(?!decline)/);
    s = pick(s, /too-big-to-fail-1/);
    expect(zone(s, "too-big-to-fail-1")).toBe("corp:hq");
    expect(JSON.stringify(getPublicView(s, "runner").reveals ?? [])).toMatch(
      /Too Big to Fail/,
    );
  });

  it("Luana Campos: with no counter on her, Extract trashing her gives no bad publicity and Editorial Division no search (ruling 5; follow-up)", () => {
    let s = game(["luana-campos", "extract"], {
      corp: EDITORIAL,
      rd: ["too-big-to-fail"],
    });
    s = rez(corpInstall(s, LUANA, "new"), LUANA);
    s = pick(play(s, "extract-1"), new RegExp(`^trash:${LUANA}$`));
    expect(zone(s, LUANA)).toBe("corp:archives");
    expect(badPublicity(s)).toBe(0);
    expect(s.pendingChoice).toBeNull();
    expect(zone(s, "too-big-to-fail-1")).toBe("corp:rd");
  });
});

// ---------------------------------------------------------------------------
// Magistrate Revontulet
// ---------------------------------------------------------------------------

/** The Runner accesses the top card of R&D, with Magistrate rezzed. */
function accessTop(top: string, credits: number): GameState {
  let s = game(["magistrate-revontulet"], { rd: [top] });
  s = corpInstall(s, "magistrate-revontulet-1", "new");
  s = runnerTurn(rez(s, "magistrate-revontulet-1"), credits);
  return takeA(run(s, "rd"), accesses);
}

const steals = (a: Action) => a.type === "steal_agenda";
const corpSees = (s: GameState) => JSON.stringify(getPublicView(s, "corp"));

describe("Magistrate Revontulet (CR 7.1.2, 1.17.3d, 1.16.10a, 10.2.2b)", () => {
  it("Magistrate Revontulet: an agenda the Runner does not pay for goes back unseen, and the Corp learns nothing about it (ruling 1)", () => {
    // Too poor to pay, and able to pay but not willing.
    for (const credits of [2, 10]) {
      const s = accessTop("project-atlas", credits);
      expect(listed(s, steals)).toBe(credits === 10);
      // The same access of an operation, to compare what the Corp sees.
      const plain = accessTop("hedge-fund", credits);
      expect(corpSees(s)).not.toMatch(/project-atlas|Project Atlas/);
      expect(corpSees(s)).toBe(corpSees(plain));

      const left = pass(takeA(s, isEnd));
      expect(left.timingKey).toBe("runner.takeAction");
      expect(left.corp.deck[0]).toBe("project-atlas-1");
      expect(left.runner.credits).toBe(credits);
      expect(corpSees(left)).not.toMatch(/project-atlas|Project Atlas/);
      expect(corpSees(left)).toBe(corpSees(pass(takeA(plain, isEnd))));
    }

    // Control: the Runner pays 3 credits, and both players see the agenda.
    let c = accessTop("project-atlas", 10);
    c = pass(takeA(c, steals));
    expect(c.runner.credits).toBe(7);
    expect(zone(c, "project-atlas-1")).toBe("runner:score");
    for (const score of [
      engineIdView(c, "corp").opponent.scoreArea,
      engineIdView(c, "runner").self.scoreArea,
    ]) {
      expect(score).toEqual(["project-atlas-1"]);
    }
  });
});
