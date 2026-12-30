/**
 * Area 15, slice 15d: link, power counters, loading and "when it is empty",
 * and the abilities whose condition is static, one card at a time
 * (CR 1.7.2, 9.6.5, 9.6.7, 10.9). Each test names the rule it checks.
 */
import { suppressAbilities } from "../../../src/state/continuous/lingeringEffects.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import { trashCard } from "../../../src/state/hostingAndTrash/trash.js";
import { evalEffect } from "../../../src/effects/eval.js";
import { fx } from "../../../src/effects/ir/fx.js";
import {
  loadCounters,
  markCounterConditions,
} from "../../../src/state/keywordsAndCredits/loadAndEmpty.js";
import {
  markStaticCondition,
  noteStaticConditionNoEffect,
  noteStaticConditionWaits,
} from "../../../src/state/triggers/staticConditions.js";
import { resumePendingOnCorpDrawCard } from "../../../src/state/triggers/storedTriggers.js";
import {
  act,
  advance,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  rez,
  score,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import { hostCard, putCard, setLink, setZone } from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The Corp's first action, with exactly these cards in HQ and the grip. */
function start(
  hq: readonly string[] = [],
  grip: readonly string[] = [],
  corpIdentity = "the-syndicate-profit-over-principle",
): GameState {
  const s = newGame({
    // Neither default identity has an ability.
    corpIdentity,
    runnerIdentity: "the-catalyst-convention-breaker",
    rd: Array<string>(12).fill("hedge-fund"),
    stack: Array<string>(12).fill("sure-gamble"),
  });
  const deal = (zone: "corp:hq" | "runner:grip", defIds: readonly string[]) =>
    setZone(
      s,
      zone,
      defIds.map((d) => putCard(s, d, zone).id),
    );
  deal("corp:hq", hq);
  deal("runner:grip", grip);
  s.corp.credits = 40;
  s.runner.credits = 40;
  return s;
}

const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
const zone = (s: GameState, id: string) => s.cards[id]!.zone;
const labels = (s: GameState) => s.pendingChoice?.options.map((o) => o.label);
const waiting = (s: GameState, id: string) =>
  s.pendingAbilities.filter((p) => p.sourceId === id && p.status === "pending");

const effectOf = (ability: GameState["pendingAbilities"][number]) =>
  ability.payload?.kind === "inline_conditional" && ability.payload.effect;

describe("link is the Runner's alone (CR 1.7.2)", () => {
  it("both players see the Runner's link of 2, and a Corp with none", () => {
    const s = start();
    setLink(s, 2);
    const corp = getPublicView(s, "corp");
    const runner = getPublicView(s, "runner");
    expect([corp.self.link, corp.opponent.link]).toEqual([0, 2]);
    expect([runner.self.link, runner.opponent.link]).toEqual([2, 0]);
  });
});

describe("cards that place or remove their own power counters (CR 1.13.3, 9.6.5)", () => {
  it("Estelle Moon counts a card installed in a remote server's root, and none installed in HQ's", () => {
    let s = corpInstall(
      start(["estelle-moon", "pad-campaign", "embolus"]),
      "estelle-moon-1",
      "new",
    );
    s = rez(s, "estelle-moon-1");
    expect(power(s, "estelle-moon-1")).toBe(0);
    s = act(s, {
      type: "basic_install",
      cardId: "embolus-1",
      destination: { kind: "remote_root", serverId: "hq" },
    });
    expect(zone(s, "embolus-1")).toBe("server:hq:root");
    expect(power(s, "estelle-moon-1")).toBe(0);
    s = corpInstall(s, "pad-campaign-1", "new");
    expect(power(s, "estelle-moon-1")).toBe(1);
  });

  it("Perfect Recall gets a power counter as an agenda is scored from its server, and none for another server's", () => {
    const s = start();
    putCard(s, "hostile-takeover", "corp:hq");
    putCard(s, "hostile-takeover", "corp:hq");
    const near = scoreBeside(s, true);
    expect(power(near, "perfect-recall-1")).toBe(2);
    const far = scoreBeside(s, false);
    expect(power(far, "perfect-recall-1")).toBe(1);
  });

  /** Score Hostile Takeover with Perfect Recall in its server, or in HQ's root. */
  function scoreBeside(from: GameState, same: boolean): GameState {
    const s = structuredClone(from);
    putCard(s, "perfect-recall", "corp:hq");
    let next = act(s, {
      type: "basic_install",
      cardId: "perfect-recall-1",
      destination: same
        ? { kind: "new_remote" }
        : { kind: "remote_root", serverId: "hq" },
    });
    next = rez(next, "perfect-recall-1");
    expect(power(next, "perfect-recall-1")).toBe(1);
    next = corpInstall(
      next,
      "hostile-takeover-1",
      same ? { root: serverOf(next, "perfect-recall-1") } : "new",
    );
    next = toCorpAction(endTurn(advance(next, "hostile-takeover-1")));
    return score(advance(next, "hostile-takeover-1"), "hostile-takeover-1");
  }

  it("Embolus loses 1 power counter to a successful run on another server, and none while unrezzed", () => {
    const at = (rezzed: boolean) => {
      const s = toRunnerAction(start());
      const card = putCard(s, "embolus", "server:hq:root");
      card.rezzed = rezzed;
      card.powerCounters = 2;
      return passRun(act(s, { type: "basic_run", serverId: "archives" }));
    };
    expect(power(at(true), "embolus-1")).toBe(1);
    expect(power(at(false), "embolus-1")).toBe(2);
  });
});

describe("a card told to go to a score area that does not arrive (CR 4.9.5, 1.2.2)", () => {
  it.each([
    ["Runner", "add_to_runner_score_as_agenda"],
    ["Corp", "add_to_corp_score_as_agenda"],
  ] as const)(
    "Nanuq is removed from the game in place of leaving play for the %s's score area, and is not made an agenda",
    (_who, kind) => {
      const s = toRunnerAction(start());
      const nanuq = putCard(s, "nanuq", "runner:installed");
      const added = fx.do({ kind, agendaPoints: 1 });
      expect(evalEffect({ state: s, sourceId: nanuq.id }, added).ok).toBe(true);
      expect(nanuq.zone).toBe("removed-from-game");
      expect(nanuq.convertedInto).toBeUndefined();
      expect([s.runner.scoreArea, s.corp.scoreArea]).toEqual([[], []]);
    },
  );
});

describe("'when it is empty, trash it and …' is one instruction (CR 9.11.3, 10.9.1)", () => {
  it("Rex Campaign asks which benefit, says what each does, and trashes itself and gives it in one instruction", () => {
    let s = corpInstall(start(["rex-campaign"]), "rex-campaign-1", "new");
    s = rez(s, "rex-campaign-1");
    s.cards["rex-campaign-1"]!.powerCounters = 1;
    s.corp.badPublicity = 1;
    s = toTurnBeginChoice(toRunnerAction(s), "corp");
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(labels(s)).toEqual(["Remove 1 bad publicity", "Gain 5[credit]"]);
    for (const option of s.pendingChoice!.options) {
      expect(option.effect).toMatchObject({ op: "seq", oneInstruction: true });
    }
    const after = takeOffer(s, "Remove 1 bad publicity");
    expect(zone(after, "rex-campaign-1")).toBe("corp:archives");
    expect(after.corp.badPublicity).toBe(0);
    expect(after.corp.credits).toBe(s.corp.credits);
  });

  it("Nico Campaign's trash and its card are one instruction", () => {
    let s = corpInstall(start(["nico-campaign"]), "nico-campaign-1", "new");
    s = rez(s, "nico-campaign-1");
    const nico = s.cards["nico-campaign-1"]!;
    nico.hostedCredits = 0;
    markCounterConditions(s);
    expect(waiting(s, nico.id)).toHaveLength(1);
    expect(effectOf(waiting(s, nico.id)[0]!)).toEqual({
      op: "seq",
      oneInstruction: true,
      effects: [fx.do({ kind: "trash_self" }), fx.draw("corp", 1)],
    });
  });

  it("Side Hustle's credits, trash and card are one instruction, and wait for the sixth credit", () => {
    const s = toRunnerAction(start());
    const hustle = putCard(s, "side-hustle", "runner:installed");
    hustle.hostedCredits = 5;
    markCounterConditions(s);
    expect(waiting(s, hustle.id)).toEqual([]);
    hustle.hostedCredits = 6;
    markCounterConditions(s);
    expect(waiting(s, hustle.id)).toHaveLength(1);
    expect(effectOf(waiting(s, hustle.id)[0]!)).toEqual({
      op: "seq",
      oneInstruction: true,
      effects: [
        fx.do({ kind: "take_hosted_credits", amount: 999 }),
        fx.do({ kind: "trash_self" }),
        fx.draw("runner", 1),
      ],
    });
  });
});

describe("what is empty, and what it does then (CR 9.6.7a, 10.9.1)", () => {
  it("Bank Job waits to be trashed, and only that, once its last credit is gone, and not before", () => {
    const s = toRunnerAction(start());
    const job = putCard(s, "bank-job", "runner:installed");
    loadCounters(s, job, "hostedCredits", 8);
    markCounterConditions(s);
    expect(waiting(s, job.id)).toEqual([]);
    job.hostedCredits = 0;
    markCounterConditions(s);
    expect(waiting(s, job.id)).toHaveLength(1);
    expect(effectOf(waiting(s, job.id)[0]!)).toEqual({
      op: "seq",
      oneInstruction: true,
      effects: [fx.do({ kind: "trash_self" })],
    });
  });
});

describe("an ability with a static condition is not marked twice (CR 9.6.7c, 9.6.7d)", () => {
  const ready = () => {
    const s = toRunnerAction(start());
    putCard(s, "bank-job", "runner:installed", { id: "a" });
    putCard(s, "bank-job", "runner:installed", { id: "b" });
    return s;
  };
  const mark = (s: GameState, sourceId: string, abilityKey = "one") => {
    markStaticCondition(s, {
      sourceId,
      abilityKey,
      effect: { op: "do", action: { kind: "trash_self" } },
      because: "test",
    });
    return waiting(s, sourceId).filter((p) => p.abilityKey === abilityKey)
      .length;
  };
  /** A question is open, so the ability that asked it is still resolving. */
  const asking = (s: GameState) =>
    evalEffect({ state: s, sourceId: "a" }, fx.mayChargeChoose());

  it("an ability waiting for an answer holds back itself, not its card's other ability, nor another card's of the same name", () => {
    const s = ready();
    putCard(s, "earthrise-hotel", "runner:installed").powerCounters = 1;
    expect(asking(s).ok).toBe(true);
    expect(s.pendingChoice).toBeTruthy();
    noteStaticConditionWaits(s, { sourceId: "a", abilityKey: "one" });
    expect(mark(s, "a")).toBe(0);
    expect(mark(s, "a", "two")).toBe(1);
    expect(mark(s, "b")).toBe(1);
  });

  it("two cards whose abilities did nothing in one step both stay quiet, until the next step", () => {
    const s = ready();
    noteStaticConditionNoEffect(s, "a");
    noteStaticConditionNoEffect(s, "b");
    noteStaticConditionNoEffect(s, "b");
    expect(s.turn.staticConditionNoEffect?.sourceIds).toEqual(["a", "b"]);
    expect([mark(s, "a"), mark(s, "b")]).toEqual([0, 0]);
    const later = act(s, { type: "basic_gain_credit" });
    expect(later.timingKey).not.toBe(s.timingKey);
    noteStaticConditionNoEffect(later, "b");
    expect(later.turn.staticConditionNoEffect?.sourceIds).toEqual(["b"]);
    expect([mark(later, "a"), mark(later, "b")]).toEqual([1, 0]);
  });
});

describe("two copies of Bug, one Corp draw (CR 9.6.5a, 10.3.2)", () => {
  const drawn = () => {
    const s = start();
    putCard(s, "bug", "runner:installed");
    putCard(s, "bug", "runner:installed");
    s.runner.credits = 4;
    return act(s, { type: "basic_draw" });
  };

  it("the second is offered after the first is answered, and not lost while the first is open", () => {
    const s = drawn();
    const first = s.pendingChoice!.sourceId;
    resumePendingOnCorpDrawCard(s);
    expect(s.pendingChoice!.sourceId).toBe(first);
    const second = takeOffer(s, "bug-pay");
    expect(second.pendingChoice).toBeTruthy();
    expect(second.pendingChoice!.sourceId).not.toBe(first);
    expect(takeOffer(second, "bug-pay").runner.credits).toBe(0);
  });
});

describe("Wyrm breaks only ice with 0 or less strength (CR 9.5.1)", () => {
  it("it is not offered on Ice Wall at strength 1, and is at strength 0", () => {
    let s = corpInstall(start(["ice-wall"]), "ice-wall-1", { ice: "hq" });
    s = toRunnerAction(s);
    putCard(s, "wyrm", "runner:installed");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    const breaks = (x: GameState) =>
      legalActions(x).filter((a) => a.type === "break_subroutine");
    expect(breaks(s)).toEqual([]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "wyrm-1",
      abilityId: "wyrm-weaken",
    });
    expect(breaks(s)).not.toEqual([]);
  });
});

describe("Flux Capacitor: the first time you break a subroutine during each encounter with host ice (CR 9.6.5, 10.10.2)", () => {
  /** The Runner encounters `ice`, which hosts Flux Capacitor; a card can be charged. */
  function encounter(
    ice: string,
    setUp: (s: GameState) => void = () => {},
  ): GameState {
    let s = corpInstall(start([ice]), `${ice}-1`, { ice: "hq" });
    s = toRunnerAction(s);
    putCard(s, "earthrise-hotel", "runner:installed").powerCounters = 1;
    hostCard(s, "flux-capacitor", `${ice}-1`, { installed: true });
    setUp(s);
    return startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
  }
  const asked = (s: GameState) => s.pendingChoice?.sourceId;
  const FLUX = "flux-capacitor-1";

  it("losing [click] to break one of Eli 1.0's subroutines offers it, and the second break does not", () => {
    let s = encounter("eli-1-0");
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(asked(s)).toBe(FLUX);
    s = takeOffer(s);
    expect(power(s, "earthrise-hotel-1")).toBe(2);
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    expect(asked(s)).toBeUndefined();
  });

  it.each([[[0]], [[0, 1]], [[0, 1, 2]]])(
    "breaking Fairchild 3.0's subroutines %j at once offers it",
    (subIndexes) => {
      const s = encounter("fairchild-3-0");
      const next = act(s, { type: "break_bioroid_subroutines", subIndexes });
      expect(asked(next)).toBe(FLUX);
      expect(power(takeOffer(next), "earthrise-hotel-1")).toBe(2);
    },
  );

  // An unrezzed card in the root opens the interrupt window (CR 9.2.9c).
  it("with Tyr's Hand in the root, it is offered once both players pass and the subroutine is broken", () => {
    let s = encounter("eli-1-0", (x) => {
      putCard(x, "tyrs-hand", "server:hq:root");
    });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(asked(s)).toBeUndefined();
    s = act(act(s, { type: "pass_window" }), { type: "pass_window" });
    expect(s.run!.encounter!.broken[0]).toBe(true);
    expect(asked(s)).toBe(FLUX);
    expect(power(takeOffer(s), "earthrise-hotel-1")).toBe(2);
  });

  it("Tyr's Hand preventing the break leaves it unoffered", () => {
    let s = encounter("eli-1-0", (x) => {
      putCard(x, "tyrs-hand", "server:hq:root");
    });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    s = act(act(s, { type: "pass_window" }), {
      type: "rez_asset",
      cardId: "tyrs-hand-1",
    });
    s = act(s, {
      type: "use_paid_ability",
      cardId: "tyrs-hand-1",
      abilityId: "tyrs-hand-prevent",
    });
    expect(s.run!.encounter!.broken[0]).toBe(false);
    expect(asked(s)).toBeUndefined();
  });

  it("Botulus breaking a subroutine of the ice hosting both offers it", () => {
    const s = encounter("eli-1-0", (x) => {
      hostCard(x, "botulus", "eli-1-0-1", { installed: true }).virusCounters =
        1;
    });
    const botulus = legalActions(s).find(
      (a) => a.type === "use_paid_ability" && a.cardId === "botulus-1",
    );
    expect(asked(act(s, botulus!))).toBe(FLUX);
  });

  /** `s` once Flux Capacitor's offer, waiting with others, is chosen to go first. */
  const fluxFirst = (s: GameState) =>
    asked(s) === FLUX ? s : takeOffer(s, `trigger:${waiting(s, FLUX)[0]!.id}`);

  it("Curupira still gets its counter, and Cyberdelia its credit, for a full break that Flux Capacitor answers", () => {
    const s = encounter("ice-wall", (x) => {
      putCard(x, "curupira", "runner:installed");
      putCard(x, "cyberdelia", "runner:installed");
    });
    const broken = act(s, {
      type: "use_paid_ability",
      cardId: "curupira-1",
      abilityId: "curupira-break",
    });
    const after = declineOffer(fluxFirst(broken));
    expect(power(after, "curupira-1")).toBe(1);
    // 1 credit to break, 1 from Cyberdelia.
    expect(after.runner.credits).toBe(s.runner.credits);
  });

  it("Corroder's full break of the outermost ice offers both Hippo and Flux Capacitor, in the order the Runner chooses", () => {
    let s = encounter("ice-wall", (x) => {
      putCard(x, "corroder", "runner:installed");
      putCard(x, "hippo", "runner:installed");
      putCard(x, "cyberdelia", "runner:installed");
    });
    const credits = s.runner.credits;
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    // Both wait together, so the Runner chooses the order (CR 9.2.8d).
    const trigger = (id: string) => `trigger:${waiting(s, id)[0]!.id}`;
    expect(s.pendingChoice?.options.map((option) => option.id).sort()).toEqual(
      [trigger(FLUX), trigger("hippo-1")].sort(),
    );
    expect(s.runner.credits).toBe(credits);
    const hippoFirst = takeOffer(s, trigger("hippo-1"));
    expect(asked(hippoFirst)).toBe("hippo-1");
    const thenFlux = takeOffer(hippoFirst, "decl:decline");
    expect(asked(thenFlux)).toBe(FLUX);
    // Flux Capacitor first: its charge resolves while the ice is installed.
    const fluxed = takeOffer(fluxFirst(s));
    expect(power(fluxed, "earthrise-hotel-1")).toBe(2);
    expect(asked(fluxed)).toBe("hippo-1");
    expect(takeOffer(fluxed, "decl:decline").pendingChoice).toBeFalsy();
  });

  it("e3 Feedback Implants and Flux Capacitor each make their offer for the first break", () => {
    let s = encounter("eli-1-0", (x) => {
      putCard(x, "e3-feedback-implants", "runner:installed");
    });
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(asked(s)).toBe("e3-feedback-implants-1");
    s = declineOffer(s);
    expect(asked(s)).toBe(FLUX);
  });

  it("is not offered for the second break when it was blank for the first", () => {
    let s = encounter("eli-1-0", (x) => suppressAbilities(x, FLUX));
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 0 });
    expect(asked(s)).toBeUndefined();
    s.lingeringEffects = [];
    s = act(s, { type: "break_bioroid_subroutine", subIndex: 1 });
    expect(asked(s)).toBeUndefined();
  });

  it("Hippo asks the Runner, and only for the first full break each turn", () => {
    let s = encounter("ice-wall", (x) => {
      trashCard(x, FLUX, { by: null });
      putCard(x, "corroder", "runner:installed");
      putCard(x, "hippo", "runner:installed");
    });
    const breakIt: Action = {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    };
    s = act(s, breakIt);
    expect(asked(s)).toBe("hippo-1");
    expect(s.pendingChoice!.chooser).toBe("runner");
    expect(s.pendingChoice!.options.map((option) => option.label)).toEqual([
      "Remove Hippo from the game to trash Ice Wall",
      "Decline",
    ]);
    s = passRun(takeOffer(s, "decl:decline"));
    s = startRun(s, "hq", "encounter_ice", 0);
    s = act(s, breakIt);
    expect(s.run!.encounter!.broken).toEqual([true]);
    expect(asked(s)).toBeUndefined();
  });
});
