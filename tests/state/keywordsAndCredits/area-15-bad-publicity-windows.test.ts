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
  fx,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  grantTldrSubroutineCopies,
  syncHostedSubBoost,
  syncWardenBeforeSubroutines,
} from "../../../src/timing/graph/stepHelpers.js";
import { startTrace } from "../../../src/state/turnAndActions/trace.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { setPrintedPlay } from "../../../src/effects/abilityRecord.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import { CR } from "../../../src/timing/labels.js";
import { occurCheckpoint } from "../../../src/legality/checkpoints.js";
import { suppressAbilities } from "../../../src/state/continuous/lingeringEffects.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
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
import { pendingFrom } from "../../helpers/events.js";
import { hostCard, putCard, setLink, setZone } from "../../helpers/setup.js";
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
  function ready(taken: number, inGrip = "corporate-scandal"): GameState {
    let s = newGame({
      hq: ["ireress"],
      grip: ["gordian-blade", inGrip],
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

  it("Corporate Scandal's does not once it has lost its abilities (CR 9.1.9a)", () => {
    const s = play(ready(1), "corporate-scandal-1");
    suppressAbilities(s, "corporate-scandal-1");
    expect(subs(encounterIreress(s))).toHaveLength(1);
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
  function boosted(taken = 1): GameState {
    let s = newGame({ hq: ["ireress", "sub-boost"] });
    s.corp.badPublicity = taken;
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

  it("a subroutine lost leaves its second copy from TL;DR in place (CR 9.8.2a, 9.8.3d)", () => {
    const s = encounterIreress(ready(2));
    s.turn.dadDuplicateSubsOnNextIceEncounter = true; // what TL;DR's subroutine arms
    grantTldrSubroutineCopies(s, IRERESS);
    resetEncounterBreaks(s.run!.encounter!, 4);
    markSubroutineBroken(s, null, 0);
    expect(broken(s)).toEqual([true, false, false, false]);
    removeBadPublicity(s, 1);
    expect(subs(s)).toHaveLength(3);
    expect(broken(s)).toEqual([true, false, false]);
    expect(subs(s)[2]!.id).toMatch(/-tldr-copy$/);
  });

  const LOSE = expect.stringMatching(/loses 1/);
  const texts = (s: GameState) => subs(s).map((sub) => sub.text);

  /** With no bad publicity, the Runner passes Marker, then encounters Ireress. */
  function marked(): GameState {
    let s = newGame({ hq: ["ireress", "marker"] });
    s = corpInstall(s, IRERESS, { ice: "hq" });
    s = corpInstall(s, "marker-1", { ice: "hq" });
    s = step(toRunnerAction(endTurn(s)), { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => x.run?.encounter?.iceId === IRERESS, {
      rez: ["marker-1", IRERESS],
    });
    return s;
  }

  it("the first one goes before the one Marker gives after the others (CR 9.8.3d, 9.8.3e)", () => {
    const s = marked();
    expect(texts(s)).toEqual(["End the run."]);
    takeBadPublicity(s, 1);
    expect(texts(s)).toEqual([LOSE, "End the run."]);
    expect(broken(s)).toEqual([false, false]);
  });

  it("the first one goes before the one Sub Boost gives after the others (CR 9.8.3e)", () => {
    const s = boosted();
    removeBadPublicity(s, 1);
    expect(texts(s)).toEqual(["End the run."]);
    takeBadPublicity(s, 1);
    expect(texts(s)).toEqual([LOSE, "End the run."]);
  });

  it("the first one goes after the one Stick and Poke gives before the others (CR 9.8.3a)", () => {
    let s = runnerInstall(ready(0, "stick-and-poke"), "stick-and-poke-1");
    s = encounterIreress(s);
    const POKE = expect.stringMatching(/net damage/);
    expect(texts(s)).toEqual([POKE]);
    takeBadPublicity(s, 1);
    expect(texts(s)).toEqual([POKE, LOSE]);
  });

  it("the one Stick and Poke gives is gone once the encounter is over (CR 1.2.1)", () => {
    let s = runnerInstall(ready(0, "stick-and-poke"), "stick-and-poke-1");
    s = encounterIreress(s);
    expect(texts(s)).toHaveLength(1);
    s = walk(s, encounterOver);
    expect(texts(s)).toEqual([]);
  });

  it("Ireress's own go before Sub Boost's also when Ireress had none at the encounter before (CR 9.8.3d, 9.8.3e)", () => {
    let s = boosted(0);
    expect(texts(s)).toEqual(["End the run."]);
    s = toCorpAction(walk(s, (x) => !x.run));
    takeBadPublicity(s, 1);
    s = encounterIreress(endTurn(s));
    expect(texts(s)).toEqual([LOSE, "End the run."]);
  });

  it("the first one goes after the one Wetwork Refit gives before the others (CR 9.8.3a, 9.8.3e)", () => {
    let s = newGame({ hq: ["ireress", "marker"] });
    s = corpInstall(s, IRERESS, { ice: "hq" });
    hostCard(s, "wetwork-refit", IRERESS);
    s = encounterIreress(endTurn(s));
    const [REFIT] = texts(s);
    s.turn.dadDuplicateSubsOnNextIceEncounter = true; // what TL;DR's subroutine arms
    grantTldrSubroutineCopies(s, IRERESS);
    resetEncounterBreaks(s.run!.encounter!, 2);
    takeBadPublicity(s, 1);
    expect(texts(s)).toEqual([REFIT, REFIT, LOSE]);
  });

  /** Ireress gains Warden Fatuma's subroutine, and has none of its own. */
  function wardened(): GameState {
    let s = newGame({ hq: ["ireress", "warden-fatuma"] });
    s = corpInstall(s, IRERESS, { ice: "hq" });
    s = corpInstall(s, "warden-fatuma-1", "new");
    s = rez(s, "warden-fatuma-1");
    s = step(toRunnerAction(endTurn(s)), { type: "basic_run", serverId: "hq" });
    // What Panchatantra does once the Runner has named the subtype.
    evalEffect(
      { state: s, sourceId: IRERESS },
      {
        op: "do",
        action: {
          kind: "panchatantra_apply_subtype",
          iceId: IRERESS,
          subtype: "bioroid",
        },
      },
    );
    return walk(s, (x) => x.run?.encounter?.iceId === IRERESS, {
      rez: [IRERESS],
    });
  }
  const CLICK = "The Runner loses [click].";

  it("the first one goes after the one Warden Fatuma gives before the others (CR 9.8.3a, 9.8.3e)", () => {
    const s = wardened();
    expect(texts(s)).toEqual([CLICK]);
    takeBadPublicity(s, 1);
    expect(texts(s)).toEqual([CLICK, LOSE]);
  });

  it("losing one takes the last of Ireress's own, never the one another card gave (CR 9.8.3d)", () => {
    const s = marked();
    takeBadPublicity(s, 2);
    removeBadPublicity(s, 1);
    expect(texts(s)).toEqual([LOSE, "End the run."]);
    // The same with a second copy of each from TL;DR.
    takeBadPublicity(s, 1);
    s.turn.dadDuplicateSubsOnNextIceEncounter = true; // what TL;DR's subroutine arms
    grantTldrSubroutineCopies(s, IRERESS);
    resetEncounterBreaks(s.run!.encounter!, 6);
    const [one, oneCopy, , twoCopy, end, endCopy] = subs(s);
    removeBadPublicity(s, 1);
    expect(subs(s)).toEqual([one, oneCopy, twoCopy, end, endCopy]);
    expect(broken(s)).toHaveLength(5);
  });

  it("the broken mark of another card's subroutine moves with it", () => {
    const s = marked();
    takeBadPublicity(s, 2);
    markSubroutineBroken(s, "gordian-blade-1", 2);
    expect(broken(s)).toEqual([false, false, true]);
    removeBadPublicity(s, 1);
    expect(broken(s)).toEqual([false, true]);
    expect(s.run!.encounter!.brokenBySource).toEqual({ 1: "gordian-blade-1" });
    takeBadPublicity(s, 2);
    expect(broken(s)).toEqual([false, false, false, true]);
    expect(s.run!.encounter!.brokenBySource).toEqual({ 3: "gordian-blade-1" });
  });

  it("the one Sub Boost gives goes when Sub Boost does, and Ireress's own stays (CR 1.15.3)", () => {
    const s = boosted();
    trashCard(s, "sub-boost-1", { by: "corp", cause: "ability" });
    syncHostedSubBoost(s, IRERESS); // as the next encounter with it starts
    expect(texts(s)).toEqual([LOSE]);
  });

  // Abaasy: "The first time each turn this program fully breaks a piece of
  // ice, you may trash 1 card from your grip to draw 1 card." Curupira:
  // "Whenever this program fully breaks a piece of ice, place 1 power counter
  // on this program."
  const ABAASY = "abaasy-1";
  const CURUPIRA = "curupira-1";
  const fullyBroken = (s: GameState) =>
    s.run!.encounter!.fullyBrokenByRunner === true;
  const withBreakers = (s: GameState): GameState => {
    putCard(s, "abaasy", "runner:installed");
    putCard(s, "curupira", "runner:installed");
    return s;
  };

  it("losing its last unbroken one fully breaks it, for the card that broke the others too (CR 6.5.7a, 6.5.7b, 9.8.3d)", () => {
    const s = withBreakers(encounterIreress(ready(2)));
    markSubroutineBroken(s, ABAASY, 0);
    expect(fullyBroken(s)).toBe(false);
    removeBadPublicity(s, 1);
    expect(broken(s)).toEqual([true]);
    expect(fullyBroken(s)).toBe(true);
    expect(pendingFrom(s, ABAASY)).toBe(1);
    expect(pendingFrom(s, CURUPIRA)).toBe(0);
  });

  it("with an unbroken one left, it is not fully broken (CR 6.5.7a)", () => {
    const s = withBreakers(encounterIreress(ready(3)));
    markSubroutineBroken(s, ABAASY, 0);
    removeBadPublicity(s, 1);
    expect(broken(s)).toEqual([true, false]);
    expect(fullyBroken(s)).toBe(false);
    expect(pendingFrom(s, ABAASY)).toBe(0);
  });

  it("losing one after they were all broken is not a second full break (CR 6.5.7d)", () => {
    const s = withBreakers(encounterIreress(ready(2)));
    markSubroutineBroken(s, CURUPIRA, 0);
    markSubroutineBroken(s, CURUPIRA, 1);
    expect(fullyBroken(s)).toBe(true);
    const before = pendingFrom(s, CURUPIRA);
    removeBadPublicity(s, 1);
    expect(broken(s)).toEqual([true]);
    expect(pendingFrom(s, CURUPIRA)).toBe(before);
  });

  // The rules do not settle whether losing the last subroutine is a full
  // break (CR 6.5.7c, 9.12.2d): the engine does nothing at that moment.
  it("losing the only one, unbroken, is no full break at that moment", () => {
    const s = withBreakers(encounterIreress(ready(1)));
    removeBadPublicity(s, 1);
    expect(broken(s)).toEqual([]);
    expect(fullyBroken(s)).toBe(false);
  });

  it("losing Sub Boost's fully breaks it once Ireress's own are broken (CR 6.5.7a, 1.15.3)", () => {
    const s = withBreakers(boosted());
    markSubroutineBroken(s, CURUPIRA, 0);
    expect(fullyBroken(s)).toBe(false);
    trashCard(s, "sub-boost-1", { by: "corp", cause: "ability" });
    syncHostedSubBoost(s, IRERESS);
    expect(texts(s)).toEqual([LOSE]);
    expect(fullyBroken(s)).toBe(true);
    expect(pendingFrom(s, CURUPIRA)).toBe(1);
  });

  it("losing Warden Fatuma's fully breaks it once Ireress's own are broken (CR 6.5.7a, 9.8.3a)", () => {
    const s = withBreakers(wardened());
    takeBadPublicity(s, 1);
    markSubroutineBroken(s, CURUPIRA, 1);
    expect(fullyBroken(s)).toBe(false);
    trashCard(s, "warden-fatuma-1", { by: "corp", cause: "ability" });
    syncWardenBeforeSubroutines(s, IRERESS);
    expect(texts(s)).toEqual([LOSE]);
    expect(broken(s)).toEqual([true]);
    expect(fullyBroken(s)).toBe(true);
    expect(pendingFrom(s, CURUPIRA)).toBe(1);
  });

  it("ice with no such ability gains nothing when the Corp takes bad publicity", () => {
    let s = newGame({ hq: ["pop-up-window"] });
    s = corpInstall(s, "pop-up-window-1", { ice: "hq" });
    s = step(toRunnerAction(endTurn(s)), { type: "basic_run", serverId: "hq" });
    s = walk(s, (x) => x.run?.phase === "encounter_ice", {
      rez: ["pop-up-window-1"],
    });
    const before = s.cards["pop-up-window-1"]!.subroutines!.map((x) => x.id);
    takeBadPublicity(s, 1);
    expect(s.cards["pop-up-window-1"]!.subroutines!.map((x) => x.id)).toEqual(
      before,
    );
  });

  it("the checkpoint counts again when Corporate Scandal leaves play (CR 1.9.4, 10.3.1)", () => {
    const s = encounterIreress(play(ready(1), "corporate-scandal-1"));
    expect(subs(s)).toHaveLength(2);
    trashCard(s, "corporate-scandal-1", { by: "corp", cause: "ability" });
    occurCheckpoint(s, "instruction", "test", [CR.resolveAbility], "test");
    expect(texts(s)).toEqual([LOSE]);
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

describe("an ability whose sentences are separate instructions waits for the breach each one causes (CR 9.6.5a, 9.11.3)", () => {
  /** The Corp takes 1 bad publicity: Raymond Flint has the Runner breach HQ. */
  const TAKE = fx.do({ kind: "give_bad_publicity", amount: 1 });
  const gain = (amount: number) =>
    fx.do({ kind: "gain_credits", side: "corp", amount });
  /** The Corp has 10 credits once it has paid for Hedge Fund; Raymond Flint is installed. */
  function flint(corpCards: string[] = [], link = 0): GameState {
    let s = newGame({
      hq: ["hedge-fund", "ice-wall", ...corpCards],
      grip: ["raymond-flint"],
    });
    s.corp.credits = 20;
    for (const id of corpCards)
      s = rez(corpInstall(s, `${id}-1`, "new"), `${id}-1`);
    s = runnerInstall(endTurn(s), FLINT);
    s = toCorpAction(endTurn(s));
    if (link) setLink(s, link);
    s.corp.credits = 15;
    return s;
  }
  /** The player gains 1 or 2 credits, as they choose. */
  const ASK = (side: "corp" | "runner"): Effect =>
    fx.choose(side, [
      {
        id: "one",
        label: "Gain 1 credit",
        effect: fx.gainCredits(side, 1),
      },
      {
        id: "two",
        label: "Gain 2 credits",
        effect: fx.gainCredits(side, 2),
      },
    ]);
  /** The Corp plays Hedge Fund, which for this test does this instead. */
  function doing(s: GameState, effect: Effect): GameState {
    setPrintedPlay(s.cards["hedge-fund-1"]!, effect);
    return step(s, { type: "play_operation", cardId: "hedge-fund-1" });
  }
  const over = (x: GameState) => !x.run && !breaching(x);

  it("the second time waits as the first did, and the credits come last", () => {
    let s = flint();
    s = doing(s, {
      op: "seq",
      oneInstruction: false,
      effects: [TAKE, TAKE, gain(3)],
    });
    s = walk(s, breaching);
    expect([badPublicity(s), s.corp.credits]).toEqual([1, 10]);
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    s = walk(s, (x) => badPublicity(x) === 2 && breaching(x));
    expect(s.corp.credits).toBe(10);
    s = walk(s, over);
    expect([badPublicity(s), s.corp.credits]).toEqual([2, 13]);
  });

  it("twice in one instruction is still two times: Raymond Flint has the Runner breach twice (CR 9.6.4b)", () => {
    let s = flint();
    s = doing(s, { op: "seq", oneInstruction: true, effects: [TAKE, TAKE] });
    for (let i = 0; i < 2; i++) {
      s = walk(s, breaching);
      expect(badPublicity(s)).toBe(2);
      s = act(
        s,
        legalActions(s).find((a) => a.type === "access_card")!,
      );
    }
    expect(over(walk(s, over))).toBe(true);
  });

  it("Raymond Flint without his abilities breaches nothing (CR 9.1.9a)", () => {
    let s = flint();
    suppressAbilities(s, FLINT);
    s = doing(s, {
      op: "seq",
      oneInstruction: false,
      effects: [TAKE, gain(3)],
    });
    expect([badPublicity(s), s.corp.credits]).toEqual([1, 13]);
    expect(breaching(s)).toBe(false);
  });

  it("what a card counts as taken this way starts again with its next instruction: with that prevented, it is 0 (CR 9.12.2c)", () => {
    const COUNT = fx.do({
      kind: "gain_credits",
      side: "corp",
      amount: 0,
      tally: { count: "bad_publicity_taken_this_way", per: 5 },
    });
    let s = flint(["broadcast-square"], 4);
    s = doing(s, {
      op: "seq",
      oneInstruction: false,
      effects: [TAKE, COUNT, TAKE, COUNT],
    });
    // The Runner beats the first trace: 1 taken, for 5 credits.
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 0 });
    s = walk(act(s, { type: "resolve_trace" }), (x) => !!x.trace);
    expect([badPublicity(s), s.corp.credits]).toEqual([1, 15]);
    // The Corp wins the second: nothing is taken this time.
    s = step(s, { type: "boost_trace", credits: 5 });
    s = step(s, { type: "spend_link", amount: 0 });
    s = walk(act(s, { type: "resolve_trace" }), over);
    expect([badPublicity(s), s.corp.credits]).toEqual([1, 10]);
  });

  it("a trace that delays the bad publicity delays the rest until after the breach too", () => {
    let s = flint(["broadcast-square"], 4);
    s = doing(s, {
      op: "seq",
      oneInstruction: false,
      effects: [TAKE, gain(1), gain(2)],
    });
    expect(s.trace).toBeTruthy();
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 0 });
    s = walk(act(s, { type: "resolve_trace" }), breaching);
    expect([badPublicity(s), s.corp.credits]).toEqual([1, 10]);
    s = walk(s, over);
    expect(s.corp.credits).toBe(13);
  });

  it("a trace's result is followed by a checkpoint at once: the breach begins (CR 10.3.5, 10.8.6f)", () => {
    let s = flint(["broadcast-square"], 4);
    s = doing(s, TAKE);
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 0 });
    s = act(s, { type: "resolve_trace" });
    expect(badPublicity(s)).toBe(1);
    expect(breaching(s)).toBe(true);
  });

  it("a trace's result that empties the credit pool, then asks the Runner to gain some, is one instruction: Dadiana Chacon stays (CR 9.11.1, 10.3.5)", () => {
    let s = flint();
    const { id } = putCard(s, "dadiana-chacon", "runner:installed");
    s.runner.credits = 2;
    startTrace(s, s.corp.identityId, 5, {
      op: "seq",
      oneInstruction: true,
      effects: [
        fx.do({ kind: "lose_credits", side: "runner", amount: 2 }),
        ASK("runner"),
      ],
    });
    s = step(s, { type: "boost_trace", credits: 0 });
    s = step(s, { type: "spend_link", amount: 0 });
    s = act(s, { type: "resolve_trace" });
    expect(s.runner.credits).toBe(0);
    s = act(s, { type: "choose_option", optionId: "one" });
    expect(s.runner.credits).toBe(1);
    expect(s.runner.installed).toContain(id);
  });

  it("a [click] ability that asks something after the breach is one action, over only with the answer (CR 9.2.8d)", () => {
    let s = flint(["capital-investors"]);
    const ability = s.cards["capital-investors-1"]!.abilities!.find(
      (a) => a.class === "paid",
    )!;
    ability.instructions = {
      op: "seq",
      oneInstruction: false,
      effects: [TAKE, ASK("corp")],
    };
    const { credits } = s.corp;
    s = step(s, {
      type: "use_paid_ability",
      cardId: "capital-investors-1",
      abilityId: ability.id!,
    });
    s = walk(s, (x) => !!x.pendingChoice);
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(["one", "two"]);
    expect(s.turn.corpActionsCompletedThisTurn).toBe(0);
    s = act(s, { type: "choose_option", optionId: "two" });
    expect(s.pendingChoice).toBeFalsy();
    expect(s.corp.credits).toBe(credits + 2);
    expect(s.turn.corpActionsCompletedThisTurn).toBe(1);
  });

  it("on the Runner's turn, an action that asks something after the breach is over only with the answer (CR 9.2.8d)", () => {
    let s = endTurn(
      newGame({ hq: ["hedge-fund"], grip: ["raymond-flint", "frame-job"] }),
    );
    s = toRunnerAction(runnerInstall(s, FLINT));
    setPrintedPlay(s.cards["frame-job-1"]!, {
      op: "seq",
      oneInstruction: false,
      effects: [TAKE, ASK("runner")],
    });
    const clicks = s.runner.clicks;
    const credits = s.runner.credits;
    s = walk(play(s, "frame-job-1"), (x) => !!x.pendingChoice);
    expect(s.pendingChoice!.options.map((o) => o.id)).toEqual(["one", "two"]);
    s = act(s, { type: "choose_option", optionId: "two" });
    s = toRunnerAction(s);
    expect(s.cards["frame-job-1"]!.zone).toBe("runner:heap");
    // Frame Job is a double and costs 1.
    expect(s.runner.clicks).toBe(clicks - 2);
    expect(s.runner.credits).toBe(credits - 1 + 2);
  });
});

describe("what a [trash] cost sets aside (CR 9.5.5)", () => {
  it("Ronin's advancement counters are not set aside: its damage does not refer to them", () => {
    let s = newGame({
      hq: ["ronin"],
      grip: ["net-shield", "sure-gamble", "sure-gamble", "sure-gamble"],
    });
    s = corpInstall(s, "ronin-1", "new");
    s = rez(s, "ronin-1");
    s = runnerInstall(toRunnerAction(endTurn(s)), "net-shield-1");
    s = toCorpAction(endTurn(s));
    s.cards["ronin-1"]!.advancementCounters = 4;
    s = step(s, {
      type: "use_paid_ability",
      cardId: "ronin-1",
      abilityId: "ronin-damage",
    });
    // The damage waits for Net Shield, so the ability is still resolving.
    expect(s.cards["ronin-1"]!.zone).toBe("corp:archives");
    expect(s.pendingDamage).toBeDefined();
    expect(s.resolvingSetAsideAdvancements).toBeUndefined();
  });
});

describe("an identity that acts when the Corp takes bad publicity (CR 9.6.5, 9.1.9a)", () => {
  const TAKE = fx.do({ kind: "give_bad_publicity", amount: 1 });
  /** The Corp has 10 credits once it has paid for Hedge Fund, which for this test does `effect` instead. */
  function takes(corpIdentity: string, blank: boolean, effect: Effect) {
    const s = newGame({ hq: ["hedge-fund"], corpIdentity });
    s.corp.credits = 15;
    if (blank) suppressAbilities(s, s.corp.identityId);
    setPrintedPlay(s.cards["hedge-fund-1"]!, effect);
    return step(s, { type: "play_operation", cardId: "hedge-fund-1" });
  }

  it("The Outfit gains 3 credits for each time, also for two times in one instruction (CR 9.6.4b)", () => {
    const twice: Effect = {
      op: "seq",
      oneInstruction: true,
      effects: [TAKE, TAKE],
    };
    expect(takes(OUTFIT, false, TAKE).corp.credits).toBe(13);
    const s = takes(OUTFIT, false, twice);
    expect([badPublicity(s), s.corp.credits]).toEqual([2, 16]);
  });

  it("The Outfit without its abilities gains nothing", () => {
    const s = takes(OUTFIT, true, TAKE);
    expect([badPublicity(s), s.corp.credits]).toEqual([1, 10]);
  });

  it("Editorial Division searches before Raymond Flint breaches, on the Corp's turn (CR 9.2.8c)", () => {
    const s = newGame({
      hq: ["hedge-fund", "ice-wall"],
      rd: ["public-trail", "ice-wall", "ice-wall"],
      corpIdentity: "editorial-division-ad-nihilum",
    });
    s.corp.credits = 15;
    putCard(s, "raymond-flint", "runner:installed", { id: FLINT });
    setPrintedPlay(s.cards["hedge-fund-1"]!, TAKE);
    const asked = step(s, { type: "play_operation", cardId: "hedge-fund-1" });
    // Editorial Division's own offer, not a question about the order.
    expect(asked.pendingChoice?.sourceId).toBe(s.corp.identityId);
    expect(
      asked.pendingChoice!.options.some((o) => o.id.startsWith("trigger:")),
    ).toBe(false);
    expect(breaching(asked)).toBe(false);
  });

  it("Editorial Division offers its search, and without its abilities it does not", () => {
    const EDITORIAL = "editorial-division-ad-nihilum";
    const asks = (s: GameState) => s.pendingChoice?.sourceId;
    const s = takes(EDITORIAL, false, TAKE);
    expect(asks(s)).toBe(s.corp.identityId);
    expect(asks(takes(EDITORIAL, true, TAKE))).toBeUndefined();
  });
});

describe("What waits for Raymond Flint's breach during an encounter (CR 9.2.8d, 10.3.2)", () => {
  it("The Outfit's 3 credits come as soon as the breach is over, with the encounter still going on", () => {
    let s = newGame({
      hq: ["enigma", "hedge-fund"],
      grip: ["raymond-flint"],
      corpIdentity: OUTFIT,
    });
    s = corpInstall(s, "enigma-1", { ice: "rd" });
    s = runnerInstall(toRunnerAction(s), FLINT);
    s.corp.credits = 20; // how the Corp came by them is not the subject
    s = step(toRunnerAction(s), { type: "basic_run", serverId: "rd" });
    s = walk(s, (x) => x.run?.phase === "encounter_ice", { rez: ["enigma-1"] });
    const credits = s.corp.credits;
    takeBadPublicity(s, 1);
    s = step(s, { type: "pass_window" });
    expect(breaching(s)).toBe(true);
    expect(s.corp.credits).toBe(credits);
    s = walk(s, (x) => x.timingKey === "access.midAccess");
    expect(s.corp.credits).toBe(credits);
    s = step(s, { type: "finish_access" });
    expect(s.run?.phase).toBe("encounter_ice");
    expect(s.run?.encounter?.iceId).toBe("enigma-1");
    expect(s.corp.credits).toBe(credits + 3);
  });
});
