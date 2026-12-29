/**
 * Every place in the run that can hold text, and whether it can name a card
 * (FX-run-card-ids).
 *
 * The run names cards by engine id, and an id stays the same when its card
 * moves. A card that moves to another zone is a new object (CR 1.12.1), and
 * a facedown card is hidden from the other side (CR 10.2.2a, 10.2.2b), so
 * once a card in HQ is installed facedown again, no place in the run may
 * tell the Runner or a spectator that it is the card named there. A card
 * that has not moved is still named.
 *
 * `RUN_TEXT` lists every place by its path in `RunState`, read from the
 * type: a new field of the run that holds text, or a new inner field of an
 * object on it, fails `typecheck:tests` here until someone decides what it
 * holds. `run-fields-in-view.test.ts` decides whether the field reaches a
 * seat at all.
 *
 * - "card": a card's id. Each is tested below.
 * - "card_in_text": text with a card's id in it, tested the same way.
 * - "effect": an effect, which may name a card it chose. Tested the same way.
 * - "own_rule": names a card, but no seat gets it as it is: the field is
 *   stripped, or reshaped by the access rules (`shownAccesses`,
 *   `candidatesNow`), which have their own tests.
 * - "no_card": never names a card by its id.
 *
 * In a path, `[]` is a list's item, `{}` a record's key, `.*` its value and
 * `.#` the value under a number.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type { Effect } from "../../../src/effects/ir/effect.js";
import type { Primitive } from "../../../src/effects/ir/primitive.js";
import type { Viewer } from "../../../src/state/types/publicView.js";
import type { RunState } from "../../../src/state/types/run.js";
import {
  carryEarlierNames,
  listCardInRun,
  nameCardInRun,
  namedAgainInRun,
  objectNamedInRun,
} from "../../../src/state/visibility/runCardNames.js";
import { moveCard, settleObjects } from "../../../src/state/zones.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  startRun,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import {
  newRemote,
  playToRunnerAction,
  putCard,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

type Join<P extends string, K extends string> = P extends "" ? K : `${P}.${K}`;

/**
 * The path of every place in `T` that holds text, unless it is one of a
 * fixed set or a server. A zone counts: `hosted:<id>` names the host.
 */
type TextPlaces<T, P extends string = ""> = T extends string
  ? string extends T
    ? P
    : "hosted:card" extends T
      ? P
      : never
  : T extends Effect | Primitive
    ? P
    : T extends readonly (infer Item)[]
      ? TextPlaces<Item, `${P}[]`>
      : T extends object
        ? string extends keyof T
          ? `${P}{}` | TextPlaces<T[keyof T], `${P}.*`>
          : number extends keyof T
            ? TextPlaces<T[keyof T], `${P}.#`>
            : {
                [K in keyof T & string]-?: TextPlaces<T[K], Join<P, K>>;
              }[keyof T & string]
        : never;

type Holds = "card" | "card_in_text" | "effect" | "own_rule" | "no_card";

const RUN_TEXT = {
  accessingCardId: "own_rule",
  accessLeftCardId: "own_rule",
  neutralizeAllThreatsCardId: "own_rule",
  firstOperationFreeCardId: "own_rule",
  trashFirstNonAgendaCardId: "own_rule",
  byAnyMeansCardId: "own_rule",
  dtwnRngKeySourceId: "card",
  howlerId: "card",
  howlerInstalledIceId: "card",
  betaBuildTrackedInstallId: "card",
  resumeTimingKeyAfterBreach: "no_card",
  firstHqAccessCardId: "card",
  corpChosenHqCardId: "card",
  stealForbiddenAccessCardId: "card",
  kitsuneIceToTrashAtBreachEnd: "card",
  runSourceId: "card",
  onSuccessfulRunEffect: "effect",
  onRunEndEffect: "effect",
  persistentAmazeSourceId: "card",
  winCompileInstalledProgramId: "card",
  delayedRunEndChoice: "card_in_text",
  firstEncounteredIceId: "card",
  lastPassedUnrezzedIceId: "card",
  lastPassedRezzedIceId: "card",
  eventDerezzedIceId: "card",
  iceRezzedDuringApproachId: "card",
  pendingReencounterIceId: "card",
  reencounterIceId: "card",
  resumeEncounterIceId: "card",
  forceEncounterIceId: "card",
  breachInsteadDecisionFrom: "card",
  breachInsteadDecisionAction: "effect",
  trashFirstFullyBrokenSubtype: "no_card",
  whistleblowerNamedTitle: "no_card",
  backupPlanBypassIceId: "card",
  bypassNextEncounterIceId: "card",
  lastEncounteredIceId: "card",
  identityInstalledProgramId: "card",
  identityInstalledProgramTrashUnlessSubtype: "no_card",
  "encounter.iceId": "card",
  "pendingNestedBreach.resumeIceId": "card",
  "pendingNestedBreach.firstAccessCardId": "card",
  "pendingNestedBreach.trashIceAtBreachEnd": "card",
  "queuedBreachesAfterCurrent[].firstAccessCardId": "card",
  "queuedBreachesAfterCurrent[].trashIceAtBreachEnd": "card",
  "encounter.freeBreaksRemaining.breakerId": "card",
  "encounter.breakersThatBrokeThisEncounter[]": "card",
  "encounter.grantedSubtypes[]": "no_card",
  "encounter.brokenBySource.#": "card",
  "encounter.fullyBrokenBySource": "card",
  "encounter.firstBreakChargeFiredIds[]": "card",
  "encounter.hostFullyBrokenFiredIds[]": "card",
  "accessCandidates[]": "own_rule",
  "accessedCardIds[]": "own_rule",
  "accessCandidateZones[].zone": "own_rule",
  "accessCandidateZones[].cardId": "own_rule",
  "accessedCardZones[].zone": "own_rule",
  "accessedCardZones[].cardId": "own_rule",
  "accessedObjectsThisRun[].cardId": "own_rule",
  "prunedAccessCandidateIds[]": "own_rule",
  "cardsEnteredRootSinceCheckpoint[]": "own_rule",
  "pendingRootEntryIds[]": "own_rule",
  "earlierObjectNames[].cardId": "own_rule",
  "earlierObjectNames[].place": "own_rule",
  "pendingSubroutineInserts[].id": "no_card",
  "pendingSubroutineInserts[].effect": "effect",
  "pendingSubroutineInserts[].text": "no_card",
  "strengthDurationRunInsteadBreakerIds[]": "card",
  "thunderboltGrantedIceIds[]": "card",
  "peepingTomIceIds[]": "card",
  "lokiIceIds[]": "card",
  "kgEncounterBonusSubtypes{}": "card",
  "kgEncounterBonusSubtypes.*[]": "no_card",
  "kgBreakerUsedOnIceIds{}": "card",
  "kgBreakerUsedOnIceIds.*": "card",
  "accessOutsideBreach.encounter.iceId": "card",
  "accessOutsideBreach.encounter.freeBreaksRemaining.breakerId": "card",
  "accessOutsideBreach.encounter.breakersThatBrokeThisEncounter[]": "card",
  "accessOutsideBreach.encounter.grantedSubtypes[]": "no_card",
  "accessOutsideBreach.encounter.brokenBySource.#": "card",
  "accessOutsideBreach.encounter.fullyBrokenBySource": "card",
  "accessOutsideBreach.encounter.firstBreakChargeFiredIds[]": "card",
  "accessOutsideBreach.encounter.hostFullyBrokenFiredIds[]": "card",
  "accessOutsideBreach.then": "effect",
  "accessOutsideBreach.sourceId": "card",
  "accessOutsideBreach.resumeTimingKey": "no_card",
  "forbidStealTrashTitles[]": "no_card",
  "breakersThatBroke[]": "card",
  "programsUsedThisRun[]": "card",
  "approachServerTriggersFiredIds[]": "card",
  "approachIceTriggersFiredIds[]": "card",
  "bannedProgramInstanceIds[]": "card",
  "delayedRunEndSourceZone{}": "card",
  "delayedRunEndSourceZone.*": "card_in_text",
  "delayedMeatDamageOnSuccess[].sourceId": "card",
  "iceRezzedThisRunIds[]": "card",
  "allIcebreakersStrengthBonus.createdBy": "card",
  "dianaInstalledProgramIds[]": "card",
  "bypassedIceIds[]": "card",
  "passedIceIds[]": "card",
  "inFullyBrokenHqProtectingIceIds[]": "card",
  "usedAbilitiesThisRun[]": "card_in_text",
  "usedAbilitiesThisEncounter[]": "card_in_text",
  "suspendedEncounter.iceId": "card",
  "suspendedEncounter.freeBreaksRemaining.breakerId": "card",
  "suspendedEncounter.breakersThatBrokeThisEncounter[]": "card",
  "suspendedEncounter.grantedSubtypes[]": "no_card",
  "suspendedEncounter.brokenBySource.#": "card",
  "suspendedEncounter.fullyBrokenBySource": "card",
  "suspendedEncounter.firstBreakChargeFiredIds[]": "card",
  "suspendedEncounter.hostFullyBrokenFiredIds[]": "card",
  "awakeningCenterTriggeredIds[]": "card",
  "awakeningCenterHostedIceIds[]": "card",
  "mayShuffleTitlesFromHeapOnSuccessfulRunEnd[]": "no_card",
  "preAccessChoice.sourceId": "card",
  "preAccessChoice.cardId": "card",
  "preAccessPassed.cardId": "card",
  "esKusanagiNetSubs{}": "card",
  "chumNextIce.chumSourceId": "card",
  "pendingSubroutineOrder.sourceId": "card",
  "subroutineResolveOrder.iceId": "card",
  "chumActiveEncounter.iceId": "card",
  "chumActiveEncounter.chumSourceId": "card",
  "senseiEtrSourceIds[]": "card",
  "accessOnlyCardIds[]": "card",
  "forbiddenAccessCardIds[]": "card",
  "persistentAccessCaps{}": "card",
} as const satisfies Record<TextPlaces<RunState>, Holds>;

/** The places tested: each that can name a card and reaches a seat as it is. */
const TESTED = Object.entries(RUN_TEXT).filter(
  (entry): entry is [string, "card" | "card_in_text" | "effect"] =>
    ["card", "card_in_text", "effect"].includes(entry[1]),
);

/** What a place holds when it names `id`. */
function naming(id: string, holds: Holds): unknown {
  if (holds === "effect") return { kind: "trash_card", cardId: id };
  return holds === "card_in_text" ? `${id}:0` : id;
}

/** `value` with what `path` leads to set to `named`; `id` keys a record. */
function withNamed(
  value: unknown,
  path: string,
  id: string,
  named: unknown,
): unknown {
  if (path === "") return named;
  if (path.startsWith("[]")) return [withNamed({}, path.slice(2), id, named)];
  if (path === "{}") return { [id]: 1 };
  const [, key, rest] = /^\.?([^.[{]+)(.*)$/.exec(path)!;
  const at = key === "*" ? "other-card-1" : key === "#" ? "0" : key;
  const held = (value ?? {}) as Record<string, unknown>;
  return { ...held, [at]: withNamed(held[at], rest, id, named) };
}

/** `s`, its run holding `held` at `path`. */
const withRun = (s: GameState, path: string, held: unknown): GameState => ({
  ...s,
  run: withNamed(s.run, path, "", held) as RunState,
});

/**
 * A run on HQ, with an unrezzed ice protecting a remote, named by the run at
 * `path`. No line of play puts every place's name on one card, so it is
 * written there by hand.
 */
function runNaming(path: string, holds: Holds): { s: GameState; ice: string } {
  let s = structuredClone(createInitialState());
  const ice = putCard(s, "ice-wall", `server:${newRemote(s)}:ice`).id;
  s = startRunAt(playToRunnerAction(s), "hq", "movement", null);
  s = {
    ...s,
    run: withNamed(s.run, path, ice, naming(ice, holds)) as RunState,
  };
  settleObjects(s);
  return { s, ice };
}

/** Add the ice to HQ and install it again, facedown, where it was. */
function throughHq(s: GameState, ice: string): void {
  const { zone } = s.cards[ice]!;
  moveCard(s, ice, "corp:hq");
  settleObjects(s);
  moveCard(s, ice, zone);
  settleObjects(s);
}

const named = (s: GameState, viewer: Viewer, id: string): boolean =>
  JSON.stringify(engineIdView(s, viewer).run).includes(id);

describe("a card the run names is not tied to the facedown card it becomes (CR 1.12.1, 10.2.2a, 10.2.2b)", () => {
  it.each(TESTED)("%s", (path, holds) => {
    const { s, ice } = runNaming(path, holds);
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      expect(named(s, viewer, ice), `${viewer}, not moved`).toBe(true);
    }
    throughHq(s, ice);
    // The Corp may look at its own facedown card at any time (CR 1.21.2a).
    expect(named(s, "corp", ice), "corp, reinstalled").toBe(true);
    expect(named(s, "runner", ice), "runner, reinstalled").toBe(false);
    expect(named(s, "spectator", ice), "spectator, reinstalled").toBe(false);
  });
});

describe("the new object is named once the run names it (CR 1.12.1, 7.1.2)", () => {
  it("a list keeps the earlier name hidden and shows the one added after it", () => {
    const { s: before, ice } = runNaming("passedIceIds[]", "card");
    throughHq(before, ice);
    const s = withRun(before, "passedIceIds", [ice, ice]);
    settleObjects(s);
    for (const viewer of ["runner", "spectator"] as const) {
      expect(engineIdView(s, viewer).run!.passedIceIds, viewer).toEqual([
        null,
        ice,
      ]);
    }
  });

  it("a field set again names the card it was set to", () => {
    const { s, ice } = runNaming("lastPassedUnrezzedIceId", "card");
    throughHq(s, ice);
    nameCardInRun(s.run!, "lastPassedUnrezzedIceId", ice);
    settleObjects(s);
    expect(named(s, "runner", ice), "runner").toBe(true);
    expect(named(s, "spectator", ice), "spectator").toBe(true);
  });

  it("a list that holds each card once names the new object after the earlier one", () => {
    const { s, ice } = runNaming("iceRezzedThisRunIds[]", "card");
    const run = s.run!;
    listCardInRun(run, "iceRezzedThisRunIds", ice);
    listCardInRun(run, "iceRezzedThisRunIds", "other");
    expect(run.iceRezzedThisRunIds, "held once").toEqual([ice, "other"]);
    throughHq(s, ice);
    for (let time = 0; time < 2; time++) {
      listCardInRun(run, "iceRezzedThisRunIds", ice);
    }
    settleObjects(s);
    expect(run.iceRezzedThisRunIds).toEqual([ice, "other", ice]);
    // The first entry stays hidden: it would say the two are one card.
    for (const viewer of ["runner", "spectator"] as const) {
      const shown = engineIdView(s, viewer).run!.iceRezzedThisRunIds!;
      expect(shown[0], viewer).toBeNull();
      expect(shown[2], viewer).toBe(ice);
    }
  });

  it("a record that names a card again shows it, and no other card's entry", () => {
    const { s, ice } = runNaming("kgEncounterBonusSubtypes{}", "card");
    throughHq(s, ice);
    namedAgainInRun(s.run!, "kgEncounterBonusSubtypes{}", "other");
    expect(named(s, "runner", ice), "another card named").toBe(false);
    namedAgainInRun(s.run!, "kgEncounterBonusSubtypes{}", ice);
    settleObjects(s);
    expect(named(s, "runner", ice), "runner").toBe(true);
    expect(named(s, "spectator", ice), "spectator").toBe(true);
  });

  it("a name copied to another field stays hidden there (CR 6.5.9a)", () => {
    const { s: before, ice } = runNaming("encounter.iceId", "card");
    throughHq(before, ice);
    let s = withRun(before, "suspendedEncounter", before.run!.encounter);
    carryEarlierNames(s.run!, "encounter", "suspendedEncounter");
    s = withRun(s, "encounter", null);
    settleObjects(s);
    expect(named(s, "corp", ice), "corp").toBe(true);
    expect(named(s, "runner", ice), "runner").toBe(false);
    expect(named(s, "spectator", ice), "spectator").toBe(false);
  });
});

/**
 * Always Have a Backup Plan: "During the second run, whenever you encounter
 * the last piece of ice you encountered during the first run, bypass it."
 * The second run names that ice, so an ice that went back to HQ during the
 * first run and was installed again must not be named there: it is a new
 * object, not the ice encountered (CR 1.12.1, 1.12.2). No printed card is
 * known to do both within the first run after the encounter, so the ice is
 * moved by hand while the Runner encounters it.
 */
describe("the second run of Always Have a Backup Plan names only the ice encountered (CR 1.12.1, 10.2.2a)", () => {
  function secondRun(moved: boolean): GameState {
    let s = newGame({
      hq: ["ice-wall"],
      rd: ["hedge-fund", "hostile-takeover"],
      grip: ["always-have-a-backup-plan"],
    });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = act(s, {
      type: "play_event",
      cardId: "always-have-a-backup-plan-1",
      serverId: "rd",
    });
    let movedYet = false;
    for (let step = 0; step < 60; step++) {
      if (s.pendingChoice) {
        s = act(s, { type: "choose_option", optionId: "backup-rerun" });
        expect(s.run, "the second run began").toBeTruthy();
        return s;
      }
      if (moved && !movedYet && s.run?.encounter) {
        s = structuredClone(s);
        throughHq(s, "ice-wall-1");
        s.cards["ice-wall-1"]!.faceup = false;
        s.cards["ice-wall-1"]!.rezzed = false;
        movedYet = true;
      }
      const legal = legalActions(s);
      const next =
        legal.find((a) => a.type === "rez_ice" && !movedYet) ??
        // The ice does not end the run now, so the Runner does.
        legal.find((a) => a.type === "jack_out" && movedYet) ??
        legal.find((a) => a.type === "continue_run") ??
        legal.find((a) => a.type === "pass_window");
      if (!next) throw new Error(`no step at ${s.timingKey}`);
      s = act(s, next);
    }
    throw new Error("the second run was not offered");
  }

  it("the ice encountered is named to every seat", () => {
    const s = secondRun(false);
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      expect(named(s, viewer, "ice-wall-1"), viewer).toBe(true);
    }
  });

  it("an ice installed again from HQ is not named to the Runner or a spectator", () => {
    const s = secondRun(true);
    expect(named(s, "runner", "ice-wall-1"), "runner").toBe(false);
    expect(named(s, "spectator", "ice-wall-1"), "spectator").toBe(false);
  });
});

/**
 * One card's id can end with another's: Cloud Eater's and Eater's do. Eater
 * going to the heap says nothing about Cloud Eater, which has not moved, so
 * it stays the ice the run names (CR 1.12.2) and stays shown (CR 10.2.3b).
 */
describe("a card moving does not hide another whose id ends with its id (CR 1.12.2, 10.2.3b)", () => {
  function eaterMoves(names: (run: RunState) => void): GameState {
    let s = newGame({ hq: ["cloud-eater"], grip: ["eater"] });
    s = endTurn(corpInstall(s, "cloud-eater-1", { ice: "hq" }));
    s.corp.credits = 20;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["cloud-eater-1"] });
    s = structuredClone(s);
    names(s.run!);
    moveCard(s, "eater-1", "runner:heap");
    s.cards["eater-1"]!.faceup = true;
    settleObjects(s);
    return s;
  }

  it("a list of cards and an ability used still name Cloud Eater", () => {
    const s = eaterMoves((run) => {
      run.iceRezzedThisRunIds = ["cloud-eater-1"];
      run.usedAbilitiesThisRun = ["cloud-eater-1:ability"];
    });
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const run = getPublicView(s, viewer).run!;
      expect(run.iceRezzedThisRunIds, viewer).toEqual([
        expect.stringMatching(/^obj\w+$/),
      ]);
      expect(run.usedAbilitiesThisRun, viewer).toEqual([
        expect.stringMatching(/^obj\w+:ability$/),
      ]);
    }
  });

  it("the ice a field names is still that ice", () => {
    const s = eaterMoves((run) => {
      run.eventDerezzedIceId = "cloud-eater-1";
    });
    expect(objectNamedInRun(s.run!, "eventDerezzedIceId")).toBe(
      "cloud-eater-1",
    );
  });

  it("Eater in the grip does not name a facedown Cloud Eater (CR 10.2.2a)", () => {
    let s = newGame({ hq: ["cloud-eater"], grip: ["eater"] });
    s = endTurn(corpInstall(s, "cloud-eater-1", { ice: "hq" }));
    s = startRun(s, "hq", "approach_ice", 0);
    s = structuredClone(s);
    listCardInRun(s.run!, "passedIceIds", "cloud-eater-1");
    for (const viewer of ["corp", "runner", "spectator"] as const) {
      const view = getPublicView(s, viewer);
      const { id } = view.servers.find((server) => server.id === "hq")!.ice[0]!;
      expect(id, viewer).toMatch(/^obj\w+$/);
      expect(view.run!.passedIceIds, viewer).toEqual([id]);
    }
  });

  it("control: Eater itself is a new object", () => {
    const s = eaterMoves((run) => {
      run.programsUsedThisRun = ["eater-1"];
      run.usedAbilitiesThisRun = ["eater-1:ability"];
    });
    const run = getPublicView(s, "corp").run!;
    expect(run.programsUsedThisRun).toEqual([null]);
    expect(run.usedAbilitiesThisRun).toEqual(["[hidden]:ability"]);
  });
});
