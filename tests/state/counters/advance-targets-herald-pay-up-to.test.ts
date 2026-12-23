/**
 * Herald's second subroutine pays for and places advancement counters on
 * one installed card the Corp can advance.
 *
 * Herald: "[subroutine] Gain 2[credit]." and "[subroutine] You may pay up
 * to 2[credit] to place that many advancement counters on 1 installed card
 * you can advance."
 *
 * CR 1.18.3: "The Corp can only advance certain installed cards. Agendas
 * can always be advanced." CR 1.2.4: "as much of that instruction as
 * possible is carried out. Any parts of the instruction that are not
 * possible to carry out are ignored." The Corp's credits are open
 * information, so with no credit to pay there is nothing to ask the Corp,
 * whatever the installed cards are; with 1 credit the Corp can pay, and
 * place, at most 1.
 *
 * Setup by legal moves: Herald protects HQ and the target card is
 * installed in a new remote on the Corp's first turn; the Runner installs
 * Gordian Blade, runs HQ, the Corp rezzes Herald on approach, and (where
 * the test needs the Corp's credits to stay as set) the Runner breaks the
 * first subroutine ("Gain 2[credit]") so only the second one fires.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
} from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import {
  act,
  corpInstall,
  endTurn,
  newGame,
  passRun,
  runnerInstall,
  startRun,
} from "../../helpers/game.js";
import { snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HERALD = "herald-1";

/** Advancement counters on every card, by id. */
function counters(s: GameState): Record<string, number> {
  return Object.fromEntries(
    Object.values(s.cards).map((c) => [c.id, c.advancementCounters ?? 0]),
  );
}

/** Total advancement counters on all cards. */
const totalCounters = (s: GameState) =>
  Object.values(counters(s)).reduce((a, b) => a + b, 0);

interface Setup {
  /** The advanceable card installed in a new remote (`<def>-1`). */
  target: "hostile-takeover" | "hollywood-renovation";
  /**
   * The Corp's credits just before Herald is rezzed (rez cost 2), or
   * undefined to leave them as the turn left them.
   */
  corpCreditsBeforeRez?: number;
  /** The Runner breaks Herald's first subroutine ("Gain 2[credit]"). */
  breakGain: boolean;
}

/**
 * The Runner encountering a rezzed Herald, every subroutine it does not
 * break about to fire.
 */
function encounterHerald(setup: Setup): GameState {
  let s = newGame({
    hq: ["herald", setup.target],
    grip: ["gordian-blade"],
  });
  s = corpInstall(s, HERALD, { ice: "hq" });
  s = corpInstall(s, `${setup.target}-1`, "new");
  s = endTurn(s);
  s = runnerInstall(s, "gordian-blade-1");
  if (setup.corpCreditsBeforeRez !== undefined) {
    // The Corp's credit pool is set before the run; how the Corp came to
    // have this many credits is not what the test is about.
    s.corp.credits = setup.corpCreditsBeforeRez;
  }
  s = startRun(s, "hq", "encounter_ice", 0, { rez: [HERALD] });
  if (setup.breakGain) {
    s = act(s, {
      type: "break_subroutine",
      breakerId: "gordian-blade-1",
      subIndex: 0,
    });
  }
  return s;
}

interface Outcome {
  path: string[];
  creditsSpent: number;
  countersPlaced: number;
}

/**
 * Every way the run can go from `s` (an open Herald choice) to its end:
 * each option of each Herald choice taken in turn, the rest of the run
 * walked passively. An option that is offered but cannot be taken fails.
 */
function outcomes(
  s: GameState,
  start: GameState,
  path: string[] = [],
): Outcome[] {
  if (!s.pendingChoice) {
    return [
      {
        path,
        creditsSpent: start.corp.credits - s.corp.credits,
        countersPlaced: totalCounters(s) - totalCounters(start),
      },
    ];
  }
  expect(
    s.pendingChoice.sourceId,
    `only Herald asks during the run (${path.join(" > ")})`,
  ).toBe(HERALD);
  expect(path.length, "Herald asks a bounded number of times").toBeLessThan(5);
  return s.pendingChoice.options.flatMap((o) => {
    const r = applyAction(s, { type: "choose_option", optionId: o.id });
    expect(r.ok, `the offered option ${o.id} can be taken`).toBe(true);
    if (!r.ok) return [];
    const next = r.state.run ? passRun(r.state) : r.state;
    return outcomes(next, start, [...path, o.id]);
  });
}

describe("Herald with no credit to pay opens no choice and changes nothing (CR 1.2.4)", () => {
  it("with 0 credits and a faceup Hollywood Renovation installed, Herald's second subroutine opens no choice and places nothing (CR 1.2.4, 1.18.3)", () => {
    // Rez cost 2: the Corp has 0 credits as the subroutine fires.
    const s = encounterHerald({
      target: "hollywood-renovation",
      corpCreditsBeforeRez: 2,
      breakGain: true,
    });
    expect(s.corp.credits, "setup: the Corp has 0 credits").toBe(0);
    const before = snapshot(s);
    const after = passRun(s);
    expect(after.pendingChoice ?? null, "no choice opens").toBeNull();
    expect(after.run, "the run went on to its end").toBeNull();
    expect(after.corp.credits, "the Corp's credits").toBe(0);
    expect(counters(after), "advancement counters").toEqual(counters(before));
  });

  it("with 0 credits and a facedown Hostile Takeover installed, Herald's second subroutine opens no choice and places nothing (CR 1.2.4, 1.18.3, 10.2.2a)", () => {
    const s = encounterHerald({
      target: "hostile-takeover",
      corpCreditsBeforeRez: 2,
      breakGain: true,
    });
    expect(s.corp.credits, "setup: the Corp has 0 credits").toBe(0);
    const before = snapshot(s);
    const after = passRun(s);
    expect(after.pendingChoice ?? null, "no choice opens").toBeNull();
    expect(after.run, "the run went on to its end").toBeNull();
    expect(after.corp.credits, "the Corp's credits").toBe(0);
    expect(counters(after), "advancement counters").toEqual(counters(before));
  });
});

describe("Herald's 'you may pay' can be declined (CR 1.18.3)", () => {
  it("with credits and a facedown Hostile Takeover installed, Herald's choice offers a way to decline that changes neither the Corp's credits nor any card's advancement counters (CR 1.18.3)", () => {
    const s = passRun(
      encounterHerald({ target: "hostile-takeover", breakGain: false }),
    );
    expect(s.pendingChoice?.sourceId, "Herald asks the Corp").toBe(HERALD);
    expect(
      s.pendingChoice!.options.some((o) => o.id.includes("hostile-takeover-1")),
      "control: the choice offers Hostile Takeover",
    ).toBe(true);
    const ways = outcomes(s, snapshot(s));
    const declines = ways.filter(
      (w) => w.creditsSpent === 0 && w.countersPlaced === 0,
    );
    expect(
      declines.map((w) => w.path),
      "a way through Herald's choice that pays nothing and places nothing",
    ).not.toEqual([]);
  });
});

describe("Herald with exactly 1 credit pays and places at most 1 (CR 1.2.4)", () => {
  it("with 1 credit, no way through Herald's choice pays more than 1 credit or places more than 1 advancement counter (CR 1.2.4)", () => {
    // Rez cost 2: the Corp has 1 credit as the subroutine fires.
    const s = passRun(
      encounterHerald({
        target: "hostile-takeover",
        corpCreditsBeforeRez: 3,
        breakGain: true,
      }),
    );
    expect(s.corp.credits, "setup: the Corp has 1 credit").toBe(1);
    expect(s.pendingChoice?.sourceId, "Herald asks the Corp").toBe(HERALD);
    const ways = outcomes(s, snapshot(s));
    for (const w of ways) {
      expect(
        w.creditsSpent,
        `credits paid (${w.path.join(" > ")})`,
      ).toBeLessThanOrEqual(1);
      expect(
        w.countersPlaced,
        `counters placed (${w.path.join(" > ")})`,
      ).toBeLessThanOrEqual(1);
      expect(
        w.countersPlaced,
        `counters placed equal credits paid (${w.path.join(" > ")})`,
      ).toBe(w.creditsSpent);
    }
    expect(
      ways.some((w) => w.creditsSpent === 1 && w.countersPlaced === 1),
      "control: the Corp can pay 1 credit to place 1 counter",
    ).toBe(true);
  });
});
