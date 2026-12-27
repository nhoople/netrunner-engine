/**
 * Costs that begin a run and clicks spent during one: which runs and plays the
 * Runner is offered (CR 1.16.1), what Heinlein Grid takes when a click goes
 * (CR 1.10.3b, 1.11.3b), and what a new run starts with.
 *
 * Set directly: credits, clicks, tags and the cards already on the table,
 * since how they got there is not what these tests are about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  createInitialState,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type { ZoneId } from "../../../src/state/types/shared.js";
import { payCost } from "../../../src/state/keywordsAndCredits/costs.js";
import {
  canSpendAfter,
  loseCredits,
} from "../../../src/state/keywordsAndCredits/spendCredits.js";
import {
  noteRunnerClickLose,
  noteRunnerClickSpend,
} from "../../../src/state/turnAndActions/clickHooks.js";
import { initiateRun } from "../../../src/state/run/run.js";
import {
  corpInstall,
  endTurn,
  newGame,
  toRunnerAction,
} from "../../helpers/game.js";
import {
  newRemote,
  putCard,
  setZone,
  startRunAt,
} from "../../helpers/setup.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** `side`'s action with these credits, 3 clicks, and one remote server. */
function turnOf(side: "corp" | "runner", credits: number): GameState {
  const s = createInitialState();
  newRemote(s, "remote-1");
  s.activeSide = side;
  s.timingKey = `${side}.takeAction`;
  s[side].clicks = 3;
  s[side].credits = credits;
  s.priorityStack = [];
  return s;
}

/** Put a card on the table, rezzed if it is the Corp's. */
function active(s: GameState, defId: string, id: string, zone: ZoneId) {
  const c = putCard(s, defId, zone, { id });
  c.faceup = true;
  if (c.side === "corp") c.rezzed = true;
  return c;
}

function step(s: GameState, action: Action): GameState {
  const result = applyAction(s, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

const choose = (s: GameState, optionId: string) =>
  step(s, { type: "choose_option", optionId });

const ids = (s: GameState) => (s.pendingChoice?.options ?? []).map((o) => o.id);

const lists = (
  s: GameState,
  want: { type: Action["type"]; [field: string]: string },
) =>
  legalActions(s).some((a) =>
    Object.entries(want).every(
      ([key, value]) =>
        (a as unknown as Record<string, unknown>)[key] === value,
    ),
  );

describe("Heinlein Grid: every way a click goes during a run on its server (CR 1.10.3b, 1.11.3b)", () => {
  /** The Runner with 7 credits, running HQ, with a rezzed Heinlein Grid there. */
  function onGrid(): GameState {
    const s = startRunAt(turnOf("runner", 5), "hq", "movement", null);
    active(s, "heinlein-grid", "grid", "server:hq:root");
    s.runner.credits = 7;
    s.corp.credits = 6;
    s.corp.clicks = 1;
    return s;
  }
  const pools = (s: GameState) => [s.runner.credits, s.corp.credits];

  it("a click the Runner loses as a cost", () => {
    const s = onGrid();
    payCost(s, "runner", { loseClicks: 1 }, "test");
    expect(pools(s)).toEqual([0, 6]);
  });

  it("a click the Runner spends as a cost", () => {
    const s = onGrid();
    payCost(s, "runner", { clicks: 1 }, "test");
    expect(pools(s)).toEqual([0, 6]);
  });

  it("a click and 3 credits in one cost: both are paid, then the rest is lost (CR 1.16.1, 1.16.3)", () => {
    const s = onGrid();
    payCost(s, "runner", { clicks: 1, credits: 3 }, "test");
    expect(pools(s)).toEqual([0, 6]);
  });

  it("not a cost with no click in it", () => {
    const s = onGrid();
    payCost(s, "runner", { clicks: 0, loseClicks: 0 }, "test");
    expect(pools(s)).toEqual([7, 6]);
  });

  it("not a click the Corp spends or loses", () => {
    const s = onGrid();
    payCost(s, "corp", { clicks: 1 }, "test");
    payCost(s, "corp", { loseClicks: 1 }, "test");
    expect(pools(s)).toEqual([7, 6]);
  });

  it("a click spent for an action or lost to an effect", () => {
    const spent = onGrid();
    noteRunnerClickSpend(spent);
    expect(pools(spent)).toEqual([0, 6]);
    const lost = onGrid();
    noteRunnerClickLose(lost);
    expect(pools(lost)).toEqual([0, 6]);
  });
});

describe("Ixodidae gains when the Corp loses credits (CR 1.10.3b)", () => {
  it.each([
    ["faceup", true, 6],
    ["installed facedown, with no abilities (CR 8.1.4a)", false, 5],
  ] as const)("%s", (_name, faceup, credits) => {
    const s = turnOf("runner", 5);
    active(s, "ixodidae", "ixodidae", "runner:installed").faceup = faceup;
    s.corp.credits = 3;
    loseCredits(s, "corp", 2);
    expect([s.corp.credits, s.runner.credits]).toEqual([1, credits]);
  });
});

describe("two costs paid together, each from its own sources (CR 1.10.3c, 1.16.10b)", () => {
  /** Scrubber's 2 credits pay trash costs only; the pool pays both. */
  function scrubber(pool: number): GameState {
    const s = turnOf("runner", pool);
    active(s, "scrubber", "scrubber", "runner:installed").recurringCredits = 2;
    active(s, "pad-campaign", "pad", "server:remote-1:root");
    return s;
  }
  const trash = { for: "trash", cardId: "pad" } as const;
  const other = { for: "other" } as const;
  const both = (
    pool: number,
    first: { amount: number; use: typeof trash | typeof other },
    amount: number,
    use: typeof trash | typeof other,
  ) => canSpendAfter(scrubber(pool), "runner", first, amount, use);

  it("not when the first alone is too dear", () => {
    expect(both(1, { amount: 2, use: other }, 0, trash)).toBe(false);
    expect(both(1, { amount: 1, use: other }, 0, trash)).toBe(true);
  });

  it("credits only the first cost may use pay it first, and the pool is left for the second", () => {
    expect(both(3, { amount: 2, use: trash }, 3, other)).toBe(true);
    expect(both(3, { amount: 3, use: trash }, 3, other)).toBe(false);
    expect(both(3, { amount: 3, use: trash }, 2, other)).toBe(true);
    expect(both(3, { amount: 1, use: trash }, 4, other)).toBe(false);
  });

  it("the pool both may use is counted once", () => {
    expect(both(3, { amount: 2, use: other }, 3, trash)).toBe(true);
    expect(both(3, { amount: 2, use: other }, 4, trash)).toBe(false);
  });
});

describe("Donut Taganes raises the play cost of an operation with X (CR 1.16.2a)", () => {
  /** The Corp plays Psychographics with 3 credits against a Runner with 5 tags. */
  function psychographics(donut: boolean): GameState {
    const s = turnOf("corp", 3);
    s.runner.tags = 5;
    if (donut) active(s, "donut-taganes", "donut", "runner:installed");
    putCard(s, "project-atlas", "server:remote-1:root", { id: "atlas" });
    putCard(s, "psychographics", "corp:hq", { id: "psycho" });
    return step(s, { type: "play_operation", cardId: "psycho" });
  }

  it("the Corp may choose X only up to what is left after the increase", () => {
    expect(ids(psychographics(false))).toEqual([
      "play-cost-x:0",
      "play-cost-x:1",
      "play-cost-x:2",
      "play-cost-x:3",
    ]);
    expect(ids(psychographics(true))).toEqual([
      "play-cost-x:0",
      "play-cost-x:1",
      "play-cost-x:2",
    ]);
  });

  it("and pays X and the increase", () => {
    expect(choose(psychographics(false), "play-cost-x:2").corp.credits).toBe(1);
    expect(choose(psychographics(true), "play-cost-x:2").corp.credits).toBe(0);
  });

  it("nor may an operation whose X the Runner's tags do not limit (Ad Blitz)", () => {
    const offered = (donut: boolean) => {
      const s = turnOf("corp", 3);
      if (donut) active(s, "donut-taganes", "donut", "runner:installed");
      putCard(s, "ad-blitz", "corp:hq", { id: "blitz" });
      return ids(step(s, { type: "play_operation", cardId: "blitz" })).length;
    };
    expect(offered(false)).toBe(4);
    expect(offered(true)).toBe(3);
  });
});

describe("what a new run starts with (CR 6.9.1)", () => {
  const flags = (s: GameState) => [
    s.run!.persistentTagsIfAgendaStolen,
    s.run!.immolationScriptAccessReplace,
    s.run!.rfgFirstNonAgendaAccess,
    s.run!.lastingRfgCopiesOnAccess,
    s.run!.rfgFirstNonAgendaAccessUsed,
    s.run!.approachServerTriggersFiredIds,
  ];

  it("a basic run has nothing from a card", () => {
    const s = step(turnOf("runner", 5), { type: "basic_run", serverId: "hq" });
    expect(flags(s)).toEqual([0, false, false, false, false, []]);
  });

  it("a card's run keeps what the card gave it", () => {
    const s = turnOf("runner", 5);
    initiateRun(s, "archives", {
      persistentTagsIfAgendaStolen: 2,
      immolationScriptAccessReplace: true,
      rfgFirstNonAgendaAccess: true,
      lastingRfgCopiesOnAccess: true,
    });
    expect(flags(s)).toEqual([2, true, true, true, false, []]);
  });
});

describe("Hired Help: a run on its server is offered only with an agenda to trash (CR 1.16.1)", () => {
  function hiredHelp(...agendas: { cannotForfeit: boolean }[]): GameState {
    const s = turnOf("runner", 5);
    active(s, "hired-help", "help", "server:hq:root");
    agendas.forEach(({ cannotForfeit }, i) => {
      const a = putCard(s, "hostile-takeover", "runner:score", {
        id: `agenda-${i}`,
      });
      if (cannotForfeit) a.cannotForfeit = true;
    });
    return s;
  }
  const run = (serverId: string) => ({ type: "basic_run" as const, serverId });

  it("with none, only the other servers", () => {
    const s = hiredHelp();
    expect([lists(s, run("hq")), lists(s, run("rd"))]).toEqual([false, true]);
  });

  it("with one", () => {
    expect(lists(hiredHelp({ cannotForfeit: false }), run("hq"))).toBe(true);
  });

  it("not with only an agenda that cannot be forfeited", () => {
    expect(lists(hiredHelp({ cannotForfeit: true }), run("hq"))).toBe(false);
  });
});

describe("Patchwork's 2 credits off and a run's additional cost are counted together (CR 1.16.10b)", () => {
  /** `event` in the grip against Earth Station's 1 credit to run HQ, with `helper` installed. */
  function eventOnHq(
    event: string,
    helper: string,
    pool: number,
    spare: boolean,
  ): GameState {
    let s = newGame({
      corpIdentity: "earth-station-sea-headquarters",
      hq: ["ice-wall"],
      grip: [event, "sure-gamble"],
    });
    s = toRunnerAction(endTurn(corpInstall(s, "ice-wall-1", { ice: "hq" })));
    active(s, helper, helper, "runner:installed");
    if (!spare) {
      setZone(s, "runner:grip", [`${event}-1`]);
    }
    s.runner.credits = pool;
    return s;
  }
  /** Dirty Laundry (play cost 2) with Patchwork. */
  const dirtyLaundry = (pool: number, spare: boolean) =>
    eventOnHq("dirty-laundry", "patchwork", pool, spare);
  const play = {
    type: "play_event",
    cardId: "dirty-laundry-1",
    serverId: "hq",
  } as const;

  it("the pool must still pay the run's credit", () => {
    expect(lists(dirtyLaundry(1, true), play)).toBe(true);
    expect(lists(dirtyLaundry(0, true), play)).toBe(false);
  });

  it("with no other card to trash there is no discount", () => {
    expect(lists(dirtyLaundry(2, false), play)).toBe(false);
    expect(lists(dirtyLaundry(3, false), play)).toBe(true);
  });

  it("the same for Beta Build (play cost 3), which asks something before its run", () => {
    const betaBuild = { ...play, cardId: "beta-build-1" } as const;
    const on = (pool: number) =>
      eventOnHq("beta-build", "patchwork", pool, true);
    expect(lists(on(2), betaBuild)).toBe(true);
    expect(lists(on(1), betaBuild)).toBe(false);
  });

  it("Prepaid VoicePAD's credit pays Window of Opportunity's play cost and not the cost to run (CR 1.10.4b)", () => {
    const opportunity = {
      ...play,
      cardId: "window-of-opportunity-1",
    } as const;
    const on = (pool: number) => {
      const s = eventOnHq(
        "window-of-opportunity",
        "prepaid-voicepad",
        pool,
        true,
      );
      s.cards["prepaid-voicepad"]!.recurringCredits = 1;
      return s;
    };
    expect(lists(on(1), opportunity)).toBe(true);
    expect(lists(on(0), opportunity)).toBe(false);
  });
});

describe("Bryan Stinson's ability is there only while the Runner has fewer than 6 credits", () => {
  it.each([
    [5, true],
    [6, false],
    [7, false],
  ] as const)("%i credits: %s", (credits, listed) => {
    const s = turnOf("corp", 5);
    active(s, "bryan-stinson", "bryan", "server:remote-1:root");
    active(s, "hedge-fund", "hedge", "corp:archives");
    s.runner.credits = credits;
    expect(lists(s, { type: "use_paid_ability", cardId: "bryan" })).toBe(
      listed,
    );
  });

  it("the Runner's credits do not matter to another card's ability", () => {
    const s = turnOf("corp", 5);
    active(s, "melange-mining-corp", "melange", "server:remote-1:root");
    s.runner.credits = 7;
    expect(lists(s, { type: "use_paid_ability", cardId: "melange" })).toBe(
      true,
    );
  });
});
