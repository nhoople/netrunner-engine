/**
 * Official rulings on identities, TL-rulings-3b batch identity-2 (CR audit
 * tool 1.14).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * Every game is set up by legal moves; the expected values come from the
 * printed text and the CR (v26.03), not from the engine. A test the engine
 * fails is skipped, with its rule and area in the title.
 *
 * Credit totals are set directly in some setups, so that the costs can be
 * paid: how a player came by the credits is never the point.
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
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { anyOrder } from "../helpers/choices.js";
import { accessFromHq } from "../helpers/setup.js";
import {
  atCorpAction,
  atRunnerAction,
  drive,
  must,
  optionIds,
  paidAbility,
  pick,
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
const title = (s: GameState, id: string) => s.cards[id]!.title;

/** The card whose ability opened the choice, or undefined with no choice open. */
const chooserCard = (s: GameState) => s.pendingChoice?.sourceId;

/** The titles of the cards `seat` has looked at so far, one list per look. */
const looks = (s: GameState, seat: "corp" | "runner" = "runner") =>
  getPublicView(s, seat)
    .looks.filter((look) => look.by === seat)
    .map((look) => look.cards.map((card) => card.title));

/**
 * What `seat` sees, to compare two games. A hidden card's ref is an opaque
 * name, so the refs are numbered in order of appearance.
 */
function seenBy(s: GameState, seat: "corp" | "runner"): string {
  const refs: string[] = [];
  return JSON.stringify(getPublicView(s, seat)).replace(
    /obj[0-9a-f]+/g,
    (ref) => {
      if (!refs.includes(ref)) refs.push(ref);
      return `ref${refs.indexOf(ref)}`;
    },
  );
}

/** The Runner spends every click left on credits. */
function runnerTakesCredits(s: GameState): GameState {
  while (s.runner.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

/** The Corp spends every click left on credits. */
function corpTakesCredits(s: GameState): GameState {
  while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
  return s;
}

const breaching = (s: GameState) => !s.run || !!s.run.breaching;

/** Whether the Runner may access a card now. */
const mayAccess = (s: GameState) =>
  legalActions(s).some((a) => a.type === "access_card");

// ---------------------------------------------------------------------------
// Epiphany Analytica
// ---------------------------------------------------------------------------

describe("Epiphany Analytica: Nations Undivided (CR 4.2.3, 1.16.6b, 8.5.11, 1.15.2a)", () => {
  const EPIPHANY = "epiphany-analytica-nations-undivided";
  const TOP3 = ["enigma", "vanilla", "palisade"];

  /** Ice Wall protects HQ and the Runner has trashed PAD Campaign, so it is the Corp's turn with 1 counter; the top of R&D is TOP3. */
  function withCounter(): GameState {
    let s = newGame({
      corpIdentity: EPIPHANY,
      hq: ["ice-wall"],
      rd: ["pad-campaign", "nico-campaign", ...TOP3, "hostile-takeover"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" }));
    s.runner.credits = 10;
    s = accessFromHq(startRun(s, "hq", "breach", null), "pad-campaign-1");
    s = must(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = toCorpAction(endTurn(toRunnerAction(s)));
    expect(s.cards[`${EPIPHANY}-1`]!.powerCounters ?? 0).toBe(1);
    expect(s.corp.deck.slice(0, 3)).toEqual(TOP3.map((id) => `${id}-1`));
    return s;
  }

  function use(s: GameState): GameState {
    const ability = legalActions(s).find(
      (a) => a.type === "use_identity_ability",
    );
    expect(ability, "the identity's ability is legal").toBeDefined();
    const clicks = s.corp.clicks;
    s = must(s, ability!);
    expect(s.corp.clicks).toBe(clicks - 1);
    expect(s.cards[`${EPIPHANY}-1`]!.powerCounters ?? 0).toBe(0);
    expect(looks(s, "corp").at(-1)).toEqual(["Enigma", "Vanilla", "Palisade"]);
    return s;
  }

  it.skip("Epiphany Analytica: the 2nd of the 3 cards is installed; the Runner sees R&D shrink by 1 but not the card, and the others keep their order (ruling 1; filed, cut C, CR 1.14.5a: the identity gets no power counter when the Runner trashes a card)", () => {
    const start = withCounter();
    const deck = [...start.corp.deck];
    const s = pick(pick(use(start), "vanilla-1"), "install-dest:archives");
    expect(zone(s, "vanilla-1")).toBe("server:archives:ice");
    expect(s.corp.deck).toEqual(deck.filter((id) => id !== "vanilla-1"));
    const view = getPublicView(s, "runner");
    expect(view.opponent.deckCount).toBe(deck.length - 1);
    const ice = view.servers.find((x) => x.id === "archives")!.ice;
    expect(ice).toHaveLength(1);
    expect(ice[0]!.title).toBeNull();
    for (const hidden of ["Enigma", "Vanilla", "Palisade"]) {
      expect(JSON.stringify(view)).not.toContain(hidden);
    }
  });

  it.skip("Epiphany Analytica: the Runner is told whether the installed card was first, second or third from the top (ruling 1; filed, area 13, CR 1.15.2a: the Runner's view is the same for all three, behind the missing power counter of cut C)", () => {
    const views = TOP3.map((id) =>
      seenBy(
        pick(pick(use(withCounter()), `${id}-1`), "install-dest:archives"),
        "runner",
      ),
    );
    expect(new Set(views).size).toBe(3);
  });

  it.skip("Epiphany Analytica: control, installing none of them leaves R&D as it was (ruling 1; filed, cut C, CR 1.14.5a: the identity gets no power counter when the Runner trashes a card)", () => {
    const start = withCounter();
    const deck = [...start.corp.deck];
    const s = pick(use(start), "decline");
    expect(s.corp.deck).toEqual(deck);
  });

  it.skip("Epiphany Analytica: ice installed from R&D costs 1 credit for each ice already protecting the server, so 0 credits is not enough for HQ (ruling 2; filed, cut C, CR 1.14.5a: the identity gets no power counter when the Runner trashes a card)", () => {
    const choosing = (credits: number) => {
      const s = withCounter();
      s.corp.credits = credits;
      return pick(use(s), "vanilla-1");
    };
    const paid = pick(choosing(1), "install-dest:hq");
    expect(zone(paid, "vanilla-1")).toBe("server:hq:ice");
    expect(paid.corp.credits).toBe(0);

    const broke = choosing(0);
    expect(optionIds(broke)).not.toContain("install-dest:hq");
    // Control: Archives has no ice, so that install is free.
    const free = pick(broke, "install-dest:archives");
    expect(zone(free, "vanilla-1")).toBe("server:archives:ice");
    expect(free.corp.credits).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Haas-Bioroid: Architects of Tomorrow
// ---------------------------------------------------------------------------

describe("Haas-Bioroid: Architects of Tomorrow (CR 6.5.8a, 6.1.3d, 9.6.5c)", () => {
  const ARCHITECTS = "haas-bioroid-architects-of-tomorrow";

  /** Inside Job bypasses the rezzed `ice` on HQ; Capybara asks. */
  function bypassed(ice: string): GameState {
    let s = newGame({
      corpIdentity: ARCHITECTS,
      hq: [ice, "mercia-b4ll4rd"],
      grip: ["capybara", "inside-job"],
    });
    s.corp.credits = 20;
    s = corpInstall(s, `${ice}-1`, { ice: "hq" });
    s = corpInstall(s, "mercia-b4ll4rd-1", "new");
    s = endTurn(s);
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "capybara-1"));
    s = act(s, {
      type: "play_event",
      cardId: "inside-job-1",
      serverId: "hq",
    });
    s = drive(s, (x) => x.run?.phase === "approach_ice");
    s = must(must(s, { type: "pass_window" }), {
      type: "rez_ice",
      cardId: `${ice}-1`,
    });
    s = drive(s, breaching);
    expect(chooserCard(s)).toBe("capybara-1");
    return s;
  }

  function useCapybara(s: GameState, ice: string): GameState {
    s = pick(s, "rfg");
    expect(s.removedFromGame).toContain("capybara-1");
    expect(s.cards[`${ice}-1`]!.rezzed).toBe(false);
    return drive(s, breaching);
  }

  it.skip("Haas-Bioroid: Architects of Tomorrow: Capybara derezzes the bypassed Eli 1.0, and the Corp may still rez a bioroid for 4 less, Eli 1.0 included (ruling 3; Capybara ruling 1; filed, area 11, CR 6.5.8a: the identity never asks once the bypassed ice is derezzed)", () => {
    let s = useCapybara(bypassed("eli-1-0"), "eli-1-0");
    expect(chooserCard(s)).toBe(s.corp.identityId);
    expect(s.pendingChoice?.chooser).toBe("corp");
    const credits = s.corp.credits;
    s = pick(s, "eli-1-0-1");
    expect(s.cards["eli-1-0-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });

  it("Haas-Bioroid: Architects of Tomorrow: control, with Capybara declined the bypassed Eli 1.0 is passed rezzed and the Corp may rez another bioroid for 4 less (ruling 3; Capybara ruling 1)", () => {
    let s = drive(pick(bypassed("eli-1-0"), "decline"), breaching);
    expect(chooserCard(s)).toBe(s.corp.identityId);
    const credits = s.corp.credits;
    s = pick(s, "mercia-b4ll4rd-1");
    expect(s.cards["mercia-b4ll4rd-1"]!.rezzed).toBe(true);
    expect(s.corp.credits).toBe(credits);
  });

  it("Haas-Bioroid: Architects of Tomorrow: control, Capybara derezzing a bypassed Ice Wall, which is no bioroid, gives the Corp nothing (ruling 3; Capybara ruling 1)", () => {
    const s = useCapybara(bypassed("ice-wall"), "ice-wall");
    expect(s.pendingChoice).toBeNull();
    expect(s.run?.breaching).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Hiram "0mission" Svensson
// ---------------------------------------------------------------------------

const HIRAM = "hiram-0mission-svensson-shadow-of-the-past";
/** Hedge Fund is drawn on turn 1, so the first card of `rd` below it is on top. */
const HIRAM_RD = [
  "hedge-fund",
  "ice-wall",
  "enigma",
  "pad-campaign",
  "hostile-takeover",
  "vanilla",
];

/** Hiram's first action on turn 1, with 20 credits; the Corp does `corp` first. */
function hiram(
  grip: string[],
  hq: string[] = [],
  corp: (s: GameState) => GameState = (s) => s,
  rd: string[] = HIRAM_RD,
): GameState {
  let s = newGame({ runnerIdentity: HIRAM, hq, rd, grip });
  s.corp.credits = 20;
  s = endTurn(corp(s));
  s.runner.credits = 20;
  expect(looks(s)).toEqual([]);
  return s;
}

describe("Hiram “0mission” Svensson: what is a look, and whose trash it is (CR 1.21.4, 1.21.5, 1.13.13, 1.14.5a, 10.3.1)", () => {
  const zaibatsu = (grip: string[]) =>
    hiram(grip, ["zaibatsu-loyalty"], (s) =>
      corpInstall(s, "zaibatsu-loyalty-1", "new"),
    );

  it("Hiram “0mission” Svensson: installing hardware shows the top card of R&D to the Runner alone, which is no expose, so Zaibatsu Loyalty is not asked (ruling 1)", () => {
    const before = zaibatsu(["dyson-mem-chip"]);
    const s = runnerInstall(before, "dyson-mem-chip-1");
    expect(looks(s)).toEqual([["Ice Wall"]]);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["zaibatsu-loyalty-1"]!.rezzed).toBe(false);
    expect(paidAbility(s, "zaibatsu-loyalty-1")).toBeUndefined();
    expect(getPublicView(s, "corp").looks).toEqual([]);
    expect(getPublicView(s, "corp").reveals).toEqual([]);
    expect(s.corp.deck).toEqual(before.corp.deck);
  });

  it("Hiram “0mission” Svensson: control, Satellite Uplink does expose, so the Corp may rez Zaibatsu Loyalty and pay 1 to prevent it (ruling 1; CR 1.21.4)", () => {
    let s = play(zaibatsu(["satellite-uplink"]), "satellite-uplink-1");
    s = pick(s, "zaibatsu-loyalty-1");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(chooserCard(s)).toBe("zaibatsu-loyalty-1");
    s = pick(s, "zaibatsu-rez");
    expect(s.cards["zaibatsu-loyalty-1"]!.rezzed).toBe(true);
    const credits = s.corp.credits;
    s = must(s, {
      type: "use_paid_ability",
      cardId: "zaibatsu-loyalty-1",
      abilityId: "zaibatsu-prevent-expose-credit",
    });
    expect(s.corp.credits).toBe(credits - 1);
    expect(looks(toRunnerAction(s))).toEqual([]);
  });

  it("Hiram “0mission” Svensson: hardware trashed as a program is installed is not trashed by the Runner, so Read-Write Share and its hosted Dyson Mem Chip give no look (ruling 2)", () => {
    let s = hiram(["read-write-share", "dyson-mem-chip", "mimic"]);
    // Read-Write Share's own install: its look is not the point.
    s = pick(runnerInstall(s, "read-write-share-1"), "dyson-mem-chip-1");
    s = toRunnerAction(s);
    const before = looks(s);
    s = must(s, {
      type: "basic_install",
      cardId: "mimic-1",
      destination: { kind: "installed" },
      trashFirst: true,
    });
    s = pick(s, "read-write-share-1");
    if (s.pendingChoice) s = pick(s, "done");
    expect(anyOrder(s.runner.discardPile)).toEqual(
      anyOrder(["read-write-share-1", "dyson-mem-chip-1"]),
    );
    expect(zone(s, "mimic-1")).toBe("runner:installed");
    expect(looks(toRunnerAction(s))).toEqual(before);
  });

  it("Hiram “0mission” Svensson: control, paying Boomerang's trash cost is the Runner trashing hardware, and gives a look (ruling 2; CR 1.14.5a)", () => {
    let s = hiram(["boomerang"], ["ice-wall"], (x) =>
      corpInstall(x, "ice-wall-1", { ice: "hq" }),
    );
    s = pick(runnerInstall(s, "boomerang-1"), "ice-wall-1");
    const before = looks(s).length;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    // A bypass Boomerang does not print is offered here (filed, area 11).
    if (s.pendingChoice) s = pick(s, "decline");
    s = must(s, paidAbility(s, "boomerang-1")!);
    expect(zone(s, "boomerang-1")).toBe("runner:heap");
    expect(looks(s)).toHaveLength(before + 1);
    expect(looks(s).at(-1)).toEqual([title(s, s.corp.deck[0]!)]);
  });

  it("Hiram “0mission” Svensson: a second Desperado sends the first to the heap by the game's rules, so the Runner looks once, for the install (ruling 9; CR 10.1.1, 10.3.1d)", () => {
    let s = hiram(["desperado", "desperado"]);
    s = toRunnerAction(runnerInstall(s, "desperado-1"));
    expect(looks(s)).toHaveLength(1);
    s = toRunnerAction(runnerInstall(s, "desperado-2"));
    expect(zone(s, "desperado-1")).toBe("runner:heap");
    expect(zone(s, "desperado-2")).toBe("runner:installed");
    expect(looks(s)).toEqual([["Ice Wall"], ["Ice Wall"]]);
  });
});

describe("Hiram “0mission” Svensson: when the look comes (CR 1.16.3, 1.16.11a, 9.11.3, 9.11.4f, 9.6.5a, 9.2.8d, 10.9.1)", () => {
  /** Maglectric Rapid (748 Mod) asks after a successful run on HQ. */
  function maglectric(): GameState {
    let s = hiram(
      ["maglectric-rapid-748-mod"],
      ["pad-campaign", "nico-campaign"],
      (x) => {
        x = rez(corpInstall(x, "pad-campaign-1", "new"), "pad-campaign-1");
        return rez(corpInstall(x, "nico-campaign-1", "new"), "nico-campaign-1");
      },
    );
    s = runnerInstall(s, "maglectric-rapid-748-mod-1");
    expect(looks(s)).toHaveLength(1);
    s = drive(act(s, { type: "basic_run", serverId: "hq" }), breaching);
    expect(chooserCard(s)).toBe("maglectric-rapid-748-mod-1");
    return s;
  }

  it("Hiram “0mission” Svensson: trashing Maglectric Rapid (748 Mod) gives the look before the Runner chooses which card to derez (ruling 3)", () => {
    let s = pick(maglectric(), "trash-derez");
    expect(zone(s, "maglectric-rapid-748-mod-1")).toBe("runner:heap");
    expect(looks(s)).toHaveLength(2);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(["derez:pad-campaign-1", "derez:nico-campaign-1"]),
    );
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    s = pick(s, "derez:pad-campaign-1");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    expect(s.cards["nico-campaign-1"]!.rezzed).toBe(true);
    expect(looks(s)).toHaveLength(2);
  });

  it("Hiram “0mission” Svensson: control, declining to trash Maglectric Rapid (748 Mod) gives no look and no derez (ruling 3)", () => {
    const s = drive(pick(maglectric(), "decline"), breaching);
    expect(zone(s, "maglectric-rapid-748-mod-1")).toBe("runner:installed");
    expect(looks(s)).toHaveLength(1);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    expect(s.cards["nico-campaign-1"]!.rezzed).toBe(true);
  });

  /** A run on R&D declined for Cataloguer's 2 counters, one of which is then spent: Cataloguer has 1 left. */
  function cataloguerOnce(): GameState {
    let s = hiram(["cataloguer"]);
    s = toRunnerAction(runnerInstall(s, "cataloguer-1"));
    expect(looks(s)).toHaveLength(1);
    s = drive(act(s, { type: "basic_run", serverId: "rd" }), breaching);
    if (s.pendingChoice) s = pick(s, "breach");
    s = toRunnerAction(s);
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(2);
    return must(s, paidAbility(s, "cataloguer-1")!);
  }

  it("Hiram “0mission” Svensson: Cataloguer's last counter trashes it, the Runner looks at the top card of R&D, and only then breaches R&D (ruling 6)", () => {
    let s = toRunnerAction(cataloguerOnce());
    expect(s.cards["cataloguer-1"]!.powerCounters).toBe(1);
    s = must(s, paidAbility(s, "cataloguer-1")!);
    expect(zone(s, "cataloguer-1")).toBe("runner:heap");
    expect(looks(s)).toHaveLength(2);
    expect(looks(s).at(-1)).toEqual([title(s, s.corp.deck[0]!)]);
    // Nothing is accessed yet: the breach is still to come.
    s = drive(s, mayAccess);
    expect(
      legalActions(s).some(
        (a) => a.type === "access_card" && a.cardId === s.corp.deck[0],
      ),
    ).toBe(true);
  });

  it("Hiram “0mission” Svensson: control, with 2 counters Cataloguer stays installed after 1 is spent, and R&D is breached with no look (ruling 6)", () => {
    const s = drive(cataloguerOnce(), mayAccess);
    expect(zone(s, "cataloguer-1")).toBe("runner:installed");
    expect(looks(s)).toHaveLength(1);
    expect(mayAccess(s)).toBe(true);
  });

  /** Time Bomb is installed after a run on a central server; the Runner's turn begins `turns` times more. */
  function timeBomb(turns: number): GameState {
    let s = hiram(["time-bomb"], [], undefined, [
      ...HIRAM_RD,
      "enigma",
      "palisade",
      "tithe",
      "wall-of-static",
      "eli-1-0",
      "nico-campaign",
      "quandary",
    ]);
    s = toRunnerAction(act(s, { type: "basic_run", serverId: "archives" }));
    s = toRunnerAction(runnerInstall(s, "time-bomb-1"));
    expect(looks(s)).toHaveLength(1);
    for (let turn = 1; turn < turns; turn++) {
      s = toRunnerAction(endTurn(endTurn(s)));
    }
    return drive(corpTakesCredits(endTurn(s)), atRunnerAction);
  }

  it.skip("Hiram “0mission” Svensson: Time Bomb is trashed and its whole sabotage is done before the Runner looks, so the look shows the card below the 3 trashed from R&D (ruling 7; filed, area 11, CR 9.11.3: the look comes before the sabotage)", () => {
    let s = timeBomb(3);
    expect(zone(s, "time-bomb-1")).toBe("runner:heap");
    expect(s.pendingSabotage).toBeTruthy();
    expect(looks(s)).toHaveLength(1);
    const deck = [...s.corp.deck];
    s = must(s, { type: "resolve_sabotage", hqCardIds: [] });
    expect(s.corp.deck).toEqual(deck.slice(3));
    expect(looks(s).slice(1)).toEqual([[title(s, deck[3]!)]]);
  });

  it("Hiram “0mission” Svensson: with 3 counters Time Bomb is trashed as the Runner's turn begins, the Corp sabotages 3 and the Runner gets one look (ruling 7)", () => {
    let s = timeBomb(3);
    expect(zone(s, "time-bomb-1")).toBe("runner:heap");
    const deck = [...s.corp.deck];
    s = must(s, { type: "resolve_sabotage", hqCardIds: [] });
    expect(s.corp.deck).toEqual(deck.slice(3));
    s = toRunnerAction(s);
    expect(looks(s)).toHaveLength(2);
  });

  it("Hiram “0mission” Svensson: control, with fewer than 3 counters Time Bomb stays, nothing is sabotaged and there is no new look (ruling 7)", () => {
    const s = timeBomb(2);
    expect(atRunnerAction(s)).toBe(true);
    expect(zone(s, "time-bomb-1")).toBe("runner:installed");
    expect(s.corp.discardPile).toEqual([]);
    expect(looks(s)).toHaveLength(1);
  });

  const twoIce = (grip: string[]) =>
    hiram(grip, ["ice-wall", "enigma"], (s) => {
      s = corpInstall(s, "ice-wall-1", { ice: "hq" });
      return corpInstall(s, "enigma-1", { ice: "archives" });
    });

  it("Hiram “0mission” Svensson: installing Boomerang, the Runner may look at the top card of R&D and then choose the ice (ruling 8)", () => {
    let s = runnerInstall(twoIce(["boomerang"]), "boomerang-1");
    // Once the Runner orders the two abilities, the look is taken first.
    if (chooserCard(s) !== "boomerang-1") {
      const look = s.pendingChoice!.options.find((o) => /Hiram/.test(o.label));
      s = must(s, { type: "choose_option", optionId: look!.id });
    }
    expect(looks(s)).toEqual([["Ice Wall"]]);
    expect(chooserCard(s)).toBe("boomerang-1");
    expect(optionIds(s).some((id) => id.includes("ice-wall-1"))).toBe(true);
    expect(optionIds(s).some((id) => id.includes("enigma-1"))).toBe(true);
    s = toRunnerAction(pick(s, "enigma-1"));
    expect(looks(s)).toHaveLength(1);
  });

  it.skip("Hiram “0mission” Svensson: installing Boomerang, the Runner may choose the ice first and look after that (ruling 8; filed, area 11, CR 9.2.8d: the look always comes first, with no order offered)", () => {
    let s = runnerInstall(twoIce(["boomerang"]), "boomerang-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(looks(s)).toEqual([]);
    const ice = s.pendingChoice!.options.find((o) => /Boomerang/.test(o.label));
    expect(ice, "an option to resolve Boomerang first").toBeDefined();
    s = must(s, { type: "choose_option", optionId: ice!.id });
    expect(looks(s)).toEqual([]);
    s = toRunnerAction(pick(s, "enigma-1"));
    expect(looks(s)).toEqual([["Ice Wall"]]);
  });

  it("Hiram “0mission” Svensson: control, Dyson Mem Chip has no ability of its own on install, so there is only the look and nothing to choose (ruling 8)", () => {
    const s = runnerInstall(twoIce(["dyson-mem-chip"]), "dyson-mem-chip-1");
    expect(looks(s)).toEqual([["Ice Wall"]]);
    expect(s.pendingChoice).toBeNull();
  });
});

describe("Hiram “0mission” Svensson: who carries out net damage (CR 10.4.1, 10.4.2a, 1.14.5a)", () => {
  /** The unbroken subroutine of `ice` on HQ resolves, with Marjanah (the default grip card) and `grip` in the grip. */
  function subroutine(ice: string, grip: string[]): GameState {
    let s = hiram(grip, [ice], (x) =>
      corpInstall(x, `${ice}-1`, { ice: "hq" }),
    );
    expect(s.runner.hand).toHaveLength(3);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
    return drive(s, (x) => x.run?.phase !== "encounter_ice");
  }
  const HARDWARE = ["dyson-mem-chip", "sure-gamble"];
  const NONE = ["sure-gamble", "sure-gamble"];

  it("Hiram “0mission” Svensson: a Runner who chooses Semak-samun's 3 net damage trashes the hardware themselves, so they look, and the run goes on (rulings 4, 5)", () => {
    const s = pick(subroutine("semak-samun", HARDWARE), "unless-pay");
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.discardPile).toHaveLength(3);
    expect(zone(s, "dyson-mem-chip-1")).toBe("runner:heap");
    expect(s.run?.attackedServerId).toBe("hq");
    expect(looks(s)).toEqual([["Ice Wall"]]);
  });

  it("Hiram “0mission” Svensson: control, Semak-samun's damage with no hardware in the grip gives no look (ruling 4)", () => {
    const s = pick(subroutine("semak-samun", NONE), "unless-pay");
    expect(s.runner.hand).toEqual([]);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(looks(s)).toEqual([]);
  });

  it("Hiram “0mission” Svensson: control, refusing Semak-samun's damage ends the run with no look (ruling 4)", () => {
    const s = drive(
      pick(subroutine("semak-samun", HARDWARE), "unless-instruction"),
      (x) => !x.run,
    );
    expect(s.run ?? null).toBeNull();
    expect(s.runner.hand).toHaveLength(3);
    expect(looks(s)).toEqual([]);
  });

  it.skip("Hiram “0mission” Svensson: Neural Katana's damage is done by the Corp, so hardware lost to it gives no look (ruling 5; filed, area 10, CR 10.4.1: the Runner looks at the top card of R&D)", () => {
    const s = subroutine("neural-katana", HARDWARE);
    expect(s.runner.hand).toEqual([]);
    expect(zone(s, "dyson-mem-chip-1")).toBe("runner:heap");
    expect(looks(s)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Issuaq Adaptics
// ---------------------------------------------------------------------------

describe("Issuaq Adaptics: Sustaining Diversity (CR 1.18.2)", () => {
  const ISSUAQ = "issuaq-adaptics-sustaining-diversity";
  const counters = (s: GameState) => s.cards[`${ISSUAQ}-1`]!.powerCounters ?? 0;

  /** Hostile Takeover was installed last turn and has no counters; `also` acts on turn 1 too. */
  function waiting(hq: string[], also = (s: GameState) => s): GameState {
    let s = newGame({
      corpIdentity: ISSUAQ,
      hq: ["hostile-takeover", ...hq],
    });
    s = also(corpInstall(s, "hostile-takeover-1", "new"));
    return toCorpAction(endTurn(endTurn(s)));
  }
  const seamless = (s: GameState, target: string) =>
    pick(play(s, "seamless-launch-1"), target);

  it("Issuaq Adaptics: counters placed by Seamless Launch are not advancing, so scoring Hostile Takeover places 1 power counter (ruling 1)", () => {
    let s = seamless(waiting(["seamless-launch"]), "hostile-takeover-1");
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(2);
    s = score(s, "hostile-takeover-1");
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(counters(s)).toBe(1);
  });

  it("Issuaq Adaptics: counters moved by Trick of Light are not advancing either (ruling 1)", () => {
    let s = waiting(["ice-wall", "trick-of-light"], (x) =>
      corpInstall(x, "ice-wall-1", { ice: "hq" }),
    );
    s = advance(advance(s, "ice-wall-1"), "ice-wall-1");
    s = play(s, "trick-of-light-1");
    s = pick(pick(s, "to:hostile-takeover-1"), "from:ice-wall-1");
    if (s.pendingChoice) s = pick(s, "count:2");
    expect(s.cards["hostile-takeover-1"]!.advancementCounters).toBe(2);
    s = score(s, "hostile-takeover-1");
    expect(counters(s)).toBe(1);
  });

  it("Issuaq Adaptics: control, one basic advance of Hostile Takeover this turn means no power counter (ruling 1)", () => {
    let s = advance(waiting(["seamless-launch"]), "hostile-takeover-1");
    s = score(seamless(s, "hostile-takeover-1"), "hostile-takeover-1");
    expect(s.corp.scoreArea).toEqual(["hostile-takeover-1"]);
    expect(counters(s)).toBe(0);
  });

  /** 5 points scored the usual way, then Hostile Takeover for the 6th with Seamless Launch, advanced first or not. */
  function sixthPoint(advanced: boolean): GameState {
    let s = newGame({
      corpIdentity: ISSUAQ,
      hq: [
        "vanity-project",
        "hostile-takeover",
        "hostile-takeover",
        "seamless-launch",
      ],
      rd: Array<string>(20).fill("hedge-fund"),
    });
    s.corp.credits = 40;
    s = installAndScore(s, "vanity-project-1");
    s = installAndScore(s, "hostile-takeover-1");
    expect(counters(s)).toBe(0);
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = toCorpAction(endTurn(endTurn(s)));
    if (advanced) s = advance(s, "hostile-takeover-2");
    s = score(seamless(s, "hostile-takeover-2"), "hostile-takeover-2");
    expect(getPublicView(s, "corp").self.scorePoints).toBe(6);
    return s;
  }

  it("Issuaq Adaptics: the power counter from a score with Seamless Launch lets the Corp win at 6 points (ruling 1)", () => {
    const s = sixthPoint(false);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
  });

  it("Issuaq Adaptics: control, 6 points with no power counter do not win (ruling 1)", () => {
    const s = sixthPoint(true);
    expect(counters(s)).toBe(0);
    expect(s.done).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// LEO Construction
// ---------------------------------------------------------------------------

describe("LEO Construction: Labor Solutions (CR 6.9.4e, 6.9.4g, 6.9.5, 9.2.7b, 9.1.9a, 2.16.1)", () => {
  const LEO = "leo-construction-labor-solutions";
  const USE: Action = {
    type: "use_paid_ability",
    cardId: `${LEO}-1`,
    abilityId: "leo-etr",
  };
  // Asked of applyAction: legalActions lists LEO with nothing to trash
  // (filed, area 11, CR 1.16.1c).
  const leoWorks = (s: GameState) => applyAction(s, USE).ok;

  /** From the Corp's action, play on to the Runner's action; Mercia B4LL4RD installs no ice. */
  function toRunner(s: GameState): GameState {
    s = drive(corpTakesCredits(s), atRunnerAction);
    if (chooserCard(s) === "mercia-b4ll4rd-1") s = pick(s, "done");
    return toRunnerAction(s);
  }

  /** The attacked server at each point before success where LEO can be used, and the state at the breach. */
  function walk(s: GameState) {
    const usable: ServerId[] = [];
    for (let i = 0; i < 40; i++) {
      if (!s.run || s.run.phase === "success" || s.pendingChoice) break;
      if (leoWorks(s)) usable.push(s.run.attackedServerId);
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      s = must(s, next!);
    }
    return { usable, s: drive(s, mayAccess) };
  }

  /** The Runner's first action, with Mercia B4LL4RD rezzed in the root of HQ. */
  function merciaInHq(): GameState {
    let s = newGame({
      corpIdentity: LEO,
      hq: ["mercia-b4ll4rd"],
      grip: ["maintenance-access"],
    });
    s = corpInstall(s, "mercia-b4ll4rd-1", { root: "hq" });
    return toRunner(rez(s, "mercia-b4ll4rd-1"));
  }
  const maintenanceAccess = () =>
    walk(
      act(merciaInHq(), {
        type: "play_event",
        cardId: "maintenance-access-1",
        serverId: "archives",
      }),
    );

  it("LEO Construction: with Maintenance Access, Mercia B4LL4RD in HQ cannot pay for the ability while Archives is attacked, and if it is not used HQ is breached with Mercia B4LL4RD still there (ruling 1)", () => {
    const { usable, s } = maintenanceAccess();
    expect(usable).not.toContain("archives");
    expect(s.run?.attackedServerId).toBe("hq");
    expect(mayAccess(s)).toBe(true);
    expect(zone(s, "mercia-b4ll4rd-1")).toBe("server:hq:root");
  });

  it.skip("LEO Construction: with Maintenance Access, HQ becomes the attacked server only at the approach, after the last paid ability window, so the ability can never be used (ruling 1; filed, cut C, CR 6.9.4g: HQ is already the attacked server in the windows before the approach)", () => {
    const { usable, s } = maintenanceAccess();
    expect(usable).toEqual([]);
    expect(s.run?.attackedServerId).toBe("hq");
    expect(zone(s, "mercia-b4ll4rd-1")).toBe("server:hq:root");
  });

  it("LEO Construction: control, in a run on HQ itself the Corp may trash Mercia B4LL4RD before success and end the run (ruling 1)", () => {
    const start = act(merciaInHq(), { type: "basic_run", serverId: "hq" });
    expect(walk(start).usable).toContain("hq");
    let s = drive(start, leoWorks);
    expect(s.run?.phase).not.toBe("success");
    s = pick(must(s, USE), "mercia-b4ll4rd-1");
    s = drive(s, (x) => !x.run);
    expect(s.run ?? null).toBeNull();
    expect(zone(s, "mercia-b4ll4rd-1")).toBe("corp:archives");
  });

  /** Light the Fire! runs the remote with PAD Campaign and the rezzed `upgrade`. */
  function lightTheFire(upgrade: string): GameState {
    let s = newGame({
      corpIdentity: LEO,
      hq: [upgrade, "pad-campaign"],
      grip: ["light-the-fire", "sure-gamble"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const root = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, `${upgrade}-1`, { root });
    s = toRunner(rez(s, `${upgrade}-1`));
    s = toRunnerAction(runnerInstall(s, "light-the-fire-1"));
    s = must(s, paidAbility(s, "light-the-fire-1")!);
    expect(s.run?.attackedServerId).toBe(root);
    return s;
  }

  it("LEO Construction: in a Light the Fire! run Mercia B4LL4RD has no abilities but is still a bioroid, so the Corp trashes it to end the run and keeps PAD Campaign (ruling 2)", () => {
    let s = drive(lightTheFire("mercia-b4ll4rd"), leoWorks);
    expect(s.run?.phase).not.toBe("success");
    s = pick(must(s, USE), "mercia-b4ll4rd-1");
    s = drive(s, atRunnerAction);
    expect(s.run ?? null).toBeNull();
    expect(s.corp.discardPile).toEqual(["mercia-b4ll4rd-1"]);
    expect(zone(s, "pad-campaign-1")).toMatch(/^server:remote-\d+:root$/);
  });

  it("LEO Construction: control, with only Ryon Knight, no bioroid, to trash, the ability cannot be used and the run trashes the whole root (ruling 2)", () => {
    const start = lightTheFire("ryon-knight");
    let s = start;
    for (let i = 0; i < 40 && s.run; i++) {
      expect(leoWorks(s)).toBe(false);
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      s = must(s, next!);
    }
    expect(s.run ?? null).toBeNull();
    expect(anyOrder(s.corp.discardPile)).toEqual(
      anyOrder(["pad-campaign-1", "ryon-knight-1"]),
    );
  });
});

// ---------------------------------------------------------------------------
// Magdalene Keino-Chemutai
// ---------------------------------------------------------------------------

describe("Magdalene Keino-Chemutai: Cryptarchitect (CR 5.7.2a, 5.7.2b, 5.1.4d, 5.5.4, 1.7.2b)", () => {
  const MAGDALENE = "magdalene-keino-chemutai-cryptarchitect";
  const gambles = (n: number) => Array<string>(n).fill("sure-gamble");

  /** The action phase ends over the maximum hand size: the Runner discards `cards`, and Magdalene asks. */
  function discard(s: GameState, cards: string[]): GameState {
    s = drive(runnerTakesCredits(s), (x) => x.activeSide === "corp");
    for (const card of cards) s = pick(s, card);
    expect(chooserCard(s)).toBe(`${MAGDALENE}-1`);
    expect(anyOrder(s.runner.discardPile)).toEqual(anyOrder(cards));
    return s;
  }

  function coalescence(): GameState {
    let s = newGame({
      runnerIdentity: MAGDALENE,
      grip: [...gambles(5), "coalescence"],
    });
    s = discard(toRunnerAction(s), ["sure-gamble-1", "coalescence-1"]);
    s = pick(s, "coalescence-1");
    expect(zone(s, "coalescence-1")).toBe("runner:installed");
    expect(s.cards["coalescence-1"]!.powerCounters).toBe(2);
    return s;
  }

  it("Magdalene Keino-Chemutai: Coalescence installed after the discard is still used this turn, both counters for 4 credits (ruling 1)", () => {
    let s = coalescence();
    const credits = s.runner.credits;
    for (const gained of [2, 4]) {
      s = drive(s, (x) => !!paidAbility(x, "coalescence-1"));
      expect(s.activeSide).toBe("runner");
      s = must(s, paidAbility(s, "coalescence-1")!);
      expect(s.runner.credits).toBe(credits + gained);
    }
    expect(s.cards["coalescence-1"]!.powerCounters ?? 0).toBe(0);
  });

  it("Magdalene Keino-Chemutai: control, once the Corp's turn has begun Coalescence cannot be used (ruling 1)", () => {
    let s = drive(coalescence(), (x) => x.activeSide === "corp");
    let steps = 0;
    while (!atCorpAction(s)) {
      expect(
        applyAction(s, {
          type: "use_paid_ability",
          cardId: "coalescence-1",
          abilityId: "coalescence-gain",
        }).ok,
      ).toBe(false);
      s = must(s, { type: "pass_window" });
      if (++steps > 40) throw new Error("no Corp action");
    }
    expect(steps).toBeGreaterThan(0);
    expect(s.cards["coalescence-1"]!.powerCounters).toBe(2);
  });

  /** LilyPAD is installed, and Marjanah too if `program`; Mimic is discarded and installed. */
  function lilypad(program: boolean): GameState {
    let s = newGame({
      runnerIdentity: MAGDALENE,
      grip: ["lilypad", "mimic", ...gambles(6)],
      stack: ["easy-mark", "easy-mark", "easy-mark"],
    });
    s = toRunnerAction(s);
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "lilypad-1"));
    if (program) {
      s = runnerInstall(s, "runner-program-1");
      expect(chooserCard(s)).toBe("lilypad-1");
      s = toRunnerAction(pick(s, "draw"));
    }
    s = discard(s, ["mimic-1", "sure-gamble-1", "sure-gamble-2"]);
    expect(s.runner.hand).toHaveLength(5);
    s = pick(s, "mimic-1");
    // With Mimic's memory there is room for both programs.
    if (chooserCard(s) !== "lilypad-1" && s.pendingChoice) s = pick(s, "done");
    expect(zone(s, "mimic-1")).toBe("runner:installed");
    return s;
  }

  it("Magdalene Keino-Chemutai: the first program of the turn is installed after the discard, LilyPAD draws, and the Runner ends the turn 1 card over the maximum (ruling 2)", () => {
    let s = lilypad(false);
    expect(chooserCard(s)).toBe("lilypad-1");
    s = pick(s, "draw");
    expect(s.runner.hand).toHaveLength(6);
    expect(getPublicView(s, "runner").self.maxHandSize).toBe(5);
    s = drive(s, atCorpAction);
    expect(atCorpAction(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(6);
    expect(s.runner.discardPile).toHaveLength(2);
  });

  it("Magdalene Keino-Chemutai: control, with a program already installed this turn LilyPAD does not draw and the hand stays at the maximum (ruling 2)", () => {
    const s = drive(lilypad(true), atCorpAction);
    expect(atCorpAction(s)).toBe(true);
    expect(s.runner.hand).toHaveLength(5);
  });

  /** The Runner has played `n` copies of Amped Up (1 core damage each) and has T400 Memory Diamond in the grip. */
  function ampedUp(n: number): GameState {
    let s = newGame({
      runnerIdentity: MAGDALENE,
      grip: [
        ...gambles(8),
        ...Array<string>(n).fill("amped-up"),
        "t400-memory-diamond",
      ],
    });
    s = toRunnerAction(s);
    s.runner.credits = 20;
    // The core damage takes the first card of the grip each time, so T400
    // Memory Diamond, dealt last, stays.
    setRng(() => 0);
    for (let i = 1; i <= n; i++) s = toRunnerAction(play(s, `amped-up-${i}`));
    setRng(null);
    const self = getPublicView(s, "runner").self;
    expect(self.coreDamage).toBe(n);
    expect(self.maxHandSize).toBe(5 - n);
    expect(s.runner.hand).toContain("t400-memory-diamond-1");
    expect(s.done).toBeFalsy();
    return s;
  }
  const atDiscard = (s: GameState) =>
    drive(runnerTakesCredits(s), (x) => x.activeSide === "corp");

  it("Magdalene Keino-Chemutai: at a maximum hand size of -1 the Runner is flatlined at the discard step, before anything is discarded or installed (ruling 3)", () => {
    const start = ampedUp(6);
    const s = atDiscard(start);
    expect(s.done).toBe(true);
    expect(s.winner).toBe("corp");
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.hand).toEqual(start.runner.hand);
    expect(s.runner.discardPile).toEqual(start.runner.discardPile);
  });

  it("Magdalene Keino-Chemutai: control, at a maximum hand size of 0 the Runner discards the grip and may install T400 Memory Diamond, for a maximum of 1 (ruling 3)", () => {
    let s = atDiscard(ampedUp(5));
    expect(s.done).toBeFalsy();
    expect(s.runner.hand).toEqual([]);
    expect(chooserCard(s)).toBe(`${MAGDALENE}-1`);
    s = pick(s, "t400-memory-diamond-1");
    expect(zone(s, "t400-memory-diamond-1")).toBe("runner:installed");
    expect(getPublicView(s, "runner").self.maxHandSize).toBe(1);
    expect(s.done).toBeFalsy();
  });
});

// ---------------------------------------------------------------------------
// Méliès U
// ---------------------------------------------------------------------------

describe("Méliès U: Only the Brightest (CR 2.18.1, 1.5.2b, 3.1.1a, 6.1.2d, 6.7.4b, 6.9.5a, 5.7.1h)", () => {
  const MELIES = "melies-u-only-the-brightest";
  type Central = "hq" | "rd" | "archives";
  const CENTRALS: Central[] = ["hq", "rd", "archives"];

  const flipped = (s: GameState) =>
    s.cards[s.corp.identityId]!.identityFlipped === true;

  /** The Corp's action phase is spent; its discard phase ends and it must set the copy. */
  function toSetting(s: GameState): GameState {
    s = drive(corpTakesCredits(s), atRunnerAction);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(chooserCard(s)).toBe(s.corp.identityId);
    expect(anyOrder(optionIds(s))).toEqual(
      anyOrder(CENTRALS.map((face) => `melies-face:${face}`)),
    );
    return s;
  }

  function setTo(s: GameState, face: Central): GameState {
    s = toRunnerAction(pick(toSetting(s), `melies-face:${face}`));
    expect(flipped(s)).toBe(false);
    return s;
  }

  /** The Runner's first action, with the Corp's copy set to `face`; `corp` acts first. */
  function game(
    face: Central,
    grip: string[] = [],
    corp = (s: GameState) => s,
  ): GameState {
    return setTo(
      corp(
        newGame({
          corpIdentity: MELIES,
          hq: ["pad-campaign"],
          rd: ["hedge-fund", "ice-wall", "enigma", "vanilla", "palisade"],
          grip,
        }),
      ),
      face,
    );
  }

  /** Walk the run to the identity's choice or to the breach. */
  const toAnswer = (s: GameState) => drive(s, breaching);

  /** The back side answers before the breach: the Corp looks at the top card of R&D, trashes it and takes it to HQ. */
  function resolveBack(s: GameState): GameState {
    expect(flipped(s)).toBe(true);
    expect(s.run?.breaching).toBeFalsy();
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(chooserCard(s)).toBe(s.corp.identityId);
    const top = s.corp.deck[0]!;
    expect(looks(s, "corp").at(-1)).toEqual([title(s, top)]);
    s = pick(s, "trash");
    // With other cards in Archives the Corp chooses which one to take.
    if (s.pendingChoice) s = pick(s, top);
    expect(s.corp.deck[0]).not.toBe(top);
    expect(zone(s, top)).toBe("corp:hq");
    return s;
  }

  /** The identity flipped, but its back side does nothing: straight to the breach. */
  function flippedOnly(s: GameState): void {
    expect(flipped(s)).toBe(true);
    expect(s.pendingChoice).toBeNull();
    // Archives is empty here: a breach of it is over at once, with the run.
    if (s.run) expect(s.run?.breaching).toBeTruthy();
    expect(looks(s, "corp")).toEqual([]);
  }

  const maintenance = (face: Central) =>
    toAnswer(
      act(game(face, ["maintenance-access"]), {
        type: "play_event",
        cardId: "maintenance-access-1",
        serverId: "archives",
      }),
    );

  it("Méliès U: a Maintenance Access run succeeds on HQ, so the HQ copy flips and its back side resolves (ruling 1)", () => {
    const s = maintenance("hq");
    expect(s.run?.attackedServerId).toBe("hq");
    resolveBack(s);
  });

  it("Méliès U: control, set to Archives it flips for the Maintenance Access run but its back side does nothing (ruling 1)", () => {
    flippedOnly(maintenance("archives"));
  });

  /** Eru Ayase-Pessoa runs Archives, to breach R&D instead. */
  function eru(face: Central): GameState {
    let s = game(face, ["eru-ayase-pessoa"]);
    s = toRunnerAction(runnerInstall(s, "eru-ayase-pessoa-1"));
    s = must(s, paidAbility(s, "eru-ayase-pessoa-1")!);
    expect(s.run?.attackedServerId).toBe("archives");
    return toAnswer(s);
  }
  const breachesRd = (s: GameState) => {
    s = drive(s, mayAccess);
    expect(
      legalActions(s).some(
        (a) => a.type === "access_card" && a.cardId === s.corp.deck[0],
      ),
    ).toBe(true);
  };

  it.skip("Méliès U: Eru Ayase-Pessoa's run succeeds on Archives, so the Archives copy's back side resolves, and then R&D is breached (ruling 2; filed, area 11, CR 6.1.2: the run is treated as a run on R&D, so the R&D copy resolves instead)", () => {
    breachesRd(resolveBack(eru("archives")));
  });

  it.skip("Méliès U: control, set to R&D it flips for Eru Ayase-Pessoa's run but its back side does nothing, although R&D is breached (ruling 2; filed, area 11, CR 6.1.2: the run is treated as a run on R&D, so the R&D copy resolves instead)", () => {
    const s = eru("rd");
    flippedOnly(s);
    breachesRd(s);
  });

  it("Méliès U: control, set to HQ it flips for Eru Ayase-Pessoa's run but its back side does nothing, and R&D is breached (ruling 2)", () => {
    const s = eru("hq");
    flippedOnly(s);
    breachesRd(s);
  });

  /** Run `server`, answer nothing, access what is offered and trash nothing. */
  function runOn(s: GameState, server: ServerId): GameState {
    s = act(s, { type: "basic_run", serverId: server });
    for (let i = 0; i < 10 && !atRunnerAction(s); i++) {
      s = drive(s, atRunnerAction);
      if (s.pendingChoice) s = pick(s, "leave");
    }
    return s;
  }
  /** The credits the Corp gains from here to its next action (its own first click not spent). */
  function creditsAtRunnerTurnEnd(s: GameState): number {
    const before = s.corp.credits;
    s = drive(runnerTakesCredits(s), atCorpAction);
    expect(atCorpAction(s)).toBe(true);
    // Back on its front side once the Runner's discard phase has ended.
    expect(flipped(s)).toBe(false);
    return s.corp.credits - before;
  }

  it("Méliès U: flipped by a successful run on a central server, it is not on its front side when the Runner's action phase ends, so the Corp gains nothing (ruling 3)", () => {
    for (const face of ["hq", "rd"] as const) {
      const s = runOn(game(face), "hq");
      expect(flipped(s)).toBe(true);
      expect(creditsAtRunnerTurnEnd(s)).toBe(0);
    }
  });

  it("Méliès U: control, with no successful run on a central server the Corp gains 1 credit when the Runner's action phase ends (rulings 3, 4)", () => {
    expect(creditsAtRunnerTurnEnd(game("hq"))).toBe(1);
  });

  it("Méliès U: the Corp may set any of the 3 copies each turn, and the Runner's view does not show which, nor whether it changed (ruling 4; CR 1.5.2b)", () => {
    const seen = (s: GameState) => seenBy(s, "runner");
    expect(new Set(CENTRALS.map((face) => seen(game(face)))).size).toBe(1);
    // The next turn it is set again, to the same copy or to another.
    const next = drive(runnerTakesCredits(game("rd")), atCorpAction);
    expect(new Set(CENTRALS.map((face) => seen(setTo(next, face)))).size).toBe(
      1,
    );
  });

  it("Méliès U: the first successful run on a central server flips it, and its back side resolves only when that server is the copy's own (ruling 4)", () => {
    for (const face of CENTRALS) {
      for (const server of CENTRALS) {
        const s = toAnswer(
          act(game(face), { type: "basic_run", serverId: server }),
        );
        if (server === face) resolveBack(s);
        else flippedOnly(s);
      }
    }
  });

  it.skip("Méliès U: once flipped, both players see which copy it is, also when its back side does nothing (ruling 4; filed, area 10, CR 10.2.3a: a seat's view shows neither the side nor the copy)", () => {
    const onArchives = (face: Central) => {
      const s = toAnswer(
        act(game(face), { type: "basic_run", serverId: "archives" }),
      );
      flippedOnly(s);
      return s;
    };
    const hq = onArchives("hq");
    const rd = onArchives("rd");
    for (const seat of ["runner", "corp"] as const) {
      expect(seenBy(hq, seat)).not.toBe(seenBy(rd, seat));
    }
  });

  it("Méliès U: a successful run on a remote server does not flip it, and the Corp gains 1 credit when the Runner's action phase ends (ruling 4)", () => {
    let s = game("hq", [], (x) => corpInstall(x, "pad-campaign-1", "new"));
    s = act(s, {
      type: "basic_run",
      serverId: serverOf(s, "pad-campaign-1"),
    });
    s = drive(s, mayAccess);
    expect(s.run?.successful).toBe(true);
    s = drive(s, atRunnerAction);
    expect(flipped(s)).toBe(false);
    expect(looks(s, "corp")).toEqual([]);
    expect(creditsAtRunnerTurnEnd(s)).toBe(1);
  });
});
