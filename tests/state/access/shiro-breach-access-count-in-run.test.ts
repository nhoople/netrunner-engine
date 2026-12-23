/**
 * Accesses counted across a breach that happens inside a run (CR 7.3.6,
 * 7.4.7, 7.4.7a).
 *
 * Shiro's second subroutine: "You may pay 1[credit]. If you do not, the
 * Runner breaches R&D. They cannot access cards in the root of R&D during
 * that breach." So a run on R&D through Shiro can hold two breaches of
 * R&D: Shiro's, then the run's own when it succeeds.
 *
 * - CR 7.4.7: "During a breach of R&D, the Runner is presented with 1
 *   candidate from the Corp's deck at a time in turn, working down from the
 *   top of the deck." CR 7.4.7a makes eligible each object the Runner "has
 *   not already chosen to access ... in this breach": a new breach starts
 *   from the top card again.
 * - CR 7.3.6: "An ability that counts in this way only includes accesses
 *   that are actually performed."
 * - Psych Mike: "The first time each turn a successful run on R&D ends, you
 *   may gain 1[credit] for each time you accessed a card in R&D during that
 *   run." Its ruling (2022-06-21): "If the Runner accesses the same card
 *   twice (e.g. running R&D and a Shiro fires) ... The Runner gains 2."
 * - Zahya Sadeghi: Versatile Smuggler: "Once per turn → When a run on HQ or
 *   R&D ends, you may gain 1[credit] for each time you accessed a card
 *   during that run."
 * - Obelus: "The first time each turn a successful run on HQ or R&D ends,
 *   draw 1 card for each time you accessed a card during that run."
 * - Amelia Earhart: "Whenever a run on HQ or R&D ends, if you accessed 3 or
 *   more cards during that run, place 1 power counter on this resource."
 * - R&D Interface: "Whenever you breach R&D, access 1 additional card."
 *
 * Each control is the same run where the Corp pays 1 credit to Shiro, so
 * the only breach is the run's own. Every game is set up by legal actions
 * (tests/helpers/game.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  legalActions,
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
import type { Deal } from "../../helpers/game.js";
import { drive, optionIds, pick } from "../../rulings/rulings-helpers.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SHIRO = "shiro-1";

function accessOffers(s: GameState): string[] {
  return legalActions(s).flatMap((a) =>
    a.type === "access_card" ? [a.cardId] : [],
  );
}

/** End the access in progress, if one is still in progress. */
function finishAccess(s: GameState): GameState {
  const open = legalActions(s).some((a) => a.type === "finish_access");
  return open ? act(s, { type: "finish_access" }) : s;
}

/** Access each card the breach offers, the first offered each time, leaving it. */
function accessAll(s: GameState): { s: GameState; accessed: string[] } {
  const accessed: string[] = [];
  for (let i = 0; i < 10 && accessOffers(s).length > 0; i++) {
    const cardId = accessOffers(s)[0]!;
    accessed.push(cardId);
    s = finishAccess(act(s, { type: "access_card", cardId }));
  }
  return { s, accessed };
}

/** Walk the run passively until a breach offers a card (the Runner breaches). */
function toAccessOffer(s: GameState): GameState {
  for (let i = 0; i < 10; i++) {
    s = drive(s, (x) => accessOffers(x).length > 0);
    if (accessOffers(s).length > 0) return s;
    if (optionIds(s).join() === "breach") {
      s = pick(s, "breach");
      continue;
    }
    throw new Error(`no access offer at ${s.timingKey}`);
  }
  throw new Error("no access offer");
}

interface ShiroRun {
  /** The state at the end of the run, or at the first choice it opens. */
  s: GameState;
  /** The cards accessed in Shiro's breach. */
  inShiroBreach: string[];
  /** The cards offered first, and those accessed, in the run's own breach. */
  firstOffers: string[];
  inRunBreach: string[];
}

/**
 * The Corp installs Shiro on R&D and takes credits with its other clicks
 * (7 credits). The Runner installs `install` and runs R&D; the Corp rezzes
 * Shiro (6 credits) as the Runner approaches it. The Runner breaks nothing:
 * the Corp keeps R&D's top 3 cards in order with the first subroutine, then
 * pays 1 credit (`pay`) or lets the Runner breach R&D with the second.
 */
function shiroRun(pay: boolean, deal: Deal, install: string[]): ShiroRun {
  let s = newGame({
    ...deal,
    hq: ["shiro"],
    rd: [
      "hedge-fund",
      "beanstalk-royalties",
      "ice-wall",
      "enigma",
      "hedge-fund",
    ],
  });
  s = corpInstall(s, SHIRO, { ice: "rd" });
  s = endTurn(s);
  for (const cardId of install) s = runnerInstall(s, cardId);
  const order = s.corp.deck.slice(0, 3);
  s = startRun(s, "rd", "encounter_ice", 0, { rez: [SHIRO] });
  s = passRun(s);
  for (let i = 0; i < 3; i++) {
    const next = order
      .map((id) => `rd-arrange:${id}`)
      .find((id) => optionIds(s).includes(id));
    if (!next) break;
    s = act(s, { type: "choose_option", optionId: next });
  }
  expect(s.pendingChoice?.sourceId).toBe(SHIRO);
  s = act(s, { type: "choose_option", optionId: pay ? "pay" : "breach" });
  let inShiroBreach: string[] = [];
  if (!pay) {
    expect(s.run?.phase).toBe("encounter_ice");
    ({ s, accessed: inShiroBreach } = accessAll(s));
  }
  s = toAccessOffer(s);
  const firstOffers = accessOffers(s);
  const own = accessAll(s);
  s = drive(own.s, (x) => !x.run);
  return { s, inShiroBreach, firstOffers, inRunBreach: own.accessed };
}

/** Take the gain option of the run-end ability of `sourceId`. */
function takeGain(s: GameState, sourceId: string): GameState {
  expect(s.pendingChoice?.sourceId).toBe(sourceId);
  const gain = optionIds(s).find((id) => id !== "decline");
  if (!gain) throw new Error(`no gain option: ${optionIds(s).join(", ")}`);
  return act(s, { type: "choose_option", optionId: gain });
}

describe("a breach inside a run does not use up the run's own breach of R&D (CR 7.4.7, 7.4.7a)", () => {
  it("after Shiro's breach accesses the top card of R&D, the run's own breach starts from that top card again (CR 7.4.7a)", () => {
    const run = shiroRun(false, { grip: ["psych-mike"] }, ["psych-mike-1"]);
    expect(run.inShiroBreach).toHaveLength(1);
    expect(run.firstOffers).toEqual(run.inShiroBreach);
    expect(run.inRunBreach).toEqual(run.inShiroBreach);
  });
});

describe("Psych Mike and Zahya Sadeghi count each access in both breaches of the run (CR 7.3.6)", () => {
  it("Psych Mike gains 2 credits for a run on R&D with Shiro's breach and the run's own breach (CR 7.3.6, Psych Mike ruling)", () => {
    const run = shiroRun(false, { grip: ["psych-mike"] }, ["psych-mike-1"]);
    const before = run.s.runner.credits;
    const after = takeGain(run.s, "psych-mike-1");
    expect(after.runner.credits - before).toBe(2);
  });

  it("control: Psych Mike gains 1 credit when the Corp pays for Shiro and only the run's own breach happens (CR 7.3.6)", () => {
    const run = shiroRun(true, { grip: ["psych-mike"] }, ["psych-mike-1"]);
    expect(run.inRunBreach).toHaveLength(1);
    const before = run.s.runner.credits;
    const after = takeGain(run.s, "psych-mike-1");
    expect(after.runner.credits - before).toBe(1);
  });

  const zahya = { runnerIdentity: "zahya-sadeghi-versatile-smuggler" };

  it("Zahya Sadeghi gains 2 credits for a run on R&D with Shiro's breach and the run's own breach (CR 7.3.6)", () => {
    const run = shiroRun(false, zahya, []);
    const id = run.s.runner.identityId;
    const before = run.s.runner.credits;
    const after = takeGain(run.s, id);
    expect(after.runner.credits - before).toBe(2);
  });

  it("control: Zahya Sadeghi gains 1 credit when the Corp pays for Shiro (CR 7.3.6)", () => {
    const run = shiroRun(true, zahya, []);
    const id = run.s.runner.identityId;
    const before = run.s.runner.credits;
    const after = takeGain(run.s, id);
    expect(after.runner.credits - before).toBe(1);
  });
});

describe("Obelus and Amelia Earhart count the accesses of a breach inside the run (CR 7.3.6)", () => {
  const obelus = {
    grip: ["obelus"],
    stack: ["sure-gamble", "sure-gamble", "sure-gamble", "sure-gamble"],
  };

  /** The Runner's grip size once the run's end abilities have resolved. */
  function handAfterRun(run: ShiroRun, handBefore: number): number {
    let s = run.s;
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = act(s, {
        type: "choose_option",
        optionId: optionIds(s).find((id) => id !== "decline")!,
      });
    }
    return s.runner.hand.length - handBefore;
  }

  it("Obelus draws 2 cards for a run on R&D with Shiro's breach and the run's own breach (CR 7.3.6)", () => {
    const run = shiroRun(false, obelus, ["obelus-1"]);
    expect(run.inShiroBreach).toHaveLength(1);
    expect(run.inRunBreach).toHaveLength(1);
    // The grip held the default card after Obelus was installed.
    expect(handAfterRun(run, 1)).toBe(2);
  });

  it("control: Obelus draws 1 card when the Corp pays for Shiro (CR 7.3.6)", () => {
    const run = shiroRun(true, obelus, ["obelus-1"]);
    expect(handAfterRun(run, 1)).toBe(1);
  });

  const amelia = { grip: ["r-d-interface", "amelia-earhart"] };
  const rigged = ["r-d-interface-1", "amelia-earhart-1"];

  function counters(run: ShiroRun): number {
    let s = run.s;
    for (let i = 0; i < 3 && s.pendingChoice; i++) {
      s = act(s, {
        type: "choose_option",
        optionId: optionIds(s).find((id) => id !== "decline")!,
      });
    }
    return s.cards["amelia-earhart-1"]!.powerCounters ?? 0;
  }

  it("Amelia Earhart gets a power counter when Shiro's breach and the run's own breach access 3 or more cards in all (CR 7.3.6)", () => {
    const run = shiroRun(false, amelia, rigged);
    expect(
      run.inShiroBreach.length + run.inRunBreach.length,
    ).toBeGreaterThanOrEqual(3);
    expect(counters(run)).toBe(1);
  });

  it("control: Amelia Earhart gets no counter when the Corp pays for Shiro and the run's own breach accesses 2 cards (CR 7.3.6)", () => {
    const run = shiroRun(true, amelia, rigged);
    expect(run.inRunBreach).toHaveLength(2);
    expect(counters(run)).toBe(0);
  });
});
