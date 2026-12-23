/**
 * When the Runner accesses an installed Toshiyuki Sakai and the Corp does
 * not swap him, nothing the Runner or a spectator sees tells them whether
 * HQ held an agenda or asset he could have been swapped with.
 *
 * Printed text, Toshiyuki Sakai (asset): "Toshiyuki Sakai can be advanced.
 * If Toshiyuki Sakai is accessed while installed, you may swap him with an
 * agenda or asset from HQ. The new agenda or asset is installed unrezzed,
 * and keeps all advancement tokens on Toshiyuki Sakai. The Runner can
 * choose not to access the new card."
 *
 * CR 10.2.2a: hidden information "includes ... cards in HQ or R&D".
 * CR 10.2.2b: "A player cannot learn hidden information without the aid of
 * a game effect, rule, or another player verbally communicating the
 * information." CR 10.2.3a: open information includes "the number of cards
 * in HQ". CR 9.6.9: an ability with "may" is optional; its controller may
 * choose not to apply it. CR 7.1.2: "While the Runner is accessing a card,
 * the Runner is allowed to look at that card ... the Corp is allowed to look
 * at it as well, except when the card is being accessed from R&D." No one
 * else may look: a spectator never sees the accessed card. CR 8.8.1: "To
 * swap two cards is to exchange their locations." CR 8.8.4: "If two cards
 * are swapped between zones, each card moves to the zone the other is in
 * simultaneously."
 *
 * So whether the Corp is shown making a choice, and where the run stops,
 * may not depend on what HQ holds: in two games that differ only in one
 * card of HQ (an agenda in one, an operation in the other, the same number
 * of cards), with the Corp declining the swap, the Runner's and a
 * spectator's views are the same at every stop through the end of the run.
 *
 * Form (after ambush-remote-access-spectator-same-steps.test.ts): the two
 * games give the differing HQ card the same id (`hq-card`) and are walked
 * the same way with actions `legalActions` lists; the seat's view is taken
 * at every stop. The Corp's decline is one action more in a game where the
 * Corp is asked, so the walks may differ by stops where nothing the seat
 * sees changes: a view repeated at the next stop is counted once. Every
 * view that differs counts.
 *
 * Dropping repeats hides one thing every seat can observe: whether the game
 * stops and waits for the Corp. A spectator facing a facedown Sakai sees no
 * choice details, so the stop where the Corp decides looks like the next
 * one. So the Corp's choice when Sakai is accessed is asserted in both
 * games, facedown and rezzed, and the two games must have the same number
 * of stops before repeats are dropped, for each seat.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import {
  applyAction,
  assertCardsPinnedTag,
  assertPinnedTag,
  cardsDataPresent,
  crDataPresent,
  getPublicView,
  legalActions,
} from "../../../src/index.js";
import type { Action, GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  advance,
  corpInstall,
  newGame,
  rez,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { engineIdView } from "../../helpers/seatView.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const SAKAI = "toshiyuki-sakai-1";
/** The HQ card the two games differ in, by the same id in each. */
const HQ_CARD = "hq-card";
/** An agenda: Sakai may be swapped with it. */
const AGENDA = "hostile-takeover";
/** An operation: neither an agenda nor an asset. */
const OPERATION = "hedge-fund";

/**
 * The Runner's first action, with Sakai installed in a new remote (rezzed
 * when `rezzed`) and advanced twice, and HQ holding exactly two cards:
 * `hqCard` (as `hq-card`) and a Hedge Fund.
 */
function build(
  hqCard: string,
  rezzed: boolean,
): { s: GameState; server: ServerId } {
  let s = newGame({ hq: ["toshiyuki-sakai", OPERATION] });
  putCard(s, hqCard, "corp:hq", { id: HQ_CARD });
  // HQ holds only these cards: the default starting card (an asset) is
  // taken out, so in the operation game HQ holds no agenda or asset.
  setZone(s, "corp:hq", [SAKAI, `${OPERATION}-1`, HQ_CARD]);
  s = corpInstall(s, SAKAI, "new");
  const server = serverOf(s, SAKAI);
  if (rezzed) s = rez(s, SAKAI);
  s = advance(s, SAKAI);
  s = advance(s, SAKAI);
  return { s: toRunnerAction(s), server };
}

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

/**
 * Run on Sakai's remote and walk the run to its end, keeping the state at
 * every stop: the Runner does not jack out, accesses Sakai and leaves him
 * (no trash), every window is passed, and a choice whose options hold
 * `answer` is answered with it. `until` stops the walk at the first stop it
 * holds for.
 */
function walk(
  start: { s: GameState; server: ServerId },
  answer: string,
  until?: (s: GameState) => boolean,
): GameState[] {
  let s = step(start.s, { type: "basic_run", serverId: start.server });
  const stops = [s];
  for (let i = 0; i < 80; i++) {
    if (!s.run || until?.(s)) return stops;
    const legal = legalActions(s);
    const next: Action | undefined =
      legal.find((a) => a.type === "choose_option" && a.optionId === answer) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find(
        (a) => a.type === "choose_option" && a.optionId === "breach",
      ) ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) {
      throw new Error(
        `no step at ${s.timingKey} (${legal.map((a) => a.type).join(", ")})`,
      );
    }
    s = step(s, next);
    stops.push(s);
  }
  throw new Error(`the run did not end (at ${s.timingKey})`);
}

/** `viewer`'s views at the stops, a view repeated at the next stop counted once. */
function viewsOf(stops: readonly GameState[], viewer: Viewer): PublicView[] {
  const views: PublicView[] = [];
  for (const s of stops) {
    const view = getPublicView(s, viewer);
    if (!isDeepStrictEqual(views[views.length - 1], view)) views.push(view);
  }
  return views;
}

/** Each view equal to the other game's at the same place, then the same count. */
function expectSameViews(
  agenda: readonly PublicView[],
  operation: readonly PublicView[],
  viewer: Viewer,
): void {
  expect(agenda.length).toBeGreaterThan(1);
  const n = Math.min(agenda.length, operation.length);
  const summary = (v: PublicView) => ({
    timingKey: v.timingKey,
    step: v.timing.label,
    pendingChoice: v.pendingChoice !== null,
    chooser: v.pendingChoice?.chooser ?? null,
  });
  for (let i = 0; i < n; i++) {
    expect(
      summary(agenda[i]!),
      `${viewer} view ${i}: timing and choice`,
    ).toEqual(summary(operation[i]!));
    expect(agenda[i], `${viewer} view ${i}`).toEqual(operation[i]);
  }
  expect(agenda.length, `number of distinct ${viewer} views`).toBe(
    operation.length,
  );
}

/** The first stop where the Corp has a choice to make. */
function corpChoiceStop(stops: readonly GameState[]): GameState | undefined {
  return stops.find((s) => s.pendingChoice?.chooser === "corp");
}

describe("A declined Toshiyuki Sakai swap does not tell the Runner or a spectator what HQ holds (Toshiyuki Sakai, CR 7.1.2, 9.6.9, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: with an agenda in HQ, the Corp may swap Sakai with it; the agenda is installed unrezzed in his place with his 2 advancement tokens and Sakai goes to HQ (Toshiyuki Sakai, CR 8.8.1, 8.8.4)", () => {
    const stops = walk(build(AGENDA, false), "decline");
    const asked = corpChoiceStop(stops);
    expect(asked, "a Corp choice when Sakai is accessed").toBeDefined();
    const swap = legalActions(asked!).find(
      (a): a is Extract<Action, { type: "choose_option" }> =>
        a.type === "choose_option" &&
        a.optionId !== "decline" &&
        a.optionId.includes(HQ_CARD),
    );
    expect(swap, "an option to swap with the agenda").toBeDefined();
    const server = serverOf(asked!, SAKAI);
    const handBefore = getPublicView(asked!, "corp").self.handCount;
    const after = step(asked!, swap!);

    const corp = engineIdView(after, "corp");
    expect(
      corp.servers
        .find((x) => x.id === server)
        ?.root.map((c) => ({
          id: c.id,
          title: c.title,
          rezzed: c.rezzed,
          advancementCounters: c.advancementCounters,
        })),
    ).toEqual([
      {
        id: HQ_CARD,
        title: "Hostile Takeover",
        rezzed: false,
        advancementCounters: 2,
      },
    ]);
    expect(corp.self.hand).toContain(SAKAI);
    expect(corp.self.handCount).toBe(handBefore);
  });

  for (const viewer of ["runner", "spectator"] as const) {
    for (const rezzed of [false, true]) {
      const sakai = rezzed ? "a rezzed" : "a facedown";
      it(`${sakai} Sakai, swap declined: the ${viewer} sees the same run, start to end, whether HQ holds an agenda or only operations (CR 9.6.9, 10.2.2a, 10.2.2b)`, () => {
        const agenda = viewsOf(walk(build(AGENDA, rezzed), "decline"), viewer);
        const operation = viewsOf(
          walk(build(OPERATION, rezzed), "decline"),
          viewer,
        );
        expectSameViews(agenda, operation, viewer);
      });
    }
  }

  it("control: the two games show the Runner and a spectator the same HQ count and the same views up to the access of Sakai (CR 10.2.3a)", () => {
    const atAccess = (s: GameState) => s.timingKey === "breach.awaitAccess";
    for (const viewer of ["runner", "spectator"] as const) {
      const agenda = viewsOf(
        walk(build(AGENDA, false), "decline", atAccess),
        viewer,
      );
      const operation = viewsOf(
        walk(build(OPERATION, false), "decline", atAccess),
        viewer,
      );
      expect(agenda.length, viewer).toBeGreaterThan(1);
      expect(agenda, viewer).toEqual(operation);
      // HQ holds the HQ card and a Hedge Fund in each game. For a
      // spectator, `self` is the Corp.
      const hq = (v: PublicView) =>
        viewer === "runner" ? v.opponent.handCount : v.self.handCount;
      expect(hq(agenda[0]!), viewer).toBe(2);
      expect(hq(operation[0]!), viewer).toBe(2);
    }
  });
});

describe("Whether the Corp is asked about a Toshiyuki Sakai swap does not depend on what HQ holds (Toshiyuki Sakai, CR 9.6.9, 10.2.2a, 10.2.2b)", () => {
  const HQ = [
    ["an agenda", AGENDA],
    ["only operations", OPERATION],
  ] as const;

  for (const rezzed of [false, true]) {
    const sakai = rezzed ? "a rezzed" : "a facedown";
    for (const [holds, hqCard] of HQ) {
      it(`${sakai} Sakai accessed with HQ holding ${holds}: the game waits for the Corp's choice while Sakai is accessed`, () => {
        const stops = walk(build(hqCard, rezzed), "decline");
        const waiting = stops.filter(
          (s) =>
            engineIdView(s, "runner").run?.accessingCardId === SAKAI &&
            engineIdView(s, "corp").pendingChoice !== null,
        );
        expect(
          waiting.length,
          "stops where Sakai is accessed and the Corp has a choice",
        ).toBeGreaterThan(0);
      });
    }

    it(`${sakai} Sakai, swap declined: each seat sees the same number of stops, repeats included, whether HQ holds an agenda or only operations`, () => {
      const agenda = walk(build(AGENDA, rezzed), "decline");
      const operation = walk(build(OPERATION, rezzed), "decline");
      for (const viewer of ["runner", "spectator"] as const) {
        const raw = (stops: readonly GameState[]) =>
          stops.map((s) => getPublicView(s, viewer)).length;
        expect(
          { viewer, stops: raw(agenda) },
          `${viewer}: stops with HQ holding an agenda vs only operations`,
        ).toEqual({ viewer, stops: raw(operation) });
      }
    });
  }
});
