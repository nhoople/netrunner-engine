/**
 * Which cards a "play a card" ability offers, and what the other seat sees
 * while the player picks the card that pays an additional cost.
 *
 * - Starlight Crusade Funding: "Ignore any additional costs on each double
 *   event you play." (CR 1.16.5a)
 * - Patchwork: "play or install that card paying 2[credit] less": it lowers
 *   the play cost, never an additional cost (CR 1.16.2b).
 * - The Shadow Net: "Play an event from your heap, ignoring all costs."
 *   Play restrictions are not costs (CR 1.16.1c, 9.3.3b).
 */
import { describe, expect, it } from "vitest";
import {
  applyAction,
  CR,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  newGame,
  play,
  rez,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";

const labels = (s: GameState): string[] =>
  (s.pendingChoice?.options ?? []).map((o) => o.label);

/** The Runner's turn with these cards in the grip, installed, and in the heap. */
function runnerTurn(opts: {
  grip?: string[];
  installed?: string[];
  heap?: string[];
  credits: number;
  studentLoans?: boolean;
  blacklist?: boolean;
  corpIdentity?: string;
}): GameState {
  let s = newGame({
    hq: ["student-loans", "blacklist"],
    grip: opts.grip ?? [],
    ...(opts.corpIdentity ? { corpIdentity: opts.corpIdentity } : {}),
  });
  if (opts.studentLoans) {
    s = corpInstall(s, "student-loans-1", "new");
    s = rez(s, "student-loans-1");
  }
  if (opts.blacklist) {
    s = corpInstall(s, "blacklist-1", "new");
    s = rez(s, "blacklist-1");
  }
  s = toRunnerAction(s);
  // How these cards came to be where they are does not matter here.
  for (const defId of opts.installed ?? []) {
    putCard(s, defId, "runner:installed", { id: `in-${defId}` });
  }
  const heap = (opts.heap ?? []).map(
    (defId, i) => putCard(s, defId, "runner:heap", { id: `heap-${i}` }).id,
  );
  setZone(s, "runner:heap", heap);
  s.runner.credits = opts.credits;
  return s;
}

const plays = (s: GameState, cardId: string) =>
  legalActions(s).filter((a) => a.type === "play_event" && a.cardId === cardId);

describe("Starlight Crusade Funding beside Student Loans (CR 1.16.5a)", () => {
  const board = (credits: number, starlight: boolean) =>
    runnerTurn({
      grip: ["lucky-find"],
      installed: starlight ? ["starlight-crusade-funding"] : [],
      heap: ["lucky-find"],
      credits,
      studentLoans: true,
    });

  it("Lucky Find with a copy in the heap costs 3 credits and 1 click: both additional costs are ignored", () => {
    const s = board(3, true);
    const after = play(s, "lucky-find-1");
    expect(after.runner.credits).toBe(9);
    expect(after.runner.clicks).toBe(s.runner.clicks - 1);
  });

  it("control: without Starlight it costs 5 credits and 2 clicks", () => {
    expect(plays(board(4, false), "lucky-find-1")).toEqual([]);
    const s = board(5, false);
    const after = play(s, "lucky-find-1");
    expect(after.runner.credits).toBe(9);
    expect(after.runner.clicks).toBe(s.runner.clicks - 2);
  });
});

describe("Same Old Thing playing Lucky Find beside Student Loans (CR 1.16.4a, 1.16.5a)", () => {
  /** Lucky Find played from the heap, with another copy there. */
  function played(credits: number, starlight: boolean): GameState {
    const s = runnerTurn({
      installed: [
        "same-old-thing",
        ...(starlight ? ["starlight-crusade-funding"] : []),
      ],
      heap: ["lucky-find", "lucky-find"],
      credits,
      studentLoans: true,
    });
    const asked = act(s, {
      type: "use_paid_ability",
      cardId: "in-same-old-thing",
      abilityId: "sot-play",
    });
    return act(asked, { type: "choose_option", optionId: "play-heap:heap-0" });
  }

  it("with Starlight Crusade Funding it costs 3 credits and no additional [click]", () => {
    const s = played(5, true);
    expect(s.runner.credits).toBe(5 - 3 + 9);
    expect(s.runner.clicks).toBe(4 - 2);
  });

  it("with Starlight and only 3 credits it can still be played", () => {
    expect(played(3, true).runner.credits).toBe(9);
  });

  it("control: without Starlight it costs 5 credits and one more [click]", () => {
    const s = played(5, false);
    expect(s.runner.credits).toBe(9);
    expect(s.runner.clicks).toBe(4 - 2 - 1);
  });

  it("the event is no operation, so it counts as none played this turn (CR 8.6.7d)", () => {
    const { turn } = played(5, false);
    expect(turn.corpOperationsPlayedThisTurn ?? 0).toBe(0);
    expect(turn.doubleOperationPlayedThisTurn ?? false).toBe(false);
  });
});

describe("Bribery beside Student Loans (CR 1.16.2c, 1.16.10b)", () => {
  it("with 5 credits and a copy in the heap, X is at most 3", () => {
    const s = runnerTurn({
      grip: ["bribery"],
      heap: ["bribery"],
      credits: 5,
      studentLoans: true,
    });
    const asked = act(s, {
      type: "play_event",
      cardId: "bribery-1",
      serverId: "archives",
    });
    expect(labels(asked)).toEqual(["X = 0", "X = 1", "X = 2", "X = 3"]);
  });
});

describe("Patchwork does not lower Student Loans's additional cost (CR 1.16.2b)", () => {
  const board = (credits: number) =>
    runnerTurn({
      grip: ["easy-mark", "diesel"],
      installed: ["patchwork"],
      heap: ["easy-mark"],
      credits,
      studentLoans: true,
    });

  it("Easy Mark costs 0, so with a copy in the heap it cannot be played with 1 credit", () => {
    expect(plays(board(1), "easy-mark-1")).toEqual([]);
  });

  it("with 2 credits it can, and both are paid", () => {
    expect(play(board(2), "easy-mark-1").runner.credits).toBe(3);
  });
});

describe("The Shadow Net ignores costs, not play restrictions (CR 1.11.4, 9.3.3b)", () => {
  function used(...heap: string[]): GameState {
    const s = runnerTurn({
      installed: ["the-shadow-net"],
      heap,
      credits: 0,
    });
    // How the Runner came to have an agenda does not matter here.
    putCard(s, "hostile-takeover", "runner:score", { id: "stolen" });
    return act(s, {
      type: "use_paid_ability",
      cardId: "in-the-shadow-net",
      abilityId: "shadow-net-play",
    });
  }

  it("offers Sure Gamble and Lucky Find with no credits, but not Emergency Shutdown before a run on HQ", () => {
    const s = used("sure-gamble", "emergency-shutdown", "lucky-find");
    expect(labels(s)).toEqual([
      "Play Sure Gamble (ignore costs)",
      "Play Lucky Find (ignore costs)",
    ]);
    expect(s.pendingChoice?.chooser).toBe("runner");
  });

  it("with only Emergency Shutdown there, its cost is paid and nothing is played", () => {
    const s = used("emergency-shutdown");
    expect(s.pendingChoice).toBeNull();
    expect(s.cards["stolen"]!.zone).toBe("removed-from-game");
    expect(s.runner.discardPile).toEqual(["heap-0"]);
  });
});

describe("Same Old Thing playing Moshing: the cards that pay for it are picked from the grip (CR 1.16.10b, 10.2.2a)", () => {
  function picking(): GameState {
    let s = runnerTurn({
      grip: ["corroder", "diesel", "easy-mark", "sure-gamble"],
      installed: ["same-old-thing"],
      heap: ["moshing"],
      credits: 0,
    });
    // Only these 4 cards, so the choice below is the whole grip.
    setZone(s, "runner:grip", [
      "corroder-1",
      "diesel-1",
      "easy-mark-1",
      "sure-gamble-1",
    ]);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "in-same-old-thing",
      abilityId: "sot-play",
    });
    return act(s, { type: "choose_option", optionId: "play-heap:heap-0" });
  }

  it("the Runner sees the grip by name; the Corp and a spectator do not", () => {
    const s = picking();
    expect(s.pendingChoice?.prompt).toBe(
      "Choose a card to trash from the grip as an additional cost (1 of 3).",
    );
    expect(labels(s)).toEqual([
      "Corroder",
      "Diesel",
      "Easy Mark",
      "Sure Gamble",
    ]);
    for (const viewer of ["corp", "spectator"] as const) {
      const seen = JSON.stringify(getPublicView(s, viewer).pendingChoice);
      for (const name of [...labels(s), "corroder", "diesel", "easy-mark"]) {
        expect(seen, viewer).not.toContain(name);
      }
    }
  });

  it("nothing is paid until all 3 are picked, then those 3 are trashed and Moshing resolves", () => {
    let s = picking();
    for (const id of ["diesel-1", "easy-mark-1"]) {
      s = act(s, { type: "choose_option", optionId: `cost-card:${id}` });
      expect(s.runner.hand).toHaveLength(4);
    }
    s = act(s, { type: "choose_option", optionId: "cost-card:corroder-1" });
    expect(s.runner.credits).toBe(3);
    // Sure Gamble was kept, and Moshing drew 3.
    expect(s.runner.hand).toHaveLength(4);
    expect(s.runner.hand).toContain("sure-gamble-1");
    expect(s.runner.discardPile).toEqual(
      expect.arrayContaining(["diesel-1", "easy-mark-1", "corroder-1"]),
    );
  });
});

describe("Blacklist: cards cannot leave the Runner's heap (CR 1.2.2)", () => {
  const usable = (blacklist: boolean) =>
    act(
      runnerTurn({
        installed: ["same-old-thing"],
        heap: ["easy-mark"],
        credits: 5,
        blacklist,
      }),
      {
        type: "use_paid_ability",
        cardId: "in-same-old-thing",
        abilityId: "sot-play",
      },
    );

  it("Same Old Thing cannot play Easy Mark from the heap", () => {
    const s = usable(true);
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.credits).toBe(5);
    expect(s.runner.discardPile).toContain("heap-0");
  });

  it("control: without Blacklist Easy Mark is offered", () => {
    expect(labels(usable(false))).toEqual(["Play Easy Mark (0¢)"]);
  });
});

describe("an event with an additional cost of 3 [click] (Day Job, CR 1.16.10b)", () => {
  const dayJob = (clicks: number, installed: string[] = []): GameState => {
    const s = runnerTurn({ grip: ["day-job"], installed, credits: 5 });
    s.runner.clicks = clicks;
    return s;
  };

  it("is offered with 4 [click]s, not with 3, and spends all 4", () => {
    expect(plays(dayJob(3), "day-job-1")).toHaveLength(0);
    const s = dayJob(4);
    expect(plays(s, "day-job-1")).toHaveLength(1);
    const after = applyAction(s, { type: "play_event", cardId: "day-job-1" });
    expect(after.ok && after.state.runner.clicks).toBe(0);
  });

  it("Starlight Crusade Funding does not take those off: Day Job is not a double", () => {
    const starlight = ["starlight-crusade-funding"];
    expect(plays(dayJob(3, starlight), "day-job-1")).toHaveLength(0);
    expect(plays(dayJob(4, starlight), "day-job-1")).toHaveLength(1);
  });
});

describe("Same Old Thing: the price and the question it shows", () => {
  const used = (heap: string[], installed: string[]): GameState =>
    act(
      runnerTurn({
        installed: ["same-old-thing", ...installed],
        heap,
        credits: 5,
      }),
      {
        type: "use_paid_ability",
        cardId: "in-same-old-thing",
        abilityId: "sot-play",
      },
    );

  it("beside Ghosttongue, Dirty Laundry costs 1 (CR 1.16.2a)", () => {
    expect(labels(used(["dirty-laundry"], ["ghosttongue"]))).toEqual([
      "Play Dirty Laundry (1¢)",
    ]);
  });

  it("beside Starlight Crusade Funding, Lucky Find has no additional cost to decline (CR 1.16.5a)", () => {
    expect(labels(used(["lucky-find"], ["starlight-crusade-funding"]))).toEqual(
      ["Play Lucky Find (3¢)"],
    );
    expect(labels(used(["lucky-find"], []))).toContain(
      "Decline to pay an additional cost",
    );
  });
});

describe("Same Old Thing playing Moshing from a grip of copies of one card", () => {
  it("asks nothing, for every pick is the same, and trashes 3 of them", () => {
    let s = runnerTurn({
      grip: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
      installed: ["same-old-thing"],
      heap: ["moshing"],
      credits: 0,
    });
    const grip = [1, 2, 3, 4].map((n) => `sure-gamble-${n}`);
    setZone(s, "runner:grip", grip);
    s = act(s, {
      type: "use_paid_ability",
      cardId: "in-same-old-thing",
      abilityId: "sot-play",
    });
    s = act(s, { type: "choose_option", optionId: "play-heap:heap-0" });
    expect(s.pendingChoice).toBeNull();
    expect(s.runner.discardPile.filter((id) => grip.includes(id))).toHaveLength(
      3,
    );
    expect(s.runner.credits).toBe(3);
  });
});

describe("Lucky Find beside Student Loans and a copy in the heap", () => {
  it("with 4 credits the play is refused, naming the rules (CR 1.16.10b)", () => {
    const s = runnerTurn({
      grip: ["lucky-find"],
      heap: ["lucky-find"],
      credits: 4,
      studentLoans: true,
    });
    const r = applyAction(s, { type: "play_event", cardId: "lucky-find-1" });
    expect(r).toMatchObject({
      ok: false,
      error: "The Runner cannot pay all the costs to play this event.",
    });
    expect(!r.ok && r.cites.map((c) => c.number)).toEqual([
      CR.playEvent.number,
      CR.costCalculation.number,
    ]);
  });
});

describe("a run event beside Student Loans and a server that costs credits to run (CR 1.10.4c, 1.16.10b)", () => {
  const servers = (credits: number): (string | undefined)[] => {
    const s = runnerTurn({
      grip: ["dirty-laundry"],
      heap: ["dirty-laundry"],
      credits,
      studentLoans: true,
      corpIdentity: "earth-station-sea-headquarters",
    });
    return plays(s, "dirty-laundry-1").map(
      (a) => (a as { serverId?: string }).serverId,
    );
  };

  it("Dirty Laundry (2), 2 more for the copy and 1 to run HQ: 5 credits, not 4", () => {
    expect(servers(5)).toContain("hq");
    expect(servers(4)).not.toContain("hq");
    expect(servers(4)).toContain("archives");
  });
});
