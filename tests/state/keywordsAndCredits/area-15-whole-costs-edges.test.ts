/**
 * The edges of "a cost is paid in full or not at all" (CR 1.16.1, 1.16.10b):
 * which cards a cost takes, how often it can be paid, what a refusal says, and
 * the costs a player is not asked for.
 */
import { describe, expect, it } from "vitest";
import { applyAction, evalEffect, legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { stealCostParts } from "../../../src/actions/access.js";
import { startPendingStandaloneBreach } from "../../../src/actions/run.js";
import { trashCorpCardSet } from "../../../src/effects/hostingAndTrash/corpCardSetTrash.js";
import {
  damageCostPrevented,
  tagCostPrevented,
} from "../../../src/state/damageAndPrevention/preventedCosts.js";
import { canPayAll } from "../../../src/state/keywordsAndCredits/payability.js";
import { eventsOf } from "../../helpers/events.js";
import {
  act,
  corpInstall,
  newGame,
  optionFor,
  play,
  rez,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { walk } from "../../helpers/walk.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

/** The access ability that trashes from the grip, sent with the cards already named. */
function trashNaming(costCardIds: string[]): Action {
  const named = { type: "access_trash_from_grip" as const, costCardIds };
  return named;
}

const DANIELA = "daniela-jorge-inacio-1";
const PAD = "pad-campaign-1";
const HOSTILE = "hostile-infrastructure-1";
const WARROID = "warroid-tracker-1";
const JESMINDER = "jesminder-sareen-girl-behind-the-curtain";

/** The Runner's first action with these Corp cards installed and rezzed, each in its own remote or (`ice`) protecting HQ. */
function withInstalled(
  corp: string[],
  grip: string[],
  { ice = [], ...options }: { runnerIdentity?: string; ice?: string[] } = {},
): GameState {
  let s = newGame({ hq: corp, grip, ...options });
  setZone(
    s,
    "runner:grip",
    grip.map(
      (id, i) => `${id}-${grip.slice(0, i + 1).filter((x) => x === id).length}`,
    ),
  );
  // How the Corp came to have the clicks and credits does not matter here.
  s.corp.clicks = 5;
  s.corp.credits = 30;
  for (const id of corp) {
    s = corpInstall(s, `${id}-1`, ice.includes(id) ? { ice: "hq" } : "new");
  }
  for (const id of corp) {
    if (ice.includes(id))
      Object.assign(s.cards[`${id}-1`]!, { rezzed: true, faceup: true });
    else s = rez(s, `${id}-1`);
  }
  return toRunnerAction(s);
}

describe("Trashing cards from the grip as the cost of an access ability (CR 1.16.3)", () => {
  /** Accessing PAD Campaign with Carnivore installed and three different cards in the grip. */
  function withCarnivore(): GameState {
    const s = withInstalled(
      ["pad-campaign"],
      ["carnivore", "easy-mark", "sure-gamble", "dirty-laundry"],
    );
    return runToAccess(
      toRunnerAction(runnerInstall(s, "carnivore-1")),
      serverOf(s, PAD),
      PAD,
    );
  }

  it("Carnivore trashes exactly the 2 cards the Runner named, as a cost the Runner paid (CR 1.16.3)", () => {
    const s = withCarnivore();
    const r = applyAction(s, trashNaming(["easy-mark-1", "sure-gamble-1"]));
    if (!r.ok) throw new Error(r.error);
    expect(r.state.runner.hand).toEqual(["dirty-laundry-1"]);
    expect(r.events.filter((e) => e.kind === "trash_card").slice(0, 2)).toEqual(
      [
        {
          kind: "trash_card",
          card: "easy-mark-1",
          by: "runner",
          cause: "cost",
        },
        {
          kind: "trash_card",
          card: "sure-gamble-1",
          by: "runner",
          cause: "cost",
        },
      ],
    );
    expect(r.state.cards[PAD]!.zone).toBe("corp:archives");
  });

  it("Carnivore can be used once per turn: the next card accessed that turn is not offered to it", () => {
    let s = withInstalled(
      ["pad-campaign", "adonis-campaign"],
      ["carnivore", ...Array<string>(4).fill("easy-mark")],
    );
    s = toRunnerAction(runnerInstall(s, "carnivore-1"));
    s = runToAccess(s, serverOf(s, PAD), PAD);
    s = toRunnerAction(act(s, { type: "access_trash_from_grip" }));
    expect(s.runner.hand).toHaveLength(2);
    // The Runner can still use the basic ability to trash it, so the access waits.
    s.runner.credits = 10;
    s = runToAccess(s, serverOf(s, "adonis-campaign-1"), "adonis-campaign-1");
    expect(legalActions(s).map((a) => a.type)).not.toContain(
      "access_trash_from_grip",
    );
    expect(applyAction(s, { type: "access_trash_from_grip" }).ok).toBe(false);
  });

  it("Eye for an Eye prints no 'once per turn': it trashes both cards accessed in one breach", () => {
    let s = newGame({
      hq: ["pad-campaign", "adonis-campaign"],
      grip: ["eye-for-an-eye", "easy-mark", "easy-mark", "easy-mark"],
    });
    setZone(s, "corp:hq", [PAD, "adonis-campaign-1"]);
    setZone(s, "runner:grip", [
      "eye-for-an-eye-1",
      "easy-mark-1",
      "easy-mark-2",
      "easy-mark-3",
    ]);
    s = toRunnerAction(s);
    s = act(s, {
      type: "play_event",
      cardId: "eye-for-an-eye-1",
      serverId: "hq",
    });
    for (let used = 0; used < 2; used++) {
      s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
      s = act(
        s,
        legalActions(s).find((a) => a.type === "access_card")!,
      );
      const r = applyAction(s, trashNaming([`easy-mark-${used + 1}`]));
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
    expect(s.runner.hand).toEqual(["easy-mark-3"]);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards["adonis-campaign-1"]!.zone).toBe("corp:archives");
  });
});

describe("Which trashes ask for Daniela Jorge Inácio's additional cost (CR 1.16.10)", () => {
  it("the question names the ability's card as its source, not Daniela (CR 1.16.10c)", () => {
    let s = withInstalled(
      ["daniela-jorge-inacio"],
      ["imp", "easy-mark", "easy-mark"],
    );
    s = toRunnerAction(runnerInstall(s, "imp-1"));
    s = runToAccess(s, serverOf(s, DANIELA), DANIELA);
    s = act(s, { type: "access_trash_with_virus", cardId: DANIELA });
    expect(s.pendingChoice?.sourceId).toBe("imp-1");
  });

  it("Salsette Slums removes her from the game for her trash cost alone: she is not trashed, so nothing more is asked (CR 1.16.10)", () => {
    let s = withInstalled(
      ["daniela-jorge-inacio"],
      ["salsette-slums", "easy-mark", "easy-mark"],
    );
    s = toRunnerAction(runnerInstall(s, "salsette-slums-1"));
    s = runToAccess(s, serverOf(s, DANIELA), DANIELA);
    const before = snapshot(s);
    s = act(s, {
      type: "access_rfg_paying_trash_cost",
      cardId: DANIELA,
      slumsId: "salsette-slums-1",
    });
    expect(s.pendingChoice).toBeNull();
    expectStateDelta(before, s, { "runner.credits": -2 });
    expect(s.cards[DANIELA]!.zone).toMatch(/removed/);
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.runner.deck).toEqual(before.runner.deck);
  });

  it("a Corp card's ability that trashes her asks nobody to pay: the cost is the Runner's to trash her (CR 1.14.5, 1.16.10)", () => {
    const s = withInstalled(
      ["daniela-jorge-inacio", "pad-campaign"],
      ["easy-mark", "easy-mark"],
    );
    const before = snapshot(s);
    const r = evalEffect(
      { state: s, sourceId: PAD },
      { op: "do", action: { kind: "trash_corp_card", cardId: DANIELA } },
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[DANIELA]!.zone).toBe("corp:archives");
    expect(s.runner.hand).toEqual(before.runner.hand);
  });

  it("a Corp card's ability that trashes every installed Corp card asks for no payment, and trashes her with the rest (CR 1.14.5, 1.16.10)", () => {
    const s = withInstalled(
      ["daniela-jorge-inacio", "pad-campaign"],
      ["easy-mark", "easy-mark"],
    );
    const r = evalEffect(
      { state: s, sourceId: PAD },
      { op: "do", action: { kind: "trash_all_installed_corp_cards" } },
    );
    expect(r.ok).toBe(true);
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[DANIELA]!.zone).toBe("corp:archives");
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.runner.hand).toHaveLength(2);
  });

  it("the same instruction of a Runner card waits for the answer about her (CR 1.16.10a)", () => {
    const s = withInstalled(
      ["daniela-jorge-inacio", "pad-campaign"],
      ["easy-mark", "easy-mark"],
    );
    const r = evalEffect(
      { state: s, sourceId: s.runner.identityId },
      { op: "do", action: { kind: "trash_all_installed_corp_cards" } },
    );
    expect(r).toEqual({ ok: true });
    expect(optionFor(s, "Do not trash Daniela Jorge Inácio")).toBeDefined();
    expect(s.cards[PAD]!.zone).toMatch(/:root$/);
  });

  it("Apocalypse with too few cards left to pay for her asks nothing: she stays and the other Corp cards are trashed (CR 1.2.4, 1.16.10b)", () => {
    let s = withInstalled(
      ["daniela-jorge-inacio", "pad-campaign"],
      ["apocalypse", "easy-mark"],
    );
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = toRunnerAction(act(s, { type: "basic_run", serverId }));
    }
    setZone(s, "runner:grip", ["apocalypse-1", "easy-mark-1"]);
    s = play(s, "apocalypse-1");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards[DANIELA]!.zone).toMatch(/:root$/);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.runner.hand).toEqual(["easy-mark-1"]);
  });
});

describe("Trashing a set of Corp cards: who trashed them decides what triggers (CR 1.14.5, 9.12.2a)", () => {
  const infrastructure = () =>
    withInstalled(
      ["hostile-infrastructure", "warroid-tracker", "pad-campaign"],
      ["chain-reaction", ...Array<string>(4).fill("easy-mark")],
    );

  it("Chain Reaction beside Hostile Infrastructure: 1 net damage for each of the 2 cards the Runner trashed (CR 9.6.4b, 9.12.2a)", () => {
    let s = infrastructure();
    for (const serverId of ["hq", "rd", "archives"] as const) {
      s = toRunnerAction(act(s, { type: "basic_run", serverId }));
    }
    const hand = s.runner.hand.length;
    s = play(s, "chain-reaction-1");
    s = act(s, optionFor(s, "Trash PAD Campaign"));
    s = act(s, optionFor(s, "Trash Hostile Infrastructure"));
    s = toRunnerAction(s);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[HOSTILE]!.zone).toBe("corp:archives");
    // Chain Reaction itself and 2 net damage.
    expect(s.runner.hand).toHaveLength(hand - 3);
  });

  it("the same set trashed by the Corp does no net damage and starts no Warroid Tracker trace (CR 1.14.5)", () => {
    const s = infrastructure();
    const before = snapshot(s);
    trashCorpCardSet(s, [PAD, WARROID], { by: "corp", instruction: "test" });
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.cards[WARROID]!.zone).toBe("corp:archives");
    expect(s.runner.hand).toEqual(before.runner.hand);
    expect(s.trace).toEqual(before.trace);
    expect(s.pendingChoice).toBeNull();
    expect(s.turn.storedConditionalPending).toEqual([]);
  });

  it("a card that cannot be trashed does no net damage; the one beside it does 1 (CR 1.2.2, 9.6.4b)", () => {
    const s = withInstalled(
      ["architect", "hostile-infrastructure"],
      Array<string>(4).fill("easy-mark"),
      { ice: ["architect"] },
    );
    const before = snapshot(s);
    trashCorpCardSet(s, ["architect-1", HOSTILE], {
      by: "runner",
      instruction: "test",
    });
    expect(s.cards["architect-1"]!.zone).toMatch(/:ice$/);
    expect(s.cards[HOSTILE]!.zone).toBe("corp:archives");
    expectStateDelta(before, s, { "runner.hand.length": -1 });
  });

  it("Warroid Tracker alone starts one mandatory trace of the Corp's for the set (CR 9.12.2a)", () => {
    const s = infrastructure();
    trashCorpCardSet(s, [WARROID], { by: "runner", instruction: "test" });
    const own = s.pendingAbilities.filter((p) => p.sourceId === WARROID);
    expect(own).toMatchObject([{ controller: "corp", mandatory: true }]);
  });

  it("Warroid Tracker with no Hostile Infrastructure in play: its trace starts right after the trash (CR 9.12.2a, 10.3.2)", () => {
    let s = withInstalled(["warroid-tracker"], ["corroder", "easy-mark"]);
    s = toRunnerAction(runnerInstall(s, "corroder-1"));
    const before = snapshot(s);
    trashCorpCardSet(s, [WARROID], { by: "runner", instruction: "test" });
    expect(s.pendingChoice).toMatchObject({
      sourceId: WARROID,
      options: [{ id: "trash:corroder-1" }],
    });
    s = toRunnerAction(
      act(s, { type: "choose_option", optionId: "trash:corroder-1" }),
    );
    expectStateDelta(before, s, { "runner.installed.length": -1 });
  });

  it("Calvin B4L3Y trashed by the Runner in a set: the Corp is asked right after the trash whether to draw (CR 9.1.8g, 10.3.2)", () => {
    const s = withInstalled(["calvin-b4l3y"], ["easy-mark"]);
    trashCorpCardSet(s, ["calvin-b4l3y-1"], {
      by: "runner",
      instruction: "test",
    });
    expect(s.pendingChoice).toMatchObject({
      sourceId: "calvin-b4l3y-1",
      chooser: "corp",
    });
  });

  it("Singularity's trash waits for the Runner's answer about Daniela Jorge Inácio, and goes on (CR 1.16.10a)", () => {
    const s = withInstalled(
      ["daniela-jorge-inacio"],
      ["singularity", "easy-mark", "easy-mark"],
    );
    const running = startRun(s, serverOf(s, DANIELA), "breach", null);
    const result = evalEffect(
      { state: running, sourceId: "singularity-1" },
      { op: "do", action: { kind: "trash_attacked_server_root" } },
    );
    expect(result).toEqual({ ok: true });
    expect(running.pendingChoice).not.toBeNull();
    expect(running.cards[DANIELA]!.zone).toMatch(/:root$/);
  });
});

describe("By Any Means: 'trash it and suffer 1 meat damage' (CR 1.2.4)", () => {
  function runDaniela(grip: number): GameState {
    let s = withInstalled(
      ["daniela-jorge-inacio"],
      ["by-any-means", ...Array<string>(grip).fill("easy-mark")],
    );
    s = toRunnerAction(play(s, "by-any-means-1"));
    return startRun(s, serverOf(s, DANIELA), "breach", null);
  }

  it("when she cannot be trashed, the damage is meat damage from By Any Means (CR 1.2.4, 10.4.1)", () => {
    const s = runDaniela(4);
    const access = legalActions(s).find((a) => a.type === "access_card");
    let asked = access ? act(s, access) : s;
    asked = walk(asked, (x) => x.pendingChoice !== null);
    const r = applyAction(
      asked,
      optionFor(asked, "Do not trash Daniela Jorge Inácio"),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.events.filter((e) => e.kind === "suffer_damage")).toEqual([
      expect.objectContaining({
        damage: "meat",
        amount: 1,
        source: "by-any-means",
      }),
    ]);
  });

  it("the access waits for the answer about her additional cost, and goes on after it (CR 1.16.10a, 7.1.4)", () => {
    const s = runDaniela(4);
    const access = legalActions(s).find((a) => a.type === "access_card");
    let asked = access ? act(s, access) : s;
    asked = walk(asked, (x) => x.pendingChoice !== null);
    expect(asked.run!.accessingCardId).toBe(DANIELA);
    expect(asked.pendingChoice!.options.map((o) => o.id).slice(0, 2)).toEqual([
      "pay-additional-cost",
      "decline-additional-cost",
    ]);
    const paid = applyAction(
      asked,
      optionFor(
        asked,
        "Pay the additional cost and trash Daniela Jorge Inácio",
      ),
    );
    if (!paid.ok) throw new Error(paid.error);
    expect(paid.state.cards[DANIELA]!.zone).toBe("corp:archives");
    expect(paid.state.run?.accessingCardId ?? null).toBeNull();
  });

  it("a card with no additional cost is trashed, and its access is over", () => {
    let s = withInstalled(
      ["pad-campaign"],
      ["by-any-means", "easy-mark", "easy-mark"],
    );
    s = toRunnerAction(play(s, "by-any-means-1"));
    s = startRun(s, serverOf(s, PAD), "breach", null);
    const access = legalActions(s).find((a) => a.type === "access_card");
    if (access) s = act(s, access);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    expect(s.run?.accessingCardId ?? null).toBeNull();
    expect(s.runner.hand).toHaveLength(1);
  });
});

describe("A steal that cannot be paid for in full (CR 1.16.1, 1.16.10b)", () => {
  it("the refusal says so and cites the rules on additional costs paid together", () => {
    let s = newGame({ hq: ["obokata-protocol"], grip: ["easy-mark"] });
    s = corpInstall(s, "obokata-protocol-1", "new");
    s = toRunnerAction(s);
    s = startRun(s, serverOf(s, "obokata-protocol-1"), "breach", null);
    s = act(s, { type: "access_card", cardId: "obokata-protocol-1" });
    // Leverage would prevent the net damage, so it cannot be a cost (CR 1.16.1b).
    s.turn.leveragePreventRunnerDamage = true;
    const r = applyAction(s, {
      type: "steal_agenda",
      cardId: "obokata-protocol-1",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(
      /^Cannot pay every additional cost to steal Obokata Protocol/,
    );
    expect(r.cites.map((c) => c.number)).toEqual(
      expect.arrayContaining(["1.16.10", "1.16.10b", "1.16.1b"]),
    );
  });
});

describe("Costs a mandatory interrupt would prevent cannot be paid (CR 1.16.1b)", () => {
  /** Mid-run with Jesminder Sareen as the Runner's identity. */
  function jesminderRunning(): GameState {
    const s = withInstalled(["pad-campaign"], ["easy-mark"], {
      runnerIdentity: JESMINDER,
    });
    return runToAccess(s, serverOf(s, PAD), PAD);
  }

  it("Jesminder Sareen prevents the first tag of a run, so it cannot be a cost; a later one that run can", () => {
    const s = jesminderRunning();
    expect(tagCostPrevented(s, 1, false)).toBe(true);
    // The run's first tag, from an effect: prevented, so none is taken.
    evalEffect(
      { state: s, sourceId: PAD },
      { op: "do", action: { kind: "give_tags", amount: 1 } },
    );
    expect(s.runner.tags).toBe(0);
    expect(tagCostPrevented(s, 1, false)).toBe(false);
  });

  it("outside a run, and in a breach made with no run, Jesminder Sareen prevents no tag", () => {
    const s = withInstalled(["pad-campaign"], ["easy-mark"], {
      runnerIdentity: JESMINDER,
    });
    expect(s.run).toBeNull();
    expect(tagCostPrevented(s, 1, false)).toBe(false);
    evalEffect(
      { state: s, sourceId: PAD },
      { op: "do", action: { kind: "breach_server_standalone", server: "hq" } },
    );
    const begun = startPendingStandaloneBreach(s);
    if (!begun?.ok) throw new Error("The breach of HQ did not begin.");
    expect(begun.state.run?.isPostRunBreach).toBe(true);
    expect(tagCostPrevented(begun.state, 1, false)).toBe(false);
  });

  it("Guru Davinder prevents net damage, so it cannot be a cost; core damage can (CR 10.4.1)", () => {
    let s = withInstalled(["pad-campaign"], ["guru-davinder", "easy-mark"]);
    s = toRunnerAction(runnerInstall(s, "guru-davinder-1"));
    expect(damageCostPrevented(s, "net", 1)).toBe(true);
    expect(damageCostPrevented(s, "core", 1)).toBe(false);
  });
});

describe("The one payability check (CR 1.16.1)", () => {
  /** Moshing: "As an additional cost to play this event, trash 3 cards from your grip." */
  function canPayMoshing(others: number): boolean {
    const grip = ["moshing", ...Array<string>(others).fill("easy-mark")];
    const s = withInstalled([], grip);
    return canPayAll(s, "runner", [
      {
        effect: s.cards["moshing-1"]!.playAdditionalCost!,
        sourceId: "moshing-1",
      },
    ]);
  }

  it("Moshing cannot be one of the 3 cards trashed to play it (CR 1.16.10b)", () => {
    expect(canPayMoshing(2)).toBe(false);
    expect(canPayMoshing(3)).toBe(true);
  });

  it("each kind of counter on a card pays its own part of a cost (CR 1.16.1)", () => {
    const s = withInstalled(["pad-campaign"], []);
    const pad = s.cards[PAD]!;
    const both = { virusCounters: 1, powerCounters: 1 };
    pad.virusCounters = 2;
    pad.powerCounters = 0;
    expect(canPayAll(s, "corp", [{ cost: both, source: pad }])).toBe(false);
    pad.powerCounters = 1;
    expect(canPayAll(s, "corp", [{ cost: both, source: pad }])).toBe(true);
    // A cost with no card of its own has no counters to remove.
    expect(canPayAll(s, "corp", [{ cost: both }])).toBe(false);
  });

  it("a cost written in a way the check does not know cannot be paid", () => {
    const s = withInstalled([], ["easy-mark"]);
    const effect = {
      op: "if",
      condition: { kind: "runner_is_tagged" },
      then: { op: "seq", effects: [] },
    } as unknown as Parameters<typeof evalEffect>[1];
    expect(canPayAll(s, "runner", [{ effect, sourceId: "easy-mark-1" }])).toBe(
      false,
    );
  });
});

describe("Shattered Remains with a Corp that has no credits (CR 1.16.11a)", () => {
  it("its ability resolves and asks nothing", () => {
    const s = withInstalled(["shattered-remains"], ["easy-mark"]);
    s.cards["shattered-remains-1"]!.advancementCounters = 1;
    s.corp.credits = 0;
    const r = evalEffect(
      { state: s, sourceId: "shattered-remains-1" },
      { op: "do", action: { kind: "shattered_remains_access" } },
    );
    expect(r).toEqual({ ok: true });
    expect(s.pendingChoice).toBeNull();
    expect(eventsOf(s).filter((e) => e.kind === "trash_card")).toEqual([]);
  });
});

describe("Imp: a hosted virus counter trashes the accessed card (CR 1.16.1, 1.16.3)", () => {
  const TRASH: Action = { type: "access_trash_with_virus", cardId: PAD };

  /** The Runner accesses PAD Campaign with these Imps, by their counters. */
  function accessingWithImps(counters: number[]): GameState {
    let s = withInstalled(
      ["pad-campaign"],
      counters.map(() => "imp"),
    );
    // How the Runner came to have the memory and credits does not matter here.
    s.runner.credits = 20;
    counters.forEach((n, i) => {
      s = toRunnerAction(runnerInstall(s, `imp-${i + 1}`));
      s.cards[`imp-${i + 1}`]!.virusCounters = n;
    });
    return runToAccess(s, serverOf(s, PAD), PAD);
  }

  it("with two Imps and a counter on the second alone, the second pays", () => {
    const s = accessingWithImps([0, 1]);
    const r = applyAction(s, TRASH);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.cards["imp-2"]!.virusCounters).toBe(0);
    expect(r.state.cards[PAD]!.zone).toBe("corp:archives");
  });

  it("with no counter on Imp, the refusal is about Imp", () => {
    const r = applyAction(accessingWithImps([0]), TRASH);
    expect(r).toMatchObject({
      ok: false,
      error: "No Imp virus trash available.",
    });
  });
});

describe("What a trash during an access takes, and how often it can be used (CR 1.16.1, 7.1.4)", () => {
  /** PAD Campaign accessed with this card installed beside it. */
  function accessing(
    s: GameState,
    cardId: string,
  ): { s: GameState; actions: string[] } {
    const at = runToAccess(s, serverOf(s, cardId), cardId);
    return { s: at, actions: legalActions(at).map((a) => a.type) };
  }
  const ADONIS = "adonis-campaign-1";

  it("Salsette Slums removes one card each turn", () => {
    let s = withInstalled(
      ["pad-campaign", "adonis-campaign"],
      ["salsette-slums"],
    );
    s = toRunnerAction(runnerInstall(s, "salsette-slums-1"));
    s.runner.credits = 20;
    const first = accessing(s, PAD);
    expect(first.actions).toContain("access_rfg_paying_trash_cost");
    s = act(first.s, {
      type: "access_rfg_paying_trash_cost",
      cardId: PAD,
      slumsId: "salsette-slums-1",
    });
    const second = accessing(toRunnerAction(s), ADONIS);
    expect(second.actions).toContain("trash_accessed");
    expect(second.actions).not.toContain("access_rfg_paying_trash_cost");
  });

  it("Freedom Khumalo spends virus counters equal to the rez cost, once each turn", () => {
    let s = withInstalled(["pad-campaign", "adonis-campaign"], [], {
      runnerIdentity: "freedom-khumalo-crypto-anarchist",
    });
    // The counters are on the identity itself: spending those hosted on
    // other cards waits for the card data (cut C).
    const khumalo = s.runner.identityId;
    s.cards[khumalo]!.virusCounters = 9;
    s.runner.credits = 20;
    const first = accessing(s, PAD);
    s = act(first.s, {
      type: "access_trash_with_virus",
      cardId: PAD,
      sourceId: khumalo,
    });
    expect(s.cards[khumalo]!.virusCounters).toBe(7);
    expect(s.cards[PAD]!.zone).toBe("corp:archives");
    const second = accessing(toRunnerAction(s), ADONIS);
    expect(second.actions).toContain("trash_accessed");
    expect(second.actions).not.toContain("access_trash_with_virus");
  });

  it("Gourmand is trashed by the Runner, as a cost", () => {
    let s = withInstalled(["pad-campaign"], ["gourmand"]);
    s = toRunnerAction(runnerInstall(s, "gourmand-1"));
    const r = applyAction(accessing(s, PAD).s, {
      type: "access_trash_self_non_agenda_draw",
      cardId: PAD,
      gourmandId: "gourmand-1",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events.filter((e) => e.kind === "trash_card")).toContainEqual(
      expect.objectContaining({
        card: "gourmand-1",
        by: "runner",
        cause: "cost",
      }),
    );
  });

  it("a trash cost the Runner has the credits for is refused by what is missing, the additional cost (CR 1.16.10b)", () => {
    let s = withInstalled(["daniela-jorge-inacio"], ["imp", "easy-mark"]);
    s = toRunnerAction(runnerInstall(s, "imp-1"));
    s.runner.credits = 5;
    const at = runToAccess(s, serverOf(s, DANIELA), DANIELA);
    const run = applyAction(at, {
      type: "trash_accessed",
      cardId: DANIELA,
    });
    expect(run).toMatchObject({
      ok: false,
      error:
        "The Runner cannot pay the additional cost to trash Daniela Jorge Inácio.",
      cites: [{ number: "1.16.10b" }],
    });
  });

  it("Whizzard's credits pay the trash cost beside an additional cost (CR 1.16.10b)", () => {
    const s = withInstalled(
      ["daniela-jorge-inacio"],
      Array<string>(4).fill("easy-mark"),
      { runnerIdentity: "whizzard-master-gamer" },
    );
    s.runner.credits = 0;
    const at = runToAccess(s, serverOf(s, DANIELA), DANIELA);
    const r = applyAction(at, { type: "trash_accessed", cardId: DANIELA });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards[DANIELA]!.zone).toBe("corp:archives");
    expect(r.state.runner.hand).toHaveLength(2);
  });

  it("a trash cost the Runner lacks the credits for is refused for the credits, additional cost or not", () => {
    let s = withInstalled(
      ["daniela-jorge-inacio"],
      ["imp", ...Array<string>(4).fill("easy-mark")],
    );
    s = toRunnerAction(runnerInstall(s, "imp-1"));
    s.runner.credits = 1;
    const at = runToAccess(s, serverOf(s, DANIELA), DANIELA);
    expect(
      applyAction(at, { type: "trash_accessed", cardId: DANIELA }),
    ).toMatchObject({ ok: false, error: "Insufficient credits to trash." });
  });

  it("with Carnivore short of cards, Eye for an Eye still trashes the card; with no card left, neither does (CR 1.16.1)", () => {
    const corp = newGame({
      hq: ["pad-campaign"],
      grip: ["carnivore", "eye-for-an-eye", "easy-mark"],
    });
    setZone(corp, "corp:hq", [PAD]);
    let s = toRunnerAction(corp);
    setZone(s, "runner:grip", [
      "carnivore-1",
      "eye-for-an-eye-1",
      "easy-mark-1",
    ]);
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "carnivore-1"));
    s = act(s, {
      type: "play_event",
      cardId: "eye-for-an-eye-1",
      serverId: "hq",
    });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    expect(s.runner.hand).toEqual(["easy-mark-1"]);
    const none = snapshot(s);
    setZone(none, "runner:grip", []);
    expect(applyAction(none, { type: "access_trash_from_grip" }).ok).toBe(
      false,
    );
    const r = applyAction(s, { type: "access_trash_from_grip" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.cards[PAD]!.zone).toBe("corp:archives");
    expect(r.state.runner.hand).toEqual([]);
  });

  it("trashing with Eye for an Eye does not use up Carnivore's one use that turn (CR 9.2.7b)", () => {
    let s = newGame({
      hq: ["pad-campaign"],
      grip: ["carnivore", "eye-for-an-eye", "easy-mark"],
    });
    setZone(s, "corp:hq", [PAD]);
    s = toRunnerAction(s);
    setZone(s, "runner:grip", [
      "carnivore-1",
      "eye-for-an-eye-1",
      "easy-mark-1",
    ]);
    s.runner.credits = 20;
    s = toRunnerAction(runnerInstall(s, "carnivore-1"));
    s = act(s, {
      type: "play_event",
      cardId: "eye-for-an-eye-1",
      serverId: "hq",
    });
    s = walk(s, (x) => legalActions(x).some((a) => a.type === "access_card"));
    s = act(
      s,
      legalActions(s).find((a) => a.type === "access_card")!,
    );
    s = toRunnerAction(act(s, { type: "access_trash_from_grip" }));
    expect(s.cards[PAD]!.zone).toBe("corp:archives");

    // The same turn, two cards to trash and another card in HQ.
    putCard(s, "sure-gamble", "runner:grip", { id: "second-a" });
    putCard(s, "diesel", "runner:grip", { id: "second-b" });
    setZone(s, "corp:hq", []);
    putCard(s, "adonis-campaign", "corp:hq", { id: "adonis-2" });
    s = runToAccess(s, "hq", "adonis-2");
    s = act(s, { type: "access_trash_from_grip" });
    expect(s.cards["adonis-2"]!.zone).toBe("corp:archives");
    expect(s.runner.hand).toEqual([]);
  });

  it("the additional costs to steal are counted for an agenda accessed outside a run (CR 1.16.10, 1.16.5c)", () => {
    const s = newGame({ hq: ["obokata-protocol"] });
    expect(s.run).toBeNull();
    expect(stealCostParts(s, "obokata-protocol-1", "hq")).toHaveLength(1);
  });
});
