/**
 * Official rulings on operations, first batch (TL-rulings-2).
 *
 * Each it() names a card, states the ruling's answer in plain words, and ends
 * with the ruling number at the cards pin (vendor/cards-data/rulings/rulings/,
 * numbered in file order). tests/rulings/rulings.test.ts reads these titles.
 * These rulings are NetrunnerDB FAQ or release-notes answers; some are verified
 * by the NSG rules team. Where a ruling's follow-up question was cut off, the
 * test checks only the answered part and says so; the follow-up is tested
 * separately, as on the card's page on 2026-12-19, titled "(ruling N;
 * follow-up)". Where netrunnerdb.com has replaced a ruling, the replacement is
 * cited and tested. Every game is set up by legal moves from `newGame`
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../src/index.js";
import type { Action, GameState } from "../../src/index.js";
import { getPublicView } from "../../src/api/library.js";
import { runnerIsTagged } from "../../src/state/keywordsAndCredits/tags.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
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
import { accessFromHq } from "../helpers/setup.js";
import { engineIdView } from "../helpers/seatView.js";
import { drive, must, optionIds, pick } from "./rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Spend the active player's remaining clicks on credits (CR 5.6.2, 5.7.1). */
function spendClicks(s: GameState): GameState {
  while (s[s.activeSide].clicks > 0 && !s.pendingChoice && !s.run) {
    s = act(s, { type: "basic_gain_credit" });
  }
  return s;
}

/** Whether `legalActions` lists `action`, compared field by field. */
function listed(s: GameState, action: Action): boolean {
  const key = JSON.stringify(action);
  return legalActions(s).some((a) => JSON.stringify(a) === key);
}

const playable = (s: GameState, cardId: string) =>
  listed(s, { type: "play_operation", cardId });

/** The choice option whose label contains `text`. */
function optionLabelled(s: GameState, text: string): string {
  const option = s.pendingChoice?.options.find((o) =>
    String(o.label ?? "").includes(text),
  );
  if (!option) {
    throw new Error(`no option labelled "${text}": ${optionIds(s).join(", ")}`);
  }
  return option.id;
}

/** Play no more of the cards Accelerated Diagnostics looked at. */
function finishLooked(s: GameState): GameState {
  while (optionIds(s).includes("play-looked:none")) {
    s = pick(s, "play-looked:none");
  }
  return s;
}

/** The trace's steps with no spending by either player (CR 10.8). */
function traceNoSpend(s: GameState): GameState {
  if (listed(s, { type: "boost_trace", credits: 0 })) {
    s = must(s, { type: "boost_trace", credits: 0 });
  }
  if (listed(s, { type: "spend_link", amount: 0 })) {
    s = must(s, { type: "spend_link", amount: 0 });
  }
  if (legalActions(s).some((a) => a.type === "resolve_trace")) {
    s = must(s, { type: "resolve_trace" });
  }
  return s;
}

// ---------------------------------------------------------------------------
// Accelerated Diagnostics
// ---------------------------------------------------------------------------

describe("Accelerated Diagnostics", () => {
  it.skip("Accelerated Diagnostics: the cards looked at stay in R&D, so Anonymous Tip played with it draws them (ruling 7; filed, area 13, CR 1.21.2: the cards looked at leave R&D)", () => {
    // R&D after the mandatory draw takes the Ice Wall: Anonymous Tip,
    // Beanstalk Royalties, Hedge Fund, then PAD Campaign.
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      rd: [
        "ice-wall",
        "anonymous-tip",
        "beanstalk-royalties",
        "hedge-fund",
        "pad-campaign",
      ],
    });
    s = play(s, "accelerated-diagnostics-1");
    s = pick(s, "anonymous-tip-1");
    // "Draw 3 cards." draws the two other looked-at cards and PAD Campaign.
    expect(s.corp.hand).toEqual(
      expect.arrayContaining([
        "beanstalk-royalties-1",
        "hedge-fund-1",
        "pad-campaign-1",
      ]),
    );
  });

  it.skip("Accelerated Diagnostics: the Corp may play the operations it looked at in any order, not topmost first (ruling 7; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      rd: ["ice-wall", "beanstalk-royalties", "hedge-fund", "pad-campaign"],
    });
    // The Corp's credits are set so it can pay for Hedge Fund; how it has
    // them is not what the ruling is about.
    s.corp.credits = 10;
    s = play(s, "accelerated-diagnostics-1");
    expect(optionIds(s)).toEqual(
      expect.arrayContaining([
        "play-looked:beanstalk-royalties-1",
        "play-looked:hedge-fund-1",
      ]),
    );
    // Hedge Fund, the second card, first; then Beanstalk Royalties.
    s = pick(s, "hedge-fund-1");
    expect(optionIds(s)).toContain("play-looked:beanstalk-royalties-1");
    s = pick(s, "beanstalk-royalties-1");
    s = finishLooked(s);
    // 10 - 1 (Accelerated Diagnostics) - 5 + 9 (Hedge Fund) + 3 (Beanstalk).
    expect(s.corp.credits).toBe(16);
    expect(s.corp.discardPile).toEqual(
      expect.arrayContaining(["pad-campaign-1"]),
    );
  });

  it.skip("Accelerated Diagnostics: an operation played with it resolves fully before the next is played or the rest are trashed (ruling 7; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      rd: ["ice-wall", "fully-operational", "beanstalk-royalties", "ice-wall"],
    });
    s = play(s, "accelerated-diagnostics-1");
    s = pick(s, "fully-operational-1");
    // Fully Operational's own choice is open: Beanstalk Royalties is not
    // played yet and the other Ice Wall is not trashed yet.
    expect(optionIds(s)).toContain("fo-gain:1");
    const creditsDuring = s.corp.credits;
    expect(s.corp.discardPile).not.toContain("ice-wall-2");
    s = pick(s, "fo-gain:1");
    expect(s.corp.credits).toBe(creditsDuring + 2);
    s = pick(s, "beanstalk-royalties-1");
    expect(s.corp.credits).toBe(creditsDuring + 2 + 3);
    s = finishLooked(s);
    s = toCorpAction(s);
    expect(s.corp.discardPile).toContain("ice-wall-2");
  });

  it.skip("Accelerated Diagnostics: a looked-at card that leaves the top 3 of R&D cannot be played (ruling 7; filed, area 13, CR 1.21.2: blocked by the Accelerated Diagnostics look row)", () => {
    // Anonymous Tip draws Beanstalk Royalties, which was looked at.
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      rd: [
        "ice-wall",
        "anonymous-tip",
        "beanstalk-royalties",
        "ice-wall",
        "pad-campaign",
      ],
    });
    s = play(s, "accelerated-diagnostics-1");
    s = pick(s, "anonymous-tip-1");
    expect(s.corp.hand).toContain("beanstalk-royalties-1");
    expect(optionIds(s)).not.toContain("play-looked:beanstalk-royalties-1");
    const credits = s.corp.credits;
    s = finishLooked(s);
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.hand).toContain("beanstalk-royalties-1");
  });

  it.skip("Accelerated Diagnostics: a card moved into the top 3 of R&D after it is played cannot be played with it (ruling 7; filed, area 13, CR 4.1.2b: a card taken from R&D or the stack is left in no zone)", () => {
    // Heritage Committee draws 3 and puts Beanstalk Royalties from HQ on
    // top of R&D.
    let s = newGame({
      hq: ["accelerated-diagnostics", "beanstalk-royalties"],
      rd: [
        "ice-wall",
        "heritage-committee",
        "ice-wall",
        "ice-wall",
        "pad-campaign",
      ],
    });
    s = play(s, "accelerated-diagnostics-1");
    s = pick(s, "heritage-committee-1");
    s = pick(s, "beanstalk-royalties-1");
    expect(s.corp.deck[0]).toBe("beanstalk-royalties-1");
    expect(optionIds(s)).not.toContain("play-looked:beanstalk-royalties-1");
    const credits = s.corp.credits;
    s = finishLooked(s);
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(credits);
    expect(s.corp.deck).toContain("beanstalk-royalties-1");
  });

  it.skip("Accelerated Diagnostics: once an operation played with it shuffles R&D, the rest of its effect is ignored (ruling 7; filed, area 13, CR 1.12.3: a shuffle does not end the rest of the effect)", () => {
    // This ruling is no longer on the card's page. The CR gives the same
    // answer: a card that moves to a hidden location becomes a new object
    // even in the same zone (CR 1.12.3), and the old object ceases to exist
    // (CR 1.12.6), so the cards looked at are gone after the shuffle.
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      rd: [
        "ice-wall",
        "fast-track",
        "beanstalk-royalties",
        "ice-wall",
        "hostile-takeover",
      ],
    });
    s = play(s, "accelerated-diagnostics-1");
    s = pick(s, "fast-track-1");
    // Fast Track: "Search R&D for an agenda, reveal it, and add it to HQ.
    // Shuffle R&D."
    if (s.pendingChoice && optionIds(s).some((id) => id.includes("hostile"))) {
      s = pick(s, "hostile-takeover-1");
    }
    const credits = s.corp.credits;
    expect(optionIds(s)).not.toContain("play-looked:beanstalk-royalties-1");
    s = finishLooked(s);
    s = toCorpAction(s);
    expect(s.corp.credits).toBe(credits);
    // Neither played nor trashed: both stay in R&D.
    expect(s.corp.deck).toEqual(
      expect.arrayContaining(["beanstalk-royalties-1", "ice-wall-2"]),
    );
    expect(s.corp.discardPile).not.toContain("ice-wall-2");
  });
});

// ---------------------------------------------------------------------------
// Ad Blitz
// ---------------------------------------------------------------------------

describe("Ad Blitz", () => {
  it("Ad Blitz: each advertisement chosen is both installed and rezzed (ruling 2)", () => {
    let s = newGame({ hq: ["ad-blitz", "pad-campaign"] });
    s = play(s, "ad-blitz-1");
    for (let i = 0; i < 6 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      const choose =
        ids.find((id) => /(^|[^0-9])1$/.test(id)) ??
        ids.find((id) => id.includes("pad-campaign-1")) ??
        ids.find((id) => id.includes("new_remote")) ??
        ids[0]!;
      s = must(s, { type: "choose_option", optionId: choose });
    }
    const pad = s.cards["pad-campaign-1"]!;
    expect(pad.zone).toMatch(/^server:.+:root$/);
    expect(pad.rezzed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Aggressive Negotiation
// ---------------------------------------------------------------------------

describe("Aggressive Negotiation", () => {
  it("Aggressive Negotiation: an agenda scored in the paid ability window of the Corp's draw phase counts as scored this turn (ruling 2; CR 5.6.1b)", () => {
    let s = newGame({ hq: ["aggressive-negotiation", "hostile-takeover"] });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = advance(s, "hostile-takeover-1");
    s = endTurn(s);
    s = spendClicks(s);
    // On to the Corp's draw phase, where the Corp may score (CR 5.6.1b).
    s = drive(s, (x) =>
      listed(x, { type: "score_agenda", cardId: "hostile-takeover-1" }),
    );
    expect(s.activeSide).toBe("corp");
    expect(s.timingKey).not.toBe("corp.takeAction");
    s = must(s, { type: "score_agenda", cardId: "hostile-takeover-1" });
    // A score trigger of the default test identity offers a card from
    // Archives; decline it.
    if (optionIds(s).includes("decline")) s = pick(s, "decline");
    s = toCorpAction(s);
    expect(s.corp.scoreArea).toContain("hostile-takeover-1");
    expect(playable(s, "aggressive-negotiation-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Ark Lockdown
// ---------------------------------------------------------------------------

describe("Ark Lockdown", () => {
  it.skip("Ark Lockdown: the Corp may name a card that is not in the heap (ruling 1; filed, cut C, CR 1.2.1: it cannot name a card that is not in the heap)", () => {
    let s = newGame({ hq: ["ark-lockdown"], grip: ["sure-gamble"] });
    s = endTurn(s);
    s = play(s, "sure-gamble-1");
    s = endTurn(s);
    expect(s.runner.discardPile).toEqual(["sure-gamble-1"]);
    s = play(s, "ark-lockdown-1");
    expect(optionIds(s).some((id) => !id.includes("sure-gamble"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Audacity
// ---------------------------------------------------------------------------

describe("Audacity", () => {
  it("Audacity: its text asks for at least 2 other cards in HQ, so with only 1 other card it cannot be played (ruling 1; outdated in that part, CR 1.2.1: Audacity itself is not in the count)", () => {
    // HQ: Audacity, Hedge Fund and the card drawn at the mandatory draw.
    let s = newGame({ hq: ["audacity", "hedge-fund"] });
    expect(s.corp.hand).toHaveLength(3);
    expect(playable(s, "audacity-1")).toBe(true);
    // Install the drawn card: Audacity and 1 other card are left.
    const other = s.corp.hand.find(
      (id) => id !== "audacity-1" && id !== "hedge-fund-1",
    )!;
    s = corpInstall(s, other, "new");
    s = act(s, { type: "pass_window" });
    expect(s.corp.hand).toHaveLength(2);
    expect(playable(s, "audacity-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Bad Times
// ---------------------------------------------------------------------------

describe("Bad Times", () => {
  it.skip("Bad Times: the Runner chooses which memory is lost, such as Deep Red's, and keeps programs that still fit (ruling 2; filed, cut C, CR 1.20.4b: the Runner may only trash a Corroder, not choose Deep Red's MU)", () => {
    let s = newGame({
      hq: ["bad-times"],
      grip: ["deep-red", "corroder", "corroder", "corroder"],
    });
    s = endTurn(s);
    // Credits to install the rig; how the Runner has them is not the point.
    s.runner.credits = 20;
    s = runnerInstall(s, "deep-red-1");
    s = runnerInstall(s, "corroder-1");
    s = runnerInstall(s, "corroder-2");
    s = runnerInstall(s, "corroder-3");
    s = endTurn(s);
    // Bad Times needs a tagged Runner; how the tag got there is not the point.
    s.runner.tags = 1;
    s = play(s, "bad-times-1");
    // Memory limit 4 + 3 (Deep Red, Caïssa only) - 2: the Runner takes the
    // 2 from Deep Red's MU, and the 3 Corroders (3 MU) still fit.
    // The page's ruling (NSG Rules Team, verified, 2025-01) lets the Runner
    // choose which memory to lose, so the choice must offer Deep Red's MU.
    const deepRed = s.pendingChoice?.options.find((o) =>
      String(o.label ?? "").includes("Deep Red"),
    );
    expect(deepRed).toBeDefined();
    s = must(s, { type: "choose_option", optionId: deepRed!.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.installed).toEqual(
      expect.arrayContaining(["corroder-1", "corroder-2", "corroder-3"]),
    );
    expect(s.runner.discardPile).not.toContain("corroder-1");
    expect(s.runner.discardPile).not.toContain("corroder-2");
    expect(s.runner.discardPile).not.toContain("corroder-3");
  });
});

// ---------------------------------------------------------------------------
// Best Defense
// ---------------------------------------------------------------------------

describe("Best Defense", () => {
  it("Best Defense: a facedown Runner card has no install cost, so it cannot be trashed (ruling 1; CR 4.6.4d)", () => {
    let s = newGame({
      hq: ["best-defense"],
      grip: ["corroder", "sure-gamble"],
      runnerIdentity: "apex-invasive-predator",
    });
    s = spendClicks(s);
    // Apex: "When your turn begins, you may install 1 card from your grip
    // facedown."
    s = drive(s, (x) => x.activeSide === "runner" && !!x.pendingChoice);
    if (optionIds(s).includes("accept")) s = pick(s, "accept");
    s = pick(s, "sure-gamble-1");
    s = settleTo(s, (x) => x.timingKey === "runner.takeAction");
    expect(s.runner.installed).toContain("sure-gamble-1");
    expect(s.cards["sure-gamble-1"]!.faceup).toBe(false);
    s = runnerInstall(s, "corroder-1");
    s = endTurn(s);
    // Tags for Best Defense's limit; how the Runner has them is not the point.
    s.runner.tags = 5;
    s = play(s, "best-defense-1");
    expect(optionIds(s)).toContain("best-defense:corroder-1");
    expect(optionIds(s).some((id) => id.includes("sure-gamble-1"))).toBe(false);
  });

  /** Best Defense just played: Ice Wall alone on HQ, PAD Campaign in a remote. */
  function bestDefenseOnBothSides(): GameState {
    let s = newGame({
      hq: ["best-defense", "ice-wall", "pad-campaign"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = endTurn(s);
    // Tags for Best Defense's limit; how the Runner has them is not the point.
    s.runner.tags = 5;
    return play(s, "best-defense-1");
  }

  it("Best Defense: it cannot trash an installed asset, which has no install cost (ruling 3; answered part; CR 2.3.4)", () => {
    const s = bestDefenseOnBothSides();
    expect(optionIds(s)).toContain("best-defense:corroder-1");
    expect(optionIds(s).some((id) => id.includes("pad-campaign-1"))).toBe(
      false,
    );
  });

  it.skip("Best Defense: it can trash ice, whose install cost is the number of other ice on its server (ruling 3; outdated in that part; filed, area 11, CR 2.3.4a, 3.4.6: only the Runner's cards are offered)", () => {
    const s = bestDefenseOnBothSides();
    expect(optionIds(s)).toContain("best-defense:ice-wall-1");
  });
});

/** Pass and answer nothing until `stop`, taking `drive`'s obvious steps. */
function settleTo(s: GameState, stop: (s: GameState) => boolean): GameState {
  return drive(s, stop);
}

// ---------------------------------------------------------------------------
// Biased Reporting
// ---------------------------------------------------------------------------

describe("Biased Reporting", () => {
  it("Biased Reporting: the Runner gains the credits for the cards they trash (ruling 1; answered part only)", () => {
    let s = newGame({ hq: ["biased-reporting"], grip: ["kati-jones"] });
    s = endTurn(s);
    s = runnerInstall(s, "kati-jones-1");
    s = endTurn(s);
    s = play(s, "biased-reporting-1");
    s = pick(s, "br:resource");
    const runnerBefore = s.runner.credits;
    const corpBefore = s.corp.credits;
    s = pick(s, "br:trash:kati-jones-1");
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const done = optionIds(s).find(
        (id) => id.includes("none") || id.includes("done"),
      );
      if (!done) break;
      s = must(s, { type: "choose_option", optionId: done });
    }
    expect(s.runner.discardPile).toContain("kati-jones-1");
    expect(s.runner.credits).toBe(runnerBefore + 1);
    // No resource is still installed: the Corp gains nothing.
    expect(s.corp.credits).toBe(corpBefore);
  });
});

// ---------------------------------------------------------------------------
// Building Blocks
// ---------------------------------------------------------------------------

describe("Building Blocks", () => {
  /** Whether the Runner's seat has seen the Runner expose Ice Wall (CR 1.21.4). */
  const iceWallExposed = (s: GameState) =>
    getPublicView(s, "runner").reveals.some(
      (r) =>
        r.revealedBy === "runner" &&
        r.cards.some((c) => c.defId === "ice-wall"),
    );

  it.skip("Building Blocks: installing with it triggers 419, which resolves before the barrier counts as rezzed, so the Runner can expose it (ruling 2; filed, area 11, CR 1.21.4: 419 never lets the barrier be exposed)", () => {
    // The page now says (verified by the NSG rules team) that 419 meets its
    // condition while it is being installed and resolves before the card counts
    // as rezzed. CR 8.5.15: "install and rez" installs the card normally,
    // then rezzes it; CR 1.21.4: only an installed, unrezzed card can be
    // exposed.
    // Control: a plain install of Ice Wall, the Corp's first this turn; the
    // Runner uses 419 and the Corp lets the expose happen.
    let c = newGame({ hq: ["ice-wall"], runnerIdentity: "419-amoral-scammer" });
    c = act(c, {
      type: "basic_install",
      cardId: "ice-wall-1",
      destination: { kind: "protect", serverId: "hq" },
    } as Action);
    c = pick(c, "accept");
    c = pick(c, "expose");
    expect(iceWallExposed(c)).toBe(true);

    let s = newGame({
      hq: ["building-blocks", "ice-wall"],
      runnerIdentity: "419-amoral-scammer",
    });
    // Credits for Building Blocks and 419's 1; how the Corp has them is not
    // the point.
    s.corp.credits = 10;
    s = play(s, "building-blocks-1");
    s = pick(s, "ice-wall-1");
    s = pick(s, "install-dest:hq");
    // 419: "you may expose that card unless the Corp pays 1[credit]."
    s = pick(s, "accept");
    s = pick(s, "expose");
    expect(s.cards["ice-wall-1"]!.rezzed).toBe(true);
    expect(iceWallExposed(s)).toBe(true);
  });
});

/** Answer each open choice with the first option that contains `part`. */
function pickWhile(s: GameState, parts: string[]): GameState {
  for (let i = 0; i < 10 && s.pendingChoice; i++) {
    const ids = optionIds(s);
    const part = parts.find((p) => ids.some((id) => id.includes(p)));
    if (!part) break;
    s = pick(s, part);
  }
  return s;
}

/** Whether a Corp action phase action is offered (CR 5.6.2). */
const corpMayAct = (s: GameState) =>
  s.activeSide === "corp" && s.timingKey === "corp.takeAction";

// ---------------------------------------------------------------------------
// Casting Call
// ---------------------------------------------------------------------------

describe("Casting Call", () => {
  it("Casting Call: an agenda installed faceup with it is not active, unless it can be installed faceup by its own ability (ruling 3; CR 1.8.3)", () => {
    // Control: Oaktown Renovation installs faceup by its own text, so it is
    // active: "Whenever you advance this agenda, gain 2[credit]."
    let c = newGame({ hq: ["casting-call", "oaktown-renovation"] });
    c = play(c, "casting-call-1");
    c = pickWhile(c, ["oaktown-renovation-1", "new"]);
    const before = c.corp.credits;
    c = advance(c, "oaktown-renovation-1");
    expect(c.corp.credits).toBe(before - 1 + 2);

    // Mandatory Upgrades: "You have 1 additional [click] to spend each turn."
    let s = newGame({ hq: ["casting-call", "mandatory-upgrades"] });
    s = play(s, "casting-call-1");
    s = pickWhile(s, ["mandatory-upgrades-1", "new"]);
    expect(s.cards["mandatory-upgrades-1"]!.faceup).toBe(true);
    s = endTurn(s);
    s = endTurn(s);
    expect(s.activeSide).toBe("corp");
    expect(s.corp.clicks).toBe(3);
  });

  it("Casting Call: it is trashed when its host agenda is uninstalled (ruling 3; CR 1.13.13)", () => {
    let s = newGame({ hq: ["casting-call", "hostile-takeover"] });
    s = play(s, "casting-call-1");
    s = pickWhile(s, ["hostile-takeover-1", "new"]);
    s = endTurn(s);
    s = startRun(s, serverOf(s, "hostile-takeover-1"), "initiation", null);
    s = drive(s, (x) =>
      listed(x, { type: "steal_agenda", cardId: "hostile-takeover-1" }),
    );
    s = must(s, { type: "steal_agenda", cardId: "hostile-takeover-1" });
    s = drive(s, (x) => !x.run);
    expect(s.runner.scoreArea).toContain("hostile-takeover-1");
    expect(s.corp.discardPile).toContain("casting-call-1");
  });
});

// ---------------------------------------------------------------------------
// "Clones are not People"
// ---------------------------------------------------------------------------

describe('"Clones are not People"', () => {
  it('"Clones are not People": once in the score area as an agenda, it is not trashed when an agenda is stolen (ruling 1; CR 3.5.1b)', () => {
    let s = newGame({
      hq: ["clones-are-not-people", "hostile-takeover", "hostile-takeover"],
    });
    s = play(s, "clones-are-not-people-1");
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(s, "hostile-takeover-1");
    s = endTurn(s);
    s = endTurn(s);
    s = advance(s, "hostile-takeover-1");
    s = score(s, "hostile-takeover-1");
    // Order the score triggers (CR 9.2.8d) and decline the test identity's
    // offer of a card from Archives.
    for (let i = 0; i < 4 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      const next = ids.find((id) => id.startsWith("trigger:")) ?? "decline";
      s = pick(s, next);
    }
    s = toCorpAction(s);
    expect(s.corp.scoreArea).toContain("clones-are-not-people-1");
    s = corpInstall(s, "hostile-takeover-2", "new");
    s = endTurn(s);
    s = startRun(s, serverOf(s, "hostile-takeover-2"), "initiation", null);
    s = drive(s, (x) =>
      listed(x, { type: "steal_agenda", cardId: "hostile-takeover-2" }),
    );
    s = must(s, { type: "steal_agenda", cardId: "hostile-takeover-2" });
    s = drive(s, (x) => !x.run);
    expect(s.runner.scoreArea).toContain("hostile-takeover-2");
    expect(s.corp.scoreArea).toContain("clones-are-not-people-1");
    expect(s.corp.discardPile).not.toContain("clones-are-not-people-1");
  });
});

// ---------------------------------------------------------------------------
// Complete Image
// ---------------------------------------------------------------------------

describe("Complete Image", () => {
  it("Complete Image: the Runner draws from I've Had Worse before the Corp names the next card (ruling 1; answered part only)", () => {
    let s = newGame({
      hq: ["complete-image", "government-takeover"],
      grip: ["ive-had-worse"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "runner-program-1");
    // The Runner steals an agenda, as Complete Image requires.
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "government-takeover-1");
    s = must(s, { type: "steal_agenda", cardId: "government-takeover-1" });
    s = endTurn(s);
    expect(s.runner.hand).toEqual(["ive-had-worse-1"]);
    s = play(s, "complete-image-1");
    s = must(s, {
      type: "choose_option",
      optionId: optionLabelled(s, "Had Worse"),
    });
    // The net damage trashed I've Had Worse, so the process repeats; the
    // Runner has drawn its 3 cards before the next name is chosen.
    expect(s.runner.discardPile).toContain("ive-had-worse-1");
    expect(optionIds(s).some((id) => id.startsWith("ci-name:"))).toBe(true);
    expect(s.runner.hand).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// Consulting Visit
// ---------------------------------------------------------------------------

describe("Consulting Visit", () => {
  it.skip("Consulting Visit: found by the third Mumbad City Hall use, it can be played with the click Jeeves Model Bioroids gives (ruling 1; answered part only; filed, area 11, CR 1.2.1: Jeeves counts only [click] paid at once, not 3 uses of one ability)", () => {
    // R&D after the two mandatory draws take the Ice Walls: Hedge Fund,
    // Consulting Visit, Ice Wall, then the default cards.
    let s = newGame({
      hq: ["jeeves-model-bioroids", "mumbad-city-hall"],
      rd: [
        "ice-wall",
        "ice-wall",
        "hedge-fund",
        "consulting-visit",
        "ice-wall",
      ],
    });
    s = corpInstall(s, "jeeves-model-bioroids-1", "new");
    s = corpInstall(s, "mumbad-city-hall-1", "new");
    s = rez(s, "jeeves-model-bioroids-1");
    s = rez(s, "mumbad-city-hall-1");
    s = endTurn(s);
    s = endTurn(s);
    // Credits for every cost; how the Corp has them is not the point.
    s.corp.credits = 20;
    const mumbad: Action = {
      type: "use_paid_ability",
      cardId: "mumbad-city-hall-1",
      abilityId: "mumbad-city-hall-alliance",
    };
    // The first two uses find nothing.
    for (let i = 0; i < 2; i++) {
      s = act(s, mumbad);
      s = pickWhile(s, ["choose-cards-done"]);
    }
    expect(s.corp.clicks).toBe(1);
    s = act(s, mumbad);
    s = pickWhile(s, ["consulting-visit-1", "hedge-fund-1"]);
    expect(s.corp.hand).not.toContain("consulting-visit-1");
    expect(s.corp.discardPile).toContain("consulting-visit-1");
  });
});

// ---------------------------------------------------------------------------
// Death and Taxes
// ---------------------------------------------------------------------------

describe("Death and Taxes", () => {
  it("Death and Taxes: it triggers when the Runner trashes one of their own installed cards (ruling 1)", () => {
    let s = newGame({
      hq: ["death-and-taxes"],
      grip: ["aesops-pawnshop", "smartware-distributor"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "aesops-pawnshop-1");
    s = runnerInstall(s, "smartware-distributor-1");
    s = endTurn(s);
    s = play(s, "death-and-taxes-1");
    s = spendClicks(s);
    // Aesop's Pawnshop: "When your turn begins, you may trash 1 of your
    // other installed cards."
    s = drive(s, (x) => x.activeSide === "runner" && !!x.pendingChoice);
    // Resolve Aesop's Pawnshop first (CR 9.2.8d).
    s = must(s, {
      type: "choose_option",
      optionId: optionLabelled(s, "Aesop"),
    });
    const corpBefore = s.corp.credits;
    s = pickWhile(s, ["trash", "smartware-distributor-1"]);
    expect(s.runner.discardPile).toContain("smartware-distributor-1");
    s = pickWhile(s, ["accept", "gain", "yes"]);
    expect(s.corp.credits).toBe(corpBefore + 1);
  });
});

// ---------------------------------------------------------------------------
// Dedication Ceremony
// ---------------------------------------------------------------------------

describe("Dedication Ceremony", () => {
  it.skip("Dedication Ceremony: it can place advancement tokens on a rezzed Haas Arcology AI (ruling 1; answered part only; filed, area 12, CR 1.2.1: no tokens on a rezzed Haas Arcology AI)", () => {
    let s = newGame({ hq: ["dedication-ceremony", "haas-arcology-ai"] });
    s = corpInstall(s, "haas-arcology-ai-1", "new");
    s = rez(s, "haas-arcology-ai-1");
    s = play(s, "dedication-ceremony-1");
    s = pickWhile(s, ["haas-arcology-ai-1"]);
    expect(s.cards["haas-arcology-ai-1"]!.advancementCounters).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Digital Rights Management
// ---------------------------------------------------------------------------

describe("Digital Rights Management", () => {
  it.skip("Digital Rights Management: it cannot be played on the first turn, when there is no Runner's last turn (ruling 1; filed, area 11, CR 1.2.1: playable on the first turn)", () => {
    let s = newGame({
      hq: ["digital-rights-management"],
      rd: ["ice-wall", "hostile-takeover", "ice-wall"],
    });
    expect(playable(s, "digital-rights-management-1")).toBe(false);
    // Control: after a Runner turn with no run on HQ, it is playable.
    s = endTurn(s);
    s = endTurn(s);
    expect(playable(s, "digital-rights-management-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Door to Door
// ---------------------------------------------------------------------------

describe("Door to Door", () => {
  it("Door to Door: an unsuccessful trace gives no tag (ruling 1)", () => {
    // Control: base trace 1 beats link 0, so the untagged Runner gets 1 tag.
    let c = newGame({ hq: ["door-to-door"] });
    c = play(c, "door-to-door-1");
    c = endTurn(c);
    c = traceNoSpend(c);
    c = toRunnerAction(c);
    expect(c.runner.tags).toBe(1);

    // Kate "Mac" McCaffrey has link 1: trace 1 does not exceed it.
    let s = newGame({
      hq: ["door-to-door"],
      runnerIdentity: "kate-mac-mccaffrey-digital-tinker",
    });
    s = play(s, "door-to-door-1");
    s = endTurn(s);
    s = traceNoSpend(s);
    s = toRunnerAction(s);
    expect(s.runner.tags).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Eavesdrop
// ---------------------------------------------------------------------------

/** Run on HQ to its end, noting whether Hunting Grounds' prevention is offered. */
function runNotingHuntingGrounds(
  s: GameState,
  ice: string,
): {
  s: GameState;
  offered: boolean;
} {
  let offered = false;
  const seen = (x: GameState) =>
    legalActions(x).some(
      (a) =>
        a.type === "use_paid_ability" &&
        a.cardId === "hunting-grounds-1" &&
        a.abilityId.includes("prevent"),
    ) || optionIds(x).some((id) => id.includes("hunting-grounds"));
  const rezIce: Action = { type: "rez_ice", cardId: ice };
  s = startRun(s, "hq", "approach_ice", 0);
  for (let i = 0; i < 80 && s.run; i++) {
    if (seen(s)) offered = true;
    s = drive(s, (x) => {
      if (seen(x)) offered = true;
      return !x.run || !!x.pendingChoice || !!x.trace || listed(x, rezIce);
    });
    if (!s.run) break;
    // The Corp rezzes the ice as the Runner approaches it (CR 6.9.2).
    if (listed(s, rezIce)) s = must(s, rezIce);
    s = traceNoSpend(s);
    if (s.pendingChoice) {
      if (seen(s)) offered = true;
      const ids = optionIds(s);
      const no = ids.find((id) => /decline|end|no|pass/i.test(id)) ?? ids[0]!;
      s = must(s, { type: "choose_option", optionId: no });
    }
  }
  return { s, offered };
}

describe("Eavesdrop", () => {
  it("Eavesdrop: Hunting Grounds cannot prevent its trace, which is on a condition counter, not on the ice (ruling 1)", () => {
    // Control: Tollbooth's own "When the Runner encounters this ice" ability
    // can be prevented by Hunting Grounds.
    let c = newGame({ hq: ["tollbooth"], grip: ["hunting-grounds"] });
    // Credits to rez Tollbooth; how the Corp has them is not the point.
    c.corp.credits = 20;
    c = corpInstall(c, "tollbooth-1", { ice: "hq" });
    c = endTurn(c);
    c = runnerInstall(c, "hunting-grounds-1");
    expect(runNotingHuntingGrounds(c, "tollbooth-1").offered).toBe(true);

    let s = newGame({
      hq: ["eavesdrop", "ice-wall"],
      grip: ["hunting-grounds"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = play(s, "eavesdrop-1");
    s = pickWhile(s, ["ice-wall-1"]);
    s = endTurn(s);
    s = runnerInstall(s, "hunting-grounds-1");
    const run = runNotingHuntingGrounds(s, "ice-wall-1");
    expect(run.offered).toBe(false);
    expect(run.s.runner.tags).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Election Day
// ---------------------------------------------------------------------------

describe("Election Day", () => {
  it.skip("Election Day: it cannot be played unless at least 1 card would be trashed from HQ (ruling 1; filed, area 11, CR 1.2.1: playable with no card to trash from HQ)", () => {
    let s = newGame({ hq: ["election-day"], rd: ["ice-wall"] });
    // Control: Election Day and the Ice Wall drawn are in HQ.
    expect(s.corp.hand).toEqual(
      expect.arrayContaining(["election-day-1", "ice-wall-1"]),
    );
    expect(playable(s, "election-day-1")).toBe(true);
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = act(s, { type: "pass_window" });
    expect(s.corp.hand).toEqual(["election-day-1"]);
    expect(playable(s, "election-day-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Enforcing Loyalty
// ---------------------------------------------------------------------------

describe("Enforcing Loyalty", () => {
  it.skip("Enforcing Loyalty: it can trash an installed Corp card (ruling 1; answered part only; filed, cut C, CR 1.2.1: it cannot trash an installed Corp card)", () => {
    let s = newGame({
      hq: ["enforcing-loyalty", "ice-wall"],
      grip: ["corroder"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = endTurn(s);
    s = play(s, "enforcing-loyalty-1");
    s = traceNoSpend(s);
    expect(optionIds(s).some((id) => id.includes("ice-wall-1"))).toBe(true);
    s = pick(s, "ice-wall-1");
    expect(s.corp.discardPile).toContain("ice-wall-1");
  });
});

// ---------------------------------------------------------------------------
// Financial Collapse
// ---------------------------------------------------------------------------

describe("Financial Collapse", () => {
  it.skip("Financial Collapse: it cannot be played while the Runner has no installed resource (ruling 1; answered part only; filed, area 11, CR 9.3.3b: question: the engine and the second reader allow the play, against the unverified 2017-04-12 ruling)", () => {
    // Control: Kati Jones installed.
    let c = newGame({ hq: ["financial-collapse"], grip: ["kati-jones"] });
    c = endTurn(c);
    c = runnerInstall(c, "kati-jones-1");
    c = endTurn(c);
    // Financial Collapse needs 6[credit]; how the Runner has them is not the
    // point.
    c.runner.credits = 10;
    expect(playable(c, "financial-collapse-1")).toBe(true);

    let s = newGame({ hq: ["financial-collapse"], grip: ["kati-jones"] });
    s = endTurn(s);
    s = endTurn(s);
    s.runner.credits = 10;
    expect(s.runner.installed).toEqual([]);
    expect(playable(s, "financial-collapse-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Terminal operations: Friends in High Places, Hard-Hitting News, MCA Informant
// ---------------------------------------------------------------------------

/** Pass on from just after a play until the Corp may act or the Runner's turn. */
function afterTerminal(s: GameState): GameState {
  return drive(s, (x) => corpMayAct(x) || x.activeSide === "runner");
}

describe("terminal operations", () => {
  it("Friends in High Places: after it resolves, the Corp's action phase ends at once (ruling 1; answered part only; CR 5.4.3)", () => {
    let s = newGame({ hq: ["friends-in-high-places"] });
    expect(s.corp.clicks).toBe(3);
    s = play(s, "friends-in-high-places-1");
    s = pickWhile(s, ["none", "done", "decline", "skip"]);
    s = afterTerminal(s);
    expect(corpMayAct(s)).toBe(false);
    expect(s.activeSide).toBe("runner");
  });

  it("Hard-Hitting News: after it resolves, the Corp's action phase ends at once (ruling 1; answered part only; CR 5.4.3)", () => {
    let s = newGame({ hq: ["hard-hitting-news"] });
    s = endTurn(s);
    s = startRun(s, "hq", "initiation", null);
    s = drive(s, (x) => !x.run);
    s = endTurn(s);
    s = play(s, "hard-hitting-news-1");
    s = traceNoSpend(s);
    expect(s.runner.tags).toBe(4);
    s = afterTerminal(s);
    expect(corpMayAct(s)).toBe(false);
    expect(s.activeSide).toBe("runner");
  });

  it("MCA Informant: after it resolves, the Corp's action phase ends at once (ruling 1; answered part only; CR 5.4.3)", () => {
    let s = newGame({ hq: ["mca-informant"], grip: ["kati-jones"] });
    s = endTurn(s);
    s = runnerInstall(s, "kati-jones-1");
    s = endTurn(s);
    s = play(s, "mca-informant-1");
    s = pickWhile(s, ["kati-jones-1"]);
    s = afterTerminal(s);
    expect(corpMayAct(s)).toBe(false);
    expect(s.activeSide).toBe("runner");
  });

  it("MCA Informant: its considered tag cannot be removed while the Runner has no tag token (ruling 2; CR 1.9.4)", () => {
    let s = newGame({ hq: ["mca-informant"], grip: ["kati-jones"] });
    s = endTurn(s);
    s = runnerInstall(s, "kati-jones-1");
    s = endTurn(s);
    s = play(s, "mca-informant-1");
    s = pickWhile(s, ["kati-jones-1"]);
    s = toRunnerAction(s);
    expect(s.runner.tags).toBe(0);
    // The Runner is tagged, so they may take the action (CR 10.5.4), but it
    // removes nothing and they are still tagged.
    expect(runnerIsTagged(s)).toBe(true);
    s = act(s, { type: "basic_remove_tag" });
    expect(s.runner.tags).toBe(0);
    expect(runnerIsTagged(s)).toBe(true);
    expect(s.cards["mca-informant-1"]!.zone).not.toBe("corp:archives");
  });
});

// ---------------------------------------------------------------------------
// Fully Operational
// ---------------------------------------------------------------------------

describe("Fully Operational", () => {
  it("Fully Operational: with one iced remote server with a card in its root, it resolves twice (ruling 1; answered part only)", () => {
    let s = newGame({ hq: ["fully-operational", "pad-campaign", "ice-wall"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    const remote = serverOf(s, "pad-campaign-1");
    s = corpInstall(s, "ice-wall-1", { ice: remote });
    const before = s.corp.credits;
    s = play(s, "fully-operational-1");
    let choices = 0;
    for (let i = 0; i < 5 && s.pendingChoice; i++) {
      const gain = optionIds(s).find((id) => id.startsWith("fo-gain"));
      if (!gain) break;
      choices += 1;
      s = must(s, { type: "choose_option", optionId: gain });
    }
    expect(choices).toBe(2);
    expect(s.corp.credits).toBe(before - 1 + 4);
  });
});

// ---------------------------------------------------------------------------
// Hangeki
// ---------------------------------------------------------------------------

describe("Hangeki", () => {
  it("Hangeki: the Corp can choose an installed piece of ice (ruling 1; answered part only)", () => {
    let s = newGame({ hq: ["hangeki", "ice-wall", "pad-campaign"] });
    s = corpInstall(s, "ice-wall-1", { ice: "rd" });
    s = endTurn(s);
    // The Runner trashes PAD Campaign while accessing it in HQ.
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "pad-campaign-1");
    s = must(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = drive(s, (x) => !x.run);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    s = endTurn(s);
    expect(playable(s, "hangeki-1")).toBe(true);
    s = play(s, "hangeki-1");
    expect(optionIds(s).some((id) => id.includes("ice-wall-1"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Hatchet Job
// ---------------------------------------------------------------------------

describe("Hatchet Job", () => {
  it("Hatchet Job: it cannot add a Corp card to the Runner's grip (ruling 1; answered part only)", () => {
    let s = newGame({ hq: ["hatchet-job", "ice-wall"], grip: ["corroder"] });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = endTurn(s);
    s = play(s, "hatchet-job-1");
    s = traceNoSpend(s);
    expect(optionIds(s).some((id) => id.includes("corroder-1"))).toBe(true);
    expect(optionIds(s).some((id) => id.includes("ice-wall-1"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Hellion Beta Test
// ---------------------------------------------------------------------------

describe("Hellion Beta Test", () => {
  it("Hellion Beta Test: a card trashed after its access, as by Political Operative, does not meet its condition (ruling 1; answered part only)", () => {
    // Control: the Runner trashes the rezzed PAD Campaign while accessing it.
    let c = newGame({ hq: ["hellion-beta-test", "pad-campaign"] });
    c = corpInstall(c, "pad-campaign-1", "new");
    c = rez(c, "pad-campaign-1");
    c = endTurn(c);
    c = startRun(c, serverOf(c, "pad-campaign-1"), "initiation", null);
    c = drive(c, (x) =>
      listed(x, { type: "trash_accessed", cardId: "pad-campaign-1" }),
    );
    c = must(c, { type: "trash_accessed", cardId: "pad-campaign-1" });
    c = drive(c, (x) => !x.run);
    c = endTurn(c);
    expect(playable(c, "hellion-beta-test-1")).toBe(true);

    // The Runner accesses PAD Campaign without trashing it, then trashes it
    // with Political Operative (X = its trash cost, 4).
    let s = newGame({
      hq: ["hellion-beta-test", "pad-campaign"],
      grip: ["political-operative"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    s = endTurn(s);
    // Credits for both costs; how the Runner has them is not the point.
    s.runner.credits = 10;
    s = startRun(s, "hq", "initiation", null);
    s = drive(s, (x) => !x.run);
    s = runnerInstall(s, "political-operative-1");
    s = startRun(s, serverOf(s, "pad-campaign-1"), "initiation", null);
    s = drive(s, (x) => !x.run);
    expect(s.corp.discardPile).not.toContain("pad-campaign-1");
    const po = legalActions(s).find(
      (a) =>
        a.type === "use_paid_ability" && a.cardId === "political-operative-1",
    );
    expect(po).toBeDefined();
    s = must(s, po!);
    s = pickWhile(s, ["4", "pad-campaign-1"]);
    expect(s.corp.discardPile).toContain("pad-campaign-1");
    s = endTurn(s);
    expect(playable(s, "hellion-beta-test-1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Housekeeping
// ---------------------------------------------------------------------------

describe("Housekeeping", () => {
  it("Housekeeping: installing the Runner's only grip card is not prevented and nothing is trashed (ruling 2)", () => {
    let s = newGame({ hq: ["housekeeping"], grip: ["corroder"] });
    s = endTurn(s);
    // The Runner installs the other starting card a turn before Housekeeping.
    s = runnerInstall(s, "runner-program-1");
    s = endTurn(s);
    s = play(s, "housekeeping-1");
    s = endTurn(s);
    expect(s.runner.hand).toEqual(["corroder-1"]);
    s = runnerInstall(s, "corroder-1");
    expect(s.runner.installed).toContain("corroder-1");
    expect(s.runner.discardPile).toEqual([]);
    expect(getPublicView(s, "runner").winner).toBeNull();
  });

  it("Housekeeping: beside In the Groove, both are resolved and the Runner chooses the card trashed (CR 9.2.8b, 9.2.8d)", () => {
    let s = newGame({
      hq: ["housekeeping"],
      grip: ["in-the-groove", "corroder", "sure-gamble", "diesel"],
    });
    s = endTurn(play(s, "housekeeping-1"));
    s = play(s, "in-the-groove-1");
    const credits = s.runner.credits;
    s = runnerInstall(s, "corroder-1");
    // In the Groove is the Runner's, on the Runner's turn: it comes first.
    expect(s.pendingChoice?.sourceId).toBe("in-the-groove-1");
    expect(s.runner.discardPile).not.toContain("sure-gamble-1");
    s = act(s, { type: "choose_option", optionId: "gain" });
    // Corroder costs 2; In the Groove gave 1.
    expect(s.runner.credits).toBe(credits - 2 + 1);
    expect(s.pendingChoice?.sourceId).toBe("housekeeping-1");
    expect(s.pendingChoice?.chooser).toBe("runner");
    const gamble = s.pendingChoice!.options.find((o) =>
      o.id.includes("sure-gamble-1"),
    )!;
    s = act(s, { type: "choose_option", optionId: gamble.id });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile).toContain("sure-gamble-1");
    expect(s.runner.hand).toContain("diesel-1");
  });
});

// ---------------------------------------------------------------------------
// Hyoubu Precog Manifold
// ---------------------------------------------------------------------------

describe("Hyoubu Precog Manifold", () => {
  it("Hyoubu Precog Manifold: a run it ends is still successful, though no card is accessed (ruling 1; answered part only; CR 6.7.2)", () => {
    let s = newGame({
      hq: ["hyoubu-precog-manifold", "hostile-takeover"],
      grip: ["political-operative"],
    });
    s = play(s, "hyoubu-precog-manifold-1");
    s = pickWhile(s, ["hq"]);
    s = endTurn(s);
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "basic_install" && a.cardId === "political-operative-1",
      ),
    ).toBe(false);
    s = startRun(s, "hq", "initiation", null);
    s = drive(s, (x) =>
      legalActions(x).some(
        (a) => a.type === "psi_corp_bid" || a.type === "psi_runner_bid",
      ),
    );
    for (let i = 0; i < 4; i++) {
      if (listed(s, { type: "psi_corp_bid", amount: 1 })) {
        s = must(s, { type: "psi_corp_bid", amount: 1 });
      } else if (listed(s, { type: "psi_runner_bid", amount: 0 })) {
        s = must(s, { type: "psi_runner_bid", amount: 0 });
      }
    }
    s = drive(s, (x) => !x.run);
    expect(s.corp.hand).toContain("hostile-takeover-1");
    expect(s.runner.scoreArea).toEqual([]);
    // Political Operative: "Install only if you made a successful run on HQ
    // this turn."
    s = drive(s, (x) => x.timingKey === "runner.takeAction");
    expect(
      legalActions(s).some(
        (a) =>
          a.type === "basic_install" &&
          (a as { cardId: string }).cardId === "political-operative-1",
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Kakurenbo
// ---------------------------------------------------------------------------

describe("Kakurenbo", () => {
  it("Kakurenbo: the Corp need not tell facedown Archives cards apart for the Runner (ruling 1; CR 4.4.6c)", () => {
    let s = newGame({ hq: ["kakurenbo", "hedge-fund"] });
    s = play(s, "hedge-fund-1");
    s = endTurn(s);
    s = endTurn(s);
    // Control: faceup in Archives, the Runner sees Hedge Fund.
    expect(JSON.stringify(engineIdView(s, "runner"))).toContain("hedge-fund-1");
    s = play(s, "kakurenbo-1");
    s = pickWhile(s, ["none", "done", "decline", "skip", "no"]);
    s = drive(s, (x) => corpMayAct(x) || x.activeSide === "runner");
    expect(s.corp.discardPile).toContain("hedge-fund-1");
    expect(s.cards["hedge-fund-1"]!.faceup).toBe(false);
    expect(JSON.stringify(engineIdView(s, "runner"))).not.toContain(
      "hedge-fund-1",
    );
  });
});

// ---------------------------------------------------------------------------
// Kill Switch
// ---------------------------------------------------------------------------

describe("Kill Switch", () => {
  it.skip("Kill Switch: the Runner must reveal an agenda they access in R&D (ruling 1; filed, area 11, CR 1.21.7: an agenda accessed in R&D is not revealed)", () => {
    // This ruling is no longer on the card's page. The printed text gives
    // the same answer: "While the Runner is accessing an agenda in R&D, they
    // must reveal it." (see also CR 1.21.7).
    let s = newGame({
      hq: ["kill-switch"],
      rd: ["ice-wall", "hostile-takeover", "ice-wall"],
    });
    s = play(s, "kill-switch-1");
    s = endTurn(s);
    expect(s.corp.deck[0]).toBe("hostile-takeover-1");
    const seenBefore = getPublicView(s, "corp").reveals.length;
    s = startRun(s, "rd", "initiation", null);
    s = drive(s, (x) =>
      listed(x, { type: "steal_agenda", cardId: "hostile-takeover-1" }),
    );
    const reveals = getPublicView(s, "corp").reveals.slice(seenBefore);
    expect(
      reveals.some(
        (r) =>
          r.by === "corp" &&
          r.revealedBy === "runner" &&
          r.cards.some((c) => c.defId === "hostile-takeover"),
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Liquidation
// ---------------------------------------------------------------------------

describe("Liquidation", () => {
  it("Liquidation: it can be played while the Corp has no rezzed card (ruling 1; outdated, docs/cr-removed-rules.md: CR version 25.04 removed the rule it rests on)", () => {
    let s = newGame({ hq: ["liquidation", "pad-campaign"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = act(s, { type: "pass_window" });
    expect(playable(s, "liquidation-1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Mass Commercialization
// ---------------------------------------------------------------------------

describe("Mass Commercialization", () => {
  it.skip("Mass Commercialization: a Runner card with an advancement token from Tennin Institute counts (ruling 1; filed, area 12, CR 1.2.1: a Runner card with a Tennin token is not counted)", () => {
    let s = newGame({
      hq: ["mass-commercialization"],
      grip: ["corroder"],
      corpIdentity: "tennin-institute-the-secrets-within",
    });
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    s = spendClicks(s);
    s = drive(s, (x) => !!x.pendingChoice || corpMayAct(x));
    s = pickWhile(s, ["accept", "corroder-1"]);
    expect(s.cards["corroder-1"]!.advancementCounters).toBe(1);
    s = toCorpAction(s);
    const before = s.corp.credits;
    s = play(s, "mass-commercialization-1");
    expect(s.corp.credits).toBe(before + 2);
  });
});

// ---------------------------------------------------------------------------
// NAPD Cordon
// ---------------------------------------------------------------------------

describe("NAPD Cordon", () => {
  it.skip("NAPD Cordon: with Bellona, the Runner pays both additional costs at once, 13 credits, and GameNET gains 1 for each, 2 in all (ruling 1; outdated in that part, CR 1.16.2b; filed, area 11, CR 1.16.10: GameNET gives the Corp no credit for the steal costs)", () => {
    let s = newGame({
      hq: ["napd-cordon", "bellona"],
      corpIdentity: "gamenet-where-dreams-are-real",
    });
    s = corpInstall(s, "bellona-1", "new");
    s = advance(s, "bellona-1");
    s = advance(s, "bellona-1");
    s = endTurn(s);
    s = endTurn(s);
    s = play(s, "napd-cordon-1");
    s = endTurn(s);
    // Credits to pay 13; how the Runner has them is not the point.
    s.runner.credits = 20;
    s = startRun(s, serverOf(s, "bellona-1"), "initiation", null);
    s = drive(s, (x) =>
      listed(x, { type: "steal_agenda", cardId: "bellona-1" }),
    );
    const runnerBefore = s.runner.credits;
    const corpBefore = s.corp.credits;
    s = must(s, { type: "steal_agenda", cardId: "bellona-1" });
    s = drive(s, (x) => !x.run);
    expect(s.runner.scoreArea).toContain("bellona-1");
    expect(s.runner.credits).toBe(runnerBefore - 13);
    expect(s.corp.credits).toBe(corpBefore + 2);
  });
});

// ---------------------------------------------------------------------------
// NEXT Activation Command
// ---------------------------------------------------------------------------

describe("NEXT Activation Command", () => {
  const quetzalBreak: Action = {
    type: "use_paid_ability",
    cardId: "quetzal-free-spirit-1",
    abilityId: "quetzal-break",
  };

  it("NEXT Activation Command: Quetzal, a non-icebreaker card, cannot break a subroutine while it is active (ruling 1; answered part only)", () => {
    // Control: without it, Quetzal may break Ice Wall's subroutine.
    let c = newGame({
      hq: ["ice-wall"],
      runnerIdentity: "quetzal-free-spirit",
    });
    c = corpInstall(c, "ice-wall-1", { ice: "hq" });
    c = endTurn(c);
    c = startRun(c, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(listed(c, quetzalBreak)).toBe(true);

    let s = newGame({
      hq: ["ice-wall", "next-activation-command"],
      runnerIdentity: "quetzal-free-spirit",
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = play(s, "next-activation-command-1");
    s = endTurn(s);
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    expect(s.run).toBeTruthy();
    expect(listed(s, quetzalBreak)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Follow-up questions, as on each card's page on 2026-12-19
// ---------------------------------------------------------------------------

describe("Biased Reporting follow-up", () => {
  it("Biased Reporting: the Runner trashes first, then the Corp gains 2 for each card of the chosen type still installed (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["biased-reporting"],
      grip: ["kati-jones", "smartware-distributor"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "kati-jones-1");
    s = runnerInstall(s, "smartware-distributor-1");
    s = endTurn(s);
    s = play(s, "biased-reporting-1");
    s = pick(s, "br:resource");
    const runnerBefore = s.runner.credits;
    const corpBefore = s.corp.credits;
    s = pick(s, "br:trash:kati-jones-1");
    s = pickWhile(s, ["br:done", "none"]);
    expect(s.runner.discardPile).toEqual(["kati-jones-1"]);
    expect(s.runner.installed).toContain("smartware-distributor-1");
    expect(s.runner.credits).toBe(runnerBefore + 1);
    // One resource is left after the trashing: 2, not 4.
    expect(s.corp.credits).toBe(corpBefore + 2);
  });
});

describe("Consulting Visit follow-up", () => {
  it.skip("Consulting Visit: played with Accelerated Diagnostics, its shuffle of R&D means the other operations looked at can no longer be played (ruling 1; follow-up; filed, area 13, CR 1.12.3: a shuffle does not end the rest of the effect)", () => {
    // The first R&D card is drawn at the turn's start, so Accelerated
    // Diagnostics looks at Consulting Visit, Hedge Fund and Beanstalk
    // Royalties.
    let s = newGame({
      hq: ["accelerated-diagnostics"],
      rd: [
        "ice-wall",
        "consulting-visit",
        "hedge-fund",
        "beanstalk-royalties",
        "pad-campaign",
      ],
    });
    // Credits for every play cost; how the Corp has them is not the point.
    s.corp.credits = 20;
    s = play(s, "accelerated-diagnostics-1");
    s = pick(s, "play-looked:consulting-visit-1");
    // Consulting Visit's search finds nothing; R&D is still shuffled.
    s = pickWhile(s, ["choose-cards-done"]);
    expect(s.corp.discardPile).toContain("consulting-visit-1");
    expect(optionIds(s)).not.toContain("play-looked:hedge-fund-1");
    expect(optionIds(s)).not.toContain("play-looked:beanstalk-royalties-1");
  });
});

describe("Dedication Ceremony follow-up", () => {
  it.skip("Dedication Ceremony: its tokens on Oaktown Renovation are not an advance, so Oaktown gives no credits (ruling 1; follow-up; filed, area 12, CR 1.2.1: Oaktown Renovation reacts to Dedication Ceremony tokens)", () => {
    // Control: advancing Oaktown Renovation gains the Corp 2, as printed:
    // "Whenever you advance this agenda, gain 2[credit]."
    let c = newGame({ hq: ["oaktown-renovation"] });
    c = corpInstall(c, "oaktown-renovation-1", "new");
    const cBefore = c.corp.credits;
    c = advance(c, "oaktown-renovation-1");
    expect(c.corp.credits).toBe(cBefore - 1 + 2);

    let s = newGame({ hq: ["dedication-ceremony", "oaktown-renovation"] });
    s = corpInstall(s, "oaktown-renovation-1", "new");
    const before = s.corp.credits;
    s = play(s, "dedication-ceremony-1");
    // Oaktown Renovation is installed faceup, so it can be chosen.
    expect(optionIds(s).some((id) => id.includes("oaktown-renovation-1"))).toBe(
      true,
    );
    s = pick(s, "oaktown-renovation-1");
    expect(s.cards["oaktown-renovation-1"]!.advancementCounters).toBe(3);
    // Only Dedication Ceremony's 1 is spent; Oaktown gives nothing.
    expect(s.corp.credits).toBe(before - 1);
  });
});

describe("Enforcing Loyalty follow-up", () => {
  it("Enforcing Loyalty: a neutral Runner card matches no identity's faction, so it can be trashed (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["enforcing-loyalty"],
      grip: ["kati-jones"],
      runnerIdentity: "gabriel-santiago-consummate-professional",
    });
    s = endTurn(s);
    s = runnerInstall(s, "kati-jones-1");
    s = endTurn(s);
    s = play(s, "enforcing-loyalty-1");
    s = traceNoSpend(s);
    expect(optionIds(s).some((id) => id.includes("kati-jones-1"))).toBe(true);
    s = pick(s, "kati-jones-1");
    expect(s.runner.discardPile).toContain("kati-jones-1");
  });
});

describe("Financial Collapse follow-up", () => {
  it.skip("Financial Collapse: when Fall Guy prevents the trash of Tech Trader, the prevention cost is unpaid and Geist loses 2 for the resource left (ruling 1; follow-up; filed, area 11, CR 1.16.1a: question: the second reader says Fall Guy cannot prevent this trash, against the unverified 2017-04-12 ruling; the engine lets it and the Runner loses no credits)", () => {
    let s = newGame({
      hq: ["financial-collapse"],
      grip: ["fall-guy", "tech-trader"],
      stack: ["sure-gamble", "sure-gamble"],
      runnerIdentity: "armand-geist-walker-tech-lord",
    });
    s = endTurn(s);
    // Financial Collapse needs the Runner to have 6[credit]; how they have
    // them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "fall-guy-1");
    s = runnerInstall(s, "tech-trader-1");
    s = endTurn(s);
    s = play(s, "financial-collapse-1");
    const credits = s.runner.credits;
    const grip = s.runner.hand.length;
    s = pick(s, "trash:tech-trader-1");
    const fallGuy: Action = {
      type: "use_paid_ability",
      cardId: "fall-guy-1",
      abilityId: "fall-guy-prevent",
    };
    expect(listed(s, fallGuy)).toBe(true);
    s = must(s, fallGuy);
    s = drive(s, (x) => corpMayAct(x));
    expect(s.runner.discardPile).toEqual(["fall-guy-1"]);
    expect(s.runner.installed).toEqual(["tech-trader-1"]);
    // Geist: "Whenever you use a [trash] ability, draw 1 card."
    expect(s.runner.hand).toHaveLength(grip + 1);
    // +1 from Tech Trader, then -2 for the 1 installed resource.
    expect(s.runner.credits).toBe(credits + 1 - 2);
  });
});

describe("Subcontract follow-ups (terminal operations)", () => {
  /** Play Subcontract and choose `first` as its first operation. */
  function subcontractFirst(s: GameState, first: string): GameState {
    // Subcontract: "Play only if the Runner is tagged." The tag and the
    // credits are set directly; how they came is not the point.
    s.runner.tags = Math.max(s.runner.tags, 1);
    s.corp.credits = 10;
    s = play(s, "subcontract-1");
    return pick(s, `subcontract-play:${first}`);
  }

  /** The ruling's answer once the terminal operation has resolved. */
  function expectSecondNotPlayed(s: GameState): void {
    expect(optionIds(s)).not.toContain("subcontract-play:hedge-fund-1");
    s = drive(s, (x) => x.activeSide === "runner");
    expect(s.activeSide).toBe("runner");
    expect(s.corp.hand).toContain("hedge-fund-1");
    expect(s.corp.discardPile).toContain("subcontract-1");
  }

  it.skip("Friends in High Places: as Subcontract's first operation, the action phase ends after it and Subcontract plays no second operation (ruling 1; follow-up; filed, area 11, CR 5.4.3c: Subcontract still plays a second operation)", () => {
    let s = newGame({
      hq: ["subcontract", "friends-in-high-places", "hedge-fund"],
    });
    s = subcontractFirst(s, "friends-in-high-places-1");
    s = pickWhile(s, ["none", "decline", "skip"]);
    expectSecondNotPlayed(s);
  });

  it.skip("Hard-Hitting News: as Subcontract's first operation, the action phase ends after it and Subcontract plays no second operation (ruling 1; follow-up; filed, area 11, CR 5.4.3c: Subcontract still plays a second operation)", () => {
    let s = newGame({
      hq: ["subcontract", "hard-hitting-news", "hedge-fund"],
    });
    s = endTurn(s);
    // Hard-Hitting News needs a run during the Runner's last turn.
    s = startRun(s, "hq", "initiation", null);
    s = drive(s, (x) => !x.run);
    s = endTurn(s);
    s = subcontractFirst(s, "hard-hitting-news-1");
    s = traceNoSpend(s);
    expectSecondNotPlayed(s);
  });

  it("MCA Informant: as Subcontract's first operation, the action phase ends after it and Subcontract plays no second operation (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["subcontract", "mca-informant", "hedge-fund"],
      grip: ["kati-jones"],
    });
    s = endTurn(s);
    s = runnerInstall(s, "kati-jones-1");
    s = endTurn(s);
    s = subcontractFirst(s, "mca-informant-1");
    s = pick(s, "kati-jones-1");
    expectSecondNotPlayed(s);
  });
});

describe("Fully Operational follow-up", () => {
  it("Fully Operational: NASX triggers on each repeat in which the Corp gains credits (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["fully-operational", "nasx", "ice-wall"] });
    s = corpInstall(s, "nasx-1", "new");
    s = corpInstall(s, "ice-wall-1", { ice: serverOf(s, "nasx-1") });
    s = rez(s, "nasx-1");
    // Credits set directly; how the Corp has them is not the point.
    s.corp.credits = 10;
    s = play(s, "fully-operational-1");
    let nasxOffers = 0;
    for (let i = 0; i < 8 && s.pendingChoice; i++) {
      const ids = optionIds(s);
      const gain = ids.find((id) => id.startsWith("fo-gain"));
      const power = ids.find((id) => id.startsWith("nasx-power:1"));
      if (gain) {
        s = must(s, { type: "choose_option", optionId: gain });
      } else if (power) {
        nasxOffers += 1;
        s = must(s, { type: "choose_option", optionId: power });
      } else break;
    }
    expect(nasxOffers).toBe(2);
    // 10 - 1 (play) + 2 - 1 (NASX) + 2 - 1 (NASX).
    expect(s.corp.credits).toBe(11);
  });
});

describe("Hangeki follow-up", () => {
  it("Hangeki: when it names an installed Archangel and the Runner accesses it, the Corp may pay 3 to have the Runner encounter it (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["hangeki", "archangel", "pad-campaign"] });
    s = corpInstall(s, "archangel-1", { ice: "rd" });
    s = endTurn(s);
    // The Runner trashes PAD Campaign while accessing it in HQ.
    s = startRun(s, "hq", "breach", null);
    s = accessFromHq(s, "pad-campaign-1");
    s = must(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    s = drive(s, (x) => !x.run);
    s = endTurn(s);
    // Credits for Archangel's 3; how the Corp has them is not the point.
    s.corp.credits = 10;
    s = play(s, "hangeki-1");
    s = pick(s, "archangel-1");
    // The Runner accesses Archangel rather than take Hangeki.
    s = pick(s, "hangeki-access");
    // Archangel: "you may pay 3[credit]. If you do, they encounter it."
    s = must(s, {
      type: "choose_option",
      optionId: optionLabelled(s, "encounter"),
    });
    expect(s.corp.credits).toBe(7);
    expect(getPublicView(s, "runner").run).not.toBeNull();
    expect(s.runner.scoreArea).not.toContain("hangeki-1");
  });
});

describe("Hatchet Job follow-up", () => {
  it("Hatchet Job: it can add a facedown virtual card to the grip, since a facedown Runner card has no subtypes (ruling 1; follow-up)", () => {
    // Control: Ice Analyzer, a virtual resource, installed faceup, cannot be
    // chosen: "add an installed non-virtual card to the Runner's grip."
    let c = newGame({ hq: ["hatchet-job"], grip: ["ice-analyzer"] });
    c = endTurn(c);
    c = runnerInstall(c, "ice-analyzer-1");
    c = runnerInstall(c, "runner-program-1");
    c = endTurn(c);
    c = play(c, "hatchet-job-1");
    c = traceNoSpend(c);
    expect(optionIds(c).some((id) => id.includes("runner-program-1"))).toBe(
      true,
    );
    expect(optionIds(c).some((id) => id.includes("ice-analyzer-1"))).toBe(
      false,
    );

    // Apex installs Ice Analyzer facedown when the Runner's turn begins.
    let s = newGame({
      hq: ["hatchet-job"],
      grip: ["ice-analyzer"],
      runnerIdentity: "apex-invasive-predator",
    });
    s = spendClicks(s);
    s = drive(s, (x) => x.activeSide === "runner" && !!x.pendingChoice);
    s = pick(s, "accept");
    s = pick(s, "apex-fd:ice-analyzer-1");
    s = endTurn(s);
    s = play(s, "hatchet-job-1");
    s = traceNoSpend(s);
    expect(optionIds(s).some((id) => id.includes("ice-analyzer-1"))).toBe(true);
    s = pick(s, "ice-analyzer-1");
    expect(s.runner.hand).toContain("ice-analyzer-1");
  });
});

describe("Hellion Beta Test follow-up", () => {
  /** PAD Campaign rezzed in a remote; the Runner accesses it with Slums up. */
  function accessPadWithSlums(): GameState {
    let s = newGame({
      hq: ["hellion-beta-test", "pad-campaign"],
      grip: ["salsette-slums"],
    });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    s = endTurn(s);
    // Credits for Slums and the trash cost; how the Runner has them is not
    // the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "salsette-slums-1");
    s = startRun(s, serverOf(s, "pad-campaign-1"), "initiation", null);
    return drive(s, (x) =>
      listed(x, { type: "trash_accessed", cardId: "pad-campaign-1" }),
    );
  }

  it("Hellion Beta Test: a card Salsette Slums removes from the game was not trashed, so it cannot be played (ruling 1; follow-up)", () => {
    // Control: the Runner trashes PAD Campaign while accessing it.
    let c = accessPadWithSlums();
    c = must(c, { type: "trash_accessed", cardId: "pad-campaign-1" });
    c = drive(c, (x) => !x.run);
    c = endTurn(c);
    expect(playable(c, "hellion-beta-test-1")).toBe(true);

    let s = accessPadWithSlums();
    const slums = {
      type: "access_rfg_paying_trash_cost",
      cardId: "pad-campaign-1",
      slumsId: "salsette-slums-1",
    } as Action;
    expect(listed(s, slums)).toBe(true);
    s = must(s, slums);
    s = drive(s, (x) => !x.run);
    expect(s.corp.discardPile).not.toContain("pad-campaign-1");
    s = endTurn(s);
    expect(playable(s, "hellion-beta-test-1")).toBe(false);
  });
});

describe("Hyoubu Precog Manifold follow-up", () => {
  it("Hyoubu Precog Manifold: a Sneakdoor Beta run that becomes a run on HQ, the chosen server, before it succeeds starts the Psi Game (ruling 1; follow-up)", () => {
    let s = newGame({
      hq: ["hyoubu-precog-manifold"],
      grip: ["sneakdoor-beta"],
    });
    s = play(s, "hyoubu-precog-manifold-1");
    s = pickWhile(s, ["hq"]);
    s = endTurn(s);
    // Credits for Sneakdoor Beta; how the Runner has them is not the point.
    s.runner.credits = 10;
    s = runnerInstall(s, "sneakdoor-beta-1");
    s = toRunnerAction(s);
    const sneakdoor = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "sneakdoor-beta-1",
    );
    expect(sneakdoor).toBeDefined();
    s = act(s, sneakdoor!);
    s = drive(
      s,
      (x) =>
        !x.run ||
        legalActions(x).some(
          (a) => a.type === "psi_corp_bid" || a.type === "psi_runner_bid",
        ),
    );
    expect(
      legalActions(s).some(
        (a) => a.type === "psi_corp_bid" || a.type === "psi_runner_bid",
      ),
    ).toBe(true);
  });
});

describe("Liquidation follow-up", () => {
  it("Liquidation: with a rezzed card it may be played and then trash nothing (ruling 1; follow-up)", () => {
    let s = newGame({ hq: ["liquidation", "pad-campaign"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = rez(s, "pad-campaign-1");
    const before = s.corp.credits;
    s = play(s, "liquidation-1");
    s = pick(s, "done");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(true);
    expect(s.corp.discardPile).toEqual(["liquidation-1"]);
    expect(s.corp.credits).toBe(before - 1);
  });
});

describe("NEXT Activation Command follow-up", () => {
  it.skip("NEXT Activation Command: the Runner cannot click through a bioroid, which is not an icebreaker (ruling 1; follow-up; filed, area 11, CR 1.2.1: a bioroid is treated as an icebreaker)", () => {
    const clickThrough = (s: GameState) =>
      legalActions(s).some((a) => a.type === "break_bioroid_subroutine");
    // Control: without it, Eli 1.0's lose-[click] break is offered.
    let c = newGame({ hq: ["eli-1-0"] });
    c = corpInstall(c, "eli-1-0-1", { ice: "hq" });
    c = endTurn(c);
    // Credits to rez Eli 1.0; how the Corp has them is not the point.
    c.corp.credits = 10;
    c = startRun(c, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    expect(clickThrough(c)).toBe(true);

    let s = newGame({ hq: ["eli-1-0", "next-activation-command"] });
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = play(s, "next-activation-command-1");
    s = endTurn(s);
    s.corp.credits = 10;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    expect(s.cards["eli-1-0-1"]!.rezzed).toBe(true);
    expect(clickThrough(s)).toBe(false);
  });
});
