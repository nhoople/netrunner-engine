/**
 * Student Loans: "As an additional cost to play an event, if there is a copy
 * of that event in the heap, the Runner must pay 2[credit]."
 *
 * - CR 1.16.10b: an additional cost is paid together with the play cost, and
 *   if both cannot be paid, neither is.
 * - CR 1.16.2b: additional costs "are not aggregated with other costs", so
 *   what lowers the play cost does not lower it.
 * - CR 1.16.4c, 1.16.10a: a player may decline to pay an additional cost.
 * - Planned Assault: "Search your stack for a run event and play that run
 *   event (paying its play cost), ignoring any additional costs."
 * - Same Old Thing: "Play an event from your heap (paying its play cost)."
 *   The event it plays is not a copy of itself.
 */
import { describe, expect, it } from "vitest";
import {
  additionalCreditsToPlay,
  applyAction,
  effectiveEventPlayCost,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  play,
  rez,
  runnerInstall,
  takeOffer,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const labels = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

/** The Runner's turn beside a rezzed Student Loans. */
function beside(opts: {
  grip: string[];
  heap?: string[];
  stack?: string[];
  credits: number;
  corpIdentity?: string;
}): GameState {
  let s = newGame({
    hq: ["student-loans"],
    grip: opts.grip,
    ...(opts.corpIdentity ? { corpIdentity: opts.corpIdentity } : {}),
  });
  s = corpInstall(s, "student-loans-1", "new");
  s = toRunnerAction(rez(s, "student-loans-1"));
  // How the events came to be in the heap or stack does not matter here.
  const heap = (opts.heap ?? []).map((defId, i) => {
    putCard(s, defId, "runner:heap", { id: `heap-${i}` });
    return `heap-${i}`;
  });
  setZone(s, "runner:heap", heap);
  (opts.stack ?? []).forEach((defId, i) =>
    putCard(s, defId, "runner:stack", { id: `stack-${i}` }),
  );
  s.runner.credits = opts.credits;
  return s;
}

const canPlay = (s: GameState, cardId: string): boolean =>
  legalActions(s).some((a) => a.type === "play_event" && a.cardId === cardId);

describe("Student Loans beside an event played from the grip (CR 1.16.10b)", () => {
  it("with a copy in the heap, Sure Gamble needs 7 credits and pays all 7", () => {
    expect(
      canPlay(
        beside({ grip: ["sure-gamble"], heap: ["sure-gamble"], credits: 6 }),
        "sure-gamble-1",
      ),
    ).toBe(false);
    const s = beside({
      grip: ["sure-gamble"],
      heap: ["sure-gamble"],
      credits: 7,
    });
    expect(canPlay(s, "sure-gamble-1")).toBe(true);
    expect(play(s, "sure-gamble-1").runner.credits).toBe(9);
  });

  it("control: with a different event in the heap it costs only 5", () => {
    const s = beside({
      grip: ["sure-gamble"],
      heap: ["easy-mark"],
      credits: 5,
    });
    expect(play(s, "sure-gamble-1").runner.credits).toBe(9);
  });

  it("the additional cost is not part of the play cost (CR 1.16.2b)", () => {
    const s = beside({
      grip: ["sure-gamble"],
      heap: ["sure-gamble"],
      credits: 7,
    });
    const card = s.cards["sure-gamble-1"]!;
    expect(effectiveEventPlayCost(s, card.playCost, card)).toBe(5);
    // A caller that shows the whole price adds the additional cost to it.
    expect(additionalCreditsToPlay(s, card)).toBe(2);
  });
});

describe("Student Loans beside Patchwork, which trashes a card from the grip to pay 2 less (CR 1.16.2, 1.16.10b)", () => {
  const PATCHED = {
    type: "play_event",
    cardId: "sure-gamble-1",
    trashGripForDiscountCardId: "copy",
  } as const;
  /** Patchwork installed, Sure Gamble in the grip beside `other` as "copy". */
  function patched(other: string, credits: number): GameState {
    let s = beside({ grip: ["patchwork"], credits: 20 });
    s = toRunnerAction(runnerInstall(s, "patchwork-1"));
    putCard(s, "sure-gamble", "runner:grip", { id: "sure-gamble-1" });
    putCard(s, other, "runner:grip", { id: "copy" });
    setZone(s, "runner:grip", ["sure-gamble-1", "copy"]);
    s.runner.credits = credits;
    return s;
  }
  const offersIt = (s: GameState) =>
    legalActions(s).some(
      (a) => a.type === "play_event" && a.trashGripForDiscountCardId === "copy",
    );

  it("trashing a second Sure Gamble puts a copy in the heap, so playing the first costs 3 and 2 more", () => {
    const s = patched("sure-gamble", 5);
    expect(offersIt(s)).toBe(true);
    expect(act(s, PATCHED).runner.credits).toBe(9);
  });

  it("with 4 credits that play is neither offered nor allowed, and nothing is paid", () => {
    const s = patched("sure-gamble", 4);
    expect(offersIt(s)).toBe(false);
    expect(applyAction(s, PATCHED).ok).toBe(false);
  });

  it("control: trashing another event, it costs 3", () => {
    const s = patched("easy-mark", 3);
    expect(offersIt(s)).toBe(true);
    expect(act(s, PATCHED).runner.credits).toBe(9);
  });

  describe("Reprise, whose run on HQ costs more (CR 6.3.2b)", () => {
    /** The cards that may be trashed to Patchwork when Reprise runs HQ. */
    function trashedToRunHq(
      credits: number,
      costToRun: "Earth Station" | "Reduced Service",
      heap: string[] = [],
    ): (string | undefined)[] {
      let s = beside({
        grip: ["patchwork"],
        heap,
        credits: 20,
        ...(costToRun === "Earth Station"
          ? { corpIdentity: "earth-station-sea-headquarters" }
          : {}),
      });
      s = toRunnerAction(runnerInstall(s, "patchwork-1"));
      for (const [id, defId] of [
        ["reprise-1", "reprise"],
        ["copy", "reprise"],
        ["other", "easy-mark"],
      ] as const)
        putCard(s, defId, "runner:grip", { id });
      setZone(s, "runner:grip", ["reprise-1", "copy", "other"]);
      // How these came about does not matter here.
      if (costToRun === "Reduced Service") {
        const service = putCard(s, "reduced-service", "server:hq:root", {
          id: "service",
        });
        service.rezzed = true;
        service.faceup = true;
        service.powerCounters = 1;
      }
      s.turn.agendaPointsStolenThisTurn = 1;
      s.runner.credits = credits;
      return legalActions(s).flatMap((a) =>
        a.type === "play_event" &&
        a.cardId === "reprise-1" &&
        a.serverId === "hq"
          ? [a.trashGripForDiscountCardId]
          : [],
      );
    }

    it("beside Earth Station with 3 credits: any way of paying is offered (2 for the event or for its copy, and 1 for the run)", () => {
      expect(trashedToRunHq(3, "Earth Station")).toEqual([
        undefined,
        "copy",
        "other",
      ]);
    });

    it("beside Earth Station with 2 credits: trashing the copy would cost 2 and 1, so only the other card is offered", () => {
      expect(trashedToRunHq(2, "Earth Station")).toEqual(["other"]);
    });

    it("beside Earth Station with no credits nothing is offered", () => {
      expect(trashedToRunHq(0, "Earth Station")).toEqual([]);
    });

    it("beside Reduced Service with 1 credit it is offered, because Reprise can add Reduced Service to HQ before the run", () => {
      expect(trashedToRunHq(1, "Reduced Service")).toEqual(["other"]);
    });

    it("beside Earth Station with a copy already in the heap, 2 for the event, 2 for its copy and 1 for the run need 5 credits", () => {
      expect(trashedToRunHq(5, "Earth Station", ["reprise"])).toContain(
        undefined,
      );
      // With 4 it is offered only when Patchwork lowers the play cost.
      expect(trashedToRunHq(4, "Earth Station", ["reprise"])).toEqual([
        "copy",
        "other",
      ]);
    });
  });
});

describe("Student Loans beside Planned Assault, which ignores additional costs (CR 1.16.10)", () => {
  it("Dirty Laundry found with a copy in the heap costs its 2 credits and no more", () => {
    let s = beside({
      grip: ["planned-assault"],
      heap: ["dirty-laundry"],
      stack: ["dirty-laundry"],
      credits: 4,
    });
    s = play(s, "planned-assault-1");
    expect(s.runner.credits).toBe(2);
    s = takeOffer(s, "Dirty Laundry");
    expect(s.runner.credits).toBe(0);
  });
});

describe("Student Loans beside Same Old Thing (CR 1.16.4c, 1.16.10b)", () => {
  function used(credits: number, ...heap: string[]): GameState {
    let s = beside({ grip: ["same-old-thing"], heap, credits: 20 });
    s = runnerInstall(s, "same-old-thing-1");
    s = toRunnerAction(endTurn(s));
    s.runner.credits = credits;
    return act(s, {
      type: "use_paid_ability",
      cardId: "same-old-thing-1",
      abilityId: "sot-play",
    });
  }

  it("the only Sure Gamble in the heap is not its own copy: it costs 5", () => {
    const s = used(5, "sure-gamble");
    expect(labels(s)).toEqual(["Play Sure Gamble (5¢)"]);
    expect(takeOffer(s, "Sure Gamble").runner.credits).toBe(9);
  });

  it("while Student Loans is unrezzed it adds nothing, even with a second copy", () => {
    let s = newGame({ hq: ["student-loans"], grip: ["same-old-thing"] });
    s = toRunnerAction(corpInstall(s, "student-loans-1", "new"));
    s = runnerInstall(s, "same-old-thing-1");
    s = toRunnerAction(endTurn(s));
    // How the events came to be in the heap does not matter here.
    for (const id of ["heap-0", "heap-1"])
      putCard(s, "sure-gamble", "runner:heap", { id });
    setZone(s, "runner:heap", ["heap-0", "heap-1"]);
    s.runner.credits = 5;
    s = act(s, {
      type: "use_paid_ability",
      cardId: "same-old-thing-1",
      abilityId: "sot-play",
    });
    expect(labels(s)).toEqual([
      "Play Sure Gamble (5¢)",
      "Play Sure Gamble (5¢)",
    ]);
  });

  it("with a second copy it costs 7, and the Runner may decline", () => {
    const s = used(8, "sure-gamble", "sure-gamble");
    expect(labels(s)).toEqual([
      "Play Sure Gamble (7¢)",
      "Play Sure Gamble (7¢)",
      "Decline to pay an additional cost",
    ]);
    const played = act(s, {
      type: "choose_option",
      optionId: s.pendingChoice!.options[0]!.id,
    });
    expect(played.runner.credits).toBe(8 - 7 + 9);
    expect(declineOffer(s).runner.credits).toBe(8);
  });

  it.each([
    ["one event too dear", ["sure-gamble"]],
    ["no event at all", []],
  ])(
    "with %s in the heap, Same Old Thing is still used: its costs are paid and nothing is played",
    (_, heap) => {
      const s = used(4, ...heap);
      expect(s.pendingChoice).toBeNull();
      expect(s.cards["same-old-thing-1"]!.zone).toBe("runner:heap");
      expect(s.runner.clicks).toBe(2);
      expect(s.runner.credits).toBe(4);
      expect(s.runner.discardPile).toEqual([
        ...heap.map((_, i) => `heap-${i}`),
        "same-old-thing-1",
      ]);
    },
  );

  it("with a second copy and 6 credits it is not offered", () => {
    expect(labels(used(6, "sure-gamble", "sure-gamble"))).toEqual([]);
  });
});
