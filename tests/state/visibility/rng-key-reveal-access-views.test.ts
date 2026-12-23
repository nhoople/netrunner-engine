/**
 * RNG Key reveals the next card the Runner accesses, so every seat sees it.
 *
 * Printed text of RNG Key: "The first time you make a successful run on HQ
 * or R&D each turn, you may name a number. If you do, reveal the next card
 * that you access this run. If it has a rez cost, play cost, or advancement
 * requirement equal to the named number, either gain 3[credit] or draw 2
 * cards."
 *
 * The reveal does not depend on the number matching: "If you do, reveal the
 * next card" comes before, and apart from, "If it has ... equal to the named
 * number".
 *
 * CR 1.21.3: "To reveal a card is to show its front face to all players,
 * then return it to its previous state." CR 1.21.3a: "Revealing a facedown
 * card does not count as turning it faceup." CR 10.2.3a: open information
 * is "available to both players"; CR 10.2.3b: "Open information cannot be
 * hidden from an opponent." So the revealed card's face is open: the Corp
 * and a spectator see it while it is accessed, from R&D as from HQ.
 *
 * CR 7.1.2: "While the Runner is accessing a card, the Runner is allowed to
 * look at that card ... the Corp is allowed to look at it as well, except
 * when the card is being accessed from R&D." Without RNG Key's reveal the
 * Corp does not see a card accessed from R&D, and a spectator sees no
 * accessed card from HQ or R&D (CR 10.2.2a): so the reveal is what shows it.
 *
 * Only "the next card that you access this run" is revealed: on a run that
 * accesses more than one card (The Maker's Eye: "Run R&D. If successful,
 * access 2 additional cards when you breach R&D."), the second card is not.
 * If the Runner does not name a number, nothing is revealed.
 *
 * Every step is an action `legalActions` lists, applied with `applyAction`.
 * The accessed card is Hedge Fund (play cost 5); naming 5 matches it,
 * naming 3 does not.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  HQ_RANDOM_CANDIDATE,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import { newGame, runnerInstall, toRunnerAction } from "../../helpers/game.js";
import { accessFromHq, putCard } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

/** The first card the Runner accesses: Hedge Fund, play cost 5. */
const X = "first-accessed";
const X_CARD = { defId: "hedge-fund", title: "Hedge Fund" };
/** The second card a Maker's Eye run accesses from R&D. */
const Y = "second-accessed";
const Y_CARD = { defId: "beanstalk-royalties", title: "Beanstalk Royalties" };

const MATCH = 5;
const MISS = 3;

const OTHER_SEATS: readonly Viewer[] = ["corp", "spectator"];

interface Plan {
  /** Where the first accessed card is: on top of R&D or in HQ. */
  where: "rd" | "hq";
  /** The number named with RNG Key, or null to decline. */
  name: number | null;
  /** Run R&D with The Maker's Eye (three accesses) instead of a basic run. */
  makersEye?: boolean;
  /** The second card of R&D (default Beanstalk Royalties). */
  second?: "beanstalk-royalties" | "snare";
  /** The first card accessed (default Hedge Fund). */
  first?: "hedge-fund" | "ice-wall" | "priority-requisition";
}

interface Played {
  /** The state before the run begins. */
  before: GameState;
  /** The state at every stop of the run, ending at the Runner's next action. */
  stops: GameState[];
  /**
   * For each card the Runner took an access of (`access_card` naming it, or
   * the HQ draw falling on it), the index of the first stop after that step.
   */
  accessTakenAt: Map<string, number>;
}

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type}: ${r.error}`);
  return r.state;
}

/** The option of the open choice whose id or label matches. */
function option(
  s: GameState,
  legal: readonly Action[],
  match: (o: { id: string; label: string }) => boolean,
): Action | undefined {
  const o = s.pendingChoice?.options.find((x) =>
    match({ id: x.id, label: x.label ?? "" }),
  );
  if (!o) return undefined;
  return legal.find((a) => a.type === "choose_option" && a.optionId === o.id);
}

/**
 * The Runner installs RNG Key, then runs; RNG Key's ability is taken first
 * and the named number (or the decline) is chosen; on a match the Runner
 * gains 3 credits. The HQ access falls on Hedge Fund (`accessFromHq`). The
 * Corp declines every later "you may" (Snare!'s payment). Nothing is
 * trashed; an agenda accessed is stolen. The run goes on without jacking
 * out.
 */
function play(plan: Plan): Played {
  let s = newGame({
    grip: [
      ...(plan.makersEye ? ["rng-key", "the-makers-eye"] : ["rng-key"]),
      // Cards in the grip, so damage from an ambush does not flatline them.
      "sure-gamble",
      "sure-gamble",
      "sure-gamble",
    ],
  });
  if (plan.where === "rd") {
    putCard(s, plan.first ?? "hedge-fund", "corp:rd", { id: X, index: 0 });
    putCard(s, plan.second ?? "beanstalk-royalties", "corp:rd", {
      id: Y,
      index: 1,
    });
  } else {
    putCard(s, plan.first ?? "hedge-fund", "corp:hq", { id: X });
  }
  s = toRunnerAction(s);
  s = toRunnerAction(runnerInstall(s, "rng-key-1"));
  const before = snapshot(s);
  s = step(
    s,
    plan.makersEye
      ? { type: "play_event", cardId: "the-makers-eye-1", serverId: "rd" }
      : { type: "basic_run", serverId: plan.where },
  );
  const stops: GameState[] = [];
  const accessTakenAt = new Map<string, number>();
  let rngAnswered = false;
  for (let i = 0; i < 300; i++) {
    stops.push(s);
    if (!s.run && !s.pendingChoice && s.timingKey === "runner.takeAction") {
      return { before, stops, accessTakenAt };
    }
    const legal = legalActions(s);
    const access = legal.find((a) => a.type === "access_card");
    if (
      access?.type === "access_card" &&
      access.cardId === HQ_RANDOM_CANDIDATE &&
      s.corp.hand.includes(X)
    ) {
      s = accessFromHq(s, X);
      if (!accessTakenAt.has(X)) accessTakenAt.set(X, stops.length);
      continue;
    }
    const rngAnswer = rngAnswered
      ? undefined
      : option(s, legal, (o) =>
          plan.name === null ? o.id === "decline" : o.id === "accept",
        );
    if (rngAnswer) rngAnswered = true;
    const next =
      option(s, legal, (o) => o.label === "RNG Key") ??
      rngAnswer ??
      option(s, legal, (o) => o.id === `rng:${plan.name}`) ??
      option(s, legal, (o) => o.id === "credits") ??
      option(s, legal, (o) => o.id === "breach") ??
      option(s, legal, (o) => o.id === "decline") ??
      legal.find((a) => a.type === "choose_option") ??
      legal.find((a) => a.type === "steal_agenda") ??
      access ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
    if (next.type === "access_card" && !accessTakenAt.has(next.cardId)) {
      accessTakenAt.set(next.cardId, stops.length);
    }
  }
  throw new Error("the run did not end");
}

/** The stops at which the Runner's view says `cardId` is being accessed. */
function accessing(stops: readonly GameState[], cardId: string): GameState[] {
  return stops.filter(
    (s) => engineIdView(s, "runner").run?.accessingCardId === cardId,
  );
}

/**
 * The index of the first stop at which `cardId`'s access has begun: the
 * first stop where the Runner's view says it is being or has been accessed,
 * or the first stop after the Runner took its access, whichever is earlier.
 * It does not need the run to stop during the access. Null if neither.
 */
function accessBegins(played: Played, cardId: string): number | null {
  const byView = played.stops.findIndex((s) => {
    const run = engineIdView(s, "runner").run;
    return (
      run?.accessingCardId === cardId ||
      (run?.accessedCardIds ?? []).includes(cardId)
    );
  });
  const candidates = [
    byView >= 0 ? byView : null,
    played.accessTakenAt.get(cardId) ?? null,
  ].filter((i): i is number => i !== null);
  return candidates.length ? Math.min(...candidates) : null;
}

/**
 * Whether the view's reveal record shows the card's face (its title and
 * card) revealed by RNG Key. A card accessed from HQ or R&D is in no server,
 * so the reveal record is where a seat's view carries its face.
 */
function revealedByRngKey(
  view: PublicView,
  card: { defId: string; title: string },
): boolean {
  return view.reveals.some(
    (r) =>
      r.sourceTitle === "RNG Key" &&
      r.cards.some((c) => c.defId === card.defId && c.title === card.title),
  );
}

/** Whether the Corp and a spectator see `card` revealed by RNG Key at `s`. */
function seen(s: GameState, card: { defId: string; title: string }) {
  return {
    at: s.timingKey,
    corp: revealedByRngKey(engineIdView(s, "corp"), card),
    spectator: revealedByRngKey(engineIdView(s, "spectator"), card),
  };
}

/**
 * The Corp's and the spectator's views carry RNG Key's reveal of the first
 * card at every stop during its access, if the run stops there, and at
 * every stop from the one where its access begins through the end of the
 * run (the reveal record is kept once made).
 */
function expectRevealedThroughout(plan: Plan) {
  const played = play(plan);
  const begins = accessBegins(played, X);
  expect(begins, "the first card's access was never begun").not.toBeNull();
  const checked = new Set([
    ...accessing(played.stops, X),
    ...played.stops.slice(begins ?? played.stops.length),
  ]);
  expect(checked.size).toBeGreaterThan(0);
  for (const s of checked) {
    expect(seen(s, X_CARD)).toEqual({
      at: s.timingKey,
      corp: true,
      spectator: true,
    });
  }
}

describe("RNG Key reveals the next card accessed to the Corp and a spectator (CR 1.21.3, 10.2.3a, 10.2.3b, 7.1.2)", () => {
  it("a card accessed from R&D after naming its play cost is shown to the Corp and a spectator from its access to the end of the run", () => {
    expectRevealedThroughout({ where: "rd", name: MATCH });
  });

  it("a card accessed from R&D after naming a number that does not match is still shown to the Corp and a spectator", () => {
    expectRevealedThroughout({ where: "rd", name: MISS });
  });

  it("a card accessed from HQ after naming its play cost is shown to the Corp and a spectator from its access to the end of the run", () => {
    expectRevealedThroughout({ where: "hq", name: MATCH });
  });

  it("a card accessed from HQ after naming a number that does not match is still shown to the Corp and a spectator", () => {
    expectRevealedThroughout({ where: "hq", name: MISS });
  });

  it("on a Maker's Eye run on R&D, the first card accessed is shown to the Corp and a spectator", () => {
    expectRevealedThroughout({ where: "rd", name: MISS, makersEye: true });
  });
});

describe("RNG Key reveals only the next card, and nothing when no number is named (CR 1.21.3, 7.1.2, 10.2.2a)", () => {
  it("guard: on a Maker's Eye run on R&D, the second card accessed is not revealed to the Corp or a spectator", () => {
    const played = play({ where: "rd", name: MISS, makersEye: true });
    expect(accessBegins(played, Y)).not.toBeNull();
    for (const s of played.stops) {
      expect(seen(s, Y_CARD)).toEqual({
        at: s.timingKey,
        corp: false,
        spectator: false,
      });
    }
  });

  for (const where of ["rd", "hq"] as const) {
    it(`guard: declining to name a number reveals nothing of the card accessed from ${where === "rd" ? "R&D" : "HQ"}`, () => {
      const played = play({ where, name: null });
      expect(accessBegins(played, X)).not.toBeNull();
      for (const s of played.stops) {
        for (const seat of OTHER_SEATS) {
          expect({
            seat,
            at: s.timingKey,
            reveals: engineIdView(s, seat).reveals,
          }).toEqual({ seat, at: s.timingKey, reveals: [] });
        }
      }
    });
  }
});

describe("a card RNG Key revealed in R&D returns to its previous state: neither the Corp nor a spectator sees it in R&D during a later access (CR 1.21.3, 1.21.6, 7.1.2)", () => {
  for (const [label, name] of [
    ["matches", MATCH],
    ["does not match", MISS],
  ] as const) {
    it(`guard: named number ${label}; while the Corp decides whether to pay for Snare!, neither the Corp nor the spectator sees the first card's face or its id`, () => {
      const played = play({
        where: "rd",
        name,
        makersEye: true,
        second: "snare",
      });
      const atSnareChoice = accessing(played.stops, Y).filter(
        (s) => engineIdView(s, "corp").pendingChoice !== null,
      );
      expect(atSnareChoice.length).toBeGreaterThan(0);
      for (const s of atSnareChoice) {
        for (const seat of OTHER_SEATS) {
          const view = engineIdView(s, seat);
          const { reveals: _record, ...rest } = view;
          const outsideRecord = JSON.stringify(rest);
          expect({
            seat,
            at: s.timingKey,
            faceOutsideRevealRecord:
              outsideRecord.includes(X_CARD.title) ||
              outsideRecord.includes(X_CARD.defId),
            id: JSON.stringify(view).includes(`"${X}"`),
          }).toEqual({
            seat,
            at: s.timingKey,
            faceOutsideRevealRecord: false,
            id: false,
          });
        }
      }
    });
  }
});

describe('control: the setup reaches RNG Key\'s named access, whose match pays out (RNG Key: "either gain 3[credit] or draw 2 cards")', () => {
  for (const where of ["rd", "hq"] as const) {
    it(`control: naming the play cost of the card accessed from ${where === "rd" ? "R&D" : "HQ"} gains the Runner 3 credits`, () => {
      const { before, stops } = play({ where, name: MATCH });
      expectStateDelta(before, stops[stops.length - 1]!, {
        "runner.credits": 3,
      });
    });
  }
});

describe('control: RNG Key matches a rez cost or an advancement requirement as well as a play cost (RNG Key: "If it has a rez cost, play cost, or advancement requirement equal to the named number")', () => {
  const cases = [
    { first: "ice-wall", what: "the rez cost of Ice Wall", name: 1 },
    {
      first: "priority-requisition",
      what: "the advancement requirement of Priority Requisition",
      name: 5,
    },
  ] as const;
  for (const c of cases) {
    it(`control: naming ${c.what}, accessed from R&D, gains the Runner 3 credits`, () => {
      const { before, stops } = play({
        where: "rd",
        first: c.first,
        name: c.name,
      });
      expectStateDelta(before, stops[stops.length - 1]!, {
        "runner.credits": 3,
      });
    });
    it(`control: naming another number than ${c.what} gains nothing`, () => {
      const { before, stops } = play({
        where: "rd",
        first: c.first,
        name: c.name + 1,
      });
      expect(stops[stops.length - 1]!.runner.credits).toBe(
        before.runner.credits,
      );
    });
  }
});
