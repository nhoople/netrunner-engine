/**
 * What waits for bad publicity that was just taken, and what an encounter with
 * Ireress does as the number changes (CR 9.2.8, 9.8.3, 10.3.5, 10.6).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { grantTldrSubroutineCopies } from "../../../src/timing/graph/stepHelpers.js";
import {
  armNestedBreachIfPending,
  breachServerNow,
} from "../../../src/state/access/access.js";
import {
  markSubroutineBroken,
  resetEncounterBreaks,
} from "../../../src/state/turnAndActions/break.js";
import {
  removeBadPublicity,
  takeBadPublicity,
} from "../../../src/state/keywordsAndCredits/badPublicity.js";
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
  takeOffer,
  toCorpAction,
  toRunnerAction,
} from "../../helpers/game.js";
import { setZone } from "../../helpers/setup.js";
import { step, walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const FLINT = "raymond-flint-1";
const IRERESS = "ireress-1";
const OUTFIT = "the-outfit-family-owned-and-operated";
const badPublicity = (s: GameState) => s.corp.badPublicity ?? 0;
const encounterOver = (x: GameState) => x.run?.phase !== "encounter_ice";
const breaching = (x: GameState) =>
  legalActions(x).some((a) => a.type === "access_card");
const mayRez = (cardId: string) => (x: GameState) =>
  legalActions(x).some(
    (a) =>
      (a.type === "rez_asset" || a.type === "rez_ice") && a.cardId === cardId,
  );

/** From the Runner's turn, run HQ and rez Ireress, to the encounter with it. */
function encounterIreress(s: GameState): GameState {
  s = step(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
  s = walk(s, (x) => x.run?.phase === "encounter_ice", { rez: [IRERESS] });
  expect(s.run?.encounter?.iceId).toBe(IRERESS);
  return s;
}

describe("Ireress's subroutines follow the Corp's bad publicity during the encounter (CR 9.8.3d, 10.6.1)", () => {
  /** The Corp has `taken` bad publicity; Ireress protects HQ. */
  function ready(taken: number): GameState {
    let s = newGame({
      hq: ["ireress"],
      grip: ["gordian-blade", "corporate-scandal"],
    });
    s.corp.badPublicity = taken; // how the Corp took it is not the subject
    s = endTurn(corpInstall(s, IRERESS, { ice: "hq" }));
    s.runner.credits = 20;
    return s;
  }
  const subs = (s: GameState) => s.cards[IRERESS]!.subroutines!;
  const broken = (s: GameState) => s.run!.encounter!.broken;

  it("each encounter begins with one subroutine for each bad publicity", () => {
    const s = encounterIreress(ready(2));
    expect(subs(s)).toHaveLength(2);
    expect(broken(s)).toEqual([false, false]);
  });

  it("bad publicity taken during the encounter gives one more, and the Runner loses 1 credit more", () => {
    let s = encounterIreress(ready(1));
    takeBadPublicity(s, 1);
    expect(badPublicity(s)).toBe(2);
    expect(subs(s)).toHaveLength(2);
    const credits = s.runner.credits;
    s = walk(s, encounterOver);
    expect(s.runner.credits).toBe(credits - 2);
  });

  it("a subroutine already broken stays broken, and the new one is not", () => {
    let s = runnerInstall(ready(2), "gordian-blade-1");
    s = encounterIreress(s);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    });
    // The bad publicity fund or the credit pool may pay (CR 10.6.2).
    s = step(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    expect(broken(s)).toEqual([true, false]);
    takeBadPublicity(s, 1);
    expect(broken(s)).toEqual([true, false, false]);
    // The last ones are lost first (CR 9.8.3d).
    removeBadPublicity(s, 2);
    expect(subs(s)).toHaveLength(1);
    expect(broken(s)).toEqual([true]);
  });

  it("removing all of it leaves no subroutines, and taking 1 again gives one unbroken", () => {
    const s = encounterIreress(ready(2));
    removeBadPublicity(s, 5);
    expect(subs(s)).toHaveLength(0);
    expect(broken(s)).toEqual([]);
    takeBadPublicity(s, 1);
    expect(subs(s)).toHaveLength(1);
    expect(broken(s)).toEqual([false]);
  });

  it("Corporate Scandal's additional bad publicity counts (CR 1.9.4)", () => {
    const s = encounterIreress(play(ready(1), "corporate-scandal-1"));
    expect(subs(s)).toHaveLength(2);
  });

  it("new ones go before the one Sub Boost gives after the others (CR 9.8.3e)", () => {
    const s = boosted();
    expect(subs(s).map((sub) => sub.text)).toEqual([
      expect.stringMatching(/loses 1/),
      "End the run.",
    ]);
    takeBadPublicity(s, 1);
    expect(subs(s).map((sub) => sub.text)).toEqual([
      expect.stringMatching(/loses 1/),
      expect.stringMatching(/loses 1/),
      "End the run.",
    ]);
    expect(broken(s)).toHaveLength(3);
  });

  /** Ireress, rezzed, with Sub Boost hosted on it, is encountered. */
  function boosted(): GameState {
    let s = newGame({ hq: ["ireress", "sub-boost"] });
    s.corp.badPublicity = 1;
    s = corpInstall(s, IRERESS, { ice: "hq" });
    s = step(toRunnerAction(endTurn(s)), { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => !x.run, { rez: [IRERESS] });
    s = play(toCorpAction(s), "sub-boost-1");
    s = step(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    expect(s.cards["sub-boost-1"]!.hostId).toBe(IRERESS);
    return encounterIreress(endTurn(s));
  }

  it("a subroutine lost takes its second copy from TL;DR with it (CR 9.8.2a, 9.8.3d)", () => {
    const s = encounterIreress(ready(2));
    s.turn.dadDuplicateSubsOnNextIceEncounter = true; // what TL;DR's subroutine arms
    grantTldrSubroutineCopies(s, IRERESS);
    resetEncounterBreaks(s.run!.encounter!, 4);
    markSubroutineBroken(s, null, 0);
    expect(broken(s)).toEqual([true, false, false, false]);
    removeBadPublicity(s, 1);
    expect(subs(s)).toHaveLength(2);
    expect(broken(s)).toEqual([true, false]);
  });

  it("an encounter that a breach paused is counted again too", () => {
    const s = encounterIreress(ready(1));
    breachServerNow(s, s.runner.identityId, "hq");
    expect(armNestedBreachIfPending(s)).toBe(true);
    takeBadPublicity(s, 1);
    expect(subs(s)).toHaveLength(2);
    expect(s.run!.suspendedEncounter!.broken).toEqual([false, false]);
  });
});

describe("Raymond Flint's breach is finished before what waits behind it (CR 9.2.8d, 10.3.2, 10.3.5)", () => {
  /** Raymond Flint is installed; it is the Corp's turn. */
  function withFlint(hq: string[], corpIdentity?: string): GameState {
    let s = newGame({
      hq: [...hq, "hedge-fund"],
      grip: ["raymond-flint"],
      ...(corpIdentity ? { corpIdentity } : {}),
    });
    s = corpInstall(s, `${hq[0]!}-1`, "new");
    if (hq[0] === "profiteering")
      s = advance(advance(s, "profiteering-1"), "profiteering-1");
    s = runnerInstall(endTurn(s), FLINT);
    return toCorpAction(endTurn(s));
  }

  it("Profiteering's credits come after the breach its bad publicity caused (CR 9.6.5a)", () => {
    let s = withFlint(["profiteering"]);
    s = score(advance(s, "profiteering-1"), "profiteering-1");
    const credits = s.corp.credits;
    s = step(s, { type: "choose_option", optionId: "profiteering-3" });
    s = walk(s, breaching);
    expect(badPublicity(s)).toBe(3);
    expect(s.corp.credits).toBe(credits);
    s = walk(s, (x) => !x.run && !breaching(x));
    expect(s.corp.credits).toBe(credits + 15);
  });

  it("a rezzed card trashed during that breach does not change what Profiteering counts (CR 9.12.2c)", () => {
    let s = newGame({
      hq: ["profiteering", "pop-up-window", "snare", "hedge-fund"],
      grip: [
        "raymond-flint",
        "decoy",
        "thunder-art-gallery",
        "parasite",
        "sure-gamble",
        "diesel",
        "inside-job",
      ],
    });
    s.runner.credits = 20;
    s.corp.credits = 20;
    s = corpInstall(s, "profiteering-1", "new");
    s = corpInstall(s, "pop-up-window-1", { ice: "rd" });
    s = endTurn(advance(s, "profiteering-1"));
    for (const id of [FLINT, "decoy-1", "thunder-art-gallery-1"])
      s = runnerInstall(s, id);
    s = toCorpAction(endTurn(s));
    s = advance(advance(s, "profiteering-1"), "profiteering-1");
    s.cards["pop-up-window-1"]!.rezzed = true;
    setZone(s, "corp:hq", ["snare-1"]);
    s = score(s, "profiteering-1");
    s = step(s, { type: "choose_option", optionId: "profiteering-3" });
    const credits = s.corp.credits;
    s = walk(s, (x) => x.pendingChoice?.sourceId === "snare-1");
    s = takeOffer(s);
    s = step(s, {
      type: "use_paid_ability",
      cardId: "decoy-1",
      abilityId: "decoy-prevent-tag",
    });
    s = step(s, { type: "choose_option", optionId: "install" });
    s = takeOffer(s, "Parasite");
    s = walk(s, (x) => !x.run && !breaching(x));
    expect(s.cards["pop-up-window-1"]!.zone).toBe("corp:archives");
    expect(s.corp.credits).toBe(credits - 4 + 15);
  });

  it("bad publicity another card gives during that breach is not counted by Profiteering (CR 9.12.2c)", () => {
    let s = withFlint(["profiteering"]);
    s = score(advance(s, "profiteering-1"), "profiteering-1");
    const credits = s.corp.credits;
    s = step(s, { type: "choose_option", optionId: "profiteering-3" });
    s = walk(s, breaching);
    takeBadPublicity(s, 1, { givenBy: "illegal-arms-factory-1" });
    s = walk(s, (x) => !x.run && !breaching(x));
    s = toCorpAction(s);
    expect(badPublicity(s)).toBe(4);
    expect(s.corp.credits).toBe(credits + 15);
  });

  it("a rez's own bad publicity is breached for once, and play goes on in the Corp's turn", () => {
    let s = act(withFlint(["reality-threedee"], OUTFIT), {
      type: "basic_gain_credit",
    });
    const credits = s.corp.credits;
    s = walk(rez(s, "reality-threedee-1"), breaching);
    s = walk(s, (x) => !x.run && !breaching(x));
    expect(s.corp.credits).toBe(credits + 3);
    expect(s.activeSide).toBe("corp");
    expect(s.cards["reality-threedee-1"]!.rezzed).toBe(true);
    expect(serverOf(s, "reality-threedee-1")).toBeTruthy();
  });

  it("Valentão turns faceup after the breach that its cost caused (CR 8.1.2e, 10.3.4)", () => {
    let s = newGame({
      hq: ["valentao", "pad-campaign", "hedge-fund"],
      grip: ["raymond-flint", "muertos-gang-member", "sure-gamble"],
    });
    s = corpInstall(s, "valentao-1", { ice: "rd" });
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = runnerInstall(endTurn(s), FLINT);
    // Muertos: the Corp derezzes a card as it comes in, and may rez one,
    // ignoring only the rez cost, as it goes.
    s = runnerInstall(s, "muertos-gang-member-1");
    expect(s.cards["pad-campaign-1"]!.rezzed).toBe(false);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "muertos-gang-member-1",
      abilityId: "muertos-draw",
    });
    s = step(s, { type: "choose_option", optionId: "accept" });
    s = step(s, { type: "choose_option", optionId: "muertos-rez:valentao-1" });
    s = walk(s, breaching);
    expect(badPublicity(s)).toBe(1);
    expect(s.cards["valentao-1"]!.rezzed).toBe(false);
    s = walk(s, (x) => !breaching(x) && x.cards["valentao-1"]!.rezzed === true);
    expect(s.cards["valentao-1"]!.rezzed).toBe(true);
    expect(s.activeSide).toBe("runner");
  });

  it("a question asked during the breach does not let what waits for the breach go on (CR 9.2.8d, 10.3.2)", () => {
    let s = newGame({
      hq: ["valentao", "pad-campaign", "snare"],
      grip: [
        "raymond-flint",
        "muertos-gang-member",
        "sure-gamble",
        "diesel",
        "inside-job",
      ],
      corpIdentity: OUTFIT,
    });
    s = corpInstall(s, "valentao-1", { ice: "rd" });
    s = rez(corpInstall(s, "pad-campaign-1", "new"), "pad-campaign-1");
    s = runnerInstall(endTurn(s), FLINT);
    s = runnerInstall(s, "muertos-gang-member-1");
    setZone(s, "corp:hq", ["snare-1"]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "muertos-gang-member-1",
      abilityId: "muertos-draw",
    });
    s = step(s, { type: "choose_option", optionId: "accept" });
    s = step(s, { type: "choose_option", optionId: "muertos-rez:valentao-1" });
    const credits = s.corp.credits;
    s = walk(s, (x) => x.pendingChoice?.sourceId === "snare-1");
    s = takeOffer(s);
    // Snare! is paid for and resolves; the breach is not over yet.
    expect(s.run).toBeTruthy();
    expect(s.corp.credits).toBe(credits - 4);
    expect(s.cards["valentao-1"]!.rezzed).toBe(false);
    s = walk(s, (x) => !x.run && x.cards["valentao-1"]!.rezzed === true);
    // The Outfit's 3 credits, once the breach is over.
    expect(s.corp.credits).toBe(credits - 4 + 3);
  });
});

describe("a trace that a rez's bad publicity opens holds back what comes after it (CR 9.2.8d, 10.3.5)", () => {
  it("Grim with Broadcast Square: the trace is open before the Runner meets Grim, and a win prevents the bad publicity", () => {
    let s = newGame({ hq: ["grim", "broadcast-square"] });
    s.corp.credits = 20;
    s = corpInstall(s, "broadcast-square-1", "new");
    s = rez(corpInstall(s, "grim-1", { ice: "hq" }), "broadcast-square-1");
    s = endTurn(s);
    s = step(toRunnerAction(s), { type: "basic_run", serverId: "hq" });
    s = walk(s, mayRez("grim-1"));
    s = step(s, { type: "rez_ice", cardId: "grim-1" });
    expect(s.trace).toBeTruthy();
    expect(s.run?.phase).not.toBe("encounter_ice");
    expect(badPublicity(s)).toBe(0);
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 0 });
    s = act(s, { type: "resolve_trace" });
    s = walk(s, (x) => !x.run || x.run.phase === "encounter_ice");
    expect(s.run?.phase).toBe("encounter_ice");
    expect(badPublicity(s)).toBe(0);
  });
});
