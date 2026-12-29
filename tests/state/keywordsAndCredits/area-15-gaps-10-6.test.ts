/**
 * Bad publicity (CR 10.6) where it meets other rules: what the Runner may pay
 * and lose with credits in the bad publicity fund, bad publicity removed
 * during an encounter, hosted and additional bad publicity, and the order and
 * number of abilities that watch the Corp take it. Written from the
 * Comprehensive Rules and the printed cards alone.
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
import type { Action, GameState } from "../../../src/index.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import type { GameEvent } from "../../../src/state/types/events.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { ofKind } from "../../helpers/events.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  optionFor,
  passRun,
  play,
  rez,
  runnerInstall,
  score,
  takeListed,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { effectiveAdvancementRequirement } from "../../../src/state/turnAndActions/scoring.js";
import { CR } from "../../../src/timing/labels.js";
import { engineIdView } from "../../helpers/seatView.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const PROFITEERING = "profiteering-1";
const OUTFIT = "the-outfit-family-owned-and-operated";

const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;

/** Score Profiteering, advanced twice in the first Corp turn and once in the second, up to its choice. */
function profiteeringScored(s: GameState): GameState {
  s = corpInstall(s, PROFITEERING, "new");
  s = advance(advance(s, PROFITEERING), PROFITEERING);
  s = toCorpAction(endTurn(s));
  return score(advance(s, PROFITEERING), PROFITEERING);
}

const take = (n: number): Action => ({
  type: "choose_option",
  optionId: `profiteering-${n}`,
});

/** From the Runner's turn, run HQ and rez `ice` on the approach, to the encounter with it. */
function encounter(s: GameState, ice: string): GameState {
  s = step(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
  return walk(s, (x) => x.run?.phase === "encounter_ice", { rez: [ice] });
}

const encounterOver = (x: GameState) => x.run?.phase !== "encounter_ice";

describe("the bad publicity fund pays for link strength in a trace during a run (CR 10.6.2, 10.8.3, 10.8.4)", () => {
  /** Hunter's trace, the Runner with 1 credit and 0 link; stops at its spending step, or after the encounter if none opens. */
  function hunterTrace(bp: number): GameState {
    let s = newGame({ hq: ["hunter"] });
    s = endTurn(corpInstall(s, "hunter-1", { ice: "hq" }));
    // Neither pool is the subject: the fund these fill in the run is.
    s.corp.badPublicity = bp;
    s.runner.credits = 1;
    s = encounter(s, "hunter-1");
    expect(s.badPublicityFund).toBe(bp);
    return walk(s, (x) => !!x.trace || encounterOver(x));
  }
  const spend = (amount: number): Action => ({ type: "spend_link", amount });

  it.skip("with 1 credit in the pool and 2 in the fund, the Runner may spend all 3 to tie Hunter's trace of 3 and take no tag (filed, area 11, CR 10.6.2, 10.8.3, 10.8.4)", () => {
    let s = hunterTrace(2);
    expect(s.trace, "the Runner is asked to spend on the trace").toBeTruthy();
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, spend(3));
    s = walk(step(s, { type: "resolve_trace" }), encounterOver);
    expect(s.runner.tags).toBe(0);
    expect(s.runner.credits).toBe(0);
    expect(s.badPublicityFund).toBe(0);
  });

  it.skip("with 1 credit in the pool and 2 in the fund, the Runner may spend 0 to 3 credits on the trace, and not 4 (filed, area 11, CR 10.6.2, 1.10.3c)", () => {
    let s = hunterTrace(2);
    expect(s.trace, "the Runner is asked to spend on the trace").toBeTruthy();
    s = step(s, { type: "boost_trace", credits: 0 });
    const accepted = [0, 1, 2, 3, 4].filter((n) => applyAction(s, spend(n)).ok);
    expect(accepted).toEqual([0, 1, 2, 3]);
  });

  it("control: when nobody spends, Hunter's trace of 3 beats a link of 0 and gives 1 tag (CR 10.8.4)", () => {
    let s = hunterTrace(2);
    if (s.trace) {
      s = step(s, { type: "boost_trace", credits: 0 });
      s = step(s, spend(0));
      s = walk(step(s, { type: "resolve_trace" }), encounterOver);
    }
    expect(s.runner.tags).toBe(1);
    expect(s.runner.credits).toBe(1);
    expect(s.badPublicityFund).toBe(2);
  });
});

describe("Ireress takes credits from the Runner's pool, not the bad publicity fund (CR 1.10.3b, 10.6.2, 1.2.4)", () => {
  /** The Corp has 3 bad publicity from Profiteering; the Runner, with `credits`, encounters Ireress. */
  function encounterIreress(credits: number): GameState {
    let s = profiteeringScored(newGame({ hq: ["profiteering", "ireress"] }));
    s = corpInstall(step(s, take(3)), "ireress-1", { ice: "hq" });
    s = endTurn(s);
    s.runner.credits = credits; // the pool the subroutines take from
    s = encounter(s, "ireress-1");
    expect(badPublicity(s)).toBe(3);
    expect(s.badPublicityFund).toBe(3);
    return s;
  }

  it("with 1 credit in the pool, 3 subroutines take only that credit, and the fund keeps its 3 (CR 1.10.3b, 1.2.4)", () => {
    const s = walk(encounterIreress(1), encounterOver);
    expect(s.runner.credits).toBe(0);
    expect(s.badPublicityFund).toBe(3);
  });

  it("control: with 5 credits in the pool, 3 subroutines take 3 of them, and the fund keeps its 3 (CR 1.10.3b)", () => {
    const s = walk(encounterIreress(5), encounterOver);
    expect(s.runner.credits).toBe(2);
    expect(s.badPublicityFund).toBe(3);
  });
});

describe("Exposé removes bad publicity in the middle of an encounter that counts it (CR 10.6.3c, 9.8.3d, 9.5.5)", () => {
  const EXPOSE = "expose-1";
  const trashExpose: Action = {
    type: "use_paid_ability",
    cardId: EXPOSE,
    abilityId: "expose-remove-bp",
  };
  const mayTrash = (x: GameState) =>
    legalActions(x).some(
      (a) => a.type === "use_paid_ability" && a.cardId === EXPOSE,
    );

  /** The Corp has 3 bad publicity and a rezzed Exposé with 2 advancement counters; Ireress is on HQ; the Runner's turn, with 5 credits. */
  function ready(): GameState {
    let s = newGame({ hq: ["expose", "ireress"] });
    s.corp.badPublicity = 3; // how the Corp took it is not the subject
    s = corpInstall(s, EXPOSE, "new");
    s = corpInstall(s, "ireress-1", { ice: "hq" });
    s = toCorpAction(endTurn(s));
    s = rez(advance(advance(s, EXPOSE), EXPOSE), EXPOSE);
    s = endTurn(s);
    s.runner.credits = 5; // the pool Ireress takes from
    return s;
  }

  /** The Corp trashes Exposé in the encounter with Ireress. */
  function trashedMidEncounter() {
    const s = walk(encounter(ready(), "ireress-1"), mayTrash);
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.badPublicityFund).toBe(3);
    return takeListed(s, trashExpose).state;
  }

  it("Exposé with 2 advancement counters removes 2 of 3 bad publicity, and the fund keeps its 3 credits for this run (CR 9.5.5, 10.6.3c)", () => {
    const s = trashedMidEncounter();
    expect(s.cards[EXPOSE]!.zone).toBe("corp:archives");
    expect(s.badPublicityFund).toBe(3);
    expect(badPublicity(s)).toBe(1);
  });

  it("Ireress is left with 1 subroutine, so the Runner loses 1 credit and not 3 (CR 9.8.3d)", () => {
    const s = walk(trashedMidEncounter(), encounterOver);
    expect(s.runner.credits).toBe(4);
    expect(s.badPublicityFund).toBe(3);
  });

  it("the Runner's next run puts 1 credit in the fund (CR 10.6.3a, 10.6.3c)", () => {
    let s = walk(trashedMidEncounter(), (x) => !x.run);
    s = step(toRunnerAction(s), { type: "basic_run", serverId: "archives" });
    expect(s.badPublicityFund).toBe(1);
  });

  it("control: if Exposé is not used, Ireress takes 3 credits (CR 9.8.3d)", () => {
    const s = walk(encounter(ready(), "ireress-1"), encounterOver);
    expect(s.runner.credits).toBe(2);
    expect(badPublicity(s)).toBe(3);
  });
});

describe("cards that need the Corp to have at least 1 bad publicity (CR 10.6.1, 9.3.3b)", () => {
  const blackmail: Action = {
    type: "play_event",
    cardId: "blackmail-1",
    serverId: "hq",
  };
  const journalism: Action = {
    type: "basic_install",
    cardId: "investigative-journalism-1",
    destination: { kind: "installed" },
  };
  const isListed = (s: GameState, a: Action) =>
    legalActions(s).some((l) => JSON.stringify(l) === JSON.stringify(a));

  /** Too Big to Fail gave the Corp 1 bad publicity, and Luana Campos is rezzed; the Runner's first turn. */
  function withLuana(): GameState {
    let s = newGame({
      hq: ["too-big-to-fail", "luana-campos"],
      grip: ["blackmail", "investigative-journalism"],
    });
    s = toCorpAction(play(s, "too-big-to-fail-1"));
    s = rez(corpInstall(s, "luana-campos-1", "new"), "luana-campos-1");
    return endTurn(s);
  }
  /** Luana Campos hosts that counter as the Corp's next turn begins; the Runner's second turn. */
  function hosted(): GameState {
    const s = endTurn(
      toCorpAction(takeOffer(toTurnBeginChoice(withLuana(), "corp"))),
    );
    expect(badPublicity(s)).toBe(0);
    return s;
  }
  /** The Corp has no bad publicity; the Runner's first turn, with Corporate Scandal played if `scandal`. */
  function noBadPublicity(scandal: boolean): GameState {
    let s = newGame({
      grip: ["blackmail", "investigative-journalism", "corporate-scandal"],
    });
    s = endTurn(s);
    if (scandal) s = toRunnerAction(play(s, "corporate-scandal-1"));
    expect(badPublicity(s)).toBe(0);
    return s;
  }

  it("Blackmail is refused for that reason, and only cards that ask for it are (CR 9.3.3b)", () => {
    const s = noBadPublicity(false);
    const refused = applyAction(s, blackmail);
    if (refused.ok) throw new Error("Blackmail was played");
    expect(refused.error).toBe("Play requires the Corp to have bad publicity.");
    expect(refused.cites).toEqual([CR.playEvent]);
    expect(
      applyAction(s, { type: "play_event", cardId: "corporate-scandal-1" }).ok,
    ).toBe(true);
  });

  it("NAPD Contract needs 1 more advancement for each bad publicity (CR 1.17.3a, 9.1.8e)", () => {
    const s = corpInstall(
      newGame({ hq: ["napd-contract"] }),
      "napd-contract-1",
      "new",
    );
    const napd = s.cards["napd-contract-1"]!;
    expect(effectiveAdvancementRequirement(s, napd)).toBe(4);
    s.corp.badPublicity = 2;
    expect(effectiveAdvancementRequirement(s, napd)).toBe(6);
  });

  it("control: while the Corp has the 1 bad publicity itself, Blackmail can be played and Investigative Journalism installed (CR 10.6.1)", () => {
    const s = withLuana();
    expect(badPublicity(s)).toBe(1);
    expect(isListed(s, blackmail)).toBe(true);
    expect(isListed(s, journalism)).toBe(true);
  });

  it("while the only bad publicity is hosted on Luana Campos, Blackmail cannot be played (CR 10.6.1, 1.13.3)", () => {
    const s = hosted();
    expect(isListed(s, blackmail)).toBe(false);
    expect(applyAction(s, blackmail).ok).toBe(false);
  });

  it("while the only bad publicity is hosted on Luana Campos, Investigative Journalism cannot be installed (CR 10.6.1, 1.13.3)", () => {
    const s = hosted();
    expect(isListed(s, journalism)).toBe(false);
    expect(applyAction(s, journalism).ok).toBe(false);
  });

  it("control: with no bad publicity and no Corporate Scandal, neither card can be used (CR 9.3.3b)", () => {
    const s = noBadPublicity(false);
    expect(applyAction(s, blackmail).ok).toBe(false);
    expect(applyAction(s, journalism).ok).toBe(false);
  });

  it("Corporate Scandal's additional bad publicity lets the Runner play Blackmail (CR 1.9.4, 9.3.3b)", () => {
    const s = noBadPublicity(true);
    expect(isListed(s, blackmail)).toBe(true);
    expect(step(s, blackmail).run?.attackedServerId).toBe("hq");
  });

  it("Corporate Scandal's additional bad publicity lets the Runner install Investigative Journalism (CR 1.9.4, 9.3.3b)", () => {
    const s = noBadPublicity(true);
    expect(isListed(s, journalism)).toBe(true);
    expect(step(s, journalism).cards["investigative-journalism-1"]!.zone).toBe(
      "runner:installed",
    );
  });
});

describe("Editorial Division and Raymond Flint both answer the same bad publicity: the player whose turn it is goes first (CR 9.2.8b, 9.2.8d)", () => {
  const TRAIL = "public-trail-1";
  const TAKEOVER = "hostile-takeover-1";
  const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

  const seesTrail = (s: GameState, viewer: Viewer) =>
    JSON.stringify(getPublicView(s, viewer)).includes("Public Trail");
  const revealed = (s: GameState, viewer: Viewer) =>
    engineIdView(s, viewer).reveals.flatMap((r) => r.cards.map((c) => c.title));

  /** Editorial Division, Raymond Flint installed, HQ empty and Public Trail in R&D; the Corp takes 1 bad publicity on `turn`'s turn. */
  function taken(turn: "corp" | "runner"): GameState {
    let s = newGame({
      corpIdentity: "editorial-division-ad-nihilum",
      hq: ["hostile-takeover"],
      // The Corp draws the first in each of its turns before the bad publicity.
      rd:
        turn === "corp"
          ? ["pad-campaign", "pad-campaign", "public-trail"]
          : ["pad-campaign", "public-trail"],
      grip: ["raymond-flint", "mining-accident"],
    });
    s = corpInstall(s, TAKEOVER, "new");
    s = advance(s, TAKEOVER);
    s = corpInstall(s, "pad-campaign-1", "new");
    s = runnerInstall(endTurn(s), "raymond-flint-1");
    if (turn === "corp") {
      s = toCorpAction(endTurn(s));
      s = advance(corpInstall(s, "pad-campaign-2", "new"), TAKEOVER);
      expect(s.corp.hand).toEqual([]);
      return score(s, TAKEOVER);
    }
    s = passRun(act(s, { type: "basic_run", serverId: "archives" }));
    s = toRunnerAction(s);
    expect(s.corp.hand).toEqual([]);
    // Mining Accident's 5 credits are more than the Corp has.
    expect(s.corp.credits).toBeLessThan(5);
    return step(s, { type: "play_event", cardId: "mining-accident-1" });
  }

  /** The Corp, asked now, searches R&D and takes Public Trail; checks what each seat sees. */
  function search(s: GameState): GameState {
    expect(s.pendingChoice?.chooser).toBe("corp");
    for (const viewer of VIEWERS) expect(seesTrail(s, viewer)).toBe(false);
    s = step(s, { type: "choose_option", optionId: "search" });
    // Only the Corp sees what the search found, until the card is revealed.
    expect(VIEWERS.filter((v) => seesTrail(s, v))).toEqual(["corp"]);
    s = step(s, optionFor(s, "Public Trail"));
    for (const viewer of VIEWERS)
      expect(revealed(s, viewer)).toEqual(["Public Trail"]);
    expect(s.corp.hand).toEqual([TRAIL]);
    return s;
  }

  /** Play the breach of HQ to its end; returns the cards accessed. */
  function breach(s: GameState): { state: GameState; accessed: string[] } {
    const accessed: string[] = [];
    const state = walk(s, (x) => !x.run || !!x.pendingChoice, {
      record: (x) => {
        const id = x.run?.accessingCardId;
        if (id && !accessed.includes(id)) accessed.push(id);
      },
    });
    return { state, accessed };
  }

  it("on the Corp's turn the Corp searches first, so the breach of HQ that follows accesses Public Trail (CR 9.2.8b)", () => {
    const s = taken("corp");
    expect(badPublicity(s)).toBe(1);
    const { state, accessed } = breach(search(s));
    expect(accessed).toEqual([TRAIL]);
    expect(state.cards[TRAIL]!.zone).toBe("corp:hq");
  });

  it("on the Runner's turn Raymond Flint breaches the empty HQ first, and Public Trail is then added to HQ without being accessed (CR 9.2.8b)", () => {
    const s = taken("runner");
    expect(badPublicity(s)).toBe(1);
    const first = breach(s);
    expect(first.accessed).toEqual([]);
    const { state, accessed } = breach(search(first.state));
    expect(accessed).toEqual([]);
    expect(state.cards[TRAIL]!.zone).toBe("corp:hq");
  });
});

describe("Broadcast Square prevents all of the bad publicity Profiteering would give (CR 9.9.5b, 9.12.2b)", () => {
  const SQUARE = "broadcast-square-1";

  /** The Outfit scores Profiteering and chooses to take 3; the Runner, with 3 credits and 0 link, spends `spent` on Broadcast Square's trace. */
  function traced(spent: 0 | 3): { before: GameState; after: GameState } {
    let s = newGame({
      corpIdentity: OUTFIT,
      hq: ["profiteering", "broadcast-square"],
    });
    s = rez(corpInstall(s, SQUARE, "new"), SQUARE);
    s = corpInstall(s, PROFITEERING, "new");
    s = advance(s, PROFITEERING);
    s = toCorpAction(endTurn(s));
    s = advance(advance(s, PROFITEERING), PROFITEERING);
    s.runner.credits = 3; // exactly enough to tie the trace of 3
    s = score(s, PROFITEERING);
    const before = snapshot(s);
    s = step(s, take(3));
    expect(s.trace).toBeTruthy();
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: spent });
    s = step(s, { type: "resolve_trace" });
    // One trace for all 3 bad publicity, not one for each.
    expect(s.trace).toBeFalsy();
    return { before, after: s };
  }

  it("a successful trace leaves the Corp with no bad publicity and no credits from Profiteering or The Outfit (CR 9.9.5b, 9.12.2b)", () => {
    const { before, after } = traced(0);
    expect(badPublicity(after)).toBe(0);
    expect(after.corp.credits).toBe(before.corp.credits);
    expect(after.runner.credits).toBe(3);
  });

  it("when the Runner spends 3 to beat the trace, the Corp takes 3 bad publicity and gains 15 credits from Profiteering and 3 from The Outfit (CR 9.12.2c)", () => {
    const { before, after } = traced(3);
    expect(badPublicity(after)).toBe(3);
    expect(after.runner.credits).toBe(0);
    expect(after.corp.credits).toBe(before.corp.credits + 18);
  });
});

describe("3 bad publicity taken in one instruction is taken once (CR 9.12.2c)", () => {
  /** The Outfit scores Profiteering against Raymond Flint and takes `n`; every event until the game settles. */
  function scoredAndTook(n: 1 | 3) {
    let s = newGame({
      corpIdentity: OUTFIT,
      hq: ["profiteering"],
      grip: ["raymond-flint"],
    });
    s = corpInstall(s, PROFITEERING, "new");
    s = advance(advance(s, PROFITEERING), PROFITEERING);
    s = runnerInstall(endTurn(s), "raymond-flint-1");
    s = toCorpAction(endTurn(s));
    s = score(advance(s, PROFITEERING), PROFITEERING);
    const before = snapshot(s);
    const events: GameEvent[] = [];
    let action: Action | undefined = take(n);
    while (action) {
      const next = takeListed(s, action);
      events.push(...next.events);
      s = next.state;
      const kinds = ["access_card", "finish_access", "finish_breach"];
      action = legalActions(s).find((a) => kinds.includes(a.type));
    }
    expect(s.run).toBeFalsy();
    return { before, after: s, events };
  }

  it.each([
    [1, 5 + 3],
    [3, 15 + 3],
  ] as const)(
    "taking %i bad publicity from Profiteering gains the Corp %i credits, The Outfit's 3 only once, and Raymond Flint breaches HQ once (CR 9.12.2c)",
    (n, credits) => {
      const { before, after, events } = scoredAndTook(n);
      expectStateDelta(before, after, {
        "corp.badPublicity": { to: n },
        "corp.credits": credits,
      });
      expect(ofKind(events, "breach_server")).toHaveLength(1);
      expect(ofKind(events, "access_card")).toHaveLength(1);
    },
  );
});
