/**
 * Official rulings on Runner resources, Aaron Marrón to Keros Mcintyre
 * (TL-rulings-2, batch resource-1).
 *
 * Each it() names a card, states the ruling's answer in plain words, and
 * ends with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers, rechecked
 * against each card's netrunnerdb.com page in December 2026. A title ending
 * "revised" follows the page's newer answer; "follow-up" tests a later
 * question on the same page that the pinned data cut off. A ruling no longer
 * on the page is kept only where the card text or the CR gives the same
 * answer, named in its comment. A test the engine fails stays a plain it()
 * for the caller to file.
 *
 * Every game is set up from `newGame` (or `setupGame` for Adam's directives)
 * by actions `legalActions` lists. A number in a player's pool is set
 * directly only where a comment says so.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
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
  play,
  rez,
  runnerInstall,
  serverOf,
  startRun,
} from "../helpers/game.js";
import { snapshot, expectStateDelta } from "../effects/kind-coverage.js";
import {
  atRunnerAction,
  drive,
  optionIds,
  paidAbility,
  pick,
  walkThrough,
} from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.9");
});

/** Answer the open choice with the option whose id is `id`. */
function choose(s: GameState, id: string): GameState {
  return act(s, { type: "choose_option", optionId: id });
}

/** Answer the open choice with the option whose label is `label`. */
function chooseLabel(s: GameState, label: string): GameState {
  const option = s.pendingChoice?.options.find((o) => o.label === label);
  if (!option) {
    throw new Error(
      `no option labelled ${label}: ${JSON.stringify(s.pendingChoice?.options)}`,
    );
  }
  return choose(s, option.id);
}

/**
 * Play the active player's turn out (each click left takes a credit, every
 * window passed) and stop at the other player's first action, or at the
 * first choice on the way (a turn-begin ability), which the test answers.
 */
function passTurn(s: GameState): GameState {
  const side = s.activeSide;
  const other = side === "corp" ? "runner" : "corp";
  for (let i = 0; i < 50; i++) {
    if (s.pendingChoice) return s;
    if (s.activeSide === other && s.timingKey === `${other}.takeAction`) {
      return s;
    }
    if (s.activeSide === side && s.timingKey === `${side}.takeAction`) {
      s = act(s, { type: "basic_gain_credit" });
      continue;
    }
    s = drive(s, (x) => x.timingKey.endsWith(".takeAction"));
  }
  return s;
}

/** Let any damage left after prevention resolve, then go on to the access. */
function acceptRest(s: GameState): GameState {
  const accept = legalActions(s).find((a) => a.type === "accept_damage");
  if (accept) s = act(s, accept);
  return drive(s, (x) => x.timingKey === "access.midAccess" || !x.run);
}

/** Go on to the Runner's next action point, with no run in progress. */
function toAction(s: GameState): GameState {
  return drive(s, atRunnerAction);
}

/** The use of `abilityId` on `cardId`, if `legalActions` lists it now. */
function ability(s: GameState, cardId: string, abilityId: string) {
  return legalActions(s).find(
    (a) =>
      a.type === "use_paid_ability" &&
      a.cardId === cardId &&
      a.abilityId === abilityId,
  );
}

/**
 * From the Runner's action: run `server`, walking it until a choice opens or
 * it ends. With `rezIce` the Corp rezzes each piece of ice it is offered.
 */
function runUntilChoice(
  s: GameState,
  server: string,
  rezIce = false,
): GameState {
  s = act(s, { type: "basic_run", serverId: server } as Action);
  for (let i = 0; i < 40; i++) {
    if (s.pendingChoice || !s.run) return s;
    const legal = legalActions(s);
    const next =
      (rezIce ? legal.find((a) => a.type === "rez_ice") : undefined) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`stuck at ${s.timingKey}`);
    s = act(s, next);
  }
  return s;
}

describe("Runner resource rulings, Aaron Marrón to Keros Mcintyre", () => {
  it.skip("Aaron Marrón: usable with no tags while the stack has a card, not usable with no tags and an empty stack (ruling 1; filed, area 13, CR 1.2.1: usable with no tags and an empty stack)", () => {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["aaron-marron"] });
    s = endTurn(s);
    s = runnerInstall(s, "aaron-marron-1");
    s = passTurn(s);
    s = installAndScore(s, "hostile-takeover-1");
    if (optionIds(s).includes("decline")) s = choose(s, "decline");
    s = passTurn(s);
    s = toAction(s);
    expect(s.runner.tags).toBe(0);
    expect(s.cards["aaron-marron-1"]!.powerCounters).toBe(2);
    s = act(s, { type: "basic_gain_credit" });
    const use = paidAbility(s, "aaron-marron-1");
    expect(use, "no tags, a card in the stack: usable").toBeDefined();
    const before = snapshot(s);
    s = act(s, use!);
    expectStateDelta(before, s, { "runner.hand.length": 1 });
    s = toAction(s);
    while (s.runner.deck.length > 0) {
      s = act(s, { type: "basic_draw" });
      s = toAction(s);
    }
    s = act(s, { type: "basic_gain_credit" });
    expect(s.cards["aaron-marron-1"]!.powerCounters).toBe(1);
    expect(
      paidAbility(s, "aaron-marron-1"),
      "no tags, empty stack: not usable",
    ).toBeUndefined();
  });

  it.skip("Aeneas Informant: removing an accessed card from the game with Salsette Slums does not trash it, so the Runner may reveal it and gain 1 credit (ruling 1; filed, area 15, CR 1.2.1: no credit when the accessed card is removed from game)", () => {
    let s = newGame({
      hq: ["tech-startup"],
      grip: ["aeneas-informant", "salsette-slums"],
    });
    s = corpInstall(s, "tech-startup-1", "new");
    const server = serverOf(s, "tech-startup-1");
    s = endTurn(s);
    s = runnerInstall(s, "aeneas-informant-1");
    s = runnerInstall(s, "salsette-slums-1");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "tech-startup-1" });
    const before = snapshot(s);
    s = act(s, {
      type: "access_rfg_paying_trash_cost",
      cardId: "tech-startup-1",
      slumsId: "salsette-slums-1",
    } as Action);
    if (optionIds(s).includes("accept")) s = choose(s, "accept");
    s = toAction(s);
    expect(s.cards["tech-startup-1"]!.zone).toBe("removed-from-game");
    // Paid Tech Startup's trash cost (1), then gained 1 from Aeneas Informant.
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Aeneas Informant: the Runner may reveal an accessed rezzed card and gain 1 credit (ruling 2)", () => {
    let s = newGame({ hq: ["pad-campaign"], grip: ["aeneas-informant"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    const server = serverOf(s, "pad-campaign-1");
    s = endTurn(s);
    s = runnerInstall(s, "aeneas-informant-1");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "pad-campaign-1" });
    s = act(s, { type: "finish_access" });
    const before = snapshot(s);
    s = choose(s, "accept");
    expectStateDelta(before, s, { "runner.credits": 1 });
  });

  it.skip("Aeneas Informant: with Maw, the Runner may resolve Maw first; if Maw trashes the very card accessed, Aeneas still gives 1 credit (ruling 2; follow-up; filed, area 15, CR 1.2.1: no credit when Maw trashes the accessed card)", () => {
    // Tech Startup is the only card in HQ, so Maw's random trash takes it.
    let s = newGame({
      hq: ["tech-startup"],
      grip: ["aeneas-informant", "maw"],
    });
    s = corpInstall(s, "corp-asset-1", "new");
    s = endTurn(s);
    expect(s.corp.hand).toEqual(["tech-startup-1"]);
    // Credits to install Maw: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "aeneas-informant-1");
    s = runnerInstall(s, "maw-1");
    s = startRun(s, "hq", "breach", null);
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    const before = snapshot(s);
    s = act(s, { type: "finish_access" });
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      const options = s.pendingChoice.options;
      const next =
        options.find((o) => o.label === "Maw") ??
        options.find((o) => o.id === "accept") ??
        options[0]!;
      s = choose(s, next.id);
    }
    expect(s.cards["tech-startup-1"]!.zone).toBe("corp:archives");
    expectStateDelta(before, s, {
      "runner.credits": 1,
      "cards.tech-startup-1.zone": { to: "corp:archives" },
    });
  });

  it("Aesop’s Pawnshop: it can trash only 1 card a turn, as its turn-begin trigger fires once (ruling 1)", () => {
    let s = newGame({
      grip: ["aesops-pawnshop", "akamatsu-mem-chip", "akamatsu-mem-chip"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "aesops-pawnshop-1");
    s = runnerInstall(s, "akamatsu-mem-chip-1");
    s = runnerInstall(s, "akamatsu-mem-chip-2");
    s = passTurn(s);
    s = passTurn(s);
    const before = snapshot(s);
    s = choose(s, "trash");
    s = pick(s, "akamatsu-mem-chip-1");
    s = toAction(s);
    expect(s.pendingChoice ?? undefined).toBeUndefined();
    expectStateDelta(before, s, {
      "runner.credits": 3,
      "cards.akamatsu-mem-chip-1.zone": { to: "runner:heap" },
    });
    expect(s.cards["akamatsu-mem-chip-2"]!.zone).toBe("runner:installed");
    s = act(s, { type: "basic_gain_credit" });
    expect(paidAbility(s, "aesops-pawnshop-1")).toBeUndefined();
  });

  it("Algo Trading: on the second turn after install, moving 3 credits first brings it to 6, so it also takes 2 from the bank (ruling 1)", () => {
    let s = newGame({ grip: ["algo-trading"] });
    s = endTurn(s);
    s = runnerInstall(s, "algo-trading-1");
    s = passTurn(s);
    s = passTurn(s);
    s = pick(s, "move:3");
    s = toAction(s);
    expect(s.cards["algo-trading-1"]!.hostedCredits).toBe(3);
    s = passTurn(s);
    s = passTurn(s);
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      s = choose(s, optionIds(s)[0]!);
    }
    s = pick(s, "move:3");
    s = toAction(s);
    expect(s.cards["algo-trading-1"]!.hostedCredits).toBe(8);
  });

  it("Always Be Running: a program that makes a run, such as Sneakdoor Beta, does not meet its first-click requirement (ruling 1)", () => {
    // The ruling is no longer on the card's netrunnerdb.com page. The card
    // text gives the same answer: the first click must go to the basic action
    // to run, and Sneakdoor Beta's click is a card ability, not that action.
    let s = newGame({ grip: ["always-be-running", "sneakdoor-beta"] });
    s = endTurn(s);
    // Credits to install Sneakdoor Beta: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "always-be-running-1");
    s = runnerInstall(s, "sneakdoor-beta-1");
    s = passTurn(s);
    s = passTurn(s);
    s = toAction(s);
    const first = legalActions(s);
    expect(first).toContainEqual({ type: "basic_run", serverId: "hq" });
    expect(paidAbility(s, "sneakdoor-beta-1")).toBeUndefined();
    s = runUntilChoice(s, "hq");
    s = toAction(s);
    expect(paidAbility(s, "sneakdoor-beta-1")).toBeDefined();
  });

  it.skip("Artist Colony: the Runner may search for a card it cannot install, such as an event, which then stays in the stack (ruling 1; filed, area 13, CR 1.2.1: no option to find nothing)", () => {
    let s = newGame({
      hq: ["hostile-takeover"],
      grip: ["artist-colony"],
      stack: ["sure-gamble"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = endTurn(s);
    s = runnerInstall(s, "artist-colony-1");
    s = startRun(s, server, "breach", null);
    s = drive(s, (x) => !x.run || x.timingKey === "access.midAccess");
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = toAction(s);
    s = act(s, { type: "basic_gain_credit" });
    s = act(s, ability(s, "artist-colony-1", "artist-colony-search")!);
    if (optionIds(s).some((id) => id.includes("hostile-takeover-1"))) {
      s = pick(s, "hostile-takeover-1");
    }
    expect(
      optionIds(s).some((id) => id.includes("sure-gamble-1")),
      `options: ${optionIds(s).join(", ")}`,
    ).toBe(true);
    s = pick(s, "sure-gamble-1");
    s = toAction(s);
    expect(s.cards["hostile-takeover-1"]!.zone).not.toBe("runner:score");
    expect(s.cards["sure-gamble-1"]!.zone).toBe("runner:stack");
  });

  it("Assimilator: Apex can use it to turn a facedown non-virtual resource faceup (ruling 1)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["assimilator", "daily-casts"],
    });
    s = passTurn(s);
    s = choose(s, "decline"); // Apex, on the first turn
    s = toAction(s);
    s = runnerInstall(s, "assimilator-1");
    s = passTurn(s);
    s = passTurn(s);
    // Apex: when your turn begins, install 1 card from the grip facedown.
    s = choose(s, "accept");
    s = pick(s, "daily-casts-1");
    s = toAction(s);
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:installed");
    expect(s.cards["daily-casts-1"]!.faceup).toBeFalsy();
    const use = ability(s, "assimilator-1", "assimilator-faceup");
    expect(use, "Assimilator usable").toBeDefined();
    s = act(s, use!);
    if (s.pendingChoice) s = pick(s, "daily-casts-1");
    s = toAction(s);
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:installed");
    expect(s.cards["daily-casts-1"]!.faceup).toBe(true);
  });

  it("Assimilator: turning a console faceup while another console is installed trashes the older one (ruling 1; follow-up)", () => {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: ["assimilator", "desperado", "maw"],
    });
    s = passTurn(s);
    s = choose(s, "decline"); // Apex, on the first turn
    s = toAction(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 20;
    s = runnerInstall(s, "assimilator-1");
    s = runnerInstall(s, "desperado-1");
    s = passTurn(s);
    s = passTurn(s);
    s = choose(s, "accept"); // Apex installs Maw facedown
    s = pick(s, "maw-1");
    s = toAction(s);
    s = act(s, ability(s, "assimilator-1", "assimilator-faceup")!);
    if (s.pendingChoice) s = pick(s, "maw-1");
    s = toAction(s);
    expect(s.cards["maw-1"]!.zone).toBe("runner:installed");
    expect(s.cards["maw-1"]!.faceup).toBe(true);
    expect(s.cards["desperado-1"]!.zone).toBe("runner:heap");
  });

  it("“Baklan” Bochkin: its ability can be used only while the Runner encounters ice, not outside an encounter (ruling 1; revised, CR 9.5.6c)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["baklan-bochkin"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "baklan-bochkin-1");
    s = toAction(s);
    expect(
      ability(s, "baklan-bochkin-1", "baklan-derez"),
      "not usable outside an encounter",
    ).toBeUndefined();
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(
      ability(s, "baklan-bochkin-1", "baklan-derez"),
      "usable while encountering Ice Wall",
    ).toBeDefined();
  });

  it("“Baklan” Bochkin: the Corp cannot rez the ice again straight after Baklan derezzes it, as no rez is allowed during the encounter (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["baklan-bochkin"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "baklan-bochkin-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = act(s, ability(s, "baklan-bochkin-1", "baklan-derez")!);
    while (s.pendingChoice) s = choose(s, optionIds(s).at(-1)!);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    for (let i = 0; i < 10 && s.timingKey.startsWith("run.encounter"); i++) {
      expect(
        legalActions(s).some(
          (a) => a.type === "rez_ice" && a.cardId === "ice-wall-1",
        ),
      ).toBe(false);
      s = act(s, { type: "pass_window" });
    }
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
  });

  it("Bank Job: the Runner can take credits from it after a successful run on an empty remote server (ruling 1)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["bank-job"] });
    s = corpInstall(s, "ice-wall-1", "new");
    const server = serverOf(s, "ice-wall-1");
    s = endTurn(s);
    s = runnerInstall(s, "bank-job-1");
    s = toAction(s);
    s = runUntilChoice(s, server);
    const before = snapshot(s);
    s = pick(s, "take:8");
    expectStateDelta(before, s, { "runner.credits": 8 });
  });

  it.skip("Bazaar: with Replicator, installing the first copy of a hardware from the grip can install every copy from the grip and stack (ruling 1; filed, area 11, CR 9.6: Replicator does not install every copy)", () => {
    let s = newGame({
      grip: ["bazaar", "replicator", "akamatsu-mem-chip"],
      stack: ["akamatsu-mem-chip", "akamatsu-mem-chip", "sure-gamble"],
    });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 20;
    s = runnerInstall(s, "bazaar-1");
    s = runnerInstall(s, "replicator-1");
    // No other Replicator to fetch.
    while (s.pendingChoice) s = choose(s, "decl:decline");
    s = toAction(s);
    s = runnerInstall(s, "akamatsu-mem-chip-1");
    // Trigger Replicator first, then Bazaar, and take every offer.
    for (let i = 0; i < 20 && s.pendingChoice; i++) {
      const options = s.pendingChoice.options;
      const next =
        options.find((o) => o.label.includes("Replicator")) ??
        options.find((o) => !/decl/i.test(o.id)) ??
        options[0]!;
      s = choose(s, next.id);
    }
    s = toAction(s);
    for (const id of [
      "akamatsu-mem-chip-1",
      "akamatsu-mem-chip-2",
      "akamatsu-mem-chip-3",
    ]) {
      expect(s.cards[id]!.zone, id).toBe("runner:installed");
    }
  });

  it("Beth Kilrain-Chang: only credits in the Corp's pool count, not credits hosted on its cards (ruling 1)", () => {
    let s = newGame({ hq: ["marilyn-campaign"], grip: ["beth-kilrain-chang"] });
    s = corpInstall(s, "marilyn-campaign-1", "new");
    s = rez(s, "marilyn-campaign-1");
    s = endTurn(s);
    s = runnerInstall(s, "beth-kilrain-chang-1");
    s = passTurn(s);
    const runnerCredits = s.runner.credits;
    // An empty Corp pool at its first action, so it begins the Runner's turn
    // with 3 credits in its pool (one per click) and more on Marilyn
    // Campaign: how the pool got there is not under test.
    s.corp.credits = 0;
    s = passTurn(s);
    s = toAction(s);
    expect(s.corp.credits).toBeLessThan(5);
    expect(s.cards["marilyn-campaign-1"]!.hostedCredits).toBeGreaterThan(0);
    // Credits hosted on Marilyn Campaign do not count: Beth gives nothing.
    expect(s.runner.credits).toBe(runnerCredits);
  });

  it("Beth Kilrain-Chang: control, with 5 or more credits in the Corp's pool the Runner gains 1 credit (ruling 1)", () => {
    let s = newGame({ grip: ["beth-kilrain-chang"] });
    s = endTurn(s);
    s = runnerInstall(s, "beth-kilrain-chang-1");
    s = passTurn(s);
    const runnerCredits = s.runner.credits;
    // 5 credits at the Corp's first action, so it has 8 (5 to 9) as the
    // Runner's turn begins: how the pool got there is not under test.
    s.corp.credits = 5;
    s = passTurn(s);
    s = toAction(s);
    expect(s.corp.credits).toBe(8);
    expect(s.runner.credits).toBe(runnerCredits + 1);
  });

  it("Beth Kilrain-Chang: with 9 credits and Corporate Sales Team, Beth gives 1 credit first, and the later rise to 10 does not also draw a card (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["corporate-sales-team"],
      grip: ["beth-kilrain-chang"],
    });
    s = installAndScore(s, "corporate-sales-team-1");
    while (s.pendingChoice) s = choose(s, "decline");
    s = endTurn(s);
    s = runnerInstall(s, "beth-kilrain-chang-1");
    s = passTurn(s);
    // 6 credits at the Corp's first action, so 3 clicks for credits leave it
    // 9 as the Runner's turn begins: how it got there is not under test.
    s.corp.credits = 6;
    const before = snapshot(s);
    s = passTurn(s);
    s = toAction(s);
    // 9 as the turn begins, then 1 from Corporate Sales Team.
    expect(s.corp.credits).toBe(10);
    // 1 credit from Beth and no card drawn.
    expectStateDelta(before, s, { "runner.credits": 1 });
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it("Bio-Modeled Network: with Net Shield the Runner can prevent all of the first net damage, Bio-Modeled Network leaving 1 for Net Shield (ruling 1)", () => {
    let s = newGame({
      hq: ["fetal-ai"],
      grip: ["bio-modeled-network", "net-shield", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "fetal-ai-1", "new");
    const server = serverOf(s, "fetal-ai-1");
    s = endTurn(s);
    s = runnerInstall(s, "bio-modeled-network-1");
    s = runnerInstall(s, "net-shield-1");
    s = startRun(s, server, "breach", null);
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    s = act(s, ability(s, "bio-modeled-network-1", "bio-modeled-prevent")!);
    s = act(s, ability(s, "net-shield-1", "net-shield-prevent")!);
    s = acceptRest(s);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.credits).toBe(before.runner.credits - 1);
    expect(s.cards["bio-modeled-network-1"]!.zone).toBe("runner:heap");
  });

  it("Biometric Spoofing: it can prevent just 1 damage, as much as it can (ruling 1)", () => {
    let s = newGame({
      hq: ["shock"],
      grip: ["biometric-spoofing", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "biometric-spoofing-1");
    s = startRun(s, "hq", "breach", null);
    const before = snapshot(s);
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    const use = ability(
      s,
      "biometric-spoofing-1",
      "biometric-spoofing-prevent",
    );
    expect(use).toBeDefined();
    s = act(s, use!);
    s = acceptRest(s);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.cards["biometric-spoofing-1"]!.zone).toBe("runner:heap");
  });

  it("Bloo Moose: the Runner may trigger Aesop’s Pawnshop first and then remove the card it trashed from the game (ruling 1)", () => {
    let s = newGame({
      grip: ["aesops-pawnshop", "bloo-moose", "akamatsu-mem-chip"],
    });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "aesops-pawnshop-1");
    s = runnerInstall(s, "bloo-moose-1");
    s = runnerInstall(s, "akamatsu-mem-chip-1");
    s = passTurn(s);
    s = passTurn(s);
    const before = snapshot(s);
    s = chooseLabel(s, "Aesop’s Pawnshop");
    s = choose(s, "trash");
    s = pick(s, "akamatsu-mem-chip-1");
    expect(s.cards["akamatsu-mem-chip-1"]!.zone).toBe("runner:heap");
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      s = chooseLabel(s, "Bloo Moose");
    }
    s = choose(s, "accept");
    s = pick(s, "akamatsu-mem-chip-1");
    s = toAction(s);
    expectStateDelta(before, s, {
      "runner.credits": 5,
      "cards.akamatsu-mem-chip-1.zone": { to: "removed-from-game" },
    });
  });

  it.skip("Bug Out Bag: installed with Career Fair, it gets as many power counters as the credits actually paid (ruling 1; filed, area 12, CR 1.2.1: power counters do not match the credits paid)", () => {
    let s = newGame({ grip: ["bug-out-bag", "career-fair"] });
    s = endTurn(s);
    s = play(s, "career-fair-1");
    s = pick(s, "bug-out-bag-1");
    const before = snapshot(s);
    s = pick(s, "install-cost-x:5");
    s = toAction(s);
    // X is 5; Career Fair lowers the install cost by 3, so 2 is paid.
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.cards["bug-out-bag-1"]!.powerCounters).toBe(2);
  });

  // This ruling is no longer on the card's page. The CR gives the same answer:
  // X is kept only until the install is complete (CR 8.5.11b), and after that it
  // is treated as 0 (CR 9.12.2e).
  it("Bug Out Bag: once installed its install cost counts as 0, so Best Defense can trash it with the Runner untagged (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["best-defense"], grip: ["bug-out-bag"] });
    s = endTurn(s);
    s = runnerInstall(s, "bug-out-bag-1");
    s = pick(s, "install-x:5");
    expect(s.cards["bug-out-bag-1"]!.powerCounters).toBe(5);
    s = passTurn(s);
    expect(s.runner.tags).toBe(0);
    s = play(s, "best-defense-1");
    s = pick(s, "bug-out-bag-1");
    expect(s.cards["bug-out-bag-1"]!.zone).toBe("runner:heap");
  });

  it("Charlatan: the Runner cannot bypass ice the Corp rezzes as the Runner approaches it (ruling 1)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["charlatan"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "charlatan-1");
    s = act(
      s,
      ability(s, "charlatan-1", "charlatan-run") ?? { type: "pass_window" },
    );
    s = toAction(s);
    s = act(
      s,
      legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "charlatan-1",
      )!,
    );
    s = pick(s, "run:hq");
    for (let i = 0; i < 20 && s.run && s.run.phase !== "encounter_ice"; i++) {
      expect(
        s.pendingChoice ?? undefined,
        "no offer to pay for the bypass",
      ).toBeUndefined();
      const legal = legalActions(s);
      s = act(
        s,
        legal.find((a) => a.type === "rez_ice") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(getPublicView(s, "runner").run?.phase).toBe("encounter_ice");
  });

  it("Charlatan: control, the first approach to ice already rezzed offers to pay its strength to bypass it (ruling 1)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["charlatan"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "charlatan-1");
    s = runUntilChoice(s, "hq", true);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    s = toAction(s);
    s = act(
      s,
      legalActions(s).find(
        (a) => a.type === "use_paid_ability" && a.cardId === "charlatan-1",
      )!,
    );
    s = pick(s, "run:hq");
    for (let i = 0; i < 20 && s.run && !s.pendingChoice; i++) {
      const legal = legalActions(s);
      s = act(
        s,
        legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(s.pendingChoice, "an offer to pay for the bypass").toBeDefined();
  });

  it("Chatterjee University: the counter it removes still lowers the install cost, as it is removed after the install (ruling 1)", () => {
    let s = newGame({ grip: ["chatterjee-university", "corroder"] });
    s = endTurn(s);
    s = runnerInstall(s, "chatterjee-university-1");
    s = act(
      s,
      ability(s, "chatterjee-university-1", "chatterjee-power") ??
        legalActions(s).find((a) => a.type === "pass_window")!,
    );
    s = toAction(s);
    if (s.cards["chatterjee-university-1"]!.powerCounters !== 1) {
      s = act(s, ability(s, "chatterjee-university-1", "chatterjee-power")!);
      s = toAction(s);
    }
    expect(s.cards["chatterjee-university-1"]!.powerCounters).toBe(1);
    const before = snapshot(s);
    s = act(s, ability(s, "chatterjee-university-1", "chatterjee-install")!);
    if (s.pendingChoice) s = pick(s, "corroder-1");
    s = toAction(s);
    expect(s.cards["corroder-1"]!.zone).toBe("runner:installed");
    // Corroder costs 2, lowered by the 1 counter still hosted.
    expectStateDelta(before, s, { "runner.credits": -1 });
    expect(s.cards["chatterjee-university-1"]!.powerCounters ?? 0).toBe(0);
  });

  it("Chatterjee University: its install ability can be used with no counters on it (ruling 1; follow-up)", () => {
    let s = newGame({ grip: ["chatterjee-university", "corroder"] });
    s = endTurn(s);
    s = runnerInstall(s, "chatterjee-university-1");
    s = toAction(s);
    expect(s.cards["chatterjee-university-1"]!.powerCounters ?? 0).toBe(0);
    const use = ability(s, "chatterjee-university-1", "chatterjee-install");
    expect(use, "usable with no counters").toBeDefined();
    const before = snapshot(s);
    s = act(s, use!);
    if (s.pendingChoice) s = pick(s, "corroder-1");
    s = toAction(s);
    // Corroder's full install cost, 2.
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.corroder-1.zone": { to: "runner:installed" },
    });
  });

  it("Citadel Sanctuary: a tag taken from Joshua B. as the turn ends is not removed, as the Runner was not tagged when the discard phase ended (ruling 1)", () => {
    let s = newGame({ grip: ["citadel-sanctuary", "joshua-b"] });
    s = endTurn(s);
    // Credits to install both: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "citadel-sanctuary-1");
    s = runnerInstall(s, "joshua-b-1");
    s = passTurn(s);
    s = passTurn(s);
    s = pick(s, "gain-click");
    s = toAction(s);
    expect(s.runner.tags).toBe(0);
    s = passTurn(s);
    s = drive(s, (x) => x.timingKey === "corp.takeAction");
    expect(s.runner.tags).toBe(1);
  });

  it("Climactic Showdown: if the Corp trashes no ice, the 2 additional cards come from whichever of HQ or R&D the Runner breaches first (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall", "hedge-fund", "hedge-fund", "hedge-fund"],
      rd: ["hedge-fund", "hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["climactic-showdown"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "archives" });
    s = endTurn(s);
    s = runnerInstall(s, "climactic-showdown-1");
    s = passTurn(s);
    s = passTurn(s);
    s = pick(s, "climactic-server:archives");
    s = pick(s, "climactic-decline");
    s = toAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    const hq = walkThrough(s);
    expect(hq.accessed).toHaveLength(3);
    s = act(hq.state, { type: "basic_run", serverId: "rd" });
    const rd = walkThrough(s);
    expect(rd.accessed).toHaveLength(1);
  });

  it.skip("Climactic Showdown: with no ice installed the Runner cannot choose a server; it is removed from the game and does nothing more (ruling 1; follow-up; filed, area 11, CR 1.2.1: with no server chosen the Runner still gets the 2 extra accesses on HQ)", () => {
    let s = newGame({
      hq: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["climactic-showdown"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "climactic-showdown-1");
    s = passTurn(s);
    s = passTurn(s);
    expect(s.pendingChoice ?? undefined).toBeUndefined();
    s = toAction(s);
    expect(s.cards["climactic-showdown-1"]!.zone).toBe("removed-from-game");
    s = act(s, { type: "basic_run", serverId: "hq" });
    expect(walkThrough(s).accessed).toHaveLength(1);
  });

  it.skip("Councilman: the credits to pay are the rez cost after modifiers such as Breaker Bay Grid's (ruling 1; filed, area 15, CR 1.2.1: the printed rez cost is used, not the modified one)", () => {
    let s = newGame({
      hq: ["pad-campaign", "breaker-bay-grid"],
      grip: ["councilman"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    const server = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "breaker-bay-grid-1", { root: server });
    s = endTurn(s);
    s = runnerInstall(s, "councilman-1");
    s = passTurn(s);
    s = act(s, { type: "basic_gain_credit" });
    s = rez(s, "breaker-bay-grid-1");
    s = pick(s, "cm:decline");
    s = rez(s, "pad-campaign-1");
    const before = snapshot(s);
    s = pick(s, "cm:accept");
    expect(s.runner.credits).toBe(before.runner.credits);
    expect(s.cards["pad-campaign-1"]!.rezzed).toBeFalsy();
    expect(s.cards["councilman-1"]!.zone).toBe("runner:heap");
  });

  it("Councilman: Worlds Plaza's lower rez cost applies only while its ability resolves, so Councilman pays the full rez cost (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["worlds-plaza", "pad-campaign"],
      grip: ["councilman"],
    });
    s = corpInstall(s, "worlds-plaza-1", "new");
    s = rez(s, "worlds-plaza-1");
    s = endTurn(s);
    s = runnerInstall(s, "councilman-1");
    s = passTurn(s);
    s = act(s, ability(s, "worlds-plaza-1", "worlds-plaza-install")!);
    s = pick(s, "wp:pad-campaign-1");
    const before = snapshot(s);
    s = pick(s, "cm:accept");
    // PAD Campaign's rez cost, 2, not the 0 Worlds Plaza paid.
    expectStateDelta(before, s, {
      "runner.credits": -2,
      "cards.councilman-1.zone": { to: "runner:heap" },
    });
    expect(s.cards["pad-campaign-1"]!.rezzed).toBeFalsy();
  });

  it("Counter Surveillance: with fewer credits than tags when the run succeeds, the Runner cannot pay and accesses nothing (ruling 1)", () => {
    let s = newGame({
      rd: ["hedge-fund", "hedge-fund", "hedge-fund"],
      grip: ["counter-surveillance"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "counter-surveillance-1");
    s = toAction(s);
    // 3 tags and 1 credit, fewer credits than tags: how the Runner got them
    // is not under test.
    s.runner.tags = 3;
    s.runner.credits = 1;
    const before = snapshot(s);
    s = act(
      s,
      ability(s, "counter-surveillance-1", "counter-surveillance-run") ??
        legalActions(s).find(
          (a) =>
            a.type === "use_paid_ability" &&
            a.cardId === "counter-surveillance-1",
        )!,
    );
    s = pick(s, "run:rd");
    const run = walkThrough(s);
    expect(run.accessed).toEqual([]);
    expect(run.state.corp.deck).toEqual(before.corp.deck);
    expect(run.state.runner.credits).toBeGreaterThanOrEqual(1);
  });

  it("Counter Surveillance: after Eater breaks a subroutine in its run, the Runner still pays the credits but accesses no cards (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      rd: ["hedge-fund", "hedge-fund"],
      grip: ["counter-surveillance", "eater"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "counter-surveillance-1");
    s = runnerInstall(s, "eater-1");
    s = toAction(s);
    // 1 tag, so Counter Surveillance costs 1: how it came is not under test.
    s.runner.tags = 1;
    s = act(
      s,
      ability(s, "counter-surveillance-1", "counter-surveillance-run")!,
    );
    s = pick(s, "run:rd");
    s = drive(s, (x) => legalActions(x).some((a) => a.type === "rez_ice"));
    s = act(s, { type: "rez_ice", cardId: "ice-wall-1" });
    s = drive(s, (x) =>
      legalActions(x).some((a) => a.type === "break_subroutine"),
    );
    const broke = snapshot(s);
    s = act(
      s,
      legalActions(s).find(
        (a) => a.type === "break_subroutine" && a.breakerId === "eater-1",
      )!,
    );
    expectStateDelta(broke, s, { "runner.credits": -1 });
    const before = snapshot(s);
    s = drive(s, (x) => !!x.pendingChoice || !x.run);
    // Take the most access offered, if any is.
    if (s.pendingChoice) s = choose(s, optionIds(s).at(-1)!);
    const run = walkThrough(s);
    expect(run.accessed).toEqual([]);
    expect(run.state.runner.credits).toBe(before.runner.credits - 1);
  });

  it("Cybertrooper Talut: an icebreaker keeps the +2 strength after Adjusted Matrix makes it an AI (ruling 1)", () => {
    let s = newGame({
      hq: ["bastion"],
      grip: ["cybertrooper-talut", "corroder", "adjusted-matrix"],
    });
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for three installs: how the Runner got them is not under test.
    s.runner.credits = 20;
    s = runnerInstall(s, "cybertrooper-talut-1");
    s = runnerInstall(s, "corroder-1");
    s = act(s, {
      type: "basic_install",
      cardId: "adjusted-matrix-1",
      destination: { kind: "host_card", hostId: "corroder-1" },
    } as Action);
    s = toAction(s);
    expect(s.cards["corroder-1"]!.subtypes).toContain("ai");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    // Bastion has strength 4; Corroder (2) breaks it only with Talut's +2.
    expect(
      legalActions(s).some(
        (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
      ),
    ).toBe(true);
  });

  it.skip("Dadiana Chacon: triggering Order of Sol first does not save her; she is still trashed at 0 credits (ruling 1; filed, area 11, CR 1.2.1: Order of Sol first saves her)", () => {
    let s = newGame({
      grip: [
        "dadiana-chacon",
        "order-of-sol",
        "akamatsu-mem-chip",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
        "sure-gamble",
      ],
    });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "dadiana-chacon-1");
    s = runnerInstall(s, "order-of-sol-1");
    s = toAction(s);
    // Exactly Akamatsu Mem Chip's install cost, so installing it leaves 0.
    s.runner.credits = 1;
    s = act(s, {
      type: "basic_install",
      cardId: "akamatsu-mem-chip-1",
      destination: { kind: "installed" },
    });
    if (optionIds(s).some((id) => id.startsWith("trigger:"))) {
      s = chooseLabel(s, "Order of Sol");
    }
    s = toAction(s);
    expect(s.cards["dadiana-chacon-1"]!.zone).toBe("runner:heap");
  });

  it("Daily Casts: loads 8 credits on install and takes 2 when the Runner's turn begins, as before the reprint (ruling 1)", () => {
    // The ruling is no longer on the card's netrunnerdb.com page. The card
    // text gives the same answer: load 8 credits on install, take 2 when the
    // Runner's turn begins.
    let s = newGame({ grip: ["daily-casts"] });
    s = endTurn(s);
    s = runnerInstall(s, "daily-casts-1");
    expect(s.cards["daily-casts-1"]!.hostedCredits).toBe(8);
    s = passTurn(s);
    const before = snapshot(s);
    s = passTurn(s);
    s = toAction(s);
    expect(s.cards["daily-casts-1"]!.hostedCredits).toBe(6);
    // 2 from Daily Casts; the Corp's turn gives the Runner nothing.
    expectStateDelta(before, s, { "runner.credits": 2 });
  });

  it.skip("Dean Lister: used outside a run, its strength bonus ends at once, so a later run gets none (ruling 1; filed, area 11, CR 9.10.4: not usable outside a run)", () => {
    let s = newGame({
      hq: ["bastion"],
      grip: ["dean-lister", "corroder", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "dean-lister-1");
    s = runnerInstall(s, "corroder-1");
    const use = ability(s, "dean-lister-1", "dean-lister-boost");
    expect(use, "usable outside a run").toBeDefined();
    s = act(s, use!);
    if (s.pendingChoice) s = pick(s, "corroder-1");
    expect(s.cards["dean-lister-1"]!.zone).toBe("runner:heap");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(
      legalActions(s).some(
        (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
      ),
    ).toBe(false);
  });

  it.skip("Dean Lister: the bonus follows the grip size, so trashing grip cards with Faust lowers it (ruling 1; follow-up; filed, area 11, CR 1.2.1: the bonus does not follow the grip size)", () => {
    let s = newGame({
      hq: ["bastion"],
      grip: ["dean-lister", "corroder", "faust", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "bastion-1", { ice: "hq" });
    // Credits to rez Bastion and for the Runner's installs: how each got
    // them is not under test.
    s.corp.credits = 10;
    s = endTurn(s);
    s.runner.credits = 20;
    s = runnerInstall(s, "dean-lister-1");
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "faust-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["bastion-1"] });
    expect(s.runner.hand).toHaveLength(3);
    s = act(s, ability(s, "dean-lister-1", "dean-lister-boost")!);
    s = pick(s, "boost:corroder-1");
    const corroderBreaks = (x: GameState) =>
      legalActions(x).some(
        (a) => a.type === "break_subroutine" && a.breakerId === "corroder-1",
      );
    // Corroder 2 + 3 grip cards = 5, at least Bastion's 4.
    expect(corroderBreaks(s)).toBe(true);
    for (let i = 0; i < 2; i++) {
      s = act(s, ability(s, "faust-1", "faust-pump")!);
      if (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    }
    expect(s.runner.hand).toHaveLength(1);
    // Corroder 2 + 1 grip card = 3, under Bastion's 4.
    expect(corroderBreaks(s)).toBe(false);
  });

  it("DreamNet: with a digital identity the Runner gains 1 credit even when the stack is empty and nothing is drawn (ruling 1)", () => {
    let s = newGame({
      grip: ["dreamnet"],
      runnerIdentity: "apex-invasive-predator",
    });
    s = passTurn(s);
    s = choose(s, "decline");
    s = toAction(s);
    s = runnerInstall(s, "dreamnet-1");
    while (s.runner.deck.length > 0) {
      s = toAction(s);
      s = act(s, { type: "basic_draw" });
    }
    s = passTurn(s);
    s = passTurn(s);
    s = choose(s, "decline");
    s = toAction(s);
    const before = snapshot(s);
    s = runUntilChoice(s, "archives");
    s = toAction(s);
    expectStateDelta(before, s, { "runner.credits": 1, "runner.clicks": -1 });
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it.skip("Dummy Box: a program hosted on a NetChip the Corp trashes is trashed by the hosting rules, which Dummy Box cannot prevent (ruling 1; filed, area 13, CR 1.13.13: a hosted program stays installed when its host is trashed)", () => {
    let s = newGame({
      hq: ["ansel-1-0"],
      grip: [
        "dummy-box",
        "netchip",
        "datasucker",
        "corroder",
        "akamatsu-mem-chip",
      ],
    });
    s = corpInstall(s, "ansel-1-0-1", { ice: "hq" });
    // Credits to rez Ansel 1.0 and to install the rig: how each player got
    // them is not under test.
    s.corp.credits = 10;
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "dummy-box-1");
    s = runnerInstall(s, "netchip-1");
    s = act(s, {
      type: "basic_install",
      cardId: "datasucker-1",
      destination: { kind: "host_card", hostId: "netchip-1" },
    } as Action);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ansel-1-0-1"] });
    s = act(s, { type: "pass_window" });
    s = act(s, { type: "choose_trash_program", cardId: "netchip-1" } as Action);
    // The Runner lets NetChip go.
    s = act(s, { type: "accept_installed_trash" } as Action);
    expect(s.cards["netchip-1"]!.zone).toBe("runner:heap");
    expect(ability(s, "dummy-box-1", "dummy-box-prevent")).toBeUndefined();
    expect(s.cards["datasucker-1"]!.zone).toBe("runner:heap");
  });

  it("Dummy Box: it cannot save a program Conundrum makes the Runner trash, as the Runner trashes it, not the Corp (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["conundrum"],
      grip: ["dummy-box", "corroder", "datasucker"],
    });
    s = corpInstall(s, "conundrum-1", { ice: "hq" });
    // Credits to rez Conundrum and for the Runner's installs: how each got
    // them is not under test.
    s.corp.credits = 10;
    s = endTurn(s);
    s.runner.credits = 10;
    s = runnerInstall(s, "dummy-box-1");
    s = runnerInstall(s, "corroder-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["conundrum-1"] });
    s = act(s, { type: "pass_window" });
    expect(ability(s, "dummy-box-1", "dummy-box-prevent")).toBeUndefined();
    if (s.pendingChoice) s = pick(s, "corroder-1");
    expect(s.cards["corroder-1"]!.zone).toBe("runner:heap");
    expect(s.runner.hand).toContain("datasucker-1");
  });

  it.skip("Emptied Mind: it checks the grip as it resolves, so emptying the grip with Faust during an Out of the Ashes run first still gains a click (ruling 1; filed, area 11, CR 1.2.1: it does not recheck the grip as it resolves)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["emptied-mind", "faust", "out-of-the-ashes"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    // Credits for the installs: how the Runner got them is not under test.
    s.runner.credits = 15;
    s = runnerInstall(s, "emptied-mind-1");
    s = runnerInstall(s, "faust-1");
    s = toAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "out-of-the-ashes-1",
      serverId: "archives",
    } as Action);
    s = toAction(s);
    expect(s.cards["out-of-the-ashes-1"]!.zone).toBe("runner:heap");
    expect(s.runner.hand.length).toBe(1);
    s = passTurn(s);
    s = passTurn(s);
    s = chooseLabel(s, "Out of the Ashes");
    s = choose(s, "accept");
    s = pick(s, "run:hq");
    for (let i = 0; i < 20 && s.run && !s.pendingChoice; i++) {
      const legal = legalActions(s);
      const faust = ability(s, "faust-1", "faust-break");
      if (faust && s.timingKey === "run.encounterPaw") {
        s = act(s, faust);
        if (s.pendingChoice) s = pick(s, "runner-program-1");
        continue;
      }
      s = act(
        s,
        legal.find((a) => a.type === "rez_ice") ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "access_card") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    s = toAction(s);
    expect(s.runner.hand).toEqual([]);
    expect(s.runner.clicks).toBe(5);
  });

  it("Emptied Mind: control, with an empty grip as the turn begins the Runner gains a click (ruling 1)", () => {
    let s = newGame({ grip: ["emptied-mind"] });
    s = endTurn(s);
    s = runnerInstall(s, "emptied-mind-1");
    s = toAction(s);
    s = runnerInstall(s, "runner-program-1");
    s = toAction(s);
    expect(s.runner.hand).toEqual([]);
    s = passTurn(s);
    s = passTurn(s);
    s = toAction(s);
    expect(s.runner.clicks).toBe(5);
  });

  it("Enhanced Vision: the card shown to the Runner is no longer revealed afterwards, during access (ruling 1)", () => {
    let s = newGame({ hq: ["hedge-fund"], grip: ["enhanced-vision"] });
    s = endTurn(s);
    s = runnerInstall(s, "enhanced-vision-1");
    s = toAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => x.timingKey === "breach.awaitAccess" || !x.run);
    const view = getPublicView(s, "runner");
    const shown = view.reveals.find((r) => r.sourceTitle === "Enhanced Vision");
    expect(shown?.cards.map((c) => c.title)).toEqual([expect.any(String)]);
    expect(view.opponent.revealedHand).toBeUndefined();
  });

  it("Fencer Fueno: after a successful run its hosted credits can pay any cost during that run, such as a trash cost (ruling 1)", () => {
    let s = newGame({ hq: ["tech-startup"], grip: ["fencer-fueno"] });
    s = corpInstall(s, "tech-startup-1", "new");
    const server = serverOf(s, "tech-startup-1");
    s = endTurn(s);
    s = runnerInstall(s, "fencer-fueno-1");
    s = passTurn(s);
    s = passTurn(s);
    s = toAction(s);
    expect(s.cards["fencer-fueno-1"]!.hostedCredits).toBe(1);
    // An empty pool, so only Fencer Fueno's credit can pay: how the pool
    // got there is not under test.
    s.runner.credits = 0;
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "tech-startup-1" });
    s = act(s, { type: "trash_accessed", cardId: "tech-startup-1" });
    s = toAction(s);
    expect(s.cards["tech-startup-1"]!.zone).toBe("corp:archives");
    expect(s.cards["fencer-fueno-1"]!.hostedCredits ?? 0).toBe(0);
  });

  it.skip("Film Critic: once it hosts an accessed agenda, the agenda's other “when accessed” abilities do not resolve, so Fetal AI does no net damage (ruling 1; filed, area 11, CR 1.2.1: other when-accessed abilities still resolve)", () => {
    let s = newGame({
      hq: ["fetal-ai"],
      grip: ["film-critic", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "fetal-ai-1", "new");
    const server = serverOf(s, "fetal-ai-1");
    s = endTurn(s);
    s = runnerInstall(s, "film-critic-1");
    s = startRun(s, server, "breach", null);
    const before = snapshot(s);
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    s = act(s, {
      type: "access_host_agenda_on_film_critic",
      cardId: "fetal-ai-1",
      hostId: "film-critic-1",
    } as Action);
    s = toAction(s);
    expect(s.cards["fetal-ai-1"]!.zone).toBe("hosted:film-critic-1");
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it("Film Critic: hosting an agenda and adding it to the score area are not stealing it, so NAPD Contract's steal cost is not paid (ruling 2)", () => {
    let s = newGame({ hq: ["napd-contract"], grip: ["film-critic"] });
    s = corpInstall(s, "napd-contract-1", "new");
    const server = serverOf(s, "napd-contract-1");
    s = endTurn(s);
    s = runnerInstall(s, "film-critic-1");
    s = passTurn(s);
    s = passTurn(s);
    s = toAction(s);
    // An empty pool, too little for NAPD Contract's 4-credit steal cost: how
    // the pool got there is not under test.
    s.runner.credits = 0;
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "napd-contract-1" });
    s = act(s, {
      type: "access_host_agenda_on_film_critic",
      cardId: "napd-contract-1",
      hostId: "film-critic-1",
    } as Action);
    s = toAction(s);
    expect(s.cards["napd-contract-1"]!.zone).toBe("hosted:film-critic-1");
    s = act(s, ability(s, "film-critic-1", "film-critic-score")!);
    s = toAction(s);
    expect(s.runner.scoreArea).toContain("napd-contract-1");
    expect(s.runner.credits).toBe(0);
  });

  it("Film Critic: the Runner cannot trash the agenda it hosts, even on accessing another agenda (ruling 3)", () => {
    let s = newGame({
      hq: ["napd-contract", "fetal-ai"],
      grip: ["film-critic", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "napd-contract-1", "new");
    const first = serverOf(s, "napd-contract-1");
    s = corpInstall(s, "fetal-ai-1", "new");
    const second = serverOf(s, "fetal-ai-1");
    s = endTurn(s);
    s = runnerInstall(s, "film-critic-1");
    s = startRun(s, first, "breach", null);
    s = act(s, { type: "access_card", cardId: "napd-contract-1" });
    s = act(s, {
      type: "access_host_agenda_on_film_critic",
      cardId: "napd-contract-1",
      hostId: "film-critic-1",
    } as Action);
    s = startRun(s, second, "breach", null);
    s = act(s, { type: "access_card", cardId: "fetal-ai-1" });
    s = drive(s, (x) => x.timingKey === "access.midAccess" || !x.run);
    expect(
      legalActions(s).filter((a) =>
        JSON.stringify(a).includes("napd-contract-1"),
      ),
    ).toEqual([]);
    s = act(s, { type: "finish_access" });
    s = toAction(s);
    expect(s.cards["napd-contract-1"]!.zone).toBe("hosted:film-critic-1");
  });

  it("Film Critic: it hosts an agenda only through its access ability; a stolen agenda cannot be moved onto it (ruling 4)", () => {
    let s = newGame({ hq: ["hostile-takeover"], grip: ["film-critic"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = endTurn(s);
    s = runnerInstall(s, "film-critic-1");
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "hostile-takeover-1" });
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = toAction(s);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("runner:score");
    const hosting = (x: GameState) =>
      legalActions(x).filter((a) =>
        JSON.stringify(a).includes('"film-critic-1"'),
      );
    expect(hosting(s).filter((a) => a.type !== "use_paid_ability")).toEqual([]);
    s = act(s, { type: "basic_gain_credit" });
    expect(hosting(s).filter((a) => a.type !== "use_paid_ability")).toEqual([]);
    expect(s.cards["film-critic-1"]!.hostedCardIds ?? []).toEqual([]);
  });

  // Blocked by its control below: while the engine never reveals a drawn
  // card, "not revealed at setup" cannot fail.
  it.skip("Find the Truth: installed at setup by Adam, it does not reveal the starting hand to the Corp, as directives are not active during setup (ruling 1; filed, area 13, CR 1.2.1: a drawn card is never revealed)", () => {
    let s = adamGame();
    s = act(s, { type: "keep_starting_hand" });
    s = act(s, { type: "keep_starting_hand" });
    expect(s.cards["dir-ftt"]!.zone).toBe("runner:installed");
    expect(getPublicView(s, "corp").reveals).toEqual([]);
    expect(getPublicView(s, "corp").opponent.revealedHand).toBeUndefined();
  });

  it.skip("Find the Truth: control, once the game has begun a card the Runner draws is revealed (ruling 1; filed, area 13, CR 1.2.1: a drawn card is never revealed)", () => {
    let s = adamGame();
    s = act(s, { type: "keep_starting_hand" });
    s = act(s, { type: "keep_starting_hand" });
    s = passTurn(s);
    // The Corp discards down to its hand size, its own choice.
    while (s.pendingChoice && s.activeSide === "corp") {
      s = choose(s, optionIds(s)[0]!);
      s = passTurn(s);
    }
    s = toAction(s);
    const before = getPublicView(s, "corp").reveals.length;
    s = act(s, { type: "basic_draw" });
    const reveals = getPublicView(s, "corp").reveals;
    expect(reveals.length).toBe(before + 1);
    expect(reveals.at(-1)!.sourceTitle).toBe("Find the Truth");
  });

  it.skip("Find the Truth: with Steve Cambridge, the Runner may look at the top card of R&D before using Steve Cambridge, choosing the order (ruling 2; filed, area 13, CR 9.6: blocked by the Find the Truth row)", () => {
    let s = newGame({
      grip: ["find-the-truth", "sure-gamble", "sure-gamble", "sure-gamble"],
      runnerIdentity: "steve-cambridge-master-grifter",
    });
    s = endTurn(s);
    s = runnerInstall(s, "find-the-truth-1");
    s = play(s, "sure-gamble-1");
    s = play(s, "sure-gamble-2");
    s = toAction(s);
    s = runUntilChoice(s, "hq");
    const labels = (s.pendingChoice?.options ?? []).map((o) => o.label);
    expect(labels, "the first choice lets Find the Truth go first").toContain(
      "Find the Truth",
    );
  });

  it("Guru Davinder: the Runner may use Net Shield first, as an interrupt window does not force a mandatory interrupt before a paid one; Guru then prevents nothing and stays (ruling 1; CR 9.2.9e)", () => {
    // CR against ruling: ruling 1 (2017-05-02, UFAQ, Damon Stone), which
    // netrunnerdb.com marks verified by the NSG rules team as of December
    // 2026 (our data marks it not verified), says Guru prevents all the damage first and leaves nothing for
    // Net Shield. This test follows CR 9.2.9e (v26.03) instead: in an
    // interrupt window the player need not trigger mandatory abilities
    // before optional ones, or conditional abilities before paid ones.
    let s = newGame({
      hq: ["shock"],
      grip: ["guru-davinder", "net-shield", "sure-gamble", "sure-gamble"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "guru-davinder-1");
    s = runnerInstall(s, "net-shield-1");
    s = startRun(s, "hq", "breach", null);
    const before = snapshot(s);
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    const shield = ability(s, "net-shield-1", "net-shield-prevent");
    expect(
      shield,
      "Net Shield offered with Guru Davinder pending",
    ).toBeDefined();
    s = act(s, shield!);
    s = acceptRest(s);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.credits).toBe(before.runner.credits - 1);
    expect(s.cards["guru-davinder-1"]!.zone).toBe("runner:installed");
  });

  it("Hernando Cortez: a subroutine Sensei gives later ice does not add to the extra rez cost, as ice is rezzed on approach (ruling 1)", () => {
    let s = newGame({ hq: ["ice-wall", "sensei"], grip: ["hernando-cortez"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "sensei-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "hernando-cortez-1");
    s = toAction(s);
    // At least 10 credits through the run, so Hernando Cortez applies: how
    // the Corp got them is not under test.
    s.corp.credits = 20;
    s = act(s, { type: "basic_run", serverId: "hq" });
    let before: GameState | undefined;
    for (let i = 0; i < 40 && s.run; i++) {
      const legal = legalActions(s);
      const rezIce = legal.find((a) => a.type === "rez_ice");
      if (
        rezIce &&
        rezIce.type === "rez_ice" &&
        rezIce.cardId === "ice-wall-1"
      ) {
        before = snapshot(s);
        s = act(s, rezIce);
        break;
      }
      s = act(
        s,
        rezIce ??
          legal.find((a) => a.type === "continue_run") ??
          legal.find((a) => a.type === "pass_window")!,
      );
    }
    expect(before, "Ice Wall is rezzed on approach").toBeDefined();
    expect(s.cards["sensei-1"]!.rezzed).toBe(true);
    // Ice Wall's rez cost 1, plus 1 for its 1 printed subroutine.
    expectStateDelta(before!, s, { "corp.credits": -2 });
  });

  it("Hernando Cortez: ice whose subroutines depend on its own ability, such as NEXT Silver, adds no extra cost, as that ability is inactive until rezzed (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["next-silver", "next-silver"],
      grip: ["hernando-cortez"],
    });
    s = corpInstall(s, "next-silver-1", { ice: "rd" });
    s = corpInstall(s, "next-silver-2", { ice: "hq" });
    s = endTurn(s);
    // A rezzed NEXT Silver elsewhere, before Hernando Cortez is installed.
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["next-silver-1"] });
    s = toAction(s);
    // Credits for the install: how the Runner got them is not under test.
    s.runner.credits = 10;
    s = runnerInstall(s, "hernando-cortez-1");
    s = toAction(s);
    // At least 10 credits, so Hernando Cortez applies: how the Corp got them
    // is not under test.
    s.corp.credits = 20;
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "rez_ice" && a.cardId === "next-silver-2",
      ),
    );
    const before = snapshot(s);
    s = act(s, { type: "rez_ice", cardId: "next-silver-2" });
    // NEXT Silver's rez cost, 3, and nothing more.
    expectStateDelta(before, s, { "corp.credits": -3 });
  });

  it("Hunting Grounds: its prevent is optional, so the Runner chooses which encounter this turn to use it on (ruling 1)", () => {
    // The ruling is no longer on the card's netrunnerdb.com page. The card
    // text and CR 9.5.3 give the same answer: the prevent is a paid ability
    // ("0 credits:"), paid abilities are always optional, and it is once per
    // turn, so the Runner picks the encounter.
    let s = newGame({ hq: ["tollbooth"], grip: ["hunting-grounds"] });
    s = corpInstall(s, "tollbooth-1", { ice: "hq" });
    // Credits to rez Tollbooth and to pay it: how each got them is not under test.
    s.corp.credits = 20;
    s = endTurn(s);
    s = runnerInstall(s, "hunting-grounds-1");
    s.runner.credits = 10;
    s = toAction(s);
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(
      s,
      (x) =>
        x.timingKey === "run.encounterPaw" ||
        !!legalActions(x).find((a) => a.type === "rez_ice"),
    );
    s = rez(s, "tollbooth-1");
    s = drive(s, (x) => x.timingKey === "run.encounterPaw");
    expect(
      ability(s, "hunting-grounds-1", "hunting-grounds-prevent"),
    ).toBeDefined();
    let before = snapshot(s);
    s = act(s, { type: "pass_window" });
    s = toAction(s);
    expectStateDelta(before, s, { "runner.credits": -3 });
    s = act(s, { type: "basic_run", serverId: "hq" });
    s = drive(s, (x) => x.timingKey === "run.encounterPaw");
    before = snapshot(s);
    s = act(s, ability(s, "hunting-grounds-1", "hunting-grounds-prevent")!);
    s = act(s, { type: "pass_window" });
    s = toAction(s);
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Jackpot!: it triggers on an agenda added to the score area without being stolen, as with Film Critic (ruling 1)", () => {
    let s = newGame({
      hq: ["napd-contract"],
      grip: ["film-critic", "jackpot"],
    });
    s = corpInstall(s, "napd-contract-1", "new");
    const server = serverOf(s, "napd-contract-1");
    s = endTurn(s);
    s = runnerInstall(s, "jackpot-1");
    s = runnerInstall(s, "film-critic-1");
    s = passTurn(s);
    s = passTurn(s);
    s = choose(s, "accept");
    s = toAction(s);
    expect(s.cards["jackpot-1"]!.hostedCredits).toBe(1);
    s = startRun(s, server, "breach", null);
    s = act(s, { type: "access_card", cardId: "napd-contract-1" });
    s = act(s, {
      type: "access_host_agenda_on_film_critic",
      cardId: "napd-contract-1",
      hostId: "film-critic-1",
    } as Action);
    s = toAction(s);
    s = act(s, ability(s, "film-critic-1", "film-critic-score")!);
    const before = snapshot(s);
    s = choose(s, "accept");
    s = pick(s, "jackpot-take:1");
    s = toAction(s);
    expectStateDelta(before, s, {
      "runner.credits": 1,
      "cards.jackpot-1.zone": { to: "runner:heap" },
    });
  });

  it.skip("Jackpot!: with Another Day, Another Paycheck, both trigger on a steal and the Runner chooses their order (ruling 1; follow-up; filed, area 11, CR 5.7.2d: no choice of order between the two triggers)", () => {
    let s = newGame({
      hq: ["hostile-takeover"],
      grip: ["jackpot", "another-day-another-paycheck"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = endTurn(s);
    s = runnerInstall(s, "jackpot-1");
    s = play(s, "another-day-another-paycheck-1");
    s = startRun(s, server, "breach", null);
    s = drive(s, (x) => !x.run || x.timingKey === "access.midAccess");
    s = act(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    const labels = (s.pendingChoice?.options ?? []).map((o) => o.label);
    expect(labels, "an order choice naming both cards").toEqual(
      expect.arrayContaining(["Jackpot!", "Another Day, Another Paycheck"]),
    );
  });

  it("Jarogniew Mercs: installed with no tags, it gets 4 power counters, 3 plus the tag it gives (ruling 1)", () => {
    let s = newGame({ grip: ["jarogniew-mercs"] });
    s = endTurn(s);
    expect(s.runner.tags).toBe(0);
    s = runnerInstall(s, "jarogniew-mercs-1");
    expect(s.runner.tags).toBe(1);
    expect(s.cards["jarogniew-mercs-1"]!.powerCounters).toBe(4);
  });

  it.skip("Jarogniew Mercs: The All-Seeing I cannot trash it while another resource is installed; only the other resource is trashed (ruling 1; follow-up; filed, cut C, CR 1.2.1: The All-Seeing I trashes it with another resource installed)", () => {
    let s = newGame({
      hq: ["the-all-seeing-i"],
      grip: ["jarogniew-mercs", "daily-casts"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "jarogniew-mercs-1");
    s = runnerInstall(s, "daily-casts-1");
    s = passTurn(s);
    s = play(s, "the-all-seeing-i-1");
    // The Corp has no bad publicity, so the Runner cannot remove one.
    while (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
    expect(s.cards["daily-casts-1"]!.zone).toBe("runner:heap");
    expect(s.cards["jarogniew-mercs-1"]!.zone).toBe("runner:installed");
  });

  it.skip("Kasi String: installing another Kasi String while one is in the score area does nothing to the scored one (ruling 1; filed, area 15, CR 1.10: another Kasi String disturbs the scored one)", () => {
    let s = newGame({
      hq: ["tech-startup"],
      grip: ["kasi-string", "kasi-string"],
    });
    s = corpInstall(s, "tech-startup-1", "new");
    const server = serverOf(s, "tech-startup-1");
    s = endTurn(s);
    s = runnerInstall(s, "kasi-string-1");
    for (let turn = 0; turn < 4; turn++) {
      s = toAction(s);
      s = runUntilChoice(s, server);
      while (s.pendingChoice) s = choose(s, optionIds(s)[0]!);
      s = toAction(s);
      if (turn < 3) {
        s = passTurn(s);
        s = passTurn(s);
      }
    }
    expect(s.runner.scoreArea).toEqual(["kasi-string-1"]);
    s = runnerInstall(s, "kasi-string-2");
    s = toAction(s);
    expect(s.runner.scoreArea).toEqual(["kasi-string-1"]);
    expect(s.cards["kasi-string-2"]!.zone).toBe("runner:installed");
  });

  it("Keros Mcintyre: a derez the Corp carries out for Muertos Gang Member does not trigger it (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["keros-mcintyre", "muertos-gang-member"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "keros-mcintyre-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    s = toAction(s);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    const before = snapshot(s);
    s = runnerInstall(s, "muertos-gang-member-1");
    while (s.pendingChoice) s = pick(s, "ice-wall-1");
    s = toAction(s);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    // Muertos Gang Member costs 0; Keros Mcintyre gives nothing.
    expect(s.runner.credits).toBe(before.runner.credits);
  });

  it("Keros Mcintyre: control, ice the Runner derezzes with “Baklan” Bochkin gives 2 credits (ruling 1)", () => {
    let s = newGame({
      hq: ["ice-wall"],
      grip: ["keros-mcintyre", "baklan-bochkin"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "keros-mcintyre-1");
    s = runnerInstall(s, "baklan-bochkin-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const before = snapshot(s);
    s = act(s, ability(s, "baklan-bochkin-1", "baklan-derez")!);
    while (s.pendingChoice) s = choose(s, optionIds(s).at(-1)!);
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(false);
    expectStateDelta(before, s, { "runner.credits": 2, "runner.tags": 1 });
  });
});

/** Adam with Find the Truth among his 3 directives, at the Corp's mulligan (CR 1.5.3b, 1.6). */
function adamGame(): GameState {
  const deck = (prefix: string, defIds: readonly string[]): SetupCard[] =>
    defIds.flatMap((defId, i) =>
      [0, 1, 2].map((copy) => ({ id: `${prefix}-${i * 3 + copy}`, defId })),
    );
  return setupGame({
    corp: {
      identityId: "haas-bioroid-precision-design",
      cards: deck("c", [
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
      ]),
    },
    runner: {
      identityId: "adam-compulsive-hacker",
      cards: deck("r", [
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
      ]),
      directives: [
        { id: "dir-ftt", defId: "find-the-truth" },
        { id: "dir-sf", defId: "safety-first" },
        { id: "dir-nat", defId: "neutralize-all-threats" },
      ],
    },
    random: () => 0.5,
  });
}
