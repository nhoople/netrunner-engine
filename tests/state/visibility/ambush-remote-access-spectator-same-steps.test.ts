/**
 * A spectator watching a run on a remote cannot tell, from the steps the
 * run goes through, that the facedown card the Runner accesses there is an
 * ambush the Corp chose not to use.
 *
 * CR 7.1.2: "While the Runner is accessing a card, the Runner is allowed to
 * look at that card ... the Corp is allowed to look at it as well, except
 * when the card is being accessed from R&D." No one else may look: a
 * spectator never sees the accessed card. CR 10.2.2a: "facedown cards in
 * play" are hidden information. CR 10.2.2b: "A player cannot learn hidden
 * information without the aid of a game effect, rule, or another player
 * verbally communicating the information." CR 10.2.3a: open information is
 * what is available to both players.
 *
 * Printed text:
 * - Snare! (asset): "While the Runner is accessing this asset in R&D, they
 *   must reveal it. When the Runner accesses this asset anywhere except in
 *   Archives, you may pay 4[credit]. If you do, give the Runner 1 tag and
 *   do 3 net damage."
 * - Ganked! (upgrade): "While the Runner is accessing this upgrade in R&D,
 *   they must reveal it. When the Runner accesses this upgrade, you may
 *   trash it to choose a rezzed piece of ice protecting this server. The
 *   Runner encounters that ice."
 * - PAD Campaign (asset, the comparison card): "When your turn begins, gain
 *   1[credit]." Nothing happens when it is accessed.
 *
 * In a remote neither ambush is revealed (the reveal applies only in R&D),
 * so when the Corp declines, the card stays facedown and unrevealed through
 * the end of the run, and nothing open to a spectator differs from a run
 * on a facedown PAD Campaign.
 *
 * Form (after access-steps-same-views-whatever-hidden-card.test.ts): games
 * that differ only in the definition of one card, given the same id
 * (`hidden-card`) in each, walked the same way with actions `legalActions`
 * lists; the spectator's view is taken at every stop. The Corp's decline
 * is one action more in the ambush game, so the walks may differ by stops
 * where nothing the spectator sees changes: a view repeated at the next
 * stop is counted once. Every view that differs counts.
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
import type { PublicView } from "../../../src/state/types/publicView.js";
import type { ServerId } from "../../../src/state/types/servers.js";
import {
  corpInstall,
  newGame,
  serverOf,
  toRunnerAction,
} from "../../helpers/game.js";
import { putCard } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const HIDDEN = "hidden-card";
const SNARE = "snare";
const GANKED = "ganked";
/** No access ability. */
const PLAIN = "pad-campaign";
/** Rezzed ice protecting the remote for Ganked!; its subroutines do not end the run. */
const ICE = "hourglass";
const ICE_ID = "hourglass-1";
const GRIP = ["sure-gamble", "sure-gamble", "sure-gamble"];

/**
 * The Runner's first action, with `defId` (as `hidden-card`) facedown and
 * unrezzed in a new remote, and Hourglass protecting it when `withIce`.
 */
function build(
  defId: string,
  withIce: boolean,
): { s: GameState; server: ServerId } {
  // Three cards in the grip besides the default one, so 3 net damage
  // (Snare!) does not flatline the Runner.
  let s = newGame({ hq: withIce ? [ICE] : [], grip: GRIP });
  // Set directly: enough for Snare!'s 4[credit] and Hourglass's rez cost.
  // How the Corp came by them is not what the test is about.
  s.corp.credits = 15;
  putCard(s, defId, "corp:hq", { id: HIDDEN });
  s = corpInstall(s, HIDDEN, "new");
  const server = serverOf(s, HIDDEN);
  if (withIce) s = corpInstall(s, ICE_ID, { ice: server });
  return { s: toRunnerAction(s), server };
}

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} at ${s.timingKey}: ${r.error}`);
  return r.state;
}

/**
 * Run on the remote and walk the run to its end, keeping
 * the state at every stop: the Corp rezzes Hourglass on approach, the
 * Runner breaks nothing and does not jack out, accesses the card and uses
 * no mid-access ability, every window is passed, and a choice whose
 * options hold `answer` is answered with it.
 */
function walk(
  start: { s: GameState; server: ServerId },
  answer: string,
): GameState[] {
  let s = step(start.s, { type: "basic_run", serverId: start.server });
  const stops = [s];
  for (let i = 0; i < 80; i++) {
    if (!s.run) return stops;
    const legal = legalActions(s);
    const next: Action | undefined =
      legal.find((a) => a.type === "rez_ice" && a.cardId === ICE_ID) ??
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

/** The spectator's views at the stops, a view repeated at the next stop counted once. */
function spectatorViews(stops: readonly GameState[]): PublicView[] {
  const views: PublicView[] = [];
  for (const s of stops) {
    const view = getPublicView(s, "spectator");
    if (!isDeepStrictEqual(views[views.length - 1], view)) views.push(view);
  }
  return views;
}

/** Each view equal to the other game's at the same place, then the same count. */
function expectSameViews(
  ambush: readonly PublicView[],
  plain: readonly PublicView[],
): void {
  expect(ambush.length).toBeGreaterThan(1);
  const n = Math.min(ambush.length, plain.length);
  for (let i = 0; i < n; i++) {
    expect(
      {
        timingKey: ambush[i]!.timingKey,
        step: ambush[i]!.timing.label,
        pendingChoice: ambush[i]!.pendingChoice !== null,
      },
      `spectator view ${i}: timing and choice`,
    ).toEqual({
      timingKey: plain[i]!.timingKey,
      step: plain[i]!.timing.label,
      pendingChoice: plain[i]!.pendingChoice !== null,
    });
    expect(ambush[i], `spectator view ${i}`).toEqual(plain[i]);
  }
  expect(ambush.length, "number of distinct spectator views").toBe(
    plain.length,
  );
}

/** The first stop where the Corp's own view holds a choice the Corp makes. */
function corpChoiceStop(stops: readonly GameState[]): GameState | undefined {
  return stops.find(
    (s) =>
      getPublicView(s, "corp").pendingChoice !== null &&
      s.pendingChoice?.chooser === "corp",
  );
}

describe("An ambush accessed in a remote and declined looks the same to a spectator as a plain facedown card (CR 7.1.2, 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: in the Snare! game the Corp is asked whether to pay 4[credit]; paying gives the Runner 1 tag and does 3 net damage (Snare!); in the PAD Campaign game the Corp is asked nothing", () => {
    const declined = walk(build(SNARE, false), "decline");
    const asked = corpChoiceStop(declined);
    expect(asked, "a Corp choice in the Snare! game").toBeDefined();
    expect(getPublicView(asked!, "corp").pendingChoice?.options).toHaveLength(
      2,
    );
    expect(corpChoiceStop(walk(build(PLAIN, false), "decline"))).toBe(
      undefined,
    );

    // The same run again, the Corp paying this time.
    const before = snapshot(asked!);
    const pay = legalActions(asked!).find(
      (a): a is Extract<Action, { type: "choose_option" }> =>
        a.type === "choose_option" && a.optionId !== "decline",
    );
    expect(pay, "an option other than declining").toBeDefined();
    let s = step(asked!, pay!);
    for (let i = 0; i < 20 && s.timingKey !== "access.midAccess"; i++) {
      const pass = legalActions(s).find((a) => a.type === "pass_window");
      if (!pass) break;
      s = step(s, pass);
    }
    expectStateDelta(before, s, {
      "corp.credits": -4,
      "runner.tags": 1,
      "runner.hand.length": -3,
    });
  });

  it("control: in the Ganked! game the Corp is asked whether to trash it; in the PAD Campaign game the Corp is asked nothing (Ganked!)", () => {
    const asked = corpChoiceStop(walk(build(GANKED, true), "decline"));
    expect(asked, "a Corp choice in the Ganked! game").toBeDefined();
    expect(corpChoiceStop(walk(build(PLAIN, true), "decline"))).toBe(undefined);
  });

  it("control: the card stays facedown and unrevealed to the spectator through the run when the Corp declines (CR 10.2.2a)", () => {
    for (const [defId, withIce] of [
      [SNARE, false],
      [GANKED, true],
    ] as const) {
      const stops = walk(build(defId, withIce), "decline");
      const end = stops[stops.length - 1]!;
      const view = getPublicView(end, "spectator");
      expect(
        view.servers
          .flatMap((x) => x.root)
          .map((c) => ({ title: c.title, rezzed: c.rezzed })),
        defId,
      ).toEqual([{ title: null, rezzed: false }]);
      expect(view.reveals, defId).toEqual([]);
    }
  });

  it("Snare! declined: a spectator sees the same run on the remote, start to end, as on a facedown PAD Campaign (Snare!, CR 7.1.2, 10.2.2b)", () => {
    const ambush = spectatorViews(walk(build(SNARE, false), "decline"));
    const plain = spectatorViews(walk(build(PLAIN, false), "decline"));
    expectSameViews(ambush, plain);
  });

  it("Ganked! declined: a spectator sees the same run on the remote, start to end, as on a facedown PAD Campaign behind the same rezzed ice (Ganked!, CR 7.1.2, 10.2.2b)", () => {
    const ambush = spectatorViews(walk(build(GANKED, true), "decline"));
    const plain = spectatorViews(walk(build(PLAIN, true), "decline"));
    expectSameViews(ambush, plain);
  });
});
