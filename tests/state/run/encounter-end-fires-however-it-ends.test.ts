/**
 * An ability that fires "whenever an encounter ends" fires however the
 * encounter ends: the Runner passes the ice after the Encounter Ice Phase
 * completes (CR 6.9.3e), or a subroutine ends the run, which ends the
 * encounter too (CR 6.1.4, 6.8.5). Written from the rules and the printed
 * text alone (TL-backfill-6). Each game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  rez,
  runnerInstall,
  startRun,
  toRunnerAction,
} from "../../helpers/game.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** Walk the run passively to its end, the Corp taking the first option of any choice its ice opens. */
function finishRun(s: GameState): GameState {
  for (let i = 0; i < 20 && s.run; i++) {
    s = passRun(s);
    const option = s.pendingChoice?.options[0];
    if (option) s = act(s, { type: "choose_option", optionId: option.id });
  }
  expect(s.run, "the run ended").toBeNull();
  return s;
}

/** Use a paid ability of `cardId` `times` times. */
function useAbility(
  s: GameState,
  cardId: string,
  abilityId: string,
  times: number,
): GameState {
  for (let i = 0; i < times; i++) {
    s = act(s, { type: "use_paid_ability", cardId, abilityId });
  }
  return s;
}

/**
 * The Runner, with `breaker` installed, encounters `iceId` protecting HQ.
 * Both players' credits are set: how they got them is not what these tests
 * are about.
 */
function encounter(iceDefId: string, breakerDefId: string): GameState {
  let s = newGame({ hq: [iceDefId], grip: [breakerDefId] });
  s = corpInstall(s, `${iceDefId}-1`, { ice: "hq" });
  s = endTurn(s);
  s = runnerInstall(s, `${breakerDefId}-1`);
  s.runner.credits = 10;
  s.corp.credits = 10;
  return startRun(s, "hq", "encounter_ice", 0, { rez: [`${iceDefId}-1`] });
}

describe("Tycoon fires when the encounter ends, however it ends (CR 6.9.3e, 6.1.4)", () => {
  // Tycoon: "Whenever an encounter ends, if you used this program to break
  // a subroutine during that encounter, the Corp gains 2[credit]."

  it("the Runner breaks Ice Wall with Tycoon and passes it: the Corp gains 2 credits (CR 6.9.3e)", () => {
    let s = encounter("ice-wall", "tycoon");
    const before = snapshot(s);
    // Tycoon (strength 1) breaks Ice Wall's (strength 1) one subroutine.
    s = act(s, {
      type: "break_subroutine",
      breakerId: "tycoon-1",
      subIndex: 0,
    });
    s = finishRun(s);
    expectStateDelta(before, s, { "corp.credits": 2 });
  });

  it("the Runner breaks one Eli 1.0 subroutine with Tycoon and the other ends the run: the Corp still gains 2 credits (CR 6.1.4, 6.8.5)", () => {
    let s = encounter("eli-1-0", "tycoon");
    const before = snapshot(s);
    // "2[credit]: +3 strength": Tycoon 4 meets Eli 1.0's 4.
    s = useAbility(s, "tycoon-1", "tycoon-pump", 1);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "tycoon-1",
      subIndex: 0,
    });
    s = finishRun(s);
    // The second "End the run." resolved: the run ended unsuccessfully.
    expect(s.runner.credits).toBe(before.runner.credits - 3);
    expectStateDelta(before, s, { "corp.credits": 2 });
  });

  it("control: Tycoon breaks nothing and Eli 1.0 ends the run: the Corp gains nothing (CR 6.1.4)", () => {
    let s = encounter("eli-1-0", "tycoon");
    const corpBefore = s.corp.credits;
    s = finishRun(s);
    expect(s.corp.credits).toBe(corpBefore);
  });
});

describe("Crypsis fires when the encounter ends, however it ends (CR 6.9.3e, 6.1.4)", () => {
  // Crypsis: "Whenever an encounter ends, if you used this program to break
  // a subroutine during that encounter, remove 1 hosted virus counter or
  // trash this program." It hosts no virus counter, so it is trashed.

  it("the Runner breaks Ice Wall with Crypsis and passes it: Crypsis, with no virus counter, is trashed (CR 6.9.3e)", () => {
    let s = encounter("ice-wall", "crypsis");
    // "1[credit]: +1 strength": Crypsis 1 meets Ice Wall's 1.
    s = useAbility(s, "crypsis-1", "crypsis-pump", 1);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "crypsis-1",
      subIndex: 0,
    });
    s = finishRun(s);
    const view = engineIdView(s, "runner");
    expect(view.self.installed).not.toContain("crypsis-1");
    expect(view.self.discardPile).toContain("crypsis-1");
  });

  it("the Runner breaks one Eli 1.0 subroutine with Crypsis and the other ends the run: Crypsis is still trashed (CR 6.1.4, 6.8.5)", () => {
    let s = encounter("eli-1-0", "crypsis");
    s = useAbility(s, "crypsis-1", "crypsis-pump", 4);
    s = act(s, {
      type: "break_subroutine",
      breakerId: "crypsis-1",
      subIndex: 0,
    });
    s = finishRun(s);
    const view = engineIdView(s, "runner");
    expect(view.self.installed).not.toContain("crypsis-1");
    expect(view.self.discardPile).toContain("crypsis-1");
  });

  it("control: Crypsis breaks nothing and Eli 1.0 ends the run: Crypsis stays installed (CR 6.1.4)", () => {
    let s = encounter("eli-1-0", "crypsis");
    s = finishRun(s);
    expect(engineIdView(s, "runner").self.installed).toContain("crypsis-1");
  });
});

describe("Corp abilities that fire when an encounter ends still fire when a subroutine ends the run (CR 6.1.4, 6.8.5)", () => {
  /**
   * Builder of Nations is the Corp's identity and Ice Wall protects HQ,
   * advanced `advancements` times ("You can advance this ice."). The
   * Runner encounters it with Corroder installed.
   */
  function builderGame(advancements: number): GameState {
    let s = newGame({
      corpIdentity: "weyland-consortium-builder-of-nations",
      hq: ["ice-wall"],
      grip: ["corroder"],
    });
    s = corpInstall(s, "ice-wall-1", { ice: "hq" });
    for (let i = 0; i < advancements; i++) s = advance(s, "ice-wall-1");
    s = endTurn(s);
    s = runnerInstall(s, "corroder-1");
    // Credits are not what these tests are about.
    s.runner.credits = 10;
    s.corp.credits = 10;
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["ice-wall-1"] });
  }

  // Builder of Nations: "The first time each turn an encounter with an
  // advanced piece of ice ends, do 1 meat damage."

  it("Builder of Nations: an advanced Ice Wall ends the run, and the Runner takes 1 meat damage (CR 6.1.4, 6.8.5)", () => {
    let s = builderGame(1);
    const before = engineIdView(s, "runner").self;
    s = finishRun(s);
    const after = engineIdView(s, "runner").self;
    expect(after.handCount).toBe(before.handCount - 1);
    expect(after.discardPile.length).toBe(before.discardPile.length + 1);
  });

  it("control: Builder of Nations: the Runner breaks the advanced Ice Wall with Corroder and passes it, and takes 1 meat damage (CR 6.9.3e)", () => {
    let s = builderGame(1);
    // Ice Wall is strength 2 with one advancement counter; Corroder is 2.
    s = act(s, {
      type: "break_subroutine",
      breakerId: "corroder-1",
      subIndex: 0,
    });
    const before = snapshot(s);
    s = finishRun(s);
    expect(engineIdView(s, "runner").self.handCount).toBe(
      before.runner.hand.length - 1,
    );
  });

  it("control: Builder of Nations: an Ice Wall with no advancement counter ends the run, and the Runner takes no damage", () => {
    let s = builderGame(0);
    const handBefore = s.runner.hand.length;
    s = finishRun(s);
    expect(engineIdView(s, "runner").self.handCount).toBe(handBefore);
  });

  // Chief Slee: "Whenever an encounter with a piece of ice ends, place 1
  // power counter on Chief Slee for each unbroken subroutine on the
  // encountered piece of ice."

  it("Chief Slee: Eli 1.0's first subroutine ends the run, and Chief Slee gets 2 power counters, one for each unbroken subroutine (CR 6.1.4, 6.8.5)", () => {
    let s = newGame({ hq: ["eli-1-0", "chief-slee"] });
    s = corpInstall(s, "eli-1-0-1", { ice: "hq" });
    s = corpInstall(s, "chief-slee-1", "new");
    s = rez(s, "chief-slee-1");
    s = endTurn(s);
    // Credits are not what this test is about.
    s.corp.credits = 10;
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["eli-1-0-1"] });
    expect(s.cards["chief-slee-1"]!.powerCounters ?? 0).toBe(0);
    s = finishRun(s);
    expect(s.cards["chief-slee-1"]!.powerCounters ?? 0).toBe(2);
  });

  // Knowledge Seeker: "Whenever an encounter with this ice ends, if it has 3
  // or more hosted virus counters, purge virus counters and derez this
  // ice." Its subroutines place 1 virus counter on it, arrange R&D and end
  // the run.

  /** Run HQ, where Knowledge Seeker resolves all its subroutines. */
  function runIntoKnowledgeSeeker(s: GameState): GameState {
    s = toRunnerAction(s);
    s = startRun(s, "hq", "encounter_ice", 0, {
      rez: ["knowledge-seeker-1"],
    });
    return finishRun(s);
  }

  it("Knowledge Seeker: on the third run its last subroutine ends the run with 3 virus counters on it, and it purges them and is derezzed (CR 6.1.4, 6.8.5)", () => {
    let s = newGame({ hq: ["knowledge-seeker"] });
    s = corpInstall(s, "knowledge-seeker-1", { ice: "hq" });
    s = endTurn(s);
    // Its rez cost is not what this test is about.
    s.corp.credits = 10;
    s = runIntoKnowledgeSeeker(s);
    s = runIntoKnowledgeSeeker(s);
    // Control: two encounters left 2 counters, and it stays rezzed.
    expect(s.cards["knowledge-seeker-1"]!.virusCounters ?? 0).toBe(2);
    const iceView = () =>
      engineIdView(s, "runner").servers.find((x) => x.id === "hq")!.ice[0]!;
    expect(iceView().rezzed).toBe(true);
    s = runIntoKnowledgeSeeker(s);
    expect(s.cards["knowledge-seeker-1"]!.virusCounters ?? 0).toBe(0);
    expect(iceView().id).toBe("knowledge-seeker-1");
    expect(iceView().rezzed).toBe(false);
  });
});
