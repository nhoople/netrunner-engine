/**
 * Plan B's offer to score from HQ does not tell the Runner or a spectator
 * whether HQ holds an agenda Plan B could score.
 *
 * - Plan B (asset, ambush): "Plan B can be advanced. If the Runner accesses
 *   Plan B, you may reveal and score an agenda from HQ with an advancement
 *   requirement equal to or less than the number of advancement tokens on
 *   Plan B." Hostile Takeover is an agenda with advancement requirement 2;
 *   Project Atlas one with requirement 3; Hedge Fund is an operation.
 * - CR 10.2.2a: hidden information includes "cards in HQ".
 * - CR 10.2.2b: "A player cannot learn hidden information without the aid
 *   of a game effect, rule, or another player verbally communicating the
 *   information." At the access, whether the Corp is asked and what the
 *   Runner and a spectator see of it must not depend on whether HQ holds an
 *   agenda Plan B could score.
 * - CR 10.2.3a: "the number of cards in HQ" is open information, so HQ is
 *   the same size in every position.
 * - CR 1.21.3: "To reveal a card is to show its front face to all players".
 *
 * Form: games that differ only in the definition of `hq-1`: (a) Hostile
 * Takeover, (b) Project Atlas, (c) Hedge Fund. On turn 1 the Corp installs
 * Plan B in a new remote and advances it twice; on the Runner's turn 1 the
 * Runner runs that remote and accesses Plan B (unrezzed), and the views are
 * taken right after the access begins.
 */
import { describe, expect, it } from "vitest";
import { getPublicView } from "../../../src/index.js";
import type { GameState } from "../../../src/index.js";
import type {
  PublicView,
  Viewer,
} from "../../../src/state/types/publicView.js";
import {
  act,
  advance,
  corpInstall,
  endTurn,
  newGame,
  serverOf,
  startRun,
} from "../../helpers/game.js";
import { putCard, setZone } from "../../helpers/setup.js";
import { expectStateDelta, snapshot } from "../../effects/kind-coverage.js";

const PLAN_B = "plan-b-1";

type Position = "a" | "b" | "c";

const HQ_1: Record<Position, string> = {
  a: "hostile-takeover",
  b: "project-atlas",
  c: "hedge-fund",
};

/** Plan B in a new remote with 2 advancement tokens, HQ exactly `hq-1` and `hq-2`; the Runner's turn. */
function build(position: Position): GameState {
  let s = newGame({ hq: ["plan-b"] });
  putCard(s, HQ_1[position], "corp:hq", { id: "hq-1" });
  putCard(s, "hedge-fund", "corp:hq", { id: "hq-2" });
  setZone(s, "corp:hq", [PLAN_B, "hq-1", "hq-2"]);
  s = corpInstall(s, PLAN_B, "new");
  s = advance(advance(s, PLAN_B), PLAN_B);
  return endTurn(s);
}

/** The Runner runs Plan B's server and accesses Plan B. */
function access(position: Position): GameState {
  let s = build(position);
  s = startRun(s, serverOf(s, PLAN_B), "breach", null);
  return act(s, { type: "access_card", cardId: PLAN_B });
}

/** A seat's whole view, the open choice's options in no particular order. */
function seen(view: PublicView) {
  const choice = view.pendingChoice;
  return {
    ...view,
    pendingChoice: choice
      ? {
          ...choice,
          options: [...choice.options]
            .map((o) => JSON.stringify(o))
            .sort()
            .map((o) => JSON.parse(o) as unknown),
        }
      : null,
  };
}

const OTHER_SEATS: readonly Viewer[] = ["runner", "spectator"];

describe("Plan B: the Runner and a spectator cannot tell whether HQ holds an agenda Plan B could score (CR 10.2.2a, 10.2.2b, 10.2.3a)", () => {
  it("control: the positions look alike to the Runner before the run: Plan B holds 2 advancement tokens, same HQ size, clicks and credits (CR 10.2.3a)", () => {
    const opp = (p: Position) => {
      const s = build(p);
      const v = getPublicView(s, "runner");
      const root = v.servers.find((sv) => sv.id === serverOf(s, PLAN_B))!.root;
      return [
        root.map((c) => c.advancementCounters),
        v.opponent.handCount,
        v.opponent.clicks,
        v.opponent.credits,
      ];
    };
    expect(opp("a").slice(0, 2)).toEqual([[2], 2]);
    expect(opp("b")).toEqual(opp("a"));
    expect(opp("c")).toEqual(opp("a"));
  });

  it("control: in (a) the Corp is offered to score Hostile Takeover, and scoring it moves it from HQ to the Corp's score area (Plan B)", () => {
    const s = access("a");
    expect(s.pendingChoice?.chooser).toBe("corp");
    const offered = getPublicView(s, "corp").pendingChoice!.options.filter(
      (o) => o.label.includes("Hostile Takeover"),
    );
    expect(offered, "the Corp's view offers Hostile Takeover").toHaveLength(1);
    const option = s.pendingChoice!.options.find(
      (o) => o.label === offered[0]!.label,
    )!;
    const before = snapshot(s);
    const after = act(s, { type: "choose_option", optionId: option.id });
    expect(after.corp.hand).not.toContain("hq-1");
    expectStateDelta(before, after, {
      "corp.scoreArea": { to: [...before.corp.scoreArea, "hq-1"] },
    });
  });

  it("at the access, the Runner and a spectator see the same thing whether HQ holds an agenda Plan B can score (a) or one with a higher requirement (b): the Runner a Corp choice with the same prompt and options (CR 10.2.2a, 10.2.2b)", () => {
    const a = access("a");
    const b = access("b");
    expect(getPublicView(b, "runner").pendingChoice?.chooser).toBe("corp");
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(b, viewer)),
        `${viewer}: (b) Project Atlas vs (a) Hostile Takeover`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("a spectator sees no choice at all in (a), (b) or (c), and the same view in each: accessing the facedown Plan B lets the players look at it, not reveal it, so a choice from it would tell the spectator it has an access ability (CR 1.21.2, 1.21.5, 7.1.2, 10.2.2b)", () => {
    const views = (["a", "b", "c"] as const).map((p) =>
      getPublicView(access(p), "spectator"),
    );
    for (const v of views) expect(v.pendingChoice).toBeNull();
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
  });

  it("at the access, the Runner and a spectator see the same thing whether HQ holds an agenda Plan B can score (a) or no agenda (c) (CR 10.2.2a, 10.2.2b)", () => {
    const a = access("a");
    const c = access("c");
    for (const viewer of OTHER_SEATS) {
      expect(
        seen(getPublicView(c, viewer)),
        `${viewer}: (c) Hedge Fund vs (a) Hostile Takeover`,
      ).toEqual(seen(getPublicView(a, viewer)));
    }
  });

  it("with HQ empty, which everyone can see, the Corp is not asked: there is no agenda to score (CR 10.2.3a)", () => {
    let s = newGame({ hq: ["plan-b"] });
    setZone(s, "corp:hq", [PLAN_B]);
    s = corpInstall(s, PLAN_B, "new");
    s = advance(advance(s, PLAN_B), PLAN_B);
    s = endTurn(s);
    expect(s.corp.hand).toEqual([]);
    s = startRun(s, serverOf(s, PLAN_B), "breach", null);
    s = act(s, { type: "access_card", cardId: PLAN_B });
    expect(s.pendingChoice?.chooser).not.toBe("corp");
    expect(
      s.pendingChoice?.options.some((o) => o.id === "decline") ?? false,
    ).toBe(false);
  });
});
