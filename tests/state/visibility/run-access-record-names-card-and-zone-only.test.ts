/**
 * The run's record of accessed cards, in every seat's view, names each card
 * and the zone it was accessed from, and nothing else.
 *
 * CR 1.12.1: "An object is an occurrence of a card or counter existing in a
 * particular zone. When a card or counter moves from one zone to another,
 * it becomes a new object." CR 10.2.2a: hidden information includes
 * "facedown cards in play or in Archives, cards in HQ or R&D". CR 7.1.2:
 * while accessing a card the Runner may look at it, and the Corp may too
 * except from R&D. So a seat sees which card was accessed, and from where,
 * but nothing that would let it follow the card once it is a new object:
 * no object number or move count, no note of a later step, and no note of
 * how the engine classed the access (in a breach or outside one).
 *
 * Accesses covered:
 * - in a breach: the Runner breaches HQ and accesses the random card;
 * - outside a breach: Otoroshi ("[subroutine] You may place up to 3
 *   advancement counters on 1 card installed in the root of a remote
 *   server. If you do, the Runner accesses that card unless they pay
 *   3[credit].") fires during an encounter and the Runner accesses the
 *   card instead of paying.
 *
 * Each game is set up by legal moves (tests/helpers/game.ts); every run
 * step is taken with `applyAction` on a listed action.
 */
import { beforeAll, describe, expect, it } from "vitest";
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
import { corpInstall, newGame, toRunnerAction } from "../../helpers/game.js";

beforeAll(() => {
  if (!crDataPresent()) throw new Error("Run npm run fetch-cr");
  if (!cardsDataPresent()) throw new Error("Run npm run fetch-cards");
  assertPinnedTag("v26.03");
  assertCardsPinnedTag("v1.148.10");
});

const VIEWERS: readonly Viewer[] = ["corp", "runner", "spectator"];

function step(s: GameState, action: Action): GameState {
  const r = applyAction(s, action);
  if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
  return r.state;
}

/**
 * Walk the run in progress, answering each choice with `answer` (or its
 * first option), rezzing the ice listed, letting unbroken subroutines fire,
 * accessing what the breach offers, and record every seat's view at each
 * stop until the run ends.
 */
function walk(
  s: GameState,
  answer: (ids: readonly string[]) => string | undefined,
  rezIce: readonly string[] = [],
): PublicView[] {
  const views: PublicView[] = [];
  for (let i = 0; i < 100 && s.run; i++) {
    for (const v of VIEWERS) views.push(getPublicView(s, v));
    const choice = s.pendingChoice;
    if (choice) {
      const ids = choice.options.map((o) => o.id);
      s = step(s, { type: "choose_option", optionId: answer(ids) ?? ids[0]! });
      continue;
    }
    const legal = legalActions(s);
    const next =
      legal.find((a) => a.type === "rez_ice" && rezIce.includes(a.cardId)) ??
      legal.find((a) => a.type === "continue_run") ??
      legal.find((a) => a.type === "access_card") ??
      legal.find((a) => a.type === "finish_access") ??
      legal.find((a) => a.type === "finish_breach") ??
      legal.find((a) => a.type === "pass_window");
    if (!next) throw new Error(`no step at ${s.timingKey}`);
    s = step(s, next);
  }
  if (s.run) throw new Error("the run did not end");
  return views;
}

/** Every access entry any of these views holds. */
function entries(views: readonly PublicView[]) {
  return views.flatMap((v) =>
    (v.run?.accessedCardZones ?? []).map((e) => ({ viewer: v.viewer, e })),
  );
}

function expectCardAndZoneOnly(views: readonly PublicView[]) {
  const all = entries(views);
  for (const viewer of VIEWERS) {
    expect(
      all.some((x) => x.viewer === viewer),
      `${viewer}: the run's record holds an accessed card`,
    ).toBe(true);
  }
  for (const { viewer, e } of all) {
    expect(
      Object.keys(e).sort(),
      `${viewer}: an access entry names only the card and its zone`,
    ).toEqual(["cardId", "zone"]);
  }
}

describe("The run's record of accessed cards names only the card and the zone it was accessed from, in every seat's view (CR 1.12.1, 7.1.2, 10.2.2a)", () => {
  it("after the Runner breaches HQ and accesses a card, each entry names only the card and the zone", () => {
    let s = newGame();
    s = toRunnerAction(s);
    s = step(s, { type: "basic_run", serverId: "hq" });
    const views = walk(s, () => undefined);
    expectCardAndZoneOnly(views);
    // The entry names the zone the card was accessed from.
    expect(
      entries(views).map((x) => x.e.zone),
      "every access was in HQ",
    ).toEqual(entries(views).map(() => "corp:hq"));
  });

  it("after Otoroshi makes the Runner access a card in a remote root outside a breach, each entry names only the card and the zone", () => {
    let s = newGame({ hq: ["pad-campaign", "otoroshi"] });
    s = corpInstall(s, "pad-campaign-1", "new");
    s = corpInstall(s, "otoroshi-1", { ice: "hq" });
    s = toRunnerAction(s);
    // Credits for Otoroshi's rez cost (2); how the Corp came by them is not
    // what the test is about.
    s.corp.credits = 10;
    s = step(s, { type: "basic_run", serverId: "hq" });
    const views = walk(
      s,
      (ids) =>
        // The Corp places 3 counters on PAD Campaign; the Runner accesses it
        // rather than paying.
        ids.find((id) => id.includes("pad-campaign-1") && id.endsWith(":3")) ??
        ids.find((id) => id === "access-card"),
      ["otoroshi-1"],
    );
    const remote = entries(views).filter((x) =>
      x.e.zone.startsWith("server:remote-"),
    );
    expect(
      VIEWERS.every((v) => remote.some((x) => x.viewer === v)),
      "every seat's record holds the card accessed in the remote root",
    ).toBe(true);
    expectCardAndZoneOnly(views);
  });
});
