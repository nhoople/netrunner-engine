/**
 * What a run field says of a card that moved goes with the name when the run
 * passes it from one field to another (CR 1.12.1, 10.2.2a).
 *
 * A run hands some names on: the ice an encounter was suspended at becomes
 * the ice it resumes at, a waiting breach's first card becomes this breach's.
 * If the card moved through a hidden zone while the first field named it, a
 * seat that lost track of it may not get it from the second one either. Each
 * case runs the engine's own code for the hand-over twice: with the card
 * moved to HQ and back before it, and with the card left alone, where every
 * seat still sees the name.
 *
 * run-names-no-moved-card.test.ts plays the lines a game can reach.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import { evalEffect } from "../../../src/effects/eval.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import {
  armNestedBreachIfPending,
  beginQueuedBreach,
  breachServerNow,
} from "../../../src/state/access/access.js";
import {
  endAccessOutsideBreach,
  startPendingAccess,
} from "../../../src/state/access/accessOutsideBreach.js";
import type { PublicRunState } from "../../../src/state/types/publicView.js";
import type { RunState } from "../../../src/state/types/run.js";
import { listCardInRun } from "../../../src/state/visibility/runCardNames.js";
import {
  becomeNewObjects,
  cardsInZone,
  moveCard,
  settleObjects,
} from "../../../src/state/zones.js";
import { STEPS } from "../../../src/timing/graph.js";
import { newGame, startRun } from "../../helpers/game.js";
import { hostCard, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { walk } from "../../helpers/walk.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The ice the run names: Ice Wall, or the ice a test puts in its place. */
const ICE = "ice-wall-1";
const OTHER = "enigma-1";
const IN_HQ = "hedge-fund-1";
const SOURCE = "data-dealer-1";

type Field = keyof PublicRunState;

/** The Runner encounters `ice` (Ice Wall) protecting HQ, with Enigma behind it. */
function encounter(ice = "ice-wall"): GameState {
  const s = newGame({
    hq: ["hedge-fund"],
    rd: ["hedge-fund", "hedge-fund"],
    grip: ["data-dealer"],
  });
  putCard(s, ice, "server:hq:ice", { id: ICE });
  putCard(s, "enigma", "server:hq:ice");
  s.corp.credits = 20;
  s.runner.credits = 20;
  return startRun(s, "hq", "encounter_ice", 0, { rez: [ICE] });
}

/** The card goes through HQ and back to its place, still rezzed if it was. */
function throughHq(s: GameState, id: string): void {
  const { zone, rezzed } = s.cards[id]!;
  const index = cardsInZone(s, zone).indexOf(id);
  moveCard(s, id, "corp:hq");
  settleObjects(s);
  moveCard(s, id, zone, { index });
  settleObjects(s);
  Object.assign(s.cards[id]!, { rezzed, faceup: rezzed });
}

function resolve(s: GameState, action: Primitive, sourceId = SOURCE): void {
  const done = evalEffect({ state: s, sourceId }, { op: "do", action });
  expect(done).toEqual({ ok: true });
}

function nextStep(
  s: GameState,
  key: "run.movement" | "breach.complete",
): string {
  const { next } = STEPS[key];
  return typeof next === "function" ? next(s) : next!;
}

interface HandOver {
  name: string;
  /** Name the ice in the field the engine hands on, if the run does not yet. */
  arrange?: (s: GameState, run: RunState) => void;
  act: (s: GameState, run: RunState) => void;
  to: Field[];
}

const HAND_OVERS: HandOver[] = [
  {
    name: "ice whose encounter a forced encounter interrupts (Ganked!)",
    act: (s, run) => {
      run.accessingCardId = OTHER;
      resolve(s, { kind: "force_encounter_accessed_ice" });
    },
    to: ["suspendedEncounter", "resumeEncounterIceId"],
  },
  {
    name: "ice whose encounter another encounter interrupts (Konjin)",
    act: (s) => {
      s.cards[OTHER]!.rezzed = true;
      resolve(s, {
        kind: "set_nested_encounter_then_resume_source",
        iceId: OTHER,
      });
    },
    to: ["suspendedEncounter"],
  },
  {
    name: "ice a breach during its encounter returns to",
    act: (s) =>
      resolve(s, { kind: "breach_server_during_encounter", server: "rd" }),
    to: ["pendingNestedBreach"],
  },
  {
    name: "ice a breach an ability makes returns to",
    act: (s) => breachServerNow(s, SOURCE, "rd"),
    to: ["pendingNestedBreach"],
  },
  {
    name: "what a waiting breach names, when it begins",
    arrange: (_s, run) => {
      run.pendingNestedBreach = {
        server: "hq",
        cannotAccessRoot: true,
        resumeIceId: ICE,
        firstAccessCardId: ICE,
        trashIceAtBreachEnd: ICE,
      };
    },
    act: (s) => expect(armNestedBreachIfPending(s)).toBe(true),
    to: [
      "suspendedEncounter",
      "resumeEncounterIceId",
      "firstHqAccessCardId",
      "kitsuneIceToTrashAtBreachEnd",
    ],
  },
  {
    name: "what a queued breach names, when it begins",
    arrange: (_s, run) => {
      run.queuedBreachesAfterCurrent = [
        { server: "hq", firstAccessCardId: ICE, trashIceAtBreachEnd: ICE },
      ];
    },
    act: (s) => expect(beginQueuedBreach(s)).toBe(true),
    to: ["firstHqAccessCardId", "kitsuneIceToTrashAtBreachEnd"],
  },
  {
    name: "ice whose encounter an access interrupts (Otoroshi)",
    arrange: (s) => {
      s.pendingAccess = { sourceId: SOURCE, cardId: IN_HQ };
    },
    act: (s) => expect(startPendingAccess(s)).toBe(true),
    to: ["accessOutsideBreach"],
  },
  {
    name: "ice whose encounter goes on after an access",
    arrange: (_s, run) => {
      run.accessOutsideBreach = {
        sourceId: SOURCE,
        resumeTimingKey: "run.checkSubs",
        encounter: run.encounter!,
      };
      run.encounter = null;
    },
    act: (s) => endAccessOutsideBreach(s),
    to: ["encounter"],
  },
  {
    name: "ice whose encounter goes on after a forced one",
    arrange: (_s, run) => {
      run.suspendedEncounter = run.encounter!;
      run.resumeEncounterIceId = ICE;
      run.encounter = null;
    },
    act: (s) => expect(nextStep(s, "run.movement")).toBe("run.encounterPaw"),
    to: ["encounter"],
  },
  {
    name: "ice whose encounter goes on after a breach (Shiro)",
    arrange: (_s, run) => {
      run.suspendedEncounter = run.encounter!;
      run.resumeEncounterIceId = ICE;
      run.nestedBreachFromEncounter = true;
      run.encounter = null;
    },
    act: (s) => expect(nextStep(s, "breach.complete")).toBe("run.encounterPaw"),
    to: ["encounter"],
  },
  {
    name: "passed ice encountered again for the only card in HQ (Sisyphus Protocol)",
    arrange: (s, run) => {
      run.pendingReencounterIceId = ICE;
      for (const id of s.corp.hand.filter((x) => x !== IN_HQ)) {
        moveCard(s, id, "corp:rd");
      }
    },
    act: (s) => {
      resolve(s, { kind: "trash_hq_reencounter_passed_ice" });
      expect(s.pendingChoice, "the one card is no choice").toBeNull();
      expect(s.corp.hand).toEqual([]);
    },
    to: ["reencounterIceId"],
  },
  {
    name: "passed ice encountered again for a chosen card in HQ (Sisyphus Protocol)",
    arrange: (_s, run) => {
      run.pendingReencounterIceId = ICE;
    },
    act: (s) =>
      resolve(s, {
        kind: "trash_hq_reencounter_passed_ice_resolve",
        cardId: IN_HQ,
      }),
    to: ["reencounterIceId"],
  },
  {
    name: "passed ice encountered again for credits (Sisyphus Protocol)",
    arrange: (_s, run) => {
      run.pendingReencounterIceId = ICE;
    },
    act: (s) =>
      resolve(s, { kind: "pay_credits_reencounter_passed_ice", credits: 1 }),
    to: ["reencounterIceId"],
  },
];

describe("a name passed on inside the run", () => {
  it.each(HAND_OVERS)("$name", ({ arrange, act, to }) => {
    for (const moved of [false, true]) {
      const s = encounter();
      arrange?.(s, s.run!);
      if (moved) throughHq(s, ICE);
      act(s, s.run!);
      for (const field of to) {
        // The engine's own rules read the field as before.
        expect(JSON.stringify(s.run![field as keyof RunState])).toContain(ICE);
        for (const viewer of ["runner", "spectator"] as const) {
          const shown = JSON.stringify(engineIdView(s, viewer).run![field]);
          expect(
            (shown ?? "").includes(ICE),
            `${viewer} sees ${field}, card ${moved ? "" : "not "}moved`,
          ).toBe(!moved);
        }
      }
    }
  });
});

describe("an ability that names a card in the run names that card", () => {
  const RIG = "runner:installed";

  /** [card, the ice it breaks, what its ability does] */
  const BREAKERS: Array<[string, string, Primitive]> = [
    ["sage", "ice-wall", { kind: "break_code_gate_or_barrier" }],
    ["adept", "ice-wall", { kind: "break_sentry_or_barrier" }],
    ["savant", "enigma", { kind: "break_sentry_or_code_gates" }],
    [
      "savant",
      "rototurret",
      { kind: "break_sentry_or_code_gates", mode: "sentry" },
    ],
    ["umbrella", "enigma", { kind: "break_encounter_subroutine" }],
  ];

  it.each(BREAKERS)("%s broke a subroutine of %s", (breaker, ice, action) => {
    const s = encounter(ice);
    const { id } = putCard(s, breaker, RIG);
    resolve(s, action, id);
    expect(s.run!.encounter!.broken).toContain(true);
    expect(s.run!.breakersThatBroke).toEqual([id]);
  });

  it("Botulus broke a subroutine of its host", () => {
    const s = encounter();
    const { id } = hostCard(s, "botulus", ICE, { installed: true });
    resolve(s, { kind: "break_host_subroutine" }, id);
    expect(s.run!.encounter!.broken).toEqual([true]);
    expect(s.run!.breakersThatBroke).toEqual([id]);
  });

  it("Matryoshka broke a subroutine with a hosted copy", () => {
    const s = encounter();
    const { id } = putCard(s, "matryoshka", RIG);
    const hosted = hostCard(s, "matryoshka", id, { faceup: true });
    resolve(s, { kind: "break_resolve", amount: 1, hostedId: hosted.id }, id);
    expect(s.run!.encounter!.broken).toEqual([true]);
    expect(s.run!.breakersThatBroke).toEqual([id]);
  });

  it("Project Wotan and Project Kusanagi gave this ice a subroutine", () => {
    const s = encounter("eli-1-0");
    resolve(s, {
      kind: "grant_approached_rezzed_bioroid_etr_subroutine_this_run",
    });
    expect(s.run!.thunderboltGrantedIceIds).toEqual([ICE]);
    resolve(s, { kind: "grant_kusanagi_net_subroutine_resolve", iceId: OTHER });
    expect(s.run!.thunderboltGrantedIceIds).toEqual([ICE, OTHER]);
  });

  it("the program each ability installed, for the end of the run", () => {
    const s = encounter();
    const ids = ["sage", "adept", "savant"].map((c) => putCard(s, c, RIG).id);
    const mark = (cardId: string, until: "return_to_stack" | "trash") =>
      resolve(s, {
        kind: "mark_installed_program",
        cardId,
        until: `run_end_${until}`,
      });
    mark(ids[0]!, "return_to_stack");
    expect(s.run!.betaBuildTrackedInstallId).toBe(ids[0]);
    mark(ids[1]!, "trash");
    expect(s.run!.dianaInstalledProgramIds).toEqual([ids[1]]);
    mark(ids[2]!, "trash");
    expect(s.run!.dianaInstalledProgramIds).toEqual([ids[1], ids[2]]);
  });

  it("no program, when the ability does nothing with it later", () => {
    const s = encounter();
    const { id } = putCard(s, "sage", "runner:grip");
    resolve(s, { kind: "install_program_from_grip_paying_cost", cardId: id });
    expect(s.runner.installed).toContain(id);
    expect(s.run!.dianaInstalledProgramIds ?? []).toEqual([]);
    expect(s.run!.identityInstalledProgramId).toBeUndefined();
  });

  it("the ice Always Have a Backup Plan bypasses, unless it moved since", () => {
    for (const moved of [false, true]) {
      const s = encounter();
      expect(s.run!.lastEncounteredIceId).toBe(ICE);
      if (moved) throughHq(s, ICE);
      resolve(s, {
        kind: "backup_plan_may_rerun_ignore_additional_costs_bypass_last_ice",
      });
      const rerun = s.pendingChoice!.options!.find(
        (o) => o.id === "backup-rerun",
      );
      expect(JSON.stringify(rerun).includes(ICE)).toBe(!moved);
    }
  });

  it("ice passed unrezzed", () => {
    let s = encounter();
    moveCard(s, OTHER, "corp:rd");
    const { id } = putCard(s, "enigma", "server:hq:ice", { id: "inner" });
    const sage = putCard(s, "sage", RIG).id;
    resolve(s, { kind: "break_code_gate_or_barrier" }, sage);
    s = walk(s, (x) => !!x.run?.lastPassedUnrezzedIceId);
    expect(s.run!.lastPassedUnrezzedIceId).toBe(id);
    expect(s.run!.lastPassedRezzedIceId).toBe(ICE);
  });
});

describe("the same abilities with no run", () => {
  const noRun = () =>
    newGame({ hq: ["hedge-fund"], rd: ["hedge-fund"], grip: ["data-dealer"] });

  it("nothing is noted, and nothing fails", () => {
    const s = noRun();
    const { id } = putCard(s, "sage", "runner:installed");
    resolve(s, {
      kind: "mark_installed_program",
      cardId: id,
      until: "run_end_trash",
    });
    resolve(s, { kind: "trash_ice_rezzed_this_run", pick: "first" });
    resolve(s, { kind: "may_rez_event_derezzed_ice_ignore_costs" });
    expect(s.pendingChoice).toBeNull();
    const wisp = putCard(s, "will-o-the-wisp", "server:hq:root").id;
    resolve(s, { kind: "resolve_will_o_wisp" }, wisp);
    expect(s.cards[wisp]!.zone).toBe("corp:archives");
    expect(s.run).toBeNull();
  });

  it("a breach waits outside a run, with the root or without it", () => {
    for (const [action, cannotAccessRoot] of [
      [{ kind: "breach_server_during_encounter", server: "rd" }, true],
      [{ kind: "breach_server_standalone", server: "rd" }, false],
    ] as const) {
      const s = noRun();
      resolve(s, action);
      expect(s.pendingStandaloneBreach?.serverId).toBe("rd");
      expect(s.pendingStandaloneBreach?.cannotAccessRoot ?? false).toBe(
        cannotAccessRoot,
      );
    }
  });
});

describe("a shuffled deck", () => {
  it("a name of a card in it is of the earlier object (CR 1.12.3)", () => {
    const s = encounter();
    const top = s.corp.deck[0]!;
    listCardInRun(s.run!, "accessedCardIds", top);
    const sees = () =>
      JSON.stringify(engineIdView(s, "runner").run!.accessedCardIds);
    becomeNewObjects(s, [top]);
    settleObjects(s);
    expect(s.run!.earlierObjectNames).toEqual([
      {
        place: "accessedCardIds[]",
        cardId: top,
        count: 1,
        lost: { corp: 1, runner: 1, spectator: 1 },
      },
    ]);
    expect(sees()).not.toContain(top);
  });
});

describe("ice derezzed during a breach that interrupted its encounter (CR 6.9.4, 9.2.8d)", () => {
  it("the run moves on, and what waited for the breach goes on too", () => {
    const s = encounter();
    const run = s.run!;
    run.suspendedEncounter = run.encounter!;
    run.resumeEncounterIceId = ICE;
    run.nestedBreachFromEncounter = true;
    run.encounter = null;
    s.cards[ICE]!.rezzed = false;
    s.heldUntilBreachEnds = {
      continuation: {
        sourceId: ICE,
        effects: [
          {
            op: "do",
            action: { kind: "gain_credits", side: "corp", amount: 3 },
          },
        ],
      },
      abilityIds: [],
    };
    const before = s.corp.credits;
    expect(nextStep(s, "breach.complete")).toBe("run.movement");
    expect(s.heldUntilBreachEnds).toBeNull();
    expect(s.corp.credits).toBe(before + 3);
  });
});
