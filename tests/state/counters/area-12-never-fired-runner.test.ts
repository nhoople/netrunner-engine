/**
 * Runner counter abilities that no seeded game fires (CR audit area 12).
 * Each is fired once here by legal moves and checked against its printed
 * text, with the limit or the choice the text has (CR 1.9, 1.16, 9.5, 9.6).
 */
import { describe, expect, it } from "vitest";
import { legalActions } from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";
import { anyOrder } from "../../helpers/choices.js";
import {
  act,
  corpInstall,
  declineOffer,
  endTurn,
  newGame,
  passRun,
  play,
  runnerInstall,
  runToAccess,
  serverOf,
  startRun,
  takeOffer,
  toCorpAction,
  toRunnerAction,
  toTurnBeginChoice,
} from "../../helpers/game.js";
import type { Deal } from "../../helpers/game.js";
import {
  atRunnerAction,
  drive,
  optionIds,
} from "../../rulings/rulings-helpers.js";

/** The Runner's first action. Credits are set: how they were earned is not under test. */
function runnerTurn(deal: Deal, corpSetup?: (s: GameState) => GameState) {
  let s = newGame(deal);
  s.corp.credits = 40;
  s = endTurn(corpSetup ? corpSetup(s) : s);
  s.runner.credits = 40;
  return s;
}
const installAll = (s: GameState, ...ids: string[]) =>
  ids.reduce(runnerInstall, s);
const paid = (cardId: string, abilityId: string): Action => ({
  type: "use_paid_ability",
  cardId,
  abilityId,
});
const brk = (breakerId: string, subIndex = 0): Action => ({
  type: "break_subroutine",
  breakerId,
  subIndex,
});
/** Whether an action with these fields is listed now. */
const listed = (s: GameState, wanted: Action) =>
  legalActions(s).some((a) =>
    Object.entries(wanted).every(([k, v]) => a[k as keyof Action] === v),
  );
/** Run `server` to its end, or to the first choice. */
const run = (s: GameState, server: ServerId) =>
  passRun(startRun(s, server, "initiation", null));
const virus = (s: GameState, id: string) => s.cards[id]!.virusCounters ?? 0;
const power = (s: GameState, id: string) => s.cards[id]!.powerCounters ?? 0;
/** The open choice's option that names `cardId`, and the state after taking it. */
const optionWith = (s: GameState, cardId: string) =>
  optionIds(s).find((id) => id.includes(cardId));
const choose = (s: GameState, cardId: string) =>
  act(s, { type: "choose_option", optionId: optionWith(s, cardId)! });
const heap = (s: GameState) => s.runner.discardPile;

describe("Amelia Earhart (CR 1.9.5h, 9.6.5)", () => {
  /** Two or one unrezzed upgrades in the root, beside the 1 card of a breach. */
  const inRoots = (rd: number, hq: number) =>
    runnerTurn(
      { hq: ["red-herrings", "red-herrings"], grip: ["amelia-earhart"] },
      (s) => {
        const to = [
          ...Array<ServerId>(rd).fill("rd"),
          ...Array<ServerId>(hq).fill("hq"),
        ];
        if (to[0]) s = corpInstall(s, "red-herrings-1", { root: to[0] });
        if (to[1]) s = corpInstall(s, "red-herrings-2", { root: to[1] });
        return s;
      },
    );

  it.each(["rd", "hq"] as const)(
    "accessing 3 cards in a run on %s places 1 power counter as the run ends; 2 cards place none (CR 9.6.5c)",
    (server) => {
      const on = (n: number) =>
        runnerInstall(
          server === "rd" ? inRoots(n, 0) : inRoots(0, n),
          "amelia-earhart-1",
        );
      expect(power(run(on(1), server), "amelia-earhart-1")).toBe(0);
      expect(power(run(on(2), server), "amelia-earhart-1")).toBe(1);
    },
  );

  /** `runs` runs on R&D that access 3 cards each, then the next Corp turn. */
  function withCounters(runs: number) {
    let s = runnerInstall(inRoots(2, 0), "amelia-earhart-1");
    for (let i = 0; i < runs; i++) s = run(s, "rd");
    expect(power(s, "amelia-earhart-1")).toBe(runs);
    return s;
  }

  it("with 3 counters as the turn begins, the Runner may remove 3 and trash it, and the Corp loses 10 credits (CR 9.6.5)", () => {
    const s = toTurnBeginChoice(withCounters(3), "runner");
    const before = snapshot(s);
    expectStateDelta(before, takeOffer(s), {
      "corp.credits": -10,
      "cards.amelia-earhart-1.zone": { to: "runner:heap" },
    });
    const kept = declineOffer(s);
    expect(kept.corp.credits).toBe(before.corp.credits);
    expect(power(kept, "amelia-earhart-1")).toBe(3);
    expect(kept.runner.installed).toContain("amelia-earhart-1");
  });

  /** Stops at the first choice as the turn begins, or at the first action. */
  const turnBeginsWithTwo = () => {
    let s = toCorpAction(withCounters(2));
    while (s.corp.clicks > 0) s = act(s, { type: "basic_gain_credit" });
    return drive(s, atRunnerAction);
  };

  it("with 2 counters as the turn begins, the Runner cannot remove 3: the Corp keeps its credits and Amelia Earhart its 2 counters (CR 1.16.1)", () => {
    let s = turnBeginsWithTwo();
    const before = snapshot(s);
    if (s.pendingChoice) s = act(s, legalActions(s)[0]!);
    s = toRunnerAction(s);
    expect(s.corp.credits).toBe(before.corp.credits);
    expect(power(s, "amelia-earhart-1")).toBe(2);
    expect(s.runner.installed).toContain("amelia-earhart-1");
  });

  it.skip("with 2 counters as the turn begins, removing 3 is not offered (CR 1.16.1, 1.16.11a) (filed, area 12, CR 1.16.1: the removal is offered, and taking it does nothing)", () => {
    const s = turnBeginsWithTwo();
    expect(optionIds(s)).toEqual([]);
  });
});

describe("Crypsis (CR 9.5, 6.5)", () => {
  const atVanilla = (place: number) => {
    let s = runnerTurn({ hq: ["vanilla"], grip: ["crypsis"] }, (c) =>
      corpInstall(c, "vanilla-1", { ice: "hq" }),
    );
    s = runnerInstall(s, "crypsis-1");
    for (let i = 0; i < place; i++)
      s = act(s, paid("crypsis-1", "crypsis-virus"));
    return startRun(s, "hq", "encounter_ice", 0, { rez: ["vanilla-1"] });
  };

  it("[click]: places 1 virus counter on it (CR 9.5.1)", () => {
    const s = runnerInstall(runnerTurn({ grip: ["crypsis"] }), "crypsis-1");
    const before = snapshot(s);
    const after = act(s, paid("crypsis-1", "crypsis-virus"));
    expectStateDelta(before, after, {
      "runner.clicks": -1,
      "cards.crypsis-1.virusCounters": { to: 1 },
    });
    expect(after.runner.credits).toBe(before.runner.credits);
  });

  it.skip("after an encounter in which it broke a subroutine, the Runner chooses to remove 1 hosted virus counter or to trash it (CR 9.11.4g) (filed, area 12, CR 9.11.4g: the engine removes the counter without asking)", () => {
    const s = passRun(act(atVanilla(2), brk("crypsis-1")));
    expect(s.pendingChoice?.sourceId).toBe("crypsis-1");
    expect(optionIds(s)).toHaveLength(2);
    const removed = takeOffer(s, "emove");
    expect(virus(removed, "crypsis-1")).toBe(1);
    expect(removed.runner.installed).toContain("crypsis-1");
    const trashed = takeOffer(s, "rash");
    expect(heap(trashed)).toContain("crypsis-1");
  });

  it("control: after an encounter in which it broke nothing, it keeps its counters (CR 9.6.5c)", () => {
    const s = passRun(atVanilla(2));
    expect(s.pendingChoice).toBeFalsy();
    expect(virus(s, "crypsis-1")).toBe(2);
  });
});

describe("DaVinci (CR 9.5.5, 1.9.5h)", () => {
  /** DaVinci with 2 counters is trashed for its ability; Imp costs 2, Medium 3. */
  const used = () => {
    let s = runnerInstall(
      runnerTurn({ grip: ["davinci", "imp", "medium"] }),
      "davinci-1",
    );
    for (const n of [1, 2]) {
      s = run(s, "archives");
      expect(power(s, "davinci-1")).toBe(n);
    }
    const before = snapshot(s);
    s = act(s, paid("davinci-1", "davinci-install"));
    expect(heap(s)).toContain("davinci-1");
    return { before, s };
  };

  it("each successful run places 1 power counter, and with 2 a card costing 3 is not offered (CR 9.6.5)", () => {
    const { s } = used();
    expect(s.pendingChoice?.sourceId).toBe("davinci-1");
    expect(optionWith(s, "medium-1")).toBeUndefined();
  });

  it.skip("its [trash] installs a grip card costing up to the 2 counters it had, ignoring the install cost (CR 9.5.5) (filed, area 12, CR 9.5.5: the engine counts 0 counters once it is trashed)", () => {
    const { before, s } = used();
    expect(optionWith(s, "imp-1")).toBeDefined();
    const after = choose(s, "imp-1");
    expect(after.runner.installed).toContain("imp-1");
    expect(after.runner.credits).toBe(before.runner.credits);
    expect(after.runner.clicks).toBe(before.runner.clicks);
  });
});

describe("Gorman Drip v1 (CR 9.5.5, 1.9.5g)", () => {
  const DRIP = "gorman-drip-v1-1";
  const installed = () =>
    runnerInstall(
      runnerTurn({
        hq: ["anonymous-tip", "beanstalk-royalties"],
        grip: ["gorman-drip-v1"],
      }),
      DRIP,
    );
  /** The Corp's next action, the Runner having spent each click on a run. */
  const corpTurn = () => {
    let s = installed();
    while (s.runner.clicks > 0) s = run(s, "archives");
    s = toCorpAction(s);
    expect(virus(s, DRIP)).toBe(0);
    return s;
  };

  it("the Corp's basic draw and basic credit each place 1 virus counter, and cashing out gains 1 credit for each it had", () => {
    let s = act(corpTurn(), { type: "basic_draw" });
    expect(virus(s, DRIP)).toBe(1);
    s = act(s, { type: "basic_gain_credit" });
    expect(virus(s, DRIP)).toBe(2);
    s = toRunnerAction(play(s, "beanstalk-royalties-1"));
    const before = snapshot(s);
    s = act(s, paid(DRIP, "gorman-cash"));
    expectStateDelta(before, s, {
      "runner.credits": 2,
      "runner.clicks": -1,
      [`cards.${DRIP}.zone`]: { to: "runner:heap" },
    });
  });

  it("limit: a draw or credits from an operation place none (CR 9.6.5c)", () => {
    const s = play(
      play(corpTurn(), "anonymous-tip-1"),
      "beanstalk-royalties-1",
    );
    expect(s.corp.clicks).toBe(1);
    expect(virus(s, DRIP)).toBe(0);
  });

  it.skip("limit: the Runner's own basic click for a credit places none (CR 9.6.5c) (filed, area 12, CR 9.6.5c: the Runner's own credit click places a counter)", () => {
    const s = act(installed(), { type: "basic_gain_credit" });
    expect(virus(s, DRIP)).toBe(0);
  });
});

describe("Hantu (CR 9.5.1, 1.9.5g)", () => {
  // Strength 2: it meets strength 4 after one +2, strength 5 only after two.
  it.each([
    ["uroboros", 1],
    ["sherlock-1-0", 2],
  ])(
    "installs with 2 virus counters, each worth +2 strength: %s needs %i",
    (ice, uses) => {
      let s = runnerTurn({ hq: [ice], grip: ["hantu"] }, (c) =>
        corpInstall(c, `${ice}-1`, { ice: "hq" }),
      );
      s = runnerInstall(s, "hantu-1");
      expect(virus(s, "hantu-1")).toBe(2);
      s = startRun(s, "hq", "encounter_ice", 0, { rez: [`${ice}-1`] });
      for (let i = 0; i < uses; i++) {
        expect(listed(s, brk("hantu-1"))).toBe(false);
        s = act(s, paid("hantu-1", "hantu-pump"));
        expect(virus(s, "hantu-1")).toBe(1 - i);
      }
      expect(listed(s, brk("hantu-1"))).toBe(true);
      expect(listed(s, paid("hantu-1", "hantu-pump"))).toBe(uses === 1);
    },
  );
});

describe("Hemorrhage (CR 1.16.1, 9.5.1)", () => {
  it("a successful run places 1 virus counter; [click] and 2 of them make the Corp trash 1 card of its choice from HQ", () => {
    let s = runnerInstall(
      runnerTurn({ hq: ["hedge-fund", "enigma"], grip: ["hemorrhage"] }),
      "hemorrhage-1",
    );
    const use = paid("hemorrhage-1", "hemorrhage-trash-hq");
    s = toRunnerAction(run(s, "archives"));
    expect(virus(s, "hemorrhage-1")).toBe(1);
    expect(listed(s, use)).toBe(false);
    s = toRunnerAction(run(s, "archives"));
    const before = snapshot(s);
    s = act(s, use);
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      "cards.hemorrhage-1.virusCounters": -2,
    });
    expect(s.pendingChoice?.chooser).toBe("corp");
    expect(optionIds(s)).toHaveLength(before.corp.hand.length);
    s = choose(s, "enigma-1");
    expect(s.corp.discardPile).toEqual(["enigma-1"]);
    expect(s.corp.hand).toHaveLength(before.corp.hand.length - 1);
  });
});

describe.each([
  ["medium", "rd"],
  ["nerve-agent", "hq"],
] as const)("%s, run on %s (CR 1.9.5g, 7.3)", (card, server) => {
  // Choosing the number, and the additional accesses, are in filed tests
  // (tests/rulings/rulings-2-program-2.test.ts): the choice reopens.
  it("its successful run places 1 virus counter, and the breach lets the Runner choose any number less than the 4 it has, 0 included", () => {
    let s = runnerInstall(
      runnerTurn({ grip: ["cookbook", card, "surge"] }),
      "cookbook-1",
    );
    // Cookbook places 1 on install, Surge 2 more.
    s = play(takeOffer(runnerInstall(s, `${card}-1`)), "surge-1");
    expect(virus(s, `${card}-1`)).toBe(3);
    s = run(s, server);
    expect(virus(s, `${card}-1`)).toBe(4);
    expect(s.pendingChoice?.sourceId).toBe(`${card}-1`);
    expect(
      anyOrder(optionIds(s).map((id) => id.slice(id.indexOf(":") + 1))),
    ).toEqual(["0", "1", "2", "3"]);
  });

  it("a successful run on Archives places no counter", () => {
    const s = runnerInstall(runnerTurn({ grip: [card] }), `${card}-1`);
    expect(virus(run(s, "archives"), `${card}-1`)).toBe(0);
  });
});

describe("Musaazi (CR 1.2.1, 1.16.1)", () => {
  it("after a successful run the Runner may place 1 virus counter on it, or not", () => {
    const s = run(
      runnerInstall(runnerTurn({ grip: ["musaazi"] }), "musaazi-1"),
      "archives",
    );
    expect(virus(takeOffer(s), "musaazi-1")).toBe(1);
    expect(virus(declineOffer(s), "musaazi-1")).toBe(0);
  });

  const setUp = (grip: string[]) =>
    installAll(
      runnerTurn({ hq: ["sandstone", "guard"], grip }, (s) =>
        corpInstall(corpInstall(s, "sandstone-1", { ice: "hq" }), "guard-1", {
          ice: "rd",
        }),
      ),
      ...grip.map((c) => `${c}-1`),
    );
  const pump = paid("musaazi-1", "musaazi-pump");
  const breakOne = paid("musaazi-1", "musaazi-break");

  it("control: its own 2 virus counters pay for +1 strength and the break (CR 1.16.1)", () => {
    let s = setUp(["musaazi"]);
    for (let i = 0; i < 2; i++) s = takeOffer(run(s, "archives"));
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["guard-1"] });
    expect(listed(s, breakOne)).toBe(false);
    s = act(act(s, pump), breakOne);
    expect(virus(s, "musaazi-1")).toBe(0);
    // Guard's "End the run" is broken, so the run is successful.
    expect(passRun(s).pendingChoice?.sourceId).toBe("musaazi-1");
  });

  it.skip("with no counter of its own, a virus counter on Imp pays for +1 strength and another for the break (CR 1.16.1) (filed, area 12, CR 1.16.1: only Musaazi's own counters can pay)", () => {
    let s = startRun(setUp(["musaazi", "imp"]), "rd", "encounter_ice", 0, {
      rez: ["guard-1"],
    });
    expect(virus(s, "musaazi-1")).toBe(0);
    expect(listed(s, pump)).toBe(true);
    s = act(s, pump);
    expect(virus(s, "imp-1")).toBe(1);
    s = act(s, breakOne);
    expect(virus(s, "imp-1")).toBe(0);
    // Guard's "End the run" is broken, so the run is successful.
    expect(passRun(s).pendingChoice?.sourceId).toBe("musaazi-1");
  });

  it("limit: a virus counter on the Corp's Sandstone cannot pay (CR 1.14.2f, 1.16.1)", () => {
    let s = passRun(
      startRun(setUp(["musaazi"]), "hq", "encounter_ice", 0, {
        rez: ["sandstone-1"],
      }),
    );
    expect(virus(s, "sandstone-1")).toBe(1);
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["guard-1"] });
    expect(listed(s, pump)).toBe(false);
  });
});

describe("Plague (CR 9.6.5c)", () => {
  it("a successful run on the server chosen on install may place 2 virus counters; a run on another server offers none", () => {
    let s = runnerInstall(runnerTurn({ grip: ["plague"] }), "plague-1");
    s = takeOffer(s, "server:archives");
    s = run(s, "hq");
    expect(s.pendingChoice).toBeFalsy();
    expect(virus(s, "plague-1")).toBe(0);
    s = run(s, "archives");
    expect(virus(takeOffer(s), "plague-1")).toBe(2);
    expect(virus(declineOffer(s), "plague-1")).toBe(0);
  });
});

describe("Sūnya (CR 6.5.7b)", () => {
  /** Errand Boy (strength 1, 3 subroutines), each broken by the breaker named. */
  const errand = (...breakers: string[]) => {
    let s = runnerTurn(
      {
        hq: ["errand-boy", "guard", "neural-katana"],
        grip: ["sunya", "mimic"],
      },
      (c) => {
        c = corpInstall(c, "errand-boy-1", { ice: "hq" });
        c = corpInstall(c, "guard-1", { ice: "rd" });
        return corpInstall(c, "neural-katana-1", { ice: "archives" });
      },
    );
    s = installAll(s, "sunya-1", "mimic-1");
    s = startRun(s, "hq", "encounter_ice", 0, { rez: ["errand-boy-1"] });
    breakers.forEach((b, i) => (s = act(s, brk(b, i))));
    s = passRun(s);
    while (s.pendingChoice) s = passRun(takeOffer(s, "Gain"));
    return toRunnerAction(s);
  };
  const all = ["sunya-1", "sunya-1", "sunya-1"];

  it("places 1 power counter when it breaks all 3 subroutines, and none when it breaks only 2 of them", () => {
    expect(power(errand(...all), "sunya-1")).toBe(1);
    expect(power(errand("sunya-1", "sunya-1"), "sunya-1")).toBe(0);
  });

  it("no counter when Mimic breaks the last subroutine", () => {
    expect(power(errand("sunya-1", "sunya-1", "mimic-1"), "sunya-1")).toBe(0);
  });

  it.skip("no counter when Mimic breaks the second subroutine and Sūnya the first and last (CR 6.5.7b) (filed, area 12, CR 6.5.7b: Sūnya gets the counter for breaking the last subroutine)", () => {
    expect(power(errand("sunya-1", "mimic-1", "sunya-1"), "sunya-1")).toBe(0);
  });

  it("gets +1 strength for its counter: strength 2 breaks Guard (2), not Neural Katana (3); with none it breaks neither (CR 9.12.1)", () => {
    const can = (s: GameState, server: ServerId, ice: string) =>
      listed(
        startRun(s, server, "encounter_ice", 0, { rez: [ice] }),
        brk("sunya-1"),
      );
    const one = errand(...all);
    expect(can(one, "rd", "guard-1")).toBe(true);
    expect(can(one, "archives", "neural-katana-1")).toBe(false);
    const none = errand();
    expect(can(none, "rd", "guard-1")).toBe(false);
  });
});

describe("Trope (CR 9.5.5, 1.16.1)", () => {
  /** Trope used after `turns` turns have begun, with 3 Easy Marks in the heap. */
  const used = (turns: number) => {
    const marks = ["easy-mark", "easy-mark", "easy-mark"];
    let s = runnerInstall(runnerTurn({ grip: ["trope", ...marks] }), "trope-1");
    for (const n of [1, 2, 3]) s = play(s, `easy-mark-${n}`);
    for (let i = 0; i < turns; i++) s = toRunnerAction(endTurn(s));
    const before = snapshot(s);
    return { before, s: act(s, paid("trope-1", "trope-shuffle")) };
  };

  it("has 1 power counter for each turn begun; using it costs [click] and removes it from the game", () => {
    for (const turns of [1, 2]) {
      const { before, s } = used(turns);
      expect(before.cards["trope-1"]!.powerCounters).toBe(turns);
      expect(s.runner.clicks).toBe(before.runner.clicks - 1);
      expect(s.cards["trope-1"]!.zone).toBe("removed-from-game");
    }
  });

  it.skip("shuffles 1 heap card into the stack for each of the 2 counters it had (CR 9.5.5) (filed, area 12, CR 9.5.5: the engine counts 0 counters once it is removed, and shuffles nothing)", () => {
    const start = used(2);
    let s = start.s;
    const { before } = start;
    const chosen = ["easy-mark-1", "easy-mark-2"];
    for (const id of chosen) {
      expect(optionWith(s, id)).toBeDefined();
      s = choose(s, id);
    }
    expect(anyOrder(s.runner.deck)).toEqual(
      anyOrder([...before.runner.deck, ...chosen]),
    );
    expect(heap(s)).toEqual(["easy-mark-3"]);
  });
});

describe("Upya (CR 9.5.1, 9.3.3c)", () => {
  /** Run R&D with every click left, placing a counter each time. */
  const runAll = (s: GameState) => {
    while (s.runner.clicks > 0) s = takeOffer(run(s, "rd"));
    return toRunnerAction(endTurn(s));
  };
  const use = paid("upya-1", "upya-clicks");

  it("a successful run on R&D may place 1 power counter, or not; a run on another server offers none", () => {
    let s = runnerInstall(runnerTurn({ grip: ["upya"] }), "upya-1");
    s = run(s, "archives");
    expect(s.pendingChoice).toBeFalsy();
    s = run(s, "rd");
    expect(power(takeOffer(s), "upya-1")).toBe(1);
    expect(power(declineOffer(s), "upya-1")).toBe(0);
  });

  it("[click] and 3 counters gain 2 clicks, once per turn", () => {
    let s = runAll(runnerInstall(runnerTurn({ grip: ["upya"] }), "upya-1"));
    s = runAll(s);
    expect(power(s, "upya-1")).toBe(7);
    const before = snapshot(s);
    s = act(s, use);
    expectStateDelta(before, s, {
      "cards.upya-1.powerCounters": -3,
      "runner.clicks": 1,
    });
    s = toRunnerAction(s);
    expect(listed(s, use)).toBe(false);
    s = toRunnerAction(endTurn(s));
    expect(power(s, "upya-1")).toBe(4);
    expect(listed(s, use)).toBe(true);
  });
});

describe("Virus Breeding Ground (CR 1.15.2b, 1.15.2c)", () => {
  const VBG = "virus-breeding-ground-1";
  const move = paid(VBG, "vbg-move");

  /** Turn 2: 1 counter on it; Imp has 2, Cache 3, Datasucker none. */
  const ready = () => {
    const s = installAll(
      runnerTurn(
        {
          hq: ["sandstone"],
          grip: ["virus-breeding-ground", "imp", "cache", "datasucker"],
        },
        (c) => corpInstall(c, "sandstone-1", { ice: "archives" }),
      ),
      VBG,
      "imp-1",
      "cache-1",
      "datasucker-1",
    );
    expect(virus(s, VBG)).toBe(0);
    return toRunnerAction(endTurn(s));
  };
  const targets = (s: GameState) =>
    Object.keys(s.cards).filter((id) =>
      optionIds(s).some((o) => o.includes(id)),
    );

  it("gets 1 counter as the turn begins; [click] moves it to another card with a virus counter, and Datasucker with none is not offered", () => {
    let s = ready();
    const before = snapshot(s);
    expect(virus(s, VBG)).toBe(1);
    s = act(s, move);
    expect(anyOrder(targets(s))).toEqual(anyOrder(["imp-1", "cache-1"]));
    s = takeOffer(s, "Imp");
    expectStateDelta(before, s, {
      "runner.clicks": -1,
      [`cards.${VBG}.virusCounters`]: { from: 1, to: 0 },
      "cards.imp-1.virusCounters": 1,
    });
  });

  it.skip("the Corp's rezzed Sandstone with a virus counter is a card it can move to (filed, area 12, CR 1.15.2b: only the Runner's cards are offered)", () => {
    let s = passRun(
      startRun(ready(), "archives", "encounter_ice", 0, {
        rez: ["sandstone-1"],
      }),
    );
    expect(virus(s, "sandstone-1")).toBe(1);
    s = act(s, move);
    expect(anyOrder(targets(s))).toEqual(
      anyOrder(["imp-1", "cache-1", "sandstone-1"]),
    );
    s = takeOffer(s, "Sandstone");
    expect(virus(s, "sandstone-1")).toBe(2);
    expect(virus(s, VBG)).toBe(0);
  });
});

describe("Surge: a program a virus counter was placed on this turn (CR 1.9.2b)", () => {
  const surge: Action = { type: "play_event", cardId: "surge-1" };
  const surged = (s: GameState, id: string) => {
    s = toRunnerAction(s);
    expect(listed(s, surge)).toBe(true);
    const before = snapshot(s);
    s = act(s, surge);
    if (s.pendingChoice) s = takeOffer(s);
    expectStateDelta(before, s, { [`cards.${id}.virusCounters`]: 2 });
  };

  it.skip("a counter moved by Virus Breeding Ground counts as placed (filed, area 12, CR 1.9.2b: Surge does not count a moved counter)", () => {
    let s = installAll(
      runnerTurn({ grip: ["virus-breeding-ground", "imp", "surge"] }),
      "virus-breeding-ground-1",
      "imp-1",
    );
    s = toRunnerAction(endTurn(s));
    expect(listed(s, surge)).toBe(false);
    s = act(s, paid("virus-breeding-ground-1", "vbg-move"));
    if (s.pendingChoice) s = takeOffer(s);
    expect(virus(s, "imp-1")).toBe(3);
    surged(s, "imp-1");
  });

  /** Friday Chip with 1 virus counter, as the next turn begins. */
  const friday = () => {
    let s = installAll(
      runnerTurn(
        {
          hq: ["pad-campaign"],
          grip: ["friday-chip", "datasucker", "surge"],
        },
        (c) => corpInstall(c, "pad-campaign-1", "new"),
      ),
      "friday-chip-1",
      "datasucker-1",
    );
    s = runToAccess(s, serverOf(s, "pad-campaign-1"), "pad-campaign-1");
    s = act(s, { type: "trash_accessed", cardId: "pad-campaign-1" });
    // "You may place 1": whether it is asked is in area-12-offers.test.ts.
    if (s.pendingChoice) s = takeOffer(s);
    expect(virus(s, "friday-chip-1")).toBe(1);
    return toTurnBeginChoice(s, "runner");
  };

  it.skip("a counter moved by Friday Chip counts as placed (filed, area 12, CR 1.9.2b: Surge does not count a moved counter)", () => {
    let s = takeOffer(friday());
    if (s.pendingChoice) s = takeOffer(s, "Datasucker");
    expect(virus(s, "friday-chip-1")).toBe(0);
    expect(virus(s, "datasucker-1")).toBe(1);
    surged(s, "datasucker-1");
  });

  it("control: with Friday Chip's move declined, Surge cannot be played", () => {
    const s = toRunnerAction(declineOffer(friday()));
    expect(virus(s, "datasucker-1")).toBe(0);
    expect(listed(s, surge)).toBe(false);
  });

  /** Knobkierie asks after a run on Archives, where Medium gets no counter of its own. */
  const knobkierie = () =>
    run(
      installAll(
        runnerTurn({ grip: ["knobkierie", "medium", "surge"] }),
        "knobkierie-1",
        "medium-1",
      ),
      "archives",
    );

  it.skip("a counter placed by Knobkierie counts as placed (filed, area 12, CR 1.2.1: Surge does not count a counter Knobkierie placed)", () => {
    const s = takeOffer(knobkierie());
    expect(virus(s, "medium-1")).toBe(1);
    surged(s, "medium-1");
  });

  it("control: with Knobkierie's counter declined, Surge cannot be played", () => {
    const s = toRunnerAction(declineOffer(knobkierie()));
    expect(virus(s, "medium-1")).toBe(0);
    expect(listed(s, surge)).toBe(false);
  });
});

describe("Trypano with Hivemind (CR 1.9.4, 1.2.1)", () => {
  /** Trypano with 4 virus counters on rezzed Ice Wall as the Runner's third turn begins. */
  const fourth = (...also: string[]) => {
    let s = runnerTurn(
      { hq: ["ice-wall"], grip: ["trypano", "surge", ...also] },
      (c) => corpInstall(c, "ice-wall-1", { ice: "hq" }),
    );
    s = act(s, {
      type: "basic_install",
      cardId: "trypano-1",
      destination: { kind: "host_ice", iceId: "ice-wall-1" },
    });
    s = installAll(s, ...also.map((c) => `${c}-1`));
    s = toRunnerAction(takeOffer(toTurnBeginChoice(s, "runner")));
    s = play(s, "surge-1");
    if (s.pendingChoice) s = takeOffer(s, "Trypano");
    expect(virus(s, "trypano-1")).toBe(3);
    s = takeOffer(toTurnBeginChoice(s, "runner"));
    return s;
  };

  it("control: 4 virus counters on Trypano alone do not trash the host ice; a 5th does (CR 1.2.1)", () => {
    let s = fourth();
    expect(virus(s, "trypano-1")).toBe(4);
    expect(s.corp.discardPile).not.toContain("ice-wall-1");
    s = takeOffer(toTurnBeginChoice(s, "runner"));
    expect(s.corp.discardPile).toContain("ice-wall-1");
  });

  it.skip("Hivemind's 1 virus counter is considered hosted on Trypano, so 4 more make 5 and the host ice is trashed (filed, area 12, CR 1.9.4: Trypano does not count Hivemind's counter)", () => {
    const s = fourth("hivemind");
    expect(virus(s, "hivemind-1")).toBe(1);
    expect(s.corp.discardPile).toContain("ice-wall-1");
  });
});
