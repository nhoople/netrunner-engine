/**
 * CR adherence G6 residual: discrete Run Ends Phase steps
 * (appendix 11.4_6_a–d / §6.8).
 */
import { describe, expect, it, beforeAll } from "vitest";
import {
  applyAction,
  assertPinnedTag,
  autoWalk,
  createInitialState,
  CR,
  crDataPresent,
  enterStep,
  RUN_STEPS,
} from "../../../src/index.js";
import { takeEvents } from "../../../src/state/events.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  assertPinnedTag("v26.03");
});

describe("CR G6 residual — Run Ends Phase (11.4_6_a–d)", () => {
  it("cites and RUN_STEPS resolve for 11.4_6_a–d / §6.8", () => {
    expect(CR.runEndsClosePriorityWindows).toEqual({
      number: "6.8.2",
      id: "rule_run_ends_process_priority_windows",
    });
    expect(CR.runEndsLoseBadPubCredits).toEqual({
      number: "6.8.3",
      id: "rule_run_ends_lose_bad_pub_credits",
    });
    expect(CR.unsuccessfulRun).toEqual({
      number: "6.8.4",
      id: "rule_unsuccessful_run",
    });
    expect(CR.runEndsCondition).toEqual({
      number: "6.8.5",
      id: "rule_run_ends_condition",
    });
    expect(CR.runEndsAppendixA.number).toBe("11.4_6_a");
    expect(CR.runEndsAppendixB.number).toBe("11.4_6_b");
    expect(CR.runEndsAppendixC.number).toBe("11.4_6_c");
    expect(CR.runEndsAppendixD.number).toBe("11.4_6_d");
    expect(RUN_STEPS.closePriorityWindows.stepNumber).toBe("11.4_6_a");
    expect(RUN_STEPS.emptyBpFund.stepNumber).toBe("11.4_6_b");
    expect(RUN_STEPS.declareUnsuccessful.stepNumber).toBe("11.4_6_c");
    expect(RUN_STEPS.runEnds.stepNumber).toBe("11.4_6_d");
  });

  it("unsuccessful empty-archives run walks 11.4_6_a→b→c→d and empties BP on _b", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.corp.badPublicity = 2;
    s.servers.archives.ice = [];
    // Put a card in archives so breach has something, then jack out before
    // success — simpler: force endedTheRun via jack-out on empty ice with
    // a successful path that we abort. Use basic_run on archives (empty ice)
    // which auto-succeeds and breaches; instead inject mid-run jack-out.
    s.activeSide = "runner";
    s.timingKey = "runner.takeAction";
    s.runner.clicks = 4;
    s.runner.credits = 5;

    // Start run; with no ice it walks to success/breach. For unsuccessful
    // walk, jack out from movement — archives empty ice goes straight to
    // approach/success. Use forced unsuccessful via ETR-style: set up a run
    // that ends without success by jacking out after beginning with ice.
    s.servers.hq.ice = [];
    // Actually: run archives with empty ice succeeds. To get unsuccessful,
    // add a trivial ETR ice that is rezzed.
    // Simpler path: start run on archives, let it complete successful, and
    // separately test unsuccessful via jack_out on a synthetic run.
    s.run = {
      attackedServerId: "archives",
      phase: "movement",
      position: 0,
      successful: false,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: false,
      cannotJackOut: false,
      accessingCardId: null,
    };
    s.badPublicityFund = 2;
    s.timingKey = "run.jackOutWindow";
    const r = applyAction(s, { type: "jack_out" });
    if (!r.ok) throw new Error(r.error);
    s = r.state;

    // The bad publicity credits are returned (11.4_6_b), the run is
    // declared unsuccessful (11.4_6_c), then it ends (11.4_6_d).
    expect(s.badPublicityFund).toBe(0);
    expect(s.run).toBeNull();
    expect(
      r.events
        .filter(
          (e) =>
            e.kind === "jack_out" ||
            e.kind === "declare_run_unsuccessful" ||
            e.kind === "end_run",
        )
        .map((e) => e.kind),
    ).toEqual(["jack_out", "declare_run_unsuccessful", "end_run"]);
    expect(r.events.at(-1)).toEqual({
      kind: "end_run",
      server: "archives",
      outcome: "unsuccessful",
    });
  });

  it("Crisium-class null success is not declared unsuccessful on 11.4_6_c", () => {
    let s = createInitialState();
    s = structuredClone(s);
    s.run = {
      attackedServerId: "hq",
      phase: "run_ends",
      position: null,
      successful: null,
      accessedCardIds: [],
      accessCandidates: [],
      randomAccessLimit: null,
      encounter: null,
      endedTheRun: true,
      cannotJackOut: false,
      accessingCardId: null,
    };
    s.badPublicityFund = 0;
    s.activeSide = "runner";
    enterStep(s, "run.closePriorityWindows");
    autoWalk(s);

    // Not declared unsuccessful (CR 6.8.4a): the run ends neither
    // successful nor unsuccessful (11.4_6_d).
    const events = takeEvents(s);
    expect(events.filter((e) => e.kind === "declare_run_unsuccessful")).toEqual(
      [],
    );
    expect(events.filter((e) => e.kind === "end_run")).toEqual([
      { kind: "end_run", server: "hq", outcome: "neither" },
    ]);
    expect(s.run).toBeNull();
  });
});
