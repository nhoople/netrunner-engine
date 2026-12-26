/**
 * What a player reads when they choose which credits to pay with
 * (CR 1.10.3c): how much they are paying, what for, and where the credits
 * come from.
 *
 * Set directly: the Runner's pool and tags, the Corp's bad publicity and the
 * credit on Net Mercur, since how they got there is not what these tests are
 * about.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  payWith,
  play,
  runnerInstall,
  startRun,
  takeListed,
  toRunnerAction,
} from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const read = (s: GameState) => ({
  who: s.pendingChoice?.chooser,
  prompt: s.pendingChoice?.prompt,
  labels: s.pendingChoice?.options.map((o) => o.label),
});

/** The Runner's action phase, with 5 credits in the pool and 1 on Net Mercur. */
function withNetMercur(operation?: string): GameState {
  let s = newGame({
    grip: ["net-mercur"],
    hq: operation ? [operation] : [],
  });
  if (operation) s = play(s, `${operation}-1`);
  s = toRunnerAction(runnerInstall(endTurn(s), "net-mercur-1"));
  s.runner.credits = 5;
  s.cards["net-mercur-1"]!.hostedCredits = 1;
  return s;
}

describe("the question of which credits to pay with (CR 1.10.3c)", () => {
  it("names the icebreaker being used and the bad publicity fund (CR 10.6.2)", () => {
    let s = newGame({ hq: ["ice-wall"], grip: ["corroder"] });
    s = endTurn(corpInstall(s, "ice-wall-1", { ice: "rd" }));
    s = toRunnerAction(runnerInstall(s, "corroder-1"));
    s.runner.credits = 5;
    s.corp.badPublicity = 1;
    s = startRun(s, "rd", "encounter_ice", 0, { rez: ["ice-wall-1"] });
    // Its break and its pump are both uses of it (CR 9.1.6).
    for (const use of [
      { type: "break_subroutine", breakerId: "corroder-1", subIndex: 0 },
      {
        type: "use_paid_ability",
        cardId: "corroder-1",
        abilityId: "corroder-pump",
      },
    ] as Action[]) {
      expect(read(takeListed(s, use).state)).toEqual({
        who: "runner",
        prompt:
          "Paying 1[credit] for using Corroder: choose how many come from bad publicity.",
        labels: ["0 from bad publicity", "1 from bad publicity"],
      });
    }
  });

  it("says a tag is being removed, and the pool pays what Net Mercur does not (CR 1.10.4c)", () => {
    let s = withNetMercur();
    s.runner.tags = 1;
    s = takeListed(s, { type: "basic_remove_tag" }).state;
    expect(read(s)).toEqual({
      who: "runner",
      prompt:
        "Paying 2[credit] for removing a tag: choose how many come from Net Mercur.",
      labels: ["0 from Net Mercur", "1 from Net Mercur"],
    });
    s = payWith(s, 1);
    expect({
      pool: s.runner.credits,
      card: s.cards["net-mercur-1"]!.hostedCredits,
      tags: s.runner.tags,
    }).toEqual({ pool: 4, card: 0, tags: 0 });
  });

  it("names no card for the 1 credit Service Outage adds to the first run (CR 1.16.10)", () => {
    let s = withNetMercur("service-outage");
    s = takeListed(s, { type: "basic_run", serverId: "hq" }).state;
    expect(read(s)).toEqual({
      who: "runner",
      prompt:
        "Paying 1[credit] for a cost: choose how many come from Net Mercur.",
      labels: ["0 from Net Mercur", "1 from Net Mercur"],
    });
  });

  it("waits on the payer, and says what the payment is for (CR 1.10.3c)", () => {
    let s = withNetMercur();
    s.runner.tags = 1;
    s = act(s, { type: "basic_remove_tag" });
    expect(s.pendingCost).toMatchObject({
      payer: "runner",
      what: "removing a tag",
    });
  });
});

describe("a first run the Runner must make with Service Outage active (CR 1.16.10a, 9.12.3e)", () => {
  /** Always Be Running makes the first click a run, and Service Outage adds 1 credit to it. */
  function firstRun(credits: number): GameState {
    let s = newGame({ grip: ["always-be-running"], hq: ["service-outage"] });
    s = runnerInstall(endTurn(s), "always-be-running-1");
    s = play(endTurn(s), "service-outage-1");
    s = toRunnerAction(endTurn(s));
    s.runner.credits = credits;
    return act(s, { type: "basic_run", serverId: "hq" });
  }

  it("the Runner is asked to pay it or decline it", () => {
    expect(read(firstRun(1))).toEqual({
      who: "runner",
      prompt: undefined,
      labels: ["Pay 1¢ and make the run", "Decline the additional cost"],
    });
  });

  it("with an empty pool, only declining is offered (CR 1.16.1)", () => {
    expect(read(firstRun(0)).labels).toEqual(["Decline the additional cost"]);
  });
});
