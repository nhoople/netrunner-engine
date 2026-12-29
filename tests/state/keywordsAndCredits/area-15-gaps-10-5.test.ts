/**
 * Tags (CR 10.5) where they meet other rules: who answers first when a tag is
 * taken or removed, "cannot be trashed", facedown resources, being tagged with
 * no tag, a tag that comes too late, and an identity blank for the first tag.
 * Written from the Comprehensive Rules and the printed cards alone.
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
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  serverOf,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const DAILY = "daily-casts-1";
const KATI = "kati-jones-1";
const GAMBLE = "sure-gamble-1";

const optionIds = (s: GameState) => s.pendingChoice?.options.map((o) => o.id);

/** Which cards the Corp is offered to trash with the basic action. */
const trashable = (s: GameState) =>
  legalActions(s).flatMap((a) =>
    a.type === "basic_trash_resource" ? [a.cardId] : [],
  );

/** Resolve the open trace, if one is, with neither player spending credits (CR 10.8). */
function nobodySpends(s: GameState): GameState {
  if (!s.trace) return s;
  s = step(s, { type: "boost_trace", credits: 0 });
  s = step(s, { type: "spend_link", amount: 0 });
  return step(s, { type: "resolve_trace" });
}

/** Run HQ, rezzing Funhouse there, and take its tag to keep running. */
function takeFunhouseTag(s: GameState): GameState {
  s = step(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
  s = walk(s, (x) => !!x.pendingChoice, { rez: ["funhouse-1"] });
  expect(s.pendingChoice!.sourceId).toBe("funhouse-1");
  return step(s, { type: "choose_option", optionId: "unless-pay" });
}

describe("removing a tag with the basic action while cards on both sides watch for it (CR 10.5.4, 9.2.8b, 9.2.8d)", () => {
  const VALENTINA = "valentina-ferreira-carvalho-1";
  const GALLERY = "thunder-art-gallery-1";
  const ANALYTICS = "net-analytics-1";

  /**
   * The Runner's second turn, with 3 credits, 2 clicks, 1 tag from installing
   * Jarogniew Mercs, and Daily Casts in the grip; `resources` are installed.
   */
  function taggedWith(resources: readonly string[], analytics: boolean) {
    let s = newGame({
      hq: ["net-analytics"],
      grip: [
        "valentina-ferreira-carvalho",
        "thunder-art-gallery",
        "daily-casts",
        "jarogniew-mercs",
      ],
    });
    if (analytics) s = rez(corpInstall(s, ANALYTICS, "new"), ANALYTICS);
    s = endTurn(s);
    for (const id of resources) s = runnerInstall(s, id);
    s = toRunnerAction(endTurn(endTurn(s)));
    // The pool is not the subject here: set it so that Daily Casts, lowered
    // by 1 to 2 credits, needs Valentina's credit.
    s.runner.credits = 3;
    s = toRunnerAction(runnerInstall(s, "jarogniew-mercs-1"));
    expect(s.runner.tags).toBe(1);
    expect(s.runner.credits).toBe(3);
    return s;
  }

  it("control: Net Analytics alone lets the Corp draw 1 card when the Runner removes a tag (CR 10.5.4)", () => {
    const { before, state } = takeListed(taggedWith([], true), {
      type: "basic_remove_tag",
    });
    expectStateDelta(before, state, {
      "runner.credits": -2,
      "runner.clicks": -1,
      "runner.tags": { from: 1, to: 0 },
    });
    expect(state.pendingChoice?.chooser).toBe("corp");
    const drawn = takeOffer(state, "Draw 1 card");
    expect(drawn.corp.hand).toHaveLength(before.corp.hand.length + 1);
  });

  it.skip("Valentina Ferreira Carvalho alone pays 1 credit when the Runner removes a tag with the basic action (filed, area 15, CR 10.5.4)", () => {
    const { before, state } = takeListed(taggedWith([VALENTINA], false), {
      type: "basic_remove_tag",
    });
    expect(state.runner.tags).toBe(0);
    expect(state.runner.credits).toBe(before.runner.credits - 2 + 1);
  });

  it.skip("Thunder Art Gallery alone offers the Runner an install when they remove a tag with the basic action (filed, area 15, CR 10.5.4)", () => {
    const s = taggedWith([GALLERY], false);
    s.runner.credits = 4; // enough for Daily Casts, at 2, after the action's 2
    const { state } = takeListed(s, { type: "basic_remove_tag" });
    expect(state.runner.tags).toBe(0);
    expect(state.pendingChoice?.chooser).toBe("runner");
    const after = takeOffer(state, "Daily");
    expect(after.cards[DAILY]!.zone).toBe("runner:installed");
    expect(after.runner.credits).toBe(0);
  });

  it.skip("the Runner answers first: Valentina's credit, then Daily Casts through Thunder Art Gallery for the last 2 credits, and only then the Corp's Net Analytics (filed, area 15, CR 9.2.8b, 9.2.8d)", () => {
    let s = takeListed(taggedWith([VALENTINA, GALLERY], true), {
      type: "basic_remove_tag",
    }).state;
    expect(s.runner.tags).toBe(0);
    expect(s.runner.credits).toBe(1);
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = step(s, optionFor(s, "Valentina Ferreira Carvalho"));
    expect(s.runner.credits).toBe(2);
    s = takeOffer(s, "Daily");
    expect(s.cards[DAILY]!.zone).toBe("runner:installed");
    expect(s.runner.credits).toBe(0);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.sourceId).toBe(ANALYTICS);
  });

  it.skip("the Runner may answer in the other order: with Thunder Art Gallery first they have 1 credit and cannot install Daily Casts, and Valentina still pays after (filed, area 15, CR 9.2.8d)", () => {
    let s = takeListed(taggedWith([VALENTINA, GALLERY], true), {
      type: "basic_remove_tag",
    }).state;
    expect(s.pendingChoice?.chooser).toBe("runner");
    s = step(s, optionFor(s, "Thunder Art Gallery"));
    expect(s.runner.credits).toBe(1);
    expect(JSON.stringify(s.pendingChoice?.options ?? [])).not.toContain(DAILY);
    if (s.pendingChoice?.chooser === "runner") s = declineOffer(s);
    expect(s.cards[DAILY]!.zone).toBe("runner:grip");
    expect(s.runner.credits).toBe(2);
    expect(s.pendingChoice?.chooser).toBe("corp");
  });
});

describe("Jarogniew Mercs cannot be trashed while another resource is installed (CR 1.2.2, 5.2.6g)", () => {
  const MERCS = "jarogniew-mercs-1";
  const trashMercs = {
    type: "basic_trash_resource",
    cardId: MERCS,
  } as const;

  /** The Corp's second turn; Daily Casts and Mercs are installed, and Mercs gave the Runner 1 tag. */
  function corpTurn(): GameState {
    let s = endTurn(newGame({ grip: ["daily-casts", "jarogniew-mercs"] }));
    s = runnerInstall(s, DAILY);
    s = runnerInstall(s, MERCS);
    s = toCorpAction(endTurn(s));
    expect(s.runner.tags).toBe(1);
    expect(s.corp.credits).toBeGreaterThanOrEqual(4);
    return s;
  }

  it("the Corp's basic action does not trash Mercs while Daily Casts is installed (CR 1.2.2)", () => {
    const s = corpTurn();
    const tried = applyAction(s, trashMercs);
    const after = tried.ok ? tried.state : s;
    expect(after.cards[MERCS]!.zone).toBe("runner:installed");
    expect(after.cards[DAILY]!.zone).toBe("runner:installed");
  });

  it("the Corp's list of moves agrees with what the game accepts: Mercs is not offered if choosing it is refused (CR 1.2.2, 5.2.6g)", () => {
    const s = corpTurn();
    expect(trashable(s).includes(MERCS)).toBe(applyAction(s, trashMercs).ok);
  });

  it("control: the Corp may trash Daily Casts, and then Mercs, for a click and 2 credits each (CR 5.2.6g)", () => {
    const first = takeListed(corpTurn(), {
      type: "basic_trash_resource",
      cardId: DAILY,
    });
    expect(first.state.corp.credits).toBe(first.before.corp.credits - 2);
    expect(first.state.corp.clicks).toBe(first.before.corp.clicks - 1);
    expect(first.state.cards[DAILY]!.zone).toBe("runner:heap");
    const second = takeListed(toCorpAction(first.state), trashMercs);
    expect(second.state.corp.credits).toBe(second.before.corp.credits - 2);
    expect(second.state.corp.clicks).toBe(second.before.corp.clicks - 1);
    expect(second.state.cards[MERCS]!.zone).toBe("runner:heap");
  });
});

describe("one tag meets Sebastião Souza Pessoa and Mr. Stone: the player whose turn it is answers first (CR 9.2.8b)", () => {
  const SEBASTIAO = "sebastiao-souza-pessoa-activist-organizer";

  /** The Runner's turn, Funhouse protecting HQ and a grip of exactly Kati Jones and Sure Gamble. */
  function runnerTurn(stone: boolean): GameState {
    let s = newGame({
      runnerIdentity: SEBASTIAO,
      hq: ["mr-stone", "funhouse"],
      grip: ["kati-jones", "sure-gamble"],
    });
    setZone(s, "runner:grip", [KATI, GAMBLE]);
    s.corp.credits = 20; // to rez Mr. Stone and Funhouse; not the subject
    if (stone) s = rez(corpInstall(s, "mr-stone-1", "new"), "mr-stone-1");
    return endTurn(corpInstall(s, "funhouse-1", { ice: "hq" }));
  }

  it("control: without Mr. Stone, the Runner may install Kati Jones for 0 (CR 9.2.8b)", () => {
    const s = takeFunhouseTag(runnerTurn(false));
    const before = snapshot(s);
    const after = takeOffer(s, KATI);
    expect(after.cards[KATI]!.zone).toBe("runner:installed");
    expect(after.runner.credits).toBe(before.runner.credits);
    expect(after.runner.hand).toEqual([GAMBLE]);
  });

  it.skip("on the Runner's turn the Runner may install Kati Jones first, and the 1 meat damage then trashes Sure Gamble (filed, area 15, CR 9.2.8b)", () => {
    let s = takeFunhouseTag(runnerTurn(true));
    expect(s.runner.tags).toBe(1);
    // The Runner is asked before any damage is done: both cards are held.
    expect(s.pendingChoice?.chooser).toBe("runner");
    expect(anyOrder(s.runner.hand)).toEqual([KATI, GAMBLE]);
    s = takeOffer(s, KATI);
    expect(s.cards[KATI]!.zone).toBe("runner:installed");
    expect(s.cards[GAMBLE]!.zone).toBe("runner:heap");
    expect(s.runner.credits).toBe(5);
  });

  it("on the Corp's turn Mr. Stone's damage comes first and trashes Kati Jones, so there is nothing to install (CR 9.2.8b)", () => {
    let s = newGame({
      runnerIdentity: SEBASTIAO,
      hq: ["mr-stone", "sea-source"],
      grip: ["kati-jones"],
    });
    s.corp.credits = 20; // to rez Mr. Stone and play SEA Source; not the subject
    s = rez(corpInstall(s, "mr-stone-1", "new"), "mr-stone-1");
    s = endTurn(s);
    setZone(s, "runner:grip", [KATI]);
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    s = toCorpAction(endTurn(s));
    expect(s.runner.hand).toEqual([KATI]);
    s = nobodySpends(
      step(s, { type: "play_operation", cardId: "sea-source-1" }),
    );
    expect(s.runner.tags).toBe(1);
    expect(s.cards[KATI]!.zone).toBe("runner:heap");
    expect(optionIds(s) ?? []).not.toContain(KATI);
    if (s.pendingChoice) s = declineOffer(s);
    expect(s.cards[KATI]!.zone).toBe("runner:heap");
  });
});

describe("a facedown installed card is not a resource, so the Corp's basic action cannot trash it (CR 8.1.4a, 10.5.3)", () => {
  const WASTELAND = "wasteland-1";

  /** Apex installs `facedown` facedown as their turn begins; then the Corp's turn, the Runner tagged. */
  function corpTurn(
    facedown: "daily-casts" | "sure-gamble",
    wasteland: boolean,
  ): GameState {
    let s = newGame({
      runnerIdentity: "apex-invasive-predator",
      grip: [facedown, "wasteland"],
    });
    s = takeOffer(toTurnBeginChoice(s, "runner"));
    s = toRunnerAction(takeOffer(s, `apex-fd:${facedown}-1`));
    expect(s.cards[`${facedown}-1`]).toMatchObject({
      zone: "runner:installed",
      faceup: false,
    });
    if (wasteland) s = toRunnerAction(runnerInstall(s, WASTELAND));
    s.runner.tags = 1; // how the Runner was tagged is not the subject
    s = toCorpAction(endTurn(s));
    expect(s.corp.credits).toBeGreaterThanOrEqual(2);
    return s;
  }

  it("with Daily Casts facedown and Wasteland faceup, the Corp is offered only Wasteland (CR 8.1.4a, 10.5.3)", () => {
    expect(trashable(corpTurn("daily-casts", true))).toEqual([WASTELAND]);
  });

  it("naming the facedown Daily Casts is refused (CR 8.1.4a, 10.5.3)", () => {
    const r = applyAction(corpTurn("daily-casts", true), {
      type: "basic_trash_resource",
      cardId: DAILY,
    });
    expect(r.ok).toBe(false);
  });

  it("the Corp's list of moves is the same whether the facedown card is Daily Casts or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const moves = (facedown: "daily-casts" | "sure-gamble") =>
      legalActions(corpTurn(facedown, false)).map((a) =>
        JSON.stringify(a).replaceAll(`${facedown}-1`, "the facedown card"),
      );
    expect(anyOrder(moves("daily-casts"))).toEqual(
      anyOrder(moves("sure-gamble")),
    );
  });

  it("control: the Corp may trash the faceup Wasteland, and a facedown Sure Gamble is not offered (CR 10.5.3)", () => {
    const s = corpTurn("sure-gamble", true);
    expect(trashable(s)).toEqual([WASTELAND]);
    const { before, state } = takeListed(s, {
      type: "basic_trash_resource",
      cardId: WASTELAND,
    });
    expect(state.cards[WASTELAND]!.zone).toBe("runner:heap");
    expect(state.corp.credits).toBe(before.corp.credits - 2);
  });

  it("the Corp and a spectator see the same table whether the facedown card is Daily Casts or Sure Gamble (CR 8.1.4a, 10.2.2a)", () => {
    const casts = corpTurn("daily-casts", true);
    const gamble = corpTurn("sure-gamble", true);
    // Each seat names a card by its own opaque ref, which differs by game.
    const seen = (s: GameState, viewer: Viewer) =>
      JSON.stringify(getPublicView(s, viewer)).replace(/obj[0-9a-f]+/g, "card");
    for (const viewer of ["corp", "spectator"] as const) {
      expect(getPublicView(casts, viewer).opponent.installed).toHaveLength(2);
      expect(seen(casts, viewer)).not.toMatch(/daily.casts/i);
      expect(seen(casts, viewer)).toBe(seen(gamble, viewer));
    }
  });

  it("a facedown Daily Casts beside Jarogniew Mercs does not protect them: they can be trashed", () => {
    let s = newGame({
      grip: ["hunting-grounds", "jarogniew-mercs"],
      stack: ["daily-casts", "sure-gamble", "dirty-laundry"],
    });
    s = toRunnerAction(endTurn(s));
    s.runner.credits = 20; // the price of the installs is not the subject
    s = runnerInstall(s, "hunting-grounds-1");
    s = toRunnerAction(
      act(s, {
        type: "use_paid_ability",
        cardId: "hunting-grounds-1",
        abilityId: "hunting-grounds-install",
      }),
    );
    expect(s.cards["daily-casts-1"]).toMatchObject({
      zone: "runner:installed",
      faceup: false,
    });
    s = toRunnerAction(runnerInstall(s, "jarogniew-mercs-1"));
    s = toCorpAction(endTurn(s)); // installing them gave the Runner a tag
    expect(trashable(s)).toEqual(["jarogniew-mercs-1"]);
    s = act(s, { type: "basic_trash_resource", cardId: "jarogniew-mercs-1" });
    expect(s.runner.discardPile).toContain("jarogniew-mercs-1");
  });
});

describe("Paparazzi makes the Runner tagged with no tag, so Harishchandra Ent. shows the grip (CR 9.4.2, 1.2.1)", () => {
  const PAPARAZZI = "paparazzi-1";
  const WATCHERS: readonly Viewer[] = ["corp", "spectator"];
  const grip = (s: GameState, viewer: Viewer) =>
    engineIdView(s, viewer).opponent.revealedHand;

  function runnerTurn(): GameState {
    let s = newGame({
      corpIdentity: "harishchandra-ent-where-youre-the-star",
      hq: ["freelancer", "funhouse"],
      grip: ["paparazzi", "sure-gamble"],
    });
    s.corp.credits = 20; // to rez Funhouse in the control; not the subject
    s = corpInstall(s, "funhouse-1", { ice: "hq" });
    return endTurn(s);
  }

  it("before Paparazzi is installed, neither the Corp nor a spectator sees the grip (CR 10.2.2a)", () => {
    const s = runnerTurn();
    for (const viewer of WATCHERS) {
      expect(grip(s, viewer)).toBeUndefined();
      expect(engineIdView(s, viewer).opponent.handCount).toBe(3);
    }
  });

  it("control: with a real tag, the Corp and a spectator see every card in the grip (CR 10.5.2)", () => {
    const s = takeFunhouseTag(runnerTurn());
    expect(s.runner.tags).toBe(1);
    for (const viewer of WATCHERS)
      expect(anyOrder(grip(s, viewer))).toEqual(anyOrder(s.runner.hand));
  });

  it.skip("with Paparazzi installed and no tag, the Corp and a spectator see every card in the grip (filed, area 15, CR 9.4.2, 1.2.1)", () => {
    const s = toRunnerAction(runnerInstall(runnerTurn(), PAPARAZZI));
    expect(s.runner.tags).toBe(0);
    expect(s.runner.hand).toHaveLength(2);
    for (const viewer of WATCHERS)
      expect(anyOrder(grip(s, viewer))).toEqual(anyOrder(s.runner.hand));
  });

  it("after Freelancer trashes Paparazzi the Runner is not tagged, and the grip is hidden again (CR 9.4.2, 10.2.2a)", () => {
    let s = runnerInstall(runnerTurn(), PAPARAZZI);
    s = toCorpAction(endTurn(s));
    s = step(s, { type: "play_operation", cardId: "freelancer-1" });
    s = walk(s, (x) => !x.pendingChoice, {
      answer: (x) =>
        x.pendingChoice!.options.find((o) => o.id.includes(PAPARAZZI))?.id,
    });
    expect(s.cards[PAPARAZZI]!.zone).toBe("runner:heap");
    expect(s.runner.tags).toBe(0);
    for (const viewer of WATCHERS) expect(grip(s, viewer)).toBeUndefined();
  });
});

describe("a tag given as a run ends is too late for Dedicated Response Team (CR 9.6.5b, 9.4.2)", () => {
  /** The Runner, with 3 cards and `tags` tags, steals Hostile Takeover beside AMAZE Amusements; returns the end of the run. */
  function stealBesideAmaze(tags: 0 | 1) {
    let s = newGame({
      hq: ["dedicated-response-team", "hostile-takeover", "amaze-amusements"],
      grip: ["sure-gamble", "sure-gamble"],
    });
    const team = "dedicated-response-team-1";
    const amaze = "amaze-amusements-1";
    s = rez(corpInstall(s, team, "new"), team);
    s = corpInstall(s, "hostile-takeover-1", "new");
    const server = serverOf(s, "hostile-takeover-1");
    s = rez(corpInstall(s, amaze, { root: server }), amaze);
    s = endTurn(s);
    s.runner.tags = tags; // how they were tagged earlier is not the subject
    const before = snapshot(s);
    expect(before.runner.hand).toHaveLength(3);
    // No `answer`: the walk throws if a choice opens before the run is over.
    s = walk(step(s, { type: "basic_run", serverId: server }), (x) => !x.run);
    expect(s.cards["hostile-takeover-1"]!.zone).toBe("runner:score");
    expect(s.cards[amaze]!.zone).toBe(`server:${server}:root`);
    return s;
  }

  it("a Runner with no tags who steals takes AMAZE Amusements' 2 tags and no meat damage, and the Corp is not asked to order the two (CR 9.6.5b)", () => {
    const s = stealBesideAmaze(0);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.runner.tags).toBe(2);
    expect(s.runner.hand).toHaveLength(3);
  });

  it("control: a Runner already tagged takes the 2 tags and 2 meat damage (CR 9.4.2)", () => {
    const s = stealBesideAmaze(1);
    expect(s.runner.tags).toBe(3);
    expect(s.runner.hand).toHaveLength(1);
  });
});

describe("NBN: Reality Plus counts the turn's first tag, even one taken while it was blank (CR 9.6.5b, 9.3.2b)", () => {
  /** The Corp's second turn: Hostile Takeover has 2 counters, the Runner made a successful run, and Employee Strike is in play if `strike`. */
  function corpTurn(strike: boolean): GameState {
    let s = newGame({
      corpIdentity: "nbn-reality-plus",
      hq: ["hostile-takeover", "sea-source", "sea-source"],
      grip: ["employee-strike"],
    });
    s = corpInstall(s, "hostile-takeover-1", "new");
    s = advance(advance(s, "hostile-takeover-1"), "hostile-takeover-1");
    s = endTurn(s);
    if (strike) s = toRunnerAction(play(s, "employee-strike-1"));
    s = passRun(act(s, { type: "basic_run", serverId: "rd" }));
    return toCorpAction(endTurn(s));
  }
  const seaSource = (s: GameState, copy: 1 | 2) =>
    nobodySpends(
      act(s, { type: "play_operation", cardId: `sea-source-${copy}` }),
    );

  it("a first tag taken under Employee Strike pays nothing, and the second tag, after the strike is over, pays nothing either (CR 9.6.5b, 9.3.2b)", () => {
    let s = corpTurn(true);
    s = seaSource(s, 1);
    expect(s.runner.tags).toBe(1);
    expect(s.pendingChoice).toBeFalsy();
    s = score(s, "hostile-takeover-1");
    expect(s.cards["employee-strike-1"]!.zone).toBe("runner:heap");
    const before = snapshot(s);
    s = seaSource(s, 2);
    expect(s.runner.tags).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(before.corp.credits - 2);
    expect(s.corp.hand).toHaveLength(before.corp.hand.length - 1);
  });

  it("control: without Employee Strike, the first tag gives the Corp 2 credits or 2 cards and the second gives nothing (CR 9.3.2b)", () => {
    let s = seaSource(corpTurn(false), 1);
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(s.pendingChoice?.options).toHaveLength(2);
    const paid = s.corp.credits;
    s = act(s, { type: "choose_option", optionId: "gain2" });
    expect(s.corp.credits).toBe(paid + 2);
    s = score(s, "hostile-takeover-1");
    const before = snapshot(s);
    s = seaSource(s, 2);
    expect(s.runner.tags).toBe(2);
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(before.corp.credits - 2);
  });
});

describe("Acme Consulting's additional tag makes the Runner tagged, so Zona Sul Shipping is trashed (CR 1.9.4, 10.5.2, 9.6.7a)", () => {
  const ZONA = "zona-sul-shipping-1";

  /** The Runner, with Zona Sul Shipping and no tags, encounters Enigma on HQ; `outer` puts an unrezzed Ice Wall outside it. */
  function encounterEnigma(outer: boolean): GameState {
    let s = newGame({
      corpIdentity: "acme-consulting-the-truth-you-need",
      hq: ["enigma", "ice-wall"],
      grip: ["zona-sul-shipping"],
    });
    s = corpInstall(s, "enigma-1", { ice: "hq" });
    if (outer) s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(runnerInstall(endTurn(s), ZONA));
    s = step(s, { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => x.run?.phase === "encounter_ice", {
      rez: ["enigma-1"],
    });
    expect(s.runner.tags).toBe(0);
    return s;
  }

  it.skip("while the Runner encounters the outermost ice, Zona Sul Shipping is trashed, with 0 tags on the Runner (filed, area 15, CR 1.9.4, 9.6.7a)", () => {
    const s = encounterEnigma(false);
    expect(s.cards[ZONA]!.zone).toBe("runner:heap");
    const over = walk(s, (x) => !x.run);
    expect(over.runner.tags).toBe(0);
    expect(over.cards[ZONA]!.zone).toBe("runner:heap");
  });

  it("control: with an unrezzed Ice Wall outside it, Enigma is not the outermost ice and Zona Sul Shipping stays (CR 10.5.2)", () => {
    const s = walk(encounterEnigma(true), (x) => !x.run);
    expect(s.runner.tags).toBe(0);
    expect(s.cards[ZONA]!.zone).toBe("runner:installed");
  });

  it("control: a real tag trashes Zona Sul Shipping (CR 10.5.2, 9.6.7a)", () => {
    let s = newGame({ hq: ["funhouse"], grip: ["zona-sul-shipping"] });
    s.corp.credits = 20; // to rez Funhouse; not the subject
    s = endTurn(corpInstall(s, "funhouse-1", { ice: "hq" }));
    s = takeFunhouseTag(runnerInstall(s, ZONA));
    expect(s.runner.tags).toBe(1);
    expect(s.cards[ZONA]!.zone).toBe("runner:heap");
  });
});
