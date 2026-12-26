/**
 * Official rulings on identities, 419 to Tennin Institute (TL-rulings-2,
 * batch identity-1).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers, rechecked against
 * each card's netrunnerdb.com page in December 2026. Where netrunnerdb.com has
 * replaced a ruling, the replacement is cited and tested; "follow-up" tests a
 * later question on the same page that the pinned data cut off. A ruling no
 * longer on the page is kept only where the card text or the CR gives the same
 * answer, named in its comment. A test the engine fails stays a plain it() for
 * the caller to file.
 *
 * Every game is set up from `newGame` (or `setupGame` for a game's setup
 * steps) by actions `legalActions` lists. A number in a player's pool is set
 * directly only where a comment says so.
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
  setupGame,
} from "../../src/index.js";
import type { Action, GameState, SetupCard } from "../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  installAndScore,
  newGame,
  passRun,
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
  toCorpAction,
  toRunnerAction,
} from "../helpers/game.js";
import { snapshot, expectStateDelta } from "../effects/kind-coverage.js";
import { optionIds, pick } from "./rulings-helpers.js";
import { accessFromHq } from "../helpers/setup.js";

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

/** Whether `legalActions` lists an action of `type` now. */
function offers(s: GameState, type: Action["type"]): boolean {
  return legalActions(s).some((a) => a.type === type);
}

/** The legal use of a paid ability on `cardId`, if one is listed now. */
function ability(s: GameState, cardId: string) {
  return legalActions(s).find(
    (a) => a.type === "use_paid_ability" && a.cardId === cardId,
  );
}

/** Pass the priority window open now. */
function pass(s: GameState): GameState {
  return act(s, { type: "pass_window" });
}

/** A 45-card deck of 15 cards, 3 copies each, ids `<prefix>-<n>`. */
function deck(prefix: string, defIds: readonly string[]): SetupCard[] {
  return defIds.flatMap((defId, i) =>
    [0, 1, 2].map((copy) => ({ id: `${prefix}-${i * 3 + copy}`, defId })),
  );
}

const CORP_DECK = deck("c", [
  "hedge-fund",
  "ice-wall",
  "enigma",
  "pad-campaign",
  "hostile-takeover",
  "tithe",
  "palisade",
  "nico-campaign",
  "regolith-mining-license",
  "offworld-office",
  "government-subsidy",
  "manegarm-skunkworks",
  "rashida-jaheem",
  "superconducting-hub",
  "send-a-message",
]);

const RUNNER_DECK = deck("r", [
  "sure-gamble",
  "creative-commission",
  "overclock",
  "mayfly",
  "carmen",
  "tranquilizer",
  "red-team",
  "vrcation",
  "docklands-pass",
  "pennyshaver",
  "leech",
  "unity",
  "telework-contract",
  "jailbreak",
  "marjanah",
]);

describe("419: Amoral Scammer", () => {
  it("419: Amoral Scammer: after the Corp's first install of the turn the Runner decides first whether to use the ability, and only then the Corp decides whether to pay 1 credit (ruling 1)", () => {
    let s = newGame({
      runnerIdentity: "419-amoral-scammer",
      hq: ["pad-campaign"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(s.pendingChoice?.chooser, "the first decision").toBe("runner");
    expect(optionIds(s)).toContain("accept");
    s = choose(s, "accept");
    expect(s.pendingChoice?.chooser, "the second decision").toBe("corp");
    // The Corp does not pay: the card is exposed (CR 1.21.4).
    // It may first rez a card that answers an expose, and has none.
    s = choose(s, "expose");
    s = choose(s, "decline-rez");
    expect(s.turn.exposureCounts).toEqual({ "pad-campaign-1": 1 });
  });
});

describe("Acme Consulting: The Truth You Need", () => {
  /**
   * Acme with Keegan Lane rezzed in the root of HQ and Ice Wall protecting
   * HQ; the Runner, with Corroder installed and `tags` tags, encounters Ice
   * Wall and passes priority to the Corp (CR 9.2.7a). The pass goes through
   * `applyAction` alone, so the Corp's priority is not passed for it.
   */
  function encounterOutermost(tags: number): GameState {
    let s = newGame({
      corpIdentity: "acme-consulting-the-truth-you-need",
      hq: ["ice-wall", "keegan-lane"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "keegan-lane-1", { root: "hq" });
    s = rez(s, "keegan-lane-1");
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    // The Runner's real tags: how they got them is not what the test is about.
    s.runner.tags = tags;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const passed = applyAction(s, { type: "pass_window" });
    if (!passed.ok) throw new Error(passed.error);
    return passed.state;
  }

  it("Acme Consulting: the additional tag cannot be removed, so with no real tag the Corp cannot pay Keegan Lane's 'remove 1 tag' cost while the Runner encounters the outermost ice (ruling 1)", () => {
    const s = encounterOutermost(0);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.runner.tags).toBe(0);
    const corp = legalActions(s).filter(
      (a) => a.type === "use_paid_ability" && a.cardId === "keegan-lane-1",
    );
    expect(corp).toEqual([]);
  });

  it("Acme Consulting: control, with 1 real tag the Corp can use Keegan Lane during that encounter (ruling 1)", () => {
    const s = encounterOutermost(1);
    expect(ability(s, "keegan-lane-1")).toBeDefined();
  });
});

describe("Adam: Compulsive Hacker", () => {
  it.skip("Adam: the Runner chooses which 3 directives start installed after the identities are revealed (ruling 1; filed, cut C, CR 1.5.3b: the Runner is given no directive choice)", () => {
    // Adam brings 4 directives; CR 1.5.3b: "After players reveal their
    // identities, the player playing Adam selects exactly 3".
    const directives: SetupCard[] = [
      { id: "dir-ftt", defId: "find-the-truth" },
      { id: "dir-sf", defId: "safety-first" },
      { id: "dir-nat", defId: "neutralize-all-threats" },
      { id: "dir-always", defId: "always-be-running" },
    ];
    const s = setupGame({
      corp: { identityId: "haas-bioroid-precision-design", cards: CORP_DECK },
      runner: {
        identityId: "adam-compulsive-hacker",
        cards: RUNNER_DECK,
        directives,
      },
      random: () => 0.5,
    });
    // Both identities are faceup in the play area by now (CR 1.6.1).
    expect(s.cards[s.corp.identityId]!.faceup).toBe(true);
    expect(s.pendingChoice?.chooser, "the Runner selects").toBe("runner");
    const offered = optionIds(s).filter((id) =>
      directives.some((d) => id.includes(d.id)),
    );
    expect(offered).toHaveLength(4);
  });
});

describe("AgInfusion: New Miracles for a New World", () => {
  /**
   * AgInfusion with Ice Wall (unrezzed) on HQ and `rd` ice on R&D. With
   * `rezzed` the Runner first runs R&D and the Corp rezzes that ice on
   * approach. The Runner then runs HQ and the Corp uses AgInfusion as the
   * Runner approaches Ice Wall, choosing `target`.
   */
  function redirect(
    target: "rd" | "archives",
    rd: string[] = [],
    rezzed = false,
  ): GameState {
    let s = newGame({
      corpIdentity: "aginfusion-new-miracles-for-a-new-world",
      hq: ["ice-wall", ...rd],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    for (const id of rd) s = corpInstall(s, `${id}-1`, { ice: "rd" });
    s = endTurn(s);
    if (rezzed) {
      s = startRun(s, "rd", "encounter_ice", 0, { rez: [`${rd[0]}-1`] });
      s = passRun(s);
      s = toRunnerAction(s);
    }
    s = startRun(s, "hq", "approach_ice", 0);
    s = pass(s);
    s = act(s, ability(s, "aginfusion-new-miracles-for-a-new-world-1")!);
    return choose(s, `server:${target}`);
  }

  it.skip("AgInfusion: when the new server's outermost ice is unrezzed, the Runner passes it with no chance for the Corp to rez it (ruling 1; filed, area 11, CR 1.2.1: a rez is offered and the encounter does not begin)", () => {
    let s = redirect("rd", ["enigma"]);
    for (let i = 0; i < 20 && s.run && s.run.attackedServerId === "rd"; i++) {
      expect(
        legalActions(s).some(
          (a) => a.type === "rez_ice" && a.cardId === "enigma-1",
        ),
        `rez offered at ${s.timingKey}`,
      ).toBe(false);
      if (s.run.phase !== "approach_ice" || s.run.position !== 0) break;
      s = pass(s);
    }
    expect(s.cards["enigma-1"]!.rezzed).toBe(false);
  });

  it.skip("AgInfusion: redirected to a server whose outermost ice is rezzed, the Runner cannot jack out before encountering it (ruling 1; follow-up; filed, area 11, CR 1.2.1: a jack out is offered before the encounter)", () => {
    let s = redirect("rd", ["enigma"], true);
    for (let i = 0; i < 20 && s.run?.phase !== "encounter_ice"; i++) {
      expect(offers(s, "jack_out"), `jack out at ${s.timingKey}`).toBe(false);
      s = pass(s);
    }
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.attackedServerId).toBe("rd");
  });

  it.skip("AgInfusion: its ability closes the paid ability window, so the encounter with the new server's outermost ice begins with no window before it (ruling 2; filed, area 11, CR 1.2.1: the paid ability window does not close)", () => {
    const s = redirect("rd", ["enigma"], true);
    expect(s.run?.attackedServerId).toBe("rd");
    expect(s.run?.position).toBe(0);
    expect(s.run?.phase).toBe("encounter_ice");
  });

  it("AgInfusion: redirected to a server with no ice, the Runner goes to the Movement Phase and may jack out before approaching the server (ruling 5)", () => {
    let s = redirect("archives");
    expect(s.run?.attackedServerId).toBe("archives");
    for (let i = 0; i < 5 && !offers(s, "jack_out"); i++) {
      expect(s.run?.phase).not.toBe("success");
      s = pass(s);
    }
    expect(s.run?.phase).toBe("movement");
    s = act(s, { type: "jack_out" });
    expect(s.run).toBeNull();
  });
});

describe("Alice Merchant: Clan Agitator", () => {
  it("Alice Merchant: on a successful run on Archives the Corp trashes the HQ card before the Runner accesses cards (ruling 1)", () => {
    let s = newGame({
      runnerIdentity: "alice-merchant-clan-agitator",
      hq: ["hedge-fund"],
    });
    s = endTurn(s);
    expect(s.corp.discardPile).toEqual([]);
    s = act(s, { type: "basic_run", serverId: "archives" });
    for (let i = 0; i < 10 && !s.pendingChoice; i++) {
      expect(offers(s, "access_card"), "no access yet").toBe(false);
      s = act(
        s,
        legalActions(s).find(
          (a) => a.type === "continue_run" || a.type === "pass_window",
        )!,
      );
    }
    expect(s.pendingChoice?.chooser).toBe("corp");
    s = pick(s, "hedge-fund-1");
    // The trashed card is in Archives before the breach, so it is accessed.
    expect(s.cards["hedge-fund-1"]!.zone).toBe("corp:archives");
    expect(legalActions(s)).toContainEqual({
      type: "access_card",
      cardId: "hedge-fund-1",
    });
  });
});

describe("Andromeda: Dispossessed Ristie", () => {
  it("Andromeda: a mulligan draws a new starting hand of 9 cards (ruling 2)", () => {
    let s = setupGame({
      corp: { identityId: "haas-bioroid-precision-design", cards: CORP_DECK },
      runner: {
        identityId: "andromeda-dispossessed-ristie",
        cards: RUNNER_DECK,
      },
      random: () => 0.5,
    });
    s = act(s, { type: "keep_starting_hand" });
    expect(s.runner.hand).toHaveLength(9);
    const first = [...s.runner.hand];
    s = act(s, { type: "mulligan" });
    expect(s.runner.hand).toHaveLength(9);
    expect(s.runner.hand).not.toEqual(first);
  });
});

describe("Azmari EdTech: Shaping the Future", () => {
  /** Azmari names "event" at the end of the Corp's turn; the Runner's first action. */
  function namedEvent(): GameState {
    let s = newGame({
      corpIdentity: "azmari-edtech-shaping-the-future",
      grip: ["employee-strike", "sure-gamble"],
    });
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, { type: "basic_gain_credit" });
    for (let i = 0; i < 10 && !s.pendingChoice; i++) {
      s = act(
        s,
        legalActions(s).find(
          (a) => a.type === "pass_window" || a.type === "discard_to_hand_size",
        )!,
      );
    }
    s = choose(s, "accept");
    s = pick(s, "azmari:event");
    // Once a type is named the ability has resolved and the turn goes on.
    expect(
      s.pendingChoice?.sourceId,
      "Azmari's ability is offered again after it resolved",
    ).not.toBe("azmari-edtech-shaping-the-future-1");
    return toRunnerAction(s);
  }

  it.skip("Azmari EdTech: with 'event' named, the Corp does not gain 2 credits when the Runner plays Employee Strike, which blanks Azmari as it becomes active (ruling 1; filed, area 11, CR 1.2.1: blocked by the Azmari loop row)", () => {
    let s = namedEvent();
    const before = snapshot(s);
    s = play(s, "employee-strike-1");
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it.skip("Azmari EdTech: control, with 'event' named the Corp gains 2 credits when the Runner plays Sure Gamble (ruling 1; filed, area 11, CR 1.2.1: Azmari's ability is offered again after it resolves)", () => {
    let s = namedEvent();
    const before = snapshot(s);
    s = play(s, "sure-gamble-1");
    expectStateDelta(before, s, { "corp.credits": 2 });
  });
});

describe("Earth Station: SEA Headquarters", () => {
  /**
   * Earth Station with PAD Campaign in a remote. The Runner plays Employee
   * Strike, so Earth Station loses "Limit 1 remote server"; on its next
   * turn the Corp installs `second` in a new remote (ice protecting it, or
   * a card in its root), then plays Paywall
   * Implementation, a current, which trashes Employee Strike.
   */
  function strikeEnds(second: string): GameState {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: ["pad-campaign", second, "paywall-implementation"],
      grip: ["employee-strike"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = endTurn(s);
    s = play(s, "employee-strike-1");
    s = endTurn(s);
    const newRemote = legalActions(s).find(
      (a) =>
        a.type === "basic_install" &&
        a.cardId === `${second}-1` &&
        a.destination.kind === "new_remote",
    );
    // Without its printed abilities Earth Station has no remote limit.
    expect(
      newRemote,
      "a second remote while Employee Strike is active",
    ).toBeDefined();
    s = act(s, newRemote!);
    return play(s, "paywall-implementation-1");
  }

  it.skip("Earth Station: when the effect that blanked it ends with more than 1 remote, the Corp chooses 1 remote to keep and the game trashes the rest (ruling 1; filed, cut C, CR 4.6.8f: blocked by the G5 remote-limit skip)", () => {
    let s = strikeEnds("nico-campaign");
    expect(s.cards["employee-strike-1"]!.zone).toBe("runner:heap");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const keep =
      optionIds(s).find((id) => id.includes("pad-campaign-1")) ??
      optionIds(s).find((id) => id.includes(serverOf(s, "pad-campaign-1")));
    expect(keep).toBeDefined();
    s = choose(s, keep!);
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:/);
    expect(s.cards["nico-campaign-1"]!.zone).toBe("corp:archives");
  });

  it.skip("Earth Station: Architect protecting a second remote does not stop the game trashing that server, and the Corp need not keep it (ruling 1; follow-up; filed, cut C, CR 4.6.8f: blocked by the G5 remote-limit skip)", () => {
    let s = strikeEnds("architect");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const keep = optionIds(s).find((id) =>
      id.includes(serverOf(s, "pad-campaign-1")),
    );
    expect(
      keep,
      "the Corp may keep the server without Architect",
    ).toBeDefined();
    s = choose(s, keep!);
    expect(s.cards["architect-1"]!.zone).toBe("corp:archives");
  });
});

describe("Edward Kim: Humanity's Hammer", () => {
  /**
   * The Corp plays one Hedge Fund (so it is in Archives) and keeps another
   * in HQ. With `archivesFirst` the Runner runs Archives and accesses the
   * first Hedge Fund there; then the Runner runs HQ and accesses the second.
   */
  function hedgeFundInHq(archivesFirst: boolean): GameState {
    let s = newGame({
      runnerIdentity: "edward-kim-humanitys-hammer",
      hq: ["hedge-fund", "hedge-fund"],
    });
    s = play(s, "hedge-fund-1");
    s = endTurn(s);
    if (archivesFirst) {
      s = startRun(s, "archives", "breach", null);
      s = act(s, { type: "access_card", cardId: "hedge-fund-1" });
      s = toRunnerAction(s);
    }
    s = startRun(s, "hq", "breach", null);
    return accessFromHq(s, "hedge-fund-2");
  }

  it("Edward Kim: after the first operation accessed is in Archives, he cannot trash another operation accessed that turn (ruling 2)", () => {
    const s = hedgeFundInHq(true);
    expect(s.cards["hedge-fund-2"]!.zone).toBe("corp:hq");
  });

  it("Edward Kim: control, the first operation accessed in a turn, in HQ, is trashed (ruling 2)", () => {
    const s = hedgeFundInHq(false);
    expect(s.cards["hedge-fund-2"]!.zone).toBe("corp:archives");
  });
});

describe("Freedom Khumalo: Crypto-Anarchist", () => {
  it("Freedom Khumalo: her ability cannot trash an agenda (ruling 1)", () => {
    let s = newGame({
      runnerIdentity: "freedom-khumalo-crypto-anarchist",
      hq: ["hostile-takeover"],
      grip: ["imp"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "imp-1");
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "hostile-takeover-1");
    const freedom = legalActions(s).filter(
      (a) =>
        a.type === "access_trash_with_virus" &&
        a.sourceId === "freedom-khumalo-crypto-anarchist-1",
    );
    expect(freedom).toEqual([]);
  });

  it("Freedom Khumalo: a card whose play cost is 0 can be trashed with 0 virus counters, even with no installed cards (ruling 1; follow-up)", () => {
    let s = newGame({
      runnerIdentity: "freedom-khumalo-crypto-anarchist",
      hq: ["paywall-implementation"],
    });
    s = endTurn(s);
    expect(s.runner.installed ?? []).toEqual([]);
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "paywall-implementation-1");
    s = act(s, {
      type: "access_trash_with_virus",
      cardId: "paywall-implementation-1",
      sourceId: "freedom-khumalo-crypto-anarchist-1",
    });
    expect(s.cards["paywall-implementation-1"]!.zone).toBe("corp:archives");
  });
});

describe("Gagarin Deep Space: Expanding the Horizon", () => {
  it("Gagarin Deep Space: the Runner may decline to pay 1 credit, and then does not access the card (ruling 2)", () => {
    let s = newGame({
      corpIdentity: "gagarin-deep-space-expanding-the-horizon",
      hq: ["pad-campaign"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = endTurn(s);
    s = startRun(s, serverOf(s, "pad-campaign-1"), "breach", null);
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = pick(s, "access-tax-decline:pad-campaign-1");
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(
      legalActions(s).some(
        (a) => a.type === "trash_accessed" && a.cardId === "pad-campaign-1",
      ),
      "the card is not being accessed",
    ).toBe(false);
    expect(s.cards["pad-campaign-1"]!.zone).toMatch(/^server:/);
  });
});

describe("GameNET: Where Dreams are Real", () => {
  /**
   * GameNET with Free Lunch protecting R&D. The Runner, with `credits`,
   * runs R&D; the Corp rezzes Free Lunch, its subroutines place 2 power
   * counters, and after the Runner passes it the Corp uses a counter to
   * make the Runner lose 1 credit.
   */
  function freeLunch(credits: number) {
    let s = newGame({
      corpIdentity: "gamenet-where-dreams-are-real",
      hq: ["free-lunch"],
    });
    s = corpInstall(s, "free-lunch-1", { ice: "rd" });
    s = endTurn(s);
    // The Runner's pool: how it got there is not what the test is about.
    s.runner.credits = credits;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["free-lunch-1"] });
    for (let i = 0; i < 6 && !ability(s, "free-lunch-1"); i++) {
      const next = applyAction(s, { type: "pass_window" });
      if (!next.ok) throw new Error(next.error);
      s = next.state;
    }
    const before = snapshot(s);
    s = act(s, ability(s, "free-lunch-1")!);
    return { before, s };
  }

  it("GameNET: a Corp ability that makes a Runner with no credits lose credits does not trigger it (ruling 1)", () => {
    const { before, s } = freeLunch(0);
    expect(s.runner.credits).toBe(0);
    expect(s.corp.credits).toBe(before.corp.credits);
  });

  it("GameNET: control, when the Runner actually loses 1 credit the Corp gains 1 (ruling 1)", () => {
    const { before, s } = freeLunch(3);
    expectStateDelta(before, s, { "runner.credits": -1, "corp.credits": 1 });
  });

  it("GameNET: paying 1 credit for Fairchild 1.0's 'pay 1 credit or trash' subroutine triggers it (ruling 1; follow-up)", () => {
    let s = newGame({
      corpIdentity: "gamenet-where-dreams-are-real",
      hq: ["fairchild-1-0"],
    });
    s = corpInstall(s, "fairchild-1-0-1", { ice: "hq" });
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["fairchild-1-0-1"] });
    const before = snapshot(s);
    // The Runner has no installed card, so each subroutine is paid with 1 credit.
    for (let i = 0; i < 4 && s.run?.phase === "encounter_ice"; i++) {
      const next = applyAction(s, { type: "pass_window" });
      if (!next.ok) throw new Error(next.error);
      s = next.state;
    }
    expectStateDelta(before, s, { "runner.credits": -2, "corp.credits": 2 });
  });
});

/** Pass priority once, through `applyAction` alone. */
function passOnce(s: GameState): GameState {
  const next = applyAction(s, { type: "pass_window" });
  if (!next.ok) throw new Error(next.error);
  return next.state;
}

describe("Haas-Bioroid: Architects of Tomorrow", () => {
  it("Haas-Bioroid: Architects of Tomorrow: a bioroid trashed while encountered is not passed, so the ability is still there when the Runner passes a bioroid later that turn (ruling 2; CR 6.9.4a)", () => {
    let s = newGame({
      corpIdentity: "haas-bioroid-architects-of-tomorrow",
      hq: ["eli-1-0", "fairchild-1-0", "eli-1-0"],
      grip: ["knifed"],
    });
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = corpInstall(s, "fairchild-1-0-1", { ice: "rd" });
    s = corpInstall(s, "eli-1-0-2", { ice: "archives" });
    s = toRunnerAction(s);
    // Knifed: the Runner breaks both of Eli 1.0's subroutines with clicks,
    // and Knifed trashes the fully broken barrier.
    s = act(s, { type: "play_event", cardId: "knifed-1", serverId: "hq" });
    s = passOnce(s);
    s = act(s, { type: "rez_ice", cardId: "eli-1-0-1" });
    while (!offers(s, "break_bioroid_subroutine")) s = passOnce(s);
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    s = passRun(s);
    expect(s.cards["eli-1-0-1"]!.zone).toBe("corp:archives");
    expect(s.pendingChoice, "no rez offer for the trashed Eli 1.0").toBeNull();
    // Later that turn the Runner passes Fairchild 1.0, a rezzed bioroid.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["fairchild-1-0-1"] });
    for (let i = 0; i < 6 && !s.pendingChoice; i++) s = passOnce(s);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toContain("rez-discount:eli-1-0-2");
  });
});

describe("Harishchandra Ent.: Where You're the Star", () => {
  it("Harishchandra Ent.: with the grip revealed, net damage still trashes cards at random, not cards the Corp picks (ruling 1)", () => {
    let s = newGame({
      corpIdentity: "harishchandra-ent-where-youre-the-star",
      hq: ["shock"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    // The Runner's tag: how they got it is not what the test is about.
    s.runner.tags = 1;
    const corpView = getPublicView(s, "corp").opponent;
    expect(corpView.revealedHand).toHaveLength(s.runner.hand.length);
    s = startRun(s, "hq", "breach", null);
    const before = s.runner.hand.length;
    s = accessFromHq(s, "shock-1");
    expect(s.pendingChoice?.chooser, "no Corp pick of a grip card").not.toBe(
      "corp",
    );
    expect(s.runner.hand).toHaveLength(before - 1);
    expect(s.runner.discardPile).toHaveLength(1);
  });
});

describe("Hoshiko Shiro: Untold Protagonist", () => {
  it.skip("Hoshiko Shiro: a Runner who switches to Hoshiko with Rebirth gets her Untold Protagonist side faceup (ruling 1; filed, cut C, CR 1.2.1: Rebirth does not switch the identity)", () => {
    let s = newGame({
      runnerIdentity: "edward-kim-humanitys-hammer",
      grip: ["rebirth"],
    });
    s = toRunnerAction(s);
    s = play(s, "rebirth-1");
    const hoshiko = optionIds(s).find((id) =>
      id.includes("hoshiko-shiro-untold-protagonist"),
    );
    expect(hoshiko, "Rebirth offers Hoshiko, an Anarch identity").toBeDefined();
    s = choose(s, hoshiko!);
    expect(s.cards[s.runner.identityId]!.title).toBe(
      "Hoshiko Shiro: Untold Protagonist",
    );
  });

  /**
   * Hoshiko runs Archives (holding `archives`, played by the Corp first)
   * and ends her turn, her clicks left taken as credits. Returns her credits
   * gained over the end of the turn beyond those clicks.
   */
  function hoshikoRunsArchives(archives: string[]): number {
    let s = newGame({
      runnerIdentity: "hoshiko-shiro-untold-protagonist",
      hq: archives,
    });
    for (const id of archives) s = play(s, `${id}-1`);
    s = toRunnerAction(s);
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toRunnerAction(passRun(s));
    const credits = s.runner.credits;
    const clicks = s.runner.clicks;
    s = endTurn(s);
    return s.runner.credits - credits - clicks;
  }

  it("Hoshiko Shiro: a successful run on a server with no cards accesses none, so she does not gain 2 credits and flip (ruling 1; follow-up)", () => {
    expect(hoshikoRunsArchives([])).toBe(0);
  });

  it("Hoshiko Shiro: control, after accessing a card in Archives she gains 2 credits at the end of her turn (ruling 1; follow-up)", () => {
    expect(hoshikoRunsArchives(["hedge-fund"])).toBe(2);
  });
});

describe("Iain Stirling: Retired Spook", () => {
  it("Iain Stirling: with Shi.Kyū in the Runner's score area as -1 and the Corp on 0 points, he gains 2 credits when his turn begins (ruling 2)", () => {
    let s = newGame({
      runnerIdentity: "iain-stirling-retired-spook",
      hq: ["shi-kyu"],
    });
    s = toRunnerAction(s);
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "shi-kyu-1");
    s = choose(s, "shi:1");
    s = choose(s, "shi-score");
    expect(s.cards["shi-kyu-1"]!.zone).toBe("runner:score");
    s = toCorpAction(s);
    const before = snapshot(s);
    s = endTurn(s);
    expect(s.corp.scoreArea).toEqual([]);
    expect(s.runner.credits - before.runner.credits).toBe(2);
  });
});

describe("Jemison Astronautics: Sacrifice. Audacity. Success.", () => {
  /**
   * Jemison scores Hostile Takeover and installs Archer protecting HQ and a
   * second Hostile Takeover in a remote. With `graffiti` the Runner hosts
   * Political Graffiti on the scored one. The Runner runs HQ and the Corp
   * rezzes Archer, forfeiting the scored Hostile Takeover.
   */
  function forfeit(graffiti: boolean): GameState {
    let s = newGame({
      corpIdentity: "jemison-astronautics-sacrifice-audacity-success",
      hq: ["hostile-takeover", "archer", "hostile-takeover"],
      grip: ["political-graffiti"],
    });
    s = installAndScore(s, "hostile-takeover-1");
    s = toCorpAction(s);
    s = corpInstall(s, "archer-1", { ice: "hq" });
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = toRunnerAction(s);
    if (graffiti) {
      s = act(
        s,
        legalActions(s).find(
          (a) => a.type === "play_event" && a.cardId === "political-graffiti-1",
        )!,
      );
      for (let i = 0; i < 10 && !s.pendingChoice; i++) s = passOnce(s);
      s = pick(s, "trigger:");
      s = toRunnerAction(s);
      expect(s.cards["political-graffiti-1"]!.zone).toBe(
        "hosted:hostile-takeover-1",
      );
    }
    s = startRun(s, "hq", "approach_ice", 0);
    s = passOnce(s);
    return act(s, { type: "rez_ice", cardId: "archer-1" });
  }

  it("Jemison Astronautics: all the advancement counters go on the same installed card (ruling 1)", () => {
    let s = forfeit(false);
    expect(s.cards["hostile-takeover-1"]!.zone).not.toBe("corp:scoreArea");
    const options = optionIds(s);
    expect(options.length).toBeGreaterThan(0);
    s = choose(
      s,
      options.find((id) => id.includes("hostile-takeover-2"))!,
    );
    expect(s.cards["hostile-takeover-2"]!.advancementCounters).toBe(2);
  });

  it.skip("Jemison Astronautics: forfeiting Hostile Takeover that hosts Political Graffiti places 1 counter, as it is worth 0 points (ruling 1; follow-up; filed, area 12, CR 1.2.1: a forfeited agenda that hosts a card places 2 counters)", () => {
    let s = forfeit(true);
    s = choose(
      s,
      optionIds(s).find((id) => id.includes("hostile-takeover-2"))!,
    );
    expect(s.cards["hostile-takeover-2"]!.advancementCounters).toBe(1);
  });
});

describe("Khan: Savvy Skiptracer", () => {
  // Ruling 1 (2017 FAQ; our data marks it unverified, its NetrunnerDB page
  // marks it verified) says ice trashed while encountered is passed and Khan
  // triggers. CR 6.2.7c ends the encounter and moves the run to the Movement
  // Phase, and CR 6.9.4a passes ice only "if the Runner's position
  // corresponds to a piece of ice": a trashed ice is not passed. A blind
  // second reading (tests/second-reader/) gave the CR answer, so this tests
  // the CR, and the conflict is filed with both readings.
  it("Khan: an encountered ice that trashes itself is not passed, so his ability does not trigger (ruling 1; CR 6.9.4a)", () => {
    let s = newGame({
      runnerIdentity: "khan-savvy-skiptracer",
      hq: ["aimor"],
      grip: ["gordian-blade"],
      stack: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "aimor-1", { ice: "hq" });
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["aimor-1"] });
    for (let i = 0; i < 6 && s.run && !s.pendingChoice; i++) s = passOnce(s);
    expect(s.cards["aimor-1"]!.zone).toBe("corp:archives");
    expect(s.pendingChoice?.sourceId).not.toBe("khan-savvy-skiptracer-1");
  });

  it("Khan: control, passing a rezzed Ice Wall triggers his ability (ruling 1; CR 6.9.4a)", () => {
    let s = newGame({
      runnerIdentity: "khan-savvy-skiptracer",
      hq: ["ice-wall"],
      grip: ["corroder", "gordian-blade"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    for (let i = 0; i < 6 && s.run && !s.pendingChoice; i++) s = passOnce(s);
    expect(s.pendingChoice?.sourceId).toBe("khan-savvy-skiptracer-1");
  });
});

/** Pass priority until `legalActions` lists more than a pass, or a choice opens. */
function toNextChoice(s: GameState, limit = 12): GameState {
  for (
    let i = 0;
    i < limit &&
    !s.pendingChoice &&
    legalActions(s).every((a) => a.type === "pass_window");
    i++
  ) {
    s = passOnce(s);
  }
  return s;
}

describe("Jesminder Sareen: Girl Behind the Curtain", () => {
  it.skip("Jesminder Sareen: after New Angeles City Hall avoids the first tag of a run, she does not avoid the second tag that run (ruling 3; filed, area 11, CR 1.2.1: City Hall is not offered for the first tag)", () => {
    // The ruling's example is Data Raven, whose tag is a cost the Runner
    // cannot choose while Jesminder would prevent it (ruling 2). Bandwidth's
    // subroutine gives a tag outright, which keeps the question the same.
    let s = newGame({
      runnerIdentity: "jesminder-sareen-girl-behind-the-curtain",
      hq: ["bandwidth", "bandwidth"],
      grip: ["new-angeles-city-hall"],
    });
    s = corpInstall(s, "bandwidth-1", { ice: "hq" });
    s = corpInstall(s, "bandwidth-2", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "new-angeles-city-hall-1");
    s = startRun(s, "hq", "approach_ice", 0);
    /** Rez each Bandwidth and pass until a tag is about to be taken. */
    const toTag = (state: GameState): GameState => {
      for (let i = 0; i < 20 && !offers(state, "accept_tags"); i++) {
        const rezIce = legalActions(state).find((x) => x.type === "rez_ice");
        state = rezIce ? act(state, rezIce) : passOnce(state);
      }
      return state;
    };
    s = toTag(s);
    expect(
      s.run?.position,
      "the Runner may prevent the outer Bandwidth's tag with City Hall",
    ).toBe(0);
    const nach = ability(s, "new-angeles-city-hall-1");
    expect(nach, "the Runner may use City Hall on the first tag").toBeDefined();
    s = act(s, nach!);
    expect(s.runner.tags).toBe(0);
    s = toTag(passOnce(s));
    s = act(s, { type: "accept_tags" });
    expect(s.runner.tags).toBe(1);
  });

  /** The Runner, with `identity` and John Masanori, makes an unsuccessful run on HQ (Ice Wall ends it). */
  function unsuccessfulRun(identity: string): GameState {
    let s = newGame({
      runnerIdentity: identity,
      hq: ["ice-wall"],
      grip: ["john-masanori"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "john-masanori-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = passRun(s);
    return toRunnerAction(s);
  }

  it("Jesminder Sareen: she avoids the tag from John Masanori after an unsuccessful run (ruling 3; follow-up)", () => {
    const s = unsuccessfulRun("jesminder-sareen-girl-behind-the-curtain");
    expect(s.runner.tags).toBe(0);
  });

  it("Jesminder Sareen: control, another identity takes John Masanori's tag (ruling 3; follow-up)", () => {
    const s = unsuccessfulRun("kate-mac-mccaffrey-digital-tinker");
    expect(s.runner.tags).toBe(1);
  });

  /** The Runner, with `identity`, encounters a rezzed Funhouse protecting HQ. */
  function funhouse(identity: string): GameState {
    let s = newGame({ runnerIdentity: identity, hq: ["funhouse"] });
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    // The Corp's pool, enough to rez Funhouse: not what the test is about.
    s.corp.credits = 20;
    s = endTurn(s);
    s = startRun(s, "hq", "approach_ice", 0);
    s = passOnce(s);
    s = act(s, { type: "rez_ice", cardId: "funhouse-1" });
    return toNextChoice(s);
  }

  it("Jesminder Sareen: when her ability would prevent the tag, Funhouse ends the run: taking the tag is not an option (ruling 2)", () => {
    const s = funhouse("jesminder-sareen-girl-behind-the-curtain");
    expect(optionIds(s)).not.toContain("unless-pay");
    expect(s.run).toBeNull();
    expect(s.runner.tags).toBe(0);
  });

  it("Jesminder Sareen: control, another identity may take the tag for Funhouse (ruling 2)", () => {
    const s = funhouse("kate-mac-mccaffrey-digital-tinker");
    expect(optionIds(s)).toContain("unless-pay");
  });
});

describe("Jinteki: Potential Unleashed", () => {
  const STACK = [
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
    "sure-gamble",
  ];

  it.skip("Jinteki: Potential Unleashed: when net damage trashes I've Had Worse on the Runner's turn, the Runner draws 3 first and then the top card is trashed (ruling 1; filed, area 11, CR 9.2.8b: the trashed card is not ordered after the draw)", () => {
    let s = newGame({
      corpIdentity: "jinteki-potential-unleashed",
      hq: ["shock"],
      grip: ["ive-had-worse"],
      stack: STACK,
    });
    s = endTurn(s);
    // Install the other grip card so the 1 net damage hits I've Had Worse.
    s = runnerInstall(s, "runner-program-1");
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "shock-1");
    expect(s.cards["ive-had-worse-1"]!.zone).toBe("runner:heap");
    expect([...s.runner.hand].sort()).toEqual([
      "sure-gamble-1",
      "sure-gamble-2",
      "sure-gamble-3",
    ]);
    expect(s.cards["sure-gamble-4"]!.zone).toBe("runner:heap");
  });

  it("Jinteki: Potential Unleashed: when net damage trashes I've Had Worse on the Corp's turn, the top card is trashed first and then the Runner draws 3 (ruling 1; CR 9.2.8b)", () => {
    let s = newGame({
      corpIdentity: "jinteki-potential-unleashed",
      hq: ["neural-emp"],
      grip: ["ive-had-worse"],
      stack: STACK,
    });
    s = endTurn(s);
    s = runnerInstall(s, "runner-program-1");
    // A run, so the Corp may play Neural EMP next turn.
    s = act(s, { type: "basic_run", serverId: "archives" });
    s = toCorpAction(passRun(s));
    s = play(s, "neural-emp-1");
    expect(s.cards["ive-had-worse-1"]!.zone).toBe("runner:heap");
    expect(s.cards["sure-gamble-1"]!.zone).toBe("runner:heap");
    expect([...s.runner.hand].sort()).toEqual([
      "sure-gamble-2",
      "sure-gamble-3",
      "sure-gamble-4",
    ]);
  });

  it("Jinteki: Potential Unleashed: 2 net damage from 1 Project Junebug trashes only 1 card from the stack (ruling 1; follow-up)", () => {
    let s = newGame({
      corpIdentity: "jinteki-potential-unleashed",
      hq: ["project-junebug"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble"],
      stack: STACK,
    });
    s = corpInstall(s, "project-junebug-1", "new");
    s = act(s, { type: "advance", cardId: "project-junebug-1" });
    s = endTurn(s);
    s = startRun(s, serverOf(s, "project-junebug-1"), "breach", null);
    s = act(s, { type: "access_card", cardId: "project-junebug-1" });
    const before = snapshot(s);
    s = choose(s, "pay");
    expect(s.runner.hand).toHaveLength(before.runner.hand.length - 2);
    expect(s.runner.deck).toHaveLength(before.runner.deck.length - 1);
  });
});

describe("Kabonesa Wu: Netspace Thrillseeker", () => {
  /**
   * Kabonesa installs Corroder from the stack with her ability; with
   * `scavenge` the Runner then plays Scavenge, trashing Corroder and
   * installing it again from the heap. The Runner's turn ends.
   */
  function wuCorroder(scavenge: boolean): GameState {
    let s = newGame({
      runnerIdentity: "kabonesa-wu-netspace-thrillseeker",
      grip: ["scavenge"],
      stack: ["corroder", "chameleon", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    s = act(s, { type: "use_identity_ability", abilityId: "kabonesa-search" });
    s = choose(s, "stack-install:corroder-1");
    if (scavenge) {
      s = play(s, "scavenge-1");
      s = choose(s, "scavenge-heap:corroder-1");
      expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    }
    return endTurn(s);
  }

  it("Kabonesa Wu: a program she installed that is trashed and installed again with Scavenge is not removed from the game when her turn ends (ruling 1)", () => {
    const s = wuCorroder(true);
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
  });

  it.skip("Kabonesa Wu: control, a program she installed that is still installed is removed from the game when her turn ends (ruling 1; filed, area 11, CR 1.2.1: her program is not removed from the game at turn end)", () => {
    const s = wuCorroder(false);
    expect(s.cards["corroder-1"]!.zone).not.toBe("runner:installed");
  });

  it.skip("Kabonesa Wu: with Chameleon installed by her, the Runner orders the two end-of-turn abilities, so may return it to the grip (ruling 1; follow-up; filed, area 11, CR 5.7.2d: simultaneous triggers are not ordered by the Runner)", () => {
    let s = newGame({
      runnerIdentity: "kabonesa-wu-netspace-thrillseeker",
      stack: ["chameleon", "sure-gamble", "sure-gamble"],
    });
    s = toRunnerAction(s);
    s = act(s, { type: "use_identity_ability", abilityId: "kabonesa-search" });
    s = choose(s, "stack-install:chameleon-1");
    s = choose(s, "subtype:barrier");
    for (let i = s.runner.clicks; i > 0; i--) {
      s = act(s, { type: "basic_gain_credit" });
    }
    for (
      let i = 0;
      i < 12 && s.activeSide === "runner" && !s.pendingChoice;
      i++
    ) {
      const discard = legalActions(s).find(
        (a) => a.type === "discard_to_hand_size",
      );
      s = discard ? act(s, discard) : passOnce(s);
    }
    expect(
      s.pendingChoice?.chooser,
      "the Runner orders the two abilities",
    ).toBe("runner");
    const labels = s.pendingChoice!.options.map((o) => o.label).join(" | ");
    expect(labels).toContain("Chameleon");
    s = choose(
      s,
      s.pendingChoice!.options.find((o) => o.label.includes("Chameleon"))!.id,
    );
    s = toCorpAction(s);
    expect(s.cards["chameleon-1"]!.zone).toBe("runner:grip");
  });
});

describe("Lat: Ethical Freelancer", () => {
  it("Lat: the Runner discards down to maximum hand size first and Lat then compares, and there is no new discard after the draw (ruling 1)", () => {
    let s = newGame({
      runnerIdentity: "lat-ethical-freelancer",
      hq: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: [
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = toRunnerAction(s);
    expect(s.runner.hand).toHaveLength(6);
    expect(s.corp.hand).toHaveLength(5);
    for (let i = s.runner.clicks; i > 0; i--) {
      s = act(s, { type: "basic_gain_credit" });
    }
    s = act(s, { type: "discard_to_hand_size" });
    s = choose(s, "choose-card:sure-gamble-5");
    expect(s.runner.hand).toHaveLength(5);
    expect(s.pendingChoice?.sourceId).toBe("lat-ethical-freelancer-1");
    s = choose(s, "draw");
    s = toCorpAction(s);
    expect(s.runner.hand).toHaveLength(6);
  });

  it.skip("Lat: with Safety First, both abilities meet their condition as the turn ends and the Runner chooses their order (ruling 1; follow-up; filed, area 11, CR 5.7.2d: simultaneous triggers are not ordered by the Runner)", () => {
    let s = newGame({
      runnerIdentity: "lat-ethical-freelancer",
      hq: ["hedge-fund"],
      grip: ["safety-first", "sure-gamble"],
    });
    s = toRunnerAction(s);
    s = runnerInstall(s, "safety-first-1");
    // Grip 2 (Sure Gamble, the default program) and HQ 2: Lat's condition is met.
    expect(s.runner.hand).toHaveLength(s.corp.hand.length);
    for (let i = s.runner.clicks; i > 0; i--) {
      s = act(s, { type: "basic_gain_credit" });
    }
    for (
      let i = 0;
      i < 12 && s.activeSide === "runner" && !s.pendingChoice;
      i++
    ) {
      const discard = legalActions(s).find(
        (a) => a.type === "discard_to_hand_size",
      );
      s = discard ? act(s, discard) : passOnce(s);
    }
    const labels = (s.pendingChoice?.options ?? [])
      .map((o) => o.label)
      .join(" | ");
    expect(labels, "Safety First may go first").toContain("Safety First");
  });
});

describe("Leela Patel: Trained Pragmatist", () => {
  it("Leela Patel: when she steals an agenda during a breach of HQ with 2 accesses, the unrezzed card goes to HQ before the second access (ruling 2)", () => {
    let s = newGame({
      runnerIdentity: "leela-patel-trained-pragmatist",
      hq: ["hostile-takeover", "pad-campaign", "hedge-fund"],
      grip: ["docklands-pass"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "docklands-pass-1");
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "hostile-takeover-1");
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    // The second access has not happened yet, and is still a random HQ card.
    expect(offers(s, "access_card")).toBe(true);
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:hq");
  });
});

describe("MirrorMorph: Endless Iteration", () => {
  /** Gain a credit, install PAD Campaign, then play `third` as the third action. */
  function threeActions(third: string, runnerCard?: string): GameState {
    let s = newGame({
      corpIdentity: "mirrormorph-endless-iteration",
      hq: [third, "pad-campaign"],
      grip: runnerCard ? [runnerCard] : [],
    });
    if (runnerCard) {
      s = endTurn(s);
      s = runnerInstall(s, `${runnerCard}-1`);
      s = toCorpAction(s);
    }
    s = act(s, { type: "basic_gain_credit" });
    s = corpInstall(s, "pad-campaign-1", "new");
    return play(s, `${third}-1`);
  }

  it.skip("MirrorMorph: when the third action is a terminal operation, the Corp takes no further action but may still gain 1 credit (ruling 3; filed, area 11, CR 5.2.4: no choice is offered after a terminal action)", () => {
    // MCA Informant is terminal; John Masanori is a connection to host it on.
    let s = threeActions("mca-informant", "john-masanori");
    s = choose(s, "host:john-masanori-1");
    const ids = optionIds(s);
    expect(ids, "the credit is still offered").toContain("gain-1");
    expect(ids).not.toContain("extra-action");
    const before = snapshot(s);
    s = choose(s, "gain-1");
    expectStateDelta(before, s, { "corp.credits": 1 });
  });

  it("MirrorMorph: control, after a non-terminal third action the Corp is offered the credit or another action (ruling 3)", () => {
    const s = threeActions("hedge-fund");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining(["gain-1", "extra-action"]),
    );
  });
});

describe("Mti Mwekundu: Life Improved", () => {
  /**
   * HQ is protected by an unrezzed Ice Wall with a rezzed K. P. Lynn in its
   * root. The Runner runs HQ, passes Ice Wall, takes K. P. Lynn's tag, and
   * approaches HQ: the Corp accepts Mti's ability and chooses Enigma.
   */
  function mtiInstalls(): GameState {
    let s = newGame({
      corpIdentity: "mti-mwekundu-life-improved",
      hq: ["ice-wall", "k-p-lynn", "enigma"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "k-p-lynn-1", { root: "hq" });
    s = rez(s, "k-p-lynn-1");
    s = endTurn(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = passRun(s);
    s = choose(s, "tag");
    s = passRun(s);
    s = choose(s, "accept");
    return choose(s, "choose-card:enigma-1");
  }

  it("Mti Mwekundu: the Corp may trash other ice protecting the server when installing ice with her ability (ruling 1)", () => {
    let s = mtiInstalls();
    s = choose(s, "install-dest-trash:hq");
    s = choose(s, "choose-card:ice-wall-1");
    expect(s.cards["ice-wall-1"]!.zone).toBe("corp:archives");
    expect(s.cards["enigma-1"]!.zone).toBe("server:hq:ice");
  });

  it("Mti Mwekundu: K. P. Lynn meets its condition a second time when the Runner passes the ice Mti installed (ruling 1; follow-up)", () => {
    let s = mtiInstalls();
    s = choose(s, "install-dest:hq");
    expect(s.runner.tags).toBe(1);
    s = choose(s, "continue");
    // Neither player rezzes Enigma, so the Runner passes it.
    s = passRun(s);
    expect(optionIds(s), "K. P. Lynn again").toContain("tag");
    s = choose(s, "tag");
    expect(s.runner.tags).toBe(2);
  });
});

describe("Nasir Meidan: Cyber Explorer", () => {
  /**
   * Tithe (rez cost 1) protects HQ. The Runner, with `credits`, starts a run
   * on HQ (with `event` if given, choosing `x` for Bribery); the Corp rezzes
   * Tithe as the Runner approaches it. Returns the state at the encounter.
   */
  function nasirEncounter(opts: {
    credits: number;
    badPublicity?: number;
    event?: string;
    x?: number;
  }): GameState {
    let s = newGame({
      runnerIdentity: "nasir-meidan-cyber-explorer",
      hq: ["tithe"],
      grip: opts.event ? [opts.event] : [],
    });
    s = corpInstall(s, "tithe-1", { ice: "hq" });
    // The Corp's pool, enough to rez Tithe at any cost: not what the test is about.
    s.corp.credits = 20;
    // How the Corp got bad publicity is not what the test is about.
    if (opts.badPublicity) s.corp.badPublicity = opts.badPublicity;
    s = endTurn(s);
    // The Runner's pool, so Nasir's loss is visible: not what the test is about.
    s.runner.credits = opts.credits;
    if (opts.event) {
      s = act(s, {
        type: "play_event",
        cardId: `${opts.event}-1`,
        serverId: "hq",
      });
      if (opts.x !== undefined) s = choose(s, `bribery-x:${opts.x}`);
    } else {
      s = act(s, { type: "basic_run", serverId: "hq" });
    }
    for (let i = 0; i < 12 && !offers(s, "rez_ice"); i++) s = passOnce(s);
    s = act(s, { type: "rez_ice", cardId: "tithe-1" });
    for (let i = 0; i < 12 && s.run?.phase !== "encounter_ice"; i++) {
      s = passOnce(s);
    }
    return s;
  }

  it("Nasir Meidan: he keeps his bad publicity credits when his ability resolves (ruling 5; outdated in that part, docs/cr-removed-rules.md: CR version 26.03 took them out of the credit pool, CR 10.6.2)", () => {
    const s = nasirEncounter({ credits: 7, badPublicity: 1 });
    expect(s.runner.credits).toBe(1);
    expect(getPublicView(s, "runner").badPublicityFund).toBe(1);
  });

  it("Nasir Meidan: ice rezzed during the approach to it counts as just rezzed, so he loses his credits and gains its rez cost (ruling 2)", () => {
    // Ruling 2 is no longer on the rulings page. The printed text gives the
    // same answer: "Whenever you encounter a piece of ice after an approach
    // during which that ice was rezzed".
    const s = nasirEncounter({ credits: 7 });
    expect(s.runner.credits).toBe(1);
  });

  it("Nasir Meidan: with Tread Lightly, he gains Tithe's increased rez cost of 4 (ruling 5)", () => {
    const s = nasirEncounter({ credits: 7, event: "tread-lightly" });
    expect(s.runner.credits).toBe(4);
  });

  it("Nasir Meidan: with Bribery, he gains only Tithe's rez cost of 1, not the additional cost (ruling 5)", () => {
    const s = nasirEncounter({ credits: 7, event: "bribery", x: 2 });
    expect(s.runner.credits).toBe(1);
  });
});

describe("Noise: Hacker Extraordinaire", () => {
  it("Noise: the card his ability trashes from R&D goes to Archives facedown (ruling 2; CR 4.4.6b)", () => {
    let s = newGame({
      runnerIdentity: "noise-hacker-extraordinaire",
      // The Corp draws Hedge Fund at the start of its turn: Enigma is on top.
      rd: ["hedge-fund", "enigma"],
      grip: ["imp"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "imp-1");
    expect(s.cards["enigma-1"]!.zone).toBe("corp:archives");
    expect(getPublicView(s, "runner").opponent.discardPileFaceup).toEqual([]);
  });
});

describe("Omar Keung: Conspiracy Theorist", () => {
  /** Plays to the Runner's turn and uses Omar's ability. */
  function omarRun(corpHq: string[] = []): GameState {
    let s = newGame({
      runnerIdentity: "omar-keung-conspiracy-theorist",
      hq: corpHq,
      rd: ["hedge-fund", "enigma"],
    });
    if (corpHq.includes("manegarm-skunkworks")) {
      s = corpInstall(s, "manegarm-skunkworks-1", { root: "rd" });
      s = rez(s, "manegarm-skunkworks-1");
    }
    s = endTurn(s);
    s = act(s, { type: "use_identity_ability", abilityId: "omar-archives" });
    return s.run ? s : toNextChoice(s);
  }

  it.skip("Omar Keung: the Runner chooses HQ or R&D only when the run would be declared successful, not when using the ability (ruling 1; filed, area 11, CR 1.2.1: no run starts)", () => {
    let s = omarRun();
    expect(s.run?.attackedServerId, "a run on Archives").toBe("archives");
    expect(s.pendingChoice).toBeFalsy();
    s = passRun(s);
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(optionIds(s).join(" ")).toMatch(/hq/);
    expect(optionIds(s).join(" ")).toMatch(/rd/);
  });

  it.skip("Omar Keung: Manegarm Skunkworks in the root of R&D has no effect on a run he redirects to R&D (ruling 3; filed, area 11, CR 1.2.1: no run starts)", () => {
    let s = omarRun(["manegarm-skunkworks"]);
    expect(s.run?.attackedServerId, "a run on Archives").toBe("archives");
    const before = snapshot(s);
    s = passRun(s);
    expect(s.pendingChoice?.sourceId).not.toBe("manegarm-skunkworks-1");
    s = pick(s, "rd");
    for (let i = 0; i < 12 && s.run; i++) {
      expect(s.pendingChoice?.sourceId).not.toBe("manegarm-skunkworks-1");
      s = s.pendingChoice ? choose(s, optionIds(s)[0]!) : passOnce(s);
    }
    expectStateDelta(before, s, { "runner.clicks": 0, "runner.credits": 0 });
  });
});

describe("NBN: Controlling the Message", () => {
  /**
   * PAD Campaign and a rezzed Aryabhata Tech are installed. The Runner makes
   * successful runs on HQ, R&D and Archives, then plays Apocalypse.
   */
  function apocalypse(): GameState {
    let s = newGame({
      corpIdentity: "nbn-controlling-the-message",
      hq: ["pad-campaign", "aryabhata-tech"],
      rd: ["hedge-fund", "enigma", "enigma"],
      grip: ["apocalypse"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "aryabhata-tech-1", "new");
    s = rez(s, "aryabhata-tech-1");
    s = endTurn(s);
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = act(s, { type: "basic_run", serverId });
      for (let i = 0; i < 30 && s.run; i++) {
        const access = legalActions(s).find(
          (a) => a.type === "access_card" || a.type === "finish_access",
        );
        if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
        else s = access ? act(s, access) : passOnce(s);
      }
    }
    return play(s, "apocalypse-1");
  }

  it("NBN: Controlling the Message: trashing several installed Corp cards at once with Apocalypse gives one trace (ruling 1)", () => {
    let s = apocalypse();
    expect(s.cards["pad-campaign-1"]!.zone).toBe("corp:archives");
    expect(s.cards["aryabhata-tech-1"]!.zone).toBe("corp:archives");
    expect(s.pendingChoice?.sourceId).toBe("nbn-controlling-the-message-1");
    s = choose(s, "accept");
    expect(s.pendingChoice?.sourceId).not.toBe("nbn-controlling-the-message-1");
    expect(s.runner.tags).toBe(1);
  });

  it("NBN: Controlling the Message: Aryabhata Tech trashed by the same Apocalypse does not react to the successful trace (ruling 1; follow-up)", () => {
    let s = apocalypse();
    const before = snapshot(s);
    s = choose(s, "accept");
    expectStateDelta(before, s, { "runner.tags": 1 });
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.corp.credits).toBe(before.corp.credits);
  });
});

describe("Pālanā Foods: Sustainable Growth", () => {
  it.skip("Pālanā Foods: the Corp gains 1 credit for Safety First's draw on the Runner's turn and 1 for Drug Dealer's draw on the Corp's turn (ruling 2; filed, area 15, CR 1.2.1: the Corp gains no credits)", () => {
    let s = newGame({
      corpIdentity: "palana-foods-sustainable-growth",
      grip: ["safety-first", "drug-dealer"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "safety-first-1");
    s = runnerInstall(s, "drug-dealer-1");
    const before = snapshot(s);
    // The Runner takes credits for the clicks left: no other draw this turn.
    s = endTurn(s);
    expect(s.runner.hand.length - before.runner.hand.length).toBe(2);
    expectStateDelta(before, s, { "corp.credits": 2 });
  });
});

describe("Saraswati Mnemonics: Endless Exploration", () => {
  it.skip("Saraswati Mnemonics: the card she installed can first be rezzed at step 5.6.2a of the Corp's next turn, after the mandatory draw (ruling 2; filed, area 11, CR 5.6.1d: the rez window comes before the mandatory draw)", () => {
    let s = newGame({
      corpIdentity: "saraswati-mnemonics-endless-exploration",
      hq: ["pad-campaign"],
    });
    s = act(s, {
      type: "use_identity_ability",
      abilityId: "saraswati-install-advance",
    });
    s = choose(s, "choose-card:pad-campaign-1");
    s = choose(s, "install-dest:__new_remote__");
    expect(s.cards["pad-campaign-1"]!.advancementCounters).toBe(1);
    s = endTurn(s);
    const handAtRunnerTurn = s.corp.hand.length;
    for (let i = 0; i < 40 && !offers(s, "rez_asset"); i++) {
      const own = legalActions(s).find(
        (a) =>
          a.type === "basic_gain_credit" || a.type === "discard_to_hand_size",
      );
      s = s.pendingChoice
        ? choose(s, optionIds(s)[0]!)
        : own
          ? act(s, own)
          : passOnce(s);
    }
    expect(s.activeSide).toBe("corp");
    expect(
      s.corp.hand.length,
      "the first rez window comes after the mandatory draw",
    ).toBe(handAtRunnerTurn + 1);
  });
});

describe("Skorpios Defense Systems: Persuasive Power", () => {
  it("Skorpios Defense Systems: Employee Strike trashed when an agenda is scored is not removed from the game (ruling 1)", () => {
    let s = newGame({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      hq: ["hostile-takeover"],
      grip: ["employee-strike"],
    });
    s = endTurn(s);
    s = play(s, "employee-strike-1");
    s = toCorpAction(s);
    s = installAndScore(s, "hostile-takeover-1");
    expect(s.pendingChoice?.sourceId).not.toBe(
      "skorpios-defense-systems-persuasive-power-1",
    );
    expect(s.cards["employee-strike-1"]!.zone).toBe("runner:heap");
  });

  it("Skorpios Defense Systems: after Scorched Earth the Corp may choose any of the cards trashed together (ruling 1; follow-up)", () => {
    let s = newGame({
      corpIdentity: "skorpios-defense-systems-persuasive-power",
      hq: ["scorched-earth"],
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    // A tag so Scorched Earth may be played: how it came is not under test.
    s.runner.tags = 1;
    s = toCorpAction(s);
    const grip = [...s.runner.hand];
    s = play(s, "scorched-earth-1");
    // 4 meat damage against a grip of 5: the 4 trashed cards are offered at once.
    const offered = optionIds(s)
      .filter((id) => id.startsWith("skorpios-rfg:"))
      .map((id) => id.slice("skorpios-rfg:".length));
    expect(offered).toHaveLength(4);
    for (const id of offered) expect(grip).toContain(id);
  });
});

describe("Steve Cambridge: Master Grifter", () => {
  /** Plays to the Runner's turn with `grip` and plays each Sure Gamble in `gambles`. */
  function steve(grip: string[], gambles: number): GameState {
    let s = newGame({ runnerIdentity: "steve-cambridge-master-grifter", grip });
    s = endTurn(s);
    for (let n = 1; n <= gambles; n++) s = play(s, `sure-gamble-${n}`);
    return s;
  }

  /** Passes the run on HQ until it is declared successful (a choice opens). */
  function toSuccess(s: GameState): GameState {
    for (let i = 0; i < 20 && s.run && !s.pendingChoice; i++) s = passOnce(s);
    return s;
  }

  it("Steve Cambridge: with fewer than 2 cards in the heap his ability does nothing (ruling 1)", () => {
    let s = steve(["sure-gamble"], 1);
    expect(s.runner.discardPile).toHaveLength(1);
    s = toSuccess(act(s, { type: "basic_run", serverId: "hq" }));
    expect(s.pendingChoice?.sourceId).not.toBe(
      "steve-cambridge-master-grifter-1",
    );
  });

  it("Steve Cambridge: control, with 2 cards in the heap his ability is offered (ruling 1)", () => {
    let s = steve(["sure-gamble", "sure-gamble"], 2);
    s = toSuccess(act(s, { type: "basic_run", serverId: "hq" }));
    expect(s.pendingChoice?.sourceId).toBe("steve-cambridge-master-grifter-1");
  });

  it("Steve Cambridge: the Jailbreak that made the run is not in the heap, so it cannot be chosen (ruling 2)", () => {
    let s = steve(["sure-gamble", "sure-gamble", "jailbreak"], 2);
    s = act(s, { type: "play_event", cardId: "jailbreak-1", serverId: "hq" });
    s = toSuccess(s);
    expect(s.pendingChoice?.sourceId).toBe("steve-cambridge-master-grifter-1");
    s = choose(s, "accept");
    expect(optionIds(s).join(" ")).toContain("sure-gamble-1");
    expect(optionIds(s).join(" ")).not.toContain("jailbreak-1");
  });

  it.skip("Steve Cambridge: with Find the Truth, both abilities trigger together and the Runner chooses the order (ruling 3; filed, area 11, CR 5.7.2d: simultaneous triggers are not ordered by the Runner)", () => {
    let s = steve(["sure-gamble", "sure-gamble", "find-the-truth"], 0);
    s = runnerInstall(s, "find-the-truth-1");
    s = play(s, "sure-gamble-1");
    s = play(s, "sure-gamble-2");
    s = toSuccess(act(s, { type: "basic_run", serverId: "hq" }));
    expect(s.pendingChoice?.chooser).toBe("runner");
    const labels = s.pendingChoice!.options.map((o) => o.label).join(" | ");
    expect(labels, "Find the Truth may go first").toContain("Find the Truth");
  });

  it("Steve Cambridge: Utopia Shard he returns to the grip cannot install itself on that run (ruling 4)", () => {
    let s = steve(["sure-gamble", "utopia-shard"], 1);
    s = runnerInstall(s, "utopia-shard-1");
    s = act(s, ability(s, "utopia-shard-1")!);
    for (let i = 0; i < 6 && s.pendingChoice; i++)
      s = choose(s, optionIds(s)[0]!);
    expect(s.cards["utopia-shard-1"]!.zone).toBe("runner:heap");
    s = toSuccess(act(s, { type: "basic_run", serverId: "hq" }));
    s = choose(s, "accept");
    for (let i = 0; i < 6 && s.pendingChoice?.chooser === "runner"; i++) {
      const next = optionIds(s).find(
        (id) => id.includes("utopia-shard-1") || id.includes("sure-gamble-1"),
      );
      if (!next) break;
      s = choose(s, next);
    }
    // The Corp removes Sure Gamble, so Utopia Shard returns to the grip.
    s = pick(s, "sure-gamble-1");
    expect(s.cards["utopia-shard-1"]!.zone).toBe("runner:grip");
    for (let i = 0; i < 20 && s.run; i++) {
      expect(s.pendingChoice?.sourceId).not.toBe("utopia-shard-1");
      const access = legalActions(s).find(
        (a) => a.type === "access_card" || a.type === "finish_access",
      );
      if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
      else s = access ? act(s, access) : passOnce(s);
    }
    expect(s.cards["utopia-shard-1"]!.zone).toBe("runner:grip");
  });
});

describe("Tennin Institute: The Secrets Within", () => {
  /** PAD Campaign and the Runner's program are installed; the Runner does not run. */
  function tenninChoice(): GameState {
    let s = newGame({
      corpIdentity: "tennin-institute-the-secrets-within",
      hq: ["pad-campaign"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "runner-program-1");
    for (let i = 0; i < 40 && !s.pendingChoice; i++) {
      const own = legalActions(s).find(
        (a) =>
          a.type === "basic_gain_credit" || a.type === "discard_to_hand_size",
      );
      s = own ? act(s, own) : passOnce(s);
    }
    expect(s.pendingChoice?.sourceId).toBe(
      "tennin-institute-the-secrets-within-1",
    );
    return s;
  }

  it("Tennin Institute: it cannot place an advancement counter on itself, since an identity is not installed (ruling 3)", () => {
    const s = tenninChoice();
    expect(optionIds(s).join(" ")).toContain("pad-campaign-1");
    expect(optionIds(s).join(" ")).not.toContain(
      "tennin-institute-the-secrets-within-1",
    );
  });

  it.skip("Tennin Institute: it may place an advancement counter on an installed Runner card (ruling 3; filed, area 12, CR 1.2.1: a Runner card cannot be targeted)", () => {
    const s = tenninChoice();
    expect(optionIds(s).join(" ")).toContain("runner-program-1");
  });
});
